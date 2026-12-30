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

    // OT3-2107: what was new, what was written, and which of the two it was.
    {
        constexpr std::uint64_t MB = 1048576;
        Trail v;
        CHECK(std::string(v.verdict(0.0)).empty());
        v.made("Shadow", 32 * MB);
        CHECK(v.submitted(FrameWork{ 1, 0.0, 10, 3, 0, 5 * MB }));
        v.finished(20.0);
        CHECK(v.describe(30.0) == "the GPU was not behind; last finished: frame 1 in 20 ms (10 draws, 3 passes, 0 new pipelines, 5 MB written)");
        CHECK(std::string(v.verdict(5000.0)).empty());
        v.made("Rtt", 4 * MB);
        v.made("Rtt", 4 * MB);
        v.made("omw-vertex-arena", 256 * MB);
        CHECK(v.describe(30.0).find("; new since: Rtt x2 8 MB, omw-vertex-arena 256 MB") != std::string::npos);
        CHECK(v.submitted(FrameWork{ 2, 100.0, 4005, 47, 23, 90 * MB }));
        v.made("Water", 16 * MB);
        CHECK(!v.submitted(FrameWork{ 3, 116.0, 10, 3, 0, 0 }));
        CHECK(v.describe(900.0).rfind("frame 2 was sent 800 ms before and did not finish (4005 draws, 47 passes, 23 new pipelines, 90 MB written), "
                                      "1 more behind it, new with it: Rtt x2 8 MB, omw-vertex-arena 256 MB, new after it: Water 16 MB; last finished: frame 1 ", 0) == 0);
        CHECK(std::string(v.verdict(1899.0)).rfind("less than 2 s", 0) == 0);
        CHECK(std::string(v.verdict(2100.0)).rfind("about 2 s or more", 0) == 0);

        // The question is refused (the graphics process died) and frames go on until the loss is told: it is about frame 2,
        // which was over when the next was sent, and not about a frame of a moment ago.
        v.gaveUp();
        CHECK(v.submitted(FrameWork{ 4, 2300.0, 10, 3, 0, 0 }));
        v.gaveUp();
        CHECK(v.submitted(FrameWork{ 5, 2316.0, 10, 3, 0, 0 }));
        CHECK(v.describe(2330.0).rfind("frame 2 was sent 2200 ms before and did not finish (4005 draws", 0) == 0);
        CHECK(v.describe(2330.0).find("1 more behind it, new with it: Rtt x2 8 MB, omw-vertex-arena 256 MB; last") != std::string::npos);
        CHECK(std::string(v.verdict(2330.0)).rfind("about 2 s or more", 0) == 0);
        v.finished(2340.0); // answered after all
        CHECK(v.submitted(FrameWork{ 6, 2350.0, 10, 3, 0, 0 }));
        CHECK(v.describe(2360.0).rfind("frame 6 was sent 10 ms before", 0) == 0);

        // Nobody watches the frames behind a watched one. Frame 2 runs long behind frame 1, the page stands still, frame 4 is
        // sent and watched 1300 ms before the loss: it is not the one to blame alone, and it was not "less than 2 s".
        Trail b;
        CHECK(b.submitted(FrameWork{ 1, 0.0, 10, 3, 0 }));
        CHECK(!b.submitted(FrameWork{ 2, 16.0, 10, 3, 0 }));
        CHECK(!b.submitted(FrameWork{ 3, 33.0, 10, 3, 0 }));
        b.finished(40.0);
        CHECK(b.describe(3000.0).rfind("perhaps not finished: 2 nobody watched, from frame 2 on, sent 2984 ms before; last finished: frame 1 ", 0) == 0);
        CHECK(std::string(b.verdict(3000.0)).rfind("about 2 s or more", 0) == 0);
        CHECK(b.submitted(FrameWork{ 4, 1700.0, 10, 3, 0 }));
        CHECK(b.describe(3000.0).rfind("frame 4 was sent 1300 ms before and did not finish (10 draws, 3 passes, 0 new pipelines), 0 more behind it, "
                                       "nor perhaps 2 nobody watched, from frame 2 on, sent 2984 ms before; ", 0) == 0);
        CHECK(std::string(b.verdict(3000.0)).rfind("about 2 s or more", 0) == 0);
        // Refused instead: the same, up to when the next frame was sent.
        b.gaveUp();
        CHECK(b.submitted(FrameWork{ 5, 3000.0, 10, 3, 0 }));
        CHECK(b.describe(9000.0).find("from frame 2 on, sent 2984 ms before") != std::string::npos);
        b.finished(9010.0); // frame 5 is done, and with it all before it
        CHECK(b.submitted(FrameWork{ 6, 9020.0, 10, 3, 0 }));
        CHECK(b.describe(9030.0).find("nobody watched") == std::string::npos);
        CHECK(std::string(b.verdict(9030.0)).rfind("less than 2 s", 0) == 0);

        // More kinds than there is room for: the first ten.
        Trail k;
        const char* names[] = { "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l" };
        for (const char* name : names)
            k.made(name, MB);
        CHECK(k.submitted(FrameWork{ 1, 0.0, 1, 1, 0 }));
        CHECK(k.describe(1.0).find(", j 1 MB") != std::string::npos && k.describe(1.0).find("k 1 MB") == std::string::npos);
    }

    // Finding 1319: the frame the page may be waiting for.
    Trail s;
    CHECK(s.stuckFrame() == 0 && s.stuckPipelines() == 0);
    CHECK(s.submitted(FrameWork{ 1, 0.0, 10, 1, 4 }));
    CHECK(s.stuckFrame() == 1 && s.stuckPipelines() == 4);
    CHECK(!s.submitted(FrameWork{ 2, 16.0, 10, 1, 7 }));
    CHECK(!s.submitted(FrameWork{ 3, 33.0, 10, 1, 0 }));
    CHECK(s.stuckFrame() == 1 && s.stuckPipelines() == 4);
    s.finished(40.0);
    CHECK(s.stuckFrame() == 0 && s.stuckPipelines() == 0);
    // Frame 4 made none itself, but it waits behind those of frame 2.
    CHECK(s.submitted(FrameWork{ 4, 50.0, 10, 1, 0 }));
    CHECK(s.stuckFrame() == 4 && s.stuckPipelines() == 7);
    s.finished(60.0);
    CHECK(s.submitted(FrameWork{ 5, 70.0, 10, 1, 0 }));
    CHECK(s.stuckFrame() == 5 && s.stuckPipelines() == 0);
    // The browser answers with an error: no hang, the text for a loss stays, and the next frame is watched.
    s.gaveUp();
    CHECK(s.stuckFrame() == 0);
    CHECK(s.describe(80.0).rfind("frame 5 was sent 10 ms before and did not finish", 0) == 0);
    CHECK(s.submitted(FrameWork{ 6, 90.0, 10, 1, 0 }));
    CHECK(s.stuckFrame() == 6);
    s.finished(95.0);
    s.gaveUp();
    CHECK(s.submitted(FrameWork{ 7, 99.0, 10, 1, 0 }) && s.stuckFrame() == 7);

    // Finding 2582: nothing but refusals and no loss reported: one and the same frame for the page to count, also while the
    // next question is out, so its watch acts as on a card that never answers.
    Trail r;
    CHECK(r.submitted(FrameWork{ 20, 0.0, 10, 1, 0 }));
    r.gaveUp();
    CHECK(r.stuckFrame() == 0); // one alone is no hang
    CHECK(r.submitted(FrameWork{ 21, 16.0, 10, 1, 0 }));
    r.gaveUp();
    CHECK(r.stuckFrame() == 20);
    for (std::uint64_t i = 22; i < 30; ++i)
    {
        CHECK(r.submitted(FrameWork{ i, 16.0 * i, 10, 1, 0 }));
        CHECK(r.stuckFrame() == 20);
        r.gaveUp();
        CHECK(r.stuckFrame() == 20);
    }
    // One answer sets it back: the next refusal is the first again.
    CHECK(r.submitted(FrameWork{ 30, 500.0, 10, 1, 0 }));
    r.finished(510.0);
    CHECK(r.stuckFrame() == 0);
    CHECK(r.submitted(FrameWork{ 31, 516.0, 10, 1, 0 }));
    r.gaveUp();
    CHECK(r.stuckFrame() == 0);

    // A browser without the question: every frame is watched and none answered, and that is no hang.
    Trail u;
    for (std::uint64_t i = 1; i < 10; ++i)
    {
        CHECK(u.submitted(FrameWork{ i, 16.0 * i, 10, 1, 0 }));
        u.notAsked();
        CHECK(u.stuckFrame() == 0 && u.stuckPipelines() == 0);
    }
    CHECK(u.describe(150.0).rfind("frame 9 was sent 6 ms before and this browser cannot say whether it finished (", 0) == 0); // the last one, not the first of all
    CHECK(std::string(u.verdict(9000.0)).empty());

    // A frame in pieces (wg_split.hpp): how many came back, and what the next one began with.
    {
        Trail p;
        CHECK(p.watchesNext());
        CHECK(p.submitted(FrameWork{ 7, 100.0, 900, 14, 2 }));
        CHECK(!p.watchesNext());
        p.pieces({ "shadows", "water", "the scene" }, 3);
        p.pieceFinished();
        CHECK(p.describe(300.0)
            == "frame 7 was sent 200 ms before and did not finish (900 draws, 14 passes, 2 new pipelines), 0 more behind it, "
               "1 of its 3 pieces finished, the next began with water");
        p.pieceFinished();
        p.pieceFinished(); // never more than there are
        p.pieceFinished();
        CHECK(p.describe(300.0).find("3 of its 3 pieces finished") != std::string::npos);
        p.finished(310.0);
        CHECK(p.watchesNext());
        CHECK(p.submitted(FrameWork{ 8, 320.0, 900, 14, 0 })); // in one piece: not a word of it
        CHECK(p.describe(330.0).find("pieces") == std::string::npos);
    }
    return CHECK_DONE();
}
