// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2514: host test of the packs of generated maps the browser keeps (openmw/components/resource/mappack.cpp).
// Built and run by server/test/mappack.test.ts. One line per check; the exit code is the number of failures.
#include <components/resource/mappack.hpp>

#include <cmath>
#include <cstdio>

using namespace Resource;

static int failures = 0;
static void check(bool ok, const char* name)
{
    std::printf("%s %s\n", ok ? "ok  " : "FAIL", name);
    failures += !ok;
}

static MapDone made(const char* name, int w, int h, bool gloss)
{
    MapJob job;
    job.mName = name;
    job.mWidth = w;
    job.mHeight = h;
    job.mRowStep = w * 4;
    job.mBytes.assign(job.mRowStep * h, 255);
    // Whole numbers only: the same bytes on every machine and compiler.
    for (int y = 0; y < h; ++y)
        for (int x = 0; x < w; ++x)
            for (int c = 0; c < 3; ++c)
                job.mBytes[(y * w + x) * 4 + c] = static_cast<std::uint8_t>((x % 16 < 2 || y % 16 < 2 ? 60 : 150) + (x * 7 + y * 13) % 11 + c * 4);
    job.mOptions.mClass = NormalGen::MaterialClass::Stone;
    job.mOptions.mDownscale = 1;
    job.mOptions.mGloss = gloss;
    return runMapJob(job);
}

static bool same(const std::vector<NormalGen::Level>& a, const std::vector<NormalGen::Level>& b)
{
    if (a.size() != b.size())
        return false;
    for (std::size_t i = 0; i < a.size(); ++i)
        if (a[i].mWidth != b[i].mWidth || a[i].mHeight != b[i].mHeight || a[i].mData != b[i].mData)
            return false;
    return true;
}

int main()
{
    const MapDone wall = made("textures/tx_wall.dds", 128, 64, true), trim = made("textures/tx_trim.dds", 64, 64, false);
    check(wall.mMade && trim.mMade, "two maps to keep");
    std::vector<std::uint8_t> pack;
    writeMap(pack, 77, wall, 1);
    writeMap(pack, 77, trim, 0);
    std::vector<StoredMap> back;
    check(readMaps(pack.data(), pack.size(), 77, back) && back.size() == 2, "the pack is read back");
    check(back.size() == 2 && back[0].mMap.mName == wall.mName && back[0].mOrigin == 1 && back[0].mMap.mMade
            && same(back[0].mMap.mResult.mNormal, wall.mResult.mNormal) && same(back[0].mMap.mResult.mGloss, wall.mResult.mGloss)
            && same(back[1].mMap.mResult.mNormal, trim.mResult.mNormal) && back[1].mMap.mResult.mGloss.empty(),
        "the maps are the ones written");
    back.clear();
    check(!readMaps(pack.data(), pack.size(), 78, back) && back.empty(), "another version is refused");
    int read = 0;
    for (std::size_t n = 0; n < pack.size(); ++n)
        read += readMaps(std::vector<std::uint8_t>(pack.begin(), pack.begin() + n).data(), n, 77, back);
    // Cut exactly at a map's end (and after the header) a pack is a shorter pack.
    check(read == 2, "cut short anywhere inside a map it is refused");
    unsigned seed = 1;
    for (int i = 0; i < 3000; ++i)
    {
        std::vector<std::uint8_t> bad = pack;
        for (int k = 0; k < 4; ++k)
        {
            seed = seed * 1103515245u + 12345u;
            bad[(seed >> 8) % (i % 2 ? 60 : bad.size())] = static_cast<std::uint8_t>(seed >> 24);
        }
        std::vector<StoredMap> any;
        readMaps(bad.data(), bad.size(), 77, any);
    }
    check(true, "damaged bytes are read without a crash");
    // Slopes as eighths of a degree or so: compilers may differ in the last bit of a byte.
    std::uint32_t h = 2166136261u;
    for (const NormalGen::Level& l : wall.mResult.mNormal)
        for (const std::uint8_t v : l.mData)
        {
            const std::uint8_t q = static_cast<std::uint8_t>((v + 4) / 8);
            h = hashBytes(&q, 1, h);
        }
    std::printf("print %u version %u\n", h, kMapsVersion);
    std::printf("%d failure(s)\n", failures);
    return failures;
}
