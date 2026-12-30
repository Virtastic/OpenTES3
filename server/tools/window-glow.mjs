#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1245: which windows shine at night, seen from the street, and from when to when. The rules, their check against the
// player's own Data Files, and the short list of what the rules cannot see from the street:
//   openmw/files/data/windows/windowglow.yaml   (window textures and the names of the empty houses: no place, no picture)
//
//   node tools/window-glow.mjs --data-dir <Data Files> [--write [file]] [--windows]     (--windows: every window, as JSON)
//
// The engine has the same rules in openmw/components/sceneutil/windowglow.hpp and draws by them with ?windowlight=1
// (openmw/apps/openmw/mwrender/windowlights.cpp); server/test/windowglow.test.ts holds the two together.
//
// A window shines only when
//   - its house is lived in: behind the nearest door there is a living person, or a bed and somebody's name on the house or
//     on things in it, and the house is not called abandoned or vacant. The dead do not count;
//   - it stands: a house that a quest puts up or takes away is the engine's to know (it draws only what is there);
//   - it is not a closed plank shutter, and not a lamp (they carry a light already).
// The old Dunmer strongholds have 89 windows, the most of all, and nobody has lived there for ages: they stay dark.
//
// Everything about one window comes from its house's name, its own place and the hour. So all players see the same at the same hour,
// whatever they loaded first, and nothing is sent.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openArchives, parseNif } from './mesh-cost.mjs';
import { readRecords, sub, zstr } from './esm-reader.mjs';

/** Window textures seen from outside, and how bright: `glow` is the most the brightest part of the pane gets of the lamp.
 *  floor and gain turn the picture's own brightness into light (floor + gain * brightness): leading stays dark, amber glass
 *  glows all over (its picture is nearly black), and of woven reed it is the holes that shine. */
export const PANES = [
  { texture: 'tx_win_weather00', dark: 'a ruin' }, // the old Dunmer strongholds
  { texture: 'tx_window_diamond_01', glow: 0.7, floor: -0.15, gain: 1.8 },
  { texture: 'tx_glass_amber_02', glow: 0.6, floor: 0.3, gain: 1.8 },
  { texture: 'tx_mh_window_01', glow: 0.7, floor: -0.05, gain: 2.0 },
  { texture: 'tx_mh_palace_win_01', glow: 0.7, floor: -0.05, gain: 2.0 },
  { texture: 'tx_s_windowpane', glow: 0.55, floor: 0, gain: 1.1 },
  { texture: 'tx_shack_screen', only: 'ex_de_shack', glow: 0.28, floor: 0.7, gain: -2.0 },
  // The asset pack's common houses and shacks: glass, walls and roof in one picture. area: the part of it that is the glass above
  // (u0, v0, u1, v1; the pictures repeat sideways only). Not the awnings, which hang in no house's window.
  { texture: 'tx_nordcommon_atlas', only: 'ex_common', glow: 0.7, floor: -0.15, gain: 1.8, area: [-100, 0.937, 100, 0.97] },
  { texture: 'atlad_shack', only: 'ex_de_shack_0', glow: 0.28, floor: 0.7, gain: -2.0, area: [0, 0.749, 0.746, 0.813] },
];
/** Doors further than this from a window belong to another house. */
export const NEAR = 2200;
const LATE_WORDS = ['inn', 'tavern', 'tradehouse', 'cornerclub', 'club', 'guild', 'temple', 'hall', 'palace', 'tower', 'manor', 'waistworks'];
const EARLY_WORDS = ['shack', 'farmhouse', 'hut'];
/** Inns whose name does not say so. */
const INNS = ["ald-ruhn, the rat in the pot", "caldera, shenk's shovel", 'ebonheart, six fishes', 'mournhold, the winged guar'];
/** Doors that lead down, not into the house above. */
const BELOW = /sewers|underground|^old mournhold|^bamz-amschend/i;
/** Open late: inns, guilds, temples and the like; not the shacks of a manor. By houseOf(). */
export function openLate(house) {
  const words = house.split(/[^a-z]+/).filter(Boolean);
  return INNS.includes(house) || (words.some((w) => LATE_WORDS.includes(w)) && !EARLY_WORDS.includes(words.at(-1)));
}

/** 0..1 from a text (its UTF-8 bytes), the same everywhere. */
export function chance(text) {
  let h = 0x811c9dc5;
  for (const byte of Buffer.from(text, 'utf8')) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12; h = Math.imul(h, 0x297a2d39) >>> 0; h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** A window's own name: where it stands, in whole units. */
export const keyOf = (pos) => pos.slice(0, 3).map((v) => Math.floor(v + 0.5)).join(',');
/** Windows this near their door are always in use: they are the room one steps into, and somebody is in it. */
export const FRONT = 300;

/**
 * When the lamp behind a window burns: [from, to] in hours of the evening it begins in (25.5 is half past one), or null for a room
 * nobody uses (a canton's one ring of glass is no single room). house: houseOf(). key: keyOf(). far: to its door.
 */
export function hours(house, key, far) {
  if (far > FRONT && !house.endsWith('waistworks') && chance(`${house}|${key}|used`) < 0.25) return null;
  const from = 18.2 + 1.3 * chance(`${house}|on`) + 0.5 * chance(`${house}|${key}|on`);
  const to = openLate(house) ? 24 + 2.5 * chance(`${house}|off`) : 21.5 + 2 * chance(`${house}|off`);
  return [from, to + 0.8 * chance(`${house}|${key}|off`)];
}

/** How much of its light a window gives at an hour of the day (0 to 24): a lamp is lit and put out within three minutes. */
const EASE = 0.05;
export function litAt(lit, hour) {
  const evening = hour < 12 ? hour + 24 : hour, ramp = (x) => Math.min(Math.max(x / EASE, 0), 1);
  return lit ? ramp(evening - lit[0]) * ramp(lit[1] - evening) : 0;
}

const horizontal = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] - b[2]) * 0.5);
/** A house by its rooms: "Balmora, Hlaalu Council Manor: Upstairs" -> "balmora, hlaalu council manor". */
export const houseOf = (cell) => cell.split(':')[0].trim().toLowerCase();

/** Everything the survey needs of the data files, in load order. */
export function readWorld(files) {
  const objects = new Map(), scripts = [], streets = new Map(), rooms = new Map();
  files.forEach((file, index) => {
    for (const r of readRecords(file)) {
      if (r.type === 'SCPT') { scripts.push(zstr(sub(r, 'SCTX')).toLowerCase()); continue; }
      if (r.type !== 'CELL') {
        const id = zstr(sub(r, 'NAME')).toLowerCase();
        if (!id || !['STAT', 'ACTI', 'DOOR', 'NPC_', 'CONT', 'CREA'].includes(r.type)) continue;
        const stats = r.type === 'NPC_' ? sub(r, 'NPDT') : null;
        objects.set(id, { type: r.type, path: 'meshes\\' + zstr(sub(r, 'MODL')).toLowerCase().replace(/\//g, '\\'), script: zstr(sub(r, 'SCRI')),
          dead: !!stats && stats.length === 52 && stats.readUInt16LE(38) === 0 });
        continue;
      }
      const data = sub(r, 'DATA'); if (!data) continue;
      const flags = data.readUInt32LE(0), inside = !!(flags & 1), sky = !inside || !!(flags & 0x80), name = zstr(sub(r, 'NAME'));
      const key = inside ? name : `${data.readInt32LE(4)},${data.readInt32LE(8)}`, map = sky ? streets : rooms;
      const cell = map.get(key) ?? { name: '', inside, refs: new Map() };
      cell.name = name || cell.name || zstr(sub(r, 'RGNN'));
      let ref = null;
      for (const [k, d] of r.subs) {
        if (k === 'FRMR') { const n = d.readUInt32LE(0); ref = { key: n >>> 24 ? `0:${n & 0xffffff}` : `${index}:${n}`, scale: 1 }; }
        else if (!ref) continue;
        else if (k === 'NAME') { ref.id = zstr(d).toLowerCase(); cell.refs.set(ref.key, ref); }
        else if (k === 'XSCL') ref.scale = d.readFloatLE(0);
        else if (k === 'ANAM') ref.owner = zstr(d);
        else if (k === 'DELE') cell.refs.delete(ref.key);
        else if (k === 'DNAM') ref.to = zstr(d);
        else if (k === 'DATA' && d.length === 24) ref.pos = [0, 4, 8, 12, 16, 20].map((o) => d.readFloatLE(o));
      }
      map.set(key, cell);
    }
  });
  return { objects, scripts, streets, rooms };
}

/** Houses somebody lives in, by houseOf(). Vivec is a creature to the game, and at home. */
export function livedIn({ objects, rooms }) {
  const houses = new Map();
  for (const [name, cell] of rooms) {
    const h = houses.get(houseOf(name)) ?? { people: 0, bed: false, owned: 0 };
    for (const r of cell.refs.values()) {
      const o = objects.get(r.id);
      if ((o?.type === 'NPC_' && !o.dead) || r.id === 'vivec_god') h.people++;
      if (/bed|bunk|hammock/.test(r.id ?? '')) h.bed = true;
      if (r.owner) h.owned++;
    }
    houses.set(houseOf(name), h);
  }
  return new Set([...houses].filter(([n, h]) => !/\b(abandoned|vacant|empty)\b/.test(n) && (h.people || (h.bed && (h.owned || /'s? (house|shack|hut|farmhouse)$/.test(n))))).map(([n]) => n));
}

export function survey(world, texturesOf) {
  const { objects, scripts, streets } = world, homes = livedIn(world), all = scripts.join('\n');
  const cache = new Map();
  const pane = (path) => {
    if (!cache.has(path)) {
      const seen = new Set(texturesOf(path).map((t) => t.file));
      cache.set(path, PANES.find((p) => seen.has(p.texture) && (!p.only || path.includes(p.only))) ?? null);
    }
    return cache.get(path);
  };
  const groups = new Map(), windows = [];
  for (const [key, cell] of streets) { const g = cell.inside ? key : ''; (groups.get(g) ?? groups.set(g, []).get(g)).push(cell); }
  for (const [where, cells] of groups) {
    const refs = cells.flatMap((c) => [...c.refs.values()].filter((r) => r.pos).map((r) => ({ ...r, place: c.name })));
    const doors = refs.filter((r) => r.to && !streets.get(r.to)?.inside && !BELOW.test(r.to));
    for (const r of refs) {
      const o = objects.get(r.id);
      if (!o || !['STAT', 'ACTI', 'DOOR'].includes(o.type)) continue;
      const p = pane(o.path);
      if (!p) continue;
      let door = null;
      for (const d of doors) { const far = horizontal(d.pos, r.pos); if (far <= NEAR && (!door || far < door.far)) door = { far, to: d.to }; }
      const house = door ? houseOf(door.to) : '';
      const id = r.id.replace(/[^\w]/g, '\\$&'), named = new RegExp(`(^|[^\\w])"?${id}"?\\s*->\\s*(enable|disable)`, 'm').test(all);
      const why = p.dark ?? (!door ? 'no house near' : !homes.has(house) ? 'nobody lives there' : null);
      windows.push({ where, place: r.place, id: r.id, path: o.path, pos: r.pos, scale: r.scale, pane: p, house, far: door?.far, why, quest: named || !!o.script });
    }
  }
  windows.sort((a, b) => a.where.localeCompare(b.where) || a.place.localeCompare(b.place) || a.house.localeCompare(b.house) || a.pos[0] - b.pos[0] || a.pos[1] - b.pos[1] || a.pos[2] - b.pos[2]);
  for (const w of windows) {
    if (w.why) continue;
    w.lit = hours(w.house, keyOf(w.pos), w.far);
    if (!w.lit) w.why = 'an unused room';
  }
  return windows;
}

const num = (v, n) => (Math.round(v * 10 ** n) / 10 ** n || 0).toString();
/** What the engine cannot see from the street: which textures are panes, and which houses with windows are empty. */
export function toYaml(windows) {
  const L = ['# OT3-1245: windows that shine at night: the textures, the houses nobody lives in and the inns whose name does not say so. Made by server/tools/window-glow.mjs', '# --write from the retail files. light = glow * clamp(floor + gain * brightness of the texture, 0, 1).', 'panes:'];
  for (const p of PANES) L.push(p.dark ? `  - { texture: ${p.texture}, dark: ${p.dark} }` : `  - { texture: ${p.texture}, glow: ${p.glow}, floor: ${p.floor}, gain: ${p.gain}${p.only ? `, only: ${p.only}` : ''}${p.area ? `, area: [${p.area.join(', ')}]` : ''} }`);
  L.push('empty:', ...[...new Set(windows.filter((w) => w.why === 'nobody lives there').map((w) => w.house))].sort().map((h) => `  - ${JSON.stringify(h)}`));
  L.push('late:', ...INNS.map((h) => `  - ${JSON.stringify(h)}`));
  return L.join('\n') + '\n';
}

export function report(windows) {
  const by = (f, list = windows) => { const m = new Map(); for (const w of list) m.set(f(w), (m.get(f(w)) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
  const lit = windows.filter((w) => !w.why), L = [`${windows.length} windows on the street side, ${lit.length} shine in ${new Set(lit.map((w) => w.place)).size} places; ${lit.filter((w) => w.quest).length} of them stand only when a quest has built them`, ''];
  for (const [k, n] of by((w) => w.why ?? 'shines')) L.push(`${n}\t${k}`);
  for (const h of [18, 19, 20, 21, 22, 23, 24, 25, 26, 27]) L.push(`${String(h % 24).padStart(2, '0')}:30\t${lit.filter((w) => litAt(w.lit, (h + 0.5) % 24) > 0).length} lit`);
  L.push('', 'place\thouse\twindows\tshine\tfrom\tto\tfar\twhy not');
  const houses = new Map(); for (const w of windows) { const k = `${w.place}\t${w.house}`; (houses.get(k) ?? houses.set(k, []).get(k)).push(w); }
  for (const [k, ws] of houses) { const on = ws.filter((w) => !w.why); L.push([k, ws.length, on.length, on.length ? num(Math.min(...on.map((w) => w.lit[0])), 1) : '', on.length ? num(Math.max(...on.map((w) => w.lit[1])), 1) : '', Math.round(Math.max(...ws.map((w) => w.far ?? 0))), by((w) => w.why ?? '', ws).map(([x]) => x).filter(Boolean).join('; ')].join('\t')); }
  return L.join('\n');
}

/** The base textures of the shapes a parsed NIF draws: [{ file }], the name without folder and ending. */
export function drawnTextures(nif) {
  const B = nif.blocks, out = [];
  const walk = (o, props, depth) => {
    if (!o || depth > 64 || o.type === 'RootCollisionNode' || (o.flags & 1)) return;
    const mine = [...props, ...(o.props ?? []).map((i) => B[i])];
    if (o.kind === 'node') { for (const c of o.children) walk(B[c], mine, depth + 1); return; }
    if (o.kind !== 'shape' || o.particles || !B[o.data]?.verts || /^(tri )?(shadow|editormarker)/i.test(o.name)) return;
    const base = mine.filter((p) => p?.type === 'NiTexturingProperty').pop()?.slots.find((t) => t.slot === 0);
    out.push({ file: String((base && B[base.src]?.file) || '').toLowerCase().replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, ''), data: B[o.data] });
  };
  for (const r of nif.roots) walk(B[r], [], 0);
  return out;
}

export function fromFiles(dataDir) {
  const have = (names) => names.map((n) => join(dataDir, n)).filter(existsSync);
  const vfs = openArchives(have(['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa']));
  try {
    return survey(readWorld(have(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'])), (path) => { const b = vfs.read(path); return b ? drawnTextures(parseNif(b)) : []; });
  } finally { vfs.close(); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const dir = arg('--data-dir');
  if (!dir) { console.error('usage: node tools/window-glow.mjs --data-dir <Data Files> [--write [file]]'); process.exit(2); }
  const windows = fromFiles(dir);
  console.log(process.argv.includes('--windows') ? JSON.stringify(windows) : report(windows));
  if (process.argv.includes('--write')) {
    const next = arg('--write'), file = next && !next.startsWith('--') ? next : fileURLToPath(new URL('../../openmw/files/data/windows/windowglow.yaml', import.meta.url));
    const text = toYaml(windows);
    if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text);
    console.log(`\nwrote ${file}`);
  }
}
