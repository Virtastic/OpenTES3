// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A WEREWOLF AND A HUMAN WHO HUNT TOGETHER (docs/quest-audit/bloodmoon.md), from the spirit bear to Hircine. Avis hunts for
// the Skaal (BM_BearHunt1), Brannoc for Hircine (BM_BearHunt2); the Hunter's Game is one quest for both (BM_WildHunt). Quest ids,
// stages and who dies at which are the retail files'; the actors stand in one exterior cell.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const BEAR = 60, GIANT = 61, STRENGTH = 62, SPEED = 63;
const ID: Record<number, string> = { [BEAR]: 'bm_bear_spr_unique', [GIANT]: 'bm_frost_giant', [STRENGTH]: 'bm_hircine_straspect', [SPEED]: 'bm_hircine_spdaspect' };
const key = (i: number) => `c:${i}:1`;
const REFS = { [CELL]: Object.fromEntries(Object.entries(ID).map(([i, id]) => [`c:${i}:0`, { id, ops: ['disable', 'enable'] }])) };
const TABLES = {
  'story-kills.json': {
    bm_bear_spr_unique: [{ quest: 'bm_bearhunt1', index: 75, from: 60, source: 't' }, { quest: 'bm_bearhunt2', index: 50, from: 30, source: 't' }],
    bm_frost_giant: [{ quest: 'bm_wildhunt', index: 82, source: 't' }],
    bm_hircine_straspect: [{ quest: 'bm_wildhunt', index: 92, source: 't' }], bm_hircine_spdaspect: [{ quest: 'bm_wildhunt', index: 93, source: 't' }],
  },
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'script-classes.json': Object.fromEntries([['spiritbearscript', BEAR], ['giantscript', GIANT], ['aspect1script', STRENGTH], ['aspect2script', SPEED]]
    .map(([s, i]) => [s, { run: 'client', attachedTo: [ID[i as number]], analysis: { onDeath: true } }])),
  'phase-quests.json': {
    bm_bearhunt1: { name: 'h', kind: 'side', stages: [10, 50, 60, 70, 75, 80, 100, 105], branches: [100, 105] },
    bm_bearhunt2: { name: 'w', kind: 'side', stages: [10, 30, 50, 100], branches: [100] },
    bm_wildhunt: { name: 'g', kind: 'side', stages: [10, 30, 70, 80, 82, 85, 87, 88, 89, 92, 93, 94, 100], branches: [100], alternatives: [[87, 88], [87, 89], [88, 89]] },
  },
};
const fact = (w: GroupWorld, f: Friend, i: number) => w.server.world.viewerFacts?.(f.charId, CELL)?.[key(i)]?.t;
const own = (w: GroupWorld, f: Friend, i: number) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[key(i)]?.t;
const onDeaths = (f: Friend) => eventsOf(f.c, 'ActorOnDeath').length;
const journal = async (f: Friend, questId: string, index: number) => { f.c.sendEvent('JournalEntry', { questId, index }); await settle(150); };
const start = async (t: TestContext) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  return { w, a, b };
};
const shows = (w: GroupWorld, f: Friend, i: number) => assert.equal(w.server.phaseFacts.set(f.charId, CELL, key(i), { t: 'enabled' }), true);
/** The copy in the leader's world dies; both struck it, `last` last. Returns the OnDeaths each engine was given. */
async function dies(w: GroupWorld, lead: Friend, i: number, last: Friend, hitters: Friend[]): Promise<Map<Friend, number>> {
  const was = new Map(hitters.map((f) => [f, onDeaths(f)]));
  w.server.world.phaseStream.peerState(CELL, { [key(i)]: [w.server.phases.keyOf(lead.charId, CELL)!] });
  w.peer.sendEvent('ActorDeath', { ref: contentRef(i), cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: ID[i], killerPlayerId: last.id, hitters: hitters.map((f) => f.id) });
  await until(() => onDeaths(lead) > was.get(lead)!, `${ID[i]} died for the leader`);
  await settle(300);
  return new Map(hitters.map((f) => [f, onDeaths(f) - was.get(f)!]));
}

for (const leader of ['the human', 'the werewolf']) {
  test(`a werewolf and a human hunt together, ${leader} leads: the bear and the giant count for both, each one's aspect for them`, async (t) => {
    const { w, a, b } = await start(t);
    const [lead, friend] = leader === 'the human' ? [a, b] : [b, a];
    w.party(lead, friend);
    // The spirit bear: the Skaal's hunt at 60, Hircine's at 30.
    await journal(a, 'bm_bearhunt1', 60); await journal(b, 'bm_bearhunt2', 30);
    for (const f of [a, b]) shows(w, f, BEAR);
    await settle(200);
    let got = await dies(w, lead, BEAR, friend, [a, b]);
    assert.deepEqual([got.get(a), got.get(b)], [1, 1], 'each one\'s bear script runs once: 75 for the human, 50 for the werewolf');
    assert.deepEqual([own(w, a, BEAR), own(w, b, BEAR)], ['dead', 'dead']);
    // The Hunter's Game, up to the frost giant.
    for (const f of [a, b]) { await journal(f, 'bm_wildhunt', 80); shows(w, f, GIANT); }
    await settle(200);
    got = await dies(w, lead, GIANT, lead, [a, b]);
    assert.deepEqual([got.get(a), got.get(b)], [1, 1], 'the giant');
    // Hircine asks each of them; they answer differently.
    for (const f of [a, b]) { await journal(f, 'bm_wildhunt', 82); await journal(f, 'bm_wildhunt', 85); }
    await journal(lead, 'bm_wildhunt', 87); shows(w, lead, STRENGTH);
    await journal(friend, 'bm_wildhunt', 88); shows(w, friend, SPEED);
    await settle(200);
    got = await dies(w, lead, STRENGTH, friend, [a, b]);
    assert.deepEqual([got.get(lead), got.get(friend)], [1, 0], 'the leader\'s aspect is the leader\'s, whoever struck last');
    assert.equal(own(w, friend, SPEED), 'enabled', 'the friend\'s still waits for them');
    // The friend goes on alone.
    w.server.social.partyLeave(friend.me.accountKey);
    await until(() => fact(w, friend, SPEED) === 'enabled' && fact(w, lead, SPEED) === undefined, 'each in their own world');
    got = await dies(w, friend, SPEED, friend, [friend]);
    assert.equal(got.get(friend), 1, 'and it counts');
    assert.equal(own(w, lead, SPEED), undefined, 'for them alone');
  });
}

test('a werewolf who has not come to the bear yet keeps it when the human kills theirs', async (t) => {
  const { w, a, b } = await start(t);
  w.party(a, b);
  await journal(a, 'bm_bearhunt1', 60); await journal(b, 'bm_bearhunt2', 10);
  shows(w, a, BEAR);
  await settle(200);
  const got = await dies(w, a, BEAR, b, [a, b]);
  assert.deepEqual([got.get(a), got.get(b)], [1, 0]);
  assert.notEqual(own(w, b, BEAR), 'dead', 'it is still there to be hunted at 30');
});
