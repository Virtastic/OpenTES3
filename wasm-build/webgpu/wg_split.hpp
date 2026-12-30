// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Finding 824 (OT3-1499): a frame sent to the GPU in pieces. One submit is one D3D12 command list, and Windows ends a card's
// work after 2 s of one piece; the first frames outdoors hold shadows, composite maps, the water's pictures, the scene and the
// post passes all at once. The pieces are recorded one after the other and sent in that order at the end of the frame, after
// the same uploads as before, so nothing is drawn differently. On for the two families of Intel graphics that were lost
// there, by ?wgsplit=1 anywhere, off by ?wgsplit=0. The trail names the piece that did not finish (wg_losttrail.hpp).
// Pure, no webgpu.h (test/wg_split_test.cpp).
#pragma once

#include <cstddef>
#include <cstdint>
#include <string>

namespace omw::wg::split
{
    // `url`: ?wgsplit= as given, -1 when it is not there.
    inline bool wanted(const std::string& vendor, const std::string& architecture, int url)
    {
        if (url >= 0)
            return url != 0;
        return vendor == "intel" && (architecture == "gen-12lp" || architecture == "xe-lpg");
    }

    constexpr std::size_t kMaxPieces = 8;
    constexpr std::uint64_t kDraws = 300, kPasses = 6; // a piece with this much is closed before the next pass

    class Cutter
    {
    public:
        void begin(bool on)
        {
            mOn = on;
            mPieces = 1;
            mDraws = mPasses = 0;
        }
        // Asked before a pass begins, with the frame's counts so far. True: what is recorded becomes a piece of its own.
        bool cut(std::uint64_t draws, std::uint64_t passes)
        {
            if (!mOn || mPieces >= kMaxPieces || passes <= mPasses || (draws - mDraws < kDraws && passes - mPasses < kPasses))
                return false;
            mDraws = draws;
            mPasses = passes;
            ++mPieces;
            return true;
        }

    private:
        bool mOn = false;
        std::size_t mPieces = 1;
        std::uint64_t mDraws = 0, mPasses = 0;
    };
}
