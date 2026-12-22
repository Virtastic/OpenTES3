// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 824: what the log says about the GPU's last frames when the device is lost (wg_losttrail.hpp).

#include "../wg_losttrail.hpp"
#include "check.hpp"

using omw::wg::lost::FrameWork;
using omw::wg::lost::Trail;

int main()
{
    Trail t;
    CHECK(t.describe(0.0) == "no frame was sent");

    // One frame is watched at a time: the next one sent after the watched one finished.
    CHECK(t.submitted(FrameWork{ 10, 1000.0, 300, 9, 0 }));
    CHECK(!t.submitted(FrameWork{ 11, 1016.0, 300, 9, 0 }));
    t.finished(1040.0);
    CHECK(t.describe(1050.0) == "the GPU was not behind; last finished: frame 10 in 40 ms (300 draws, 9 passes, 0 new pipelines)");

    // A frame that never comes back: its work and its age, and the frames sent behind it.
    CHECK(t.submitted(FrameWork{ 12, 1100.0, 4005, 47, 23 }));
    CHECK(!t.submitted(FrameWork{ 13, 1116.0, 4005, 47, 0 }));
    CHECK(!t.submitted(FrameWork{ 14, 1133.0, 4005, 47, 0 }));
    CHECK(t.describe(3300.0)
        == "frame 12 was sent 2200 ms before and did not finish (4005 draws, 47 passes, 23 new pipelines), 2 more behind it; "
           "last finished: frame 10 in 40 ms (300 draws, 9 passes, 0 new pipelines)");

    // The first frame of all.
    Trail f;
    CHECK(f.submitted(FrameWork{ 1, 50.0, 0, 1, 0 }));
    CHECK(f.describe(90.0) == "frame 1 was sent 40 ms before and did not finish (0 draws, 1 passes, 0 new pipelines), 0 more behind it");

    // An answer nobody waits for (a second device) changes nothing.
    Trail n;
    n.finished(5.0);
    CHECK(n.describe(6.0) == "no frame was sent");
    return CHECK_DONE();
}
