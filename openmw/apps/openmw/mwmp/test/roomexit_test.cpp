// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host driver for mwmp/roomexit.hpp (OT3-1063 finding 813), run by server/test/roomexits.test.ts.
#include "roomexit.hpp"
#include "viewhold.hpp"

#include <algorithm>
#include <cstdio>
#include <vector>

namespace
{
    int checks = 0, failed = 0;
    void check(const char* what, bool ok)
    {
        ++checks;
        if (!ok && ++failed)
            std::printf("FAIL %s\n", what);
    }

    // A room of Raven Rock: its doors to the outside, each shown by the character's ColonyState alone.
    struct Room
    {
        std::vector<bool> shown; // the engine's
        MWMP::ViewHolds<int> holds; // finding 812: what the server holds against the character's scripts
        explicit Room(std::size_t doors)
            : shown(doors, true)
        {
        }
        bool own(int i) const { return holds.own(i) ? *holds.own(i) : shown[i]; }
        void script(int i, bool wants)
        {
            if (own(i) == wants)
                return;
            if (!wants)
            {
                std::vector<MWMP::RoomDoor> doors;
                for (std::size_t d = 0; d < shown.size(); ++d)
                    doors.push_back({ true, own(static_cast<int>(d)) });
                if (MWMP::lastWayOut(doors, static_cast<std::size_t>(i)))
                    return;
            }
            if (holds.toggle(i, wants) == MWMP::ViewHolds<int>::Toggle::Free)
                shown[i] = wants;
        }
        int ways() const { return static_cast<int>(std::count(shown.begin(), shown.end(), true)); }
    };
    // ColonyFactor1/2/3_Final: at 34, 35 and 36.
    bool estate(int door, int state) { return door == 2 ? state >= 36 : state == 34 + door; }
}

int main()
{
    std::vector<int> order{ 0, 1, 2 };
    do
    {
        for (int state = 0; state <= 40; ++state)
        {
            Room r(3);
            for (int frame = 0; frame < 4; ++frame)
                for (const int d : order)
                    r.script(d, estate(d, state));
            check("the Factor's Estate always has a way out", r.ways() == 1);
            if (state >= 34)
                check("and at its own stage it is the door of that stage", r.shown[std::min(state - 34, 2)]);
            // Their colony grows while they stand there.
            for (int later = state; later <= 40; ++later)
            {
                for (int frame = 0; frame < 3; ++frame)
                    for (const int d : order)
                        r.script(d, estate(d, later));
                check("one way out, whatever they do in there", r.ways() == 1);
            }
        }
        // A guest at stage 0 beside a leader at 34, 35 or 36; then the party is over.
        for (int lead = 34; lead <= 36; ++lead)
        {
            Room r(3);
            for (int frame = 0; frame < 6; ++frame)
            {
                for (const int d : order)
                    r.script(d, estate(d, 0));
                for (int d = 0; d < 3; ++d) // the leader's world, held where the guest's own differs
                {
                    const bool own = r.own(d), theirs = estate(d, lead);
                    if (own != theirs)
                        r.holds.hold(d, own);
                    else
                        r.holds.release(d);
                    r.shown[d] = theirs;
                }
                check("beside the leader: the leader's door", r.ways() == 1 && r.shown[lead - 34]);
            }
            for (int d = 0; d < 3; ++d)
                if (const auto own = r.holds.release(d))
                    r.shown[d] = *own;
            check("the party is over: one of their own is left", r.ways() == 1);
        }
    } while (std::next_permutation(order.begin(), order.end()));

    Room bar(1);
    bar.script(0, false);
    check("Raven Rock, Bar: the one door stays", bar.ways() == 1);

    using D = std::vector<MWMP::RoomDoor>;
    check("Mine Entrance: the way deeper is no way out", MWMP::lastWayOut(D{ { true, true }, { false, true } }, 0));
    check("a door to another room may go", !MWMP::lastWayOut(D{ { true, true }, { false, true } }, 1));
    check("one of two may go", !MWMP::lastWayOut(D{ { true, true }, { true, true } }, 0));
    check("not when the other is hidden", MWMP::lastWayOut(D{ { true, true }, { true, false } }, 0));
    check("a hidden one is nothing to keep", !MWMP::lastWayOut(D{ { true, false } }, 0));
    check("no such door", !MWMP::lastWayOut(D{}, 0));
    std::printf("%d checks, %d failed\n", checks, failed);
    return failed ? 1 : 0;
}
