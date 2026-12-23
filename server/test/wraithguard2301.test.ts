// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2301: THE FRIEND WHO NEVER GOT WRAITHGUARD. Vivec tells anybody how to defeat Dagoth Ur (B8_MeetVivec 55) and
// offers Wraithguard below 50 only. One of two friends asks that first, and party credit put the other at 55 with them.
// On the retail files, through the server's own credit code. Skipped without the retail ESMs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';

/* eslint-disable @typescript-eslint/no-explicit-any */
test('finding 2301: a friend who has not been given Wraithguard is not taken past the offer', { skip: storySkip() }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any;
  const { scan } = await import('../tools/scan-quests.mjs' as string) as any;
  const t = scan(defaultContentList(MW!)), tables = buildEffectTables(t.refEffects as never, t.quests as never), Q = 'b8_meetvivec';
  const pair = (w: number, f: number) => { const s = creditServer(['w', 'f'], tables); s.setJournal('w', Q, w); s.setJournal('f', Q, f); return s; };
  for (const at of [30, 34, 36, 38, 40]) {
    const s = pair(at, at);
    assert.equal(s.write('w', Q, 55).f!.stage, at, `the writer goes ${at} -> 55, the friend stays at ${at}`);
    assert.equal(s.write('f', Q, 50).f!.stage, 50, 'and takes Wraithguard for themselves');
    assert.equal(s.write('f', Q, 55).f!.stage, 55);
  }
  // As before: Wraithguard is given to both, and each asks Vivec for the way themselves (50 and 55 are two endings of the quest).
  const s = pair(30, 30), got = s.write('w', Q, 50).f!;
  assert.deepEqual([got.stage, got.items.wraithguard], [50, 1]);
  assert.equal(s.write('w', Q, 55).f!.stage, 50, 'the friend has the 55 left to ask for');
});
