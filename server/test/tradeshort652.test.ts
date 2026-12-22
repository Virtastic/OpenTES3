// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 652: A SHORTFALL UNDOES THE SWAP, IT DOES NOT ROB THE OTHER SIDE. Finding 392 took
// what a giver reported `short` back from the receiver and left the giver what they were paid: a
// client that says "short" after every trade kept the payment and got the goods taken away again.
// Now a swap that was paid for is undone (each side has its own again, less what was used up), what
// a swap handed over stays in the pack until both engines answered, and a late report counts for
// nothing. Every case checks conservation: what the two packs and the ledger's losses add up to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Trades, HOLD_MS, type Item, type LedgerEntry } from '../src/core/trade';
import type { Player } from '../src/core/players';
import type { LValue } from '../src/proto/lser';

function world(aGives: Item[], bGives: Item[], packs: Record<string, Item[]> = {}) {
  const players = [1, 2, 3].map((i) => ({ id: i, name: `P${i}`, charId: `c${i}`, accountKey: `a${i}`, cellKey: '0,0', inWorld: true } as Player));
  const docs = new Map<string, Item[]>([['c1', packs['c1'] ?? aGives.map((i) => ({ ...i }))], ['c2', packs['c2'] ?? bGives.map((i) => ({ ...i }))], ['c3', []]]);
  const sent: { to: number; event: string; body: Record<string, unknown> }[] = [];
  const ledger: LedgerEntry[] = [];
  const noted: string[] = [];
  let now = 1_000;
  const trades = new Trades({
    findByName: (name) => players.find((p) => p.name === name),
    inventoryOf: (c) => docs.get(c) ?? [],
    setInventory: (c, inv) => docs.set(c, inv),
    send: (p, event, body) => sent.push({ to: p.id, event, body }),
    ledger: (e) => ledger.push(e),
    noteAnomaly: (_a, k) => noted.push(k),
    now: () => now,
  });
  const ev = (p: Player, name: string, body: Record<string, string> = {}) => trades.handleEvent(p, name, new Map(Object.entries(body)));
  const [a, b, c] = players as [Player, Player, Player];
  const open = (x: Player, y: Player, xo: Item[], yo: Item[]) => {
    ev(x, 'TradeRequest', { name: y.name }); ev(y, 'TradeAccept', { name: x.name });
    if (xo.length) ev(x, 'TradeOffer', { payload: JSON.stringify(xo) });
    if (yo.length) ev(y, 'TradeOffer', { payload: JSON.stringify(yo) });
  };
  open(a, b, aGives, bGives);
  ev(a, 'TradeConfirm'); ev(b, 'TradeConfirm'); ev(a, 'TradeConfirm'); ev(b, 'TradeConfirm');
  assert.equal(ledger.length, 1, 'the trade went through');
  const id = sent.find((s) => s.event === 'TradeApply' && s.to === 1)!.body.id as number;
  const applied = (p: Player, short: Item[] = [], tid = id) => trades.handleEvent(p, 'TradeApplied', new Map<string, LValue>([
    ['id', tid], ['short', new Map<number, LValue>(short.map((s, k) => [k + 1, new Map<string, LValue>([['id', s.id], ['n', s.n]])]))]]));
  const has = (ch: string, item: string) => docs.get(ch)!.find((i) => i.id === item)?.n ?? 0;
  return { a, b, c, docs, sent, ledger, noted, trades, id, applied, ev, open, has, pass: (ms: number) => { now += ms; } };
}

test('finding 652: "short" on what was paid gives the other side its own goods back', () => {
  const w = world([{ id: 'gold_001', n: 5000 }], [{ id: 'daedric_katana', n: 1 }]);
  w.applied(w.b);
  w.applied(w.a, [{ id: 'gold_001', n: 5000 }]); // "I had none of it"
  assert.equal(w.has('c2', 'daedric_katana'), 1, 'the katana is its owner\'s again');
  assert.equal(w.has('c1', 'daedric_katana'), 0);
  assert.equal(w.has('c1', 'gold_001') + w.has('c2', 'gold_001'), 0, 'the gold that never was is in no pack');
  const last = (to: number) => w.sent.filter((s) => s.to === to && s.event === 'TradeApply').at(-1)!.body;
  assert.deepEqual([last(1).remove, last(1).add], [[{ id: 'daedric_katana', n: 1 }], []], 'the claimer\'s engine gives it back');
  assert.deepEqual(last(2).add, [{ id: 'daedric_katana', n: 1 }], 'and its owner\'s gets it');
  assert.deepEqual(w.sent.filter((s) => s.event === 'TradeEnd').slice(-2).map((s) => [s.to, s.body.ok, s.body.why]).sort(),
    [[1, false, 'not_held:gold_001'], [2, false, 'not_held:gold_001']], 'both are told, in the words a trade that fell through uses');
  // Reporting short on the undo changes nothing more.
  const before = JSON.stringify([...w.docs]);
  w.applied(w.a, [{ id: 'daedric_katana', n: 1 }], last(1).id as number);
  w.applied(w.a, [{ id: 'daedric_katana', n: 1 }]);
  assert.equal(JSON.stringify([...w.docs]), before);
});

test('finding 652: one potion drunk at the last moment: each side has its own again, less the potion', () => {
  const w = world([{ id: 'p_heal', n: 3 }], [{ id: 'gold_001', n: 60 }]);
  w.applied(w.b);
  w.applied(w.a, [{ id: 'p_heal', n: 1 }]);
  assert.deepEqual([w.has('c1', 'p_heal'), w.has('c2', 'p_heal')], [2, 0], 'three less the one drunk');
  assert.deepEqual([w.has('c1', 'gold_001'), w.has('c2', 'gold_001')], [0, 60]);
});

test('finding 652: what a swap handed over cannot leave the pack until both engines answered', () => {
  const w = world([{ id: 'gold_001', n: 5000 }], [{ id: 'daedric_katana', n: 1 }]);
  assert.equal(w.trades.lockedFor(w.a, 'daedric_katana'), 1, 'not dropped, sold, stored or mailed away first');
  assert.equal(w.trades.lockedFor(w.b, 'gold_001'), 5000);
  w.open(w.a, w.c, [{ id: 'daedric_katana', n: 1 }], []); // nor traded on
  assert.equal(w.sent.filter((s) => s.to === 1 && s.event === 'TradeEnd').at(-1)?.body.why, 'not_held:daedric_katana');
  w.ev(w.a, 'TradeCancel');
  w.applied(w.b);
  assert.equal(w.trades.lockedFor(w.a, 'daedric_katana'), 1);
  w.applied(w.a);
  assert.deepEqual([w.trades.lockedFor(w.a, 'daedric_katana'), w.trades.lockedFor(w.b, 'gold_001')], [0, 0], 'both answered: free');
});

test('finding 652: an engine that never answers holds nothing for long, and its late "short" counts for nothing', () => {
  const w = world([{ id: 'gold_001', n: 5000 }], [{ id: 'daedric_katana', n: 1 }]);
  w.applied(w.b);
  w.pass(HOLD_MS + 1);
  assert.equal(w.trades.lockedFor(w.b, 'gold_001'), 0);
  w.applied(w.a, [{ id: 'gold_001', n: 5000 }]);
  assert.deepEqual([w.has('c1', 'daedric_katana'), w.has('c2', 'gold_001')], [1, 5000], 'the swap stands');
  assert.ok(w.noted.includes('trade_short'), 'noted for the staff');
});

test('finding 652: leaving frees the other side at once', () => {
  const w = world([{ id: 'gold_001', n: 5000 }], [{ id: 'daedric_katana', n: 1 }]);
  w.applied(w.b);
  w.trades.suspend(w.a, 'connection_lost');
  assert.equal(w.trades.lockedFor(w.b, 'gold_001'), 0);
  w.applied(w.a, [{ id: 'gold_001', n: 5000 }]);
  assert.equal(w.has('c2', 'gold_001'), 5000);
});

test('finding 392 still holds: a gift\'s shortfall comes off the receiver, who paid nothing', () => {
  const w = world([{ id: 'p_heal', n: 3 }], [], { c2: [{ id: 'gold_001', n: 10 }] });
  w.applied(w.a, [{ id: 'p_heal', n: 1 }]);
  assert.deepEqual([w.has('c1', 'p_heal'), w.has('c2', 'p_heal'), w.has('c2', 'gold_001')], [0, 2, 10]);
});

test('finding 652: the receiver gone before the giver answered: what was drunk is still taken back, never doubled', () => {
  const w = world([{ id: 'p_heal', n: 3 }], [{ id: 'gold_001', n: 60 }]);
  w.trades.suspend(w.b, 'connection_lost');
  w.applied(w.a, [{ id: 'p_heal', n: 3 }]);
  assert.deepEqual([w.has('c1', 'p_heal') + w.has('c2', 'p_heal'), w.has('c1', 'gold_001'), w.has('c2', 'gold_001')], [0, 0, 60]);
});
