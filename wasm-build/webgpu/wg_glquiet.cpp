// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-920: the hidden WebGL2 context goes quiet while WebGPU owns the scene. Built ONLY with
// OMW_WEBGPU=1 (link-openmw.sh compiles every wasm-build/webgpu/*.cpp then, and none of them
// otherwise), so the default engine is byte-for-byte unchanged. The decisions are in
// wg_glquiet.hpp (host-tested); this file applies them.
//
// Where it cuts in: the WebGL2 context object itself. A native glX definition (the
// wg_readpixels.cpp trick) only catches direct calls: OSG resolves glTexStorage2D,
// glCompressedTexImage2D, glGenerateMipmap, glBufferData, glRenderbufferStorage(Multisample),
// glBlitFramebuffer... through osg::getGLExtensionFuncPtr -> eglGetProcAddress, which in this
// single-context, non-OFFSCREEN_FRAMEBUFFER build returns emscripten_glX itself
// (system/lib/gl/webgl_internal.h RETURN_FN), past any native override. Every one of those paths
// ends in a call on the WebGL2RenderingContext (`GLctx.texImage2D(...)` in library_webgl.js), so
// own properties on that object see them all: OSG's static table, its extension pointers, the raw
// GL of CompositeMapRenderer and the post canvas, MyGUI's GL path, emscripten's client-array
// emulation.
//
// When: omw::wg::quietHiddenGl() runs from the WebGPU frame loop (omw_webgpu.cpp drawFrame),
// so it installs on the first frame at which the device runs AND the GL context exists, and is a
// flag test after that. Textures created before that frame (the first menu frames) keep their
// full GL storage; nothing after it allocates. On a device loss the wrappers forward again
// (hiddenGlLoud) until the page's recovery reloads. A page that never chose WebGPU never calls
// either: the wrappers are not installed and every GL call is emscripten's own.
//
// Log lines: `[gpu] hidden GL quiet: on (frame N)` once, then
// `[gpu] hidden GL: kept K of A bytes (textures k/a, renderbuffers k/a, buffers k/a); skipped:
// uploads U (B bytes), draws D, clears C, blits L` at most every 600 frames and only when it
// changed. Probes: _omw_wg_glq_asked_bytes(), _omw_wg_glq_kept_bytes(), _omw_wg_glq_draws().
//
// UNBUILT when written: em++ -fsyntax-only only; the first OMW_WEBGPU=1 bake is its link check.
//
// OT3-983 (b7c67860 follow-up): OSG's per-draw state calls stop here too while quiet (wg_glquiet.hpp
// "OSG's per-draw state traffic"). The direct ones are defined below as native functions: emscripten
// links a native glX over its JS library's (the wg_readpixels.cpp mechanism), so every direct caller
// (State::applyMode's glEnable/glDisable, Depth/CullFace/FrontFace/ColorMask/PolygonOffset/BlendFunc/
// Stencil apply) lands here and returns before the JS crossing; emscripten_glX is still the real
// call, used whenever the context is loud (a WebGL2 page never installs quiet, so its every call
// forwards). The calls through osg::GLExtensions (uniforms, program, VAO, blend separate/equation/
// colour) are swapped by the bridge (osg_wgpu_bridge.cpp syncGlQuiet, QuietExtensions).

#include "wg_api.hpp"
#include "wg_device.hpp"
#include "wg_gllink.hpp"
#include "wg_glquiet.hpp"

#include <GLES3/gl3.h>
#include <emscripten/emscripten.h>

#include <cstdio>

namespace
{
    using namespace omw::wg::glquiet;

    Stats gStats;
    bool gInstalled = false;
    // OT3-983: OSG's state calls are swallowed (installed and not loud again).
    bool gStateQuiet = false;
    // OT3-983 (5e0d6f72 follow-up): texture binds deferred while quiet (wg_glquiet.hpp), and whether
    // a flush is issuing them (the context wrappers' reentrant flush/note are then no-ops).
    LazyTextureBinds gBinds;
    bool gFlushing = false;
    unsigned gFrame = 0;
    unsigned gLastLogFrame = 0;
    double gLoggedAsked = -1;
    std::uint64_t gLoggedDraws = 0;

    double mib(double bytes)
    {
        return bytes / (1024.0 * 1024.0);
    }
}

// Installs the wrappers on the current WebGL2 context. 0 while there is none yet. The call codes
// are wg_glquiet.hpp's Call values; a plan code is action | shift << 4 (Plan::code): action 0
// forwards, 1 skips, 2 shrinks width/height by `shift` (at least 1; buffers get an empty store).
// The body is stringified by the preprocessor onto one line: every statement ends in a semicolon.
// server/test/webgpu-glquiet.test.ts runs this body against a fake context.
EM_JS(int, omw_wg_glq_install_js, (), {
    if (typeof GLctx === "undefined" || !GLctx) return 0;
    if (GLctx.__omwGlQuiet) { GLctx.__omwGlQuiet.on = true; return 1; }
    var gl = GLctx;
    var q = { on: true };
    gl.__omwGlQuiet = q;
    var plan = function(call, target, level, ifmt, format, type, w, h, d, bytes) {
        return _omw_wg_glq_plan(call, target | 0, level | 0, ifmt | 0, format | 0, type | 0, w | 0, h | 0, d | 0, +bytes || 0);
    };
    var sh = function(v, k) {
        if (v <= 0) return v;
        var s = k >= 31 ? 0 : (v >> k);
        return s < 1 ? 1 : s;
    };
    var unpackSrc = function() {
        return (typeof GL !== "undefined" && GL.currentPixelUnpackBufferBinding) ? 0 : null;
    };
    var sizeAt = function(a, i) {
        if (a.length >= i + 3) return +a[i + 2] || 0;
        if (typeof a[i] === "number") return a[i];
        return (a[i] && a[i].byteLength) || 0;
    };
    var wrap = function(name, fn) {
        var orig = gl[name];
        if (typeof orig !== "function") return;
        gl[name] = function() {
            if (!q.on) return orig.apply(gl, arguments);
            return fn(orig, arguments);
        };
    };
    var wrapTex = function(name, fn) {
        wrap(name, function(orig, a) {
            _omw_wg_glq_flush_binds();
            return fn(orig, a);
        });
    };
    var pass = function(orig, a) { return orig.apply(gl, a); };
    ["texParameteri", "texParameterf", "getTexParameter", "getParameter", "deleteTexture", "bindTexture"].forEach(function(n) {
        wrapTex(n, pass);
    });
    wrap("activeTexture", function(orig, a) {
        _omw_wg_glq_flush_binds();
        var r = orig.apply(gl, a);
        _omw_wg_glq_note_active(a[0] | 0);
        return r;
    });
    var act = function(r) { return r & 15; };
    var shift = function(r) { return r >> 4; };

    wrapTex("texImage2D", function(orig, a) {
        if (a.length < 9) return orig.apply(gl, a);
        var r = plan(1, a[0], a[1], a[2], a[6], a[7], a[3], a[4], 1, 0);
        if (act(r) === 1) return;
        if (act(r) === 2) return orig.call(gl, a[0], a[1], a[2], sh(a[3], shift(r)), sh(a[4], shift(r)), a[5], a[6], a[7], unpackSrc());
        return orig.apply(gl, a);
    });
    wrapTex("texImage3D", function(orig, a) {
        if (a.length < 10) return orig.apply(gl, a);
        var r = plan(2, a[0], a[1], a[2], a[7], a[8], a[3], a[4], a[5], 0);
        if (act(r) === 1) return;
        if (act(r) === 2) return orig.call(gl, a[0], a[1], a[2], sh(a[3], shift(r)), sh(a[4], shift(r)), a[5], a[6], a[7], a[8], unpackSrc());
        return orig.apply(gl, a);
    });
    wrapTex("texStorage2D", function(orig, a) {
        var r = plan(3, a[0], a[1], a[2], 0, 0, a[3], a[4], 1, 0);
        if (act(r) === 2) return orig.call(gl, a[0], a[1], a[2], sh(a[3], shift(r)), sh(a[4], shift(r)));
        return orig.apply(gl, a);
    });
    wrapTex("texStorage3D", function(orig, a) {
        var r = plan(4, a[0], a[1], a[2], 0, 0, a[3], a[4], a[5], 0);
        if (act(r) === 2) return orig.call(gl, a[0], a[1], a[2], sh(a[3], shift(r)), sh(a[4], shift(r)), a[5]);
        return orig.apply(gl, a);
    });
    wrapTex("copyTexImage2D", function(orig, a) {
        var r = plan(8, a[0], a[1], a[2], 0, 0, a[5], a[6], 1, 0);
        if (act(r) === 1) return;
        if (act(r) === 2) return orig.call(gl, a[0], a[1], a[2], a[3], a[4], sh(a[5], shift(r)), sh(a[6], shift(r)), a[7]);
        return orig.apply(gl, a);
    });
    wrapTex("compressedTexImage2D", function(orig, a) {
        if (act(plan(5, a[0], a[1], a[2], 0, 0, a[3], a[4], 1, sizeAt(a, 6))) === 1) return;
        return orig.apply(gl, a);
    });
    wrapTex("compressedTexImage3D", function(orig, a) {
        if (act(plan(5, a[0], a[1], a[2], 0, 0, a[3], a[4], a[5], sizeAt(a, 7))) === 1) return;
        return orig.apply(gl, a);
    });
    wrapTex("texSubImage2D", function(orig, a) {
        var big = a.length >= 9;
        if (act(plan(6, a[0], a[1], 0, big ? a[6] : a[4], big ? a[7] : a[5], big ? a[4] : 0, big ? a[5] : 0, 1, 0)) === 1) return;
        return orig.apply(gl, a);
    });
    wrapTex("texSubImage3D", function(orig, a) {
        if (act(plan(6, a[0], a[1], 0, a[8], a[9], a[5], a[6], a[7], 0)) === 1) return;
        return orig.apply(gl, a);
    });
    wrapTex("compressedTexSubImage2D", function(orig, a) {
        if (act(plan(7, a[0], a[1], 0, 0, 0, a[4], a[5], 1, sizeAt(a, 7))) === 1) return;
        return orig.apply(gl, a);
    });
    wrapTex("compressedTexSubImage3D", function(orig, a) {
        if (act(plan(7, a[0], a[1], 0, 0, 0, a[5], a[6], a[7], sizeAt(a, 9))) === 1) return;
        return orig.apply(gl, a);
    });
    ["copyTexSubImage2D", "copyTexSubImage3D"].forEach(function(n) {
        wrapTex(n, function(orig, a) {
            if (act(plan(9, a[0], a[1], 0, 0, 0, 0, 0, 0, 0)) === 1) return;
            return orig.apply(gl, a);
        });
    });
    wrapTex("generateMipmap", function(orig, a) {
        if (act(plan(10, a[0], 0, 0, 0, 0, 0, 0, 0, 0)) === 1) return;
        return orig.apply(gl, a);
    });
    wrap("renderbufferStorage", function(orig, a) {
        var r = plan(11, a[0], 0, a[1], 0, 0, a[2], a[3], 1, 0);
        if (act(r) === 2) return orig.call(gl, a[0], a[1], sh(a[2], shift(r)), sh(a[3], shift(r)));
        return orig.apply(gl, a);
    });
    wrap("renderbufferStorageMultisample", function(orig, a) {
        var r = plan(11, a[0], a[1], a[2], 0, 0, a[3], a[4], 1, 0);
        if (act(r) === 2) return orig.call(gl, a[0], a[1], a[2], sh(a[3], shift(r)), sh(a[4], shift(r)));
        return orig.apply(gl, a);
    });
    wrap("bufferData", function(orig, a) {
        var bytes = typeof a[1] === "number" ? a[1]
            : (a.length >= 5 && a[4]) ? a[4]
            : a[1] ? (a[1].byteLength - (a[3] || 0)) : 0;
        var r = plan(12, a[0], 0, 0, 0, 0, 0, 0, 0, bytes);
        if (act(r) === 2) return orig.call(gl, a[0], 0, a[2]);
        return orig.apply(gl, a);
    });
    wrap("bufferSubData", function(orig, a) {
        var bytes = (a.length >= 5 && a[4]) ? a[4] : a[2] ? (a[2].byteLength - (a[3] || 0)) : 0;
        if (act(plan(13, a[0], 0, 0, 0, 0, 0, 0, 0, bytes)) === 1) return;
        return orig.apply(gl, a);
    });
    ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced", "drawRangeElements"].forEach(function(n) {
        wrap(n, function(orig, a) {
            if (act(plan(14, 0, 0, 0, 0, 0, 0, 0, 0, 0)) === 1) return;
            return orig.apply(gl, a);
        });
    });
    ["clear", "clearBufferfv", "clearBufferiv", "clearBufferuiv", "clearBufferfi"].forEach(function(n) {
        wrap(n, function(orig, a) {
            if (act(plan(15, 0, 0, 0, 0, 0, 0, 0, 0, 0)) === 1) return;
            return orig.apply(gl, a);
        });
    });
    wrap("blitFramebuffer", function(orig, a) {
        if (act(plan(16, 0, 0, 0, 0, 0, 0, 0, 0, 0)) === 1) return;
        return orig.apply(gl, a);
    });
    return 1;
});

// ---- OT3-983: the direct state calls (see the file comment) -------------------------------------------
extern "C"
{
    void emscripten_glEnable(GLenum cap);
    void emscripten_glDisable(GLenum cap);
    void emscripten_glDepthFunc(GLenum func);
    void emscripten_glDepthMask(GLboolean flag);
    void emscripten_glDepthRangef(GLfloat n, GLfloat f);
    void emscripten_glCullFace(GLenum mode);
    void emscripten_glFrontFace(GLenum mode);
    void emscripten_glColorMask(GLboolean r, GLboolean g, GLboolean b, GLboolean a);
    void emscripten_glPolygonOffset(GLfloat factor, GLfloat units);
    void emscripten_glBlendFunc(GLenum sfactor, GLenum dfactor);
    void emscripten_glStencilFunc(GLenum func, GLint ref, GLuint mask);
    void emscripten_glStencilOp(GLenum fail, GLenum zfail, GLenum zpass);
    void emscripten_glStencilMask(GLuint mask);
    void emscripten_glLineWidth(GLfloat width);
    void emscripten_glBindTexture(GLenum target, GLuint texture);
    void emscripten_glActiveTexture(GLenum texture);
    void emscripten_glGetIntegerv(GLenum pname, GLint* data);
}

// While quiet: counted and dropped; otherwise the real call. Only state that a draw, a clear or a
// blit reads, which the quiet context never does.
#define OMW_WG_QUIET_DIRECT(call)                                                                  \
    do                                                                                             \
    {                                                                                              \
        if (gStateQuiet)                                                                           \
        {                                                                                          \
            ++omw::wg::glquiet::gSkippedStateCalls;                                                \
            return;                                                                                \
        }                                                                                          \
        call;                                                                                      \
    } while (0)

extern "C"
{
    void glEnable(GLenum cap) { OMW_WG_QUIET_DIRECT(emscripten_glEnable(cap)); }
    void glDisable(GLenum cap) { OMW_WG_QUIET_DIRECT(emscripten_glDisable(cap)); }
    void glDepthFunc(GLenum func) { OMW_WG_QUIET_DIRECT(emscripten_glDepthFunc(func)); }
    void glDepthMask(GLboolean flag) { OMW_WG_QUIET_DIRECT(emscripten_glDepthMask(flag)); }
    void glDepthRangef(GLfloat n, GLfloat f) { OMW_WG_QUIET_DIRECT(emscripten_glDepthRangef(n, f)); }
    void glCullFace(GLenum mode) { OMW_WG_QUIET_DIRECT(emscripten_glCullFace(mode)); }
    void glFrontFace(GLenum mode) { OMW_WG_QUIET_DIRECT(emscripten_glFrontFace(mode)); }
    void glColorMask(GLboolean r, GLboolean g, GLboolean b, GLboolean a)
    {
        OMW_WG_QUIET_DIRECT(emscripten_glColorMask(r, g, b, a));
    }
    void glPolygonOffset(GLfloat factor, GLfloat units) { OMW_WG_QUIET_DIRECT(emscripten_glPolygonOffset(factor, units)); }
    void glBlendFunc(GLenum sfactor, GLenum dfactor) { OMW_WG_QUIET_DIRECT(emscripten_glBlendFunc(sfactor, dfactor)); }
    void glStencilFunc(GLenum func, GLint ref, GLuint mask) { OMW_WG_QUIET_DIRECT(emscripten_glStencilFunc(func, ref, mask)); }
    void glStencilOp(GLenum fail, GLenum zfail, GLenum zpass) { OMW_WG_QUIET_DIRECT(emscripten_glStencilOp(fail, zfail, zpass)); }
    void glStencilMask(GLuint mask) { OMW_WG_QUIET_DIRECT(emscripten_glStencilMask(mask)); }
    void glLineWidth(GLfloat width) { OMW_WG_QUIET_DIRECT(emscripten_glLineWidth(width)); }
}

// ---- OT3-983 (5e0d6f72 follow-up): texture binds, deferred while quiet --------------------------------
// wg_glquiet.hpp LazyTextureBinds. glBindTexture is a direct call (Texture::TextureObject::bind, MyGUI,
// the composite map renderer); glActiveTexture is direct in OpenMW's code and, for osg::State, the
// pointer the bridge sets to lazyActiveTexture() (State resolved emscripten_glActiveTexture). Both
// record while the deferral is on; the context wrappers above flush before any call that reads a
// binding, and hiddenGlLoud() flushes before the context forwards everything again.
namespace
{
    void flushBinds()
    {
        if (gFlushing || !gBinds.pending())
            return;
        gFlushing = true;
        gBinds.flush([](int unit) { emscripten_glActiveTexture(static_cast<GLenum>(unit)); },
            [](int target, unsigned texture) { emscripten_glBindTexture(static_cast<GLenum>(target), texture); });
        gFlushing = false;
    }
}

extern "C"
{
    void glBindTexture(GLenum target, GLuint texture)
    {
        ++omw::wg::glquiet::gTextureBinds; // OT3-1514 (BR1): breaks a same-state run
        if (gBinds.bindTexture(static_cast<int>(target), texture))
        {
            ++omw::wg::glquiet::gSkippedStateCalls;
            return;
        }
        flushBinds(); // an untracked target or unit: GL's active unit first
        emscripten_glBindTexture(target, texture);
    }

    void glActiveTexture(GLenum texture)
    {
        if (gBinds.activeTexture(static_cast<int>(texture)))
        {
            ++omw::wg::glquiet::gSkippedStateCalls;
            return;
        }
        emscripten_glActiveTexture(texture);
    }

    // The context wrappers' hooks (JS): before a call that reads a texture binding or the active unit,
    // and after an activeTexture that did not come from here.
    EMSCRIPTEN_KEEPALIVE void omw_wg_glq_flush_binds()
    {
        flushBinds();
    }

    EMSCRIPTEN_KEEPALIVE void omw_wg_glq_note_active(int glEnum)
    {
        if (!gFlushing && gBinds.on())
            gBinds.noteActive(glEnum);
    }
}

#undef OMW_WG_QUIET_DIRECT

EM_JS(void, omw_wg_glq_loud_js, (), {
    if (typeof GLctx !== "undefined" && GLctx && GLctx.__omwGlQuiet) GLctx.__omwGlQuiet.on = false;
});

extern "C"
{
    // Called by the wrappers above for every intercepted call while quiet: decides and counts.
    EMSCRIPTEN_KEEPALIVE int omw_wg_glq_plan(int call, int target, int level, int internalFormat, int format,
        int type, int w, int h, int depth, double bytes)
    {
        const Call c = static_cast<Call>(call);
        const Plan p = planCall(c, target, level, internalFormat, format, type, w, h, depth, bytes);
        gStats.add(c, p);
        return p.code();
    }

    EMSCRIPTEN_KEEPALIVE double omw_wg_glq_asked_bytes()
    {
        return gStats.asked();
    }

    EMSCRIPTEN_KEEPALIVE double omw_wg_glq_kept_bytes()
    {
        return gStats.kept();
    }

    EMSCRIPTEN_KEEPALIVE double omw_wg_glq_draws()
    {
        return static_cast<double>(gStats.draws);
    }
}

namespace omw::wg
{
    void quietHiddenGl()
    {
        if (device() == nullptr)
            return;
        ++gFrame;
        if (!gInstalled)
        {
            if (omw_wg_glq_install_js() == 0)
                return; // no GL context yet
            gInstalled = true;
            gStateQuiet = true;
            std::printf("[gpu] hidden GL quiet: on (frame %u): RTT and texture storage 1x1, uploads, draws and "
                        "clears skipped while WebGPU owns the scene\n",
                gFrame);
            return;
        }
        if (gFrame - gLastLogFrame < 600)
            return;
        if (gStats.asked() == gLoggedAsked && gStats.draws == gLoggedDraws)
            return;
        gLastLogFrame = gFrame;
        gLoggedAsked = gStats.asked();
        gLoggedDraws = gStats.draws;
        std::printf("[gpu] hidden GL: kept %.1f of %.1f MiB (textures %.1f/%.1f, renderbuffers %.1f/%.1f, buffers "
                    "%.1f/%.1f); skipped: uploads %llu (%.1f MiB), draws %llu, clears %llu, blits %llu, "
                    "state calls %llu; texture binds deferred %llu, issued %llu; programs not linked %llu, linked %llu\n",
            mib(gStats.kept()), mib(gStats.asked()), mib(gStats.texKept), mib(gStats.texAsked), mib(gStats.rbKept),
            mib(gStats.rbAsked), mib(gStats.bufKept), mib(gStats.bufAsked),
            static_cast<unsigned long long>(gStats.uploadsSkipped), mib(gStats.uploadsSkippedBytes),
            static_cast<unsigned long long>(gStats.draws), static_cast<unsigned long long>(gStats.clears),
            static_cast<unsigned long long>(gStats.blits),
            static_cast<unsigned long long>(glquiet::gSkippedStateCalls),
            static_cast<unsigned long long>(gBinds.deferred()), static_cast<unsigned long long>(gBinds.issued()),
            static_cast<unsigned long long>(omw::wg::gllink::counts().linksSkipped),
            static_cast<unsigned long long>(omw::wg::gllink::counts().links));
    }

    void hiddenGlLoud()
    {
        flushBinds(); // OT3-983: GL gets every deferred bind before it forwards again
        gBinds.stop();
        gStateQuiet = false;
        if (gInstalled)
            omw_wg_glq_loud_js();
    }

    bool hiddenGlQuiet()
    {
        return gStateQuiet;
    }

    std::uint64_t hiddenGlSkippedCalls()
    {
        return glquiet::gSkippedStateCalls;
    }

    ActiveTextureFn lazyActiveTexture()
    {
        return [](unsigned int texture) { glActiveTexture(static_cast<GLenum>(texture)); };
    }

    void startLazyTextureBinds()
    {
        if (!gStateQuiet || gBinds.on())
            return;
        GLint active = GL_TEXTURE0;
        emscripten_glGetIntegerv(GL_ACTIVE_TEXTURE, &active); // the unit GL has now (OSG's too)
        gBinds.start(active);
        std::printf("[gpu] hidden GL quiet: texture binds deferred until a call reads them (active unit %d)\n",
            active - GL_TEXTURE0);
    }

    bool lazyTextureBindsOn()
    {
        return gBinds.on();
    }
}
