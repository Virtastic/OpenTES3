#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1833 (webgpu-plan-after-hf15.md W1): is every shader the engine can ask for in the WGSL corpus?
//
// WebGPU draws only with the modules baked for permutations.mjs's list. A key the list lacks draws with a baked
// one that has a map less (OT3-1801), else with the nearest of all (finding 1354: an odd blend, the character
// preview), which can look wrong; a global define set nobody baked takes the page to WebGL2 (OT3-1787). This file
// asks for every key but those a dropped map serves. It derives the keys the engine CAN ask for, without the list, and reports the difference:
//
//  - the materials of every retail mesh (nif-materials.json, tools/nif-scan.mjs, from the player's files);
//  - what the engine does to a material after the loader (requiredMaterials below, each rule with its site);
//  - the global defines the page's tiers and automatic caps produce (pageDefineSets);
//  - the water and terrain each tier's row builds, and what rain has besides its drops (requiredWorld);
//  - the settings the page writes at every start without a ?switch, and with each one (pagestarts.mjs, OT3-1189);
//  - two lints on play/index.html: every ?switch classified (keycheck.json `switches`), and every TIER
//    field classified, so a new one that changes a shader define cannot land unseen.
//
// It compares EFFECTIVE keys: a define no line of the template (or of what it includes) reads cannot change
// the source, so two keys that differ only there are one module. Pure text work: no compiler, no bake.
//
//   node wasm-build/webgpu/keycheck.mjs          (exit 1 on a gap or a stale allow entry)
// permutations.mjs runs it before it writes the corpus, so a bake ends there when players could miss a shader (stopsBake).
//
// server/test/webgpu-keycheck.test.ts runs it in npm test. keycheck.json's `allow` list only shrinks: an
// entry needs a ticket, and an entry whose key is baked after all fails the test.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLOBAL_DEFINES, GLOBAL_DEFINE_SETS, materialDefines, permutationKey, permutations, readNifMaterials, RIPPLE_LAYOUTS, shadowUnitList, terrainDefines, waterDefines } from './permutations.mjs';
import { checkStarts } from './pagestarts.mjs';
import { ROOT, SHADER_DIR } from './wgsl-bake.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const KEYCHECK_JSON = join(HERE, 'keycheck.json');
export const INDEX_HTML = join(ROOT, 'play', 'index.html');
const ALWAYS = 519;

// ---- which defines a template reads ---------------------------------------------------------------------

const readMemo = new Map();
// Every @name (and $link / #include target, followed) in a template: ShaderManager substitutes them as text
// before any #if, so a define read inside a branch that is off still changes the hash.
export function templateDefines(name, root = SHADER_DIR) {
  const path = existsSync(join(root, name)) ? join(root, name) : join(root, 'compatibility', name);
  if (readMemo.has(path)) return readMemo.get(path);
  const out = new Set(), seen = new Set();
  const visit = (p) => {
    if (seen.has(p)) return;
    seen.add(p);
    const text = readFileSync(p, 'utf8');
    for (const m of text.matchAll(/@([A-Za-z_]\w*)/g)) out.add(m[1]);
    if (/gl_TextureMatrix/.test(text)) out.add('textureMatrixUniforms'); // the web rewrite of shadermanager.cpp
    for (const m of text.matchAll(/(?:^\s*#include|[@$]link)\s*"([^"]+)"/gm)) {
      const t = [join(root, m[1]), join(dirname(p), m[1])].find((x) => existsSync(x));
      if (!t) throw new Error(`${p}: no ${m[1]}`);
      visit(t);
    }
  };
  visit(path);
  for (const k of ['foreach', 'endforeach', 'link']) out.delete(k);
  readMemo.set(path, out);
  return out;
}

// The part of a permutation that reaches the source: template | StateSet defines | the values it reads.
export function effectiveKey(template, defines, osgDefines = '', globals = GLOBAL_DEFINES) {
  const osg = template.endsWith('.frag') ? osgDefines.replaceAll('#define ', '').trim() : ''; // objects.vert imports none
  const kv = [];
  for (const k of [...templateDefines(template)].sort()) {
    const v = defines[k] ?? globals[k];
    if (v !== undefined) kv.push(`${k}=${v}`);
  }
  return `${template}|${osg}|${kv.join('|')}`;
}

// ---- the materials the engine asks for ------------------------------------------------------------------

const next = (maps) => (Object.keys(maps).length ? Math.max(...Object.values(maps)) + 1 : 0);
// A texture list has one owner per unit (std::map<int, std::string>): the later map wins the unit.
const bind = (maps, name, unit) => ({ ...Object.fromEntries(Object.entries(maps).filter(([, u]) => u !== unit)), [name]: unit });

// shadervisitor.cpp applyStateSet, for a diffuse with a generated (RG8) normal map, level 2 with a gloss map.
//  load: the template is built (the stateset is written, so the list grows): normal n, gloss n + 1.
//  again: recreateShaders on an instance whose template was built BEFORE the maps were ready (enchanted
//  gear, a spell flash): the stateset is a copy, `texAttributes` stays the old list, both take unit n and
//  the gloss map replaces the normal map.
// The drawable's own list does not hold a NiTextureEffect's env map while loading? It does: handleEffect
// merges it into the children's statesets, but the shape's textures sit on a node below, whose own list is
// NIF slots only (retail: the ebony gear), so the maps take the unit after the slots.
function generatedMaps(t, level, again) {
  const slots = Object.fromEntries(Object.entries(t.maps).filter(([k]) => k !== 'envMap'));
  const n = next(slots);
  let maps = bind(t.maps, 'normalMap', n);
  if (level === 2) maps = bind(maps, 'specularMap', again ? n : n + 1);
  return { ...t, maps, reconstructNormalZ: true };
}
const glow = (t) => ({ ...t, maps: { ...t.maps, glowMap: next(t.maps) } }); // SceneUtil::addEnchantedGlow: the lowest unused unit

export function materialToDefines(t) {
  const units = String(t.texmat || '').split(',').filter(Boolean).map(Number);
  // mapFollowsDiffuse: the diffuse has a TexMat, the added map's unit has none
  const follows = (name) => units.includes(t.maps.diffuseMap) && t.maps[name] !== undefined && !units.includes(t.maps[name]);
  const d = materialDefines({ maps: t.maps, alphaFunc: t.alphaFunc, alphaBlend: t.blend, additive: t.additive, particle: t.particle,
    soft: t.particle, reconstructNormalZ: !!t.reconstructNormalZ, normalFollows: follows('normalMap'), specularFollows: follows('specularMap') });
  const tm = Object.values(t.maps).filter((u) => units.includes(u)).sort((a, b) => a - b).join(',');
  return tm ? { ...d, textureMatrixUniforms: tm } : d;
}

// { rule, example, defines, osg, generated }: `generated` keys exist only where the tier generates maps.
export function requiredMaterials(tuples = readNifMaterials()) {
  const out = [];
  const need = (rule, t, example, { osg = '', generated = false } = {}) => { if (example) out.push({ rule, example, defines: materialToDefines(t), osg, generated }); };
  // Built in code, with no mesh: the rain (sky.cpp createRain) and the rings on simple water (ripplesimulation.cpp).
  for (const [rule, simpleLighting, particleOcclusion, rainLamps] of [['rain', true], ['rain under roofs', true, true], ['rain in lamplight', true, false, true], ['rain in lamplight under roofs', true, true, true], ['ripple rings', false]]) {
    const d = materialDefines({ particle: true, alphaBlend: true, simpleLighting, particleOcclusion, rainLamps });
    out.push({ rule, example: rule, defines: d, osg: '', generated: false });
  }
  for (const t of tuples) {
    // sky.cpp gives every system of a weather's mesh simpleLighting (finding 1354: was in no rule)
    // OT3-1148: and particleOcclusion with ?shelter=1
    if (t.weather) for (const particleOcclusion of ['0', '1']) out.push({ rule: 'weather', example: t.weather, defines: { ...materialToDefines(t), simpleLighting: '1', forcePPL: '0', particleOcclusion }, osg: '', generated: false });
    const opaque = `#define FORCE_OPAQUE ${t.blend ? 0 : 1}\n`; // characterpreview.cpp: 1 on the root, 0 on GL_BLEND statesets
    const gens = [[1, false, 'generated normal'], [2, false, 'generated normal + gloss'], [2, true, 'generated maps ready after the template']]
      .map(([l, a, n]) => [n, generatedMaps(t, l, a)]);
    need('mesh', t, t.example);
    need('mesh + enchant glow', glow(t), t.glow);
    need('preview', t, t.doll, { osg: opaque });
    need('preview + enchant glow', glow(t), t.item, { osg: opaque });
    for (const [n, g] of gens) {
      const o = { generated: true }, late = n.includes('after');
      if (!late) need(n, g, t.gen, o);
      need(`${n} + enchant glow`, glow(g), t.gen && t.glow, o);
      need(`preview, ${n}`, g, late ? t.itemGen : t.dollGen, { ...o, osg: opaque });
      need(`preview, ${n} + enchant glow`, glow(g), t.itemGen, { ...o, osg: opaque });
    }
  }
  return out;
}

// ---- the nearest-key fallback (OT3-1801) ----------------------------------------------------------------

// scene_logic.cpp fallbackDefineSets, its table read from the source: the define maps the bridge tries, in
// order, for a key without a module: one group of defines after another set to 0.
export function fallbackSteps(cpp = readFileSync(join(HERE, 'scene_logic.cpp'), 'utf8')) {
  const at = cpp.indexOf('fallbackDefineSets(std::string_view defines)\n    {'), t = /steps = \{([\s\S]*?)\n {8}\};/.exec(cpp.slice(at));
  if (at < 0 || !t) throw new Error('scene_logic.cpp: the steps of fallbackDefineSets were not found');
  return [...t[1].matchAll(/\{([^}]*)\}/g)].map((m) => [...m[1].matchAll(/"(\w+)"/g)].map((x) => x[1]));
}
export function fallbackDefines(defines, steps = fallbackSteps()) {
  const out = [];
  let d = defines;
  for (const step of steps) {
    const on = step.filter((k) => d[k] !== undefined && d[k] !== '0');
    if (!on.length) continue;
    d = { ...d, ...Object.fromEntries(on.map((k) => [k, '0'])) };
    out.push(d);
  }
  return out;
}

// ---- the page: tiers, caps, switches --------------------------------------------------------------------

// play/index.html's TIER table: { low: { shadowMaps, pbr, genNormals, ... }, ... }
export function pageTiers(html) {
  const out = {};
  for (const m of html.matchAll(/^\s*(low|mid|high):\s*\{ (vd: .*?) \},?$/gm)) out[m[1]] = Object.fromEntries([...m[2].matchAll(/(\w+): ('[^']*'|[\w.-]+)/g)].map(([, k, v]) => [k, v.replace(/'/g, '')]));
  if (Object.keys(out).length !== 3) throw new Error('play/index.html: the TIER table was not found');
  return out;
}

// The global define sets a player reaches with no ?switch. Per tier: the HDR scene on or off (software or
// unknown GPU, a server's [fx] off list), PBR-lite on or off (the same list; an integrated GPU's cap), and
// generated maps only with the tier's genNormals and without that cap.
export function pageDefineSets(html) {
  const out = [];
  for (const [tier, t] of Object.entries(pageTiers(html))) {
    for (const pbr of new Set([t.pbr, '0'])) {
      for (const dither of tier === 'low' ? ['1'] : ['0', '1']) {
        out.push({ tier, generated: +t.genNormals > 0, defines: { shadow_texture_unit_list: shadowUnitList(+t.shadowMaps), pbrLite: +pbr > 0 ? '1' : '0', sceneDither: dither } });
      }
    }
  }
  return out;
}

// Every ?name the page reads, from its regex literals and URLSearchParams calls (comments left out).
export function pageSwitches(html) {
  const out = new Set();
  for (const line of html.split('\n')) {
    if (/^\s*\/\//.test(line)) continue;
    for (const m of line.matchAll(/\[\?&\]\(?([A-Za-z]\w*(?:\|[A-Za-z]\w*)*)\)?/g)) for (const n of m[1].split('|')) out.add(n);
    for (const m of line.matchAll(/\.(?:get|has)\('([A-Za-z]\w*)'\)/g)) if (/searchParams|URLSearchParams|params/.test(line)) out.add(m[1]);
  }
  return out;
}

// ---- the check ------------------------------------------------------------------------------------------

const same = (g, d) => Object.entries(d).every(([k, v]) => g[k] === v);
const setName = (g) => `shadows ${g.shadow_texture_unit_list}, pbr ${g.pbrLite}, dither ${g.sceneDither}`;

// The water and the terrain have no mesh material: their keys come from the tier's row and the Options that
// rebuild them. Same shape as requiredMaterials, plus the template and the id of a gap.
export function requiredWorld(t) {
  const out = [];
  const need = (rule, template, id, defines, { vert = template, generated = false } = {}) => out.push({ rule, example: template, template, vert, id, defines, osg: '', generated });
  // water.cpp createShaderWaterStateSet: `refraction` is an Option; the reflection is sky only (no blur) outdoors
  // at reflection detail 0, and not in an interior or at another detail. The realistic half is on when one of the
  // tier's shader-side features is (waterlook.hpp shaderRealism), and off again when the live kill list takes them.
  const size = +t.rippleMap > 0 && +t.rippleMap <= 512 ? 512 : 1024; // ripplestep.hpp layoutFor
  const realism = t.caustics === 'true' || +t.waterColour >= 2 || t.foam === 'true';
  // Low has it off, but ?shore=1 (OT3-2489), ?uwcolor=1, ?foam=1 and ?caustics=1 turn it on there.
  for (const real of size === 512 ? [false, true] : new Set([realism, false])) for (const refraction of [true, false]) for (const blur of [true, false])
    for (const rain of ['2', '1']) // ?rainlite=1: on for low (OT3-2503), a switch on medium and high (OT3-3601)
      need('water', 'water', `${size}${real ? ' realistic' : ''}${refraction ? ' refraction' : ''}${blur ? ' blur' : ''}${rain === '1' ? ' sparse rain' : ''}`, waterDefines(refraction, real, RIPPLE_LAYOUTS[size], blur, rain));
  // terrain/material.cpp createPasses (a blendmap on every layer but the first, writeNormals on the last; a
  // generated normal map is RG8) and createGroupedPasses (1 to 4 layers in one pass, plain or with generated normal maps).
  for (const blendMap of [false, true]) for (const writeNormals of [false, true]) for (const generated of [false, true])
    need('terrain', 'terrain', ['', blendMap && 'blend', writeNormals && 'last', generated && 'generated normal'].filter(Boolean).join(' ') || 'base', terrainDefines({ blendMap, writeNormals, normalMap: generated, reconstructNormalZ: generated }), { generated });
  for (const layerCount of ['1', '2', '3', '4']) for (const writeNormals of [false, true]) for (const generated of [false, true])
    need('terrain', 'terrain_layers', `${layerCount}${writeNormals ? ' last' : ''}${generated ? ' generated normal' : ''}`,
      { ...terrainDefines({ blendMap: true, writeNormals, normalMap: generated, reconstructNormalZ: generated }), layerCount }, { vert: 'terrain', generated });
  // sky.cpp createRainSplashes (OT3-1256, ?splash=1) and createFarRain (OT3-1228, ?farrain=1), on every tier but low, which is the one with
  // the small ripple map.
  if (+t.rippleMap > 512) for (const program of ['rainsplash', 'rainfar']) need('rain', program, '', { useOVR_multiview: '0', numViews: '1' });
  return out;
}

export function check({ perms = permutations(), sets = GLOBAL_DEFINE_SETS, tuples = readNifMaterials(), html = readFileSync(INDEX_HTML, 'utf8'), config = JSON.parse(readFileSync(KEYCHECK_JSON, 'utf8')) } = {}) {
  const gaps = new Map(), problems = [];
  const page = pageDefineSets(html), tiers = pageTiers(html), materials = requiredMaterials(tuples);
  let required = materials.length;
  const done = new Set(), steps = fallbackSteps();
  for (const p of page) {
    const g = sets.find((s) => same(s, p.defines));
    if (!g) { problems.push(`the ${p.tier} tier can run with ${setName({ ...GLOBAL_DEFINES, ...p.defines })}, which GLOBAL_DEFINE_SETS does not bake`); continue; }
    // Two tiers with one define set ask for the same materials, but not for the same water.
    const id = `${setName(g)}, generated ${p.generated}`, world = requiredWorld(tiers[p.tier]);
    const list = done.has(id) ? world : [...materials, ...world];
    done.add(id);
    required = Math.max(required, list.length);
    const baked = perms.filter((e) => !e[5] || e[5](g));
    const have = new Set(baked.map(([t, d, , , osg]) => effectiveKey(t, d, osg, g)));
    // The bridge looks a fallback up by its permutation key, both stages, and only for a shader without StateSet
    // defines (osg_wgpu_bridge.cpp passes no key otherwise).
    const keys = new Set(baked.filter(([, , , , osg]) => !osg).map(([t, d]) => permutationKey(t, d)));
    const stagesOf = (r) => [`${r.vert || r.template || 'objects'}.vert`, `${r.template || 'objects'}.frag`];
    const fallsBack = (r) => !r.osg && fallbackDefines(r.defines, steps).some((d) => stagesOf(r).every((s) => keys.has(permutationKey(s, d))));
    for (const r of list) {
      if (r.generated && !p.generated) continue;
      for (const stage of stagesOf(r)) {
        if (have.has(effectiveKey(stage, r.defines, r.osg, g))) continue;
        const key = effectiveKey(stage, r.defines, r.osg, GLOBAL_DEFINES);
        if (!gaps.has(key)) gaps.set(key, { key, id: r.id ? `${stage} ${r.id}` : gapId(stage, r), rule: r.rule, example: r.example, fallback: true, sets: new Set() });
        const gap = gaps.get(key);
        gap.sets.add(setName(g));
        if (gap.fallback && !fallsBack(r)) Object.assign(gap, { fallback: false, rule: r.rule, example: r.example });
      }
    }
  }
  const allow = new Map((config.allow || []).map((a) => [a.id, a]));
  const list = [...gaps.values()];
  const missing = list.filter((x) => !allow.has(x.id)), hit = new Set(list.map((x) => x.id));
  const stale = [...allow.keys()].filter((id) => !hit.has(id));
  for (const a of allow.values()) if (!/^OT3-\d+$/.test(a.ticket || '')) problems.push(`allow entry without a ticket: ${a.id}`);
  for (const x of list) if (!x.fallback && allow.has(x.id)) problems.push(`allowed, but nothing draws it (no nearest key): ${x.id}`);
  return { required, missing, stale, problems, impossible: impossiblePermutations(perms), switches: switchLint(html, config) };
}

/** check() and every start of the page (OT3-1189). */
export function checkAll({ html = readFileSync(INDEX_HTML, 'utf8'), config = JSON.parse(readFileSync(KEYCHECK_JSON, 'utf8')), perms = permutations(), sets = GLOBAL_DEFINE_SETS } = {}) {
  const r = check({ html, config, perms, sets }), s = checkStarts({ html, config, perms, sets });
  return { ...r, starts: s.starts, problems: [...r.problems, ...s.problems], switches: [...r.switches, ...s.switches] };
}

/** What a player would meet, and so what a bake must not go on with. The rest (a switch nobody classified, an entry
 *  that can go) is the server suite's to fail on. */
export const stopsBake = (r) => r.missing.length > 0 || r.problems.length > 0;

// A short stable name for a gap: the stage, the maps on their units and the flags that are on.
export function gapId(stage, r) {
  const d = r.defines, maps = Object.keys(d).filter((k) => d[`${k}UV`] !== undefined && d[k] === '1').map((k) => `${k}${d[`${k}UV`]}`).sort();
  const flags = ['additiveBlending', 'particle', 'reconstructNormalZ', 'normalMapFollowsDiffuse', 'specularMapFollowsDiffuse', 'adjustCoverage'].filter((k) => d[k] === '1');
  return [stage, maps.join('+') || 'untextured', d.alphaFunc === String(ALWAYS) ? '' : `alphaFunc ${d.alphaFunc}`, ...flags, d.textureMatrixUniforms ? `texmat ${d.textureMatrixUniforms}` : '', r.osg.replace('#define ', '').trim()].filter(Boolean).join(' ');
}

// Two maps on one texture unit: no engine path can ask for it (ShaderRequirements::mTextures is a map by
// unit, and xxxMapUV is the unit), so such an entry only makes the corpus bigger.
export function impossiblePermutations(perms) {
  const out = [];
  for (const [t, d, label] of perms) {
    if (!/^(objects|groundcover)\.vert$/.test(t)) continue;
    const units = Object.keys(d).filter((k) => d[`${k}UV`] !== undefined && d[k] === '1').map((k) => d[`${k}UV`]);
    if (new Set(units).size !== units.length) out.push(label);
  }
  return out;
}

// keycheck.json: switches.neutral (no shader define), switches.baked (a define with every value in the
// corpus), switches.dev (a define the corpus holds one value of: a debugging switch, the page ends on
// WebGL2); tier.defines / tier.neutral the same for the TIER fields.
export function switchLint(html, config) {
  const out = [], groups = config.switches || {};
  const known = new Map(Object.entries(groups).flatMap(([g, l]) => (Array.isArray(l) ? l : Object.keys(l)).map((n) => [n, g])));
  const seen = pageSwitches(html);
  for (const n of [...seen].sort()) if (!known.has(n)) out.push(`?${n}= is not classified`);
  for (const n of known.keys()) if (!seen.has(n)) out.push(`?${n}= is classified but the page does not read it`);
  const tierKnown = new Set([...Object.keys(config.tier?.defines || {}), ...(config.tier?.neutral || [])]);
  const fields = new Set(Object.values(pageTiers(html)).flatMap((t) => Object.keys(t)));
  for (const n of fields) if (!tierKnown.has(n)) out.push(`TIER.${n} is not classified`);
  for (const n of tierKnown) if (!fields.has(n)) out.push(`TIER.${n} is classified but the page has no such field`);
  return out;
}

export function report(r, max = 12) {
  const lines = [], cut = (l, f, what) => { for (const x of l.slice(0, max)) lines.push(`  ${f(x)}`); if (l.length > max) lines.push(`  ... and ${l.length - max} more ${what}`); };
  if (r.missing.length) {
    const fatal = r.missing.filter((x) => !x.fallback);
    lines.push(`${r.missing.length} keys the engine can ask for are not in the corpus (${fatal.length} that no dropped map leads to: drawn with some other shader, or the page reloads on WebGL2):`);
    cut([...fatal, ...r.missing.filter((x) => x.fallback)], (x) => `${x.fallback ? '' : 'FATAL '}${x.id}   <- ${x.rule}, ${x.example} (${x.sets.size} define sets)`, 'keys');
  }
  if (r.stale.length) { lines.push('allow entries that are baked now (remove them):'); cut(r.stale, (x) => x, 'entries'); }
  if (r.problems.length) { lines.push('problems:'); cut(r.problems, (x) => x, 'problems'); }
  if (r.impossible.length) { lines.push('permutations no material can produce (two maps on one texture unit):'); cut(r.impossible, (x) => x, 'permutations'); }
  if (r.switches.length) { lines.push('play/index.html switches and tier fields (classify them in keycheck.json):'); cut(r.switches, (x) => x, 'names'); }
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = checkAll();
  const text = report(r, process.argv.includes('--all') ? Infinity : 12);
  console.log(text || `every one of ${r.required} engine materials is in the corpus, and what the page asks for at ${r.starts} starts`);
  process.exitCode = text ? 1 : 0;
}
