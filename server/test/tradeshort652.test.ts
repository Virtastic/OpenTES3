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
import { Trades, HOLD_MS, type Item, type LedgerEntry, type StackState, type States } from '../src/core/trade';
import type { ItemMax } from '../src/core/containerstates';
import type { Player } from '../src/core/players';
import type { LValue } from '../src/proto/lser';

function world(aGives: Item[], bGives: Item[], packs: Record<string, Item[]> = {}) {
  const players = [1, 2, 3].map((i) => ({ id: i, name: `P${i}`, charId: `c${i}`, accountKey: `a${i}`, cellKey: '0,0', inWorld: true } as Player));
  const docs = new Map<string, Item[]>([['c1', packs['c1'] ?? aGives.map((i) => ({ ...i }))], ['c2', packs['c2'] ?? bGives.map((i) => ({ ...i }))], ['c3', []]]);
  const sent: { to: number; event: string; body: Record<string, unknown> }[] = [];
  const ledger: LedgerEntry[] = [];
  const noted: string[] = [];
  let now = 1_000;
  const timers = new Set<() => void>();
  let wait = 0;
  const trades = new Trades({
    findByName: (name) => players.find((p) => p.name === name),
    inventoryOf: (c) => docs.get(c) ?? [],
    setInventory: (c, inv) => docs.set(c, inv),
    send: (p, event, body) => sent.push({ to: p.id, event, body }),
    ledger: (e) => ledger.push(e),
    noteAnomaly: (_a, k) => noted.push(k),
    now: () => now,
    later: (ms, fn) => { wait = ms; timers.add(fn); return () => timers.delete(fn); },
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
  return { a, b, c, other: { ...c, id: 9, name: 'Nine', charId: 'c9' } as Player, waits: () => wait, docs, sent, ledger, noted, trades, id, applied, ev, open, has, pass: (ms: number) => { now += ms; }, fire: () => { for (const f of [...timers]) { timers.delete(f); f(); } } };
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
  assert.deepEqual(w.sent.filter((s) => s.to === 3 && s.event === 'TradeState').at(-1)?.body.theirs, [], 'it does not come onto the table (finding 792: it waits)');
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

// Finding 1116: an undone swap took the goods back from the FRONT of the receiver's stacks. With one of their own there
// already, that one changed hands and the one just received stayed: a broken dagger swapped for a whole one, by saying
// "short" on the gold that came with it.
function undone(own: StackState[], given: StackState[], n = given.length, max?: ItemMax) {
  const players = [1, 2].map((i) => ({ id: i, name: `P${i}`, charId: `c${i}`, accountKey: `a${i}`, cellKey: '0,0', inWorld: true } as Player));
  const docs: Record<string, Item[]> = { c1: [{ id: 'dagger', n: given.length }, { id: 'gold_001', n: 10 }], c2: [{ id: 'dagger', n: own.length }, { id: 'ring', n: 1 }] };
  const states: Record<string, States> = { c1: { dagger: given }, c2: { dagger: own } };
  const sent: { to: number; event: string; body: Record<string, unknown> }[] = [];
  const trades = new Trades({
    findByName: (name) => players.find((p) => p.name === name), now: () => 0, ledger: () => {},
    inventoryOf: (c) => docs[c]!, setInventory: (c, inv) => { docs[c] = inv; },
    statesOf: (c) => states[c], setStates: (c, s) => { states[c] = s; },
    send: (p, event, body) => sent.push({ to: p.id, event, body }), ...(max ? { itemMax: () => max } : {}),
  });
  const [a, b] = players as [Player, Player];
  const ev = (p: Player, name: string, body: Record<string, string> = {}) => trades.handleEvent(p, name, new Map(Object.entries(body)));
  ev(a, 'TradeRequest', { name: 'P2' }); ev(b, 'TradeAccept', { name: 'P1' });
  ev(a, 'TradeOffer', { payload: JSON.stringify([{ id: 'dagger', n }, { id: 'gold_001', n: 10 }]) });
  ev(b, 'TradeOffer', { payload: JSON.stringify([{ id: 'ring', n: 1 }]) });
  ev(a, 'TradeConfirm'); ev(b, 'TradeConfirm'); ev(a, 'TradeConfirm'); ev(b, 'TradeConfirm');
  const id = sent.find((s) => s.event === 'TradeApply')!.body.id as number;
  trades.handleEvent(a, 'TradeApplied', new Map<string, LValue>([['id', id], ['short', new Map<number, LValue>([[1, new Map<string, LValue>([['id', 'gold_001'], ['n', 10]])]])]]));
  const removed = (sent.filter((s) => s.to === 2 && s.event === 'TradeApply').at(-1)!.body.remove as { id: string; st?: StackState[] }[]).find((r) => r.id === 'dagger');
  return { giver: states.c1!.dagger, receiver: states.c2!.dagger, st: removed?.st };
}

test('finding 1116: an undone swap takes back the stack it gave, not the receiver\'s own', () => {
  assert.deepEqual(undone([{ n: 1, condition: 400 }], [{ n: 1, condition: 5 }]),
    { giver: [{ n: 1, condition: 5 }], receiver: [{ n: 1, condition: 400 }], st: [{ n: 1, condition: 5 }] }, 'the broken one goes back, and the engine is told which');
  assert.deepEqual(undone([{ n: 1, condition: 5 }], [{ n: 1, condition: 400 }]),
    { giver: [{ n: 1, condition: 400 }], receiver: [{ n: 1, condition: 5 }], st: [{ n: 1, condition: 400 }] }, 'and the other way round');
  assert.deepEqual(undone([{ n: 1 }], [{ n: 1, soul: 'golden saint' }]),
    { giver: [{ n: 1, soul: 'golden saint' }], receiver: [{ n: 1 }], st: [{ n: 1, soul: 'golden saint' }] }, 'a filled gem takes its soul with it');
  assert.deepEqual(undone([{ n: 1, condition: 5 }], [{ n: 1 }], 1, { h: 400 }).st, [{ n: 1, condition: 400 }], 'an untouched one is named whole');
});

// Finding 792: trade-integrity.test.ts, seed 20261115. Trader3 was paid a sword, and offered it on to somebody else 9 ms
// later, 1 ms before the first partner's game had answered: "You do not have that many iron longsword to offer". The
// record held the sword all along. The offer waits for that answer now, and the lock pressed with it waits behind it.
const KATANA = [{ id: 'daedric_katana', n: 1 }];
const paidKatana = () => {
  const w = world([{ id: 'gold_001', n: 5000 }], KATANA);
  w.applied(w.a);
  const told = (to: number, event: string) => w.sent.filter((s) => s.to === to && s.event === event);
  const table = () => told(3, 'TradeState').at(-1)!.body as { theirs: Item[]; theirStage: number };
  return { ...w, told, table };
};

test('finding 792: what was just paid is offered on before the first partner\'s game has answered: it comes onto the table with the answer', () => {
  const w = paidKatana();
  const refused = w.told(1, 'TradeEnd').length;
  w.open(w.a, w.c, KATANA, []);
  w.ev(w.a, 'TradeConfirm'); // "Lock offer" sends both
  assert.equal(w.told(1, 'TradeEnd').length, refused, 'refused what they hold');
  assert.deepEqual(w.table().theirs, [], 'not yet: it may still have to go back');
  assert.equal(w.table().theirStage, 0, 'and the empty table is not locked instead');
  w.applied(w.b);
  assert.deepEqual([w.table().theirs, w.table().theirStage], [KATANA, 1], 'the katana, locked');
  w.ev(w.c, 'TradeConfirm'); w.ev(w.a, 'TradeConfirm'); w.ev(w.c, 'TradeConfirm');
  assert.deepEqual([w.has('c1', 'daedric_katana'), w.has('c2', 'daedric_katana'), w.has('c3', 'daedric_katana')], [0, 0, 1], 'one katana');
});

test('finding 792: the first trade is undone instead: the offer is refused then, and nothing is locked', () => {
  const w = paidKatana();
  w.open(w.a, w.c, KATANA, []);
  w.ev(w.a, 'TradeConfirm');
  w.applied(w.b, KATANA); // "I had none"
  assert.equal(w.has('c1', 'daedric_katana') + w.has('c2', 'daedric_katana') + w.has('c3', 'daedric_katana'), 0);
  assert.deepEqual([w.table().theirs, w.table().theirStage], [[], 0]);
  assert.ok(w.told(1, 'TradeEnd').some((s) => s.body.open === true && s.body.why === 'not_held:daedric_katana'), 'they are told');
});

test('finding 792: the partner leaves: the offer comes onto the table; they never answer: it is refused, as ever, when the lock ends', () => {
  const gone = paidKatana();
  gone.open(gone.a, gone.c, KATANA, []);
  gone.trades.end(gone.b, 'left');
  assert.deepEqual(gone.table().theirs, KATANA);
  const mute = paidKatana();
  mute.open(mute.a, mute.c, KATANA, []);
  mute.ev(mute.a, 'TradeConfirm');
  const before = mute.told(1, 'TradeEnd').length;
  mute.pass(HOLD_MS + 1);
  mute.fire();
  // Never silence: the ordinary refusal, the trade still open, nothing on the table and nothing locked.
  assert.deepEqual(mute.told(1, 'TradeEnd').slice(before).map((s) => s.body), [{ ok: false, why: 'not_held:daedric_katana', open: true }]);
  assert.deepEqual([mute.table().theirs, mute.table().theirStage], [[], 0]);
  mute.ev(mute.a, 'TradeOffer', { payload: JSON.stringify(KATANA) });
  assert.deepEqual(mute.table().theirs, KATANA, 'offered again, it is taken: the lock is over');
});

test('finding 792: other people\'s trades do not make the wait longer: it ends 20 s after the swap', () => {
  const w = paidKatana();
  w.pass(HOLD_MS - 5_000);
  w.open(w.a, w.c, KATANA, []);
  assert.equal(w.waits(), 5_050);
  w.pass(3_000);
  w.trades.end(w.other, 'left'); // anybody's leaving looks at the waiting offers again
  assert.equal(w.waits(), 2_050);
});

test('finding 792: another offer or a cancel takes the waiting one back; more than one has is refused at once', () => {
  const w = paidKatana();
  w.open(w.a, w.c, KATANA, []);
  w.ev(w.a, 'TradeOffer', { payload: '[]' });
  w.applied(w.b);
  assert.deepEqual(w.table().theirs, []);
  const x = paidKatana();
  x.open(x.a, x.c, KATANA, []);
  x.ev(x.a, 'TradeCancel');
  const sent = x.sent.length;
  x.applied(x.b); x.pass(HOLD_MS + 1); x.fire();
  assert.equal(x.sent.length, sent, 'nothing comes of it any more');
  const y = paidKatana();
  y.open(y.a, y.c, [{ id: 'daedric_katana', n: 2 }], []);
  assert.equal(y.told(1, 'TradeEnd').at(-1)?.body.why, 'not_held:daedric_katana');
});

test('finding 792: they change an accepted offer and the new one waits: the partner cannot close the old deal meanwhile', () => {
  const w = world([{ id: 'gold_001', n: 5000 }], [...KATANA, { id: 'p_heal', n: 1 }]);
  w.applied(w.a);
  w.docs.set('c1', [...w.docs.get('c1')!, { id: 'ruby', n: 1 }]);
  w.open(w.a, w.c, [{ id: 'ruby', n: 1 }], []);
  w.ev(w.a, 'TradeConfirm'); w.ev(w.c, 'TradeConfirm'); w.ev(w.a, 'TradeConfirm'); // only c's last accept is missing
  w.ev(w.a, 'TradeOffer', { payload: JSON.stringify(KATANA) }); // no: the katana instead
  w.ev(w.c, 'TradeConfirm');
  assert.deepEqual([w.has('c1', 'ruby'), w.has('c3', 'ruby')], [1, 0], 'the ruby was taken off the table');
  w.applied(w.b);
  const t = w.sent.filter((s) => s.to === 3 && s.event === 'TradeState').at(-1)!.body;
  assert.deepEqual([t.theirs, t.myStage, t.theirStage], [KATANA, 0, 0]);
});
