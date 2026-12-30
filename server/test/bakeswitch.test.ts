// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2188: no scenario asks WebGPU for shaders the bake does not hold. ?noshadow=1, the quest matrix's own
// default, did: every browser of the first WebGPU run reloaded on WebGL2 and every plan was called blocked.
// What the bake holds is wasm-build/webgpu/keycheck.json's list (webgpu-keycheck.test.ts keeps it true).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios');
const skip = existsSync(join(DIR, '_bakeswitch.mjs')) ? false : 'wasm-build/ is not in this build context';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = async (f: string): Promise<any> => import(pathToFileURL(join(DIR, f)).href);
const GPU = { SMOKE_GL: 'webgpu-gpu' }, GL = { SMOKE_GL: 'angle-gpu' };

test('OT3-2188: the matrix and the low-graphics scenarios ask WebGPU only for what is baked', { skip }, async () => {
  const { offBake, lowGfx } = await load('_bakeswitch.mjs');
  assert.deepEqual(offBake(lowGfx(GPU)), []);
  assert.equal(lowGfx(GL), '&tier=low&noshadow=1', 'WebGL2 compiles its own: no shadows there');
  assert.deepEqual(offBake('&tier=low&noshadow=1&maxlights=8&shadowdist=1024&gamma=1'), ['noshadow=1', 'maxlights=8']);
  assert.deepEqual(offBake('?noshadow=0&maxlights=32&aa=4&shadowdist=0'), ['shadowdist=0']);
  const src = readFileSync(join(DIR, 's2073-quest-matrix-fast.mjs'), 'utf8');
  assert.ok(/S2073_PARAMS \?\? lowGfx\(env\)/.test(src), 's2073 takes its page settings from lowGfx');
});

test('OT3-2188: no scenario has a page switch in it that the WebGPU bake does not hold', { skip }, async () => {
  const { offBake } = await load('_bakeswitch.mjs');
  const bad: string[] = [];
  let read = 0;
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.mjs') && x !== '_bakeswitch.mjs')) {
    const code = readFileSync(join(DIR, f), 'utf8').replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, '').replace(/\s\/\/ .*$/gm, '');
    read++;
    for (const m of code.matchAll(/(?:[?&][a-z0-9]+=[^&#'"`\s\\]*)+/gi)) for (const s of offBake(m[0])) bad.push(`${f}: ${s}`);
  }
  assert.ok(read > 500, `${read} files read`);
  assert.deepEqual(bad, [], 'use _bakeswitch.mjs lowGfx(), or boot that client with { renderer: \'webgl2\' }');
});
