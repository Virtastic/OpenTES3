// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1465: host test of the REAL Actors::notifyDied, countDeaths, clear (mwmechanics/actors.cpp) and setDeaths
// (actors.hpp), cut by server/test/killcount1465.test.ts.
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

namespace ESM { using RefId = std::string; }
struct CreatureStats { int died = 0; void notifyDied() { ++died; } };
namespace MWWorld
{
    struct Ptr
    {
        ESM::RefId id;
        CreatureStats* stats;
        const Ptr& getClass() const { return *this; }
        CreatureStats& getCreatureStats(const Ptr& p) const { return *p.stats; }
        const Ptr& getCellRef() const { return *this; }
        const ESM::RefId& getRefId() const { return id; }
    };
}
struct Environment
{
    static Environment& get() { static Environment e; return e; }
    Environment* getLuaManager() { return this; }
    void actorDied(const MWWorld::Ptr&) {}
};
namespace MWBase { using ::Environment; }

struct AvatarIndex { void listChanged() {} };
struct Actors
{
    void notifyDied(const MWWorld::Ptr& actor);
    int countDeaths(const ESM::RefId& id) const;
    void clear();
#include "setdeaths.inc"
    std::map<int, int> mIndex;
    std::list<int> mActors;
    AvatarIndex mAvatarIndex;
#include "members.inc"
};
#include "actors.inc"

int main()
{
    CreatureStats s;
    const MWWorld::Ptr wolf{ "bm_werewolf_skaal2a", &s }, lich{ "lich_profane_unique", &s }, rat{ "rat", &s };
    Actors a;
    // The server's count comes with the death, the end of the fall some seconds later: OnDeath reads 1 from that frame.
    a.setDeaths(wolf.id, 1);
    a.notifyDied(wolf);
    check("OnDeath is raised", s.died, 1);
    check("one of the two werewolves of the Skaal village", a.countDeaths(wolf.id), 1);
    a.setDeaths(wolf.id, 2);
    a.notifyDied(wolf);
    check("both", a.countDeaths(wolf.id), 2);
    a.setDeaths(lich.id, 4);
    a.notifyDied(lich);
    check("four of the five Profane", a.countDeaths(lich.id), 4);
    // A fall that ends before the server's word.
    a.notifyDied(rat);
    check("nobody has counted it yet: the engine does", a.countDeaths(rat.id), 1);
    a.setDeaths(rat.id, 1);
    check("the server's word", a.countDeaths(rat.id), 1);
    a.clear();
    a.notifyDied(wolf);
    check("another game: the engine counts by itself", a.countDeaths(wolf.id), 1);
    std::cout << failures << " failure(s)\n";
    return failures ? 1 : 0;
}
