// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2401 (OT3-3527) without a browser: what is a fault for each player, and that the talk, the chest and the letter are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, code, dist, infoOf, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts, lineWrites, standsAt } from './partsplan';
import { srcMatch } from './srcassert';

type P = { x: number; y: number; z: number };
interface Scen { Q: string; ASKED: number; DECIDE: number; SENT: number; DONE: number; LETTER: string; CHEST: { cell: string; rec: string; at: P; via: string };
  MEVURE: { rec: string; cell: string; at: P; topic: string; info: string; help: number; helpInfo: string; back: string; backInfo: string };
  judgeErrand(s: { inChest: number; took?: number; stage: number | null }): string | null }
const file = scenarioFile('s2401'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2401: an empty chest is a fault, and so is a letter that cannot be taken or handed in', { skip: gone }, async () => {
  await checkParts('s2401');
  const { judgeErrand: j } = await load();
  assert.equal(j({ inChest: 1, took: 1, stage: 50 }), null);
  assert.match(j({ inChest: 0, stage: 30 })!, /0 in the chest/, 'before finding 2589');
  assert.ok(j({ inChest: 2, stage: 30 }), 'laid twice');
  assert.ok(j({ inChest: 1, took: 0, stage: 30 }));
  assert.match(j({ inChest: 1, took: 1, stage: 30 })!, /30 instead of 50/);
});

test('s2401: she asks once, her line lays the only letter into the chest, and she takes it at the end', { skip }, async () => {
  const { db } = await retail(), m = await load(), { MEVURE: M, CHEST: C } = m;
  lineWrites(db, M.topic, M.info, M.rec, m.Q, m.DECIDE);
  srcMatch(infoOf(db, M.topic, M.info)!.result, new RegExp(`Choice[^]*" ${M.help} "`, 'i'));
  assert.ok(infoOf(db, M.topic, M.info)!.conds.some((c) => c.name.toLowerCase() === m.Q && c.value === m.DECIDE), 'below 20 only: nobody can ask her again');
  lineWrites(db, M.topic, M.helpInfo, M.rec, m.Q, m.SENT);
  srcMatch(code(infoOf(db, M.topic, M.helpInfo)!.result), new RegExp(`${C.rec}"?->additem "${m.LETTER}" 1`, 'i'));
  lineWrites(db, M.back, M.backInfo, M.rec, m.Q, m.DONE);
  srcMatch(code(infoOf(db, M.back, M.backInfo)!.result), new RegExp(`Player->RemoveItem "${m.LETTER}" 1`, 'i'));
  assert.ok(infoOf(db, M.back, M.backInfo)!.conds.some((c) => c.name.toLowerCase() === m.LETTER), 'and she asks for it');
  standsAt(db, M.rec, M.cell, [M.at.x, M.at.y, M.at.z]);
  const [chest, more] = placesOf(db, C.rec);
  assert.ok(chest && !more && chest.cell === C.cell.toLowerCase() && dist(chest.pos!, C.at) < 130, `${chest?.cell} ${chest?.pos}`);
  assert.ok(placesOf(db, C.via).some((p) => p.cell === C.cell.toLowerCase()), 'somebody to go back from');
  assert.equal(placesOf(db, m.LETTER).length, 0, 'no other copy lies about');
});
