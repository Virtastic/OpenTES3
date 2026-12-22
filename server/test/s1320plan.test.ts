// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1163: s1320's kill step must not depend on which mudcrab stands nearest A. Release 7c's proof
// runs (0a770f4b, twice) failed "A could not kill net 12": Seyda Neen's placed crab (1:341046)
// aggroed A and ran up to it, A's probe row (the record's body nearest A) was that crab, and the
// kill loop only waited for the row to become the spawn, so no blow went out. Pins, without a
// browser, that A stands beside the spawn when its row is another body and strikes it by net id.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { shape, skipUnless } from './tmaplan';

const FILE = 's1320-friend-sees-the-kill.mjs';

/** The kill step's source: from its comment to the "could not kill" throw. */
function killStep(s: string): string {
  const from = s.indexOf('// A kills it in -2,-9');
  const to = s.indexOf('throw new Error(`A could not kill', from);
  assert.ok(from >= 0 && to > from, 'the kill step is found');
  return s.slice(from, to);
}

test('s1320: A kills the spawn by its net id, never "A\'s nearest mudcrab"', { skip: skipUnless(FILE) }, () => {
  const k = killStep(shape(FILE));
  srcMatch(k, /a\.cmd\(`hitnet:\$\{x\.id\}:100`\)/, 'the killing blow names the spawn');
  srcNoMatch(k, /hitn:\$\{CRAB\}/, 'no blow at whichever mudcrab is nearest A');
});

test('s1320: when A\'s nearest mudcrab is another body, A stands beside the spawn instead of waiting', { skip: skipUnless(FILE) }, () => {
  const k = killStep(shape(FILE));
  srcNoMatch(k, /if \(!\(r && String\(r\.net\) === x\.id\)\) \{ await ctx\.sleep\(\d+\); continue; \}/, 'no wait-only branch');
  srcMatch(k, /await snap\(a, \{/, 'A snaps beside the spawn');
  srcMatch(k, /\.last\[key\]/, 'at the spawn\'s newest pose');
});
