// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 708: what a quest gave an NPC (finding 760: it lies under where the NPC stands) and the
// walk of that NPC with a player. Calvus Horatius is given his 250 gold and THEN told to follow, by one
// dialogue result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';
import { itemsOf } from '../src/phase/layers';

const X = 'c:50:1', NEXT = '0,1';
const REFS = { [CELL]: { 'c:50:0': { id: 'calvus horatius' } } };
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const order = (w: GroupWorld, f: Friend, cell = CELL) => w.server.world.onEscortOrder?.(f.me, CELL, cell, X);
const give = async (w: GroupWorld, f: Friend, cell = CELL, item = 'gold_001', count = 250): Promise<void> => {
  const had = itemsOf(own(w, f))?.[item] ?? 0;
  f.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: cell, kind: 'additem', args: { item, count }, script: '@dialogue:calvus horatius' });
  await until(() => (itemsOf(own(w, f))?.[item] ?? 0) === had + count, 'the gift is on record');
};
const cross = async (w: GroupWorld, from: string, to: string) => {
  w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch: w.epoch, ref: contentRef(50), vphase: live(w, from)[0]!.phase, toCellKey: to, x: 4096, y: 12000, z: 0, rotZ: 0 });
  await until(() => live(w, to).length > 0, `the NPC is in ${to}`);
};

test('finding 708: paid and then told to follow, he follows, and still has the money behind the next border', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  await give(w, a);
  assert.equal(order(w, a), 'forked', 'the order that comes with the gift');
  await settle(300);
  assert.deepEqual(itemsOf(own(w, a)), { gold_001: 250 });
  await w.walk(a, NEXT);
  await cross(w, CELL, NEXT);
  await settle(300);
  assert.equal(own(w, a)?.t, 'moved');
  assert.deepEqual(itemsOf(own(w, a)), { gold_001: 250 }, 'behind the border');
});

test('finding 708: what he was paid can be taken out of his pack once, whenever the pack was opened first', async (t) => {
  for (const first of ['paid', 'opened']) {
    const w = await groupWorld(t, {}, REFS);
    const a = await w.join('Avis');
    // The peer reads the copy: the gear its record gives it, and what the quest gave (variants.lua lays it on).
    w.peer.ws.on('message', () => {
      for (const e of w.peer.inbox.events.splice(0)) {
        if (e.name !== 'ContainerSeedAsk') continue;
        const v = e.value as Body, paid = itemsOf(own(w, a))?.['gold_001'];
        w.peer.sendEvent('ContainerOpen', { cellKey: v['cellKey'] as string, ref: contentRef(50), vphase: v['vphase'] as string, gold: 0,
          contents: [{ id: 'iron_cuirass', n: 1 }, ...(paid ? [{ id: 'Gold_001', n: paid }] : [])] });
      }
    });
    const share = async (): Promise<Record<string, number>> => {
      a.c.inbox.events.length = 0;
      a.c.sendEvent('ContainerOpen', { cellKey: CELL, ref: contentRef(50), contents: [], gold: 0 });
      const st = (await a.c.waitEvent('ContainerState', undefined, 8000)).value as { items: { id: string; n: number }[] };
      return Object.fromEntries(st.items.map((i) => [i.id.toLowerCase(), i.n]));
    };
    const take = async (opId: number): Promise<boolean> => {
      const id = Object.values(w.server.playerStore.getCached(a.charId)!.followerPacks![X]!.items).find((i) => i.id.toLowerCase() === 'gold_001')?.id ?? 'gold_001';
      a.c.sendEvent('ContainerOpRequest', { cellKey: CELL, ref: contentRef(50), opId, op: 'take', itemId: id, n: 250 });
      return ((await a.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId, 8000)).value as Body)['ok'] as boolean;
    };
    if (first === 'paid') await give(w, a);
    assert.equal(order(w, a), 'forked');
    await settle(300);
    if (first === 'opened') { assert.deepEqual(await share(), { iron_cuirass: 1 }); await give(w, a); }
    assert.deepEqual(await share(), { iron_cuirass: 1, gold_001: 250 }, first);
    assert.equal(itemsOf(own(w, a)), undefined, 'in the pack, not on the record beside it');
    assert.equal(await take(1), true);
    assert.equal(await take(2), false, 'once');
    assert.deepEqual(await share(), { iron_cuirass: 1 });
  }
});

test('finding 708: two strangers hire him: each walks with their own', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const f of [a, b]) { await give(w, f); assert.equal(order(w, f), 'forked', f.name); }
  assert.deepEqual(live(w, CELL).map((v) => v.follow).sort(), [a.id, b.id].sort());
});

test('finding 708: given something on the walk, the walk is taken up again after the server lost it', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  assert.equal(order(w, a), 'forked');
  await settle(300);
  await give(w, a);
  // The server started again: the walks are gone, the records are not.
  (w.server.escorts as unknown as { escorts: Map<string, unknown> }).escorts.clear();
  for (const v of live(w, CELL)) w.server.world.retireVariant(v.cellKey, v.refKey, v.phase, 'test');
  await until(() => live(w, CELL).some((v) => v.follow === a.id), 'he walks with them again', 25_000);
});

test('finding 708: a friend on the same walk gets no copy of what the other one gave, and can take the walk up', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  assert.equal(order(w, a), 'forked');
  await settle(300);
  await give(w, a);
  await w.walk(a, NEXT); await w.walk(b, NEXT);
  await cross(w, CELL, NEXT);
  await settle(300);
  assert.deepEqual([itemsOf(own(w, a)), itemsOf(own(w, b))], [{ gold_001: 250 }, undefined]);
  assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X), true, 'they wait here');
  await until(() => live(w, NEXT).length === 0, 'the walk is over');
  assert.equal(order(w, b, NEXT), 'forked', 'Brannoc walks him on');
  assert.deepEqual([itemsOf(own(w, a)), itemsOf(own(w, b))], [{ gold_001: 250 }, undefined]);
});
