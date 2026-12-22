// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1141 plays Bloodmoon's East Empire Company crossroads (CO_Choice) for two players who
// choose opposite sides. This pins, without a browser, its shape and, on the retail masters, every
// INFO it expects (speaker, filter, result), that each NPC's FIRST "aiding me" line in the engine's
// INFO order for each character's state is the one the scenario expects (so the cross-checks
// prove the choice, not an accident of order), where Falco and Carnius stand, the planner's steps,
// and that ColonySide is a story global (no world- or both-class script writes it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDataDir } from './helpers';
import { ContentTable } from '../src/core/content-table';
import { MW, checkBeside, checkLines, checkShape, choiceCond, firstLine, journalCond, plannerSteps, skipRetail, skipShape, source, type Cond, type Line } from './fullgameplan';

const ID = 's1141', FILE = 's1141-east-empire-factor-choice.mjs';
const skipBm = skipRetail(FILE, 'Bloodmoon.esm');

test('s1141: one scenario, CO_Choice + ColonySide, documented in JOURNEY.md', { skip: skipShape(FILE) }, () => {
  const s = checkShape(ID, FILE);
  srcMatch(s, /QUEST = 'co_choice', SIDE = 'ColonySide', FACTION = 'east empire company'/);
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /Bloodmoon\.esm/, 'skips without Bloodmoon');
  srcMatch(s, /assert\.deepEqual\(sa, \{ stage: 40, side: 1, member: true \}/, "A's record: Falco's side");
  srcMatch(s, /assert\.deepEqual\(sb, \{ stage: 50, side: 2, member: true \}/, "B's record: Carnius's side");
});

const glob = (name: string, cmp: number, v: number) => (cs: Cond[]) => cs.some((c) => c.type === '2' && c.name === name && c.cmp === String(cmp) && c.value === v);
const LINES: Record<string, Line> = {
  '14474317972410625803': { topic: 'aiding me', actor: 'falco galenus', result: [/Journal CO_Choice 22/i], cond: (c) => c.length === 0, why: "Falco's offer: 22" },
  '1198821995279888290': { topic: 'aiding me', actor: 'carnius magius', result: [/Journal CO_Choice 25/i], cond: journalCond('co_choice', 3, 20), why: "Carnius's offer: 25" },
  '3673208881304510560': { topic: 'aiding me', actor: 'carnius magius', result: [/Choice "I'll do as you wish\." 3 "No\." 4/i], cond: journalCond('co_choice', 0, 25), why: "Carnius's menu at 25" },
  '21654105471991116184': { topic: 'aiding me', actor: 'carnius magius', result: [/Journal CO_Choice 50/i, /Set ColonySide to 2/i], cond: choiceCond(3), why: "Carnius's side: 50, ColonySide 2" },
  '13804127071074624920': { topic: 'aiding me', actor: 'falco galenus', result: [/Choice "Yes\. I will help you\." 1 "No\." 2/i], cond: journalCond('co_choice', 3, 22), why: "Falco's menu at >= 22" },
  '1307668252958912919': { topic: 'aiding me', actor: 'falco galenus', result: [/Journal CO_Choice 40/i, /Set ColonySide to 1/i], cond: choiceCond(1), why: "Falco's side: 40, ColonySide 1" },
  '740273771187514530': { topic: 'aiding me', actor: 'falco galenus', text: /You have made your choice/, cond: journalCond('co_choice', 0, 50), why: "Falco to Carnius's man" },
  '19719233132606017381': { topic: 'aiding me', actor: 'falco galenus', text: /already agreed to help me/, cond: glob('colonyside', 0, 1), why: 'Falco to his own' },
  '1543619101927727209': { topic: 'aiding me', actor: 'carnius magius', text: /disappointed/, cond: journalCond('co_choice', 0, 40), why: "Carnius to Falco's man" },
  '1475227665173746596': { topic: 'aiding me', actor: 'carnius magius', text: /already helping me/, cond: glob('colonyside', 0, 2), why: 'Carnius to his own' },
};

test('s1141 on the retail masters: every INFO it quotes is the line its comment names', { skip: skipBm }, async () => {
  await checkLines(source(FILE), LINES);
});

test('s1141 on the retail masters: each NPC\'s first "aiding me" line for each state is the one the scenario expects', { skip: skipBm }, async () => {
  const st = (stage: number, side = 0, choice?: number) => ({ journal: { co_choice: stage }, globals: { colonyside: side }, ...(choice !== undefined ? { choice } : {}) });
  const F = 'falco galenus', C = 'carnius magius';
  assert.equal(await firstLine('aiding me', F, st(0)), '14474317972410625803', 'Falco, untouched');
  assert.equal(await firstLine('aiding me', C, st(22)), '1198821995279888290', 'Carnius at 22');
  assert.equal(await firstLine('aiding me', C, st(25)), '3673208881304510560', 'Carnius at 25: his menu');
  assert.equal(await firstLine('aiding me', C, st(25, 0, 3)), '21654105471991116184', 'Carnius, choice 3');
  assert.equal(await firstLine('aiding me', F, st(25)), '13804127071074624920', 'Falco at 25: his menu');
  assert.equal(await firstLine('aiding me', F, st(25, 0, 1)), '1307668252958912919', 'Falco, choice 1');
  // The cross-checks: each NPC answers each character by that character's own choice.
  assert.equal(await firstLine('aiding me', F, st(50, 2)), '740273771187514530', "Falco to B (Carnius's)");
  assert.equal(await firstLine('aiding me', F, st(40, 1)), '19719233132606017381', 'Falco to A (his own)');
  assert.equal(await firstLine('aiding me', C, st(40, 1)), '1543619101927727209', "Carnius to A (Falco's)");
  assert.equal(await firstLine('aiding me', C, st(50, 2)), '1475227665173746596', 'Carnius to B (his own)');
  // And a leak would show: had B's side reached A, Falco would answer A as Carnius's man.
  assert.notEqual(await firstLine('aiding me', F, st(40, 2)), '19719233132606017381');
});

test('s1141 on the retail masters: Falco and Carnius stand where the scenario places the player', { skip: skipBm }, async () => {
  const s = source(FILE);
  const spots = [...s.matchAll(/\{ npc: (FALCO|CARNIUS), cell: '([^']+)', x: (-?\d+), y: (-?\d+)/g)]
    .map((m) => ({ npc: m[1] === 'FALCO' ? 'falco galenus' : 'carnius magius', cell: m[2]!, x: Number(m[3]), y: Number(m[4]) }));
  assert.equal(spots.length, 2);
  await checkBeside(spots, 100);
});

test('s1141 on the retail masters: the matrix planner plays CO_Choice 22, 25 and 40 by the same lines', { skip: skipBm }, async () => {
  const step = await plannerSteps(/^co_choice$/);
  assert.equal(step('co_choice', 22)?.expectInfo, '14474317972410625803');
  assert.equal(step('co_choice', 25)?.expectInfo, '1198821995279888290');
  const forty = step('co_choice', 40);
  assert.equal(forty?.expectInfo, '13804127071074624920');
  assert.deepEqual(forty?.choices?.map((c) => [c.n, c.expectInfo]), [[1, '1307668252958912919']]);
});

test('s1141 on the retail masters: ColonySide is a story global (no world- or both-class script writes it)', { skip: skipBm }, async () => {
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (files: string[]) => { scriptClasses: Record<string, { run?: string; analysis?: { globalsWritten?: string[] } }> } };
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f)).filter((f) => existsSync(f));
  const classes = scan(files).scriptClasses;
  const shared = Object.entries(classes).filter(([, r]) => r.run !== 'client' && (r.analysis?.globalsWritten ?? []).some((g) => g.toLowerCase() === 'colonyside'));
  assert.deepEqual(shared.map(([id, r]) => `${id}:${r.run}`), [], 'a world/both-class script writes ColonySide');
  const ct = await ContentTable.load(tmpDataDir());
  ct.setScriptClasses(classes as never);
  assert.equal(ct.storyGlobals?.has('colonyside'), true, "ColonySide is not in the content table's story globals");
});
