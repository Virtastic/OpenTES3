// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1555, the rest: THE SERVER STOPS BETWEEN A HUNTER'S DEATH AND ITS COUNT. The next server finds the body in the record and nobody
// who waits for the count. BM_Ceremony2 ends at a `huntercount` of zero and nowhere else: one hunter too few is as final as one too many.
// The stop is a kill: the data directory is copied while the first server runs, and the second one starts on the copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync } from 'node:fs';
import { groupWorld, settle, until, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { tmpDataDir } from './helpers';
import { WorldState } from '../src/core/worldstate';
import { DeathScenes } from '../src/core/deathscene';

const REC = 'skaal_hunter';
const CONFIG = { sharing: { scriptClasses: true } };
const TABLES = { 'script-classes.json': {
  hunterscript: { run: 'client', analysis: { globalsRead: ['huntercount', 'huntersdead'], globalsWritten: ['huntercount'] } },
  hunter2script: { run: 'client', attachedTo: [REC], analysis: { onDeath: true, globalsRead: ['huntercount', 'huntersdead'], globalsWritten: ['huntersdead', 'huntercount'] } },
} };
type Row = { netId: number; recordId: string; owner?: { reading?: unknown } };
const rows = async (w: GroupWorld): Promise<Row[]> => Object.values((await (w.server.world as unknown as { cells: { get(k: string): Promise<{ placed: Record<string, Row> }> } }).cells.get(CELL)).placed);

async function hunt(t: test.TestContext, hunters: number) {
  const was = WorldState.UNSENT_MS;
  t.after(() => { WorldState.UNSENT_MS = was; });
  const w = await groupWorld(t, CONFIG, {}, TABLES), b = await w.join('Brannoc');
  for (let i = 0; i < hunters; i++) {
    const at = { recordId: REC, cellKey: CELL, x: 4100 + i * 50, y: 4100, z: 33, rotZ: 0, count: 1, actor: true };
    const had = eventsOf(w.peer, 'QuestSpawn').length;
    b.c.sendEvent('ObjectSpawnRequest', { tempId: i, ...at });
    await until(() => eventsOf(w.peer, 'QuestSpawn').length > had, 'the simulator is asked');
    w.peer.sendEvent('ObjectSpawnRequest', { tempId: 100 + i, ...at, forId: b.id });
    await settle();
  }
  const all = await rows(w);
  assert.equal(all.length, hunters);
  all.forEach((h, i) => w.peer.sendEvent('ActorDeath', { net: h.netId, cellKey: CELL, epoch: w.epoch, deathNo: i + 1, killedRecordId: REC, killerPlayerId: b.id, hitters: [b.id] }));
  await until(() => eventsOf(b.c, 'ActorOnDeath').length === hunters, 'their script reads the deaths');
  return { w, b };
}
const counts = async (f: Friend, dead: number, left: number): Promise<void> => {
  f.c.sendEvent('GlobalVarUpdate', { name: 'huntersdead', value: dead });
  f.c.sendEvent('GlobalVarUpdate', { name: 'huntercount', value: left });
  await settle();
};
async function killed(t: test.TestContext, w: GroupWorld): Promise<{ next: GroupWorld; me: Friend }> {
  await w.server.flush();
  const copy = tmpDataDir();
  cpSync(w.dataDir, copy, { recursive: true });
  await w.stop();
  const next = await groupWorld(t, CONFIG, {}, TABLES, copy);
  return { next, me: await next.join('Brannoc', true) };
}
async function comeAgain(w: GroupWorld): Promise<string[]> {
  await settle();
  for (let i = 0; i < 3; i++) { w.server.world.sweepPrivateSpawns(); await settle(400); } // one pass takes the dead one away, the next asks
  return eventsOf(w.peer, 'QuestSpawn').map((e) => String(e['recordId']));
}

test('finding 1555: the server was killed before the page had counted the hunter: it stands again', async (t) => {
  const { w } = await hunt(t, 1);
  WorldState.UNSENT_MS = 0;
  const { next } = await killed(t, w);
  assert.deepEqual(await comeAgain(next), [REC]);
});

test('finding 1555: ... after the count: it is gone', async (t) => {
  const { w, b } = await hunt(t, 1);
  await counts(b, 1, -1);
  WorldState.UNSENT_MS = 0;
  const { next } = await killed(t, w);
  assert.deepEqual(await comeAgain(next), []);
  assert.deepEqual((await rows(next)).filter((r) => r.owner?.reading !== undefined), [], 'and nothing is left to judge');
});

test('finding 1555: ... two had fallen and the page had counted one: one stands again', async (t) => {
  const { w, b } = await hunt(t, 2);
  await counts(b, 1, -1);
  WorldState.UNSENT_MS = 0;
  const { next } = await killed(t, w);
  assert.deepEqual(await comeAgain(next), [REC]);
});

test('finding 1555: ... the page counted it while there was no server, and its next session says so: nothing stands again', async (t) => {
  const { w } = await hunt(t, 1);
  const { next, me } = await killed(t, w);
  assert.deepEqual(await comeAgain(next), [], 'the outbox may still have it');
  await counts(me, 1, -1);
  WorldState.UNSENT_MS = 0;
  assert.deepEqual(await comeAgain(next), []);
});

// s2202, 26 December: alone in the tomb, gone half a second after the kill. The cell left memory before anybody noted what was owed.
test('finding 1555: ... the last one there leaves before the page has counted it: it stands again when they are back', async (t) => {
  const { w, b } = await hunt(t, 1), inside = w.server.world as unknown as { cells: { getCached(k: string): unknown }; roster: { interest: { occupied?: (k: string) => boolean } } };
  await b.c.close();
  await settle(400);
  // the simulator lets the cell go some seconds after the last player; here at once, before the death's time on the screen is over
  inside.roster.interest.occupied = () => false;
  w.server.world.onCellVacated(CELL);
  await until(() => inside.cells.getCached(CELL) === undefined, 'the cell is out of memory');
  await settle(WorldState.DEATH_SHOW_MS + 500);
  delete inside.roster.interest.occupied;
  WorldState.UNSENT_MS = 0;
  await w.join('Brannoc', true);
  assert.deepEqual((await comeAgain(w)).slice(1), [REC]);
});

test('finding 1555: ... a hunter whose count never came is not waited for with the next one: that one\'s count is the next number', (t) => {
  const was = DeathScenes.KEEP_MS;
  t.after(() => { DeathScenes.KEEP_MS = was; });
  const late: (() => void)[] = [], marks: [string, number | undefined][] = [];
  const d = new DeathScenes<{ id: number; charId: string }>({ doc: () => undefined, update: () => {}, sees: () => true, near: () => true, at: () => undefined, stagesOf: () => undefined, does: () => true,
    counter: () => ({ g: 'huntersdead', now: 4 }), reading: (_c, ref, until) => { marks.push([ref, until?.n]); }, deadIn: () => [], finished: () => false,
    dead: () => true, play: () => true, schedule: (fn) => { late.push(fn); }, showMs: () => 0 });
  const p = { id: 1, charId: 'x' };
  d.onSpawnDeath(p, CELL, 'n:1', REC);
  d.onSpawnDeath(p, CELL, 'n:2', REC);
  assert.deepEqual(marks, [['n:1', 5], ['n:2', 6]], 'two at once');
  for (const f of late.splice(0)) f(); // both were on the screen long enough
  DeathScenes.KEEP_MS = 0; // and that is a while ago
  marks.length = 0;
  d.onSpawnDeath(p, CELL, 'n:3', REC);
  assert.deepEqual(marks, [['n:3', 5]]);
});
