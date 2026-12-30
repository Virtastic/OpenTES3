#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-3707: which retail textures get their material from a rule meant for another kind of thing? materials.yaml goes by names,
// and names have caught the wrong thing in gear (OT3-3680), creatures (3693), lava (3695) and the Clockwork City (3707), each found
// by looking at one place. This goes over every texture of every retail mesh and says what is suspicious and why:
//   gear     a class whose highlight is cut, because gear has its shine painted in, on a wall or on a thing in a room
//   skin     a creature or a body with a material or with relief
//   worn     gear with no line, or with a class that is no gear's
//   flat     a wall, a rock or the ground without relief (not plants, not effects)
//   inside   the word that decided stands inside another word ("rust" in "crust")
//   others   nine in ten things the same glob or word takes are of another kind
// It is a list to look at, not a verdict: many lines are right. It does not know painted-except (arrows, some blades), whose
// highlight is not cut: a "gear" line about one of those can be wrong. Names only, nothing of the game's content.
// node wasm-build/material-kinds.mjs [--data-dir DIR] [--place "Sotha Sil"] [--json]
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MASTERS = ['Morrowind', 'Tribunal', 'Bloodmoon'];
const glob = (g) => new RegExp(`^${g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);

/** materials.yaml: { classes: name -> { painted, normal, metal }, rules: [{ cls, glob, re }], fallback: name class -> class } */
export function parseTable(yaml) {
  const field = (row, k) => new RegExp(`\\b${k}: ([\\w.-]+)`).exec(row)?.[1];
  const part = (name) => new RegExp(`\\n${name}:\\n([\\s\\S]*?)(?=\\n\\S|$)`).exec(yaml)[1];
  const classes = new Map([...part('classes').matchAll(/^ {2}([\w-]+):\s*\{([^}]*)\}/gm)].map(([, n, row]) =>
    [n, { painted: +(field(row, 'painted') ?? 1), metal: +(field(row, 'metal') ?? 0), normal: field(row, 'normal') }]));
  classes.set('default', { painted: 1, metal: 0, normal: undefined });
  const rules = [...yaml.matchAll(/^ {2}- \{class: ([\w-]+), match: \[([\s\S]*?)\]\}/gm)].flatMap(([, cls, list]) =>
    [...list.matchAll(/"([^"]+)"/g)].map(([, g]) => ({ cls, glob: g, re: glob(g) })));
  return { classes, rules, fallback: Object.fromEntries([...part('fallback').matchAll(/^ {2}(\w+): ([\w-]+)$/gm)].map(([, a, b]) => [a, b])) };
}

/** NormalGen::classify, its word lists read from normalgen.cpp: { cls, word } of a base name. */
export function guesser(cpp) {
  const at = cpp.indexOf('MaterialClass classify('), src = cpp.slice(at, cpp.indexOf('\n    }\n', at));
  const words = (s) => [...s.matchAll(/"([^"]*)"/g)].map((w) => w[1]);
  const lists = [...src.matchAll(/hasAny\(name,\s*\{([^}]*)\}/g)].map((m) => words(m[1]));
  if (lists.length !== 12) throw new Error(`NormalGen::classify has ${lists.length} word lists, not 12: read it again`);
  const [off, falseIce, beasts, notBeasts, notGrass, dwemer, plaster, stone, wood, metal, cloth, terrain] = lists;
  const regions = words(/region :\s*\{([^}]*)\}/.exec(src)[1]);
  return (name) => {
    const any = (l) => l.find((w) => name.includes(w)), head = (...l) => l.find((w) => name.startsWith(w));
    const is = (cls, word) => ({ cls, word });
    let w = /(_n|_nh|_spec)$/.exec(name)?.[1] ?? head('tx_b_', 'b_', 'tx_cr_');
    if (w) return is('off', w);
    if ((w = any(off)) && !(name.includes('ice') && any(falseIce))) return is('off', w);
    if ((w = any(beasts)) && !any(notBeasts)) return is('off', w);
    if (name.includes('grass') && !any(notGrass)) return is('off', 'grass');
    if ((w = any(dwemer))) return is('dwemer', w);
    if ((w = any(plaster))) return is('plaster', w);
    if ((w = any(stone))) return is('stone', w);
    if ((w = any(wood))) return is('wood', w);
    if ((w = any(metal) ?? head('tx_w_', 'tx_a_'))) return is('metal', w);
    if ((w = any(cloth) ?? head('tx_c_'))) return is('cloth', w);
    if ((w = any(terrain) ?? head(...regions))) return is('terrain', w);
    return is('default', '');
  };
}

/** What a texture gets and from where: { cls, by: the glob or "guess:word", word, normal, painted } */
export function materialOf(name, table, guess) {
  const r = table.rules.find((x) => x.re.test(name)), g = guess(name), cls = r?.cls ?? table.fallback[g.cls] ?? 'default', c = table.classes.get(cls);
  return { cls, by: r ? r.glob : `guess:${g.word || 'nothing'}`, word: r ? r.glob.replace(/^\*|\*$/g, '') : g.word, glob: !!r, painted: c.painted, normal: r ? c.normal ?? g.cls : g.cls };
}

/** Does the word stand inside another one: no part of the name (cut at _, digits and blanks) begins or ends with it, or it is the end of a short other word? */
export function insideAnother(name, word) {
  if (!/^[a-z]{3,}$/.test(word) || !name.includes(word)) return false;
  return !name.split(/[^a-z]+/).some((p) => p.startsWith(word) || (p.endsWith(word) && p.length - word.length >= 3));
}

const GEARS = new Set(['glass-armour', 'ebony', 'obsidian', 'daedric', 'silver', 'steel', 'bronze', 'lacquer', 'dwemer-gear', 'dwemer-machine', 'leather', 'fur', 'cloth', 'wood', 'fibre', 'crystal']);
/** The reasons to look at one texture. kinds: Map kind -> how many stand in the world; of: the glob's own count by kind. */
export function suspicious(name, m, kinds, of) {
  const out = [], has = (...k) => k.some((x) => kinds.has(x)), place = has('building', 'ground'), top = [...kinds].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!top) return out;
  if (m.painted < 1 && m.cls !== 'dwemer-machine' && has('building', 'ground', 'item')) out.push('gear');
  if (has('creature', 'skin') && !has('gear') && (!['none', 'default', 'dwemer-machine'].includes(m.cls) || (m.normal !== 'off' && m.cls !== 'dwemer-machine'))) out.push('skin');
  if (has('gear') && !has('skin') && (!m.glob || !GEARS.has(m.cls))) out.push('worn');
  if (place && m.normal === 'off' && !has('plant') && !/alpha|glow|flame|smoke|fx|spray|glass|^menu|web|leaf|leaves/.test(name)) out.push('flat');
  if (insideAnother(name, m.word)) out.push('inside');
  const all = [...of.values()].reduce((a, b) => a + b, 0), same = of.get(top) ?? 0;
  if (all >= 5 && same * 10 <= all) out.push('others');
  return out;
}

const KIND = { ARMO: 'gear', CLOT: 'gear', WEAP: 'gear', CREA: 'creature', STAT: 'building', ACTI: 'building', DOOR: 'building', CONT: 'building',
  MISC: 'item', BOOK: 'item', INGR: 'item', ALCH: 'item', APPA: 'item', LOCK: 'item', PROB: 'item', REPA: 'item' };

/** Every retail texture with who uses it: name -> { kinds: Map kind -> placed, meshes: Map mesh -> placed, places: Set of cells asked for } */
export async function readUsers(dataDir, place = '') {
  const { openArchives, parseNif, resolveTexture } = await import(join(ROOT, 'server', 'tools', 'mesh-cost.mjs'));
  const { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs'));
  const { nifDrawables } = await import(join(ROOT, 'wasm-build', 'webgpu', 'tools', 'nif-scan.mjs'));
  const bsa = openArchives(MASTERS.map((m) => join(dataDir, `${m}.bsa`)));
  try {
    const id = (b) => zstr(b).toLowerCase(), mesh = (b) => `meshes\\${id(b).replace(/\//g, '\\')}`, base = (p) => p.replace(/^.*\\/, '').replace(/\.\w+$/, '');
    const things = new Map(), body = new Map(), ground = new Set(), placed = new Map(), here = new Map();
    for (const m of MASTERS) for (const r of readRecords(join(dataDir, `${m}.esm`))) {
      if (r.type === 'CELL') {
        const cell = zstr(r.subs.find(([k]) => k === 'NAME')?.[1]), at = r.subs.findIndex(([k]) => k === 'FRMR');
        if (at >= 0) for (const [k, v] of r.subs.slice(at)) if (k === 'NAME') {
          const who = id(v);
          placed.set(who, (placed.get(who) ?? 0) + 1);
          if (place && cell.startsWith(place)) here.set(who, (here.get(who) ?? 0) + 1);
        }
        continue;
      }
      if (r.type === 'LTEX') { ground.add(base(`\\${id(sub(r, 'DATA')).replace(/\//g, '\\')}`)); continue; }
      const model = sub(r, 'MODL'), who = id(sub(r, 'NAME'));
      if (!model || !who) continue;
      if (r.type === 'BODY') { body.set(who, { mesh: mesh(model), skin: sub(r, 'BYDT')?.[3] === 0 }); continue; } // BYDT: part, vampire, flags, type (0 = skin)
      const light = r.type === 'LIGH' ? (sub(r, 'LHDT').readUInt32LE(20) & 2 ? 'item' : 'building') : undefined; // 2: can be carried
      const kind = light ?? KIND[r.type];
      if (kind) things.set(who, { kind, meshes: [mesh(model)], parts: r.subs.filter(([k]) => k === 'BNAM' || k === 'CNAM').map(([, v]) => id(v)) });
    }
    const users = new Map(), read = new Map(), textures = (m) => {
      if (!read.has(m)) read.set(m, new Set(bsa.files.has(m) ? nifDrawables(parseNif(bsa.read(m))).map((d) => d.texture && resolveTexture(d.texture, (x) => bsa.files.has(x))).filter(Boolean).map(base) : []));
      return read.get(m);
    };
    const note = (t, kind, m, n, cell = 0) => {
      const u = users.get(t) ?? { kinds: new Map(), meshes: new Map(), here: 0 };
      u.kinds.set(kind, (u.kinds.get(kind) ?? 0) + n); u.here += cell;
      if (m) u.meshes.set(m, (u.meshes.get(m) ?? 0) + n);
      users.set(t, u);
    };
    const worn = new Set();
    for (const [who, t] of things) {
      const gear = t.kind === 'gear' ? t.parts.flatMap((p) => [body.get(p)?.mesh, body.get(`${p}.1st`)?.mesh]).filter(Boolean) : [];
      gear.forEach((m) => worn.add(m));
      const moved = t.kind === 'creature' ? t.meshes.map((m) => m.replace(/([^\\]+)$/, 'x$1')) : [];
      for (const m of [...t.meshes, ...moved, ...gear]) {
        if (/\\magic_[^\\]*$/.test(m)) continue; // bolts
        const kind = t.kind === 'building' && /\\(flora_|in_cave_plant)/.test(m) ? 'plant' : t.kind;
        for (const x of textures(m)) note(x, kind, m, placed.get(who) ?? 0, here.get(who) ?? 0);
      }
    }
    for (const b of body.values()) if (b.skin && !worn.has(b.mesh)) for (const x of textures(b.mesh)) note(x, 'skin', b.mesh, 0);
    for (const x of ground) note(x, 'ground', '', 0);
    return users;
  } finally { bsa.close(); }
}

/** One row for each texture somebody uses, with the reasons to look at it (often none). */
export function judge(users, table, guess) {
  const rows = [...users].map(([name, u]) => ({ name, ...u, m: materialOf(name, table, guess) })), taken = new Map();
  for (const r of rows) {
    const of = taken.get(r.m.by) ?? new Map(), top = [...r.kinds].sort((a, b) => b[1] - a[1])[0][0];
    taken.set(r.m.by, of.set(top, (of.get(top) ?? 0) + 1));
  }
  for (const r of rows) { r.why = suspicious(r.name, r.m, r.kinds, taken.get(r.m.by)); r.placed = [...r.kinds.values()].reduce((a, b) => a + b, 0); }
  return rows.sort((a, b) => b.placed - a.placed || (a.name < b.name ? -1 : 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const place = arg('--place', ''), src = (...p) => readFileSync(join(ROOT, 'openmw', ...p), 'utf8');
  const table = parseTable(src('files', 'data', 'materials', 'materials.yaml')), guess = guesser(src('components', 'resource', 'normalgen.cpp'));
  const rows = judge(await readUsers(arg('--data-dir', process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata')), place), table, guess);
  const line = (r) => [r.name, r.m.cls, r.m.normal, r.m.by, [...r.kinds].map(([k, n]) => `${k} ${n}`).join(', '), [...r.meshes].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m]) => m.replace('meshes\\', '')).join(', ')].join('\t');
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows.map((r) => ({ name: r.name, cls: r.m.cls, normal: r.m.normal, by: r.m.by, why: r.why, here: r.here, kinds: Object.fromEntries(r.kinds), meshes: [...r.meshes.keys()] }))));
  else if (place) for (const r of rows.filter((x) => x.here).sort((a, b) => b.here - a.here)) console.log(`${r.here}\t${line(r)}`);
  else for (const why of ['gear', 'skin', 'worn', 'flat', 'inside', 'others']) {
    const l = rows.filter((r) => r.why[0] === why);
    console.log(`\n## ${why}: ${l.length} of ${rows.length}\ntexture\tclass\trelief\tfrom\tused by, placed\tmeshes`);
    for (const r of l) console.log(line(r) + (r.why.length > 1 ? `\talso ${r.why.slice(1).join(', ')}` : ''));
  }
}
