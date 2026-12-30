// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1189: does the WGSL corpus hold what the page's own settings ask for? keycheck.mjs reads the TIER table;
// this runs the page's settings writer itself (play/index.html, the text the engine gets as /settings.cfg), for
// every start a player can have without a ?switch, and turns the settings into the shader defines the engine makes
// of them (renderingmanager.cpp, shadow.cpp, water.cpp). A new default that asks for a shader nobody bakes is so
// found before the bake, and not by a player whose page starts a second time on WebGL2.
//
// The same for every ?switch keycheck.json calls neutral or baked, one at a time on each tier. What a switch asks
// for and the corpus lacks is named in keycheck.json `partly`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { generatesMaps, permutationKey, RIPPLE_LAYOUTS, shadowUnitList, waterDefines } from './permutations.mjs';
import { ROOT } from './wgsl-bake.mjs';

export const DEFAULTS_CFG = join(ROOT, 'openmw', 'files', 'settings-default.cfg');
export const TIERS = ['low', 'mid', 'high'];
/** The kinds of graphics the page tells apart (omwGpuClass, omwHdrTierDefault). */
export const CARDS = {
  card: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'built-in': 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  software: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
  unknown: '',
};

// ---- the page's settings writer ---------------------------------------------------------------------------

/** "Section/key" -> value of a settings.cfg; the later line wins, as in the engine. */
export function readCfg(text, into = new Map()) {
  let sec = '';
  for (const raw of text.split('\n')) {
    const line = raw.trim(), m = /^\[(.+)\]$/.exec(line), eq = line.indexOf('=');
    if (m) sec = m[1];
    else if (eq > 0 && !line.startsWith('#')) into.set(`${sec}/${line.slice(0, eq).trim()}`, line.slice(eq + 1).trim());
  }
  return into;
}

/** The page's own code as one script: settings block, RENDERER block, and the top-level omw* functions they call. */
export function settingsScript(html) {
  const at = html.indexOf('var rW = (typeof window!=='), end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  const block = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html);
  if (at < 0 || end < at || !block) throw new Error('play/index.html: the settings block was not found');
  const cut = html.slice(at, end), fns = [], seen = new Set();
  const scan = (src) => {
    for (const [, n] of src.matchAll(/\b(omw\w*)\s*\(/g)) {
      if (seen.has(n)) continue;
      seen.add(n);
      if ([cut, block[1]].some((s) => new RegExp(`function ${n}\\s*\\(`).test(s))) continue;
      const f = new RegExp(`^( ?)function ${n}\\([^\\n]*(?:\\}$|\\n[\\s\\S]*?\\n\\1\\}$)`, 'm').exec(html);
      if (f) { fns.push(f[0]); scan(f[0]); }
    }
  };
  scan(cut);
  const hdr = /^ ?var OMW_HDR_TIER_DEFAULTS = \w+;/m.exec(html);
  if (!hdr) throw new Error('play/index.html: OMW_HDR_TIER_DEFAULTS was not found');
  return new vm.Script(`${hdr[0]}\n${block[1]}\n${fns.join('\n')}\n${cut}\nthis.__out = settingsCfg;`, { filename: 'play/index.html (settings)' });
}

/** One start of the page: { tier, cfg }, the player's settings laid over the engine's defaults. */
export function pageStart(script, defaults, { tier = 'high', gl = CARDS.card, off = [], search = '', online = true } = {}) {
  const kept = new Map([['opentes3.quality', tier]]); // as chosen in Options: a ?tier= would lift the built-in graphics' cap
  const store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } };
  const ctx = {
    window: { __omwGlRenderer: gl, __omwFxOff: off, __renderW: 1920, __renderH: 1080, __omwDrawNative() {} }, // ?fullres=1 (OT3-1521) only changes the size
    omwGl: { renderer: gl }, localStorage: store, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search }, append() {}, console,
    ENV: online ? { OPENMW_MP_URL: 'wss://x/w/vvardenfell' } : {},
    StreamFS: { engineOpts: () => [], applySetting: (c) => c }, // [Models] only
  };
  script.runInNewContext(ctx);
  return { tier: ctx.window.__omwTier.tier, cfg: readCfg(String(ctx.__out), new Map(defaults)) };
}

// ---- from settings to defines -----------------------------------------------------------------------------

const on = (cfg, key) => cfg.get(key) === 'true';
const flag = (cfg, key) => (on(cfg, key) ? '1' : '0');
const f6 = (x) => x.toFixed(6);

/** renderingmanager.cpp, shadow.cpp getShadowDefines, lightmanager.cpp: what WebGPU gets (it always has the float target). */
export function globalDefines(cfg) {
  const shadows = on(cfg, 'Shadows/enable shadows'), num = (k) => Number(cfg.get(k)), expFog = flag(cfg, 'Fog/exponential fog');
  const grass = Math.fround(num('Groundcover/rendering distance')), clustered = flag(cfg, 'Shaders/clustered lighting');
  return {
    shadows_enabled: shadows ? '1' : '0',
    shadow_texture_unit_list: shadows ? shadowUnitList(num('Shadows/number of shadow maps')) : '',
    useShadowDebugOverlay: shadows ? flag(cfg, 'Shadows/enable debug overlay') : '0',
    disableNormalOffsetShadows: shadows && num('Shadows/normal offset distance') === 0 ? '1' : '0',
    shadowNormalOffset: shadows ? f6(num('Shadows/normal offset distance')) : '0.0',
    limitShadowMapDistance: shadows && num('Shadows/maximum shadow map distance') > 0 ? '1' : '0',
    forcePPL: flag(cfg, 'Shaders/force per pixel lighting'), clamp: flag(cfg, 'Shaders/clamp lighting'),
    webParticleClamp: flag(cfg, 'Shaders/web particle clamp'), preLightEnv: flag(cfg, 'Shaders/apply lighting to environment maps'),
    classicFalloff: flag(cfg, 'Shaders/classic falloff'), exponentialFog: expFog, radialFog: expFog === '1' ? '1' : flag(cfg, 'Fog/radial fog'),
    skyBlending: flag(cfg, 'Fog/sky blending'), particlePointLighting: flag(cfg, 'Shaders/particle point lighting'),
    weatherLight: flag(cfg, 'Shaders/weather light'), maxLights: String(num('Shaders/max lights')), lightingMethodClustered: clustered, useGPUShader4: clustered,
    groundcoverFadeStart: f6(Math.fround(grass * Math.fround(0.9))), groundcoverFadeEnd: f6(grass),
    groundcoverStompMode: String(num('Groundcover/stomp mode')), groundcoverStompIntensity: String(num('Groundcover/stomp intensity')),
    reverseZ: flag(cfg, 'Camera/reverse z'), pbrLite: flag(cfg, 'Shaders/pbr lite'),
    dryRoofs: on(cfg, 'Shaders/pbr lite') ? flag(cfg, 'Shaders/web dry under roofs') : '0',
    sceneDither: on(cfg, 'Shaders/web scene dither') && !on(cfg, 'Post Processing/web float scene') ? '1' : '0',
  };
}

/** Settings that go into a material's or the water's defines and of which the corpus holds one value. */
export const ONE_VALUE = {
  'Water/shader': 'true', 'Water/sunlight scattering': 'true', 'Water/wobbly shores': 'true', // permutations.mjs waterDefines
  'Shaders/soft particles': 'true', 'Shaders/adjust coverage for alpha test': 'true',
  'Shaders/enchant glow emissive': 'true', // materialDefines: glowMap, not envMap
  'Post Processing/auto exposure speed': '0.9', // luminance
  'Stereo/stereo enabled': 'false',
};

/** water.cpp createShaderWaterStateSet, outdoors and indoors: the define maps this start draws water with. */
export function waterOf(cfg) {
  const ripple = Number(cfg.get('Water/ripple map size')), size = ripple > 0 && ripple <= 512 ? 512 : 1024;
  const realism = on(cfg, 'Water/web caustics') || Number(cfg.get('Water/web water colour')) >= 2 || on(cfg, 'Water/web shore foam');
  const skyOnly = Number(cfg.get('Water/reflection detail')) <= 0; // reflectionIsSkyOnly: never indoors
  return (skyOnly ? [false, true] : [true]).map((blur) => ({
    id: `${size}${realism ? ' realistic' : ''}${on(cfg, 'Water/refraction') ? ' refraction' : ''}${blur ? ' blur' : ''}, rain detail ${cfg.get('Water/rain ripple detail')}`,
    defines: waterDefines(on(cfg, 'Water/refraction'), realism, RIPPLE_LAYOUTS[size], blur, cfg.get('Water/rain ripple detail')),
  }));
}

/** What a start asks for and the corpus lacks: [{ kind, what }]. A gap of kind 'maps' draws with the nearest key;
 *  without the others the page starts again on WebGL2. */
export function lacks(cfg, { perms, sets }) {
  const out = [], want = globalDefines(cfg);
  const g = sets.find((s) => Object.entries(want).every(([k, v]) => s[k] === v));
  if (!g) {
    const like = (s) => Object.entries(want).filter(([k, v]) => s[k] !== v);
    const near = sets.map(like).sort((a, b) => a.length - b.length)[0] || Object.entries(want);
    out.push({ kind: 'world', what: `no baked set of global defines has ${near.map(([k, v]) => `${k}=${v}`).join(' ')}` });
  } else {
    const have = new Set(perms.filter((p) => /^water\./.test(p[0]) && (!p[5] || p[5](g))).map((p) => permutationKey(p[0], p[1])));
    for (const w of waterOf(cfg)) {
      if (['vert', 'frag'].some((s) => !have.has(permutationKey(`water.${s}`, w.defines)))) out.push({ kind: 'water', what: `water ${w.id} is not baked for shadows ${g.shadow_texture_unit_list}, pbr ${g.pbrLite}, dither ${g.sceneDither}` });
    }
    if (Number(cfg.get('Shaders/web generated normal maps')) > 0 && !generatesMaps(g)) out.push({ kind: 'maps', what: `generated maps are not baked for shadows ${g.shadow_texture_unit_list}` });
  }
  for (const [k, v] of Object.entries(ONE_VALUE)) {
    const has = cfg.get(k);
    if (has !== v && Number(has) !== Number(v)) out.push({ kind: 'world', what: `[${k.replace('/', '] ')} = ${has}, baked with ${v}` });
  }
  return out;
}

// ---- every start ------------------------------------------------------------------------------------------

/** The starts without a ?switch: tier, graphics, one effect of the server's [fx] off list or all of them, online or not. */
export function defaultStarts(effects) {
  const out = [];
  for (const tier of TIERS) for (const [card, gl] of Object.entries(CARDS)) for (const online of [true, false]) {
    out.push({ name: `${tier}, ${card}${online ? '' : ', single player'}`, tier, gl, online, off: [] });
    if (!online) continue;
    out.push({ name: `${tier}, ${card}, every effect off`, tier, gl, off: [...effects] });
    if (card === 'card' || card === 'built-in') for (const e of effects) out.push({ name: `${tier}, ${card}, ${e} off`, tier, gl, off: [e] });
  }
  return out;
}

const VALUES = { tier: [], hdr: ['0', '1', 'tier'], shadowmaps: ['1', '2'], ripplemap: ['512', '1024'], gennormals: ['0', '1', '2'], refldetail: ['0', '1', '2', '5'], relief: ['0', '1', 'old'] };
/** The values a switch is tried with: those the page tells apart, else 0 and 1. */
export const valuesOf = (name) => VALUES[name] ?? ['0', '1'];

/** Runs them all. problems: what a start without a switch lacks. switches: a neutral switch that changes a define, a
 *  baked one that asks for more than is baked and no `partly` says so, and a `partly` that is baked. */
export function checkStarts({ html, config, perms, sets, defaultsText = readFileSync(DEFAULTS_CFG, 'utf8') }) {
  const script = settingsScript(html), defaults = readCfg(defaultsText), problems = new Set(), switches = new Set();
  const names = new vm.Script(`${/\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html)[1]}\nthis.__fx = OMW_FX_EFFECTS;`);
  const fx = { window: {}, location: { search: '' }, navigator: {}, console };
  names.runInNewContext(fx);
  let starts = 0;
  const run = (o) => { ++starts; return pageStart(script, defaults, o); };
  for (const s of defaultStarts([...fx.__fx])) {
    const p = run(s);
    if (p.tier !== s.tier) problems.add(`the page did not take the chosen tier: ${s.name} runs ${p.tier}`);
    for (const l of lacks(p.cfg, { perms, sets })) problems.add(`a start without a switch (${s.name}): ${l.what}`);
  }
  const partly = config.partly || {}, found = new Set();
  const shape = (cfg) => JSON.stringify([globalDefines(cfg), waterOf(cfg), Number(cfg.get('Shaders/web generated normal maps')), Object.keys(ONE_VALUE).map((k) => Number(cfg.get(k)) || cfg.get(k))]);
  for (const tier of TIERS) {
    const plain = shape(run({ tier }).cfg);
    for (const group of ['neutral', 'baked']) for (const name of Array.isArray(config.switches[group]) ? config.switches[group] : Object.keys(config.switches[group])) for (const v of valuesOf(name)) {
      const p = run({ tier, search: `?${name}=${v}` }), id = `${name}=${v}`;
      if (group === 'neutral') { if (p.tier === tier && shape(p.cfg) !== plain) switches.add(`?${id} is called neutral, but it changes a shader define on ${tier}`); continue; }
      const gap = lacks(p.cfg, { perms, sets })[0];
      if (gap) found.add(`${id} ${tier}`);
      const said = partly[id]?.[tier];
      if (gap && gap.kind !== said) switches.add(`?${id} on ${tier}: ${gap.what} (keycheck.json partly says ${said ?? 'nothing'}, it is '${gap.kind}')`);
    }
  }
  for (const [id, tiers] of Object.entries(partly)) for (const tier of Object.keys(tiers)) if (!found.has(`${id} ${tier}`)) switches.add(`keycheck.json partly: ?${id} on ${tier} is baked now (remove it)`);
  return { starts, problems: [...problems], switches: [...switches] };
}
