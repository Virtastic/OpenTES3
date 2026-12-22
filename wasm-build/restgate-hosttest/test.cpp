// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1292 and 1293: host test of the REAL Actors::getEnemiesNearby (mwmechanics/actors.cpp) and
// WaitDialog::startWaiting's first lines (mwgui/waitdialog.cpp), cut by server/test/restgate1292.test.ts.
#include <iostream>
#include <memory>
#include <set>
#include <string>
#include <vector>

namespace osg { struct Vec3f {}; }
struct Body;
namespace MWWorld
{
    struct Ptr
    {
        Body* b = nullptr;
        bool operator==(const Ptr& o) const { return b == o.b; }
        bool operator<(const Ptr& o) const { return b < o.b; }
        bool isEmpty() const { return b == nullptr; }
        struct Ref { Body* b; int getRefNum() const; };
        Ref getCellRef() const { return { b }; }
        struct Data { struct Pos { osg::Vec3f asVec3() const { return {}; } }; Pos getPosition() const { return {}; } };
        Data getRefData() const { return {}; }
        struct Class;
        const Class& getClass() const;
    };
}
struct Package
{
    MWWorld::Ptr target;
    bool sides = true;
    bool sideWithTarget() const { return sides; }
    MWWorld::Ptr getTarget() const { return target; }
};
struct AiSequence
{
    std::vector<std::shared_ptr<Package>> packages;
    std::set<MWWorld::Ptr> foes;
    bool isInCombat(const MWWorld::Ptr& p) const { return foes.count(p) > 0; }
    auto begin() const { return packages.begin(); }
    auto end() const { return packages.end(); }
};
struct CreatureStats
{
    AiSequence ai;
    bool dead = false;
    bool isDead() const { return dead; }
    const AiSequence& getAiSequence() const { return ai; }
};
struct Body { int ref = 0; int fight = 0; CreatureStats stats; };
int MWWorld::Ptr::Ref::getRefNum() const { return b->ref; }
struct MWWorld::Ptr::Class
{
    const CreatureStats& getCreatureStats(const Ptr& p) const { return p.b->stats; }
    bool isPureWaterCreature(const Ptr&) const { return false; }
};
const MWWorld::Ptr::Class& MWWorld::Ptr::getClass() const { static Class c; return c; }

static bool sClient = true;
static std::set<int> sPlayers; // the copies of other players
static std::vector<MWWorld::Ptr> sBodies;
namespace MWMP
{
    bool isClient() { return sClient; }
    bool isPlayerPuppet(int ref) { return sPlayers.count(ref) > 0; }
    bool roomsMeet(const MWWorld::Ptr&, const MWWorld::Ptr&) { return true; }
}
namespace MWMechanics
{
    bool isAggressive(const MWWorld::Ptr& a, const MWWorld::Ptr& t) { return a.b->stats.ai.isInCombat(t) || a.b->fight >= 80; }
}
namespace Settings
{
    struct Game { struct { operator float() const { return 7168.f; } } mActorsProcessingRange; };
    Game game() { return {}; }
}
struct Actors
{
    void getObjectsInRange(const osg::Vec3f&, float, std::vector<MWWorld::Ptr>& out) const { out = sBodies; }
    void getActorsFollowing(const MWWorld::Ptr& actor, std::set<MWWorld::Ptr>& out) const
    {
        for (const auto& b : sBodies)
            for (const auto& p : b.b->stats.ai)
                if (p->getTarget() == actor)
                    out.insert(b);
    }
    std::vector<MWWorld::Ptr> getEnemiesNearby(const MWWorld::Ptr& actor) const;
};
#include "enemies.inc"

// ---- the Rest window
static int sRestFlags = 0;
static std::vector<std::string> sSaid;
constexpr int GM_Rest = 1;
namespace MWBase
{
    struct World { enum { Rest_EnemiesAreNearby = 4 }; int canRest() const { return sRestFlags; } };
    struct WindowManager
    {
        void messageBox(const std::string& s) { sSaid.push_back(s); }
        void removeGuiMode(int) { sSaid.push_back("closed"); }
    };
    struct Environment
    {
        static Environment& get() { static Environment e; return e; }
        World* getWorld() { static World w; return &w; }
        WindowManager* getWindowManager() { static WindowManager m; return &m; }
    };
}
struct WaitDialog
{
    bool enemyCameSince();
};
#include "window.inc"

static int failures = 0;
static void check(const char* what, bool ok)
{
    std::cout << (ok ? "ok   " : "FAIL ") << what << '\n';
    failures += ok ? 0 : 1;
}

int main()
{
    Body me{ 1 }, friendBody{ 2 }, bear{ 3, 90 }, myWolf{ 4, 90 }, bandit{ 5, 90 };
    const MWWorld::Ptr player{ &me }, mate{ &friendBody };
    sPlayers = { 2 };
    const auto follows = [](Body& b, const MWWorld::Ptr& who) { b.stats.ai.packages = { std::make_shared<Package>(Package{ who }) }; };
    follows(bear, mate);
    follows(myWolf, player);
    const Actors actors;

    sBodies = { player, mate, { &bear }, { &myWolf } };
    check("a friend's summoned bear and one's own wolf are no enemies", actors.getEnemiesNearby(player).empty());
    sBodies.push_back({ &bandit });
    check("a bandit is", actors.getEnemiesNearby(player) == std::vector<MWWorld::Ptr>{ { &bandit } });
    sBodies = { { &bear } };
    bear.stats.ai.foes = { player };
    check("a friend's bear that fights us (a duel) is", actors.getEnemiesNearby(player).size() == 1);
    bear.stats.ai.foes = { mate };
    check("a companion that has turned on its own master is", actors.getEnemiesNearby(player).size() == 1);
    bear.stats.ai.foes.clear();
    sClient = false;
    check("without a server the original's rule stands", actors.getEnemiesNearby(player).size() == 1);

    WaitDialog window;
    sRestFlags = 4;
    check("single player: the world stood still behind the window, nothing is asked again", !window.enemyCameSince() && sSaid.empty());
    sClient = true;
    check("an enemy that came while the window was open forbids the rest", window.enemyCameSince());
    check("with the original's words, and the window closes", sSaid == std::vector<std::string>{ "#{sNotifyMessage2}", "closed" });
    sRestFlags = 0;
    sSaid.clear();
    check("nobody there: the rest begins", !window.enemyCameSince() && sSaid.empty());
    std::cout << failures << " failure(s)\n";
    return failures ? 1 : 0;
}
