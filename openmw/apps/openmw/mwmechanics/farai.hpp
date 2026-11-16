#ifndef OPENMW_MWMECHANICS_FARAI_H
#define OPENMW_MWMECHANICS_FARAI_H

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <string_view>

namespace MWMechanics
{
    // OT3-698: FAR-ACTOR AI DECIMATION, SIM PEER ONLY, OFF BY DEFAULT.
    //
    // The sim peer runs every actor of every held cell on one main thread, and the capacity run
    // (docs/CAPACITY-2026-11-16.md) puts the wall at ~0.008 core per held cell. Most of those
    // actors are wilderness creatures and townsfolk wandering thousands of units from the nearest
    // player. This lets an actor that is far from every player body run its AI (package
    // selection, pathfinding, the aggression check) only every `every`-th frame, with the time of
    // the skipped frames banked and handed to the next AI run, so its timers and path tolerances
    // (which already scale with dt) see the same total time. Movement and physics keep running
    // every frame: on a skipped frame the actor replays the forward/side movement its AI asked for
    // last time, so its position does not stall or jump.
    //
    // Which actors are "far" and which always stay full rate is decided in Actors::update
    // (actors.cpp, isFarAiCandidate / isFarFromPlayers). This header is the pure part: the
    // settings parse and the per-actor clock, unit-tested in apps/openmw_tests/mwmechanics/
    // testfarai.cpp.

    struct FarAiSettings
    {
        bool mEnabled = false;
        float mDistance = 3500.f; // world units, horizontal, from the nearest player body
        int mEvery = 2; // AI runs once per this many frames for a far actor (2..4)

        static constexpr float sMinDistance = 1024.f;
        static constexpr float sMaxDistance = 65536.f;
        static constexpr int sMinEvery = 2;
        static constexpr int sMaxEvery = 4;
    };

    /// The peer environment (server/src/core/simpeer.ts sets all three, always):
    ///   OPENMW_MP_FAR_AI           "1" = on, anything else (or absent) = off
    ///   OPENMW_MP_FAR_AI_DISTANCE  world units; absent/garbage = 3500; clamped to [1024, 65536]
    ///   OPENMW_MP_FAR_AI_EVERY     2..4; absent/garbage = 2; clamped
    /// `simPeer` false (a browser client, single player) is always off, whatever the env says.
    inline FarAiSettings parseFarAiSettings(bool simPeer, const char* on, const char* distance, const char* every)
    {
        FarAiSettings s;
        s.mEnabled = simPeer && on != nullptr && std::string_view(on) == "1";
        if (distance != nullptr && *distance != '\0')
        {
            char* end = nullptr;
            const float d = std::strtof(distance, &end);
            if (end != distance && std::isfinite(d))
                s.mDistance = std::clamp(d, FarAiSettings::sMinDistance, FarAiSettings::sMaxDistance);
        }
        if (every != nullptr && *every != '\0')
        {
            char* end = nullptr;
            const long n = std::strtol(every, &end, 10);
            if (end != every)
                s.mEvery = static_cast<int>(std::clamp<long>(n, FarAiSettings::sMinEvery, FarAiSettings::sMaxEvery));
        }
        return s;
    }

    /// Per-actor state (lives in MWMechanics::Actor, so it goes when the actor leaves the scene).
    class FarAiClock
    {
    public:
        /// The phase staggers actors over the `every` frames, so a town of far actors does not run
        /// its AI all on the same frame (a spike every Nth frame instead of a saving every frame).
        FarAiClock()
            : mPhase(nextPhase())
        {
        }
        explicit FarAiClock(unsigned phase)
            : mPhase(phase)
        {
        }

        /// One frame. Returns the dt this frame's AI run gets, or a negative value when the AI is
        /// skipped this frame (`duration` is then banked).
        ///  - near (isFar = false), or every <= 1: always runs, with this frame's dt plus whatever was
        ///    banked while it was far (an actor a player walks up to catches up at once).
        ///  - far: runs on its phase frame ((frame + phase) % every == 0), and never skips more
        ///    than every - 1 frames in a row, whatever the frame counter does.
        float step(bool isFar, float duration, unsigned frame, int every)
        {
            if (!isFar || every <= 1)
                return take(duration);
            if (mSkipped + 1 < every && (frame + mPhase) % static_cast<unsigned>(every) != 0)
            {
                mBanked += duration;
                ++mSkipped;
                return -1.f;
            }
            return take(duration);
        }

        /// The movement (Movement::mPosition[0], [1]) the AI set on its last run; a skipped frame
        /// replays it, because CharacterController::update zeroes it after every frame.
        void rememberMovement(float side, float forward)
        {
            mSide = side;
            mForward = forward;
        }
        float side() const { return mSide; }
        float forward() const { return mForward; }

        float banked() const { return mBanked; }
        int skipped() const { return mSkipped; }

    private:
        static unsigned nextPhase()
        {
            static unsigned sNext = 0;
            return sNext++;
        }

        float take(float duration)
        {
            const float dt = mBanked + duration;
            mBanked = 0.f;
            mSkipped = 0;
            return dt;
        }

        unsigned mPhase;
        int mSkipped = 0;
        float mBanked = 0.f;
        float mSide = 0.f;
        float mForward = 0.f;
    };
}

#endif
