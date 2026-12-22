// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1020: the geometry arenas' sub-allocator (wg_arena.hpp): stride alignment, frees held until
// the frame's submit, coalescing, growth, the eligibility and draw-parameter rules, the setting.

#include "../wg_arena.hpp"
#include "../wg_perf.hpp"
#include "check.hpp"

#include <algorithm>
#include <cstdint>
#include <random>
#include <vector>

using namespace omw::wg::arena;

// No two live ranges overlap and every one is inside the arena.
static bool disjoint(std::vector<Range> live, std::uint64_t capacity)
{
    std::sort(live.begin(), live.end(), [](const Range& a, const Range& b) { return a.offset < b.offset; });
    for (std::size_t i = 0; i < live.size(); ++i)
    {
        if (live[i].offset + live[i].size > capacity)
            return false;
        if (i && live[i - 1].offset + live[i - 1].size > live[i].offset)
            return false;
    }
    return true;
}

static void alignment()
{
    ArenaAllocator a(1024);
    CHECK(a.capacity() == 1024 && a.used() == 0 && a.freeRanges() == 1 && a.largestFree() == 1024);
    // A 12-byte index range, then a 36-byte-stride geometry: its start is a multiple of 36 (baseVertex
    // counts whole vertices from the arena's start), the pad before it stays free.
    const auto i = a.alloc(12, 4);
    CHECK(i && i->offset == 0 && i->size == 12);
    const auto v = a.alloc(36 * 3, 36);
    CHECK(v && v->offset == 36 && v->offset % 36 == 0);
    CHECK(baseVertexOf(v->offset, 36) == 1);
    CHECK(a.used() == 12 + 108);
    // The pad [12, 36) holds a 4-aligned 24-byte request, exactly.
    const auto pad = a.alloc(24, 4);
    CHECK(pad && pad->offset == 12);
    // Index ranges: firstIndex in indices of the arena's format.
    CHECK(firstIndexOf(12, 2) == 6);
    CHECK(firstIndexOf(12, 4) == 3);
    // Refused: nothing, or a zero alignment.
    CHECK(!a.alloc(0, 4));
    CHECK(!a.alloc(4, 0));
    // Too big for what is left: the caller grows or takes the old path.
    CHECK(!a.alloc(1024, 4));
}

static void quarantine()
{
    ArenaAllocator a(256);
    const auto r1 = a.alloc(128, 4);
    const auto r2 = a.alloc(128, 4);
    CHECK(r1 && r2 && !a.alloc(4, 4));
    // Freed in this frame: NOT reusable until the frame is submitted (writeBuffer lands before the
    // frame's commands run; an earlier draw of the frame still reads these bytes).
    a.free(*r1);
    CHECK(a.quarantined() == 128 && a.used() == 128 && a.allocations() == 1);
    CHECK(!a.alloc(4, 4));
    a.release();
    CHECK(a.quarantined() == 0);
    const auto r3 = a.alloc(64, 4);
    CHECK(r3 && r3->offset == 0);
    // Everything freed and released coalesces back into one range.
    a.free(*r2);
    a.free(*r3);
    a.release();
    CHECK(a.freeRanges() == 1 && a.largestFree() == 256 && a.used() == 0 && a.allocations() == 0);
    // An invalid range is ignored.
    a.free(Range{});
    CHECK(a.quarantined() == 0);
}

static void growth()
{
    ArenaAllocator a(64);
    const auto r = a.alloc(48, 16);
    CHECK(r && !a.alloc(32, 16));
    // Grown: the tail is free and joins the free range before it ([48, 64) + [64, 128)).
    a.grow(128);
    CHECK(a.capacity() == 128 && a.freeRanges() == 1 && a.largestFree() == 80);
    const auto s = a.alloc(32, 16);
    CHECK(s && s->offset == 48);
    a.grow(100); // never smaller
    CHECK(a.capacity() == 128);
    // The capacity plan: doubling, room for twice the request, at most the cap; 0 = take the old path.
    const std::uint64_t MiB = 1 << 20;
    CHECK(grownCapacity(0, 0, 1 * MiB, 16 * MiB, 256 * MiB) == 16 * MiB);
    CHECK(grownCapacity(16 * MiB, 15 * MiB, 1 * MiB, 16 * MiB, 256 * MiB) == 32 * MiB);
    CHECK(grownCapacity(16 * MiB, 15 * MiB, 40 * MiB, 16 * MiB, 256 * MiB) == 128 * MiB);
    CHECK(grownCapacity(128 * MiB, 120 * MiB, 100 * MiB, 16 * MiB, 256 * MiB) == 256 * MiB);
    CHECK(grownCapacity(256 * MiB, 250 * MiB, 8 * MiB, 16 * MiB, 256 * MiB) == 0); // at the cap
    CHECK(grownCapacity(128 * MiB, 250 * MiB, 8 * MiB, 16 * MiB, 256 * MiB) == 0); // the cap cannot hold it
    CHECK(grownCapacity(0, 0, 10, 0, 100) >= 10); // no initial size: never a zero loop
}

// OT3-1821 (W4): the cap follows the device. Never past what it can make in one buffer, never past
// 256 MiB, and an unknown limit keeps today's.
static void deviceCap()
{
    const std::uint64_t MiB = 1 << 20;
    CHECK(arenaCap(256 * MiB) == 256 * MiB); // WebGPU's default, what a core device has at least
    CHECK(arenaCap(4096 * MiB) == 256 * MiB); // a bigger device: the arena still stops at 256
    CHECK(arenaCap(128 * MiB) == 128 * MiB);
    CHECK(arenaCap(0) == 256 * MiB); // the limits could not be read
    CHECK(arenaCap(~std::uint64_t(0)) == 256 * MiB); // WGPU_LIMIT_U64_UNDEFINED
    CHECK(arenaCap(100 * MiB + 3) == 100 * MiB); // a buffer size is a multiple of 4
    // The growth under it: the last doubling stops at the device's limit instead of making a buffer the
    // device refuses, and a geometry the arena cannot hold takes a buffer of its own (0).
    CHECK(grownCapacity(64 * MiB, 60 * MiB, 8 * MiB, 16 * MiB, arenaCap(96 * MiB)) == 96 * MiB);
    CHECK(grownCapacity(96 * MiB, 90 * MiB, 8 * MiB, 16 * MiB, arenaCap(96 * MiB)) == 0);
}

// Random geometry traffic over many frames against the invariants: aligned, disjoint, in bounds, a
// freed range never handed out again before release(), counts exact; growth as the scene does it.
static void stress()
{
    std::mt19937 rng(1020);
    ArenaAllocator a(4096);
    struct Live
    {
        Range r;
        std::uint64_t align;
    };
    std::vector<Live> live;
    std::vector<Range> held; // freed this frame
    std::uint64_t usedBytes = 0;
    const std::uint64_t strides[] = { 4, 12, 20, 32, 36, 44, 64 };
    int grows = 0, allocs = 0;
    for (int frame = 0; frame < 400; ++frame)
    {
        for (int op = 0; op < 20; ++op)
        {
            if (!live.empty() && rng() % 3 == 0)
            {
                const std::size_t k = rng() % live.size();
                a.free(live[k].r);
                usedBytes -= live[k].r.size;
                held.push_back(live[k].r);
                live.erase(live.begin() + static_cast<std::ptrdiff_t>(k));
                continue;
            }
            const std::uint64_t align = strides[rng() % 7];
            const std::uint64_t size = align * (1 + rng() % 40);
            auto r = a.alloc(size, align);
            if (!r)
            {
                const std::uint64_t cap = grownCapacity(a.capacity(), a.used(), size, 4096, 1 << 22);
                if (!cap)
                    continue;
                a.grow(cap);
                ++grows;
                r = a.alloc(size, align);
            }
            CHECK(r.has_value());
            if (!r)
                continue;
            ++allocs;
            CHECK(r->offset % align == 0 && r->size == size);
            for (const Range& h : held) // not one byte of a range freed this frame
                CHECK(r->offset + r->size <= h.offset || h.offset + h.size <= r->offset);
            live.push_back({ *r, align });
            usedBytes += size;
        }
        std::vector<Range> ranges;
        for (const Live& l : live)
            ranges.push_back(l.r);
        CHECK(disjoint(ranges, a.capacity()));
        CHECK(a.used() == usedBytes && a.allocations() == live.size());
        a.release(); // the frame's submit
        held.clear();
    }
    CHECK(grows > 0 && allocs > 1000);
    for (const Live& l : live)
        a.free(l.r);
    a.release();
    CHECK(a.freeRanges() == 1 && a.largestFree() == a.capacity() && a.used() == 0);
    a.clear();
    CHECK(a.capacity() == 0 && a.freeRanges() == 0);
}

static void rules()
{
    const std::uint64_t cap = 256u << 20;
    // Static, not instanced, a stride WebGPU addresses: in the arena.
    CHECK(vertexArenaEligible(false, false, 32, 32 * 1000, cap));
    // Streamed through the ring, instanced (groundcover), no stride, a stride not a multiple of 4,
    // nothing to store, or a quarter of the cap and more: the old path.
    CHECK(!vertexArenaEligible(true, false, 32, 32 * 1000, cap));
    CHECK(!vertexArenaEligible(false, true, 32, 32 * 1000, cap));
    CHECK(!vertexArenaEligible(false, false, 0, 32, cap));
    CHECK(!vertexArenaEligible(false, false, 30, 300, cap));
    CHECK(!vertexArenaEligible(false, false, 32, 0, cap));
    CHECK(vertexArenaEligible(false, false, 32, cap / 4, cap));
    CHECK(!vertexArenaEligible(false, false, 32, cap / 4 + 32, cap));
    // baseVertex at the far end of a 256 MiB arena still fits an int32.
    CHECK(baseVertexOf(cap - 12, 12) == static_cast<std::int32_t>((cap - 12) / 12));
    // The setting: on by default; ?wgarena=0 or __omwWgpuArena === false give the per-geometry
    // buffers; the URL wins.
    CHECK(arenaWanted(-1, -1));
    CHECK(!arenaWanted(0, -1));
    CHECK(!arenaWanted(0, 1));
    CHECK(arenaWanted(1, 0));
    CHECK(!arenaWanted(-1, 0));
    CHECK(arenaWanted(-1, 1));
}

// A scene pass of 1477 draws (88b3e8a1 balmora-street), each of its own geometry and primitive set,
// through the scene's EncoderStateCache and PassCommands: with a buffer per geometry and per index
// list every draw issues group 0, a vertex buffer and an index buffer (3 set* + the draw); with the
// arenas the two buffers are bound once for the pass and each drawIndexed carries the geometry's
// firstIndex/baseVertex (1 set* + the draw).
struct Calls : omw::wg::perf::PassCommandVisitor
{
    std::size_t vertex = 0, index = 0, groups = 0, draws = 0;
    std::vector<std::pair<std::uint32_t, std::int32_t>> starts;
    void setVertexBuffer(std::uint32_t, std::uint64_t, std::uint64_t, std::uint64_t) override { ++vertex; }
    void setIndexBuffer(std::uint64_t, std::uint32_t, std::uint64_t, std::uint64_t) override { ++index; }
    void setBindGroup(std::uint32_t, std::uint64_t, const std::uint32_t*, std::uint32_t) override { ++groups; }
    void drawIndexed(std::uint32_t, std::uint32_t, std::uint32_t firstIndex, std::int32_t baseVertex, std::uint32_t) override
    {
        ++draws;
        starts.emplace_back(firstIndex, baseVertex);
    }
};

static void passCalls()
{
    using namespace omw::wg::perf;
    const std::uint32_t kDraws = 1477, kStride = 32, kVerts = 300, kIndices = 900;
    static int buffers[2 * kDraws], group = 0, varena = 0, iarena = 0;
    for (int mode = 0; mode < 2; ++mode)
    {
        const bool arenas = mode == 1;
        EncoderStateCache enc;
        PassCommands cmds;
        ArenaAllocator vertices(64u << 20), indices(16u << 20);
        std::vector<std::pair<std::uint32_t, std::int32_t>> want;
        for (std::uint32_t d = 0; d < kDraws; ++d)
        {
            const std::uint32_t offs[2] = { d * 512, d * 512 + 256 }; // each draw's uniform blocks: a new ring slice
            if (enc.bindGroup(0, &group, offs, 2))
                cmds.setBindGroup(0, &group, offs, 2);
            const void* vb = &buffers[2 * d];
            const void* ib = &buffers[2 * d + 1];
            std::uint32_t firstIndex = 0;
            std::int32_t baseVertex = 0;
            if (arenas)
            {
                const auto v = vertices.alloc(kStride * kVerts, kStride);
                const auto i = indices.alloc(alignUp(kIndices * 2, 4), 4);
                CHECK(v && i);
                vb = &varena;
                ib = &iarena;
                baseVertex = baseVertexOf(v->offset, kStride);
                firstIndex = firstIndexOf(i->offset, 2);
            }
            if (enc.vertexBuffer(0, vb, 0, PassCommands::kWholeSize))
                cmds.setVertexBuffer(0, vb, 0, PassCommands::kWholeSize);
            if (enc.indexBuffer(ib, 1, 0, PassCommands::kWholeSize))
                cmds.setIndexBuffer(ib, 1, 0, PassCommands::kWholeSize);
            cmds.drawIndexed(kIndices, 1, firstIndex, baseVertex, 0);
            want.emplace_back(firstIndex, baseVertex);
        }
        Calls calls;
        CHECK(decodePassCommands(cmds.data(), cmds.words(), calls));
        CHECK(calls.draws == kDraws && calls.groups == kDraws);
        CHECK(calls.starts == want);
        if (!arenas)
        {
            CHECK(calls.vertex == kDraws && calls.index == kDraws);
            CHECK(enc.issued() == 3 * kDraws);
        }
        else
        {
            CHECK(calls.vertex == 1 && calls.index == 1);
            CHECK(enc.issued() == kDraws + 2);
            // Draw d reads its own vertices and indices: consecutive ranges, whole vertices/indices.
            CHECK(calls.starts[1].second == std::int32_t(kVerts) && calls.starts[1].first == kIndices);
            CHECK(calls.starts.back().second == std::int32_t((kDraws - 1) * kVerts));
        }
    }
}

int main()
{
    deviceCap();
    passCalls();
    alignment();
    quarantine();
    growth();
    stress();
    rules();
    return CHECK_DONE();
}
