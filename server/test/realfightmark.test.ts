// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1001: s171's mark is a net id, its probe row a record's nearest body
// (wasm-build/mp-scenarios/_realfight.mjs markRow / selfDown). 0ed264dd's first try: the mudcrab
// net 3 in -2,-8 bit the player 22 -> 1 hp from 207 u, the player died and respawned in -2,-9,
// and the 'mudcrab' row turned into -2,-9's crab while the received stream stayed net 3's:
// "lag-tolerant gap p90 10305 u (> 64)", two bodies compared.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const LIB = join(DIR, '_realfight.mjs');
const S171 = join(DIR, 's171-real-fight.mjs');
const skip = existsSync(LIB) && existsSync(S171) ? false : 'wasm-build/ is not in this build context';

type Row = { x: number; y: number; z: number; n: number; dead: boolean; net?: number | null; id?: string; hp?: number };
interface Lib {
  markRow: (row: Row | null | undefined, netId: string | number) => Row | null;
  selfDown: (prev: string | undefined, cur: string | undefined) => boolean;
}
const load = async () => await import(pathToFileURL(LIB).href) as Lib;

test('OT3-1001: the probe row is the mark only with the mark\'s net id', { skip }, async () => {
  const { markRow } = await load();
  assert.equal(typeof markRow, 'function', '_realfight.mjs exports markRow');
  const net3 = { x: -12480, y: -58380, z: 150, n: 1, dead: false, net: 3, id: '@0x3a' };
  assert.equal(markRow(net3, '3'), net3, 'the net id as the page keys it (a string)');
  assert.equal(markRow(net3, 3), net3);
  // after the respawn: -2,-9's crab, 10100 u off net 3's received pose
  const other = { x: -15265, y: -68069, z: 80, n: 1, dead: false, net: 41, id: '@0x51' };
  assert.equal(markRow(other, '3'), null, 'another named spawn of the record');
  const placed = { x: -15265, y: -68069, z: 80, n: 1, dead: false, id: '0x10002a1' };
  assert.equal(markRow(placed, '3'), null, 'a placed body (no net id) is never a named spawn');
  assert.equal(markRow({ ...placed, net: null }, '3'), null);
  assert.equal(markRow(null, '3'), null);
  assert.equal(markRow(undefined, '3'), null);
});

test('OT3-1001: selfDown reads the 0 and the respawn\'s jump back to full, not a bite', { skip }, async () => {
  const { selfDown } = await load();
  assert.equal(typeof selfDown, 'function', '_realfight.mjs exports selfDown');
  // the 0ed264dd trace: 22 -> 1 over 64 s, then 35/35 200 ms after the 1
  assert.equal(selfDown('22/35', '21/35'), false, 'a bite');
  assert.equal(selfDown('3/35', '2/35'), false);
  assert.equal(selfDown('1/35', '35/35'), true, 'the respawn, the 0 never sampled');
  assert.equal(selfDown('1/35', '0/35'), true);
  assert.equal(selfDown(undefined, '-4/35'), true, 'below 0 on the first sample');
  assert.equal(selfDown('30/35', '35/35'), false, 'a small climb from over half');
  assert.equal(selfDown('17/35', '20/35'), false, 'a small climb from half');
  assert.equal(selfDown(undefined, '35/35'), false, 'the first sample');
  assert.equal(selfDown('35/35', undefined), false, 'no bars');
  assert.equal(selfDown('garbage', '35/35'), false);
});

test('OT3-1001: s171 samples the mark by its net id, ends the fight at a death and steps in on a mark out of reach', { skip }, () => {
  const src = readFileSync(S171, 'utf8');
  srcMatch(src, /import \{[^}]*\bmarkRow\b[^}]*\} from '\.\/_realfight\.mjs'/);
  srcMatch(src, /import \{[^}]*\bselfDown\b[^}]*\} from '\.\/_realfight\.mjs'/);
  // every fight sample: another body's row is dropped BEFORE the sample is kept
  const loop = src.slice(src.indexOf('while (Date.now() - t0 < FIGHT_MS)'));
  const drop = loop.search(/if \(s\.pr && !markRow\(s\.pr, netId\)\)[^\n]*s\.pr = null/);
  const push = loop.indexOf('samples.push(s)');
  assert.ok(drop >= 0, 'the loop drops a probe row that is not net netId');
  assert.ok(push > drop, 'and does so before samples.push');
  // a death ends the fight before the sample is kept
  const died = loop.search(/if \(selfDown\(prev\?\.ss, s\.ss\)[^\n]*deathsNow\(\) > deaths0/);
  assert.ok(died >= 0 && died < push, 'selfDown / the server\'s player.death end the fight before samples.push');
  srcMatch(loop.slice(died, push), /break;/);
  // the pick takes the mark's own row
  srcMatch(src, /function pick\(\) \{ return Object\.entries\(nets\)\.map\(\(\[id, r\]\) => \(\{ id, r, row: markRow\(probe0\[r\], id\) \}\)\)/);
  // the step in: W held toward a mark standing still out of REACH
  srcMatch(loop, /s\.t - rest\.t > 3000 && d > REACH && d <= 500[^\n]*\n[^\n]*\n[^\n]*face:[^\n]*\n\s*await a\.keyHold\(W,/);
});
