// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2551: ONE QUEST WAS OURS, THE OTHER WAS MINE ALONE. Avis and Brannoc are both on the trader's late shipment; Brannoc also has
// an errand to her that Avis does not have. Avis strikes her down, which no quest asked for: she was dead for Brannoc too, and his errand stood still for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', WHO = 'trader';
const quest = { name: 'q', kind: 'side', stages: [10, 50, 100], branches: [100] };
const TABLES = {
  'story-talk.json': { [WHO]: [['shipment', 0, 49], ['errand', 0, 49]] },
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'story-parts.json': { [WHO]: [['arms', 20, 30, 1], ['tally', 10, 20]] }, // takes the arms, alive; a death that a script counts
  'phase-quests.json': { shipment: quest, errand: quest, arms: quest, tally: quest },
};
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t;
const kills = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.kills?.[WHO] ?? 0;
const journal = async (w: GroupWorld, f: Friend, questId: string, index: number): Promise<void> => {
  f.c.sendEvent('JournalEntry', { questId, index });
  await until(() => w.server.playerStore.getCached(f.charId)?.journal?.[questId] === index, `${f.name}: ${questId} ${index}`);
};
let deathNo = 0;
async function kill(w: GroupWorld, who: Friend): Promise<void> {
  w.awake(who);
  w.blow(who, 50, WHO);
  await until(() => w.server.forks.size === 1, 'the fight started');
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: w.server.forks.all()[0]!.phase, deathNo: ++deathNo, killerPlayerId: who.id, killedRecordId: WHO, hitters: [who.id] });
  await until(() => w.server.forks.size === 0, 'the fight is over');
  await settle(200);
}
const friends = async (t: Parameters<typeof groupWorld>[0], avis: Record<string, number>, brannoc: Record<string, number>) => {
  const w = await groupWorld(t, {}, {}, TABLES), a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  for (const [f, j] of [[a, avis], [b, brannoc]] as const) for (const [q, i] of Object.entries(j)) await journal(w, f, q, i);
  await kill(w, a);
  return { w, a, b };
};

test('2551: she lives on for the friend who has an errand of his own to her', async (t) => {
  const { w, a, b } = await friends(t, { shipment: 10 }, { shipment: 10, errand: 10 });
  assert.deepEqual([own(w, a), own(w, b)], ['dead', 'dead'], 'Brannoc sees the body as long as he stays (finding 1180)');
  assert.deepEqual([kills(w, a), kills(w, b)], [1, 0]);
  w.server.social.partyLeave(b.me.accountKey);
  await w.walk(b, '40,40');
  await until(() => own(w, b) === undefined, 'she stands in Brannoc\'s own world');
  assert.equal(own(w, a), 'dead', 'and in Avis\'s she does not');
});

test('2551: as before: all they have with her they have together, or his errand is done: the death is shared', async (t) => {
  for (const [avis, brannoc] of [[{ shipment: 10 }, { shipment: 10 }], [{ shipment: 10, errand: 10 }, { shipment: 10, errand: 10 }], [{ shipment: 10 }, { shipment: 10, errand: 50 }]] as const) {
    const { w, a, b } = await friends(t, avis, brannoc);
    assert.deepEqual([own(w, a), own(w, b)], ['dead', 'dead'], JSON.stringify(brannoc));
  }
});

/** The friend sees the body as long as he stays (finding 1180): what is his shows once he has gone. */
const leaves = async (w: GroupWorld, f: Friend): Promise<void> => { w.server.social.partyLeave(f.me.accountKey); await w.walk(f, '40,40'); };
// Both quests in which she has a line are past it: what is left is her part alone (a quest not begun would keep her for its lines already).
const PAST = { shipment: 50, errand: 50 };
test('2551, the rest: she has no word for the friend, but something to do for him: she lives on for him', async (t) => {
  for (const at of [10, 20]) { // before her part, and at it
    const { w, a, b } = await friends(t, PAST, { ...PAST, arms: at });
    assert.deepEqual([kills(w, a), kills(w, b)], [1, 0], `arms ${at}`);
    await leaves(w, b);
    await until(() => own(w, b) === undefined, `arms ${at}: she stands in Brannoc's own world`);
    assert.equal(own(w, a), 'dead', `arms ${at}`);
  }
});

test('2551, the rest: her part is done, both are waiting for it, or it is her death that counts: the death is shared', async (t) => {
  for (const [avis, brannoc] of [[PAST, { ...PAST, arms: 40 }], [{ ...PAST, arms: 20 }, { ...PAST, arms: 20 }], [PAST, { ...PAST, tally: 10 }], [PAST, { ...PAST, arms: 20, tally: 10 }]] as const) {
    const { w, a, b } = await friends(t, avis, brannoc);
    await leaves(w, b);
    await settle(300);
    assert.deepEqual([own(w, a), own(w, b)], ['dead', 'dead'], JSON.stringify(brannoc));
  }
});
