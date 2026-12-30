// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Many lamps by cell (gen/gen_lights_cluster.hpp, OT3-2591): the light of a pixel has to be the light of today's list, to the last bit.
//   (no argument)   the checks
//   dump            one view's buffers, and for some points the lamps that the C++ twin finds: server/test/webgpu-genlamps.test.ts runs
//                   the shader's own text on them
//   wgsl <in> <out> one shader copy, rewritten
#include "../gen/gen_lights_cluster.hpp"
#include "../gen/world.hpp"
#include "check.hpp"

#include <fstream>
#include <iterator>
#include <random>
#include <set>

using namespace omw::gen;

namespace
{
    using Rng = std::mt19937;
    float in(Rng& r, double a, double b) { return static_cast<float>(std::uniform_real_distribution<double>(a, b)(r)); }

    // osg::Matrixd::makePerspective; `lean`: an off-centre view, as a jitter or a tile of a screenshot has it.
    void perspective(double fovy, double aspect, double near, double far, double lean, double (&p)[16])
    {
        std::fill(std::begin(p), std::end(p), 0.0);
        const double f = 1 / std::tan(fovy * 3.14159265358979 / 360);
        p[0] = f / aspect;
        p[5] = f;
        p[8] = lean;
        p[9] = -lean / 2;
        p[10] = -(far + near) / (far - near);
        p[11] = -1;
        p[14] = -2 * far * near / (far - near);
    }

    struct Room
    {
        std::vector<GpuLight> lamps; // by place
        std::vector<LightReach> reach;
    };
    // Lamps round the eye, in view space; places and ids have nothing to do with each other.
    Room room(Rng& r, std::size_t n, double wide, double small, double big)
    {
        Room m;
        std::vector<std::uint32_t> places(std::min<std::size_t>(n + 20, kMaxLights));
        for (std::size_t i = 0; i < places.size(); ++i)
            places[i] = static_cast<std::uint32_t>(i);
        std::shuffle(places.begin(), places.end(), r);
        m.lamps.resize(places.size());
        for (std::size_t i = 0; i < n; ++i)
        {
            GpuLight& l = m.lamps[places[i]];
            l.position[0] = in(r, -wide, wide);
            l.position[1] = in(r, -wide / 3, wide / 3);
            l.position[2] = in(r, -wide * 2, wide / 2);
            l.radius = in(r, small, big);
            if (i % 5 == 4) // OT3-1249: it darkens softly, its ambient is minus its strength
                std::fill(std::begin(l.ambient), std::end(l.ambient), -in(r, 0.1, 0.85));
            else
                for (float& c : l.diffuse)
                    c = in(r, 0, 1);
            l.constant = 0;
            l.linear = 3 / l.radius;
            l.id = static_cast<std::uint32_t>(100000 - 7 * i);
            m.reach.push_back({ l.position[0], l.position[1], l.position[2], l.radius, static_cast<std::int32_t>(l.id), places[i] });
        }
        return m;
    }

    // The shader's sum over some lamps in their order (lib/light/util.glsl calcAttenuation, the web's falloff).
    struct Sum
    {
        float c[3] = {}, room = 1; // room: what the lights that darken leave of the room's own light
        bool operator==(const Sum& o) const { return c[0] == o.c[0] && c[1] == o.c[1] && c[2] == o.c[2] && room == o.room; }
    };
    float fade(float x)
    {
        x = std::min(std::max(x, 0.f), 1.f);
        x = 1 - x * x;
        return 1 - x * x;
    }
    bool add(Sum& s, const GpuLight& l, const float (&p)[3])
    {
        const float x = l.position[0] - p[0], y = l.position[1] - p[1], z = l.position[2] - p[2], d = std::sqrt(x * x + y * y + z * z);
        if (d > l.radius)
            return false;
        if (l.ambient[0] < 0)
        {
            s.room *= 1 - std::min(std::max(-l.ambient[0], 0.f), 1.f) * (1 - fade(d / l.radius)); // darkShare
            return true;
        }
        const float a = 1 / (l.constant + l.linear * d + l.quadratic * d * d) * (1 - fade((d / l.radius - 0.75f) / 0.25f));
        for (int i = 0; i < 3; ++i)
            s.c[i] += l.diffuse[i] * a;
        return true;
    }
    Sum byList(const GpuGroupLights& g, const Room& m, const float (&p)[3])
    {
        Sum s;
        for (std::uint32_t i = 0; i < g.count; ++i)
            add(s, m.lamps[g.packed[i / 2] >> (i % 2 * 16) & 0xffff], p);
        return s;
    }
    Sum byCells(const LampCells& c, const GpuGroupLights& g, const Room& m, const float (&p)[3], std::uint32_t& offered, std::uint32_t& looked)
    {
        Sum s;
        c.at(p[0], p[1], p[2], [&](std::uint32_t lamp) {
            ++offered;
            if (g.packed[lamp / 32] >> lamp % 32 & 1)
                ++looked, add(s, m.lamps[lamp], p);
        });
        return s;
    }

    // A point the camera sees: somewhere in the picture, at some depth; often just inside a lamp's reach, where a cell cut too small shows.
    void seen(Rng& r, const double (&p)[16], const Room& m, float (&out)[3])
    {
        if (!m.reach.empty() && r() % 2)
            for (int tries = 0; tries < 50; ++tries)
            {
                const LightReach& l = m.reach[r() % m.reach.size()];
                double d[3] = { in(r, -1, 1), in(r, -1, 1), in(r, -1, 1) };
                const double n = std::sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
                const double far = l.reach * (r() % 2 ? 0.999999 : in(r, 0, 1));
                const double at[3] = { l.x + d[0] / n * far, l.y + d[1] / n * far, l.z + d[2] / n * far };
                const double depth = -at[2], x = (p[0] * at[0] + p[8] * at[2]) / depth, y = (p[5] * at[1] + p[9] * at[2]) / depth;
                if (depth < 1 || std::abs(x) > 1 || std::abs(y) > 1)
                    continue;
                for (int i = 0; i < 3; ++i)
                    out[i] = static_cast<float>(at[i]);
                return;
            }
        const double depth = std::exp(in(r, 0, std::log(12000.0)));
        double x = in(r, -1, 1), y = in(r, -1, 1);
        if (r() % 8 == 0) // the edge of the picture
            x = x < 0 ? -1 : 1;
        if (r() % 8 == 0)
            y = y < 0 ? -1 : 1;
        out[0] = static_cast<float>((x + p[8]) / p[0] * depth);
        out[1] = static_cast<float>((y + p[9]) / p[5] * depth);
        out[2] = static_cast<float>(-depth);
    }

    void sameLight()
    {
        Rng r(2591);
        const CellGrid grids[] = { {}, { 12, 8, 16 }, { 1, 1, 1 }, { 5, 3, 40 }, { 64, 64, 64 } }; // the last is too much and becomes the first
        std::uint64_t offered = 0, looked = 0, listed = 0, points = 0, lit = 0, darker = 0;
        for (int scene = 0; scene < 60; ++scene)
        {
            double p[16];
            perspective(in(r, 35, 100), in(r, 0.6, 2.4), 1, 20000, scene % 3 ? 0 : in(r, -0.3, 0.3), p);
            const bool town = scene % 2;
            const Room m = room(r, scene == 0 ? 0 : 1 + r() % (town ? 120 : 40), town ? 5000 : 900, 60, town ? 1200 : 600);
            LampCells cells;
            cells.build(p, m.lamps, m.reach, grids[scene % std::size(grids)]);
            CHECK(!cells.isWhole());
            CHECK(cells.words().size() * 4 <= kCellBufferSize);
            LightChooser chooser;
            chooser.newFrame(m.reach);
            for (std::size_t group = 0; group < 12; ++group)
            {
                float at[3];
                seen(r, p, m, at);
                const Sphere s{ at[0], at[1], at[2], in(r, 50, town ? 3000 : 500) };
                GpuGroupLights list{};
                chooser.choose(group, s, group == 3 && !m.reach.empty() ? static_cast<std::uint32_t>(m.reach[0].id) : kNone, list);
                GpuGroupLights record = list;
                byCell(record, 0);
                CHECK(list.count == 0 || (record.count == (kLampsByCell | list.count)));
                for (int k = 0; k < 150; ++k)
                {
                    // a point of this group: inside its sphere, and in the picture
                    float q[3];
                    seen(r, p, m, q);
                    const float dx = q[0] - s.x, dy = q[1] - s.y, dz = q[2] - s.z;
                    if (dx * dx + dy * dy + dz * dz > s.r * s.r)
                        continue;
                    std::uint32_t n = 0, in = 0;
                    const Sum old = byList(list, m, q), now = byCells(cells, record, m, q, n, in);
                    CHECK(old == now); // every bit
                    lit += old.c[0] > 0;
                    darker += old.room < 1;
                    if (scene % std::size(grids) != 0)
                        continue; // the other grids are here for the light, not for their worth
                    ++points;
                    offered += n;
                    looked += in;
                    listed += list.count;
                }
            }
        }
        CHECK(lit > 3000);
        CHECK(darker > 1000);
        // What costs is a lamp looked at; one of the cell that the group does not have is a bit asked for. These rooms are far fuller than
        // the game's: tools/lamp-count.mjs counts those.
        CHECK(looked * 2 < listed);
        std::printf("a point: %.2f lamps looked at by list; by cell %.2f of %.2f named\n", double(listed) / points, double(looked) / points, double(offered) / points);
    }

    // Every lamp that reaches a point is in its cell, and in today's order.
    void whatACellNames()
    {
        Rng r(7);
        for (int scene = 0; scene < 12; ++scene)
        {
            double p[16];
            perspective(75, 1.78, 1, 20000, 0, p);
            const Room m = room(r, 200, 4000, 100, 900);
            LampCells cells;
            cells.build(p, m.lamps, m.reach);
            for (int k = 0; k < 3000; ++k)
            {
                float q[3];
                seen(r, p, m, q);
                std::vector<std::uint32_t> named;
                cells.at(q[0], q[1], q[2], [&](std::uint32_t lamp) { named.push_back(lamp); });
                for (std::size_t i = 1; i < named.size(); ++i)
                    CHECK(m.lamps[named[i - 1]].id < m.lamps[named[i]].id);
                std::size_t reaching = 0, there = 0;
                Sum unused;
                for (const LightReach& l : m.reach)
                    if (add(unused, m.lamps[l.slot], q))
                    {
                        ++reaching;
                        there += std::count(named.begin(), named.end(), l.slot);
                    }
                CHECK(reaching == there);
            }
        }
    }

    // What does not fit, or is no perspective view, is one cell with all lamps.
    void oneCell()
    {
        Rng r(3);
        double p[16];
        perspective(75, 1.78, 1, 20000, 0, p);
        Room m = room(r, 400, 300, 3000, 6000); // everybody stands in the reach of everything
        LampCells cells;
        cells.build(p, m.lamps, m.reach);
        CHECK(cells.isWhole() && cells.cells() == 1 && cells.entries() == 400);
        std::vector<std::uint32_t> ids;
        cells.at(0, 0, -500, [&](std::uint32_t lamp) { ids.push_back(m.lamps[lamp].id); });
        CHECK(ids.size() == 400 && std::is_sorted(ids.begin(), ids.end()));
        cells.build(p, m.lamps, {}); // the same object again, and no lamp at all
        std::uint32_t none = 0;
        cells.at(0, 0, -500, [&](std::uint32_t) { ++none; });
        CHECK(!cells.isWhole() && none == 0);
        double flat[16] = { 0.01, 0, 0, 0, 0, 0.01, 0, 0, 0, 0, -0.01, 0, 0, 0, 0, 1 }; // orthographic
        m = room(r, 9, 300, 100, 200);
        cells.build(flat, m.lamps, m.reach);
        CHECK(cells.isWhole() && cells.entries() == 9);
    }

    void records()
    {
        GpuGroupLights g{};
        g.count = 5;
        const std::uint32_t places[5] = { 511, 0, 31, 32, 200 };
        for (std::uint32_t i = 0; i < 5; ++i)
            g.packed[i / 2] |= places[i] << (i % 2 * 16);
        const GpuGroupLights list = g;
        byCell(g, 5);
        CHECK(g.count == 5 && std::equal(g.packed, g.packed + 16, list.packed)); // few: it stays a list
        byCell(g);
        CHECK(g.count == (kLampsByCell | 5));
        std::uint32_t bits = 0;
        for (std::uint32_t lamp = 0; lamp < kMaxLights; ++lamp)
            bits += g.packed[lamp / 32] >> lamp % 32 & 1;
        CHECK(bits == 5);
        for (std::uint32_t lamp : places)
            CHECK(g.packed[lamp / 32] >> lamp % 32 & 1);
        const GpuGroupLights once = g;
        byCell(g);
        CHECK(std::equal(g.packed, g.packed + 16, once.packed));
    }

    void allLamps()
    {
        AllLamps all;
        WorldChanges c;
        const auto enter = [&](std::uint32_t slot, std::uint32_t flags, std::uint32_t ignored) {
            WorldChanges::Enter e;
            e.handle.slot = slot;
            e.group.flags = flags;
            e.group.ignoredLight = ignored;
            c.entered.push_back(e);
        };
        enter(1, Group_Lit, kNone);
        enter(2, 0, kNone); // far away: no lamps, today and here
        enter(3, Group_Lit, 77);
        all.apply(c);
        std::vector<LightReach> reach = { { 0, 0, 0, 1, 5, 0 }, { 0, 0, 0, 1, 77, 40 } };
        std::vector<GroupLightsWrite> out;
        all.lists(reach, out);
        CHECK(out.size() == 2 && out[0].slot == 1 && out[1].slot == 3);
        CHECK(out[0].list.count == kLampsByCell && out[0].list.packed[1] == 0xffffffffu);
        CHECK(out[1].list.packed[1] == ~(1u << 8) && out[1].list.packed[0] == 0xffffffffu);
        all.lists(reach, out);
        CHECK(out.empty()); // nothing is chosen again
        reach[1].slot = 3; // its own lamp has another place
        all.lists(reach, out);
        CHECK(out.size() == 1 && out[0].list.packed[0] == ~(1u << 3) && out[0].list.packed[1] == 0xffffffffu);
        c = WorldChanges();
        c.left.push_back(GroupHandle{ { 3, 0 } });
        all.apply(c);
        reach[1].slot = 9;
        all.lists(reach, out);
        CHECK(out.empty());
        c = WorldChanges();
        enter(4, Group_Lit, kNone);
        all.apply(c);
        c = WorldChanges();
        c.everythingLeft = true;
        all.apply(c);
        all.lists(reach, out);
        CHECK(out.empty());
    }

    // As gen-wgsl.mjs writes it, cut down to what the lamps touch.
    const std::string kCopy = R"(@group(0) @binding(4) 
var<storage, read> gen_groupLights: array<GenGroupLights>;
var<private> gen_group: u32;
fn gen_light(i: i32) -> u32 {
let pair = gen_groupLights[gen_group].pairs[u32(i) >> 1u];
return (pair >> ((u32(i) & 1u) * 16u)) & 0xffffu;
}
fn lamps() {
var i_1: i32;
i_1 = 0i;
loop {
let _e5 = i_1;
let _e6 = i32(gen_groupLights[gen_group].count);
if (_e5 < _e6) {
let _e7 = gen_lights[gen_light(_e5)].column[0];
continue;
} else {
break;
}
continuing {
let _e8 = i_1;
i_1 = (_e8 + 1i);
}
}
return;
}
@fragment 
fn main(@location(0) uv: vec2<f32>, @location(8) passViewPos: vec3<f32>, @location(15) @interpolate(flat) gen_g: u32) -> FragmentOutput {
gen_group = gen_g;
lamps();
}
)";
    void shader()
    {
        std::string out, error;
        CHECK(lampCellsWgsl(kCopy, out, error));
        const auto has = [&](std::string_view s) { return out.find(s) != std::string::npos; };
        CHECK(has("gen_group = gen_g;\ngen_lampsBegin(passViewPos);\n"));
        CHECK(has("let _e6 = gen_nextLamp();\nif (_e5 < _e6) {"));
        CHECK(has("fn gen_light(i: i32) -> u32 {\nreturn gen_lamp;\n}\n"));
        CHECK(has("@group(0) @binding(" + std::to_string(kCellBinding) + ") \nvar<storage, read> gen_cells: GenCells;"));
        CHECK(has("column[0];")); // the rest is not touched
        // Not a guess: whatever is not that loop is refused.
        const auto refused = [&](std::string_view from, std::string_view to) {
            std::string s = kCopy;
            s.replace(s.find(from), from.size(), to);
            error.clear();
            CHECK(!lampCellsWgsl(s, out, error) && !error.empty() && out.empty());
        };
        refused("i_1 = 0i;", "i_1 = 1i;");
        refused("if (_e5 < _e6)", "if (_e5 <= _e6)");
        refused("let _e5 = i_1;", "let _e5 = i_2;");
        refused("passViewPos: vec3<f32>", "passPlace: vec3<f32>");
        refused("& 1u) * 16u", "& 1u) * 8u");
        refused("lamps();", "let _e9 = i32(gen_groupLights[gen_group].count);");
        refused("loop {", "loop {\nlet _e4 = 0i;");
        CHECK(lampCellsWgsl("fn main() {\n}\n", out, error) && out == "fn main() {\n}\n"); // no lamps
    }

    int dump()
    {
        Rng r(11);
        double p[16];
        perspective(60, 1.6, 1, 20000, 0.1, p);
        const Room m = room(r, 90, 2500, 80, 900);
        LampCells cells;
        cells.build(p, m.lamps, m.reach);
        LightChooser chooser;
        chooser.newFrame(m.reach);
        GpuGroupLights list{}, mask;
        chooser.choose(0, { 0, 0, -1500, 2500 }, kNone, list);
        mask = list;
        byCell(mask);
        std::printf("cells");
        for (std::uint32_t w : cells.words())
            std::printf(" %u", w);
        for (const GpuGroupLights* g : { &list, &mask })
        {
            std::printf("\nrecord %u", g->count);
            for (std::uint32_t w : g->packed)
                std::printf(" %u", w);
        }
        std::printf("\n");
        for (int k = 0; k < 400; ++k)
        {
            float q[3];
            seen(r, p, m, q);
            std::printf("point %.9g %.9g %.9g :", q[0], q[1], q[2]);
            cells.at(q[0], q[1], q[2], [&](std::uint32_t lamp) {
                if (mask.packed[lamp / 32] >> lamp % 32 & 1)
                    std::printf(" %u", lamp);
            });
            std::printf("\n");
        }
        return 0;
    }
}

int main(int argc, char** argv)
{
    const std::string what = argc > 1 ? argv[1] : "";
    if (what == "dump")
        return dump();
    if (what == "wgsl" && argc == 4)
    {
        std::ifstream f(argv[2], std::ios::binary);
        const std::string text((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
        std::string out, error;
        if (!lampCellsWgsl(text, out, error))
        {
            std::fprintf(stderr, "%s\n", error.c_str());
            return 1;
        }
        std::ofstream(argv[3], std::ios::binary) << out;
        return 0;
    }
    sameLight();
    whatACellNames();
    oneCell();
    records();
    allLamps();
    shader();
    return CHECK_DONE();
}
