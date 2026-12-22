// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-648: s850's hitch analysis (wasm-build/mp-scenarios/_hitch.mjs) on a synthetic recording:
// percentiles, the overlay-free frames, each hitch's causes, and a door's load time. The scenario
// itself needs the harness; this pins what its numbers mean.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const LIB = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios', '_hitch.mjs');
const skip = existsSync(LIB) ? false : 'wasm-build/ is not in this build context';

type Seg = { f: number[]; ev: unknown[][]; miss: unknown[][] };
interface Hitch { at: number; ms: number; causes: string[]; cell: string; fetch: { url: string; off: number; bytes: number; ms: number }[]; spawned?: { actors: number; players: number } }
interface Out {
  all: { frames: number; p50: number; p99: number; max: number; over100: number; over250: number; over500: number };
  play: { frames: number; max: number; over100: number };
  hitches: Hitch[]; byCause: Record<string, number>;
  doors: { kind: string; seconds: number | null; from: string; to: string | null }[];
}

/** 16.7 ms frames from 1000 ms, with the given gaps (ms) replacing frames at the given times. */
function frames(n: number, long: Record<number, number> = {}, loading: [number, number][] = []): number[] {
  const f: number[] = [];
  let t = 1000;
  for (let i = 0; i < n; i++) {
    t += long[i] ?? 16.7;
    f.push(t, loading.some(([a, b]) => t >= a && t <= b) ? 1 : 0);
  }
  return f;
}

test('OT3-648: percentiles, and each hitch tagged with what happened in it', { skip }, async () => {
  const { analyse } = await import(pathToFileURL(LIB).href) as { analyse: (s: Seg) => Out };
  // Frame 100 is a 400 ms gap (a cell crossing with a streamed read inside it), frame 200 a 150 ms
  // gap with 5 NPCs appearing, frame 300 a 120 ms gap with nothing to blame.
  const f = frames(400, { 100: 400, 200: 150, 300: 120 });
  const at = (i: number) => f[i * 2]!;
  const seg: Seg = {
    f,
    ev: [
      [1000, 'cell', null, '-2,-9'], [1000, 'pup', 3, 0],
      [at(100) - 5, 'cell', '-2,-9', '-2,-8'],
      [at(200) + 100, 'pup', 8, 0],
    ],
    miss: [
      [at(99) + 10, 300, 'http://h/mwdata/Morrowind.bsa', 2097152, 2097152, 1],
      [at(50), 4, 'http://h/mwdata/Morrowind.bsa', 0, 2097152, 0], // a store hit long before: not a cause
    ],
  };
  const out = analyse(seg);
  assert.equal(out.all.frames, 399);
  assert.equal(out.all.max, 400);
  assert.equal(out.all.over100, 3);
  assert.equal(out.all.over250, 1);
  assert.equal(out.all.p50, 16.7);
  assert.equal(out.hitches.length, 3);
  const [worst, mid, last] = out.hitches;
  assert.deepEqual(worst!.causes, ['asset-fetch', 'cell-crossing']);
  assert.equal(worst!.cell, '-2,-8');
  assert.deepEqual(worst!.fetch.map((x) => [x.url.split('/').pop(), x.off, x.bytes, x.ms]), [['Morrowind.bsa', 2097152, 2097152, 300]]);
  assert.deepEqual(mid!.causes, ['actor-spawn']);
  assert.deepEqual(mid!.spawned, { actors: 5, players: 0 });
  assert.deepEqual(last!.causes, ['unattributed']);
  assert.deepEqual(out.byCause, { 'asset-fetch': 1, 'cell-crossing': 1, 'actor-spawn': 1, unattributed: 1 });
});

test('OT3-648: a door\'s load runs to the first frame drawn in the new cell without the overlay', { skip }, async () => {
  const { analyse } = await import(pathToFileURL(LIB).href) as { analyse: (s: Seg) => Out };
  // The door at frame 50; a 900 ms load gap at frame 51, the overlay up to frame 60, the cell
  // mirror changes at frame 55.
  const base = frames(200, { 51: 900 });
  const at = (i: number) => base[i * 2]!;
  const f = frames(200, { 51: 900 }, [[at(51), at(60)]]);
  const seg: Seg = {
    f,
    ev: [[1000, 'cell', null, '-3,-2'], [at(50) + 1, 'mark', 'door', 'door 1 in'], [at(55), 'cell', '-3,-2', 'balmora, eight plates']],
    miss: [],
  };
  const out = analyse(seg);
  assert.equal(out.doors.length, 1);
  assert.equal(out.doors[0]!.from, '-3,-2');
  assert.equal(out.doors[0]!.to, 'balmora, eight plates');
  assert.equal(out.doors[0]!.seconds, Math.round((at(61) - at(50) - 1) / 100) / 10);
  assert.deepEqual(out.hitches[0]!.causes, ['door-load', 'loading-screen']);
  assert.equal(out.play.over100, 0, 'the load frames are under the overlay, not in play');
  assert.equal(out.all.over500, 1);
});

test('OT3-648: combine folds segments without counting the seam twice', { skip }, async () => {
  const { combine } = await import(pathToFileURL(LIB).href) as { combine: (s: Seg[]) => { all: { frames: number; max: number } } };
  const a = frames(10), b = [...a.slice(-2), ...frames(10).map((v, i) => (i % 2 ? v : v + 1000))];
  const out = combine([{ f: a, ev: [], miss: [] }, { f: b, ev: [], miss: [] }]);
  assert.equal(out.all.frames, 9 + 10);
});
