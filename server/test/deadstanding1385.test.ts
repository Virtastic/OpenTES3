// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1385: TWO FRIENDS IN ONE GUILD, ONE ON A DEAD LINE. Avis hands in a contract and Cael is credited: 10
// reputation, a rank. Cael's line is dead, and Cael handed in one of their own meanwhile: their page's numbers stand over the record's
// when it comes back, and are said over it. So the record names the credit until the page has it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { page, threeOnTheRoad, rec, stage, type Json } from './deadline';
import { until } from './partygroup';

const FG = 'fighters guild';
const tables = {
  'phase-quests.json': { fg_x: { name: 'X', stages: [10, 100], standing: { 100: { rep: { [FG]: 10 }, raise: [FG] } } } },
  'phase-ref-effects.json': { stages: {}, writers: { 'fg_x:100': ['info:1'] } },
};
type Standing = { k: string; factionId: string; rank: number; add: Json };
const listed = (hi: Json) => ((hi['playerRecord'] as Json)['standings'] ?? []) as Standing[];

test('1385: a credit given into the dead line is named to the page that comes back, and what it says then stands', async (t) => {
  const { w, a, c, token } = await threeOnTheRoad(t, tables);
  for (const f of [a, c]) w.server.playerStore.update(f.charId, (d) => { d.factions = { [FG]: { rank: 3, reputation: 20 } }; });
  await stage(w, c, 'fg_x', 10); await stage(w, a, 'fg_x', 10); await stage(w, a, 'fg_x', 100);
  await until(() => rec(w, c).factions?.[FG]?.rank === 4, 'credited');
  const hi = await page(w, c, token);
  assert.deepEqual((hi['playerRecord'] as { factions: Json }).factions[FG], { rank: 4, reputation: 30 });
  const [g, ...more] = listed(hi);
  assert.deepEqual([g?.factionId, g?.add['q'], g?.add['i'], g?.add['rank'], g?.add['reputation'], more.length], [FG, 'fg_x', 100, 1, 10, 0]);
  assert.equal(g?.k, g?.add['k'], 'by the name the live message had');
  // What the page had waiting (a rank and 5 of their own), then the sum it makes of it.
  c.c.sendEvent('FactionUpdate', { factionId: FG, rank: 4, reputation: 25, oseq: 1 });
  c.c.sendEvent('FactionUpdate', { factionId: FG, rank: 5, reputation: 35, had: [g!.k], oseq: 2 });
  await until(() => rec(w, c).factions?.[FG]?.reputation === 35, 'the sum');
  assert.equal(rec(w, c).factions?.[FG]?.rank, 5);
  assert.equal(rec(w, c).factionsUnverified, undefined, 'the rank is no claim: the title on the plate stays right');
  c.c.sendEvent('FactionUpdate', { factionId: FG, rank: 6, reputation: 35, had: [g!.k], oseq: 3 });
  await until(() => rec(w, c).factions?.[FG]?.rank === 6, 'one more');
  assert.deepEqual(rec(w, c).factionsUnverified, { [FG]: 5 }, 'a credit counts for one rank, once');
});

test('1385: named no longer once the page has lived with it', async (t) => {
  const { w, a, c } = await threeOnTheRoad(t, tables);
  for (const f of [a, c]) w.server.playerStore.update(f.charId, (d) => { d.factions = { [FG]: { rank: 3, reputation: 20 } }; });
  await stage(w, c, 'fg_x', 10); await stage(w, a, 'fg_x', 10); await stage(w, a, 'fg_x', 100);
  await until(() => rec(w, c).standings?.length === 1, 'named');
  c.c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 501 }] });
  await until(() => rec(w, c).inventory?.[0]?.n === 501, 'a pack said at once');
  assert.equal(rec(w, c).standings?.length, 1, 'that pack may have been on its way before the credit');
  w.server.playerStore.update(c.charId, (d) => { d.standings![0]!.at -= 11_000; });
  c.c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 502 }] });
  await until(() => rec(w, c).inventory?.[0]?.n === 502, 'a later pack');
  assert.equal(rec(w, c).standings, undefined);
});
