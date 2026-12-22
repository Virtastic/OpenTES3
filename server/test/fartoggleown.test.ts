// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 651: ONE PLAYER'S TOGGLE OF A REF NO QUEST TOUCHES IS THAT PLAYER'S. In a cell the
// sim peer holds, a human's enable/disable of such a ref is refused (OT3-166: the peer's scripts
// decide). In a cell nobody is in it became the shared, stored row: a merchant, a strider or a door
// disabled from the other end of the island was gone for everyone, for good. The far-disable budget
// (backlog 368) only slowed that down.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import type { CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const SHOP = "seyda neen, arrille's tradehouse";
const QUEST = 'c:100:1', PLAIN = 'c:200:1'; // Morrowind.esm = content file 1 on the wire, 0 in the scan
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));
type Body = { cellKey: string; enabled?: string[]; disabled?: string[] };

async function rig(t: test.TestContext, withTable: boolean) {
  const dir = join(tmpDataDir(t), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  if (withTable) writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify({ [SHOP]: { 'c:100:0': { id: 'a quest npc' } } }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1', configOverride: { limits: { harness: true } } as never });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const joinAs = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as Body).cellKey === '0,0');
    return c;
  };
  const enter = async (c: TestClient) => {
    c.inbox.events.length = 0;
    c.sendCellChange(SHOP, 0, 0, 0);
    return (await c.waitEvent('WorldCellState', (v) => (v as Body).cellKey === SHOP)).value as Body;
  };
  return { joinAs, enter, cells: (server.world as unknown as { cells: CellStore }).cells };
}

test('finding 651: a far disable of a ref no quest touches hides it for its sender alone', async (t) => {
  const { joinAs, enter, cells } = await rig(t, true);
  const a = await joinAs('Ann');
  const b = await joinAs('Bea');
  a.sendEvent('ObjectEnabled', { ref: R(200), cellKey: SHOP, enabled: false });
  a.sendEvent('ObjectEnabled', { ref: R(100), cellKey: SHOP, enabled: false }); // a quest's: own already (OT3-265)
  await settle();
  assert.deepEqual(cells.getCached(SHOP)?.enabled ?? {}, {}, 'no shared row');
  const bea = await enter(b);
  assert.deepEqual((bea.disabled ?? []), [], 'the shopkeeper stands there for everyone else');
  const ann = await enter(a);
  assert.deepEqual([...(ann.disabled ?? [])].sort(), [QUEST, PLAIN], 'the sender keeps what their script did');
  // A later enable puts their own view back.
  a.sendEvent('ObjectEnabled', { ref: R(200), cellKey: SHOP, enabled: true });
  await settle();
  a.sendCellChange('0,0', 0, 0, 0);
  await settle();
  assert.deepEqual((await enter(a)).disabled ?? [], [QUEST]);
});

test('finding 651: with no quest tables at all the shared path stands (nothing says whose a toggle is)', async (t) => {
  const { joinAs, enter } = await rig(t, false);
  const a = await joinAs('Ann');
  const b = await joinAs('Bea');
  a.sendEvent('ObjectEnabled', { ref: R(200), cellKey: SHOP, enabled: false });
  await settle();
  assert.deepEqual((await enter(b)).disabled, [PLAIN]);
});
