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
 * [{ i, dx, dy, why, ack: {id, ok, detail}, ackMs, dist, report }], strict, mirrors: {key: value},
 * luaErrors: [lines], logTail: string }. An attempt's dx/dy/why are the heading it walked
 * (OT3-1026); absent or equal to the asked heading, its line is as before.
 */
export function walkFailure(o) {
  const lines = [];
  const seen = flatDist(o.from, o.last);
  lines.push(`[${o.name}] walk:${o.dx},${o.dy} never moved the player ${o.minDist} units (${o.tries} attempts of ${o.ms} ms)`
    + ' — movement is blocked, or the pose mirror is dead');
  lines.push(`  pose mirror: from ${at(o.from)} to ${at(o.last)}: ${f1(seen)} u`);
  // OT3-1026: an attempt that walked another heading than the one asked says which, and why.
  const turned = (a) => typeof a.dx === 'number' && typeof a.dy === 'number' && (a.dx !== o.dx || a.dy !== o.dy);
  const detours = (o.attempts || []).filter(turned);
  if (detours.length) {
    lines.push(`  headings tried: ${[headingText({ dx: o.dx, dy: o.dy }), ...new Set(detours.map((a) => headingText(a)))].join(', ')}`
      + (o.strict ? ' (strict)' : ''));
  }
  for (const a of o.attempts || []) {
    const ack = a.ack ? `ack #${a.ack.id ?? '?'} ${a.ack.ok ? 'ok' : `FAILED ${a.ack.detail ?? ''}`}` : 'no ack';
    lines.push(`  attempt ${a.i}: ${turned(a) ? `${headingText(a)}, ` : ''}${ack} in ${a.ackMs ?? '?'} ms, mirror ${f1(a.dist)} u; ${reportLine(a.report)}`);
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

// OT3-1026: A WALK BLOCKED BY A BODY TURNS, IT DOES NOT PUSH. s198's first try in the 88b3e8a1
// sweep failed `walk:0,1` six times for B with "blocked-by-body ... nearest body Generated:0x10
// 58.1 u at (-9.5,57.4); yaw 0": A's body (A's fight ended beside the mark) stood 58 u straight
// ahead of B, B faced north after its snap, and an actor touching another is stopped dead on every
// step towards it (actorconvexcallback.cpp). handle.walk sent the same heading six times. Now an
// attempt the client diagnoses blocked-by-body is followed by another heading: right of the one
// asked for, then left, then straight away from the nearest body the report names; a detour that
// then meets geometry ("blocked") moves on to the next. A caller that needs the heading itself
// (a wedge test, a walk across a cell border) passes { strict: true } and keeps the old behaviour.
//
// Headings are control space, what `walk:<dx>,<dy>` sets: dx = sideMovement (+ right), dy =
// movement (+ forward). The walker faces `yaw` (OpenMW: 0 = +Y north, clockwise positive, forward
// = (sin yaw, cos yaw), right = (cos yaw, -sin yaw)); the report's body offset is world space.

const r3 = (v) => { const n = Math.round(v * 1000) / 1000; return n === 0 ? 0 : n; };
const unit = (v) => { const l = Math.hypot(v.dx, v.dy); return l > 0 ? { dx: v.dx / l, dy: v.dy / l } : null; };
const SAME = Math.cos((20 * Math.PI) / 180); // two headings within 20 degrees are one heading
const TOWARD = 0.3; // a heading whose cosine with the body's bearing is above this walks into it

/** A world-space offset (wx east, wy north) as a control-space heading for a walker facing `yaw`. */
export function toControl(wx, wy, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { dx: wx * c - wy * s, dy: wx * s + wy * c };
}

/**
 * `v` scaled so its larger component is as large as `ref`'s: full stride, whatever the heading
 * (the engine normalises a diagonal itself; a fraction would be an analog half-push).
 */
export function scaleLike(v, ref) {
  const want = Math.max(Math.abs(ref.dx), Math.abs(ref.dy)) || 1;
  const has = Math.max(Math.abs(v.dx), Math.abs(v.dy));
  if (!(has > 0)) return null;
  return { dx: r3((v.dx / has) * want), dy: r3((v.dy / has) * want) };
}

/** True when two headings are within 20 degrees of each other. */
export function sameHeading(a, b) {
  const ua = unit(a), ub = unit(b);
  return !!ua && !!ub && ua.dx * ub.dx + ua.dy * ub.dy > SAME;
}

/**
 * Straight away from the nearest of `others` ({x, y} world poses) for a walker at `me` ({x, y,
 * yaw}), as a control-space heading at full stride; null without a yaw or anyone to leave.
 */
export function headingAway(me, others) {
  if (!me || typeof me.yaw !== 'number' || !Number.isFinite(me.yaw)) return null;
  let near = null;
  for (const o of others || []) {
    if (!o || !Number.isFinite(o.x) || !Number.isFinite(o.y)) continue;
    const d = Math.hypot(o.x - me.x, o.y - me.y);
    if (!near || d < near.d) near = { d, dx: o.x - me.x, dy: o.y - me.y };
  }
  if (!near || near.d === 0) return null;
  const c = toControl(-near.dx, -near.dy, me.yaw);
  return scaleLike(c, { dx: 0, dy: 1 });
}

/**
 * The heading for the next attempt of handle.walk. `o`: { want: {dx, dy} (what the caller asked),
 * cur: {dx, dy} (the attempt just made), tried: [{dx, dy}] (every heading walked so far, want
 * first), report (that attempt's walkReport or null), strict }. Returns { dx, dy, why, changed }:
 * the same heading (changed false) unless the attempt was blocked by a body, or was a detour that
 * met anything; otherwise the first of right, left, away-from-the-body that is untried and does
 * not walk into the body the report names.
 */
export function nextHeading(o) {
  const cur = { dx: o.cur.dx, dy: o.cur.dy };
  const keep = { ...cur, why: o.cur.why ?? 'asked', changed: false };
  if (o.strict) return keep;
  const v = o.report && o.report.verdict;
  const detour = !sameHeading(cur, o.want);
  if (v !== 'blocked-by-body' && !(detour && v === 'blocked')) return keep;
  const w = o.want;
  const near = o.report && o.report.near;
  const yaw = o.report && typeof o.report.yaw === 'number' && Number.isFinite(o.report.yaw) ? o.report.yaw : null;
  // The body's bearing in control space (null without a yaw: then nothing is judged towards it).
  const body = near && yaw !== null && Number.isFinite(near.dx) && Number.isFinite(near.dy)
    ? unit(toControl(near.dx, near.dy, yaw)) : null;
  const cands = [
    { dx: w.dy, dy: -w.dx, why: 'right' },
    { dx: -w.dy, dy: w.dx, why: 'left' },
  ];
  if (body) cands.push({ dx: -body.dx, dy: -body.dy, why: `away from ${near.id ?? 'the body'}` });
  const tried = o.tried || [];
  for (const c of cands) {
    const s = scaleLike(c, w);
    if (!s) continue;
    if (tried.some((t) => sameHeading(t, s))) continue;
    if (body) { const u = unit(s); if (u.dx * body.dx + u.dy * body.dy > TOWARD) continue; }
    return { ...s, why: c.why, changed: true };
  }
  return keep;
}

/** One heading as the harness logs it: `walk:1,0 (right)`. */
export function headingText(h) {
  return `walk:${h.dx},${h.dy}${h.why && h.why !== 'asked' ? ` (${h.why})` : ''}`;
}
