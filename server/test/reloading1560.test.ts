// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1560: Cael stands beside Avis and reloads the page. In those seconds Avis takes two steps of the quest both are on.
// Nobody was there to be credited, and from then on every step of it was refused to Cael as a gap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { held, page, rec, stage, threeOnTheRoad } from './deadline';
import { eventsOf, until } from './partygroup';

const FG = 'fighters guild';
const tables = {
  'phase-quests.json': { fg_x: { name: 'X', stages: [10, 20, 30, 40], items: { 20: { ring_test_a: 1 } }, standing: { 30: { rep: { [FG]: 10 } } } } },
  'phase-refs.json': { 'cell a': { 'c:7:0': { id: 'tanar', ops: ['disable'], stages: ['fg_x:20'] } } },
  'phase-ref-effects.json': { stages: { 'fg_x:20': [{ op: 'disable', cmd: 'disable', args: [], source: 'info:1', site: 'info:1:2', target: 'tanar' }] }, writers: { 'fg_x:20': ['info:1'], 'fg_x:30': ['info:2'] } },
};
const told = (c: Parameters<typeof eventsOf>[0]) => eventsOf(c, 'JournalEntry').filter((e) => e['questId'] === 'fg_x').map((e) => e['index']);
type T = Parameters<typeof threeOnTheRoad>[0];
/** `how`: a page that is closed or crashes says nothing; Exit says so first. */
const reloading = async (t: T, how: 'closed' | 'exit' = 'closed') => {
  const { w, a, c } = await threeOnTheRoad(t, tables);
  w.server.playerStore.update(c.charId, (d) => { d.factions = { [FG]: { rank: 3, reputation: 20 } }; });
  await stage(w, c, 'fg_x', 10); await stage(w, a, 'fg_x', 10);
  if (how === 'exit') c.c.sendEvent('PlayerLeaving', {}); else c.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === c.charId), 'the page is gone');
  await stage(w, a, 'fg_x', 20); await stage(w, a, 'fg_x', 30);
  await page(w, c);
  return { w, a, c };
};

test('1560: a friend whose page reloads while the leader takes two steps has both when they are back, with what they give', async (t) => {
  const { w, c } = await reloading(t);
  await until(() => rec(w, c).journal?.['fg_x'] === 30, 'both steps');
  await until(() => told(c.c).length === 2, 'the page is told');
  assert.deepEqual(told(c.c), [20, 30], 'in order');
  assert.equal(rec(w, c).factions?.[FG]?.reputation, 30, 'the standing of the second');
  const rings = () => eventsOf(c.c, 'AdminGive').filter((e) => e['recordId'] === 'ring_test_a').length;
  await until(() => rings() === 1, 'the ring of the first');
  await until(() => w.server.world.viewerFacts?.(c.charId, 'cell a')?.['c:7:1'] !== undefined, 'whom the line sent away is gone for them too');
});

test('1560: the same by Exit and Play, and the leader who goes on at once does not leave them behind', async (t) => {
  const { w, a, c } = await reloading(t, 'exit');
  await stage(w, a, 'fg_x', 40);
  assert.equal(rec(w, c).journal?.['fg_x'], 40);
  await until(() => told(c.c).length === 3, 'told');
  assert.deepEqual(told(c.c), [20, 30, 40]);
});

// Whoever fell behind before this was mended: the record does not say whether they were there, so nothing is given to them. They
// take the steps they lack themselves, and are credited again from there.
test('1560: a character who is behind already is refused until they have caught up, then credited', async (t) => {
  const { w, a, c } = await threeOnTheRoad(t, tables);
  for (const [f, at] of [[a, 30], [c, 10]] as const) w.server.playerStore.update(f.charId, (d) => { d.journal = { fg_x: at }; });
  await stage(w, a, 'fg_x', 40);
  assert.equal(rec(w, c).journal?.['fg_x'], 10, 'behind: refused');
  await stage(w, c, 'fg_x', 20); await stage(w, c, 'fg_x', 30);
  w.server.playerStore.update(a.charId, (d) => { d.journal = { fg_x: 30 }; });
  await stage(w, a, 'fg_x', 40);
  await until(() => rec(w, c).journal?.['fg_x'] === 40, 'credited again');
});
