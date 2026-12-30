// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef GAME_MWWORLD_ARRIVALBEHINDMENU_H
#define GAME_MWWORLD_ARRIVALBEHINDMENU_H

#include <set>

namespace MWWorld
{
    // MP (OT3-1063 finding 2664): WHOEVER ARRIVES WITH A WINDOW OPEN.
    //
    // MWScript's CellChanged is 1 for one frame. 33 retail scripts ask MenuMode first and return while it is 1. In the
    // original nobody arrives with a menu open. Here a Follow and an accepted invitation are chosen in a panel that counts
    // as a menu and stays open, and those scripts never learned that the player had come.
    //
    // So a script that was told of the menu in the arrival's frame, and had not asked about the arrival by then, gets its
    // answer in the first frame without a menu: for that one frame, as it would have had it.
    template <class Script>
    class ArrivalBehindMenu
    {
    public:
        /// `script` asks MenuMode and hears `open`; `arrived`: what CellChanged would tell it in this frame.
        void askedMenu(const Script& script, bool open, bool arrived)
        {
            if (!open)
                mFree = true;
            else if (arrived && !mTold.contains(script))
                mMissed.insert(script);
        }

        /// `script` asks CellChanged. \return the answer.
        bool askedArrival(const Script& script, bool menuOpen, bool arrived)
        {
            if (!menuOpen)
                mFree = true;
            if (!arrived)
                return !menuOpen && mMissed.contains(script);
            mMissed.erase(script);
            mTold.insert(script);
            return true;
        }

        /// Every script has had its turn in this frame.
        void scriptsRan()
        {
            mTold.clear();
            if (mFree)
                mMissed.clear();
            mFree = false;
        }

    private:
        std::set<Script> mTold; ///< of the arrival, in this frame
        std::set<Script> mMissed;
        bool mFree = false; ///< somebody asked in this frame while no menu was open
    };
}

#endif
