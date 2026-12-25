// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 637: TWO FRIENDS IN ONE HUNT. Each one's hunterScript (BM_Ceremony2) adds the hunters IT
// placed to its character's `huntercount`, and the stage waits for zero. The OnDeath of every hunter
// killed together ran for both friends, so each count lost the other's hunters too and went below
// zero for good; and the second friend's hunter asked for within five seconds was never placed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0', PEER_PASS = 'peer-pass';
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));

test('finding 637 wired: a hunter counts for the friend whose script placed it; an uncounted ambusher for both', async (t) => {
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
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    return { c, me: server.roster.inWorld().find((p) => p.name === name)! };
  };
  const a = await join('Avis'), b = await join('Brannoc');
  assert.equal(server.social.partyInvite(a.me, b.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(b.me, a.me.accountKey), 'ok');
  await settle(400);
  for (const p of [a.me, b.me]) p.lastActivityAt = Date.now();
  const asks = () => peer.inbox.events.filter((e) => e.name === 'QuestSpawn').length;
  const doc = async () => (await (server.world as unknown as { cells: { get(k: string): Promise<{ placed: Record<string, { netId: number }> }> } }).cells.get(CELL)).placed;
  let temp = 1;
  /** `x`'s script places one; the peer spawns and names what it was asked for. */
  const place = async (x: typeof a, recordId: string): Promise<number | undefined> => {
    const before = asks(), had = new Set(Object.values(await doc()).map((p) => p.netId));
    x.c.sendEvent('ObjectSpawnRequest', { tempId: temp, recordId, cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1, actor: true });
    await settle(120);
    if (asks() === before) return undefined;
    peer.sendEvent('ObjectSpawnRequest', { tempId: 100 + temp++, recordId, cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1, actor: true, forId: x.me.id });
    await settle(120);
    return Object.values(await doc()).map((p) => p.netId).find((n) => !had.has(n));
  };
  const onDeaths = (x: typeof a) => x.c.inbox.events.filter((e) => e.name === 'ActorOnDeath').length;
  const kill = async (net: number, recordId: string, want: [number, number]) => {
    const was = [onDeaths(a), onDeaths(b)];
    peer.sendEvent('ActorDeath', { net, cellKey: CELL, epoch: (grant.value as { epoch: number }).epoch, deathNo: 1, killedRecordId: recordId, killerPlayerId: b.me.id, hitters: [a.me.id, b.me.id] });
    // told when it is told (a fixed wait was too short with twelve files at once), then a moment more for one too many
    for (const end = Date.now() + 5000; (onDeaths(a) - was[0]! < want[0] || onDeaths(b) - was[1]! < want[1]) && Date.now() < end;) await settle(50);
    await settle();
    assert.deepEqual([onDeaths(a) - was[0]!, onDeaths(b) - was[1]!], want, recordId);
  };
  const ofA = await place(a, 'skaal_hunter'), ofB = await place(b, 'skaal_hunter');
  assert.ok(ofA !== undefined && ofB !== undefined, 'each script gets the hunter it counts, however close together');
  await kill(ofA, 'skaal_hunter', [1, 0]); // A's hunter is taken off A's count
  await kill(ofB, 'skaal_hunter', [0, 1]); // and B's off B's, though B sees A's world
  const ambusher = await place(a, 'ambusher');
  assert.ok(ambusher !== undefined);
  await kill(ambusher, 'ambusher', [1, 1]); // what no quest counts is shared as before
  assert.equal(await place(b, 'ambusher'), undefined, 'and one summon of it in the party\'s world stays one');
});
