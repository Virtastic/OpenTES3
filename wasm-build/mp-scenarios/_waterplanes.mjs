// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-912/913: THE SIM PEER'S WATER PLANES, AS IT SAYS THEM. Library, not a scenario (leading
// underscore). Scene::syncSimPeerWater says one "[mp] water planes: ..." line whenever what it
// decided changes (openmw/apps/openmw/mwworld/waterplane.hpp describeSimPeerWater):
//   water planes: shared on at -1 (an exterior is held) | rooms: Addamasartus at -760 | dry: Seyda Neen, Arrille's Tradehouse
// The format is pinned on both sides: testwaterplane.cpp (the C++ text) and
// server/test/simpeerwater.test.ts (this parser reads those exact strings).

const MARK = 'water planes: ';

/** One line's decision, or null when `text` is not a water planes line.
 *  { shared: { on, at (number|null), why ('exterior'|'deciding'|'unchanged') }, rooms: [{ cell, level }], dry: [cell] } */
export function parseWaterPlanes(text) {
  const s = String(text ?? '');
  const at = s.indexOf(MARK);
  if (at < 0) return null;
  const parts = s.slice(at + MARK.length).split(' | ');
  if (parts.length !== 3 || !parts[0].startsWith('shared ') || !parts[1].startsWith('rooms:') || !parts[2].startsWith('dry:')) return null;
  const sh = parts[0].slice('shared '.length);
  let shared;
  if (sh === 'unchanged (nothing decides)') shared = { on: null, at: null, why: 'unchanged' };
  else {
    const m = /^(on|off)(?: at (-?\d+))? \((an exterior is held|the deciding cell)\)$/.exec(sh);
    if (!m) return null;
    shared = { on: m[1] === 'on', at: m[2] === undefined ? null : Number(m[2]), why: m[3] === 'an exterior is held' ? 'exterior' : 'deciding' };
  }
  const list = (p, head) => {
    const body = p.slice(head.length).trim();
    return body === 'none' || body === '' ? [] : body.split('; ');
  };
  const rooms = [];
  for (const r of list(parts[1], 'rooms:')) {
    const m = /^(.*) at (-?\d+)$/.exec(r);
    if (!m) return null;
    rooms.push({ cell: m[1], level: Number(m[2]) });
  }
  return { shared, rooms, dry: list(parts[2], 'dry:') };
}

/** Every water planes line among `lines` (peerLines(ctx)), parsed, in order. */
export function waterPlaneLines(lines) {
  const out = [];
  for (const l of lines) {
    const p = parseWaterPlanes(l);
    if (p) out.push({ ...p, text: String(l) });
  }
  return out;
}

const lc = (s) => String(s).toLowerCase();
/** A Morrowind (ESM3) exterior's water level: OpenMW puts it at -1, not 0 (mwworld/cell.cpp,
 *  `mWaterHeight = -1.f`); s912's first run (sweep c2ab0bde) logged "shared on at -1". */
export const EXTERIOR_WATER = -1;
/** The shared plane stayed on at the exterior's level because an exterior was held. */
export const exteriorPlaneOn = (p) => p.shared.on === true && p.shared.at === EXTERIOR_WATER && p.shared.why === 'exterior';
/** `p` lists `cell` among the held dry interiors. */
export const listsDry = (p, cell) => p.dry.some((d) => lc(d) === lc(cell));
/** `p` gives `cell` a room plane of its own; at `level` when given. */
export const roomPlaneOf = (p, cell) => p.rooms.find((r) => lc(r.cell) === lc(cell)) ?? null;
