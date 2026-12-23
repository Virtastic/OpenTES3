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
    // A look only: nothing is sent, the body does not move (a person's gestures have no root motion, and a
    // creature's copy ignores it: puppetgait.hpp), and two players may see one person make different gestures.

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
