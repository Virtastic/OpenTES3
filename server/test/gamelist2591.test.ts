// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 2591): THE LIST OF GAME FILES CHANGED AND THE SERVER WAS KILLED. Rooms on disk got their new file numbers at
// once, rooms that were loaded with the next sweep (up to 45 s), and the new list was stamped between the two: killed there, the
// loaded rooms had the old numbers under the new stamp for good. What is on disk here is what a killed server leaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CellStore, type CellDoc } from '../src/persist/cellstore';
import { MANIFEST, TestClient, tmpDataDir } from './helpers';
import { startServer } from '../src/server';

const OLD = ['Morrowind.esm', 'TR.esm'], NEW = ['Morrowind.esm', 'Patch.esp', 'TR.esm'];
const ROOMS = ['loaded', 'away'], CHEST_OLD = 'c:7:1', CHEST_NEW = 'c:7:2';

async function world(): Promise<{ dir: string; store: CellStore }> {
  const dir = tmpDataDir(), seed = new CellStore(dir);
  await seed.ready();
  seed.setContentList(OLD);
  for (const room of ROOMS) {
    (await seed.get(room)).containers[CHEST_OLD] = { items: [{ id: 'potion_heal', n: 5 }], stateSeq: 1 };
    seed.markDirty(room);
  }
  await seed.close();
  const store = new CellStore(dir);
  await store.ready();
  await store.get('loaded');
  return { dir, store };
}
function onDisk(dir: string): { list: string[] | undefined; chests: string[][] } {
  const db = new DatabaseSync(join(dir, 'world', 'world.db'), { readOnly: true });
  try {
    const g = db.prepare('SELECT doc FROM world_global WHERE id = 1').get() as { doc: string };
    return { list: (JSON.parse(g.doc) as { content?: string[] }).content, chests: ROOMS.map((r) =>
      Object.keys((JSON.parse((db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(r) as { doc: string }).doc) as CellDoc).containers)) };
  } finally { db.close(); }
}

test('finding 2591: the loaded room, the other one and the new list are on disk together', async (t) => {
  const { dir, store } = await world();
  t.after(() => store.close());
  store.setContentList(NEW);
  assert.deepEqual(onDisk(dir), { list: NEW, chests: [[CHEST_NEW], [CHEST_NEW]] });
});

test('finding 2591: killed a moment later and started again, the chest of the room that was loaded is the same chest', async (t) => {
  const { dir, store } = await world();
  t.after(() => store.close());
  store.setContentList(NEW);
  await new Promise((r) => setTimeout(r, 50)); // the stamp's own write is through
  const killed = join(tmpDataDir(), 'copy');
  cpSync(dir, killed, { recursive: true });
  const again = new CellStore(killed);
  t.after(() => again.close());
  await again.ready();
  assert.equal(again.setContentList(NEW), null, 'it is the list it was stopped with');
  for (const room of ROOMS) assert.deepEqual((await again.get(room)).containers[CHEST_NEW]?.items, [{ id: 'potion_heal', n: 5 }], room);
});

test('finding 2591: when a room cannot be written, nothing of it is on disk: the old numbers and the old list, and the next try does it', async (t) => {
  const { dir, store } = await world();
  t.after(async () => { store.database.exec('DROP TRIGGER IF EXISTS boom'); await store.close(); });
  store.database.exec("CREATE TRIGGER boom BEFORE INSERT ON cells WHEN NEW.cellKey = 'loaded' BEGIN SELECT RAISE(ABORT, 'full'); END");
  assert.throws(() => store.setContentList(NEW));
  await store.flushAll(); // the sweep has nothing to write under the old list
  assert.deepEqual(onDisk(dir), { list: OLD, chests: [[CHEST_OLD], [CHEST_OLD]] });
  store.database.exec('DROP TRIGGER boom');
  store.setContentList(NEW);
  assert.deepEqual(onDisk(dir), { list: NEW, chests: [[CHEST_NEW], [CHEST_NEW]] });
});

// OT3-3533: the list was pinned before the world had taken it over, so the simulator's next hello did not try again.
test('finding 2591: a list that could not be taken over is taken over at the next hello of the simulator', async (t) => {
  const PASS = 'peer-secret-1', dir = tmpDataDir(), names = MANIFEST.map((e) => e.name);
  const seed = new CellStore(dir);
  await seed.ready();
  seed.setContentList(names);
  (await seed.get('away')).containers['c:7:2'] = { items: [{ id: 'potion_heal', n: 5 }], stateSeq: 1 };
  seed.markDirty('away');
  await seed.close();
  mkdirSync(join(dir, 'gamedata'), { recursive: true });
  for (const f of ['Morrowind.esm', 'Morrowind.bsa']) writeFileSync(join(dir, 'gamedata', f), 'x');
  const server = await startServer({ requireGameData: false, configOverride: { server: { password: PASS } }, dataDir: dir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const cells = server.world['cells'], changed = [MANIFEST[0]!, MANIFEST[1]!, { name: 'Patch.esp', size: 10, idx: 2 }, { ...MANIFEST[2]!, idx: 3 }];
  const hello = async (): Promise<TestClient> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.system = true;
    c.hello(changed);
    return c;
  };
  for (const op of ['INSERT', 'UPDATE']) cells.database.exec(`CREATE TRIGGER boom_${op} BEFORE ${op} ON cells BEGIN SELECT RAISE(ABORT, 'full'); END`);
  await (await hello()).waitDisconnect('BAD_PROTO');
  assert.deepEqual(cells.contentList(), names, 'nothing of it was taken over');
  for (const op of ['INSERT', 'UPDATE']) cells.database.exec(`DROP TRIGGER boom_${op}`);
  await (await hello()).waitJson('SessionHelloOk');
  assert.deepEqual(cells.contentList(), changed.map((e) => e.name));
  assert.deepEqual(Object.keys((await cells.get('away')).containers), ['c:7:3'], 'the room has the new file numbers');
});
