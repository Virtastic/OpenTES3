// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1065 SW2: 4-tap PCF on shadow cascade 0 (mid/high), ?shadowpcf=0|1 off, ?shadowpcf=4 on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const indexPath = join(root, 'play', 'index.html');
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const engine = existsSync(join(root, 'openmw', 'files', 'shaders')) ? {} : { skip: 'openmw/ is not part of the server image' };

test('SW2: TIER shadowPcf 1/4/4 and the ?shadowpcf switch', page, () => {
  const html = readFileSync(indexPath, 'utf8');
  for (const [t, v] of [['low', '1'], ['mid', '4'], ['high', '4']]) {
    assert.match(html, new RegExp(`\\b${t}:\\s*\\{[^}]*shadowPcf: ${v}\\b`), t);
  }
  const m = /'pcf taps = ' \+ (\(.*?\)) \+ '\\n'/.exec(html);
  assert.ok(m, 'pcf taps line');
  const taps = (search: string, shadowPcf: number) =>
    new Function('location', 'TIER', `return ${m![1]};`)({ search }, { shadowPcf }) as string;
  assert.equal(taps('', 4), '4');
  assert.equal(taps('', 1), '1');
  assert.equal(taps('?shadowpcf=0', 4), '1');
  assert.equal(taps('?a=1&shadowpcf=1', 4), '1');
  assert.equal(taps('?shadowpcf=4', 1), '4');
});

test('SW2: cascade-0 branch is a uniform (no define), both shader trees, WGSL frame block', engine, () => {
  for (const dir of ['openmw/files/shaders', 'fsroot/resources/shaders']) {
    const p = join(root, dir, 'compatibility', 'shadows_fragment.glsl');
    if (!existsSync(join(root, dir.split('/')[0]!))) continue; // that whole tree is not here; a file gone from it is a failure
    const s = readFileSync(p, 'utf8');
    assert.match(s, /uniform float shadowPcfTaps;/, dir);
    assert.match(s, /if \(shadowPcfTaps > 3\.5\)/, dir);
    assert.doesNotMatch(s, /@shadowPcf|@pcfTaps/, dir);
  }
  const prep = readFileSync(join(root, 'wasm-build', 'webgpu', 'wgsl-prep.mjs'), 'utf8');
  assert.match(prep, /\['shadowPcfTaps', 'float'\], \['shadowMapTexel', 'float'\]/);
  const cpp = readFileSync(join(root, 'openmw', 'components', 'sceneutil', 'shadow.cpp'), 'utf8');
  assert.match(cpp, /"shadowPcfTaps", settings\.mPcfTaps >= 4 \? 4\.f : 1\.f/);
});
