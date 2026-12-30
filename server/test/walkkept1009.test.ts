// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1009, on the walk itself: Brannoc's quest wants somebody dead whom Avis is bringing home at that moment.
// questaudit-sides.test.ts holds the table (whose story goes on); here the one who is killed is the copy that walks behind Avis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '40,40', WHO = 'lost sister';
const REFS = { [CELL]: { 'c:50:0': { id: WHO, ops: ['aifollow'], stages: ['bring_home:50', 'bring_home:70'] } } };
const TABLES = {
  'story-kills.json': { [WHO]: [{ quest: 'wipe_out', index: 50, source: 't' }] },
  'story-talk.json': { [WHO]: [['bring_home', 0, 49], ['bring_home', 50, 69]] },
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': {
    bring_home: { name: 'h', kind: 'faction', stages: [50, 70, 100], branches: [100] },
    wipe_out: { name: 'k', kind: 'faction', stages: [10, 50, 100], branches: [100] },
  },
};
const walks = (w: GroupWorld) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === X && v.state === 'live');
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const counted = (f: Friend) => eventsOf(f.c, 'WorldKillCount').some((v) => v['refId'] === WHO);

const HPP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwmp');
const CXX = process.env.CXX || 'c++';
const rule = !existsSync(join(HPP, 'playersides.hpp')) ? { skip: 'openmw/ is not part of the server image' }
  : spawnSync(CXX, ['--version']).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};

/** Who may hurt `victim`, by the last table this server sent its simulator. */
const mayHurt = (w: GroupWorld, victim: Friend): number[] => {
  const v = (eventsOf(w.peer, 'PvpPairs').at(-1)?.['v'] ?? {}) as Record<string, number[] | Record<string, number>>;
  return Object.values(v[String(victim.id)] ?? {}).map(Number);
};
/** A blow of `by` reaches whoever walks with `walker` only while the two fight each other by consent (findings 525, 963): they agree to it. */
async function agree(w: GroupWorld, by: Friend, walker: Friend): Promise<void> {
  await settle(3_500); // past the grace of an arrival
  by.c.sendEvent('DuelRequest', { name: walker.name });
  walker.c.sendEvent('DuelRequest', { name: by.name });
  await until(() => mayHurt(w, walker).includes(by.id), 'the simulator knows that the two may fight');
}
let deaths = 0;
/** She falls in the simulator, struck by `hitters`. Another player's blow is not handed in when the simulator would have refused it. */
async function falls(w: GroupWorld, walker: Friend, hitters: Friend[]): Promise<void> {
  for (const h of hitters) assert.ok(h.id === walker.id || mayHurt(w, walker).includes(h.id), `${h.name}'s blow would have been refused`);
  const phase = walks(w)[0]!.phase;
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: phase, deathNo: ++deaths, killedRecordId: WHO,
    killerPlayerId: w.server.roster.inWorld().find((p) => p.system === true)!.id, hitters: hitters.map((h) => h.id) });
  await until(() => !walks(w).some((v) => v.phase === phase), 'she fell');
  await settle(500);
}
/** What the friend beside the walk has in their journal: a quest that wants her dead, nothing at all, or the walker's own quest. */
const FRIEND = { 'whose quest wants it': ['wipe_out', 10], 'with no quest at all': undefined, 'on the same quest': ['bring_home', 50] } as const;
const DUELS = { rules: { pvp: true, duels: true } };
async function setOut(t: Parameters<typeof groupWorld>[0], friend: keyof typeof FRIEND, leads = 'the walker') {
  const w = await groupWorld(t, DUELS, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  if (leads === 'the walker') w.party(a, b); else w.party(b, a);
  for (const [f, has] of [[a, ['bring_home', 50]], [b, FRIEND[friend]]] as const) {
    if (!has) continue;
    f.c.sendEvent('JournalEntry', { questId: has[0], index: has[1] });
    await until(() => w.server.playerStore.getCached(f.charId)?.journal?.[has[0]] === has[1], `${f.name} has ${has[0]}`);
  }
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await until(() => walks(w).length === 1, 'the walk');
  await settle(300);
  return { w, a, b };
}
/** Everybody goes away for three passes: whoever only looked on has her back by then (findings 496, 1180). */
async function apart(w: GroupWorld, ...who: Friend[]): Promise<void> { for (const f of who) await w.walk(f, FAR); await settle(6_000); }


for (const [friend, leads] of [['whose quest wants it', 'the walker'], ['whose quest wants it', 'the killer'], ['with no quest at all', 'the walker'], ['on the same quest', 'the walker']] as const) {
  const shared = friend === 'on the same quest';
  test(`finding 1009: a friend ${friend} kills who walks with me: ${shared ? 'the death is shared' : 'my story goes on and the kill is theirs'} (${leads} leads)`, async (t) => {
    const { w, a, b } = await setOut(t, friend, leads);
    await agree(w, b, a);
    await falls(w, a, [b]);
    const kill = { Avis: counted(a), Brannoc: counted(b) };
    await apart(w, a, b);
    const dead = { Avis: own(w, a)?.t === 'dead', Brannoc: own(w, b)?.t === 'dead' };
    assert.deepEqual({ kill, dead }, { kill: { Avis: shared, Brannoc: true }, dead: { Avis: shared, Brannoc: true } });
  });
}

test('finding 2265: for the walker nobody died: she walks on with them at once, from where she was, and the friend has the body', async (t) => {
  const { w, a, b } = await setOut(t, 'with no quest at all');
  await agree(w, b, a);
  await falls(w, a, [b]);
  assert.equal(eventsOf(a.c, 'ActorDeath').length, 0, 'Avis is told of no death');
  assert.equal(eventsOf(b.c, 'ActorDeath').filter((e) => e['mute'] !== true).length, 1, 'Brannoc is, as whose kill it is');
  await until(() => walks(w).length === 1, 'the walk goes on');
  const copy = walks(w)[0]!;
  assert.deepEqual([copy.kind, copy.follow, own(w, a)?.t, own(w, b)?.t], ['escort', a.id, 'forked', 'dead']);
  assert.equal(w.server.playerStore.getCached(b.charId)?.escortGuests, undefined, 'and stays dead for Brannoc');
  assert.ok(w.server.playerStore.getCached(a.charId)?.escortWaits?.[X], 'she would wait for Avis after a logout, as before');
});

test('finding 2265: an enemy on the way, and the walker themselves: as in the original', async (t) => {
  for (const struck of [false, true]) {
    const { w, a, b } = await setOut(t, 'with no quest at all');
    await falls(w, a, struck ? [a] : []);
    assert.deepEqual([counted(a), counted(b), own(w, a)?.t], [true, false, 'dead'], struck ? 'by Avis' : 'by an enemy');
    await apart(w, a, b);
    assert.deepEqual([own(w, a)?.t, own(w, b)?.t], ['dead', undefined]);
    await w.stop();
  }
});

for (const duel of [false, true]) test(`finding 2265: a friend's spell touched her and then an enemy killed her: ${duel ? 'they fought by consent, so it counts' : 'it did nothing, so it is no blow of theirs'}`, async (t) => {
  const { w, a, b } = await setOut(t, 'with no quest at all');
  if (duel) await agree(w, b, a);
  b.me.recentlyUsed = new Map([['a scroll', Date.now()]]);
  b.c.sendEvent('CombatSpellHit', { target: { ref: contentRef(50), cellKey: CELL, epoch: w.epoch }, spellId: 'a scroll', casterId: b.id, beneficial: false,
    effects: [{ id: 'firedamage', magnitude: 5, duration: 1 }], indexes: [0] });
  await until(() => eventsOf(w.peer, 'CombatSpellHit').length === 1, 'the simulator has the spell, and decides');
  await falls(w, a, []);
  const kill = { Avis: counted(a), Brannoc: counted(b) }, walksOn = walks(w).length === 1;
  await apart(w, a, b);
  assert.deepEqual({ kill, walksOn, dead: [own(w, a)?.t === 'dead', own(w, b)?.t === 'dead'] }, { kill: { Avis: !duel, Brannoc: duel }, walksOn: duel, dead: [!duel, duel] });
});

test('finding 2265: friends who agreed to no fight: the rule of the simulator, asked with this server\'s own table, refuses the blow', rule, async (t) => {
  const { w, a, b } = await setOut(t, 'whose quest wants it');
  const lands = (): boolean[] => {
    const dir = tmpDir('walkkept-'), table = [a, b].map((f) => `{ ${f.id}, { ${mayHurt(w, f).join(', ')} } }`).join(', ');
    writeFileSync(join(dir, 'main.cpp'), `#include "playersides.hpp"
#include <cstdio>
int main() {
  MWMP::PvpPairTable pairs; pairs.set({ ${table} });
  // body 1: Avis, 2: Brannoc, 3: who walks with Avis, 4: what Brannoc summoned
  const auto side = [](int body) { return MWMP::playerSideOf(body, [](int b) { return b == 1 ? ${a.id} : b == 2 ? ${b.id} : 0; },
    [](int b) { return b == 3 ? std::vector<int>{ 1 } : b == 4 ? std::vector<int>{ 2 } : std::vector<int>{}; }); };
  for (int by : { 1, 2, 4 }) std::printf("%d", MWMP::playerSidesMayFight(side(by), side(3), pairs.allowed(side(by), side(3))) ? 1 : 0);
}
`);
    const cc = spawnSync(CXX, ['-std=c++17', '-I', HPP, join(dir, 'main.cpp'), '-o', join(dir, 'a.out')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 1500));
    return [...spawnSync(join(dir, 'a.out'), [], { encoding: 'utf8' }).stdout].map((x) => x === '1');
  };
  await until(() => eventsOf(w.peer, 'PvpPairs').length > 0, 'the table');
  assert.deepEqual(lands(), [true, false, false], 'only the walker\'s own blow reaches her');
  await agree(w, b, a);
  assert.deepEqual(lands(), [true, true, true], 'after they agreed, Brannoc\'s does, and what he summoned');
});
