// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2369, OT3-2370 (findings 928, 929): s2028's verdict.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const NAME = 's2028-own-gear-and-magic-no-freeze.mjs';

test('s2028: no cold read as shipped, one at least in the control, and both things really happened', { skip: existsSync(DIR) ? false : 'wasm-build/ is not in this build context' }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => f.startsWith('s2028-')), [NAME]);
  const { verdict } = await import(pathToFileURL(join(DIR, NAME)).href);
  const ahead = { pass: 'ahead', worn: true, cast: true, idle: 9, reads: [] as string[] }, before = { ...ahead, pass: 'before', idle: 0, reads: ['Morrowind.bsa@200MB 720 ms'] };
  assert.equal(verdict(ahead), null);
  assert.equal(verdict(before), null);
  assert.match(verdict({ ...ahead, reads: before.reads }), /stood still for Morrowind\.bsa@200MB/);
  assert.match(verdict({ ...ahead, idle: 0 }), /nothing was fetched/);
  assert.match(verdict({ ...ahead, worn: false }), /never worn/);
  assert.match(verdict({ ...before, cast: false }), /never took/);
  assert.match(verdict({ ...before, reads: [] }), /control never blocked/);
});
