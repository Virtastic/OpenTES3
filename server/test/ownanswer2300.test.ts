// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2300: TWO FRIENDS WHO ANSWER DIFFERENTLY. One tells Danso Indules whose goblet it is (TG_SS_ChurchPolice 60)
// or loses the riddles to Salyn Sarethi (IL_Courtesy 70), and party credit put the friend there too: their own quest, with its
// book, its ring or its standing, was closed by an answer they never gave. Finding 1851's list had only part of these.
// On the retail files, through the server's own credit code. Skipped without the retail ESMs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';

/* eslint-disable @typescript-eslint/no-explicit-any */
test('finding 2300: the answer of one of two friends does not close the quest of the other', { skip: storySkip() }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any;
  const { scan } = await import('../tools/scan-quests.mjs' as string) as any;
  const t = scan(defaultContentList(MW!)), tables = buildEffectTables(t.refEffects as never, t.quests as never);
  // quest, where both stand, the writer's answer, the friend's own road from there, and what that road brings the friend.
  for (const [q, at, answer, road] of [
    ['tg_ss_churchpolice', 10, 60, [55, 100]], ['tg_ss_churchpolice', 10, 60, [50, 100]],
    ['il_courtesy', 10, 70, [50, 100]],
    ['hr_clearsarethi', 95, 110, [100, 110]],
    ['tt_maargan', 60, 110, [100, 110]],
    ['ic27_oracle_a', 10, 50, [40]], ['ic27_oracle_a', 10, 50, [45]], // the friend was sent by Lalatia, the writer was not
  ] as [string, number, number, number[]][]) {
    const s = creditServer(['w', 'f'], tables);
    s.setJournal('w', q, at); s.setJournal('f', q, at);
    assert.equal(s.write('w', q, answer).f!.stage, at, `${q}: the writer goes ${at} -> ${answer}, the friend stays at ${at}`);
    for (const i of road) assert.equal(s.write('f', q, i).f?.stage ?? i, i, `${q} ${i}`);
  }
  // Together as before: the right answers, and the reports after them.
  for (const [q, at, to] of [['tg_ss_churchpolice', 10, 55], ['tg_ss_churchpolice', 55, 100], ['il_courtesy', 10, 50], ['il_courtesy', 50, 100],
    ['hr_clearsarethi', 95, 100], ['tt_maargan', 60, 100], ['ic27_oracle_a', 10, 40]] as const) {
    const s = creditServer(['w', 'f'], tables);
    s.setJournal('w', q, at); s.setJournal('f', q, at);
    assert.equal(s.write('w', q, to).f!.stage, to, `${q}: ${at} -> ${to} is shared`);
  }

  // Whoever says no says it for themselves: the friend is still asked, and their yes does not talk the other round.
  const { REFUSED_STAGES } = await import('../tools/scan-quests.mjs' as string) as any, seen: string[] = [];
  for (const [q, at, no, yes] of [['da_mephala', 10, 30, 40], ['eb_actor', 20, 35, 30], ['eb_bone', 15, 30, 20], ['eb_deadmen', 20, 40, 30], ['eb_invisible', 20, 40, 30],
    ['eb_pest', 20, 26, 25], ['eb_unrequited', 10, 30, 20], ['ms_apologies', 1, 7, 5], ['mv_bountyhunter', 20, 40, 30], ['mv_lostring', 10, 30, 20],
    ['mv_richpilgrim', 10, 30, 20], ['mv_traderabandoned', 10, 30, 20], ['mv_wanderingpilgrim', 20, 40, 30],
    ['mv_runawayslave', 20, 36, 30], ['mv_monsterdisease', 30, 48, 40], ['ms_adulterer', 10, 100, 20], ['ms_barbarianbook', 10, 100, 20]] as const) {
    seen.push(`${q} ${no}`);
    const s = creditServer(['w', 'f'], tables);
    s.setJournal('w', q, at); s.setJournal('f', q, at);
    assert.equal(s.write('w', q, no).f!.stage, at, `${q}: the no of the one is not the friend's`);
    const got = s.write('f', q, yes);
    assert.deepEqual([got.f!.stage, got.w!.stage], [yes, no], `${q}: the friend says yes, the no stays`);
    const both = creditServer(['w', 'f'], tables);
    both.setJournal('w', q, at); both.setJournal('f', q, at);
    assert.equal(both.write('w', q, yes).f!.stage, yes, `${q}: a yes is for both, as before`);
  }
  assert.deepEqual(seen, Object.entries<number[]>(REFUSED_STAGES).flatMap(([q, l]) => l.map((i) => `${q} ${i}`)), 'every refusal of the list is held to this');
});
