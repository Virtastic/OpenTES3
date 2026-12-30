// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2369 (findings 2554, 2557, 2250) without a browser: what is a verdict, A's way out, and Karrod, the King and the script are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, code, dist, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

type P = { x: number; y: number; z: number };
interface Scen { THRONE: string; THRONE_AT: P; KARROD_AT: P; KARROD: string; KING: string; HALL: string; HALL_DOOR: string; judge(s: { hurt: string | null; orders: number }): null | [boolean, string];
  judgeSummon(s: { lines: string[]; late: string[]; before?: number | null; after?: number | null }): null | [boolean, string] }
const file = scenarioFile('s2369'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2369: he comes, and by an order, or it is no pass', { skip: gone }, async () => {
  await checkParts('s2369');
  const { judge } = await load();
  assert.equal(judge({ hurt: '340 -> 300', orders: 1 }), null);
  assert.equal(judge({ hurt: '340 -> 300', orders: 0 })![0], false, 'he came along: nothing was tested');
  assert.deepEqual([judge({ hurt: null, orders: 0 })![0], judge({ hurt: null, orders: 1 })![0]], [true, true]);
});

test('s2369: healed while the scamp strikes is the fault; healed when it is gone, or hardly struck, is no verdict', { skip: gone }, async () => {
  const { judgeSummon: j } = await load(), who = 'khargol gro-boguk';
  const hit = `[mp] hit on peer: ${who} by scamp_summon ok=true health=4.1 fatigue=nil type=chop`, miss = hit.replace('ok=true', 'ok=false'), healed = `[mp] aggro reset: ${who} ref=0:214230 fights=0 healed=1`;
  assert.equal(j({ lines: [hit, hit, hit], late: [hit, hit], before: 107, after: 95 }), null);
  assert.equal(j({ lines: [hit, hit, hit], late: [hit, hit] }), null, 'without a figure of B');
  assert.equal(j({ lines: [healed.replace('healed=1', 'healed=0'), hit, hit], late: [hit, hit] }), null, 'nothing was healed');
  assert.equal(j({ lines: [healed, hit], late: [] })![0], true, 'the Christmas build');
  assert.equal(j({ lines: [hit, hit, healed], late: [hit, hit, healed] })![0], false, 'the scamp fell');
  assert.equal(j({ lines: [hit, healed, miss, '[mp] aggro reset: mudcrab ref=0:1 fights=0 healed=1'], late: [miss] })![0], false);
  assert.equal(j({ lines: [hit, hit], late: [hit, miss] })![0], false, 'one blow proves nothing');
  const his = (victim: string) => `[mp] hit on peer: ${victim} by ${who} ok=true health=nil fatigue=9 type=chop`;
  assert.equal(j({ lines: [hit, his('scamp_summon'), hit], late: [hit, hit] }), null);
  assert.equal(j({ lines: [hit, his('generated:0x7'), hit], late: [his('generated:0x7'), hit, hit] })![0], false, 'he went for B');
  assert.equal(j({ lines: [his('generated:0x10'), hit, hit], late: [hit, hit] }), null, 'he struck A while A was still there');
  assert.equal(j({ lines: [hit, hit], late: [hit, hit], before: 107, after: 217 })![0], true);
});

test('s2369: A leaves by an Intervention, which takes no companion along', { skip: gone }, async () => {
  const src = readFileSync(scenarioFile('s2369')!, 'utf8');
  assert.ok(src.includes("learnspell:almsivi intervention") && !src.includes('snapto:${FOOT'));
  const shared = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'shared.lua');
  if (!existsSync(shared)) return;
  assert.match(readFileSync(shared, 'utf8'), /function shared\.carriesFollowers[^\n]*\n\s*if type\(to\) == 'table' and to\.alone == true then return false end/);
});

test('s2369: Karrod stands there, his script sets him on the player, and the King comes with TR_Bamz', { skip }, async () => {
  const m = await load(), { db } = await retail(), at = placesOf(db, m.KARROD).filter((p) => p.cell === m.THRONE.toLowerCase());
  assert.ok(at.length === 1 && dist(at[0]!.pos!, m.KARROD_AT) < 30, JSON.stringify(at));
  assert.ok(placesOf(db, m.HALL_DOOR).some((p) => p.cell === m.HALL.toLowerCase()), 'something to jump from');
  assert.ok(placesOf(db, m.KING).some((p) => p.cell === m.THRONE.toLowerCase()), 'the King has his place there');
  const script = code(db.scripts.get('karrodmovement') ?? '');
  assert.match(script, /karrod"?\s*->\s*StartCombat,?\s*"?Player/i);
  assert.match(script, /TR_Champion/i);
});
