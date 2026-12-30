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
static bool leaves(Registry& reg, Key actor)
{
    return reg.endFight(actor, false, false, [](Key) { return true; }) == End::Left;
}

static void testIdleReset()
{
    Tunables t;
    Registry reg;
    // Struck, never in combat: no reset, however often it is struck.
    for (int blow = 0; blow < 3; ++blow)
    {
        reg.get(NPC).hit(A, 100.f, t);
        reg.get(NPC).damage(A, 8.f, false, t);
        CHECK(!leaves(reg, NPC));
        CHECK(reg.find(NPC) == nullptr);
    }
    // A fight that ended under the table (its last target vanished) still resets, once.
    reg.get(NPC).hit(A, 100.f, t);
    reg.get(NPC).noteFight();
    CHECK(leaves(reg, NPC));
    CHECK(!leaves(reg, NPC));
    // An effect over time that outlives the reset pulls again, and heals nothing.
    reg.get(NPC).damage(A, 0.4f, true, t);
    CHECK(!leaves(reg, NPC));
    // A fought table that emptied on its own was reset where it emptied (chooseTarget).
    reg.get(NPC).hit(A, 100.f, t);
    reg.get(NPC).noteFight();
    reg.get(NPC).remove(A);
    CHECK(!leaves(reg, NPC));
    CHECK(!leaves(reg, 0));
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
    // OT3-3409: the companions no quest needs. Nobody unless named, and then the string is what it was.
    CHECK(d.hired.empty() && back.hired.empty());
    CHECK(formatTunables(d).find("hired") == std::string::npos);
    CHECK(parseTunables("hired= calvus horatius , rat_pack_rerlas,;heal=0.25", d) == 2);
    CHECK(d.hired.size() == 2 && d.hired[0] == "calvus horatius" && d.hired[1] == "rat_pack_rerlas");
    CHECK(parseTunables(formatTunables(d), back) == 16);
    CHECK(back.hired == d.hired);
    CHECK(parseTunables("hired=", back) == 1 && back.hired.empty());
}

// Finding 1144: six in a corridor. The most hated is no target while it cannot be got at.
static Presence probe(float d, bool fightable, bool inReach)
{
    Presence p = here(d);
    p.probed = true;
    p.fightable = fightable;
    p.inReach = inReach;
    return p;
}

static void testReach()
{
    Tunables t;
    const auto fight = [&](Table& tab) {
        tab.hit(A, 100.f, t); // the fighter in front
        tab.damage(A, 10.f, false, t); // 21
        tab.hit(B, 900.f, t); // the archer behind
        tab.damage(B, 60.f, false, t); // 66
    };
    // The archer swims (floats, stands on a ledge right overhead): vanilla's canFight says no. It fights A at once.
    {
        Table tab;
        fight(tab);
        CHECK(tab.pick(any, t) == B);
        const auto swim = [&](Key k) { return k == B ? probe(900.f, false, false) : probe(100.f, true, true); };
        tab.tick(0.1f, swim, t);
        CHECK(tab.pick(any, t) == A);
        // An unprobed frame changes nothing; back on the ground B, who earned it, is the target again.
        tab.tick(0.1f, [&](Key k) { return here(k == B ? 900.f : 100.f); }, t);
        CHECK(tab.pick(any, t) == A);
        tab.tick(0.1f, [&](Key k) { return probe(k == B ? 900.f : 100.f, true, k == A); }, t);
        CHECK(tab.pick(any, t) == B);
        // Nobody can be fought: the table's order stands (vanilla then flees).
        tab.tick(0.1f, [&](Key) { return probe(900.f, false, false); }, t);
        CHECK(tab.pick(any, t) == B);
    }
    // The archer stands behind the fighter who fills the corridor: canFight says yes, but no blow ever falls.
    {
        Table tab;
        fight(tab);
        tab.hit(C, 1000.f, t);
        tab.damage(C, 50.f, false, t); // a second one behind, more hated than A too
        const auto behind = [&](Key k) { return probe(k == A ? 100.f : 900.f, true, k == A); };
        float onA = 0.f, firstA = -1.f;
        for (int i = 0; i < 300; ++i) // 30 s
        {
            tab.tick(0.1f, behind, t);
            if (tab.pick(any, t) == A)
            {
                tab.noteActs(); // A is in reach: it swings
                onA += 0.1f;
                if (firstA < 0.f)
                    firstA = i * 0.1f;
            }
        }
        CHECK(firstA > 2.5f && firstA < 3.5f);
        CHECK(onA > 15.f); // more than half the time, and it still tries for the archer in between
        CHECK(onA < 27.f);
        // The archer comes within reach: passed over no longer.
        for (int i = 0; i < 100 && tab.pick(any, t) != A; ++i)
            tab.tick(0.1f, behind, t);
        tab.tick(0.1f, [&](Key k) { return probe(100.f, true, k != C); }, t);
        CHECK(tab.pick(any, t) == B);
    }
    // An actor that lands blows on its target (an archer, a mage) keeps it, whoever stands beside it.
    {
        Table tab;
        fight(tab);
        for (int i = 0; i < 100; ++i)
        {
            if (i % 20 == 0)
                tab.noteActs(); // a shot every 2 s
            tab.tick(0.1f, [&](Key k) { return probe(k == A ? 100.f : 900.f, true, k == A); }, t);
            CHECK(tab.pick(any, t) == B);
        }
    }
    // Nobody in reach (it runs after them): it keeps after the most hated.
    {
        Table tab;
        fight(tab);
        for (int i = 0; i < 100; ++i)
        {
            tab.tick(0.1f, [&](Key k) { return probe(k == A ? 600.f : 900.f, true, false); }, t);
            CHECK(tab.pick(any, t) == B);
        }
    }
    // One player: never probed, nothing changes.
    {
        Table tab;
        tab.hit(A, 100.f, t);
        CHECK(!tab.probeDue(1.f));
        tab.hit(B, 100.f, t);
        CHECK(tab.probeDue(1.f));
        CHECK(!tab.probeDue(0.1f));
        CHECK(tab.probeDue(0.2f));
    }
}

// Finding 2250: the player is invisible, a creature of theirs fights on.
static Presence near0()
{
    Presence p;
    p.distance = 100.f;
    return p;
}
// Finding 2251: a Calm or a Command ends the fight: no healing while one of its players is there, and all of it once
// nobody is, as after any other fight.
static void testSpellEndedFight()
{
    const Tunables t;
    Registry reg;
    std::vector<Key> here{ A, B };
    const auto stays = [&](Key k) { return std::find(here.begin(), here.end(), k) != here.end(); };
    const auto idle = [&](bool calmed, bool led) { return reg.endFight(NPC, calmed, led, stays); };
    const auto fight = [&] {
        reg.get(NPC).hit(A, 100.f, t);
        reg.get(NPC).hit(B, 100.f, t);
        reg.get(NPC).noteFight();
    };
    // B calms it while A still fights: forgiven once, never healed, not when the Calm runs out either.
    fight();
    CHECK(idle(true, false) == End::Spell);
    CHECK(idle(true, false) == End::None);
    CHECK(idle(false, false) == End::None);
    // It fights on and is calmed again, and again: the same each time.
    for (int i = 0; i < 3; ++i)
    {
        fight();
        CHECK(idle(true, false) == End::Spell);
        CHECK(idle(false, false) == End::None);
    }
    // One goes, one stays; then nobody is left: it heals, once, with the Calm still on or not.
    here = { B };
    CHECK(idle(false, false) == End::None);
    here.clear();
    CHECK(idle(true, false) == End::Left);
    CHECK(idle(true, false) == End::None);
    CHECK(reg.find(NPC) == nullptr);
    // Commanded: it follows a player, and does not heal for as long as it does, whoever has gone.
    fight();
    CHECK(idle(false, true) == End::Spell);
    CHECK(idle(false, true) == End::None);
    CHECK(idle(false, false) == End::Left);
    // Its friend was commanded: nothing holds it, and it follows nobody; the fight is over for it, too, and the wounds stay.
    here = { A };
    fight();
    reg.get(NPC).noteTruce();
    CHECK(idle(false, false) == End::Spell);
    CHECK(idle(false, false) == End::None);
    here.clear();
    CHECK(idle(false, false) == End::Left);
    // It fought on with somebody else: that fight ends as any other.
    here = { A };
    fight();
    reg.get(NPC).noteTruce();
    reg.get(NPC).noteFight();
    CHECK(idle(false, false) == End::Left);
    // Struck and never fighting back (finding 531): a Calm changes nothing.
    reg.get(NPC).hit(A, 100.f, t);
    CHECK(idle(true, false) == End::None);
    CHECK(reg.find(NPC) == nullptr);
}

static void testPetGoesOn()
{
    const Tunables t;
    // A blow of the creature every `blowEvery` seconds (0: none falls); the creature `petFar` off.
    const auto run = [&](Presence owner, bool petFights, float seconds, float blowEvery = 2.f, float petFar = 150.f) {
        Table tab;
        tab.hit(A, 100.f, t);
        tab.damage(A, 20.f, false, t);
        tab.setCurrent(A);
        float held = 0.f, next = blowEvery;
        for (float at = 0.f; at < seconds && !tab.empty(); at += 0.1f)
        {
            if (blowEvery > 0.f && at >= next)
            {
                tab.hit(A, petFar, t);
                next += blowEvery;
            }
            tab.tick(0.1f, [&](Key) { return withPet(owner, petFights, petFar); }, t);
            if (tab.pick([](Key) { return true; }, t) == A)
                held += 0.1f;
        }
        return std::make_pair(tab.empty(), held);
    };
    Presence dead, gone, hidden, off;
    dead.alive = false;
    gone.sameSpace = false;
    gone.distance = 9000.f;
    hidden.visible = false;
    off.exists = false;
    // Unseen, with a creature that strikes: no reset, no healing, and the creature is fought back.
    const auto with = run(hidden, true, 30.f);
    CHECK(!with.first);
    CHECK(with.second > 29.f);
    CHECK(run(hidden, false, 30.f).first); // alone: dropped as ever
    // Dead, in another room, out of the game: dropped at once as ever, whatever the creature does (it may be a quest's).
    for (const Presence& p : { dead, gone, off })
    {
        CHECK(run(p, true, 0.05f).first);
        CHECK(run(p, false, 0.05f).first);
    }
    // With summons alone beside them the fight goes on for the dead and for who is through a door, as for the unseen; not for who is out of the game.
    for (const Presence& p : { dead, gone })
    {
        const auto on = run(onlySummons(p, true), true, 30.f);
        CHECK(!on.first && on.second > 29.f);
        CHECK(run(onlySummons(p, true), true, 30.f, 0.f).first); // no blow falls: forgotten after ten seconds
        CHECK(run(onlySummons(p, false), true, 0.05f).first); // somebody a quest may need is in it
    }
    CHECK(run(onlySummons(off, true), true, 0.05f).first);
    CHECK(onlySummons(near0(), true).visible); // here and well: nothing changes
    // Stuck behind a wall, nobody strikes: the actor forgets and resets, it is not held for ever.
    const auto stuck = run(hidden, true, 30.f, 0.f);
    CHECK(stuck.first);
    CHECK(stuck.second > 9.f && stuck.second < 10.5f);
    CHECK(run(hidden, true, 30.f, 0.f, 5000.f).first); // nor farther off than the leash
    // The actor's own blows count as well (it shoots at a creature that cannot get at it).
    {
        Table tab;
        tab.hit(A, 100.f, t);
        for (int i = 0; i < 300; ++i)
        {
            if (i % 30 == 0)
                tab.noteActs();
            tab.tick(0.1f, [&](Key) { return withPet(hidden, true, 150.f); }, t);
        }
        CHECK(tab.has(A));
        // The creature falls: ten seconds more, as a player alone.
        for (int i = 0; i < 105; ++i)
            tab.tick(0.1f, [&](Key) { return withPet(hidden, false, 0.f); }, t);
        CHECK(tab.empty());
    }
    // Another player who comes while it goes on is fought as ever, and stays when the first side is dropped.
    {
        Table tab;
        tab.hit(A, 100.f, t);
        tab.hit(B, 100.f, t);
        for (int i = 0; i < 150; ++i)
            tab.tick(0.1f, [&](Key k) { return k == A ? withPet(hidden, true, 150.f) : near0(); }, t);
        CHECK(!tab.has(A));
        CHECK(tab.pick([](Key) { return true; }, t) == B);
    }
    // The player and the creature both here: the nearer one keeps the side in range.
    Presence here;
    here.distance = 5000.f;
    CHECK(withPet(here, true, 150.f).distance == 150.f);
    here.distance = 50.f;
    CHECK(withPet(here, true, 150.f).distance == 50.f);
    // Which of the two: the one that can be fought, then the nearer.
    CHECK(betterBody(true, 300.f, false, 50.f));
    CHECK(!betterBody(false, 50.f, true, 300.f));
    CHECK(betterBody(true, 50.f, true, 300.f));
    CHECK(!betterBody(false, 300.f, false, 50.f));
}

int main()
{
    testSpellEndedFight();
    testPetGoesOn();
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
    testReach();
    std::printf("%d checks, %d failed\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
