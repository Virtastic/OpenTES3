// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// WHICH OF THE PEER'S CREATURES TO FIGHT (OT3-750), for _hitfeel.mjs (s218, s219). Pure, no harness:
// server/test/markpick.test.ts pins it.
//
// The probe (actors.lua, omw.state.actorProbe) is keyed by RECORD: one row per record in the
// player's cell, n = how many of that record stand there, and the row is one body (the puppet the
// holder drives, first wins). -2,-7's creatures are levelled-list spawns and at level 1 the Bitter
// Coast lists roll scrib most of the time: the ee5bc661 sweep's first tries of s218 and s219 had
// three scribs there and nothing else netted, and "a unique living creature" (n == 1) never came.
// A list rolling the same record twice is the game, not a bug. So: prefer a unique record (its
// row cannot be another body), else take a duplicated one and PIN THE BODY by the row's engine id
// -- every read of the mark (sampler, dead check, fight target) uses the row only while it is
// still that body.

/** Living netted rows of the probe: [{ rec, row, d }] sorted unique-first, then nearest. */
export function candidates(netObjects, probe, me) {
  const seen = new Set(), out = [];
  for (const rec of Object.values(netObjects || {})) {
    if (seen.has(rec)) continue;
    seen.add(rec);
    const row = (probe || {})[rec];
    if (!row || row.dead || row.id === undefined || row.id === null) continue;
    const d = me ? Math.hypot(row.x - me.x, row.y - me.y) : 0;
    if (!Number.isFinite(d)) continue;
    out.push({ rec, row, d, unique: (row.n ?? 1) === 1 });
  }
  return out.sort((a, b) => (a.unique === b.unique ? a.d - b.d : a.unique ? -1 : 1));
}

/** The mark: { rec, id, n, d } or null. */
export function pickMark(netObjects, probe, me) {
  const [c] = candidates(netObjects, probe, me);
  return c ? { rec: c.rec, id: c.row.id, n: c.row.n ?? 1, d: c.d } : null;
}

/** The probe row of the pinned body, or null while the record's row is another body. */
export function rowOf(probe, mark) {
  const row = (probe || {})[mark.rec];
  return row && row.id === mark.id ? row : null;
}

/** In-page JS (a string) that evaluates to the pinned row or null; `probeExpr` reads the probe. */
export function rowExpr(mark, probeExpr = 'JSON.parse(window.omw.state.actorProbe||"{}")') {
  return `(function(){var r=(${probeExpr})[${JSON.stringify(mark.rec)}];return r&&r.id===${JSON.stringify(mark.id)}?r:null;})()`;
}

/** In-page JS that is true once some living netted creature is in the probe (unique or not). */
export const ANY_LIVING_EXPR = `(function(){var pr=JSON.parse(window.omw.state.actorProbe||"{}");return Object.values(JSON.parse(window.omw.state.netObjects||"{}")).some(function(r){var p=pr[r];return !!p&&!p.dead&&p.id!=null;});})()`;
