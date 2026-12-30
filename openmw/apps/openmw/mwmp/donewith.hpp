// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_DONEWITH_H
#define OPENMW_MWMP_DONEWITH_H

// Who is done with whom (sim peer), OT3-1063 finding 2430: an enemy that was fighting a player when that player died begins no fight
// with them on its own account any more. There is no time limit. It ends for the two of them when the player attacks it, when a fight
// between them is ordered, when they have been apart (another room, or outdoors out of range), and when the enemy is dead.
//
// The enemy is the ORIGINAL's number, so that somebody's private copy of an NPC and the NPC itself are one enemy to them, and the
// player is their CHARACTER, whose body may be a new one at any time (puppets.cpp).
//
// Pure: compiled with the host c++ by server/test/deathendsaggro.test.ts.

#include <cstddef>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace MWMP
{
    /** How an enemy and a player stand to each other now. */
    enum class Meeting
    {
        Unknown, // the player is not in the world: nothing changes
        Near,
        Apart,
        Dead, // the enemy
    };

    template <class Ref, class Hash, class Eq>
    class DoneWith
    {
        struct Row
        {
            float mApart = 0.f; // seconds
            bool mExcused = true; // the first blow at it is no crime: they were in a fight
        };
        std::unordered_map<Ref, std::unordered_map<std::string, Row>, Hash, Eq> mRows;

        const Row* find(const Ref& enemy, const std::string& who) const
        {
            const auto it = mRows.find(enemy);
            if (it == mRows.end())
                return nullptr;
            const auto row = it->second.find(who);
            return row == it->second.end() ? nullptr : &row->second;
        }

    public:
        /** A body in the middle of a teleport, and a copy that takes its original's place, are nowhere for a moment. */
        static constexpr float sApartSec = 3.f;
        static constexpr std::size_t sMostEnemies = 4096;

        bool empty() const { return mRows.empty(); }
        bool any(const Ref& enemy) const { return mRows.find(enemy) != mRows.end(); }
        bool has(const Ref& enemy, const std::string& who) const { return find(enemy, who) != nullptr; }
        bool excuses(const Ref& enemy, const std::string& who) const
        {
            const Row* row = find(enemy, who);
            return row != nullptr && row->mExcused;
        }

        /** The player died in a fight with it. True: it was not done with them already. */
        bool note(const Ref& enemy, const std::string& who)
        {
            if (mRows.size() >= sMostEnemies && !any(enemy))
                mRows.clear(); // bounded: a busy region forgets, never grows without end
            return mRows[enemy].insert_or_assign(who, Row{}).second;
        }
        bool end(const Ref& enemy, const std::string& who)
        {
            const auto it = mRows.find(enemy);
            if (it == mRows.end() || it->second.erase(who) == 0)
                return false;
            if (it->second.empty())
                mRows.erase(it);
            return true;
        }
        /** They paid for their crimes: whoever fought them over one has no fight with them any more that would excuse a blow. */
        void paid(const std::string& who)
        {
            for (auto& [enemy, rows] : mRows)
                if (const auto row = rows.find(who); row != rows.end())
                    row->second.mExcused = false;
        }
        /** The character behind a body became known. */
        void rename(const std::string& from, const std::string& to)
        {
            for (auto& [enemy, rows] : mRows)
                if (auto row = rows.extract(from))
                {
                    row.key() = to;
                    rows.insert(std::move(row));
                }
        }
        /** `meeting(enemy, who)` for every pair, `seconds` after the last time. The pairs that are over by it. */
        template <class Look>
        std::vector<std::pair<Ref, std::string>> tick(float seconds, Look&& meeting)
        {
            std::vector<std::pair<Ref, std::string>> over;
            for (auto& [enemy, rows] : mRows)
                for (auto& [who, row] : rows)
                {
                    const Meeting now = meeting(enemy, who);
                    if (now == Meeting::Near)
                        row.mApart = 0.f;
                    else if (now == Meeting::Apart)
                        row.mApart += seconds;
                    if (now == Meeting::Dead || row.mApart >= sApartSec)
                        over.emplace_back(enemy, who);
                }
            for (const auto& [enemy, who] : over)
                end(enemy, who);
            return over;
        }
    };
}

#endif
