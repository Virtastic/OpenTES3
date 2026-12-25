// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2211 judges finding 1839 from looks at the page: a screen that stays passes, one that goes while the connection is lost fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, SCEN_DIR } from './esmfacts';

const NAME = 's2211-lost-before-placed.mjs', FILE = join(SCEN_DIR, NAME), PAGE = join(ROOT, 'play', 'index.html');
interface Look { at: number; net: string; up: boolean; label: string }
interface Plan { judge: (l: Look[]) => { judged: boolean; why?: string; fault?: string | null }; WATCH_MS: number }

test('s2211: the screen stays, goes, or never came', { skip: !existsSync(FILE) }, async () => {
  const { judge, WATCH_MS } = await import(FILE) as Plan;
  const run = (says: (at: number) => Partial<Look>, to = WATCH_MS): Look[] => Array.from({ length: to / 250 }, (_, i) => ({ at: i * 250, net: 'Reconnecting', up: true, label: i * 250 < 5_000 ? 'Loading' : 'Reconnecting', ...says(i * 250) }));
  assert.deepEqual([judge(run(() => ({}))).judged, judge(run(() => ({}))).fault], [true, null]);
  assert.match(judge(run((at) => (at >= 20_000 ? { up: false } : {}))).fault!, /gone 20000 ms/); // as the page was read
  assert.equal(judge(run((at) => (at >= 40_000 ? { up: false, net: 'Joined' } : {}))).fault, null, 'back in the world: no screen is right');
  assert.equal(judge(run(() => ({ label: 'Loading' }))).judged, false);
  assert.equal(judge(run(() => ({}), 20_000)).judged, false, 'looked away too soon');
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2211 | ${NAME} |`));
});
test('s2211: the page still says it with these words', { skip: !existsSync(FILE) || !existsSync(PAGE) }, () => {
  const page = readFileSync(PAGE, 'utf8');
  for (const word of ["__omwLoading.show('Reconnecting'", 'id="ld-status"', 'up: function(){ return !done; }', 'NET_QUIET_MS = 5000', 'restoreDeadline = Date.now() + 20000']) assert.ok(page.includes(word), word);
});
