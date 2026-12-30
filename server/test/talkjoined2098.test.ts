// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2098: THE FRIEND WALKED IN AND THE ONE I SPOKE TO WAS GONE. Avis has killed somebody whom Brannoc still needs (finding 1180), and
// leads the party. Brannoc comes back alone and speaks to them. Avis steps in: Brannoc's world became Avis's in the middle of the talk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL } from './partygroup';

const X = 'c:50:1', FAR = '40,40';
const quest = { name: 'q', kind: 'faction', stages: [10, 100], branches: [100] };
const TABLES = {
  'story-kills.json': { boss: [{ quest: 'fg_kill', index: 100, source: 't' }] },
  'story-talk.json': { boss: [['tg_job', 0, 99]] },
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': { fg_kill: quest, tg_job: quest },
};
test('2098: a talk is not cut off by the leader walking in; the leader\'s world comes when it is over', async (t) => {
  const w = await groupWorld(t, {}, { [CELL]: { 'c:50:0': { id: 'boss' } } }, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  a.c.sendEvent('JournalEntry', { questId: 'fg_kill', index: 10 }); b.c.sendEvent('JournalEntry', { questId: 'tg_job', index: 10 });
  await settle(200);
  w.server.phaseFacts.set(a.charId, CELL, X, { t: 'dead' });
  w.party(a, b);
  await w.walk(a, FAR);
  await until(() => w.server.partyPhase.worldOf(b.me, CELL) === b.charId, 'Brannoc alone, in their own world');
  const talk = (want: boolean) => b.c.sendEvent('DialogueLock', { ref: contentRef(50), cellKey: CELL, want });
  talk(true);
  await until(() => eventsOf(b.c, 'DialogueLockResult').some((e) => e['granted'] === true), 'they talk');
  b.c.inbox.events.length = 0;
  await w.walk(a, CELL);
  await settle(4500); // two sweeps
  assert.equal(w.server.partyPhase.worldOf(b.me, CELL), b.charId, 'still in the world where they stand');
  assert.deepEqual(eventsOf(b.c, 'ObjectEnabled'), [], 'nobody is taken off the page');
  talk(false);
  await until(() => w.server.partyPhase.worldOf(b.me, CELL) === a.charId, 'the leader\'s world, as ever');
});

// Finding 2548: the same with somebody who follows already: the party gets another world to stand in while they talk.
const LED = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: ['pilgrimage:10', 'pilgrimage:70'] } } };
for (const [how, whose] of [['the lead is handed over', 'friend'], ['the leader lines the party up on the friend', 'friend'], ['the one who talks is given the lead', 'speaker']] as const) {
  test(`2548: ${how} in the middle of a talk: who is spoken to stays, and comes along when he is asked to`, async (t) => {
    const w = await groupWorld(t, {}, LED);
    const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
    const next = whose === 'friend' ? b : c;
    // He is dead in the world the party goes over to. For the third case that is the speaker's own: they see him by the leader's grace alone.
    w.server.phaseFacts.set(next.charId, CELL, X, { t: 'dead' });
    w.party(a, b, c);
    await until(() => w.server.partyPhase.worldOf(c.me, CELL) === a.charId, 'they stand in the leader\'s world');
    c.c.sendEvent('JournalEntry', { questId: 'pilgrimage', index: 10 });
    const talk = (want: boolean) => c.c.sendEvent('DialogueLock', { ref: contentRef(50), cellKey: CELL, want });
    talk(true);
    await until(() => eventsOf(c.c, 'DialogueLockResult').some((e) => e['granted'] === true), 'they talk');
    c.c.inbox.events.length = 0;
    const r = how.startsWith('the leader') ? w.server.social.partySync(a.me, next.me.accountKey) : w.server.social.partyLead(a.me, next.me.accountKey);
    assert.equal(r, 'ok');
    await settle(4500); // two sweeps
    assert.equal(w.server.partyPhase.worldOf(c.me, CELL), a.charId, 'still in the world where they stand');
    assert.deepEqual(eventsOf(c.c, 'ObjectEnabled'), [], 'nobody is taken off the page');
    if (whose === 'friend') {
      assert.equal(w.server.world.onEscortOrder?.(c.me, CELL, CELL, X), 'forked', '"come along" is heard');
      assert.ok(w.server.playerStore.getCached(c.charId)?.escortWaits?.[X], 'and kept');
    }
    talk(false);
    await until(() => w.server.partyPhase.worldOf(c.me, CELL) === next.charId, 'the party\'s world when the talk is over');
    if (whose !== 'friend') return;
    w.server.social.partyLeave(c.me.accountKey);
    await until(() => w.server.world.variants.inCell(CELL).some((v) => v.refKey === X && v.state === 'live' && v.follow === c.id && v.phase === w.server.world.avatarPhaseKey(c.me, CELL)),
      'alone again: he follows them', 15_000);
  });
}

test('2548: who leaves the party in the middle of a talk is in their own world at once, as before', async (t) => {
  const w = await groupWorld(t, {}, LED), a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await until(() => w.server.partyPhase.worldOf(b.me, CELL) === a.charId, 'together');
  b.c.sendEvent('DialogueLock', { ref: contentRef(50), cellKey: CELL, want: true });
  await until(() => eventsOf(b.c, 'DialogueLockResult').some((e) => e['granted'] === true), 'they talk');
  w.server.social.partyLeave(b.me.accountKey);
  await until(() => w.server.partyPhase.worldOf(b.me, CELL) === b.charId, 'their own');
});
