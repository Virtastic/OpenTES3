// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2375: s2031 plays the ends of the main quests (findings 690, 692, 693, 694, 887). This pins, without a browser, what
// it takes from the retail masters: every place, static, door and actor it names, the script lines it waits for, and the
// server's own rule for each finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, arrivalsInto, code, dist, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { questPlaceEntry } from '../src/core/questplace';
import { DEATH_POSES } from '../src/phase/deathposes';

const gone = skipWithout(scenarioFile('s2031'));
const skip = gone || (MW && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail Tribunal.esm');
type Spot = { x: number; y: number; z: number };
type S = { CAVERN: string; GEARWORKS: string; HALLS: string; DOME: string; BEYOND: string; UR1: string; BOSS: string; BOSS_DOOR: string; BOSS_SCRIPT: string;
  SOTHA: string; SENT: number; DOORS: Record<string, number>; RESET_HOURS: number; AT: Record<string, Spot>; VIA: Record<string, string>; serverRules: string };
const scenario = async (): Promise<S> => await scenarioExports(scenarioFile('s2031')!) as unknown as S;
const CHAMBER = "akulakhan's chamber";

test('s2031: one scenario on the managed peer, script classes on, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(scenarioFile('s2031')!);
  assert.equal(m['managedPeer'], true);
  srcMatch(String(m['serverRules']), /scriptClasses = true[\s\S]*\[time\]\s*scale = 120\b/);
  srcMatch(journeyText(), journeyRow('s2031'), 'JOURNEY.md has the s2031 row');
});

test('s2031: the places, the statics it leaves by and the doors', { skip }, async () => {
  const m = await scenario(), { db, doors } = await retail();
  for (const [cell, rec] of Object.entries(m.VIA)) assert.ok(placesOf(db, rec).some((p) => p.cell === cell), `${rec} stands in "${cell}"`);
  assert.ok(arrivalsInto(doors, m.GEARWORKS).some((a) => dist(a, m.AT['gearworks']!) < 5), 'B arrives where a door sets a player down');
  const way = doors.find((d) => d.id === m.BOSS_DOOR && d.cell === m.DOME.toLowerCase());
  assert.equal(way?.dest, m.BEYOND.toLowerCase());
  assert.ok(dist(way!.pos, m.AT['bossDoor']!) < 180, 'in reach of the hand');
  assert.ok(Math.hypot(m.AT['boss']!.x - m.AT['bossDoor']!.x, m.AT['boss']!.y - m.AT['bossDoor']!.y) < 1024, 'one snap away');
  const heartDoors = doors.filter((d) => d.cell === m.CAVERN.toLowerCase() && d.dest === CHAMBER);
  const near = [...doors].filter((d) => d.cell === m.CAVERN.toLowerCase()).sort((x, y) => dist(x.pos, m.AT['chamberDoor']!) - dist(y.pos, m.AT['chamberDoor']!))[0]!;
  assert.ok(heartDoors.length > 0 && near.dest === CHAMBER, 'the nearest load door is the one to the Heart');
});

test('s2031: the actors: who kills B, who is fought in private, who in the shared world', { skip }, async () => {
  const m = await scenario(), { db, files } = await retail();
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string }>; sub: (r: unknown, n: string) => Buffer | undefined; zstr: (b?: Buffer) => string };
  const crea = new Map<string, { fight: number; hp: number; min: number }>();
  for (const f of files) for (const r of readRecords(f)) if (r.type === 'CREA') {
    const n = sub(r, 'NPDT')!;
    crea.set(zstr(sub(r, 'NAME')).toLowerCase(), { hp: n.readInt32LE(40), fight: sub(r, 'AIDT')!.readUInt8(2), min: Math.min(n.readInt32LE(68), n.readInt32LE(76), n.readInt32LE(84)) });
  }
  const hunters = placesOf(db, 'fabricant_verminous').filter((p) => p.cell === m.GEARWORKS.toLowerCase() && dist(p.pos!, m.AT['gearworks']!) < 800);
  assert.ok(hunters.length > 0 && crea.get('fabricant_verminous')!.fight >= 80, 'a fabricant that attacks at once is near');
  const ur1 = placesOf(db, m.UR1);
  assert.deepEqual([ur1.length, ur1[0]!.cell], [1, m.CAVERN.toLowerCase()]);
  assert.ok(dist(ur1[0]!.pos!, m.AT['nearUr1']!) < dist(ur1[0]!.pos!, m.AT['asideUr1']!), 'B is the nearer one');
  assert.deepEqual([crea.get(m.UR1)!.fight < 80, crea.get(m.UR1)!.hp, crea.get(m.UR1)!.min], [true, 300, 25], 'a blow starts a private fight, and two of his fell a new character');
  const boss = placesOf(db, m.BOSS);
  assert.deepEqual([boss.length, boss[0]!.cell, crea.get(m.BOSS)!.hp], [1, m.DOME.toLowerCase(), 2000]);
  assert.ok(dist(boss[0]!.pos!, m.AT['boss']!) < 1450, 'he wakes at 1500');
  const s = scriptOn(db, m.BOSS);
  assert.equal(s.name, m.BOSS_SCRIPT);
  srcMatch(code(s.text), /getdistance, player < 1500[\s\S]*timer < 8[\s\S]*setfight 100/i);
  srcMatch(code(scriptOn(db, m.BOSS_DOOR).text), /getDeadCount "Imperfect" == 0 \)\s*MessageBox[\s\S]*else\s*activate/i);
});

test('s2031: the rule of each finding, on what the run does', { skip }, async () => {
  const m = await scenario(), { db } = await retail();
  // 692
  assert.equal(questPlaceEntry(m.GEARWORKS, { [m.SOTHA]: m.SENT })?.cellKey, m.HALLS);
  assert.equal(questPlaceEntry(m.GEARWORKS, {}), undefined, 'without the stage it is as anywhere');
  // 690
  const poses = Object.values(DEATH_POSES.get(m.CAVERN.toLowerCase())!)[0] ?? [...DEATH_POSES.get(m.CAVERN.toLowerCase())!.values()][0]!;
  assert.deepEqual(Object.values(poses as Record<string, { rotZ: number }>).map((p) => (Math.round(p.rotZ * 180 / Math.PI) + 360) % 360), Object.values(m.DOORS));
  for (const d of Object.keys(m.DOORS)) assert.equal(placesOf(db, d).filter((p) => p.cell === m.CAVERN.toLowerCase()).length, 1, d);
  srcMatch(code(scriptOn(db, m.UR1).text), /timer <= 4\.5 \)\s*"Akula door B"->Rotate Z -10\s*"Akula door A"->Rotate Z 10/i);
  // 887
  const { hidesOnce, analyzeScript } = await import('../tools/scan-quests.mjs' as string) as { hidesOnce: (t: string) => unknown; analyzeScript: (t: string, g: Set<string>) => { deadCounts?: string[]; onActivate: boolean } };
  assert.deepEqual(hidesOnce(scriptOn(db, 'heart_akulakhan').text), { doonce: 2 });
  assert.equal(placesOf(db, 'heart_akulakhan').filter((p) => p.cell === CHAMBER).length, 1);
  // 694
  const door = analyzeScript(scriptOn(db, m.BOSS_DOOR).text, new Set());
  assert.deepEqual([door.onActivate, door.deadCounts], [true, [m.BOSS]]);
  assert.equal(m.RESET_HOURS, 2);
});
