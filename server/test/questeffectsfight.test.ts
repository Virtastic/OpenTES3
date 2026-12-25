// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (after findings 686, 760 and 763; OT3-2137): AN NPC A QUEST TOUCHED IS STILL AN NPC. The retail quests give
// an NPC something (220 of them), take something (97), set it down elsewhere (113), hide it (619) and bring it in (442),
// often two or three of these. After each: can its player pick its pocket, fight it with a friend, kill it and
// search the body, and does a stranger still have the one of the world?
import test from 'node:test';
import assert from 'node:assert/strict';
import type { JsLike } from '../src/proto/lser';
import { CELL, R, evs, questWorld, settle, type Body } from './questmpworld';

const NPC = 70, NAME = 'calvus horatius';
const HOMES = { 'actor-homes.json': { [CELL]: { [`c:${NPC}:0`]: 1 } } };
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
type Items = { id: string; n: number }[];
type Do = (p: Who) => void;
const eff = (kind: string, args: Record<string, JsLike>): Do => (p) => p.c.sendEvent('ScriptEffect', { ref: R(NPC), cellKey: CELL, kind, args, script: 'queststage' });
const on = (enabled: boolean): Do => (p) => p.c.sendEvent('ObjectEnabled', { ref: R(NPC), cellKey: CELL, enabled, script: 'queststage' });
const gift = eff('additem', { item: 'gold_001', count: 250 }), taken = eff('removeitem', { item: 'iron dagger', count: 1 });
const here = eff('move', { x: 700, y: 640, z: 90, rotZ: 1 }), there = eff('move', { x: 100, y: 140, z: 90, rotZ: 1 });
const shown = on(true), hidden = on(false);
/** `pack`: what a pickpocket finds on it, of a dagger and 5 gold. */
const ROWS: { name: string; does: Do[]; pack: Items; broughtIn?: true }[] = [
  { name: 'given gold', does: [gift], pack: [{ id: 'gold_001', n: 255 }, { id: 'iron dagger', n: 1 }] },
  { name: 'a thing taken', does: [taken], pack: [{ id: 'gold_001', n: 5 }] },
  { name: 'set down here', does: [here], pack: [{ id: 'gold_001', n: 5 }, { id: 'iron dagger', n: 1 }] },
  { name: 'set down, given gold', does: [here, gift], pack: [{ id: 'gold_001', n: 255 }, { id: 'iron dagger', n: 1 }] },
  { name: 'given gold, hidden, shown again', does: [gift, hidden, shown], pack: [{ id: 'gold_001', n: 255 }, { id: 'iron dagger', n: 1 }] },
  { name: 'set down, hidden, shown again', does: [here, hidden, shown], pack: [{ id: 'gold_001', n: 5 }, { id: 'iron dagger', n: 1 }] },
  { name: 'brought in', does: [shown], pack: [{ id: 'gold_001', n: 5 }, { id: 'iron dagger', n: 1 }], broughtIn: true },
  { name: 'brought in, given gold', does: [shown, gift], pack: [{ id: 'gold_001', n: 255 }, { id: 'iron dagger', n: 1 }], broughtIn: true },
  { name: 'brought in, set down', does: [shown, here], pack: [{ id: 'gold_001', n: 5 }, { id: 'iron dagger', n: 1 }], broughtIn: true },
  { name: 'brought in, set down twice, given gold, a thing taken', does: [shown, here, gift, there, taken], pack: [{ id: 'gold_001', n: 255 }], broughtIn: true },
];
const sorted = (i: Items | undefined): Items | undefined => i?.map((x) => ({ id: x.id, n: x.n })).sort((x, y) => (x.id < y.id ? -1 : 1));

/** Opens the NPC (alive: a pickpocket; dead: the body). The simulator is asked what is on it when nobody looked before. */
async function look(w: World, p: Who, onIt: Items): Promise<Items | undefined> {
  p.c.inbox.events.length = 0;
  w.peer.inbox.events.length = 0;
  p.c.sendEvent('ContainerOpen', { ref: R(NPC), cellKey: CELL, contents: [] });
  await settle(250);
  const ask = evs(w.peer, 'ContainerSeedAsk').pop();
  if (ask) w.peer.sendEvent('ContainerOpen', { ref: R(NPC), cellKey: CELL, contents: onIt, ...(ask['vphase'] ? { vphase: ask['vphase'] as string } : {}) });
  await settle(250);
  return sorted(evs(p.c, 'ContainerState').pop()?.['items'] as Items | undefined);
}
let op = 0;
async function steal(p: Who, itemId: string, n: number): Promise<boolean> {
  const opId = ++op;
  p.c.sendEvent('ContainerOpRequest', { ref: R(NPC), cellKey: CELL, opId, op: 'take', itemId, n, pick: true });
  return ((await p.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId, 6000)).value as Body)['ok'] === true;
}

for (const { name, does, pack, broughtIn } of ROWS) {
  test(`${name}: a theft, a fight beside a friend, the kill, the body`, async (t) => {
    const w = await questWorld(t, { [NPC]: NAME }, { tables: HOMES });
    const a = await w.join('Ada'), b = await w.join('Bo'), s = await w.join('Stranger');
    // An NPC a quest brought in is in the worlds of those at that stage: both friends are (finding 066 for one who is not).
    for (const p of broughtIn ? [a, b] : [a]) for (const does1 of does) { does1(p); await settle(120); }
    await w.party(a, b);
    for (const p of [a, b]) { const me = w.server.roster.get(p.id)!; me.lastInputAt = me.lastActivityAt = Date.now(); }
    await settle(300);

    assert.deepEqual(await look(w, a, [{ id: 'iron dagger', n: 1 }, { id: 'gold_001', n: 5 }]), pack, 'what is in its pockets');
    assert.equal(await steal(a, 'gold_001', 5), true, 'a theft');

    const got = await w.blow(a, NPC);
    await settle(300);
    const f = w.server.forks.all()[0];
    assert.equal(got, broughtIn ? 'not_forkable' : 'forked'); // brought in: only their worlds hold it, the blow lands (finding 780)
    if (!broughtIn) assert.equal(f?.members.length, 2, 'both friends fight');
    const vphase = f?.phase ?? ((await w.reread())?.['variants'] as Body[] | undefined)?.[0]?.['phase'] as string | undefined;
    w.peer.inbox.events.length = 0;
    w.peer.sendEvent('ActorDeath', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, ...(vphase ? { vphase } : {}), deathNo: 1, killedRecordId: NAME,
      killerPlayerId: a.id, hitters: [a.id, b.id] });
    const ask = (await w.peer.waitEvent('ContainerSeedAsk', undefined, 4000)).value as Body;
    w.peer.sendEvent('ContainerOpen', { ref: R(NPC), cellKey: CELL, contents: [{ id: 'gold_001', n: 7 }],
      ...(ask['vphase'] ? { vphase: ask['vphase'] as string } : { corpse: ask['corpse'] as number }) });
    await settle(400);
    for (const p of [a, b]) {
      assert.equal(w.fact(p, NPC)?.t, 'dead', `${p.name}: it is dead`);
      assert.deepEqual(await look(w, p, []), [{ id: 'gold_001', n: 7 }], `${p.name}'s body`);
    }
    assert.equal(w.fact(s, NPC), undefined);
    assert.equal(w.server.world.playerPhaseKey?.(s.charId, CELL), undefined, 'the stranger still has the one of the world');
  });
}
