// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1091: the game data's own warnings, said by every client on every boot (live 2026-12-01:
// fallingScript line 46, lookoutScript line 41, the Example Suite's first-person bones), ride at
// debug; every other client line keeps the level its text gives it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { clientLogLevel, knownClientQuirk } from '../src/core/clientquirks';

// Word for word from the live log.
const LIVE = [
  '[22:35:09.460 I] Warning: lookoutScript[local variables] line 41, column 37 (=): invalid operator =, treating it as ==',
  '[22:35:09.528 I] Warning: lookoutScript line 41, column 37 (=): invalid operator =, treating it as ==',
  '[22:35:09.530 I] Warning: fallingScript line 46, column 6 (endif): endif without matching if/elseif',
  "[20:54:03.182 W] Warning: addAnimSource: can't find bone 'bio01 hand l' in meshes/xbase_anim.1st.nif (referenced by meshes/xbase_anim.1st.kf)",
  "[22:34:09.568 W] Warning: addAnimSource: can't find bone 'bip01 spine1' in meshes/xbase_anim.1st.nif (referenced by meshes/xbase_anim.1st.kf)",
];

test('OT3-1091: the known content quirks are logged at debug', () => {
  for (const l of LIVE) {
    assert.equal(knownClientQuirk(l), true, l);
    assert.equal(clientLogLevel(l), 'debug', l);
  }
});

test('OT3-1091: any other warning, error or line keeps its level', () => {
  assert.equal(clientLogLevel('[x W] Warning: lookoutScript line 42, column 3 (=): invalid operator =, treating it as =='), 'warn', 'another line of the same script');
  assert.equal(clientLogLevel('[x W] Warning: someModScript line 41, column 37 (=): invalid operator =, treating it as =='), 'warn', 'a mod script');
  assert.equal(clientLogLevel("[x W] Warning: addAnimSource: can't find bone 'bip01 spine1' in meshes/r/xguard.nif (referenced by meshes/xbase_anim.kf)"), 'warn', 'another mesh');
  assert.equal(clientLogLevel('[mp] Lua error: boom'), 'error');
  assert.equal(clientLogLevel('ABORT: OOM'), 'error');
  assert.equal(clientLogLevel('an ordinary line'), 'info');
  assert.equal(clientLogLevel("[E] Failed to load 'meshes/ashcloud.nif': not found, using marker_error instead"), 'info');
});

test('OT3-1091: /clientlog takes its level from clientLogLevel', () => {
  const src = readFileSync(join(process.cwd(), 'src', 'net', 'http.ts'), 'utf8');
  assert.match(src, /const level = clientLogLevel\(text\);/);
});
