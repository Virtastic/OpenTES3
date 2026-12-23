// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2371: WHO WAS SEEN KILLING, AND WHO ONLY STOOD THERE. Two friends with one writ. The target's script writes 80 for the
// one with a murder on their head and 90 for the one without, and party credit moved the first to the second's 90: the guard
// outside honours a writ at exactly 80 or 100, so the killer paid 1000 gold for an honourable murder. Retail data, the server's own
// credit code. Skipped without the retail ESMs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';

/* eslint-disable @typescript-eslint/no-explicit-any */
test('finding 2371: the killer of a writ keeps the stage a guard honours, whatever the friend beside them writes', { skip: storySkip() }, async (t) => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any;
  const { scan } = await import('../tools/scan-quests.mjs' as string) as any;
  const got = scan(defaultContentList(MW!)), tables = buildEffectTables(got.refEffects as never, got.quests as never);
  const writs = Object.entries(got.quests as Record<string, { alternatives?: [number, number][] }>).filter(([q, r]) => q.toLowerCase().startsWith('mt_writ') && r.alternatives);
  assert.ok(writs.length >= 16, `${writs.length} writs`);
  const pair = (q: string, killer: number, friend: number) => {
    const s = creditServer(['killer', 'friend'], tables);
    s.setJournal('killer', q, killer); s.setJournal('friend', q, friend);
    return s;
  };
  for (const [id, row] of writs) {
    const q = id.toLowerCase(), arms = [...new Set(row.alternatives!.flat())].sort((a, b) => a - b), two = arms.length === 4;
    assert.deepEqual(arms, two ? [75, 80, 85, 90] : [80, 90], `${q}: the stages the rule names`);
    // The killer's own 80 reaches both; the friend's page then says 90 for itself.
    let s = pair(q, two ? 75 : 10, two ? 85 : 10);
    s.write('killer', q, 80);
    assert.equal(s.write('friend', q, 90).killer!.stage, 80, `${q}: the killer stays where the guard honours the writ`);
    // Each is paid for their own.
    const paid = q === 'mt_writoran' ? 100 : 110;
    s.write('friend', q, paid);
    if (paid === 110) assert.equal(s.stageOf('killer', q), 80, `${q}: nor is it settled over their head`);
    assert.equal(s.write('killer', q, 100).killer!.stage, 100, `${q}: and the killer reports it`);
    // Paid already: nothing the friend says afterwards moves them.
    for (const later of [90, 110]) { s.write('friend', q, later); assert.equal(s.stageOf('killer', q), 100, `${q}: paid stays paid (${later})`); }
    // The other way round: the friend's page is the first to speak. The simulator has told of the crime by then.
    s = pair(q, 10, 10);
    s.crime('killer', 1000);
    assert.equal(s.write('friend', q, 90).killer!.stage, 10, `${q}: the killer's own page has yet to say it`);
    assert.equal(s.write('killer', q, 80).killer!.stage, 80, `${q}: and says it`);
    assert.equal(s.stageOf('friend', q), 90, `${q}: the friend is where they were`);
    // The killer's 80 comes first and moves the friend; the friend's own script then says 90, and both are paid.
    s = pair(q, 10, 10);
    s.crime('killer', 1000);
    assert.equal(s.write('killer', q, 80).friend!.stage, 80, `${q}: the friend is helped along`);
    s.write('friend', q, 90);
    assert.deepEqual([s.stageOf('killer', q), s.stageOf('friend', q)], [80, 90], `${q}: each at their own`);
    // Both seen, and nobody seen.
    s = pair(q, 10, 10);
    s.crime('killer', 1000); s.crime('friend', 1000);
    s.write('killer', q, 80); s.write('friend', q, 80);
    assert.deepEqual([s.stageOf('killer', q), s.stageOf('friend', q)], [80, 80], `${q}: both seen`);
    assert.equal(s.write('friend', q, 100).killer!.stage, 100, `${q}: a friend's 100 is a stage the guard honours too`);
    s = pair(q, 10, 10);
    assert.equal(s.write('killer', q, 90).friend!.stage, 90, `${q}: nobody seen`);
    if (!two) continue;
    // One of two is dead. At 85 the script's 80 for the second would be a step back: the journal keeps the higher.
    s = pair(q, 10, 10);
    s.write('killer', q, 75);
    assert.equal(s.write('friend', q, 85).killer!.stage, 75, `${q}: after the first of the two`);
    assert.equal(s.write('killer', q, 80).killer!.stage, 80, `${q}: and the second`);
    // Who has no crime is helped along as before.
    s = pair(q, 10, 85);
    assert.equal(s.write('killer', q, 90).friend!.stage, 90, `${q}: two who were not seen`);
  }
  t.diagnostic(`${writs.length} writs`);
});
