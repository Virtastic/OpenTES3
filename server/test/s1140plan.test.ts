// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1140 plays the Imperial Cult's line end (IC29_Crusher, Lalatia's last Oracle's quest)
// for two players on the _contract.mjs skeleton. This pins, without a browser, its shape and, on
// the retail masters, every INFO it clicks or expects (speaker, filter, result), the NPCs it is
// placed beside, and that the matrix planner answers each stage with the same line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { both, checkBeside, checkLines, checkShape, choiceCond, journalCond, plannerSteps, skipRetail, skipShape, source, type Line } from './fullgameplan';

const ID = 's1140', FILE = 's1140-imperial-cult-skull-crusher.mjs';

test('s1140: one scenario, on the skeleton, Imperial Cult + IC29_Crusher, documented in JOURNEY.md', { skip: skipShape(FILE) }, () => {
  const s = checkShape(ID, FILE);
  srcMatch(s, /from '\.\/_contract\.mjs'/);
  srcMatch(s, /FACTION = 'imperial cult'/);
  srcMatch(s, /QUEST = 'ic29_crusher'/);
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /stage: 50, gets: \[\[REWARD, 1\]\]/, 'the hand-in is IC29 50 and pays foe-grinder');
  srcMatch(s, /REWARD = 'foe-grinder'/);
  // The seams are logged: the hammer, the gold, the Blunt Weapon that picks the reward.
  srcMatch(s, /handOver\(ctx, c, HAMMER, 1/);
  srcMatch(s, /setStat\(ctx, c, 'skill', 'bluntweapon', 10/);
  srcMatch(s, /storedStanding\(ctx, MARKS\[1\], FACTION\)\)\?\.reputation \?\? 0, was\.other/, "B's stored reputation is checked beside A");
});

// 'skull-crusher' menu values: 20440... offers Continue 1, 22803... Continue 2, 19306... Continue 3.
const LINES: Record<string, Line> = {
  '20440153162230210429': { topic: 'skull-crusher', actor: 'lalatia varian', result: [/Choice "Continue" 1/i], cond: (c) => c.length === 0, why: 'the quest, unfiltered: Continue 1' },
  '2280321719426622601': { topic: 'skull-crusher', actor: 'lalatia varian', result: [/Choice "Continue" 2/i], cond: choiceCond(1), why: 'choice 1: Continue 2' },
  '1930678221600320481': { topic: 'skull-crusher', actor: 'lalatia varian', result: [/Choice "Continue" 3/i], cond: choiceCond(2), why: 'choice 2: Continue 3' },
  '221243748513011976': { topic: 'skull-crusher', actor: 'lalatia varian', result: [/Journal IC29_Crusher 1\b/i], cond: choiceCond(3), why: 'choice 3: IC29 1' },
  '27253274982688211851': { topic: 'halls of the dead', actor: 'llaalam dredil', result: [/Journal IC29_Crusher 15\b/i], cond: (c) => c.length === 0, why: "Llaalam's own line: IC29 15" },
  '620624443268656991': {
    topic: 'greeting 5', actor: 'lalatia varian',
    result: [/Journal IC29_Crusher 50/i, /additem foe-grinder 1/i, /ModPCFacRep, 10, "Imperial Cult"/i, /Goodbye/i],
    // IC29 >= 1, holds the hammer, PC Blunt Weapon (function 15) < 40
    cond: both(journalCond('ic29_crusher', 3, 1), (c) => c.some((x) => x.type === '5' && x.name === 'warhammer_crusher_unique'), (c) => c.some((x) => x.type === '1' && Number(x.fn) === 15 && x.cmp === '4' && x.value === 40)),
    why: 'the hand-in greeting: IC29 50, foe-grinder, reputation 10',
  },
};

test('s1140 on the retail masters: every INFO it quotes is the line its comment names', { skip: skipRetail(FILE) }, async () => {
  await checkLines(source(FILE), LINES);
});

test('s1140 on the retail masters: Llaalam and Lalatia stand where the scenario places the player', { skip: skipRetail(FILE) }, async () => {
  const s = source(FILE);
  const spots = [...s.matchAll(/\{ npc: (LLAALAM|LALATIA), cell: '([^']+)', x: (-?\d+), y: (-?\d+)/g)]
    .map((m) => ({ npc: m[1] === 'LLAALAM' ? 'llaalam dredil' : 'lalatia varian', cell: m[2]!, x: Number(m[3]), y: Number(m[4]) }));
  assert.equal(spots.length, 2, 'two spots: the council chambers and the chapels');
  await checkBeside(spots, 100);
});

test('s1140 on the retail masters: the matrix planner answers IC29 1, 15 and 50 with the same lines', { skip: skipRetail(FILE) }, async () => {
  const step = await plannerSteps(/^ic29_crusher$/);
  const one = step('ic29_crusher', 1);
  assert.equal(one?.expectInfo, '20440153162230210429');
  assert.deepEqual(one?.choices?.map((c) => [c.n, c.expectInfo]), [[1, '2280321719426622601'], [2, '1930678221600320481'], [3, '221243748513011976']]);
  assert.equal(step('ic29_crusher', 15)?.expectInfo, '27253274982688211851');
  assert.equal(step('ic29_crusher', 50)?.expectInfo, '620624443268656991', 'the hand-in greeting in the engine\'s INFO order');
});
