// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 330: what a player leaves on the floor of their stronghold (a trophy on a shelf,
// a display of artifacts) stays theirs. The stronghold is per character (DECISIONS-V2 OT3-422,
// strongholds.ts), but a drop is one shared world object: any passer-by (not a party guest) or a
// co-builder could pick it up, and the litter caps (OT3-167) deleted the owner's display for good
// once they, or a stranger dropping junk, passed the per-account or per-cell count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { CellStore } from '../src/persist/cellstore';
import { MAX_LITTER_PER_ACCOUNT, MAX_LITTER_PER_CELL } from '../src/core/worldstate';

const HOME = 'Tel Uvirith, Tower Upper';
type Take = { opId: number; ok: boolean; reason?: string };

async function world(t: test.TestContext) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const join = async (name: string, cell: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId;
    await c.waitEvent('PlayerList');
    c.sendCellChange(cell, 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === cell);
    return c;
  };
  let temp = 1;
  const drop = async (c: TestClient, cell: string, recordId = 'misc_com_bottle_01') => {
    const tempId = temp++;
    c.sendEvent('ObjectSpawnRequest', { tempId, recordId, cellKey: cell, x: 0, y: 0, z: 0, rotZ: 0, count: 1 });
    return ((await c.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId;
  };
  let op = 100;
  const take = async (c: TestClient, cell: string, netId: number): Promise<Take> => {
    const opId = op++;
    c.sendEvent('ObjectTakeRequest', { opId, net: netId, cellKey: cell });
    return (await c.waitEvent('ObjectTakeResult', (v) => (v as Take).opId === opId)).value as Take;
  };
  return { server, join, drop, take };
}

test('a stranger cannot pick up what the owner left in their stronghold; the owner can', async (t) => {
  const { join, drop, take } = await world(t);
  const owner = await join('Owner', HOME);
  const stranger = await join('Stranger', HOME);
  const trophy = await drop(owner, HOME, 'daedric_crescent');
  const r = await take(stranger, HOME, trophy);
  assert.equal(r.ok, false, 'a passer-by takes nothing from someone else\'s stronghold');
  assert.equal(r.reason, 'not_yours');
  const back = await take(owner, HOME, trophy);
  assert.equal(back.ok, true, 'the owner picks their own drop back up');
});

test('outside a stronghold a drop stays anyone\'s to pick up (unchanged)', async (t) => {
  const { join, drop, take } = await world(t);
  const a = await join('Alice', '0,0');
  const b = await join('Bob', '0,0');
  const n = await drop(a, '0,0');
  assert.equal((await take(b, '0,0', n)).ok, true);
});

test('the litter caps never delete a display left in a stronghold', async (t) => {
  const { server, join, drop } = await world(t);
  const owner = await join('Owner', HOME);
  const first = await drop(owner, HOME, 'daedric_crescent');
  for (let i = 0; i < MAX_LITTER_PER_ACCOUNT + 5; i++) await drop(owner, HOME);
  const stranger = await join('Junk', HOME);
  for (let i = 0; i < Math.min(MAX_LITTER_PER_CELL, 60); i++) await drop(stranger, HOME);
  const doc = await (server.world as unknown as { cells: CellStore }).cells.get(HOME);
  assert.ok(`n:${first}` in doc.placed, 'the first trophy is still on its shelf');
});

// OT3-1063 finding 397: a stronghold GUEST (a party member visiting the owner's stronghold, OT3-198)
// could drop an item there (drops are not guest-checked) but never pick it back up: every take was
// refused 'guest' before finding 330's dropper rule, and the owner is refused 'not_yours'. The item
// was stranded on the floor for as long as the visit lasted. The guest takes back their OWN drop;
// the owner's display and the content refs stay look-only.
test('finding 397: a stronghold guest picks their own drop back up, never the owner\'s', async (t) => {
  const { server, join, drop, take } = await world(t);
  const owner = await join('Owner', '0,0');
  const guest = await join('Guest', '0,0');
  const oId = owner.playerId, gId = guest.playerId;
  server.api.partyOnline = (id) => (id === oId ? [gId] : id === gId ? [oId] : []);
  server.api.journalOf = (id): Record<string, number> => (id === oId ? { ht_stronghold: 50 } : {});
  for (const c of [owner, guest]) {
    c.sendCellChange(HOME, 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === HOME);
  }
  const trophy = await drop(owner, HOME, 'daedric_crescent');
  const mine = await drop(guest, HOME, 'iron_dagger');
  const back = await take(guest, HOME, mine);
  assert.deepEqual([back.ok, back.reason], [true, undefined], 'the guest takes their own drop back');
  const r = await take(guest, HOME, trophy);
  assert.deepEqual([r.ok, r.reason], [false, 'guest'], "the owner's display stays look-only");
});

// Finding 2360: the East Empire Company builds its factor an estate in Raven Rock, the one home the player is given on Solstheim.
test("finding 2360: the factor's estate in Raven Rock is a home too: a stranger takes nothing off its floor, junk throws nothing out", async (t) => {
  const { server, join, drop, take } = await world(t);
  const ESTATE = "Raven Rock, Factor's Estate";
  const owner = await join('Owner', ESTATE), stranger = await join('Stranger', ESTATE);
  const trophy = await drop(owner, ESTATE, 'daedric_crescent');
  assert.equal((await take(stranger, ESTATE, trophy)).reason, 'not_yours');
  for (let i = 0; i < MAX_LITTER_PER_ACCOUNT + 2; i++) await drop(owner, ESTATE);
  const doc = await (server.world as unknown as { cells: CellStore }).cells.get(ESTATE);
  assert.equal(Object.keys(doc.placed).length, MAX_LITTER_PER_ACCOUNT + 3);
  assert.equal((await take(owner, ESTATE, trophy)).ok, true);
  const bar = 'Raven Rock, Bar';
  for (const c of [owner, stranger]) { c.sendCellChange(bar, 0, 0, 0); await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === bar); }
  assert.equal((await take(stranger, bar, await drop(owner, bar))).ok, true, 'the bar is everybody\'s');
});

// Finding 2621: BM_SkaalAttack 100 and 105 give the player a house in the Skaal village.
test("finding 2621: the house the Skaal give is a home too: a stranger takes nothing off its floor, junk throws nothing out", async (t) => {
  const { server, join, drop, take } = await world(t);
  const HOUSE = "Skaal Village, The Blodskaal's House";
  const owner = await join('Owner', HOUSE), stranger = await join('Stranger', HOUSE);
  const trophy = await drop(owner, HOUSE, 'daedric_crescent');
  assert.equal((await take(stranger, HOUSE, trophy)).reason, 'not_yours');
  for (let i = 0; i < MAX_LITTER_PER_ACCOUNT + 2; i++) await drop(owner, HOUSE);
  const doc = await (server.world as unknown as { cells: CellStore }).cells.get(HOUSE);
  assert.equal(Object.keys(doc.placed).length, MAX_LITTER_PER_ACCOUNT + 3);
  assert.equal((await take(owner, HOUSE, trophy)).ok, true);
});
