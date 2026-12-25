// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
#ifndef OPENMW_MWMP_STREAMSTAMP_H
#define OPENMW_MWMP_STREAMSTAMP_H

#include <cmath>
#include <cstdint>
#include <cstring>

namespace MWMP
{
    /// A number that changes when any of the values added to it changes (finding 610). The sim
    /// peer's actor stream compares it instead of building every actor's bars, gear and AI state in
    /// Lua each frame. Order matters; 52 bits, so a Lua number holds it exactly, and never negative.
    class StreamStamp
    {
        std::uint64_t mState = 0x243f6a8885a308d3ull;

    public:
        void add(std::uint64_t value)
        {
            std::uint64_t z = (mState ^ value) + 0x9e3779b97f4a7c15ull;
            z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ull;
            z = (z ^ (z >> 27)) * 0x94d049bb133111ebull;
            mState = z ^ (z >> 31);
        }

        /// A bar as the stream sends it: actors.lua dynSnapshot, math.floor(current + 0.5).
        void addBar(float current)
        {
            const double rounded = std::floor(static_cast<double>(current) + 0.5);
            std::uint64_t bits = 0;
            std::memcpy(&bits, &rounded, sizeof(bits));
            add(bits);
        }

        double value() const { return static_cast<double>(mState >> 12); }
    };
}

#endif
