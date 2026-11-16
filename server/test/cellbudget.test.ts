// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-578: a PlayerCellChange key was checked only as a 1-128 char string, and the only bound was
// 4096 distinct keys per SESSION, cleared by a reconnect. Each invented key leaves an authority
// Cell and cached CellDocs (with its eight neighbours for an exterior) that are never reclaimed.
// Now: an exterior off the content's grid is refused; a key the door table knows (or an exterior
// on the grid) is free; anything else counts against a per-ACCOUNT budget a reconnect keeps.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { DoorLinks, EXTERIOR_MARGIN } from '../src/core/doorlinks';
import { TestClient, tmpDataDir } from './helpers';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('DoorLinks: knows its cells; the exterior span plus a margin of sea', () => {
  const d = new DoorLinks({ links: { '0,0': ['inn a'], 'inn a': ['0,0'], '-3,4': ['inn b'] }, travel: ['5,-2'] });
  assert.equal(d.knows('Inn A'), true);
  assert.equal(d.knows('Nowhere'), false);
  assert.equal(d.exteriorInRange(-3 - EXTERIOR_MARGIN, 4 + EXTERIOR_MARGIN), true);
  assert.equal(d.exteriorInRange(5 + EXTERIOR_MARGIN + 1, 0), false);
  assert.equal(d.exteriorInRange(1000, 0), false);
  assert.equal(new DoorLinks({ links: { 'inn a': ['inn b'] } }).exteriorInRange(1000, 0), undefined, 'no exterior: no judgement');
});

async function boot(t: test.TestContext) {
  const tables = join(tmpDataDir(), 'phase-tables');
  mkdirSync(tables, { recursive: true });
  writeFileSync(join(tables, 'door-links.json'), JSON.stringify({ links: { '0,0': ['inn a'], 'inn a': ['0,0'] }, travel: [] }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { cellLoadsPer10s: 0, msgsPerSec: 1000, doorLinkCheck: 'off' } },
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  return server;
}

test('OT3-578: an exterior off the map is refused; one on it, and a known interior, are entered', async (t) => {
  const server = await boot(t);
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId } = await c.joinAsNew('Mapper');
  await c.waitEvent('PlayerList');
  const cell = () => server.api.cellOfPlayer?.(playerId);
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitUntil(() => cell() === '0,0', 'on the map');
  c.sendCellChange('1000,0', 0, 0, 0);
  c.sendCellChange('1,0', 8192, 0, 0); // a fence: the next cell in
  await c.waitUntil(() => cell() === '1,0', 'a neighbour');
  c.sendCellChange('1000,0', 0, 0, 0);
  await pause(100);
  assert.equal(cell(), '1,0', 'the invented exterior was never entered');
  c.sendCellChange('Inn A', 0, 0, 0);
  await c.waitUntil(() => cell() === 'Inn A', 'a known interior');
});

test('OT3-578: invented interiors are budgeted per account, and a reconnect does not refill it', async (t) => {
  const server = await boot(t);
  const a = await TestClient.connect(server.port);
  const { playerId } = await a.joinAsNew('Inventor');
  await a.waitEvent('PlayerList');
  const cell = (id: number) => server.api.cellOfPlayer?.(id);
  for (let i = 0; i < 256; i++) {
    a.sendCellChange(`Made Up ${i}`, 0, 0, 0);
    if (i % 50 === 49) await pause(50);
  }
  await a.waitUntil(() => cell(playerId) === 'Made Up 255', 'the budget is spent');
  a.sendCellChange('Made Up 256', 0, 0, 0);
  a.sendCellChange('Made Up 3', 0, 0, 0); // one it already named is free again
  await a.waitUntil(() => cell(playerId) === 'Made Up 3', 'a named one');
  assert.notEqual(cell(playerId), 'Made Up 256');
  a.close();
  await pause(100);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinExisting('Inventor');
  await b.waitEvent('PlayerList');
  const me = server.roster.inWorld().find((p) => p.accountKey === 'inventor')!;
  b.sendCellChange('Inn A', 0, 0, 0);
  await b.waitUntil(() => cell(me.id) === 'Inn A', 'known cells are never budgeted');
  b.sendCellChange('Made Up 257', 0, 0, 0);
  b.sendCellChange('0,0', 0, 0, 0);
  await b.waitUntil(() => cell(me.id) === '0,0', 'fence');
  b.sendCellChange('Made Up 257', 0, 0, 0);
  await pause(100);
  assert.equal(cell(me.id), '0,0', 'a reconnect is not a new budget');
});
