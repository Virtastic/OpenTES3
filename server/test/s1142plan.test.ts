// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1142 plays Bloodmoon's East Empire Company line end (CO_13: A kills Carnius Magius and
// is named Factor) beside B, Carnius's man. This pins, without a browser, its shape and, on the
// retail masters, every INFO it expects; that Carnius's OnDeath script writes CO_13 60 from 40;
// that Falco's FIRST greeting in the engine's order is the Factor line for A and the plain one for
// B (and the "colony closed" one only if Carnius's death reached B's world); the Company's rank
// count; and where Falco and Constans stand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { both, checkBeside, checkLines, checkShape, firstLine, journalCond, retailDb, skipRetail, skipShape, source, type Cond, type Line } from './fullgameplan';

const ID = 's1142', FILE = 's1142-east-empire-factor.mjs';
const skipBm = skipRetail(FILE, 'Bloodmoon.esm');

test('s1142: one scenario, CO_13 beside the other half of the line, documented in JOURNEY.md', { skip: skipShape(FILE) }, () => {
  const s = checkShape(ID, FILE);
  srcMatch(s, /FACTION = 'east empire company', QUEST = 'co_13'/);
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /killUntil\(ctx, a, CARNIUS/, "A's kill goes through the peer (hitn:)");
  srcMatch(s, /export const TOP_RANK = 9;/);
  srcMatch(s, /colonyClosed/, "B's Falco greeting is checked against the colony-closed line");
});

const glob = (name: string, cmp: number, v: number) => (cs: Cond[]) => cs.some((c) => c.type === '2' && c.name === name && c.cmp === String(cmp) && c.value === v);
const LINES: Record<string, Line> = {
  '999522272564318481': { topic: 'skaal attack', actor: 'carnius magius', result: [/Journal CO_13 40/i, /StartCombat Player/i], cond: both(journalCond('co_13', 0, 30), glob('colonyside', 0, 1)), why: "the confrontation: 40, Carnius attacks" },
  '1475227665173746596': { topic: 'aiding me', actor: 'carnius magius', text: /already helping me/, cond: glob('colonyside', 0, 2), why: 'Carnius to his own man' },
  '8185135575641753': { topic: 'greeting 1', actor: 'falco galenus', result: [/(PCRaiseRank "East Empire Company"[\s\S]*){9}/i, /Journal CO_13 70/i], cond: both(journalCond('co_13', 0, 60), glob('colonyside', 0, 1)), why: 'the Factor: nine ranks, 70' },
  '6119103351129816341': { topic: 'greeting 1', actor: 'falco galenus', cond: journalCond('co_1', 3, 0), why: "Falco's plain greeting" },
  '10914232193242315016': { topic: 'greeting 1', actor: 'falco galenus', result: [/Goodbye/i], cond: (c) => c.some((x) => x.type === '6' && x.name === 'carnius magius'), why: 'the colony closed: Carnius dead before the end' },
};

test('s1142 on the retail masters: every INFO it quotes is the line its comment names', { skip: skipBm }, async () => {
  await checkLines(source(FILE), LINES);
});

test("s1142 on the retail masters: Carnius's OnDeath writes CO_13 60 from 40, and the Company has nine ranks", { skip: skipBm }, async () => {
  const db = await retailDb() as unknown as { scripts: Map<string, string>; attached: Map<string, string[]> };
  const text = db.scripts.get('colonycarnius') ?? '';
  assert.ok((db.attached.get('colonycarnius') ?? []).includes('carnius magius'), 'ColonyCarnius is Carnius\'s script');
  srcMatch(text, /OnDeath == 1[\s\S]*GetJournalIndex "CO_13" == 40\s*\)\s*\n\s*Journal CO_13 60/i);
  const { loadExtras } = await import('../tools/quest-plans.mjs' as string) as { loadExtras: (f: string[]) => { factions: Map<string, { ranks: unknown[] }> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { MW } = await import('./fullgameplan');
  assert.equal(loadExtras(defaultContentList(MW!)).factions.get('east empire company')?.ranks.length, 9, 'TOP_RANK is the Company\'s rank count');
});

test("s1142 on the retail masters: Falco's first greeting is the Factor line for A, the plain one for B, and the closed colony only if Carnius died in B's world", { skip: skipBm }, async () => {
  const F = 'falco galenus';
  const base = { pcFaction: 'east empire company', pcRank: 0, locals: { guarded: 0 } };
  const A = { ...base, journal: { co_13: 60, co_choice: 40 }, globals: { colonyside: 1 }, dead: { 'carnius magius': 1 } };
  assert.equal(await firstLine('greeting 1', F, A), '8185135575641753', 'A, Carnius dead at CO_13 60: the Factor');
  const B = { ...base, journal: { co_choice: 50 }, globals: { colonyside: 2 }, dead: { 'carnius magius': 0 } };
  assert.equal(await firstLine('greeting 1', F, B), '6119103351129816341', "B, Carnius alive: Falco's plain greeting");
  assert.equal(await firstLine('greeting 1', F, { ...B, dead: { 'carnius magius': 1 } }), '10914232193242315016', "a leak of A's kill would close B's colony");
  assert.equal(await firstLine('skaal attack', 'carnius magius', { journal: { co_13: 30 }, globals: { colonyside: 1 } }), '999522272564318481', 'the confrontation answers before the unreachable twin line');
  assert.equal(await firstLine('aiding me', 'carnius magius', { journal: { co_choice: 50 }, globals: { colonyside: 2 } }), '1475227665173746596');
});

test('s1142 on the retail masters: Falco and Nuncius stand where the scenario places the player', { skip: skipBm }, async () => {
  const s = source(FILE);
  const spots = [...s.matchAll(/\{ npc: (FALCO|CONSTANS|NUNCIUS), cell: '([^']+)', x: (-?\d+), y: (-?\d+)/g)]
    .map((m) => ({ npc: ({ FALCO: 'falco galenus', CONSTANS: 'constans atrius', NUNCIUS: 'antonius nuncius' } as Record<string, string>)[m[1]!]!, cell: m[2]!, x: Number(m[3]), y: Number(m[4]) }));
  assert.equal(spots.length, 2);
  // OT3-1459: no spot (and no mwscript: anchor) on Constans Atrius: ColonyConstans disables him
  // until CO_9 >= 10 or CO_12a >= 40, which the scenario's seams never reach.
  assert.ok(!spots.some((p) => p.npc === 'constans atrius'), 'Constans Atrius is disabled in the seamed state: no anchor on him');
  srcNoMatch(s, /\? FALCO : CONSTANS/, 'the mwscript: anchor in the shrine is an NPC enabled at the seams');
  await checkBeside(spots, 100);
});
