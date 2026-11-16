// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-253 (WG11): the GUI frame ring (no buffer creation per frame after warm-up), the MyGUI
// vertex layout, GL rect -> WebGPU rect on the canvas and in RTTs, and the fog upload layout.

#include "../wg_gui.hpp"
#include "check.hpp"

using namespace omw::wg;
using namespace omw::wg::gui;

static void ringSteadyState()
{
    FrameRing ring(16384, 10);
    // Frame 1 creates the buffer once.
    CHECK(ring.beginFrame());
    CHECK(ring.creations() == 1);
    // A steady GUI: 30 batches of 6..60 vertices every frame for 1,000 frames, no new buffer.
    for (int f = 0; f < 1000; ++f)
    {
        if (f > 0)
            CHECK(!ring.beginFrame());
        std::uint64_t prevEnd = 0;
        for (int b = 0; b < 30; ++b)
        {
            const std::uint64_t bytes = std::uint64_t(6 + (b * 7 + f) % 9 * 6) * kVertexStride / 4; // <= ~10 KB/frame
            const std::uint64_t off = ring.alloc(bytes, 4);
            CHECK(off != FrameRing::kNoSpace);
            CHECK(off % 4 == 0);
            CHECK(off >= prevEnd); // batches never overlap within a frame
            prevEnd = off + bytes;
        }
    }
    CHECK(ring.creations() == 1);
    CHECK(ring.lateCreations() == 0);
}

static void ringGrowth()
{
    FrameRing ring(1024, 5);
    ring.beginFrame();
    CHECK(ring.alloc(800) == 0);
    CHECK(ring.alloc(800) == FrameRing::kNoSpace); // overflow: skipped this frame
    // Next frame: one creation, big enough for the whole previous demand (1600 -> 2048).
    CHECK(ring.beginFrame());
    CHECK(ring.capacity() == 2048);
    CHECK(ring.alloc(800) == 0 && ring.alloc(800) == 800);
    CHECK(!ring.beginFrame()); // and no more after that
    CHECK(ring.creations() == 2 && ring.lateCreations() == 0);
    // After warm-up a growth still works and is counted as late (the log line).
    for (int i = 0; i < 10; ++i)
        ring.beginFrame();
    ring.alloc(5000);
    CHECK(ring.beginFrame());
    CHECK(ring.capacity() >= 5000);
    CHECK(ring.lateCreations() == 1);
    // Alignment.
    ring.beginFrame();
    CHECK(ring.alloc(3, 1) == 0);
    CHECK(ring.alloc(8, 256) == 256);
}

static void vertexLayout()
{
    // MyGUI::Vertex as myguirendermanager.cpp declares its attributes.
    struct Vertex
    {
        float x, y, z;
        std::uint32_t colour;
        float u, v;
    };
    CHECK(sizeof(Vertex) == kVertexStride);
    CHECK(offsetof(Vertex, x) == kPositionOffset);
    CHECK(offsetof(Vertex, colour) == kColourOffset);
    CHECK(offsetof(Vertex, u) == kUvOffset);
    CHECK(kVertexStride % 4 == 0); // writeBuffer sizes stay multiples of 4
}

static void rects()
{
    // Canvas 800x600: a GL rect at the bottom-left lands at the bottom of the WebGPU framebuffer.
    Rect r = glRectToWebGpu(0, 0, 100, 50, 800, 600, Surface::Canvas);
    CHECK(r.x == 0 && r.y == 550 && r.w == 100 && r.h == 50);
    r = glRectToWebGpu(0, 0, 800, 600, 800, 600, Surface::Canvas);
    CHECK(r.x == 0 && r.y == 0 && r.w == 800 && r.h == 600);
    // RTT in GL row order: y is the row already.
    r = glRectToWebGpu(256, 512, 128, 128, 1024, 1024, Surface::RenderTexture);
    CHECK(r.x == 256 && r.y == 512 && r.w == 128 && r.h == 128);
    // Clamped (WebGPU rejects rects outside the target): partly off every edge, and fully off.
    r = glRectToWebGpu(-10, -20, 50, 60, 100, 100, Surface::Canvas);
    CHECK(r.x == 0 && r.w == 40 && r.y == 60 && r.h == 40);
    r = glRectToWebGpu(90, 90, 50, 50, 100, 100, Surface::RenderTexture);
    CHECK(r.x == 90 && r.w == 10 && r.y == 90 && r.h == 10);
    r = glRectToWebGpu(200, 200, 10, 10, 100, 100, Surface::Canvas);
    CHECK(r.w == 0 || r.h == 0);
    CHECK(r.x <= 100 && r.y <= 100);
    // Every rect stays inside its target, for a sweep of inputs on both surfaces.
    for (int x = -64; x <= 128; x += 16)
        for (int y = -64; y <= 128; y += 16)
            for (int s = 0; s < 2; ++s)
            {
                Rect q = glRectToWebGpu(x, y, 48, 40, 100, 80, s ? Surface::Canvas : Surface::RenderTexture);
                CHECK(q.x + q.w <= 100 && q.y + q.h <= 80);
            }
    // The assumed convention (wg_conventions.hpp).
    CHECK(rowsAreGlOrder(Surface::RenderTexture) && !rowsAreGlOrder(Surface::Canvas));
}

static void fogUpload()
{
    // 32x32 RGBA fog: tight 128-byte rows; writeTexture has no 256-byte rule.
    UploadLayout l = writeTextureLayout(32, 32, 4);
    CHECK(l.bytesPerRow == 128 && l.rowsPerImage == 32 && l.bytes == 4096);
}

int main()
{
    ringSteadyState();
    ringGrowth();
    vertexLayout();
    rects();
    fogUpload();
    return CHECK_DONE();
}
