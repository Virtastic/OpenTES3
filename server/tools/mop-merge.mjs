// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1131 (our rebuild of the Morrowind Optimization Patch, part 2): merging shapes that sit under
// separate parent nodes.
//
// mesh-cost.mjs counts a mesh's draws as if SceneUtil::Optimizer merged every static shape of one
// effective state across the whole file. It does not: MERGE_GEOMETRY merges the Geometry children
// of ONE osg group. Two shapes meet in one group only when every node between them is removed
// (REMOVE_REDUNDANT_NODES drops a static group with no state set and no reserved name) or merged
// with a sibling of an equal state set (MergeGroupsVisitor). A NiNode that carries a node-level
// property (texturing, z-buffer, stencil, wireframe, fog) becomes a group with a state set, so the
// shapes under it never meet the shapes under its siblings. The texture atlas (OT3-211) buckets by
// parent group too. This file models the optimizer faithfully (osgDraws) and mirrors the load-time
// pass that removes those nodes (collapseNif, the JS twin of Nif::collapseStaticNodes in
// components/nif/cleanup.cpp): it pushes each node's properties down to its children and hands
// them to its parent, so the shapes become siblings and merge by state.
//
//   node tools/mesh-cost.mjs --data-dir <Data Files> --merge-survey      (the numbers in docs/mop-rebuild.md)

import { canOptimize } from './mesh-cost.mjs';

/** SceneManager's CanOptimizeCallback reserved names (and each with "Tri " in front), matched as prefixes, any case. */
const RESERVED = ['Head', 'Neck', 'Chest', 'Groin', 'Right Hand', 'Left Hand', 'Right Wrist', 'Left Wrist', 'Shield Bone',
  'Right Forearm', 'Left Forearm', 'Right Upper Arm', 'Left Upper Arm', 'Right Foot', 'Left Foot', 'Right Ankle', 'Left Ankle',
  'Right Knee', 'Left Knee', 'Right Upper Leg', 'Left Upper Leg', 'Right Clavicle', 'Left Clavicle', 'Weapon Bone', 'Tail',
  'Bip01', 'Root Bone', 'BoneOffset', 'AttachLight', 'Arrow', 'Camera', 'Collision', 'Right_Wrist', 'Left_Wrist', 'Shield_Bone',
  'Right_Forearm', 'Left_Forearm', 'Right_Upper_Arm', 'Left_Clavicle', 'Weapon_Bone', 'Root_Bone'].flatMap((n) => [n, `Tri ${n}`]).map((n) => n.toLowerCase());
export const isReservedName = (name) => { const n = (name ?? '').toLowerCase(); return !!n && RESERVED.some((r) => n.startsWith(r)); };

/** Properties nifosg applies to the node's own state set (handleProperty); the rest are drawable-level. */
export const NODE_PROPS = new Set(['NiTexturingProperty', 'NiZBufferProperty', 'NiStencilProperty', 'NiWireframeProperty', 'NiFogProperty']);
/** Collected from the whole parent chain onto each shape (collectDrawableProperties), the nearest of each type winning. */
export const DRAWABLE_PROPS = new Set(['NiMaterialProperty', 'NiVertexColorProperty', 'NiSpecularProperty', 'NiAlphaProperty']);

const IDENTITY_ROT = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const isIdentity = (o) => o.scale === 1 && (o.trans ?? [0, 0, 0]).every((v) => v === 0) && (o.rot ?? IDENTITY_ROT).every((v, i) => v === IDENTITY_ROT[i]);

/** The C++ guard of every structural cleanup (fileHasOutsidePointers): controllers, skins, particles, dynamic effects. */
export function hasOutsidePointers(nif) {
  return nif.blocks.some((b) => b.kind === 'ctrl' || b.kind === 'skin' || b.kind === 'effect' || (b.kind === 'shape' && b.particles));
}

/**
 * The faithful draw count of one copy of a parsed NIF after SceneUtil::Optimizer, from the tree
 * nifosg builds. `m` is analyseNif's result for the same parse (its shapeInfo says which shapes are
 * drawn, dynamic, blended after the alpha fixes). With `atlas`, sibling shape groups whose state
 * differs only in a base texture on their own state set count as one (OT3-211's bucket rule).
 */
export function osgDraws(nif, m, path, { atlas = false } = {}) {
  const B = nif.blocks, at = (i) => (i >= 0 && i < B.length ? B[i] : undefined);
  const info = m.shapeInfo;
  if (!canOptimize(path)) { let n = 0; for (const s of info.values()) if (s) n++; return n; }
  const srcSig = (i) => { const t = at(i); return !t ? 'none' : t.external ? `f:${(t.file ?? '').toLowerCase()}` : `e:${i}`; };
  const propSig = (pb, i, { skipBase = false } = {}) => {
    if (pb.type !== 'NiTexturingProperty') return `${pb.type}=${pb.sig}`;
    return `${pb.type}=${pb.flags}/` + pb.slots.map((sl) => `${sl.slot}:${skipBase && sl.slot === 0 ? 'atlas' : srcSig(sl.src)}:${sl.uvSet}:${sl.clamp}`).join(',');
  };
  let nextId = 0;
  // A group: { id, key (state set content, '' for none), perm (static, no callback, name not reserved), blend, kids: [group|geom] }
  const build = (o, ctx, parentId) => {
    if (!o || ctx.depth > 64 || ctx.path.has(o)) return null;
    const isShape = o.kind === 'shape';
    if (o.kind !== 'node' && !isShape) return null;
    if (ctx.depth > 0 && (o.name ?? '').toLowerCase() === 'bounding box') return null;
    const id = nextId++;
    const own = [];
    const drawable = new Map(ctx.drawable);
    let callback = false;
    for (const p of o.props ?? []) {
      const pb = at(p); if (!pb) continue;
      if (NODE_PROPS.has(pb.type)) { own.push([pb.type, pb, p]); if (pb.ctrl >= 0) callback = true; }
      else if (DRAWABLE_PROPS.has(pb.type)) drawable.set(pb.type, p);
    }
    const dyn = o.type === 'NiBillboardNode' || o.ctrl >= 0 || (isShape && ctx.animated);
    const g = { id, parentId, key: '', perm: !dyn && !callback && !isReservedName(o.name), blend: false, kids: [], shape: isShape };
    const ownSig = own.sort((a, b) => a[0].localeCompare(b[0])).map(([, pb, i]) => propSig(pb, i)).join('|');
    if (!isShape) {
      g.key = ownSig;
      const c = { ...ctx, depth: ctx.depth + 1, drawable, path: new Set(ctx.path).add(o), animated: ctx.animated || o.ctrl >= 0 };
      for (const ch of o.children) { const k = build(at(ch), c, id); if (k) g.kids.push(k); }
      return g;
    }
    const s = info.get(o);
    if (!s) return g; // not drawn (collision, hidden, shadow, marker, zero scale): an empty group
    // The shape node's state set: its own node-level properties plus the drawable ones of the chain.
    const tex = own.find(([t]) => t === 'NiTexturingProperty');
    const atlasable = atlas && tex && !callback && tex[1].slots.length === 1 && tex[1].slots[0].slot === 0 && !s.dynamic;
    const ownKey = own.map(([, pb, i]) => propSig(pb, i, { skipBase: atlasable })).join('|');
    const dsig = [...drawable.entries()].sort().map(([t, i]) => {
      const pb = at(i);
      if (t === 'NiAlphaProperty') return s.blended && !s.testable ? `${t}=${pb.sig}` : (pb.flags & 1) && s.testable ? 'test' : `${t}=${pb.sig}`;
      return `${t}=${pb.sig}`;
    }).join('|');
    g.key = `${own.map(([, pb, i]) => propSig(pb, i)).join('|')}#${dsig}${s.layout}`;
    // OT3-211's atlas packs the base textures of sibling shape groups whose state differs in that
    // texture only (and leaves a group alone in its bucket as it was).
    if (atlasable) { g.atlasKey = `${ownKey}#${dsig}${s.layout}@${parentId}`; shapes.push(g); }
    g.blend = s.blended && !s.testable;
    if (s.dynamic) g.perm = false;
    g.kids.push({ geom: true, nv: Math.max(1, s.nv), layout: s.layout, dyn: s.dynamic || o.particles });
    return g;
  };
  const shapes = [];
  const roots = nif.roots.map((r) => build(at(r), { depth: 0, drawable: new Map(), path: new Set(), animated: false }, -1)).filter(Boolean);
  const buckets = new Map();
  for (const g of shapes) buckets.set(g.atlasKey, (buckets.get(g.atlasKey) ?? 0) + 1);
  for (const g of shapes) if (buckets.get(g.atlasKey) > 1) g.key = g.atlasKey;
  // RemoveEmptyNodes, then RemoveRedundantNodes: a static, permissible plain group with no state set
  // hands its children to its parent. The root stays.
  const hasGeom = (g) => g.geom || g.kids.some(hasGeom);
  const prune = (g) => { g.kids = g.kids.filter((k) => k.geom || !k.perm || hasGeom(k)); for (const k of g.kids) if (!k.geom) prune(k); };
  const splice = (g) => {
    const out = [];
    for (const k of g.kids) {
      if (k.geom) { out.push(k); continue; }
      splice(k);
      if (k.perm && !k.key) out.push(...k.kids); else out.push(k);
    }
    g.kids = out;
  };
  // MergeGroupsVisitor: sibling permissible groups with one (shared, equal-content) state set become one.
  const mergeGroups = (g) => {
    if (g.kids.length > 1) {
      const byKey = new Map(), out = [];
      for (const k of g.kids) {
        if (k.geom || !k.perm) { out.push(k); continue; }
        const first = byKey.get(k.key);
        if (first) { first.kids.push(...k.kids); continue; }
        byKey.set(k.key, k); out.push(k);
      }
      g.kids = out;
    }
    for (const k of g.kids) if (!k.geom) mergeGroups(k);
  };
  // MergeGeometryVisitor: in a permissible group with no blending in effect, static geometry of one
  // layout merges (up to a million vertices); anything else is a draw of its own.
  const count = (g, blendAbove) => {
    const blend = blendAbove || g.blend;
    let n = 0;
    const layouts = new Map();
    for (const k of g.kids) {
      if (!k.geom) { n += count(k, blend); continue; }
      if (!g.perm || blend || k.dyn) { n++; continue; }
      layouts.set(k.layout, (layouts.get(k.layout) ?? 0) + k.nv);
    }
    for (const v of layouts.values()) n += Math.ceil(v / 1e6);
    return n;
  };
  let total = 0;
  for (const r of roots) { prune(r); splice(r); mergeGroups(r); total += count(r, false); }
  return total;
}

const f32 = Math.fround;
/** NiTransform::toMatrix as osg::Matrixf rows (row-vector convention: row 3 is the translation). */
export function toMatrix(o) {
  const M = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[j][i] = f32(o.rot[3 * i + j] * o.scale);
  for (let i = 0; i < 3; i++) M[3][i] = f32(o.trans[i]);
  return M;
}
/** osg::Matrixf lhs * rhs, term by term in float as Matrix_implementation's INNER_PRODUCT adds them. */
export function multMatrix(a, b) {
  const out = [[], [], [], []];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    let v = f32(a[r][0] * b[0][c]);
    for (let k = 1; k < 4; k++) v = f32(v + f32(a[r][k] * b[k][c]));
    out[r][c] = v;
  }
  return out;
}
/** A transform whose toMatrix() is exactly M (scale 1, M's 3x3 as the rotation): what nifbullet composes stays bit for bit. */
export function fromMatrix(M) {
  const rot = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) rot.push(M[j][i]);
  return { rot, trans: [M[3][0], M[3][1], M[3][2]], scale: 1 };
}

const GEOMETRY = new Set(['NiTriShape', 'NiTriStrips']);

/**
 * The JS twin of Nif::collapseStaticNodes (components/nif/cleanup.cpp): returns the parse with every
 * collapsible NiNode removed (a copy; the same object when none is) and the counts.
 *
 * Bottom up, a NiNode collapses into its parent when the file has no outside pointers (controllers,
 * skins, particles, dynamic effects), both are plain NiNodes, the node is not a root, not inside a
 * RootCollisionNode, has one parent, no extra data, no effects, is not hidden, its name is not one
 * the engine looks up (reserved names, "Bounding Box"), every child is a NiTriShape/NiTriStrips that
 * only it holds, and no child carries a different record of a node-level property type it carries
 * (their state sets would combine differently). Each child then takes the node's place in the
 * parent's list, in order, with the node's properties of the types it lacks in front of its own and
 * the transform child x node as osg::Matrixf multiplies them, stored so toMatrix() gives it back
 * exactly: nifbullet composes shape x node x parent x ... left to right, so collision keeps every bit,
 * and a chain collapses one level at a time in that same order.
 */
export function collapseNif(nif) {
  const stats = { collapsed: 0, refusedConflict: 0, refusedName: 0, refusedChildren: 0 };
  if (hasOutsidePointers(nif) || nif.error || nif.stoppedAt) return { nif, stats };
  const blocks = nif.blocks.map((b) => (b.kind === 'node' || b.kind === 'shape' ? { ...b, props: [...(b.props ?? [])], children: b.children ? [...b.children] : undefined } : b));
  const at = (i) => (i >= 0 && i < blocks.length ? blocks[i] : undefined);
  const parents = new Map();
  blocks.forEach((b) => { if (b.kind === 'node') for (const c of b.children) if (c >= 0) parents.set(c, (parents.get(c) ?? 0) + 1); });
  const rootSet = new Set(nif.roots);
  const collapsible = (i) => {
    const n = at(i);
    if (!n || n.type !== 'NiNode' || rootSet.has(i) || (parents.get(i) ?? 0) !== 1) return false;
    if (n.extra >= 0 || n.ctrl >= 0 || (n.effects?.length ?? 0) || (n.flags & 1)) return false;
    if (isReservedName(n.name) || (n.name ?? '').toLowerCase() === 'bounding box') { stats.refusedName++; return false; }
    if (!n.children.every((c) => c < 0 || (GEOMETRY.has(at(c)?.type) && parents.get(c) === 1))) { stats.refusedChildren++; return false; }
    const nodeTypes = new Map();
    for (const p of n.props) { const pb = at(p); if (pb && NODE_PROPS.has(pb.type)) nodeTypes.set(pb.type, p); }
    for (const c of n.children) {
      const cb = at(c); if (!cb) continue;
      for (const p of cb.props ?? []) { const pb = at(p); if (pb && nodeTypes.has(pb.type) && nodeTypes.get(pb.type) !== p) { stats.refusedConflict++; return false; } }
    }
    return true;
  };
  const visit = (i, depth, path) => {
    const p = at(i);
    if (!p || p.kind !== 'node' || depth > 64 || p.type === 'RootCollisionNode' || path.has(i)) return;
    path.add(i);
    for (const c of p.children) visit(c, depth + 1, path); // children first: a chain collapses bottom up
    path.delete(i);
    if (p.type !== 'NiNode') return;
    for (let k = 0; k < p.children.length; k++) {
      const ci = p.children[k];
      if (!collapsible(ci)) continue;
      const n = at(ci);
      const kids = n.children.filter((c) => at(c));
      const nm = toMatrix(n);
      for (const c of kids) {
        const cb = at(c);
        const have = new Set(cb.props.map((q) => at(q)?.type));
        cb.props = [...n.props.filter((q) => at(q) && !have.has(at(q).type)), ...cb.props];
        Object.assign(cb, fromMatrix(multMatrix(toMatrix(cb), nm)));
      }
      p.children.splice(k, 1, ...kids);
      k += kids.length - 1;
      stats.collapsed++;
    }
  };
  for (const r of nif.roots) visit(r, 0, new Set());
  return { nif: stats.collapsed ? { ...nif, blocks } : nif, stats };
}

/**
 * The survey over the retail data: per placed world model (creatures left out) the faithful draws
 * as loaded today and after collapseNif, with the alpha fixes on, without and with the atlas;
 * mesh-cost's whole-file merge count beside them. Draw totals are per copy x CELL placements.
 */
export async function mergeSurvey({ dataDir, top = 40 }) {
  const mc = await import('./mesh-cost.mjs');
  const { join } = await import('node:path');
  const { existsSync } = await import('node:fs');
  const { readRecords, zstr } = await import('./esm-reader.mjs');
  const bsas = ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(dataDir, n)).filter(existsSync);
  const esms = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((n) => join(dataDir, n)).filter(existsSync);
  const vfs = mc.openArchives(bsas);
  try {
    const texCache = new Map();
    const tex = (file) => {
      const p = mc.resolveTexture(file, (n) => vfs.files.has(n)); if (!p) return null;
      if (!texCache.has(p)) {
        const info = mc.textureInfo(vfs.read(p, 128) ?? Buffer.alloc(0), p) ?? { w: 0, h: 0, format: '?', alpha: false, gpuBytes: 0 };
        if (info.format === 'DXT3' || info.format === 'DXT5') info.partial = mc.partialAlpha(vfs.read(p, 128 + Math.ceil(info.w / 4) * Math.ceil(info.h / 4) * 16), info);
        texCache.set(p, info);
      }
      return { path: p, info: texCache.get(p) };
    };
    function* recs() { for (const p of esms) for (const r of readRecords(p)) yield r.type === 'TES3' ? { ...r, fileName: p.slice(p.lastIndexOf('/') + 1) } : r; }
    const placements = mc.countPlacements(recs());
    const T = { models: 0, refs: 0, lower: 0, lowerAtlas: 0, now: 0, nowAtlas: 0, after: 0, afterAtlas: 0, collapsedNodes: 0, changedModels: 0, refusedChildren: 0, refusedConflict: 0, refusedName: 0 };
    const rows = [];
    for (const [path, pl] of [...placements].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (pl.types.has('CREA') || !vfs.files.has(path)) continue;
      const nif = mc.parseNif(vfs.read(path));
      const m = mc.analyseNif(nif, tex, path);
      const { nif: cnif, stats } = collapseNif(nif);
      const cm = stats.collapsed ? mc.analyseNif(cnif, tex, path) : m;
      const r = {
        path, count: pl.count, lower: m.drawsTested, lowerAtlas: m.drawsAtlas,
        now: osgDraws(nif, m, path), nowAtlas: osgDraws(nif, m, path, { atlas: true }),
        after: osgDraws(cnif, cm, path), afterAtlas: osgDraws(cnif, cm, path, { atlas: true }), collapsed: stats.collapsed,
      };
      T.models++; T.refs += pl.count;
      for (const k of ['lower', 'lowerAtlas', 'now', 'nowAtlas', 'after', 'afterAtlas']) T[k] += r[k] * pl.count;
      T.collapsedNodes += stats.collapsed; if (stats.collapsed) T.changedModels++;
      T.refusedChildren += stats.refusedChildren; T.refusedConflict += stats.refusedConflict; T.refusedName += stats.refusedName;
      rows.push(r);
    }
    rows.sort((a, b) => (b.nowAtlas - b.afterAtlas) * b.count - (a.nowAtlas - a.afterAtlas) * a.count || a.path.localeCompare(b.path));
    // Per cell (an estimate: every CELL reference of the three masters, edits and moves not followed).
    const byPath = new Map(rows.map((r) => [r.path, r]));
    const model = new Map();
    const cells = new Map();
    for (const rec of recs()) {
      if (rec.type !== 'CELL') {
        const modl = rec.subs?.find(([k]) => k === 'MODL');
        const name = rec.subs?.find(([k]) => k === 'NAME');
        if (modl && name) model.set(zstr(name[1]).toLowerCase(), 'meshes\\' + zstr(modl[1]).toLowerCase().replace(/\//g, '\\'));
        continue;
      }
      const data = rec.subs.find(([k]) => k === 'DATA')?.[1];
      const cname = zstr(rec.subs.find(([k]) => k === 'NAME')?.[1] ?? Buffer.alloc(0));
      const key = data && !(data.readUInt32LE(0) & 1) ? `${cname || 'wilderness'} (${data.readInt32LE(4)},${data.readInt32LE(8)})` : cname;
      let c = cells.get(key); if (!c) cells.set(key, c = { cell: key, nowAtlas: 0, afterAtlas: 0, now: 0 });
      let inRef = false;
      for (const [k, d] of rec.subs) {
        if (k === 'FRMR') inRef = true;
        else if (inRef && k === 'NAME') {
          inRef = false;
          const r = byPath.get(model.get(zstr(d).toLowerCase()));
          if (r) { c.now += r.now; c.nowAtlas += r.nowAtlas; c.afterAtlas += r.afterAtlas; }
        }
      }
    }
    const cellRows = [...cells.values()].filter((c) => c.nowAtlas > c.afterAtlas).sort((a, b) => (b.nowAtlas - b.afterAtlas) - (a.nowAtlas - a.afterAtlas) || a.cell.localeCompare(b.cell));
    return { totals: T, rows: rows.slice(0, top), all: rows, cells: cellRows };
  } finally { vfs.close(); }
}
