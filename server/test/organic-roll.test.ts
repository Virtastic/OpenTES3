// OT3-1063 finding 137 (OT3-1607): a plant is rolled for each character from its record's levelled
// entries, at their level, when their copy is made (first open, and again after the 30-day regrowth),
// as vanilla rolls a plant at each regrowth. The shared row stays the peer's roll.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollContainer, rollLevelled, parseOrganicLoot, type LevList } from '../src/core/organic-loot.js';
import { containerView, expireOrganicViews, ORGANIC_REFILL_HOURS } from '../src/core/worldstate.js';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { CellDoc } from '../src/persist/cellstore.js';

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
  const doc = await (server.world as unknown as { cells: { get(k: string): Promise<CellDoc> } }).cells.get('0,0');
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
