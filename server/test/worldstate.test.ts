// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M3: refKey forms, spawn ack/place ordering, cell-scoped fan-out, tombstones,
// container first-open capture + transactional conservation, WorldCellState on
// entry/resync, doc persistence + netId continuity across restart.

import test from 'node:test';
import assert from 'node:assert/strict';
import { contentRefKey, netRefKey, parseRefKey } from '../src/proto/ref';
import { CellStore, MAX_KEYS_PER_CELL, emptyCellDoc } from '../src/persist/cellstore';
import { cellStateBody, CELL_STATE_NODE_BUDGET, bystanderView } from '../src/core/worldstate';
import { jsToL, lserEncode, lserDecode, lserNodeCount, LSER_MAX_NODES } from '../src/proto/lser';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CONT_REF = { __refnum: { index: 77, contentFile: 0 } };
const CONT_KEY = 'c:77:0';

test('refKey forms round-trip', () => {
  assert.equal(contentRefKey(123, -1), 'c:123:-1');
  assert.equal(netRefKey(42), 'n:42');
  assert.deepEqual(parseRefKey('c:123:-1'), { kind: 'ref', index: 123, contentFile: -1, key: 'c:123:-1' });
  assert.deepEqual(parseRefKey('n:42'), { kind: 'net', netId: 42, key: 'n:42' });
  assert.equal(parseRefKey('x:1'), null);
  assert.equal(parseRefKey('n:-1'), null);
});

test('world objects and containers end to end', async (t) => {
  const dataDir = tmpDataDir();
  let server: RunningServer = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());

  const a = await TestClient.connect(server.port);
  const { playerId: aId } = await a.joinAsNew('Alice');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  await a.waitEvent('WorldCellState'); // entry always yields the (empty) delta doc

  const b = await TestClient.connect(server.port);
  await b.joinAsNew('Bob');
  await b.waitEvent('PlayerList');
  b.sendCellChange('9,9', 0, 0, 0); // far from Alice
  await b.waitEvent('PlayerCellChange');
  const bEmpty = await b.waitEvent('WorldCellState');
  assert.equal((bEmpty.value as { cellKey: string }).cellKey, '9,9');
  assert.deepEqual((bEmpty.value as { placed: unknown }).placed, []); // untouched cell -> empty doc, still sent

  let barrelNetId = 0;

  await t.test('spawn: Ack precedes Place for the requester; far player sees neither', async () => {
    a.sendEvent('ObjectSpawnRequest', { tempId: 7, recordId: 'barrel_01', cellKey: '0,0', x: 10, y: 20, z: 30, rotZ: 1.5, count: 1 });
    const ack = await a.waitEvent('ObjectSpawnAck');
    const place = await a.waitEvent('ObjectPlace');
    assert.equal((ack.value as { tempId: number }).tempId, 7);
    barrelNetId = (ack.value as { netId: number }).netId;
    assert.ok(barrelNetId >= 1);
    assert.deepEqual(place.value, { netId: barrelNetId, recordId: 'barrel_01', cellKey: '0,0', x: 10, y: 20, z: 30, rotZ: 1.5, count: 1, byId: aId });
    assert.ok(ack.seq < place.seq, 'Ack must be sent before Place on the requester socket');
    // Fence Bob's socket: chat is enqueued after any would-be Place.
    a.sendEvent('ChatSend', { text: 'spawn-fence' });
    await b.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'spawn-fence');
    assert.equal(b.inbox.events.filter((e) => e.name === 'ObjectPlace').length, 0);
  });

  // REACH. The actor family checks holder+epoch; this family checked nothing at all, so any
  // authed client could delete/move/lock/unlock any object in any cell in the world, from
  // anywhere, persisted — ObjectDelete writes a permanent tombstone. Proximity is the rule
  // now: you may edit what you could see.
  await t.test('an object op on a far-away cell is refused, not persisted', async () => {
    const far = 'a-cell-nobody-is-in';
    const ref = { __refnum: { index: 900, contentFile: 0 } };
    a.sendEvent('ObjectLock', { ref, cellKey: far, lockLevel: 90 });
    a.sendEvent('ObjectDelete', { ref, cellKey: far });
    // Fence on a cell we ARE in: once this round-trips, the far ops have been processed too.
    // An unlock of her own drop (H3: hers to lock and unlock for all; OT3-576: any other human
    // unlock without `hand` is her own and relays nothing).
    a.sendEvent('ObjectLock', { net: barrelNetId, cellKey: '0,0' });
    await a.waitEvent('ObjectLock');

    // THE DOC is the evidence, not the inbox: the relay is already cell-scoped, so nobody
    // sees a far-cell op either way — what made this dangerous was that it PERSISTED, and
    // ObjectDelete's tombstone is permanent.
    await server.flush(); // write-behind store: without this the read below is vacuous
    const store = new CellStore(dataDir);
    // Control: the NEAR lock must be visible through this same read, or the assertions below
    // prove nothing about the far one (a lazy flush would make both look empty).
    assert.equal(Object.keys((await store.get('0,0')).locks).length > 0, true,
      'the in-reach lock is not visible through this read — the far-cell assertions are vacuous');
    const doc = await store.get(far);
    assert.deepEqual(doc.locks, {}, 'an out-of-reach lock was persisted');
    assert.deepEqual(doc.deleted, [], 'an out-of-reach delete wrote a permanent tombstone');
  });

  await t.test('move/lock/door relay cell-scoped with sender id and land in the doc', async () => {
    const doorRef = { __refnum: { index: 500, contentFile: 2 } };
    a.sendEvent('ObjectMove', { ref: { __refnum: { index: 123, contentFile: 0 } }, cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0.5 });
    const mv = await a.waitEvent('ObjectMove');
    assert.deepEqual(mv.value, { ref: { __refnum: { index: 123, contentFile: 0 } }, cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0.5, byId: aId });
    a.sendEvent('ObjectLock', { net: barrelNetId, cellKey: '0,0', lockLevel: 50 }); // her own drop
    assert.equal(((await a.waitEvent('ObjectLock')).value as { lockLevel: number }).lockLevel, 50);
    // nil = unlocked. OT3-576: no `hand` from a human: her own unlock, relayed to nobody (the
    // DoorState below, same lane, is the fence); her cell state still shows it open.
    a.sendEvent('ObjectLock', { ref: { __refnum: { index: 201, contentFile: 0 } }, cellKey: '0,0' });
    a.sendEvent('DoorState', { ref: doorRef, cellKey: '0,0', open: true });
    assert.deepEqual((await a.waitEvent('DoorState')).value, { ref: doorRef, cellKey: '0,0', open: true, byId: aId });

    a.inbox.events.length = 0; // entry sent the 3x3's records; only the answer to THIS request counts
    a.sendEvent('ResyncRequest', { cellKey: '0,0' });
    const state = (await a.waitEvent('WorldCellState')).value as {
      moved: Record<string, unknown>; locks: Record<string, unknown>; doors: Record<string, boolean>;
    };
    assert.deepEqual(state.moved['c:123:0'], { x: 1, y: 2, z: 3, rotZ: 0.5 });
    assert.deepEqual(state.locks[`n:${barrelNetId}`], { lockLevel: 50 });
    assert.deepEqual(state.locks['c:201:0'], []); // empty table = unlocked (lToJs renders {} as [])
    assert.equal(state.doors['c:500:2'], true);
  });

  await t.test('container: first-open captures canonical, second opener is ignored', async () => {
    a.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [{ id: 'gold_001', n: 500 }, { id: 'ash_yam', n: 5 }] });
    const st = (await a.waitEvent('ContainerState')).value as { items: { id: string; n: number }[]; stateSeq: number };
    assert.deepEqual(st.items, [{ id: 'gold_001', n: 500 }, { id: 'ash_yam', n: 5 }]);
    assert.equal(st.stateSeq, 1);
    // Bob comes adjacent and opens with a DIFFERENT roll: server truth wins.
    b.sendCellChange('0,1', 0, 0, 0);
    await b.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,1');
    b.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [{ id: 'gold_001', n: 99999e9 }] });
    const st2 = (await b.waitEvent('ContainerState')).value as { items: unknown };
    assert.deepEqual(st2.items, [{ id: 'gold_001', n: 500 }, { id: 'ash_yam', n: 5 }]);
  });

  await t.test('container transactions: reject on gone, each character loots its own copy (OT3-82)', async () => {
    a.sendEvent('ContainerOpRequest', { ref: CONT_REF, cellKey: '0,0', opId: 1, op: 'take', itemId: 'gold_001', n: 200 });
    const r1 = (await a.waitEvent('ContainerOpResult')).value as { opId: number; ok: boolean; stateSeq: number };
    assert.deepEqual(r1, { opId: 1, ok: true, stateSeq: 2 });
    const upA = (await a.waitEvent('ContainerUpdate')).value as { delta: { itemId: string; dn: number }; stateSeq: number };
    assert.deepEqual(upA.delta, { itemId: 'gold_001', dn: -200 });

    // Alice's take is hers alone: Bob still sees all 500.
    b.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0' });
    const bView = (await b.waitEvent('ContainerState')).value as { items: { id: string; n: number }[] };
    assert.deepEqual(bView.items, [{ id: 'gold_001', n: 500 }, { id: 'ash_yam', n: 5 }]);
    assert.ok(!b.inbox.events.some((e) => e.name === 'ContainerUpdate'), "another character's take is not relayed");

    // Bob took optimistically and his acquisition diff already credited it (backlog 235).
    b.sendEvent('PlayerItemAcquired', { id: 'gold_001', n: 600 });
    await new Promise((r) => setTimeout(r, 50));
    b.sendEvent('ContainerOpRequest', { ref: CONT_REF, cellKey: '0,0', opId: 2, op: 'take', itemId: 'gold_001', n: 600 }); // only 500 in his copy
    const r2 = (await b.waitEvent('ContainerOpResult')).value as { ok: boolean; reason?: string };
    assert.equal(r2.ok, false);
    assert.equal(r2.reason, 'gone');
    const bob = [...server.roster.inWorld()].find((p) => p.name === 'Bob');
    assert.equal(bob?.pendingAcquired?.get('gold_001'), undefined, 'a refused take must give its credit back');

    b.sendEvent('ContainerOpRequest', { ref: CONT_REF, cellKey: '0,0', opId: 3, op: 'put', itemId: 'iron_dagger', n: 2 });
    assert.equal(((await b.waitEvent('ContainerOpResult')).value as { ok: boolean }).ok, true);
    await b.waitEvent('ContainerUpdate', (v) => (v as { delta: { itemId: string } }).delta.itemId === 'iron_dagger');
    a.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0' });
    const aView = (await a.waitEvent('ContainerState')).value as { items: { id: string; n: number }[] };
    assert.deepEqual(aView.items, [{ id: 'gold_001', n: 300 }, { id: 'ash_yam', n: 5 }], "Bob's put stays in Bob's copy");

    // Unopened container -> nostate.
    b.sendEvent('ContainerOpRequest', { ref: { __refnum: { index: 9999, contentFile: 0 } }, cellKey: '0,0', opId: 4, op: 'take', itemId: 'x', n: 1 });
    assert.equal(((await b.waitEvent('ContainerOpResult')).value as { reason?: string }).reason, 'nostate');
  });

  await t.test('conservation under random interleaved ops from 3 sessions', async () => {
    const c = await TestClient.connect(server.port);
    await c.joinAsNew('Cara');
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,0');

    const clients = [a, b, c];
    const OPS_PER_CLIENT = 30;
    let seed = 1234567;
    const rnd = (m: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % m);
    // Fire pipelined random gold takes/puts; opIds unique per client.
    for (let ci = 0; ci < clients.length; ci++) {
      for (let i = 0; i < OPS_PER_CLIENT; i++) {
        const op = rnd(2) === 0 ? 'take' : 'put';
        clients[ci]!.sendEvent('ContainerOpRequest', {
          ref: CONT_REF, cellKey: '0,0', opId: ci * 1000 + i, op, itemId: 'gold_001', n: 1 + rnd(20),
        });
      }
    }
    let delta = 0;
    let successes = 0;
    for (const client of clients) {
      for (let i = 0; i < OPS_PER_CLIENT; i++) {
        const r = (await client.waitEvent('ContainerOpResult', () => true, 10000)).value as {
          opId: number; ok: boolean;
        };
        if (r.ok && client === a) successes++;
      }
    }
    // Recompute expected from the authoritative update stream instead: a client sees every
    // successful op on ITS OWN copy (OT3-82) as a ContainerUpdate; sum Alice's.
    a.sendEvent('ChatSend', { text: 'cons-fence' });
    await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'cons-fence');
    for (const e of a.inbox.events.filter((x) => x.name === 'ContainerUpdate')) {
      const v = e.value as { delta: { itemId: string; dn: number } };
      if (v.delta.itemId === 'gold_001') delta += v.delta.dn;
    }
    a.inbox.events.length = 0;
    a.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0' }); // nil contents: read canonical
    const final = (await a.waitEvent('ContainerState')).value as { items: { id: string; n: number }[]; stateSeq: number };
    const gold = final.items.find((i) => i.id === 'gold_001')?.n ?? 0;
    assert.equal(gold, 300 + delta, 'her copy must equal prior state plus her update stream');
    assert.ok(successes > 0 && successes <= OPS_PER_CLIENT);
    assert.equal(final.stateSeq, 2 + successes); // her one take before this subtest
    c.close();
    await c.closed;
  });

  // H3: a human deletes or locks only what it dropped. World content leaves through a take and
  // is relocked by the peer; another player's drop is theirs.
  await t.test("a human cannot delete or relock world content or another player's drop", async () => {
    const content = { __refnum: { index: 202, contentFile: 0 } };
    b.sendEvent('ObjectDelete', { ref: content, cellKey: '0,0' });
    b.sendEvent('ObjectLock', { ref: content, cellKey: '0,0', lockLevel: 100 });
    b.sendEvent('ObjectDelete', { net: barrelNetId, cellKey: '0,0' });
    b.sendEvent('ObjectLock', { net: barrelNetId, cellKey: '0,0', lockLevel: 100 });
    // Fence: a door swing in the same lane; once it relays, the four above are done.
    b.sendEvent('DoorState', { ref: { __refnum: { index: 203, contentFile: 0 } }, cellKey: '0,0', open: true });
    await a.waitEvent('DoorState', (v) => (v as { ref?: { __refnum?: { index: number } } }).ref?.__refnum?.index === 203);
    a.inbox.events.length = 0;
    a.sendEvent('ResyncRequest', { cellKey: '0,0' });
    const state = (await a.waitEvent('WorldCellState')).value as {
      placed: { netId: number; byAccount?: string }[]; deleted: string[]; locks: Record<string, unknown>;
    };
    assert.ok(!state.deleted.includes('c:202:0'), 'a human tombstoned world content');
    assert.equal(state.locks['c:202:0'], undefined, 'a human relocked world content');
    const barrel = state.placed.find((p) => p.netId === barrelNetId);
    assert.ok(barrel, "another player deleted Alice's drop");
    assert.equal(barrel.byAccount, undefined, 'the owner leaked to clients');
    assert.deepEqual(state.locks[`n:${barrelNetId}`], { lockLevel: 50 }, "another player relocked Alice's drop");
  });

  await t.test('tombstones: delete of placed removes entry, idempotent re-delete', async () => {
    a.sendEvent('ObjectDelete', { net: barrelNetId, cellKey: '0,0' });
    await a.waitEvent('ObjectDelete', (v) => (v as { net?: number }).net === barrelNetId);
    a.inbox.events.length = 0;
    a.sendEvent('ObjectDelete', { net: barrelNetId, cellKey: '0,0' }); // again: a no-op (finding 650: said to nobody)
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(a.inbox.events.some((e) => e.name === 'ObjectDelete'), false);
    a.inbox.events.length = 0; // entry sent the 3x3's records; only the answer to THIS request counts
    a.sendEvent('ResyncRequest', { cellKey: '0,0' });
    const state = (await a.waitEvent('WorldCellState')).value as { placed: unknown[]; deleted: string[] };
    assert.deepEqual(state.placed, []);
    // Backlog 318: a spawned object's truth is `placed`; it takes NO tombstone (summons and
    // levelled spawns were filling the per-cell cap with keys nothing looks up).
    assert.deepEqual(state.deleted.filter((k) => k === `n:${barrelNetId}`), []);
  });

  await t.test('restart: docs persist, netId counter never reuses', async () => {
    a.close();
    b.close();
    await a.closed;
    await b.closed;
    await server.close();
    server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });

    const d = await TestClient.connect(server.port);
    d.hello();
    await d.waitJson('SessionHelloOk');
    d.login('Alice', 'hunter22');
    await d.waitJson('SessionWelcome');
    d.sendJson({ t: 'SessionReady' });
    await d.waitEvent('PlayerList');
    d.sendCellChange('0,0', 0, 0, 0);
    const state = (await d.waitEvent('WorldCellState')).value as {
      deleted: string[]; containers: Record<string, { items: { id: string; n: number }[]; stateSeq: number }>;
    };
    assert.ok(!(`n:${barrelNetId}` in ((state as { placed?: Record<string, unknown> }).placed ?? {})), 'the deletion survived restart');
    assert.ok(state.containers[CONT_KEY], 'container canonical survived restart');
    d.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'crate_01', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1 });
    const ack = (await d.waitEvent('ObjectSpawnAck')).value as { netId: number };
    assert.ok(ack.netId > barrelNetId, `netId ${ack.netId} must never reuse (${barrelNetId} was issued pre-restart)`);
    d.close();
    await d.closed;
  });
});


// A DROP IS THE ITEM, NOT ITS RECORD. A placement carried the record and the count, so a friend
// picked up a pristine, fully charged copy of what was dropped -- a half-charged ring dropped
// and picked up was a free recharge. The dropped item's own state (wear, charge, soul) rides
// the request, the relay and the cell record; garbage in it is dropped, not the placement.
test("a dropped item's wear, charge and soul reach the other client and the cell record", async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const aw = await a.joinAsNew('Dropper');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  // The dropper's record holds that ring's state (OT3-965/968: a placement holds what the record
  // holds for the stack; a soul the record does not hold never reaches the world).
  server.playerStore.update(server.roster.get(aw['playerId'] as number)!.charId, (d) => {
    d.inventory = [{ id: 'ring_of_fire', n: 1 }, { id: 'gold_001', n: 5 }];
    d.itemStates = { ring_of_fire: [{ n: 1, condition: 12, charge: 3.5, soul: 'scamp' }] };
  });
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Friend');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  await b.waitEvent('PlayerCellChange');
  a.sendEvent('ObjectSpawnRequest', {
    tempId: 1, recordId: 'ring_of_fire', cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1,
    state: { condition: 12, charge: 3.5, soul: 'scamp', junk: 'x' },
  });
  const seen = (await b.waitEvent('ObjectPlace')).value as { state?: Record<string, unknown> };
  assert.deepEqual(seen.state, { condition: 12, charge: 3.5, soul: 'scamp' }, 'the state reaches the other client');
  b.inbox.events.length = 0;
  b.sendEvent('ResyncRequest', { cellKey: '0,0' });
  const state = (await b.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { placed: { state?: unknown }[] };
  assert.deepEqual(state.placed[0]?.state, { condition: 12, charge: 3.5, soul: 'scamp' }, 'and the cell record keeps it for a late joiner');
  // Garbage state is dropped; the placement itself is not.
  a.sendEvent('ObjectSpawnRequest', { tempId: 2, recordId: 'gold_001', cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 5, state: { condition: -5, soul: 7 } });
  const plain = (await b.waitEvent('ObjectPlace', (v) => (v as { recordId: string }).recordId === 'gold_001')).value as { state?: unknown };
  assert.equal(plain.state, undefined);
});

// #189: the keyed maps (moved/locks/doors) had no cap. ~11k ObjectMoves from one client, each
// naming a fresh ref, pushed WorldCellState past the LSER node ceiling and every entrant
// thereafter disconnected BAD_PROTO — permanently, because the doc is persisted. A NEW key past
// MAX_KEYS_PER_CELL is refused; an existing key still updates.
test('a cell map at the cap refuses new keys and still updates existing ones', async (t) => {
  const dataDir = tmpDataDir();
  const seed = new CellStore(dataDir);
  const seeded = await seed.get('0,0');
  for (let i = 0; i < MAX_KEYS_PER_CELL; i++) seeded.moved[`c:${i}:5`] = { x: i, y: 0, z: 0, rotZ: 0 };
  seed.markDirty('0,0');
  await seed.close();

  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Mover');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('WorldCellState');

  a.sendEvent('ObjectMove', { ref: { __refnum: { index: 99999, contentFile: 5 } }, cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0 });
  a.sendEvent('ObjectMove', { ref: { __refnum: { index: 1, contentFile: 5 } }, cellKey: '0,0', x: 7, y: 8, z: 9, rotZ: 0 });
  // The second (existing key) relays; the first (new key past the cap) must not have.
  const mv = (await a.waitEvent('ObjectMove')).value as { ref: { __refnum: { index: number } }; x: number };
  assert.equal(mv.ref.__refnum.index, 1);
  assert.equal(mv.x, 7);
  await server.flush();
  const store = new CellStore(dataDir);
  const doc = await store.get('0,0');
  assert.equal(Object.keys(doc.moved).length, MAX_KEYS_PER_CELL, 'the cap held');
  assert.equal(doc.moved['c:99999:5'], undefined);
  assert.equal(doc.moved['c:1:5']?.x, 7, 'an existing key still updates');
  await store.close();
});

// Backlog 213/218: Startup and dialogue scripts toggle refs in cells the player has never
// seen, and the client reports them under the OBJECT's cell. No reach gate for enable/disable;
// both states persist and replay to whoever enters later.
test("a human's far-cell disable persists and replays; a later enable persists and replays too", async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const host = await TestClient.connect(server.port);
  t.after(() => host.close());
  await host.joinAsNew('Host');
  host.sendCellChange('0,0', 0, 0, 0);
  await host.waitEvent('PlayerCellChange');
  const gares = { __refnum: { index: 4242, contentFile: 0 } };
  // Backlog 384: the host has NEVER been through the cave; a quest enable into an unvisited
  // interior is the ordinary case.
  host.sendEvent('ObjectEnabled', { ref: gares, cellKey: 'ilunibi, soul\'s rattle', enabled: false }); // Startup, far away
  await new Promise((r) => setTimeout(r, 200));

  const guest = await TestClient.connect(server.port);
  t.after(() => guest.close());
  await guest.joinAsNew('Guest');
  guest.sendCellChange('ilunibi, soul\'s rattle', 0, 0, 0);
  const first = (await guest.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === 'ilunibi, soul\'s rattle')).value as { disabled: string[]; enabled: string[] };
  assert.deepEqual(first.disabled, ['c:4242:0'], 'the far-cell disable did not persist');
  assert.deepEqual(first.enabled, []);

  // The host's dialogue later enables him -- still from afar, and it must OVERRIDE the disable.
  host.sendEvent('ObjectEnabled', { ref: gares, cellKey: 'ilunibi, soul\'s rattle', enabled: true });
  await guest.waitEvent('ObjectEnabled', (v) => (v as { enabled: boolean }).enabled === true);
  const late = await TestClient.connect(server.port);
  t.after(() => late.close());
  await late.joinAsNew('Late');
  late.sendCellChange('ilunibi, soul\'s rattle', 0, 0, 0);
  const second = (await late.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === 'ilunibi, soul\'s rattle')).value as { disabled: string[]; enabled: string[] };
  assert.deepEqual(second.disabled, [], 'the enable did not undo the persisted disable');
  assert.deepEqual(second.enabled, ['c:4242:0'], 'the enable did not persist as a reveal');
});

// The budget is for cells that would be NEW. The client's Startup toggles refs in dozens of far
// cells on every load, cells the peer's own Startup has already written; charging those spent
// the whole budget in the first second, and a real quest enable into a new far cell was refused
// (dev box, 2026-09-23: object.out_of_reach at session start).
test('far toggles into cells that already have a doc cost nothing; a new far cell still gets through', async (t) => {
  const dataDir = tmpDataDir();
  {
    const seed = new CellStore(dataDir);
    for (let i = 0; i < 70; i++) {
      const doc = await seed.get(`known interior ${i}`);
      (doc.enabled ??= {})['c:1:0'] = false;
      seed.markDirty(`known interior ${i}`);
    }
    await seed.flushAll();
    seed.close();
  }
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const host = await TestClient.connect(server.port);
  t.after(() => host.close());
  await host.joinAsNew('Host');
  host.sendCellChange('0,0', 0, 0, 0);
  await host.waitEvent('PlayerCellChange');
  const ref = { __refnum: { index: 4242, contentFile: 0 } };
  for (let i = 0; i < 35; i++) host.sendEvent('ObjectEnabled', { ref, cellKey: `known interior ${i}`, enabled: true });
  await new Promise((r) => setTimeout(r, 1100));
  for (let i = 35; i < 70; i++) host.sendEvent('ObjectEnabled', { ref, cellKey: `known interior ${i}`, enabled: true });
  await new Promise((r) => setTimeout(r, 1100));
  host.sendEvent('ObjectEnabled', { ref, cellKey: 'a quest cave nobody has seen', enabled: true });
  await new Promise((r) => setTimeout(r, 300));
  await server.flush();
  const store = new CellStore(dataDir);
  t.after(() => store.close());
  assert.equal((await store.get('known interior 69')).enabled?.['c:4242:0'], true, 'a toggle into an existing far cell lands');
  assert.equal((await store.get('a quest cave nobody has seen')).enabled?.['c:4242:0'], true,
    'seventy writes into existing cells must not have spent the new-cell budget');
});

// Backlog 337/384: a far enable creates a cell doc for whatever key it names, so a far exterior
// has to be a real one inside the world; an interior needs no visit, and the per-session
// distinct-cell cap is what bounds the doc count.
test('a far enable persists for a real exterior, is refused past the world bound, and stops at the session cap', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const host = await TestClient.connect(server.port);
  t.after(() => host.close());
  await host.joinAsNew('Host');
  host.sendCellChange('0,0', 0, 0, 0);
  await host.waitEvent('PlayerCellChange');
  const ref = { __refnum: { index: 4242, contentFile: 0 } };
  host.sendEvent('ObjectEnabled', { ref, cellKey: '17,-9', enabled: false });
  host.sendEvent('ObjectEnabled', { ref, cellKey: 'ilunibi, soul\'s rattle', enabled: false }); // never visited
  host.sendEvent('ObjectEnabled', { ref, cellKey: '9999,0', enabled: false }); // outside the world
  // Bursts under the 60 msg/s session bucket, so every enable reaches the cap check.
  for (let i = 0; i < 140; i++) {
    host.sendEvent('ObjectEnabled', { ref, cellKey: `far interior ${i}`, enabled: false });
    if (i % 35 === 34) await new Promise((r) => setTimeout(r, 1100));
  }
  await new Promise((r) => setTimeout(r, 300));
  await server.flush();
  const store = new CellStore(dataDir);
  t.after(() => store.close());
  const stored = store.cellsWithDeltas();
  assert.deepEqual((await store.get('17,-9')).enabled, { 'c:4242:0': false }, 'a legitimate far exterior persists');
  assert.deepEqual((await store.get('ilunibi, soul\'s rattle')).enabled, { 'c:4242:0': false }, 'an unvisited interior persists (384)');
  assert.ok(!stored.includes('9999,0'), 'an exterior past the world bound must not create a doc');
  // 128, not 64: a new game's own Startup names 77 new cells, and a quest enable after it
  // must still have room (prod: "balmora, guild of mages" refused after chargen).
  assert.equal(stored.filter((k) => k.startsWith('far interior ')).length, 128 - 2, 'the 128-per-session cap bounds the doc count');
});

// Backlog 368: a far DISABLE hides a door, an NPC or a quest trigger for every entrant, and it
// persists -- so the grief is bounded without refusing what the content's own scripts do. The
// world-load burst (a Startup that disables a hundred refs) is free; a session that keeps
// streaming disables long past it is capped, and its EARLIER work is untouched. A far ENABLE
// -- the quest reveal -- is never capped, even from the same session in the same breath.
test('a far disable stream is capped past the free burst; far enables never are', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { admin: { dashboardToken: 'far-dash' } } });
  t.after(() => server.close());
  const host = await TestClient.connect(server.port);
  t.after(() => host.close());
  await host.joinAsNew('Host');
  host.sendCellChange('0,0', 0, 0, 0);
  await host.waitEvent('PlayerCellChange');
  const ref = (i: number) => ({ __refnum: { index: 5000 + i, contentFile: 0 } });
  // ONE far cell throughout, so the 128-distinct-cell cap of the test above cannot be what
  // refuses anything here: this is the per-session disable budget alone.
  const cell = "ilunibi, soul's rattle";
  // The free burst: 256 disables (FAR_DISABLE_FREE), sent under the session message bucket.
  for (let i = 0; i < 300; i++) {
    host.sendEvent('ObjectEnabled', { ref: ref(i), cellKey: cell, enabled: false });
    if (i % 30 === 29) await new Promise((r) => setTimeout(r, 550));
  }
  await new Promise((r) => setTimeout(r, 1200)); // clear of the session message bucket
  // ...and the reveal still works from the very same session, capped or not: a player whose
  // quest enables a ref must never be blocked by someone else's grief budget.
  host.sendEvent('ObjectEnabled', { ref: ref(9999), cellKey: cell, enabled: true });
  await new Promise((r) => setTimeout(r, 400));
  await server.flush();
  const store = new CellStore(dataDir);
  t.after(() => store.close());
  const enabled = (await store.get(cell)).enabled ?? {};
  const off = Object.keys(enabled).filter((k) => enabled[k] === false).length;
  assert.ok(off >= 256, `the free burst must land in full, got ${off}`);
  assert.ok(off < 300, `the stream past the burst must be capped, got ${off} of 300`);
  assert.equal(enabled['c:14999:0'], true, 'a far enable was refused by the disable cap');
  const o = await (await fetch(`http://127.0.0.1:${server.port}/admin/api/overview`, { headers: { authorization: 'Bearer far-dash' } })).json() as { players: { account: string; anomalies: Record<string, number> }[] };
  assert.ok((o.players.find((p) => p.account === 'host')?.anomalies.far_disable ?? 0) >= 1, 'the capped disables are recorded for moderation');
});

// Backlog 338: a human's actor spawn is placed beside the asker, a few at a time.
test("a human's actor spawn is refused from afar and past ten bodies", async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const bob = await TestClient.connect(server.port);
  t.after(() => bob.close());
  await bob.joinAsNew('Bob');
  bob.sendCellChange('0,0', 0, 0, 0);
  await bob.waitEvent('PlayerCellChange');
  const req = { tempId: 0, actor: true, recordId: 'dremora_lord', x: 100, y: 200, z: 0, rotZ: 0 };
  bob.sendEvent('ObjectSpawnRequest', { ...req, cellKey: '20,20', count: 1 });
  assert.equal(((await bob.waitEvent('ObjectSpawnRefused')).value as { reason: string }).reason, 'reach');
  bob.sendEvent('ObjectSpawnRequest', { ...req, cellKey: '0,0', count: 11 });
  assert.equal(((await bob.waitEvent('ObjectSpawnRefused')).value as { reason: string }).reason, 'reach');
  bob.sendEvent('ObjectSpawnRequest', { ...req, cellKey: '1,1', count: 10 }); // a neighbour cell, ten bodies: fine
  const spawn = (await bob.waitEvent('QuestSpawn')).value as { count: number };
  assert.equal(spawn.count, 10);
});

// Backlog 344: a 70-stack corpse (a merchant, a rich chest) is a container, not a hoard.
test('a first open of 70 stacks becomes canonical', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Looter');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  const contents = Array.from({ length: 70 }, (_, i) => ({ id: `misc_item_${i}`, n: 1 }));
  a.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents });
  const st = (await a.waitEvent('ContainerState')).value as { items: unknown[] };
  assert.equal(st.items.length, 70, 'the 70-stack container is canonical');
});

// 1.7.15: Fargoth's stump. Opened empty before lookoutScript AddItems the gold and pick on the
// walking client only; that untouched [] must neither ride the cell state (it wiped the script's
// items on entry) nor win the next open (it wiped them again).
test('an untouched empty first open is re-seeded by the next open and not sent on entry', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Stump');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  a.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [] });
  assert.deepEqual(((await a.waitEvent('ContainerState')).value as { items: unknown }).items, []);
  a.inbox.events.length = 0;
  a.sendEvent('ResyncRequest', { cellKey: '0,0' });
  const state = (await a.waitEvent('WorldCellState')).value as { containers: Record<string, unknown> };
  assert.equal(state.containers['c:77:0'], undefined, 'an unseeded [] is not pushed over the cell');
  const stash = [{ id: 'gold_001', n: 300 }, { id: 'pick_journeyman_01', n: 1 }];
  a.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: stash });
  const st = (await a.waitEvent('ContainerState')).value as { items: unknown; stateSeq: number };
  assert.deepEqual(st.items, stash);
  assert.equal(st.stateSeq, 2);
  // Seeded now: a later differing open is ignored again.
  a.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [] });
  assert.deepEqual(((await a.waitEvent('ContainerState')).value as { items: unknown }).items, stash);
});

// Backlog 345: the trim drops loose litter before the net actors the holder still streams.
test('a trimmed cell state keeps its actors and sheds loose placed objects first', () => {
  const doc = emptyCellDoc();
  for (let i = 0; i < MAX_KEYS_PER_CELL; i++) {
    doc.placed[`n:${i}`] = { netId: i, recordId: 'misc_com_bottle_01', cellKey: '0,0', x: i, y: 0, z: 0, rotZ: 0, count: 1, byId: 1, state: { condition: 3 } };
    doc.deleted.push(`c:${i}:0`);
    doc.moved[`c:${i}:1`] = { x: i, y: 1, z: 2, rotZ: 3 };
    doc.locks[`c:${i}:2`] = i % 2 ? 50 : null;
    doc.doors[`c:${i}:3`] = true;
    doc.containers[`c:${i}:4`] = { stateSeq: 1, items: Array.from({ length: 32 }, (_, j) => ({ id: `item_${j}`, n: 1 })) };
    (doc.memberVars ??= {})[`c:${i}:5`] = { state: 1 };
  }
  // The newest placed entries are the actors.
  for (let i = 0; i < 20; i++) {
    doc.placed[`n:${9000 + i}`] = { netId: 9000 + i, recordId: 'cliff racer', cellKey: '0,0', x: i, y: 0, z: 0, rotZ: 0, count: 1, byId: 2, actor: true };
  }
  const body = cellStateBody('0,0', doc, [], true);
  assert.ok(lserNodeCount(body) <= CELL_STATE_NODE_BUDGET);
  const placed = body['placed'] as { netId: number; actor?: boolean }[];
  assert.ok(placed.length < MAX_KEYS_PER_CELL + 20, 'something was trimmed');
  assert.equal(placed.filter((p) => p.actor === true).length, 20, 'every actor survived the trim');
  assert.equal(body['actorsComplete'], false, 'a trimmed placed list cannot prove an actor is gone');
});

// A client drops named-actor copies the full list lacks (orphans after a peer restart).
test('an untrimmed cell state says its actor list is complete', () => {
  const doc = emptyCellDoc();
  doc.placed['n:7'] = { netId: 7, recordId: 'nix-hound', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1, byId: 2, actor: true };
  assert.equal(cellStateBody('0,0', doc, [], true)['actorsComplete'], true);
});

// Backlog 214: a client's PlaceAtPC actor is the HOLDER's to spawn (the client's engine
// declined to build a statue). Forwarded as QuestSpawn with its spot; rate-capped per player.
test("a human's actor spawn request is forwarded to the holder; the 11th in a minute is refused", async (t) => {
  const PEER_PASS = 'peer-secret-1';
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  const bob = await TestClient.connect(server.port);
  t.after(() => bob.close());
  const { playerId: bobId } = await bob.joinAsNew('Bob');
  bob.sendCellChange('0,0', 0, 0, 0);
  await bob.waitEvent('PlayerCellChange');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');

  const req ={ tempId: 0, actor: true, recordId: 'dreamer_01', cellKey: '0,0', x: 100, y: 200, z: 0, rotZ: 0, count: 2 };
  bob.sendEvent('ObjectSpawnRequest', req);
  const spawn = (await peer.waitEvent('QuestSpawn')).value as Record<string, unknown>;
  assert.equal(spawn['recordId'], 'dreamer_01');
  assert.equal(spawn['x'], 100);
  assert.equal(spawn['count'], 2);
  assert.equal(spawn['forId'], bobId);
  assert.equal(bob.inbox.events.filter((e) => e.name === 'ObjectPlace').length, 0, 'the server placed the actor itself');

  for (let i = 0; i < 9; i++) bob.sendEvent('ObjectSpawnRequest', req);
  bob.sendEvent('ObjectSpawnRequest', req); // the 11th
  const refused = (await bob.waitEvent('ObjectSpawnRefused')).value as { reason: string };
  assert.equal(refused.reason, 'rate');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'QuestSpawn').length, 9, 'the cap did not hold'); // 10 forwarded, the first consumed above
});

// OT3-109: three clients in one cell run the same local script. Its PlaceAtPC and its Disable
// arrive three times; the world gets one spawn and one toggle.
// (OT3-278: with [sharing] privateScriptSpawns, the default, each character gets its own:
// privatespawn.test.ts. This is the shared rule.)
test('the same script effect from three clients in a cell applies once (privateScriptSpawns off)', async (t) => {
  const PEER_PASS = 'peer-secret-1';
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, sharing: { privateScriptSpawns: false } } as never,
  });
  t.after(() => server.close());
  const clients: TestClient[] = [];
  for (const name of ['Ann', 'Ben', 'Cal']) {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    clients.push(c);
  }
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');

  const ref = { __refnum: { index: 7109, contentFile: 0 } };
  clients.forEach((c, i) => {
    c.sendEvent('ObjectSpawnRequest', { tempId: 0, actor: true, recordId: 'dremora_lord', cellKey: '0,0',
      x: 100 * i, y: 0, z: 0, rotZ: 0, count: 1 });
    c.sendEvent('ObjectEnabled', { ref, cellKey: '0,0', enabled: false });
  });
  await peer.waitEvent('QuestSpawn');
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'QuestSpawn').length, 0, 'one spawn, not three');
  // OT3-166: the peer holds 0,0, so no client toggle of a content ref lands at all; its own
  // script makes the change. (In a cell nobody simulates the first of the three would land.)
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ObjectEnabled').length, 0, 'client toggles in a peer-held cell are refused');
});

// Backlog 216: a PositionCell from a player-gated script moved a puppet on one client; the
// holder is told and moves the real actor.
test('ActorAI kind position from a non-holder reaches the holder', async (t) => {
  const PEER_PASS = 'peer-secret-1';
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  const bob = await TestClient.connect(server.port);
  t.after(() => bob.close());
  await bob.joinAsNew('Bob');
  bob.sendCellChange('0,0', 0, 0, 0);
  await bob.waitEvent('PlayerCellChange');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const dagoth = { __refnum: { index: 777, contentFile: 0 } };
  bob.sendEvent('ActorAI', { ref: dagoth, cellKey: '0,0', epoch: 0, position: { cell: 'akulakhan\'s chamber', x: 1, y: 2, z: 3 } });
  // OT3-278 (wire F2): the same op's `move` effect, naming the script, is the claim's cause.
  bob.sendEvent('ScriptEffect', { ref: dagoth, cellKey: '0,0', kind: 'move', args: { x: 1, y: 2, z: 3, cellName: 'akulakhan\'s chamber' }, script: 'lorkhanheart' });
  const got = (await peer.waitEvent('ActorAI', (v) => (v as { position?: unknown }).position !== undefined)).value as { position: Record<string, unknown> };
  assert.deepEqual(got.position, { cell: 'akulakhan\'s chamber', x: 1, y: 2, z: 3 });
  // ...but not from afar.
  peer.inbox.events.length = 0;
  bob.sendCellChange('20,20', 0, 0, 0);
  await bob.waitEvent('PlayerCellChange');
  bob.sendEvent('ActorAI', { ref: dagoth, cellKey: '0,0', epoch: 0, position: { cell: '', x: 1, y: 2, z: 3 } });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI').length, 0, 'a far position claim reached the holder');
});

// A human in 0,0 plus the sim peer holding it (as the ActorAI test above).
async function heldCell(t: { after(fn: () => unknown): void }) {
  const PEER_PASS = 'peer-secret-1';
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const human = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return { c, playerId };
  };
  const { c: bob } = await human('Bob');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number }).epoch;
  return { server, bob, peer, epoch, human };
}
const NPC = { __refnum: { index: 300, contentFile: 0 } };

// OT3-505: the holder's combat memory (`cm`) relays bounded; a talker cannot state it.
test('ActorDisposition cm: bounded from the holder, stripped from a talker (OT3-505)', async (t) => {
  const { bob, peer, epoch, human } = await heldCell(t);
  const { c: alice } = await human('Alice');
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  assert.equal(((await alice.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);

  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 50, ai: { fight: 50, flee: 10, alarm: 100 }, cm: { fh: 9.5, att: true, al: 1, junk: 'x' } });
  const got = (await bob.waitEvent('ActorDisposition')).value as { cm?: Record<string, unknown> };
  assert.deepEqual(got.cm, { fh: 4, att: true, al: false }, 'three bounded fields, nothing else');

  // OT3-1063 (finding 015): `alp`, who the witness is alarmed ABOUT, relays as positive player ids
  // (at most 1024, finding 1876; it was 32); an empty list stays a list (alarmed about nobody, not the shared flag).
  bob.inbox.events.length = 0;
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 52, cm: { fh: 0, att: false, al: true, alp: [7, 0, -3, 2.5, 'x', 9] } });
  assert.deepEqual(((await bob.waitEvent('ActorDisposition')).value as { cm?: unknown }).cm, { fh: 0, att: false, al: true, alp: [7, 9] },
    'the alarmed-about list reaches every client');
  bob.inbox.events.length = 0;
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 53, cm: { fh: 0, att: false, al: true, alp: [] } });
  assert.deepEqual(((await bob.waitEvent('ActorDisposition')).value as { cm?: unknown }).cm, { fh: 0, att: false, al: true, alp: [] });
  bob.inbox.events.length = 0;
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 54, cm: { fh: 0, att: false, al: true, alp: Array.from({ length: 1100 }, (_, i) => i + 1) } });
  assert.equal((((await bob.waitEvent('ActorDisposition')).value as { cm: { alp: number[] } }).cm.alp).length, 1024, 'bounded, but not below a full world (finding 1876)');

  bob.inbox.events.length = 0;
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 51, cm: 'nope' });
  const plain = (await bob.waitEvent('ActorDisposition')).value as { cm?: unknown };
  assert.equal(plain.cm, undefined, 'a malformed cm is dropped, the beat still relays');

  bob.inbox.events.length = 0;
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 60, ai: { fight: 30 }, cm: { fh: 4, att: true, al: true },
    personal: -100, personalFor: 1, own: true }); // OT3-568: a recipient's modifier, forged
  const fromTalker = (await bob.waitEvent('ActorDisposition')).value as Record<string, unknown>;
  assert.deepEqual(fromTalker['ai'], { fight: 30 });
  assert.equal(fromTalker['cm'], undefined, "a talker's cm never reaches another screen");
  for (const k of ['personal', 'personalFor', 'own']) assert.equal(fromTalker[k], undefined, `OT3-568: a talker's ${k} never reaches another screen`);
});

// OT3-356: the holder's AI package (`ap`) relays bounded; a talker cannot state it.
test('ActorDisposition ap: bounded from the holder, stripped from a talker (OT3-356)', async (t) => {
  const { bob, peer, epoch, human } = await heldCell(t);
  const { c: alice } = await human('Alice');
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  assert.equal(((await alice.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 50, ai: { fight: 50, flee: 10, alarm: 100 }, ap: { t: 3, tp: 2, junk: 'x' } });
  assert.deepEqual(((await bob.waitEvent('ActorDisposition')).value as { ap?: unknown }).ap, { t: 3, tp: 2 });
  bob.inbox.events.length = 0;
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 51, ap: { t: 99, tr: 'mudcrab' } });
  assert.deepEqual(((await bob.waitEvent('ActorDisposition')).value as { ap?: unknown }).ap, { t: -1, tr: 'mudcrab' }, 'an unknown type is none');
  bob.inbox.events.length = 0;
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 60, ai: { fight: 30 }, ap: { t: 1 } });
  assert.equal(((await bob.waitEvent('ActorDisposition')).value as { ap?: unknown }).ap, undefined, "a talker's ap never reaches another screen");
});

// OT3-530: a shared follower's follow package and its arrival ("done") are its owner's. A
// bystander's copy of the NPC's client-class escort script (madurafollow: GetCurrentAiPackage
// == 3 and the reader's own GetPCCell) took the journal stage, reputation and faction rep.
test('a followed actor: its follow package and done reach only the owner; others read none (OT3-530)', async (t) => {
  const { peer, epoch, human } = await heldCell(t);
  const { c: owner, playerId: ownerId } = await human('Ownr');
  const { c: by } = await human('Byst');
  owner.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  await owner.waitEvent('DialogueLockResult', (v) => (v as { granted: boolean }).granted);
  owner.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC, follow: ownerId });
  await peer.waitEvent('ActorAI', (v) => (v as { follow?: number }).follow === ownerId);

  owner.inbox.events.length = 0; by.inbox.events.length = 0;
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 50, ap: { t: 3, w: true } });
  assert.deepEqual(((await owner.waitEvent('ActorDisposition')).value as { ap?: unknown }).ap, { t: 3, w: true }, 'the owner reads follow');
  const seen = (await by.waitEvent('ActorDisposition')).value as { ap?: unknown; disposition?: unknown };
  assert.deepEqual(seen.ap, { t: -1, w: true }, 'a bystander reads none, and that it stops nobody (finding 1233)');
  assert.equal(seen.disposition, 50, 'the rest of the beat is unchanged');

  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 51, ap: { t: 5, tp: ownerId } });
  assert.deepEqual(((await by.waitEvent('ActorDisposition', (v) => (v as { disposition?: number }).disposition === 51)).value as { ap?: unknown }).ap,
    { t: 5, tp: ownerId }, 'combat is not masked');

  peer.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch, done: true });
  await owner.waitEvent('ActorAI', (v) => (v as { done?: boolean }).done === true);
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 52 });
  await by.waitEvent('ActorDisposition', (v) => (v as { disposition?: number }).disposition === 52); // fence: relays are ordered
  assert.equal(by.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as { done?: boolean }).done === true).length, 0,
    "the escort's arrival never reaches a bystander");

  // Dismissed: nobody owns it, everyone reads the holder's package again.
  owner.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC });
  await peer.waitEvent('ActorAI', (v) => (v as { follow?: number }).follow === undefined && (v as { done?: boolean }).done === undefined);
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 53, ap: { t: 3 } });
  assert.deepEqual(((await by.waitEvent('ActorDisposition', (v) => (v as { disposition?: number }).disposition === 53)).value as { ap?: unknown }).ap, { t: 3 });
});

test('bystanderView masks only follow / escort packages and done (OT3-530)', () => {
  assert.equal(bystanderView('ActorAI', { done: true }), null);
  const plain = { disposition: 1, ap: { t: 0 } };
  assert.equal(bystanderView('ActorDisposition', plain), plain, 'wander: the same body');
  assert.deepEqual(bystanderView('ActorDisposition', { ap: { t: 2, tr: 'x' } }), { ap: { t: -1, tr: 'x' } });
  const combat = { combat: 3 };
  assert.equal(bystanderView('ActorAI', combat), combat);
});

// #229: Fight/Flee/Alarm ride ActorDisposition as `ai`. From the talking client (the
// dialogue-lock holder) each value is bounded to [0,100] -- out of bounds is refused whole
// (worldstate.ts `aiOk` beside the disposition bound); from the cell holder it relays verbatim.
test('ActorDisposition ai: bounded from a talker, relayed without their disposition (OT3-155)', async (t) => {
  const { server, bob, peer, epoch, human } = await heldCell(t);
  const { c: alice, playerId: alicePid } = await human('Alice');
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  assert.equal(((await alice.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);

  // The holder's own AI settings first (OT3-278: a talker's change is judged against them).
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 50, ai: { fight: 50, flee: 10, alarm: 100 } });
  await bob.waitEvent('ActorDisposition');
  bob.inbox.events.length = 0;
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 60, ai: { fight: 30, flee: 0, alarm: 100 } });
  const got = (await bob.waitEvent('ActorDisposition')).value as { disposition?: number; ai: Record<string, number> };
  assert.equal(got.disposition, undefined, "alice's standing with the NPC is hers");
  assert.deepEqual(got.ai, { fight: 30, flee: 0, alarm: 100 }, 'a calming (lowered Fight) reaches the other screen');
  // OT3-919: and the holder's copy. Bob's copy arriving says nothing about the peer's socket, so
  // without this wait the holder's copy could land after the clear below (flaky under load).
  await peer.waitEvent('ActorDisposition', (v) => (v as { ai?: { fight?: number } }).ai?.fight === 30);

  // OT3-278 (dialogue F7): a taunt RAISES Fight: that stays between the NPC and Alice (her
  // combat claim names her alone); the holder and Bob never get the raised value.
  bob.inbox.events.length = 0;
  peer.inbox.events.length = 0;
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 10, ai: { fight: 100 } });
  alice.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch: 0, combat: alicePid });
  // OT3-795: the NPC is peaceful (the holder's Fight 50): the fight is Alice's own, a fork in her
  // world (the copy fights her), and the shared NPC is never told to fight anyone.
  const aliceChar = server.roster.inWorld().find((p) => p.name === 'Alice')!.charId!;
  await alice.waitUntil(() => server.phases.wantedKeyOf(aliceChar, '0,0') !== undefined, 'Alice\'s fight forked');
  alice.sendEvent('ChatSend', { text: 'tauntfence' });
  await bob.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'tauntfence');
  // OT3-919: a fence on the HOLDER's socket too (Bob's chat fence says nothing about it): a later
  // calming is relayed to the holder in order after anything the taunt relayed, so whatever the
  // taunt sent the peer is in its inbox once the fence is. (Not Bob: once the fight forks, Alice
  // is a ghost on his screen and her later relays on this NPC skip him; his chat fence above
  // shares his socket with anything the taunt sent him.)
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 10, ai: { fight: 20 } });
  await peer.waitEvent('ActorDisposition', (v) => (v as { ai?: { fight?: number } }).ai?.fight === 20);
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as { combat?: number }).combat !== undefined).length, 0,
    'the shared NPC was told to fight (OT3-795: the talker\'s fight is her fork)');
  const bobChar = server.roster.inWorld().find((p) => p.name === 'Bob')!.charId!;
  assert.equal(server.phases.wantedKeyOf(bobChar, '0,0'), undefined, 'Bob is not in Alice\'s fight');
  // OT3-919: both fences are consumed, so ANY other `ai` the holder got came from the taunt.
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorDisposition' && (e.value as { ai?: unknown }).ai !== undefined).length, 0, 'the raised Fight reached the shared NPC');
  assert.equal(bob.inbox.events.filter((e) => e.name === 'ActorDisposition').length, 0, "the raised Fight reached bob's screen");

  bob.inbox.events.length = 0;
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 60, ai: { fight: 101 } });
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 60, ai: { flee: -1 } });
  alice.sendEvent('ChatSend', { text: 'aifence' });
  await bob.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'aifence');
  assert.equal(bob.inbox.events.filter((e) => e.name === 'ActorDisposition').length, 0, 'an out-of-range AI setting was relayed');

  bob.inbox.events.length = 0;
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 40, ai: { fight: 90 } });
  const fromHolder = (await bob.waitEvent('ActorDisposition')).value as { ai: Record<string, number> };
  assert.deepEqual(fromHolder.ai, { fight: 90 }, "the holder's beat carries the AI settings too");
});

// Finding 983: "Get away from me, vampire!" ends with ModFlee 100. Relayed, it made the NPC run from
// every fight, whoever it was with. It is told to the holder as what the NPC feels toward that player.
test('a Flee the talker raised is theirs alone; a lowered one is shared (finding 983)', async (t) => {
  const { bob, peer, epoch, human } = await heldCell(t);
  const { c: alice, playerId: aliceId } = await human('Alice');
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  assert.equal(((await alice.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 50, ai: { fight: 30, flee: 20, alarm: 100 } });
  await bob.waitEvent('ActorDisposition');
  bob.inbox.events.length = peer.inbox.events.length = 0;
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 0, ai: { fight: 30, flee: 100, alarm: 100 } });
  type Told = { personalFor?: number; flee?: number; ai?: Record<string, number> };
  const told = (await peer.waitEvent('ActorDisposition', (v) => (v as Told).flee !== undefined)).value as Told;
  assert.deepEqual([told.personalFor, told.flee, told.ai], [aliceId, 100, undefined]);
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 0, ai: { flee: 10 } });
  await bob.waitEvent('ActorDisposition', (v) => (v as Told).ai?.['flee'] === 10);
  const seen = [...bob.inbox.events, ...peer.inbox.events].filter((e) => e.name === 'ActorDisposition').map((e) => (e.value as Told).ai?.['flee']);
  assert.ok(!seen.includes(100), `the shared NPC never flees everybody: ${seen}`);
});

// OT3-278 (dialogue F1): the holder's disposition is the SHARED base; a talker's persuasion
// is their own MODIFIER over it. The holder's re-broadcast (every time someone enters the
// cell) carries only the base, the modifier is replayed per character on entry (and after a
// relog), and the holder is told each character's modifier for its AI about that avatar.
test('personal disposition: a modifier over the shared base, never overwritten by the holder (OT3-278)', async (t) => {
  const { server, bob, peer, epoch, human } = await heldCell(t);
  const { c: alice, playerId: aliceId } = await human('Alice');
  const fenceOn = async (from: TestClient, to: TestClient, tag: string) => {
    from.sendEvent('ChatSend', { text: tag });
    await to.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === tag);
  };
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 40 });
  await alice.waitEvent('ActorDisposition', (v) => (v as { disposition?: number }).disposition === 40);

  // Alice bribes: 40 -> 80, a modifier of +40. Kept for her; the holder hears it for Alice only.
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  await alice.waitEvent('DialogueLockResult');
  bob.inbox.events.length = 0;
  peer.inbox.events.length = 0;
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 80, mod: 40 });
  const toHolder = (await peer.waitEvent('ActorDisposition', (v) => (v as { personalFor?: number }).personalFor !== undefined)).value as Record<string, unknown>;
  assert.equal(toHolder['personalFor'], aliceId);
  assert.equal(toHolder['personal'], 40);
  assert.equal(toHolder['disposition'], undefined, 'the holder is never told to write a personal value into the shared one');
  await fenceOn(alice, bob, 'bribe-fence');
  assert.equal(bob.inbox.events.filter((e) => e.name === 'ActorDisposition').length, 0, "alice's bribe is not bob's");

  // Bob persuades the same NPC down to 30 (-10); an older client sends no `mod`: derived from the base.
  bob.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  await bob.waitEvent('DialogueLockResult');
  peer.inbox.events.length = 0;
  bob.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 30 });
  const bobMod = (await peer.waitEvent('ActorDisposition', (v) => (v as { personalFor?: number }).personalFor !== undefined)).value as Record<string, unknown>;
  assert.equal(bobMod['personal'], -10, "an older client's absolute value becomes a modifier over the known base");
  bob.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: false });
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: false });

  // A third player enters: the holder re-sends the base. The relay is the base alone.
  alice.inbox.events.length = 0;
  const { c: carol } = await human('Carol');
  void carol;
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 40, personal: 99, personalFor: aliceId, own: 99 });
  const rebroadcast = (await alice.waitEvent('ActorDisposition')).value as Record<string, unknown>;
  assert.equal(rebroadcast['disposition'], 40);
  assert.equal(rebroadcast['personal'], undefined, 'a holder never states anyone\'s modifier');
  assert.equal(rebroadcast['own'], undefined);

  // Re-entering: each character gets their own modifier back (and the holder hears it again).
  const reenter = async (c: TestClient) => {
    c.sendCellChange('5,5', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    c.inbox.events.length = 0;
    c.sendCellChange('0,0', 0, 0, 0);
    return (await c.waitEvent('ActorDisposition', (v) => (v as { own?: number }).own !== undefined)).value as Record<string, unknown>;
  };
  const a1 = await reenter(alice);
  assert.equal(a1['personal'], 40);
  assert.equal(a1['own'], 80);
  assert.equal(a1['disposition'], 80, 'an older client still gets its absolute value');
  assert.equal((await reenter(bob))['personal'], -10, "two players' persuasion of one NPC stays two values");

  // Relog: the modifier is on the character.
  alice.close();
  await alice.closed;
  const back = await TestClient.connect(server.port);
  t.after(() => back.close());
  await back.joinExisting('Alice');
  await back.waitEvent('PlayerList');
  back.sendCellChange('0,0', 0, 0, 0);
  const relog = (await back.waitEvent('ActorDisposition', (v) => (v as { own?: number }).own !== undefined)).value as Record<string, unknown>;
  assert.equal(relog['personal'], 40, 'the bribe survives a relog');
});

// Finding 564: a player usually walks into a room nobody is simulating yet (the peer takes it up to 2 s
// later), so the modifier told on entry had no holder to go to. The holder's first word about the NPC
// is the moment it can use it.
test('finding 564: a holder that arrives after the player still hears how the NPC feels about them', async (t) => {
  const { server, peer, epoch, human } = await heldCell(t);
  const { c: alice, playerId: aliceId } = await human('Alice');
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 40 });
  await alice.waitEvent('ActorDisposition', (v) => (v as { disposition?: number }).disposition === 40);
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  await alice.waitEvent('DialogueLockResult');
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 80, mod: 40 });
  await peer.waitEvent('ActorDisposition', (v) => (v as { personalFor?: number }).personalFor === aliceId);
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: false });

  peer.close(); // nobody simulates the room now
  await peer.closed;
  alice.sendCellChange('5,5', 0, 0, 0);
  await new Promise((r) => setTimeout(r, 100));
  alice.inbox.events.length = 0;
  alice.sendCellChange('0,0', 0, 0, 0);
  await alice.waitEvent('ActorDisposition', (v) => (v as { personal?: number }).personal === 40);

  const next = await TestClient.simPeer(server.port, 'peer-secret-1', 'simpeer-world-2'); // the first one's account exists
  t.after(() => next.close());
  next.sendCellChange('0,0', 0, 0, 0);
  const again = ((await next.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number }).epoch;
  next.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: again, disposition: 40 });
  const told = (await next.waitEvent('ActorDisposition', (v) => (v as { personalFor?: number }).personalFor !== undefined)).value as Record<string, unknown>;
  assert.equal(told['personalFor'], aliceId);
  assert.equal(told['personal'], 40);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(next.inbox.events.filter((e) => e.name === 'ActorDisposition').length, 0, 'nothing about bob, who never moved him');
});

// OT3-278 (dialogue F6) / OT3-790: as vanilla, an NPC refuses a talk with the one it is fighting;
// another player talks to it walking (granted, never parked), so a third party cannot freeze a fight.
test('a talk to an NPC in a fight: its opponent is refused busy_combat, another player talks to it unparked (OT3-790)', async (t) => {
  const { peer, epoch, human } = await heldCell(t);
  const { c: alice } = await human('Alice');
  const { c: carol, playerId: carolId } = await human('Carol');
  peer.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch, combat: carolId });
  await alice.waitEvent('ActorAI', (v) => (v as { combat?: number }).combat === carolId);
  // Carol, its opponent: refused.
  carol.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  const refused = (await carol.waitEvent('DialogueLockResult')).value as { granted: boolean; reason?: string };
  assert.equal(refused.granted, false);
  assert.equal(refused.reason, 'busy_combat', 'the guard fighting carol does not chat with carol');
  // Alice, a third party: granted, and the holder is NOT told to hold the guard (no park).
  peer.inbox.events.length = 0;
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  const granted = (await alice.waitEvent('DialogueLockResult')).value as { granted: boolean; reason?: string };
  assert.equal(granted.granted, true, 'a bystander greets the guard as vanilla allows (Arrille in s728)');
  alice.sendEvent('ChatSend', { text: 'fence790' });
  await alice.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence790');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as { hold?: boolean }).hold === true).length, 0,
    'the fight is not frozen: the talk does not park the guard');
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: false });
  // The fight over: carol talks too.
  peer.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch, combat: false });
  await carol.waitEvent('ActorAI', (v) => (v as { combat?: unknown }).combat === false);
  carol.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  assert.equal(((await carol.waitEvent('DialogueLockResult', (v) => (v as { granted: boolean }).granted)).value as { granted: boolean }).granted, true, '...and talks once the fight is over');
});

// OT3-1063 (finding 083): A FOLLOW CLAIM ON THE PLAYER'S OWN COPY (a variant: the escort copy, or
// the copy an earlier escort left at rest in another cell) was dropped ("follow claim on a
// variant"): a dialogue "follow me" to the relocated copy did nothing, and "wait here" to a running
// escort copy left it following. It now goes to escort.ts, and never to the shared original.
test('a follow claim on a variant the player sees starts or ends their escort copy, never the original (finding 083)', async (t) => {
  const { server, peer, human } = await heldCell(t);
  const { c: alice, playerId: aliceId } = await human('Alice');
  const w = server.world as unknown as { variantRouteFor: (...a: unknown[]) => string | undefined };
  w.variantRouteFor = () => 'k1';
  const orders: Array<[number, string, boolean]> = [];
  const ends: number[] = [];
  let outcome: 'forked' | 'already' | 'refused' = 'forked';
  server.world.onEscortOrder = (p, _home, _cell, _ref, escort) => { orders.push([p.id, _ref, escort !== undefined]); return outcome; };
  server.world.onEscortOrderEnd = (p) => { ends.push(p.id); return true; };
  const fence = async (tag: string) => {
    alice.sendEvent('ChatSend', { text: tag });
    await alice.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === tag);
  };
  peer.inbox.events.length = 0;

  // Without the conversation (the copy's own re-report): nothing, and no moderation.
  alice.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC, follow: aliceId });
  await fence('v0');
  assert.deepEqual(orders, [], 'no order without the conversation');

  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  await alice.waitEvent('DialogueLockResult', (v) => (v as { granted: boolean }).granted);
  alice.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC, follow: aliceId, escort: { x: 1, y: 2, z: 3, duration: 0 } });
  await fence('v1');
  assert.deepEqual(orders, [[aliceId, 'c:300:0', true]], '"follow me" to the copy starts her escort there');

  // escort.ts cannot (say the copy is dead): refused out loud so her puppet drops the package.
  outcome = 'refused';
  alice.inbox.events.length = 0;
  alice.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC, follow: aliceId });
  assert.equal(((await alice.waitEvent('ScriptOrderRefused')).value as { why?: string }).why, 'follower_owned');

  // "Wait here": the escort ends where the copy stands.
  alice.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC });
  await fence('v2');
  assert.deepEqual(ends, [aliceId], 'the dismissal ends her escort');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI' && 'follow' in (e.value as object)).length, 0,
    'the shared original was never ordered');
});

// OT3-1614 (finding 143): A SCRIPT/DIALOGUE ESCORT COPY ATTACKED ON THE ROAD. A client or peer baked
// before finding 142 read the ACTIVE package (AiCombat on top of the Escort) and reported "follows
// nobody"; the puppets dropped the Escort and the escorting client's echo ended the escort there,
// leaving the copy at rest mid-road. A dismissal while the copy fights someone else is ignored;
// one while it fights the claimant (they turned on it) or after the fight still ends it.
test('a variant escort is not ended by a dismissal while the copy fights someone else (finding 143)', async (t) => {
  const { server, human } = await heldCell(t);
  const { c: alice, playerId: aliceId } = await human('Alice');
  const w = server.world as unknown as { variantRouteFor: (...a: unknown[]) => string | undefined;
    variants: { get: (...a: unknown[]) => { fighting?: boolean; foe?: number } | undefined } };
  w.variantRouteFor = () => 'k1';
  let copy: { fighting?: boolean; foe?: number } | undefined = { fighting: true };
  w.variants.get = (_c, _r, phase) => (phase === 'k1' ? copy : undefined);
  const ends: number[] = [];
  server.world.onEscortOrderEnd = (p) => { ends.push(p.id); return true; };
  const fence = async (tag: string) => {
    alice.sendEvent('ChatSend', { text: tag });
    await alice.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === tag);
  };
  alice.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC });
  await fence('f0');
  assert.deepEqual(ends, [], 'the echo of a fight with a wolf does not end the escort');
  copy = { fighting: true, foe: aliceId };
  alice.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC });
  await fence('f1');
  assert.deepEqual(ends, [aliceId], 'a copy fighting its own leader is no escort any more');
  copy = { fighting: false };
  alice.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC });
  await fence('f2');
  assert.deepEqual(ends, [aliceId, aliceId], 'after the fight a dismissal ends it as before');
});

// OT3-278 (dialogue F5): A SECOND PLAYER ON THE SAME ESCORT is never refused in silence. A
// phase-relevant NPC forks for them (escort.ts); otherwise they are told, their client drops its
// package (ScriptOrderRefused), and they hear when the NPC is free.
test('a second follow claim on an owned NPC forks a private copy, or is refused out loud and queued (OT3-278)', async (t) => {
  const { server, peer, human } = await heldCell(t);
  const { c: alice, playerId: aliceId } = await human('Alice');
  const { c: bob, playerId: bobId } = await human('Bram');
  const talk = async (c: TestClient) => {
    c.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
    await c.waitEvent('DialogueLockResult', (v) => (v as { granted: boolean }).granted);
  };
  const forks: number[] = [];
  let outcome: 'forked' | 'not_relevant' | 'capped' = 'capped';
  server.world.onEscortOrder = (p) => { forks.push(p.id); return outcome; };

  await talk(bob);
  // Finding 515: a quest NPC with no phase slot left for bob's own copy is refused; the shared
  // original is not walked away from everyone else.
  bob.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC, follow: bobId });
  assert.equal(((await bob.waitEvent('ScriptOrderRefused')).value as { why?: string }).why, 'escort_capped');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as { follow?: number }).follow === bobId).length, 0);
  // Bob's claim takes the shared original (escort.ts starts nothing for him: not phase-relevant).
  outcome = 'not_relevant';
  bob.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC, follow: bobId, escort: { x: 1, y: 2, z: 3, duration: 0 } });
  await peer.waitEvent('ActorAI', (v) => (v as { follow?: number }).follow === bobId);
  forks.length = 0;
  outcome = 'forked';

  // Alice starts the same escort: her own copy.
  await talk(alice);
  peer.inbox.events.length = 0;
  alice.inbox.events.length = 0;
  alice.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC, follow: aliceId, escort: { x: 1, y: 2, z: 3, duration: 0 } });
  alice.sendEvent('ChatSend', { text: 'forkfence' });
  await alice.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'forkfence');
  assert.deepEqual(forks, [aliceId], 'the second escort forked a private copy');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as { follow?: number }).follow === aliceId).length, 0,
    "the shared original was not taken from bob");
  assert.equal(alice.inbox.events.filter((e) => e.name === 'ScriptOrderRefused').length, 0, 'nothing refused');

  // No copy can be made: refused OUT LOUD, and told when the NPC is free.
  outcome = 'not_relevant';
  alice.inbox.events.length = 0;
  alice.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC, follow: aliceId });
  const refused = (await alice.waitEvent('ScriptOrderRefused')).value as { why?: string; kind?: string };
  assert.equal(refused.why, 'follower_owned');
  assert.equal(refused.kind, 'ai');
  await alice.waitEvent('ChatMessage', (v) => (v as { channel?: string; text?: string }).channel === 'server'
    && /someone else/.test((v as { text?: string }).text ?? ''));
  bob.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC }); // bob dismisses
  await alice.waitEvent('ChatMessage', (v) => /free again/.test((v as { text?: string }).text ?? ''));
});

// s722 (sweep of 1d545cd5): THE FIRST RECRUITER of a phase-relevant NPC forks it too. Rigmor
// Halfhand's dialogue AiFollow claimed the shared original for A; he followed A out of his hut and
// B, on the same case, found him "streamed in another cell". The claim now starts A's escort copy
// (escort.ts), the original is not handed to A; a follower escort.ts starts nothing for keeps the
// shared one-owner claim.
test('a first follow claim on a phase-relevant NPC forks a copy and leaves the shared original at its post', async (t) => {
  const { server, peer, human } = await heldCell(t);
  const { c: alice, playerId: aliceId } = await human('Alice');
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  await alice.waitEvent('DialogueLockResult', (v) => (v as { granted: boolean }).granted);
  const forks: number[] = [];
  let outcome: 'forked' | 'not_relevant' = 'forked';
  server.world.onEscortOrder = (p) => { forks.push(p.id); return outcome; };

  peer.inbox.events.length = 0;
  alice.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC, follow: aliceId });
  alice.sendEvent('ChatSend', { text: 'firstfork' });
  await alice.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'firstfork');
  assert.deepEqual(forks, [aliceId], 'the recruit started her escort copy');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as { follow?: number }).follow === aliceId).length, 0,
    'the shared original was not sent after her');
  assert.equal(server.world.npcBusyFor('c:' + NPC.__refnum.index + ':' + NPC.__refnum.contentFile, { id: 99, charId: 'someone-else' } as never), undefined,
    'nobody owns the shared original');

  // A plain follower (escort.ts: not relevant) is the shared one-owner claim, as before.
  outcome = 'not_relevant';
  alice.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC, follow: aliceId });
  await peer.waitEvent('ActorAI', (v) => (v as { follow?: number }).follow === aliceId);
});

// #293: ActorRevive is ActorDeath's inverse. The doc forgets the death (worldstate.ts
// `delete doc.actorDeaths[ref.key]`) and the room hears it; a later entrant is not told
// the resurrected NPC is dead.
test('a holder ActorRevive forgets the death: observers hear it, a later entrant sees no corpse', async (t) => {
  const { bob, peer, epoch, human } = await heldCell(t);
  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch, ref: NPC, deathNo: 1, killedRecordId: 'smuggler' });
  await bob.waitEvent('ActorDeath');
  peer.sendEvent('ActorRevive', { cellKey: '0,0', epoch, ref: NPC });
  const revive = (await bob.waitEvent('ActorRevive')).value as { ref: unknown };
  assert.deepEqual(revive.ref, NPC);

  const { c: walker } = await human('Walker');
  walker.inbox.events.length = 0;
  walker.sendCellChange('5,5', 0, 0, 0);
  await walker.waitEvent('PlayerCellChange');
  walker.sendCellChange('0,0', 0, 0, 0);
  const state = (await walker.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { deaths: string[] };
  assert.deepEqual(state.deaths, [], 'the resurrected NPC is still listed dead for a newcomer');
});

// #296: the magic that SHOWS on an NPC. ActorEffects {add, remove} from the cell holder
// relays to the room; from anyone else it is dropped (worldstate.ts ACTOR_RELAY_EVENTS +
// authCheck).
test('ActorEffects relays from the holder and is refused from a non-holder', async (t) => {
  const { bob, peer, epoch } = await heldCell(t);
  const body = { ref: NPC, cellKey: '0,0', epoch, add: [{ id: 'chameleon', effect: 58, magnitude: 30 }], remove: ['invisibility'] };
  peer.sendEvent('ActorEffects', body);
  const got = (await bob.waitEvent('ActorEffects')).value as { add: unknown; remove: unknown };
  assert.deepEqual(got.add, body.add);
  assert.deepEqual(got.remove, body.remove);

  peer.inbox.events.length = 0;
  bob.sendEvent('ActorEffects', body);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorEffects').length, 0, "a bystander's effect claim was relayed");
});

// Backlog 84: AITravel walks, so a destination past two cells from the actor's own is not a
// dialogue result -- it is a client sending the NPC into the void. Interiors are origin-local.
test('ActorAI travel is bounded to two cells of the actor', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange('3,3', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey: string }).cellKey === '3,3');
    return c;
  };
  const bob = await join('Bob');
  const eve = await join('Eve');
  const npc = { __refnum: { index: 778, contentFile: 0 } };
  bob.sendEvent('DialogueLock', { ref: npc, cellKey: '3,3', want: true });
  await bob.waitEvent('DialogueLockResult');
  const travel = (x: number, y: number) => bob.sendEvent('ActorAI', { ref: npc, cellKey: '3,3', epoch: 0, travel: { x, y, z: 0 } });
  travel(5 * 8192 + 10, 1 * 8192 + 10); // two cells over: allowed
  const got = (await eve.waitEvent('ActorAI', (v) => (v as { travel?: unknown }).travel !== undefined)).value as { travel: Record<string, number> };
  assert.equal(got.travel['x'], 5 * 8192 + 10);
  eve.inbox.events.length = 0;
  travel(6 * 8192 + 10, 3 * 8192); // three cells over: dropped
  bob.sendEvent('ChatSend', { text: 'fence' });
  await eve.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence');
  assert.equal(eve.inbox.events.filter((e) => e.name === 'ActorAI').length, 0, 'a far travel destination was relayed');
});

// Players: "I can't get Fargoth to walk to the stump". His lookoutScript walks him on the PLAYER'S
// journal index, the hour and GetDistance Player -- none of which the peer's dummy player meets -- so
// the AITravel is issued on that player's client, with no conversation. It was refused ('travel claim
// without the conversation') and he never moved.
test('a scripted AITravel with no conversation is relayed (rate-bounded, near the cell, within reach)', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const join = async (name: string, cell: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(cell, 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey: string }).cellKey === cell);
    return c;
  };
  const walker = await join('Walker', '3,3'); // the player whose script walks the NPC: holds no lock
  const watcher = await join('Watcher', '3,3');
  const afar = await join('Afar', '40,40');
  const npc = { __refnum: { index: 4242, contentFile: 0 } };
  const leg = (c: TestClient, x: number, y: number) => c.sendEvent('ActorAI', { ref: npc, cellKey: '3,3', epoch: 0, travel: { x, y, z: 0 } });
  const fence = async (from: TestClient, to: TestClient, word: string) => {
    from.sendEvent('ChatSend', { text: word });
    await to.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === word);
  };

  leg(walker, 3 * 8192 + 100, 3 * 8192 + 100);
  const got = (await watcher.waitEvent('ActorAI', (v) => (v as { travel?: unknown }).travel !== undefined)).value as { travel: Record<string, number> };
  assert.equal(got.travel['x'], 3 * 8192 + 100, 'the lock-less scripted leg did not reach the room');

  watcher.inbox.events.length = 0;
  leg(afar, 3 * 8192 + 5, 3 * 8192 + 5); // a client standing 37 cells away is not in the room
  leg(walker, 9 * 8192, 9 * 8192); // and a destination past two cells is not a walk
  await fence(walker, watcher, 'fence1');
  assert.equal(watcher.inbox.events.filter((e) => e.name === 'ActorAI').length, 0, 'a claim from afar or beyond reach was relayed');

  // A script walks an NPC a few legs a minute; a loop does not. 12 a minute: the first and the beyond-reach one are already counted.
  watcher.inbox.events.length = 0;
  for (let i = 0; i < 20; i++) leg(walker, 3 * 8192 + 200 + i, 3 * 8192 + 200);
  await fence(walker, watcher, 'fence2');
  const relayed = watcher.inbox.events.filter((e) => e.name === 'ActorAI').length;
  assert.equal(relayed, 10, 'the bucket passes 12 a minute: 10 of the 20 after the first and the refused far leg, got ' + relayed);
});

// Backlog 82: gold is never a placement. A human's gold drop is judged as a drop whether or
// not the client flagged it, so an undeclared purse on the ground is refused when enforcement
// is on -- the flag was the one thing a modified client could simply leave out.
test('a gold drop without fromInventory is still a drop', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { economy: { refuseUnownedDrops: true } },
  });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Midas');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 10 }] });
  await new Promise((r) => setTimeout(r, 100));
  const drop = async (tempId: number, count: number) => {
    c.sendEvent('ObjectSpawnRequest', { tempId, recordId: 'gold_001', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count });
    const mine = (v: unknown) => (v as { tempId?: number }).tempId === tempId;
    return Promise.race([
      c.waitEvent('ObjectSpawnAck', mine, 10_000).then(() => 'ack'),
      c.waitEvent('ObjectSpawnRefused', mine, 10_000).then((e) => (e.value as { reason: string }).reason),
    ]);
  };
  assert.equal(await drop(1, 1000), 'unowned', 'gold the player never held was placed');
  assert.equal(await drop(2, 10), 'ack', 'and the gold they do hold drops');
});

// #269: the per-map caps add up to more than the LSER ceiling, so the frame is budgeted at
// send time. A doc with EVERY map at its cap must still decode on the client.
test('a cell doc at every cap is trimmed to a frame the decoder accepts', () => {
  const doc = emptyCellDoc();
  for (let i = 0; i < MAX_KEYS_PER_CELL; i++) {
    doc.placed[`n:${i}`] = { netId: i, recordId: 'misc_com_bottle_01', cellKey: '0,0', x: i, y: 0, z: 0, rotZ: 0, count: 1, byId: 1, state: { condition: 3 } };
    doc.deleted.push(`c:${i}:0`);
    doc.moved[`c:${i}:1`] = { x: i, y: 1, z: 2, rotZ: 3 };
    doc.locks[`c:${i}:2`] = i % 2 ? 50 : null;
    doc.doors[`c:${i}:3`] = true;
    doc.containers[`c:${i}:4`] = { stateSeq: 1, items: Array.from({ length: 32 }, (_, j) => ({ id: `item_${j}`, n: 1 })) };
    (doc.memberVars ??= {})[`c:${i}:5`] = { state: 1 };
    (doc.enabled ??= {})[`c:${i}:6`] = i % 2 === 0;
  }
  for (const withMemberVars of [true, false]) {
    const body = cellStateBody('0,0', doc, ['c:1:7'], withMemberVars);
    const nodes = lserNodeCount(body);
    assert.ok(nodes <= CELL_STATE_NODE_BUDGET, `${nodes} nodes over the budget`);
    assert.ok(nodes < LSER_MAX_NODES);
    const back = lserDecode(lserEncode(jsToL(body))) as Map<string, unknown>; // throws NODES past the ceiling
    assert.equal((back.get('deleted') as Map<number, unknown>).size, MAX_KEYS_PER_CELL, 'tombstones are never trimmed');
    assert.equal((back.get('locks') as Map<string, unknown>).size, MAX_KEYS_PER_CELL, 'locks are never trimmed');
    // The oldest drops survive; the trimmed tail is the newest (placed is the last resort).
    const placed = back.get('placed') as Map<number, Map<string, unknown>>;
    assert.ok(placed.size > MAX_KEYS_PER_CELL / 2 && placed.size < MAX_KEYS_PER_CELL, `placed kept ${placed.size}`);
    assert.equal(placed.get(1)!.get('netId'), 0);
    assert.equal((back.get('moved') as Map<string, unknown>).size, 0, 'moved goes first');
    assert.ok((back.get('containers') as Map<string, unknown>).size < MAX_KEYS_PER_CELL, 'containers go next');
  }
  // A small doc is sent whole: no trimming below the budget.
  const small = emptyCellDoc();
  small.moved['c:1:1'] = { x: 1, y: 2, z: 3, rotZ: 4 };
  assert.deepEqual(cellStateBody('0,0', small, [], true)['moved'], { 'c:1:1': { x: 1, y: 2, z: 3, rotZ: 4 } });
});

// OT3-130: a contents roll is per engine, so only the cell's holder (or the peer) seeds a container.
test("a non-holder's first open is not credited; the holder's roll becomes canonical", async (t) => {
  const PEER_PASS = 'peer-secret-1';
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const bob = await TestClient.connect(server.port);
  t.after(() => bob.close());
  await bob.joinAsNew('Bob');
  bob.sendCellChange('0,0', 0, 0, 0);
  await bob.waitEvent('PlayerCellChange');
  bob.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [{ id: 'ash_yam', n: 9 }] });
  peer.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [{ id: 'ash_yam', n: 2 }] });
  await peer.waitEvent('ContainerState');
  // OT3-278: Bob's parked open is served the holder's seed, never his own roll.
  const first = (await bob.waitEvent('ContainerState')).value as { items: unknown };
  assert.deepEqual(first.items, [{ id: 'ash_yam', n: 2 }], "the non-holder's roll was credited");
  bob.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [{ id: 'ash_yam', n: 9 }] });
  const st = (await bob.waitEvent('ContainerState')).value as { items: unknown };
  assert.deepEqual(st.items, [{ id: 'ash_yam', n: 2 }]);
});

// OT3-278 (containers): nothing on the peer opens a content chest, plant or merchant by itself,
// so a human's first open in a held cell asks the holder for its seed.
async function heldCellWithBob(t: import('node:test').TestContext, economy: Record<string, unknown> = {}) {
  const PEER_PASS = 'peer-secret-1';
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, economy: { noDrop: true, ...economy } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const bob = await TestClient.connect(server.port);
  t.after(() => bob.close());
  await bob.joinAsNew('Bob');
  bob.sendCellChange('0,0', 0, 0, 0);
  await bob.waitEvent('PlayerCellChange');
  return { server, peer, bob };
}

test('a first open in a held cell asks the holder; a take sent meanwhile waits for the seed', async (t) => {
  const { peer, bob } = await heldCellWithBob(t);
  bob.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [{ id: 'ash_yam', n: 9 }] });
  const ask = (await peer.waitEvent('ContainerSeedAsk')).value as { cellKey: string; ref: { __refnum: { index: number } } };
  assert.equal(ask.cellKey, '0,0');
  assert.equal(ask.ref.__refnum.index, 77);
  // Bob's engine already moved the item: the take reaches the server before the seed.
  bob.sendEvent('ContainerOpRequest', { ref: CONT_REF, cellKey: '0,0', opId: 1, op: 'take', itemId: 'ash_yam', n: 1 });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(bob.inbox.events.filter((e) => e.name === 'ContainerOpResult').length, 0, 'the take was answered before the seed');
  peer.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [{ id: 'ash_yam', n: 2 }] });
  const st = (await bob.waitEvent('ContainerState')).value as { items: unknown };
  assert.deepEqual(st.items, [{ id: 'ash_yam', n: 2 }]);
  const res = (await bob.waitEvent('ContainerOpResult')).value as { ok: boolean; reason?: string };
  assert.equal(res.ok, true, `the parked take was refused: ${res.reason}`);
});

test('an empty seed from the holder is served, not asked for again', async (t) => {
  const { peer, bob } = await heldCellWithBob(t);
  bob.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [{ id: 'ash_yam', n: 9 }] });
  await peer.waitEvent('ContainerSeedAsk');
  peer.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0' });
  const st = (await bob.waitEvent('ContainerState')).value as { items: unknown[] };
  assert.deepEqual(st.items, []);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ContainerSeedAsk').length, 0, 'asked again');
});

test('a holder that never answers: the first opener seeds after the wait (fallback)', async (t) => {
  const { server, peer, bob } = await heldCellWithBob(t, { containerSeedWaitMs: 150 });
  // OT3-322: the game files place this ref (ref-positions.json), so a fallback may seed it.
  server.world.contentRefPos = (cell, key) => (cell === '0,0' && key === 'c:77:0' ? { x: 0, y: 0, z: 0 } : undefined);
  bob.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [{ id: 'ash_yam', n: 9 }] });
  await peer.waitEvent('ContainerSeedAsk');
  const st = (await bob.waitEvent('ContainerState')).value as { items: unknown };
  assert.deepEqual(st.items, [{ id: 'ash_yam', n: 9 }]);
});

// OT3-322 (review 2026-11-13): a put parked behind a pending seed is replayed with its
// request-time checks (held count, trade lock, debit): replayed bare it skipped the unowned-put
// refusal, which is the chest/trade dupe and a mint into a merchant's shared stock.
test('a put parked behind a seed is checked like any put when it replays', async (t) => {
  const { peer, bob } = await heldCellWithBob(t);
  bob.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 100 }, { id: 'silver_sword', n: 1 }] });
  await new Promise((r) => setTimeout(r, 150));
  bob.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [], gold: 300 });
  await peer.waitEvent('ContainerSeedAsk');
  bob.sendEvent('ContainerOpRequest', { ref: CONT_REF, cellKey: '0,0', opId: 41, op: 'put', itemId: 'daedric_longsword', n: 1 });
  await new Promise((r) => setTimeout(r, 100));
  peer.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [], gold: 300 });
  const res = (await bob.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 41)).value as { ok: boolean; reason?: string };
  assert.equal(res.ok, false, 'a parked put of an item never held landed in a shared row');
  assert.equal(res.reason, 'unowned');
});

// OT3-322 (review 2026-11-13): the holder stays silent for a ref it cannot find, so a fallback
// for a MADE-UP ref made the opener's declared contents canonical: items from nothing.
test('a holder that never answers about a ref nobody knows: no fallback seed', async (t) => {
  const { server, peer, bob } = await heldCellWithBob(t, { containerSeedWaitMs: 100 });
  server.world.contentRefPos = () => undefined;
  const FAKE = { __refnum: { index: 999_999, contentFile: 0 } };
  bob.sendEvent('ContainerOpen', { ref: FAKE, cellKey: '0,0', contents: [{ id: 'gold_001', n: 40_000 }, { id: 'daedric_longsword', n: 100 }] });
  await peer.waitEvent('ContainerSeedAsk');
  await new Promise((r) => setTimeout(r, 250));
  bob.sendEvent('ContainerOpRequest', { ref: FAKE, cellKey: '0,0', opId: 1, op: 'take', itemId: 'daedric_longsword', n: 100 });
  const res = (await bob.waitEvent('ContainerOpResult')).value as { ok: boolean; reason?: string };
  assert.equal(res.ok, false, 'a made-up container was seeded from the declared contents');
  assert.equal(bob.inbox.events.filter((e) => e.name === 'ContainerState').length, 0);
});

// OT3-592 (s175): a player-placed chest is never seeded by a waiter's claim (OT3-585), but when
// its row already exists (the placer opened it first, in a cell it held) a later opener whose
// seed ask went unanswered is served that row. Left parked, the chest never registered for them.
test('a silent holder about a player-placed chest that already has a row: the waiter gets the row, not its claim', async (t) => {
  const { server, peer, bob } = await heldCellWithBob(t, { containerSeedWaitMs: 100 });
  server.world.contentRefPos = () => undefined;
  const doc = await (server.world as unknown as { cells: { get(k: string): Promise<import('../src/persist/cellstore').CellDoc> } }).cells.get('0,0');
  doc.placed['n:900'] = { netId: 900, recordId: 'Generated:0x12', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1, byId: 9, byAccount: 'placer' } as never;
  doc.containers['n:900'] = { items: [], stateSeq: 1, origin: [] };
  doc.placed['n:901'] = { netId: 901, recordId: 'Generated:0x12', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1, byId: 9, byAccount: 'placer' } as never;
  bob.sendEvent('ContainerOpen', { net: 900, cellKey: '0,0', contents: [{ id: 'daedric_longsword', n: 3 }] });
  await peer.waitEvent('ContainerSeedAsk');
  const st = (await bob.waitEvent('ContainerState')).value as { items: unknown[]; net?: number };
  assert.equal(st.items.length, 0, `the waiter's claim became the row: ${JSON.stringify(st.items)}`);
  assert.equal(doc.containers['n:900']!.items.length, 0, 'the row took the claim');
  // No row yet: nothing of the opener's seeds it (OT3-585), but it is not left parked either
  // (OT3-711, s431: the placer's own chest in a peer-held cell never answered an open). The peer
  // cannot resolve a player-placed container, so it starts EMPTY.
  const before = bob.inbox.events.filter((e) => e.name === 'ContainerState').length;
  bob.sendEvent('ContainerOpen', { net: 901, cellKey: '0,0', contents: [{ id: 'daedric_longsword', n: 3 }] });
  await peer.waitEvent('ContainerSeedAsk');
  for (let i = 0; i < 40 && bob.inbox.events.filter((e) => e.name === 'ContainerState').length === before; i++) await new Promise((r) => setTimeout(r, 25));
  const states = bob.inbox.events.filter((e) => e.name === 'ContainerState');
  assert.equal(states.length, before + 1, 'the opener of a player-placed chest with no row was left without a state');
  assert.equal(((states.at(-1)!.value as { items: unknown[] }).items).length, 0, 'the claim seeded a player-placed chest');
  assert.deepEqual(doc.containers['n:901']?.items, [], 'the row is not empty');
});

test('containerSeedFallback = false: no answer leaves the container unseeded', async (t) => {
  const { peer, bob } = await heldCellWithBob(t, { containerSeedWaitMs: 100, containerSeedFallback: false });
  bob.sendEvent('ContainerOpen', { ref: CONT_REF, cellKey: '0,0', contents: [{ id: 'ash_yam', n: 9 }] });
  await peer.waitEvent('ContainerSeedAsk');
  bob.sendEvent('ContainerOpRequest', { ref: CONT_REF, cellKey: '0,0', opId: 1, op: 'take', itemId: 'ash_yam', n: 1 });
  const res = (await bob.waitEvent('ContainerOpResult')).value as { ok: boolean; reason?: string };
  assert.equal(res.reason, 'nostate');
  assert.equal(bob.inbox.events.filter((e) => e.name === 'ContainerState').length, 0);
});

// OT3-795 (s728): a talker's fight with a hostile-by-default NPC (Fight >= 80) stays the shared NPC's
// combat claim, as before; only a peaceful NPC's turns into the speaker's fork.
test('OT3-795: a talker\'s combat claim on a hostile-by-default NPC still reaches the holder (no fork)', async (t) => {
  const { server, peer, epoch, human } = await heldCell(t);
  const { c: alice, playerId: alicePid } = await human('Alice');
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  assert.equal(((await alice.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 50, ai: { fight: 90, flee: 0, alarm: 100 } });
  await settleMs(200);
  alice.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch: 0, combat: alicePid });
  const claim = (await peer.waitEvent('ActorAI', (v) => (v as { combat?: number }).combat !== undefined)).value as { combat?: number };
  assert.equal(claim.combat, alicePid, 'the holder starts the fight with the taunter only');
  const aliceChar = server.roster.inWorld().find((p) => p.name === 'Alice')!.charId!;
  assert.equal(server.phases.wantedKeyOf(aliceChar, '0,0'), undefined, 'no fork');
});
// Finding 1305: with a second guard at the player's side the server took HIM for the arresting one, and the first,
// whose window was on the screen, was an ordinary talker: resisting him became a private fight.
test('finding 1305: a second guard who arrives does not make the first one\'s arrest a private fight', async (t) => {
  const { server, bob, peer, epoch, human } = await heldCell(t);
  const { c: alice, playerId: alicePid } = await human('Alice');
  const guard2 = { __refnum: { index: 778, contentFile: 0 } };
  let forks = 0;
  server.world.onCombatOrderFork = () => { forks++; return 'forked'; };
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 50, ai: { fight: 30, flee: 0, alarm: 100 } });
  await bob.waitEvent('ActorDisposition');
  server.roster.get(alicePid)!.bounty = 40; // finding 1864: an arrest is for somebody who owes
  for (const guard of [NPC, guard2]) peer.sendEvent('PlayerArrest', { id: alicePid, guard });
  await alice.waitEvent('PlayerArrest', (v) => (v as { guard: { __refnum: { index: number } } }).guard.__refnum.index === 778);
  peer.inbox.events.length = 0;
  alice.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch: 0, combat: alicePid }); // "Then pay with your blood, outlaw!"
  const claim = (await peer.waitEvent('ActorAI', (v) => (v as { combat?: number }).combat !== undefined, 4000)).value as { combat?: number };
  assert.equal(claim.combat, alicePid, 'the guard who spoke fights in everybody\'s world');
  assert.equal(forks, 0, 'no private copy of him');
});
const settleMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

// OT3-802 (s716 on 31b30b2e): the talker's claim came before the holder's `ai` report, and an
// unknown Fight forked Lich Barilzar (Fight 90): A's private fight, no loot. It waits for the report.
test('OT3-802: a talker\'s claim on an NPC whose Fight is not yet reported waits for it: 90 stays the shared fight, 30 forks', async (t) => {
  const { server, peer, epoch, human } = await heldCell(t);
  const { c: alice, playerId: alicePid } = await human('Alice');
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  assert.equal(((await alice.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);
  let forks = 0;
  const realFork = server.world.onCombatOrderFork;
  server.world.onCombatOrderFork = (p, h, r) => { forks++; return realFork!(p, h, r); };
  peer.inbox.events.length = 0;
  alice.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch: 0, combat: alicePid }); // the claim, Fight unknown
  await settleMs(300);
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 50, ai: { fight: 90, flee: 0, alarm: 100 } });
  const claim = (await peer.waitEvent('ActorAI', (v) => (v as { combat?: number }).combat !== undefined, 4000)).value as { combat?: number };
  assert.equal(claim.combat, alicePid, 'a hostile-by-default NPC: the holder starts the fight');
  assert.equal(forks, 0, 'no fork for an NPC whose Fight was only unknown');
});



// OT3-795 follow-up (s728 on a8e57a07): the claim may arrive BEFORE the Fight raise (no fixed order);
// it still forks. A refused fork (no phase slot) drops the claim: never a combat order to the shared NPC.
test('OT3-795: a talker\'s combat claim before the Fight raise still forks; a refused fork sends no combat order', async (t) => {
  const { server, bob, peer, epoch, human } = await heldCell(t);
  const { c: alice, playerId: alicePid } = await human('Alice');
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  assert.equal(((await alice.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 50, ai: { fight: 30, flee: 0, alarm: 0 } });
  await bob.waitEvent('ActorDisposition');
  peer.inbox.events.length = 0;
  alice.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch: 0, combat: alicePid }); // the claim first
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 10, ai: { fight: 80 } }); // then the raise
  const aliceChar = server.roster.inWorld().find((p) => p.name === 'Alice')!.charId!;
  await alice.waitUntil(() => server.phases.wantedKeyOf(aliceChar, '0,0') !== undefined, 'Alice\'s fight forked');
  alice.sendEvent('ChatSend', { text: 'orderfence' });
  await bob.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'orderfence');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as { combat?: number }).combat !== undefined).length, 0,
    'the shared NPC was told to fight');
  // Bob talks to the same NPC; the fork is refused (simulated: no phase slot): his claim is dropped, not handed to the shared NPC.
  const { c: carl, playerId: carlPid } = await human('Carl');
  carl.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  assert.equal(((await carl.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);
  server.world.onCombatOrderFork = () => 'capped';
  peer.inbox.events.length = 0;
  carl.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch: 0, combat: carlPid });
  carl.sendEvent('ChatSend', { text: 'cappedfence' });
  await bob.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'cappedfence');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as { combat?: number }).combat !== undefined).length, 0,
    'a refused fork handed the fight to the shared NPC');
});
