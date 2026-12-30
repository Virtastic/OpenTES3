// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2406 (OT3-3541) without a browser: when the moment was the one meant, what is wrong on a page, and that the time is the one the server is given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

interface Says { lead: boolean; him: string | null }
interface Scen { GRACE_MS: number; TICK_MS: number; serverRules: string; ORDER: number[];
  notTheMoment(t: { leftA: number; leftB: number; backB: number; backA: number; passed: number | null }): string | null;
  wrongFor(says: Says, want: Says): string | null; passedWrong(after: number | null): string | null }
const file = scenarioFile('s2406'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2406: the parts, and the shortened time', { skip: gone }, async () => {
  await checkParts('s2406');
  const m = await load();
  assert.ok(m.ORDER.includes(262302), 'the counter-case is played on every build');
  srcMatch(m.serverRules, new RegExp(`\\[limits\\]\\s*partyLeadGraceSec = ${m.GRACE_MS / 1000}\\b`));
  const src = join(ROOT, 'server/src/server.ts');
  if (existsSync(src)) srcMatch(readFileSync(src, 'utf8'), /partyLeadGraceMs: config\.limits\.partyLeadGraceSec \* 1000/);
});

test('s2406: the moment meant', { skip: gone }, async () => {
  const { notTheMoment: no, GRACE_MS: G } = await load(), at = { leftA: 1_000_000, leftB: 1_008_000, backB: 1_008_000 + G + 25_000, backA: 1_008_000 + G + 50_000, passed: null };
  assert.equal(no(at), null);
  assert.equal(no({ ...at, passed: at.backB + 1_500 }), null, 'the build without the mend');
  assert.equal(no({ ...at, backA: at.backB + 1_000, passed: at.backB + 500 }), null, 'it passed in between all the same');
  const late = at.backB + G;
  assert.equal(no({ ...at, backA: late, passed: at.backB + 1_500 }), null, 'the lead passed at once: the fault, however late the leader came');
  for (const miss of [{ leftB: at.leftA + 1_000 }, { leftB: at.leftA + G }, { backB: at.leftB + G }, { backA: at.backB - 1 }, { backA: at.backB + 1_000 }, { backA: late }, { backA: late, passed: at.backB + G }, { backA: NaN }]) assert.ok(no({ ...at, ...miss }), JSON.stringify(miss));
});

test('s2406: what is wrong on a page, and when the lead may pass', { skip: gone }, async () => {
  const { wrongFor: w, passedWrong: p, GRACE_MS: G } = await load(), leader = { lead: true, him: 'gone' };
  assert.equal(w(leader, leader), null);
  assert.match(w({ lead: false, him: 'there' }, leader)!, /lost the lead; .*not the world/);
  assert.match(w({ lead: true, him: 'gone' }, { lead: false, him: 'gone' })!, /^has the lead, and should not$/);
  assert.ok(w({ lead: true, him: null }, leader), 'a page that shows nobody is not right');
  assert.equal(p(G + 1_500), null);
  assert.ok(p(null));
  assert.ok(p(5_000));
});
