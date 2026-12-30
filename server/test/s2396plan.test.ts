// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2396 (OT3-3509) without a browser: what is a fault for B and what is no verdict, and that the hour, the six men and their lines are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, code, infoOf, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts, lineWrites } from './partsplan';
import { srcMatch } from './srcassert';

interface Camp { noon: number[]; met: number; early: number; credited: boolean; a: number; b: number; late?: number }
interface Scen { START: string; CARNIUS: string; Q: string; MET: number; TOLD: number; EQUIPPED: number; TOPIC: string; CAMP: { cell: string; at: { x: number; y: number; z: number } }; TORALF: { rec: string; info: string };
  MEN: Record<string, string>; SIX: string[]; GEAR: string[]; judgeCamp(s: Camp): null | [boolean, string] }
const file = scenarioFile('s2396'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const noBM = skip || (existsSync(join(MW!, 'Bloodmoon.esm')) ? false : 'no Bloodmoon');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2396: an empty camp is a fault for B only when A met the six, B did not, and B was credited', { skip: gone }, async () => {
  await checkParts('s2396');
  const { judgeCamp: j } = await load(), good: Camp = { noon: [0, 0], met: 6, early: 0, credited: true, a: 6, b: 6 };
  assert.equal(j(good), null);
  const red = j({ ...good, b: 0, late: 0 })!;
  assert.equal(red[0], true, 'before finding 2587');
  assert.match(red[1], /0 of 6 by day and 0 of 6 at 21:00/);
  assert.equal(j({ ...good, b: 5, late: 5 })![0], true, 'one missing is enough: 25 and 40 ask for each of them');
  for (const no of [{ noon: [0, 6] }, { met: 0 }, { met: 5 }, { early: 6 }, { credited: false }, { a: 0, b: 0 }]) assert.equal(j({ ...good, b: 0, ...no })?.[0], false, JSON.stringify(no));
});

test('s2396: the six wait for the evening at exactly 10, and the five take their things at exactly 20', { skip: noBM }, async () => {
  const m = await load(), { db } = await retail();
  for (const who of m.SIX) {
    const [home, more] = placesOf(db, who), src = code(scriptOn(db, who).text);
    assert.ok(home && !more && home.cell === m.CAMP.cell && Math.hypot(home.pos![0]! - m.CAMP.at.x, home.pos![1]! - m.CAMP.at.y) < 400, `${who} at ${home?.cell} ${home?.pos}`);
    srcMatch(src, new RegExp(`GetJournalIndex "?${m.Q}"? < ${m.MET} \\)\\s+Disable`, 'i'), who);
    srcMatch(src, new RegExp(`GetJournalIndex "?${m.Q}"? == ${m.MET} \\)\\s+if \\( GameHour > 20 \\)\\s+if \\( GameHour < 22 \\)\\s+Enable`, 'i'), who);
  }
  assert.deepEqual([Math.floor(m.CAMP.at.x / 8192), Math.floor(m.CAMP.at.y / 8192)].join(), m.CAMP.cell);
  lineWrites(db, m.TOPIC, m.TORALF.info, m.TORALF.rec, m.Q, m.TOLD);
  srcMatch(infoOf(db, m.TOPIC, m.TORALF.info)!.result, /StartScript ColonyNordEquip/i);
  const all = code(String(db.scripts.get('colonynordequip')));
  srcMatch(all, new RegExp(`Journal,? "?${m.Q}"?,? ${m.EQUIPPED}`, 'i'));
  for (const [who, info] of Object.entries(m.MEN)) {
    const i = infoOf(db, m.TOPIC, info);
    assert.equal(i?.actor?.toLowerCase(), who, info);
    srcMatch(code(i!.result), new RegExp(`set ${who}equip to 1`, 'i'));
    srcMatch(all, new RegExp(`${who}equip == 1`, 'i'));
    for (const g of m.GEAR) srcMatch(i!.result, new RegExp(`player->removeitem "${g}" 1`, 'i'));
    assert.ok(i!.conds.some((c) => c.name.toLowerCase() === m.Q && c.value === m.TOLD), `${who} asks for ${m.TOLD}`);
  }
  assert.ok(placesOf(db, m.CARNIUS).some((p) => p.cell === m.START.toLowerCase()), 'the way out begins beside Carnius');
});
