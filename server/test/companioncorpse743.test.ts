// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 743): a companion, or an escorted NPC, who dies: whoever walked with them can search
// the body, and what the character gave them is on it. Before, the body refused everybody.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:60:1', NEXT = '0,1';
const REFS = { [CELL]: { 'c:60:0': { id: 'hired sword' } } };
const GEAR = [{ id: 'iron_cuirass', n: 1 }, { id: 'steel longsword', n: 1 }];
type Item = { id: string; n: number };
const ref = contentRef(60);
const bag = (items: Item[] | undefined) => Object.fromEntries((items ?? []).map((i) => [i.id, i.n]));
const copyOf = (w: GroupWorld, f: Friend, cell: string) => w.server.world.variants.inCell(cell)
  .find((v) => v.refKey === X && v.state === 'live' && v.phase === w.server.world.avatarPhaseKey(f.me, cell));
const epochs = new Map<string, number>();
/** The peer reads a body as it stands there: the gear its record gives it. */
function answerSeeds(w: GroupWorld, onBody: Item[] = GEAR): void {
  epochs.clear(); epochs.set(CELL, w.epoch);
  w.peer.ws.on('message', () => {
    for (const e of w.peer.inbox.events.splice(0)) {
      const v = e.value as Body;
      if (e.name === 'ActorAuthorityGrant') epochs.set(v['cellKey'] as string, v['epoch'] as number);
      if (e.name === 'ContainerSeedAsk') w.peer.sendEvent('ContainerOpen', { cellKey: v['cellKey'] as string, ref, ...(v['vphase'] !== undefined ? { vphase: v['vphase'] as string } : {}), contents: onBody });
    }
  });
}
/** Opens the NPC; undefined = no answer (the window stays empty). */
async function search(f: Friend, cell: string): Promise<Record<string, number> | undefined> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { cellKey: cell, ref, contents: GEAR });
  const st = await f.c.waitEvent('ContainerState', undefined, 4000).catch(() => undefined);
  return st && bag((st.value as { items: Item[] }).items);
}
let op = 0;
async function move(f: Friend, cell: string, kind: 'put' | 'take', itemId: string, n: number): Promise<boolean> {
  const opId = ++op;
  f.c.sendEvent('ContainerOpRequest', { cellKey: cell, ref, opId, op: kind, itemId, n });
  return ((await f.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId, 6000)).value as Body)['ok'] === true;
}
const holds = (w: GroupWorld, f: Friend, items: Item[]) => w.server.playerStore.update(f.charId, (d) => { d.inventory = items; });
const hire = async (w: GroupWorld, f: Friend) => {
  assert.equal(w.server.world.onEscortOrder?.(f.me, CELL, CELL, X), 'forked');
  await settle(300);
};
const cross = async (w: GroupWorld, f: Friend, from: string, to: string) => {
  const K = copyOf(w, f, from)!.phase;
  await w.walk(f, to);
  w.peer.sendCellChange(to, 4096, 12288, 0);
  await until(() => epochs.has(to), `the peer holds ${to}`);
  w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch: epochs.get(from)!, ref, vphase: K, toCellKey: to, x: 4096, y: 12000, z: 0, rotZ: 0 });
  await until(() => copyOf(w, f, to) !== undefined, `${f.name}'s companion in ${to}`);
};
const dies = async (w: GroupWorld, f: Friend, cell: string) => {
  w.peer.sendEvent('ActorDeath', { ref, cellKey: cell, epoch: epochs.get(cell)!, vphase: copyOf(w, f, cell)!.phase, deathNo: 1, killedRecordId: 'hired sword' });
  await until(() => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t === 'dead', 'the companion is dead for its owner');
  await settle(300);
};

test('finding 743: what a companion was given is on its body, where it fell and at its place later', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answerSeeds(w);
  const a = await w.join('Avis'), c = await w.join('Cyra');
  holds(w, a, [{ id: 'potion_heal', n: 5 }]);
  await hire(w, a);
  await search(a, CELL);
  assert.equal(await move(a, CELL, 'put', 'potion_heal', 5), true);
  assert.equal(await move(a, CELL, 'take', 'iron_cuirass', 1), true);
  await cross(w, a, CELL, NEXT);
  await dies(w, a, NEXT);
  assert.deepEqual(await search(a, NEXT), { 'steel longsword': 1, potion_heal: 5 }, 'where it fell');
  assert.equal(await move(a, NEXT, 'take', 'potion_heal', 3), true);
  await w.walk(a, CELL);
  assert.deepEqual(await search(a, CELL), { 'steel longsword': 1, potion_heal: 2 }, 'the body at its place');
  assert.deepEqual(await search(c, CELL), bag(GEAR), 'Cyra meets it alive, with its own things');
});

test('finding 743: nobody looked into it while it lived: the body has the gear it wore', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answerSeeds(w);
  const a = await w.join('Avis');
  await hire(w, a);
  await dies(w, a, CELL);
  assert.deepEqual(await search(a, CELL), bag(GEAR));
  assert.equal(await move(a, CELL, 'take', 'iron_cuirass', 1), true);
  assert.deepEqual(await search(a, CELL), { 'steel longsword': 1 }, 'once');
});

test('finding 743: a friend on the walk finds the NPC\'s own gear on it, never what its owner gave it or took', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answerSeeds(w);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  holds(w, a, [{ id: 'potion_heal', n: 5 }]);
  await hire(w, a);
  await search(a, CELL);
  await move(a, CELL, 'put', 'potion_heal', 5);
  await move(a, CELL, 'take', 'iron_cuirass', 1);
  await dies(w, a, CELL);
  assert.deepEqual(await search(b, CELL), { 'steel longsword': 1 });
  assert.equal(await move(b, CELL, 'take', 'potion_heal', 1), false);
  assert.deepEqual(await search(a, CELL), { 'steel longsword': 1, potion_heal: 5 });
});

// "Rabinna's Inner Beauty" (MV_SlaveMule): Rabinna's own script puts the 20 moon sugar the quest is about on
// her body when she dies on the way.
for (const early of [true, false]) test(`finding 743: what the walker's own death script adds is on the body too (script ${early ? 'before' : 'after'} the holder's answer)`, async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answerSeeds(w);
  const a = await w.join('Avis'), c = await w.join('Cyra');
  await hire(w, a);
  await cross(w, a, CELL, NEXT);
  await w.walk(c, NEXT);
  const adds = (f: Friend) => f.c.sendEvent('ScriptEffect', { kind: 'additem', ref, cellKey: NEXT, script: 'rabinna_death', args: { item: 'Ingred_Moon_Sugar_01', count: 20 } });
  if (early) w.server.world.onVariantDeath = ((was) => (d) => { was?.(d); a.c.inbox.events.length = 0; adds(a); })(w.server.world.onVariantDeath);
  await dies(w, a, NEXT);
  if (!early) { adds(a); await settle(200); }
  adds(a); // OnDeath runs once
  adds(c); // not their walk
  await settle(200);
  assert.deepEqual(await search(a, NEXT), { ...bag(GEAR), ingred_moon_sugar_01: 20 });
  assert.equal(w.server.playerStore.getCached(c.charId)?.followerPacks, undefined);
});

test('finding 743: with script classes off the sim peer ran the death script too: its item is on the body once (finding 646)', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answerSeeds(w, [...GEAR, { id: 'ingred_moon_sugar_01', n: 20 }]);
  const a = await w.join('Avis');
  await hire(w, a);
  await dies(w, a, CELL);
  a.c.sendEvent('ScriptEffect', { kind: 'additem', ref, cellKey: CELL, script: 'rabinna_death', args: { item: 'Ingred_Moon_Sugar_01', count: 20 } });
  a.c.sendEvent('ContainerOpRequest', { cellKey: CELL, ref, opId: ++op, op: 'put', itemId: 'ingred_moon_sugar_01', n: 20, script: true }); // the engine's own report of it
  await settle(300);
  assert.deepEqual(await search(a, CELL), { ...bag(GEAR), ingred_moon_sugar_01: 20 });
});

const REFS_Q = { [CELL]: { 'c:60:0': { id: 'hired sword', stages: ['pilgrimage:10'] } } };
test('finding 743: a friend who only came along, without the quest, finds nothing on it (finding 496)', async (t) => {
  const w = await groupWorld(t, {}, REFS_Q);
  answerSeeds(w);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})['pilgrimage'] = 10; }, 'soon');
  w.party(a, b);
  await settle();
  await hire(w, a);
  await dies(w, a, CELL);
  assert.deepEqual(await search(a, CELL), bag(GEAR));
  assert.equal(await search(b, CELL), undefined);
  assert.equal(w.server.playerStore.getCached(b.charId)?.followerPacks, undefined);
});

test('finding 743: the NPC\'s own quest item is paid at the death and not on the body; one its owner gave it stays', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answerSeeds(w, [...GEAR, { id: 'sealed letter', n: 1 }]);
  w.server.world.isQuestItem = (id) => id === 'sealed letter' || id === 'old map';
  const a = await w.join('Avis');
  await hire(w, a);
  await search(a, CELL);
  w.server.playerStore.getCached(a.charId)!.followerPacks![X]!.items.push({ id: 'old map', n: 1 }, { id: 'sealed letter', n: 1 }); // as given
  await dies(w, a, CELL);
  assert.deepEqual(await search(a, CELL), { ...bag(GEAR), 'old map': 1, 'sealed letter': 1 });
});
