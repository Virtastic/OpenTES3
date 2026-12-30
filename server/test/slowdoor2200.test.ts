// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2200: Avis is through the door and hands the quest in. Brannoc clicked the same door, and their page is still loading.
// They were credited with nothing, and with nothing of that quest any more. A real server; the slow page is one that says it goes
// through the door (UiBusy loading) and says its new cell seconds later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Quests } from '../src/core/quests';
import { page, rec, stage } from './deadline';
import { contentRef, eventsOf, groupWorld, settle, until, GROUP_CELL, type Friend, type GroupWorld } from './partygroup';
import { TestClient, tmpDataDir } from './helpers';

const FG = 'fighters guild', HALL = 'balmora, guild', CELLAR = 'balmora, guild cellar';
const tables = {
  'phase-quests.json': { fg_x: { name: 'X', stages: [10, 20, 30, 40], items: { 20: { ring_test_a: 1 } }, standing: { 30: { rep: { [FG]: 10 } } } } },
  'phase-refs.json': { 'cell a': { 'c:7:0': { id: 'tanar', ops: ['disable'], stages: ['fg_x:20'] } } },
  'phase-ref-effects.json': { stages: { 'fg_x:20': [{ op: 'disable', cmd: 'disable', args: [], source: 'info:1', site: 'info:1:2', target: 'tanar' }] }, writers: { 'fg_x:20': ['info:1'], 'fg_x:30': ['info:2'] } },
};
type T = Parameters<typeof groupWorld>[0];
const at = (w: GroupWorld, f: Friend) => rec(w, f).journal?.['fg_x'];
const told = (f: Friend) => eventsOf(f.c, 'JournalEntry').filter((e) => e['questId'] === 'fg_x').map((e) => e['index']);
const rings = (f: Friend) => eventsOf(f.c, 'AdminGive').filter((e) => e['recordId'] === 'ring_test_a').length;
const behind = (f: Friend) => eventsOf(f.c, 'ChatMessage').filter((m) => String(m['code']).startsWith('srv.party.quest_behind')).length;
const door = (f: Friend) => f.c.sendEvent('UiBusy', { busy: true, kind: 'loading' });
const two = async (t: T) => {
  const w = await groupWorld(t, {}, undefined, tables);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  w.server.playerStore.update(b.charId, (d) => { d.factions = { [FG]: { rank: 3, reputation: 20 } }; });
  await stage(w, b, 'fg_x', 10); await stage(w, a, 'fg_x', 10);
  b.c.inbox.events.length = 0;
  return { w, a, b };
};

test('2200: two steps taken in the room while the friend\'s page loads it are theirs when they come in, with what they give', async (t) => {
  const { w, a, b } = await two(t);
  door(a); await w.walk(a, HALL);
  door(b); await settle();
  await stage(w, a, 'fg_x', 20); await stage(w, a, 'fg_x', 30);
  await settle(1500);
  assert.equal(at(w, b), 10, 'not before they are there');
  await w.walk(b, HALL);
  await until(() => at(w, b) === 30, 'both steps');
  await until(() => told(b).length === 2, 'the page is told');
  assert.deepEqual(told(b), [20, 30], 'in order');
  assert.equal(rec(w, b).factions?.[FG]?.reputation, 30, 'the standing of the second');
  await until(() => rings(b) === 1, 'the ring of the first');
  await until(() => w.server.world.viewerFacts?.(b.charId, 'cell a')?.['c:7:1'] !== undefined, 'whom the line sent away is gone for them too');
  await stage(w, a, 'fg_x', 40);
  await until(() => at(w, b) === 40, 'and the next one, beside each other');
  assert.equal(behind(b), 0);
});

test('2200: the leader takes a step inside and one in the street again, before the friend is through', async (t) => {
  const { w, a, b } = await two(t);
  door(b); await w.walk(a, HALL);
  await stage(w, a, 'fg_x', 20);
  await w.walk(a, GROUP_CELL);
  await stage(w, a, 'fg_x', 30);
  await settle();
  await w.walk(b, HALL);
  await until(() => at(w, b) === 30, 'both');
  assert.deepEqual(told(b), [20, 30], 'in order');
});

test('2200: a second door behind the first', async (t) => {
  const { w, a, b } = await two(t);
  await w.walk(a, HALL); door(b); await w.walk(a, CELLAR); await settle();
  await stage(w, a, 'fg_x', 20);
  await w.walk(b, HALL); await settle();
  assert.equal(at(w, b), 10, 'not there yet');
  door(b); await w.walk(b, CELLAR);
  await until(() => at(w, b) === 20, 'there');
});

test('2200: who comes out somewhere else, or stood in the street all the time, is credited with nothing', async (t) => {
  const kept = Quests.DOOR_KEPT_MS, left = Quests.LEFT_MS;
  Quests.DOOR_KEPT_MS = 1_500; Quests.LEFT_MS = 700; t.after(() => { Quests.DOOR_KEPT_MS = kept; Quests.LEFT_MS = left; });
  const { w, a, b } = await two(t);
  const c = await w.join('Cael'); w.party(a, c); await stage(w, c, 'fg_x', 10);
  await w.walk(a, HALL); door(b); await settle();
  await stage(w, a, 'fg_x', 20);
  await w.walk(b, 'balmora, a shop');
  await settle(1_800);
  await w.walk(b, HALL); await w.walk(c, HALL); await settle();
  assert.deepEqual([at(w, b), at(w, c)], [10, 10]);
  await stage(w, a, 'fg_x', 30); await settle();
  assert.deepEqual([at(w, b), at(w, c)], [10, 10], 'the rule as before: nobody is taken over a step they were not there for');
  assert.deepEqual([behind(b), behind(c)], [1, 1], 'and both are told');
});

test('2200: the page of the friend closes in the door: nothing is kept for a door they never went through', async (t) => {
  const { w, a, b } = await two(t);
  await w.walk(a, HALL); door(b); await settle();
  await stage(w, a, 'fg_x', 20);
  b.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === b.charId), 'gone');
  assert.equal((w.server.quests as unknown as { atDoor: Map<string, unknown> }).atDoor.size, 0);
});

// By then the NPC they brought home waits for whoever fell behind (finding 1600): it followed them again although their quest was over.
test('2200: the walk ends at the goal while the friend\'s page loads for a quarter of a minute: it is over for them too', async (t) => {
  const X = 'c:50:1', END = '0,3', Q = 'pilgrimage';
  const w = await groupWorld(t, {}, { [GROUP_CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: [`${Q}:10`, `${Q}:70`] } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 10; }, 'soon');
  w.party(a, b);
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.(a.me, GROUP_CELL, GROUP_CELL, X), 'forked');
  await settle(300);
  const live = (cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
  const crosses = async (from: string, to: string, y: number) => {
    if (from !== GROUP_CELL) { w.peer.sendCellChange(from, 4096, 12288, 0); await until(() => w.server.world.holderOf(from) !== undefined, 'the peer holds the road'); }
    w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch: w.server.world['authority'].currentEpoch(from), ref: contentRef(50), vphase: live(from)[0]!.phase, toCellKey: to, x: 4096, y, z: 0, rotZ: 0 });
    await until(() => live(to).length > 0, `he is in ${to}`);
  };
  await w.walk(a, '0,1'); await w.walk(b, '0,1'); await crosses(GROUP_CELL, '0,1', 12288); await settle(300);
  await w.walk(a, END); await crosses('0,1', END, 28672); door(b); await settle();
  a.c.sendEvent('JournalEntry', { questId: Q, index: 70 });
  await until(() => rec(w, a).journal?.[Q] === 70, 'home');
  assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X), true);
  await until(() => rec(w, b).escortWaits?.[X] !== undefined, 'he waits for whoever fell behind', 6_000);
  await w.walk(b, END);
  await until(() => rec(w, b).journal?.[Q] === 70, 'the end is theirs');
  w.peer.sendCellChange(END, 4096, 28672, 0);
  await until(() => rec(w, b).escortWaits?.[X] === undefined, 'and he waits no more', 25_000);
  assert.deepEqual(live(END).filter((v) => v.follow === b.id), [], 'nor walks with them');
});

for (const [what, had, wants] of [['before her speech', 50, 50], ['when she had shown herself', 70, 100]] as const) {
  test(`2200: Almalexia falls while the friend's page loads her hall, who was there last ${what}`, async (t) => {
    const w = await groupWorld(t, {}, undefined, { 'phase-quests.json': { tr_sothasil: { name: 'X', stages: [50, 70, 100] } } });
    const a = await w.join('Avis'), b = await w.join('Brannoc'), HERE = 'sotha sil, dome of sotha sil', far = 'sotha sil, dome of udok';
    w.party(a, b);
    w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})['tr_sothasil'] = 50; });
    w.server.playerStore.update(b.charId, (d) => { (d.journal ??= {})['tr_sothasil'] = had; });
    await w.walk(b, far);  await w.walk(a, HERE);
    b.c.sendEvent('UiBusy', { busy: true, kind: 'loading' }); await settle();
    const at = (f: typeof a) => w.server.playerStore.getCached(f.charId)?.journal?.['tr_sothasil'];
    for (const i of [70, 100]) { a.c.sendEvent('JournalEntry', { questId: 'tr_sothasil', index: i }); await until(() => at(a) === i, `leader at ${i}`); }
    await w.walk(b, HERE); await settle(500);
    assert.equal(at(b), wants, had === 50 ? 'she comes only to a journal below 70, and her body has the way out of the city' : 'she stands there for them');
  });
}

// Finding 2592: the server ends in that minute. A stop ends every session as if the page had closed, and that dropped the steps; a kill had never written them.
const again = async (t: T, w: GroupWorld, how: 'stopped' | 'killed') => {
  let dir = w.dataDir;
  if (how === 'stopped') await w.stop();
  else { await settle(2500); dir = tmpDataDir(); cpSync(w.dataDir, dir, { recursive: true }); } // the two-second pass; no close()
  return { dir, w2: await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 600 } }, undefined, tables, dir) };
};
const inTheDoor = async (t: T) => {
  const all = await two(t);
  door(all.b); await all.w.walk(all.a, HALL); await settle();
  await stage(all.w, all.a, 'fg_x', 20);
  return all;
};

for (const how of ['stopped', 'killed'] as const) {
  test(`2592: a step that waits for a friend in the door outlives a server that is ${how}, and comes before the next one`, async (t) => {
    const { w, a, b } = await inTheDoor(t);
    const { dir, w2 } = await again(t, w, how);
    const a2 = await w2.join(a.name, true, HALL);
    await stage(w2, a2, 'fg_x', 30); // the leader goes on, the friend is not back yet
    const half = await TestClient.connect(w2.server.port); // their page closes once more before it has said its cell
    await half.joinExisting(b.name);
    half.close();
    await until(() => !w2.server.roster.inWorld().some((p) => p.charId === b.charId), 'gone again');
    const b2 = await w2.join(b.name, true);
    assert.ok(w2.server.social.partyMembers(a2.me.accountKey).includes(b2.me.accountKey), 'one party still');
    await settle(300);
    assert.equal(at(w2, b2), 10, 'in front of the door: not yet');
    await w2.walk(b2, HALL);
    await until(() => at(w2, b2) === 30, 'both steps');
    await until(() => told(b2).length === 2 && rings(b2) === 1, 'the page is told, and has the ring');
    await until(() => !existsSync(join(dir, 'waiting-steps.json')), 'nobody waits any more, and the file is gone');
    await settle(500);
    assert.deepEqual([told(b2), rings(b2)], [[20, 30], 1], 'in order, and once');
  });
}

test('2592: their minute begins again when they are back, and whoever stays in the street has nothing', async (t) => {
  const kept = Quests.DOOR_KEPT_MS; t.after(() => { Quests.DOOR_KEPT_MS = kept; });
  const { w, a, b } = await two(t);
  const c = await w.join('Cael'); w.party(a, c); await stage(w, c, 'fg_x', 10);
  door(b); door(c); await w.walk(a, HALL); await settle();
  await stage(w, a, 'fg_x', 20);
  const { w2 } = await again(t, w, 'stopped');
  Quests.DOOR_KEPT_MS = 2_500; // not before: a stop takes seconds, and the step would run out in it
  await settle(2_600); // longer than the step would have waited
  const b2 = await w2.join(b.name, true), c2 = await w2.join(c.name, true);
  await w2.walk(b2, HALL);
  await until(() => at(w2, b2) === 20, 'who comes through has it');
  await settle(2_600);
  await w2.walk(c2, HALL);
  await settle(1_000);
  assert.equal(at(w2, c2), 10, 'who stayed outside has not');
});

test('2592: two steps in two rooms, and the friend is through both before their page is up: in order', async (t) => {
  const { w, a, b } = await inTheDoor(t);
  await w.walk(a, CELLAR);
  await stage(w, a, 'fg_x', 30);
  const { w2 } = await again(t, w, 'stopped');
  const b2 = await w2.join(b.name, true);
  await w2.walk(b2, HALL); await settle();
  await w2.walk(b2, CELLAR);
  assert.equal(at(w2, b2), 10, 'both rooms before the first is given');
  await until(() => at(w2, b2) === 30, 'both steps');
  await until(() => told(b2).length === 2 && rings(b2) === 1, 'the page is told, and has the ring of the first');
  assert.deepEqual(told(b2), [20, 30]);
});

test('2592: a page that resumes in the street and stays there: its minute runs out as well', async (t) => {
  const { DOOR_KEPT_MS, MISSED_AFTER_MS } = Quests;
  Quests.MISSED_AFTER_MS = 300; t.after(() => { Object.assign(Quests, { DOOR_KEPT_MS, MISSED_AFTER_MS }); });
  const { w, a, b } = await two(t);
  b.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === b.charId), 'the first page is gone');
  const token = (await page(w, b))['sessionToken'] as string; // a page that can resume
  t.after(() => b.c.close());
  await settle(500);
  door(b); await w.walk(a, HALL); await settle();
  await stage(w, a, 'fg_x', 20);
  const { w2 } = await again(t, w, 'stopped');
  Quests.DOOR_KEPT_MS = 2_500; // as above
  const { atDoor } = w2.server.quests as unknown as { atDoor: Map<string, unknown> };
  assert.equal(atDoor.size, 1, 'the step has come over');
  await page(w2, b, token);
  await settle(4_000);
  assert.equal(atDoor.size, 0, 'nothing waits any more');
  await w2.walk(b, HALL);
  await settle(1_000);
  assert.equal(at(w2, b), 10);
});

test('2592: a friend who has left the party since has nothing of it', async (t) => {
  const { w, b } = await inTheDoor(t);
  const { w2 } = await again(t, w, 'stopped');
  const b2 = await w2.join(b.name, true);
  assert.equal(w2.server.social.partyLeave(b2.me.accountKey), 'ok');
  await w2.walk(b2, HALL);
  await settle(Quests.MISSED_AFTER_MS + 1_000);
  assert.equal(at(w2, b2), 10);
  assert.equal((w2.server.quests as unknown as { atDoor: Map<string, unknown> }).atDoor.size, 0, 'and it waits no longer');
});
