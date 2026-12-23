// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 210): s1630 proves an escort copy follows the character after a relog and a
// party member while its leader is away, and is the leader's again (finding 741). This pins its shape without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1630-escort-rebinds-after-relog.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';

test('s1630: one scenario of that id; party, escort, logout, return, the friend leaves, in order; JOURNEY.md row', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1630-/.test(f)), ['s1630-escort-rebinds-after-relog.mjs']);
  const s = readFileSync(FILE, 'utf8');
  // B walks on while A is AWAY: once A is back the copy is A's again (escort.ts rebindFollow), and stands still for B.
  const order = ['social:PartyAccept', 'escort:${rec}', "'phase.escort'", 'a.close()', 'rebound(t1, bId', 'leads(ctx, b,', 'joinFresh(', 'rebound(t2, aId', 'b.close()', 'leads(ctx, a,'].map((k) => s.indexOf(k));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]!)), `the beats run in order: ${order.join(', ')}`);
  srcMatch(s, /phase\.escort_rebound/);
  // Finding 1186 comes last: B back, out of the party, indoors for longer than PARTED_MS, and home again.
  const last = ["joinFresh(ctx, 'sc-b'", 'social:PartyLeave', 'PositionCell', 'ctx.sleep(14_000)', 'Player->Position ', 'dist2(seen, his) >= 400, `B'].map((k) => s.indexOf(k));
  assert.ok(last.every((x, i) => x > (i === 0 ? order.at(-1)! : last[i - 1]!)), `the last beat runs in order: ${last.join(', ')}`);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1630 \| s1630-escort-rebinds-after-relog\.mjs \|/m, 'JOURNEY.md has the s1630 row');
});
