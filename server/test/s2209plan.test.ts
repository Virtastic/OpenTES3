// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2209 judges findings 1900, 1901 and 1902 from lines on the arriving page: a good run passes, each fault fails by name, a run without
// the thing to look at is not judged; the engine and puppet.lua write those lines, in test builds only; the enemy is in the retail cave.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2209-loading-in-beside-a-fight.mjs');
const opts = { skip: !existsSync(FILE) };
type J = (lines: string[]) => string | null;
const plan = async () => await import(FILE) as { judgeFights: J; judgeWeapon: J; judgeWound: J; burst: (s: number[], at: number) => object; perSecond: (s: number[], at: number) => number[]; judgeLine: (l: { was: number; now: number; away: boolean; ran: number }) => string | null; ENEMY: string };
const bars = (was: number, now: number, how: string, by: string, who = 'tanisie verethi') => `[mp] first bars "${who}" ${was}.0 -> ${now}.0 ${how} by ${by}`;

test('s2209: passes on a good run, fails on each fault, judges nothing it did not see', opts, async () => {
  const p = await plan();
  const good = [bars(38, 34, 'silent', 'nothing'), '[info] [mp] weapon ready "tanisie verethi"'];
  for (const j of [p.judgeFights, p.judgeWeapon, p.judgeWound]) assert.equal(j(good), null);
  assert.throws(() => p.judgeFights([...good, '[info] [mp] page fight "tanisie verethi"']), /began 1 fight\(s\) of its own/, 'finding 1901');
  assert.match(p.judgeFights([])!, /older than this scenario/);
  assert.throws(() => p.judgeWeapon(['[mp] weapon drawn "tanisie verethi"', '[mp] weapon ready "tanisie verethi"']), /drew her weapon anew/, 'finding 1902');
  assert.equal(p.judgeWeapon([...good, '[mp] weapon drawn "tanisie verethi"']), null, 'put away and drawn later');
  assert.match(p.judgeWeapon(['[mp] weapon drawn "melar baram"'])!, /never had a weapon out/, 'somebody else');
  assert.throws(() => p.judgeWound([bars(38, 34, 'heard', 'nothing')]), /heard as a blow/, 'finding 1900');
  assert.match(p.judgeWound([bars(38, 34, 'heard', 'hit')])!, /a blow of that moment/);
  assert.match(p.judgeWound([bars(38, 38, 'silent', 'nothing')])!, /no lower/);
  assert.match(p.judgeWound([bars(38, 34, 'silent', 'nothing', 'okaw')])!, /heard no bars/);
  assert.deepEqual(p.burst([90, 100, 150, 180, 700, 1_200], 95), { all: 4, most: 3 });
  assert.deepEqual(p.perSecond([50, 100, 1_099, 1_100, 9_500, 10_100], 100), [2, 1, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.equal(p.judgeLine({ was: 160, now: 160, away: true, ran: 15 }), null);
  assert.throws(() => p.judgeLine({ was: 160, now: 121, away: true, ran: NaN }), /lost 39\.0 health/, 'finding 1904');
  assert.match(p.judgeLine({ was: 160, now: 121, away: false, ran: 15 })!, /too early/);
  assert.match(p.judgeLine({ was: 160, now: 160, away: true, ran: 0 })!, /stood still/);
  assert.match(p.judgeLine({ was: 160, now: 160, away: true, ran: NaN })!, /stood still/, 'an engine whose bars name no time');
  assert.match(p.judgeLine({ was: 160, now: NaN, away: true, ran: 15 })!, /not known/);
});

test('s2209: the lines it reads are written, in test builds only', { skip: opts.skip || !existsSync(join(ROOT, 'openmw')) }, () => {
  const read = (f: string) => readFileSync(join(ROOT, 'openmw', f), 'utf8');
  for (const [f, line] of [['mechanicsmanagerimp.cpp', '"[mp] page fight "'], ['character.cpp', '"[mp] weapon ready "'], ['character.cpp', '"[mp] weapon drawn "']] as const) {
    const s = read(`apps/openmw/mwmechanics/${f}`), at = s.indexOf(line);
    assert.ok(at > 0 && s.lastIndexOf('#ifdef OMW_TEST_HOOKS', at) > s.lastIndexOf('#endif', at), `${line} in ${f}`);
  }
  const lua = read('files/data/scripts/mp/puppet.lua'), at = lua.indexOf('[mp] first bars "%s"');
  assert.ok(at > 0 && lua.lastIndexOf('-- @testhook begin', at) > lua.lastIndexOf('-- @testhook end', at), 'first bars in puppet.lua');
});

test('s2209: she stands in the cave, and not at its door', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), her = (await morrowind()).refs.find((r) => r.cell === 'Addamasartus' && r.id === p.ENEMY);
  assert.ok(her && Math.hypot(her.pos[0]! - 1280, her.pos[1]! - 992) > 600, JSON.stringify(her?.pos));
});
