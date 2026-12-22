// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 763: A QUEST PLACES AN NPC WITHIN ITS OWN CELL (Goval Ralen on his bench in
// Godsreach, Karrod back in the throne room, Carnius Magius in the shrine). The sim peer moved the ONE
// NPC everybody sees, so it jumped away from strangers in the middle of their talk with it; and after
// the cell was loaded again the quest's own player had it back on its first spot. In single player it
// stands where the script put it, for good, in that player's game only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const NPC = 70;
const HOMES = { 'actor-homes.json': { [CELL]: { [`c:${NPC}:0`]: 1 } } };
const SPOT = { x: 700, y: -1140, z: 290 }, BENCH = { x: -3731, y: -1848, z: 248 };
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;

/** What a client sends when a script of its player runs Position on the NPC: the claim, then the effect. */
const place = async (w: World, p: Who, at: { x: number; y: number; z: number }): Promise<void> => {
  p.c.sendEvent('ActorAI', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, position: { ...at, rotZ: 1.5 } });
  p.c.sendEvent('ScriptEffect', { ref: R(NPC), cellKey: CELL, kind: 'move', args: { ...at, rotZ: 1.5 }, script: 'matchmakegoval' });
  await settle(400);
  await w.reread();
};
const orders = (w: World): Body[] => evs(w.peer, 'ActorAI').filter((b) => b['position'] !== undefined);
const phaseOf = (w: World, p: Who): string | undefined => w.server.world.playerPhaseKey?.(p.charId, CELL);
const rows = (w: World): Body[] => (w.peerState()?.['variants'] as Body[] | undefined) ?? [];
const poseOf = (w: World, p: Who): unknown => rows(w).find((v) => v['ref'] === K(NPC) && v['phase'] === phaseOf(w, p))?.['pose'];

test('the one NPC of the world stays, the quest\'s player has their own at the place, and each stage its own', async (t) => {
  const w = await questWorld(t, { [NPC]: 'goval ralen' }, { tables: HOMES });
  const a = await w.join('Ada'), b = await w.join('Bo'), c = await w.join('Cy'), d = await w.join('Dee');
  await place(w, a, SPOT);
  assert.equal(orders(w).length, 0, 'the simulator is not told to move the NPC a stranger may be talking to');
  assert.equal(phaseOf(w, b), undefined, 'the stranger still shares the one of the world');
  assert.ok(phaseOf(w, a), 'the quest\'s player has a world of their own here');
  assert.deepEqual(poseOf(w, a), { ...SPOT, rotZ: 1.5 }, 'and the simulator runs their copy where the script put it');
  await place(w, c, BENCH); // a later stage of the same quest
  await place(w, d, SPOT);
  assert.deepEqual([poseOf(w, a), poseOf(w, c), poseOf(w, d)], [{ ...SPOT, rotZ: 1.5 }, { ...BENCH, rotZ: 1.5 }, { ...SPOT, rotZ: 1.5 }], 'three characters, two stages, two copies');
  assert.equal(phaseOf(w, d), phaseOf(w, a), 'the same stage is the same copy');
  assert.equal(rows(w).length, 2);
});

test('it is a fight of their own from that place on, and the death is theirs', async (t) => {
  const w = await questWorld(t, { [NPC]: 'karrod' }, { tables: HOMES });
  const a = await w.join('Ada'), b = await w.join('Bo');
  await place(w, a, SPOT);
  assert.equal(await w.blow(a, NPC), 'forked', 'an NPC their quest placed can be fought (OT3-2137)');
  await settle(300);
  assert.deepEqual(poseOf(w, a), { ...SPOT, rotZ: 1.5 }, 'the fight begins where they see it');
  w.peer.sendEvent('ActorDeath', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: phaseOf(w, a), deathNo: 1, killedRecordId: 'karrod', killerPlayerId: a.id });
  await settle(500);
  assert.equal(w.fact(a, NPC)?.t, 'dead');
  assert.equal(w.fact(b, NPC), undefined);
  assert.equal(phaseOf(w, b), undefined);
});

test('the copy at the place dies without a fight of its own (a guard, a fall): dead for that player only', async (t) => {
  const w = await questWorld(t, { [NPC]: 'goval ralen' }, { tables: HOMES });
  const a = await w.join('Ada'), b = await w.join('Bo');
  await place(w, a, SPOT);
  w.peer.sendEvent('ActorDeath', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: phaseOf(w, a), deathNo: 1, killedRecordId: 'goval ralen', killerPlayerId: a.id });
  await settle(500);
  assert.equal(w.fact(a, NPC)?.t, 'dead', 'it does not stand up again at the next visit');
  assert.equal(w.fact(b, NPC), undefined);
});

test('a script that places its NPC in the middle of a fight moves the one in the fight, with its wounds', async (t) => {
  const w = await questWorld(t, { [NPC]: 'dagoth_ur_2' }, { tables: HOMES });
  const a = await w.join('Ada'), b = await w.join('Bo');
  // Dagoth Ur fights whoever is there, in the shared world: his script sends him to the Heart (s963).
  w.peer.sendEvent('ActorAI', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, combat: a.id });
  await settle(200);
  await place(w, a, SPOT);
  assert.equal(orders(w).length, 1, 'the one they fight is moved');
  assert.equal(phaseOf(w, a), undefined, 'and stays the one they fight');
  // The same in a private fight.
  const w2 = await questWorld(t, { [NPC]: 'dagoth_ur_2' }, { tables: HOMES });
  const c = await w2.join('Cy');
  assert.equal(await w2.blow(c, NPC), 'forked');
  await settle(200);
  const phase = phaseOf(w2, c);
  await place(w2, c, SPOT);
  assert.equal(phaseOf(w2, c), phase, 'the private fight goes on');
  assert.deepEqual(orders(w2).map((o) => o['vphase']), [phase], 'its copy is moved');
  assert.equal(w2.fact(c, NPC)?.t, 'forked');
  void b;
});

/** The same indoors: the engine names the cell in the content's letters, the cell key is lower case. */
const HALL = "akulakhan's chamber";
const indoors = async (t: test.TestContext) => {
  const w = await questWorld(t, { [NPC]: 'dagoth_ur_2' }, { cell: HALL, tables: { 'actor-homes.json': { [HALL]: { [`c:${NPC}:0`]: 1 } } } });
  const put = async (p: Who): Promise<void> => {
    p.c.sendEvent('ActorAI', { ref: R(NPC), cellKey: HALL, epoch: w.epoch, position: { cell: "Akulakhan's Chamber", ...SPOT, rotZ: 0 } });
    p.c.sendEvent('ScriptEffect', { ref: R(NPC), cellKey: HALL, kind: 'move', args: { ...SPOT, rotZ: 0, cellName: "Akulakhan's Chamber" }, script: 'lorkhanheart' });
    await settle(400);
    await w.reread();
  };
  return { w, a: await w.join('Ada'), put };
};

test('indoors it is the same: a copy at the place', async (t) => {
  const { w, a, put } = await indoors(t);
  await put(a);
  assert.equal(orders(w).length, 0);
  assert.deepEqual(rows(w).map((v) => [v['ref'], v['pose']]), [[K(NPC), { ...SPOT, rotZ: 0 }]]);
});

test('indoors in a fight with everybody, the one they fight goes there: Dagoth Ur to the Heart', async (t) => {
  const { w, a, put } = await indoors(t);
  w.peer.sendEvent('ActorAI', { ref: R(NPC), cellKey: HALL, epoch: w.epoch, combat: a.id });
  await settle(200);
  await put(a);
  assert.equal(orders(w).length, 1, 'the order was dropped');
});

// Finding 709: Savile Imayn sells a slave: 1000 gold, PositionCell to the foot of the stairs in the same
// cellar, slaveStatus 2, and slavescript's AiFollow Player.
test('finding 709: set down in the same cell and then told to follow, it follows from that place', async (t) => {
  const w = await questWorld(t, { [NPC]: 'manilian scerius' }, { tables: HOMES });
  w.server.world.acceptScriptOrders = true; // [sharing] scriptClasses on
  const a = await w.join('Ada'), b = await w.join('Bo');
  await place(w, a, SPOT);
  a.c.sendEvent('ScriptEffect', { ref: R(NPC), cellKey: CELL, kind: 'ai', args: { package: 'follow', target: 'player', order: true, x: 0, y: 0, z: 0 }, script: 'slavescript' });
  await settle(400);
  await w.reread();
  assert.deepEqual(rows(w).map((v) => [v['phase'] === phaseOf(w, a), v['follow'], v['pose']]), [[true, a.id, { ...SPOT, rotZ: 1.5 }]], 'one copy, at the stairs, behind its owner');
  assert.equal(phaseOf(w, b), undefined, 'the stranger still finds the slave for sale');
});

test('finding 768: a stranger\'s quest does not pull a brought-in NPC out of somebody else\'s fight', async (t) => {
  const w = await questWorld(t, { [NPC]: 'drarel andus' }, { tables: HOMES });
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
  (doc.enabled ??= {})[K(NPC)] = false; // hidden until a quest shows him
  const a = await w.join('Ada'), b = await w.join('Bo');
  for (const p of [a, b]) p.c.sendEvent('ObjectEnabled', { ref: R(NPC), cellKey: CELL, enabled: true, script: 'drarelandusscript' });
  await settle(300);
  w.peer.sendEvent('ActorAI', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, combat: a.id });
  await settle(200);
  await place(w, b, SPOT);
  assert.equal(orders(w).length, 0, 'the one Ada fights stays where the fight is');
  assert.deepEqual(poseOf(w, b), { ...SPOT, rotZ: 1.5 }, 'Bo has a copy of their own at the place');
  await place(w, a, BENCH);
  assert.equal(orders(w).length, 1, 'Ada\'s own quest moves the one in the fight');
});

test('finding 769: set down again in the middle of the fight, the one their quest had set down before is the same one', async (t) => {
  const w = await questWorld(t, { [NPC]: 'bolvyn venim' }, { tables: HOMES });
  const a = await w.join('Ada'), b = await w.join('Bo');
  await place(w, a, SPOT);
  await place(w, b, SPOT); // a stranger at the same stage
  const old = phaseOf(w, a)!;
  w.peer.sendEvent('ActorHitBy', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: old, by: a.id });
  w.peer.sendEvent('ActorAI', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: old, combat: a.id });
  await settle(200);
  await place(w, a, BENCH);
  const now = phaseOf(w, a)!;
  assert.notEqual(now, old);
  const moved = evs(w.peer, 'VariantRehome').find((e) => e['ref'] === K(NPC) && e['phase'] === old);
  assert.equal(moved?.['toPhase'], now, 'the body they fight goes along, wounds and all');
  assert.deepEqual(orders(w).map((o) => [o['vphase'], (o['position'] as Body)['x']]), [[now, BENCH.x]], 'and is moved to the new place');
  assert.deepEqual(poseOf(w, a), { ...BENCH, rotZ: 1.5 });
  assert.deepEqual(poseOf(w, b), { ...SPOT, rotZ: 1.5 }, 'the stranger has one where their quest put it');
});
