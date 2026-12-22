// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-505: stolen status survives a relog (doc.stolen, reported by the client) and a trade
// (the giver's marks for the given records become the receiver's; TradeApply.stolen).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Trades, type Item } from '../src/core/trade';
import { moveStolen, parseStolen, MAX_STOLEN, type StolenEntry } from '../src/core/stolen';
import type { Player } from '../src/core/players';
import type { LValue } from '../src/proto/lser';

const lv = (list: Record<string, unknown>[]): LValue =>
  new Map(list.map((e, i) => [i + 1, new Map(Object.entries(e))])) as unknown as LValue;

test('parseStolen: bounded entries, duplicates merged, junk refused whole', () => {
  assert.deepEqual(parseStolen(lv([{ item: 'iron dagger', owner: 'arrille', count: 2 }, { item: 'iron dagger', owner: 'Arrille', count: 1.9 },
    { item: 'limeware bowl', owner: 'hlaalu', faction: true, count: 1 }])),
  [{ item: 'iron dagger', owner: 'Arrille', count: 3 }, { item: 'limeware bowl', owner: 'hlaalu', faction: true, count: 1 }]);
  assert.deepEqual(parseStolen(lv([])), [], 'an empty list clears');
  assert.equal(parseStolen(undefined), undefined);
  assert.equal(parseStolen(lv([{ item: 'x', owner: '', count: 1 }])), undefined);
  assert.equal(parseStolen(lv([{ item: 'x', owner: 'y', count: 0 }])), undefined);
  assert.equal(parseStolen(lv([{ item: 'x'.repeat(200), owner: 'y', count: 1 }])), undefined);
  assert.equal(parseStolen(lv(Array.from({ length: MAX_STOLEN + 1 }, (_, i) => ({ item: `i${i}`, owner: 'o', count: 1 })))), undefined);
});

test('moveStolen: the given copies carry their marks, per owner, never more than given', () => {
  const from: StolenEntry[] = [{ item: 'Iron Dagger', owner: 'arrille', count: 3 }, { item: 'iron dagger', owner: 'hlaalu', faction: true, count: 1 },
    { item: 'limeware bowl', owner: 'arrille', count: 1 }];
  const to: StolenEntry[] = [{ item: 'iron dagger', owner: 'Arrille', count: 1 }];
  const r = moveStolen(from, to, [{ id: 'iron dagger', n: 2 }]);
  assert.equal(r.changed, true);
  // OT3-1687 (finding 194): two daggers carry two marks, never three (arrille's first, list order).
  assert.deepEqual(r.from, [{ item: 'Iron Dagger', owner: 'arrille', count: 1 }, { item: 'iron dagger', owner: 'hlaalu', faction: true, count: 1 },
    { item: 'limeware bowl', owner: 'arrille', count: 1 }]);
  assert.deepEqual(r.to, [{ item: 'iron dagger', owner: 'Arrille', count: 3 }]);
  assert.equal(from[0]!.count, 3, 'inputs are not mutated');
  assert.equal(moveStolen(from, to, [{ id: 'gold_001', n: 50 }]).changed, false);
});

test('moveStolen (OT3-1687, finding 194): one copy stolen from two owners carries one mark; the kept copy stays marked', () => {
  const from: StolenEntry[] = [{ item: 'misc_com_silverware_spoon', owner: 'arrille', count: 1 }, { item: 'misc_com_silverware_spoon', owner: 'fargoth', count: 1 }];
  const r = moveStolen(from, [], [{ id: 'misc_com_silverware_spoon', n: 1 }]);
  assert.equal(r.changed, true);
  assert.deepEqual(r.to, [{ item: 'misc_com_silverware_spoon', owner: 'arrille', count: 1 }], 'one item, one mark for the receiver');
  assert.deepEqual(r.from, [{ item: 'misc_com_silverware_spoon', owner: 'fargoth', count: 1 }], 'the giver\'s kept spoon is still stolen');
  const total = (l: StolenEntry[]) => l.reduce((a, e) => a + e.count, 0);
  assert.equal(total(r.from) + total(r.to), 2, 'marks are conserved');
});

function pair(invs: Record<string, Item[]>, stolen: Record<string, StolenEntry[]>) {
  const players = ['A', 'B'].map((n, i) => ({ id: i + 1, name: n, charId: n, accountKey: n, cellKey: '0,0', inWorld: true } as Player));
  const sent: { to: number; event: string; body: Record<string, unknown> }[] = [];
  const trades = new Trades({
    findByName: (name) => players.find((p) => p.name === name),
    inventoryOf: (c) => invs[c] ?? [],
    setInventory: (c, inv) => { invs[c] = inv; },
    stolenOf: (c) => stolen[c],
    setStolen: (c, l) => { stolen[c] = l; },
    send: (p, event, body) => sent.push({ to: p.id, event, body }),
    ledger: () => {},
    now: () => 0,
  });
  const ev = (p: Player, name: string, body: Record<string, string> = {}) => trades.handleEvent(p, name, new Map(Object.entries(body)));
  const trade = (from: Player, to: Player, items: Item[]) => {
    ev(from, 'TradeRequest', { name: to.name });
    ev(to, 'TradeAccept', { name: from.name });
    ev(from, 'TradeOffer', { payload: JSON.stringify(items) });
    ev(from, 'TradeConfirm'); ev(to, 'TradeConfirm'); ev(from, 'TradeConfirm'); ev(to, 'TradeConfirm');
    from.tradeHoldUntil = undefined; to.tradeHoldUntil = undefined;
  };
  return { players, sent, trade };
}

test('a traded stolen item is still stolen in the receiver\'s hands, and both engines are told', () => {
  const invs = { A: [{ id: 'iron dagger', n: 1 }, { id: 'gold_001', n: 5 }], B: [] as Item[] };
  const stolen: Record<string, StolenEntry[]> = { A: [{ item: 'iron dagger', owner: 'arrille', count: 1 }] };
  const { players: [a, b], sent, trade } = pair(invs, stolen);
  trade(a!, b!, [{ id: 'iron dagger', n: 1 }]);
  assert.deepEqual(stolen.B, [{ item: 'iron dagger', owner: 'arrille', count: 1 }]);
  assert.deepEqual(stolen.A, []);
  const toB = sent.find((s) => s.event === 'TradeApply' && s.to === b!.id)!.body;
  const toA = sent.find((s) => s.event === 'TradeApply' && s.to === a!.id)!.body;
  assert.deepEqual(toB.stolen, [{ item: 'iron dagger', owner: 'arrille', count: 1 }]);
  assert.deepEqual(toA.stolen, [], 'the giver\'s registry loses the mark');
  sent.length = 0;
  trade(a!, b!, [{ id: 'gold_001', n: 5 }]);
  assert.equal(sent.find((s) => s.event === 'TradeApply')!.body.stolen, undefined, 'a clean trade carries no stolen list');
});
