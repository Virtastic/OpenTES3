// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1146: SIX PLAYERS AND THEIR SUMMONS IN A TUNNEL. Players walk past each other (OT3-505, finding 688), but a
// friend's summon or pack animal, and a hireling in a fight, was a wall (finding 1233 lets a calm NPC companion pass): it walks behind its master, so in single file it stands between the
// master and everybody after them, and nobody but its master can make it move. The real mwphysics/phasefilter.hpp is compiled
// here with the host c++ against a small stand-in for the bodies.
import { tmpDir } from './tmpdirs';
import { CELL, evs, questWorld, type Body } from './questmpworld';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const haveTree = existsSync(join(APP, 'mwphysics', 'phasefilter.hpp'));
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = haveTree ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !haveTree ? srcOpts : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};
const read = (...p: string[]) => readFileSync(join(APP, ...p), 'utf8');

const BULLET = `#pragma once
using btScalar = double;
struct btVector3 {};
struct btCollisionObject { void* user = nullptr; void* getUserPointer() const { return user; } int getUserIndex3() const { return 0; } };
struct btBroadphaseProxy { void* m_clientObject = nullptr; };
struct btCollisionWorld {
  struct LocalRayResult { const btCollisionObject* m_collisionObject = nullptr; };
  struct RayResultCallback { btScalar m_closestHitFraction = 1; const btCollisionObject* m_collisionObject = nullptr; virtual ~RayResultCallback() = default;
    virtual bool needsCollision(btBroadphaseProxy*) const { return true; } virtual btScalar addSingleResult(LocalRayResult&, bool) = 0; };
  struct ClosestRayResultCallback { ClosestRayResultCallback(const btVector3&, const btVector3&) {}
  virtual ~ClosestRayResultCallback() = default; virtual bool needsCollision(btBroadphaseProxy*) const { return true; } }; };
`;
const HOLDER = `#pragma once
#include <cstdint>
#include "../mwmp/bodypass.hpp"
namespace MWMP { struct PhaseMask { int m = 0; }; inline bool phaseMasksMeet(PhaseMask a, PhaseMask b) { return (a.m & b.m) != 0; } inline bool solid = false; inline bool playerCollision() { return solid; } }
namespace MWPhysics { struct PtrHolder { bool player = false; int side = 0; bool up = false; MWMP::PhaseMask mask; std::uint32_t room = 0;
  bool isPhased() const { return mask.m != 0; } MWMP::PhaseMask getPhaseMask() const { return mask; } std::uint32_t getRoom() const { return room; }
  MWMP::BodySide getSide() const { return { player, false, up, side }; } }; }
`;
const MAIN = `#include "mwphysics/phasefilter.hpp"
#include <cstdio>
using namespace MWPhysics;
static int bad = 0;
static bool meet(PtrHolder a, PtrHolder b) { btCollisionObject x, y; x.user = &a; y.user = &b; btBroadphaseProxy p; p.m_clientObject = &y; return bodiesCollide(&x, &p); }
static void check(const char* what, bool got, bool want) { if (got != want) { ++bad; std::printf("FAIL %s\\n", what); } }
int main() {
  // sides: a player's id; -1 the player at this screen (a client does not name itself); 0 nobody's
  const PtrHolder me{ true, 1 }, friendB{ true, 2 }, mine{ false, 1 }, hers{ false, 2 }, his{ false, 3 }, bandit{ false, 0 };
  check("two players pass", meet(me, friendB), false);
  check("I walk past a friend's summon", meet(me, hers), false);
  check("and it walks past me", meet(hers, me), false);
  check("my own summon stands in my way, as in the original", meet(me, mine), true);
  check("two summons do not stand in one another", meet(hers, his), true);
  check("an enemy stops me", meet(me, bandit), true);
  check("and a summon", meet(hers, bandit), true);
  check("a wall", [&] { PtrHolder a = me; btCollisionObject x, wall; x.user = &a; btBroadphaseProxy p; p.m_clientObject = &wall; return bodiesCollide(&x, &p); }(), true);
  check("a player nobody has named yet", meet(PtrHolder{ true, 0 }, hers), true);
  // the whole line in a tunnel: the last of six reaches the first through everybody else's
  int walls = 0;
  for (int i = 1; i < 6; ++i) { walls += meet(PtrHolder{ true, 6 }, PtrHolder{ true, i }); walls += meet(PtrHolder{ true, 6 }, PtrHolder{ false, i }); }
  check("the sixth reaches the fight", walls != 0, false);
  MWMP::solid = true; // [rules] playerCollision, or pvp everywhere
  check("the rule on: solid", meet(me, hers), true);
  MWMP::solid = false;
  // finding 1232's rule for whoever has got nowhere for some seconds, with a summon in the way instead of a person
  PtrHolder held = hers, escort = bandit; held.up = escort.up = true;
  check("a summon left behind another one gets past it", meet(held, his), false);
  check("so does an escort on its way", meet(escort, hers), false);
  check("but nobody through an enemy", meet(held, bandit), true);
  std::printf("%d failure(s)\\n", bad);
  return bad != 0;
}
`;

test('finding 1146: the real collision rule: a friend\'s summon does not wall off a tunnel', opts, () => {
  const dir = tmpDir('tunnel-');
  try {
    for (const d of ['mwphysics', 'mwmp', 'BulletCollision/BroadphaseCollision', 'BulletCollision/CollisionDispatch']) mkdirSync(join(dir, d), { recursive: true });
    copyFileSync(join(APP, 'mwphysics', 'phasefilter.hpp'), join(dir, 'mwphysics', 'phasefilter.hpp'));
    copyFileSync(join(APP, 'mwmp', 'bodypass.hpp'), join(dir, 'mwmp', 'bodypass.hpp'));
    writeFileSync(join(dir, 'bt.h'), BULLET);
    for (const f of ['BroadphaseCollision/btBroadphaseProxy.h', 'CollisionDispatch/btCollisionObject.h', 'CollisionDispatch/btCollisionWorld.h']) writeFileSync(join(dir, 'BulletCollision', f), '#include "../../bt.h"\n');
    writeFileSync(join(dir, 'mwphysics', 'ptrholder.hpp'), HOLDER);
    for (const f of ['phases.hpp', 'puppets.hpp']) writeFileSync(join(dir, 'mwmp', f), '#pragma once\n');
    writeFileSync(join(dir, 't.cpp'), MAIN);
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-I', dir, join(dir, 't.cpp'), '-o', join(dir, 't')], { encoding: 'utf8', maxBuffer: 1 << 20 });
    assert.equal(cc.status, 0, `does not compile: ${String(cc.stderr).split('\n').filter((l) => l.includes('error')).slice(0, 5).join('\n')}`);
    const out = String(spawnSync(join(dir, 't'), [], { encoding: 'utf8' }).stdout ?? '');
    assert.deepEqual(out.split('\n').filter((l) => l.startsWith('FAIL')), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 1146: every body says whose it is: a player\'s at once, a creature\'s within a second of the follow', srcOpts, () => {
  const phys = read('mwphysics', 'physicssystem.cpp');
  srcMatch(phys, /foundActor->second->setAvatarBody\(isPlayersBody\(ptr\)\);\s*if \(isPlayersBody\(ptr\)\)[^\n]*\n\s*foundActor->second->setMaster\(MWMechanics::bodyMaster\(ptr\)\);/);
  srcMatch(phys, /actor->setAvatarBody\(isPlayersBody\(ptr\)\);[^\n]*\n\s*if \(isPlayersBody\(ptr\)\)[^\n]*\n\s*actor->setMaster\(MWMechanics::bodyMaster\(ptr\)\);/);
  srcMatch(read('mwmechanics', 'actors.cpp'), /if \(engageCombatTimerStatus == Misc::TimerStatus::Elapsed\)\s*world->refreshBodyMaster\(actor\.getPtr\(\)\);/);
  const util = read('mwmechanics', 'actorutil.cpp');
  srcMatch(util, /int bodyMaster\(const MWWorld::Ptr& actor\)/);
  srcMatch(util, /MWMP::playerOfPuppet/);
});

// The first game (s1935 on 60271e3a, 12-23): B stood 51 u from A's scamp in six walks. A page's copy of a summon holds no package and
// its engine knows no summoner; only follows a player claimed reached it. The simulator says it now, with what the creature wears.
test('finding 1146: a page is told whose a summon is, and asks that first', srcOpts, () => {
  const util = read('mwmechanics', 'actorutil.cpp');
  srcMatch(util, /if \(const int player = MWMP::servedPlayer\(ref\); player > 0\)\s*return player == MWMP::localPlayer\(\) \? MWMP::kOwnMaster : player;/);
  srcMatch(read('mwmechanics', 'summoning.cpp'), /stack\(package, placed\);\s*if \(MWMP::isSimPeer\(\)\)[^\n]*\n\s*MWMP::setServedPlayer\(creature, playerSide\(placed\)\);/);
  // Every other actor (a pack animal, a hireling, a commanded creature) once a second, by the same question.
  srcMatch(read('mwphysics', 'physicssystem.cpp'), /const int master = MWMechanics::bodyMaster\(ptr\);[\s\S]{0,200}?if \(MWMP::isSimPeer\(\) && !isPlayersBody\(ptr\)\)[^\n]*\n\s*MWMP::setServedPlayer\(ptr\.getCellRef\(\)\.getRefNum\(\), master, MWMechanics::servesByCommand\(ptr\)\);/);
  // Before the early return for a body that is no NPC: most summons are creatures.
  srcMatch(read('mwmp', 'luabindings.cpp'), /gear\.add\(static_cast<std::uint64_t>\(servedPlayer\([^\n]*\n\s*gear\.add\(servedByCommand\([^\n]*\n\s*if \(!cls\.isNpc\(\)\)/);
});

test('finding 1146: neither our own summon nor a party friend\'s puts the sneak sign out', srcOpts, () => {
  srcMatch(read('mwmechanics', 'mechanicsmanagerimp.cpp'),
    /MWMP::isClient\(\) && criminalPlayer > 0\)[\s\S]{0,260}?served == criminalPlayer \|\| \(party > 0 && MWMP::partyOfPlayer\(served\) == party\)[\s\S]{0,60}?out\.insert\(actor\);\s*if \(party <= 0\)\s*return;/);
});

test('finding 1146: the server passes on whose a summon is, from the simulator alone', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  w.peer.sendEvent('ObjectSpawnRequest', { tempId: 5, actor: true, recordId: 'scamp_summon', cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1 });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 5)).value as { netId: number }).netId;
  const say = async (serves?: number | string | boolean): Promise<unknown> => {
    const n = evs(b.c, 'ActorEquip').length;
    w.peer.sendEvent('ActorEquip', { cellKey: CELL, epoch: w.epoch, net, slots: {}, ...(serves !== undefined ? { serves } : {}) });
    await b.c.waitUntil(() => evs(b.c, 'ActorEquip').length > n, 'the word about the summon');
    return evs(b.c, 'ActorEquip').at(-1)!['serves'];
  };
  assert.equal(await say(a.id), a.id, 'the friend beside it');
  assert.equal(await say(), undefined, 'it serves nobody any more');
  for (const bad of [0, -1, 1.5, 'me', true]) assert.equal(await say(bad), undefined, String(bad));
  // Who comes later (a friend walks in, a page reloads) is announced to the simulator, whose script says it all again (catchUpCell).
  const before = evs(w.peer, 'PlayerCellChange').length;
  const c = await w.join('Cy');
  await w.peer.waitUntil(() => evs(w.peer, 'PlayerCellChange').slice(before).some((v) => v['id'] === c.id && v['cellKey'] === CELL), 'the newcomer is announced');
});
