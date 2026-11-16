// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
//
// OT3-253 (WG11): the WebGPU objects for the GUI and the maps. Built ONLY with OMW_WEBGPU=1.
//
// What is here: the GUI vertex ring (one GPU buffer, sub-allocated per batch, replaced only at a
// frame boundary when the last frame overflowed; late replacements are logged), the GUI pipeline
// state (MyGUI::Vertex layout, SRC_ALPHA / ONE_MINUS_SRC_ALPHA blending, no depth, no culling) for
// the WG5 module of gui.vert/gui.frag, the per-batch draw, the fog-of-war upload (writeTexture),
// and the viewport for a global-map overlay RTT cell (GL bottom-left rect -> WebGPU top-left).
//
// What is NOT here (needs WG6): the MyGUI render manager calling this instead of its GL path
// (components/myguiplatform/myguirendermanager.cpp doRender), the texture behind each batch
// (WG6's osg::Texture -> WGPUTexture map), the local-map top-down RTT and the global-map overlay
// camera as WebGPU render targets, and input on the WebGPU canvas (WG4's known limit: SDL binds
// to the hidden GL canvas). The global map's cpuCopy (globalmap.cpp, an osg::Image attached to the
// overlay camera, i.e. a readback) must go through WG12's async readback.
//
// UNBUILT when written: the first OMW_WEBGPU=1 bake is its compile check.

#include "wg_device.hpp"
#include "wg_gui.hpp"

#include <cstdint>
#include <cstdio>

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

    // The GUI pipeline for a target format, from the WG5 module of gui.vert/gui.frag (entry points
    // as the WG5 bake names them). One per target format, made at warm-up.
    WGPURenderPipeline createGuiPipeline(WGPUShaderModule module, const char* vsEntry, const char* fsEntry,
        WGPUPipelineLayout layout, WGPUTextureFormat target)
    {
        WGPUVertexAttribute attrs[3] = {};
        attrs[0].format = WGPUVertexFormat_Float32x3;
        attrs[0].offset = kPositionOffset;
        attrs[0].shaderLocation = 0;
        attrs[1].format = WGPUVertexFormat_Unorm8x4;
        attrs[1].offset = kColourOffset;
        attrs[1].shaderLocation = 1;
        attrs[2].format = WGPUVertexFormat_Float32x2;
        attrs[2].offset = kUvOffset;
        attrs[2].shaderLocation = 2;
        WGPUVertexBufferLayout vbl = {};
        vbl.arrayStride = kVertexStride;
        vbl.stepMode = WGPUVertexStepMode_Vertex;
        vbl.attributeCount = 3;
        vbl.attributes = attrs;

        WGPUBlendState blend = {};
        blend.color.operation = WGPUBlendOperation_Add;
        blend.color.srcFactor = WGPUBlendFactor_SrcAlpha;
        blend.color.dstFactor = WGPUBlendFactor_OneMinusSrcAlpha;
        blend.alpha = blend.color;
        WGPUColorTargetState ct = {};
        ct.format = target;
        ct.blend = &blend;
        ct.writeMask = WGPUColorWriteMask_All;

        WGPUFragmentState fs = {};
        fs.module = module;
        fs.entryPoint = WGPUStringView{ fsEntry, WGPU_STRLEN };
        fs.targetCount = 1;
        fs.targets = &ct;

        WGPURenderPipelineDescriptor rpd = {};
        rpd.label = WGPUStringView{ "omw-gui", WGPU_STRLEN };
        rpd.layout = layout;
        rpd.vertex.module = module;
        rpd.vertex.entryPoint = WGPUStringView{ vsEntry, WGPU_STRLEN };
        rpd.vertex.bufferCount = 1;
        rpd.vertex.buffers = &vbl;
        rpd.primitive.topology = WGPUPrimitiveTopology_TriangleList; // glDrawArrays(GL_TRIANGLES)
        rpd.primitive.cullMode = WGPUCullMode_None;
        rpd.depthStencil = nullptr;
        rpd.multisample.count = 1;
        rpd.multisample.mask = 0xFFFFFFFFu;
        rpd.fragment = &fs;
        return wgpuDeviceCreateRenderPipeline(device(), &rpd);
    }

    // One MyGUI batch: its vertices are already in the ring at `offset`.
    void drawBatch(WGPURenderPassEncoder pass, const GuiRing& ring, std::uint64_t offset, std::uint32_t vertexCount,
        WGPUBindGroup textureGroup)
    {
        if (offset == FrameRing::kNoSpace || vertexCount == 0)
            return;
        wgpuRenderPassEncoderSetBindGroup(pass, 1, textureGroup, 0, nullptr);
        wgpuRenderPassEncoderSetVertexBuffer(
            pass, 0, ring.buffer(), offset, std::uint64_t(vertexCount) * kVertexStride);
        wgpuRenderPassEncoderDraw(pass, vertexCount, 1, 0, 0);
    }

    // Local map fog of war (localmap.cpp: an sFogOfWarResolution^2 RGBA8 image updated on the CPU).
    // The texture is rgba8unorm with CopyDst | TextureBinding; image row 0 is texel row 0 on both
    // APIs for CPU-uploaded data, sampled at t = v = 0, so the bytes go up unchanged.
    void uploadFog(WGPUTexture fog, const void* rgba, std::uint32_t res)
    {
        const UploadLayout l = writeTextureLayout(res, res, 4);
        WGPUTexelCopyTextureInfo dst = {};
        dst.texture = fog;
        dst.mipLevel = 0;
        dst.origin = WGPUOrigin3D{ 0, 0, 0 };
        dst.aspect = WGPUTextureAspect_All;
        WGPUTexelCopyBufferLayout layout = {};
        layout.offset = 0;
        layout.bytesPerRow = l.bytesPerRow;
        layout.rowsPerImage = l.rowsPerImage;
        WGPUExtent3D size{ res, res, 1 };
        wgpuQueueWriteTexture(queue(), &dst, rgba, l.bytes, &layout, &size);
    }

    // A GL viewport on WebGPU, e.g. a global-map overlay cell (globalmap.cpp:
    // camera->setViewport(x, y, w, h) in the overlay texture, an RTT) or the GUI on the canvas.
    void setGlViewport(WGPURenderPassEncoder pass, int x, int y, int w, int h, int targetW, int targetH,
        Surface surface)
    {
        const Rect r = glRectToWebGpu(x, y, w, h, targetW, targetH, surface);
        if (r.w == 0 || r.h == 0)
            return;
        wgpuRenderPassEncoderSetViewport(pass, float(r.x), float(r.y), float(r.w), float(r.h), 0.0f, 1.0f);
    }

    void setGlScissor(WGPURenderPassEncoder pass, int x, int y, int w, int h, int targetW, int targetH,
        Surface surface)
    {
        const Rect r = glRectToWebGpu(x, y, w, h, targetW, targetH, surface);
        wgpuRenderPassEncoderSetScissorRect(pass, r.x, r.y, r.w, r.h);
    }
}
