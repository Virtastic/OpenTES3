// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 1512: host unit test of who is drawn past the actors processing range (mwmp/farplayers.hpp).
// Built and run by server/test/farcreatures.test.ts:  c++ -std=c++17 -I.. farplayers_test.cpp
#include "farplayers.hpp"

#include <cstdio>
#include <limits>

static int checks = 0, failed = 0;
#define CHECK(c)                                                                                                       \
    do                                                                                                                 \
    {                                                                                                                  \
        ++checks;                                                                                                      \
        if (!(c))                                                                                                      \
        {                                                                                                              \
            ++failed;                                                                                                  \
            std::printf("FAIL line %d: %s\n", __LINE__, #c);                                                           \
        }                                                                                                              \
    } while (0)

using Far = MWMP::FarPlayers<int>;
constexpr float range = 3584.f, land = 8192.f;

static void ask(Far& far, int id, float dist, bool party = false)
{
    far.ask(id, dist * dist, party, range, land);
}

static int shown(const Far& far, int upTo)
{
    int n = 0;
    for (int i = 0; i < upTo; ++i)
        n += far.shows(i);
    return n;
}

int main()
{
    Far far;
    CHECK(!far.shows(1));

    // A crowd of 200 out there: 8 places, the nearest 8.
    far.begin();
    for (int i = 0; i < 200; ++i)
        ask(far, i, 8000.f - 20.f * i);
    far.choose(8);
    CHECK(shown(far, 200) == 8);
    for (int i = 192; i < 200; ++i)
        CHECK(far.shows(i));

    // All of them, and none.
    far.choose(256);
    CHECK(shown(far, 200) == 200);
    far.choose(0);
    CHECK(shown(far, 200) == 0);
    far.choose(-1);
    CHECK(shown(far, 200) == 0);

    // The party comes before nearer strangers.
    far.begin();
    for (int i = 0; i < 20; ++i)
        ask(far, i, 4000.f + i);
    ask(far, 50, 8000.f, true);
    far.choose(8);
    CHECK(far.shows(50));
    CHECK(shown(far, 20) == 7);

    // Past the land that is drawn nobody has a place, the party neither; nor does a broken place.
    far.begin();
    ask(far, 1, 8193.f, true);
    ask(far, 2, 8192.f);
    ask(far, 3, std::numeric_limits<float>::quiet_NaN(), true);
    ask(far, 4, std::numeric_limits<float>::infinity(), true);
    far.choose(8);
    CHECK(!far.shows(1) && far.shows(2) && !far.shows(3) && !far.shows(4));

    // People close by take no place; whoever is about to be faded (0.9 of the range) has one already.
    far.begin();
    ask(far, 1, 100.f);
    ask(far, 2, range * 0.89f);
    far.choose(1);
    CHECK(!far.shows(1) && far.shows(2));

    // One place, two people who sway past each other: it stays where it is until one is clearly nearer.
    int changes = 0, holder = 0;
    for (int frame = 0; frame < 100; ++frame)
    {
        far.begin();
        ask(far, 1, frame % 2 ? 5000.f : 5200.f);
        ask(far, 2, frame % 2 ? 5200.f : 5000.f);
        far.choose(1);
        const int now = far.shows(1) ? 1 : 2;
        changes += holder != 0 && now != holder;
        holder = now;
        CHECK(shown(far, 3) == 1);
    }
    CHECK(changes == 0);
    far.begin();
    ask(far, holder, 5200.f);
    ask(far, 3 - holder, 4500.f);
    far.choose(1);
    CHECK(far.shows(3 - holder) && !far.shows(holder));

    // OT3-3529: five places in a crowd, what low and built-in graphics have. The rest of a full party has them all, whoever
    // stands nearer.
    far.begin();
    for (int i = 0; i < 24; ++i)
        ask(far, i, 4000.f + i);
    for (int i = 50; i < 55; ++i)
        ask(far, i, 8000.f, true);
    far.choose(5);
    CHECK(shown(far, 24) == 0);
    for (int i = 50; i < 55; ++i)
        CHECK(far.shows(i));

    // Without a party: 24 people at about the same distance, each swaying by 4 percent. Nobody comes and goes.
    const auto sway = [&](int frame, int nearer) {
        far.begin();
        for (int i = 0; i < 24; ++i)
            ask(far, i, i == nearer ? 4000.f : (5000.f + 2.f * i) * ((frame + i) % 2 ? 0.96f : 1.04f));
        far.choose(5);
    };
    sway(0, -1);
    bool had[24];
    for (int i = 0; i < 24; ++i)
        had[i] = far.shows(i);
    int came = 0;
    for (int frame = 1; frame < 200; ++frame)
    {
        sway(frame, -1);
        CHECK(shown(far, 24) == 5);
        for (int i = 0; i < 24; ++i)
            came += far.shows(i) != had[i];
    }
    CHECK(came == 0);
    // Somebody clearly nearer gets a place at once, and one of the five loses it.
    int outsider = 0;
    while (had[outsider])
        ++outsider;
    sway(200, outsider);
    CHECK(far.shows(outsider) && shown(far, 24) == 5);
    int left = 0;
    for (int i = 0; i < 24; ++i)
        left += had[i] && !far.shows(i);
    CHECK(left == 1);

    std::printf("%d checks, %d failed\n", checks, failed);
    return failed ? 1 : 0;
}
