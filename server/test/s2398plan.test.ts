// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2398 (OT3-3531) without a browser: what "there once" is, when the moment counts, the store's sweep, and the ground at the border in the retail files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';
import { landOf } from './landof';

type At = { x: number; y: number; z: number };
type Room = { cell: string; stands: boolean; load: number };
type Moment = { swept: number; crossed: number | null; laid: number; killed: number; sweeps: (number | null)[]; disk: Room[]; stopped: boolean };
interface Scen { LEFT: string; CAME: string; BORDER_X: number; LOAD: number; HOME: At; WAY: At[]; B_AT: Record<string, At>; SWEEP_MS: number; SAFE_MS: number; serverRules: string;
  serverEnv(): Record<string, string>; roomOf(cell: string, doc: object, key: string, owner: string): Room; judgeOnce(s: { rooms: Room[]; pack: number }): string | null; judgeMoment(m: Moment): string | null; judgeCrossing(s: { crossed: number | null; disk: Room[] }): string | null }
const file = scenarioFile('s2398'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2398: the animal in no square, in two, or short of its load is a fault', { skip: gone }, async () => {
  await checkParts('s2398');
  const { judgeOnce, LEFT, CAME, LOAD } = await load(), left = { cell: LEFT, stands: true, load: LOAD }, came = { ...left, cell: CAME };
  assert.equal(judgeOnce({ rooms: [came], pack: 0 }), null);
  assert.equal(judgeOnce({ rooms: [{ ...came, load: LOAD - 1 }], pack: 1 }), null, 'one taken back by its owner');
  assert.match(judgeOnce({ rooms: [], pack: 0 })!, /is gone, 0 potions/, 'before OT3-3531: laid down in the square it had left');
  assert.match(judgeOnce({ rooms: [left, came], pack: 0 })!, new RegExp(`2 times, ${2 * LOAD} potions`), 'before OT3-3531: in the square it had come to');
  assert.match(judgeOnce({ rooms: [came], pack: 1 })!, /there once, 6 potions/);
  assert.match(judgeOnce({ rooms: [{ ...came, load: 0 }], pack: 0 })!, /0 potions/);
  assert.ok(judgeOnce({ rooms: [came, { cell: LEFT, stands: false, load: LOAD }], pack: 0 }), 'its load alone stayed behind');
});

test("s2398: the load is read where the server keeps it: the row of an animal with its purse, else the owner's own copy", { skip: gone }, async () => {
  const { roomOf, LEFT, LOAD } = await load(), key = 'n:5', put = [{ id: 'P_Restore_Health_S', n: LOAD }], placed = { [key]: { owner: { charId: 'avis' } } };
  assert.deepEqual(roomOf(LEFT, { placed, containers: { [key]: { items: put, gold: 0, stateSeq: 2, views: { avis: { items: [], stateSeq: 1 } } } } }, key, 'avis'), { cell: LEFT, stands: true, load: LOAD }, 'a purse, though empty: one row for everybody');
  const own = { placed, containers: { [key]: { items: [], stateSeq: 1, views: { avis: { items: put, stateSeq: 2 }, brannoc: { items: [], stateSeq: 1 } } } } };
  assert.deepEqual(roomOf(LEFT, own, key, 'avis'), { cell: LEFT, stands: true, load: LOAD }, 'no purse: their own copy');
  assert.deepEqual(roomOf(LEFT, { placed, containers: { [key]: { items: put, stateSeq: 1 } } }, key, 'avis'), { cell: LEFT, stands: true, load: LOAD }, 'no purse and no copy: the row itself');
  assert.deepEqual(roomOf(LEFT, { ...own, placed: {} }, key, 'avis'), { cell: LEFT, stands: false, load: LOAD }, 'the pack without the animal');
  assert.deepEqual(roomOf(LEFT, {}, key, 'avis'), { cell: LEFT, stands: false, load: 0 });
});

test('s2398: parted before the bottle is the fault too, by where the animal stands alone', { skip: gone }, async () => {
  const { judgeCrossing, LEFT, CAME, LOAD } = await load(), left = { cell: LEFT, stands: true, load: LOAD }, came = { ...left, cell: CAME }, crossed = 9_000;
  for (const disk of [[left], [came], [{ ...left, load: 0 }], [came, { ...left, stands: false }]]) assert.equal(judgeCrossing({ crossed, disk }), null);
  assert.match(judgeCrossing({ crossed, disk: [] })!, /crossing alone.*in no square/);
  assert.match(judgeCrossing({ crossed, disk: [left, came] })!, /crossing alone.*in 2 squares/);
  assert.equal(judgeCrossing({ crossed: null, disk: [] }), null, 'no crossing, no verdict');
});

test('s2398: any other moment is not judged', { skip: gone }, async () => {
  const { judgeMoment, LEFT, CAME, LOAD, SAFE_MS } = await load(), left = { cell: LEFT, stands: true, load: LOAD };
  const right: Moment = { swept: 1_000, crossed: 9_000, laid: 11_000, killed: 11_300, sweeps: [7, 7], disk: [left], stopped: false };
  assert.equal(judgeMoment(right), null);
  for (const [other, why] of [[{ crossed: null }, /no crossing/], [{ crossed: 500 }, /no crossing/], [{ laid: 8_000 }, /no bottle/], [{ killed: 10_000 }, /did not come after/], [{ stopped: true }, /ordinary/],
    [{ sweeps: [7, 8] }, /wrote between/], [{ sweeps: [null, null] }, /wrote between/], [{ killed: 1_001 + SAFE_MS }, /was due/], [{ disk: [{ ...left, cell: CAME }] }, /on disk already/], [{ disk: [] }, /on disk already/]] as [Partial<Moment>, RegExp][]) {
    assert.match(judgeMoment({ ...right, ...other }) ?? 'judged', why, JSON.stringify(other));
  }
});

test("s2398: the store's sweep, its count and the crossing's line are what the scenario waits for", { skip: gone }, async () => {
  const m = await load(), src = (f: string) => readFileSync(join(ROOT, 'server', 'src', f), 'utf8');
  srcMatch(src('persist/cellstore.ts'), new RegExp(`const SWEEP_MS = ${m.SWEEP_MS / 1000}_000;`));
  srcMatch(src('persist/cellstore.ts'), /async flushAll\(\)[\s\S]{0,900}?timeFlush\('cells'/);
  srcMatch(src('metrics.ts'), /new Histogram\('opentes3_persist_flush_seconds'/);
  srcMatch(src('core/worldstate.ts'), /'world\.net_rehomed', \{ refKey, from: fromCell, to: toCell/);
  assert.ok(m.SAFE_MS < m.SWEEP_MS);
  assert.equal(m.serverEnv()['LOG_LEVEL'], 'debug');
  assert.match(m.serverRules, /\[metrics\]\nenabled = true/);
});

test('s2398: dry ground without a cliff all the way over the border', { skip: gone || (MW ? false : 'no retail data') }, async () => {
  const m = await load(), { heightAt } = landOf(join(MW!, 'Morrowind.esm')), square = (p: At) => `${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`;
  assert.equal(square(m.HOME), m.LEFT);
  assert.ok(m.HOME.x + 120 < m.BORDER_X, 'the rat is placed 120 u east of A, still west of the border');
  const last = m.WAY.at(-1)!;
  assert.equal(square(last), m.CAME);
  assert.ok(last.x - m.BORDER_X > 350, 'far enough in for the one who follows to be over too');
  for (const [cell, p] of Object.entries(m.B_AT)) for (const y of [p.y, p.y + 100]) assert.equal(square({ ...p, y }), cell, 'B, and the bottle 100 u further north');
  let was = heightAt(m.HOME.x, m.HOME.y);
  for (let x = m.HOME.x; x <= last.x; x += 64) {
    const z = heightAt(x, m.HOME.y);
    assert.ok(z > 100 && z < m.HOME.z && Math.abs(z - was) < 110, `${x}: ${was} -> ${z}`);
    was = z;
  }
  for (const p of Object.values(m.B_AT)) assert.ok(heightAt(p.x, p.y) > 100 && heightAt(p.x, p.y) < p.z);
});
