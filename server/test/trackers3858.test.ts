// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 3858: THE HUNT FOR THE TEN TRACKERS (BM_BearHunt2) THAT A CLOSED PAGE ENDED FOR GOOD. The game's files hold weretracker2Script, which
// nothing runs, beside the trackers' own script. It writes the same two globals, so they passed for the world's, no tracker was a counted
// one, and none of what findings 636, 890 and 1555 do for the hunters was done for them: the one alive went with its hunter, the one killed
// as the page closed was never counted, and with `trackercount` at 3 the game places no more.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, GROUP_CELL as CELL, type Body } from './partygroup';
import { ContentTable } from '../src/core/content-table';
import { DeathScenes } from '../src/core/deathscene';
import { WorldState } from '../src/core/worldstate';
import { tmpDataDir } from './helpers';

const REC = 'skaal_tracker', G = ['trackercount', 'trackersdead'], CONFIG = { sharing: { scriptClasses: true } };
const twin = (run: string, why: string) => ({
  weretrackerscript: { run: 'client', why: ['story-global'], attachedTo: ['marker'], analysis: { globalsRead: G, globalsWritten: ['trackercount'] } },
  weretrackerstatscript: { run: 'client', why: ['story-global'], attachedTo: [REC, 'townsman'], analysis: { onDeath: true, globalsRead: G, globalsWritten: G } },
  weretracker2script: { run, why: [why], attachedTo: [], analysis: { onDeath: true, globalsRead: G, globalsWritten: G } },
});
const TABLES = { 'script-classes.json': twin('both', 'unreferenced') };
const quick = (t: test.TestContext): void => {
  const was = [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS, WorldState.UNSENT_MS] as const;
  [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS, WorldState.UNSENT_MS] = [1500, 200, 200, 100, 0];
  t.after(() => { [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS, WorldState.UNSENT_MS] = was; });
};

test('finding 3858: a script that nothing runs makes no global the world\'s; one that the world runs, or everybody, does', async () => {
  const ct = await ContentTable.load(tmpDataDir());
  ct.setScriptClasses(twin('both', 'unreferenced') as never);
  assert.deepEqual([ct.countsForCharacter(REC), ct.deathCounterOf(REC), ct.storyGlobals?.has('trackercount')], [true, 'trackersdead', true]);
  for (const [run, why] of [['both', 'ambient'], ['world', 'day-counter']] as const) {
    ct.setScriptClasses(twin(run, why) as never);
    assert.deepEqual([ct.countsForCharacter(REC), ct.storyGlobals?.has('trackercount')], [false, false], run);
  }
});

for (const killed of [true, false]) test(`finding 3858: a tracker ${killed ? 'killed as the page closed stands again' : 'still alive waits'} for its hunter`, async (t) => {
  quick(t);
  const w = await groupWorld(t, CONFIG, {}, TABLES), b = await w.join('Brannoc');
  const at = { recordId: REC, cellKey: CELL, x: 4100, y: 4100, z: 33, rotZ: 0, count: 1, actor: true };
  b.c.sendEvent('ObjectSpawnRequest', { tempId: 1, ...at });
  await until(() => eventsOf(w.peer, 'QuestSpawn').length === 1, 'the simulator is asked');
  w.peer.sendEvent('ObjectSpawnRequest', { tempId: 100, ...at, forId: b.id });
  type Row = { netId: number; recordId: string };
  const cells = (w.server.world as unknown as { cells: { get(k: string): Promise<{ placed: Record<string, Row> }> } }).cells;
  const rows = async (): Promise<Row[]> => Object.values((await cells.get(CELL)).placed).filter((r) => r.recordId === REC);
  await settle();
  const [one] = await rows();
  if (killed) {
    w.peer.sendEvent('ActorDeath', { net: one!.netId, cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: REC, killerPlayerId: b.id, hitters: [b.id] });
    await until(() => eventsOf(b.c, 'ActorOnDeath').length === 1, 'their script is told');
  }
  await b.c.close();
  await settle(700);
  w.server.world.sweepPrivateSpawns();
  await settle();
  await w.join('Brannoc', true);
  await settle();
  for (let i = 0; i < 3; i++) { w.server.world.sweepPrivateSpawns(); await settle(300); }
  if (killed) assert.equal(eventsOf(w.peer, 'QuestSpawn').length, 2, 'asked for once more');
  else assert.deepEqual((await rows()).map((r) => r.netId), [one!.netId], 'the very same one');
});

// The third of the first three fell beyond a cell's border, a few steps from where the hunt goes on: its death was kept, and shown to nobody.
for (const [x, seen] of [[8300, true], [15_000, false]] as const) test(`finding 3858: a death nobody counted is shown again across a cell's border${seen ? '' : ', but not from far off'}`, async (t) => {
  quick(t);
  const X = 'c:50:1', isX = (e: Body): boolean => JSON.stringify(e).includes('"index":50') && e['mute'] !== true;
  const w = await groupWorld(t, CONFIG, { [CELL]: { 'c:50:0': { id: 'townsman' } } }, { ...TABLES, 'actor-homes.json': { [CELL]: { 'c:50:0': [7000, 4096] } } });
  const a = await w.join('Avis');
  await w.walk(a, '6,6');
  w.server.playerStore.update(a.charId, (d) => { ((d.facts ??= {})[CELL] ??= {})[X] = { t: 'dead' }; d.deathScenes = [{ cell: CELL, ref: X, rec: 'townsman', fx: true }]; });
  a.c.inbox.events.length = 0;
  a.c.sendCellChange('1,0', x, 4096, 0);
  await until(() => a.me.cellKey === '1,0' && a.me.pose?.x === x, 'beside it');
  const deaths = (): number => eventsOf(a.c, 'ActorDeath').filter(isX).length;
  if (seen) await until(() => deaths() === 1, 'it falls once more', 6000); else { await settle(2500); assert.equal(deaths(), 0); }
});
