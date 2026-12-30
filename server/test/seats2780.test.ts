// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2780: an update sends every page away for a new engine. Whoever's page needed longer than the two minutes a place is
// kept was a newcomer at the login: they waited while the world ran slow, and in a full world their place was somebody else's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer, type RunningServer } from '../src/server';
import { BanStore } from '../src/persist/banstore';
import { LoginTicketStore } from '../src/auth/identities';
import { MIN_HEADS, PEER_GRACE_MS } from '../src/core/simhold';
import { BACK_INSIDE_MS, InsideBefore, SEAT_HOLD_MS } from '../src/core/worldline';
import { TestClient, tmpDataDir } from './helpers';

type T = { after(f: () => unknown): void };
type Row = [string, { charId: string; expiresAt: number; seatUntil: number }];
const FIVE_MIN = 5 * 60_000 + 1000;

/** A world whose server can be stopped and started again on the same data. */
function world(t: T) {
  const dataDir = tmpDataDir(t as never), sharedDir = tmpDataDir(t as never), tickets = new LoginTicketStore(60 * 60_000, sharedDir);
  let s: RunningServer | undefined;
  t.after(() => s?.close());
  const start = async (maxPlayers: number): Promise<RunningServer> => {
    s = await startServer({ requireGameData: false, dataDir, sharedDir, port: 0, host: '127.0.0.1',
      configOverride: { server: { maxPlayers, holdJoinsSimReal: 0.95 }, limits: { maxConnsPerIp: 64, loginPerMinPerIp: 1000 } } as never });
    return s;
  };
  const stop = async (): Promise<void> => { const was = s; s = undefined; await was?.close(); };
  const dial = async (name: string, characterId?: string) => {
    const at = s!, key = name.toLowerCase(), c = await TestClient.connect(at.port);
    t.after(() => c.close());
    c.hello(); await c.waitJson('SessionHelloOk');
    c.sendJson({ t: 'SessionLoginTicket', ticket: tickets.mint(key, key), ...(characterId ? { characterId } : {}) } as never);
    await c.waitUntil(() => c.inbox.json.some((m) => m.t === 'SessionWelcome' || m.t === 'SessionDisconnect'), 'an answer to the login', 15_000);
    const no = c.inbox.json.find((m) => m.t === 'SessionDisconnect');
    if (!no) {
      c.sendJson({ t: 'SessionReady' });
      await c.waitUntil(() => at.roster.activeForAccount(key)?.inWorld === true, `${name} is in the world`, 15_000);
    }
    return { c, in: !no, code: String(no?.['code'] ?? ''), detail: String(no?.['detail'] ?? '') };
  };
  const enter = async (name: string, characterId?: string) => { const d = await dial(name, characterId); assert.ok(d.in, `${name}: ${d.detail}`); return d.c; };
  /** A finished character that stands in the world: one in creation is not kept over a restart. */
  const settleIn = async (name: string, characterId?: string) => {
    if (!await s!.accounts.get(name.toLowerCase())) await s!.accounts.register(name, 'pw-long-' + name);
    const c = await enter(name, characterId);
    c.sendEvent('ChargenComplete', {});
    c.sendCellChange('5,0', 5 * 8192 + 4096, 4096, 0);
    await c.waitUntil(() => s!.roster.humansInWorld().some((p) => p.accountKey === name.toLowerCase() && p.cellKey === '5,0' && (characterId === undefined || p.charId === characterId)), `${name} stands there`, 15_000);
    return c;
  };
  const leave = async (c: TestClient, name: string): Promise<void> => {
    c.sendEvent('PlayerLeaving', {}); await c.closed;
    await c.waitUntil(() => s!.roster.activeForAccount(name.toLowerCase()) === undefined, `${name} has left`, 10_000);
  };
  const file = join(dataDir, 'resume-tickets.json');
  /** The next server starts, for its reconnects, this much later than the last one stopped. */
  const later = (ms: number): void => writeFileSync(file, JSON.stringify((JSON.parse(readFileSync(file, 'utf8')) as Row[])
    .map(([token, k]) => [token, { ...k, expiresAt: k.expiresAt - ms, seatUntil: k.seatUntil - ms }])));
  return { start, stop, dial, enter, settleIn, leave, later, dataDir, sharedDir, file };
}

/** The world has run slow for three windows: the door is shut. */
function slow(s: RunningServer): void {
  const at = (speed: number) => [{ region: 'world', peerId: 7, recent: { simReal: speed, frames: Math.round(10_000 * speed / 50) } }], t0 = Date.now() - PEER_GRACE_MS - 60_000;
  s.simHold.look(at(1), s.roster.humanCount, 0, t0);
  for (let i = 0; i < 3; i++) s.simHold.look(at(0.8), s.roster.humanCount, 0, t0 + PEER_GRACE_MS + i * 10_000);
  assert.ok(s.simHold.door.held);
}

test('2780: a page that is back after more than five minutes comes in with 20 inside and a slow world; a newcomer, one who signed out and one who was banned do not', { timeout: 180_000 }, async (t) => {
  const w = world(t), names = Array.from({ length: MIN_HEADS }, (_, i) => `Quick${i}`);
  const one = await w.start(128);
  for (const n of [...names, 'Slow', 'Banned']) await w.settleIn(n);
  await w.leave(await w.settleIn('Gone'), 'Gone');
  await one.accounts.register('Fresh', 'pw-long-Fresh');
  await w.stop();
  w.later(FIVE_MIN); // the reconnects and their two minutes are over
  const bans = new BanStore(w.sharedDir); bans.banAccount('Banned', 'staff', 'test'); await bans.close();

  const two = await w.start(128);
  for (const n of names) await w.enter(n);
  slow(two);
  const fresh = await w.dial('Fresh');
  assert.deepEqual([fresh.in, fresh.code], [false, 'SERVER_FULL']); assert.match(fresh.detail, /busy/);
  assert.equal((await w.dial('Gone')).code, 'SERVER_FULL', 'signed out before the stop');
  assert.equal((await w.dial('Banned')).code, 'BANNED');
  const slowOne = await w.enter('Slow');
  await w.leave(slowOne, 'Slow');
  assert.equal((await w.dial('Slow')).code, 'SERVER_FULL', 'signed out after it: a newcomer now');
});

test('2780: a full world keeps the place of who is not back yet, lets nobody in above its limit, and keeps none for the banned', { timeout: 120_000 }, async (t) => {
  const w = world(t), one = await w.start(3);
  for (const n of ['Ann', 'Bob', 'Cyd']) await w.settleIn(n);
  await one.accounts.register('Dee', 'pw-long-Dee');
  await w.stop(); w.later(FIVE_MIN);

  const two = await w.start(3);
  await w.enter('Ann'); await w.enter('Bob');
  const dee = await w.dial('Dee');
  assert.equal(dee.in, false, "the third place is Cyd's"); assert.match(dee.detail, /number 1 in line/);
  await w.enter('Cyd');
  assert.equal((await w.dial('Dee')).in, false);
  assert.equal(two.roster.humanCount, 3);
  await w.stop(); w.later(FIVE_MIN);

  const bans = new BanStore(w.sharedDir); bans.banAccount('Cyd', 'staff', 'test'); await bans.close(); // before anybody dials: the server asks for bans every ten seconds
  await w.start(3);
  await w.enter('Ann'); await w.enter('Bob');
  await w.settleIn('Dee');
  await w.stop(); w.later(FIVE_MIN);

  const four = await w.start(2); // the operator has lowered the limit meanwhile
  await w.enter('Ann'); await w.enter('Bob');
  assert.equal((await w.dial('Dee')).code, 'SERVER_FULL', 'inside before, and still not above the limit');
  assert.equal(four.roster.humanCount, 2);
});

test('2780: after its fifteen minutes the list has run out: the place is free, and who comes then is a newcomer', { timeout: 120_000 }, async (t) => {
  const w = world(t), one = await w.start(3);
  for (const n of ['Ann', 'Bob', 'Cyd']) await w.settleIn(n);
  await one.accounts.register('Dee', 'pw-long-Dee');
  await w.stop(); w.later(FIVE_MIN);
  const two = await w.start(3);
  await w.enter('Ann'); await w.enter('Bob');
  assert.equal((await w.dial('Dee')).in, false);
  two.insideBefore.kept(() => false, () => false, Date.now() + BACK_INSIDE_MS); // the time is over
  await w.enter('Dee');
  assert.equal((await w.dial('Cyd')).code, 'SERVER_FULL');
});

test('2780: a server that was killed left no list: the records keep the place, but not of who had signed out', { timeout: 120_000 }, async (t) => {
  const w = world(t), one = await w.start(3);
  for (const n of ['Ann', 'Bob']) await w.settleIn(n);
  await w.leave(await w.settleIn('Gone'), 'Gone');
  await one.accounts.register('Eve', 'pw-long-Eve');
  await w.stop(); rmSync(w.file, { force: true });
  const two = await w.start(3);
  assert.equal(two.insideBefore.kept(() => false, () => false).size, 2);
  await w.settleIn('Gone');
  assert.equal((await w.dial('Eve')).in, false, 'Ann and Bob are awaited');
  await w.settleIn('Ann'); await w.settleIn('Bob');
  await w.stop(); rmSync(w.file, { force: true });
  assert.equal((await w.start(3)).insideBefore.kept(() => false, () => false).size, 3, 'who came back after signing out counts again');
});

test('3861: who was back after the stop and has left again has the two minutes of everybody, not the rest of the fifteen', () => {
  const list = new InsideBefore([{ accountKey: 'a_one', charId: 'one' }, { accountKey: 'a_two', charId: 'two' }], 1_000);
  const awaited = (inside: string[]) => [...list.kept((c) => inside.includes(c), () => false, 2_000).keys()];
  assert.deepEqual(awaited([]), ['one', 'two'], 'nobody is back yet');
  list.cameBack('one');
  assert.deepEqual(awaited(['one']), ['two'], 'one is inside');
  assert.deepEqual(awaited([]), ['two'], 'and has left again: the reconnect ticket keeps that place for two minutes, this list no more');
});

test('2780: who had dropped out so long before the stop that their place was gone has none after it', () => {
  const stop = 1_000_000_000, seat = (ago: number) => stop - ago + SEAT_HOLD_MS;
  const of = (...were: [string, number | undefined][]) => [...new InsideBefore(were.map(([charId, seatUntil]) => ({ accountKey: 'a_' + charId, charId, ...(seatUntil === undefined ? {} : { seatUntil }) })), stop).kept(() => false, () => false, stop).keys()];
  assert.deepEqual(of(['here', seat(0)], ['blink', seat(60_000)], ['away', seat(4 * 60_000)], ['valve', 0]), ['here', 'blink']);
  assert.deepEqual(of(['valve', 0]), []);
  assert.deepEqual(of(['crash', undefined]), ['crash']);
  assert.deepEqual(of(), []);
});

test('2780: a second stop before everybody was back: who is still loading keeps what is left of their fifteen minutes, and no more', { timeout: 120_000 }, async (t) => {
  const w = world(t), one = await w.start(3);
  for (const n of ['Ann', 'Bob', 'Cyd']) await w.settleIn(n);
  await one.accounts.register('Dee', 'pw-long-Dee');
  await w.stop(); w.later(FIVE_MIN);
  await w.start(3);
  await w.enter('Ann'); await w.enter('Bob');
  await w.stop(); // taken back, and Cyd's page loads the engine a second time
  const kept = join(w.dataDir, 'inside-before.json'), rows = JSON.parse(readFileSync(kept, 'utf8')) as [string, string, number][];
  assert.deepEqual(rows.map((r) => r[1]), ['cyd'], 'who was back has a reconnect of their own');
  assert.ok(rows[0]![2] <= Date.now() + BACK_INSIDE_MS - 1, 'the end of the first fifteen minutes');
  const three = await w.start(3);
  assert.ok(three.insideBefore.fromBefore(rows[0]![0]), 'the area valve lets them by too');
  await w.enter('Ann'); await w.enter('Bob');
  assert.equal((await w.dial('Dee')).in, false, "the third place is still Cyd's");
  await w.enter('Cyd');
  await w.stop();
  assert.ok(!existsSync(kept), 'everybody was back');

  const now = 1_000_000_000, file = join(w.dataDir, 'rows.json'), of = (at: number) => [...new InsideBefore([], at, file).kept(() => false, () => false, at).keys()];
  const write = () => writeFileSync(file, JSON.stringify([['a', 'x', now + 60_000], ['b', 'y', now - 1], ['c', 7, now], null]));
  write(); assert.deepEqual(of(now), ['a']);
  assert.ok(!existsSync(file), 'read once');
  write(); assert.deepEqual(of(now + 60_000), []);
  writeFileSync(file, '{'); assert.deepEqual(of(now), []);
});

test('2780: who comes back as another of their own characters has the place of the first one', { timeout: 120_000 }, async (t) => {
  const w = world(t), one = await w.start(3);
  for (const n of ['Ann', 'Bob', 'Cyd']) await w.settleIn(n);
  await one.accounts.register('Dee', 'pw-long-Dee');
  const second = one.accounts.createCharacter((await one.accounts.get('cyd'))!, 'Second') as { id: string };
  await w.stop(); w.later(FIVE_MIN);
  await w.start(3);
  await w.enter('Ann'); await w.enter('Bob');
  assert.equal((await w.dial('Dee')).in, false);
  const cyd = await w.dial('Cyd', second.id);
  assert.ok(cyd.in, cyd.detail);
  await w.leave(cyd.c, 'Cyd');
  await w.enter('Dee'); // and the first one's place went with it
});

test('2780: a second tab of who is back already does not take the place of their other character, who is still on the way', { timeout: 120_000 }, async (t) => {
  const w = world(t), one = await w.start(3);
  await w.settleIn('Cyd');
  const first = one.roster.activeForAccount('cyd')!.charId;
  const second = one.accounts.createCharacter((await one.accounts.get('cyd'))!, 'Second') as { id: string };
  await w.settleIn('Cyd', second.id); // two characters of one account, both in the world
  assert.equal(one.roster.humanCount, 2);
  await w.stop(); w.later(FIVE_MIN);
  const two = await w.start(3), awaited = () => two.insideBefore.kept((c) => two.roster.activeForChar(c) !== undefined, () => false);
  assert.equal(awaited().size, 2);
  await w.enter('Cyd', first);
  assert.deepEqual([...awaited().keys()], [second.id]);
  await w.enter('Cyd', first); // the same character again, over the session that is still there
  assert.deepEqual([...awaited().keys()], [second.id]);
});
