// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1482: YOU KILL SOMEBODY ONLY YOUR QUEST BROUGHT IN (Feruren Oran, the first writ; Almalexia). The
// simulator stands its one copy up again for the next character. That is not said to whoever killed it, also when nobody else is
// there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldState } from '../src/core/worldstate';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const N = 82;
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;

/** The simulator as the live one: sent the cell again after a change, says what is on a body, stands its copy up 200 ms later. */
async function start(t: test.TestContext, answers = true): Promise<World> {
  const was = WorldState.DEATH_SHOW_MS;
  WorldState.DEATH_SHOW_MS = 1200;
  t.after(() => { WorldState.DEATH_SHOW_MS = was; });
  const w = await questWorld(t, {}, { tables: { 'phase-refs.json': { [CELL]: { [`c:${N}:0`]: { id: 'almalexia_warrior', ops: ['disable', 'enable'] } } } } });
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
  (doc.enabled ??= {})[K(N)] = false;
  let asked = 0, up = 0;
  const timer = setInterval(() => {
    w.peer.sendEvent('ResyncRequest', { cellKey: CELL });
    const a = evs(w.peer, 'ContainerSeedAsk'), r = evs(w.peer, 'ActorRevive');
    if (answers) for (const v of a.slice(asked)) w.peer.sendEvent('ContainerOpen', { ...v, contents: [{ id: 'mazed_band_end', n: 1 }] } as never);
    if (r.length > up) setTimeout(() => w.peer.sendEvent('ActorRevive', { ...r.at(-1)!, epoch: w.epoch } as never), 200);
    asked = a.length; up = r.length;
  }, 60);
  t.after(() => clearInterval(timer));
  return w;
}
const bring = async (...who: Who[]): Promise<void> => {
  for (const p of who) p.c.sendEvent('ObjectEnabled', { ref: R(N), cellKey: CELL, enabled: true, script: '@dialogue:almalexia_warrior' });
  await settle(400);
};
async function kill(w: World, p: Who): Promise<void> {
  w.peer.sendEvent('ActorHitBy', { ref: R(N), cellKey: CELL, epoch: w.epoch, by: p.id });
  w.peer.sendEvent('ActorDeath', { ref: R(N), cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: 'almalexia_warrior', killerPlayerId: p.id, hitters: [p.id] });
  await p.c.waitUntil(() => evs(p.c, 'ActorDeath').length > 0, 'they see it die');
}
const told = (p: Who, name: string): Body[] => evs(p.c, name).filter((v) => (v['ref'] as { __refnum?: { index: number } } | undefined)?.__refnum?.index === N);

for (const crowd of [false, true]) test(`finding 1482: ${crowd ? 'a stranger at the same step is there: for the stranger alone it stands up' : 'nobody else is there: it does not stand up again for whoever killed it'}`, async (t) => {
  const w = await start(t);
  const bo = await w.join('Bo'), cy = crowd ? await w.join('Cy') : undefined;
  await bring(...(cy ? [bo, cy] : [bo]));
  await kill(w, bo);
  await settle(1000);
  assert.ok(evs(w.peer, 'ActorRevive').length > 0, 'the simulator was asked to stand its copy up');
  assert.equal(told(bo, 'ActorRevive').length, 0);
  if (cy) assert.ok(told(cy, 'ActorRevive').length > 0);
});
