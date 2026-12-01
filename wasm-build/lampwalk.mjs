// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1071 / OT3-1048: the pure part of s1284 (the lamp and shadow walk), without a browser:
// the plan (which of s1280's places, at which hours, through which sequences), and the verdicts on
// the engine's own counters read each frame (window.__omwLightStats from lightmanager.cpp,
// window.__omwShadowStats from mwshadowtechnique.cpp, both in drawup.mjs FRAME_STATE).
// Pinned by server/test/lampwalk.test.ts.

import { PLACES, placeNamed } from './drawup.mjs';

/** The hours: night for the lamps (OT3-1071), a low afternoon sun for the long shadows (OT3-1048). */
export const LAMPWALK_HOURS = { night: 23, afternoon: 16 };
export const LAMPWALK_HOUR_ORDER = ['night', 'afternoon'];

/**
 * The routes: s1280's places (drawup.mjs PLACES), each at the hours that show what these tickets
 * changed. Night: the towns with lamps (Balmora's street, the known pop spot; Seyda Neen's street
 * and pier lanterns; Vivec's canton across the water) and two interiors with many light refs.
 * Afternoon: the towns and the open ground where a shadow 15-58 m out is new (Ascadian Isles,
 * Ghostgate).
 */
export const ROUTES = [
  { place: 'balmora-street', hours: ['night', 'afternoon'] },
  { place: 'seyda-street', hours: ['night', 'afternoon'] },
  { place: 'seyda-docks', hours: ['night'] },
  { place: 'vivec-canton', hours: ['night'] },
  { place: 'isles-fields', hours: ['afternoon'] },
  { place: 'ghostgate', hours: ['afternoon'] },
  { place: 'vivec-waistworks', hours: ['night'] },
  { place: 'balmora-mages', hours: ['night'] },
];

/** The sequences of a segment: a still control, a slow turn, a long walk out and the same walk back. */
export const LAMPWALK_SEQUENCES = ['still', 'turn', 'walk', 'back'];
export const LAMPWALK_WALK_MS = 12_000;

const lc = (s) => String(s).trim().toLowerCase();

/**
 * The segments in order, an hour block at a time (exteriors, then that hour's interiors).
 * Returns { blocks: [hour], segments: [{ key, place, hour, hourValue, interior, sequences }] }.
 */
export function lampwalkPlan({ places = [], hours = [] } = {}) {
  const ps = places.map(lc).filter(Boolean);
  const hs = hours.map(lc).filter(Boolean);
  for (const p of ps) if (!ROUTES.some((r) => r.place === p)) throw new Error(`unknown place "${p}" (lampwalk.mjs ROUTES: ${ROUTES.map((r) => r.place).join(', ')})`);
  for (const h of hs) if (!(h in LAMPWALK_HOURS)) throw new Error(`unknown hour "${h}" (${LAMPWALK_HOUR_ORDER.join(', ')})`);
  const segments = [];
  const blocks = [];
  for (const hour of LAMPWALK_HOUR_ORDER) {
    if (hs.length && !hs.includes(hour)) continue;
    const here = ROUTES.filter((r) => r.hours.includes(hour) && (!ps.length || ps.includes(r.place)))
      .map((r) => ({ r, p: placeNamed(r.place) }))
      .sort((a, b) => Number(!!a.p.interior) - Number(!!b.p.interior));
    if (!here.length) continue;
    blocks.push(hour);
    for (const { r, p } of here) {
      segments.push({ key: `${r.place}-${hour}`, place: r.place, hour, hourValue: LAMPWALK_HOURS[hour], interior: !!p.interior, sequences: [...LAMPWALK_SEQUENCES] });
    }
  }
  if (!segments.length) throw new Error('the selection keeps nothing');
  return { blocks, segments };
}

/** The run's budget in minutes: the boot, each hour block (rest, weather), each segment. */
export function lampwalkMinutes(plan, { bootMin = 7, hourMin = 5, segmentMin = 4.5 } = {}) {
  return Math.ceil(bootMin + plan.blocks.length * hourMin + plan.segments.length * segmentMin + 10);
}

const LIGHT_KEYS = ['lists', 'overflow', 'changed', 'repicks'];

/**
 * The light counters over a sequence (window.__omwLightStats are running totals): the growth from
 * the first reading to the last, and the most candidates one object had. null when the engine
 * exposes none (a bake before OT3-1071).
 */
export function lightDelta(states) {
  const s = (states ?? []).map((x) => x?.lights).filter((l) => l && typeof l === 'object' && Number.isFinite(l.lists));
  if (!s.length) return null;
  const a = s[0], b = s[s.length - 1];
  const out = {};
  for (const k of LIGHT_KEYS) out[k] = Number.isFinite(a[k]) && Number.isFinite(b[k]) ? b[k] - a[k] : null;
  out.maxCand = Math.max(...s.map((l) => (Number.isFinite(l.maxCand) ? l.maxCand : 0)));
  out.maxLights = Number.isFinite(b.maxLights) ? b.maxLights : null;
  out.readings = s.length;
  return out;
}

/**
 * The light verdict of one sequence. Problems (fail the run): no counters at all (the bake has no
 * OT3-1071), or in the still control a lamp that switched on some object while nothing moved.
 * Notes (reported): cut changes while turning or walking (lamps come into and leave range; a
 * finding beside them is the pop to read).
 */
export function lightVerdict(kind, delta) {
  if (!delta) return { problems: ['the engine exposes no window.__omwLightStats: a bake before OT3-1071, or a release (TEST_HOOKS=0) engine'], notes: [] };
  const problems = [], notes = [];
  if (kind === 'still' && delta.changed > 0) problems.push(`standing still, ${delta.changed} object light lists changed their lamps (the cut must hold with nothing moving)`);
  else if (delta.changed > 0) notes.push(`${delta.changed} light-list cut changes of ${delta.overflow} overflowing picks`);
  if (delta.maxCand > (delta.maxLights ?? Infinity)) notes.push(`an object had ${delta.maxCand} candidate lights for ${delta.maxLights} slots`);
  return { problems, notes };
}

/**
 * The shadow verdict of one sequence outdoors. `maps` is the page's [Shadows] number of shadow
 * maps, `split` where the near cascade must end (webCascadeSplit with the scene range open).
 * Problems: no counters (a bake before OT3-1048), fewer cascades than the page asked for, or a
 * split that moved (the swim's first cause). Interiors are not judged (a short view clamps it).
 */
export function shadowVerdict(states, { maps, split, interior = false } = {}) {
  const s = (states ?? []).map((x) => x?.shadows).filter((v) => v && typeof v === 'object' && Number.isFinite(v.cascades));
  const out = { readings: s.length, cascades: [...new Set(s.map((v) => v.cascades))], splits: [...new Set(s.map((v) => v.split))], problems: [] };
  if (interior) return out;
  if (!s.length) { out.problems.push('the engine exposes no window.__omwShadowStats: a bake before OT3-1048, or a release (TEST_HOOKS=0) engine'); return out; }
  if (Number.isFinite(maps) && s.some((v) => v.cascades !== maps)) out.problems.push(`cascades ${out.cascades.join('/')}, the page asked for ${maps}`);
  if (maps >= 2) {
    const sp = s.map((v) => v.split).filter(Number.isFinite);
    if (sp.length && Math.max(...sp) - Math.min(...sp) > 1) out.problems.push(`the cascade split moved: ${Math.min(...sp)}..${Math.max(...sp)} (it must be a fixed distance)`);
    else if (Number.isFinite(split) && sp.length && Math.abs(sp[0] - split) > 1 && s.every((v) => v.far > split)) out.problems.push(`the cascade split is ${sp[0]}, not ${split}`);
  }
  return out;
}

/** webCascadeSplit (mwshadowtechnique.cpp) with the scene range open: where cascade i of m ends. */
export const expectedSplit = (maxDistance, maps, ratio = 0.5, bias = 0) => (maps >= 2 ? (1 - ratio) * maxDistance * (1 / maps) + bias : 0);

export { PLACES };
