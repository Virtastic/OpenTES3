// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 655: ONLY A CONTAINER HOLDS ANYTHING. A first open the sim peer does not answer in
// time falls back to the opener's own list, for a ref the game files place (OT3-322). But the peer
// never answers for a door, a lever or a cup (it has no contents to read), and those have a place
// in the files too: a modified client that "opened" a door made its own list the door's contents
// and took any item it liked out of it. The scan now marks the containers, and only those fall back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import type { CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const R = (i: number) => ({ __refnum: { index: i, contentFile: 0 } });

test('finding 655: a door the simulator says nothing about never becomes a container of the opener\'s claim', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-secret-655' }, economy: { containerSeedWaitMs: 100 } } as never });
  t.after(() => server.close());
  // 77 = a door, 78 = a chest, 79 = a plant, as the scan writes them.
  const table = ContentTable.defaults();
  table.setRefPositions({ '0,0': { 'c:77:0': [0, 0, 0], 'c:78:0': [0, 0, 0, 0], 'c:79:0': [0, 0, 0, 1] } });
  server.world.contentRefPos = (cell, key) => table.refPosition(cell, key);
  server.world.contentContainer = (cell, key) => table.refContainer(cell, key);
  const peer = await TestClient.simPeer(server.port, 'peer-secret-655');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Mallory');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  const cells = (server.world as unknown as { cells: CellStore }).cells;
  const open = async (i: number) => {
    c.sendEvent('ContainerOpen', { ref: R(i), cellKey: '0,0', contents: [{ id: 'daedric dai-katana', n: 1 }] });
    await new Promise((r) => setTimeout(r, 400));
    return cells.getCached('0,0')?.containers[`c:${i}:0`]?.items;
  };
  assert.equal(await open(77), undefined, 'a door holds nothing');
  // A real container the peer is late for still opens (OT3-278).
  assert.deepEqual(await open(78), [{ id: 'daedric dai-katana', n: 1 }]);
  assert.deepEqual(await open(79), [{ id: 'daedric dai-katana', n: 1 }]);
});

test('finding 655: the scan marks containers, and a table from before the mark says nothing', async () => {
  const { refPositions } = await import('../tools/scan-quests.mjs' as string) as { refPositions: (p: unknown, k: unknown, o?: Set<string>) => unknown };
  const at = { cell: '0,0', pos: [1, 2, 3] };
  const placed = new Map([['c:1:0', { id: 'flora_x', ...at }], ['c:2:0', { id: 'chest_x', ...at }], ['c:3:0', { id: 'door_x', ...at }], ['c:4:0', { id: 'cup_x', ...at }]]);
  const kinds = new Map([['flora_x', 'CONT'], ['chest_x', 'CONT'], ['door_x', 'DOOR'], ['cup_x', 'MISC']]);
  const out = refPositions(placed, kinds, new Set(['flora_x'])) as Record<string, Record<string, unknown>>;
  assert.deepEqual(out, { '0,0': { 'c:1:0': [1, 2, 3, 1], 'c:2:0': [1, 2, 3, 0], 'c:3:0': [1, 2, 3], 'c:4:0': [1, 2, 3] } });
  const t = ContentTable.defaults();
  t.setRefPositions(out);
  assert.deepEqual(['c:1:0', 'c:2:0', 'c:3:0', 'c:4:0', 'c:9:0', 'n:1'].map((k) => t.refContainer('0,0', k)), [true, true, false, false, undefined, undefined]);
  assert.deepEqual(['c:1:0', 'c:2:0', 'c:3:0'].map((k) => t.refOrganic('0,0', k)), [true, false, false]);
  const old = ContentTable.defaults();
  old.setRefPositions({ '0,0': { 'c:1:0': [1, 2, 3, 1], 'c:3:0': [1, 2, 3] } });
  assert.equal(old.refContainer('0,0', 'c:3:0'), undefined, 'scanned before the mark: unknown');
});
