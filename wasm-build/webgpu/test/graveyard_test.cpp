// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host test of wg_graveyard.hpp (finding 1041), run by server/test/webgpu-logic.test.ts.
#include "../wg_graveyard.hpp"

#include <cstdio>
#include <vector>

namespace
{
    std::vector<int> gGone;
    struct Destroy
    {
        void operator()(int* h) const { gGone.push_back(*h); }
    };
}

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
    int a = 1, b = 2, c = 3;
    omw::wg::Graveyard<int*, Destroy> g;
    g.drop(&a, false);
    check(gGone == std::vector<int>{ 1 }, "no frame open: gone at once");
    g.drop(nullptr, false);
    g.drop(nullptr, true);
    check(gGone.size() == 1 && g.waiting() == 0, "nothing is nothing");
    g.drop(&b, true);
    g.drop(&c, true);
    check(gGone.size() == 1 && g.waiting() == 2, "a frame is open: its commands may name them, so they stay");
    g.submitted();
    check(gGone == std::vector<int>({ 1, 2, 3 }) && g.waiting() == 0, "gone when the commands are on the queue");
    g.submitted();
    check(gGone.size() == 3, "each one once");
    std::printf("%d checks, %d failed\n", checks, failed);
    return failed != 0;
}
