// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2169 judges finding 1460 from what it saw: a good run passes and each fault fails by name. The man, the place and the lines are the
// retail ones: the answer A gives is the one whose result script makes him follow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const NAME = 's2169-back-home-before-your-companion.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
type At = { x: number; y: number; z: number };
interface Plan { judge: (seen: object) => void; unproven: (at: { came: number; crossedAt: number | null }) => string | null; timeoutMs: number; WHO: string; QUEST: string; HOME: string; TOWN: string; VIA: string; HAIL: string; TOPIC: string; STORY: string;
  YES: string; AFTER: string; AT_HOME: At; IN_TOWN: At }
const plan = async () => await import(FILE) as Plan;

test('s2169: passes on a good run, fails on each fault', opts, async () => {
  const p = await plan(), good = { where: '13,9', crossed: true, row: { x: 0, y: 0, dead: false }, off: false, d: 130 };
  p.judge(good);
  assert.throws(() => p.judge({ ...good, row: null, off: true, d: Infinity }), /switched off on A's screen/, 'finding 1460');
  assert.throws(() => p.judge({ ...good, row: null, d: Infinity }), /not on A's screen/);
  assert.throws(() => p.judge({ ...good, crossed: false }), /nothing is proved/);
  assert.throws(() => p.judge({ ...good, d: 9000 }), /9000 u from A/);
  assert.throws(() => p.judge({ ...good, row: { dead: true } }), /dead/);
  assert.equal(p.unproven({ came: 1000, crossedAt: 4000 }), null);
  for (const [crossedAt, why] of [[null, /never came back/], [1000, /0 ms before/], [400, /600 ms before/]] as const) assert.match(p.unproven({ came: 1000, crossedAt })!, why);
  assert.ok(p.timeoutMs <= 10 * 60_000);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2169-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2169 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2169 on the retail master', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), f = await morrowind();
  const cellAt = (a: At) => `${Math.floor(a.x / 8192)},${Math.floor(a.y / 8192)}`;
  assert.deepEqual([cellAt(p.AT_HOME), cellAt(p.IN_TOWN)], [p.HOME, p.TOWN]);
  const him = f.refs.filter((r) => r.id === p.WHO);
  assert.equal(him.length, 1);
  assert.ok(Math.hypot(him[0]!.pos[0]! - p.AT_HOME.x, him[0]!.pos[1]! - p.AT_HOME.y) < 200, 'A lands beside him');
  assert.ok(f.refs.some((r) => r.id === p.VIA && cellAt({ x: r.pos[0]!, y: r.pos[1]!, z: 0 }) === p.TOWN), 'the line of the way back runs on somebody in Seyda Neen');
  const line = (id: string) => f.infos.find((i) => i.id === id && i.actor.toLowerCase() === p.WHO)!;
  assert.match(line(p.HAIL).result, /journal\s+"MV_RecoverWidowmaker"\s+10/i);
  assert.match(line(p.STORY).result, /MV_RecoverWidowmaker"\s+20[\s\S]*choice/i);
  assert.match(line(p.YES).result, /MV_RecoverWidowmaker"\s+30[\s\S]*AiFollow\s+Player/i);
  for (const id of [p.STORY, p.YES, p.AFTER]) assert.equal(line(id).topic.toLowerCase(), p.TOPIC);
});
