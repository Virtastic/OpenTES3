// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1144 plays the Imperial Cult's ranks for two players: two promotions by Lalatia's real
// "advancement", the Maran Amulet her greeting gives at the third rank, once per character. This
// pins, without a browser, its shape and, on the retail masters, every INFO it expects; Lalatia's
// first "advancement" line for each RankRequirement and her first greeting for each rank and
// token stage (engine order); and that the seams meet the cult's rank 1 and rank 2 requirements.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { checkLines, checkShape, firstLine, journalCond, skipRetail, skipShape, source, MW, type Line } from './fullgameplan';

const ID = 's1144', FILE = 's1144-imperial-cult-ranks-and-tokens.mjs';

test('s1144: one scenario, the cult ranks and the Maran Amulet, documented in JOURNEY.md', { skip: skipShape(FILE) }, () => {
  const s = checkShape(ID, FILE);
  srcMatch(s, /FACTION = 'imperial cult', TOKEN = 'ic0_maran_token', AMULET = 'maran amulet'/);
  srcMatch(s, /export const managedPeer = true/);
  for (const [k, v] of [['personality', 40], ['willpower', 40], ['speechcraft', 30], ['unarmored', 15]] as const) {
    srcMatch(s, new RegExp(`setStat\\(ctx, c, '(attr|skill)', '${k}', ${v}, why\\)`), `the ${k} seam`);
  }
  srcMatch(s, /ModPCFacRep 10 "Imperial Cult"/);
});

const fn = (n: number, v: number) => (c: { type: string; fn: string; value: number | null }[]) => c.some((x) => x.type === '1' && Number(x.fn) === n && x.value === v);
const LINES: Record<string, Line> = {
  '824626281811019302': { topic: 'advancement', actor: 'lalatia varian', result: [/^\s*PCRaiseRank\s*\r?\n\s*Goodbye/i], cond: fn(2, 3), why: 'RankRequirement 3: promoted' },
  '901818461101694338': { topic: 'advancement', actor: 'lalatia varian', result: [/^\s*$/], cond: fn(2, 0), why: 'RankRequirement 0: refused' },
  '7122108372643522238': { topic: 'advancement', actor: 'lalatia varian', result: [/^\s*$/], cond: fn(2, 1), why: 'RankRequirement 1: refused (reputation)' },
  '2394357342382936': { topic: 'greeting 5', actor: 'lalatia varian', result: [/Journal IC0_Maran_token 5/i, /additem "Maran Amulet" 1/i], cond: journalCond('ic0_maran_token', 4, 5), why: 'the Maran Amulet at PC rank 2' },
};

test('s1144 on the retail masters: every INFO it quotes is the line its comment names', { skip: skipRetail(FILE) }, async () => {
  await checkLines(source(FILE), LINES);
});

test("s1144 on the retail masters: Lalatia's first \"advancement\" line for each standing, and her first greeting by rank and token", { skip: skipRetail(FILE) }, async () => {
  const L = 'lalatia varian';
  const adv = (rankReq: number, pcRank = 0) => ({ cell: 'ebonheart, imperial chapels', disposition: 50, pcFaction: 'imperial cult', pcRank, fns: { 2: rankReq, 46: 1, 39: 0 } });
  assert.equal(await firstLine('advancement', L, adv(3)), '824626281811019302', 'both requirements met: promoted');
  assert.equal(await firstLine('advancement', L, adv(3, 1)), '824626281811019302', 'the second promotion, from rank 1 (0-based)');
  assert.equal(await firstLine('advancement', L, adv(0)), '901818461101694338', 'neither met');
  assert.equal(await firstLine('advancement', L, adv(1)), '7122108372643522238', 'skills met, reputation not');
  const gr = (pcRank: number, token = 0) => ({ cell: 'ebonheart, imperial chapels', disposition: 50, pcFaction: 'imperial cult', pcRank, journal: { ic0_maran_token: token }, fns: { 39: 0 } });
  assert.equal(await firstLine('greeting 5', L, gr(2)), '2394357342382936', 'rank 2 (0-based), no token yet: the amulet');
  assert.notEqual(await firstLine('greeting 5', L, gr(0)), '2394357342382936', 'rank 0: no amulet');
  assert.notEqual(await firstLine('greeting 5', L, gr(1)), '2394357342382936', 'rank 1: no amulet');
  assert.notEqual(await firstLine('greeting 5', L, gr(2, 5)), '2394357342382936', 'the token given: no second amulet');
});

test("s1144 on the retail masters: the seams meet the cult's rank 1 and rank 2 requirements", { skip: skipRetail(FILE) }, async () => {
  const { loadExtras, SKILLS, ATTRIBUTES } = await import('../tools/quest-plans.mjs' as string) as { SKILLS: string[]; ATTRIBUTES: string[]; loadExtras: (f: string[]) => { factions: Map<string, { attributes: number[]; skills: number[]; ranks: { attr1: number; attr2: number; primary: number; favoured: number; reputation: number }[] }> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const f = loadExtras(defaultContentList(MW!)).factions.get('imperial cult')!;
  assert.deepEqual(f.attributes.map((a) => ATTRIBUTES[a]), ['personality', 'willpower']);
  const skills = f.skills.map((x) => SKILLS[x]);
  assert.ok(skills.includes('speechcraft') && skills.includes('unarmored'), `the cult's skills: ${skills.join(', ')}`);
  for (const r of [1, 2]) {
    const need = f.ranks[r]!;
    assert.ok(40 >= need.attr1 && 40 >= need.attr2, `rank ${r} attributes ${need.attr1}/${need.attr2}`);
    assert.ok(30 >= need.primary && 15 >= need.favoured, `rank ${r} skills ${need.primary}/${need.favoured}`);
    assert.ok(10 >= need.reputation, `rank ${r} reputation ${need.reputation}`);
  }
  // OT3-1460: the engine's own check (npcstats.cpp hasSkillsForRank): the faction skills sorted, the
  // best >= primary, the second AND the third >= favoured. Judge the scenario's setskill: seams with
  // every other skill at 0, so a seam set that leans on the character's defaults fails here.
  const seamed = new Map([...source(FILE).matchAll(/setStat\(ctx, c, 'skill', '(\w+)', (\d+)/g)].map((m) => [m[1]!, Number(m[2])]));
  const levels = skills.map((k) => seamed.get(k!) ?? 0).sort((x, y) => y - x);
  for (const r of [1, 2]) {
    const need = f.ranks[r]!;
    assert.ok(levels[0]! >= need.primary && levels[1]! >= need.favoured && levels[2]! >= need.favoured,
      `rank ${r}: the seamed faction skills ${levels.slice(0, 3).join('/')} miss ${need.primary}/${need.favoured}/${need.favoured}`);
  }
});
