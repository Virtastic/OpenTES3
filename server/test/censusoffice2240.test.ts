// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2240: WHAT IS LAID DOWN IN THE CENSUS OFFICE. The room is each page's own: the server kept the thing, and no page
// ever showed it again. After creation the drop is refused, and the page gives it back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import type { CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const OFFICE = 'seyda neen, census and excise office', SWORD = 'iron longsword';
type Item = { id: string; n: number };

async function office(t: test.TestContext) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1',
    configOverride: { limits: { harness: true } } as never });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId } = await c.joinAsNew('Avis');
  await c.waitEvent('PlayerList');
  const me = server.roster.get(playerId)!;
  c.sendEvent('PlayerInventory', { items: [{ id: SWORD, n: 1 }, { id: 'gold_001', n: 87 }], isrc: 1 } as never);
  const go = async (cellKey: string) => { c.sendCellChange(cellKey, 0, 0, 0); await c.waitUntil(() => me.cellKey === cellKey, 'there'); };
  let tempId = 0;
  const lay = async (recordId: string, count: number, cellKey: string): Promise<string> => {
    const id = ++tempId;
    c.sendEvent('ObjectSpawnRequest', { tempId: id, recordId, cellKey, x: 1, y: 1, z: 0, rotZ: 0, count, fromInventory: true });
    const mine = (v: unknown) => (v as { tempId?: number }).tempId === id;
    await c.waitUntil(() => c.inbox.events.some((e) => /^ObjectSpawn(Ack|Refused)$/.test(e.name) && mine(e.value)), 'answered');
    const e = c.inbox.events.find((x) => /^ObjectSpawn(Ack|Refused)$/.test(x.name) && mine(x.value))!;
    return e.name === 'ObjectSpawnAck' ? 'lies there' : String((e.value as { reason: string }).reason);
  };
  const floor = async (cellKey: string) => Object.values((await (server.world as unknown as { cells: CellStore }).cells.get(cellKey)).placed).map((p) => p.recordId);
  const pack = (): Item[] => (server.playerStore.getCached(me.charId)?.inventory ?? []).map((i) => ({ id: i.id, n: i.n }));
  return { server, c, me, go, lay, floor, pack };
}

test('finding 2240: after creation a thing laid down in the Census office is given back, a purse too, and it is still in the record', async (t) => {
  const w = await office(t);
  await w.go(OFFICE);
  const before = w.pack();
  assert.deepEqual(before.map((i) => i.id).sort(), ['gold_001', SWORD]);
  assert.equal(await w.lay(SWORD, 1, OFFICE), 'refused');
  assert.equal(await w.lay('gold_025', 40, OFFICE), 'refused');
  assert.deepEqual(await w.floor(OFFICE), []);
  assert.deepEqual(w.pack(), before);
  await w.go("seyda neen, arrille's tradehouse"); // anywhere else it lies there, as before
  assert.equal(await w.lay(SWORD, 1, "seyda neen, arrille's tradehouse"), 'lies there');
});

test('finding 2240: during creation nothing changes: what they lay down there lies there', async (t) => {
  const w = await office(t);
  w.me.inChargen = true;
  await w.go(OFFICE);
  assert.equal(await w.lay(SWORD, 1, OFFICE), 'lies there');
});
