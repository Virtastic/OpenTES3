// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1018: s493 plays the Blades' first errand (A1_2_AntabolisInformant) for two players on the
// OT3-511 skeleton. Its clicks name INFO ids read from Morrowind.esm; a wrong id or a line that
// writes another stage makes a harness run fail after an hour of baking. This pins, without a
// browser: the scenario's shape (the skeleton, the faction, the quest, a JOURNEY.md row, a unique
// id), and on the retail masters (skipped without them) that every INFO it expects exists with the
// speaker, the filter and the result the scenario's comments say, and that the matrix planner
// (quest-plans.mjs, the engine's INFO order) answers each A1_2 stage with the same line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's493-blades-first-errand.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));

const src = () => readFileSync(FILE, 'utf8');
/** Every INFO id the scenario's clicks expect, in source order. */
const expected = (s: string) => [...s.matchAll(/expectInfo: '(\d+)'/g)].map((m) => m[1]!);

test('s493: one scenario of that id, on the _contract.mjs skeleton, Blades + A1_2, documented in JOURNEY.md', { skip }, () => {
  const ids = readdirSync(DIR).filter((f) => /^s493-/.test(f));
  assert.deepEqual(ids, ['s493-blades-first-errand.mjs'], 'the id s493 is used by exactly one scenario');
  const s = src();
  assert.match(s, /from '\.\/_contract\.mjs'/, 'built on the OT3-511 skeleton');
  assert.match(s, /faction: 'blades'/);
  assert.match(s, /QUEST = 'a1_2_antabolisinformant'/);
  assert.match(s, /export const managedPeer = true/, 'Caius and Hasphat are the sim peer\'s');
  assert.match(s, /stage: 20, takes: \[\[NOTES, 1\]\]/, 'the hand-in is A1_2 20 and takes the notes');
  // Each seam is logged: the package, the box (and its pickup script's stage 7), the captain's stage.
  assert.match(s, /handOver\(ctx, c, PACKAGE, 1/);
  assert.match(s, /handOver\(ctx, c, BOX, 1/);
  assert.match(s, /seam\(ctx, c, `the captain's "duties"/);
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.match(journey, /^\| s493 \| s493-blades-first-errand\.mjs \|/m, 'JOURNEY.md has the s493 row');
  assert.equal(expected(s).length, 9, 'nine expected INFOs (join 2, take 3, work 3, hand 1)');
});

type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; result: string; conds: Cond[] };

// What each expected INFO must be: its topic, its speaker, what its result does, the filter it has.
const LINES: Record<string, { topic: string; actor: string; result: RegExp[]; cond?: (c: Cond[]) => boolean; why: string }> = {
  '43741759216181215': { topic: 'report to caius cosades', actor: 'caius cosades', result: [/RemoveItem,?\s*"bk_A1_1_CaiusPackage"/i, /Choice,?\s*"Yes",\s*3/i], why: 'takes the package, offers Yes 3' },
  '1987530856903725209': { topic: 'report to caius cosades', actor: 'caius cosades', result: [/Journal,?\s*"A1_1_FindSpymaster",\s*14/i, /PCJoinFaction\s+"Blades"/i], why: 'A1_1 14 and the Blades' },
  '2090431221919117613': { topic: 'orders', actor: 'caius cosades', result: [/Journal,?\s*"A1_1_FindSpymaster",\s*18/i, /additem\s+gold_001\s+200/i], why: 'A1_1 18 and 200 gold' },
  '16539151961972116834': { topic: 'orders', actor: 'caius cosades', result: [/Choice\s+"Continue"\s+1/i], cond: (c) => c.some((x) => x.name === 'a1_1_findspymaster' && x.value === 18), why: 'the Continue menu at A1_1 18' },
  '14520215453172227671': { topic: 'orders', actor: 'caius cosades', result: [/Journal,?\s*"A1_2_AntabolisInformant",\s*1\b/i], why: 'A1_2 1' },
  '266351095457551500': { topic: 'favor', actor: 'hasphat antabolis', result: [/Journal,?\s*"A1_2_AntabolisInformant",\s*5\b/i], cond: (c) => c.some((x) => x.name === 'a1_2_antabolisinformant' && x.value === 1), why: 'A1_2 5' },
  '17006234403263719357': { topic: 'favor', actor: 'hasphat antabolis', result: [/RemoveItem,?\s*"misc_dwrv_Ark_cube00"/i, /Journal,?\s*"A1_2_AntabolisInformant",\s*10\b/i], cond: (c) => c.some((x) => x.name === 'misc_dwrv_ark_cube00'), why: 'takes the box, A1_2 10' },
  '24786265931023614933': { topic: 'sixth house', actor: 'hasphat antabolis', result: [/AddItem,?\s*"bk_A1_2_AntabolisToCosades"/i, /Journal,?\s*"A1_2_AntabolisInformant",\s*15\b/i], cond: (c) => c.some((x) => x.name === 'a1_2_antabolisinformant' && x.value === 10), why: 'the notes, A1_2 15' },
  '2012622432489029727': { topic: 'orders', actor: 'caius cosades', result: [/RemoveItem,?\s*"bk_A1_2_AntabolisToCosades"/i, /Journal,?\s*"A1_2_AntabolisInformant",\s*20\b/i], cond: (c) => c.some((x) => x.name === 'bk_a1_2_antabolistocosades'), why: 'takes the notes, A1_2 20' },
};

test('s493 on the retail masters: every expected INFO is the line its comment names', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => { dials: Map<string, { infos: Map<string, Info> }> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = load(defaultContentList(MW!));
  const ids = expected(src());
  assert.deepEqual([...ids].sort(), Object.keys(LINES).sort(), 'the scenario expects exactly the pinned lines');
  for (const id of ids) {
    const want = LINES[id]!;
    const info = db.dials.get(want.topic)?.infos.get(id);
    assert.ok(info, `INFO ${id} (${want.why}) is not in the topic "${want.topic}"`);
    assert.equal(info.actor, want.actor, `INFO ${id} is said by ${info.actor}, not ${want.actor}`);
    for (const re of want.result) assert.match(info.result, re, `INFO ${id} (${want.why}): result ${JSON.stringify(info.result)}`);
    if (want.cond) assert.ok(want.cond(info.conds), `INFO ${id} (${want.why}) lacks its filter: ${JSON.stringify(info.conds)}`);
  }
  // The join's first line, with the package at A1_1 1: it offers Yes 1 and has no stage filter
  // other than A1_2 < 1 (s444 plays the same path).
  const opener = db.dials.get('report to caius cosades')?.infos.get('26751152351377319357');
  assert.ok(opener, 'the "report to caius cosades" opener 26751152351377319357 exists');
  assert.match(opener.result, /Choice,?\s*"Yes",\s*1/i);
  assert.deepEqual(opener.conds.map((c) => c.name), ['a1_2_antabolisinformant'], 'the opener filters on A1_2 only');
});

test('s493 on the retail masters: the matrix planner answers each A1_2 stage (and A1_1 18) with the line s493 expects', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: { id: string; steps: { stage: number; expectInfo?: string; choices?: { n: number; expectInfo: string }[] }[] }[] } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const plans = buildPlans(defaultContentList(MW!), { quests: /^a1_[12]_/ }).plans;
  const step = (q: string, stage: number) => plans.find((p) => p.id === q)?.steps.find((s) => s.stage === stage);
  assert.equal(step('a1_1_findspymaster', 18)?.expectInfo, '2090431221919117613');
  const one = step('a1_2_antabolisinformant', 1);
  assert.equal(one?.expectInfo, '16539151961972116834', 'A1_2 1 opens with the Continue menu');
  assert.deepEqual(one?.choices?.map((c) => [c.n, c.expectInfo]), [[1, '14520215453172227671']]);
  for (const [stage, info] of [[5, '266351095457551500'], [10, '17006234403263719357'], [15, '24786265931023614933'], [20, '2012622432489029727']] as const) {
    assert.equal(step('a1_2_antabolisinformant', stage)?.expectInfo, info, `A1_2 ${stage} is answered by ${info} in the engine's INFO order`);
  }
});
