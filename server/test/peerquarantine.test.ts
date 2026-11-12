// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: peer crash quarantine. The server remembers what it forwarded to the peer on whose
// behalf; a session in flight at two peer crashes inside the window is disconnected and flagged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { PeerQuarantine, inbound } from '../src/core/peerquarantine';
import { SimPeerSupervisor, type SimPeerSettings } from '../src/core/simpeer';
import type { Peer } from '../src/core/players';

function fakePeer(): Peer & { got: string[] } {
  const got: string[] = [];
  return { got, sendEvent: (n: string) => void got.push(n), sendBinary: () => true, sendBinaryFrame: () => true, disconnect: () => {} } as unknown as Peer & { got: string[] };
}

function rig(enabled = true) {
  let t = 1_000_000;
  const q = new PeerQuarantine({ enabled, ringSize: 4, inflightMs: 10_000, windowMs: 30 * 60_000, strikes: 2, now: () => t });
  const peer = q.wrap('world', fakePeer());
  const from = (account: string, fn: () => void) => {
    inbound.current = { id: 1, account, name: account, label: 'text:Event' };
    try { fn(); } finally { inbound.current = undefined; }
  };
  return { q, peer, from, advance: (ms: number) => { t += ms; } };
}

test('only client-originated sends are recorded, in a bounded ring, and still delivered', () => {
  const r = rig();
  r.peer.sendEvent('Tick', {} as never); // server-originated: no session
  for (let i = 0; i < 6; i++) r.from('mallory', () => r.peer.sendEvent(`PlayerCellChange${i}`, {} as never));
  assert.equal((r.peer as unknown as { got: string[] }).got.length, 7, 'every send still reaches the peer');
  assert.deepEqual(r.q.ring('world').map((x) => x.sent), ['PlayerCellChange2', 'PlayerCellChange3', 'PlayerCellChange4', 'PlayerCellChange5']);
});

test('one crash only implicates; a second inside the window quarantines; stale messages do not count', () => {
  const r = rig();
  r.from('mallory', () => r.peer.sendEvent('PlayerAppearance', {} as never));
  r.from('alice', () => r.peer.sendEvent('PlayerCellChange', {} as never));
  const first = r.q.onCrash('world');
  assert.deepEqual(first.implicated.sort(), ['alice', 'mallory']);
  assert.deepEqual(first.quarantine, [], 'one crash never acts: bystanders are in flight too');
  r.advance(120_000);
  r.from('alice', () => r.peer.sendEvent('PlayerCellChange', {} as never));
  r.advance(20_000); // alice's message is no longer in flight
  r.from('mallory', () => r.peer.sendEvent('PlayerAppearance', {} as never));
  const second = r.q.onCrash('world');
  assert.deepEqual(second.implicated, ['mallory']);
  assert.deepEqual(second.quarantine.map((x) => x.account), ['mallory']);
  assert.equal(second.quarantine[0]!.evidence[0]!.sent, 'PlayerAppearance', 'the evidence names the message');
});

test('strikes expire with the window; disabled = count and log only', () => {
  const r = rig();
  r.from('m', () => r.peer.sendEvent('X', {} as never)); r.q.onCrash('world');
  r.advance(31 * 60_000);
  r.from('m', () => r.peer.sendEvent('X', {} as never));
  assert.deepEqual(r.q.onCrash('world').quarantine, []);
  const off = rig(false);
  for (let i = 0; i < 3; i++) { off.from('m', () => off.peer.sendEvent('X', {} as never)); assert.deepEqual(off.q.onCrash('world').quarantine, []); }
});

test('the supervisor reports an unexpected exit to onCrash, and a stop is not a crash', async () => {
  class FakeChild extends EventEmitter { pid = 1; stdout = new EventEmitter(); stderr = new EventEmitter();
    kill(sig: string) { queueMicrotask(() => this.emit('exit', 0, sig)); return true; } }
  const children: FakeChild[] = [];
  const crashes: string[] = [];
  const settings: SimPeerSettings = { enabled: true, binary: '/x', configDir: '/x', userDataDir: '/x', startCell: 'Seyda Neen',
    maxPeers: 2, idleReapMs: 60_000, startTimeoutMs: 120_000, restartBackoffMs: 15_000 };
  const sup = new SimPeerSupervisor({ settings, wsUrl: () => 'ws://x', password: 'pw', now: () => 1,
    spawner: () => { const c = new FakeChild(); children.push(c); return c as unknown as ChildProcess; },
    onCrash: (k) => void crashes.push(k) });
  sup.ensure('world');
  children[0]!.emit('exit', 139, 'SIGSEGV');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(crashes, ['world']);
});

test('combat bodies re-serialised to the peer are bounded (OT3-278 schema check)', async () => {
  const { Combat } = await import('../src/core/combat');
  const dropped: string[] = [];
  const c = Object.create(Combat.prototype) as { boundedBody(p: unknown, n: string, b: Map<string, unknown>): boolean; drop(...a: unknown[]): void };
  c.drop = (_p: unknown, _n: unknown, why: unknown) => void dropped.push(String(why));
  const honest = new Map<string, unknown>([['sourceType', 'melee'], ['damage', new Map([['health', 5]])], ['successful', true]]);
  assert.equal(c.boundedBody({}, 'CombatHit', honest), true);
  assert.equal(c.boundedBody({}, 'CombatHit', new Map([['x', 'y'.repeat(300)]])), false);
  let deep: Map<string, unknown> = new Map([['a', 1]]);
  for (let i = 0; i < 4; i++) deep = new Map([['n', deep]]);
  assert.equal(c.boundedBody({}, 'CombatHit', deep), false);
  assert.equal(c.boundedBody({}, 'CombatHit', new Map([...Array(30).keys()].map((i) => [`k${i}`, i]))), false);
  assert.equal(dropped.length, 3);
});
