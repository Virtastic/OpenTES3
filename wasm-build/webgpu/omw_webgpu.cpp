// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-246 (WG4): WebGPU device bring-up for the browser engine.
//
// BUILT ONLY WITH OMW_WEBGPU=1 (wasm-build/link-openmw.sh compiles and links this file, with
// --use-port=emdawnwebgpu, only then). The default bake never sees it, so the WebGL2 engine is
// unchanged byte for byte. Nothing in openmw/ includes or calls it.
//
// What it does: on omw_webgpu_start() (called by play/index.html from onRuntimeInitialized, and
// only when the page chose WebGPU, OT3-255) it asks for an adapter (high-performance) and a
// device with the required + available optional features, configures a GPUCanvasContext on the
// canvas the page marked data-omw-surface="webgpu" (#canvas), and from then on clears and
// presents that surface once per animation frame, reconfiguring when the canvas size changes
// (window resize and the render-scale tiers both resize the canvas). Adapter, features and
// format are logged as [gpu] lines. OT3-960: a software adapter (the browser's fallback, or a CPU
// rasterizer by name: wg_adapter.hpp) is refused unless the page forced it (?gpufallback=1), and
// the adapter the engine got is handed to the page (omwWebGpuEngineAdapter). Device loss (not a
// deliberate destroy) is handed to the page's omwWebGpuDeviceLost, uncaptured errors to
// omwWebGpuError and a failed start to omwWebGpuStartFailed; each can send the tab back to WebGL2
// (OT3-255, omwWebGpuFail).
//
// The bring-up alone draws no scene: OSG still runs on WebGL2, whose CONTEXT the page takes from a
// hidden canvas (a canvas holds only one context type; play/index.html omwRouteGlContext, OT3-253),
// while SDL's '#canvas' (input, pointer lock, resizes) stays this visible canvas. WG6 replaces the
// clear with the scene; this proves the device, surface, resize, present and device-loss path.
//
// Async without ASYNCIFY/JSPI: every callback uses WGPUCallbackMode_AllowSpontaneous, so
// emdawnwebgpu fires it from the browser event loop; the state machine below only moves forward
// in those callbacks and the per-frame loop. All WebGPU calls happen on the main browser thread
// (the engine's main loop runs there; emdawnwebgpu objects cannot cross to a pthread).
//
// Written against Dawn's webgpu.h as shipped by emdawnwebgpu (WGPUStringView, CallbackInfo
// structs, wgpuAdapterGetInfo). UNBUILT when written: the first OMW_WEBGPU=1 bake is its compile
// check. docs/WEBGPU.md lists what to verify.

#include <webgpu/webgpu.h>

#include "wg_adapter.hpp"
#include "wg_losttrail.hpp"
#include "wg_split.hpp"
#include "wg_api.hpp"
#include "wg_device.hpp"
#include "wg_rtscope.hpp"
#include "wgpu_scene.hpp"

#include <emscripten/emscripten.h>
#include <emscripten/html5.h>

#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>

namespace
{
    // The page sets this attribute on #canvas (the visible canvas; only the WebGL context lives on
    // a hidden one, OT3-253), so the surface does not depend on how '#canvas' is resolved.
    const char* const kSurfaceSelector = "canvas[data-omw-surface=\"webgpu\"]";

    enum class State : int
    {
        Idle = 0,
        Requesting = 1,
        Running = 2,
        Failed = 3,
        Lost = 4,
    };

    struct Feature
    {
        WGPUFeatureName name;
        const char* label;
        bool required;
        bool plain; // kept on the last try too (startAgain): no other path in the engine
    };

    // Keep in step with OMW_GPU_FEATURES in play/index.html (the page decides with the same list).
    const Feature kFeatures[] = {
        { WGPUFeatureName_TextureCompressionBC, "texture-compression-bc", true, true },
        { WGPUFeatureName_Float32Filterable, "float32-filterable", false, true },
        { WGPUFeatureName_Depth32FloatStencil8, "depth32float-stencil8", false, false },
        { WGPUFeatureName_ClipDistances, "clip-distances", false, false },
        { WGPUFeatureName_TimestampQuery, "timestamp-query", false, false },
    };
    constexpr std::size_t kFeatureCount = sizeof(kFeatures) / sizeof(kFeatures[0]);

    struct Gpu
    {
        State state = State::Idle;
        WGPUInstance instance = nullptr;
        WGPUSurface surface = nullptr;
        WGPUAdapter adapter = nullptr;
        WGPUDevice device = nullptr;
        WGPUQueue queue = nullptr;
        WGPUTextureFormat format = WGPUTextureFormat_Undefined;
        int width = 0;
        int height = 0;
        std::uint64_t frames = 0;
        // Bit i set: kFeatures[i] was requested on the device (omw::wg::hasFeature).
        std::uint32_t features = 0;
        std::uint64_t maxBufferSize = 0; // OT3-1821
        bool splitFrames = false; // finding 824
        // OT3-1822: canvas textures still to be made inside error scopes (after a configure), and the
        // time until which none is asked for because the last one could not be made.
        int guardedAcquires = 2; // from the first: the bring-up has configured this size already
        double surfaceHeldUntil = 0.0;
        // WG6: the scene encodes and submits the frame itself (wg_device.hpp sceneOwnsSurface).
        bool sceneOwnsSurface = false;
        // Finding 820: starts refused so far, and whether this one leaves the optional features out.
        int failedStarts = 0;
        bool plain = false;
        bool taken = false; // this device was handed to the engine, which may have made something with it
        // OT3-3339: main() loads the first area while the prepared shaders are made: until it is over the engine
        // sees what it saw before (deviceStarting), a device that is still on its way.
        bool firstLoad = false;
    };

    // WG9-WG12 frame hooks (wg_device.hpp). Slots, not a vector: no allocation per frame.
    struct FrameHooks
    {
        const void* owner = nullptr;
        omw::wg::BeforeSubmitHook before = nullptr;
        omw::wg::AfterSubmitHook after = nullptr;
    };
    FrameHooks gHooks[omw::wg::kMaxFrameHooks];

    Gpu g;

    WGPUStringView sv(const char* s)
    {
        WGPUStringView v;
        v.data = s;
        v.length = WGPU_STRLEN;
        return v;
    }

    // A WGPUStringView from the API is not necessarily NUL-terminated.
    std::string str(WGPUStringView v)
    {
        if (v.data == nullptr)
            return std::string();
        if (v.length == WGPU_STRLEN)
            return std::string(v.data);
        return std::string(v.data, v.length);
    }

    void fail(const char* what, const std::string& detail)
    {
        g.state = State::Failed;
        std::printf("[gpu] start failed: %s%s%s\n", what, detail.empty() ? "" : ": ", detail.c_str());
        // OT3-255: the page chose WebGPU and gave #canvas to it, so a start that fails here would
        // leave a black screen; the page falls back to WebGL2 (play/index.html omwWebGpuFail).
        EM_ASM(
            {
                if (typeof window !== 'undefined' && window.omwWebGpuStartFailed)
                    window.omwWebGpuStartFailed(UTF8ToString($0), UTF8ToString($1));
            },
            what, detail.c_str());
    }

    void requestAdapter();

    // Finding 820: a start that was refused, tried again a moment later (wg_adapter.hpp startAgain). False:
    // out of tries, and the caller fails or reports the loss. Only while nothing was made with the device.
    bool startAgain(const char* what, const std::string& detail)
    {
        const omw::wg::adapter::StartRetry r = omw::wg::adapter::startAgain(++g.failedStarts);
        if (!r.again)
            return false;
        std::printf("[gpu] start refused (%s: %s), asking again in %d ms%s\n", what, detail.c_str(), r.delayMs,
            r.plain ? " without the optional features" : "");
        g.state = State::Requesting;
        if (g.queue)
            wgpuQueueRelease(g.queue);
        if (g.device)
            wgpuDeviceRelease(g.device);
        if (g.adapter)
            wgpuAdapterRelease(g.adapter);
        g.queue = nullptr;
        g.device = nullptr;
        g.adapter = nullptr;
        g.plain = r.plain;
        g.guardedAcquires = 2;
        g.surfaceHeldUntil = 0.0;
        emscripten_async_call([](void*) { requestAdapter(); }, nullptr, r.delayMs);
        return true;
    }

    void notifyPageLost(int reason, const std::string& message)
    {
        // EM_ASM marshals a pointer argument by its signature ('p', i64 under MEMORY64) into a
        // JS Number, which UTF8ToString accepts. Verify at the first bake (docs/WEBGPU.md WG4).
        EM_ASM(
            {
                var msg = UTF8ToString($1);
                if (typeof window !== 'undefined' && window.omwWebGpuDeviceLost)
                    window.omwWebGpuDeviceLost($0, msg);
            },
            reason, message.c_str());
    }

    bool canvasSize(int& w, int& h)
    {
        return emscripten_get_canvas_element_size(kSurfaceSelector, &w, &h) == EMSCRIPTEN_RESULT_SUCCESS
            && w > 0 && h > 0;
    }

    void configure(int w, int h)
    {
        WGPUSurfaceConfiguration cfg = {};
        cfg.device = g.device;
        cfg.format = g.format;
        // CopySrc so WG12's readback (screenshots, thumbnails, harness probes) can copy the frame.
        cfg.usage = WGPUTextureUsage_RenderAttachment | WGPUTextureUsage_CopySrc;
        cfg.width = static_cast<std::uint32_t>(w);
        cfg.height = static_cast<std::uint32_t>(h);
        // Opaque: the WebGL2 path forces alpha:false for the same reason (play/index.html getContext hook).
        cfg.alphaMode = WGPUCompositeAlphaMode_Opaque;
        cfg.presentMode = WGPUPresentMode_Fifo;
        wgpuSurfaceConfigure(g.surface, &cfg);
        g.width = w;
        g.height = h;
        std::printf("[gpu] surface configured %dx%d\n", w, h);
    }

    // The canvas's texture for this frame, at the canvas's size, or false. OT3-1822: a canvas the GPU has
    // no memory (or no size) for fails here, and with it every frame, so the first textures of a size
    // are made inside error scopes; after a failure none is asked for until the canvas changes or a
    // moment has passed (holdSurface).
    bool currentTexture(int w, int h, WGPUSurfaceTexture& st)
    {
        const bool resized = w != g.width || h != g.height;
        if (resized)
            g.guardedAcquires = 2;
        else if (g.surfaceHeldUntil > 0.0)
        {
            if (emscripten_get_now() < g.surfaceHeldUntil)
                return false;
            g.guardedAcquires = 2;
        }
        g.surfaceHeldUntil = 0.0;
        const bool guard = g.guardedAcquires > 0;
        if (guard)
        {
            --g.guardedAcquires;
            omw::wg::rtguard::beginSurface();
        }
        if (resized)
            configure(w, h);
        wgpuSurfaceGetCurrentTexture(g.surface, &st);
        if (guard)
            omw::wg::rtguard::endSurface(w, h);
        if (st.status != WGPUSurfaceGetCurrentTextureStatus_SuccessOptimal
            && st.status != WGPUSurfaceGetCurrentTextureStatus_SuccessSuboptimal)
        {
            if (st.texture)
                wgpuTextureRelease(st.texture);
            return false;
        }
        return true;
    }

    void drawFrame()
    {
        // OT3-920: no GL storage, uploads or draws on the hidden canvas while WebGPU runs.
        omw::wg::quietHiddenGl();
        if (g.sceneOwnsSurface)
            return; // wgpu_scene.cpp presents from the engine's frame
        int w = 0, h = 0;
        if (!canvasSize(w, h))
            return;
        // OT3-1822: this frame is behind the loading screen, so after a failure it does not try the same
        // canvas again: the page's resize waits for the engine.
        if (g.surfaceHeldUntil > 0.0 && w == g.width && h == g.height)
            return;
        WGPUSurfaceTexture st = {};
        if (!currentTexture(w, h, st))
            return;
        omw::wg::rtguard::frameOpened();

        WGPUTextureView view = wgpuTextureCreateView(st.texture, nullptr);
        WGPUCommandEncoder enc = wgpuDeviceCreateCommandEncoder(g.device, nullptr);

        WGPURenderPassColorAttachment color = {};
        color.view = view;
        color.depthSlice = WGPU_DEPTH_SLICE_UNDEFINED;
        color.loadOp = WGPULoadOp_Clear;
        color.storeOp = WGPUStoreOp_Store;
        // The loading-screen ink (play/index.html #loading): a cleared frame that reads as "on".
        color.clearValue = WGPUColor{ 0.055, 0.043, 0.031, 1.0 };

        WGPURenderPassDescriptor pass = {};
        pass.colorAttachmentCount = 1;
        pass.colorAttachments = &color;
        WGPURenderPassEncoder rp = wgpuCommandEncoderBeginRenderPass(enc, &pass);
        // WG6: the scene's render bundles / draws go here.
        wgpuRenderPassEncoderEnd(rp);
        wgpuRenderPassEncoderRelease(rp);

        for (const FrameHooks& hk : gHooks)
            if (hk.owner != nullptr && hk.before != nullptr)
                hk.before(enc, st.texture, w, h);

        WGPUCommandBuffer cmd = wgpuCommandEncoderFinish(enc, nullptr);
        wgpuQueueSubmit(g.queue, 1, &cmd);
        omw::wg::rtguard::frameSubmitted();
        for (const FrameHooks& hk : gHooks)
            if (hk.owner != nullptr && hk.after != nullptr)
                hk.after();

        wgpuCommandBufferRelease(cmd);
        wgpuCommandEncoderRelease(enc);
        wgpuTextureViewRelease(view);
        wgpuTextureRelease(st.texture);
        // No wgpuSurfacePresent on the web: the browser presents the canvas after this task.
        if (++g.frames == 1)
            std::printf("[gpu] first frame presented\n");
    }

    bool onAnimationFrame(double /*time*/, void* user)
    {
        // Stops the loop after a loss or failure, and a refused device's loop once another one runs.
        if (g.state != State::Running || user != g.device)
            return false;
        drawFrame();
        return true;
    }

    void onUncapturedError(WGPUDevice const* /*device*/, WGPUErrorType type, WGPUStringView message,
        void* /*u1*/, void* /*u2*/)
    {
        const std::string msg = str(message);
        // OT3-1822: a canvas texture that failed later than its first frames: the same step down, once
        // (the frames already recorded with it say it again).
        if (omw::wg::rtguard::isSurfaceFailure(msg))
        {
            if (g.surfaceHeldUntil <= emscripten_get_now())
                omw::wg::rtguard::surfaceFailed(g.width, g.height);
            return;
        }
        std::printf("[gpu] error type=%d: %s\n", static_cast<int>(type), msg.c_str());
        // OT3-255: the page counts these; a burst (OMW_GPU_ERROR_LIMIT: a pipeline or bind group
        // that fails every frame) sends the tab back to WebGL2 (play/index.html omwWebGpuError).
        EM_ASM(
            {
                if (typeof window !== 'undefined' && window.omwWebGpuError)
                    window.omwWebGpuError($0, UTF8ToString($1));
            },
            static_cast<int>(type), msg.c_str());
    }

    void onDeviceLost(WGPUDevice const* device, WGPUDeviceLostReason reason, WGPUStringView message,
        void* /*u1*/, void* /*u2*/)
    {
        // FailedCreation: onDevice hears of it too, and tries again.
        const omw::wg::adapter::Loss kind = reason == WGPUDeviceLostReason_Destroyed ? omw::wg::adapter::Loss::Destroyed
            : reason == WGPUDeviceLostReason_CallbackCancelled || reason == WGPUDeviceLostReason_FailedCreation
            ? omw::wg::adapter::Loss::Teardown
            : omw::wg::adapter::Loss::Unknown;
        const bool ours = device == nullptr || *device == nullptr || *device == g.device;
        if (!omw::wg::adapter::lossIsReal(kind, g.state == State::Running, ours))
            return;
        const std::string msg = str(message);
        // Dead on arrival (Chrome fulfils requestDevice with a lost device when the GPU process is gone).
        if (g.state == State::Running && !g.taken && startAgain("device lost", msg))
            return;
        g.state = State::Lost;
        omw::wg::hiddenGlLoud();
        std::printf("[gpu] device lost reason=%d: %s\n", static_cast<int>(reason), msg.c_str());
        const double now = emscripten_get_now();
        std::printf("[gpu] at the loss: %s%s\n", omw::wg::lost::gTrail.verdict(now),
            omw::wg::lost::gTrail.describe(now).c_str());
        notifyPageLost(static_cast<int>(reason), msg);
    }

    void onDevice(WGPURequestDeviceStatus status, WGPUDevice device, WGPUStringView message, void* /*u1*/,
        void* /*u2*/)
    {
        if (status != WGPURequestDeviceStatus_Success || device == nullptr)
        {
            if (!startAgain("requestDevice", str(message)))
                fail("requestDevice", str(message));
            return;
        }
        g.device = device;
        g.queue = wgpuDeviceGetQueue(device);
        WGPULimits deviceLimits = WGPU_LIMITS_INIT;
        if (wgpuDeviceGetLimits(device, &deviceLimits) == WGPUStatus_Success)
            g.maxBufferSize = deviceLimits.maxBufferSize;

        WGPUSurfaceCapabilities caps = {};
        if (wgpuSurfaceGetCapabilities(g.surface, g.adapter, &caps) == WGPUStatus_Success && caps.formatCount > 0)
            g.format = caps.formats[0]; // the preferred canvas format comes first
        else
            g.format = WGPUTextureFormat_BGRA8Unorm;
        wgpuSurfaceCapabilitiesFreeMembers(caps);
        std::printf("[gpu] device ready, surface format=%d\n", static_cast<int>(g.format));

        int w = 0, h = 0;
        if (!canvasSize(w, h))
            return fail("canvas", std::string("no element matches ") + kSurfaceSelector);
        configure(w, h);
        g.state = State::Running;
        emscripten_request_animation_frame_loop(onAnimationFrame, g.device);
    }

    void onAdapter(WGPURequestAdapterStatus status, WGPUAdapter adapter, WGPUStringView message, void* /*u1*/,
        void* /*u2*/)
    {
        if (status != WGPURequestAdapterStatus_Success || adapter == nullptr)
        {
            if (!startAgain("requestAdapter", str(message)))
                fail("requestAdapter", str(message));
            return;
        }
        g.adapter = adapter;

        // OT3-960: WebGPU must run on the GPU. The adapter is read, handed to the page (it replaces
        // the probe's in telemetry, the Settings row and the harness's check: this is the adapter
        // that draws) and refused when it is a software one (wg_adapter.hpp), unless the page was
        // opened with ?gpufallback=1 (window.__omwAllowSoftwareGpu). The page then reloads the tab
        // onto WebGL2 (play/index.html omwWebGpuStartFailed 'software-adapter').
        WGPUAdapterInfo info = {};
        std::string vendor, architecture, device, description;
        bool cpuType = false;
        if (wgpuAdapterGetInfo(adapter, &info) == WGPUStatus_Success)
        {
            vendor = str(info.vendor);
            architecture = str(info.architecture);
            device = str(info.device);
            description = str(info.description);
            // emdawnwebgpu sets CPU exactly when GPUAdapterInfo.isFallbackAdapter is true.
            cpuType = info.adapterType == WGPUAdapterType_CPU;
            wgpuAdapterInfoFreeMembers(info);
        }
        const char* software = omw::wg::adapter::softwareReason(cpuType, vendor, architecture, device, description);
        // Replaces the WebGL2 path's "[gl] renderer:" line.
        std::printf("[gpu] adapter: %s/%s (%s; %s)%s%s\n", vendor.c_str(), architecture.c_str(), device.c_str(),
            description.c_str(), software ? " software=" : "", software ? software : "");
        g.splitFrames = omw::wg::split::wanted(vendor, architecture, EM_ASM_INT({
            var m = /[?&]wgsplit=([01])(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
            return m ? Number(m[1]) : -1;
        }));
        if (g.splitFrames)
            std::printf("[gpu] frames go to the card in pieces (finding 824; ?wgsplit=0 for one)\n");
        EM_ASM(
            {
                if (typeof window !== 'undefined' && window.omwWebGpuEngineAdapter)
                    window.omwWebGpuEngineAdapter(
                        UTF8ToString($0), UTF8ToString($1), UTF8ToString($2), UTF8ToString($3), $4 !== 0);
            },
            vendor.c_str(), architecture.c_str(), device.c_str(), description.c_str(), cpuType ? 1 : 0);
        const bool forced = EM_ASM_INT({ return (typeof window !== 'undefined' && window.__omwAllowSoftwareGpu) ? 1 : 0; }) != 0;
        if (omw::wg::adapter::refuse(software, forced))
            return fail("software-adapter",
                std::string(software) + ": " + vendor + "/" + architecture + (description.empty() ? "" : " " + description));
        if (software)
            std::printf("[gpu] software adapter allowed (?gpufallback=1): WebGPU draws on the CPU\n");

        WGPUFeatureName want[kFeatureCount];
        std::size_t n = 0;
        std::string have, missing;
        g.features = 0;
        // OT3-2037: a GPU without BC textures (Mali), on any GPU: every DXT texture is decoded on upload.
        const bool noBc = EM_ASM_INT({ return /[?&]wgnobc=1(&|$)/.test(location.search) ? 1 : 0; }) != 0;
        for (std::size_t i = 0; i < kFeatureCount; ++i)
        {
            const Feature& f = kFeatures[i];
            if (g.plain && !f.plain)
                continue; // finding 820
            const bool masked = noBc && f.name == WGPUFeatureName_TextureCompressionBC;
            const bool ok = !masked && wgpuAdapterHasFeature(adapter, f.name);
            if (ok)
            {
                want[n++] = f.name;
                g.features |= 1u << i;
            }
            std::string& list = ok ? have : missing;
            list += list.empty() ? "" : ",";
            list += f.label;
            if (!ok && f.required && !masked)
                return fail("required feature missing", f.label);
        }
        std::printf("[gpu] features: have=%s missing=%s\n", have.empty() ? "none" : have.c_str(),
            missing.empty() ? "none" : missing.c_str());

        WGPUDeviceDescriptor desc = {};
        desc.label = sv("openmw");
        desc.requiredFeatureCount = n;
        desc.requiredFeatures = want;
        // OT3-1790: a canvas past 8192 px (hi-DPI ultrawide) needs the adapter's larger texture limit.
        WGPULimits adapterLimits = WGPU_LIMITS_INIT;
        const std::uint32_t adapterMax = wgpuAdapterGetLimits(adapter, &adapterLimits) == WGPUStatus_Success
            ? adapterLimits.maxTextureDimension2D
            : 0;
        WGPULimits limits = WGPU_LIMITS_INIT;
        limits.maxTextureDimension2D = omw::wg::adapter::wantedMaxTexture2D(adapterMax);
        desc.requiredLimits = &limits;
        std::printf("[gpu] limits: maxTextureDimension2D=%u (adapter %u)\n", limits.maxTextureDimension2D, adapterMax);
        desc.deviceLostCallbackInfo.mode = WGPUCallbackMode_AllowSpontaneous;
        desc.deviceLostCallbackInfo.callback = onDeviceLost;
        desc.uncapturedErrorCallbackInfo.callback = onUncapturedError;

        WGPURequestDeviceCallbackInfo cb = {};
        cb.mode = WGPUCallbackMode_AllowSpontaneous;
        cb.callback = onDevice;
        wgpuAdapterRequestDevice(adapter, &desc, cb);
    }

    void requestAdapter()
    {
        WGPURequestAdapterOptions opts = {};
        opts.powerPreference = WGPUPowerPreference_HighPerformance;
        // OT3-960: never ask for the fallback (software) adapter; one handed out anyway is refused
        // in onAdapter.
        opts.forceFallbackAdapter = WGPU_FALSE;
        opts.compatibleSurface = g.surface;
        WGPURequestAdapterCallbackInfo cb = {};
        cb.mode = WGPUCallbackMode_AllowSpontaneous;
        cb.callback = onAdapter;
        wgpuInstanceRequestAdapter(g.instance, &opts, cb);
    }
}

extern "C"
{
    // 1 when the request went out (the device arrives asynchronously), 0 when it could not start.
    EMSCRIPTEN_KEEPALIVE int omw_webgpu_start()
    {
        if (g.state != State::Idle)
            return g.state == State::Failed ? 0 : 1;
        g.state = State::Requesting;
        // WG6: record OSG's draws for WebGPU (the viewer does not exist yet; see the bridge).
        omw::wg::installSceneBridge();
        // WG12: keep a whole-canvas grab fresh so glReadPixels (F12, save thumbnails) can answer at
        // once (wg_readpixels.cpp). The frame hooks run only once the device draws.
        omw::wg::readback::armWarmGrabs();

        g.instance = wgpuCreateInstance(nullptr);
        if (g.instance == nullptr)
            return fail("wgpuCreateInstance", std::string()), 0;

        WGPUEmscriptenSurfaceSourceCanvasHTMLSelector canvas = {};
        canvas.chain.sType = WGPUSType_EmscriptenSurfaceSourceCanvasHTMLSelector;
        canvas.selector = sv(kSurfaceSelector);
        WGPUSurfaceDescriptor sd = {};
        sd.nextInChain = &canvas.chain;
        sd.label = sv("omw-canvas");
        g.surface = wgpuInstanceCreateSurface(g.instance, &sd);
        if (g.surface == nullptr)
            return fail("createSurface", kSurfaceSelector), 0;

        requestAdapter();
        std::printf("[gpu] requesting adapter (high-performance)\n");
        return 1;
    }

    // 0 idle, 1 requesting, 2 running, 3 failed, 4 lost. For the page, the harness and selftest.
    EMSCRIPTEN_KEEPALIVE int omw_webgpu_state()
    {
        return static_cast<int>(g.state);
    }

    // OT3-3339 (?wgprepare=): the page calls this right before main(), once the device runs. While main() loads the
    // first area no event of the browser arrives, so nothing can be topped up: `most` prepared pipelines are asked for
    // now, and the browser's graphics process makes them meanwhile. How many were asked for; 0 without a device.
    EMSCRIPTEN_KEEPALIVE int omw_webgpu_prepare(int most)
    {
        if (g.state != State::Running || g.firstLoad || most <= 0)
            return 0;
        const std::size_t n = OmwWgpu::Scene::instance().prepare(static_cast<std::size_t>(most));
        g.firstLoad = true;
        std::printf("[gpu] %zu prepared shaders asked for before the first area\n", n);
        return static_cast<int>(n);
    }

    // The page calls this when main() has returned or thrown.
    EMSCRIPTEN_KEEPALIVE void omw_webgpu_first_load_done()
    {
        g.firstLoad = false;
    }

    // Frames presented so far (a harness probe that the loop is alive).
    EMSCRIPTEN_KEEPALIVE double omw_webgpu_frames()
    {
        return static_cast<double>(g.frames);
    }

    // Finding 1319: the frame whose work the GPU was given and has not finished, 0 = none; and how many pipelines were
    // made just before it (wg_losttrail.hpp). The page asks once a second.
    EMSCRIPTEN_KEEPALIVE double omw_webgpu_stuck_frame()
    {
        return static_cast<double>(omw::wg::lost::gTrail.stuckFrame());
    }

    EMSCRIPTEN_KEEPALIVE double omw_webgpu_stuck_pipelines()
    {
        return static_cast<double>(omw::wg::lost::gTrail.stuckPipelines());
    }

    // OT3-2107: the page gives such a frame up: what it held.
    EMSCRIPTEN_KEEPALIVE void omw_webgpu_tell_stuck()
    {
        std::printf("[gpu] at the hang: %s\n", omw::wg::lost::gTrail.describe(emscripten_get_now()).c_str());
    }
}

// wg_device.hpp: the device for the WG9-WG12 helpers (wg_*.cpp).
namespace omw::wg
{
    WGPUDevice device()
    {
        if (g.state != State::Running || g.firstLoad)
            return nullptr;
        g.taken = true;
        return g.device;
    }

    WGPUQueue queue()
    {
        return g.state == State::Running && !g.firstLoad ? g.queue : nullptr;
    }

    bool deviceStarting()
    {
        return g.state == State::Requesting || (g.state == State::Running && g.firstLoad);
    }

    WGPUTextureFormat surfaceFormat()
    {
        return g.format;
    }

    void reportError(WGPUErrorType type, WGPUStringView message)
    {
        onUncapturedError(nullptr, type, message, nullptr, nullptr);
    }

    void holdSurface()
    {
        g.surfaceHeldUntil = emscripten_get_now() + 1500.0;
    }

    bool splitFrames()
    {
        return g.splitFrames;
    }

    std::uint64_t maxBufferSize()
    {
        return g.maxBufferSize;
    }

    bool hasFeature(WGPUFeatureName feature)
    {
        for (std::size_t i = 0; i < kFeatureCount; ++i)
            if (kFeatures[i].name == feature)
                return (g.features & (1u << i)) != 0;
        return false;
    }

    bool setFrameHooks(const void* owner, BeforeSubmitHook before, AfterSubmitHook after)
    {
        FrameHooks* freeSlot = nullptr;
        for (FrameHooks& hk : gHooks)
        {
            if (hk.owner == owner)
            {
                if (before == nullptr && after == nullptr)
                    hk = FrameHooks{};
                else
                    hk.before = before, hk.after = after;
                return true;
            }
            if (hk.owner == nullptr && freeSlot == nullptr)
                freeSlot = &hk;
        }
        if (before == nullptr && after == nullptr)
            return true;
        if (freeSlot == nullptr)
            return false;
        *freeSlot = FrameHooks{ owner, before, after };
        return true;
    }
}

// wg_device.hpp, WG6 part: the scene backend presents the frame itself.
namespace omw::wg
{
    void sceneOwnsSurface()
    {
        if (!g.sceneOwnsSurface)
            std::printf("[gpu] scene presents the surface\n");
        g.sceneOwnsSurface = true;
    }

    bool acquireSurfaceTexture(WGPUTexture& texture, int& width, int& height)
    {
        texture = nullptr;
        if (g.state != State::Running)
            return false;
        int w = 0, h = 0;
        if (!canvasSize(w, h))
            return false;
        WGPUSurfaceTexture st = {};
        if (!currentTexture(w, h, st))
            return false;
        texture = st.texture;
        width = w;
        height = h;
        if (++g.frames == 1)
            std::printf("[gpu] first frame presented\n");
        return true;
    }

    void runBeforeSubmitHooks(WGPUCommandEncoder encoder, WGPUTexture surface, int width, int height)
    {
        for (const FrameHooks& hk : gHooks)
            if (hk.owner != nullptr && hk.before != nullptr)
                hk.before(encoder, surface, width, height);
    }

    void runAfterSubmitHooks()
    {
        // Finding 1315: a hidden tab has no animation frames (drawFrame), and a game reloaded there filled the
        // hidden GL context until it was looked at. Here every camera of the frame has drawn.
        if (!hiddenGlQuiet())
            quietHiddenGl();
        for (const FrameHooks& hk : gHooks)
            if (hk.owner != nullptr && hk.after != nullptr)
                hk.after();
    }
}
