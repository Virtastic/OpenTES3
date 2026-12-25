// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2684: two Redoran friends bring Varvur Sarethi home. His father raises the one who speaks first by a rank and gives
// 5 with the House; the other was credited the ending without either, and past it the line is gone. On the retail files, through the
// server's own credit code. Skipped without the retail ESMs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';

/* eslint-disable @typescript-eslint/no-explicit-any */
test('finding 2684: an ending that thanks one with a rank and another with a word is each friend\'s own', { skip: storySkip() }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any;
  const { scan } = await import('../tools/scan-quests.mjs' as string) as any;
  const t = scan(defaultContentList(MW!)), tables = buildEffectTables(t.refEffects as never, t.quests as never);
  const friend = (q: string, from: number, to: number): number | undefined => {
    const s = creditServer(['w', 'f'], tables);
    s.setJournal('w', q, from); s.setJournal('f', q, from);
    return s.write('w', q, to).f!.stage;
  };
  assert.equal(friend('hr_rescuesarethi', 70, 100), 70, 'the friend still has Athyn Sarethi\'s own word before them');
  assert.equal(friend('hr_oldflame', 50, 110), 50, 'and Hlaren Ramoran\'s, who gives 10 with Redoran to who has not had it (1855)');
  assert.equal(friend('hr_rescuesarethi', 50, 70), 70, 'the way home is shared as before');
  assert.equal(friend('hr_oldflame', 50, 100), 100, 'and so is an ending where every line gives the same');
});
