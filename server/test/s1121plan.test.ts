// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1121 plays the Fighters Guild's road to Master through Stacey (FG_BigBosses, then
// Persius's unasked FG_KillHardHeart pay) for two players, with B a Thief who still needs Stacey
// and a Fighter who must not be made Master for A's kill. This pins, without a browser: the
// scenario's shape (a unique id, the JOURNEY.md row, the logged seams, the order of the beats), and
// on the retail masters (skipped without them) each INFO's speaker, filter and result; by the
// engine's INFO order that A at rank 9 hears the job and, with Stacey dead, the answer that turns
// Sjoring on the player; that Persius gives a Fighter whose world has Sjoring dead the UNASKED
// pay, and gives B (Sjoring alive) no pay at all; that Stacey gives a Thief with TG_KillIenith 100
// the last contract; the two victims' refs and halls, the arrival spots and via refs; and the
// matrix planner's steps for FG_BigBosses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { infoOrder, type Ask } from './infoorder';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1121-fighters-master-thief.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');
type Hall = { name: string; at: number[]; via: string };
const scenario = async () => await import(pathToFileURL(FILE).href) as {
  SJORING: string; STACEY: string; PERSIUS: string; QUEST: string; MASTER: string; TG_LAST: string; TG_BEFORE: [string, number];
  A_RANK: number; B_FG_RANK: number; B_TG_RANK: number;
  INFO: Record<'take' | 'told' | 'tgTake' | 'masterUnasked' | 'masterAsked', string>; HALL: Record<string, Hall>; REFS: Record<'stacey' | 'sjoring', string> };

test('s1121: one scenario of that id, the beats in order, the seams logged, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1121-/.test(f)), ['s1121-fighters-master-thief.mjs']);
  const s = src();
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /seam\(ctx, a, `fighters guild rank \$\{A_RANK\} by the faction: hook/);
  assert.match(s, /seam\(ctx, b, `thieves guild rank \$\{B_TG_RANK\} and fighters guild rank \$\{B_FG_RANK\}/);
  assert.match(s, /stageByHook\(ctx, b, TG_BEFORE\[0\], TG_BEFORE\[1\]/);
  const order = ['kill(ctx, f, a, STACEY)', 'converse(ctx, b, STACEY', "expectInfo: INFO.told", 'kill(ctx, f, a, SJORING', 'expectInfo: INFO.masterUnasked', 'talkTo(ctx, b, PERSIUS'].map((k) => s.indexOf(k));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]!)), `the beats run in order: ${order.join(', ')}`);
  // OT3-1476: Sjoring's fork opens on the told line's StartCombat, before any blow: the scenario
  // looks for it from a mark taken before that converse, not from kill()'s own start.
  const mark = s.indexOf("const forksTold = srvEvents(ctx, 'phase.fork').length"), told = s.indexOf('expectInfo: INFO.told');
  assert.ok(mark > 0 && mark < told, 'the fork mark is taken before Sjoring hears he is told');
  assert.match(s, /kill\(ctx, f, a, SJORING, forksTold\)/);
  assert.match(s, /hb\.includes\(INFO\.masterUnasked\) \|\| hb\.includes\(INFO\.masterAsked\)/, 'a pay to B is a finding');
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.match(journey, /^\| s1121 \| s1121-fighters-master-thief\.mjs \|/m, 'JOURNEY.md has the s1121 row');
});

test('s1121 on the retail masters: the lines, the engine\'s order, the victims and the planner agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { db, qp, files, first, info } = await infoOrder(MW!);
  const S = await scenario();
  const take = info('master thief', S.INFO.take)!, told = info('master thief', S.INFO.told)!;
  for (const i of [take, told]) { assert.ok(i); assert.equal(i.actor, S.SJORING); assert.equal(i.pcFaction, 'fighters guild'); }
  assert.match(take.result, /Journal FG_BigBosses 10\b/i);
  assert.match(told.result, /Journal FG_BigBosses 100/i);
  assert.match(told.result, /StartCombat Player/i, 'Sjoring turns on the player who tells him');
  assert.ok(told.conds.some((c) => c.type === '6' && c.name === S.STACEY && c.value === 1), 'the answer wants Stacey dead');
  const unasked = info(S.SJORING, S.INFO.masterUnasked)!, asked = info(S.SJORING, S.INFO.masterAsked)!;
  for (const i of [unasked, asked]) {
    assert.equal(i.actor, S.PERSIUS);
    assert.match(i.result, /Journal FG_KillHardHeart 100/i);
    assert.match(i.result, /PCRaiseRank\s+PCRaiseRank/i, 'two ranks: Master');
    assert.ok(i.conds.some((c) => c.type === '6' && c.name === S.SJORING && c.value === 1), `${i.id} wants Sjoring dead`);
  }
  const tg = info(S.SJORING, S.INFO.tgTake)!;
  assert.equal(tg.actor, S.STACEY);
  assert.match(tg.result, /Journal TG_KillHardHeart 10\b/i);

  const fighterA = (o: Partial<Ask> = {}): Ask => ({ npc: S.SJORING, cell: S.HALL.vivecFG!.name.toLowerCase(), member: { 'fighters guild': S.A_RANK - 1 }, disposition: 40, ...o });
  assert.equal(first('master thief', fighterA())?.id, S.INFO.take, 'A at rank 9 hears the job');
  assert.equal(first('master thief', fighterA({ journal: { fg_bigbosses: 10 }, dead: { stacey: 1 } }))?.id, S.INFO.told, 'with Stacey dead A hears the answer');
  assert.notEqual(first('master thief', fighterA({ member: { 'fighters guild': S.A_RANK - 2 } }))?.id, S.INFO.take, 'the job wants the rank the scenario seams');
  const aldruhn = S.HALL.aldruhnFG!.name.toLowerCase();
  const atPersius = (o: Partial<Ask>): Ask => ({ npc: S.PERSIUS, cell: aldruhn, member: { 'fighters guild': S.B_FG_RANK - 1 }, ...o });
  assert.equal(first(S.SJORING, atPersius({ member: { 'fighters guild': S.A_RANK - 1 }, journal: { fg_bigbosses: 100 }, dead: { 'sjoring hard-heart': 1 } }))?.id, S.INFO.masterUnasked, 'A, Sjoring dead and no job, is made Master by the unasked line');
  assert.equal(first(S.SJORING, atPersius({ member: { 'fighters guild': S.A_RANK - 1 }, journal: { fg_killhardheart: 10 }, dead: { 'sjoring hard-heart': 1 } }))?.id, S.INFO.masterAsked, 'a Fighter who took the job is paid by the other line');
  const bAnswer = first(S.SJORING, atPersius({ member: { 'fighters guild': S.B_FG_RANK - 1, 'thieves guild': S.B_TG_RANK - 1 } }))?.id;
  assert.ok(bAnswer !== S.INFO.masterUnasked && bAnswer !== S.INFO.masterAsked, `B, Sjoring alive, is not paid (answer ${bAnswer})`);
  const books = S.HALL.books!.name.toLowerCase();
  assert.equal(first(S.SJORING, { npc: S.STACEY, cell: books, member: { 'thieves guild': S.B_TG_RANK - 1, 'fighters guild': S.B_FG_RANK - 1 }, journal: { [S.TG_BEFORE[0]]: S.TG_BEFORE[1] } })?.id, S.INFO.tgTake,
    'Stacey gives a Thief with TG_KillIenith 100 the last contract');

  // The victims and the halls.
  for (const [rec, hall, ref] of [[S.STACEY, 'books', S.REFS.stacey], [S.SJORING, 'vivecFG', S.REFS.sjoring]] as const) {
    const refs = (db.refsById.get(rec) ?? []).map((r) => ({ ...r, ...db.placed.get(r.refKey)! }));
    assert.equal(refs.length, 1, `one ${rec}`);
    assert.equal(refs[0]!.refKey, ref);
    assert.equal(refs[0]!.cell, S.HALL[hall]!.name.toLowerCase());
    assert.ok(Math.hypot(refs[0]!.pos[0]! - S.HALL[hall]!.at[0]!, refs[0]!.pos[1]! - S.HALL[hall]!.at[1]!) < 150, `the arrival spot is beside ${rec}`);
  }
  const persius = (db.refsById.get(S.PERSIUS) ?? []).map((r) => db.placed.get(r.refKey)!);
  assert.equal(persius[0]!.cell, aldruhn);
  assert.ok(Math.hypot(persius[0]!.pos[0]! - S.HALL.aldruhnFG!.at[0]!, persius[0]!.pos[1]! - S.HALL.aldruhnFG!.at[1]!) < 150, 'the arrival spot is beside Persius');
  for (const h of Object.values(S.HALL)) assert.ok((db.refsById.get(h.via) ?? []).some((r) => r.cell === h.name.toLowerCase()), `${h.via} has a ref in "${h.name}"`);
  // The matrix's FG_BigBosses plan plays the same lines.
  const plan = qp.buildPlans(files, { quests: /^fg_bigbosses$/ }).plans.find((p) => p.id === 'fg_bigbosses')!;
  const step = (st: number) => plan.steps.find((x) => x.stage === st);
  assert.equal(step(10)?.expectInfo, S.INFO.take);
  assert.equal(step(100)?.expectInfo, S.INFO.told);
  assert.deepEqual(step(10)?.seams?.filter((x) => x.k === 'faction'), [{ k: 'faction', id: 'fighters guild', rank: S.A_RANK }]);
  assert.ok(step(100)?.seams?.some((x) => x.k === 'dead' && x.npc === S.STACEY && x.refKey === S.REFS.stacey), 'the planner kills the same Stacey');
});

// OT3-1457: Sjoring's own script makes his killer Master (OnDeath: GetPCRank "Fighters Guild" >= 7,
// PCRaiseRank twice), so A reaches Persius already at the top rank and his two PCRaiseRank give
// nothing. The scenario asserted a rise at Persius and failed every run (rank 10 before him).
test('s1121/s495: Sjoring\'s death makes A Master; the scenarios expect Master at Persius, not a rise past it', { skip }, () => {
  for (const f of ['s1121-fighters-master-thief.mjs', 's495-hard-heart-two-guilds.mjs']) {
    const s = readFileSync(join(DIR, f), 'utf8');
    assert.match(s, /export const FG_MASTER = 10;/, `${f} names the top rank`);
    assert.doesNotMatch(s, /rank did not rise with Persius/, `${f} no longer wants a rise past Master`);
  }
});

test('s1121 on the retail masters: sjoringScript raises a killer of rank >= 7 two ranks on his death', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { db } = await infoOrder(MW!) as unknown as { db: { scripts: Record<string, string> | Map<string, string> } };
  const sc = db.scripts instanceof Map ? db.scripts.get('sjoringscript') : db.scripts['sjoringscript'];
  assert.ok(sc, 'sjoringScript exists');
  assert.match(sc!, /OnDeath\s*==\s*1[\s\S]*GetPCRank\s+"Fighters Guild"\s*>=\s*7[\s\S]*PCRaiseRank\s+PCRaiseRank/i);
  const S = await scenario() as unknown as { A_RANK: number };
  assert.ok(S.A_RANK - 1 >= 7, 'A (0-based rank) is in reach of the OnDeath raise');
});
