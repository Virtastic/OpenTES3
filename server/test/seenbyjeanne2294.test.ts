// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2294: ONE FRIEND WAS SEEN, AND BOTH WERE. Balen Andrano's bone must go into Jeanne's chest unseen. One of two friends
// hides, the other is spotted (EB_Bone 50): the hidden one was "spotted" too, even with their bone already in the chest (40), and
// Andrano had no amulet for them. The real server, a party of three and a stranger beside them; slips1851.test.ts reads the table
// out of the retail files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { questWorld, settle } from './questmpworld';

const Q = 'eb_bone';
const ROW = { name: 'The Dwemer\'s Bone', stages: [10, 15, 20, 30, 40, 50, 55, 60, 70, 80, 90, 100, 110], branches: [60, 70, 110], unwritten: [10], choices: [[20, 30]], slips: [50, 55] };

test('finding 2294: who was not seen was not seen', async (t) => {
  const w = await questWorld(t, {}, { tables: { 'phase-quests.json': { [Q]: ROW }, 'phase-ref-effects.json': { targets: {}, stages: {} } }, config: { sharing: { partyQuestCredit: true }, limits: { harness: true, loginPerMinPerIp: 240 } } });
  const at: Record<string, Awaited<ReturnType<typeof w.join>>> = {};
  const say = async (n: string, index: number): Promise<void> => { at[n]!.c.sendEvent('JournalEntry', { questId: Q, index }); await settle(250); };
  const stage = (n: string): number | undefined => w.server.playerStore.getCached(at[n]!.charId)?.journal?.[Q];
  for (const n of ['clumsy', 'hidden', 'done', 'beside', 'later', 'stranger']) { at[n] = await w.join(n); await say(n, 15); await say(n, 20); }
  for (const p of w.server.roster.inWorld()) p.lastActivityAt = Date.now(); // at the keyboard: nobody away gets a friend's step
  await say('done', 40); // before they walk together
  await w.party(at['clumsy']!, at['hidden']!); await w.party(at['clumsy']!, at['done']!); await w.party(at['clumsy']!, at['beside']!);
  await say('clumsy', 50);
  await say('beside', 50); // unhidden too: the chest's script on their own page says so
  assert.equal(stage('beside'), 50, 'whoever is seen is seen');
  await w.party(at['clumsy']!, at['later']!); // comes when Jeanne is already scolding
  await say('clumsy', 55);
  assert.deepEqual([stage('later'), stage('beside')], [20, 50], 'her words were not for them');
  await say('beside', 55); // she turns to them next
  assert.equal(stage('beside'), 55);
  assert.deepEqual(['clumsy', 'hidden', 'done', 'stranger'].map(stage), [55, 20, 40, 20], 'only the one Jeanne saw');
  await say('hidden', 40); await say('hidden', 60);
  // Credit goes round as ever: the reward is for the whole party, and who was seen is taken along (1851).
  assert.deepEqual(['hidden', 'done', 'later', 'clumsy', 'beside', 'stranger'].map(stage), [60, 60, 60, 60, 60, 20], 'the party has its reward');
});
