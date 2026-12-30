// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2761: A RIDDLE SOLVED ONCE WAS SOLVED FOR EVERYBODY, AND A RESTART SHUT THE WAY BEHIND WHOEVER WAS PAST IT.
// Nchuleftingth's Test of Pattern has three cranks and one wall; behind the wall lie the Lower Levels, which have no other door. The right
// crank ran on the sim peer: the wall went for all, for good after the second visit; and before that a restart put it back with
// the crank on the other side. Now the crank is each character's own, its "done" is kept, and nobody beyond the wall finds it shut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { groupWorld, contentRef, settle, GROUP_CELL } from './partygroup';
import type { TestClient } from './helpers';
import type { CellDoc } from '../src/persist/cellstore';

const HERE = dirname(fileURLToPath(import.meta.url));
const MW = [process.env.OMW_MWDATA, join(HERE, '..', '..', 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Bloodmoon.esm')));
const SCANNER = join(HERE, '..', 'tools', 'scan-quests.mjs');
const CRANK = 20, WALL = 21, KEY = 'c:21:1'; // the tables name Morrowind.esm 0, the session's content list 1
const NEAR = 1000, BEYOND = 6000;
type Cell = { cellKey: string; disabled: string[]; memberVars?: Record<string, Record<string, number>> };

const TABLES = {
  'script-classes.json': { rightcrank: { run: 'client', why: ['moves-away'], attachedTo: ['crank'], analysis: { readsPlayer: [], globalsRead: [], globalsWritten: [],
    refWrites: ['disable', 'moveworld', 'rotate'], onActivate: true, onDeath: false,
    movesAway: { local: 'doonce', value: 2, refs: { [GROUP_CELL]: { [`c:${WALL}:0`]: { at: [4096, 4096], from: [500, 4096] } } } } } } },
  'client-local-refs.json': { [GROUP_CELL]: { [`c:${CRANK}:0`]: 'rightcrank' } },
  'menu-locals.json': { [GROUP_CELL]: { [`c:${CRANK}:0`]: { doonce: [1], counter: ['*'] } } },
};
const world = (t: Parameters<typeof groupWorld>[0], again?: string) =>
  groupWorld(t, { sharing: { scriptClasses: true } }, { [GROUP_CELL]: { 'c:99:0': { id: 'other' } } }, TABLES, again);
const enter = async (c: TestClient, x: number): Promise<Cell> => {
  c.inbox.events.length = 0;
  c.sendCellChange('40,40', 40 * 8192 + 4096, 40 * 8192 + 4096, 0);
  await settle();
  c.sendCellChange(GROUP_CELL, x, 4096, 0);
  return (await c.waitEvent('WorldCellState', (v) => (v as Cell).cellKey === GROUP_CELL)).value as Cell;
};
/** What the page of the original's script sends as it turns the crank and, on a later visit, hides the wall. */
const turn = async (c: TestClient, doOnce: number): Promise<void> => {
  c.sendEvent('MemberVarUpdate', { ref: contentRef(CRANK), cellKey: GROUP_CELL, name: 'counter', value: 3.5 });
  c.sendEvent('MemberVarUpdate', { ref: contentRef(CRANK), cellKey: GROUP_CELL, name: 'doOnce', value: doOnce });
  if (doOnce === 2) c.sendEvent('ObjectEnabled', { ref: contentRef(WALL), cellKey: GROUP_CELL, enabled: false, script: 'rightcrank' });
  await settle();
};

test('finding 2761: the wall is gone for whoever turned the crank, after a restart too, and for nobody else', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  assert.deepEqual((await enter(a.c, NEAR)).disabled, [], 'the wall stands');
  await turn(a.c, 1);
  assert.deepEqual((await enter(a.c, NEAR)).disabled, [], 'half a turn is none');
  await turn(a.c, 2);
  assert.deepEqual((await enter(a.c, NEAR)).disabled, [KEY], 'turned: out of the way');
  assert.deepEqual((await enter(b.c, NEAR)).disabled, [], 'the next one has the riddle before them');
  await w.stop();

  const again = await world(t, w.dataDir);
  const a2 = await again.join('Avis', true), b2 = await again.join('Brannoc', true);
  const back = await enter(a2.c, NEAR);
  assert.deepEqual(back.disabled, [KEY], 'after a restart as well');
  assert.equal(Object.entries(back.memberVars?.['c:20:1'] ?? {}).find(([k]) => k.toLowerCase() === 'doonce')?.[1], 2, 'and the crank says it is done');
  assert.deepEqual((await enter(b2.c, NEAR)).disabled, []);
});

test('finding 2761: who stands beyond the wall is not shut in, whoever opened it for them', async (t) => {
  const w = await world(t);
  const b = await w.join('Brannoc'); // followed a friend past it, or passed when it was still everybody's
  assert.deepEqual((await enter(b.c, BEYOND)).disabled, [KEY], 'out of the rooms behind it: the way is open');
  assert.deepEqual((await enter(b.c, NEAR)).disabled, [], 'from the front the riddle is theirs to solve');
});

test('finding 2761: "gone for everybody" of an older world is forgotten; the sim peer has the wall out of its people\'s way', async (t) => {
  const old = await world(t);
  old.server.world.setSharedEnabled(GROUP_CELL, KEY, false);
  await settle();
  await old.stop();
  const w = await world(t, old.dataDir);
  const b = await w.join('Brannoc');
  assert.deepEqual((await enter(b.c, NEAR)).disabled, []);
  w.peer.sendEvent('ObjectEnabled', { ref: contentRef(WALL), cellKey: GROUP_CELL, enabled: false, script: 'rightcrank' });
  await settle();
  assert.deepEqual((await enter(b.c, NEAR)).disabled, [], 'nor does the simulator\'s word take it away again');
  w.peer.inbox.events.length = 0;
  await w.server.world.sendCellState([...w.server.roster.inWorld()].find((p) => p.system)!, GROUP_CELL);
  const seen = (await w.peer.waitEvent('WorldCellState', (v) => (v as Cell).cellKey === GROUP_CELL)).value as Cell;
  assert.deepEqual(seen.disabled, [KEY], 'a companion walks through');

  // The cell is reset (by staff, or on its schedule): such a frame shows again whatever it does not list.
  w.peer.inbox.events.length = 0;
  const cells = (w.server.world as unknown as { cells: { resetCell(k: string): Promise<CellDoc> } }).cells;
  w.server.world.sendCellSnapshot(GROUP_CELL, await cells.resetCell(GROUP_CELL));
  const reset = (await w.peer.waitEvent('CellSnapshotReplace', (v) => (v as Cell).cellKey === GROUP_CELL)).value as Cell;
  assert.deepEqual(reset.disabled, [KEY], 'after a reset too');
});

type Away = { local: string; value: number; target: string } | null;
test('finding 2761: the scanner finds a script that moves something away for good', async () => {
  const { movesAway, menuLocals } = await import(SCANNER) as unknown as { movesAway: (t: string) => Away; menuLocals: (t: string) => Record<string, unknown[]> };
  const S = (visit: string, more = '') => `begin x\nshort done\nfloat t\nif ( CellChanged == 1 )\n${visit}\nendif\nif ( OnActivate == 1 )\nset done to 1\nendif\n"wall"->MoveWorld Y 80\nset t to t + GetSecondsPassed\nif ( t > 6 )\nset done to 2\nendif\n${more}\nend`;
  const HIDE = 'if ( done == 2 ) ;gone\n"wall"->Disable\nendif';
  assert.deepEqual(movesAway(S(HIDE)), { local: 'done', value: 2, target: 'wall' });
  assert.deepEqual(menuLocals(S(HIDE)), { done: [1], t: ['*'] }, 'the end of the move is kept, the way there is not');
  assert.equal(movesAway(S(HIDE.replace('"wall"', '"door"'))), null, 'not what it moved');
  assert.equal(movesAway(S(HIDE, '"wall"->Enable')), null, 'it may come back');
  assert.equal(movesAway(S('if ( done == 2 )\n"wall"->Disable\nset done to 0\nendif')), null, 'more than hiding it');
  assert.equal(movesAway(S('set done to 0')), null);
});

test('finding 2761 on the retail masters: Nchuleftingth, alone, with its wall between the crank and the Lower Levels', MW ? {} : { skip: 'no retail data' }, async () => {
  const { movesAway, load, scan } = await import(SCANNER) as unknown as { movesAway: (t: string) => Away;
    load: (f: string[]) => { scripts: Map<string, string> }; scan: (f: string[]) => { scriptClasses: Record<string, { run: string; why: string[]; analysis: { movesAway?: unknown } }>; clientLocals: Record<string, Record<string, string>> } };
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f));
  assert.deepEqual([...load(files).scripts].filter(([, x]) => movesAway(x)).map(([id]) => id.toLowerCase()), ['nchulfetingthright']);
  const { scriptClasses, clientLocals } = scan(files), cell = 'nchuleftingth, test of pattern', row = scriptClasses['nchulfetingthright']!;
  assert.deepEqual([row.run, row.why], ['client', ['moves-away']]);
  assert.deepEqual(row.analysis.movesAway, { local: 'doonce', value: 2, refs: { [cell]: { 'c:193160:0': { at: [-512, 0], from: [-1775, 7] } } } });
  assert.equal(clientLocals[cell]?.['c:377940:0'], 'nchulfetingthright', 'its numbers are the character\'s own');
});
