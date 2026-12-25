// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1856: TWO ROADS OF ONE QUEST. Party credit moves a friend forward by number, but many quests have two roads
// whose numbers run through each other: Hannat brought home (MS_Hannat 60) or dead on the way (110). A friend further along than
// the writer was moved onto the writer's road, and their own ending was gone. On the retail files, through the server's own
// credit code; the retail part is skipped without the ESMs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';

/* eslint-disable @typescript-eslint/no-explicit-any */
const friendIn = (tables: ReturnType<typeof buildEffectTables>) => (q: string, have: number, from: number, to: number): number | undefined => {
  const s = creditServer(['w', 'f'], tables);
  s.setJournal('w', q, from); s.setJournal('f', q, have);
  return s.write('w', q, to).f!.stage;
};

test('finding 1856: a friend is not moved onto another road of the quest than their own', () => {
  const row = { ms_hannat: { stages: [1, 50, 60, 70, 110], branches: [70, 110], roads: { 60: [110], x: [1], 50: 'no' } } };
  const friend = friendIn(buildEffectTables({}, row as never));
  assert.equal(friend('ms_hannat', 60, 1, 110), 60, 'they brought him home; the writer set out later and lost him');
  assert.equal(friend('ms_hannat', 60, 60, 110), 110, 'a writer who stood where they stand is on their road');
  assert.equal(friend('ms_hannat', 60, 50, 70), 70, 'the end of their own road');
});

test('finding 1856: on the retail data the friend keeps the ending their road leads to', { skip: storySkip() }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any;
  const { scan } = await import('../tools/scan-quests.mjs' as string) as any;
  const t = scan(defaultContentList(MW!)), tables = buildEffectTables(t.refEffects as never, t.quests as never);
  const now = friendIn(tables), before = friendIn({ ...tables, roadStages: new Map() });
  for (const [q, have, from, to, what] of [
    ['ms_hannat', 60, 1, 110, 'home, and dead on the way'], ['bm_missionary', 100, 60, 120, 'Mirisa safe, and dead'],
    ['mv_wanderingpilgrim', 90, 30, 110, 'at the Fields of Kummu, and dead on the way'], ['mv_richpilgrim', 95, 60, 120, 'at the Ghostgate, and too late'],
    ['mv_fakeslave', 60, 45, 90, 'Tul unmasked, and dead on the way'], ['mv_runawayslave', 97, 30, 103, 'at the mission, and at the slave market'],
    ['co_9', 50, 20, 100, 'the report in time, and too late'], ['co_1', 30, 20, 300, 'the miners safe, and dead'],
    ['co_2', 60, 50, 70, 'Hroldar killed, and beaten'], ['co_2', 70, 60, 80, 'beaten, and killed'],
    ['tr_shrinedead', 110, 30, 116, 'the shrine still to be cleansed, and never to be'], ['ms_adulterer', 130, 30, 150, 'the woman dead, and the plain report'],
    ['mv_innocentashlanders', 80, 60, 105, 'the hides refused, and brought back'], ['co_8', 50, 30, 100, 'Graring won over, and dead'],
    ['mv_victimromance', 100, 60, 105, 'whom Maurrie sends a man to, and whom a woman'],
  ] as const) {
    assert.equal(before(q, have, from, to), to, `${q} ${have}: moved without the table (${what})`);
    assert.equal(now(q, have, from, to), have, `${q}: the writer goes ${from} -> ${to}, the friend stays at ${have} (${what})`);
  }
  // The writer's road kills whom the friend's own road needs, and he is dead for the friend too: the writer's end is better than none.
  for (const [q, have, from, to] of [['co_12', 100, 20, 200], ['mv_fakeslave', 55, 45, 90]] as const) assert.equal(now(q, have, from, to), to, `${q}: nobody is left to end the friend's own road at ${have}`);
  // Who goes together still does, and who went wrong is still taken along by a friend who did not (1851).
  for (const [q, have, from, to] of [['co_2', 60, 60, 80], ['co_2', 70, 70, 90], ['co_9', 50, 50, 60], ['mv_cultistvictim', 20, 15, 35], ['ms_hannat', 60, 50, 70], ['mv_runawayslave', 97, 97, 100],
    ['eb_bone', 50, 40, 60], ['ms_adulterer', 110, 30, 150]] as const) assert.equal(now(q, have, from, to), to, `${q}: the friend at ${have} goes ${from} -> ${to} with the writer`);
  // Finding 2372: who has finished is not thrown out of the Company for a miner the writer lost, or a report the writer brought too late.
  for (const [q, have, from, to] of [['co_1', 50, 20, 300], ['co_1', 50, 10, 300], ['co_9', 60, 20, 100]] as const) {
    assert.equal(before(q, have, from, to), to, `${q} ${have}: moved without the table`);
    assert.equal(now(q, have, from, to), have, `${q}: finished at ${have}, and stays finished when the writer goes ${from} -> ${to}`);
  }
  for (const [q, have, from, to] of [['co_1', 20, 20, 300], ['co_9', 20, 20, 100], ['co_5', 70, 60, 200]] as const) assert.equal(now(q, have, from, to), to, `${q}: the friend at ${have} goes along to ${to}`);
  assert.deepEqual([t.quests.co_1.roads, t.quests.co_9.roads], [{ 30: [300], 40: [300], 50: [300] }, { 50: [100], 60: [100] }]);
  const quests = Object.entries<any>(t.quests).filter(([, r]) => r.roads);
  assert.equal(quests.length, 39, `quests with a second road: ${quests.map(([q]) => q).join(' ')}`);
  for (const [q, r] of quests) for (const [have, list] of Object.entries<number[]>(r.roads)) assert.ok(list.every((s) => s > Number(have)), `${q} ${have}`);
});
