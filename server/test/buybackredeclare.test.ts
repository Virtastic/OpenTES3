// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 156): AN HONEST BUY OF AN ID THAT LEFT THE PACK WITHIN THE HOUR WAS A REDECLARE.
// 20 iron arrows handed to a friend (a trade give: a departure), then 20 bought at the smith: the
// declaration's gain had no server-seen source and an outstanding departure, so it was counted as
// a redeclare (refused and staff-flagged under enforce). The merchant purse rise the server saw
// (worldstate purse op) now explains the bought units, priced at least BUY_PRICE_FLOOR of the value.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStateEvent } from '../src/core/playerstate';
import { jsToL } from '../src/proto/lser';
import { departures } from '../src/core/departures';
import { notePursePaid, spendPursePaid, PURSE_PAID_MS } from '../src/core/economy';
import { metrics } from '../src/metrics';

type Inv = { id: string; n: number }[];
const ARROW = 'iron arrow';
const VALUE: Record<string, number> = { [ARROW]: 1, 'daedric dai-katana': 50_000 };
let seq = 9000;
function rig(start: Inv) {
  const doc: { inventory?: Inv } = { inventory: start.map((i) => ({ ...i })) };
  const id = ++seq;
  const player = { id, charId: `bb${id}`, name: `B${id}`, accountKey: `ab${id}`, cellKey: '0,0',
    peer: { sendEvent: () => undefined } } as never as Record<string, unknown>;
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, fn: (d: typeof doc) => void) => fn(doc) },
    roster: { inWorld: () => [] }, peerFor: () => undefined, isPeer: () => false, worldPeer: () => undefined,
    itemValue: (rid: string) => VALUE[rid],
  } as never;
  const declare = (items: Inv) => handleStateEvent(ctx, player as never, 'PlayerInventory', jsToL({ items }));
  const count = (rid: string) => (doc.inventory ?? []).filter((i) => i.id === rid).reduce((a, i) => a + i.n, 0);
  return { player, declare, count };
}
const counted = (mode: string): number => ['none', 'client_credit', 'gold_hint', 'gold_fell']
  .reduce((a, basis) => a + (metrics.itemRedeclared.get({ mode, basis }) ?? 0), 0);

test('finding 156: arrows given to a friend, then bought at the smith (purse rose): no redeclare, enforce stores them', () => {
  for (const mode of ['observe', 'enforce'] as const) {
    departures.reset();
    departures.mode = mode;
    const r = rig([{ id: 'gold_001', n: 100 }]);
    departures.depart(r.player as never, ARROW, 20); // the trade give
    notePursePaid(r.player as never, 20); // the smith's purse rose by the price
    const c0 = counted(mode);
    r.declare([{ id: 'gold_001', n: 80 }, { id: ARROW, n: 20 }]);
    assert.equal(counted(mode), c0, `${mode}: not a redeclare`);
    assert.equal(r.count(ARROW), 20, `${mode}: the bought arrows land`);
  }
  departures.reset();
});

test('finding 156: the purse explains only what its gold buys; with no purse rise it is a redeclare as before', () => {
  departures.reset();
  departures.mode = 'enforce';
  const r = rig([{ id: 'gold_001', n: 100 }]);
  departures.depart(r.player as never, 'daedric dai-katana', 1);
  notePursePaid(r.player as never, 5); // a 5-gold trinket bought, the katana redeclared
  const c0 = counted('enforce');
  r.declare([{ id: 'gold_001', n: 95 }, { id: 'daedric dai-katana', n: 1 }]);
  assert.equal(counted('enforce'), c0 + 1, 'counted');
  assert.equal(r.count('daedric dai-katana'), 0, 'refused');
  const r2 = rig([{ id: 'gold_001', n: 100 }]);
  departures.depart(r2.player as never, ARROW, 20);
  r2.declare([{ id: 'gold_001', n: 80 }, { id: ARROW, n: 20 }]); // gold fell, no purse rose
  assert.equal(counted('enforce'), c0 + 2, 'no server-seen purchase: still a redeclare');
  departures.reset();
});

test('finding 156: the pool prices units at the floor, spends once, and expires', () => {
  const p = { id: 1 } as never;
  notePursePaid(p, 100, 1_000);
  assert.equal(spendPursePaid(p, 10, 100, 1_000), 4, '25 gold a unit of value 100');
  assert.equal(spendPursePaid(p, 10, undefined, 1_000), 0, 'no value: nothing explained');
  assert.equal(spendPursePaid(p, 10, 1, 1_000), 0, 'spent');
  notePursePaid(p, 10, 2_000);
  assert.equal(spendPursePaid(p, 10, 1, 2_000 + PURSE_PAID_MS + 1), 0, 'expired');
});
