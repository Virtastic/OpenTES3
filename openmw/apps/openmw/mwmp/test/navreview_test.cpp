// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host driver of tilelookup.hpp and SimTileShare::reach (findings 1324, 1325), run by server/test/navreview.test.ts.
#include "simtileshare.hpp"
#include "tilelookup.hpp"

#include <cstdio>
#include <random>
#include <set>

static int checks = 0, failed = 0;
static void check(bool ok, const char* what)
{
    ++checks;
    if (!ok)
    {
        ++failed;
        std::printf("FAIL %s\n", what);
    }
}

struct Tile
{
    int mX, mY;
    Tile(int x, int y) : mX(x), mY(y) {}
    int x() const { return mX; }
    int y() const { return mY; }
    bool operator<(const Tile& r) const { return mX != r.mX ? mX < r.mX : mY < r.mY; }
};

// Counts how often the set compares: the cost, without a clock.
static long compared = 0;
struct Less
{
    bool operator()(const std::tuple<int, Tile>& l, const std::tuple<int, Tile>& r) const
    {
        ++compared;
        return l < r;
    }
};
using Tiles = std::set<std::tuple<int, Tile>, Less>;

static bool every(const Tiles& tiles, int agent, Tile min, Tile max)
{
    for (const auto& [a, t] : tiles)
        if (a == agent && t.mX >= min.mX && t.mX <= max.mX && t.mY >= min.mY && t.mY <= max.mY)
            return true;
    return false;
}

int main()
{
    std::mt19937 random(7);
    const auto roll = [&](int n) { return static_cast<int>(random() % static_cast<unsigned>(n)); };
    int wrong = 0, yes = 0;
    for (int round = 0; round < 4000; ++round)
    {
        Tiles tiles;
        for (int i = roll(40); i > 0; --i)
            tiles.emplace(roll(3), Tile(roll(12) - 6, roll(12) - 6));
        const Tile min(roll(12) - 6, roll(12) - 6), max(min.mX + roll(6), min.mY + roll(6));
        const bool want = every(tiles, 1, min, max);
        yes += want;
        wrong += want != DetourNavigator::hasTileInRange(tiles, 1, min, max);
    }
    check(wrong == 0 && yes > 500 && yes < 3500, "the same answer as looking at every tile");

    const int top = std::numeric_limits<int>::max(), low = std::numeric_limits<int>::min();
    const Tiles far{ { 1, Tile(top, 5) }, { 1, Tile(low, 5) } };
    check(!DetourNavigator::hasTileInRange(far, 1, Tile(low, 6), Tile(top, 9)), "a goal at no place at all ends");
    check(DetourNavigator::hasTileInRange(far, 1, Tile(low, 5), Tile(top, 9)), "and is found where there is one");

    Tiles queued; // fifteen body sizes in a new place
    for (int agent = 0; agent < 15; ++agent)
        for (int i = 0; i < 2048; ++i)
            queued.emplace(agent, Tile(i % 64, i / 64));
    compared = 0;
    check(!DetourNavigator::hasTileInRange(queued, 14, Tile(70, 0), Tile(80, 9)) && compared < 100,
        "a look at 30720 queued tiles reads a few of them");

    // Finding 1325. The player is up to sKeepTiles from the middle of the circle, the escort 450 units ahead of them.
    const double tile = 870.4;
    std::uniform_real_distribution<double> unit(0, 1);
    for (const int places : { 1, 3, 5, 8, 12, 20 })
    {
        std::vector<DetourNavigator::SimTile> centres;
        for (int i = 0; i < places; ++i)
            centres.push_back({ i % 16 * 100, i / 16 * 100 });
        const DetourNavigator::SimTileShare share(centres, 2048);
        const double plan = std::min<double>(share.reach(), 8192 / tile);
        int out = 0;
        for (int i = 0; i < 20000; ++i)
        {
            const double angle = unit(random) * 6.283185307179586;
            const double ahead = unit(random) * DetourNavigator::SimTileShare::sKeepTiles + unit(random) * 450 / tile + plan;
            const int x = static_cast<int>(std::floor(unit(random) + std::cos(angle) * ahead));
            const int y = static_cast<int>(std::floor(unit(random) + std::sin(angle) * ahead));
            out += !share.contains(x, y);
        }
        std::printf("%d places: plans %.0f units ahead, %d of 20000 end outside the tiles\n", places, plan * tile, out);
        check(out < 200, "a far goal is planned to where there are tiles");
    }
    std::printf("%d checks, %d failed\n", checks, failed);
    return failed != 0;
}
