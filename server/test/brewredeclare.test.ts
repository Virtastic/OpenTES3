// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 157): AN HONEST BREW OF A POTION ID THAT LEFT THE PACK WITHIN THE HOUR WAS A
// REDECLARE. A brew reuses a matching potion record, so 3 potions handed to a friend and then 3
// brewed from the same recipe were a gain of a departed id (basis client_credit): counted, and
// refused under enforce. The ingredients that left the pack now explain the brewed units.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStateEvent } from '../src/core/playerstate';
import { jsToL } from '../src/proto/lser';
import { departures } from '../src/core/departures';
import { itemSources } from '../src/core/itemsource';
import { noteBrewFell, spendBrewFell, BREW_FELL_MS } from '../src/core/economy';
import { metrics } from '../src/metrics';

type Inv = { id: string; n: number }[];
const POTION = 'p_restore_fatigue_b';
const FX: Record<string, [number, number][]> = {
  ingred_wickwheat_01: [[77, -1]], ingred_saltrice_01: [[77, -1]], [POTION]: [[77, -1]],
};
let seq = 9500;
function rig(start: Inv) {
  const doc: { inventory?: Inv } = { inventory: start.map((i) => ({ ...i })) };
  const id = ++seq;
  const player = { id, charId: `br${id}`, name: `R${id}`, accountKey: `ar${id}`, cellKey: '0,0',
    peer: { sendEvent: () => undefined } } as never as Record<string, unknown>;
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, fn: (d: typeof doc) => void) => fn(doc) },
    roster: { inWorld: () => [] }, peerFor: () => undefined, isPeer: () => false, worldPeer: () => undefined,
    itemEffects: (rid: string) => FX[rid],
  } as never;
  const declare = (items: Inv) => handleStateEvent(ctx, player as never, 'PlayerInventory', jsToL({ items }));
  const count = (rid: string) => (doc.inventory ?? []).filter((i) => i.id === rid).reduce((a, i) => a + i.n, 0);
  return { player, declare, count };
}
const counted = (mode: string): number => ['none', 'client_credit', 'gold_hint', 'gold_fell']
  .reduce((a, basis) => a + (metrics.itemRedeclared.get({ mode, basis }) ?? 0), 0);

test('finding 157: potions given to a friend, then brewed again from the same recipe: no redeclare, enforce stores them', () => {
  for (const mode of ['observe', 'enforce'] as const) {
    departures.reset();
    departures.mode = mode;
    const r = rig([{ id: 'ingred_wickwheat_01', n: 5 }, { id: 'ingred_saltrice_01', n: 5 }]);
    departures.depart(r.player as never, POTION, 3); // the trade give
    itemSources.reportCredits(r.player as never, 'alchemy', [{ id: POTION, n: 3 }]); // the client's brew report
    const c0 = counted(mode);
    r.declare([{ id: 'ingred_wickwheat_01', n: 2 }, { id: 'ingred_saltrice_01', n: 2 }, { id: POTION, n: 3 }]);
    assert.equal(counted(mode), c0, `${mode}: not a redeclare`);
    assert.equal(r.count(POTION), 3, `${mode}: the brewed potions land`);
  }
  departures.reset();
});

test('finding 157: with no ingredients gone, or no brew report, it is a redeclare as before', () => {
  departures.reset();
  departures.mode = 'enforce';
  const r = rig([{ id: 'ingred_wickwheat_01', n: 5 }]);
  departures.depart(r.player as never, POTION, 3);
  itemSources.reportCredits(r.player as never, 'alchemy', [{ id: POTION, n: 3 }]);
  const c0 = counted('enforce');
  r.declare([{ id: 'ingred_wickwheat_01', n: 5 }, { id: POTION, n: 3 }]); // nothing consumed
  assert.equal(counted('enforce'), c0 + 1, 'counted');
  assert.equal(r.count(POTION), 0, 'refused');
  const r2 = rig([{ id: 'ingred_wickwheat_01', n: 5 }, { id: 'ingred_saltrice_01', n: 5 }]);
  departures.depart(r2.player as never, POTION, 3);
  r2.declare([{ id: 'ingred_wickwheat_01', n: 2 }, { id: 'ingred_saltrice_01', n: 2 }, { id: POTION, n: 3 }]); // no brew report
  assert.equal(counted('enforce'), c0 + 2, 'no brew reported: still a redeclare');
  departures.reset();
});

test('finding 157: the pool explains the second largest fall, never the potion itself, spends once, and expires', () => {
  const p = { id: 1 } as never;
  noteBrewFell(p, new Map([['a', 5], ['b', 2], [POTION, 9]]), 1_000);
  assert.equal(spendBrewFell(p, POTION, 10, 1_000), 2, 'two of each ingredient: two potions');
  assert.equal(spendBrewFell(p, POTION, 10, 1_000), 0, 'one ingredient left: none');
  noteBrewFell(p, new Map([['a', 1], ['b', 1]]), 2_000);
  assert.equal(spendBrewFell(p, POTION, 1, 2_000 + BREW_FELL_MS + 1), 0, 'expired');
});
