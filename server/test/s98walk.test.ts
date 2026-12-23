// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2566: s98's walk (S98_WALK) is red when the browser goes silent or draws nothing, and does not pass when nobody walked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const S98 = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', 's98-joindiag.mjs');
const skip = existsSync(S98) ? false : 'wasm-build/ is not in this build context';
const at = (s: number, frames: number, x: number) => ({ s, frames, x, y: 0 });

test('s98 with a walk: silence, a frozen picture and a character that stands still are each told apart from a walk', { skip }, async () => {
  const { walkProblems } = await import(pathToFileURL(S98).href);
  assert.deepEqual(walkProblems([at(0, 10, 0), at(4, 90, 600), at(8, 170, 600)]), [], 'walked, then stood at a wall');
  assert.deepEqual(walkProblems([at(0, 10, 0), { s: 4, silent: true }]), ['the browser stopped answering 4 s after the key went down']);
  assert.match(walkProblems([at(0, 10, 0), at(4, 90, 600), at(8, 90, 600)])[0], /no new frame between 4 and 8 s/);
  assert.match(walkProblems([at(0, 10, 0), at(4, 90, 3), at(8, 170, 3)])[0], /NOT JUDGED/);
});
