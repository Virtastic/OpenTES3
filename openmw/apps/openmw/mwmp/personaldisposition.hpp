// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_PERSONALDISPOSITION_H
#define OPENMW_MWMP_PERSONALDISPOSITION_H

// Finding 564: HOW AN NPC FEELS ABOUT ONE CHARACTER, pure (no engine headers), so the host compiler
// tests it (server/test/personaldisposition564.test.ts).
//
// Vanilla writes an admire, a bribe or a quest result into the NPC's one base disposition, and that
// number decides both the talk and who he attacks (combat.cpp getFightTerm). Here it is kept per
// character: the player's client adds their own modifier for the talk, and the sim peer, which
// decides the attacks, adds the same one from here, toward that character's avatar only.
#include <algorithm>
#include <map>
#include <string>

namespace MWMP
{
    template <class Ref>
    class PersonalDispositions
    {
    public:
        // The character's whole modifier with this NPC, as the server states it; 0 = none.
        void set(const Ref& npc, const std::string& character, int modifier)
        {
            modifier = std::clamp(modifier, -100, 100);
            if (modifier != 0)
            {
                mBy[npc][character] = modifier;
                return;
            }
            const auto it = mBy.find(npc);
            if (it == mBy.end())
                return;
            it->second.erase(character);
            if (it->second.empty())
                mBy.erase(it);
        }

        // Asked first, per NPC and avatar and frame: most NPCs hold nothing.
        bool knows(const Ref& npc) const { return !mBy.empty() && mBy.find(npc) != mBy.end(); }

        int get(const Ref& npc, const std::string& character) const
        {
            const auto it = mBy.find(npc);
            if (it == mBy.end())
                return 0;
            const auto c = it->second.find(character);
            return c == it->second.end() ? 0 : c->second;
        }

        void rename(const std::string& from, const std::string& to)
        {
            for (auto& [npc, by] : mBy)
            {
                const auto c = by.find(from);
                if (c == by.end())
                    continue;
                const int modifier = c->second;
                by.erase(c);
                by[to] = modifier;
            }
        }

        void clear() { mBy.clear(); }

    private:
        std::map<Ref, std::map<std::string, int>> mBy;
    };
}

#endif
