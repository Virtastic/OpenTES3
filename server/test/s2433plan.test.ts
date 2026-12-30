// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2433 (OT3-2463, OT3-2563, finding 567; OT3-3425, finding 1649) without a browser: its judges, and that the arena's script, Venim's own and the lines of Malexa and Sason are as the parts take them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, arrivalsInto, code, dist, infoOf, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts, lineWrites, saysAndWrites, standsAt, stageIsWritten } from './partsplan';

interface Scen {
  VENIM: { who: string; quest: string; behind: number; at: number; won: number; home: string; homeVia: string; stands: number[] }; PIT: { cell: string; at: { x: number; y: number; z: number }; via: string };
  MALEXA: { who: string; cell: string; stands: number[]; via: string; quest: string; met: number; asked: number; between: number; follows: number; first: string; topic: string; ask: string; choice: number; yes: string };
  SASON: { who: string; cell: string; stands: number[]; thanks: string; home: number; gold: number };
  judgeFriend(x: { dead: number; atHome: boolean; came: boolean; won: boolean; stage: number }): string | null; judgeBeside(stage: number): string | null; judgeThanked(x: { stage: number; gold: number }): string | null;
}
const file = scenarioFile('s2433'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2433: the friend is judged by their own quest', { skip: gone }, async () => {
  await checkParts('s2433');
  const { judgeFriend: f, judgeBeside: b, judgeThanked: t } = await load(), good = { dead: 0, atHome: true, came: true, won: true, stage: 50 };
  assert.equal(f(good), null);
  assert.match(f({ dead: 1, atHome: false, came: false, won: false, stage: 30 })!, /counted for them.*stand at home.*come into the pit/, 'without the mends of 567');
  assert.match(f({ ...good, won: false, stage: 30 })!, /never fell/);
  assert.match(f({ ...good, stage: 30 })!, /30 instead of 50/);
  assert.equal(b(50), null);
  assert.match(b(45)!, /45 instead of 50: half of the answer/, 'without the mend of 1649');
  assert.match(b(35)!, /35 instead of 50$/);
  assert.equal(t({ stage: 100, gold: 200 }), null);
  assert.equal(t({ stage: 100, gold: 0 }), null, 'credited beside the friend, without a purse of their own');
  assert.match(t({ stage: 50, gold: 400 })!, /50 instead of 100; 400 gold/);
});

test('s2433: the pit asks whether he is dead, brings him in at 30, and his death there writes 50', { skip }, async () => {
  const { db, doors } = await retail(), { VENIM: v, PIT } = await load();
  standsAt(db, v.who, v.home, v.stands, 5);
  assert.ok(placesOf(db, v.homeVia).some((p) => p.cell === v.home.toLowerCase()) && placesOf(db, PIT.via).some((p) => p.cell === PIT.cell.toLowerCase()));
  assert.ok(arrivalsInto(doors, PIT.cell).some((p) => dist(p, PIT.at) < 150), 'a door of the arena puts one there');
  const ring = code(String(db.scripts.get('vivecarenascript'))).replace(/\s+/g, ' ');
  assert.match(ring, new RegExp(`GetJournalIndex,? "?${v.quest}"? == ${v.at} \\) if \\( GetDeadCount,? "${v.who}" == 0 \\) "${v.who}" ?-> ?PositionCell`, 'i'));
  assert.match(code(scriptOn(db, v.who).text), new RegExp(`Journal,? *"?${v.quest}"?,? *${v.won}\\b`, 'i'));
  for (const n of [v.behind, v.at]) stageIsWritten(db, v.quest, n);
});

test('s2433: one answer of Malexa writes 45 and 50, and Sason thanks at 50', { skip }, async () => {
  const { db } = await retail(), { MALEXA: m, SASON: s } = await load();
  standsAt(db, m.who, m.cell, m.stands, 5);
  standsAt(db, s.who, s.cell, s.stands, 5);
  assert.ok(placesOf(db, m.via).some((p) => p.cell === m.cell.toLowerCase()));
  saysAndWrites(db, m.first, m.who, m.quest, m.met);
  lineWrites(db, m.topic, m.ask, m.who, m.quest, m.asked);
  assert.ok(infoOf(db, m.topic, m.ask)!.conds.some((c) => c.name.toLowerCase() === m.quest && c.value === 20), 'only below 20: nobody has sent them, and the question comes once');
  for (const n of [m.between, m.follows]) lineWrites(db, m.topic, m.yes, m.who, m.quest, n);
  assert.match(code(infoOf(db, m.topic, m.ask)!.result), new RegExp(`Choice[\\s\\S]*" ${m.choice}\\b`, 'i'));
  saysAndWrites(db, s.thanks, s.who, m.quest, s.home);
  const thanks = [...db.dials.values()].map((d) => d.infos.get(s.thanks)).find((x) => x !== undefined)!;
  assert.ok(thanks.conds.some((c) => c.name.toLowerCase() === m.quest && c.value === m.follows));
  assert.match(code(thanks.result), new RegExp(`AddItem "?Gold_001"? ${s.gold}`, 'i'));
});
