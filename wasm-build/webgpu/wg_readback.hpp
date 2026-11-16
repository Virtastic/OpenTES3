// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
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
//    waiting would deadlock). On WebGPU they take the newest completed grab if it is recent enough.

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

    struct Request
    {
        int x, y, w, h;       // GL rect
        Surface surface;
        int outChannels;      // 3 or 4
        std::uint64_t cookie; // the caller's id for the result
    };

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
}
