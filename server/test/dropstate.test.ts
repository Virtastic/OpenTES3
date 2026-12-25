// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-965: a human's drop holds what the server's record of that stack holds, never just the
// dropper's word. A forged soul on a dropped empty gem used to reach the world object, and
// through OT3-961's picked-soul credit the picker's record: a soul the declaration path never
// takes was laundered through the world.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { dropStateOf } from '../src/core/dropstate';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const GEM = 'misc_soulgem_common';

// ------------------------------------------------------------------------------ the rule

test('dropStateOf: with no record to judge by the bounded claim stands, clamped to the maximum', () => {
  const r = dropStateOf({ claim: { soul: 'golden saint', condition: 900, charge: 12 }, bucket: undefined, recorded: false, max: { h: 400 } });
  assert.deepEqual(r.state, { soul: 'golden saint', condition: 400, charge: 12 });
  assert.equal(r.source, 'claim');
  assert.equal(r.forgedSoul, undefined);
});

test('dropStateOf: a soul the record does not hold never reaches the world', () => {
  const r = dropStateOf({ claim: { soul: 'golden saint' }, bucket: [{ n: 1 }], recorded: true });
  assert.deepEqual(r.state, {});
  assert.equal(r.forgedSoul, 'golden saint');
  assert.equal(r.stack, 0, 'it came out of the empty stack');
  assert.deepEqual(dropStateOf({ claim: { soul: 'golden saint' }, bucket: undefined, recorded: true }).state, {}, 'nor when no stack holds any state');
  // ...nor another stack's soul: a gem of the same record holding a different soul is not this one.
  assert.deepEqual(dropStateOf({ claim: { soul: 'golden saint' }, bucket: [{ n: 1, soul: 'scamp' }], recorded: true }).state, {});
});

test('dropStateOf: a recorded soul, a picked-up soul, and the matching stack', () => {
  const two = [{ n: 1, soul: 'scamp' }, { n: 1 }];
  const r = dropStateOf({ claim: { soul: 'Scamp' }, bucket: two, recorded: true });
  assert.deepEqual(r.state, { soul: 'scamp' });
  assert.equal(r.stack, 0, 'the filled gem is the one that left');
  assert.equal(dropStateOf({ claim: {}, bucket: two, recorded: true }).stack, 1, 'an empty drop is the empty gem');
  assert.deepEqual(dropStateOf({ claim: {}, bucket: [{ n: 1, soul: 'scamp' }], recorded: true }).state, {},
    'a claim never empties a recorded soul into the world either way: no soul claimed, none placed');
  let spent = 0;
  const p = dropStateOf({ claim: { soul: 'scamp' }, bucket: undefined, recorded: true, pickedSoul: (s) => (s === 'scamp' ? (spent++, true) : false) });
  assert.deepEqual(p.state, { soul: 'scamp' });
  assert.equal(p.source, 'picked');
  assert.equal(spent, 1, 'the credit is spent');
});

test('dropStateOf: wear is the record\'s, a repair on a cause and a spend the client\'s, all clamped', () => {
  const worn = [{ n: 1, condition: 900 }, { n: 1, condition: 37 }];
  assert.deepEqual(dropStateOf({ claim: {}, bucket: [{ n: 1, condition: 37 }], recorded: true }).state, { condition: 37 },
    'wear left out of the claim is still worn');
  assert.deepEqual(dropStateOf({ claim: { condition: 20 }, bucket: [{ n: 1, condition: 37 }], recorded: true }).state, { condition: 37 },
    'a lower claim is the peer\'s wear question, not the client\'s');
  assert.deepEqual(dropStateOf({ claim: { condition: 50 }, bucket: [{ n: 1, condition: 37 }], recorded: true, max: { h: 40 },
    causes: { repairs: Infinity, naturalCharge: 0 } }).state, { condition: 40 }, 'a repair on a cause (a smith) stands, up to the maximum');
  assert.equal(dropStateOf({ claim: { condition: 37 }, bucket: worn, recorded: true }).stack, 1, 'the nearest stack');
  assert.deepEqual(dropStateOf({ claim: { charge: 40 }, bucket: [{ n: 1, charge: 120 }], recorded: true }).state, { charge: 40 });
  assert.deepEqual(dropStateOf({ claim: {}, bucket: [{ n: 1, charge: 40 }], recorded: true }).state, { charge: 40 });
  assert.deepEqual(dropStateOf({ claim: { condition: 5 }, bucket: [{ n: 1, condition: 30, own: true }], recorded: true }).state, { condition: 5 },
    'an own-wear record (lockpick) wears on the client');
});

// ----------------------------------------------------------------------- end to end

async function world(t: { after(fn: () => unknown): void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, metrics: { enabled: true, token: 'tok' } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew('Dropper');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const charId = server.roster.get(a.playerId)!.charId;
  const scrape = async (result: string): Promise<number> => {
    const text = await (await fetch(`http://127.0.0.1:${server.port}/metrics`, { headers: { authorization: 'Bearer tok' } })).text();
    const m = new RegExp(`opentes3_drop_states_total\\{result="${result}"\\}\\s+(\\d+)`).exec(text);
    return m ? Number(m[1]) : 0;
  };
  return { server, peer, a, charId, scrape };
}

type States = Record<string, { n?: number; condition?: number; charge?: number; soul?: string }[]>;

/** A declares its pack, then the peer reports the avatar's states for it (fresh for 5 s). */
async function holding(peer: TestClient, a: TestClient, items: { id: string; n: number }[], reported: States): Promise<void> {
  a.sendEvent('PlayerInventory', { items });
  await new Promise((r) => setTimeout(r, 150));
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: reported }] });
  await a.waitEvent('SelfItemStates');
}

let temp = 0;
async function drop(a: TestClient, recordId: string, state: { condition?: number; charge?: number; soul?: string }) {
  const tempId = ++temp;
  a.sendEvent('ObjectSpawnRequest', { tempId, recordId, cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1, fromInventory: true, state });
  const ack = (await a.waitEvent('ObjectSpawnAck', (v) => (v as { tempId?: number }).tempId === tempId)).value as { netId: number };
  const placed = (await a.waitEvent('ObjectPlace', (v) => (v as { netId?: number }).netId === ack.netId)).value as { netId: number; state?: Record<string, unknown> };
  return placed;
}

let op = 0;
async function pickUp(a: TestClient, netId: number): Promise<void> {
  const opId = ++op;
  a.sendEvent('ObjectTakeRequest', { opId, net: netId, cellKey: '0,0' });
  const took = (await a.waitEvent('ObjectTakeResult', (v) => (v as { opId?: number }).opId === opId)).value as { ok: boolean; reason?: string };
  assert.equal(took.ok, true, `the take was refused: ${took.reason}`);
}

/** A's next declaration claims `claim`; what the record (and so the avatar) holds for `recordId`. */
async function declared(server: RunningServer, peer: TestClient, a: TestClient, items: { id: string; n: number }[], claim: States, recordId: string) {
  server.roster.get(a.playerId)!.sheetSentAt = 0; // finding 2030: the sheet of the minute is due, so an unchanged pack goes too
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items, itemStates: claim });
  const st = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  return (st.value as { itemStates?: States }).itemStates?.[recordId];
}

test('an empty gem dropped with a forged soul is placed empty, picked up empty, and counted (OT3-965)', async (t) => {
  const { server, peer, a, scrape } = await world(t);
  await holding(peer, a, [{ id: GEM, n: 1 }], { [GEM]: [{ n: 1 }] });
  const forgedBefore = await scrape('forged_soul');
  const placed = await drop(a, GEM, { soul: 'golden saint' });
  assert.equal(placed.state?.['soul'], undefined, 'the placement holds no soul the record does not');
  assert.equal(await scrape('forged_soul'), forgedBefore + 1, 'the forged claim is counted');
  // Picked straight back up and declared filled: no credit was handed out, so the record stays empty.
  await pickUp(a, placed.netId);
  assert.equal((await declared(server, peer, a, [{ id: GEM, n: 1 }], { [GEM]: [{ n: 1, soul: 'golden saint' }] }, GEM))?.[0]?.soul, undefined,
    'the laundered soul does not reach the record');
});

test('an honestly filled gem keeps its soul through a drop and a pickup, and the pack keeps the right gem (OT3-965)', async (t) => {
  const { server, peer, a, charId } = await world(t);
  // Two gems: the filled one first, an empty one behind it (the debit takes states from the tail).
  await holding(peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1, soul: 'scamp' }, { n: 1 }] });
  const placed = await drop(a, GEM, { soul: 'scamp' });
  assert.equal(placed.state?.['soul'], 'scamp', 'the recorded soul rides the placement');
  const left = server.playerStore.getCached(charId)?.itemStates?.[GEM];
  assert.deepEqual(left?.map((s) => s.soul), [undefined],
    'the gem left in the pack is the empty one (the tail pop used to take the empty gem\'s entry: the soul was then on the ground and in the pack)');
  await pickUp(a, placed.netId);
  assert.deepEqual((await declared(server, peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1 }, { n: 1, soul: 'scamp' }] }, GEM))?.map((s) => s.soul),
    [undefined, 'scamp'], 'picked back up, the soul reaches the record again');
});

test('a part-charged enchanted item and a worn weapon keep their state through a drop and a pickup (OT3-965)', async (t) => {
  const { peer, a } = await world(t);
  const items = [{ id: 'iron_longsword', n: 1 }, { id: 'expensive_ring_01', n: 1 }];
  await holding(peer, a, items, { iron_longsword: [{ n: 1, condition: 37 }], expensive_ring_01: [{ n: 1, charge: 40 }] });
  const ring = await drop(a, 'expensive_ring_01', { charge: 40 });
  assert.equal(ring.state?.['charge'], 40, 'the part-charged item is placed part-charged');
  // The wear left out of the claim (a full-condition sword on the ground) is still the record's.
  const sword = await drop(a, 'iron_longsword', {});
  assert.equal(sword.state?.['condition'], 37, 'a worn weapon is placed worn, whatever the claim leaves out');
  await pickUp(a, ring.netId);
  await pickUp(a, sword.netId);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items, itemStates: { iron_longsword: [{ n: 1, condition: 37 }], expensive_ring_01: [{ n: 1, charge: 40 }] } });
  const st = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  const got = (st.value as { itemStates?: States }).itemStates;
  assert.equal(got?.['expensive_ring_01']?.[0]?.charge, 40);
  assert.equal(got?.['iron_longsword']?.[0]?.condition, 37);
});
