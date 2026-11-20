// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// THE PAIR-MODE ISOLATION CHECK of s710 (OT3-864). Pure, no harness: server/test/qm-isolation.test.ts
// pins it.
//
// What one character's step did to the OTHER character is a DELTA ACROSS THAT STEP: the other's
// journal entry for the plan's quest and purse, read right before the step and right after it.
// It is never "the other's journal against the stage the other's own steps of THIS plan reached":
// both characters play every plan in the same order, and earlier plans move this plan's quest on
// their own -- a journal seam (fg_beneranbounty's quest:fg_vas:100), a greeting whose result
// script journals another quest (divayth fyr's Greeting 1 sets B8_BackDoor3 1), a topic line that
// sets a later stage (athyn sarethi's "redoran hortator" sets B5_SarethiHort 10). The 349d6da7
// pair run counted all 24 such carried-in stages as leaks, among them steps where A never opened
// a dialogue at all (fg_rathunt: eydis fire-eye "noopen") and steps where A's own INFO set nothing
// for B to receive (b8_backdoor3: A got another greeting).

/** A snapshot of what a step must leave alone on the watched character. */
export const snap = (journal, gold) => ({ journal: journal ?? null, gold: gold ?? null });

/** The leak lines for one step: `mover`'s step moved `watched`'s state from `before` to `after`. */
export function stepLeaks(planId, step, mover, watched, before, after) {
  const out = [];
  const what = `${step.act} ${step.stage ?? ''}`.trim();
  for (const k of ['journal', 'gold']) {
    if ((before[k] ?? null) !== (after[k] ?? null)) out.push(`${planId}: ${mover}'s step ${what} moved ${watched}'s ${k} ${before[k] ?? null} -> ${after[k] ?? null}`);
  }
  return out;
}
