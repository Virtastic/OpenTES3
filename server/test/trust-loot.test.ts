// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-585: loot provenance claims. A container regrows per character only when the CONTENT says
// it is organic or respawning (not when its opener says so); one thief's pickpocket flood fills
// only their own share of the pending rolls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ContentTable } from '../src/core/content-table';
import { PickpocketRolls } from '../src/core/pickpocket';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { Player } from '../src/core/players';
import type { CellDoc } from '../src/persist/cellstore';

test('content table: organic refs are the [x, y, z, 1] marks; an unmarked table says nothing', async () => {
  const { refPositions } = await import('../tools/scan-quests.mjs' as string) as { refPositions: (p: unknown, k: unknown, o?: Set<string>) => unknown };
  const old = ContentTable.defaults();
  old.setRefPositions({ '0,0': { 'c:5:0': [1, 2, 3] } });
  assert.equal(old.refOrganic('0,0', 'c:5:0'), undefined, 'a table scanned before the flag: unknown');
  const t = ContentTable.defaults();
  t.setRefPositions({ '0,0': { 'c:5:0': [1, 2, 3, 1], 'c:6:0': [4, 5, 6] } });
  assert.equal(t.refOrganic('0,0', 'c:5:0'), true);
  assert.equal(t.refOrganic('0,0', 'c:6:0'), false);
  assert.equal(t.refOrganic('0,0', 'n:12'), false, 'a placed net object is never a plant');
  assert.deepEqual(t.refPosition('0,0', 'c:5:0'), { x: 1, y: 2, z: 3 }, 'the mark does not disturb the position');
  // The scanner writes the mark for a CONT flagged Organic / Respawns.
  const placed = new Map([['c:1:0', { id: 'flora_x', cell: '0,0', pos: [1.2, 2, 3] }], ['c:2:0', { id: 'chest_x', cell: '0,0', pos: [4, 5, 6] }]]);
  const kinds = new Map([['flora_x', 'CONT'], ['chest_x', 'CONT']]);
  assert.deepEqual(refPositions(placed, kinds, new Set(['flora_x'])), { '0,0': { 'c:1:0': [1, 2, 3, 1], 'c:2:0': [4, 5, 6, 0] } }); // finding 655: a plain container is marked 0
});

test('ContainerOpen organic:true on a chest the content calls plain does not make it regrow', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const CHEST = { __refnum: { index: 77, contentFile: 0 } };
  const PLANT = { __refnum: { index: 78, contentFile: 0 } };
  server.world.contentOrganic = (_cell, key) => key === 'c:78:0';
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Looter');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  c.sendEvent('ContainerOpen', { ref: CHEST, cellKey: '0,0', contents: [{ id: 'gold_001', n: 40 }], organic: true });
  await c.waitEvent('ContainerState');
  c.sendEvent('ContainerOpen', { ref: PLANT, cellKey: '0,0', contents: [{ id: 'ingred_x', n: 2 }] }); // an old client says nothing
  await c.waitEvent('ContainerState');
  const doc = await (server.world as unknown as { cells: { get(k: string): Promise<CellDoc> } }).cells.get('0,0');
  assert.equal(doc.containers['c:77:0']?.organic, undefined, 'the looter\'s claim made a chest regrow');
  assert.equal(doc.containers['c:78:0']?.organic, true, 'the content\'s plant regrows');
  // A row a claim flagged before the table knew better is put right on the next open.
  doc.containers['c:77:0']!.organic = true;
  c.sendEvent('ContainerOpen', { ref: CHEST, cellKey: '0,0', contents: [{ id: 'gold_001', n: 40 }] });
  await c.waitEvent('ContainerState');
  assert.equal(doc.containers['c:77:0']?.organic, undefined);
  // A human-placed object's declared contents never become the row by the silent-peer fallback.
  doc.placed['n:900'] = { netId: 900, recordId: 'barrel_01', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1, byId: 1, byAccount: 'acct' } as never;
  doc.placed['n:901'] = { netId: 901, recordId: 'barrel_01', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1, byId: 1 } as never;
  const seedable = (k: string) => (server.world as unknown as { fallbackSeedable(c: string, k: string): Promise<boolean> }).fallbackSeedable('0,0', k);
  assert.equal(await seedable('n:900'), false, 'a player\'s placement');
  assert.equal(await seedable('n:901'), true, 'a server placement');
});

test('PickpocketRolls: one thief\'s flood does not leave everyone else unrolled', async () => {
  const sent: unknown[] = [];
  const holder = { id: 1, system: true, name: 'peer', charId: '', peer: { sendEvent: () => { sent.push(1); } } } as unknown as Player;
  const thief = { id: 2, system: false, name: 'flood', charId: 'c2' } as unknown as Player;
  const honest = { id: 3, system: false, name: 'honest', charId: 'c3' } as unknown as Player;
  const rolls = new PickpocketRolls({ holderOf: () => 1, player: (id) => (id === 1 ? holder : undefined), schedule: () => ({ cancel: () => {} }) });
  const ref = { kind: 'ref' as const, index: 91, contentFile: 0, key: 'c:91:0' };
  const flood = Array.from({ length: PickpocketRolls.MAX_PENDING + 10 }, () => rolls.roll(thief, ref, '0,0', 'ring_x', 1));
  assert.ok(rolls.pendingCount <= PickpocketRolls.MAX_PENDING_PER_THIEF, `${rolls.pendingCount} of one thief's rolls pending`);
  void rolls.roll(honest, ref, '0,0', 'ring_x', 1);
  assert.equal(rolls.pendingCount, PickpocketRolls.MAX_PENDING_PER_THIEF + 1, 'the honest thief is still rolled');
  assert.equal(await flood.at(-1), 'detected', 'the flooder\'s own excess is not a free take');
});
