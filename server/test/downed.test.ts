// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-294: downed, not dead -- the server state machine (core/downed.ts) on an injected clock,
// and its seams: the respawn plugin, the death penalty, combat, trade and helper rewards.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Downed, WIPE_NOTICE_MS, type DownedRules, type EndReason } from '../src/core/downed';
import type { Player } from '../src/core/players';
import { respawn, respawnDowned as respawnDownedFor } from '../src/plugins/builtin/respawn';
import { deathPenalty } from '../src/plugins/builtin/death-penalty';
import type { PluginApi, PluginPlayer } from '../src/plugins/api';
import type { Config } from '../src/config';
import { HelperRewards, REVIVE_GOLD } from '../src/core/helperrewards';
import { loadConfig, REVIVE_PROTECT_MAX_SEC } from '../src/config';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDataDir } from './helpers';
import { onLog, type LogEntry } from '../src/log';
import { Combat } from '../src/core/combat';
import { Trades } from '../src/core/trade';
import type { Roster } from '../src/core/players';

const RULES: DownedRules = {
  whenAlone: false, reviveBy: 'anyone', holdMs: 5000, range: 150,
  bleedMs: [45_000, 30_000, 15_000], windowMs: 5 * 60_000, hpFraction: 0.25, protectMs: 3000,
};

type P = Player & { pose: NonNullable<Player['pose']> };
function mk(id: number, cellKey = '0,0', x = 0, y = 0, z = 0): P {
  return { id, name: `P${id}`, charId: `c${id}`, accountKey: `a${id}`, rank: 0, inWorld: true, cellKey,
    pose: { x, y, z, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 } } as unknown as P;
}

function rig(over: Partial<DownedRules> = {}, opts: { party?: number[][]; busy?: Set<number>; alive?: Set<string>; phase?: Map<number, string> } = {}) {
  let now = 1_000_000;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const players = new Map<number, P>();
  const sent: { to: number; name: string; body: Record<string, unknown> }[] = [];
  const chats: { to: number; channel: string; text: string }[] = [];
  const respawns: { id: number; reason: EndReason; at: number }[] = [];
  const credits: { rescuer: number; rescued: number }[] = [];
  const downs: number[] = [];
  const busy = opts.busy ?? new Set<number>();
  const party = opts.party ?? [];
  const partyOf = (id: number) => (party.find((g) => g.includes(id)) ?? []).filter((m) => m !== id && players.has(m));
  const d = new Downed({ ...RULES, ...over }, {
    now: () => now,
    setTimer: (fn, ms) => { const id = ++seq; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimer: (t) => { timers.delete(t as number); },
    byId: (id) => players.get(id),
    humans: () => [...players.values()],
    partyOf,
    isBusy: (id) => busy.has(id),
    send: (p, name, body) => void sent.push({ to: p.id, name, body }),
    chat: (p, channel, text) => void chats.push({ to: p.id, channel, text: text.text }),
    respawn: (p, reason) => void respawns.push({ id: p.id, reason, at: now }),
    maxHealth: () => 80,
    helperCredit: (r, v) => void credits.push({ rescuer: r.id, rescued: v.id }),
    onDown: (p) => void downs.push(p.id),
    // Every body joins dead unless its charId is in opts.alive (the doc's hp).
    bodyDead: (p) => !(opts.alive?.has(p.charId) ?? false),
    ...(opts.phase ? { sameView: (a: P, b: P) => opts.phase!.get(a.id) === opts.phase!.get(b.id) } : {}),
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
  const named = (name: string) => sent.filter((e) => e.name === name);
  return { d, add, players, advance, sent, chats, respawns, credits, downs, busy, named, now: () => now };
}

// ---------------------------------------------------------------- eligibility

test('eligibility: alone respawns at once; a stranger in the cell, or in an adjacent one, keeps you down', () => {
  const a = rig();
  a.add(mk(1));
  assert.equal(a.d.onDeath(a.players.get(1)!), 'respawn');
  assert.equal(a.d.isDowned(1), false);

  const b = rig();
  b.add(mk(1, '0,0'), mk(2, '0,0'));
  assert.equal(b.d.onDeath(b.players.get(1)!), 'down');
  const c = rig();
  c.add(mk(1, '0,0'), mk(2, '1,1'));
  assert.equal(c.d.onDeath(c.players.get(1)!), 'down', 'an adjacent exterior can see you');
  const e = rig();
  e.add(mk(1, '0,0'), mk(2, '5,5'), mk(3, 'balmora, temple'));
  assert.equal(e.d.onDeath(e.players.get(1)!), 'respawn', 'strangers far away or indoors cannot reach you');
});

test('eligibility: a party member anywhere in the world counts; downedWhenAlone always downs', () => {
  const a = rig({}, { party: [[1, 2]] });
  a.add(mk(1, '0,0'), mk(2, 'vivec, arena pit'));
  assert.equal(a.d.onDeath(a.players.get(1)!), 'down');
  const b = rig({ whenAlone: true });
  b.add(mk(1));
  assert.equal(b.d.onDeath(b.players.get(1)!), 'down');
  b.advance(45_000);
  assert.deepEqual(b.respawns.map((r) => r.reason), ['bleedout'], 'alone they can only bleed out (no wipe)');
});

test('reviveBy = "party": a stranger neither keeps you down nor may revive', () => {
  const a = rig({ reviveBy: 'party' });
  a.add(mk(1), mk(2));
  assert.equal(a.d.onDeath(a.players.get(1)!), 'respawn');
  const b = rig({ reviveBy: 'party' }, { party: [[1, 3]] });
  b.add(mk(1), mk(2), mk(3, '9,9'));
  assert.equal(b.d.onDeath(b.players.get(1)!), 'down');
  b.d.start(b.players.get(2)!, 1);
  assert.deepEqual(b.named('ReviveResult').at(-1)!.body, { ok: false, id: 1, reason: 'not_allowed' });
  assert.equal(b.d.spellRevive(2, 1), false, 'a stranger\'s heal does not revive either');
  assert.equal(b.d.spellRevive(3, 1), true);
});

// ---------------------------------------------------------------- bleed-out

test('bleed-out lengths by down count, the straight-to-respawn rule, and the window', () => {
  const r = rig();
  r.add(mk(1), mk(2));
  const p = r.players.get(1)!;
  const lens: number[] = [];
  for (let i = 0; i < 3; i++) {
    assert.equal(r.d.onDeath(p), 'down');
    lens.push(r.named('PlayerDowned').at(-1)!.body.bleedMs as number);
    assert.equal(r.named('PlayerDowned').at(-1)!.body.downs, i + 1);
    r.d.giveUp(p);
    r.advance(11_000); // past the resend guard
  }
  assert.deepEqual(lens, [45_000, 30_000, 15_000]);
  assert.equal(r.d.onDeath(p), 'respawn', 'the 4th down inside the window goes straight to respawn');
  r.advance(5 * 60_000 - 33_000 + 1); // the first down leaves the window
  assert.equal(r.d.onDeath(p), 'down');
  assert.equal(r.named('PlayerDowned').at(-1)!.body.bleedMs, 15_000, 'two downs still in the window: the 3rd length');
});

test('bleed-out respawns at exactly the bleed time, with PlayerDownedEnd to the viewers', () => {
  const r = rig();
  r.add(mk(1), mk(2));
  r.d.onDeath(r.players.get(1)!);
  r.advance(44_999);
  assert.equal(r.respawns.length, 0);
  r.advance(1);
  assert.deepEqual(r.respawns.map((x) => [x.id, x.reason]), [[1, 'bleedout']]);
  assert.deepEqual(r.named('PlayerDownedEnd').map((e) => [e.to, e.body.reason]).sort(), [[1, 'bleedout'], [2, 'bleedout']]);
  assert.equal(r.d.onDeath(r.players.get(1)!), 'again', 'the client\'s resend after the respawn re-sends it, no new down');
});

// OT3-707 (s205, overnight sweep 177300fd): B killed A 5 s after A's bleed-out respawn, inside
// RESEND_GUARD_MS, and the new death was taken for the resend of the old one: a plain respawn,
// no down. The client numbers its deaths; a resend repeats the number, a new death does not.
test('a numbered new death inside the resend guard is a new down; its resend, and an unnumbered one, are not', () => {
  const r = rig();
  r.add(mk(1), mk(2));
  const a = r.players.get(1)!;
  a.deathSeq = 1;
  assert.equal(r.d.onDeath(a), 'down');
  r.advance(45_000); // bled out: respawned
  assert.deepEqual(r.respawns.map((x) => x.reason), ['bleedout']);
  r.advance(2_000);
  assert.equal(r.d.onDeath(a), 'again', 'the resend of death 1 (same n) re-sends the respawn');
  r.advance(3_000); // 5 s after the respawn, still inside the guard
  a.deathSeq = 2;
  assert.equal(r.d.onDeath(a), 'down', 'death 2 inside the guard is a new down');
  assert.equal(r.downs.length, 2);
  r.d.giveUp(a);
  r.advance(1_000);
  assert.equal(r.d.onDeath(a), 'again', 'the resend of death 2 after its give-up');
  a.deathSeq = undefined;
  assert.equal(r.d.onDeath(a), 'again', 'an older client (no number) keeps the guard');
});

test('a numbered death after a respawn the session took no death for keeps the guard (OT3-707)', () => {
  const r = rig();
  r.add(mk(1), mk(2));
  const a = r.players.get(1)!;
  assert.equal(r.d.onDeath(a), 'down'); // no number: an older client, or the harness hook
  r.d.giveUp(a);
  a.deathSeq = 7; // nothing to compare it with
  assert.equal(r.d.onDeath(a), 'again');
});

test('the 5 s PlayerDeath resend while downed is ignored', () => {
  const r = rig();
  r.add(mk(1), mk(2));
  r.d.onDeath(r.players.get(1)!);
  r.advance(5000);
  assert.equal(r.d.onDeath(r.players.get(1)!), 'resend');
  assert.equal(r.named('PlayerDowned').length, 2, 'one PlayerDowned each, once');
});

// ---------------------------------------------------------------- hold revive

test('hold revive completes on the server clock at exactly holdSec, not before', () => {
  const r = rig();
  r.add(mk(1, '0,0', 0, 0, 0), mk(2, '0,0', 100, 0, 0));
  r.d.onDeath(r.players.get(1)!);
  r.advance(10_000);
  r.d.start(r.players.get(2)!, 1);
  const st = r.named('ReviveState').at(-1)!.body;
  assert.deepEqual(st, { id: 1, byId: 2, byName: 'P2', holdMs: 5000, holdLeftMs: 5000, bleedMs: 35_000 });
  r.advance(4999);
  assert.equal(r.d.isDowned(1), true);
  r.advance(1);
  assert.equal(r.d.isDowned(1), false);
  const res = r.sent.find((e) => e.to === 1 && e.name === 'PlayerResurrect')!.body;
  assert.deepEqual(res, { cellKey: '0,0', x: 0, y: 0, z: 0, standUp: true, hp: 20, fatigueFraction: 0.25, protectMs: 3000 });
  assert.deepEqual(r.named('PlayerRevived').map((e) => e.to).sort(), [1, 2]);
  assert.deepEqual(r.named('PlayerRevived')[0]!.body, { id: 1, name: 'P1', byId: 2, byName: 'P2', method: 'hold', protectMs: 3000 });
  assert.deepEqual(r.credits, [{ rescuer: 2, rescued: 1 }]);
  assert.equal(r.respawns.length, 0, 'a revive is never a respawn');
  // Protection window: announced, then over.
  assert.equal(r.d.untouchable(1), true);
  r.advance(3000);
  assert.equal(r.d.untouchable(1), false);
});

test('bleed-out pauses during a hold and resumes with the right remainder', () => {
  const r = rig();
  r.add(mk(1), mk(2, '0,0', 50));
  r.d.onDeath(r.players.get(1)!);
  r.advance(40_000); // 5 s left
  r.d.start(r.players.get(2)!, 1);
  r.advance(4000); // past the original bleed-out: paused
  assert.equal(r.d.isDowned(1), true);
  assert.equal(r.d.bleedLeft(1), 5000);
  r.d.handleEvent(r.players.get(2)!, 'ReviveCancel', new Map());
  assert.deepEqual(r.named('ReviveState').at(-1)!.body, { id: 1, bleedMs: 5000, reason: 'released' });
  r.advance(4999);
  assert.equal(r.respawns.length, 0);
  r.advance(1);
  assert.equal(r.respawns[0]!.reason, 'bleedout');
});

test('OT3-278: the reviver\'s own cancel cause is logged (never trusted); an unknown one is dropped', () => {
  const r = rig();
  r.add(mk(1), mk(2, '0,0', 50));
  r.d.onDeath(r.players.get(1)!);
  const seen: LogEntry[] = [];
  const off = onLog((e) => { if (e.event === 'downed.revive_cancel') seen.push(e); });
  try {
    r.d.start(r.players.get(2)!, 1);
    r.d.handleEvent(r.players.get(2)!, 'ReviveCancel', new Map([['cause', 'menu']]));
    assert.equal(seen.at(-1)!['reason'], 'released');
    assert.equal(seen.at(-1)!['clientCause'], 'menu');
    assert.deepEqual(r.named('ReviveState').at(-1)!.body, { id: 1, bleedMs: r.d.bleedLeft(1), reason: 'released' }, 'the downed player still hears "let go"');
    r.d.start(r.players.get(2)!, 1);
    r.d.handleEvent(r.players.get(2)!, 'ReviveCancel', new Map([['cause', '<script>'.repeat(50)]]));
    assert.equal(seen.at(-1)!['clientCause'], undefined, 'not a known cause: not logged');
    r.advance(1000); // OT3-322 M3: the second cancel starts a 1 s re-hold cooldown
    r.d.start(r.players.get(2)!, 1);
    r.d.handleEvent(r.players.get(2)!, 'ReviveCancel', new Map()); // an older client
    assert.equal(seen.length, 3);
    assert.equal(seen.at(-1)!['clientCause'], undefined);
  } finally { off(); }
});

test('progress does not carry over: a restarted hold needs the full holdSec', () => {
  const r = rig();
  r.add(mk(1), mk(2, '0,0', 50));
  r.d.onDeath(r.players.get(1)!);
  r.d.start(r.players.get(2)!, 1);
  r.advance(4000);
  r.d.handleEvent(r.players.get(2)!, 'ReviveCancel', new Map());
  r.d.start(r.players.get(2)!, 1);
  r.advance(4999);
  assert.equal(r.d.isDowned(1), true);
  r.advance(1);
  assert.equal(r.d.isDowned(1), false);
});

test('every cancel cause stops the hold and resumes the bleed', () => {
  const causes: [string, (r: ReturnType<typeof rig>) => void][] = [
    ['released', (r) => r.d.handleEvent(r.players.get(2)!, 'ReviveCancel', new Map())],
    ['too_far', (r) => { r.players.get(2)!.pose.x = 400; r.d.onPose(r.players.get(2)!); }],
    ['reviver_down', (r) => { r.d.onDeath(r.players.get(2)!); }],
    ['reviver_moved_cell', (r) => { r.players.get(2)!.cellKey = 'balmora, temple'; r.d.onCellChange(r.players.get(2)!); }],
    ['reviver_left', (r) => { r.players.delete(2); r.d.onDisconnect(2); }],
    ['busy', (r) => { r.busy.add(2); r.d.onBusy(r.players.get(2)!, true); }],
  ];
  for (const [why, act] of causes) {
    const r = rig();
    r.add(mk(1), mk(2, '0,0', 50), mk(3, '0,0', 500)); // 3 keeps 1 reachable through every cause
    r.d.onDeath(r.players.get(1)!);
    r.d.start(r.players.get(2)!, 1);
    r.advance(1000);
    act(r);
    const st = r.named('ReviveState').filter((e) => e.body.reason !== undefined).at(-1);
    assert.equal(st?.body.reason, why, why);
    assert.equal(r.d.reviverOf(1), undefined, why);
    r.advance(10_000);
    assert.equal(r.d.isDowned(1), true, `${why}: no completion`);
    assert.equal(r.d.bleedLeft(1), 45_000 - 10_000, `${why}: paused while held, runs again after`);
  }
});

test('refusals: range (server poses), self, not downed, one reviver at a time, busy, a downed reviver', () => {
  const r = rig();
  r.add(mk(1), mk(2, '0,0', 151), mk(3, '0,0', 0, 100), mk(4, '0,0', 0, 50), mk(5));
  const why = () => r.named('ReviveResult').at(-1)!.body.reason;
  r.d.onDeath(r.players.get(1)!);
  r.d.start(r.players.get(2)!, 1); assert.equal(why(), 'too_far');
  r.d.start(r.players.get(3)!, 3); assert.equal(why(), 'self');
  r.d.start(r.players.get(3)!, 4); assert.equal(why(), 'not_downed');
  r.d.start(r.players.get(3)!, 1);
  assert.equal(r.d.reviverOf(1), 3);
  r.d.start(r.players.get(4)!, 1); assert.equal(why(), 'already');
  r.busy.add(5);
  r.d.handleEvent(r.players.get(3)!, 'ReviveCancel', new Map());
  r.d.start(r.players.get(5)!, 1); assert.equal(why(), 'busy');
  r.d.onDeath(r.players.get(4)!);
  r.d.start(r.players.get(4)!, 1); assert.equal(why(), 'not_allowed', 'a downed player cannot revive');
  assert.ok(r.named('ReviveResult').every((e) => e.body.ok === false));
});

test('the downed player giving up respawns now', () => {
  const r = rig();
  r.add(mk(1), mk(2, '0,0', 50));
  r.d.onDeath(r.players.get(1)!);
  r.d.start(r.players.get(2)!, 1);
  r.d.handleEvent(r.players.get(1)!, 'DownedGiveUp', new Map());
  assert.deepEqual(r.respawns.map((x) => x.reason), ['giveup']);
  assert.equal(r.named('PlayerDownedEnd').at(-1)!.body.reason, 'giveup');
  r.advance(60_000);
  assert.equal(r.respawns.length, 1, 'no second respawn from a stale timer');
});

test('party wipe: every possible reviver downed -> a notice, then everyone respawns 5 s later', () => {
  const r = rig({}, { party: [[1, 2]] });
  r.add(mk(1), mk(2, '0,0', 50));
  assert.equal(r.d.onDeath(r.players.get(1)!), 'down');
  assert.equal(r.d.onDeath(r.players.get(2)!), 'down', 'the last one standing goes down too');
  assert.ok(r.chats.filter((c) => /Nobody can reach you/.test(c.text)).length === 2);
  r.advance(WIPE_NOTICE_MS - 1);
  assert.equal(r.respawns.length, 0);
  r.advance(1);
  assert.deepEqual(r.respawns.map((x) => [x.id, x.reason]).sort(), [[1, 'wipe'], [2, 'wipe']]);
});

test('party wipe is called off when a rescuer turns up', () => {
  const r = rig({}, { party: [[1, 2]] });
  r.add(mk(1), mk(2, '0,0', 50));
  r.d.onDeath(r.players.get(1)!);
  r.d.onDeath(r.players.get(2)!);
  const helper = mk(3, '5,5');
  r.add(helper);
  helper.cellKey = '0,0';
  r.d.onCellChange(helper);
  r.advance(WIPE_NOTICE_MS + 1000);
  assert.equal(r.respawns.length, 0);
});

test('disconnects: the down is parked (body gone for the viewers), nothing respawns while away', () => {
  const r = rig();
  r.add(mk(1), mk(2, '0,0', 50));
  r.d.onDeath(r.players.get(1)!);
  r.players.delete(1);
  r.d.onDisconnect(1);
  assert.equal(r.d.isDowned(1), false);
  assert.equal(r.named('PlayerDownedEnd').at(-1)!.body.reason, 'disconnect');
  assert.equal(r.respawns.length, 0, 'nobody to send a respawn to while they are gone');
  r.d.start(r.players.get(2)!, 1);
  assert.equal(r.named('ReviveResult').at(-1)!.body.reason, 'not_downed', 'no hold on a body that left with its session');
});

test('late joiner: entering the cell yields the downed states there (and the active hold)', () => {
  const r = rig();
  r.add(mk(1), mk(2, '0,0', 50));
  r.d.onDeath(r.players.get(1)!);
  r.advance(3000);
  r.d.start(r.players.get(2)!, 1);
  const late = mk(9, '0,1');
  r.add(late);
  r.sent.length = 0;
  r.d.syncTo(late);
  assert.deepEqual(r.sent.map((e) => [e.to, e.name]), [[9, 'PlayerDowned'], [9, 'ReviveState']]);
  assert.deepEqual(r.sent[0]!.body, { id: 1, name: 'P1', bleedMs: 42_000, bleedTotalMs: 45_000, downs: 1, cellKey: '0,0', x: 0, y: 0, z: 0 });
  assert.deepEqual(r.sent[1]!.body, { id: 1, byId: 2, byName: 'P2', holdMs: 5000, holdLeftMs: 5000, bleedMs: 42_000 }, 'joined the instant the hold began');
  const far = mk(10, 'balmora, temple');
  r.add(far);
  r.sent.length = 0;
  r.d.syncTo(far);
  assert.equal(r.sent.length, 0);
});

test('notices go to the party and the cell, never everyone', () => {
  const r = rig({}, { party: [[1, 4]] });
  r.add(mk(1), mk(2, '0,0', 50), mk(3, '9,9'), mk(4, 'vivec, arena pit'));
  r.d.onDeath(r.players.get(1)!);
  r.d.handleEvent(r.players.get(1)!, 'DownedHelp', new Map());
  const to = new Set([...r.chats, ...r.sent].map((c) => ('to' in c ? c.to : 0)));
  assert.equal(to.has(3), false, 'the stranger far away hears nothing');
  assert.ok(to.has(2) && to.has(4));
  assert.equal(r.chats.find((c) => c.to === 4)!.channel, 'party');
  assert.deepEqual(r.named('DownedHelp').map((e) => e.to).sort(), [2, 4]);
});

test('DownedHelp has its own small bucket', () => {
  const r = rig();
  r.add(mk(1), mk(2));
  r.d.onDeath(r.players.get(1)!);
  for (let i = 0; i < 5; i++) r.d.handleEvent(r.players.get(1)!, 'DownedHelp', new Map());
  assert.equal(r.named('DownedHelp').length, 2);
  r.advance(5000);
  r.d.handleEvent(r.players.get(1)!, 'DownedHelp', new Map());
  assert.equal(r.named('DownedHelp').length, 3);
  r.d.handleEvent(r.players.get(2)!, 'DownedHelp', new Map());
  assert.equal(r.named('DownedHelp').length, 3, 'only a downed player can call for help');
});

test('spell revive is instant, counted as method spell, and ends an active hold', () => {
  const r = rig();
  r.add(mk(1), mk(2, '0,0', 50), mk(3, '0,0', 300));
  r.d.onDeath(r.players.get(1)!);
  r.d.start(r.players.get(2)!, 1);
  assert.equal(r.d.spellRevive(3, 1), true);
  assert.deepEqual(r.named('PlayerRevived')[0]!.body, { id: 1, name: 'P1', byId: 3, byName: 'P3', method: 'spell', protectMs: 3000 });
  assert.equal(r.credits.length, 0, 'helper credit is for the hold');
  r.advance(10_000);
  assert.equal(r.named('PlayerRevived').length, 3, 'one per viewer (1, 2, 3): the cancelled hold never completes later');
  assert.equal(r.d.onDeath(r.players.get(1)!), 'down', 'after the protection window a new death downs again');
});

// ---------------------------------------------------------------- seams

function pluginApi(downedOn: boolean, d?: Downed) {
  const events: { target: 'all' | number; name: string; body: unknown }[] = [];
  const respawned: { id: number; reason: string }[] = [];
  const logs: string[] = [];
  const api = {
    config: { rules: { respawnCellKey: '', respawnX: 0, respawnY: 0, respawnZ: 0, deathPenalty: 'none', downed: downedOn } } as unknown as Config,
    log: (_l: string, e: string) => void logs.push(e),
    sendEvent: (target: 'all' | number, name: string, body: unknown) => void events.push({ target, name, body }),
    chat: () => {},
    players: () => [],
    posOfPlayer: () => ({ cellKey: 'x', x: 1, y: 2, z: 3 }),
    partyOnline: () => [],
  } as unknown as PluginApi;
  if (d) {
    api.downed = {
      onDeath: (id) => d.onDeath(mkFor(id)),
      spellRevive: (h, v) => d.spellRevive(h, v),
      onDisconnect: (id) => d.onDisconnect(id),
      onCellChange: () => {},
    };
  }
  api.respawned = (p, reason) => void respawned.push({ id: p.id, reason });
  return { api, events, respawned, logs };
}
const registry = new Map<number, P>();
const mkFor = (id: number) => registry.get(id)!;

test('death penalty: on bleed-out, give-up and the return after a disconnect; never on going down or a revive', () => {
  const r = rig();
  const v = mk(1), h = mk(2, '0,0', 50);
  registry.set(1, v); registry.set(2, h);
  r.add(v, h);
  const { api } = pluginApi(true, r.d);
  let penalties = 0;
  (api.config.rules as { deathPenalty: string }).deathPenalty = 'custom'; // any mode that acts logs
  api.log = (_l, e) => { if (e === 'death_penalty.unknown_mode') penalties++; };
  api.respawned = (p, reason) => deathPenalty.onPlayerRespawn!(api, p, reason);
  // In the server the manager's respawn dep is respawnDowned(api, ...): the same chain.
  const P1: PluginPlayer = { id: 1, name: 'P1', rank: 0 };
  const die = () => { respawn.onPlayerDeath!(api, P1); deathPenalty.onPlayerDeath!(api, P1); };
  const flush = () => { for (const x of r.respawns.splice(0)) respawnDownedFor(api, P1, x.reason); };
  die();
  assert.equal(r.d.isDowned(1), true);
  assert.equal(penalties, 0, 'going down is not dying');
  r.d.start(h, 1); r.advance(5000); flush();
  assert.equal(penalties, 0, 'a revive is not dying');
  r.advance(4000); die(); r.advance(30_000); flush();
  assert.equal(penalties, 1, 'bleed-out');
  r.advance(11_000); die(); r.d.giveUp(v); flush();
  assert.equal(penalties, 2, 'give up');
  // A fresh window; down, disconnect, come back dead.
  r.advance(5 * 60_000); die();
  assert.equal(r.d.isDowned(1), true);
  r.players.delete(1); r.d.onDisconnect(1); flush();
  assert.equal(penalties, 2, 'not at the disconnect itself (nobody to respawn)');
  r.add(v); die();
  assert.equal(r.d.isDowned(1), true, 'the same down goes on (came back alive, died again)');
  flush();
  assert.equal(penalties, 2, 'taking the down up is not dying');
  r.advance(45_000); flush();
  assert.equal(penalties, 3, 'its bleed-out, once');
});

test('respawn plugin in downed mode: a straight respawn fires the respawn hook once; a resend re-sends without it', () => {
  const r = rig();
  const v = mk(1);
  registry.set(1, v);
  r.add(v);
  const { api, events, respawned } = pluginApi(true, r.d);
  respawn.onPlayerDeath!(api, { id: 1, name: 'P1', rank: 0 });
  assert.equal(events.filter((e) => e.name === 'PlayerResurrect').length, 1);
  assert.deepEqual(respawned, [{ id: 1, reason: 'straight' }]);
  respawn.onPlayerDeath!(api, { id: 1, name: 'P1', rank: 0 }); // the 5 s resend
  assert.equal(events.filter((e) => e.name === 'PlayerResurrect').length, 2);
  assert.equal(respawned.length, 1, 'no second penalty');
});

test('[rules] downed = false: the OT3-174 path, byte for byte (the state machine is never asked)', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let asked = 0;
  const { api, events, respawned } = pluginApi(false);
  api.downed = { onDeath: () => { asked++; return 'down'; }, spellRevive: () => { asked++; return true; }, onDisconnect: () => { asked++; }, onCellChange: () => { asked++; } };
  Object.assign(api, { partyOnline: (id: number) => (id === 1 ? [2] : []), maxHealthOf: () => 80 });
  respawn.onPlayerDeath!(api, { id: 1, name: 'P1', rank: 0 });
  assert.equal(events.length, 0, 'downed for 30 s, as OT3-174');
  assert.equal(respawn.onPlayerRevive!(api, { id: 2, name: 'F', rank: 0 }, 1), true);
  assert.deepEqual(events[0], { target: 1, name: 'PlayerResurrect', body: { cellKey: 'x', x: 1, y: 2, z: 3, standUp: true, hp: 20 } });
  respawn.onPlayerCellChange!(api, { id: 2, name: 'F', rank: 0 }, 'a', 'b');
  respawn.onPlayerDisconnect!(api, { id: 1, name: 'P1', rank: 0 });
  assert.equal(asked, 0);
  assert.equal(respawned.length, 0);
});

test('config: downed is off by default; tunables parse and bad values refuse to boot', () => {
  const dir = tmpDataDir();
  const write = (rules: string) => { writeFileSync(join(dir, 'config.toml'), `[rules]\n${rules}\n`); return dir; };
  const c = loadConfig(write(''));
  assert.equal(c.rules.downed, false);
  assert.deepEqual([c.rules.reviveBy, c.rules.reviveHoldSec, c.rules.reviveRange, c.rules.bleedOutSec, c.rules.downsWindowMin, c.rules.reviveHpFraction, c.rules.reviveProtectSec, c.rules.downedWhenAlone],
    ['anyone', 5, 150, [45, 30, 15], 5, 0.25, 3, false]);
  const on = loadConfig(write('downed = true\nreviveBy = "party"\nbleedOutSec = [20]'));
  assert.equal(on.rules.downed, true);
  assert.equal(on.rules.reviveBy, 'party');
  assert.deepEqual(on.rules.bleedOutSec, [20]);
  assert.throws(() => loadConfig(write('reviveBy = "nobody"')));
  assert.throws(() => loadConfig(write('bleedOutSec = []')));
  assert.throws(() => loadConfig(write('reviveHoldSec = 0')));
  assert.throws(() => loadConfig(write('reviveHpFraction = 1.5')));
});

// OT3-906: the server's revive window is the one the sim peer keeps. The peer caps a revive's
// protectMs only against a malformed message, at the most [rules].reviveProtectSec may be; at a
// 10 s cap it said "protection over" 10 s into s204's 20 s window.
test('OT3-906: reviveProtectSec is bounded by REVIVE_PROTECT_MAX_SEC, and the sim peer caps at that same value', (t) => {
  const dir = tmpDataDir();
  const write = (rules: string) => { writeFileSync(join(dir, 'config.toml'), `[rules]\n${rules}\n`); return dir; };
  assert.equal(loadConfig(write('reviveProtectSec = 20')).rules.reviveProtectSec, 20);
  assert.equal(loadConfig(write(`reviveProtectSec = ${REVIVE_PROTECT_MAX_SEC}`)).rules.reviveProtectSec, REVIVE_PROTECT_MAX_SEC);
  assert.throws(() => loadConfig(write(`reviveProtectSec = ${REVIVE_PROTECT_MAX_SEC + 0.5}`)));
  const mp = join(import.meta.dirname, '../../openmw/files/data/scripts/mp');
  if (!existsSync(join(mp, 'avatars.lua')) || !existsSync(join(mp, 'avatar.lua'))) { t.skip('peer Lua not in this tree'); return; }
  const avs = /\nlocal PROTECT_MAX_S = (\d+)/.exec(readFileSync(join(mp, 'avatars.lua'), 'utf8'));
  const av = /dn\.PROTECT_MAX_S, dn\.SAFETY_DEFAULT_S = (\d+),/.exec(readFileSync(join(mp, 'avatar.lua'), 'utf8'));
  assert.equal(Number(avs?.[1]), REVIVE_PROTECT_MAX_SEC, 'avatars.lua PROTECT_MAX_S');
  assert.equal(Number(av?.[1]), REVIVE_PROTECT_MAX_SEC, 'avatar.lua dn.PROTECT_MAX_S');
});

test('helper credit for a hold revive: once per rescued player per 10 minutes, in the ledger', () => {
  let now = 1_000_000;
  const gave: number[] = [];
  const ledger: unknown[] = [];
  const hr = new HelperRewards({ now: () => now, levelOf: () => 10, mentorOk: () => true, give: (_p, g) => void gave.push(g), ledger: (e) => void ledger.push(e) });
  const a = mk(1), b = mk(2), c = mk(3);
  assert.equal(hr.reviveReward(a, b), REVIVE_GOLD);
  assert.equal(hr.reviveReward(a, b), 0);
  assert.equal(hr.reviveReward(c, b), REVIVE_GOLD, 'another rescued player is credited');
  now += 10 * 60_000;
  assert.equal(hr.reviveReward(a, b), REVIVE_GOLD);
  assert.equal(ledger.length, 3);
});

// ---------------------------------------------------------------- combat and trade

function combatRig(downedIds: Set<number>, protectedIds = new Set<number>()) {
  const sent = new Map<number, { name: string; body: unknown }[]>();
  const fp = (id: number) => ({ id, name: `P${id}`, accountKey: `p${id}`, inWorld: true, cellKey: '0,0',
    peer: { sendEvent: (name: string, body: unknown) => { (sent.get(id) ?? sent.set(id, []).get(id)!).push({ name, body }); } } } as unknown as Player);
  const ps = new Map([[1, fp(1)], [2, fp(2)]]);
  let pvpAsked = 0;
  const combat = new Combat({
    roster: { get: (id: number) => ps.get(id) } as unknown as Roster, maxHitDamage: 1000, worldPeer: () => undefined,
    holderOf: () => undefined, epochOf: () => 1,
    allowPlayerHit: () => { pvpAsked++; return true; },
    knowsSource: () => 'item' as const,
    isDowned: (id) => downedIds.has(id),
    untouchable: (id) => downedIds.has(id) || protectedIds.has(id),
  });
  const hit = (from: number, to: number) => combat.handleEvent(ps.get(from)!, 'CombatHit', new Map<string, unknown>([
    ['target', new Map<string, unknown>([['playerId', to]])], ['damage', new Map<string, unknown>([['health', 10]])],
    ['strength', 1], ['sourceType', 'weapon'], ['successful', true]]) as never);
  const got = (id: number) => (sent.get(id) ?? []).filter((e) => e.name === 'CombatHit').length;
  return { hit, got, pvp: () => pvpAsked };
}

test('combat: a PvP hit on a downed or protected player is refused; a downed player sends no hits', () => {
  const a = combatRig(new Set());
  a.hit(1, 2);
  assert.equal(a.got(2), 1, 'control: the hit lands');
  const b = combatRig(new Set([2]));
  b.hit(1, 2);
  assert.equal(b.got(2), 0, 'no finishing blow');
  assert.equal(b.pvp(), 0, 'refused before the pvp gate (a duel cannot finish them either)');
  const c = combatRig(new Set([1]));
  c.hit(1, 2);
  assert.equal(c.got(2), 0, 'a downed attacker');
  const d = combatRig(new Set(), new Set([2]));
  d.hit(1, 2);
  assert.equal(d.got(2), 0, 'the protection window');
});

test('trade: a downed player cannot be traded with nor start one', () => {
  const downedIds = new Set([2]);
  const sent: { to: number; event: string; body: Record<string, unknown> }[] = [];
  const p1 = { id: 1, name: 'A', charId: 'a', cellKey: '0,0', inWorld: true } as unknown as Player;
  const p2 = { id: 2, name: 'B', charId: 'b', cellKey: '0,0', inWorld: true } as unknown as Player;
  const tr = new Trades({
    findByName: (n) => (n === 'A' ? p1 : n === 'B' ? p2 : undefined),
    inventoryOf: () => [], setInventory: () => {}, ledger: () => {}, now: () => 0,
    send: (p, event, body) => void sent.push({ to: p.id, event, body }),
    downed: (id) => downedIds.has(id),
  });
  tr.handleEvent(p1, 'TradeRequest', new Map([['name', 'B']]) as never);
  assert.ok(!sent.some((e) => e.event === 'TradeAsk'));
  tr.handleEvent(p2, 'TradeRequest', new Map([['name', 'A']]) as never);
  assert.ok(!sent.some((e) => e.event === 'TradeAsk'));
  downedIds.clear();
  tr.handleEvent(p1, 'TradeRequest', new Map([['name', 'B']]) as never);
  assert.ok(sent.some((e) => e.event === 'TradeAsk'), 'control');
});

// ---------------------------------------------------------------- OT3-294 polish: one death per down

test('the 5 s PlayerDeath resend while down (or racing the stand-up) is a repeat, not a new death', () => {
  const r = rig();
  r.add(mk(1), mk(2));
  assert.equal(r.d.isRepeatDeath(1), false, 'alive: a death is a death');
  assert.equal(r.d.onDeath(r.players.get(1)!), 'down');
  const downedEvents = r.named('PlayerDowned').length;
  for (let i = 0; i < 5; i++) {
    r.advance(5000);
    assert.equal(r.d.isRepeatDeath(1), true);
    assert.equal(r.d.onDeath(r.players.get(1)!), 'resend');
  }
  assert.equal(r.named('PlayerDowned').length, downedEvents, 'no second PlayerDowned');
  assert.equal(r.respawns.length, 0);
  r.d.start(r.players.get(2)!, 1);
  r.advance(5000);
  assert.equal(r.d.isDowned(1), false);
  assert.equal(r.d.isRepeatDeath(1), true, 'the protection window still swallows a late resend');
  r.advance(3000);
  assert.equal(r.d.isRepeatDeath(1), false, 'after the window a death is real again');
  assert.equal(r.d.onDeath(r.players.get(1)!), 'down');
});

test('server.ts drops a repeat death before any death consequence', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(join(import.meta.dirname, '../src/server.ts'), 'utf8');
  const at = src.indexOf('onPlayerDeath: (player) => {');
  const gate = src.indexOf('downed?.isRepeatDeath(player.id)', at);
  const logAt = src.indexOf("'player.death'", at);
  const hook = src.indexOf('hooks.playerDeath(', at);
  assert.ok(at > 0 && gate > at && gate < logAt && gate < hook, 'gate before the log and the plugins');
});

// ---------------------------------------------------------------- OT3-294 polish: several players at once

test('the reviver disconnects mid-hold: the hold ends, someone else can still revive, the bleed kept its pause', () => {
  const r = rig();
  r.add(mk(1), mk(2, '0,0', 50), mk(3, '0,0', 60));
  r.d.onDeath(r.players.get(1)!);
  r.advance(10_000);
  r.d.start(r.players.get(2)!, 1);
  r.advance(3000);
  r.players.delete(2);
  r.d.onDisconnect(2);
  assert.equal(r.d.reviverOf(1), undefined);
  assert.equal(r.named('ReviveState').at(-1)!.body.reason, 'reviver_left');
  assert.equal(r.d.bleedLeft(1), 35_000, 'the 3 s held did not bleed');
  r.d.start(r.players.get(3)!, 1);
  assert.equal(r.d.reviverOf(1), 3, 'a second reviver may start at once');
  r.advance(5000);
  assert.equal(r.d.isDowned(1), false);
  assert.equal(r.named('PlayerRevived').at(-1)!.body.byId, 3);
  assert.equal(r.respawns.length, 0);
});

test('the reviver disconnects mid-hold and nobody else comes: a normal bleed-out at the paused remainder', () => {
  const r = rig({ whenAlone: true });
  r.add(mk(1), mk(2, '0,0', 50));
  r.d.onDeath(r.players.get(1)!);
  r.advance(10_000);
  r.d.start(r.players.get(2)!, 1);
  r.advance(3000);
  r.players.delete(2);
  r.d.onDisconnect(2);
  r.advance(34_999);
  assert.equal(r.d.isDowned(1), true);
  r.advance(1);
  assert.deepEqual(r.respawns.map((e) => e.reason), ['bleedout']);
});

test('both down at once, a third player revives one: the wipe is called off and the other can be revived too', () => {
  const r = rig({}, { party: [[1, 2]] });
  r.add(mk(1), mk(2, '0,0', 30));
  r.d.onDeath(r.players.get(1)!);
  r.d.onDeath(r.players.get(2)!);
  assert.ok(r.d.isDowned(1) && r.d.isDowned(2));
  r.add(mk(3, '0,0', 40));
  r.d.onCellChange(r.players.get(3)!); // walks in: the wipe check sees a rescuer
  r.advance(WIPE_NOTICE_MS + 1);
  assert.equal(r.respawns.length, 0, 'no wipe with a rescuer in the cell');
  r.d.start(r.players.get(3)!, 1);
  r.advance(5000);
  r.d.start(r.players.get(3)!, 2);
  r.advance(5000);
  assert.ok(!r.d.isDowned(1) && !r.d.isDowned(2));
  assert.equal(r.respawns.length, 0);
});

test('the reviver goes down mid-hold: the hold ends as reviver_down and both are downed', () => {
  const r = rig();
  r.add(mk(1), mk(2, '0,0', 50), mk(3, '9,9'));
  r.d.onDeath(r.players.get(1)!);
  r.d.start(r.players.get(2)!, 1);
  assert.equal(r.d.onDeath(r.players.get(2)!), 'down');
  assert.equal(r.named('ReviveState').at(-1)!.body.reason, 'reviver_down');
  assert.equal(r.d.reviverOf(1), undefined);
  assert.ok(r.d.isDowned(1) && r.d.isDowned(2));
});

test('the downed player disconnects mid-hold: the reviver is told and the hold is gone', () => {
  const r = rig();
  r.add(mk(1), mk(2, '0,0', 50));
  r.d.onDeath(r.players.get(1)!);
  r.d.start(r.players.get(2)!, 1);
  r.players.delete(1);
  r.d.onDisconnect(1);
  const toReviver = r.sent.filter((e) => e.to === 2).map((e) => e.name);
  assert.deepEqual(toReviver.slice(-2), ['ReviveState', 'PlayerDownedEnd']);
  r.advance(10_000);
  assert.equal(r.credits.length, 0, 'no completion fires later');
});

test('a protected player can revive someone; going down right after the window is the next, shorter down', () => {
  const r = rig();
  r.add(mk(1), mk(2, '0,0', 50));
  r.d.onDeath(r.players.get(1)!);
  r.d.start(r.players.get(2)!, 1);
  r.advance(5000);
  assert.equal(r.d.isProtected(1), true);
  r.d.onDeath(r.players.get(2)!);
  r.d.start(r.players.get(1)!, 2);
  assert.equal(r.d.reviverOf(2), 1, 'protection does not stop you reviving');
  r.advance(3000);
  assert.equal(r.d.isProtected(1), false);
  assert.equal(r.d.onDeath(r.players.get(1)!), 'down', 'the reviver goes down: their hold on 2 is cancelled');
  assert.equal(r.d.reviverOf(2), undefined);
  assert.equal(r.named('PlayerDowned').filter((e) => e.body.id === 1).at(-1)!.body.bleedTotalMs, 30_000, 'second down in the window');
});

// ---------------------------------------------------------------- OT3-294 resume: a drop while downed

/** The same character back on a new session id (ids are per session). */
function back(old: P, id: number): P { return { ...old, id } as P; }

test('resume within the bleed: the down goes on with the time away gone, the viewers see the body again, and it can be revived', () => {
  const r = rig();
  const a = mk(1), b = mk(2, '0,0', 50);
  r.add(a, b);
  r.d.onDeath(a);
  r.advance(10_000);
  r.players.delete(1); r.d.onDisconnect(1);
  r.advance(5_000);
  const a2 = back(a, 11);
  r.add(a2); r.d.onJoin(a2);
  assert.equal(r.d.isDowned(11), true);
  assert.equal(r.d.isRepeatDeath(11), true, 'the death resend after the resume is not a new death');
  assert.equal(r.d.onDeath(a2), 'resend');
  const self = r.sent.filter((e) => e.to === 11 && e.name === 'PlayerDowned').at(-1)!;
  assert.equal(self.body.bleedMs, 30_000, 'the bleed kept running while away');
  assert.equal(self.body.bleedTotalMs, 45_000);
  assert.equal(self.body.resumed, true);
  assert.equal(r.sent.filter((e) => e.to === 2 && e.name === 'PlayerDowned').at(-1)!.body.id, 11, 'the viewer sees the body again, new id');
  r.d.start(b, 11);
  r.advance(5000);
  assert.equal(r.d.isDowned(11), false);
  assert.ok(r.sent.some((e) => e.to === 11 && e.name === 'PlayerResurrect' && e.body.standUp === true));
  assert.equal(r.d.isProtected(11), true, 'up with the protection window');
  assert.equal(r.respawns.length, 0);
});

test('resume: the remaining bleed runs out after the return: a normal bleed-out on the original clock', () => {
  const r = rig();
  const a = mk(1); r.add(a, mk(2, '0,0', 50));
  r.d.onDeath(a);
  r.players.delete(1); r.d.onDisconnect(1);
  r.advance(40_000);
  const a2 = back(a, 11); r.add(a2); r.d.onJoin(a2);
  r.advance(4_999);
  assert.equal(r.respawns.length, 0);
  r.advance(1);
  assert.deepEqual(r.respawns.map((x) => [x.id, x.reason]), [[11, 'bleedout']]);
});

test('the bleed expires while away (short or long absence): one straight respawn on return, never a new down', () => {
  for (const awayMs of [50_000, 10 * 60_000, 3 * 3_600_000]) {
    const r = rig();
    const a = mk(1); r.add(a, mk(2, '0,0', 50));
    r.d.onDeath(a);
    r.players.delete(1); r.d.onDisconnect(1);
    r.advance(awayMs);
    assert.equal(r.respawns.length, 0, 'nobody to respawn while away');
    const a2 = back(a, 11); r.add(a2); r.d.onJoin(a2);
    assert.equal(r.d.isDowned(11), false);
    assert.equal(r.d.onDeath(a2), 'respawn', `${awayMs}: the death report is the owed respawn`);
    assert.equal(r.d.isDowned(11), false, 'no free extra down');
    r.advance(5000);
    assert.equal(r.d.onDeath(a2), 'again', 'its resend: no second penalty');
    r.advance(60_000);
    assert.equal(r.respawns.length, 0, 'the backstop does not fire after the report collected it');
  }
});

test('a respawn owed is never skipped: no death report within the deadline -> respawned anyway, once', () => {
  const r = rig();
  const a = mk(1); r.add(a, mk(2, '0,0', 50));
  r.d.onDeath(a);
  r.players.delete(1); r.d.onDisconnect(1);
  r.advance(60_000);
  const a2 = back(a, 11); r.add(a2); r.d.onJoin(a2);
  r.advance(15_000);
  assert.deepEqual(r.respawns.map((x) => [x.id, x.reason]), [[11, 'away']]);
  r.advance(60_000);
  assert.equal(r.respawns.length, 1);
});

test('OT3-322 M2: a second disconnect inside the backstop window does not cancel the owed respawn', () => {
  const r = rig();
  const a = mk(1); r.add(a, mk(2, '0,0', 50));
  r.d.onDeath(a);
  r.players.delete(1); r.d.onDisconnect(1);
  r.advance(60_000); // bled out while away: respawn owed
  const a2 = back(a, 11); r.add(a2); r.d.onJoin(a2);
  assert.equal(r.d.respawnOwed(a2), true);
  r.advance(5_000);
  r.players.delete(11); r.d.onDisconnect(11); // leaves before the 15 s backstop
  r.advance(60_000);
  assert.equal(r.respawns.length, 0);
  const a3 = back(a, 12); r.add(a3); r.d.onJoin(a3);
  assert.equal(r.d.respawnOwed(a3), true, 'still owed on the third session');
  r.advance(15_000);
  assert.deepEqual(r.respawns.map((x) => [x.id, x.reason]), [[12, 'away']]);
  assert.equal(r.d.respawnOwed(a3), false, 'paid');
});

test('back with a living body (doc hp > 0): not downed, not untouchable; the parked clock still respawns them, or a real death takes the same down up', () => {
  const r = rig({}, { alive: new Set(['c1']) });
  const a = mk(1); r.add(a, mk(2, '0,0', 50));
  r.d.onDeath(a);
  r.players.delete(1); r.d.onDisconnect(1);
  r.advance(5_000);
  const a2 = back(a, 11); r.add(a2); r.d.onJoin(a2);
  assert.equal(r.d.untouchable(11), false, 'no invulnerable walking body');
  r.advance(40_000);
  assert.deepEqual(r.respawns.map((x) => [x.id, x.reason]), [[11, 'bleedout']], 'the bleed-out on the server clock');

  const q = rig({}, { alive: new Set(['c1']) });
  const b = mk(1); q.add(b, mk(2, '0,0', 50));
  q.d.onDeath(b);
  q.players.delete(1); q.d.onDisconnect(1);
  q.advance(5_000);
  const b2 = back(b, 11); q.add(b2); q.d.onJoin(b2);
  q.advance(5_000);
  assert.equal(q.d.onDeath(b2), 'down');
  assert.equal(q.sent.filter((e) => e.to === 11 && e.name === 'PlayerDowned').at(-1)!.body.bleedMs, 35_000, 'the same down, not a fresh 45 s');
  assert.equal(q.downs.length, 2, 'onDown ran again for the new session (trade/dialogue teardown)');
});

test('server restart (downs forgotten): a body that joins dead with nothing to take up is one plain respawn', () => {
  const r = rig();
  const a = mk(11); r.add(a, mk(2, '0,0', 50));
  r.d.onJoin(a);
  assert.equal(r.d.onDeath(a), 'respawn', 'not a fresh down from scratch');
  r.advance(5000);
  assert.equal(r.d.onDeath(a), 'again');
  r.advance(60_000);
  assert.equal(r.respawns.length, 0, 'no backstop: the plugin respawns on the report, once');
  // After the join window a real death is a normal down again.
  r.advance(30_000);
  assert.equal(r.d.onDeath(a), 'down');
});

test('another character of the same account joining changes nothing; the parked one keeps its clock', () => {
  const r = rig({}, { alive: new Set(['c1b']) });
  const a = mk(1); r.add(a, mk(2, '0,0', 50));
  r.d.onDeath(a);
  r.players.delete(1); r.d.onDisconnect(1);
  const other = { ...mk(12), accountKey: 'a1', charId: 'c1b' } as P;
  r.add(other); r.d.onJoin(other);
  assert.equal(r.d.isDowned(12), false);
  r.advance(45_000);
  r.players.delete(12); r.d.onDisconnect(12);
  const a2 = back(a, 13); r.add(a2); r.d.onJoin(a2);
  assert.equal(r.d.onDeath(a2), 'respawn', 'bled out during the switch');
});

test('the reviver drops mid-hold and resumes: no ghost hold for anyone, the resumed reviver can hold again', () => {
  const r = rig({}, { alive: new Set(['c2']) });
  const a = mk(1), b = mk(2, '0,0', 50);
  r.add(a, b);
  r.d.onDeath(a);
  r.d.start(b, 1);
  r.players.delete(2); r.d.onDisconnect(2);
  assert.equal(r.d.reviverOf(1), undefined);
  assert.equal(r.sent.filter((e) => e.to === 1 && e.name === 'ReviveState').at(-1)!.body.reason, 'reviver_left');
  const b2 = back(b, 22); r.add(b2); r.d.onJoin(b2);
  const mark = r.sent.length;
  r.d.syncTo(b2);
  const sync = r.sent.slice(mark).filter((e) => e.to === 22);
  assert.deepEqual(sync.map((e) => e.name), ['PlayerDowned'], 'the down, and no ReviveState: no ring');
  r.d.start(b2, 1);
  assert.equal(r.d.reviverOf(1), 22);
});

test('abuse: dropping while downed never heals, never skips the penalty, never adds a down', () => {
  const r = rig({ bleedMs: [45_000, 30_000] });
  const a = mk(1); r.add(a, mk(2, '0,0', 50));
  r.d.onDeath(a);
  r.players.delete(1); r.d.onDisconnect(1);
  const a2 = back(a, 11); r.add(a2); r.d.onJoin(a2);
  r.d.giveUp(a2);
  assert.deepEqual(r.respawns.map((x) => x.reason), ['giveup'], 'the downed state is real after a resume (give up works)');
  r.advance(11_000);
  assert.equal(r.d.onDeath(a2), 'down');
  assert.equal(r.sent.filter((e) => e.to === 11 && e.name === 'PlayerDowned').at(-1)!.body.downs, 2, 'the resumed down counted once, not twice');
});

test('OT3-322 M2: a client heal off a stored 0 is refused while a respawn is owed (both bar paths)', async () => {
  const { handleStateEvent } = await import('../src/core/playerstate');
  const { jsToL } = await import('../src/proto/lser');
  let doc: { stats?: { dynamic?: { hp: { c: number; b: number }; mp: { c: number; b: number }; ft: { c: number; b: number } } } } = {
    stats: { dynamic: { hp: { c: 0, b: 100 }, mp: { c: 10, b: 50 }, ft: { c: 10, b: 100 } } } };
  let owed = true;
  const sent: string[] = [];
  const player = { id: 7, charId: 'c7', name: 'Z', accountKey: 'z', cellKey: '0,0', peer: { sendEvent: (n: string) => sent.push(n) } } as never;
  const relayed: string[] = [];
  const viewer = { id: 8, peer: { sendEvent: (n: string) => relayed.push(n) } };
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, fn: (d: typeof doc) => void) => fn(doc) },
    // OT3-515: the bar relay goes through the interest index (Roster.interest.near); a viewer in
    // the 3x3 records what reaches it, so a refused heal is also seen to relay nothing.
    roster: { inWorld: () => [], interest: { near: (_cell: string, fn: (p: unknown) => void) => fn(viewer) } },
    peerFor: () => undefined, isPeer: () => false, worldPeer: () => undefined,
    onPlayerDeath: () => {}, respawnOwed: () => owed,
  } as never;
  const claim = { hp: { c: 80, b: 100 }, mp: { c: 10, b: 50 }, ft: { c: 10, b: 100 } };
  handleStateEvent(ctx, player, 'PlayerStatsDynamic', jsToL(claim));
  assert.equal(doc.stats!.dynamic!.hp.c, 0, 'client-authoritative path: no stand-up off 0 while owed');
  assert.deepEqual(relayed, [], 'the refused heal reaches no viewer');
  owed = false;
  handleStateEvent(ctx, player, 'PlayerStatsDynamic', jsToL(claim));
  assert.equal(doc.stats!.dynamic!.hp.c, 80, 'after the respawn (nothing owed) the bars flow');
  assert.deepEqual(relayed, ['PlayerStatsDynamic'], 'and reach the viewers in the 3x3');
  void sent;
});

test('OT3-322 M3: a start/cancel loop cannot keep a victim down forever; the looper cools down, another reviver can take over', () => {
  const r = rig();
  const a = mk(1), b = mk(2, '0,0', 50), c = mk(3, '0,0', 60);
  r.add(a, b, c);
  r.d.onDeath(a); // 45 s bleed, 5 s hold
  const cancel = (p: P) => r.d.handleEvent(p, 'ReviveCancel', new Map());
  const why = (to: number) => r.named('ReviveResult').filter((e) => e.to === to).at(-1)?.body.reason;
  // Loop: hold 4.9 s, cancel, retry as soon as allowed -- for far longer than the bleed.
  let t = 0;
  while (r.d.isDowned(1) && t < 600_000) {
    r.d.start(b, 1);
    if (r.d.reviverOf(1) === 2) { r.advance(4_900); t += 4_900; cancel(b); }
    r.advance(250); t += 250;
  }
  assert.equal(r.d.isDowned(1), false, 'the bleed ran out despite the loop');
  assert.ok(t < 45_000 + 3 * 5_000 + 20_000, `bounded: ${t} ms`);
  assert.deepEqual(r.respawns.map((x) => x.reason), ['bleedout']);
  // Cooldown applies to the looper only.
  const r2 = rig();
  const a2 = mk(1), b2 = mk(2, '0,0', 50), c2 = mk(3, '0,0', 60);
  r2.add(a2, b2, c2);
  r2.d.onDeath(a2);
  r2.d.start(b2, 1); r2.advance(4_000); r2.d.handleEvent(b2, 'ReviveCancel', new Map());
  r2.d.start(b2, 1); r2.advance(4_000); r2.d.handleEvent(b2, 'ReviveCancel', new Map());
  r2.d.start(b2, 1);
  assert.equal(r2.named('ReviveResult').filter((e) => e.to === 2).at(-1)?.body.reason, 'cooldown');
  r2.d.start(c2, 1);
  assert.equal(r2.d.reviverOf(1), 3, 'another reviver takes over at once');
  r2.advance(5_000);
  assert.equal(r2.d.isDowned(1), false, 'and completes the revive');
  void why;
});

test('OT3-322 L3: a reviver in another phase of the cell cannot revive (hold or spell)', () => {
  const phase = new Map([[1, 'q:10'], [2, ''], [3, 'q:10']]);
  const r = rig({}, { phase });
  const a = mk(1), b = mk(2, '0,0', 50), c = mk(3, '0,0', 60);
  r.add(a, b, c);
  r.d.onDeath(a);
  r.d.start(b, 1);
  assert.equal(r.named('ReviveResult').filter((e) => e.to === 2).at(-1)?.body.reason, 'not_allowed');
  assert.equal(r.d.spellRevive(2, 1), false);
  r.d.start(c, 1);
  assert.equal(r.d.reviverOf(1), 3, 'the same phase revives as before');
});
