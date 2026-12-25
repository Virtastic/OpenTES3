#ifndef OPENMW_COMPONENTS_MISC_HIDDENDRAW_H
#define OPENMW_COMPONENTS_MISC_HIDDENDRAW_H

namespace Misc
{
    /// Finding 828 (web): the game goes on in a tab nobody looks at (the page paces it, OT3-504), its picture is
    /// drawn once a second: often enough for what is freed only when it is drawn (MyGUI's widget textures).
    /// The frame that finds the page visible again is drawn at once. A build that never asks draws every frame.
    class HiddenDraw
    {
    public:
        static constexpr double sIntervalMs = 1000.0;

        /// Once a frame, before the update traversal: is this frame drawn?
        bool next(bool hidden, double nowMs)
        {
            mDrawn = !hidden || nowMs - mLastMs >= sIntervalMs || nowMs < mLastMs;
            if (mDrawn)
                mLastMs = nowMs;
            return mDrawn;
        }

        /// For the cameras that draw once and count their frames in the update traversal.
        bool drawn() const { return mDrawn; }

    private:
        bool mDrawn = true;
        double mLastMs = 0.0;
    };

    inline HiddenDraw& hiddenDraw()
    {
        static HiddenDraw sState;
        return sState;
    }
}

#endif
