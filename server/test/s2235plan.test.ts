// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2235 (findings 2205, 2211, 2320) without a browser: the people, places, doors and script lines it stands on are the retail files', and what it says of its numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, code, dist, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

type P = { x: number; y: number; z: number };
type Said = { ok?: string; fail?: string; skip?: string };
interface Scen {
  ALMA: { quest: string; dome: string; out: string; body: string; her: string; band: string; herAt: P; a: P; aHears: P; b: P; SHOWS: number };
  KRISH: { quest: string; cell: string; hall: string; rec: string; at: P; door: string; doorAt: P; troll: string; REACH: number; fort: string; fortVia: string; shrineAt: P; hallVia: string; cavesVia: string; start: string; startVia: string; dry: P; WATER: number };
  HUNT: { hall: string; he: string; heAt: P; giant: string; aspect: string; stage: number; LAST: number[]; OVER: number; CUT_AFTER_MS: number };
  TROLLS: number[][]; WAY: number[][]; BELOW: number[][]; wayFrom(k: P): number[][]; beside(k: P): P; LIMIT_MS: Record<string, number>; CLAIMS: Record<string, string>; PARTS: Record<string, unknown>; timeoutMs: number; managedPeer: boolean; serverRules: string;
  wantedOf(only?: string): number[]; judgeHunt(n: { cut: number; end: number; kept?: boolean; anew: number; stands: boolean; ended: boolean }): Said; cutLine(w: unknown): number;
}
const file = scenarioFile('s2235'), gone = skipWithout(file);
const skip = gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail expansions');
const load = async () => await scenarioExports(file!) as unknown as Scen;
const at = (p: number[]): P => ({ x: p[0]!, y: p[1]!, z: p[2]! });
const far = (a: P, b: P): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('s2235: which parts are played, and what it says of the hunt', { skip: gone }, async () => {
  const m = await load();
  assert.deepEqual(m.wantedOf(undefined), [2205, 2211, 2320]);
  assert.deepEqual(m.wantedOf('2320, 2205'), [2205, 2320]);
  assert.throws(() => m.wantedOf('2206'), /one or more of/);
  assert.deepEqual([Object.keys(m.PARTS), Object.keys(m.LIMIT_MS)], [Object.keys(m.CLAIMS), Object.keys(m.CLAIMS)]);
  assert.ok(m.managedPeer && Object.values(m.LIMIT_MS).reduce((a, b) => a + b, 0) < m.timeoutMs, 'no part takes the time of the next');
  srcMatch(m.serverRules, /scriptClasses = true[\s\S]*partyCredit = "adjacent"/);
  const good = { cut: 13, end: 16, anew: 16, stands: true, ended: true };
  assert.match(m.judgeHunt(good).ok!, /scene_ended/);
  assert.match(m.judgeHunt({ ...good, stands: false, ended: false }).fail!, /nobody stands in the hall/, 'the fault itself');
  assert.match(m.judgeHunt({ ...good, stands: false }).fail!, /was logged/, 'the server says so and nobody comes');
  for (const [why, x] of [['cut too late', { cut: 14 }], ['no number', { cut: NaN }], ['he never ended', { end: 13 }], ['came another way', { ended: false }], ['noticed too early', { kept: false, ended: false }], ['noticed too early, nobody there', { kept: false, stands: false, ended: false }], ['the number was not kept', { anew: 0, stands: false, ended: false }]] as const)
    assert.ok(m.judgeHunt({ ...good, ...x }).skip, `${why}: neither a pass nor a fail`);
  const over = 27_700 + 1_200, after = over - m.HUNT.CUT_AFTER_MS; // his voice (BM_wildhunt5) and the script's timer
  assert.ok(after >= 4_000 && after + 1_000 <= 12_000 - 2_000, 'his 16 comes after the cut, and is looked at before the page notices the dead line (LIVENESS_SECONDS)');
  srcMatch(journeyText(), journeyRow('s2235'), 'JOURNEY.md has the row');
});

test('s2235: the dead line lets nothing out, and says what it kept back', { skip: gone }, async () => {
  const m = await load(), out: unknown[] = [];
  class WebSocket { send(d: unknown): void { out.push(d); } }
  const w = { WebSocket } as { WebSocket: typeof WebSocket; __s2235?: { names: Record<string, number> } };
  const s = new WebSocket(), name = 'MemberVarUpdate', frame = new Uint8Array([1, 0, 0, 0, 0, 0, name.length, ...Buffer.from(name), 9]);
  s.send(frame);
  m.cutLine(w);
  s.send(frame); s.send(frame.buffer); s.send('text'); new WebSocket().send(frame);
  assert.equal(out.length, 1);
  assert.deepEqual(w.__s2235!.names, { [name]: 3, text: 1 });
});

test('s2235: Almalexia, her body and the band', { skip }, async () => {
  const m = (await load()).ALMA, { db } = await retail();
  for (const [rec, p] of [[m.her, m.herAt]] as const) {
    const [home, more] = placesOf(db, rec);
    assert.ok(home && !more && home.cell === m.dome.toLowerCase() && dist(home.pos!, p) < 60, `${rec} at ${home?.pos}`);
  }
  const s = code(scriptOn(db, m.her).text);
  srcMatch(s, new RegExp(`GetDistance,? Player < ${m.SHOWS}[\\s\\S]*Journal TR_SothaSil 70`, 'i'));
  srcMatch(s, /GetJournalIndex TR_SothaSil >= 70 \)\s*return/i, 'at 70 her own script shows nobody anything');
  assert.ok(far(m.b, m.herAt) > m.SHOWS + 100 && far(m.aHears, m.herAt) < m.SHOWS - 40, 'B is out of her reach, A within it');
  srcMatch(code(scriptOn(db, m.band).text), new RegExp(`button == 1 \\)[\\s\\S]*?PositionCell[^\\n]*"${m.out}"`, 'i'));
});

test('s2235: Krish, the trolls, the way up and the door', { skip }, async () => {
  const s = await load(), m = s.KRISH, { db } = await retail();
  const cell = m.cell.toLowerCase(), [home, more] = placesOf(db, m.rec);
  assert.ok(home && !more && home.cell === cell && dist(home.pos!, m.at) < 10);
  const his = code(scriptOn(db, m.rec).text);
  srcMatch(his, /trollsdead == 8 \)[\s\S]*GetDistance Player <= 512[\s\S]*set openDoor to 1/i);
  srcMatch(his, /GetJournalIndex BM_FrostGiant1 == 80 \)[\s\S]*AiFollow Player/i);
  srcMatch(code(scriptOn(db, m.door).text), new RegExp(`opendoor == 1 \\)[\\s\\S]*GetDistance BM_riekling_Krish_UNIQU <= ${m.REACH}[\\s\\S]*Activate`, 'i'));
  const door = placesOf(db, m.door).filter((p) => p.cell === cell);
  assert.ok(door.length === 1 && dist(door[0]!.pos!, m.doorAt) < 10);
  assert.ok(far(at(s.WAY.at(-1)!), m.doorAt) < 350 && far(at(s.WAY[0]!), m.at) < 300, 'from him to the door');
  for (const [i, p] of s.WAY.entries()) if (i) assert.ok(far(at(p), at(s.WAY[i - 1]!)) < 1000, `a step of ${Math.round(far(at(p), at(s.WAY[i - 1]!)))} units to ${p}`);
  assert.ok(far(at(s.WAY.at(-1)!), at(s.WAY.at(-2)!)) > m.REACH, 'the friend a step behind is not beside him when he goes');
  const trolls = placesOf(db, m.troll).filter((p) => p.cell === cell);
  assert.equal(trolls.length, 8);
  for (const t of trolls) assert.ok(s.TROLLS.some((p) => dist(t.pos!, at(p)) < 260), `nobody goes to the troll at ${t.pos}`);
  // Where he is looked for: at his own place, down by the water after a fight (the run of 24 December), and anywhere on the way up.
  const below = { x: -8672, y: 4764, z: -1356 }, all = [...s.BELOW, ...s.WAY];
  for (const [i, p] of all.entries()) if (i) assert.ok(far(at(p), at(all[i - 1]!)) < 1000, `a step to ${p}`);
  assert.deepEqual([s.wayFrom(m.at)[0], s.wayFrom(below)[0], s.wayFrom(at(s.WAY[5]!))[0]], [s.WAY[0], s.BELOW[0], s.WAY[5]], 'the way begins where he stands');
  for (const k of [m.at, below, { x: -8660, y: 4600, z: -1300 }, { ...m.dry }, ...all.map(at)]) {
    const p = s.beside(k), d = far(p, k);
    assert.ok(d >= 80 && d <= 290 && p.z > m.WATER + 100, `beside ${JSON.stringify(k)}: ${JSON.stringify(p)}, ${Math.round(d)} units`);
  }
  // Where the two are put in: above the water (a player who starts in the cell stands at its entrance, 480 units under it, and drowns), and near nobody.
  assert.ok(m.dry.z > m.WATER + 100 && far(m.dry, m.at) > 800 && trolls.every((t) => dist(t.pos!, m.dry) > 3_000), 'a dry place away from Krish and the trolls');
  assert.ok(m.start.toLowerCase() !== cell && placesOf(db, m.startVia).some((p) => p.cell === m.start.toLowerCase()), 'they start elsewhere');
  assert.ok(placesOf(db, m.hallVia).some((p) => p.cell === m.hall.toLowerCase()));
  assert.ok(placesOf(db, m.fortVia).some((p) => p.cell === m.fort));
  assert.ok(placesOf(db, m.cavesVia).some((p) => p.cell === cell), 'and out of the caverns');
  const shrine = placesOf(db, 'divinemarker').filter((p) => p.cell === m.fort);
  assert.ok(shrine.length === 1 && dist(shrine[0]!.pos!, m.shrineAt) < 10, 'where Divine Intervention goes to from Solstheim');
});

test("s2235: Hircine's last words", { skip }, async () => {
  const m = (await load()).HUNT, { db } = await retail();
  for (const r of [m.he, m.giant, m.aspect]) assert.ok(placesOf(db, r).some((p) => p.cell === m.hall.toLowerCase()), r);
  assert.ok(dist(placesOf(db, m.he)[0]!.pos!, m.heAt) < 512);
  const s = code(scriptOn(db, m.he).text);
  srcMatch(s, /MessageBox "[^"]*" "Strength" "Speed" "Guile"/i);
  srcMatch(s, new RegExp(`button == 0 \\)\\s*set aspect to 1\\s*Journal BM_WildHunt ${m.stage}`, 'i'));
  srcMatch(s, new RegExp(`speech == ${m.LAST[1]} \\)\\s*if \\( SayDone == 1 \\)`, 'i'), 'his last words end at the last number the cut may read');
  srcMatch(s, new RegExp(`aspect == 1 \\)\\s*"${m.aspect}"->Enable\\s*set speech to ${m.OVER}`, 'i'));
});
