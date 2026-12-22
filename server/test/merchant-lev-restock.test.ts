// OT3-1063 finding 138 (OT3-1608): a merchant's restocking LEVELLED entries (random_food,
// random_scroll_all, random_iron_weapon, l_m_potion ...) are rolled again at each restock for the
// sold units, at the opener's level, as vanilla's ContainerStore::restock. Before, the first
// opener's roll came back as fixed stock (OT3-640): the same item, at that player's level, forever.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { seedLevStock, restockLevelled, reachableItems, parseOrganicLoot, type LevList } from '../src/core/organic-loot.js';
import { restockFixedStock, noteStockShort } from '../src/core/worldstate.js';
import type { CellDoc } from '../src/persist/cellstore.js';

const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]!; };
const lists: Record<string, LevList> = {
  random_food: { cn: 0, fl: 1, e: [['bread', 1], ['meat', 1]] },
  random_weapon: { cn: 0, fl: 0, e: [['iron_dagger', 1], ['steel_dagger', 10]] },
};

test('seedLevStock: the first-seen units each restocking levelled entry spawned', () => {
  const origin = [{ id: 'bread', n: 3 }, { id: 'meat', n: 1 }, { id: 'iron_dagger', n: 2 }, { id: 'apparatus', n: 1 }];
  const lev = seedLevStock(origin, [[-4, 'random_food'], [-2, 'random_weapon'], [3, 'random_food'], [-1, 'plain_item']], lists);
  assert.deepEqual(lev, [
    { l: 'random_food', n: 4, got: [{ id: 'bread', n: 3 }, { id: 'meat', n: 1 }] },
    { l: 'random_weapon', n: 2, got: [{ id: 'iron_dagger', n: 2 }] },
  ]);
  assert.deepEqual([...reachableItems(lists, 'random_weapon')].sort(), ['iron_dagger', 'steel_dagger']);
});

test('restockLevelled: the sold units are rolled afresh at the level; the held ones stay; origin follows', () => {
  const items = [{ id: 'iron_dagger', n: 0 }, { id: 'gold_001', n: 0 }].filter((i) => i.n > 0);
  const origin = [{ id: 'iron_dagger', n: 2 }];
  const lev = [{ l: 'random_weapon', n: 2, got: [{ id: 'iron_dagger', n: 2 }] }];
  // Both sold. The opener is level 12: the list gives the steel dagger now (frozen before: iron).
  const added = restockLevelled(items, origin, lev, lists, 12, seq(0, 0));
  assert.equal(added, 2);
  assert.deepEqual(items, [{ id: 'steel_dagger', n: 2 }]);
  assert.deepEqual(origin, [{ id: 'steel_dagger', n: 2 }], 'the sold iron daggers left origin, the new roll is first-seen');
  assert.deepEqual(lev[0]!.got, [{ id: 'steel_dagger', n: 2 }]);
  // Nothing sold: nothing changes.
  assert.equal(restockLevelled(items, origin, lev, lists, 12, seq(0)), 0);
  assert.deepEqual(items, [{ id: 'steel_dagger', n: 2 }]);
  // Each: one of four food units sold, one unit rolled.
  const food = [{ id: 'bread', n: 2 }, { id: 'meat', n: 1 }];
  const flev = [{ l: 'random_food', n: 4, got: [{ id: 'bread', n: 3 }, { id: 'meat', n: 1 }] }];
  assert.equal(restockLevelled(food, [], flev, lists, 1, seq(0, 0.9)), 1);
  assert.deepEqual(food, [{ id: 'bread', n: 2 }, { id: 'meat', n: 2 }]);
  assert.deepEqual(flev[0]!.got, [{ id: 'bread', n: 2 }, { id: 'meat', n: 2 }]);
});

test('fixed stock (OT3-640) leaves the levelled units alone: no refill of the old roll', () => {
  const cont = { items: [{ id: 'apparatus', n: 0 }].filter((i) => i.n > 0), stateSeq: 2, gold: 100,
    origin: [{ id: 'iron_dagger', n: 2 }, { id: 'apparatus', n: 1 }],
    levStock: [{ l: 'random_weapon', n: 2, got: [{ id: 'iron_dagger', n: 2 }] }] } as unknown as CellDoc['containers'][string];
  assert.equal(noteStockShort(cont, 'iron_dagger', 0, () => false), false, 'no fixed-stock timer for a levelled unit');
  assert.equal(noteStockShort(cont, 'apparatus', 0, () => false), true);
  const r = restockFixedStock(cont, 100, 72, () => false);
  assert.equal(r.added, 1);
  assert.deepEqual(cont.items, [{ id: 'apparatus', n: 1 }], 'only the fixed apparatus came back, not the iron daggers');
});

test('parseOrganicLoot reads the restock tables', () => {
  const t = parseOrganicLoot({ lists: lists, conts: {}, refs: {}, restock: { Fomesa: [[-4, 'random_weapon']] }, restockRefs: { '-2,-9': { 'c:1:0': 'fomesa' } } })!;
  assert.deepEqual(t.restock, { fomesa: [[-4, 'random_weapon']] });
  assert.deepEqual(t.restockRefs, { '-2,-9': { 'c:1:0': 'fomesa' } });
});

const MW = [process.env.OMW_MWDATA, join(process.cwd(), '..', 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
test('retail: the scanner lists the merchants\' restocking levelled entries and their refs', { skip: MW ? false : 'no retail masters' }, async () => {
  const { load, organicLoot } = await import('../tools/scan-quests.mjs' as string) as { load: (f: string[]) => Record<string, never>; organicLoot: (...a: unknown[]) => { lists: Record<string, LevList>; restock: Record<string, [number, string][]>; restockRefs: Record<string, Record<string, string>> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = load(defaultContentList(MW!));
  const t = organicLoot(db.placed, db.organic, db.contItems, db.levItems, db.actorItems);
  assert.deepEqual(t.restock['fomesa tharys'], [[-4, 'random_iron_weapon'], [-3, 'random_weapon_melee_basic']]);
  assert.ok(t.lists['random_food'] && t.lists['random_iron_weapon'], 'the lists are in the table');
  assert.ok(Object.values(t.restockRefs).some((r) => Object.values(r).includes('boderi farano')), 'Boderi Farano\'s placed ref');
  assert.deepEqual(t.restock['boderi farano'], [[-10, 'random_food']]);
  assert.ok(Object.keys(t.restock).length >= 47, `${Object.keys(t.restock).length} actors`);
});
