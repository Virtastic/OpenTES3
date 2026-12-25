#ifndef OPENMW_MWMP_FARPLAYERS_HPP
#define OPENMW_MWMP_FARPLAYERS_HPP

#include <algorithm>
#include <cstddef>
#include <vector>

// Finding 1512: WHICH OTHER PLAYERS ARE DRAWN PAST THE ACTORS PROCESSING RANGE.
//
// Nobody was, so a friend vanished 51 m away on the low setting while the land around them was drawn. Everybody would
// be too many: 100 people can stand in the loaded cells. So, once a frame, a few places are given out: to the members
// of the own party first, then to the nearest. Inside the range everybody is drawn, as before.
namespace MWMP
{
    // The part of the range from which a body asks for a place. It is below the start of the fade (0.9), so somebody who
    // has a place is never faded at the range's edge.
    constexpr float sFarPlayersFrom = 0.8f;
    // Who has a place counts as this much nearer: two people at the same distance do not take it from each other in turns.
    constexpr float sFarPlayersKeep = 0.9f;

    template <class Key>
    class FarPlayers
    {
    public:
        void begin() { mAsking.clear(); }

        // `range`: the actors processing range; `land`: how far the land is drawn.
        void ask(const Key& key, float distSqr, bool party, float range, float land)
        {
            const float from = range * sFarPlayersFrom;
            // Written so that a distance that is not a number gets no place.
            if (!(distSqr > from * from && distSqr <= land * land))
                return;
            mAsking.push_back({ key, shows(key) ? distSqr * sFarPlayersKeep * sFarPlayersKeep : distSqr, party });
        }

        void choose(int places)
        {
            const std::size_t count = std::min(mAsking.size(), static_cast<std::size_t>(std::max(places, 0)));
            if (count < mAsking.size())
                std::nth_element(mAsking.begin(), mAsking.begin() + static_cast<std::ptrdiff_t>(count), mAsking.end(),
                    [](const Asking& a, const Asking& b) {
                        if (a.mParty != b.mParty)
                            return a.mParty;
                        if (a.mDistSqr != b.mDistSqr)
                            return a.mDistSqr < b.mDistSqr;
                        return a.mKey < b.mKey;
                    });
            mShown.clear();
            for (std::size_t i = 0; i < count; ++i)
                mShown.push_back(mAsking[i].mKey);
            std::sort(mShown.begin(), mShown.end());
        }

        bool shows(const Key& key) const { return std::binary_search(mShown.begin(), mShown.end(), key); }

    private:
        struct Asking
        {
            Key mKey;
            float mDistSqr;
            bool mParty;
        };

        std::vector<Asking> mAsking;
        std::vector<Key> mShown; // sorted
    };
}

#endif
