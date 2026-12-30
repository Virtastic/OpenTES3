// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2678 (OT3-3682): Corprus worsens once in 24 hours of the character's clock, and the world's clock runs on while they
// are signed out. The login puts the next worsening as far ahead as it was at the goodbye; what they play and rest counts as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { corprusDue } from '../src/core/corpruswait';
import { absGameHours } from '../src/core/worldstate';
import type { PlayerDoc } from '../src/persist/playerstore';
import { TestClient, tmpDataDir } from './helpers';

type T = { after(fn: () => unknown): void };
type Clock = { gameHour: number; day: number; month: number; year: number };
const near = (a: number, b: number, what: string): void => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} instead of ${b}`);
const wait = (ms = 150): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The engine's time stamp for the world's clock, DaysPassed * 24 + GameHour, by hand: 16 Last Seed 427 is day 1. */
const DAY_ONE = absGameHours({ gameHour: 0, day: 15, month: 8, year: 427 });
const worldH = (s: RunningServer): number => absGameHours((s.world as unknown as { cells: { worldM7(): { time: Clock } } }).cells.worldM7().time) - DAY_ONE;
const start = async (t: T, dataDir = tmpDataDir(), rules: object = {}): Promise<{ server: RunningServer; dataDir: string }> => {
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, rules: { timeSkip: 'anyone', ...rules }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } as never });
  t.after(() => server.close());
  // A new world of this line begins a month before day 1 (put right in January's): no hour of a character lies there.
  if (worldH(server) < 0) server.api.world.advanceTime(40 * 24);
  return { server, dataDir };
};
interface In { c: TestClient; id: string; clock: number; corprus: PlayerDoc['corprus'] }
const enter = async (s: RunningServer, name: string, fresh = false): Promise<In> => {
  const c = await TestClient.connect(s.port);
  let rec: PlayerDoc | undefined;
  if (fresh) {
    await c.joinAsNew(name, 'hunter22');
    await c.waitEvent('PlayerList');
    c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_02', isMale: true, class: 'nightblade', name });
    c.sendEvent('ChargenComplete', {});
    await wait();
  } else rec = (await c.joinExisting(name) as { playerRecord?: PlayerDoc }).playerRecord;
  await c.waitEvent('WorldTime');
  const told = c.inbox.events.filter((e) => e.name === 'TimeOffset').pop()?.value as { clock: number } | undefined;
  return { c, id: s.roster.inWorld().find((p) => p.name === name)!.charId, clock: worldH(s) + (told?.clock ?? 0), corprus: rec?.corprus };
};
const ill = async (s: RunningServer, p: In, w: number, inH: number): Promise<void> => {
  p.c.sendEvent('PlayerCorprus', { w, next: p.clock + inH });
  for (let i = 0; i < 60 && s.playerStore.getCached(p.id)?.corprus?.next !== p.clock + inH; i++) await wait(50);
  near(s.playerStore.getCached(p.id)!.corprus!.next!, p.clock + inH, 'filed');
};
const leave = async (s: RunningServer, p: In): Promise<void> => {
  p.c.close();
  await p.c.closed;
  for (let i = 0; i < 60 && s.roster.inWorld().some((x) => x.charId === p.id); i++) await wait(50);
  assert.ok(!s.roster.inWorld().some((x) => x.charId === p.id), 'signed out');
};

test('finding 2678: how far ahead the next worsening is', () => {
  assert.equal(corprusDue(510, 1000, 500), 1010, 'ten hours were left, ten hours are left');
  assert.equal(corprusDue(510, 500, 500), 510, 'no time has passed');
  assert.equal(corprusDue(510, 499, 500), 510, 'the stamp of a beat lies a little ahead: nothing comes back, nothing is lost');
  assert.equal(corprusDue(499, 700, 500), 699, 'it was due as they left: due at once, and once');
  assert.equal(corprusDue(600, 700, 500), 724, 'never further off than a day');
  assert.equal(corprusDue(900, 700, 500), 900, 'and never brought nearer');
  assert.equal(corprusDue(510, 1000, undefined), 1024, 'an old record that is overdue');
  assert.equal(corprusDue(1010, 1000, undefined), 1010, 'an old record that is not');
});

test('finding 2678: a night, a week and two months away are no day of the disease; days played are', async (t) => {
  const { server } = await start(t);
  let p = await enter(server, 'Gareswait', true);
  await ill(server, p, 3, 9);
  for (const away of [12 * 24 + 7, 210 * 24, 1800 * 24 + 0.5, 0.1]) {
    await leave(server, p);
    server.api.world.advanceTime(away);
    p = await enter(server, 'Gareswait');
    assert.equal(p.corprus?.w, 3, 'nothing is given or taken');
    near(p.corprus!.next! - p.clock, 9, `after ${away} h away`);
  }
  // In the world: its hours count, and so do those they rest.
  const due = p.corprus!.next!;
  server.api.world.advanceTime(5);
  p.c.sendEvent('WorldTimeRequest', { advanceHours: 3, reason: 'rest' });
  await p.c.waitEvent('TimeOffset', (v) => (v as { hours: number }).hours === 3);
  assert.equal(server.playerStore.getCached(p.id)!.corprus!.next, due, 'untouched while they play');
  await leave(server, p);
  server.api.world.advanceTime(300);
  p = await enter(server, 'Gareswait');
  t.after(() => p.c.close());
  near(p.corprus!.next! - p.clock, 1, 'eight of the nine hours are lived');
});

test('finding 2678: a friend who rests meanwhile moves nothing, nor does a line that is lost for seconds, ten times over', async (t) => {
  const { server } = await start(t);
  let p = await enter(server, 'Garesline', true);
  const friend = await enter(server, 'Garesfriend', true);
  t.after(() => friend.c.close());
  await ill(server, p, 1, 2);
  await leave(server, p);
  friend.c.sendEvent('WorldTimeRequest', { advanceHours: 24, reason: 'rest' });
  await friend.c.waitEvent('TimeOffset');
  p = await enter(server, 'Garesline');
  near(p.corprus!.next! - p.clock, 2, 'the friend slept a day');
  for (let i = 0; i < 10; i++) {
    await leave(server, p);
    server.api.world.advanceTime(10 * 30 / 3600); // ten seconds
    p = await enter(server, 'Garesline');
  }
  near(p.corprus!.next! - p.clock, 2, 'ten lost lines');
  await leave(server, p);
});

test('finding 2678: a second page takes over, and the old line leaves after the new one is in', async (t) => {
  const { server } = await start(t);
  const old = await enter(server, 'Garestwo', true);
  await ill(server, old, 5, 9);
  server.api.world.advanceTime(5);
  let p = await enter(server, 'Garestwo');
  near(p.corprus!.next! - p.clock, 4, 'five hours were played, and nobody was away');
  old.c.close();
  await old.c.closed;
  await wait(300);
  assert.equal(server.playerStore.getCached(p.id)!.corprus!.next, p.corprus!.next, 'the old line leaves: nothing moves');
  server.api.world.advanceTime(1);
  await leave(server, p);
  server.api.world.advanceTime(100);
  p = await enter(server, 'Garestwo');
  t.after(() => p.c.close());
  near(p.corprus!.next! - p.clock, 3, 'one more hour played, a hundred away');
});

test('finding 2678: two logins in a row that never reach the world', async (t) => {
  const { server } = await start(t);
  let p = await enter(server, 'Garesdoor', true);
  await ill(server, p, 5, 9);
  await leave(server, p);
  for (const away of [40, 0.5]) {
    server.api.world.advanceTime(away);
    const c = await TestClient.connect(server.port);
    c.hello();
    await c.waitJson('SessionHelloOk');
    c.login('Garesdoor', 'hunter22');
    const rec = (await c.waitJson('SessionWelcome') as { playerRecord?: PlayerDoc }).playerRecord;
    near(rec!.corprus!.next! - worldH(server), 9, `at the door after ${away} h`);
    c.close();
    await c.closed;
    await wait(300);
  }
  server.api.world.advanceTime(70);
  p = await enter(server, 'Garesdoor');
  t.after(() => p.c.close());
  near(p.corprus!.next! - p.clock, 9, 'let in at last');
});

test('finding 2678: the server stops in between, or is killed', async (t) => {
  const { server, dataDir } = await start(t);
  const a = await enter(server, 'Garesstop', true);
  await ill(server, a, 2, 6);
  server.api.world.advanceTime(4); // the beat files where they stand: up to two minutes on, for a server that is killed after it
  const beat = server.playerStore.getCached(a.id)!.corprusSeenH!, now = worldH(server);
  assert.ok(beat >= now + 30 * 105 / 3600 && beat <= now + 1.001, `the beat's stamp: ${beat} at ${now}`);
  await server.flush();
  await server.close();
  a.c.close();
  const { server: again } = await start(t, dataDir);
  again.api.world.advanceTime(50);
  const b = await enter(again, 'Garesstop');
  t.after(() => b.c.close());
  const left = b.corprus!.next! - b.clock;
  assert.ok(left <= 2 + 1e-6 && left >= 1 - 1e-3, `two hours were left, ${left} are`);
});

test('finding 2678: a record from before this, and one that is cured', async (t) => {
  const { server } = await start(t);
  let p = await enter(server, 'Garesold', true);
  await ill(server, p, 40, 5);
  await leave(server, p);
  server.playerStore.update(p.id, (d) => { delete d.corprusSeenH; });
  server.api.world.advanceTime(500);
  p = await enter(server, 'Garesold');
  assert.equal(p.corprus?.w, 40, 'what they have stays');
  near(p.corprus!.next! - p.clock, 24, 'a day from now');
  p.c.sendEvent('PlayerCorprus', { k: 40 });
  await wait();
  await leave(server, p);
  server.api.world.advanceTime(500);
  p = await enter(server, 'Garesold');
  t.after(() => p.c.close());
  assert.deepEqual(p.corprus, { k: 40 }, 'cured: nothing is put back');
});
// >>> offlineDays
test('finding 2678: with [rules] offlineDays = "own" the days away are not counted twice, switched on and off again', async (t) => {
  const dataDir = tmpDataDir();
  let p: In | undefined;
  for (const [i, offlineDays] of (['world', 'own', 'own', 'world'] as const).entries()) {
    const { server } = await start(t, dataDir, { offlineDays });
    for (const away of [31, 12 * 24 + 7]) {
      if (p) {
        server.api.world.advanceTime(away);
        p = await enter(server, 'Garesown');
        assert.equal(p.corprus?.w, 7);
        near(p.corprus!.next! - p.clock, 11, `start ${i}, ${offlineDays}, ${away} h away`);
      } else {
        p = await enter(server, 'Garesown', true);
        await ill(server, p, 7, 11);
      }
      await leave(server, p);
    }
    await server.flush();
    await server.close();
  }
});
