// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 765: AN NPC A QUEST PUT SOMEWHERE (Bolvyn Venim in the Arena Pit, Brallion in Fara's)
// is one copy on the sim peer for everybody at that stage. Whoever killed it, it was dead for every one
// of them, with the kill on their count, the quest's things in their pack and nobody left to fight; and
// any other quest effect in the cell stood it up new, whole and calm, in the middle of the fight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const NPC = 70, OTHER = 71, NAME = 'bolvyn venim';
const HOMES = { 'actor-homes.json': { [CELL]: { [`c:${NPC}:0`]: 1, [`c:${OTHER}:0`]: 1 } } };
const SPOT = { x: 1, y: 1, z: -325 };
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;

const arena = (t: test.TestContext) => questWorld(t, { [NPC]: NAME, [OTHER]: 'clerk' }, { tables: HOMES });
const place = async (w: World, p: Who): Promise<void> => {
  p.c.sendEvent('ScriptEffect', { ref: R(NPC), cellKey: CELL, kind: 'move', args: { ...SPOT, rotZ: 0 }, script: 'vivecarenascript' });
  await settle(300);
  await w.reread();
};
const phaseOf = (w: World, p: Who): string | undefined => w.server.world.playerPhaseKey?.(p.charId, CELL);
const row = (w: World, p: Who): Body | undefined => ((w.peerState()?.['variants'] as Body[] | undefined) ?? [])
  .find((v) => v['ref'] === K(NPC) && v['phase'] === phaseOf(w, p));
/** The peer: this player's blow lands on the copy of their phase. */
const hit = async (w: World, p: Who): Promise<void> => {
  w.peer.sendEvent('ActorHitBy', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: phaseOf(w, p), by: p.id });
  await settle(100);
};
const falls = async (w: World, phase: string | undefined, deathNo = 1): Promise<void> => {
  w.peer.sendEvent('ActorDeath', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: phase, deathNo, killedRecordId: NAME });
  await settle(500);
};
const kills = (p: Who): number => Number(evs(p.c, 'WorldKillCount').filter((b) => b['refId'] === NAME).at(-1)?.['count'] ?? 0);

test('two strangers at one stage: the death is the fighter\'s, the other one\'s stands up again and is theirs to fight', async (t) => {
  const w = await arena(t);
  const a = await w.join('Ada'), b = await w.join('Bo');
  await place(w, a); await place(w, b);
  const phase = phaseOf(w, a);
  assert.ok(phase && phase === phaseOf(w, b), 'one copy for the two of them');
  await hit(w, a);
  await falls(w, phase);
  assert.equal(w.fact(a, NPC)?.t, 'dead');
  assert.equal(kills(a), 1);
  assert.equal(w.fact(b, NPC)?.t, 'moved', 'Bo has not fought him');
  assert.equal(kills(b), 0, 'and has not killed him');
  await settle(2400);
  assert.equal(evs(b.c, 'ActorRevive').length, 1, 'he stands up on Bo\'s screen');
  assert.equal(evs(a.c, 'ActorRevive').length, 0, 'and not on Ada\'s');
  await w.reread();
  assert.ok(row(w, b), 'the simulator has a new one for Bo');
  assert.equal(row(w, b)?.['seed'], undefined, 'a whole one');
  await hit(w, b);
  await falls(w, phase);
  assert.equal(w.fact(b, NPC)?.t, 'dead', 'now it is Bo\'s kill');
  assert.equal(kills(b), 1);
  assert.equal(kills(a), 1);
});

test('two friends in a party share the kill; a death nobody fought is everybody\'s', async (t) => {
  const w = await arena(t);
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  w.server.roster.get(b.id)!.lastInputAt = Date.now(); // at the keyboard: who walked away shares no kill (quests.ts creditEligible)
  await place(w, a); await place(w, b);
  await hit(w, a);
  await falls(w, phaseOf(w, a));
  assert.deepEqual([w.fact(a, NPC)?.t, w.fact(b, NPC)?.t], ['dead', 'dead']);
  const w2 = await arena(t);
  const c = await w2.join('Cy'), d = await w2.join('Dee');
  await place(w2, c); await place(w2, d);
  await falls(w2, phaseOf(w2, c));
  assert.deepEqual([w2.fact(c, NPC)?.t, w2.fact(d, NPC)?.t], ['dead', 'dead']);
});

test('another quest effect in the middle of the fight: the same opponent, with its wounds', async (t) => {
  const w = await arena(t);
  const a = await w.join('Ada');
  await place(w, a);
  const before = phaseOf(w, a);
  w.peer.sendEvent('ActorAI', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: before, combat: a.id });
  w.peer.sendEvent('ActorStatsDynamic', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: before, hp: { c: 31, b: 100 } });
  await settle(200);
  a.c.sendEvent('ObjectEnabled', { ref: R(OTHER), cellKey: CELL, enabled: false, script: 'somequest' });
  await settle(400);
  const after = phaseOf(w, a);
  assert.notEqual(after, before, 'the effect moved the key');
  assert.deepEqual(evs(w.peer, 'VariantRehome').map((b) => [b['ref'], b['phase'], b['toPhase']]), [[K(NPC), before, after]], 'the body stays, under its new name');
  await w.reread();
  assert.deepEqual((row(w, a)?.['seed'] as Body | undefined)?.['hp'], { c: 31, b: 100 });
  assert.equal(evs(a.c, 'ActorAI').filter((b) => b['combat'] === false).length, 0, 'and it goes on fighting');
});

test('two at one stage, one of them goes on: each has a copy, and the fight stays with the fighter', async (t) => {
  const w = await arena(t);
  const a = await w.join('Ada'), b = await w.join('Bo');
  await place(w, a); await place(w, b);
  const both = phaseOf(w, a);
  w.peer.sendEvent('ActorAI', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: both, combat: a.id });
  w.peer.sendEvent('ActorStatsDynamic', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: both, hp: { c: 31, b: 100 } });
  await settle(200);
  a.c.sendEvent('ObjectEnabled', { ref: R(OTHER), cellKey: CELL, enabled: false, script: 'somequest' });
  await settle(400);
  await w.reread();
  assert.deepEqual((row(w, a)?.['seed'] as Body | undefined)?.['hp'], { c: 31, b: 100 }, 'Ada fights the one they wounded');
  assert.ok(row(w, b), 'Bo has one too');
  assert.equal((row(w, b)?.['seed'] as Body | undefined)?.['hp'], undefined, 'a whole one');
});

test('finding 567: the friend whose kill it was not leads: nobody rises before the killer\'s eyes; the body stays theirs to search until they go', async (t) => {
  const w = await arena(t);
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(b, a);
  w.server.roster.get(b.id)!.lastInputAt = Date.now() - 3600_000; // Bo is away from the keyboard: it is Ada's kill alone
  await place(w, a); await place(w, b);
  assert.equal(phaseOf(w, a), phaseOf(w, b), 'one stage');
  await hit(w, a);
  const phase = phaseOf(w, b)!;
  await falls(w, phase);
  assert.deepEqual([w.fact(a, NPC)?.t, w.fact(b, NPC)?.t], ['dead', 'moved']);
  w.peer.sendEvent('ContainerOpen', { ref: R(NPC), cellKey: CELL, vphase: phase, contents: [{ id: 'shirt', n: 1 }] });
  await settle(4500);
  assert.deepEqual([evs(a.c, 'ActorRevive').length, evs(b.c, 'ActorRevive').length], [0, 0], 'he stood up again in front of who killed him');
  a.c.sendEvent('ContainerOpen', { ref: R(NPC), cellKey: CELL });
  assert.deepEqual(((await a.c.waitEvent('ContainerState')).value as Body)['items'], [{ id: 'shirt', n: 1 }]);
  a.c.sendCellChange('40,40', 164000, 164000, 0);
  await settle(5000);
  assert.equal(evs(b.c, 'ActorRevive').length, 1, 'Ada is gone: he stands there for Bo');
  await w.reread();
  assert.ok(row(w, b), 'and the simulator has him');
});

test('finding 567: whoever walks in while the body is kept down for its killer finds a body, and so does whoever asks again', async (t) => {
  const w = await arena(t);
  const a = await w.join('Ada'), b = await w.join('Bo'), c = await w.join('Cy');
  await w.party(b, a);
  w.server.roster.get(b.id)!.lastInputAt = Date.now() - 3600_000;
  for (const p of [a, b, c]) await place(w, p);
  c.c.sendCellChange('40,40', 164000, 164000, 0);
  await settle(300);
  await hit(w, a);
  await falls(w, phaseOf(w, b)!);
  await settle(2600); // past the two seconds: it stays down for Ada
  const deaths = async (p: Who, go: () => void): Promise<boolean> => {
    p.c.inbox.events.length = 0;
    go();
    await p.c.waitUntil(() => evs(p.c, 'WorldCellState').some((e) => e['cellKey'] === CELL), 'the cell');
    return ((evs(p.c, 'WorldCellState').filter((e) => e['cellKey'] === CELL).at(-1)!['deaths'] as unknown[] | undefined) ?? []).includes(K(NPC));
  };
  assert.equal(phaseOf(w, c), phaseOf(w, b), 'one stage, one copy');
  assert.equal(await deaths(c, () => c.c.sendCellChange(CELL, 100, 100, 0)), true, 'Cy walks in: he lies there');
  assert.equal(await deaths(a, () => a.c.sendEvent('ResyncRequest', { cellKey: CELL })), true, 'Ada\'s own screen keeps him down');
  a.c.sendCellChange('40,40', 164000, 164000, 0);
  await settle(5000);
  assert.equal(evs(c.c, 'ActorRevive').length, 1, 'Ada is gone: he stands up for Cy');
  assert.equal(await deaths(c, () => c.c.sendEvent('ResyncRequest', { cellKey: CELL })), false);
});
