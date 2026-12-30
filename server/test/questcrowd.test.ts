// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// bots/questcrowd.ts (quests in a crowd): what it plays, where the crowd stands, that its verdict can fail, and one small run of it.
// The run needs the retail data and OMW_TEST_TABLES=<build-tables.sh output>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDataDir } from './helpers';
import { choose, homes, play, verdict, type Result } from '../bots/questcrowd';
import { loadLibs } from '../bots/questmodel';

type Plans = Parameters<typeof choose>[0];
const plan = (id: string, line: string, acts: string[], cls = 'talk'): Plans[number] => ({ id, line, class: cls, kind: 'quest', steps: acts.map((act, i) => ({ act, stage: i + 1, cell: i ? 'a room' : '3,4' })) } as Plans[number]);
const PLANS = [plan('tg_long', 'thieves guild', ['talk', 'talk', 'talk']), plan('tg_kill', 'thieves guild', ['talk', 'kill']), plan('tg_no', 'thieves guild', ['talk', 'talk', 'talk', 'talk'], 'unplayable'),
  plan('tt_one', 'temple', ['talk']), plan('a1_2_antabolisinformant', 'main', ['talk']), plan('A1_1_FindSpymaster', 'main', ['talk']), plan('ms_side', 'side', ['talk'])];

test('questcrowd plays the main quest in its order and of every faction a fight and the longest', () => {
  assert.deepEqual(choose(PLANS, 1).map((p) => p.id), ['A1_1_FindSpymaster', 'a1_2_antabolisinformant', 'tt_one', 'tg_kill']);
  assert.deepEqual(choose(PLANS, 2).map((p) => p.id).slice(-2), ['tg_kill', 'tg_long']);
  const more = [...PLANS, { ...plan('tr_one', 'main', ['talk']), exp: 'tribunal' }, { ...plan('bm_one', 'side', ['kill']), exp: 'bloodmoon' }];
  assert.deepEqual(choose(more, 1).map((p) => p.id).slice(-2), ['tr_one', 'bm_one']);
});

test('questcrowd puts half the crowd where the plans lead, indoors through the cell of the door', () => {
  const at = homes([PLANS[0]!], 16, { '7,7': ['a room'] });
  assert.equal(at.length, 16);
  assert.deepEqual([...new Set(at.filter((_, i) => Math.floor(i / 4) % 2))], ['3,4', '7,7']);
  assert.ok(at.every((c) => /^-?\d+,-?\d+$/.test(c)));
});

test('questcrowd fails on a plan that stops in the crowd only, on a line without a plan and on any fault', () => {
  const two = [PLANS[1]!, PLANS[3]!];
  const res = (done: string[], faults: string[] = [], throttled = 0): Result => ({ bots: 1, rivals: 0, mode: 'solo', done: new Map(done.map((d) => [d, 2])), stopped: new Map([['tg_kill', 'at 2: gone']]), faults, loop: { p50: 1, p99: 2 }, did: '', throttled, waits: {}, kinds: {}, pings: [], seconds: 1, thought: 0, link: [1], stall: 1, memory: 1, own: { lag: 1, busy: 0 } });
  const all = res(['tg_kill', 'tt_one']);
  assert.equal(verdict(all, all, two).ok, true);
  const less = verdict(all, res(['tt_one']), two);
  assert.equal(less.ok, false);
  assert.match(less.lines.join('\n'), /FAIL.*\n {2}ONLY ALONE tg_kill: at 2: gone\n {2}NO PLAN of thieves guild/);
  assert.equal(verdict(res(['tt_one']), all, two).ok, false, 'a line of which nothing ends alone proves nothing');
  assert.equal(verdict(all, res(['tg_kill', 'tt_one'], ['LEAK x']), two).ok, false);
  assert.match(verdict(all, res(['tg_kill', 'tt_one'], [], 3), two).lines[0]!, /NOT A RESULT/);
});

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => d && existsSync(join(d, 'Morrowind.esm')) && existsSync(join(d, 'Bloodmoon.esm')));
const tables = process.env.OMW_TEST_TABLES;
const skip = !MW ? 'no retail data' : !tables ? 'no OMW_TEST_TABLES' : !existsSync(fileURLToPath(new URL('../../wasm-build/mp-scenarios/_qmcrew.mjs', import.meta.url))) ? 'no wasm-build/ beside server/' : false;
test('questcrowd: eight bots and three rivals around three plans', { skip, timeout: 600_000 }, async () => {
  const libs = await loadLibs(), files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f)), built = libs.plans.buildPlans(files, {});
  const plans = (built.plans as Plans).filter((p) => ['a1_1_findspymaster', 'fg_beneranbounty', 'mg_flowers'].includes(p.id.toLowerCase()));
  const [r] = await play({ libs, dataDir: MW!, tables: tables!, all: built.plans, plans, cells: built.cells, foot: libs.foot.footprints(built.plans, files), bots: 8, rivals: 3, modes: ['solo'], seats: 3, minutes: 3, least: 50, out: tmpDataDir() });
  assert.deepEqual([...r!.stopped], []);
  assert.equal(r!.done.size, 3);
  assert.deepEqual(r!.faults, []);
  assert.match(r!.did, /the crowd: .*talks \d/); // each talks every 45 s (swarm.ts MIX), the three plans take 5 s: hence `least`. Not hops: one a minute
  for (const act of ['talk', 'gone', 'kill']) assert.match(r!.did, new RegExp(`the rivals: .*\\b${act} \\d`), `a rival did ${act}`);
});
