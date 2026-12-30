// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1851: A FRIEND'S MISTAKE WAS MINE TOO. Two friends under the vow of silence: one speaks to somebody
// (TT_SanctusShrine 70) and the other's vow was broken with it, even when theirs had already been lifted at the shrine (50).
// The same for Azura's wager, Balyn's poison, the helm at Neminda's and the rest of SLIP_STAGES. On the retail files, through
// the server's own credit code. Skipped without the retail ESMs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';
import { creditServer } from './creditserver';
import { buildEffectTables, sharedEffect } from '../src/phase/effectcheck';

/* eslint-disable @typescript-eslint/no-explicit-any */
const low = (s: unknown): string => String(s ?? '').toLowerCase();

test('finding 1851: what one of two friends does wrong is not credited to the other', { skip: storySkip() }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any;
  const { scan, SLIP_STAGES } = await import('../tools/scan-quests.mjs' as string) as any;
  const t = scan(defaultContentList(MW!)), tables = buildEffectTables(t.refEffects as never, t.quests as never);
  /** The friend's stage after the writer, at `from`, writes `to`. */
  const friend = (q: string, have: number, from: number, to: number): number | undefined => {
    const s = creditServer(['w', 'f'], tables);
    s.setJournal('w', q, from); s.setJournal('f', q, have);
    return s.write('w', q, to).f!.stage;
  };
  for (const [q, have, from, to] of [
    ['tt_sanctusshrine', 20, 20, 70], // both under the vow
    ['tt_sanctusshrine', 50, 20, 70], // mine is over: I have been to the shrine
    ['da_azura', 10, 10, 25], ['da_azura', 20, 20, 25],
    ['da_mephala', 40, 40, 55], ['da_mephala', 50, 50, 55], ['da_mephala', 50, 50, 57],
    ['da_mehrunes', 10, 10, 25],
    ['eb_express', 10, 10, 30], ['hh_disguisedarmor', 10, 10, 150], ['hh_ashlanderebony', 30, 30, 200],
    ['hr_honorchallenge', 70, 70, 200], ['ht_monopoly', 32, 32, 200], ['ms_adulterer', 20, 20, 110],
    ['co_6', 40, 40, 100], ['co_12a', 30, 30, 150],
    ['eb_bone', 20, 20, 50], ['eb_bone', 40, 20, 50], ['eb_bone', 40, 50, 55], ['eb_bone', 20, 50, 70], ['eb_bone', 40, 50, 70], ['eb_bone', 60, 50, 70], // finding 2294: Jeanne saw the writer; at 40 the friend's bone is in her chest
    ['ms_estatesale', 20, 20, 25], // finding 2294: the writer's lie to the widow
    ['tg_ss_generosity2', 10, 10, 30], // finding 2581: the deed given back to Velanda Omani
    ['tg_ss_generosity1', 10, 10, 30], ['tg_ss_yngling', 10, 10, 50], // finding 2586: the locket to Bolvyn Venim, the ledger to Yngling
    ['a1_6_addhiranirrinformant', 12, 12, 53], ['a1_6_addhiranirrinformant', 30, 12, 53], ['a1_6_addhiranirrinformant', 45, 12, 53], // and her place told to the agent
    ['mg_spycatch', 10, 10, 110], ['mg_spycatch', 80, 80, 110], // finding 1857: the writer lied to Trebonius about Ranis
  ] as const) assert.equal(friend(q, have, from, to), have, `${q}: the writer goes ${from} -> ${to}, the friend stays at ${have}`);

  // Finding 1853: either of two people died, in the writer's world. Finding 505's list knew only endings with one name in every line.
  for (const [q, have, to] of [['fg_dissaplamine', 40, 110], ['fg_dissaplamine', 70, 110], ['il_smuggler', 10, 200]] as const)
    assert.equal(friend(q, have, have, to), have, `${q}: the writer's ${to} is not the friend's at ${have}`);

  // Finding 1855: Trebonius's word to who has finished gives nothing, and took the 20 from everybody.
  const s55 = creditServer(['w', 'f'], tables);
  s55.setJournal('w', 'mg_killtelvanni', 10); s55.setJournal('f', 'mg_killtelvanni', 10);
  const got = s55.write('w', 'mg_killtelvanni', 100).f!;
  assert.deepEqual([got.stage, got.rep['mages guild']], [100, 20], 'the standing goes with the stage');

  // Finding 1857: nor is Ranis taken from the friend beside the liar: she waits for their word and has their other work.
  const ranis = (stage: number): boolean => sharedEffect(tables, 'disable', 'ranis athrys', { mg_spycatch: 80 }, { mg_spycatch: stage });
  assert.deepEqual([ranis(80), ranis(110)], [false, false], 'before the line has written its stage, and after');

  // What is done right is shared as before, over the mistake too.
  for (const [q, have, from, to] of [
    ['tt_sanctusshrine', 20, 20, 50], ['tt_sanctusshrine', 50, 50, 100], ['da_azura', 10, 10, 20], ['da_azura', 20, 20, 30],
    ['da_mephala', 40, 40, 50], ['da_mephala', 50, 50, 60], ['hh_disguisedarmor', 50, 50, 100], ['ms_adulterer', 20, 20, 30],
    ['mg_spycatch', 10, 10, 80], ['mg_spycatch', 80, 80, 100],
    ['tg_ss_generosity2', 10, 10, 50], ['tg_ss_generosity2', 10, 10, 55], ['tg_ss_generosity2', 50, 50, 100],
    ['tg_ss_generosity1', 10, 10, 50], ['tg_ss_generosity1', 10, 10, 55], ['tg_ss_generosity1', 50, 50, 100],
    ['a1_6_addhiranirrinformant', 12, 12, 15], ['a1_6_addhiranirrinformant', 15, 15, 30], ['a1_6_addhiranirrinformant', 30, 30, 45],
  ] as const) assert.equal(friend(q, have, from, to), to, `${q}: the writer goes ${from} -> ${to}, and so does the friend`);

  // And the two go on together: the friend finishes, and who went wrong is taken along unless their own quest has ended.
  for (const [q, from, slip, road, end] of [
    ['tt_sanctusshrine', 20, 70, [50, 100], 100], ['da_azura', 20, 25, [30], 30], ['da_mephala', 40, 55, [50, 60], 60], ['da_mehrunes', 10, 25, [20, 30, 40], 40],
    ['eb_express', 10, 30, [20, 40, 50], 50], ['ms_adulterer', 20, 110, [30, 150], 150],
    ['hh_disguisedarmor', 10, 150, [50, 100], 150], ['hh_ashlanderebony', 30, 200, [50, 100], 200], ['hr_honorchallenge', 70, 200, [100], 200],
    ['ht_monopoly', 32, 200, [100], 200], ['co_6', 40, 100, [50, 60, 65, 70, 80], 100], ['co_12a', 30, 150, [40, 50], 150], ['mg_spycatch', 80, 110, [100], 110],
    ['eb_bone', 20, 50, [40, 60], 60],
  ] as [string, number, number, number[], number][]) {
    const s = creditServer(['bad', 'good'], tables);
    s.setJournal('bad', q, from); s.setJournal('good', q, from);
    assert.equal(s.write('bad', q, slip).good!.stage, from, `${q}: not the friend's`);
    let last: number | undefined;
    for (const i of road) last = s.write('good', q, i).bad!.stage;
    assert.equal(last, end, `${q}: who went wrong ends at ${end}`);
  }

  // Every one of the list is a stage of the game that something writes.
  const quests = new Map(Object.entries<any>(t.quests).map(([k, v]) => [low(k), v]));
  for (const [q, list] of Object.entries<number[]>(SLIP_STAGES)) {
    const row = quests.get(q);
    assert.deepEqual(list.filter((i) => !row?.slips?.includes(i)), [], `${q}: all of its stages are in the tables`);
    for (const i of list) assert.ok(!row.unwritten?.includes(i), `${q} ${i} has a writer`);
  }
});
