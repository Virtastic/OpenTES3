// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1893: the GPU time of a frame (wg_gputime.hpp).

#include "../wg_gputime.hpp"
#include "check.hpp"

#include <cmath>
#include <vector>

using namespace omw::wg::gputime;

static bool near(double a, double b)
{
    return std::fabs(a - b) < 1e-9;
}
constexpr std::uint64_t kMs = 1000000;

static void parts()
{
    CHECK(partOf(true, false, false) == Part::Shadow && partOf(true, false, true) == Part::Shadow);
    CHECK(partOf(false, false, false) == Part::Before && partOf(false, false, true) == Part::Post);
    CHECK(partOf(false, true, true) == Part::Canvas && partOf(false, true, false) == Part::Canvas);
}

static void oneFrame()
{
    // shadow 1 ms, scene 6 ms, 0.5 ms of a pass nobody times, canvas 2 ms
    const std::uint64_t t[] = { 5 * kMs, 6 * kMs, 6 * kMs, 12 * kMs, 12 * kMs + kMs / 2, 14 * kMs + kMs / 2 };
    const Part p[] = { Part::Shadow, Part::Scene, Part::Canvas };
    const FrameTime f = read(t, p, 3);
    CHECK(f.valid && near(f.ms, 9.5));
    CHECK(near(f.part[0], 1.0) && near(f.part[2], 6.0) && near(f.part[4], 2.0) && near(f.part[1], 0.0));
}

static void badClocks()
{
    const Part p[] = { Part::Scene, Part::Scene, Part::Scene, Part::Canvas };
    // One pass of four unwritten: left out. Its zero must not become the frame's beginning.
    const std::uint64_t one[] = { 0, 0, 2 * kMs, 3 * kMs, 3 * kMs, 4 * kMs, 4 * kMs, 5 * kMs };
    CHECK(read(one, p, 4).valid && near(read(one, p, 4).ms, 3.0));
    const std::uint64_t back[] = { 9 * kMs, 1 * kMs, 2 * kMs, 3 * kMs, 3 * kMs, 4 * kMs, 4 * kMs, 5 * kMs };
    CHECK(near(read(back, p, 4).ms, 3.0));
    const std::uint64_t two[] = { 0, 0, 0, 0, 3 * kMs, 4 * kMs, 4 * kMs, 5 * kMs };
    CHECK(!read(two, p, 4).valid && read(two, p, 4).ms == 0.0);
    const std::uint64_t err[] = { 1 * kMs, ~std::uint64_t(0) };
    CHECK(!read(err, p, 1).valid);
    const std::uint64_t slept[] = { 1 * kMs, 60000 * kMs };
    CHECK(!read(slept, p, 1).valid);
    CHECK(!read(err, p, 0).valid);
}

static void whichFrames()
{
    Sampler s;
    CHECK(s.beginFrame(1000.0));
    CHECK(s.pass(Part::Shadow) == 0 && s.pass(Part::Scene) == 2 && s.pass(Part::Canvas) == 4);
    CHECK(s.endFrame() == 6);
    // In flight: no frame is timed, however late, and the frames between do not touch its passes.
    CHECK(!s.beginFrame(9000.0) && s.pass(Part::Post) == -1 && s.endFrame() == 0);
    const std::uint64_t t[] = { 1 * kMs, 2 * kMs, 2 * kMs, 5 * kMs, 5 * kMs, 6 * kMs };
    const FrameTime f = s.mapped(t);
    CHECK(f.valid && near(f.ms, 5.0) && near(f.part[static_cast<int>(Part::Scene)], 3.0));
    // Then one every kEveryMs.
    CHECK(s.beginFrame(9016.0));
    s.pass(Part::Scene);
    CHECK(s.endFrame() == 2);
    CHECK(!s.mapped(nullptr).valid); // a failed readback frees the slot
    CHECK(!s.beginFrame(9032.0) && !s.beginFrame(9515.0) && s.beginFrame(9516.0));
    CHECK(s.endFrame() == 0); // no pass: nothing to read, nothing in flight
    CHECK(s.beginFrame(10016.0));
    std::vector<int> q;
    for (std::uint32_t i = 0; i < Sampler::kMaxPasses + 1; ++i)
        q.push_back(s.pass(Part::Before));
    CHECK(q[Sampler::kMaxPasses - 1] == 126 && q.back() == -1);
    CHECK(s.endFrame() == 0); // its end is missing
    CHECK(s.beginFrame(10516.0)); // and the next one is timed
}

// Finding 831: the read-back buffer belongs to the reading until its callback has run. `latencyMs` is how long that takes
// (three frames of the GPU's queue and more on a slow card); frames in between are not timed, and must not free it.
static void slowReadback()
{
    for (const double frameMs : { 8.0, 60.0, 112.0, 250.0, 900.0 })
        for (const double latencyMs : { 20.0, 480.0, 750.0, 3000.0 })
        {
            Sampler s;
            double mappedAt = -1.0;
            int overlaps = 0, readings = 0;
            for (double now = 0.0; now < 60000.0; now += frameMs)
            {
                if (mappedAt >= 0.0 && now >= mappedAt)
                {
                    s.mapped(nullptr);
                    mappedAt = -1.0;
                }
                s.beginFrame(now);
                s.pass(Part::Scene);
                if (s.endFrame() > 0)
                {
                    overlaps += mappedAt >= 0.0; // "used in submit while mapped"
                    mappedAt = now + latencyMs;
                    ++readings;
                }
            }
            CHECK(overlaps == 0);
            CHECK(readings > 10);
        }
}

static void window()
{
    Window w;
    CHECK(w.ms() < 0.0 && w.estimateMs(5000.0, 300.0) < 0.0);
    FrameTime a;
    a.valid = true;
    a.ms = 4.0;
    a.part[static_cast<int>(Part::Scene)] = 3.0;
    FrameTime b = a;
    b.ms = 8.0;
    w.add(a);
    w.add(b);
    w.add(FrameTime());
    CHECK(w.count() == 2 && near(w.ms(), 6.0) && near(w.maxMs(), 8.0) && near(w.part(Part::Scene), 3.0));
    w.latency(30.0);
    w.latency(12.0);
    w.latency(25.0);
    CHECK(near(w.estimateMs(5000.0, 300.0), 12.0)); // 60 fps: the nearest of the window
    CHECK(near(w.estimateMs(5000.0, 625.0), 8.0)); // never more than a frame's own share
    CHECK(w.estimateMs(5000.0, 0.0) < 0.0);
    w.reset();
    CHECK(w.count() == 0 && w.estimateMs(5000.0, 300.0) < 0.0);
}

int main()
{
    parts();
    oneFrame();
    badClocks();
    whichFrames();
    slowReadback();
    window();
    return CHECK_DONE();
}
