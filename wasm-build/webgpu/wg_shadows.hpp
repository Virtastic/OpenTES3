// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-251 (WG9): shadows on WebGPU, the renderer-independent part. Pure C++17, no webgpu.h, so
// it compiles on the host too (wasm-build/webgpu/test/wg_shadows_test.cpp, run by
// server/test/webgpu-logic.test.ts).
//
// The five web changes in openmw/components/sceneutil/mwshadowtechnique.cpp stay where they are
// and keep running on WebGPU: the cull (cascade splits, light basis, ortho fit, texel snap) is CPU
// work that does not care which API draws the result. This header restates them as functions,
// line for line, for two reasons: the WebGPU backend (WG6) can call the same math for anything
// it computes itself, and a host test can prove the stabilisation property (the snapped grid
// does not move under camera yaw) that the bake cannot. server/test/webgpu-logic.test.ts pins the
// mwshadowtechnique.cpp lines these mirror, so a change on either side fails the suite.
//
// What changes on WebGPU is only the format line (:557), the clip-space depth range, the storage
// (a view's cascades are the layers of one depth32float 2D array: CascadeArrays) and the sampling
// (texture_depth_2d per layer or texture_depth_2d_array + sampler_comparison: planShadowBinding);
// see wg_shadows.cpp and wgpu_scene.cpp.

#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstddef>
#include <map>
#include <vector>

namespace omw::wg::shadows
{
    // ---- cascade splits (mwshadowtechnique.cpp ~:1425-1460, the PSSM branch) ----------------

    // View distance of split i of m between reducedNear n and reducedFar f.
    // ratio = _splitPointUniformLogRatio, bias = _splitPointDeltaBias.
    inline double splitDistance(double n, double f, int i, int m, double ratio, double bias)
    {
        const double ciLog = n * std::pow(f / n, double(i) / double(m));
        const double ciUniform = n + (f - n) * double(i) / double(m);
        return ratio * ciLog + (1.0 - ratio) * ciUniform + bias;
    }

    struct CascadeRange
    {
        double nearDist;
        double farDist;
    };

    // Cascade sm_i covers [split(i), split(i+1)]; the first starts at n and the last ends at f
    // (r_start = -1 / r_end = 1 in the source, i.e. the whole light-space range).
    inline CascadeRange cascadeRange(double n, double f, int i, int m, double ratio, double bias)
    {
        CascadeRange r;
        r.nearDist = i == 0 ? n : splitDistance(n, f, i, m, ratio, bias);
        r.farDist = i + 1 == m ? f : splitDistance(n, f, i + 1, m, ratio, bias);
        return r;
    }

    // OT3-1048: the web's split (mwshadowtechnique.cpp webCascadeSplit). The same formula over the
    // FIXED range [0, maximum shadow map distance] (ciLog is 0 at n = 0), clamped into the scene's
    // [near, far] only so a short view never gets an empty cascade: what is on screen does not move
    // it. With ratio 0.5 and two maps the split is a quarter of the distance.
    inline double webSplitDistance(double maxDistance, double i, double m, double ratio, double bias,
        double sceneNear, double sceneFar)
    {
        double ci = (1.0 - ratio) * maxDistance * i / m + bias;
        if (sceneFar > sceneNear)
            ci = ci < sceneNear ? sceneNear : (ci > sceneFar ? sceneFar : ci);
        return ci;
    }

    // OT3-1048: the receivers' cascade blend (shadows_fragment.glsl unshadowedLightRatio). `xy` are
    // a fragment's coordinates in each cascade's map (0..1), `sample` what that cascade's compare
    // gives; inside (0,1) a cascade samples, and its inner region (5%..95%) takes a share that ramps
    // from 0 at its edge to 1 a band (kCascadeBlend of the map) further in; the rest passes on; what
    // nothing takes goes to the last cascade sampled. Returns the shadowing (1 = lit).
    constexpr double kCascadeBlend = 0.1;
    struct CascadeTap
    {
        double x, y, z;
        double sample;
    };
    inline double blendCascades(const std::vector<CascadeTap>& taps)
    {
        double remaining = 1.0, blended = 0.0, last = 1.0;
        for (const CascadeTap& t : taps)
        {
            if (remaining <= 0.0)
                break;
            if (!(t.x < 1.0 && t.y < 1.0 && t.x > 0.0 && t.y > 0.0))
                continue;
            last = t.sample;
            const double ex = std::min(t.x - 0.05, 0.95 - t.x), ey = std::min(t.y - 0.05, 0.95 - t.y);
            double w = std::min(ex, ey) / kCascadeBlend;
            w = w < 0.0 ? 0.0 : (w > 1.0 ? 1.0 : w);
            if (t.z >= 1.0 || t.z <= 0.0)
                w = 0.0;
            blended += remaining * w * last;
            remaining *= 1.0 - w;
        }
        return blended + remaining * last;
    }

    // ---- stable light basis (:1908) ---------------------------------------------------------

    struct Vec3
    {
        double x, y, z;
    };

    inline double dot(Vec3 a, Vec3 b)
    {
        return a.x * b.x + a.y * b.y + a.z * b.z;
    }

    inline Vec3 cross(Vec3 a, Vec3 b) // osg's operator^
    {
        return Vec3{ a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x };
    }

    inline Vec3 normalize(Vec3 v)
    {
        const double l = std::sqrt(dot(v, v));
        return l > 0.0 ? Vec3{ v.x / l, v.y / l, v.z / l } : v;
    }

    // lightSide from a FIXED axis of the world (square to the light's path: north for the sun; finding 2167), so the shadow raster axes do not turn with the camera.
    // Independent of the view by construction: there is no camera argument.
    inline Vec3 stableLightSide(Vec3 lightDir, Vec3 beside = Vec3{ 0.0, 1.0, 0.0 })
    {
        if (std::abs(dot(lightDir, beside)) > 0.99) // light along it: level, from north or south
            beside = Vec3{ 0.0, 0.0, 1.0 };
        return normalize(cross(lightDir, beside));
    }

    // ---- fixed-size ortho + texel snap (:2762 cascade crop) -----------------------------------
    // OT3-1415 moved the BASE ortho out of this mirror: mwshadowtechnique.cpp now calls
    // openmw/components/sceneutil/webshadowfit.hpp (bounding-sphere size, pow2, grow-only latch,
    // snap on the world-anchored light coordinate), host-tested by wasm-build/shadowfit-hosttest.
    // That header has no osg dependency and the cull runs on the CPU for both renderers, so WebGPU
    // draws the same base ortho as WebGL2. stabilise() below mirrors the cascade CROP only.

    // Power-of-two half extent: texel size does not follow the frustum box as the camera turns.
    inline double pow2Half(double half)
    {
        if (half <= 0.0)
            half = 1.0;
        return std::pow(2.0, std::ceil(std::log2(half)));
    }

    // The grow-only latch, keyed per view camera (base ortho) or per cascade camera (crop). The
    // source keeps these as function statics keyed by osg::Camera*; the key is opaque here.
    class HalfLatch
    {
    public:
        double apply(const void* key, double half)
        {
            double& stable = mMax[key];
            if (half < stable)
                half = stable;
            else
                stable = half;
            return half;
        }

        void clear() { mMax.clear(); }

    private:
        std::map<const void*, double> mMax;
    };

    inline double texelSize(double half, double mapRes)
    {
        if (mapRes < 1.0)
            mapRes = 1024.0;
        return (2.0 * half) / mapRes;
    }

    inline double snapToTexel(double c, double texel)
    {
        return texel > 0.0 ? std::floor(c / texel) * texel : c;
    }

    struct Square
    {
        double xMin, xMax, yMin, yMax;
        double half;
        double texel;
    };

    // The whole stabilisation step for a square base map that keeps its size: square the box, pow2 its half extent, latch it per
    // key, snap the centre to whole texels. The engine latches in units, for its base map does not keep its size (OT3-3500,
    // webshadowfit.hpp cropShare).
    inline Square stabilise(
        double xMin, double xMax, double yMin, double yMax, double mapRes, HalfLatch& latch, const void* key)
    {
        double cx = 0.5 * (xMin + xMax);
        double cy = 0.5 * (yMin + yMax);
        double half = 0.5 * (xMax - xMin > yMax - yMin ? xMax - xMin : yMax - yMin);
        half = pow2Half(half);
        half = latch.apply(key, half);
        const double texel = texelSize(half, mapRes);
        cx = snapToTexel(cx, texel);
        cy = snapToTexel(cy, texel);
        return Square{ cx - half, cx + half, cy - half, cy + half, half, texel };
    }

    // ---- the shadow map format (:557) --------------------------------------------------------

    // GL internal formats an osg::Texture can carry for depth (glext values).
    constexpr std::uint32_t GL_DEPTH_COMPONENT = 0x1902;
    constexpr std::uint32_t GL_DEPTH_COMPONENT16 = 0x81A5;
    constexpr std::uint32_t GL_DEPTH_COMPONENT24 = 0x81A6;
    constexpr std::uint32_t GL_DEPTH_COMPONENT32F = 0x8CAC;
    constexpr std::uint32_t GL_DEPTH24_STENCIL8 = 0x88F0;
    constexpr std::uint32_t GL_DEPTH32F_STENCIL8 = 0x8CAD;

    // The WebGPU depth formats we use (mapped to WGPUTextureFormat in the .cpp).
    enum class DepthFormat
    {
        None, // not a depth format
        Depth16Unorm,
        Depth32Float,
        Depth24PlusStencil8,
        Depth32FloatStencil8,
    };

    // The WebGPU format for an osg depth texture. Depth without stencil is always depth32float:
    // it is core, comparison-sampleable, and what reversed-Z needs (DepthConvention below). The
    // WebGL2 sized-format fix (GL_DEPTH_COMPONENT24, :557) and the unsized desktop one both land
    // here. depth32float-stencil8 is an optional feature; without it, depth24plus-stencil8.
    inline DepthFormat depthFormatFor(std::uint32_t glInternalFormat, bool haveDepth32FloatStencil8)
    {
        switch (glInternalFormat)
        {
            case GL_DEPTH_COMPONENT:
            case GL_DEPTH_COMPONENT24:
            case GL_DEPTH_COMPONENT32F:
                return DepthFormat::Depth32Float;
            case GL_DEPTH_COMPONENT16:
                return DepthFormat::Depth16Unorm;
            case GL_DEPTH24_STENCIL8:
                return DepthFormat::Depth24PlusStencil8;
            case GL_DEPTH32F_STENCIL8:
                return haveDepth32FloatStencil8 ? DepthFormat::Depth32FloatStencil8 : DepthFormat::Depth24PlusStencil8;
            default:
                return DepthFormat::None;
        }
    }

    inline int bytesPerTexel(DepthFormat f)
    {
        switch (f)
        {
            case DepthFormat::Depth16Unorm:
                return 2;
            case DepthFormat::Depth32Float:
            case DepthFormat::Depth24PlusStencil8: // implementation-defined; 4 on D3D12/Vulkan/Metal
                return 4;
            case DepthFormat::Depth32FloatStencil8:
                return 8; // 5 rounded up by every backend we know of
            default:
                return 0;
        }
    }

    // Shadow map memory: one res x res depth map per cascade per shadowed view (main,
    // water reflection, local map each have their own ViewDependentData in OSG). WebGL2 stores
    // GL_DEPTH_COMPONENT24 in 4 bytes per texel (24 + 8 padding) on every driver ANGLE targets;
    // WebGPU uses the same layout as one 2D array per view, depth32float, also 4 bytes. So the
    // WebGPU number equals the WebGL2 one by construction (the acceptance: "no larger").
    inline std::uint64_t shadowMapBytes(int res, int cascades, int views, DepthFormat f)
    {
        return std::uint64_t(res) * std::uint64_t(res) * std::uint64_t(cascades) * std::uint64_t(views)
            * std::uint64_t(bytesPerTexel(f));
    }

    inline std::uint64_t shadowMapBytesWebGL2(int res, int cascades, int views)
    {
        return std::uint64_t(res) * std::uint64_t(res) * std::uint64_t(cascades) * std::uint64_t(views) * 4u;
    }

    // ---- depth convention, and the reversed-Z decision ------------------------------------------

    // WebGPU clip space has z in [0, w] where GL has [-w, w]. Every projection OSG builds is a GL
    // one, so the backend (WG6) remaps it once, in double, on the CPU (remapGlProjection below).
    // Reversed-Z would additionally map near to 1 and far to 0.
    //
    // CORRECTION (OT3-922, 2026-11-24): the premise below is wrong in the browser. The ENGINE runs
    // reverse-Z there (Chrome's WebGL2 has EXT_clip_control), so the baked modules are the
    // @reverseZ 1 sources (OT3-248), the scene projections are already reversed [0, w] under
    // ClipControl ZERO_TO_ONE, AutoDepth applies mirrored compares and the camera clears to 0.
    // The bridge mirrors GL per draw (remapGlProjectionForClip, scene_logic appliedDepthFunction,
    // the camera's clear value) instead of imposing a convention; PassConvention::reversedZ (a
    // bridge-imposed reverse on top of GL) stays off. Shadow casting keeps GL's standard Z
    // (ClipControl NEGATIVE_ONE_TO_ONE, plain osg::Depth). The text below is the original record.
    //
    // DECISION (WG9, 2026-11-24, recorded in docs/WEBGPU.md): reversed-Z is NOT ADOPTED. Every
    // WebGPU pass, the canvas included, uses standard Z (depth32float, clear 1, the GL compares
    // unchanged); shadow maps likewise. It was adopted on paper (2026-11-16) and is not safe with
    // the shaders the WG5 bake translates: they are the WebGL sources with @reverseZ 0 (the module
    // key is the hash of that source), and those read clip depth as GL depth:
    //   - getLinearDepth(gl_Position.z, viewPos.z) returns gl_Position.z itself (lib/view/depth.glsl),
    //     the `linearDepth` varying of terrain, groundcover, water and objects that drives fog
    //     (applyFogAtDist) and the shadow fade (unshadowedLightRatio vs maximumShadowMapDistance).
    //     Remapped standard, that z is f(d - n)/(f - n), within one near-plane distance of GL's;
    //     remapped reversed it is n(f - d)/(f - n), about the near plane everywhere: no fog, and
    //     shadows past their fade distance.
    //   - water.frag linearizeDepth(gl_FragCoord.z) and the distortion compare of gl_FragCoord.z
    //     with opaqueDepthTex assume GL window depth.
    // Adopting it needs a second, @reverseZ 1 corpus with its own module keys; the precision
    // evidence for that day stays in the host test (with near 1 and far 2^17, at 0.9 far float32
    // standard Z separates ~710 units, reversed ~0.12). Standard Z on depth32float is what WebGL2
    // has today (24-bit unorm: the same 2^-24 step near 1), so not adopting it loses nothing
    // against the WebGL2 path.
    struct DepthConvention
    {
        bool reversed;
        double clearDepth;     // 0 reversed, 1 standard
        bool greaterPasses;    // compare greater-equal (reversed) or less-equal (standard)
    };

    inline DepthConvention sceneDepthConvention()
    {
        return DepthConvention{ false, 1.0, false };
    }

    inline DepthConvention shadowDepthConvention()
    {
        return DepthConvention{ false, 1.0, false };
    }

    // OSG matrices are row-vector (v' = v * M): clip.z = sum_i v_i * m[i*4 + 2], clip.w uses
    // column 3. Rewrite column 2 so z lands in [0, w] (standard) or [w, 0] (reversed).
    inline void remapGlProjection(double m[16], bool reversed)
    {
        for (int i = 0; i < 4; ++i)
        {
            const double z = m[i * 4 + 2];
            const double w = m[i * 4 + 3];
            m[i * 4 + 2] = reversed ? 0.5 * (w - z) : 0.5 * (z + w);
        }
    }

    // OT3-922: the projection as GL used it for one draw. The engine itself chooses reverse-Z
    // whenever the GL context offers clip control, which Chrome's WebGL2 does (EXT_clip_control):
    // renderingmanager.cpp puts osg::ClipControl(LOWER_LEFT, ZERO_TO_ONE) on the scene root and
    // builds reversed projections (depth.cpp getReversedZProjectionMatrixAs*), which already put z
    // in [0, w] (near 1, far 0) as WebGPU wants: left as they are. A draw under the default
    // NEGATIVE_ONE_TO_ONE (the shadow casting state sets it explicitly; the GUI and anything
    // outside the scene root inherit it) gets the standard remap.
    inline void remapGlProjectionForClip(double m[16], bool zeroToOne)
    {
        if (!zeroToOne)
            remapGlProjection(m, false);
    }

    // osg::Matrixd::makePerspective / makeFrustum, row-vector layout, for tests and for the
    // backend's sanity checks.
    inline void glPerspective(double m[16], double fovyDeg, double aspect, double n, double f)
    {
        const double t = 1.0 / std::tan(fovyDeg * 3.14159265358979323846 / 360.0);
        for (int i = 0; i < 16; ++i)
            m[i] = 0.0;
        m[0] = t / aspect;
        m[5] = t;
        m[10] = -(f + n) / (f - n);
        m[11] = -1.0;
        m[14] = -2.0 * f * n / (f - n);
    }

    // NDC depth (z/w) of a point at view distance d (eye space z = -d) under a remapped matrix,
    // as the GPU would store it: computed in double, then rounded to float32.
    inline float storedDepth(const double m[16], double d)
    {
        const double z = -d * m[10] + m[14];
        const double w = -d * m[11] + m[15];
        return static_cast<float>(z / w);
    }

    // Smallest distance step at d that changes the stored float32 depth (searched, so it is what
    // the depth buffer really does, not a derivative estimate).
    inline double resolvableStep(const double m[16], double d)
    {
        const float base = storedDepth(m, d);
        double step = 1e-6 * (d > 1.0 ? d : 1.0);
        while (storedDepth(m, d + step) == base && step < d)
            step *= 1.25;
        return step;
    }

    // ---- cascades in one 2D array per shadowed view (WG9 on the WG6 path) ---------------------

    // OSG gives each cascade its own depth Texture2D (ShadowData::_texture, :546) and its own RTT
    // camera; the WebGPU path stores the cascades of one view as the layers of ONE depth32float
    // 2D array (ShadowMap, wg_shadows.cpp). A pass is a cascade pass when it renders only into a
    // square, shadow-compared depth render target (:561-567, :629).
    inline bool isCascadePass(bool depthIsRenderTarget, std::uint32_t depthInternalFormat,
        std::uint32_t shadowCompareFunc, std::size_t colourAttachments, std::uint32_t w, std::uint32_t h,
        std::uint32_t maxDimension = 8192)
    {
        // Larger than the device's maxTextureDimension2D (?shadowres=16384): left to the generic
        // render-target path, which clamps and logs.
        return depthIsRenderTarget && shadowCompareFunc != 0 && colourAttachments == 0 && w > 0 && w == h
            && w <= maxDimension && depthFormatFor(depthInternalFormat, false) == DepthFormat::Depth32Float;
    }

    constexpr int kMaxCascadeLayers = 8; // ShadowMap::layerViews

    struct CascadeSlot
    {
        int group = -1;
        int layer = -1;
    };

    // Which array (group) and layer each cascade texture lives in. Grouping is by pass order:
    // OSG draws a view's cascade cameras as consecutive pre-render stages (cascade order) before
    // that view's own pass, so consecutive cascade passes of one size form one array, and any
    // other pass ends the run. Grouping only decides memory layout: correctness needs a unique
    // (group, layer) per texture, which assign() guarantees whatever the order. An assignment
    // sticks across frames (the pass order repeats), so steady-state frames create nothing.
    class CascadeArrays
    {
    public:
        struct Group
        {
            int resolution = 0;
            std::uint32_t usedLayers = 0; // bit i: layer i holds a cascade
            bool live = false;
        };

        void beginFrame() { mRun = -1; }
        void otherPass() { mRun = -1; }

        // A cascade pass into `key` (square, `resolution` texels). The caller (re)creates the
        // group's texture when layersNeeded(group) exceeds what it has.
        CascadeSlot assign(const void* key, int resolution)
        {
            auto it = mSlots.find(key);
            if (it != mSlots.end())
            {
                if (mGroups[it->second.group].resolution == resolution)
                {
                    mRun = it->second.group;
                    return it->second;
                }
                forget(key); // the resolution setting changed: a new slot of the new size
            }
            int g = -1;
            if (mRun >= 0 && mGroups[mRun].resolution == resolution && freeLayer(mRun) >= 0)
                g = mRun;
            else
                g = newGroup(resolution);
            CascadeSlot s{ g, freeLayer(g) };
            mGroups[g].usedLayers |= 1u << s.layer;
            mSlots[key] = s;
            mRun = g;
            return s;
        }

        bool find(const void* key, CascadeSlot& out) const
        {
            auto it = mSlots.find(key);
            if (it == mSlots.end())
                return false;
            out = it->second;
            return true;
        }

        // The texture at `key` is gone. Returns the group it emptied (its array can be
        // destroyed), or -1.
        int forget(const void* key)
        {
            auto it = mSlots.find(key);
            if (it == mSlots.end())
                return -1;
            const CascadeSlot s = it->second;
            mSlots.erase(it);
            Group& g = mGroups[s.group];
            g.usedLayers &= ~(1u << s.layer);
            if (g.usedLayers != 0)
                return -1;
            g = Group{};
            if (mRun == s.group)
                mRun = -1;
            return s.group;
        }

        // Layers the group's array must have: one past its highest used layer.
        int layersNeeded(int group) const
        {
            int n = 0;
            for (int i = 0; i < kMaxCascadeLayers; ++i)
                if (mGroups[group].usedLayers & (1u << i))
                    n = i + 1;
            return n;
        }

        int cascadeCount(int group) const
        {
            int n = 0;
            for (int i = 0; i < kMaxCascadeLayers; ++i)
                n += (mGroups[group].usedLayers >> i) & 1u;
            return n;
        }

        int resolution(int group) const { return mGroups[group].resolution; }
        int groupCount() const { return static_cast<int>(mGroups.size()); }
        bool live(int group) const { return mGroups[group].live; }

    private:
        int freeLayer(int group) const
        {
            for (int i = 0; i < kMaxCascadeLayers; ++i)
                if (!(mGroups[group].usedLayers & (1u << i)))
                    return i;
            return -1;
        }

        int newGroup(int resolution)
        {
            for (std::size_t i = 0; i < mGroups.size(); ++i)
                if (!mGroups[i].live)
                {
                    mGroups[i] = Group{ resolution, 0u, true };
                    return static_cast<int>(i);
                }
            mGroups.push_back(Group{ resolution, 0u, true });
            return static_cast<int>(mGroups.size()) - 1;
        }

        std::map<const void*, CascadeSlot> mSlots;
        std::vector<Group> mGroups;
        int mRun = -1;
    };

    // ---- what a shadow sampler binding gets ---------------------------------------------------

    // What the draw's texture unit holds, as far as shadows care.
    enum class ShadowSource
    {
        Missing,    // nothing bound at the unit
        Unrendered, // a cascade texture no pass has drawn into yet
        Cascade,    // a cascade texture with a slot in a CascadeArrays group
        Image,      // an image-backed texture: ShadowManager's fake map (1x1 DEPTH_COMPONENT32F,
                    // compare ALWAYS, shadow.cpp:100) or MWShadowTechnique's fallback (RGBA, ALWAYS)
    };
    // The declaration the WG5 sidecar gives the binding (`texture g b unit 2d|2darray depth|...`).
    enum class ShadowDecl
    {
        Depth2D,          // texture_depth_2d: the straight translation of sampler2DShadow
        Depth2DArray,     // texture_depth_2d_array
        Unfilterable2D,   // texture_2d<f32> read through a non-filtering sampler (depth as float)
        Other,            // anything else (a filterable float texture, a cube...)
    };
    enum class ShadowView
    {
        Layer,        // ShadowMap::layerViews[slot.layer]
        Array,        // ShadowMap::arrayView
        DefaultDepth, // the scene's 1x1 depth default of the declared dimension
        Reject,       // not bindable as declared: the scene's default for the declaration, counted
    };
    struct ShadowBinding
    {
        ShadowView view = ShadowView::Reject;
        // The comparison sampler's GL compare function (0: the binding has no comparison sampler).
        std::uint32_t compare = 0;
    };

    constexpr std::uint32_t kGlLequal = 0x0203;
    constexpr std::uint32_t kGlAlways = 0x0207;

    // GL samples an unrendered/missing shadow unit as undefined (in practice 0: shadowed); on
    // WebGPU these read "lit" (compare ALWAYS) so a frame before the first cascade pass, or a
    // view without shadows, never goes black. An image source keeps its own compare: both fakes
    // say ALWAYS, which the WebGL2 path also obeys (the fake map's +inf texel passes anyway).
    inline ShadowBinding planShadowBinding(ShadowSource src, ShadowDecl decl, std::uint32_t srcCompare)
    {
        const std::uint32_t compare = srcCompare ? srcCompare : kGlLequal;
        switch (decl)
        {
            case ShadowDecl::Depth2D:
            case ShadowDecl::Depth2DArray:
                if (src == ShadowSource::Cascade)
                    return { decl == ShadowDecl::Depth2D ? ShadowView::Layer : ShadowView::Array, compare };
                if (src == ShadowSource::Image)
                    return { ShadowView::DefaultDepth, srcCompare ? srcCompare : kGlAlways };
                return { ShadowView::DefaultDepth, kGlAlways };
            case ShadowDecl::Unfilterable2D:
                // depth32float binds as unfilterable-float (a 2D view of one layer).
                return { src == ShadowSource::Cascade ? ShadowView::Layer : ShadowView::Reject, 0 };
            default:
                return { ShadowView::Reject, 0 };
        }
    }

    // ---- memory -------------------------------------------------------------------------------

    // Bytes of the cascade arrays as created (sum over groups of res^2 x layers x 4) next to the
    // WebGL2 figure for the same cascades (one GL_DEPTH_COMPONENT24 Texture2D each, 4 bytes per
    // texel). Equal unless a group carries a hole (a forgotten middle cascade).
    struct ShadowMemory
    {
        std::uint64_t webgpuBytes = 0;
        std::uint64_t webgl2Bytes = 0;
        int arrays = 0;
        int cascades = 0;
    };

    inline ShadowMemory shadowMemory(const CascadeArrays& a)
    {
        ShadowMemory m;
        for (int g = 0; g < a.groupCount(); ++g)
        {
            if (!a.live(g))
                continue;
            const int layers = a.layersNeeded(g);
            const int cascades = a.cascadeCount(g);
            const std::uint64_t res = static_cast<std::uint64_t>(a.resolution(g));
            m.webgpuBytes += shadowMapBytes(a.resolution(g), layers, 1, DepthFormat::Depth32Float);
            m.webgl2Bytes += res * res * 4u * static_cast<std::uint64_t>(cascades);
            ++m.arrays;
            m.cascades += cascades;
        }
        return m;
    }
}
