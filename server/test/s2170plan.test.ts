// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2170 (OT3-2669) against the retail master, without a browser: the mine is dark and one may rest there, the house is not such a room,
// and the people it reads stand there with a light in the pack.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, dist, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioFile, skipWithout } from './sideplan';

const file = scenarioFile('s2170'), gone = skipWithout(file);
interface Plan { within(h: number, span: number[]): boolean; timeoutMs: number;
  MINE: { cell: string; who: string; light: string; shield: string; posts: number[][] }; HOUSE: { cell: string; who: string; light: string } }
const plan = async (): Promise<Plan> => await import(file!) as Plan;

test('s2170: the hours of the day, past midnight too, and the JOURNEY.md row', { skip: gone }, async () => {
  const { within } = await plan();
  assert.deepEqual([6.9, 7, 17.4, 17.5].map((h) => within(h, [7, 17.5])), [false, true, true, false]);
  assert.deepEqual([20, 20.5, 23.9, 0, 4.9, 5, 12].map((h) => within(h, [20.5, 29])), [false, true, true, true, true, false, false]);
  assert.equal(within(NaN, [7, 17.5]), false);
  srcMatch(journeyText(), journeyRow('s2170'), 'JOURNEY.md has the s2170 row');
});

test('s2170 on the retail master: the two rooms, the people and their lights', { skip: retailSkip(file) }, async () => {
  const { MINE, HOUSE } = await plan(), { db } = await retail();
  const d = readFileSync(join(MW!, 'Morrowind.esm')), str = (at: number, n: number): string => d.toString('latin1', at, at + n).split('\0')[0]!.toLowerCase();
  const pack = new Map<string, string[]>(), room = new Map<string, { sleep: boolean; light: number }>();
  for (let i = 0; i < d.length;) {
    const end = i + 16 + d.readUInt32LE(i + 4), rec = d.toString('latin1', i, i + 4);
    if (rec === 'NPC_' || rec === 'CELL') {
      let id = '', flags = 0;
      for (let j = i + 16; j < end; j += 8 + d.readUInt32LE(j + 4)) {
        const tag = d.toString('latin1', j, j + 4), n = d.readUInt32LE(j + 4);
        if (tag === 'FRMR') break;
        if (tag === 'NAME') id = str(j + 8, n);
        if (rec === 'NPC_' && tag === 'NPCO') pack.set(id, [...(pack.get(id) ?? []), str(j + 12, n - 4)]);
        if (rec === 'CELL' && tag === 'DATA') flags = d.readUInt32LE(j + 8);
        if (rec === 'CELL' && tag === 'AMBI') room.set(id, { sleep: (flags & 4) === 0, light: d[j + 8]! + d[j + 9]! + d[j + 10]! });
      }
    }
    i = end;
  }
  const mine = room.get(MINE.cell.toLowerCase())!, house = room.get(HOUSE.cell.toLowerCase())!;
  assert.ok(mine.sleep && mine.light <= 201, 'a dark place where one may rest: torches');
  assert.ok(!(house.sleep && house.light <= 201), 'a house: none');
  assert.ok(pack.get(MINE.who)!.includes(MINE.light) && pack.get(MINE.who)!.includes(MINE.shield));
  assert.ok(pack.get(HOUSE.who)!.includes(HOUSE.light));
  const guards = placesOf(db, MINE.who).filter((p) => p.cell === MINE.cell.toLowerCase());
  assert.equal(guards.length, MINE.posts.length);
  for (const [x, y, z] of MINE.posts) assert.ok(guards.some((g) => dist(g.pos!, { x: x!, y: y!, z: z! }) < 5), `a guard stands at ${x}, ${y}`);
  assert.equal(placesOf(db, HOUSE.who).filter((p) => p.cell === HOUSE.cell.toLowerCase()).length, 1);
});
