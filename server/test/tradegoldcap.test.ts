// OT3-1063 finding 390: a trade or a collected letter must not push a stack past what a declaration
// may carry (gold 100,000,000; any other record 1,000,000). Over the cap, every later
// PlayerInventory entry for that record is malformed, the stored count stands for good, and gold
// spent at a merchant comes back at the next relog.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Trades, type Item, type LedgerEntry } from '../src/core/trade';
import type { Player } from '../src/core/players';

function world(goldA: number, goldB: number) {
  const players = [1, 2].map((i) => ({ id: i, name: `P${i}`, charId: `c${i}`, accountKey: `a${i}`, cellKey: '0,0', inWorld: true } as Player));
  const docs = new Map<string, Item[]>([['c1', [{ id: 'gold_001', n: goldA }]], ['c2', [{ id: 'gold_001', n: goldB }]]]);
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
  return { players, docs, sent, ledger, trades, ev };
}
const gold = (inv: Item[] | undefined) => inv?.find((i) => i.id === 'gold_001')?.n ?? 0;

test('a trade that would put the receiver over 100,000,000 gold is refused with nothing moved', () => {
  const w = world(60_000_000, 60_000_000);
  const [a, b] = w.players as [Player, Player];
  w.ev(a, 'TradeRequest', { name: 'P2' });
  w.ev(b, 'TradeAccept', { name: 'P1' });
  w.ev(a, 'TradeOffer', { payload: JSON.stringify([{ id: 'gold_001', n: 50_000_000 }]) });
  w.ev(a, 'TradeConfirm'); w.ev(b, 'TradeConfirm'); w.ev(a, 'TradeConfirm'); w.ev(b, 'TradeConfirm');
  assert.equal(w.ledger.length, 0, 'no trade committed');
  assert.equal(gold(w.docs.get('c1')), 60_000_000);
  assert.equal(gold(w.docs.get('c2')), 60_000_000);
  const end = w.sent.filter((s) => s.event === 'TradeEnd').at(-1);
  assert.equal(end?.body.ok, false);
  assert.equal(end?.body.why, 'too_much:gold_001');
});

test('a trade up to exactly the cap still goes through', () => {
  const w = world(50_000_000, 50_000_000);
  const [a, b] = w.players as [Player, Player];
  w.ev(a, 'TradeRequest', { name: 'P2' });
  w.ev(b, 'TradeAccept', { name: 'P1' });
  w.ev(a, 'TradeOffer', { payload: JSON.stringify([{ id: 'gold_001', n: 50_000_000 }]) });
  w.ev(a, 'TradeConfirm'); w.ev(b, 'TradeConfirm'); w.ev(a, 'TradeConfirm'); w.ev(b, 'TradeConfirm');
  assert.equal(w.ledger.length, 1);
  assert.equal(gold(w.docs.get('c2')), 100_000_000);
});

test('collecting a letter that would put the pack over the cap is refused; the letter keeps its gold', () => {
  const w = world(0, 90_000_000);
  const b = w.players[1]!;
  let emptied = false;
  const ok = w.trades.escrowIn(b, { items: [{ id: 'gold_001', n: 20_000_000 }] }, 7, 'P1', () => { emptied = true; });
  assert.equal(ok, false);
  assert.equal(emptied, false, 'the letter was not emptied');
  assert.equal(gold(w.docs.get('c2')), 90_000_000);
});
