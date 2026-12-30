// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3712: A FRIEND WHO COMES INTO VIEW WAS PUT TOGETHER IN ONE FRAME. Their files were waited for (finding 927), but every mesh
// and texture was read, decoded and handed to the graphics card by the frame that showed them, and each thing they put on
// took off and put on again all that was already on. Now the meshes are made a few a frame before, and the dressing
// is one. mwmp/bodyahead.hpp and the two pieces of the inventory are compiled with the host c++; the rest is read.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const here = existsSync(APP) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = here.skip || spawnSync(CXX, ['--version']).status === 0 ? here : { skip: `no host C++ compiler (${CXX})` };
const read = (p: string) => readFileSync(join(APP, p), 'utf8');
const between = (s: string, a: string, b: string) => { const i = s.indexOf(a); assert.ok(i >= 0, `${a} is not there`); const j = s.indexOf(b, i + a.length); assert.ok(j > i, `${b} does not follow`); return s.slice(i, j); };

function run(code: string, include: string): void {
  const dir = tmpDir('bodyahead3712-');
  try {
    writeFileSync(join(dir, 'd.cpp'), code);
    const built = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', include, '-o', join(dir, 'd'), join(dir, 'd.cpp')], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr.slice(0, 3000));
    const ran = spawnSync(join(dir, 'd'), [], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(ran.status, 0, `${ran.stdout}${ran.stderr}`.slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const CHECK = `
#include <cstdio>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #c); } } while (0)
`;

const AHEAD = `
#include "bodyahead.hpp"
#include <map>
#include <set>
${CHECK}
struct Clock // a clock that only the work moves
{
    using time_point = std::chrono::steady_clock::time_point;
    static inline time_point sNow{};
    static time_point now() { return sNow; }
    static void pass(double ms) { sNow += std::chrono::duration_cast<std::chrono::steady_clock::duration>(std::chrono::duration<double, std::milli>(ms)); }
};
struct Page
{
    MWMP::BodyAhead<int> mBodies;
    std::set<std::string> mCache, mHere;
    double mNow = 100.0, mPiece = 3.0, mWorst = 0.0, mFrameMs = 0.0;
    int mMade = 0;
    bool mCard = true;
    void frame(double s = 0.02) { mNow += s; mWorst = std::max(mWorst, mFrameMs); mFrameMs = 0.0; mBodies.frame(mNow); }
    bool ask(const std::string& who)
    {
        const auto t0 = Clock::now();
        const bool may = mBodies.made(who, mNow, [&] { return mHere.count(who) != 0; },
            [&](const std::string& file) { if (mCache.insert(file).second) { Clock::pass(mPiece); ++mMade; } return mMade; },
            [&](int) { return mCard; }, Clock());
        mFrameMs += std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
        return may;
    }
};
static std::vector<std::string> outfit(const std::string& who, int own, int common)
{
    std::vector<std::string> out;
    for (int i = 0; i < common; ++i) out.push_back("skin" + std::to_string(i));
    for (int i = 0; i < own; ++i) out.push_back(who + std::to_string(i));
    return out;
}
int main()
{
    { // One friend, 25 meshes of 3 ms: 75 ms in one frame before.
        Page p;
        CHECK(p.ask("nobody"));
        p.mBodies.name("7", outfit("7", 15, 10), p.mNow);
        for (int i = 0; i < 20; ++i) { CHECK(!p.ask("7")); p.frame(); }
        CHECK(p.mMade == 0); // nothing is read before it is here: that would stop the game
        p.mHere.insert("7");
        int frames = 0;
        while (!p.ask("7") && frames < 100) { CHECK(!p.ask("7")); p.frame(); ++frames; } // every pose asks too
        CHECK(p.mMade == 25 && frames >= 10 && frames <= 14);
        p.frame();
        CHECK(p.mWorst <= 7.0);
        CHECK(p.ask("7"));
        // Seen again in what is known, or a sword that is known: at once, in the frame that asks.
        p.mBodies.name("7", outfit("7", 15, 10), p.mNow);
        CHECK(p.ask("7") && p.mMade == 25);
        // What was made is let go of by itself.
        CHECK(p.mBodies.size() == 1);
        p.frame(11.0);
        CHECK(p.mBodies.size() == 0 && p.ask("7"));
    }
    { // Ten at once, all files here: never more than a frame's share, one after the other, all of them there in the end.
        Page p;
        for (int i = 0; i < 10; ++i) { const std::string who = std::to_string(i); p.mBodies.name(who, outfit(who, 8, 10), p.mNow); p.mHere.insert(who); }
        std::map<std::string, int> shown;
        int frames = 0;
        for (; shown.size() < 10 && frames < 300; ++frames)
        {
            for (int i = 9; i >= 0; --i) // whatever order they are asked in
                if (const std::string who = std::to_string(i); !shown.count(who) && p.ask(who)) shown[who] = frames;
            p.frame();
        }
        CHECK(shown.size() == 10 && p.mMade == 90 && p.mWorst <= 7.0 && frames <= 60);
        CHECK(shown["0"] < 15 && shown["0"] < shown["9"]); // not all of them at the very end
    }
    { // A slow computer: somebody in a fight is not kept from sight for long.
        Page p;
        p.mPiece = 40.0;
        p.mBodies.name("7", outfit("7", 60, 0), p.mNow); p.mHere.insert("7");
        const double from = p.mNow;
        while (!p.ask("7") && p.mNow < from + 9.0) p.frame(0.1);
        CHECK(p.mNow - from >= 1.9 && p.mNow - from <= 2.15);
        CHECK(p.mWorst <= 40.5);
    }
    { // Ten of them on a slow computer, through one door: the last is not kept from sight longer than the first.
        Page p;
        p.mPiece = 40.0;
        for (int i = 0; i < 10; ++i) { const std::string who = std::to_string(i); p.mBodies.name(who, outfit(who, 15, 10), p.mNow); p.mHere.insert(who); }
        const double from = p.mNow;
        std::set<std::string> shown;
        while (shown.size() < 10 && p.mNow < from + 9.0)
        {
            for (int i = 0; i < 10; ++i)
                if (const std::string who = std::to_string(i); !shown.count(who) && p.ask(who)) shown.insert(who);
            p.frame(0.1);
        }
        CHECK(shown.size() == 10 && p.mNow - from <= 2.3);
        CHECK(p.mWorst <= 40.5);
    }
    { // Long frames get more done: a tenth of the frame, 20 ms at most.
        Page p;
        p.mPiece = 1.0;
        p.mBodies.name("7", outfit("7", 200, 0), p.mNow); p.mHere.insert("7");
        CHECK(!p.ask("7") && p.mMade == 4);
        p.frame(0.1); CHECK(!p.ask("7") && p.mMade >= 14 && p.mMade <= 15);
        p.frame(0.9); CHECK(!p.ask("7") && p.mMade >= 34 && p.mMade <= 36);
    }
    { // The graphics card: waited for, but not for ever.
        Page p;
        p.mCard = false;
        p.mBodies.name("7", outfit("7", 1, 0), p.mNow); p.mHere.insert("7");
        CHECK(!p.ask("7"));
        p.frame(); CHECK(!p.ask("7"));
        p.mCard = true; CHECK(p.ask("7"));
        p.mCard = false;
        p.mBodies.name("8", outfit("8", 1, 0), p.mNow); p.mHere.insert("8");
        CHECK(!p.ask("8"));
        p.frame(0.6); CHECK(p.ask("8"));
    }
    { // The first in the row went away half made, or still waits for files: nobody waits behind them.
        Page p;
        p.mBodies.name("left", outfit("left", 30, 0), p.mNow); p.mHere.insert("left");
        p.mBodies.name("far", outfit("far", 30, 0), p.mNow);
        p.mBodies.name("7", outfit("7", 4, 0), p.mNow); p.mHere.insert("7");
        CHECK(!p.ask("left"));
        p.frame(); CHECK(!p.ask("far") && !p.ask("7"));
        const double from = p.mNow;
        while (!p.ask("7") && p.mNow < from + 9.0) p.frame();
        CHECK(p.mNow - from < 1.3);
    }
    return failed;
}
`;

test('OT3-3712: the meshes of who is about to be shown are made a few a frame, and nobody waits for ever', opts, () => {
  assert.ok(existsSync(join(APP, 'mwmp', 'bodyahead.hpp')), 'mwmp/bodyahead.hpp is not there');
  run(AHEAD, join(APP, 'mwmp'));
});

test('OT3-3712: a dressing is told once, with all of it on, also when it breaks off', opts, () => {
  const held = between(read('mwworld/inventorystore.hpp'), 'template <class Change>', 'void setInvListener(');
  const cpp = read('mwworld/inventorystore.cpp');
  const tell = (between(cpp, 'void MWWorld::InventoryStore::releaseUpdates()', '\n}\n') + '\n}\n' + between(cpp, 'void MWWorld::InventoryStore::fireEquipmentChangedEvent()', '\n}\n') + '\n}\n').replaceAll('MWWorld::InventoryStore::', 'Store::');
  run(`
#include <stdexcept>
${CHECK}
struct Listener { int mTold = 0, mParts = 0; const int* mOn = nullptr; void equipmentChanged() { ++mTold; mParts += *mOn; } };
struct Store
{
    Listener* mInventoryListener = nullptr;
    bool mUpdatesEnabled = true;
    int mUpdatesHeld = 0;
    bool mUpdateDue = false;
    int mOn = 0;
    void releaseUpdates();
    void fireEquipmentChangedEvent();
    void equip() { ++mOn; fireEquipmentChangedEvent(); }
    ${held}
};
${tell}
int main()
{
    Listener seen;
    Store store;
    store.mInventoryListener = &seen; seen.mOn = &store.mOn;
    for (int i = 0; i < 12; ++i) store.equip();
    CHECK(seen.mTold == 12 && seen.mParts == 78); // as it was: twelve things on, 78 put on
    store.mOn = 0; seen.mTold = seen.mParts = 0;
    store.inOneUpdate([&] { for (int i = 0; i < 12; ++i) store.equip(); });
    CHECK(seen.mTold == 1 && seen.mParts == 12);
    store.inOneUpdate([] {});
    CHECK(seen.mTold == 1); // nothing changed, nothing rebuilt
    try { store.inOneUpdate([&] { store.equip(); throw std::runtime_error("x"); }); CHECK(false); } catch (const std::runtime_error&) {}
    CHECK(seen.mTold == 2 && store.mUpdatesHeld == 0);
    store.equip();
    CHECK(seen.mTold == 3); // and afterwards as ever
    store.inOneUpdate([&] { store.inOneUpdate([&] { store.equip(); }); CHECK(seen.mTold == 3); });
    CHECK(seen.mTold == 4);
    return failed;
}
`, APP);
});

// NpcAnimation::updateParts, its round over the slots, as written, with stand-ins for what it names.
test('OT3-3712: what is put on in one round does not depend on what was worn before', opts, () => {
  const npc = read('mwrender/npcanimation.cpp');
  const round = between(between(npc, 'void NpcAnimation::updateParts()', '\n    }\n'), '        static const struct', '        if (mViewMode != VM_FirstPerson)');
  const own = ['removeIndividualPart(ESM::PartReferenceType type)', 'reserveIndividualPart(ESM::PartReferenceType type, int group, int priority)', 'removePartGroup(int group)']
    .map((f) => between(npc, `void NpcAnimation::${f}`, '\n    }\n').replace('NpcAnimation::', '') + '\n    }\n').join('')
    .replace(/\n +if \(mSounds\[type\][\s\S]*?\n {8}\}/, '').replace('mObjectParts[type].reset();', 'mWho[type] = 0;');
  const slots = [...new Set([...round.matchAll(/InventoryStore::(Slot_\w+)/g)].map((m) => m[1]))];
  run(`
#include <cstddef>
#include <map>
#include <string>
#include <vector>
${CHECK}
namespace osg { struct Vec4f {}; }
namespace ESM
{
    enum PartReferenceType { PRT_Head, PRT_Hair, PRT_Neck, PRT_Cuirass, PRT_Groin, PRT_Skirt, PRT_RHand, PRT_LHand, PRT_RWrist, PRT_LWrist, PRT_RForearm, PRT_LForearm,
        PRT_RUpperarm, PRT_LUpperarm, PRT_RKnee, PRT_LKnee, PRT_RLeg, PRT_LLeg, PRT_Count };
    struct Parts { std::vector<int> mParts; };
    struct Clothing { static constexpr int sRecordId = 1; Parts mParts; int mId; };
    struct Armor { static constexpr int sRecordId = 2; Parts mParts; int mId; };
}
namespace MWMP { static bool sSteps = true; bool bodySteps() { return sSteps; } }
struct Item
{
    int mType; ESM::Clothing mCloth; ESM::Armor mArmor;
    struct Class { std::string getEnchantment(const Item&) const { return {}; } osg::Vec4f getEnchantmentColor(const Item&) const { return {}; } };
    Class getClass() const { return {}; }
    int getType() const { return mType; }
    template <class T> struct Ref { const T* mBase; };
    template <class T> const Ref<T>* get() const { static Ref<T> ref; if constexpr (T::sRecordId == 1) ref.mBase = &mCloth; else ref.mBase = &mArmor; return &ref; }
};
namespace MWWorld
{
    using ConstContainerStoreIterator = const Item*;
    struct InventoryStore
    {
        enum { ${slots.join(', ')} };
        std::map<int, Item> mOn;
        const Item* end() const { return nullptr; }
        const Item* getSlot(int slot) const { const auto it = mOn.find(slot); return it == mOn.end() ? nullptr : &it->second; }
    };
}
struct Body
{
    enum { VM_Normal, VM_FirstPerson, VM_HeadOnly } mViewMode = VM_Normal;
    MWWorld::InventoryStore mStore;
    struct Ptr { Body* mBody; struct Class { MWWorld::InventoryStore& getInventoryStore(const Ptr& p) const { return p.mBody->mStore; } }; Class getClass() const { return {}; } } mPtr{ this };
    struct { void reset() {} } mAmmunition;
    int mPartPriorities[ESM::PRT_Count] = {}, mPartslots[ESM::PRT_Count] = {}, mWho[ESM::PRT_Count] = {};
    int mItem = 0;
    unsigned int mGearWorn = 0; // the own shadow looks at it (ownshadow.cpp)
    Body() { for (int& s : mPartslots) s = -1; }
    bool isArrowAttached() const { return false; }
    // as addOrReplaceIndividualPart begins
    void addPartGroup(int group, int priority, const std::vector<int>& parts, bool, osg::Vec4f*)
    {
        for (const int part : parts)
        {
            const auto type = static_cast<ESM::PartReferenceType>(part % 100);
            if (priority <= mPartPriorities[type]) continue;
            removeIndividualPart(type);
            mPartslots[type] = group; mPartPriorities[type] = priority; mWho[type] = part / 100;
        }
    }
    void updateParts() { ${round} (void)wasArrowAttached; }
    ${own.replaceAll('void ', '\n    void ')}
};
static Item cloth(int id, std::vector<int> parts) { for (int& p : parts) p += id * 100; return { 1, { { parts }, id }, {} }; }
int main()
{
    using S = MWWorld::InventoryStore;
    const Item longShirt = cloth(1, { ESM::PRT_Cuirass, ESM::PRT_LWrist, ESM::PRT_RWrist }), shortShirt = cloth(2, { ESM::PRT_Cuirass }), glove = cloth(3, { ESM::PRT_LHand, ESM::PRT_LWrist });
    for (const bool steps : { true, false })
    {
        MWMP::sSteps = steps;
        Body b;
        b.mStore.mOn = { { S::Slot_Shirt, longShirt } };
        b.updateParts();
        CHECK(b.mWho[ESM::PRT_LWrist] == 1);
        // Gloves on and the other shirt, in one round.
        b.mStore.mOn = { { S::Slot_Shirt, shortShirt }, { S::Slot_LeftGauntlet, glove } };
        b.updateParts();
        CHECK(b.mWho[ESM::PRT_LHand] == 3 && b.mWho[ESM::PRT_Cuirass] == 2 && b.mWho[ESM::PRT_RWrist] == 0);
        CHECK(b.mWho[ESM::PRT_LWrist] == (steps ? 3 : 0)); // without: the glove was refused, and a bare wrist stays
        // Off again: nothing of it is left.
        b.mStore.mOn.clear();
        b.updateParts();
        for (int part = 0; part < ESM::PRT_Count; ++part) CHECK(b.mWho[part] == 0 && b.mPartPriorities[part] == 0);
        // The head alone keeps what it has.
        b.mViewMode = Body::VM_HeadOnly;
        b.mWho[ESM::PRT_Neck] = 9; b.mPartslots[ESM::PRT_Neck] = S::Slot_Robe;
        b.updateParts();
        CHECK(b.mWho[ESM::PRT_Neck] == 9);
    }
    return failed;
}
`, APP);
});

test('OT3-3712: the engine asks, on the page only, and ?bodysteps=0 is as before', here, () => {
  const s = read('mwworld/scene.cpp');
  srcMatch(s, /if \(key\.empty\(\) \|\| !MWMP::bodySteps\(\)\)\s*return;[\s\S]{0,900}mBodyAhead\.name\(key/);
  srcMatch(s, /bool Scene::bodyMade\([\s\S]{0,500}if \(!MWMP::bodySteps\(\)\)\s*return here\(\);[\s\S]{0,1800}mBodyAhead\.made\(key/);
  srcMatch(s, /void Scene::update\(float duration\)[\s\S]{0,900}mBodyAhead\.frame\(/);
  srcMatch(read('mwmp/luabindings.cpp'), /api\["bodyHere"\][\s\S]{0,400}bodyMade\(key\)/);
  srcMatch(read('mwlua/types/actor.cpp'), /if \(MWMP::bodySteps\(\)\)[\s\S]{0,120}inOneUpdate\([\s\S]{0,160}else\s*setEquipment\(/);
  srcMatch(read('mwmp/bodyahead.hpp'), /bodysteps=0/);
});
