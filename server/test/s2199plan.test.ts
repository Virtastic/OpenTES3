// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2199 plays finding 1346: the browser is started without WebGL 2 in both families, and the page sets the flag the scenario asks for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, SCEN_DIR } from './esmfacts';

const NAME = 's2199-webgpu-without-webgl.mjs', FILE = join(SCEN_DIR, NAME);

test('s2199: no WebGL 2 in Chrome or Firefox, the page\'s own flag, a row', { skip: !existsSync(FILE) }, async () => {
  const p = await import(FILE);
  assert.deepEqual(p.NO_WEBGL, { chromeArgs: ['--disable-webgl', '--disable-webgl2'], firefoxPrefs: { 'webgl.disabled': true } });
  assert.match(readFileSync(join(ROOT, 'play', 'index.html'), 'utf8'), /window\.__omwNoGl = true/);
  const harness = readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8');
  assert.ok(harness.includes('opts.chromeArgs') && harness.includes('opts.firefoxPrefs'), 'a client can be given both');
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2199-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2199 | ${NAME} |`), 'a row in JOURNEY.md');
});
