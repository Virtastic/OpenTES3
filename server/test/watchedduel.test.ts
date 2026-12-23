// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 567, its last part: A FRIEND WHO WATCHES YOUR DUEL HAS THEIR OWN STILL TO FIGHT.
// Vivec's arena script brings Bolvyn Venim (B5_VenimHort 30), Trebonius, Varus Vatinius and Garding into the
// pit only while GetDeadCount says 0. A party member in the pit was given the kill with the leader, whether or
// not their own quest had got that far: at home he still stood for them, and in the pit he never came again. Killed
// at home he severs the thread of prophecy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle } from './questmpworld';

const NPC = 70, NAME = 'bolvyn venim', HOME = 'ald-ruhn, venim manor private quarters', QUEST = 'b5_venimhort';
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
const HR = { [HOME]: { [`c:${NPC}:0`]: 1 } };

const pit = (t: test.TestContext, place?: string) => questWorld(t, {}, {
  storyKills: { [NAME]: [{ quest: QUEST, index: 50, from: 30, ...(place ? { place } : {}) } as { quest: string; index: number }, { quest: 'hr_archmaster', index: 70, from: 50 } as { quest: string; index: number }] },
  tables: { 'actor-homes.json': HR, 'phase-refs.json': { [HOME]: { [`c:${NPC}:0`]: { id: NAME, ops: ['move'] } }, [CELL]: { [`c:${NPC}:0`]: { id: NAME, ops: ['move'], home: HOME } } } } });
const stage = async (p: Who, idx: number) => { p.c.sendEvent('JournalEntry', { questId: QUEST, index: idx }); await settle(150); };
const bring = async (w: World, p: Who) => {
  p.c.sendEvent('ScriptEffect', { ref: R(NPC), cellKey: HOME, kind: 'move', args: { x: 1, y: 1, z: -325, rotZ: 0, destCellKey: CELL }, script: 'vivecarenascript' });
  await settle(300);
  await w.reread();
};
const phaseOf = (w: World, p: Who) => w.server.world.playerPhaseKey?.(p.charId, CELL);
const kills = (p: Who): number => Number(evs(p.c, 'WorldKillCount').filter((b) => b['refId'] === NAME).at(-1)?.['count'] ?? 0);
const falls = async (w: World, by: Who, deathNo = 1, helper?: Who) => {
  const vphase = phaseOf(w, by);
  for (const p of helper ? [helper, by] : [by]) w.peer.sendEvent('ActorHitBy', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase, by: p.id });
  await settle(80);
  w.peer.sendEvent('ActorDeath', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase, deathNo, killedRecordId: NAME, killerPlayerId: by.id });
  await settle(500);
};

for (const [what, own, helps] of [['has not begun the quest', undefined, false], ['is a step behind (his death writes nothing yet)', 20, false],
  ['is a step behind and struck a blow too', 20, true], ['is on the same step', 30, false]] as const) {
  test(`finding 567: the leader's duel, watched by a friend who ${what}`, async (t) => {
    const w = await pit(t);
    const a = await w.join('Ada'), b = await w.join('Bo');
    await stage(a, 30);
    if (own !== undefined) await stage(b, own);
    await w.party(a, b);
    await bring(w, a);
    assert.equal(w.fact(a, NPC, HOME)?.t, 'moved', 'he is in the pit for Ada');
    for (const p of [a, b]) w.server.roster.get(p.id)!.lastInputAt = Date.now();
    assert.equal(w.server.world.avatarPhaseKey(w.server.roster.get(b.id)!, CELL), w.server.world.avatarPhaseKey(w.server.roster.get(a.id)!, CELL), 'Bo stands in the pit as Ada sees it');
    await falls(w, a, 1, helps ? b : undefined);
    assert.equal(w.fact(a, NPC, HOME)?.t, 'dead');
    assert.equal(kills(a), 1);
    if (own !== 30) {
      assert.notEqual(w.fact(b, NPC, HOME)?.t, 'dead');
      assert.equal(kills(b), 0, 'he stands at home for Bo, and the pit asks the count: he must come for them too');
    } else {
      assert.equal(kills(b), 1, 'the kill was theirs too');
      assert.equal(w.fact(b, NPC, HOME)?.t, 'dead', 'and no second one stands at home');
    }
  });
}

// Finding 1008: the victim's script writes the duel's stage only for a player who stands in the arena. Killed anywhere else beside a
// friend at that very step he was dead for them too, and he never comes into the pit again.
for (const [what, place, theirs] of [['somewhere else', 'vivec, arena pit', false], ['in the place his script asks for', CELL, true]] as const) {
  test(`finding 1008: a friend at the duel's own step, and he is killed beside them ${what}`, async (t) => {
    const w = await pit(t, place);
    const a = await w.join('Ada'), b = await w.join('Bo');
    await stage(a, 30);
    await stage(b, 30);
    await w.party(a, b);
    await bring(w, a);
    for (const p of [a, b]) w.server.roster.get(p.id)!.lastInputAt = Date.now();
    await falls(w, a);
    assert.equal(kills(a), 1);
    assert.equal(kills(b), theirs ? 1 : 0);
    assert.equal(w.fact(b, NPC, HOME)?.t === 'dead', theirs);
  });
}
