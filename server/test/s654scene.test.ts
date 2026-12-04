// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-908: s654 must look for a guard OUTSIDE. On f8a771dc (first try) A died in Arrille's
// Tradehouse to the shop's answer to the theft (Tolvise Othralen, Arrille's summoned skeleton) at
// the very moment of door:enter: the client read "-2,-9" once, the respawn "where they fell" put A
// back in the shop, and the one-reading check "the cell is not the shop" had passed, so A waited
// 120 s for an imperial guard inside, where there is none. Now the walk out counts only after 5 s
// in an exterior cell (walkedOut, _phase.mjs) and A is kept alive (keepAliveHp) -- tested here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCEN = fileURLToPath(new URL('../../wasm-build/mp-scenarios', import.meta.url));
const S654 = join(SCEN, 's654-arrest-files-stolen-goods.mjs');
const skip = existsSync(S654) ? false : 'wasm-build/ is not in this build context';
const SHOP = "seyda neen, arrille's tradehouse";

type Sample = { t: number; cell: string };
const walkedOut = async () => (await import(pathToFileURL(join(SCEN, '_phase.mjs')).href)).walkedOut as
  (s: Sample[], from: string, o?: { settleMs?: number; exterior?: boolean }) => boolean;
const run = (cells: string[], step = 500): Sample[] => cells.map((cell, i) => ({ t: i * step, cell }));

test('OT3-908: walkedOut: the f8a771dc bounce (shop, -2,-9 once, shop) is not a walk out', { skip }, async () => {
  const wo = await walkedOut();
  // The old check passed on the second reading.
  assert.equal(wo(run([SHOP, '-2,-9', SHOP, SHOP, SHOP, SHOP, SHOP, SHOP, SHOP, SHOP, SHOP, SHOP, SHOP]), SHOP), false);
  // Out, but not for 5 s yet.
  assert.equal(wo(run([SHOP, '-2,-9', '-2,-9', '-2,-9']), SHOP), false);
  // Out, back in, out again: only the trailing run counts.
  assert.equal(wo(run([SHOP, ...Array(12).fill('-2,-9'), SHOP, '-2,-9', '-2,-9']), SHOP), false);
  // Nothing read yet, or an empty reading in the middle of a load.
  assert.equal(wo([], SHOP), false);
  assert.equal(wo(run([SHOP, '-2,-9', '', ...Array(4).fill('-2,-9')], 1000), SHOP), false);
});

test('OT3-908: walkedOut: 5 s straight in an exterior cell is a walk out; another interior is not', { skip }, async () => {
  const wo = await walkedOut();
  assert.equal(wo(run([SHOP, ...Array(11).fill('-2,-9')]), SHOP), true);
  // Case: the key is lowercase, a caller's constant may not be.
  assert.equal(wo(run([SHOP, ...Array(11).fill('-2,-9')]), "Seyda Neen, Arrille's Tradehouse"), true);
  // A door into another interior is not "outside to the guards" ...
  assert.equal(wo(run([SHOP, ...Array(11).fill('seyda neen, census and excise office')]), SHOP), false);
  // ... unless the caller asks only for "not here".
  assert.equal(wo(run([SHOP, ...Array(11).fill('seyda neen, census and excise office')]), SHOP, { exterior: false }), true);
  assert.equal(wo(run([SHOP, '-2,-9', '-3,-9', '-3,-9'], 2500), SHOP), true);
});

test('OT3-908: s654 keeps A alive and waits for a settled walk out before looking for a guard', { skip }, () => {
  const src = readFileSync(S654, 'utf8');
  srcMatch(src, /walkedOut\(/, 's654 uses walkedOut');
  srcMatch(src, /keepAliveHp\(/, 's654 refills A (keepAliveHp)');
  // The one-reading check is gone.
  srcNoMatch(src, /waitFor\(`String\(window\.omw\.state\.cell\|\|""\) !== /);
  // The guard is looked for only after the walk out is asserted.
  const outAt = src.indexOf('assert.ok(out,');
  const guardAt = src.indexOf('is near`');
  assert.ok(outAt > 0 && guardAt > outAt, 'the guard wait follows the walk-out assertion');
  // What s654 asserts is unchanged.
  for (const s of ['world.confiscated_refused', 'world.confiscated', 'A still holds every stolen', 'A served the sentence']) {
    assert.ok(src.includes(s), `s654 still checks: ${s}`);
  }
});
