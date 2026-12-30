// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 2590): A PACK ANIMAL BETWEEN TWO ROOMS WHEN THE SERVER IS KILLED. Its record and what it carries are in the
// record of the room it stands in. It walks on: both rooms change in memory and the sweep writes them up to 45 s later. But whoever
// picks something up or lays it down has that ONE room written at once. Killed after that, the server had the animal with all it
// carried in neither room, or in both. What is on disk here is what a killed server leaves: nothing is flushed before it is read.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { groupWorld, until, GROUP_CELL as HERE, contentRef, type Body, type Friend, type GroupWorld } from './partygroup';
import { tmpDataDir } from './helpers';
import { CellStore, type CellDoc } from '../src/persist/cellstore';
import { WorldState } from '../src/core/worldstate';
import { Roster } from '../src/core/players';

const NEXT = '1,0', FAR = '2,0', RAT = 'n:5', TRADER = 'c:77:1';

function onDisk(dir: string, cellKey: string): CellDoc | undefined {
  const db = new DatabaseSync(join(dir, 'world', 'world.db'), { readOnly: true });
  try {
    const row = db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cellKey) as { doc: string } | undefined;
    return row && JSON.parse(row.doc) as CellDoc;
  } finally { db.close(); }
}
/** `key` in every room on disk that has it: the room, and how many potions it carries there. */
const found = (dir: string, key: string): string[] => [HERE, NEXT, FAR].flatMap((c) => {
  const pack = onDisk(dir, c)?.containers[key];
  return pack ? [`${c}: ${pack.items.reduce((n, i) => n + i.n, 0)}`] : [];
});

// ---- the store and the move, step by step

async function rooms(t: TestContext): Promise<{ dir: string; cells: CellStore; world: WorldState }> {
  const dir = tmpDataDir(), cells = new CellStore(dir);
  t.after(() => cells.close());
  await cells.ready();
  const doc = await cells.get(HERE);
  doc.placed[RAT] = { netId: 5, recordId: 'rat_pack_rerlas', cellKey: HERE, x: 1, y: 1, z: 0, rotZ: 0, count: 1, actor: true, owner: { charId: 'avis', at: Date.now(), pet: true } } as never;
  for (const k of [RAT, TRADER]) doc.containers[k] = { items: [{ id: 'potion_heal', n: 5 }], stateSeq: 1 };
  cells.markDirty(HERE);
  await cells.flushAll();
  return { dir, cells, world: new WorldState(new Roster(), cells) };
}
/** Somebody picks something up in `cellKey`: that room is written, at once. */
async function pickup(cells: CellStore, cellKey: string): Promise<void> {
  const doc = await cells.get(cellKey);
  (doc.taken ??= {})['c:900:1'] = ['stranger'];
  cells.markDirty(cellKey);
  cells.commitWithIntent([cellKey], 'item_move', undefined);
}

type Move = (w: WorldState, from: string, to: string) => Promise<boolean>;
const WALKS: [string, string, Move][] = [
  ['a bought pack animal', RAT, (w, from, to) => w['rehomeNet'](from, to, RAT)],
  ['a trader', TRADER, (w, from, to) => w['rehomeActorRow'](from, to, TRADER)],
];
for (const [who, key, move] of WALKS) {
  for (const at of [HERE, NEXT]) {
    test(`finding 2590: ${who} walks on and something is picked up in ${at === HERE ? 'the room it left' : 'the room it came to'}: on disk it is in one room`, async (t) => {
      const { dir, cells, world } = await rooms(t);
      await move(world, HERE, NEXT);
      assert.deepEqual(found(dir, key), [`${HERE}: 5`], 'the walk alone writes nothing');
      await pickup(cells, at);
      assert.deepEqual(found(dir, key), [`${NEXT}: 5`]);
    });
  }
  test(`finding 2590: ${who}: picked up at any moment while the walk is under way`, async (t) => {
    for (const at of [HERE, NEXT]) for (let turns = 0; turns < 8; turns++) {
      const { dir, cells, world } = await rooms(t);
      await cells.get(NEXT);
      const walk = move(world, HERE, NEXT);
      for (let i = 0; i < turns; i++) await Promise.resolve();
      cells.markDirty(at);
      cells.commitWithIntent([at], 'item_move', undefined);
      assert.equal(found(dir, key).length, 1, `${at}, after ${turns} turns: ${JSON.stringify(found(dir, key))}`);
      await walk;
      await pickup(cells, at);
      assert.deepEqual(found(dir, key), [`${NEXT}: 5`]);
    }
  });
}

test('finding 2590: through two borders before anything is written', async (t) => {
  for (const at of [HERE, NEXT, FAR]) {
    const { dir, cells, world } = await rooms(t);
    await world['rehomeNet'](HERE, NEXT, RAT);
    await world['rehomeNet'](NEXT, FAR, RAT);
    await pickup(cells, at);
    assert.deepEqual(found(dir, RAT), [`${FAR}: 5`], at);
  }
});

test('finding 2590: a single room written on its own (a reset) takes the other with it', async (t) => {
  const { dir, cells, world } = await rooms(t);
  await world['rehomeNet'](HERE, NEXT, RAT);
  await cells.flushKey(HERE);
  assert.deepEqual(found(dir, RAT), [`${NEXT}: 5`]);
});

test('finding 2590: a write that fails leaves both rooms as they were, and they still belong together', async (t) => {
  const { dir, cells, world } = await rooms(t);
  await world['rehomeNet'](HERE, NEXT, RAT);
  cells.database.exec(`CREATE TRIGGER boom BEFORE INSERT ON cells WHEN NEW.cellKey = '${NEXT}' BEGIN SELECT RAISE(ABORT, 'full'); END`);
  assert.throws(() => cells.commitWithIntent([HERE], 'item_move', undefined));
  await cells.flushKey(HERE);
  assert.deepEqual(found(dir, RAT), [`${HERE}: 5`]);
  cells.database.exec('DROP TRIGGER boom');
  await pickup(cells, HERE);
  assert.deepEqual(found(dir, RAT), [`${NEXT}: 5`]);
});

test('finding 2590: the sweep cannot write the room it came to: item moves in every other room are still written, and the walk is completed when it can', async (t) => {
  const { dir, cells, world } = await rooms(t);
  const other = await cells.get('8,8'); // another animal, elsewhere, in the same sweep
  other.placed['n:7'] = { netId: 7, recordId: 'rat_pack_rerlas', cellKey: '8,8', x: 1, y: 1, z: 0, rotZ: 0, count: 1, actor: true, owner: { charId: 'brannoc', at: Date.now(), pet: true } } as never;
  await world['rehomeNet'](HERE, NEXT, RAT);
  await world['rehomeNet']('8,8', '9,8', 'n:7');
  cells.database.exec(`CREATE TRIGGER boom BEFORE INSERT ON cells WHEN NEW.cellKey = '${NEXT}' BEGIN SELECT RAISE(ABORT, 'full'); END`);
  await cells.flushAll();
  const wrote: string[] = [];
  (await cells.get(HERE)).moved['c:900:1'] = { x: 1, y: 1, z: 1, rotZ: 0 };
  cells.markDirty(HERE);
  cells.commitWithIntent([HERE], 'item_move', undefined, (c) => wrote.push(c.key));
  assert.deepEqual(wrote, [HERE], 'the room it left is tied to nothing any more');
  assert.ok(onDisk(dir, HERE)?.moved['c:900:1'], 'and is on disk');
  wrote.length = 0;
  for (const room of ['8,8', '9,8']) cells.markDirty(room);
  cells.commitWithIntent(['8,8'], 'item_move', undefined, (c) => wrote.push(c.key));
  assert.deepEqual(wrote, ['8,8'], 'nor are the rooms of an animal elsewhere');
  cells.database.exec('DROP TRIGGER boom');
  await cells.flushAll();
  assert.deepEqual(found(dir, RAT), [`${NEXT}: 5`]);
});

test('finding 2590: what it costs: to and fro writes nothing, the next pickup the two rooms once, and a creature that carries nothing ties no rooms', async (t) => {
  const { dir, cells, world } = await rooms(t);
  const wrote: string[][] = [];
  const pick = async (cellKey: string): Promise<void> => {
    const now: string[] = [];
    await cells.get(cellKey);
    cells.markDirty(cellKey);
    cells.commitWithIntent([cellKey], 'item_move', undefined, (c) => now.push(c.key));
    wrote.push(now.sort());
  };
  for (let i = 0; i < 10; i++) { await world['rehomeNet'](HERE, NEXT, RAT); await world['rehomeNet'](NEXT, HERE, RAT); }
  assert.deepEqual(found(dir, RAT), [`${HERE}: 5`]);
  await pick(HERE);
  await pick(HERE);
  const doc = await cells.get(HERE);
  doc.placed['n:6'] = { netId: 6, recordId: 'mudcrab', cellKey: HERE, x: 1, y: 1, z: 0, rotZ: 0, count: 1, actor: true } as never;
  await world['rehomeNet'](HERE, NEXT, 'n:6');
  await pick(HERE);
  assert.deepEqual(wrote, [[HERE, NEXT], [HERE], [HERE]]);
});

// ---- a whole server

const ask = { tempId: 0, actor: true, recordId: 'rat_pack_rerlas', cellKey: HERE, x: 4100, y: 4096, z: 0, rotZ: 0, count: 1 };
/** Bought, and five potions put on it. */
async function buys(w: GroupWorld, f: Friend): Promise<number> {
  w.peer.ws.on('message', () => {
    const asks = w.peer.inbox.events.filter((x) => x.name === 'ContainerSeedAsk');
    w.peer.inbox.events = w.peer.inbox.events.filter((e) => e.name !== 'ContainerSeedAsk');
    for (const e of asks) {
      const v = e.value as Body;
      w.peer.sendEvent('ContainerOpen', { cellKey: v['cellKey'] as string, net: v['net'] as number, contents: [], gold: 0 });
    }
  });
  f.c.sendEvent('ObjectSpawnRequest', ask);
  await w.peer.waitEvent('QuestSpawn');
  w.peer.sendEvent('ObjectSpawnRequest', { ...ask, tempId: 7, forId: f.id });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 7)).value as { netId: number }).netId;
  f.c.sendEvent('ActorAI', { cellKey: HERE, net, follow: f.id });
  await until(() => w.server.world['followedBy'].get(`n:${net}`)?.charId === f.charId, 'the rat follows', 3000);
  w.server.playerStore.update(f.charId, (d) => { d.inventory = [{ id: 'potion_heal', n: 5 }]; });
  f.c.sendEvent('ContainerOpen', { cellKey: HERE, net, contents: [], gold: 0 });
  await f.c.waitEvent('ContainerState');
  f.c.sendEvent('ContainerOpRequest', { cellKey: HERE, net, opId: 1, op: 'put', itemId: 'potion_heal', n: 5 });
  assert.equal(((await f.c.waitEvent('ContainerOpResult')).value as Body)['ok'], true);
  return net;
}
/** Lays a coin down where they stand. */
async function drops(w: GroupWorld, f: Friend, cellKey: string): Promise<void> {
  w.server.playerStore.update(f.charId, (d) => { d.inventory = [{ id: 'gold_001', n: 5 }]; });
  const x = Number(cellKey.split(',')[0]) * 8192 + 4096;
  f.c.sendEvent('ObjectSpawnRequest', { tempId: 31, recordId: 'gold_001', cellKey, x, y: 4096, z: 0, rotZ: 0, count: 1, fromInventory: true });
  await f.c.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 31);
}

for (const at of [HERE, NEXT]) {
  test(`finding 2590: the pack animal follows its owner over the border, a stranger lays something down in ${at === HERE ? 'the square it left' : 'the square it came to'}, the server is killed: it is there once, with its load`, async (t) => {
    const w = await groupWorld(t);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    const net = await buys(w, a);
    if (at === NEXT) await w.walk(b, NEXT);
    w.peer.sendEvent('ActorCellChange', { cellKey: HERE, epoch: w.epoch, net, toCellKey: NEXT, x: 8300, y: 4096, z: 0 });
    await until(() => w.server.world['cells'].getCached(NEXT)?.placed[`n:${net}`] !== undefined, 'it is over the border', 3000);
    await drops(w, b, at);
    assert.deepEqual(found(w.dataDir, `n:${net}`), [`${NEXT}: 5`]);
    assert.deepEqual([HERE, NEXT].filter((c) => onDisk(w.dataDir, c)?.placed[`n:${net}`] !== undefined), [NEXT]);
  });
}

// A room is also written at once when the last player in it leaves, so nobody has to touch an item. The sim peer stands in HERE.
for (const how of ['walks on out of', 'closes the page in']) {
  test(`finding 2590: the owner alone ${how} the room the animal has just come to: it is there once, with its load`, async (t) => {
    const w = await groupWorld(t);
    const a = await w.join('Avis');
    const net = await buys(w, a), key = `n:${net}`, on = (c: string) => onDisk(w.dataDir, c)?.placed[key] !== undefined;
    await w.walk(a, NEXT);
    w.peer.sendEvent('ActorCellChange', { cellKey: HERE, epoch: w.epoch, net, toCellKey: NEXT, x: 8300, y: 4096, z: 0 });
    await until(() => w.server.world['cells'].getCached(NEXT)?.placed[key] !== undefined, 'it is over the border', 3000);
    assert.deepEqual([HERE, NEXT].filter(on), [HERE], 'the walk itself writes nothing');
    if (how === 'walks on out of') await w.walk(a, FAR); else a.c.close();
    await until(() => on(NEXT), 'the room they left is written', 3000);
    assert.deepEqual(found(w.dataDir, key), [`${NEXT}: 5`]);
    assert.deepEqual([HERE, NEXT, FAR].filter(on), [NEXT]);
  });
}

test('finding 2590: the animal is over the border first and its owner, alone, follows: it is there once, with its load', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  const net = await buys(w, a), key = `n:${net}`, on = (c: string) => onDisk(w.dataDir, c)?.placed[key] !== undefined;
  await w.walk(a, NEXT);
  await w.server.world['rehomeNet'](HERE, NEXT, key);
  await w.server.world['cells'].flushAll();
  assert.deepEqual([HERE, NEXT, FAR].filter(on), [NEXT]);
  await w.server.world['rehomeNet'](NEXT, FAR, key);
  await w.walk(a, FAR);
  await until(() => !on(NEXT), 'the room they left is written', 3000);
  assert.deepEqual(found(w.dataDir, key), [`${FAR}: 5`]);
  assert.deepEqual([HERE, NEXT, FAR].filter(on), [FAR]);
});

test('finding 2590: a trader of the game files, his stock and his purse, the same', async (t) => {
  const w = await groupWorld(t);
  const b = await w.join('Brannoc');
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(77) as never, cellKey: HERE, contents: [{ id: 'potion_heal', n: 5 }], gold: 300 });
  await until(() => w.server.world['cells'].getCached(HERE)?.containers[TRADER] !== undefined, 'his row', 3000);
  await w.server.world['cells'].flushAll();
  w.peer.sendEvent('ActorCellChange', { cellKey: HERE, epoch: w.epoch, ref: contentRef(77), toCellKey: NEXT, x: 8300, y: 4096, z: 0 });
  await until(() => w.server.world['cells'].getCached(NEXT)?.containers[TRADER] !== undefined, 'he is over the border', 3000);
  await drops(w, b, HERE);
  assert.deepEqual(found(w.dataDir, TRADER), [`${NEXT}: 5`]);
  assert.equal(onDisk(w.dataDir, NEXT)?.containers[TRADER]?.gold, 300);
});

test('finding 2590: a companion whose pack is on the character: whom they follow, their script\'s own numbers and what a script switched on', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  const cells = w.server.world['cells'], doc = await cells.get(HERE), key = 'c:78:1';
  (doc.follows ??= {})[key] = { charId: a.charId };
  (doc.memberVars ??= {})[key] = { companion: 1 };
  (doc.enabled ??= {})[key] = true;
  cells.markDirty(HERE);
  w.server.world['hydrateFollows'](HERE, doc);
  await cells.flushAll();
  w.peer.sendEvent('ActorCellChange', { cellKey: HERE, epoch: w.epoch, ref: contentRef(78), toCellKey: NEXT, x: 8300, y: 4096, z: 0 });
  await until(() => cells.getCached(NEXT)?.follows?.[key] !== undefined, 'they are over the border', 3000);
  await drops(w, b, HERE);
  const has = (cellKey: string): unknown[] => { const d = onDisk(w.dataDir, cellKey); return [d?.follows?.[key]?.charId, d?.memberVars?.[key]?.['companion'], d?.enabled?.[key]]; };
  assert.deepEqual(has(HERE), [undefined, undefined, undefined]);
  assert.deepEqual(has(NEXT), [a.charId, 1, true]);
});
