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
