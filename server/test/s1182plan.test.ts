// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1182 plays the Hlaalu line end for two players with its two endings: A plays
// HH_WinSaryoni, kills Orvas Dren and is raised by Vedam Dren's Orvas-is-dead line (HH_WinCamonna
// 110); B makes Orvas's deal (HH_WinCamonna 50, then 100). The leak check rests on the ORDER of
// Vedam's "camonna tong" lines (the dead line before the go-and-see line) and on ten INFO ids. This
// pins, without a browser, the scenario's shape and, on the retail masters (skipped without them),
// each INFO's speaker, topic, filter and result, that order, each hall's door and the speakers'
// placements, and the planner's steps for both quests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1182-hlaalu-grandmaster-two-endings.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s1182: one scenario of that id, the two Hlaalu endings, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1182-/.test(f)), ['s1182-hlaalu-grandmaster-two-endings.mjs']);
  const s = src();
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /killUntil\(ctx, a, HLAALU\.target[\s\S]*converse\(ctx, b, HLAALU\.duke, \[\{ topic: 'camonna tong' \}\]/, 'B asks Vedam only after A\'s kill');
  srcMatch(s, /if \(saidB\.includes\(INFO\.killedOrvas\)\) f\.add/, 'the dead-count leak is a finding');
  srcMatch(s, /handOver\(ctx, a, ROBE, 1/, 'the robe is a logged seam');
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  srcMatch(journey, /^\| s1182 \| s1182-hlaalu-grandmaster-two-endings\.mjs \|/m, 'JOURNEY.md has the s1182 row');
});

type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; result: string; pcFaction?: string; conds: Cond[] };
type Step = { stage: number; act: string; npc?: string; topic?: string | null; expectInfo?: string; choices?: { n: number; expectInfo: string }[]; seams?: { k: string; [x: string]: unknown }[] };

const has = (c: Cond[], name: string, value?: number) => c.some((x) => x.name === name && (value === undefined || x.value === value));
// key -> [topic, speaker, result patterns, filter]
const LINES: Record<string, [string, string, RegExp[], (c: Cond[]) => boolean]> = {
  saryoniTake: ['control the ordinators', 'vedam dren', [/Journal HH_WinSaryoni 10/i, /AddItem "key_archcanon_private" 1/i], (c) => c.length === 0],
  failed: ['ordinators have failed', 'tholer saryoni', [/Journal HH_WinSaryoni 50/i], (c) => c.length === 0],
  robeMenu: ['control the ordinators', 'tholer saryoni', [/Choice "Yes, here it is\." 1/i], (c) => has(c, 'robe of st roris', 1)],
  robeGiven: ['control the ordinators', 'tholer saryoni', [/RemoveItem "Robe of St Roris" 1/i, /Journal HH_WinSaryoni 70/i], (c) => c.some((x) => x.fn === '50' && x.value === 1)],
  saryoniDone: ['control the ordinators', 'vedam dren', [/Journal HH_WinSaryoni 100/i], (c) => has(c, 'hh_winsaryoni', 70)],
  camonnaTake: ['camonna tong', 'vedam dren', [/Journal HH_WinCamonna 10/i], (c) => has(c, 'hh_winsaryoni', 100)],
  killedOrvas: ['camonna tong', 'vedam dren', [/Journal HH_WinCamonna 110/i, /PCRaiseRank "Hlaalu"\s*\|?\s*PCRaiseRank "Hlaalu"/i],
    (c) => c.some((x) => x.type === '6' && x.name === 'orvas dren druglord' && x.cmp === '2' && x.value === 0) && has(c, 'hh_winsaryoni', 100)],
  dealDone: ['camonna tong', 'vedam dren', [/Journal HH_WinCamonna 100/i, /PCRaiseRank "Hlaalu"\s*\|?\s*PCRaiseRank "Hlaalu"/i], (c) => has(c, 'hh_wincamonna', 50)],
  goSee: ['camonna tong', 'vedam dren', [/^$/], (c) => has(c, 'hh_wincamonna', 10)],
  deal: ['camonna tong', 'orvas dren druglord', [/Journal HH_WinCamonna 50/i], (c) => has(c, 'b6_drenhortator', 50) && has(c, 'hh_wincamonna', 10)],
};

test('s1182 on the retail masters: the INFOs, Vedam\'s order, the halls and the planner agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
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
  for (const [k, [topic, actor, result, filter]] of Object.entries(LINES)) {
    const info = db.dials.get(topic)?.infos.get(id(k));
    assert.ok(info, `INFO ${k} (${id(k)}) is not in "${topic}"`);
    assert.equal(info.actor, actor, `INFO ${k} is said by ${info.actor}`);
    for (const r of result) srcMatch(info.result.replace(/\r?\n/g, ' | ').trim(), r, `INFO ${k}: result ${JSON.stringify(info.result)}`);
    assert.ok(filter(info.conds), `INFO ${k}'s filter: ${JSON.stringify(info.conds)}`);
  }
  // The Hlaalu rank lines: pcRank 7 (the scenario's 8, 1-based) for the take and Tholer's first line;
  // the Orvas-is-dead line is for Hlaalu members.
  for (const k of ['saryoniTake', 'failed']) assert.equal(ex.infos.get(id(k))?.pcRank, 7, `INFO ${k}'s PC rank`);
  assert.equal(db.dials.get('camonna tong')!.infos.get(id('killedOrvas'))!.pcFaction, 'hlaalu');
  srcMatch(s, /faction: 'hlaalu', rank: 8,/);
  // Vedam's order: the dead line answers before the deal line and the go-and-see line, and the take
  // line comes last.
  const order = ex.order.get('camonna tong')!.list;
  const at = (k: string) => order.indexOf(id(k));
  assert.ok(at('killedOrvas') < at('dealDone') && at('dealDone') < at('goSee') && at('goSee') < at('camonnaTake'), `Vedam's "camonna tong" order: ${['killedOrvas', 'dealDone', 'goSee', 'camonnaTake'].map(at).join(', ')}`);
  const tholer = ex.order.get('control the ordinators')!.list;
  assert.ok(tholer.indexOf(id('robeGiven')) < tholer.indexOf(id('robeMenu')), 'the choice answer comes before the menu');
  // Halls and placements.
  const halls = [...s.matchAll(/name: (?:"([^"]+)"|'([^']+)'), at: \[[^\]]+\], via: '([^']+)'/g)].map((m) => [m[1] ?? m[2]!, m[3]!] as const);
  assert.equal(halls.length, 3, 'three halls are read');
  for (const [name, via] of halls) assert.ok((db.refsById.get(via) ?? []).some((r) => r.cell === name.toLowerCase()), `${via} has a ref in "${name}"`);
  for (const [npc, cell] of [['vedam dren', 'ebonheart, grand council chambers'], ['tholer saryoni', 'vivec, high fane'], ['orvas dren druglord', "dren plantation, dren's villa"]]) {
    assert.deepEqual((db.refsById.get(npc!) ?? []).map((r) => r.cell), [cell], `${npc} is placed once, in "${cell}"`);
  }
  // The planner walks HH_WinSaryoni the scenario's way, and HH_WinCamonna's take and deal too.
  const plans = buildPlans(files, { quests: /^hh_win(saryoni|camonna)$/ }).plans;
  const step = (q: string, st: number) => plans.find((p) => p.id === q)?.steps.find((x) => x.stage === st);
  assert.equal(step('hh_winsaryoni', 10)?.expectInfo, id('saryoniTake'));
  assert.deepEqual(step('hh_winsaryoni', 10)?.seams?.map((x) => [x.k, x.id, x.rank]), [['faction', 'hlaalu', 8]]);
  assert.equal(step('hh_winsaryoni', 50)?.expectInfo, id('failed'));
  assert.equal(step('hh_winsaryoni', 70)?.expectInfo, id('robeMenu'));
  assert.deepEqual(step('hh_winsaryoni', 70)?.choices?.map((c) => [c.n, c.expectInfo]), [[1, id('robeGiven')]]);
  assert.deepEqual(step('hh_winsaryoni', 70)?.seams?.map((x) => [x.k, x.id]), [['item', 'robe of st roris']]);
  assert.equal(step('hh_winsaryoni', 100)?.expectInfo, id('saryoniDone'));
  assert.equal(step('hh_wincamonna', 10)?.expectInfo, id('camonnaTake'));
  assert.equal(step('hh_wincamonna', 50)?.expectInfo, id('deal'));
  assert.deepEqual(step('hh_wincamonna', 50)?.seams?.map((x) => [x.k, x.quest, x.value]), [['journal', 'b6_drenhortator', 50]]);
  assert.equal(step('hh_wincamonna', 100)?.expectInfo, id('dealDone'));
});
