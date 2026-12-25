// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_OPENEDDOORS_H
#define OPENMW_MWMP_OPENEDDOORS_H

// Finding 524: WHO HAS OPENED WHICH LOCKED DOOR, pure (no engine headers), so the host compiler tests it
// (server/test/openeddoors524.test.ts).
//
// A lock opened by hand is that character's own (OT3-381), and so is a trap taken off (finding 021), so on the
// sim peer the door stays as the game made it. In the original it was open from then on for whoever walked with
// the player, or after them. Kept with the lock the door had then: locked anew by a script, it is shut to all.
#include <cstddef>
#include <map>
#include <string>
#include <utility>

namespace MWMP
{
    template <class Ref>
    class OpenedDoors
    {
    public:
        static constexpr std::size_t sMax = 4096;

        void note(const Ref& door, const std::string& character, int lockLevel)
        {
            if (mBy.size() >= sMax && mBy.find({ character, door }) == mBy.end())
                mBy.clear(); // the next swing says it again
            mBy[{ character, door }] = lockLevel;
        }

        bool opened(const Ref& door, const std::string& character, int lockLevel) const
        {
            const auto it = mBy.find({ character, door });
            return it != mBy.end() && it->second == lockLevel;
        }

        // The body's character became known (puppets.cpp setAvatarKey).
        void rename(const std::string& from, const std::string& to)
        {
            for (auto it = mBy.begin(); it != mBy.end();)
            {
                if (it->first.first != from)
                {
                    ++it;
                    continue;
                }
                const Ref door = it->first.second;
                const int lockLevel = it->second;
                it = mBy.erase(it);
                mBy[{ to, door }] = lockLevel;
            }
        }

        bool empty() const { return mBy.empty(); }
        std::size_t size() const { return mBy.size(); }
        void clear() { mBy.clear(); }

    private:
        std::map<std::pair<std::string, Ref>, int> mBy; // (character, door) -> the lock level it had
    };
}

#endif
