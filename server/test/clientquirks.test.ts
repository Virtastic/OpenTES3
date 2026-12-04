// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1091: the game data's own warnings, said by every client on every boot (live 2026-12-01:
// fallingScript line 46, lookoutScript line 41, the Example Suite's first-person bones), ride at
// debug; every other client line keeps the level its text gives it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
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
  // OT3-1063 pass 11 (release 3c, 2026-12-01): Bloodmoon's banner script, and the ?nomw demo's weather.
  '[14:29:37.428 I] Warning: OutsideBanner line 38, column 6 (endif): endif without matching if/elseif',
  "[09:19:57.844 E] Failed to load 'meshes/ashcloud.nif': Resource 'meshes/ashcloud.nif' not found, using marker_error instead",
  "[09:19:57.860 E] Failed to load 'meshes/blightcloud.nif': Resource 'meshes/blightcloud.nif' not found, using marker_error instead",
  "[09:19:57.863 E] Failed to load 'meshes/snow.nif': Resource 'meshes/snow.nif' not found, using marker_error instead",
  "[09:19:57.863 E] Failed to load 'meshes/blizzard.nif': Resource 'meshes/blizzard.nif' not found, using marker_error instead",
  // OT3-1063 finding 034 (release 4, 2026-12-01 12:51 UTC): the ?nomw demo's New Game asks for Morrowind's intro.
  "[13:51:54.036 E] Failed to open video: Resource 'video/new_game.webm' not found",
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
  assert.equal(clientLogLevel('[x I] Warning: OutsideBanner line 39, column 6 (endif): endif without matching if/elseif'), 'warn', 'another line of the banner');
  assert.equal(clientLogLevel("[09:19:57.844 E] Failed to load 'meshes/r/xguard.nif': Resource 'meshes/r/xguard.nif' not found, using marker_error instead"), 'error', 'a mesh that is not the demo weather');
  assert.equal(clientLogLevel("[13:51:54.036 E] Failed to open video: Resource 'video/mw_logo.webm' not found"), 'error', 'another video');
  assert.equal(clientLogLevel("[13:51:54.036 E] Failed to open video: Resource 'video/new_game.webm' not found, and more"), 'error', 'the line matched whole');
});

// OT3-1063 finding 029: the engine's E and W tags are its own level. Live on release 3c every
// client logged finding 026's broken technique at info (no "error" in its words).
test('OT3-1063: a line the engine tagged E is an error, W a warning, whatever its words', () => {
  assert.equal(clientLogLevel("[14:05:26.723 E] Failed parsing technique 'edgeaa' Line 1 Col 0. unexpected token </>"), 'error');
  assert.equal(clientLogLevel('[14:05:26.723 W] Shader compile took long'), 'warn');
  assert.equal(clientLogLevel('[14:05:18.879 I] Adding data directory ./resources/vfs'), 'info', 'an I line stays info');
  assert.equal(clientLogLevel('[14:05:18.879 D] Loading a cell'), 'info', 'a D line stays as its words say');
  assert.equal(clientLogLevel('Failed parsing technique without a tag'), 'info', 'no tag: the words decide, as before');
});

test('OT3-1091: /clientlog takes its level from clientLogLevel', () => {
  const src = readFileSync(join(process.cwd(), 'src', 'net', 'http.ts'), 'utf8');
  srcMatch(src, /const level = clientLogLevel\(text\);/);
});

// OT3-1497: live 2026-12-03, iOS Chrome's injected script and a boot download the page recovers from.
test('OT3-1497: __gCrWeb page errors at debug, a handled boot network rejection at warn', () => {
  assert.equal(clientLogLevel("window error: ReferenceError: Can't find variable: __gCrWeb"), 'debug');
  assert.equal(clientLogLevel('unhandled rejection: network error'), 'warn');
  assert.equal(clientLogLevel('unhandled rejection: Failed to fetch'), 'warn');
  assert.equal(clientLogLevel("window error: ReferenceError: Can't find variable: omwThing"), 'error', 'our own page error');
  assert.equal(clientLogLevel('unhandled rejection: boom'), 'info', 'another rejection keeps its words');
  const html = join(import.meta.dirname, '..', '..', 'play', 'index.html');
  try {
    const s = readFileSync(html, 'utf8');
    srcMatch(s, /if \(\/__gCrWeb\/\.test\(String\(e\.message\)\)\) return;/);
    srcMatch(s, /append\('unhandled rejection: '\+__rj, __netBoot \? 'warn' : 'err'\);/);
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
});
