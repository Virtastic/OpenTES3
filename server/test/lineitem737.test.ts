// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 737: the page tells a stage at once and looks at its pack four times a second. Closed in between, the
// quest item the line gave was on no record, and the line is not said again. The stage's item is owed to the one who
// talked as it is to a friend (098), without being given: their page has it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, until, eventsOf, type Friend, type GroupWorld } from './partygroup';
import { foldOwedGives, oweLineItem } from '../src/core/owedgives';
import type { Player } from '../src/core/players';

const LINE = 'info:1', RING = 'ring_test_a', GOLD = 'gold_001';
const tables = {
  'phase-quests.json': {
    hort: { name: 'H', stages: [10, 50], items: { 50: { [RING]: 1 } } },
    meet: { name: 'M', stages: [0, 1], items: { 1: { [RING]: 1 } } },
  },
  'phase-ref-effects.json': { stages: {}, writers: { 'hort:50': [LINE], 'meet:1': [LINE] } },
};
const doc = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)!;
const stage = (f: Friend, questId: string, index: number, more: Record<string, boolean> = {}) => f.c.sendEvent('JournalEntry', { questId, index, ...more });
async function world(t: test.TestContext) {
  const w = await groupWorld(t, {}, undefined, tables);
  const a = await w.join('Avis');
  a.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 40 }] });
  stage(a, 'hort', 10); stage(a, 'meet', 0);
  await until(() => doc(w, a).journal?.['meet'] === 0 && doc(w, a).inventory?.length === 1, 'on both quests');
  return { w, a };
}
const held = async (w: GroupWorld, f: Friend): Promise<number> => {
  f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === f.name), 'the page is gone');
  await w.server.flush();
  return ((await w.server.playerStore.get(f.charId))?.inventory ?? []).filter((i) => i.id.toLowerCase() === RING).reduce((s, i) => s + i.n, 0);
};
const said = (w: GroupWorld, a: Friend) => until(() => doc(w, a).journal?.['hort'] === 50, 'the line');

test('737: a page closed right after the line: the character has the item, and the page was given nothing', async (t) => {
  const { w, a } = await world(t);
  stage(a, 'hort', 50);
  await said(w, a);
  assert.equal(eventsOf(a.c, 'AdminGive').length, 0);
  assert.equal(await held(w, a), 1);
});

test('737: one line with two stages: one item', async (t) => {
  const { w, a } = await world(t);
  stage(a, 'hort', 50); stage(a, 'meet', 1);
  await until(() => doc(w, a).journal?.['meet'] === 1, 'both');
  assert.equal(await held(w, a), 1);
});

test('737: the page reported the item, before the stage or after it: one', async (t) => {
  const { w, a } = await world(t);
  stage(a, 'hort', 50);
  a.c.sendEvent('PlayerItemAcquired', { id: RING, n: 1, script: true });
  await said(w, a);
  await until(() => (a.me.pendingAcquired?.size ?? 0) > 0, 'the report');
  assert.equal(await held(w, a), 1);
});
test('737: ...before it', async (t) => {
  const { w, a } = await world(t);
  a.c.sendEvent('PlayerItemAcquired', { id: RING, n: 1, script: true });
  stage(a, 'hort', 50);
  await said(w, a);
  assert.equal(await held(w, a), 1);
});

test('737: the page declared it and gave it away since: none', async (t) => {
  const { w, a } = await world(t);
  stage(a, 'hort', 50);
  a.c.sendEvent('PlayerItemAcquired', { id: RING, n: 1, script: true });
  a.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 40 }, { id: RING, n: 1 }] });
  await until(() => doc(w, a).inventory?.length === 2, 'declared');
  a.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 40 }] });
  await until(() => doc(w, a).inventory?.length === 1, 'and gone');
  assert.equal(await held(w, a), 0);
});

test('737: a stage a closed page left behind: its own report of the item follows, nothing is owed', async (t) => {
  const { w, a } = await world(t);
  stage(a, 'hort', 50, { stored: true });
  await said(w, a);
  assert.equal(a.me.owedGives, undefined);
});

test('737: a line that dropped and came back with the pack first, the stage after: one, however late the page goes', async (t) => {
  const { w, a } = await world(t);
  a.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 40 }, { id: RING, n: 1 }] });
  await until(() => doc(w, a).inventory?.length === 2, 'the pack, with the item in it');
  stage(a, 'hort', 50);
  await said(w, a);
  assert.equal(a.me.owedGives?.length, 1);
  a.me.owedGives![0]!.at -= 6_000; // the page has lived on, with nothing new in its pack
  a.c.sendEvent('PlayerLevel', { level: 1, reputation: 3 });
  await until(() => doc(w, a).stats?.reputation === 3, 'it is heard');
  assert.equal(await held(w, a), 1);
});

test('737: the line went dead with the stage, and the server noticed a minute later: the item is there', () => {
  const p = {} as Player, now = Date.now();
  oweLineItem(p, undefined, RING, 1, now - 60_000);
  const inv: { id: string; n: number }[] = [];
  assert.deepEqual(foldOwedGives(p, inv, now - 59_900).map((g) => g.id), [RING]);
  assert.deepEqual(inv, [{ id: RING, n: 1 }]);
});
