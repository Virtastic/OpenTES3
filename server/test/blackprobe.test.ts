// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The look into a black WebGL2 frame (wasm-build/black-probe.mjs). That it names the right cause is shown in a real browser by
// wasm-build/black-probe-check.mjs; here: the page script is whole, and the log says what was found.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const FILE = join(import.meta.dirname, '..', '..', 'wasm-build', 'black-probe.mjs');
const opts = existsSync(FILE) ? {} : { skip: 'wasm-build/ is not part of the server image' };

test('the script for the page parses by itself, and an unprobed page says so', opts, async () => {
  const { BLACK_PROBE_DOC, probeExpr } = await import(FILE);
  new Function(BLACK_PROBE_DOC);
  await assert.rejects((0, eval)(probeExpr()), /not in this page/);
});

test('the log names the input that cures a black draw, and what is odd in the others', opts, async () => {
  const { blackReport } = await import(FILE);
  const lines: string[] = blackReport({ draws: 900, looked: 700, ms: 2000, programs: 30, some: [], errors: [], black: [{
    draw: 41, why: 'no number', px: 50, nan: 50, inf: 0, zero: 0, call: 'drawElements', count: 600, program: 7, target: 1,
    full: { blend: false, uniforms: { far: 100, sun_ambient: ['NaN', 0, 0, 1] }, vertices: [{ name: 'osg_Normal', on: true, zero: 0, noNumber: 0, vertices: 9 }],
      textures: [{ sampler: 'normalMap', unit: 1, id: 12, problem: 'EMPTY upload into level 0', holds: { 0: { lo: [0, 0, 0, 255], hi: [0, 0, 0, 255] } }, log: ['image level 0'] }] },
    tried: [{ what: 'texture diffuseMap', cures: false }, { what: 'texture normalMap', detail: 'a flat one', cures: true, mean: [0.1, 0.1, 0.1] }],
  }] });
  assert.ok(lines.includes('CURED BY texture normalMap: 1 black draw(s)'), lines.join('\n'));
  assert.ok(lines.some((l) => /uniform sun_ambient = \["NaN"/.test(l)));
  assert.ok(lines.some((l) => /texture normalMap .*EMPTY upload.*holds 0 in level 0/.test(l)));
  assert.ok(!lines.some((l) => /osg_Normal/.test(l)), 'a whole input is not mentioned');
});
