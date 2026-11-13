#include "apps/openmw/mwworld/simanchorgrid.hpp"

#include <gtest/gtest.h>

#include <algorithm>
#include <initializer_list>
#include <limits>
#include <random>
#include <vector>

namespace
{
    using MWWorld::SimAnchorGrid;

    constexpr float cell = SimAnchorGrid::sCellSize;
    constexpr float range = 7168.f; // `actors processing range`, the value every caller compares to

    // What MWMechanics::nearestSimDistanceSqr does with each: the caller only ever asks "is it
    // within `r`", and uses the distance itself only when it is.
    void expectSameAnswer(const SimAnchorGrid& grid, const osg::Vec3f& pos, float r)
    {
        const float all = grid.nearestAllSqr(pos);
        const float near = grid.nearestNearbySqr(pos);
        EXPECT_EQ(all <= r * r, near <= r * r) << pos.x() << "," << pos.y();
        if (all <= cell * cell)
            EXPECT_EQ(all, near) << pos.x() << "," << pos.y();
        else
            EXPECT_GT(near, cell * cell) << pos.x() << "," << pos.y();
    }

    TEST(MWWorldSimAnchorGridTest, emptyGridIsFarFromEverything)
    {
        SimAnchorGrid grid;
        EXPECT_TRUE(grid.empty());
        EXPECT_EQ(grid.nearestNearbySqr(osg::Vec3f(0, 0, 0)), std::numeric_limits<float>::max());
        EXPECT_EQ(grid.nearestAllSqr(osg::Vec3f(0, 0, 0)), std::numeric_limits<float>::max());
    }

    TEST(MWWorldSimAnchorGridTest, horizontalOnlyAndKeepsPositions)
    {
        SimAnchorGrid grid;
        grid.assign({ osg::Vec3f(100, 0, 5000) });
        EXPECT_EQ(grid.positions().size(), 1u);
        EXPECT_FLOAT_EQ(grid.nearestNearbySqr(osg::Vec3f(0, 0, -3000)), 100.f * 100.f);
    }

    TEST(MWWorldSimAnchorGridTest, findsAnchorsAcrossCellBordersAndNegativeCells)
    {
        SimAnchorGrid grid;
        // Just across the border of cell (0,0) into (-1,-1): 2 u away diagonally.
        grid.assign({ osg::Vec3f(-1, -1, 0) });
        EXPECT_FLOAT_EQ(grid.nearestNearbySqr(osg::Vec3f(0, 0, 0)), 2.f);
        // The far corner of the 3x3: an anchor at the top-right of (1,1) from the bottom-left of
        // (0,0) is out of range and may read far, but never closer than it is.
        grid.assign({ osg::Vec3f(2 * cell - 1, 2 * cell - 1, 0) });
        expectSameAnswer(grid, osg::Vec3f(0, 0, 0), range);
        // Two cells away on one axis but within range: impossible (range < cell), so nothing
        // within range is ever missed. Exactly one cell away is still seen.
        grid.assign({ osg::Vec3f(cell, 0, 0) });
        EXPECT_FLOAT_EQ(grid.nearestNearbySqr(osg::Vec3f(0, 0, 0)), cell * cell);
    }

    TEST(MWWorldSimAnchorGridTest, garbageCoordinatesDoNotBreakTheLookup)
    {
        SimAnchorGrid grid;
        grid.assign({ osg::Vec3f(1e30f, -1e30f, 0), osg::Vec3f(std::numeric_limits<float>::quiet_NaN(), 0, 0),
            osg::Vec3f(10, 10, 0) });
        EXPECT_FLOAT_EQ(grid.nearestNearbySqr(osg::Vec3f(0, 0, 0)), 200.f);
    }

    // The property the engine relies on: on random anchors and actors -- spread over many cells,
    // clustered in a town, around region borders, and at interior-style coordinates near the
    // origin -- the grid gives the brute-force loop's answer for every range check.
    TEST(MWWorldSimAnchorGridTest, matchesBruteForceOnRandomLayouts)
    {
        std::mt19937 rng(288);
        for (int layout = 0; layout < 200; ++layout)
        {
            const int kind = layout % 4;
            float spread = 0;
            float cx = 0, cy = 0;
            switch (kind)
            {
                case 0: // spread over the whole map
                    spread = 40 * cell;
                    break;
                case 1: // one town
                    spread = 2 * cell;
                    cx = -3 * cell;
                    cy = 5 * cell;
                    break;
                case 2: // around a region border on a cell edge
                    spread = cell;
                    cx = 7 * cell;
                    cy = -2 * cell;
                    break;
                default: // interior coordinates: everything near the origin
                    spread = 3000;
                    break;
            }
            std::uniform_real_distribution<float> coord(-spread, spread);
            std::uniform_int_distribution<int> count(0, 120);
            std::vector<osg::Vec3f> anchors;
            const int n = count(rng);
            for (int i = 0; i < n; ++i)
                anchors.emplace_back(cx + coord(rng), cy + coord(rng), coord(rng));
            SimAnchorGrid grid;
            grid.assign(anchors);
            for (int q = 0; q < 200; ++q)
            {
                const osg::Vec3f actor(cx + coord(rng), cy + coord(rng), coord(rng));
                expectSameAnswer(grid, actor, range);
                expectSameAnswer(grid, actor, cell);
                expectSameAnswer(grid, actor, 1000.f);
            }
            // Points exactly on cell edges and corners.
            for (int i = -2; i <= 2; ++i)
                for (int j = -2; j <= 2; ++j)
                    expectSameAnswer(grid, osg::Vec3f(cx + i * cell, cy + j * cell, 0), range);
        }
    }

    // OT3-500: the same vectors as server/test/regions.test.ts "ringCells" -- the server's held
    // ring and the peer's loaded ring must agree.
    std::vector<osg::Vec2i> cells(std::initializer_list<std::pair<int, int>> l)
    {
        std::vector<osg::Vec2i> out;
        for (const auto& [x, y] : l)
            out.emplace_back(x, y);
        std::sort(out.begin(), out.end());
        return out;
    }

    TEST(MWWorldSimAnchorGridTest, ringCellsMarginOffIsTheFull3x3)
    {
        const auto ring = SimAnchorGrid::ringCells({ osg::Vec3f(1000, 1000, 0) }, 0.f);
        EXPECT_EQ(ring,
            cells({ { -1, -1 }, { -1, 0 }, { -1, 1 }, { 0, -1 }, { 0, 0 }, { 0, 1 }, { 1, -1 }, { 1, 0 }, { 1, 1 } }));
    }

    TEST(MWWorldSimAnchorGridTest, ringCellsAtTheCentreKeepsAllNine)
    {
        // 4096 u from every edge, ~5793 from every corner: inside the processing range.
        EXPECT_EQ(SimAnchorGrid::ringCells({ osg::Vec3f(4096, 4096, 0) }, range).size(), 9u);
    }

    TEST(MWWorldSimAnchorGridTest, ringCellsNearACornerDropsTheFarFive)
    {
        EXPECT_EQ(SimAnchorGrid::ringCells({ osg::Vec3f(1000, 1000, 0) }, range),
            cells({ { -1, -1 }, { -1, 0 }, { 0, -1 }, { 0, 0 } }));
    }

    TEST(MWWorldSimAnchorGridTest, ringCellsNegativeCoordinates)
    {
        EXPECT_EQ(SimAnchorGrid::ringCells({ osg::Vec3f(-100, -8000, 0) }, range),
            cells({ { -1, -2 }, { -1, -1 }, { 0, -2 }, { 0, -1 } }));
    }

    TEST(MWWorldSimAnchorGridTest, ringCellsUnionIsSortedAndUnique)
    {
        EXPECT_EQ(
            SimAnchorGrid::ringCells({ osg::Vec3f(1000, 1000, 0), osg::Vec3f(4096, 4096, 0) }, range).size(), 9u);
    }
}
