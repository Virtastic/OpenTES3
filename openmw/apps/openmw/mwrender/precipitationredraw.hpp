#ifndef OPENMW_MWRENDER_PRECIPITATIONREDRAW_H
#define OPENMW_MWRENDER_PRECIPITATIONREDRAW_H

#include <cmath>

namespace MWRender
{
    /// OT3-1148: when the map of the roofs around the eye (PrecipitationOccluder) is drawn again. It was drawn every
    /// frame, a second walk over everything near the eye, though roofs stand still: the map is made larger than the
    /// rain by sSlack on every side, and is good until the eye has left that slack. Doors, boats and the silt strider
    /// move: hence sMaxAge. Without OSG, so that a host test can compile it.
    class PrecipitationRedraw
    {
    public:
        static constexpr float sSlack = 64.f; ///< units to the side
        static constexpr float sMaxRise = 2048.f; ///< units up or down; the map reaches a cell (8,192) beyond the rain
        static constexpr float sMaxAge = 0.5f; ///< seconds

        /// Something else changed (the size of the rain, the way out of a house): draw at the next chance.
        void forget() { mKnown = false; }

        /// Once a frame. True: draw the map now, around this eye.
        bool needed(float duration, float x, float y, float z)
        {
            mAge += duration;
            if (mKnown && mAge < sMaxAge && std::abs(x - mX) <= sSlack && std::abs(y - mY) <= sSlack
                && std::abs(z - mZ) <= sMaxRise)
                return false;
            mKnown = true;
            mAge = 0.f;
            mX = x;
            mY = y;
            mZ = z;
            return true;
        }

    private:
        bool mKnown = false;
        float mAge = 0.f;
        float mX = 0.f;
        float mY = 0.f;
        float mZ = 0.f;
    };
}

#endif
