// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1145 plays the Imperial Legion's knighthood (IL_KnightShield: the Lord's Mail, then
// Chrysamere, with Varus Vatinius) for two players on the _contract.mjs skeleton. This pins, without
// a browser, its shape and, on the retail masters, every INFO it expects; Varus's first "lord's
// mail" and "chrysamere" line for each state it reaches (engine order: a character holding the
// mail or the blade is answered by the hand-in menu, not "find it quickly"); the PC rank his lines
// ask for; the planner's steps; where Varus stands (the start cell).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { checkLines, checkShape, choiceCond, firstLine, journalCond, placedAt, plannerSteps, skipRetail, skipShape, source, type Line } from './fullgameplan';

const ID = 's1145', FILE = 's1145-imperial-legion-knight-shield.mjs';

test('s1145: one scenario, on the skeleton, Imperial Legion + IL_KnightShield, documented in JOURNEY.md', { skip: skipShape(FILE) }, () => {
  const s = checkShape(ID, FILE);
  srcMatch(s, /from '\.\/_contract\.mjs'/);
  srcMatch(s, /QUEST = 'il_knightshield', FACTION = 'imperial legion'/);
  srcMatch(s, /export const RANK = 8;/);
  srcMatch(s, /join: \{ npc: VARUS, seam: RANK/);
  srcMatch(s, /hand: \{ npc: VARUS, stage: 100, takes: \[\[BLADE, 1\]\]/);
});

const holds = (item: string) => (c: { type: string; name: string }[]) => c.some((x) => x.type === '5' && x.name === item);
const LINES: Record<string, Line> = {
  '15110249272105531728': { topic: "lord's mail", actor: 'varus vatinius', result: [/Journal "IL_KnightShield" 10/i], cond: (c) => c.length === 0, why: 'the take (PC rank >= 7)' },
  '3246322653208635335': { topic: "lord's mail", actor: 'varus vatinius', result: [/Choice "Give him the Lord's Mail\." 1/i], cond: holds('lords_cuirass_unique'), why: 'the mail held: menu' },
  '6618179852210128456': { topic: "lord's mail", actor: 'varus vatinius', result: [/Journal "IL_KnightShield" 50/i, /ModPCFacRep 5 "Imperial Legion"/i, /Player->RemoveItem "lords_cuirass_unique" 1/i, /Player->Additem "silver_dukesguard_cuirass" 1/i, /;PCRaiseRank/i], cond: choiceCond(1), why: 'choice 1: 50, reputation, the silver cuirass, no rank' },
  '31963175611400924827': { topic: 'chrysamere', actor: 'varus vatinius', result: [/Journal "IL_KnightShield" 60/i], cond: (c) => c.length === 0, why: 'Chrysamere: 60' },
  '28657131431411516608': { topic: 'chrysamere', actor: 'varus vatinius', result: [/Choice "Give him Chrysamere\." 1/i], cond: (c) => holds('claymore_chrysamere_unique')(c) && journalCond('il_knightshield', 3, 50)(c), why: 'the blade held: menu' },
  '18533321852598013334': { topic: 'chrysamere', actor: 'varus vatinius', result: [/Journal "IL_KnightShield" 100/i, /^\s*PCRaiseRank "Imperial Legion"/im, /Player->RemoveItem "claymore_chrysamere_unique" 1/i], cond: choiceCond(1), why: 'choice 1: 100, a rank' },
};

test('s1145 on the retail masters: every INFO it quotes is the line its comment names', { skip: skipRetail(FILE) }, async () => {
  await checkLines(source(FILE), LINES);
});

test("s1145 on the retail masters: Varus's first line for each state the scenario reaches", { skip: skipRetail(FILE) }, async () => {
  const V = 'varus vatinius';
  const st = (stage: number, items: Record<string, number> = {}, choice?: number, pcRank = 7) => ({ cell: 'ebonheart, grand council chambers', disposition: 50, pcFaction: 'imperial legion', pcRank, journal: { il_knightshield: stage }, items, fns: { 39: 0 }, ...(choice !== undefined ? { choice } : {}) });
  assert.equal(await firstLine("lord's mail", V, st(0)), '15110249272105531728', 'rank 7, untouched: the take');
  assert.notEqual(await firstLine("lord's mail", V, st(0, {}, undefined, 6)), '15110249272105531728', 'rank 6: no take (why the seam is rank 8, 1-based)');
  assert.equal(await firstLine("lord's mail", V, st(10, { lords_cuirass_unique: 1 })), '3246322653208635335', 'the mail held at 10: the menu, not "find it quickly"');
  assert.equal(await firstLine("lord's mail", V, st(10, { lords_cuirass_unique: 1 }, 1)), '6618179852210128456', 'choice 1');
  assert.equal(await firstLine('chrysamere', V, st(50)), '31963175611400924827', 'Chrysamere at 50');
  assert.equal(await firstLine('chrysamere', V, st(60, { claymore_chrysamere_unique: 1 })), '28657131431411516608', 'the blade held at 60: the menu, not "not found it yet"');
  assert.equal(await firstLine('chrysamere', V, st(60, { claymore_chrysamere_unique: 1 }, 1)), '18533321852598013334', 'choice 1');
  assert.notEqual(await firstLine('chrysamere', V, st(10)), '28657131431411516608', "B at 10 holds no blade: no hand-in menu");
});

test("s1145 on the retail masters: the planner's steps and Varus's place", { skip: skipRetail(FILE) }, async () => {
  const step = await plannerSteps(/^il_knightshield$/);
  assert.equal(step('il_knightshield', 10)?.expectInfo, '15110249272105531728');
  assert.deepEqual(step('il_knightshield', 50)?.choices?.map((c) => [c.n, c.expectInfo]), [[1, '6618179852210128456']]);
  assert.equal(step('il_knightshield', 60)?.expectInfo, '31963175611400924827');
  assert.deepEqual(step('il_knightshield', 100)?.choices?.map((c) => [c.n, c.expectInfo]), [[1, '18533321852598013334']]);
  assert.equal((await placedAt('varus vatinius')).cell, 'ebonheart, grand council chambers', "Varus stands in the scenario's start cell");
});
