// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1764: a trader who walked with a player (Huleeya, to the bookshop)
// sells from a pack of that player's own from then on (finding 740), and nothing ever filled it up again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', ref = contentRef(50);
const REFS = { [CELL]: { 'c:50:0': { id: 'huleeya' } } };
const STOCK = [{ id: 'pick_journeyman_01', n: 2 }, { id: 'silver dagger', n: 1 }];
let opSeq = 0;

/** The simulator reads the walking copy when it is asked, as objects.lua variantSeedAnswer does. */
function answering(w: GroupWorld): void {
  w.peer.ws.on('message', () => {
    for (const e of w.peer.inbox.events.splice(0)) {
      if (e.name !== 'ContainerSeedAsk') continue;
      const v = e.value as Body;
      w.peer.sendEvent('ContainerOpen', { cellKey: v['cellKey'] as string, ref, vphase: v['vphase'] as string, gold: 100, contents: STOCK, restocking: ['pick_journeyman_01'] });
    }
  });
}
async function shelf(f: Friend): Promise<Record<string, number>> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { cellKey: CELL, ref, contents: [], gold: 0 });
  const st = (await f.c.waitEvent('ContainerState', undefined, 8000)).value as { items: { id: string; n: number }[] };
  return Object.fromEntries(st.items.map((i) => [i.id, i.n]));
}
async function op(f: Friend, what: 'take' | 'put', itemId: string, n: number): Promise<boolean> {
  const opId = ++opSeq;
  f.c.sendEvent('ContainerOpRequest', { cellKey: CELL, ref, opId, op: what, itemId, n });
  return ((await f.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId, 8000)).value as Body)['ok'] as boolean;
}

test('finding 1764: a trader who walks with a player has his restocking goods again a day later, once, and nothing else', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answering(w);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  assert.deepEqual(await shelf(a), { pick_journeyman_01: 2, 'silver dagger': 1 });
  a.c.sendEvent('PlayerInventory', { items: [{ id: 'torch', n: 1 }] });
  await settle(100);
  assert.equal(await op(a, 'take', 'pick_journeyman_01', 2), true);
  assert.equal(await op(a, 'take', 'silver dagger', 1), true);
  assert.equal(await op(a, 'put', 'torch', 1), true, 'what a player gives him is his');
  w.server.api.world.advanceTime(23);
  assert.deepEqual(await shelf(a), { torch: 1 }, 'not before the day is over');
  w.server.api.world.advanceTime(2);
  assert.deepEqual(await shelf(b), { torch: 1, pick_journeyman_01: 2 }, 'the friend on the same walk sees them first');
  assert.deepEqual(await shelf(a), { torch: 1, pick_journeyman_01: 2 }, 'once');
  w.server.api.world.advanceTime(25);
  assert.deepEqual(await shelf(a), { torch: 1, pick_journeyman_01: 2 }, 'a full shelf gets no more');
});

test('finding 1960: bought from a trader who walks with a player: his restocking goods stay, the one-off does not', async (t) => {
  const w = await groupWorld(t, { economy: { restockingStays: true } }, REFS);
  answering(w);
  const a = await w.join('Cirwen'), b = await w.join('Dondos');
  w.party(a, b);
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  await shelf(a);
  a.c.sendEvent('BarterDone', { cellKey: CELL, ref, got: [{ id: 'pick_journeyman_01', n: 2 }, { id: 'silver dagger', n: 1 }], gave: [], gold: -90 });
  assert.equal(await op(a, 'take', 'pick_journeyman_01', 2), true);
  assert.equal(await op(a, 'take', 'silver dagger', 1), true);
  assert.deepEqual(await shelf(b), { pick_journeyman_01: 2 });
  assert.equal(await op(b, 'take', 'pick_journeyman_01', 1), true, 'taken out of his pack, not bought');
  assert.deepEqual(await shelf(a), { pick_journeyman_01: 1 });
});
