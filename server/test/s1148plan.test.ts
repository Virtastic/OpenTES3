// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1148 plays the Imperial Legion's duel of courtesy (IL_Courtesy) for two players with
// both endings (A wins Salyn Sarethi's riddles, B loses them) and Codus Callonus's once-only free
// book (his own script local). This pins, without a browser, its shape and, on the retail
// masters, every INFO it expects; each NPC's first line for each state the scenario reaches, in
// the engine's order (the book is the only way to the answers at Speechcraft 10; Codus's "already
// gave you my copy" is read off HIS local, which is why B being answered by it is a finding); where
// Frald, Codus and Salyn stand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { checkBeside, checkLines, checkShape, choiceCond, firstLine, journalCond, skipRetail, skipShape, source, type Line } from './fullgameplan';

const ID = 's1148', FILE = 's1148-imperial-legion-courtesy.mjs';

test('s1148: one scenario, IL_Courtesy both ways, documented in JOURNEY.md', { skip: skipShape(FILE) }, () => {
  const s = checkShape(ID, FILE);
  srcMatch(s, /QUEST = 'il_courtesy', FACTION = 'imperial legion'/);
  srcMatch(s, /setStat\(ctx, c, 'skill', 'speechcraft', 10/);
  srcMatch(s, /f\.add\(`Codus told B "I already gave you my copy"/, "Codus's local answering B is a finding");
});

const loc = (n: string, cmp: string, v: number) => (c: { type: string; name: string; cmp: string; value: number | null }[]) => c.some((x) => x.type === '3' && x.name === n && x.cmp === cmp && x.value === v);
const book = (c: { type: string; name: string }[]) => c.some((x) => x.type === '5' && x.name === 'bk_redbookofriddles');
const LINES: Record<string, Line> = {
  '64156531260844632': { topic: 'courtesy', actor: 'frald the white', result: [/Journal IL_Courtesy 10/i], why: 'the take, Speechcraft < 50' },
  '387128214255514101': { topic: 'courtesy', actor: 'frald the white', result: [/Journal IL_Courtesy 10/i], cond: (c) => c.length === 0, why: 'the take' },
  '2541829011215425826': { topic: 'red book of riddles', actor: 'codus callonus', result: [/Choice "I must have a duel of wits with Salyn Sarethi\." 1/i], cond: journalCond('il_courtesy', 3, 10), why: "Codus's menu" },
  '8871169302538713302': { topic: 'red book of riddles', actor: 'codus callonus', result: [/Set redBookRiddles to 1/i, /Player->AddItem "bk_RedBookOfRiddles" 1/i], cond: choiceCond(1), why: 'the free copy, remembered in his local' },
  '164839426662520933': { topic: 'red book of riddles', actor: 'codus callonus', text: /already gave you my copy/, cond: loc('redbookriddles', '3', 1), why: 'his local: already given' },
  '2481418939719222348': { topic: 'riddle', actor: 'salyn sarethi', result: [/Choice "I am ready" 8/i], cond: journalCond('il_courtesy', 3, 10), why: 'ready?' },
  '1019814796960127929': { topic: 'riddle', actor: 'salyn sarethi', result: [/"It must be a drake\." 6/i, /\b10\b/], cond: (c) => choiceCond(8)(c) && book(c), why: 'the snake, with the book' },
  '2060116972638820972': { topic: 'riddle', actor: 'salyn sarethi', result: [/"Then it's not a book of poetry\." 4/i], cond: (c) => choiceCond(6)(c) && book(c), why: 'the poets, with the book' },
  '132463012281332331': { topic: 'riddle', actor: 'salyn sarethi', result: [/"It must have been a great hit\." 2/i], cond: (c) => choiceCond(4)(c) && book(c), why: 'the sock, with the book' },
  '1812628789569222026': { topic: 'riddle', actor: 'salyn sarethi', result: [/Journal IL_Courtesy 50/i], cond: choiceCond(2), why: 'won: 50' },
  '16790281731304916137': { topic: 'riddle', actor: 'salyn sarethi', result: [/Journal IL_Courtesy 70/i], cond: choiceCond(10), why: 'lost: 70' },
  '5005129522656816624': { topic: 'courtesy', actor: 'salyn sarethi', text: /I admit I was wrong/, cond: journalCond('il_courtesy', 3, 50), why: 'Salyn to the winner' },
  '31350207652475428208': { topic: 'courtesy', actor: 'salyn sarethi', text: /no courtesy/, cond: journalCond('il_courtesy', 3, 70), why: 'Salyn to the loser' },
  '526323690307305232': { topic: 'courtesy', actor: 'frald the white', result: [/Journal IL_Courtesy 100/i, /AddItem BookSkill_Speechcraft3 1/i, /ModPCFacRep 10 "Imperial Legion"/i], cond: journalCond('il_courtesy', 3, 50), why: 'the pay for a win' },
  '1953354682713416801': { topic: 'courtesy', actor: 'frald the white', result: [/Journal IL_Courtesy 110/i, /ModPCFacRep 5 "Imperial Legion"/i], cond: journalCond('il_courtesy', 3, 70), why: 'the word for a loss' },
  '244132092153395350': { topic: 'courtesy', actor: 'frald the white', text: /You won the duel/, cond: journalCond('il_courtesy', 3, 100), why: 'Frald, won' },
  '31977268512746114953': { topic: 'courtesy', actor: 'frald the white', text: /You lost the challenge/, cond: journalCond('il_courtesy', 3, 110), why: 'Frald, lost' },
};

test('s1148 on the retail masters: every INFO it quotes is the line its comment names', { skip: skipRetail(FILE) }, async () => {
  await checkLines(source(FILE), LINES);
});

test('s1148 on the retail masters: each NPC\'s first line for each state reached (engine order)', { skip: skipRetail(FILE) }, async () => {
  const st = (stage: number, o: { items?: Record<string, number>; choice?: number; locals?: Record<string, number> } = {}) =>
    ({ disposition: 50, pcFaction: 'imperial legion', pcRank: 0, fns: { 51: 10, 39: 0 }, journal: { il_courtesy: stage }, ...o });
  const F = 'frald the white', C = 'codus callonus', S = 'salyn sarethi';
  assert.equal(await firstLine('courtesy', F, st(0)), '64156531260844632', 'Frald, the take at Speechcraft 10');
  assert.equal(await firstLine('red book of riddles', C, st(10)), '2541829011215425826', 'Codus, his local 0');
  assert.equal(await firstLine('red book of riddles', C, st(10, { choice: 1 })), '8871169302538713302', 'choice 1: the free copy');
  assert.equal(await firstLine('red book of riddles', C, st(10, { locals: { redbookriddles: 1 } })), '164839426662520933', 'his local 1: already given, whoever asks');
  const bk = { bk_redbookofriddles: 1 };
  assert.equal(await firstLine('riddle', S, st(10)), '2481418939719222348');
  assert.equal(await firstLine('riddle', S, st(10, { items: bk, choice: 8 })), '1019814796960127929', 'the snake, book held');
  assert.notEqual(await firstLine('riddle', S, st(10, { choice: 8 })), '1019814796960127929', 'no book, Speechcraft 10: the answerless snake');
  assert.equal(await firstLine('riddle', S, st(10, { items: bk, choice: 6 })), '2060116972638820972');
  assert.equal(await firstLine('riddle', S, st(10, { items: bk, choice: 4 })), '132463012281332331');
  assert.equal(await firstLine('riddle', S, st(10, { items: bk, choice: 2 })), '1812628789569222026');
  assert.equal(await firstLine('riddle', S, st(10, { items: bk, choice: 10 })), '16790281731304916137');
  assert.equal(await firstLine('courtesy', S, st(50)), '5005129522656816624');
  assert.equal(await firstLine('courtesy', S, st(70)), '31350207652475428208');
  assert.equal(await firstLine('courtesy', F, st(50)), '526323690307305232');
  assert.equal(await firstLine('courtesy', F, st(70)), '1953354682713416801');
  assert.equal(await firstLine('courtesy', F, st(100)), '244132092153395350');
  assert.equal(await firstLine('courtesy', F, st(110)), '31977268512746114953');
});

test('s1148 on the retail masters: Frald, Codus and Salyn stand where the scenario places the player', { skip: skipRetail(FILE) }, async () => {
  const s = source(FILE);
  const names: Record<string, string> = { FRALD: 'frald the white', CODUS: 'codus callonus', SALYN: 'salyn sarethi' };
  const spots = [...s.matchAll(/\{ npc: (FRALD|CODUS|SALYN), cell: '([^']+)', x: (-?\d+), y: (-?\d+)/g)].map((m) => ({ npc: names[m[1]!]!, cell: m[2]!, x: Number(m[3]), y: Number(m[4]) }));
  assert.equal(spots.length, 3);
  await checkBeside(spots, 100);
});
