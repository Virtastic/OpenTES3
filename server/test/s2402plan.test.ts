// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2402 (OT3-3510) without a browser: what is a fault for the friend who waits, the tables of its red control, and that the mark, the eight lines and the pay are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, code, dist, infoOf, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts, lineWrites, saysAndWrites } from './partsplan';
import { srcMatch } from './srcassert';

type P = { x: number; y: number; z: number };
type Quests = Record<string, Record<string, unknown>>;
interface Scen { Q: string; TAKEN: number; CUE: number; KILLED: number; PAID: number; MISSED: number; DRAVIL: string; RIGHT: number[]; WATCH_MS: number;
  STAGE: { cell: string; mark: P; rec: string; near: number; seconds: number }; OUT: { cell: string; at: P; via: string };
  MERYN: { rec: string; at: P; part: string; partInfo: string; yes: number; yesInfo: string; script: string; ready: string[]; pay: string; payInfo: string; on: number; onInfo: string; end: number };
  uncued(q: Quests): Quests; judgeWaiting(s: { had: number; now: number; kept: boolean }): null | [boolean, string]; judgePlay(s: { lines: number; killed: boolean; stage: number; gold: number }): string | null }
const file = scenarioFile('s2402'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const noTB = skip || (existsSync(join(MW!, 'Tribunal.esm')) ? false : 'no Tribunal');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2402: the friend who waits is on nobody else\'s cue, and silence proves nothing by itself', { skip: gone }, async () => {
  await checkParts('s2402');
  const { judgeWaiting: j, judgePlay: p, uncued, RIGHT } = await load();
  for (const now of [10, 20]) assert.equal(j({ had: 10, now, kept: true }), null);
  assert.match(j({ had: 10, now: 150, kept: false })![1], /150/, 'before finding 2588');
  assert.equal(j({ had: 20, now: 30, kept: false })![0], true, 'sent on the stage, and not yet late');
  assert.equal(j({ had: 10, now: 10, kept: false })![0], false, 'no credit at work');
  assert.equal(j({ had: 0, now: 0, kept: true })![0], false);
  const good = { lines: RIGHT.length, killed: true, stage: 120, gold: 2000 };
  assert.equal(p(good), null);
  for (const bad of [{ lines: 3 }, { killed: false, stage: 30 }, { stage: 150 }, { gold: 0 }]) assert.ok(p({ ...good, ...bad }), JSON.stringify(bad));
  const q = { MS_Performers: { stages: [10, 30], journey: [30] }, other: { journey: [30] } };
  assert.deepEqual(uncued(q), { MS_Performers: { stages: [10, 30] }, other: { journey: [30] } }, 'the tables of the red control');
  assert.ok('journey' in q.MS_Performers, 'the real ones stay as they are');
});

test('s2402: the mark, the seconds and the right answers', { skip: noTB }, async () => {
  const m = await load(), { db } = await retail(), src = code(String(db.scripts.get('playscript'))), [mark, more] = placesOf(db, m.STAGE.rec);
  assert.ok(mark && !more && mark.cell === m.STAGE.cell.toLowerCase() && dist(mark.pos!, m.STAGE.mark) < m.STAGE.near - 80, `${mark?.cell} ${mark?.pos}`);
  assert.ok(dist(mark!.pos!, m.MERYN.at) > 2 * m.STAGE.near, 'who waits beside Meryn is not on it');
  srcMatch(src, new RegExp(`GetJournalIndex "?${m.Q}"? == ${m.CUE} \\)[^]*?GetDistance Player > ${m.STAGE.near} \\)[^]*?timer >= ${m.STAGE.seconds} \\)\\s+Journal,? "?${m.Q}"?,? ${m.MISSED}`, 'i'));
  assert.ok(m.WATCH_MS >= 2 * m.STAGE.seconds * 1000, 'B is watched for longer than the mark waits');
  // Each question of the script: three answers; one of them goes on without a mistake.
  const asked = src.split(/MessageBox,? "Choose your line"/i).slice(1);
  assert.equal(asked.length, m.RIGHT.length);
  for (const [i, part] of asked.entries()) {
    assert.equal((part.split('\n')[0]!.match(/"[^"]*"/g) ?? []).length, 3, `line ${i + 1}: three answers`);
    const free = [...part.matchAll(/if \( button (==|<|>) (\d) \)([^]*?)(?=if \( button|$)/gi)].filter((x) => !/mistakes to 1/i.test(x[3]!)).map((x) => `${x[1]}${x[2]}`);
    assert.deepEqual(free, [`==${m.RIGHT[i]}`], `line ${i + 1}`);
  }
  srcMatch(src, /set "dravil indrano"\.attacking to 1/i);
  srcMatch(code(String(db.scripts.get('dravilscript'))), new RegExp(`OnDeath == 1[^]*Journal "?${m.Q}"?,? ${m.KILLED}`, 'i'));
});

test('s2402: Meryn gives the part, the cue and the pay', { skip: noTB }, async () => {
  const m = await load(), { db } = await retail(), { MERYN: M } = m;
  for (const who of [M.rec, m.DRAVIL]) assert.deepEqual(placesOf(db, who).map((p) => p.cell), [m.STAGE.cell.toLowerCase()], who);
  assert.ok(placesOf(db, m.OUT.via).some((p) => p.cell === m.OUT.cell.toLowerCase()), 'the way back begins beside somebody');
  srcMatch(infoOf(db, M.part, M.partInfo)!.result, new RegExp(`Choice[^]*" ${M.yes} "`, 'i'));
  lineWrites(db, M.part, M.yesInfo, M.rec, m.Q, m.TAKEN);
  srcMatch(infoOf(db, M.part, M.yesInfo)!.result, new RegExp(`AddItem "${M.script}" 1`, 'i'));
  for (const info of M.ready) saysAndWrites(db, info, M.rec, m.Q, m.CUE);
  assert.ok(infoOf(db, M.pay, M.payInfo)!.conds.some((c) => c.name.toLowerCase() === m.Q && c.value === m.KILLED));
  srcMatch(infoOf(db, M.pay, M.payInfo)!.result, new RegExp(`Choice[^]*" ${M.on}\\b`, 'i'));
  srcMatch(infoOf(db, M.pay, M.onInfo)!.result, new RegExp(`Choice[^]*" ${M.end}\\b`, 'i'));
  const paid = [...db.dials.get(M.pay.toLowerCase())!.infos.values()].filter((i) => new RegExp(`Journal,? "?${m.Q}"?,? ${m.PAID}`, 'i').test(code(i.result)));
  assert.ok(paid.length > 0 && paid.every((i) => /AddItem "Gold_001"/i.test(i.result)), 'every pay is gold');
});
