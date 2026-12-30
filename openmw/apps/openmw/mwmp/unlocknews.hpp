// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_UNLOCKNEWS_H
#define OPENMW_MWMP_UNLOCKNEWS_H

#include <set>

namespace MWMP
{
    /** Finding 1568: A SCRIPT UNLOCKS A DOOR THAT STANDS OPEN ALREADY. Beside a party's leader the door on the screen is the leader's:
     *  two friends rent a room at the same inn, and the second one's payment unlocks nothing here. It was told to nobody, so with the
     *  leader's day the room was shut for the friend too. It is news once for each door; some scripts say Unlock on every frame. Pure
     *  (no engine headers), so the host compiler tests it (server/test/secondrent1568.test.ts). */
    template <class Ref>
    class UnlockNews
    {
    public:
        /** A script's Unlock on `ref`, `locked` as it stands on this screen: is the server to hear of it? */
        bool unlock(const Ref& ref, bool locked) { return mSaid.insert(ref).second || locked; }
        /** A script's Lock: their day is over, and the next Unlock is news again. */
        void lock(const Ref& ref) { mSaid.erase(ref); }

    private:
        std::set<Ref> mSaid;
    };
}

#endif
