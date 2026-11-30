// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-920: what the hidden WebGL2 context still allocates while WebGPU owns the scene. Storage
// shrinks without breaking FBO completeness (format, target, layer count and the level count of
// immutable storage are kept), content uploads/draws/clears are skipped, and the byte estimates
// behind the docs/WEBGPU.md table (shadow cascades per tier, water RTTs, the scene targets).

#include "../wg_glquiet.hpp"
#include "check.hpp"

#include <initializer_list>

using namespace omw::wg::glquiet;

namespace
{
    const int kDepth24 = 0x81A6, kDepth32f = 0x8CAC, kDepth24Stencil8 = 0x88F0, kRgba8 = 0x8058, kRgba16f = 0x881A,
              kR16f = 0x822D, kRgba = 0x1908, kRgb = 0x1907, kUnsignedByte = 0x1401, kFloat = 0x1406,
              kHalfFloat = 0x140B, kDepthComponent = 0x1902, kUnsignedInt = 0x1405, kBc3 = 0x83F3;
    const double MiB = 1024.0 * 1024.0;

    int widthAfter(const Plan& p, int w)
    {
        return p.action == Action::Shrink ? shrunk(w, p.shift) : w;
    }
}

static void texelSizes()
{
    CHECK(bytesPerTexel(kDepth24, kDepthComponent, kUnsignedInt) == 4); // padded on every ANGLE backend
    CHECK(bytesPerTexel(kDepth32f, kDepthComponent, kFloat) == 4);
    CHECK(bytesPerTexel(kDepth24Stencil8, 0, 0) == 4);
    CHECK(bytesPerTexel(kRgba8, kRgba, kUnsignedByte) == 4);
    CHECK(bytesPerTexel(kRgba16f, kRgba, kHalfFloat) == 8);
    CHECK(bytesPerTexel(kR16f, 0x1903, kHalfFloat) == 2);
    // Unsized, GLES2 style: from format and type.
    CHECK(bytesPerTexel(kRgba, kRgba, kUnsignedByte) == 4);
    CHECK(bytesPerTexel(kRgb, kRgb, kUnsignedByte) == 4); // padded
    CHECK(bytesPerTexel(kRgba, kRgba, kFloat) == 16);
    CHECK(bytesPerTexel(kDepthComponent, kDepthComponent, kUnsignedInt) == 4);
    CHECK(bytesPerTexel(0x1909, 0x1909, kUnsignedByte) == 1); // LUMINANCE
    CHECK(bytesPerTexel(kRgb, kRgb, 0x8363) == 2); // 565
    CHECK(floorLog2(1) == 0 && floorLog2(2) == 1 && floorLog2(8192) == 13 && floorLog2(1023) == 9);
    CHECK(shrunk(2048, 31) == 1 && shrunk(2048, 3) == 256 && shrunk(3, 5) == 1 && shrunk(0, 31) == 0);
}

// The OT3-920 finding: a shadow cascade (Texture2D, GL_DEPTH_COMPONENT24, set up by OSG's
// RenderStage through texImage2D(level 0, null) or texStorage2D(1 level)) costs 16/64/256 MiB per
// shadowed view on the GL side at the low/mid/high tier. Quiet: 4 bytes.
static void shadowCascade()
{
    const int res[3] = { 2048, 4096, 8192 };
    const double asked[3] = { 16, 64, 256 };
    for (int i = 0; i < 3; ++i)
    {
        Plan a = planCall(Call::TexImage2D, kTexture2D, 0, kDepth24, kDepthComponent, kUnsignedInt, res[i], res[i], 1, 0);
        CHECK(a.action == Action::Shrink);
        CHECK(widthAfter(a, res[i]) == 1);
        CHECK_NEAR(a.askedBytes / MiB, asked[i], 0.0);
        CHECK_NEAR(a.keptBytes, 4.0, 0.0);

        Plan s = planCall(Call::TexStorage2D, kTexture2D, 1, kDepth24, 0, 0, res[i], res[i], 1, 0);
        CHECK(s.action == Action::Shrink);
        CHECK(widthAfter(s, res[i]) == 1);
        CHECK_NEAR(s.askedBytes / MiB, asked[i], 0.0);
        CHECK_NEAR(s.keptBytes, 4.0, 0.0);
    }
    // The code the JS reads: action in the low nibble, shift above.
    Plan a = planCall(Call::TexImage2D, kTexture2D, 0, kDepth24, kDepthComponent, kUnsignedInt, 8192, 8192, 1, 0);
    CHECK((a.code() & 15) == 2);
    CHECK((a.code() >> 4) == 31);
}

// FBO completeness: what an attachment needs is kept.
static void completenessKept()
{
    // Immutable storage keeps its level count and shrinks only as far as that allows: an FBO may
    // attach the last level (luminancecalculator.cpp attaches mipmapLevels - 1).
    Plan full = planCall(Call::TexStorage2D, kTexture2D, 12, kR16f, 0, 0, 2048, 2048, 1, 0);
    CHECK(full.action == Action::Forward); // a full chain cannot shrink
    CHECK_NEAR(full.keptBytes, full.askedBytes, 0.0);
    Plan part = planCall(Call::TexStorage2D, kTexture2D, 3, kRgba16f, 0, 0, 1920, 1080, 1, 0);
    CHECK(part.action == Action::Shrink);
    // 1920 -> floorLog2 = 10, 11 levels possible, 3 kept -> shift 8: 7x4, which still holds 3 levels.
    CHECK(part.shift == 8);
    CHECK(widthAfter(part, 1920) == 7 && widthAfter(part, 1080) == 4);
    CHECK(floorLog2(static_cast<std::uint32_t>(widthAfter(part, 1920))) + 1 >= 3);
    for (int levels = 1; levels <= 14; ++levels)
        for (int w : { 1, 3, 512, 1000, 1920, 4096, 8192 })
            for (int h : { 1, 7, 512, 1080, 8192 })
            {
                const int longest = w > h ? w : h;
                if (levels > floorLog2(static_cast<std::uint32_t>(longest)) + 1)
                    continue; // GL would reject the original call
                Plan p = planCall(Call::TexStorage2D, kTexture2D, levels, kRgba8, 0, 0, w, h, 1, 0);
                const int nw = widthAfter(p, w), nh = p.action == Action::Shrink ? shrunk(h, p.shift) : h;
                const int nl = nw > nh ? nw : nh;
                CHECK(floorLog2(static_cast<std::uint32_t>(nl)) + 1 >= levels); // every level still exists
                CHECK(p.keptBytes <= p.askedBytes);
            }
    // A 2D array keeps its layers (glFramebufferTextureLayer stays valid); TEXTURE_3D is left alone.
    Plan arr = planCall(Call::TexImage3D, kTexture2DArray, 0, kDepth32f, kDepthComponent, kFloat, 4096, 4096, 3, 0);
    CHECK(arr.action == Action::Shrink && arr.shift == 31);
    CHECK_NEAR(arr.askedBytes / MiB, 192.0, 0.0);
    CHECK_NEAR(arr.keptBytes, 12.0, 0.0);
    Plan arrS = planCall(Call::TexStorage3D, kTexture2DArray, 1, kRgba8, 0, 0, 1024, 1024, 2, 0);
    CHECK(arrS.action == Action::Shrink && widthAfter(arrS, 1024) == 1);
    CHECK_NEAR(arrS.keptBytes, 8.0, 0.0);
    Plan vol = planCall(Call::TexImage3D, kTexture3D, 0, kRgba8, kRgba, kUnsignedByte, 64, 64, 64, 0);
    CHECK(vol.action == Action::Forward);
    Plan volS = planCall(Call::TexStorage3D, kTexture3D, 1, kRgba8, 0, 0, 64, 64, 64, 0);
    CHECK(volS.action == Action::Forward);
    // Cube faces stay square (both sides shrink the same).
    Plan face = planCall(Call::TexImage2D, 0x8515, 0, kRgba8, kRgba, kUnsignedByte, 512, 512, 1, 0);
    CHECK(face.action == Action::Shrink && widthAfter(face, 512) == 1);
    // Renderbuffers keep format and samples, 1x1.
    Plan rb = planCall(Call::RenderbufferStorage, 0x8D41, 4, kDepth24Stencil8, 0, 0, 1920, 1080, 1, 0);
    CHECK(rb.action == Action::Shrink && rb.shift == 31);
    CHECK_NEAR(rb.askedBytes, 1920.0 * 1080 * 4 * 4, 0.0);
    CHECK_NEAR(rb.keptBytes, 16.0, 0.0);
    // copyTexImage2D allocates like texImage2D.
    Plan cp = planCall(Call::CopyTexImage2D, kTexture2D, 0, kRgba, 0, 0, 1024, 1024, 1, 0);
    CHECK(cp.action == Action::Shrink && cp.shift == 31);
}

static void uploadsSkipped()
{
    // Mip levels > 0 of a mutable texture: the chain of a 1x1 base is the base.
    CHECK(planCall(Call::TexImage2D, kTexture2D, 1, kRgba, kRgba, kUnsignedByte, 512, 512, 1, 0).action == Action::Skip);
    CHECK(planCall(Call::CopyTexImage2D, kTexture2D, 2, kRgba, 0, 0, 256, 256, 1, 0).action == Action::Skip);
    // Compressed game textures (Morrowind's DXT): never stored in GL.
    Plan bc = planCall(Call::CompressedTexImage, kTexture2D, 0, kBc3, 0, 0, 512, 512, 1, 262144);
    CHECK(bc.action == Action::Skip);
    CHECK_NEAR(bc.askedBytes, 262144.0, 0.0);
    CHECK(planCall(Call::CompressedTexSubImage, kTexture2D, 0, 0, 0, 0, 64, 64, 1, 4096).action == Action::Skip);
    CHECK(planCall(Call::TexSubImage, kTexture2D, 0, 0, kRgba, kUnsignedByte, 64, 64, 1, 0).action == Action::Skip);
    CHECK(planCall(Call::CopyTexSubImage, kTexture2D, 0, 0, 0, 0, 0, 0, 0, 0).action == Action::Skip);
    CHECK(planCall(Call::GenerateMipmap, kTexture2D, 0, 0, 0, 0, 0, 0, 0, 0).action == Action::Skip);
    // Vertex and index data: an empty store, sub-uploads skipped. Other targets forward.
    Plan vbo = planCall(Call::BufferData, kArrayBuffer, 0, 0, 0, 0, 0, 0, 0, 65536);
    CHECK(vbo.action == Action::Shrink);
    CHECK_NEAR(vbo.keptBytes, 0.0, 0.0);
    CHECK(planCall(Call::BufferData, kElementArrayBuffer, 0, 0, 0, 0, 0, 0, 0, 1024).action == Action::Shrink);
    CHECK(planCall(Call::BufferSubData, kArrayBuffer, 0, 0, 0, 0, 0, 0, 0, 512).action == Action::Skip);
    for (int t : { int(kUniformBuffer), int(kPixelPackBuffer), int(kPixelUnpackBuffer) })
    {
        Plan p = planCall(Call::BufferData, t, 0, 0, 0, 0, 0, 0, 0, 4096);
        CHECK(p.action == Action::Forward);
        CHECK_NEAR(p.keptBytes, 4096.0, 0.0);
        CHECK(planCall(Call::BufferSubData, t, 0, 0, 0, 0, 0, 0, 0, 64).action == Action::Forward);
    }
    // Draws, clears, blits.
    CHECK(planCall(Call::Draw, 0, 0, 0, 0, 0, 0, 0, 0, 0).action == Action::Skip);
    CHECK(planCall(Call::Clear, 0, 0, 0, 0, 0, 0, 0, 0, 0).action == Action::Skip);
    CHECK(planCall(Call::Blit, 0, 0, 0, 0, 0, 0, 0, 0, 0).action == Action::Skip);
}

// The docs/WEBGPU.md OT3-920 table, from the same functions: one shadowed view + water RTTs at
// each tier's rtt size + the 1080p scene target pair. Quiet keeps a few bytes.
static void tierTotals()
{
    struct Tier
    {
        int shadow, rtt;
        double expectMiB;
    } tiers[3] = { { 2048, 512, 16 + 4 + 24 }, { 4096, 1024, 64 + 16 + 24 }, { 8192, 1024, 256 + 16 + 24 } };
    for (const Tier& t : tiers)
    {
        Stats s;
        auto run = [&s](Call c, int target, int level, int ifmt, int fmt, int type, int w, int h) {
            s.add(c, planCall(c, target, level, ifmt, fmt, type, w, h, 1, 0));
        };
        run(Call::TexImage2D, kTexture2D, 0, kDepth24, kDepthComponent, kUnsignedInt, t.shadow, t.shadow);
        // water reflection + refraction: colour RGBA8 + depth24 each
        for (int i = 0; i < 2; ++i)
        {
            run(Call::TexImage2D, kTexture2D, 0, kRgba8, kRgba, kUnsignedByte, t.rtt, t.rtt);
            run(Call::TexImage2D, kTexture2D, 0, kDepth24, kDepthComponent, kUnsignedInt, t.rtt, t.rtt);
        }
        // scene target at 1920x1080: RGBA16F colour + depth24 stencil8 (sizes rounded in the table)
        run(Call::TexStorage2D, kTexture2D, 1, kRgba16f, 0, 0, 1920, 1080);
        run(Call::RenderbufferStorage, 0x8D41, 0, kDepth24Stencil8, 0, 0, 1920, 1080);
        CHECK(s.asked() / MiB > t.expectMiB - 1.0 && s.asked() / MiB < t.expectMiB + 1.0);
        CHECK(s.kept() < 64.0);
        CHECK(s.texAsked > 0 && s.rbAsked > 0);
    }
    // Skips are counted apart from storage.
    Stats s;
    s.add(Call::Draw, planCall(Call::Draw, 0, 0, 0, 0, 0, 0, 0, 0, 0));
    s.add(Call::Clear, planCall(Call::Clear, 0, 0, 0, 0, 0, 0, 0, 0, 0));
    s.add(Call::TexSubImage, planCall(Call::TexSubImage, kTexture2D, 0, 0, kRgba, kUnsignedByte, 16, 16, 1, 0));
    s.add(Call::CompressedTexImage, planCall(Call::CompressedTexImage, kTexture2D, 0, kBc3, 0, 0, 16, 16, 1, 256));
    CHECK(s.draws == 1 && s.clears == 1 && s.uploadsSkipped == 1);
    CHECK_NEAR(s.uploadsSkippedBytes, 1024.0, 0.0);
    CHECK_NEAR(s.texAsked, 256.0, 0.0);
    CHECK_NEAR(s.kept(), 0.0, 0.0);
}

// OT3-983 (b7c67860 follow-up): OSG's per-draw state calls through osg::GLExtensions. A stand-in
// with the members QuietExtensions swaps (the uniform, program, VAO and blend entry points; the
// ones checked here have OSG's signatures), each pointing at a counting "WebGL" function.
namespace fakegl
{
    int calls = 0;
    void uniform4fv(int, int, const float*) { ++calls; }
    void uniformMatrix4fv(int, int, unsigned char, const float*) { ++calls; }
    void uniform1i(int, int) { ++calls; }
    void useProgram(unsigned) { ++calls; }
    void bindVertexArray(unsigned) { ++calls; }
    void blendColor(float, float, float, float) { ++calls; }
    void blendFuncSeparate(unsigned, unsigned, unsigned, unsigned) { ++calls; }
    void other(int) { ++calls; }
    void reResolved(unsigned) { ++calls; }

    struct Extensions
    {
        void (*glUseProgram)(unsigned) = &useProgram;
        void (*glUniform1f)(int, float) = nullptr; // a context without it: stays null
        void (*glUniform2f)(int) = &other;
        void (*glUniform3f)(int) = &other;
        void (*glUniform4f)(int) = &other;
        void (*glUniform1i)(int, int) = &uniform1i;
        void (*glUniform2i)(int) = &other;
        void (*glUniform3i)(int) = &other;
        void (*glUniform4i)(int) = &other;
        void (*glUniform1fv)(int) = &other;
        void (*glUniform2fv)(int) = &other;
        void (*glUniform3fv)(int) = &other;
        void (*glUniform4fv)(int, int, const float*) = &uniform4fv;
        void (*glUniform1iv)(int) = &other;
        void (*glUniform2iv)(int) = &other;
        void (*glUniform3iv)(int) = &other;
        void (*glUniform4iv)(int) = &other;
        void (*glUniformMatrix2fv)(int) = &other;
        void (*glUniformMatrix3fv)(int) = &other;
        void (*glUniformMatrix4fv)(int, int, unsigned char, const float*) = &uniformMatrix4fv;
        void (*glUniformMatrix2x3fv)(int) = &other;
        void (*glUniformMatrix3x2fv)(int) = &other;
        void (*glUniformMatrix2x4fv)(int) = &other;
        void (*glUniformMatrix4x2fv)(int) = &other;
        void (*glUniformMatrix3x4fv)(int) = &other;
        void (*glUniformMatrix4x3fv)(int) = &other;
        void (*glUniform1ui)(int) = &other;
        void (*glUniform2ui)(int) = &other;
        void (*glUniform3ui)(int) = &other;
        void (*glUniform4ui)(int) = &other;
        void (*glUniform1uiv)(int) = &other;
        void (*glUniform2uiv)(int) = &other;
        void (*glUniform3uiv)(int) = &other;
        void (*glUniform4uiv)(int) = &other;
        void (*glBindVertexArray)(unsigned) = &bindVertexArray;
        void (*glBlendFuncSeparate)(unsigned, unsigned, unsigned, unsigned) = &blendFuncSeparate;
        void (*glBlendEquation)(int) = &other;
        void (*glBlendEquationSeparate)(int) = &other;
        void (*glBlendColor)(float, float, float, float) = &blendColor;
        // Not in the list: a query and an upload path keep working while quiet.
        void (*glGetUniformLocation)(int) = &other;
        void (*glTexStorage2D)(int) = &other;
    };

    // One draw's worth of OSG state traffic: 3 matrices + 2 material uniforms, a sampler unit, the
    // VAO, a program switch, a blend change; then a query and an upload.
    void drawTraffic(const Extensions& e)
    {
        const float m[16] = {};
        for (int i = 0; i < 3; ++i)
            e.glUniformMatrix4fv(i, 1, 0, m);
        e.glUniform4fv(3, 1, m);
        e.glUniform4fv(4, 1, m);
        e.glUniform1i(5, 0);
        e.glBindVertexArray(7);
        e.glUseProgram(2);
        e.glBlendFuncSeparate(1, 2, 3, 4);
        e.glBlendColor(0, 0, 0, 1);
        e.glGetUniformLocation(0);
        e.glTexStorage2D(0);
    }
}

static void stateCallsQuiet()
{
    using fakegl::Extensions;
    Extensions e;
    QuietExtensions<Extensions> q;
    fakegl::calls = 0;
    fakegl::drawTraffic(e);
    CHECK(fakegl::calls == 12); // loud: every call reaches "WebGL"

    const std::uint64_t before = gSkippedStateCalls;
    q.silence(e);
    CHECK(q.quiet());
    CHECK(e.glUniform1f == nullptr); // nothing to call: stays null (OSG tests some pointers)
    CHECK(e.glUniform2f != &fakegl::other && e.glGetUniformLocation == &fakegl::other);
    fakegl::calls = 0;
    fakegl::drawTraffic(e);
    CHECK(fakegl::calls == 2); // only the query and the upload
    CHECK(gSkippedStateCalls - before == 10);

    q.silence(e); // idempotent: the originals are not overwritten by the stubs
    e.glBindVertexArray = &fakegl::reResolved; // OSG re-resolved one meanwhile
    q.restore(e);
    CHECK(!q.quiet());
    CHECK(e.glUseProgram == &fakegl::useProgram);
    CHECK(e.glUniform4fv == &fakegl::uniform4fv);
    CHECK(e.glUniformMatrix4fv == &fakegl::uniformMatrix4fv);
    CHECK(e.glUniform4uiv == &fakegl::other);
    CHECK(e.glBlendColor == &fakegl::blendColor);
    CHECK(e.glBindVertexArray == &fakegl::reResolved); // left as OSG set it
    CHECK(e.glUniform1f == nullptr);
    fakegl::calls = 0;
    fakegl::drawTraffic(e);
    CHECK(fakegl::calls == 12); // loud again: everything forwards
    q.restore(e); // a second restore changes nothing
    CHECK(e.glUseProgram == &fakegl::useProgram);
}

// OT3-983 (5e0d6f72 follow-up): texture binds wait until a call reads them. A fake GL keeps what a
// real context would hold (the active unit, each unit's binding per target); the eager and the
// deferred call sequences must leave it identical at every point something reads it.
namespace fakebinds
{
    constexpr int kT0 = LazyTextureBinds::kTexture0;
    struct Gl
    {
        int active = kT0;
        unsigned bound[LazyTextureBinds::kUnits][4] = {};
        int calls = 0;
        void activeTexture(int e)
        {
            active = e;
            ++calls;
        }
        void bindTexture(int target, unsigned tex)
        {
            bound[active - kT0][LazyTextureBinds::targetIndex(target)] = tex;
            ++calls;
        }
        bool same(const Gl& o) const
        {
            if (active != o.active)
                return false;
            for (int u = 0; u < LazyTextureBinds::kUnits; ++u)
                for (int t = 0; t < 4; ++t)
                    if (bound[u][t] != o.bound[u][t])
                        return false;
            return true;
        }
    };

    // GL through the model: a call is recorded, or (untracked) flushed and forwarded.
    struct Lazy
    {
        Gl gl;
        LazyTextureBinds binds;
        void flush()
        {
            binds.flush([&](int e) { gl.activeTexture(e); }, [&](int t, unsigned x) { gl.bindTexture(t, x); });
        }
        void activeTexture(int e)
        {
            if (!binds.activeTexture(e))
                gl.activeTexture(e);
        }
        void bindTexture(int target, unsigned tex)
        {
            if (binds.bindTexture(target, tex))
                return;
            flush();
            gl.bindTexture(target, tex);
        }
    };
}

static void lazyTextureBinds()
{
    using namespace fakebinds;
    Gl eager;
    Lazy lazy;
    eager.activeTexture(kT0 + 2); // before the deferral: both contexts at unit 2
    lazy.gl.activeTexture(kT0 + 2);
    lazy.binds.start(kT0 + 2);
    CHECK(lazy.binds.on());
    CHECK(!lazy.binds.pending());
    const int eagerBefore = eager.calls, lazyBefore = lazy.gl.calls;

    // 300 object draws as OSG applies them: diffuse on unit 0, a normal map on unit 1 for every
    // other draw, the shadow map on unit 7 once; the unit OSG leaves active is the last it used.
    auto drawTraffic = [&](auto& ctx, int draw) {
        ctx.activeTexture(kT0);
        ctx.bindTexture(kTexture2D, 100 + draw);
        if (draw % 2)
        {
            ctx.activeTexture(kT0 + 1);
            ctx.bindTexture(kTexture2D, 500 + draw);
        }
        if (draw == 0)
        {
            ctx.activeTexture(kT0 + 7);
            ctx.bindTexture(kTexture2DArray, 9);
        }
    };
    for (int draw = 0; draw < 300; ++draw)
    {
        drawTraffic(eager, draw);
        drawTraffic(lazy, draw);
    }
    CHECK(eager.calls - eagerBefore == 300 * 2 + 150 * 2 + 2);
    CHECK(lazy.gl.calls == lazyBefore); // nothing reached the context
    CHECK(lazy.binds.deferred() == 300 * 2 + 150 * 2 + 2);
    CHECK(lazy.binds.pending());
    // A call that reads a binding (a texImage on the active unit): flushed first, and the context
    // holds exactly what the eager calls left: every unit's last texture, the last active unit.
    lazy.flush();
    CHECK(lazy.gl.same(eager));
    CHECK(lazy.gl.calls - lazyBefore <= 7); // 3 units: an active switch and a bind each, then the active unit
    CHECK(!lazy.binds.pending());
    lazy.flush(); // nothing pending: no call
    CHECK(lazy.gl.calls - lazyBefore == static_cast<int>(lazy.binds.issued()));

    // An upload right after a bind (Texture2D::apply of a new texture): the bind is there first.
    eager.activeTexture(kT0 + 3);
    eager.bindTexture(kTextureCubeMap, 77);
    lazy.activeTexture(kT0 + 3);
    lazy.bindTexture(kTextureCubeMap, 77);
    lazy.flush();
    CHECK(lazy.gl.same(eager));
    CHECK(lazy.gl.active == kT0 + 3);
    CHECK(lazy.gl.bound[3][LazyTextureBinds::targetIndex(kTextureCubeMap)] == 77);

    // Only the active unit changed (OSG switching units without binding): one call at the flush.
    eager.activeTexture(kT0 + 5);
    lazy.activeTexture(kT0 + 5);
    CHECK(lazy.binds.pending());
    const int c0 = lazy.gl.calls;
    lazy.flush();
    CHECK(lazy.gl.calls - c0 == 1);
    CHECK(lazy.gl.same(eager));

    // A target the model does not track (or a unit past 32): flushed, then forwarded at once.
    eager.activeTexture(kT0);
    eager.bindTexture(kTexture2D, 1);
    lazy.activeTexture(kT0);
    lazy.bindTexture(kTexture2D, 1);
    CHECK(!lazy.binds.bindTexture(0x9100 /* TEXTURE_2D_MULTISAMPLE */, 4));
    lazy.flush();
    CHECK(lazy.gl.same(eager));
    lazy.activeTexture(kT0 + 40);
    CHECK(!lazy.binds.bindTexture(kTexture2D, 5)); // unit 40: not deferred
    lazy.flush();
    CHECK(lazy.gl.active == kT0 + 40);

    // An activeTexture from past the model (a JS caller, after the wrapper's flush): GL's unit now.
    lazy.activeTexture(kT0 + 1);
    lazy.flush();
    lazy.binds.noteActive(kT0 + 6);
    lazy.gl.active = kT0 + 6;
    lazy.bindTexture(kTexture2D, 66);
    lazy.flush();
    CHECK(lazy.gl.bound[6][0] == 66);
    CHECK(lazy.gl.active == kT0 + 6);

    // Stopped (the context loud again, after a flush): nothing is recorded any more.
    lazy.binds.stop();
    CHECK(!lazy.binds.on());
    CHECK(!lazy.binds.activeTexture(kT0));
    CHECK(!lazy.binds.bindTexture(kTexture2D, 3));
    CHECK(!lazy.binds.pending());
}

// OT3-983 (5e0d6f72 follow-up): program links counted through the GLExtensions members OSG calls.
namespace fakelink
{
    int links = 0, binaries = 0;
    void link(unsigned) { ++links; }
    void binary(unsigned, unsigned, const void*, int) { ++binaries; }
    struct Extensions
    {
        void (*glLinkProgram)(unsigned) = &link;
        void (*glProgramBinary)(unsigned, unsigned, const void*, int) = &binary;
    };
    struct NoBinary
    {
        void (*glLinkProgram)(unsigned) = &link;
        void (*glProgramBinary)(unsigned, unsigned, const void*, int) = nullptr;
    };
}

static void linkCounter()
{
    using namespace fakelink;
    Extensions e;
    LinkCounter<Extensions> c;
    CHECK(!c.installed());
    const std::uint64_t e0 = LinkCounter<Extensions>::links();
    CHECK(c.install(e));
    CHECK(c.installed());
    CHECK(e.glLinkProgram != &link);
    CHECK(!c.install(e)); // once: the wrapper is not wrapped again
    CHECK(c.installed());
    // PerContextProgram::linkProgram: the real link runs and the epoch moves.
    e.glLinkProgram(3);
    e.glLinkProgram(4);
    e.glProgramBinary(5, 0, nullptr, 0);
    CHECK(links == 2 && binaries == 1);
    CHECK(LinkCounter<Extensions>::links() - e0 == 3);
    // The GL path's resetAppliedUniforms (Debug::DebugCustomDraw): the epoch moves too.
    LinkCounter<Extensions>::bump();
    CHECK(LinkCounter<Extensions>::links() - e0 == 4);

    // A context without glProgramBinary: that member stays null (OSG tests it).
    NoBinary n;
    LinkCounter<NoBinary> c2;
    CHECK(c2.install(n));
    CHECK(n.glProgramBinary == nullptr);
    const std::uint64_t n0 = LinkCounter<NoBinary>::links();
    n.glLinkProgram(1);
    CHECK(LinkCounter<NoBinary>::links() - n0 == 1);
    CHECK(links == 3);
}

// OT3-1025: the quiet stubs count the glUniform* calls that may change a value OSG holds as applied
// (gUniformApplies), except those carrying one of the State's builtin matrices
// (gBuiltinUniformData); silence() and restore() move the count; loud calls are not counted.
static void uniformApplies()
{
    using fakegl::Extensions;
    Extensions e;
    QuietExtensions<Extensions> q;
    const float material[4] = { 1, 2, 3, 4 };
    const float modelView[16] = {};
    const auto loudBefore = gUniformApplies;
    e.glUniform4fv(0, 1, material);
    CHECK(gUniformApplies == loudBefore); // loud: the real call, nothing counted
    q.silence(e);
    CHECK(gUniformApplies == loudBefore + 1); // turning quiet moves it
    CHECK(e.glUniform4fv != &fakegl::uniform4fv && e.glUseProgram != &fakegl::useProgram);

    auto counted = [&](auto&& calls) {
        const auto before = gUniformApplies;
        calls();
        return gUniformApplies - before;
    };
    for (const void*& b : gBuiltinUniformData)
        b = nullptr;
    // No builtin registered: every uniform call counts (one with no value pointer too).
    CHECK(counted([&] {
        e.glUniformMatrix4fv(0, 1, 0, modelView);
        e.glUniform4fv(1, 1, material);
        e.glUniform1i(2, 0);
    }) == 3);
    // Program, VAO and blend calls are not uniform calls.
    CHECK(counted([&] {
        e.glUseProgram(3);
        e.glBindVertexArray(1);
        e.glBlendColor(0, 0, 0, 1);
    }) == 0);
    // The State's model-view array registered: re-applying it (every draw) does not count; the
    // material, an int, and another matrix array still do.
    gBuiltinUniformData[0] = modelView;
    const float other[16] = {};
    CHECK(counted([&] {
        for (int draw = 0; draw < 100; ++draw)
            e.glUniformMatrix4fv(0, 1, 0, modelView);
    }) == 0);
    CHECK(counted([&] {
        e.glUniformMatrix4fv(0, 1, 0, other);
        e.glUniform4fv(1, 1, material);
        e.glUniform1i(2, 0);
    }) == 3);
    const auto beforeRestore = gUniformApplies;
    q.restore(e);
    CHECK(gUniformApplies == beforeRestore + 1); // loud again: nothing kept may be trusted
    CHECK(e.glUniform4fv == &fakegl::uniform4fv && e.glUniformMatrix4fv == &fakegl::uniformMatrix4fv
        && e.glUseProgram == &fakegl::useProgram && e.glUniform2f == &fakegl::other);
    CHECK(counted([&] { e.glUniform4fv(1, 1, material); }) == 0);
    gBuiltinUniformData[0] = nullptr;
    static_assert(uniformCall("glUniform4fv") && uniformCall("glUniformMatrix3fv") && !uniformCall("glUseProgram")
        && !uniformCall("glBindVertexArray") && !uniformCall("glBlendColor"));
}

int main()
{
    lazyTextureBinds();
    linkCounter();
    stateCallsQuiet();
    uniformApplies();
    texelSizes();
    shadowCascade();
    completenessKept();
    uploadsSkipped();
    tierTotals();
    return CHECK_DONE();
}
