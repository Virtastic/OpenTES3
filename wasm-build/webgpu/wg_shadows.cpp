// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-251 (WG9): the WebGPU objects for shadows. Built ONLY with OMW_WEBGPU=1.
//
// What is here: the shadow map texture (one depth32float 2D array per shadowed view, one layer
// per cascade, with a 2D view per layer to render into and an array view to sample), the
// comparison sampler that matches the GL setup in mwshadowtechnique.cpp (linear, clamp to edge,
// shadow comparison on, less-equal), the depth-stencil state of the caster pass, the mapping of
// an osg depth format to a WebGPU one, and the WGSL sampling helpers.
//
// The WG6 backend calls these (2026-11-24, wgpu_scene.cpp "shadows"): a cascade RTT pass renders
// into ShadowMap::layerViews[layer] (CascadeArrays picks the array and layer), and a draw whose
// WG5 sidecar declares `texture ... 2d depth shadowTextureN` gets that layer view (`2darray`: the
// array view) with the comparison sampler below (planShadowBinding). The caster pipeline is the
// generic one: shadowcasting.vert/frag through the WG5 bake, its depth state from the caster
// state set as for any draw (casterDepthState states the same result for reference). The
// cull-side stabilisation needs nothing: it is CPU code in mwshadowtechnique.cpp that runs
// unchanged for either renderer (wg_shadows.hpp restates it for tests).
//
// Syntax-checked with em++ against emdawnwebgpu; never run (no OMW_WEBGPU=1 bake has drawn yet).

#include "wg_api.hpp"
#include "wg_conventions.hpp"
#include "wg_device.hpp"
#include "wg_shadows.hpp"
#include "wg_rtscope.hpp"

#include <cmath>
#include <cstdio>

namespace omw::wg::shadows
{
    WGPUTextureFormat toWgpu(DepthFormat f)
    {
        switch (f)
        {
            case DepthFormat::Depth16Unorm:
                return WGPUTextureFormat_Depth16Unorm;
            case DepthFormat::Depth32Float:
                return WGPUTextureFormat_Depth32Float;
            case DepthFormat::Depth24PlusStencil8:
                return WGPUTextureFormat_Depth24PlusStencil8;
            case DepthFormat::Depth32FloatStencil8:
                return WGPUTextureFormat_Depth32FloatStencil8;
            default:
                return WGPUTextureFormat_Undefined;
        }
    }

    // For the WG6 texture upload path: the format an osg::Texture with this GL internal format
    // gets on WebGPU (Undefined: not a depth format, use the colour mapping).
    WGPUTextureFormat depthFormatForGl(std::uint32_t glInternalFormat)
    {
        return toWgpu(depthFormatFor(glInternalFormat, hasFeature(WGPUFeatureName_Depth32FloatStencil8)));
    }

    // One per shadowed view (main, water reflection, local map), as OSG's ViewDependentData.
    // Returns false (and an empty map) when the device is not up or the request is out of range.
    bool createShadowMap(ShadowMap& out, int resolution, int cascades, const char* label)
    {
        out = ShadowMap{};
        WGPUDevice dev = device();
        if (dev == nullptr || resolution <= 0 || cascades <= 0 || cascades > 8)
            return false;

        WGPUTextureDescriptor td = {};
        td.label = WGPUStringView{ label, WGPU_STRLEN };
        td.usage = WGPUTextureUsage_RenderAttachment | WGPUTextureUsage_TextureBinding;
        td.dimension = WGPUTextureDimension_2D;
        td.size = WGPUExtent3D{ std::uint32_t(resolution), std::uint32_t(resolution), std::uint32_t(cascades) };
        td.format = WGPUTextureFormat_Depth32Float;
        td.mipLevelCount = 1;
        td.sampleCount = 1;
        out.texture = rtguard::createTarget(rtguard::Target::Shadow, nullptr, td); // OT3-1822: in error scopes
        if (out.texture == nullptr)
            return false;

        WGPUTextureViewDescriptor av = {};
        av.format = WGPUTextureFormat_Depth32Float;
        av.dimension = WGPUTextureViewDimension_2DArray;
        av.baseMipLevel = 0;
        av.mipLevelCount = 1;
        av.baseArrayLayer = 0;
        av.arrayLayerCount = std::uint32_t(cascades);
        av.aspect = WGPUTextureAspect_DepthOnly;
        out.arrayView = wgpuTextureCreateView(out.texture, &av);

        for (int i = 0; i < cascades; ++i)
        {
            WGPUTextureViewDescriptor lv = av;
            lv.dimension = WGPUTextureViewDimension_2D;
            lv.baseArrayLayer = std::uint32_t(i);
            lv.arrayLayerCount = 1;
            out.layerViews[i] = wgpuTextureCreateView(out.texture, &lv);
        }
        out.layers = cascades;
        out.resolution = resolution;
        std::printf("[gpu] shadow map %s: %dx%d x%d depth32float (%llu bytes)\n", label, resolution, resolution,
            cascades,
            static_cast<unsigned long long>(shadowMapBytes(resolution, cascades, 1, DepthFormat::Depth32Float)));
        return true;
    }

    void destroyShadowMap(ShadowMap& m)
    {
        for (int i = 0; i < m.layers; ++i)
            if (m.layerViews[i])
                wgpuTextureViewRelease(m.layerViews[i]);
        if (m.arrayView)
            wgpuTextureViewRelease(m.arrayView);
        if (m.texture)
        {
            wgpuTextureDestroy(m.texture);
            wgpuTextureRelease(m.texture);
        }
        m = ShadowMap{};
    }

    static_assert(kRttGlRowOrder, "the WGSL below assumes GL row order in RTTs (wg_conventions.hpp)");

    // GL: MIN/MAG LINEAR, CLAMP_TO_EDGE, setShadowComparison(true) with OSG's default LEQUAL.
    // Shadow maps keep standard Z (shadowDepthConvention), so the compare stays less-equal.
    // `compare` is the texture's own (ALWAYS for ShadowManager's fake map: always lit).
    WGPUSampler createShadowSampler(WGPUCompareFunction compare)
    {
        WGPUDevice dev = device();
        if (dev == nullptr)
            return nullptr;
        WGPUSamplerDescriptor sd = {};
        sd.label = WGPUStringView{ "omw-shadow-compare", WGPU_STRLEN };
        sd.addressModeU = WGPUAddressMode_ClampToEdge;
        sd.addressModeV = WGPUAddressMode_ClampToEdge;
        sd.addressModeW = WGPUAddressMode_ClampToEdge;
        sd.magFilter = WGPUFilterMode_Linear;
        sd.minFilter = WGPUFilterMode_Linear;
        sd.mipmapFilter = WGPUMipmapFilterMode_Nearest;
        sd.lodMinClamp = 0.0f;
        sd.lodMaxClamp = 32.0f;
        sd.compare = compare;
        sd.maxAnisotropy = 1;
        return wgpuDeviceCreateSampler(dev, &sd);
    }

    WGPUCompareFunction compareFor(const DepthConvention& c)
    {
        return c.greaterPasses ? WGPUCompareFunction_GreaterEqual : WGPUCompareFunction_LessEqual;
    }

    // Depth-stencil state of the caster pass. Polygon offset (OSG's PolygonOffset on the caster
    // state set, shadow.cpp) maps to depthBias / depthBiasSlopeScale.
    WGPUDepthStencilState casterDepthState(float polygonOffsetFactor, float polygonOffsetUnits)
    {
        WGPUDepthStencilState ds = {};
        ds.format = WGPUTextureFormat_Depth32Float;
        ds.depthWriteEnabled = WGPUOptionalBool_True;
        ds.depthCompare = compareFor(shadowDepthConvention());
        ds.stencilFront.compare = WGPUCompareFunction_Always;
        ds.stencilBack.compare = WGPUCompareFunction_Always;
        ds.stencilFront.failOp = ds.stencilFront.depthFailOp = ds.stencilFront.passOp = WGPUStencilOperation_Keep;
        ds.stencilBack = ds.stencilFront;
        ds.depthBias = static_cast<std::int32_t>(std::lround(polygonOffsetUnits)); // as derivePipelineState
        ds.depthBiasSlopeScale = polygonOffsetFactor;
        ds.depthBiasClamp = 0.0f;
        return ds;
    }

    // The depth state a bridge-imposed convention would give (sceneDepthConvention: none, so
    // standard). The scene passes themselves follow the engine per draw (OT3-922: reverse-Z in
    // the browser), not this; docs/WEBGPU.md WG9 item 5.
    WGPUCompareFunction sceneDepthCompare()
    {
        return compareFor(sceneDepthConvention());
    }

    float sceneDepthClear()
    {
        return static_cast<float>(sceneDepthConvention().clearDepth);
    }

    // WGSL helpers for the translated shadows_fragment.glsl. Registered with the WG5 module
    // registry under this name and prepended to the shader that samples shadows. Both binding
    // shapes are offered: the straight translation of N sampler2DShadow uniforms (one
    // texture_depth_2d each, ShadowMap::layerViews) and the array form (ShadowMap::arrayView).
    // textureSampleCompareLevel: no derivatives, so it is legal in non-uniform control flow (the
    // GLSL loops over cascades with a branch).
    const char* const kShadowSampleWgslName = "omw/shadows/sample";
    const char* const kShadowSampleWgsl = R"wgsl(
fn omw_shadow_in_range(c: vec3f) -> bool {
    return all(c.xy >= vec2f(0.0)) && all(c.xy <= vec2f(1.0)) && c.z <= 1.0;
}

// GL shadow coords: xy in [0,1], t = 0 at GL row 0. Under wg_conventions.hpp (RTTs rendered with
// clip y flipped, kRttGlRowOrder) the shadow map's rows are in GL order, so t is v unchanged.
// OMW_RTT_NATIVE_Y is the escape hatch if WG6 renders RTTs without the flip.
override OMW_RTT_NATIVE_Y: bool = false;
fn omw_shadow_uv(c: vec3f) -> vec2f {
    return select(c.xy, vec2f(c.x, 1.0 - c.y), OMW_RTT_NATIVE_Y);
}

fn omw_shadow_one(t: texture_depth_2d, s: sampler_comparison, c: vec4f) -> f32 {
    let p = c.xyz / c.w;
    if (!omw_shadow_in_range(p)) { return 1.0; }
    return textureSampleCompareLevel(t, s, omw_shadow_uv(p), p.z);
}

fn omw_shadow_layer(t: texture_depth_2d_array, s: sampler_comparison, layer: i32, c: vec4f) -> f32 {
    let p = c.xyz / c.w;
    if (!omw_shadow_in_range(p)) { return 1.0; }
    return textureSampleCompareLevel(t, s, omw_shadow_uv(p), layer, p.z);
}

// OT3-1065 SW2: the 4-tap form of omw_shadow_layer, matching shadows_fragment.glsl's cascade-0 branch
// under shadowPcfTaps == 4 (four compares at +-0.5 texel, averaged). texel = 1 / map resolution. The
// translated shaders get the same taps from the GLSL through the bake; this keeps the registry helper
// in step for hand-written WGSL.
fn omw_shadow_layer_pcf4(t: texture_depth_2d_array, s: sampler_comparison, layer: i32, c: vec4f, texel: f32) -> f32 {
    let p = c.xyz / c.w;
    if (!omw_shadow_in_range(p)) { return 1.0; }
    let uv = omw_shadow_uv(p);
    let o = 0.5 * texel;
    return 0.25 * (textureSampleCompareLevel(t, s, uv + vec2f(-o, -o), layer, p.z)
        + textureSampleCompareLevel(t, s, uv + vec2f(o, -o), layer, p.z)
        + textureSampleCompareLevel(t, s, uv + vec2f(-o, o), layer, p.z)
        + textureSampleCompareLevel(t, s, uv + vec2f(o, o), layer, p.z));
}
)wgsl";
}
