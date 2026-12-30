// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// See gen_lampshadow_gpu.hpp. Only what needs webgpu.h is here. Never run in the engine yet.
#include "gen_lampshadow_gpu.hpp"

#include "../wg_device.hpp"

#include <cstdio>
#include <string>

namespace omw::gen
{
    LampShadows::LampShadows(OmwWgpu::GenAccess& scene, std::uint32_t lamps)
        : mCount(std::min(std::max(lamps, 1u), kMaxShadowLamps))
        , mDepth(scene)
        , mPicker(mCount)
    {
        DepthShape shape;
        shape.depth = OmwWgpu::TexFormat::Depth32Float;
        shape.flipY = false; // the shader looks the map up as it lies
        shape.offsetFactor = 2.5f; // a step and a half of the map to each side, as far as the nine reads go
        mDepth.shape(shape);
    }

    LampShadows::~LampShadows()
    {
        dropMaps();
        if (mCompare)
            wgpuSamplerRelease(mCompare);
        if (mBlock)
            wgpuBufferRelease(mBlock);
        if (mLayout)
            wgpuBindGroupLayoutRelease(mLayout);
    }

    void LampShadows::dropMaps() // released, not destroyed: a recording may name them
    {
        if (mGroup)
            wgpuBindGroupRelease(mGroup);
        for (WGPUTextureView& v : mLayers)
        {
            if (v)
                wgpuTextureViewRelease(v);
            v = nullptr;
        }
        if (mAll)
            wgpuTextureViewRelease(mAll);
        if (mTexture)
            wgpuTextureRelease(mTexture);
        mGroup = nullptr;
        mAll = nullptr;
        mTexture = nullptr;
    }

    void LampShadows::deviceLost()
    {
        mDepth.deviceLost();
        DepthShape shape;
        shape.depth = OmwWgpu::TexFormat::Depth32Float;
        shape.flipY = false;
        shape.offsetFactor = 2.5f;
        mDepth.shape(shape);
        mLayout = nullptr;
        mTexture = nullptr;
        for (WGPUTextureView& v : mLayers)
            v = nullptr;
        mAll = nullptr;
        mCompare = nullptr;
        mBlock = nullptr;
        mGroup = nullptr;
        mEncoder = nullptr;
        mMemory.reset();
        mSmall = false;
        mPicker.clear();
    }

    WGPUBindGroupLayout LampShadows::layout()
    {
        if (mLayout || !omw::wg::device())
            return mLayout;
        WGPUBindGroupLayoutEntry e[3] = {};
        for (std::uint32_t i = 0; i < 3; ++i)
        {
            e[i].binding = i;
            e[i].visibility = WGPUShaderStage_Fragment;
        }
        e[LampShadow_Block].buffer.type = WGPUBufferBindingType_Uniform;
        e[LampShadow_Block].buffer.minBindingSize = sizeof(GpuLampShadows);
        e[LampShadow_Maps].texture.sampleType = WGPUTextureSampleType_Depth;
        e[LampShadow_Maps].texture.viewDimension = WGPUTextureViewDimension_2DArray;
        e[LampShadow_Compare].sampler.type = WGPUSamplerBindingType_Comparison;
        WGPUBindGroupLayoutDescriptor d = {};
        d.label = { "wgen lamp shadows", WGPU_STRLEN };
        d.entryCount = 3;
        d.entries = e;
        return mLayout = wgpuDeviceCreateBindGroupLayout(omw::wg::device(), &d);
    }

    // An error that reached the page would send the tab to WebGL2, so both kinds are caught here.
    void LampShadows::makeMaps()
    {
        WGPUDevice device = omw::wg::device();
        mMemory = std::make_shared<Memory>();
        mMemory->asked = 2;
        wgpuDevicePushErrorScope(device, WGPUErrorFilter_Validation);
        wgpuDevicePushErrorScope(device, WGPUErrorFilter_OutOfMemory);
        WGPUTextureDescriptor t = {};
        t.label = { "wgen lamp shadows", WGPU_STRLEN };
        t.usage = WGPUTextureUsage_RenderAttachment | WGPUTextureUsage_TextureBinding;
        t.dimension = WGPUTextureDimension_2D;
        const std::uint32_t size = mSmall ? 1 : kLampMapSize;
        t.size = { size, size, std::max(mCount, 2u) }; // two at least: one layer alone would be taken for a plain texture in compatibility mode
        t.format = WGPUTextureFormat_Depth32Float;
        t.mipLevelCount = 1;
        t.sampleCount = 1;
        mTexture = wgpuDeviceCreateTexture(device, &t);
        for (int i = 0; i < 2; ++i)
        {
            WGPUPopErrorScopeCallbackInfo cb = WGPU_POP_ERROR_SCOPE_CALLBACK_INFO_INIT;
            cb.mode = WGPUCallbackMode_AllowSpontaneous;
            cb.callback = [](WGPUPopErrorScopeStatus status, WGPUErrorType type, WGPUStringView, void* u, void*) {
                const std::unique_ptr<std::shared_ptr<Memory>> m(static_cast<std::shared_ptr<Memory>*>(u));
                --(*m)->asked;
                (*m)->refused = (*m)->refused || status != WGPUPopErrorScopeStatus_Success || type != WGPUErrorType_NoError;
            };
            cb.userdata1 = new std::shared_ptr<Memory>(mMemory);
            wgpuDevicePopErrorScope(device, cb);
        }
    }

    WGPUBindGroup LampShadows::group()
    {
        if (mGroup)
            return mGroup;
        WGPUDevice device = omw::wg::device();
        if (!device || !layout())
            return nullptr;
        if (!mMemory)
            makeMaps();
        if (mMemory->asked)
            return nullptr;
        if (mMemory->refused || !mTexture)
        {
            if (mSmall)
                return nullptr; // not even that: the groups wait, the old path draws them
            mSmall = true;
            std::printf("[gpu] wgen: no room for the shadows of lamps: there are none\n");
            dropMaps();
            makeMaps();
            return nullptr;
        }
        WGPUTextureViewDescriptor v = {};
        v.format = WGPUTextureFormat_Depth32Float;
        v.mipLevelCount = 1;
        v.aspect = WGPUTextureAspect_DepthOnly;
        v.dimension = WGPUTextureViewDimension_2DArray;
        v.arrayLayerCount = std::max(mCount, 2u);
        mAll = wgpuTextureCreateView(mTexture, &v);
        v.dimension = WGPUTextureViewDimension_2D;
        v.arrayLayerCount = 1;
        for (std::uint32_t i = 0; i < mCount; ++i)
        {
            v.baseArrayLayer = i;
            mLayers[i] = wgpuTextureCreateView(mTexture, &v);
        }
        if (!mCompare)
        {
            WGPUSamplerDescriptor s = {};
            s.label = { "wgen lamp shadows", WGPU_STRLEN };
            s.addressModeU = s.addressModeV = s.addressModeW = WGPUAddressMode_ClampToEdge;
            s.magFilter = s.minFilter = WGPUFilterMode_Linear;
            s.mipmapFilter = WGPUMipmapFilterMode_Nearest;
            s.compare = WGPUCompareFunction_LessEqual;
            s.maxAnisotropy = 1;
            mCompare = wgpuDeviceCreateSampler(device, &s);
        }
        if (!mBlock)
        {
            WGPUBufferDescriptor b = {};
            b.label = { "wgen lamp shadows", WGPU_STRLEN };
            b.size = sizeof(GpuLampShadows);
            b.usage = WGPUBufferUsage_Uniform | WGPUBufferUsage_CopyDst;
            mBlock = wgpuDeviceCreateBuffer(device, &b);
        }
        WGPUBindGroupEntry e[3] = {};
        for (std::uint32_t i = 0; i < 3; ++i)
            e[i].binding = i;
        e[LampShadow_Block].buffer = mBlock;
        e[LampShadow_Block].size = sizeof(GpuLampShadows);
        e[LampShadow_Maps].textureView = mAll;
        e[LampShadow_Compare].sampler = mCompare;
        WGPUBindGroupDescriptor g = {};
        g.label = { "wgen lamp shadows", WGPU_STRLEN };
        g.layout = mLayout;
        g.entryCount = 3;
        g.entries = e;
        return mGroup = wgpuDeviceCreateBindGroup(device, &g);
    }

    WGPURenderPassEncoder LampShadows::begin(std::uint32_t lamp)
    {
        if (!mEncoder)
        {
            wgpuDevicePushErrorScope(omw::wg::device(), WGPUErrorFilter_Validation); // popped in submit()
            mEncoder = wgpuDeviceCreateCommandEncoder(omw::wg::device(), nullptr);
        }
        WGPURenderPassDepthStencilAttachment depth = {};
        depth.view = mLayers[lamp];
        depth.depthLoadOp = WGPULoadOp_Clear;
        depth.depthStoreOp = WGPUStoreOp_Store;
        depth.depthClearValue = 1;
        WGPURenderPassDescriptor d = {};
        d.label = { "wgen lamp shadow", WGPU_STRLEN };
        d.depthStencilAttachment = &depth;
        return wgpuCommandEncoderBeginRenderPass(mEncoder, &d);
    }

    void LampShadows::end(WGPURenderPassEncoder pass)
    {
        wgpuRenderPassEncoderEnd(pass);
        wgpuRenderPassEncoderRelease(pass);
    }

    void LampShadows::submit()
    {
        WGPUCommandBuffer commands = wgpuCommandEncoderFinish(mEncoder, nullptr);
        wgpuCommandEncoderRelease(mEncoder);
        mEncoder = nullptr;
        wgpuQueueSubmit(omw::wg::queue(), 1, &commands);
        wgpuCommandBufferRelease(commands);
        WGPUPopErrorScopeCallbackInfo cb = WGPU_POP_ERROR_SCOPE_CALLBACK_INFO_INIT;
        cb.mode = WGPUCallbackMode_AllowSpontaneous;
        cb.callback = [](WGPUPopErrorScopeStatus status, WGPUErrorType type, WGPUStringView message, void*, void*) {
            static int told = 0;
            if (status == WGPUPopErrorScopeStatus_Success && type != WGPUErrorType_NoError && message.data && ++told <= 5)
                std::printf("[gpu] wgen: the map of a lamp was refused: %.*s\n",
                    static_cast<int>(message.length == WGPU_STRLEN ? std::char_traits<char>::length(message.data) : message.length), message.data);
        };
        wgpuDevicePopErrorScope(omw::wg::device(), cb);
    }

    void LampShadows::pick(const std::vector<LightNow>& now, const double (&worldToView)[16], double seconds, bool indoors)
    {
        double eye[3];
        for (int r = 0; r < 3; ++r)
            eye[r] = -(worldToView[12] * worldToView[r * 4] + worldToView[13] * worldToView[r * 4 + 1] + worldToView[14] * worldToView[r * 4 + 2]);
        mPicker.update(now, eye, seconds, indoors && !mSmall);
    }

    void LampShadows::write(const double (&worldToView)[16])
    {
        if (!mBlock)
            return;
        GpuLampShadows block;
        lampShadowBlock(worldToView, mPicker, block);
        wgpuQueueWriteBuffer(omw::wg::queue(), mBlock, 0, &block, sizeof block);
    }
}
