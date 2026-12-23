// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1928: somebody who left the live build (8093645c) in the middle of an escort has the walk in
// their record, by its id, and nothing else: that build kept no wait (finding 414). Most quests order the follow
// once, so without one the NPC stands where it was left and the quest cannot go on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const X = 'c:50:1', NEXT = '0,1';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: ['pilgrimage:10', 'pilgrimage:20'] } } };
// The line that orders the follow, as in the retail scan.
const ORDER = { op: 'aifollow', cmd: 'aifollow', args: ['player', '0', '0'], source: 'info:travel:1', site: 'info:travel:1:2', target: 'lost pilgrim' };
const TABLES = { 'phase-ref-effects.json': { stages: { 'pilgrimage:10': [ORDER] }, writers: { 'pilgrimage:10': ['info:travel:1'] } } };
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const doc = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId);

/** `f` leaves, and their record becomes one of the live build: `fact`, no wait, no guest mark (`wait`: one of this build). */
async function leaveOld(w: GroupWorld, f: Friend, fact: Record<string, unknown>, wait?: Record<string, unknown>): Promise<void> {
  f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === f.charId), `${f.name} is gone`);
  await settle(300);
  const store = w.server.playerStore;
  await store.get(f.charId);
  store.update(f.charId, (d) => { delete d.escortWaits; delete d.escortGuests; if (wait) d.escortWaits = { [X]: wait as never }; d.facts = { [CELL]: { [X]: fact as never } }; }, 'now');
  await store.flushKey(f.charId);
  await store.releaseCached(f.charId);
}
async function back(t: { after(fn: () => unknown): void }, w: GroupWorld, f: Friend, cell: string): Promise<void> {
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  const [x, y] = cell.split(',').map((n) => Number(n) * 8192 + 4096) as [number, number];
  c.sendCellChange(cell, x, y, 0);
  await c.waitUntil(() => w.server.roster.inWorld().some((p) => p.charId === f.charId && p.cellKey === cell), `${f.name} is back`);
  f.c = c; f.me = w.server.roster.inWorld().find((p) => p.charId === f.charId)!; f.id = f.me.id;
  w.awake(f);
}
const quest = (w: GroupWorld, f: Friend) => w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['pilgrimage'] = 10; }, 'now');
const WALKING = { t: 'moved', cell: NEXT, pos: [4096, 12000, 0], rot: [0, 0, 0], id: 'abcdefabcdef' };
const AT_HOME = { t: 'forked', id: 'abcdefabcdef' };

for (const [where, fact, cell] of [['over the border', WALKING, NEXT], ['still in its own cell', AT_HOME, CELL]] as const) {
  test(`finding 1928: logged out on the live build with the NPC walking behind them, ${where}: it follows them again`, async (t) => {
    const w = await groupWorld(t, {}, REFS, TABLES);
    const a = await w.join('Avis');
    quest(w, a);
    await leaveOld(w, a, fact);
    await back(t, w, a, cell);
    await until(() => live(w, cell)[0]?.follow === a.id, 'it follows them', 8_000);
    assert.equal(doc(w, a)?.escortWaits?.[X]?.home, CELL, 'and from now on the record says so');
  });
}

test('finding 1928: a friend who only came along, their own quest not begun, has it back home once they are away', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const b = await w.join('Brannoc');
  await leaveOld(w, b, WALKING);
  await back(t, w, b, '6,6');
  await until(() => doc(w, b)?.facts?.[CELL]?.[X] === undefined, 'the NPC is home again for them', 8_000);
  assert.equal(doc(w, b)?.escortWaits?.[X], undefined);
});

test('finding 1928: an NPC the quest has set down somewhere follows nobody', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis');
  quest(w, a);
  const { id: _i, ...rest } = WALKING;
  await leaveOld(w, a, rest);
  await back(t, w, a, NEXT);
  await settle(4_500);
  assert.equal(live(w, NEXT).length, 0);
  assert.equal(doc(w, a)?.facts?.[CELL]?.[X]?.t, 'moved');
});

test('finding 1928: a fight left behind in its own cell is no walk, once the quest has gone on', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis');
  w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})['pilgrimage'] = 20; }, 'now');
  await leaveOld(w, a, AT_HOME);
  await back(t, w, a, CELL);
  await until(() => doc(w, a)?.facts?.[CELL]?.[X] === undefined, 'the fight is over', 8_000);
  await settle(2_600);
  assert.equal(live(w, CELL).length, 0);
  assert.equal(doc(w, a)?.escortWaits?.[X], undefined);
});

test('finding 1928: told to stop before the first pass after the login: it does not follow them again', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis');
  quest(w, a);
  await leaveOld(w, a, WALKING);
  const told = t.mock.method(w.server.world, 'sweepVariants'); // the 2 s pass begins with it
  await until(() => told.mock.callCount() > 0, 'a pass'); // the next one is 2 s away
  await back(t, w, a, NEXT);
  assert.equal((doc(w, a)?.facts?.[CELL]?.[X] as { id?: string }).id, WALKING.id, 'no pass yet');
  w.server.world.onEscortOrderEnd?.(a.me, X);
  await settle(4_600);
  assert.deepEqual([live(w, NEXT).length, doc(w, a)?.escortWaits?.[X]], [0, undefined]);
  assert.equal(doc(w, a)?.facts?.[CELL]?.[X]?.t, 'moved', 'it stands where it was');
});

// Two of a party on the way with it at the stop: both have the quest open and the same walk's id. Beside the record of the
// live build one as this build writes it: what comes of the two must be the same (who is back second: finding 1929).
const WAIT = { home: CELL, at: { cell: NEXT, x: 4096, y: 12000, z: 0, rotZ: 0 } };
for (const [build, wait] of [['the live build', undefined], ['this build', WAIT]] as const) {
  test(`finding 1928: a party on the way with it, both with a record of ${build}: one NPC, and who is left walks it on`, async (t) => {
    const w = await groupWorld(t, {}, REFS, TABLES);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    w.party(a, b);
    for (const f of [a, b]) { quest(w, f); await leaveOld(w, f, WALKING, wait); }
    await back(t, w, a, NEXT);
    await until(() => live(w, NEXT)[0]?.follow === a.id, 'it follows the leader', 8_000);
    await back(t, w, b, NEXT);
    await settle(5_000);
    assert.deepEqual(live(w, NEXT).map((v) => v.follow), [a.id], 'one NPC for the two of them');
    a.c.close();
    await until(() => live(w, NEXT)[0]?.follow === b.id, 'the friend walks it on when the leader leaves', 12_000);
    assert.equal(live(w, NEXT).length, 1);
  });
}
