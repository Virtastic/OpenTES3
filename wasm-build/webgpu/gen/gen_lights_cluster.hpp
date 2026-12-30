// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 2, part light: many lamps a view (OT3-2591, docs/webgpu-engine/LIGHT.md).
//
// A paging chunk is one group with one list of up to 32 lamps, and each of its pixels goes through all of them, though one or two reach
// it. Here the view is cut into cells (columns, rows, slices of depth), and each cell names the lamps that may reach a point in it. A
// pixel goes through its cell's lamps instead of its group's.
//
// The light is today's to the last bit:
//   - today's shader skips a lamp that is farther than its radius, and a cell names every lamp that is not: so what is left out adds nothing;
//   - within a cell the lamps stand in today's order, by light id (the order of a sum changes its last bits);
//   - which lamps a group may have is still today's choice (LightCut::select): its record becomes a mask, one bit for each place in the
//     frame's lamps, and a pixel passes over the lamps of its cell that its group does not have.
// AllLamps leaves that choice out, which is the second switch: then a group has every lamp that reaches it, and none is cut.
//
// The cells are worked out on the CPU: that is exact, a host can test it, and it needs no pass of its own. If they do not fit, the view
// is one cell with all lamps: slower, the same light.
//
// Pure: no OSG, no webgpu.h, C++17. Host tests: test/gen_lights_cluster_test.cpp, server/test/webgpu-genlamps.test.ts.
#pragma once

#include "gen_types.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <limits>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace omw::gen
{
    // ---- what the shader reads ---------------------------------------------------------------------------------------------
    // The head of the buffer. After it, in words: one a cell (its first entry << 10 | how many), then the entries, two a word, the lower
    // half first; an entry is a lamp's place in the frame's GpuLight array.
    struct GpuCellHead
    {
        std::uint32_t grid[4]; // columns, rows, slices; where the entries begin, counted in half words
        float place[4]; // column = x / depth * [0] + [1], row = y / depth * [2] + [3]; x, y: view space
        float slice[4]; // slice = log2(depth) * [0] + [1]; [2]: beyond this depth no lamp reaches
        float spare[4];
    };
    static_assert(sizeof(GpuCellHead) == 64);

    struct CellGrid
    {
        std::uint32_t columns = 16, rows = 9, slices = 24;
    };
    constexpr std::uint32_t kMaxCells = 16 * 9 * 24;
    constexpr std::uint32_t kMaxCellEntries = 1u << 16;
    static_assert(kMaxLights < 1u << 10); // of a cell, in 10 bits
    constexpr std::uint32_t kCellHeadWords = sizeof(GpuCellHead) / 4;
    constexpr std::uint32_t kCellBufferSize = (kCellHeadWords + kMaxCells + kMaxCellEntries / 2) * 4;

    // GpuGroupLights::count with this bit: `packed` is a mask of 512 places, not a list, and the pixel's cell names the lamps.
    constexpr std::uint32_t kLampsByCell = 1u << 31;
    static_assert(sizeof(GpuGroupLights::packed) * 8 == kMaxLights);
    // A group with no more lamps than this keeps its list: finding the cell costs about as much as looking at two or three lamps.
    // Computed, not measured.
    constexpr std::uint32_t kFewLamps = 4;

    // A group's list (World::lights()) as the shader of the cells takes it. The same lamps.
    inline void byCell(GpuGroupLights& g, std::uint32_t few = kFewLamps)
    {
        if ((g.count & kLampsByCell) != 0 || g.count <= few)
            return;
        GpuGroupLights m{};
        m.count = kLampsByCell | g.count;
        for (std::uint32_t i = 0; i < g.count; ++i)
        {
            const std::uint32_t lamp = g.packed[i / 2] >> (i % 2 * 16) & 0xffff;
            m.packed[lamp / 32] |= 1u << lamp % 32;
        }
        g = m;
    }

    // ---- the second switch: no choice, every lamp ------------------------------------------------------------------------------
    // Takes the place of World::lights(): a lit group's record is written when it enters, and again only when the one lamp it leaves out
    // has another place. `Write` is GroupLightsWrite (world.hpp).
    class AllLamps
    {
    public:
        void apply(const WorldChanges& c)
        {
            if (c.everythingLeft)
            {
                mFresh.clear();
                mOwn.clear();
            }
            for (const GroupHandle& h : c.left)
                drop(h.slot);
            for (const WorldChanges::Enter& e : c.entered)
            {
                drop(e.handle.slot);
                if (!(e.group.flags & Group_Lit))
                    continue;
                if (e.group.ignoredLight == kNone)
                    mFresh.push_back(e.handle.slot);
                else
                    mOwn.push_back({ e.handle.slot, e.group.ignoredLight, kNone, true });
            }
        }
        template <class Write>
        void lists(const std::vector<LightReach>& reach, std::vector<Write>& out)
        {
            out.clear();
            for (std::uint32_t slot : mFresh)
                write(slot, kNone, out);
            mFresh.clear();
            for (Own& o : mOwn)
            {
                std::uint32_t place = kNone;
                for (const LightReach& l : reach)
                    if (static_cast<std::uint32_t>(l.id) == o.light)
                        place = l.slot;
                if (!o.fresh && place == o.place)
                    continue;
                o.fresh = false;
                o.place = place;
                write(o.slot, place, out);
            }
        }

    private:
        struct Own
        {
            std::uint32_t slot, light, place;
            bool fresh;
        };
        void drop(std::uint32_t slot)
        {
            mFresh.erase(std::remove(mFresh.begin(), mFresh.end(), slot), mFresh.end());
            mOwn.erase(std::remove_if(mOwn.begin(), mOwn.end(), [&](const Own& o) { return o.slot == slot; }), mOwn.end());
        }
        template <class Write>
        static void write(std::uint32_t slot, std::uint32_t without, std::vector<Write>& out)
        {
            Write w;
            w.slot = slot;
            w.list = GpuGroupLights{};
            w.list.count = kLampsByCell;
            for (std::uint32_t& word : w.list.packed)
                word = 0xffffffffu; // a place without a lamp is in no cell
            if (without < kMaxLights)
                w.list.packed[without / 32] &= ~(1u << without % 32);
            out.push_back(w);
        }
        std::vector<std::uint32_t> mFresh; // written with the next lists()
        std::vector<Own> mOwn;
    };

    // ---- the cells of a view ------------------------------------------------------------------------------------------------------
    class LampCells
    {
    public:
        // Each frame. `projection`: OSG's (View::projection); `lamps`: FrameLights::gpu(), in view space, by place; `reach`: FrameLights::reach().
        void build(const double (&projection)[16], const std::vector<GpuLight>& lamps, const std::vector<LightReach>& reach, CellGrid want = {})
        {
            mOrder.clear();
            for (const LightReach& l : reach)
                if (l.slot < kMaxLights && l.slot < lamps.size() && lamps[l.slot].radius > 0)
                    mOrder.push_back({ l.id, l.slot });
            std::sort(mOrder.begin(), mOrder.end()); // today's order
            mWhole = false;
            if (!cut(projection, lamps, want))
                whole();
        }

        // What goes into the buffer, from its start.
        const std::vector<std::uint32_t>& words() const { return mWords; }
        std::uint32_t entries() const { return mEntries; }
        std::uint32_t cells() const { return mGrid.columns * mGrid.rows * mGrid.slices; }
        bool isWhole() const { return mWhole; } // one cell: too many entries, or not a perspective view

        // What the shader does with a point in view space (its twin in 32 bits, for tests and counts): the lamps of its cell.
        template <class Fn>
        void at(float x, float y, float z, Fn&& lamp) const
        {
            GpuCellHead h;
            std::memcpy(&h, mWords.data(), sizeof h);
            const float depth = std::max(-z, 0.001f);
            if (depth >= h.slice[2])
                return;
            const auto place = [](float v, std::uint32_t n) { return static_cast<std::uint32_t>(std::min(std::max(v, 0.f), static_cast<float>(n - 1))); };
            const std::uint32_t column = place(x / depth * h.place[0] + h.place[1], h.grid[0]);
            const std::uint32_t row = place(y / depth * h.place[2] + h.place[3], h.grid[1]);
            const std::uint32_t slice = place(std::log2(depth) * h.slice[0] + h.slice[1], h.grid[2]);
            const std::uint32_t cell = mWords[kCellHeadWords + (slice * h.grid[1] + row) * h.grid[0] + column];
            for (std::uint32_t i = h.grid[3] + (cell >> 10), end = i + (cell & 1023); i < end; ++i)
                lamp(mWords[kCellHeadWords + i / 2] >> (i % 2 * 16) & 0xffff);
        }

    private:
        struct Run // of cells beside each other
        {
            std::uint32_t cell;
            std::uint16_t count, lamp;
        };
        static constexpr double kNearest = 0.5; // nothing is drawn nearer to the eye
        static constexpr double kFirstSlice = 64; // the first slice ends a little behind this depth
        // The shader's 32 bits may put a point on the other side of an edge: far less than half a unit, or a thousandth of a cell.
        static constexpr double kSlack = 0.5, kCellSlack = 1e-3;

        // Where from .. to (of x or y) lies in cells, seen from depths a .. b.
        struct Span
        {
            double low, high;
        };
        static Span seen(double from, double to, double a, double b, double scale, double bias)
        {
            const double v0 = from / (from < 0 ? a : b) * scale + bias, v1 = to / (to < 0 ? b : a) * scale + bias;
            return { std::min(v0, v1) - kCellSlack, std::max(v0, v1) + kCellSlack };
        }
        static double beside(double v, double low, double high) { return v < low ? low - v : v > high ? v - high : 0; }

        bool cut(const double (&p)[16], const std::vector<GpuLight>& lamps, CellGrid g)
        {
            g.columns = std::max(g.columns, 1u);
            g.rows = std::max(g.rows, 1u);
            g.slices = std::max(g.slices, 1u);
            if (g.columns * g.rows * g.slices > kMaxCells)
                g = {};
            const bool perspective = p[11] == -1 && p[15] == 0 && p[3] == 0 && p[7] == 0 && p[1] == 0 && p[4] == 0;
            if (!perspective || !(std::abs(p[0]) > 1e-6) || !(std::abs(p[5]) > 1e-6))
                return false;
            // clip = p[0] * x + p[8] * z over -z
            const double sx = p[0] * g.columns / 2, bx = (1 - p[8]) * g.columns / 2;
            const double sy = p[5] * g.rows / 2, by = (1 - p[9]) * g.rows / 2;

            double far = 4 * kFirstSlice;
            for (const auto& [id, slot] : mOrder)
                far = std::max(far, grown(lamps[slot]) - lamps[slot].position[2]);
            if (!std::isfinite(far))
                return false;
            const double sz = g.slices / std::log2(far / kFirstSlice), bz = -std::log2(kFirstSlice) * sz;
            const auto sliceOf = [&](double depth) {
                return static_cast<int>(std::min(std::max(std::log2(depth) * sz + bz, 0.0), g.slices - 1.0));
            };
            // As for the columns: a point that the shader puts one slice off is this much off at most.
            const auto edge = [&](int k) { return std::exp2((k - bz) / sz); };

            const std::uint32_t cellCount = g.columns * g.rows * g.slices;
            mCounts.assign(cellCount, 0);
            mRuns.clear();
            std::size_t entries = 0;
            for (const auto& [id, slot] : mOrder)
            {
                const GpuLight& l = lamps[slot];
                const double x = l.position[0], y = l.position[1], depth = -double(l.position[2]), r = grown(l);
                if (depth + r <= kNearest)
                    continue; // behind the eye
                const double first = std::max(depth - r, kNearest), last = depth + r;
                for (int k = sliceOf(first), end = sliceOf(last); k <= end; ++k)
                {
                    const double a = k == 0 ? first : std::max(first, edge(k) * (1 - 1e-5));
                    const double b = k == int(g.slices) - 1 ? last : std::min(last, edge(k + 1) * (1 + 1e-5));
                    const double dz = beside(depth, a, b), rz = r * r - dz * dz;
                    if (b < a || rz <= 0)
                        continue;
                    const double high = std::sqrt(rz);
                    const Span rows = seen(y - high, y + high, a, b, sy, by);
                    if (rows.high < 0 || rows.low >= g.rows)
                        continue;
                    const int row1 = static_cast<int>(std::min(rows.high, g.rows - 1.0));
                    for (int row = static_cast<int>(std::max(rows.low, 0.0)); row <= row1; ++row)
                    {
                        const double t0 = (row - kCellSlack - by) / sy, t1 = (row + 1 + kCellSlack - by) / sy; // y / depth of the row
                        const double low = std::min({ t0 * a, t0 * b, t1 * a, t1 * b }), top = std::max({ t0 * a, t0 * b, t1 * a, t1 * b });
                        const double dy = beside(y, low, top), ry = rz - dy * dy;
                        if (ry <= 0)
                            continue;
                        const double wide = std::sqrt(ry);
                        const Span columns = seen(x - wide, x + wide, a, b, sx, bx);
                        if (columns.high < 0 || columns.low >= g.columns)
                            continue;
                        const std::uint32_t c0 = static_cast<std::uint32_t>(std::max(columns.low, 0.0));
                        const std::uint32_t c1 = static_cast<std::uint32_t>(std::min(columns.high, g.columns - 1.0));
                        const std::uint32_t cell = (std::uint32_t(k) * g.rows + std::uint32_t(row)) * g.columns + c0;
                        mRuns.push_back({ cell, static_cast<std::uint16_t>(c1 - c0 + 1), static_cast<std::uint16_t>(slot) });
                        for (std::uint32_t c = cell; c <= cell + c1 - c0; ++c)
                            ++mCounts[c];
                        entries += c1 - c0 + 1;
                    }
                    if (entries > kMaxCellEntries)
                        return false;
                }
            }

            GpuCellHead h{};
            h.grid[0] = g.columns;
            h.grid[1] = g.rows;
            h.grid[2] = g.slices;
            h.grid[3] = cellCount * 2;
            h.place[0] = static_cast<float>(sx);
            h.place[1] = static_cast<float>(bx);
            h.place[2] = static_cast<float>(sy);
            h.place[3] = static_cast<float>(by);
            h.slice[0] = static_cast<float>(sz);
            h.slice[1] = static_cast<float>(bz);
            h.slice[2] = mOrder.empty() ? 0.f : static_cast<float>(far);
            start(h, g, entries);
            std::uint32_t next = 0;
            for (std::uint32_t c = 0; c < cellCount; ++c)
            {
                mWords[kCellHeadWords + c] = next << 10 | mCounts[c];
                std::swap(next, mCounts[c]); // from here on: where the cell's next entry goes
                next += mCounts[c];
            }
            for (const Run& run : mRuns)
                for (std::uint32_t c = run.cell; c < run.cell + run.count; ++c)
                    put(cellCount * 2 + mCounts[c]++, run.lamp);
            return true;
        }

        void whole()
        {
            mWhole = true;
            GpuCellHead h{};
            h.grid[0] = h.grid[1] = h.grid[2] = 1;
            h.grid[3] = 2;
            h.slice[2] = std::numeric_limits<float>::max();
            start(h, { 1, 1, 1 }, mOrder.size());
            mWords[kCellHeadWords] = static_cast<std::uint32_t>(mOrder.size());
            for (std::uint32_t i = 0; i < mOrder.size(); ++i)
                put(2 + i, mOrder[i].second);
        }

        static double grown(const GpuLight& l) { return l.radius * 1.0001 + kSlack; }
        void start(const GpuCellHead& h, const CellGrid& g, std::size_t entries)
        {
            mGrid = g;
            mEntries = static_cast<std::uint32_t>(entries);
            mWords.assign(kCellHeadWords + cells() + (entries + 1) / 2, 0);
            std::memcpy(mWords.data(), &h, sizeof h);
        }
        void put(std::uint32_t half, std::uint32_t lamp) { mWords[kCellHeadWords + half / 2] |= lamp << half % 2 * 16; }

        CellGrid mGrid{ 1, 1, 1 };
        std::uint32_t mEntries = 0;
        bool mWhole = false;
        std::vector<std::uint32_t> mWords = std::vector<std::uint32_t>(kCellHeadWords + 1);
        // kept between frames for their memory
        std::vector<std::pair<std::int32_t, std::uint32_t>> mOrder; // id, place
        std::vector<std::uint32_t> mCounts;
        std::vector<Run> mRuns;
    };

    // ---- the shader ---------------------------------------------------------------------------------------------------------------------
    // Bind group 0. After FrameBinding's (gen_material.hpp).
    constexpr std::uint32_t kCellBinding = 5;

    // For any shader of the new path that has gen_groupLights and gen_group: gen_lampsBegin(place in view space) once, then
    // while (gen_nextLamp() > 0i) { ... gen_lights[gen_lamp] ... }
    constexpr std::string_view kLampCellsWgsl = R"(struct GenCells {
grid: vec4<u32>,
place: vec4<f32>,
slice: vec4<f32>,
spare: vec4<f32>,
words: array<u32>,
}
@group(0) @binding(5) 
var<storage, read> gen_cells: GenCells;
var<private> gen_byCell: bool;
var<private> gen_lampAt: u32;
var<private> gen_lampEnd: u32;
var<private> gen_lampsSeen: i32;
var<private> gen_lamp: u32;
fn gen_lampsBegin(p: vec3<f32>) {
let count = gen_groupLights[gen_group].count;
gen_lampsSeen = 0i;
gen_lampAt = 0u;
gen_lampEnd = count;
gen_byCell = count >= 0x80000000u;
if (gen_byCell) {
gen_lampEnd = 0u;
let depth = max(-p.z, 0.001f);
if (depth < gen_cells.slice.z) {
let column = u32(clamp(p.x / depth * gen_cells.place.x + gen_cells.place.y, 0f, f32(gen_cells.grid.x - 1u)));
let row = u32(clamp(p.y / depth * gen_cells.place.z + gen_cells.place.w, 0f, f32(gen_cells.grid.y - 1u)));
let slice = u32(clamp(log2(depth) * gen_cells.slice.x + gen_cells.slice.y, 0f, f32(gen_cells.grid.z - 1u)));
let cell = gen_cells.words[(slice * gen_cells.grid.y + row) * gen_cells.grid.x + column];
gen_lampAt = gen_cells.grid.w + (cell >> 10u);
gen_lampEnd = gen_lampAt + (cell & 1023u);
}
}
}
fn gen_nextLamp() -> i32 {
loop {
if (gen_lampAt >= gen_lampEnd) {
break;
}
let at = gen_lampAt;
gen_lampAt = at + 1u;
if (gen_byCell) {
gen_lamp = (gen_cells.words[at >> 1u] >> ((at & 1u) * 16u)) & 0xffffu;
if (((gen_groupLights[gen_group].pairs[(gen_lamp >> 5u) & 15u] >> (gen_lamp & 31u)) & 1u) == 0u) {
continue;
}
} else {
gen_lamp = (gen_groupLights[gen_group].pairs[at >> 1u] >> ((at & 1u) * 16u)) & 0xffffu;
}
gen_lampsSeen = gen_lampsSeen + 1i;
return gen_lampsSeen;
}
return 0i;
}
)";

    // A copy that gen-wgsl.mjs made, reading its lamps by cell. Its loop stays: `for (i = 0; i < count; ++i) ... gen_light(i)` becomes
    // `i < gen_nextLamp()`, which goes to the next lamp and says i + 1, or 0 when there is none left. A module without lamps comes back as
    // it is. False: not in the shape this knows, `error` says what; such a module must not be used while records may be masks.
    inline bool lampCellsWgsl(std::string_view source, std::string& out, std::string& error)
    {
        constexpr std::string_view kLight = "fn gen_light(i: i32) -> u32 {\nlet pair = gen_groupLights[gen_group].pairs[u32(i) >> 1u];\n"
                                            "return (pair >> ((u32(i) & 1u) * 16u)) & 0xffffu;\n}\n";
        constexpr std::string_view kCount = "i32(gen_groupLights[gen_group].count)", kGroup = "gen_group = gen_g;\n", kPlace = " passViewPos: vec3<f32>";
        out.assign(source);
        if (source.find("gen_groupLights") == std::string_view::npos)
            return true;
        const auto fail = [&](const char* why) {
            error = why;
            out.clear();
            return false;
        };
        const auto only = [&](std::string_view text) {
            const std::size_t at = source.find(text);
            return at != std::string_view::npos && source.find(text, at + 1) == std::string_view::npos ? at : std::string_view::npos;
        };
        const std::size_t light = only(kLight), count = only(kCount), group = only(kGroup);
        if (light == std::string_view::npos || group == std::string_view::npos)
            return fail("lamps read in a way not known");
        if (count == std::string_view::npos)
            return fail("the count of lamps read more than once");
        // loop {\nlet _e1 = i;\nlet _e2 = <count>;\nif (_e1 < _e2) {   with `i = 0i;` before it: anything else would not count the lamps
        const auto lineBefore = [&](std::size_t at) { // of the line that ends at `at` (its '\n')
            const std::size_t from = source.rfind('\n', at - 1);
            return source.substr(from + 1, at - from - 1);
        };
        const std::size_t own = source.rfind('\n', count), before = source.rfind('\n', own - 1), loop = source.rfind('\n', before - 1);
        const std::string_view asked = lineBefore(own); // let _e1 = i;
        const std::size_t is = asked.find(" = ");
        if (asked.substr(0, 4) != "let " || is == std::string_view::npos || asked.back() != ';' || lineBefore(before) != "loop {")
            return fail("the loop over the lamps is another one");
        const std::string index(asked.substr(4, is - 4)), counter(asked.substr(is + 3, asked.size() - is - 4));
        const std::string_view line = source.substr(own + 1, count - own - 1); // "let _e2 = "
        if (line.size() < 8 || line.substr(0, 4) != "let " || line.substr(line.size() - 3) != " = " || lineBefore(loop) != counter + " = 0i;")
            return fail("the loop over the lamps is another one");
        const std::string test = ";\nif (" + index + " < " + std::string(line.substr(4, line.size() - 7)) + ") {\n";
        if (source.substr(count + kCount.size(), test.size()) != test)
            return fail("the loop over the lamps is another one");
        const std::size_t entry = source.rfind("fn main(", group);
        if (entry == std::string_view::npos || source.substr(entry, group - entry).find(kPlace) == std::string_view::npos)
            return fail("the place in view space is not handed over");

        // From the back, so that the places before stay right.
        if (!(light < count && count < group))
            return fail("lamps read in a way not known");
        out.insert(group + kGroup.size(), "gen_lampsBegin(passViewPos);\n");
        out.replace(count, kCount.size(), "gen_nextLamp()");
        out.replace(light, kLight.size(), std::string(kLampCellsWgsl) + "fn gen_light(i: i32) -> u32 {\nreturn gen_lamp;\n}\n");
        return true;
    }
}
