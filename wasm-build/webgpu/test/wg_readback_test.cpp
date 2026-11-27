// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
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

// glReadPixels on WebGPU (wg_readpixels.cpp): which reads the grab answers, and that the answer is
// byte-for-byte what WebGL2's glReadPixels gives for the same rect.
static void readPixelsRoute()
{
    ReadContext c;
    c.format = kGlRgba;
    c.type = kGlUnsignedByte;
    const char* why = "unset";
    CHECK(routeRead(c, &why) == ReadRoute::Gl); // WebGL2: the plain GL call
    CHECK(why == nullptr);
    c.webgpuRunning = true;
    CHECK(routeRead(c) == ReadRoute::Grab); // the thumbnail's RGBA canvas read
    c.format = kGlRgb;
    CHECK(routeRead(c) == ReadRoute::Grab); // F12's RGB read (ScreenCaptureHandler, alpha = 0)
    ReadContext fbo = c;
    fbo.readFramebuffer = 7; // an RTT (globalmap cpuCopy): not the canvas
    CHECK(routeRead(fbo, &why) == ReadRoute::Gl && why != nullptr);
    ReadContext pbo = c;
    pbo.packBuffer = 3;
    CHECK(routeRead(pbo) == ReadRoute::Gl);
    ReadContext fl = c;
    fl.type = 0x1406; // GL_FLOAT
    CHECK(routeRead(fl) == ReadRoute::Gl);
    ReadContext lum = c;
    lum.format = 0x1909; // GL_LUMINANCE
    CHECK(routeRead(lum) == ReadRoute::Gl);
    ReadContext skip = c;
    skip.skipRows = 1;
    CHECK(routeRead(skip) == ReadRoute::Gl);
    ReadContext worker = c;
    worker.mainThread = false;
    CHECK(routeRead(worker) == ReadRoute::Gl);
}

static void packing()
{
    CHECK(packedRowBytes(173, 4, 0, 4) == 692);
    CHECK(packedRowBytes(173, 3, 0, 4) == 520); // 519 -> 520
    CHECK(packedRowBytes(173, 3, 0, 1) == 519);
    CHECK(packedRowBytes(173, 3, 0, 8) == 520);
    CHECK(packedRowBytes(10, 3, 200, 4) == 600); // GL_PACK_ROW_LENGTH wins over the width
}

static void serveMatchesWebGL2()
{
    const int W = 173, H = 61;
    std::vector<std::uint8_t> screen(std::size_t(W) * H * 4);
    for (std::size_t i = 0; i < screen.size(); ++i)
        screen[i] = std::uint8_t((i * 2246822519u) >> 11);
    // The grab exactly as wg_readback.cpp stores it: the whole canvas, BGRA copy unpacked to RGB.
    const std::uint32_t pitch = alignedBytesPerRow(W, 4);
    std::vector<std::uint8_t> copy(std::size_t(pitch) * H, 0xEE);
    for (int row = 0; row < H; ++row)
        for (int col = 0; col < W; ++col)
        {
            const std::uint8_t* p = &screen[(std::size_t(row) * W + col) * 4];
            std::uint8_t* d = &copy[std::size_t(row) * pitch + std::size_t(col) * 4];
            d[0] = p[2], d[1] = p[1], d[2] = p[0], d[3] = 9;
        }
    std::vector<std::uint8_t> grab(std::size_t(W) * H * 3);
    unpack(copy.data(), pitch, W, H, SrcFormat::BGRA8, Surface::Canvas, 3, grab.data());

    const int rects[][4] = { { 0, 0, W, H }, { 7, 3, 100, 40 }, { 50, 20, 1, 1 }, { 0, 30, W, 31 } };
    for (const auto& rc : rects)
    {
        const int x = rc[0], y = rc[1], w = rc[2], h = rc[3];
        const std::vector<std::uint8_t> want = webgl2Reference(screen, W, H, x, y, w, h); // RGB, GL rows
        // The thumbnail: GL_RGBA, alignment 4 (tight), alpha 255, then screenshotmanager drops alpha.
        const std::size_t rb4 = packedRowBytes(w, 4, 0, 4);
        std::vector<std::uint8_t> rgba(rb4 * std::size_t(h), 0x55);
        serveFromGrab(grab.data(), W, H, 3, x, y, w, h, 4, rb4, rgba.data());
        bool same = true, opaque = true;
        for (int i = 0; i < w * h; ++i)
        {
            same = same && rgba[std::size_t(i) * 4] == want[std::size_t(i) * 3]
                && rgba[std::size_t(i) * 4 + 1] == want[std::size_t(i) * 3 + 1]
                && rgba[std::size_t(i) * 4 + 2] == want[std::size_t(i) * 3 + 2];
            opaque = opaque && rgba[std::size_t(i) * 4 + 3] == 255;
        }
        CHECK(same);
        CHECK(opaque);
        // F12: GL_RGB, OSG's default packing 4: padded rows, padding bytes untouched.
        const std::size_t rb3 = packedRowBytes(w, 3, 0, 4);
        std::vector<std::uint8_t> rgb(rb3 * std::size_t(h), 0x55);
        serveFromGrab(grab.data(), W, H, 3, x, y, w, h, 3, rb3, rgb.data());
        bool same3 = true, padKept = true;
        for (int row = 0; row < h; ++row)
        {
            for (int i = 0; i < w * 3; ++i)
                same3 = same3 && rgb[std::size_t(row) * rb3 + std::size_t(i)] == want[std::size_t(row) * w * 3 + std::size_t(i)];
            for (std::size_t i = std::size_t(w) * 3; i < rb3; ++i)
                padKept = padKept && rgb[std::size_t(row) * rb3 + i] == 0x55;
        }
        CHECK(same3);
        CHECK(padKept);
    }

    // A read past the grab (the GL canvas is a resize ahead of the WebGPU one): zeros, not garbage.
    std::vector<std::uint8_t> out(4 * 2, 0x55);
    serveFromGrab(grab.data(), W, H, 3, W - 1, 0, 2, 1, 4, 8, out.data());
    CHECK(out[3] == 255);
    CHECK(out[4] == 0 && out[5] == 0 && out[6] == 0 && out[7] == 0);

    // No grab yet: black, opaque, padding untouched.
    std::vector<std::uint8_t> blk(8 * 2, 0x55);
    fillBlack(2, 2, 3, 8, blk.data());
    CHECK(blk[0] == 0 && blk[5] == 0 && blk[6] == 0x55 && blk[8] == 0 && blk[15] == 0x55);
    std::vector<std::uint8_t> blk4(8, 0x55);
    fillBlack(2, 1, 4, 8, blk4.data());
    CHECK(blk4[0] == 0 && blk4[3] == 255 && blk4[7] == 255);
}

static void warmGrabs()
{
    CHECK(warmGrabDue(1, false, 0, false));                       // first frame: grab
    CHECK(!warmGrabDue(1, false, 0, true));                       // one in flight: wait
    CHECK(!warmGrabDue(100, true, 1, false));                     // 99 frames: still fresh
    CHECK(warmGrabDue(1 + kWarmEveryFrames, true, 1, false));    // due
    CHECK(!warmGrabDue(1 + kWarmEveryFrames, true, 1, true));
    CHECK(kServeMaxAgeFrames > kWarmEveryFrames);                 // a warm grab is always servable
}

// OT3-254: where each request is encoded. The thumbnail wants the canvas BEFORE the GUI (WebGL2 reads
// it at the HUD camera's bin 100), F12 the presented one, the global map's cpuCopy its own render
// texture at the end of the overlay camera's pass.
static void encodePoints()
{
    const char texA = 0, texB = 0;
    Request end{ 0, 0, 4, 4, Surface::Canvas, 3, 0 };
    Request pre{ 0, 0, 4, 4, Surface::Canvas, 3, 2, nullptr, Stage::PreGui };
    Request rttA{ 8, 8, 2, 2, Surface::RenderTexture, 4, 1, &texA };
    Request rttB{ 0, 0, 2, 2, Surface::RenderTexture, 4, 3, &texB };
    const EncodePoint atEndGui{ Surface::Canvas, nullptr, Stage::EndOfFrame, true };
    const EncodePoint atEndNoGui{ Surface::Canvas, nullptr, Stage::EndOfFrame, false };
    const EncodePoint atPreGui{ Surface::Canvas, nullptr, Stage::PreGui, false };
    const EncodePoint atA{ Surface::RenderTexture, &texA };
    CHECK(servedAt(end, atEndGui) && servedAt(end, atEndNoGui) && !servedAt(end, atPreGui) && !servedAt(end, atA));
    CHECK(servedAt(pre, atPreGui) && !servedAt(pre, atEndGui)); // never a picture with the GUI in it
    CHECK(servedAt(pre, atEndNoGui));                            // no GUI this frame: the canvas is pre-GUI
    CHECK(servedAt(rttA, atA) && !servedAt(rttB, atA) && !servedAt(rttA, atEndNoGui) && !servedAt(rttA, atPreGui));
    Request untargeted = rttA;
    untargeted.target = nullptr;
    CHECK(!servedAt(untargeted, EncodePoint{ Surface::RenderTexture, nullptr }));

    Slots s(4);
    s.request(end);
    s.request(rttA);
    s.request(pre);
    s.request(rttB);
    CHECK(s.wanted(atPreGui) && s.wanted(atA));
    // The overlay pass ends: only its own read, ahead of the canvas requests queued before it.
    int i = s.takeForEncode(1, atA);
    CHECK(i >= 0 && s.slot(i).req.cookie == 1);
    CHECK(s.takeForEncode(1, atA) == -1);
    CHECK(!s.wanted(atA));
    // The GUI begins: the pre-GUI grab, not the end-of-frame one.
    i = s.takeForEncode(1, atPreGui);
    CHECK(i >= 0 && s.slot(i).req.cookie == 2);
    CHECK(s.takeForEncode(1, atPreGui) == -1);
    // End of frame: the whole-canvas grab; texture B (no pass this frame) waits.
    i = s.takeForEncode(1, atEndGui);
    CHECK(i >= 0 && s.slot(i).req.cookie == 0);
    CHECK(s.takeForEncode(1, atEndGui) == -1);
    CHECK(s.queued() == 1);
    // Texture B never draws again (its camera is gone): dropped after kRttHoldMaxFrames, reported.
    CHECK(s.dropStale(kRttHoldMaxFrames, kRttHoldMaxFrames).empty());
    const std::vector<Request> stale = s.dropStale(kRttHoldMaxFrames + 1, kRttHoldMaxFrames);
    CHECK(stale.size() == 1 && stale[0].cookie == 3 && s.queued() == 0);
    // Canvas requests are never dropped as stale (every frame has an end).
    Slots c(1);
    c.request(end);
    CHECK(c.dropStale(1000, 1).empty() && c.queued() == 1);
    // Every slot busy: nothing is taken, the request keeps its place.
    Slots busy(1);
    busy.request(rttA);
    busy.request(Request{ 0, 0, 1, 1, Surface::RenderTexture, 4, 7, &texA });
    CHECK(busy.takeForEncode(2, atA) == 0);
    CHECK(busy.takeForEncode(2, atA) == -1 && busy.queued() == 1);
}

static void grabChoice()
{
    CHECK(pickGrab(true, true, true) == 1);   // thumbnail: the scene without the save menu over it
    CHECK(pickGrab(true, false, true) == 0);  // no pre-GUI grab yet: the canvas, not black
    CHECK(pickGrab(false, true, true) == 0);  // F12: what is on screen, GUI included (as WebGL2)
    CHECK(pickGrab(false, true, false) == 1);
    CHECK(pickGrab(true, false, false) == -1 && pickGrab(false, false, false) == -1);
}

static void overlayReads()
{
    // The global map's cpuCopy: an FBO read of an image the WebGPU scene fills is left alone.
    ReadContext c;
    c.webgpuRunning = true;
    c.format = kGlRgba;
    c.type = kGlUnsignedByte;
    c.readFramebuffer = 5;
    const char* why = nullptr;
    CHECK(routeRead(c, &why) == ReadRoute::Gl && why != nullptr); // nobody serves it: GL, logged
    c.claimedDestination = true;
    CHECK(routeRead(c) == ReadRoute::Rtt);
    ReadContext webgl2 = c;
    webgl2.webgpuRunning = false;
    CHECK(routeRead(webgl2) == ReadRoute::Gl); // WebGL2: the plain GL read, whatever is claimed
    ReadContext canvas = c;
    canvas.readFramebuffer = 0;
    CHECK(routeRead(canvas) == ReadRoute::Grab);

    // copyResult waits while the read is in flight, at most kRttHoldMaxFrames.
    CHECK(holdForRtt(RttReadState::Requested, 10, 11));
    CHECK(holdForRtt(RttReadState::Requested, 10, 10 + kRttHoldMaxFrames));
    CHECK(!holdForRtt(RttReadState::Requested, 10, 11 + kRttHoldMaxFrames));
    CHECK(!holdForRtt(RttReadState::Landed, 10, 11));
    CHECK(!holdForRtt(RttReadState::Failed, 10, 11));

    // The readback (GL rows, RGBA, tight) lands in the image row for row, as glReadPixels would.
    const std::uint8_t src[2 * 3 * 4] = { 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24 };
    std::vector<std::uint8_t> img(3 * 2 * 4, 0xAA);
    copyIntoImage(src, 3, 2, 4, img.data(), 3, 2, 12);
    bool same = true;
    for (int i = 0; i < 24; ++i)
        same = same && img[std::size_t(i)] == src[i];
    CHECK(same);
    // A clamped copy (2 x 1) into a bigger image: only the overlap, the rest untouched.
    std::vector<std::uint8_t> big(3 * 2 * 4, 0xAA);
    copyIntoImage(src, 2, 1, 4, big.data(), 3, 2, 12);
    CHECK(big[0] == 1 && big[7] == 8 && big[8] == 0xAA && big[12] == 0xAA);
}

int main()
{
    rowPitch();
    origin();
    unpackMatchesWebGL2();
    slots();
    latest();
    readPixelsRoute();
    packing();
    serveMatchesWebGL2();
    warmGrabs();
    encodePoints();
    grabChoice();
    overlayReads();
    return CHECK_DONE();
}
