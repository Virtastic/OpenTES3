// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2123 (findings 1271, 1272, 1273) against the retail masters, without a browser: Hroldar stands where the run looks for him,
// comes at CO_9a 10, speaks the greeting it waits for, and his death writes 80 for who has the note.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, code, dist, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2123'), gone = skipWithout(file);
const skip = gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail Tribunal.esm + Bloodmoon.esm');

test('s2123: on the managed peer, under a quarter of an hour, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!);
  assert.equal(m['managedPeer'], true);
  assert.ok(Number(m['timeoutMs']) <= 900_000);
  srcMatch(journeyText(), journeyRow('s2123'), 'JOURNEY.md has the s2123 row');
});

test('s2123: Hroldar, his greeting, his death and the places', { skip }, async () => {
  const { db } = await retail();
  const m = await scenarioExports(file!) as { HROLDAR: string; GREETS: string; SHRINE: string; FORT: string; VIA: Record<'in' | 'out', string>; AT: Record<'a' | 'b' | 'shrine', { x: number; y: number; z: number }> };
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string | null; result?: string } };
  const said = f.answer(f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x))), { npc: m.HROLDAR, topic: 'greeting', cell: m.FORT, state: { journal: { co_9a: 10 } } });
  assert.equal(said.info, m.GREETS);
  srcMatch(code(said.result!), /Journal CO_9a 20/i);
  const s = code(scriptOn(db, m.HROLDAR).text);
  srcMatch(s, /GetJournalIndex "CO_9a" == 10 \)\s*Enable/i);
  srcMatch(s, /OnDeath == 1 \)\s*if \( GetJournalIndex "CO_9a" >= 70 \)\s*Journal CO_9a 80/i);
  const [home, ...more] = placesOf(db, m.HROLDAR);
  assert.equal(more.length, 0);
  assert.equal(home!.cell, m.FORT);
  for (const k of ['a', 'b'] as const) assert.ok(dist(home!.pos!, m.AT[k]) < 600, `${k} beside him`);
  assert.ok(placesOf(db, m.VIA.in).some((p) => p.cell === m.SHRINE.toLowerCase() && dist(p.pos!, m.AT.shrine) < 300));
});
