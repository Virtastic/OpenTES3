// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 735: what the server puts into a pack itself (a quest item from a killed NPC's body, a helper's gold)
// is on the record from the moment it is given, whatever the page does next: gone before the item landed, or in the
// quarter of a second to two seconds between the page's report of it and its next pack declaration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupWorld, until, type Friend } from './partygroup';

const REF = 'c:50:1', CARRIER = 'dralcea arethi', ITEM = 'bk_a1_4_sharnsnotes', GOLD = 'gold_001';
const table = { 'content-table.json': { storyActors: {}, questCarriers: { [CARRIER]: [ITEM] } } };

async function killed(t: test.TestContext) {
  const w = await groupWorld(t, {}, undefined, table);
  const a = await w.join('Avis');
  a.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 40 }] });
  const doc = () => w.server.playerStore.getCached(a.charId) ?? {};
  await until(() => (doc() as { inventory?: unknown[] }).inventory?.length === 1, 'the pack is declared');
  w.blow(a, 50, CARRIER);
  await until(() => w.server.forks.all().length === 1, 'the fight');
  w.copyDies(w.server.forks.all()[0]!.phase, 50, a, CARRIER);
  const give = (await a.c.waitEvent('AdminGive')).value as { recordId: string; count: number };
  assert.deepEqual([give.recordId, give.count], [ITEM, 1]);
  return { w, a };
}
const held = async (w: Awaited<ReturnType<typeof groupWorld>>, f: Friend, id: string): Promise<number> => {
  f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === f.name), 'the page is gone');
  await w.server.flush();
  const doc = await w.server.playerStore.get(f.charId);
  return (doc?.inventory ?? []).filter((i) => i.id.toLowerCase() === id).reduce((s, i) => s + i.n, 0);
};

test('735: a page closed as a quest item from a body was on its way: the character has it', async (t) => {
  const { w, a } = await killed(t);
  assert.equal(await held(w, a, ITEM), 1);
});

test('735: a page closed after it reported the item and before it declared the pack: one, not two', async (t) => {
  const { w, a } = await killed(t);
  a.c.sendEvent('PlayerItemAcquired', { id: ITEM, n: 1 });
  await until(() => (a.me.pendingAcquired?.size ?? 0) > 0, 'the report');
  assert.equal(await held(w, a, ITEM), 1);
});

test('735: a page that declared it and closed: one', async (t) => {
  const { w, a } = await killed(t);
  a.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 40 }, { id: ITEM, n: 1 }] });
  await until(() => !a.me.owedGives?.length && (w.server.playerStore.getCached(a.charId)?.inventory ?? []).length === 2, 'declared');
  assert.equal(await held(w, a, ITEM), 1);
});

test('735: nothing is given past the one helper that also owes it', () => {
  for (const f of ['server.ts', 'core/admin.ts']) {
    const src = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    assert.equal(src.includes("sendEvent('AdminGive'"), false, f);
  }
});
