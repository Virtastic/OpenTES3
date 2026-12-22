// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-960: the engine refuses a software WebGPU adapter (wg_adapter.hpp): the browser's fallback
// flag (adapterType CPU) or a software rasterizer's name, unless the page forced it.

#include "../wg_adapter.hpp"
#include "check.hpp"

#include <cstring>

using namespace omw::wg::adapter;

static bool is(const char* got, const char* want)
{
    return got != nullptr && want != nullptr && std::strcmp(got, want) == 0;
}

static void hardware()
{
    // What the laptop's Arc A750 reports through Mesa ANV (gpu-modes.mjs, measured 2026-11-23).
    CHECK(softwareReason(false, "intel", "gen-12hp", "", "") == nullptr);
    CHECK(softwareReason(false, "nvidia", "ampere", "", "NVIDIA GeForce RTX 3070") == nullptr);
    CHECK(softwareReason(false, "amd", "rdna-3", "", "AMD Radeon RX 7800 XT") == nullptr);
    CHECK(softwareReason(false, "apple", "metal-3", "", "Apple M2") == nullptr);
    // An empty info (some browsers hide everything) is not evidence of software.
    CHECK(softwareReason(false, "", "", "", "") == nullptr);
    CHECK(!refuse(softwareReason(false, "intel", "gen-12hp", "", ""), false));
}

static void software()
{
    CHECK(is(softwareReason(true, "intel", "gen-12hp", "", ""), "fallback")); // the browser's flag wins
    CHECK(is(softwareReason(false, "google", "", "", "SwiftShader Device (Subzero)"), "swiftshader"));
    CHECK(is(softwareReason(false, "Google", "swiftshader", "", ""), "swiftshader"));
    CHECK(is(softwareReason(false, "mesa", "", "", "llvmpipe (LLVM 19.1.1, 256 bits)"), "llvmpipe"));
    CHECK(is(softwareReason(false, "", "", "", "Mesa lavapipe"), "lavapipe"));
    CHECK(is(softwareReason(false, "", "", "softpipe", ""), "softpipe"));
    CHECK(is(softwareReason(false, "microsoft", "", "", "Microsoft Basic Render"), "microsoft basic render"));
    CHECK(is(softwareReason(false, "", "", "", "Basic Render Driver"), "basic render driver"));
    CHECK(refuse(softwareReason(false, "google", "", "", "SwiftShader Device"), false));
    CHECK(!refuse(softwareReason(false, "google", "", "", "SwiftShader Device"), true)); // ?gpufallback=1
    CHECK(refuse("fallback", false));
}

static void textureLimit()
{
    CHECK(wantedMaxTexture2D(16384) == 16384); // the live adapter that hit the 9144 px canvas
    CHECK(wantedMaxTexture2D(32768) == 16384);
    CHECK(wantedMaxTexture2D(10240) == 10240);
    CHECK(wantedMaxTexture2D(8192) == 8192);
    CHECK(wantedMaxTexture2D(0) == 8192); // GetLimits failed: the default, which every device has
    CHECK(wantedMaxTexture2D(16384) >= 9144);
}

// Finding 820: a refused device is asked for again, with a fresh adapter each time, the last time without
// the optional features; then the page falls back.
static void startRetry()
{
    int total = 0;
    for (int failed = 1; failed < kStartTries; ++failed)
    {
        const StartRetry r = startAgain(failed);
        CHECK(r.again);
        CHECK(r.delayMs >= 200); // the GPU process needs a moment
        CHECK(r.plain == (failed == kStartTries - 1));
        total += r.delayMs;
    }
    CHECK(kStartTries >= 3);
    CHECK(total <= 4000); // behind the loading screen, never a long wait
    CHECK(!startAgain(kStartTries).again);
    CHECK(!startAgain(99).again);
    CHECK(startAgain(0).again); // nothing failed yet: never "give up"
}

// Finding 1316: the engine never destroys the device it runs on, so "destroyed" about that one is a loss too
// (WebKit says it for a device that was lost before anybody listened). Not about one given back at a refused start.
static void lossCounts()
{
    CHECK(lossIsReal(Loss::Unknown, true, true));
    CHECK(lossIsReal(Loss::Unknown, false, true)); // before the first frame: startAgain or the page
    CHECK(lossIsReal(Loss::Destroyed, true, true));
    CHECK(!lossIsReal(Loss::Destroyed, false, true)); // asking for the next one
    CHECK(!lossIsReal(Loss::Destroyed, true, false)); // the next one runs already
    CHECK(!lossIsReal(Loss::Teardown, true, true));
}

int main()
{
    lossCounts();
    startRetry();
    textureLimit();
    hardware();
    software();
    CHECK(kSoftwareNameCount == 6);
    return CHECK_DONE();
}
