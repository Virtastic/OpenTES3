// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2469: THE SIEGE WAS OVER AND ITS WOLVES WERE NOT. A friend who missed some of the seven deaths of the attack on the
// Skaal village was credited BM_SkaalAttack 20, and met the wolves they had missed beside Korst Wind-Eye. Whoever holds 20 holds the seven dead.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Quests } from '../src/core/quests';
import type { Fact } from '../src/phase/facts';
import { OVER_AT, standingPastEnd } from '../src/phase/stageenable';
import { factsOf, MW } from './esmfacts';
import { GROUP_CELL, contentRef, groupWorld, settle, until, type Friend } from './partygroup';

const Q = 'bm_skaalattack', FAR = '40,40', HALL = 'skaal village, the greathall';
const WOLVES = [...'abcdefg'].map((n, i) => ({ id: `bm_werewolf_skaal1${n}3`, index: 61 + i, key: `c:${61 + i}:1` }));
const PAIR = [71, 72].map((index) => ({ id: 'bm_werewolf_skaal2a', index, key: `c:${index}:1` }));
const row = (id: string) => ({ id, ops: ['disable', 'enable'], stages: [] as string[] });

async function siege(t: test.TestContext, again?: string) {
  const g = await groupWorld(t, { sharing: { scriptClasses: true } }, { [GROUP_CELL]: Object.fromEntries(WOLVES.map((w) => [`c:${w.index}:0`, row(w.id)])),
    [HALL]: Object.fromEntries(PAIR.map((w) => [`c:${w.index}:0`, row(w.id)])) }, {}, again);
  let no = 0;
  return { ...g,
    /** Stage 10: the wolves stand in this character's world. */
    begun: (f: Friend) => {
      g.server.playerStore.update(f.charId, (d) => { d.journal = { ...d.journal, [Q]: 10 }; });
      for (const w of WOLVES) assert.ok(g.server.phaseFacts.set(f.charId, GROUP_CELL, w.key, { t: 'enabled' }));
      for (const w of PAIR) assert.ok(g.server.phaseFacts.set(f.charId, HALL, w.key, { t: 'enabled' }));
    },
    dies: async (w: { id: string; index: number; key: string }, by: Friend) => {
      g.awake(by);
      g.server.world.phaseStream.peerState(GROUP_CELL, Object.fromEntries(WOLVES.map((x) => [x.key, [g.server.phases.keyOf(by.charId, GROUP_CELL)!]])));
      g.peer.sendEvent('ActorDeath', { ref: contentRef(w.index), cellKey: GROUP_CELL, epoch: g.epoch, deathNo: ++no, killedRecordId: w.id, killerPlayerId: by.id, hitters: [by.id] });
      await until(() => g.server.playerStore.getCached(by.charId)?.facts?.[GROUP_CELL]?.[w.key]?.t === 'dead', `${w.id} is dead for ${by.name}`);
    },
    says: async (f: Friend, index: number) => {
      g.awake(f);
      f.c.sendEvent('JournalEntry', { questId: Q, index });
      await until(() => g.server.playerStore.getCached(f.charId)?.journal?.[Q] === index, `${f.name} at ${index}`);
      await settle(300);
    },
    alive: (charId: string) => WOLVES.filter((w) => g.server.playerStore.getCached(charId)?.facts?.[GROUP_CELL]?.[w.key]?.t !== 'dead').map((w) => w.id),
    pair: (charId: string) => PAIR.map((w) => g.server.playerStore.getCached(charId)?.facts?.[HALL]?.[w.key]?.t),
    stage: (charId: string) => g.server.playerStore.getCached(charId)?.journal?.[Q],
  };
}

test('finding 2469: a friend comes out of the Greathall after two deaths and is credited 20: none of the seven is left for them', async (t) => {
  const g = await siege(t), a = await g.join('Avis'), b = await g.join('Brannoc');
  g.begun(a); g.begun(b);
  g.party(a, b);
  await g.walk(b, FAR);
  await settle(300);
  for (const w of WOLVES.slice(0, 2)) await g.dies(w, a);
  assert.equal(g.alive(b.charId).length, 7, 'they were not there');
  await g.walk(b, GROUP_CELL);
  await settle(300);
  for (const w of WOLVES.slice(2)) await g.dies(w, a);
  await settle(300);
  assert.deepEqual(g.alive(b.charId), WOLVES.slice(0, 2).map((w) => w.id), 'the two they missed');
  g.awake(b);
  await g.says(a, 20);
  assert.equal(g.stage(b.charId), 20, 'credited');
  assert.deepEqual(g.alive(b.charId), []);
  assert.deepEqual(g.pair(b.charId), ['enabled', 'enabled'], 'the pair in the Greathall is still to be fought');
});

test('finding 2469: the page closed after three deaths, back after 20: the same', async (t) => {
  const was = Quests.MISSED_AFTER_MS;
  Quests.MISSED_AFTER_MS = 300;
  t.after(() => { Quests.MISSED_AFTER_MS = was; });
  const g = await siege(t), a = await g.join('Avis');
  let b = await g.join('Brannoc');
  g.begun(a); g.begun(b);
  g.party(a, b);
  await settle(300);
  for (const w of WOLVES.slice(0, 3)) await g.dies(w, a);
  g.awake(b);
  b.c.close();
  await until(() => !g.server.roster.inWorld().some((p) => p.name === 'Brannoc'), 'Brannoc is gone');
  for (const w of WOLVES.slice(3)) await g.dies(w, a);
  await g.says(a, 20);
  b = await g.join('Brannoc', true);
  await until(() => g.stage(b.charId) === 20, 'credited after the login');
  await settle(400);
  assert.deepEqual(g.alive(b.charId), []);
});

test('finding 2469: whoever is in this state already has it put right at the login, and a siege of one\'s own is left alone', async (t) => {
  const g = await siege(t);
  for (const [name, stage, left] of [['Avis', 30, 0], ['Brannoc', 50, 0], ['Cyra', 10, 7]] as const) {
    const f = await g.join(name);
    g.begun(f);
    g.server.playerStore.update(f.charId, (d) => { d.journal = { ...d.journal, [Q]: stage }; });
    assert.equal(g.alive(f.charId).length, 7);
    f.c.close();
    await until(() => !g.server.roster.inWorld().some((p) => p.name === name), `${name} is gone`);
    const back = await g.join(name, true);
    await settle(500);
    assert.equal(g.alive(back.charId).length, left, `${name} at ${stage}`);
    assert.deepEqual(g.pair(back.charId), ['enabled', 'enabled']);
  }
});

test('finding 2469: a friend who stays at 10, far away, keeps their own siege', async (t) => {
  const g = await siege(t), a = await g.join('Avis'), b = await g.join('Brannoc');
  g.begun(a); g.begun(b);
  g.party(a, b);
  await g.walk(b, FAR);
  await settle(Quests.LEFT_MS + 300); // finding 2202: who left a moment ago still counts as having been there
  for (const w of WOLVES) await g.dies(w, a);
  await g.says(a, 20);
  assert.equal(g.stage(b.charId), 10);
  assert.equal(g.alive(b.charId).length, 7);
});

test('finding 2469: who is asked after, and who is not', { skip: MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files' }, async () => {
  const refs = new Map(WOLVES.map((w) => [w.id, [{ cellKey: 'v', refKey: w.key, stages: [] as string[] }, { cellKey: 'elsewhere', refKey: w.key, stages: [] as string[], home: 'v' }]]));
  const by = (id: string) => refs.get(id) ?? [];
  const n = (stage: number, facts: Record<string, Fact> = {}, q?: string) => standingPastEnd(by, { journal: { BM_SkaalAttack: stage }, facts: { v: facts } }, q).length;
  assert.deepEqual([n(10), n(19), n(20), n(20, {}, 'BM_SkaalAttack'), n(20, {}, 'bm_trial'), n(105)], [0, 0, 7, 7, 0, 7]);
  assert.equal(n(30, { 'c:61:1': { t: 'dead' }, 'c:62:1': { t: 'enabled' }, 'c:63:1': { t: 'forked', id: 'f1', under: { t: 'enabled' } } }), 5, 'not the dead one, and not the one they are fighting');
  assert.equal(standingPastEnd(by, undefined).length, 0);
  // The game's files: each of the seven stands once, in the village, and its own script counts it towards the 20.
  const { refs: placed, scripts } = await factsOf(join(MW!, 'Bloodmoon.esm'));
  for (const id of OVER_AT[0]!.dead) assert.deepEqual(placed.filter((r) => r.id === id).map((r) => r.cell), ['-20,25'], id);
  assert.equal([...scripts.values()].filter((s) => /set werewolfdead to/i.test(s) && /Journal BM_SkaalAttack 20/i.test(s)).length >= 6, true);
  for (const s of scripts.values()) assert.ok(!/GetDeadCount\s+"?bm_werewolf_skaal1/i.test(s), 'no script asks how many of them fell');
});
