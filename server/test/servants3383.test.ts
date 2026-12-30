// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3383 (finding 2290, left over): in a full square the summons, pack animals and companions of somebody who is not
// among the shown stood on the screen all the same. The server names their owners to each page, and the page's engine
// does not draw whoever serves one of them. The way through global.lua is the Lua runner's (run.lua OT3-3383).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CELL, evs, questWorld, settle, type Body } from './questmpworld';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const srcOpts = existsSync(APP) ? {} : { skip: 'openmw/ is not part of the server image' };
const NAMES = ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay'];

/** Six people in a row, two others shown to each. */
async function square(t: test.TestContext) {
  const w = await questWorld(t, {}, { config: { limits: { harness: true, maxVisiblePlayers: 2, loginPerMinPerIp: 60 } } });
  const all: Awaited<ReturnType<typeof w.join>>[] = [];
  for (const [i, n] of NAMES.entries()) {
    const p = await w.join(n);
    p.c.sendCellChange(CELL, 4096 + i * 100, 4096, 0);
    all.push(p);
  }
  await settle(400);
  let temp = 0;
  /** The simulator names a creature and says whom it serves. */
  const creature = async (owner: number): Promise<number> => {
    const tempId = ++temp;
    w.peer.sendEvent('ObjectSpawnRequest', { tempId, actor: true, recordId: 'scamp_summon', cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1 });
    const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === tempId)).value as { netId: number }).netId;
    serves(net, owner);
    return net;
  };
  const serves = (net: number, owner?: number, byCommand?: boolean): void =>
    w.peer.sendEvent('ActorEquip', { cellKey: CELL, epoch: w.epoch, net, slots: {}, ...(owner !== undefined ? { serves: owner } : {}), ...(byCommand ? { byCommand } : {}) });
  /** Whose servants the page of `i` was last told to leave out. */
  const left = (i: number): number[] => {
    const ids = evs(all[i]!.c, 'ServantsUnshown').at(-1)?.['ids'];
    return ids instanceof Map ? [...ids.values()] as number[] : ids ? Object.values(ids as object) as number[] : [];
  };
  return { w, all, creature, serves, left, id: (i: number) => all[i]!.id };
}

test('OT3-3383: a page is told whose servants it is not to show: those of who is not shown there, and of nobody else', async (t) => {
  const { w, all, creature, serves, left, id } = await square(t);
  const of1 = await creature(id(1)), of4 = await creature(id(4));
  await settle(900);
  assert.deepEqual(left(0), [id(4)], 'Bo is shown to Ada, Eli is not');
  assert.deepEqual(left(5), [id(1)], 'to Fay it is the other way round');
  assert.deepEqual(left(4), [id(1)], 'one\'s own are never named');
  assert.ok(evs(w.peer, 'ServantsUnshown').length === 0, 'the simulator shows nobody');
  const said = evs(all[0]!.c, 'ServantsUnshown').length;
  await settle(1200);
  assert.equal(evs(all[0]!.c, 'ServantsUnshown').length, said, 'said once');
  // Eli comes over: he is shown, and what serves him with him.
  all[4]!.c.sendCellChange(CELL, 4110, 4096, 0);
  await settle(1200);
  assert.ok(!left(0).includes(id(4)), 'whoever comes near is seen with all that is theirs');
  all[4]!.c.sendCellChange(CELL, 4096 + 400, 4096, 0);
  await settle(1200);
  assert.deepEqual(left(0), [id(4)]);
  serves(of4); // its time is up, or it was sent away
  serves(of1);
  await settle(900);
  assert.deepEqual([left(0), left(5)], [[], []], 'nobody is left out any more');
});

test('OT3-3383: one that fights me or a friend of mine is seen', async (t) => {
  const { w, all, creature, left, id } = await square(t);
  const net = await creature(id(5));
  await settle(900);
  assert.deepEqual([left(0), left(1)], [[id(5)], [id(5)]]);
  const fights = (combat: number | false, also?: number[]): void => w.peer.sendEvent('ActorAI', { cellKey: CELL, epoch: w.epoch, net, combat, ...(also ? { also } : {}) });
  fights(id(0));
  await settle(900);
  assert.deepEqual(left(0), [], 'it is after me');
  assert.deepEqual(left(1), [id(5)], 'and nothing to a stranger');
  await w.party(all[0]!, all[1]!);
  await settle(900);
  assert.deepEqual(left(1), [], 'my friend sees what is after me');
  // It is after another stranger, and my friend is the next on its list.
  fights(id(4), [id(1)]);
  await settle(900);
  assert.deepEqual([left(0), left(1)], [[], []], 'whoever is next on its list sees it, and so do their friends');
  fights(false);
  await settle(900);
  assert.deepEqual([left(0), left(1)], [[id(5)], [id(5)]], 'the fight is over');
});

test('OT3-3383: somebody of the world under the Command of one who is not shown is seen', async (t) => {
  const { w, all, creature, serves, left, id } = await square(t);
  const guard = await creature(id(4));
  serves(guard, id(4), true);
  await settle(900);
  assert.deepEqual(left(0), [], 'nobody serves Eli of their own accord');
  const told = evs(all[0]!.c, 'ActorEquip').at(-1)!;
  assert.deepEqual([told['serves'], told['byCommand']], [id(4), true], 'the page still hears who may walk past whom');
  const scamp = await creature(id(4));
  await settle(900);
  assert.deepEqual(left(0), [id(4)], 'what is his own is left out');
  assert.equal(evs(all[0]!.c, 'ActorEquip').at(-1)!['byCommand'], undefined);
  serves(scamp);
  serves(guard);
  w.peer.sendEvent('ActorEquip', { cellKey: CELL, epoch: w.epoch, net: guard, slots: {}, byCommand: true });
  await settle(900);
  assert.equal(evs(all[0]!.c, 'ActorEquip').at(-1)!['byCommand'], undefined, 'nobody\'s: no Command either');
  assert.deepEqual(left(0), []);
});

test('OT3-3383: with room for all nothing is said, also of an owner who is in another room', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  w.peer.sendEvent('ObjectSpawnRequest', { tempId: 1, actor: true, recordId: 'scamp_summon', cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1 });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 1)).value as { netId: number }).netId;
  w.peer.sendEvent('ActorEquip', { cellKey: CELL, epoch: w.epoch, net, slots: {}, serves: b.id });
  b.c.sendCellChange('some tradehouse', 0, 0, 0);
  await settle(1200);
  assert.equal(evs(a.c, 'ServantsUnshown').length, 0);
});

test('OT3-3383: the engine leaves out who serves one of those, and draws everybody else and the dead', srcOpts, (t) => {
  const pup = readFileSync(join(APP, 'mwmp', 'puppets.cpp'), 'utf8');
  const from = pup.indexOf('    void setServedPlayer('), to = pup.indexOf('    void recordCrime(', from);
  assert.ok(from > 0 && to > from && pup.slice(from, to).includes('setUnshownMasters('), 'puppets.cpp knows nothing of owners who are not shown');
  const act = readFileSync(join(APP, 'mwmechanics', 'actors.cpp'), 'utf8');
  const fn = act.slice(act.indexOf('void Actors::updateVisibility('), act.indexOf('void Actors::removeActor('));
  srcMatch(act, /bool offStage\(const MWWorld::Ptr& ptr\)\s*\{\s*return MWMP::masterUnshown\(ptr\.getCellRef\(\)\.getRefNum\(\)\)\s*&& !ptr\.getClass\(\)\.getCreatureStats\(ptr\)\.isDead\(\);/);
  srcMatch(fn, /if \(offStage\(ptr\)\)\s*\{\s*ptr\.getRefData\(\)\.getBaseNode\(\)->setNodeMask\(0\);\s*return;/);
  assert.ok(fn.indexOf('offStage') < fn.indexOf('setNodeMask(MWRender::Mask_Actor)'), 'before a body is made visible');
  srcMatch(pup.slice(pup.indexOf('    void clearPuppets()')), /^[\s\S]{0,700}unshownMasters\(\)\.clear\(\);/);
  srcMatch(readFileSync(join(APP, 'mwmp', 'luabindings.cpp'), 'utf8'), /api\["setUnshownMasters"\][\s\S]{0,300}if \(!isSimPeer\(\)\)\s*setUnshownMasters\(/);
  if (spawnSync(CXX, ['--version']).status !== 0) { t.diagnostic(`no host C++ compiler (${CXX}): the rule itself was not run`); return; }
  const dir = tmpDir('servants-');
  writeFileSync(join(dir, 'd.cpp'), `
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <unordered_map>
#include <vector>
namespace ESM { using RefNum = int; }
static std::vector<int>& unshownMasters() { static std::vector<int> v; return v; }
static std::unordered_map<ESM::RefNum, int>& servedPlayers() { static std::unordered_map<ESM::RefNum, int> m; return m; }
${pup.slice(from, to).replace('int player, bool byCommand)', 'int player, bool byCommand = false)')}
int main()
{
    int bad = 0;
    auto check = [&](bool ok, int line) { if (!ok) { ++bad; std::printf("line %d\\n", line); } };
    for (int c : { 41, 42, 51, 60 }) setServedPlayer(c, c / 10);
    setServedPlayer(43, 4, true); // a guard under player 4's Command
    check(servedPlayer(43) == 4 && servedByCommand(43) && !servedByCommand(41) && !servedByCommand(99), __LINE__); // OT3-3566: one note
    check(!masterUnshown(41), __LINE__);
    setUnshownMasters({ 4, 6 });
    check(!masterUnshown(43) && servedPlayer(43) == 4 && servedPlayer(41) == 4, __LINE__);
    setServedPlayer(43, 4);
    check(servedPlayer(43) == 4 && !servedByCommand(43), __LINE__);
    check(masterUnshown(43), __LINE__);
    setServedPlayer(43, 0);
    check(!masterUnshown(43) && servedPlayer(43) == 0, __LINE__);
    check(masterUnshown(41) && masterUnshown(42) && masterUnshown(60), __LINE__);
    check(!masterUnshown(51) && !masterUnshown(7), __LINE__);
    setUnshownMasters({ 0, 5 });
    check(!masterUnshown(7) && !masterUnshown(41) && masterUnshown(51), __LINE__);
    setUnshownMasters({});
    check(!masterUnshown(51), __LINE__);
    return bad;
}
`);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Werror', '-o', join(dir, 'd'), join(dir, 'd.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr?.slice(0, 2000));
  const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout?.slice(0, 1000));
});

test('OT3-3714: and it stands still: out of range for the greetings, and no legs, no movement, no physics', srcOpts, () => {
  const act = readFileSync(join(APP, 'mwmechanics', 'actors.cpp'), 'utf8');
  const fn = act.slice(act.indexOf('void Actors::update(float duration, bool paused)'), act.indexOf('void Actors::notifyDied('));
  srcMatch(fn, /const bool inProcessingRange = !offStage\(actor\.getPtr\(\)\) && inSimProcessingRange\(actor\.getPtr\(\)\);/);
  // Before every other reason to move: a package that never sleeps moves nobody who is not drawn. Never the player.
  srcMatch(fn, /const bool unseen = !isPlayer && offStage\(actor\.getPtr\(\)\);\s*const bool inRange = isPlayer\s*\|\| \(!unseen && \(alwaysActive \|\| playerPuppet \|\| inSimProcessingRange\(actor\.getPtr\(\)\)\)\);/);
  assert.ok(act.indexOf('bool offStage(') < act.indexOf('void Actors::update(float duration, bool paused)'), 'declared before it is asked');
});

test('OT3-3714: it stands where it no longer is, so nobody bumps into it and no blow meets it; seen again, it is solid again', srcOpts, () => {
  const act = readFileSync(join(APP, 'mwmechanics', 'actors.cpp'), 'utf8');
  const fn = act.slice(act.indexOf('void Actors::update(float duration, bool paused)'), act.indexOf('void Actors::notifyDied('));
  const off = fn.search(/if \(unseen\)\s*world->setActorCollisionBody\(actor\.getPtr\(\), false\);/);
  const on = fn.search(/else if \(actor\.isBodiless\(\)\)\s*world->setActorCollisionBody\(actor\.getPtr\(\),\s*!actor\.getPtr\(\)\.getClass\(\)\.getCreatureStats\(actor\.getPtr\(\)\)\.isDeathAnimationFinished\(\)\);\s*actor\.setBodiless\(unseen\);/);
  assert.ok(off > 0 && on > off, 'the body goes, and comes back by hand: setActorCollisionMode does nothing while the inner mode stays as it is');
  assert.ok(on < fn.indexOf('if (!inRange)'), 'also for one that is out of range when it would be seen again');
  const cmb = readFileSync(join(APP, 'mwmechanics', 'combat.cpp'), 'utf8');
  const hit = cmb.slice(cmb.indexOf('getHitContact(const MWWorld::Ptr& actor, float reach)'));
  srcMatch(hit.slice(0, hit.indexOf('OT3-1081: an avatar')), /if \(MWMP::masterUnshown\(target\.getCellRef\(\)\.getRefNum\(\)\)\)\s*continue;/);
});

test('OT3-3383: the simulator says of whom only a Command makes a servant', srcOpts, (t) => {
  const util = readFileSync(join(APP, 'mwmechanics', 'actorutil.cpp'), 'utf8');
  const from = util.indexOf('    bool servesByCommand('), to = util.indexOf('    bool walksWithPlayer(', from);
  assert.ok(from > 0 && to > from, 'actorutil.cpp has no servesByCommand');
  const bindings = readFileSync(join(APP, 'mwmp', 'luabindings.cpp'), 'utf8');
  srcMatch(bindings, /api\["servedByCommand"\][\s\S]{0,120}return isSimPeer\(\)[\s\S]{0,120}servedByCommand\(/);
  // OT3-3566: noted with the player, at one moment. Asked of the packages later, a Command that has just ended reads "serves them for good",
  // and a shopkeeper vanished from every screen that does not show that player, until the next note a second later.
  srcMatch(readFileSync(join(APP, 'mwphysics', 'physicssystem.cpp'), 'utf8'), /setServedPlayer\(ptr\.getCellRef\(\)\.getRefNum\(\), master, MWMechanics::servesByCommand\(ptr\)\);/);
  assert.ok(!bindings.includes('servesByCommand('), 'the bindings read the note, not the packages');
  if (spawnSync(CXX, ['--version']).status !== 0) { t.diagnostic(`no host C++ compiler (${CXX}): the rule itself was not run`); return; }
  const dir = tmpDir('command-');
  writeFileSync(join(dir, 'd.cpp'), `
#include <cstdio>
#include <memory>
#include <vector>
enum class AiPackageTypeId { Wander, Follow, Escort };
struct Ref { int i = 0; bool isSet() const { return i != 0; } };
struct Pkg { AiPackageTypeId type; int target; virtual ~Pkg() = default; Pkg(AiPackageTypeId t, int g) : type(t), target(g) {}
    bool sideWithTarget() const { return type != AiPackageTypeId::Wander; } AiPackageTypeId getTypeId() const { return type; } int getTarget() const { return target; } };
struct AiFollow : Pkg { bool cmd; AiFollow(int g, bool c) : Pkg(AiPackageTypeId::Follow, g), cmd(c) {} bool isCommanded() const { return cmd; } };
using Seq = std::vector<std::shared_ptr<Pkg>>;
struct Stats { const Seq& s; const Seq& getAiSequence() const { return s; } };
namespace MWWorld { struct Ptr; struct Cls { bool isActor() const { return true; } Stats getCreatureStats(const Ptr&) const; }; struct Cell { int i; Ref getRefNum() const { return { i }; } };
struct Ptr { int id = 0; Seq s; bool isEmpty() const { return id == 0; } Cls getClass() const { return {}; } Cell getCellRef() const { return { id }; } }; Stats Cls::getCreatureStats(const Ptr& p) const { return { p.s }; } }
namespace MWMP { static Ref summonerOf(Ref r) { return { r.i == 9 ? 1 : 0 }; } }
static bool isPlayerOrAvatar(int who) { return who == 1 || who == 2; }
${util.slice(from, to)}
int main()
{
    int bad = 0;
    auto check = [&](bool ok, int line) { if (!ok) { ++bad; std::printf("line %d\\n", line); } };
    const auto cmd = std::make_shared<AiFollow>(1, true), hired = std::make_shared<AiFollow>(1, false), boss = std::make_shared<AiFollow>(50, false);
    const auto escort = std::make_shared<Pkg>(AiPackageTypeId::Escort, 2), wander = std::make_shared<Pkg>(AiPackageTypeId::Wander, 0);
    check(servesByCommand({ 5, { cmd, wander } }), __LINE__); // a shopkeeper
    check(servesByCommand({ 5, { cmd, boss } }), __LINE__); // somebody's bodyguard
    check(!servesByCommand({ 5, { hired } }) && !servesByCommand({ 5, { escort } }) && !servesByCommand({ 5, { wander } }), __LINE__);
    check(!servesByCommand({ 5, { cmd, hired } }) && !servesByCommand({ 5, { cmd, escort } }), __LINE__); // a companion all the same
    check(!servesByCommand({ 9, { cmd } }) && !servesByCommand({}), __LINE__); // a summon; nobody
    return bad;
}
`);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-o', join(dir, 'd'), join(dir, 'd.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr?.slice(0, 2000));
  const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout?.slice(0, 1000));
});
