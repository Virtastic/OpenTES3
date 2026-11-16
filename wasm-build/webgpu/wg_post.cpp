// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
//
// OT3-252 (WG10): the WebGPU objects for post-processing. Built ONLY with OMW_WEBGPU=1.
//
// What is here: the per-frame post targets (scene colour, its multisampled attachment, the
// multisampled depth and its resolved copy, the optional normals target, the three ping-pong
// textures), the scene pass's attachment wiring with resolveTarget, the depth-resolve pass
// (texture_depth_multisampled_2d -> depth32float through frag_depth, nearest sample under the
// scene's depth convention), and the per-pass input/output lookup that follows planPingPong.
//
// What is NOT here (needs WG5 + WG6): compiling the omwfx techniques (components/fx/pass.cpp emits
// GLSL ES 3.00; the WG5 bake turns each shipped technique into WGSL, looked up by name) and the
// pipeline cache that makes HUD toggles live (a toggle changes `filtered`, so it changes the plan
// and the bind groups, never the targets: no reload). Gamma: the [Video] gamma slider stays the
// `adjustments` pass's uGamma on both renderers; the WebGPU surface is NOT given an -srgb view,
// because the GL path writes non-linear values to a non-sRGB framebuffer and an -srgb view would
// change the look.
//
// UNBUILT when written: the first OMW_WEBGPU=1 bake is its compile check.

#include "wg_device.hpp"
#include "wg_post.hpp"

#include <cstdint>
#include <cstdio>

namespace omw::wg::post
{
    struct PostTargets
    {
        int width = 0, height = 0; // scene size (render scale applied)
        MsaaPlan plan{ 1, false, DepthResolve::None, false };
        WGPUTextureFormat colourFormat = WGPUTextureFormat_RGBA8Unorm;
        WGPUTexture sceneColour = nullptr;    // single-sample, sampled by the first pass
        WGPUTexture sceneColourMs = nullptr;  // multisampled attachment (null when samples == 1)
        WGPUTexture depthMs = nullptr;        // multisampled depth (null when samples == 1)
        WGPUTexture depth = nullptr;          // single-sample depth, sampled as omw_SamplerDepth
        WGPUTexture normals = nullptr;        // omw_SamplerNormals (null unless plan.normalsTarget)
        WGPUTexture normalsMs = nullptr;
        WGPUTexture pingPong[3] = {};
    };

    namespace
    {
        WGPUTexture makeTexture(const char* label, int w, int h, WGPUTextureFormat fmt, std::uint32_t samples,
            WGPUTextureUsage usage)
        {
            WGPUTextureDescriptor td = {};
            td.label = WGPUStringView{ label, WGPU_STRLEN };
            td.usage = usage;
            td.dimension = WGPUTextureDimension_2D;
            td.size = WGPUExtent3D{ std::uint32_t(w), std::uint32_t(h), 1 };
            td.format = fmt;
            td.mipLevelCount = 1;
            td.sampleCount = samples;
            return wgpuDeviceCreateTexture(device(), &td);
        }

        void drop(WGPUTexture& t)
        {
            if (t)
            {
                wgpuTextureDestroy(t);
                wgpuTextureRelease(t);
                t = nullptr;
            }
        }

        const char* kDepthResolveWgsl = R"wgsl(
@group(0) @binding(0) var depthMs: texture_depth_multisampled_2d;

struct VsOut { @builtin(position) pos: vec4f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> VsOut {
    // One triangle that covers the target.
    let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    var o: VsOut;
    o.pos = vec4f(uv * 2.0 - 1.0, 0.0, 1.0);
    return o;
}

override NEAREST_IS_MAX: bool = false;

@fragment fn fs(@builtin(position) p: vec4f) -> @builtin(frag_depth) f32 {
    let c = vec2i(p.xy);
    let n = i32(textureNumSamples(depthMs));
    var d = textureLoad(depthMs, c, 0);
    for (var s = 1; s < n; s++) {
        let x = textureLoad(depthMs, c, s);
        d = select(min(d, x), max(d, x), NEAREST_IS_MAX);
    }
    return d;
}
)wgsl";

        WGPURenderPipeline gDepthResolve = nullptr;
        WGPUBindGroupLayout gDepthResolveLayout = nullptr;
        bool gDepthResolveMax = false;
    }

    void destroyPostTargets(PostTargets& t)
    {
        drop(t.sceneColour);
        drop(t.sceneColourMs);
        drop(t.depthMs);
        drop(t.depth);
        drop(t.normals);
        drop(t.normalsMs);
        for (WGPUTexture& p : t.pingPong)
            drop(p);
        t = PostTargets{};
    }

    // (Re)create the targets for a scene size and plan. Called where PostProcessor::resize and
    // createObjectsForFrame run on GL; not per frame.
    bool createPostTargets(PostTargets& t, int w, int h, const MsaaPlan& plan, WGPUTextureFormat colourFormat)
    {
        destroyPostTargets(t);
        if (device() == nullptr || w <= 0 || h <= 0)
            return false;
        t.width = w;
        t.height = h;
        t.plan = plan;
        t.colourFormat = colourFormat;
        const std::uint32_t ms = std::uint32_t(plan.sceneSamples);
        const WGPUTextureUsage sampledRT = WGPUTextureUsage_RenderAttachment | WGPUTextureUsage_TextureBinding;

        t.sceneColour = makeTexture("omw-pp-scene", w, h, colourFormat, 1, sampledRT | WGPUTextureUsage_CopySrc);
        t.depth = makeTexture("omw-pp-depth", w, h, WGPUTextureFormat_Depth32Float, 1, sampledRT);
        if (ms > 1)
        {
            t.sceneColourMs = makeTexture("omw-pp-scene-ms", w, h, colourFormat, ms, WGPUTextureUsage_RenderAttachment);
            // TextureBinding: the depth-resolve pass reads it as texture_depth_multisampled_2d.
            t.depthMs = makeTexture("omw-pp-depth-ms", w, h, WGPUTextureFormat_Depth32Float, ms, sampledRT);
        }
        if (plan.normalsTarget)
        {
            t.normals = makeTexture("omw-pp-normals", w, h, WGPUTextureFormat_RGBA8Unorm, 1, sampledRT);
            if (ms > 1)
                t.normalsMs
                    = makeTexture("omw-pp-normals-ms", w, h, WGPUTextureFormat_RGBA8Unorm, ms, WGPUTextureUsage_RenderAttachment);
        }
        for (int i = 0; i < 3; ++i)
            t.pingPong[i] = makeTexture("omw-pp-pingpong", w, h, colourFormat, 1, sampledRT);
        std::printf("[gpu] post targets %dx%d samples=%u normals=%d depthResolve=%d\n", w, h, ms,
            plan.normalsTarget ? 1 : 0, static_cast<int>(plan.depth));
        return true;
    }

    // Attachments of the scene pass. With MSAA the pass draws into the multisampled textures and
    // resolves colour/normals at the end of the pass (resolveTarget, storeOp Discard on the MS
    // texture); depth is stored and resolved by encodeDepthResolve afterwards.
    // Fills `views` (5 slots; release with releaseViews after the pass) and returns how many colour
    // attachments are used.
    std::size_t sceneAttachments(const PostTargets& t, WGPURenderPassColorAttachment colour[2],
        WGPURenderPassDepthStencilAttachment& depth, WGPUTextureView views[5], float depthClear)
    {
        const bool ms = t.plan.sceneSamples > 1;
        views[0] = wgpuTextureCreateView(ms ? t.sceneColourMs : t.sceneColour, nullptr);
        views[1] = ms ? wgpuTextureCreateView(t.sceneColour, nullptr) : nullptr;
        views[2] = wgpuTextureCreateView(ms ? t.depthMs : t.depth, nullptr);
        views[3] = t.normals ? wgpuTextureCreateView(ms ? t.normalsMs : t.normals, nullptr) : nullptr;
        views[4] = (t.normals && ms) ? wgpuTextureCreateView(t.normals, nullptr) : nullptr;

        std::size_t n = 0;
        colour[n] = WGPURenderPassColorAttachment{};
        colour[n].view = views[0];
        colour[n].resolveTarget = views[1];
        colour[n].depthSlice = WGPU_DEPTH_SLICE_UNDEFINED;
        colour[n].loadOp = WGPULoadOp_Clear;
        colour[n].storeOp = ms ? WGPUStoreOp_Discard : WGPUStoreOp_Store;
        colour[n].clearValue = WGPUColor{ 0.0, 0.0, 0.0, 1.0 };
        ++n;
        if (views[3])
        {
            colour[n] = colour[0];
            colour[n].view = views[3];
            colour[n].resolveTarget = views[4];
            colour[n].clearValue = WGPUColor{ 0.5, 0.5, 1.0, 1.0 }; // a flat normal
            ++n;
        }

        depth = WGPURenderPassDepthStencilAttachment{};
        depth.view = views[2];
        depth.depthLoadOp = WGPULoadOp_Clear;
        depth.depthStoreOp = WGPUStoreOp_Store; // read by the resolve or by post directly
        depth.depthClearValue = depthClear;
        depth.depthReadOnly = false;
        depth.stencilLoadOp = WGPULoadOp_Undefined;
        depth.stencilStoreOp = WGPUStoreOp_Undefined;
        return n;
    }

    void releaseViews(WGPUTextureView views[5])
    {
        for (int i = 0; i < 5; ++i)
            if (views[i])
            {
                wgpuTextureViewRelease(views[i]);
                views[i] = nullptr;
            }
    }

    namespace
    {
        bool ensureDepthResolvePipeline(bool nearestIsMax)
        {
            if (gDepthResolve && gDepthResolveMax == nearestIsMax)
                return true;
            if (gDepthResolve)
            {
                wgpuRenderPipelineRelease(gDepthResolve);
                gDepthResolve = nullptr;
            }
            WGPUDevice dev = device();
            if (dev == nullptr)
                return false;

            WGPUShaderSourceWGSL src = {};
            src.chain.sType = WGPUSType_ShaderSourceWGSL;
            src.code = WGPUStringView{ kDepthResolveWgsl, WGPU_STRLEN };
            WGPUShaderModuleDescriptor smd = {};
            smd.nextInChain = &src.chain;
            smd.label = WGPUStringView{ "omw-depth-resolve", WGPU_STRLEN };
            WGPUShaderModule mod = wgpuDeviceCreateShaderModule(dev, &smd);

            if (!gDepthResolveLayout)
            {
                WGPUBindGroupLayoutEntry e = {};
                e.binding = 0;
                e.visibility = WGPUShaderStage_Fragment;
                e.texture.sampleType = WGPUTextureSampleType_Depth;
                e.texture.viewDimension = WGPUTextureViewDimension_2D;
                e.texture.multisampled = true;
                WGPUBindGroupLayoutDescriptor bld = {};
                bld.entryCount = 1;
                bld.entries = &e;
                gDepthResolveLayout = wgpuDeviceCreateBindGroupLayout(dev, &bld);
            }
            WGPUPipelineLayoutDescriptor pld = {};
            pld.bindGroupLayoutCount = 1;
            pld.bindGroupLayouts = &gDepthResolveLayout;
            WGPUPipelineLayout layout = wgpuDeviceCreatePipelineLayout(dev, &pld);

            WGPUConstantEntry k = {};
            k.key = WGPUStringView{ "NEAREST_IS_MAX", WGPU_STRLEN };
            k.value = nearestIsMax ? 1.0 : 0.0;

            WGPUFragmentState fs = {};
            fs.module = mod;
            fs.entryPoint = WGPUStringView{ "fs", WGPU_STRLEN };
            fs.constantCount = 1;
            fs.constants = &k;
            fs.targetCount = 0;

            WGPUDepthStencilState ds = {};
            ds.format = WGPUTextureFormat_Depth32Float;
            ds.depthWriteEnabled = WGPUOptionalBool_True;
            ds.depthCompare = WGPUCompareFunction_Always;
            ds.stencilFront.compare = ds.stencilBack.compare = WGPUCompareFunction_Always;
            ds.stencilFront.failOp = ds.stencilFront.depthFailOp = ds.stencilFront.passOp = WGPUStencilOperation_Keep;
            ds.stencilBack = ds.stencilFront;

            WGPURenderPipelineDescriptor rpd = {};
            rpd.label = WGPUStringView{ "omw-depth-resolve", WGPU_STRLEN };
            rpd.layout = layout;
            rpd.vertex.module = mod;
            rpd.vertex.entryPoint = WGPUStringView{ "vs", WGPU_STRLEN };
            rpd.primitive.topology = WGPUPrimitiveTopology_TriangleList;
            rpd.primitive.cullMode = WGPUCullMode_None;
            rpd.depthStencil = &ds;
            rpd.multisample.count = 1;
            rpd.multisample.mask = 0xFFFFFFFFu;
            rpd.fragment = &fs;
            gDepthResolve = wgpuDeviceCreateRenderPipeline(dev, &rpd);
            gDepthResolveMax = nearestIsMax;

            wgpuPipelineLayoutRelease(layout);
            wgpuShaderModuleRelease(mod);
            return gDepthResolve != nullptr;
        }
    }

    // After the scene pass, before the first post pass: multisampled depth -> t.depth.
    void encodeDepthResolve(WGPUCommandEncoder enc, const PostTargets& t)
    {
        if (t.plan.depth == DepthResolve::None || !t.depthMs)
            return;
        if (!ensureDepthResolvePipeline(t.plan.depth == DepthResolve::NearestMax))
            return;

        WGPUTextureView src = wgpuTextureCreateView(t.depthMs, nullptr);
        WGPUTextureView dst = wgpuTextureCreateView(t.depth, nullptr);
        WGPUBindGroupEntry be = {};
        be.binding = 0;
        be.textureView = src;
        WGPUBindGroupDescriptor bgd = {};
        bgd.layout = gDepthResolveLayout;
        bgd.entryCount = 1;
        bgd.entries = &be;
        WGPUBindGroup bg = wgpuDeviceCreateBindGroup(device(), &bgd);

        WGPURenderPassDepthStencilAttachment da = {};
        da.view = dst;
        da.depthLoadOp = WGPULoadOp_Clear;
        da.depthStoreOp = WGPUStoreOp_Store;
        da.depthClearValue = 0.0f;
        da.stencilLoadOp = WGPULoadOp_Undefined;
        da.stencilStoreOp = WGPUStoreOp_Undefined;
        WGPURenderPassDescriptor rp = {};
        rp.label = WGPUStringView{ "omw-depth-resolve", WGPU_STRLEN };
        rp.colorAttachmentCount = 0;
        rp.depthStencilAttachment = &da;
        WGPURenderPassEncoder pass = wgpuCommandEncoderBeginRenderPass(enc, &rp);
        wgpuRenderPassEncoderSetPipeline(pass, gDepthResolve);
        wgpuRenderPassEncoderSetBindGroup(pass, 0, bg, 0, nullptr);
        wgpuRenderPassEncoderDraw(pass, 3, 1, 0, 0);
        wgpuRenderPassEncoderEnd(pass);
        wgpuRenderPassEncoderRelease(pass);

        wgpuBindGroupRelease(bg);
        wgpuTextureViewRelease(src);
        wgpuTextureViewRelease(dst);
    }

    // The texture behind a planPingPong slot (Scene / PingPong0-2). Canvas is the surface texture
    // of the frame and OwnRenderTarget the pass's omwfx render target; the caller supplies those.
    WGPUTexture textureFor(const PostTargets& t, int target)
    {
        if (target == Scene)
            return t.sceneColour;
        if (target >= PingPong0 && target <= PingPong2)
            return t.pingPong[target];
        return nullptr;
    }
}
