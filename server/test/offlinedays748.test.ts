// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 748: the world's calendar runs on while a player is logged out, about thirty days
// for one real one, so a contract, a room or a disease ran down overnight. [rules] offlineDays =
// "own" ("world" is the default): the whole days a character was away do not pass for them.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { calendarAfter, clockOffsetHours } from '../src/core/worldtime';
import { absGameHours } from '../src/core/worldstate';
import { nightOf } from '../src/core/storymovie';
import { loadConfig } from '../src/config';
import { TestClient, tmpDataDir } from './helpers';

type Clock = { gameHour: number; day: number; month: number; year: number; timeScale: number };

interface Offset { hours: number; sky: number; clock: number }
type T = { after(fn: () => unknown): void };

const start = async (t: T, dataDir = tmpDataDir(), rules: object = {}): Promise<{ server: RunningServer; dataDir: string }> => {
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, rules: { timeSkip: 'anyone', offlineDays: 'own', ...rules }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  return { server, dataDir };
};
const enter = async (server: RunningServer, name: string, fresh = false): Promise<TestClient> => {
  const c = await TestClient.connect(server.port);
  if (fresh) await c.joinAsNew(name); else await c.joinExisting(name);
  await c.waitEvent('WorldTime');
  // A character has a record once it has declared anything at all.
  if (fresh) {
    c.sendEvent('JournalEntry', { questId: 'mg_staffofmagnus', index: 10 });
    await new Promise((r) => setTimeout(r, 150));
  }
  return c;
};
const leave = async (_server: RunningServer, c: TestClient): Promise<void> => {
  c.close();
  await c.closed;
  await new Promise((r) => setTimeout(r, 150)); // the server's half of the close
};
/** The offset the join told, if any (it is sent ahead of WorldTime). */
const told = (c: TestClient): Offset => (c.inbox.events.filter((e) => e.name === 'TimeOffset').pop()?.value as Offset | undefined) ?? { hours: 0, sky: 0, clock: 0 };

test('finding 748: the whole days a character was away do not pass for them; the hour stays the world\'s', async (t) => {
  const { server } = await start(t);
  const a = await enter(server, 'Sleeper', true);
  const b = await enter(server, 'Awake', true);
  await leave(server, a);
  server.api.world.advanceTime(12 * 24 + 7); // a night in real life
  const back = await enter(server, 'Sleeper');
  t.after(() => back.close());
  const off = told(back);
  assert.equal(off.clock, -12 * 24, 'twelve days did not pass for them');
  assert.equal(off.clock - off.sky, 0, 'the sky and the clock show the same hour, the friend\'s');
  assert.equal(b.inbox.events.filter((e) => e.name === 'TimeOffset').length, 0, 'who stayed lived through them');
  // Awake, the days count as before.
  server.api.world.advanceTime(48);
  back.sendEvent('WorldTimeRequest', { advanceHours: 10, reason: 'rest' });
  const rested = (await back.waitEvent('TimeOffset', (v) => (v as Offset).hours === -12 * 24 + 10)).value as Offset;
  assert.deepEqual([rested.clock, rested.sky], [-12 * 24 + 10, -12 * 24], 'a rest moves their clock on from there, the sky keeps its hour');
  b.close();
});

test('finding 748: absences add up, a short one costs nothing, and the calendar never goes back', async (t) => {
  const { server } = await start(t);
  let c = await enter(server, 'Often', true);
  let world = 0, last = 0;
  for (const h of [5, 30, 23.5, 100, 24]) {
    await leave(server, c);
    server.api.world.advanceTime(h);
    world += h;
    c = await enter(server, 'Often');
    const now = world + told(c).clock;
    assert.ok(now >= last && now - last < 24, `after ${h} h away their clock moved ${now - last} h`);
    last = now;
  }
  assert.equal(told(c).clock, -(24 + 96 + 24));
  c.close();
});

test('finding 748: it holds over a server restart and a crash that never saw the player leave', async (t) => {
  const { server, dataDir } = await start(t);
  const a = await enter(server, 'Restarted', true);
  server.api.world.advanceTime(50); // online: the stamp follows the clock
  await server.close(); // the player never closed
  a.close();
  const { server: again } = await start(t, dataDir);
  again.api.world.advanceTime(10 * 24 + 2); // (the stamp may lie an hour ahead of a server that was cut off)
  const back = await enter(again, 'Restarted');
  t.after(() => back.close());
  assert.equal(told(back).clock, -10 * 24);
});

test('finding 748: switched off again (or started with a lost config) no saved day passes at once; from then on the days count as they always did', async (t) => {
  const { server, dataDir } = await start(t);
  const a = await enter(server, 'Switch', true);
  await leave(server, a);
  server.api.world.advanceTime(72);
  const b = await enter(server, 'Switch');
  assert.equal(told(b).clock, -72);
  await leave(server, b);
  await server.close();
  const { server: old } = await start(t, dataDir, { offlineDays: 'world' });
  const c = await enter(old, 'Switch');
  assert.equal(told(c).clock, -72, 'three days did not pass at one login');
  await leave(old, c);
  old.api.world.advanceTime(72);
  const d = await enter(old, 'Switch');
  assert.equal(told(d).clock, -72, 'the world\'s rule: these three did, and nothing more was saved');
  // Switched on again: the days played under the old rule are no days away.
  await leave(old, d);
  await old.close();
  const { server: on } = await start(t, dataDir);
  const e = await enter(on, 'Switch');
  assert.equal(told(e).clock, -72);
  await leave(on, e);
  on.api.world.advanceTime(72);
  const f = await enter(on, 'Switch');
  t.after(() => f.close());
  assert.equal(told(f).clock, -144);
});

test('finding 748: "world" is the default, and leaves nothing in the record', async (t) => {
  assert.equal(loadConfig(tmpDataDir()).rules.offlineDays, 'world');
  const { server } = await start(t, tmpDataDir(), { offlineDays: undefined });
  const a = await enter(server, 'Plain', true);
  const charId = server.roster.inWorld().find((p) => p.name === 'Plain')!.charId;
  server.api.world.advanceTime(72);
  const doc = server.playerStore.getCached(charId)!;
  assert.deepEqual([doc.clockSeenH, doc.awayHours], [undefined, undefined]);
  a.close();
});

test('finding 748: a killed server knows the last minute only roughly: no day they had begun comes back', async (t) => {
  const { server, dataDir } = await start(t);
  const a = await enter(server, 'Midnight', true);
  const charId = server.roster.inWorld().find((p) => p.name === 'Midnight')!.charId;
  const time = (server.world as unknown as { cells: { worldM7(): { time: Clock } } }).cells.worldM7().time;
  server.api.world.advanceTime(24 - time.gameHour + 23.7); // 23:42, the beat's stamp
  const seen = server.playerStore.getCached(charId)!.clockSeenH!;
  const lived = absGameHours(time) + 0.5 * (60 + 45) / 60; // past midnight, and then nothing more is written: the next beat after a minute, its sweep 45 s on (30 game hours to the hour)
  assert.ok(seen >= lived, `${seen} < ${lived}`);
  // Whenever they come back, they are no earlier than that.
  for (let h = 0; h < 80; h += 0.25) {
    const now = lived + h, away = Math.max(0, Math.floor((now - seen) / 24) * 24);
    assert.ok(now - away >= lived, `after ${h} h`);
  }
  void dataDir; a.close();
});

test('finding 748: a character from before this has no stamp: the first absence costs what it always did, the next one nothing', async (t) => {
  const dataDir = tmpDataDir();
  const { server } = await start(t, dataDir, { offlineDays: 'world' });
  const a = await enter(server, 'Veteran', true);
  a.sendEvent('WorldTimeRequest', { advanceHours: 30, reason: 'rest' });
  await a.waitEvent('TimeOffset');
  await leave(server, a);
  await server.close();
  const { server: now } = await start(t, dataDir);
  now.api.world.advanceTime(100);
  const b = await enter(now, 'Veteran');
  assert.equal(told(b).clock, 30, 'what they rested stays, nothing comes off');
  await leave(now, b);
  now.api.world.advanceTime(100);
  const c = await enter(now, 'Veteran');
  t.after(() => c.close());
  assert.equal(told(c).clock, 30 - 96);
});

test('finding 748: the night a story movie counts by is the character\'s own', () => {
  const t = { gameHour: 22, day: 28, month: 8, year: 427 };
  assert.equal(nightOf(t, -240), nightOf({ ...t, day: 18 }, 0));
});

test('finding 748: a journal entry is dated on the same calendar', () => {
  assert.equal(clockOffsetHours(-72), -72);
  assert.equal(clockOffsetHours(-62, 'shared', 'sky'), -72, 'whole days, downwards');
  assert.deepEqual(calendarAfter({ gameHour: 9, day: 2, month: 1, year: 428 }, -72), { day: 30, month: 12, year: 427 });
  assert.deepEqual(calendarAfter({ gameHour: 9, day: 2, month: 3, year: 428 }, -38), { day: 28, month: 2, year: 428 });
});

test('finding 748: who plays on is stamped with the ordinary sweep, not with a write of its own each minute', async (t) => {
  const { server } = await start(t);
  const a = await enter(server, 'Awake', true);
  t.after(() => a.close());
  const charId = server.roster.inWorld().find((p) => p.name === 'Awake')!.charId, how: (string | undefined)[] = [];
  const store = server.playerStore, update = store.update.bind(store);
  store.update = (key, fn, flush) => { if (key === charId) { const was = store.getCached(key)?.clockSeenH; update(key, fn, flush); if (store.getCached(key)?.clockSeenH !== was) how.push(flush); } else update(key, fn, flush); };
  server.api.world.advanceTime(5);
  server.api.world.advanceTime(5);
  assert.ok(how.length >= 2, 'the stamp follows the clock');
  assert.deepEqual([...new Set(how)], ['sweep']);
});
