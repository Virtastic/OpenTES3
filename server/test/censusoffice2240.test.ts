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
    configOverride: { limits: { harness: true }, metrics: { enabled: true, token: 'tok' } } as never });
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
  /** The session is over and they log in again: what their record has then. */
  const again = async (): Promise<Item[]> => {
    c.close();
    await c.waitUntil(() => server.roster.get(playerId) === undefined, 'gone');
    const d = await TestClient.connect(server.port);
    t.after(() => d.close());
    const w = await d.joinExisting('Avis');
    return (server.playerStore.getCached(server.roster.get(w['playerId'] as number)!.charId)!.inventory ?? []).map((i) => ({ id: i.id, n: i.n }));
  };
  return { server, c, me, go, lay, floor, pack, again };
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

// Finding 2519: with the inventory open the game takes a thing up itself, and the page tells nobody in this room: the server hears of it by the pack's
// growth, a quarter of a second later. Laid down again before that it was refused, "the world does not think you are carrying it".
test('finding 2519: during creation a thing taken up and laid down again at once lies there, and the server keeps none of it', async (t) => {
  const w = await office(t);
  w.me.inChargen = true;
  await w.go(OFFICE);
  const before = w.pack();
  assert.equal(await w.lay('misc_imp_silverware_plate_03', 1, OFFICE), 'lies there');
  assert.equal(await w.lay('misc_imp_silverware_plate_03', 1, OFFICE), 'lies there'); // the next one off the table
  assert.deepEqual(await w.floor(OFFICE), [], 'it was in no record, and the server has none to give away');
  assert.deepEqual(w.pack(), before);
  const ack = w.c.inbox.events.find((e) => e.name === 'ObjectSpawnAck')!.value as { netId: number };
  w.c.sendEvent('ObjectTakeRequest', { opId: 1, net: ack.netId, cellKey: OFFICE });
  const took = (await w.c.waitEvent('ObjectTakeResult', (v) => (v as { opId?: number }).opId === 1)).value as { ok: boolean };
  assert.equal(took.ok, false);
  assert.deepEqual(w.pack(), before);
});

test('finding 2519: one of them was known: both lie there, and the record has none left', async (t) => {
  const w = await office(t);
  w.me.inChargen = true;
  await w.go(OFFICE);
  assert.equal(await w.lay(SWORD, 2, OFFICE), 'lies there');
  assert.deepEqual(w.pack().filter((i) => i.id === SWORD), []);
});

test('finding 2519: anywhere else, and after creation, what the record does not have is refused as before', async (t) => {
  const w = await office(t), SHOP = "seyda neen, arrille's tradehouse";
  await w.go(OFFICE);
  assert.equal(await w.lay('misc_imp_silverware_plate_03', 1, OFFICE), 'refused');
  w.me.inChargen = true;
  await w.go(SHOP);
  assert.equal(await w.lay('misc_imp_silverware_plate_03', 1, SHOP), 'unowned');
});

// Anchored patterns: /metrics gives every family a second time under its old name (omwmp_).
const counted = async (server: Awaited<ReturnType<typeof office>>['server'], line: RegExp): Promise<number> =>
  (await (await fetch(`http://127.0.0.1:${server.port}/metrics`, { headers: { authorization: 'Bearer tok' } })).text()).split('\n').filter((l) => line.test(l)).reduce((n, l) => n + Number(l.split(' ').pop()), 0);
const PLATE = 'misc_imp_silverware_plate_03', KEY = 'key_sn_warehouse';

// Finding 268 (OT3-1735): the rooms are a store for nobody. Laid down without the server's knowledge, a thing is in no record and on no floor of
// the server's, however often, and the next login finds neither.
test('findings 268, 2519: laid down again and again in creation, nothing is there more than once, nor after the next login', async (t) => {
  const w = await office(t);
  w.me.inChargen = true;
  await w.go(OFFICE);
  for (let i = 0; i < 5; i++) assert.equal(await w.lay(PLATE, 1, OFFICE), 'lies there');
  w.c.sendEvent('PlayerItemAcquired', { id: PLATE, n: 1 } as never); // taken up from the floor once more, and kept a moment
  await w.c.waitUntil(() => (w.me.pendingAcquired?.get(PLATE) ?? 0) === 1, 'told');
  assert.equal(await w.lay(PLATE, 1, OFFICE), 'lies there'); // known now: as ever
  assert.equal((await w.floor(OFFICE)).length, 1);
  assert.equal(w.pack().some((i) => i.id === PLATE), false);
  assert.equal(w.me.pendingAcquired?.get(PLATE) ?? 0, 0);
  const later = await w.again();
  assert.equal(later.find((i) => i.id === SWORD)?.n, 1);
  assert.equal(later.some((i) => i.id === PLATE), false);
});

// Finding 269 (OT3-1737): the warehouse key stays with whoever has it.
test('findings 269, 2519: the warehouse key in the pack stays there whatever else is laid down, and laid down itself it is taken up again', async (t) => {
  const w = await office(t);
  w.me.inChargen = true;
  await w.go(OFFICE);
  const told = (n: number) => w.c.sendEvent('PlayerInventory', { items: [{ id: SWORD, n: 1 }, { id: 'gold_001', n: 87 }, ...(n ? [{ id: KEY, n }] : [])], isrc: 1 } as never);
  const keys = () => w.pack().find((i) => i.id === KEY)?.n ?? 0;
  assert.equal(await w.lay(KEY, 1, OFFICE), 'lies there'); // taken up and laid down again at once: known to nobody
  told(1);
  await w.c.waitUntil(() => keys() === 1, 'the key is in the record');
  assert.equal(await w.lay(PLATE, 1, OFFICE), 'lies there');
  assert.equal(keys(), 1);
  assert.equal(await w.lay(KEY, 1, OFFICE), 'lies there');
  assert.equal(keys(), 0);
  told(1);
  await w.c.waitUntil(() => keys() === 1, 'and again');
  w.me.inChargen = false;
  assert.equal(await w.lay(KEY, 1, OFFICE), 'refused'); // finding 2240: given back
  assert.equal(keys(), 1);
});

// Finding 2240 (OT3-3349): after creation it is given back, and it is in the record at the next login too.
test('finding 2240: what was laid down there after creation is still in the pack when the session is over', async (t) => {
  const w = await office(t);
  await w.go(OFFICE);
  assert.equal(await w.lay(SWORD, 1, OFFICE), 'refused');
  assert.equal((await w.again()).find((i) => i.id === SWORD)?.n, 1);
});

// OT3-1360: what a new character takes there is no unexplained gain, nor one that had left the pack before.
test('OT3-1360, finding 2519: laid down untold and taken up again, a thing is no unexplained gain and none declared back', async (t) => {
  const w = await office(t);
  w.me.inChargen = true;
  await w.go(OFFICE);
  const odd = () => counted(w.server, /^opentes3_item_increase_total.*unexplained|^opentes3_item_redeclared_total|^opentes3_unowned_drops/);
  const good = () => counted(w.server, /^opentes3_item_increase_total.*source="chargen"/);
  const before = await odd(), had = await good();
  assert.equal(await w.lay(PLATE, 1, OFFICE), 'lies there');
  w.c.sendEvent('PlayerInventory', { items: [{ id: SWORD, n: 1 }, { id: 'gold_001', n: 87 }, { id: PLATE, n: 1 }], isrc: 1 } as never);
  await w.c.waitUntil(() => w.pack().some((i) => i.id === PLATE), 'the plate is in the record');
  assert.equal(await odd() - before, 0);
  assert.equal(await good() - had, 1);
});
