// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3782 (finding 2787): on the simulator a player is a body beside the engine's idle one, and the engine dresses everybody but
// "the player". A piece that broke under Disintegrate was replaced from the pack, and the spell, which goes on, ate that too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const opts = existsSync(APP) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string): string => readFileSync(join(APP, p), 'utf8');

test('OT3-3782: a player\'s body puts on nothing by itself, an NPC does', opts, (t) => {
  const src = read('mwmechanics/spelleffects.cpp');
  const cut = (name: string): string => {
    const m = new RegExp(`^ {4}\\w+ ${name}\\([\\s\\S]*?^ {4}\\}$`, 'm').exec(src);
    assert.ok(m, `spelleffects.cpp has ${name}`);
    return m[0];
  };
  if (spawnSync(CXX, ['--version']).status !== 0) { t.diagnostic(`no host C++ compiler (${CXX}): not run`); return; }
  const dir = tmpDir('dressed-');
  // One slot is enough: what is worn, and a pack in which the first whole piece is the best.
  writeFileSync(join(dir, 'd.cpp'), `
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <iterator>
#include <string>
#include <vector>
struct RefNum { int i; };
namespace ESM { using RefId = std::string; struct Weapon { static const int sRecordId = 1; }; struct Armor { static const int sRecordId = 2; }; struct Clothing { static const int sRecordId = 3; }; }
namespace MWWorld
{
struct Item; struct InventoryStore; struct Ptr;
struct ItemClass { bool hasItemHealth(const Item&) const { return true; } int getItemHealth(const Item& i) const; };
struct Item { std::string id; int charge; int count = 1; int type = 2;
  ItemClass getClass() const { return {}; } Item& getCellRef() { return *this; } const Item& getCellRef() const { return *this; }
  std::string getRefId() const { return id; } int getType() const { return type; }
  void applyChargeRemainderToBeSubtracted(float) {} void setCharge(int c) { charge = c; } };
inline int ItemClass::getItemHealth(const Item& i) const { return i.charge; }
struct Iter { using iterator_category = std::forward_iterator_tag; using value_type = Item; using difference_type = std::ptrdiff_t; using pointer = Item*; using reference = Item&;
  std::vector<Item>* v; std::size_t n; Item& operator*() const { return (*v)[n]; } Item* operator->() const { return &(*v)[n]; }
  Iter& operator++() { ++n; return *this; } Iter operator++(int) { Iter o = *this; ++n; return o; } bool operator==(const Iter& o) const { return n == o.n; } bool operator!=(const Iter& o) const { return n != o.n; } int getType() const { return (*v)[n].type; } };
using ContainerStoreIterator = Iter;
struct ContainerStore { static const int Type_Armor = 2; static const int Type_Weapon = 1; };
struct InventoryStore { std::vector<Item> pack; int worn = -1;
  Iter begin() { return { &pack, 0 }; } Iter end() { return { &pack, pack.size() }; }
  Iter getSlot(int) { return worn < 0 ? end() : Iter{ &pack, static_cast<std::size_t>(worn) }; }
  void unequipItem(Item&) { worn = -1; }
  void autoEquip() { worn = -1; for (std::size_t i = 0; i < pack.size(); ++i) if (pack[i].count > 0 && pack[i].charge > 0) { worn = static_cast<int>(i); break; } }
  void remove(Item& i, int) { if (worn >= 0 && &pack[worn] == &i) worn = -1; i.id = "gone"; i.count = 0; }
  void remove(const std::string& id, int) { for (auto& i : pack) if (i.id == id) { remove(i, 1); return; } }
  Ptr findReplacement(const std::string&); };
struct Stats { bool isDead() const { return false; } bool isWerewolf() const { return false; } };
struct Class { InventoryStore* s; InventoryStore& getInventoryStore(const Ptr&) const { return *s; } bool hasInventoryStore(const Ptr&) const { return true; }
  bool isNpc() const { return true; } Stats getCreatureStats(const Ptr&) const { return {}; } Stats getNpcStats(const Ptr&) const { return {}; } };
struct Ptr { int id = 0; InventoryStore* s = nullptr; int item = -1; bool isEmpty() const { return id == 0; } Class getClass() const { return { s }; } bool operator==(const Ptr& o) const { return id == o.id; } bool operator!=(const Ptr& o) const { return id != o.id; } };
inline Ptr InventoryStore::findReplacement(const std::string& want) { for (std::size_t i = 0; i < pack.size(); ++i) if (pack[i].id == want) return { 99, this, static_cast<int>(i) }; return {}; }
struct Player { std::string prev = "own"; std::string getPreviousItem(const std::string&) { return prev; } void erasePreviousItem(const std::string&) {} };
struct World { Player p; Player& getPlayer() { return p; } };
struct ActionEquip { Ptr what; explicit ActionEquip(Ptr p) : what(p) {} void execute(const Ptr& a) { a.s->worn = what.item; } };
}
namespace MWBase { struct Environment { MWWorld::World w; static Environment& get() { static Environment e; return e; } MWWorld::World* getWorld() { return &w; } }; }
// 1 is the engine's own player (on the simulator the idle body), 2 a player's body there, 3 somebody else.
namespace MWMechanics { static MWWorld::Ptr getPlayer() { return { 1 }; } static bool isPlayerOrAvatar(const MWWorld::Ptr& p) { return p.id == 1 || p.id == 2; } }
static int getBoundItemSlot(const MWWorld::Item&) { return 0; }
${cut('disintegrateSlot')}
${cut('removeBoundItem')}
int main()
{
    for (int who = 1; who <= 3; ++who)
    {
        MWWorld::InventoryStore a; a.pack = { { "worn", 5 }, { "spare", 50 } }; a.worn = 0;
        const MWWorld::Ptr p{ who, &a };
        for (int i = 0; i < 3; ++i) disintegrateSlot(p, 0, 10.f);
        MWWorld::InventoryStore b; b.pack = { { "best", 9 }, { "own", 9 }, { "bound", 9 } }; b.worn = 2;
        removeBoundItem("bound", { who, &b });
        std::printf("%d: %d %d worn %d; bound %d\\n", who, a.pack[0].charge, a.pack[1].charge, a.worn, b.worn);
    }
}
`);
  const cc = spawnSync(CXX, ['-std=c++20', '-o', join(dir, 'd'), join(dir, 'd.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr?.slice(0, 2000));
  assert.deepEqual(spawnSync(join(dir, 'd'), [], { encoding: 'utf8' }).stdout.trim().split('\n'), [
    '1: 0 50 worn -1; bound 1', // at the page: the slot stays empty; after a bound piece one's own comes back
    '2: 0 50 worn -1; bound -1', // the body: the spare is whole, and it waits for the page's word
    '3: 0 30 worn 1; bound 0',
  ]);
});

test('OT3-3782: nor when a piece comes into the pack or is taken off it', opts, () => {
  const src = read('mwworld/inventorystore.cpp');
  srcMatch(src, /if \(allowAutoEquip && !MWMechanics::isPlayerOrAvatar\(actor\) && /);
  srcMatch(src, /if \(equipReplacement && wasEquipped && !MWMechanics::isPlayerOrAvatar\(actor\) && /);
});
