// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWGUI_WEBGUISCALE_H
#define OPENMW_MWGUI_WEBGUISCALE_H

#include <algorithm>

namespace MWGui
{
    /// OT3-2956: the least room, in interface units, the engine's own windows need: Options is 640 x 550, the
    /// race menu 640 x 433, and those with a frame but no title bar cannot be moved. A browser window has less
    /// on a laptop with a zoom of 125 or 150 %.
    constexpr int sWebGuiMinWidth = 640;
    constexpr int sWebGuiMinHeight = 550;

    /// The interface scale for a picture of width x height drawn pixels: what the player asked for, or as much
    /// of it as leaves that room.
    inline float webGuiScale(float wanted, int width, int height)
    {
        // Half a unit more: the view size is cut to whole units, and must not come out one short.
        const float fits = std::min(width / (sWebGuiMinWidth + 0.5f), height / (sWebGuiMinHeight + 0.5f));
        return fits > 0.f ? std::min(wanted, fits) : wanted;
    }
}

#endif
