// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1381: WHAT THE SERVER GIVES INTO A DEAD LINE. A link that dies silently is noticed after 12 s. The one
// on it plays on: sells, pays a trainer, is paid. A friend beside them does a quest step in that time, and the server
// gives: 40 gold for the help, the item of the step, a skill point. The page comes back holding its own newer pack and
// sheet, and has to be told what was given, not how many there are now.
import test from 'node:test';
import assert from 'node:assert/strict';
import { page, threeOnTheRoad, rec, held, stage, GOLD, type Json } from './deadline';
import { until } from './partygroup';

type Give = { k?: string; id: string; n: number; line?: boolean };
const RING = 'ring_test_a';
const tables = {
  'phase-quests.json': {
    bowl: { name: 'B', stages: [10, 100], raises: { 100: { reputation: 5, 'skills:mercantile': 1 } } },
    hort: { name: 'H', stages: [10, 50], items: { 50: { [RING]: 1 } } },
  },
  'phase-ref-effects.json': { stages: {}, writers: { 'hort:50': ['info:1'], 'bowl:100': ['info:2'] } },
};
const record = (hi: Json) => hi['playerRecord'] as { inventory: { id: string; n: number }[]; invSrv: string[]; gives?: Give[]; raises?: { k: string; add: Record<string, number> }[]; stats: Json };

test('1381: the gold for the help is told as a give, and what the friend sold on the dead line is theirs', async (t) => {
  const { w, a, c, token } = await threeOnTheRoad(t, tables);
  w.awake(c);
  await stage(w, a, 'bowl', 10); // Cael is not on this quest: 40 gold for the help, into a line that is dead
  await until(() => c.me.owedGives?.length === 1, 'it is owed');
  const hi = record(await page(w, c, token));
  assert.equal(hi.inventory.find((i) => i.id === GOLD)?.n, 540, 'a new page would take this');
  assert.deepEqual(hi.invSrv, [], 'the count of the gold is not the server\'s alone');
  assert.deepEqual(hi.gives?.map(({ id, n }) => ({ id, n })), [{ id: GOLD, n: 40 }]);
  assert.ok(hi.gives![0]!.k, 'by a name, so that the page takes it once');
  // The page sold a sword for 800 meanwhile: it says so now, and it says the 40 too, and it is gone before its pack.
  c.c.sendEvent('PlayerItemAcquired', { id: GOLD, n: 800, oseq: 1 });
  c.c.sendEvent('PlayerItemAcquired', { id: GOLD, n: 40, oseq: 2 });
  await until(() => c.me.oseqApplied === 2, 'both are heard');
  c.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Cael'), 'gone');
  await w.server.flush();
  const d = (await w.server.playerStore.get(c.charId))!;
  assert.equal(d.inventory?.find((i) => i.id === GOLD)?.n, 1340);
});

test('1381: told until the pack is declared, and then no more', async (t) => {
  const { w, a, c, token } = await threeOnTheRoad(t, tables);
  await stage(w, a, 'bowl', 10);
  await until(() => c.me.owedGives?.length === 1, 'it is owed');
  const first = await page(w, c, token), k = record(first).gives![0]!.k;
  const second = await page(w, c, first['sessionToken'] as string); // the line goes again before the pack
  assert.deepEqual(record(second).gives?.map((g) => g.k), [k], 'the same one');
  assert.equal(record(second).inventory.find((i) => i.id === GOLD)?.n, 540);
  c.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 240 }] }); // 300 went to a trainer
  await until(() => held(w, c, GOLD) === 240, 'the pack');
  const third = await page(w, c, second['sessionToken'] as string);
  assert.deepEqual(record(third).gives ?? [], []);
});

test('1381: the item and the numbers of a friend\'s step, given into the dead line', async (t) => {
  const { w, a, c, token } = await threeOnTheRoad(t, tables);
  await stage(w, c, 'bowl', 10); await stage(w, c, 'hort', 10);
  await stage(w, a, 'bowl', 10); await stage(w, a, 'hort', 10);
  await stage(w, a, 'hort', 50); await stage(w, a, 'bowl', 100);
  await until(() => rec(w, c).journal?.['bowl'] === 100 && rec(w, c).journal?.['hort'] === 50, 'Cael is credited');
  const hi = record(await page(w, c, token));
  assert.deepEqual(hi.gives?.filter((g) => g.id === RING).map(({ id, n, line }) => ({ id, n, line })), [{ id: RING, n: 1, line: undefined }]);
  assert.deepEqual(hi.raises?.map((r) => r.add), [{ reputation: 5, 'skills:mercantile': 1 }]);
  assert.deepEqual([(hi.stats['skills'] as Json)['mercantile'], hi.stats['reputation']], [31, 15], 'a new page would take these');
  // The page had taken a skill point of its own meanwhile, and adds the friend's: 32 is right, and stays.
  c.c.sendEvent('PlayerSkills', { mercantile: 32, axe: 20 });
  c.c.sendEvent('PlayerLevel', { level: 1, reputation: 15 });
  await until(() => rec(w, c).stats?.skills?.['mercantile'] === 32, 'the skill');
  assert.equal(rec(w, c).stats?.reputation, 15);
});
