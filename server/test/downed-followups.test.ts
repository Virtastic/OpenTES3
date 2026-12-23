// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-294 follow-ups: names in the downed events, the hold ring for late joiners and the bleed
// ring's fixed size, the server-side facing check at ReviveStart, the reviver's reward on
// PlayerRevived, and no arrest of a downed or just-revived player (core/downed.ts, connection.ts).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Downed, FACING_NEAR, type DownedRules } from '../src/core/downed';
import type { Player } from '../src/core/players';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { loadConfig } from '../src/config';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { onLog, type LogEntry } from '../src/log';

const RULES: DownedRules = {
  whenAlone: false, reviveBy: 'anyone', holdMs: 5000, range: 150,
  bleedMs: [45_000, 30_000, 15_000], windowMs: 5 * 60_000, hpFraction: 0.25, protectMs: 3000, facingDeg: 75,
};
/** Engine yaw in radians -> the wire's u16 (netmanager.cpp appendPose). */
const q = (rad: number) => Math.round((((rad % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * 65536) & 0xffff;

type P = Player & { pose: NonNullable<Player['pose']> };
function mk(id: number, x = 0, y = 0, yawRad = 0, name = `Hero ${id}`): P {
  return { id, name, charId: `c${id}`, accountKey: `a${id}`, rank: 0, inWorld: true, cellKey: '0,0',
    pose: { x, y, z: 0, yaw: q(yawRad), pitch: 128, flags: 0, animVel: 0, counter: 0 } } as unknown as P;
}

function rig(over: Partial<DownedRules> = {}, credit: number | undefined = 20) {
  let now = 5_000_000, seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const players = new Map<number, P>();
  const sent: { to: number; name: string; body: Record<string, unknown> }[] = [];
  const d = new Downed({ ...RULES, ...over }, {
    now: () => now,
    setTimer: (fn, ms) => { const id = ++seq; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimer: (t) => { timers.delete(t as number); },
    byId: (id) => players.get(id),
    humans: () => [...players.values()],
    partyOf: () => [],
    isBusy: () => false,
    send: (p, name, body) => void sent.push({ to: p.id, name, body }),
    chat: () => {},
    respawn: () => {},
    maxHealth: () => 80,
    helperCredit: () => credit,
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
  const add = (...ps: P[]) => { for (const p of ps) players.set(p.id, p); };
  const named = (name: string, to?: number) => sent.filter((e) => e.name === name && (to === undefined || e.to === to));
  return { d, add, players, advance, sent, named };
}

test('names: PlayerDowned name, ReviveState byName, PlayerRevived name + byName, DownedHelp name', () => {
  const r = rig();
  r.add(mk(1, 0, 0, 0, 'Ann the Bold'), mk(2, 0, -100, 0, 'Bob'));
  r.d.onDeath(r.players.get(1)!);
  assert.equal(r.named('PlayerDowned', 2)[0]!.body.name, 'Ann the Bold', 'the public name, as nameplates show it');
  r.d.handleEvent(r.players.get(1)!, 'DownedHelp', new Map());
  assert.equal(r.named('DownedHelp', 2)[0]!.body.name, 'Ann the Bold');
  r.d.start(r.players.get(2)!, 1);
  assert.equal(r.named('ReviveState', 1)[0]!.body.byName, 'Bob', 'the downed player learns who, even out of view');
  r.advance(5000);
  const rv = r.named('PlayerRevived', 1)[0]!.body;
  assert.equal(rv.name, 'Ann the Bold');
  assert.equal(rv.byName, 'Bob');
});

test('hold ring: holdLeftMs = holdMs on a fresh start; a late joiner mid-hold gets the remainder', () => {
  const r = rig();
  r.add(mk(1), mk(2, 0, -100));
  r.d.onDeath(r.players.get(1)!);
  r.d.start(r.players.get(2)!, 1);
  const fresh = r.named('ReviveState', 2)[0]!.body;
  assert.equal(fresh.holdMs, 5000, 'the old field stays (compatibility within this build)');
  assert.equal(fresh.holdLeftMs, 5000);
  r.advance(3200);
  const late = mk(9, 500, 500);
  r.add(late);
  r.sent.length = 0;
  r.d.syncTo(late);
  const st = r.named('ReviveState', 9)[0]!.body;
  assert.equal(st.holdMs, 5000);
  assert.equal(st.holdLeftMs, 1800, 'remaining on the server clock at send time');
  assert.equal(st.byName, 'Hero 2');
  r.advance(1800);
  assert.equal(r.d.isDowned(1), false, 'completes exactly when the late joiner\'s ring does');
});

test('bleed ring: bleedTotalMs is the full bleed for this down count, bleedMs what is left', () => {
  const r = rig();
  r.add(mk(1), mk(2, 0, -100));
  r.d.onDeath(r.players.get(1)!);
  assert.equal(r.named('PlayerDowned', 2)[0]!.body.bleedTotalMs, 45_000);
  r.advance(12_000);
  r.sent.length = 0;
  r.d.syncTo(r.players.get(2)!);
  const b = r.named('PlayerDowned', 2)[0]!.body;
  assert.deepEqual([b.bleedMs, b.bleedTotalMs], [33_000, 45_000]);
  r.d.giveUp(r.players.get(1)!);
  r.advance(11_000);
  r.d.onDeath(r.players.get(1)!);
  assert.equal(r.named('PlayerDowned', 2).at(-1)!.body.bleedTotalMs, 30_000, 'the second down: the second length');
});

test('facing: the yaw ReviveStart carries passes a reviver whose pose is older than the turn (s221)', () => {
  // South of the body, the last pose still facing south (back turned): the press faces north.
  const r = rig();
  r.add(mk(1), mk(2, 0, -100, Math.PI));
  r.d.onDeath(r.players.get(1)!);
  r.d.handleEvent(r.players.get(2)!, 'ReviveStart', new Map<string, unknown>([['id', 1], ['yaw', 0]]));
  assert.equal(r.d.reviverOf(1), 2, 'the press faces the body: accepted');
  // Neither facing it: still refused. A junk yaw is ignored, never a pass.
  for (const yaw of [Math.PI, Number.NaN, 1e9, 'north']) {
    const q = rig();
    q.add(mk(1), mk(2, 0, -100, Math.PI));
    q.d.onDeath(q.players.get(1)!);
    q.d.handleEvent(q.players.get(2)!, 'ReviveStart', new Map<string, unknown>([['id', 1], ['yaw', yaw]]));
    assert.deepEqual(q.named('ReviveResult', 2)[0]?.body, { ok: false, id: 1, reason: 'not_facing' }, `yaw ${String(yaw)}: refused`);
  }
  // No yaw at all (an older client): the pose decides, as before.
  const o = rig();
  o.add(mk(1), mk(2, 0, -100, 0));
  o.d.onDeath(o.players.get(1)!);
  o.d.handleEvent(o.players.get(2)!, 'ReviveStart', new Map<string, unknown>([['id', 1]]));
  assert.equal(o.d.reviverOf(1), 2);
});

test('facing: yaw 0 = +Y, clockwise (forward = sin, cos); both axes; generous cone; looking away mid-hold is no cancel', () => {
  // Body at the origin; the reviver 100 units away on each axis, facing it or not.
  const cases: [string, number, number, number, boolean][] = [
    ['south of it, facing north (+Y, yaw 0)', 0, -100, 0, true],
    ['north of it, facing south (yaw pi)', 0, 100, Math.PI, true],
    ['west of it, facing east (+X, yaw +pi/2)', -100, 0, Math.PI / 2, true],
    ['east of it, facing west (yaw -pi/2)', 100, 0, -Math.PI / 2, true],
    ['west of it, facing WEST (back turned)', -100, 0, -Math.PI / 2, false],
    ['south of it, facing south', 0, -100, Math.PI, false],
    ['south of it, 70 degrees off (inside 75)', 0, -100, (70 * Math.PI) / 180, true],
    ['south of it, 80 degrees off (outside 75)', 0, -100, (80 * Math.PI) / 180, false],
    ['east of it, facing north (90 off: the x axis matters)', 100, 0, 0, false],
  ];
  for (const [what, x, y, yaw, ok] of cases) {
    const r = rig();
    r.add(mk(1), mk(2, x, y, yaw));
    r.d.onDeath(r.players.get(1)!);
    r.d.start(r.players.get(2)!, 1);
    const refused = r.named('ReviveResult', 2)[0]?.body;
    if (ok) assert.equal(r.d.reviverOf(1), 2, `${what}: accepted`);
    else assert.deepEqual(refused, { ok: false, id: 1, reason: 'not_facing' }, `${what}: refused`);
  }
  // Standing on the body counts as facing it; 0 = no check at all.
  const near = rig();
  near.add(mk(1), mk(2, 0, -(FACING_NEAR - 5), Math.PI));
  near.d.onDeath(near.players.get(1)!);
  near.d.start(near.players.get(2)!, 1);
  assert.equal(near.d.reviverOf(1), 2, 'crouched over the body, any yaw');
  const off = rig({ facingDeg: 0 });
  off.add(mk(1), mk(2, 0, -100, Math.PI));
  off.d.onDeath(off.players.get(1)!);
  off.d.start(off.players.get(2)!, 1);
  assert.equal(off.d.reviverOf(1), 2, 'facingDeg = 0: off');
  // Looking away during the hold: no cancel (the ticket), it completes.
  const r = rig();
  r.add(mk(1), mk(2, 0, -100, 0));
  r.d.onDeath(r.players.get(1)!);
  r.d.start(r.players.get(2)!, 1);
  r.players.get(2)!.pose.yaw = q(Math.PI);
  r.d.onPose(r.players.get(2)!);
  r.advance(5000);
  assert.equal(r.d.isDowned(1), false);
  assert.equal(r.named('ReviveState').filter((e) => e.body.reason !== undefined).length, 0, 'never cancelled');
});

test('reward: the reviver\'s PlayerRevived carries the helper gold; nobody else\'s; none when no credit or a spell', () => {
  const r = rig();
  r.add(mk(1), mk(2, 0, -100), mk(3, 50, 50));
  r.d.onDeath(r.players.get(1)!);
  r.d.start(r.players.get(2)!, 1);
  r.advance(5000);
  assert.equal(r.named('PlayerRevived', 2)[0]!.body.reward, 20);
  assert.equal(r.named('PlayerRevived', 1)[0]!.body.reward, undefined);
  assert.equal(r.named('PlayerRevived', 3)[0]!.body.reward, undefined);
  const none = rig({}, 0);
  none.add(mk(1), mk(2, 0, -100));
  none.d.onDeath(none.players.get(1)!);
  none.d.start(none.players.get(2)!, 1);
  none.advance(5000);
  assert.equal(none.named('PlayerRevived', 2)[0]!.body.reward, undefined, 'credit refused (cap, repeat): no reward field');
  const sp = rig();
  sp.add(mk(1), mk(2, 0, -100));
  sp.d.onDeath(sp.players.get(1)!);
  sp.d.spellRevive(2, 1);
  assert.equal(sp.named('PlayerRevived', 2)[0]!.body.reward, undefined, 'a spell revive earns nothing (as before)');
});

test('config: reviveFacingDeg defaults to 75, 0 turns it off, out of range refuses to boot', () => {
  const dir = tmpDataDir();
  const write = (rules: string) => { writeFileSync(join(dir, 'config.toml'), `[rules]\n${rules}\n`); return dir; };
  assert.equal(loadConfig(write('')).rules.reviveFacingDeg, 75);
  assert.equal(loadConfig(write('reviveFacingDeg = 0')).rules.reviveFacingDeg, 0);
  assert.throws(() => loadConfig(write('reviveFacingDeg = 200')));
});

// A guard reaching a downed or just-revived avatar on the peer: no arrest dialogue for them.
test('PlayerArrest for a downed player is dropped; for anyone else it still reaches them', async (t) => {
  const PEER_PASS = 'peer-secret-294';
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, rules: { downed: true } as never },
  });
  t.after(() => server.close());
  const join = async (name: string, x: number) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    c.playerId = playerId;
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', x, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
    c.sendMove({ x, y: 0, z: 0 });
    return c;
  };
  const a = await join('Downie', 0);
  const b = await join('Upright', 100);
  await new Promise((r) => setTimeout(r, 200));
  a.sendEvent('PlayerDeath', {});
  await a.waitEvent('PlayerDowned', (v) => (v as { id?: number }).id === a.playerId, 3000);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  await peer.waitEvent('PlayerDowned', (v) => (v as { id?: number }).id === a.playerId, 8000);
  const GUARD = { __refnum: { index: 77, contentFile: 0 } };
  a.inbox.events.length = 0;
  for (const p of [a, b]) server.roster.get(p.playerId!)!.bounty = 40; // finding 1864: an arrest is for somebody who owes
  peer.sendEvent('PlayerArrest', { id: a.playerId!, guard: GUARD });
  peer.sendEvent('PlayerArrest', { id: b.playerId!, guard: GUARD });
  await b.waitEvent('PlayerArrest', () => true, 3000); // control: the same peer, the same guard
  peer.sendEvent('ChatSend', { text: 'fence' });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(a.inbox.events.filter((e) => e.name === 'PlayerArrest').length, 0, 'a downed player was arrested');
});

// OT3-294 resume, end to end: the real resume path (parked ticket, new session id, handleReady).
test('a downed player whose connection drops and resumes is still down, with less bleed, and the viewer sees the new id', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { rules: { downed: true } as never },
  });
  t.after(() => server.close());
  const join = async (name: string, x: number) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId, welcome } = await c.joinAsNew(name);
    c.playerId = playerId;
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', x, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
    c.sendMove({ x, y: 0, z: 0 });
    return { c, welcome };
  };
  const { c: a, welcome } = await join('Dropper', 0);
  const { c: b } = await join('Watcher', 100);
  await new Promise((r) => setTimeout(r, 200));
  // The death edge: hp 0 to the doc, then the death (identity.lua's order).
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 0, b: 50 }, mp: { c: 10, b: 10 }, ft: { c: 10, b: 10 } });
  await new Promise((r) => setTimeout(r, 100));
  a.sendEvent('PlayerDeath', {});
  const first = (await a.waitEvent('PlayerDowned', (v) => (v as { id?: number }).id === a.playerId, 3000) as unknown as { value: { bleedMs: number } }).value;
  await new Promise((r) => setTimeout(r, 1200));
  a.close();
  await a.closed;
  await b.waitEvent('PlayerDownedEnd', (v) => (v as { id?: number; reason?: string }).id === a.playerId, 3000);
  const back = await TestClient.connect(server.port);
  t.after(() => back.close());
  back.hello();
  await back.waitJson('SessionHelloOk');
  back.sendJson({ t: 'SessionResume', token: welcome['sessionToken'] });
  const wr = await back.waitJson('SessionWelcome');
  back.sendJson({ t: 'SessionReady' });
  const newId = wr['playerId'] as number;
  assert.notEqual(newId, a.playerId);
  const again = (await back.waitEvent('PlayerDowned', (v) => (v as { id?: number }).id === newId, 3000) as unknown as { value: { bleedMs: number; resumed?: boolean } }).value;
  assert.equal(again.resumed, true);
  assert.ok(again.bleedMs <= first.bleedMs - 1000, `the clock ran while away (${first.bleedMs} -> ${again.bleedMs})`);
  await b.waitEvent('PlayerDowned', (v) => (v as { id?: number }).id === newId, 3000);
});

// OT3-707 end to end: the PlayerDeath body's number reaches core/downed.ts. A gives up (respawned),
// is killed again 1 s later (a new number, inside the 10 s resend guard): a second down, not a
// plain respawn; the resend of that number while downed is nothing new.
test('a numbered death inside the resend guard downs again over the wire (OT3-707)', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { rules: { downed: true, respawnDelaySeconds: 0 } as never }, // OT3-1076: the give-up respawns at once here
  });
  t.after(() => server.close());
  const join = async (name: string, x: number) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    c.playerId = playerId;
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', x, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
    c.sendMove({ x, y: 0, z: 0 });
    return c;
  };
  const a = await join('Twice', 0);
  await join('Witness', 100);
  await new Promise((r) => setTimeout(r, 200));
  const die = async (n: number) => {
    a.sendEvent('PlayerStatsDynamic', { hp: { c: 0, b: 50 }, mp: { c: 10, b: 10 }, ft: { c: 10, b: 10 } });
    await new Promise((r) => setTimeout(r, 100));
    a.sendEvent('PlayerDeath', { n });
  };
  const logged: LogEntry[] = [];
  t.after(onLog((e) => { if (e.event === 'downed.down' || e.event === 'downed.new_death_in_guard') logged.push(e); }));
  const downs = () => logged.filter((e) => e.event === 'downed.down' && e['id'] === a.playerId).length;
  await die(1);
  await a.waitEvent('PlayerDowned', (v) => (v as { id?: number }).id === a.playerId, 3000);
  a.sendEvent('DownedGiveUp', {});
  await a.waitEvent('PlayerResurrect', () => true, 3000);
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 50, b: 50 }, mp: { c: 10, b: 10 }, ft: { c: 10, b: 10 } });
  await new Promise((r) => setTimeout(r, 300));
  a.sendEvent('PlayerDeath', { n: 1 }); // a late resend of death 1: re-sent, no down
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(downs(), 1, 'the resend of death 1 downed A again');
  await die(2);
  await a.waitEvent('PlayerDowned', (v) => (v as { id?: number }).id === a.playerId && (v as { downs?: number }).downs === 2, 3000);
  assert.equal(downs(), 2);
  assert.equal(logged.filter((e) => e.event === 'downed.new_death_in_guard').length, 1, 'inside the guard');
});
