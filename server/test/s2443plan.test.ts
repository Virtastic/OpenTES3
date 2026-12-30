// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2443 (finding 2667) without a browser: how it adds up what a record holds, and that the retail master sells the six slaves as it says:
// 1000 gold, a number of the seller's own, a number of the slave's, and no journal stage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const file = scenarioFile('s2443'), gone = skipWithout(file);
type Sums = { paid: number; sold: number; owned: number };
type M = { SELLER: string; MARKET: string; PRICE: number; SLAVES: string[]; CUTS_MS: number[]; INFO: { offer: string[]; bought: string };
  sums: (doc: unknown, start?: number) => Sums; apart: (s: Sums) => string | null; ahead: (s: Sums) => boolean };
const load = async (): Promise<M> => await scenarioExports(file!) as unknown as M;
const doc = (gold: number, seller: Record<string, number>, ...slaves: number[]): unknown => ({
  inventory: [{ id: 'gold_001', n: gold }, { id: 'torch', n: 2 }],
  memberVars: { '15,5': { 'c:1:0': seller }, 'tel aruhn, underground': Object.fromEntries(slaves.map((n, i) => [`c:${i + 2}:0`, { slavestatus: n }])) },
});

test('s2443: one cut for each sale, the last one long enough for every beat, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await load();
  assert.equal(m.CUTS_MS.length, m.SLAVES.length);
  assert.ok(m.CUTS_MS.at(-1)! >= 1_500 && m.CUTS_MS[0]! <= 100);
  srcMatch(journeyText(), journeyRow('s2443'), 'JOURNEY.md has the s2443 row');
});

test('s2443: all, nothing, and each way of coming apart', { skip: gone }, async () => {
  const m = await load();
  assert.deepEqual(m.sums(doc(6000, {})), { paid: 0, sold: 0, owned: 0 });
  assert.equal(m.apart(m.sums(doc(6000, {}))), null);
  assert.equal(m.apart(m.sums(doc(4000, { ciralindebought: 1, sbakhabought: 1 }, 2, 2))), null);
  assert.match(m.apart(m.sums(doc(5000, {})))!, /1 paid, 0 sold, 0 slaves/);
  assert.equal(m.apart(m.sums(doc(6000, { jadierbought: 1 }, 2))), null, 'a sale without its payment is told, not judged');
  assert.equal(m.ahead(m.sums(doc(6000, { jadierbought: 1 }, 2))), true);
  assert.equal(m.ahead(m.sums(doc(5000, { jadierbought: 1 }, 2))), false);
  assert.equal(m.ahead(m.sums(doc(5000, {}))), false);
  assert.match(m.apart(m.sums(doc(5000, { manilianbought: 1 }, 0)))!, /1 paid, 1 sold, 0 slaves/);
  assert.deepEqual(m.sums(undefined), { paid: 6, sold: 0, owned: 0 }, 'no record is not an untouched one');
});

test('s2443 on the retail master: six sales, each 1000 gold for two numbers and no stage', { skip: retailSkip(file) }, async () => {
  const m = await load();
  const { db } = await retail();
  assert.deepEqual(placesOf(db, m.SELLER).map((p) => p.cell), [m.MARKET]);
  for (const s of m.SLAVES) {
    const sale = infoOf(db, s, m.INFO.bought)!;
    assert.equal(sale?.actor, m.SELLER, s);
    assert.ok(sale.conds.some((c) => c.name === 'gold_001' && c.value === m.PRICE), `${s}: the price`);
    srcMatch(sale.result, new RegExp(`Set ${s.split(' ')[0]!.replace(/'/g, '')}Bought to 1[\\s\\S]*Player->RemoveItem Gold_001 ${m.PRICE}[\\s\\S]*Set "${s}"\\.slaveStatus to 2`, 'i'));
    assert.doesNotMatch(sale.result, /^\s*Journal/im, `${s}: no stage`);
    assert.ok(m.INFO.offer.some((i) => /Choice "Buy the slave\." 1/i.test(infoOf(db, s, i)?.result ?? '')), `${s}: the offer`);
  }
});
