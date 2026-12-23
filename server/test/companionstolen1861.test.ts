// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1861: a stolen thing handed on through a shared companion's pack keeps its mark, as one that
// is dropped (finding 195) or traded does. The helpers are companionpack740.test.ts's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:60:1';
const REFS = { [CELL]: { 'c:60:0': { id: 'hired sword' } } };
const GEAR = [{ id: 'iron_cuirass', n: 1 }, { id: 'steel longsword', n: 1 }];
type Item = { id: string; n: number };
const ref = contentRef(60);
const bag = (items: Item[] | undefined) => Object.fromEntries((items ?? []).map((i) => [i.id, i.n]));

/** The peer answers every ask with the gear the NPC's record gives it. */
function answerSeeds(w: GroupWorld): void {
  w.peer.ws.on('message', () => {
    for (const e of w.peer.inbox.events.splice(0)) {
      if (e.name !== 'ContainerSeedAsk') continue;
      const ask = e.value as Body;
      w.peer.sendEvent('ContainerOpen', { cellKey: ask['cellKey'] as string, ref, ...(ask['vphase'] !== undefined ? { vphase: ask['vphase'] as string } : {}), contents: GEAR, gold: 0 });
    }
  });
}
/** Opens the companion share (a live actor's open: the client names the purse too) and reads the answer. */
async function share(f: Friend, cell: string): Promise<Record<string, number>> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { cellKey: cell, ref, contents: GEAR, gold: 0 });
  const st = await f.c.waitEvent('ContainerState', undefined, 6000);
  return bag((st.value as { items: Item[] }).items);
}
let op = 0;
async function move(f: Friend, cell: string, kind: 'put' | 'take', itemId: string, n: number): Promise<Body> {
  const opId = ++op;
  f.c.sendEvent('ContainerOpRequest', { cellKey: cell, ref, opId, op: kind, itemId, n });
  return (await f.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId, 6000)).value as Body;
}
const holds = (w: GroupWorld, f: Friend, items: Item[]) => w.server.playerStore.update(f.charId, (d) => { d.inventory = items; });
const hire = async (w: GroupWorld, f: Friend) => {
  assert.equal(w.server.world.onEscortOrder?.(f.me, CELL, CELL, X), 'forked');
  await settle(300);
};

type Mark = { item: string; owner: string; count: number };
const LIMEWARE = 'misc_lw_bowl';
const marks = (w: GroupWorld, f: Friend) => (w.server.playerStore.getCached(f.charId)?.stolen ?? []).filter((e) => e.item === LIMEWARE).reduce((n, e) => n + e.count, 0);

test('finding 1861: loot handed over in a companion\'s pack takes its stolen mark along', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answerSeeds(w);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  holds(w, a, [{ id: LIMEWARE, n: 3 }]);
  a.c.sendEvent('PlayerStolen', { list: [{ item: LIMEWARE, owner: 'ra\'virr', count: 2 }] });
  await until(() => marks(w, a) === 2, 'two of the three are stolen');
  await hire(w, a);
  await share(a, CELL);
  assert.equal((await move(a, CELL, 'put', LIMEWARE, 3))['ok'], true);
  assert.equal(marks(w, a), 2, 'in the companion they are still the thief\'s');
  await share(b, CELL);
  b.c.inbox.events.length = 0;
  assert.equal((await move(b, CELL, 'take', LIMEWARE, 1))['ok'], true);
  assert.deepEqual([marks(w, a), marks(w, b)], [1, 1], 'the friend holds the stolen one, the thief one mark less');
  const told = (await b.c.waitEvent('TradeApply', undefined, 3000)).value as { stolen: Mark[] };
  assert.equal(told.stolen[0]?.owner, 'ra\'virr', 'and the friend\'s game knows whose it is');
  assert.equal((await move(a, CELL, 'take', LIMEWARE, 1))['ok'], true);
  assert.equal(marks(w, a), 1, 'taken back by the thief: nothing moves');
  assert.equal((await move(b, CELL, 'take', LIMEWARE, 1))['ok'], true);
  assert.deepEqual([marks(w, a), marks(w, b)], [1, 1], 'the last one was honest');
  assert.equal(w.server.playerStore.getCached(a.charId)?.followerPacks?.[X]?.stolen, undefined, 'nothing is kept once they are gone');
});
