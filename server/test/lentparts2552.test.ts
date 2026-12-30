// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2552: THEY HAD NOTHING TO SAY AND EVERYTHING TO DO. With [rules] partyTarget = "story" (finding 2270) the leader's room is the friend's
// while somebody stands there with the friend's next word. The five Nords of CO_13a only take their arms, Ignatius's robots only have to fall: they were left out,
// and the friend stood among the leader's dead. story-parts.json names them (tools/scan-quests.mjs storyParts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { groupWorld, settle, until, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const KEY = 'c:50:1', FAR = '6,6';
const REFS = { [CELL]: { 'c:50:0': { id: 'nord', stages: ['raid:10'], ops: ['disable', 'enable'] } } };
const TABLES = { 'story-talk.json': {}, 'story-kills.json': {}, 'story-parts.json': { Nord: [['Raid', 20, 25]] } };
const seen = (w: GroupWorld, f: Friend): string | undefined => w.server.partyPhase.worldOf(f.me, CELL);
const quest = async (w: GroupWorld, f: Friend, index: number): Promise<void> => {
  f.c.sendEvent('JournalEntry', { questId: 'raid', index });
  await until(() => w.server.playerStore.getCached(f.charId)?.journal?.['raid'] === index, `${f.name} ${index}`);
};
const pair = async (t: Parameters<typeof groupWorld>[0], partyTarget: string | undefined, index: number) => {
  const w = await groupWorld(t, partyTarget ? { rules: { partyTarget } } : {}, REFS, TABLES), lead = await w.join('Lead'), friend = await w.join('Friend');
  assert.equal(w.server.phaseFacts.set(lead.charId, CELL, KEY, { t: 'dead' }), true);
  await quest(w, friend, index);
  w.party(lead, friend);
  return { w, lead, friend };
};

test('2552: "story": the room is the friend\'s while he has something to do for the friend there, and the leader\'s again when they go', async (t) => {
  const { w, lead, friend } = await pair(t, 'story', 20);
  await until(() => seen(w, lead) === friend.charId && seen(w, friend) === friend.charId, 'both in the friend\'s world');
  await w.walk(friend, FAR);
  await until(() => seen(w, lead) === lead.charId, 'the leader\'s own world');
});

test('2552: not before his turn, nor after it, nor with the switch off', async (t) => {
  for (const [rule, index] of [['story', 10], ['story', 30], [undefined, 20], ['needed', 20]] as const) {
    const { w, lead, friend } = await pair(t, rule, index);
    await settle(2500);
    assert.deepEqual([seen(w, lead), seen(w, friend)], [lead.charId, lead.charId], `${rule ?? 'unset'} ${index}`);
  }
});

const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(d, f))));
test('2552: the retail files: the four plans that stopped beside a leader who had finished', { skip: mw ? false : 'no retail esms' }, async () => {
  // @ts-ignore -- plain .mjs tools, no types
  const { scan } = await import('../tools/scan-quests.mjs');
  const parts = scan(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(mw!, f))).parts as Record<string, [string, number, number][]>;
  const at = (who: string, quest: string, stage: number): boolean => (parts[who] ?? []).some(([q, lo, hi]) => q === quest && stage >= lo && stage <= hi);
  for (const nord of ['alfbrand', 'audmund', 'bryngrim', 'ormvard', 'valgeir']) assert.equal(at(nord, 'co_13a', 20), true, nord);
  for (const bot of ['centurion_spider_bbot3', 'centurion_steam_bbot4', 'centurion_sphere_bbot5', 'centurion_sphere_bbot6', 'centurion_spider_bbot7', 'centurion_steam_bbot8']) assert.equal(at(bot, 'ms_battlebots2', 1), true, bot);
  for (const tracker of ['skaal_tracker', 'skaal_tracker2', 'skaal_tracker3']) assert.deepEqual([at(tracker, 'bm_bearhunt2', 10), at(tracker, 'bm_bearhunt2', 30)], [true, false], tracker);
  assert.deepEqual([at('tirvel balen', 'co_9a', 40), at('tirvel balen', 'co_9a', 60)], [true, false], 'she follows until the wolves have her');
  assert.ok(Object.keys(parts).length < 120, `few, or a leader\'s rooms are hardly ever the leader\'s: ${Object.keys(parts).length}`);
});
