// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 882: host test of the REAL corpse clearing and revive (server/test/clearedrevive882.test.ts cuts
// clearCorpse out of mwworld/cellstore.cpp, World::deleteObject/undeleteObject out of mwworld/worldimp.cpp and the
// revive step out of mwmp/luabindings.cpp), over the few engine types they touch.
#include <cstdio>
#include <iostream>
#include <set>
#include <stdexcept>
#include <string>

struct RefIdT { std::string s; std::string serializeText() const { return s; } bool empty() const { return s.empty(); } };
namespace ESM { using RefId = RefIdT; struct GameSetting {}; }
namespace Debug { enum Level { Info, Warning }; }
struct Log { explicit Log(Debug::Level) {} template <class T> Log& operator<<(const T&) { return *this; } };

struct CellStore {};
namespace MWWorld { struct Ptr; }
namespace MWMP { inline bool isSimPeer() { return false; } } // a player's own engine
struct ActiveSpellsT { void unloadActor(const MWWorld::Ptr&) {} }; // finding 3849: the simulator's side of deleteObject
struct CreatureStats
{
    bool dead = false, animDone = false;
    double died = 0;
    bool isDead() const { return dead; }
    bool isDeathAnimationFinished() const { return animDone; }
    double getTimeOfDeath() const { return died; }
    ActiveSpellsT getActiveSpells() const { return {}; }
};
struct Body
{
    int count = 1;
    bool content = true, enabled = true, persistent = false;
    RefIdT id{ "melar baram" }, script{ "a script" };
    CreatureStats stats;
    CellStore* cell = nullptr;
    int inScene = 0, scripts = 0; // how many times the scene and the local scripts hold it
    bool isDeleted() const { return count == 0; }
};
namespace MWWorld
{
    using ::CellStore;
    struct Ptr
    {
        Body* mRef = nullptr;
        bool operator==(const Ptr& o) const { return mRef == o.mRef; }
        const void* getContainerStore() const { return nullptr; }
        bool isInCell() const { return mRef->cell != nullptr; }
        CellStore* getCell() const { return mRef->cell; }
        struct CellRefT
        {
            Body* b;
            void setCount(int n) const { b->count = n; }
            int getCount() const { return b->count; }
            bool hasContentFile() const { return b->content; }
            RefIdT getRefId() const { return b->id; }
        };
        CellRefT getCellRef() const { return { mRef }; }
        struct RefDataT { Body* b; bool isEnabled() const { return b->enabled; } const void* getCustomData() const { return b; } };
        RefDataT getRefData() const { return { mRef }; }
        struct ClassT
        {
            CreatureStats& getCreatureStats(const Ptr& p) const { return p.mRef->stats; }
            bool isActor() const { return true; }
            bool isPersistent(const Ptr& p) const { return p.mRef->persistent; }
            const RefIdT& getScript(const Ptr& p) const { return p.mRef->script; }
        };
        ClassT getClass() const { return {}; }
    };
    struct FloatT { double getFloat() const { return 72.0; } };
    struct GmstT { FloatT v; const FloatT* operator->() const { return &v; } };
    struct SettingT { FloatT holder; struct V { FloatT f; double getFloat() const { return f.getFloat(); } }; const V* operator->() const { static V v; return &v; } };
    struct Found { struct Val { double getFloat() const { return 72.0; } } mValue; };
    struct ESMStore
    {
        struct Gs { const Found* find(const char*) const { static Found f; return &f; } };
        template <class T> Gs get() const { return {}; }
    };
}
using MWWorld::Ptr;

struct SceneT
{
    std::set<CellStore*> active;
    const std::set<CellStore*>& getActiveCells() const { return active; }
    void addObjectToScene(const Ptr& p) { ++p.mRef->inScene; }
    void removeObjectFromScene(const Ptr& p) { if (p.mRef->inScene > 0) --p.mRef->inScene; }
};
struct LocalScriptsT
{
    void add(const RefIdT&, const Ptr& p) { ++p.mRef->scripts; }
    void remove(const Ptr& p) { p.mRef->scripts = 0; }
};
struct World
{
    SceneT* mWorldScene = new SceneT;
    LocalScriptsT mLocalScripts;
    double now = 0;
    double getTimeStamp() const { return now; }
    Ptr getPlayerPtr() const { return {}; }
    void removeContainerScripts(const Ptr&) {}
    void addContainerScripts(const Ptr&, CellStore*) {}
    void deleteObject(const Ptr& ptr);
    void undeleteObject(const Ptr& ptr);
};
struct MechanicsManager
{
    void resurrect(const Ptr& p) { if (p.mRef->stats.dead) { p.mRef->stats.dead = false; p.mRef->stats.animDone = false; } }
};
namespace MWBase
{
    struct Environment
    {
        World w;
        MechanicsManager m;
        static Environment& get() { static Environment e; return e; }
        World* getWorld() { return &w; }
        MechanicsManager* getMechanicsManager() { return &m; }
    };
}
#include "world.inc" // World::deleteObject, World::undeleteObject
namespace MWMechanics { using ::CreatureStats; }
namespace MWWorld
{
#include "clear.inc" // clearCorpse
}
#include "revive.inc" // reviveBody

static int failures = 0;
static void check(const char* what, bool ok)
{
    std::printf("%s %s\n", ok ? "ok  " : "FAIL", what);
    failures += ok ? 0 : 1;
}

int main()
{
    World& w = *MWBase::Environment::get().getWorld();
    CellStore cave;
    const auto fallen = [&] {
        Body b;
        b.cell = &cave;
        b.stats.dead = b.stats.animDone = true;
        b.stats.died = 0;
        b.inScene = b.scripts = 1;
        return b;
    };
    const MWWorld::ESMStore store;
    w.mWorldScene->active = { &cave };

    // The player comes back 80 hours by their own clock (a rest moves it): the engine clears the body.
    w.now = 80;
    Body a = fallen();
    MWWorld::clearCorpse({ &a }, store);
    check("the engine clears a body 72 hours old when its cell loads (vanilla)", a.count == 0 && a.inScene == 0);
    // Later the world forgets the death and says: stand up.
    reviveBody({ &a }, a.isDeleted());
    check("a cleared body the world stands up again is there: alive, in the world, once", !a.stats.dead && a.count == 1 && a.inScene == 1);
    check("...with its script running once", a.scripts == 1);

    Body away = fallen();
    MWWorld::clearCorpse({ &away }, store);
    w.mWorldScene->active.clear();
    reviveBody({ &away }, away.isDeleted());
    check("...also while its cell is not loaded: the next load inserts it", !away.stats.dead && away.count == 1 && away.inScene == 0);
    w.mWorldScene->active = { &cave };

    Body corpse = fallen();
    reviveBody({ &corpse }, corpse.isDeleted());
    check("a body still lying there is stood up as before, never inserted twice", !corpse.stats.dead && corpse.count == 1 && corpse.inScene == 1 && corpse.scripts == 1);

    // count 0 is also a Lua teleport under way (objectbindings.cpp): not a cleared body.
    Body moving = fallen();
    const bool before = moving.isDeleted();
    moving.count = 0; // teleport called after the revive was asked for, its action not run yet
    reviveBody({ &moving }, before);
    check("a body on its way through a teleport is left to the teleport", moving.count == 0 && moving.inScene == 1);

    Body gone = fallen(); // a living actor a script deleted
    gone.stats.dead = false;
    gone.count = gone.inScene = 0;
    reviveBody({ &gone }, gone.isDeleted());
    check("a living actor a script deleted stays deleted", gone.count == 0 && gone.inScene == 0);

    std::printf("%d failure(s)\n", failures);
    return failures == 0 ? 0 : 1;
}
