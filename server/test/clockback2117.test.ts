// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2117: A WAIT THAT ENDS AT AN HOUR OF THE CLOCK, and the clock is set back: it was as much longer as the
// clock had been set back, and where nothing looked again it never ended.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { DeathWait, type DeathRecord } from '../src/core/deathwait';
import { SimPeerSupervisor } from '../src/core/simpeer';
import type { Player } from '../src/core/players';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { attachWss, SUBPROTOCOL } from '../src/net/ws';
import { CELL, K, R, evs, questWorld, settle } from './questmpworld';

const realDate = Date.now, realPerf = performance.now;
const MIN = 60_000;

/** Timers run on their own clock; the clock on the wall can be set. */
function waits() {
  let mono = 0, wall = 5_000_000, seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>(), store = new Map<string, DeathRecord>();
  const up: number[] = [], told: number[] = [];
  const p = { id: 1, name: 'P', charId: 'c1' } as unknown as Player;
  const w = new DeathWait(MIN, {
    now: () => wall, setTimer: (fn, ms) => { timers.set(++seq, { at: mono + ms, fn }); return seq; }, clearTimer: (t) => { timers.delete(t as number); },
    byId: () => p, load: (c) => store.get(c), save: (c, r) => { if (r) store.set(c, { ...r }); else store.delete(c); },
    send: (_p, _n, body) => { told.push(Number(body['leftMs'])); }, respawn: () => { up.push(mono); }, again: () => undefined, bodyDead: () => true,
  });
  const run = (ms: number): void => {
    for (let i = 0; i < ms; i += 100) {
      mono += 100; wall += 100;
      for (const [k, t] of [...timers]) if (t.at <= mono) { timers.delete(k); t.fn(); }
    }
  };
  return { w, p, up, told, run, set: (ms: number) => { wall += ms; } };
}

test('a respawn: the minute stays a minute', () => {
  for (const back of [5_000, 3_600_000]) {
    const r = waits();
    r.w.begin(r.p, 'death');
    r.run(20_000);
    r.set(-back);
    r.run(40_000);
    assert.deepEqual(r.up, [MIN], `set back ${back / 1000} s`);
  }
});

test('a respawn after a new login: never more than the whole wait, and the page is told so', () => {
  const r = waits();
  r.w.begin(r.p, 'death');
  r.run(20_000);
  r.set(-3_600_000);
  r.w.onDisconnect(1);
  r.w.onJoin(r.p);
  assert.equal(r.told.at(-1), MIN);
  r.run(MIN);
  assert.equal(r.up.length, 1);
});

test('the simulator that broke is started again when its pause is over', (t) => {
  t.after(() => { Date.now = realDate; performance.now = realPerf; });
  const children: EventEmitter[] = [];
  const sup = new SimPeerSupervisor({
    settings: { enabled: true, binary: '/fake/openmw', configDir: '/fake/cfg', userDataDir: '/fake/user', startCell: 'Seyda Neen', maxPeers: 2, idleReapMs: 60_000, startTimeoutMs: 120_000, restartBackoffMs: 15_000 },
    wsUrl: () => 'ws://127.0.0.1:9/ws', password: 'pw',
    spawner: () => { const c = Object.assign(new EventEmitter(), { pid: 1, stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => true }); children.push(c); return c as unknown as ChildProcess; },
  });
  sup.ensure('world');
  children[0]!.emit('exit', 1, null);
  sup.ensure('world');
  assert.equal(children.length, 1, 'not at once');
  const passed = 16_000; // sixteen seconds go by, and in them the clock is set back an hour
  performance.now = () => realPerf.call(performance) + passed;
  Date.now = () => realDate() + passed - 3_600_000;
  sup.ensure('world');
  assert.equal(children.length, 2);
});

test('a quest person somebody else killed stands up again for the others', async (t) => {
  const NPC = 70, NAME = 'bolvyn venim';
  const w = await questWorld(t, { [NPC]: NAME }, { tables: { 'actor-homes.json': { [CELL]: { [`c:${NPC}:0`]: 1 } } } });
  t.after(() => { Date.now = realDate; });
  const a = await w.join('Ada'), b = await w.join('Bo');
  for (const p of [a, b]) {
    p.c.sendEvent('ScriptEffect', { ref: R(NPC), cellKey: CELL, kind: 'move', args: { x: 1, y: 1, z: -325, rotZ: 0 }, script: 'vivecarenascript' });
    await settle(300);
    await w.reread();
  }
  const phase = w.server.world.playerPhaseKey?.(a.charId, CELL);
  w.peer.sendEvent('ActorHitBy', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: phase, by: a.id });
  await settle(100);
  w.peer.sendEvent('ActorDeath', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: phase, deathNo: 1, killedRecordId: NAME });
  await settle(500);
  assert.equal(w.fact(a, NPC)?.t, 'dead', `${K(NPC)} is Ada's kill`);
  Date.now = () => realDate() - 30_000;
  await settle(2_600);
  assert.equal(evs(b.c, 'ActorRevive').length, 1);
});

test('a clock set ahead drops no line, a clock set back keeps no dead one', async (t) => {
  const http = createServer(), wss = attachWss(http, 65536, () => undefined, 1_000, 2_500);
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  t.after(() => { Date.now = realDate; wss.close(); http.close(); });
  const dial = async (autoPong: boolean): Promise<WebSocket> => {
    const ws = new WebSocket(`ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`, SUBPROTOCOL, { autoPong });
    t.after(() => ws.terminate());
    await new Promise((r) => ws.once('open', r));
    return ws;
  };
  const lives = await dial(true);
  Date.now = () => realDate() + 60_000;
  await settle(1_500);
  assert.equal(lives.readyState, WebSocket.OPEN, 'set ahead');
  const dead = await dial(false);
  Date.now = () => realDate() - 3_600_000;
  await settle(5_000);
  assert.equal(dead.readyState, WebSocket.CLOSED, 'set back');
  assert.equal(lives.readyState, WebSocket.OPEN);
});
