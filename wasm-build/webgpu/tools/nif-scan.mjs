#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1833: rebuilds nif-materials.json, the list of every ShaderVisitor material a retail mesh produces,
// with what the key checker (keycheck.mjs) needs to know about each one: is it drawn on the character
// preview (no nearest-key fallback there), can the enchantment glow reach it, does the OT3-1157 generator
// make a normal map for its texture. Names and numbers only; no mesh or texture data is written.
//
//   ci/capped.sh 8 -- node wasm-build/webgpu/tools/nif-scan.mjs --data-dir play/mwdata [--out F]
//
// Offline tool: needs the retail files, g++ and the yaml-cpp host cache (wasm-build/nif-hosttest/run.sh).
// Never part of a build or a test. It walks a NIF as components/nifosg/nifloader.cpp does:
//  - handleTextureProperty binds the slots in order base, dark, detail, gloss, glow, bump, decal, each on
//    the next unit; a NiTexturingProperty lower in the tree replaces the whole list;
//  - handleEffect puts a NiTextureEffect sphere map on unit 3 of the node's direct children;
//  - applyDrawableProperties: root to shape, the last NiAlphaProperty wins;
//  - handleMeshControllers: a NiUVController scrolls the units whose texture uses its UV set;
//  - meshfixes.yaml's `alpha: test` entries turn blending into an alpha test (GREATER), as in the game
//    ([Models] mesh fix alpha = true).

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openArchives, parseNif, nifHashHex } from '../../../server/tools/mesh-cost.mjs';
import { readRecords, sub, zstr } from '../../../server/tools/esm-reader.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..', '..');
const SLOTS = { 0: 'diffuseMap', 1: 'darkMap', 2: 'detailMap', 3: 'glossMap', 4: 'emissiveMap', 5: 'bumpMap', 6: 'decalMap' };
const WEATHER = /^meshes\/(ashcloud|blightcloud|snow|blizzard)\.nif$/;
const TEST = [519, 513, 514, 515, 516, 517, 518, 512]; // nifloader.cpp getTestMode: ALWAYS LESS EQUAL LEQUAL GREATER NOTEQUAL GEQUAL NEVER
const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };

// meshfixes.yaml: hash -> null (every sorted blended shape) or a set of lower-case shape names
export function alphaFixes() {
  const out = new Map();
  let mesh = '', hash = '', shape = null;
  for (const l of readFileSync(join(ROOT, 'openmw', 'files', 'data', 'meshfixes', 'meshfixes.yaml'), 'utf8').split('\n')) {
    if (/^\s*#/.test(l)) continue;
    let m;
    if ((m = /^\s+- mesh:\s*(\S+)/.exec(l))) { mesh = m[1]; hash = ''; shape = null; } else if ((m = /^\s+hash:\s*([0-9a-f]+)/.exec(l))) hash = m[1];
    else if ((m = /^\s+- shape:\s*(.+?)\s*(#.*)?$/.exec(l))) shape = m[1].replace(/^["']|["']$/g, '').toLowerCase();
    if (/alpha:\s*test/.test(l)) {
      const all = /^\s+- alpha:/.test(l), at = hash || mesh;
      const next = /\bshape:\s*([^,}]+)/.exec(l);
      const name = next ? next[1].trim().replace(/^["']|["']$/g, '').toLowerCase() : shape;
      if (all && !next) { out.set(at, null); shape = null; } else if (out.get(at) !== null) out.set(at, (out.get(at) || new Set()).add(name));
    }
  }
  return out;
}

// Yields { maps, alphaFunc, blend, additive, particle, texmat, texture } for every drawable of one NIF.
export function nifDrawables(nif, fixed = undefined) {
  const B = nif.blocks, at = (i) => (i >= 0 && i < B.length ? B[i] : undefined);
  const out = [], visited = new Set();
  const findCollision = (o, d = 0) => {
    if (!o || d > 64 || o.kind !== 'node') return undefined;
    if (o.type === 'RootCollisionNode') return o;
    for (const c of o.children) { const f = findCollision(at(c), d + 1); if (f) return f; }
    return undefined;
  };
  const roots = nif.roots.map(at).filter(Boolean), collision = roots.map((r) => findCollision(r)).find(Boolean);
  const ctrls = (o) => { const l = []; for (let c = at(o.ctrl), g = 0; c && g < 32; c = at(c.next), g++) if (c.flags & 8) l.push(c); return l; }; // Controller::Flag_Active
  const hasVis = (o) => { for (let c = at(o.ctrl), g = 0; c && g < 32; c = at(c.next), g++) if (c.type === 'NiVisController') return true; return false; };
  const walk = (o, ctx, depth) => {
    if (!o || visited.has(o) || depth > 64) return;
    visited.add(o);
    let { units, alpha, env, skip } = ctx;
    for (const p of o.props ?? []) {
      const pb = at(p);
      if (pb?.type === 'NiAlphaProperty') alpha = pb;
      if (pb?.type === 'NiTexturingProperty') {
        units = [];
        const flip = pb.ctrl >= 0, used = new Map(pb.slots.map((s) => [s.slot, s]));
        for (let i = 0; i < 7; i++) {
          const s = used.get(i);
          if (s ? at(s.src) || flip : i === 0 && flip) units.push({ name: SLOTS[i], uvSet: s?.uvSet ?? 0, file: at(s?.src)?.file || '' });
        }
      }
    }
    if (o === collision || ((o.flags & 1) && !hasVis(o))) skip = true;
    if (o.kind === 'node') {
      const childEnv = o.effects.map(at).some((e) => e?.type === 'NiTextureEffect');
      for (const c of o.children) walk(at(c), { units, alpha, env: env || childEnv, skip }, depth + 1);
      return;
    }
    if (o.kind !== 'shape' || skip || /^(tri )?shadow/i.test(o.name ?? '')) return;
    const maps = {}, flags = alpha?.flags ?? 0;
    units.forEach((u, i) => { maps[u.name] = i; });
    if (env) maps.envMap = 3;
    let blend = !!(flags & 1), func = flags & 0x200 ? TEST[(flags >> 10) & 7] : 519;
    if (blend && !(flags & 0x2000) && fixed !== undefined && (fixed === null || fixed.has((o.name ?? '').toLowerCase()))) { blend = false; func = 516; }
    // additiveBlending: BLENDFUNC (SRC_ALPHA, ONE); the BlendFunc is only set with blending on. OT3-2659 (finding
    // 1354): handleAlphaBlending turns the destination DST_ALPHA (8) into ONE, so that is additive too.
    const additive = !!(flags & 1) && blend && ((flags >> 1) & 15) === 6 && [0, 8].includes((flags >> 5) & 15);
    const scrolled = new Set();
    if (!o.particles) for (const c of ctrls(o)) if (c.type === 'NiUVController' && at(c.data)) units.forEach((u, i) => { if (u.uvSet === (c.uvSet ?? 0)) scrolled.add(i); });
    out.push({ maps, alphaFunc: func, blend, additive, particle: !!o.particles, texmat: [...scrolled].sort((a, b) => a - b).join(','), texture: units[0]?.name === 'diffuseMap' ? units[0].file : '' });
  };
  for (const r of roots) walk(r, { units: [], alpha: null, env: false, skip: false }, 0);
  return out;
}

function classifier() {
  const cache = [process.env.HOSTTEST_CACHE, join(ROOT, '.hosttest'), join(ROOT, '..', '..', '..', '.hosttest')].filter(Boolean)
    .find((r) => existsSync(join(r, 'obj', 'libs', '.done')));
  if (!cache) throw new Error('no yaml-cpp host cache: run ci/capped.sh 4 -- bash wasm-build/nif-hosttest/run.sh once');
  const dir = mkdtempSync(join(tmpdir(), 'texclass-')), exe = join(dir, 'texture_class');
  const libs = execFileSync('ls', [join(cache, 'obj', 'libs')], { encoding: 'utf8' }).split('\n').filter((f) => f.endsWith('.o') && !f.startsWith('gtest')).map((f) => join(cache, 'obj', 'libs', f));
  const R = (f) => join(ROOT, 'openmw', 'components', 'resource', f);
  execFileSync('g++', ['-std=c++20', '-O1', '-I', join(ROOT, 'openmw'), '-I', join(cache, 'yaml', 'include'), join(HERE, 'texture_class.cpp'), R('materials.cpp'), R('normalgen.cpp'), ...libs, '-o', exe], { stdio: 'inherit' });
  return (names) => {
    const r = spawnSync(exe, [join(ROOT, 'openmw', 'files', 'data', 'materials', 'materials.yaml')], { input: names.join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 24 });
    if (r.status !== 0) throw new Error(`texture_class: ${r.stderr}`);
    rmSync(dir, { recursive: true, force: true });
    return new Map(r.stdout.trim().split('\n').map((x, i) => [names[i], x === '1']));
  };
}

function main() {
  const dir = arg('--data-dir'), out = arg('--out', join(HERE, '..', 'nif-materials.json'));
  const masters = ['Morrowind', 'Tribunal', 'Bloodmoon'];
  const bsa = openArchives(masters.map((n) => join(dir, `${n}.bsa`)));
  // Which meshes an actor wears or is made of (the doll draws the player's), and which the glow reaches.
  const DOLL = new Set(['BODY', 'ARMO', 'CLOT', 'WEAP', 'LOCK', 'PROB']), GLOW = new Set([...DOLL, 'CREA', 'BOOK', 'DOOR', 'CONT', 'ACTI', 'LIGH']);
  const doll = new Set(), glow = new Set(), items = new Set(); // items: worn or held and enchantable, their body parts included
  const norm = (m) => 'meshes\\' + m.toLowerCase().replace(/\//g, '\\');
  for (const n of masters) {
    for (const r of readRecords(join(dir, `${n}.esm`))) {
      if (!GLOW.has(r.type)) continue;
      const m = norm(zstr(sub(r, 'MODL')));
      if (m.length < 9 || /\\magic_[^\\]*$/.test(m)) continue; // the magic bolts are WEAP records nobody wears
      const lhdt = r.type === 'LIGH' ? sub(r, 'LHDT') : null;
      if (DOLL.has(r.type) || (lhdt && lhdt.readUInt32LE(20) & 2)) doll.add(m); // LIGH flag 0x2: can be carried
      if (r.type !== 'LIGH') glow.add(m);
      const part = r.type === 'BODY' ? sub(r, 'BYDT')?.[3] : 0; // body part type: 0 skin, 1 clothing, 2 armour
      if (['ARMO', 'CLOT', 'WEAP'].includes(r.type) || part) items.add(m);
    }
  }
  const fixes = alphaFixes(), tuples = new Map(), textures = new Set(), rows = [];
  let nifs = 0, drawables = 0, stopped = 0;
  for (const name of [...bsa.files.keys()].filter((n) => n.endsWith('.nif')).sort()) {
    const buf = bsa.read(name), nif = parseNif(buf);
    nifs++;
    if (nif.stoppedAt || nif.error) stopped++;
    const h = nifHashHex(buf), path = name.replaceAll('\\', '/');
    for (const d of nifDrawables(nif, fixes.has(h) ? fixes.get(h) : fixes.get(path))) {
      drawables++;
      const tex = d.texture ? 'textures/' + d.texture.toLowerCase().replaceAll('\\', '/').replace(/^textures\//, '').replace(/\.[^./]*$/, '') + '.dds' : '';
      if (tex) textures.add(tex);
      rows.push([name, d, tex]);
    }
  }
  const cls = classifier()([...textures]);
  // An item's creature / NPC body parts live in x*.nif copies too: match the record's model or its x-twin.
  const has = (set, n) => set.has(n) || set.has(n.replace(/\\x([^\\]*)$/, '\\$1'));
  for (const [name, d, tex] of rows) {
    const { texture, ...t } = d, k = JSON.stringify(t);
    if (!tuples.has(k)) tuples.set(k, { ...t, drawables: 0, meshes: new Set(), example: name.replaceAll('\\', '/'), doll: '', gen: '', dollGen: '', item: '', itemGen: '', glow: '', weather: '' });
    const e = tuples.get(k), g = !!cls.get(tex), p = name.replaceAll('\\', '/');
    e.drawables++;
    e.meshes.add(name);
    if (g) e.gen ||= p;
    if (has(doll, name)) { e.doll ||= p; if (g) e.dollGen ||= p; }
    if (has(items, name)) { e.item ||= p; if (g) e.itemGen ||= p; }
    if (has(glow, name)) e.glow ||= p;
    if (WEATHER.test(p)) e.weather ||= p;
  }
  const list = [...tuples.values()].sort((a, b) => b.drawables - a.drawables || (a.example < b.example ? -1 : 1)).map((t) => ({ ...t, meshes: t.meshes.size }));
  writeFileSync(out, JSON.stringify({
    format: 'omw-nif-materials/2',
    origin: `retail Morrowind/Tribunal/Bloodmoon BSA + ESM scan (wasm-build/webgpu/tools/nif-scan.mjs), meshfixes.yaml alpha entries applied: ${nifs} NIFs, ${drawables} drawables, ${stopped} not walked to the end; one row per distinct ShaderVisitor material, maps = { name: texture unit }`,
    fields: { doll: 'an example mesh drawn on the character preview (body part, worn or held item)', gen: 'a mesh whose diffuse gets a generated normal map (OT3-1157)', dollGen: 'both', item: 'an enchantable worn or held item', itemGen: 'item and gen', glow: 'a mesh the enchantment / spell-cast glow can reach', weather: 'a weather effect of settings-default.cfg [Models]' },
    tuples: list,
  }, null, 1).replace(/\n {3}"/g, ' "').replace(/\{ "maps": \{\s+/g, '{ "maps": { ').replace(/(\d)\s+\}, "alphaFunc"/g, '$1 }, "alphaFunc"').replace(/,\s+("\w+Map": \d)/g, ', $1').replace(/"\n {2}\}/g, '" }') + '\n');
  console.log(`${nifs} NIFs, ${drawables} drawables, ${stopped} stopped early, ${list.length} materials -> ${out}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
