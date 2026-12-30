// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2514: WHAT A CHARACTER HANDED OVER IN A TRADE STAYS HANDED OVER ACROSS A DROPPED LINE: counted over both of
// them, the chests and the floor (everyplace.ts).
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { HOLD_MS, Trades } from '../src/core/trade';
import type { Player } from '../src/core/players';
import { until } from './partygroup';
import { GOLD, RING, everywhere, play, start, sum, type Mover } from './everyplace';

const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };
type Stage = { myStage: number; theirStage: number };

/** `given` rings handed over in a trade: both agreed, and the server has told both pages. */
async function handOver(t: TestContext, given: number): Promise<{ m: Mover; taker: string; id: number }> {
  const m = await start(t, 'Giver', { warmMoves: true, opFirst: true }, BEFORE);
  const f = await m.w.join('Taker');
  m.c.sendEvent('TradeRequest', { name: 'Taker' });
  await f.c.waitEvent('TradeAsk');
  f.c.sendEvent('TradeAccept', { name: 'Giver' });
  await m.c.waitEvent('TradeState');
  m.c.sendEvent('TradeOffer', { payload: JSON.stringify([{ id: RING, n: given }]) });
  await f.c.waitEvent('TradeState', (v) => JSON.stringify(v).includes(RING));
  m.c.sendEvent('TradeConfirm', {});
  await f.c.waitEvent('TradeState', (v) => (v as Stage).theirStage === 1);
  f.c.sendEvent('TradeConfirm', {});
  await m.c.waitEvent('TradeState', (v) => (v as Stage).theirStage === 1);
  m.c.sendEvent('TradeConfirm', {});
  await f.c.waitEvent('TradeState', (v) => (v as Stage).theirStage === 2);
  f.c.sendEvent('TradeConfirm', {});
  const id = ((await m.c.waitEvent('TradeApply')).value as { id: number }).id;
  f.c.sendEvent('TradeApplied', { id, short: {} });
  return { m, taker: f.charId, id };
}

for (const [given, heard, acts] of [
  [2, false, ''],
  [2, false, 'put ring_test_a 2; '],
  [2, false, 'put ring_test_a 1; put ring_test_a 1; '],
  [1, false, 'put ring_test_a 2; '],
  [1, false, 'put ring_test_a 1; '],
  [2, false, 'drop ring_test_a 2; '],
  [1, false, 'drop ring_test_a 2; '],
  [1, false, 'put ring_test_a 1; drop ring_test_a 1; '],
  [1, true, 'put ring_test_a 1; '],
  [1, true, 'drop ring_test_a 1; '],
] as const) test(`2514: ${given} handed over${heard ? ', said so' : ''}: ${acts}a dropped line`, async (t) => {
  const { m, taker, id } = await handOver(t, given);
  if (heard) {
    m.add(RING, -given);
    m.c.sendEvent('TradeApplied', { id, short: {} });
    await m.answers();
  }
  await play(t, m, `left 0; ${acts}lose; back token; settle`);
  m.hear();
  await play(t, m, 'declare; settle');
  const theirs = (): number => (m.w.server.playerStore.getCached(taker)?.inventory ?? []).reduce((n, i) => n + (i.id === RING ? i.n : 0), 0);
  await until(() => theirs() === given, 'the other one has it');
  const at = (await everywhere(m, [RING]))[RING]!;
  m.c.close();
  assert.equal(sum(at) + given, 6, `${JSON.stringify(at)}, the page has ${m.have(RING)}; ${m.log.join('; ')}`);
  assert.equal(m.have(RING), at['pack'], 'the page and the record');
  if (heard) assert.deepEqual(m.log, [], 'nothing was refused');
});

// The server is started anew in between, by a crash (kill) or by a release (stop): what is on the disk speaks for it.
for (const [given, acts] of [
  [2, 'left 0; put ring_test_a 2; kill'],
  [1, 'left 0; put ring_test_a 2; kill'],
  [2, 'left 0; drop ring_test_a 2; kill'],
  [1, 'left 0; put ring_test_a 1; drop ring_test_a 1; kill'],
  [2, 'left 0; put ring_test_a 2; stop'],
  [1, 'left 0; kill'],
] as const) test(`2514: ${given} handed over: ${acts.split('; ').slice(1).join('; ')}: the server is started anew`, async (t) => {
  const { m, taker } = await handOver(t, given);
  await play(t, m, `${acts}; back name; settle`);
  m.hear();
  await play(t, m, 'declare; settle');
  const theirs = (): number => (m.w.server.playerStore.getCached(taker)?.inventory ?? []).reduce((n, i) => n + (i.id === RING ? i.n : 0), 0);
  await m.w.join('Taker', true); // the new server has not read their record yet
  await until(() => theirs() === given, 'the other one has it');
  const at = (await everywhere(m, [RING]))[RING]!;
  m.c.close();
  assert.equal(sum(at) + given, 6, `${JSON.stringify(at)}, the page has ${m.have(RING)}; ${m.log.join('; ')}`);
  assert.equal(m.have(RING), at['pack'], 'the page and the record');
});

/** One character's gold, and the record's list beside it, for any number of servers one after the other. */
function tradesOf(docs: Map<string, { id: string; n: number }[]>, handing: Map<string, { at: number; items: { id: string; n: number }[] }[]>, now: () => number,
  later: (ms: number, fn: () => void) => () => void = () => () => {}): Trades {
  return new Trades({ findByName: () => undefined, inventoryOf: (c: string) => docs.get(c) ?? [], setInventory: (c: string, i: { id: string; n: number }[]) => { docs.set(c, i); }, send: () => {},
    handingOf: (c: string) => handing.get(c), setHanding: (c: string, l: { at: number; items: { id: string; n: number }[] }[]) => { handing.set(c, l); }, ledger: () => {}, now, later } as never);
}

test('2514: the record keeps what was not answered, a new server reads it for a while, and an answer strikes it off', () => {
  let now = 1000;
  const docs = new Map([['c1', [{ id: GOLD, n: 100 }]]]), handing = new Map();
  const p = (id: number): Player => ({ id, name: 'P', charId: 'c1', accountKey: 'a', cellKey: '0,0', inWorld: true }) as Player;
  const one = tradesOf(docs, handing, () => now), first = p(1);
  one.charge(first, [{ id: GOLD, n: 10 }], 'fare');
  one.charge(first, [{ id: GOLD, n: 5 }], 'fare');
  one.handleEvent(first, 'TradeApplied', new Map([['id', 0]])); // the ten
  assert.equal(one.handedOverUnheard('c1', GOLD), 0, 'the line is there');
  now += 3_600_000; // the server was down for an hour
  const two = tradesOf(docs, handing, () => now);
  assert.equal(two.handedOverUnheard('c1', GOLD), 5);
  assert.equal(two.handedOverUnheard('c1', RING), 0);
  now += 300_000;
  assert.equal(two.handedOverUnheard('c1', GOLD), 5);
  const again = p(2);
  two.charge(again, [{ id: GOLD, n: 7 }], 'fare');
  assert.equal(two.handedOverUnheard('c1', GOLD), 5, 'this one is on a line that is there');
  two.suspend(again, 'connection_lost');
  assert.equal(two.handedOverUnheard('c1', GOLD), 12);
  now += 400_000;
  assert.equal(two.handedOverUnheard('c1', GOLD), 7, 'ten minutes from the start of the server, and from the end of the line');
  now += 600_000;
  assert.equal(two.handedOverUnheard('c1', GOLD), 0);
  two.charge(p(3), [{ id: GOLD, n: 1 }], 'fare');
  assert.equal(handing.get('c1')!.length, 1, 'what is over is not kept');
});

test('2514: what was over while the server ran on is not taken up again by the next one', () => {
  let now = 1000;
  const docs = new Map([['c1', [{ id: GOLD, n: 100 }]]]), handing = new Map(), timers: { at: number; fn: () => void }[] = [];
  const later = (ms: number, fn: () => void) => { timers.push({ at: now + ms, fn }); return () => {}; };
  const pass = (ms: number): void => { now += ms; for (const x of timers.splice(0)) if (x.at <= now) x.fn(); else timers.push(x); };
  const p = (id: number): Player => ({ id, name: 'P', charId: 'c1', accountKey: 'a', cellKey: '0,0', inWorld: true }) as Player;
  const one = tradesOf(docs, handing, () => now, later), first = p(1);
  one.charge(first, [{ id: GOLD, n: 10 }], 'fare');
  one.suspend(first, 'connection_lost');
  now += 60_000;
  one.rejoin(p(2));
  assert.equal(one.handedOverUnheard('c1', GOLD), 10);
  pass(11 * 60_000);
  assert.equal(tradesOf(docs, handing, () => now).handedOverUnheard('c1', GOLD), 0, 'eleven minutes later');
  // The server ended before that: once more ten minutes, but not a day later.
  one.charge(p(3), [{ id: GOLD, n: 5 }], 'fare');
  now += 1000;
  assert.equal(tradesOf(docs, handing, () => now).handedOverUnheard('c1', GOLD), 5);
  now += 86_400_001;
  assert.equal(tradesOf(docs, handing, () => now).handedOverUnheard('c1', GOLD), 0, 'a day later');
});

test('2514: an answer strikes off what it answers', () => {
  const docs = new Map([['c1', [{ id: GOLD, n: 100 }]]]), handing = new Map(), me = { id: 1, name: 'P', charId: 'c1', accountKey: 'a', cellKey: '0,0', inWorld: true } as Player;
  const one = tradesOf(docs, handing, () => 1000), left = (): number[] => (handing.get('c1') as { items: { n: number }[] }[]).map((h) => h.items[0]!.n);
  one.charge(me, [{ id: GOLD, n: 10 }], 'fare');
  one.charge(me, [{ id: GOLD, n: 5 }], 'fare');
  one.handleEvent(me, 'TradeApplied', new Map([['id', 0], ['seq', 0]]));
  assert.deepEqual(left(), [10, 5], 'stolen marks alone');
  one.handleEvent(me, 'TradeApplied', new Map([['id', 0], ['seq', 2]]));
  assert.deepEqual(left(), [10]);
  one.handleEvent(me, 'TradeApplied', new Map([['id', 0]])); // an older page
  assert.deepEqual(left(), []);
});

test('2514: what was handed over is remembered for a while, by character, and not once it was answered', () => {
  let now = 1000;
  const docs = new Map([['c1', [{ id: GOLD, n: 100 }]]]);
  const p = (id: number): Player => ({ id, name: 'P', charId: 'c1', accountKey: 'a', cellKey: '0,0', inWorld: true }) as Player;
  const trades = new Trades({ findByName: () => undefined, inventoryOf: (c: string) => docs.get(c) ?? [], setInventory: (c: string, i: { id: string; n: number }[]) => { docs.set(c, i); }, send: () => {},
    ledger: () => {}, now: () => now, later: () => () => {} } as never);
  const first = p(1);
  trades.charge(first, [{ id: GOLD, n: 10 }], 'fare');
  trades.charge(first, [{ id: GOLD, n: 5 }], 'fare');
  trades.handleEvent(first, 'TradeApplied', new Map([['id', 0]]));
  assert.equal(trades.handedOverUnheard('c1', GOLD), 0, 'the line is there');
  trades.suspend(first, 'connection_lost');
  assert.equal(trades.handedOverUnheard('c1', GOLD), 5);
  assert.equal(trades.handedOverUnheard('c1', RING), 0);
  assert.equal(trades.handedOverUnheard('c2', GOLD), 0);
  now += HOLD_MS + 300_000; // as long as a page can come back as it was (resumeWindowSec)
  assert.equal(trades.handedOverUnheard('c1', GOLD), 5);
  now += 600_000;
  assert.equal(trades.handedOverUnheard('c1', GOLD), 0);
});
