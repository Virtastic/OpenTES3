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
  assert.match(read('openmw', 'files', 'data', 'CMakeLists.txt'), /^\s*shaders\/edgeaa\.omwfx$/m, 'installed with the other techniques');
});

test('OT3-1068: the pass is one fragment pass on the finished picture, cheap and web-safe', engine, () => {
  const fx = readFileSync(UP, 'utf8');
  assert.match(fx, /^fragment main \{/m);
  assert.match(fx, /technique \{[\s\S]*passes = main;[\s\S]*\}/);
  assert.equal((fx.match(/^(fragment|vertex|compute)\s+\w+/gm) ?? []).length, 1, 'one pass, no extra targets');
  // GLSL ES 3.00 on the web: a technique asking for a higher glsl_version is skipped there
  // (dirtyTechniques: getGLSLVersion() > mGLSLVersion), so it must not ask.
  assert.doesNotMatch(fx, /^\s*glsl_version\s*=/m);
  assert.doesNotMatch(fx, /\b(hdr|pass_normals|pass_lights)\s*=\s*true/, 'no HDR targets, no normals (off on the web), no lights');
  assert.doesNotMatch(fx, /render_target|uniform_sampler|rt1\s*=/, 'no extra targets or lookup textures');
  assert.doesNotMatch(fx, /omw_GetDepth|omw_GetNormals|omw_GetLinearDepth|omw_SamplerDepth/, 'colour only: no depth');
  assert.match(fx, /textureLod\(omw_SamplerLastShader, uv, 0\.0\)/, 'reads the chain\'s output, level 0 (OT3-1498: FXC)');
  assert.match(fx, /vec4 centre = eaRead\(omw_TexCoord\);/);
  assert.match(fx, /omw\.rcpResolution/, 'one texel at the scene\'s render size (postprocessor.cpp setResolution: renderWidth/renderHeight)');
  // The work per pixel is bounded: an early out below the contrast threshold, a fixed search.
  assert.match(fx, /if \(range < max\(EA_ABS, lMax \* EA_REL\)\)\s*\{\s*omw_FragColor = centre;\s*return;/);
  assert.match(fx, /const int EA_STEPS = 10;/);
  assert.match(fx, /for \(int i = 1; i < EA_STEPS; \+\+i\)/);
  // Morrowind's textures stay sharp: the sub-pixel blend is capped at half.
  assert.match(fx, /const float EA_SUBPIX = 0\.5;/);
  assert.match(fx, /omw_FragColor = vec4\(eaRead\(uv\)\.rgb, centre\.a\);/, 'alpha kept');
  // Licence: written from the published algorithm, no NVIDIA source.
  assert.match(fx, /SPDX-License-Identifier: GPL-3\.0-or-later/);
  assert.match(fx, /no NVIDIA source is copied/);
  assert.doesNotMatch(fx, /FXAA_QUALITY__P|FxaaPixelShader|NVIDIA CORPORATION/, 'none of FXAA 3.11\'s own identifiers');
});

// ---- the engine ----------------------------------------------------------------------------

test('OT3-1068: [Post Processing] edge antialiasing exists and is on by default', engine, () => {
  assert.match(read('openmw', 'components', 'settings', 'categories', 'postprocessing.hpp'),
    /SettingValue<bool> mEdgeAntialiasing\{ mIndex, "Post Processing", "edge antialiasing" \};/);
  const cfg = read('openmw', 'files', 'settings-default.cfg');
  const sec = cfg.slice(cfg.indexOf('[Post Processing]'));
  assert.match(sec.slice(0, sec.indexOf('\n[', 1) > 0 ? sec.indexOf('\n[', 1) : undefined), /^edge antialiasing = true$/m);
});

test('OT3-1068: loadChain appends the pass after the user chain, internal, kept last, toggled live', engine, () => {
  const pp = read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp');
  const hpp = read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.hpp');
  assert.match(hpp, /static constexpr std::string_view sEdgeAntialiasingTechnique = "edgeaa";/);
  assert.match(hpp, /void setEdgeAntialiasing\(bool enabled\);/);
  const load = body(pp, 'void PostProcessor::loadChain()');
  const user = load.indexOf('Settings::postProcessing().mChain.get()');
  const aa = load.indexOf('if (Settings::postProcessing().mEdgeAntialiasing)');
  assert.ok(user > 0 && aa > user, 'after the user chain');
  assert.match(load, /std::erase\(mTechniques, edgeAA\);\s*mTechniques\.push_back\(std::move\(edgeAA\)\);/, 'once, last');
  assert.ok(load.indexOf('dirtyTechniques();') > aa, 'before the chain is built');
  assert.match(load, /\[pp\] edge antialiasing /, 'the line s1068 reads');
  // Internal: not in Lua's getChain or the HUD's list, never saved into 'chain'.
  assert.match(body(pp, 'std::shared_ptr<Fx::Technique> PostProcessor::edgeAntialiasingTechnique()'), /loadTechnique\(sEdgeAntialiasingTechnique\);\s*technique->setInternal\(true\);/);
  assert.match(body(pp, 'void PostProcessor::saveChain()'), /technique->getDynamic\(\) \|\| technique->getInternal\(\)/);
  // A technique the HUD or Lua enables goes before it.
  const en = body(pp, 'PostProcessor::Status PostProcessor::enableTechnique(');
  assert.match(en, /mTechniques\.back\(\)->getName\(\) == sEdgeAntialiasingTechnique[\s\S]*--pos;[\s\S]*mTechniques\.insert\(mTechniques\.begin\(\) \+ pos, technique\);/);
  const live = body(pp, 'void PostProcessor::setEdgeAntialiasing(bool enabled)');
  assert.match(live, /enableTechnique\(technique\)/);
  assert.match(live, /disableTechnique\(technique\)/);
  assert.match(read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'),
    /it->first == "Post Processing" && it->second == "edge antialiasing"\)\s*\{[\s\S]*?mPostProcessor->setEdgeAntialiasing\(Settings::postProcessing\(\)\.mEdgeAntialiasing\);/);
});

test('OT3-1068: the GUI is drawn outside the chain (the pass never blurs text), and the web scene is single-sample under post', engine, () => {
  const pp = read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp');
  assert.match(pp, /The GUI is drawn outside this chain at native canvas\s*\/\/ resolution/);
  assert.match(pp, /const int effectiveSamples = 1;|effectiveSamples = 1/);
});

test('OT3-1068: Options > Video > Detail has the checkbox, in both layout copies (link-openmw.sh refuses unsynced ones)', engine, () => {
  for (const p of [['openmw', 'files', 'data', 'mygui', 'openmw_settings_window.layout'], ['fsroot', 'resources', 'vfs', 'mygui', 'openmw_settings_window.layout']]) {
    if (!existsSync(join(ROOT, ...p))) continue;
    const l = read(...p);
    const at = l.indexOf('name="AntialiasingButton"');
    assert.ok(at > 0, p.join('/'));
    const box = l.slice(at, at + 2000);
    assert.match(box, /name="EdgeAntialiasingButton">\s*<UserString key="SettingCategory" value="Post Processing"\/>\s*<UserString key="SettingName" value="edge antialiasing"\/>\s*<UserString key="SettingType" value="CheckButton"\/>/);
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
    assert.equal(pp.get('chain'), 'adjustments', 'the user chain is unchanged (s1010 and the HUD see adjustments)');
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
  assert.doesNotMatch(frag, /@[a-zA-Z]+\b(?![^\n]*")/, 'no placeholder left');
  assert.match(frag, /omw_rcpResolution/);
  assert.doesNotMatch(frag, /\bomw\./);
  assert.match(frag, /#define OMW_HDR 0\n/);
  // The bridge's miss rule (osg_wgpu_bridge.cpp): any pass without a module drops the whole chain.
  assert.match(read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp'), /\[gpu\] post: an omwfx pass has no WGSL module: the scene is shown without post-processing/);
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
      const r = b.translate(entry, tools, work);
      assert.ok(r.wgsl, `${stage}: ${r.step}: ${String(r.error).slice(0, 600)}`);
      if (stage === 'frag') {
        assert.match(r.wgsl, /omw_SamplerLastShader/);
        assert.match(r.wgsl, /loop \{/, 'the edge search');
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

test('s1068 plan: six fixed views of Seyda Neen and Balmora, the first tier takes them all and the HUD check, the others their cost views', wb, async () => {
  const m = await lib();
  const p = m.edgeAaPlan();
  assert.deepEqual(p.runs.map((r: Any) => r.tier), ['high', 'mid', 'low']);
  assert.deepEqual(p.runs.map((r: Any) => r.hudCheck), [true, false, false]);
  assert.deepEqual(p.runs[0].views.map((v: Any) => v.key), ['seyda-street', 'seyda-shore', 'seyda-coast', 'balmora-rooftops', 'balmora-east-bank', 'balmora-street']);
  assert.deepEqual(p.runs[1].views.map((v: Any) => v.key), ['seyda-street', 'balmora-rooftops']);
  assert.deepEqual(p.regions, ['Bitter Coast Region', 'West Gash Region']);
  for (const v of p.runs[0].views) {
    assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.yaw) && Number.isFinite(v.pitch), v.key);
    assert.ok(v.look.length > 10 && v.ref, v.key);
  }
  // Contiguous per spot: a run snaps once per spot.
  const spots = p.runs[0].views.map((v: Any) => v.spot);
  assert.deepEqual(spots.filter((s: string, i: number) => i === 0 || s !== spots[i - 1]), [...new Set(spots)]);
  assert.deepEqual(m.edgeAaPlan({ tiers: ['low'], views: ['balmora-street'] }).runs.map((r: Any) => [r.tier, r.views.map((v: Any) => v.key)]), [['low', ['balmora-street']]]);
  assert.throws(() => m.edgeAaPlan({ tiers: ['ultra'] }), /not a tier/);
  assert.throws(() => m.edgeAaPlan({ views: ['vivec-canton'] }), /unknown view/);
  assert.throws(() => m.edgeAaPlan({ tiers: ['high', 'high'] }), /twice/);
  assert.equal(m.shotName('high', 'seyda-street', 'on'), 'high-seyda-street-on');
  assert.equal(m.PP_OFF, 'pp:off:edgeaa');
  assert.equal(m.PP_ON, 'pp:on:edgeaa');
  assert.ok(m.runMinutes(p.runs[0]) > m.runMinutes(p.runs[1]));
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
  assert.match(none.reasons[0], /did not change the frame/);
  // More steps on: a failure; a blur of flat texture: the gate.
  assert.match(m.viewVerdict({ off: b, on: a, change: ch }).reasons.join(';'), /more hard steps/);
  const tex = img(160, 90, (x, y) => 96 + ((x + y) % 2) * 16); // fine texture: a checker, no gradient across two pixels
  const blurred = img(160, 90, () => 104); // every pixel 8 levels off
  const tch = m.edgeChange(tex, blurred);
  assert.ok(tch.flatShare > 0.4);
  assert.match(m.viewVerdict({ off: a, on: b, change: tch }).gate.join(';'), /flat pixels changed/);
  assert.throws(() => m.edgeChange(jagged(10, 10), jagged(12, 10)), /size/);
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
  assert.match(bad.reason, /the GUI is anti-aliased/);
  const hidden = m.hudCheck({ hudOff: bareOff, hudOn: bareOn, bareOff, bareOn });
  assert.equal(hidden.ok, false);
  assert.match(hidden.reason, /HUD pixels found/);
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
  assert.match(html, /<title>s1068 edge AA webgl2<\/title>/);
  assert.match(html, /50% fewer/);
});

test('s1068 scenario: toggles the pass live through pp:, checks the HUD with ToggleMenus, is a measurement, is documented', wb, () => {
  const dir = join(ROOT, 'wasm-build', 'mp-scenarios');
  assert.deepEqual(readdirSync(dir).filter((f) => /^s1068-/.test(f)), ['s1068-edge-aa.mjs'], 'one scenario with the id');
  const s = readFileSync(join(dir, 's1068-edge-aa.mjs'), 'utf8');
  assert.match(s, /if \(!measuring\(\)\)/);
  assert.match(s, /openPass\(ctx, \{ dir: 'edge-aa'/);
  assert.match(s, /await toggle\(c, PP_OFF\)/);
  assert.match(s, /await toggle\(c, PP_ON\)/);
  assert.match(s, /runLine\(ctx, c, 'fargoth', 'ToggleMenus'\)/);
  assert.match(s, /&postaa=0/);
  assert.match(s, /POST_NO_MODULE_RE/);
  assert.match(read('wasm-build', 'mp-scenarios', 'JOURNEY.md'), /^\| s1068 \| s1068-edge-aa\.mjs \|/m);
  assert.match(read('openmw', 'files', 'data', 'scripts', 'mp', 'pptoggle.lua'), /c\.op == 'off' then load\(c\.name\):disable\(\)/, 'the pp: hook s1068 drives');
});
