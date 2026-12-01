// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 055: THE NPC-ON-NPC FIGHTS A DIALOGUE RESULT STARTS. In the retail data six INFO results
// set one NPC on another: Ra'Zahr's "new clothes" (Therana->StartCombat "Ra'Zahr"), Hlormar
// Wine-Sot's "Sosia's offer" (StartCombat "Sosia Caristiana"), Tul's "the choice I give you"
// (Sterdecan->StartCombat Tul), Saprius Entius's greeting (StartCombat "Ordinator Wander_ILPE_1")
// and Athyn Sarethi's greeting (the two assassins on him). A result runs on the talker's client,
// where those actors are AI-off puppets of the sim peer's, so the client sends the fight as an
// order (mwmp/puppets dialogueOrdersFight) and the server admits only a line the data has
// (content-table.json dialogueFights, worldstate.ts). A fight on the player is the talker's own
// combat claim and is not listed.
const ARG = String.raw`(?:"([^"]+)"|([\w'.-]+))`;
const FIGHT_RE = new RegExp(String.raw`^\s*(?:` + ARG + String.raw`\s*->\s*)?startcombat\s*,?\s*` + ARG + String.raw`\s*$`, 'i');

/** [speaker ('*' when the INFO names none), actor, target] for each NPC-on-NPC StartCombat line of
 *  one dialogue result, lower case. An implicit actor is the speaker (none without one). */
export function dialogueFightsOf(result, speaker) {
  const sp = String(speaker ?? '').toLowerCase();
  const out = [];
  for (const raw of String(result).split(/\r?\n/)) {
    const m = FIGHT_RE.exec(raw.replace(/;.*$/, ''));
    if (!m) continue;
    const actor = (m[1] ?? m[2] ?? sp).toLowerCase();
    const target = (m[3] ?? m[4]).toLowerCase();
    if (target === 'player' || !actor) continue;
    out.push([sp || '*', actor, target]);
  }
  return out;
}
