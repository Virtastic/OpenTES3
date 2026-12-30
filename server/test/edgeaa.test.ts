// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1068: edge anti-aliasing. The web scene is single-sample under post-processing (WebGL2
// cannot resolve multisampled depth into the texture post needs), so the default game had no
// anti-aliasing on either renderer. shaders/edgeaa.omwfx (an FXAA-style pass written from the
// published algorithm) is appended after the chain by PostProcessor::loadChain while [Post
// Processing] edge antialiasing is on (the default), toggled live by an Options checkbox, and
// baked to WGSL for WebGPU like every other technique. These read the shader, the engine and the
// page as source (the engine only builds in a bake), run the page's settings block, re-assemble
// the pass as the WGSL bake does (and translate it when the pinned tools are present), and pin
// s1068's pure half (wasm-build/edge-aa.mjs). Skips what the server image does not carry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { withPageFns } from './pagecut';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const UP = join(ROOT, 'openmw', 'files', 'data', 'shaders', 'edgeaa.omwfx');
const COPY = join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders', 'edgeaa.omwfx');
const engine = existsSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(join(ROOT, 'play', 'index.html')) && existsSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg')) ? {} : { skip: 'play/ or openmw/ is not part of the server image' };
const wb = existsSync(join(ROOT, 'wasm-build', 'edge-aa.mjs')) && existsSync(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs')) && existsSync(COPY)
  ? {} : { skip: 'wasm-build/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(join(ROOT, 'wasm-build', 'edge-aa.mjs'));

/** The body of a C++ function from its signature to the brace closing it. */
function body(src: string, signature: string): string {
  const at = src.indexOf(signature);
  assert.ok(at >= 0, `missing: ${signature}`);
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  throw new Error(`unbalanced: ${signature}`);
}

// ---- the shader ----------------------------------------------------------------------------

test('OT3-1068: edgeaa.omwfx ships in both trees (the engine loads the fsroot copy), alike', engine, () => {
  assert.ok(existsSync(UP), 'openmw/files/data/shaders/edgeaa.omwfx');
  assert.ok(existsSync(COPY), 'fsroot/resources/vfs/shaders/edgeaa.omwfx (link-openmw.sh preloads fsroot: this is what openmw.data carries)');
  assert.equal(readFileSync(COPY, 'utf8'), readFileSync(UP, 'utf8'));
  srcMatch(read('openmw', 'files', 'data', 'CMakeLists.txt'), /^\s*shaders\/edgeaa\.omwfx$/m, 'installed with the other techniques');
});

test('OT3-1068: the pass is one fragment pass on the finished picture, cheap and web-safe', engine, () => {
  const fx = readFileSync(UP, 'utf8');
  srcMatch(fx, /^fragment main \{/m);
  srcMatch(fx, /technique \{[\s\S]*passes = main;[\s\S]*\}/);
  assert.equal((fx.match(/^(fragment|vertex|compute)\s+\w+/gm) ?? []).length, 1, 'one pass, no extra targets');
  // GLSL ES 3.00 on the web: a technique asking for a higher glsl_version is skipped there
  // (dirtyTechniques: getGLSLVersion() > mGLSLVersion), so it must not ask.
  srcNoMatch(fx, /^\s*glsl_version\s*=/m);
  srcNoMatch(fx, /\b(hdr|pass_normals|pass_lights)\s*=\s*true/, 'no HDR targets, no normals (off on the web), no lights');
  srcNoMatch(fx, /render_target|uniform_sampler|rt1\s*=/, 'no extra targets or lookup textures');
  srcNoMatch(fx, /omw_GetDepth|omw_GetNormals|omw_GetLinearDepth|omw_SamplerDepth/, 'colour only: no depth');
  srcMatch(fx, /textureLod\(omw_SamplerLastShader, uv, 0\.0\)/, 'reads the chain\'s output, level 0 (OT3-1498: FXC)');
  srcMatch(fx, /vec4 centre = eaRead\(omw_TexCoord\);/);
  srcMatch(fx, /omw\.rcpResolution/, 'one texel at the scene\'s render size (postprocessor.cpp setResolution: renderWidth/renderHeight)');
  // The work per pixel is bounded: an early out below the contrast threshold, a fixed search.
  srcMatch(fx, /if \(range < max\(EA_ABS, lMax \* EA_REL\)\)\s*\{\s*omw_FragColor = centre;\s*return;/);
  srcMatch(fx, /const int EA_STEPS = 10;/);
  srcMatch(fx, /for \(int i = 1; i < EA_STEPS; \+\+i\)/);
  // Morrowind's textures stay sharp: the sub-pixel blend is half unless ?calmleaves=1 (OT3-3219) says 0.75.
  srcMatch(fx, /^uniform_float uSubpix \{\s*default = 0\.5;/m);
  srcMatch(fx, /shift = max\(shift, sub \* sub \* uSubpix\);/);
  srcMatch(fx, /omw_FragColor = vec4\(eaRead\(uv\)\.rgb, centre\.a\);/, 'alpha kept');
  // Licence: written from the published algorithm, no NVIDIA source.
  srcMatch(fx, /SPDX-License-Identifier: GPL-3\.0-or-later/);
  srcMatch(fx, /no NVIDIA source is copied/);
  srcNoMatch(fx, /FXAA_QUALITY__P|FxaaPixelShader|NVIDIA CORPORATION/, 'none of FXAA 3.11\'s own identifiers');
});

// ---- the engine ----------------------------------------------------------------------------

test('OT3-1068: [Post Processing] edge antialiasing exists and is on by default', engine, () => {
  srcMatch(read('openmw', 'components', 'settings', 'categories', 'postprocessing.hpp'),
    /SettingValue<bool> mEdgeAntialiasing\{ mIndex, "Post Processing", "edge antialiasing" \};/);
  const cfg = read('openmw', 'files', 'settings-default.cfg');
  const sec = cfg.slice(cfg.indexOf('[Post Processing]'));
  srcMatch(sec.slice(0, sec.indexOf('\n[', 1) > 0 ? sec.indexOf('\n[', 1) : undefined), /^edge antialiasing = true$/m);
});

test('OT3-1068: loadChain appends the pass after the user chain, internal, kept last, toggled live', engine, () => {
  const pp = read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp');
  const hpp = read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.hpp');
  srcMatch(hpp, /static constexpr std::string_view sEdgeAntialiasingTechnique = "edgeaa";/);
  srcMatch(hpp, /void setEdgeAntialiasing\(bool enabled\);/);
  const load = body(pp, 'void PostProcessor::loadChain()');
  const user = load.indexOf('Settings::postProcessing().mChain.get()');
  const aa = load.indexOf('if (Settings::postProcessing().mEdgeAntialiasing)');
  assert.ok(user > 0 && aa > user, 'after the user chain');
  srcMatch(load, /std::erase_if\(mTechniques, \[\]\(const auto& t\) \{ return isEdgeAntialiasing\(t->getName\(\)\); \}\);[\s\S]*mTechniques\.push_back\(std::move\(edgeAA\)\);/, 'once, last');
  assert.ok(load.indexOf('dirtyTechniques();') > aa, 'before the chain is built');
  srcMatch(load, /\[pp\] edge antialiasing /, 'the line s1068 reads');
  // Internal: not in Lua's getChain or the HUD's list, never saved into 'chain'.
  srcMatch(body(pp, 'std::shared_ptr<Fx::Technique> PostProcessor::edgeAntialiasingTechnique()'), /loadTechnique\([\s\S]*: sEdgeAntialiasingTechnique\);\s*technique->setInternal\(true\);/);
  srcMatch(body(pp, 'void PostProcessor::saveChain()'), /technique->getDynamic\(\) \|\| technique->getInternal\(\)/);
  // A technique the HUD or Lua enables goes before it.
  const en = body(pp, 'PostProcessor::Status PostProcessor::enableTechnique(');
  srcMatch(en, /isEdgeAntialiasing\(mTechniques\.back\(\)->getName\(\)\) && !isEdgeAntialiasing\(technique->getName\(\)\)\)\s*--pos;[\s\S]*mTechniques\.insert\(mTechniques\.begin\(\) \+ pos, technique\);/);
  const live = body(pp, 'void PostProcessor::setEdgeAntialiasing(bool enabled)');
  srcMatch(live, /enableTechnique\(technique\)/);
  srcMatch(live, /disableTechnique\(technique\)/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'),
    /it->first == "Post Processing" && it->second == "edge antialiasing"\)\s*\{[\s\S]*?mPostProcessor->setEdgeAntialiasing\(Settings::postProcessing\(\)\.mEdgeAntialiasing\);/);
});

test('OT3-1068: the GUI is drawn outside the chain (the pass never blurs text), and the web scene is single-sample under post', engine, () => {
  const pp = read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp');
  srcMatch(pp, /The GUI is drawn outside this chain at native canvas\s*\/\/ resolution/);
  srcMatch(pp, /const int effectiveSamples = 1;|effectiveSamples = 1/);
});

test('OT3-1068: Options > Video > Detail has the checkbox, in both layout copies (link-openmw.sh refuses unsynced ones)', engine, () => {
  for (const p of [['openmw', 'files', 'data', 'mygui', 'openmw_settings_window.layout'], ['fsroot', 'resources', 'vfs', 'mygui', 'openmw_settings_window.layout']]) {
    if (!existsSync(join(ROOT, p[0]!))) continue; // that whole tree is not here; a file gone from it is a failure
    const l = read(...p);
    const at = l.indexOf('name="AntialiasingButton"');
    assert.ok(at > 0, p.join('/'));
    const box = l.slice(at, at + 2000);
    srcMatch(box, /name="EdgeAntialiasingButton">\s*<UserString key="SettingCategory" value="Post Processing"\/>\s*<UserString key="SettingName" value="edge antialiasing"\/>\s*<UserString key="SettingType" value="CheckButton"\/>/);
  }
  assert.equal(read('openmw', 'files', 'data', 'mygui', 'openmw_settings_window.layout'), read('fsroot', 'resources', 'vfs', 'mygui', 'openmw_settings_window.layout'));
});

// ---- the page ------------------------------------------------------------------------------

type Cfg = Map<string, Map<string, string>>;
function parseCfg(text: string): Cfg {
  const out: Cfg = new Map();
  let sec = '';
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1] ?? ''; if (!out.has(sec)) out.set(sec, new Map()); continue; }
    const eq = line.indexOf('=');
    if (eq >= 0) out.get(sec)!.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return out;
}
/** index.html's settings block, run as the page runs it (webgfxsettings.test.ts's way). */
function pageSettings(search: string): Cfg {
  const html = read('play', 'index.html');
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: {}, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search }, ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' },
    append: () => {}, StreamFS: { engineOpts: () => [], applySetting: (s: string) => s },
  };
  vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  return parseCfg(String(ctx.__out));
}

test('OT3-1068: every tier runs the pass (the engine default stands), the chain stays adjustments, ?postaa=0|1 switches one boot', page, () => {
  for (const tier of ['low', 'mid', 'high']) {
    const pp = pageSettings(`?tier=${tier}`).get('Post Processing')!;
    assert.equal(pp.get('enabled'), 'true');
    // Maintainer 2026-12-09: SSAO on mid and high, god rays on high (OT3-1192, OT3-1115); low keeps adjustments only.
    const want = { low: 'adjustments', mid: 'ssao,adjustments', high: 'ssao,godrays,adjustments' }[tier];
    assert.equal(pp.get('chain'), want, `${tier}: the user chain`);
    assert.equal(pp.has('edge antialiasing'), false, `${tier}: nothing written, the default (on) stands`);
  }
  for (const s of ['?postaa=0', '?tier=low&postaa=0', '?postaa=0&tier=high', '?ppchain=bloomlinear,adjustments&postaa=0']) {
    assert.equal(pageSettings(s).get('Post Processing')!.get('edge antialiasing'), 'false', s);
  }
  for (const s of ['?postaa=1', '?tier=mid&postaa=1']) assert.equal(pageSettings(s).get('Post Processing')!.get('edge antialiasing'), 'true', s);
  for (const s of ['?postaa=10', '?postaa=', '?nopostaa=0', '?postaa=01']) assert.equal(pageSettings(s).get('Post Processing')!.has('edge antialiasing'), false, s);
  assert.equal(pageSettings('?pp=0&postaa=0').has('Post Processing'), false, 'post-processing off: no section at all');
  const defaults = parseCfg(read('openmw', 'files', 'settings-default.cfg'));
  assert.equal(defaults.get('Post Processing')!.get('edge antialiasing'), 'true', 'a real engine key in its section');
});

// ---- WebGPU: the WG5 WGSL bake -------------------------------------------------------------

test('OT3-1068: the WGSL bake re-assembles the pass like every technique (WebGPU falls back to NO post at all on a miss)', wb, async () => {
  const m: Any = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs'));
  const flat = 'uniform vec2 omw_rcpResolution;\nuniform mat4 omw_projectionMatrix;\n';
  const t = m.omwfxSources(flat).find((x: Any) => x.name === 'edgeaa.omwfx');
  assert.ok(t, 'permutations.mjs picks edgeaa.omwfx up from fsroot');
  assert.deepEqual(t.passes.map((p: Any) => p.name), ['main']);
  const frag = t.passes[0].frag;
  assert.ok(frag.startsWith('#version 300 es\nprecision highp float;\nprecision highp int;\n'));
  srcNoMatch(frag, /@[a-zA-Z]+\b(?![^\n]*")/, 'no placeholder left');
  srcMatch(frag, /omw_rcpResolution/);
  srcNoMatch(frag, /\bomw\./);
  srcMatch(frag, /#define OMW_HDR 0\n/);
  // The bridge's miss rule (osg_wgpu_bridge.cpp): any pass without a module drops the whole chain.
  srcMatch(read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp'), /\[gpu\] post: an omwfx pass has no WGSL module: the scene is shown without post-processing/);
});

test('OT3-1068: with the pinned tools, the pass translates to WGSL and validates (glslang -> naga)', wb, async (t) => {
  const b: Any = await import(join(ROOT, 'wasm-build', 'webgpu', 'wgsl-bake.mjs'));
  const m: Any = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs'));
  const tools = b.findTools();
  if (!tools.glslang || !tools.naga) { t.skip('no glslang/naga (wasm-build/webgpu/fetch-shader-tools.sh)'); return; }
  let bin: string;
  try { bin = m.buildExpander(); } catch (e) { t.skip(`no host expander: ${(e as Error).message.split('\n')[0]}`); return; }
  const flat = spawnSync(bin, ['--fx-flat'], { encoding: 'utf8' }).stdout;
  const tech = m.omwfxSources(flat).find((x: Any) => x.name === 'edgeaa.omwfx');
  const work = mkdtempSync(join(tmpdir(), 'edgeaa-wgsl-'));
  try {
    for (const [stage, source] of [['vert', tech.passes[0].vert], ['frag', tech.passes[0].frag]]) {
      const entry = { hash: b.hashSource(source), stage, source, template: `omwfx/edgeaa.omwfx:main.${stage}` };
      const r = await b.translate(entry, tools, work);
      assert.ok(r.wgsl, `${stage}: ${r.step}: ${String(r.error).slice(0, 600)}`);
      if (stage === 'frag') {
        srcMatch(r.wgsl, /omw_SamplerLastShader/);
        srcMatch(r.wgsl, /loop \{/, 'the edge search');
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

// ---- s1068's pure half ---------------------------------------------------------------------

/** A w x h RGBA image filled by f(x, y) -> luma 0..255 (grey). */
function img(w: number, h: number, f: (x: number, y: number) => number) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = Math.max(0, Math.min(255, Math.round(f(x, y)))), o = (y * w + x) * 4;
    data[o] = data[o + 1] = data[o + 2] = v; data[o + 3] = 255;
  }
  return { width: w, height: h, data };
}
// A near-horizontal roof line (slope 1/7) drawn aliased: dark below, sky above, hard stair steps.
const SLOPE = 1 / 7;
const jagged = (w = 160, h = 90) => img(w, h, (x, y) => (y > 30 + Math.floor(x * SLOPE) ? 40 : 220));
// The same line with each pixel at its coverage (what an edge AA pass converges to).
const smooth = (w = 160, h = 90) => img(w, h, (x, y) => { const c = Math.max(0, Math.min(1, y - (30 + x * SLOPE))); return 220 - 180 * c; });

test('s1068 plan: six fixed views of Seyda Neen and Balmora (+ three extra on high and mid), the first tier takes them and the HUD check, the others their cost views', wb, async () => {
  const m = await lib();
  const p = m.edgeAaPlan();
  assert.deepEqual(p.runs.map((r: Any) => r.tier), ['high', 'mid', 'low']);
  assert.deepEqual(p.runs.map((r: Any) => r.hudCheck), [true, false, false]);
  const noon = ['seyda-street', 'seyda-shore', 'seyda-coast', 'balmora-rooftops', 'balmora-east-bank', 'balmora-street'];
  const extra = ['seyda-npc-close', 'seyda-street-night', 'balmora-mages-night'];
  assert.deepEqual(p.runs[0].views.map((v: Any) => v.key), [...noon, ...extra]);
  assert.deepEqual(p.runs[1].views.map((v: Any) => v.key), ['seyda-street', 'balmora-rooftops', ...extra]);
  assert.deepEqual(p.runs[2].views.map((v: Any) => v.key), ['seyda-street', 'balmora-rooftops'], 'low takes no extra view');
  assert.deepEqual(p.regions, ['Bitter Coast Region', 'West Gash Region']);
  for (const v of p.runs[0].views) {
    assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.yaw) && Number.isFinite(v.pitch), v.key);
    assert.ok(v.look.length > 10 && v.ref, v.key);
  }
  // Contiguous per spot: a run snaps once per spot (the hour changes for the last two, so they follow the noon ones).
  const spots = p.runs[0].views.map((v: Any) => v.spot);
  assert.deepEqual(spots.filter((s: string, i: number) => i === 0 || s !== spots[i - 1]).slice(0, 3), ['Seyda Neen/spawn', 'Balmora/port', 'Balmora/street']);
  assert.deepEqual(m.edgeAaPlan({ tiers: ['low'], views: ['balmora-street'] }).runs.map((r: Any) => [r.tier, r.views.map((v: Any) => v.key)]), [['low', ['balmora-street']]]);
  assert.throws(() => m.edgeAaPlan({ tiers: ['ultra'] }), /not a tier/);
  assert.throws(() => m.edgeAaPlan({ views: ['vivec-canton'] }), /unknown view/);
  assert.throws(() => m.edgeAaPlan({ tiers: ['high', 'high'] }), /twice/);
  assert.equal(m.shotName('high', 'seyda-street', 'on'), 'high-seyda-street-on');
  // OT3-2069: the pass is toggled by the name the engine gave it.
  assert.equal(m.techniqueOf([]), 'edgeaa');
  assert.equal(m.techniqueOf(['[pp] anti-aliasing pass edgeaa', 'x', '[pp] anti-aliasing pass smaa']), 'smaa');
  assert.deepEqual(m.ppToggle('smaa'), { off: 'pp:off:smaa', on: 'pp:on:smaa' });
  assert.ok(m.runMinutes(p.runs[0]) > m.runMinutes(p.runs[1]));
});

test('OT3-1295 (AA3): the water-and-sky views are flagged sparse; the rest are not', wb, async () => {
  const m = await lib();
  const v = Object.fromEntries(m.edgeAaPlan().runs[0].views.map((x: Any) => [x.key, x]));
  for (const k of ['seyda-shore', 'seyda-coast', 'balmora-street']) assert.equal(v[k].sparse, true, k);
  for (const k of ['seyda-street', 'balmora-rooftops', 'balmora-east-bank']) assert.equal(v[k].sparse, false, k);
});

test('OT3-1295 (AA3): isScene judges a sparse water-and-sky frame a scene and a blank one not', wb, async () => {
  const w = await import(join(ROOT, 'wasm-build', 'webgpu-walk.mjs'));
  // release 5's seyda-coast: 182 colours, 21% in one 4-bit colour. s1002's hill-ground: 199 and 24%.
  const water = { colours: 182, dominant: 0.21, fineDominant: 0.1, meanLum: 120 };
  assert.equal(w.isScene(water), true, 'under 200 colours, but no colour holds a quarter of the frame');
  assert.equal(w.isScene({ ...water, dominant: 0.4 }), false, 'a fog fill');
  assert.equal(w.isScene(water, { sparse: true }), true);
  assert.equal(w.isScene({ colours: 1, dominant: 1, fineDominant: 1, meanLum: 0 }, { sparse: true }), false, 'black');
  assert.equal(w.isScene({ colours: 3, dominant: 0.98, fineDominant: 0.98, meanLum: 128 }, { sparse: true }), false, 'one colour');
  assert.equal(w.isScene({ colours: 182, dominant: 0.4, fineDominant: 0.3, meanLum: 120 }, { sparse: true }), false, 'a fog fill');
  assert.equal(w.isScene({ colours: 120, dominant: 0.2, fineDominant: 0.1, meanLum: 120 }, { sparse: true }), false, 'under the sparse floor');
});

test('OT3-1295 (AA3): "back on" on a water view is judged by hard steps within 5%, not by the picture', wb, async () => {
  const m = await lib();
  assert.equal(m.backSame({ steps: 1460 }, { steps: 1460 }).same, true, 'seyda-coast: 14.6 and 14.6 per kpx');
  assert.equal(m.backSame({ steps: 1000 }, { steps: 1040 }).same, true);
  const off = m.backSame({ steps: 1000 }, { steps: 1500 });
  assert.equal(off.same, false, 'a toggle that did not undo itself: the off frame has 30-50% more steps');
  srcMatch(off.reason, /hard steps 1000 on, 1500 back on/);
  assert.equal(m.backSame(null, { steps: 1 }).same, false);
});

test('s1068 boot line: what the engine\'s last chain load said', wb, async () => {
  const m = await lib();
  assert.equal(m.bootState(['x', '[pp] edge antialiasing on (3 techniques)']), 'on');
  assert.equal(m.bootState(['[pp] edge antialiasing on (3 techniques)', '[pp] edge antialiasing off (2 techniques)']), 'off');
  assert.equal(m.bootState(['[pp] edge antialiasing off (live)']), null, 'the live toggle line is not a chain load');
  assert.equal(m.bootState(['Post-processing enabled (GLES path).']), null, 'an engine without OT3-1068');
});

test('s1068 frames: the aliased roof line has more hard steps than the smoothed one; the change sits on the edge', wb, async () => {
  const m = await lib();
  const off = jagged(), on = smooth();
  const a = m.hardSteps(off), b = m.hardSteps(on);
  assert.ok(a.steps > 0);
  assert.ok(b.steps < a.steps * 0.85, `smoothed ${b.steps} against aliased ${a.steps}`);
  const ch = m.edgeChange(off, on);
  assert.ok(ch.changedShare > 0.001);
  assert.ok(ch.onEdges > 0.8, `changed pixels on the edge: ${ch.onEdges}`);
  assert.equal(ch.flatShare, 0);
  const v = m.viewVerdict({ off: a, on: b, change: ch });
  assert.equal(v.ok, true);
  assert.deepEqual(v.gate, []);
  // Nothing changed: the toggle did not reach the frame.
  const none = m.viewVerdict({ off: a, on: a, change: m.edgeChange(off, off) });
  assert.equal(none.ok, false);
  srcMatch(none.reasons[0], /did not change the frame/);
  // More steps on: a failure; a blur of flat texture: the gate.
  srcMatch(m.viewVerdict({ off: b, on: a, change: ch }).reasons.join(';'), /more hard steps/);
  const tex = img(160, 90, (x, y) => 96 + ((x + y) % 2) * 16); // fine texture: a checker, no gradient across two pixels
  const blurred = img(160, 90, () => 104); // every pixel 8 levels off
  const tch = m.edgeChange(tex, blurred);
  assert.ok(tch.flatShare > 0.4);
  srcMatch(m.viewVerdict({ off: a, on: b, change: tch }).gate.join(';'), /flat pixels changed/);
  assert.throws(() => m.edgeChange(jagged(10, 10), jagged(12, 10)), /size/);
});

test('OT3-1283 (AA1): the flat-change line is a named constant, the note\'s 0.04', wb, async () => {
  const m = await lib();
  assert.equal(m.FLAT_CHANGE_MAX, 0.04);
  assert.equal(m.EDGE.maxFlat, m.FLAT_CHANGE_MAX);
  assert.equal(m.STILL_MAX, 3);
});

test('OT3-1283 (AA1): the flat test counts still pixels only; a moving block does not count', wb, async () => {
  const m = await lib();
  const W = 160, H = 90;
  const inBlock = (x: number, y: number) => x >= 20 && x < 60 && y >= 50 && y < 80; // flat sea: a moving block
  // A static aliased edge (the roof line) and a flat grey field that the pass leaves alone.
  const field = (x: number, y: number) => (y > 30 + Math.floor(x * SLOPE) ? 100 : 160);
  const off = img(W, H, (x, y) => (inBlock(x, y) ? 100 : field(x, y)));
  const on = img(W, H, (x, y) => (inBlock(x, y) ? 140 : field(x, y))); // the block moved (and so differs from off)
  const back = img(W, H, (x, y) => (inBlock(x, y) ? 60 : field(x, y))); // and moved again
  const all = m.edgeChange(off, on);
  assert.ok(all.flatShare > 0.05, `motion counted: ${all.flatShare}`);
  const still = m.edgeChange(off, on, { back });
  assert.equal(still.stillOnly, true);
  assert.equal(still.flatShare, 0, 'the moving block is not texture softening');
  assert.ok(still.movedFlatPx >= 40 * 30 - 200, `moved ${still.movedFlatPx}`);
  assert.equal(m.viewVerdict({ off: m.hardSteps(off), on: m.hardSteps(on), change: still }).gate.some((g: string) => /flat/.test(g)), false);
  // A real, still change of the flat pixels (every pixel 10 levels) still counts.
  const soft = img(W, H, (x, y) => field(x, y) + (inBlock(x, y) ? 0 : 10));
  const real = m.edgeChange(off, soft, { back: soft });
  assert.ok(real.flatShare > 0.5, `still change counted: ${real.flatShare}`);
  // 3.7% of still flat pixels (the worst release-5 view) passes the 4% line; 5% does not.
  const share = (f: number) => m.viewVerdict({ off: { steps: 10 }, on: { steps: 5 }, change: { changedShare: 0.1, flatShare: f } }).gate.some((g: string) => /still flat pixels changed/.test(g));
  assert.equal(share(0.037), false);
  assert.equal(share(0.05), true);
});

test('s1068 HUD check: HUD pixels that change with the pass fail it; a pixel-exact HUD passes', wb, async () => {
  const m = await lib();
  const W = 120, H = 80;
  const scene = (aa: boolean) => (aa ? smooth(W, H) : jagged(W, H));
  // The HUD: an opaque bar with a bright border at the bottom left (x 4..60, y 60..74).
  const inHud = (x: number, y: number) => x >= 4 && x < 60 && y >= 60 && y < 74;
  const withHud = (base: Any, blur: boolean) => {
    const out = { width: base.width, height: base.height, data: Uint8Array.from(base.data) };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!inHud(x, y)) continue;
      const border = x === 4 || x === 59 || y === 60 || y === 73;
      let v = border ? 250 : 10;
      if (blur && (x === 5 || x === 58 || y === 61 || y === 72)) v = 130; // the border's edge smeared inwards
      const o = (y * W + x) * 4;
      out.data[o] = out.data[o + 1] = out.data[o + 2] = v;
    }
    return out;
  };
  const bareOff = scene(false), bareOn = scene(true);
  const ok = m.hudCheck({ hudOff: withHud(bareOff, false), hudOn: withHud(bareOn, false), bareOff, bareOn }, { ...m.HUD_CHECK, minMask: 100 });
  assert.equal(ok.ok, true, ok.reason);
  assert.ok(ok.maskPx > 500);
  const bad = m.hudCheck({ hudOff: withHud(bareOff, false), hudOn: withHud(bareOn, true), bareOff, bareOn }, { ...m.HUD_CHECK, minMask: 100 });
  assert.equal(bad.ok, false);
  srcMatch(bad.reason, /the GUI is anti-aliased/);
  const hidden = m.hudCheck({ hudOff: bareOff, hudOn: bareOn, bareOff, bareOn });
  assert.equal(hidden.ok, false);
  srcMatch(hidden.reason, /HUD pixels found/);
});

test('OT3-1289 (AA2): the HUD mask is the static widgets; scene motion between shown and hidden is not HUD', wb, async () => {
  const m = await lib();
  const W = 160, H = 100;
  const inHud = (x: number, y: number) => x >= 4 && x < 60 && y >= 70 && y < 94;
  const inNpc = (x: number, y: number, t: number) => x >= 20 + t * 12 && x < 30 + t * 12 && y >= 30 && y < 60; // a mover mid-screen
  const frame = (hud: boolean, t: number, aa: boolean, blur = false) => {
    const base = aa ? smooth(W, H) : jagged(W, H);
    const out = { width: W, height: H, data: Uint8Array.from(base.data) };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = -1;
      if (inNpc(x, y, t)) v = 250;
      if (hud && inHud(x, y)) { v = x === 4 || y === 70 ? 255 : 10; if (blur && (x === 5 || y === 71)) v = 120; }
      if (v >= 0) { const o = (y * W + x) * 4; out.data[o] = out.data[o + 1] = out.data[o + 2] = v; }
    }
    return out;
  };
  // The NPC moves between every frame; the HUD does not; the pass leaves the HUD alone.
  const f = { hudOn: frame(true, 0, true), hudOff: frame(true, 1, false), bareOff: frame(false, 2, false), hudOff2: frame(true, 3, false), bareOff2: frame(false, 4, false), bareOn: frame(false, 5, true) };
  const t = { ...m.HUD_CHECK, minMask: 100 };
  const old = m.hudCheck({ hudOn: f.hudOn, hudOff: f.hudOff, bareOn: f.bareOn, bareOff: f.bareOff }, t);
  assert.equal(old.ok, false, `without the second pair the mover is in the mask: ${old.maskPx} px, ${old.changedPx} changed`);
  const ok = m.hudCheck(f, t);
  assert.equal(ok.ok, true, ok.reason);
  assert.equal(ok.changedPx, 0);
  assert.ok(ok.maskPx >= 56 * 24 - 60 && ok.maskPx <= 56 * 24, `the mask is the widget: ${ok.maskPx}`);
  // A blurred HUD still fails.
  const bad = m.hudCheck({ ...f, hudOn: frame(true, 0, true, true) }, t);
  assert.equal(bad.ok, false);
  srcMatch(bad.reason, /the GUI is anti-aliased/);
  assert.equal(m.HUD_CHECK.maxShare, 0.02);
});

test('s1068 zoom and cost: the crop lands on the edge; the cost is on (both windows) against off', wb, async () => {
  const m = await lib();
  const off = jagged(320, 180), on = smooth(320, 180);
  const box = m.zoomBox(off, on, { w: 80, h: 45 });
  assert.ok(box.y <= 30 + 320 * SLOPE && box.y + box.h >= 30, `the crop ${JSON.stringify(box)} covers the roof line`);
  const z = m.sideBySide(off, on, box, 4);
  assert.equal(z.width, 80 * 4 * 2 + 4);
  assert.equal(z.height, 45 * 4);
  const c = m.viewCost({ on1: { raf: Array(60).fill(20), gpuBusy: { render: 0.5 } }, off: { raf: Array(60).fill(19), gpuBusy: { render: 0.45 } }, on2: { raf: Array(60).fill(20), gpuBusy: { render: 0.5 } } });
  assert.equal(c.dP50, 1);
  assert.equal(c.gpuBusyOn, 0.5);
  assert.equal(c.dGpuMs, 1);
  const s = m.costSummary([{ tier: 'high', cost: c }, { tier: 'high', cost: { ...c, dP50: 3 } }, { tier: 'low', cost: c }, { tier: 'low', error: 'x' }]);
  assert.deepEqual(s.map((x: Any) => [x.tier, x.views, x.dP50]), [['high', 2, 1], ['low', 1, 1]]);
  const html = m.edgeAaSheet({ renderer: 'webgl2', rows: [{ tier: 'high', key: 'seyda-street', what: 'w', look: 'l', off: { steps: 2 }, on: { steps: 1 }, verdict: { drop: 0.5, reasons: [], gate: [] }, cost: c }], costs: s, hud: { ok: true, changedPx: 0, maskPx: 900 } });
  srcMatch(html, /<title>s1068 edge AA webgl2<\/title>/);
  srcMatch(html, /50% fewer/);
});

test('OT3-1300 (AA4): a fixed zoom per view (the tree line), and night, close-NPC and far-candle views on high and mid', wb, async () => {
  const m = await lib();
  const v = Object.fromEntries(m.edgeAaPlan().runs[0].views.map((x: Any) => [x.key, x]));
  assert.deepEqual(v['seyda-coast'].zoom, { fx: 0.73, fy: 0.24, w: 220, h: 180 });
  assert.equal(v['seyda-street'].zoom, null);
  const frame = { width: 1280, height: 720, data: new Uint8Array(0) };
  assert.deepEqual(m.fixedZoomBox(frame, v['seyda-coast'].zoom), { x: 934, y: 173, w: 220, h: 180 });
  assert.deepEqual(m.fixedZoomBox(frame, { fx: 0.99, fy: 0.99, w: 220, h: 180 }), { x: 1060, y: 540, w: 220, h: 180 }, 'clamped inside the frame');
  assert.equal(v['seyda-street-night'].hour, 23);
  assert.equal(v['seyda-street-night'].night, true);
  assert.equal(v['seyda-street'].hour, 12);
  assert.equal(v['seyda-npc-close'].npc.rec, 'fargoth');
  assert.equal(v['seyda-npc-close'].npc.distance, 150, '1.5 m');
  assert.equal(v['seyda-npc-close'].free, true);
  assert.equal(v['balmora-mages-night'].hour, 23);
  assert.equal(v['balmora-mages-night'].dim, true);
  assert.equal(v['balmora-mages-night'].interior.cell, 'Balmora, Guild of Mages');
  // The clock is rested once: the noon views come first, the 23:00 ones last.
  const hours = m.edgeAaPlan().runs[0].views.map((x: Any) => x.hour);
  assert.deepEqual(hours, [...hours].sort((a: number, b: number) => a - b));
  // Low takes none of the extras; mid takes all.
  assert.equal(m.edgeAaPlan({ tiers: ['mid'] }).runs[0].views.filter((x: Any) => x.extra).length, 3);
  assert.equal(m.edgeAaPlan({ tiers: ['low'] }).runs[0].views.filter((x: Any) => x.extra).length, 0);
});

test('s1068 scenario: toggles the pass live through pp:, checks the HUD with ToggleMenus, is a measurement, is documented', wb, () => {
  const dir = join(ROOT, 'wasm-build', 'mp-scenarios');
  assert.deepEqual(readdirSync(dir).filter((f) => /^s1068-/.test(f)), ['s1068-edge-aa.mjs'], 'one scenario with the id');
  const s = readFileSync(join(dir, 's1068-edge-aa.mjs'), 'utf8');
  srcMatch(s, /if \(!measuring\(\)\)/);
  srcMatch(s, /openPass\(ctx, \{ dir: 'edge-aa'/);
  srcMatch(s, /await toggle\(c, PP\.off\)/);
  srcMatch(s, /await toggle\(c, PP\.on\)/);
  srcMatch(s, /runLine\(ctx, c, 'fargoth', 'ToggleMenus'\)/);
  srcMatch(s, /edgeChange\(b\.img, a\.img, \{ back \}\)/, 'OT3-1283: still pixels only');
  srcMatch(s, /hudCheck\(\{ hudOn, hudOff, bareOn, bareOff, hudOff2, bareOff2 \}\)/, 'OT3-1289');
  srcMatch(s, /v\.sparse \? backSame/, 'OT3-1295');
  srcMatch(s, /v\.zoom \? fixedZoomBox/, 'OT3-1300');
  srcMatch(s, /&postaa=0/);
  srcMatch(s, /POST_NO_MODULE_RE/);
  srcMatch(read('wasm-build', 'mp-scenarios', 'JOURNEY.md'), /^\| s1068 \| s1068-edge-aa\.mjs \|/m);
  srcMatch(read('openmw', 'files', 'data', 'scripts', 'mp', 'pptoggle.lua'), /c\.op == 'off' then load\(c\.name\):disable\(\)/, 'the pp: hook s1068 drives');
});
