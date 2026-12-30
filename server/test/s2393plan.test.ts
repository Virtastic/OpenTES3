// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2393 (OT3-3508) without a browser: the edge, the notes and the stops of the hunt's own script, and Fathusa Girethi's two answers in the retail files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, code, infoOf, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

type Notes = Record<string, number>;
interface Scen { NOTES: string[]; EDGE: number; SIDE: number; TRACKER: { rec: string; key: string }; ROLF: string; KORST: string; HUT: string; WOODS: string; INN: string; TOPIC: string; HOME: string;
  WIFE: { rec: string; key: string; local: string; at: number[] }; INFO: Record<string, string>; TALK: Record<string, string>; AWAY: { cell: string; at: number[] };
  judgeNotes(s: { record: Notes; before: Notes; after: Notes }): null | [boolean, string]; judgeWay(at: { x: number; y: number } | null): string | null; wayUnseen(w: { path: object[]; secs: number }): boolean }
const file = scenarioFile('s2393'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const noBM = skip || (existsSync(join(MW!, 'Bloodmoon.esm')) ? false : 'no Bloodmoon');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2393: old notes are a fault, and no verdict when the record was not behind', { skip: gone }, async () => {
  await checkParts('s2393');
  const { judgeNotes: j, judgeWay, wayUnseen } = await load(), one = { rolfdone: 1, greriddone: 1 }, none = { rolfdone: 0, greriddone: 0 };
  assert.equal(j({ record: one, before: none, after: none }), null);
  assert.equal(j({ record: one, before: none, after: one })![0], true, 'before OT3-3508');
  assert.equal(j({ record: { rolfdone: 1, greriddone: 0 }, before: none, after: { rolfdone: 1, greriddone: 0 } })![0], true, 'one is enough');
  assert.equal(j({ record: none, before: none, after: none }), null, 'the page files from the next cell too: judged by the walk');
  assert.equal(j({ record: none, before: none, after: one })![0], true, 'old notes out of nowhere');
  assert.equal(j({ record: one, before: one, after: one })![0], false, 'nothing had been taken back');
  assert.equal(wayUnseen({ path: [], secs: 60 }), true);
  assert.equal(wayUnseen({ path: [], secs: 1 }), false, 'the fault: he speaks at once');
  assert.equal(wayUnseen({ path: [{ x: 1, y: 1 }], secs: 60 }), false);
  assert.equal(judgeWay({ x: -172050, y: 193600 }), null);
  assert.ok(judgeWay({ x: -172008, y: 195049 }) && judgeWay(null), 'he spoke at the first stop, or was not seen');
});

test("s2393: the hunt's script takes the notes back at the first stop, and its object lies a step west of the edge", { skip: noBM }, async () => {
  const m = await load(), { db } = await retail(), src = code(scriptOn(db, m.TRACKER.rec).text), [at, more] = placesOf(db, m.TRACKER.rec);
  for (const n of m.NOTES) srcMatch(src, new RegExp(`if \\( state == 10 \\)[^]*?set ${n} to 0[^]*?set state to 20`, 'i'), n);
  srcMatch(src, /if \( moving > 0 \)[^]*sattirdone == 1[^]*greriddone == 1[^]*rolfdone == 1[^]*set state to \( state \+ 10 \)/i, 'the second walk is judged by the same notes');
  assert.ok(at && !more && at.cell === m.WOODS && at.pos![0]! < m.EDGE && at.pos![0]! > m.EDGE - 100, JSON.stringify(at));
  assert.equal(Math.floor((m.EDGE - m.SIDE) / 8192), -22);
  assert.equal(Math.floor((m.EDGE + m.SIDE) / 8192), -21);
  for (const [topic, info, who] of [['ristaag', m.TALK['korst']!, m.KORST], ['ristaag', m.TALK['rolf']!, m.ROLF], ['ensure our success', m.TALK['second']!, m.ROLF]] as const) assert.equal(infoOf(db, topic, info)?.actor?.toLowerCase(), who, info);
});

test('s2393: she takes "not exactly" for a no, and a friend may still convince her', { skip }, async () => {
  const m = await load(), { db } = await retail(), said = (k: string) => { const i = infoOf(db, m.TOPIC, m.INFO[k]!); assert.equal(i?.actor?.toLowerCase(), m.WIFE.rec, k); return code(i!.result); };
  srcMatch(said('asks'), /Choice[^]*1[^]*2/i);
  srcMatch(said('refused'), /Set agreedWife to 2/i);
  srcMatch(said('agreed'), new RegExp(`Set agreedWife to 1[^]*Journal,?\\s*"?${m.HOME}"?,?\\s*232`, 'i'));
  said('comes');
  assert.deepEqual(placesOf(db, m.WIFE.rec).map((p) => p.cell), [m.INN.toLowerCase()]);
  srcMatch(code(scriptOn(db, m.WIFE.rec).text), /short agreedWife/i);
});
