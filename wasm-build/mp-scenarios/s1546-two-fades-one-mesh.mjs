// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// DRAFT (OT3-1065 pass 75), NOT IN wasm-build/mp-scenarios: it joins no sweep until the coordinator
// copies it there under a free id (s1546 is a placeholder: check `ls wasm-build/mp-scenarios | grep ^s1546`
// first; duplicate ids are fatal). WRITTEN WITHOUT A RUN.
//
// s1546 (OT3-1538, the per-instance half, 9f5cc2bc3): ONE FADING COPY OF A NIF MUST NOT FADE THE
// OTHER COPIES. 82dc48752 wrote AlphaController's faded diffuse into the osg_FrontMaterial_diffuse
// uniform that ShaderVisitor put on the TEMPLATE stateset, which every instance of the NIF shares, so
// two live copies of one effect drew at one alpha (whichever controller ran last that frame).
// 9f5cc2bc3 gives each controller its own uniform. s1545 proves the TransparencyUpdater half; this one
// proves this half.
//
// THE MESH (pass 75 BSA/ESM scan, Morrowind.bsa): e\magic_cast_restore.nif, the Restoration cast static
// (VFX_RestorationCast, MGEF 69-78 and 90-100). One NiAlphaController, flags 12 (active, CLAMP),
// 0 -> 1.067 s, NiFloatData quadratic keys (0.0, 1.0) (1.07, 0.0): a one-shot fade 1 -> 0 over 1.07 s.
// The widest alpha span among the cast statics (magic_cast_myst: 0 -> 0.75 -> 0; the hit statics are
// mostly a plateau: magic_hit_rest holds 1.0 from 0.33 to 1.4 s). It is a one-shot effect, so the
// brief's "1.5 s apart" would never overlap: the casts here are STAGGER_MS = 500 apart, which gives
// ~0.57 s of overlap in which the two copies should sit ~0.47 apart in alpha.
//
// WHY THREE CLIENTS: one actor cannot show two copies apart (they overlap on one body), and a placed
// VFX static runs its clamp controller on the global frame time, so two placed copies would agree even
// on the fixed code. Two casters each get their own copy (addEffect resets an EffectAnimationTime per
// effect): A and C cast `hearth heal` (retail SPEL, self, Restore Health, castStatic
// VFX_RestorationCast); B watches their puppets (MP_CastFx in puppet.lua: the spellcast animation plus
// anim.addVfx of the cast static) from first person, A on the left half of the frame, C on the right.
//
// THE METRIC (the casting animation moves the body too, so a raw difference is not the effect alone):
// each burst is a train of B screenshots for BURST_MS after the first press, timestamped. Per region
// (left = A, right = C), D(t) = sum |X - ref| over the region's mask (every pixel any burst frame
// moves by more than MASK_D), normalised by the SOLO run's peak, the time axis zeroed at the region's
// onset (first frame >= ONSET of the peak). Runs, all at one pose:
//   soloA1, soloA2  A casts alone, twice: the noise floor   noise = mean |a1(t) - a2(t)| over WINDOW
//   soloC           C casts alone
//   pair            A casts, C casts STAGGER_MS later
// Alone, each copy is right on both codes (one instance). In the pair the fixed code draws each copy
// as it drew alone (pair curve = solo curve); the old code overwrites one copy's alpha with the
// other's during the overlap, so one region leaves its solo curve by ~0.3-0.5 (A brighter if C's
// controller runs last, C dimmer if A's does). The animation and the hit static (magic_hit_rest) are in
// both the solo and the pair curves, so they cancel.
//
// Reference frames (OT3-1538, proof run f694ab05): every burst is judged against its OWN reference,
// a screenshot of B taken just before that run's first press (casters in place, still), not against
// the plate. The plate is taken ~10 s before soloA1 and the runs follow every ~7 s; the sky over the
// street (the control strip) kept moving -- clouds scroll and the light follows the game clock -- so
// the strip's distance from the plate grew with wall time (9.7, 14.3, 17.4, 19.7 in soloA1, soloA2,
// soloC, pair; the retry 9.6, 14.1, 17.3, 19.1), and the same drift leaked into the masks (A 25918 px)
// and the onsets (stagger 0 ms: both regions were "on" from frame 0). The plate is still written, for
// the record. CONTROL_D stays 6: a burst is 2.2 s, and the strip now measures the scene within it.
//
// PASS:
//   - each region's mask >= MIN_MASK px, the control box (the wall between the casters, CONTROL_BOX) within CONTROL_D of the
//     run's reference in every frame, the measured stagger (C onset - A onset) in [250, 900] ms (else the timing
//     did not happen as planned: a retime, not a verdict)
//   - noise <= NOISE_MAX (0.10): the burst is repeatable enough to judge
//   - err(A) = mean |pairA(t) - soloA(t)| over WINDOW <= PAIR_MAX (0.15); the same for C
//     (old code: >= 0.25 in at least one region)
//   - no shader compile/link errors in B's console
// On the run's own renderer, or S1546_RENDERER's (the bridge reads the per-instance uniform through leafUniform).
//
// Out, in wasm-build/harness-out/two-fades/: plate.png, <run>-<n>.png per burst frame (prunable),
// <run>-ref.png (each run's reference), masks.png, index.json (the four curves, onsets, noise, errors, control drift, poses).
//
//   SCENARIOS="s1546" [S1546_RENDERER=webgpu] ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 \
//     bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLine } from './_trib.mjs';
import { RETAIL } from './_phase.mjs';
import { FIRE_BITE, prepareCast } from './_spell.mjs';
import { decodePng, encodePng } from '../image-diff.mjs';
import { SERVER_RULES, faceCommand, shaderErrors } from '../look-ab.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 'two-fades');
// The run's own renderer (HARNESS_RENDERER, which the container sees as SMOKE_GL) unless S1546_RENDERER names one.
const RENDERER = (process.env.S1546_RENDERER || process.env.SMOKE_GL || '').startsWith('webgpu') ? 'webgpu' : 'webgl2';
const QUERY = RENDERER === 'webgpu' ? 'renderer=webgpu' : '';
const BOOT = { retail: true, joinTimeoutMs: 420_000, startCell: 'Seyda Neen' };

export const windowSize = '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
export const serverRules = SERVER_RULES; // clock frozen, personal rest sky (s990)

const SPELL = 'hearth heal'; // retail, self, Restore Health 20-80 1 s, cost 13: castStatic VFX_RestorationCast
// THE DISCRIMINATOR (OT3-1538, docs/graphics-overhaul/effects-s1546-shared-fade-root-cause.md step 1): A casts a
// spell whose cast static is a DIFFERENT mesh (fire bite: Destruction, VFX_DestructCast, not magic_cast_restore.nif)
// while C casts hearth heal. A different NIF cannot share a uniform with C's copy, so if C still leaves its solo curve
// in pairX the measurement (overlap, mask) is at fault, not the engine.
export const SPELL_X = FIRE_BITE;
const STAGGER_MS = 500, BURST_MS = 2_200, COOLDOWN_MS = 4_000;
const MASK_D = 60, MIN_MASK = 800, CONTROL_D = 6, ONSET = 0.2;
const WINDOW = [0.45, 1.1]; // seconds after a region's onset: the overlap, where the old code diverges
const NOISE_MAX = 0.10, PAIR_MAX = 0.15, OVERLAP_MAX = 0.2;
export const WEATHER_SETTLE_MS = 90_000; // s990's MEASURE_LOOK_WEATHER_S: a weather transition runs ~67 s

// B on the canal's north bank looking south over the water at the north wall of Arrille's Tradehouse (y -69726);
// A and C on the street in front of it, GAP u ahead, SIDE u either side of the axis.
// B stood at the spawn looking along that street until 2026-12-22. The street is 200 u wide: 220 u to its right is
// the inside of the tradehouse (C behind its corner, and in the old control box), 220 u to its left the canal bed,
// 54 u under water. Heights and walls are Morrowind.esm's (LAND of -2,-9, the wall's windows).
// OT3-1538 (hotfix 13 run): at GAP 350 / SIDE 90 (180 u apart) A's additive burst spilled into C's half and C read
// 0.398 off its curve while A stayed on it. Spread: 440 u apart, 450 u out, each burst in its own part of the frame.
export const YAW = 180, GAP = 690, SIDE = 220;
export const B_AT = { x: -12030, y: -68960, z: 60 };
// Facing yaw (clockwise from north), forward is (sin, cos) and B's RIGHT is (cos, -sin): side > 0 is right.
// (The hotfix 10 proof, 4af9ae17, had the sign the other way: A stood on the right and C on the left, so
// the left-half mask "A" held C's cast and the run judged the wrong copy in each region.)
export const rightOf = (at, yaw, gap, side) => {
  const r = yaw * Math.PI / 180;
  return { x: at.x + gap * Math.sin(r) + side * Math.cos(r), y: at.y + gap * Math.cos(r) - side * Math.sin(r), z: at.z };
};
const ahead = (side) => rightOf(B_AT, YAW, GAP, side);
const A_AT = ahead(-SIDE), C_AT = ahead(SIDE); // A left, C right in B's view
const away = (p) => ({ x: p.x + 4000, y: p.y, z: p.z + 200 });
const snap = (p) => `snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}`;
const poseNow = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"').catch(() => 'null')) || 'null');

async function place(ctx, c, at) {
  for (let i = 0; i < 4; i++) {
    await c.cmd(snap(at));
    await ctx.sleep(1_500);
    const p = await poseNow(c);
    if (p && Math.hypot(p.x - at.x, p.y - at.y) <= 16) return p;
  }
  throw new Error(`${c.name}: not at ${JSON.stringify(at)} after 4 snaps (pose ${JSON.stringify(await poseNow(c))})`);
}

const d3 = (a, b, o) => Math.abs(a.data[o] - b.data[o]) + Math.abs(a.data[o + 1] - b.data[o + 1]) + Math.abs(a.data[o + 2] - b.data[o + 2]);
const load = (f) => decodePng(readFileSync(f));

// The control box: the tradehouse wall between the two casters, above the heads of whoever walks the street. A
// static surface. Proof 16cdd7c5 (OT3-1538): the old box, the top-middle strip, was sky and tree
// leaves, and the clouds scroll: within one 2.2 s burst it read 3.1-3.6 on the first frame and 5.7-8.8
// on the last in all 8 bursts of both tries, so the bar of 6 failed a still scene. The same frames read
// 0.05-0.18 on that wall, where a camera move or a weather change still reads tens.
export const CONTROL_BOX = { x0: 0.43, x1: 0.57, y0: 0.2, y1: 0.36 };
/** The control box: mean RGB distance of img from ref. */
export function stripDrift(img, ref, box = CONTROL_BOX) {
  const W = ref.width, H = ref.height;
  let s = 0, k = 0;
  for (let y = Math.floor(box.y0 * H); y < Math.ceil(box.y1 * H); y++) for (let x = Math.floor(box.x0 * W); x < Math.ceil(box.x1 * W); x++) { s += d3(img, ref, (y * W + x) * 4); k++; }
  return k ? s / k : 0;
}

/** The masks without what moves at rest: a pixel that changes (> d) in any frame of the calm burst
 *  (casters in place, nothing cast) is no cast's. Proof 16cdd7c5: the canal water in front of A and a
 *  passer-by on the left were most of mask A (35297 px; the noise between two identical solo casts
 *  0.307, A's pair error 0.455), while C's clean mask read 0.009. Returns the pixels removed. */
export function dropCalm(mask, calmFrames, calmRef, d = MASK_D) {
  const N = calmRef.width * calmRef.height;
  let dropped = 0;
  for (const img of calmFrames) for (let i = 0; i < N; i++) {
    if (d3(img, calmRef, i * 4) > d) for (const m of Object.values(mask)) if (m[i]) { m[i] = 0; dropped++; }
  }
  return dropped;
}

/** Pixels set in both masks: taken out of both (somebody walking by is in both solo bursts, and one burst's rim
 *  inside the other's region sums) and counted. */
export function dropShared(m1, m2) {
  let n = 0;
  for (let i = 0; i < m1.length; i++) if (m1[i] && m2[i]) { m1[i] = 0; m2[i] = 0; n++; }
  return n;
}

/** Screenshots of B as fast as CDP gives them, for BURST_MS from t0 (ms, Date.now()). */
async function burst(b, run, t0) {
  const frames = [];
  for (let n = 0; Date.now() - t0 < BURST_MS; n++) {
    const file = join(OUT, `${RENDERER}-${run}-${n}.png`);
    const t = Date.now() - t0; // request time: the capture lands within one frame of it
    await b.screenshot(file);
    frames.push({ t, file });
  }
  return frames;
}

/** A self cast through the engine's own path (the spell stance, the use key). Pool refilled first. */
async function press(c) {
  await c.cmd(`setmp:${c.mpPool}`);
  await c.cmd('press:500');
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  mkdirSync(OUT, { recursive: true });
  const a = await ctx.launchClient('fades-a', QUERY, BOOT);
  const c = await ctx.launchClient('fades-c', QUERY, BOOT);
  const b = await ctx.launchClient('fades-b', QUERY, BOOT);
  for (const x of [a, c, b]) await x.waitFor('window.omw.state.journalSynced === "true"', 300_000, `${x.name}: joined`);
  // THE FIRST-JOIN TOUR ("You are in the world") is a modal over the middle of a fresh character's screen, where
  // the friend stands: s1545 on f694ab05 photographed it in every frame (mask 0 and 26 px, both tries). Closed by
  // its x, as a player would, before any frame is taken.
  for (const x of [a, c, b]) await x.dismissTour();
  // Clear sky, filed and SETTLED before any frame. The hotfix 10 proof (4af9ae17) took the plate seconds
  // after the ChangeWeather: the sky was still in its transition (0.015/s, ~67 s, s990 waits 90 s) and
  // rain streaked every frame, so the control strip moved 7-59 and rain filled both masks (stagger 0).
  await runLine(ctx, b, 'fargoth', 'ChangeWeather "Bitter Coast Region" 0');
  await b.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf("w:bitter coast region=0") >= 0`, 30_000, 'B: the clear sky filed');
  const weather0 = Date.now();
  for (const x of [a, c, b]) { await x.cmd('stance:none').catch(() => {}); await runLine(ctx, x, 'fargoth', 'DisableVanityMode'); }
  await runLine(ctx, b, 'fargoth', 'PCForce1stPerson');

  const bAt = await place(ctx, b, B_AT);
  await b.cmd(faceCommand(bAt, YAW, 0));
  await ctx.sleep(1_000);
  const bPose = await poseNow(b);
  const n0 = b.logMatches(/./).length;

  // Casters ready (spell stance held through every run, so the stance change is not in any burst),
  // facing B. The plate is taken with both away.
  for (const [x, at] of [[a, A_AT], [c, C_AT]]) {
    const p = await place(ctx, x, at);
    await prepareCast(x, ctx, SPELL, 'restoration');
    await x.cmd(faceCommand(p, YAW + 180, 0));
  }
  for (const [x, at] of [[a, A_AT], [c, C_AT]]) await place(ctx, x, away(at));
  await ctx.sleep(4_000);
  await ctx.sleep(Math.max(0, WEATHER_SETTLE_MS - (Date.now() - weather0)));
  const plateFile = join(OUT, `${RENDERER}-plate.png`);
  await b.screenshot(plateFile);
  const plate = load(plateFile);
  for (const [x, at] of [[a, A_AT], [c, C_AT]]) { const p = await place(ctx, x, at); await x.cmd(faceCommand(p, YAW + 180, 0)); }
  await ctx.sleep(4_000);

  const runs = {};
  // The calm burst: the same 2.2 s with nothing cast, what the scene does on its own (dropCalm).
  const calmRef = join(OUT, `${RENDERER}-calm-ref.png`);
  await b.screenshot(calmRef);
  const calm = { ref: calmRef, frames: await burst(b, 'calm', Date.now()) };
  await ctx.sleep(1_000);
  const once = async (name, first, second) => {
    const refFile = join(OUT, `${RENDERER}-${name}-ref.png`);
    await b.screenshot(refFile); // this run's reference: casters in place, nothing cast yet
    const t0 = Date.now();
    await press(first);
    const shots = burst(b, name, t0);
    if (second) { await ctx.sleep(Math.max(0, STAGGER_MS - (Date.now() - t0))); await press(second); }
    runs[name] = { ref: refFile, frames: await shots };
    await ctx.sleep(COOLDOWN_MS);
  };
  await once('soloA1', a);
  await once('soloA2', a);
  await once('soloC', c);
  await once('pair', a, c);
  // The discriminator: A switches to a spell with another cast mesh; soloX gives its region, pairX judges C beside it.
  await prepareCast(a, ctx, SPELL_X, 'destruction');
  { const p = await place(ctx, a, A_AT); await a.cmd(faceCommand(p, YAW + 180, 0)); }
  await ctx.sleep(2_000);
  await once('soloX', a);
  await once('pairX', a, c);

  // Masks: each region from its OWN solo runs only (OT3-1538: the old half-frame masks over every run took A's rim
  // into C's region), less what moved in the calm burst; what two regions share is in neither. The control box is the wall
  // (CONTROL_BOX; the sky strip scrolled with the clouds).
  const W = plate.width, H = plate.height, N = W * H;
  const imgs = Object.fromEntries(Object.entries(runs).map(([k, r]) => [k, r.frames.map((f) => ({ t: f.t, img: load(f.file) }))]));
  const refs = Object.fromEntries(Object.entries(runs).map(([k, r]) => [k, load(r.ref)]));
  const mask = { A: new Uint8Array(N), C: new Uint8Array(N), X: new Uint8Array(N) };
  const MASK_RUNS = { A: ['soloA1', 'soloA2'], C: ['soloC'], X: ['soloX'] };
  for (const [region, names] of Object.entries(MASK_RUNS)) for (const k of names) for (const { img } of imgs[k]) for (let i = 0; i < N; i++) {
    if (d3(img, refs[k], i * 4) > MASK_D) mask[region][i] = 1;
  }
  const overlap = { AC: dropShared(mask.A, mask.C), XC: dropShared(mask.X, mask.C) };
  const calmDropped = dropCalm(mask, calm.frames.map((f) => load(f.file)), load(calm.ref));
  const size = { A: mask.A.reduce((s, v) => s + v, 0), C: mask.C.reduce((s, v) => s + v, 0), X: mask.X.reduce((s, v) => s + v, 0) };
  const mimg = { width: W, height: H, data: Buffer.alloc(N * 4) };
  for (let i = 0; i < N; i++) mimg.data.set([mask.A[i] ? 255 : 0, mask.C[i] ? 255 : 0, mask.X[i] ? 255 : 0, 255], i * 4);
  writeFileSync(join(OUT, `${RENDERER}-masks.png`), encodePng(mimg));
  const D = (img, ref, m) => { let s = 0; for (let i = 0; i < N; i++) if (m[i]) s += d3(img, ref, i * 4); return s; };

  /** A region's curve in a run: [{t (s since onset), v (normalised)}], its onset (ms since t0). */
  const curve = (run, region, peak) => {
    const raw = imgs[run].map(({ t, img }) => ({ t, v: D(img, refs[run], mask[region]) / peak }));
    const on = raw.find((p) => p.v >= ONSET);
    return { onset: on ? on.t : null, pts: on ? raw.map((p) => ({ t: (p.t - on.t) / 1000, v: p.v })) : [] };
  };
  const peakOf = (run, region) => Math.max(...imgs[run].map(({ img }) => D(img, refs[run], mask[region])), 1);
  const at = (pts, t) => { // linear interpolation
    for (let i = 1; i < pts.length; i++) if (pts[i].t >= t) {
      const p = pts[i - 1], q = pts[i];
      return q.t === p.t ? q.v : p.v + (q.v - p.v) * (t - p.t) / (q.t - p.t);
    }
    return null;
  };
  const meanErr = (x, y) => {
    const ts = x.pts.map((p) => p.t).filter((t) => t >= WINDOW[0] && t <= WINDOW[1]);
    const d = ts.map((t) => [at(x.pts, t), at(y.pts, t)]).filter(([u, v]) => u !== null && v !== null).map(([u, v]) => Math.abs(u - v));
    return d.length ? Number((d.reduce((s, v) => s + v, 0) / d.length).toFixed(3)) : null;
  };
  const pkA = peakOf('soloA1', 'A'), pkC = peakOf('soloC', 'C'), pkX = peakOf('soloX', 'X');
  const cur = {
    soloA1: curve('soloA1', 'A', pkA), soloA2: curve('soloA2', 'A', pkA), soloC: curve('soloC', 'C', pkC),
    pairA: curve('pair', 'A', pkA), pairC: curve('pair', 'C', pkC),
    soloX: curve('soloX', 'X', pkX), pairXA: curve('pairX', 'X', pkX), pairXC: curve('pairX', 'C', pkC),
  };
  const noise = meanErr(cur.soloA1, cur.soloA2);
  const err = { A: meanErr(cur.pairA, cur.soloA1), C: meanErr(cur.pairC, cur.soloC) };
  const errX = { C: meanErr(cur.pairXC, cur.soloC) }; // the discriminator: C beside a DIFFERENT mesh
  const stagger = cur.pairA.onset !== null && cur.pairC.onset !== null ? cur.pairC.onset - cur.pairA.onset : null;
  const staggerX = cur.pairXA.onset !== null && cur.pairXC.onset !== null ? cur.pairXC.onset - cur.pairXA.onset : null;
  const drifts = Object.fromEntries(Object.entries(imgs).map(([k, fr]) => [k, Number(Math.max(...fr.map(({ img }) => stripDrift(img, refs[k]))).toFixed(2))]));
  const shaders = shaderErrors(b.logMatches(/./).slice(n0));
  const bEnd = await poseNow(b);
  const rec = { renderer: RENDERER, mask: size, frames: Object.fromEntries(Object.entries(runs).map(([k, v]) => [k, v.frames.length])), stagger, staggerX, noise, err, errX, overlap, drifts, shaders, bPose, bEnd, curves: cur };
  writeFileSync(join(OUT, `${RENDERER}-index.json`), JSON.stringify(rec, null, 2));
  ctx.log(`two fades (${RENDERER}): masks A ${size.A} C ${size.C} px X ${size.X} (calm burst removed ${calmDropped}; overlap A/C ${overlap.AC} X/C ${overlap.XC}); stagger ${stagger} ms, pairX ${staggerX} ms; noise ${noise}; pair vs solo A ${err.A} C ${err.C}; pairX (other mesh) C ${errX.C}; drift ${JSON.stringify(drifts)}`);

  assert.ok(bEnd && bPose && Math.abs(bEnd.x - bPose.x) < 8 && Math.abs(bEnd.y - bPose.y) < 8, `B's camera moved: ${JSON.stringify({ bPose, bEnd })}`);
  assert.ok(size.A >= MIN_MASK && size.C >= MIN_MASK && size.X >= MIN_MASK, `a cast covers too little of B's frame (A ${size.A}, C ${size.C}, X ${size.X} < ${MIN_MASK} px): not in view or no cast seen`);
  assert.ok(overlap.AC <= OVERLAP_MAX * size.C && overlap.XC <= OVERLAP_MAX * size.C, `the casters' regions overlap (A/C ${overlap.AC}, X/C ${overlap.XC} px of C's ${size.C}): one burst lights the other's region, spread SIDE/GAP, no verdict`);
  for (const [k, v] of Object.entries(drifts)) assert.ok(v <= CONTROL_D, `the control strip moved ${v} in ${k} (> ${CONTROL_D}): the scene changed`);
  assert.equal(shaders.length, 0, `shader errors in B's console: ${shaders.slice(0, 3).join(' | ')}`);
  assert.ok(stagger !== null && stagger >= 250 && stagger <= 900, `the two casts landed ${stagger} ms apart (want 250-900): retime STAGGER_MS, no verdict`);
  assert.ok(staggerX !== null && staggerX >= 250 && staggerX <= 900, `pairX: the two casts landed ${staggerX} ms apart (want 250-900): retime STAGGER_MS, no verdict`);
  assert.ok(noise !== null && noise <= NOISE_MAX, `two solo casts of A differ by ${noise} (> ${NOISE_MAX}): the burst is too jittery to judge`);
  // The discriminator first: with a DIFFERENT mesh beside it nothing can share C's alpha, so C off its curve here is
  // the measurement's fault, not OT3-1538's.
  assert.ok(errX.C !== null && errX.C <= PAIR_MAX, `C drew ${errX.C} off its solo curve beside A's DIFFERENT cast mesh (> ${PAIR_MAX}): the measurement is at fault (overlap/mask), not a shared alpha; no OT3-1538 verdict`);
  // The real OT3-1538 check: the shared-mesh pair.
  assert.ok(err.A !== null && err.A <= PAIR_MAX, `A's cast effect drew ${err.A} off its solo curve while C's copy of the same NIF faded beside it (> ${PAIR_MAX}): the copies share an alpha (OT3-1538, 9f5cc2bc3) on ${RENDERER}`);
  assert.ok(err.C !== null && err.C <= PAIR_MAX, `C's cast effect drew ${err.C} off its solo curve while A's copy faded beside it (> ${PAIR_MAX}): the copies share an alpha (OT3-1538, 9f5cc2bc3) on ${RENDERER}`);
}
