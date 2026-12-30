// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The entry points of the WG9-WG12 WebGPU helpers (wg_shadows/post/gui/readback.cpp), for the
// WG6 backend that calls them. Built ONLY with OMW_WEBGPU=1. Everything runs on the main browser
// thread. Each function documents itself at its definition; this header only collects them.

#pragma once

#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <vector>

#include "wg_conventions.hpp"
#include "wg_device.hpp"
#include "wg_gui.hpp"
#include "wg_post.hpp"
#include "wg_readback.hpp"
#include "wg_shadows.hpp"

namespace omw::wg::shadows
{
    struct ShadowMap
    {
        WGPUTexture texture = nullptr;
        WGPUTextureView arrayView = nullptr; // texture_depth_2d_array binding
        WGPUTextureView layerViews[8] = {};  // render attachment per cascade, or texture_depth_2d binding
        int layers = 0;
        int resolution = 0;
    };

    WGPUTextureFormat toWgpu(DepthFormat f);
    WGPUTextureFormat depthFormatForGl(std::uint32_t glInternalFormat);
    bool createShadowMap(ShadowMap& out, int resolution, int cascades, const char* label);
    void destroyShadowMap(ShadowMap& m);
    WGPUSampler createShadowSampler(WGPUCompareFunction compare = WGPUCompareFunction_LessEqual);
    WGPUCompareFunction compareFor(const DepthConvention& c);
    WGPUDepthStencilState casterDepthState(float polygonOffsetFactor, float polygonOffsetUnits);
    WGPUCompareFunction sceneDepthCompare();
    float sceneDepthClear();
    // WGSL helpers for the WG5 module registry, by name.
    extern const char* const kShadowSampleWgslName;
    extern const char* const kShadowSampleWgsl;
}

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
        // OT3-984: the opaque depth (GL's Tex_OpaqueDepth), single-sample depth32float, created on the
        // first encodeOpaqueDepth (a frame where something samples it), dropped with the targets.
        WGPUTexture opaqueDepth = nullptr;
    };

    void destroyPostTargets(PostTargets& t);
    bool createPostTargets(PostTargets& t, int w, int h, const MsaaPlan& plan, WGPUTextureFormat colourFormat);
    // OT3-3639: a ping-pong texture, when a pass first draws into it.
    void createPingPong(PostTargets& t, int i);
    std::size_t sceneAttachments(const PostTargets& t, const ScenePassOps& ops, const float clearRGBA[4], float depthClear,
        WGPURenderPassColorAttachment colour[2], WGPURenderPassDepthStencilAttachment& depth, WGPUTextureView views[5]);
    void releaseViews(WGPUTextureView views[5]);
    void encodeDepthResolve(WGPUCommandEncoder enc, const PostTargets& t);
    bool encodeOpaqueDepth(WGPUCommandEncoder enc, PostTargets& t);
    WGPUTexture textureFor(const PostTargets& t, int target);
    bool encodeBlit(WGPUCommandEncoder enc, WGPUTexture srcTexture, WGPUTextureView dst, WGPUTextureFormat dstFormat);
    // OT3-248: levels 1..mipCount-1 of a 2D texture (RenderAttachment | TextureBinding), each a
    // linear 2x2 box of the level above, rows kept in the texture's order. One render pass per level.
    bool encodeMipmaps(WGPUCommandEncoder enc, WGPUTexture texture, WGPUTextureFormat format, std::uint32_t mipCount);
}

namespace omw::wg::gui
{
    class GuiRing
    {
    public:
        // 1 MiB to start: a busy inventory/dialogue frame is a few thousand vertices (~100-200 KB).
        GuiRing()
            : mRing(1u << 20)
        {
        }

        ~GuiRing() { drop(); }

        void beginFrame()
        {
            if (!mRing.beginFrame())
                return;
            drop();
            WGPUBufferDescriptor bd = {};
            bd.label = WGPUStringView{ "omw-gui-ring", WGPU_STRLEN };
            bd.usage = WGPUBufferUsage_Vertex | WGPUBufferUsage_CopyDst;
            bd.size = mRing.capacity();
            bd.mappedAtCreation = false;
            mBuffer = wgpuDeviceCreateBuffer(device(), &bd);
            if (mRing.lateCreations() > mLoggedLate)
            {
                mLoggedLate = mRing.lateCreations();
                std::printf("[gpu] gui ring buffer grown after warm-up to %llu bytes (late creations: %llu)\n",
                    static_cast<unsigned long long>(mRing.capacity()), static_cast<unsigned long long>(mLoggedLate));
            }
            else
                std::printf("[gpu] gui ring buffer %llu bytes\n", static_cast<unsigned long long>(mRing.capacity()));
        }

        // Copies one batch's vertices; returns its offset, or FrameRing::kNoSpace (batch skipped
        // this frame, the next frame's buffer is big enough).
        std::uint64_t upload(const void* vertices, std::uint64_t bytes)
        {
            if (mBuffer == nullptr || bytes == 0)
                return FrameRing::kNoSpace;
            const std::uint64_t off = mRing.alloc(bytes, 4);
            if (off == FrameRing::kNoSpace)
                return off;
            // writeBuffer needs size % 4 == 0; MyGUI vertices are 24 bytes each.
            wgpuQueueWriteBuffer(queue(), mBuffer, off, vertices, bytes);
            return off;
        }

        WGPUBuffer buffer() const { return mBuffer; }
        const FrameRing& ring() const { return mRing; }

    private:
        void drop()
        {
            if (mBuffer)
            {
                wgpuBufferDestroy(mBuffer);
                wgpuBufferRelease(mBuffer);
                mBuffer = nullptr;
            }
        }

        FrameRing mRing;
        WGPUBuffer mBuffer = nullptr;
        std::uint64_t mLoggedLate = 0;
    };

    WGPURenderPipeline createGuiPipeline(WGPUShaderModule module, const char* vsEntry, const char* fsEntry,
        WGPUPipelineLayout layout, WGPUTextureFormat target);
    void drawBatch(WGPURenderPassEncoder pass, const GuiRing& ring, std::uint64_t offset, std::uint32_t vertexCount,
        WGPUBindGroup textureGroup);
    void uploadFog(WGPUTexture fog, const void* rgba, std::uint32_t res);
    void setGlViewport(WGPURenderPassEncoder pass, int x, int y, int w, int h, int targetW, int targetH,
        Surface surface);
    void setGlScissor(WGPURenderPassEncoder pass, int x, int y, int w, int h, int targetW, int targetH,
        Surface surface);
}

namespace omw::wg::readback
{
    using Callback = void (*)(void* user, const std::uint8_t* pixels, int w, int h, int channels, bool ok);

    void encodeAt(WGPUCommandEncoder enc, WGPUTexture texture, int texW, int texH, WGPUTextureFormat format,
        Surface surface);
    void encodeAt(WGPUCommandEncoder enc, WGPUTexture texture, int texW, int texH, WGPUTextureFormat format,
        const EncodePoint& at);
    bool request(int x, int y, int w, int h, Surface surface, int outChannels, Callback cb, void* user);
    void requestGrab(int w, int h);
    const std::vector<std::uint8_t>* latestGrab(std::uint64_t maxAgeFrames, int& w, int& h, int& channels);
    const std::vector<std::uint8_t>* latestGrab(std::uint64_t maxAgeFrames, int& w, int& h, int& channels, bool& preGui);
    void requestCanvasGrab();
    // OT3-254 (2026-11-27): the pre-GUI grab (save thumbnails) and render-texture reads (the
    // global map's cpuCopy), encoded by the scene (wgpu_scene.cpp) at those points.
    bool preGuiWanted();
    void encodePreGui(WGPUCommandEncoder enc, WGPUTexture surface, int w, int h);
    bool textureReadWanted(const void* target);
    void encodeTexture(WGPUCommandEncoder enc, const void* target, WGPUTexture texture, int texW, int texH,
        WGPUTextureFormat format);
    bool requestTexture(const void* target, int x, int y, int w, int h, int outChannels, Callback cb, void* user);
    void claimDestination(const void* pixels);
    void releaseDestination(const void* pixels);
    bool isClaimedDestination(const void* pixels);
    void beginThumbnailRead();
    void endThumbnailRead();
    void armWarmGrabs();
}
