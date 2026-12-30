// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2446 (finding 2664) without a browser: his script is deaf behind a menu and both endings hang on what it noted, and when a run is judged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { code, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const file = scenarioFile('s2446'), gone = skipWithout(file);
type M = { TORIS: string; SCRIPT: string; BOUNTY: number; unfit: (shown: boolean, mode: string, cl1: number) => string | null };
const load = async (): Promise<M> => await scenarioExports(file!) as unknown as M;

test('s2446: a JOURNEY.md row, and when a run is judged', { skip: gone }, async () => {
  srcMatch(journeyText(), journeyRow('s2446'), 'JOURNEY.md has the s2446 row');
  const m = await load();
  assert.equal(m.unfit(true, 'Interface', 0), null);
  assert.equal(m.unfit(false, 'Interface', 0), 'no menu was open (panel false, mode Interface)');
  assert.equal(m.unfit(true, 'none', 0), 'no menu was open (panel true, mode none)');
  assert.equal(m.unfit(true, 'Interface', m.BOUNTY), 'the script had 50 while the panel was open');
  assert.ok(m.BOUNTY > 0, 'a noted level differs from one never noted');
});

test('s2446: Toris Saren stands in his manor, and his script asks for the menu before the arrival', { skip: retailSkip(file) }, async () => {
  const m = await load(), { db } = await retail(), src = db.scripts.get(m.SCRIPT);
  assert.ok(src, 'the script is in the retail data');
  assert.match(code(src), /menumode[\s\S]*?return[\s\S]*cellchanged[\s\S]*?set cl1 to getpccrimelevel[\s\S]*ondeath[\s\S]*cl2 > cl1[\s\S]*mt_writsaren 80[\s\S]*mt_writsaren 90/i);
  assert.deepEqual(placesOf(db, m.TORIS).map((p) => p.cell), ['vivec, saren manor']);
});
