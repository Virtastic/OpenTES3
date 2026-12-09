// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 210): s1630 proves an escort copy follows the character after a relog and a
// party member after the leader logs out. This pins its shape without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1630-escort-rebinds-after-relog.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';

test('s1630: one scenario of that id; party, escort, relog, logout in order; JOURNEY.md row', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1630-/.test(f)), ['s1630-escort-rebinds-after-relog.mjs']);
  const s = readFileSync(FILE, 'utf8');
  const order = ['social:PartyAccept', 'escort:${rec}', "'phase.escort'", 'relogFresh(', 'a.close()', "'phase.escort_end'"].map((k) => s.indexOf(k));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]!)), `the beats run in order: ${order.join(', ')}`);
  srcMatch(s, /phase\.escort_rebound/);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1630 \| s1630-escort-rebinds-after-relog\.mjs \|/m, 'JOURNEY.md has the s1630 row');
});
