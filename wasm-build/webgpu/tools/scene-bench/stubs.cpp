// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Host-side (node) stubs for the WebGPU C API and the omw::wg device glue: every handle is a fake
// non-null pointer, every call returns at once. Only for measuring the scene's wasm CPU.
#include <webgpu/webgpu.h>
#include "wg_device.hpp"
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
namespace { std::uintptr_t gNext = 0x100000; template <class T> T fake() { gNext += 64; return reinterpret_cast<T>(gNext); } }
namespace
{
    std::uint64_t gChecksum = 1469598103934665603ull, gWrittenBytes = 0;
    void omwBenchFold(std::uint64_t offset, const void* data, std::size_t size)
    {
        const auto* p = static_cast<const unsigned char*>(data);
        std::uint64_t h = gChecksum ^ (offset * 0x9E3779B97F4A7C15ull) ^ size;
#ifdef OMW_BENCH_WORD_CHECKSUM
        // OT3-1029 osg-bench: 8 bytes a step (a byte a step cost ~3.5 us a draw of "submit" there, at
        // ~4 MiB of uniform blocks a frame); a different number than scene-bench's for the same bytes.
        std::size_t i = 0;
        for (; i + 8 <= size; i += 8)
        {
            std::uint64_t w;
            std::memcpy(&w, p + i, 8);
            h = (h ^ w) * 1099511628211ull;
            h ^= h >> 29;
        }
        for (; i < size; ++i)
            h = (h ^ p[i]) * 1099511628211ull;
#else
        for (std::size_t i = 0; i < size; ++i)
            h = (h ^ p[i]) * 1099511628211ull;
#endif
        gChecksum = h;
        gWrittenBytes += size;
    }
    struct PrintChecksum
    {
        ~PrintChecksum()
        {
            std::printf("writeBuffer checksum %016llx over %llu bytes\n", (unsigned long long)gChecksum,
                (unsigned long long)gWrittenBytes);
        }
    } gPrintChecksum;
}
extern "C" {
#define H(T, name, ...) T name(__VA_ARGS__) { return fake<T>(); }
#define V(name, ...) void name(__VA_ARGS__) {}
V(wgpuBindGroupRelease, WGPUBindGroup)
V(wgpuBufferDestroy, WGPUBuffer)
const void* wgpuBufferGetConstMappedRange(WGPUBuffer, size_t, size_t) { static char b[1 << 16]; return b; }
WGPUFuture wgpuBufferMapAsync(WGPUBuffer, WGPUMapMode, size_t, size_t, WGPUBufferMapCallbackInfo) { return WGPUFuture{}; }
V(wgpuBufferRelease, WGPUBuffer)
V(wgpuBufferUnmap, WGPUBuffer)
V(wgpuCommandBufferRelease, WGPUCommandBuffer)
H(WGPUComputePassEncoder, wgpuCommandEncoderBeginComputePass, WGPUCommandEncoder, const WGPUComputePassDescriptor*)
H(WGPURenderPassEncoder, wgpuCommandEncoderBeginRenderPass, WGPUCommandEncoder, const WGPURenderPassDescriptor*)
V(wgpuCommandEncoderCopyBufferToBuffer, WGPUCommandEncoder, WGPUBuffer, uint64_t, WGPUBuffer, uint64_t, uint64_t)
V(wgpuCommandEncoderCopyTextureToBuffer, WGPUCommandEncoder, const WGPUTexelCopyTextureInfo*, const WGPUTexelCopyBufferInfo*, const WGPUExtent3D*)
V(wgpuCommandEncoderCopyTextureToTexture, WGPUCommandEncoder, const WGPUTexelCopyTextureInfo*, const WGPUTexelCopyTextureInfo*, const WGPUExtent3D*)
H(WGPUCommandBuffer, wgpuCommandEncoderFinish, WGPUCommandEncoder, const WGPUCommandBufferDescriptor*)
V(wgpuCommandEncoderRelease, WGPUCommandEncoder)
V(wgpuCommandEncoderResolveQuerySet, WGPUCommandEncoder, WGPUQuerySet, uint32_t, uint32_t, WGPUBuffer, uint64_t)
V(wgpuComputePassEncoderDispatchWorkgroups, WGPUComputePassEncoder, uint32_t, uint32_t, uint32_t)
V(wgpuComputePassEncoderEnd, WGPUComputePassEncoder)
V(wgpuComputePassEncoderRelease, WGPUComputePassEncoder)
V(wgpuComputePassEncoderSetBindGroup, WGPUComputePassEncoder, uint32_t, WGPUBindGroup, size_t, const uint32_t*)
V(wgpuComputePassEncoderSetPipeline, WGPUComputePassEncoder, WGPUComputePipeline)
H(WGPUBindGroup, wgpuDeviceCreateBindGroup, WGPUDevice, const WGPUBindGroupDescriptor*)
H(WGPUBindGroupLayout, wgpuDeviceCreateBindGroupLayout, WGPUDevice, const WGPUBindGroupLayoutDescriptor*)
H(WGPUBuffer, wgpuDeviceCreateBuffer, WGPUDevice, const WGPUBufferDescriptor*)
H(WGPUCommandEncoder, wgpuDeviceCreateCommandEncoder, WGPUDevice, const WGPUCommandEncoderDescriptor*)
H(WGPUComputePipeline, wgpuDeviceCreateComputePipeline, WGPUDevice, const WGPUComputePipelineDescriptor*)
H(WGPUPipelineLayout, wgpuDeviceCreatePipelineLayout, WGPUDevice, const WGPUPipelineLayoutDescriptor*)
H(WGPUQuerySet, wgpuDeviceCreateQuerySet, WGPUDevice, const WGPUQuerySetDescriptor*)
H(WGPURenderPipeline, wgpuDeviceCreateRenderPipeline, WGPUDevice, const WGPURenderPipelineDescriptor*)
H(WGPUSampler, wgpuDeviceCreateSampler, WGPUDevice, const WGPUSamplerDescriptor*)
H(WGPUShaderModule, wgpuDeviceCreateShaderModule, WGPUDevice, const WGPUShaderModuleDescriptor*)
H(WGPUTexture, wgpuDeviceCreateTexture, WGPUDevice, const WGPUTextureDescriptor*)
V(wgpuPipelineLayoutRelease, WGPUPipelineLayout)
V(wgpuQueueSubmit, WGPUQueue, size_t, const WGPUCommandBuffer*)
WGPUFuture wgpuQueueOnSubmittedWorkDone(WGPUQueue, WGPUQueueWorkDoneCallbackInfo) { return {}; }
// OT3-1025: every byte written to a buffer (the uniform ring, geometry, indices) folded into one
// checksum, printed at exit: two builds of the scene that must write the same uniform bytes
// (bench A/B) print the same number.
void wgpuQueueWriteBuffer(WGPUQueue, WGPUBuffer, uint64_t offset, const void* data, size_t size) { omwBenchFold(offset, data, size); }
V(wgpuQueueWriteTexture, WGPUQueue, const WGPUTexelCopyTextureInfo*, const void*, size_t, const WGPUTexelCopyBufferLayout*, const WGPUExtent3D*)
V(wgpuRenderPassEncoderBeginOcclusionQuery, WGPURenderPassEncoder, uint32_t)
V(wgpuRenderPassEncoderDraw, WGPURenderPassEncoder, uint32_t, uint32_t, uint32_t, uint32_t)
V(wgpuRenderPassEncoderDrawIndexed, WGPURenderPassEncoder, uint32_t, uint32_t, uint32_t, int32_t, uint32_t)
V(wgpuRenderPassEncoderEnd, WGPURenderPassEncoder)
V(wgpuRenderPassEncoderEndOcclusionQuery, WGPURenderPassEncoder)
V(wgpuRenderPassEncoderRelease, WGPURenderPassEncoder)
V(wgpuRenderPassEncoderSetBindGroup, WGPURenderPassEncoder, uint32_t, WGPUBindGroup, size_t, const uint32_t*)
V(wgpuRenderPassEncoderSetIndexBuffer, WGPURenderPassEncoder, WGPUBuffer, WGPUIndexFormat, uint64_t, uint64_t)
V(wgpuRenderPassEncoderSetPipeline, WGPURenderPassEncoder, WGPURenderPipeline)
V(wgpuRenderPassEncoderSetScissorRect, WGPURenderPassEncoder, uint32_t, uint32_t, uint32_t, uint32_t)
V(wgpuRenderPassEncoderSetVertexBuffer, WGPURenderPassEncoder, uint32_t, WGPUBuffer, uint64_t, uint64_t)
V(wgpuRenderPassEncoderSetViewport, WGPURenderPassEncoder, float, float, float, float, float, float)
V(wgpuRenderPipelineRelease, WGPURenderPipeline)
V(wgpuShaderModuleRelease, WGPUShaderModule)
H(WGPUTextureView, wgpuTextureCreateView, WGPUTexture, const WGPUTextureViewDescriptor*)
V(wgpuTextureDestroy, WGPUTexture)
V(wgpuTextureRelease, WGPUTexture)
V(wgpuTextureViewRelease, WGPUTextureView)
}
namespace omw::wg
{
    WGPUDevice device() { static WGPUDevice d = fake<WGPUDevice>(); return d; }
    WGPUQueue queue() { static WGPUQueue q = fake<WGPUQueue>(); return q; }
    bool deviceStarting() { return false; }
    WGPUTextureFormat surfaceFormat() { return WGPUTextureFormat_BGRA8Unorm; }
    bool hasFeature(WGPUFeatureName) { return false; }
    bool splitFrames() { return false; }
    bool setFrameHooks(const void*, BeforeSubmitHook, AfterSubmitHook) { return true; }
    void sceneOwnsSurface() {}
    bool acquireSurfaceTexture(WGPUTexture& t, int& w, int& h) { static WGPUTexture s = fake<WGPUTexture>(); t = s; w = 1920; h = 1080; return true; }
    void runBeforeSubmitHooks(WGPUCommandEncoder, WGPUTexture, int, int) {}
    void runAfterSubmitHooks() {}
#ifndef OMW_BENCH_WITH_GLQUIET // OT3-1029 osg-bench links the real wg_glquiet.cpp
    std::uint64_t hiddenGlSkippedCalls() { return 0; }
#endif
}
