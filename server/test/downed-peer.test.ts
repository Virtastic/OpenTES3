// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-294 part 4: the sim peers hear who is downed (PlayerDowned / PlayerRevived /
// PlayerDownedEnd), a (re)joining or newly chosen peer is handed every current down, a
// protected player deals no harm through the server, and [rules] downed = false changes nothing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Downed, type DownedRules } from '../src/core/downed';
import type { Player, Roster } from '../src/core/players';
import { Combat } from '../src/core/combat';
import { PvpPairsTable, pvpRule, type PvpPairsBody } from '../src/core/pvp-pairs';

const RULES: DownedRules = {
  whenAlone: false, reviveBy: 'anyone', holdMs: 5000, range: 150,
  bleedMs: [45_000, 30_000, 15_000], windowMs: 5 * 60_000, hpFraction: 0.25, protectMs: 3000,
};

function mk(id: number, cellKey = '0,0', system = false): Player {
  return { id, name: `P${id}`, charId: `c${id}`, accountKey: `a${id}`, rank: 0, inWorld: true, cellKey, system,
    pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 } } as unknown as Player;
}

function rig(withPeers: boolean) {
  let now = 1_000_000;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const players = new Map<number, Player>();
  const peers: Player[] = [mk(100, undefined as unknown as string, true), mk(101, undefined as unknown as string, true)];
  const sent: { to: number; name: string; body: Record<string, unknown> }[] = [];
  const ended: { id: number; at: number }[] = []; // OT3-904: protectionEnded calls
  const onEnded: ((id: number) => void)[] = [];
  const d = new Downed(RULES, {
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
    ...(withPeers ? { peers: () => peers } : {}),
    protectionEnded: (id) => { ended.push({ id, at: now }); for (const f of onEnded) f(id); },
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
  const toPeers = () => sent.filter((e) => e.to >= 100);
  for (const p of [mk(1), mk(2)]) players.set(p.id, p);
  return { d, players, peers, sent, toPeers, advance, ended, onEnded, now: () => now };
}

test('peers hear PlayerDowned, PlayerRevived and PlayerDownedEnd (never ReviveState), every peer', () => {
  const r = rig(true);
  assert.equal(r.d.onDeath(r.players.get(1)!), 'down');
  assert.deepEqual(r.toPeers().map((e) => [e.to, e.name]), [[100, 'PlayerDowned'], [101, 'PlayerDowned']]);
  assert.equal(r.toPeers()[0]!.body.id, 1);
  assert.equal(r.toPeers()[0]!.body.bleedMs, 45_000);
  r.d.start(r.players.get(2)!, 1);
  assert.equal(r.toPeers().filter((e) => e.name === 'ReviveState').length, 0, 'the hold is not the peer\'s business');
  r.advance(5000);
  const revived = r.toPeers().filter((e) => e.name === 'PlayerRevived');
  assert.equal(revived.length, 2);
  assert.deepEqual(revived[0]!.body, { id: 1, name: 'P1', byId: 2, byName: 'P2', method: 'hold', protectMs: 3000 }, 'no reward to a peer');
  // the stand-up itself reaches the peer as AvatarResurrect via api.sendEvent (server.ts), not here
  assert.equal(r.toPeers().filter((e) => e.name === 'PlayerResurrect').length, 0);
  // down again, bleed out: the end goes to the peers too
  r.advance(10_000);
  assert.equal(r.d.onDeath(r.players.get(1)!), 'down');
  r.advance(30_000);
  const ended = r.toPeers().filter((e) => e.name === 'PlayerDownedEnd');
  assert.deepEqual(ended.map((e) => e.body), [{ id: 1, reason: 'bleedout' }, { id: 1, reason: 'bleedout' }]);
});

test('disconnect and give-up end the down on the peers as well', () => {
  const r = rig(true);
  r.d.onDeath(r.players.get(1)!);
  r.players.delete(1);
  r.d.onDisconnect(1);
  assert.deepEqual(r.toPeers().filter((e) => e.name === 'PlayerDownedEnd').map((e) => e.body.reason), ['disconnect', 'disconnect']);
  const g = rig(true);
  g.d.onDeath(g.players.get(1)!);
  g.d.giveUp(g.players.get(1)!);
  assert.deepEqual(g.toPeers().filter((e) => e.name === 'PlayerDownedEnd').map((e) => e.body.reason), ['giveup', 'giveup']);
});

test('a (re)joining or newly chosen peer is handed every current down, wherever it is', () => {
  const r = rig(true);
  r.players.set(3, mk(3, '5,5'));
  r.players.set(4, mk(4, '5,5'));
  r.d.onDeath(r.players.get(1)!);
  r.d.onDeath(r.players.get(3)!);
  r.sent.length = 0;
  const fresh = mk(200, undefined as unknown as string, true);
  r.d.syncTo(fresh);
  assert.deepEqual(r.sent.map((e) => [e.to, e.name, e.body.id]), [[200, 'PlayerDowned', 1], [200, 'PlayerDowned', 3]]);
  // a human viewer is still filtered by cell, exactly as before
  r.sent.length = 0;
  r.d.syncTo(r.players.get(2)!);
  assert.deepEqual(r.sent.map((e) => e.body.id), [1]);
});

test('no peers dependency: nothing reaches a peer (the part-1 wiring, unchanged)', () => {
  const r = rig(false);
  r.d.onDeath(r.players.get(1)!);
  r.d.giveUp(r.players.get(1)!);
  assert.equal(r.toPeers().length, 0);
});

test('[rules] downed = false: no state machine, so no peer routing or replay (server.ts wiring)', () => {
  const src = readFileSync(join(process.cwd(), 'src', 'server.ts'), 'utf8');
  srcMatch(src, /const downed = dr\.downed === true \? new Downed\(/, 'built only when on');
  srcMatch(src, /peers: \(\) => allPeersImpl\(\)/);
  srcMatch(src, /downed\?\.syncTo\(chosen\)/, 'the region-flip replay is a no-op when off');
  const conn = readFileSync(join(process.cwd(), 'src', 'net', 'connection.ts'), 'utf8');
  srcMatch(conn, /this\.ctx\.downed\?\.syncTo\(player\)/, 'the join replay is a no-op when off');
  srcMatch(conn, /rules\.downed === true \? \{ downed: \{/, 'the session flag (with bleedMaxMs) only when on');
  srcMatch(conn, /bleedMaxMs:/);
});

test('combat: a protected (just revived) player deals no harm through the server; heals still go', () => {
  const sent = new Map<number, { name: string }[]>();
  const fp = (id: number) => ({ id, name: `P${id}`, accountKey: `p${id}`, inWorld: true, cellKey: '0,0',
    peer: { sendEvent: (name: string) => { (sent.get(id) ?? sent.set(id, []).get(id)!).push({ name }); } } } as unknown as Player);
  const ps = new Map([[1, fp(1)], [2, fp(2)]]);
  const prot = new Set<number>([1]);
  const combat = new Combat({
    roster: { get: (id: number) => ps.get(id) } as unknown as Roster, maxHitDamage: 1000, worldPeer: () => undefined,
    holderOf: () => undefined, epochOf: () => 1,
    allowPlayerHit: () => true,
    knowsSource: () => 'item' as const,
    isDowned: () => false,
    untouchable: (id) => prot.has(id),
  });
  const hit = (from: number, to: number) => combat.handleEvent(ps.get(from)!, 'CombatHit', new Map<string, unknown>([
    ['target', new Map<string, unknown>([['playerId', to]])], ['damage', new Map<string, unknown>([['health', 10]])],
    ['strength', 1], ['sourceType', 'weapon'], ['successful', true]]) as never);
  const got = (id: number) => (sent.get(id) ?? []).filter((e) => e.name === 'CombatHit').length;
  hit(1, 2);
  assert.equal(got(2), 0, 'the protected attacker');
  prot.clear();
  hit(1, 2);
  assert.equal(got(2), 1, 'control: after the window the hit lands');
});

// OT3-904 (s204 on f8a771dc, both tries): the second down's blow landed 1.1 s after the revive
// protection ran out; the server let it through (untouchable() false) but the peer refused it,
// "pvp pair not listed ... mayHitMe=[]": the peers' PvpPairs table was pushed only by the 2 s pass,
// edges (a duel, a flag, busy) and hellos -- never when the window ran out -- and the pass ran a few
// ms before the window's end whenever the hold had started just after a pass (the hold and the
// window are whole seconds: 12 + 20). The window's end is now an edge of its own.
test('the end of the protection window pushes the peers a PvpPairs table that lists the duel partner again, at once', () => {
  const r = rig(true);
  const duel = (a: number, v: number) => (a === 1 && v === 2) || (a === 2 && v === 1);
  const rule = pvpRule({
    hit: duel, untouchable: (id) => r.d.untouchable(id), shielded: () => false,
    cellOf: () => '0,0', levelOf: () => 1, partyOf: () => undefined, consentKey: () => 'd', rules: () => [],
  });
  const table = new PvpPairsTable();
  const pushes: { at: number; body: PvpPairsBody }[] = [];
  const push = () => pushes.push({ at: r.now(), body: table.sync([1, 2], rule.allow, () => [1, 2], rule.sigOf, rule.global()) });
  r.onEnded.push(() => push());
  push();
  assert.deepEqual(pushes.at(-1)!.body.v, { 1: [2], 2: [1] }, 'a duel: each may hurt the other');
  r.d.onDeath(r.players.get(2)!);
  push();
  assert.deepEqual(pushes.at(-1)!.body.v, {}, 'downed: nobody may hurt them, and they hurt nobody');
  r.d.start(r.players.get(1)!, 2);
  r.advance(RULES.holdMs);
  assert.equal(r.d.isProtected(2), true, 'revived, protected');
  const revivedAt = r.now();
  push(); // a pass inside the window
  assert.deepEqual(pushes.at(-1)!.body.v, {});
  const before = pushes.length;
  r.advance(RULES.protectMs - 1);
  assert.equal(pushes.length, before, 'nothing while the window runs');
  assert.equal(r.ended.length, 0);
  r.advance(1);
  assert.deepEqual(r.ended, [{ id: 2, at: revivedAt + RULES.protectMs }], 'protectionEnded at the window\'s end, once');
  assert.equal(pushes.length, before + 1, 'the end pushed the table');
  assert.deepEqual(pushes.at(-1)!.body.v, { 1: [2], 2: [1] }, 'the duel partner may hurt them again from the end of the window');
  r.advance(60_000);
  assert.equal(r.ended.length, 1, 'no second call');
});

test('protectionEnded: a window lifted early by staff says so once; a disconnect or a new window cancels the old timer', () => {
  const r = rig(true);
  r.d.onDeath(r.players.get(2)!);
  r.d.start(r.players.get(1)!, 2);
  r.advance(RULES.holdMs);
  assert.equal(r.d.staffUnprotect(2), true);
  assert.deepEqual(r.ended.map((e) => e.id), [2], 'lifted: the peers are told now');
  r.advance(RULES.protectMs * 2);
  assert.equal(r.ended.length, 1, 'the lifted window\'s timer does not fire again');
  assert.equal(r.d.staffUnprotect(2), false);
  assert.equal(r.ended.length, 1, 'nothing running: nothing said');
  // Revived again, then gone: no call for a player who left.
  r.d.onDeath(r.players.get(2)!);
  r.d.start(r.players.get(1)!, 2);
  r.advance(RULES.holdMs);
  r.players.delete(2);
  r.d.onDisconnect(2);
  r.advance(RULES.protectMs * 2);
  assert.equal(r.ended.length, 1, 'a disconnect drops the window without a push (the pass drops their pairs)');
});

test('OT3-904 wiring: server.ts pushes the PvpPairs table when a protection window ends', () => {
  const src = readFileSync(join(process.cwd(), 'src', 'server.ts'), 'utf8');
  srcMatch(src, /const protection = new Protection\(\{[\s\S]*?ended: \(\) => pushPvpPairs\(\)/);
  srcMatch(src, /new Downed\([\s\S]*?\n    protection,\n  \}\) : undefined;/);
});
