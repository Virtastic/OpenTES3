// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef MWGUI_OWNEDWINDOWS_H
#define MWGUI_OWNEDWINDOWS_H

#include "mode.hpp"

namespace MWGui
{
    /// Finding 2142: the windows that belong to an NPC or to a container. When somebody else speaks up (ForceGreeting) while one of
    /// them is open, it ends, as at a guard's arrest (finding 563): left under the talk it came back with no owner, and what was
    /// bought, sold or taken in it then was reported to nobody. The single-player game stands still behind such a window, so
    /// there nobody comes. The same list as OWNED_WINDOWS in scripts/mp/shared.lua, but for the talk itself.
    constexpr bool endsWhenAnotherSpeaks(GuiMode mode)
    {
        switch (mode)
        {
            case GM_Container:
            case GM_Barter:
            case GM_Training:
            case GM_Travel:
            case GM_SpellBuying:
            case GM_SpellCreation:
            case GM_Enchanting:
            case GM_MerchantRepair:
            case GM_Companion:
                return true;
            default:
                return false;
        }
    }
}

#endif
