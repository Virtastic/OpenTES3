// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The verdict of the grand tour (wasm-build/tour-judge.mjs, s2069 and s2070): it finds memory that stays with
// every place left behind, and does not cry at one allocator step, a busier street or a slow first visit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'wasm-build', 'tour-judge.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not here (the peer image builds server/ alone)';

interface Sample { frameMs: number; draws: number; usedMb: number; jsMb: number; gpuMb: number }
/** Four times home with four places before each; `at(places)` changes what a sample reads by then. */
async function tour(at: (places: number, home: boolean) => Partial<Sample> = () => ({}), rounds = 4, budgetMb = 1100) {
  const { tourRow, judgeTour } = await import(pathToFileURL(FILE).href);
  const rows = [], homes = [];
  let places = 0;
  for (let r = 0; r < rounds; r++) for (let i = 0; i <= 4; i++) {
    const home = i === 4;
    if (!home) places++;
    const samples = Array.from({ length: 5 }, (_, n) => ({ frameMs: 9 + (n % 3) * 0.4, draws: 400 + n, usedMb: 640, jsMb: 180 + n * 12, gpuMb: 700 + n * 5, ...at(places, home) }));
    const row = tourRow(home ? 'home' : `place ${places}`, places, places, samples);
    rows.push(row);
    if (home) homes.push(row);
  }
  return judgeTour(homes, rows, { budgetMb });
}

test('a tour whose memory stays level passes, one allocator step and a garbage-collector sawtooth included', { skip }, async () => {
  const v = await tour((p) => ({ usedMb: p > 8 ? 704 : 640 }));
  assert.deepEqual(v.failures, []);
  assert.equal(v.places, 16);
});

test('the navigation mesh of finding 1040 (3 body sizes, 9 cells a place, 1.7 MB each) fails, with the MB a place', { skip }, async () => {
  const v = await tour((p) => ({ usedMb: 500 + 64 * Math.ceil(p * 27 * 1.7 / 64) }), 4, 0);
  assert.equal(v.pass, false);
  assert.match(v.failures.join(), /^used: .* at home after 12 more places \(4\d(\.\d)? MB each\)$/);
});

test('GPU memory that is never given back fails on its own', { skip }, async () => {
  const v = await tour((p) => ({ gpuMb: 600 + p * 30 }));
  assert.deepEqual(v.failures.map((f: string) => f.split(':')[0]), ['gpu']);
});

test('a missing reading is a failure, not a pass', { skip }, async () => {
  const v = await tour(() => ({ gpuMb: NaN }));
  assert.match(v.failures.join(), /^gpu: no reading/);
});

test('the peak counts wherever it was, not only at home', { skip }, async () => {
  const v = await tour((p, home) => (p === 7 && !home ? { usedMb: 1000 } : {}));
  assert.match(v.failures.join(), /^the tab held 1180 MB, over the tier's 1100$/);
});

test('a frame that got slower at home fails; a busier home is not compared', { skip }, async () => {
  assert.match((await tour((p) => ({ frameMs: 9 + p * 0.5 }))).failures.join(), /^home: 11\.0 -> 17\.0 ms a frame$/);
  assert.equal((await tour((p) => ({ frameMs: 9 + p * 0.5, draws: 400 + p * 20 }))).pass, true);
});

test('two times home prove nothing', { skip }, async () => {
  assert.match((await tour(undefined, 2)).failures.join(), /too short to judge/);
});

test('every stop is in the cell it says, where goTo puts the player', { skip }, async () => {
  const { HOME, PLACES } = await import(pathToFileURL(FILE).href);
  for (const p of [HOME, ...PLACES]) assert.equal(`${Math.floor((p.pos[0] + 60) / 8192)},${Math.floor(p.pos[1] / 8192)}`, p.cell, p.name);
  assert.equal(new Set(PLACES.map((p: { cell: string }) => p.cell)).size, PLACES.length, 'no cell twice');
});
