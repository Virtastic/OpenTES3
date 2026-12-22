#ifndef OPENMW_MWGUI_FADEHOLD_H
#define OPENMW_MWGUI_FADEHOLD_H

#include <algorithm>
#include <utility>

namespace MWGui
{
    /// Finding 829 (web): the black after a door or a journey lifts once the new place is whole. A mesh whose
    /// WebGPU pipeline still compiles is left out of the picture, and there everything can be new.
    class FadeHold
    {
    public:
        static constexpr float sMaxSeconds = 1.f; ///< for one fade; then it goes on, whole picture or not
        static constexpr float sMaxStep = 0.1f; ///< what one frame counts for: a long one is not the whole wait

        /// A new fade's first frame always waits: it comes before the new place was drawn once, and its dt holds
        /// the end of the loading, often the whole fade.
        /// @param lifting the screen is getting brighter @param waiting the last frame left something out
        bool holds(bool lifting, bool waiting, float dt)
        {
            if (!lifting)
                return false;
            const bool first = std::exchange(mFirst, false);
            if (first)
                return true;
            if (!waiting || mHeld >= sMaxSeconds)
                return false;
            mHeld += std::min(dt, sMaxStep);
            return true;
        }

        void reset()
        {
            mHeld = 0.f;
            mFirst = true;
        }

    private:
        float mHeld = 0.f;
        bool mFirst = true;
    };
}

#endif
