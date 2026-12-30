// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_MWMP_PUPPETGESTURE_H
#define OPENMW_MWMP_PUPPETGESTURE_H

namespace MWMP
{
    // OT3-1065 pass 333. The gestures of people and creatures who wander (idle2 to idle9: a stretch, a look round,
    // the dancers of Suran) are started by the wander package (AiWander::playIdle). On a client all of them are
    // copies with their AI off, and the pose that drives a copy names no gesture: a whole town stood in the plain
    // idle for good. A copy picks its own, from the chances its record gives it, as the original does.
    // A look only: nothing is sent, the body does not move (bodyStandsInIdle), and two players may see one person
    // make different gestures.

    // A copy also stands for a moment between two poses of a walk: a gesture begun there would be cut at once.
    // It is also the least time between two rolls of the dice.
    constexpr float sGestureAfterStanding = 0.3f; // seconds

    struct GestureState
    {
        bool mConscious = true; // not dead, not knocked down or out
        bool mParalyzed = false;
        bool mFighting = false; // a fight, here or on the peer, or a weapon or spell in hand
        bool mWanders = true; // its package here, and the one the peer says it is on: no follower, no traveller
        bool mTalking = false; // in a conversation with this player
        bool mGreeting = false; // the greeting has its own idle2
        bool mSneaking = false;
        bool mHidden = false;
        // The plain idle (before) or the gesture (during) has the whole body: it does not move, turn, swim, jump or
        // flinch, and neither a script's PlayGroup nor an animation from Lua (a cast, a blow) is playing.
        bool mOwnsBody = true;
    };

    /// Whether a copy may make a gesture at all. One that already does ends it as soon as this says no.
    inline bool mayGesture(const GestureState& s)
    {
        return s.mConscious && !s.mParalyzed && !s.mFighting && s.mWanders && !s.mTalking && !s.mGreeting
            && !s.mSneaking && !s.mHidden && s.mOwnsBody;
    }

    // OT3-1063 finding 1970. SOME IDLES TRAVEL: the dance of Suran goes 63 units off and ends where it began, a guar's
    // gestures 33, and the original moves the body along. Online two bodies would do so, each at its own moment: the
    // simulator's travelled, its stream pulled the copy after it, and every step the copy took ended the gesture it was
    // making (a dance of 14 s was begun anew every 3). So the body stands, on the simulator and on the page, and the
    // page shows a person's travel in the picture (Animation::showRootTravel), where the original has it. A creature's
    // copy leaves it out, as it always did (puppetgait.hpp).
    // An idle that ends somewhere else (a wolf's, 36 units on) moves the body as before.
    constexpr float sIdleComesBack = 1.f; // units between its first and its last place

    struct IdleBody
    {
        bool mOnline = false; // moved by the simulator: its own NPC there, a copy here; no player, no avatar
        bool mIdles = false; // an idle has the legs
        bool mMoves = false; // walks, turns, jumps or falls
        bool mReacts = false; // to a blow, or dies
        float mTravel = 0.f; // from the idle's first to its last place
    };

    inline bool bodyStandsInIdle(const IdleBody& b)
    {
        return b.mOnline && b.mIdles && !b.mMoves && !b.mReacts && b.mTravel < sIdleComesBack;
    }

    /// Where the picture has the root on one axis. The engine takes the axes that move the body out of the picture; while
    /// the way shows it is counted from the idle's first place, which is not 0 (a person's 2 units, a bear's 63).
    inline float rootInPicture(float root, float first, bool movesBody, bool shows)
    {
        if (!movesBody)
            return root;
        return shows ? root - first : 0.f;
    }
    /// ...and what that took off on this axis: a place in the picture and this are a place among the keyframes (OT3-2571).
    inline float rootTakenOff(float first, bool movesBody, bool shows)
    {
        return movesBody && shows ? first : 0.f;
    }

    /// Counts how long a copy has been free to make one; true when it rolls the dice now.
    inline bool gestureDue(float& stood, bool may, float duration)
    {
        stood = may ? stood + duration : 0.f;
        if (stood < sGestureAfterStanding)
            return false;
        stood = 0.f;
        return true;
    }
}

#endif
