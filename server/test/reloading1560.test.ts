// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1560: Cael stands beside Avis and reloads the page. In those seconds Avis takes two steps of the quest both are on.
// Nobody was there to be credited, and from then on every step of it was refused to Cael as a gap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Quests } from '../src/core/quests';
import { page, rec, stage, threeOnTheRoad } from './deadline';
import { eventsOf, groupWorld, lastPlayed, settle, until } from './partygroup';
import { MANIFEST, TestClient, tmpDataDir } from './helpers';
import type { DatabaseSync } from 'node:sqlite';
import { PlayerStore } from '../src/persist/playerstore';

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
  await until(() => rec(w, c).journal?.['fg_x'] === 40, 'all three');
  await until(() => told(c.c).length === 3, 'told');
  assert.deepEqual(told(c.c), [20, 30, 40]);
});

// Cael took the step too, on a line that was dead already: it waits in their page, which has the ring from its own line.
test("1560: a step the friend took themselves on the dead line gives nothing twice, though the leader goes on before it is heard", async (t) => {
  const { w, a, c, token } = await threeOnTheRoad(t, tables);
  await stage(w, c, 'fg_x', 10); await stage(w, a, 'fg_x', 10);
  c.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === c.charId), 'the line is gone');
  await stage(w, a, 'fg_x', 20);
  const next = await TestClient.connect(w.server.port);
  t.after(() => next.close());
  next.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await next.waitJson('SessionHelloOk');
  next.sendJson({ t: 'SessionResume', token });
  await next.waitJson('SessionWelcome');
  next.sendJson({ t: 'SessionReady' });
  await until(() => w.server.roster.inWorld().some((p) => p.charId === c.charId), 'the same page is back');
  await stage(w, a, 'fg_x', 30);
  assert.equal(rec(w, c).journal?.['fg_x'], 10, 'what their page has to say comes first');
  next.sendEvent('JournalEntry', { questId: 'fg_x', index: 20, oseq: 900 });
  await until(() => rec(w, c).journal?.['fg_x'] === 30, 'and then the step they lack');
  await until(() => told(next).includes(30), 'their page hears of it');
  assert.deepEqual(told(next).filter((i) => i !== 20), [30]);
  assert.equal(eventsOf(next, 'AdminGive').filter((e) => e['recordId'] === 'ring_test_a').length, 0, 'one ring, the one of their own line');
});

// Finding 1561, the other way round: the leader's page goes as they take the step. The next page says it, before it says where it stands.
test("1561: a step the leader's closed page could not send any more counts for the friend beside them", async (t) => {
  const { w, a, c } = await threeOnTheRoad(t, tables);
  await stage(w, c, 'fg_x', 10); await stage(w, a, 'fg_x', 10);
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'the page is gone');
  w.awake(c);
  const next = await TestClient.connect(w.server.port);
  t.after(() => next.close());
  next.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await next.waitJson('SessionHelloOk');
  next.login(a.name, 'hunter22');
  await next.waitJson('SessionWelcome');
  next.sendJson({ t: 'SessionReady' });
  next.sendEvent('JournalEntry', { questId: 'fg_x', index: 20, stored: true, oseq: 900 });
  await until(() => rec(w, a).journal?.['fg_x'] === 20, 'said again');
  await until(() => rec(w, c).journal?.['fg_x'] === 20, 'the friend has it');
  await until(() => w.server.world.viewerFacts?.(c.charId, 'cell a')?.['c:7:1'] !== undefined, 'and whom the line sent away is gone');
});

// Finding 1562: the server starts again and everybody comes back in a second of their own. Avis is there first and goes on.
// `file`: what the old server left behind, as it is found.
const restarted = async (t: T, file: (wrote: string) => string, records?: (dir: string, charId: string) => void) => {
  const { w, a, c } = await threeOnTheRoad(t, tables);
  await stage(w, c, 'fg_x', 10); await stage(w, a, 'fg_x', 10);
  await w.stop();
  const path = join(w.dataDir, 'resume-tickets.json');
  writeFileSync(path, file(readFileSync(path, 'utf8')));
  records?.(w.dataDir, c.charId);
  const w2 = await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 600 } }, undefined, tables, w.dataDir);
  const a2 = await w2.join(a.name, true);
  await stage(w2, a2, 'fg_x', 20);
  return { w: w2, a: a2, c: await w2.join(c.name, true) };
};
type Ticket = [string, { accountKey: string; accountName: string; charId: string; cellKey: string; pose?: unknown; expiresAt: number }];

test('1562: after a restart of the server a friend who is back later has the step the first one took meanwhile', async (t) => {
  // As the build that is live on the evening of the release writes it (8093645c, core/resume.ts), ten minutes ago: the reconnects are over.
  const { w, c } = await restarted(t, (s) => JSON.stringify((JSON.parse(s) as Ticket[]).map(([token, { accountKey, accountName, charId, cellKey, pose, expiresAt }]) =>
    [token, { accountKey, accountName, charId, cellKey, ...(pose ? { pose } : {}), expiresAt: expiresAt - 600_000 }])));
  await until(() => rec(w, c).journal?.['fg_x'] === 20, 'the step');
  await until(() => eventsOf(c.c, 'AdminGive').some((e) => e['recordId'] === 'ring_test_a'), 'and what it gives');
});

// Finding 1564: a server that crashed or was ended by force has written no list, or half of one.
test('1564: after a crash of the server the same, by where the records say they last stood', async (t) => {
  const { w, c } = await restarted(t, (s) => s.slice(0, s.length / 2));
  await until(() => rec(w, c).journal?.['fg_x'] === 20, 'the step');
});

test('1564: of two characters of one account the one played last is waited for, whichever stands first in the table', async () => {
  for (const [first, second] of [[1, 3], [3, 1]] as const) {
    const store = new PlayerStore(tmpDataDir(), 'w1'), ago = (min: number): string => new Date(Date.now() - min * 60_000).toISOString();
    try {
      const db = (store as unknown as { db: DatabaseSync }).db;
      for (const [key, min] of [['c_a', first], ['c_b', second], ['c_c', 0]] as const)
        db.prepare('INSERT INTO players (key, doc) VALUES (?, ?)').run(key, JSON.stringify({ positions: { w1: { cellKey: '0,0', at: ago(min) } } }));
      assert.equal(store.lastHere(5 * 60_000, 15 * 60_000).map((x) => x.charId).join(' '), first > second ? 'c_a c_b c_c' : 'c_b c_a c_c'); // the last one written wins (Quests.expectBack)
    } finally { await store.close(); }
  }
});

test('1564: but not for a friend whose record was last written long before that', async (t) => {
  const { w, c } = await restarted(t, () => '', (dir, charId) => {
    lastPlayed(dir, charId, 6);
    rmSync(join(dir, 'waiting-steps.json'), { force: true }); // finding 2529: nor did a step wait for them; by the records alone
  });
  await settle(Quests.MISSED_AFTER_MS + 1500);
  assert.equal(rec(w, c).journal?.['fg_x'], 10);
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

// Finding 2529: and the steps that wait are on disk. A second restart (a rollback, one more hotfix) found the friend's page still loading.
for (const how of ['stopped', 'killed'] as const) {
  test(`2529: the steps that wait for a friend outlive a server that is ${how}`, async (t) => {
    const { w, a, c } = await threeOnTheRoad(t, tables);
    await stage(w, c, 'fg_x', 10); await stage(w, a, 'fg_x', 10);
    c.c.close();
    await until(() => !w.server.roster.inWorld().some((p) => p.charId === c.charId), 'the page is gone');
    await stage(w, a, 'fg_x', 20); await stage(w, a, 'fg_x', 30);
    let dir = w.dataDir;
    if (how === 'stopped') await w.stop();
    else { await settle(2500); dir = tmpDataDir(); cpSync(w.dataDir, dir, { recursive: true }); } // the two-second pass; no close()
    const w2 = await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 600 } }, undefined, tables, dir);
    const c2 = await w2.join(c.name, true);
    await until(() => rec(w2, c2).journal?.['fg_x'] === 30, 'both steps');
    await until(() => told(c2.c).length === 2, 'the page is told');
    assert.deepEqual(told(c2.c), [20, 30], 'in order');
    await until(() => !existsSync(join(dir, 'waiting-steps.json')), 'nobody waits any more, and the file is gone');
  });
}

test("2529: so does a friend's wait for the value the writer's open box will set", () => {
  type Waits = { pendingLocalCredit: Map<string, { names: Set<string>; charId: string; until: number }[]> };
  const path = join(tmpDataDir(), 'waiting-steps.json'), now = Date.now(), make = () => new Quests({} as never);
  const q = make(), next = make();
  (q as unknown as Waits).pendingLocalCredit.set('ava', [{ names: new Set(['state@c:7:1']), charId: 'bram', until: now + 60_000 }, { names: new Set(['gone']), charId: 'bram', until: now - 1 }]);
  assert.equal(q.saveWaiting(path, now), 1);
  next.loadWaiting(path, now + 1000);
  assert.deepEqual((next as unknown as Waits).pendingLocalCredit.get('ava'), [{ names: new Set(['state@c:7:1']), charId: 'bram', until: now + 60_000 }]);
  writeFileSync(path, '{"v":1,"at":');
  const half = make();
  assert.equal(half.loadWaiting(path, now), 0, 'half a file: nothing, and the server starts');
  half.saveWaiting(path, now);
  assert.equal(existsSync(path), false, 'and its first pass takes it away');
});

// The file was deleted as it was read, and written again two seconds after the start: a server that ended in between left nothing.
test('2529: a server that ends while it is starting leaves what waits to the next one', () => {
  type Waits = { pendingLocalCredit: Map<string, { names: Set<string>; charId: string; until: number }[]> };
  const path = join(tmpDataDir(), 'waiting-steps.json'), now = Date.now(), make = () => new Quests({} as never);
  const first = make(), third = make();
  (first as unknown as Waits).pendingLocalCredit.set('ava', [{ names: new Set(['state@c:7:1']), charId: 'bram', until: now + 60_000 }]);
  first.saveWaiting(path, now);
  make().loadWaiting(path, now + 1000); // the second: no pass, no stop
  third.loadWaiting(path, now + 2000);
  assert.equal((third as unknown as Waits).pendingLocalCredit.get('ava')?.length, 1, 'the third still has it');
  third.saveWaiting(path, now + 3000);
  assert.equal(existsSync(path), true, 'and so would the next');
  third.saveWaiting(path, now + 61_000);
  assert.equal(existsSync(path), false, 'nobody waits any more: gone');
});
