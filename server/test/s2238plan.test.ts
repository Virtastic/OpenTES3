// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2238 (OT3-2756) without a browser: Huleeya, Sinnammu Mirpal and Falura Llervu, their lines, doors, places and scripts are the retail file's, and its
// judgement on made-up last rooms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { srcMatch } from './srcassert';
import { code, dist, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

interface P { x: number; y: number; z: number }
interface Talk { topic?: string; choice?: number; expectInfo: string }
interface Who { rec: string; quest: string; stage: number; start: string; last: string; TALK: Talk[]; road: P[] }
interface Room { seen: number; done: boolean; stood: number; followNow: number | null; nearest?: number | null; dead?: boolean }
interface Scen { judge(r: Room): { ok?: string; fail?: string; skip?: string }; STOOD_S: number; CLAIMS: object; LIMIT_MS: Record<string, number>; PARTS: object; timeoutMs: number; managedPeer: boolean; serverRules: string;
  HULEEYA: Who & { hall: string; out: P[] };
  SINNAMMU: Who & { via: string; hall: string; back: string; home: P; walk: string; foes: { hall: string[]; last: string[] }; in: P; up: P[]; round: P[]; statue: P & { rec: string }; REACH: number };
  FALURA: Who & { startVia: string; market: string; at: P; via: string; camp: string; in: P } }
const file = scenarioFile('s2238'), gone = skipWithout(file), skip = retailSkip(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;
const grid = (p: P) => `${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`;

/** Their two lines, and the script that writes the stage by the player's cell. */
async function lineAndScript(m: Who) {
  const { db } = await retail();
  const [ask, yes] = m.TALK;
  for (const t of m.TALK) assert.equal(infoOf(db, ask!.topic!, t.expectInfo)?.actor?.toLowerCase(), m.rec, `${m.rec} says ${t.expectInfo}`);
  srcMatch(code(infoOf(db, ask!.topic!, ask!.expectInfo)!.result), new RegExp(`Choice[\\s\\S]*" ?,? ${yes!.choice}\\b`, 'i'));
  srcMatch(code(infoOf(db, ask!.topic!, yes!.expectInfo)!.result), new RegExp(`AiFollowCell,? Player,? "${m.last}"`, 'i'), 'the line makes them follow');
  const s = code(scriptOn(db, m.rec).text);
  srcMatch(s, /GetCurrentAiPackage == 3 \)\s*set followNow to 1/i);
  srcMatch(s, new RegExp(`GetPCCell "${m.last}" == 1[\\s\\S]*Journal,? "?${m.quest}"?,? ${m.stage}\\b`, 'i'), 'the second way: the player\'s cell');
  return s;
}
/** The load door nearest to `from` in `cell` leads to `dest`: door:enter takes the nearest one. */
async function nearestDoor(cell: string, from: P, dest: string) {
  const { doors } = await retail();
  const near = doors.filter((d) => d.cell === cell.toLowerCase()).sort((a, b) => dist(a.pos, from) - dist(b.pos, from))[0];
  assert.equal(near?.dest, dest.toLowerCase(), `the nearest load door of ${cell}`);
}
const stands = async (rec: string, cell: string) => assert.ok(placesOf((await retail()).db, rec).some((p) => p.cell === cell.toLowerCase()), `${rec} in ${cell}`);

test('s2238: what it says of the last room', { skip: gone }, async () => {
  const m = await load(), j = (r: Partial<Room>) => m.judge({ seen: 9, done: false, stood: 60, followNow: 1, ...r });
  assert.ok(j({ done: true, followNow: 0 }).ok);
  assert.match(j({ done: true, nearest: 210 }).ok!, /within 210 units/);
  assert.match(j({}).fail!, /it reads that they follow, and the stage did not come/);
  assert.match(j({ followNow: 0 }).fail!, /no longer reads that they follow/);
  assert.match(j({ seen: 0 }).skip!, /never came along/);
  assert.match(j({ seen: 0, done: true }).skip!, /never came along.*though the stage was written/, 'a stage without them is no pass');
  assert.match(j({ dead: true }).skip!, /killed/);
  assert.match(j({ followNow: null }).skip!, /never answered/);
  assert.match(j({ stood: m.STOOD_S - 1, nearest: 520 }).skip!, /520 units from the statue/);
  assert.deepEqual([Object.keys(m.PARTS), Object.keys(m.LIMIT_MS)], [Object.keys(m.CLAIMS), Object.keys(m.CLAIMS)]);
  assert.ok(m.managedPeer && Object.values(m.LIMIT_MS).reduce((a, b) => a + b, 0) < m.timeoutMs);
  srcMatch(m.serverRules, /scriptClasses = true/);
  srcMatch(journeyText(), journeyRow('s2238'), 'JOURNEY.md has the row');
});

test('s2238: no hook writes a stage that is judged, or one after it', { skip: gone }, async () => {
  const m = await load(), src = readFileSync(file!, 'utf8');
  const by = [...src.matchAll(/stageByHook\(ctx, \w+, ([\w.']+), (\w+),/g)].map((x) => `${x[1]} ${x[2]}`);
  assert.deepEqual(by, ["'a1_v_vivecinformants' 1", 'M.quest 15', 'M.quest 10', 'M.quest n']);
  assert.deepEqual([...src.match(/for \(const \[n, why\] of (\[\[.*?\]\]) *\)/)![1]!.matchAll(/\[(\d+), /g)].map((x) => Number(x[1])), [20, 40, 45]);
  assert.deepEqual([m.HULEEYA.stage, m.SINNAMMU.stage, m.FALURA.stage], [20, 40, 47]);
  assert.ok(!/['"`]quest:/.test(src), 'no quest: hook beside stageByHook');
});

test('s2238: Huleeya, from the Cornerclub to Jobasha\'s', { skip }, async () => {
  const m = (await load()).HULEEYA, { db, doors } = await retail();
  await lineAndScript(m);
  assert.ok(infoOf(db, m.TALK[0]!.topic!, m.TALK[1]!.expectInfo)!.conds.some((c) => c.name === m.quest && c.value === 15), 'the calm answer asks for 15');
  await stands(m.rec, m.start);
  await nearestDoor(m.start, m.out.at(-1)!, m.hall);
  await nearestDoor(m.hall, m.road.at(-1)!, m.last);
  const into = doors.find((d) => d.cell === m.start.toLowerCase() && d.dest === m.hall.toLowerCase())!;
  assert.ok(dist(into.arrive, m.road[0]!) < 700, 'the road begins where the door lets them out');
});

test('s2238: Sinnammu, the four who are killed before, and the statue', { skip }, async () => {
  const m = (await load()).SINNAMMU;
  const s = await lineAndScript(m);
  srcMatch(s, new RegExp(`GetDistance "${m.statue.rec}" < ${m.REACH}`, 'i'));
  await stands(m.rec, m.start);
  await stands(m.via, m.start);
  await stands(m.back, m.last);
  await stands('in_dae_rubble_01a', m.hall);
  for (const f of m.foes.hall) await stands(f, m.hall);
  for (const f of m.foes.last) await stands(f, m.last);
  const { db } = await retail();
  const statue = placesOf(db, m.statue.rec).find((p) => p.cell === m.last.toLowerCase())!;
  assert.ok(dist(statue.pos!, m.statue) < 2);
  for (const p of [m.up.at(-1)!, ...m.round]) assert.ok(dist(statue.pos!, p) + 150 < m.REACH, 'who follows some 150 units behind is near enough');
  await nearestDoor(m.hall, m.road.at(-1)!, m.last);
});

test('s2238: Falura, the camp and the yurt', { skip }, async () => {
  const m = (await load()).FALURA;
  await lineAndScript(m);
  await stands(m.rec, m.market);
  await stands(m.via, m.market);
  await stands(m.startVia, m.start);
  assert.equal(grid(m.at), m.market);
  for (const p of [m.in, ...m.road]) assert.equal(grid(p), m.camp);
  await nearestDoor(m.camp, m.road.at(-1)!, m.last);
});
