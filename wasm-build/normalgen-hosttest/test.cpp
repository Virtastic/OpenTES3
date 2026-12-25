// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1157: host test of the generated normal/gloss maps (openmw/components/resource/normalgen.cpp).
// Built and run by server/test/normalgen.test.ts with the host g++ (no OSG, no engine build):
//   g++ -std=c++20 -O2 -I openmw wasm-build/normalgen-hosttest/test.cpp
//       openmw/components/resource/normalgen.cpp openmw/components/resource/normalgenold.cpp openmw/components/resource/s3tcdecode.cpp && ./a.out
// Each check prints one line; the exit code is the number of failures.

#include <algorithm>
#include <components/resource/normalgen.hpp>
#include <components/resource/s3tcdecode.hpp>

#include <chrono>
#include <cmath>
#include <cstdio>
#include <random>
#include <vector>

using namespace Resource::NormalGen;

static int failures = 0;
#define CHECK(cond, ...)                                                                                              \
    do                                                                                                                 \
    {                                                                                                                  \
        const bool ok_ = (cond);                                                                                       \
        std::printf("%s ", ok_ ? "ok  " : "FAIL");                                                                     \
        std::printf(__VA_ARGS__);                                                                                      \
        std::printf("\n");                                                                                             \
        if (!ok_)                                                                                                      \
            ++failures;                                                                                                \
    } while (0)

namespace
{
    constexpr float kPi = 3.14159265358979f;

    std::vector<std::uint8_t> image(int w, int h, auto&& fn)
    {
        std::vector<std::uint8_t> px(static_cast<std::size_t>(w) * h * 4);
        for (int y = 0; y < h; ++y)
            for (int x = 0; x < w; ++x)
            {
                std::uint8_t* p = &px[(static_cast<std::size_t>(y) * w + x) * 4];
                float l = 0.f, a = 1.f;
                fn(x, y, l, a);
                const auto v = static_cast<std::uint8_t>(std::lround(std::clamp(l, 0.f, 1.f) * 255.f));
                p[0] = p[1] = p[2] = v;
                p[3] = static_cast<std::uint8_t>(std::lround(std::clamp(a, 0.f, 1.f) * 255.f));
            }
        return px;
    }

    float nx(const Level& l, int x, int y) { return l.mData[(static_cast<std::size_t>(y) * l.mWidth + x) * 2] / 255.f * 2.f - 1.f; }
    float ny(const Level& l, int x, int y) { return l.mData[(static_cast<std::size_t>(y) * l.mWidth + x) * 2 + 1] / 255.f * 2.f - 1.f; }
    float tilt(const Level& l, int x, int y)
    {
        const float a = nx(l, x, y), b = ny(l, x, y);
        return std::asin(std::min(1.f, std::sqrt(a * a + b * b))) * 180.f / kPi;
    }
    float meanTiltRow(const Level& l, int y)
    {
        float s = 0;
        for (int x = 0; x < l.mWidth; ++x)
            s += tilt(l, x, y);
        return s / l.mWidth;
    }
    float meanTiltCol(const Level& l, int x)
    {
        float s = 0;
        for (int y = 0; y < l.mHeight; ++y)
            s += tilt(l, x, y);
        return s / l.mHeight;
    }
    float meanTilt(const Level& l)
    {
        float s = 0;
        for (int y = 0; y < l.mHeight; ++y)
            s += meanTiltRow(l, y);
        return s / l.mHeight;
    }
}

int main()
{
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    // --- classes (G3) ---
    CHECK(classify("textures/tx_wall_brick_imp_01.dds") == MaterialClass::Stone, "brick is stone (12 deg)");
    CHECK(classify("textures/tx_wood_hull15.dds") == MaterialClass::Wood, "ship hull is wood");
    CHECK(classify("textures/tx_ai_grass_dirt_01.dds") == MaterialClass::Terrain, "grassy dirt is terrain ground");
    CHECK(classify("textures/tx_redoran_marble_white.dds") == MaterialClass::Plaster, "marble is plaster/marble (4 deg)");
    CHECK(classify("textures/tx_dwrv_trim18.dds") == MaterialClass::Dwemer, "Dwemer trim is Dwemer metal");
    CHECK(classify("textures/tx_dwrv_golemvent00.dds") == MaterialClass::Dwemer, "golemvent is machinery, not a creature");
    CHECK(classify("textures/tx_b_n_dark elf_m_head_01.dds") == MaterialClass::Off, "heads are off");
    CHECK(classify("textures/tx_b_n_wood elf_f_skins.dds") == MaterialClass::Off, "wood elf skin is off, not wood");
    CHECK(classify("textures/tx_sky_clear.dds") == MaterialClass::Off, "sky is off");
    CHECK(classify("textures/tx_bm_water_01.dds") == MaterialClass::Off, "water is off");
    CHECK(classify("textures/menu_head_block_top.dds") == MaterialClass::Off, "GUI is off");
    CHECK(classify("textures/tx_signpost_balmora.dds") == MaterialClass::Off, "signs are off");
    CHECK(classify("textures/tx_guar_skin.dds") == MaterialClass::Off, "creature skins are off");
    CHECK(classify("textures/tx_leaves_02.dds") == MaterialClass::Off, "alpha-card foliage is off");
    CHECK(classify("textures/tx_grass_02.dds") == MaterialClass::Off, "grass cards are off");
    CHECK(classify("textures/tx_apprentice_rug.dds") == MaterialClass::Cloth, "apprentice is not ice");
    CHECK(classify("textures/tx_wall_brick_imp_01_n.dds") == MaterialClass::Off, "a normal map is not a diffuse");
    CHECK(classify("meshes/x/tx_stone.dds") == MaterialClass::Off, "only textures/");
    CHECK(classify("textures/tx_w_iron_longsword.dds") == MaterialClass::Metal, "weapons are metal");
    CHECK(targetTiltDegrees(MaterialClass::Stone) == 12.f && targetTiltDegrees(MaterialClass::Wood) == 9.f
            && targetTiltDegrees(MaterialClass::Terrain) == 6.f && targetTiltDegrees(MaterialClass::Plaster) == 4.f
            && targetTiltDegrees(MaterialClass::Metal) == 3.f && targetTiltDegrees(MaterialClass::Cloth) == 3.f
            && targetTiltDegrees(MaterialClass::Default) == 5.f && targetTiltDegrees(MaterialClass::Off) == 0.f,
        "class targets 12/9/6/4/3/3/5/0 deg");

    Options full;
    full.mClass = MaterialClass::Stone;
    full.mDownscale = 1;
    full.mMaxSize = 256;

    // --- flat, tiny, off ---
    {
        Result r;
        auto flat = image(64, 64, [](int, int, float& l, float&) { l = 0.5f; });
        CHECK(!generate(flat.data(), 64, 64, full, r) && r.mNormal.empty(), "a flat image gets no map (renders as today)");
        auto small = image(16, 16, [](int x, int, float& l, float&) { l = (x % 2) * 1.f; });
        CHECK(!generate(small.data(), 16, 16, full, r), "under 32 px gets no map");
        Options off = full;
        off.mClass = MaterialClass::Off;
        auto bumps = image(64, 64, [](int x, int, float& l, float&) { l = 0.5f + 0.3f * std::sin(x * 2 * kPi / 8); });
        CHECK(!generate(bumps.data(), 64, 64, off, r), "an Off class gets no map");
        CHECK(encodeUnorm(0.f) == 128, "flat encodes as (0.5, 0.5): %d", encodeUnorm(0.f));
    }

    // --- ridges along x: tilt only in x, the right sign, gain to the class target ---
    {
        const int w = 128, h = 128;
        auto px = image(w, h, [](int x, int, float& l, float&) { l = 0.5f + 0.25f * std::sin(x * 2 * kPi / 16); });
        Result r;
        const bool ok = generate(px.data(), w, h, full, r);
        CHECK(ok && r.mWrap.mU && r.mWrap.mV, "a 16-px sine tiles both ways");
        const Level& l0 = r.mNormal[0];
        float maxNy = 0;
        for (int y = 0; y < h; ++y)
            for (int x = 0; x < w; ++x)
                maxNy = std::max(maxNy, std::abs(ny(l0, x, y)));
        CHECK(maxNy <= 1.5f / 127.f, "ridges along x tilt only in x (|ny| max %.4f)", maxNy);
        // Height rises from x=0 (sin' > 0): the normal leans to -x.
        CHECK(nx(l0, 0, 10) < -0.05f && nx(l0, 8, 10) > 0.05f, "uphill leans the normal back (nx %.3f at 0, %.3f at 8)",
            nx(l0, 0, 10), nx(l0, 8, 10));
        CHECK(std::abs(r.mMedianTiltDegrees - 12.f) < 1.f, "median tilt hits the stone target: %.2f deg", r.mMedianTiltDegrees);

        Options wood = full;
        wood.mClass = MaterialClass::Wood;
        generate(px.data(), w, h, wood, r);
        CHECK(std::abs(r.mMedianTiltDegrees - 9.f) < 1.f, "the same texture as wood: %.2f deg (gain per class)", r.mMedianTiltDegrees);

        // Contrast changes it little (auto-gain) until the gain reaches its cap: a quarter of the amplitude.
        auto faint = image(w, h, [](int x, int, float& l, float&) { l = 0.5f + 0.06f * std::sin(x * 2 * kPi / 16); });
        generate(faint.data(), w, h, full, r);
        CHECK(r.mMedianTiltDegrees > 7.f && r.mMedianTiltDegrees < 13.f, "a faint texture is gained too, up to the cap: %.2f deg", r.mMedianTiltDegrees);
    }

    // --- G4 mips: down to 1x1, the slope fades ---
    {
        std::mt19937 rng(7);
        std::uniform_real_distribution<float> d(0.f, 1.f);
        std::vector<float> noise(64 * 64);
        for (float& v : noise)
            v = d(rng);
        auto px = image(64, 64, [&](int x, int y, float& l, float&) {
            l = 0.3f + 0.4f * noise[y * 64 + x] * 0.3f + 0.2f * std::sin(x * 2 * kPi / 8) * std::sin(y * 2 * kPi / 8);
        });
        Result r;
        generate(px.data(), 64, 64, full, r);
        bool sizes = r.mNormal.size() == 7;
        for (std::size_t i = 0; i < r.mNormal.size(); ++i)
            sizes = sizes && r.mNormal[i].mWidth == (64 >> i) && r.mNormal[i].mHeight == (64 >> i)
                && r.mNormal[i].mData.size() == static_cast<std::size_t>(64 >> i) * (64 >> i) * 2;
        CHECK(sizes, "64 px gives 7 RG8 levels down to 1x1");
        const float t0 = meanTilt(r.mNormal[0]), t1 = meanTilt(r.mNormal[1]), t2 = meanTilt(r.mNormal[2]);
        CHECK(t1 < t0 && t2 < t1, "relief fades down the chain: %.2f > %.2f > %.2f deg", t0, t1, t2);
        CHECK(meanTilt(r.mNormal.back()) < 0.5f, "the 1x1 level is flat");
        CHECK(byteSize(r) == 2 * (4096 + 1024 + 256 + 64 + 16 + 4 + 1), "byteSize counts every level: %zu", byteSize(r));
    }

    // --- tier sizes: mid (half, at most 128) and high (full, at most 256) ---
    {
        auto px = image(512, 256, [](int x, int y, float& l, float&) { l = 0.5f + 0.2f * std::sin(x * 2 * kPi / 32) * std::cos(y * 2 * kPi / 32); });
        Options mid;
        mid.mClass = MaterialClass::Stone;
        mid.mDownscale = 2;
        mid.mMaxSize = 128;
        Result r;
        if (!generate(px.data(), 512, 256, mid, r))
            r.mNormal.assign(1, Level{});
        CHECK(r.mNormal[0].mWidth == 128 && r.mNormal[0].mHeight == 64, "mid: 512x256 -> 128x64 (%dx%d)", r.mNormal[0].mWidth,
            r.mNormal[0].mHeight);
        Options high = mid;
        high.mDownscale = 1;
        high.mMaxSize = 256;
        if (!generate(px.data(), 512, 256, high, r))
            r.mNormal.assign(1, Level{});
        CHECK(r.mNormal[0].mWidth == 256 && r.mNormal[0].mHeight == 128, "high: 512x256 -> 256x128 (%dx%d)", r.mNormal[0].mWidth,
            r.mNormal[0].mHeight);
    }

    // --- G1: a trim that tiles along U only gets no ridge on its top and bottom rows ---
    {
        const int w = 128, h = 64;
        auto px = image(w, h, [&](int x, int y, float& l, float&) {
            l = 0.15f + 0.7f * y / (h - 1) + 0.04f * std::sin(x * 2 * kPi / 8) * std::sin(y * 2 * kPi / 8);
        });
        const Wrap wrap = detectWrap(px.data(), w, h);
        CHECK(wrap.mU && !wrap.mV, "U tiles, V does not (u %d v %d)", wrap.mU, wrap.mV);
        Result r;
        generate(px.data(), w, h, full, r);
        const Level& l0 = r.mNormal[0];
        float interior = 0;
        for (int y = 4; y < h - 4; ++y)
            interior += meanTiltRow(l0, y);
        interior /= (h - 8);
        const float top = meanTiltRow(l0, 0), bottom = meanTiltRow(l0, h - 1);
        CHECK(top < 2.f * interior && bottom < 2.f * interior, "no seam ridge: top %.2f, bottom %.2f, interior %.2f deg", top,
            bottom, interior);
    }

    // --- G2: an alpha cutout gets no rim ---
    {
        const int w = 64, h = 64;
        auto px = image(w, h, [&](int x, int y, float& l, float& a) {
            if (x >= w / 2 && x < w - 4)
            {
                l = 0.f;
                a = 0.f;
            }
            else
                l = 0.6f + 0.05f * std::sin(x * 2 * kPi / 8) * std::sin(y * 2 * kPi / 8);
        });
        Result r;
        generate(px.data(), w, h, full, r);
        const Level& l0 = r.mNormal[0];
        float interior = 0;
        for (int x = 4; x < w / 2 - 4; ++x)
            interior += meanTiltCol(l0, x);
        interior /= (w / 2 - 8);
        const float rim = std::max(meanTiltCol(l0, w / 2 - 1), meanTiltCol(l0, w / 2));
        CHECK(rim < 2.f * interior, "the cut edge is no cliff: rim %.2f, interior %.2f deg", rim, interior);
    }

    // --- DXT input: the decoded diffuse of a block-compressed texture (DXT1 RGBA) ---
    {
        const int w = 256, h = 256;
        std::mt19937 rng(11);
        std::vector<std::uint8_t> dxt(static_cast<std::size_t>(w / 4) * (h / 4) * 8);
        for (std::size_t b = 0; b < dxt.size(); b += 8)
        {
            // Two RGB565 greys (c0 > c1: 4-colour mode) and random indices.
            const std::uint16_t g0 = static_cast<std::uint16_t>(16 + rng() % 15), g1 = static_cast<std::uint16_t>(rng() % 15);
            const std::uint16_t c0 = static_cast<std::uint16_t>((g0 << 11) | ((g0 * 2) << 5) | g0);
            const std::uint16_t c1 = static_cast<std::uint16_t>((g1 << 11) | ((g1 * 2) << 5) | g1);
            dxt[b] = c0 & 0xff;
            dxt[b + 1] = c0 >> 8;
            dxt[b + 2] = c1 & 0xff;
            dxt[b + 3] = c1 >> 8;
            for (int i = 4; i < 8; ++i)
                dxt[b + i] = static_cast<std::uint8_t>(rng());
        }
        std::vector<std::uint8_t> rgba(static_cast<std::size_t>(w) * h * 4);
        const auto t0 = std::chrono::steady_clock::now();
        const bool decoded = Resource::decodeS3tc(Resource::S3tcFormat::Dxt1Rgba, dxt.data(), dxt.size(), w, h, rgba.data());
        Result r;
        const bool ok = decoded && generate(rgba.data(), w, h, full, r);
        double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
        // The best of six: another process on the machine can only make a run longer (55.7 ms under load, 2026-12-22).
        for (int again = 0; again < 5; ++again)
        {
            Result r2;
            const auto t2 = std::chrono::steady_clock::now();
            if (Resource::decodeS3tc(Resource::S3tcFormat::Dxt1Rgba, dxt.data(), dxt.size(), w, h, rgba.data()))
                generate(rgba.data(), w, h, full, r2);
            ms = std::min(ms, std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t2).count());
        }
        bool unit = ok;
        for (const Level& l : r.mNormal)
            for (int y = 0; y < l.mHeight; ++y)
                for (int x = 0; x < l.mWidth; ++x)
                    unit = unit && nx(l, x, y) * nx(l, x, y) + ny(l, x, y) * ny(l, x, y) <= 1.02f;
        CHECK(unit && r.mNormal.size() == 9, "a 256 px DXT1 decodes and gives 9 levels of valid normals");
        CHECK(r.mMedianTiltDegrees > 5.f && r.mMedianTiltDegrees < 13.f, "DXT block noise is gained, not amplified: %.2f deg",
            r.mMedianTiltDegrees);
        CHECK(ms < 30.0, "timing: 256 px DXT1 decode + G1-G4 full size in %.1f ms (note: 4.3 ms native prototype, -O2)", ms);
        std::printf("info 256px-dxt1-full-ms %.2f\n", ms);

        Options mid = full;
        mid.mDownscale = 2;
        mid.mMaxSize = 128;
        const auto t1 = std::chrono::steady_clock::now();
        generate(rgba.data(), w, h, mid, r);
        const double msMid = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t1).count();
        std::printf("info 256px-mid-ms %.2f bytes %zu\n", msMid, byteSize(r));
        CHECK(byteSize(r) < 128 * 128 * 2 * 4 / 3 + 64, "mid map of a 256 px texture is under 44 KB: %zu", byteSize(r));
    }

    // --- G5 gloss: class f0, shininess from roughness, crevices rougher, Toksvig lowers it down the chain ---
    {
        CHECK(std::abs(shininessOf(0.75f) - (2.f / std::pow(0.75f, 4.f) - 2.f)) < 1e-3f && shininessOf(0.01f) == 255.f
                && shininessOf(1.f) == 1.f,
            "shininess = 2/r^4 - 2 clamped to [1, 255]");
        std::mt19937 rng(3);
        std::uniform_real_distribution<float> d(0.f, 1.f);
        auto px = image(64, 64, [&](int, int, float& l, float&) { l = 0.2f + 0.6f * d(rng); });
        Options g = full;
        g.mGloss = true;
        g.mClass = MaterialClass::Stone;
        Result r;
        generate(px.data(), 64, 64, g, r);
        CHECK(r.mGloss.size() + 1 == r.mNormal.size() && r.mGloss[0].mData.size() == 32 * 32 * 4,
            "gloss at half the normal map's size, down to 1x1 (RGBA8)");
        const float sStone = shininessOf(0.75f), sCrev = shininessOf(0.95f);
        int below = 0, over = 0;
        for (std::size_t i = 0; i < 32 * 32; ++i)
        {
            const int a = r.mGloss[0].mData[i * 4 + 3];
            below += a < static_cast<int>(sCrev);
            over += a > std::lround(sStone);
        }
        CHECK(below == 0 && over == 0, "level 0 lies between the crevice and the class: %d under, %d over", below, over);
        CHECK(r.mGloss[0].mData[0] <= 11, "dielectric f0 0.04 (rgb %d)", r.mGloss[0].mData[0]);
        auto meanA = [&](const Level& l) {
            double s = 0;
            for (std::size_t i = 0; i < l.mData.size(); i += 4)
                s += l.mData[i + 3];
            return s / (l.mData.size() / 4);
        };
        int above = 0;
        for (std::size_t lv = 1; lv < r.mGloss.size(); ++lv)
            for (std::size_t i = 0; i < r.mGloss[lv].mData.size(); i += 4)
                above += r.mGloss[lv].mData[i + 3] > std::lround(sStone);
        CHECK(above == 0 && meanA(r.mGloss[2]) < sStone - 0.2,
            "Toksvig: no mip is shinier than the class (%d above), level 2 mean %.2f < %.2f", above, meanA(r.mGloss[2]), sStone);
        CHECK(classSpecular(MaterialClass::Dwemer).mF0[0] > classSpecular(MaterialClass::Dwemer).mF0[2],
            "Dwemer highlight is copper-tinted");
    }

    // --- OT3-2511: what the retail walls got wrong -----------------------------------------------
    {
        std::mt19937 rng(5);
        std::uniform_real_distribution<float> d(-1.f, 1.f);
        std::vector<float> noise(128 * 128);
        for (float& v : noise)
            v = d(rng);
        const auto n = [&](int x, int y) { return noise[static_cast<std::size_t>(y) * 128 + x]; };

        // A smooth plaster wall: only the last bits of the paint move. It was gained to 12 degrees of gravel.
        auto smooth = image(128, 128, [&](int x, int y, float& l, float&) { l = 0.45f + 0.006f * n(x, y); });
        Result r;
        const bool made = generate(smooth.data(), 128, 128, full, r);
        const float calm = made ? meanTilt(r.mNormal[0]) : 0.f;
        CHECK(calm < 2.f, "a smooth wall stays smooth: mean %.2f deg", calm);

        // Blocks with dark joints and grainy faces: the joints carry the relief, not the grain.
        const auto joint = [](int x, int y) { return x % 32 < 2 || y % 32 < 2; };
        auto wall = image(128, 128, [&](int x, int y, float& l, float&) { l = (joint(x, y) ? 0.2f : 0.5f) + 0.02f * n(x, y); });
        generate(wall.data(), 128, 128, full, r);
        const auto faceAndEdge = [&](const Level& l, float& face, float& edge) {
            int nf = 0, ne = 0;
            face = edge = 0.f;
            for (int y = 0; y < 128; ++y)
                for (int x = 0; x < 128; ++x)
                {
                    const int u = x % 32, v = y % 32;
                    if (u > 6 && u < 28 && v > 6 && v < 28)
                        face += tilt(l, x, y), ++nf;
                    else if ((u == 2 || u == 31) && v > 6 && v < 28)
                        edge += tilt(l, x, y), ++ne;
                }
            face /= nf;
            edge /= ne;
        };
        float face, edge;
        faceAndEdge(r.mNormal[0], face, edge);
        CHECK(edge > 8.f * face && edge > 10.f, "the joints carry the relief, not the grain: edge %.1f, face %.1f deg", edge, face);
        CHECK(nx(r.mNormal[0], 2, 16) < 0.f && nx(r.mNormal[0], 31, 16) > 0.f, "a dark joint lies in the wall");

        // Mortar painted lighter than the stones, from the light-joints list: it lies in the wall as well.
        auto light = image(128, 128, [&](int x, int y, float& l, float&) { l = (joint(x, y) ? 0.6f : 0.3f) + 0.01f * n(x, y); });
        Options inv = full;
        inv.mLightIsLow = true;
        generate(light.data(), 128, 128, inv, r);
        CHECK(nx(r.mNormal[0], 2, 16) < 0.f && nx(r.mNormal[0], 31, 16) > 0.f, "a light joint of the list lies in the wall too");

        // The painted edge of a sheet on a red blanket: the hue changes, so it is no cliff.
        auto bed = image(128, 128, [&](int x, int y, float& l, float&) { l = 0.5f + 0.03f * std::sin(x * 2 * kPi / 8) * std::sin(y * 2 * kPi / 8); });
        for (int y = 0; y < 128; ++y)
            for (int x = 0; x < 64; ++x)
            {
                std::uint8_t* p = &bed[(static_cast<std::size_t>(y) * 128 + x) * 4];
                p[1] = p[2] = static_cast<std::uint8_t>(p[1] / 5);
            }
        Options cloth = full;
        cloth.mClass = MaterialClass::Cloth;
        generate(bed.data(), 128, 128, cloth, r);
        const float cliff = std::max(meanTiltCol(r.mNormal[0], 63), meanTiltCol(r.mNormal[0], 64));
        CHECK(cliff < 6.f, "a painted edge of another colour is no cliff: %.1f deg", cliff);
        // ?relief=old (one boot to compare with): the same picture still has the cliff it had before OT3-2511.
        Result before;
        Old::generate(bed.data(), 128, 128, cloth, before);
        const float cliffBefore = std::max(meanTiltCol(before.mNormal[0], 63), meanTiltCol(before.mNormal[0], 64));
        CHECK(cliffBefore > 25.f, "the old relief has its cliff: %.1f deg", cliffBefore);

        // No slope of a class passes its steepest, whatever the paint does.
        auto harsh = image(128, 128, [&](int x, int y, float& l, float&) { l = (x / 4 + y / 4) % 9 == 0 ? 1.f : 0.02f + 0.01f * n(x, y); });
        Options metal = full;
        metal.mClass = MaterialClass::Metal;
        generate(harsh.data(), 128, 128, metal, r);
        float steepest = 0.f;
        for (int y = 0; y < 128; ++y)
            for (int x = 0; x < 128; ++x)
                steepest = std::max(steepest, tilt(r.mNormal[0], x, y));
        CHECK(steepest <= 19.f, "no metal slope passes 18 deg: %.1f", steepest);
    }

    std::printf("%d failure(s)\n", failures);
    return failures;
}
