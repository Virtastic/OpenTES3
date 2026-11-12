// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Economy fix 3: a traded item keeps its condition, charge and soul (doc.itemStates moves with
// it, and the receiver's TradeApply carries the bucket to write back onto the fresh copies).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Trades, moveStates, type Item, type States } from '../src/core/trade';
import type { Player } from '../src/core/players';

function pair(invs: Record<string, Item[]>, states: Record<string, States>) {
  const players = ['A', 'B'].map((n, i) => ({ id: i + 1, name: n, charId: n, accountKey: n, cellKey: '0,0', inWorld: true } as Player));
  const sent: { to: number; event: string; body: Record<string, unknown> }[] = [];
  const trades = new Trades({
    findByName: (name) => players.find((p) => p.name === name),
    inventoryOf: (c) => invs[c] ?? [],
    setInventory: (c, inv) => { invs[c] = inv; },
    statesOf: (c) => states[c],
    setStates: (c, s) => { states[c] = s; },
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

test('a worn sword traded keeps its wear, and trading it back and forth repairs nothing', () => {
  const invs = { A: [{ id: 'iron_longsword', n: 1 }], B: [] as Item[] };
  const states: Record<string, States> = { A: { iron_longsword: [{ n: 1, condition: 12 }] }, B: {} };
  const { players: [a, b], sent, trade } = pair(invs, states);
  trade(a!, b!, [{ id: 'iron_longsword', n: 1 }]);
  assert.deepEqual(states.B!.iron_longsword, [{ n: 1, condition: 12 }]);
  assert.equal(states.A!.iron_longsword, undefined);
  const apply = sent.find((s) => s.event === 'TradeApply' && s.to === b!.id)!.body;
  assert.deepEqual(apply.states, { iron_longsword: [{ n: 1, condition: 12 }] }, 'the receiver is told the state');
  for (let i = 0; i < 5; i++) { trade(b!, a!, [{ id: 'iron_longsword', n: 1 }]); trade(a!, b!, [{ id: 'iron_longsword', n: 1 }]); }
  assert.deepEqual(states.B!.iron_longsword, [{ n: 1, condition: 12 }], 'ten trades later: still worn');
});

test('one filled gem of a stack moves with its soul; the rest stay', () => {
  const from: States = { misc_soulgem_grand: [{ n: 1, soul: 'golden saint' }, { n: 2 }] };
  const to: States = { misc_soulgem_grand: [{ n: 1 }] };
  moveStates(from, to, [{ id: 'misc_soulgem_grand', n: 2 }]);
  assert.deepEqual(from.misc_soulgem_grand, [{ n: 1 }]);
  assert.deepEqual(to.misc_soulgem_grand, [{ n: 1 }, { n: 1, soul: 'golden saint' }, { n: 1 }]);
  const charged: States = { 'Ring_X': [{ n: 1, charge: 7 }] };
  const recv: States = {};
  moveStates(charged, recv, [{ id: 'ring_x', n: 1 }]);
  assert.deepEqual(recv, { ring_x: [{ n: 1, charge: 7 }] }, 'the doc key case does not lose the state');
});
