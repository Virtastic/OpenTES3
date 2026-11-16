// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-254 (WG12): row-pitch alignment to 256 bytes, copy origin, unpack to exactly the bytes the
// WebGL2 path gives the image writers, the slot pool, and the latest-grab rule.

#include "../wg_readback.hpp"
#include "check.hpp"

using namespace omw::wg;
using namespace omw::wg::readback;

static void rowPitch()
{
    CHECK(alignedBytesPerRow(1, 4) == 256);
    CHECK(alignedBytesPerRow(64, 4) == 256);
    CHECK(alignedBytesPerRow(65, 4) == 512);
    CHECK(alignedBytesPerRow(1920, 4) == 7680); // 7680 = 30 * 256, already aligned
    CHECK(alignedBytesPerRow(1366, 4) == 5632); // 5464 -> 5632
    CHECK(alignedBytesPerRow(256, 3) == 768);
    for (std::uint32_t w = 1; w <= 4096; ++w)
    {
        const std::uint32_t p = alignedBytesPerRow(w, 4);
        CHECK(p % 256 == 0);
        CHECK(p >= w * 4 && p < w * 4 + 256);
    }
    CHECK(bufferSize(1366, 768, 4) == 5632ull * 768ull);
}

static void origin()
{
    // Canvas 600 rows: GL rect y=10 (from the bottom), h=100 -> copy starts at row 490 from the top.
    CHECK(copyOriginY(10, 100, 600, Surface::Canvas) == 490);
    CHECK(copyOriginY(0, 600, 600, Surface::Canvas) == 0);
    // RTT in GL row order: the GL y is the row.
    CHECK(copyOriginY(10, 100, 600, Surface::RenderTexture) == 10);
}

// What WebGL2 produces for a rect: glReadPixels(RGBA) fills rows bottom-up, then
// screenshotmanager.cpp drops alpha into an RGB osg::Image, row for row.
static std::vector<std::uint8_t> webgl2Reference(const std::vector<std::uint8_t>& screenTopDownRgba, int W, int H,
    int x, int y, int w, int h)
{
    std::vector<std::uint8_t> rgba(std::size_t(w) * h * 4);
    for (int row = 0; row < h; ++row) // row 0 = GL row y = screen row H-1-y from the top
        for (int col = 0; col < w; ++col)
        {
            const int screenRow = H - 1 - (y + row);
            const std::uint8_t* p = &screenTopDownRgba[(std::size_t(screenRow) * W + (x + col)) * 4];
            std::uint8_t* d = &rgba[(std::size_t(row) * w + col) * 4];
            d[0] = p[0], d[1] = p[1], d[2] = p[2], d[3] = 255; // alpha:false drawing buffer
        }
    std::vector<std::uint8_t> rgb(std::size_t(w) * h * 3);
    for (int i = 0; i < w * h; ++i)
        rgb[i * 3] = rgba[i * 4], rgb[i * 3 + 1] = rgba[i * 4 + 1], rgb[i * 3 + 2] = rgba[i * 4 + 2];
    return rgb;
}

static void unpackMatchesWebGL2()
{
    const int W = 173, H = 61; // odd sizes: the padded pitch differs from the tight one
    std::vector<std::uint8_t> screen(std::size_t(W) * H * 4);
    for (std::size_t i = 0; i < screen.size(); ++i)
        screen[i] = std::uint8_t((i * 2654435761u) >> 13);

    const int rects[][4] = { { 0, 0, W, H }, { 7, 3, 100, 40 }, { 50, 20, 1, 1 }, { 0, 30, W, 31 } };
    for (const auto& rc : rects)
    {
        const int x = rc[0], y = rc[1], w = rc[2], h = rc[3];
        // Simulate the GPU copy from a BGRA canvas: rows from the top, each padded to 256.
        const std::uint32_t pitch = alignedBytesPerRow(std::uint32_t(w), 4);
        const std::uint32_t oy = copyOriginY(y, h, H, Surface::Canvas);
        std::vector<std::uint8_t> copy(std::size_t(pitch) * h, 0xEE);
        for (int row = 0; row < h; ++row)
            for (int col = 0; col < w; ++col)
            {
                const std::uint8_t* p = &screen[(std::size_t(oy + row) * W + (x + col)) * 4];
                std::uint8_t* d = &copy[std::size_t(row) * pitch + std::size_t(col) * 4];
                d[0] = p[2], d[1] = p[1], d[2] = p[0], d[3] = 7; // BGRA, junk alpha (opaque canvas)
            }
        std::vector<std::uint8_t> got(std::size_t(w) * h * 3);
        unpack(copy.data(), pitch, std::uint32_t(w), std::uint32_t(h), SrcFormat::BGRA8, Surface::Canvas, 3, got.data());
        const std::vector<std::uint8_t> want = webgl2Reference(screen, W, H, x, y, w, h);
        bool same = got.size() == want.size();
        for (std::size_t i = 0; same && i < got.size(); ++i)
            same = got[i] == want[i];
        CHECK(same); // byte-identical to the WebGL2 path
        // RGBA output: opaque alpha like WebGL2's alpha:false buffer.
        std::vector<std::uint8_t> rgba(std::size_t(w) * h * 4);
        unpack(copy.data(), pitch, std::uint32_t(w), std::uint32_t(h), SrcFormat::BGRA8, Surface::Canvas, 4, rgba.data());
        CHECK(rgba[3] == 255 && rgba[rgba.size() - 1] == 255);
        CHECK(rgba[0] == want[0] && rgba[1] == want[1] && rgba[2] == want[2]);
    }

    // RTT in GL row order, RGBA source: no flip, alpha kept.
    const std::uint8_t rtt[2 * 256] = { 1, 2, 3, 4, 5, 6, 7, 8 };
    std::uint8_t out[8];
    unpack(rtt, 256, 1, 2, SrcFormat::RGBA8, Surface::RenderTexture, 4, out);
    CHECK(out[0] == 1 && out[3] == 4 && out[4] == 0);
}

static void slots()
{
    Slots s(2);
    CHECK(s.takeForEncode(1) == -1); // nothing queued
    for (int i = 0; i < 3; ++i)
        s.request(Request{ 0, 0, 10, 10, Surface::Canvas, 3, std::uint64_t(i) });
    // One copy per call; the pool caps in-flight buffers at 2, the third request waits.
    CHECK(s.takeForEncode(1) == 0);
    CHECK(s.takeForEncode(1) == 1);
    CHECK(s.takeForEncode(1) == -1);
    CHECK(s.queued() == 1);
    std::vector<int> m = s.submitted();
    CHECK(m.size() == 2);
    CHECK(s.slot(0).state == Slots::State::Mapping);
    CHECK(s.submitted().empty()); // not mapped twice
    // FIFO: results come back with their cookies; a freed slot serves the waiting request.
    CHECK(s.mapped(1).cookie == 1);
    CHECK(s.takeForEncode(2) == 1);
    CHECK(s.slot(1).req.cookie == 2);
    CHECK(s.mapped(0).cookie == 0);
    // Abandon puts the request back at the front.
    s.request(Request{ 0, 0, 1, 1, Surface::RenderTexture, 4, 9 });
    const int i = s.takeForEncode(3);
    CHECK(i == 0);
    s.abandon(i);
    CHECK(s.queued() == 1 && s.slot(0).state == Slots::State::Free);
    CHECK(s.takeForEncode(4) == 0 && s.slot(0).req.cookie == 9);
}

static void latest()
{
    LatestGrab g;
    int w, h, c;
    CHECK(g.get(10, 5, w, h, c) == nullptr); // none yet: the caller writes no thumbnail, never blocks
    g.store(std::vector<std::uint8_t>(12, 1), 2, 2, 3, 100);
    CHECK(g.get(103, 5, w, h, c) != nullptr && w == 2 && h == 2 && c == 3);
    CHECK(g.get(106, 5, w, h, c) == nullptr); // too old
}

int main()
{
    rowPitch();
    origin();
    unpackMatchesWebGL2();
    slots();
    latest();
    return CHECK_DONE();
}
