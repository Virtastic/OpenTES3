// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 880: host test of the REAL getLevelledItem (server/test/levelledreroll880.test.ts cuts it out of
// openmw/apps/openmw/mwmechanics/levelledlist.cpp into roll.inc), over the few engine types it touches.
#include <cstdint>
#include <cstdio>
#include <map>
#include <optional>
#include <ostream>
#include <random>
#include <string>
#include <vector>

namespace ESM
{
    using RefId = std::string;
    struct LevelledListBase
    {
        int mFlags = 0;
        unsigned char mChanceNone = 0;
        RefId mId;
        struct LevelItem { RefId mId; uint16_t mLevel; };
        std::vector<LevelItem> mList;
    };
    struct ItemLevList : LevelledListBase { enum Flags { AllLevels = 2 }; static constexpr int sRecordId = 1; };
    struct CreatureLevList : LevelledListBase { enum Flags { AllLevels = 1 }; static constexpr int sRecordId = 2; };
}
static std::map<std::string, ESM::CreatureLevList> lists;
static std::map<std::string, int> creatures; // id -> level it is meant for
namespace Misc::Rng
{
    using Generator = std::mt19937;
    int roll0to99(Generator& g) { return int(g() % 100); }
    int rollDice(size_t n, Generator& g) { return int(g() % n); }
}
namespace MWWorld
{
    template <class T> struct LiveRef { const T* mBase = nullptr; };
    struct Stats { int getLevel() const { return 1; } };
    struct Ptr
    {
        std::string id;
        const Ptr& getClass() const { return *this; }
        Stats getCreatureStats(const Ptr&) const { return {}; }
        int getType() const { return lists.count(id) ? ESM::CreatureLevList::sRecordId : 3; }
        template <class T> const LiveRef<T>* get() const
        {
            static LiveRef<T> r;
            if constexpr (std::is_same_v<T, ESM::CreatureLevList>) r.mBase = &lists.at(id);
            return &r;
        }
    };
    struct Store { bool find(const std::string& id) const { return lists.count(id) || creatures.count(id); } };
    struct ManualRef { Ptr p; ManualRef(const Store&, const std::string& id, int) : p{ id } {} const Ptr& getPtr() const { return p; } };
}
namespace MWBase
{
    struct Environment { static Environment& get() { static Environment e; return e; } MWWorld::Store* getESMStore() { static MWWorld::Store s; return &s; } };
}
namespace Debug { enum Level { Warning }; }
struct Log { explicit Log(Debug::Level) {} template <class T> Log& operator<<(const T&) { return *this; } };

namespace MWMechanics
{
    MWWorld::Ptr getPlayer() { return {}; }
    ESM::RefId getLevelledItem(const ESM::LevelledListBase* levItem, bool creature, Misc::Rng::Generator& prng,
        std::optional<int> level = {}, bool certain = false);
#include "roll.inc"
}

static int failures = 0;
static void check(const char* what, bool ok) { std::printf("%s %s\n", ok ? "ok  " : "FAIL", what); if (!ok) ++failures; }

int main()
{
    std::mt19937 g(880);
    creatures = { { "mudcrab", 1 }, { "cliff racer", 1 }, { "nix-hound", 4 }, { "kagouti", 9 } };
    auto mk = [](std::string id, unsigned char none, std::vector<ESM::LevelledListBase::LevelItem> e) {
        ESM::CreatureLevList l; l.mId = id; l.mChanceNone = none; l.mFlags = 0; l.mList = std::move(e); lists[id] = l; };
    mk("racers", 75, { { "cliff racer", 1 } });
    mk("strong", 0, { { "nix-hound", 4 }, { "kagouti", 9 } });
    mk("nested", 50, { { "racers", 1 }, { "strong", 1 } });
    mk("nobody", 0, {});
    using MWMechanics::getLevelledItem;

    int empty = 0;
    for (int i = 0; i < 4000; ++i) if (getLevelledItem(&lists["racers"], true, g, 5).empty()) ++empty;
    check("a cell load rolls as the content says: three racers in four stay away", empty > 2850 && empty < 3150);

    int none = 0;
    for (int i = 0; i < 4000; ++i) if (getLevelledItem(&lists["racers"], true, g, 5, true).empty()) ++none;
    check("the spot of a killed creature is never rolled empty", none == 0);

    none = 0;
    for (int i = 0; i < 4000; ++i) if (getLevelledItem(&lists["nested"], true, g, 1, true).empty()) ++none;
    check("nor through a list inside the list", none == 0);

    check("a list with nothing for this level: empty at a cell load", getLevelledItem(&lists["strong"], true, g, 1).empty());
    bool weakest = true;
    for (int i = 0; i < 200; ++i) weakest &= getLevelledItem(&lists["strong"], true, g, 1, true) == "nix-hound";
    check("... and the weakest it has where one was killed", weakest);
    check("the level still decides where it can", getLevelledItem(&lists["strong"], true, g, 12, true) == "kagouti");
    check("a list with no entries stays empty", getLevelledItem(&lists["nobody"], true, g, 5, true).empty());

    // A place nobody lets the sim peer unload: 100 spots, killed off and rolled again twelve times.
    auto left = [&](bool certain) {
        int alive = 100;
        for (int round = 0; round < 12; ++round)
        {
            int back = 0;
            for (int i = 0; i < alive; ++i) if (!getLevelledItem(&lists["racers"], true, g, 5, certain).empty()) ++back;
            alive = back;
        }
        return alive;
    };
    check("a busy place died out with the old roll", left(false) == 0);
    check("a busy place keeps its creatures", left(true) == 100);
    std::printf("%d failure(s)\n", failures);
    return failures ? 1 : 0;
}
