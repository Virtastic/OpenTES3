#ifndef OPENMW_MWMP_QUIETTURN_H
#define OPENMW_MWMP_QUIETTURN_H

#include <chrono>
#include <optional>

namespace MWMP
{
    /** Finding 2501: the morning a werewolf who died is given. They stand in front of a temple in town as it comes, and the game's
     *  own script turns them back there. Seen, that is a known werewolf for good and a bounty (MechanicsManager::setWerewolf): a
     *  state worse than the night it ends, for a change they had no say in. The one change back into a man that the server has
     *  announced (TimeOffset `now`) has no witnesses. Becoming the wolf always has them, and so has every other change back. */
    class QuietTurn
    {
    public:
        using Clock = std::chrono::steady_clock;
        /** The script fades for five seconds first, and the place they come back to may still be loading. */
        static constexpr std::chrono::seconds sLimit{ 120 };

        void announce(Clock::time_point now) { mUntil = now + sLimit; }
        /** The form changes now (`werewolf`: into the wolf): is it the announced one? Asked once; any change ends it. */
        bool take(bool werewolf, Clock::time_point now)
        {
            const bool quiet = mUntil && now < *mUntil && !werewolf;
            mUntil.reset();
            return quiet;
        }

    private:
        std::optional<Clock::time_point> mUntil;
    };
}

#endif
