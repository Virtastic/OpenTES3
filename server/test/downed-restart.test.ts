// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-294 follow-up: downs survive a GRACEFUL server restart (core/downed.ts save/load, wired in
// server.ts next to the resume tickets). The downtime does not count against the bleed; a crash
// (no file) keeps the arrived-dead fallback: one plain respawn, one penalty, never a second down.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Downed, discardDownedFile, type DownedRules, type EndReason } from '../src/core/downed';
import type { Player } from '../src/core/players';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const RULES: DownedRules = {
  whenAlone: false, reviveBy: 'anyone', holdMs: 5000, range: 150,
  bleedMs: [45_000, 30_000, 15_000], windowMs: 5 * 60_000, hpFraction: 0.25, protectMs: 3000,
};

type P = Player & { pose: NonNullable<Player['pose']> };
function mk(id: number, x = 0, charId = `c${id}`): P {
  return { id, name: `P${id}`, charId, accountKey: `a${id}`, rank: 0, inWorld: true, cellKey: '0,0',
    pose: { x, y: 0, z: 0, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 } } as unknown as P;
}

/** One server process. `clock` is shared between processes so downtime can be simulated. */
function proc(clock: { now: number }, alive: Set<string> = new Set()) {
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const players = new Map<number, P>();
  const sent: { to: number; name: string; body: Record<string, unknown> }[] = [];
  const respawns: { id: number; reason: EndReason }[] = [];
  const d = new Downed(RULES, {
    now: () => clock.now,
    setTimer: (fn, ms) => { const id = ++seq; timers.set(id, { at: clock.now + ms, fn }); return id; },
    clearTimer: (t) => { timers.delete(t as number); },
    byId: (id) => players.get(id),
    humans: () => [...players.values()],
    partyOf: () => [],
    isBusy: () => false,
    send: (p, name, body) => void sent.push({ to: p.id, name, body }),
    chat: () => {},
    respawn: (p, reason) => void respawns.push({ id: p.id, reason }),
    maxHealth: () => 80,
    bodyDead: (p) => !alive.has(p.charId),
  });
  const advance = (ms: number) => {
    const until = clock.now + ms;
    for (;;) {
      let next: [number, { at: number; fn: () => void }] | undefined;
      for (const e of timers) if (e[1].at <= until && (!next || e[1].at < next[1].at)) next = e;
      if (!next) break;
      timers.delete(next[0]);
      clock.now = next[1].at;
      next[1].fn();
    }
    clock.now = until;
  };
  const add = (...ps: P[]) => { for (const p of ps) players.set(p.id, p); };
  /** What server.close() does: every connection drops (the roster lets go first), then save. */
  const shutdown = (path: string) => {
    for (const id of [...players.keys()]) { players.delete(id); d.onDisconnect(id); }
    return d.save(path);
  };
  const lastDowned = (to: number) => sent.filter((e) => e.to === to && e.name === 'PlayerDowned').at(-1)?.body;
  return { d, add, players, advance, sent, respawns, shutdown, lastDowned, timers };
}

const file = () => join(tmpDataDir(), 'downed.json');

test('graceful restart mid-bleed: the down comes back with the bleed it had, downtime not counted', () => {
  const clock = { now: 1_000_000 }, path = file();
  const a = proc(clock);
  a.add(mk(1), mk(2, 50));
  assert.equal(a.d.onDeath(a.players.get(1)!), 'down');
  a.advance(10_000); // 35 s left
  assert.equal(a.shutdown(path), 1);
  assert.equal(a.timers.size, 0, 'the old process leaves no timer behind');
  clock.now += 10 * 60_000; // the server is down for ten minutes
  const b = proc(clock);
  assert.equal(b.d.load(path), 1);
  assert.equal(existsSync(path), false, 'read once and deleted');
  b.advance(20_000); // the owner takes 20 s to come back after the boot
  const back = mk(11, 0, 'c1'); b.add(back, mk(12, 50, 'c2')); b.d.onJoin(back);
  assert.equal(b.d.isDowned(11), true);
  assert.equal(b.lastDowned(11)!.bleedMs, 15_000, '35 s at shutdown, minus the 20 s since the boot');
  assert.equal(b.lastDowned(11)!.resumed, true);
  assert.equal(b.d.onDeath(back), 'resend', 'the death resend is not a new down');
  b.advance(15_000);
  assert.deepEqual(b.respawns, [{ id: 11, reason: 'bleedout' }], 'one bleed-out, one respawn');
});

test('graceful restart mid-hold: the hold is cancelled and the bleed resumes from where the hold froze it', () => {
  const clock = { now: 2_000_000 }, path = file();
  const a = proc(clock);
  const p1 = mk(1), p2 = mk(2, 50);
  a.add(p1, p2);
  a.d.onDeath(p1);
  a.advance(5_000); // 40 s left
  a.d.start(p2, 1);
  a.advance(3_000); // hold running, bleed paused at 40 s
  assert.equal(a.d.reviverOf(1), 2);
  a.shutdown(path);
  const b = proc(clock);
  b.d.load(path);
  const back = mk(21, 0, 'c1'); b.add(back, mk(22, 50, 'c2')); b.d.onJoin(back);
  assert.equal(b.lastDowned(21)!.bleedMs, 40_000);
  assert.equal(b.d.reviverOf(21), undefined, 'no hold survives: the reviver starts again');
  assert.equal(b.respawns.length, 0);
  assert.equal(b.sent.some((e) => e.name === 'PlayerResurrect'), false, 'the cancelled hold never completes');
});

test('graceful restart inside the protection window: nothing is saved, the revived player is simply up', () => {
  const clock = { now: 3_000_000 }, path = file();
  const a = proc(clock);
  const p1 = mk(1), p2 = mk(2, 50);
  a.add(p1, p2);
  a.d.onDeath(p1);
  a.d.start(p2, 1);
  a.advance(5_000);
  assert.equal(a.d.isProtected(1), true);
  assert.equal(a.shutdown(path), 0, 'no down to keep');
  const saved = JSON.parse(readFileSync(path, 'utf8')) as { downs: unknown[]; owed: unknown[] };
  assert.deepEqual([saved.downs, saved.owed], [[], []], 'only the recent-downs history is kept');
  const b = proc(clock, new Set(['c1'])); // the doc holds an alive body
  b.d.load(path);
  const back = mk(31, 0, 'c1'); b.add(back, mk(32, 50, 'c2')); b.d.onJoin(back);
  assert.equal(b.d.isDowned(31), false);
  b.advance(60_000);
  assert.equal(b.respawns.length, 0);
  // The history came along: the next down is the second (30 s), not a fresh first.
  assert.equal(b.d.onDeath(back), 'down');
  assert.equal(b.lastDowned(31)!.bleedMs, 30_000);
});

test('bleed already expired before shutdown: the respawn is owed, collected once on return, never a new down', () => {
  const clock = { now: 4_000_000 }, path = file();
  const a = proc(clock);
  const p1 = mk(1);
  a.add(p1, mk(2, 50));
  a.d.onDeath(p1);
  a.players.delete(1); a.d.onDisconnect(1); // parked
  a.advance(50_000); // bled out while away: owed
  a.shutdown(path);
  const b = proc(clock);
  assert.equal(b.d.load(path), 0, 'no down to restore');
  const back = mk(41, 0, 'c1'); b.add(back, mk(42, 50, 'c2')); b.d.onJoin(back);
  assert.equal(b.d.onDeath(back), 'respawn', 'one straight respawn');
  assert.equal(b.d.isDowned(41), false);
  // A down whose clock reads exactly zero at the bell is owed as well.
  const c = proc(clock);
  c.add(mk(5), mk(6, 50));
  c.d.onDeath(c.players.get(5)!);
  clock.now += 45_000; // no timer ran: the bleed is at 0 as the server stops
  const path2 = file();
  c.shutdown(path2);
  const saved = JSON.parse(readFileSync(path2, 'utf8')) as { downs: unknown[]; owed: string[] };
  assert.deepEqual([saved.downs.length, saved.owed], [0, ['c5']]);
});

test('crash (no file): one plain respawn on the dead body, one penalty, never a second down', () => {
  const clock = { now: 5_000_000 }, path = file();
  const a = proc(clock);
  a.add(mk(1), mk(2, 50));
  a.d.onDeath(a.players.get(1)!);
  // the process dies: nothing is saved
  const b = proc(clock);
  assert.equal(b.d.load(path), 0);
  const back = mk(51, 0, 'c1'); b.add(back, mk(52, 50, 'c2')); b.d.onJoin(back);
  assert.equal(b.d.onDeath(back), 'respawn');
  assert.equal(b.d.isDowned(51), false);
  assert.equal(b.d.onDeath(back), 'again', 'the resend after it is not a new down or a new penalty');
});

test('a file is restored once; a corrupt or foreign file is dropped; the bleed never grows past the longest', () => {
  const clock = { now: 6_000_000 }, path = file();
  writeFileSync(path, JSON.stringify({ v: 1, owed: [], history: [],
    downs: [{ charId: 'c1', name: 'P1', total: 999_999, cellKey: '0,0', x: 0, y: 0, z: 0, downs: 1, left: 999_999 }] }));
  const b = proc(clock);
  assert.equal(b.d.load(path), 1);
  const back = mk(61, 0, 'c1'); b.add(back, mk(62, 50, 'c2')); b.d.onJoin(back);
  assert.equal(b.lastDowned(61)!.bleedMs, 45_000, 'clamped to the longest bleed');
  assert.equal(proc(clock).d.load(path), 0, 'gone after the first boot');
  writeFileSync(path, '{not json');
  assert.equal(proc(clock).d.load(path), 0);
  assert.equal(existsSync(path), false);
});

test('[rules] downed = false: the file is discarded and nothing is written at shutdown', async () => {
  const dir = tmpDataDir();
  const path = join(dir, 'downed.json');
  writeFileSync(path, JSON.stringify({ v: 1, downs: [], owed: ['c1'], history: [] }));
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1' });
  assert.equal(existsSync(path), false, 'a downed = true leftover is not kept for a later boot');
  await server.close();
  assert.equal(existsSync(path), false);
  discardDownedFile(path); // and a missing file is fine
});

test('end to end: a graceful close() with someone down writes downed.json; the next boot takes it in', async () => {
  const dir = tmpDataDir();
  const cfg = { requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1', configOverride: { rules: { downed: true } as never } };
  const server = await startServer(cfg);
  const enter = async (name: string, x: number) => {
    const c = await TestClient.connect(server.port);
    const { playerId } = await c.joinAsNew(name);
    c.playerId = playerId;
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', x, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
    c.sendMove({ x, y: 0, z: 0 });
    return c;
  };
  const a = await enter('Fallen', 0);
  const b = await enter('Stander', 100);
  await new Promise((r) => setTimeout(r, 200));
  a.sendEvent('PlayerDeath', {});
  await a.waitEvent('PlayerDowned', (v) => (v as { id?: number }).id === a.playerId, 3000);
  await server.close();
  a.close(); b.close();
  const path = join(dir, 'downed.json');
  assert.equal(existsSync(path), true);
  const saved = JSON.parse(readFileSync(path, 'utf8')) as { downs: { left: number }[] };
  assert.equal(saved.downs.length, 1);
  assert.ok(saved.downs[0]!.left > 40_000 && saved.downs[0]!.left <= 45_000);
  const again = await startServer({ ...cfg, port: 0 });
  assert.equal(existsSync(path), false, 'taken in at boot');
  await again.close();
});
