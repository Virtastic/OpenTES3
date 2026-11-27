// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-254 (WG12): async readback on WebGPU. Built ONLY with OMW_WEBGPU=1.
//
// One helper for every reader: request(rect) -> the copy is encoded into the frame's command
// buffer (from the frame hook at the end of the frame, or from encodeAt() where the WG6 recording
// reaches the point the GL reader ran: the pre-GUI point for the save thumbnail, the end of a
// render texture's pass for the global map's cpuCopy) -> after submit mapAsync -> the callback gets
// RGB(A) bytes in GL row order, a frame or more later, in a browser task. Four MapRead buffers,
// reused; a buffer is replaced only when a request is larger than it, never per request.
//
// No ASYNCIFY/JSPI: mapAsync uses WGPUCallbackMode_AllowSpontaneous like the bring-up. A caller
// must never block the main thread waiting for the result (the callback could never run): the
// synchronous ScreenshotManager::screenshot path takes latestGrab() instead (wg_readback.hpp).
//
// The engine's synchronous readers (F12 through osgViewer::ScreenCaptureHandler, the save thumbnail
// through screenshotmanager.cpp) reach this through glReadPixels, which the WebGPU bake defines
// (wg_readpixels.cpp): a canvas read is answered from latestGrab(), kept fresh by the warm grabs
// below (armWarmGrabs, from omw_webgpu_start). openmw/ is not edited. Two kinds of warm grab
// (2026-11-27): the presented canvas (F12, END_FRAME, GUI included) and the canvas just before the
// first MyGUI batch (the save thumbnail, which WebGL2 reads at the HUD camera's bin 100, before the
// GUI camera): the scene calls preGuiWanted()/encodePreGui() there (wgpu_scene.cpp preGuiPoint).
// The global map's cpuCopy is a render-texture read (requestTexture, encoded by the scene at the end
// of the overlay camera's pass, osg_wgpu_bridge.cpp). The local-map GPU readback diagnostic was
// removed from OpenTES3 (OT3-521) and is deliberately NOT reintroduced: nothing here reads back per
// local-map cell.
//
// UNBUILT when written: the first OMW_WEBGPU=1 bake is its compile check.

#include "wg_api.hpp"
#include "wg_device.hpp"
#include "wg_readback.hpp"

#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <vector>

namespace omw::wg::readback
{
    namespace
    {
        // Two warm canvas grabs (whole, pre-GUI) plus render-texture reads of the global map.
        constexpr std::size_t kSlots = 4;
        constexpr std::uint64_t kGrabCookie = ~std::uint64_t(0);
        constexpr std::uint64_t kPreGuiCookie = ~std::uint64_t(0) - 1;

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
        std::uint64_t gFrame = 0;
        bool gHooked = false;
        bool gGuiDrawnThisFrame = false; // the scene reached the pre-GUI point this frame
        // Warm grabs (armWarmGrabs): the frame hook keeps each kind at most kWarmEveryFrames old so
        // glReadPixels (wg_readpixels.cpp) can answer a synchronous reader at once.
        bool gWarm = false;
        struct GrabKind
        {
            LatestGrab latest;
            int inFlight = 0;
            bool everRequested = false;
            std::uint64_t lastRequest = 0;
        };
        GrabKind gWhole, gPreGui;
        int gThumbnailReads = 0; // > 0 while the bridge runs the thumbnail's reader
        std::vector<const void*> gClaimed; // image data glReadPixels must leave alone (ReadRoute::Rtt)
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
            if (r.cookie == kGrabCookie || r.cookie == kPreGuiCookie)
            {
                GrabKind& k = r.cookie == kGrabCookie ? gWhole : gPreGui;
                --k.inFlight;
                if (ok)
                    k.latest.store(std::vector<std::uint8_t>(px, px + std::size_t(w) * h * r.outChannels), w, h,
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

        void hook();

        void requestKind(GrabKind& k, std::uint64_t cookie, Stage stage)
        {
            if (device() == nullptr || k.inFlight > 0)
                return;
            hook();
            ++k.inFlight;
            k.everRequested = true;
            k.lastRequest = gFrame;
            Request r{ 0, 0, kWholeCanvas, kWholeCanvas, Surface::Canvas, 3, cookie };
            r.stage = stage;
            r.queuedFrame = gFrame;
            gSlots.request(r);
        }

        void beforeSubmit(WGPUCommandEncoder enc, WGPUTexture surface, int w, int h)
        {
            ++gFrame;
            for (const Request& r : gSlots.dropStale(gFrame, kRttHoldMaxFrames))
            {
                std::printf("[gpu] readback: a render-texture read waited %llu frames for its pass, dropped\n",
                    static_cast<unsigned long long>(kRttHoldMaxFrames));
                deliver(r, nullptr, 0, 0, false);
            }
            // Canvas requests are served here, after every pass of the frame (a pre-GUI one only when
            // this frame drew no GUI: then the presented canvas is the pre-GUI picture).
            encodeAt(enc, surface, w, h, surfaceFormat(), Surface::Canvas);
            gGuiDrawnThisFrame = false;
            // Asked for after the encode, so the next frame's pre-GUI point serves the pre-GUI one.
            if (gWarm && warmGrabDue(gFrame, gWhole.everRequested, gWhole.lastRequest, gWhole.inFlight > 0))
                requestKind(gWhole, kGrabCookie, Stage::EndOfFrame);
            if (gWarm && warmGrabDue(gFrame, gPreGui.everRequested, gPreGui.lastRequest, gPreGui.inFlight > 0))
                requestKind(gPreGui, kPreGuiCookie, Stage::PreGui);
        }

        void hook()
        {
            if (!gHooked)
                gHooked = setFrameHooks(&gSlots, beforeSubmit, afterSubmit);
        }
    }

    // Encode every queued copy that `at` serves (wg_readback.hpp servedAt) from `texture` (texW x
    // texH, `format`) into this frame's encoder, while readback slots are free. The frame hook calls
    // it for the canvas at the end of the frame; the scene calls it at the pre-GUI point
    // (encodePreGui) and at the end of a pass on a render texture a reader waits for.
    void encodeAt(WGPUCommandEncoder enc, WGPUTexture texture, int texW, int texH, WGPUTextureFormat format,
        const EncodePoint& at)
    {
        for (;;)
        {
            EncodePoint point = at;
            if (point.surface == Surface::Canvas && point.stage == Stage::EndOfFrame)
                point.guiDrawn = gGuiDrawnThisFrame;
            const int i = gSlots.takeForEncode(gFrame, point);
            if (i < 0)
                return;
            Request r = gSlots.slot(i).req;
            SrcFormat fmt;
            if (texture == nullptr || !srcFormat(format, fmt))
            {
                gSlots.mapped(i);
                deliver(r, nullptr, 0, 0, false);
                continue;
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
                continue;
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
            src.origin = WGPUOrigin3D{ std::uint32_t(x), copyOriginY(y, h, texH, r.surface), 0 };
            src.aspect = WGPUTextureAspect_All;
            WGPUTexelCopyBufferInfo dst = {};
            dst.buffer = b.buffer;
            dst.layout.offset = 0;
            dst.layout.bytesPerRow = b.rowBytes;
            dst.layout.rowsPerImage = b.h;
            WGPUExtent3D size{ b.w, b.h, 1 };
            wgpuCommandEncoderCopyTextureToBuffer(enc, &src, &dst, &size);
        }
    }

    void encodeAt(WGPUCommandEncoder enc, WGPUTexture texture, int texW, int texH, WGPUTextureFormat format,
        Surface surface)
    {
        EncodePoint at;
        at.surface = surface;
        encodeAt(enc, texture, texW, texH, format, at);
    }

    // The pre-GUI point (the first MyGUI batch of a frame, wgpu_scene.cpp preGuiPoint): is a
    // pre-GUI copy queued (then the scene ends its pass for it), and encode it.
    bool preGuiWanted()
    {
        gGuiDrawnThisFrame = true;
        EncodePoint at;
        at.stage = Stage::PreGui;
        return gSlots.wanted(at);
    }

    void encodePreGui(WGPUCommandEncoder enc, WGPUTexture surface, int w, int h)
    {
        EncodePoint at;
        at.stage = Stage::PreGui;
        encodeAt(enc, surface, w, h, surfaceFormat(), at);
    }

    // The end of a pass on render texture `target`: is a read of it queued.
    bool textureReadWanted(const void* target)
    {
        EncodePoint at;
        at.surface = Surface::RenderTexture;
        at.target = target;
        return target != nullptr && gSlots.wanted(at);
    }

    void encodeTexture(WGPUCommandEncoder enc, const void* target, WGPUTexture texture, int texW, int texH,
        WGPUTextureFormat format)
    {
        EncodePoint at;
        at.surface = Surface::RenderTexture;
        at.target = target;
        encodeAt(enc, texture, texW, texH, format, at);
    }

    // Read a GL rect (y from the bottom) of render texture `target` (the scene's id for it) as
    // RGB(A) bytes in GL row order; encoded at the end of the next pass on that texture, cb a frame
    // or more later (ok false when it never came: kRttHoldMaxFrames without such a pass).
    bool requestTexture(const void* target, int x, int y, int w, int h, int outChannels, Callback cb, void* user)
    {
        if (device() == nullptr || target == nullptr || cb == nullptr || w <= 0 || h <= 0
            || (outChannels != 3 && outChannels != 4))
            return false;
        hook();
        std::uint64_t cookie = 0;
        while (cookie < gPending.size() && gPending[cookie].cb)
            ++cookie;
        if (cookie == gPending.size())
            gPending.push_back(Pending{});
        gPending[cookie] = Pending{ cb, user };
        Request r{ x, y, w, h, Surface::RenderTexture, outChannels, cookie };
        r.target = target;
        r.queuedFrame = gFrame;
        gSlots.request(r);
        return true;
    }

    // glReadPixels (wg_readpixels.cpp) leaves FBO reads into these image buffers alone.
    void claimDestination(const void* pixels)
    {
        if (pixels && std::find(gClaimed.begin(), gClaimed.end(), pixels) == gClaimed.end())
            gClaimed.push_back(pixels);
    }

    void releaseDestination(const void* pixels)
    {
        gClaimed.erase(std::remove(gClaimed.begin(), gClaimed.end(), pixels), gClaimed.end());
    }

    bool isClaimedDestination(const void* pixels)
    {
        return pixels && std::find(gClaimed.begin(), gClaimed.end(), pixels) != gClaimed.end();
    }

    // The bridge runs the save thumbnail's reader between these (it wants the pre-GUI grab).
    void beginThumbnailRead()
    {
        ++gThumbnailReads;
    }

    void endThumbnailRead()
    {
        if (gThumbnailReads > 0)
            --gThumbnailReads;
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
    void requestGrab(int w, int h)
    {
        if (w <= 0 || h <= 0)
            return;
        requestKind(gWhole, kGrabCookie, Stage::EndOfFrame);
    }

    // A fresh grab of the kind a read just used (unless one is in flight), for glReadPixels after it
    // served a read: the pre-GUI one while the thumbnail's reader runs, else the presented canvas.
    void requestCanvasGrab()
    {
        if (gThumbnailReads > 0)
            requestKind(gPreGui, kPreGuiCookie, Stage::PreGui);
        else
            requestKind(gWhole, kGrabCookie, Stage::EndOfFrame);
    }

    // Start the warm grabs. omw_webgpu_start() calls it (the page chose WebGPU); a WebGL2 boot never
    // does, and the hooks run only once the device draws frames.
    void armWarmGrabs()
    {
        gWarm = true;
        hook();
    }

    // The newest grab at most maxAgeFrames old, of the kind the current read wants (pickGrab: the
    // pre-GUI one for the thumbnail's reader, the presented canvas otherwise, either falling back to
    // the other); null when there is none (the caller answers black rather than block). `preGui`
    // says which one it is.
    const std::vector<std::uint8_t>* latestGrab(std::uint64_t maxAgeFrames, int& w, int& h, int& channels)
    {
        bool preGui = false;
        return latestGrab(maxAgeFrames, w, h, channels, preGui);
    }

    const std::vector<std::uint8_t>* latestGrab(std::uint64_t maxAgeFrames, int& w, int& h, int& channels, bool& preGui)
    {
        int pw = 0, ph = 0, pc = 0, ww = 0, wh = 0, wc = 0;
        const std::vector<std::uint8_t>* p = gPreGui.latest.get(gFrame, maxAgeFrames, pw, ph, pc);
        const std::vector<std::uint8_t>* whole = gWhole.latest.get(gFrame, maxAgeFrames, ww, wh, wc);
        const int pick = pickGrab(gThumbnailReads > 0, p != nullptr, whole != nullptr);
        preGui = pick == 1;
        if (pick == 1)
            return w = pw, h = ph, channels = pc, p;
        if (pick == 0)
            return w = ww, h = wh, channels = wc, whole;
        return nullptr;
    }
}
