// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host driver for mwmp/onewayroom.hpp (OT3-1063 finding 808), run by server/test/onewayroom.test.ts.
#include "onewayroom.hpp"

#include <cstdio>

namespace
{
    int checks = 0, failed = 0;
    void check(const char* what, bool ok)
    {
        ++checks;
        if (!ok && ++failed)
            std::printf("FAIL %s\n", what);
    }

    // The two scripts as retail has them, one frame each, on the flag the engine keeps.
    struct Game
    {
        bool flag = true;
        int disablestate = 0; // BloodmoonMain's own local; a relog brings it back, the flag starts true again
        void frame(const char* cell, bool interior, bool tribunalFirst)
        {
            const std::string_view c(cell);
            const auto tribunal = [&] { flag = c.substr(0, 11) != "Sotha Sil, "; };
            const auto bloodmoon = [&] {
                const int now = interior && c.substr(0, 25) == "Solstheim, Mortrag Glacie" ? 1 : 0;
                if (now != disablestate)
                {
                    flag = now == 0;
                    disablestate = now;
                }
            };
            if (tribunalFirst)
                tribunal();
            bloodmoon();
            if (!tribunalFirst)
                tribunal();
        }
        bool canRecall(const char* cell, bool interior) const
        {
            return flag && !MWMP::teleportStaysOff(cell, interior);
        }
    };
}

int main()
{
    const char* maze = "Solstheim, Mortrag Glacier: Outer Ring";
    for (const bool tribunalFirst : { true, false })
    {
        Game g;
        g.frame("Solstheim, Gloomy Cave", true, tribunalFirst);
        check("a cave on Solstheim: Recall works", g.canRecall("Solstheim, Gloomy Cave", true));
        for (int i = 0; i < 3; ++i)
            g.frame(maze, true, tribunalFirst);
        check("in Hircine's maze it does not", !g.canRecall(maze, true));
        g.flag = true; // a relog in there
        g.frame(maze, true, tribunalFirst);
        check("nor after a relog", !g.canRecall(maze, true));
        g.frame("Solstheim, Mortrag Glacier", false, tribunalFirst);
        check("on the ice outside it does again", g.canRecall("Solstheim, Mortrag Glacier", false));
        g.frame("Sotha Sil, Dome of Udok", true, tribunalFirst);
        check("Sotha Sil stays as the script has it", !g.canRecall("Sotha Sil, Dome of Udok", true));
    }
    check("any case of the name", MWMP::teleportStaysOff("solstheim, mortrag glacier: entry", true));
    check("a shorter name", !MWMP::teleportStaysOff("Solstheim", true));
    check("no name", !MWMP::teleportStaysOff("", true));
    std::printf("%d checks, %d failed\n", checks, failed);
    return failed ? 1 : 0;
}
