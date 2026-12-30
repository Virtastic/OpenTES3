// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The WebGPU module acceptance scenarios (s1000 sky and weather OT3-249, s1001 water OT3-250,
// s1002 shadows OT3-251) without a browser: the pure half (wasm-build/webgpu-accept-sky.mjs) -- the
// bake test, the frame sampler run against a fake page, the pairing of the two renderer passes,
// the log census, the band stats and the sheet; per ticket the plan, the log patterns pinned to
// the lines the C++ really prints, and the verdicts -- and that the scenarios and their shared
// browser half (_webgpuab.mjs) wire them. Skips when wasm-build/ is absent (the server image).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const SC = join(WB, 'mp-scenarios');
const LIB = join(WB, 'webgpu-accept-sky.mjs');
const opts = existsSync(LIB) && existsSync(join(SC, '_webgpuab.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(LIB);
const read = (p: string) => readFileSync(p, 'utf8');
const scenario = (id: string) => {
  const f = readdirSync(SC).find((n) => n.split('-')[0] === id);
  assert.ok(f, `a scenario file ${id}-*.mjs`);
  return { file: f as string, text: read(join(SC, f as string)) };
};
const img = (w: number, h: number, px: (x: number, y: number) => [number, number, number]) => {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = px(x, y); data.set([r, g, b, 255], (y * w + x) * 4); }
  return { width: w, height: h, data };
};

test('OT3-249..251: a WebGPU bake is told from a default one by its loader, never guessed', opts, async () => {
  const { isWebgpuBake } = await lib();
  assert.equal(isWebgpuBake('...{"filename":"/resources/shaders/wgsl/out/abc.vert.wgsl","start":0}...'), true);
  assert.equal(isWebgpuBake('...{"filename":"/gamedata/Morrowind.esm"}...'), false);
  assert.equal(isWebgpuBake(''), null);
  assert.equal(isWebgpuBake(undefined), null);
  // The path link-openmw.sh preloads the WG5 modules at (only under OMW_WEBGPU=1).
  srcMatch(read(join(WB, 'link-openmw.sh')), /dst=\/resources\/shaders\/wgsl;/);
});

test('OT3-249..251: the frame sampler counts rAF ticks and the frames the engine presented over the same window', opts, async () => {
  const { sampleExpr } = await lib();
  let t = 1000, frames = 50;
  const page: Any = {
    performance: { now: () => t },
    requestAnimationFrame: (cb: (x: number) => void) => setImmediate(() => { t += 16; frames += 1; cb(t); }),
    window: { Module: { _omw_webgpu_frames: () => frames, _omw_webgpu_state: () => 2 }, __frameMs: 15.5 },
  };
  page.window.window = page.window;
  const out = JSON.parse(await vm.runInNewContext(sampleExpr(160), { ...page, setImmediate, JSON }));
  assert.ok(out.d.length >= 9 && out.d.every((x: number) => x === 16), `rAF deltas ${JSON.stringify(out.d)}`);
  assert.equal(out.presented, out.d.length + 1, 'one presented frame a tick');
  assert.equal(out.state, 2);
  assert.equal(out.engineMs, 15.5);
  // A WebGL2 engine (no WebGPU exports): presented/state null, not 0 (dropVerdict reads null as "no count").
  const gl = { ...page, window: { __frameMs: 10 } };
  (gl.window as Any).window = gl.window;
  const o2 = JSON.parse(await vm.runInNewContext(sampleExpr(50), { ...gl, setImmediate, JSON }));
  assert.equal(o2.presented, null);
  assert.equal(o2.state, null);
});

test('OT3-249..251: the two passes pair only on one engine, in the plan order, shot by shot', opts, async () => {
  const { pairPasses } = await lib();
  const gl = { renderer: 'webgl2', engine: 'e1', views: [{ name: 'a', file: 'webgl2-a.png' }, { name: 'b', file: 'webgl2-b.png' }, { name: 'c' }] };
  const gpu = { renderer: 'webgpu', engine: 'e1', views: [{ name: 'b', file: 'webgpu-b.png' }, { name: 'a', file: 'webgpu-a.png' }, { name: 'c', file: 'webgpu-c.png' }] };
  assert.deepEqual(pairPasses(gl, gpu).pairs.map((p: Any) => p.view), ['a', 'b'], 'c has no webgl2 file: no pair');
  assert.deepEqual(pairPasses(gl, gpu, ['b', 'a']).pairs.map((p: Any) => p.view), ['b', 'a']);
  assert.deepEqual(pairPasses(gl, gpu, ['a']).pairs[0], { view: 'a', webgl2: 'webgl2-a.png', webgpu: 'webgpu-a.png' });
  srcMatch(pairPasses(gl, { ...gpu, engine: 'e2' }).reason, /different engines/);
  srcMatch(pairPasses(null, gpu).reason, /no webgl2 pass/);
  srcMatch(pairPasses(gl, { ...gpu, renderer: 'webgl2' }).reason, /manifests name/);
  srcMatch(pairPasses(gl, gpu, ['zz']).reason, /no view was shot on both/);
});

test('OT3-249..251: the log census lists distinct lines per spec and names what is missing', opts, async () => {
  const { lineCensus } = await lib();
  const c = lineCensus([' [gpu] x 1', '[gpu] x 1', '[gpu] y'], [{ name: 'x', re: /\[gpu\] x/ }, { name: 'z', re: /\[gpu\] z/ }]);
  assert.deepEqual(c.found.x, ['[gpu] x 1']);
  assert.deepEqual(c.missing, ['z']);
});

test('OT3-249..251: a cropped band is drawn unless black, white or one flat fill; the sheet escapes and keeps the notes', opts, async () => {
  const { cropImage, bandStats, acceptSheet } = await lib();
  const sky = img(100, 50, (x, y) => [60 + y, 90 + y, 160 + Math.floor(x / 10)]);
  const top = cropImage(sky, { x0: 0, x1: 1, y0: 0, y1: 0.2 });
  assert.equal(top.width, 100);
  assert.equal(top.height, 10);
  assert.equal(top.data[0], 60, 'the crop starts at the top-left');
  assert.equal(bandStats(top).drawn, true, 'a gradient sky is drawn');
  assert.equal(bandStats(img(40, 10, () => [0, 0, 0])).drawn, false, 'black');
  assert.equal(bandStats(img(40, 10, () => [255, 255, 255])).drawn, false, 'white');
  assert.equal(bandStats(img(40, 10, () => [30, 40, 50])).drawn, false, 'the page clear colour, one value everywhere');
  assert.throws(() => cropImage(sky, { x0: 0.5, x1: 0.5, y0: 0, y1: 1 }), /empty region/);
  const html = acceptSheet([{ view: 'noon-<x>', what: 'w', webgl2: 'a.png', webgpu: 'b.png', diff: 'd.png', ssim: 0.9, diffShare: 0.05, gl: { p50: 16 }, gpu: { p50: 20 }, notes: ['webgpu: n&1'] }],
    { title: 's1000', intro: 'i' });
  srcMatch(html, /noon-&lt;x&gt;/);
  srcMatch(html, /webgpu: n&amp;1/);
  srcNoMatch(html, /outside s989/);
  srcMatch(acceptSheet([{ view: 'v', webgl2: 'a', webgpu: 'b', ssim: 0.5, diffShare: 0.3 }], { title: 't' }), /outside s989's provisional thresholds/);
});

// ---- OT3-249 (WG7) ----------------------------------------------------------------------------

test('OT3-249: s1000 shoots dawn, noon, night, rain and ash (and thunder), the transitions and chargen, from fixed cameras', opts, async () => {
  const { SKY_STATES, SKY_VIEWS, SKY_WEATHER, SKY_SPOT, skyPlan, skyShots, CHARGEN } = await lib();
  const names = SKY_STATES.map((s: Any) => s.name);
  for (const want of ['dawn', 'noon', 'night', 'rain', 'ash']) assert.ok(names.includes(want), `state ${want}`);
  const byName = Object.fromEntries(SKY_STATES.map((s: Any) => [s.name, s]));
  assert.ok(byName.dawn.hour >= 5 && byName.dawn.hour <= 7, 'dawn is at sunrise');
  assert.equal(byName.noon.hour, 12);
  assert.ok(byName.night.hour >= 21 && byName.night.night === true, 'night is night, allowed darker');
  assert.equal(SKY_WEATHER[byName.rain.weather], 4);
  assert.equal(SKY_WEATHER[byName.ash.weather], 6);
  assert.equal(SKY_WEATHER[byName.thunder.weather], 5, 'thunder: the lightning flashes');
  for (const s of SKY_STATES) {
    for (const v of s.views) assert.ok(SKY_VIEWS[v], `${s.name}: view ${v}`);
    if (s.weather !== 'clear') assert.ok(s.particles, `${s.name}: precipitation is judged on WebGPU`);
  }
  assert.ok(byName.rain.capture && byName.ash.capture, 'the shaderlog keys are read in rain and in ash');
  assert.ok(byName.rain.transition && byName.ash.transition, 'a transition shot into rain and into ash');
  for (const v of Object.values(SKY_VIEWS) as Any[]) {
    assert.ok(Number.isFinite(v.yaw) && Number.isFinite(v.pitch) && v.what.length > 20);
    assert.ok(v.pitch >= -20, 'every view keeps the horizon in frame (a dark sky alone is not a scene)');
  }
  assert.equal(`${Math.floor(SKY_SPOT.x / 8192)},${Math.floor(SKY_SPOT.y / 8192)}`, '-2,-9', 'the Seyda Neen start');
  const shots = skyShots(skyPlan());
  assert.equal(new Set(shots).size, shots.length, 'shot names are unique');
  assert.deepEqual(shots.slice(-2), ['chargen-deck', 'chargen-race']);
  assert.ok(shots.includes('rain-street-turning') && shots.includes('night-east-up'));
  assert.deepEqual(skyPlan(['ash', 'rain']).map((s: Any) => s.name), ['rain', 'ash'], 'a selection keeps the plan order');
  assert.throws(() => skyPlan(['dusk']), /unknown sky state "dusk"/);
  // Clear first, then the weathers: the clock only moves forward (rest:), weather overrides stack.
  assert.deepEqual(names.slice(0, 3), ['dawn', 'noon', 'night']);
  assert.equal(`${Math.floor(CHARGEN.deck.x / 8192)},${Math.floor(CHARGEN.deck.y / 8192)}`, CHARGEN.deckCell);
});

test('OT3-249: the weather keys are exactly permutations.mjs\'s inferred weather particles, and the check fails on a miss or none', opts, async () => {
  const { isWeatherKey, weatherKeyCheck } = await lib();
  const P: Any = await import(join(WB, 'webgpu', 'permutations.mjs'));
  const perms = P.permutations();
  const keyOf = ([t, d]: Any) => P.permutationKey(t, d);
  const weather = perms.filter((p: Any) => /^objects weather particle/.test(p[2])).map(keyOf);
  assert.equal(weather.length, 16, 'eight weather materials (rain and snow also as ?shelter=1 draws them, rain with ?rainlamps=1 in both), a vertex and a fragment key each');
  for (const k of weather) assert.ok(isWeatherKey(k), k);
  for (const p of perms.filter((x: Any) => /^objects (particle|diffuse$|simple lighting)/.test(x[2]))) assert.equal(isWeatherKey(keyOf(p)), false, p[2]);
  // The 2026-11-24 capture's particles (NIF effects, no simpleLighting) are not weather keys.
  for (const k of P.readCapturedKeys().filter((x: string) => x.includes('particle=1'))) assert.equal(isWeatherKey(k), false);
  const known = perms.map(keyOf);
  const rain = weather.find((k: string) => k.includes('softParticles=0') && k.includes('particleOcclusion=0') && k.startsWith('compatibility/objects.vert'));
  assert.ok(rain, 'the rain key (no soft effect)');
  assert.deepEqual(weatherKeyCheck([rain, rain, 'compatibility/sky.vert|x=1'], known), { weather: [rain], earlier: 0, missing: [], ok: true });
  const odd = rain.replace('alphaFunc=519', 'alphaFunc=516');
  const miss = weatherKeyCheck([odd], known);
  assert.equal(miss.ok, false);
  assert.deepEqual(miss.missing, [odd]);
  assert.equal(weatherKeyCheck(['compatibility/sky.vert|x=1'], known).ok, false, 'no weather key at all: unconfirmed');
  // OT3-1029 (round 10): the ash storm's NIF effect as the engine recorded it on 0b1ef2a7 (both
  // renderers): soft and blended, but no disableNormals: the web never has the normals target
  // (permutations.mjs webSupportsNormalsRT). 'weather particle' now expands to it. OT3-1170: every
  // ShaderVisitor key carries glowMap=0|glowMapUV=0 since the enchantment glow got its own slot;
  // OT3-1242: and normalMapFollowsDiffuse / specularMapFollowsDiffuse.
  const ash = 'compatibility/objects.frag|additiveBlending=0|adjustCoverage=0|alphaFunc=519|alphaToCoverage=0|bumpMap=0|bumpMapUV=0|darkMap=0|darkMapUV=0'
    + '|decalMap=0|decalMapUV=0|detailMap=0|detailMapUV=0|diffuseMap=1|diffuseMapUV=0|diffuseParallax=0|emissiveMap=0|emissiveMapUV=0|envMap=0|envMapUV=0'
    + '|forcePPL=0|glossMap=0|glossMapUV=0|glowMap=0|glowMapUV=0|normalMap=0|normalMapFollowsDiffuse=0|normalMapUV=0|numViews=1|parallax=0|particle=1|particleOcclusion=0|reconstructNormalZ=0'
    + '|simpleLighting=1|softParticles=1|specularMap=0|specularMapFollowsDiffuse=0|specularMapUV=0|useOVR_multiview=0';
  assert.ok(known.includes(ash), 'the ash storm\'s fragment key');
  assert.ok(known.includes(ash.replace('objects.frag', 'objects.vert')), 'the ash storm\'s vertex key');
  assert.deepEqual(weatherKeyCheck([ash], known, { want: { softParticles: '1' } }), { weather: [ash], earlier: 0, missing: [], ok: true });
  // A key compiled before the state (the page booted under that weather) is recorded once, then:
  // with none of its own, the state's earlier keys count; only its own particles' keys (want).
  const early = weatherKeyCheck(['compatibility/sky.vert|x=1'], known, { earlier: [rain, ash], want: { softParticles: '0' } });
  assert.deepEqual(early, { weather: [rain], earlier: 1, missing: [], ok: true });
  assert.equal(weatherKeyCheck([], known, { earlier: [rain], want: { softParticles: '1' } }).ok, false, 'the rain never stands in for the ash');
  assert.deepEqual(weatherKeyCheck([rain], known, { earlier: [ash] }).earlier, 0, 'a state\'s own keys first');
  // The engine records keys in its define map's (sorted) order: permutationKey's order.
  srcMatch(read(join(ROOT, 'openmw', 'components', 'shader', 'shadermanager.cpp')), /globalThis\.__omwShaderKeys = list;/);
});

test('OT3-249: the particle verdict reads the lines wgpu_scene.cpp prints', opts, async () => {
  const { WGSL_MISS_RE, RING_CHAIN_RE, RING_GROWN_RE, particleVerdict, flashSeries } = await lib();
  const scene = read(join(WB, 'webgpu', 'wgpu_scene.cpp'));
  srcMatch(scene, /"\[gpu\] wgsl miss: " \+ (?:s\.)?templateName \+ " " \+ (?:s\.)?hash16/); // OT3-983 logs from local copies
  srcMatch(scene, /"\[gpu\] %s ring full: chained buffer %llu/);
  srcMatch(scene, /"\[gpu\] %s ring grown to %llu bytes/);
  srcMatch(scene, /"vertex", "omw-vertex-ring"/, 'the vertex ring is named "vertex"');
  const miss = '[gpu] wgsl miss: compatibility/objects.vert 0123456789abcdef';
  const chain = '[gpu] vertex ring full: chained buffer 1 (8388608 bytes, 12582912 in all) mid-frame after warm-up';
  assert.ok(WGSL_MISS_RE.test(miss) && RING_CHAIN_RE.test(chain) && RING_GROWN_RE.test('[gpu] vertex ring grown to 16777216 bytes (one buffer)'));
  assert.equal(particleVerdict(['[gpu] frame 600: draws=1 skipped=0']).ok, true);
  const bad = particleVerdict([miss, miss, chain, '[gpu] wgsl miss: compatibility/sky.frag 00']);
  assert.equal(bad.ok, false);
  assert.equal(bad.misses.length, 1, 'distinct objects misses only (a sky miss is not a particle)');
  assert.equal(bad.chains, 1);
  assert.equal(bad.problems.length, 2);
  assert.equal(particleVerdict(['[gpu] uniform ring full: chained buffer 1 (x) mid-frame']).ok, true, 'the uniform ring is not the particles');
  assert.deepEqual(flashSeries([10, 40.5, 12]), { n: 3, min: 10, max: 40.5, spread: 30.5 });
  assert.deepEqual(flashSeries([]), { n: 0, min: null, max: null, spread: null });
});

test('OT3-249: s1000 wires the plan: the WebGPU-bake skip, ?shaderlog=1, the key and particle checks, chargen through the hatch and the race window', opts, async () => {
  const { text, file } = scenario('s1000');
  assert.equal(file, 's1000-webgpu-sky-weather.mjs');
  srcMatch(text, /webgpuBakeHere\(\) === false\) \{ ctx\.log\('SKIP/);
  srcMatch(text, /launchClient\('sky', '&shaderlog=1'/);
  srcMatch(text, /weatherKeyCheck\(fresh, known, \{ earlier: all\.slice\(0, keys0\), want: st\.weatherKey \}\)/);
  srcMatch(text, /readCapturedKeys\(\)\.map\(keyAtHead\)/, 'the corpus at head, as permutations.mjs expands it');
  srcMatch(text, /particleVerdict\(pass\.gpuSince\(a, gmark\)\)/);
  srcMatch(text, /if \(st\.particles && pass\.mode\)/, 'the particle verdict is the WebGPU pass\'s');
  srcMatch(text, /newGame: true/);
  srcMatch(text, /n\.cmd\('door:enter'\)/);
  srcMatch(text, /n\.cmd\(`ui:\$\{CHARGEN\.raceMode\}`\)/);
  srcMatch(text, /bandStats\(cropImage\(img, CHARGEN\.skyBand\)\)/);
  srcMatch(text, /pass\.finish\(skyShots\(PLAN/);
  srcMatch(text, /HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s1000"/);
  // The hooks it leans on exist: ui:<Mode> adds the mode, the race window's mirror name, and MP's
  // menus do not pause (what the scenario says about chargen).
  const player = read(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua'));
  srcMatch(player, /cmd:match\('\^ui:\(%a\+\)\$'\)/);
  srcMatch(player, /I\.UI\.setPauseOnMode\(mode, false\)/);
  srcMatch(read(join(SC, '_dayone.mjs')), /ChargenRace/);
  srcMatch(read(join(SC, 'JOURNEY.md')), /\| s1000 \| s1000-webgpu-sky-weather\.mjs \|/);
});

test('OT3-249..251: the shared browser half judges every shot and each client the way s992 does', opts, async () => {
  const t = read(join(SC, '_webgpuab.mjs'));
  srcMatch(t, /const dimRule = night \|\| dim;/);
  srcMatch(t, /if \(!isScene\(stats, \{ night: dimRule(?:, sparse)? \}\)\) failures\.push/);
  srcMatch(t, /dropVerdict\(\{ ticks, presented: s\.presented, state: s\.state \}, maxDrop\)/);
  srcMatch(t, /gpuFaults\(gpuLines\(c\)\)/);
  srcMatch(t, /rendererVerdict\(mode, d, \{ vendor: requiredVendor\(\) \}\)/);
  srcMatch(t, /if \(mode\) assert\.equal\(r\.chosen, 'webgpu'/);
  srcMatch(t, /pairPasses\(gl, gpu, names\)/);
  srcMatch(t, /f\.startsWith\(`\$\{renderer\}-`\)/, 'a pass clears only its own old files and the sheet');
});

// The shots webgpu-b7c6786's s1000/s1001 failed as "not a rendered scene" (image-diff.mjs
// sceneStats of the PNGs in logs/wg-b7c67860-evidence): real frames on both renderers -- dawn, the
// storms, the ripples, the flooded cabin -- that the day rule (> 200 colours, < 50% in one 4-bit
// bucket) cannot tell from a void.
const B7C_DIM: Record<string, { colours: number; dominant: number; fineDominant: number; meanLum: number }> = {
  'webgl2 dawn-east-up': { colours: 190, dominant: 0.4727, fineDominant: 0.299, meanLum: 26.5 },
  'webgl2 dawn-street': { colours: 191, dominant: 0.5756, fineDominant: 0.2931, meanLum: 17.6 },
  'webgpu dawn-street': { colours: 192, dominant: 0.5812, fineDominant: 0.2966, meanLum: 17.2 },
  'webgl2 rain-south-up': { colours: 197, dominant: 0.2956, fineDominant: 0.1278, meanLum: 29.1 },
  'webgpu ash-south-up': { colours: 190, dominant: 0.3478, fineDominant: 0.1697, meanLum: 25.7 },
  'webgl2 ripples': { colours: 226, dominant: 0.5148, fineDominant: 0.1772, meanLum: 59 },
  'webgl2 cabin': { colours: 171, dominant: 0.5321, fineDominant: 0.2135, meanLum: 21.1 },
  'webgl2 cabin-down': { colours: 166, dominant: 0.8612, fineDominant: 0.3454, meanLum: 22.3 },
  'webgpu cabin': { colours: 168, dominant: 0.4982, fineDominant: 0.2366, meanLum: 20.4 },
  'webgpu cabin-down': { colours: 170, dominant: 0.6617, fineDominant: 0.4237, meanLum: 20.2 },
};

test('OT3-249/250: dawn, the storms, the ripples and the cabin are judged dim; a black, white or flat frame still fails', opts, async () => {
  const { SKY_STATES, WATER_VIEWS } = await lib();
  const { isScene } = await import(join(WB, 'webgpu-walk.mjs')) as Any;
  const { sceneStats } = await import(join(WB, 'image-diff.mjs')) as Any;
  for (const [name, st] of Object.entries(B7C_DIM)) {
    assert.equal(isScene(st), false, `${name}: the day rule failed it on webgpu-b7c6786`);
    assert.equal(isScene(st, { night: true }), true, `${name}: a real dim frame passes the dim rule`);
  }
  const by = (n: string) => SKY_STATES.find((s: Any) => s.name === n);
  for (const n of ['dawn', 'rain', 'thunder', 'ash']) assert.equal(by(n).dim, true, `${n} is judged dim`);
  assert.ok(by('night').night, 'the night keeps its night rule');
  assert.ok(!by('noon').dim && !by('noon').night, 'noon in Clear keeps the strict day rule');
  const wv = (n: string) => WATER_VIEWS.find((v: Any) => v.name === n);
  for (const n of ['ripples', 'cabin', 'cabin-down']) assert.equal(wv(n).dim, true, `${n} is judged dim`);
  for (const n of ['bay', 'shore', 'dock']) assert.ok(!wv(n).dim, `${n} keeps the day rule`);
  // Frames the engine never drew: never a scene under the dim rule either.
  const W = 320, H = 180;
  const frame = (fill: (x: number, y: number) => [number, number, number]) => {
    const data = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [r, g, b] = fill(x, y); const o = (y * W + x) * 4; data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255; }
    return { width: W, height: H, data };
  };
  // The HUD drawn over a black frame: bars and a compass box, many colours in a corner.
  const hud = (x: number, y: number): [number, number, number] | null => (x < 60 && y > 140) || (x > 280 && y > 150) ? [(x * 37) % 256, (y * 53) % 256, ((x + y) * 29) % 256] : null;
  const black = sceneStats(frame((x, y) => hud(x, y) ?? [0, 0, 0]));
  const fog = sceneStats(frame((x, y) => hud(x, y) ?? [97, 104, 115]));
  const white = sceneStats(frame(() => [255, 255, 255]));
  assert.ok(black.colours > 150, `the HUD gives the black frame colours (${black.colours})`);
  for (const [n, st] of [['black + HUD', black], ['one fog colour + HUD', fog], ['white', white]] as const) assert.equal(isScene(st, { night: true }), false, `${n}: ${JSON.stringify(st)}`);
});

test('OT3-249: a forced weather counts only once the engine draws it with no transition left', opts, async () => {
  const { skyArrived, SKY_WEATHER, SKY_ARRIVE_S } = await lib();
  const ash = SKY_WEATHER.ash, J = JSON.stringify;
  assert.deepEqual(skyArrived(undefined, ash).mirror, false, 'an engine without the mirror says so');
  srcMatch(skyArrived(null, ash).reason, /rebake/);
  assert.deepEqual([skyArrived('', ash).arrived, skyArrived('', ash).reason], [false, 'no sky here (indoors)']);
  assert.equal(skyArrived('{oops', ash).arrived, false);
  // webgpu-b7c6786: the thunderstorm held, the ash storm queued behind a transition that never
  // ended (OT3-1009: Transition_Delta 0) -- a fixed 75 s wait shot it as "ash".
  const stuck = skyArrived(J({ current: 5, next: 6, transition: 1 }), ash);
  assert.equal(stuck.arrived, false);
  srcMatch(stuck.reason, /draws thunder, turning to ash \(transition 1\), not ash/);
  assert.equal(skyArrived(J({ current: 6, next: 6, transition: 0 }), ash).arrived, true, 'next == current is no transition');
  assert.equal(skyArrived(J({ current: 6 }), ash).arrived, true);
  srcMatch(skyArrived(J({ current: 4 }), SKY_WEATHER.clear).reason, /draws rain, not clear/);
  assert.ok(SKY_ARRIVE_S >= 2 * (1 / 0.015) + 30, 'a running 67 s transition and the queued one after it fit the wait');
});

test('OT3-249: the chargen leg waits for the prison ship by the mirror\'s lower-case interior key', opts, async () => {
  const { CHARGEN } = await lib();
  assert.equal(CHARGEN.shipKey, CHARGEN.ship.toLowerCase());
  const shared = read(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'shared.lua'));
  srcMatch(shared, /return string\.lower\(cell\.name\)/, 'shared.cellKeyOf lower-cases an interior');
  srcMatch(read(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'global.lua')), /local key = shared\.cellKeyOf\(player\.cell\)[\s\S]{0,700}mp\.set\('cell', tostring\(key\)\)/,
    'the page cell mirror is cellKeyOf');
  const { text } = scenario('s1000');
  srcMatch(text, /toLowerCase\(\) === \$\{JSON\.stringify\(CHARGEN\.shipKey\)\}/);
  srcNoMatch(text, /=== \$\{JSON\.stringify\(CHARGEN\.ship\)\}/, 'never the record name: it is never the mirror');
});

test('OT3-249/250: s1000 and s1001 wait for the sky they forced and judge the dim views dim', opts, async () => {
  const { SKY_VIEWS, SKY_STATES } = await lib();
  assert.equal(SKY_VIEWS['south-up'], undefined, 'no view into the porch beside the spawn');
  for (const s of SKY_STATES) for (const v of [...s.views, s.flashes].filter(Boolean)) assert.ok(SKY_VIEWS[v], `${s.name}: ${v}`);
  const ab = read(join(SC, '_webgpuab.mjs'));
  srcMatch(ab, /export async function awaitSky\(ctx, c, want/);
  srcMatch(ab, /window\.omw\.state\.skyWeather/);
  const s1000 = scenario('s1000').text;
  srcMatch(s1000, /const sky = await awaitSky\(ctx, a, want, \{ timeoutS: ARRIVE_S \}\)/);
  srcMatch(s1000, /before\.mirror && !before\.arrived/, 'a state forces its weather again when a rest re-rolled it');
  srcMatch(s1000, /failures\.push\(`\$\{st\.name\}: the sky never became/);
  srcMatch(s1000, /\{ night: st\.night, dim: st\.dim, still: st\.still \}/);
  srcMatch(s1000, /awaitSky\(ctx, n, SKY_WEATHER\.clear/, 'the chargen deck waits for its Clear too');
  const s1001 = scenario('s1001').text;
  srcMatch(s1001, /awaitSky\(ctx, a, SKY_WEATHER\.clear, \{ timeoutS: ARRIVE_S \}\)/);
  srcMatch(s1001, /dim: v\.dim, still: v\.still, settle: false/);
  srcMatch(s1001, /\{ what: v\.what, dim: v\.dim, still: v\.still \}/);
  const world = read(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'world.lua'));
  srcMatch(world, /mp\.set\('skyWeather', sky\)/, 'world.lua mirrors the drawn sky');
});

// ---- OT3-250 (WG8) ----------------------------------------------------------------------------

// The few Morrowind.esm records the water plan is read from (when the retail data is here): a
// CELL's water height by name (WHGT, or the older INTV), a LAND's height at a world point (VHGT: 65x65 deltas, 128 u apart).
function esmLookup(path: string) {
  const buf = readFileSync(path);
  const cells = new Map<string, { flags: number; water: number | null }>();
  const lands = new Map<string, Buffer>();
  for (let off = 0; off < buf.length;) {
    const type = buf.toString('latin1', off, off + 4), size = buf.readUInt32LE(off + 4);
    const body = buf.subarray(off + 16, off + 16 + size);
    off += 16 + size;
    if (type !== 'CELL' && type !== 'LAND') continue;
    let name = '', flags = 0, water: number | null = null, intv: number[] | null = null, vhgt: Buffer | null = null;
    for (let o = 0; o < body.length;) {
      const n = body.toString('latin1', o, o + 4), s = body.readUInt32LE(o + 4), d = body.subarray(o + 8, o + 8 + s);
      o += 8 + s;
      if (n === 'FRMR') break; // the cell's own subrecords come before its references
      if (type === 'CELL' && n === 'NAME' && !name) name = d.toString('latin1').replace(/\0.*$/s, '');
      if (type === 'CELL' && n === 'DATA') flags = d.readInt32LE(0);
      if (type === 'CELL' && n === 'WHGT') water = d.readFloatLE(0);
      if (type === 'CELL' && n === 'INTV') water = d.readInt32LE(0); // the older form of the water height
      if (type === 'LAND' && n === 'INTV') intv = [d.readInt32LE(0), d.readInt32LE(4)];
      if (type === 'LAND' && n === 'VHGT') vhgt = d;
    }
    if (type === 'CELL' && name) cells.set(name, { flags, water });
    if (type === 'LAND' && intv && vhgt) lands.set(`${intv[0]},${intv[1]}`, vhgt);
  }
  const heightAt = (x: number, y: number) => {
    const gx = Math.floor(x / 8192), gy = Math.floor(y / 8192), v = lands.get(`${gx},${gy}`);
    if (!v) return null;
    const lx = Math.round((x - gx * 8192) / 128), ly = Math.round((y - gy * 8192) / 128);
    let base = v.readFloatLE(0), h = 0;
    for (let r = 0; r <= ly; r++) { base += v.readInt8(4 + r * 65); h = base; if (r === ly) for (let q = 1; q <= lx; q++) h += v.readInt8(4 + r * 65 + q); }
    return h * 8;
  };
  return { cells, heightAt };
}

test('OT3-250: s1001 stands at the Seyda Neen docks knee-deep and in a flooded interior, each view a fixed camera', opts, async () => {
  const { WATER_SPOTS, WATER_VIEWS, WATER_INTERIOR, WATER_SHIP } = await lib();
  const names = WATER_VIEWS.map((v: Any) => v.name);
  assert.equal(new Set(names).size, names.length);
  for (const want of ['bay', 'shore', 'dock', 'ripples', 'cabin', 'cabin-down']) assert.ok(names.includes(want), want);
  const cellOfXY = (p: Any) => `${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`;
  assert.equal(cellOfXY(WATER_SPOTS.spawn), '-2,-9');
  assert.equal(cellOfXY(WATER_SPOTS.wade), '-2,-9', 'the docks are Seyda Neen\'s, Fargoth in range for the jump');
  for (const v of WATER_VIEWS) {
    assert.ok(Number.isFinite(v.yaw) && Number.isFinite(v.pitch) && v.what.length > 20, v.name);
    assert.ok(v.interior || WATER_SPOTS[v.spot], `${v.name}: a spot`);
  }
  assert.ok(WATER_VIEWS.findIndex((v: Any) => v.interior) > names.indexOf('ripples'), 'the interior comes last (the jump leaves the docks)');
  const dock = WATER_VIEWS.find((v: Any) => v.name === 'dock');
  assert.ok(Math.abs(dock.yaw - 106.65) < 0.01, `the dock view faces the ship (${dock.yaw})`);
  assert.ok(WATER_VIEWS.find((v: Any) => v.name === 'ripples').ripples);
  assert.ok(WATER_INTERIOR.at.z > WATER_INTERIOR.waterLevel && WATER_INTERIOR.at.z - WATER_INTERIOR.waterLevel < 16, 'the arrival is at the cabin\'s surface');
  // OT3-1029 (round 10): the cabin views face the furniture (south of the arrival, under the
  // lantern), not the hull wall east of it (yaw 92 on 0b1ef2a7: 137 colours on both renderers).
  const { WATER_CABIN_LOOK } = await lib();
  const cabinYaw = (Math.atan2(WATER_CABIN_LOOK.x - WATER_INTERIOR.at.x, WATER_CABIN_LOOK.y - WATER_INTERIOR.at.y) * 180) / Math.PI;
  for (const v of WATER_VIEWS.filter((x: Any) => x.interior)) {
    assert.ok(Math.abs(v.yaw - cabinYaw) < 0.01, `${v.name} faces the furniture (${v.yaw} vs ${cabinYaw})`);
    assert.ok(v.yaw > 150 && v.yaw < 190, `${v.name}: south, not east (${v.yaw})`);
    assert.ok(v.pitch > 0 && v.pitch < 40, `${v.name}: down at the water and the furniture under it`);
  }
  const d = Math.hypot(WATER_CABIN_LOOK.x - WATER_INTERIOR.at.x, WATER_CABIN_LOOK.y - WATER_INTERIOR.at.y);
  assert.ok(d > 120 && d < 300, `the furniture across the cabin (${Math.round(d)} u)`);
  assert.ok(Math.hypot(WATER_SHIP.x - WATER_SPOTS.wade.x, WATER_SHIP.y - WATER_SPOTS.wade.y) < 2000);
  const esm = join(process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata'), 'Morrowind.esm');
  if (!existsSync(esm)) return; // the records below are read from the retail data when it is here
  const { cells, heightAt } = esmLookup(esm);
  const cabin = cells.get(WATER_INTERIOR.cell);
  assert.ok(cabin, `${WATER_INTERIOR.cell} is a cell`);
  assert.equal(cabin.flags & 3, 3, 'an interior with water');
  assert.equal(cabin.water, WATER_INTERIOR.waterLevel);
  const bed = heightAt(WATER_SPOTS.wade.x, WATER_SPOTS.wade.y) as number;
  assert.ok(bed < -10 && bed > -64, `knee-deep at the wade spot: the seabed at ${bed} under the water at 0`);
  assert.ok((heightAt(WATER_SPOTS.spawn.x, WATER_SPOTS.spawn.y) as number) > 0, 'the spawn is on land');
});

test('OT3-250: the clip-plane and ripple verdicts read the lines the engine prints, and follow the device\'s features', opts, async () => {
  const { FEATURES_RE, CLIP_RE, RIPPLES_RE, parseFeatures, clipVerdict, ripplesVerdict } = await lib();
  const gpu = read(join(WB, 'webgpu', 'omw_webgpu.cpp'));
  srcMatch(gpu, /"\[gpu\] features: have=%s missing=%s\\n"/);
  srcMatch(gpu, /\{ WGPUFeatureName_ClipDistances, "clip-distances", false(?:, (?:true|false))? \}/);
  srcMatch(read(join(WB, 'webgpu', 'wgpu_scene.cpp')), /std::string\("\[gpu\] water clip plane: "\) \+ clipModeName\(mode\)/);
  srcMatch(read(join(WB, 'webgpu', 'scene_logic.cpp')), /return m == ClipMode::ClipDistances \? "clip-distances" : m == ClipMode::Discard \? "discard" : "none";/);
  srcMatch(read(join(WB, 'webgpu', 'osg', 'osg_wgpu_bridge.cpp')), /logOnce\("ripples", "\[gpu\] ripples: compute"\)/);
  const feat = (have: string, missing = 'none') => `[gpu] features: have=${have} missing=${missing}`;
  assert.ok(FEATURES_RE.test(feat('a')) && CLIP_RE.test('[gpu] water clip plane: discard') && RIPPLES_RE.test('[gpu] ripples: compute'));
  assert.deepEqual(parseFeatures([feat('texture-compression-bc,clip-distances', 'timestamp-query')]),
    { have: ['texture-compression-bc', 'clip-distances'], missing: ['timestamp-query'] });
  assert.deepEqual(parseFeatures([feat('texture-compression-bc')]).missing, []);
  assert.equal(parseFeatures(['x']), null);
  const hw = feat('texture-compression-bc,clip-distances');
  const sw = feat('texture-compression-bc', 'clip-distances');
  assert.equal(clipVerdict([hw, '[gpu] water clip plane: clip-distances']).ok, true);
  const mixed = clipVerdict([hw, '[gpu] water clip plane: clip-distances', '[gpu] water clip plane: discard']);
  assert.equal(mixed.ok, true);
  srcMatch(mixed.note, /no \.clip variant/);
  srcMatch(clipVerdict([hw, '[gpu] water clip plane: discard']).reason, /has clip-distances but/);
  assert.equal(clipVerdict([sw, '[gpu] water clip plane: discard']).ok, true, 'the fallback kept');
  assert.equal(clipVerdict([sw, '[gpu] water clip plane: clip-distances']).ok, false);
  srcMatch(clipVerdict([hw]).reason, /no water reflection\/refraction pass drew/);
  assert.equal(clipVerdict(['[gpu] water clip plane: discard']).clipDistances, null);
  assert.equal(ripplesVerdict(['[gpu] x', ' [gpu] ripples: compute']).line, '[gpu] ripples: compute');
  assert.equal(ripplesVerdict(['[gpu] x']).ok, false);
});

test('OT3-250: s1001 wires the plan: the docks, the steps before the ripples, the jump into the cabin, the WebGPU log verdicts', opts, async () => {
  const { text, file } = scenario('s1001');
  assert.equal(file, 's1001-webgpu-water.mjs');
  srcMatch(text, /webgpuBakeHere\(\) === false\) \{ ctx\.log\('SKIP/);
  srcMatch(text, /jump\(ctx, a, WATER_INTERIOR\.via, WATER_INTERIOR\.cell, WATER_INTERIOR\.at/);
  srcMatch(text, /a\.cmd\(`walk:0,\$\{i % 2 \? -1 : 1\},500`\)/);
  srcMatch(text, /pass\.shot\(a, v\.name, \{ what: v\.what, dim: v\.dim, still: v\.still, settle: false \}\)/, 'the ripples are shot at once');
  srcMatch(text, /if \(pass\.mode\) \{\s+const lines = pass\.gpuSince\(a, 0\);\s+const clip = clipVerdict\(lines\);\s+const rip = ripplesVerdict\(lines\);/);
  srcMatch(text, /if \(!clip\.ok\) failures\.push/);
  srcMatch(text, /if \(!rip\.ok\) failures\.push/);
  srcMatch(text, /HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s1001"/);
  srcMatch(read(join(SC, '_trib.mjs')), /export async function jump\(ctx, c, via, cell, at, why\)/);
  srcMatch(read(join(SC, 'JOURNEY.md')), /\| s1001 \| s1001-webgpu-water\.mjs \|/);
});

// ---- OT3-251 (WG9) ----------------------------------------------------------------------------

test('OT3-251: s1002 turns the camera over the shadows at noon, then looks at the hilltop and the low sun, from fixed cameras', opts, async () => {
  const { SHADOW_VIEWS, SHADOW_SPOTS, SHIMMER_TURN, shadowShots } = await lib();
  const SW: Any = await import(join(WB, 'shadow-swim.mjs'));
  const LA: Any = await import(join(WB, 'look-ab.mjs'));
  const names = SHADOW_VIEWS.map((v: Any) => v.name);
  assert.equal(new Set(names).size, names.length);
  for (let i = 1; i < SHADOW_VIEWS.length; i++) assert.ok(SHADOW_VIEWS[i].hour >= SHADOW_VIEWS[i - 1].hour, 'the clock only moves on');
  const turns = SHADOW_VIEWS.filter((v: Any) => v.turn);
  assert.deepEqual(turns.map((v: Any) => v.name), ['ground'], 'one shimmer leg, on the ground among the buildings');
  assert.equal(turns[0].hour, 12);
  // s990/s993's ground and street poses, s990's hilltop: the same cameras the WebGL2 history has.
  assert.equal(turns[0].yaw, LA.VIEWS.ground.yaw);
  assert.equal(turns[0].pitch, LA.VIEWS.ground.pitch);
  assert.equal(SHADOW_VIEWS.find((v: Any) => v.name === 'street').yaw, LA.VIEWS.street.yaw);
  assert.deepEqual(SHADOW_SPOTS.hill, LA.SPOTS.hill);
  assert.deepEqual(SHADOW_SPOTS.spawn, LA.SPOTS.spawn);
  assert.equal(`${Math.floor(SHADOW_SPOTS.hill.x / 8192)},${Math.floor(SHADOW_SPOTS.hill.y / 8192)}`, '-1,-8');
  assert.ok(SHADOW_VIEWS.some((v: Any) => v.spot === 'hill' && v.hour === 12), 'acne near the light\'s near plane: the high land at noon');
  assert.ok(SHADOW_VIEWS.some((v: Any) => v.hour >= 16), 'and long shadows under a low sun');
  for (const v of SHADOW_VIEWS) assert.ok(SHADOW_SPOTS[v.spot] && v.what.length > 20, v.name);
  // The turn is s993's (the same strip, the same maths): 60 deg out and back at 10 deg/s in 5 deg steps.
  for (const k of ['awayDeg', 'stepDeg', 'rateDegS']) assert.equal(SHIMMER_TURN[k], SW.SWIM_DEFAULTS[k], k);
  const t = SW.turnSchedule(SHIMMER_TURN);
  assert.equal(t.frames.length, 25);
  // OT3-1600: the hill-ground close-up is judged by the dim rule; s1002 passes the flag through.
  const hg = SHADOW_VIEWS.find((v: Any) => v.name === 'hill-ground');
  assert.equal(hg.dim, true, 'hill-ground fills the frame with one terrain texture: judged dim');
  const WW = await import(join(WB, 'webgpu-walk.mjs')) as Any;
  const bada = { colours: 199, dominant: 0.24, fineDominant: 0.10, meanLum: 49 };
  assert.equal(WW.isScene(bada, { night: !!hg.dim }), true, "hbada13b8's hill-ground frame is a scene");
  assert.equal(WW.isScene({ colours: 199, dominant: 0.99, fineDominant: 0.99, meanLum: 2 }, { night: !!hg.dim }), false, 'a black frame still fails');
  const s1002 = (await import('node:fs')).readFileSync(new URL('../../wasm-build/mp-scenarios/s1002-webgpu-shadows.mjs', import.meta.url), 'utf8');
  srcMatch(s1002, /pass\.shot\(a, v\.name, \{[^}]*dim: !!v\.dim/);
  const shots = shadowShots();
  assert.equal(new Set(shots).size, shots.length);
  assert.deepEqual(shots.slice(0, 4), ['ground', 'ground-still', 'ground-turn', 'street']);
  // The default tier's shadow map resolution, what the memory check holds the arrays to: two
  // 4096 cascades on high since OT3-1048 (one array of two layers, 128 MiB; was one 8192 map).
  srcMatch(read(join(ROOT, 'play', 'index.html')), /high: \{ vd: '24576', minSize: '0\.005', shadowRes: '4096', shadowMaps: '2'/);
});

test('OT3-251: the shimmer verdict holds WebGPU to WebGL2 on every turn metric, the control beside it', opts, async () => {
  const { shimmerVerdict, SHIMMER_METRICS, SHIMMER_TOL } = await lib();
  const SW: Any = await import(join(WB, 'shadow-swim.mjs'));
  for (const m of SHIMMER_METRICS) assert.ok(SW.METRICS.includes(m), `${m} is a viewSummary field`);
  const gl = SW.viewSummary({ legs: [{ leg: 'still', settled: true, share: 0.01 }, { leg: 'turn', settled: true, share: 0.02 }], steps: [0.03, 0.04, 0.05], path: [0.02, 0.03] });
  const same = shimmerVerdict(gl, gl);
  assert.equal(same.ok, true);
  assert.equal(same.stillDelta, 0);
  const gpu = SW.viewSummary({ legs: [{ leg: 'still', settled: true, share: 0.015 }, { leg: 'turn', settled: true, share: 0.02 + SHIMMER_TOL + 0.001 }], steps: [0.03, 0.04, 0.05], path: [0.02, 0.03] });
  const worse = shimmerVerdict(gl, gpu);
  assert.equal(worse.ok, false);
  assert.equal(worse.worse.length, 1);
  srcMatch(worse.worse[0], /^turnReturn /);
  assert.equal(worse.stillDelta, 0.005);
  assert.equal(shimmerVerdict(gl, { ...gpu, turnReturn: 0.02 + SHIMMER_TOL }).ok, true, 'within the tolerance');
  assert.equal(shimmerVerdict(gl, { ...gl, turnStepP95: null }).ok, null, 'a missing metric is no reading');
  assert.equal(shimmerVerdict(gl, { ...gl, turnStepP50: 0 }).ok, true, 'less shimmer is fine');
});

test('OT3-251: the shadow-memory verdict reads the lines wg_shadows.cpp, wgpu_scene.cpp and wg_glquiet.cpp print', opts, async () => {
  const { SHADOW_ARRAY_RE, SHADOW_SUM_RE, GL_QUIET_RE, parseShadowLines, shadowMemoryVerdict, speckle } = await lib();
  srcMatch(read(join(WB, 'webgpu', 'wg_shadows.cpp')), /"\[gpu\] shadow map %s: %dx%d x%d depth32float \(%llu bytes\)\\n"/);
  const scene = read(join(WB, 'webgpu', 'wgpu_scene.cpp'));
  srcMatch(scene, /"\[gpu\] shadow maps: %d arrays, %d cascades, %llu bytes \(WebGL2, same cascades: %llu bytes\)\\n"/);
  srcMatch(scene, /"omw-shadow-array-" \+ std::to_string\(slot\.group\)/);
  srcMatch(read(join(WB, 'webgpu', 'wg_glquiet.cpp')), /"\[gpu\] hidden GL quiet: on \(frame %u\): /);
  const arr = (r: number, l: number, b = r * r * l * 4, g = 0) => `[gpu] shadow map omw-shadow-array-${g}: ${r}x${r} x${l} depth32float (${b} bytes)`;
  const sum = (a: number, c: number, w: number, g: number) => `[gpu] shadow maps: ${a} arrays, ${c} cascades, ${w} bytes (WebGL2, same cascades: ${g} bytes)`;
  const quiet = '[gpu] hidden GL quiet: on (frame 3): RTT and texture storage 1x1, uploads, draws and clears skipped while WebGPU owns the scene';
  assert.ok(SHADOW_ARRAY_RE.test(arr(2048, 1)) && SHADOW_SUM_RE.test(sum(1, 1, 1, 1)) && GL_QUIET_RE.test(quiet));
  const B = 8192 * 8192 * 4;
  const p = parseShadowLines([arr(8192, 1), sum(1, 1, B, B), quiet]);
  assert.deepEqual(p.arrays[0], { label: 'omw-shadow-array-0', res: 8192, height: 8192, layers: 1, bytes: B });
  assert.deepEqual(p.summaries[0], { arrays: 1, cascades: 1, webgpuBytes: B, webgl2Bytes: B });
  const good = shadowMemoryVerdict([arr(8192, 1), sum(1, 1, B, B), quiet], { resolution: 8192 });
  assert.equal(good.ok, true, good.problems.join('; '));
  assert.deepEqual(good.mib, { webgpu: 256, webgl2: 256 }, 'the high tier\'s 256 MiB at one cascade (docs/WEBGPU.md WG9 item 6)');
  assert.equal(shadowMemoryVerdict([arr(2048, 1), sum(1, 1, 2048 * 2048 * 4, 2048 * 2048 * 4), quiet], { resolution: 2048 }).mib.webgpu, 16);
  const bigger = shadowMemoryVerdict([arr(8192, 1), sum(2, 1, 2 * B, B), quiet], { resolution: 8192 });
  assert.equal(bigger.ok, false);
  srcMatch(bigger.problems.join(), /more than WebGL2's/);
  srcMatch(shadowMemoryVerdict([arr(8192, 1, 123), sum(1, 1, B, B), quiet]).problems.join(), /is not 8192x8192 x1 x 4/);
  srcMatch(shadowMemoryVerdict([arr(4096, 1), sum(1, 1, 1, 1), quiet], { resolution: 8192 }).problems.join(), /page set shadow map resolution 8192/);
  srcMatch(shadowMemoryVerdict([arr(8192, 1), sum(1, 1, B, B)]).problems.join(), /OT3-920/);
  const none = shadowMemoryVerdict(['[gpu] frame 1: draws=1 skipped=0'], {});
  assert.equal(none.problems.length, 3, 'no array, no summary, no quiet line');
  const SW: Any = await import(join(WB, 'shadow-swim.mjs'));
  assert.equal(speckle(img(64, 64, () => [120, 120, 120]), SW.GROUND_MASK), 0);
  const checker = speckle(img(64, 64, (x, y) => ((x + y) % 2 ? [200, 200, 200] : [40, 40, 40])), SW.GROUND_MASK);
  assert.ok(checker > 100, `a texel-scale light/dark pattern speckles (${checker})`);
  assert.ok(speckle(img(64, 64, (x) => [x * 4, x * 4, x * 4]), SW.GROUND_MASK) < 1, 'a smooth gradient does not');
});

test('OT3-251: s1002 wires the plan: s993\'s turn on the ground, the memory lines on WebGPU, the shimmer judged by the second pass', opts, async () => {
  const { text, file } = scenario('s1002');
  assert.equal(file, 's1002-webgpu-shadows.mjs');
  srcMatch(text, /webgpuBakeHere\(\) === false\) \{ ctx\.log\('SKIP/);
  srcMatch(text, /rotationWarp\(a\.img, b\.img, a\.cam, b\.cam, \{ fovY \}\)/);
  srcMatch(text, /viewSummary\(\{ legs, steps: turn\.steps, path: turn\.path \}\)/);
  srcMatch(text, /if \(pass\.mode\) \{\s+const mem = shadowMemoryVerdict\(pass\.gpuSince\(a, 0\), \{ resolution:/);
  srcMatch(text, /const \[gl, gpu\] = pass\.mode \? \[theirs, mine\] : \[mine, theirs\];/, 'WebGL2 is always the base, whichever pass ends second');
  srcMatch(text, /if \(sv\.ok === false\) failures\.push/);
  srcMatch(text, /otherPass\(pass\)/);
  srcMatch(text, /launchClient\('shadows', `&tier=\$\{TIER\}`/);
  srcMatch(text, /HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s1002"/);
  srcMatch(read(join(SC, '_webgpuab.mjs')), /return m && m\.engine && m\.engine === pass\.manifest\.engine \? m : null;/, 'the other pass only on the same engine');
  srcMatch(read(join(SC, 'JOURNEY.md')), /\| s1002 \| s1002-webgpu-shadows\.mjs \|/);
  // The ids are new and unique (the harness refuses a duplicate id).
  const ids = readdirSync(SC).filter((f) => f.endsWith('.mjs') && !f.startsWith('_')).map((f) => f.split('-')[0]);
  for (const id of ['s1000', 's1001', 's1002']) assert.equal(ids.filter((x) => x === id).length, 1, id);
});

// ---- OT3-1013: one view distance for both passes ---------------------------------------------

test('OT3-1013: a pair is the same picture only at one view distance, both on record, under one settled sky', opts, async () => {
  const { acceptPairVerdict, acceptSheet, skyOf } = await lib();
  const clear = { current: 0, next: null, transition: 0 };
  const shot = (viewDist: number | null, sky: Any = clear, settled: Any = { s: 3, ok: true }) => ({ viewDist, sky, settled });
  assert.deepEqual(acceptPairVerdict(shot(16384), shot(16384)), { comparable: true, ok: true, reasons: [] });
  // webgpu-b7c6786's s989 east bank: WebGL2 at the ceiling, WebGPU at the floor.
  const two = acceptPairVerdict(shot(16384), shot(8192));
  assert.equal(two.ok, false);
  assert.equal(two.comparable, false);
  srcMatch(two.reasons.join('; '), /different view distances \(webgl2 16384, webgpu 8192\): not the same picture/);
  const none = acceptPairVerdict(shot(16384), shot(null));
  assert.equal(none.ok, false, 'a shot with no distance on record (an unpinned pass) proves nothing');
  srcMatch(none.reasons.join('; '), /the webgpu shot has no view distance on record/);
  const rain = { current: 4, next: null, transition: 0 };
  srcMatch(acceptPairVerdict(shot(16384), shot(16384, rain)).reasons.join('; '), /different skies \(webgl2 drew weather 0, webgpu 4\)/);
  assert.equal(acceptPairVerdict(shot(16384, { current: 0, next: 4, transition: 0.3 }, null), shot(16384, { current: 0, next: 4, transition: 0.6 }, null)).ok, true,
    "an unsettled shot ('-turning') is mid-transition on purpose: its sky is not compared");
  assert.equal(acceptPairVerdict(shot(16384, null), shot(16384, rain)).ok, true, 'indoors (no sky) is not compared');
  assert.deepEqual(skyOf('{"current":0,"next":null,"transition":0}'), clear);
  assert.equal(skyOf(''), null);
  assert.equal(skyOf('nonsense'), null);
  assert.equal(skyOf(undefined), null);
  // The sheet prints the reasons in bold and each side's distance.
  const html = acceptSheet([{ view: 'bay', webgl2: 'a.png', webgpu: 'b.png', ssim: 0.9, diffShare: 0.05, viewDist: { webgl2: 16384, webgpu: 8192 }, reasons: two.reasons }], { title: 't' });
  srcMatch(html, /<b>different view distances \(webgl2 16384, webgpu 8192\): not the same picture<\/b>/);
  srcMatch(html, /view distance WebGL2 16384 · WebGPU 8192/);
});

// A page stand-in for _webgpuab.mjs: the view-distance mirror (viewdist.lua: free at `free`, the
// 'vdpin:max' hook pins the ceiling), the sky mirror, a frame sampler and a screenshot of noise.
const fakeClient = (name: string, chosen: string, { ceiling, free }: { ceiling: number; free: number }, png: Uint8Array) => {
  let vd = free;
  let why = `down 40.0ms c${ceiling} d4 u0 l41.0ms`;
  const cmds: string[] = [];
  return {
    name, cmds, renderer: { tag: chosen, chosen },
    async cmd(c: string) { cmds.push(c); if (c === 'vdpin:max') { vd = ceiling; why = `pinned 40.0ms c${ceiling} d4 u0`; } },
    async eval(expr: string) {
      if (expr.includes('viewDistanceWhy')) return why;
      if (expr.includes('viewDistance')) return String(vd);
      if (expr.includes('skyWeather')) return '{"current":0,"next":null,"transition":0}';
      return '';
    },
    async evalAsync() { return JSON.stringify({ d: Array(40).fill(16.7), presented: 41, state: 2, engineMs: 5 }); },
    async screenshot(p: string) { writeFileSync(p, png); },
    logMatches() { return []; },
  };
};

test('OT3-1013: _webgpuab.mjs pins each client at the ceiling, records each shot\'s distance, and the second pass fails a pair at two distances', opts, async () => {
  const ab: Any = await import(join(SC, '_webgpuab.mjs'));
  const { encodePng }: Any = await import(join(WB, 'image-diff.mjs'));
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed >>> 24; };
  const png = encodePng(img(64, 48, () => [rnd(), rnd(), rnd()]));
  const dir = `test-ot3-1013-${process.pid}`;
  const out = join(WB, 'harness-out', dir);
  const smoke = process.env.SMOKE_GL;
  const logs: string[] = [];
  const ctx = { log: (s: string) => logs.push(String(s)), sleep: (ms: number) => new Promise((r) => setTimeout(r, Math.min(ms, 5))) };
  const runPass = async (smokeGl: string | undefined, chosen: string, vd: { ceiling: number; free: number }) => {
    if (smokeGl === undefined) delete process.env.SMOKE_GL; else process.env.SMOKE_GL = smokeGl;
    const pass = ab.openPass(ctx, { dir, title: 't', ticket: 'OT3-1013', sampleS: 0.01 });
    pass.manifest.engine = 'e-test'; // play/openmw.wasm is not in a checkout: one stamp for both passes
    const c = fakeClient(`c-${chosen}`, chosen, vd, png);
    pass.client(c);
    await pass.shot(c, 'bay', { settle: false });
    pass.finish(['bay']);
    return { pass, c };
  };
  try {
    // WebGL2 near the ceiling on its own, WebGPU at the floor (webgpu-b7c6786): both pinned at 16384.
    const gl = await runPass(undefined, 'webgl2', { ceiling: 16384, free: 14336 });
    assert.equal(gl.pass.renderer, 'webgl2');
    assert.ok(gl.c.cmds.includes('vdpin:max'), 'the client is pinned before its first shot');
    assert.equal(gl.pass.manifest.views[0].viewDist, 16384, 'the shot records the distance it was taken at');
    assert.deepEqual(gl.pass.manifest.clients['c-webgl2'].viewDist, { free: 14336, freeWhy: '14336 (down 40.0ms c16384 d4 u0 l41.0ms)', ceiling: 16384, pinned: 16384 });
    assert.ok(logs.some((l) => /c-webgl2: view distance free 14336 \(down .*\); pinned at 16384/.test(l)), 'what the controller chose free is logged');
    const gpu = await runPass('webgpu-gpu', 'webgpu', { ceiling: 16384, free: 8192 });
    assert.equal(gpu.pass.renderer, 'webgpu');
    assert.deepEqual(gpu.pass.failures, [], 'one distance: the same picture');
    const sheet = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
    assert.deepEqual(sheet.rows[0].viewDist, { webgl2: 16384, webgpu: 16384 });
    assert.deepEqual(sheet.rows[0].reasons, []);
    assert.equal(sheet.clients.webgpu['c-webgpu'].viewDist.free, 8192);

    // A WebGPU pass whose ceiling is another (another tier): the pair is two distances.
    const low = await runPass('webgpu-gpu', 'webgpu', { ceiling: 8192, free: 8192 });
    assert.deepEqual(low.pass.failures, ['pair bay: different view distances (webgl2 16384, webgpu 8192): not the same picture']);
    const saved = JSON.parse(readFileSync(join(out, 'webgpu.json'), 'utf8'));
    assert.deepEqual(saved.failures, low.pass.failures, 'the pass manifest on disk carries the pair failure');
    srcMatch(readFileSync(join(out, 'index.html'), 'utf8'), /<b>different view distances/);

    // A WebGL2 pass on record from before the pin (no viewDist): not known to be the same picture.
    const old = JSON.parse(readFileSync(join(out, 'webgl2.json'), 'utf8'));
    for (const v of old.views) delete v.viewDist;
    writeFileSync(join(out, 'webgl2.json'), JSON.stringify(old));
    const after = await runPass('webgpu-gpu', 'webgpu', { ceiling: 16384, free: 8192 });
    srcMatch(after.pass.failures.join('; '), /pair bay: the webgl2 shot has no view distance on record/);
  } finally {
    if (smoke === undefined) delete process.env.SMOKE_GL; else process.env.SMOKE_GL = smoke;
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-1193: a pair held still on both renderers is judged; one hold that did not take, or no number, fails', opts, async () => {
  const { STILL_SSIM, stillPairVerdict, SKY_STATES, WATER_VIEWS } = await lib();
  const held = { still: { held: true, reason: null, ms: 1700 } }, loose = { still: { held: false, reason: 'an engine without omw_debug_still', ms: 0 } };
  assert.equal(STILL_SSIM, 0.97);
  assert.deepEqual(stillPairVerdict({}, {}, 0.2), [], 'nobody asked: rain that falls by chance is not judged');
  assert.deepEqual(stillPairVerdict(held, held, 0.97), []);
  srcMatch(stillPairVerdict(held, held, 0.861).join('; '), /ssim 0\.861 is under 0\.97/);
  assert.equal(stillPairVerdict(held, held, undefined).length, 1, 'not compared is not a pass');
  srcMatch(stillPairVerdict(held, loose, 0.99).join('; '), /the webgpu shot was not held still \(an engine without omw_debug_still\)/);
  srcMatch(stillPairVerdict({}, held, 0.99).join('; '), /the webgl2 shot was not held still \(nobody asked\)/);
  assert.deepEqual(SKY_STATES.filter((s: Any) => s.still).map((s: Any) => s.name), ['rain', 'thunder']);
  assert.deepEqual(WATER_VIEWS.filter((v: Any) => v.still).map((v: Any) => v.name), ['bay', 'shore', 'dock', 'ripples']);
  srcMatch(scenario('s1000').text, /pass\.shot\(a, skyShot\(st\.name, v\), \{ night: st\.night, dim: st\.dim, still: st\.still \}\)/);
  srcMatch(scenario('s1001').text, /pass\.shot\(a, v\.name, \{ what: v\.what, dim: v\.dim, still: v\.still \}\)/);
});

test('OT3-1193: a shot is held before its picture and let go before its frames are counted, and the second pass fails on two different ones', opts, async () => {
  const ab: Any = await import(join(SC, '_webgpuab.mjs'));
  const { encodePng }: Any = await import(join(WB, 'image-diff.mjs'));
  const noise = (seed: number) => {
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed >>> 24; };
    return encodePng(img(64, 48, () => [rnd(), rnd(), rnd()]));
  };
  const dir = `test-ot3-1193-${process.pid}`;
  const out = join(WB, 'harness-out', dir);
  const smoke = process.env.SMOKE_GL;
  const ctx = { log: () => {}, sleep: (ms: number) => new Promise((r) => setTimeout(r, Math.min(ms, 5))) };
  const runPass = async (chosen: string, png: Uint8Array, hook = true) => {
    if (chosen === 'webgl2') delete process.env.SMOKE_GL; else process.env.SMOKE_GL = 'webgpu-gpu';
    const pass = ab.openPass(ctx, { dir, title: 't', ticket: 'OT3-1193', sampleS: 0.01 });
    pass.manifest.engine = 'e-test';
    const c: Any = fakeClient(`c-${chosen}`, chosen, { ceiling: 16384, free: 16384 }, png);
    const said: string[] = [];
    let state = 0;
    const plain = c.eval.bind(c), picture = c.screenshot.bind(c), frames = c.evalAsync.bind(c);
    c.eval = async (x: string) => {
      const call = /Module\.(_omw_debug_\w+)\((-?\d)\)/.exec(x);
      if (!call) return plain(x);
      if (!hook) return -1;
      if (call[1] === '_omw_debug_hide_actors') { said.push(`actors ${call[2]}`); return 0; }
      if (call[2] === '-1') return state === 1 ? ++state : state; // it takes a moment
      state = Number(call[2]);
      return state;
    };
    c.screenshot = async (p: string) => { said.push(`picture ${state}`); return picture(p); };
    c.evalAsync = async () => { said.push(`frames ${state}`); return frames(); };
    pass.client(c);
    await pass.shot(c, 'dock', { settle: false, still: true });
    pass.finish(['dock']);
    return { pass, said };
  };
  try {
    const gl = await runPass('webgl2', noise(7));
    assert.deepEqual(gl.said, ['actors 1', 'picture 2', 'actors 0', 'frames 0']);
    assert.deepEqual(gl.pass.failures, []);
    assert.deepEqual((await runPass('webgpu', noise(7))).pass.failures, [], 'the same picture');
    const other = (await runPass('webgpu', noise(8))).pass.failures;
    assert.equal(other.length, 1);
    srcMatch(other[0], /^pair dock: held still on both, and yet ssim .* is under 0\.97/);
    const old = (await runPass('webgpu', noise(7), false)).pass.failures;
    srcMatch(old.join('; '), /dock: not held still: an engine without omw_debug_still; pair dock: the webgpu shot was not held still/);
  } finally {
    const kept = join(WB, 'harness-out', 'kept-pairs');
    for (const f of existsSync(kept) ? readdirSync(kept) : []) if (f.startsWith(dir)) rmSync(join(kept, f), { recursive: true, force: true });
    if (smoke === undefined) delete process.env.SMOKE_GL; else process.env.SMOKE_GL = smoke;
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-1013: s1000, s1001 and s1002 pin the view distance after their sky wait and keep waiting for the drawn sky', opts, async () => {
  const s1000 = scenario('s1000').text;
  srcMatch(s1000, /const sky = await awaitSky\(ctx, a, want, \{ timeoutS: ARRIVE_S \}\)[\s\S]*await pass\.pinViewDist\(a\);\n\s*\/\/ From here the weather holds/,
    'the first state pins after its sky wait');
  srcMatch(s1000, /if \(st\.transition\) \{\n\s*await pass\.pinViewDist\(a\);/, 'pinned before an unsettled transition shot');
  srcMatch(s1000, /awaitSky\(ctx, n, SKY_WEATHER\.clear[\s\S]*setupCamera\(ctx, n\)[\s\S]*await pass\.pinViewDist\(n\);/, 'the chargen client too');
  const s1001 = scenario('s1001').text;
  srcMatch(s1001, /awaitSky\(ctx, a, SKY_WEATHER\.clear, \{ timeoutS: ARRIVE_S \}\)[\s\S]*setupCamera\(ctx, a\)[\s\S]*await pass\.pinViewDist\(a\);/);
  const s1002 = scenario('s1002').text;
  srcMatch(s1002, /awaitSky\(ctx, a, SKY_WEATHER\.clear, \{ timeoutS: ARRIVE_S \}\)/, 's1002 waits for the drawn Clear, not a fixed minute');
  srcMatch(s1002, /await clearSky\(`hour \$\{v\.hour\}`\);\n\s*await pass\.pinViewDist\(a\);/);
  srcNoMatch(s1002, /if \(!weatherWaited\) \{ ctx\.log\(`  \$\{WEATHER_S\} s for the sky to settle on Clear`\)/);
  const ab = read(join(SC, '_webgpuab.mjs'));
  srcMatch(ab, /pinViewDistance\(ctx, c, \{ to: 'max' \}\)/);
  srcMatch(ab, /if \(!pins\.has\(c\.name\)\) await pass\.pinViewDist\(c\);/, 'a shot never goes unpinned');
  srcMatch(ab, /const pv = acceptPairVerdict\(a, b\);/);
});

test('OT3-1021: awaitSky forces the weather again while the engine heads for another one (88b3e8a1: Cloudy, settled, six minutes with Clear filed)', opts, async () => {
  const { awaitSky, skyHeading, REFORCE_S } = await import(join(SC, '_webgpuab.mjs')) as Any;
  assert.equal(skyHeading({ current: 1, next: 0, transition: 0.5 }), 0, 'a transition heads for its next');
  assert.equal(skyHeading({ current: 1, transition: 0 }), 1, 'a settled sky heads for its current');
  assert.equal(skyHeading(null), null, 'indoors: no heading');
  assert.equal(REFORCE_S, 30);
  // A fake clock: ctx.sleep moves it, so the 180 s wait runs at once.
  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const run = async (skyAt: (t: number) => Any, reforce: Any) => {
      const t0 = now;
      const logs: string[] = [];
      const ctx = { sleep: async (ms: number) => { now += ms; }, log: (l: string) => logs.push(l) };
      const c = { name: 'walk-a', eval: async () => { const s = skyAt((now - t0) / 1000); return s === undefined ? '__no_sky_mirror__' : JSON.stringify(s); } };
      return { v: await awaitSky(ctx, c, 0, { timeoutS: 180, ...(reforce ? { reforce } : {}) }), logs };
    };
    // 88b3e8a1's walk-a: Cloudy settled until something asks for Clear again; asked, it turns in 67 s.
    let askedAt: number | null = null;
    const stuck = (t: number) => (askedAt === null ? { current: 1, transition: 0 }
      : t - askedAt < 67 ? { current: 1, next: 0, transition: 0.5 } : { current: 0, transition: 0 });
    const old = await run(stuck, null);
    assert.equal(old.v.arrived, false, 'without a re-force the stuck sky never arrives (the old wait)');
    assert.equal(old.v.reforced, 0);
    const forced: Any[] = [];
    const t1 = now;
    const fixed = await run(stuck, async (sky: Any) => { forced.push(sky); askedAt = (now - t1) / 1000; });
    assert.equal(fixed.v.arrived, true, `re-forced, the sky arrives: ${fixed.v.reason}`);
    assert.equal(fixed.v.reforced, 1, 'once: the transition it started heads for Clear');
    assert.deepEqual(forced[0], { current: 1, transition: 0 });
    assert.ok(askedAt !== null && askedAt >= REFORCE_S && askedAt < REFORCE_S + 3, `not before ${REFORCE_S} s after the caller's own force (${askedAt})`);
    assert.ok(fixed.v.waitedS < 110, `${fixed.v.waitedS} s`);
    // Heading for Clear already (the force queued behind a transition): never re-forced.
    let calls = 0;
    const turning = await run((t: number) => (t < 60 ? { current: 4, next: 0, transition: 0.4 } : { current: 0 }), async () => { calls++; });
    assert.equal(turning.v.arrived, true);
    assert.equal(calls, 0);
    // A throwing re-force is logged and the wait goes on.
    const thrown = await run(() => ({ current: 1 }), async () => { throw new Error('no fargoth'); });
    assert.equal(thrown.v.arrived, false);
    assert.equal(thrown.v.reforced, 5, '180 s, every 30 s after the first 30');
    assert.ok(thrown.logs.some((l) => /walk-a: re-force failed: no fargoth/.test(l)));
    // An engine without the mirror: the same early return as before.
    const none = await run(() => undefined, async () => { calls++; });
    assert.equal(none.v.mirror, false);
    assert.equal(calls, 0);
  } finally {
    Date.now = realNow;
  }
});

test('OT3-1029 (round 7): every comparable pair gets its frame p50 ratio, webgpu / webgl2, against the 0.9 target; the A/B passes log it', opts, async () => {
  const L = await lib();
  assert.equal(L.SPEED_TARGET, 0.9);
  const rows = [
    { view: 'noon', gl: { p50: 30 }, gpu: { p50: 26.4 }, reasons: [] },
    { view: 'dawn', gl: { p50: 20 }, gpu: { p50: 19 }, reasons: [] },
    { view: 'rain', gl: { p50: 25 }, gpu: { p50: 20 }, reasons: [] },
    { view: 'far', gl: { p50: 25 }, gpu: { p50: 10 }, reasons: ['two view distances'] }, // not the same picture: left out
    { view: 'dead', gl: { p50: null }, gpu: { p50: 12 }, reasons: [] }, // no frames on one side: left out
  ];
  const s = L.speedSummary(rows);
  assert.equal(s.pairs, 3);
  assert.deepEqual(s.ratios.map((x: Any) => `${x.view} ${x.ratio}`), ['noon 0.88', 'dawn 0.95', 'rain 0.8']);
  assert.equal(s.median, 0.88);
  assert.equal(s.worst, 0.95);
  assert.equal(s.met, false);
  srcMatch(s.line, /median 0\.88, worst 0\.95 \(dawn\); target <= 0\.9: missed on dawn 0\.95/);
  const ok = L.speedSummary(rows.filter((r) => r.view !== 'dawn'));
  assert.equal(ok.met, true);
  assert.equal(ok.median, 0.84);
  srcMatch(ok.line, /met on every pair/);
  assert.equal(L.speedSummary([]).pairs, 0);
  assert.equal(L.speedSummary([]).met, false);
  // the shared A/B half logs it with the sheet, and each WebGPU shot carries the recording's split
  const ab = read(join(SC, '_webgpuab.mjs'));
  srcMatch(ab, /const speed = wantsFirefox\(\) \? [^\n]*: speedSummary\(rows\);\s*ctx\.log\(speed\.line\);/); // OT3-1733: Firefox has no speed to judge
  srcMatch(ab, /globalThis\.__omwWgpuPerf/);
  srcMatch(ab, /perf: \$\{wgpuPerfLine\(perf\)\}/);
  // s1000 and s1001 shoot through it, pinned (OT3-1013)
  for (const id of ['s1000', 's1001']) srcMatch(scenario(id).text, /_webgpuab\.mjs/);
});
