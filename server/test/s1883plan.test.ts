// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2240, OT3-2283: s1883 to s1885 play friends who stand on opposite sides (finding 1180) and Ingmar's duel (633, 639). This
// pins, without a browser, what they take from the retail masters: each line is the first its speaker would say at that
// stage (tools/dialogue-filter.mjs), each script writes the stage the run waits for, each spot and anchor is where the run
// looks for it, and, by the server's own rule, the friend is spared the death the run asks about.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { srcMatch } from './srcassert';
import { MW, arrivalsInto, code, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const IDS = ['s1883', 's1884', 's1885'];
const gone = IDS.map((id) => skipWithout(scenarioFile(id))).find(Boolean) ?? false;
const skip = gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail Tribunal.esm + Bloodmoon.esm');
type State = { journal?: Record<string, number>; globals?: Record<string, number>; items?: Record<string, number>; dead?: Record<string, number>; factions?: Record<string, number>; choice?: number; funcs?: Record<string, number>; disposition?: Record<string, number> };
type Ans = { info: string | null; result?: string; unsure: { id: string; why: string }[] };

test('s1883 to s1885: one scenario each, on the managed peer, with a JOURNEY.md row', { skip: gone }, async () => {
  for (const id of IDS) {
    const m = await scenarioExports(scenarioFile(id)!);
    assert.equal(m['managedPeer'], true, id);
    srcMatch(journeyText(), journeyRow(id), `JOURNEY.md has the ${id} row`);
  }
});

async function lines(): Promise<(npc: string, topic: string, cell: string, state: State) => Ans> {
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => Ans };
  const D = f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
  return (npc, topic, cell, state) => f.answer(D, { npc, topic, cell, state });
}

test('s1883: Habasi takes the diamond of a Thief at TG_Diamonds 10', { skip }, async () => {
  const say = await lines();
  const m = await scenarioExports(scenarioFile('s1883')!) as { HABASI: { npc: string }; JOB: [string, number, number]; DIAMOND: { item: string; topic: string; offer: string; done: string } };
  const { HALL, BOSSES } = await scenarioExports(scenarioFile('s1120')!) as { HALL: Record<string, { name: string }>; BOSSES: { npc: string; hall: string }[] };
  assert.equal(m.HABASI, BOSSES[0]);
  const state: State = { journal: { [m.JOB[0]]: m.JOB[1] }, items: { [m.DIAMOND.item]: 1 }, factions: { 'thieves guild': 0 }, disposition: { habasi: 60 } };
  const cell = HALL[BOSSES[0]!.hall]!.name;
  assert.equal(say('habasi', m.DIAMOND.topic, cell, state).info, m.DIAMOND.offer);
  const done = say('habasi', m.DIAMOND.topic, cell, { ...state, choice: 1 });
  assert.equal(done.info, m.DIAMOND.done);
  srcMatch(code(done.result!), new RegExp(`Journal ${m.JOB[0]} ${m.JOB[2]}\\b`, 'i'));
});

test('s1884: Ingmar\'s four lines, the draugr\'s script and the places', { skip }, async () => {
  const say = await lines(), { db, doors } = await retail();
  const m = await scenarioExports(scenarioFile('s1884')!) as { Q: string; TOPIC: string; INGMAR: string; DRAUGR: string; BARROW: string; HOME: string; CAMP: string; BELT: string; ANCHORS: Record<string, string>; AT: Record<string, { x: number; y: number; z: number }>; INFO: Record<string, string> };
  const at = (n: number): State => ({ journal: n ? { [m.Q]: n } : {}, funcs: { PCWerewolf: 0, PCVampire: 0, PCCorprus: 0 } });
  assert.equal(say(m.INGMAR, m.TOPIC, m.CAMP, at(0)).info, m.INFO['offer']);
  assert.equal(say(m.INGMAR, m.TOPIC, m.CAMP, { ...at(10), choice: 2 }).info, m.INFO['help']);
  assert.equal(say(m.INGMAR, 'greeting', m.BARROW, at(50)).info, m.INFO['won']);
  const belt = say(m.INGMAR, 'greeting', m.HOME, at(60));
  assert.equal(belt.info, m.INFO['belt']);
  srcMatch(code(belt.result!), new RegExp(`additem "${m.BELT}" 1\\s+Journal "${m.Q}" 100`, 'i'));
  const s = code(scriptOn(db, m.DRAUGR).text);
  srcMatch(s, /currenthealth < oldhealth \)\s*if \( IngmarHit == 0 \)\s*Journal BM_Ingmar 40/i, 'a wound Ingmar\'s sword did not make writes 40');
  srcMatch(s, /OnDeath == 1 \)\s*Journal BM_Ingmar 50/i);
  assert.deepEqual(placesOf(db, m.DRAUGR).map((p) => p.cell), [m.BARROW.toLowerCase()]);
  assert.ok(arrivalsInto(doors, m.BARROW).some((a) => Math.hypot(a[0]! - m.AT['entry']!.x, a[1]! - m.AT['entry']!.y) < 5), 'A enters where the door sets a player down');
  assert.ok(placesOf(db, m.INGMAR).some((p) => p.cell === m.CAMP && Math.hypot(p.pos![0]! - m.AT['camp']!.x, p.pos![1]! - m.AT['camp']!.y) < 200));
  for (const c of [m.BARROW, m.HOME, m.CAMP]) assert.equal(placesOf(db, m.ANCHORS[c.toLowerCase()]!).filter((p) => p.cell === c.toLowerCase()).length, 1, `the anchor of ${c}`);
});

test('s1885: Dulk and Krish speak by themselves, the count is eight trolls and Krish, and the human keeps Krish', { skip }, async () => {
  const say = await lines(), { db, files } = await retail();
  const m = await scenarioExports(scenarioFile('s1885')!) as { WOLF: string; HUMAN: string; TROLL: string; KRISH: string; DULK: string; CAVERNS: string; THRONE: string; ANCHORS: Record<string, string>; TROLLS: number[][]; AT: Record<string, number[]>; OUTSIDE: string; DOORSTEP: number[]; WAY_IN: number[][]; INFO: Record<string, string> };
  assert.equal(say(m.DULK, 'greeting', m.THRONE, { journal: { [m.WOLF]: 10 } }).info, m.INFO['dulk']);
  const opens = say(m.KRISH, 'greeting', m.CAVERNS, { journal: { [m.HUMAN]: 75 }, globals: { trollsdead: 8 } });
  assert.equal(opens.info, m.INFO['krish']);
  srcMatch(code(opens.result!), /Journal BM_FrostGiant1 80/i);
  assert.ok(!say(m.KRISH, 'greeting', m.CAVERNS, { journal: { [m.HUMAN]: 75 }, globals: { trollsdead: 0 } }).result, 'his word at the first visit changes nothing');
  const spots = placesOf(db, m.TROLL);
  assert.equal(spots.length, 8);
  for (const t of m.TROLLS) assert.equal(spots.filter((p) => p.cell === m.CAVERNS.toLowerCase() && Math.hypot(p.pos![0]! - t[0]!, p.pos![1]! - t[1]!, p.pos![2]! - t[2]!) < 5).length, 1, `a troll at ${t.join(', ')}`);
  for (const [rec, cell, spot] of [[m.KRISH, m.CAVERNS, m.AT['krish']!], [m.DULK, m.THRONE, m.AT['dulk']!]] as const) assert.ok(placesOf(db, rec).some((p) => p.cell === cell.toLowerCase() && Math.hypot(p.pos![0]! - spot[0]!, p.pos![1]! - spot[1]!) < 5), rec);
  for (const c of [m.CAVERNS, m.THRONE]) assert.equal(placesOf(db, m.ANCHORS[c.toLowerCase()]!).filter((p) => p.cell === c.toLowerCase()).length, 1, `the anchor of ${c}`);
  const { doors } = await retail();
  const step = doors.find((d) => d.dest === m.OUTSIDE && d.cell === m.CAVERNS.toLowerCase())!;
  assert.deepEqual(step.arrive!.map(Math.round), m.DOORSTEP, "B stands where the caverns' door sets a player down outside");
  const near = doors.filter((d) => d.cell === m.OUTSIDE).sort((p, q) => Math.hypot(p.pos[0]! - m.DOORSTEP[0]!, p.pos[1]! - m.DOORSTEP[1]!) - Math.hypot(q.pos[0]! - m.DOORSTEP[0]!, q.pos[1]! - m.DOORSTEP[1]!))[0]!;
  assert.equal(near.dest, m.CAVERNS.toLowerCase(), 'the nearest door there leads into the caverns');
  const end = m.WAY_IN.at(-1)!;
  assert.ok(Math.hypot(end[0]! - m.AT['krish']![0]!, end[1]! - m.AT['krish']![1]!) < 300, 'the way in ends at Krish');
  srcMatch(code(scriptOn(db, m.KRISH).text), /BM_FrostGiant1 >= 10 \)\s*setfight 30\s*set doOnce to 1/i);
  srcMatch(code(scriptOn(db, m.TROLL).text), /BM_FrostGiant2 > 10 \)\s*if \( krishcount == 9 \)[\s\S]*Journal BM_FrostGiant2 70[\s\S]*set trollsdead to \( trollsdead \+ 1 \)\s*set krishcount to \( krishcount \+ 1 \)/i);
  srcMatch(code(scriptOn(db, m.KRISH).text), /BM_FrostGiant1 < 90 \)\s*Journal BM_FrostGiant1 85[\s\S]*BM_FrostGiant2 == 50 \)\s*set krishcount to \( krishcount \+ 1 \)[\s\S]*trollsdead == 8[\s\S]*ForceGreeting/i);
  srcMatch(code(scriptOn(db, m.DULK).text), /BM_FrostGiant2 == 10[\s\S]*IsWerewolf == 1 \)\s*ForceGreeting/i);
  // The server's rule on the tables of the same files: B is spared Krish's death, and shares the trolls'.
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => Record<string, unknown> };
  const { ContentTable } = await import('../src/core/content-table');
  const { buildEffectTables } = await import('../src/phase/effectcheck');
  const t = scan(files), C = ContentTable.defaults();
  C.effectTables = buildEffectTables(t['refEffects'] as never, t['quests'] as never);
  C.setStoryKills(t['storyKills'] as never);
  C.setStoryTalk(t['talk'] as never);
  const wolf = { [m.WOLF]: 50 }, human = { [m.HUMAN]: 75 };
  assert.equal(C.storyGoesOnWith(m.KRISH, human, [wolf]), true, 'Krish is still the human\'s');
  assert.equal(C.storyGoesOnWith(m.TROLL, human, [wolf]), false, 'the trolls are dead for both');
});

test('s1885: VERDICT 1444 reads Krish\'s blows on the player he sides with, and nobody else\'s', { skip: gone }, async () => {
  const lib = await import(pathToFileURL(join(dirname(scenarioFile('s1885')!), '_bm2.mjs')).href) as {
    blowsOnPlayers: (log: string, rec: string, spare?: string[]) => string; bodiesThatStruck: (log: string, rec: string) => string[]; verdict1444: (p: Record<string, string>) => string;
    peaceOnRecord: (log: string, name: string, rec: string, script: string) => string };
  const krish = 'bm_riekling_krish_uniqu', wolf = 'Generated:0x10', human = 'Generated:0x14';
  const line = (t: string, text: string): string => JSON.stringify({ ts: `2026-12-24T${t}Z`, event: 'simpeer.output', text });
  const blow = (t: string, on: string, by: string): string => line(t, `[mp] hit on peer: ${on} by ${by} ok=true health=31.7 fatigue=nil type=melee`);
  const quiet = [line('07:18:17.941', `[mp] variant c:31053:3|f of ${krish} standing up`), blow('07:18:20.000', human, 'bm_icetroll_fg_uni'),
    blow('07:18:21.000', krish, wolf), blow('07:18:21.500', wolf, krish)].join('\n');
  const spare = lib.bodiesThatStruck(quiet, krish);
  assert.deepEqual(spare, [wolf]);
  assert.equal(lib.blowsOnPlayers(quiet, krish, spare), 'PASS: no blow');
  srcMatch(lib.blowsOnPlayers(quiet, krish), /^FAIL: 1 blow/);
  const struck = lib.blowsOnPlayers([quiet, blow('07:18:21.836', human, krish), blow('07:18:44.433', human, krish)].join('\n'), krish, spare);
  assert.equal(struck, 'FAIL: 2 blow(s), 07:18:21.836 to 07:18:44.433');
  const blind = lib.blowsOnPlayers('{"event":"world.minute"}', krish);
  srcMatch(blind, /^NOT JUDGED/);
  srcMatch(lib.verdict1444({ before: 'PASS: no blow', after: struck }), /^FAIL: before: PASS/);
  srcMatch(lib.verdict1444({ before: 'PASS: no blow', after: blind }), /^NOT JUDGED/);
  srcMatch(lib.verdict1444({ before: 'PASS: no blow', after: 'PASS: no blow' }), /^PASS/);
  // 65b8c54f, 08:12:55: the calm came before the server knew the player's cell, and no blow landed all the same: luck, not the mend.
  const dropped = JSON.stringify({ ts: '2026-12-24T08:12:55.221Z', event: 'world.script_order_dropped', from: 'b', kind: 'aisetting', key: 'c:31053:3', why: 'out_of_reach', script: 'krishScript' });
  const calmed = (from: string, rec: string, fight = 30): string => JSON.stringify({ ts: '2026-12-24T08:12:55.300Z', event: 'world.hostile_calmed', from, key: 'c:31053:3', recs: [rec], fight });
  const peace = (log: string): string => lib.peaceOnRecord(log, 'b', krish, 'krishscript');
  assert.equal(peace(dropped), 'NOT JUDGED: the server has no peace on record; the order was dropped at 08:12:55.221: out_of_reach');
  srcMatch(lib.verdict1444({ 'the peace': peace(dropped), before: 'PASS: no blow' }), /^NOT JUDGED/);
  assert.equal(peace([dropped, calmed('b', krish)].join('\n')), 'PASS: on record at 08:12:55.300 (Fight 30)');
  srcMatch(peace([calmed('a', krish), calmed('b', 'somebody_else')].join('\n')), /^NOT JUDGED/);
  // Beside a standing copy the server says a raise with the same line (626e1f968): that is no peace.
  srcMatch(peace([calmed('b', krish), calmed('b', krish, 90)].join('\n')), /^NOT JUDGED: their story turned/);
  srcMatch(peace([calmed('b', krish, 90), calmed('b', krish)].join('\n')), /^PASS/);
});
