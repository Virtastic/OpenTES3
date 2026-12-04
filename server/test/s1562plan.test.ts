// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 142 (OT3-1613): s1562 has an escort fight a mudcrab on the road, two players
// watching. This pins, without a browser, its shape and the peer/server lines it reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1562-escort-keeps-on-after-a-fight.mjs');
const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'companion.lua');
const skip = existsSync(FILE) && existsSync(LUA) ? false : 'wasm-build/ or openmw/ is not in this build context';

test('s1562: one scenario of that id, a fight proved by the peer, the 142 signature and the dismissal checked, in JOURNEY.md', { skip }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1562-/.test(f)), ['s1562-escort-keeps-on-after-a-fight.mjs']);
  const s = readFileSync(FILE, 'utf8');
  assert.match(s, /hitn:\$\{CRAB\}/);
  assert.match(s, /e\.follow === null/);
  assert.match(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1562 \| s1562-escort-keeps-on-after-a-fight\.mjs \|/m);
  // The peer lines the scenario reads are still printed in this shape by companion.lua.
  const lua = readFileSync(LUA, 'utf8');
  assert.match(lua, /\[mp\] companion report on peer: %s -> %s/);
  assert.match(lua, /\[mp\] hit on peer: %s by %s/);
  const mod = await import(FILE) as { DROPPED: (r: string) => RegExp };
  assert.ok(mod.DROPPED('Arrille').test('[mp] companion report on peer: arrille -> nil active=Combat dest=nil'));
  assert.ok(!mod.DROPPED('arrille').test('[mp] companion report on peer: arrille -> escort:12 active=Combat dest=nil'));
});
