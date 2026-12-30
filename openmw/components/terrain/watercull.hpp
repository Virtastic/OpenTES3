// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
// OT3-3577: is there water in the picture at all? Header-only and without OSG, so that a host test compiles it
// (server/test/watercull3577.test.ts). The idea of the exact test is that of OpenMW's merge request 5856 (psi29a).
#ifndef OPENMW_COMPONENTS_TERRAIN_WATERCULL_H
#define OPENMW_COMPONENTS_TERRAIN_WATERCULL_H

#include <array>
#include <cstddef>

namespace Terrain::WaterCull
{
    /// In doubt there is water: what lies this far (units) outside the picture still counts. More than the step by which
    /// the box round a coarse piece of land can be too short, less than anybody would notice in draws.
    constexpr double sSlack = 16.0;

    /// Whether any of the level rectangle at the height `z` lies inside all the planes (four numbers each, a unit normal
    /// that points inside and the distance). Exact, where asking plane by plane is not: a wide box that crosses two
    /// planes outside of where they meet counts there as seen, which held for some water nearly always.
    template <class Planes>
    bool rectangleInView(const Planes& planes, double minX, double minY, double maxX, double maxY, double z)
    {
        struct Point
        {
            double x, y;
        };
        // a convex shape gains one corner at most with each plane that cuts it
        constexpr std::size_t maxCorners = 16;
        if (planes.size() + 4 > maxCorners)
            return true;
        std::array<Point, maxCorners> shape{ Point{ minX, minY }, Point{ maxX, minY }, Point{ maxX, maxY },
            Point{ minX, maxY } };
        std::size_t corners = 4;
        for (const auto& plane : planes)
        {
            const auto inside = [&](const Point& p) {
                return static_cast<double>(plane[0]) * p.x + static_cast<double>(plane[1]) * p.y
                    + static_cast<double>(plane[2]) * z + static_cast<double>(plane[3]) + sSlack;
            };
            std::array<Point, maxCorners> left{};
            std::size_t count = 0;
            for (std::size_t i = 0; i < corners; ++i)
            {
                const Point& a = shape[i];
                const Point& b = shape[(i + 1) % corners];
                const double da = inside(a), db = inside(b);
                if (da != da || db != db)
                    return true; // not a number: draw
                if (da >= 0.0 && count < maxCorners)
                    left[count++] = a;
                if ((da >= 0.0) != (db >= 0.0) && count < maxCorners)
                {
                    const double t = da / (da - db);
                    left[count++] = Point{ a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t };
                }
            }
            if (count == 0)
                return false;
            shape = left;
            corners = count;
        }
        return true;
    }

    /// What the cull of the land said about the water, and in which frame. An answer from another frame is none: the
    /// first frame that shows water again must have its pictures, so whoever asks before the land was asked draws.
    class Sight
    {
    public:
        void say(unsigned int frame, bool seen)
        {
            if (!mAsked || mFrame != frame)
                mSeen = false;
            mAsked = true;
            mFrame = frame;
            mSeen = mSeen || seen; // several views in one frame: one that sees water is enough
        }

        bool mayBeSeen(unsigned int frame) const { return !mAsked || mFrame != frame || mSeen; }

    private:
        bool mAsked = false;
        bool mSeen = false;
        unsigned int mFrame = 0;
    };
}

#endif
