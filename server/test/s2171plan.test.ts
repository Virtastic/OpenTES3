// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2171 judges finding 1433 from what it saw: a lock-out fails, a round the old code would pass proves nothing. The man, the
// place and the lines are the retail ones, and the line the scenario reads on the page is the one the client writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const NAME = 's2171-umbra-kills-you-and-talks-to-you-again.mjs', FILE = join(SCEN_DIR, NAME);
const LUA = join(SCEN_DIR, '..', '..', 'openmw', 'files', 'data', 'scripts', 'mp', 'actors.lua');
const opts = { skip: !existsSync(FILE) };
interface Plan { judge: (seen: object) => boolean; timeoutMs: number; WHO: string; HILL: string; TOWN: string; VIA: string; VIA_HILL: string; NAME: string;
  WARRIOR: string; FIGHT: string; SPARE: string; AT_HILL: { x: number; y: number } }
const plan = async () => await import(FILE) as Plan;

test('s2171: passes on a good run, fails on each fault, and knows a round that proves nothing', opts, async () => {
  const p = await plan(), good = { died: true, up: true, talked: true, why: '', ended: true };
  assert.equal(p.judge(good), true);
  assert.equal(p.judge({ ...good, ended: false }), false);
  assert.throws(() => p.judge({ ...good, talked: false, why: 'noopen' }), /does not talk to A after killing them: noopen/, 'finding 1433');
  assert.throws(() => p.judge({ ...good, died: false }), /nothing is proved/);
  assert.throws(() => p.judge({ ...good, up: false }), /never got up/);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2171-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2171 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2171 reads the line the client writes', { skip: opts.skip || !existsSync(LUA) }, () => {
  const said = 'up again after our death: copies that still fought us, ended: ';
  assert.ok(readFileSync(LUA, 'utf8').includes(`print('[mp] ${said}' .. n)`) && readFileSync(FILE, 'utf8').includes(said));
});

test('s2171 on the retail master', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), f = await morrowind();
  const cellAt = (x: number, y: number) => `${Math.floor(x / 8192)},${Math.floor(y / 8192)}`;
  assert.equal(cellAt(p.AT_HILL.x, p.AT_HILL.y), p.HILL);
  const him = f.refs.filter((r) => r.id === p.WHO);
  assert.equal(him.length, 1);
  assert.ok(Math.hypot(him[0]!.pos[0]! - p.AT_HILL.x, him[0]!.pos[1]! - p.AT_HILL.y) < 300, 'A lands beside him');
  for (const [via, cell] of [[p.VIA, p.TOWN], [p.VIA_HILL, p.HILL]] as const) assert.ok(f.refs.some((r) => r.id === via && cellAt(r.pos[0]!, r.pos[1]!) === cell), via);
  const line = (id: string) => f.infos.find((i) => i.id === id && i.actor.toLowerCase() === p.WHO)!;
  assert.equal(line(p.NAME).topic.toLowerCase(), 'name is unimportant');
  for (const id of [p.WARRIOR, p.FIGHT, p.SPARE]) assert.equal(line(id).topic.toLowerCase(), 'die like a warrior');
  assert.match(line(p.WARRIOR).result, /choice/i);
  assert.match(line(p.FIGHT).result, /SetFight\s+100[\s\S]*StartCombat\s+Player/i);
  assert.match(line(p.SPARE).result, /MS_Umbra"\s+50/i);
});
