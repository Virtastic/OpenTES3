// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1122 plays Ajira's stolen reports (MG_StolenReport) for two players on the OT3-511
// skeleton: both take the two placed books, each its own copy. Its clicks name INFO ids read from
// Morrowind.esm and its takes aim at two placed books; a wrong id or a moved book fails a harness
// run after an hour of baking. This pins, without a browser: the scenario's shape (the skeleton,
// a unique id, a JOURNEY.md row, the logged seam, B aiming at A's objects), and on the retail
// masters (skipped without them) each INFO's speaker, filter and result, the books' placement in
// Ajira's hall (unowned, one each, the ajiraReports enable script on both), the server's default
// quest-item list holding both, and the matrix planner's steps for the quest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1122-mages-stolen-reports.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s1122: one scenario of that id, on the _contract.mjs skeleton, the books taken by the hand, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1122-/.test(f)), ['s1122-mages-stolen-reports.mjs']);
  const s = src();
  assert.match(s, /from '\.\/_contract\.mjs'/, 'built on the OT3-511 skeleton');
  assert.match(s, /faction: 'mages guild'/);
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /QUEST = 'mg_stolenreport', BEFORE = 'mg_flowers'/);
  assert.match(s, /seam\(ctx, c, `\$\{BEFORE\} 100 by the quest: hook/, 'the contract before is a logged seam');
  // The books go through the hand's path (takeref: + the window's Take), never give:.
  assert.match(s, /c\.cmd\(`takeref:\$\{aim \? `#\$\{aim\}` : rec\}`\)/);
  assert.match(s, /bot\(c, 'take'/);
  assert.doesNotMatch(s, /handOver\(|give:/, 'the reports are never handed over by give:');
  // B aims at the very objects A took.
  assert.match(s, /h\.who === 'b' \? picked\.get\(rec\) : null/);
  assert.match(s, /stage: 100,\s+takes: REPORTS\.map\(\(r\) => \[r, 1\]\), gets: REWARDS/);
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.match(journey, /^\| s1122 \| s1122-mages-stolen-reports\.mjs \|/m, 'JOURNEY.md has the s1122 row');
});

type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; result: string; pcFaction?: string; conds: Cond[] };

test('s1122 on the retail masters: the INFOs, the books and the planner agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    dials: Map<string, { infos: Map<string, Info> }>; refsById: Map<string, { refKey: string; cell: string }[]>;
    placed: Map<string, { id: string; cell: string; pos: number[] }>; scripts: Map<string, string>; attached: Map<string, string[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: { id: string; steps: { stage: number; npc?: string; expectInfo?: string; choices?: { n: number; expectInfo: string }[]; seams?: { k: string; [x: string]: unknown }[] }[] }[] } };
  const files = defaultContentList(MW!);
  const db = load(files);
  const s = src();
  const id = (k: string) => new RegExp(`${k}: '(\\d+)'`).exec(s)![1]!;
  const topic = db.dials.get('stolen reports')!;
  const line = (k: string) => { const i = topic.infos.get(id(k)); assert.ok(i, `INFO ${id(k)} (${k}) is in the topic "stolen reports"`); assert.equal(i.actor, 'ajira', `${k} is Ajira's`); return i; };
  const journal = (c: Cond[], q: string, v: number) => c.some((x) => x.fn === 'JX' && x.name === q && x.value === v);

  const take = line('take');
  assert.ok(journal(take.conds, 'mg_flowers', 100), `take: filters on MG_Flowers 100 (${JSON.stringify(take.conds)})`);
  assert.equal(take.pcFaction, 'mages guild', 'take: for a Mages Guild member');
  assert.match(take.result, /Journal MG_StolenReport 10\b/i);
  const menu = line('menu');
  assert.ok(journal(menu.conds, 'mg_stolenreport', 10), `menu: at MG_StolenReport >= 10 (${JSON.stringify(menu.conds)})`);
  assert.match(menu.result, /Choice "Yes, here they are\." 1/i);
  const paid = line('paid');
  for (const r of ['bk_ajira1', 'bk_ajira2']) assert.ok(paid.conds.some((x) => x.type === '5' && x.name === r), `paid: needs ${r} held`);
  assert.ok(paid.conds.some((x) => x.type === '1' && x.fn === '50' && x.value === 1), 'paid: the answer to choice 1');
  assert.match(paid.result, /Journal MG_StolenReport 100/i);
  for (const r of ['bk_Ajira1', 'bk_Ajira2']) assert.match(paid.result, new RegExp(`RemoveItem "${r}" 1`, 'i'));
  // The rewards the scenario expects are the line's AddItems, with their counts.
  const rewards = [...s.matchAll(/\['(p_[a-z_ ]+)', (\d)\]/g)].map((m) => [m[1]!, Number(m[2])] as const);
  assert.equal(rewards.length, 4);
  for (const [item, n] of rewards) assert.match(paid.result, new RegExp(`AddItem "?${item}"? ${n}\\b`, 'i'), `paid: adds ${n} ${item}`);

  // The books: one each, in Ajira's hall, under the enable script that keys on the journal.
  for (const r of ['bk_ajira1', 'bk_ajira2']) {
    const refs = (db.refsById.get(r) ?? []).map((x) => db.placed.get(x.refKey)!);
    assert.equal(refs.length, 1, `one ${r} placed`);
    assert.equal(refs[0]!.cell, 'balmora, guild of mages', `${r} lies in Ajira's hall`);
    assert.deepEqual(db.attached.get('ajirareports')?.includes(r), true, `${r} carries ajiraReports`);
  }
  const script = db.scripts.get('ajirareports')!.replace(/;.*$/gm, '');
  assert.match(script, /GetJournalIndex MG_StolenReport > 0\s*\)\s*Set doOnce to 2\s*Enable/i, 'the books are enabled once the character is on the quest');
  assert.match(script, /Set doOnce to 1\s*Disable/i, 'and disabled before');
  // The phase tables (scan-quests.mjs phase-refs.json) key both books' enable on the quest.
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { refs: Record<string, Record<string, { id: string; ops: string[]; stages: string[] }>> } };
  const phase = Object.values(scan(files).refs['balmora, guild of mages'] ?? {});
  for (const r of ['bk_ajira1', 'bk_ajira2']) {
    const x = phase.find((y) => y.id === r);
    assert.ok(x && x.ops.includes('enable') && x.stages.some((st) => st.startsWith('mg_stolenreport:')), `phase-refs.json keys ${r}'s enable on MG_StolenReport (${JSON.stringify(x)})`);
  }
  // The server's default quest items hold both (the per-character copy rule).
  const ct = readFileSync(join(ROOT, 'server', 'src', 'core', 'content-table.ts'), 'utf8');
  assert.match(ct, /'bk_ajira1', 'bk_ajira2'/, 'DEFAULT_QUEST_ITEMS lists both reports');

  // The planner plays the same lines (the matrix's mg_stolenreport row).
  const plan = buildPlans(files, { quests: /^mg_stolenreport$/ }).plans.find((p) => p.id === 'mg_stolenreport')!;
  const step = (st: number) => plan.steps.find((x) => x.stage === st);
  assert.equal(step(10)?.expectInfo, id('take'));
  assert.equal(step(100)?.expectInfo, id('menu'));
  assert.deepEqual(step(100)?.choices?.map((c) => [c.n, c.expectInfo]), [[1, id('paid')]]);
  assert.deepEqual(step(10)?.seams?.find((x) => x.k === 'journal'), { k: 'journal', quest: 'mg_flowers', value: 100 }, 'the planner seams the same contract before');
});
