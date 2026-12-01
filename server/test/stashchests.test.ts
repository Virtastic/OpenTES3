// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-179: the stash mechanism (stash.test.ts) shipped with no chest listed. The rented rooms'
// chests are now generated from the content files (tools/scan-quests.mjs stashChests ->
// stash-chests.json): for each bed a `rent_*` global lets the player use, the nearest empty,
// non-refilling, unlocked container within 300 units. The table is re-keyed into the world's
// content list like every scanner table; a chest that was already opened as an ordinary one is
// adopted when it holds nothing shared; the client is told a stash is one (it forgets the owner).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ContentTable, guildStashMember } from '../src/core/content-table';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

type Placed = { id: string; cell?: string; pos?: number[]; glob?: string; lock?: number; key?: string; faction?: string; rank?: number };
const INN = 'balmora, lucky lockup';

test('the scan picks each rented bed\'s nearest empty, unlocked, non-refilling container in reach', async () => {
  const { stashChests, STASH_REACH } = await import('../tools/scan-quests.mjs' as string) as {
    stashChests: (p: Map<string, Placed>, k: Map<string, string>, o: Set<string>, e: Set<string>) => Record<string, Record<string, string>>;
    STASH_REACH: number;
  };
  assert.equal(STASH_REACH, 300);
  const kinds = new Map([['active_de_p_bed_10', 'ACTI'], ['de_p_chest_02_empty', 'CONT'], ['barrel_01_cheapfood5', 'CONT'],
    ['flora_fire_fern_01', 'CONT'], ['com_chest_01', 'CONT'], ['active_com_bed_02', 'ACTI']]);
  const empty = new Set(['de_p_chest_02_empty', 'flora_fire_fern_01', 'com_chest_01']);
  const organic = new Set(['flora_fire_fern_01']);
  const placed = new Map<string, Placed>([
    ['c:1:0', { id: 'active_de_p_bed_10', cell: INN, pos: [0, 0, 0], glob: 'rent_balmora_lucky' }],
    ['c:2:0', { id: 'barrel_01_cheapfood5', cell: INN, pos: [50, 0, 0] }], // holds food: not empty
    ['c:3:0', { id: 'flora_fire_fern_01', cell: INN, pos: [60, 0, 0] }], // a plant refills
    ['c:4:0', { id: 'de_p_chest_02_empty', cell: INN, pos: [80, 0, 0], lock: 25 }], // locked
    ['c:5:0', { id: 'de_p_chest_02_empty', cell: INN, pos: [130, 0, 0] }], // the one
    ['c:6:0', { id: 'de_p_chest_02_empty', cell: INN, pos: [200, 0, 0] }], // farther
    ['c:7:0', { id: 'de_p_chest_02_empty', cell: 'balmora, eight plates', pos: [10, 0, 0] }], // other cell
    // A bed nobody rents (no rent_ global) gets nothing; a rented one with its chest out of reach neither.
    ['c:8:0', { id: 'active_com_bed_02', cell: 'caldera, shenk\'s shovel', pos: [0, 0, 0] }],
    ['c:9:0', { id: 'com_chest_01', cell: 'caldera, shenk\'s shovel', pos: [10, 0, 0] }],
    ['c:10:0', { id: 'active_com_bed_02', cell: 'pelagiad, halfway tavern', pos: [0, 0, 0], glob: 'rent_pelagiad_halfway' }],
    ['c:11:0', { id: 'com_chest_01', cell: 'pelagiad, halfway tavern', pos: [301, 0, 0] }],
  ]);
  assert.deepEqual(stashChests(placed, kinds, organic, empty), { [INN]: { 'c:5:0': 'de_p_chest_02_empty' } });
});

test('the stash table is loaded with the set and re-keyed into the world\'s content list; the operator\'s list still counts', async () => {
  const shared = tmpDataDir(), set = tmpDataDir();
  writeFileSync(join(set, 'phase-load-order.json'), JSON.stringify(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']));
  writeFileSync(join(set, 'stash-chests.json'), JSON.stringify({ [INN]: { 'c:42147:0': 'de_p_chest_02_empty' }, 'mournhold, the winged guar': { 'c:9:1': 'x' } }));
  writeFileSync(join(shared, 'content-table.json'), JSON.stringify({ stashes: ['0,0|C:4242:1'] }));
  const ct = await ContentTable.load(shared, set);
  assert.equal(ct.stashChestCount, 2);
  assert.equal(ct.isStash('Balmora, Lucky Lockup', 'c:42147:0'), true, 'as scanned until a list is adopted');
  // The engine counts builtin.omwscripts first: Morrowind.esm is 1 on the wire.
  ct.adoptContentList(['builtin.omwscripts', 'Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']);
  assert.equal(ct.isStash(INN, 'c:42147:1'), true);
  assert.equal(ct.isStash(INN, 'c:42147:0'), false);
  assert.equal(ct.isStash('mournhold, the winged guar', 'c:9:2'), true);
  assert.equal(ct.isStash('0,0', 'c:4242:1'), true, 'the operator\'s own list');
  assert.equal(ct.isStash('0,0', 'c:4243:1'), false);
  assert.equal(ContentTable.defaults().isStash(INN, 'c:42147:1'), false, 'no table: no stash');
});

const REF = { __refnum: { index: 42147, contentFile: 1 } };
type Items = { id: string; n: number }[];

test('a chest first opened as an ordinary one becomes a stash when it holds nothing shared; the state says stash', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  let stash = false;
  server.world.setStashes((cellKey, refKey) => stash && cellKey === INN && refKey === 'c:42147:1');
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(INN, 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === INN);
    return c;
  };
  const open = async (c: TestClient) => {
    c.inbox.events.length = 0;
    c.sendEvent('ContainerOpen', { ref: REF, cellKey: INN, contents: [] });
    return (await c.waitEvent('ContainerState')).value as { items: Items; stash?: boolean };
  };
  let op = 0;
  const put = async (c: TestClient, itemId: string, n: number) => {
    const id = ++op;
    c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: INN, opId: id, op: 'put', itemId, n });
    assert.equal(((await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === id)).value as { ok: boolean }).ok, true);
  };
  const a = await join('Alice');
  const b = await join('Bob');
  // Before the table: an ordinary (empty) chest. Its state does not say stash.
  const first = await open(a);
  assert.deepEqual([first.items, first.stash], [[], undefined]);
  // The table ships: the empty row is adopted at the next open.
  stash = true;
  const st = await open(a);
  assert.deepEqual([st.items, st.stash], [[], true], 'adopted: empty, and the client is told it is a stash');
  await put(a, 'iron_dagger', 1);
  assert.deepEqual((await open(b)).items, [], 'Bob does not see Alice\'s dagger');
  await put(b, 'ash_yam', 2);
  assert.deepEqual((await open(a)).items, [{ id: 'iron_dagger', n: 1 }]);
  assert.deepEqual((await open(b)).items, [{ id: 'ash_yam', n: 2 }]);
});

// ------------------------------------------------------------------ OT3-716 guild member stashes
const HALL = 'ald-ruhn, guild of fighters';
type GuildRow = { id: string; faction: string; rank: number };

test('guild stashes: a faction-owned, empty, unlocked, non-refilling interior container no script names', async () => {
  const { guildStashes } = await import('../tools/scan-quests.mjs' as string) as {
    guildStashes: (p: Map<string, Placed>, k: Map<string, string>, o: Set<string>, e: Set<string>, i: Set<string>, s: Map<string, string>) =>
      Record<string, Record<string, GuildRow>>;
  };
  const kinds = new Map([['de_p_chest_02_empty', 'CONT'], ['de_p_desk_01_ajira', 'CONT'], ['urn_01_food', 'CONT'], ['com_sack_02', 'CONT'],
    ['flora_x', 'CONT'], ['quest_chest', 'CONT'], ['active_de_p_bed_09', 'ACTI']]);
  const empty = new Set(['de_p_chest_02_empty', 'de_p_desk_01_ajira', 'com_sack_02', 'flora_x', 'quest_chest']);
  const placed = new Map<string, Placed>([
    ['c:1:0', { id: 'de_p_chest_02_empty', cell: HALL, faction: 'fighters guild', rank: 0 }], // the one
    ['c:2:0', { id: 'de_p_desk_01_ajira', cell: 'balmora, guild of mages', faction: 'mages guild', rank: 2 }], // rank kept
    ['c:3:0', { id: 'urn_01_food', cell: HALL, faction: 'fighters guild', rank: 0 }], // the guild's supplies: not empty
    ['c:4:0', { id: 'de_p_chest_02_empty', cell: HALL, faction: 'fighters guild', rank: 0, lock: 35 }], // locked
    ['c:5:0', { id: 'de_p_chest_02_empty', cell: HALL }], // nobody's (or a person's): not the guild's
    ['c:6:0', { id: 'com_sack_02', cell: '2,-3', faction: 'redoran' }], // exterior
    ['c:7:0', { id: 'flora_x', cell: HALL, faction: 'fighters guild' }], // refills
    ['c:8:0', { id: 'quest_chest', cell: HALL, faction: 'fighters guild' }], // a script names it
    ['c:9:0', { id: 'active_de_p_bed_09', cell: HALL, faction: 'fighters guild' }], // not a container
    ['c:10:0', { id: 'com_sack_02', cell: 'caldera, guild of mages', faction: 'mages guild', rank: -1 }], // no rank = the first
  ]);
  const interiors = new Set([HALL, 'balmora, guild of mages', 'caldera, guild of mages']);
  const scripts = new Map([['s1', 'begin s1\n"Quest_Chest"->AddItem gold_001 5\nend'], ['s2', 'begin s2\n; de_p_chest_02_empty_x is another id\nend']]);
  assert.deepEqual(guildStashes(placed, kinds, new Set(['flora_x']), empty, interiors, scripts), {
    [HALL]: { 'c:1:0': { id: 'de_p_chest_02_empty', faction: 'fighters guild', rank: 0 } },
    'balmora, guild of mages': { 'c:2:0': { id: 'de_p_desk_01_ajira', faction: 'mages guild', rank: 2 } },
    'caldera, guild of mages': { 'c:10:0': { id: 'com_sack_02', faction: 'mages guild', rank: 0 } },
  });
});

test('guild stashes load with the stash table: re-keyed, the faction kept, a rented room\'s has none; membership', async () => {
  const shared = tmpDataDir(), set = tmpDataDir();
  writeFileSync(join(set, 'phase-load-order.json'), JSON.stringify(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']));
  writeFileSync(join(set, 'stash-chests.json'), JSON.stringify({
    [INN]: { 'c:42147:0': 'de_p_chest_02_empty' },
    [HALL]: { 'c:28817:0': { id: 'de_p_chest_02_empty', faction: 'Fighters Guild', rank: 0 } },
    'balmora, morag tong guild': { 'c:500:0': { id: 'de_p_desk_01_nachael', faction: 'morag tong', rank: 3 } },
  }));
  const ct = await ContentTable.load(shared, set);
  ct.adoptContentList(['builtin.omwscripts', 'Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']);
  assert.equal(ct.stashChestCount, 3);
  assert.equal(ct.guildStashCount, 2);
  assert.equal(ct.isStash('Ald-ruhn, Guild of Fighters', 'c:28817:1'), true, 'a guild stash is a stash');
  assert.deepEqual(ct.guildStash('Ald-ruhn, Guild of Fighters', 'c:28817:1'), { faction: 'fighters guild', rank: 0 });
  assert.equal(ct.guildStash(INN, 'c:42147:1'), undefined, 'a rented room is anyone\'s who stands in it');
  const mt = ct.guildStash('balmora, morag tong guild', 'c:500:1');
  assert.deepEqual(mt, { faction: 'morag tong', rank: 3 });
  // Membership: the stored rank is the engine's (1 = joined), the content rank 0-based.
  assert.equal(guildStashMember(undefined, undefined), true, 'not a guild stash: anyone');
  assert.equal(guildStashMember(mt, undefined), false);
  assert.equal(guildStashMember(mt, { 'Morag Tong': { rank: 3 } }), false, 'a rank short');
  assert.equal(guildStashMember(mt, { 'Morag Tong': { rank: 4 } }), true, 'any case');
  assert.equal(guildStashMember(mt, { 'morag tong': { rank: 9, expelled: true } }), false, 'expelled');
  assert.equal(guildStashMember({ faction: 'fighters guild', rank: 0 }, { 'fighters guild': { rank: 0 } }), false, 'rank 0 = not a member');
  assert.equal(guildStashMember({ faction: 'fighters guild', rank: 0 }, { 'fighters guild': { rank: 1 } }), true);
});

test('a guild stash takes puts from its members only, each member sees their own; a non-member is told why', async (t) => {
  const dataDir = tmpDataDir(), set = tmpDataDir();
  writeFileSync(join(set, 'phase-load-order.json'), JSON.stringify(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']));
  // Both keyings: as scanned (no list adopted) and re-keyed (one adopted with builtin.omwscripts first).
  const row = { id: 'de_p_chest_02_empty', faction: 'fighters guild', rank: 0 };
  writeFileSync(join(set, 'stash-chests.json'), JSON.stringify({ [HALL]: { 'c:28817:0': row, 'c:28817:1': row } }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = set;
  let server: Awaited<ReturnType<typeof startServer>>;
  try { server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' }); } finally {
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
  t.after(() => server.close());
  const CHEST = { __refnum: { index: 28817, contentFile: 1 } };
  const join2 = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(HALL, 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === HALL);
    return c;
  };
  const open = async (c: TestClient) => {
    c.inbox.events.length = 0;
    c.sendEvent('ContainerOpen', { ref: CHEST, cellKey: HALL, contents: [] });
    return (await c.waitEvent('ContainerState')).value as { items: Items; stash?: boolean };
  };
  let op = 0;
  const put = async (c: TestClient, itemId: string, n: number) => {
    const id = ++op;
    c.sendEvent('ContainerOpRequest', { ref: CHEST, cellKey: HALL, opId: id, op: 'put', itemId, n });
    return (await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === id)).value as { ok: boolean; reason?: string };
  };
  const a = await join2('Alice'); // a member
  const b = await join2('Bob'); // not one
  const c = await join2('Carl'); // expelled
  a.sendEvent('FactionUpdate', { factionId: 'Fighters Guild', rank: 1 });
  c.sendEvent('FactionUpdate', { factionId: 'Fighters Guild', rank: 2, expelled: true });
  const st = await open(a);
  assert.deepEqual([st.items, st.stash], [[], true], 'a guild stash is a stash: empty, and the client forgets its owner');
  assert.equal((await put(a, 'iron_dagger', 1)).ok, true, 'a member stores');
  assert.deepEqual((await open(a)).items, [{ id: 'iron_dagger', n: 1 }]);
  assert.deepEqual((await open(b)).items, [], 'Bob sees no dagger');
  const refused = await put(b, 'ash_yam', 2);
  assert.deepEqual([refused.ok, refused.reason], [false, 'members']);
  const refusedC = await put(c, 'ash_yam', 1);
  assert.deepEqual([refusedC.ok, refusedC.reason], [false, 'members'], 'an expelled member is not one');
  assert.deepEqual((await open(b)).items, []);
  // Bob joins: now he may.
  b.sendEvent('FactionUpdate', { factionId: 'Fighters Guild', rank: 1 });
  assert.equal((await put(b, 'ash_yam', 2)).ok, true);
  assert.deepEqual((await open(b)).items, [{ id: 'ash_yam', n: 2 }]);
  assert.deepEqual((await open(a)).items, [{ id: 'iron_dagger', n: 1 }], 'each member has their own');
});
