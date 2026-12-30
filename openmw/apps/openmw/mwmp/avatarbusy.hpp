// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_AVATARBUSY_H
#define OPENMW_MWMP_AVATARBUSY_H

// The players' bodies nobody begins a fight with on their own account (sim peer; Actors::update, before engageCombat). A fight
// that is ordered (StartCombat, a crime, the answer to a blow) begins all the same.
//
// OT3-1063 finding 2430: whoever has just come back from death may be left alone until they strike. The first blow or hostile
// spell of that body ends it there and then, and it stays ended until the mark is set anew.
//
// Pure: compiled with the host c++ by server/test/respawngrace2430.test.ts.

#include <unordered_map>

namespace MWMP
{
    template <class Ref, class Hash, class Eq>
    class BusyAvatars
    {
        enum class Mark
        {
            Plain, // a revive's protection, a story movie
            UntilBlow,
            Struck,
        };
        std::unordered_map<Ref, Mark, Hash, Eq> mMarks;

        bool is(const Ref& ref, Mark mark) const
        {
            const auto it = mMarks.find(ref);
            return it != mMarks.end() && it->second == mark;
        }

    public:
        void set(const Ref& ref, bool untilBlow) { mMarks[ref] = untilBlow ? Mark::UntilBlow : Mark::Plain; }
        void erase(const Ref& ref) { mMarks.erase(ref); }
        void blow(const Ref& ref)
        {
            const auto it = mMarks.find(ref);
            if (it != mMarks.end() && it->second == Mark::UntilBlow)
                it->second = Mark::Struck;
        }
        bool busy(const Ref& ref) const { return is(ref, Mark::Plain) || is(ref, Mark::UntilBlow); }
        bool struck(const Ref& ref) const { return is(ref, Mark::Struck); }
    };
}

#endif
