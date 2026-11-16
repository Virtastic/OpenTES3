// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-611 (s426, sweeps 3 and 4 on 34ad269c): "the chest n:1 never answered an open" after a deploy.
// The server half, replayed message by message. A places a chest, opens it empty, and puts an
// item in. The put goes into A's own copy (OT3-82); the shared row stays empty at stateSeq 1. The
// server restarts on the same data, and both players come back. A's client still has the chest and
// its contents (a warm resume), so its open declares them. Before the fix, the row read as
// "unseeded" (isUnseededContainer ignored the per-character views). The holder's claim then
// re-seeded the row and dropped A's view, so B saw, and could take, the cuirass A had stored.
// The rejoin's cell state also left the row out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CUIRASS = 'iron_cuirass';
const SUGAR = 'ingred_moon_sugar_01';
type Items = { id: string; n: number }[];
type Result = { opId: number; ok: boolean; reason?: string };
const countIn = (items: Items, id: string): number => items.filter((i) => i.id === id).reduce((n, i) => n + i.n, 0);

test("a player's placed chest keeps the player's put across a server restart, and nobody else gets it", async (t) => {
  const dataDir = tmpDataDir();
  const opts = { requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { limits: { maxConnsPerIp: 8 } } };
  let server: RunningServer = await startServer(opts);
  t.after(() => server.close());

  const enter = async (c: TestClient): Promise<{ containers?: Record<string, { items: Items }> }> => {
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    return (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as never;
  };

  // --- before the restart: A places the chest, opens it empty, puts the cuirass in.
  let a = await TestClient.connect(server.port);
  await a.joinAsNew('chest-a');
  await enter(a);
  let b = await TestClient.connect(server.port);
  await b.joinAsNew('chest-b');
  await enter(b);
  a.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'Generated:0x12', cellKey: '0,0', x: 10, y: 20, z: 0, rotZ: 0, count: 1 });
  const net = ((await a.waitEvent('ObjectSpawnAck')).value as { netId: number }).netId;
  assert.ok(net >= 1);
  a.sendEvent('PlayerInventory', { items: [{ id: CUIRASS, n: 1 }, { id: SUGAR, n: 1 }] });
  await new Promise((r) => setTimeout(r, 150));
  a.sendEvent('ContainerOpen', { net, cellKey: '0,0', contents: [] });
  await a.waitEvent('ContainerState', (v) => (v as { net?: number }).net === net);
  a.sendEvent('ContainerOpRequest', { net, cellKey: '0,0', opId: 1, op: 'put', itemId: CUIRASS, n: 1 });
  const put = (await a.waitEvent('ContainerOpResult', (v) => (v as Result).opId === 1)).value as Result;
  assert.equal(put.ok, true, `A's put was refused: ${put.reason}`);

  // --- the deploy: the same data dir, a new process.
  a.close(); b.close();
  await a.closed; await b.closed;
  await server.close();
  server = await startServer(opts);

  a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.hello(); await a.waitJson('SessionHelloOk');
  a.login('chest-a', 'hunter22'); await a.waitJson('SessionWelcome');
  a.sendJson({ t: 'SessionReady' });
  const cellA = await enter(a);
  b = await TestClient.connect(server.port);
  t.after(() => b.close());
  b.hello(); await b.waitJson('SessionHelloOk');
  b.login('chest-b', 'hunter22'); await b.waitJson('SessionWelcome');
  b.sendJson({ t: 'SessionReady' });
  const cellB = await enter(b);
  assert.equal(countIn(cellA.containers?.[`n:${net}`]?.items ?? [], CUIRASS), 1,
    `the rejoin's cell state does not give A its chest: ${JSON.stringify(cellA.containers)}`);
  assert.equal(countIn(cellB.containers?.[`n:${net}`]?.items ?? [], CUIRASS), 0, "B's cell state shows A's cuirass");

  // A's client kept the chest with the cuirass in it, and declares that on the open.
  a.sendEvent('ContainerOpen', { net, cellKey: '0,0', contents: [{ id: CUIRASS, n: 1 }] });
  const stA = (await a.waitEvent('ContainerState', (v) => (v as { net?: number }).net === net)).value as { items: Items };
  assert.equal(countIn(stA.items, CUIRASS), 1, `A's chest after the restart: ${JSON.stringify(stA.items)}`);
  // B has only a stand-in for A's chest record: an open by net id with no contents.
  b.sendEvent('ContainerOpen', { net, cellKey: '0,0' });
  const stB = (await b.waitEvent('ContainerState', (v) => (v as { net?: number }).net === net)).value as { items: Items };
  assert.equal(countIn(stB.items, CUIRASS), 0, `A's claim became the shared row: B sees ${JSON.stringify(stB.items)}`);
  b.sendEvent('ContainerOpRequest', { net, cellKey: '0,0', opId: 1, op: 'take', itemId: CUIRASS, n: 1 });
  const take = (await b.waitEvent('ContainerOpResult', (v) => (v as Result).opId === 1)).value as Result;
  assert.equal(take.ok, false, "B took the cuirass A stored in A's chest");
  // s426's SECOND put (sweep 5 on fa334381: "A's chest never held the ingred_moon_sugar_01 of the
  // second put"). A put after the restart, of an item the server's record of A's pack holds from
  // before it (no new declaration), lands in A's copy and is answered with an Update. The server
  // never refused it in sweep 5: the client never sent it (objects.lua, a reopen's new watch).
  a.sendEvent('ContainerOpen', { net, cellKey: '0,0', contents: [{ id: CUIRASS, n: 1 }, { id: SUGAR, n: 1 }] });
  await a.waitEvent('ContainerState', (v) => (v as { net?: number }).net === net);
  a.sendEvent('ContainerOpRequest', { net, cellKey: '0,0', opId: 2, op: 'put', itemId: SUGAR, n: 1 });
  const put2 = (await a.waitEvent('ContainerOpResult', (v) => (v as Result).opId === 2)).value as Result;
  assert.equal(put2.ok, true, `A's put after the restart was refused: ${put2.reason}`);
  a.sendEvent('ContainerOpen', { net, cellKey: '0,0' });
  const stA2 = (await a.waitEvent('ContainerState', (v) => (v as { net?: number; items: Items }).net === net
    && countIn((v as { items: Items }).items, SUGAR) === 1)).value as { items: Items };
  assert.equal(countIn(stA2.items, CUIRASS), 1, `A's chest after the second put: ${JSON.stringify(stA2.items)}`);
  assert.equal(countIn(stA2.items, SUGAR), 1, 'the open that raced the put (its contents already held the sugar) doubled it');
  // ...and A still takes the cuirass back.
  a.sendEvent('ContainerOpRequest', { net, cellKey: '0,0', opId: 3, op: 'take', itemId: CUIRASS, n: 1 });
  const back = (await a.waitEvent('ContainerOpResult', (v) => (v as Result).opId === 3)).value as Result;
  assert.equal(back.ok, true, `A could not take back its own cuirass: ${back.reason}`);
});
