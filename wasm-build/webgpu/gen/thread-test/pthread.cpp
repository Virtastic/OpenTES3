// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The same question for the engine's own tools (OT3-2573): a pthread that brings up its own device through emdawnwebgpu
// and draws to the page's canvas, handed to it as an OffscreenCanvas, while the page's main thread is blocked.
// build-pthread.sh builds it with the engine's flags; pthread.html is its page.
#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <stdexcept>

#include <emscripten.h>
#include <emscripten/atomic.h>
#include <emscripten/html5.h>
#include <emscripten/threading.h>
#include <pthread.h>
#include <webgpu/webgpu.h>

namespace
{
    std::atomic<int> frames{ 0 }, answered{ 0 }, state{ 0 }, mapped{ 0 }, sameThread{ 1 }, input{ 0 }, inputSeen{ 0 };
    std::atomic<WGPUDevice> theDevice{ nullptr };
    pthread_t render;
    WGPUInstance instance;
    WGPUAdapter adapter;
    WGPUDevice device;
    WGPUQueue queue;
    WGPUSurface surface;
    bool soft = true;
    std::int32_t listening = 0;

    void here() { if (!pthread_equal(pthread_self(), render)) sameThread = 0; } // a callback on the thread that asked?

    void configure(int w, int h)
    {
        WGPUSurfaceConfiguration c = WGPU_SURFACE_CONFIGURATION_INIT;
        c.device = device;
        c.format = WGPUTextureFormat_BGRA8Unorm;
        c.usage = WGPUTextureUsage_RenderAttachment | WGPUTextureUsage_CopySrc;
        c.width = w;
        c.height = h;
        wgpuSurfaceConfigure(surface, &c);
    }

    bool frame(double, void*)
    {
        const int n = ++frames;
        inputSeen = input.load();
        WGPUSurfaceTexture st = WGPU_SURFACE_TEXTURE_INIT;
        wgpuSurfaceGetCurrentTexture(surface, &st);
        if (!st.texture)
            return true;
        WGPUTextureView view = wgpuTextureCreateView(st.texture, nullptr);
        WGPUCommandEncoder enc = wgpuDeviceCreateCommandEncoder(device, nullptr);
        WGPURenderPassColorAttachment a = WGPU_RENDER_PASS_COLOR_ATTACHMENT_INIT;
        a.view = view;
        a.loadOp = WGPULoadOp_Clear;
        a.storeOp = WGPUStoreOp_Store;
        a.clearValue = { (n % 16) / 15.0, ((n >> 4) % 16) / 15.0, 0.5, 1.0 };
        WGPURenderPassDescriptor d = WGPU_RENDER_PASS_DESCRIPTOR_INIT;
        d.colorAttachmentCount = 1;
        d.colorAttachments = &a;
        WGPURenderPassEncoder p = wgpuCommandEncoderBeginRenderPass(enc, &d);
        wgpuRenderPassEncoderEnd(p);
        // Data out of the engine's own (shared, 64-bit) memory, as every upload would be.
        static WGPUBuffer buffer = nullptr;
        static float data[1024];
        if (!buffer)
        {
            WGPUBufferDescriptor b = WGPU_BUFFER_DESCRIPTOR_INIT;
            b.size = sizeof data;
            b.usage = WGPUBufferUsage_CopyDst | WGPUBufferUsage_CopySrc;
            buffer = wgpuDeviceCreateBuffer(device, &b);
        }
        data[0] = float(n);
        wgpuQueueWriteBuffer(queue, buffer, 0, data, sizeof data);
        if (n % 32 == 1)
        {
            WGPUBufferDescriptor b = WGPU_BUFFER_DESCRIPTOR_INIT;
            b.size = 16;
            b.usage = WGPUBufferUsage_CopyDst | WGPUBufferUsage_MapRead;
            WGPUBuffer read = wgpuDeviceCreateBuffer(device, &b);
            wgpuCommandEncoderCopyBufferToBuffer(enc, buffer, 0, read, 0, 16);
            WGPUCommandBuffer cb = wgpuCommandEncoderFinish(enc, nullptr);
            wgpuQueueSubmit(queue, 1, &cb);
            wgpuCommandBufferRelease(cb);
            WGPUBufferMapCallbackInfo m = WGPU_BUFFER_MAP_CALLBACK_INFO_INIT;
            m.mode = WGPUCallbackMode_AllowSpontaneous;
            m.userdata1 = read;
            m.callback = [](WGPUMapAsyncStatus s, WGPUStringView, void* u, void*) {
                here();
                float out[4] = {};
                if (s == WGPUMapAsyncStatus_Success && wgpuBufferReadMappedRange(static_cast<WGPUBuffer>(u), 0, out, 16) == WGPUStatus_Success && out[0] > 0)
                    ++mapped;
                wgpuBufferRelease(static_cast<WGPUBuffer>(u));
            };
            wgpuBufferMapAsync(read, WGPUMapMode_Read, 0, 16, m);
        }
        else
        {
            WGPUCommandBuffer cb = wgpuCommandEncoderFinish(enc, nullptr);
            wgpuQueueSubmit(queue, 1, &cb);
            wgpuCommandBufferRelease(cb);
        }
        WGPUQueueWorkDoneCallbackInfo w = WGPU_QUEUE_WORK_DONE_CALLBACK_INFO_INIT;
        w.mode = WGPUCallbackMode_AllowSpontaneous;
        w.callback = [](WGPUQueueWorkDoneStatus, WGPUStringView, void*, void*) { here(); ++answered; };
        wgpuQueueOnSubmittedWorkDone(queue, w);
        wgpuRenderPassEncoderRelease(p);
        wgpuCommandEncoderRelease(enc);
        wgpuTextureViewRelease(view);
        wgpuTextureRelease(st.texture);
        return true;
    }

    void start()
    {
        WGPURequestAdapterOptions o = WGPU_REQUEST_ADAPTER_OPTIONS_INIT;
        o.forceFallbackAdapter = soft;
        WGPURequestAdapterCallbackInfo a = WGPU_REQUEST_ADAPTER_CALLBACK_INFO_INIT;
        a.mode = WGPUCallbackMode_AllowSpontaneous;
        a.callback = [](WGPURequestAdapterStatus s, WGPUAdapter ad, WGPUStringView, void*, void*) {
            here();
            if (s != WGPURequestAdapterStatus_Success) { state = -1; return; }
            adapter = ad;
            WGPUDeviceDescriptor d = WGPU_DEVICE_DESCRIPTOR_INIT;
            WGPURequestDeviceCallbackInfo c = WGPU_REQUEST_DEVICE_CALLBACK_INFO_INIT;
            c.mode = WGPUCallbackMode_AllowSpontaneous;
            c.callback = [](WGPURequestDeviceStatus s2, WGPUDevice dev, WGPUStringView, void*, void*) {
                here();
                if (s2 != WGPURequestDeviceStatus_Success) { state = -2; return; }
                device = dev;
                queue = wgpuDeviceGetQueue(dev);
                WGPUEmscriptenSurfaceSourceCanvasHTMLSelector from = WGPU_EMSCRIPTEN_SURFACE_SOURCE_CANVAS_HTML_SELECTOR_INIT;
                from.selector = { "#c", 2 };
                WGPUSurfaceDescriptor sd = WGPU_SURFACE_DESCRIPTOR_INIT;
                sd.nextInChain = &from.chain;
                surface = wgpuInstanceCreateSurface(instance, &sd);
                if (!surface) { state = -3; return; }
                configure(320, 240);
                theDevice = dev;
                state = 1;
                emscripten_request_animation_frame_loop([](double t, void* u) -> bool { return frame(t, u); }, nullptr);
            };
            wgpuAdapterRequestDevice(ad, &d, c);
        };
        wgpuInstanceRequestAdapter(instance, &o, a);
    }

    void* threadMain(void*)
    {
        try { throw std::runtime_error("x"); } catch (const std::exception&) { } // wasm exceptions on this thread, as the engine has
        instance = wgpuCreateInstance(nullptr);
#ifdef OWN_HANDOVER
        // Without -sOFFSCREENCANVAS_SUPPORT, which would change the GL library of the WebGL2 renderer too: the page sends
        // the canvas to this worker, and it is given the name that wgpuInstanceCreateSurface looks up.
        EM_ASM({
            self.addEventListener("message", function(e) {
                if (!e.data || !e.data.omwCanvas) return;
                specialHTMLTargets["#c"] = e.data.omwCanvas;
                _t_canvasHere();
            });
            Atomics.store(HEAP32, $0 / 4, 1);
        }, &listening);
#else
        start();
#endif
        emscripten_exit_with_live_runtime(); // back to the event loop of this worker, alive
        return nullptr;
    }
}

extern "C"
{
    EMSCRIPTEN_KEEPALIVE int t_get(int i)
    {
        const std::atomic<int>* const v[] = { &state, &frames, &answered, &mapped, &sameThread, &inputSeen };
        return *v[i];
    }
    EMSCRIPTEN_KEEPALIVE void t_canvasHere() { start(); }
    // Page's thread, once the worker listens: the canvas leaves for it.
    EMSCRIPTEN_KEEPALIVE int t_handOver()
    {
#ifdef OWN_HANDOVER
        if (!emscripten_atomic_load_u32(&listening))
            return 0;
        EM_ASM({
            var c = document.getElementById("c").transferControlToOffscreen();
            PThread.pthreads[$0].postMessage({ omwCanvas: c }, [c]);
        }, render);
#endif
        return 1;
    }
    EMSCRIPTEN_KEEPALIVE void t_input(int i) { input = i; }
    // The render thread's device used from the page's thread: does it exist here?
    EMSCRIPTEN_KEEPALIVE int t_foreign()
    {
        return EM_ASM_INT({ return WebGPU.Internals.jsObjects[$0] ? 1 : 0; }, theDevice.load());
    }
    EMSCRIPTEN_KEEPALIVE int t_start(int software)
    {
        soft = software != 0;
        pthread_attr_t attr;
        pthread_attr_init(&attr);
#ifndef OWN_HANDOVER
        emscripten_pthread_attr_settransferredcanvases(&attr, "#c");
#endif
        return pthread_create(&render, &attr, threadMain, nullptr);
    }
}

int main() { return 0; }
