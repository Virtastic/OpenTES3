// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 655: ONLY A CONTAINER HOLDS ANYTHING. A first open the sim peer does not answer in
// time falls back to the opener's own list, for a ref the game files place (OT3-322). But the peer
// never answers for a door, a lever or a cup (it has no contents to read), and those have a place
// in the files too: a modified client that "opened" a door made its own list the door's contents
// and took any item it liked out of it. The scan now marks the containers, and only those fall back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import type { CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const fakeChild = (): ChildProcess => Object.assign(new EventEmitter(), { pid: 4246, stdout: null, stderr: null, kill: () => true }) as unknown as ChildProcess;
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

// Finding 656: A CELL THE SIMULATOR IS ABOUT TO HOLD. A player who has just joined stands for a second
// or two in a cell nobody holds yet (server.ts JOIN_SETTLE_MS, then the next pass). A first open there
// was believed outright, for any ref, existing or not: log in, name a hundred chests that are not
// there, take what you wrote into them.
test('finding 656: a first open right after a login waits for the simulator like any other', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-secret-656' } } as never, simPeerSpawner: () => fakeChild() });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  server.config.simPeer.binary = '/bin/true';
  const peer = await TestClient.simPeer(server.port, 'peer-secret-656', 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Mallory');
  c.sendCellChange('9,9', 9 * 8192 + 100, 9 * 8192 + 100, 0);
  const claim = [{ id: 'daedric dai-katana', n: 1 }];
  c.sendEvent('ContainerOpen', { ref: R(1), cellKey: '9,9', contents: claim });
  c.sendEvent('ContainerOpen', { ref: R(2), cellKey: '9,9', contents: claim });
  await new Promise((r) => setTimeout(r, 300));
  const rows = () => (server.world as unknown as { cells: CellStore }).cells.getCached('9,9')?.containers ?? {};
  assert.equal(server.world.holderOf('9,9'), undefined, 'nobody holds the cell yet');
  assert.deepEqual(rows(), {}, 'and nobody\'s word fills a chest');
  // The simulator gets the cell, is asked, and its answer is what the opener sees.
  await peer.waitEvent('ContainerSeedAsk', (v) => (v as { ref: { __refnum: { index: number } } }).ref.__refnum.index === 1, 15_000);
  peer.sendEvent('ContainerOpen', { ref: R(1), cellKey: '9,9', contents: [{ id: 'ash_yam', n: 2 }] });
  const st = (await c.waitEvent('ContainerState')).value as { items: unknown };
  assert.deepEqual(st.items, [{ id: 'ash_yam', n: 2 }]);
  // The made-up one is never answered: nothing comes of it.
  await new Promise((r) => setTimeout(r, 3_500));
  assert.equal(rows()['c:2:0'], undefined);
});

test('finding 656: in the chargen rooms, which nobody simulates, only a chest the files put there is filled', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const ROOM = 'seyda neen, census and excise office';
  const table = ContentTable.defaults();
  table.setRefPositions({ [ROOM]: { 'c:77:0': [0, 0, 0], 'c:78:0': [0, 0, 0, 0] } });
  Object.assign(server.world, { simExpected: () => true, contentRefsKnown: () => true,
    contentRefPos: (cell: string, key: string) => table.refPosition(cell, key), contentContainer: (cell: string, key: string) => table.refContainer(cell, key),
    contentActorCell: (key: string) => (key === 'c:90:0' ? 'balmora' : undefined) });
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Mallory');
  c.sendCellChange(ROOM, 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  for (const i of [77, 78, 90, 99]) c.sendEvent('ContainerOpen', { ref: R(i), cellKey: ROOM, contents: [{ id: 'iron dagger', n: 1 }] });
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(Object.keys((server.world as unknown as { cells: CellStore }).cells.getCached(ROOM)?.containers ?? {}), ['c:78:0']);
});
