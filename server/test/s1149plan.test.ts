// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1149 plays the Imperial Legion's promotions for two players (General Darius's real
// "advancement", each step paid in armor). This pins, without a browser, its shape and, on the
// retail masters, every INFO it expects; Darius's first "advancement" line for each rank and
// standing in the engine's order (the generic Legion officer lines he says as a rank-7 member);
// that the seams meet the Legion's rank 1 and 2 requirements; Darius's cell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { checkLines, checkShape, firstLine, placedAt, skipRetail, skipShape, source, MW, type Line } from './fullgameplan';

const ID = 's1149', FILE = 's1149-imperial-legion-promotions.mjs';

test('s1149: one scenario, the Legion promotions, documented in JOURNEY.md', { skip: skipShape(FILE) }, () => {
  const s = checkShape(ID, FILE);
  srcMatch(s, /FACTION = 'imperial legion', DARIUS = 'general darius', CELL = 'Gnisis, Madach Tradehouse'/);
  for (const [k, v] of [['endurance', 40], ['personality', 40], ['longblade', 25]] as const) srcMatch(s, new RegExp(`setStat\\(ctx, c, '(attr|skill)', '${k}', ${v}, why\\)`), `the ${k} seam`);
  srcMatch(s, /ModPCFacRep 10 "Imperial Legion"/);
});

const fn = (n: number, v: number) => (c: { type: string; fn: string; value: number | null }[]) => c.some((x) => x.type === '1' && Number(x.fn) === n && x.value === v);
const LINES: Record<string, Line> = {
  '23219116441422357': { topic: 'advancement', actor: null, result: [/PCRaiseRank "Imperial Legion"/i, /additem "imperial shield" 1/i], cond: fn(2, 3), why: 'PC rank 0: promoted, the shield' },
  '326478402283706212': { topic: 'advancement', actor: null, result: [/PCRaiseRank "Imperial Legion"/i, /additem "imperial cuirass_armor" 1/i], cond: fn(2, 3), why: 'PC rank 1: promoted, the cuirass' },
  '2330319711296419700': { topic: 'advancement', actor: null, result: [/^\s*$/], cond: fn(2, 0), why: 'refused: neither' },
  '18353261331048130250': { topic: 'advancement', actor: null, result: [/^\s*$/], cond: fn(2, 1), why: 'refused: reputation' },
  '2694017565242772001': { topic: 'advancement', actor: null, result: [/^\s*$/], cond: fn(2, 2), why: 'refused: skills' },
};

test('s1149 on the retail masters: every INFO it quotes is the line its comment names', { skip: skipRetail(FILE) }, async () => {
  await checkLines(source(FILE), LINES);
});

test("s1149 on the retail masters: Darius's first \"advancement\" line for each rank and standing", { skip: skipRetail(FILE) }, async () => {
  const D = 'general darius';
  const st = (rankReq: number, pcRank: number) => ({ cell: 'gnisis, madach tradehouse', disposition: 50, pcFaction: 'imperial legion', pcRank, globals: { expimperiallegion: 0 }, fns: { 2: rankReq, 46: 1, 39: 0 } });
  assert.equal(await firstLine('advancement', D, st(3, 0)), '23219116441422357', 'rank 0, both met: the shield');
  assert.equal(await firstLine('advancement', D, st(3, 1)), '326478402283706212', 'rank 1, both met: the cuirass');
  assert.equal(await firstLine('advancement', D, st(0, 0)), '2330319711296419700');
  assert.equal(await firstLine('advancement', D, st(1, 0)), '18353261331048130250');
  assert.equal(await firstLine('advancement', D, st(2, 0)), '2694017565242772001');
  assert.equal((await placedAt(D)).cell, 'gnisis, madach tradehouse');
});

test("s1149 on the retail masters: the seams meet the Legion's rank 1 and 2 requirements", { skip: skipRetail(FILE) }, async () => {
  const { loadExtras, SKILLS, ATTRIBUTES } = await import('../tools/quest-plans.mjs' as string) as { SKILLS: string[]; ATTRIBUTES: string[]; loadExtras: (f: string[]) => { factions: Map<string, { attributes: number[]; skills: number[]; ranks: { attr1: number; attr2: number; primary: number; favoured: number; reputation: number }[] }> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const f = loadExtras(defaultContentList(MW!)).factions.get('imperial legion')!;
  assert.deepEqual(f.attributes.map((a) => ATTRIBUTES[a]), ['endurance', 'personality']);
  assert.ok(f.skills.map((x) => SKILLS[x]).includes('longblade'));
  for (const r of [1, 2]) {
    const need = f.ranks[r]!;
    assert.ok(40 >= need.attr1 && 40 >= need.attr2 && 25 >= need.primary && need.favoured === 0 && 10 >= need.reputation, `rank ${r}: ${JSON.stringify(need)}`);
  }
});
