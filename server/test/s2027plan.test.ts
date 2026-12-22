// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2279 (finding 927): s2027's reading of a friend's change of armour, and its verdict.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const NAME = 's2027-friend-gear-no-freeze.mjs';
const GLOBAL = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'global.lua');
const skip = existsSync(DIR) && existsSync(GLOBAL) ? false : 'wasm-build/ or openmw/ is not in this build context';

test('s2027: no cold archive read as shipped, one at least in the control, and the armour is on', { skip }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => f.startsWith('s2027-')), [NAME]);
  const m = await import(pathToFileURL(join(DIR, NAME)).href);
  const rows = [[1, 720.4, 'https://h/mwdata/Morrowind.bsa?v=1', 209715200, 9, 0], [2, 30, 'https://h/mwdata/Tribunal.bsa', 0, 9, 1], [3, 900, 'https://h/mwdata/Sound/Fx/a.wav', 0, 9, 0]];
  assert.deepEqual(m.coldReads(rows, 700), ['Morrowind.bsa@200MB 720 ms']);
  assert.notDeepEqual(m.SETS.wait, m.SETS.block, 'the control needs armour of its own');
  const wait = { pass: 'wait', worn: true, reads: [], line: true }, block = { pass: 'block', worn: true, reads: ['x'], line: false };
  assert.equal(m.verdict(wait), null);
  assert.equal(m.verdict(block), null);
  assert.match(m.verdict({ ...wait, reads: ['Morrowind.bsa@200MB 720 ms'] }), /stood still for Morrowind\.bsa@200MB/);
  assert.match(m.verdict({ ...wait, worn: false }), /never wore it/);
  assert.match(m.verdict({ ...wait, line: false }), /nothing is proved/);
  assert.match(m.verdict({ ...block, reads: [] }), /control never blocked/);
  // The line it waits for is the one the game prints.
  assert.ok(readFileSync(GLOBAL, 'utf8').includes("'[mp] player #%s: %s read ahead for %.1f s'"));
});
