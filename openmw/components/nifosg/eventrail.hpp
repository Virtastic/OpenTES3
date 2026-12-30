// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_COMPONENTS_NIFOSG_EVENTRAIL_H
#define OPENMW_COMPONENTS_NIFOSG_EVENTRAIL_H

#include <optional>

namespace NifOsg
{
    /// OT3-3580: the particles that a moving thing makes in one frame are born along the way it went since it last made some,
    /// not all where it is now: a thrown spell or a carried torch leaves an even trail, however few frames there are. After
    /// an idea of OpenMW !5250. There the first stands on the last one of the frame before; here the steps are all alike.
    /// The rules only, no OSG, so that server/test/eventrail3580.test.ts can run them.
    template <class Vec>
    class EvenTrail
    {
    public:
        /// Further than anything goes between two frames: it was put somewhere else.
        static constexpr double sLongestWay = 300.0;
        /// Longer than a frame, and than a step of the particles nobody sees (ParticleRest::sStep): it was out of the picture.
        static constexpr double sLongestStep = 0.25;

        /// In every step of the emitter, also when nothing is made. Where it stood before a pause is no longer the start of its
        /// way. Turned off, its clock runs on without a step; out of the picture, the clock stands still (OSG goes on in the
        /// cull traversal alone) and the whole absence is the next step.
        void step(double now, double dt)
        {
            if (!(dt <= sLongestStep && now - mClock <= dt + 1e-3))
                mLast.reset();
            mClock = now;
        }

        /// Particles are made now, here. From here back to where the last ones were made; nothing when that is not known.
        Vec move(const Vec& here)
        {
            Vec back{};
            if (mLast && (*mLast - here).length() < sLongestWay)
                back = *mLast - here;
            mLast = here;
            return back;
        }

        /// How much of the way back the i-th of n is born: the first one here (when the system is full the others are left
        /// out), the last one a step from where the ones before were.
        static double share(int i, int n) { return static_cast<double>(i) / n; }

    private:
        std::optional<Vec> mLast;
        double mClock = 0;
    };
}

#endif
