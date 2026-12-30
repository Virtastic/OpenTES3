// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2695: FALCO GALENUS FALLS IN THE ATTACK (CO_12 200), and the East Empire Company's quests were over for that player: only he gives
// 110, and there is no saved game to load. Two game hours after both attackers are dead he stands at his post again and the stage is 100: one second try.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, type Friend, type GroupWorld } from './partygroup';
import { CELL, K, R, evs, questWorld } from './questmpworld';
import { COMEBACKS, StagesBack, type Tale } from '../src/phase/comeback';

const FALCO = COMEBACKS.find((r) => r.who === 'falco galenus')!, SETTLED_MS = StagesBack.SETTLED_MS;
const HOME = '-25,19', X = 'c:50:1', REFS = { [HOME]: { 'c:50:0': { id: 'falco galenus', stages: ['colony_update:50', 'co_12:10'] } } };
const BOTH = { 'capiton popillius': 1, 'cimber valerius': 1 };
const doc = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)!;
const falco = (w: GroupWorld, f: Friend) => doc(w, f).facts?.[HOME]?.[X];
const stage = (w: GroupWorld, f: Friend) => doc(w, f).journal?.['co_12'];
const said = (w: GroupWorld, f: Friend) => JSON.stringify([f.name, doc(w, f).facts, doc(w, f).respawnDue, doc(w, f).journal]);
const dies = (w: GroupWorld, f: Friend) => assert.equal(w.server.world.writeFact!(f.charId, HOME, X, { t: 'dead' }), true);
const lost = (w: GroupWorld, f: Friend, at = 200, kills: Record<string, number> = BOTH): void => {
  w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['co_12'] = at; d.kills = { ...d.kills, ...kills }; }, 'soon');
  dies(w, f);
};
const told = (f: Friend) => eventsOf(f.c, 'JournalEntry').filter((e) => e['questId'] === 'co_12').map((e) => [e['index'], e['regress']]);
const hours = async (w: GroupWorld, n: number): Promise<void> => { w.server.api.world.advanceTime(n); await settle(2600); };

test('two hours after the attack he stands at his post, and the stage is the one a guard who did not fail has', async (t) => {
  const w = await groupWorld(t, {}, REFS), a = await w.join('Avis');
  lost(w, a);
  await settle(2600);
  await hours(w, 1.8);
  assert.equal(falco(w, a)?.t, 'dead', 'not before the two hours');
  assert.equal(stage(w, a), 200);
  await hours(w, 0.3);
  await until(() => stage(w, a) === 100, `he is back: ${said(w, a)}`, 20_000);
  assert.deepEqual(falco(w, a), FALCO.post, 'where the colony had put him, not where he stood before it was built');
  await until(() => told(a).length > 0, 'the page hears of it');
  assert.deepEqual(told(a), [[100, true]], 'once, as a step back');
  assert.notEqual(doc(w, a).stoodUp?.[X], undefined, 'his things were on the first body');
});

test('one second try, no more', async (t) => {
  const w = await groupWorld(t, {}, REFS), a = await w.join('Avis');
  lost(w, a);
  await settle(2600);
  await hours(w, 2.1);
  await until(() => stage(w, a) === 100, `he is back: ${said(w, a)}`, 20_000);
  dies(w, a); // at 100 the game's script writes nothing
  await settle(2600);
  await hours(w, 5);
  assert.equal(falco(w, a)?.t, 'dead', said(w, a));
  assert.equal(stage(w, a), 100);
});

test('not while an attacker lives', async (t) => {
  const w = await groupWorld(t, {}, REFS), a = await w.join('Avis');
  lost(w, a, 200, { 'capiton popillius': 1 });
  await settle(2600);
  await hours(w, 5);
  assert.equal(falco(w, a)?.t, 'dead', said(w, a));
  assert.equal(stage(w, a), 200);
  w.server.playerStore.update(a.charId, (d) => { d.kills = { ...BOTH }; }, 'soon');
  await settle(2600);
  assert.equal(falco(w, a)?.t, 'dead', 'the two hours begin now');
  await hours(w, 2.1);
  await until(() => stage(w, a) === 100, `then he comes: ${said(w, a)}`, 20_000);
});

test('friends: only for the one whose own journal has 200', async (t) => {
  const w = await groupWorld(t, {}, REFS), a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  w.party(a, b, c);
  lost(w, a);
  lost(w, b, 110); // has been paid, and killed him later
  lost(w, c, 10);
  await settle(2600);
  await hours(w, 2.1);
  await until(() => stage(w, a) === 100, `he is back for Avis: ${said(w, a)}`, 20_000);
  await settle(2600);
  for (const [f, at] of [[b, 110], [c, 10]] as const) {
    assert.equal(falco(w, f)?.t, 'dead', said(w, f));
    assert.equal(stage(w, f), at);
    assert.deepEqual(told(f), [], `${f.name}'s journal is left alone`);
  }
});

test('[rules] secondTry = false: he stays dead', async (t) => {
  const w = await groupWorld(t, { rules: { secondTry: false } }, REFS), a = await w.join('Avis');
  lost(w, a);
  await settle(2600);
  await hours(w, 5);
  assert.equal(falco(w, a)?.t, 'dead', said(w, a));
  assert.equal(stage(w, a), 200);
});

// The usual way he dies: the colony's script has put him at his post, so he is a copy of the simulator's, and two of the quest's people kill him there.
const NPC = 70, ASSASSIN = 71;
async function attack(t: Parameters<typeof questWorld>[0]) {
  const w = await questWorld(t, { [NPC]: FALCO.who, [ASSASSIN]: 'capiton popillius' }, {
    storyKills: { [FALCO.who]: [{ quest: 'co_12', index: 200, from: 10, fails: true } as { quest: string; index: number }] },
    tables: { 'actor-homes.json': { [CELL]: { [`c:${NPC}:0`]: 1, [`c:${ASSASSIN}:0`]: 1 } }, 'story-talk.json': { [FALCO.who]: [['co_12', 0, 9], ['co_12', 100, 100]] } },
  });
  const a = await w.join('Ada');
  const put = (stage: number, kills = {}) => w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})['co_12'] = stage; d.kills = { ...d.kills, ...kills }; }, 'soon');
  put(20);
  a.c.sendEvent('ScriptEffect', { ref: R(NPC), cellKey: CELL, kind: 'move', args: { x: 1, y: 1, z: 5, rotZ: 0 }, script: 'colonytimer' });
  await settle(300);
  await w.reread();
  const phase = w.server.world.playerPhaseKey?.(a.charId, CELL);
  assert.ok(phase, 'a copy at his post');
  const falls = async () => { w.peer.sendEvent('ActorDeath', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: phase, deathNo: 1, killedRecordId: FALCO.who }); await settle(500); };
  return { w, a, put, falls, stage: () => w.server.playerStore.getCached(a.charId)?.journal?.['co_12'], said: () => JSON.stringify(w.server.playerStore.getCached(a.charId)) };
}

test('he falls soon after the attack began: the fight is the one their script ordered, so he is dead for them, and comes back', async (t) => {
  const { w, a, put, falls, stage, said } = await attack(t);
  w.server.world.onOrderedFight!(K(ASSASSIN), FALCO.who, a.id); // "Capiton Popillius"->StartCombat "Falco Galenus"
  await falls();
  assert.equal(w.fact(a, NPC)?.t, 'dead', said());
  put(200, BOTH); // the page reads his death; then the attackers fall
  await settle(2600);
  w.server.api.world.advanceTime(2.1);
  await until(() => stage() === 100, `he is back: ${said()}`, 20_000);
  assert.deepEqual(w.fact(a, NPC), FALCO.post);
});

test('he falls later than two minutes after it, when nobody counts as having fought him: he comes back the same way, and the stage waits for that', async (t) => {
  const { w, a, put, falls, stage, said } = await attack(t);
  await falls();
  assert.equal(w.fact(a, NPC)?.t, 'dead', said());
  assert.notEqual(evs(a.c, 'ActorDeath').at(-1)?.['mute'], true, 'their page reads his death, and writes 200');
  put(200, BOTH);
  await settle(6500);
  assert.equal(stage(), 200, 'not while he lies there');
  w.server.api.world.advanceTime(2.1);
  await until(() => stage() === 100, `he stands, and the stage goes back: ${said()}`, 20_000);
  assert.deepEqual(w.fact(a, NPC), FALCO.post, said());
});

/** A character by hand: stages, globals, the dead. */
const tale = (at: Record<string, number>, dead: string[], globals: Record<string, number> = {}): Tale =>
  ({ at: (q) => at[q] ?? 0, global: (g) => globals[g] ?? 0, dead: (id) => dead.includes(id), slain: () => false });
const ATTACKERS = Object.keys(BOTH);

test('who has lost him: the attack is over, and they have not gone over to Carnius', () => {
  const lostTo = (at: Record<string, number>, dead = ATTACKERS, globals = {}) => FALCO.while(tale({ co_12: 200, ...at }, dead, globals));
  assert.equal(lostTo({}), true);
  assert.equal(lostTo({ co_12: 100 }), false);
  assert.equal(lostTo({ co_12: 0 }), false);
  assert.equal(lostTo({}, ['capiton popillius']), false);
  assert.equal(lostTo({ co_choice: 50 }), false);
  assert.equal(lostTo({ co_12a: 10 }), false);
  assert.equal(lostTo({}, ATTACKERS, { colonyside: 2 }), false);
  assert.equal(lostTo({ co_choice: 40 }, ATTACKERS, { colonyside: 1 }), true);
});

test('200 while he lives: after a minute the stage goes back; a death on its way is waited for', () => {
  let now = 0, down = false, ready = true;
  const back: number[] = [];
  const s = new StagesBack({ rows: [FALCO], online: () => [{ charId: 'a' }], tale: () => tale({ co_12: 200 }, ATTACKERS), down: () => down, undo: () => { if (ready) back.push(now); return ready; } }, () => now);
  s.sweep();
  now = SETTLED_MS - 1; s.sweep();
  assert.deepEqual(back, [], 'not at once: the simulator may still say that he is dead');
  down = true; now += 2000; s.sweep();
  assert.deepEqual(back, [], 'he is dead: the two hours are the way');
  down = false; now += 2000; s.sweep();
  const from = now;
  now = from + SETTLED_MS - 1; s.sweep();
  assert.deepEqual(back, [], 'the minute begins anew');
  ready = false; now = from + SETTLED_MS; s.sweep();
  ready = true; now += 2000; s.sweep();
  assert.deepEqual(back, [now], 'as soon as the page is ready');
});

test('every row: a person of the game, some hours, and a stage that only goes back from the one it asks for', () => {
  assert.equal(new Set(COMEBACKS.map((r) => r.who)).size, COMEBACKS.length, 'one row each');
  for (const r of COMEBACKS) {
    assert.equal(r.who, r.who.toLowerCase());
    assert.ok(r.hours > 0, r.who);
    assert.equal(r.while(tale({}, [])), false, `${r.who}: not for somebody who has begun nothing`);
    if (r.undo) assert.ok(r.undo.to < r.undo.from && !r.while(tale({ [r.undo.quest]: r.undo.to }, ATTACKERS)), `${r.who}: once`);
  }
});
