// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1147 plays the East Empire Company's courier errand (EB_Express: Llaalam Dredil's
// letter to J'Zhirr and back) for two players. This pins, without a browser, its shape and, on
// the retail masters, every INFO it expects; Llaalam's and J'Zhirr's first lines for each state
// the scenario reaches (engine order); where they stand; the planner's steps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { checkBeside, checkLines, checkShape, choiceCond, firstLine, journalCond, plannerSteps, skipRetail, skipShape, source, type Line } from './fullgameplan';

const ID = 's1147', FILE = 's1147-east-empire-courier.mjs';

test('s1147: one scenario, EB_Express, documented in JOURNEY.md', { skip: skipShape(FILE) }, () => {
  const s = checkShape(ID, FILE);
  srcMatch(s, /QUEST = 'eb_express', LLAALAM = 'llaalam dredil', JZHIRR = "j'zhirr"/);
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /g0 \+ 75/, "Llaalam's 75 gold");
});

const holds = (item: string, cmp: string) => (c: { type: string; name: string; cmp: string }[]) => c.some((x) => x.type === '5' && x.name === item && x.cmp === cmp);
const LINES: Record<string, Line> = {
  '29246122175967962': { topic: 'running an errand', actor: 'llaalam dredil', result: [/Journal "EB_Express" 10/i, /Choice "I'll deliver it for you\." 1/i], cond: journalCond('eb_express', 0, 0), why: 'the errand offered: 10' },
  '274292533383316844': { topic: 'running an errand', actor: 'llaalam dredil', result: [/Journal "EB_Express" 20/i, /Player->AddItem "bk_letterfromllaalam" 1/i, /AddTopic "delivery for Llaalam Dredil"/i], cond: choiceCond(1), why: 'choice 1: 20, the letter' },
  '8821218292437615716': { topic: 'delivery for llaalam dredil', actor: "j'zhirr", result: [/Journal "EB_Express" 40/i, /Player->RemoveItem "bk_letterfromllaalam" 1/i, /Player->AddItem "bk_letterfromjzhirr" 1/i], cond: (c) => journalCond('eb_express', 0, 20)(c) && holds('bk_letterfromllaalam', '2')(c), why: "J'Zhirr's swap: 40" },
  '1224055172814311191': { topic: 'running an errand', actor: 'llaalam dredil', result: [/Journal "EB_Express" 50/i, /Player->AddItem "Gold_001" 75/i, /Player->RemoveItem "bk_letterfromjzhirr" 1/i], cond: (c) => journalCond('eb_express', 0, 40)(c) && holds('bk_letterfromjzhirr', '2')(c), why: "Llaalam's pay: 50, 75 gold" },
};

test('s1147 on the retail masters: every INFO it quotes is the line its comment names', { skip: skipRetail(FILE) }, async () => {
  await checkLines(source(FILE), LINES);
});

test("s1147 on the retail masters: Llaalam's and J'Zhirr's first line for each state reached", { skip: skipRetail(FILE) }, async () => {
  const L = 'llaalam dredil', J = "j'zhirr";
  const st = (stage: number, items: Record<string, number> = {}, choice?: number) => ({ disposition: 30, fns: { 39: 0 }, journal: { eb_express: stage }, items, ...(choice !== undefined ? { choice } : {}) });
  assert.equal(await firstLine('running an errand', L, st(0)), '29246122175967962', 'untouched (no disposition floor)');
  assert.equal(await firstLine('running an errand', L, st(10, {}, 1)), '274292533383316844', 'choice 1');
  assert.equal(await firstLine('delivery for llaalam dredil', J, st(20, { bk_letterfromllaalam: 1 })), '8821218292437615716', 'the letter at 20');
  assert.equal(await firstLine('running an errand', L, st(40, { bk_letterfromjzhirr: 1 })), '1224055172814311191', "J'Zhirr's letter at 40");
  assert.notEqual(await firstLine('running an errand', L, st(20, { bk_letterfromllaalam: 1 })), '1224055172814311191', 'B at 20 is not paid');
});

test("s1147 on the retail masters: Llaalam and J'Zhirr stand where the scenario places the player; the planner agrees", { skip: skipRetail(FILE) }, async () => {
  const s = source(FILE);
  const spots = [...s.matchAll(/\{ npc: (JZHIRR|LLAALAM), cell: '([^']+)', x: (-?\d+), y: (-?\d+)/g)].map((m) => ({ npc: m[1] === 'JZHIRR' ? "j'zhirr" : 'llaalam dredil', cell: m[2]!, x: Number(m[3]), y: Number(m[4]) }));
  assert.equal(spots.length, 2);
  await checkBeside(spots, 100);
  const step = await plannerSteps(/^eb_express$/);
  assert.equal(step('eb_express', 10)?.expectInfo, '29246122175967962');
  assert.equal(step('eb_express', 40)?.expectInfo, '8821218292437615716');
  assert.equal(step('eb_express', 50)?.expectInfo, '1224055172814311191');
});
