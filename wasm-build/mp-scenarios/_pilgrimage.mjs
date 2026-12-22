// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1030: THE TRIBUNAL TEMPLE'S SHRINES, played by the hand (s1160 the Seven Graces, s1161 the
// Patriarch's Assarnibibi shrine). Library, not a scenario (leading underscore).
//
// A pilgrimage shrine is an activator whose OWN local script (shrineKummu, shrinePalace, ...) asks
// a MessageBox question on the frame after OnActivate, reads GetButtonPressed (button 0 = the
// offering), takes the offering from the player, casts its blessing and writes the pilgrimage's
// journal at 100. The run plays exactly that: the hand's Activate on the nearest ref of the
// record (activate:, the engine's activateBy, s211/s450) and the box's own button click
// (bot:msgbox:<n>, OT3-626, s450). What it does NOT play, each logged as a SEAM:
//   - the walk between the shrines: a PositionCell / Position run on a ref of the cell the
//     player stands in (_contract.mjs scriptMove, s460's route); each landing is a door's own
//     destination (DODT) in the shrine's cell or its 3x3 neighbourhood (an exterior Activate
//     finds the ref anywhere in the loaded 3x3, mpTestActivate's nearestContentRef);
//   - the offering itself (the muck, the soul gem, the potion, the gold, ...): give: / AddItem.
// The ids and the landings are read from Morrowind.esm and pinned by server/test/s1160plan.test.ts.
import assert from 'node:assert/strict';
import { bot, stageExpr, stageOf } from './_dialogue.mjs';
import { STEP, countOf, countUntil, give } from './_journey.mjs';
import { converse, scriptMove, seam } from './_contract.mjs';

/** The seven shrines of TT_SevenGraces (templeStewards reads exactly these seven journals). Each:
 *  the journal its script writes, the activator record, the landing line and the cell key the
 *  mirror reads there, and the offering its script takes. `keeper` (the Puzzle Canal) is the
 *  dremora whose "silver longsword" line writes the 50 the shrine reads (the drowning puzzle that
 *  opens the way to him is not played: SEAM). */
export const SHRINES = {
  kummu: {
    quest: 'tt_fieldskummu', rec: 'furn_shrine_vivec_cure_02', where: 'the Fields of Kummu (exterior 1,-5)',
    line: 'Player->Position 17270 -34295 565 0', cell: /^2,-5$/, offer: [['ingred_muck_01', 1]], // Alof's Farmhouse door, 2,-5
  },
  ghostgate: {
    quest: 'tt_ghostgate', rec: 'furn_shrine_vivec_cure_03', where: 'Ghostgate (exterior 2,5)',
    line: 'Player->Position 21772 38791 1322 0', cell: /^2,4$/, offer: [['misc_soulgem_petty', 1]], // the Tower of Dawn's door, 2,4
  },
  gnisis: {
    quest: 'tt_maskvivec', rec: 'ac_shrine_gnisis', where: 'Gnisis, Temple',
    line: 'Player->PositionCell 288 2816 -48 0 "Gnisis, Temple"', cell: /^gnisis, temple$/i, offer: [['p_cure_common_s', 1]],
  },
  ruddyman: {
    quest: 'tt_ruddyman', rec: 'ac_shrine_koalcave', where: 'Koal Cave',
    line: 'Player->PositionCell 2738 887 294 0 "Koal Cave"', cell: /^koal cave$/i, offer: [['ingred_dreugh_wax_01', 1]],
  },
  palace: {
    quest: 'tt_palacevivec', rec: 'ac_shrine_palace', where: 'the Palace of Vivec (exterior 4,-14)',
    line: 'Player->Position 32862 -106876 2043 0', cell: /^4,-14$/, gold: 100, // the Palace's door, 4,-14
  },
  stopmoon: {
    quest: 'tt_stopmoon', rec: 'ac_shrine_stopmoon', where: 'the Stopped Moon (exterior 3,-13)',
    line: 'Player->Position 31756 -103146 669 0', cell: /^3,-13$/, offer: [['p_levitation_s', 1]], // the Hall of Justice's door, 3,-13
  },
  puzzlecanal: {
    quest: 'tt_puzzlecanal', rec: 'ac_shrine_puzzlecanal', where: 'Vivec, Puzzle Canal, Center',
    line: 'Player->PositionCell 5470 7650 848 0 "Vivec, Puzzle Canal, Center"', cell: /^vivec, puzzle canal, center$/i,
    offer: [['silver longsword', 1]], plain: true, // shrinePuzzleCanal asks nothing: one plain MessageBox in the OnActivate frame
    keeper: { npc: 'dremora_ttpc', stage: 50, steps: [{ topic: 'silver longsword', expectInfo: '177882818415072153' }, { choice: 1, expectInfo: '1123312651276024537' }] },
  },
};
export const ORDER = ['kummu', 'ghostgate', 'gnisis', 'ruddyman', 'palace', 'stopmoon', 'puzzlecanal'];

/** The script message box on screen: { msgbox, msgboxText, msgboxButtons } (bot:msgbox, s450). */
export const boxOf = (c) => bot(c, 'msgbox', { what: 'the message box on screen' });

/** Waits up to `ms` for a box (`want(r)` true); the report, or null. */
export async function waitBox(ctx, c, want = (r) => r.msgbox, ms = 15_000) {
  let r = null;
  for (const until = Date.now() + ms; Date.now() < until;) {
    r = await boxOf(c);
    if (want(r)) return r;
    await ctx.sleep(500);
  }
  return null;
}

/** The hand's Activate on the nearest ref of `rec`, then the script's own boxes: the question
 *  (two or more buttons) is answered with button `answer` (0 = the offering), every message after
 *  it is dismissed by its only button, until no box is left. Returns the boxes it saw, as
 *  { text, buttons } (logged, never asserted on: the text is the game's). */
export async function activateShrine(ctx, c, rec, { answer = 0, tries = 3, plain = false } = {}) {
  // OT3-1462: a shrine whose script asks no question (shrinePuzzleCanal, shrineAssarnibibi:
  // `if ( OnActivate == 0 ) Return` then MessageBox "..." with NO buttons) shows the engine's
  // transient message (InterpreterContext::messageBox -> WindowManager::messageBox), never an
  // interactive box, so bot:msgbox never reports it. Its proof is the journal the caller waits
  // for: one Activate, no box to wait for or answer (another Activate would only replay it).
  if (plain) {
    await c.cmd(`activate:${rec}`);
    ctx.log(`  (${c.name}: ${rec}: a plain message, no box to answer)`);
    return [];
  }
  const stale = await boxOf(c);
  if (stale.msgbox) await bot(c, 'msgbox:0', { what: 'a box left from before' }).catch(() => {});
  const seen = [];
  let first = null;
  for (let i = 0; i < tries && !first; i++) {
    await c.cmd(`activate:${rec}`);
    first = await waitBox(ctx, c);
  }
  assert.ok(first, `${c.name}: the Activate on ${rec} drew no message box from its script (${tries} tries; console: ${c.logMatches(/mpTestActivate/).slice(-2).join(' | ')})`);
  let r = first;
  for (let k = 0; r && r.msgbox && k < 6; k++) {
    seen.push({ buttons: r.msgboxButtons.length });
    const n = r.msgboxButtons.length > 1 ? answer : 0;
    await bot(c, `msgbox:${n}`, { what: `button ${n} of the box of ${rec}` });
    r = await waitBox(ctx, c, (x) => x.msgbox, 4_000);
  }
  ctx.log(`  (${c.name}: ${rec}: ${seen.length} box(es), buttons ${JSON.stringify(seen.map((s) => s.buttons))})`);
  return seen;
}

/** One shrine of SHRINES for `c`, from the cell it stands in (`via`: a record placed there):
 *  the trip (SEAM), the offering (SEAM), the keeper's line if any, the Activate and the box;
 *  waits for the shrine's journal at 100. Returns the record to travel on from (the shrine). */
export async function pilgrimage(ctx, c, key, via) {
  const s = SHRINES[key];
  seam(ctx, c, `the walk to ${s.where} is not played: ${s.line} on ${via}`);
  await scriptMove(ctx, c, via, s.line, s.cell, `placed at ${s.where}`);
  for (const [item, n] of s.offer ?? []) { seam(ctx, c, `the offering ${n} ${item} given with give:`); await give(ctx, c, item, n); }
  if (s.gold) {
    seam(ctx, c, `the offering ${s.gold} gold added by Player->AddItem`);
    const had = await countOf(c, 'gold_001');
    await c.cmd(`mwscript:${s.rec}:Player->AddItem gold_001 ${s.gold}`);
    assert.ok(await countUntil(ctx, c, 'gold_001', (n) => n >= had + s.gold, 20_000) >= had + s.gold, `${c.name}: the ${s.gold} gold did not arrive (mwscript: on ${s.rec})`);
  }
  if (s.keeper) {
    seam(ctx, c, `the drowning puzzle that opens the way to ${s.keeper.npc} is not played`);
    await converse(ctx, c, s.keeper.npc, s.keeper.steps);
    await c.waitFor(stageExpr(s.quest, s.keeper.stage), STEP, `${c.name}: ${s.keeper.npc}'s line did not write ${s.quest} ${s.keeper.stage} (engine journal ${JSON.stringify(await stageOf(c, s.quest))})`);
  }
  await activateShrine(ctx, c, s.rec, { plain: !!s.plain });
  await c.waitFor(stageExpr(s.quest, 100), STEP, `${c.name}: the shrine ${s.rec} did not write ${s.quest} 100 (engine journal ${JSON.stringify(await stageOf(c, s.quest))})`);
  ctx.log(`ok: ${c.name}: ${s.quest} 100 at ${s.where}`);
  return s.rec;
}
