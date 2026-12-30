// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2695, second part (OT3-3715): UNEL LLORAN (CO_10) AND ALDAM BERENDUS (CO_Estate) have no line for their death in the original, and here is
// no saved game to load. They rise after two game hours, no stage is taken back, and whoever killed them on purpose has lost them, as in the original.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf } from './partygroup';
import { CELL, K, R, evs, questWorld } from './questmpworld';
import { COMEBACKS, ownHand, rises, type Tale } from '../src/phase/comeback';

const row = (who: string) => COMEBACKS.find((r) => r.who === who)!;
const UNEL = row('unel lloran'), ALDAM = row('aldam berendus');
const NPC = 72, X = K(NPC);

/** Unel (or `who`) in a cell the test's simulator holds; Ada's journal at `stage`. */
async function grove(t: TestContext, stage: number, config: Record<string, unknown> = {}, who = UNEL.who, quest = 'co_10') {
  const w = await questWorld(t, { [NPC]: who }, { config, tables: { 'phase-refs.json': { [CELL]: { [`c:${NPC}:0`]: { id: who, stages: [`${quest}:10`, `${quest}:60`], ops: ['aifollow', 'enable'] } } } } });
  const a = await w.join('Ada');
  const doc = () => w.server.playerStore.getCached(a.charId)!;
  w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})[quest] = stage; }, 'soon');
  let no = 0;
  const phase = () => w.server.world.playerPhaseKey!(a.charId, CELL);
  return { w, a, doc, fact: () => w.fact(a, NPC), said: () => JSON.stringify([doc().facts, doc().respawnDue, doc().escortWaits, doc().fell, doc().journal]),
    walks: async () => { assert.equal(w.server.world.onEscortOrder?.(w.server.roster.get(a.id)!, CELL, CELL, X), 'forked'); await settle(300); },
    /** The simulator: he fights them (or somebody else). */
    fights: async (whom: { combat: number } | { foeRef: unknown }) => { w.peer.sendEvent('ActorAI', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: phase(), ...(('combat' in whom) ? whom : { combat: false, ...whom }) } as never); await settle(200); },
    falls: async (...hitters: number[]) => {
      const p = phase();
      assert.ok(p, 'a copy of his own');
      w.peer.sendEvent('ActorDeath', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: p, deathNo: ++no, killedRecordId: who, ...(hitters.length ? { hitters } : {}) });
      await until(() => w.fact(a, NPC)?.t === 'dead', `he is dead for them: ${JSON.stringify(doc().facts)}`);
      await settle(2600);
    },
    hours: async (n: number) => { w.server.api.world.advanceTime(n); await settle(2600); } };
}

test('Unel falls on the way to the roots, by a beast: after two hours he is there again and comes along, and the stage is as it was', async (t) => {
  const g = await grove(t, 60);
  await g.walks();
  await g.falls();
  await g.hours(1.8);
  assert.equal(g.fact()?.t, 'dead', `not before the two hours: ${g.said()}`);
  await g.hours(0.3);
  await until(() => g.fact() !== undefined && g.fact()!.t !== 'dead', `he is back: ${g.said()}`, 20_000);
  await until(() => g.doc().escortWaits?.[X] !== undefined, `at 60 he has no second line that sets out: he walks with them: ${g.said()}`);
  assert.equal(g.doc().journal?.['co_10'], 60);
  assert.deepEqual(evs(g.a.c, 'JournalEntry').filter((e) => e['questId'] === 'co_10'), [], 'no stage is taken back');
  assert.notEqual(g.doc().stoodUp?.[X], undefined, 'his things were on the first body');
});

test('a blow of theirs went astray in that fight: he rises all the same', async (t) => {
  const g = await grove(t, 60);
  await g.walks();
  await g.fights({ foeRef: R(90) });
  await g.falls(g.a.id);
  assert.notEqual(Object.values(g.doc().fell ?? {})[0], 'own', g.said());
  await g.hours(2.1);
  await until(() => g.fact() !== undefined && g.fact()!.t !== 'dead', `he is back: ${g.said()}`, 20_000);
});

test('they turned on him on the way, he fought them and fell: he stays dead for them', async (t) => {
  const g = await grove(t, 60);
  await g.walks();
  await g.fights({ combat: g.a.id });
  await g.falls(g.a.id);
  assert.deepEqual(g.doc().fell, { [UNEL.who]: 'own' }, g.said());
  await g.hours(5);
  assert.equal(g.fact()?.t, 'dead', g.said());
  assert.equal(g.doc().respawnDue?.[X], undefined, 'and no hours run');
});

test('they struck him down as he stood there: he stays dead for them', async (t) => {
  const g = await grove(t, 40);
  assert.equal(await g.w.blow(g.a, NPC), 'forked');
  await g.falls(g.a.id);
  assert.deepEqual(g.doc().fell, { [UNEL.who]: 'own' }, g.said());
  await g.hours(5);
  assert.equal(g.fact()?.t, 'dead', g.said());
});

test('[rules] secondTry = false: he stays dead', async (t) => {
  const g = await grove(t, 60, { rules: { secondTry: false } });
  await g.walks();
  await g.falls();
  await g.hours(5);
  assert.equal(g.fact()?.t, 'dead', g.said());
});

const MINE = 'raven rock, mine', ROCK = '-25,19', Y = 'c:60:1';
/** As in the tables of the game: first the cell the colony's script has put him in, then the one he is placed in. */
const REFS = { [ROCK]: { 'c:60:0': { id: ALDAM.who, stages: ['colony_update:70'], home: MINE } }, [MINE]: { 'c:60:0': { id: ALDAM.who, stages: ['co_estate:30'], ops: ['aifollow'] } } };

test('Aldam: back at the place the colony had given him, for each who is at 10 to 39 and for nobody else; at 30 he goes on with them', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const at = { Avis: 10, Brannoc: 30, Cyra: 40, Dro: 0 } as const, all: Awaited<ReturnType<typeof w.join>>[] = [];
  for (const [name, stage] of Object.entries(at)) {
    const f = await w.join(name);
    if (stage) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['co_estate'] = stage; }, 'soon');
    assert.equal(w.server.world.writeFact!(f.charId, MINE, Y, { t: 'dead' }), true);
    all.push(f);
  }
  const doc = (i: number) => w.server.playerStore.getCached(all[i]!.charId)!, fact = (i: number) => doc(i).facts?.[MINE]?.[Y];
  await settle(2600);
  w.server.api.world.advanceTime(2.1);
  await until(() => fact(0)?.t === 'moved' && fact(1)?.t === 'moved', `both have him back: ${JSON.stringify([doc(0).facts, doc(1).facts])}`, 20_000);
  await settle(2600);
  assert.deepEqual(fact(0), ALDAM.post);
  assert.deepEqual(fact(1), ALDAM.post);
  assert.equal(doc(0).escortWaits?.[Y], undefined, 'at 10 he has not set out');
  assert.equal(doc(1).escortWaits?.[Y]?.at?.cell, ROCK, 'he waits there for them');
  for (const i of [2, 3]) assert.equal(fact(i)?.t, 'dead', all[i]!.name);
  for (const f of all) assert.deepEqual(eventsOf(f.c, 'JournalEntry').filter((e) => e['questId'] === 'co_estate'), [], `${f.name}'s journal is left alone`);
});

const tale = (at: Record<string, number>, slain: string[] = []): Tale => ({ at: (q) => at[q] ?? 0, global: () => 0, dead: () => false, slain: (id) => slain.includes(id) });

test('on which steps, and not for whoever killed him', () => {
  const on = (r: typeof UNEL, q: string) => [0, 9, 10, 20, 30, 39, 40, 60, 80, 89, 90, 100, 110].filter((n) => rises(r, tale({ [q]: n })));
  assert.deepEqual(on(UNEL, 'co_10'), [10, 20, 30, 39, 40, 60, 80, 89]);
  assert.deepEqual(on(ALDAM, 'co_estate'), [10, 20, 30, 39]);
  assert.equal(rises(UNEL, tale({ co_10: 60 }, [UNEL.who])), false);
  assert.equal(rises(ALDAM, tale({ co_estate: 20 }, [ALDAM.who])), false);
});

test('by their own hand, on purpose', () => {
  const calm = { struck: true, fightsThem: false, fights: false, walks: false };
  assert.equal(ownHand(calm), true, 'he stood in peace');
  assert.equal(ownHand({ ...calm, fights: true, fightsThem: true, walks: true }), true, 'he had walked with them, and they went on striking');
  assert.equal(ownHand({ ...calm, walks: true }), false, 'the game forgives whoever walks with somebody three blows');
  assert.equal(ownHand({ ...calm, fights: true }), false, 'he was fighting somebody else');
  assert.equal(ownHand({ ...calm, struck: false, fights: true, fightsThem: true }), false, 'he was fighting them, and others killed him');
});
