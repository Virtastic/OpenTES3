// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-983: the per-draw cost helpers of the WebGPU scene path (wg_perf.hpp): dense name ids
// resolved once, redundant render pass state skipped, log-once without building the line, the
// "[gpu] perf" line, and the uniform block reuse rule.

#include "../wg_perf.hpp"
#include "check.hpp"

#include <cstring>
#include <string>

using namespace omw::wg::perf;

static void names()
{
    NameTable t;
    const std::uint32_t a = t.intern("osg_FrontMaterial_diffuse");
    const std::uint32_t b = t.intern("osg_ModelViewMatrix");
    CHECK(a != b);
    CHECK(t.intern("osg_FrontMaterial_diffuse") == a); // stable: a module loaded later shares the id
    CHECK(t.find("osg_ModelViewMatrix") == b);
    CHECK(t.find("never") == NameTable::kNone);
    CHECK(t.name(a) == "osg_FrontMaterial_diffuse");
    CHECK(t.name(12345).empty());
    CHECK(t.size() == 2);

    // The bridge resolves a name (osg::Uniform::getNameID, the builtin kind) once per id, however
    // many draws ask: a frame of 2785 draws x 53 uniforms resolved 53 names, not 147605.
    IdSlots<int> slots;
    int resolves = 0;
    for (int draw = 0; draw < 2785; ++draw)
        for (std::uint32_t id : { a, b })
            CHECK(slots.get(id, [&] { ++resolves; return int(id) * 10; }) == int(id) * 10);
    CHECK(resolves == 2);
    CHECK(slots.resolved() == 2);
    // An id far past the others grows the slots without disturbing them.
    CHECK(slots.get(1000, [&] { ++resolves; return 7; }) == 7);
    CHECK(slots.get(a, [&] { ++resolves; return -1; }) == int(a) * 10);
    CHECK(resolves == 3);
}

static void encoderState()
{
    EncoderStateCache c;
    int p1 = 0, p2 = 0, bg1 = 0, bg2 = 0, vb = 0, vb2 = 0, ib = 0;
    // The first of each is issued, the same again is not.
    CHECK(c.pipeline(&p1));
    CHECK(!c.pipeline(&p1));
    CHECK(c.pipeline(&p2));
    CHECK(c.pipeline(&p1));
    const std::uint32_t o1[2] = { 0, 256 }, o2[2] = { 0, 512 };
    CHECK(c.bindGroup(0, &bg1, o1, 2));
    CHECK(!c.bindGroup(0, &bg1, o1, 2));
    CHECK(c.bindGroup(0, &bg1, o2, 2)); // same group, another dynamic offset: issued
    CHECK(!c.bindGroup(0, &bg1, o2, 2));
    CHECK(c.bindGroup(1, &bg1, nullptr, 0)); // another index is its own slot
    CHECK(!c.bindGroup(1, &bg1, nullptr, 0));
    CHECK(c.bindGroup(1, &bg2, nullptr, 0));
    // Bind groups stay bound across a pipeline change (WebGPU): still skipped.
    CHECK(c.pipeline(&p2));
    CHECK(!c.bindGroup(1, &bg2, nullptr, 0));
    // Vertex buffers per slot, offset and size included.
    CHECK(c.vertexBuffer(2, &vb, 0, 16));
    CHECK(!c.vertexBuffer(2, &vb, 0, 16)); // the constant attribute, bound once per pass
    CHECK(c.vertexBuffer(2, &vb, 16, 16));
    CHECK(c.vertexBuffer(0, &vb2, 0, ~0ull));
    CHECK(!c.vertexBuffer(0, &vb2, 0, ~0ull));
    CHECK(c.indexBuffer(&ib, 1, 0, ~0ull));
    CHECK(!c.indexBuffer(&ib, 1, 0, ~0ull));
    CHECK(c.indexBuffer(&ib, 2, 0, ~0ull)); // another format
    // A new pass encoder has nothing bound: everything is issued again.
    c.reset();
    CHECK(c.pipeline(&p2));
    CHECK(c.bindGroup(1, &bg2, nullptr, 0));
    CHECK(c.vertexBuffer(2, &vb, 16, 16));
    CHECK(c.indexBuffer(&ib, 2, 0, ~0ull));
    // Untracked shapes are always issued (an index past 4 groups, more than 8 offsets, null).
    std::uint32_t many[9] = {};
    CHECK(c.bindGroup(0, &bg1, many, 9));
    CHECK(c.bindGroup(0, &bg1, many, 9));
    CHECK(c.bindGroup(5, &bg1, nullptr, 0));
    CHECK(c.vertexBuffer(9, &vb, 0, 4));
    CHECK(c.vertexBuffer(9, &vb, 0, 4));
    CHECK(c.pipeline(nullptr));
    CHECK(c.pipeline(nullptr));
    CHECK(c.skipped() == 8);
    CHECK(c.issued() + c.skipped() == 32);
    c.clearCounts();
    CHECK(c.issued() == 0 && c.skipped() == 0);
}

// A draw loop shaped like the old and new Scene::draw: per draw one pipeline, two bind groups (the
// uniform group with fresh offsets, the texture group), three vertex buffers and an index buffer.
static void drawLoop()
{
    EncoderStateCache c;
    int pipe = 0, texGroup = 0, uniGroup = 0, constant = 0, geom = 0, ib = 0;
    std::uint64_t old = 0;
    for (std::uint32_t d = 0; d < 100; ++d)
    {
        const std::uint32_t offs[2] = { d * 512, d * 512 + 256 };
        old += 7; // the old draw issued all seven every time
        c.pipeline(&pipe);
        c.bindGroup(0, &uniGroup, offs, 2);
        c.bindGroup(1, &texGroup, nullptr, 0);
        c.vertexBuffer(0, &geom, 0, ~0ull);
        c.vertexBuffer(1, &geom, 256, ~0ull);
        c.vertexBuffer(2, &constant, 0, 16);
        c.indexBuffer(&ib, 1, 0, ~0ull);
    }
    // 100 draws of one material on one mesh (a wall of identical tiles): the uniform group per
    // draw, the rest once.
    CHECK(c.issued() == 100 + 6);
    CHECK(c.skipped() == old - 106);
}

static void seen()
{
    SeenKeys s;
    const std::uint64_t k1 = mixKey(3, 1, 0x1000), k2 = mixKey(3, 2, 0x1000), k3 = mixKey(3, 1, 0x2000);
    CHECK(k1 != k2 && k1 != k3 && k2 != k3);
    CHECK(mixKey(1, 2) != mixKey(2, 1));
    CHECK(s.first(k1));
    CHECK(!s.first(k1));
    CHECK(s.first(k2));
    CHECK(s.first(k3));
    // The old path built the key and the line for each of the 9451 missing textures of a frame;
    // now only the distinct ones are formatted.
    int built = 0;
    for (int i = 0; i < 9451; ++i)
        if (s.first(mixKey(3, std::uint64_t(i % 4), 0x1000)))
            ++built;
    CHECK(built == 2); // units 0 and 3 were new (1 and 2 seen above)
}

static void window()
{
    PerfWindow w(5000.0);
    CHECK(!w.due(1000.0)); // starts the window, nothing added
    FramePerf f;
    f.draws = 2785;
    f.primitives = 2900;
    f.drawMs = 40.0;
    f.frameMs = 60.0;
    f.submitMs = 2.0;
    f.pipelinesCreated = 1;
    f.bindGroupsCreated = 4;
    f.writeBuffers = 3;
    f.writeBufferBytes = 3 * 1024;
    f.uniformBlocks = 5570;
    f.uniformBlocksReused = 570;
    f.uniformBytes = 2048 * 1024;
    f.uniformLookups = 147605;
    f.encoderCalls = 20000;
    f.encoderSkipped = 5000;
    f.glSkipped = 6000; // b7c67860 follow-up: ~4 OSG state calls a draw no longer reach WebGL
    w.add(f);
    f.frameMs = 80.0;
    f.pipelinesCreated = 0;
    f.opaqueDepthCopies = 1; // OT3-984: one of the two frames had soft particles
    w.add(f);
    CHECK(!w.due(5999.0));
    CHECK(w.due(6000.0));
    CHECK(w.frames() == 2);
    CHECK_NEAR(w.avgMs(&FramePerf::frameMs), 70.0, 1e-9);
    CHECK_NEAR(w.maxFrameMs(), 80.0, 1e-9);
    CHECK_NEAR(w.avg(&FramePerf::pipelinesCreated), 0.5, 1e-9);
    const std::string line = w.line(4242, 6000.0);
    CHECK(line.rfind("[gpu] perf frame 4242 (2 frames, 5.0 s): per frame draws=2785.0 prims=2900.0 drawMs=40.00 "
                     "frameMs=70.00 (max 80.00) submitMs=2.00 pipelines=0.50 bindGroups=4.00 writeBuffer=3.0/3.0KiB ",
              0)
        == 0);
    CHECK(line.find("uniformBlocks=5570.0 reused=570.0 uniformKiB=2048.0 lookups=147605.0 encoder=20000.0 skipped=5000.0 "
                    "geometryUploads=0.00 opaqueDepth=0.50 glSkipped=6000.0")
        != std::string::npos);
    w.restart(6000.0);
    CHECK(w.frames() == 0);
    CHECK(!w.due(10999.0));
    w.add(f);
    CHECK(w.due(11000.0));
}

static void blockReuse()
{
    BlockMemo m;
    CHECK(!m.reusable(1, true)); // nothing written yet
    m.remember(1, 0, 768);
    CHECK(m.reusable(1, true));
    CHECK(!m.reusable(1, false)); // other bytes: a new slice
    CHECK(!m.reusable(2, true)); // the ring rewound: the old slice is gone
    m.remember(2, 1, 0);
    CHECK(m.reusable(2, true) && m.chunk == 1 && m.offset == 0);
}

// OT3-983 (b7c67860 follow-up): the per-draw casts of the state's attributes. The cache must give
// exactly what dynamic_cast gives, for every object of a type it has seen (any address), for an
// unrelated type (null), across a virtual base (osg::Object : virtual osg::Referenced) and for a
// cast whose result is not at the source address.
namespace castfixture
{
    struct Referenced
    {
        virtual ~Referenced() = default;
        int refs = 0;
    };
    struct Object : virtual Referenced
    {
        int name = 0;
    };
    struct Attribute : Object
    {
        int type = 0;
    };
    struct Blend : Attribute
    {
        int src = 1, dst = 2;
    };
    struct Depth : Attribute
    {
        double zNear = 0.0, zFar = 1.0;
    };
    struct AutoDepth : Depth
    {
        bool reversed = true;
    };
    struct Other
    {
        virtual ~Other() = default;
        double pad[3] = { 0, 0, 0 };
    };
    struct Mixed : Other, Depth // Depth (and its Attribute) is not at Mixed's address
    {
        int extra = 7;
    };
}

static void typeCasts()
{
    using namespace castfixture;
    TypeCastCache<Depth, Attribute> toDepth;
    TypeCastCache<AutoDepth, Depth> toAuto;
    TypeCastCache<Other, Attribute> toOther;
    Blend b1, b2;
    Depth d1, d2;
    AutoDepth a1, a2;
    Mixed m1, m2;
    const Attribute* all[] = { &b1, &d1, &a1, &m1, &b2, &d2, &a2, &m2, &d1, &a1 };
    for (int round = 0; round < 3; ++round)
        for (const Attribute* at : all)
        {
            CHECK(toDepth.cast(at) == dynamic_cast<const Depth*>(at));
            CHECK(toOther.cast(at) == dynamic_cast<const Other*>(at));
            const Depth* d = dynamic_cast<const Depth*>(at);
            if (d)
                CHECK(toAuto.cast(d) == dynamic_cast<const AutoDepth*>(d));
        }
    // The cross-cast really moves the pointer (Other sits before Depth in Mixed), and the cache does too.
    CHECK(static_cast<const void*>(toOther.cast(&m2)) != static_cast<const void*>(static_cast<const Attribute*>(&m2)));
    CHECK(toOther.cast(&m2) == static_cast<const Other*>(&m2));
    CHECK(toDepth.cast(&b1) == nullptr && toDepth.cast(nullptr) == nullptr);
    // Four dynamic types per cache: one real cast each, everything after that a hit.
    CHECK(toDepth.misses() == 4u);
    CHECK(toOther.misses() == 4u);
    CHECK(toAuto.misses() == 3u); // Depth, AutoDepth, Mixed
    CHECK(toDepth.hits() > 20);
    // More dynamic types than entries: still exact, only more real casts.
    TypeCastCache<Depth, Attribute, 2> small;
    for (int round = 0; round < 3; ++round)
        for (const Attribute* at : all)
            CHECK(small.cast(at) == dynamic_cast<const Depth*>(at));
}

static void valueMemo()
{
    ValueMemo<3, double> memo;
    int computed = 0;
    const double a[3] = { 1.0, 2.0, 3.0 }, b[3] = { 1.0, 2.0, 4.0 };
    auto sum = [&](const double* k) {
        return [&computed, k] {
            ++computed;
            return k[0] + k[1] + k[2];
        };
    };
    CHECK_NEAR(memo.get(a, sum(a)), 6.0, 0.0);
    CHECK_NEAR(memo.get(a, sum(a)), 6.0, 0.0);
    CHECK(computed == 1);
    CHECK_NEAR(memo.get(b, sum(b)), 7.0, 0.0); // other bits: computed again
    CHECK_NEAR(memo.get(a, sum(a)), 6.0, 0.0); // one entry: a again is a miss
    CHECK(computed == 3);
    const double z[3] = { 0.0, 0.0, 0.0 }, nz[3] = { -0.0, 0.0, 0.0 };
    memo.get(z, sum(z));
    memo.get(nz, sum(nz)); // -0.0 is other bits: a miss, never a wrong hit
    CHECK(computed == 5);
    memo.reset();
    memo.get(nz, sum(nz));
    CHECK(computed == 6);
    CHECK(memo.hits() == 1u);
}

int main()
{
    typeCasts();
    valueMemo();
    names();
    encoderState();
    drawLoop();
    seen();
    window();
    blockReuse();
    return CHECK_DONE();
}
