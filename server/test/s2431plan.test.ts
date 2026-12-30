// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2431 (OT3-1878, finding 497; OT3-2833, finding 1498) without a browser: its judges, and that the Daedra, Shunari and Aldam are placed, spoken and moved as the game's files have it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, arrivalsInto, code, dist, infoOf, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts, standsAt, stageIsWritten } from './partsplan';

interface P3 { x: number; y: number; z: number }
interface Scen {
  DAEDRA: { rec: string; cell: string; at: P3; stands: P3; quest: string; before: number; stage: number; TALK: { topic: string; expectInfo: string }[] };
  SHUNARI: { rec: string; cell: string; to: string; stands: P3; at: P3; via: string; quest: string; known: number; sent: number; greets: string };
  ALDAM: { rec: string; cell: string; to: string; stands: P3; at: P3; away: P3; awayCell: string; via: string; dock: string };
  judgeNext(x: { there: boolean; stage: number | null; deadBefore: number; deadAfter: number | null }): string | null; judgeSent(row: object | null, stands: P3): string | null;
}
const file = scenarioFile('s2431'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;
const xyz = (p: P3): number[] => [p.x, p.y, p.z];
const cellOf = (p: P3): string => `${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`;

test('s2431: the next one has him as the first one did; whoever was sent stands there', { skip: gone }, async () => {
  await checkParts('s2431');
  const { judgeNext: n, judgeSent: s, ALDAM } = await load(), good = { there: true, stage: 30, deadBefore: 0, deadAfter: 1 };
  assert.equal(n(good), null);
  assert.match(n({ there: false, stage: null, deadBefore: 0, deadAfter: null })!, /kill took him/, 'without the mend of 497');
  assert.match(n({ ...good, stage: 10 })!, /at 10, not 30/);
  assert.match(n({ ...good, deadBefore: 1, deadAfter: 2 })!, /dead 1 time.*dead 2 time/);
  assert.equal(s({ ...ALDAM.stands }, ALDAM.stands), null);
  assert.match(s(null, ALDAM.stands)!, /nobody/, 'without the mend of 1498');
  assert.match(s({ ...ALDAM.stands, dead: true }, ALDAM.stands)!, /body/);
  assert.match(s({ ...ALDAM.stands, x: ALDAM.stands.x + 4_000 }, ALDAM.stands)!, /4000 units/);
});

test('s2431: four taunts, the fourth writes 30 and has him strike; he comes back by himself', { skip }, async () => {
  const { db } = await retail(), { DAEDRA: d } = await load();
  standsAt(db, d.rec, d.cell, xyz(d.stands), 5);
  assert.ok(dist(xyz(d.at), d.stands) < 150);
  const lines = d.TALK.map((t) => infoOf(db, t.topic, t.expectInfo)!);
  lines.forEach((i, n) => { assert.equal(i.actor?.toLowerCase(), d.rec); assert.ok(i.conds.some((c) => /tauntcount/i.test(c.name) && c.value === n), `taunt ${n + 1}`); });
  assert.match(code(lines[3]!.result), /Journal "?TT_MaarGan"? 30[\s\S]*StartCombat "?Player/i);
  stageIsWritten(db, d.quest, d.before);
});

test('s2431: her script sends her to the gardens at 105, and she speaks there', { skip }, async () => {
  const { db, doors } = await retail(), { SHUNARI: h } = await load();
  assert.ok(placesOf(db, h.rec).some((p) => p.cell === h.cell.toLowerCase()) && placesOf(db, h.via).some((p) => p.cell === h.cell.toLowerCase()));
  const t = code(scriptOn(db, h.rec).text).replace(/\s+/g, ' ');
  assert.ok(t.includes(`PositionCell ${h.stands.x},${h.stands.y},${h.stands.z}`) && t.toLowerCase().includes(h.to.toLowerCase()));
  assert.match(t, /"MS_CrimsonPlague" == 105 \)/i);
  assert.match(t, /"MS_CrimsonPlague" == 80 \) if \( GetDisabled == 1 \) Enable/i);
  for (const s of [h.known, h.sent]) stageIsWritten(db, h.quest, s);
  assert.ok(arrivalsInto(doors, h.to).some((p) => dist(p, h.at) < 60), 'out of the shrine one stands there');
  const g = infoOf(db, 'greeting 1', h.greets)!;
  assert.ok(g.actor?.toLowerCase() === h.rec && g.conds.some((c) => c.name.toLowerCase() === h.quest && c.value === h.sent));
});

test("s2431: the colony's script puts Aldam into Raven Rock four days after ColonyState 23", { skip }, async () => {
  const { db } = await retail(), { ALDAM: x } = await load();
  assert.ok(placesOf(db, x.rec).some((p) => p.cell === x.cell.toLowerCase()) && placesOf(db, x.via).some((p) => p.cell === x.cell.toLowerCase()));
  const t = code([...db.scripts].find(([k]) => k.toLowerCase() === 'colonytimer')![1]).replace(/\s+/g, ' '), from = t.search(/if \( ColonyState == 23 \)/i);
  assert.ok(from > 0);
  assert.match(t.slice(from), /^if \( ColonyState == 23 \).*?dayspassed > 3 \).*?set ColonyState to 30 "Aldam Berendus"->PositionCell -197491\.906 160314\.453 .*?"Raven Rock".*?Journal Colony_update 70/i);
  assert.match(code(scriptOn(db, x.rec).text).replace(/\s+/g, ' '), /"CO_5" >= 70 \) if \( GetDisabled == 1 \) Enable set enabled to 1/i);
  assert.deepEqual([cellOf(x.stands), cellOf(x.at), cellOf(x.away)], [x.to, x.to, x.awayCell]);
  assert.ok(placesOf(db, x.dock).some((p) => dist(p.pos!, x.away) < 400), 'the dock is within reach');
});
