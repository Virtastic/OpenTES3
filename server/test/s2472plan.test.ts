// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2472 (OT3-3522, OT3-2389) without a browser: its parts, when each has what is theirs, and when a moment was missed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

interface Both { record: number | null; page: number | null }
interface Scen {
  judgeBottles(s: { a: Both; b: Both; chest: Both }): string | null; judgeCoin(s: { pack: Both; chest: Both }): string | null;
  missed(s: object): string | null; late(s: object): string | null; USE_AT: number; GONE_AT: number; HOLD: number;
}
const file = scenarioFile('s2472'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;
const both = (n: number | null): Both => ({ record: n, page: n });
const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();

test('s2472: its parts, and one with each is right wherever A keeps it', { skip: gone }, async () => {
  await checkParts('s2472');
  const m = await load();
  assert.equal(m.judgeBottles({ a: both(1), b: both(1), chest: both(0) }), null);
  assert.equal(m.judgeBottles({ a: both(0), b: both(1), chest: both(1) }), null);
  assert.match(m.judgeBottles({ a: both(1), b: both(1), chest: both(1) })!, /the server: 3 of 2 .*the pages: 3 of 2/);
  assert.match(m.judgeBottles({ a: { record: 0, page: 1 }, b: both(1), chest: both(1) })!, /^wanted one with each; the pages: 3 of 2/, 'the page alone');
  assert.match(m.judgeBottles({ a: both(0), b: both(1), chest: both(0) })!, /1 of 2/, 'one is gone');
  assert.match(m.judgeBottles({ a: both(2), b: both(0), chest: both(0) })!, /2 of 2/, 'undone for both');
  assert.equal(m.judgeCoin({ pack: both(0), chest: both(1) }), null);
  assert.equal(m.judgeCoin({ pack: both(1), chest: both(0) }), null);
  assert.match(m.judgeCoin({ pack: both(1), chest: both(1) })!, /not there once/);
  assert.match(m.judgeCoin({ pack: both(0), chest: both(null) })!, /no word/);
});

test('s2472: no verdict when the moment was missed', { skip: gone }, async () => {
  const m = await load();
  const hit = { done: { ts: at(5) }, stopped: { ts: at(9) }, had: 2, phase: 'open', moved: true, waiting: 2, asked: { ts: at(30) }, same: true };
  assert.equal(m.missed(hit), null);
  assert.equal(m.missed({ ...hit, asked: undefined }), null);
  for (const no of [{ done: undefined }, { stopped: undefined }, { stopped: { ts: at(4) } }, { had: 1 }, { phase: 'end' }, { moved: false }, { waiting: 0 }, { waiting: NaN }, { asked: { ts: at(8) } }, { gap: { name: 'x' } }, { same: false }]) {
    assert.ok(m.missed({ ...hit, ...no }), JSON.stringify(no));
  }
  const left = { packs: [900], had: 2, drunk: 850, gone: 2_150 };
  assert.equal(m.late(left), null);
  for (const no of [{ packs: [] }, { packs: [300] }, { packs: [800] }, { drunk: 0 }, { packs: [2_200] }, { had: 3 }, { had: null }, { gone: 0 }, { gone: m.HOLD }]) assert.ok(m.late({ ...left, ...no }), JSON.stringify(no));
  assert.ok(m.USE_AT < m.GONE_AT && m.GONE_AT < m.HOLD);
});
