// OT3-1063 finding 392: a potion drunk (an arrow fired, a scroll read) in the moment before the
// trade swap duplicated one copy. The server swaps from its saved count, so the receiver got all
// N offered; the giver's client, holding N-1, removed what it had and reported the rest `short`,
// and the server only logged it. Repeatable: offer N potions, drink one as the friend accepts.
// The shortfall is now taken back from the receiver, whom the swap overpaid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Trades, type Item, type LedgerEntry } from '../src/core/trade';
import type { Player } from '../src/core/players';
import type { LValue } from '../src/proto/lser';

function world() {
  const players = [1, 2].map((i) => ({ id: i, name: `P${i}`, charId: `c${i}`, accountKey: `a${i}`, cellKey: '0,0', inWorld: true } as Player));
  const docs = new Map<string, Item[]>([['c1', [{ id: 'p_heal', n: 3 }]], ['c2', [{ id: 'gold_001', n: 10 }]]]);
  const sent: { to: number; event: string; body: Record<string, unknown> }[] = [];
  const ledger: LedgerEntry[] = [];
  const trades = new Trades({
    findByName: (name) => players.find((p) => p.name === name),
    inventoryOf: (c) => docs.get(c) ?? [],
    setInventory: (c, inv) => docs.set(c, inv),
    send: (p, event, body) => sent.push({ to: p.id, event, body }),
    ledger: (e) => ledger.push(e),
    now: () => 0,
  });
  const ev = (p: Player, name: string, body: Record<string, string> = {}) => trades.handleEvent(p, name, new Map(Object.entries(body)));
  const [a, b] = players as [Player, Player];
  ev(a, 'TradeRequest', { name: 'P2' });
  ev(b, 'TradeAccept', { name: 'P1' });
  ev(a, 'TradeOffer', { payload: JSON.stringify([{ id: 'p_heal', n: 3 }]) });
  ev(a, 'TradeConfirm'); ev(b, 'TradeConfirm'); ev(a, 'TradeConfirm'); ev(b, 'TradeConfirm');
  assert.equal(ledger.length, 1, 'the trade went through');
  const id = sent.find((s) => s.event === 'TradeApply' && s.to === 1)!.body.id as number;
  const applied = (p: Player, tid: number, short: Item[]) => trades.handleEvent(p, 'TradeApplied', new Map<string, LValue>([
    ['id', tid], ['short', new Map<number, LValue>(short.map((s, k) => [k + 1, new Map<string, LValue>([['id', s.id], ['n', s.n]])]))]]));
  return { a, b, docs, sent, ledger, id, applied };
}
const n = (inv: Item[] | undefined, id: string) => inv?.find((i) => i.id === id)?.n ?? 0;

test('a copy drunk before the swap is taken back from the receiver, not duplicated', () => {
  const w = world();
  assert.equal(n(w.docs.get('c2'), 'p_heal'), 3);
  w.applied(w.a, w.id, [{ id: 'p_heal', n: 1 }]); // A drank one: removed 2, short 1
  assert.equal(n(w.docs.get('c2'), 'p_heal'), 2, 'the receiver holds what the giver really had');
  const fix = w.sent.filter((s) => s.to === 2 && s.event === 'TradeApply').at(-1)!;
  assert.deepEqual(fix.body.remove, [{ id: 'p_heal', n: 1 }], "the receiver's engine is told to remove it");
  assert.equal(w.ledger.length, 2, 'the reclaim is in the ledger');
});

test('the reclaim is bounded: only what that trade gave, once, and only for that trade id', () => {
  const w = world();
  w.applied(w.a, w.id + 99, [{ id: 'p_heal', n: 1 }]); // another apply (a letter): not this trade
  assert.equal(n(w.docs.get('c2'), 'p_heal'), 3);
  w.applied(w.a, w.id, [{ id: 'p_heal', n: 50 }, { id: 'gold_001', n: 5 }]); // gold was not given
  assert.equal(n(w.docs.get('c2'), 'p_heal'), 0, 'at most what was given');
  assert.equal(n(w.docs.get('c2'), 'gold_001'), 10, 'nothing that trade did not give');
  w.applied(w.a, w.id, [{ id: 'p_heal', n: 1 }]);
  assert.equal(w.ledger.length, 2, 'a second report reclaims nothing');
});

test('the receiver no longer holding it: what is left is taken, nothing goes negative', () => {
  const w = world();
  w.docs.set('c2', [{ id: 'gold_001', n: 10 }, { id: 'p_heal', n: 1 }]); // passed two on already
  w.applied(w.a, w.id, [{ id: 'p_heal', n: 2 }]);
  assert.equal(n(w.docs.get('c2'), 'p_heal'), 0);
});
