// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host driver of simtileshare.hpp and navrooms.hpp (findings 1750, 1751), run by server/test/simtileshare.test.ts.
#include "navrooms.hpp"
#include "simtileshare.hpp"

#include <cstdio>
#include <set>

using DetourNavigator::SimTile;
using DetourNavigator::SimTileShare;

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

// Every tile within `reach` tiles of the player is theirs.
static bool covers(const SimTileShare& s, SimTile p, int reach)
{
    for (int x = -reach; x <= reach; ++x)
        for (int y = -reach; y <= reach; ++y)
            if (x * x + y * y <= reach * reach && !s.contains(p.mX + x, p.mY + y))
                return false;
    return true;
}

int main()
{
    const int pool = 2048;
    check(!SimTileShare().active() && !SimTileShare({}, pool).active(), "nobody there: off");
    check(!SimTileShare().contains(0, 0), "off holds nothing");

    const SimTileShare one({ { 5, -7 } }, pool);
    // the original's own rule: ceil(pi * d^2) <= 1024
    int vanilla = 0;
    bool same = true;
    for (int x = -30; x <= 30; ++x)
        for (int y = -30; y <= 30; ++y)
        {
            const bool want = std::ceil(3.14159265358979 * (x * x + y * y)) <= 1024;
            vanilla += want;
            same = same && want == one.contains(5 + x, -7 + y);
        }
    check(same && one.tiles() == vanilla, "one player has the circle of single player, tile for tile");

    // Eight places far apart. A tile is 435 units; a fight reaches 4096 at the most.
    std::vector<SimTile> eight;
    for (int i = 0; i < 8; ++i)
        eight.push_back({ i * 100, (i % 3) * 100 });
    const SimTileShare many(eight, pool);
    check(many.tiles() <= pool, "eight places fit the pool");
    bool all = true;
    for (const SimTile& p : eight)
        all = all && covers(many, p, 8);
    check(all, "eight places: 8 tiles (3480 units) round every player");

    // Thirty players in one town cost little more than one.
    std::vector<SimTile> town;
    for (int i = 0; i < 30; ++i)
        town.push_back({ i % 6 * 2, i / 6 * 2 });
    const SimTileShare crowd(SimTileShare::place({}, town), pool);
    check(crowd.tiles() <= pool && covers(crowd, { 5, 4 }, 18), "a town full of players keeps the whole circle");

    std::vector<SimTile> lots;
    for (int i = 0; i < 256; ++i)
        lots.push_back({ i % 16 * 60, i / 16 * 60 });
    const SimTileShare full(lots, pool);
    check(full.tiles() <= pool && full.tiles() > 0, "256 places: never more than the pool holds");
    all = true;
    for (const SimTile& p : lots)
        all = all && full.contains(p.mX, p.mY);
    check(all, "256 places: everybody has ground under their feet");

    std::set<std::pair<int, int>> seen;
    crowd.forEach([&](int x, int y) { seen.emplace(x, y); });
    bool in = static_cast<int>(seen.size()) == crowd.tiles();
    for (const auto& [x, y] : seen)
        in = in && crowd.contains(x, y);
    check(in, "forEach names each tile once, and only its own");

    // Walking about moves nothing; walking away does.
    const std::vector<SimTile> at = SimTileShare::place({}, { { 0, 0 } });
    check(SimTileShare::place(at, { { 2, 2 } }) == at, "three tiles from the middle: the circle stays");
    check(SimTileShare::place(at, { { 4, 0 } }) == std::vector<SimTile>{ { 4, 0 } }, "beyond: it comes along");
    check(SimTileShare::place({}, { { 9, 0 }, { 0, 0 } }) == SimTileShare::place({}, { { 0, 0 }, { 9, 0 } }),
        "the order of the players changes nothing");
    check(SimTileShare::place(at, {}).empty(), "everybody gone: off again");

    int roomA = 0, roomB = 0;
    check(MWMP::inNavmesh(false, false, &roomA), "single player: every place is in the mesh");
    check(MWMP::inNavmesh(true, true, &roomA), "the peer: the outdoors is");
    check(!MWMP::inNavmesh(true, false, &roomA), "the peer: a room it only holds is not");
    MWMP::navigatedRoom() = &roomA;
    check(MWMP::inNavmesh(true, false, &roomA) && !MWMP::inNavmesh(true, false, &roomB),
        "the peer: the room its own body is in is, and no other");

    std::printf("%d checks, %d failed\n", checks, failed);
    return failed != 0;
}
