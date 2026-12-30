// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 636: THE HUNTERS A QUEST PLACED AND COUNTS ARE STILL THERE AFTER A RELOG. hunterScript
// (BM_Ceremony2) places a Skaal hunter and adds one to `huntercount`; the hunter's own OnDeath takes
// it back, and the stage waits for `huntercount == 0`. A script's spawn went with its owner's logout
// (and after 15 minutes), so the count, which is the character's, never came down again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0', PEER_PASS = 'peer-pass';
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));

test('finding 636 wired: a living hunter the quest counts waits for its owner; an uncounted ambusher and a dead hunter go', async (t) => {
  const dir = tmpDataDir();
  const w = (f: string, v: unknown) => writeFileSync(pathJoin(dir, f), JSON.stringify(v));
  w('content-table.json', {}); w('phase-refs.json', {});
  w('script-classes.json', {
    hunterscript: { run: 'client', analysis: { globalsRead: ['huntercount'], globalsWritten: ['huntercount'] } },
    hunter2script: { run: 'client', attachedTo: ['skaal_hunter'], analysis: { onDeath: true, globalsRead: ['huntercount'], globalsWritten: ['huntercount'] } },
  });
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses: true } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const a = await TestClient.connect(server.port);
  await a.joinAsNew('Avis');
  a.sendCellChange(CELL, 4096, 4096, 0);
  await a.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Avis' && p.cellKey === CELL), 'arrived');
  const me = server.roster.inWorld().find((p) => p.name === 'Avis')!;
  const doc = async () => (await (server.world as unknown as { cells: { get(k: string): Promise<{ placed: Record<string, { netId: number; recordId: string }> }> } }).cells.get(CELL)).placed;
  const standing = async () => Object.values(await doc()).map((p) => p.recordId).sort();
  let temp = 1;
  const place = async (recordId: string) => {
    a.sendEvent('ObjectSpawnRequest', { tempId: temp, recordId, cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1, actor: true });
    await settle(120);
    peer.sendEvent('ObjectSpawnRequest', { tempId: 100 + temp, recordId, cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1, actor: true, forId: me.id });
    temp++;
    await settle(120);
  };
  await place('skaal_hunter');
  const dead = Object.values(await doc())[0]!.netId;
  await settle(5200); // the same script's same spawn within five seconds is one spawn (OT3-109)
  await place('skaal_hunter');
  await place('ambusher');
  assert.deepEqual(await standing(), ['ambusher', 'skaal_hunter', 'skaal_hunter']);
  peer.sendEvent('ActorDeath', { net: dead, cellKey: CELL, epoch: (grant.value as { epoch: number }).epoch, deathNo: 1, killedRecordId: 'skaal_hunter', killerPlayerId: me.id, hitters: [me.id] });
  await settle();
  a.sendEvent('GlobalVarUpdate', { name: 'huntercount', value: -1 }); // their script counted it; uncounted it would be owed to them (finding 1555)
  await settle();
  a.close();
  await settle(600);
  server.world.sweepPrivateSpawns();
  await settle();
  assert.deepEqual(await standing(), ['skaal_hunter'], 'the living hunter still counts');
  assert.notEqual(Object.values(await doc())[0]!.netId, dead, 'and it is the one that lives');
  // Finding 2677: nor after two months: their count of the living is still in their record.
  for (const sp of server.world['privateSpawns'].values()) sp.at -= 61 * 86_400_000;
  server.world.sweepPrivateSpawns();
  await settle();
  assert.deepEqual(await standing(), ['skaal_hunter'], 'it waits for as long as there is an Avis');
  // Finding 903: nor does it go with the sim peer (a crash, any deploy): the next one builds it again.
  peer.close();
  await peer.closed;
  await settle();
  assert.deepEqual(await standing(), ['skaal_hunter'], 'the peer is gone, the hunter waits');
});
