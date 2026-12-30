// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 824: which cards get a frame in pieces, and where it is cut (wg_split.hpp).

#include "../wg_split.hpp"
#include "check.hpp"

using namespace omw::wg::split;

int main()
{
    CHECK(wanted("intel", "gen-12lp", -1));
    CHECK(wanted("intel", "xe-lpg", -1));
    CHECK(!wanted("intel", "gen-12hp", -1)); // Arc cards
    CHECK(!wanted("intel", "xe-2lpg", -1));
    CHECK(!wanted("nvidia", "lovelace", -1));
    CHECK(!wanted("", "", -1));
    CHECK(!wanted("intel", "xe-lpg", 0));
    CHECK(wanted("nvidia", "lovelace", 1));

    Cutter c;
    c.begin(false);
    CHECK(!c.cut(5000, 50));

    c.begin(true);
    CHECK(!c.cut(0, 0)); // nothing recorded yet
    CHECK(!c.cut(299, 5));
    CHECK(c.cut(300, 5));
    CHECK(!c.cut(300, 5)); // the same pass opened again
    CHECK(!c.cut(599, 10));
    CHECK(c.cut(599, 11)); // six passes with little in them
    CHECK(c.cut(4000, 12)); // a pass with much in it stays whole

    // Never more than kMaxPieces, and every frame begins anew.
    int cuts = 0;
    c.begin(true);
    for (std::uint64_t i = 1; i <= 40; ++i)
        cuts += c.cut(i * 1000, i) ? 1 : 0;
    CHECK(cuts == static_cast<int>(kMaxPieces) - 1);
    c.begin(true);
    CHECK(c.cut(1000, 1));
    return CHECK_DONE();
}
