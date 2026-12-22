// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-750: how s218/s219 (wasm-build/mp-scenarios/_hitfeel.mjs) pick the creature they fight. Their
// first tries in the ee5bc661 sweep waited 30 s for a record standing once in -2,-7 while the
// levelled lists had rolled three scribs; a duplicated record is a valid mark once its body is pinned.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const LIB = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios', '_markpick.mjs');
const skip = existsSync(LIB) ? false : 'wasm-build/ is not in this build context';

type Row = { x: number; y: number; dead?: boolean; n?: number; id?: string; hp?: number };
type Mark = { rec: string; id: string; n: number; d: number };
interface Lib {
  pickMark: (net: Record<string, string>, probe: Record<string, Row>, me: { x: number; y: number }) => Mark | null;
  rowOf: (probe: Record<string, Row>, mark: Mark) => Row | null;
  rowExpr: (mark: Mark, probeExpr?: string) => string;
}
const load = async () => await import(pathToFileURL(LIB).href) as Lib;
const ME = { x: 0, y: 0 };

test('OT3-750: three scribs and nothing else still give a mark, pinned to the probe row\'s body', { skip }, async () => {
  const { pickMark } = await load();
  const net = { 1: 'scrib', 2: 'scrib', 3: 'scrib' };
  const mark = pickMark(net, { scrib: { x: 300, y: 400, n: 3, id: '@0xbb', hp: 8 } }, ME);
  assert.ok(mark, 'the ee5bc661 first try: only duplicated scribs, and no mark was found');
  assert.equal(mark.rec, 'scrib');
  assert.equal(mark.id, '@0xbb');
  assert.equal(mark.n, 3);
  assert.equal(mark.d, 500);
});

test('OT3-750: a unique record wins over a nearer duplicated one; among equals the nearest', { skip }, async () => {
  const { pickMark } = await load();
  const net = { 1: 'scrib', 2: 'scrib', 3: 'kwama forager', 4: 'mudcrab' };
  const probe: Record<string, Row> = {
    scrib: { x: 10, y: 0, n: 2, id: '@1' },
    'kwama forager': { x: 2559, y: 0, n: 1, id: '@2' },
    mudcrab: { x: 900, y: 0, n: 1, id: '@3' },
  };
  assert.equal(pickMark(net, probe, ME)?.rec, 'mudcrab');
});

test('OT3-750: dead, unprobed and id-less rows are never the mark', { skip }, async () => {
  const { pickMark } = await load();
  const net = { 1: 'rat', 2: 'scrib', 3: 'cliff racer' };
  const probe: Record<string, Row> = { rat: { x: 1, y: 0, dead: true, id: '@1' }, 'cliff racer': { x: 1, y: 0 } };
  assert.equal(pickMark(net, probe, ME), null);
});

test('OT3-750: once pinned, the record\'s row is read only while it is that body', { skip }, async () => {
  const { rowOf, rowExpr } = await load();
  const mark: Mark = { rec: 'scrib', id: '@0xbb', n: 3, d: 0 };
  assert.equal(rowOf({ scrib: { x: 0, y: 0, id: '@0xbb', hp: 5 } }, mark)?.hp, 5);
  assert.equal(rowOf({ scrib: { x: 0, y: 0, id: '@0xbd', hp: 9 } }, mark), null, 'another scrib\'s health would read as a blow');
  assert.equal(rowOf({}, mark), null);
  // The in-page twin evaluates the same way.
  const run = (probe: Record<string, Row>) => new Function(`return ${rowExpr(mark, JSON.stringify(probe))};`)() as Row | null;
  assert.equal(run({ scrib: { x: 0, y: 0, id: '@0xbb', hp: 5 } })?.hp, 5);
  assert.equal(run({ scrib: { x: 0, y: 0, id: '@0xbd', hp: 9 } }), null);
});
