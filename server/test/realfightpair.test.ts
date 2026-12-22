// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1003: s434's mark is a net id both players' probes show as its own row, and when their cell
// has none both go beside one (wasm-build/mp-scenarios/_realfight.mjs markInBoth / uniqueForBoth /
// markTarget / besideInCell sideways; swingUntil's respawn read). 0ed264dd's first try: -2,-7
// rolled three rats, "A's probe {"rat":{"n":3,...}}", pickMark gave up after 120 s.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const LIB = join(DIR, '_realfight.mjs');
const S434 = join(DIR, 's434-buy-a-blade-kill-together.mjs');
const skip = existsSync(LIB) && existsSync(S434) ? false : 'wasm-build/ is not in this build context';

type Row = { x: number; y: number; z: number; n?: number; dead?: boolean; puppet?: boolean; far?: boolean; hp?: number; net?: number | null; id?: string };
type Pose = { t: number; x: number; y: number; z: number };
type Cand = { id: string; rec: string; cell: string; x: number; y: number; z: number; d: number };
interface Lib {
  markInBoth: (na: Record<string, string>, nb: Record<string, string>, pa: Record<string, Row>, pb: Record<string, Row>, me: { x: number; y: number } | null) => { id: string; rec: string; d: number }[];
  uniqueForBoth: (na: Record<string, string>, nb: Record<string, string>, last: Record<string, Pose>, me: { x: number; y: number }, o?: { now?: number }) => Cand[];
  markTarget: (probe: Record<string, Row>, last: Record<string, Pose>, rec: string, netId: string, o?: { now?: number; freshMs?: number }) => (Row & { tap?: boolean }) | null;
  besideInCell: (c: Cand, off?: number, sideways?: number) => { x: number; y: number; z: number };
  selfDown: (prev: string | undefined, cur: string | undefined) => boolean;
}
const load = async () => await import(pathToFileURL(LIB).href) as Lib;
const NOW = 2_000_000;
const ME = { x: -12500, y: -53100 }; // s434's SPOT, in -2,-7
const row = (x: number, y: number, net: number | null, o: Partial<Row> = {}): Row => ({ x, y, z: 300, n: 1, dead: false, puppet: true, hp: 10, net, ...o });

test('OT3-1003: markInBoth takes a net id only when both probes show THAT body, alone of its record', { skip }, async () => {
  const { markInBoth } = await load();
  assert.equal(typeof markInBoth, 'function', '_realfight.mjs exports markInBoth');
  const nets = { 27: 'rat', 28: 'rat', 29: 'rat', 34: 'kwama forager', 3: 'mudcrab' };
  // the 0ed264dd roll: three rats in the players' cell, the probe's row n 3
  assert.deepEqual(markInBoth(nets, nets, { rat: row(-12400, -53000, 27, { n: 3 }) }, { rat: row(-12400, -53000, 27, { n: 3 }) }, ME), []);
  // a row of the record that is ANOTHER body than the shared net id: the record-only pick took it
  const n7 = { 3: 'mudcrab' };
  assert.deepEqual(markInBoth(n7, n7, { mudcrab: row(-12400, -53000, 41) }, { mudcrab: row(-12400, -53000, 41) }, ME), [], 'probe row of net 41, shared net 3');
  assert.deepEqual(markInBoth(n7, n7, { mudcrab: row(-12400, -53000, null) }, { mudcrab: row(-12400, -53000, null) }, ME), [], 'a placed body');
  // each client its own nearest body: A's row is net 3, B's another
  assert.deepEqual(markInBoth(n7, n7, { mudcrab: row(-12400, -53000, 3) }, { mudcrab: row(-12400, -53000, 41) }, ME), []);
  // B names the net id as another record (or not at all)
  assert.deepEqual(markInBoth(n7, { 3: 'rat' }, { mudcrab: row(-12400, -53000, 3) }, { mudcrab: row(-12400, -53000, 3) }, ME), []);
  // dead, not the peer's, past range, hp 0
  for (const o of [{ dead: true }, { puppet: false }, { far: true }, { hp: 0 }]) {
    assert.deepEqual(markInBoth(n7, n7, { mudcrab: row(-12400, -53000, 3, o) }, { mudcrab: row(-12400, -53000, 3) }, ME), [], JSON.stringify(o));
  }
  // the good case, nearest A first
  const both = { 3: 'mudcrab', 34: 'kwama forager' };
  const p = { mudcrab: row(-12000, -53100, 3), 'kwama forager': row(-12450, -53100, 34) };
  const m = markInBoth(both, both, p, p, ME);
  assert.deepEqual(m.map((x) => x.id + ':' + x.rec), ['34:kwama forager', '3:mudcrab']);
  assert.equal(Math.round(m[0]!.d), 50);
});

test('OT3-1003: uniqueForBoth: the lone creature of a neighbour cell both clients name by the same net id', { skip }, async () => {
  const { uniqueForBoth } = await load();
  assert.equal(typeof uniqueForBoth, 'function', '_realfight.mjs exports uniqueForBoth');
  const at = (x: number, y: number): Pose => ({ t: NOW - 100, x, y, z: 300 });
  const na = { 27: 'rat', 28: 'rat', 29: 'rat', 33: 'rat', 34: 'kwama forager', 3: 'mudcrab' };
  const last = { n27: at(-12400, -53000), n28: at(-12600, -53300), n29: at(-12200, -52800), // -2,-7: the three rats
    n33: at(-4000, -45000), n34: at(-7900, -48000), // -1,-6
    n3: at(-12480, -58380) }; // -2,-8
  const all = uniqueForBoth(na, na, last, ME, { now: NOW });
  assert.deepEqual(all.map((c) => `${c.rec}#${c.id}@${c.cell}`), ['mudcrab#3@-2,-8', 'kwama forager#34@-1,-6', 'rat#33@-1,-6']);
  const nb = { 27: 'rat', 28: 'rat', 29: 'rat', 33: 'rat', 34: 'kwama forager' }; // B has not built the crab
  assert.deepEqual(uniqueForBoth(na, nb, last, ME, { now: NOW }).map((c) => c.id), ['34', '33']);
});

test('OT3-1003: markTarget aims at the mark\'s row, else its received pose, never another body', { skip }, async () => {
  const { markTarget } = await load();
  assert.equal(typeof markTarget, 'function', '_realfight.mjs exports markTarget');
  const own = row(-12400, -53000, 27, { hp: 4 });
  assert.equal(markTarget({ rat: own }, {}, 'rat', '27', { now: NOW }), own);
  const t = markTarget({ rat: row(-12450, -53050, 28) }, { n27: { t: NOW - 200, x: -12300, y: -52900, z: 310 } }, 'rat', '27', { now: NOW });
  assert.deepEqual(t, { x: -12300, y: -52900, z: 310, tap: true }, 'rat 28 nearer: the row is not the aim');
  assert.equal(markTarget({ rat: row(-12450, -53050, 28) }, { n27: { t: NOW - 5000, x: -12300, y: -52900, z: 310 } }, 'rat', '27', { now: NOW }), null, 'a stale pose');
  assert.equal(markTarget({}, {}, 'rat', '27', { now: NOW }), null);
});

test('OT3-1003: besideInCell puts the second player to the side of the first', { skip }, async () => {
  const { besideInCell } = await load();
  const c = { id: '3', rec: 'mudcrab', cell: '-2,-8', x: -12480, y: -58380, z: 150, d: 5000 };
  const a = besideInCell(c, 200), a0 = besideInCell(c, 200, 0), b = besideInCell(c, 200, 90);
  assert.deepEqual(a, a0, 'sideways 0 is the old spot');
  assert.ok(Math.abs(Math.hypot(b.x - a.x, b.y - a.y) - 90) < 2, 'B 90 u beside A (coordinates rounded)');
  assert.ok(Math.abs(Math.hypot(b.x - c.x, b.y - c.y) - Math.hypot(200, 90)) < 2);
  assert.equal(b.z, a.z);
});

test('OT3-1003: selfDown: a body being built (0/0) is no death and no jump', { skip }, async () => {
  const { selfDown } = await load();
  assert.equal(selfDown(undefined, '0/0'), false);
  assert.equal(selfDown('0/0', '155/155'), false);
  assert.equal(selfDown('0/155', '155/155'), true, 'a real zero then full: a death and its respawn');
  assert.equal(selfDown('40/155', '155/155'), true);
});

test('OT3-1003: s434 picks by net id, goes beside a lone creature, aims with markTarget; swingUntil reads a respawn', { skip }, () => {
  const src = readFileSync(S434, 'utf8');
  srcMatch(src, /import \{[^}]*\bmarkInBoth\b[^}]*\bmarkTarget\b[^}]*\buniqueForBoth\b[^}]*\} from '\.\/_realfight\.mjs'/);
  srcNoMatch(src, /probeOf as probeRec/, 'the record-only aim is gone');
  const pick = src.slice(src.indexOf('async function pickMark'), src.indexOf('// WHAT HIT THE PLAYER'));
  srcMatch(pick, /const marks = markInBoth\(oa, ob, pa, pb, me\);/);
  srcMatch(pick, /uniqueForBoth\(oa, ob, tap\.last, me,/);
  srcMatch(pick, /besideInCell\(c, 200\), besideInCell\(c, 200, 90\)/);
  srcMatch(pick, /a\.cmd\(`snapto:\$\{sa\.x\},\$\{sa\.y\},\$\{sa\.z\}`\)[\s\S]*b\.cmd\(`snapto:\$\{sb\.x\},\$\{sb\.y\},\$\{sb\.z\}`\)/);
  srcMatch(src, /const \{ rec: victim, id: markId \} = await pickMark\(ctx, a, b\);/);
  srcMatch(src, /String\(r\.net\) === \$\{JSON\.stringify\(String\(markId\)\)\} && r\.dead === true/, 'dead is the mark\'s own row');
  srcMatch(src, /markTarget\(p, tap\.last, victim, markId, \{ now: tap\.now \}\)/);
  const lib = readFileSync(LIB, 'utf8');
  const su = lib.slice(lib.indexOf('export async function swingUntil'));
  const jump = su.search(/if \(lastBars && Number\(bars\.split\('\/'\)\[0\]\) > 0 && selfDown\(lastBars, bars\)\)/);
  assert.ok(jump > 0 && jump < su.indexOf('const barsOf'), 'swingUntil reads the respawn jump before its zero check');
  srcMatch(su.slice(jump, jump + 400), /died: true/);
});
