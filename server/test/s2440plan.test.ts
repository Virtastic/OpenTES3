// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2440 (OT3-3612) against the retail master, without a browser: her script does nothing in a menu, raises her after the first and the
// second death and counts three, she stands where the two are put, and only the six spriggans do anything of the kind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { code, dist, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2440'), gone = skipWithout(file);

test('s2440: on the managed peer, longer down than the server waits before it raises her, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!);
  assert.equal(m['managedPeer'], true);
  assert.ok(Number(m['timeoutMs']) <= 720_000);
  assert.ok(Number(m['DOWN_MS']) > 15_000, "the server's own rescue comes after 15 s");
  srcMatch(journeyText(), journeyRow('s2440'), 'JOURNEY.md has the s2440 row');
});

test('s2440: her script stands still in a menu and counts three deaths, and she stands beside the two', { skip: retailSkip(file) }, async () => {
  const { db } = await retail();
  const m = await scenarioExports(file!) as unknown as { HER: { id: string; at: { x: number; y: number; z: number } }; GROVE: string };
  const text = code(scriptOn(db, m.HER.id).text);
  srcMatch(text, /if \( ?MenuMode ?== ?1 ?\)\s*return[\s\S]*ondeath ?== ?1/i);
  assert.equal(text.match(/^\s*resurrect\s*$/gim)?.length, 2, 'she raises herself twice');
  srcMatch(text, /set deathvar to 3/i);
  const at = placesOf(db, m.HER.id);
  assert.equal(at.length, 1);
  assert.equal(at[0]!.cell, m.GROVE);
  assert.ok(dist(at[0]!.pos!, m.HER.at) < 300, `she is ${dist(at[0]!.pos!, m.HER.at)} away`);
});
