// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1160 plays the Seven Graces (TT_SevenGraces) for two players: the seven pilgrimage
// shrines are activator scripts (_pilgrimage.mjs), the hand-in is gated by the steward's local
// completedGraces (templeStewards). This pins, without a browser, the scenario's shape, and on the
// retail masters: every INFO it expects (speaker, filter, result), that Tuls Valen is a steward of
// the right rank, that templeStewards reads exactly the seven journals the scenario walks, that each
// shrine's script takes the offering the scenario gives and writes its journal on button 0, that
// each landing loads the shrine, and that the matrix planner takes and hands in the quest with the
// same lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { expectedIds, filters, infoOf, landingOf, loadedAt, plansOf, resultHas, retail, scriptOn, shape, skipRetail, skipUnless, src } from './tmaplan';

const FILE = 's1160-temple-seven-graces.mjs';

test('s1160: one scenario of that id, the shrines library, the leak check, documented in JOURNEY.md', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  srcMatch(s, /from '\.\/_pilgrimage\.mjs'/);
  srcMatch(s, /QUEST = 'tt_sevengraces'/);
  srcMatch(s, /TULS = 'tuls valen'/);
  srcMatch(s, /seam\(ctx, c, 'a Temple member by the faction: hook/);
  srcMatch(s, /walk\(ctx, b, ORDER\.filter\(\(k\) => k !== LAST\)\)/, 'B walks six graces before asking');
  srcMatch(s, /f\.add\(`B, with six graces of seven/, 'a finished answer to B is a finding');
  const lib = src('_pilgrimage.mjs');
  srcMatch(lib, /seam\(ctx, c, `the walk to /);
  srcMatch(lib, /seam\(ctx, c, `the offering /);
  srcMatch(lib, /bot\(c, `msgbox:\$\{n\}`/, 'the box is answered by its own button');
});

test('s1160 on the retail masters: the lines, the steward, the shrines and the planner agree', { skip: skipRetail(FILE) }, async () => {
  const { db, files } = await retail();
  const { INFO, TULS } = await import('../../wasm-build/mp-scenarios/s1160-temple-seven-graces.mjs' as string) as { INFO: { take: string[]; open: string; done: string[]; doneUntaken: string }; TULS: string };
  const { SHRINES, ORDER } = await import('../../wasm-build/mp-scenarios/_pilgrimage.mjs' as string) as {
    ORDER: string[];
    SHRINES: Record<string, { quest: string; rec: string; line: string; cell: RegExp; plain?: boolean; offer?: [string, number][]; gold?: number; keeper?: { npc: string; stage: number; steps: { topic?: string; choice?: number; expectInfo?: string }[] } }>;
  };
  // The topic: the take, the unfinished answer and the two finished ones, all for Temple speakers of rank 8.
  for (const id of INFO.take) {
    const i = infoOf(db, 'seven graces', id);
    assert.equal(i.faction, 'temple'); assert.equal(i.rank, 8);
    resultHas(i, /Journal TT_SevenGraces 10\b/i, /AddItem "bk_PilgrimsPath" 1/i);
  }
  const open = infoOf(db, 'seven graces', INFO.open);
  assert.equal(open.result.trim(), '', 'the unfinished answer writes nothing');
  filters(open, 'tt_sevengraces', 10);
  for (const id of [...INFO.done, INFO.doneUntaken]) {
    const i = infoOf(db, 'seven graces', id);
    resultHas(i, /Journal TT_SevenGraces 100/i, /ModPCFacRep 20 "Temple"/i);
    filters(i, 'completedgraces', 1);
  }
  // Tuls Valen: a Temple speaker of rank >= 8 carrying templeStewards, which reads the seven journals.
  const { loadExtras } = await import('../tools/quest-plans.mjs' as string) as { loadExtras: (f: string[]) => { npcs: Map<string, { faction?: string; rank: number }> } };
  const tuls = loadExtras(files).npcs.get(TULS);
  assert.equal(tuls?.faction, 'temple'); assert.ok((tuls?.rank ?? 0) >= 8, `Tuls Valen's Temple rank is ${tuls?.rank}`);
  const stewards = scriptOn(db, TULS);
  assert.ok(/Set completedGraces to 1/i.test(stewards), 'templeStewards sets completedGraces');
  assert.ok(/if \( CellChanged == 0 \)\s+Return/i.test(stewards), 'the local is set on a cell change');
  const read = [...stewards.matchAll(/GetJournalIndex (TT_\w+) < 100/gi)].map((m) => m[1]!.toLowerCase()).sort();
  assert.deepEqual(read, ORDER.map((k) => SHRINES[k]!.quest).sort(), 'the scenario walks exactly the seven journals templeStewards reads');
  // Each shrine: its script takes the offering, writes the journal, and the landing loads it.
  for (const k of ORDER) {
    const s = SHRINES[k]!;
    const script = scriptOn(db, s.rec);
    // assert.ok, not match: a failure must not print the script's MessageBox text.
    assert.ok(new RegExp(`Journal ${s.quest} 100`, 'i').test(script), `${s.rec} writes ${s.quest} 100`);
    if (!s.keeper) for (const [item] of s.offer ?? []) assert.ok(new RegExp(`GetItemCount,?\\s*"?${item}"?`, 'i').test(script), `${s.rec} asks for ${item}`);
    if (s.gold) assert.ok(new RegExp(`GetItemCount Gold_001 >= ${s.gold}`, 'i').test(script), `${s.rec} asks for ${s.gold} gold`);
    // OT3-1462: a script whose every MessageBox has no button shows the engine's transient message,
    // never the interactive box activateShrine waits for: such a shrine is `plain` (and only such).
    const asks = /MessageBox "[^"]*"[ \t]+"/i.test(script);
    assert.equal(!!s.plain, !asks, `${s.rec}: plain is ${!!s.plain} but its script ${asks ? 'asks a question' : 'has only plain messages'}`);
    if (/GetButtonPressed/i.test(script)) assert.ok(/button == 0 \)[\s\S]*Journal/i.test(script), `${s.rec}: button 0 is the offering`);
    const land = landingOf(s.line);
    assert.ok(s.cell.test(land.cell), `${k}: the landing ${land.cell} is the cell the scenario waits for (${s.cell})`);
    loadedAt(db, s.rec, land);
  }
  // The Puzzle Canal's keeper: the menu, then the 50 the shrine reads.
  const keep = SHRINES.puzzlecanal!.keeper!;
  const [menu, give] = keep.steps.map((x) => x.expectInfo!);
  resultHas(infoOf(db, 'silver longsword', menu!, keep.npc), /Choice "Yes, take it\." 1/i);
  const gave = infoOf(db, 'silver longsword', give!, keep.npc);
  resultHas(gave, /Journal TT_PuzzleCanal 50/i, /RemoveItem "silver longsword" 1/i);
  filters(gave, '', 1); // the Choice 1 filter
  assert.ok(/GetJournalIndex TT_PuzzleCanal >= 50 \)[\s\S]*Journal TT_PuzzleCanal 100/i.test(scriptOn(db, SHRINES.puzzlecanal!.rec)), 'the Puzzle Canal shrine writes 100 from 50');
  // Every expectInfo of the scenario and the library is one of the pinned lines.
  const pinned = new Set([...INFO.take, INFO.open, ...INFO.done, INFO.doneUntaken, menu!, give!]);
  for (const id of [...expectedIds(src(FILE)), ...expectedIds(src('_pilgrimage.mjs'))]) assert.ok(pinned.has(id), `expectInfo ${id} is not pinned here`);
  // The matrix planner takes and hands in TT_SevenGraces with the same lines.
  const plan = (await plansOf(/^tt_sevengraces$/)).find((p) => p.id === 'tt_sevengraces');
  assert.ok(plan, 'the planner plans tt_sevengraces');
  assert.ok(INFO.take.includes(plan.steps.find((x) => x.stage === 10)!.expectInfo!), 'the planner takes it with the same line');
  assert.ok(INFO.done.includes(plan.steps.find((x) => x.stage === 100)!.expectInfo!), 'and hands it in with the same line');
});
