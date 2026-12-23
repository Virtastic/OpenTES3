// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1955: THE LEADER KILLS SOMEBODY A QUEST HAS BROUGHT IN (Hroldar before the gate of Fort Frostmoth, CO_9a), beside a
// friend some steps behind who still needs him and strikes no blow (findings 1180, 1273). The friend sees him fall and lie there with
// the leader, and has him alive again in their own story. Seen in s2123 on 60271e3a: he went on standing on the friend's screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldState } from '../src/core/worldstate';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const N = 82, WHO = 'hroldar the strange_b';
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
const told = (p: Who, name: string): Body[] => evs(p.c, name).filter((v) => (v['ref'] as { __refnum?: { index: number } } | undefined)?.__refnum?.index === N);
const step = async (p: Who, index: number): Promise<void> => { p.c.sendEvent('JournalEntry', { questId: 'co_9a', index }); await settle(200); };

async function start(t: test.TestContext): Promise<World> {
  const was = WorldState.DEATH_SHOW_MS;
  WorldState.DEATH_SHOW_MS = 1200;
  t.after(() => { WorldState.DEATH_SHOW_MS = was; });
  const w = await questWorld(t, {}, { storyKills: { [WHO]: [{ quest: 'co_9a', index: 80, asks: 50, source: 'script:colonyhroldar_b' } as never] }, tables: {
    'story-talk.json': { [WHO]: [['co_9a', 10, 19]] },
    'phase-quests.json': { co_9a: { name: 'The Patent', kind: 'faction', stages: [10, 20, 30, 40, 50, 60, 70, 80, 90], branches: [90] } },
    'phase-refs.json': { [CELL]: { [`c:${N}:0`]: { id: WHO, ops: ['disable', 'enable'], stages: ['co_9a:10'] } } } } });
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
  (doc.enabled ??= {})[K(N)] = false;
  let asked = 0, up = 0;
  const timer = setInterval(() => {
    const a = evs(w.peer, 'ContainerSeedAsk'), r = evs(w.peer, 'ActorRevive');
    for (const v of a.slice(asked)) w.peer.sendEvent('ContainerOpen', { ...v, contents: [] } as never);
    if (r.length > up) setTimeout(() => w.peer.sendEvent('ActorRevive', { ...r.at(-1)!, epoch: w.epoch } as never), 30);
    asked = a.length; up = r.length;
  }, 60);
  t.after(() => clearInterval(timer));
  return w;
}
async function two(t: test.TestContext, behind: number) {
  const w = await start(t), ada = await w.join('Ada'), bo = await w.join('Bo');
  await step(ada, 70); await step(bo, behind);
  for (const p of [ada, bo]) p.c.sendEvent('ObjectEnabled', { ref: R(N), cellKey: CELL, enabled: true, script: 'colonyhroldar_b' });
  await settle(400);
  await w.party(ada, bo);
  for (const p of [ada, bo]) w.server.roster.get(p.id)!.lastInputAt = Date.now();
  const kill = async (p: Who) => {
    w.peer.sendEvent('ActorHitBy', { ref: R(N), cellKey: CELL, epoch: w.epoch, by: p.id });
    w.peer.sendEvent('ActorDeath', { ref: R(N), cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: WHO, killerPlayerId: p.id, hitters: [p.id] });
    await settle(600);
  };
  /** What the last word about him leaves on this screen. */
  const lies = (p: Who): boolean => {
    let down = false;
    for (const e of p.c.inbox.events) {
      const v = e.value as Body;
      if ((v['ref'] as { __refnum?: { index: number } } | undefined)?.__refnum?.index !== N) continue;
      if (e.name === 'ActorDeath') down = true; else if (e.name === 'ActorRevive') down = false; else if (e.name === 'ObjectEnabled') down = v['enabled'] === false || down;
    }
    return down;
  };
  return { w, ada, bo, kill, lies };
}

test('finding 1955: he falls on the friend\'s screen too, and is alive in the friend\'s own story', async (t) => {
  const { w, ada, bo, kill, lies } = await two(t, 10);
  await kill(ada);
  await settle(2_500);
  assert.equal(told(ada, 'ActorDeath').length, 1);
  assert.equal(lies(bo), true, `Bo's screen: ${JSON.stringify(bo.c.inbox.events.filter((e) => /^Actor|^Object/.test(e.name)).map((e) => e.name))}`);
  assert.equal(told(bo, 'ActorDeath').length, 1, 'he fell, and was not only gone');
  const doc = () => w.server.playerStore.getCached(bo.charId)!;
  assert.deepEqual([doc().kills?.[WHO] ?? 0, doc().journal?.['co_9a'], w.fact(bo, N)?.t], [0, 10, 'enabled']);
  w.server.social.partyLeave(w.server.roster.get(bo.id)!.accountKey);
  await settle(300);
  bo.c.sendCellChange('40,40', 4096, 4096, 0);
  await settle(300);
  bo.c.sendCellChange(CELL, 4096, 4096, 0);
  await settle(600);
  const s = evs(bo.c, 'WorldCellState').filter((b) => b['cellKey'] === CELL).at(-1)!;
  assert.equal(((s['deaths'] ?? []) as string[]).includes(K(N)) || ((s['disabled'] ?? []) as string[]).includes(K(N)), false, 'he stands there for Bo');
  assert.equal(w.fact(ada, N)?.t, 'dead');
});

test('finding 1955: a friend on the same step has the kill as well, and a stranger who still needs him keeps him standing', async (t) => {
  const { w, ada, bo, kill, lies } = await two(t, 70);
  const cy = await w.join('Cy');
  await step(cy, 10);
  cy.c.sendEvent('ObjectEnabled', { ref: R(N), cellKey: CELL, enabled: true, script: 'colonyhroldar_b' });
  await settle(400);
  for (const p of [ada, bo]) w.server.roster.get(p.id)!.lastInputAt = Date.now();
  await kill(ada);
  await settle(2_500);
  assert.deepEqual([w.fact(ada, N)?.t, w.fact(bo, N)?.t, w.fact(cy, N)?.t], ['dead', 'dead', 'enabled']);
  assert.deepEqual([ada, bo, cy].map((p) => told(p, 'ActorDeath').length), [1, 1, 0]);
  assert.deepEqual([lies(ada), lies(bo), lies(cy)], [true, true, false]);
});
