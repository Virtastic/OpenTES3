// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1184 sends a Hlaalu (HH_DestroyIndarysManor) and a Telvanni (HT_AttackIndarys) after
// the same rival stronghold lord, Banden Indarys. Its leak check rests on the ORDER of the
// "banden indarys" lines (Aryon's "already dead?" line answers before his take line), on Banden
// being hostile by default (a shared-world fight) and a quest kill target (the 2 h reset the
// scenario waits out), and on his script showing him to every non-Redoran. This pins, without a
// browser, the scenario's shape and, on the retail masters (skipped without them), the five INFOs,
// that order, his AI Fight, his script, the halls' doors and placements, and
// the planner's steps and seams for both quests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1184-rival-stronghold-lord-two-houses.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s1184: one scenario of that id, two Houses after one lord, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1184-/.test(f)), ['s1184-rival-stronghold-lord-two-houses.mjs']);
  const s = src();
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /export const serverEnv = scriptClassesEnv/, 'the scanner\'s tables: he is a kill target');
  srcMatch(s, /await killLord\(ctx, a\);[\s\S]*converse\(ctx, b, TELVANNI\.patron, \[\{ topic: TOPIC \}\]\)[\s\S]*await killLord\(ctx, b\);/, 'B asks Aryon after A\'s kill and before its own');
  srcMatch(s, /if \(said\.includes\(INFO\.htEarly\)\) f\.add/, 'the dead-count leak is a finding');
  srcMatch(s, /const RESET_HOURS = 2;/, 'worldstate.ts UNIQUE_RESET_HOURS');
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  srcMatch(journey, /^\| s1184 \| s1184-rival-stronghold-lord-two-houses\.mjs \|/m, 'JOURNEY.md has the s1184 row');
});

type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; result: string; pcFaction?: string; conds: Cond[] };
type Step = { stage: number; act: string; npc?: string; topic?: string | null; expectInfo?: string; seams?: { k: string; [x: string]: unknown }[] };

const dead = (c: Cond[], cmp: string, v: number) => c.some((x) => x.type === '6' && x.name === 'banden indarys' && x.cmp === cmp && x.value === v);
const journal = (c: Cond[], q: string, cmp: string, v: number) => c.some((x) => x.type === '4' && x.name === q && x.cmp === cmp && x.value === v);
const LINES: Record<string, [string, RegExp[], (c: Cond[]) => boolean]> = {
  hhTake: ['crassius curio', [/Journal HH_DestroyIndarysManor 10/i], (c) => journal(c, 'hh_nordsmugglers', '3', 100) && journal(c, 'hh_stronghold', '3', 100)],
  hhPaid: ['crassius curio', [/Journal HH_DestroyIndarysManor 100/i, /AddItem Gold_001 1000/i], (c) => dead(c, '3', 1) && journal(c, 'hh_destroyindarysmanor', '3', 10)],
  htEarly: ['aryon', [/Journal HT_AttackIndarys 100/i], (c) => dead(c, '2', 0) && journal(c, 'ht_attackindarys', '0', 0)],
  htPaid: ['aryon', [/Journal HT_AttackIndarys 100/i], (c) => dead(c, '2', 0) && journal(c, 'ht_attackindarys', '3', 10)],
  htTake: ['aryon', [/Journal HT_AttackIndarys 10/i], (c) => journal(c, 'ht_attackrethan', '3', 100) && !c.some((x) => x.type === '6')],
};

test('s1184 on the retail masters: the INFOs, their order, Banden\'s data, the halls and the planner agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    dials: Map<string, { infos: Map<string, Info> }>; scripts: Map<string, string>; attached: Map<string, string[]>;
    refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { buildPlans, loadExtras } = await import('../tools/quest-plans.mjs' as string) as {
    buildPlans: (f: string[], o: object) => { plans: { id: string; steps: Step[] }[] };
    loadExtras: (f: string[]) => { order: Map<string, { list: string[] }> } };
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b: Buffer) => string; sub: (r: unknown, k: string) => Buffer | undefined };
  const files = defaultContentList(MW!);
  const db = load(files);
  const s = src();
  const id = (k: string) => new RegExp(`\\b${k}: '(\\d+)'`).exec(s)![1]!;
  const dial = db.dials.get('banden indarys')!;
  for (const [k, [actor, result, filter]] of Object.entries(LINES)) {
    const info = dial.infos.get(id(k));
    assert.ok(info, `INFO ${k} (${id(k)}) is not in "banden indarys"`);
    assert.equal(info.actor, actor, `INFO ${k} is said by ${info.actor}`);
    for (const r of result) srcMatch(info.result, r, `INFO ${k}: result ${JSON.stringify(info.result)}`);
    assert.ok(filter(info.conds), `INFO ${k}'s filter: ${JSON.stringify(info.conds)}`);
    if (actor === 'aryon') assert.equal(info.pcFaction, 'telvanni');
  }
  const order = loadExtras(files).order.get('banden indarys')!.list;
  const at = (k: string) => order.indexOf(id(k));
  assert.ok(at('htEarly') < at('htPaid') && at('htPaid') < at('htTake'), 'Aryon\'s dead lines answer before his take line');
  assert.ok(at('hhPaid') < at('hhTake'), 'Crassius\'s paying line answers before his take line');
  // Banden: hostile by default (the shared-world rule), shown to non-Redoran, a kill target of both.
  let fight = -1;
  for (const rec of readRecords(files[0]!)) {
    if (rec.type === 'NPC_' && zstr(sub(rec, 'NAME')!).toLowerCase() === 'banden indarys') fight = sub(rec, 'AIDT')![2]!;
  }
  assert.ok(fight >= 80, `Banden's AI Fight is ${fight}: the scenario assumes a hostile-by-default (shared-world) fight`);
  assert.deepEqual(db.attached.get('bandenindarysscript'), ['banden indarys']);
  srcMatch(String(db.scripts.get('bandenindarysscript')), /if \( GetPCRank "Redoran" == -1 \)\s+Enable\s+else\s+Disable/i);
  assert.deepEqual((db.refsById.get('banden indarys') ?? []).map((r) => r.cell), ['indarys manor']);
  // Halls.
  const halls = [...s.matchAll(/name: (?:"([^"]+)"|'([^']+)'), at: \[[^\]]+\], via: '([^']+)'/g)].map((m) => [m[1] ?? m[2]!, m[3]!] as const);
  assert.equal(halls.length, 3, 'three halls are read');
  for (const [name, via] of halls) assert.ok((db.refsById.get(via) ?? []).some((r) => r.cell === name.toLowerCase()), `${via} has a ref in "${name}"`);
  for (const [npc, cell] of [['crassius curio', 'vivec, curio manor'], ['aryon', "tel vos, aryon's chambers"]]) {
    assert.deepEqual((db.refsById.get(npc!) ?? []).map((r) => r.cell), [cell], `${npc} is placed once, in "${cell}"`);
  }
  // The planner: the same take and pay lines, the same seams.
  const plans = buildPlans(files, { quests: /^(hh_destroyindarysmanor|ht_attackindarys)$/ }).plans;
  const step = (q: string, st: number) => plans.find((p) => p.id === q)?.steps.find((x) => x.stage === st);
  assert.equal(step('hh_destroyindarysmanor', 10)?.expectInfo, id('hhTake'));
  assert.deepEqual(step('hh_destroyindarysmanor', 10)?.seams?.map((x) => [x.quest, x.value]).sort(), [['hh_nordsmugglers', 100], ['hh_stronghold', 100]]);
  assert.equal(step('hh_destroyindarysmanor', 100)?.expectInfo, id('hhPaid'));
  assert.equal(step('ht_attackindarys', 10)?.expectInfo, id('htTake'));
  assert.deepEqual(step('ht_attackindarys', 10)?.seams?.map((x) => [x.k, x.quest ?? x.id, x.value ?? x.rank]).sort(), [['faction', 'telvanni', 7], ['journal', 'ht_attackrethan', 100]],
    'the plan takes the rank at which Aryon first names the errand; the line itself asks for a member, which is what the scenario makes them');
  assert.equal(step('ht_attackindarys', 100)?.expectInfo, id('htPaid'));
  for (const q of ['hh_destroyindarysmanor', 'ht_attackindarys']) {
    assert.deepEqual(step(q, 100)?.seams?.map((x) => [x.k, x.npc]), [['dead', 'banden indarys']], `${q} 100 needs Banden dead: the scenario's kill`);
  }
});
