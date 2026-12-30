// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_NIF_FALLFLOW_HPP
#define OPENMW_COMPONENTS_NIF_FALLFLOW_HPP

// OT3-1274: falling water gathers speed. The waterfall meshes slide their texture along the sheet at one rate, and how
// fast it runs over a stretch follows from how much of the texture lies on it. As made, the water bolts over the lip,
// slows down below it and only then speeds up. Laid out by the time a fall takes, it starts slowly and gathers speed; it
// is as long on its way as before. Done once, when the mesh loads. No OSG in here: server/test/fallspeed.test.ts compiles it.

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <string_view>
#include <vector>

namespace Nif::FallFlow
{
    constexpr float sLipSpeed = 70.f; // units a second: a metre, as water leaves an edge
    constexpr float sGravity = 686.f; // units a second, every second: 9.8 metres

    /// The five sheets of the original, by the hash of the file: a mod's own waterfall stays as its maker laid it out.
    inline bool isFall(std::string_view hash)
    {
        constexpr std::array<std::string_view, 5> falls{
            "0f6c9f1e93670eef1b0c0f3259708d6e", // x/ex_vivec_waterfall_01
            "59740c054645315a0aaea6a7f534ce89", // x/ex_vivec_waterfall_03
            "92d1e127ff5a7b2b885738d90c304667", // x/ex_vivec_waterfall_05
            "9438bfb5e6a494f767034812643f5e9d", // i/in_om_waterfall_small
            "038ccc746410e4b299e1c77ead8962ce", // i/in_om_waterfall
        };
        return std::find(falls.begin(), falls.end(), hash) != falls.end();
    }

    /// Lays V out anew from the lip down; the lip, the foot and what flows toward the lip keep theirs. False, and
    /// nothing changed, if this is no sheet that falls. V grows downstream, and a row across the sheet has one V.
    template <class Vertices, class Coordinates>
    bool quicken(const Vertices& vertices, Coordinates& uvs)
    {
        struct Row
        {
            float mV;
            std::array<float, 3> mMiddle;
            float mCount;
            float mTime;
        };
        if (uvs.size() != vertices.size())
            return false;
        std::vector<Row> rows;
        const auto rowOf = [&rows](float v) {
            return std::find_if(rows.begin(), rows.end(), [v](const Row& row) { return std::abs(row.mV - v) < 0.02f; });
        };
        for (std::size_t i = 0; i < uvs.size(); ++i)
        {
            auto row = rowOf(uvs[i][1]);
            if (row == rows.end())
                row = rows.insert(rows.end(), Row{ uvs[i][1], { 0.f, 0.f, 0.f }, 0.f, 0.f });
            for (unsigned axis = 0; axis < 3; ++axis)
                row->mMiddle[axis] += vertices[i][axis];
            row->mCount += 1.f;
        }
        for (Row& row : rows)
            for (float& value : row.mMiddle)
                value /= row.mCount;
        std::sort(rows.begin(), rows.end(), [](const Row& a, const Row& b) { return a.mV < b.mV; });

        const auto way = [](const Row& a, const Row& b) {
            return std::hypot(b.mMiddle[0] - a.mMiddle[0], b.mMiddle[1] - a.mMiddle[1], b.mMiddle[2] - a.mMiddle[2]);
        };
        // The lip: the last row before the sheet goes down by more than two parts in five of its way.
        std::size_t lip = 0;
        while (lip + 1 < rows.size()
            && !(rows[lip].mMiddle[2] - rows[lip + 1].mMiddle[2] > 0.4f * way(rows[lip], rows[lip + 1])))
            ++lip;
        if (lip + 2 >= rows.size()) // no sheet, or one stretch, which has one speed whatever is done
            return false;
        const auto speed = [&](const Row& row) {
            const float drop = std::max(rows[lip].mMiddle[2] - row.mMiddle[2], 0.f);
            return std::sqrt(sLipSpeed * sLipSpeed + 2.f * sGravity * drop);
        };
        for (std::size_t i = lip + 1; i < rows.size(); ++i)
            rows[i].mTime
                = rows[i - 1].mTime + 2.f * way(rows[i - 1], rows[i]) / (speed(rows[i - 1]) + speed(rows[i]));

        const float first = rows[lip].mV;
        const float share = (rows.back().mV - first) / rows.back().mTime;
        for (std::size_t i = 0; i < uvs.size(); ++i)
        {
            const auto row = rowOf(uvs[i][1]);
            if (row > rows.begin() + static_cast<std::ptrdiff_t>(lip))
                uvs[i][1] = first + share * row->mTime;
        }
        return true;
    }
}

#endif
