// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-254 (WG12): async readback on WebGPU. Built ONLY with OMW_WEBGPU=1.
//
// One helper for every reader: request(rect) -> the copy is encoded into the frame's command
// buffer (from the frame hook for a whole-canvas grab, or from encodeAt() where the WG6 recording
// reaches the point the GL reader ran, e.g. the HUD camera's bin 100 for F12 so the GUI is not in
// the shot) -> after submit mapAsync -> the callback gets RGB(A) bytes in GL row order, a frame or
// more later, in a browser task. Two MapRead buffers, reused; a buffer is replaced only when a
// request is larger than it (a canvas resize), never per request.
//
// No ASYNCIFY/JSPI: mapAsync uses WGPUCallbackMode_AllowSpontaneous like the bring-up. A caller
// must never block the main thread waiting for the result (the callback could never run): the
// synchronous ScreenshotManager::screenshot path takes latestGrab() instead (wg_readback.hpp).
//
// The engine's synchronous readers (F12 through osgViewer::ScreenCaptureHandler, the save thumbnail
// through screenshotmanager.cpp) reach this through glReadPixels, which the WebGPU bake defines
// (wg_readpixels.cpp): a canvas read is answered from latestGrab(), kept fresh by the warm grabs
// below (armWarmGrabs, from omw_webgpu_start). openmw/ is not edited. Not here yet: globalmap.cpp
// cpuCopy (an FBO read: an RTT request at the overlay camera, needs WG6/WG11's targets). The
// local-map GPU readback diagnostic was removed from OpenTES3 (OT3-521) and is deliberately NOT
// reintroduced: nothing here reads back per cell.
//
// UNBUILT when written: the first OMW_WEBGPU=1 bake is its compile check.

#include "wg_api.hpp"
#include "wg_device.hpp"
#include "wg_readback.hpp"

#include <cstdint>
#include <cstdio>
#include <vector>

namespace omw::wg::readback
{
    namespace
    {
        constexpr std::size_t kSlots = 2;
        constexpr std::uint64_t kGrabCookie = ~std::uint64_t(0);

        struct Pending
        {
            Callback cb = nullptr;
            void* user = nullptr;
        };

        struct Buffer
        {
            WGPUBuffer buffer = nullptr;
            std::uint64_t capacity = 0;
            std::uint32_t rowBytes = 0;
            std::uint32_t w = 0, h = 0;
            SrcFormat fmt = SrcFormat::RGBA8;
        };

        Slots gSlots(kSlots);
        Buffer gBuffers[kSlots];
        std::vector<Pending> gPending; // indexed by cookie
        LatestGrab gLatest;
        std::uint64_t gFrame = 0;
        bool gHooked = false;
        int gGrabsInFlight = 0;
        // Warm grabs (armWarmGrabs): the frame hook keeps latestGrab() at most kWarmEveryFrames old so
        // glReadPixels (wg_readpixels.cpp) can answer a synchronous reader at once.
        bool gWarm = false;
        bool gEverRequestedGrab = false;
        std::uint64_t gLastGrabRequest = 0;
        constexpr int kWholeCanvas = 1 << 15; // encodeAt clamps the rect to the texture

        bool srcFormat(WGPUTextureFormat f, SrcFormat& out)
        {
            if (f == WGPUTextureFormat_BGRA8Unorm || f == WGPUTextureFormat_BGRA8UnormSrgb)
                return out = SrcFormat::BGRA8, true;
            if (f == WGPUTextureFormat_RGBA8Unorm || f == WGPUTextureFormat_RGBA8UnormSrgb)
                return out = SrcFormat::RGBA8, true;
            return false;
        }

        void deliver(const Request& r, const std::uint8_t* px, int w, int h, bool ok)
        {
            if (r.cookie == kGrabCookie)
            {
                --gGrabsInFlight;
                if (ok)
                    gLatest.store(std::vector<std::uint8_t>(px, px + std::size_t(w) * h * r.outChannels), w, h,
                        r.outChannels, gFrame);
                return;
            }
            if (r.cookie < gPending.size() && gPending[r.cookie].cb)
            {
                Pending p = gPending[r.cookie];
                gPending[r.cookie] = Pending{};
                p.cb(p.user, ok ? px : nullptr, w, h, r.outChannels, ok);
            }
        }

        void onMapped(WGPUMapAsyncStatus status, WGPUStringView /*message*/, void* u1, void* /*u2*/)
        {
            const int i = static_cast<int>(reinterpret_cast<std::intptr_t>(u1));
            Buffer& b = gBuffers[i];
            const Request r = gSlots.mapped(i);
            if (status != WGPUMapAsyncStatus_Success)
            {
                std::printf("[gpu] readback map failed status=%d\n", static_cast<int>(status));
                deliver(r, nullptr, 0, 0, false);
                return;
            }
            const auto* src = static_cast<const std::uint8_t*>(
                wgpuBufferGetConstMappedRange(b.buffer, 0, std::size_t(b.rowBytes) * b.h));
            std::vector<std::uint8_t> out(std::size_t(b.w) * b.h * std::size_t(r.outChannels));
            if (src)
                unpack(src, b.rowBytes, b.w, b.h, b.fmt, r.surface, r.outChannels, out.data());
            wgpuBufferUnmap(b.buffer);
            deliver(r, out.data(), int(b.w), int(b.h), src != nullptr);
        }

        void afterSubmit()
        {
            for (int i : gSlots.submitted())
            {
                Buffer& b = gBuffers[i];
                WGPUBufferMapCallbackInfo cb = {};
                cb.mode = WGPUCallbackMode_AllowSpontaneous;
                cb.callback = onMapped;
                cb.userdata1 = reinterpret_cast<void*>(static_cast<std::intptr_t>(i));
                wgpuBufferMapAsync(b.buffer, WGPUMapMode_Read, 0, std::size_t(b.rowBytes) * b.h, cb);
            }
        }

        void beforeSubmit(WGPUCommandEncoder enc, WGPUTexture surface, int w, int h)
        {
            ++gFrame;
            if (gWarm && warmGrabDue(gFrame, gEverRequestedGrab, gLastGrabRequest, gGrabsInFlight > 0))
                requestGrab(kWholeCanvas, kWholeCanvas);
            // Whole-canvas requests are served here, after every pass of the frame.
            encodeAt(enc, surface, w, h, surfaceFormat(), Surface::Canvas);
        }

        void hook()
        {
            if (!gHooked)
                gHooked = setFrameHooks(&gSlots, beforeSubmit, afterSubmit);
        }
    }

    // Encode the next queued copy from `texture` (texW x texH, `format`, `surface` kind) into this
    // frame's encoder. The frame hook calls it for the canvas; the WG6 recording calls it at the
    // point a GL reader ran (before the GUI for F12/thumbnails) with the texture it has there.
    void encodeAt(WGPUCommandEncoder enc, WGPUTexture texture, int texW, int texH, WGPUTextureFormat format,
        Surface surface)
    {
        const int i = gSlots.takeForEncode(gFrame);
        if (i < 0)
            return;
        Request r = gSlots.slot(i).req;
        SrcFormat fmt;
        if (texture == nullptr || !srcFormat(format, fmt))
        {
            gSlots.mapped(i);
            deliver(r, nullptr, 0, 0, false);
            return;
        }
        if (r.surface != surface)
        {
            gSlots.abandon(i); // meant for another texture (an RTT): wait for its encodeAt
            return;
        }
        // Clamp the rect to the texture (the canvas may have been resized since the request).
        int x = r.x < 0 ? 0 : r.x, y = r.y < 0 ? 0 : r.y;
        int w = r.w, h = r.h;
        if (x + w > texW)
            w = texW - x;
        if (y + h > texH)
            h = texH - y;
        if (w <= 0 || h <= 0)
        {
            gSlots.mapped(i);
            deliver(r, nullptr, 0, 0, false);
            return;
        }

        Buffer& b = gBuffers[i];
        const std::uint64_t need = bufferSize(std::uint32_t(w), std::uint32_t(h), 4);
        if (b.capacity < need)
        {
            if (b.buffer)
            {
                wgpuBufferDestroy(b.buffer);
                wgpuBufferRelease(b.buffer);
            }
            WGPUBufferDescriptor bd = {};
            bd.label = WGPUStringView{ "omw-readback", WGPU_STRLEN };
            bd.usage = WGPUBufferUsage_MapRead | WGPUBufferUsage_CopyDst;
            bd.size = need;
            b.buffer = wgpuDeviceCreateBuffer(device(), &bd);
            b.capacity = need;
        }
        b.rowBytes = alignedBytesPerRow(std::uint32_t(w), 4);
        b.w = std::uint32_t(w);
        b.h = std::uint32_t(h);
        b.fmt = fmt;

        WGPUTexelCopyTextureInfo src = {};
        src.texture = texture;
        src.mipLevel = 0;
        src.origin = WGPUOrigin3D{ std::uint32_t(x), copyOriginY(y, h, texH, surface), 0 };
        src.aspect = WGPUTextureAspect_All;
        WGPUTexelCopyBufferInfo dst = {};
        dst.buffer = b.buffer;
        dst.layout.offset = 0;
        dst.layout.bytesPerRow = b.rowBytes;
        dst.layout.rowsPerImage = b.h;
        WGPUExtent3D size{ b.w, b.h, 1 };
        wgpuCommandEncoderCopyTextureToBuffer(enc, &src, &dst, &size);
    }

    // Read a GL rect of the canvas (or of an RTT, served by encodeAt) as RGB (3) or RGBA (4) bytes in
    // GL row order; cb runs a frame or more later. Returns false when WebGPU is not running.
    bool request(int x, int y, int w, int h, Surface surface, int outChannels, Callback cb, void* user)
    {
        if (device() == nullptr || cb == nullptr || w <= 0 || h <= 0 || (outChannels != 3 && outChannels != 4))
            return false;
        hook();
        std::uint64_t cookie = 0;
        while (cookie < gPending.size() && gPending[cookie].cb)
            ++cookie;
        if (cookie == gPending.size())
            gPending.push_back(Pending{});
        gPending[cookie] = Pending{ cb, user };
        gSlots.request(Request{ x, y, w, h, surface, outChannels, cookie });
        return true;
    }

    // Keep latestGrab() fresh: ask for a whole-canvas RGB grab unless one is already in flight.
    // Called where a synchronous reader is about to need one (game menu opened, before a quick
    // save/autosave), so the thumbnail is at most a few frames old.
    void requestGrab(int w, int h)
    {
        if (device() == nullptr || gGrabsInFlight > 0 || w <= 0 || h <= 0)
            return;
        hook();
        ++gGrabsInFlight;
        gEverRequestedGrab = true;
        gLastGrabRequest = gFrame;
        gSlots.request(Request{ 0, 0, w, h, Surface::Canvas, 3, kGrabCookie });
    }

    // A whole-canvas grab now (unless one is in flight), for glReadPixels after it served a read.
    void requestCanvasGrab()
    {
        requestGrab(kWholeCanvas, kWholeCanvas);
    }

    // Start the warm grabs. omw_webgpu_start() calls it (the page chose WebGPU); a WebGL2 boot never
    // does, and the hooks run only once the device draws frames.
    void armWarmGrabs()
    {
        gWarm = true;
        hook();
    }

    // The newest grab if at most maxAgeFrames old (null otherwise: the caller writes no thumbnail
    // rather than block).
    const std::vector<std::uint8_t>* latestGrab(std::uint64_t maxAgeFrames, int& w, int& h, int& channels)
    {
        return gLatest.get(gFrame, maxAgeFrames, w, h, channels);
    }
}
