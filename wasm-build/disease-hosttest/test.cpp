// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 434: the REAL mwmechanics/disease.hpp, compiled against the few engine types it uses.
// server/test/avatardisease.test.ts copies it beside empty stand-ins for its includes and runs this.
#include <map>
#include <string>
#include <vector>

namespace ESM
{
    struct MagicEffect { enum E { ResistCorprusDisease, WeaknessToCorprusDisease, ResistCommonDisease, WeaknessToCommonDisease, ResistBlightDisease, WeaknessToBlightDisease }; };
    struct Spell { enum T { ST_Spell, ST_Ability, ST_Blight, ST_Disease }; struct { T mType; } mData; std::string mId, mName; bool mCorprus = false; };
    struct Variant { float getFloat() const { return 2.5f; } std::string getString() const { return "caught %s"; } }; // retail fDiseaseXferChance
    struct GameSetting { Variant mValue; };
}
namespace MWMechanics
{
    struct EffectParam { float getMagnitude() const { return 0.f; } };
    struct MagicEffects { EffectParam getOrDefault(int) const { return {}; } };
    struct Spells
    {
        std::vector<const ESM::Spell*> mList;
        std::vector<const ESM::Spell*> mRecord; // finding 2149: spelllist.cpp keeps the record's own list
        auto begin() const { return mList.begin(); }
        auto end() const { return mList.end(); }
        bool hasSpell(const std::string& id) const { for (auto s : mList) if (s->mId == id) return true; return false; }
        void add(const ESM::Spell* s, bool modifyBase = true) // spells.cpp, SpellList::add
        {
            if (modifyBase)
            {
                for (auto r : mRecord) if (r == s) return;
                mRecord.push_back(s);
            }
            mList.push_back(s);
        }
        static bool hasCorprusEffect(const ESM::Spell* s) { return s->mCorprus; }
    };
    struct ActiveSpells { template <class P> void addSpell(const ESM::Spell*, const P&, bool) {} };
    struct CreatureStats
    {
        Spells mSpells; ActiveSpells mActive; MagicEffects mEffects;
        Spells& getSpells() { return mSpells; }
        ActiveSpells& getActiveSpells() { return mActive; }
        MagicEffects& getMagicEffects() { return mEffects; }
    };
}
namespace MWWorld
{
    struct Body { bool avatar = false; MWMechanics::CreatureStats stats; };
    struct Ptr;
    struct Class { bool isActor() const { return true; } MWMechanics::CreatureStats& getCreatureStats(const Ptr&) const; };
    struct Ptr { Body* b = nullptr; const Class& getClass() const { static Class c; return c; } bool operator==(const Ptr& o) const { return b == o.b; } bool operator!=(const Ptr& o) const { return b != o.b; } };
    inline MWMechanics::CreatureStats& Class::getCreatureStats(const Ptr& p) const { return p.b->stats; }
    struct Store { ESM::GameSetting mSetting; const ESM::GameSetting* find(const char*) const { return &mSetting; } };
    struct ESMStore { Store mStore; template <class T> const Store& get() const { return mStore; } };
}
namespace MWBase
{
    struct World { int mPrng = 0; int& getPrng() { return mPrng; } void applyLoopingParticles(const MWWorld::Ptr&) {} };
    struct WindowManager { int mBoxes = 0; void messageBox(const std::string&) { ++mBoxes; } };
    struct Environment
    {
        World mWorld; WindowManager mWindows; MWWorld::ESMStore mStore;
        static Environment& get() { static Environment e; return e; }
        World* getWorld() { return &mWorld; }
        WindowManager* getWindowManager() { return &mWindows; }
        MWWorld::ESMStore* getESMStore() { return &mStore; }
    };
}
namespace Misc
{
    struct Rng { static int rollDice(int sides, int& prng) { return prng++ % sides; } }; // every face once per 10000 blows
    struct StringUtils { static std::string format(const std::string& f, const std::string& s) { return f + s; } };
}
namespace MWMechanics
{
    inline MWWorld::Body gPlayer; // on the sim peer: its unused stand-in player
    inline MWWorld::Ptr getPlayer() { return { &gPlayer }; }
    inline bool isPlayerOrAvatar(const MWWorld::Ptr& p) { return p == getPlayer() || p.b->avatar; } // actorutil.cpp
}

#include "mwmechanics/disease.hpp"

#include <cstdio>

int main()
{
    int failures = 0;
    const auto check = [&](const char* what, bool ok) { std::printf("%s %s\n", ok ? "ok  " : "FAIL", what); failures += !ok; };
    ESM::Spell ataxia; ataxia.mData.mType = ESM::Spell::ST_Disease; ataxia.mId = ataxia.mName = "ataxia";
    ESM::Spell corprus = ataxia; corprus.mId = corprus.mName = "corprus"; corprus.mCorprus = true;
    // How many of the two diseases `victim` holds after 20000 landed blows by `carrier`.
    const auto caught = [&](MWWorld::Body& victim, MWWorld::Body& carrier) {
        for (int i = 0; i < 20000; ++i) MWMechanics::diseaseContact(MWWorld::Ptr{ &victim }, MWWorld::Ptr{ &carrier });
        return static_cast<int>(victim.stats.mSpells.mList.size());
    };
    const auto sick = [&](bool avatar) { MWWorld::Body b; b.avatar = avatar; b.stats.mSpells.mList = { &ataxia, &corprus }; return b; };
    { MWWorld::Body npc, a = sick(true); check("an NPC a sick player fights catches nothing from them", caught(npc, a) == 0); }
    { MWWorld::Body f, a = sick(true); f.avatar = true; check("a friend's avatar catches nothing from a sick player's blows", caught(f, a) == 0); }
    { MWWorld::Body npc; MWMechanics::gPlayer = sick(false); check("control: nor from the single player (vanilla)", caught(npc, MWMechanics::gPlayer) == 0); }
    { MWWorld::Body a, rat = sick(false); a.avatar = true; check("control: a player's avatar still catches from a sick creature", caught(a, rat) == 2); }
    { MWWorld::Body npc, rat = sick(false); check("control: an NPC still catches from a sick creature", caught(npc, rat) == 2); }
    {
        // Finding 2149: a shrine's cure is the page's; here only the body loses the disease (spells:remove, modifyBase false).
        MWWorld::Body a, rat = sick(false); a.avatar = true;
        const int first = caught(a, rat);
        a.stats.mSpells.mList.clear();
        check("finding 2149: cured at a shrine, a player can catch the same disease again", first == 2 && caught(a, rat) == 2);
    }
    std::printf("%d failure(s)\n", failures);
    return failures != 0;
}
