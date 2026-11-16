// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
//
// OT3-253 (WG11): GUI and maps on WebGPU, the renderer-independent part. Pure C++17, no
// webgpu.h (host test: wasm-build/webgpu/test/wg_gui_test.cpp).
//
// 1. FrameRing: the per-frame vertex ring for MyGUI's many small dynamic batches. Every batch of a
//    frame is a sub-allocation in one buffer; the buffer is replaced only at a frame boundary and
//    only when the previous frame did not fit, so after warm-up there is no buffer creation per
//    frame (the acceptance), and the ring counts any that happen so the log can say so.
//    (queue.writeBuffer is ordered with submits, so frame N+1 may reuse frame N's range.)
// 2. The MyGUI vertex layout (MyGUI::Vertex, 24 bytes) that myguirendermanager.cpp feeds GL.
// 3. GL rect -> WebGPU rect: GL viewports/scissors count y from the bottom, WebGPU from the top,
//    and WebGPU rejects a scissor that leaves the attachment. On the canvas the rect flips; in an
//    RTT it does not, because RTTs keep GL row order (wg_conventions.hpp). The global-map overlay
//    RTT (globalmap.cpp, a camera viewport per cell image) and any scissor go through this.
//    MyGUI itself clips on the CPU (no glScissor in components/myguiplatform), so the GUI needs
//    only the viewport.
// 4. The fog-of-war upload layout: writeTexture has no 256-byte row rule (only buffer<->texture
//    copies do), so the 32x32 RGBA fog image (localmap.cpp, sFogOfWarResolution) uploads tightly.

#pragma once

#include <cstddef>
#include <cstdint>

#include "wg_conventions.hpp"

namespace omw::wg::gui
{
    // ---- frame ring ----------------------------------------------------------------------------

    class FrameRing
    {
    public:
        static constexpr std::uint64_t kNoSpace = ~std::uint64_t(0);

        // warmupFrames: buffer replacements in the first frames are expected (menus, chargen grow
        // the GUI); any after that is counted as a late creation.
        explicit FrameRing(std::uint64_t initialCapacity, int warmupFrames = 120)
            : mCapacity(initialCapacity)
            , mWarmupFrames(warmupFrames)
        {
        }

        // Call at the start of each frame. Returns true when the backing buffer must be (re)created
        // with capacity() bytes before this frame's first alloc.
        bool beginFrame()
        {
            bool recreate = mFrame == 0;
            if (mOverflow)
            {
                std::uint64_t c = mCapacity;
                while (c < mPeakDemand)
                    c *= 2;
                mCapacity = c;
                recreate = true;
            }
            if (recreate)
            {
                ++mCreations;
                if (mFrame > std::uint64_t(mWarmupFrames))
                    ++mLateCreations;
            }
            ++mFrame;
            mHead = 0;
            mDemand = 0;
            mOverflow = false;
            return recreate;
        }

        // Offset of `size` bytes aligned to `align` (a power of two), or kNoSpace when this frame's
        // buffer is full (the batch is skipped this frame, the next frame gets a bigger buffer).
        std::uint64_t alloc(std::uint64_t size, std::uint64_t align = 4)
        {
            const std::uint64_t off = (mHead + align - 1) & ~(align - 1);
            mDemand = off + size;
            if (mDemand > mPeakDemand)
                mPeakDemand = mDemand;
            if (off + size > mCapacity)
            {
                mOverflow = true;
                mHead = off + size; // keep counting demand
                return kNoSpace;
            }
            mHead = off + size;
            return off;
        }

        std::uint64_t capacity() const { return mCapacity; }
        std::uint64_t creations() const { return mCreations; }
        std::uint64_t lateCreations() const { return mLateCreations; }
        std::uint64_t frame() const { return mFrame; }

    private:
        std::uint64_t mCapacity;
        int mWarmupFrames;
        std::uint64_t mFrame = 0;
        std::uint64_t mHead = 0;
        std::uint64_t mDemand = 0;
        std::uint64_t mPeakDemand = 0;
        bool mOverflow = false;
        std::uint64_t mCreations = 0;
        std::uint64_t mLateCreations = 0;
    };

    // ---- MyGUI vertex --------------------------------------------------------------------------

    // MyGUI::Vertex { float x, y, z; uint32 colour (ABGR = RGBA bytes); float u, v; }, the offsets
    // myguirendermanager.cpp gives glVertexAttribPointer (0, 12, 16, stride sizeof(Vertex) = 24).
    constexpr std::uint32_t kVertexStride = 24;
    constexpr std::uint32_t kPositionOffset = 0;  // float32x3
    constexpr std::uint32_t kColourOffset = 12;   // unorm8x4
    constexpr std::uint32_t kUvOffset = 16;       // float32x2

    // ---- GL rect -> WebGPU rect ----------------------------------------------------------------

    struct Rect
    {
        std::uint32_t x, y, w, h;
    };

    // GL (x, y from the bottom-left, w, h) in a target of targetW x targetH -> WebGPU framebuffer
    // coordinates, clamped inside the target (setScissorRect / setViewport fail validation
    // outside). Canvas: y flips (row 0 is the top). RTT in GL row order: y is already the row.
    inline Rect glRectToWebGpu(int x, int y, int w, int h, int targetW, int targetH, Surface surface)
    {
        long x0 = x, x1 = long(x) + w;
        const bool flip = !rowsAreGlOrder(surface);
        long yTop = flip ? long(targetH) - (long(y) + h) : long(y);
        long yBottom = flip ? long(targetH) - y : long(y) + h;
        auto clamp = [](long v, long lo, long hi) { return v < lo ? lo : v > hi ? hi : v; };
        x0 = clamp(x0, 0, targetW);
        x1 = clamp(x1, 0, targetW);
        yTop = clamp(yTop, 0, targetH);
        yBottom = clamp(yBottom, 0, targetH);
        Rect r;
        r.x = std::uint32_t(x0);
        r.y = std::uint32_t(yTop);
        r.w = std::uint32_t(x1 > x0 ? x1 - x0 : 0);
        r.h = std::uint32_t(yBottom > yTop ? yBottom - yTop : 0);
        return r;
    }

    // ---- texture upload layout -----------------------------------------------------------------

    struct UploadLayout
    {
        std::uint32_t bytesPerRow;
        std::uint32_t rowsPerImage;
        std::uint64_t bytes;
    };

    // queue.writeTexture: tight rows (no 256 alignment; that is copyBufferToTexture's rule).
    inline UploadLayout writeTextureLayout(std::uint32_t width, std::uint32_t height, std::uint32_t bytesPerTexel)
    {
        return UploadLayout{ width * bytesPerTexel, height, std::uint64_t(width) * height * bytesPerTexel };
    }
}
