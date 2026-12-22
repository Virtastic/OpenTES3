// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1077: host unit test of the sim peer's threat table (mwmp/aggro.hpp). Built and run by
// server/test/aggro.test.ts:  c++ -std=c++17 -I.. aggro_test.cpp ../aggro.cpp
#include "aggro.hpp"

#include <cmath>
#include <cstdio>
#include <set>

using namespace MWMP::Aggro;

static int checks = 0, failed = 0;
#define CHECK(c)                                                                                                       \
    do                                                                                                                 \
    {                                                                                                                  \
        ++checks;                                                                                                      \
        if (!(c))                                                                                                      \
        {                                                                                                              \
            ++failed;                                                                                                  \
            std::printf("FAIL line %d: %s\n", __LINE__, #c);                                                           \
        }                                                                                                              \
    } while (0)
#define NEAR(a, b) CHECK(std::fabs((a) - (b)) < 1e-3f)

static const Key A = keyOf(-1, 101); // runtime refs (avatars)
static const Key B = keyOf(-1, 102);
static const Key C = keyOf(-1, 103);
static const Key PET = keyOf(-1, 200); // B's summon
static const Key NPC = keyOf(0, 341046); // the placed mudcrab
static const Key NPC2 = keyOf(-1, 900);

static auto any = [](Key) { return true; };

static Presence here(float d)
{
    Presence p;
    p.distance = d;
    return p;
}

static void testPullAndSwitch()
{
    Tunables t;
    Table tab;
    // A pulls: one blow from melee, 8 damage.
    tab.hit(A, 100.f, t);
    tab.damage(A, 8.f, false, t);
    NEAR(tab.threatOf(A), t.first + t.nearBonus + t.pull + 8.f); // 19
    CHECK(tab.pick(any, t) == A);
    // B's first blow from range puts B in the table at once (pulling), but 6 < 19 x 1.3.
    tab.hit(B, 1500.f, t);
    CHECK(tab.has(B));
    NEAR(tab.threatOf(B), t.first + t.pull); // no proximity bonus at range
    CHECK(tab.pick(any, t) == A);
    // B out-damages A: needs > 19 x 1.30 = 24.7 at range. 6 + 18 = 24: not yet.
    tab.damage(B, 18.f, true, t);
    CHECK(tab.pick(any, t) == A);
    // 6 + 18 + 1 = 25 > 24.7: the actor turns on B.
    tab.damage(B, 1.f, true, t);
    CHECK(tab.pick(any, t) == B);
    CHECK(tab.current() == B);
    // A back: A (in melee) must exceed 25 x 1.10 = 27.5. 19 + 8 = 27: not yet; + 1 = 28: turns.
    tab.damage(A, 8.f, false, t);
    CHECK(tab.pick(any, t) == B);
    tab.damage(A, 1.f, false, t);
    CHECK(tab.pick(any, t) == A);
}

static void testHysteresisRangeMatters()
{
    Tunables t;
    // The same lead (20%) switches a melee challenger and not a ranged one.
    for (const float dist : { 100.f, 2000.f })
    {
        Table tab;
        tab.add(A, 100.f);
        tab.setCurrent(A);
        tab.add(B, 120.f);
        Presence pa = here(100.f), pb = here(dist);
        tab.tick(0.f, [&](Key k) { return k == A ? pa : pb; }, t);
        const Key got = tab.pick(any, t);
        CHECK(got == (dist <= t.meleeRange ? B : A));
    }
    // Never flips on equal threat.
    Table tab;
    tab.add(A, 50.f);
    tab.add(B, 50.f);
    tab.setCurrent(B);
    CHECK(tab.pick(any, t) == B);
    tab.setCurrent(A);
    CHECK(tab.pick(any, t) == A);
}

static void testOnlyEligible()
{
    Tunables t;
    Table tab;
    tab.add(A, 10.f);
    tab.add(B, 100.f);
    // The actor has no Combat package for B (a peaceful OnPCHitMe NPC that did not fight back):
    // the table never makes it fight B.
    CHECK(tab.pick([](Key k) { return k == A; }, t) == A);
    CHECK(tab.pick([](Key) { return false; }, t) == 0);
}

static void testDecayAndRemoval()
{
    Tunables t;
    Table tab;
    tab.hit(A, 100.f, t);
    tab.damage(A, 40.f, false, t);
    tab.hit(B, 100.f, t);
    tab.damage(B, 60.f, false, t);
    CHECK(tab.pick(any, t) == B);
    // B runs past the leash: cannot be picked at once, decays, and is dropped after `forget`.
    Presence pb = here(t.leash + 100.f);
    const auto pres = [&](Key k) { return k == B ? pb : here(100.f); };
    const float before = tab.threatOf(B);
    auto dropped = tab.tick(1.f, pres, t);
    CHECK(dropped.empty());
    CHECK(tab.threatOf(B) < before);
    NEAR(tab.threatOf(B), before * std::exp(-t.decay));
    CHECK(tab.pick(any, t) == A); // B is out of reach: no hysteresis against an unpickable current
    for (int i = 0; i < 20 && tab.has(B); ++i)
        dropped = tab.tick(1.f, pres, t);
    CHECK(!tab.has(B));
    CHECK(dropped.size() == 1 && dropped[0].first == B && dropped[0].second == Drop::OutOfRange);
    // Coming back inside the leash before `forget` keeps the entry and makes it pickable again.
    Table t2;
    t2.hit(C, 100.f, t);
    Presence pc = here(t.leash * 2);
    t2.tick(3.f, [&](Key) { return pc; }, t);
    CHECK(t2.pick(any, t) == 0);
    pc = here(200.f);
    t2.tick(0.1f, [&](Key) { return pc; }, t);
    CHECK(t2.pick(any, t) == C);
    CHECK(t2.entries().at(C).outFor == 0.f);
}

static void testImmediateDrops()
{
    Tunables t;
    struct Case
    {
        Presence p;
        Drop want;
    };
    Presence gone;
    gone.exists = false;
    Presence dead;
    dead.alive = false;
    Presence left;
    left.sameSpace = false; // another room, or the fork's phase the player left
    for (const Case& c : { Case{ gone, Drop::Disconnect }, Case{ dead, Drop::Death }, Case{ left, Drop::LeftSpace } })
    {
        Table tab;
        tab.hit(A, 100.f, t);
        tab.hit(B, 100.f, t);
        tab.setCurrent(B);
        const auto dropped = tab.tick(0.05f, [&](Key k) { return k == B ? c.p : here(100.f); }, t);
        CHECK(dropped.size() == 1 && dropped[0].first == B && dropped[0].second == c.want);
        CHECK(tab.current() == 0);
        CHECK(tab.pick(any, t) == A); // the NPC stays on A
    }
    // Invisible: unpickable at once, dropped after `forget` as Invisible.
    Table tab;
    tab.hit(A, 100.f, t);
    tab.damage(A, 500.f, false, t);
    tab.hit(B, 100.f, t);
    Presence inv = here(100.f);
    inv.visible = false;
    tab.tick(0.05f, [&](Key k) { return k == A ? inv : here(100.f); }, t);
    CHECK(tab.pick(any, t) == B);
    std::vector<std::pair<Key, Drop>> dropped;
    for (int i = 0; i < 30 && tab.has(A); ++i)
        dropped = tab.tick(1.f, [&](Key k) { return k == A ? inv : here(100.f); }, t);
    CHECK(!tab.has(A) && dropped.size() == 1 && dropped[0].second == Drop::Invisible);
    // Everyone gone: the table is empty (the glue's vanilla reset).
    Presence g;
    g.exists = false;
    tab.tick(0.05f, [&](Key) { return g; }, t);
    CHECK(tab.empty());
}

static void testOwnerCredit()
{
    Tunables t;
    Registry reg;
    Table& tab = reg.get(NPC);
    // A tanks; B's summon (PET, led by B) bites: credited to B, never to the pet itself.
    tab.hit(A, 100.f, t);
    tab.damage(A, 10.f, false, t);
    const Key credit = creditOf(PET, B);
    CHECK(credit == B);
    CHECK(creditOf(A, 0) == A);
    tab.hit(credit, 100.f, t);
    tab.damage(credit, 30.f, false, t);
    CHECK(!tab.has(PET));
    CHECK(tab.pick(any, t) == B);
}

static void testSupport()
{
    Tunables t;
    Registry reg;
    // Two NPCs fight A; a third fights nobody of ours.
    reg.get(NPC).hit(A, 100.f, t);
    reg.get(NPC2).hit(A, 100.f, t);
    reg.get(keyOf(-1, 901)).hit(B, 100.f, t);
    // C heals A for 40: half of it (20), split over the two NPCs engaged with A: 10 each.
    CHECK(reg.support(C, A, 40.f, t) == 2);
    NEAR(reg.find(NPC)->threatOf(C), 10.f);
    NEAR(reg.find(NPC2)->threatOf(C), 10.f);
    CHECK(!reg.find(keyOf(-1, 901))->has(C));
    CHECK(reg.find(NPC)->entries().at(C).supportOnly);
    // A buff on A: t.buff split the same way.
    CHECK(reg.buff(C, A, t) == 2);
    NEAR(reg.find(NPC)->threatOf(C), 10.f + t.buff / 2.f);
    // Healing someone nobody fights earns nothing.
    CHECK(reg.support(C, keyOf(-1, 555), 40.f, t) == 0);
    // A blow from C clears supportOnly.
    reg.find(NPC)->hit(C, 100.f, t);
    CHECK(!reg.find(NPC)->entries().at(C).supportOnly);
    // A disconnect leaves every table.
    reg.forget(A);
    CHECK(!reg.find(NPC)->has(A) && !reg.find(NPC2)->has(A));
}

static void testPerCopy()
{
    Tunables t;
    Registry reg;
    // A fork's variant is its own copy: the original's anger is not the variant's.
    const Key original = keyOf(0, 7000), variant = keyOf(-1, 7001);
    reg.get(original).hit(A, 100.f, t);
    reg.get(variant).hit(B, 100.f, t);
    CHECK(reg.find(original)->has(A) && !reg.find(original)->has(B));
    CHECK(reg.find(variant)->has(B) && !reg.find(variant)->has(A));
    reg.erase(variant);
    CHECK(reg.find(variant) == nullptr && reg.size() == 1);
}

// s1310 on fb7ea79e: A relogged, the avatar registry let A's puppet go first, and the drop the
// crab's table logged a frame later named "pid=0 (disconnect)". The id seen while the body was
// there answers for it after.
static void testPlayerIds()
{
    Tunables t;
    Registry reg;
    reg.get(NPC).hit(A, 100.f, t);
    CHECK(reg.playerOf(A, 2) == 2); // the registry knows A: remembered
    CHECK(reg.playerOf(A, 0) == 2); // A's puppet despawned: still A's id
    CHECK(reg.playerOf(B, 0) == 0); // never seen: nobody
    CHECK(reg.playerOf(0, 7) == 0);
    CHECK(reg.playerOf(A, 4) == 4); // the registry's live answer wins
    CHECK(reg.holds(A) && !reg.holds(B));
    // Bounded: once full, the ids of keys no table holds go; A (held) stays.
    for (std::uint32_t i = 0; i < Registry::kMaxPlayers + 10; ++i)
        reg.playerOf(keyOf(-1, 5000 + i), 100 + static_cast<int>(i));
    CHECK(reg.playersKnown() <= Registry::kMaxPlayers);
    CHECK(reg.playerOf(A, 0) == 4);
}

// OT3-1063 finding 531: the reset ("everyone left: forgive and heal to full") is for a fight that
// was fought. An actor that takes a blow and does not fight back (Fight 0 with an OnPCHitMe local:
// vampire cattle, Hroldar) is out of combat on its next AI frame with the attacker still in its table:
// it was healed to full after every blow and could not be killed. Live 2026-12-18: a dead player's
// spark enchantment re-entered the bear's table each frame, 15 resets in a row.
static void testIdleReset()
{
    Tunables t;
    Registry reg;
    // Struck, never in combat: no reset, however often it is struck.
    for (int blow = 0; blow < 3; ++blow)
    {
        reg.get(NPC).hit(A, 100.f, t);
        reg.get(NPC).damage(A, 8.f, false, t);
        CHECK(!reg.endFight(NPC));
        CHECK(reg.find(NPC) == nullptr);
    }
    // A fight that ended under the table (its last target vanished) still resets, once.
    reg.get(NPC).hit(A, 100.f, t);
    reg.get(NPC).noteFight();
    CHECK(reg.endFight(NPC));
    CHECK(!reg.endFight(NPC));
    // An effect over time that outlives the reset pulls again, and heals nothing.
    reg.get(NPC).damage(A, 0.4f, true, t);
    CHECK(!reg.endFight(NPC));
    // A fought table that emptied on its own was reset where it emptied (chooseTarget).
    reg.get(NPC).hit(A, 100.f, t);
    reg.get(NPC).noteFight();
    reg.get(NPC).remove(A);
    CHECK(!reg.endFight(NPC));
    CHECK(!reg.endFight(0));
}

static void testParse()
{
    Tunables t;
    CHECK(parseTunables("", t) == 0);
    CHECK(parseTunables("enabled=0;heal=0.25; melee = 1.2 ;bogus=9;ranged=x;leash=1;resetHeal=false", t) == 5);
    CHECK(!t.enabled);
    NEAR(t.heal, 0.25f);
    NEAR(t.melee, 1.2f);
    NEAR(t.ranged, 1.3f); // bad value: default kept
    NEAR(t.leash, 256.f); // clamped
    CHECK(!t.resetHeal);
    Tunables d;
    Tunables back;
    CHECK(parseTunables(formatTunables(d), back) == 15);
    NEAR(back.melee, d.melee);
    NEAR(back.forget, d.forget);
    CHECK(back.enabled && back.resetHeal);
}

int main()
{
    testPullAndSwitch();
    testHysteresisRangeMatters();
    testOnlyEligible();
    testDecayAndRemoval();
    testImmediateDrops();
    testOwnerCredit();
    testSupport();
    testPerCopy();
    testPlayerIds();
    testIdleReset();
    testParse();
    std::printf("%d checks, %d failed\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
