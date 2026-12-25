// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1465: host test of the REAL Actors::notifyDied, resurrect, countDeaths, clear (mwmechanics/actors.cpp), setDeaths
// and deathCounted (actors.hpp), cut by server/test/killcount1465.test.ts.
#include <iostream>
#include <list>
#include <map>
#include <set>
#include <string>

static int failures = 0;
static void check(const std::string& what, int got, int want)
{
    std::cout << (got == want ? "ok   " : "FAIL ") << what << ": " << got << " (wanted " << want << ")\n";
    failures += got == want ? 0 : 1;
}

namespace ESM { using RefId = std::string; using RefNum = int; }
struct CreatureStats { int died = 0; void notifyDied() { ++died; } };
namespace MWWorld
{
    struct Ptr
    {
        ESM::RefId id;
        CreatureStats* stats;
        ESM::RefNum mRef;
        const Ptr& getClass() const { return *this; }
        CreatureStats& getCreatureStats(const Ptr& p) const { return *p.stats; }
        const Ptr& getCellRef() const { return *this; }
        const ESM::RefId& getRefId() const { return id; }
        ESM::RefNum getRefNum() const { return mRef; }
    };
}
struct Environment
{
    static Environment& get() { static Environment e; return e; }
    Environment* getLuaManager() { return this; }
    void actorDied(const MWWorld::Ptr&) {}
    Environment* getWorld() { return this; }
    void enableActorCollision(const MWWorld::Ptr&, bool) {}
};
namespace MWBase { using ::Environment; }

struct AvatarIndex { void listChanged() {} };
struct Scene // an Actor and its CharacterController
{
    MWWorld::Ptr p;
    Scene& getCharacterController() { return *this; }
    bool isDead() const { return true; }
    void resurrect() {}
    const MWWorld::Ptr& getPtr() const { return p; }
};
struct Actors
{
    void notifyDied(const MWWorld::Ptr& actor);
    void resurrect(const MWWorld::Ptr& ptr);
    int countDeaths(const ESM::RefId& id) const;
    void clear();
#include "setdeaths.inc"
    std::map<int, Scene*> mIndex;
    std::list<int> mActors;
    AvatarIndex mAvatarIndex;
#include "members.inc"
};
#include "actors.inc"

int main()
{
    CreatureStats s;
    const std::string W = "bm_werewolf_skaal2a";
    const MWWorld::Ptr one{ W, &s, 1 }, two{ W, &s, 2 }, lich{ "lich_profane_unique", &s, 3 }, rat{ "rat", &s, 4 };
    Actors a;
    // The server's number comes with the death and names the body; the end of the fall is some seconds later, and OnDeath
    // reads 1 from that frame.
    a.setDeaths(W, 1);
    a.deathCounted(1);
    a.notifyDied(one);
    check("OnDeath is raised", s.died, 1);
    check("one of the two werewolves of the Skaal village", a.countDeaths(W), 1);
    a.setDeaths(W, 2);
    a.deathCounted(2);
    a.notifyDied(two);
    check("both", a.countDeaths(W), 2);
    a.setDeaths(lich.id, 4);
    a.deathCounted(3);
    a.notifyDied(lich);
    check("four of the five Profane", a.countDeaths(lich.id), 4);

    // The other way round: OnDeath is read once, so the last one's number must not be missing in that frame.
    Actors late;
    late.setDeaths(W, 1);
    late.deathCounted(1);
    late.notifyDied(one);
    late.notifyDied(two); // its number is still on the way
    check("the second fall ends before its number is here", late.countDeaths(W), 2);
    late.setDeaths(W, 2);
    check("and the number changes nothing", late.countDeaths(W), 2);

    // Both numbers come before either fall ends.
    Actors both;
    both.setDeaths(W, 1);
    both.deathCounted(1);
    both.setDeaths(W, 2);
    both.deathCounted(2);
    both.notifyDied(one);
    both.notifyDied(two);
    check("two that die close together", both.countDeaths(W), 2);

    // A death the server never hears of (a script of the page kills), for a record it has counted before.
    a.notifyDied(rat);
    check("nobody has counted it: the engine does", a.countDeaths(rat.id), 1);
    a.setDeaths(rat.id, 1);
    a.notifyDied(rat);
    check("a second one, of a record with a number", a.countDeaths(rat.id), 2);

    // Stood up in the middle of its fall: its next death is another one.
    a.setDeaths(lich.id, 5);
    a.deathCounted(3);
    a.resurrect(lich);
    a.notifyDied(lich);
    check("it dies once more", a.countDeaths(lich.id), 6);
    a.deathCounted(1);
    a.clear();
    a.notifyDied(one);
    check("another game: the engine counts by itself", a.countDeaths(W), 1);
    std::cout << failures << " failure(s)\n";
    return failures ? 1 : 0;
}
