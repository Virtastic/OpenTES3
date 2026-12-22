// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1143 plays the Imperial Cult's first almoner mission (IC_8_Nord_alms) for two players:
// the Skyrim Mission's four donors must give each character its own alms. This pins, without a
// browser, its shape and, on the retail masters, every INFO it expects; each donor's lines in the
// engine's order (the gift at and above its disposition floor, nothing below it, and "gave already"
// read off the donor's own journal, so a character whose journal is empty is given alms); Iulus's
// greetings for the take and the hand-in; and where the NPCs stand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { checkBeside, checkLines, checkShape, choiceCond, firstLine, journalCond, plannerSteps, skipRetail, skipShape, source, type Line } from './fullgameplan';

const ID = 's1143', FILE = 's1143-imperial-cult-almoner.mjs';
const DONORS = [
  { npc: 'ingokning', quest: 'ic8_ingokning', high: ['2455385752540722768', 70], low: ['1371324845210773872', 50], again: '11181177591648218204', gold: [20, 5] },
  { npc: 'bedraflod', quest: 'ic8_bedraflod', high: ['1580659291438320434', 70], low: ['2588723565988925958', 50], again: '164597926292857270', gold: [10, 5] },
  { npc: 'eiruki hearth-healer', quest: 'ic8_eiruki', high: ['1057826530942913860', 60], low: ['30092211982829476', 30], again: '1791289971107225071', gold: [40, 20] },
  { npc: 'briring', quest: 'ic8_briring', high: ['1608030485742516769', 60], low: ['1971322294229925012', 40], again: '1643419906618210603', gold: [10, 5] },
] as const;

test('s1143: one scenario, on the skeleton, Imperial Cult + IC_8_Nord_alms, documented in JOURNEY.md', { skip: skipShape(FILE) }, () => {
  const s = checkShape(ID, FILE);
  srcMatch(s, /from '\.\/_contract\.mjs'/);
  srcMatch(s, /QUEST = 'ic_8_nord_alms', FACTION = 'imperial cult'/);
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /stage: 50, takes: \[\['gold_001', 100\]\], gets: \[\['p_fortify_personality_b', 2\]\]/);
  // The scenario's donor table is this test's.
  for (const d of DONORS) assert.ok(s.includes(`{ npc: '${d.npc}', quest: '${d.quest}', high: ['${d.high[0]}', ${d.high[1]}], low: ['${d.low[0]}', ${d.low[1]}], again: '${d.again}' }`), `the scenario's row for ${d.npc}`);
});

const LINES: Record<string, Line> = {
  '92021261486194797': { topic: 'greeting 5', actor: 'iulus truptor', result: [/Choice "I'm ready for an almoner project\." 1/i], cond: journalCond('ic_8_nord_alms', 4, 1), why: "Iulus's almoner offer" },
  '369723803577326569': { topic: 'greeting 5', actor: 'iulus truptor', result: [/Journal IC_8_Nord_alms 1/i], cond: choiceCond(1), why: 'choice 1: IC_8 1' },
  '12653199392949220190': { topic: 'greeting 5', actor: 'iulus truptor', result: [/"Yes, I've reached our goal\." 3/i], cond: (c) => c.some((x) => x.type === '5' && x.name === 'gold_001' && x.cmp === '3' && x.value === 100), why: 'the report menu at 100+ gold' },
  '217908980764512584': { topic: 'greeting 5', actor: 'iulus truptor', result: [/"Yes, I've reached our goal\." 3/i], cond: (c) => c.some((x) => x.type === '5' && x.name === 'gold_001' && x.cmp === '3' && x.value === 200), why: 'the report menu at 200+ gold' },
  '92922549314525658': { topic: 'greeting 5', actor: 'iulus truptor', result: [/removeitem gold_001 100/i, /additem "p_fortify_personality_b" 2/i, /ModPCFacRep, 5, "Imperial Cult"/i, /Journal IC_8_Nord_alms 50/i], cond: choiceCond(3), why: 'choice 3: the hand-in' },
};
for (const d of DONORS) {
  LINES[d.high[0]] = { topic: 'alms for the poor', actor: d.npc, result: [new RegExp(`Journal IC8_\\w+ 20`, 'i'), new RegExp(`additem gold_001 ${d.gold[0]}\\b`, 'i')], cond: journalCond('ic_8_nord_alms', 3, 1), why: `${d.npc}'s high gift` };
  LINES[d.low[0]] = { topic: 'alms for the poor', actor: d.npc, result: [new RegExp(`Journal IC8_\\w+ 10`, 'i'), new RegExp(`additem gold_001 ${d.gold[1]}\\b`, 'i')], cond: journalCond('ic_8_nord_alms', 3, 1), why: `${d.npc}'s low gift` };
  LINES[d.again] = { topic: 'alms for the poor', actor: d.npc, result: [/^\s*$/], cond: (c) => c.some((x) => x.type === '4' && x.name === d.quest && x.cmp === '3'), why: `${d.npc}: gave already` };
}

test('s1143 on the retail masters: every INFO it quotes is the line its comment names', { skip: skipRetail(FILE) }, async () => {
  await checkLines(source(FILE), LINES);
});

test("s1143 on the retail masters: each donor gives by its disposition floors, and \"gave already\" reads the character's own journal", { skip: skipRetail(FILE) }, async () => {
  for (const d of DONORS) {
    const st = (disposition: number, own = 0) => ({ cell: 'ebonheart, skyrim mission', disposition, journal: { ic_8_nord_alms: 1, [d.quest]: own } });
    assert.equal(await firstLine('alms for the poor', d.npc, st(100)), d.high[0], `${d.npc} at disposition 100`);
    assert.equal(await firstLine('alms for the poor', d.npc, st(d.high[1] - 1)), d.low[0], `${d.npc} just under the high floor`);
    assert.equal(await firstLine('alms for the poor', d.npc, st(d.low[1])), d.low[0], `${d.npc} at the low floor`);
    assert.notEqual(await firstLine('alms for the poor', d.npc, st(d.low[1] - 1)), d.low[0], `${d.npc} under the low floor gives nothing: the scenario raises it`);
    assert.equal(await firstLine('alms for the poor', d.npc, st(100, 10)), d.again, `${d.npc}, its own journal at 10`);
    assert.equal(await firstLine('alms for the poor', d.npc, st(100, 20)), d.again, `${d.npc}, its own journal at 20`);
  }
});

test("s1143 on the retail masters: Iulus's greetings for the take and the hand-in, and the planner's steps", { skip: skipRetail(FILE) }, async () => {
  const I = 'iulus truptor';
  const st = (j: Record<string, number>, gold: number, choice?: number) => ({ cell: 'ebonheart, imperial chapels', disposition: 50, pcFaction: 'imperial cult', pcRank: 0, journal: j, items: { gold_001: gold }, locals: { localdayspassed: 0 }, fns: { 39: 0 }, ...(choice !== undefined ? { choice } : {}) });
  assert.equal(await firstLine('greeting 5', I, st({}, 60)), '92021261486194797', 'a new member: the almoner offer');
  assert.equal(await firstLine('greeting 5', I, st({}, 60, 1)), '369723803577326569', 'choice 1');
  assert.equal(await firstLine('greeting 5', I, st({ ic_8_nord_alms: 1 }, 150)), '12653199392949220190', 'IC_8 1 at 150 gold');
  assert.equal(await firstLine('greeting 5', I, st({ ic_8_nord_alms: 1 }, 250)), '217908980764512584', 'IC_8 1 at 250 gold');
  assert.equal(await firstLine('greeting 5', I, st({ ic_8_nord_alms: 1 }, 150, 3)), '92922549314525658', 'choice 3');
  const step = await plannerSteps(/^ic_8_nord_alms$/);
  assert.equal(step('ic_8_nord_alms', 1)?.expectInfo, '92021261486194797');
  assert.deepEqual(step('ic_8_nord_alms', 50)?.choices?.map((c) => [c.n, c.expectInfo]), [[3, '92922549314525658']]);
});

test('s1143 on the retail masters: Ingokning and Iulus stand where the scenario places the player', { skip: skipRetail(FILE) }, async () => {
  const s = source(FILE);
  const spots = [...s.matchAll(/\{ npc: (?:'([^']+)'|(IULUS)), cell: '([^']+)', x: (-?\d+), y: (-?\d+)/g)]
    .map((m) => ({ npc: m[1] ?? 'iulus truptor', cell: m[3]!, x: Number(m[4]), y: Number(m[5]) }));
  assert.equal(spots.length, 2);
  await checkBeside(spots, 100);
});
