// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 740): a hired companion who follows one character (a copy of the NPC, phase/escort.ts)
// carries that character's things: through doors, across a relog, and never into another player's copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:60:1', NEXT = '0,1';
const REFS = { [CELL]: { 'c:60:0': { id: 'hired sword' } } };
const GEAR = [{ id: 'iron_cuirass', n: 1 }, { id: 'steel longsword', n: 1 }];
type Item = { id: string; n: number };
const ref = contentRef(60);
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const copyOf = (w: GroupWorld, f: Friend, cell: string) => live(w, cell).find((v) => v.phase === w.server.world.avatarPhaseKey(f.me, cell));
const bag = (items: Item[] | undefined) => Object.fromEntries((items ?? []).map((i) => [i.id, i.n]));

const told: Body[] = []; // what the peer was told about packs
const epochs = new Map<string, number>();
/** The peer answers every ask with the gear the NPC's record gives it (its copies are made from it). */
function answerSeeds(w: GroupWorld): void {
  told.length = 0; epochs.clear(); epochs.set(CELL, w.epoch);
  w.peer.ws.on('message', () => {
    for (const e of w.peer.inbox.events.splice(0)) {
      const v = e.value as Body;
      if (e.name === 'ActorAuthorityGrant') epochs.set(v['cellKey'] as string, v['epoch'] as number);
      if (e.name === 'ContainerUpdate' || e.name === 'WorldCellState') told.push({ name: e.name, ...v });
      if (e.name !== 'ContainerSeedAsk') continue;
      const ask = v;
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
const cross = async (w: GroupWorld, f: Friend, from: string, to: string) => {
  const K = copyOf(w, f, from)!.phase;
  if (!epochs.has(from)) {
    w.peer.sendCellChange(from, 4096, 12288, 0);
    await until(() => epochs.has(from), `the peer holds ${from}`);
  }
  await w.walk(f, to);
  w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch: epochs.get(from)!, ref, vphase: K, toCellKey: to, x: 4096, y: 12000, z: 0, rotZ: 0 });
  await until(() => copyOf(w, f, to) !== undefined, `${f.name}'s companion in ${to}`);
};

test('finding 740: what a companion was given is still on them after the next door, and once only', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answerSeeds(w);
  const a = await w.join('Avis');
  holds(w, a, [{ id: 'potion_heal', n: 5 }]);
  await hire(w, a);
  assert.deepEqual(await share(a, CELL), bag(GEAR), 'as hired');
  assert.equal((await move(a, CELL, 'put', 'potion_heal', 5))['ok'], true);
  assert.equal((await move(a, CELL, 'take', 'iron_cuirass', 1))['ok'], true);
  const now = { 'steel longsword': 1, potion_heal: 5 };
  await cross(w, a, CELL, NEXT);
  assert.deepEqual(await share(a, NEXT), now, 'the same pack in the next cell: the potions are there and the cuirass is not there again');
  assert.equal((await move(a, NEXT, 'take', 'potion_heal', 2))['ok'], true);
  await cross(w, a, NEXT, CELL);
  assert.deepEqual(await share(a, CELL), { 'steel longsword': 1, potion_heal: 3 }, 'and back again');
});

test('finding 740: two players with their own copy of one companion in one room: each finds their own things', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answerSeeds(w);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  holds(w, a, [{ id: 'daedric katana', n: 1 }]);
  await hire(w, a);
  await share(a, CELL);
  assert.equal((await move(a, CELL, 'put', 'daedric katana', 1))['ok'], true);
  await hire(w, b);
  assert.equal(live(w, CELL).length, 2, 'a copy each');
  assert.deepEqual(await share(b, CELL), bag(GEAR), 'nothing of Avis\'s in Brannoc\'s companion');
  assert.equal((await move(b, CELL, 'take', 'daedric katana', 1))['ok'], false);
  assert.deepEqual(await share(a, CELL), { ...bag(GEAR), 'daedric katana': 1 });
  // And the NPC everyone else meets there is nobody's: it was given nothing.
  const c = await w.join('Cyra');
  assert.deepEqual(await share(c, CELL), bag(GEAR));
});

test('finding 740: the pack is there after a relog, and the body on the sim peer has the same things', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answerSeeds(w);
  const a = await w.join('Avis');
  holds(w, a, [{ id: 'daedric katana', n: 1 }]);
  await hire(w, a);
  await share(a, CELL);
  assert.equal((await move(a, CELL, 'put', 'daedric katana', 1))['ok'], true);
  await until(() => told.some((u) => u['name'] === 'ContainerUpdate'), 'the peer hears of it');
  const up = told.find((u) => u['name'] === 'ContainerUpdate')!;
  assert.equal(up['vphase'], copyOf(w, a, CELL)!.phase, 'about this copy, never about the NPC everybody meets');
  assert.deepEqual(up['delta'], { itemId: 'daedric katana', dn: 1 });
  await cross(w, a, CELL, NEXT);
  w.peer.sendEvent('ResyncRequest', { cellKey: NEXT });
  const row = () => told.filter((u) => u['name'] === 'WorldCellState' && u['cellKey'] === NEXT).flatMap((u) => (u['variants'] as { ref: string; pack?: Record<string, number> }[] | undefined) ?? []).find((r) => r.pack);
  await until(() => row() !== undefined, 'a peer that stands the copy up is told its pack');
  assert.deepEqual(row()!.pack, { ...bag(GEAR), 'daedric katana': 1 });
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'Avis is gone');
  await settle(2600);
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting('Avis');
  c.sendCellChange(NEXT, 4096, 12288, 0);
  const st = await c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === NEXT);
  a.c = c;
  const shown = (st.value as { containers: Record<string, { items: Item[] }> }).containers[X];
  assert.deepEqual(bag(shown?.items), { ...bag(GEAR), 'daedric katana': 1 }, 'on their screen at once');
  assert.deepEqual(await share(a, NEXT), { ...bag(GEAR), 'daedric katana': 1 }, 'and in the share');
});

test('finding 740: a friend on the same walk opens the same pack: nothing twice, nothing lost', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answerSeeds(w);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  holds(w, a, [{ id: 'potion_heal', n: 5 }]);
  await hire(w, a);
  await share(a, CELL);
  assert.equal((await move(a, CELL, 'put', 'potion_heal', 5))['ok'], true);
  assert.deepEqual(await share(b, CELL), { ...bag(GEAR), potion_heal: 5 });
  assert.equal((await move(b, CELL, 'take', 'potion_heal', 3))['ok'], true);
  const seen = await a.c.waitEvent('ContainerUpdate', (v) => ((v as Body)['delta'] as Body)['dn'] === -3, 6000);
  assert.ok(seen, 'Avis sees them go');
  assert.equal((await move(a, CELL, 'take', 'potion_heal', 3))['ok'], false, 'they are not there a second time');
  assert.deepEqual(await share(a, CELL), { ...bag(GEAR), potion_heal: 2 });
});

test('finding 740: told to wait and hired again, the companion still has what it was given; the pickings of the NPC at home are everybody\'s', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answerSeeds(w);
  const a = await w.join('Avis'), c = await w.join('Cyra');
  holds(w, a, [{ id: 'potion_heal', n: 5 }]);
  await hire(w, a);
  await share(a, CELL);
  await move(a, CELL, 'put', 'potion_heal', 5);
  await cross(w, a, CELL, NEXT);
  assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X, true), true);
  await settle(300);
  assert.deepEqual(await share(a, NEXT), { ...bag(GEAR), potion_heal: 5 }, 'waiting there');
  assert.deepEqual(await share(c, CELL), bag(GEAR), 'the NPC Cyra meets');
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, NEXT, X), 'forked', 'follow again');
  await settle(300);
  assert.deepEqual(await share(a, NEXT), { ...bag(GEAR), potion_heal: 5 });
});

for (const when of ['walking with its player', 'told to wait'] as const) {
  test(`finding 751: what a companion ${when} shot or drank is gone from the pack, for its player only`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    answerSeeds(w);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    for (const f of [a, b]) {
      holds(w, f, [{ id: 'iron arrow', n: 20 }, { id: 'potion_heal', n: 1 }]);
      await hire(w, f);
      await share(f, CELL);
      for (const [id, n] of [['iron arrow', 20], ['potion_heal', 1]] as const) assert.equal((await move(f, CELL, 'put', id, n))['ok'], true);
    }
    if (when === 'told to wait') {
      await cross(w, a, CELL, NEXT);
      assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X, true), true);
      w.peer.sendEvent('ResyncRequest', { cellKey: NEXT }); // the peer reads the cell again: the copy at rest stands up
      await until(() => copyOf(w, a, NEXT)?.kind === 'rest', 'it waits there');
    }
    const at = when === 'told to wait' ? NEXT : CELL;
    if (!epochs.has(at)) { w.peer.sendCellChange(at, 4096, 12288, 0); await until(() => epochs.has(at), `the peer holds ${at}`); }
    const vphase = copyOf(w, a, at)!.phase;
    const pack = (f: Friend) => bag(w.server.playerStore.getCached(f.charId)?.followerPacks?.[X]?.items as Item[]);
    a.c.inbox.events.length = 0; told.length = 0;
    // A player cannot say it for the peer.
    b.c.sendEvent('FollowerUsed', { cellKey: at, ref, vphase, used: { 'iron arrow': 20 } });
    w.peer.sendEvent('FollowerUsed', { cellKey: at, ref, vphase, used: { 'iron arrow': 6, potion_heal: 3, 'daedric katana': 1 } });
    await until(() => pack(a)['iron arrow'] === 14, 'six arrows fewer');
    assert.deepEqual(pack(a), { ...bag(GEAR), 'iron arrow': 14 }, 'and the potion is drunk; nothing it never had');
    assert.deepEqual(pack(b), { ...bag(GEAR), 'iron arrow': 20, potion_heal: 1 }, 'Brannoc\'s companion shot nothing');
    await settle(200);
    assert.deepEqual(eventsOf(a.c, 'ContainerUpdate').map((u) => u['delta']), [{ itemId: 'iron arrow', dn: -6 }, { itemId: 'potion_heal', dn: -1 }], 'an open share shows it');
    assert.deepEqual(told.filter((u) => u['name'] === 'ContainerUpdate' && (u['delta'] as { dn: number }).dn < 0).map((u) => u['delta']), [], 'the body on the peer has used them already: not taken off it again');
    assert.equal((await move(a, at, 'take', 'potion_heal', 1))['ok'], false, 'a drunk potion cannot be taken back');
  });
}
