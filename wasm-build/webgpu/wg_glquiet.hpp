// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-920: the hidden WebGL2 context of the dual engine stops allocating and drawing once WebGPU
// owns the scene. This header is the decision part: pure C++17, no GL or webgpu.h headers, so it
// compiles on the host (wasm-build/webgpu/test/wg_glquiet_test.cpp, run by
// server/test/webgpu-logic.test.ts). wg_glquiet.cpp applies it to the GL context.
//
// Why it is needed. In an OMW_WEBGPU=1 engine running WebGPU, OSG still runs its whole GL
// pipeline on the hidden canvas (docs/WEBGPU.md WG4): the WG6 bridge only replaces each recorded
// drawable's draw call. Everything around it still reaches GL: RenderStage::runCameraSetUp
// allocates every RTT attachment (shadow cascades, water reflection/refraction, local map, the
// scene and post targets), Texture::apply uploads every game texture (the WebGPU copy is made
// from the same osg::Image), the incremental compile uploads every VBO/IBO, and the drawables
// the bridge does not record (composite maps, the post canvas) draw for real. None of it is ever
// seen: the player looks at the WebGPU surface. At the high tier the shadow cascade alone is
// 256 MiB per shadowed view on each side.
//
// What changes, only while WebGPU runs (planCall; every call is forwarded unchanged otherwise):
//   - storage-allocating texture calls are SHRUNK, never skipped, so every texture keeps a valid
//     GL object of the same internal format and target, FBOs stay complete and OSG's
//     RenderStage never takes its FRAME_BUFFER fallback (which would rewrite the osg::Camera the
//     bridge reads). texImage2D/3D and copyTexImage2D at level 0 become 1x1 (a 2D array keeps
//     its layer count, so glFramebufferTextureLayer stays valid); texStorage2D/3D keep their
//     level count and shrink only as far as that count allows (an FBO may attach level L-1:
//     luminancecalculator.cpp). TEXTURE_3D is left alone (rare, small, its levels depend on
//     depth too);
//   - content uploads are SKIPPED: texSubImage*, compressed uploads (a texture with no storage is
//     never attached to an FBO, and nothing draws from it), mip levels > 0 of a mutable texture,
//     copyTexSubImage*, generateMipmap;
//   - renderbuffers become 1x1 (same format and samples);
//   - ARRAY_BUFFER / ELEMENT_ARRAY_BUFFER data becomes an empty store and their sub-uploads are
//     skipped (nothing draws from them; other targets: UBOs, pixel pack/unpack, are forwarded);
//   - draws, clears and blits are skipped.
// The default framebuffer of the hidden canvas is NOT shrunk: SDL and OSG take the window size
// and the viewport from that canvas, so it keeps the page's size (see docs/WEBGPU.md OT3-920).

#pragma once

#include <cstdint>
#include <type_traits>

namespace omw::wg::glquiet
{
    // ---- GL enums (GLES 3.0 / WebGL2 values; no GL header on the host) ------------------------
    enum : int
    {
        kTexture2D = 0x0DE1,
        kTexture3D = 0x806F,
        kTexture2DArray = 0x8C1A,
        kTextureCubeMap = 0x8513,
        kArrayBuffer = 0x8892,
        kElementArrayBuffer = 0x8893,
        kUniformBuffer = 0x8A11,
        kPixelPackBuffer = 0x88EB,
        kPixelUnpackBuffer = 0x88EC,
    };

    // The intercepted WebGL2 entry points (wg_glquiet.cpp passes these to planCall; the numbers
    // are shared with its JS, keep them in step).
    enum class Call : int
    {
        TexImage2D = 1, // level-indexed, mutable
        TexImage3D = 2,
        TexStorage2D = 3, // `level` carries the level count
        TexStorage3D = 4,
        CompressedTexImage = 5, // 2D or 3D, `bytes` = imageSize
        TexSubImage = 6, // texSubImage2D/3D
        CompressedTexSubImage = 7,
        CopyTexImage2D = 8,
        CopyTexSubImage = 9,
        GenerateMipmap = 10,
        RenderbufferStorage = 11, // `level` carries the sample count (0 = single)
        BufferData = 12, // `bytes` = size
        BufferSubData = 13,
        Draw = 14,
        Clear = 15,
        Blit = 16,
    };

    enum class Action : int
    {
        Forward = 0, // the call as it was
        Skip = 1,
        Shrink = 2, // width/height >> shift (at least 1); buffers: an empty store
    };

    // planCall's answer, and the code wg_glquiet.cpp's JS reads: action | shift << 4.
    struct Plan
    {
        Action action = Action::Forward;
        int shift = 0;
        double askedBytes = 0; // what the call would have allocated or uploaded
        double keptBytes = 0; // what it allocates now
        int code() const { return static_cast<int>(action) | (shift << 4); }
    };

    inline int floorLog2(std::uint32_t v)
    {
        int r = -1;
        while (v != 0)
        {
            v >>= 1;
            ++r;
        }
        return r;
    }

    inline int shrunk(int size, int shift)
    {
        if (size <= 0)
            return size;
        const int s = shift >= 31 ? 0 : (size >> shift);
        return s < 1 ? 1 : s;
    }

    // Bytes per texel of a sized internal format, or of an unsized one from format + type.
    // An estimate for the log: RGB formats count as their padded 4-channel storage, which is what
    // ANGLE allocates on every backend. Unknown formats count 4.
    inline int bytesPerTexel(int internalFormat, int format, int type)
    {
        switch (internalFormat)
        {
            case 0x8229: // R8
            case 0x8231: // R8I
            case 0x8232: // R8UI
            case 0x8F94: // R8_SNORM
            case 0x8D48: // STENCIL_INDEX8
                return 1;
            case 0x822B: // RG8
            case 0x822D: // R16F
            case 0x8D62: // RGB565
            case 0x8056: // RGBA4
            case 0x8057: // RGB5_A1
            case 0x81A5: // DEPTH_COMPONENT16
            case 0x8233: // R16I
            case 0x8234: // R16UI
            case 0x8F95: // RG8_SNORM
                return 2;
            case 0x8051: // RGB8 (padded)
            case 0x8C41: // SRGB8 (padded)
            case 0x8058: // RGBA8
            case 0x8C43: // SRGB8_ALPHA8
            case 0x8059: // RGB10_A2
            case 0x822F: // RG16F
            case 0x822E: // R32F
            case 0x8C3A: // R11F_G11F_B10F
            case 0x8C3D: // RGB9_E5
            case 0x81A6: // DEPTH_COMPONENT24 (padded)
            case 0x8CAC: // DEPTH_COMPONENT32F
            case 0x88F0: // DEPTH24_STENCIL8
            case 0x8235: // R32I
            case 0x8236: // R32UI
            case 0x8D7C: // RGBA8UI
            case 0x8D8E: // RGBA8I
                return 4;
            case 0x881B: // RGB16F (padded)
            case 0x881A: // RGBA16F
            case 0x8230: // RG32F
            case 0x8CAD: // DEPTH32F_STENCIL8
            case 0x8D76: // RGBA16UI
            case 0x8D88: // RGBA16I
                return 8;
            case 0x8815: // RGB32F (padded)
            case 0x8814: // RGBA32F
            case 0x8D70: // RGBA32UI
            case 0x8D82: // RGBA32I
                return 16;
            default:
                break;
        }
        // Unsized (GLES2-style): channels x bytes per channel.
        switch (type)
        {
            case 0x8363: // UNSIGNED_SHORT_5_6_5
            case 0x8033: // UNSIGNED_SHORT_4_4_4_4
            case 0x8034: // UNSIGNED_SHORT_5_5_5_1
                return 2;
            case 0x84FA: // UNSIGNED_INT_24_8
            case 0x8368: // UNSIGNED_INT_2_10_10_10_REV
            case 0x8C3B: // UNSIGNED_INT_10F_11F_11F_REV
            case 0x8C3E: // UNSIGNED_INT_5_9_9_9_REV
                return 4;
            case 0x8DAD: // FLOAT_32_UNSIGNED_INT_24_8_REV
                return 8;
            default:
                break;
        }
        int channels = 4;
        switch (format)
        {
            case 0x1906: // ALPHA
            case 0x1909: // LUMINANCE
            case 0x1903: // RED
            case 0x1902: // DEPTH_COMPONENT
            case 0x8D94: // RED_INTEGER
                channels = 1;
                break;
            case 0x190A: // LUMINANCE_ALPHA
            case 0x8227: // RG
            case 0x8228: // RG_INTEGER
                channels = 2;
                break;
            case 0x1907: // RGB (padded)
            case 0x1908: // RGBA
            default:
                channels = 4;
                break;
        }
        int perChannel = 1;
        switch (type)
        {
            case 0x1402: // SHORT
            case 0x1403: // UNSIGNED_SHORT
            case 0x140B: // HALF_FLOAT
            case 0x8D61: // HALF_FLOAT_OES
                perChannel = 2;
                break;
            case 0x1404: // INT
            case 0x1405: // UNSIGNED_INT
            case 0x1406: // FLOAT
                perChannel = 4;
                break;
            default:
                perChannel = 1;
                break;
        }
        return channels * perChannel;
    }

    // Bytes of `levels` mip levels from base w x h (x depth layers, not mipped: a 2D array).
    inline double chainBytes(int w, int h, int depth, int levels, int texel)
    {
        double total = 0;
        for (int i = 0; i < levels; ++i)
            total += double(shrunk(w, i)) * double(shrunk(h, i)) * double(depth < 1 ? 1 : depth) * texel;
        return total;
    }

    // How far a texStorage of `levels` levels can shrink and still hold them all: the base keeps
    // at least 2^(levels-1) texels along its longer side.
    inline int storageShift(int w, int h, int levels)
    {
        const int longest = w > h ? w : h;
        if (longest <= 0)
            return 0;
        const int full = floorLog2(static_cast<std::uint32_t>(longest)) + 1;
        const int shift = full - (levels < 1 ? 1 : levels);
        return shift < 0 ? 0 : shift;
    }

    // The decision for one GL call while WebGPU owns the scene. `level` is the mip level for the
    // level-indexed calls, the level count for TexStorage*, the sample count for renderbuffers.
    // `bytes` is the byte size the call names itself (compressed imageSize, buffer size).
    inline Plan planCall(Call call, int target, int level, int internalFormat, int format, int type, int w, int h,
        int depth, double bytes)
    {
        Plan p;
        const bool is3d = target == kTexture3D;
        const int layers = (call == Call::TexImage3D || call == Call::TexStorage3D) ? depth : 1;
        switch (call)
        {
            case Call::TexImage2D:
            case Call::TexImage3D:
            {
                const int texel = bytesPerTexel(internalFormat, format, type);
                p.askedBytes = chainBytes(w, h, layers, 1, texel);
                if (is3d)
                {
                    p.keptBytes = p.askedBytes;
                    return p; // Forward
                }
                if (level > 0)
                {
                    p.action = Action::Skip; // the mip chain of a 1x1 base is the base
                    return p;
                }
                p.action = Action::Shrink;
                p.shift = 31; // 1x1
                p.keptBytes = chainBytes(1, 1, layers, 1, texel);
                return p;
            }
            case Call::TexStorage2D:
            case Call::TexStorage3D:
            {
                const int texel = bytesPerTexel(internalFormat, format, type);
                const int levels = level < 1 ? 1 : level;
                p.askedBytes = chainBytes(w, h, layers, levels, texel);
                if (is3d)
                {
                    p.keptBytes = p.askedBytes;
                    return p;
                }
                p.shift = storageShift(w, h, levels);
                p.action = p.shift > 0 ? Action::Shrink : Action::Forward;
                p.keptBytes = chainBytes(shrunk(w, p.shift), shrunk(h, p.shift), layers, levels, texel);
                return p;
            }
            case Call::CopyTexImage2D:
            {
                const int texel = bytesPerTexel(internalFormat, format, type);
                p.askedBytes = chainBytes(w, h, 1, 1, texel);
                if (level > 0)
                {
                    p.action = Action::Skip;
                    return p;
                }
                p.action = Action::Shrink;
                p.shift = 31;
                p.keptBytes = texel;
                return p;
            }
            case Call::CompressedTexImage:
            case Call::CompressedTexSubImage:
                p.action = Action::Skip;
                p.askedBytes = bytes;
                return p;
            case Call::TexSubImage:
                p.action = Action::Skip;
                p.askedBytes = chainBytes(w, h, depth, 1, bytesPerTexel(internalFormat, format, type));
                return p;
            case Call::CopyTexSubImage:
            case Call::GenerateMipmap:
            case Call::Draw:
            case Call::Clear:
            case Call::Blit:
                p.action = Action::Skip;
                return p;
            case Call::RenderbufferStorage:
            {
                const int texel = bytesPerTexel(internalFormat, format, type);
                const int samples = level < 1 ? 1 : level;
                p.askedBytes = double(w > 0 ? w : 0) * double(h > 0 ? h : 0) * texel * samples;
                p.action = Action::Shrink;
                p.shift = 31;
                p.keptBytes = double(texel) * samples;
                return p;
            }
            case Call::BufferData:
                p.askedBytes = bytes;
                if (target == kArrayBuffer || target == kElementArrayBuffer)
                {
                    p.action = Action::Shrink; // an empty store
                    return p;
                }
                p.keptBytes = bytes;
                return p;
            case Call::BufferSubData:
                if (target == kArrayBuffer || target == kElementArrayBuffer)
                {
                    p.action = Action::Skip;
                    p.askedBytes = bytes;
                }
                return p;
        }
        return p;
    }

    // Running totals for the log line and the harness probe.
    struct Stats
    {
        double texAsked = 0, texKept = 0;
        double rbAsked = 0, rbKept = 0;
        double bufAsked = 0, bufKept = 0;
        double uploadsSkippedBytes = 0;
        std::uint64_t uploadsSkipped = 0, draws = 0, clears = 0, blits = 0;

        double asked() const { return texAsked + rbAsked + bufAsked; }
        double kept() const { return texKept + rbKept + bufKept; }

        void add(Call call, const Plan& p)
        {
            switch (call)
            {
                case Call::TexImage2D:
                case Call::TexImage3D:
                case Call::TexStorage2D:
                case Call::TexStorage3D:
                case Call::CopyTexImage2D:
                    if (p.action == Action::Skip)
                    {
                        ++uploadsSkipped; // a mip level > 0 of a mutable texture
                        uploadsSkippedBytes += p.askedBytes;
                    }
                    else
                    {
                        texAsked += p.askedBytes;
                        texKept += p.keptBytes;
                    }
                    break;
                case Call::CompressedTexImage:
                    texAsked += p.askedBytes; // storage that never gets allocated
                    break;
                case Call::TexSubImage:
                case Call::CompressedTexSubImage:
                case Call::CopyTexSubImage:
                case Call::GenerateMipmap:
                    ++uploadsSkipped;
                    uploadsSkippedBytes += p.askedBytes;
                    break;
                case Call::RenderbufferStorage:
                    rbAsked += p.askedBytes;
                    rbKept += p.keptBytes;
                    break;
                case Call::BufferData:
                    bufAsked += p.askedBytes;
                    bufKept += p.keptBytes;
                    break;
                case Call::BufferSubData:
                    if (p.action == Action::Skip)
                    {
                        ++uploadsSkipped;
                        uploadsSkippedBytes += p.askedBytes;
                    }
                    break;
                case Call::Draw:
                    ++draws;
                    break;
                case Call::Clear:
                    ++clears;
                    break;
                case Call::Blit:
                    ++blits;
                    break;
            }
        }
    };

    // ---- OT3-983 (b7c67860 follow-up): OSG's per-draw state traffic ----------------------------
    // Quiet above stops the hidden context's storage, uploads and draws. Everything OSG applies
    // AROUND a recorded draw still reached WebGL: osg::State's apply of each leaf (RenderLeaf::
    // render) uploads the drawable's uniforms (PerContextProgram::apply -> glUniform*: the material,
    // and the model-view, normal and model-view-projection matrices of every draw), binds its VAO
    // (Drawable::draw -> glBindVertexArray, plus the getParameter emscripten's FULL_ES glue does after
    // each bind), switches programs, modes and the blend/depth/cull/mask state. Each is a wasm -> JS
    // call, a WebGL validation and a command for the GPU process; F48's count (engine.cpp) was ~6
    // per draw on WebGL2, 43% of them uniforms. While WebGPU owns the scene nothing ever reads the
    // results: the hidden context draws, clears and blits nothing, and the bridge reads OSG's own
    // bookkeeping (State::getLastApplied*, PerContextProgram's last-applied uniform list, which OSG
    // keeps exactly as before), never GL. So while quiet those calls stop before they cross into JS:
    //   - through osg::GLExtensions function pointers (OSG resolves them with eglGetProcAddress to
    //     emscripten_glX): QuietExtensions swaps the members below for no-op stubs (the bridge does
    //     it on the context's GLExtensions the frame quiet starts, and puts them back when loud);
    //   - direct calls (glEnable, glDepthFunc, ...: OSG's Depth/CullFace/ColorMask/... apply, State's
    //     applyMode): wg_glquiet.cpp defines them natively (the wg_readpixels.cpp mechanism) and
    //     forwards to emscripten_glX unless quiet.
    // Kept: everything that creates, sizes or binds an object (texture binds: a texImage after them
    // must reach the right texture; buffers, framebuffers, viewport, pixel store), and every query.
    // Loud again (a device loss): the originals come back; the hidden context then holds stale
    // uniforms and program as it already holds 1x1 storage and empty buffers, until the page's
    // recovery reloads.
#define OMW_WG_QUIET_EXT_CALLS(X)                                                                  \
    X(glUseProgram)                                                                                \
    X(glUniform1f)                                                                                 \
    X(glUniform2f)                                                                                 \
    X(glUniform3f)                                                                                 \
    X(glUniform4f)                                                                                 \
    X(glUniform1i)                                                                                 \
    X(glUniform2i)                                                                                 \
    X(glUniform3i)                                                                                 \
    X(glUniform4i)                                                                                 \
    X(glUniform1fv)                                                                                \
    X(glUniform2fv)                                                                                \
    X(glUniform3fv)                                                                                \
    X(glUniform4fv)                                                                                \
    X(glUniform1iv)                                                                                \
    X(glUniform2iv)                                                                                \
    X(glUniform3iv)                                                                                \
    X(glUniform4iv)                                                                                \
    X(glUniformMatrix2fv)                                                                          \
    X(glUniformMatrix3fv)                                                                          \
    X(glUniformMatrix4fv)                                                                          \
    X(glUniformMatrix2x3fv)                                                                        \
    X(glUniformMatrix3x2fv)                                                                        \
    X(glUniformMatrix2x4fv)                                                                        \
    X(glUniformMatrix4x2fv)                                                                        \
    X(glUniformMatrix3x4fv)                                                                        \
    X(glUniformMatrix4x3fv)                                                                        \
    X(glUniform1ui)                                                                                \
    X(glUniform2ui)                                                                                \
    X(glUniform3ui)                                                                                \
    X(glUniform4ui)                                                                                \
    X(glUniform1uiv)                                                                               \
    X(glUniform2uiv)                                                                               \
    X(glUniform3uiv)                                                                               \
    X(glUniform4uiv)                                                                               \
    X(glBindVertexArray)                                                                           \
    X(glBlendFuncSeparate)                                                                         \
    X(glBlendEquation)                                                                             \
    X(glBlendEquationSeparate)                                                                     \
    X(glBlendColor)

    // The calls the stubs and wg_glquiet.cpp's native overrides swallowed (the "[gpu] hidden GL"
    // line, the perf line's glSkipped=).
    inline std::uint64_t gSkippedStateCalls = 0;

    // A no-op with the signature of the function pointer type P (one per signature, shared by the
    // members that have it).
    template <class P>
    struct Noop;
    template <class R, class... A>
    struct Noop<R (*)(A...)>
    {
        static R call(A...)
        {
            ++gSkippedStateCalls;
            if constexpr (!std::is_void_v<R>)
                return R();
        }
    };

    // ---- OT3-1025: which uniform values moved, from the swallowed glUniform* calls ------------------
    // OSG changes a value it holds as applied to a GL program (PerContextProgram's last-applied list,
    // what the bridge reads) only in PerContextProgram::apply, and only together with a glUniform*
    // call (osg::Uniform::apply through the context's GLExtensions, i.e. these stubs while quiet). So
    // while quiet, gUniformApplies counts every swallowed glUniform* call whose values are not one of
    // the State's builtin matrices (osg_ModelViewMatrix, osg_ModelViewProjectionMatrix,
    // osg_NormalMatrix, osg_ProjectionMatrix: re-applied for every draw, and computed by the bridge
    // itself): while it stands still, no non-builtin uniform OSG holds as applied changed, in any
    // program. The bridge (StateInputs::uniformsId) then keeps a block's previous answers instead of
    // asking each uniform again. gBuiltinUniformData holds the builtins' value arrays (the pointer
    // osg::Uniform::apply passes; the bridge sets them from its State); a call without a pointer
    // (glUniform1f, ...) always counts. silence() and restore() move it too: nothing is counted
    // while loud, so no answer kept from before may be trusted after.
    inline std::uint64_t gUniformApplies = 0;
    // OT3-1514 (BR1): every glBindTexture call (wg_glquiet.cpp), deferred or not: while it and
    // gUniformApplies stand still, a draw under the previous leaf's StateGraph sees the previous draw's
    // textures and uniforms (wg_perf.hpp SameStateGate).
    inline std::uint64_t gTextureBinds = 0;
    inline const void* gBuiltinUniformData[4] = {};

    inline bool builtinUniformData(const void* p)
    {
        for (const void* b : gBuiltinUniformData)
            if (b && b == p)
                return true;
        return false;
    }
    template <class T>
    const void* lastPointer(T a, const void* last)
    {
        if constexpr (std::is_pointer_v<T>)
            return static_cast<const void*>(a);
        else
            return last;
    }

    template <class P>
    struct UniformNoop;
    template <class R, class... A>
    struct UniformNoop<R (*)(A...)>
    {
        static R call(A... a)
        {
            ++gSkippedStateCalls;
            const void* values = nullptr;
            ((values = lastPointer(a, values)), ...);
            if (!values || !builtinUniformData(values))
                ++gUniformApplies;
            if constexpr (!std::is_void_v<R>)
                return R();
        }
    };
    // The glUniform* members get UniformNoop, the others Noop.
    constexpr bool uniformCall(const char* name)
    {
        const char* prefix = "glUniform";
        for (; *prefix; ++prefix, ++name)
            if (*name != *prefix)
                return false;
        return true;
    }
    template <bool kUniform, class P>
    constexpr P stubFor()
    {
        if constexpr (kUniform)
            return &UniformNoop<P>::call;
        else
            return &Noop<P>::call;
    }

    // Holds the originals of an osg::GLExtensions-shaped object's members above while they point at
    // the stubs. silence(): each non-null member is saved and replaced (a null one, a function the
    // context lacks, stays null: OSG tests some of them); idempotent. restore(): each member that
    // still holds its stub gets its original back (one OSG re-resolved meanwhile is left alone).
    template <class Ext>
    class QuietExtensions
    {
    public:
        bool quiet() const { return mQuiet; }

        void silence(Ext& e)
        {
            if (mQuiet)
                return;
#define OMW_WG_SILENCE(name)                                                                       \
    mSaved.name = e.name;                                                                          \
    if (e.name)                                                                                    \
        e.name = stubFor<uniformCall(#name), decltype(e.name)>();
            OMW_WG_QUIET_EXT_CALLS(OMW_WG_SILENCE)
#undef OMW_WG_SILENCE
            mQuiet = true;
            ++gUniformApplies; // OT3-1025: from here on the stubs count
        }

        void restore(Ext& e)
        {
            if (!mQuiet)
                return;
#define OMW_WG_RESTORE(name)                                                                       \
    if (e.name == stubFor<uniformCall(#name), decltype(e.name)>())                                 \
        e.name = mSaved.name;
            OMW_WG_QUIET_EXT_CALLS(OMW_WG_RESTORE)
#undef OMW_WG_RESTORE
            mQuiet = false;
            ++gUniformApplies; // OT3-1025: nothing is counted while loud
        }

    private:
        struct Saved
        {
#define OMW_WG_SAVED(name) decltype(Ext::name) name = nullptr;
            OMW_WG_QUIET_EXT_CALLS(OMW_WG_SAVED)
#undef OMW_WG_SAVED
        };
        Saved mSaved;
        bool mQuiet = false;
    };

    // ---- OT3-983 (5e0d6f72 follow-up): texture binds, deferred while quiet ------------------------
    // The state calls QuietExtensions and the native overrides drop are the ones nothing reads.
    // Texture binds were kept: a texImage/texStorage/texParameter after a bind must land on the
    // texture OSG bound (an RTT attachment without its storage leaves its FBO incomplete, and OSG's
    // RenderStage then takes its FRAME_BUFFER fallback, which rewrites the camera the bridge reads).
    // But OSG binds every unit's texture of every draw whose texture differs from the previous one
    // (Texture::TextureObject::bind -> glBindTexture, State::setActiveTextureUnit ->
    // glActiveTexture), 2-6 WebGL calls a draw, and almost none of them is ever followed by a call
    // that reads the binding. So while quiet the binds are recorded here instead (the last one per
    // unit and target wins, as in GL) and issued, all of them, only right before a call that reads
    // a texture binding or the active unit: every WebGL2 texture upload/storage/copy/mipmap/
    // parameter call, getTexParameter, getParameter, deleteTexture (GL unbinds a deleted texture:
    // the pending bind goes first), and a bindTexture/activeTexture that does not come from here
    // (wg_glquiet.cpp's context wrappers call flush first). GL's bindings are then exactly what the
    // eager calls would have left; only calls nothing observed in between are gone.
    // The model starts from GL's active unit (start(): asked once when the deferral begins) and is
    // flushed whole before the context is loud again.
    class LazyTextureBinds
    {
    public:
        static constexpr int kUnits = 32; // WebGL2 guarantees 32 combined units; above: not deferred
        static constexpr int kTargets = 4;
        static constexpr int kTexture0 = 0x84C0; // GL_TEXTURE0

        // The target's slot, or -1 for a target the model does not track (the caller flushes and
        // forwards the call).
        static int targetIndex(int target)
        {
            switch (target)
            {
                case kTexture2D:
                    return 0;
                case kTexture2DArray:
                    return 1;
                case kTextureCubeMap:
                    return 2;
                case kTexture3D:
                    return 3;
                default:
                    return -1;
            }
        }
        static int targetOf(int index)
        {
            static const int targets[kTargets] = { kTexture2D, kTexture2DArray, kTextureCubeMap, kTexture3D };
            return targets[index];
        }

        // Deferral starts with GL's active texture enum (GL_TEXTURE0 + unit) as it is now.
        void start(int glActiveEnum)
        {
            mDesired = mActual = glActiveEnum;
            mDirty = 0;
            mOn = true;
        }
        bool on() const { return mOn; }
        // Deferral ends (after a flush).
        void stop() { mOn = false; }

        // glActiveTexture(enum): true when recorded (no GL call now).
        bool activeTexture(int glEnum)
        {
            if (!mOn)
                return false;
            mDesired = glEnum;
            ++mDeferred;
            return true;
        }
        // glBindTexture(target, texture) on the desired unit: true when recorded. False (the caller
        // flushes, then forwards it) for an untracked target or a unit past kUnits.
        bool bindTexture(int target, unsigned texture)
        {
            const int t = targetIndex(target);
            const int unit = mDesired - kTexture0;
            if (!mOn || t < 0 || unit < 0 || unit >= kUnits)
                return false;
            Slot& s = mSlots[unit][t];
            s.texture = texture;
            s.pending = true;
            mDirty |= 1ull << unit;
            ++mDeferred;
            return true;
        }
        bool pending() const { return mOn && (mDirty != 0 || mActual != mDesired); }

        // Issues what GL lacks: per dirty unit its active switch and its binds, then the desired
        // active unit. active(enum) and bind(target, texture) are the real calls.
        template <class Active, class Bind>
        void flush(Active&& active, Bind&& bind)
        {
            if (!mOn)
                return;
            for (int unit = 0; unit < kUnits && mDirty != 0; ++unit)
            {
                if (!(mDirty & (1ull << unit)))
                    continue;
                if (mActual != kTexture0 + unit)
                {
                    mActual = kTexture0 + unit;
                    active(mActual);
                    ++mIssued;
                }
                for (int t = 0; t < kTargets; ++t)
                {
                    Slot& s = mSlots[unit][t];
                    if (!s.pending)
                        continue;
                    s.pending = false;
                    bind(targetOf(t), s.texture);
                    ++mIssued;
                }
                mDirty &= ~(1ull << unit);
            }
            if (mActual != mDesired)
            {
                mActual = mDesired;
                active(mActual);
                ++mIssued;
            }
        }

        // An activeTexture that reached GL past this model (a JS caller): GL's unit is now `glEnum`
        // (after a flush, so nothing is pending).
        void noteActive(int glEnum)
        {
            mActual = mDesired = glEnum;
        }

        std::uint64_t deferred() const { return mDeferred; }
        std::uint64_t issued() const { return mIssued; }

    private:
        struct Slot
        {
            unsigned texture = 0;
            bool pending = false;
        };
        Slot mSlots[kUnits][kTargets] = {};
        std::uint64_t mDirty = 0; // a bit per unit with a pending bind
        int mDesired = kTexture0, mActual = kTexture0;
        bool mOn = false;
        std::uint64_t mDeferred = 0, mIssued = 0;
    };

    // ---- OT3-983 (5e0d6f72 follow-up): program links, counted ------------------------------------
    // The bridge keeps, per osg::Program::PerContextProgram and uniform, the location and the node of
    // OSG's last-applied list (wg_perf.hpp OwnerSlots, FindMemo) instead of two std::map searches per
    // ask. Both are rebuilt by PerContextProgram::linkProgram (deps/src/osg Program.cpp: the location
    // map and the last-applied list are cleared, then refilled after glLinkProgram), which calls the
    // context's GLExtensions glLinkProgram (or glProgramBinary for a binary). A new PerContextProgram
    // at a freed one's address is linked before anything applies it. So a count of those two calls is
    // an epoch: any link since the bridge filled its slots and they start over. The counter wraps the
    // two members (installed once per GLExtensions object, kept loud or quiet: it only counts and
    // forwards); links() is the epoch. A member already wrapped or null is left alone.
    template <class Ext>
    class LinkCounter
    {
        template <int kTag, class P>
        struct Counted;
        template <int kTag, class R, class... A>
        struct Counted<kTag, R (*)(A...)>
        {
            static inline R (*original)(A...) = nullptr;
            static R call(A... a)
            {
                ++LinkCounter::sLinks;
                return original(a...);
            }
        };
        using Link = Counted<0, decltype(Ext::glLinkProgram)>;
        using Binary = Counted<1, decltype(Ext::glProgramBinary)>;

    public:
        // Wraps `e`'s link entry points (once; true when this call installed anything).
        bool install(Ext& e)
        {
            bool any = false;
            if (e.glLinkProgram && e.glLinkProgram != &Link::call)
            {
                Link::original = e.glLinkProgram;
                e.glLinkProgram = &Link::call;
                any = true;
            }
            if (e.glProgramBinary && e.glProgramBinary != &Binary::call)
            {
                Binary::original = e.glProgramBinary;
                e.glProgramBinary = &Binary::call;
                any = true;
            }
            mInstalled = mInstalled || any || e.glLinkProgram == &Link::call;
            return any;
        }
        bool installed() const { return mInstalled; }
        static std::uint64_t links() { return sLinks; }
        // Anything else that clears OSG's per-program bookkeeping without a link (the GL path's
        // Debug::DebugCustomDraw: PerContextProgram::resetAppliedUniforms) moves the epoch too.
        static void bump() { ++sLinks; }

    private:
        static inline std::uint64_t sLinks = 0;
        bool mInstalled = false;
    };
}
