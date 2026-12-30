// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-257: what s989 (WebGPU vs WebGL2) got wrong on 6ad759d4, pinned without a browser.
//  1. Its views were compass turns from wherever ?start= put the character, in whatever sky the
//     world had: Balmora's start is on the hill east of the town, and in rain at dusk three of its
//     four turns faced the hillside ("not a rendered scene"). Now: fixed absolute poses per scene
//     (renderer-ab.mjs AB_SCENES / abPlan), noon, Clear, first person, read back before the shot.
//  2. The WebGPU client's pump was dead, so each 10 s sample held ~65,000 empty rAF ticks and a
//     spread call (Math.max(...xs), frameMs.push(...raf)) threw "Maximum call stack size exceeded"
//     for all three WebGPU runs. Now every reduction is a loop, and a dead client is one plain
//     line (deadClient), its frames out of the perf rows.
// Skips when wasm-build/ is absent (the peer image's npm test sees server/ only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const opts = existsSync(join(WB, 'renderer-ab.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const load = async (): Promise<Any> => import(join(WB, 'renderer-ab.mjs'));

test('OT3-257 s989 pose plan: fixed absolute views per scene, contiguous per spot, the same for both renderers', opts, async () => {
  const r = await load();
  const plan = r.abPlan(['Seyda Neen', 'Balmora', 'Vivec']);
  assert.deepEqual(plan.map((p: Any) => p.scene), ['Seyda Neen', 'Balmora', 'Vivec']);
  for (const sc of plan) {
    assert.ok(sc.views.length >= 3, `${sc.scene}: at least three views`);
    srcMatch(sc.ref, /^\S/, `${sc.scene}: a record for the mwscript: hook`);
    assert.ok(sc.regions.length >= 1 && sc.regions.every((x: string) => / Region$/.test(x)), `${sc.scene}: the regions its weather is forced in`);
    const names = new Set<string>();
    const seen: string[] = [];
    for (const v of sc.views) {
      assert.ok(!names.has(v.name), `${sc.scene}: view ${v.name} is unique`);
      names.add(v.name);
      for (const k of ['x', 'y', 'z', 'yaw', 'pitch']) assert.ok(Number.isFinite(v[k]), `${sc.scene} ${v.name}: ${k} is a number`);
      assert.ok(v.yaw > -180 && v.yaw <= 180, `${sc.scene} ${v.name}: yaw in (-180, 180]`);
      assert.ok(v.pitch >= -10 && v.pitch <= 30, `${sc.scene} ${v.name}: pitch looks at the scene, not the sky or the feet`);
      // A spot's views come one after the other: the run snaps once per spot.
      if (seen[seen.length - 1] !== v.spot) { assert.ok(!seen.includes(v.spot), `${sc.scene}: the ${v.spot} views are contiguous`); seen.push(v.spot); }
    }
  }
  // Absolute, not offsets from the joined pose: 6ad759d4's Balmora character stood at -12338,-12255
  // on the hill east of the town; no Balmora view stands there.
  const balmora = plan[1];
  for (const v of balmora.views) assert.ok(Math.hypot(v.x - -12338, v.y - -12255) > 2000, `Balmora ${v.name} is not on the start hill`);
  assert.deepEqual(balmora.views.find((v: Any) => v.name === 'river'), { name: 'river', spot: 'port', x: -21319, y: -18232, z: 1300, yaw: 20.4, pitch: 1.3,
    what: 'from the strider port north along the Odai into Balmora' });
  // Seyda Neen's views are s990's spawn views (rendered scenes at noon in Clear on 01d9ab99).
  const la: Any = await import(join(WB, 'look-ab.mjs'));
  for (const v of plan[0].views) {
    const s990 = la.poseOf(v.name);
    assert.deepEqual([v.x, v.y, v.yaw, v.pitch], [s990.x, s990.y, s990.yaw, s990.pitch], `Seyda Neen ${v.name} is s990's`);
  }
  // Names as ?start= takes them, any case; MEASURE_SPOTS keeps named views; nothing guessed.
  assert.equal(r.abPlan(['  balmora ']).length, 1);
  assert.deepEqual(r.abPlan(['Seyda Neen'], ['street', 'coast'])[0].views.map((v: Any) => v.name), ['street', 'coast']);
  assert.throws(() => r.abPlan(['Ald-ruhn']), /no fixed views for scene "Ald-ruhn"/);
  assert.throws(() => r.abPlan(['Vivec'], ['north']), /keeps no view of Vivec/);
  assert.equal(r.AB_HOUR, 12);
  assert.equal(r.AB_WEATHER, la.WEATHER.clear);
  assert.equal(r.poseApart({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 }), 5);
  assert.ok(Number.isNaN(r.poseApart(null, { x: 0, y: 0 })));
});

test('OT3-257 s989 wiring: noon, Clear on the scene\'s ref, first person, the pose read back before the shot', opts, () => {
  const s = readFileSync(join(WB, 'mp-scenarios', 's989-renderer-ab.mjs'), 'utf8');
  srcMatch(s, /export const serverRules = SERVER_RULES;/);
  srcMatch(s, /let PLAN = null, PLAN_ERROR = null;\ntry \{ PLAN = abPlan\(SCENES, ONLY\); \}/);
  for (const re of [/await pinHour\(ctx, c, HOUR\)/, /await forceWeather\(ctx, c, sc\.regions, WX_ID, sc\.ref\)/, /await setupCamera\(ctx, c, sc\.ref\)/,
    /await ctx\.sleep\(WEATHER_S \* 1000\)/, /reachPose\(ctx, c, v, \{ snap: firstAtSpot && !sc\.interior, rec: sc\.ref \}\)/, /hourStill\(c, run\.clock, HOUR\)/]) srcMatch(s, re);
  // The order inside a view: pose, settle, the pose again, then the shot.
  const at = (x: string) => { const i = s.indexOf(x); assert.ok(i >= 0, x); return i; };
  assert.ok(at('reachPose(ctx, c, v, { snap: firstAtSpot') < at('await settleScene(ctx, c,'));
  assert.ok(at('await settleScene(ctx, c,') < at('let chk = poseCheck(v, await poseNow(c));'));
  assert.ok(at('let chk = poseCheck(v, await poseNow(c));') < at('await c.screenshot(png);'));
  // The old compass turns from the joined pose are gone.
  srcNoMatch(s, /pose\.x \+ s\.dx/);
  srcNoMatch(s, /ALL_SPOTS/);
  // A dead client: probed after the boot, and every view's sample judged.
  srcMatch(s, /const dead0 = deadClient\(probe\);/);
  srcMatch(s, /const dead = deadClient\(w\);/);
  const fp = readFileSync(join(WB, 'mp-scenarios', '_fixedpose.mjs'), 'utf8');
  srcMatch(fp, /export async function setupCamera\(ctx, c, rec = 'fargoth'\)/);
  srcMatch(fp, /await runLine\(ctx, c, rec, `ChangeWeather "\$\{region\}" \$\{weather\}`\)/);
});

test('OT3-257 safe reductions: 200,000 frame times summarise, merge and judge without a stack overflow', opts, async () => {
  const r = await load();
  const N = 200_000;
  const xs = Array.from({ length: N }, (_, i) => 0.1 + (i % 7) / 100);
  xs[123_456] = 9.5;
  assert.equal(r.maxOf(xs), 9.5);
  assert.equal(r.minOf(xs), 0.1);
  assert.equal(r.maxOf([]), -Infinity);
  assert.equal(r.minOf([]), Infinity);
  const f = r.frameSummary(xs); // the old Math.max(...xs) threw "Maximum call stack size exceeded" here
  assert.equal(f.frames, N);
  assert.equal(f.max, 9.5);
  const all: number[] = [];
  r.pushAll(all, xs); r.pushAll(all, xs);
  assert.equal(all.length, 2 * N);
  // A whole run of them (6ad759d4: 5 views x ~65,000) through the verdict and the perf rows.
  const run = (chosen: string, frameMs: number[]) => ({ renderer: { chosen }, boot: { firstFrameS: 20 }, frameMs, shots: [] });
  const v = r.abVerdict({ machine: 'arc', scenes: [{ scene: 'Seyda Neen', runs: { webgl2: run('webgl2', all), webgpu: run('webgpu', all) }, parity: [] }] });
  assert.equal(v.rows.length, 2);
  assert.equal(v.rows[0].samples, 2 * N);
  // perf-ab.mjs (its CLI computes min/max inline), look-ab, shadow-swim: same rule.
  const pt: Any = await import(join(WB, 'look-ab.mjs'));
  const many = Array.from({ length: N }, (_, i) => ({ t: i * 10, misses: 0, bytes: 0, pagingGroups: 1, pagingInstances: 1, inFlight: i === N - 1 ? 2 : 0, frameMs: 20 }));
  srcMatch(pt.settleVerdict(many, { minMs: 0, quietMs: 4000, capMs: 1e12 }).reason, /2 read\(s\) in flight/);
  const ss: Any = await import(join(WB, 'shadow-swim.mjs'));
  assert.equal(ss.shareStats(Array.from({ length: N }, (_, i) => (i === 7 ? 0.9 : 0.1))).max, 0.9);
});

test('OT3-257 no spread call over a measured array in the measurement code', opts, () => {
  // f(...arr) passes one argument per element: past ~100,000 elements Node's stack is gone.
  const files = ['renderer-ab.mjs', 'perf-ab.mjs', 'perf-table.mjs', 'look-ab.mjs', 'image-diff.mjs', 'gpu-memory.mjs', 'shadow-swim.mjs', 'webgpu-walk.mjs',
    'mp-scenarios/s989-renderer-ab.mjs', 'mp-scenarios/_fixedpose.mjs', 'mp-scenarios/_measure.mjs'];
  for (const f of files) {
    const p = join(WB, f);
    if (!existsSync(p)) continue;
    readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '');
      srcNoMatch(code, /Math\.(max|min)\(\s*\.\.\./, `${f}:${i + 1}: Math.max/min over a spread`);
      srcNoMatch(code, /\.(push|unshift)\(\s*\.\.\./, `${f}:${i + 1}: push(...) of an array`);
      srcNoMatch(code, /\.apply\(\s*(null|Math)\s*,/, `${f}:${i + 1}: apply over an array`);
    });
  }
});

test('OT3-257 dead client: an empty requestAnimationFrame is "the engine is not drawing", not a frame time', opts, async () => {
  const r = await load();
  // s989 Seyda Neen webgpu north on 6ad759d4: p50 0.15 ms over 65408 frames, engine p50 null.
  const deadFrame = r.frameSummary(Array.from({ length: 65_408 }, (_, i) => (i % 3 ? 0.15 : 0.14)));
  const dead = r.deadClient({ frame: deadFrame, engine: r.frameSummary([]) });
  srcMatch(dead, /^the engine is not drawing: displayed frames p50 0\.15 ms over 65408 frames \(an empty requestAnimationFrame\), engine p50 none/);
  // Balmora ground: one engine mean of 0.01 ms got through; still dead.
  srcMatch(r.deadClient({ frame: deadFrame, engine: r.frameSummary([0.01]) }), /engine p50 0\.01 ms/);
  // A WebGPU client that presented nothing, whatever its rAF says.
  srcMatch(r.deadClient({ frame: r.frameSummary(Array(300).fill(16.7)), engine: r.frameSummary([16]), presented: 0 }), /0 WebGPU frames presented over 300 displayed frames/);
  // Live clients: the WebGL2 runs of the same evening, a fast uncapped one, WebGL2 (presented null).
  assert.equal(r.deadClient({ frame: r.frameSummary(Array(325).fill(25.08)), engine: r.frameSummary([27.37]) }), null);
  assert.equal(r.deadClient({ frame: r.frameSummary(Array(5000).fill(0.9)), engine: r.frameSummary([2.5]) }), null);
  assert.equal(r.deadClient({ frame: r.frameSummary(Array(300).fill(16)), engine: r.frameSummary([16]), presented: 280 }), null);
  assert.equal(r.deadClient({ frame: r.frameSummary([]), engine: r.frameSummary([]) }), null);

  // The verdict: one plain line, its shots not judged, its frames not in the perf rows.
  const live = { renderer: { chosen: 'webgl2' }, boot: { firstFrameS: 15 }, frameMs: Array(300).fill(25), shots: [{ spot: 'street', scene: { scene: true, colours: 341, dominant: 0.2, meanLum: 52 } }] };
  const gone = { renderer: { chosen: 'webgpu', adapter: 'intel/gen-12hp' }, boot: { firstFrameS: 17 }, frameMs: Array(65_000).fill(0.15), dead: `street: ${dead}`,
    shots: [{ spot: 'street', scene: { scene: false, colours: 59, dominant: 0.9, meanLum: 12.4 } }] };
  const v = r.abVerdict({ machine: 'arc', scenes: [{ scene: 'Seyda Neen', runs: { webgl2: live, webgpu: gone }, parity: [] }] });
  assert.equal(v.pass, false);
  assert.deepEqual(v.failures, [`Seyda Neen webgpu: street: ${dead}`]);
  assert.deepEqual(v.rows.map((x: Any) => x.renderer), ['webgl2'], 'a dead client is no WebGPU frame time');
  // A view whose pose was not reached, and a run's own problems, are failures too.
  const posed = { ...live, problems: ['Clear not filed in West Gash Region (ChangeWeather on a_siltstrider)'], shots: [{ spot: 'river', error: 'pose: pose not reached after 4 tries' }] };
  const w = r.abVerdict({ machine: 'arc', scenes: [{ scene: 'Balmora', runs: { webgl2: posed }, parity: [] }] });
  assert.deepEqual(w.failures, ['Balmora webgl2: Clear not filed in West Gash Region (ChangeWeather on a_siltstrider)', 'Balmora webgl2 river: pose: pose not reached after 4 tries']);
});

// OT3-257: s989 on webgpu-79e64d7 (2026-11-30) failed its three WebGL2 scenes with "the engine is not
// drawing: 0 WebGPU frames presented": a WebGPU bake exports Module._omw_webgpu_frames to its WebGL2
// clients too, where it never moves. The probe reads it only when the page chose WebGPU.
test('s989 counts presented WebGPU frames only on a client the page put on WebGPU', opts, () => {
  const src = readFileSync(join(WB, 'mp-scenarios', 's989-renderer-ab.mjs'), 'utf8');
  const probe = (src.match(/const sampleFrames = [\s\S]*?requestAnimationFrame\(f\);\}\)'/) ?? [''])[0];
  assert.ok(probe, 'sampleFrames not found in s989');
  srcMatch(probe, /_omw_webgpu_frames&&R&&R\.chosen===\\'webgpu\\'/, 'the presented counter is read on a WebGL2 client');
});

// OT3-1008: s989 on webgpu-b7c6786 failed Balmora east-bank (ssim 0.81, 16.7% differ) and rooftops
// (0.87, 12.1%): the WebGPU shots fogged a few cells out. The dynamic view distance followed each
// client's frame time (WebGPU 40-53 ms, its cost following the draws: to the floor, 8192 on high;
// WebGL2 22-27 ms, futile steps: the ceiling), so the pair was two view distances, not two renderers.
// Now both runs pin the tier's ceiling ('vdpin:max') after the sky wait, the free choice is reported,
// each shot carries its distance and a pair at two distances is "not the same picture".
test('OT3-1008 s989: the view-distance mirror, the pin, and a pair taken at two distances', opts, async () => {
  const r = await load();
  assert.equal(typeof r.viewDistOf, 'function', 'renderer-ab.mjs has no viewDistOf (the view distance is not read)');
  const free = r.viewDistOf('8192', 'down 49.9ms c16384 d8 u0 l50.2ms');
  assert.deepEqual({ vd: free.vd, why: free.why, ceiling: free.ceiling, pinned: free.pinned }, { vd: 8192, why: 'down', ceiling: 16384, pinned: false });
  assert.equal(r.pinLanded(free, 'max'), false);
  const pinned = r.viewDistOf('16384', 'pinned 49.9ms c16384 d8 u0 l50.2ms');
  assert.equal(r.pinLanded(pinned, 'max'), true);
  assert.equal(r.pinLanded(r.viewDistOf('8192', 'pinned 49.9ms c16384 d8 u0'), 'max'), false, 'pinned, not yet applied');
  assert.equal(r.pinLanded(r.viewDistOf('12288', 'pinned 20.0ms c12288 d0 u0'), 20000), true, 'a pin over the ceiling is the ceiling');
  assert.equal(r.pinLanded(r.viewDistOf('', ''), 'max'), false, 'an engine without the mirror');
  assert.equal(r.viewDistOf('', '').vd, null);
  srcMatch(r.viewDistOf('', '').raw, /no mirror/);

  // b7c6786's two pairs, as they would now be recorded: the shots' distances differ.
  const shot = (spot: string, vd: number) => ({ spot, viewDist: vd, scene: { scene: true, colours: 350, dominant: 0.2, meanLum: 110 } });
  const run = (chosen: string, vd: number) => ({ renderer: { chosen }, boot: { firstFrameS: 14 }, frameMs: Array(200).fill(chosen === 'webgpu' ? 50 : 25),
    shots: [shot('east-bank', vd), shot('river', vd)] });
  const parity = (vgl: number, vgpu: number) => [
    { spot: 'east-bank', ssim: 0.8146, diffShare: 0.167, poseApart: 0, viewDist: { webgl2: vgl, webgpu: vgpu }, pass: false, reasons: ['16.7% of pixels differ > 10%'] },
    { spot: 'river', ssim: 0.9864, diffShare: 0.011, poseApart: 0, viewDist: { webgl2: vgl, webgpu: vgpu }, pass: true, reasons: [] }];
  const apart = r.abVerdict({ machine: 'arc', scenes: [{ scene: 'Balmora', runs: { webgl2: run('webgl2', 16384), webgpu: run('webgpu', 8192) }, parity: parity(16384, 8192) }] });
  assert.equal(apart.pass, false);
  assert.deepEqual(apart.failures, [
    'Balmora east-bank: the two shots were taken at view distances 16384 (webgl2) and 8192 (webgpu): not the same picture',
    'Balmora river: the two shots were taken at view distances 16384 (webgl2) and 8192 (webgpu): not the same picture']);
  // At one distance the parity verdict is the renderer's again.
  const same = r.abVerdict({ machine: 'arc', scenes: [{ scene: 'Balmora', runs: { webgl2: run('webgl2', 16384), webgpu: run('webgpu', 16384) }, parity: parity(16384, 16384) }] });
  assert.deepEqual(same.failures, ['Balmora east-bank: parity 16.7% of pixels differ > 10%']);
  // A record without distances (an older run) is judged as before.
  const old = r.abVerdict({ machine: 'arc', scenes: [{ scene: 'Balmora', runs: {}, parity: [{ spot: 'river', ssim: 0.99, diffShare: 0.01, poseApart: 0, pass: true, reasons: [] }] }] });
  assert.deepEqual(old.failures, []);
});

test('OT3-1008 wiring: s989 pins the ceiling after the sky wait, reads each shot\'s distance; the acceptance runs pin too', opts, () => {
  const s = readFileSync(join(WB, 'mp-scenarios', 's989-renderer-ab.mjs'), 'utf8');
  const at = (x: string) => { const i = s.indexOf(x); assert.ok(i >= 0, x); return i; };
  assert.ok(at('await ctx.sleep(WEATHER_S * 1000);') < at("await pinViewDistance(ctx, c, { to: 'max' })"), 'the pin comes after the sky wait');
  assert.ok(at("await pinViewDistance(ctx, c, { to: 'max' })") < at('for (const v of sc.views) {'), 'the pin comes before the first view');
  srcMatch(s, /if \(!pin\.ok\) run\.problems\.push\(pin\.problem\);/);
  srcMatch(s, /run\.viewDistFree = \{ vd: pin\.free\.vd, why: pin\.free\.raw, ceiling: pin\.free\.ceiling \};/);
  assert.ok(at('const vdShot = await viewDistNow(c);') < at('await c.screenshot(png);'));
  srcMatch(s, /viewDist: \{ webgl2: sa\.viewDist \?\? null, webgpu: sb\.viewDist \?\? null \}/);
  const fp = readFileSync(join(WB, 'mp-scenarios', '_fixedpose.mjs'), 'utf8');
  srcMatch(fp, /await c\.cmd\(`vdpin:\$\{to\}`\)/);
  srcMatch(fp, /if \(pinLanded\(v, to\)\) return \{ ok: true/);
  const ab = readFileSync(join(WB, 'mp-scenarios', '_abrun.mjs'), 'utf8');
  const sw = (ab.match(/export async function sameWorld[\s\S]*?\n\}/) ?? [''])[0];
  srcMatch(sw, /await pinViewDistance\(ctx, c, \{ to: 'max' \}\)/);
  srcMatch(sw, /if \(!pin\.ok\) problems\.push\(pin\.problem\);/);
  // The engine half: the hook is a test hook, and the controller holds a pin (Lua runner: OT3-1008).
  const plPath = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua');
  if (!existsSync(plPath)) return;
  const pl = readFileSync(plPath, 'utf8');
  const hooks = pl.split('-- @testhook begin').slice(1).map((b) => b.split('-- @testhook end')[0] ?? '');
  assert.ok(hooks.some((b) => b.includes("cmd:match('^vdpin:(%w+)$')")), "player.lua's vdpin: is not inside a @testhook block");
});

// OT3-1065 (low tier interiors): s989 had only outdoor views, so nothing could time a room.
test('s989 has rooms, asked for by name: entered through drawup.mjs\'s doors, the views from where the door leads', opts, async () => {
  const r = await load();
  const d: Any = await import(join(WB, 'drawup.mjs'));
  const plan = r.abPlan(['Balmora Mages Guild', 'Vivec Waistworks']);
  for (const [i, place] of ['balmora-mages', 'vivec-waistworks'].entries()) {
    const want = d.placeNamed(place).interior;
    assert.deepEqual(plan[i].interior, want);
    for (const v of plan[i].views) assert.deepEqual([v.x, v.y, v.z], [want.outside.x, want.outside.y, want.outside.z], `${place} ${v.name} starts at the door`);
  }
  assert.deepEqual(plan.map((p: Any) => p.start), ['Balmora', 'Vivec']);
  assert.ok(!('interior' in r.abPlan(['Balmora'])[0]), 'an outdoor scene is as before');
  const s = readFileSync(join(WB, 'mp-scenarios', 's989-renderer-ab.mjs'), 'utf8');
  srcMatch(s, /startCell: sc\.start \?\? scene, renderer,/);
  srcMatch(s, /await enterDoor\(ctx, c, sc\.interior\);\n\s*await ctx\.sleep\(2000\);\n\s*const at = await poseNow\(c\);\n\s*views = views\.map\(\(v\) => \(\{ \.\.\.v, x: at\.x, y: at\.y, z: at\.z \}\)\);/);
  srcMatch(s, /for \(const v of views\) \{/);
  srcMatch(s, /MEASURE_SCENES \?\? 'Seyda Neen;Balmora;Vivec'/, 'the default run is unchanged');
});

// OT3-1670 / OT3-1065 item 45: s989 takes MEASURE_AB_WEATHER (Clear by default) and logs one S989_WX line per
// view, so hotfix 13's Clear / Overcast / Overcast ?wxlight=0 runs are read by machine (gfx-batch-read.mjs 45).
test('OT3-1073: s989 measures the ground with its normal maps on: the land is let go of and built again', opts, async () => {
  const r = await import(join(ROOT, 'wasm-build', 'renderer-ab.mjs'));
  const [g] = r.abPlan(['ghostgate']);
  assert.deepEqual([g.scene, g.ref, g.regions, g.views.map((v: Any) => v.name)], ['Ghostgate', 'assantushansar', ['Ashlands Region'], ['south', 'ground']]);
  for (const sc of r.abPlan(['Seyda Neen', 'Balmora', 'Vivec', 'Ghostgate'])) for (const v of sc.views) {
    const a = r.awayFrom(v);
    assert.ok(Math.max(Math.abs(a.x - v.x), Math.abs(a.y - v.y)) > 3 * 8192, `${sc.scene}: outside the cells around the spot`);
  }
  const s = readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', 's989-renderer-ab.mjs'), 'utf8');
  srcMatch(s, /if \(GENMAPS && firstAtSpot && !sc\.interior\) \{\n\s+await reachPose\(.*\n\s+made = await rebuildLand\(/);
  // three reads alike 6 s apart, and none but 0 with maps held: a full budget empties the queue too
  srcMatch(s, /quiet = g && g\.queued === 0 && g\.maps > 0 && g\.maps === now\?\.maps \? quiet \+ 1 : 0;/);
  srcMatch(s, /if \(g\.maps > made\.maps\) made\.problems\.push\(/, 'looked at again after the return');
  srcMatch(s, /for \(const x of made\.problems\) run\.problems\.push\(/);
  srcMatch(readFileSync(join(ROOT, 'openmw', 'components', 'resource', 'generatedmaps.cpp'), 'utf8'), /"Generated maps: budget of/, 'the line BUDGET_RE looks for');
  srcMatch(s, /genMaps=\$\{gen\?\.maps \?\? 'none'\} genQueued=/);
});

test('OT3-1670 s989 weather knob: MEASURE_AB_WEATHER files the named weather and each view logs an S989_WX line', opts, () => {
  const s = readFileSync(join(WB, 'mp-scenarios', 's989-renderer-ab.mjs'), 'utf8');
  srcMatch(s, /process\.env\.MEASURE_AB_WEATHER \|\| 'clear'/);
  srcMatch(s, /forceWeather\(ctx, c, sc\.regions, WX_ID, sc\.ref\)/);
  srcNoMatch(s, /forceWeather\(ctx, c, sc\.regions, AB_WEATHER,/);
  srcMatch(s, /ctx\.log\(`S989_WX \$\{WX_NAME\} \$\{renderer\} /);
  srcMatch(s, /keepMiss=\$\{wgpuPerf\?\.keepMiss \?\? 'NaN'\} keptDraws=/);
  srcMatch(s, /window\.__omwGlPerf/);
  srcMatch(s, /weather: WX_NAME, thresholds/);
  const ids = s.match(/const AB_WX_IDS = (\{[^}]*\});/);
  assert.ok(ids, 'AB_WX_IDS is defined');
  const table = new Function(`return ${ids[1]};`)() as Record<string, number>;
  assert.equal(table.clear, 0);
  assert.equal(table.overcast, 3);
});

test('OT3-2635: a view says why its draws were not kept, s2005 and s2009 print it', opts, async () => {
  const { keptNote } = await load();
  // s2009 edge-night on high, 65b8c54f, 2026-12-23: the counters as the engine publishes them.
  const p = { frame: 4561, leaves: 1543, keptDraws: 1452.2, unkept: 'moved=46.7 value=36.0 kind=7.0 new=1.1', keepMiss: 3.43, keepGeometry: 3.43, keepChain: 0, keepTexture: 0,
    keepUniform: 0, keepScene: 0, keepRecords: 4, keptHeld: 0, graphMade: 51, graphNodes: 835 };
  const lines = ['[gpu] perf frame 456 (1 frames) geometryUploads=99.00 x', '[gpu] perf frame 4561 (105 frames, 5.0 s): per frame draws=1645.0 geometryUploads=23.43 opaqueDepth=1.00'];
  assert.equal(keptNote(p, lines), '1452.2 of 1543 kept, 90.8 not, 100% of them with a reason: moved=46.7 value=36.0 kind=7.0 new=1.1; '
    + 'refused a frame 3.4: geometry 3.4, chain 0, texture 0, uniform 0, scene 0; new records 4, kept after a look 0; state nodes made anew 51 of 835; re-skinned meshes 23.4, moved 2 for each');
  assert.match(keptNote({ ...p, unkept: 'moved=20.0' }, []), / 22% of them with a reason: moved=20\.0;.* of 835$/, 'what has no reason shows; no line of that window, no count of meshes');
  assert.match(keptNote({ ...p, unkept: undefined, graphNodes: undefined }), /90\.8 not \(this build gives no reasons\);.*kept after a look 0$/);
  assert.match(keptNote({ ...p, keptDraws: 1543, unkept: '' }), / 0 not, 100% of them with a reason: none;/);
  for (const none of [null, undefined, { draws: 5 }, { leaves: 0, keptDraws: 0 }]) assert.equal(keptNote(none), null, 'WebGL2, or no window yet');
  for (const s of ['s2005-light-looks-ab.mjs', 's2009-outdoor-looks-ab.mjs'])
    srcMatch(readFileSync(join(WB, 'mp-scenarios', s), 'utf8'), /const kept = keptNote\([^\n]*c\.logMatches\(\/\\\[gpu\\\] perf frame \/\)\);\n\s*if \(kept\) ctx\.log\(`  KEPT /);
});
