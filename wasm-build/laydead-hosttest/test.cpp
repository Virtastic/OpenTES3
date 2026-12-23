// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2679: host test of the REAL CharacterController::kill (mwmechanics/character.cpp) and
// Actors::killDeadActors (mwmechanics/actors.cpp), cut by server/test/laydead2679.test.ts.
#include <iostream>
#include <map>
#include <set>
#include <string>
#include <vector>

static std::vector<std::string> happened; // what a player sees and hears
static int failures = 0;
static void check(const std::string& what, bool ok)
{
    std::cout << (ok ? "ok   " : "FAIL ") << what << "\n";
    failures += ok ? 0 : 1;
}

namespace ESM
{
    struct RefId { std::string s; static RefId stringRefId(const char* v) { return { v }; } };
    struct Creature { static constexpr int sRecordId = 1; };
    struct MagicEffect { static constexpr int Vampirism = 0; };
    struct Weapon { static constexpr int None = 0; };
}
struct Magnitude { float getMagnitude() const { return 0.f; } };
struct EffectKey { EffectKey(int) {} };
struct MagicEffects { Magnitude getOrDefault(int) const { return {}; } void add(EffectKey, float) {} };
struct CreatureStats;
struct Body;
namespace MWWorld
{
    struct Ptr
    {
        Body* b = nullptr;
        Body* mRef = nullptr;
        bool operator==(const Ptr& o) const { return b == o.b; }
        struct Class
        {
            CreatureStats& getCreatureStats(const Ptr& p) const;
            bool isEssential(const Ptr&) const { return true; }
        };
        const Class& getClass() const { static const Class c; return c; }
        int getType() const { return ESM::Creature::sRecordId; }
        struct Ref { int getRefNum() const { return 1; } };
        Ref getCellRef() const { return {}; }
    };
    using Class = Ptr::Class;
}
struct ActiveSpells { void clear(const MWWorld::Ptr&) {} };
struct CreatureStats
{
    bool dead = false, finished = false;
    ActiveSpells spells;
    MagicEffects effects;
    bool isDead() const { return dead; }
    bool isDeathAnimationFinished() const { return finished; }
    void setDeathAnimationFinished(bool v) { finished = v; }
    ActiveSpells& getActiveSpells() { return spells; }
    MagicEffects& getMagicEffects() { return effects; }
};
struct Body { CreatureStats stats; };
CreatureStats& MWWorld::Ptr::Class::getCreatureStats(const Ptr& p) const { return p.b->stats; }
namespace MWMechanics { using ::CreatureStats; }

struct Environment
{
    static Environment& get() { static Environment e; return e; }
    Environment* getWorld() { return this; }
    Environment* getDialogueManager() { return this; }
    Environment* getWindowManager() { return this; }
    Environment* getStateManager() { return this; }
    void removeActorPath(const MWWorld::Ptr&) {}
    void say(const MWWorld::Ptr&, const ESM::RefId& what) { happened.push_back("says " + what.s); }
    void messageBox(const char* what) { happened.push_back(what); }
    void askLoadRecent() {}
    void enableActorCollision(const MWWorld::Ptr&, bool on) { happened.push_back(on ? "solid" : "not solid"); }
};
namespace MWBase { using ::Environment; }

enum CharacterState { CharState_None, CharState_Death1 };
struct CharacterController
{
    enum KillResult
    {
        Result_DeathAnimStarted,
        Result_DeathAnimPlaying,
        Result_DeathAnimJustFinished,
        Result_DeathAnimFinished
    };
    MWWorld::Ptr mPtr;
    CharacterState mDeathState = CharState_None;
    std::string mCurrentDeath;
    bool falling = false;
    int mWeaponType = 1;
    bool isDead() const { return mDeathState != CharState_None; }
    void resetCurrentDeathState()
    {
        mDeathState = CharState_None;
        falling = false;
        happened.push_back("gets up");
    }
    void resurrect();
    void playRandomDeath(float startpoint = 0.f)
    {
        mDeathState = CharState_Death1;
        falling = startpoint < 1.f;
        happened.push_back(falling ? "falls" : "lies");
    }
    void resetCurrentIdleState() {}
    bool isAnimPlaying(const std::string&) const { return falling; }
    KillResult kill();
};
#include "kill.inc"

struct Actor
{
    MWWorld::Ptr ptr;
    CharacterController ctrl;
    bool isInvalid() const { return false; }
    const MWWorld::Ptr& getPtr() const { return ptr; }
    CharacterController& getCharacterController() { return ctrl; }
};
struct Actors
{
    std::vector<Actor> mActors;
    std::map<Body*, std::vector<Actor>::iterator> mIndex;
    void resurrect(const MWWorld::Ptr&);
    std::set<int> mCountedBodies; // finding 1465
    int died = 0;
    MWWorld::Ptr getPlayer() const { return {}; }
    void soulTrap(const MWWorld::Ptr&) {}
    void notifyDied(const MWWorld::Ptr&) { ++died; }
    void purgeSpellEffects(int) {}
    void killDeadActors();
};
#include "actors.inc"

int main()
{
    const auto run = [](bool before) {
        happened.clear();
        Body body;
        body.stats.dead = true;
        body.stats.finished = before; // what mp.layDead sets
        Actors all;
        Actor a;
        a.ptr.b = a.ctrl.mPtr.b = &body;
        all.mActors.push_back(a);
        all.killDeadActors();
        all.killDeadActors();
        all.mActors[0].ctrl.falling = false; // a fall comes to its end
        all.killDeadActors();
        all.killDeadActors();
        std::string s;
        for (const std::string& h : happened)
            s += (s.empty() ? "" : ", ") + h;
        return s + " | died " + std::to_string(all.died);
    };
    const std::string old = run(true), now = run(false);
    check("dead before we came: lies there, silent, no message, nobody bumps into it: " + old,
        old == "lies, not solid | died 1");
    check("control: a death now falls, cries out and is told as ever: " + now,
        now == "falls, says hit, #{sKilledEssential}, not solid | died 1");
    // OT3-2718: a friend laid down dead is stood up again as one who fell, and the next death is an ordinary one.
    const auto raised = [](bool before) {
        happened.clear();
        Body body;
        body.stats.dead = true;
        body.stats.finished = before;
        Actors all;
        Actor a;
        a.ptr.b = a.ptr.mRef = a.ctrl.mPtr.b = &body;
        all.mActors.push_back(a);
        all.mIndex[&body] = all.mActors.begin();
        all.killDeadActors();
        all.mActors[0].ctrl.falling = false;
        all.killDeadActors();
        body.stats.dead = body.stats.finished = false; // CreatureStats::resurrect
        happened.clear();
        all.mCountedBodies.insert(1);
        all.resurrect(a.ptr);
        if (!all.mCountedBodies.empty())
            happened.push_back("its next death is not counted"); // finding 1465
        body.stats.dead = true;
        all.killDeadActors();
        std::string s;
        for (const std::string& h : happened)
            s += (s.empty() ? "" : ", ") + h;
        return s;
    };
    const std::string laid = raised(true), fell = raised(false);
    check("laid down, stood up, killed: solid again, on their feet, and this time they fall: " + laid,
        laid == "solid, gets up, falls, says hit, #{sKilledEssential}");
    check("the same as after a death we saw: " + fell, laid == fell);
    std::cout << failures << " failure(s)\n";
    return failures ? 1 : 0;
}
