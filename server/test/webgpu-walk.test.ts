// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-966 (WG6 acceptance walk): the pure half of s992-webgpu-walk (wasm-build/webgpu-walk.mjs)
// without a browser: the views and how each is aimed, what counts as a WebGPU fault in a client's
// console (pinned to the lines the C++ really prints), the dropped-frame verdict, the pairing of
// the two renderer passes' manifests (never a stale set from another engine) and the contact
// sheet; and that the scenario wires them (both renderers, the probes the engine exports, the
// movement facts, the PNG paths). Skips when wasm-build/ is absent (the server image).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const LIB = join(WB, 'webgpu-walk.mjs');
const SCEN = join(WB, 'mp-scenarios', 's992-webgpu-walk.mjs');
const opts = existsSync(LIB) && existsSync(SCEN) ? {} : { skip: 'wasm-build/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(LIB);

test('OT3-966: the walk shoots night exteriors, the region line, Balmora and an interior, each from a fixed absolute camera', opts, async () => {
  const { VIEWS, PLACES, SPOTS, NIGHT_HOUR, yawTo, shotFile } = await lib();
  const names = VIEWS.map((v: Any) => v.name);
  assert.equal(new Set(names).size, names.length, 'view names are unique');
  for (const want of ['seyda-street', 'region-watch', 'region-south', 'balmora-port', 'balmora-watch', 'interior', 'interior-watch', 'balmora-street']) {
    assert.ok(names.includes(want), `view ${want}`);
  }
  assert.ok(NIGHT_HOUR >= 21 || NIGHT_HOUR <= 3, `NIGHT_HOUR ${NIGHT_HOUR} is night`);
  const cellOfXY = (p: Any) => `${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`;
  for (const v of VIEWS) {
    if (v.name.endsWith('-watch')) assert.equal(v.who, 'b', `${v.name} is the watcher's`);
    assert.equal(v.night, !v.name.startsWith('interior'), `${v.name}: night outdoors, not indoors`);
    assert.ok(v.what.length > 20, `${v.name} says what it shows`);
    // Absolute: numbers only, nothing relative to wherever the walk left a body (the 833e1eaf
    // views were "face: dx,dy from the pose", so no WebGL2/WebGPU pair was the same camera).
    for (const k of ['x', 'y', 'z', 'yaw', 'pitch']) assert.ok(Number.isFinite(v.shooter[k]), `${v.name}: shooter.${k}`);
    assert.equal(v.aim, undefined, `${v.name} has no relative aim`);
    assert.ok(Math.abs(v.shooter.yaw) <= 180 && Math.abs(v.shooter.pitch) < 30, `${v.name}: yaw/pitch in degrees`);
    if (v.subject) for (const k of ['x', 'y', 'z']) assert.ok(Number.isFinite(v.subject[k]), `${v.name}: subject.${k}`);
    assert.equal(!!v.interior, v.name.startsWith('interior'), `${v.name}: only the interior views are not snapped`);
  }
  // The spots, in the cells the walk is in when each view is shot.
  assert.equal(cellOfXY(SPOTS.spawn), '-2,-9');
  assert.equal(cellOfXY(SPOTS.street), '-2,-9');
  assert.equal(cellOfXY(SPOTS.regionWatch), PLACES.foot.toCell);
  assert.equal(cellOfXY(SPOTS.regionWalker), PLACES.foot.toCell, 'the walker stands past the line');
  for (const k of ['port', 'portBehind', 'intoBalmora']) assert.equal(cellOfXY(SPOTS[k]), PLACES.strider.toCell, `${k} is at the Balmora port`);
  assert.deepEqual(SPOTS.port, { x: PLACES.strider.to.x, y: PLACES.strider.to.y, z: 1300 }, 'the strider drops the walker on the port spot');
  assert.deepEqual({ x: SPOTS.houseOutside.x, y: SPOTS.houseOutside.y }, { x: PLACES.house.outside.x, y: PLACES.house.outside.y });
  assert.deepEqual(SPOTS.houseArrival, { x: 163, y: -228, z: 192 }, "Caius Cosades' door destination (Morrowind.esm DODT)");
  // The watcher's views look at the subject; the walker's street view has the watcher ahead.
  const yaw = (n: string) => VIEWS.find((v: Any) => v.name === n).shooter.yaw;
  const subj = (n: string) => VIEWS.find((v: Any) => v.name === n).subject;
  assert.ok(Math.abs(yaw('region-watch') - yawTo(SPOTS.regionWatch, subj('region-watch'))) < 0.01);
  assert.ok(Math.abs(yaw('balmora-watch') - yawTo(SPOTS.port, subj('balmora-watch'))) < 0.01);
  assert.ok(Math.abs(yaw('seyda-street') - yawTo(SPOTS.spawn, subj('seyda-street'))) < 1, 'the watcher is in the street view');
  assert.equal(yawTo({ x: 0, y: 0 }, { x: 0, y: 10 }), 0, 'yaw 0 is north (+y)');
  assert.equal(yawTo({ x: 0, y: 0 }, { x: 10, y: 0 }), 90, 'yaw 90 is east (+x)');
  assert.equal(yawTo({ x: 0, y: 0 }, { x: 0, y: -10 }), 180);
  assert.equal(shotFile('webgpu', 'interior'), 'webgpu-interior.png');
  // The places, as read from Morrowind.esm: the line between Bitter Coast -2,-8 and Ascadian Isles
  // -2,-7 is y = -57344; the start is south of it and the watcher north of it.
  const F = PLACES.foot;
  assert.ok(F.start.y < -57344 && F.start.y > -65536 && Math.floor(F.start.x / 8192) === -2, 'the start is in -2,-8');
  assert.ok(F.watch.y > -57344 && Math.floor(F.watch.x / 8192) === -2 && Math.floor(F.watch.y / 8192) === -7, 'the watcher is in -2,-7');
  assert.equal(`${Math.floor(PLACES.strider.to.x / 8192)},${Math.floor(PLACES.strider.to.y / 8192)}`, PLACES.strider.toCell, 'the strider port is in its cell');
  assert.equal(`${Math.floor(PLACES.house.outside.x / 8192)},${Math.floor(PLACES.house.outside.y / 8192)}`, PLACES.house.outsideCell, "outside Caius's door is in -2,-2");
});

test('OT3-966: the console patterns match the lines the WebGPU code prints, and only those', opts, async () => {
  const { GPU_ERROR_RE, GPU_NOT_RECORDED_RE, GPU_LOST_RE, GPU_COUNTERS_RE, gpuFaults } = await lib();
  const src = (f: string): string => readFileSync(join(WB, 'webgpu', f), 'utf8');
  const webgpu = existsSync(join(WB, 'webgpu', 'omw_webgpu.cpp')) ? src('omw_webgpu.cpp') : '';
  const bridge = existsSync(join(WB, 'webgpu', 'osg', 'osg_wgpu_bridge.cpp')) ? src('osg/osg_wgpu_bridge.cpp') : '';
  const scene = existsSync(join(WB, 'webgpu', 'wgpu_scene.cpp')) ? src('wgpu_scene.cpp') : '';
  if (webgpu) {
    assert.ok(webgpu.includes('"[gpu] error type=%d: %s\\n"'), 'omw_webgpu.cpp prints the validation error line');
    assert.ok(webgpu.includes('"[gpu] device lost reason=%d: %s\\n"'), 'omw_webgpu.cpp prints the device lost line');
  }
  if (bridge) {
    for (const s of ['"[gpu] not recorded: "', '"[gpu] texture class not recorded: "', 'not recorded (POINT/LINE)', 'without a render target texture: not recorded', 'PostProcessor: not recorded']) {
      assert.ok(bridge.includes(s), `the bridge prints ${s}`);
    }
  }
  if (scene) assert.ok(scene.includes('"[gpu] frame %llu: draws=%llu skipped=%llu'), 'wgpu_scene.cpp prints the counters line');
  // The printed forms.
  assert.match('[gpu] error type=2: Invalid BindGroup', GPU_ERROR_RE);
  assert.match('[gpu] device lost reason=1: destroyed', GPU_LOST_RE);
  for (const l of ['[gpu] not recorded: N7Terrain20CompositeMapRendererE', '[gpu] texture class not recorded: osg::Texture3D',
    '[gpu] particle shape not recorded (POINT/LINE): 1', '[gpu] terrain composite map without a render target texture: not recorded',
    "[gpu] post: a PingPongCanvas without the viewer's PostProcessor: not recorded"]) assert.match(l, GPU_NOT_RECORDED_RE, l);
  assert.match('[gpu] frame 600: draws=812 skipped=0 passes=5 missingModules=0', GPU_COUNTERS_RE);
  // Lines that are not faults.
  for (const l of ['[gpu] first frame presented', '[gpu] pipelines created after warm-up: 1 (total 3)', '[gpu] uniform ring grown to 4194304 bytes',
    '[gpu] frame 600: draws=812 skipped=0 passes=5', 'GL error: not recorded anywhere']) {
    assert.doesNotMatch(l, GPU_ERROR_RE, l); assert.doesNotMatch(l, GPU_LOST_RE, l);
    if (!l.startsWith('[gpu] frame')) assert.doesNotMatch(l, GPU_NOT_RECORDED_RE, l);
  }
  const f = gpuFaults(['[gpu] error type=2: x', '  [gpu] error type=2: x  ', '[gpu] not recorded: Foo', '[gpu] first frame presented', '[gpu] device lost reason=2: y']);
  assert.deepEqual(f, { errors: ['[gpu] error type=2: x'], notRecorded: ['[gpu] not recorded: Foo'], lost: ['[gpu] device lost reason=2: y'] }, 'distinct, trimmed');
  assert.deepEqual(gpuFaults(undefined), { errors: [], notRecorded: [], lost: [] });
});

test('OT3-966: frames dropped = the device not running or too few presented frames per animation frame', opts, async () => {
  const { dropVerdict } = await lib();
  assert.deepEqual(dropVerdict({ ticks: 300, presented: 300, state: 2 }), { ok: true, share: 0, reason: null });
  assert.equal(dropVerdict({ ticks: 300, presented: 280, state: 2 }).ok, true, '6.7% under 10%');
  const bad = dropVerdict({ ticks: 300, presented: 200, state: 2 });
  assert.equal(bad.ok, false);
  assert.equal(bad.share, 0.333);
  assert.match(bad.reason, /100 of 300 frames presented nothing/);
  assert.equal(dropVerdict({ ticks: 300, presented: 280, state: 2 }, 0.05).ok, false, 'the threshold is the caller\'s');
  assert.equal(dropVerdict({ ticks: 300, presented: 310, state: 2 }).share, 0, 'more presents than ticks is not a drop');
  assert.match(dropVerdict({ ticks: 300, presented: 300, state: 4 }).reason, /not running \(state 4/);
  assert.match(dropVerdict({ ticks: 300, presented: null, state: 2 }).reason, /no WebGPU frame count/);
  assert.match(dropVerdict({ ticks: 0, presented: 0, state: 2 }).reason, /no animation frame/);
});

test('OT3-966: a night exterior may be darker than s989\'s rendered-scene test, a black frame never passes', opts, async () => {
  const { isScene } = await lib();
  const s = (meanLum: number, colours = 900, dominant = 0.2) => ({ colours, dominant, meanLum });
  assert.equal(isScene(s(6)), false);
  assert.equal(isScene(s(6), { night: true }), true);
  assert.equal(isScene(s(2), { night: true }), false, 'black');
  assert.equal(isScene(s(250), { night: true }), false, 'white');
  assert.equal(isScene(s(60, 120)), false, 'too few colours');
  assert.equal(isScene(s(60, 900, 0.7)), false, 'one colour dominates');
  assert.equal(isScene(null), false);
});

test('OT3-966: a dark night view is a scene by its 5-bit one-colour share; a void or a fog fill behind the HUD is not', opts, async () => {
  const { isScene, NIGHT_MIN_COLOURS, MAX_ONE_COLOUR } = await lib();
  const { sceneStats } = await import(join(WB, 'image-diff.mjs'));
  const w = 200, h = 100, n = w * h;
  // `fill(i)` gives pixel i's rgb; the last `hud` share of the pixels is a spread of colours (the
  // HUD, or the lit part of the frame).
  const frame = (fill: (i: number) => number[], hud: number) => {
    const data = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      const lit = i >= n * (1 - hud);
      const rgb = lit ? [(i * 37) % 256, (i * 53) % 256, (i * 91) % 256] : fill(i);
      data.set([...rgb.slice(0, 3), 255], i * 4);
    }
    return sceneStats({ width: w, height: h, data });
  };
  // s992 on 79e64d78, webgl2-balmora-street.png: 54% of the frame in the one 4-bit bucket of
  // channels < 16 (night shadow, varied below 16), the rest the lit street and the sky.
  const night = frame((i) => [(i * 7) % 16, (i * 11) % 16, (i * 13) % 16], 0.45);
  assert.ok(night.dominant > MAX_ONE_COLOUR, `the 4-bit rule calls it one colour (${night.dominant})`);
  assert.ok(night.fineDominant < 0.2, `at 5 bits it is not (${night.fineDominant})`);
  assert.equal(isScene(night, { night: true }), true, 'a night view is a scene');
  assert.equal(isScene(night), false, 'the day rule is unchanged');
  // The measured shots (all 16 of that run): 4-bit 40-54%, 5-bit 20-34%; the void and fog frames
  // built from them by painting all but the HUD flat: >= 91% at any width.
  for (const [what, rgb] of [['void', [0, 0, 0]], ['fog fill', [24, 26, 30]]] as const) {
    const flat = frame(() => [...rgb], 0.07);
    assert.ok(flat.fineDominant > 0.9, `${what}: ${flat.fineDominant}`);
    assert.equal(isScene(flat, { night: true }), false, `${what} behind the HUD is never a scene`);
  }
  // A frame with almost nothing drawn: few colours even though none dominates.
  assert.equal(isScene({ colours: NIGHT_MIN_COLOURS, dominant: 0.3, fineDominant: 0.2, meanLum: 20 }, { night: true }), false);
  // s992 reports both shares when it fails a view.
  const src = readFileSync(SCEN, 'utf8');
  assert.match(src, /% one colour at 4 bits, \$\{Math\.round\(stats\.fineDominant \* 100\)\}% at 5 bits/);
});

test('OT3-966: the two passes pair only on one engine, view by view, and the sheet shows every pair', opts, async () => {
  const { pairManifests, contactSheet } = await lib();
  const m = (renderer: string, engine: string | null, views: string[]) => ({ renderer, engine, views: views.map((name) => ({ name, file: `${renderer}-${name}.png` })) });
  assert.match(pairManifests(null, m('webgpu', 'e1', ['interior'])).reason, /no webgl2 pass/);
  assert.match(pairManifests(m('webgl2', 'e1', ['interior']), null).reason, /no webgpu pass/);
  assert.match(pairManifests(m('webgl2', 'e1', ['interior']), m('webgpu', 'e2', ['interior'])).reason, /different engines/, 'a stale set from another bake is never compared');
  assert.match(pairManifests(m('webgl2', null, ['interior']), m('webgpu', null, ['interior'])).reason, /different engines/, 'an unknown engine never pairs');
  assert.match(pairManifests(m('webgpu', 'e1', []), m('webgpu', 'e1', [])).reason, /name webgpu and webgpu/);
  const { pairs, reason } = pairManifests(m('webgl2', 'e1', ['balmora-port', 'interior', 'seyda-street']), m('webgpu', 'e1', ['interior', 'seyda-street', 'nope']));
  assert.equal(reason, null);
  assert.deepEqual(pairs, [
    { view: 'seyda-street', webgl2: 'webgl2-seyda-street.png', webgpu: 'webgpu-seyda-street.png' },
    { view: 'interior', webgl2: 'webgl2-interior.png', webgpu: 'webgpu-interior.png' },
  ], 'walk order, views shot on both only');
  const html = contactSheet([
    { view: 'interior', webgl2: 'webgl2-interior.png', webgpu: 'webgpu-interior.png', diff: 'diff-interior.png', ssim: 0.91, diffShare: 0.03, gl: { p50: 8.1, p95: 9 }, gpu: { p50: 7.2, p95: 8 } },
    { view: 'seyda-street', webgl2: 'webgl2-seyda-street.png', webgpu: 'webgpu-seyda-street.png', ssim: 0.5, diffShare: 0.4, gl: {}, gpu: {} },
    { view: 'balmora-port', webgl2: 'a.png', webgpu: 'b.png', error: 'a screenshot is missing <on disk>' },
  ], { engine: 'e1' });
  for (const s of ['src="webgl2-interior.png"', 'src="webgpu-interior.png"', 'src="diff-interior.png"', 'ssim 0.91', '3% differ', 'WebGL2 p50 8.1 ms', 'WebGPU p50 7.2 ms',
    "outside s989's provisional thresholds", 'a screenshot is missing &lt;on disk&gt;', 'Engine e1', 'color-scheme']) {
    assert.ok(html.includes(s), `the sheet has ${s}`);
  }
  assert.equal((html.match(/<tr>/g) ?? []).length, 4, 'a header and one row per view');
});

test('OT3-966: a pair is one picture only under one drawn sky and one view distance, and WebGPU may not add missing-texture magenta', opts, async () => {
  const { pairVerdict, MAX_EXTRA_MAGENTA, contactSheet } = await lib();
  const CLEAR = { current: 0, next: 0, transition: 0 };
  const RAIN = { current: 4, next: 4, transition: 0 };
  const view = (sky: Any, viewDist: Any = 16384, share = 0) => ({ sky, viewDist, magenta: { share, pixels: Math.round(share * 1e6) } });
  // webgpu-b7c6786: the WebGL2 pass shot seyda-street and region-south in the rain it joined into,
  // the WebGPU pass under stars.
  const rain = pairVerdict(view(RAIN), view(CLEAR));
  assert.equal(rain.comparable, false);
  assert.equal(rain.ok, false);
  assert.match(rain.reasons.join(), /different skies \(webgl2 drew weather 4, webgpu 0\): not the same picture/);
  // A sky still turning is not the settled one.
  assert.equal(pairVerdict(view({ current: 0, next: 4, transition: 0.3 }), view(CLEAR)).comparable, false);
  // OT3-1008: the free view distance (WebGPU at the floor) is two pictures too.
  const vd = pairVerdict(view(CLEAR, 16384), view(CLEAR, 8192));
  assert.equal(vd.comparable, false);
  assert.match(vd.reasons.join(), /different view distances \(webgl2 16384, webgpu 8192\)/);
  // The same sky and distance: comparable and ok; indoors (no sky) and an engine without the
  // mirror (null) compare on the rest.
  assert.deepEqual(pairVerdict(view(CLEAR), view(CLEAR)), { comparable: true, ok: true, reasons: [] });
  assert.deepEqual(pairVerdict(view(null), view(null)), { comparable: true, ok: true, reasons: [] });
  assert.deepEqual(pairVerdict(view(null, null), view(CLEAR, 16384)), { comparable: true, ok: true, reasons: [] });
  // Missing textures: WebGPU's extra magenta fails, a share both renderers draw does not.
  const mag = pairVerdict(view(CLEAR, 16384, 0), view(CLEAR, 16384, MAX_EXTRA_MAGENTA * 5));
  assert.equal(mag.comparable, true);
  assert.equal(mag.ok, false);
  assert.match(mag.reasons.join(), /WebGPU draws missing-texture magenta on 0\.5% of the frame, WebGL2 on 0%/);
  assert.equal(pairVerdict(view(CLEAR, 16384, 0.01), view(CLEAR, 16384, 0.01)).ok, true);
  assert.equal(pairVerdict(view(CLEAR, 16384, 0), view(CLEAR, 16384, MAX_EXTRA_MAGENTA / 2)).ok, true, 'a few stray pixels are not a texture');
  // The sheet prints the reasons.
  const html = contactSheet([{ view: 'seyda-street', webgl2: 'a.png', webgpu: 'b.png', ssim: 0.96, diffShare: 0.004, gl: {}, gpu: {}, reasons: rain.reasons }]);
  assert.ok(html.includes('different skies (webgl2 drew weather 4, webgpu 0)'));
});

test('OT3-966: missing-texture magenta is OpenMW\'s warning image lit or fogged, never Morrowind\'s own purples or the HUD', opts, async () => {
  const { warningMagenta } = await import(join(WB, 'image-diff.mjs'));
  const w = 100, h = 100;
  const img = (paint: (x: number, y: number) => number[]) => {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...paint(x, y), 255], (y * w + x) * 4);
    return { width: w, height: h, data };
  };
  const ground = [70, 60, 40];
  // The warning image as drawn: full, moonlit (sun/moon colour times (1,0,1)), lightly fogged.
  for (const [what, rgb] of [['full', [255, 0, 255]], ['moonlit', [38, 0, 64]], ['fogged', [150, 30, 170]]] as const) {
    const m = warningMagenta(img((x, y) => (x < 20 && y < 20 ? [...rgb] : ground)));
    assert.equal(m.pixels, 400, `${what}: ${JSON.stringify(m)}`);
    assert.equal(m.share, 0.05128, `${what}: share of the frame above the HUD (78 rows)`);
  }
  // Not magenta: Ascadian heather and Telvanni purples carry green; a black or a grey frame; the
  // night sky's blues; anything below the HUD line.
  for (const [what, rgb] of [['heather', [120, 80, 140]], ['telvanni', [90, 40, 110]], ['black', [0, 0, 0]], ['grey', [60, 60, 60]],
    ['night sky', [12, 14, 40]], ['too dim', [20, 0, 22]], ['red', [200, 20, 60]], ['blue', [50, 10, 200]]] as const) {
    assert.equal(warningMagenta(img(() => [...rgb])).pixels, 0, what);
  }
  assert.equal(warningMagenta(img((_x, y) => (y >= 80 ? [255, 0, 255] : ground))).pixels, 0, 'the HUD band is not judged');
});

test('OT3-966: s992 runs the walk on either renderer and wires the checks', opts, async () => {
  const s = readFileSync(SCEN, 'utf8');
  // One scenario, run once per renderer pass: the pass is the container's SMOKE_GL.
  assert.match(s, /const mode = webgpuMode\(process\.env\.SMOKE_GL\);/);
  assert.match(s, /const renderer = mode \? 'webgpu' : 'webgl2';/);
  assert.match(s, /HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s992"/, 'the command is documented');
  assert.match(s, /ENGINE_TAG=morrowind:webgpu-<tag>/);
  // The probes it calls are the engine's exports.
  const webgpu = existsSync(join(WB, 'webgpu', 'omw_webgpu.cpp')) ? readFileSync(join(WB, 'webgpu', 'omw_webgpu.cpp'), 'utf8') : '';
  for (const fn of ['omw_webgpu_frames', 'omw_webgpu_state']) {
    assert.ok(s.includes(`M._${fn}`), `s992 reads _${fn}`);
    if (webgpu) assert.match(webgpu, new RegExp(`EMSCRIPTEN_KEEPALIVE \\w+ ${fn}\\(\\)`), `${fn} is exported`);
  }
  // The WebGPU-only failures.
  for (const re of [/gpuFaults\(c\.logMatches\(\/\\\[gpu\\\]\/\)\)/, /rendererVerdict\(mode, d, \{ vendor: requiredVendor\(\) \}\)/, /dropVerdict\(\{ ticks: s\.d\.length \+ 1, presented: s\.presented, state: s\.state \}, MAX_DROP\)/,
    /if \(f\.errors\.length\) failures\.push/, /if \(f\.notRecorded\.length\) failures\.push/, /if \(f\.lost\.length\) failures\.push/]) assert.match(s, re);
  // The movement facts, on both passes.
  for (const re of [/serverCellChange\(ctx, idA, F\.toCell/, /serverCellChange\(ctx, idA, PLACES\.strider\.toCell/, /serverCellChange\(ctx, idB, PLACES\.strider\.toCell/,
    /serverCellChange\(ctx, idA, \/caius cosades\/i/, /puppetConverges\(ctx, b, a, idA, 'after the line'\)/, /puppetConverges\(ctx, b, a, idA, 'indoors'\)/,
    /enterDoor\(ctx, a, H\)/, /enterDoor\(ctx, b, H\)/, /social:PartyFollow:/, /'walk:0,1,3000:run'/]) assert.match(s, re);
  // Every view is shot, under harness-out/webgpu-walk/<renderer>-<view>.png.
  assert.match(s, /join\(ROOT, 'wasm-build', 'harness-out', 'webgpu-walk'\)/);
  assert.match(s, /const file = shotFile\(renderer, v\.name\);/);
  for (const name of ['seyda-street', 'region-watch', 'region-south', 'balmora-port', 'balmora-watch', 'interior', 'interior-watch', 'balmora-street']) {
    assert.ok(s.includes(`await shoot('${name}')`), `s992 shoots ${name}`);
  }
  // The clock frozen and a rest kept whole (OT3-979's rule: B read hour 9.02 after rest:14 on 833e1eaf).
  assert.match(s, /export const serverRules = SERVER_RULES;/);
  const { SERVER_RULES } = await import(join(WB, 'look-ab.mjs'));
  assert.match(SERVER_RULES, /restSky = "personal"/);
  assert.match(SERVER_RULES, /\[time\]\nscale = 0/);
  // Fixed absolute cameras, read back (s990's helpers): first person and the vanity orbit off,
  // the subject snapped and converged, the pose reached and checked again before the shot.
  for (const re of [/await setupCamera\(ctx, c\)/, /await snapToSpot\(ctx, other, v\.subject, 32\)/, /await reachPose\(ctx, c, v\.shooter, \{ snap: !v\.interior \}\)/,
    /poseCheck\(v\.shooter, await poseNow\(c\)\)/, /if \(!atShot\.ok\) failures\.push/]) assert.match(s, re);
  assert.doesNotMatch(s, /aimTarget/);
  const fp = readFileSync(join(WB, 'mp-scenarios', '_fixedpose.mjs'), 'utf8');
  for (const re of [/DisableVanityMode/, /PCForce1stPerson/, /faceCommand\(at, want\.yaw, want\.pitch\)/, /chk = poseCheck\(want, await poseNow\(c\)\)/, /snapCommand\(spot\)/]) assert.match(fp, re);
  // The indoor walk: A shot alone at the arrival spot before B arrives on it, and the watched
  // walk tries headings (back the way it came first) instead of going straight into a wall.
  assert.ok(s.indexOf("await shoot('interior')") < s.indexOf('await enterDoor(ctx, b, H)'), 'interior is shot before B comes in');
  assert.match(s, /walkWatched\(ctx, a, b, idA, 1200, 'indoors', \{ headings: \[/);
  assert.match(s, /back towards the door/);
  assert.match(s, /assert\.fail\(`\$\{what\}: the walk barely moved \$\{mover\.name\} in any direction/);
  // OT3-966 (webgpu-b7c6786: rain on one pass, stars on the other): the sky is waited for as
  // drawn, at the start and before every exterior view, never a bare fixed wait on a mirror engine;
  // both clients shoot at the pinned ceiling view distance (OT3-1008); each shot records the sky,
  // the distance and the magenta; the page's notes are hidden; the pair verdict fails the pass.
  assert.match(s, /import \{ awaitSky \} from '\.\/_webgpuab\.mjs';/);
  // OT3-1021 (88b3e8a1: walk-a drew Cloudy, settled, for six minutes with Clear filed): every wait
  // re-forces Clear in the region the client stands in when its engine heads for another weather.
  assert.match(s, /const skyWait = \(ctx, c\) => awaitSky\(ctx, c, CLEAR, \{ timeoutS: SKY_S, reforce: \(sky\) => reforceClear\(ctx, c, sky\) \}\);/);
  assert.match(s, /async function reforceClear\(ctx, c, sky\) \{\n\s+const here = await regionOf\(c\);[\s\S]*?await runLine\(ctx, c, 'fargoth', `ChangeWeather "\$\{region \?\? here\}" \$\{CLEAR\}`\);/);
  assert.match(s, /const sky = await skyWait\(ctx, c\);\n\s+mirror = mirror && sky\.mirror;/);
  assert.match(s, /if \(!mirror\) \{\n\s+ctx\.log\([^\n]*\n\s+await ctx\.sleep\(WEATHER_S \* 1000\);/);
  const shoot = s.slice(s.indexOf('const shoot = async (name) => {'), s.indexOf('shots.push(shot);'));
  assert.ok(shoot.indexOf('if (WEATHER_ON && !v.interior) {') > 0 && shoot.indexOf('sky = await skyWait(ctx, c);') < shoot.indexOf('if (v.subject) {'), 'each exterior view waits for its sky first');
  assert.match(shoot, /if \(sky\.mirror && !sky\.arrived\) failures\.push/);
  assert.ok(shoot.indexOf('const vd = await viewDistNow(c);') < shoot.indexOf('await c.screenshot(png);'));
  assert.ok(shoot.indexOf('await c.eval(HIDE_PAGE_NOTES)') < shoot.indexOf('await c.screenshot(png);'));
  assert.match(shoot, /const magenta = warningMagenta\(shotImg\);/);
  assert.match(shoot, /sky: sky\?\.mirror \? sky\.sky : null, skyArrived: sky\?\.mirror \? sky\.arrived : null,\n\s+viewDist: vd\.vd,/);
  assert.match(s, /const pin = await pinViewDistance\(ctx, c, \{ to: 'max' \}\);\n[^\n]*\n\s+if \(!pin\.ok\) failures\.push/);
  assert.match(s, /writeSheet\(ctx, failures\)/);
  const sheet = s.slice(s.indexOf('function writeSheet(ctx, failures = [])'));
  assert.match(sheet, /const pv = pairVerdict\(va, vb\);/);
  assert.match(sheet, /for \(const r of pv\.reasons\) failures\.push\(`pair \$\{p\.view\}: \$\{r\}`\);/);
  assert.match(sheet, /if \(PARITY_GATE && pv\.comparable && !parity\.pass\) failures\.push/);
  // The notes the shots hide are the page's: the lock hint's id, and its tick toggles display only.
  const { HIDE_PAGE_NOTES } = await lib();
  const page = join(ROOT, 'play', 'index.html');
  if (existsSync(page)) {
    const html = readFileSync(page, 'utf8');
    assert.match(html, /hint\.id = 'omw-lock-hint';/);
    assert.match(html, /hint\.style\.display = on \? '' : 'none';/);
    assert.doesNotMatch(html, /hint\.style\.visibility/);
    assert.ok(HIDE_PAGE_NOTES.includes('#omw-lock-hint,#omw-pad-note{visibility:hidden !important}'));
    assert.match(html, /n\.id = 'omw-pad-note';/);
  }
  // Documented beside its neighbours.
  const journey = readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8');
  assert.match(journey, /^\| s992 \| s992-webgpu-walk\.mjs \|/m);
  assert.match(journey, /\| s992 \|[^\n]*awaitSky[^\n]*vdpin:max[^\n]*warningMagenta/m);
  assert.match(journey, /\| s992 \|[^\n]*OT3-1021[^\n]*forced again/m);
});

test('OT3-1006: the mover steps off the watcher\'s own spot before its copy is judged (0ed264dd: B landed on A\'s spot at the Balmora port)', opts, async () => {
  const { onOwnSpot, stepOffPoint, OWN_SPOT, PLACES } = await lib();
  // The party follow puts the member on the leader's very spot (follow-teleport to -21319,-18232,1086 for both).
  const a = { x: -21319, y: -18232, z: 1086 };
  const b = { x: -21317, y: -18230, z: 1086 };
  assert.ok(onOwnSpot(b, a), 'B on A\'s spot');
  assert.ok(onOwnSpot({ ...a, x: a.x + OWN_SPOT - 1 }, a));
  assert.ok(!onOwnSpot({ ...a, x: a.x + OWN_SPOT + 1 }, a), 'a body\'s width plus the eps apart is a fair spot');
  assert.ok(!onOwnSpot({ ...a, z: a.z + 300 }, a), 'a deck above is another spot');
  assert.ok(!onOwnSpot(null, a) && !onOwnSpot(a, null), 'no pose, no step');
  // The copy held 57 u west of B: A steps north or south (sideways to the copy-watcher line), never into either body.
  const copy = { x: b.x - 57, y: b.y, z: b.z };
  const to = stepOffPoint(b, a, copy, 0, 600);
  assert.ok(Math.abs(to.x - a.x) < 2 && Math.abs(Math.abs(to.y - a.y) - 600) < 2, JSON.stringify(to));
  // Each retry turns 90 degrees: four distinct headings, the third the opposite of the first.
  const pts = [0, 1, 2, 3].map((k) => stepOffPoint(b, a, copy, k, 600));
  assert.equal(new Set(pts.map((p: Any) => `${p.x},${p.y}`)).size, 4);
  assert.ok(Math.abs(pts[2].x - (2 * a.x - pts[0].x)) < 2 && Math.abs(pts[2].y - (2 * a.y - pts[0].y)) < 2);
  // No copy (or one on the spot): east first.
  assert.deepEqual(stepOffPoint(b, a, null, 0, 600), { x: a.x + 600, y: a.y });
  assert.deepEqual(stepOffPoint(b, a, { ...b }, 0, 600), { x: a.x + 600, y: a.y });
  assert.equal(PLACES.strider.toCell, '-3,-3');
  // s992 wires it: every convergence steps the mover off first, and the step is a real walk.
  const s = readFileSync(SCEN, 'utf8');
  const conv = s.slice(s.indexOf('async function puppetConverges('));
  assert.ok(conv.indexOf('await stepOffWatcher(ctx, watcher, mover, id, what);') > 0
    && conv.indexOf('await stepOffWatcher(ctx, watcher, mover, id, what);') < conv.indexOf('const until = Date.now() + timeoutMs;'), 'the step comes before the measure');
  const step = s.slice(s.indexOf('async function stepOffWatcher('), s.indexOf('async function puppetConverges('));
  for (const re of [/if \(!onOwnSpot\(pw, pm\)\) return k;/, /stepOffPoint\(pw, pm, pp, k\)/, /window\.omw\.send\('face:\$\{to\.x\},\$\{to\.y\}/, /await mover\.cmd\('walk:0,1,1200'\)/]) assert.match(step, re);
  // ...and the client side: a still friend on our own spot is held beside us, never wedge-snapped into us.
  const pup = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'puppet.lua');
  if (existsSync(pup)) {
    const p = readFileSync(pup, 'utf8');
    assert.match(p, /if actorKey == nil and tgtV < 20 and dist2d <= BESIDE_ME and dist2d > STEER_STOP and onMySpot\(target\) then\n\s+steering = false/);
    assert.match(p, /nearby\.players and nearby\.players\[1\]/);
  }
});

test('OT3-1006: the watched walk reads the puppet before puppetConverges steps the mover off the watcher', opts, () => {
  // 1d7e11cf indoors (both renderers): A walked 74 u towards B, puppetConverges' stepOffWatcher then
  // side-stepped A twice back near its start, and a puppet read after it "moved 0 u".
  const src = readFileSync(SCEN, 'utf8');
  const body = src.slice(src.indexOf('async function walkWatched'));
  const read = body.indexOf('q1 = await puppetOf(watcher, id)');
  const conv = body.indexOf('await puppetConverges(ctx, watcher, mover, id, what)');
  assert.ok(read > 0 && conv > 0, 'walkWatched reads the puppet and converges');
  assert.ok(read < conv, 'the puppet is read for the walk before the step-off and convergence');
  assert.doesNotMatch(body.slice(conv, conv + 200), /const q1 = await puppetOf/, 'no puppet read after the step-off is judged');
});

test('OT3-1450: S992_QUERY reaches both clients, is logged and is recorded in <renderer>.json (batch items 20 and 42)', opts, () => {
  const s = readFileSync(SCEN, 'utf8');
  assert.match(s, /process\.env\.S992_QUERY/);
  assert.match(s, /launchClient\('walk-a', QUERY,/);
  assert.match(s, /launchClient\('walk-b', QUERY,/);
  assert.match(s, /page switches \$\{QUERY \|\| 'none'\}/, 'the pass line logs the switches');
  assert.match(s, /const manifest = \{ renderer, query: QUERY,/, 'the manifest records them');
  // The normalisation: '&atlas=0', '?atlas=0' and 'atlas=0' all become '&atlas=0'; empty stays empty.
  const line = s.match(/const RAW_Q = (.*);\n/);
  assert.ok(line, 'RAW_Q is defined');
  const norm = (v: string | undefined) => {
    const raw = new Function('process', `return ${line[1]};`)({ env: { S992_QUERY: v } }) as string;
    return raw ? `&${raw}` : '';
  };
  for (const v of ['&atlas=0', '?atlas=0', 'atlas=0', ' &atlas=0 ']) assert.equal(norm(v), '&atlas=0', v);
  assert.equal(norm(undefined), '');
  assert.equal(norm(''), '');
});

// OT3-986 (gfx-batch items 43*): s994 passes S994_QUERY to every tier's client, logs it once and logs a
// frame p50/p95 line per tier, which gfx-batch-read.mjs 43 reads. Plan-only: no browser.
const S994 = join(WB, 'mp-scenarios', 's994-far-shore.mjs');
test('OT3-986: S994_QUERY reaches every tier client, is logged, and each tier logs frame p50/p95 (batch items 43*)', existsSync(S994) ? {} : { skip: 'wasm-build/ is not part of the server image' }, () => {
  const s = readFileSync(S994, 'utf8');
  const line = s.match(/const QUERY = (.*);\n/);
  assert.ok(line, 'QUERY is defined from S994_QUERY');
  const norm = (v: string | undefined) => new Function('process', `return ${line[1]};`)({ env: { S994_QUERY: v } }) as string;
  for (const v of ['&wgfastbind=0', '?wgfastbind=0', 'wgfastbind=0', '&&wgfastbind=0']) assert.equal(norm(v), 'wgfastbind=0', v);
  assert.equal(norm(undefined), '');
  assert.equal(norm(''), '');
  assert.match(s, /launchClient\(`far-\$\{tier\}`, `&tier=\$\{tier\}\$\{QUERY \? `&\$\{QUERY\}` : ''\}`, BOOT\)/, 'every tier client gets the switches');
  assert.match(s, /ctx\.log\(`S994_QUERY: \$\{QUERY \? `&\$\{QUERY\}` : '\(none\)'\}`\)/, 'the switches are logged once');
  assert.match(s, /frames p50 \$\{framePct\(frameMs, 0\.5\)\} ms p95 \$\{framePct\(frameMs, 0\.95\)\} ms/, 'the frames line the reader parses');
  const fp = s.match(/export function framePct\(xs, q\) \{(.*)\}\n/);
  assert.ok(fp, 'framePct is defined');
  const framePct = new Function('xs', 'q', fp![1]!) as (xs: number[], q: number) => number;
  assert.equal(framePct([30, 10, NaN, 20, 40], 0.5), 30);
  assert.equal(framePct([30, 10, 20, 40], 0.95), 40);
  assert.ok(Number.isNaN(framePct([NaN], 0.5)));
});
