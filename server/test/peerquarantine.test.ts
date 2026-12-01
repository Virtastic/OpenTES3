// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: peer crash quarantine. The server remembers what it forwarded to the peer on whose
// behalf; a session in flight at two peer crashes inside the window is disconnected and flagged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { PeerQuarantine, inbound, eventSignature, crashCause, type PoisonMode } from '../src/core/peerquarantine';
import { metrics } from '../src/metrics';
import { SimPeerSupervisor, type SimPeerSettings } from '../src/core/simpeer';
import type { Peer } from '../src/core/players';

function fakePeer(): Peer & { got: string[] } {
  const got: string[] = [];
  return { got, sendEvent: (n: string) => void got.push(n), sendBinary: () => true, sendBinaryFrame: () => true, disconnect: () => {} } as unknown as Peer & { got: string[] };
}

function rig(enabled = true, poison: PoisonMode = 'observe') {
  let t = 1_000_000;
  const q = new PeerQuarantine({ enabled, ringSize: 4, inflightMs: 10_000, windowMs: 30 * 60_000, strikes: 2, poison, poisonTtlMs: 3600_000, now: () => t });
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
    onCrash: (k, exit) => void crashes.push(`${k}:${exit.code}:${exit.signal}`) });
  sup.ensure('world');
  children[0]!.emit('exit', null, 'SIGSEGV');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(crashes, ['world:-1:SIGSEGV'], 'OT3-862: the exit (code, signal) goes with it');
});

// ---- OT3-862: only a fault is evidence ---------------------------------------------------------
test('OT3-862: a kill from outside is external, a fatal signal or a non-zero exit is a fault', () => {
  for (const sig of ['SIGKILL', 'SIGTERM', 'SIGINT', 'SIGHUP']) assert.equal(crashCause({ code: -1, signal: sig }), 'external', sig);
  assert.equal(crashCause({ code: 137, signal: '' }), 'external', 'a wrapper reporting its child\'s SIGKILL');
  assert.equal(crashCause({ error: 'Error: spawn /x ENOENT' }), 'external', 'a spawn that never ran');
  for (const sig of ['SIGSEGV', 'SIGABRT', 'SIGBUS', 'SIGFPE', 'SIGILL']) assert.equal(crashCause({ code: -1, signal: sig }), 'fault', sig);
  assert.equal(crashCause({ code: 1, signal: '' }), 'fault');
  assert.equal(crashCause(undefined), 'fault', 'no exit given: as before');
});

test('OT3-862: a lone player in flight at two SIGKILLs (OOM, operator) is not struck, kicked or poisoned', () => {
  const r = rig(true, 'enforce');
  const kill = { code: -1, signal: 'SIGKILL' };
  for (let i = 0; i < 3; i++) {
    r.from('alone', () => r.peer.sendEvent('PlayerCellChange', { cell: '-2,-9' } as never));
    r.from('alone', () => r.peer.sendBinary(258, Buffer.alloc(4)));
    r.advance(170);
    const out = r.q.onCrash('world', kill);
    assert.equal(out.cause, 'external');
    assert.deepEqual(out.quarantine, [], `kill ${i + 1}: not kicked`);
    assert.deepEqual(out.implicated, [], 'and not struck');
    assert.deepEqual(out.poisoned, []);
    assert.equal(r.q.ring('world').length, 0, 'the fresh peer still starts a fresh ring');
    r.advance(18_000);
  }
  assert.deepEqual(r.q.poisoned(), [], 'enforce: an honest cell is never poisoned by kills');
  // The kills left no strike behind: one real fault after them is still only one strike.
  r.from('alone', () => r.peer.sendEvent('PlayerCellChange', { cell: '-2,-9' } as never));
  const fault = r.q.onCrash('world', { code: -1, signal: 'SIGSEGV' });
  assert.deepEqual(fault.implicated, ['alone']);
  assert.deepEqual(fault.quarantine, [], 'one fault never acts');
});

test('OT3-862: the same sender in flight at two FAULT crashes is still quarantined, across a kill between them', () => {
  const r = rig();
  r.from('mallory', () => r.peer.sendEvent('PlayerAppearance', { head: 'b_n_bad' } as never));
  assert.deepEqual(r.q.onCrash('world', { code: -1, signal: 'SIGSEGV' }).quarantine, []);
  r.advance(60_000);
  r.from('mallory', () => r.peer.sendEvent('PlayerAppearance', { head: 'b_n_bad' } as never));
  assert.deepEqual(r.q.onCrash('world', { code: -1, signal: 'SIGKILL' }).quarantine, [], 'an OOM kill in between neither counts nor resets');
  r.advance(60_000);
  r.from('mallory', () => r.peer.sendEvent('PlayerAppearance', { head: 'b_n_bad' } as never));
  const second = r.q.onCrash('world', { code: -1, signal: 'SIGABRT' });
  assert.equal(second.cause, 'fault');
  assert.deepEqual(second.quarantine.map((x) => x.account), ['mallory']);
  assert.deepEqual(second.poisoned, [eventSignature('PlayerAppearance', { head: 'b_n_bad' })]);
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

// ---- OT3-391: poison signatures --------------------------------------------------------------
const poisonCount = async (mode: string): Promise<number> => metrics.peerPoison.get({ mode }) ?? 0;

test('OT3-391: a signature is the event name and the strings it carries, not its numbers, and bounded', () => {
  const a = eventSignature('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hp: 40 });
  assert.equal(a, eventSignature('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hp: 99 }), 'numbers do not matter');
  assert.notEqual(a, eventSignature('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_f_head_01', hp: 40 }));
  assert.notEqual(a, eventSignature('PlayerEquip', { race: 'dark elf', head: 'b_n_dark elf_m_head_01' }), 'the name is part of it');
  assert.equal(eventSignature('CombatHit', new Map<string, unknown>([['weapon', 'iron dagger'], ['damage', new Map([['health', 5]])]])),
    'CombatHit|.weapon=iron dagger', 'a Map body (combat) is walked too');
  const huge = { list: Array.from({ length: 100_000 }, (_, i) => `id${i}`), long: 'x'.repeat(100_000) };
  const sig = eventSignature('AvatarState', huge);
  assert.ok(sig.length < 1200, `bounded (${sig.length} chars)`);
});

test('OT3-391: a signature in flight at two crashes is poison across the restart; observe forwards it and counts', async () => {
  const r = rig(true, 'observe');
  const bad = { race: 'dark elf', head: 'b_n_bad\u0000head' };
  r.from('mallory', () => r.peer.sendEvent('PlayerAppearance', bad as never));
  assert.deepEqual(r.q.onCrash('world').poisoned, [], 'one crash never poisons');
  r.advance(120_000);
  // The peer restarted; a DIFFERENT account sends the same input (no single session to blame).
  r.from('trudy', () => r.peer.sendEvent('PlayerAppearance', bad as never));
  r.from('alice', () => r.peer.sendEvent('PlayerCellChange', { cell: '-2,-9' } as never));
  r.advance(15_000); // alice's honest message is no longer in flight
  r.from('trudy', () => r.peer.sendEvent('PlayerAppearance', bad as never));
  const second = r.q.onCrash('world');
  assert.deepEqual(second.poisoned, [eventSignature('PlayerAppearance', bad)]);
  assert.deepEqual(second.quarantine, [], 'no single account reached two strikes: the signature is what repeats');
  const got = (r.peer as unknown as { got: string[] }).got;
  const before = got.length, n0 = await poisonCount('observe');
  r.advance(60_000);
  r.from('eve', () => r.peer.sendEvent('PlayerAppearance', bad as never));
  assert.equal(got.length, before + 1, 'observe: still forwarded');
  assert.equal(await poisonCount('observe'), n0 + 1, 'and counted');
  r.from('eve', () => r.peer.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01' } as never));
  assert.equal(await poisonCount('observe'), n0 + 1, 'an honest appearance is not poison');
  r.peer.sendEvent('PlayerAppearance', bad as never); // server-originated: never matched, never dropped
  assert.equal(got.length, before + 3);
});

test('OT3-391: enforce never forwards a poison signature again, until it expires; off keeps none', async () => {
  const r = rig(true, 'enforce');
  const bad = { cell: 'Poison Cell, Upper' };
  for (const who of ['m1', 'm2']) {
    r.from(who, () => r.peer.sendEvent('PlayerCellChange', bad as never));
    r.q.onCrash('world');
    r.advance(60_000);
  }
  assert.deepEqual(r.q.poisoned(), [eventSignature('PlayerCellChange', bad)]);
  const got = (r.peer as unknown as { got: string[] }).got;
  const before = got.length, n0 = await poisonCount('enforce');
  r.from('m3', () => r.peer.sendEvent('PlayerCellChange', bad as never));
  assert.equal(got.length, before, 'enforce: dropped, the peer never sees it');
  assert.equal(await poisonCount('enforce'), n0 + 1);
  assert.equal(r.q.ring('world').length, 0, 'a dropped send is not in flight either');
  r.from('m3', () => r.peer.sendEvent('PlayerCellChange', { cell: 'Balmora' } as never));
  assert.equal(got.length, before + 1, 'another cell goes through');
  r.advance(3600_000);
  r.from('m3', () => r.peer.sendEvent('PlayerCellChange', bad as never));
  assert.equal(got.length, before + 2, 'past poisonTtlMs it is forwarded again');
  assert.deepEqual(r.q.poisoned(), []);

  const off = rig(true, 'off');
  for (let i = 0; i < 3; i++) { off.from('m' + i, () => off.peer.sendEvent('PlayerCellChange', bad as never)); assert.deepEqual(off.q.onCrash('world').poisoned, []); }
  assert.equal(off.q.ring('world').length, 0);
});
