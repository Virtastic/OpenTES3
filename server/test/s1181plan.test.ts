// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1181 plays the Telvanni line end (HT_Archmagister) for two players with its two
// endings: A proclaimed Magister, Gothren killed, Archmagister; B offered the same menu after A's
// kill, choosing to stay a Master. Every answer is an INFO of Aryon's "magister" whose filter is
// the character's Telvanni rank and its own dead count of Gothren, so the scenario's verdicts hang
// on eight INFO ids and their ORDER (the engine answers with the first that matches). This pins,
// without a browser, the scenario's shape and, on the retail masters (skipped without them), each
// INFO's speaker, PC rank, Dead filter, choice and result, the order the leak check relies on
// (the dead line before the menu), each hall's door and the speakers' placements, and the
// planner's first step for HT_Archmagister.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1181-telvanni-archmagister-two-endings.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s1181: one scenario of that id, the two Telvanni endings, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1181-/.test(f)), ['s1181-telvanni-archmagister-two-endings.mjs']);
  const s = src();
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /killUntil\(ctx, a, TELVANNI\.target[\s\S]*converse\(ctx, b, TELVANNI\.speaker, \[\{ topic: TELVANNI\.topic \}\]/, 'B asks Aryon only after A\'s kill');
  srcMatch(s, /if \(said\.includes\(INFO\.deadLeak\)\) f\.add/, 'the dead-count leak is a finding');
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  srcMatch(journey, /^\| s1181 \| s1181-telvanni-archmagister-two-endings\.mjs \|/m, 'JOURNEY.md has the s1181 row');
});

type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; result: string; pcFaction?: string; conds: Cond[] };
type Step = { stage: number; act: string; npc?: string; topic?: string | null; expectInfo?: string; choices?: { n: number; expectInfo: string }[]; seams?: { k: string; [x: string]: unknown }[] };

// key -> [PC rank (0-based, -1 none), Gothren Dead filter, Choice filter or null, result patterns]
const LINES: Record<string, [number, boolean, number | null, RegExp[]]> = {
  archmagister: [9, false, null, [/^Journal HT_Archmagister 100$/i]],
  killed: [8, true, null, [/^PCRaiseRank\b/i]],
  notYet: [8, false, null, [/^$/]],
  deadLeak: [6, true, null, [/PCRaiseRank \| PCRaiseRank \| PCRaiseRank/i]],
  menu: [6, false, null, [/Choice .* 1 .* 2 .* 3$/i]],
  magister: [-1, false, 2, [/Journal HT_Archmagister 10 \| PCRaiseRank \| PCRaiseRank/i]],
  master: [-1, false, 1, [/Choice .* 5 .* 6$/i]],
  forever: [-1, false, 5, [/^PCRaiseRank$/i]],
};

test('s1181 on the retail masters: Aryon\'s "magister" lines, their order, the halls and the planner agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    dials: Map<string, { infos: Map<string, Info> }>; refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { buildPlans, loadExtras } = await import('../tools/quest-plans.mjs' as string) as {
    buildPlans: (f: string[], o: object) => { plans: { id: string; steps: Step[] }[] };
    loadExtras: (f: string[]) => { infos: Map<string, { pcRank: number }>; order: Map<string, { list: string[] }> } };
  const files = defaultContentList(MW!);
  const db = load(files);
  const ex = loadExtras(files);
  const s = src();
  const id = (k: string) => new RegExp(`\\b${k}: '(\\d+)'`).exec(s)![1]!;
  const dial = db.dials.get('magister')!;
  for (const [k, [pcRank, dead, choice, result]] of Object.entries(LINES)) {
    const info = dial.infos.get(id(k));
    assert.ok(info, `INFO ${k} (${id(k)}) is not in "magister"`);
    assert.equal(info.actor, 'aryon', `INFO ${k} is said by ${info.actor}`);
    assert.equal(ex.infos.get(info.id)?.pcRank, pcRank, `INFO ${k}'s PC rank`);
    if (pcRank >= 0) assert.equal(info.pcFaction, 'telvanni', `INFO ${k} is for Telvanni`);
    assert.equal(info.conds.some((c) => c.type === '6' && c.name === 'gothren' && c.cmp === '2' && c.value === 0), dead, `INFO ${k}'s Gothren Dead > 0 filter`);
    const ch = info.conds.find((c) => c.fn === '50');
    assert.equal(ch ? ch.value : null, choice, `INFO ${k}'s Choice filter`);
    for (const r of result) srcMatch(info.result.replace(/\r?\n/g, ' | ').trim(), r, `INFO ${k}: result ${JSON.stringify(info.result)}`);
  }
  // The engine answers with the first match: the dead lines come before the lines they shadow.
  const order = ex.order.get('magister')!.list;
  const at = (k: string) => order.indexOf(id(k));
  assert.ok(at('archmagister') < at('killed') && at('killed') < at('notYet'), 'rank 9 first, then the Magister\'s dead line, then his not-yet line');
  assert.ok(at('deadLeak') < at('menu'), 'the Gothren-is-dead line comes before the menu: a leaked dead count would answer B');
  // The scenario's ranks: 7 (1-based) is the menu's pcRank 6; two raises, one more, a Master's one.
  srcMatch(s, /faction: 'telvanni', rank: 7,/);
  const halls = [...s.matchAll(/name: (?:"([^"]+)"|'([^']+)'), at: \[[^\]]+\], via: '([^']+)'/g)].map((m) => [m[1] ?? m[2]!, m[3]!] as const);
  assert.equal(halls.length, 2, 'both halls are read');
  for (const [name, via] of halls) {
    assert.ok((db.refsById.get(via) ?? []).some((r) => r.cell === name.toLowerCase()), `${via} has a ref in "${name}" for the trip's script line`);
  }
  assert.deepEqual((db.refsById.get('aryon') ?? []).map((r) => r.cell), ["tel vos, aryon's chambers"]);
  assert.deepEqual((db.refsById.get('gothren') ?? []).map((r) => r.cell), ['tel aruhn, upper tower']);
  const plan = buildPlans(files, { quests: /^ht_archmagister$/ }).plans.find((p) => p.id === 'ht_archmagister')!;
  const ten = plan.steps.find((x) => x.stage === 10)!;
  assert.equal(ten.npc, 'aryon');
  assert.equal(ten.expectInfo, id('menu'));
  assert.deepEqual(ten.choices?.map((c) => [c.n, c.expectInfo]), [[2, id('magister')]]);
  assert.deepEqual(ten.seams?.map((x) => [x.k, x.id, x.rank]), [['faction', 'telvanni', 7]], 'the planner\'s seam is the scenario\'s rank 7');
});
