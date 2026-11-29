// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-997: A WALK THAT WENT NOWHERE SAYS WHO, WHERE AND WHY. handle.walk (mp-harness.mjs) issues
// `walk:<dx>,<dy>,<ms>` until the pose mirror has moved minDist; when it never does it used to
// throw one line -- "walk:0,1 never moved the player 10 units (6 attempts) -- movement is blocked,
// or the pose mirror is dead" -- naming no player, no pose and no client state. Gate g40b on
// 4a2a73a7 failed s198 exactly so, and the run could not say which of its three clients stood
// still, nor whether it was paused, held, blocked by a body, or walking with a dead mirror.
//
// The message built here names the player and the command, gives the pose at the start and at
// the end with the distance the mirror saw, one line per attempt (its command ack, what the mirror
// saw, and the client's own walkReport for that walk: player.lua/walkreport.lua's verdict from the
// engine's position, the frames and simulated seconds, the UI mode, what held the body, the
// nearest other body, the poses sent and the mirror's age), the client mirrors that bear on
// movement, the Lua errors and the console tail. Pure, so server/test/harness-walk.test.ts pins
// it without a browser.

const f1 = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(1) : '?');
const at = (p) => (p ? `(${f1(p.x)},${f1(p.y)},${f1(p.z)})` : '(none)');

/** The horizontal distance between two poses (what handle.walk measures), or NaN. */
export function flatDist(a, b) {
  if (!a || !b) return Number.NaN;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** walkReport mirror text -> the report, or null (absent: an engine baked before OT3-997). */
export function parseWalkReport(text) {
  if (typeof text !== 'string' || text === '') return null;
  try {
    const r = JSON.parse(text);
    return r && typeof r === 'object' && typeof r.verdict === 'string' ? r : null;
  } catch {
    return null;
  }
}

/** One walkReport as one line: the verdict first, then what explains it. */
export function reportLine(r) {
  if (!r) return 'no walkReport (an engine baked before OT3-997, or the walk had not ended)';
  const parts = [`#${r.n} ${r.verdict}: engine moved ${f1(r.moved)} u in ${r.frames} frames`
    + ` (${f1(r.sim)} s simulated of ${f1(r.wall)} s, ${r.paused ?? '?'} unsimulated)`];
  parts.push(`ui ${r.ui ?? 'none'}${r.modes ? ` (seen ${r.modes.join('/')})` : ''}${r.worldPaused ? ' PAUSED' : ''}${r.pageHold ? ' pageHold' : ''}`);
  const h = r.holds || {};
  const held = ['dead', 'downed', 'paralyzed', 'knocked'].filter((k) => h[k]);
  parts.push(`holds ${held.length ? held.join('+') : 'none'}, controls ${h.controls ?? '?'}, ground ${h.ground ?? '?'}, enc ${h.enc ?? '?'}/${h.cap ?? '?'}, fatigue ${h.fatigue ?? '?'}`);
  if (r.near) parts.push(`nearest body ${r.near.id ?? '?'} ${f1(r.near.d)} u at (${f1(r.near.dx)},${f1(r.near.dy)})`);
  parts.push(`yaw ${r.yaw ?? '?'}, poses sent ${r.poses ?? '?'}, mirror age ${f1(r.mirrorAge)} s`);
  return parts.join('; ');
}

/** What the reports say, across the attempts: the line a reader acts on. */
export function walkVerdict(attempts, sawMirror) {
  const reps = attempts.map((a) => a.report).filter(Boolean);
  if (reps.length === 0) return 'no walkReport from the client: the cause cannot be told from here (see the attempts and the log tail)';
  const verdicts = [...new Set(reps.map((r) => r.verdict))];
  // Each report measures its own walk from where that walk began; summed, they are what the engine
  // covered. A mirror that saw under half of it did not follow the body.
  const engine = reps.reduce((n, r) => n + (typeof r.moved === 'number' ? r.moved : 0), 0);
  if (engine >= 1 && !(sawMirror >= engine / 2)) {
    return `the ENGINE moved the body ${engine.toFixed(1)} u (${verdicts.join(', ')}) but the pose mirror saw ${f1(sawMirror)} u: the mirror (movementTick) is not following`;
  }
  return `the client's engine says: ${verdicts.join(', ')}`;
}

/**
 * The failure message. `o`: { name, dx, dy, ms, minDist, tries, from, last, attempts:
 * [{ i, ack: {id, ok, detail}, ackMs, dist, report }], mirrors: {key: value}, luaErrors: [lines],
 * logTail: string }.
 */
export function walkFailure(o) {
  const lines = [];
  const seen = flatDist(o.from, o.last);
  lines.push(`[${o.name}] walk:${o.dx},${o.dy} never moved the player ${o.minDist} units (${o.tries} attempts of ${o.ms} ms)`
    + ' — movement is blocked, or the pose mirror is dead');
  lines.push(`  pose mirror: from ${at(o.from)} to ${at(o.last)}: ${f1(seen)} u`);
  for (const a of o.attempts || []) {
    const ack = a.ack ? `ack #${a.ack.id ?? '?'} ${a.ack.ok ? 'ok' : `FAILED ${a.ack.detail ?? ''}`}` : 'no ack';
    lines.push(`  attempt ${a.i}: ${ack} in ${a.ackMs ?? '?'} ms, mirror ${f1(a.dist)} u; ${reportLine(a.report)}`);
  }
  lines.push(`  ${walkVerdict(o.attempts || [], seen)}`);
  const m = o.mirrors || {};
  const keys = Object.keys(m);
  if (keys.length) lines.push(`  client: ${keys.map((k) => `${k}=${m[k] === '' || m[k] == null ? '-' : m[k]}`).join(' ')}`);
  const lua = [...new Set(o.luaErrors || [])];
  if (lua.length) lines.push(`--- LUA ERRORS (${lua.length}) ---`, ...lua.slice(0, 5));
  lines.push('--- last logs ---', String(o.logTail ?? ''));
  return lines.join('\n');
}

/** The client mirrors handle.walk reads at a failure, as one page expression (JSON). */
export const WALK_MIRRORS = ['state', 'cell', 'uiMode', 'stance', 'selfDivergence', 'selfSnap', 'selfStale',
  'selfCorrPath', 'restoreHold', 'clientAuthority', 'downed'];
export const WALK_MIRRORS_EXPR = `JSON.stringify((function(s){ s = s || {}; var o = {}; ${JSON.stringify(WALK_MIRRORS)}`
  + '.forEach(function(k){ o[k] = s[k] == null ? "" : String(s[k]); }); return o; })(window.omw && window.omw.state))';
