// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2200 judges findings 1615 and 1616: a good run passes, each old fault fails by name, a run in which nothing was struck is not judged;
// the two witnesses are the shop's own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const NAME = 's2200-striking-back-at-a-witness.mjs', FILE = join(SCEN_DIR, NAME);

test('s2200: passes on a good run, fails on each old fault', { skip: !existsSync(FILE) }, async () => {
  const p = await import(FILE);
  const well = { arrille: { first: 90, low: 90, dead: false } };
  const good = { seen: well, forks: 1, sharedDeaths: 0, bounty: [12, 12] };
  assert.equal(p.judgeCreature(good).pass, true);
  assert.equal(p.judgeCreature({ ...good, forks: 0 }).judged, false);
  assert.match(p.judgeCreature({ ...good, forks: 0, seen: { arrille: { first: 90, low: 71, dead: false } } }).why, /lost health for A.*90 -> 71/);
  assert.match(p.judgeCreature({ ...good, seen: { arrille: { first: 90, low: 0, dead: true } } }).why, /lies dead for A/);
  assert.match(p.judgeCreature({ ...good, forks: 0, sharedDeaths: 1 }).why, /for everybody/);
  assert.match(p.judgeCreature({ ...good, bounty: [12, 52] }).why, /from 12 to 52/);
  assert.equal(p.judgeSelf({ forks: 1, bounty: [9, 9] }).pass, true);
  assert.equal(p.judgeSelf({ forks: 0, bounty: [9, 9] }).judged, false);
  assert.match(p.judgeSelf({ forks: 1, bounty: [9, 49] }).why, /from 9 to 49/);
  // The run on 60271e3a: A died, stood up, and then struck somebody at peace.
  assert.equal(p.judgeSelf({ forks: 1, bounty: [1, 41], died: true }).judged, false);
  // The run on 36aaf16f6: dead in the simulator 6 ms before the blow, but the server told the death 66 ms after the fight had opened.
  const at = (ts: string) => ({ ts: `2026-12-24T21:21:${ts}Z` });
  assert.equal(p.diedBeforeBlow([at('45.281')], at('45.215')), true);
  assert.equal(p.diedBeforeBlow([at('44.000')], at('45.215')), true);
  assert.equal(p.diedBeforeBlow([at('49.000')], at('45.215')), false, 'a later death says nothing about the blow');
  assert.equal(p.diedBeforeBlow([], at('45.215')), false);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2200-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2200 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2200: both witnesses stand in the shop', { skip: !existsSync(FILE) || !MW }, async () => {
  const p = await import(FILE), f = await morrowind();
  for (const who of p.WITNESSES) assert.ok(f.refs.some((r) => r.id === who && r.cell.toLowerCase() === p.SHOP.toLowerCase()), who);
});
