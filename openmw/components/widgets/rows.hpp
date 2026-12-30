// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_WIDGETS_ROWS_H
#define OPENMW_COMPONENTS_WIDGETS_ROWS_H

#include <algorithm>
#include <vector>

namespace Gui
{
    /// OT3-3737: one thing of a row of buttons: its width, or the least it takes if it fills what is left.
    struct RowItem
    {
        int mWidth;
        bool mStretch;
        int mSpare = 0; ///< how much narrower it may be: the empty sides of a button
    };

    struct RowPlace
    {
        int mRow;
        int mLeft;
        int mWidth;
    };

    /// Puts the things side by side, and those that do not fit into the room below them, as words in a text.
    inline std::vector<RowPlace> placeInRows(const std::vector<RowItem>& items, int room, int spacing)
    {
        std::vector<RowPlace> places;
        places.reserve(items.size());
        int row = 0;
        int left = 0;
        for (const RowItem& item : items)
        {
            if (left > 0 && left + item.mWidth > room)
            {
                ++row;
                left = 0;
            }
            places.push_back({ row, left, item.mWidth });
            left += item.mWidth + spacing;
        }

        // What is left of a row goes to the first thing in it that fills.
        for (std::size_t i = 0; i < items.size(); ++i)
        {
            if (!items[i].mStretch)
                continue;
            std::size_t last = i;
            while (last + 1 < places.size() && places[last + 1].mRow == places[i].mRow)
                ++last;
            const int more = std::max(0, room - (places[last].mLeft + places[last].mWidth));
            places[i].mWidth += more;
            for (std::size_t k = i + 1; k <= last; ++k)
                places[k].mLeft += more;
        }
        return places;
    }

    /// The same, and where that takes more than two rows, with narrower buttons if it saves one.
    inline std::vector<RowPlace> placeInFewRows(std::vector<RowItem> items, int room, int spacing)
    {
        std::vector<RowPlace> places = placeInRows(items, room, spacing);
        if (places.empty() || places.back().mRow < 2)
            return places;
        for (RowItem& item : items)
            item.mWidth -= item.mSpare;
        std::vector<RowPlace> narrow = placeInRows(items, room, spacing);
        return narrow.back().mRow < places.back().mRow ? narrow : places;
    }
}

#endif
