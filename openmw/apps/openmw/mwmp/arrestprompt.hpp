// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_ARRESTPROMPT_H
#define OPENMW_MWMP_ARRESTPROMPT_H

// OT3-1083: A GUARD WHO HAS REACHED A WANTED AVATAR IS STILL MAKING HIS ARREST, pure (no engine
// headers), so the host compiler tests it (server/test/arrestprompt.test.ts).
//
// In single player a guard that reaches the wanted player opens the arrest dialogue in the same
// frame (AiPursue::execute pushes GM_Dialogue): the game stops, and no swing can land on him until
// the player has paid, gone to jail or resisted. While he chases, a blow on him is no new crime
// (canCommitCrimeAgainst: isInPursuit) and he does not fight back (actorAttacked).
//
// On the sim peer the owner of the avatar is on another machine: the arrival is recorded
// (recordArrest), forwarded, and the client opens the dialogue a network round trip later. The
// pursuit package is already done, so the guard is no longer "in pursuit", and a swing the player
// released in that gap (0.4 s after the arrival, live 2026-12-01 04:00:20 and 04:02:05) was a
// FRESH assault: +40 bounty each, and the guard started combat instead of arresting -- Control
// reached 160 and died twice to guards for blows vanilla could not have struck.
//
// The prompt window treats the guard as still pursuing that avatar for kArrestPromptSec after he
// reached it, while it is still wanted: the blow lands as before, but it is no new assault and no
// fight. A paid fine (bounty 0) closes the window at once, so a blow after paying is a crime
// again; resisting puts the guard in combat, where no blow is a new crime anyway. The window is
// short (the round trip plus the forward cadence, with room) so it is no shield for free blows.
#include <cstddef>
#include <iterator>
#include <map>
#include <utility>

namespace MWMP
{
    constexpr double kArrestPromptSec = 3.0;

    template <class Ref>
    class ArrestPrompts
    {
    public:
        // A guard reached the wanted avatar at `now` (seconds, any monotonic clock).
        void reached(const Ref& avatar, const Ref& guard, double now)
        {
            prune(now);
            mAt[{ avatar, guard }] = now;
        }

        // Is a blow by `avatar` on `guard` at `now` inside that guard's arrest prompt?
        bool pending(const Ref& avatar, const Ref& guard, double now, int bounty) const
        {
            if (bounty <= 0)
                return false;
            const auto it = mAt.find({ avatar, guard });
            if (it == mAt.end())
                return false;
            const double age = now - it->second;
            return age >= 0.0 && age < kArrestPromptSec;
        }

        void prune(double now)
        {
            for (auto it = mAt.begin(); it != mAt.end();)
                it = now - it->second >= kArrestPromptSec ? mAt.erase(it) : std::next(it);
        }

        std::size_t size() const { return mAt.size(); }

    private:
        std::map<std::pair<Ref, Ref>, double> mAt;
    };

    // One arrest window a player: several guards reach a wanted player within moments, and the arrivals of
    // kArrestForwardSec after the first are not sent on. Finding 1865: a paid fine ends that wait. Without it the next
    // theft beside the same guard, a few seconds after paying, was an arrival nobody heard of, and for less than
    // iCrimeThreshold a guard does not come a second time.
    constexpr double kArrestForwardSec = 8.0;

    // Finding 3863: from this bounty on a guard of the original has only his death warrant to say, and attacks (the greetings
    // of Morrowind.esm; actors.cpp says the same of them).
    constexpr int kDeathWarrant = 5000;

    // A guard who first sees a wanted player while another guard is fighting them: does he join in without his window?
    // It holds their hands, and online the fight goes on behind it. Below the warrant he has an offer to make (a fine, jail).
    constexpr bool joinsTheFight(int bounty, bool aGuardFightsThem)
    {
        return aGuardFightsThem && bounty >= kDeathWarrant;
    }

    template <class Ref>
    class ArrestForwards
    {
    public:
        // A guard reached `avatar` at `now`: is its player told?
        bool due(const Ref& avatar, double now)
        {
            const auto it = mAt.find(avatar);
            if (it != mAt.end() && now - it->second < kArrestForwardSec)
                return false;
            mAt[avatar] = now;
            return true;
        }

        void paid(const Ref& avatar) { mAt.erase(avatar); }

    private:
        std::map<Ref, double> mAt;
    };
}

#endif
