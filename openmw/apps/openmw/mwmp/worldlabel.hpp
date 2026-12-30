// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_WORLDLABEL_H
#define OPENMW_MWMP_WORLDLABEL_H

#include <components/esm3/refnum.hpp>

namespace MWMP
{
    /** OT3-3644: whom or what the game's own label over the picture names now (under the crosshair, or under the mouse beside an
     *  open window); unset = there is no label. MWGui::ToolTips writes it, mp.labelled reads it, so that the name plate of the
     *  same person can go. Written before the Lua thread of a frame starts and never beside it. */
    inline ESM::RefNum& worldLabel()
    {
        static ESM::RefNum label;
        return label;
    }
}

#endif
