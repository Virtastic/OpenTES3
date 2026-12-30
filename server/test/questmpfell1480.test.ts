// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1480: A FIGHT IN WHICH ONE ALREADY LIES DEAD COMES ALONG INTO THE LEADER'S WORLD (finding
// 682). He is alive there: the leader has their own, on the simulator too, to talk to and to fight; dead he is for who was there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldState } from '../src/core/worldstate';
import { DeathScenes } from '../src/core/deathscene';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const FIRST = 80, SECOND = 81, THIRD = 82;
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
const QUEST = 'mt_writ', RING = 'exquisite_ring_01';
/** The first one is a quest target: his own script writes the stage. The simulator says what lies on a body. */
async function start(t: test.TestContext): Promise<World> {
  const w = await questWorld(t, { [FIRST]: 'thug', [SECOND]: 'boss', [THIRD]: 'third' }, {
    storyKills: { thug: [{ quest: QUEST, index: 90, source: 'script:bill_mt_writ' } as { quest: string; index: number }] },
    tables: { 'client-local-refs.json': { [CELL]: { [`c:${FIRST}:0`]: 'bill_mt_writ' } } } });
  let read = 0;
  const timer = setInterval(() => {
    const asks = evs(w.peer, 'ContainerSeedAsk');
    for (const v of asks.slice(read)) w.peer.sendEvent('ContainerOpen', { ...v, contents: [{ id: RING, n: 1 }] } as never);
    read = asks.length;
  }, 30);
  t.after(() => clearInterval(timer));
  return w;
}
const doc = (w: World, p: Who) => w.server.playerStore.getCached(p.charId) as { journal?: Record<string, number>; kills?: Record<string, number>; deathScenes?: { ref: string; done?: true }[] };
const scene = (w: World, p: Who) => doc(w, p).deathScenes?.find((s) => s.ref === K(FIRST));
const awake = (w: World, ...who: Who[]): void => { for (const p of who) w.server.roster.get(p.id)!.lastActivityAt = Date.now(); };
/** What `p`'s screen shows of the first: 'lies', 'stands' or 'gone'. */
const shows = (p: Who, i = FIRST): string => {
  let on = true, dead = false;
  for (const e of p.c.inbox.events) {
    const v = e.value as Body;
    if (v['cellKey'] !== CELL) continue;
    if (e.name === 'WorldCellState' || e.name === 'CellSnapshotReplace') { on = !((v['disabled'] ?? []) as string[]).includes(K(i)); dead = ((v['deaths'] ?? []) as string[]).includes(K(i)); } else if ((v['ref'] as { __refnum?: { index: number } } | undefined)?.__refnum?.index !== i) continue;
    else if (e.name === 'ObjectEnabled') { on = v['enabled'] === true; if (on && v['revive'] === true) dead = false; } else if (e.name === 'ActorDeath') dead = true;
    else if (e.name === 'ActorRevive') dead = false;
  }
  return !on ? 'gone' : dead ? 'lies' : 'stands';
};
const part = async (w: World, p: Who): Promise<void> => { assert.equal(w.server.social.partyLeave(w.server.roster.get(p.id)!.accountKey), 'ok'); await settle(600); };
async function loot(p: Who): Promise<number> {
  const n = evs(p.c, 'ContainerState').length;
  p.c.sendEvent('ContainerOpen', { cellKey: CELL, ref: R(FIRST), contents: [] });
  await p.c.waitUntil(() => evs(p.c, 'ContainerState').length > n, `${p.name} opens the body`);
  return (evs(p.c, 'ContainerState').at(-1)!['items'] as { id: string; n: number }[]).filter((x) => x.id === RING).reduce((s, x) => s + x.n, 0);
}
const phase = (w: World, p: Who): string => w.server.world.avatarPhaseKey(w.server.roster.get(p.id)!, CELL) ?? 'base';
let deaths = 0;
async function kill(w: World, p: Who, i: number, recordId: string): Promise<void> {
  const at = { ref: R(i), cellKey: CELL, epoch: w.epoch, vphase: phase(w, p) };
  w.peer.sendEvent('ActorHitBy', { ...at, by: p.id });
  await settle(80);
  w.peer.sendEvent('ActorDeath', { ...at, deathNo: ++deaths, killedRecordId: recordId, killerPlayerId: p.id, hitters: [p.id] });
  await settle(600);
}
/** How many of him the simulator has for `p`: the shared one where their phase sees it, and copies. */
async function bodies(w: World, p: Who, i: number): Promise<number> {
  await w.reread();
  const s = w.peerState()!, k = phase(w, p), tags = (s['phaseRefs'] as Record<string, string[]> | undefined)?.[K(i)];
  return ((s['variants'] as Body[] | undefined) ?? []).filter((v) => v['ref'] === K(i) && v['phase'] === k).length + (!tags || tags.includes(k) ? 1 : 0);
}
/** Bo has killed the first of two. */
async function oneDown(w: World, bo: Who): Promise<void> {
  assert.equal(await w.blow(bo, FIRST), 'forked');
  assert.equal(await w.blow(bo, SECOND), 'forked');
  await kill(w, bo, FIRST, 'thug');
  assert.equal(w.fact(bo, SECOND)?.t, 'forked', 'the other still fights');
}

test('finding 1480: the leader keeps the one a friend has killed in the fight they bring along, and can fight him', async (t) => {
  const w = await start(t);
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  await oneDown(w, bo);
  await w.party(ada, bo);
  await settle(600);
  assert.equal(await bodies(w, ada, FIRST), 1, 'hers is there');
  assert.equal(await bodies(w, ada, SECOND), 1, 'and the one Bo still fights');
  assert.equal(w.fact(bo, FIRST)?.t, 'dead', 'it stays Bo\'s kill');
  assert.equal(await w.blow(ada, FIRST), 'forked');
  await settle(200);
  assert.equal(await bodies(w, ada, FIRST), 1, 'she strikes somebody who is there');
  await kill(w, ada, FIRST, 'thug');
  await kill(w, bo, SECOND, 'boss');
  assert.deepEqual([ada, bo].map((p) => [w.fact(p, FIRST)?.t, w.fact(p, SECOND)?.t]), [['dead', 'dead'], ['dead', 'dead']], 'the fight is over, for both');
});

test('finding 1480: the friend leaves again: he is dead for them alone, and the leader still has hers', async (t) => {
  const w = await start(t);
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  await oneDown(w, bo);
  await w.party(ada, bo);
  await kill(w, bo, SECOND, 'boss');
  assert.equal(w.server.social.partyLeave(w.server.roster.get(bo.id)!.accountKey), 'ok');
  await settle(600);
  assert.equal(w.fact(ada, FIRST), undefined);
  assert.equal(await bodies(w, ada, FIRST), 1);
  assert.equal(w.fact(bo, FIRST)?.t, 'dead');
  assert.equal(await bodies(w, bo, FIRST), 0);
});

test('finding 1480: the leader has a fight of her own, and the two become one: she keeps him as well', async (t) => {
  const w = await start(t);
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  await oneDown(w, bo);
  assert.equal(await w.blow(ada, THIRD), 'forked');
  await w.party(ada, bo);
  await settle(2500);
  assert.deepEqual([await bodies(w, ada, FIRST), await bodies(w, ada, SECOND), await bodies(w, ada, THIRD)], [1, 1, 1]);
  assert.equal(w.fact(ada, FIRST), undefined);
  assert.equal(w.fact(bo, FIRST)?.t, 'dead');
});

test('finding 1480: the kill, its stage and the body stay the friend\'s, also after they leave the party and log in again', async (t) => {
  const w = await start(t);
  const ada = await w.join('Ada');
  let bo = await w.join('Bo');
  bo.c.sendEvent('JournalEntry', { questId: QUEST, index: 10 });
  ada.c.sendEvent('JournalEntry', { questId: QUEST, index: 10 });
  await oneDown(w, bo);
  assert.equal(shows(bo), 'lies');
  await w.party(ada, bo);
  await settle(600);
  assert.deepEqual([shows(ada), shows(bo)], ['stands', 'stands'], 'in her world he lives');
  bo.c.sendEvent('JournalEntry', { questId: QUEST, index: 90 }); // his script had read the death
  await settle(300);
  assert.equal(doc(w, bo).journal?.[QUEST], 90);
  await part(w, bo);
  assert.deepEqual([shows(ada), shows(bo)], ['stands', 'lies'], 'in their own he lies where he fell');
  assert.deepEqual([doc(w, ada).kills?.['thug'], doc(w, bo).kills?.['thug']], [undefined, 1]);
  bo.c.close();
  await settle(400);
  bo = await w.join('Bo', true);
  await settle(600);
  assert.equal(shows(bo), 'lies');
  assert.equal(await loot(bo), 1, 'with what was on him');
  assert.equal(w.fact(bo, FIRST)?.t, 'dead');
});

test('finding 1480: a death the leader has a part in waits for the end of the fight, whoever joins', async (t) => {
  const w = await start(t);
  const ada = await w.join('Ada'), bo = await w.join('Bo'), cy = await w.join('Cy');
  await w.party(ada, bo);
  awake(w, ada, bo);
  await oneDown(w, bo);
  await w.party(ada, cy);
  await settle(2500);
  for (const p of [ada, bo]) assert.deepEqual([w.fact(p, FIRST)?.t, shows(p)], ['forked', 'lies'], p.name);
  assert.deepEqual([w.fact(cy, FIRST), shows(cy)], [undefined, 'gone'], 'who came later has no part in it, and sees no body');
  await kill(w, bo, SECOND, 'boss');
  assert.deepEqual([ada, bo, cy].map((p) => w.fact(p, FIRST)?.t), ['dead', 'dead', undefined]);
});

for (const along of [false, true]) test(`finding 1480: a third one was in that fight, and ${along ? 'comes along' : 'stays behind'}`, async (t) => {
  const w = await start(t);
  const ada = await w.join('Ada'), bo = await w.join('Bo'), cy = await w.join('Cy');
  await w.party(bo, cy);
  awake(w, bo, cy);
  await oneDown(w, bo);
  assert.equal(w.fact(cy, SECOND)?.t, 'forked');
  await part(w, bo);
  await w.party(ada, bo);
  if (along) await w.party(ada, cy);
  await settle(2500);
  assert.equal(await bodies(w, ada, FIRST), 1, 'hers is there');
  assert.equal(await w.blow(ada, FIRST), 'forked');
  await settle(200);
  assert.equal(await bodies(w, ada, FIRST), 1);
  assert.deepEqual([bo, cy].map((p) => w.fact(p, FIRST)?.t), ['dead', 'dead'], 'it was the kill of both');
  assert.equal(shows(cy), along ? 'stands' : 'lies');
  assert.equal(doc(w, cy).kills?.['thug'], 1);
});

test('finding 1481: the script had not read the death yet: it is played for them once they are out of the leader\'s world', async (t) => {
  const was = [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS] as const;
  [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS] = [1500, 200, 200, 100];
  t.after(() => { [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS] = was; });
  const w = await start(t);
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  bo.c.sendEvent('JournalEntry', { questId: QUEST, index: 10 });
  await oneDown(w, bo);
  await w.party(ada, bo); // within the time the death takes: he stands up on Bo's screen
  await settle(2500);
  assert.notEqual(scene(w, bo)?.done, true, 'nobody has read it');
  const n = evs(bo.c, 'ActorDeath').length;
  await settle(800);
  assert.equal(evs(bo.c, 'ActorDeath').length, n, 'not in her world, where he lives');
  await part(w, bo);
  await bo.c.waitUntil(() => evs(bo.c, 'ActorDeath').length > n, 'he dies for Bo once more', 6000);
  assert.equal(evs(bo.c, 'ActorDeath').at(-1)!['mute'], undefined);
  assert.equal(scene(w, ada), undefined);
});

test('finding 1481: the same with one opponent alone', async (t) => {
  const was = [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS] as const;
  [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS] = [2500, 200, 200, 100];
  t.after(() => { [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS] = was; });
  const w = await start(t);
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  assert.equal(await w.blow(bo, FIRST), 'forked');
  await kill(w, bo, FIRST, 'thug');
  await w.party(ada, bo);
  await settle(3000);
  assert.notEqual(scene(w, bo)?.done, true, 'nobody has read it');
  const n = evs(bo.c, 'ActorDeath').length;
  await part(w, bo);
  await bo.c.waitUntil(() => evs(bo.c, 'ActorDeath').length > n, 'he dies for Bo once more', 6000);
  await bo.c.waitUntil(() => scene(w, bo)?.done === true, 'and that one is seen to its end', 6000);
});
