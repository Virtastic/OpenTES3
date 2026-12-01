// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1183 plays the start of the Redoran stronghold (HR_Stronghold 10 to 70) by real
// dialogue and the build script's own days, for two Redoran players at different stages at the one
// site. It rests on five INFO ids, on Strong_Build_Start_R's day count and on the site's stage
// scripts (Strong1 on the first wall, strong_foreman on Bugdul). This pins, without a browser, the
// scenario's shape and, on the retail masters (skipped without them), each INFO, the scripts' lines
// the scenario's verdicts read, the placements (the wall and the foreman in the cell the scenario's
// Position lands in), Galsa's house door, and the planner's steps and seams.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1183-redoran-stronghold-built-for-one.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s1183: one scenario of that id, the stronghold built for A only, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1183-/.test(f)), ['s1183-redoran-stronghold-built-for-one.mjs']);
  const s = src();
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /export const serverEnv = scriptClassesEnv/, 'the scanner\'s tables: the fort refs are phase refs');
  assert.match(s, /await a\.cmd\('rest:24'\)/, 'the days are A\'s own rests');
  assert.doesNotMatch(s, /b\.cmd\('rest:/, 'B never rests');
  assert.match(s, /seam\(ctx, a, `\$\{CONTRACT\} by give:/, 'the contract is a logged seam');
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.match(journey, /^\| s1183 \| s1183-redoran-stronghold-built-for-one\.mjs \|/m, 'JOURNEY.md has the s1183 row');
});

type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; result: string; pcFaction?: string; conds: Cond[] };
type Step = { stage: number; act: string; npc?: string; cell?: string; topic?: string | null; expectInfo?: string; choices?: { n: number; expectInfo: string }[]; seams?: { k: string; [x: string]: unknown }[] };

test('s1183 on the retail masters: the INFOs, the build and site scripts, the placements and the planner agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    dials: Map<string, { infos: Map<string, Info> }>; scripts: Map<string, string>; attached: Map<string, string[]>;
    refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { buildPlans, loadExtras } = await import('../tools/quest-plans.mjs' as string) as {
    buildPlans: (f: string[], o: object) => { plans: { id: string; steps: Step[] }[] };
    loadExtras: (f: string[]) => { infos: Map<string, { pcRank: number }> } };
  const files = defaultContentList(MW!);
  const db = load(files);
  const ex = loadExtras(files);
  const s = src();
  const id = (k: string) => new RegExp(`\\b${k}: '(\\d+)'`).exec(s)![1]!;
  const galsa = db.dials.get('stronghold')!;
  const take = galsa.infos.get(id('take'))!;
  assert.equal(take.actor, 'galsa gindu');
  assert.equal(take.pcFaction, 'redoran');
  assert.equal(ex.infos.get(take.id)?.pcRank, 4, 'Kinsman: the scenario\'s faction: rank 5');
  assert.match(s, /faction: 'redoran', rank: 5,/);
  assert.match(take.result, /^Journal HR_Stronghold 10$/i);
  const menu = galsa.infos.get(id('payMenu'))!;
  assert.match(menu.result, /Choice "Yes, here they are\." 1/i);
  assert.ok(menu.conds.some((c) => c.name === 'hr_stronghold' && c.value === 10));
  const paid = galsa.infos.get(id('paid'))!;
  assert.equal(paid.actor, 'galsa gindu');
  for (const re of [/Journal HR_Stronghold 50/i, /RemoveItem bk_stronghold_c_hlaalu 1/i, /RemoveItem Gold_001 5000/i, /StartScript Strong_Build_Start_R/i]) assert.match(paid.result, re);
  assert.ok(paid.conds.some((c) => c.name === 'bk_stronghold_c_hlaalu') && paid.conds.some((c) => c.name === 'gold_001' && c.value === 5000), 'paid needs the contract and 5000 drakes');
  const check = galsa.infos.get(id('check'))!;
  assert.match(check.result, /Journal HR_Stronghold 60/i);
  assert.ok(check.conds.some((c) => c.name === 'hr_stronghold' && c.value === 55));
  const foreman = db.dials.get('greeting 1')!.infos.get(id('foreman'))!;
  assert.equal(foreman.actor, 'bugdul gro-kharbush');
  assert.match(foreman.result, /Journal HR_Stronghold 70/i);
  // The build script: more than five of the days it sees, away from Bal Isra, then 55 and Stronghold 1.
  const build = String(db.scripts.get('strong_build_start_r'));
  assert.match(build, /if \( myDay != Day \)/i);
  assert.match(build, /if \( GetPCCell "Bal Isra" == 0 \)\s+if \( daysPassed > 5 \)\s+Journal HR_Stronghold 55\s+set Stronghold to 1/i);
  assert.match(s, /days < 8/, 'the scenario rests up to eight days (the script needs six day changes)');
  // The site: the first wall stands while Stronghold > 0, the foreman at Stronghold 1 only.
  assert.ok((db.attached.get('strong1') ?? []).includes('ex_r_pcfort_01'));
  assert.match(String(db.scripts.get('strong1')), /if \( Stronghold > 0 \)\s+if \( GetDisabled == 1 \)\s+enable/i);
  assert.ok((db.attached.get('strong_foreman') ?? []).includes('bugdul gro-kharbush'));
  assert.match(String(db.scripts.get('strong_foreman')), /if \( Stronghold <= 0 \)\s+Disable[\s\S]*if \( Stronghold == 1 \)\s+Enable/i);
  for (const rec of ['ex_r_pcfort_01', 'bugdul gro-kharbush']) assert.deepEqual((db.refsById.get(rec) ?? []).map((r) => r.cell), ['-5,9'], `${rec} stands once, at the Redoran site`);
  const [x, y] = /Player->Position (-?\d+) (-?\d+) /.exec(s)!.slice(1).map(Number) as [number, number];
  assert.equal(`${Math.floor(x / 8192)},${Math.floor(y / 8192)}`, '-5,9', 'the scenario\'s Position lands in the site\'s cell');
  assert.match(s, /cell: '-5,9'/);
  assert.ok((db.refsById.get('in_r_s_door_01') ?? []).some((r) => r.cell === "ald-ruhn, galsa gindu's house"), 'Galsa\'s house has the door the script line runs on');
  assert.deepEqual((db.refsById.get('galsa gindu') ?? []).map((r) => r.cell), ["ald-ruhn, galsa gindu's house"]);
  // The planner: the same lines, the same seams, the build script's stage.
  const plan = buildPlans(files, { quests: /^hr_stronghold$/ }).plans.find((p) => p.id === 'hr_stronghold')!;
  const step = (st: number) => plan.steps.find((x) => x.stage === st);
  assert.equal(step(10)?.expectInfo, id('take'));
  assert.deepEqual(step(10)?.seams?.map((x) => [x.k, x.id, x.rank]), [['faction', 'redoran', 5]]);
  assert.equal(step(50)?.expectInfo, id('payMenu'));
  assert.deepEqual(step(50)?.choices?.map((c) => [c.n, c.expectInfo]), [[1, id('paid')]]);
  assert.deepEqual(step(50)?.seams?.map((x) => [x.k, x.id, x.n]).sort(), [['item', 'bk_stronghold_c_hlaalu', 1], ['item', 'gold_001', 5000]]);
  assert.deepEqual([step(55)?.act, (step(55) as { script?: string })?.script], ['script', 'strong_build_start_r']);
  assert.equal(step(60)?.expectInfo, id('check'));
  assert.equal(step(70)?.expectInfo, id('foreman'));
  assert.equal(step(70)?.cell, '-5,9');
});
