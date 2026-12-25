// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host driver of clientnavmesh.hpp (finding 1040), run by server/test/clientnavmesh.test.ts.
#include "clientnavmesh.hpp"

#include <cstdio>

int main()
{
    int checks = 0, failed = 0;
    const auto check = [&](bool ok, const char* what) {
        ++checks;
        if (!ok)
        {
            ++failed;
            std::printf("FAIL %s\n", what);
        }
    };
    using MWMP::plansPaths;
    check(!plansPaths(true, true, ""), "online, outdoors: the peer walks everybody");
    check(!plansPaths(true, false, "Balmora, Guild of Mages"), "online, indoors");
    check(!plansPaths(true, false, "Tel Vos, Census and Excise Office"), "another census office is not the opening");
    check(!plansPaths(true, true, "Imperial Prison Ship"), "an exterior is never the opening");
    check(plansPaths(true, false, "Imperial Prison Ship"), "online, on the prison ship: its guards lead the player");
    check(plansPaths(true, false, "Seyda Neen, Census and Excise Office"), "online, in the census office");
    check(plansPaths(false, true, ""), "single player and the sim peer, outdoors");
    check(plansPaths(false, false, "Balmora, Guild of Mages"), "single player and the sim peer, indoors");
    std::printf("%d checks, %d failed\n", checks, failed);
    return failed != 0;
}
