// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-386: a pickpocket take (ContainerOpRequest `pick`) is rolled by the cell's holder, and a
// quest item lifted from a live NPC's shared row is taken once per character.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PickpocketRolls } from '../src/core/pickpocket';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { Player } from '../src/core/players';
import type { LTable } from '../src/proto/lser';

const PEER_PASS = 'peer-secret-1';
const NPC = { __refnum: { index: 91, contentFile: 0 } };

function fakePlayer(id: number, system: boolean, sent: { name: string; body: Record<string, unknown> }[] = []): Player {
  return {
    id, system, name: system ? 'peer' : `p${id}`, charId: system ? '' : `c${id}`,
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => { sent.push({ name, body }); } },
  } as unknown as Player;
}
const verdict = (o: Record<string, unknown>): LTable => new Map(Object.entries(o)) as LTable;

test('PickpocketRolls: asks the holder, takes only the holder\'s answer, times out to unrolled', async () => {
  const sent: { name: string; body: Record<string, unknown> }[] = [];
  const holder = fakePlayer(1, true, sent);
  const other = fakePlayer(3, true);
  const thief = fakePlayer(2, false);
  const timers: (() => void)[] = [];
  const rolls = new PickpocketRolls({
    holderOf: () => 1,
    player: (id) => (id === 1 ? holder : id === 3 ? other : undefined),
    schedule: (fn) => { timers.push(fn); return { cancel: () => {} }; },
  });
  const ref = { kind: 'ref' as const, index: 91, contentFile: 0, key: 'r:0:91' };
  const p = rolls.roll(thief, ref, '0,0', 'ring_x', 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.name, 'PickpocketRoll');
  assert.equal(sent[0]!.body.by, 2);
  assert.equal(sent[0]!.body.itemId, 'ring_x');
  const rollId = sent[0]!.body.rollId as number;
  assert.equal(rolls.onVerdict(other, verdict({ rollId, detected: false })), false, 'another peer cannot answer');
  assert.equal(rolls.onVerdict(thief, verdict({ rollId, detected: false })), false, 'nor the thief');
  assert.equal(rolls.onVerdict(holder, verdict({ rollId, detected: true, chance: 40 })), true);
  assert.equal(await p, 'detected');
  assert.equal(rolls.pendingCount, 0);

  const q = rolls.roll(thief, ref, '0,0', 'ring_x', 1);
  timers[1]!(); // the holder never answers
  assert.equal(await q, 'unrolled');
  assert.equal(rolls.onVerdict(holder, verdict({ rollId: sent[1]!.body.rollId, detected: true })), false, 'a late answer is ignored');

  const u = rolls.roll(thief, ref, '0,0', 'ring_x', 1);
  rolls.onVerdict(holder, verdict({ rollId: sent[2]!.body.rollId, unrolled: true, why: 'no-actor' }));
  assert.equal(await u, 'unrolled');

  const none = new PickpocketRolls({ holderOf: () => undefined, player: () => undefined });
  assert.equal(await none.roll(thief, ref, '0,0', 'ring_x', 1), 'unrolled', 'no holder: the take is not held up');
  rolls.mode = 'off';
  assert.equal(await rolls.roll(thief, ref, '0,0', 'ring_x', 1), 'unrolled');
  assert.equal(sent.length, 3, 'off asks nobody');
});

async function world(t: test.TestContext, mode: 'observe' | 'enforce') {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, pickpocketCheck: mode } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    return c;
  };
  const a = await join('Alice');
  const b = await join('Bob');
  // The NPC's row: a live actor's inventory with its purse (a shared row, like a merchant's).
  // The holder seeds it (a human's first open of a held cell's ref waits for the holder's seed).
  peer.sendEvent('ContainerOpen', { ref: NPC, cellKey: '0,0', gold: 20,
    contents: [{ id: 'dwemer puzzle box', n: 1 }, { id: 'iron_dagger', n: 3 }] });
  await new Promise((r) => setTimeout(r, 200));
  return { peer, a, b };
}

let opSeq = 100;
async function lift(c: TestClient, itemId: string, pick = true): Promise<{ ok: boolean; reason?: string }> {
  const opId = ++opSeq;
  c.sendEvent('ContainerOpRequest', { ref: NPC, cellKey: '0,0', opId, op: 'take', itemId, n: 1, ...(pick ? { pick: true } : {}) });
  return (await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
}

test('observe: the take goes through and the holder is asked; a quest item is lifted once per character', async (t) => {
  const { peer, a, b } = await world(t, 'observe');
  const asked = peer.waitEvent('PickpocketRoll');
  { const r0 = await lift(a, 'dwemer puzzle box'); assert.equal(r0.ok, true, 'the first lift is Alice\'s copy: ' + r0.reason); }
  const roll = (await asked).value as { by: number; itemId: string; rollId: number; cellKey: string };
  assert.equal(roll.itemId, 'dwemer puzzle box');
  assert.equal(roll.cellKey, '0,0');
  peer.sendEvent('PickpocketVerdict', { rollId: roll.rollId, detected: true, chance: 30 }); // counted only

  const again = await lift(a, 'dwemer puzzle box');
  assert.deepEqual([again.ok, again.reason], [false, 'taken'], 'the same character cannot lift the same quest item again');
  assert.equal((await lift(b, 'dwemer puzzle box')).ok, true, 'Bob still gets his own copy (OT3-410)');
  assert.equal((await lift(a, 'dwemer puzzle box', false)).ok, true, 'a repeat outside a pickpocket (a merchant) is only counted');
  assert.equal((await lift(a, 'iron_dagger')).ok, true, 'ordinary items are not ledgered');
});

test('enforce: a take the holder\'s roll detects is refused, a clear one lands', async (t) => {
  const { peer, a } = await world(t, 'enforce');
  const asked = peer.waitEvent('PickpocketRoll');
  const opId = ++opSeq;
  a.sendEvent('ContainerOpRequest', { ref: NPC, cellKey: '0,0', opId, op: 'take', itemId: 'iron_dagger', n: 1, pick: true });
  const roll = (await asked).value as { rollId: number };
  peer.sendEvent('PickpocketVerdict', { rollId: roll.rollId, detected: true, chance: 10 });
  const r = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
  assert.deepEqual([r.ok, r.reason], [false, 'detected']);

  const asked2 = peer.waitEvent('PickpocketRoll');
  const opId2 = ++opSeq;
  a.sendEvent('ContainerOpRequest', { ref: NPC, cellKey: '0,0', opId: opId2, op: 'take', itemId: 'iron_dagger', n: 1, pick: true });
  peer.sendEvent('PickpocketVerdict', { rollId: ((await asked2).value as { rollId: number }).rollId, detected: false, chance: 70 });
  const r2 = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId2)).value as { ok: boolean };
  assert.equal(r2.ok, true);
  // A take not marked as a pickpocket is not held up for a roll.
  assert.equal((await lift(a, 'iron_dagger', false)).ok, true);
});
