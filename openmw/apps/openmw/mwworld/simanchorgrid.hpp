#ifndef GAME_MWWORLD_SIMANCHORGRID_H
#define GAME_MWWORLD_SIMANCHORGRID_H

#include <algorithm>
#include <cmath>
#include <limits>
#include <tuple>
#include <utility>
#include <vector>

#include <osg/Vec3f>

namespace MWWorld
{
    // MP: SIM-ANCHOR LOOKUP BY CELL (OT3-288).
    //
    // Every range gate (MWMechanics::nearestSimDistanceSqr) asks "how far is this actor from the
    // nearest anchor", per actor, several times per frame. A loop over every anchor made that
    // actors x anchors work, and a peer serving 100 spread-out players pays it for every actor in
    // every loaded cell.
    //
    // This buckets the anchors by a fixed square of sCellSize units (an exterior cell in
    // Morrowind; the bucketing is pure geometry, so the worldspace does not matter). Any anchor
    // within sCellSize of a point, on both horizontal axes, lies in the 3x3 buckets around that
    // point's bucket, so nearestNearbySqr is EXACT whenever the true nearest squared distance is
    // <= sCellSize^2, and otherwise returns something larger than sCellSize^2 (possibly
    // +max). Dividing by a power of two is exact in floating point, so the bucket of a position
    // has no rounding edge. Callers that compare against a range <= sCellSize get the same answer
    // as the full loop; a larger range must use nearestAllSqr.
    //
    // Distances are horizontal-plane only, like the loop it replaces. Pure (osg only), so it is
    // unit-tested on its own (apps/openmw_tests/mwworld/testsimanchorgrid.cpp).
    class SimAnchorGrid
    {
    public:
        static constexpr float sCellSize = 8192.f;

        void assign(const std::vector<osg::Vec3f>& anchors)
        {
            mPositions = anchors;
            mEntries.clear();
            mEntries.reserve(anchors.size());
            for (const osg::Vec3f& a : anchors)
                mEntries.push_back(Entry{ bucketOf(a.x()), bucketOf(a.y()), a.x(), a.y() });
            std::sort(mEntries.begin(), mEntries.end(), [](const Entry& l, const Entry& r) {
                return std::tie(l.mX, l.mY) < std::tie(r.mX, r.mY);
            });
        }

        bool empty() const { return mPositions.empty(); }

        const std::vector<osg::Vec3f>& positions() const { return mPositions; }

        /// Min horizontal squared distance to the anchors in the 3x3 buckets around `pos`. Exact
        /// when the true minimum is <= sCellSize^2 (see above); max float when none are near.
        float nearestNearbySqr(const osg::Vec3f& pos) const
        {
            float best = std::numeric_limits<float>::max();
            if (mEntries.empty())
                return best;
            const int bx = bucketOf(pos.x());
            const int by = bucketOf(pos.y());
            for (int dx = -1; dx <= 1; ++dx)
            {
                // The entries are sorted by (x, y): one column of three buckets is contiguous.
                const int x = bx + dx;
                auto it = std::lower_bound(mEntries.begin(), mEntries.end(), std::make_pair(x, by - 1),
                    [](const Entry& e, const std::pair<int, int>& key) {
                        return std::tie(e.mX, e.mY) < std::tie(key.first, key.second);
                    });
                for (; it != mEntries.end() && it->mX == x && it->mY <= by + 1; ++it)
                {
                    const float ddx = it->mPx - pos.x();
                    const float ddy = it->mPy - pos.y();
                    best = std::min(best, ddx * ddx + ddy * ddy);
                }
            }
            return best;
        }

        /// The full loop: min horizontal squared distance to every anchor, max float when empty.
        float nearestAllSqr(const osg::Vec3f& pos) const
        {
            float best = std::numeric_limits<float>::max();
            for (const osg::Vec3f& a : mPositions)
            {
                const float dx = a.x() - pos.x();
                const float dy = a.y() - pos.y();
                best = std::min(best, dx * dx + dy * dy);
            }
            return best;
        }

        /// The bucket a coordinate falls in. Clamped so a garbage coordinate (NaN, 1e30) from the
        /// network cannot overflow the int; such an anchor simply lands in an edge bucket.
        static int bucketOf(float v)
        {
            const double b = std::floor(static_cast<double>(v) / static_cast<double>(sCellSize));
            if (!(b > -1e6))
                return -1000000;
            if (b > 1e6)
                return 1000000;
            return static_cast<int>(b);
        }

    private:
        struct Entry
        {
            int mX;
            int mY;
            float mPx;
            float mPy;
        };

        std::vector<osg::Vec3f> mPositions;
        std::vector<Entry> mEntries;
    };
}

#endif
