// OT3-177: the trade escrow. The acceptance gate is 1,000 scripted trades with no item duplicated
// or lost, disconnects mid-trade included.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { Trades, parseOffer, type Item, type LedgerEntry } from '../src/core/trade';
import { departures } from '../src/core/departures';
import type { Player } from '../src/core/players';

type Sent = { to: number; event: string; body: Record<string, unknown> };

function world(n: number, seed = 1, blocked: (a: Player, b: Player) => boolean = () => false) {
  let s = seed;
  const rnd = (k: number) => { s = (s * 1103515245 + 12345) % 2 ** 31; return s % k; };
  const players: Player[] = [];
  const docs = new Map<string, Item[]>();
  const client = new Map<number, Map<string, number>>(); // what each engine holds
  for (let i = 1; i <= n; i++) {
    players.push({ id: i, name: `P${i}`, charId: `c${i}`, accountKey: `a${i}`, cellKey: '0,0', inWorld: true } as Player);
    const inv = [{ id: 'gold_001', n: 500 }, { id: `sword_${i}`, n: 1 }, { id: 'arrow', n: 50 + i }];
    docs.set(`c${i}`, inv);
    client.set(i, new Map(inv.map((x) => [x.id, x.n])));
  }
  const sent: Sent[] = [];
  const ledger: LedgerEntry[] = [];
  const trades = new Trades({
    findByName: (name) => players.find((p) => p.name === name && p.inWorld),
    inventoryOf: (c) => docs.get(c) ?? [],
    setInventory: (c, inv) => docs.set(c, inv),
    send: (p, event, body) => sent.push({ to: p.id, event, body }),
    ledger: (e) => ledger.push(e),
    now: () => 0,
    blocked,
  });
  const ev = (p: Player, name: string, body: Record<string, string> = {}) =>
    trades.handleEvent(p, name, new Map(Object.entries(body)));
  return { players, docs, client, sent, ledger, trades, ev, rnd };
}

const totals = (docs: Map<string, Item[]>) => {
  const t = new Map<string, number>();
  for (const inv of docs.values()) for (const i of inv) t.set(i.id, (t.get(i.id) ?? 0) + i.n);
  return t;
};

test('a locked offer needs both accepts; changing it re-opens the deal', () => {
  const w = world(2);
  const [a, b] = w.players;
  w.ev(a!, 'TradeRequest', { name: 'P2' });
  w.ev(b!, 'TradeAccept', { name: 'P1' });
  w.ev(a!, 'TradeOffer', { payload: JSON.stringify([{ id: 'gold_001', n: 100 }]) });
  w.ev(a!, 'TradeConfirm'); w.ev(a!, 'TradeConfirm'); // second accept before they locked: ignored
  w.ev(b!, 'TradeConfirm');
  w.ev(b!, 'TradeOffer', { payload: JSON.stringify([{ id: 'arrow', n: 5 }]) }); // resets both
  w.ev(a!, 'TradeConfirm'); w.ev(b!, 'TradeConfirm'); w.ev(a!, 'TradeConfirm');
  assert.equal(w.ledger.length, 0, 'one accept is not a deal');
  w.ev(b!, 'TradeConfirm');
  assert.equal(w.ledger.length, 1);
  assert.deepEqual(w.docs.get('c1')!.find((i) => i.id === 'arrow'), { id: 'arrow', n: 56 });
  assert.deepEqual(w.docs.get('c2')!.find((i) => i.id === 'gold_001'), { id: 'gold_001', n: 600 });
  const apply = w.sent.filter((x) => x.event === 'TradeApply' && x.to === 2)[0]!.body;
  assert.deepEqual(apply.add, [{ id: 'gold_001', n: 100 }]);
  assert.equal(a!.tradeHoldUntil !== undefined && b!.tradeHoldUntil !== undefined, true);
});

test('an offer beyond what the doc holds is refused; bad payloads too', () => {
  const w = world(2);
  const [a, b] = w.players;
  w.ev(a!, 'TradeRequest', { name: 'P2' });
  w.ev(b!, 'TradeAccept', { name: 'P1' });
  w.ev(a!, 'TradeOffer', { payload: JSON.stringify([{ id: 'sword_2', n: 1 }]) });
  srcMatch(String(w.sent.filter((x) => x.event === 'TradeEnd').at(-1)!.body.why), /not_held/);
  assert.equal(parseOffer('[{"id":"x","n":-1}]'), undefined);
  assert.equal(parseOffer('nope'), undefined);
  assert.deepEqual(parseOffer('[{"id":"A","n":1},{"id":"a","n":2}]'), [{ id: 'a', n: 3 }]);
});

test('1,000 scripted trades: nothing duplicated or lost, disconnects mid-trade included', () => {
  const w = world(6, 7);
  const start = totals(w.docs);
  let done = 0, dropped = 0;
  const pickOffer = (p: Player): Item[] => {
    const inv = w.docs.get(p.charId)!;
    if (inv.length === 0 || w.rnd(5) === 0) return [];
    const it = inv[w.rnd(inv.length)]!;
    return [{ id: it.id, n: 1 + w.rnd(it.n) }];
  };
  // Engines apply what they were sent; one that "disconnected" reloads from its doc instead.
  const flush = () => {
    for (const s of w.sent.splice(0)) {
      if (s.event !== 'TradeApply') continue;
      const inv = w.client.get(s.to)!;
      for (const r of s.body.remove as Item[]) inv.set(r.id, (inv.get(r.id) ?? 0) - r.n);
      for (const r of s.body.add as Item[]) inv.set(r.id, (inv.get(r.id) ?? 0) + r.n);
      w.trades.handleEvent(w.players[s.to - 1]!, 'TradeApplied', new Map([['id', s.body.id as number]])); // as global.lua does
    }
  };
  for (let i = 0; i < 1000; i++) {
    const a = w.players[w.rnd(6)]!;
    let b = w.players[w.rnd(6)]!;
    if (b === a) b = w.players[(a.id) % 6]!;
    w.ev(a, 'TradeRequest', { name: b.name });
    w.ev(b, 'TradeAccept', { name: a.name });
    const steps: (() => void)[] = [
      () => w.ev(a, 'TradeOffer', { payload: JSON.stringify(pickOffer(a)) }),
      () => w.ev(b, 'TradeOffer', { payload: JSON.stringify(pickOffer(b)) }),
      () => w.ev(a, 'TradeConfirm'), () => w.ev(b, 'TradeConfirm'),
      () => w.ev(a, 'TradeConfirm'), () => w.ev(b, 'TradeConfirm'),
    ];
    const cut = w.rnd(10) === 0 ? w.rnd(steps.length) : -1; // ~10% drop at a random step
    const before = w.ledger.length;
    for (let k = 0; k < steps.length; k++) {
      if (k === cut) {
        const who = w.rnd(2) ? a : b;
        w.trades.end(who, 'left');
        // Reconnect: a fresh engine is restored from the doc (global.lua restoreTick).
        w.client.set(who.id, new Map(w.docs.get(who.charId)!.map((x) => [x.id, x.n])));
        dropped++;
        break;
      }
      steps[k]!();
    }
    w.trades.handleEvent(a, 'TradeCancel', undefined); // whatever is left open
    flush();
    if (w.ledger.length > before) done++;
    assert.deepEqual(totals(w.docs), start, `trade ${i}: the world's items changed`);
  }
  for (const p of w.players) {
    const doc = new Map(w.docs.get(p.charId)!.map((x) => [x.id, x.n]));
    const eng = new Map([...w.client.get(p.id)!].filter(([, n]) => n !== 0));
    assert.deepEqual(eng, doc, `${p.name}'s engine and doc agree`);
  }
  assert.equal(w.trades.activeTrades(), 0);
  assert.ok(done > 500, `most trades completed (${done})`);
  assert.ok(dropped > 50, `disconnects exercised (${dropped})`);
});

test('charge (OT3-450): a server fare leaves the doc, the ledger and a TradeApply; short = nothing taken', () => {
  const w = world(2);
  const [a, b] = w.players;
  assert.equal(w.trades.charge(a!, [{ id: 'Gold_001', n: 120 }], 'party_fare'), 'ok');
  assert.deepEqual(w.docs.get('c1')!.find((i) => i.id === 'gold_001'), { id: 'gold_001', n: 380 });
  assert.equal(w.ledger.length, 1);
  assert.equal(w.ledger[0]!.b.char, 'server:party_fare');
  assert.deepEqual(w.ledger[0]!.a.gave, [{ id: 'gold_001', n: 120 }]);
  const apply = w.sent.filter((x) => x.event === 'TradeApply' && x.to === 1).at(-1)!.body;
  assert.deepEqual(apply, { id: 0, remove: [{ id: 'gold_001', n: 120 }], add: [], seq: 1 });
  assert.ok(a!.tradeHoldUntil !== undefined, 'declarations wait for the apply');
  // More than the purse: refused, nothing moves.
  assert.equal(w.trades.charge(a!, [{ id: 'gold_001', n: 381 }], 'party_fare'), 'short');
  assert.deepEqual(w.docs.get('c1')!.find((i) => i.id === 'gold_001'), { id: 'gold_001', n: 380 });
  assert.equal(w.ledger.length, 1);
  // Gold on the table in an open trade cannot pay a fare.
  w.ev(a!, 'TradeRequest', { name: 'P2' });
  w.ev(b!, 'TradeAccept', { name: 'P1' });
  w.ev(a!, 'TradeOffer', { payload: JSON.stringify([{ id: 'gold_001', n: 300 }]) });
  assert.equal(w.trades.charge(a!, [{ id: 'gold_001', n: 100 }], 'party_fare'), 'short');
  assert.equal(w.trades.charge(a!, [{ id: 'gold_001', n: 80 }], 'party_fare'), 'ok');
  assert.equal(w.trades.charge(a!, [], 'party_fare'), 'ok', 'nothing to take is not a refusal');
});

test('OT3-3807: a fare given back: the doc, the ledger, the engine, and no departure is left, after a crash either', () => {
  const w = world(1), [a] = w.players, out = () => departures.outstanding(a!, 'gold_001', Date.now()), before = out();
  assert.equal(w.trades.charge(a!, [{ id: 'gold_001', n: 120 }], 'party_fare'), 'ok');
  assert.equal(w.trades.refund(a!, [{ id: 'gold_001', n: 120 }], 'fare'), true);
  assert.deepEqual(w.docs.get('c1')!.find((i) => i.id === 'gold_001'), { id: 'gold_001', n: 500 });
  assert.deepEqual(w.sent.filter((x) => x.event === 'TradeApply').at(-1)!.body, { id: 0, remove: [], add: [{ id: 'gold_001', n: 120 }], seq: 2 });
  assert.equal(a!.serverCredited?.get('gold_001'), 120);
  assert.equal(out(), before);
  const d = new (departures.constructor as new () => typeof departures)();
  d.rebuild(w.ledger.map((e) => ({ ...e, ts: Date.now() })));
  assert.equal(d.outstanding(a!, 'gold_001', Date.now()), 0);
});

test('OT3-941: an offer refused inside an open trade is told as open, the state is sent again, and the trade stays', () => {
  const w = world(3);
  const [a, b, c] = w.players;
  w.ev(a!, 'TradeRequest', { name: 'P2' });
  w.ev(b!, 'TradeAccept', { name: 'P1' });
  for (const payload of [JSON.stringify([{ id: 'sword_2', n: 1 }]), 'nope']) {
    const from = w.sent.length;
    w.ev(a!, 'TradeOffer', { payload });
    const after = w.sent.slice(from);
    const end = after.find((x) => x.event === 'TradeEnd');
    assert.ok(end && end.to === a!.id, 'the offerer is told');
    assert.equal(end!.body.ok, false);
    assert.equal(end!.body.open, true, 'as a refusal inside a trade that stays open');
    assert.deepEqual(after.filter((x) => x.event === 'TradeState').map((x) => x.to).sort(), [a!.id, b!.id], 'the card state is sent again');
    assert.equal(after.some((x) => x.event === 'TradeEnd' && x.to === b!.id), false, 'the other side is not told it ended');
  }
  // still open: the offerer can go on (a valid offer is taken) and cancel
  w.ev(a!, 'TradeOffer', { payload: JSON.stringify([{ id: 'arrow', n: 2 }]) });
  const st = w.sent.filter((x) => x.event === 'TradeState' && x.to === b!.id).at(-1)!;
  assert.deepEqual(st.body.theirs, [{ id: 'arrow', n: 2 }]);
  w.ev(c!, 'TradeRequest', { name: 'P1' });
  assert.equal(w.sent.at(-1)!.body.why, 'busy', 'a third player still finds P1 trading');
  w.ev(a!, 'TradeCancel');
  const ends = w.sent.filter((x) => x.event === 'TradeEnd' && x.body.why === 'cancelled').map((x) => x.to).sort();
  assert.deepEqual(ends, [a!.id, b!.id]);
  assert.equal(w.sent.filter((x) => x.event === 'TradeEnd' && x.body.why === 'cancelled').every((x) => x.body.open === undefined), true,
    'a real end carries no open flag');
});

// Finding 1107: two friends who both press Trade each got the other's question. The first to accept opened it, and
// the second was told "One of you is busy (already trading ...)".
test('1107: asking somebody who has just asked you opens the trade', () => {
  const w = world(3);
  const [a, b, c] = w.players;
  w.ev(a!, 'TradeRequest', { name: 'P2' });
  w.ev(b!, 'TradeRequest', { name: 'P1' });
  const open = (id: number) => w.sent.filter((x) => x.event === 'TradeState' && x.to === id).length;
  assert.deepEqual([open(1), open(2)], [1, 1]);
  assert.equal(w.sent.filter((x) => x.event === 'TradeAsk' && x.to === 1).length, 0, 'and asks nothing back');
  w.ev(a!, 'TradeOffer', { payload: JSON.stringify([{ id: 'gold_001', n: 1 }]) });
  assert.equal(open(2), 2, 'it is a trade like any other');
  w.ev(a!, 'TradeCancel');
  w.ev(b!, 'TradeRequest', { name: 'P1' }); // the first question was used up: this one is new
  assert.equal(w.sent.filter((x) => x.event === 'TradeAsk' && x.to === 1).length, 1);
  w.ev(c!, 'TradeRequest', { name: 'P2' });
  assert.equal(w.sent.filter((x) => x.event === 'TradeAsk' && x.to === 2 && x.body.fromName === 'P3').length, 1, 'somebody else still asks');
});

// Finding 1115: every other invite is gone once one of the two blocks the other; the trade question still stood.
test('1115: a trade question is void once either side has blocked the other', () => {
  let block = false;
  const w = world(2, 1, () => block);
  const [a, b] = w.players;
  w.ev(a!, 'TradeRequest', { name: 'P2' });
  block = true; // within the half minute the question is good for
  w.ev(b!, 'TradeAccept', { name: 'P1' });
  assert.equal(w.sent.filter((x) => x.event === 'TradeState').length, 0, 'no trade opens');
  assert.deepEqual(w.sent.at(-1), { to: 2, event: 'TradeEnd', body: { ok: false, why: 'no_request' } }, 'told as an expired question: a block is not announced');
  block = false;
  w.ev(b!, 'TradeAccept', { name: 'P1' });
  assert.equal(w.sent.filter((x) => x.event === 'TradeState').length, 0, 'and it does not come back with the block lifted');
});
