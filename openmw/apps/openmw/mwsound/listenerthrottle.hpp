// OT3-1166: emscripten's alListenerfv runs AL.updateListenerSpace, which walks every source of
// the context (AL.updateSourceSpace), once per call -- three calls a frame (position, velocity,
// orientation) cost ~0.7 ms of the page's main thread. The listener rarely changes by a hearable
// amount between frames (standing still, a menu, a dialogue), so a call is made only when a
// value moved past a small epsilon from the LAST VALUE SENT (not the last seen one, so slow drift
// still gets through). No OSG/OpenAL dependency: the host test compiles it alone.
#ifndef OPENMW_MWSOUND_LISTENERTHROTTLE_H
#define OPENMW_MWSOUND_LISTENERTHROTTLE_H

#include <cmath>

namespace MWSound
{
    // Position and velocity are in game units (about 70 per metre): 0.05 is under a millimetre.
    constexpr float ListenerPosEpsilon = 0.05f;
    constexpr float ListenerVelEpsilon = 0.05f;
    // Orientation is two unit vectors: 1e-4 is about 0.006 degrees.
    constexpr float ListenerDirEpsilon = 1e-4f;

    template <int N>
    struct ListenerParam
    {
        float mLast[N] = {};
        bool mValid = false;

        // True when `cur` must be sent; then it also becomes the last value sent.
        bool changed(const float* cur, float eps)
        {
            bool moved = !mValid;
            for (int i = 0; i < N && !moved; ++i)
                // !(<=) so a NaN counts as moved and is sent (the caller sanitises it first).
                moved = !(std::fabs(cur[i] - mLast[i]) <= eps);
            if (moved)
            {
                for (int i = 0; i < N; ++i)
                    mLast[i] = cur[i];
                mValid = true;
            }
            return moved;
        }
        void invalidate() { mValid = false; }
    };
}

#endif
