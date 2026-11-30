// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The WebGPU module acceptance scenarios (s1000 sky and weather OT3-249, s1001 water OT3-250,
// s1002 shadows OT3-251) without a browser: the pure half (wasm-build/webgpu-accept-sky.mjs) -- the
// bake test, the frame sampler run against a fake page, the pairing of the two renderer passes,
// the log census, the band stats and the sheet; per ticket the plan, the log patterns pinned to
// the lines the C++ really prints, and the verdicts -- and that the scenarios and their shared
// browser half (_webgpuab.mjs) wire them. Skips when wasm-build/ is absent (the server image).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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
  assert.match(read(join(WB, 'link-openmw.sh')), /dst=\/resources\/shaders\/wgsl;/);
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
  assert.match(pairPasses(gl, { ...gpu, engine: 'e2' }).reason, /different engines/);
  assert.match(pairPasses(null, gpu).reason, /no webgl2 pass/);
  assert.match(pairPasses(gl, { ...gpu, renderer: 'webgl2' }).reason, /manifests name/);
  assert.match(pairPasses(gl, gpu, ['zz']).reason, /no view was shot on both/);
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
  assert.match(html, /noon-&lt;x&gt;/);
  assert.match(html, /webgpu: n&amp;1/);
  assert.doesNotMatch(html, /outside s989/);
  assert.match(acceptSheet([{ view: 'v', webgl2: 'a', webgpu: 'b', ssim: 0.5, diffShare: 0.3 }], { title: 't' }), /outside s989's provisional thresholds/);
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
  assert.ok(shots.includes('rain-street-turning') && shots.includes('night-south-up'));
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
  assert.equal(weather.length, 8, 'four weather materials, a vertex and a fragment key each');
  for (const k of weather) assert.ok(isWeatherKey(k), k);
  for (const p of perms.filter((x: Any) => /^objects (particle|diffuse$|simple lighting)/.test(x[2]))) assert.equal(isWeatherKey(keyOf(p)), false, p[2]);
  // The 2026-11-24 capture's particles (NIF effects, no simpleLighting) are not weather keys.
  for (const k of P.readCapturedKeys().filter((x: string) => x.includes('particle=1'))) assert.equal(isWeatherKey(k), false);
  const known = perms.map(keyOf);
  const rain = weather.find((k: string) => k.includes('softParticles=0') && k.startsWith('compatibility/objects.vert'));
  assert.ok(rain, 'the rain key (no soft effect)');
  assert.deepEqual(weatherKeyCheck([rain, rain, 'compatibility/sky.vert|x=1'], known), { weather: [rain], missing: [], ok: true });
  const odd = rain.replace('alphaFunc=519', 'alphaFunc=516');
  const miss = weatherKeyCheck([odd], known);
  assert.equal(miss.ok, false);
  assert.deepEqual(miss.missing, [odd]);
  assert.equal(weatherKeyCheck(['compatibility/sky.vert|x=1'], known).ok, false, 'no weather key at all: unconfirmed');
  // The engine records keys in its define map's (sorted) order: permutationKey's order.
  assert.match(read(join(ROOT, 'openmw', 'components', 'shader', 'shadermanager.cpp')), /globalThis\.__omwShaderKeys = list;/);
});

test('OT3-249: the particle verdict reads the lines wgpu_scene.cpp prints', opts, async () => {
  const { WGSL_MISS_RE, RING_CHAIN_RE, RING_GROWN_RE, particleVerdict, flashSeries } = await lib();
  const scene = read(join(WB, 'webgpu', 'wgpu_scene.cpp'));
  assert.match(scene, /"\[gpu\] wgsl miss: " \+ s\.templateName \+ " " \+ s\.hash16/);
  assert.match(scene, /"\[gpu\] %s ring full: chained buffer %llu/);
  assert.match(scene, /"\[gpu\] %s ring grown to %llu bytes/);
  assert.match(scene, /"vertex", "omw-vertex-ring"/, 'the vertex ring is named "vertex"');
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
  assert.match(text, /webgpuBakeHere\(\) === false\) \{ ctx\.log\('SKIP/);
  assert.match(text, /launchClient\('sky', '&shaderlog=1'/);
  assert.match(text, /weatherKeyCheck\(fresh, known\)/);
  assert.match(text, /readCapturedKeys\(\)\.map\(keyAtHead\)/, 'the corpus at head, as permutations.mjs expands it');
  assert.match(text, /particleVerdict\(pass\.gpuSince\(a, gmark\)\)/);
  assert.match(text, /if \(st\.particles && pass\.mode\)/, 'the particle verdict is the WebGPU pass\'s');
  assert.match(text, /newGame: true/);
  assert.match(text, /n\.cmd\('door:enter'\)/);
  assert.match(text, /n\.cmd\(`ui:\$\{CHARGEN\.raceMode\}`\)/);
  assert.match(text, /bandStats\(cropImage\(img, CHARGEN\.skyBand\)\)/);
  assert.match(text, /pass\.finish\(skyShots\(PLAN/);
  assert.match(text, /HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s1000"/);
  // The hooks it leans on exist: ui:<Mode> adds the mode, the race window's mirror name, and MP's
  // menus do not pause (what the scenario says about chargen).
  const player = read(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua'));
  assert.match(player, /cmd:match\('\^ui:\(%a\+\)\$'\)/);
  assert.match(player, /I\.UI\.setPauseOnMode\(mode, false\)/);
  assert.match(read(join(SC, '_dayone.mjs')), /ChargenRace/);
  assert.match(read(join(SC, 'JOURNEY.md')), /\| s1000 \| s1000-webgpu-sky-weather\.mjs \|/);
});

test('OT3-249..251: the shared browser half judges every shot and each client the way s992 does', opts, async () => {
  const t = read(join(SC, '_webgpuab.mjs'));
  assert.match(t, /if \(!isScene\(stats, \{ night \}\)\) failures\.push/);
  assert.match(t, /dropVerdict\(\{ ticks, presented: s\.presented, state: s\.state \}, maxDrop\)/);
  assert.match(t, /gpuFaults\(gpuLines\(c\)\)/);
  assert.match(t, /rendererVerdict\(mode, d, \{ vendor: requiredVendor\(\) \}\)/);
  assert.match(t, /if \(mode\) assert\.equal\(r\.chosen, 'webgpu'/);
  assert.match(t, /pairPasses\(gl, gpu, names\)/);
  assert.match(t, /f\.startsWith\(`\$\{renderer\}-`\)/, 'a pass clears only its own old files and the sheet');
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
  assert.ok(Math.hypot(WATER_SHIP.x - WATER_SPOTS.wade.x, WATER_SHIP.y - WATER_SPOTS.wade.y) < 2000);
  const esm = join(ROOT, 'play', 'mwdata', 'Morrowind.esm');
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
  assert.match(gpu, /"\[gpu\] features: have=%s missing=%s\\n"/);
  assert.match(gpu, /\{ WGPUFeatureName_ClipDistances, "clip-distances", false \}/);
  assert.match(read(join(WB, 'webgpu', 'wgpu_scene.cpp')), /std::string\("\[gpu\] water clip plane: "\) \+ clipModeName\(mode\)/);
  assert.match(read(join(WB, 'webgpu', 'scene_logic.cpp')), /return m == ClipMode::ClipDistances \? "clip-distances" : m == ClipMode::Discard \? "discard" : "none";/);
  assert.match(read(join(WB, 'webgpu', 'osg', 'osg_wgpu_bridge.cpp')), /logOnce\("ripples", "\[gpu\] ripples: compute"\)/);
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
  assert.match(mixed.note, /no \.clip variant/);
  assert.match(clipVerdict([hw, '[gpu] water clip plane: discard']).reason, /has clip-distances but/);
  assert.equal(clipVerdict([sw, '[gpu] water clip plane: discard']).ok, true, 'the fallback kept');
  assert.equal(clipVerdict([sw, '[gpu] water clip plane: clip-distances']).ok, false);
  assert.match(clipVerdict([hw]).reason, /no water reflection\/refraction pass drew/);
  assert.equal(clipVerdict(['[gpu] water clip plane: discard']).clipDistances, null);
  assert.equal(ripplesVerdict(['[gpu] x', ' [gpu] ripples: compute']).line, '[gpu] ripples: compute');
  assert.equal(ripplesVerdict(['[gpu] x']).ok, false);
});

test('OT3-250: s1001 wires the plan: the docks, the steps before the ripples, the jump into the cabin, the WebGPU log verdicts', opts, async () => {
  const { text, file } = scenario('s1001');
  assert.equal(file, 's1001-webgpu-water.mjs');
  assert.match(text, /webgpuBakeHere\(\) === false\) \{ ctx\.log\('SKIP/);
  assert.match(text, /jump\(ctx, a, WATER_INTERIOR\.via, WATER_INTERIOR\.cell, WATER_INTERIOR\.at/);
  assert.match(text, /a\.cmd\(`walk:0,\$\{i % 2 \? -1 : 1\},500`\)/);
  assert.match(text, /pass\.shot\(a, v\.name, \{ what: v\.what, settle: false \}\)/, 'the ripples are shot at once');
  assert.match(text, /if \(pass\.mode\) \{\s+const lines = pass\.gpuSince\(a, 0\);\s+const clip = clipVerdict\(lines\);\s+const rip = ripplesVerdict\(lines\);/);
  assert.match(text, /if \(!clip\.ok\) failures\.push/);
  assert.match(text, /if \(!rip\.ok\) failures\.push/);
  assert.match(text, /HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s1001"/);
  assert.match(read(join(SC, '_trib.mjs')), /export async function jump\(ctx, c, via, cell, at, why\)/);
  assert.match(read(join(SC, 'JOURNEY.md')), /\| s1001 \| s1001-webgpu-water\.mjs \|/);
});
