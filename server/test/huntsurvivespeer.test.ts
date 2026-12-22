// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 705: WHAT WAITS FOR ITS OWNER ALSO OUTLIVES THE SIM PEER. A counted hunter (finding 636) and a
// bought pet (270) are kept through a logout; a peer that crashed, and every clean restart of the server
// (its peers are disconnected before the world is saved), dropped the rows of the cells it held (445).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0', PEER_PASS = 'peer-pass-705';
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
type Row = { netId: number; recordId: string; owner?: { charId: string } };

async function boot(t: test.TestContext, dir: string) {
  const w = (f: string, v: unknown) => writeFileSync(pathJoin(dir, f), JSON.stringify(v));
  w('content-table.json', {}); w('phase-refs.json', {});
  w('script-classes.json', {
    hunter2script: { run: 'client', attachedTo: ['skaal_hunter'], analysis: { onDeath: true, globalsRead: ['huntercount'], globalsWritten: ['huntercount'] } },
  });
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses: true } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  let open = true;
  const close = async () => { if (open) { open = false; await server.close(); } }; // as main.ts stops it: no flush() first
  t.after(close);
  const peerIn = async (name: string) => {
    const peer = await TestClient.simPeer(server.port, PEER_PASS, name);
    t.after(() => peer.close());
    peer.sendCellChange(CELL, 4096, 4096, 0);
    await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
    return peer;
  };
  const enter = async (c: TestClient) => {
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Avis' && p.cellKey === CELL), 'arrived');
    const me = server.roster.inWorld().find((p) => p.name === 'Avis')!;
    me.inChargen = false;
    return me;
  };
  const rows = async () => Object.values((await (server.world as unknown as { cells: { get(k: string): Promise<{ placed: Record<string, Row> }> } }).cells.get(CELL)).placed);
  const standing = async () => (await rows()).map((p) => p.recordId).sort();
  let temp = 1;
  const place = async (a: TestClient, peer: TestClient, forId: number | undefined, recordId: string) => {
    const tempId = ++temp;
    if (forId !== undefined) {
      a.sendEvent('ObjectSpawnRequest', { tempId, recordId, cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1, actor: true });
      await settle(150);
    }
    peer.sendEvent('ObjectSpawnRequest', { tempId: 100 + tempId, recordId, cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1, actor: true, ...(forId !== undefined ? { forId } : {}) });
    return ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 100 + tempId)).value as { netId: number }).netId;
  };
  return { server, close, peerIn, enter, standing, rows, place };
}

test('finding 705: the hunter a quest counts and the bought pet stand on the next sim peer; a rat of the old one does not', async (t) => {
  const r = await boot(t, tmpDataDir());
  const peer = await r.peerIn('simpeer-one');
  const a = await TestClient.connect(r.server.port);
  t.after(() => a.close());
  await a.joinAsNew('Avis');
  const me = await r.enter(a);
  const hunter = await r.place(a, peer, me.id, 'skaal_hunter');
  await r.place(a, peer, me.id, 'ambusher');
  await r.place(a, peer, undefined, 'rat');
  const pet = await r.place(a, peer, me.id, 'rat_pack_rerlas');
  a.sendEvent('ActorAI', { net: pet, cellKey: CELL, epoch: 0, follow: me.id });
  await peer.waitEvent('ActorAI', (v) => (v as { net?: number; follow?: number }).net === pet && (v as { follow?: number }).follow === me.id);
  assert.deepEqual(await r.standing(), ['ambusher', 'rat', 'rat_pack_rerlas', 'skaal_hunter']);
  peer.close();
  await settle(500);
  const next = await r.peerIn('simpeer-two');
  assert.deepEqual(await r.standing(), ['ambusher', 'rat_pack_rerlas', 'skaal_hunter']); // finding 903: every private spawn, until its own rule takes it
  const state = await next.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
  const placed = (state.value as { placed?: { netId: number; own?: string }[] }).placed ?? [];
  assert.ok(placed.some((p) => p.netId === hunter && p.own === `own:${me.charId}`), `the new peer is told to build it: ${JSON.stringify(placed).slice(0, 300)}`);
  await next.waitEvent('ActorAI', (v) => (v as { net?: number; follow?: number }).net === pet && (v as { follow?: number }).follow === me.id);
});

test('finding 705: and after a clean restart of the server', async (t) => {
  const dir = tmpDataDir();
  const r = await boot(t, dir);
  const peer = await r.peerIn('simpeer-one');
  const a = await TestClient.connect(r.server.port);
  await a.joinAsNew('Avis');
  const me = await r.enter(a);
  await r.place(a, peer, me.id, 'skaal_hunter');
  assert.deepEqual(await r.standing(), ['skaal_hunter']);
  await r.close();
  const again = await boot(t, dir);
  assert.deepEqual(await again.standing(), ['skaal_hunter']);
});
