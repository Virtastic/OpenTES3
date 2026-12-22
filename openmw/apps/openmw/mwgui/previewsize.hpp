// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWGUI_PREVIEWSIZE_H
#define OPENMW_MWGUI_PREVIEWSIZE_H

#include <algorithm>

namespace MWGui
{
    struct PreviewSize
    {
        int mWidth;
        int mHeight;
    };

    /// OT3-1519: how many texels of the doll's texture its box shows. The box is boxWidth x boxHeight screen
    /// pixels, the doll is drawn up to `samples` times as large each way and the linear filter brings it down
    /// again, so at 2 every pixel is the mean of four. A box too large for that gets what fits, the same share
    /// of both sides, so that the figure is never stretched.
    inline PreviewSize previewSize(float boxWidth, float boxHeight, int textureWidth, int textureHeight, float samples)
    {
        if (boxWidth < 1.f || boxHeight < 1.f)
            return { 0, 0 };
        const float share = std::min({ samples, textureWidth / boxWidth, textureHeight / boxHeight });
        return { std::min(textureWidth, static_cast<int>(boxWidth * share)),
            std::min(textureHeight, static_cast<int>(boxHeight * share)) };
    }
}

#endif
