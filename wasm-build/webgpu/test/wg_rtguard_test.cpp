// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1822 (W5): the render-target guard's decisions (wg_rtguard.hpp).

#include "../wg_rtguard.hpp"
#include "check.hpp"

using namespace omw::wg::rtguard;

static void caps()
{
    const Caps none = capsFor(0);
    CHECK(!none.msaaOff && !none.shadowsHalved && !none.shadowsOff);
    CHECK(capsFor(1 << 1).msaaOff && !capsFor(1 << 1).shadowsHalved);
    CHECK(capsFor(1 << 2).shadowsHalved && capsFor(1 << 9).shadowsOff);
    CHECK(shadowResolution(4096, none) == 4096);
    CHECK(shadowResolution(4096, capsFor(1 << 2)) == 2048);
    CHECK(shadowResolution(4096, capsFor((1 << 2) | (1 << 9))) == 1);
    CHECK(shadowResolution(1, capsFor(1 << 2)) == 1);
}

static void whatIsGuarded()
{
    const std::uint64_t MiB = 1 << 20;
    CHECK(guarded(Target::Shadow, 4) && guarded(Target::PostScene, 4) && guarded(Target::Surface, 0));
    CHECK(!guarded(Target::Rtt, 256 * 256 * 4)); // a composite map: made by the dozen, never the problem
    CHECK(guarded(Target::Rtt, 4 * MiB) && guarded(Target::Water, MiB) && !guarded(Target::None, 64 * MiB));
    CHECK(isSurfaceFailure("Could not create the swapchain texture."));
    CHECK(!isSurfaceFailure("[Invalid Texture] is invalid due to a previous error."));
}

// One batch: scene, MSAA and ping-pong made in one frame, two of them fail. One step, not two.
static void oneStepPerBatch()
{
    Ledger l;
    CHECK(!l.watchFrame());
    const auto a = l.created(), b = l.created(), c = l.created();
    CHECK(l.watchFrame());
    const auto frame = l.failures(); // the frame that made them
    CHECK(l.settled(a, false) == Ledger::Outcome::Ok);
    CHECK(!l.consequence(frame)); // nothing failed (yet): this frame's error would be a real one
    CHECK(l.settled(b, true) == Ledger::Outcome::Step);
    l.stepped(1 << 1);
    CHECK(l.settled(c, true) == Ledger::Outcome::Retry); // same batch, made before the step
    CHECK(l.consequence(frame));
    CHECK(!l.watchFrame() && l.mask() == (1 << 1) && l.caps().msaaOff && !l.halted());
    // The next batch, under the new caps, may step again; a clean one ends it.
    const auto d = l.created();
    const auto next = l.failures();
    CHECK(l.settled(d, true) == Ledger::Outcome::Step);
    l.stepped((1 << 1) | (1 << 4));
    const auto e = l.created();
    const auto clean = l.failures();
    CHECK(l.settled(e, false) == Ledger::Outcome::Ok);
    CHECK(l.consequence(next) && !l.consequence(clean));
}

static void leaving()
{
    Ledger l;
    l.start(1 << 4); // a boot that begins lower
    CHECK(l.mask() == (1 << 4) && !l.halted());
    const auto a = l.created(), b = l.created();
    CHECK(l.settled(a, true) == Ledger::Outcome::Step);
    l.stepped(-1); // HDR off or WebGL2: the page reloads
    CHECK(l.halted() && l.mask() == (1 << 4));
    CHECK(l.settled(b, true) == Ledger::Outcome::Retry); // the page is not asked again
    CHECK(l.consequence(l.failures())); // nor told about the last frames
    Ledger odd;
    odd.start(-5);
    CHECK(odd.mask() == 0);
    CHECK(odd.settled(0, false) == Ledger::Outcome::Ok && !odd.watchFrame()); // never negative
}

int main()
{
    caps();
    whatIsGuarded();
    oneStepPerBatch();
    leaving();
    return CHECK_DONE();
}
