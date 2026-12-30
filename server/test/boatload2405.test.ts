// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2405: s905 says where the seconds off the ship go; the sums it does that with (wasm-build/mp-scenarios/_boatload.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios'), LIB = join(DIR, '_boatload.mjs');
const skip = existsSync(join(DIR, 's905-boat-to-seyda-neen.mjs')) ? false : 'wasm-build/ is not in this build context';

test('the parts of the one load behind the door, not what the ship had before', { skip }, async () => {
  const { crossParts, partsLine, restOf } = await import(pathToFileURL(LIB).href);
  const ship = { n: 2, ms: 900, sfs: 100, nif: 50, scr: 4 };
  const p = crossParts(ship, { n: 3, ms: 3_900, sfs: 1_100, nif: 850.4, tex: 200, phys: 100, land: 300, page: 400, obj: 250, act: 150, out: 20, scr: 84, t: 5 }, restOf(['[log] [01:13:04.015 I] [cell] load to=-2,-9 ms=3000 scrMs=80 nameMs=200 refMs=20 navMs=0 mapMs=0', '[log] other nameMs=9']));
  assert.deepEqual(p, { n: 1, ms: 3_000, sfs: 1_000, nif: 800, tex: 200, phys: 100, land: 300, page: 400, obj: 250, act: 150, out: 20, scr: 80, name: 200, ref: 20, nav: 0, map: 0, unnamed: 480 });
  assert.equal(partsLine(p, { windows: 2, n: 25, ms: 1_400, maxMs: 390 }, 'webgpu'), 'cell load 3000 ms, of it files 1000; nif 800, tex 200, phys 100, land 300, page 400, obj 250, act 150, out 20, scr 80, name 200, ref 20, unnamed 480; on webgpu, WebGL links 25, 1400 ms, longest 390, at least');
  assert.equal(crossParts(ship, ship), null);
  assert.equal(crossParts(null, null), null);
  assert.equal(partsLine(null, { windows: 0, n: 0, ms: 0, maxMs: 0 }), 'the engine counted no cell load; on ?, WebGL links not measured');
});

test('a window read twice counts once, and a page switch is a pass', { skip }, async () => {
  const { linksOf, passesOf } = await import(pathToFileURL(LIB).href);
  const w = { at: 5_000, programsNew: 25, linkMs: 1_400.4, linkMaxMs: 390 };
  assert.deepEqual(linksOf([null, w, { ...w }, { at: 10_000, programsNew: 1, linkMs: 20, linkMaxMs: 20 }]), { windows: 2, n: 26, ms: 1_420, maxMs: 390 });
  assert.deepEqual(linksOf([w, { at: 10_000, programsNew: 1, linkMs: 20, linkMaxMs: 20 }], 5_000), { windows: 1, n: 1, ms: 20, maxMs: 20 }, 'a window that ended on the ship is not the arrival');
  assert.deepEqual(passesOf('area, bites=0,nonsense,&x=1,noarea'), ['area', 'bites=0', 'noarea']);
  assert.match(readFileSync(join(DIR, 's905-boat-to-seyda-neen.mjs'), 'utf8'), /pass\.includes\('='\) \? `&\$\{pass\}`/);
});
