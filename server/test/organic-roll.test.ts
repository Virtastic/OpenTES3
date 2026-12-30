// OT3-1063 finding 137 (OT3-1607): a plant is rolled for each character from its record's levelled
// entries, at their level, when their copy is made (first open, and again after the 30-day regrowth),
// as vanilla rolls a plant at each regrowth. The shared row stays the peer's roll.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restockLevelled, rollContainer, rollLevelled, parseOrganicLoot, type LevList } from '../src/core/organic-loot.js';
import { containerView, expireOrganicViews, ORGANIC_REFILL_HOURS } from '../src/core/worldstate.js';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { CellStore, emptyCellDoc, lowerRowIds, pruneIdleViews, type CellDoc } from '../src/persist/cellstore.js';

const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]!; };
const lists: Record<string, LevList> = {
  random_pearl: { cn: 50, fl: 0, e: [['ingred_pearl_01', 1]] },
  random_lvl: { cn: 0, fl: 0, e: [['low', 1], ['low2', 1], ['mid', 5], ['high', 10]] },
  random_all: { cn: 0, fl: 2, e: [['low', 1], ['mid', 5], ['high', 10]] },
  random_each: { cn: 0, fl: 1, e: [['a', 1], ['b', 1]] },
  random_nest: { cn: 0, fl: 0, e: [['random_pearl', 1]] },
};

test('rollLevelled: chance-none on roll0to99, the highest level at or below the character, AllLevels, nesting', () => {
  assert.equal(rollLevelled(lists, 'random_pearl', 1, seq(0.49)), undefined, '49 < 50: nothing');
  assert.equal(rollLevelled(lists, 'random_pearl', 1, seq(0.5, 0)), 'ingred_pearl_01');
  assert.equal(rollLevelled(lists, 'random_lvl', 7, seq(0, 0.99)), 'mid', 'only the highest level <= 7');
  assert.equal(rollLevelled(lists, 'random_lvl', 2, seq(0, 0.99)), 'low2');
  assert.equal(rollLevelled(lists, 'random_lvl', 12, seq(0, 0)), 'high');
  assert.equal(rollLevelled(lists, 'random_all', 7, seq(0, 0.6)), 'mid', 'AllLevels: low and mid are both candidates');
  assert.equal(rollLevelled(lists, 'random_all', 7, seq(0, 0.1)), 'low');
  assert.equal(rollLevelled(lists, 'random_nest', 1, seq(0, 0, 0.3)), undefined, 'the nested list rolls its own chance-none');
  assert.equal(rollLevelled(lists, 'random_nest', 1, seq(0, 0, 0.7, 0)), 'ingred_pearl_01');
});

test('rollContainer: one roll per entry, one per unit with Each, plain items as they are', () => {
  assert.deepEqual(rollContainer([[1, 'random_pearl']], lists, 1, seq(0.9, 0)), [{ id: 'ingred_pearl_01', n: 1 }]);
  assert.deepEqual(rollContainer([[1, 'random_pearl']], lists, 1, seq(0.1)), []);
  assert.deepEqual(rollContainer([[3, 'random_pearl']], lists, 1, seq(0.9, 0)), [{ id: 'ingred_pearl_01', n: 3 }], 'no Each: one roll for all 3');
  assert.deepEqual(rollContainer([[-2, 'random_each']], lists, 1, seq(0, 0, 0, 0.9)), [{ id: 'a', n: 1 }, { id: 'b', n: 1 }], 'Each: a roll per unit');
  assert.deepEqual(rollContainer([[2, 'ingred_x']], lists, 1, seq(0)), [{ id: 'ingred_x', n: 2 }]);
  // Many characters, many rolls: about half the kollops hold a pearl, never all or none.
  let rng = 1; const lcg = () => ((rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648);
  let full = 0; for (let i = 0; i < 1000; i++) if (rollContainer([[1, 'random_pearl']], lists, 1, lcg).length) full++;
  assert.ok(full > 400 && full < 600, `${full} of 1000`);
  assert.equal(parseOrganicLoot({ lists: { X: { cn: 1, fl: 0, e: [['a', 1], 'bad'] } }, conts: { K: [[1, 'x'], 'bad'] }, refs: {} })!.conts.k!.length, 1);
});

test('a plant copy made from the character\'s own roll regrows (the roll is its base, not a deposit)', () => {
  // The shared row rolled empty; this character's own roll gave a pearl.
  const plant: any = { items: [], stateSeq: 2, organic: true };
  const v = containerView(plant, 'c1', false, true, 100, [{ id: 'ingred_pearl_01', n: 1 }]);
  assert.deepEqual(v.items, [{ id: 'ingred_pearl_01', n: 1 }], 'the copy holds the character\'s own roll');
  assert.deepEqual(plant.items, [], 'the shared row is untouched');
  // Not picked: still regrows after 30 days (the old code judged the pearl a deposit and kept it forever).
  assert.equal(expireOrganicViews(plant, 100 + ORGANIC_REFILL_HOURS), true);
  assert.equal(plant.views, undefined);
  // A put on top of the own roll is still storage.
  const w = containerView(plant, 'c1', false, true, 100, []);
  w.items.push({ id: 'daedric_helm', n: 1 });
  assert.equal(expireOrganicViews(plant, 100 + ORGANIC_REFILL_HOURS * 2), false);
});

test('ContainerOpen: each character sees their own roll of a known plant, re-rolled after the regrowth', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const PLANT = { __refnum: { index: 78, contentFile: 0 } };
  const CHEST = { __refnum: { index: 77, contentFile: 0 } };
  server.world.contentOrganic = (_cell, key) => key === 'c:78:0';
  const rolls: string[][] = [];
  let next = [{ id: 'ingred_pearl_01', n: 1 }];
  server.world.organicRoll = (_cell, key) => { if (key !== 'c:78:0') return undefined; rolls.push([key]); return next; };
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Picker');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  // The opener's claim seeds the shared row empty (the holder's roll was nothing).
  c.sendEvent('ContainerOpen', { ref: PLANT, cellKey: '0,0', contents: [] });
  const st = (await c.waitEvent('ContainerState')).value as { items: { id: string; n: number }[] };
  const cells = (server.world as unknown as { cells: CellStore }).cells, doc = await cells.get('0,0');
  const cont = doc.containers['c:78:0']!;
  assert.deepEqual(cont.items, [], 'the shared row stays the holder\'s roll');
  assert.equal(rolls.length, 1, 'rolled once for this character');
  assert.deepEqual(st.items.map((i) => [i.id, i.n]), [['ingred_pearl_01', 1]], 'the character sees their own roll');
  // A second open keeps the same copy (no re-roll before the regrowth).
  c.sendEvent('ContainerOpen', { ref: PLANT, cellKey: '0,0', contents: [] });
  await c.waitEvent('ContainerState');
  assert.equal(rolls.length, 1);
  // 30 days later the copy is dropped and rolled again (this time empty).
  const view = Object.values(cont.views!)[0]!;
  view.atH = (view.atH ?? 0) - ORGANIC_REFILL_HOURS - 1;
  cells.markDirty('0,0'); // changed by hand: the store has to hear of it (OT3-3142)
  next = [];
  c.sendEvent('ContainerOpen', { ref: PLANT, cellKey: '0,0', contents: [] });
  const st2 = (await c.waitEvent('ContainerState')).value as { items: unknown[] };
  assert.equal(rolls.length, 2, 're-rolled at the regrowth');
  assert.deepEqual(st2.items, []);
  // A plain chest is never rolled.
  c.sendEvent('ContainerOpen', { ref: CHEST, cellKey: '0,0', contents: [{ id: 'gold_001', n: 5 }] });
  await c.waitEvent('ContainerState');
  assert.equal(rolls.length, 2);
});

test('ContentTable: organic-loot.json gives a placed plant ref its record\'s entries', async () => {
  const { ContentTable } = await import('../src/core/content-table');
  const t = ContentTable.defaults();
  t.setOrganicLoot({ lists: { random_pearl: lists.random_pearl }, conts: { kollop_01: [[1, 'random_pearl']] }, refs: { 'Bitter Coast': { 'c:1:0': 'kollop_01' } } });
  assert.deepEqual(t.organicEntries('bitter coast', 'c:1:0'), [[1, 'random_pearl']]);
  assert.equal(t.organicEntries('bitter coast', 'c:2:0'), undefined);
  assert.equal(t.organicRefCount, 1);
});

// OT3-1861 (finding 417): the content files write `Misc_SoulGem_Lesser` and `bk_BookOfDaedra`; the
// engine names every item in lower case. The roll kept the file's spelling, so the character's copy
// held rows no client could name: the chest refilled itself while its takes went unreported, and a
// take that did arrive was refused as gone (the Mages Guild supply chest, live 2026-12-20 and -21).
const MIXED = { lists: { Random_Book: { cn: 0, fl: 0, e: [['bk_BookOfDaedra', 1]] } },
  conts: { supply: [[1, 'Random_Book'], [3, 'Misc_SoulGem_Lesser']] }, refs: { '0,0': { 'c:78:0': 'supply' } },
  restock: { trader: [[-2, 'Random_Book']] }, restockRefs: { '0,0': { 'c:9:0': 'trader' } } };

test('finding 417: a rolled item is in the engine\'s spelling, and its take is granted', async (t) => {
  const { ContentTable } = await import('../src/core/content-table');
  const table = ContentTable.defaults();
  table.setOrganicLoot(MIXED);
  const roll = () => rollContainer(table.organicEntries('0,0', 'c:78:0')!, table.organicLoot!.lists, 1, seq(0));
  assert.deepEqual(roll(), [{ id: 'bk_bookofdaedra', n: 1 }, { id: 'misc_soulgem_lesser', n: 3 }]);
  // A merchant's levelled restock comes from the same table.
  const stock: { id: string; n: number }[] = [];
  const lev = [{ l: 'random_book', n: 2, got: [] }];
  assert.equal(restockLevelled(stock, undefined, lev, table.organicLoot!.lists, 1, seq(0)), 2);
  assert.deepEqual(stock, [{ id: 'bk_bookofdaedra', n: 2 }]);

  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const SUPPLY = { __refnum: { index: 78, contentFile: 0 } };
  server.world.contentOrganic = () => true;
  server.world.organicRoll = roll;
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Picker');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  c.sendEvent('ContainerOpen', { ref: SUPPLY, cellKey: '0,0', contents: [] });
  await c.waitEvent('ContainerState');
  c.sendEvent('ContainerOpRequest', { ref: SUPPLY, cellKey: '0,0', opId: 1, op: 'take', itemId: 'misc_soulgem_lesser', n: 3 });
  const r = (await c.waitEvent('ContainerOpResult')).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, true, `the soul gems are the character's: ${r.reason}`);
});

test('finding 417: a row saved under the file\'s spelling is brought to the engine\'s when its cell loads', async () => {
  const dir = tmpDataDir();
  const a = new CellStore(dir);
  const doc = await a.get('0,0');
  doc.containers['c:78:0'] = { items: [{ id: 'gold_001', n: 5 }], stateSeq: 1, organic: true,
    views: { c1: { items: [{ id: 'Misc_SoulGem_Lesser', n: 3 }, { id: 'misc_soulgem_lesser', n: 1 }, { id: 'Generated:0x1b', n: 1 }], stateSeq: 2,
      roll: [{ id: 'Misc_SoulGem_Lesser', n: 3 }] } } };
  doc.containers['c:9:0'] = { items: [{ id: 'bk_BookOfDaedra', n: 2 }], stateSeq: 1, gold: 100, origin: [{ id: 'bk_BookOfDaedra', n: 2 }],
    levStock: [{ l: 'random_book', n: 2, got: [{ id: 'bk_BookOfDaedra', n: 2 }] }] };
  a.markDirty('0,0');
  await a.close();
  const b = new CellStore(dir);
  const got = (await b.get('0,0')).containers;
  assert.deepEqual(got['c:78:0']!.views!.c1!.items, [{ id: 'misc_soulgem_lesser', n: 4 }, { id: 'Generated:0x1b', n: 1 }]);
  assert.deepEqual(got['c:78:0']!.views!.c1!.roll, [{ id: 'misc_soulgem_lesser', n: 3 }]);
  assert.deepEqual([got['c:9:0']!.items[0]!.id, got['c:9:0']!.origin![0]!.id, got['c:9:0']!.levStock![0]!.got[0]!.id], Array(3).fill('bk_bookofdaedra'));
  assert.equal(lowerRowIds(await b.get('0,0')), 0, 'and once is enough');
  await b.close();
});

test('finding 1843: a plant that grew empty in the shared world is picked once a month too, however often its picker walks away and comes back', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const PLANT = { __refnum: { index: 78, contentFile: 0 } };
  server.world.contentOrganic = () => true;
  let rolls = 0;
  server.world.organicRoll = () => { rolls++; return [{ id: 'ingred_pearl_01', n: 1 }]; };
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Picker');
  const pick = async (opId: number): Promise<boolean> => {
    c.inbox.events.length = 0;
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    c.sendEvent('ContainerOpen', { ref: PLANT, cellKey: '0,0', contents: [] });
    await c.waitEvent('ContainerState');
    c.sendEvent('ContainerOpRequest', { ref: PLANT, cellKey: '0,0', opId, op: 'take', itemId: 'ingred_pearl_01', n: 1 });
    return ((await c.waitEvent('ContainerOpResult')).value as { ok: boolean }).ok;
  };
  assert.equal(await pick(1), true);
  // Out of sight: the cell is written and leaves the server's memory (evictClean), as it does whenever nobody is there.
  c.sendCellChange('elsewhere', 0, 0, 0);
  await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey: string }).cellKey === 'elsewhere');
  await server.flush();
  const cells = (server.world as unknown as { cells: { evictClean(k: string): boolean } }).cells;
  for (let i = 0; i < 50 && !cells.evictClean('0,0'); i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(await pick(2), false, 'it has not grown again');
  assert.equal(rolls, 1);
});

test('finding 1843: a plant nobody finished picking goes with its long idle picker; what somebody put into it stays', () => {
  const doc = emptyCellDoc(), roll = [{ id: 'ingred_pearl_01', n: 1 }];
  doc.containers['c:78:0'] = { items: [], stateSeq: 1, organic: true, views: {
    left: { items: [{ id: 'ingred_pearl_01', n: 1 }], stateSeq: 2, roll }, put: { items: [{ id: 'gold_001', n: 1 }], stateSeq: 2, roll } } };
  assert.equal(pruneIdleViews(doc, () => true), 1);
  assert.deepEqual(Object.keys(doc.containers['c:78:0']!.views!), ['put']);
});
