// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-983: the per-draw cost helpers of the WebGPU scene path (wg_perf.hpp): dense name ids
// resolved once, redundant render pass state skipped, log-once without building the line, the
// "[gpu] perf" line, and the uniform block reuse rule.

#include "../wg_perf.hpp"
#include "check.hpp"

#include <cstring>
#include <map>
#include <string>
#include <set>
#include <vector>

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
    f.osgFinds = 120; // 5e0d6f72 follow-up: OSG map searches left (~90 a draw before the memos)
    f.attributePlansReused = 2700;
    f.pipelineKeyMemo = 1900;
    f.passReplays = 12; // OT3-1017: one JS call per pass, not ~4.9 a draw
    f.passCommands = 13500;
    f.arenaDraws = 1400; // OT3-1020: draws whose geometry is in the vertex arena
    f.gatherMs = 9.0; // and where the recorded frame goes beside drawMs
    f.bindMs = 6.5;
    f.replayMs = 1.25;
    f.timedDraws = 350; // OT3-1023: the timed draws (one call in DrawTimeSampler::kEvery)
    f.drawCalls = 2800;
    f.bindGroupMemo = 2600; // and the bind groups found by their program group's memo
    f.uniformsSame = 30000; // OT3-1025: members answered with their last write's token
    f.uniformsKept = 24000; // and of those, answers the bridge kept without asking
    f.fastLeaves = 2700; // OT3-1029: leaves the WebGPU leaf drew
    f.textureGroupMemo = 2650; // OT3-1029 (round 7): texture groups bound from TextureBindMemo
    f.uniformBatchesSparse = 2900; // and blocks gone through at their kept batch's answered asks only
    f.appliedAnswers = 9000; // OT3-1029 (round 8): answers from the leaf's apply records
    f.drawBlocksDirect = 2700; // per-draw matrix blocks without a batch
    f.drawRecords = 2600; // draws bound from their geometry's kept draw record
    f.uniformSlices = 2850; // OT3-1029 (round 9): blocks bound at a slice of the frame with their idents
    f.sameGraphLeaves = 160; // leaves under the previous leaf's StateGraph
    f.sameMeshLeaves = 30; // and with its drawable
    f.keptDraws = 2300; // OT3-1029 (round 11): draws kept from an earlier frame
    f.keptRefused = 10; // kept draws the scene refused (drawn in full)
    f.keepRecords = 40; // records made by full draws
    f.fastBinds = 1100; // OT3-1514 (BR1): draws bound by the same-state fast path
    f.fastBindBlocks = 3300; // and the blocks and texture groups bound again without an ask
    f.fastBindGroups = 1000;
    f.keepMisses[1] = 100; // leaves without a record (not a miss: not in keepMiss=)
    f.keepMisses[3] = 20; // records whose geometry moved (animated)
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
                    "geometryUploads=0.00 opaqueDepth=0.50 glSkipped=6000.0 osgFinds=120.0 plans=2700.0 keyMemo=1900.0")
        != std::string::npos);
    CHECK(line.size() == std::strlen(line.c_str())); // fits the buffer: nothing cut
    CHECK(line.find("keyMemo=1900.0 replays=12.0 batched=13500.0 ") != std::string::npos);
    const char* tail = "batched=13500.0 arena=1400.0 gatherMs=9.00 bindMs=6.50 replayMs=1.25 timed=350.0 bgMemo=2600.0 "
                       "same=30000.0 kept=24000.0 leaves=2700.0 texMemo=2650.0 sparse=2900.0 applied=9000.0 direct=2700.0 "
                       "records=2600.0 slices=2850.0 sameGraph=160.0 sameMesh=30.0 keptDraws=2300.0 keepMiss=30.0 "
                       "keepRecords=40.0 fastBinds=1100.0 fastBlocks=3300.0 fastGroups=1000.0";
    CHECK(line.rfind(tail) == line.size() - std::strlen(tail));
    // OT3-1029 (round 11): the misses by verdict (wg_keep.hpp: 1 none, 3 geometry; 8 the scene's refusals)
    CHECK_NEAR(w.keepMissesAvg(), 30.0, 1e-9);
    CHECK_NEAR(w.keepMissesAvg(1), 100.0, 1e-9);
    CHECK_NEAR(w.keepMissesAvg(3), 20.0, 1e-9);
    CHECK_NEAR(w.keepMissesAvg(8), 10.0, 1e-9);
    w.restart(6000.0);
    CHECK(w.frames() == 0);
    CHECK(!w.due(10999.0));
    w.add(f);
    CHECK(w.due(11000.0));
}

// OT3-1023: one Scene::draw call in kEvery is timed (each timer is a performance.now() through JS);
// the frame's sums are scaled by calls / timed calls; the bridge's timedNext() predicts the next tick.
static void drawTimes()
{
    DrawTimeSampler s;
    FramePerf f;
    int timed = 0;
    for (int i = 0; i < 1477; ++i)
    {
        const bool predicted = s.timedNext();
        const bool t = s.tick(f);
        CHECK(t == predicted);
        CHECK(t == (i % 8 == 0));
        if (t)
        {
            ++timed;
            f.drawMs += 0.004; // 4 us each
            f.bindMs += 0.002;
            f.gatherMs += 0.001;
        }
    }
    CHECK(DrawTimeSampler::kEvery == 8);
    CHECK(f.drawCalls == 1477 && f.timedDraws == std::uint64_t(timed) && timed == 185);
    DrawTimeSampler::scale(f);
    // 185 timed draws of 4 us stand for 1477: 5.908 ms.
    CHECK_NEAR(f.drawMs, 1477 * 0.004, 1e-9);
    CHECK_NEAR(f.bindMs, 1477 * 0.002, 1e-9);
    CHECK_NEAR(f.gatherMs, 1477 * 0.001, 1e-9);
    // The count runs across frames: a frame of 3 calls is timed when its turn comes.
    FramePerf g;
    int gTimed = 0;
    for (int i = 0; i < 3; ++i)
        gTimed += s.tick(g) ? 1 : 0;
    CHECK(g.drawCalls == 3 && g.timedDraws == std::uint64_t(gTimed));
    FramePerf none;
    none.drawCalls = 5;
    none.drawMs = 1.0; // nothing was timed: the sums say nothing
    DrawTimeSampler::scale(none);
    CHECK(none.drawMs == 0.0);
}

// OT3-1503 (WT1): a disabled sampler times nothing but still counts; the switch's precedence.
static void drawTimersOff()
{
    DrawTimeSampler s;
    s.enabled = false;
    FramePerf f;
    for (int i = 0; i < 1477; ++i)
    {
        CHECK(!s.timedNext());
        CHECK(!s.tick(f));
    }
    CHECK(f.drawCalls == 1477 && f.timedDraws == 0);
    f.drawMs = 1.0;
    DrawTimeSampler::scale(f);
    CHECK(f.drawMs == 0.0);
    CHECK(drawTimersWanted(1, 0, 0) && !drawTimersWanted(0, 1, 1)); // the URL wins
    CHECK(drawTimersWanted(-1, 1, 0) && !drawTimersWanted(-1, 0, 1)); // then the flag
    CHECK(drawTimersWanted(-1, -1, 1) && !drawTimersWanted(-1, -1, 0)); // test bake on, release off
}

// OT3-1029 (round 9): the frame's block slices by their members' idents. A block's bytes are a function
// of its layout and what each member was last written from (packUniform* from the values alone; a member
// never written is zero), so a hit must give a slice whose bytes are the block's: modelled here with
// three "programs" sharing a layout, random writes from a few sources and versions, and the bytes of each
// member a function of its ident.
static void blockSlices()
{
    // identShare: 0 for a member never written; the XOR over members moves by a member's change alone.
    CHECK(identShare(3, ValueIdent()) == 0);
    int a = 0, b = 0;
    CHECK(identShare(0, ValueIdent{ &a, 1 }) != identShare(1, ValueIdent{ &a, 1 })); // by position
    CHECK(identShare(0, ValueIdent{ &a, 1 }) != identShare(0, ValueIdent{ &a, 2 })); // by version
    CHECK(identShare(0, ValueIdent{ &a, 1 }) != identShare(0, ValueIdent{ &b, 1 })); // by source
    CHECK(identShare(0, ValueIdent{ nullptr, 7 }) != 0); // a token alone names values too

    BlockSliceCache c;
    ValueIdent ids[3] = { { &a, 1 }, { nullptr, 9 }, {} };
    std::uint64_t h = 0;
    for (std::size_t i = 0; i < 3; ++i)
        h ^= identShare(i, ids[i]);
    CHECK(!c.find(1, h, ids, 3, 5)); // nothing kept
    c.keep(1, h, ids, 3, 5, 2, 768);
    const BlockSliceCache::Slice* s = c.find(1, h, ids, 3, 5);
    CHECK(s && s->chunk == 2 && s->offset == 768);
    CHECK(!c.find(2, h, ids, 3, 5)); // another layout
    CHECK(!c.find(1, h, ids, 3, 6)); // the ring rewound: another frame
    CHECK(!c.find(1, h, ids, 2, 5)); // another member count
    ValueIdent other[3] = { { &a, 2 }, { nullptr, 9 }, {} };
    CHECK(!c.find(1, h, other, 3, 5)); // the same hash, other idents: checked member by member
    c.keep(0, h, ids, 3, 5, 0, 0); // layout 0 is never kept
    CHECK(!c.find(0, h, ids, 3, 5));
    c.keep(1, h, ids, 3, 6, 0, 256); // a new frame: the old frame's entries are gone
    CHECK(!c.find(1, h, ids, 3, 5));
    CHECK(c.find(1, h, ids, 3, 6) && c.find(1, h, ids, 3, 6)->offset == 256);

    // The model: 3 blocks of one 4-member layout, a frame of 400 draws, 6 frames.
    std::uint64_t rng = 1029;
    auto next = [&] {
        rng ^= rng << 13;
        rng ^= rng >> 7;
        rng ^= rng << 17;
        return rng;
    };
    int sources[5] = {};
    auto bytesOf = [](const ValueIdent& v) { return v.source || v.version ? identShare(0, v) | 1 : 0ull; };
    struct Plan
    {
        ValueIdent idents[4];
        std::uint64_t mirror[4] = {}, hash = 0;
    } plans[3];
    std::size_t hits = 0, misses = 0, wrong = 0;
    for (std::uint64_t frame = 1; frame <= 6; ++frame)
    {
        std::vector<std::vector<std::uint64_t>> ring;
        for (int draw = 0; draw < 400; ++draw)
        {
            Plan& p = plans[next() % 3];
            const std::size_t writes = next() % 3;
            for (std::size_t w = 0; w < writes; ++w)
            {
                const std::size_t m = next() % 4;
                const ValueIdent now = next() % 4 == 0 ? ValueIdent{ nullptr, 100 + next() % 3 }
                                                       : ValueIdent{ &sources[next() % 5], next() % 2 };
                p.hash ^= identShare(m, p.idents[m]) ^ identShare(m, now);
                p.idents[m] = now;
            }
            std::uint64_t h2 = 0;
            for (std::size_t m = 0; m < 4; ++m)
                h2 ^= identShare(m, p.idents[m]);
            CHECK(h2 == p.hash); // the incremental hash is the hash of the idents
            if (const BlockSliceCache::Slice* hit = c.find(7, p.hash, p.idents, 4, frame))
            {
                ++hits;
                for (std::size_t m = 0; m < 4; ++m)
                {
                    p.mirror[m] = ring[hit->offset][m]; // the slice's bytes into the mirror
                    if (p.mirror[m] != bytesOf(p.idents[m]))
                        ++wrong;
                }
            }
            else
            {
                ++misses;
                for (std::size_t m = 0; m < 4; ++m)
                    p.mirror[m] = bytesOf(p.idents[m]); // written
                ring.push_back(std::vector<std::uint64_t>(p.mirror, p.mirror + 4));
                c.keep(7, p.hash, p.idents, 4, frame, 0, ring.size() - 1);
            }
        }
    }
    CHECK(wrong == 0);
    CHECK(hits > 500 && misses > 500); // (937 and 1463 with this seed: both paths taken often)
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

// OT3-983 (5e0d6f72 follow-up): a std::map node kept while the map only grows (osg::State's stacks,
// PerContextProgram's last-applied list).
static void findMemo()
{
    using Map = std::map<unsigned, int>;
    Map m{ { 1, 10 }, { 5, 50 } };
    FindMemo<Map> memo;
    const std::uint64_t finds0 = gOsgFinds;
    // A hit: the same node, no search, however many draws ask.
    const int* a = memo.find(m, 5);
    CHECK(a && *a == 50);
    for (int draw = 0; draw < 1000; ++draw)
        CHECK(memo.find(m, 5) == a);
    CHECK(memo.finds() == 1u);
    CHECK(memo.hits() == 1000u);
    CHECK(gOsgFinds - finds0 == 1u);
    // The value is read through the node: a change OSG makes in place is seen.
    m[5] = 51;
    CHECK(*memo.find(m, 5) == 51);
    // Inserts elsewhere keep the node (std::map nodes never move): still a hit.
    for (unsigned k = 100; k < 200; ++k)
        m[k] = int(k);
    CHECK(memo.find(m, 5) == a);
    CHECK(memo.finds() == 1u);

    // A miss is remembered until the map grows; then searched again (the insert may be the key).
    FindMemo<Map> miss;
    CHECK(miss.find(m, 7) == nullptr);
    CHECK(miss.find(m, 7) == nullptr);
    CHECK(miss.finds() == 1u);
    m[300] = 3; // grew, not the key
    CHECK(miss.find(m, 7) == nullptr);
    CHECK(miss.finds() == 2u);
    m[7] = 70; // the key arrives (State::applyMode creating a mode's stack)
    const int* seven = miss.find(m, 7);
    CHECK(seven && *seven == 70);
    CHECK(miss.finds() == 3u);
    CHECK(miss.find(m, 7) == seven);
    CHECK(miss.finds() == 3u);

    // A map smaller than the largest size the memo saw (an erase, a clear) is searched again.
    CHECK(memo.find(m, 5) == a); // sees the map at its current size
    m.erase(5);
    CHECK(memo.find(m, 5) == nullptr);
    CHECK(memo.finds() == 2u);
    m.clear();
    m[5] = 5;
    const int* refilled = memo.find(m, 5); // 1 < the size seen: searched, the new node
    CHECK(refilled && *refilled == 5);
    CHECK(memo.finds() == 3u);
    // Another map (another State, another unit's map) is searched, not answered from this one.
    Map other{ { 5, 500 } };
    const int* o = memo.find(other, 5);
    CHECK(o && *o == 500);
    // reset() forgets everything (the bridge: each frame start, each new State).
    memo.reset();
    CHECK(memo.find(other, 5) == o);
    CHECK(memo.finds() == 5u);
}

// OT3-983 (5e0d6f72 follow-up): per (program, name id) slots, filled once per epoch.
static void ownerSlots()
{
    struct Slot
    {
        int location = -7; // a fresh slot is value-initialised
        int asks = 0;
    };
    OwnerSlots<Slot> slots;
    int progA = 0, progB = 0;
    int fills = 0;
    auto ask = [&](const void* owner, std::uint32_t id, std::uint64_t epoch) -> Slot& {
        bool fresh = false;
        Slot& s = slots.at(owner, id, epoch, fresh);
        if (fresh)
        {
            CHECK(s.location == -7 && s.asks == 0);
            s.location = int(id) * 2;
            ++fills;
        }
        ++s.asks;
        return s;
    };
    // 1540 draws x 3 uniforms of one program: three fills, not 4620 searches.
    for (int draw = 0; draw < 1540; ++draw)
        for (std::uint32_t id : { 0u, 3u, 9u })
            CHECK(ask(&progA, id, 1).location == int(id) * 2);
    CHECK(fills == 3);
    CHECK(slots.fills() == 3u);
    // Another program has its own slots (its locations differ).
    ask(&progB, 3, 1);
    CHECK(fills == 4);
    CHECK(ask(&progA, 3, 1).asks == 1541);
    // A link anywhere moves the epoch: every slot of every program starts over on its next ask.
    CHECK(ask(&progA, 3, 2).asks == 1);
    CHECK(fills == 5);
    CHECK(ask(&progA, 0, 2).asks == 1); // the owner's other slots were dropped with the epoch
    CHECK(ask(&progB, 3, 2).asks == 1);
    CHECK(fills == 7);
    CHECK(slots.epochResets() == 4u); // each owner's first epoch (2), then the link (2)
    CHECK(slots.owners() == 2u);
    // An owner that goes away takes its slots (a new one at its address starts empty).
    slots.forget(&progA);
    CHECK(slots.owners() == 1u);
    CHECK(ask(&progA, 3, 2).asks == 1);

    // OT3-1025: a batch finds the owner once (of) and then each id (in): the same slots as at().
    auto* b = slots.of(&progB, 2);
    bool fresh = true;
    CHECK(slots.in(b, 3, fresh).asks == 1 && !fresh);
    CHECK(&slots.in(b, 3, fresh) == &ask(&progB, 3, 2));
    CHECK(slots.in(b, 40, fresh).location == -7 && fresh); // a new id grows the owner's slots
    auto* c = slots.of(&progB, 3); // a link: the owner's slots start over
    CHECK(c == b);
    slots.in(c, 3, fresh);
    CHECK(fresh);
}

// OT3-1025: value tokens. A source keeps its token while it and its version are the same; another
// source or version gets a new one, never one given before. The source is held while remembered:
// with a raw address a freed uniform's successor at the same address and with the same modified
// count (OSG frees a light list's uniforms every few frames) would keep the stale token.
static void sourceTokens()
{
    struct Obj
    {
        int refs = 0;
    };
    struct Held // an osg::ref_ptr's shape: holds a reference while set
    {
        Obj* p = nullptr;
        Held() = default;
        Held(const Held&) = delete;
        Held& operator=(const Held&) = delete;
        ~Held()
        {
            if (p)
                --p->refs;
        }
        Held& operator=(Obj* q)
        {
            if (q)
                ++q->refs;
            if (p)
                --p->refs;
            p = q;
            return *this;
        }
        Obj* get() const { return p; }
    };
    Obj a, b;
    std::set<std::uint64_t> given;
    {
        SourceToken<Held> t;
        CHECK(t.of(static_cast<Obj*>(nullptr), 0) == 0); // no source: no promise
        const std::uint64_t ta = t.of(&a, 1);
        CHECK(ta != 0);
        CHECK(given.insert(ta).second);
        CHECK(a.refs == 1); // held while remembered
        CHECK(t.of(&a, 1) == ta); // the same source and version: the same token
        const std::uint64_t ta2 = t.of(&a, 2); // modified: a new token
        CHECK(ta2 != ta && given.insert(ta2).second);
        const std::uint64_t tb = t.of(&b, 2); // another source with the same version: a new token
        CHECK(tb != ta2 && given.insert(tb).second);
        CHECK(a.refs == 0 && b.refs == 1); // a released, b held
        const std::uint64_t ta3 = t.of(&a, 1); // back to the first: still a new token (not ta)
        CHECK(given.insert(ta3).second);
        SourceToken<Held> other;
        CHECK(given.insert(other.of(&a, 1)).second); // another slot never shares a token
        CHECK(a.refs == 2);
    }
    CHECK(a.refs == 0 && b.refs == 0); // dropped with the slots
    CHECK(newValueToken() > *given.rbegin());
}

// OT3-983 (5e0d6f72 follow-up): the previous primitive's pipeline by its key bytes.
static void lastBytes()
{
    LastBytesMemo<int> memo;
    const std::vector<std::uint8_t> k1{ 1, 2, 3, 4 }, k2{ 1, 2, 3, 5 }, k3{ 1, 2, 3 };
    CHECK(memo.get(k1) == nullptr); // nothing remembered
    memo.remember(k1, 11);
    CHECK(memo.get(k1) && *memo.get(k1) == 11);
    CHECK(memo.get(k2) == nullptr); // one byte differs
    CHECK(memo.get(k3) == nullptr); // a prefix is another key
    memo.remember(k2, 22);
    CHECK(memo.get(k1) == nullptr); // one entry
    CHECK(*memo.get(k2) == 22);
    memo.reset();
    CHECK(memo.get(k2) == nullptr);
    CHECK(memo.hits() == 3u);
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

// OT3-1017: the scene pass's encoder calls recorded as words and replayed by one JS call. The host
// decoder is the JS replay's twin (server/test/webgpu-perf.test.ts runs the JS body on the same list):
// what a recorded frame replays must be exactly the calls the direct path would have made.
struct Recorder : PassCommandVisitor
{
    std::vector<std::string> calls;
    static std::string h(std::uint64_t v) { return std::to_string(v); }
    void setPipeline(std::uint64_t p) override { calls.push_back("pipeline " + h(p)); }
    void setBindGroup(std::uint32_t i, std::uint64_t g, const std::uint32_t* o, std::uint32_t n) override
    {
        std::string s = "group " + std::to_string(i) + " " + h(g);
        for (std::uint32_t k = 0; k < n; ++k)
            s += " " + std::to_string(o[k]);
        calls.push_back(s);
    }
    void setVertexBuffer(std::uint32_t slot, std::uint64_t b, std::uint64_t off, std::uint64_t size) override
    {
        calls.push_back("vertex " + std::to_string(slot) + " " + h(b) + " " + h(off) + " "
            + (size == PassCommands::kWholeSize ? std::string("whole") : h(size)));
    }
    void setIndexBuffer(std::uint64_t b, std::uint32_t fmt, std::uint64_t off, std::uint64_t size) override
    {
        calls.push_back("index " + h(b) + " " + std::to_string(fmt) + " " + h(off) + " "
            + (size == PassCommands::kWholeSize ? std::string("whole") : h(size)));
    }
    void draw(std::uint32_t a, std::uint32_t b, std::uint32_t c, std::uint32_t d) override
    {
        calls.push_back("draw " + std::to_string(a) + " " + std::to_string(b) + " " + std::to_string(c) + " "
            + std::to_string(d));
    }
    void drawIndexed(std::uint32_t a, std::uint32_t b, std::uint32_t c, std::int32_t base, std::uint32_t d) override
    {
        calls.push_back("drawIndexed " + std::to_string(a) + " " + std::to_string(b) + " " + std::to_string(c) + " "
            + std::to_string(base) + " " + std::to_string(d));
    }
    void setViewport(const float* f) override
    {
        char buf[128];
        std::snprintf(buf, sizeof buf, "viewport %g %g %g %g %g %g", f[0], f[1], f[2], f[3], f[4], f[5]);
        calls.push_back(buf);
    }
    void beginOcclusionQuery(std::uint32_t q) override { calls.push_back("beginQuery " + std::to_string(q)); }
    void endOcclusionQuery() override { calls.push_back("endQuery"); }
};

static void passCommands()
{
    PassCommands c;
    CHECK(c.empty());
    CHECK(c.words() == 0);
    // Handles above 4 GiB (MEMORY64 heaps reach 8 GiB): both halves survive.
    const void* pipe = reinterpret_cast<const void*>(std::uintptr_t(0x1234));
    const void* group = reinterpret_cast<const void*>(std::uintptr_t(sizeof(void*) == 8 ? 0x1'8000'0010ull : 0x8000'0010u));
    const void* vbuf = reinterpret_cast<const void*>(std::uintptr_t(0x40));
    const void* ibuf = reinterpret_cast<const void*>(std::uintptr_t(0x80));
    const std::uint32_t offsets[2] = { 256, 0xFFFFFF00u };
    c.setViewport(0.f, 0.f, 1280.f, 720.f, 0.f, 1.f);
    c.setPipeline(pipe);
    c.setBindGroup(0, group, offsets, 2);
    c.setBindGroup(1, group, nullptr, 0);
    c.setVertexBuffer(0, vbuf, 0, PassCommands::kWholeSize);
    c.setVertexBuffer(3, vbuf, 512, 16);
    c.setIndexBuffer(ibuf, 1, 0, PassCommands::kWholeSize);
    c.beginOcclusionQuery(7);
    c.drawIndexed(36, 1, 0, -4, 0);
    c.endOcclusionQuery();
    c.draw(3, 2, 1, 0);
    CHECK(c.commands() == 11);
    CHECK(c.words() == 7 + 3 + (5 + 2) + 5 + 8 + 8 + 8 + 2 + 6 + 1 + 5);
    Recorder r;
    CHECK(decodePassCommands(c.data(), c.words(), r));
    const std::string g = std::to_string(reinterpret_cast<std::uintptr_t>(group));
    const std::vector<std::string> want = { "viewport 0 0 1280 720 0 1", "pipeline 4660", "group 0 " + g + " 256 4294967040",
        "group 1 " + g, "vertex 0 64 0 whole", "vertex 3 64 512 16", "index 128 1 0 whole", "beginQuery 7",
        "drawIndexed 36 1 0 -4 0", "endQuery", "draw 3 2 1 0" };
    CHECK(r.calls == want);

    // Malformed lists are refused, not half-read: an unknown op, a command cut short, offsets past the end.
    Recorder bad;
    const std::uint32_t unknown[] = { 42 };
    CHECK(!decodePassCommands(unknown, 1, bad));
    CHECK(!decodePassCommands(c.data(), 2, bad)); // the viewport cut after its first value
    const std::uint32_t groupPastEnd[] = { 2, 0, 1, 0, 3, 256 };
    CHECK(!decodePassCommands(groupPastEnd, 6, bad));

    // clear() keeps the capacity (no per-pass allocation) and empties the list.
    const std::uint32_t* before = c.data();
    c.clear();
    CHECK(c.empty() && c.words() == 0 && c.commands() == 0);
    c.setPipeline(pipe);
    CHECK(c.data() == before);

    // full() before the list reaches kFlushWords + one command: a long pass replays in pieces.
    c.clear();
    std::size_t draws = 0;
    while (!c.full())
    {
        c.setBindGroup(0, group, offsets, 2);
        c.setVertexBuffer(0, vbuf, 0, PassCommands::kWholeSize);
        c.setIndexBuffer(ibuf, 2, 0, PassCommands::kWholeSize);
        c.drawIndexed(36, 1, 0, 0, 0);
        ++draws;
    }
    CHECK(draws > 2000); // a balmora frame's ~1500 draws stay one replay
    CHECK(c.words() < PassCommands::kFlushWords + 64);

    // The setting: on by default; ?wgbatch=0 or __omwWgpuBatch === false turn it off (the direct path),
    // and the URL wins over the flag (the page's query string is what a harness run sets).
    CHECK(passBatchingWanted(-1, -1));
    CHECK(!passBatchingWanted(0, -1));
    CHECK(!passBatchingWanted(0, 1));
    CHECK(passBatchingWanted(1, 0));
    CHECK(!passBatchingWanted(-1, 0));
    CHECK(passBatchingWanted(-1, 1));
}

// OT3-1029 (round 7): a texture group's bind group, kept by the sources on its units, is found only
// for exactly those sources (pointer, version, size) and only while neither the scene's texture
// generation nor its bind group epoch moved; the misses counted resolving it come back with it.
static void textureBindMemo()
{
    using Source = TextureBindMemo::Source;
    TextureBindMemo m;
    int a = 0, b = 0, c = 0;
    const Source two[2] = { { &a, 7, 256, 256 }, { nullptr, 0, 0, 0 } };
    CHECK(m.find(two, 2, 1, 1) == nullptr); // nothing kept yet
    void* bg = &c;
    const std::vector<std::uint64_t> notes = { (std::uint64_t(2) << 32) | 41, (std::uint64_t(2) << 32) | 42 };
    m.keep(two, 2, 5, 9, bg, notes);
    const TextureBindMemo::Entry* e = m.find(two, 2, 5, 9);
    CHECK(e != nullptr && e->bindGroup == bg);
    CHECK(e != nullptr && e->notes == notes);
    // any generation moved: stale (a texture created or released, a cascade moved, a group released)
    CHECK(m.find(two, 2, 6, 9) == nullptr);
    CHECK(m.find(two, 2, 5, 10) == nullptr);
    // another source, version or size on a unit: not this bind group
    Source other[2] = { { &b, 7, 256, 256 }, { nullptr, 0, 0, 0 } };
    CHECK(m.find(other, 2, 5, 9) == nullptr);
    other[0] = { &a, 8, 256, 256 }; // the image modified
    CHECK(m.find(other, 2, 5, 9) == nullptr);
    other[0] = { &a, 7, 512, 256 }; // resized
    CHECK(m.find(other, 2, 5, 9) == nullptr);
    other[0] = { &a, 7, 256, 256 };
    other[1] = { &b, 1, 4, 4 }; // something bound where nothing was
    CHECK(m.find(other, 2, 5, 9) == nullptr);
    CHECK(m.find(two, 1, 5, 9) == nullptr); // fewer bindings asked
    // per set of sources: a second material keeps its own entry beside the first
    m.keep(other, 2, 5, 9, &a, {});
    CHECK(m.find(two, 2, 5, 9) != nullptr && m.find(two, 2, 5, 9)->bindGroup == bg);
    CHECK(m.find(other, 2, 5, 9) != nullptr && m.find(other, 2, 5, 9)->bindGroup == &a);
    CHECK(m.find(other, 2, 5, 9)->notes.empty());
    // kept again at new generations: found at those only
    m.keep(two, 2, 6, 9, &b, notes);
    CHECK(m.find(two, 2, 5, 9) == nullptr);
    CHECK(m.find(two, 2, 6, 9) != nullptr && m.find(two, 2, 6, 9)->bindGroup == &b);
    // a group asking nothing (every sampler inactive) is kept by the generations alone
    m.keep(nullptr, 0, 6, 9, &c, notes);
    CHECK(m.find(nullptr, 0, 6, 9) != nullptr && m.find(nullptr, 0, 6, 9)->bindGroup == &c);
    // a hash collision between two sets never answers the other's bind group: the sources are compared
    std::vector<int> objects(5000);
    TextureBindMemo big;
    for (std::size_t i = 0; i < objects.size(); ++i)
    {
        const Source s[1] = { { &objects[i], std::uint32_t(i), 64, 64 } };
        big.keep(s, 1, 1, 1, &objects[i], {});
        CHECK(big.size() <= TextureBindMemo::kMaxEntries); // bounded: emptied when full
        const TextureBindMemo::Entry* f = big.find(s, 1, 1, 1);
        CHECK(f != nullptr && f->bindGroup == &objects[i]);
    }
    for (std::size_t i = 0; i < objects.size(); ++i)
    {
        const Source s[1] = { { &objects[i], std::uint32_t(i), 64, 64 } };
        const TextureBindMemo::Entry* f = big.find(s, 1, 1, 1);
        CHECK(f == nullptr || f->bindGroup == &objects[i]);
    }
}

// OT3-1074 follow-up: the window sums pipelines and their create time, not only per-frame means.
static void pipelineTotals()
{
    PerfWindow w(5000.0);
    FramePerf a, b;
    a.pipelinesCreated = 40;
    a.pipelineMs = 2000.0;
    b.pipelinesCreated = 1;
    b.pipelineMs = 12.5;
    w.add(a);
    w.add(b);
    w.add(FramePerf{});
    CHECK(w.sum(&FramePerf::pipelinesCreated) == 41.0);
    CHECK(std::fabs(w.sumMs(&FramePerf::pipelineMs) - 2012.5) < 1e-9);
}

// OT3-1514 (BR1): bindResources' same-state fast path. The setting (on by default, ?wgfastbind=0 or
// __omwWgpuFastBind === false turn it off, the URL wins); the bridge's gate (armed by the leaf, broken by
// any non-builtin uniform apply or texture bind before the scene asks); and the scene's record of the last
// full bind: held only for the same program, pass, frame, bind group epoch and texture generation, only
// once committed, and per block only for a slice that may be bound again (not the per-draw matrices).
static void fastBind()
{
    CHECK(fastBindWanted(-1, -1));
    CHECK(!fastBindWanted(0, -1));
    CHECK(!fastBindWanted(0, 1));
    CHECK(fastBindWanted(1, 0));
    CHECK(!fastBindWanted(-1, 0));
    CHECK(fastBindWanted(-1, 1));

    // The gate: a leaf under the previous leaf's state arms it at the counters it saw.
    SameStateGate gate;
    CHECK(!gate.holds(0, 0)); // never armed
    gate.arm(true, 10, 4);
    CHECK(gate.holds(10, 4));
    CHECK(!gate.holds(11, 4)); // a drawImplementation applied a uniform (RipplesSurface, post passes)
    CHECK(!gate.holds(10, 5)); // or bound a texture (the composite map renderer)
    gate.disarm(); // the leaf's draw is over
    CHECK(!gate.holds(10, 4));
    gate.arm(false, 10, 4); // another StateGraph, an apply owed, a kept previous leaf, another projection
    CHECK(!gate.holds(10, 4));

    // The scene's record: three groups as an objects draw has them. Group 0 the uniform blocks (the
    // material at binding 0, the per-draw matrices at 2, the light list at 3, the frame block at 4),
    // group 1 the textures, group 2 a block-and-texture group resolved the slow way (never kept).
    LastBind lb;
    int progA = 0, progB = 0, passA = 0, passB = 0, bg = 0;
    const LastBind::Key key{ &progA, &passA, 7, 3, 5 };
    CHECK(!lb.matches(key)); // nothing committed yet
    lb.begin(3);
    lb.block(0, 0, true, 0, 256);
    lb.block(0, 1, false, 0, 512); // the matrices: asked every draw
    lb.block(0, 2, true, 1, 0);
    lb.block(0, 3, true, 1, 1024);
    const std::vector<std::uint64_t> notes = { (std::uint64_t(2) << 32) | 77 };
    lb.textures(1, &bg, notes);
    CHECK(!lb.matches(key)); // a full bind in progress (or one that failed: no commit)
    CHECK(lb.reusableBlock(0, 0) == nullptr);
    lb.commit(key);
    CHECK(lb.matches(key));
    const LastBind::Block* b0 = lb.reusableBlock(0, 0);
    CHECK(b0 && b0->chunk == 0 && b0->offset == 256);
    CHECK(lb.reusableBlock(0, 1) == nullptr);
    const LastBind::Block* b3 = lb.reusableBlock(0, 3);
    CHECK(b3 && b3->chunk == 1 && b3->offset == 1024);
    CHECK(lb.reusableBlock(0, 4) == nullptr); // never recorded
    CHECK(lb.reusableBlock(2, 0) == nullptr);
    CHECK(lb.reusableBlock(9, 0) == nullptr);
    const LastBind::Group* tg = lb.textureGroup(1);
    CHECK(tg && tg->bindGroup == &bg && tg->notes == notes);
    CHECK(lb.textureGroup(0) == nullptr);
    CHECK(lb.textureGroup(2) == nullptr);
    CHECK(lb.textureGroup(3) == nullptr);

    // Anything else in the key: the full path.
    CHECK(!lb.matches(LastBind::Key{ &progB, &passA, 7, 3, 5 })); // another program
    CHECK(!lb.matches(LastBind::Key{ &progA, &passB, 7, 3, 5 })); // another pass
    CHECK(!lb.matches(LastBind::Key{ &progA, &passA, 8, 3, 5 })); // the next frame (its ring slices are gone)
    CHECK(!lb.matches(LastBind::Key{ &progA, &passA, 7, 4, 5 })); // a bind group released
    CHECK(!lb.matches(LastBind::Key{ &progA, &passA, 7, 3, 6 })); // a texture source binds as another view

    // A kept draw bound its record's groups: invalid until the next full bind commits.
    lb.invalidate();
    CHECK(!lb.matches(key));
    CHECK(lb.reusableBlock(0, 0) == nullptr && lb.textureGroup(1) == nullptr);

    // The next full bind starts clean: nothing of the previous one is kept (a group without textures now,
    // a block not reusable now), and a texture group without a bind group is never kept.
    lb.begin(2);
    lb.block(0, 0, false, 0, 0);
    lb.textures(1, nullptr, {});
    lb.commit(key);
    CHECK(lb.matches(key));
    CHECK(lb.reusableBlock(0, 0) == nullptr);
    CHECK(lb.reusableBlock(0, 2) == nullptr);
    CHECK(lb.textureGroup(1) == nullptr);
    CHECK(lb.textureGroup(2) == nullptr); // two groups now
    lb.block(5, 0, true, 0, 0); // out of range: ignored
    lb.textures(5, &bg, notes);
    CHECK(lb.reusableBlock(5, 0) == nullptr && lb.textureGroup(5) == nullptr);

    // A same-state run as the scene sees it: one full bind, then draws that reuse it while the key holds
    // and the gate holds; a uniform apply mid-run sends that draw (and the record) through the full path.
    lb.begin(1);
    lb.block(0, 0, true, 0, 64);
    lb.block(0, 1, false, 0, 128);
    lb.commit(key);
    std::uint64_t uniformApplies = 100, fast = 0, full = 0;
    for (int draw = 0; draw < 10; ++draw)
    {
        if (draw == 6)
            ++uniformApplies; // a drawable set a uniform in its drawImplementation
        gate.arm(true, draw == 6 ? uniformApplies - 1 : uniformApplies, 0);
        if (gate.holds(uniformApplies, 0) && lb.matches(key))
            ++fast;
        else
        {
            ++full;
            lb.begin(1);
            lb.block(0, 0, true, 0, 64 + 256 * std::uint64_t(draw));
            lb.block(0, 1, false, 0, 0);
            lb.commit(key);
        }
        gate.disarm();
    }
    CHECK(fast == 9 && full == 1);
    const LastBind::Block* after = lb.reusableBlock(0, 0);
    CHECK(after && after->offset == 64 + 256 * 6); // the slice the full bind of draw 6 wrote
}

// OT3-2277: the leaves not kept, by reason, a frame.
void unkeptReasons()
{
    UnkeptCounts since{}, now{};
    CHECK(unkeptText(since, now, 10).empty()); // everything kept: nothing to say
    now[static_cast<std::size_t>(Unkept::Bin)] = 30;
    now[static_cast<std::size_t>(Unkept::Unit)] = 4000;
    now[static_cast<std::size_t>(Unkept::Value)] = 250;
    CHECK(unkeptText(since, now, 10) == "unit=400.0 value=25.0 bin=3.0"); // the largest first
    since = now;
    now[static_cast<std::size_t>(Unkept::Kind)] += 5;
    CHECK(unkeptText(since, now, 10) == "kind=0.5"); // only since the last line
    CHECK(unkeptText(since, now, 0).empty());
    // every reason has a name of its own
    for (std::size_t i = 0; i < since.size(); ++i)
        for (std::size_t j = i + 1; j < since.size(); ++j)
            CHECK(std::strcmp(unkeptName(static_cast<Unkept>(i)), unkeptName(static_cast<Unkept>(j))) != 0);
    const auto before = gUnkept;
    unkept(Unkept::Slot);
    CHECK(gUnkept[static_cast<std::size_t>(Unkept::Slot)] == before[static_cast<std::size_t>(Unkept::Slot)] + 1);
}

int main()
{
    pipelineTotals();
    unkeptReasons();
    textureBindMemo();
    passCommands();
    findMemo();
    ownerSlots();
    sourceTokens();
    lastBytes();
    typeCasts();
    valueMemo();
    names();
    encoderState();
    drawLoop();
    seen();
    window();
    blockReuse();
    blockSlices();
    drawTimes();
    fastBind();
    drawTimersOff();
    return CHECK_DONE();
}
