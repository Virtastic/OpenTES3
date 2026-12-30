// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3248: s2227 measures a cell border crossed on foot. Without a browser: which frame it calls the change and which the seconds
// before, what it leaves out, when it says NOT JUDGED, and (retail data) that its lane is dry, gentle land.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, shape, skipRetail, skipUnless } from './tmaplan';
import { landOf } from './landof';

const FILE = 's2227-a-border-on-foot.mjs';
type Crossing = { ahead: number; change: number; parts: number; after: number; usual: number | null; stallMs: number; frames: number };
type Stat = { median: number; worst: number } | null;
type Mod = {
  crossingOf: (rows: number[][]) => Crossing | null;
  passOf: (c: (Crossing | null)[], wanted: number) => { judged: boolean; crossed: number; waited: number; ahead: Stat; change: Stat };
  LANE: { axis: string; line: number; at: number; z: number }; PAST: number; PASSES: string[]; CELL_LINE: RegExp; timeoutMs: number;
};
const load = async () => await import('../../wasm-build/mp-scenarios/s2227-a-border-on-foot.mjs' as string) as Mod;

/** Frames of 20 ms; `long`: frame -> its ms. The grid changes in frame 400; the recorder sees that in its own frame or in the next. */
function rows(long: Record<number, number>, sameRow: boolean, stallMs = 0) {
  const out: number[][] = [];
  let t = 1000;
  for (let i = 0; i < 600; i++) { const ms = long[i] ?? 20; t += ms; out.push([t, ms, i >= (sameRow ? 400 : 399) ? 8 : 7, i >= 400 ? stallMs : 0]); }
  return out;
}

test('s2227: the change, the seconds before it and after it are told apart', { skip: skipUnless(FILE) }, async () => {
  const m = await load();
  for (const sameRow of [true, false]) {
    const c = m.crossingOf(rows({ 20: 999, 350: 280, 400: 700, 430: 90, 590: 999 }, sameRow))!;
    assert.deepEqual([c.ahead, c.change, c.after, c.usual, c.stallMs], [280, 700, 90, 20, 0], `seen in the ${sameRow ? 'same' : 'next'} frame`);
  }
  assert.equal(m.crossingOf(rows({}, true).slice(0, 300)), null, 'no change of the grid: no crossing');
  const good = m.crossingOf(rows({ 350: 280, 400: 700 }, true))!, waited = m.crossingOf(rows({ 400: 5000 }, true, 4000))!;
  const p = m.passOf([good, waited, good, good], 4);
  assert.deepEqual([p.judged, p.crossed, p.waited, p.change], [true, 4, 1, { median: 700, worst: 700 }], 'what waited for files is counted, not measured');
  assert.equal(m.passOf([good, null, good, good], 4).judged, false, 'a border not reached');
  assert.equal(m.passOf([waited, waited, waited, waited], 4).judged, false, 'nothing left to measure');
});

test('s2227: a grid that comes in parts (?gridsteps=1, OT3-3253) is measured by its longest part, and what follows by what follows the last', { skip: skipUnless(FILE) }, async () => {
  const m = await load();
  const r = rows({ 350: 60, 400: 90, 401: 120, 403: 150, 405: 70, 430: 80 }, true);
  for (const [i, row] of r.entries()) row[2] = 7 + [400, 401, 403, 405].filter((k) => i >= k).length;
  const c = m.crossingOf(r)!;
  assert.deepEqual([c.ahead, c.change, c.parts, c.after], [60, 150, 4, 80]);
  assert.equal(m.crossingOf(rows({ 400: 700 }, true))!.parts, 1, 'in one piece, as shipped');
});

test('s2227: two passes, cut off at ten minutes, reads the engine\'s line', { skip: skipUnless(FILE) }, async () => {
  const m = await load(), s = shape(FILE);
  assert.deepEqual(m.PASSES, ['', 'terrainsteps=0']);
  assert.equal(m.timeoutMs, 600_000);
  assert.equal(m.CELL_LINE.exec('Info: [cell] load to=-3,-9 ms=579 sfsStallMs=0 nifMs=63 mapMs=4')?.[1], '-3,-9');
  srcMatch(s, /\(C\.n \|\| 0\) \+ \(C\.parts \|\| 0\)/, 'every part is a rise; the engine counts a border once');
  srcMatch(s, /if \(!measuring\(\)\)/);
  srcMatch(s, /Emulation\.setCPUThrottlingRate/);
});

test('s2227: the lane is dry, open and gentle on both sides of the line', { skip: skipRetail(FILE) }, async () => {
  const { LANE, PAST } = await load(), land = landOf(join(MW!, 'Morrowind.esm'));
  assert.equal(Math.abs(LANE.line % 8192), 0, 'a line between two cells');
  let last = NaN;
  for (let d = -(PAST + 1000); d <= PAST + 1000; d += 128) {
    const h = LANE.axis === 'x' ? land.heightAt(LANE.line + d, LANE.at) : land.heightAt(LANE.at, LANE.line + d);
    assert.ok(h > 30, `water at ${d}`);
    if (!Number.isNaN(last)) assert.ok(Math.abs(h - last) <= 64, `too steep at ${d}: ${h - last}`);
    last = h;
    if (d === 0) assert.ok(Math.abs(h - LANE.z) <= 64, `the ground on the line is ${h}`);
  }
});
