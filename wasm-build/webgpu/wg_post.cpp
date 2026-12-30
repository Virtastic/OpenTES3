// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-252 (WG10): the WebGPU objects for post-processing. Built ONLY with OMW_WEBGPU=1.
//
// What is here: the per-frame post targets (scene colour, its multisampled attachment, the
// multisampled depth and its resolved copy, the optional normals target, the three ping-pong
// textures), the scene pass's attachment wiring with resolveTarget, the depth-resolve pass
// (texture_depth_multisampled_2d -> depth32float through frag_depth, nearest sample under the
// scene's depth convention), and the per-pass input/output lookup that follows planPingPong.
//
// Also the copy of the scene to the canvas (encodeBlit): PingPongCanvas's fallback when
// post-processing is off or every technique is masked, and the safety net when an omwfx module is
// missing. It is hand-written WGSL (no WG5 module), so the frame always shows the scene.
//
// The omwfx passes themselves are recorded by the bridge (osg/osg_wgpu_bridge.cpp
// recordPostCanvas) as ordinary scene draws with the WG5-baked modules into the targets created
// here (Scene::postTexture), so the pipeline cache keeps HUD toggles live: a toggle changes the
// plan, never the targets. Gamma: the [Video] gamma slider stays the `adjustments` pass's uGamma
// on both renderers; the WebGPU surface is NOT given an -srgb view, because the GL path writes
// non-linear values to a non-sRGB framebuffer and an -srgb view would change the look.
//
// UNBUILT when written: the first OMW_WEBGPU=1 bake is its compile check.

#include "wg_api.hpp"
#include "wg_device.hpp"
#include "wg_post.hpp"
#include "wg_rtscope.hpp"

#include <cstdint>
#include <cstdio>

namespace omw::wg::post
{
    namespace
    {
        // OT3-1822: made inside error scopes; one that fails lowers the graphics (wg_rtguard.hpp).
        WGPUTexture makeTexture(rtguard::Target target, const char* label, int w, int h, WGPUTextureFormat fmt, std::uint32_t samples,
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
            return rtguard::createTarget(target, nullptr, td);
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
        drop(t.opaqueDepth);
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

        t.sceneColour = makeTexture(rtguard::Target::PostScene, "omw-pp-scene", w, h, colourFormat, 1, sampledRT | WGPUTextureUsage_CopySrc);
        // CopySrc: OT3-984's opaque depth is a copy of it (encodeOpaqueDepth, single-sample scene).
        t.depth = makeTexture(
            rtguard::Target::PostScene, "omw-pp-depth", w, h, WGPUTextureFormat_Depth32Float, 1, sampledRT | WGPUTextureUsage_CopySrc);
        if (ms > 1)
        {
            t.sceneColourMs = makeTexture(rtguard::Target::PostMsaa, "omw-pp-scene-ms", w, h, colourFormat, ms, WGPUTextureUsage_RenderAttachment);
            // TextureBinding: the depth-resolve pass reads it as texture_depth_multisampled_2d.
            t.depthMs = makeTexture(rtguard::Target::PostMsaa, "omw-pp-depth-ms", w, h, WGPUTextureFormat_Depth32Float, ms, sampledRT);
        }
        if (plan.normalsTarget)
        {
            t.normals = makeTexture(rtguard::Target::PostScene, "omw-pp-normals", w, h, WGPUTextureFormat_RGBA8Unorm, 1, sampledRT);
            if (ms > 1)
                t.normalsMs
                    = makeTexture(rtguard::Target::PostMsaa, "omw-pp-normals-ms", w, h, WGPUTextureFormat_RGBA8Unorm, ms,
                        WGPUTextureUsage_RenderAttachment);
        }
        // The three ping-pong textures: createPingPong, when the chain first draws into one (OT3-3639).
        std::printf("[gpu] post targets %dx%d samples=%u normals=%d depthResolve=%d\n", w, h, ms,
            plan.normalsTarget ? 1 : 0, static_cast<int>(plan.depth));
        return true;
    }

    void createPingPong(PostTargets& t, int i)
    {
        t.pingPong[i] = makeTexture(rtguard::Target::PostPingPong, "omw-pp-pingpong", t.width, t.height, t.colourFormat, 1,
            WGPUTextureUsage_RenderAttachment | WGPUTextureUsage_TextureBinding);
        std::printf("[gpu] post work picture %d made, %dx%d\n", i, t.width, t.height);
    }

    // Attachments of the scene pass (scenePassOps decides load/store). With MSAA the pass draws
    // into the multisampled textures and resolves colour/normals at the end of every segment
    // (resolveTarget; the multisampled colour is stored so a segment reopened after a compute
    // dispatch continues it); depth is stored and resolved by encodeDepthResolve afterwards.
    // Fills `views` (5 slots; release with releaseViews once the pass has begun) and returns how
    // many colour attachments are used.
    std::size_t sceneAttachments(const PostTargets& t, const ScenePassOps& ops, const float clearRGBA[4], float depthClear,
        WGPURenderPassColorAttachment colour[2], WGPURenderPassDepthStencilAttachment& depth, WGPUTextureView views[5])
    {
        const bool ms = ops.multisampled && t.sceneColourMs && t.depthMs;
        views[0] = wgpuTextureCreateView(ms ? t.sceneColourMs : t.sceneColour, nullptr);
        views[1] = ms && ops.resolveColour ? wgpuTextureCreateView(t.sceneColour, nullptr) : nullptr;
        views[2] = wgpuTextureCreateView(ms ? t.depthMs : t.depth, nullptr);
        views[3] = t.normals ? wgpuTextureCreateView(ms && t.normalsMs ? t.normalsMs : t.normals, nullptr) : nullptr;
        views[4] = (t.normals && ms && t.normalsMs) ? wgpuTextureCreateView(t.normals, nullptr) : nullptr;

        std::size_t n = 0;
        colour[n] = WGPURenderPassColorAttachment{};
        colour[n].view = views[0];
        colour[n].resolveTarget = views[1];
        colour[n].depthSlice = WGPU_DEPTH_SLICE_UNDEFINED;
        colour[n].loadOp = ops.colourClear ? WGPULoadOp_Clear : WGPULoadOp_Load;
        colour[n].storeOp = (!ms || ops.storeMsColour) ? WGPUStoreOp_Store : WGPUStoreOp_Discard;
        colour[n].clearValue = WGPUColor{ clearRGBA[0], clearRGBA[1], clearRGBA[2], clearRGBA[3] };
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
        depth.depthLoadOp = ops.depthClear ? WGPULoadOp_Clear : WGPULoadOp_Load;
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

    namespace
    {
        // The depth-resolve pass: multisampled depth `from` -> single-sample depth32float `to`.
        bool encodeResolveInto(WGPUCommandEncoder enc, WGPUTexture from, WGPUTexture to, bool nearestIsMax)
        {
            if (!from || !to || !ensureDepthResolvePipeline(nearestIsMax))
                return false;
            WGPUTextureView src = wgpuTextureCreateView(from, nullptr);
            WGPUTextureView dst = wgpuTextureCreateView(to, nullptr);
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
            return true;
        }
    }

    // After the scene pass, before the first post pass: multisampled depth -> t.depth.
    void encodeDepthResolve(WGPUCommandEncoder enc, const PostTargets& t)
    {
        if (t.plan.depth == DepthResolve::None || !t.depthMs)
            return;
        encodeResolveInto(enc, t.depthMs, t.depth, t.plan.depth == DepthResolve::NearestMax);
    }

    // OT3-984: the scene's depth so far -> t.opaqueDepth (GL: TransparentDepthBinCallback's blit into
    // Tex_OpaqueDepth before the transparent bin), between two segments of the scene pass (the
    // caller ends it and reopens it with loads; the depth attachment is always stored). The texture
    // is created here on first use, at the targets' size. opaqueDepthWrite picks a whole-texture
    // copy (single-sample) or the nearest-sample resolve (MSAA). False: nothing written.
    bool encodeOpaqueDepth(WGPUCommandEncoder enc, PostTargets& t)
    {
        if (!enc || device() == nullptr || t.width <= 0 || t.height <= 0)
            return false;
        const OpaqueDepthWrite how = opaqueDepthWrite(t.plan, t.depth != nullptr, t.depthMs != nullptr);
        if (how == OpaqueDepthWrite::None)
            return false;
        if (!t.opaqueDepth)
        {
            t.opaqueDepth = makeTexture(rtguard::Target::OpaqueDepth, "omw-pp-opaque-depth", t.width, t.height, WGPUTextureFormat_Depth32Float, 1,
                WGPUTextureUsage_TextureBinding | WGPUTextureUsage_CopyDst | WGPUTextureUsage_RenderAttachment);
            if (!t.opaqueDepth)
                return false;
            std::printf("[gpu] opaque depth %dx%d (%s)\n", t.width, t.height,
                how == OpaqueDepthWrite::Copy ? "copy" : "msaa resolve");
        }
        if (how == OpaqueDepthWrite::Resolve)
            return encodeResolveInto(enc, t.depthMs, t.opaqueDepth, opaqueDepthNearestIsMax(t.plan));
        WGPUTexelCopyTextureInfo src = {};
        src.texture = t.depth;
        src.mipLevel = 0;
        src.origin = WGPUOrigin3D{ 0, 0, 0 };
        src.aspect = WGPUTextureAspect_All; // a depth copy is always the whole subresource, all aspects
        WGPUTexelCopyTextureInfo dst = src;
        dst.texture = t.opaqueDepth;
        const WGPUExtent3D size{ std::uint32_t(t.width), std::uint32_t(t.height), 1 };
        wgpuCommandEncoderCopyTextureToTexture(enc, &src, &dst, &size);
        return true;
    }

    namespace
    {
        const char* kBlitWgsl = R"wgsl(
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;

struct VsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> VsOut {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
    var o: VsOut;
    o.pos = vec4f(p, 0.0, 1.0);
    // The scene texture is in GL row order (row 0 = the bottom, wg_conventions.hpp) and the canvas
    // is native (row 0 = the top): clip y -1, the bottom of the canvas, reads v = 0, row 0.
    o.uv = p * 0.5 + 0.5;
    return o;
}

@fragment fn fs(v: VsOut) -> @location(0) vec4f {
    return textureSample(src, smp, v.uv);
}
)wgsl";

        struct BlitPipeline
        {
            WGPUTextureFormat format = WGPUTextureFormat_Undefined;
            WGPURenderPipeline pipeline = nullptr;
        };
        BlitPipeline gBlit[2];
        WGPUBindGroupLayout gBlitLayout = nullptr;
        WGPUSampler gBlitSampler = nullptr;

        bool ensureBlitLayout(WGPUDevice dev)
        {
            if (!gBlitLayout)
            {
                WGPUBindGroupLayoutEntry e[2] = {};
                e[0].binding = 0;
                e[0].visibility = WGPUShaderStage_Fragment;
                e[0].texture.sampleType = WGPUTextureSampleType_Float;
                e[0].texture.viewDimension = WGPUTextureViewDimension_2D;
                e[1].binding = 1;
                e[1].visibility = WGPUShaderStage_Fragment;
                e[1].sampler.type = WGPUSamplerBindingType_Filtering;
                WGPUBindGroupLayoutDescriptor bld = {};
                bld.entryCount = 2;
                bld.entries = e;
                gBlitLayout = wgpuDeviceCreateBindGroupLayout(dev, &bld);
                WGPUSamplerDescriptor sd = {};
                sd.addressModeU = sd.addressModeV = sd.addressModeW = WGPUAddressMode_ClampToEdge;
                sd.magFilter = sd.minFilter = WGPUFilterMode_Linear;
                sd.mipmapFilter = WGPUMipmapFilterMode_Nearest;
                sd.lodMinClamp = 0.f;
                sd.lodMaxClamp = 0.f;
                sd.maxAnisotropy = 1;
                gBlitSampler = wgpuDeviceCreateSampler(dev, &sd);
            }
            return gBlitLayout && gBlitSampler;
        }

        // A fullscreen-triangle pipeline (vs/fs entry points, one colour target) over gBlitLayout.
        template <typename Store>
        WGPURenderPipeline makeFullscreenPipeline(
            WGPUDevice dev, const char* wgsl, const char* label, WGPUTextureFormat format, Store store)
        {
            WGPUShaderSourceWGSL src = {};
            src.chain.sType = WGPUSType_ShaderSourceWGSL;
            src.code = WGPUStringView{ wgsl, WGPU_STRLEN };
            WGPUShaderModuleDescriptor smd = {};
            smd.nextInChain = &src.chain;
            smd.label = WGPUStringView{ label, WGPU_STRLEN };
            WGPUShaderModule mod = wgpuDeviceCreateShaderModule(dev, &smd);
            WGPUPipelineLayoutDescriptor pld = {};
            pld.bindGroupLayoutCount = 1;
            pld.bindGroupLayouts = &gBlitLayout;
            WGPUPipelineLayout layout = wgpuDeviceCreatePipelineLayout(dev, &pld);

            WGPUColorTargetState target = {};
            target.format = format;
            target.writeMask = WGPUColorWriteMask_All;
            WGPUFragmentState fs = {};
            fs.module = mod;
            fs.entryPoint = WGPUStringView{ "fs", WGPU_STRLEN };
            fs.targetCount = 1;
            fs.targets = &target;
            WGPURenderPipelineDescriptor rpd = {};
            rpd.label = WGPUStringView{ label, WGPU_STRLEN };
            rpd.layout = layout;
            rpd.vertex.module = mod;
            rpd.vertex.entryPoint = WGPUStringView{ "vs", WGPU_STRLEN };
            rpd.primitive.topology = WGPUPrimitiveTopology_TriangleList;
            rpd.primitive.cullMode = WGPUCullMode_None;
            rpd.multisample.count = 1;
            rpd.multisample.mask = 0xFFFFFFFFu;
            rpd.fragment = &fs;
            WGPURenderPipeline p = wgpuDeviceCreateRenderPipeline(dev, &rpd);
            wgpuPipelineLayoutRelease(layout);
            wgpuShaderModuleRelease(mod);
            if (p)
                store(p);
            return p;
        }

        WGPURenderPipeline blitPipeline(WGPUTextureFormat format)
        {
            for (const BlitPipeline& b : gBlit)
                if (b.pipeline && b.format == format)
                    return b.pipeline;
            WGPUDevice dev = device();
            if (dev == nullptr || !ensureBlitLayout(dev))
                return nullptr;
            return makeFullscreenPipeline(dev, kBlitWgsl, "omw-post-blit", format, [&](WGPURenderPipeline p) {
                // Two formats at most (the surface, and an rgba8 readback target); the older is replaced.
                BlitPipeline& slot = gBlit[0].pipeline ? gBlit[1] : gBlit[0];
                if (slot.pipeline)
                    wgpuRenderPipelineRelease(slot.pipeline);
                slot.format = format;
                slot.pipeline = p;
            });
        }

        // OT3-248: one mip level from the level above. Unlike the blit (GL-ordered scene -> native
        // canvas), source and destination are both in the texture's own row order: destination
        // row 0 (clip y = +1) reads v = 0. A destination texel centre falls between four source
        // texels, so the linear sampler averages exactly that 2x2 block (glGenerateMipmap's box).
        const char* kMipWgsl = R"wgsl(
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;

struct VsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> VsOut {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
    var o: VsOut;
    o.pos = vec4f(p, 0.0, 1.0);
    o.uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
    return o;
}

@fragment fn fs(v: VsOut) -> @location(0) vec4f {
    return textureSampleLevel(src, smp, v.uv, 0.0);
}
)wgsl";

        std::vector<std::pair<WGPUTextureFormat, WGPURenderPipeline>> gMip; // never released: a few formats

        WGPURenderPipeline mipPipeline(WGPUTextureFormat format)
        {
            for (const auto& [f, p] : gMip)
                if (f == format)
                    return p;
            WGPUDevice dev = device();
            if (dev == nullptr || !ensureBlitLayout(dev))
                return nullptr;
            return makeFullscreenPipeline(
                dev, kMipWgsl, "omw-mips", format, [&](WGPURenderPipeline p) { gMip.emplace_back(format, p); });
        }

        WGPUTextureView levelView(WGPUTexture texture, WGPUTextureFormat format, std::uint32_t level)
        {
            WGPUTextureViewDescriptor vd = {};
            vd.format = format;
            vd.dimension = WGPUTextureViewDimension_2D;
            vd.baseMipLevel = level;
            vd.mipLevelCount = 1;
            vd.baseArrayLayer = 0;
            vd.arrayLayerCount = 1;
            vd.aspect = WGPUTextureAspect_All;
            return wgpuTextureCreateView(texture, &vd);
        }
    }

    bool encodeMipmaps(WGPUCommandEncoder enc, WGPUTexture texture, WGPUTextureFormat format, std::uint32_t mipCount)
    {
        if (!enc || !texture || mipCount < 2)
            return mipCount < 2;
        WGPURenderPipeline pipe = mipPipeline(format);
        if (!pipe)
            return false;
        for (std::uint32_t level = 1; level < mipCount; ++level)
        {
            WGPUTextureView srcView = levelView(texture, format, level - 1);
            WGPUTextureView dstView = levelView(texture, format, level);
            WGPUBindGroupEntry be[2] = {};
            be[0].binding = 0;
            be[0].textureView = srcView;
            be[1].binding = 1;
            be[1].sampler = gBlitSampler;
            WGPUBindGroupDescriptor bgd = {};
            bgd.layout = gBlitLayout;
            bgd.entryCount = 2;
            bgd.entries = be;
            WGPUBindGroup bg = wgpuDeviceCreateBindGroup(device(), &bgd);

            WGPURenderPassColorAttachment ca = {};
            ca.view = dstView;
            ca.depthSlice = WGPU_DEPTH_SLICE_UNDEFINED;
            ca.loadOp = WGPULoadOp_Clear; // the triangle covers every texel
            ca.storeOp = WGPUStoreOp_Store;
            ca.clearValue = WGPUColor{ 0.0, 0.0, 0.0, 0.0 };
            WGPURenderPassDescriptor rp = {};
            rp.label = WGPUStringView{ "omw-mips", WGPU_STRLEN };
            rp.colorAttachmentCount = 1;
            rp.colorAttachments = &ca;
            WGPURenderPassEncoder pass = wgpuCommandEncoderBeginRenderPass(enc, &rp);
            wgpuRenderPassEncoderSetPipeline(pass, pipe);
            wgpuRenderPassEncoderSetBindGroup(pass, 0, bg, 0, nullptr);
            wgpuRenderPassEncoderDraw(pass, 3, 1, 0, 0);
            wgpuRenderPassEncoderEnd(pass);
            wgpuRenderPassEncoderRelease(pass);
            wgpuBindGroupRelease(bg);
            wgpuTextureViewRelease(srcView);
            wgpuTextureViewRelease(dstView);
        }
        return true;
    }

    // The scene colour, stretched over `dst` (linear filter: a render-scaled scene is upscaled as
    // the GL fallback's fullscreen_tri does), in a render pass of its own that clears first.
    bool encodeBlit(WGPUCommandEncoder enc, WGPUTexture srcTexture, WGPUTextureView dst, WGPUTextureFormat dstFormat)
    {
        if (!enc || !srcTexture || !dst)
            return false;
        WGPURenderPipeline pipe = blitPipeline(dstFormat);
        if (!pipe)
            return false;
        WGPUTextureView srcView = wgpuTextureCreateView(srcTexture, nullptr);
        WGPUBindGroupEntry be[2] = {};
        be[0].binding = 0;
        be[0].textureView = srcView;
        be[1].binding = 1;
        be[1].sampler = gBlitSampler;
        WGPUBindGroupDescriptor bgd = {};
        bgd.layout = gBlitLayout;
        bgd.entryCount = 2;
        bgd.entries = be;
        WGPUBindGroup bg = wgpuDeviceCreateBindGroup(device(), &bgd);

        WGPURenderPassColorAttachment ca = {};
        ca.view = dst;
        ca.depthSlice = WGPU_DEPTH_SLICE_UNDEFINED;
        ca.loadOp = WGPULoadOp_Clear;
        ca.storeOp = WGPUStoreOp_Store;
        ca.clearValue = WGPUColor{ 0.0, 0.0, 0.0, 1.0 };
        WGPURenderPassDescriptor rp = {};
        rp.label = WGPUStringView{ "omw-post-blit", WGPU_STRLEN };
        rp.colorAttachmentCount = 1;
        rp.colorAttachments = &ca;
        WGPURenderPassEncoder pass = wgpuCommandEncoderBeginRenderPass(enc, &rp);
        wgpuRenderPassEncoderSetPipeline(pass, pipe);
        wgpuRenderPassEncoderSetBindGroup(pass, 0, bg, 0, nullptr);
        wgpuRenderPassEncoderDraw(pass, 3, 1, 0, 0);
        wgpuRenderPassEncoderEnd(pass);
        wgpuRenderPassEncoderRelease(pass);
        wgpuBindGroupRelease(bg);
        wgpuTextureViewRelease(srcView);
        return true;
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
