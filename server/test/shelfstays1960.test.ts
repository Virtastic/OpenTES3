// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1960: what a trader always has in stock was gone for everybody for 24 game hours once somebody had bought
// it; in the original a purchase never takes it off the shelf. Behind [economy] restockingStays. The pages that are gone in the
// same second are in everyplace1500.test.ts ("1960:"), a trader on a walk in packrestock1764.test.ts.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { shelfFloor } from '../src/core/worldstate';
import { loadConfig } from '../src/config';
import { startServer } from '../src/server';
import type { CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const REF = { __refnum: { index: 96, contentFile: 0 } }, CELL = '0,0', GOLD = 'gold_001';
type Row = { id: string; n: number; st?: { soul?: string; n?: number }[] };
type Counts = Record<string, number>;
const STOCK: Row[] = [{ id: 'potion_cure', n: 3 }, { id: 'arrow', n: 10 }, { id: 'silver dagger', n: 1 }];

async function shop(t: TestContext, stays = true, values?: Counts) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, pickpocketCheck: 'off' }, ...(stays ? { economy: { restockingStays: true } } : {}) } });
  t.after(() => server.close());
  const world = server.world as unknown as { cells: CellStore; itemValue: (id: string) => number | undefined; bills: Map<string, { at: number }> };
  world.itemValue = (id) => values?.[id];
  let op = 0;
  const settle = () => new Promise((r) => setTimeout(r, 100));
  const join = async (name: string, items: Row[] = [], gold: number | 'back' = 1000) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (gold === 'back') await c.joinExisting(name); else await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(CELL, 0, 0, 0);
    const declare = async (coins: number, more: Row[] = items): Promise<void> => { c.sendEvent('PlayerInventory', { items: [...(coins > 0 ? [{ id: GOLD, n: coins }] : []), ...more] }); await settle(); };
    if (gold !== 'back') await declare(gold);
    /** What the page shows of the shelf: what it was told at the open, and every update since. */
    const page = new Map<string, number>();
    const hear = (): Counts => {
      for (const e of c.inbox.events.splice(0)) if (e.name === 'ContainerUpdate') {
        const d = (e.value as { delta?: { itemId?: string; dn: number } }).delta;
        if (d?.itemId) page.set(d.itemId, (page.get(d.itemId) ?? 0) + d.dn);
      }
      return Object.fromEntries([...page].filter(([, n]) => n !== 0));
    };
    const send = (o: 'put' | 'take', itemId: string, n: number, more: Record<string, unknown> = {}): number => {
      c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: CELL, opId: ++op, op: o, itemId, n, ...more });
      return op;
    };
    const answer = async (id: number): Promise<boolean> => ((await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === id)).value as { ok: boolean }).ok;
    const side = (items: Counts) => Object.entries(items).map(([id, n]) => ({ id, n }));
    const said = (got: Counts, gave: Counts, gold: number): void => c.sendEvent('BarterDone', { ref: REF, cellKey: CELL, got: side(got), gave: side(gave), gold });
    /** The line is cut; join(name, [], 'back') is the same character with a new one. */
    const cut = async (): Promise<void> => {
      c.close();
      for (let i = 0; i < 100 && server.roster.inWorld().some((p) => p.name === name); i++) await settle();
    };
    return { hear, send, answer, said, declare, cut,
      open: async (): Promise<Counts> => {
        c.sendEvent('ContainerOpen', { ref: REF, cellKey: CELL, contents: STOCK, restocking: ['potion_cure', 'arrow'], gold: 500 });
        const items = ((await c.waitEvent('ContainerState')).value as { items: Row[] }).items;
        await settle(); c.inbox.events.length = 0; page.clear();
        for (const i of items) page.set(i.id, i.n);
        return hear();
      },
      move: (o: 'put' | 'take', itemId: string, n: number, more?: Record<string, unknown>) => answer(send(o, itemId, n, more)),
      /** The window closes on a trade: the page says what it was, then moves the goods. */
      trade: async (got: Counts, gave: Counts = {}, gold = -10): Promise<boolean[]> => {
        said(got, gave, gold);
        const ids = [...Object.entries(got).map(([id, n]) => send('take', id, n)), ...Object.entries(gave).map(([id, n]) => send('put', id, n))], ok: boolean[] = [];
        for (const id of ids) ok.push(await answer(id));
        await settle();
        return ok;
      },
    };
  };
  const row = async () => Object.values((await world.cells.get(CELL)).containers)[0]!;
  /** Half a minute later, for what has been bought and no pack has shown yet. */
  const later = (): void => { for (const b of world.bills?.values() ?? []) b.at -= 31_000; };
  return { server, join, row, settle, later, shelf: async (): Promise<Counts> => Object.fromEntries((await row()).items.map((i) => [i.id, i.n])) };
}

test('finding 1960: bought out, and all of it is on the shelf still, for the buyer, for whoever has the shop open and for the next; the one-off is gone', async (t) => {
  const s = await shop(t), a = await s.join('Buyer'), b = await s.join('Watcher');
  assert.deepEqual(await a.open(), { potion_cure: 3, arrow: 10, 'silver dagger': 1 });
  await b.open();
  assert.deepEqual(await a.trade({ potion_cure: 3, arrow: 4, 'silver dagger': 1 }), [true, true, true]);
  const left = { potion_cure: 3, arrow: 10 };
  assert.deepEqual([await s.shelf(), a.hear(), b.hear(), await b.open()], [left, left, left, left]);
  assert.deepEqual(await a.trade({ potion_cure: 3 }), [true], 'and again');
  assert.deepEqual(await s.shelf(), left);
  assert.deepEqual(Object.keys((await s.row()).fixedOutAt ?? {}), ['silver dagger']);
  s.server.api.world.advanceTime(24);
  assert.deepEqual(await b.open(), left, 'the day\'s restock adds nothing');
  s.server.api.world.advanceTime(48.1);
  assert.deepEqual(await b.open(), { ...left, 'silver dagger': 1 }, 'one-of stock after its 72 hours, as ever');
});

test('finding 1960: off by default: bought goods are gone for everybody for the day', async (t) => {
  assert.equal(loadConfig(tmpDataDir()).economy.restockingStays, false);
  const s = await shop(t, false), a = await s.join('Buyer'), b = await s.join('Watcher');
  await a.open(); await b.open();
  assert.deepEqual(await a.trade({ potion_cure: 3 }), [true]);
  const left = { arrow: 10, 'silver dagger': 1 };
  assert.deepEqual([await s.shelf(), a.hear(), b.hear()], [left, left, left]);
  s.server.api.world.advanceTime(24);
  assert.deepEqual(await b.open(), { potion_cure: 3, ...left });
});

test('finding 1960: two buyers at once both get it; more than the shelf holds nobody gets', async (t) => {
  const s = await shop(t), a = await s.join('One'), b = await s.join('Two');
  await a.open(); await b.open();
  assert.deepEqual(await Promise.all([a.trade({ potion_cure: 3 }), b.trade({ potion_cure: 3 })]), [[true], [true]]);
  assert.deepEqual(await a.trade({ potion_cure: 4 }), [false]);
  assert.deepEqual(await Promise.all([a.trade({ 'silver dagger': 1 }), b.trade({ 'silver dagger': 1 })]).then((r) => r.flat().sort()), [false, true], 'there is one');
  const left = { potion_cure: 3, arrow: 10 };
  assert.deepEqual([await s.shelf(), a.hear(), b.hear()], [left, left, left]);
});

test('finding 1960: what is lifted is gone for the day, also right behind a purchase; a purchase brings none of it back', async (t) => {
  const s = await shop(t), a = await s.join('Thief'), b = await s.join('Buyer');
  await a.open();
  assert.equal(await a.move('take', 'potion_cure', 1, { pick: true }), true);
  assert.equal((await s.shelf())['potion_cure'], 2);
  await b.open();
  assert.deepEqual(await b.trade({ potion_cure: 2 }), [true]);
  assert.equal((await s.shelf())['potion_cure'], 2, 'the two that were there');
  assert.equal(await b.move('take', 'potion_cure', 1, { pick: true }), true);
  assert.equal(await b.move('take', 'arrow', 10), true, 'and a take that no trade has named');
  assert.deepEqual(await s.shelf(), { potion_cure: 1, 'silver dagger': 1 });
  // A gift is no purchase either.
  b.said({ potion_cure: 1 }, {}, 0);
  assert.equal(await b.move('take', 'potion_cure', 1), true);
  assert.deepEqual(await s.shelf(), { 'silver dagger': 1 });
  s.server.api.world.advanceTime(24);
  assert.deepEqual(await b.open(), { potion_cure: 3, arrow: 10, 'silver dagger': 1 });
});

test('finding 1960: what players sold him leaves with whoever buys it, one thing each', async (t) => {
  const s = await shop(t), a = await s.join('Seller', [{ id: 'arrow', n: 5 }, { id: 'ash_yam', n: 2 }]), b = await s.join('Buyer');
  await a.open(); await b.open();
  assert.deepEqual(await a.trade({}, { arrow: 5, ash_yam: 2 }, 20), [true, true]);
  assert.deepEqual([(await s.shelf())['arrow'], (await s.shelf())['ash_yam']], [15, 2]);
  assert.deepEqual(await b.trade({ arrow: 3, ash_yam: 1 }), [true, true]);
  assert.deepEqual([(await s.shelf())['arrow'], b.hear()['arrow'], a.hear()['arrow'], (await s.shelf())['ash_yam']], [12, 12, 12, 1]);
  assert.deepEqual(await b.trade({ arrow: 12, ash_yam: 1 }), [true, true]);
  assert.deepEqual([(await s.shelf())['arrow'], b.hear()['arrow'], a.hear()['arrow'], (await s.shelf())['ash_yam']], [10, 10, 10, undefined], 'his own ten are left');
  // Sold and bought again in one go: nothing more on the shelf than before.
  assert.deepEqual(await a.trade({ arrow: 10 }, {}, -10), [true]);
  await a.declare(1010, [{ id: 'arrow', n: 10 }]); // as the page does after each change of its pack; untold, the five of the first pack stand for five of these
  assert.deepEqual(await a.trade({ potion_cure: 1 }, { arrow: 10 }, 0), [true, true], 'an exchange is a purchase');
  assert.deepEqual(await s.shelf(), { potion_cure: 3, arrow: 20, 'silver dagger': 1 });
});

test('finding 1960: a filled gem sold in is there once, beside the empty ones he always has', async (t) => {
  const s = await shop(t), a = await s.join('One'), b = await s.join('Two');
  await a.open();
  const row = await s.row();
  row.items.push({ id: 'gem', n: 6, st: [{ soul: 'golden saint', n: 1 }] } as never);
  row.origin!.push({ id: 'gem', n: 5 }); row.restock!.push({ id: 'gem', n: 5 });
  await b.open(); await a.open();
  assert.deepEqual(await a.trade({ gem: 6 }), [true]);
  const gem = (await s.row()).items.find((i) => i.id === 'gem')!;
  assert.deepEqual([gem.n, gem.st ?? []], [5, []]);
  assert.deepEqual([a.hear()['gem'], b.hear()['gem']], [5, 5]);
});

test('finding 1960: the goods a frame ahead of the window\'s word (the page looks at the shelf four times a second)', async (t) => {
  const s = await shop(t), a = await s.join('Buyer'), b = await s.join('Watcher');
  await a.open(); await b.open();
  const first = a.send('take', 'potion_cure', 2), second = a.send('take', 'silver dagger', 1);
  a.said({ potion_cure: 2, 'silver dagger': 1 }, {}, -30);
  assert.deepEqual([await a.answer(first), await a.answer(second)], [true, true]);
  await s.settle();
  const left = { potion_cure: 3, arrow: 10 };
  assert.deepEqual([await s.shelf(), a.hear(), b.hear()], [left, left, left]);
  // The word is spent with it, and no word covers more than it says.
  assert.equal(await a.move('take', 'potion_cure', 1), true);
  a.said({ arrow: 2 }, {}, -2);
  assert.equal(await a.move('take', 'arrow', 5), true);
  assert.deepEqual(await s.shelf(), { potion_cure: 2, arrow: 7 });
});

test('finding 1960: what a trader always has: also what his levelled entries brought; a chest and a dead trader have none', () => {
  const levStock = [{ l: 'random_potion', n: 2, got: [{ id: 'P_Fire', n: 1 }, { id: 'p_frost', n: 1 }] }, { l: 'x', n: 1, got: [{ id: 'p_fire', n: 1 }] }];
  assert.equal(shelfFloor({ gold: 5, restock: [{ id: 'Arrow', n: 10 }], levStock }, 'arrow'), 10);
  assert.equal(shelfFloor({ gold: 5, levStock }, 'p_fire'), 2);
  assert.equal(shelfFloor({ gold: 0, levStock }, 'arrow'), 0);
  assert.equal(shelfFloor({ restock: [{ id: 'arrow', n: 10 }] }, 'arrow'), 0);
});

// What stays was paid for. Whatever the bill does not cover comes off the shelf until the day's restock; nobody is refused anything.
const VALUES: Counts = { [GOLD]: 1, potion_cure: 100, arrow: 1, 'silver dagger': 40, ash_yam: 100, cuirass: 1000 };
const FULL: Counts = { potion_cure: 3, arrow: 10 };

test('finding 1960: haggled well down, a coin for a handful of arrows, all of it stays', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Buyer');
  await a.open();
  for (const [got, price] of [[{ potion_cure: 3 }, 75], [{ arrow: 10 }, 3], [{ arrow: 1 }, 1], [{ potion_cure: 1, arrow: 4 }, 26]] as [Counts, number][]) {
    assert.ok((await a.trade(got, {}, -price)).every(Boolean));
    assert.deepEqual([(await s.shelf())['potion_cure'], (await s.shelf())['arrow']], [3, 10], JSON.stringify(got));
  }
  assert.deepEqual(await a.trade({ potion_cure: 3, 'silver dagger': 1 }, {}, -85), [true, true], 'the one-off on the same bill');
  assert.deepEqual([await s.shelf(), a.hear()], [FULL, FULL]);
});

test('finding 1960: as much stays as was paid for, out of what the pack held; the rest is back with the day\'s restock', async (t) => {
  for (const [gold, got, price, stays] of [
    [1000, { potion_cure: 3 }, 60, 2], [1000, { potion_cure: 3, 'silver dagger': 1 }, 75, 2], [50, { potion_cure: 3 }, 300, 2], [1, { potion_cure: 1 }, 100, 2],
  ] as [number, Counts, number, number][]) {
    const s = await shop(t, true, VALUES), a = await s.join('Buyer', [], gold);
    await a.open();
    assert.ok((await a.trade(got, {}, -price)).every(Boolean), 'nobody is refused');
    assert.deepEqual([(await s.shelf())['potion_cure'], a.hear()['potion_cure']], [stays, stays], `${price} of ${gold} for ${JSON.stringify(got)}`);
    s.server.api.world.advanceTime(24);
    assert.equal((await a.open())['potion_cure'], 3);
  }
});

test('finding 1960: one purchase is of what the shelf held, once', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Buyer');
  await a.open();
  a.said({ potion_cure: 9 }, {}, -900);
  assert.equal(await a.move('take', 'potion_cure', 3), true);
  assert.equal((await s.shelf())['potion_cure'], 3);
  assert.equal(await a.move('take', 'potion_cure', 3), true);
  assert.equal((await s.shelf())['potion_cure'], undefined);
});

test('finding 1960: paid with goods, whichever of them is heard first, also with gold coming back', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Swapper', [{ id: 'ash_yam', n: 2 }, { id: 'cuirass', n: 1 }], 0), b = await s.join('Watcher');
  await a.open(); await b.open();
  assert.deepEqual(await a.trade({ potion_cure: 3 }, { ash_yam: 1 }, 0), [true, true]);
  assert.deepEqual([await s.shelf(), a.hear(), b.hear()], [{ ...FULL, 'silver dagger': 1, ash_yam: 1 }, { ...FULL, 'silver dagger': 1, ash_yam: 1 }, { ...FULL, 'silver dagger': 1, ash_yam: 1 }]);
  const put = a.send('put', 'ash_yam', 1), take = a.send('take', 'potion_cure', 3); // both a frame ahead of the window's word
  a.said({ potion_cure: 3 }, { ash_yam: 1 }, 0);
  assert.deepEqual([await a.answer(put), await a.answer(take)], [true, true]);
  await s.settle();
  assert.equal((await s.shelf())['potion_cure'], 3);
  assert.deepEqual(await a.trade({ potion_cure: 2 }, { cuirass: 1 }, 450), [true, true]);
  assert.deepEqual([(await s.shelf())['potion_cure'], a.hear()['potion_cure'], b.hear()['potion_cure']], [3, 3, 3]);
});

test('finding 1960: sold and at once bought for that money, before the pack is told', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Trader', [{ id: 'cuirass', n: 1 }], 10);
  await a.open();
  assert.deepEqual(await a.trade({}, { cuirass: 1 }, 400), [true]);
  assert.deepEqual(await a.trade({ potion_cure: 3 }, {}, -290), [true]);
  assert.equal((await s.shelf())['potion_cure'], 3);
});

test('finding 1960: two purchases in a row, the pack told only after both, or a moment before the window\'s word: the next one stays as well', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Buyer');
  await a.open();
  assert.deepEqual([...await a.trade({ potion_cure: 2 }, {}, -200), ...await a.trade({ potion_cure: 1 }, {}, -100)], [true, true]);
  await a.declare(700, [{ id: 'potion_cure', n: 3 }]);
  s.later();
  const early = a.send('take', 'potion_cure', 1);
  assert.equal(await a.answer(early), true);
  await a.declare(600, [{ id: 'potion_cure', n: 4 }]);
  a.said({ potion_cure: 1 }, {}, -100);
  await s.settle();
  assert.equal((await s.shelf())['potion_cure'], 3);
  s.later();
  assert.deepEqual(await a.trade({ potion_cure: 1 }, {}, -100), [true]);
  assert.equal((await s.shelf())['potion_cure'], 3);
});

test('finding 1960: the price of a purchase has not left the pack half a minute later: the shelf waits until it has', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Buyer');
  await a.open();
  assert.deepEqual(await a.trade({ potion_cure: 1 }, {}, -100), [true]);
  assert.equal((await s.shelf())['potion_cure'], 3);
  await a.declare(1000, [{ id: 'potion_cure', n: 1 }]);
  s.later();
  assert.deepEqual(await a.trade({ potion_cure: 1 }, {}, -100), [true], 'nobody is refused');
  assert.equal((await s.shelf())['potion_cure'], 2);
  await a.declare(800, [{ id: 'potion_cure', n: 2 }]);
  assert.deepEqual(await a.trade({ potion_cure: 1 }, {}, -100), [true]);
  assert.equal((await s.shelf())['potion_cure'], 2, 'as many as there were');
});

test('finding 1960: the one-off was gone already and its price is given back: the next purchase stays as ever', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Late'), b = await s.join('First');
  await a.open(); await b.open();
  for (const heard of ['the goods', 'the word']) {
    // b is first: with the goods, or only with the word of the window, and then the shelf still has it when a's word comes.
    const row = await s.row();
    if (!row.items.some((i) => i.id === 'silver dagger')) row.items.push({ id: 'silver dagger', n: 1 } as never);
    b.said({ 'silver dagger': 1 }, {}, -40);
    if (heard === 'the goods') assert.equal(await b.move('take', 'silver dagger', 1), true);
    a.said({ potion_cure: 3, 'silver dagger': 1 }, {}, -85);
    await s.settle();
    if (heard === 'the word') assert.equal(await b.move('take', 'silver dagger', 1), true);
    assert.deepEqual([await a.move('take', 'potion_cure', 3), await a.move('take', 'silver dagger', 1)], [true, false], heard);
    await s.settle();
    assert.equal((await s.shelf())['potion_cure'], 3, `${heard}: the potions were paid for`);
    await a.declare(heard === 'the goods' ? 925 : 850, [{ id: 'potion_cure', n: heard === 'the goods' ? 3 : 6 }]);
  }
  a.said({ 'silver dagger': 1 }, {}, -400);
  assert.equal(await a.answer(a.send('take', 'silver dagger', 1)), false, 'nothing of it was to be had');
  s.later();
  assert.deepEqual(await a.trade({ potion_cure: 1 }, {}, -100), [true]);
  assert.equal((await s.shelf())['potion_cure'], 3);
});

test('finding 1960: refused only when the goods are asked for, the window\'s word having found it there', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Late'), b = await s.join('First');
  await a.open(); await b.open();
  a.said({ 'silver dagger': 1 }, {}, -40);
  await s.settle();
  assert.equal(await b.move('take', 'silver dagger', 1), true);
  assert.equal(await a.move('take', 'silver dagger', 1), false);
  s.later();
  assert.deepEqual(await a.trade({ potion_cure: 1 }, {}, -100), [true]);
  assert.equal((await s.shelf())['potion_cure'], 3);
});

test('finding 1960: the line is cut after the window\'s word and before any goods: nothing was bought, and the next purchase stays', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Cut');
  await a.open();
  a.said({ potion_cure: 1 }, {}, -100);
  await s.settle();
  await a.cut();
  const back = await s.join('Cut', [], 'back');
  s.later();
  await back.open();
  assert.deepEqual(await back.trade({ potion_cure: 1 }, {}, -100), [true]);
  assert.equal((await s.shelf())['potion_cure'], 3);
});

test('finding 1960: ...unless the page comes back and says the goods after all: then its price is waited for as any other', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Cut');
  await a.open();
  a.said({ potion_cure: 1 }, {}, -100);
  await s.settle();
  await a.cut();
  const back = await s.join('Cut', [], 'back');
  assert.equal(await back.move('take', 'potion_cure', 1), true);
  assert.equal((await s.shelf())['potion_cure'], 3);
  s.later();
  assert.deepEqual(await back.trade({ potion_cure: 1 }, {}, -100), [true]);
  assert.equal((await s.shelf())['potion_cure'], 2);
});

test('finding 1960: bought on a dead line, and the page that comes back tells its pack before the window\'s word', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Cut');
  await a.open();
  await a.cut();
  const back = await s.join('Cut', [], 'back');
  await back.declare(900, [{ id: 'potion_cure', n: 1 }]);
  await new Promise((r) => setTimeout(r, 1200)); // no longer the same moment
  assert.deepEqual(await back.trade({ potion_cure: 1 }, {}, -100), [true]);
  s.later();
  assert.deepEqual(await back.trade({ potion_cure: 1 }, {}, -100), [true]);
  assert.equal((await s.shelf())['potion_cure'], 3);
});

test('finding 1960: the price of a purchase has been seen to leave; its goods refused only then, the bill of the next one stands', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Late'), b = await s.join('First');
  await a.open(); await b.open();
  a.said({ 'silver dagger': 1 }, {}, -40);
  await s.settle();
  assert.equal(await b.move('take', 'silver dagger', 1), true);
  await a.declare(960);
  // The shop's lane is busy, so the refusal is decided once the next window's word has been heard.
  void (s.server.world as unknown as { enqueue(f: () => Promise<void>, lane: string): unknown }).enqueue(() => new Promise((r) => setTimeout(r, 300)), CELL);
  const dagger = a.send('take', 'silver dagger', 1);
  a.said({ potion_cure: 1 }, {}, -40);
  const potion = a.send('take', 'potion_cure', 1);
  assert.deepEqual([await a.answer(dagger), await a.answer(potion)], [false, true]);
  assert.equal((await s.shelf())['potion_cure'], 3);
  s.later();
  assert.deepEqual(await a.trade({ potion_cure: 1 }, {}, -100), [true]);
  assert.equal((await s.shelf())['potion_cure'], 2, 'the forty of the potion have not been seen to leave');
});

test('finding 1960: a theft that failed is no refused purchase', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Buyer');
  await a.open();
  a.said({ potion_cure: 1 }, {}, -100);
  assert.equal(await a.move('take', 'potion_cure', 9, { pick: true }), false);
  assert.equal(await a.move('take', 'potion_cure', 1), true);
  assert.equal((await s.shelf())['potion_cure'], 3);
});

test('finding 1960: cut off with the goods heard, and the page is back before the price is booked: its pack tells the price, once', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Cut');
  await a.open();
  assert.deepEqual(await a.trade({ potion_cure: 1 }, {}, -100), [true]);
  let asked = 0;
  (s.server.world as unknown as { tradeGold: () => boolean }).tradeGold = () => { asked++; return false; }; // what server.ts answers then
  await a.cut();
  for (let i = 0; i < 50 && asked === 0; i++) await s.settle();
  assert.equal(asked, 1);
  const back = await s.join('Cut', [], 'back');
  await back.declare(900, [{ id: 'potion_cure', n: 1 }]);
  assert.deepEqual(await back.trade({ potion_cure: 1 }, {}, -100), [true]);
  assert.equal((await s.shelf())['potion_cure'], 3);
  s.later();
  assert.deepEqual(await back.trade({ potion_cure: 1 }, {}, -100), [true]);
  assert.equal((await s.shelf())['potion_cure'], 2, 'the second price has not been seen to leave');
});

test('finding 1960: more asked for than there is, refused a frame before the window\'s word: nothing was bought, and the next purchase stays', async (t) => {
  const s = await shop(t, true, VALUES), a = await s.join('Buyer'), b = await s.join('Thief');
  await a.open(); await b.open();
  assert.equal(await b.move('take', 'potion_cure', 1, { pick: true }), true);
  const all = a.send('take', 'potion_cure', 3);
  a.said({ potion_cure: 3 }, {}, -300);
  assert.equal(await a.answer(all), false);
  await s.settle();
  s.later();
  assert.deepEqual(await a.trade({ potion_cure: 1 }, {}, -100), [true]);
  assert.equal((await s.shelf())['potion_cure'], 2);
});
