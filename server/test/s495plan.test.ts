// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s495 plays the Fighters' and the Thieves' last contracts on the one Sjoring Hard-Heart
// for two players. Its clicks name INFO ids read from Morrowind.esm, its trips run a script line on
// a door of each hall, and its central finding is that Stacey's pay lines want Sjoring DEAD for the
// asker. This pins, without a browser: the scenario's shape (a unique id, the JOURNEY.md row, the
// seams), and on the retail masters (skipped without them) each INFO's speaker, filter and result,
// that each hall holds the door the trip runs on and Sjoring stands near the arrival spot, and that
// the matrix planner plays both contracts with the same lines and seams.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's495-hard-heart-two-guilds.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s495: one scenario of that id, a Fighter and a Thief, the pay asked before B\'s own kill, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s495-/.test(f)), ['s495-hard-heart-two-guilds.mjs']);
  const s = src();
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /await member\(ctx, a, FG\);\s+await member\(ctx, b, TG\);/, 'A is the Fighter, B the Thief');
  srcMatch(s, /seam\(ctx, c, `\$\{g\.faction\} rank/, 'the rank and the contract before are logged seams');
  srcMatch(s, /seam\(ctx, c, `from "\$\{from\.name\}" to "\$\{to\.name\}" by PositionCell/, 'the trips are logged seams');
  // Step 3 comes before B's kill: B asks Stacey with only A's kill behind it.
  const ask = s.indexOf('// --- 3. B asks Stacey'), killB = s.indexOf('killUntil(ctx, b, SJORING');
  assert.ok(ask > 0 && killB > ask, 'B asks Stacey before its own kill');
  srcMatch(s, /heard\.includes\(INFO\.tgPay\) \|\| heard\.includes\(INFO\.tgPayUnasked\)/);
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  srcMatch(journey, /^\| s495 \| s495-hard-heart-two-guilds\.mjs \|/m, 'JOURNEY.md has the s495 row');
});

type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; result: string; pcFaction?: string; conds: Cond[] };
const dead = (c: Cond[]) => c.some((x) => x.fn === 'DX' && x.name === 'sjoring hard-heart' && x.value === 1);
const job = (q: string, v: number) => (c: Cond[]) => c.some((x) => x.fn === 'JX' && x.name === q && x.value === v);

test('s495 on the retail masters: the INFOs, the halls and the planner agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    dials: Map<string, { infos: Map<string, Info> }>; refsById: Map<string, { refKey: string; cell: string }[]>; placed: Map<string, { id: string; cell: string; pos: number[] }> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: { id: string; steps: { stage: number; npc?: string; cell?: string; expectInfo?: string; seams?: { k: string; [x: string]: unknown }[] }[] }[] } };
  const files = defaultContentList(MW!);
  const db = load(files);
  const s = src();
  const id = (k: string) => new RegExp(`${k}: '(\\d+)'`).exec(s)![1]!;
  const lines: [string, string, (c: Cond[]) => boolean, RegExp[]][] = [
    ['fgTake', 'persius mercius', job('fg_killcronies', 100), [/AddItem "Key_Persius Mercius" 1/i, /Journal FG_KillHardHeart 10/i]],
    ['fgPay', 'persius mercius', (c) => dead(c) && job('fg_killhardheart', 10)(c), [/Journal FG_KillHardHeart 100/i, /PCRaiseRank\s+PCRaiseRank/i]],
    ['tgTake', 'stacey', job('tg_killienith', 100), [/Journal TG_KillHardHeart 10/i]],
    ['tgPay', 'stacey', (c) => dead(c) && job('tg_killhardheart', 10)(c), [/Journal TG_KillHardHeart 100/i, /AddItem Skeleton_key 1/i]],
    ['tgPayUnasked', 'stacey', (c) => dead(c) && job('tg_killhardheart', 0)(c), [/Journal TG_KillHardHeart 100/i]],
  ];
  for (const [k, actor, cond, result] of lines) {
    const info = db.dials.get('sjoring hard-heart')?.infos.get(id(k));
    assert.ok(info, `INFO ${id(k)} (${k}) is in the topic "sjoring hard-heart"`);
    assert.equal(info.actor, actor, `${k} is ${actor}'s`);
    assert.ok(cond(info.conds), `${k}: its filter ${JSON.stringify(info.conds)}`);
    for (const re of result) srcMatch(info.result, re, `${k}: ${JSON.stringify(info.result)}`);
  }
  // The halls: each trip's door stands in the hall it leaves; Sjoring stands near the arrival spot.
  const halls: Record<string, { name: string; at: number[]; via: string }> = {};
  for (const m of s.matchAll(/(\w+): \{ name: '([^']+)', at: \[(-?\d+), (-?\d+), (-?\d+)\], via: '([^']+)' \}/g)) halls[m[1]!] = { name: m[2]!, at: [Number(m[3]), Number(m[4]), Number(m[5])], via: m[6]! };
  assert.deepEqual(Object.keys(halls).sort(), ['aldruhnFG', 'books', 'vivecFG']);
  for (const h of Object.values(halls)) {
    assert.ok((db.refsById.get(h.via) ?? []).some((r) => r.cell === h.name.toLowerCase()), `${h.via} has a ref in "${h.name}" for the trip's script line`);
  }
  const sj = (db.refsById.get('sjoring hard-heart') ?? []).map((r) => db.placed.get(r.refKey)!);
  assert.equal(sj.length, 1, 'one Sjoring Hard-Heart');
  assert.equal(sj[0]!.cell, 'vivec, guild of fighters');
  assert.ok(Math.hypot(sj[0]!.pos[0]! - halls.vivecFG!.at[0]!, sj[0]!.pos[1]! - halls.vivecFG!.at[1]!) < 150, 'A and B arrive beside him');
  const plans = buildPlans(files, { quests: /^(fg|tg)_killhardheart$/ }).plans;
  const step = (q: string, st: number) => plans.find((p) => p.id === q)?.steps.find((x) => x.stage === st);
  assert.equal(step('fg_killhardheart', 10)?.expectInfo, id('fgTake'));
  assert.equal(step('fg_killhardheart', 100)?.expectInfo, id('fgPay'));
  assert.equal(step('tg_killhardheart', 10)?.expectInfo, id('tgTake'));
  assert.equal(step('tg_killhardheart', 100)?.expectInfo, id('tgPay'));
  assert.deepEqual(step('fg_killhardheart', 10)?.seams?.filter((x) => x.k === 'faction'), [{ k: 'faction', id: 'fighters guild', rank: 8 }]);
  assert.deepEqual(step('tg_killhardheart', 10)?.seams?.filter((x) => x.k === 'faction'), [{ k: 'faction', id: 'thieves guild', rank: 1 }]);
  assert.ok(step('tg_killhardheart', 100)?.seams?.some((x) => x.k === 'dead' && x.npc === 'sjoring hard-heart'), 'the planner kills the same Sjoring');
  for (const [g, rank] of [['FG', 8], ['TG', 1]] as const) srcMatch(s, new RegExp(`${g} = \\{ faction: '[a-z ]+', rank: ${rank},`), `${g}'s rank is the planner's`);
});
