// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2372 (findings 1604, 1622, 1797) without a browser: the lines and the steps are the retail files', and the held steps are the server's list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts, saysAndWrites, stageIsWritten, standsAt } from './partsplan';

type Who = { who: string; cell: string; at: number[]; sends: string; thanks: string; bye: string };
interface Scen { LALATIA: Who; ADA: Who; SHUTS: [string, number, number, string, number][]; TAKEN: Record<string, [string, number]>; ORDER: number[]; BEFORE: [string, number][] }
const file = scenarioFile('s2372'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2372: which parts are played, and the steps it takes are the ones the server holds', { skip: gone }, async () => {
  await checkParts('s2372');
  const m = await load(), src = readFileSync(join(ROOT, 'server/src/core/quests.ts'), 'utf8');
  if (m.ORDER.includes(160401)) for (const [q, , next, other] of m.SHUTS) assert.ok(src.includes(`'${q}:${next}': ['${other}'`), `${q} ${next}`);
});

test('s2372: the two of them, their lines, and the steps', { skip }, async () => {
  const m = await load(), { db } = await retail();
  for (const w of [m.LALATIA, m.ADA]) standsAt(db, w.who, w.cell, w.at, 10);
  saysAndWrites(db, m.LALATIA.sends, m.LALATIA.who, 'IC27_Oracle', 1);
  saysAndWrites(db, m.LALATIA.thanks, m.LALATIA.who, 'IC27_Oracle', 50);
  saysAndWrites(db, m.ADA.bye, m.ADA.who, 'IC27_Oracle_A', 40);
  for (const [q, at, next, other, short] of m.SHUTS) for (const [x, i] of [[q, at], [q, next], [other, short]] as const) stageIsWritten(db, x, i);
  for (const [q, i] of [...m.BEFORE, ...Object.values(m.TAKEN)]) stageIsWritten(db, q, i);
});
