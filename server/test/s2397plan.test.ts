// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2397 (OT3-3514, OT3-3522) without a browser: when a thing is in one place, when the moment was hit, and the containers and the things in the retail files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, dist, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

interface Box { id: string; key: string; at: { x: number; y: number; z: number }; thing: string }
interface Both { record: number; page: number }
interface Scen { BARREL: Box; CLOSET: Box; BOTTLE: string; COIN: string;
  judgeShares(s: { a: Both; b: Both; floor: Both }): string | null; judgeLaid(s: { pack: Both; floor: Both }): string | null; heardOf(s: object): string | null;
  SEED_WAIT_MS: number; serverRules: string;
  judgeOnce(where: string, c: { pack: number; chest: number | null }): string | null; inRow(doc: unknown, key: string, id: string): number | null;
  unproven(s: { asked?: object; ended?: object; timeout?: { ts: string; ops: number }; closed?: { ts: string } }): string | null }
const file = scenarioFile('s2397'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2397: once is right, and no verdict when the moment was missed', { skip: gone }, async () => {
  await checkParts('s2397');
  const m = await load(), at = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();
  assert.equal(m.judgeOnce('the server', { pack: 1, chest: 0 }), null);
  assert.equal(m.judgeOnce('the server', { pack: 0, chest: 1 }), null);
  assert.match(m.judgeOnce('the server', { pack: 0, chest: 0 })!, /gone/);
  assert.match(m.judgeOnce('the page', { pack: 1, chest: 1 })!, /2 times/);
  const hit = { asked: {}, closed: { ts: at(10) }, timeout: { ts: at(25), ops: 1 } };
  assert.equal(m.unproven(hit), null, 'the build without the mend');
  assert.equal(m.unproven({ ...hit, ended: {}, timeout: { ts: at(25), ops: 0 } }), null, 'the build with it');
  for (const miss of [{ ...hit, asked: undefined }, { ...hit, closed: undefined }, { ...hit, timeout: undefined }, { ...hit, timeout: { ts: at(9), ops: 1 } }, { ...hit, timeout: { ts: at(25), ops: 0 } }]) assert.ok(m.unproven(miss), JSON.stringify(miss));
  const row = (o: object) => ({ containers: { k: o } });
  assert.equal(m.inRow(row({ items: [{ id: 'A', n: 2 }] }), 'k', 'a'), 2);
  assert.equal(m.inRow(row({ items: [{ id: 'a', n: 2 }], views: { c1: { items: [] } } }), 'k', 'a'), 0, "the character's own view");
  assert.equal(m.inRow(row({}), 'other', 'a'), null);
  assert.ok(m.SEED_WAIT_MS < 60_000, 'the simulator is not held so long that it is started again');
  srcMatch(m.serverRules, new RegExp(`\\[economy\\]\\s*containerSeedWaitMs = ${m.SEED_WAIT_MS}`));
});

test('s2397: one bottle with each, the coin on the floor, and no verdict when the page heard of the trade', { skip: gone }, async () => {
  const m = await load(), both = (n: number): Both => ({ record: n, page: n }), at = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();
  const right = { a: both(1), b: both(1), floor: both(0) };
  assert.equal(m.judgeShares(right), null);
  assert.match(m.judgeShares({ ...right, a: both(2) })!, /the server: 3 of 2 .*the pages: 3 of 2/);
  assert.match(m.judgeShares({ ...right, a: { record: 1, page: 2 } })!, /^wanted one with each; the pages: 3 of 2/, 'the page alone');
  assert.match(m.judgeShares({ ...right, a: both(0), floor: both(1) })!, /1 on the floor/, 'two in all, one of them on the floor');
  assert.match(m.judgeShares({ ...right, a: both(0) })!, /1 of 2/);
  assert.match(m.judgeShares({ ...right, a: both(2), b: both(0) })!, /2 of 2/, 'the trade undone');
  assert.equal(m.judgeLaid({ pack: both(0), floor: both(1) }), null);
  for (const bad of [{ pack: both(1), floor: both(1) }, { pack: both(1), floor: both(0) }, { pack: both(0), floor: { record: 0, page: 1 } }]) assert.match(m.judgeLaid(bad)!, /not of the trade/);
  const hit = { done: { ts: at(5) }, closed: { ts: at(9) }, had: 2, phase: 'open', left: 0, waiting: 2, asked: { ts: at(12) } };
  assert.equal(m.heardOf(hit), null);
  assert.equal(m.heardOf({ ...hit, asked: undefined }), null, 'a build that lets the drop pass');
  for (const miss of [{ done: undefined }, { closed: undefined }, { closed: { ts: at(4) } }, { had: 1 }, { phase: 'end' }, { left: 1 }, { waiting: 1 }, { waiting: NaN }, { asked: { ts: at(8) } }, { gap: { name: 'x' } }]) assert.ok(m.heardOf({ ...hit, ...miss }), JSON.stringify(miss));
});

test('s2397: neither the bottle nor the coin lies in the house', { skip }, async () => {
  const m = await load(), { db } = await retail();
  for (const id of [m.BOTTLE, m.COIN]) {
    const p = placesOf(db, id);
    assert.ok(p.length > 0, `${id} is a thing of the game`);
    assert.ok(!p.some((x) => x.cell === "caldera, canodia felannus' house"), id);
  }
});

test('s2397: each container stands once in the house, and A stands before it', { skip }, async () => {
  const m = await load(), { db } = await retail();
  for (const b of [m.BARREL, m.CLOSET]) {
    const p = placesOf(db, b.id).filter((x) => x.cell === "caldera, canodia felannus' house");
    assert.equal(p.length, 1, b.id);
    assert.ok(dist(p[0]!.pos!, b.at) < 130, `${b.id}: ${dist(p[0]!.pos!, b.at)}`);
    assert.ok([...db.placed].some(([k, x]) => x === p[0] && String(k).includes(b.key.split(':')[1]!)), `${b.key} is its number`);
  }
});
