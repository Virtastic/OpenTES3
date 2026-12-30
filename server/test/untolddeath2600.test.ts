// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3518 (finding 2600): a death that only the simulator saw is the normal death at the next join, once;
// 0 health on a record without a stored wait is no death at all. On the code before it the first three
// tests find no wait after the join, and the unit tests no noteHealth.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { DeathWait, RESUME_MIN_MS, type DeathRecord } from '../src/core/deathwait';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1';
type T = { after(fn: () => unknown): void };
const bars = (c: number) => ({ hp: { c, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } });
const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms));
const count = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).length;
const fallen = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'ChatMessage' && /has fallen/.test(JSON.stringify(e.value))).length;
const waitOf = (c: TestClient) => c.waitEvent('PlayerDeathWait', (v) => (v as { resume?: boolean }).resume === true, 5000);

/** `peerName`: a second start on the same data needs a name of its own, the first one's account is on record there. */
async function boot(t: T, dataDir: string, delay = 3, peerName?: string) {
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 }, rules: { respawnDelaySeconds: delay } as never } });
  let closed = false;
  const close = async () => { if (!closed) { closed = true; await server.close(); } };
  t.after(close);
  const peer = await TestClient.simPeer(server.port, PASS, peerName);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  return { server, peer, close };
}

/** In the world and driving, with the simulator's word that they are hurt but alive. */
async function playing(t: T, port: number, peer: TestClient) {
  const a = await TestClient.connect(port);
  t.after(() => a.close());
  const w = await a.joinAsNew('Drelas');
  a.playerId = w.playerId;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 10, 20, 30);
  a.sendEvent('PlayerStatsDynamic', bars(100));
  await peer.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === a.playerId); // it stands where the simulator holds the cell
  let seq = 0;
  const drive = setInterval(() => { if (!a.isClosed) a.sendInput({ move: 1 }, ++seq); }, 100);
  t.after(() => clearInterval(drive));
  let hp = 42;
  const report = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars(hp) }] }), 100);
  t.after(() => clearInterval(report));
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 42);
  return { a, set: (c: number) => { hp = c; }, hush: () => clearInterval(report) };
}

const rejoin = async (t: T, port: number) => {
  const b = await TestClient.connect(port);
  t.after(() => b.close());
  await b.joinExisting('Drelas');
  return b;
};

test('killed on a silent line: the join is the normal death, once, and the page saying it again changes nothing', async (t) => {
  const { server, peer } = await boot(t, tmpDataDir());
  const { a, set, hush } = await playing(t, server.port, peer);
  set(0);
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 0); // the page never answers
  hush();
  a.close(); await a.closed;
  const b = await rejoin(t, server.port);
  const w = (await waitOf(b)).value as { leftMs: number; totalMs: number };
  assert.ok(w.leftMs <= 3000 && w.totalMs === 3000, `the minute runs from the fall: ${JSON.stringify(w)}`);
  b.sendCellChange('0,0', 10, 20, 30);
  b.sendEvent('PlayerDeath', { n: 7 }); // the outbox of a page that lived on
  await settle();
  assert.equal(fallen(b), 1, 'the line of the fall, once');
  await b.waitEvent('PlayerResurrect', () => true, 5000);
  b.inbox.events.length = 0;
  b.sendEvent('PlayerDeath', { n: 8 }); // ...and the body it laid down, numbered anew, after the respawn
  await settle();
  assert.equal(count(b, 'PlayerDeathWait'), 0, 'no second wait for the same death');
  assert.equal(fallen(b), 0);
});

test('the body left behind dies: the next login is the normal death', async (t) => {
  const { server, peer } = await boot(t, tmpDataDir());
  const { a, set, hush } = await playing(t, server.port, peer);
  a.close(); await a.closed;
  set(0);
  await settle();
  hush();
  const b = await rejoin(t, server.port);
  await waitOf(b);
  await settle();
  assert.equal(fallen(b), 1);
  b.sendCellChange('0,0', 10, 20, 30);
  await b.waitEvent('PlayerResurrect', () => true, 5000);
});

// s2394 260002 (28 December): the line went out before the page had named its cell, so nobody in the room read it.
test('the body left behind dies: whoever stands in the room reads the line at the next login, once; who is elsewhere does not', async (t) => {
  const { server, peer } = await boot(t, tmpDataDir());
  const other = async (name: string, cell: string, x: number) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId;
    await c.waitEvent('PlayerList');
    c.sendCellChange(cell, x, 20, 30);
    return c;
  };
  const near = await other('Nearby', '0,0', 40), far = await other('Farther', '5,5', 41_000);
  const { a, set, hush } = await playing(t, server.port, peer);
  a.close(); await a.closed;
  set(0);
  await settle();
  hush();
  assert.equal(fallen(near), 0, 'not before the login');
  const b = await rejoin(t, server.port);
  await waitOf(b);
  b.sendCellChange('0,0', 10, 20, 30);
  await settle();
  assert.equal(fallen(near), 1, 'the one in the room');
  assert.equal(fallen(far), 0, 'the one elsewhere');
});

test('the server stops in between: the next one goes on with it', async (t) => {
  const dataDir = tmpDataDir();
  const one = await boot(t, dataDir);
  const { a, set, hush } = await playing(t, one.server.port, one.peer);
  set(0);
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 0);
  hush();
  await one.close();
  const two = await boot(t, dataDir, 3, 'simpeer-second');
  const b = await rejoin(t, two.server.port);
  await waitOf(b);
  await settle();
  assert.equal(fallen(b), 1);
});

test('an old record at 0 without a stored wait: up as before, no wait, no line, no respawn', async (t) => {
  const dataDir = tmpDataDir();
  const one = await boot(t, dataDir, 1);
  const a = await TestClient.connect(one.server.port);
  t.after(() => a.close());
  await a.joinAsNew('Drelas');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 10, 20, 30);
  a.sendEvent('PlayerStatsDynamic', bars(35));
  a.sendEvent('PlayerStatsDynamic', bars(0)); // the page's own bars, and no PlayerDeath after them
  await settle();
  a.close(); await a.closed;
  await one.close();
  const { server } = await boot(t, dataDir, 1, 'simpeer-second');
  const b = await rejoin(t, server.port);
  b.sendCellChange('0,0', 10, 20, 30);
  await settle(RESUME_MIN_MS + 1500);
  assert.equal(count(b, 'PlayerDeathWait'), 0);
  assert.equal(count(b, 'PlayerResurrect'), 0);
  assert.ok(count(b, 'RestoreDone') === 1, 'in the world');
  assert.equal(fallen(b), 0);
});

// Finding 722 once more: the respawn of a wait that ran out while away came before the simulator had built the body, which
// then came out dead. On b2a3c1620 its report was a new fall, and the page's PlayerDeath began a second wait.
test('a body built dead after the respawn is the old death; a fall after a living report is a new one', async (t) => {
  const { server, peer } = await boot(t, tmpDataDir(), 1);
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Drelas');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 10, 20, 30);
  a.sendEvent('PlayerStatsDynamic', bars(35));
  a.sendEvent('PlayerStatsDynamic', bars(0));
  a.sendEvent('PlayerDeath', { n: 1 });
  await a.waitEvent('PlayerDeathWait');
  a.close(); await a.closed;
  await settle(1200); // the wait runs out while away
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  const id = Number((await b.joinExisting('Drelas')).playerId);
  await waitOf(b);
  b.sendCellChange('0,0', 10, 20, 30);
  await b.waitEvent('PlayerResurrect', () => true, 5000);
  b.inbox.events.length = 0;
  const hp = () => server.playerStore.getCached(server.roster.get(id)!.charId)?.stats?.dynamic?.hp?.c;
  const report = (c: number) => peer.sendEvent('AvatarStatsBatch', { entries: [{ id, ...bars(c) }] });
  const until = async (ok: () => boolean, what: string, ms: number) => {
    for (const end = Date.now() + ms; !ok(); await settle(100)) assert.ok(Date.now() < end, what);
  };
  b.sendEvent('PlayerStatsDynamic', bars(35)); // the page stands
  await until(() => hp() === 35, 'the page stands', 3000);
  const dead = setInterval(() => report(0), 100);
  t.after(() => clearInterval(dead));
  await until(() => hp() === 0, 'the dead body is believed after the six seconds', 9000);
  clearInterval(dead);
  b.sendEvent('PlayerDeath', { n: 1 });
  await b.waitEvent('PlayerResurrect', () => true, 3000);
  await settle();
  assert.equal(count(b, 'PlayerDeathWait'), 0, 'no second wait');
  assert.equal(count(b, 'PlayerResurrect'), 0, 'stood up once more, and only once');
  assert.equal(fallen(b), 0);
  b.sendEvent('PlayerStatsDynamic', bars(35));
  await until(() => hp() === 35, 'up again', 3000);
  report(35); report(0);
  await until(() => hp() === 0, 'fallen', 3000);
  b.sendEvent('PlayerDeath', { n: 2 });
  await b.waitEvent('PlayerDeathWait', () => true, 3000);
  await settle();
  assert.equal(fallen(b), 1, 'a new death');
});

// ---- the module by itself
function rig(delayMs = 60_000) {
  let now = 5_000_000;
  const doc: { deathWait?: DeathRecord; stats?: { dynamic?: { hp?: { c: number } } } } = { stats: { dynamic: { hp: { c: 30 } } } };
  let timer: { at: number; fn: () => void } | undefined;
  const respawns: string[] = [], again: number[] = [], sent: Record<string, unknown>[] = [];
  const p = { id: 1, name: 'P1', charId: 'c1' } as unknown as Player;
  const w = new DeathWait(delayMs, {
    now: () => now, setTimer: (fn, ms) => (timer = { at: now + ms, fn }), clearTimer: () => { timer = undefined; },
    byId: () => p, load: () => doc.deathWait, save: (_c, r) => { if (r) doc.deathWait = { at: r.at, until: r.until }; else delete doc.deathWait; },
    send: (_p, _n, b) => void sent.push(b), respawn: (_p, r) => void respawns.push(r), again: () => void again.push(now),
    bodyDead: () => (doc.stats?.dynamic?.hp?.c ?? 1) <= 0,
  });
  const hp = (c: number) => { w.noteHealth(doc, c); doc.stats = { dynamic: { hp: { c } } }; };
  const advance = (ms: number) => { now += ms; const x = timer; if (x && x.at <= now) { timer = undefined; x.fn(); } };
  return { w, p, doc, hp, advance, respawns, again, sent };
}

test('2600: a fall from life is stored once; a record at 0 already never is one; standing up takes it away', () => {
  const r = rig();
  r.hp(0);
  assert.deepEqual(r.doc.deathWait, { at: 5_000_000, until: 5_060_000, untold: true });
  r.advance(10_000); r.hp(0);
  assert.equal(r.doc.deathWait?.at, 5_000_000, 'the first fall counts');
  r.hp(12);
  assert.equal(r.doc.deathWait, undefined);
  const old = rig();
  old.doc.stats = { dynamic: { hp: { c: 0 } } };
  old.hp(0);
  assert.equal(old.doc.deathWait, undefined, 'an old record, or a page that said it first');
  const told = rig();
  told.doc.deathWait = { at: 1, until: 2 };
  told.hp(40);
  assert.deepEqual(told.doc.deathWait, { at: 1, until: 2 }, 'a wait that was told ends by its own rules');
});

test('2600: the page tells it: a new death with a whole minute, as ever', () => {
  const r = rig();
  r.hp(0);
  r.advance(900);
  assert.equal(r.w.onDeathReport(r.p), 'new');
  assert.equal(r.doc.deathWait, undefined, 'a down (downed.ts) after it does not find an old end');
  r.w.begin(r.p, 'death');
  assert.deepEqual(r.sent.at(-1), { leftMs: 60_000, totalMs: 60_000 });
});

test('2600: told at the join: once, from the fall, the body laid down; somebody who is down keeps the down', () => {
  const r = rig();
  r.hp(0);
  r.advance(20_000);
  r.w.onJoin(r.p);
  assert.equal(r.w.isWaiting(1), false);
  let deaths = 0;
  const die = () => { if (r.w.onDeathReport(r.p) === 'new') { deaths++; r.w.begin(r.p, 'death'); } };
  assert.equal(r.w.tellUntold(r.p, false, die), true);
  assert.equal(r.w.tellUntold(r.p, false, die), false);
  assert.equal(deaths, 1);
  assert.deepEqual(r.sent, [{ leftMs: 40_000, totalMs: 60_000, resume: true }]);
  assert.deepEqual(r.doc.deathWait, { at: 5_000_000, until: 5_060_000 });
  const d = rig();
  d.hp(0);
  assert.equal(d.w.tellUntold(d.p, true, () => assert.fail('told')), false);
  assert.equal(d.doc.deathWait, undefined);
});

test('2600: no delay: still not in the join\'s own frame', () => {
  const r = rig(0);
  r.hp(0);
  r.w.onJoin(r.p);
  r.w.tellUntold(r.p, false, () => { r.w.onDeathReport(r.p); r.w.begin(r.p, 'death'); });
  assert.deepEqual(r.respawns, []);
  r.advance(RESUME_MIN_MS);
  assert.deepEqual(r.respawns, ['resume']);
});

test('2600: after a resumed wait the body laid down may have a new number; a fall seen since is a new death', () => {
  const r = rig();
  r.doc.stats = { dynamic: { hp: { c: 0 } } };
  r.doc.deathWait = { at: 4_900_000, until: 4_960_000 };
  r.w.onJoin(r.p);
  r.p.deathSeq = 3; // the outbox, during the wait
  assert.equal(r.w.onDeathReport(r.p), 'resend');
  r.advance(RESUME_MIN_MS);
  r.p.deathSeq = 4;
  assert.equal(r.w.adoptResumed(r.p), true);
  assert.equal(r.w.onDeathReport(r.p), 'again');
  r.hp(30); r.hp(0);
  r.p.deathSeq = 5;
  assert.equal(r.w.adoptResumed(r.p), false);
  assert.equal(r.w.onDeathReport(r.p), 'new');
});
