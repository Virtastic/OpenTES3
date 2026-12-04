// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1146 plays the Blades trainers for two players (Caius names them; Rithleen, Tyermaillin
// and Nine-Toes each welcome each character once with a gift). This pins, without a browser, its
// shape and, on the retail masters, every INFO it expects; each trainer's first "blades trainers"
// line in the engine's order (the welcome while the trainer's own journal is 0, "only to Blades"
// once it is 1, so the welcome is once per CHARACTER journal); Caius's lines at A1_1 14; where the
// trainers stand; the planner's steps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { checkBeside, checkLines, checkShape, firstLine, journalCond, plannerSteps, skipRetail, skipShape, source, type Line } from './fullgameplan';

const ID = 's1146', FILE = 's1146-blades-trainers.mjs';
const T = [
  { npc: 'rithleen', topic: 'rithleen', told: ['1169687611517710353', 'blades_rithleen2'], quest: 'blades_rithleen', welcome: '299520821674915083', again: '611315073149616077', gifts: [/additem steel_cuirass 1/i, /additem steel_helm 1/i] },
  { npc: 'tyermaillin', topic: 'tyermaillin', told: ['29756244422232211876', 'blades_tyermaillin2'], quest: 'blades_tyermaillin', welcome: '199125112316114851', again: '2357887331113424888', gifts: [/additem apparatus_j_alembic_01 1/i] },
  { npc: 'nine_toes', topic: 'nine-toes', told: ['30183198372594919477', 'blades_nine_toes2'], quest: 'blades_nine_toes', welcome: '2322012302362129478', again: '14994101652128814575', gifts: [/additem ingred_moon_sugar_01 4/i] },
] as const;

test('s1146: one scenario, the Blades trainers, documented in JOURNEY.md', { skip: skipShape(FILE) }, () => {
  const s = checkShape(ID, FILE);
  srcMatch(s, /seamRank\(ctx, c, 'blades', 1/);
  srcMatch(s, /stageByHook\(ctx, c, 'a1_1_findspymaster', 14/);
  // OT3-1461: the record read waits for the gifts too (inventory is write-behind; journals are not).
  srcMatch(s, /storedStage\(d, t\.quest\) === 1 && t\.gifts\.every\(\(\[id\]\) => storedHas\(d, id\)\)\)\) break;/, 'the record read waits for the gifts, not only the journals');
  for (const t of T) assert.ok(s.includes(`{ npc: '${t.npc}', topic: '${t.topic}', told: ['${t.told[0]}', '${t.told[1]}'], quest: '${t.quest}', welcome: '${t.welcome}', again: '${t.again}'`), `the scenario's row for ${t.npc}`);
});

const LINES: Record<string, Line> = {
  '2820632185475114180': { topic: 'blades trainers', actor: 'caius cosades', text: /Rithleen, Tyermaillin, and Nine-Toes here in Balmora/, why: 'Caius names them' },
};
for (const t of T) {
  LINES[t.told[0]] = { topic: t.topic, actor: 'caius cosades', result: [new RegExp(`Journal ${t.told[1]} 1`, 'i')], cond: journalCond('a1_1_findspymaster', 3, 14), why: `Caius: ${t.npc}` };
  LINES[t.welcome] = { topic: 'blades trainers', actor: t.npc, result: [...t.gifts, new RegExp(`journal ${t.quest} 1`, 'i')], why: `${t.npc}'s welcome` };
  LINES[t.again] = { topic: 'blades trainers', actor: t.npc, text: /only to Blades/, cond: journalCond(t.quest, 3, 1), why: `${t.npc}: only to Blades` };
}

test('s1146 on the retail masters: every INFO it quotes is the line its comment names', { skip: skipRetail(FILE) }, async () => {
  await checkLines(source(FILE), LINES);
});

test("s1146 on the retail masters: each trainer welcomes while its own journal is 0 and says \"only to Blades\" once it is 1", { skip: skipRetail(FILE) }, async () => {
  assert.equal(await firstLine('blades trainers', 'caius cosades', { disposition: 50, pcFaction: 'blades', pcRank: 0, journal: { a1_1_findspymaster: 14 } }), '2820632185475114180', "Caius's own line before the Blades' generic one");
  for (const t of T) {
    const st = (own: number, level = 1) => ({ disposition: 50, pcFaction: 'blades', pcRank: 0, fns: { 6: level }, journal: { [t.quest]: own } });
    assert.equal(await firstLine('blades trainers', t.npc, st(0)), t.welcome, `${t.npc}, a new Blade`);
    assert.equal(await firstLine('blades trainers', t.npc, st(1)), t.again, `${t.npc}, welcomed before`);
    assert.notEqual(await firstLine('blades trainers', t.npc, st(0, 6)), t.welcome, `${t.npc}: no welcome past level 5`);
    const told = await firstLine(t.topic, 'caius cosades', { disposition: 50, journal: { a1_1_findspymaster: 14 } });
    assert.equal(told, t.told[0], `Caius's "${t.topic}" at A1_1 14`);
  }
});

test('s1146 on the retail masters: the trainers stand where the scenario places the player, and the planner agrees', { skip: skipRetail(FILE) }, async () => {
  const s = source(FILE);
  const spots = [...s.matchAll(/\{ npc: '([^']+)', topic: [^\n]*cell: "([^"]+)", x: (-?\d+), y: (-?\d+)/g)].map((m) => ({ npc: m[1]!, cell: m[2]!, x: Number(m[3]), y: Number(m[4]) }));
  assert.equal(spots.length, 3);
  await checkBeside(spots, 100);
  const step = await plannerSteps(/^blades_(rithleen|tyermaillin|nine_toes)2?$/);
  for (const t of T) {
    assert.equal(step(t.quest, 1)?.expectInfo, t.welcome, `the planner's ${t.quest} 1`);
    assert.equal(step(t.told[1], 1)?.expectInfo, t.told[0], `the planner's ${t.told[1]} 1`);
  }
});
