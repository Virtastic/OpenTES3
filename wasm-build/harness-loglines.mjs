// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-773: THE LINES THAT SAY WHERE A PLAYER WENT, FROM THE WHOLE RUN. After a FAIL the harness
// prints the server log's last ~30 lines; a death a minute earlier that sent a player to the
// respawn point (player.death -> respawn.sent) had long scrolled out, and "A ends in -2,-9" had
// to be inferred from relay stats (opentes3-work/diag/respawn-2-9.md). These events, from the
// FULL log, are printed after the tail, the newest `cap`.
export const MOVE_EVENTS = [
  'player.death', 'respawn.sent', 'stuck.moved', 'conn.move_refused', 'conn.cell_change_refused',
  'phase.private_corpse_hidden', 'quest.corpse_loot',
];
const PREFIXES = ['downed.'];

/** The server log lines (JSON, one per line) whose event is one of MOVE_EVENTS or starts with a
 *  PREFIXES entry, in order, the last `cap`. Non-JSON lines and torn lines are skipped. */
export function moveLines(log, cap = 40) {
  const out = [];
  for (const line of String(log ?? '').split('\n')) {
    const at = line.indexOf('"event":"');
    if (at < 0) continue;
    const end = line.indexOf('"', at + 9);
    if (end < 0) continue;
    const ev = line.slice(at + 9, end);
    if (MOVE_EVENTS.includes(ev) || PREFIXES.some((p) => ev.startsWith(p))) out.push(line);
  }
  return cap > 0 && out.length > cap ? out.slice(-cap) : out;
}

/**
 * OT3-2480: the lines in which an engine says it has no mesh fix list: it could not read it (one bad entry
 * drops all of them) or did not find it. The world then looks like the original with all its faults, and a
 * client and a sim peer that disagree on the list disagree on what is solid. Distinct, the log's stamp off.
 */
export function meshListErrors(lines) {
  return [...new Set((lines ?? []).filter((l) => /Mesh fix list \S+ ignored/.test(l)).map((l) => l.slice(l.indexOf('Mesh fix list ')).trim()))];
}

/** Finding 1398: the engine writes "Refused, not a number: ..." when it keeps a broken value out of the
 *  camera, a body or a shadow view. A client's console is not kept after a run, so the first `cap` of a
 *  client go to the run log as they come, also in a scenario that passes. */
export function tellRefused(logs, say, cap = 5) {
  let told = 0;
  logs.push = (...lines) => {
    for (const l of lines) if (told < cap && String(l).includes('Refused, not a number')) { told++; say(String(l).slice(0, 400)); }
    return Array.prototype.push.apply(logs, lines);
  };
}
