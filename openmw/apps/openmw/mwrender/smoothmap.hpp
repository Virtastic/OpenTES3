// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
// OT3-1520: the world map between its samples. Header-only and without OSG, so that a host test compiles it
// (server/test/smoothmap1520.test.ts).
#ifndef OPENMW_MWRENDER_SMOOTHMAP_H
#define OPENMW_MWRENDER_SMOOTHMAP_H

#include <algorithm>
#include <array>
#include <cstddef>

namespace MWRender::SmoothMap
{
    // A cell's record for the world map (WNAM) holds 9 by 9 heights, taken from every seventh of its 65 points: 0, 7, ..
    // 56 (ESM::generateWnam, and the original's files agree). What lies past the last one is between it and the first of
    // the next cell, at 64.
    constexpr int sSamples = 9;
    constexpr float sStep = 7.f;
    constexpr float sCell = 64.f;
    // A sample is the height in steps of 128 units above the sea and 16 below it, cut towards zero: a 0 is land and may be
    // as low as -15. So the coast is half-way between a 0 and a -1.
    constexpr float sCoast = -8.f;
    constexpr int sNoLand = -128; // a cell without a record: the deepest sea, as before

    inline float heightOf(int sample)
    {
        return static_cast<float>(sample) * (sample > 0 ? 128.f : 16.f);
    }

    /// The place in the palette: 0 the deepest sea, 127 the shallowest, 128 the lowest land, 255 the highest.
    inline float paletteOf(float height)
    {
        if (height >= sCoast)
            return 128.f + std::clamp(height / 128.f, 0.f, 127.f);
        return 128.f + std::clamp(height / 16.f, -128.f, -1.f);
    }

    struct Axis
    {
        std::size_t mSample; // between this one and the next
        float mShare; // of the next
    };

    /// @param at 0 to 64, from the cell's south or west edge to the next cell
    inline Axis axis(float at)
    {
        const int sample = std::clamp(static_cast<int>(at / sStep), 0, sSamples - 1);
        const float begin = sStep * static_cast<float>(sample);
        const float width = sample == sSamples - 1 ? sCell - begin : sStep;
        return { static_cast<std::size_t>(sample), std::clamp((at - begin) / width, 0.f, 1.f) };
    }

    /// One cell's samples and the first row and column of the cells north and east of it, so that neither a cell's border
    /// nor its last strip shows.
    class Cell
    {
    public:
        /// @param sample (east, north, x, y): the sample x, y (0 to 8) of this cell or of the next one east and/or north
        template <class Sample>
        explicit Cell(const Sample& sample)
        {
            for (int y = 0; y <= sSamples; ++y)
                for (int x = 0; x <= sSamples; ++x)
                    mHeights[static_cast<std::size_t>(y * (sSamples + 1) + x)]
                        = heightOf(sample(x == sSamples, y == sSamples, x % sSamples, y % sSamples));
        }

        float at(const Axis& x, const Axis& y) const
        {
            const std::size_t i = y.mSample * (sSamples + 1) + x.mSample;
            const float south = mHeights[i] + (mHeights[i + 1] - mHeights[i]) * x.mShare;
            const float north = mHeights[i + sSamples + 1]
                + (mHeights[i + sSamples + 2] - mHeights[i + sSamples + 1]) * x.mShare;
            return south + (north - south) * y.mShare;
        }

        /// The same height everywhere: every texel is as the first.
        bool isFlat() const
        {
            return std::all_of(mHeights.begin(), mHeights.end(), [this](float h) { return h == mHeights[0]; });
        }

    private:
        std::array<float, (sSamples + 1) * (sSamples + 1)> mHeights;
    };

    struct Texel
    {
        float mLand; // how much of it is land, 0 to 1
        float mLandPalette; // the mean place in the palette of its land and of its sea
        float mSeaPalette;
    };

    /// The texel x, y of a cell that is drawn `size` texels wide.
    inline Texel texel(const Cell& cell, int x, int y, int size)
    {
        const float scale = sCell / static_cast<float>(size);
        const auto height = [&](float dx, float dy) {
            return cell.at(axis((static_cast<float>(x) + dx) * scale), axis((static_cast<float>(y) + dy) * scale));
        };
        const float middle = height(0.5f, 0.5f);
        const bool land = middle >= sCoast;
        if ((height(0.f, 0.f) >= sCoast) == land && (height(1.f, 0.f) >= sCoast) == land
            && (height(0.f, 1.f) >= sCoast) == land && (height(1.f, 1.f) >= sCoast) == land)
            return { land ? 1.f : 0.f, paletteOf(middle), paletteOf(middle) };

        constexpr int parts = 8; // the coast runs through it
        int count = 0;
        float sumLand = 0.f, sumSea = 0.f;
        for (int j = 0; j < parts; ++j)
            for (int i = 0; i < parts; ++i)
            {
                const float h
                    = height((static_cast<float>(i) + 0.5f) / parts, (static_cast<float>(j) + 0.5f) / parts);
                if (h >= sCoast)
                {
                    ++count;
                    sumLand += paletteOf(h);
                }
                else
                    sumSea += paletteOf(h);
            }
        constexpr int all = parts * parts;
        return { static_cast<float>(count) / static_cast<float>(all), count > 0 ? sumLand / static_cast<float>(count) : 128.f,
            count < all ? sumSea / static_cast<float>(all - count) : 127.f };
    }
}

#endif
