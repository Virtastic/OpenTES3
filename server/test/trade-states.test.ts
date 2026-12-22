// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Economy fix 3: a traded item keeps its condition, charge and soul (doc.itemStates moves with
// it, and the receiver's TradeApply carries the bucket to write back onto the fresh copies).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Trades, moveStates, fitStates, type Item, type States } from '../src/core/trade';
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
  return { players, sent, trade, trades };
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

test('OT3-990: a leftover entry for a record the receiver holds none of is not what the given stack becomes', () => {
  // s463 round 5: B's doc kept its avatar's report of the cuirass B had just given away (a fresh
  // copy, 2000) with no cuirass in B's pack; the worn one A gave back was appended behind it.
  const invs = { A: [{ id: 'iron_cuirass', n: 1 }], B: [{ id: 'gold_001', n: 50 }] as Item[] };
  const states: Record<string, States> = { A: { iron_cuirass: [{ n: 1, condition: 100 }] }, B: { iron_cuirass: [{ n: 1, condition: 2000 }] } };
  const { players: [a, b], sent, trade } = pair(invs, states);
  trade(a!, b!, [{ id: 'iron_cuirass', n: 1 }]);
  const apply = sent.find((s) => s.event === 'TradeApply' && s.to === b!.id)!.body;
  assert.deepEqual(apply.states, { iron_cuirass: [{ n: 1, condition: 100 }] }, 'one cuirass, one entry: the worn one');
  assert.deepEqual(states.B!.iron_cuirass, [{ n: 1, condition: 100 }]);
});

test('OT3-990: fitStates cuts each bucket to the stacks the pack holds', () => {
  const st: States = {
    Iron_Dagger: [{ n: 2, condition: 5 }, { n: 1, condition: 9 }],
    arrow: [{ n: 10 }],
    misc_soulgem_common: [{ n: 1, soul: 'scamp' }],
    ring: [{ n: 1, charge: 4 }],
  };
  const inv: Item[] = [{ id: 'iron_dagger', n: 2 }, { id: 'arrow', n: 4 }, { id: 'arrow', n: 3 }, { id: 'ring', n: 1 }];
  assert.equal(fitStates(st, inv), true);
  assert.deepEqual(st, { Iron_Dagger: [{ n: 2, condition: 5 }], arrow: [{ n: 7 }], ring: [{ n: 1, charge: 4 }] },
    'entries past the count go, the last one shrinks, a record the pack lacks loses its bucket (ids by case)');
  assert.equal(fitStates(st, inv), false, 'a fitted bucket is left alone');
  const short: States = { ring: [{ n: 1, charge: 4 }] };
  assert.equal(fitStates(short, [{ id: 'ring', n: 3 }]), false, 'a bucket covering fewer stacks than held is not padded');
  assert.deepEqual(short, { ring: [{ n: 1, charge: 4 }] });
});

// Finding 393's open point: the giver's engine takes the spare copy and keeps the worn one (global.lua
// MP_TradeApply); the server moved the state of the first stack of its record, which was the worn one's.
const lua = (rows: Record<string, unknown>[]) => new Map(rows.map((r, i) => [i + 1, new Map(Object.entries(r))])) as never;
function giveOne(record: States[string], n: number, worn?: Record<string, unknown>[]) {
  const total = record.reduce((sum, st) => sum + (st.n ?? 1), 0);
  const invs = { A: [{ id: 'iron_dagger', n: total }], B: [] as Item[] };
  const states: Record<string, States> = { A: { iron_dagger: record }, B: {} };
  const { players: [a, b], trades } = pair(invs, states);
  const ev = (p: Player, name: string, body: Record<string, unknown> = {}) => trades.handleEvent(p, name, new Map(Object.entries(body)) as never);
  ev(a!, 'TradeRequest', { name: 'B' }); ev(b!, 'TradeAccept', { name: 'A' });
  ev(a!, 'TradeOffer', { payload: JSON.stringify([{ id: 'iron_dagger', n }]) });
  const w = worn ? { worn: lua(worn) } : {};
  ev(a!, 'TradeConfirm', w); ev(b!, 'TradeConfirm'); ev(a!, 'TradeConfirm', w); ev(b!, 'TradeConfirm');
  return { kept: states.A!.iron_dagger, got: states.B!.iron_dagger };
}

test('393: the spare copy changes hands with its own wear, whichever of the two comes first', () => {
  const worn = { id: 'iron_dagger', n: 1, condition: 5 };
  assert.deepEqual(giveOne([{ n: 1, condition: 5 }, { n: 1, condition: 400 }], 1, [worn]),
    { kept: [{ n: 1, condition: 5 }], got: [{ n: 1, condition: 400 }] }, 'a whole spare does not arrive broken');
  assert.deepEqual(giveOne([{ n: 1, condition: 400 }, { n: 1, condition: 5 }], 1, [{ ...worn, condition: 400 }]),
    { kept: [{ n: 1, condition: 400 }], got: [{ n: 1, condition: 5 }] }, 'a broken spare is not repaired by the trade');
  assert.deepEqual(giveOne([{ n: 1, charge: 3 }, { n: 1, charge: 60 }], 1, [{ id: 'iron_dagger', n: 1, charge: 3 }]),
    { kept: [{ n: 1, charge: 3 }], got: [{ n: 1, charge: 60 }] }, 'nor does a charged spare arrive empty');
});

test('393: both copies, a record that lists one stack only, and a worn stack nobody holds', () => {
  const worn = [{ id: 'Iron_Dagger', n: 1, condition: 5 }];
  assert.deepEqual(giveOne([{ n: 1, condition: 5 }, { n: 1, condition: 400 }], 2, worn),
    { kept: undefined, got: [{ n: 1, condition: 400 }, { n: 1, condition: 5 }] }, 'giving both gives both');
  assert.deepEqual(giveOne([{ n: 2, condition: 9 }], 1, [{ id: 'iron_dagger', n: 1, condition: 9000 }]),
    { kept: [{ n: 1, condition: 9 }], got: [{ n: 1, condition: 9 }] }, 'the words of a client make no state');
  assert.deepEqual(giveOne([{ n: 1, condition: 5 }, { n: 1, condition: 400 }], 1),
    { kept: [{ n: 1, condition: 400 }], got: [{ n: 1, condition: 5 }] }, 'an older client names nothing: as before');
});
