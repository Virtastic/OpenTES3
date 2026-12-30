// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_MWRENDER_GRIDEASE_H
#define OPENMW_MWRENDER_GRIDEASE_H

// OT3-1408: a banner or a silt strider past the active grid is part of a paged chunk, and a chunk stands still in the
// pose its file stores. In the grid it is a live object in the middle of its movement: a banner's loop runs on the
// game's clock, a strider's idle starts at its first key. So it jumped in the one frame its cell came in, and again
// when it went out. These rules say how much of its movement the live one shows: none in the frame of the swap, all of it
// two seconds later; and none again by the time the player has gone far enough for the cell to go out. No OSG, no
// settings, so the host test (server/test/swapease1408.test.ts) compiles and runs them as they are.

#include <algorithm>
#include <cmath>
#include <string_view>

namespace MWRender::GridEase
{
    constexpr float sCell = 8192.f;
    /// How far past the border of the middle cell the player goes before the grid follows (Scene, mCellLoadingThreshold).
    constexpr float sThreshold = 1024.f;
    /// Cells from the middle one to the edge of the grid (Constants::CellGridRadius).
    constexpr int sRadius = 1;
    constexpr float sSeconds = 2.f;

    /// Cloth and silt striders. No mills, wheels or cranks: half of a full turn is another turn, not a smaller one. A path as
    /// the VFS has it; the live copy may be the file with an x in front, which has its movement in a file beside it.
    inline bool isCloth(std::string_view path)
    {
        const std::string_view name = path.substr(path.rfind('/') + 1);
        return name.find("banner") != name.npos || name.find("_ban_") != name.npos || name.find("_flag_") != name.npos
            || name == "siltstrider.nif" || name == "xsiltstrider.nif";
    }

    /// 0 at 0, 1 at 1, and no kink at either end.
    inline float smooth(float x)
    {
        x = std::clamp(x, 0.f, 1.f);
        return x * x * (3.f - 2.f * x);
    }

    /// Whether something at dx, dy from the player can just have come in with its cell. Nearer than this it was put there
    /// or the player was (a door, a journey), nobody saw a paged copy of it, and it moves from the first frame.
    inline bool cameWithItsCell(float dx, float dy)
    {
        return std::max(std::abs(dx), std::abs(dy)) > sCell / 2 + sThreshold;
    }

    inline float coming(double seconds)
    {
        return smooth(static_cast<float>(seconds / sSeconds));
    }

    /// Along one axis. cells: from the middle cell of the grid to the object's. way: from the middle of the middle cell to
    /// the player. The row behind goes out when the player is the threshold past the border on the other side.
    inline float staying(int cells, float way)
    {
        if (cells == 0)
            return 1.f;
        if (std::abs(cells) > sRadius)
            return 0.f;
        return smooth((sCell / 2 + sThreshold - (cells < 0 ? way : -way)) / sThreshold);
    }
}

#endif
