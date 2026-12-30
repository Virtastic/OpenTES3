// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 660: the cell prefetch learns a model's textures by scanning the model's bytes in the
// worker, but it only had the bytes of the chunks THAT request fetched. A chunk already in the
// page's memory (184 of the boot's 281) or named by an earlier request was left out of the
// request, so every model inside it was skipped and its textures were never named: each one was
// a blocking read as it came into view (live 2026-12-10..22: Morrowind.bsa@252MB, 10 of the new
// characters leaving the prison ship, pf=0, 0.3-1.9 s each; tx_vine_01.dds, the Bitter Coast
// parasols). The scan now reads those chunks back from the device's store.
// Runs the real page and worker source of play/streamfs.js against each other.

import test from 'node:test';
import assert from 'node:assert/strict';
import { game, skip, until } from './streamfsgame';
import { line } from './streamfsline';

const CHUNK = 2048 * 1024;

/** A model of `size` bytes naming `tex` the way a NIF does: a run of printable bytes between others. */
function model(size: number, tex: string) {
  const b = new Uint8Array(size);
  b.set(new TextEncoder().encode(tex), size >> 1);
  return b;
}

const DDS = 'textures/tx_vine_01.dds';
const NIF = 'meshes/f/flora_emp_parasol_03.nif';

test('finding 660: a model the boot already holds in memory still has its textures prefetched', { skip, timeout: 20_000 }, async () => {
  const g = game({ [NIF]: model(4000, 'Tx_vine_01.tga'), [DDS]: new Uint8Array(500) });
  await g.SF.preload([{ path: '/mwdata/' + NIF }]); // the boot's list: into the store and the page's memory
  assert.equal(g.SF.stats().cached, 1, 'the model is in the page\'s memory');
  g.SF.prefetchPaths([NIF], undefined, false, 'area');
  await until('the texture its model names is fetched', () => g.fetched.includes(`${DDS}@0`));
  assert.equal(g.fetched.filter((f) => f === `${NIF}@0`).length, 1, 'the model itself is not downloaded again');
});

test('finding 660: a model whose chunk an earlier request named still has its textures prefetched', { skip, timeout: 20_000 }, async () => {
  // Two models share a 2 MB piece of the file, as in an archive: the first request names it.
  const g = game({ [NIF]: model(4000, 'Tx_vine_01.tga'), [DDS]: new Uint8Array(500) });
  g.SF.prefetchPaths([NIF], false); // a texture-less pass over the same chunk
  await until('the chunk is stored', () => g.store.size === 1);
  g.SF.prefetchPaths([NIF], undefined, false);
  await until('the texture its model names is fetched', () => g.fetched.includes(`${DDS}@0`));
  assert.equal(g.fetched.filter((f) => f === `${NIF}@0`).length, 1, 'the model itself is not downloaded again');
});

test('finding 660: a chunk that is nowhere on this device is not downloaded for the scan', { skip, timeout: 20_000 }, async () => {
  const g = game({ [NIF]: model(4000, 'Tx_vine_01.tga'), [DDS]: new Uint8Array(500), 'meshes/x/late.nif': model(CHUNK + 10, 'x') });
  await g.SF.preload([{ path: '/mwdata/' + NIF }]);
  g.store.clear(); // storage evicted by the browser, the page still holds the bytes
  g.SF.prefetchPaths([NIF], undefined, false);
  g.SF.prefetchPaths(['meshes/x/late.nif'], undefined, false);
  await until('the next request runs', () => g.fetched.some((f) => f.startsWith('meshes/x/late.nif')));
  assert.equal(g.fetched.filter((f) => f === `${NIF}@0`).length, 1, 'not fetched again');
});

test('OT3-1679: a cell is not here to be read ahead when a model of it lies in the page\'s memory alone: nobody knows its textures', { skip, timeout: 20_000 }, async () => {
  for (const kept of [true, false]) {
    const g = game({ [NIF]: model(4000, 'Tx_vine_01.tga'), [DDS]: new Uint8Array(500), 'meshes/x/late.nif': model(4000, 'x') });
    await g.SF.preload([{ path: '/mwdata/' + NIF }]);
    if (!kept) g.store.clear(); // storage evicted by the browser, the page still holds the bytes
    const id = g.SF.readAhead([NIF]);
    g.SF.prefetchPaths(['meshes/x/late.nif'], undefined, false, 'area');
    await until('the next request runs', () => g.fetched.includes('meshes/x/late.nif@0'));
    assert.equal(g.SF.aheadHere(id), kept);
    assert.equal(g.fetched.includes(`${DDS}@0`), kept, 'its texture with it');
  }
});

test('OT3-1679: a piece that is stored is read back only for the models in it', { skip, timeout: 20_000 }, async () => {
  const g = line(50, [0, CHUNK, 2 * CHUNK]);
  g.post({ prefetch: 1, id: 1, chunk: CHUNK, files: [{ ...g.file, offs: [0, CHUNK, 2 * CHUNK] }], meshes: [[0, CHUNK + 5000, 4000]] });
  assert.ok(await g.run(() => g.said.some((m) => m.prefetched === 1)));
  assert.deepEqual(g.reads, [1]);
  assert.equal(g.requests.length, 0);
});
