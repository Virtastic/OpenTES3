// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1211: what the player's shadow does while in first person only the arms are there to be asked. The lists are the
// movements of Morrowind's own files (xbase_anim.1st.kf, xbase_anim.kf, wolf/xskin.1st.kf), read on 2026-12-25.
#include <cstdio>
#include <set>
#include <string>

#include <apps/openmw/mwrender/ownshadowsteps.hpp>

using namespace MWRender::OwnShadowSteps;

static int failures = 0;
static void same(const std::string& got, const std::string& want, const char* what)
{
    if (got != want)
        ++failures;
    std::printf("%s %s: %s%s%s\n", got == want ? "ok  " : "FAIL", what, got.c_str(), got == want ? "" : ", wanted ",
        got == want ? "" : want.c_str());
}
static void near(float got, float want, const char* what)
{
    const bool ok = std::abs(got - want) < 0.01f;
    failures += !ok;
    std::printf("%s %s: %g (%g)\n", ok ? "ok  " : "FAIL", what, got, want);
}

int main()
{
    const std::set<std::string, std::less<>> wholeOnly = { "idle2", "idle9", "idlesneak", "idleswim", "swimrunback",
        "swimrunforward", "swimrunleft", "swimrunright", "swimturnleft", "swimturnright", "swimwalkback",
        "swimwalkforward", "swimwalkleft", "swimwalkright" };
    const auto arms = [&](std::string_view g) { return !wholeOnly.contains(g); };
    const auto body = [](std::string_view) { return true; };
    const auto of = [&](std::string_view g, bool sneaks, bool swims) { return bodyGroup(g, sneaks, swims, arms, body); };

    for (const char* g : { "idle", "idle1h", "idle2c", "idle2w", "idlehh", "idlespell", "idlecrossbow", "walkforward",
             "runleft1h", "sneakforward", "jump", "weapononehand", "spellcast", "torch", "shield", "hit1", "knockdown" })
        same(of(g, false, false), g, "on land the body does what the arms do");
    for (const char* g : { "idle", "idle1h", "idle2c", "idle2w" })
    {
        same(of(g, true, false), "idlesneak", "crouching still");
        same(of(g, false, true), "idleswim", "floating still");
    }
    same(of("idle2", true, false), "idle2", "a gesture is no standing");
    same(of("idlestorm", true, false), "idlestorm", "nor is the hand before the face in a storm");
    same(of("sneakforward", true, false), "sneakforward", "creeping, which the arms have");
    same(of("weapononehand", true, false), "weapononehand", "a blow while crouching");
    same(of("walkforward", false, true), "swimwalkforward", "swimming");
    same(of("walkforward1h", false, true), "swimwalkforward", "swimming, the sword drawn");
    same(of("runback2c", false, true), "swimrunback", "swimming fast, backwards");
    same(of("turnleft", false, true), "swimturnleft", "turning in the water");
    same(of("spellcast", false, true), "spellcast", "a spell in the water");
    // A werewolf's arms have all of them and play them by themselves.
    const auto all = [](std::string_view) { return true; };
    same(bodyGroup("idle", true, false, all, body), "idle", "arms that could crouch and do not");
    same(bodyGroup("idlesneak", true, false, all, body), "idlesneak", "arms that crouch");
    // A body without it does as the arms do.
    const auto none = [](std::string_view) { return false; };
    same(bodyGroup("idle", true, false, none, none), "idle", "nobody can crouch");

    near(into(1.2f, 7.07f, 7.07f), 1.2f, "a blow: to the same moment");
    near(into(2.f, 4.f, 3.f), 1.5f, "another length: to the same share");
    near(into(0.4f, 0.f, 3.f), 0.4f, "a movement without a length");
    near(pace("walkforward", 154.064f), 1.f, "as fast as the fixed speed");
    near(pace("runforward1h", 111.4285f), 2.f, "a stroke that carries half as far is twice as quick");
    near(pace("turnleft", 0.f), 1.f, "turning carries nobody");

    std::printf("%d failure(s)\n", failures);
    return failures != 0;
}
