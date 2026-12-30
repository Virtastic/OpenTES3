#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Counts what the retained scene of the new WebGPU renderer would hold: paging chunks
// ("groups"), the geometries left in each after today's merge ("parts"), live objects, and which parts the first
// step can claim. COMPUTED from the retail files with a model of ObjectPaging::createChunk and the quad tree; nothing
// here has run in the engine. Prints names and numbers only.
//
//   ci/capped.sh 4 -- node wasm-build/webgpu/gen/tools/scene-count.mjs --data-dir play/mwdata [--tier mid|high|low] [--json F]
//     [--at "name,x,y,yaw,yaw..."]   stand there instead of in the middle of the towns (repeatable). Yaw in degrees, 0 = north,
//                                  clockwise. Counts per yaw what stands in the view's wedge on the map: a ceiling for
//                                  that view, since height, parts and what is hidden are not looked at.
//     [--pack F]                   with the asset pack (openmw-web-assets.bsa) over the retail meshes, as the live site has it
//     [--cut-outs]                 count parts with an alpha test as claimed too (?wgencut=1)
//     [--take-out]                 what it costs in parts to take near rocks, or window shapes, out of the merged chunks
//
// Left out of the model: objects a script has disabled, levelled creatures, _dist meshes (retail has none), the frame's
// culling, chunks that a reused view keeps (up to the reuse distance), nodes with state above shapes of several
// templates (they would split a part). Bounds are the sphere of the box of the drawn vertices, a little smaller than OSG's.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openArchives, parseNif, nifHashHex } from '../../../../server/tools/mesh-cost.mjs';
import { readRecords, sub, zstr } from '../../../../server/tools/esm-reader.mjs';
import { alphaFixes } from '../../tools/nif-scan.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const CELL = 8192, LEAF = 1 / 8;
// play/index.html TIER: viewing distance, 'object paging min size'; the rest is common to all tiers.
export const TIERS = { low: { vd: 8192, minSize: 0.02 }, mid: { vd: 12288, minSize: 0.005 }, high: { vd: 24576, minSize: 0.005 } };
const MERGE_FACTOR = 250, MIN_SIZE_MERGE = 0.3, MIN_SIZE_COST = 25;
const SPOTS = [
  { name: 'Balmora', cell: [-3, -2] }, { name: 'Vivec', cell: [3, -10] }, { name: 'Seyda Neen', cell: [-2, -9] },
  { name: 'interior: Balmora, Guild of Mages', interior: 'balmora, guild of mages' },
];
const CLAIMED = process.argv.includes('--cut-outs') ? ['solid', 'alpha test'] : ['solid'];
const ALL = (n) => process.argv.flatMap((a, i) => (a === n ? [process.argv[i + 1]] : []));
const WEDGE = Math.atan(Math.tan(Math.PI / 6) * 16 / 9); // half of the view's width: 60 degrees high (settings-default.cfg), 16:9
// the panes that may glow at night (OT3-1245, windowglow.yaml); one pane, one group
const PANE = /^(textures\\)?tx_(win_weather00|window_diamond_01|glass_amber_02|mh_window_01|mh_palace_win_01|s_windowpane|shack_screen)\./;
const MODEL = new Set(['ACTI', 'ALCH', 'APPA', 'ARMO', 'BOOK', 'CLOT', 'CONT', 'CREA', 'DOOR', 'INGR', 'LIGH', 'LOCK', 'MISC', 'PROB', 'REPA', 'STAT', 'WEAP', 'NPC_', 'LEVC']);
const PAGED = new Set(['STAT', 'ACTI', 'DOOR', 'CONT']); // objectpaging.cpp typeFilter; lamps are off
const NODE_STATE = ['NiTexturingProperty', 'NiZBufferProperty', 'NiStencilProperty', 'NiWireframeProperty', 'NiFogProperty', 'NiMaterialProperty', 'NiVertexColorProperty', 'NiSpecularProperty', 'NiAlphaProperty'];

// scenemanager.cpp makeSortedReservedNames: a node whose name begins so keeps its own transform; all others are flattened
// into the vertices, except in files whose name begins with x (canOptimize).
const RESERVED = /^(tri )?(head|neck|chest|groin|(right|left)[ _](hand|wrist|forearm|upper[ _]arm|foot|ankle|knee|upper[ _]leg|clavicle)|(shield|weapon|root)[ _]bone|tail|bip01|boneoffset|attachlight|arrow|camera|collision)/i;
const mul = (a, b) => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j]; return o; };
const app = (m, v) => [0, 1, 2].map((i) => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
const det = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);

/**
 * What nifosg makes of one NIF, as far as the claim rule needs it: every drawn shape with its state key, and whether
 * the template asks for an update traversal (then createChunk leaves the object live in the active cells).
 */
export function template(nif, fixed, keep = false) { // keep: each shape's vertices and place too
  const B = nif.blocks, at = (i) => (i >= 0 && i < B.length ? B[i] : undefined);
  const shapes = [], seen = new Set(), t = { shapes, live: false, stopped: !!(nif.stoppedAt || nif.error), radius: 0 };
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const ctrls = (o) => { const l = []; for (let c = at(o.ctrl), g = 0; c && g < 32; c = at(c.next), g++) l.push(c); return l; };
  const findCollision = (o, d = 0) => { if (!o || d > 64 || o.kind !== 'node') return undefined; if (o.type === 'RootCollisionNode') return o; for (const c of o.children) { const f = findCollision(at(c), d + 1); if (f) return f; } return undefined; };
  const roots = nif.roots.map(at).filter(Boolean), collision = roots.map((r) => findCollision(r)).find(Boolean);
  const markers = roots.some((r) => { for (let e = at(r.extra), g = 0; e && g < 64; e = at(e.next ?? -1), g++) if (e.string === 'MRK') return true; return false; });
  const srcOf = (i) => { const s = at(i); return !s ? 'none' : s.external ? (s.file ?? '').toLowerCase() : `embedded:${i}`; };
  const walk = (o, c, depth) => {
    if (!o || seen.has(o) || depth > 64 || (o.kind !== 'node' && o.kind !== 'shape')) return;
    seen.add(o);
    const props = new Map(c.props);
    let anim = c.anim, auto = c.auto;
    if (o.type === 'NiBSAnimationNode' || o.type === 'NiBSParticleNode') auto = !!(o.flags & 0x20); // AnimFlag_AutoPlay
    for (const p of o.props ?? []) { const pb = at(p); if (pb && NODE_STATE.includes(pb.type)) { props.set(pb.type, pb); if (ctrls(pb).some((x) => x.flags & 8)) { anim = true; if (!auto) t.live = true; } } }
    for (const x of ctrls(o)) if (x.flags & 8) {
      anim = true;
      // state controllers of an autoplay node run as cull callbacks; the others ask for the update traversal
      if (!(auto && x.type === 'NiUVController')) t.live = true;
    }
    const skip = c.skip || o === collision || (!!(o.flags & 1) && !ctrls(o).some((x) => x.type === 'NiVisController'));
    const rot = mul(c.rot, o.rot.map((x) => x * o.scale)), tr = app(c.rot, o.trans).map((x, i) => x + c.tr[i]);
    const moved = o.scale !== 1 || o.trans.some((v) => v !== 0) || o.rot.some((v, i) => v !== (i % 4 ? 0 : 1));
    const allPlaces = moved ? `${c.allPlaces}/${B.indexOf(o)}` : c.allPlaces, places = moved && RESERVED.test(o.name ?? '') ? `${c.places}/${B.indexOf(o)}` : c.places;
    if (o.kind === 'node') {
      const env = c.env || o.effects.map(at).some((e) => e?.type === 'NiTextureEffect');
      for (const ch of o.children) walk(at(ch), { props, anim, auto, skip, env, bill: c.bill || o.type === 'NiBillboardNode', rot, tr, places, allPlaces }, depth + 1);
      return;
    }
    const name = (o.name ?? '').toLowerCase();
    if (skip || /^(tri )?shadow/.test(name) || (markers && name.startsWith('tri editormarker'))) return;
    const d = at(o.data);
    if (!d) return;
    if (o.particles) { t.live = true; shapes.push({ kind: 'particles', key: 'particles', nv: d.nv, tris: 0, ok: false }); return; }
    let tris = d.numTris ?? 0;
    if (d.strips) tris = d.stripList.reduce((n, s) => { for (let i = 2; i < s.length; i++) if (s[i] !== s[i - 1] && s[i] !== s[i - 2] && s[i - 1] !== s[i - 2]) n++; return n; }, 0);
    if (d.verts) for (let i = 0; i < d.nv; i++) { const v = app(rot, [d.verts[3 * i], d.verts[3 * i + 1], d.verts[3 * i + 2]]); for (let k = 0; k < 3; k++) { const x = v[k] + tr[k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; } }
    const ap = props.get('NiAlphaProperty'), tp = props.get('NiTexturingProperty'), st = props.get('NiStencilProperty'), mp = props.get('NiMaterialProperty');
    let blend = !!((ap?.flags ?? 0) & 1), test = !!((ap?.flags ?? 0) & 0x200) && (((ap.flags >> 10) & 7) !== 0);
    if (blend && !(ap.flags & 0x2000) && fixed !== undefined && (fixed === null || fixed.has(name))) { blend = false; test = true; }
    const twoSided = !!st && parseInt(st.sig.slice(-8).match(/../g).reverse().join(''), 16) === 3;
    const slots = (tp?.slots ?? []).filter((s) => at(s.src));
    const layout = `${!!d.normals}${!!d.colors}${d.uvSets ?? 0}`;
    const key = [...props.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([n, pb]) => (n === 'NiTexturingProperty' ? `T${pb.flags}/${slots.map((s) => `${s.slot}:${srcOf(s.src)}:${s.uvSet}:${s.clamp}`)}`
      : n === 'NiAlphaProperty' ? `A${blend}${test}${pb.sig}` : `${n}${pb.sig}`)).join('|') + layout + (c.env ? 'env' : '') + (c.bill ? 'bill' : '');
    const kind = o.skin >= 0 ? 'skinned' : anim ? 'controller' : c.bill ? 'billboard' : c.env ? 'env map' : blend ? 'blended' : test ? 'alpha test' : 'solid';
    shapes.push({ kind, key, ok: CLAIMED.includes(kind), places, allPlaces, nv: d.nv, tris, twoSided, mirrored: det(rot) < 0, texture: srcOf(slots.find((s) => s.slot === 0)?.src ?? -1),
      slots: slots.map((s) => s.slot).join(','), clamp: slots.map((s) => s.clamp).join(','), mat: mp?.sig ?? '', bucket: `${slots.map((s) => s.slot).join(',')}|${layout}|${twoSided}|${test}`, ...(keep && { data: d, rot, tr }) });
  };
  for (const r of roots) walk(r, { props: new Map(), anim: false, auto: false, skip: false, env: false, bill: false, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], tr: [0, 0, 0], places: '', allPlaces: '' }, 0);
  if (hi[0] >= lo[0]) t.radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
  t.nv = shapes.reduce((n, s) => n + s.nv, 0);
  t.keys = new Map();
  for (const s of shapes) t.keys.set(s.key, (t.keys.get(s.key) ?? 0) + 1);
  return t;
}

export function readWorld(dir) {
  const base = new Map(), ext = new Map(), int = new Map(), where = new Map(), land = [];
  let file = '';
  for (const n of ['Morrowind', 'Tribunal', 'Bloodmoon']) {
    let masters = [];
    for (const r of readRecords(join(dir, `${n}.esm`))) {
      if (r.type === 'TES3') { file = `${n}.esm`.toLowerCase(); masters = r.subs.filter(([k]) => k === 'MAST').map(([, d]) => zstr(d).toLowerCase()); continue; }
      if (MODEL.has(r.type)) { const id = zstr(sub(r, 'NAME')).toLowerCase(); if (id) base.set(id, { type: r.type, model: zstr(sub(r, 'MODL')).toLowerCase().replace(/\//g, '\\') }); continue; }
      if (r.type === 'LAND') { const d = sub(r, 'INTV'); land.push([d.readInt32LE(0), d.readInt32LE(4)]); continue; }
      if (r.type !== 'CELL') continue;
      const data = sub(r, 'DATA'), inside = !!(data.readUInt32LE(0) & 1), cellName = zstr(sub(r, 'NAME')).toLowerCase();
      const own = inside ? cellName : `${data.readInt32LE(4)},${data.readInt32LE(8)}`;
      let ref = null, moved = null;
      const flush = () => {
        if (!ref) return;
        const old = where.get(ref.key);
        if (old) old.delete(ref.key);
        where.delete(ref.key);
        if (!ref.deleted && ref.id) { const map = inside ? int : ext, to = moved ?? own; if (!map.has(to)) map.set(to, new Map()); map.get(to).set(ref.key, ref); where.set(ref.key, map.get(to)); }
        ref = null; moved = null;
      };
      let pending = null;
      for (const [k, d] of r.subs) {
        if (k === 'MVRF') { flush(); pending = ''; } else if (k === 'CNDT' && pending !== null) pending = `${d.readInt32LE(0)},${d.readInt32LE(4)}`;
        else if (k === 'FRMR') {
          flush();
          const v = d.readUInt32LE(0), l = v >>> 24;
          ref = { key: `${l === 0 ? file : masters[l - 1] ?? file}:${v & 0xffffff}`, id: '', scale: 1, pos: [0, 0, 0], rot: [0, 0, 0] };
          moved = pending || null; pending = null;
        } else if (!ref) continue;
        else if (k === 'NAME' && !ref.id) ref.id = zstr(d).toLowerCase();
        else if (k === 'XSCL') ref.scale = d.readFloatLE(0);
        else if (k === 'DELE') ref.deleted = true;
        else if (k === 'DATA' && d.length >= 24) { ref.pos = [0, 4, 8].map((o) => d.readFloatLE(o)); ref.rot = [12, 16, 20].map((o) => d.readFloatLE(o)); }
      }
      flush();
    }
  }
  return { base, ext, int, land };
}

// The chunks the quad tree shows from a point (quadtreeworld.cpp DefaultLodCallback, traverseNodes).
export function chunksFrom(land, eye, grid, vd) {
  const xs = land.map((l) => l[0]), ys = land.map((l) => l[1]), have = new Set(land.map(String));
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) + 1 - x0, h = Math.max(...ys) + 1 - y0;
  let size = 1; while (size < Math.max(w, h)) size *= 2;
  const log2 = (n) => { let r = 0; n = Math.floor(n); while (n > 1) { n >>= 1; r++; } return r; };
  const out = [];
  const has = (x, y, s) => { for (let i = Math.floor(x); i < x + s; i++) for (let j = Math.floor(y); j < y + s; j++) if (have.has(`${i},${j}`)) return true; return false; };
  const walk = (x, y, s) => {
    if (!has(x, y, s)) return;
    const cx = x + s / 2, cy = y + s / 2, active = cx > grid[0] && cy > grid[1] && cx < grid[2] && cy < grid[3];
    const deeper = () => { const q = s / 2; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) walk(x + i * q, y + j * q, q); };
    if (s > 1 && Math.max(x, grid[0]) < Math.min(x + s, grid[2]) && Math.max(y, grid[1]) < Math.min(y + s, grid[3])) return deeper();
    const dx = Math.max(x * CELL - eye[0], 0, eye[0] - (x + s) * CELL), dy = Math.max(y * CELL - eye[1], 0, eye[1] - (y + s) * CELL), dist = Math.hypot(dx, dy);
    if (dist > vd && !active) return;
    if (log2(s / LEAF) <= log2(dist / (CELL * LEAF)) || s <= LEAF) out.push({ x, y, s, active }); else deeper();
  };
  walk(x0, y0, size);
  return out;
}

const pct = (a, p) => (a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : 0);
const spread = (a) => { a.sort((x, y) => x - y); return { median: pct(a, 0.5), p90: pct(a, 0.9), max: a[a.length - 1] ?? 0, sum: a.reduce((x, y) => x + y, 0) }; };

/** Does a box on the map [x0, y0, x1, y1] reach into the view's wedge? The box cut by the wedge's two edges. */
export function inWedge(box, eye, yaw, half = WEDGE) {
  let poly = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([x, y]) => [x - eye[0], y - eye[1]]);
  const a = yaw * Math.PI / 180;
  for (const [nx, ny] of [[Math.cos(a - half), -Math.sin(a - half)], [-Math.cos(a + half), Math.sin(a + half)]]) {
    const out = [], d = poly.map(([x, y]) => x * nx + y * ny);
    for (let i = 0; i < poly.length; i++) {
      const j = (i + 1) % poly.length;
      if (d[i] >= 0) out.push(poly[i]);
      if ((d[i] >= 0) !== (d[j] >= 0)) { const t = d[i] / (d[i] - d[j]); out.push([0, 1].map((k) => poly[i][k] + t * (poly[j][k] - poly[i][k]))); }
    }
    poly = out;
  }
  return poly.length > 0;
}
const grow = (box, r, radius) => { // twice the radius: the box's middle may lie beside the object's origin
  const d = 2 * radius * r.scale;
  for (const k of [0, 1]) { box[k] = Math.min(box[k], r.pos[k] - d); box[k + 2] = Math.max(box[k + 2], r.pos[k] + d); }
};
const noBox = () => [Infinity, Infinity, -Infinity, -Infinity];

function main() {
  const dir = arg('--data-dir'), tier = TIERS[arg('--tier', 'mid')], pack = ALL('--pack');
  const bsa = openArchives([...['Morrowind', 'Tribunal', 'Bloodmoon'].map((n) => join(dir, `${n}.bsa`)), ...pack]); // a later one wins, as in the engine
  const world = readWorld(dir), fixes = alphaFixes(), cache = new Map();
  const tpl = (m) => {
    if (!m) return null;
    const p = 'meshes\\' + m.replace(/^meshes\\/, '');
    if (!cache.has(p)) { const buf = bsa.read(p); if (!buf) cache.set(p, null); else { const h = nifHashHex(buf), t = template(parseNif(buf), fixes.has(h) ? fixes.get(h) : fixes.get(p.replaceAll('\\', '/'))); t.path = p; const i = p.lastIndexOf('\\') + 1; t.kf = bsa.files.has(`${p.slice(0, i)}x${p.slice(i).replace(/\.nif$/, '.kf')}`) || bsa.files.has(p.replace(/\.nif$/, '.kf')); cache.set(p, t); } }
    return cache.get(p);
  };
  const report = [];
  const summarise = (label, groups, live) => {
    // a group = { parts: [{ ok, kind, tris, nv, twoSided, mirrored, refs }] }
    const parts = groups.flatMap((g) => g.parts), ok = parts.filter((p) => p.ok), T = (l) => spread(l.map((p) => p.tris)), V = (l) => spread(l.map((p) => p.nv));
    const kinds = {}; for (const p of parts) { const k = kinds[p.kind] ??= { parts: 0, tris: 0 }; k.parts++; k.tris += p.tris; }
    const uses = new Map(), shapes = new Map(); let refs = 0;
    for (const g of groups) for (const [t, n] of g.uses) { uses.set(t, (uses.get(t) ?? 0) + n); refs += n; }
    for (const t of uses.keys()) shapes.set(t, t.shapes.filter((s) => s.ok).reduce((n, s) => n + s.nv, 0));
    const reps = [...uses.values()];
    const r = { label, groups: groups.length, groupsWithClaim: groups.filter((g) => g.parts.some((p) => p.ok)).length, wholeGroups: groups.filter((g) => g.parts.length && g.parts.every((p) => p.ok)).length,
      objects: refs, meshes: uses.size, usedOnce: reps.filter((n) => n === 1).length, repeats: spread([...reps]), parts: parts.length, claimParts: ok.length, step1Parts: ok.filter((p) => p.whole !== false).length, step1Tris: ok.filter((p) => p.whole !== false).reduce((n, p) => n + p.tris, 0),
      tris: T(parts), claimTris: T(ok), verts: V(parts), claimVerts: V(ok), uniqueClaimVerts: [...shapes.values()].reduce((a, b) => a + b, 0), kinds,
      twoSided: parts.filter((p) => p.twoSided).length, claimTwoSided: ok.filter((p) => p.twoSided).length, mirrored: parts.filter((p) => p.mirrored).length,
      inner: { objects: groups.filter((g) => g.inner).length, parts: groups.filter((g) => g.inner).reduce((n, g) => n + g.parts.length, 0), meshes: [...new Set(groups.filter((g) => g.inner).map((g) => g.mesh))] }, materials: new Set(parts.map((p) => p.key)).size, claimMaterials: new Set(ok.map((p) => p.key)).size, claimTextures: new Set(ok.map((p) => p.texture)).size, claimMatColours: new Set(ok.map((p) => p.mat)).size, claimBuckets: new Set(ok.map((p) => p.bucket)).size, live };
    report.push(r); return r;
  };
  const partsOf = (t, merge) => { // shapes of one state and layout merge inside a template (SceneManager's own optimizer)
    const m = new Map(); let i = 0;
    for (const s of t.shapes) { const k = s.kind === 'solid' || s.kind === 'alpha test' || merge ? s.key : `${s.key}#${i++}`; const e = m.get(k); if (e) { e.nv += s.nv; e.tris += s.tris; e.mirrored ||= s.mirrored; } else m.set(k, { ...s }); }
    return [...m.values()];
  };
  // Shapes that keep places of their own inside the object: a group has one matrix (Trait_InnerPlace).
  const innerPlaces = (t) => new Set(t.shapes.map((s) => (/\\x[^\\]*$/.test(t.path) ? s.allPlaces : s.places))).size > 1;
  const liveGroup = (t) => { const parts = partsOf(t, false), solid = !t.live && !t.kf && parts.every((p) => p.ok), inner = solid && innerPlaces(t), whole = solid && !inner; return { inner, mesh: t.path, parts: parts.map((p) => ({ ...p, whole })), uses: new Map([[t, 1]]) }; };
  const points = ALL('--at').map((a) => { const [name, x, y, ...yaws] = a.split(','); return { name, at: [+x, +y], yaws: yaws.map(Number), cell: [Math.floor(x / CELL), Math.floor(y / CELL)] }; });
  for (const spot of points.length ? points : SPOTS) {
    if (spot.interior) {
      const groups = [], live = {}, kindsBy = {};
      for (const r of world.int.get(spot.interior)?.values() ?? []) {
        const b = world.base.get(r.id); if (!b) continue; live[b.type] = (live[b.type] ?? 0) + 1;
        if (b.type === 'NPC_' || b.type === 'CREA' || b.type === 'LEVC') continue;
        const t = tpl(b.model); if (!t || !t.shapes.length) continue;
        const g = liveGroup(t); g.type = b.type; g.updates = t.live || t.kf; groups.push(g);
        const k = kindsBy[b.type] ??= { objects: 0, wholeSolid: 0, someSolid: 0, updates: 0 }; k.objects++; if (g.updates) k.updates++; else if (g.parts.every((p) => p.ok)) k.wholeSolid++; else if (g.parts.some((p) => p.ok)) k.someSolid++;
      }
      summarise(spot.name, groups, live).byType = kindsBy;
      continue;
    }
    const [gx, gy] = spot.cell, grid = [gx - 1, gy - 1, gx + 2, gy + 2];
    let z = 0, zn = 0; for (const r of world.ext.get(`${gx},${gy}`)?.values() ?? []) { z += r.pos[2]; zn++; }
    const eye = [...(spot.at ?? [(gx + 0.5) * CELL, (gy + 0.5) * CELL]), zn ? z / zn : 0];
    const chunks = chunksFrom(world.land, eye, grid, tier.vd), liveRefs = new Set(), active = [], far = [];
    const build = (c, takeOut) => {
      const nodes = new Map(), global = new Map();
      for (let i = Math.floor(c.x); i < c.x + c.s; i++) for (let j = Math.floor(c.y); j < c.y + c.s; j++) for (const r of world.ext.get(`${i},${j}`)?.values() ?? []) {
        const b = world.base.get(r.id); if (!b || !PAGED.has(b.type) || (c.s >= 2 && b.type === 'CONT')) continue;
        if (c.s < 1 && ['x', 'y'].some((_, k) => { const p = r.pos[k] / CELL, lo = [c.x, c.y][k]; return (lo > Math.floor(lo) && p < lo) || (lo + c.s < Math.ceil(lo + c.s) && p >= lo + c.s); })) continue;
        const t = tpl(b.model); if (!t || !t.shapes.length) continue;
        if (c.active && ((b.type !== 'STAT' && t.kf) || t.live)) continue;
        const d2 = (eye[0] - r.pos[0]) ** 2 + (eye[1] - r.pos[1]) ** 2 + (eye[2] - r.pos[2]) ** 2, r2 = (t.radius * r.scale) ** 2, lim = (tier.minSize * MIN_SIZE_MERGE) ** 2;
        if (!c.active && r2 < d2 * lim) continue;
        if (takeOut?.(r, t)) continue;
        if (c.active) liveRefs.add(r);
        for (const [k, n] of t.keys) global.set(k, (global.get(k) ?? 0) + n);
        if (!nodes.has(t)) nodes.set(t, []);
        nodes.get(t).push({ d2, r2, r });
      }
      const g = { parts: [], uses: new Map(), size: c.s, box: noBox() }, merged = new Map();
      for (const [t, list] of nodes) {
        const cost = t.nv * c.s; let benefit = 0; for (const k of t.keys.keys()) benefit += global.get(k); benefit = benefit / t.keys.size * MERGE_FACTOR;
        const f2 = benefit > 0 ? Math.min(1, cost * MIN_SIZE_COST / benefit) : 1, ms = tier.minSize * ((1 - f2) * MIN_SIZE_MERGE + f2);
        const kept = c.active ? list : list.filter((o) => o.r2 >= o.d2 * ms * ms), n = kept.length;
        if (!n) continue;
        for (const o of kept) grow(g.box, o.r, t.radius);
        g.uses.set(t, n);
        const own = partsOf(t, benefit > cost);
        if (benefit > cost) for (const p of own) { const baked = p.kind === 'billboard' && c.s > 1 / 4; if (p.kind === 'billboard' && !baked) { for (let i = 0; i < n; i++) g.parts.push({ ...p }); continue; } const e = merged.get(p.key); if (e) { e.nv += p.nv * n; e.tris += p.tris * n; e.objs += n; } else merged.set(p.key, { ...p, nv: p.nv * n, tris: p.tris * n, objs: n }); }
        else { const whole = own.every((p) => p.ok); for (let i = 0; i < n; i++) g.parts.push(...own.map((p) => ({ ...p, objs: 1, whole }))); }
      }
      g.parts.push(...merged.values());
      g.unmerged = g.parts.length - merged.size;
      return g;
    };
    for (const c of chunks) { const g = build(c); if (g.parts.length) (c.active ? active : far).push(g); }
    if (process.argv.includes('--take-out')) {
      const count = (gs) => gs.reduce((n, g) => n + g.parts.length, 0), before = count(active), near = chunks.filter((c) => c.active);
      const line = { label: `${spot.name}: taken out of the active chunks`, parts: before, rocks: {} };
      for (const reach of [1000, 2000, 4000]) {
        let taken = 0, own = 0;
        const rest = count(near.map((c) => build(c, (r, t) => { if (!/rock/.test(t.path) || Math.hypot(r.pos[0] - eye[0], r.pos[1] - eye[1]) > reach) return false; taken++; own += partsOf(t, false).length; return true; })));
        line.rocks[reach] = { rocks: taken, ownParts: own, partsLeftInChunks: rest, more: rest + own - before };
      }
      const windows = active.map((g) => g.parts.filter((p) => PANE.test(p.texture))).filter((l) => l.length), panes = windows.flat().reduce((n, p) => n + (p.objs ?? 1), 0);
      line.windows = { chunks: windows.length, parts: windows.flat().length, panes, more: panes - windows.flat().length, textures: new Set(windows.flat().map((p) => p.texture)).size, tris: windows.flat().reduce((n, p) => n + p.tris, 0) };
      report.push(line);
    }
    // what stays a live object in the active cells
    const live = {}, groups = [];
    for (let i = grid[0]; i < grid[2]; i++) for (let j = grid[1]; j < grid[3]; j++) for (const r of world.ext.get(`${i},${j}`)?.values() ?? []) {
      if (liveRefs.has(r)) continue;
      const b = world.base.get(r.id); if (!b) continue; const k = live[b.type] ??= { objects: 0, updates: 0, wholeSolid: 0 }; k.objects++;
      if (['NPC_', 'CREA', 'LEVC'].includes(b.type)) continue;
      const t = tpl(b.model); if (!t || !t.shapes.length) continue;
      const g = liveGroup(t); if (t.live || t.kf) k.updates++; else if (g.parts.every((p) => p.ok)) k.wholeSolid++;
      grow(g.box = noBox(), r, t.radius);
      groups.push(g);
    }
    for (const yaw of spot.yaws ?? []) for (const [what, gs] of [['chunks', active], ['distant chunks', far], ['live objects', groups]])
      summarise(`${spot.name}, yaw ${yaw}: ${what} in the wedge`, gs.filter((g) => inWedge(g.box, eye, yaw)), {});
    const a = summarise(`${spot.name}: active cells, chunks`, active, live), f = summarise(`${spot.name}: distant chunks`, far, {});
    a.chunkSizes = active.reduce((m, g) => { m[g.size] = (m[g.size] ?? 0) + 1; return m; }, {}); f.chunkSizes = far.reduce((m, g) => { m[g.size] = (m[g.size] ?? 0) + 1; return m; }, {});
    a.unmergedParts = active.reduce((n, g) => n + g.unmerged, 0); f.unmergedParts = far.reduce((n, g) => n + g.unmerged, 0);
    a.partsPerGroup = spread(active.map((g) => g.parts.length)); f.partsPerGroup = spread(far.map((g) => g.parts.length));
    summarise(`${spot.name}: active cells, live objects (no people)`, groups, {});
  }
  report.push({ label: 'meshes read', n: cache.size, missing: [...cache.values()].filter((t) => !t).length, notReadToTheEnd: [...cache.values()].filter((t) => t?.stopped).length });
  if (arg('--json')) writeFileSync(arg('--json'), JSON.stringify(report, null, 1));
  for (const r of report) console.log(JSON.stringify(r));
}
if (process.argv[1]?.endsWith('scene-count.mjs')) main();
