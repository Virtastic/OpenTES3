// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-475: confiscated goods go to the character's own view of the evidence chest, in a cell
// they are not in; nobody else's view and the shared row stay empty.
// OT3-574: only into a `stolen_goods` chest of the content files, only items the character's
// stolen registry names, and only what the server's pack holds (which loses them).

import test from 'node:test';
import assert from 'node:assert/strict';
import { CellStore } from '../src/persist/cellstore';
import { ContentTable } from '../src/core/content-table';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const CHEST = { __refnum: { index: 5150, contentFile: 0 } };
const PRISON = 'vivec, hlaalu prison cells';
const LOOT = { __refnum: { index: 7777, contentFile: 0 } }; // a never-opened chest elsewhere
const TOWN = 'balmora, guild of mages';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup(t: test.TestContext, table: boolean) {
  const dataDir = tmpDataDir();
  const server: RunningServer = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  if (table) server.world.evidenceChest = (c, k) => c.toLowerCase() === PRISON && k === 'c:5150:0';
  else server.world.evidenceChest = () => undefined;
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const { playerId } = await a.joinAsNew('Thief');
  await a.waitEvent('PlayerList');
  a.sendCellChange('-3,-9', 0, 0, 0);
  await a.waitEvent('WorldCellState');
  const charId = server.roster.get(playerId)!.charId;
  a.sendEvent('PlayerInventory', { items: [{ id: 'misc_dwrv_goblet00', n: 3 }, { id: 'ingred_moon_sugar_01', n: 5 }, { id: 'ingred_bread_01', n: 4 }] });
  a.sendEvent('PlayerStolen', { list: [{ item: 'misc_dwrv_goblet00', owner: 'arrille', count: 3 }, { item: 'ingred_moon_sugar_01', owner: 'arrille', count: 5 }] });
  await wait(150);
  return { dataDir, server, a, charId };
}

test('Confiscated files the goods under the thief\'s own view of the evidence chest (OT3-475)', async (t) => {
  const { dataDir, server, a, charId } = await setup(t, true);
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'misc_dwrv_goblet00', n: 2 });
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'misc_dwrv_goblet00', n: 1 });
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'ingred_moon_sugar_01', n: 5 });
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: '', n: 1 }); // junk
  await a.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'Confiscated', 300).catch(() => undefined);
  await server.flush();
  const cont = (await new CellStore(dataDir).get(PRISON)).containers['c:5150:0'];
  assert.ok(cont, 'no evidence chest row');
  assert.deepEqual(cont.items, [], 'the shared roll stays empty');
  assert.deepEqual(cont.views?.[charId]?.items, [{ id: 'misc_dwrv_goblet00', n: 3 }, { id: 'ingred_moon_sugar_01', n: 5 }]);
  assert.equal(Object.keys(cont.views ?? {}).length, 1, 'nobody else has a view');
  const inv = readPlayerDoc(dataDir, charId)?.['inventory'] as { id: string; n: number }[];
  assert.equal(inv.find((i) => i.id === 'misc_dwrv_goblet00')?.n ?? 0, 0, 'the goblets left the pack');
  assert.equal(inv.find((i) => i.id === 'ingred_moon_sugar_01')?.n ?? 0, 0, 'the sugar left the pack');
  assert.equal(inv.find((i) => i.id === 'ingred_bread_01')?.n, 4, 'the rest is kept');
});

test('Confiscated into any other container is refused: no shared row is made (OT3-574)', async (t) => {
  const { dataDir, server, a } = await setup(t, true);
  a.sendEvent('Confiscated', { ref: LOOT, cellKey: TOWN, itemId: 'misc_dwrv_goblet00', n: 1 });
  a.sendEvent('Confiscated', { ref: LOOT, cellKey: PRISON, itemId: 'misc_dwrv_goblet00', n: 1 });
  await wait(150);
  await server.flush();
  assert.equal((await new CellStore(dataDir).get(TOWN)).containers['c:7777:0'], undefined, 'the town chest still seeds normally');
  assert.equal((await new CellStore(dataDir).get(PRISON)).containers['c:7777:0'], undefined, 'not an evidence chest');
});

test('Confiscated cannot mint: unstolen items and more than the pack holds are not filed (OT3-574)', async (t) => {
  const { dataDir, server, a, charId } = await setup(t, true);
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'ingred_bread_01', n: 4 }); // held, never stolen
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'gold_001', n: 100000 }); // neither
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'misc_dwrv_goblet00', n: 50 }); // 3 held
  await wait(150);
  await server.flush();
  const cont = (await new CellStore(dataDir).get(PRISON)).containers['c:5150:0'];
  assert.deepEqual(cont?.views?.[charId]?.items, [{ id: 'misc_dwrv_goblet00', n: 3 }], 'only the 3 goblets held');
  const inv = readPlayerDoc(dataDir, charId)?.['inventory'] as { id: string; n: number }[];
  assert.equal(inv.find((i) => i.id === 'ingred_bread_01')?.n, 4, 'the bread was never taken');
});

test('Confiscated with no evidence-chest table files nothing (OT3-574)', async (t) => {
  const { dataDir, server, a } = await setup(t, false);
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'misc_dwrv_goblet00', n: 1 });
  await wait(150);
  await server.flush();
  assert.equal((await new CellStore(dataDir).get(PRISON)).containers['c:5150:0'], undefined);
});

test('Confiscated still files an item whose stolen mark the engine dropped first (OT3-574)', async (t) => {
  const { dataDir, server, a, charId } = await setup(t, true);
  // The engine clears the marks as it confiscates; its snapshot can outrun the note.
  a.sendEvent('PlayerStolen', { list: [{ item: 'misc_dwrv_goblet00', owner: 'arrille', count: 3 }] });
  await wait(100);
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'ingred_moon_sugar_01', n: 5 });
  await wait(150);
  await server.flush();
  const cont = (await new CellStore(dataDir).get(PRISON)).containers['c:5150:0'];
  assert.deepEqual(cont?.views?.[charId]?.items, [{ id: 'ingred_moon_sugar_01', n: 5 }]);
});

test('the scan lists every placed stolen_goods chest, and the table answers per ref (OT3-574)', async () => {
  const { evidenceChests } = await import('../tools/scan-quests.mjs' as string) as { evidenceChests: (p: Map<string, { id: string; cell?: string }>) => Record<string, Record<string, number>> };
  const placed = new Map([['c:5150:0', { id: 'stolen_goods', cell: PRISON }], ['c:7777:0', { id: 'chest_small_01', cell: TOWN }]]);
  const t = evidenceChests(placed);
  assert.deepEqual(t, { [PRISON]: { 'c:5150:0': 1 } });
  const ct = ContentTable.defaults();
  assert.equal(ct.isEvidenceChest(PRISON, 'c:5150:0'), undefined, 'no table: unknown');
  ct.setEvidenceChests(t);
  assert.equal(ct.isEvidenceChest('Vivec, Hlaalu Prison Cells', 'c:5150:0'), true);
  assert.equal(ct.isEvidenceChest(TOWN, 'c:7777:0'), false);
});

// OT3-779 (s654): Seyda Neen's evidence chest (stolen_goods, c:414037:0) stands in the Census and
// Excise Office, a chargen cell. The server files into it like any other evidence chest.
test('Confiscated into the Census and Excise Office evidence chest is filed (OT3-779)', async (t) => {
  const { dataDir, server, a, charId } = await setup(t, true);
  const CENSUS = 'seyda neen, census and excise office';
  server.world.evidenceChest = (c, k) => c.toLowerCase() === CENSUS && k === 'c:414037:0';
  a.sendEvent('Confiscated', { ref: { __refnum: { index: 414037, contentFile: 0 } }, cellKey: CENSUS, itemId: 'misc_dwrv_goblet00', n: 3 });
  await wait(150);
  await server.flush();
  const cont = (await new CellStore(dataDir).get(CENSUS)).containers['c:414037:0'];
  assert.deepEqual(cont?.views?.[charId]?.items, [{ id: 'misc_dwrv_goblet00', n: 3 }], 'the goods are in the Census office chest');
});

// OT3-1063 (finding 019): the goods filed are the thief's to break in for, as in vanilla. Vanilla locks
// the chest again at every confiscation (lock 50), so a character's earlier pick no longer holds; the
// thief who picks it again is served their view (the goods), a friend who picks it sees the shared,
// empty chest and cannot take them.
test('a new confiscation locks the evidence chest again for the thief; the thief, not a friend, gets the goods back (finding 019)', async (t) => {
  const { dataDir, server, a, charId } = await setup(t, true);
  const CENSUS = 'Seyda Neen, Census and Excise Office'; // as the engine names it
  const EV = { __refnum: { index: 414037, contentFile: 0 } };
  server.world.evidenceChest = (c, k) => c.toLowerCase() === CENSUS.toLowerCase() && k === 'c:414037:0';
  server.world.contentLock = (c, k) => (c.toLowerCase() === CENSUS.toLowerCase() && k === 'c:414037:0' ? { level: 50 } : undefined);
  a.sendCellChange(CENSUS, 0, 0, 0);
  await a.waitEvent('WorldCellState');
  // An earlier visit: A picked the chest (their own unlock, OT3-381).
  a.sendEvent('ObjectLock', { ref: EV, cellKey: CENSUS, hand: true });
  a.sendEvent('Confiscated', { ref: EV, cellKey: CENSUS, itemId: 'misc_dwrv_goblet00', n: 3 });
  await wait(150);
  await server.flush();
  const doc = await new CellStore(dataDir).get(CENSUS);
  assert.ok(!(doc.unlocked?.['c:414037:0'] ?? []).includes(charId), 'the confiscation locked the chest again for the thief');
  // Locked for A: an open is served nothing.
  a.inbox.events.length = 0;
  a.sendEvent('ContainerOpen', { ref: EV, cellKey: CENSUS, contents: [] });
  await assert.rejects(a.waitEvent('ContainerState', () => true, 400), 'a locked evidence chest is not served');
  // A picks it again: their view, the goods.
  a.sendEvent('ObjectLock', { ref: EV, cellKey: CENSUS, hand: true });
  a.sendEvent('ContainerOpen', { ref: EV, cellKey: CENSUS, contents: [] });
  const st = (await a.waitEvent('ContainerState', () => true, 2000)).value as { items: { id: string; n: number }[] };
  assert.deepEqual(st.items.map((i) => [i.id, i.n]), [['misc_dwrv_goblet00', 3]], 'the thief is served the goods');
  // A friend picks the same chest: the shared row, empty.
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Friend');
  await b.waitEvent('PlayerList');
  b.sendCellChange(CENSUS, 0, 0, 0);
  await b.waitEvent('WorldCellState');
  b.sendEvent('ObjectLock', { ref: EV, cellKey: CENSUS, hand: true });
  b.sendEvent('ContainerOpen', { ref: EV, cellKey: CENSUS, contents: [] });
  const sb = (await b.waitEvent('ContainerState', () => true, 2000)).value as { items: object };
  assert.equal(Object.keys(sb.items).length, 0, 'the friend sees an empty chest');
});

// Finding 062 (live, release 6): a theft in the Census and Excise Office during creation, an arrest
// there, and every confiscated item was refused as `not_stolen` WITH a moderation note: the client
// reports no stolen marks (and no pack) until creation ends. In creation it is noted at info, no
// anomaly; after creation the refusal and the note stand.
test('finding 062: an arrest during character creation files nothing and notes no anomaly', async (t) => {
  const { server, a } = await setup(t, true);
  const notes: string[] = [];
  server.world.setModerationNote((_acct, kind) => notes.push(kind));
  const player = server.roster.humansInWorld()[0]!;
  player.inChargen = true;
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'ingred_bread_01', n: 4 });
  await wait(150);
  assert.deepEqual(notes, [], 'an arrest in creation made a moderation note');
  player.inChargen = false;
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'ingred_bread_01', n: 4 });
  await wait(150);
  assert.deepEqual(notes, ['confiscated_not_stolen'], 'after creation an unstolen confiscation is still an anomaly');
});

test('finding 1536: a thief with a full bag loses it into the evidence chest, all of it', async (t) => {
  const { dataDir, server, a, charId } = await setup(t, true);
  const loot = Array.from({ length: 200 }, (_, i) => ({ id: `loot_${i}`, n: i + 1 }));
  a.sendEvent('PlayerStolen', { list: loot.map((l) => ({ item: l.id, owner: 'arrille', count: l.n })) });
  a.sendEvent('PlayerInventory', { items: loot });
  const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await wait(50); };
  const doc = () => server.playerStore.getCached(charId);
  await until(() => doc()?.stolen?.length === 200 && doc()?.inventory?.length === 200);
  let writes = 0;
  const moved = server.world.valueMoved!;
  server.world.valueMoved = (p, c, credit) => { if (!credit?.more) writes++; return moved(p, c, credit); };
  for (let i = 0; i < loot.length; i += 100) a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, items: loot.slice(i, i + 100) });
  a.sendEvent('PlayerStolen', { list: [] }); // the engine drops the marks as it moves the goods
  a.sendEvent('PlayerInventory', { items: [] }); // ...and the pack is declared without them
  await until(() => writes >= 2 && !doc()?.stolen?.length);
  await server.flush();
  const got = (await new CellStore(dataDir).get(PRISON)).containers['c:5150:0']?.views?.[charId]?.items ?? [];
  assert.equal(got.length, 200, 'every stack is in the chest');
  assert.equal(writes, 2, 'one write a message, not one a stack');
  assert.equal(got.reduce((n, i) => n + i.n, 0), loot.reduce((n, i) => n + i.n, 0));
});

test('finding 1536: a list is no way round the checks', async (t) => {
  const { dataDir, server, a, charId } = await setup(t, true);
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, items: [{ id: 'ingred_bread_01', n: 4 }, { id: 'misc_dwrv_goblet00', n: 50 }, { id: '', n: 1 }, 7] });
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, items: Array.from({ length: 129 }, () => ({ id: 'ingred_moon_sugar_01', n: 1 })) });
  await wait(200);
  await server.flush();
  assert.deepEqual((await new CellStore(dataDir).get(PRISON)).containers['c:5150:0']?.views?.[charId]?.items, [{ id: 'misc_dwrv_goblet00', n: 3 }]);
});

test('finding 1957: more kinds of stolen goods in the bag than the list of marks has room for: all of them are in the chest', async (t) => {
  const { dataDir, server, a, charId } = await setup(t, true);
  const loot = Array.from({ length: 300 }, (_, i) => ({ id: `loot_${i}`, n: 1 }));
  const marks = loot.slice(0, 256).map((l) => ({ item: l.id, owner: 'arrille', count: 1 })); // identity.lua STOLEN_MAX
  a.sendEvent('PlayerStolen', { list: marks });
  server.playerStore.update(charId, (d) => { d.inventory = loot.map((l) => ({ ...l })); }); // from a long career: 300 new kinds in one breath are held back
  a.sendEvent('PlayerInventory', { items: loot });
  const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await wait(50); };
  const doc = () => server.playerStore.getCached(charId);
  await until(() => doc()?.stolen?.length === 256 && doc()?.inventory?.length === 300);
  assert.equal(doc()?.inventory?.length, 300, 'the pack is on record');
  a.sendEvent('PlayerStolen', { list: [] }); // also when the marks are gone first
  for (let i = 0; i < loot.length; i += 100) a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, items: loot.slice(i, i + 100) });
  a.sendEvent('PlayerInventory', { items: [] });
  await until(() => !doc()?.stolen?.length && !doc()?.inventory?.length);
  await wait(200);
  await server.flush();
  const got = (await new CellStore(dataDir).get(PRISON)).containers['c:5150:0']?.views?.[charId]?.items ?? [];
  assert.equal(got.length, 300, 'every stack is in the chest');
});

test('finding 1957: and a full list of marks lets nobody file a thing twice, or one they do not hold', async (t) => {
  const { dataDir, server, a, charId } = await setup(t, true);
  a.sendEvent('PlayerStolen', { list: Array.from({ length: 256 }, (_, i) => ({ item: `loot_${i}`, owner: 'arrille', count: 1 })) });
  const file = (id: string, n: number): void => a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, items: [{ id, n }] });
  file('ingred_bread_01', 4);
  file('ingred_bread_01', 4);
  file('not_in_the_pack', 1);
  a.sendEvent('Confiscated', { ref: LOOT, cellKey: TOWN, items: [{ id: 'misc_dwrv_goblet00', n: 1 }] });
  await wait(400);
  await server.flush();
  assert.deepEqual((await new CellStore(dataDir).get(PRISON)).containers['c:5150:0']?.views?.[charId]?.items, [{ id: 'ingred_bread_01', n: 4 }]);
  const inv = readPlayerDoc(dataDir, charId)?.['inventory'] as { id: string; n: number }[];
  assert.deepEqual([inv.find((i) => i.id === 'ingred_bread_01')?.n ?? 0, inv.find((i) => i.id === 'misc_dwrv_goblet00')?.n], [0, 3]);
});
