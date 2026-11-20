// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// THE QUEST MATRIX RUNNER'S PURE PARTS (s710, OT3-865). No harness: server/test/qm-runner.test.ts
// pins them. Library, not a scenario (leading underscore).
//
// What the 349d6da7 solo run (128 plans, 89 blocked) taught:
//   - ONE CHARACTER FOR EVERY PLAN poisons the later plans. c3_destroydagoth's script steps (the
//     2nd plan) and the sleepers' seams put the character at the endgame (Dralas Gilu's and
//     Kaushad's "after Dagoth Ur" greetings answered); a2_4_milo_hola_go's seam a2_4_milogone 20
//     made SpyMasterScript disable Caius Cosades (9 plans "not seen"); fg_killcronies 10 made
//     eydisScript and lorbumolScript StartCombat (16 plans: "noopen", the window refused in
//     combat); its seam killed Lorbumol; b1_urshilakukill killed Nibani Maesa (4 plans: no-npc);
//     fg_beneranbounty's seam fg_vas 100 answered "vas" with the after-the-quest line. So each
//     plan gets a FRESH character by default (QUEST_FRESH=0 keeps one for the whole run).
//   - A `dead` seam travels to the victim and the talk then ran in the victim's cell (persius
//     mercius, hrundi, sjoring hard-heart, kurapli, gindrala hleran, velanda omani, nevena ules,
//     yngling half-troll "not seen"): travelling seams go first, then the step's own cell.
//   - QUEST_OUT named a host path the harness container cannot see (EACCES on mkdir): the
//     harness mounts it now, and a failed write falls back to quest-matrix/ in the checkout.

const OFF = /^(0|false|off|no|run)$/i;

/** One fresh character per plan, unless QUEST_FRESH says one character plays the whole run. */
export const freshPerPlan = (env) => !OFF.test(String(env.QUEST_FRESH ?? '1'));

/** The step's seams in the order the runner meets them: the ones that travel (a `dead` seam with
 *  a cell walks to the victim) first, so the step's own cell and its NPC-side seams (disposition,
 *  local, both run on the speaker's ref) come after the last trip. Stable otherwise. */
export function seamOrder(seams) {
  const list = Array.isArray(seams) ? seams : [];
  const travels = (s) => s && s.k === 'dead' && !!s.cell && Array.isArray(s.pos);
  return [...list.filter(travels), ...list.filter((s) => !travels(s))];
}

/** True when the character's journal for the quest already stands past this step's stage (a line
 *  of an earlier step set a later stage too: athyn sarethi's "redoran hortator" sets 10 with 5). */
export function alreadyPast(journal, stage) {
  if (stage === undefined || stage === null) return false;
  const j = Number(journal);
  return Number.isFinite(j) && j > Number(stage);
}

/** Where the matrix JSON goes: QUEST_OUT (relative to the checkout), else
 *  quest-matrix/<run id>-<mode>[-classes].json under it. `join`/`isAbsolute` from node:path. */
export function matrixPath(env, root, runId, mode, { join, isAbsolute }) {
  if (env.QUEST_OUT) return isAbsolute(env.QUEST_OUT) ? env.QUEST_OUT : join(root, env.QUEST_OUT);
  const classes = /^(1|true|on|yes)$/i.test(env.HARNESS_SCRIPT_CLASSES ?? '') ? '-classes' : '';
  return join(root, 'quest-matrix', `${runId}-${mode}${classes}.json`);
}

/** The place a matrix goes when its own path cannot be written: quest-matrix/ in the checkout,
 *  under the same file name. */
export const fallbackPath = (root, out, { join, basename }) => join(root, 'quest-matrix', basename(out));
