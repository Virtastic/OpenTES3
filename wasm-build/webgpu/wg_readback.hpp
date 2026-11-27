// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-254 (WG12): readback on WebGPU, the renderer-independent part. Pure C++17, no webgpu.h
// (host test: wasm-build/webgpu/test/wg_readback_test.cpp).
//
// WebGPU has no glReadPixels: a reader encodes copyTextureToBuffer into a MapRead buffer, submits,
// and gets the bytes when mapAsync completes, a frame or more later, in a browser task. This
// header has the parts that must be exactly right and can be proven off the GPU:
//
// 1. Row pitch: copyTextureToBuffer needs bytesPerRow to be a multiple of 256.
// 2. Origin: a GL rect (y from the bottom) -> the copy origin; the canvas is top-down, an RTT is in
//    GL row order (wg_conventions.hpp).
// 3. Unpack: drop the row padding, swizzle BGRA (the usual canvas format) to RGB(A), and emit rows
//    in GL order (row 0 = bottom), i.e. exactly what osg::Image::readPixels hands the PNG/JPEG
//    writers on WebGL2 (screenshotmanager.cpp reads RGBA and drops alpha into GL_RGB), so F12
//    screenshots and save thumbnails come out byte-identical in layout.
// 4. Slots: a fixed pool of readback buffers moving Free -> Encoded -> Mapping -> Free, requests
//    queued FIFO while the pool is busy, so steady-state readback creates no buffers.
// 5. LatestGrab: the synchronous callers (ScreenshotManager::screenshot renders one frame and
//    waits) cannot wait for mapAsync on the main thread (the callback runs in a later browser task:
//    waiting would deadlock). On WebGPU they take the newest completed grab if it is recent enough:
//    the presented canvas (F12) or the canvas before the GUI (the save thumbnail; pickGrab).
// 6. Where a copy is encoded (servedAt): the end of the frame, the pre-GUI point, or the end of a
//    pass on a render texture (the global map's cpuCopy, held by holdForRtt until it lands).

#pragma once

#include <cstddef>
#include <cstdint>
#include <deque>
#include <vector>

#include "wg_conventions.hpp"

namespace omw::wg::readback
{
    constexpr std::uint32_t kRowAlign = 256; // WebGPU copyTextureToBuffer bytesPerRow alignment

    inline std::uint32_t alignedBytesPerRow(std::uint32_t width, std::uint32_t bytesPerTexel)
    {
        const std::uint32_t tight = width * bytesPerTexel;
        return (tight + kRowAlign - 1) / kRowAlign * kRowAlign;
    }

    inline std::uint64_t bufferSize(std::uint32_t width, std::uint32_t height, std::uint32_t bytesPerTexel)
    {
        return std::uint64_t(alignedBytesPerRow(width, bytesPerTexel)) * height;
    }

    // Copy origin row of a GL rect (y from the bottom, h rows) in a texture of texH rows.
    inline std::uint32_t copyOriginY(int y, int h, int texH, Surface surface)
    {
        const int row = rowsAreGlOrder(surface) ? y : texH - (y + h);
        return std::uint32_t(row < 0 ? 0 : row);
    }

    enum class SrcFormat
    {
        RGBA8,
        BGRA8,
    };

    // src: h rows of srcRowBytes (padded) from the copy, row 0 = first row copied (the TOP of the
    // rect on the canvas; the GL-bottom row in a GL-order RTT). dst: w*h*outChannels bytes, rows in
    // GL order (row 0 = bottom), RGB or RGBA. The canvas is configured opaque, so its alpha reads
    // as 255 like a WebGL2 alpha:false drawing buffer.
    inline void unpack(const std::uint8_t* src, std::uint32_t srcRowBytes, std::uint32_t w, std::uint32_t h,
        SrcFormat fmt, Surface surface, int outChannels, std::uint8_t* dst)
    {
        const bool flip = !rowsAreGlOrder(surface);
        const int r = fmt == SrcFormat::BGRA8 ? 2 : 0;
        const int b = fmt == SrcFormat::BGRA8 ? 0 : 2;
        const bool opaque = surface == Surface::Canvas;
        for (std::uint32_t row = 0; row < h; ++row)
        {
            const std::uint8_t* s = src + std::size_t(flip ? h - 1 - row : row) * srcRowBytes;
            std::uint8_t* d = dst + std::size_t(row) * w * std::uint32_t(outChannels);
            for (std::uint32_t x = 0; x < w; ++x, s += 4, d += outChannels)
            {
                d[0] = s[r];
                d[1] = s[1];
                d[2] = s[b];
                if (outChannels == 4)
                    d[3] = opaque ? 255 : s[3];
            }
        }
    }

    // ---- slots ---------------------------------------------------------------------------------

    // Where in the frame a canvas copy is encoded. EndOfFrame: after every pass (the presented
    // picture, GUI included: F12). PreGui: just before the first MyGUI batch of a frame, i.e. what
    // the HUD camera's bin 100 sees on WebGL2, where the save thumbnail's reader runs
    // (screenshotmanager.cpp: "after all scene bins but before POST_RENDER gui camera").
    enum class Stage
    {
        EndOfFrame,
        PreGui,
    };

    struct Request
    {
        int x, y, w, h;       // GL rect
        Surface surface;
        int outChannels;      // 3 or 4
        std::uint64_t cookie; // the caller's id for the result
        // A RenderTexture request names the texture it reads (the scene's id, the osg::Texture):
        // only the end of a pass on that texture encodes it.
        const void* target = nullptr;
        Stage stage = Stage::EndOfFrame; // canvas requests only
        std::uint64_t queuedFrame = 0;
    };

    // A point in the frame where copies can be encoded: the end of the frame (the canvas), the
    // pre-GUI point (the canvas), or the end of a pass on a render texture (`target`).
    struct EncodePoint
    {
        Surface surface = Surface::Canvas;
        const void* target = nullptr;
        Stage stage = Stage::EndOfFrame;
        bool guiDrawn = false; // this frame reached the pre-GUI point (EndOfFrame only)
    };

    // Whether `r` is encoded at `at`. A pre-GUI request is also served at the end of a frame that
    // drew no GUI (then the presented canvas IS the pre-GUI picture); an end-of-frame request never
    // before the GUI; a render-texture request only at the end of a pass on its own texture.
    inline bool servedAt(const Request& r, const EncodePoint& at)
    {
        if (r.surface != at.surface)
            return false;
        if (r.surface == Surface::RenderTexture)
            return r.target != nullptr && r.target == at.target;
        if (r.stage == Stage::PreGui)
            return at.stage == Stage::PreGui || !at.guiDrawn;
        return at.stage == Stage::EndOfFrame;
    }

    class Slots
    {
    public:
        enum class State
        {
            Free,
            Encoded, // copy recorded in this frame's command buffer
            Mapping, // submitted, mapAsync in flight
        };

        struct Slot
        {
            State state = State::Free;
            Request req{};
            std::uint64_t frame = 0;
        };

        explicit Slots(std::size_t count)
            : mSlots(count)
        {
        }

        void request(const Request& r) { mQueue.push_back(r); }

        // Before submit: the slot to encode a copy into this frame, or -1 (nothing queued, or all
        // slots busy: the request waits for a later frame). One copy per frame per call.
        int takeForEncode(std::uint64_t frame)
        {
            if (mQueue.empty())
                return -1;
            for (std::size_t i = 0; i < mSlots.size(); ++i)
                if (mSlots[i].state == State::Free)
                {
                    mSlots[i].state = State::Encoded;
                    mSlots[i].req = mQueue.front();
                    mSlots[i].frame = frame;
                    mQueue.pop_front();
                    return int(i);
                }
            return -1;
        }

        // The first queued request encodable at `at` (others keep their place), or -1.
        int takeForEncode(std::uint64_t frame, const EncodePoint& at)
        {
            for (auto q = mQueue.begin(); q != mQueue.end(); ++q)
            {
                if (!servedAt(*q, at))
                    continue;
                for (std::size_t i = 0; i < mSlots.size(); ++i)
                    if (mSlots[i].state == State::Free)
                    {
                        mSlots[i].state = State::Encoded;
                        mSlots[i].req = *q;
                        mSlots[i].frame = frame;
                        mQueue.erase(q);
                        return int(i);
                    }
                return -1; // every slot busy
            }
            return -1;
        }

        // Is anything queued that `at` would encode (the scene ends a pass only when it is)?
        bool wanted(const EncodePoint& at) const
        {
            for (const Request& q : mQueue)
                if (servedAt(q, at))
                    return true;
            return false;
        }

        // Render-texture requests whose texture has not ended a pass for maxAge frames (the camera
        // is gone): removed and returned, so their callers hear "failed" instead of waiting forever.
        std::vector<Request> dropStale(std::uint64_t now, std::uint64_t maxAge)
        {
            std::vector<Request> out;
            for (auto q = mQueue.begin(); q != mQueue.end();)
            {
                if (q->surface == Surface::RenderTexture && now >= q->queuedFrame && now - q->queuedFrame > maxAge)
                {
                    out.push_back(*q);
                    q = mQueue.erase(q);
                }
                else
                    ++q;
            }
            return out;
        }

        // A copy could not be encoded after all (no surface this frame): back to the queue front.
        void abandon(int i)
        {
            mQueue.push_front(mSlots[std::size_t(i)].req);
            mSlots[std::size_t(i)] = Slot{};
        }

        // After submit: every Encoded slot starts mapping; returns them so the glue calls mapAsync.
        std::vector<int> submitted()
        {
            std::vector<int> out;
            for (std::size_t i = 0; i < mSlots.size(); ++i)
                if (mSlots[i].state == State::Encoded)
                {
                    mSlots[i].state = State::Mapping;
                    out.push_back(int(i));
                }
            return out;
        }

        // mapAsync finished (ok or not): the slot is free again; returns its request.
        Request mapped(int i)
        {
            Request r = mSlots[std::size_t(i)].req;
            mSlots[std::size_t(i)] = Slot{};
            return r;
        }

        const Slot& slot(int i) const { return mSlots[std::size_t(i)]; }
        std::size_t queued() const { return mQueue.size(); }

    private:
        std::vector<Slot> mSlots;
        std::deque<Request> mQueue;
    };

    // ---- the newest completed grab, for synchronous callers -------------------------------------

    class LatestGrab
    {
    public:
        void store(std::vector<std::uint8_t>&& pixels, int w, int h, int channels, std::uint64_t frame)
        {
            mPixels = std::move(pixels);
            mW = w;
            mH = h;
            mChannels = channels;
            mFrame = frame;
            mValid = true;
        }

        // The grab, if one exists that is at most maxAgeFrames old at `now`.
        const std::vector<std::uint8_t>* get(std::uint64_t now, std::uint64_t maxAgeFrames, int& w, int& h,
            int& channels) const
        {
            if (!mValid || now < mFrame || now - mFrame > maxAgeFrames)
                return nullptr;
            w = mW;
            h = mH;
            channels = mChannels;
            return &mPixels;
        }

    private:
        std::vector<std::uint8_t> mPixels;
        int mW = 0, mH = 0, mChannels = 0;
        std::uint64_t mFrame = 0;
        bool mValid = false;
    };

    // ---- glReadPixels on WebGPU: the synchronous readers (wg_readpixels.cpp) ---------------------
    // Every engine reader goes through glReadPixels (osg::Image::readPixels): the F12 screenshot
    // (osgViewer::ScreenCaptureHandler, READ_PIXELS at END_FRAME, GL_RGB) and the save thumbnail
    // (screenshotmanager.cpp ReadImageFromFramebufferCallback, GL_RGBA at the HUD camera's bin 100).
    // The WebGPU bake defines glReadPixels itself (emscripten keeps the real one as
    // emscripten_glReadPixels for exactly this) and answers a canvas read from the newest whole-canvas
    // grab, which the frame hook keeps at most kWarmEveryFrames old. So openmw/ is untouched and a
    // WebGL2 run (no WebGPU device) calls emscripten_glReadPixels with the same arguments.

    // GL enums the router needs, without a GL header (the host test has none).
    constexpr unsigned kGlRgb = 0x1907;
    constexpr unsigned kGlRgba = 0x1908;
    constexpr unsigned kGlUnsignedByte = 0x1401;

    // A whole-canvas grab is requested when the last one was asked for this many frames ago (about
    // 2 s at 60 fps): one canvas copy + map every 2 s while WebGPU runs, so a sync reader is served a
    // frame at most that old. A read also asks for a fresh one at once.
    constexpr std::uint64_t kWarmEveryFrames = 120;
    // A grab older than this (no frames presented for a while, or the first frames) is not served.
    constexpr std::uint64_t kServeMaxAgeFrames = 600;

    inline bool warmGrabDue(std::uint64_t now, bool everRequested, std::uint64_t lastRequestFrame, bool inFlight)
    {
        if (inFlight)
            return false;
        return !everRequested || now < lastRequestFrame || now - lastRequestFrame >= kWarmEveryFrames;
    }

    enum class ReadRoute
    {
        Gl,          // emscripten_glReadPixels, unchanged (WebGL2, or a read WebGPU cannot answer)
        Grab,        // the canvas, from the newest grab
        Rtt,         // an FBO read the WebGPU scene serves itself: the destination is left untouched
    };

    struct ReadContext
    {
        bool webgpuRunning = false; // omw::wg::device() != null
        bool mainThread = true;     // WebGPU objects and the grab live on the main browser thread
        unsigned format = 0, type = 0;
        int packBuffer = 0;         // GL_PIXEL_PACK_BUFFER_BINDING: pixels is an offset then
        int readFramebuffer = 0;    // GL_READ_FRAMEBUFFER_BINDING: 0 = the canvas
        int skipPixels = 0, skipRows = 0;
        // OT3-254: the destination is an osg::Image the WebGPU scene fills from a render-texture
        // readback (the global map's cpuCopy image, osg_wgpu_bridge.cpp): OSG's RenderStage reads
        // it after the overlay camera every frame the camera draws, from an FBO the quiet hidden GL
        // context never drew into (OT3-920), which would overwrite the WebGPU pixels with junk.
        bool claimedDestination = false;
    };

    // Why a read goes where it goes; `why` names the reason a WebGPU read is left to GL (logged once).
    inline ReadRoute routeRead(const ReadContext& c, const char** why = nullptr)
    {
        const char* reason = nullptr;
        if (!c.webgpuRunning)
            reason = nullptr; // WebGL2: the plain GL call, not worth a log line
        else if (!c.mainThread)
            reason = "not the main thread";
        else if (c.readFramebuffer != 0 && c.claimedDestination)
            return ReadRoute::Rtt;
        else if (c.readFramebuffer != 0)
            reason = "an FBO read of an image no render-texture readback serves";
        else if (c.packBuffer != 0)
            reason = "a pixel pack buffer is bound";
        else if (c.type != kGlUnsignedByte || (c.format != kGlRgb && c.format != kGlRgba))
            reason = "a format other than RGB/RGBA unsigned byte";
        else if (c.skipPixels != 0 || c.skipRows != 0)
            reason = "GL_PACK_SKIP_* set";
        else
            return ReadRoute::Grab;
        if (why)
            *why = reason;
        return ReadRoute::Gl;
    }

    // Bytes glReadPixels writes per row for w pixels of `channels` bytes under GL_PACK_ROW_LENGTH
    // (0 = w) and GL_PACK_ALIGNMENT (1, 2, 4 or 8).
    inline std::size_t packedRowBytes(int w, int channels, int rowLength, int alignment)
    {
        const std::size_t tight = std::size_t(rowLength > 0 ? rowLength : w) * std::size_t(channels);
        const std::size_t a = alignment > 0 ? std::size_t(alignment) : 1;
        return (tight + a - 1) / a * a;
    }

    // Answer glReadPixels(x, y, w, h, outChannels == 4 ? RGBA : RGB) of the canvas from a grab (gw x gh,
    // gch = 3 or 4 bytes a pixel, rows in GL order). dst gets h rows of `dstRowBytes`, row 0 = GL row y,
    // exactly as glReadPixels lays them out. RGBA alpha is 255 (the canvas is opaque, like the WebGL2
    // alpha:false drawing buffer). A pixel outside the grab (the GL canvas and the WebGPU canvas
    // differ in size for a frame after a resize) is written as 0 rather than left uninitialised.
    // Row padding bytes are not touched, as in GL.
    inline void serveFromGrab(const std::uint8_t* grab, int gw, int gh, int gch, int x, int y, int w, int h,
        int outChannels, std::size_t dstRowBytes, std::uint8_t* dst)
    {
        for (int row = 0; row < h; ++row)
        {
            std::uint8_t* d = dst + std::size_t(row) * dstRowBytes;
            const int gy = y + row;
            for (int col = 0; col < w; ++col, d += outChannels)
            {
                const int gx = x + col;
                if (gx < 0 || gy < 0 || gx >= gw || gy >= gh)
                {
                    for (int k = 0; k < outChannels; ++k)
                        d[k] = 0;
                    continue;
                }
                const std::uint8_t* s = grab + (std::size_t(gy) * std::size_t(gw) + std::size_t(gx)) * std::size_t(gch);
                d[0] = s[0];
                d[1] = s[1];
                d[2] = s[2];
                if (outChannels == 4)
                    d[3] = 255;
            }
        }
    }

    // Which grab answers a canvas read: the save thumbnail's reader (it runs at the HUD camera's
    // bin 100, before the GUI) wants the pre-GUI grab, every other reader (F12 at END_FRAME) the
    // presented canvas; either falls back to the other kind rather than answer black. 1 = pre-GUI,
    // 0 = whole canvas, -1 = none.
    inline int pickGrab(bool thumbnailRead, bool havePreGui, bool haveWhole)
    {
        if (thumbnailRead)
            return havePreGui ? 1 : haveWhole ? 0 : -1;
        return haveWhole ? 0 : havePreGui ? 1 : -1;
    }

    // ---- render-texture reads the engine waits for (the global map's cpuCopy, OT3-254) ----------
    // globalmap.cpp attaches an osg::Image to each explored cell's overlay camera and, two update
    // traversals after the camera first drew (CameraUpdateGlobalCallback -> copyResult), copies
    // it into mOverlayImage, the map overlay a save writes. On WebGPU the pixels come from an async
    // readback of the overlay texture, which may take longer than two frames, so the bridge holds
    // the camera's update callback until the read lands (or fails, or kRttHoldMaxFrames pass).
    constexpr std::uint64_t kRttHoldMaxFrames = 120;

    enum class RttReadState
    {
        Requested,
        Landed,
        Failed,
    };

    inline bool holdForRtt(RttReadState s, std::uint64_t requestFrame, std::uint64_t now)
    {
        if (s != RttReadState::Requested)
            return false;
        return now >= requestFrame && now - requestFrame <= kRttHoldMaxFrames;
    }

    // Copy a readback (w x h, `channels` bytes a pixel, GL rows, tight) into an image of iw x ih
    // with `rowBytes` per row (GL rows): the overlapping rows and columns (a clamped copy is
    // smaller than the camera's viewport); the rest of the image is left as it was.
    inline void copyIntoImage(const std::uint8_t* src, int w, int h, int channels, std::uint8_t* dst, int iw, int ih,
        std::size_t rowBytes)
    {
        const int rows = h < ih ? h : ih;
        const int cols = w < iw ? w : iw;
        for (int row = 0; row < rows; ++row)
        {
            const std::uint8_t* s = src + std::size_t(row) * std::size_t(w) * std::size_t(channels);
            std::uint8_t* d = dst + std::size_t(row) * rowBytes;
            for (std::size_t i = 0; i < std::size_t(cols) * std::size_t(channels); ++i)
                d[i] = s[i];
        }
    }

    // No grab recent enough: the rows are written black (OSG hands glReadPixels an uninitialised
    // allocation; a black thumbnail beats heap garbage) and the caller asks for a grab.
    inline void fillBlack(int w, int h, int outChannels, std::size_t dstRowBytes, std::uint8_t* dst)
    {
        for (int row = 0; row < h; ++row)
        {
            std::uint8_t* d = dst + std::size_t(row) * dstRowBytes;
            for (int i = 0; i < w * outChannels; ++i)
                d[i] = (outChannels == 4 && i % 4 == 3) ? 255 : 0;
        }
    }
}
