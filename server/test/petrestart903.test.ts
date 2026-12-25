// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 903: A BOUGHT PACK ANIMAL OUTLIVES THE ENGINE THAT HAD ITS BODY. Rerlas Mon's pack
// rat is an actor a script placed, so its row was deleted with every other runtime creature when the
// sim peer went (a crash, and every deploy: the peer's session ends before the stores close), and with
// it the container row: everything its owner had stored on it. The next engine builds a private spawn
// again from its row (OT3-278); it has to find one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-903', CELL = '0,0', PET = 'rat_pack_rerlas';
type Row = { netId: number; recordId: string; own?: string };
type Doc = { placed: Record<string, Row & { owner?: { charId: string } }>; containers: Record<string, { items: { id: string; n: number }[] }> };
const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));
let peers = 0;

async function rig(t: test.TestContext, dataDir = tmpDataDir()) {
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 } } } as never);
  let open = true;
  const close = async () => { if (open) { open = false; await server.close(); } };
  t.after(close);
  /** A sim peer in the cell, and what the cell state gave it to build. */
  const peerIn = async () => {
    const c = await TestClient.simPeer(server.port, PEER_PASS, `Peer${++peers}`);
    t.after(() => c.close());
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
    const st = (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { placed: Row[] };
    return { c, placed: st.placed };
  };
  const enter = async (c: TestClient, name: string) => {
    t.after(() => c.close());
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), `${name} arrived`);
    const p = server.roster.inWorld().find((x) => x.name === name)!;
    p.inChargen = false;
    return p;
  };
  const doc = () => (server.world as unknown as { cells: { get(k: string): Promise<Doc> } }).cells.get(CELL);
  /** Every pack rat standing in the cell, as what it carries. */
  const pets = async () => { const d = await doc(); return Object.entries(d.placed).filter(([, p]) => p.recordId === PET)
    .map(([k]) => (d.containers[k]?.items ?? []).filter((i) => i.n > 0).map((i) => `${i.id}:${i.n}`).join()); };
  return { server, dataDir, close, peerIn, enter, pets };
}

/** The purchase, and an iron cuirass stored on the animal. */
async function bought(r: Awaited<ReturnType<typeof rig>>, peer: TestClient) {
  const a = await TestClient.connect(r.server.port);
  await a.joinAsNew('Owner');
  const me = await r.enter(a, 'Owner');
  const spawn = { tempId: 0, actor: true, recordId: PET, cellKey: CELL, x: 10, y: 0, z: 0, rotZ: 0, count: 1 };
  const place = async (tempId: number, more: object) => {
    peer.sendEvent('ObjectSpawnRequest', { ...spawn, tempId, ...more });
    return ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId;
  };
  a.sendEvent('ObjectSpawnRequest', spawn);
  await peer.waitEvent('QuestSpawn');
  const net = await place(901, { forId: me.id });
  await place(902, { recordId: 'cliff racer' }); // a creature of the peer's own
  peer.sendEvent('ContainerOpen', { net, cellKey: CELL, contents: [], gold: 0 });
  a.sendEvent('ActorAI', { net, cellKey: CELL, follow: me.id });
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_cuirass', n: 1 }] });
  await settle();
  a.sendEvent('ContainerOpen', { net, cellKey: CELL, contents: [], gold: 0 });
  await a.waitEvent('ContainerState', (v) => (v as { net?: number }).net === net);
  a.sendEvent('ContainerOpRequest', { net, cellKey: CELL, opId: 1, op: 'put', itemId: 'iron_cuirass', n: 1 });
  assert.equal(((await a.waitEvent('ContainerOpResult')).value as { ok: boolean }).ok, true, 'stored on the rat');
  assert.deepEqual(await r.pets(), ['iron_cuirass:1']);
  return { a, me, net };
}

test('finding 903: the sim peer goes and a new one comes: the pet stands there with its load, in its owner\'s world only', async (t) => {
  const r = await rig(t);
  const first = await r.peerIn();
  const { a, me, net } = await bought(r, first.c);
  a.inbox.events.length = 0;
  first.c.close();
  await first.c.closed;
  await settle();
  assert.deepEqual(a.inbox.events.filter((e) => e.name === 'ObjectDelete' && (e.value as { net?: number }).net === net), [], 'not taken off its owner\'s screen');
  const next = await r.peerIn();
  assert.deepEqual(next.placed.map((p) => [p.netId, p.recordId, p.own]), [[net, PET, `own:${me.charId}`]],
    'the new engine is told to build it, in its owner\'s world; the old engine\'s own creature is gone');
  assert.deepEqual(await r.pets(), ['iron_cuirass:1']);
});

test('finding 903: a deploy (server and peer restart, the owner away) keeps it too', async (t) => {
  const r = await rig(t);
  await bought(r, (await r.peerIn()).c);
  await r.close();
  const r2 = await rig(t, r.dataDir);
  const next = await r2.peerIn();
  assert.deepEqual(next.placed.map((p) => p.recordId), [PET]);
  r2.server.world.sweepPrivateSpawns(); // its owner is not back yet
  await settle();
  const a = await TestClient.connect(r2.server.port);
  await a.joinExisting('Owner');
  await r2.enter(a, 'Owner');
  const st = (await a.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { placed: Row[] };
  assert.deepEqual(st.placed.map((p) => [p.recordId, p.own]), [[PET, undefined]], 'shown to its owner, the tag is the peer\'s only');
  assert.deepEqual(await r2.pets(), ['iron_cuirass:1']);
});
