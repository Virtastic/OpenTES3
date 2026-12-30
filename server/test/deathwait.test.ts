// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1076: the wait between a death and its respawn (core/deathwait.ts) on an injected clock,
// and its seams: the respawn plugin (downed off and on), the downed machine's ends, the config.
// Before OT3-1076 the respawn plugin sent PlayerResurrect in the death report's own call (alone),
// so every "no respawn before 60 s" assertion below fails on the old code.

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DeathWait, RESUME_MIN_MS, AGAIN_GUARD_MS, type DeathRecord } from '../src/core/deathwait';
import { Downed, type DownedRules } from '../src/core/downed';
import type { Player } from '../src/core/players';
import { respawn } from '../src/plugins/builtin/respawn';
import type { PluginApi } from '../src/plugins/api';
import type { Config } from '../src/config';
import { loadConfig } from '../src/config';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const MIN = 60_000;

function mk(id: number, cellKey = '0,0'): Player {
  return { id, name: `P${id}`, charId: `c${id}`, accountKey: `a${id}`, rank: 0, inWorld: true, cellKey,
    pose: { x: 1, y: 2, z: 3, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 } } as unknown as Player;
}

function rig(delayMs = MIN, opts: { alive?: Set<string> } = {}) {
  let now = 5_000_000;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const players = new Map<number, Player>();
  const store = new Map<string, DeathRecord>(); // the docs' deathWait, as the database holds it
  const sent: { to: number; name: string; body: Record<string, unknown> }[] = [];
  const respawns: { id: number; reason: string; at: number }[] = [];
  const agains: { id: number; at: number }[] = [];
  const w = new DeathWait(delayMs, {
    now: () => now,
    setTimer: (fn, ms) => { const id = ++seq; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimer: (t) => { timers.delete(t as number); },
    byId: (id) => players.get(id),
    load: (c) => store.get(c),
    save: (c, r) => { if (r) store.set(c, { ...r }); else store.delete(c); },
    send: (p, name, body) => void sent.push({ to: p.id, name, body }),
    respawn: (p, reason) => void respawns.push({ id: p.id, reason, at: now }),
    again: (p) => void agains.push({ id: p.id, at: now }),
    bodyDead: (p) => !(opts.alive?.has(p.charId) ?? false),
  });
  const advance = (ms: number) => {
    const until = now + ms;
    for (;;) {
      let next: [number, { at: number; fn: () => void }] | undefined;
      for (const e of timers) if (e[1].at <= until && (!next || e[1].at < next[1].at)) next = e;
      if (!next) break;
      timers.delete(next[0]);
      now = next[1].at;
      next[1].fn();
    }
    now = until;
  };
  const add = (...ps: Player[]) => { for (const p of ps) players.set(p.id, p); };
  const waits = (id: number) => sent.filter((e) => e.to === id && e.name === 'PlayerDeathWait').map((e) => e.body);
  return { w, add, players, store, sent, respawns, agains, advance, waits, now: () => now };
}

test('a death waits the full minute: no respawn at 59.9 s, the respawn at 60 s, once', () => {
  const r = rig();
  const a = mk(1); r.add(a);
  const t0 = r.now();
  assert.equal(r.w.begin(a, 'death'), 'waiting');
  assert.equal(r.respawns.length, 0, 'not in the death report\'s own call (the old instant respawn)');
  assert.deepEqual(r.waits(1), [{ leftMs: MIN, totalMs: MIN }], 'the client is told the time left');
  assert.ok(r.w.isWaiting(1));
  r.advance(59_900);
  assert.equal(r.respawns.length, 0, 'no respawn before the wait ends');
  assert.equal(r.w.leftMs(1), 100);
  r.advance(100);
  assert.deepEqual(r.respawns, [{ id: 1, reason: 'death', at: t0 + MIN }]);
  assert.equal(r.w.isWaiting(1), false);
  r.advance(5 * MIN);
  assert.equal(r.respawns.length, 1, 'one respawn per death');
});

test('the death time is stored at once and cleared by the respawn', () => {
  const r = rig();
  const a = mk(1); r.add(a);
  const t0 = r.now();
  r.w.begin(a, 'death');
  assert.deepEqual(r.store.get('c1'), { at: t0, until: t0 + MIN });
  r.advance(MIN);
  assert.equal(r.store.has('c1'), false);
});

test('a relog at 20 s resumes at 40 s left: never skipped, never extended', () => {
  const r = rig();
  const a = mk(1); r.add(a);
  const t0 = r.now();
  r.w.begin(a, 'death');
  r.advance(20_000);
  // The page reloads: the connection drops, a new session (a new id) joins with the body dead.
  r.w.onDisconnect(1); r.players.delete(1);
  assert.equal(r.store.get('c1')?.until, t0 + MIN, 'the stored end survives the drop');
  r.advance(3_000);
  const back = { ...mk(7), charId: 'c1' } as Player; r.add(back);
  r.w.onJoin(back);
  assert.ok(r.w.isWaiting(7));
  assert.deepEqual(r.waits(7), [{ leftMs: 37_000, totalMs: MIN, resume: true }],
    'the time left, not a fresh minute; marked a resume (the client lays the body down)');
  // Its first death report on the new session is the same death, not a new one.
  assert.equal(r.w.onDeathReport(back), 'resend');
  assert.equal(r.waits(7).at(-1)?.resume, undefined, 'a resend\'s answer is never a resume (a heal is not undone)');
  assert.equal(r.respawns.length, 0);
  r.advance(36_999);
  assert.equal(r.respawns.length, 0, 'no respawn before the original end (anti-skip)');
  r.advance(1);
  assert.deepEqual(r.respawns, [{ id: 7, reason: 'resume', at: t0 + MIN }], 'at the original end (no extension)');
});

test('a wait that ran out while away respawns just after the join', () => {
  const r = rig();
  const a = mk(1); r.add(a);
  r.w.begin(a, 'death');
  r.advance(10_000);
  r.w.onDisconnect(1); r.players.delete(1);
  r.advance(10 * MIN);
  assert.equal(r.respawns.length, 0, 'nobody to respawn while away');
  const back = { ...mk(2), charId: 'c1' } as Player; r.add(back);
  r.w.onJoin(back);
  assert.deepEqual(r.waits(2), [{ leftMs: 0, totalMs: MIN, resume: true }]);
  r.advance(RESUME_MIN_MS - 1);
  assert.equal(r.respawns.length, 0, 'not in the join\'s own frame');
  r.advance(1);
  assert.equal(r.respawns.length, 1);
  assert.equal(r.store.has('c1'), false);
});

test('a body the record holds alive at the join has nothing to wait for', () => {
  const r = rig(MIN, { alive: new Set(['c1']) });
  r.store.set('c1', { at: r.now() - 1000, until: r.now() + 59_000 });
  const a = mk(1); r.add(a);
  r.w.onJoin(a);
  assert.equal(r.w.isWaiting(1), false);
  assert.equal(r.store.has('c1'), false);
  assert.equal(r.w.onDeathReport(a), 'new', 'its next death is a death');
});

test('the 5 s resends while waiting re-tell the time left and are never a new death', () => {
  const r = rig();
  const a = mk(1); r.add(a);
  r.w.begin(a, 'death');
  r.advance(5_000);
  assert.equal(r.w.onDeathReport(a), 'resend');
  assert.deepEqual(r.waits(1).at(-1), { leftMs: 55_000, totalMs: MIN });
  // begin() again (a second path asking for the respawn) changes nothing.
  assert.equal(r.w.begin(a, 'straight'), 'waiting');
  assert.equal(r.store.get('c1')?.until, r.now() - 5_000 + MIN);
});

test('the resend racing the respawn says nothing, the next one gets the respawn again; a numbered new death is new', () => {
  const r = rig();
  const a = mk(1); r.add(a);
  a.deathSeq = 3;
  r.w.begin(a, 'death');
  r.advance(MIN);
  assert.equal(r.respawns.length, 1);
  r.advance(294);
  assert.equal(r.w.onDeathReport(a), 'raced', 'finding 2807: the page sent it before the respawn could arrive (s170: 294 ms)');
  assert.equal(r.agains.length, 0);
  r.advance(5_000);
  assert.equal(r.w.onDeathReport(a), 'again', 'five seconds later: the body still lies there');
  r.advance(200);
  assert.equal(r.w.onDeathReport(a), 'raced', 'and that answer has its time to arrive too');
  assert.equal(r.agains.length, 1);
  a.deathSeq = 4;
  assert.equal(r.w.onDeathReport(a), 'new', 'killed again at the respawn point: a new death and a new wait');
  a.deathSeq = 3;
  r.advance(AGAIN_GUARD_MS);
  assert.equal(r.w.onDeathReport(a), 'new', 'past the guard');
  // An unnumbered report is a death, as it always was (combat.test.ts's two quick deaths).
  const b = mk(2); r.add(b);
  r.w.begin(b, 'death'); r.advance(MIN);
  assert.equal(r.w.onDeathReport(b), 'new');
});

test('two players dying at once wait their own minutes', () => {
  const r = rig();
  const a = mk(1), b = mk(2); r.add(a, b);
  r.w.begin(a, 'death');
  r.advance(15_000);
  r.w.begin(b, 'death');
  r.advance(45_000);
  assert.deepEqual(r.respawns.map((x) => x.id), [1]);
  r.advance(15_000);
  assert.deepEqual(r.respawns.map((x) => x.id), [1, 2]);
});

test('a party heal cancels the wait; staff respawn is immediate; delay 0 is the old instant respawn', () => {
  const r = rig();
  const a = mk(1), b = mk(2); r.add(a, b);
  r.w.begin(a, 'death');
  assert.equal(r.w.cancel(a), true);
  assert.equal(r.store.has('c1'), false);
  r.advance(2 * MIN);
  assert.equal(r.respawns.length, 0, 'stood up by the heal: no respawn');

  r.w.begin(b, 'death');
  r.w.staffNow('c2', b);
  assert.equal(r.w.begin(b, 'giveup'), 'now');
  r.w.staffDone('c2');
  assert.deepEqual(r.respawns.map((x) => x.id), [2]);
  r.advance(2 * MIN);
  assert.equal(r.respawns.length, 1, 'the cleared wait does not fire later');
  r.w.begin(b, 'death');
  assert.equal(r.respawns.length, 1, 'the bypass was one call\'s');

  const z = rig(0);
  const c = mk(3); z.add(c);
  assert.equal(z.w.begin(c, 'death'), 'now');
  assert.equal(z.respawns.length, 1);
  assert.equal(z.store.has('c3'), false);
});

test('a shorter delay since the death never makes a stored wait longer than today\'s', () => {
  const r = rig(10_000);
  r.store.set('c1', { at: r.now(), until: r.now() + MIN });
  const a = mk(1); r.add(a);
  r.w.begin(a, 'death');
  r.advance(10_000);
  assert.equal(r.respawns.length, 1);
});

// The respawn plugin (downed off), on a fake api wired to a real DeathWait.
function pluginApi(r: ReturnType<typeof rig>, opts: { party?: number[]; downed?: PluginApi['downed'] } = {}) {
  const events: { target: 'all' | number; name: string; body: unknown }[] = [];
  const chats: { target: 'all' | number; text: string; channel?: string }[] = [];
  const api = {
    config: { rules: { respawnCellKey: '', respawnX: 0, respawnY: 0, respawnZ: 0, downed: opts.downed !== undefined } } as unknown as Config,
    log: () => {},
    sendEvent: (target: 'all' | number, name: string, body: unknown) => { events.push({ target, name, body }); },
    chat: (target: 'all' | number, m: { text: string; channel?: string }) => { chats.push({ target, text: m.text, channel: m.channel }); },
    posOfPlayer: (id: number) => (r.players.has(id) ? { cellKey: '0,0', x: 1, y: 2, z: 3 } : undefined),
    players: () => [...r.players.values()].map((p) => ({ id: p.id, name: p.name, rank: 0 })),
    partyOnline: (id: number) => (id === 1 ? opts.party ?? [] : []),
    maxHealthOf: () => 80,
    ...(opts.downed ? { downed: opts.downed } : {}),
    deathWait: {
      begin: (id: number, reason: string) => { const p = r.players.get(id); if (p) r.w.begin(p, reason); },
      cancel: (id: number) => { const p = r.players.get(id); return p ? r.w.cancel(p) : false; },
      isWaiting: (id: number) => r.w.isWaiting(id),
      leftMs: (id: number) => r.w.leftMs(id),
      onDisconnect: (id: number) => r.w.onDisconnect(id),
    },
  } as unknown as PluginApi;
  return { api, events, chats };
}

test('respawn plugin, alone: the body lies for the wait, then PlayerResurrect (old code: at once)', () => {
  const r = rig();
  const a = mk(1); r.add(a);
  const { api, events, chats } = pluginApi(r);
  respawn.onPlayerDeath!(api, { id: 1, name: 'P1', rank: 0 });
  assert.equal(events.filter((e) => e.name === 'PlayerResurrect').length, 0, 'no instant respawn');
  assert.ok(chats.some((c) => c.target === 1 && /P1 has fallen/.test(c.text)), 'the fall is still told');
  assert.ok(r.w.isWaiting(1));
});

test('respawn plugin, with a party: a party heal during the wait stands the body up in place', () => {
  const r = rig();
  const a = mk(1), b = mk(2); r.add(a, b);
  const { api, events, chats } = pluginApi(r, { party: [2] });
  respawn.onPlayerDeath!(api, { id: 1, name: 'P1', rank: 0 });
  assert.ok(chats.some((c) => c.target === 2 && c.channel === 'party' && /60/.test(c.text)), 'the party hears the minute');
  r.advance(20_000);
  assert.equal(respawn.onPlayerRevive!(api, { id: 2, name: 'P2', rank: 0 }, 1), true);
  const up = events.filter((e) => e.name === 'PlayerResurrect');
  assert.equal(up.length, 1);
  assert.equal((up[0]!.body as { standUp?: boolean }).standUp, true);
  assert.equal(r.w.isWaiting(1), false);
  r.advance(2 * MIN);
  assert.equal(r.respawns.length, 0, 'no respawn after the heal');
});

test('respawn plugin, downed on: a straight respawn (nobody near) waits too', () => {
  const r = rig();
  const a = mk(1); r.add(a);
  const { api, events } = pluginApi(r, { downed: { onDeath: () => 'respawn', spellRevive: () => false, onDisconnect: () => {}, onCellChange: () => {} } });
  respawn.onPlayerDeath!(api, { id: 1, name: 'P1', rank: 0 });
  assert.equal(events.filter((e) => e.name === 'PlayerResurrect').length, 0);
  assert.ok(r.w.isWaiting(1));
  r.advance(MIN);
  assert.deepEqual(r.respawns.map((x) => x.reason), ['straight']);
});

test('downed on: the wait starts at the bleed-out, after the final death, not at going down', () => {
  const r = rig();
  const a = mk(1), b = mk(2); r.add(a, b);
  const RULES: DownedRules = {
    whenAlone: false, reviveBy: 'anyone', holdMs: 5000, range: 150,
    bleedMs: [45_000], windowMs: 5 * MIN, hpFraction: 0.25, protectMs: 3000,
  };
  let seq = 1000;
  const timers = new Map<number, { at: number; fn: () => void }>();
  // Downed shares the rig's clock through its own timers list driven by the same advance below.
  const d = new Downed(RULES, {
    now: () => r.now(),
    setTimer: (fn, ms) => { const id = ++seq; timers.set(id, { at: r.now() + ms, fn }); return id; },
    clearTimer: (t) => { timers.delete(t as number); },
    byId: (id) => r.players.get(id),
    humans: () => [...r.players.values()],
    partyOf: () => [],
    isBusy: () => false,
    send: () => {},
    chat: () => {},
    respawn: (p, reason) => void r.w.begin(p, reason), // server.ts: the down machine's ends go through the wait
    maxHealth: () => 80,
  });
  const run = (ms: number) => {
    const until = r.now() + ms;
    for (;;) {
      let next: [number, { at: number; fn: () => void }] | undefined;
      for (const e of timers) if (e[1].at <= until && (!next || e[1].at < next[1].at)) next = e;
      if (!next) break;
      timers.delete(next[0]);
      r.advance(next[1].at - r.now());
      next[1].fn();
    }
    r.advance(until - r.now());
  };
  assert.equal(d.onDeath(a), 'down');
  assert.equal(r.w.isWaiting(1), false, 'downed is not the wait');
  run(45_000);
  assert.ok(r.w.isWaiting(1), 'bled out: now the wait');
  assert.equal(r.respawns.length, 0);
  run(59_000);
  assert.equal(r.respawns.length, 0, 'no respawn before 60 s after the bleed-out');
  run(1_000);
  assert.deepEqual(r.respawns.map((x) => x.reason), ['bleedout']);
});

test('config: respawnDelaySeconds defaults to 60, parses, and refuses nonsense', () => {
  const dir = tmpDataDir();
  const write = (rules: string) => { writeFileSync(join(dir, 'config.toml'), `[rules]\n${rules}\n`); return dir; };
  assert.equal(loadConfig(write('')).rules.respawnDelaySeconds, 60);
  assert.equal(loadConfig(write('respawnDelaySeconds = 0')).rules.respawnDelaySeconds, 0);
  assert.equal(loadConfig(write('respawnDelaySeconds = 30')).rules.respawnDelaySeconds, 30);
  assert.throws(() => loadConfig(write('respawnDelaySeconds = -1')));
  assert.throws(() => loadConfig(write('respawnDelaySeconds = 601')));
  assert.throws(() => loadConfig(write('respawnDelaySeconds = "soon"')));
});

// OT3-1063 finding 722 (live 2026-12-22 16:04): THE BODY A RELOG LAYS DOWN IS THE OLD DEATH, HOWEVER LATE.
// The join tells the client `resume` and it lays its body down (deathwait.lua), which sends this page's
// first PlayerDeath. A wait that ran out while the player was away respawns 1.5 s after the join, but
// a client still loading lays the body down after that: the late report met no running wait and no
// number the server knew. With the client's hp 0 in the record it was a NEW death: a second full
// wait over a body the respawn had stood up; with hp 3 in it, an anomaly against an honest player.
async function returnsAfterTheWait(t: { after(fn: () => unknown): void }) {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { rules: { respawnDelaySeconds: 1 } as never, limits: { maxConnsPerIp: 16 }, admin: { dashboardToken: 'wait-dash' } } });
  t.after(() => server.close());
  const bars = (c: number) => ({ hp: { c, b: 35 }, mp: { c: 30, b: 30 }, ft: { c: 100, b: 100 } });
  let a = await TestClient.connect(server.port);
  await a.joinAsNew('Drelas');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 10, 20, 30);
  a.sendEvent('PlayerStatsDynamic', bars(35));
  a.sendEvent('PlayerStatsDynamic', bars(0));
  a.sendEvent('PlayerDeath', { n: 1 });
  await a.waitEvent('PlayerDeathWait');
  a.close(); await a.closed;
  await new Promise((r) => setTimeout(r, 1200)); // the wait runs out while away
  a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinExisting('Drelas');
  await a.waitEvent('PlayerDeathWait', (v) => (v as { resume?: boolean }).resume === true, 3000);
  a.sendCellChange('0,0', 10, 20, 30);
  await a.waitEvent('PlayerResurrect', () => true, 4000);
  a.inbox.events.length = 0;
  const anomalies = async () => ((await (await fetch(`http://127.0.0.1:${server.port}/admin/api/overview`, { headers: { authorization: 'Bearer wait-dash' } })).json()) as { players: { account: string; anomalies: Record<string, number> }[] })
    .players.find((p) => p.account === 'drelas')?.anomalies.death_unconfirmed ?? 0;
  const count = (name: string) => a.inbox.events.filter((e) => e.name === name).length;
  const settle = () => new Promise((r) => setTimeout(r, 400));
  return { a, bars, anomalies, count, settle };
}

test('finding 722: the resumed body lying down after the respawn is no second death', async (t) => {
  const { a, bars, count, settle } = await returnsAfterTheWait(t);
  a.sendEvent('PlayerStatsDynamic', bars(0)); // the lay-down, late: the client's own death edge
  a.sendEvent('PlayerDeath', { n: 1 });
  await settle();
  assert.equal(count('PlayerDeathWait'), 0, 'a second wait started for the death already waited out');
  assert.equal(count('PlayerResurrect'), 1, 'told to stand up again, in case its own respawn came first');
  a.sendEvent('PlayerStatsDynamic', bars(35)); // up
  a.sendEvent('PlayerStatsDynamic', bars(0));
  a.sendEvent('PlayerDeath', { n: 2 }); // killed at the respawn point: a new death, a new wait
  await a.waitEvent('PlayerDeathWait', () => true, 3000);
});

test('finding 722: ...nor an anomaly when the record already holds the join\'s sliver of health', async (t) => {
  const { a, bars, anomalies, count, settle } = await returnsAfterTheWait(t);
  a.sendEvent('PlayerStatsDynamic', bars(3)); // the join's sliver, declared after the respawn (live: hp 3)
  a.sendEvent('PlayerDeath', { n: 1 });
  a.sendEvent('PlayerDeath', { n: 1 });
  await settle();
  assert.equal(await anomalies(), 0, 'an honest return counted as an unconfirmed death');
  assert.equal(count('PlayerDeathWait'), 0);
  assert.equal(count('PlayerResurrect'), 0, 'its own respawn is on the way');
  await new Promise((r) => setTimeout(r, 3800)); // the client's 5 s resend: the body still lies there
  a.sendEvent('PlayerDeath', { n: 1 });
  await a.waitEvent('PlayerResurrect', (v) => (v as { standUp?: boolean }).standUp === true, 2000);
  a.sendEvent('PlayerDeath', { n: 2 }); // a new death the record does not agree with is still judged
  await settle();
  assert.equal(await anomalies(), 1);
});
