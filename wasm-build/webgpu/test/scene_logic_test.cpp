// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Host unit tests for wasm-build/webgpu/scene_logic.cpp (OT3-248/249/250). No GPU, no OSG, no
// emscripten. server/test/webgpu-logic.test.ts compiles every test/*_test.cpp as one C++17
// translation unit, so this includes the .cpp it tests.

#include "../scene_logic.cpp"

#include <cmath>
#include <cstdio>
#include <fstream>
#include <sstream>
#include <cstring>
#include <algorithm>
#include <functional>
#include <string>
#include <vector>

using namespace OmwWgpu;

namespace
{
    int gFailures = 0;
    int gChecks = 0;
    const char* gTest = "";

    void check(bool ok, const char* expr, int line)
    {
        ++gChecks;
        if (!ok)
        {
            ++gFailures;
            std::printf("FAIL %s:%d: %s\n", gTest, line, expr);
        }
    }
#define CHECK(x) check((x), #x, __LINE__)
#define CHECK_EQ(a, b) check((a) == (b), #a " == " #b, __LINE__)

    void run(const char* name, const std::function<void()>& f)
    {
        gTest = name;
        const int before = gFailures;
        f();
        std::printf("%s %s\n", gFailures == before ? "ok  " : "FAIL", name);
    }

    float readF(const std::vector<std::uint8_t>& b, std::size_t off)
    {
        float f;
        std::memcpy(&f, b.data() + off, 4);
        return f;
    }

    std::int32_t readI(const std::vector<std::uint8_t>& b, std::size_t off)
    {
        std::int32_t i;
        std::memcpy(&i, b.data() + off, 4);
        return i;
    }
}

int main()
{
    run("fnv1a64 vectors (the WG5 bake must hash the same way)", [] {
        CHECK_EQ(fnv1a64(""), 0xcbf29ce484222325ull);
        CHECK_EQ(fnv1a64("a"), 0xaf63dc4c8601ec8cull);
        CHECK_EQ(fnv1a64("foobar"), 0x85944171f73967e8ull);
        CHECK_EQ(hex16(0xaf63dc4c8601ec8cull), std::string("af63dc4c8601ec8c"));
        CHECK_EQ(hex16(1), std::string("0000000000000001"));
    });

    run("sha256 vectors (wgsl-bake.mjs hashSource is sha256(source).slice(0, 16))", [] {
        CHECK_EQ(sha256Hex(""), std::string("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"));
        CHECK_EQ(sha256Hex("abc"), std::string("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
        CHECK_EQ(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
            std::string("248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"));
    });

    run("primitive modes: fans, quads, loops and polygons become lists", [] {
        CHECK(topologyFor(Gl::TRIANGLES) == Topology::TriangleList);
        CHECK(topologyFor(Gl::TRIANGLE_STRIP) == Topology::TriangleStrip);
        CHECK(topologyFor(Gl::TRIANGLE_FAN) == Topology::TriangleList);
        CHECK(topologyFor(Gl::QUADS) == Topology::TriangleList);
        CHECK(topologyFor(Gl::LINE_LOOP) == Topology::LineList);
        CHECK(topologyFor(Gl::POINTS) == Topology::PointList);
        CHECK(topologyFor(0x42) == Topology::Unsupported);
        CHECK(!needsIndexConversion(Gl::TRIANGLES));
        CHECK(needsIndexConversion(Gl::TRIANGLE_FAN));

        std::vector<std::uint32_t> out;
        // The sky's sun/moon quad on WebGL2 is a 4-vertex TRIANGLE_FAN (skyutil.cpp:82).
        convertIndices(Gl::TRIANGLE_FAN, nullptr, 0, 4, out);
        CHECK((out == std::vector<std::uint32_t>{ 0, 1, 2, 0, 2, 3 }));
        out.clear();
        // Native desktop OpenMW draws the same quad as QUADS: identical triangles.
        convertIndices(Gl::QUADS, nullptr, 0, 4, out);
        CHECK((out == std::vector<std::uint32_t>{ 0, 1, 2, 0, 2, 3 }));
        out.clear();
        convertIndices(Gl::QUADS, nullptr, 10, 9, out); // 2 quads, 1 vertex left over
        CHECK((out == std::vector<std::uint32_t>{ 10, 11, 12, 10, 12, 13, 14, 15, 16, 14, 16, 17 }));
        out.clear();
        convertIndices(Gl::QUAD_STRIP, nullptr, 0, 6, out);
        CHECK((out == std::vector<std::uint32_t>{ 0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4 }));
        out.clear();
        const std::uint32_t idx[] = { 7, 8, 9 };
        convertIndices(Gl::LINE_LOOP, idx, 0, 3, out);
        CHECK((out == std::vector<std::uint32_t>{ 7, 8, 8, 9, 9, 7 }));
        out.clear();
        convertIndices(Gl::POLYGON, idx, 0, 3, out);
        CHECK((out == std::vector<std::uint32_t>{ 7, 8, 9 }));
        out.clear();
        convertIndices(Gl::TRIANGLE_FAN, nullptr, 0, 2, out); // degenerate: nothing
        CHECK(out.empty());
        convertIndices(Gl::TRIANGLES, idx, 0, 3, out); // pass-through
        CHECK((out == std::vector<std::uint32_t>{ 7, 8, 9 }));
        CHECK(indexFormatFor(65534) == IndexFormat::Uint16);
        CHECK(indexFormatFor(65535) == IndexFormat::Uint32);
    });

    run("vertex formats: no 3-component 8/16-bit, unnormalised ints widen like glVertexAttribPointer", [] {
        CHECK(vertexFormatFor(Gl::FLOAT, 3, false).format == VertexFormat::Float32x3);
        CHECK(!vertexFormatFor(Gl::FLOAT, 3, false).widenToFloat);
        CHECK(vertexFormatFor(Gl::UNSIGNED_BYTE, 4, true).format == VertexFormat::Unorm8x4);
        CHECK_EQ(vertexFormatFor(Gl::UNSIGNED_BYTE, 4, true).byteSize, 4u);
        const VertexFormatPlan rgb8 = vertexFormatFor(Gl::UNSIGNED_BYTE, 3, true);
        CHECK(rgb8.widenToFloat);
        CHECK(rgb8.format == VertexFormat::Float32x3);
        CHECK_EQ(rgb8.byteSize, 12u);
        CHECK(vertexFormatFor(Gl::SHORT, 2, false).widenToFloat);
        CHECK(vertexFormatFor(Gl::DOUBLE, 3, false).format == VertexFormat::Float32x3);
        CHECK(vertexFormatFor(Gl::FLOAT, 5, false).format == VertexFormat::Invalid);
        const std::uint8_t c[] = { 255, 0, 51 };
        float f[3];
        CHECK(widenToFloat(Gl::UNSIGNED_BYTE, 3, true, c, 1, f));
        CHECK(f[0] == 1.f && f[1] == 0.f && std::fabs(f[2] - 0.2f) < 1e-6f);
        const std::int16_t s[] = { -32768, 2 };
        CHECK(widenToFloat(Gl::SHORT, 2, true, s, 1, f));
        CHECK(f[0] == -1.f);
        CHECK(widenToFloat(Gl::SHORT, 2, false, s, 1, f));
        CHECK(f[0] == -32768.f && f[1] == 2.f);
    });

    run("interleaved vertex layout", [] {
        std::uint32_t stride = 0;
        // position vec3 float, colour 4 x ubyte, uv vec2 float, a widened rgb8 (12 bytes)
        const std::vector<std::uint32_t> off = interleave({ 12, 4, 8, 12 }, stride);
        CHECK((off == std::vector<std::uint32_t>{ 0, 12, 16, 24 }));
        CHECK_EQ(stride, 36u);
        interleave({ 2, 4 }, stride); // a 2-byte element still leaves the next one 4-aligned
        CHECK_EQ(stride, 8u);
        CHECK(interleave({}, stride).empty());
        CHECK_EQ(stride, 0u);
    });

    run("pipeline state from GL state", [] {
        GlDrawState gl; // GL defaults: no depth test -> no depth write, no blend, no cull
        PipelineState s = derivePipelineState(gl, Topology::TriangleList, true);
        CHECK(!s.blend && !s.depthWrite && s.depthCompare == CompareFunc::Always && s.cull == CullMode::None);
        CHECK_EQ(s.writeMask, 0xF);

        gl.depthTest = true;
        gl.depthFunc = Gl::LEQUAL;
        gl.cull = true;
        gl.blend = true;
        gl.srcRGB = gl.srcAlpha = Gl::SRC_ALPHA;
        gl.dstRGB = gl.dstAlpha = Gl::ONE_MINUS_SRC_ALPHA;
        gl.colorMask = { true, true, true, false };
        gl.polygonOffset = true;
        gl.offsetFactor = -1.f;
        gl.offsetUnits = -2.f;
        s = derivePipelineState(gl, Topology::TriangleList, true);
        CHECK(s.depthWrite && s.depthCompare == CompareFunc::LessEqual);
        CHECK(s.cull == CullMode::Back);
        CHECK(s.blend && s.color.src == BlendFactor::SrcAlpha && s.color.dst == BlendFactor::OneMinusSrcAlpha);
        CHECK_EQ(s.writeMask, 0x7);
        CHECK_EQ(s.depthBias, -2);
        CHECK(s.depthBiasSlopeScale == -1.f);

        // Lines: no cull, no bias (WebGPU rejects a bias on non-triangle topologies).
        s = derivePipelineState(gl, Topology::LineList, true);
        CHECK(s.cull == CullMode::None && s.depthBias == 0 && s.depthBiasSlopeScale == 0.f);
        // No depth attachment: neither test nor write.
        s = derivePipelineState(gl, Topology::TriangleList, false);
        CHECK(!s.depthWrite && s.depthCompare == CompareFunc::Always && s.depthBias == 0);
        // MIN/MAX: factors must be One.
        gl.eqRGB = Gl::MAX;
        s = derivePipelineState(gl, Topology::TriangleList, true);
        CHECK(s.color.op == BlendOp::Max && s.color.src == BlendFactor::One && s.color.dst == BlendFactor::One);
        gl.cullFace = Gl::FRONT_AND_BACK;
        CHECK(derivePipelineState(gl, Topology::TriangleList, true).drawsNothing);
        gl.frontFace = Gl::CW;
        CHECK(derivePipelineState(gl, Topology::TriangleList, true).frontFace == FrontFace::CW);

        // Conventions: an RTT pass flips y (winding swaps); reversed-Z mirrors compare and bias.
        GlDrawState g2;
        g2.depthTest = true;
        g2.depthFunc = Gl::LEQUAL;
        g2.polygonOffset = true;
        g2.offsetFactor = 1.f;
        g2.offsetUnits = 4.f;
        PassConvention rtt;
        rtt.flipY = true;
        CHECK(derivePipelineState(g2, Topology::TriangleList, true, rtt).frontFace == FrontFace::CW);
        PassConvention rev;
        rev.reversedZ = true;
        s = derivePipelineState(g2, Topology::TriangleList, true, rev);
        CHECK(s.depthCompare == CompareFunc::GreaterEqual && s.depthBias == -4 && s.depthBiasSlopeScale == -1.f);
        CHECK(s.frontFace == FrontFace::CCW);
        CHECK(mirrorCompare(CompareFunc::Less) == CompareFunc::Greater);
        CHECK(mirrorCompare(CompareFunc::Equal) == CompareFunc::Equal);
        g2.depthTest = false; // test off stays Always under reversed-Z
        CHECK(derivePipelineState(g2, Topology::TriangleList, true, rev).depthCompare == CompareFunc::Always);

        // flipClipY negates row 1 of a GL-layout matrix.
        float m[16] = { 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16 };
        flipClipY(m);
        CHECK(m[1] == -2.f && m[5] == -6.f && m[9] == -10.f && m[13] == -14.f && m[0] == 1.f && m[2] == 3.f);
    });

    run("pipeline key: equal state, equal key; any field changes it", [] {
        PipelineKey a;
        a.vertexModule = 1;
        a.fragmentModule = 2;
        a.attributes = { { 0, VertexFormat::Float32x3, PerVertexBuffer, 0, 16 },
            { 3, VertexFormat::Unorm8x4, PerVertexBuffer, 12, 16 } };
        a.colorFormats[0] = TexFormat::BGRA8Unorm;
        a.depthFormat = TexFormat::Depth24Plus;
        PipelineKey b = a;
        CHECK(a == b);
        CHECK_EQ(a.hash(), b.hash());
        // Fields that do not apply do not split the cache: blend factors with blending off.
        b.state.color.src = BlendFactor::SrcAlpha;
        CHECK(a == b);
        auto differs = [&](const std::function<void(PipelineKey&)>& f) {
            PipelineKey c = a;
            f(c);
            return !(c == a) && c.hash() != a.hash();
        };
        CHECK(differs([](PipelineKey& k) { k.fragmentModule = 3; }));
        CHECK(differs([](PipelineKey& k) { k.attributes[1].buffer = PerDrawBuffer; }));
        CHECK(differs([](PipelineKey& k) { k.attributes[1].offset = 16; }));
        CHECK(differs([](PipelineKey& k) { k.attributes[0].format = VertexFormat::Float32x4; }));
        CHECK(differs([](PipelineKey& k) { k.topology = Topology::TriangleStrip; }));
        CHECK(differs([](PipelineKey& k) { k.state.depthWrite = false; }));
        CHECK(differs([](PipelineKey& k) { k.state.alphaToCoverage = true; }));
        CHECK(differs([](PipelineKey& k) { k.state.depthBias = 1; }));
        CHECK(differs([](PipelineKey& k) { k.colorFormats[0] = TexFormat::RGBA16Float; }));
        CHECK(differs([](PipelineKey& k) { k.depthFormat = TexFormat::Undefined; }));
        CHECK(differs([](PipelineKey& k) { k.sampleCount = 4; }));
        CHECK(differs([](PipelineKey& k) { k.state.blend = true; }));
        // OT3-959: an opaque-alpha colour target is a different GPUColorTargetState writeMask.
        CHECK(differs([](PipelineKey& k) { k.opaqueAlphaTargets = 1; }));
        // ... but a bit past colorCount does not split the cache.
        CHECK(!differs([](PipelineKey& k) { k.opaqueAlphaTargets = 2; }));

        PipelineStats st;
        st.onCreate();
        st.onCreate();
        CHECK(st.takeLogLine().empty()); // not warm yet
        st.warm = true;
        CHECK(st.takeLogLine().empty()); // nothing after warm-up
        st.onCreate();
        CHECK_EQ(st.takeLogLine(), std::string("[gpu] pipelines created after warm-up: 1 (total 3)"));
        CHECK(st.takeLogLine().empty()); // logged once
    });

    run("something new on the screen never waits for its shader on the main thread (finding 827)", [] {
        // Walking and looking around, new pipelines come one at a time: the budget of two made each of
        // them on the spot, a hitch of the driver's compile time for something nobody had seen yet.
        PipelineStats st;
        for (std::uint64_t f = 1; f < 20; ++f)
        {
            st.beginFrame(f);
            CHECK(!st.createSync(PipelineNeed::Appears));
        }
        // A person on the screen who gets a glow (another shader): made now, or they vanish until it
        // lands. In a frame that met new things first too.
        st.beginFrame(20);
        for (int i = 0; i < 10; ++i)
            if (!st.createSync(PipelineNeed::Appears))
                st.onAsyncStart();
        CHECK(st.createSync(PipelineNeed::OnScreen));
        CHECK(st.createSync(PipelineNeed::Now));
    });

    run("what a geometry was drawn in is remembered by pass (finding 827)", [] {
        SeenPasses seen;
        CHECK(!seen.has(7));
        CHECK(!seen.has(0)); // no pass
        seen.add(7);
        seen.add(7);
        seen.add(8);
        CHECK(seen.has(7) && seen.has(8) && !seen.has(9));
        seen.add(9); // the scene, the shadow maps and the water's reflection
        CHECK(seen.has(7) && seen.has(8) && seen.has(9));
        seen.add(10); // a fourth takes the oldest one's place
        CHECK(!seen.has(7) && seen.has(8) && seen.has(9) && seen.has(10));
        const std::array<TexFormat, 4> rgba{ TexFormat::RGBA8Unorm, TexFormat::RGBA8Unorm };
        const std::uint64_t a = passSignature(rgba.data(), 1, 0, 1, TexFormat::Depth32Float, true);
        CHECK(a != 0);
        CHECK_EQ(a, passSignature(rgba.data(), 1, 0, 1, TexFormat::Depth32Float, true));
        CHECK(a != passSignature(rgba.data(), 2, 0, 1, TexFormat::Depth32Float, true));
        CHECK(a != passSignature(rgba.data(), 1, 0, 4, TexFormat::Depth32Float, true));
        CHECK(a != passSignature(rgba.data(), 1, 1, 1, TexFormat::Depth32Float, true));
        CHECK(a != passSignature(rgba.data(), 1, 0, 1, TexFormat::Undefined, true));
        CHECK(a != passSignature(rgba.data(), 1, 0, 1, TexFormat::Depth32Float, false));
    });

    run("new pipelines past the per-frame budget are created async (OT3-1789)", [] {
        PipelineStats st;
        st.beginFrame(1);
        // 40 things on the screen that change their shaders at once: only kSyncPerFrame block the main thread.
        std::uint64_t sync = 0, async = 0;
        for (int i = 0; i < 40; ++i)
        {
            if (st.createSync(PipelineNeed::OnScreen))
            {
                st.onSyncCreate();
                ++sync;
            }
            else
            {
                st.onAsyncStart();
                ++async;
            }
        }
        CHECK_EQ(sync, PipelineStats::kSyncPerFrame);
        CHECK(PipelineStats::kSyncPerFrame <= 2u); // 2 x 500 ms worst case stays under the ~1 s prompt
        CHECK_EQ(async, 40u - PipelineStats::kSyncPerFrame);
        CHECK_EQ(st.asyncPending, async);
        st.endFrame();
        st.beginFrame(2);
        CHECK(st.createSync(PipelineNeed::OnScreen)); // the budget is per frame
        for (std::uint64_t i = 0; i < async; ++i)
            st.onAsyncDone(i != 0);
        CHECK_EQ(st.asyncPending, 0u);
        CHECK_EQ(st.asyncFailed, 1u);
        CHECK_EQ(st.created, 40u);
    });

    run("a picture drawn once waits for what is still compiling (OT3-2084)", [] {
        // The inventory doll with 6 kinds of material nobody drew before: 2 pipelines are made at once,
        // 4 land three frames later. DrawOnceCallback drew frame 1 only: 4 pieces were missing for good.
        PipelineStats st;
        OneShotPasses passes;
        int doll = 0, map = 0;
        CHECK(!passes.incomplete(&doll)); // never drawn on WebGPU (a WebGL2 page): nothing to wait for
        auto pass = [&](const void* camera, int waits) {
            passes.newFrame();
            passes.begin(camera, st.waitingDraws);
            for (int i = 0; i < waits; ++i)
                st.onWaitingDraw();
            passes.end(st.waitingDraws);
        };
        pass(&doll, 4);
        CHECK(passes.incomplete(&doll));
        CHECK(!passes.incomplete(&map));
        pass(&map, 0); // another camera's pass changes nothing for the doll
        CHECK(passes.incomplete(&doll));
        pass(&doll, 1); // three of the four landed
        CHECK(passes.incomplete(&doll));
        pass(&doll, 0); // all of them: this frame's picture is whole, the camera may stop
        CHECK(!passes.incomplete(&doll));

        // A pass whose frame had no surface drew nothing at all.
        passes.lost(&map);
        CHECK(passes.incomplete(&map));
        pass(&map, 0);
        CHECK(!passes.incomplete(&map));

        // begin() without end() (the next camera's pass) closes the one before.
        passes.newFrame();
        passes.begin(&doll, st.waitingDraws);
        st.onWaitingDraw();
        passes.begin(&map, st.waitingDraws);
        passes.end(st.waitingDraws);
        CHECK(passes.incomplete(&doll));
        CHECK(!passes.incomplete(&map));
        // A camera of two passes in one frame (it continues after a dispatch or an inner pass): both count.
        passes.newFrame();
        passes.begin(&doll, st.waitingDraws);
        st.onWaitingDraw();
        passes.end(st.waitingDraws);
        passes.begin(&doll, st.waitingDraws);
        passes.end(st.waitingDraws);
        CHECK(passes.incomplete(&doll));
        pass(&doll, 0);
        CHECK(!passes.incomplete(&doll));
        // A deleted camera's address may come back as another camera.
        pass(&doll, 1);
        passes.forget(&doll);
        CHECK(!passes.incomplete(&doll));
        passes.end(st.waitingDraws); // nothing open
        CHECK(!passes.incomplete(&doll));
    });

    run("the world map copies a minimap tile once the tile is whole (OT3-2084)", [] {
        PipelineStats st;
        OneShotPasses passes;
        int camera = 0, tile = 0;
        CHECK(!passes.whole(&tile)); // not drawn yet: the overlay would copy an empty texture
        auto pass = [&](int waits) {
            passes.newFrame();
            passes.begin(&camera, st.waitingDraws, &tile);
            for (int i = 0; i < waits; ++i)
                st.onWaitingDraw();
            passes.end(st.waitingDraws);
        };
        pass(2);
        CHECK(!passes.whole(&tile));
        pass(0);
        CHECK(passes.whole(&tile));
        passes.forget(&camera); // the tile outlives its camera (LocalMap::cleanupCameras)
        CHECK(passes.whole(&tile));
        pass(1); // drawn again, with a hole
        CHECK(!passes.whole(&tile));
        pass(0);
        passes.forget(&tile);
        CHECK(!passes.whole(&tile));
    });

    run("a minimap tile drawn beside a land that waits for a layer is not whole (OT3-1526)", [] {
        OneShotPasses passes;
        int map = 0, tile = 0, doll = 0;
        const auto draw = [&] {
            passes.begin(&map, 0, &tile);
            passes.end(0);
        };
        passes.begin(&doll, 0);
        passes.end(0);
        passes.frameWaits(); // the composite map is drawn before the tiles
        draw();
        CHECK(passes.incomplete(&map));
        CHECK(!passes.whole(&tile));
        CHECK(!passes.incomplete(&doll)); // was drawn before it
        passes.newFrame();
        draw();
        CHECK(!passes.incomplete(&map));
        CHECK(passes.whole(&tile));
    });

    run("a camera with nothing to draw still clears its texture (OT3-2145)", [] {
        constexpr std::uint32_t depth = 0x100, stencil = 0x400, color = 0x4000; // GL_*_BUFFER_BIT
        // GlobalMap::clear(): a camera with no quad at all, there for its clear.
        CHECK(clearsUndrawnStage(color, 7, 7));
        CHECK(clearsUndrawnStage(color | depth | stencil, 0, 0)); // the sky's picture indoors
        CHECK(clearsUndrawnStage(depth, 3, 3)); // a shadow map without casters
        CHECK(!clearsUndrawnStage(color | depth, 7, 8)); // its first draw opened the pass, which cleared
        CHECK(!clearsUndrawnStage(0, 7, 7)); // the overlay's other cameras keep what is there
        CHECK(!clearsUndrawnStage(stencil, 7, 7)); // no target of ours is read for stencil
    });

    run("a one-shot pass of a small program makes its pipeline at once (OT3-2084)", [] {
        PipelineStats st;
        st.beginFrame(1);
        for (std::uint64_t i = 0; i < PipelineStats::kSyncPerFrame; ++i)
            st.onSyncCreate();
        CHECK(!st.createSync(PipelineNeed::Appears));
        CHECK(!st.createSync(PipelineNeed::OnScreen));
        CHECK(st.createSync(PipelineNeed::Now)); // the world map overlay: drawn once, then read back into the save
    });

    run("pipeline creation is counted per frame after warm-up (OT3-248 acceptance)", [] {
        PipelineStats st;
        st.beginFrame(1);
        st.onCreate();
        st.onCreate();
        CHECK_EQ(st.endFrame(), 0u); // warm-up frames are not counted
        st.warm = true;
        st.beginFrame(2);
        CHECK_EQ(st.endFrame(), 0u);
        CHECK(st.takeLogLine().empty());
        st.beginFrame(700);
        st.onCreate();
        st.onCreate();
        st.onCreate();
        CHECK_EQ(st.endFrame(), 3u);
        st.beginFrame(701);
        CHECK_EQ(st.endFrame(), 0u);
        st.beginFrame(905);
        st.onCreate();
        CHECK_EQ(st.endFrame(), 1u);
        CHECK_EQ(st.framesWithCreationAfterWarmup, 2u);
        CHECK_EQ(st.takeLogLine(),
            std::string("[gpu] pipelines created after warm-up: 4 (total 6; in 2 frames, last frame 905: 1, worst 3)"));
        CHECK(st.takeLogLine().empty());
    });

    run("texture upload plans: BC where possible, decode otherwise, no CPU swizzle for BGRA", [] {
        UploadPlan p = planUpload(Gl::COMPRESSED_RGBA_S3TC_DXT5, Gl::COMPRESSED_RGBA_S3TC_DXT5, Gl::UNSIGNED_BYTE,
            256, 256, true, true, true);
        CHECK(p.format == TexFormat::BC3RGBAUnorm && p.conversion == Conversion::None && !p.generateMips);
        p = planUpload(Gl::COMPRESSED_RGBA_S3TC_DXT1, 0, 0, 256, 256, true, true, false);
        CHECK(p.format == TexFormat::RGBA8Unorm && p.conversion == Conversion::DecodeBC1);
        CHECK_EQ(p.reason, std::string("no texture-compression-bc"));
        p = planUpload(Gl::COMPRESSED_RGBA_S3TC_DXT3, 0, 0, 6, 8, true, true, true);
        CHECK(p.conversion == Conversion::DecodeBC2);
        CHECK_EQ(p.reason, std::string("bc base level not a multiple of 4"));
        // BC without a DDS chain: native, one level (no GPU mip generation on compressed data;
        // the WebGL2 path samples such a texture with LINEAR, which one level matches).
        p = planUpload(Gl::COMPRESSED_RGBA_S3TC_DXT1, 0, 0, 64, 64, false, true, true);
        CHECK(p.format == TexFormat::BC1RGBAUnorm && p.conversion == Conversion::None && !p.generateMips);
        CHECK_EQ(p.reason, std::string("bc without stored mips: one level"));
        // ...and without the feature the decode builds the chain from the RGBA8 it has.
        p = planUpload(Gl::COMPRESSED_RGBA_S3TC_DXT1, 0, 0, 64, 64, false, true, false);
        CHECK(p.conversion == Conversion::DecodeBC1 && p.generateMips);
        // RGB DXT1 (OSG: any DXT1 DDS without DDPF_ALPHAPIXELS): decoded unless scanned opaque.
        p = planUpload(Gl::COMPRESSED_RGB_S3TC_DXT1, 0, 0, 64, 64, true, true, true);
        CHECK(p.conversion == Conversion::DecodeBC1NoAlpha);
        CHECK_EQ(p.reason, std::string("rgb dxt1 uses the punch-through index"));
        p = planUpload(Gl::COMPRESSED_RGB_S3TC_DXT1, Gl::COMPRESSED_RGB_S3TC_DXT1, Gl::UNSIGNED_BYTE, 64, 64, true,
            true, true, true);
        CHECK(p.format == TexFormat::BC1RGBAUnorm && p.conversion == Conversion::None && p.reason.empty());
        p = planUpload(Gl::COMPRESSED_SRGB_S3TC_DXT1, 0, 0, 64, 64, true, true, true, true);
        CHECK(p.format == TexFormat::BC1RGBAUnormSrgb && p.conversion == Conversion::None);
        // bc1Opaque does not lift the other reasons to decode.
        p = planUpload(Gl::COMPRESSED_RGB_S3TC_DXT1, 0, 0, 64, 64, true, true, false, true);
        CHECK(p.conversion == Conversion::DecodeBC1NoAlpha);
        p = planUpload(Gl::COMPRESSED_RGB_S3TC_DXT1, 0, 0, 6, 64, true, true, true, true);
        CHECK(p.conversion == Conversion::DecodeBC1NoAlpha);
        CHECK(isRgbDxt1(Gl::COMPRESSED_RGB_S3TC_DXT1) && !isRgbDxt1(Gl::COMPRESSED_RGBA_S3TC_DXT1));
        p = planUpload(Gl::COMPRESSED_SRGB_ALPHA_S3TC_DXT5, 0, 0, 64, 64, true, true, true);
        CHECK(p.format == TexFormat::BC3RGBAUnormSrgb);

        p = planUpload(Gl::RGBA8, Gl::BGRA, Gl::UNSIGNED_BYTE, 100, 50, false, true, true);
        CHECK(p.format == TexFormat::BGRA8Unorm && p.conversion == Conversion::None && p.generateMips);
        p = planUpload(Gl::RGB8, Gl::RGB, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.format == TexFormat::RGBA8Unorm && p.conversion == Conversion::RgbToRgba && !p.generateMips);
        p = planUpload(Gl::SRGB8_ALPHA8, Gl::RGBA, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.format == TexFormat::RGBA8UnormSrgb);
        p = planUpload(Gl::LUMINANCE, Gl::LUMINANCE, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.conversion == Conversion::LuminanceToRgba);
        p = planUpload(Gl::RGBA16F, Gl::RGBA, Gl::HALF_FLOAT, 4, 4, false, true, true);
        CHECK(p.format == TexFormat::RGBA16Float && !p.generateMips);
        p = planUpload(Gl::RGB32F, Gl::RGB, Gl::FLOAT, 4, 4, false, false, true);
        CHECK(p.conversion == Conversion::Unsupported);

        // An RGB internal format with 4-channel bytes (DDS X8R8G8B8): alpha forced to 1.
        p = planUpload(Gl::RGB, Gl::RGBA, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.format == TexFormat::RGBA8Unorm && p.conversion == Conversion::RgbxToRgba);
        p = planUpload(Gl::RGB, Gl::BGRA, Gl::UNSIGNED_BYTE, 4, 4, false, true, true);
        CHECK(p.format == TexFormat::RGBA8Unorm && p.conversion == Conversion::BgrxToRgba && p.generateMips);
        p = planUpload(Gl::RGBA, Gl::RGBA, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.conversion == Conversion::None);
        // 16-bit DDS texels (were "unsupported" and sampled white).
        p = planUpload(Gl::RGB, Gl::RGB, Gl::UNSIGNED_SHORT_5_6_5, 8, 8, false, true, true);
        CHECK(p.format == TexFormat::RGBA8Unorm && p.conversion == Conversion::Rgb565ToRgba && p.generateMips);
        p = planUpload(Gl::RGBA, Gl::BGRA, Gl::UNSIGNED_SHORT_1_5_5_5_REV, 8, 8, true, true, true);
        CHECK(p.conversion == Conversion::Argb1555ToRgba && !p.generateMips);
        // imagemanager.cpp relabels BGRA + _REV as RGBA without moving bytes: same decode.
        p = planUpload(Gl::RGBA, Gl::RGBA, Gl::UNSIGNED_SHORT_1_5_5_5_REV, 8, 8, true, true, true);
        CHECK(p.conversion == Conversion::Argb1555ToRgba);
        p = planUpload(Gl::RGB, Gl::BGRA, Gl::UNSIGNED_SHORT_1_5_5_5_REV, 8, 8, true, true, true);
        CHECK(p.conversion == Conversion::Xrgb1555ToRgba);
        p = planUpload(Gl::RGBA, Gl::BGRA, Gl::UNSIGNED_SHORT_4_4_4_4_REV, 8, 8, true, true, true);
        CHECK(p.conversion == Conversion::Argb4444ToRgba);
        p = planUpload(Gl::RGB, Gl::RGBA, Gl::UNSIGNED_SHORT_4_4_4_4_REV, 8, 8, true, true, true);
        CHECK(p.conversion == Conversion::Xrgb4444ToRgba);
        p = planUpload(Gl::RGBA, Gl::RGBA, Gl::UNSIGNED_SHORT_5_5_5_1, 8, 8, true, true, true);
        CHECK(p.conversion == Conversion::Rgba5551ToRgba);
        p = planUpload(Gl::RGBA, Gl::RGBA, Gl::UNSIGNED_SHORT_4_4_4_4, 8, 8, true, true, true);
        CHECK(p.conversion == Conversion::Rgba4444ToRgba);
        p = planUpload(Gl::RGB, Gl::BGR, Gl::UNSIGNED_SHORT_5_6_5, 8, 8, true, true, true);
        CHECK(p.conversion == Conversion::Unsupported);

        CHECK(renderTargetFormat(Gl::RGBA16F) == TexFormat::RGBA16Float);
        CHECK(renderTargetFormat(Gl::R11F_G11F_B10F) == TexFormat::RGBA16Float);
        CHECK(renderTargetFormat(Gl::DEPTH_COMPONENT24) == TexFormat::Depth24Plus);
        CHECK(renderTargetFormat(Gl::DEPTH24_STENCIL8) == TexFormat::Depth24PlusStencil8);
        CHECK(renderTargetFormat(0x1234) == TexFormat::Undefined);
    });

    run("OT3-959: formats without alpha sample alpha 1 on WebGPU as on GL", [] {
        // The rule: GL internal formats without an alpha channel.
        for (std::uint32_t f : { Gl::RGB, Gl::RGB8, Gl::SRGB8, Gl::SRGB, Gl::RGB565, Gl::RGB5, Gl::RGB4, Gl::RGB10,
                 Gl::RGB16F, Gl::RGB32F, Gl::R11F_G11F_B10F, Gl::RGB9_E5, Gl::LUMINANCE, Gl::LUMINANCE8, Gl::R8,
                 Gl::RG8, Gl::R16F, Gl::RG16F, Gl::R32F, Gl::RED, Gl::COMPRESSED_RGB_S3TC_DXT1,
                 Gl::COMPRESSED_SRGB_S3TC_DXT1, 1u, 3u })
            CHECK(glFormatSamplesOpaqueAlpha(f));
        for (std::uint32_t f : { Gl::RGBA, Gl::RGBA8, Gl::SRGB8_ALPHA8, Gl::RGBA16F, Gl::RGBA32F, Gl::LUMINANCE_ALPHA,
                 Gl::ALPHA, Gl::COMPRESSED_RGBA_S3TC_DXT1, Gl::COMPRESSED_RGBA_S3TC_DXT5, Gl::DEPTH_COMPONENT24, 0u,
                 4u })
            CHECK(!glFormatSamplesOpaqueAlpha(f));
        CHECK(texFormatHasAlpha(TexFormat::RGBA8Unorm) && texFormatHasAlpha(TexFormat::RGBA16Float)
            && texFormatHasAlpha(TexFormat::RGBA32Float) && texFormatHasAlpha(TexFormat::BGRA8Unorm)
            && texFormatHasAlpha(TexFormat::BC1RGBAUnorm));
        CHECK(!texFormatHasAlpha(TexFormat::R8Unorm) && !texFormatHasAlpha(TexFormat::RG16Float)
            && !texFormatHasAlpha(TexFormat::RG11B10Ufloat) && !texFormatHasAlpha(TexFormat::Depth32Float));

        // Render targets: every RGB-family target's rgba stand-in is held at alpha 1 ...
        for (std::uint32_t f : { Gl::RGB, Gl::RGB8, Gl::SRGB8, Gl::RGB16F, Gl::RGB32F, Gl::R11F_G11F_B10F, Gl::RGB565 })
        {
            CHECK(texFormatHasAlpha(renderTargetFormat(f)));
            CHECK(forcesOpaqueAlpha(f, renderTargetFormat(f)));
        }
        CHECK(renderTargetFormat(Gl::RGB565) == TexFormat::RGBA8Unorm); // was Undefined: target missing
        // ... the alpha-carrying ones and r8/rg8/r16f (alpha 1 natively) are not.
        for (std::uint32_t f : { Gl::RGBA, Gl::RGBA8, Gl::SRGB8_ALPHA8, Gl::RGBA16F, Gl::RGBA32F, Gl::R8, Gl::RG8,
                 Gl::R16F, Gl::R32F, Gl::DEPTH_COMPONENT24 })
            CHECK(!forcesOpaqueAlpha(f, renderTargetFormat(f)));
        // MyGUI's 1x1 dummy (myguirendermanager.cpp: image-less, GL_RGB): (0,0,0,1), not (0,0,0,0).
        CHECK(forcesOpaqueAlpha(Gl::RGB, TexFormat::RGBA8Unorm));
        // Clear and write mask of a held target: alpha 1, alpha never written.
        CHECK(targetClearAlpha(0.0, true) == 1.0 && targetClearAlpha(0.25, false) == 0.25);
        CHECK_EQ(targetWriteMask(0xF, true), 0x7);
        CHECK_EQ(targetWriteMask(0x8, true), 0x0);
        CHECK_EQ(targetWriteMask(0xF, false), 0xF);
        CHECK_EQ(targetWriteMask(0x5, true), 0x5);

        // Uploads: any internal format without alpha drops the source's alpha.
        UploadPlan p = planUpload(Gl::RGB565, Gl::RGBA, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.conversion == Conversion::RgbxToRgba && !p.forceOpaque);
        p = planUpload(Gl::RGB16F, Gl::BGRA, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.format == TexFormat::RGBA8Unorm && p.conversion == Conversion::BgrxToRgba);
        p = planUpload(3u, Gl::RGBA, Gl::UNSIGNED_BYTE, 4, 4, false, false, true); // legacy "3 components"
        CHECK(p.conversion == Conversion::RgbxToRgba);
        p = planUpload(Gl::LUMINANCE, Gl::LUMINANCE_ALPHA, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.conversion == Conversion::LuminanceAlphaToRgba && p.forceOpaque);
        p = planUpload(Gl::RGB, Gl::ALPHA, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.conversion == Conversion::AlphaToRgba && p.forceOpaque);
        p = planUpload(Gl::RGB, Gl::RGBA, Gl::UNSIGNED_SHORT_4_4_4_4, 8, 8, false, false, true);
        CHECK(p.conversion == Conversion::Rgba4444ToRgba && p.forceOpaque);
        p = planUpload(Gl::RGB8, Gl::RGBA, Gl::UNSIGNED_SHORT_5_5_5_1, 8, 8, false, false, true);
        CHECK(p.conversion == Conversion::Rgba5551ToRgba && p.forceOpaque);
        // Alpha blocks under an internal format without alpha decode (bc3-rgba would keep alpha).
        p = planUpload(Gl::RGB, Gl::COMPRESSED_RGBA_S3TC_DXT5, Gl::UNSIGNED_BYTE, 64, 64, true, true, true);
        CHECK(p.format == TexFormat::RGBA8Unorm && p.conversion == Conversion::DecodeBC3 && p.forceOpaque);
        CHECK_EQ(p.reason, std::string("the internal format has no alpha"));
        // Unchanged: alpha-carrying formats keep alpha, opaque-by-construction conversions need no pass.
        p = planUpload(Gl::COMPRESSED_RGBA_S3TC_DXT5, Gl::COMPRESSED_RGBA_S3TC_DXT5, Gl::UNSIGNED_BYTE, 64, 64, true,
            true, true);
        CHECK(p.format == TexFormat::BC3RGBAUnorm && p.conversion == Conversion::None && !p.forceOpaque);
        p = planUpload(Gl::LUMINANCE_ALPHA, Gl::LUMINANCE_ALPHA, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.conversion == Conversion::LuminanceAlphaToRgba && !p.forceOpaque);
        p = planUpload(Gl::RGBA, Gl::RGBA, Gl::UNSIGNED_SHORT_4_4_4_4, 8, 8, false, false, true);
        CHECK(!p.forceOpaque);
        p = planUpload(Gl::RGB, Gl::RGB, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.conversion == Conversion::RgbToRgba && !p.forceOpaque);
        p = planUpload(Gl::COMPRESSED_RGB_S3TC_DXT1, 0, 0, 64, 64, true, true, false);
        CHECK(p.conversion == Conversion::DecodeBC1NoAlpha && !p.forceOpaque);
        p = planUpload(Gl::R8, Gl::RED, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.format == TexFormat::R8Unorm && p.conversion == Conversion::None && !p.forceOpaque);
        p = planUpload(Gl::RGBA8, Gl::RGBA, Gl::UNSIGNED_BYTE, 4, 4, false, false, true);
        CHECK(p.conversion == Conversion::None && !p.forceOpaque);

        // The expansion the uploader applies after the conversion.
        const std::uint8_t la[4] = { 10, 0, 20, 128 };
        std::uint8_t out[8];
        CHECK(convertToRgba8(p.conversion == Conversion::None ? Conversion::LuminanceAlphaToRgba : p.conversion, la, 4,
            2, 1, out));
        CHECK(out[3] == 0 && out[7] == 128);
        forceOpaqueAlpha8(out, 2);
        CHECK(out[0] == 10 && out[3] == 255 && out[4] == 20 && out[7] == 255);

        // The texture's own setInternalFormat wins over the image's (loadingscreen/savegamedialog:
        // GL_RGB over RGBA screenshot bytes), as GL allocates it.
        CHECK_EQ(uploadInternalFormat(Gl::RGBA, Gl::RGB, true), Gl::RGB);
        CHECK_EQ(uploadInternalFormat(Gl::RGBA, Gl::RGB, false), Gl::RGBA);
        CHECK_EQ(uploadInternalFormat(Gl::RGBA, 0u, true), Gl::RGBA);
    });

    run("mip extents and row sizes", [] {
        CHECK_EQ(mipLevelCount(256, 256), 9u);
        CHECK_EQ(mipLevelCount(256, 64), 9u);
        CHECK_EQ(mipLevelCount(1, 1), 1u);
        CHECK_EQ(mipLevelCount(5, 3), 3u);
        CHECK_EQ(mipExtent(256, 8), 1u);
        CHECK_EQ(mipExtent(256, 12), 1u);
        CHECK_EQ(mipExtent(100, 2), 25u);
        CHECK_EQ(bytesPerRow(TexFormat::BC1RGBAUnorm, 256), 64u * 8);
        CHECK_EQ(bytesPerRow(TexFormat::BC3RGBAUnorm, 2), 16u); // a 2x2 mip is one block
        CHECK_EQ(rowsPerImage(TexFormat::BC3RGBAUnorm, 2), 1u);
        CHECK_EQ(levelByteSize(TexFormat::BC1RGBAUnorm, 1, 1), 8u);
        CHECK_EQ(levelByteSize(TexFormat::RGBA8Unorm, 3, 5), 60u);
        CHECK_EQ(alignUp(bytesPerRow(TexFormat::RGBA8Unorm, 100), kCopyRowAlignment), 512u);
    });

    run("BC1/BC2/BC3 CPU decode (the fallback without texture-compression-bc)", [] {
        // BC1, c0 = pure red (0xF800) > c1 = pure blue (0x001F): 4-colour mode.
        // Indices: pixel 0 -> 0, pixel 1 -> 1, pixel 2 -> 2, pixel 3 -> 3, rest 0.
        const std::uint8_t bc1[8] = { 0x00, 0xF8, 0x1F, 0x00, 0b11100100, 0, 0, 0 };
        std::vector<std::uint8_t> out(4 * 4 * 4);
        CHECK(convertToRgba8(Conversion::DecodeBC1, bc1, 8, 4, 4, out.data()));
        CHECK(out[0] == 255 && out[1] == 0 && out[2] == 0 && out[3] == 255);
        CHECK(out[4] == 0 && out[5] == 0 && out[6] == 255 && out[7] == 255);
        CHECK(out[8] == 170 && out[10] == 85); // 2/3 red + 1/3 blue
        CHECK(out[12] == 85 && out[14] == 170);
        // 3-colour mode (c0 <= c1): index 3 is transparent black, or opaque black for RGB DXT1.
        const std::uint8_t bc1t[8] = { 0x1F, 0x00, 0x00, 0xF8, 0xFF, 0xFF, 0xFF, 0xFF };
        CHECK(convertToRgba8(Conversion::DecodeBC1, bc1t, 8, 4, 4, out.data()));
        CHECK(out[0] == 0 && out[1] == 0 && out[2] == 0 && out[3] == 0);
        CHECK(convertToRgba8(Conversion::DecodeBC1NoAlpha, bc1t, 8, 4, 4, out.data()));
        CHECK(out[3] == 255);
        // BC2: explicit 4-bit alpha 0x0..0xF; colour white.
        std::uint8_t bc2[16] = { 0x10, 0x32, 0x54, 0x76, 0x98, 0xBA, 0xDC, 0xFE, 0xFF, 0xFF, 0xFF, 0xFF, 0, 0, 0, 0 };
        CHECK(convertToRgba8(Conversion::DecodeBC2, bc2, 16, 4, 4, out.data()));
        CHECK(out[3] == 0 && out[7] == 17 && out[63] == 255 && out[0] == 255);
        // BC3: a0 = 255 > a1 = 0, 8-alpha mode; pixel 0 index 0 (255), pixel 1 index 1 (0),
        // pixel 2 index 2 ((6*255)/7 = 218).
        std::uint8_t bc3[16] = { 255, 0, 0b10001000, 0, 0, 0, 0, 0, 0xFF, 0xFF, 0xFF, 0xFF, 0, 0, 0, 0 };
        // bits: pixel0 = 000, pixel1 = 001, pixel2 = 010 -> 0b010'001'000 = 0x88, next byte 0.
        CHECK(convertToRgba8(Conversion::DecodeBC3, bc3, 16, 4, 4, out.data()));
        CHECK(out[3] == 255 && out[7] == 0 && out[11] == 218);
        // Non-multiple-of-4 sizes clip the block; short input fails instead of overreading.
        std::vector<std::uint8_t> small(2 * 3 * 4);
        CHECK(convertToRgba8(Conversion::DecodeBC1, bc1, 8, 2, 3, small.data()));
        CHECK(small[0] == 255 && small[4] == 0 && small[6] == 255);
        CHECK(!convertToRgba8(Conversion::DecodeBC1, bc1, 7, 4, 4, out.data()));
        CHECK(!convertToRgba8(Conversion::DecodeBC1, bc1, 8, 8, 4, out.data()));
    });

    run("BC known blocks: 3-colour midpoint, BC3 6-alpha mode, BC2/BC3 colour ignores c0 <= c1", [] {
        std::vector<std::uint8_t> out(4 * 4 * 4);
        // BC1 c0 = blue (0x001F) <= c1 = red (0xF800): index 2 is the midpoint (127, 0, 127).
        const std::uint8_t mid[8] = { 0x1F, 0x00, 0x00, 0xF8, 0b00100100, 0, 0, 0 };
        CHECK(convertToRgba8(Conversion::DecodeBC1, mid, 8, 4, 4, out.data()));
        CHECK(out[0] == 0 && out[2] == 255 && out[3] == 255); // index 0: blue
        CHECK(out[4] == 255 && out[6] == 0); // index 1: red
        CHECK(out[8] == 127 && out[9] == 0 && out[10] == 127 && out[11] == 255); // index 2: midpoint
        // BC3 a0 = 0 <= a1 = 200: 6-alpha mode; index 6 = 0, index 7 = 255, index 2 = (4*0+1*200)/5 = 40.
        // pixel0 = 6 (110), pixel1 = 7 (111), pixel2 = 2 (010): bits 010'111'110 = 0xBE, 0x00.
        std::uint8_t bc3[16] = { 0, 200, 0xBE, 0x00, 0, 0, 0, 0, 0xFF, 0xFF, 0xFF, 0xFF, 0, 0, 0, 0 };
        CHECK(convertToRgba8(Conversion::DecodeBC3, bc3, 16, 4, 4, out.data()));
        CHECK(out[3] == 0 && out[7] == 255 && out[11] == 40 && out[15] == 0); // pixel3 index 0 = a0 = 0
        // BC2/BC3 colour halves are always 4-colour, even with c0 <= c1: index 3 is 2/3 c1.
        std::uint8_t bc2[16] = { 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x1F, 0x00, 0x00, 0xF8, 0x03, 0, 0, 0 };
        CHECK(convertToRgba8(Conversion::DecodeBC2, bc2, 16, 4, 4, out.data()));
        CHECK(out[0] == 170 && out[2] == 85 && out[3] == 255); // (blue + 2*red) / 3
    });

    run("RGB DXT1 punch-through scan: only texels inside the level count", [] {
        // 4-colour block (c0 > c1) with every index 3: never punch-through.
        const std::uint8_t four[8] = { 0x00, 0xF8, 0x1F, 0x00, 0xFF, 0xFF, 0xFF, 0xFF };
        CHECK_EQ(bc1PunchThroughPixels(four, 8, 4, 4), std::size_t(0));
        // 3-colour block with all indices 3: 16 texels in a 4x4 level, 4 in a 2x2 mip, 2 in 1x2.
        const std::uint8_t three[8] = { 0x1F, 0x00, 0x00, 0xF8, 0xFF, 0xFF, 0xFF, 0xFF };
        CHECK_EQ(bc1PunchThroughPixels(three, 8, 4, 4), std::size_t(16));
        CHECK_EQ(bc1PunchThroughPixels(three, 8, 2, 2), std::size_t(4));
        CHECK_EQ(bc1PunchThroughPixels(three, 8, 1, 2), std::size_t(2));
        // 3-colour block whose index 3 sits only in the padding of a 2x2 mip (pixels 2,3 and rows 2-3).
        const std::uint8_t padOnly[8] = { 0x1F, 0x00, 0x00, 0xF8, 0b11110000, 0b11110000, 0xFF, 0xFF };
        CHECK_EQ(bc1PunchThroughPixels(padOnly, 8, 2, 2), std::size_t(0));
        CHECK_EQ(bc1PunchThroughPixels(padOnly, 8, 4, 4), std::size_t(12));
        // c0 == c1 is 3-colour too; indices 0..2 only: clean.
        const std::uint8_t eq[8] = { 0x10, 0x00, 0x10, 0x00, 0b10100100, 0, 0, 0 };
        CHECK_EQ(bc1PunchThroughPixels(eq, 8, 4, 4), std::size_t(0));
        // Two blocks in an 8x4 level; short data counts whole blocks only; null is 0.
        std::uint8_t two[16];
        std::memcpy(two, four, 8);
        std::memcpy(two + 8, three, 8);
        CHECK_EQ(bc1PunchThroughPixels(two, 16, 8, 4), std::size_t(16));
        CHECK_EQ(bc1PunchThroughPixels(two, 15, 8, 4), std::size_t(0));
        CHECK_EQ(bc1PunchThroughPixels(nullptr, 0, 4, 4), std::size_t(0));
    });

    run("16-bit and RGBX texel expansion", [] {
        std::uint8_t out[8];
        // R5G6B5 0xF800 = red, 0x07E0 = green (little-endian bytes).
        const std::uint8_t c565[4] = { 0x00, 0xF8, 0xE0, 0x07 };
        CHECK(convertToRgba8(Conversion::Rgb565ToRgba, c565, 4, 2, 1, out));
        CHECK(out[0] == 255 && out[1] == 0 && out[2] == 0 && out[3] == 255);
        CHECK(out[4] == 0 && out[5] == 255 && out[6] == 0);
        // A1R5G5B5: 0x801F = opaque blue, 0x7C00 = transparent red.
        const std::uint8_t c1555[4] = { 0x1F, 0x80, 0x00, 0x7C };
        CHECK(convertToRgba8(Conversion::Argb1555ToRgba, c1555, 4, 2, 1, out));
        CHECK(out[0] == 0 && out[2] == 255 && out[3] == 255);
        CHECK(out[4] == 255 && out[6] == 0 && out[7] == 0);
        CHECK(convertToRgba8(Conversion::Xrgb1555ToRgba, c1555, 4, 2, 1, out));
        CHECK(out[7] == 255);
        // A4R4G4B4: 0x8F00 = red at alpha 0x8 (136), 0x00F0 = green, alpha 0.
        const std::uint8_t c4444[4] = { 0x00, 0x8F, 0xF0, 0x00 };
        CHECK(convertToRgba8(Conversion::Argb4444ToRgba, c4444, 4, 2, 1, out));
        CHECK(out[0] == 255 && out[1] == 0 && out[3] == 136);
        CHECK(out[5] == 255 && out[7] == 0);
        CHECK(convertToRgba8(Conversion::Xrgb4444ToRgba, c4444, 4, 2, 1, out));
        CHECK(out[3] == 255 && out[7] == 255);
        // GLES RGBA5551 0xF801 = opaque red; RGBA4444 0x0F0F = green, alpha 255.
        const std::uint8_t c5551[4] = { 0x01, 0xF8, 0x0F, 0x0F };
        CHECK(convertToRgba8(Conversion::Rgba5551ToRgba, c5551, 2, 1, 1, out));
        CHECK(out[0] == 255 && out[1] == 0 && out[3] == 255);
        CHECK(convertToRgba8(Conversion::Rgba4444ToRgba, c5551 + 2, 2, 1, 1, out));
        CHECK(out[0] == 0 && out[1] == 255 && out[2] == 0 && out[3] == 255);
        CHECK(!convertToRgba8(Conversion::Rgb565ToRgba, c565, 3, 2, 1, out));
        // RGBX / BGRX: the 4th byte is dropped for alpha 255.
        const std::uint8_t x[8] = { 1, 2, 3, 0, 4, 5, 6, 7 };
        CHECK(convertToRgba8(Conversion::RgbxToRgba, x, 8, 2, 1, out));
        CHECK(out[0] == 1 && out[2] == 3 && out[3] == 255 && out[7] == 255);
        CHECK(convertToRgba8(Conversion::BgrxToRgba, x, 8, 2, 1, out));
        CHECK(out[0] == 3 && out[2] == 1 && out[3] == 255 && out[4] == 6);
    });

    run("pixel conversions and box-filter mips", [] {
        const std::uint8_t bgr[6] = { 1, 2, 3, 4, 5, 6 };
        std::uint8_t out[8];
        CHECK(convertToRgba8(Conversion::BgrToRgba, bgr, 6, 2, 1, out));
        CHECK(out[0] == 3 && out[1] == 2 && out[2] == 1 && out[3] == 255 && out[4] == 6);
        const std::uint8_t la[4] = { 10, 20, 30, 40 };
        CHECK(convertToRgba8(Conversion::LuminanceAlphaToRgba, la, 4, 2, 1, out));
        CHECK(out[0] == 10 && out[2] == 10 && out[3] == 20 && out[7] == 40);
        CHECK(convertToRgba8(Conversion::AlphaToRgba, la, 2, 2, 1, out));
        CHECK(out[0] == 0 && out[3] == 10);
        CHECK(!convertToRgba8(Conversion::RgbToRgba, bgr, 5, 2, 1, out));

        // 2x2 -> 1x1 averages with rounding; 3x1 -> 1x1 clamps at the edge.
        const std::uint8_t q[16] = { 0, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 1, 1, 1, 1 };
        std::uint8_t d[4];
        downsampleRgba8(q, 2, 2, d);
        CHECK(d[0] == 128); // (0 + 255 + 255 + 1 + 2) / 4
        const std::uint8_t row[12] = { 0, 0, 0, 0, 100, 100, 100, 100, 200, 200, 200, 200 };
        downsampleRgba8(row, 3, 1, d);
        CHECK(d[0] == 50);
    });

    run("samplers", [] {
        SamplerDesc s = samplerFor(Gl::LINEAR_MIPMAP_LINEAR, Gl::LINEAR, Gl::REPEAT, Gl::CLAMP_TO_BORDER,
            Gl::MIRRORED_REPEAT, 4.f);
        CHECK(s.u == AddressMode::Repeat && s.v == AddressMode::ClampToEdge && s.w == AddressMode::MirrorRepeat);
        CHECK(s.mipmapped && s.mip == FilterMode::Linear && s.maxAnisotropy == 4);
        s = samplerFor(Gl::NEAREST_MIPMAP_LINEAR, Gl::LINEAR, Gl::REPEAT, Gl::REPEAT, Gl::REPEAT, 8.f);
        CHECK(s.min == FilterMode::Nearest && s.maxAnisotropy == 1); // anisotropy needs all-linear
        s = samplerFor(Gl::LINEAR, Gl::NEAREST, Gl::REPEAT, Gl::REPEAT, Gl::REPEAT, 1.f);
        CHECK(!s.mipmapped && s.mag == FilterMode::Nearest);
        CHECK(samplerFor(Gl::LINEAR, Gl::LINEAR, Gl::REPEAT, Gl::REPEAT, Gl::REPEAT, 1.f).key()
            != samplerFor(Gl::LINEAR, Gl::LINEAR, Gl::CLAMP_TO_EDGE, Gl::REPEAT, Gl::REPEAT, 1.f).key());
    });

    run("WGSL uniform layout", [] {
        CHECK_EQ(uniformLayout(UType::Vec3).align, 16u);
        CHECK_EQ(uniformLayout(UType::Vec3).size, 12u);
        CHECK_EQ(uniformLayout(UType::Mat3).size, 48u);
        CHECK_EQ(uniformArrayStride(UType::Float), 16u);
        CHECK_EQ(uniformArrayStride(UType::Vec3), 16u);
        CHECK_EQ(uniformArrayStride(UType::Mat4), 64u);
        std::uint32_t size = 0;
        // struct { mat4 a; vec3 b; float c; vec2 d; vec3 e[2]; int f; }
        const std::vector<std::uint32_t> off = layoutBlock(
            { { UType::Mat4, 0 }, { UType::Vec3, 0 }, { UType::Float, 0 }, { UType::Vec2, 0 }, { UType::Vec3, 2 },
                { UType::Int, 0 } },
            size);
        CHECK((off == std::vector<std::uint32_t>{ 0, 64, 76, 80, 96, 128 }));
        CHECK_EQ(size, 144u);
    });

    run("uniform packing by reflection", [] {
        std::vector<std::uint8_t> block(256, 0xAB);
        ReflectedUniform mv{ "osg_ModelViewMatrix", 2, 0, 0, UType::Mat4, 0 };
        float m[16];
        for (int i = 0; i < 16; ++i)
            m[i] = static_cast<float>(i);
        CHECK(packUniformFloats(mv, m, 16, block.data(), 256));
        CHECK(readF(block, 0) == 0.f && readF(block, 60) == 15.f);

        // mat3: GL's 9 column-major floats -> three 16-byte columns, pad zeroed.
        ReflectedUniform nm{ "osg_NormalMatrix", 2, 0, 64, UType::Mat3, 0 };
        float n[9] = { 1, 2, 3, 4, 5, 6, 7, 8, 9 };
        CHECK(packUniformFloats(nm, n, 9, block.data(), 256));
        CHECK(readF(block, 64) == 1.f && readF(block, 72) == 3.f && readF(block, 76) == 0.f);
        CHECK(readF(block, 80) == 4.f && readF(block, 96) == 7.f && readF(block, 104) == 9.f);

        // vec3 array: stride 16; elements past the given values are zeroed.
        ReflectedUniform pos{ "positions", 2, 0, 112, UType::Vec3, 3 };
        float p[6] = { 1, 2, 3, 4, 5, 6 };
        CHECK(packUniformFloats(pos, p, 6, block.data(), 256));
        CHECK(readF(block, 112) == 1.f && readF(block, 128) == 4.f && readF(block, 136) == 6.f);
        CHECK(readF(block, 144) == 0.f && readF(block, 152) == 0.f);

        // int and bool.
        ReflectedUniform cnt{ "positionCount", 2, 0, 160, UType::Int, 0 };
        std::int32_t three = 3;
        CHECK(packUniformInts(cnt, &three, 1, block.data(), 256));
        CHECK_EQ(readI(block, 160), 3);
        ReflectedUniform flag{ "useFog", 2, 0, 164, UType::Bool, 0 };
        std::int32_t seven = 7;
        CHECK(packUniformInts(flag, &seven, 1, block.data(), 256));
        CHECK_EQ(readI(block, 164), 1);

        // An overrun writes nothing.
        ReflectedUniform tooFar{ "x", 2, 0, 250, UType::Vec4, 0 };
        std::vector<std::uint8_t> before = block;
        CHECK(!packUniformFloats(tooFar, p, 4, block.data(), 256));
        CHECK(block == before);
    });

    run("reflection sidecar parsing", [] {
        const char* text = "omw-wgsl-reflect 1\n"
                           "# objects.vert, one permutation\n"
                           "stage vertex\n"
                           "entry main\n"
                           "block 0 0 256\n"
                           "uniform 0 0 0 mat4 0 osg_ProjectionMatrix\n"
                           "uniform 0 0 64 vec4 0 clipPlane\n"
                           "block 2 0 128\n"
                           "uniform 2 0 0 mat4 0 osg_ModelViewMatrix\n"
                           "uniform 2 0 64 mat3 0 osg_NormalMatrix\n"
                           "texture 1 0 0 2d float diffuseMap\n"
                           "sampler 1 1 0 filtering diffuseMapSampler\n"
                           "input 0 position osg_Vertex\n"
                           "input 3 color osg_Color\n"
                           "input 8 texcoord0 osg_MultiTexCoord0\n"
                           "clipdistances\n";
        Reflection r;
        std::string err;
        CHECK(parseReflection(text, r, err));
        CHECK_EQ(err, std::string());
        CHECK_EQ(r.stage, std::string("vertex"));
        CHECK_EQ(r.blocks.size(), 2u);
        CHECK_EQ(r.uniforms.size(), 4u);
        CHECK(r.uniforms[3].type == UType::Mat3 && r.uniforms[3].offset == 64);
        CHECK(r.textures.size() == 1 && r.textures[0].unit == 0);
        CHECK(r.samplers.size() == 1 && !r.samplers[0].comparison);
        CHECK(r.inputs.size() == 3 && r.inputs[2].slot == VertexSlot::TexCoord && r.inputs[2].index == 0);
        CHECK(r.writesClipDistances);

        // OT3-2219: of those, what the module's WGSL reads (a member it only declares is not), once each.
        {
            std::vector<omw::wg::gllink::Name> names;
            const char* wgsl = "struct A { osg_ProjectionMatrix: mat4x4<f32>, clipPlane: vec4<f32>, }\n"
                               "struct B { osg_ModelViewMatrix: mat4x4<f32>, osg_NormalMatrix: mat3x3<f32>, }\n"
                               "var diffuseMap: texture_2d<f32>;\n"
                               "fn main_1() { let a = u.osg_ProjectionMatrix; let b = v.osg_ModelViewMatrix;\n"
                               " let c = textureLoad(diffuseMap, p, 0); }\n";
            namesRead(r, wgsl, names);
            namesRead(r, wgsl, names); // the other variant of the same source
            CHECK_EQ(names.size(), 3u);
            CHECK(names.size() == 3 && names[0].name == "osg_ProjectionMatrix" && names[0].type == 0x8B5C && names[0].size == 1);
            CHECK(names.size() == 3 && names[1].name == "osg_ModelViewMatrix");
            CHECK(names.size() == 3 && names[2].name == "diffuseMap" && names[2].type == 0x8B5E);
            Reflection lights;
            CHECK(parseReflection("omw-wgsl-reflect 1\nstage fragment\nblock 0 3 2064\nuniform 0 3 0 int 0 PointLightCount\n"
                                  "uniform 0 3 16 mat4 32 LightBuffer\n", lights, err));
            names.clear();
            namesRead(lights, "struct L { PointLightCount: i32, LightBuffer: array<mat4x4<f32>, 32>, }\n"
                              "fn f() { let m = l.LightBuffer[i]; }", names);
            CHECK(names.size() == 1 && names[0].name == "LightBuffer" && names[0].size == 32);
        }

        const char* comp = "omw-wgsl-reflect 1\nstage compute\nworkgroup 16 16 1\n"
                           "storage 0 0 0 rgba16float write imageOut\n"
                           "storage 0 1 1 rgba16float read imageIn\n";
        CHECK(parseReflection(comp, r, err));
        CHECK(r.workgroup[0] == 16 && r.workgroup[1] == 16 && r.workgroup[2] == 1);
        CHECK(r.storageTextures.size() == 2 && r.storageTextures[1].access == StorageAccess::Read);

        CHECK(!parseReflection("omw-wgsl-reflect 2\nstage vertex\n", r, err));
        CHECK(!parseReflection("omw-wgsl-reflect 1\nstage vertex\nfrobnicate 1\n", r, err));
        CHECK(err.find("unknown directive") != std::string::npos);
        CHECK(!parseReflection("omw-wgsl-reflect 1\nstage vertex\nuniform 0 0 0 vec4 0 x\n", r, err));
        CHECK(err.find("in no block") != std::string::npos);
        CHECK(!parseReflection("omw-wgsl-reflect 1\nstage vertex\nblock 0 0 16\nuniform 0 0 4 vec4 0 x\n", r, err));
        CHECK(err.find("overruns") != std::string::npos);
        CHECK(!parseReflection("omw-wgsl-reflect 1\n", r, err));

        // WG5 bake (OT3-247): a depth texture read through a GLSL sampler2D is `unfilterable`
        // with a `nonfiltering` sampler; the sampler's unit comes from the uniform of its name.
        CHECK(parseReflection("omw-wgsl-reflect 1\nstage fragment\n"
                              "texture 1 10 5 2d unfilterable opaqueDepthTex\n"
                              "sampler 1 11 5 nonfiltering opaqueDepthTex\n"
                              "sampler 1 3 1 comparison shadowTexture0\n",
            r, err));
        CHECK(r.textures.size() == 1 && r.textures[0].sample == TextureSample::UnfilterableFloat);
        CHECK(r.samplers.size() == 2 && r.samplers[0].nonFiltering && !r.samplers[0].comparison);
        CHECK(r.samplers[1].comparison && !r.samplers[1].nonFiltering);
        CHECK(!parseReflection("omw-wgsl-reflect 1\nstage fragment\nsampler 1 1 0 bilinear x\n", r, err));
        SamplerDesc lin;
        lin.maxAnisotropy = 16;
        const SamplerDesc nf = nonFilteringSampler(lin);
        CHECK(nf.mag == FilterMode::Nearest && nf.min == FilterMode::Nearest && nf.mip == FilterMode::Nearest);
        CHECK(nf.maxAnisotropy == 1 && nf.u == lin.u && nf.mipmapped == lin.mipmapped);
        CHECK_EQ(textureUnitFor(3, true, 7), 7u);
        CHECK_EQ(textureUnitFor(3, false, 7), 3u);
        CHECK_EQ(textureUnitFor(3, true, -1), 3u);
    });

    run("OT3-922: AutoDepth's applied function under reverse-Z", [] {
        CHECK_EQ(appliedDepthFunction(Gl::LEQUAL, true), static_cast<std::uint32_t>(Gl::GEQUAL));
        CHECK_EQ(appliedDepthFunction(Gl::LESS, true), static_cast<std::uint32_t>(Gl::GREATER));
        CHECK_EQ(appliedDepthFunction(Gl::GREATER, true), static_cast<std::uint32_t>(Gl::LESS));
        CHECK_EQ(appliedDepthFunction(Gl::GEQUAL, true), static_cast<std::uint32_t>(Gl::LEQUAL));
        CHECK_EQ(appliedDepthFunction(Gl::ALWAYS, true), static_cast<std::uint32_t>(Gl::ALWAYS));
        CHECK_EQ(appliedDepthFunction(Gl::EQUAL, true), static_cast<std::uint32_t>(Gl::EQUAL));
        CHECK_EQ(appliedDepthFunction(Gl::LEQUAL, false), static_cast<std::uint32_t>(Gl::LEQUAL));
        GlDrawState gl;
        gl.depthTest = true;
        gl.depthFunc = appliedDepthFunction(Gl::LEQUAL, true);
        CHECK(derivePipelineState(gl, Topology::TriangleList, true, PassConvention{}).depthCompare == CompareFunc::GreaterEqual);
    });

    run("WGSL module naming", [] {
        CHECK_EQ(templateNameFromShaderName("12 compatibility/objects.vert"), std::string("compatibility/objects.vert"));
        CHECK_EQ(templateNameFromShaderName("core/ripples_blobber.comp"), std::string("core/ripples_blobber.comp"));
        CHECK_EQ(templateNameFromShaderName("x1 y"), std::string("x1 y"));
        CHECK_EQ(stageOfTemplate("compatibility/water.frag"), std::string("frag"));
        // OT3-248: OSG's import_defines insertion, byte for byte as a ?shaderlog=1 capture of
        // objects.frag under the character preview's FORCE_OPAQUE (2026-11-24)
        CHECK_EQ(withShaderDefines("#version 300 es\nprecision highp float;\n", ""),
            std::string("#version 300 es\nprecision highp float;\n"));
        CHECK_EQ(withShaderDefines("#version 300 es\nprecision highp float;\n", "#define FORCE_OPAQUE 1\n"),
            std::string("#version 300 es\n#define FORCE_OPAQUE 1\n// following version spec has been automatically "
                        "reassigned to start of source list: #version 300 es\nprecision highp float;\n"));
        CHECK_EQ(withShaderDefines("\n  #version 300 es\r\nvoid main(){}", "#define A\n"),
            std::string("#version 300 es \n#define A\n\n  // following version spec has been automatically "
                        "reassigned to start of source list: #version 300 es \nvoid main(){}"));
        CHECK_EQ(withShaderDefines("void main(){}\n", "#define A 1\n"), std::string("#define A 1\nvoid main(){}\n"));
        CHECK_EQ(stageOfTemplate("lib/x.glsl"), std::string());
        const std::vector<std::string> c = wgslModuleCandidates("compatibility/objects.vert", "0123456789abcdef", false);
        CHECK((c == std::vector<std::string>{ "0123456789abcdef.vert.wgsl", "templates/compatibility/objects.vert.wgsl" }));
        // an omwfx pass ("main"): the stage comes from the shader type
        CHECK((wgslModuleCandidates("main", "0123456789abcdef", false, "vert")
            == std::vector<std::string>{ "0123456789abcdef.vert.wgsl", "templates/main.wgsl" }));
        CHECK((wgslModuleCandidates("main", "0123456789abcdef", false)
            == std::vector<std::string>{ "templates/main.wgsl" }));
        CHECK((wgslModuleCandidates("compatibility/objects.vert", "0123456789abcdef", false, "frag")
            == std::vector<std::string>{ "0123456789abcdef.vert.wgsl", "templates/compatibility/objects.vert.wgsl" }));
        const std::vector<std::string> cc = wgslModuleCandidates("compatibility/objects.vert", "0123456789abcdef", true);
        CHECK(cc.size() == 4 && cc[0] == "0123456789abcdef.vert.clip.wgsl"
            && cc[2] == "templates/compatibility/objects.vert.clip.wgsl");
        const std::vector<std::string> comp = wgslModuleCandidates("core/ripples_simulate.comp", "", false);
        CHECK((comp == std::vector<std::string>{ "templates/core/ripples_simulate.comp.wgsl" }));
    });

    run("OT3-1801: nearest baked key for a missed scene shader", [] {
        const std::string D = "alphaToCoverage=0|diffuseMap=1|diffuseMapUV=0|glowMap=0|glowMapUV=0|normalMap=1|normalMapUV=1|"
                              "reconstructNormalZ=1|specularMap=1|specularMapUV=2|specularMapFollowsDiffuse=0";
        const std::vector<std::string> sets = fallbackDefineSets(D);
        // specular first, then normal (with reconstructNormalZ); unchanged steps are left out
        CHECK_EQ(sets.size(), std::size_t(2));
        CHECK(sets[0].find("specularMap=0|specularMapUV=0") != std::string::npos && sets[0].find("normalMap=1") != std::string::npos);
        CHECK(sets[1].find("normalMap=0|normalMapUV=0|reconstructNormalZ=0") != std::string::npos);
        CHECK(fallbackDefineSets("").empty());
        CHECK((splitShaderKey("compatibility/objects.frag|a=1") == std::pair<std::string_view, std::string_view>{ "compatibility/objects.frag", "a=1" }));

        FallbackIndex idx;
        const std::string plain = sets[1];
        const std::string text = "0\taaaaaaaaaaaaaaaa\tcompatibility/objects.vert|" + plain + "\n"
            + "0\tbbbbbbbbbbbbbbbb\tcompatibility/objects.frag|" + plain + "\n"
            + "1\tcccccccccccccccc\tcompatibility/objects.vert|" + plain + "\n"
            + "1\tdddddddddddddddd\tcompatibility/objects.frag|" + plain + "\n"
            + "0\teeeeeeeeeeeeeeee\tcompatibility/objects.frag|" + sets[0] + "\n" // frag only: not a program
            + "x\tffffffffffffffff\tbad\nmalformed line\n";
        CHECK_EQ(idx.parse(text), std::size_t(5));
        CHECK_EQ(idx.setOf("cccccccccccccccc"), 1);
        CHECK_EQ(idx.setOf("0000000000000000"), -1);
        const auto c0 = idx.choose("compatibility/objects.vert|" + D, "compatibility/objects.frag|" + D, 0);
        CHECK(c0 && c0->vertHash == "aaaaaaaaaaaaaaaa" && c0->fragHash == "bbbbbbbbbbbbbbbb" && c0->defines == plain);
        const auto c1 = idx.choose("compatibility/objects.vert|" + D, "compatibility/objects.frag|" + D, 1);
        CHECK(c1 && c1->vertHash == "cccccccccccccccc");
        // unknown set, mismatched stage defines, nothing left to drop: no fallback (a true miss)
        CHECK(!idx.choose("compatibility/objects.vert|" + D, "compatibility/objects.frag|" + D, 2));
        CHECK(!idx.choose("compatibility/objects.vert|" + D, "compatibility/objects.frag|" + plain, 0));
        // finding 1351: the same key, whose source missed for one number among the global defines (the grass's
        // fade distance): that pair, not a page sent to WebGL2
        const auto same = idx.choose("compatibility/objects.vert|" + plain, "compatibility/objects.frag|" + plain, 0);
        CHECK(same && same->fragHash == "bbbbbbbbbbbbbbbb" && same->defines == plain);
        CHECK(!idx.choose("", "", 0));
    });

    run("finding 1354: a key no dropped map leads to draws with the nearest one there is", [] {
        // The campfire's smoke: additive AND alpha tested, baked neither way together.
        const std::string tail = "|diffuseMap=1|diffuseMapUV=0|forcePPL=0|particle=1|softParticles=1";
        const std::string fire = "additiveBlending=1|adjustCoverage=0|alphaFunc=516" + tail + "|useGPUShader4=1";
        const std::string add = "additiveBlending=1|adjustCoverage=0|alphaFunc=519" + tail;
        const std::string tested = "additiveBlending=0|adjustCoverage=0|alphaFunc=516" + tail + "|useGPUShader4=1";
        const std::string solid = "additiveBlending=0|adjustCoverage=0|alphaFunc=519|diffuseMap=1|diffuseMapUV=0|particle=0|softParticles=0";
        CHECK_EQ(nearestCost(fire, fire), 0);
        CHECK_EQ(nearestCost(fire, add), 3); // a blended texel of no alpha shows nothing: the test is the smaller loss
        CHECK_EQ(nearestCost(fire, tested), 5);
        CHECK(nearestCost(fire, solid) > 20);
        CHECK_EQ(nearestCost(add, fire), -1); // no alpha reference on that draw
        CHECK_EQ(nearestCost(solid, add), -1); // no depth for the soft edge
        // OT3-1232: rain in lamplight falls as plain rain, never plain rain as lit
        const std::string rain = "diffuseMap=1|diffuseMapUV=0|particle=1|simpleLighting=1", lit = rain + "|rainPointLighting=1";
        CHECK_EQ(nearestCost(lit, rain), 2);
        const std::string roofs = "|particleOcclusion=1";
        CHECK(nearestCost(lit + roofs, rain + roofs) < nearestCost(lit + roofs, lit)); // rather unlit than in the house
        CHECK_EQ(nearestCost(rain, lit), -1);
        // maps: never one the draw has not; the same map on another unit reads other coordinates
        CHECK_EQ(nearestCost("diffuseMap=1|diffuseMapUV=0", "diffuseMap=1|diffuseMapUV=0|envMap=1|envMapUV=3"), -1);
        CHECK_EQ(nearestCost("normalMap=1|normalMapUV=2", "normalMap=1|normalMapUV=1"), -1);
        CHECK_EQ(nearestCost("glowMap=1|glowMapUV=4", "glowMap=1|glowMapUV=1"), 0);
        CHECK_EQ(nearestCost("darkMap=1|darkMapUV=0", "diffuseMap=1|diffuseMapUV=0"), 9); // the picture on unit 0 all the same
        CHECK_EQ(nearestCost("darkMap=1|darkMapUV=1", "diffuseMap=1|diffuseMapUV=0"), -1);
        // texture matrices: a unit the draw does not set would read a matrix of zeros
        const std::string two = "darkMap=1|darkMapUV=1|diffuseMap=1|diffuseMapUV=0|textureMatrixUniforms=0,1";
        CHECK_EQ(nearestCost(two, "darkMap=0|darkMapUV=0|diffuseMap=1|diffuseMapUV=0|textureMatrixUniforms=0"), 4);
        CHECK_EQ(nearestCost(two, "darkMap=0|darkMapUV=0|diffuseMap=1|diffuseMapUV=0"), 10);
        CHECK_EQ(nearestCost("diffuseMap=1|diffuseMapUV=0", "diffuseMap=1|diffuseMapUV=0|textureMatrixUniforms=0"), -1);
        // what this list does not judge must be the same: the ground's layers
        CHECK_EQ(nearestCost("blendMap=1|layerCount=2", "blendMap=1|layerCount=3"), -1);

        FallbackIndex idx;
        const auto lines = [](const std::string& set, const std::string& v, const std::string& f, const std::string& d, const std::string& variant = "") {
            return set + "\t" + v + "\tcompatibility/objects.vert|" + d + "\n" + set + "\t" + f + "\tcompatibility/objects.frag|" + d + variant + "\n";
        };
        idx.parse(lines("0", "aaaaaaaaaaaaaaa0", "bbbbbbbbbbbbbbb0", add) + lines("0", "aaaaaaaaaaaaaaa1", "bbbbbbbbbbbbbbb1", tested)
            + lines("1", "aaaaaaaaaaaaaaa1", "bbbbbbbbbbbbbbb2", tested) + lines("0", "aaaaaaaaaaaaaaa0", "bbbbbbbbbbbbbbb3", add, "|#FORCE_OPAQUE=0"));
        const std::string V = "compatibility/objects.vert|", F = "compatibility/objects.frag|";
        const auto c = idx.choose(V + fire, F + fire, 0);
        CHECK(c && c->fragHash == "bbbbbbbbbbbbbbb0" && c->vertHash == "aaaaaaaaaaaaaaa0" && c->defines == add && c->nearest);
        const auto other = idx.choose(V + fire, F + fire, 1); // that set has only the tested one
        CHECK(other && other->fragHash == "bbbbbbbbbbbbbbb2");
        // the character preview's own variant, and nothing of the world's for one it lacks
        const auto doll = idx.choose(V + fire, F + fire + "|#FORCE_OPAQUE=0", 0);
        CHECK(doll && doll->fragHash == "bbbbbbbbbbbbbbb3");
        CHECK(!idx.choose(V + fire, F + fire + "|#FORCE_OPAQUE=1", 0));
        CHECK_EQ(variantKey("#define FORCE_OPAQUE 1\n"), std::string("|#FORCE_OPAQUE=1"));
        CHECK_EQ(variantKey(""), std::string());
        CHECK_EQ(shortKey(F + fire), std::string("additiveBlending alphaFunc=516 diffuseMap particle softParticles useGPUShader4"));
        // a vertex shader two sets share does not tell which one this session is in
        CHECK(!idx.oneSet("aaaaaaaaaaaaaaa1") && idx.oneSet("bbbbbbbbbbbbbbb2") && !idx.oneSet("0000000000000000"));
    });

    run("particle quads (WG7: rain/snow through the vertex ring)", [] {
        ParticleIn p;
        p.center[0] = 10;
        p.center[2] = 5;
        p.halfExtent = 2;
        p.rgba[3] = 0.5f;
        p.s = 0.25f;
        p.sTile = 0.25f;
        // Rain: FIXED alignment, X = (0.1, 0, 0), Y = (0, 0, -1) (sky.cpp).
        ParticleFrame rain;
        rain.billboard = false;
        const float ax[3] = { 0.1f, 0, 0 }, ay[3] = { 0, 0, -1 };
        std::memcpy(rain.alignX, ax, sizeof ax);
        std::memcpy(rain.alignY, ay, sizeof ay);
        std::vector<float> pos, col, uv;
        buildParticleQuads(&p, 1, rain, pos, col, uv);
        CHECK_EQ(pos.size(), 12u);
        CHECK_EQ(col.size(), 16u);
        CHECK_EQ(uv.size(), 8u);
        auto near = [](float a, float b) { return std::fabs(a - b) < 1e-5f; };
        // corner 0 = center - X*h - Y*h = (10 - 0.2, 0, 5 + 2)
        CHECK(near(pos[0], 9.8f) && near(pos[1], 0.f) && near(pos[2], 7.f));
        // corner 2 = center + X*h + Y*h = (10.2, 0, 3)
        CHECK(near(pos[6], 10.2f) && near(pos[8], 3.f));
        CHECK(near(uv[0], 0.25f) && near(uv[2], 0.5f) && near(uv[5], 1.f));
        CHECK(col[3] == 0.5f && col[15] == 0.5f);
        // A quarter turn about z maps X onto Y (FIXED axes in the xy plane: the ripples).
        p.rotation[2] = 1.5707963f;
        pos.clear();
        ParticleFrame flat;
        flat.billboard = false;
        buildParticleQuads(&p, 1, flat, pos, col, uv);
        CHECK(near(pos[0], 10.f + 2.f) && near(pos[1], -2.f)); // -x'-y' with x' = Y, y' = -X

        std::vector<std::uint32_t> idx;
        quadListIndices(2, idx);
        CHECK((idx == std::vector<std::uint32_t>{ 0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7 }));
    });

    run("particle axes as osgParticle draws them (WG7: scale frame, align vectors, local-z rotation)", [] {
        auto near = [](float a, float b) { return std::fabs(a - b) < 1e-5f; };
        float x[3], y[3];
        // FIXED with a rotation turns the align vectors about LOCAL z (R.makeRotate, then the
        // axes): rain's Y = (0, 0, -1) stays put, X turns in the xy plane. The pre-WG7-fix code
        // turned X towards Y instead.
        ParticleFrame rain;
        rain.billboard = false;
        rain.alignX[0] = 0.1f;
        rain.alignX[1] = 0;
        rain.alignY[1] = 0;
        rain.alignY[2] = -1;
        const float none[3] = { 0, 0, 0 }, quarterZ[3] = { 0, 0, 1.5707963f };
        particleAxes(rain, quarterZ, x, y);
        CHECK(near(x[0], 0.f) && near(x[1], 0.1f) && near(x[2], 0.f));
        CHECK(near(y[0], 0.f) && near(y[1], 0.f) && near(y[2], -1.f));
        // BILLBOARD, the system under a uniform scale 2 (a NIF node scale; the view itself is a
        // rotation). MV(r, c): rows of osg's row-vector matrix; a 90-degree view yaw: local x -> eye -z.
        ParticleFrame bb;
        const double s = 2.0;
        const double mv[9] = { 0, 0, -s, 0, s, 0, s, 0, 0 };
        std::memcpy(bb.mv, mv, sizeof mv);
        // WORLD_COORDINATES (osgParticle's default): k = 1/|MV*align|^2, so the corner offset
        // MV*X*h has length h / 2 in local units and h in eye/world units. The old code
        // normalised (LOCAL), drawing every scaled billboard emitter s times too large.
        bb.worldScale = true;
        particleAxes(bb, none, x, y);
        // X = MV * ((1,0,0) * 1/4) = (MV(0,0), MV(1,0), MV(2,0)) / 4 = (0, 0, 0.5)
        CHECK(near(x[0], 0.f) && near(x[1], 0.f) && near(x[2], 0.5f));
        CHECK(near(y[0], 0.f) && near(y[1], 0.5f) && near(y[2], 0.f));
        bb.worldScale = false; // LOCAL: unit axes in local space
        particleAxes(bb, none, x, y);
        CHECK(near(x[2], 1.f) && near(y[1], 1.f));
        // The eye's x/y axes in local space for the default align vectors (columns of MV).
        CHECK(near(x[0], 0.f) && near(y[0], 0.f));
        // A billboard's rotation turns within the eye plane: a quarter turn, X becomes the eye's Y.
        bb.worldScale = false;
        particleAxes(bb, quarterZ, x, y);
        CHECK(near(x[1], 1.f) && near(x[2], 0.f) && near(y[2], -1.f));
        // OT3-2056: rain falls slanted by the wind: RainShooter::shoot gives each drop the angle
        // (-mAngle, 0, 0), and OSG turns the align vectors about local x by it (v * R(x) * R(y) * R(z)).
        const float tilt = 0.15f; // a thunderstorm: atan(windSpeed / 50)
        const float ax3[3] = { tilt, 0, 0 };
        particleAxes(rain, ax3, x, y);
        CHECK(near(x[0], 0.1f) && near(x[1], 0.f) && near(x[2], 0.f)); // the drop's width stays level
        CHECK(near(y[0], 0.f) && near(y[1], std::sin(tilt)) && near(y[2], -std::cos(tilt)));
        // All three: x first, then y, then z, as osg::Matrix::makeRotate(ax, X, ay, Y, az, Z) for row vectors.
        ParticleFrame unit;
        unit.billboard = false;
        const float quarter = 1.5707963f;
        const float xy[3] = { quarter, quarter, 0 }, xz[3] = { quarter, 0, quarter }, yz[3] = { 0, quarter, quarter };
        particleAxes(unit, xy, x, y); // Y -> Z -> X
        CHECK(near(x[2], -1.f) && near(y[0], 1.f));
        particleAxes(unit, xz, x, y); // X -> X -> Y; Y -> Z -> Z
        CHECK(near(x[1], 1.f) && near(y[2], 1.f));
        particleAxes(unit, yz, x, y); // X -> -Z -> -Z; Y -> Y -> -X
        CHECK(near(x[2], -1.f) && near(y[0], -1.f));
        // ... and it reaches the quads.
        {
            ParticleIn drop;
            drop.halfExtent = 10;
            drop.rotation[0] = tilt;
            std::vector<float> pos, col, uv;
            buildParticleQuads(&drop, 1, rain, pos, col, uv);
            CHECK(near(pos[10], 10 * std::sin(tilt)) && near(pos[11], -10 * std::cos(tilt))); // corner -x+y
        }
        // A degenerate modelview draws nothing rather than dividing by zero.
        ParticleFrame zero;
        for (double& m : zero.mv)
            m = 0;
        particleAxes(zero, none, x, y);
        CHECK(x[0] == 0.f && x[1] == 0.f && x[2] == 0.f && y[1] == 0.f);
    });

    run("sun occlusion queries (WG7): grid cells, per-frame query book, depth range, query depth", [] {
        auto near = [](float a, float b) { return std::fabs(a - b) < 1e-5f; };
        // skyutil.cpp createTexturedQuad: (-0.5,-0.5) (-0.5,0.5) (0.5,0.5) (0.5,-0.5), uv 00 01 11 10.
        const float c[4][3] = { { -0.5f, -0.5f, 0 }, { -0.5f, 0.5f, 0 }, { 0.5f, 0.5f, 0 }, { 0.5f, -0.5f, 0 } };
        const float t[4][2] = { { 0, 0 }, { 0, 1 }, { 1, 1 }, { 1, 0 } };
        std::vector<float> pos, uv;
        occlusionGrid(c, t, 1, pos, uv);
        // n = 1 is the fan as a list: v0 v1 v2, v0 v2 v3.
        CHECK_EQ(pos.size(), 18u);
        const int order[6] = { 0, 1, 2, 0, 2, 3 };
        bool same = true;
        for (int v = 0; v < 6; ++v)
            for (int k = 0; k < 3; ++k)
                same = same && near(pos[v * 3 + k], c[order[v]][k]);
        CHECK(same);
        pos.clear();
        uv.clear();
        occlusionGrid(c, t, kOcclusionGrid, pos, uv);
        CHECK_EQ(pos.size(), std::size_t(kOcclusionGrid) * kOcclusionGrid * 18);
        CHECK_EQ(uv.size(), std::size_t(kOcclusionGrid) * kOcclusionGrid * 12);
        // Every triangle keeps the fan's winding and the cells tile the quad's area exactly.
        double area = 0;
        bool wound = true;
        for (std::size_t tri = 0; tri < pos.size() / 9; ++tri)
        {
            const float* a = &pos[tri * 9];
            const double z = (a[3] - a[0]) * (a[7] - a[1]) - (a[4] - a[1]) * (a[6] - a[0]);
            wound = wound && z < 0; // the fan v0 v1 v2 has negative z here
            area += -z / 2;
        }
        CHECK(wound);
        CHECK(std::fabs(area - 1.0) < 1e-5);
        // Texcoords follow the positions (u = x + 0.5, v = y + 0.5 for this quad).
        bool uvOk = true;
        for (std::size_t v = 0; v < pos.size() / 3; ++v)
            uvOk = uvOk && near(uv[v * 2], pos[v * 3] + 0.5f) && near(uv[v * 2 + 1], pos[v * 3 + 1] + 0.5f);
        CHECK(uvOk);

        // The book: one frame's queries, resolved into a free slot, tallied per (geometry, camera).
        int g1 = 0, g2 = 0, cam = 0;
        const OcclusionKey visible{ &g1, &cam }, total{ &g2, &cam };
        OcclusionBook book(32, 2);
        CHECK_EQ(book.allocate(visible), -1); // no frame open
        book.beginFrame();
        std::vector<std::uint64_t> values;
        for (int i = 0; i < 16; ++i)
        {
            CHECK_EQ(book.allocate(visible), i);
            values.push_back(i < 4 ? 7 : 0); // 4 cells see the sky
        }
        for (int i = 0; i < 16; ++i)
        {
            CHECK_EQ(book.allocate(total), 16 + i);
            values.push_back(i < 10 ? 1 : 0); // 10 cells hold opaque sun texels (binary result)
        }
        CHECK_EQ(book.allocate(total), -1); // capacity 32
        CHECK_EQ(book.used(), 32u);
        const int slot = book.submitted();
        CHECK_EQ(slot, 0);
        CHECK_EQ(book.freeSlots(), 1u);
        // The next frame records into the other slot while the first maps.
        book.beginFrame();
        CHECK_EQ(book.frameSlot(), 1);
        CHECK_EQ(book.allocate(visible), 0);
        const int slot2 = book.submitted();
        CHECK_EQ(slot2, 1);
        book.beginFrame(); // both mapping: no queries this frame, the last results stand
        CHECK_EQ(book.frameSlot(), -1);
        CHECK_EQ(book.allocate(visible), -1);
        CHECK_EQ(book.submitted(), -1);
        const std::vector<OcclusionResult> r = book.mapped(slot, values.data(), values.size(), true);
        CHECK_EQ(r.size(), 2u);
        CHECK(r[0].key == visible && r[0].passed == 4 && r[0].cells == 16);
        CHECK(r[1].key == total && r[1].passed == 10 && r[1].cells == 16);
        CHECK(book.mapped(slot, values.data(), values.size(), true).empty()); // once only
        CHECK(book.mapped(slot2, nullptr, 0, false).empty()); // a failed map frees the slot
        CHECK_EQ(book.freeSlots(), 2u);
        // A frame without queries returns its slot; an abandoned frame drops its queries.
        book.beginFrame();
        CHECK_EQ(book.submitted(), -1);
        CHECK_EQ(book.freeSlots(), 2u);
        book.beginFrame();
        book.allocate(visible);
        book.beginFrame(); // no submit came: abandoned, then a fresh slot
        CHECK_EQ(book.used(), 0u);
        CHECK_EQ(book.freeSlots(), 1u);

        // glDepthRange -> viewport min/max depth.
        float mn = -1, mx = -1;
        CHECK(!viewportDepthRange(0.f, 1.f, false, mn, mx) && mn == 0.f && mx == 1.f);
        CHECK(viewportDepthRange(1.f, 1.f, false, mn, mx) && mn == 1.f && mx == 1.f); // far, standard Z
        CHECK(viewportDepthRange(0.f, 0.f, false, mn, mx) && mn == 0.f && mx == 0.f); // far, engine reverse-Z
        CHECK(viewportDepthRange(0.f, 0.f, true, mn, mx) && mn == 1.f && mx == 1.f); // a reversed pass mirrors
        CHECK(viewportDepthRange(0.25f, 0.5f, true, mn, mx) && mn == 0.5f && mx == 0.75f);
        CHECK(!viewportDepthRange(1.f, 0.f, false, mn, mx) && mn == 0.f && mx == 1.f); // inverted: kept full
        CHECK(viewportDepthRange(-1.f, 2.f, false, mn, mx) == false); // clamped to [0, 1]

        // The query StateSet's depth beats the sky root's OVERRIDE Depth (writes off, range 0..1).
        GlDrawState sky;
        sky.depthTest = true;
        sky.depthWrite = false;
        sky.depthFunc = Gl::GEQUAL;
        QueryDepthState vis;
        vis.hasDepth = true;
        vis.depthFunc = Gl::GEQUAL;
        vis.depthWrite = false;
        vis.zNear = vis.zFar = 0.f; // the far plane under the engine's reverse-Z
        GlDrawState g = sky;
        applyQueryDepth(g, vis);
        CHECK(g.depthTest && !g.depthWrite && g.depthNear == 0.f && g.depthFar == 0.f);
        QueryDepthState all;
        all.depthTestOff = true;
        g = sky;
        applyQueryDepth(g, all);
        CHECK(!g.depthTest && g.depthNear == 0.f && g.depthFar == 1.f);
        g = sky;
        applyQueryDepth(g, QueryDepthState{}); // nothing set: the inherited state stands
        CHECK(g.depthTest && g.depthFunc == Gl::GEQUAL && g.depthFar == 1.f);
        // Pipeline state: the "total" query neither tests nor writes depth.
        const PipelineState ps = derivePipelineState(GlDrawState{}, Topology::TriangleList, true);
        CHECK(!ps.depthWrite && ps.depthCompare == CompareFunc::Always);
    });

    run("water: RTT extents, workgroups, clip mode", [] {
        const Extent e = rttExtent(0, 20000);
        CHECK(e.width == 1 && e.height == 8192);
        CHECK(rttExtent(512, 512).width == 512);
        // ripples.cpp: sRTTSize 1024, local_size 16x16 -> 64 x 64 groups, as glDispatchCompute.
        CHECK_EQ(workgroupCount(1024, 16), 64u);
        CHECK_EQ(workgroupCount(1000, 16), 63u);
        CHECK_EQ(workgroupCount(1, 16), 1u);
        CHECK(chooseClipMode(false, true, true) == ClipMode::None);
        CHECK(chooseClipMode(true, true, true) == ClipMode::ClipDistances);
        CHECK(chooseClipMode(true, false, true) == ClipMode::Discard);
        CHECK(chooseClipMode(true, true, false) == ClipMode::Discard);
        CHECK_EQ(std::string(clipModeName(ClipMode::ClipDistances)), std::string("clip-distances"));
    });

    run("ripples compute modules: .reflect sidecars parse and match the WGSL and the GLSL uniforms", [] {
        std::string here = __FILE__;
        here = here.substr(0, here.find_last_of('/'));
        auto read = [&](const std::string& rel) {
            std::ifstream f(here + "/../wgsl/templates/" + rel);
            std::stringstream ss;
            ss << f.rdbuf();
            return ss.str();
        };
        for (const char* name : { "core/ripples_blobber.comp", "core/ripples_simulate.comp" })
        {
            const std::string wgsl = read(std::string(name) + ".wgsl");
            const std::string text = read(std::string(name) + ".wgsl.reflect");
            CHECK(!wgsl.empty() && !text.empty());
            Reflection r;
            std::string err;
            CHECK(parseReflection(text, r, err));
            CHECK_EQ(r.stage, std::string("compute"));
            CHECK(r.workgroup[0] == 16 && r.workgroup[1] == 16 && r.workgroup[2] == 1);
            CHECK(wgsl.find("@workgroup_size(16, 16, 1)") != std::string::npos);
            // Storage units follow the GLSL bindings: unit 0 imageOut (write), unit 1 imageIn (read).
            CHECK_EQ(r.storageTextures.size(), 2u);
            for (const ReflectedStorageTexture& st : r.storageTextures)
            {
                CHECK(st.format == TexFormat::RGBA16Float);
                CHECK((st.unit == 0 && st.access == StorageAccess::Write && st.name == "imageOut")
                    || (st.unit == 1 && st.access == StorageAccess::Read && st.name == "imageIn"));
                CHECK(wgsl.find("@binding(" + std::to_string(st.binding) + ") var " + st.name) != std::string::npos);
            }
        }
        // The blobber's block is laid out exactly as layoutBlock computes it for the GLSL
        // uniforms (positions[100] vec4, positionCount, osg_SimulationTime, offset).
        Reflection r;
        std::string err;
        CHECK(parseReflection(read("core/ripples_blobber.comp.wgsl.reflect"), r, err));
        std::uint32_t size = 0;
        const std::vector<std::uint32_t> off = layoutBlock(
            { { UType::Vec4, 100 }, { UType::Int, 0 }, { UType::Float, 0 }, { UType::Vec2, 0 } }, size);
        CHECK_EQ(r.blocks.size(), 1u);
        CHECK(r.blocks.size() == 1 && r.blocks[0].size == size); // a sidecar that was not read leaves none
        CHECK_EQ(r.uniforms.size(), 4u);
        for (std::size_t i = 0; i < r.uniforms.size() && i < off.size(); ++i)
            CHECK_EQ(r.uniforms[i].offset, off[i]);
    });

    run("GUI modules (WG11): .reflect sidecars parse and match the hand WGSL and the MyGUI layout", [] {
        std::string here = __FILE__;
        here = here.substr(0, here.find_last_of('/'));
        auto read = [&](const std::string& rel) {
            std::ifstream f(here + "/../wgsl/templates/" + rel);
            std::stringstream ss;
            ss << f.rdbuf();
            return ss.str();
        };
        // The scene finds them as the fallback of compatibility/gui.{vert,frag} (shadermanager.cpp
        // names the shaders "<n> compatibility/gui.vert").
        CHECK_EQ(wgslModuleCandidates(templateNameFromShaderName("3 compatibility/gui.vert"), "", false).back(),
            std::string("templates/compatibility/gui.vert.wgsl"));
        const std::string vs = read("compatibility/gui.vert.wgsl");
        const std::string fs = read("compatibility/gui.frag.wgsl");
        Reflection v, f;
        std::string err;
        CHECK(!vs.empty() && !fs.empty());
        CHECK(parseReflection(read("compatibility/gui.vert.wgsl.reflect"), v, err));
        CHECK(parseReflection(read("compatibility/gui.frag.wgsl.reflect"), f, err));
        CHECK_EQ(v.stage, std::string("vertex"));
        CHECK_EQ(f.stage, std::string("fragment"));
        CHECK(vs.find("@vertex\nfn " + v.entry + "(") != std::string::npos);
        CHECK(fs.find("@fragment\nfn " + f.entry + "(") != std::string::npos);
        // Position, colour, texcoord0: the three streams recordGuiBatch feeds, each at the
        // location the WGSL declares.
        CHECK_EQ(v.inputs.size(), 3u);
        const VertexSlot slots[3] = { VertexSlot::Position, VertexSlot::Color, VertexSlot::TexCoord };
        for (std::size_t i = 0; i < v.inputs.size() && i < 3; ++i)
        {
            CHECK(v.inputs[i].slot == slots[i]);
            CHECK(vs.find("@location(" + std::to_string(v.inputs[i].location) + ") " + v.inputs[i].name + ":")
                != std::string::npos);
        }
        CHECK(v.inputs.size() == 3 && v.inputs[2].index == 0);
        // No uniform block: the GUI needs no matrices (gui.vert uses gl_Vertex as clip space).
        CHECK(v.blocks.empty() && f.blocks.empty());
        // diffuseMap on unit 0 (myguirendermanager.cpp: diffuseMap = 0), with a filtering sampler.
        CHECK(f.textures.size() == 1 && f.textures[0].unit == 0 && f.textures[0].name == "diffuseMap");
        CHECK(f.samplers.size() == 1 && f.samplers[0].unit == 0 && !f.samplers[0].comparison);
        for (const auto& t : f.textures)
            CHECK(fs.find("@group(" + std::to_string(t.group) + ") @binding(" + std::to_string(t.binding) + ") var "
                      + t.name + ": texture_2d<f32>")
                != std::string::npos);
        for (const auto& s : f.samplers)
            CHECK(fs.find("@group(" + std::to_string(s.group) + ") @binding(" + std::to_string(s.binding) + ") var "
                      + s.name + ": sampler")
                != std::string::npos);
    });

    run("ring allocator (OT3-967): aligned slices; a full chunk chains another mid-frame, nothing is refused", [] {
        RingAllocator r(1024, 256, 1u << 20, 4u << 20);
        CHECK_EQ(r.chunkCount(), 1u);
        CHECK(!r.beginFrame()); // the first frame keeps the initial chunk
        CHECK(r.alloc(100) == std::optional<RingSlice>(RingSlice{ 0, 0 }));
        CHECK(r.alloc(100) == std::optional<RingSlice>(RingSlice{ 0, 256 }));
        CHECK(r.alloc(512) == std::optional<RingSlice>(RingSlice{ 0, 512 }));
        // The old ring failed here (the draw was skipped until the next frame grew it).
        const auto chained = r.alloc(1);
        CHECK(chained.has_value() && chained->chunk == 1 && chained->offset == 0);
        CHECK_EQ(r.chunkCount(), 2u);
        CHECK(r.chunkCapacity(1) >= 1024); // geometric: at least everything so far
        CHECK_EQ(r.overflows(), 0u);
        CHECK_EQ(r.chained(), 1u);
        // Later slices continue in the chained chunk, 256-aligned there too.
        CHECK(r.alloc(10) == std::optional<RingSlice>(RingSlice{ 1, 256 }));
        CHECK_EQ(r.chunkUsed(0), 1024u);
        CHECK_EQ(r.chunkUsed(1), 266u);
        CHECK_EQ(r.used(), 1290u);
        // A slice bigger than any chunk so far gets a chunk of its own size (a power of two).
        const auto big = r.alloc(5000);
        CHECK(big.has_value() && big->chunk == 2 && big->offset == 0 && r.chunkCapacity(2) >= 5000);
        for (std::size_t i = 0; i < r.chunkCount(); ++i)
            CHECK(r.chunkCapacity(i) % 256 == 0);
    });

    run("ring allocator (OT3-967): a frame that chained is consolidated into one chunk; steady frames allocate nothing", [] {
        RingAllocator r(1024, 256, 1u << 20, 4u << 20);
        // The 17eabffd s988 frame 28 shape: 1257 draws of ~1 KiB uniforms against a 1 MiB ring
        // drew 421 and skipped 836. Scaled: 40 slices of 100 bytes against 1 KiB.
        auto frame = [&](int slices) {
            const bool replaced = r.beginFrame();
            int refused = 0;
            for (int i = 0; i < slices; ++i)
                if (!r.alloc(100))
                    ++refused;
            CHECK_EQ(refused, 0);
            return replaced;
        };
        CHECK(!frame(40));
        CHECK(r.chunkCount() > 1);
        const std::uint64_t chainedAfterFirst = r.chained();
        // Next frame start: one chunk, a power of two >= 1.5x the demand (39*256 + 100 = 10084).
        CHECK(frame(40));
        CHECK_EQ(r.chunkCount(), 1u);
        CHECK_EQ(r.chunkCapacity(0), 16384u);
        CHECK_EQ(r.consolidations(), 1u);
        // Steady state (WG6: no per-frame buffer creation once warm): 1000 frames of the same
        // demand neither chain nor replace anything.
        int replaced = 0;
        for (int f = 0; f < 1000; ++f)
            replaced += frame(40) ? 1 : 0;
        CHECK_EQ(replaced, 0);
        CHECK_EQ(r.chained(), chainedAfterFirst);
        CHECK_EQ(r.consolidations(), 1u);
        CHECK_EQ(r.chunkCount(), 1u);
        // A smaller frame never shrinks it (no churn when the view changes back and forth).
        CHECK(!frame(3));
        CHECK_EQ(r.chunkCapacity(0), 16384u);
    });

    run("ring allocator (OT3-967): growth is capped; past the cap only the overflowing slice is refused", [] {
        // One chunk at most 4 KiB, the chain at most 10 KiB.
        RingAllocator r(1024, 256, 4096, 10240);
        r.beginFrame();
        int ok = 0;
        for (int i = 0; i < 100; ++i)
            ok += r.alloc(256) ? 1 : 0;
        CHECK(r.capacity() <= 10240);
        CHECK_EQ(static_cast<std::uint64_t>(ok) * 256, r.used());
        CHECK_EQ(ok, 40); // chunks of 1, 1, 2, 4 KiB (the chunk cap), then the 2 KiB left under the total
        CHECK_EQ(r.overflows(), static_cast<std::uint64_t>(100 - ok));
        for (std::size_t i = 0; i < r.chunkCount(); ++i)
            CHECK(r.chunkCapacity(i) <= 4096);
        // A demand above one chunk's cap keeps the chain that holds it (no consolidation that
        // could not hold it), so the next frame of the same demand fits without growing.
        const std::size_t chunks = r.chunkCount();
        CHECK(!r.beginFrame());
        CHECK_EQ(r.chunkCount(), chunks);
        int ok2 = 0;
        for (int i = 0; i < ok; ++i)
            ok2 += r.alloc(256) ? 1 : 0;
        CHECK_EQ(ok2, ok);
        CHECK_EQ(r.chunkCount(), chunks);
        // A slice bigger than one chunk's cap is refused, never chained.
        const std::uint64_t before = r.overflows();
        CHECK(!r.alloc(4097).has_value());
        CHECK_EQ(r.overflows(), before + 1);
        // A demand that fits one chunk consolidates to at most the chunk cap.
        RingAllocator c(1024, 256, 4096, 1u << 20);
        c.beginFrame();
        for (int i = 0; i < 12; ++i)
            CHECK(c.alloc(256).has_value()); // 3 KiB: chains past the 1 KiB chunk
        CHECK(c.chunkCount() > 1);
        CHECK(c.beginFrame());
        CHECK_EQ(c.chunkCount(), 1u);
        CHECK_EQ(c.chunkCapacity(0), 4096u); // pow2(1.5 * 3072) = 8192, capped
    });

    run("terrain composite maps: full mip chain only for a mipmapped self-filled target, one clearing pass per map", [] {
        // createCompositeMapRTT: 512x512 RGBA8, sampler "texture mipmap = linear" (mipmapped).
        CHECK_EQ(renderTargetMipLevels(true, true, 512, 512), 10u);
        CHECK_EQ(renderTargetMipLevels(true, false, 512, 512), 1u); // LINEAR/NEAREST min filter: no chain
        CHECK_EQ(renderTargetMipLevels(false, true, 512, 512), 1u); // camera RTTs (water, shadows): one level
        CHECK_EQ(renderTargetMipLevels(true, true, 0, 512), 1u);
        // A fresh map: clears (WebGL zero-initialises the mutable RTT), draws every pass, mips.
        CompositePassPlan p = planCompositePass(0, 4, true);
        CHECK(p.record && p.clear && p.complete && p.generateMips);
        // Resumed (the budget loop re-queued it): loads what earlier passes drew.
        p = planCompositePass(2, 4, true);
        CHECK(p.record && !p.clear && p.complete && p.generateMips);
        p = planCompositePass(0, 3, false);
        CHECK(p.record && p.clear && !p.generateMips);
        // Already finished (or its texture is gone: compile() marks it all compiled).
        p = planCompositePass(4, 4, true);
        CHECK(!p.record && !p.clear && !p.generateMips);
        // terrain_composite.vert: gl_Position = gl_ModelViewMatrix * gl_Vertex. The quad corner at
        // texcoord v = 0 sits at clip y = -1: GL row 0 (the bottom), which a GL sampler reads at
        // v = 0. In a WebGPU texture pass the flipped model-view puts it at clip y = +1, row 0 of
        // the texture, which WebGPU samples at v = 0 too: the map keeps GL's row order.
        double mv[16] = { 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1 };
        flipClipYColumn(mv);
        const double v[4] = { -1.0, -1.0, 0.0, 1.0 };
        double clip[4] = { 0, 0, 0, 0 };
        for (int c = 0; c < 4; ++c)
            for (int r = 0; r < 4; ++r)
                clip[c] += v[r] * mv[r * 4 + c];
        CHECK(clip[0] == -1.0 && clip[1] == 1.0 && clip[2] == 0.0 && clip[3] == 1.0);
        // A translation in the matrix (row 3) flips with it.
        double t[16] = { 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.25, 0.5, 0, 1 };
        flipClipYColumn(t);
        CHECK(t[13] == -0.5 && t[12] == 0.25 && t[5] == -1.0);
    });

    run("OT3-248: a depth-stencil texture is sampled through a view in its depth aspect's format", [] {
        // s988 at 17eabffd: "The view format (Depth24PlusStencil8) is not compatible with
        // TextureAspect::DepthOnly" on an engine depth-stencil RTT: the view, its bind groups and
        // 42-59 frames' command buffers were invalid.
        CHECK(sampledViewFormat(TexFormat::Depth24PlusStencil8) == TexFormat::Depth24Plus);
        CHECK(sampledViewFormat(TexFormat::Depth32FloatStencil8) == TexFormat::Depth32Float);
        for (TexFormat f : { TexFormat::Depth16Unorm, TexFormat::Depth24Plus, TexFormat::Depth32Float, TexFormat::RGBA8Unorm,
                 TexFormat::BGRA8Unorm, TexFormat::RGBA16Float, TexFormat::BC3RGBAUnorm, TexFormat::R8Unorm })
            CHECK(sampledViewFormat(f) == f);
        // The view of a depth-stencil texture is a depth format without stencil; of anything else
        // it keeps the texture's format.
        for (TexFormat f : { TexFormat::Depth24PlusStencil8, TexFormat::Depth32FloatStencil8 })
        {
            CHECK(isDepth(sampledViewFormat(f)));
            CHECK(!hasStencil(sampledViewFormat(f)));
        }
    });

    run("OT3-248: instanced draws (groundcover): per-instance streams, stride-0 per-draw and constant inputs", [] {
        // groundcover.cpp: aOffset/aRotation (generic 6/7) carry one element per instance under
        // an osg::VertexAttribDivisor(6/7, 1); the primitive sets draw mInstances.size() instances.
        CHECK(streamRate(false, 0) == StreamRate::PerVertex);
        CHECK(streamRate(true, 0) == StreamRate::PerDraw);
        CHECK(streamRate(false, 1) == StreamRate::PerInstance);
        CHECK(streamRate(true, 1) == StreamRate::PerDraw);
        CHECK(streamRate(false, 2) == StreamRate::Unsupported);
        // A one-element per-draw or constant buffer read per instance: stride 0 when instanced, or
        // instance 1 reads past its end (WebGPU rejects the draw and the frame's command buffer).
        CHECK_EQ(vertexBufferStride(PerDrawBuffer, 12, true), 0u);
        CHECK_EQ(vertexBufferStride(ConstantBuffer, 16, true), 0u);
        CHECK_EQ(vertexBufferStride(PerDrawBuffer, 12, false), 12u);
        CHECK_EQ(vertexBufferStride(ConstantBuffer, 16, false), 16u);
        CHECK_EQ(vertexBufferStride(PerVertexBuffer, 32, true), 32u);
        CHECK_EQ(vertexBufferStride(PerInstanceBuffer, 28, true), 28u);
        CHECK(PerInstanceBuffer < VertexBufferCount && VertexBufferCount <= 8); // WebGPU's default maxVertexBuffers
        // Instance counts: getNumInstances 0 means one; clamped to the per-instance elements.
        CHECK_EQ(drawInstanceCount(0, false, 0), 1u);
        CHECK_EQ(drawInstanceCount(1, false, 0), 1u);
        CHECK_EQ(drawInstanceCount(250, false, 0), 250u);
        CHECK_EQ(drawInstanceCount(250, true, 250), 250u);
        CHECK_EQ(drawInstanceCount(250, true, 100), 100u);
        CHECK_EQ(drawInstanceCount(0, true, 0), 0u); // nothing to draw: skipped, not an invalid draw
        // Per-instance elements interleave like per-vertex ones (vec4 aOffset + vec3 aRotation).
        std::uint32_t stride = 0;
        const std::vector<std::uint32_t> off = interleave({ 16, 12 }, stride);
        CHECK(off.size() == 2 && off[0] == 0 && off[1] == 16 && stride == 28);
        // The pipeline key tells an instanced layout from a per-vertex one.
        PipelineKey a, b;
        VertexAttributeDesc v;
        v.location = 6;
        v.format = VertexFormat::Float32x4;
        v.buffer = PerVertexBuffer;
        v.stride = 28;
        a.attributes = { v };
        v.buffer = PerInstanceBuffer;
        b.attributes = { v };
        CHECK(!(a == b));
        CHECK(a.hash() != b.hash());
    });


    run("OT3-982: a render-to-texture stage clears with what OSG's CullVisitor gives it (inherited colour/mask)", [] {
        const std::uint32_t all = 0x4000 | 0x100 | 0x400; // GL_COLOR | GL_DEPTH | GL_STENCIL _BUFFER_BIT
        CameraClearSetting view; // the scene camera: RenderingManager::configureFog sets the fog colour
        view.rgba[0] = 0.8f;
        view.rgba[1] = 0.89f;
        view.rgba[2] = 1.f;
        view.rgba[3] = 1.f;
        view.mask = all;
        view.inheritColor = view.inheritMask = true; // ignored at the bottom: SceneView uses its own
        // The sky RTT (and the water RTTs): RTTNode sets the clear mask only, so CLEAR_COLOR stays
        // inherited and its own colour is osg::Camera's never-set default (0,0,0,1).
        CameraClearSetting sky;
        sky.inheritColor = true;
        sky.inheritMask = false;
        sky.mask = all;
        StageClear c = resolveStageClear({ view, sky });
        CHECK(c.rgba[0] == 0.8f && c.rgba[1] == 0.89f && c.rgba[2] == 1.f && c.rgba[3] == 1.f); // the old code: 0,0,0,1
        CHECK_EQ(c.mask, all);
        // The local map sets both (black, everything): its own values.
        CameraClearSetting map;
        map.mask = all;
        c = resolveStageClear({ view, map });
        CHECK(c.rgba[0] == 0.f && c.rgba[1] == 0.f && c.rgba[2] == 0.f && c.rgba[3] == 1.f);
        // Culled inside the water reflection's stage: the reflection inherits the view's colour, the
        // sky RTT inherits the reflection's, so the fog colour again.
        CameraClearSetting refl = sky;
        c = resolveStageClear({ view, refl, sky });
        CHECK(c.rgba[0] == 0.8f && c.rgba[2] == 1.f);
        // A camera inheriting the mask too (no setClearMask) clears what the stage below clears.
        CameraClearSetting both;
        both.inheritColor = both.inheritMask = true;
        both.mask = 0;
        c = resolveStageClear({ view, both });
        CHECK_EQ(c.mask, all);
        // A lone camera (no stack below): its own values even when inheriting.
        c = resolveStageClear({ sky });
        CHECK(c.rgba[0] == 0.f && c.rgba[3] == 1.f);
        CHECK(resolveStageClear({}).mask == 0u);
    });

    run("OT3-982: a reflected name without a value is unused, a GL default or a real miss, tallied per name", [] {
        CHECK(classifyMiss(GlBinding::Inactive) == MissKind::Unused);
        CHECK(classifyMiss(GlBinding::NeverSet) == MissKind::GlDefault);
        CHECK(classifyMiss(GlBinding::Set) == MissKind::Missing);
        CHECK(classifyMiss(GlBinding::Unknown) == MissKind::Missing); // nobody could tell: counted
        MissTally t;
        CHECK_EQ(t.line(5), std::string());
        for (int i = 0; i < 3; ++i)
            t.add(false, MissKind::GlDefault, "alphaRef");
        t.add(false, MissKind::GlDefault, "clusterFar");
        t.add(false, MissKind::Unused, "gridSize");
        t.add(true, MissKind::Unused, "reflectionMap");
        t.add(true, MissKind::Unused, "reflectionMap");
        t.add(true, MissKind::Unused, "lastShader");
        t.add(true, MissKind::Missing, "sky");
        CHECK_EQ(t.count(false, MissKind::GlDefault), 4u);
        CHECK_EQ(t.count(false, MissKind::Missing), 0u);
        CHECK_EQ(t.count(true, MissKind::Unused), 3u);
        CHECK_EQ(t.count(true, MissKind::Missing), 1u);
        CHECK_EQ(t.line(5),
            std::string("uniforms glDefault alphaRef 3, clusterFar 1; unused gridSize 1 | textures missing sky 1; unused reflectionMap 2, lastShader 1"));
        CHECK_EQ(t.line(1),
            std::string("uniforms glDefault alphaRef 3, +1 more; unused gridSize 1 | textures missing sky 1; unused reflectionMap 2, +1 more"));
        t.clear();
        CHECK_EQ(t.count(true, MissKind::Missing), 0u);
        CHECK_EQ(t.line(5), std::string());
        // The draw path counts by name id (no strings); names only when a line is printed.
        const std::vector<std::string> names{ "alphaRef", "clusterFar", "gridSize", "reflectionMap", "lastShader", "sky" };
        MissCounts mc;
        for (int i = 0; i < 3; ++i)
            mc.add(false, MissKind::GlDefault, 0);
        mc.add(false, MissKind::GlDefault, 1);
        mc.add(false, MissKind::Unused, 2);
        mc.add(true, MissKind::Unused, 3);
        mc.add(true, MissKind::Unused, 3);
        mc.add(true, MissKind::Unused, 4);
        mc.add(true, MissKind::Missing, 5);
        CHECK_EQ(mc.touched(), 6u);
        const auto nameOf = [&](std::uint32_t id) -> const std::string& { return names[id]; };
        CHECK_EQ(mc.tally(nameOf).line(5),
            std::string("uniforms glDefault alphaRef 3, clusterFar 1; unused gridSize 1 | textures missing sky 1; unused reflectionMap 2, lastShader 1"));
        mc.add(true, MissKind::Missing, 1000); // an id past the table grows it
        CHECK_EQ(mc.touched(), 7u);
        mc.clear();
        CHECK_EQ(mc.touched(), 0u);
        CHECK_EQ(mc.tally(nameOf).line(5), std::string());
        mc.add(false, MissKind::Missing, 2);
        CHECK_EQ(mc.tally(nameOf).line(5), std::string("uniforms missing gridSize 1"));
        // OT3-1029 (round 9): n misses at once are n single ones (a block's unused names, added per name
        // once per frame for the draws that counted them); 0 touches nothing.
        MissCounts one, many;
        for (int i = 0; i < 17; ++i)
            one.add(false, MissKind::Unused, 1);
        one.add(true, MissKind::Unused, 3);
        many.add(false, MissKind::Unused, 4, 0);
        CHECK_EQ(many.touched(), 0u);
        many.add(true, MissKind::Unused, 3, 1);
        many.add(false, MissKind::Unused, 1, 9);
        many.add(false, MissKind::Unused, 1, 8);
        CHECK_EQ(many.touched(), 2u);
        CHECK_EQ(many.tally(nameOf).line(5), one.tally(nameOf).line(5));
        // A texture miss is classified once per key; later misses read the cached kind.
        MissKindCache kc;
        int calls = 0;
        bool first = false;
        CHECK(kc.get(42, first, [&] { ++calls; return MissKind::Unused; }) == MissKind::Unused);
        CHECK(first);
        CHECK(kc.get(42, first, [&] { ++calls; return MissKind::Missing; }) == MissKind::Unused);
        CHECK(!first);
        CHECK(kc.get(43, first, [&] { ++calls; return MissKind::GlDefault; }) == MissKind::GlDefault);
        CHECK(first);
        CHECK_EQ(calls, 2);
        CHECK_EQ(kc.size(), 2u);
    });

    run("OT3-1841: a set of missing names is logged once, not every second", [] {
        // A scene that keeps missing the same thing printed two lines every second for
        // the whole session (live: about half of every log line the clients sent).
        MissCounts a, b;
        a.add(true, MissKind::Missing, 7); a.add(false, MissKind::Missing, 3, 9); a.add(false, MissKind::Unused, 5);
        b.add(false, MissKind::Missing, 3); b.add(true, MissKind::Missing, 7, 40); b.add(true, MissKind::GlDefault, 5);
        CHECK(a.missingSet() == b.missingSet()); // the names, not the counts, the order or what GL lacks too
        b.add(true, MissKind::Missing, 3);
        CHECK(a.missingSet() != b.missingSet());
        CHECK(MissCounts().missingSet() == 0);

        CountersLogGate g;
        int lines = 0;
        for (std::uint64_t f = 1; f <= 600; f += 60) // ten one-second looks at the same faults
            lines += g.due(f, false, a.missingSet(), false) ? 1 : 0;
        CHECK(lines == 1);
        CHECK(g.due(601, false, a.missingSet(), false)); // and every 600 frames, steady
        CHECK(g.due(661, false, b.missingSet(), false)); // a new set of faults at once
        CHECK(!g.due(721, false, a.missingSet(), false)); // the player turning back and forth: both known
        CHECK(!g.due(781, false, b.missingSet(), false));
        CHECK(g.due(841, true, 0, false)); // the first look with skipped draws
        CHECK(!g.due(901, true, 0, false));
        CHECK(!g.due(961, false, 0, false)); // nothing missing: only the 600-frame line
        CHECK(g.due(1021, false, a.missingSet(), true)); // a test build keeps one a second
        CHECK(g.due(1081, false, a.missingSet(), true));
        CHECK(!g.due(1141, false, 0, true));
    });

    run("OT3-963: the distortion bin records into its own target, and the camera's pass reopens with loads", [] {
        // Vanilla: the bin exists only through postprocessor.cpp's dummy node (no leaves): nothing
        // splits, nothing is logged, and nothing is drawn into the scene pass.
        DistortionPassPlan p = planDistortionPass(false, true, false);
        CHECK(!p.split && !p.logNoTarget);
        // Mod geometry with the "distortion" extra data: its own pass on Tex_Distortion.
        p = planDistortionPass(true, true, false);
        CHECK(p.split && !p.logNoTarget);
        // Draws but no render-target texture: not recorded (and never into the scene), logged.
        p = planDistortionPass(true, false, false);
        CHECK(!p.split && p.logNoTarget);
        // Never nested inside another inner pass.
        p = planDistortionPass(true, true, true);
        CHECK(!p.split && !p.logNoTarget);

        // The camera continues where it was: on the post targets when it rendered there (the
        // scene camera under PostProcessor, every frame on the web), on its own target otherwise,
        // and nothing reopens when no pass was open.
        InnerPassResume r = planInnerResume(true, true);
        CHECK(r.reopen && r.postScene);
        r = planInnerResume(true, false);
        CHECK(r.reopen && !r.postScene);
        r = planInnerResume(false, true);
        CHECK(!r.reopen && !r.postScene);

        // The post chain binds the recorded target only for the frame and texture it was drawn into
        // (PostProcessor double-buffers Tex_Distortion by frame % 2).
        int texA = 0, texB = 0;
        InnerTargetMark m;
        CHECK(!m.holds(&texA, 0)); // nothing recorded yet: frame 0 must not match the default
        m.mark(&texA, 10);
        CHECK(m.holds(&texA, 10));
        CHECK(!m.holds(&texB, 10)); // the other frame's texture
        CHECK(!m.holds(&texA, 11)); // an older frame's draw
        CHECK(!m.holds(nullptr, 10));
        m.mark(nullptr, 12);
        CHECK(!m.holds(nullptr, 12) && !m.holds(&texA, 12));
    });

    run("OT3-984: the opaque depth is copied only when wanted, only from the scene pass, and bound by mark", [] {
        // Nothing samples opaqueDepthTex (no soft particle, no distortion draw): no split, no log.
        OpaqueDepthPlan p = planOpaqueDepthCopy(false, true, false);
        CHECK(!p.copy && !p.logNoScene);
        p = planOpaqueDepthCopy(false, false, false);
        CHECK(!p.copy && !p.logNoScene);
        // Wanted, the scene camera's pass on the post targets open: copy (end, write, reopen).
        p = planOpaqueDepthCopy(true, true, false);
        CHECK(p.copy && !p.logNoScene);
        // Wanted but another pass is open (an RTT camera's): not written, logged.
        p = planOpaqueDepthCopy(true, false, false);
        CHECK(!p.copy && p.logNoScene);
        // Never from inside an inner pass (OT3-963's distortion target has no depth).
        p = planOpaqueDepthCopy(true, true, true);
        CHECK(!p.copy && !p.logNoScene);

        // A draw that binds this frame's Tex_OpaqueDepth binds the copy; the other frame's texture,
        // an older frame, or no copy at all keep the osg texture (null).
        int opaque0 = 0, opaque1 = 0, written = 0, other = 0;
        InnerTargetMark m;
        CHECK(opaqueDepthFor(m, &opaque0, 7, &written) == nullptr); // nothing copied yet
        m.mark(&opaque1, 7);
        CHECK(opaqueDepthFor(m, &opaque1, 7, &written) == &written);
        CHECK(opaqueDepthFor(m, &opaque0, 7, &written) == nullptr);
        CHECK(opaqueDepthFor(m, &other, 7, &written) == nullptr);
        CHECK(opaqueDepthFor(m, &opaque1, 8, &written) == nullptr);
        CHECK(opaqueDepthFor(m, &opaque1, 7, nullptr) == nullptr);
        CHECK(opaqueDepthFor(m, nullptr, 7, &written) == nullptr);

        // Which leaves sample it: a stateset on the StateGraph path carries the uniform. Each node
        // is asked once per scan, however many leaves share it.
        struct Node
        {
            const Node* parent;
            bool flag;
        };
        const Node root{ nullptr, false };
        const Node particles{ &root, true }; // the soft particle node's stateset
        const Node smoke{ &particles, false }, steam{ &particles, false };
        const Node glass{ &root, false };
        const Node pane{ &glass, false };
        int asked = 0;
        auto parent = [](const Node* n) { return n->parent; };
        auto has = [&asked](const Node* n) {
            ++asked;
            return n->flag;
        };
        AncestorFlagScan<Node> scan;
        CHECK(!scan.test(&pane, parent, has)); // pane, glass, root
        CHECK_EQ(asked, 3);
        CHECK(scan.test(&smoke, parent, has)); // smoke, particles: stops at the flag
        CHECK_EQ(asked, 5);
        CHECK(scan.test(&steam, parent, has)); // steam, then particles is known
        CHECK_EQ(asked, 6);
        CHECK(scan.test(&smoke, parent, has) && !scan.test(&pane, parent, has)); // all known
        CHECK_EQ(asked, 6);
        CHECK(!scan.test(&glass, parent, has) && !scan.test(&root, parent, has));
        CHECK_EQ(asked, 6);
        CHECK_EQ(scan.asked(), 6u);
        scan.clear(); // a new frame asks again (statesets change)
        CHECK(scan.test(&particles, parent, has));
        CHECK_EQ(asked, 7);
        CHECK_EQ(scan.asked(), 1u);
    });

    run("OT3-984: a texture is bound only under a sample type WebGPU accepts for its format", [] {
        // s992 on 79e64d78: a depth render target ("omw-rtt", GL_DEPTH24_STENCIL8 ->
        // Depth24PlusStencil8) under a filterable float sampler2D invalidated the bind group and
        // the frame's command buffer: "None of the supported sample types (UnfilterableFloat|Depth)
        // of [Texture "omw-rtt"] match the expected sample types (Float)".
        for (TexFormat d : { TexFormat::Depth16Unorm, TexFormat::Depth24Plus, TexFormat::Depth24PlusStencil8,
                 TexFormat::Depth32Float, TexFormat::Depth32FloatStencil8 })
        {
            CHECK(!sampleTypeAccepts(TextureSample::Float, d));
            CHECK(sampleTypeAccepts(TextureSample::UnfilterableFloat, d)); // opaqueDepthTex, refractionDepthMap
            CHECK(sampleTypeAccepts(TextureSample::Depth, d)); // sampler2DShadow
            CHECK(!sampleTypeAccepts(TextureSample::Uint, d) && !sampleTypeAccepts(TextureSample::Sint, d));
        }
        for (TexFormat c : { TexFormat::R8Unorm, TexFormat::RGBA8Unorm, TexFormat::RGBA8UnormSrgb, TexFormat::BGRA8Unorm,
                 TexFormat::RGBA16Float, TexFormat::R32Float, TexFormat::RGBA32Float, TexFormat::RG11B10Ufloat,
                 TexFormat::BC1RGBAUnorm, TexFormat::BC3RGBAUnormSrgb })
        {
            CHECK(sampleTypeAccepts(TextureSample::Float, c));
            CHECK(sampleTypeAccepts(TextureSample::UnfilterableFloat, c));
            CHECK(!sampleTypeAccepts(TextureSample::Depth, c)); // a colour target under sampler2DShadow
            CHECK(!sampleTypeAccepts(TextureSample::Uint, c) && !sampleTypeAccepts(TextureSample::Sint, c));
        }
        // Nothing made yet: not judged (the default-texture path decides).
        CHECK(sampleTypeAccepts(TextureSample::Float, TexFormat::Undefined));
        CHECK(sampleTypeAccepts(TextureSample::Depth, TexFormat::Undefined));
        // The words the log line uses are the reflect sidecar's.
        CHECK(std::string(sampleTypeName(TextureSample::Float)) == "float");
        CHECK(std::string(sampleTypeName(TextureSample::UnfilterableFloat)) == "unfilterable");
        CHECK(std::string(sampleTypeName(TextureSample::Depth)) == "depth");
        CHECK(std::string(sampleTypeName(TextureSample::Uint)) == "uint");
        CHECK(std::string(sampleTypeName(TextureSample::Sint)) == "sint");
    });

    run("OT3-1012: a depth texture WebGL2 reads as incomplete (filter not NEAREST, no compare mode) binds as (0,0,0,1)", [] {
        const SamplerDesc lin = samplerFor(Gl::LINEAR, Gl::LINEAR, Gl::CLAMP_TO_EDGE, Gl::CLAMP_TO_EDGE, Gl::CLAMP_TO_EDGE, 1.f);
        const SamplerDesc near = samplerFor(Gl::NEAREST, Gl::NEAREST, Gl::CLAMP_TO_EDGE, Gl::CLAMP_TO_EDGE, Gl::CLAMP_TO_EDGE, 1.f);
        // water.cpp's refraction depth: RTTNode's GL_DEPTH24_STENCIL8 attachment, LINEAR/LINEAR,
        // no compare mode, read by water.frag's refractionDepthMap (unfilterable). On WebGL2 it
        // reads 0, the far plane under reverse-Z (s989 seyda-neen grazing: no shore on WebGL2,
        // a shore and a fringe of clipped texels on WebGPU before this).
        const TexFormat refractionDepth = renderTargetFormat(Gl::DEPTH24_STENCIL8);
        CHECK(isDepth(refractionDepth));
        CHECK(glReadsIncompleteDepth(TextureSample::UnfilterableFloat, refractionDepth, 0, lin));
        // Precipitation occlusion's orthoDepthMap: DEPTH_COMPONENT24, LINEAR -- the same on WebGL2.
        CHECK(glReadsIncompleteDepth(TextureSample::UnfilterableFloat, renderTargetFormat(Gl::DEPTH_COMPONENT24), 0, lin));
        // The post depth targets (OT3-962: NEAREST on the web) are complete: the real depth.
        for (TexFormat d : { TexFormat::Depth24Plus, TexFormat::Depth24PlusStencil8, TexFormat::Depth32Float,
                 TexFormat::Depth32FloatStencil8 })
        {
            CHECK(!glReadsIncompleteDepth(TextureSample::UnfilterableFloat, d, 0, near));
            CHECK(glReadsIncompleteDepth(TextureSample::UnfilterableFloat, d, 0, lin));
        }
        // GLES 3.0 3.8.13: min NEAREST or NEAREST_MIPMAP_NEAREST, and mag NEAREST.
        const TexFormat d32 = TexFormat::Depth32Float;
        auto with = [](std::uint32_t mn, std::uint32_t mg) {
            return samplerFor(mn, mg, Gl::CLAMP_TO_EDGE, Gl::CLAMP_TO_EDGE, Gl::CLAMP_TO_EDGE, 1.f);
        };
        CHECK(!glReadsIncompleteDepth(TextureSample::UnfilterableFloat, d32, 0, with(Gl::NEAREST_MIPMAP_NEAREST, Gl::NEAREST)));
        CHECK(glReadsIncompleteDepth(TextureSample::UnfilterableFloat, d32, 0, with(Gl::NEAREST_MIPMAP_LINEAR, Gl::NEAREST)));
        CHECK(glReadsIncompleteDepth(TextureSample::UnfilterableFloat, d32, 0, with(Gl::LINEAR_MIPMAP_NEAREST, Gl::NEAREST)));
        CHECK(glReadsIncompleteDepth(TextureSample::UnfilterableFloat, d32, 0, with(Gl::NEAREST, Gl::LINEAR)));
        CHECK(glReadsIncompleteDepth(TextureSample::UnfilterableFloat, d32, 0, with(Gl::LINEAR, Gl::NEAREST)));
        // A compare-mode texture (shadow cascades LEQUAL, the fake maps ALWAYS) is complete with LINEAR.
        CHECK(!glReadsIncompleteDepth(TextureSample::UnfilterableFloat, d32, Gl::LEQUAL, lin));
        CHECK(!glReadsIncompleteDepth(TextureSample::UnfilterableFloat, d32, Gl::ALWAYS, lin));
        // A comparison binding is the shadow path's, never judged here.
        CHECK(!glReadsIncompleteDepth(TextureSample::Depth, d32, 0, lin));
        // Colour targets filter on GL: never incomplete by this rule (the refraction colour, the sky).
        for (TexFormat c : { TexFormat::RGBA8Unorm, TexFormat::RGBA16Float, TexFormat::R32Float })
            CHECK(!glReadsIncompleteDepth(TextureSample::Float, c, 0, lin));
        CHECK(!glReadsIncompleteDepth(TextureSample::UnfilterableFloat, TexFormat::Undefined, 0, lin));
    });

    run("OT3-1014: the web RTT and rain-occlusion depth are NEAREST, so WebGPU binds the real depth as WebGL2 reads it", [] {
        // sceneutil/rtt.cpp (RTTNode depth attachments) and precipitationocclusion.cpp
        // (orthoDepthMap) set NEAREST min/mag under __EMSCRIPTEN__ since OT3-1014: complete on
        // WebGL2, and the OT3-1012 rule no longer swaps in (0,0,0,1) -- no change in the bridge.
        const SamplerDesc near = samplerFor(Gl::NEAREST, Gl::NEAREST, Gl::CLAMP_TO_EDGE, Gl::CLAMP_TO_EDGE, Gl::CLAMP_TO_EDGE, 1.f);
        CHECK(near.min == FilterMode::Nearest && near.mag == FilterMode::Nearest && !near.mipmapped);
        // The water's refraction depth (GL_DEPTH24_STENCIL8, water.frag refractionDepthMap).
        const TexFormat refractionDepth = renderTargetFormat(Gl::DEPTH24_STENCIL8);
        CHECK(isDepth(refractionDepth));
        CHECK(!glReadsIncompleteDepth(TextureSample::UnfilterableFloat, refractionDepth, 0, near));
        CHECK(!glReadsIncompleteDepth(TextureSample::Float, refractionDepth, 0, near));
        // RTTNode's default depth (AutoDepth: DEPTH32F_STENCIL8 on the web) for the other RTT nodes.
        const TexFormat autoDepth = renderTargetFormat(Gl::DEPTH32F_STENCIL8);
        CHECK(isDepth(autoDepth));
        CHECK(!glReadsIncompleteDepth(TextureSample::UnfilterableFloat, autoDepth, 0, near));
        // Precipitation occlusion's orthoDepthMap (DEPTH_COMPONENT24; rain stops at roofs again).
        const TexFormat ortho = renderTargetFormat(Gl::DEPTH_COMPONENT24);
        CHECK(isDepth(ortho));
        CHECK(!glReadsIncompleteDepth(TextureSample::UnfilterableFloat, ortho, 0, near));
        // CLAMP_TO_BORDER (orthoDepthMap's wrap) does not change the verdict: it is the filter.
        const SamplerDesc nearBorder = samplerFor(Gl::NEAREST, Gl::NEAREST, Gl::CLAMP_TO_BORDER, Gl::CLAMP_TO_BORDER, Gl::CLAMP_TO_EDGE, 1.f);
        CHECK(!glReadsIncompleteDepth(TextureSample::UnfilterableFloat, ortho, 0, nearBorder));
        // The desktop (LINEAR) setup of the same textures is still judged incomplete: the rule
        // follows the filter, not the texture's name.
        const SamplerDesc lin = samplerFor(Gl::LINEAR, Gl::LINEAR, Gl::CLAMP_TO_EDGE, Gl::CLAMP_TO_EDGE, Gl::CLAMP_TO_EDGE, 1.f);
        CHECK(glReadsIncompleteDepth(TextureSample::UnfilterableFloat, refractionDepth, 0, lin));
        CHECK(glReadsIncompleteDepth(TextureSample::UnfilterableFloat, ortho, 0, lin));
    });

    run("OT3-982: a top-level pre-render stage clears with the stage it was culled in, taken at cull", [] {
        const std::uint32_t all = 0x4000 | 0x100 | 0x400;
        StageClear view; // the scene camera's stage: the fog colour, everything
        view.rgba[0] = 0.15f;
        view.rgba[1] = 0.18f;
        view.rgba[2] = 0.24f;
        view.rgba[3] = 1.f;
        view.mask = all;
        CameraClearSetting sky; // RTTNode: the mask only, CLEAR_COLOR still inherited
        sky.inheritColor = true;
        sky.mask = all;
        // SceneView draws the pre-render stages before the view's stage pushes its camera: the stack
        // holds the sky camera alone, and the old resolve gave its own (0,0,0,1) -- what the
        // 79e64d78 logs printed for SkyCamera/ReflectionCamera/RefractionCamera in daylight.
        StageClear old = resolveStageClear({ sky });
        CHECK(old.rgba[0] == 0.f && old.rgba[1] == 0.f && old.rgba[2] == 0.f);
        StageClear c = clearAtCull(sky, view);
        CHECK(c.rgba[0] == 0.15f && c.rgba[1] == 0.18f && c.rgba[2] == 0.24f && c.rgba[3] == 1.f);
        CHECK_EQ(c.mask, all);
        // The local map sets both: its own black, whatever the stage it is culled in.
        CameraClearSetting map;
        map.mask = all;
        c = clearAtCull(map, view);
        CHECK(c.rgba[0] == 0.f && c.rgba[1] == 0.f && c.rgba[2] == 0.f && c.rgba[3] == 1.f);
        // A camera inheriting the mask clears what the stage below clears; one that set it, its own.
        CameraClearSetting both;
        both.inheritColor = both.inheritMask = true;
        both.mask = 0x100;
        StageClear depthOnly = view;
        depthOnly.mask = 0x100 | 0x400;
        CHECK_EQ(clearAtCull(both, depthOnly).mask, 0x100u | 0x400u);
        CHECK_EQ(clearAtCull(sky, depthOnly).mask, all);
        // Nested: the sky RTT culled inside the reflection's stage takes the reflection stage's
        // (itself inherited from the view): the same fog colour.
        const StageClear refl = clearAtCull(sky, view);
        c = clearAtCull(sky, refl);
        CHECK(c.rgba[2] == 0.24f);
    });

    run("OT3-982: a sampler binds what GL reads -- unread: the default, unset: unit 0, set: its unit", [] {
        // The local map's simple water: lastShader (declaration index 3) is unset and GL dropped it;
        // the old choice bound unit 3, the shader water's refraction depth, under a Float binding.
        SamplerChoice c = samplerChoice(3, false, -1, GlBinding::Inactive);
        CHECK(c.pick == SamplerPick::Default);
        // GL never reads a dropped sampler whatever its value (reflectionMap = 1 from the Water Root).
        CHECK(samplerChoice(2, true, 1, GlBinding::Inactive).pick == SamplerPick::Default);
        // Set: its value.
        c = samplerChoice(3, true, 5, GlBinding::Set);
        CHECK(c.pick == SamplerPick::Unit);
        CHECK_EQ(c.unit, 5u);
        c = samplerChoice(3, true, 0, GlBinding::NeverSet);
        CHECK_EQ(c.unit, 0u);
        // Unset but read by GL: GL's default value, unit 0 (the sky's maskMap outside the moon pass).
        c = samplerChoice(1, false, -1, GlBinding::NeverSet);
        CHECK(c.pick == SamplerPick::Unit);
        CHECK_EQ(c.unit, 0u);
        // Nobody could ask GL (no program): the declaration index, as before.
        c = samplerChoice(4, false, -1, GlBinding::Unknown);
        CHECK(c.pick == SamplerPick::Unit);
        CHECK_EQ(c.unit, 4u);
        CHECK_EQ(samplerChoice(4, true, -1, GlBinding::Unknown).unit, 4u); // a negative value is no unit

        // Asked once per (group, texture index); Unknown is asked again.
        GlBindingCache cache;
        int asks = 0;
        for (int i = 0; i < 100; ++i)
            CHECK(cache.get(1, 3, [&] { ++asks; return GlBinding::Inactive; }) == GlBinding::Inactive);
        CHECK_EQ(asks, 1);
        CHECK(cache.get(2, 0, [&] { ++asks; return GlBinding::NeverSet; }) == GlBinding::NeverSet);
        CHECK(cache.get(2, 0, [&] { ++asks; return GlBinding::Set; }) == GlBinding::NeverSet);
        CHECK_EQ(asks, 2);
        CHECK(cache.get(0, 7, [&] { ++asks; return GlBinding::Unknown; }) == GlBinding::Unknown);
        CHECK(cache.get(0, 7, [&] { ++asks; return GlBinding::Set; }) == GlBinding::Set);
        CHECK_EQ(asks, 4);
        CHECK(cache.get(1, 0, [&] { ++asks; return GlBinding::Set; }) == GlBinding::Set); // a lower index after a higher
        CHECK(cache.get(1, 3, [&] { ++asks; return GlBinding::Set; }) == GlBinding::Inactive);
    });

    run("OT3-983: a uniform GL dropped is not asked for per draw, except the ones only WebGPU has", [] {
        CHECK(skipUniformAsk("clusterFar", GlBinding::Inactive)); // legacy lighting: GL dropped it
        CHECK(skipUniformAsk("osg_FrontMaterial_emission", GlBinding::Inactive));
        CHECK(!skipUniformAsk("osg_FrontMaterial_diffuse", GlBinding::NeverSet)); // GL reads its 0
        CHECK(!skipUniformAsk("alphaRef", GlBinding::Set));
        CHECK(!skipUniformAsk("alphaRef", GlBinding::Unknown)); // nobody could ask: asked as before
        // wgsl-prep's own uniform (CLIP_FLIP_UNIFORM): GL has no location for it, WebGPU reads it.
        CHECK(uniformReadByWebGpuOnly("omw_wgFlipY"));
        CHECK(!skipUniformAsk("omw_wgFlipY", GlBinding::Inactive));
        CHECK(!uniformReadByWebGpuOnly("omw_PointLights"));
        CHECK(!uniformReadByWebGpuOnly("omw"));
        CHECK(!uniformReadByWebGpuOnly(""));
        // The cache keys the vertex and the fragment module apart.
        GlBindingCache cache;
        CHECK(cache.get(0, 2, [] { return GlBinding::Inactive; }) == GlBinding::Inactive);
        CHECK(cache.get(1, 2, [] { return GlBinding::Set; }) == GlBinding::Set);
        CHECK(cache.get(0, 2, [] { return GlBinding::Set; }) == GlBinding::Inactive);
    });

    run("OT3-983 (b7c67860): a draw binds only the vertex buffer slots its pipeline reads", [] {
        auto attr = [](std::uint32_t location, std::uint8_t buffer) {
            VertexAttributeDesc d;
            d.location = location;
            d.buffer = buffer;
            d.format = VertexFormat::Float32x4;
            return d;
        };
        // An objects draw: position, normal, uv per vertex; the colour the geometry lacks from the
        // constant. No BIND_OVERALL array: the per-draw slot is a hole in the pipeline, not bound.
        const std::vector<VertexAttributeDesc> objects
            = { attr(0, PerVertexBuffer), attr(2, PerVertexBuffer), attr(3, ConstantBuffer), attr(8, PerVertexBuffer) };
        const std::uint32_t m = vertexBuffersRead(objects);
        CHECK(readsVertexBuffer(m, PerVertexBuffer));
        CHECK(!readsVertexBuffer(m, PerDrawBuffer));
        CHECK(readsVertexBuffer(m, ConstantBuffer));
        CHECK(!readsVertexBuffer(m, PerInstanceBuffer));
        // A colour BIND_OVERALL (the per-draw element) and groundcover's per-instance streams.
        const std::uint32_t g = vertexBuffersRead(
            { attr(0, PerVertexBuffer), attr(3, PerDrawBuffer), attr(6, PerInstanceBuffer), attr(7, PerInstanceBuffer) });
        CHECK(readsVertexBuffer(g, PerDrawBuffer) && readsVertexBuffer(g, PerInstanceBuffer));
        CHECK(!readsVertexBuffer(g, ConstantBuffer));
        CHECK_EQ(vertexBuffersRead({}), 0u); // no inputs (a fullscreen pass from vertex_index): nothing bound
        CHECK_EQ(vertexBuffersRead({ attr(0, ConstantBuffer) }), 1u << ConstantBuffer);
    });

    run("OT3-983 (5e0d6f72 follow-up): encodeInto writes encode()'s bytes into kept capacity", [] {
        // Scene::pipelineFor encoded every primitive's key into a fresh vector (an allocation and a
        // free per primitive); encodeInto reuses the caller's, and the bytes are the same ones (the
        // pipeline map and the last-key memo compare them).
        PipelineKey a;
        a.vertexModule = 11;
        a.fragmentModule = 12;
        a.attributes = { { 0, VertexFormat::Float32x3, PerVertexBuffer, 0, 32 },
            { 1, VertexFormat::Float32x3, PerVertexBuffer, 12, 32 }, { 3, VertexFormat::Float32x4, ConstantBuffer, 0, 16 },
            { 8, VertexFormat::Float32x2, PerVertexBuffer, 24, 32 } };
        a.state.blend = true;
        a.colorCount = 2;
        a.colorFormats[1] = TexFormat::RGBA16Float;
        std::vector<std::uint8_t> out(3, 0xAB); // stale bytes are cleared, not appended to
        a.encodeInto(out);
        CHECK(out == a.encode());
        const std::uint8_t* where = out.data();
        const std::size_t cap = out.capacity();
        PipelineKey b = a;
        b.attributes.pop_back(); // a shorter key into the same vector: no reallocation
        b.encodeInto(out);
        CHECK(out == b.encode());
        CHECK(out.data() == where && out.capacity() == cap);
        CHECK(!(out == a.encode()));
        CHECK_EQ(fnv1a64(out.data(), out.size()), b.hash());
    });

    run("OT3-1023: encodeInto writes through a cursor into a buffer sized once: the bytes of the push_back encoder", [] {
        // The encoder before OT3-1023 (an insert or a push_back per field), kept here as the
        // reference: the pipeline map and the last-key memo compare these bytes.
        auto reference = [](const PipelineKey& k) {
            std::vector<std::uint8_t> b;
            auto put = [&](const void* p, std::size_t n) {
                const auto* c = static_cast<const std::uint8_t*>(p);
                b.insert(b.end(), c, c + n);
            };
            auto u8 = [&](std::uint32_t v) { b.push_back(static_cast<std::uint8_t>(v)); };
            auto u32 = [&](std::uint32_t v) { put(&v, 4); };
            put(&k.vertexModule, 8);
            put(&k.fragmentModule, 8);
            u32(static_cast<std::uint32_t>(k.attributes.size()));
            for (const VertexAttributeDesc& a : k.attributes)
            {
                u8(a.location);
                u8(static_cast<std::uint32_t>(a.format));
                u8(a.buffer);
                u32(a.offset);
                u32(a.stride);
            }
            u8(static_cast<std::uint32_t>(k.topology));
            u8(static_cast<std::uint32_t>(k.stripIndexFormat));
            u8(k.state.blend);
            if (k.state.blend)
                for (const BlendComponent* c : { &k.state.color, &k.state.alpha })
                {
                    u8(static_cast<std::uint32_t>(c->op));
                    u8(static_cast<std::uint32_t>(c->src));
                    u8(static_cast<std::uint32_t>(c->dst));
                }
            u8(k.state.writeMask);
            u8(k.state.depthWrite);
            u8(static_cast<std::uint32_t>(k.state.depthCompare));
            u32(static_cast<std::uint32_t>(k.state.depthBias));
            put(&k.state.depthBiasSlopeScale, 4);
            u8(static_cast<std::uint32_t>(k.state.cull));
            u8(static_cast<std::uint32_t>(k.state.frontFace));
            u8(k.state.alphaToCoverage);
            u8(k.colorCount);
            for (std::uint32_t i = 0; i < k.colorCount && i < k.colorFormats.size(); ++i)
                u8(static_cast<std::uint32_t>(k.colorFormats[i]));
            u8(k.opaqueAlphaTargets & ((1u << k.colorCount) - 1u));
            u8(static_cast<std::uint32_t>(k.depthFormat));
            u8(k.sampleCount);
            return b;
        };
        std::uint32_t seed = 1023;
        auto rnd = [&](std::uint32_t n) {
            seed = seed * 1664525u + 1013904223u;
            return (seed >> 8) % n;
        };
        std::vector<std::uint8_t> out;
        for (int round = 0; round < 3000; ++round)
        {
            PipelineKey k;
            k.vertexModule = 0x0123456789abcdefull * (round + 1);
            k.fragmentModule = ~k.vertexModule;
            const std::uint32_t attrs = round % 100 == 0 ? 45 : rnd(17); // 45: past the stack buffer
            for (std::uint32_t i = 0; i < attrs; ++i)
                k.attributes.push_back({ rnd(16), static_cast<VertexFormat>(rnd(8)), static_cast<std::uint8_t>(rnd(4)), rnd(1000), rnd(80) });
            k.topology = static_cast<Topology>(rnd(4));
            k.stripIndexFormat = static_cast<IndexFormat>(rnd(3));
            k.state.blend = rnd(2) != 0;
            k.state.color.src = static_cast<BlendFactor>(rnd(5));
            k.state.alpha.dst = static_cast<BlendFactor>(rnd(5));
            k.state.writeMask = static_cast<std::uint8_t>(rnd(16));
            k.state.depthWrite = rnd(2) != 0;
            k.state.depthBias = static_cast<std::int32_t>(rnd(7)) - 3;
            k.state.depthBiasSlopeScale = static_cast<float>(rnd(9)) * 0.25f;
            k.state.alphaToCoverage = rnd(2) != 0;
            k.colorCount = static_cast<std::uint8_t>(rnd(5));
            for (TexFormat& f : k.colorFormats)
                f = static_cast<TexFormat>(rnd(6));
            k.opaqueAlphaTargets = static_cast<std::uint8_t>(rnd(16));
            k.sampleCount = static_cast<std::uint8_t>(rnd(2) ? 4 : 1);
            k.encodeInto(out);
            CHECK(out == reference(k));
            CHECK(k.encode() == reference(k));
        }
    });

    run("OT3-1029 (round 8): sameGlState tells every field apart (a kept draw record holds only for the same state)", [] {
        const GlDrawState base;
        CHECK(sameGlState(base, base));
        const std::vector<std::function<void(GlDrawState&)>> changes = {
            [](GlDrawState& g) { g.blend = true; }, [](GlDrawState& g) { g.srcRGB = Gl::SRC_ALPHA; },
            [](GlDrawState& g) { g.dstRGB = Gl::ONE_MINUS_SRC_ALPHA; }, [](GlDrawState& g) { g.srcAlpha = Gl::ZERO; },
            [](GlDrawState& g) { g.dstAlpha = Gl::ONE; }, [](GlDrawState& g) { g.eqRGB = Gl::FUNC_SUBTRACT; },
            [](GlDrawState& g) { g.eqAlpha = Gl::FUNC_SUBTRACT; }, [](GlDrawState& g) { g.depthTest = true; },
            [](GlDrawState& g) { g.depthWrite = false; }, [](GlDrawState& g) { g.depthFunc = Gl::LEQUAL; },
            [](GlDrawState& g) { g.cull = true; }, [](GlDrawState& g) { g.cullFace = Gl::FRONT; },
            [](GlDrawState& g) { g.frontFace = Gl::CW; }, [](GlDrawState& g) { g.colorMask[2] = false; },
            [](GlDrawState& g) { g.polygonOffset = true; }, [](GlDrawState& g) { g.offsetFactor = 1.f; },
            [](GlDrawState& g) { g.offsetUnits = 2.f; }, [](GlDrawState& g) { g.alphaToCoverage = true; },
            [](GlDrawState& g) { g.depthNear = 1.f; }, [](GlDrawState& g) { g.depthFar = 0.5f; } };
        for (const auto& change : changes)
        {
            GlDrawState g = base;
            change(g);
            CHECK(!sameGlState(base, g) && !sameGlState(g, base));
            CHECK(sameGlState(g, g));
        }
    });

    run("OT3-1793: HealthWindow sums per-frame misses and the growth of running totals over one window", [] {
        HealthWindow h;
        h.addFrame(1, 12, 0, 3);
        h.addFrame(0, 12, 2, 0);
        h.addTotals(5, 0, 1);
        h.addTotals(9, 1, 1);
        HealthWindow::Sums s = h.take();
        CHECK_EQ(s.missModules, 1u);
        CHECK_EQ(s.missTextures, 24u);
        CHECK_EQ(s.missUniforms, 2u);
        CHECK_EQ(s.skippedDraws, 3u);
        CHECK_EQ(s.deferredDraws, 9u);
        CHECK_EQ(s.asyncFail, 1u);
        CHECK_EQ(s.texSkipped, 1u);
        h.addTotals(9, 1, 4); // next window: only the growth
        s = h.take();
        CHECK_EQ(s.missTextures, 0u);
        CHECK_EQ(s.deferredDraws, 0u);
        CHECK_EQ(s.texSkipped, 3u);
        h.addTotals(2, 1, 4); // a reset total counts from 0
        CHECK_EQ(h.take().deferredDraws, 2u);
    });

    run("OT3-1792: a recorded pipeline key decodes back to the same key; corrupt records are refused", [] {
        PipelineKey k;
        k.vertexModule = fnv1a64("objects_ab.vert.wgsl");
        k.fragmentModule = fnv1a64("objects_ab.frag.wgsl");
        k.attributes.push_back({ 0, VertexFormat::Float32x3, PerVertexBuffer, 0, 32 });
        k.attributes.push_back({ 2, VertexFormat::Float32x2, PerVertexBuffer, 12, 32 });
        k.attributes.push_back({ 5, VertexFormat::Float32x4, ConstantBuffer, 0, 16 });
        k.topology = Topology::TriangleStrip;
        k.stripIndexFormat = IndexFormat::Uint16;
        k.state.blend = true;
        k.state.color = { BlendOp::Add, BlendFactor::SrcAlpha, BlendFactor::OneMinusSrcAlpha };
        k.state.depthBias = -3;
        k.state.depthBiasSlopeScale = 1.5f;
        k.state.cull = CullMode::Back;
        k.colorCount = 2;
        k.colorFormats[1] = TexFormat::RGBA16Float;
        k.opaqueAlphaTargets = 2;
        k.depthFormat = TexFormat::Depth32Float;
        k.sampleCount = 4;
        const std::vector<std::uint8_t> b = k.encode();
        PipelineKey d;
        CHECK(decodePipelineKey(b.data(), b.size(), d));
        CHECK(d.encode() == b);
        CHECK(d.attributes.size() == 3 && d.attributes[1].offset == 12 && d.state.depthBias == -3);
        CHECK(d.sampleCount == 4 && d.colorCount == 2 && d.colorFormats[1] == TexFormat::RGBA16Float);
        PipelineKey plain;
        const std::vector<std::uint8_t> pb = plain.encode();
        CHECK(decodePipelineKey(pb.data(), pb.size(), d) && d.encode() == pb);
        for (std::size_t cut = 0; cut < b.size(); ++cut)
            CHECK(!decodePipelineKey(b.data(), cut, d));
        std::vector<std::uint8_t> longer = b;
        longer.push_back(0);
        CHECK(!decodePipelineKey(longer.data(), longer.size(), d));
        std::vector<std::uint8_t> badBlend = pb;
        // the blend flag of a no-blend key set to 2: decodes as blend on, which re-encodes differently
        badBlend[16 + 4 + 2] = 2;
        CHECK(!decodePipelineKey(badBlend.data(), badBlend.size(), d));
    });

    run("OT3-1792: the prewarm list round-trips, drops malformed, foreign and duplicate lines, and is capped", [] {
        PrewarmEntry e;
        e.vertexPath = "objects_ab.vert.wgsl";
        e.fragmentPath = "objects_ab.frag.wgsl";
        PipelineKey k;
        k.vertexModule = fnv1a64(e.vertexPath);
        k.fragmentModule = fnv1a64(e.fragmentPath);
        e.key = k.encode();
        const std::string line = formatPrewarmLine(e);
        CHECK(line.back() == '\n' && std::count(line.begin(), line.end(), '\t') == 3);
        PrewarmEntry e2 = e;
        k.sampleCount = 4;
        e2.key = k.encode();
        const std::string line2 = formatPrewarmLine(e2);
        PrewarmEntry wrongPath = e;
        wrongPath.vertexPath = "other.vert.wgsl"; // the key's module hash names another file
        const std::string text = line + "garbage\n" + line + "a\tb\tzz\t1\n" + formatPrewarmLine(wrongPath) + "\n" + line2;
        const auto list = parsePrewarmList(text);
        CHECK(list.size() == 2);
        CHECK(list.size() == 2 && list[0].key == e.key && list[1].key == e2.key && list[1].vertexPath == e.vertexPath);
        CHECK(parsePrewarmList(text, 1).size() == 1);
        CHECK(parsePrewarmList("").empty());
    });

    run("OT3-1836: the prewarm list is kept per shader content, not per engine build", [] {
        CHECK(prewarmStorageKey("0123456789abcdef\n", "eng1") == prewarmStorageKey("0123456789abcdef", "eng2"));
        CHECK(prewarmStorageKey("0123456789abcdef", "e") != prewarmStorageKey("0123456789abcde0", "e"));
        CHECK(prewarmStorageKey("0123456789abcdef", "e").rfind("omw.wgpu.prewarm/2-", 0) == 0);
        CHECK(prewarmStorageKey("", "eng1") == "omw.wgpu.prewarm/2-eng1"); // no stamp in the bake
        CHECK(prewarmStorageKey("<html>", "eng1") == "omw.wgpu.prewarm/2-eng1");
        CHECK(prewarmStorageKey("", "") == "omw.wgpu.prewarm/2-dev");
        // The stored bytes are PipelineKey::encode: a change there needs a new kPrewarmFormat.
        PipelineKey k;
        k.vertexModule = 1;
        k.fragmentModule = 2;
        k.attributes.push_back({ 3, VertexFormat::Float32x2, PerDrawBuffer, 12, 32 });
        k.stripIndexFormat = IndexFormat::Uint16;
        k.state.blend = true;
        k.state.depthBias = -3;
        k.depthFormat = TexFormat::Depth32Float;
        const std::vector<std::uint8_t> b = k.encode();
        CHECK(kPrewarmFormat == 2);
        CHECK_EQ(fnv1a64(b.data(), b.size()), 955903805787400235ull);
    });

    run("OT3-1836: a full prewarm list lets go of what was drawn with longest ago; sessions age it", [] {
        auto key = [](unsigned i) {
            PipelineKey k;
            k.vertexModule = fnv1a64("a.vert.wgsl");
            k.fragmentModule = fnv1a64("a.frag.wgsl");
            k.state.depthBias = static_cast<int>(i);
            return k.encode();
        };
        auto use = [&](PrewarmList& l, unsigned i) { return l.use("a.vert.wgsl", "a.frag.wgsl", key(i)); };
        auto has = [&](const PrewarmList& l, unsigned i) {
            for (const PrewarmEntry& e : l.entries())
                if (e.key == key(i))
                    return true;
            return false;
        };
        PrewarmList a;
        a.load("");
        CHECK(a.entries().empty() && a.session() == 1);
        CHECK(use(a, 0));
        CHECK(!use(a, 0)); // once a session is enough to know
        for (unsigned i = 1; i < kPrewarmMaxEntries; ++i)
            CHECK(use(a, i));
        CHECK(a.entries().size() == 256);
        CHECK(!use(a, 1000)); // one session's own keys do not push each other out
        CHECK(a.entries().size() == 256 && !has(a, 1000) && has(a, 0));

        // the next boot draws with some of them and meets new ones
        PrewarmList b;
        b.load(a.text());
        CHECK(b.session() == 2 && b.entries().size() == 256);
        for (unsigned i = 0; i < 200; ++i)
            CHECK(use(b, i)); // seen again: worth a save
        for (unsigned i = 1000; i < 1010; ++i)
            CHECK(use(b, i));
        CHECK(b.entries().size() == 256);
        for (unsigned i = 0; i < 200; ++i)
            CHECK(has(b, i));
        for (unsigned i = 1000; i < 1010; ++i)
            CHECK(has(b, i));
        CHECK(b.drop(key(1000)) && !b.drop(key(1000)) && !has(b, 1000)); // it failed to compile

        // boot order: the last session's keys first
        PrewarmList c;
        c.load(b.text());
        CHECK(c.session() == 3 && c.entries().size() == 255);
        bool older = false, ordered = true;
        for (const PrewarmEntry& e : c.entries())
        {
            older = older || e.seen == 1;
            ordered = ordered && (e.seen == (older ? 1u : 2u));
        }
        CHECK(ordered && older && c.entries().front().seen == 2);

        // a key no session draws with goes after eight
        PrewarmList d;
        std::string text = b.text();
        for (int n = 0; n < 9; ++n)
        {
            d.load(text);
            use(d, 5);
            text = d.text();
        }
        CHECK(d.session() == 11 && d.entries().size() == 1 && has(d, 5));

        // damaged text: no session line, a session from the future, a number that is none
        PrewarmList e;
        std::string line = formatPrewarmLine({ "a.vert.wgsl", "a.frag.wgsl", key(1), 77 });
        e.load(line);
        CHECK(e.session() == 1 && e.entries().size() == 1 && e.entries()[0].seen == 0);
        e.load("#5\n" + line);
        CHECK(e.session() == 6 && e.entries().size() == 1 && e.entries()[0].seen == 5);
        e.load("#5\n" + line.substr(0, line.size() - 3) + "x\n");
        CHECK(e.entries().size() == 1 && e.entries()[0].seen == 0);
        e.load("#zz\n");
        CHECK(e.session() == 1 && e.entries().empty());
    });

    run("OT3-1836: a pipeline a draw waits for goes before the prewarm's, in one limit", [] {
        PrewarmState st;
        st.begin(20);
        CHECK(st.toStart(3) == kPrewarmInFlight - 3);
        for (int i = 0; i < 4; ++i)
            st.onStarted();
        CHECK(st.toStart(3) == 1);
        CHECK(st.toStart(4) == 0);
        CHECK(st.toStart(40) == 0); // a burst of draws: the prewarm waits, it never wraps around
        st.onDone(true);
        CHECK(st.toStart(4) == 1);
    });

    run("OT3-1792: the prewarm keeps at most 8 in flight and holds the loading screen at most 3 s", [] {
        PrewarmState st;
        CHECK(!st.holdLoadingScreen(0)); // a first boot: nothing recorded, nothing to wait for
        st.begin(0);
        CHECK(st.phase == PrewarmState::Ready && st.toStart() == 0);
        st.begin(20);
        CHECK(st.phase == PrewarmState::Running);
        CHECK(st.toStart() == kPrewarmInFlight);
        for (std::size_t i = 0; i < kPrewarmInFlight; ++i)
            st.onStarted();
        CHECK(st.toStart() == 0);
        st.onDone(true);
        st.onDone(false);
        CHECK(st.toStart() == 2 && st.failed == 1);
        CHECK(st.holdLoadingScreen(100.0));
        CHECK(!st.holdLoadingScreen(kPrewarmHoldMs));
        CHECK(st.phase == PrewarmState::TimedOut);
        CHECK(!st.holdLoadingScreen(0)); // timed out stays out
        while (st.started < st.total)
        {
            for (std::size_t n = st.toStart(); n > 0; --n)
                st.onStarted();
            while (st.done < st.started)
                st.onDone(true);
        }
        CHECK(st.phase == PrewarmState::Ready && st.done == 20);
        PrewarmState sk;
        sk.begin(2);
        sk.onSkipped();
        sk.onSkipped();
        CHECK(sk.phase == PrewarmState::Ready && !sk.holdLoadingScreen(0));
    });

    run("830: the shipped list: this variant's part, only what fits, nothing twice", [] {
        auto entry = [](const std::string& v, const std::string& f, int bias) {
            PipelineKey k;
            k.vertexModule = fnv1a64(v);
            k.fragmentModule = fnv1a64(f);
            k.state.depthBias = bias;
            return PrewarmEntry{ v, f, k.encode(), 1 };
        };
        const PrewarmEntry a = entry("a.vert.wgsl", "a.frag.wgsl", 0), clip = entry("b.vert.clip.wgsl", "b.frag.wgsl", 0),
                           plain = entry("b.vert.wgsl", "b.frag.wgsl", 0), high = entry("c.vert.wgsl", "c.frag.wgsl", 0);
        const std::string low = "= maps=1 pbr=0 hdr=0\n" + formatPrewarmLine(a) + formatPrewarmLine(clip) + formatPrewarmLine(plain);
        const std::string text = "omw-pipelines 2\n# a note\n" + low + "= maps=2 pbr=1 hdr=1\n" + formatPrewarmLine(high);
        const std::string v = "maps=1 pbr=0 hdr=0";
        const auto got = shippedPrewarm(text, v, true, {}, 256);
        CHECK(got.size() == 3 && got[0].key == a.key && got[1].key == clip.key && got[2].key == plain.key);
        CHECK(shippedPrewarm(text, "maps=2 pbr=1 hdr=1", true, {}, 256).size() == 1);
        // a variant nobody recorded, a prefix of one, none, another key format, a page instead of the file, nothing
        CHECK(shippedPrewarm(text, "maps=2 pbr=0 hdr=0", true, {}, 256).empty());
        CHECK(shippedPrewarm(text, "maps=1", true, {}, 256).empty() && shippedPrewarm(text, "", true, {}, 256).empty());
        CHECK(shippedPrewarm("omw-pipelines 1\n" + low, v, true, {}, 256).empty());
        CHECK(shippedPrewarm("omw-pipelines 22\n" + low, v, true, {}, 256).empty());
        CHECK(shippedPrewarm(low, v, true, {}, 256).empty() && shippedPrewarm("", v, true, {}, 256).empty());
        CHECK(shippedPrewarm("<!doctype html>\n" + low, v, true, {}, 256).empty());
        // A card without clip distances: a module that asks for them is a WebGPU error there, and that sends the
        // player to WebGL2. The same shader without them, once.
        const auto noClip = shippedPrewarm(text, v, false, {}, 256);
        CHECK(noClip.size() == 2 && noClip[0].key == a.key && noClip[1].key == plain.key && noClip[1].vertexPath == "b.vert.wgsl");
        // what this browser has recorded itself is made already; the list as a whole never grows past the cap
        CHECK(shippedPrewarm(text, v, true, { a }, 255).size() == 2 && shippedPrewarm(text, v, true, {}, 1).size() == 1);
        CHECK(shippedPrewarm(text, v, true, {}, 0).empty());
        // damaged lines go, the others stay; Windows line ends
        CHECK(shippedPrewarm("omw-pipelines 2\r\n= " + v + "\r\ngarbage\n" + formatPrewarmLine(a), v, true, {}, 256).size() == 1);
    });

    run("830: a small card never has many pipelines in the making, and a player who plays only two", [] {
        CHECK(prewarmInFlightFor("maps=1 pbr=0 hdr=0") == 4 && prewarmInFlightFor("maps=2 pbr=1 hdr=1") == kPrewarmInFlight);
        for (const std::size_t limit : { std::size_t(4), kPrewarmInFlight })
        {
            PrewarmState st;
            st.inFlight = limit;
            st.begin(0);
            st.add(200, kShippedHold, false);
            CHECK(st.phase == PrewarmState::Running && st.total == 200);
            std::size_t most = 0, held = 0;
            for (int frame = 0; frame < 2000 && st.phase != PrewarmState::Ready; ++frame)
            {
                const bool screen = st.holdLoadingScreen(frame * 16.0);
                held += screen;
                const std::size_t before = st.started - st.done;
                for (std::size_t n = st.toStart(0, true); n > 0; --n)
                    st.onStarted();
                const std::size_t now = st.started - st.done;
                most = std::max(most, now);
                CHECK(screen || now == before || now <= kPrewarmBehind);
                st.onDone(true); // the driver finishes one a frame
            }
            CHECK(st.phase == PrewarmState::Ready && most == limit);
            CHECK(held == kShippedHold); // the first 64 of them, not all 200
        }
    });

    run("830: behind the player the list gives way: nothing of it starts while a draw waits", [] {
        PrewarmState st;
        st.begin(100);
        CHECK(st.toStart(3, false) == kPrewarmInFlight - 3); // the world is loading: both go on
        CHECK(st.holdLoadingScreen(0) && st.toStart(3, true) == kPrewarmInFlight - 3); // it is drawn behind the screen
        CHECK(!st.holdLoadingScreen(kPrewarmHoldMs));
        CHECK(st.toStart(1, true) == 0 && st.toStart(0, true) == kPrewarmBehind);
    });

    run("830: the loading screen waits for what is there: never for a file on its way, never twice", [] {
        PrewarmState st;
        st.begin(0); // no list of its own
        CHECK(!st.holdLoadingScreen(0)); // the file is still on its way when the screen goes
        st.add(150, kShippedHold, true); // it arrives while the player plays
        CHECK(st.phase == PrewarmState::Running && !st.holdLoadingScreen(0)); // the next door does not wait for it
        CHECK(st.toStart(0, true) == kPrewarmBehind);
        PrewarmState own;
        own.begin(10);
        own.add(100, 0, false); // a browser with a list of its own waits for that one only
        for (int i = 0; i < 10; ++i)
        {
            CHECK(own.holdLoadingScreen(0));
            own.onSkipped();
        }
        CHECK(!own.holdLoadingScreen(0) && own.phase == PrewarmState::Running);
        PrewarmState none;
        none.begin(3);
        none.add(0, 0, false);
        CHECK(none.phase == PrewarmState::Running && none.total == 3 && none.holdLoadingScreen(0));
        // The game's own data loads behind a loading screen of its own, before the world's: nothing drawn yet.
        PrewarmState two;
        two.begin(0);
        two.add(100, kShippedHold, false);
        CHECK(two.holdLoadingScreen(0)); // that screen is replaced by the next one at once, without another question
        CHECK(two.toStart(0, false) == kPrewarmInFlight && two.holdLoadingScreen(0));
    });

    run("830: a mesh whose pipeline never lands is not left out for good", [] {
        PipelineWait w;
        int frames = 0;
        for (std::uint64_t f = 5; !w.over(f); ++f, ++frames)
            for (int draw = 0; draw < 50; ++draw)
                CHECK(!w.over(f)); // counted once a frame, however many draws wait
        CHECK(frames == static_cast<int>(kPipelineWaitFrames));
        PipelineWait back; // the page slept an hour: one frame more, not an hour
        CHECK(!back.over(1) && !back.over(2));
    });

    std::printf("%d checks, %d failed\n", gChecks, gFailures);
    return gFailures == 0 ? 0 : 1;
}
