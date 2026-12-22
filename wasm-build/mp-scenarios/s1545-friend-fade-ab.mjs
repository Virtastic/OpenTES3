// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// DRAFT (OT3-1065 pass 74), NOT IN wasm-build/mp-scenarios: it joins no sweep until the coordinator
// copies it there under a free id (s1545 is a placeholder: check `ls wasm-build/mp-scenarios | grep ^s1545`
// first; duplicate ids are fatal). WRITTEN WITHOUT A RUN.
//
// s1545 (OT3-1538): THE VISUAL PROOF OF HOTFIX 9'S RUNTIME TRANSPARENCY. Before 82dc48752 the web
// shaders read osg_FrontMaterial_* uniforms that TransparencyUpdater never wrote, so an invisible or
// chameleoned actor was drawn SOLID on WebGL2 and WebGPU (desktop: alpha 0.05 / 1 - n/100).
// 9f5cc2bc3 then made the AlphaController half per instance. This scenario proves the
// TransparencyUpdater half end to end on the one path players meet: a FRIEND's puppet.
//
// Two retail clients, the managed sim peer, noon, Clear, clock frozen (s990's SERVER_RULES). A stands
// ~350 u in front of B in Seyda Neen, still, B in first person looking at A. B takes four frames at one
// pose:
//   plate  A snapped 4000 u away (the background without A)
//   solid  A back, no effect
//   cham   A after casting a minted self spell of Chameleon 50 for 60 s (s156's castSelf: the spell
//          stance and the use key on A's engine; a temporary effect, so identity.lua ships it and
//          avatars.lua VISIBLE_EFFECT puts it on B's puppet of A, checked before the frame)
//   invis  A after a minted Invisibility 100 for 60 s, cham dispelled first
//   after  A after both are dispelled
// (Proof run 4af9ae17: the first draft used `Player->Cast "<spell>" Player`, which on the player only
// SELECTS the spell (OpCast, vanilla too): no effect was ever applied and every frame was A solid.)
// A fixed magnitude: the minted record has no roll, so the threshold below is set for 50.
//
// THE METRIC (no projection needed): the mask is every pixel where solid differs from plate by more
// than MASK_D (summed |dRGB|): A's body as B sees it. Over that mask, the apparent opacity of a frame X
// is   op(X) = sum |X - plate| / sum |solid - plate|   (1 = drawn solid, 0 = not drawn). Alpha blending
// is linear in the pre-gamma colour; the post-gamma frame bends it, so the bounds are loose on purpose.
// A control box away from A (CONTROL: the lower left quarter, street and walls below the horizon) must
// stay within CONTROL_D of the frame's plate: a moving NPC, a weather change or a global fade (a
// shared-uniform leak like the one 9f5cc2bc3 fixed) shows there.
//
// PLATES (OT3-1538, the flaw pass 131 found in s1546's proof run f694ab05): every frame X has its OWN
// plate, taken right after X by snapping A away (the effect stays on A; the next step snaps A back), so
// the plate and X are ~8 s apart, not up to a minute. One plate from before all four frames let the sky
// drift (clouds scroll even with the clock frozen) into the mask (sky behind A's outline counted as A),
// into op (|X - plate| over sky pixels reads as a drawn A: an invisible A would look half solid) and
// into the old control box, the upper left quarter, which at pitch 0 is mostly sky (s1546 read 9.7 to
// 19.7 there against a bound of 6, growing with wall time). The control box is now below the horizon.
//   mask   = |solid - plate(solid)| > MASK_D
//   op(X)  = sum |X - plate(X)| / sum |solid - plate(solid)| over the mask
//
// PASS:
//   - mask >= MIN_MASK pixels (A is in frame and visibly drawn) and the control box steady
//   - op(cham)  <= CHAM_MAX (0.80)   desktop: 0.5 on a puppet (1 - 50/100)    old code: ~1.0
//   - op(invis) <= INVIS_MAX (0.25)  desktop: 0.05 on a non-local actor       old code: ~1.0
//   - op(after) >= AFTER_MIN (0.70)  the fade comes off (no stuck OVERRIDE uniform)
//   - op(cham)  >= CHAM_MIN (0.15)   Chameleon is a fade, not a vanish (a 0-alpha write would also
//                                    pass the first assert)
//   - B's own view: B's console has no shader compile/link errors (look-ab.mjs shaderErrors)
// Run both renderers: the default (WebGL2) and `?renderer=webgpu` (the WebGPU bridge's leafUniform
// OVERRIDE honouring is part of 82dc48752) by S1545_RENDERER=webgpu, or one boot each when the
// coordinator lifts this into s990's plan.
//
// Out, in wasm-build/harness-out/friend-fade/: solid/cham/invis/after.png and each one's <name>-plate.png,
// mask.png, index.json
// (op per frame, mask size, control drift, A's pose read back each time).
//
//   SCENARIOS="s1545" [S1545_RENDERER=webgpu] ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 \
//     bash ci/jenkins/run-harness.sh
//
// NOT COVERED HERE (AlphaController half, 9f5cc2bc3): two instances of one NIF with a
// NiAlphaController, one fading while the other holds. Pass 73's BSA scan names the candidates; the
// cheap form is A and B each casting the same spell 1.5 s apart while B looks at A in third person
// (both cast VFX are one NIF; on the old code both fade in lockstep). Pick the NIF with an alpha key
// span >= 0.5 before writing it: a later draft.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLine } from './_trib.mjs'; // weather, vanity, first person
import { RETAIL } from './_phase.mjs';
import { decodePng, encodePng } from '../image-diff.mjs';
import { SERVER_RULES, SPOTS, faceCommand, shaderErrors } from '../look-ab.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 'friend-fade');
const RENDERER = process.env.S1545_RENDERER === 'webgpu' ? 'webgpu' : 'webgl2';
const QUERY = RENDERER === 'webgpu' ? 'renderer=webgpu' : '';
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

export const windowSize = '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const serverRules = SERVER_RULES; // clock frozen, personal rest sky (s990)

const MASK_D = 60, MIN_MASK = 1500, CONTROL_D = 6;
// AFTER_MIN: the idle sway alone leaves a solid A at ~0.84 of the solid frame (4af9ae17, A's box).
const CHAM_MAX = 0.80, CHAM_MIN = 0.15, INVIS_MAX = 0.25, AFTER_MIN = 0.70;
const SETTLE_MS = 6_000; // the fade ramps (ghosts.lua steps; TransparencyUpdater applies per frame)

// B at the spawn, A 350 u east-north-east along the street view's yaw (look-ab VIEWS.street).
const YAW = 78.7, GAP = 350;
const B_AT = { ...SPOTS.spawn };
const A_AT = { x: B_AT.x + GAP * Math.sin(YAW * Math.PI / 180), y: B_AT.y + GAP * Math.cos(YAW * Math.PI / 180), z: B_AT.z };
const A_AWAY = { x: A_AT.x + 4000, y: A_AT.y, z: A_AT.z + 200 };
const snap = (p) => `snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}`;
const poseNow = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"').catch(() => 'null')) || 'null');
const consoleLines = (c) => c.logMatches(/./);

/** Placed at `at`, read back within 16 u. */
async function place(ctx, c, at) {
  for (let i = 0; i < 4; i++) {
    await c.cmd(snap(at));
    await ctx.sleep(1_500);
    const p = await poseNow(c);
    if (p && Math.hypot(p.x - at.x, p.y - at.y) <= 16) return p;
  }
  throw new Error(`${c.name}: not at ${JSON.stringify(at)} after 4 snaps (pose ${JSON.stringify(await poseNow(c))})`);
}

async function shot(ctx, b, name) {
  await ctx.sleep(SETTLE_MS);
  const file = join(OUT, `${RENDERER}-${name}.png`);
  await b.screenshot(file);
  return { file, img: decodePng(readFileSync(file)) };
}

const CHAM_MAG = 50;
const actives = async (c) => {
  await c.eval("if (window.omw.state) window.omw.state.actives = null; 'cleared';");
  await c.cmd('actives');
  await c.waitFor("typeof window.omw.state.actives === 'string'", 10_000, `${c.name}: actives answered`);
  return String(await c.eval('window.omw.state.actives')).split(',').filter(Boolean);
};
/** s156's cast: a minted one-effect self spell, learned and selected, the spell stance and the use key
 *  on A's own engine (a real cast, so the effect mirror carries it to every friend). Returns its id. */
export async function castSelf(ctx, c, effect, magnitude, seconds) {
  await c.eval("if (window.omw.state) { window.omw.state.mintedSpell = null; window.omw.state.actives = null; } 'cleared';");
  await c.cmd(`mintspell:${effect}:${magnitude}:${seconds}`);
  await c.waitFor("typeof window.omw.state.mintedSpell === 'string'", 10_000, `${c.name}: the spell was minted and selected`);
  const id = await c.eval('window.omw.state.mintedSpell');
  await c.waitFor(`Object.values(JSON.parse(window.omw.state.netRecords||"{}")).includes(${JSON.stringify(id)})`, 20_000, `${c.name}: the minted spell is registered with the server`);
  await c.cmd('setskill:illusion:65');
  const peerMp = String(await c.eval('window.omw.state.selfMagicka||""'));
  const mpBase = Number(peerMp.split('/')[1]) || 40;
  await c.cmd(`setmpbase:${mpBase + 60}`);
  await ctx.sleep(1_500);
  await c.cmd('setmp:300');
  if (peerMp.includes('/')) await c.waitFor(`Number(String(window.omw.state.selfMagicka||"0/0").split("/")[0]) >= ${mpBase + 55}`, 30_000, `${c.name}: the peer reports a pool that funds the cast`);
  await c.cmd('stance:spell');
  await ctx.sleep(700);
  let now = [];
  for (let attempt = 0; attempt < 3 && !now.includes(id); attempt++) {
    await c.cmd('press:500');
    await ctx.sleep(1_800);
    now = await actives(c);
  }
  if (!now.includes(id)) throw new Error(`${c.name}: the cast of ${effect} (${id}) did not take (actives: ${now})`);
  return id;
}
/** B's puppet of A carries `n` mirrored effects (avatars.lua VISIBLE_EFFECT) within 15 s. */
async function puppetCarries(ctx, b, idA, n, what) {
  const row = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(idA))}]||{})`;
  let seen = [];
  for (const by = Date.now() + 15_000; Date.now() < by; await ctx.sleep(500)) {
    seen = JSON.parse(String(await b.eval(`JSON.stringify(${row}.actives||[])`)));
    if (seen.length === n) return seen;
  }
  throw new Error(`B's puppet of A carries [${seen}], not ${what}: the effect relay, not the shader`);
}

/** OT3-1538 (pass 198): the relay landing (`actives`) is not the effect reaching the renderer. A puppet's
 *  mirrored Invisibility/Chameleon used to stop at the puppet seam (spelleffects.cpp) and never entered
 *  its MagicEffects, so setVisibility kept alpha 1. The test-hook `fade` row (mp.testActorFade) reads the
 *  engine's own numbers; wait for `ok(fade)` and return the row (logged into the index). */
async function puppetFade(ctx, b, idA, ok, what) {
  const row = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(idA))}]||{})`;
  let fade = null;
  for (const by = Date.now() + 10_000; Date.now() < by; await ctx.sleep(500)) {
    fade = JSON.parse(String(await b.eval(`JSON.stringify(${row}.fade||null)`)));
    if (fade && ok(fade)) return fade;
  }
  throw new Error(`B's puppet of A: engine fade ${JSON.stringify(fade)}, not ${what}: the effect stopped before MagicEffects/setAlpha (OT3-1538), not the shader`);
}

const d3 = (a, b, o) => Math.abs(a.data[o] - b.data[o]) + Math.abs(a.data[o + 1] - b.data[o + 1]) + Math.abs(a.data[o + 2] - b.data[o + 2]);

/** A's part of B's frame, as fractions of the frame: B faces A, so A stands in the middle fifth, from just
 *  above the nameplate down. Proof run 4af9ae17 (attempt 2): over the whole frame a quarter of the mask
 *  (2507 of 9938 px) was the tree tops and sky at the top edge, which sway between a frame and its plate:
 *  A with the effects gone read 0.726 (< AFTER_MIN) against solid. In this box: 0.844. */
export const A_BOX = { x0: 0.4, x1: 0.6, y0: 0.45, y1: 1 };
function maskOf(plate, solid, box = A_BOX) {
  const W = plate.width, H = plate.height, m = new Uint8Array(W * H);
  let size = 0;
  for (let y = Math.floor(H * box.y0); y < Math.ceil(H * box.y1); y++) {
    for (let x = Math.floor(W * box.x0); x < Math.ceil(W * box.x1); x++) {
      const i = y * W + x;
      if (d3(solid, plate, i * 4) > MASK_D) { m[i] = 1; size++; }
    }
  }
  return { m, size };
}
/** Apparent opacity of frame x against its own plate xp, scaled by solid against its own plate sp. */
export function opacity(sp, solid, xp, x, mask) {
  let num = 0, den = 0;
  for (let i = 0; i < mask.m.length; i++) if (mask.m[i]) { num += d3(x, xp, i * 4); den += d3(solid, sp, i * 4); }
  return den ? Number((num / den).toFixed(3)) : null;
}
/** Mean |dRGB| over the lower-left quarter: ground and walls below the horizon, away from A (mid-frame),
 *  never sky (the sky moves with wall time even with the clock frozen: s1546, f694ab05). */
export function controlDrift(plate, x) {
  const W = plate.width, H = plate.height;
  let s = 0, k = 0;
  for (let y = H >> 1; y < H; y++) for (let xx = 0; xx < W >> 2; xx++) { s += d3(x, plate, (y * W + xx) * 4); k++; }
  return Number((s / k).toFixed(2));
}
export { maskOf };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  mkdirSync(OUT, { recursive: true });
  const boot = { ...BOOT, startCell: 'Seyda Neen' };
  const a = await ctx.launchClient('fade-a', QUERY, boot);
  const b = await ctx.launchClient('fade-b', QUERY, boot);
  for (const c of [a, b]) await c.waitFor('window.omw.state.journalSynced === "true"', 300_000, `${c.name}: joined`);
  // THE FIRST-JOIN TOUR ("You are in the world") is a modal over the middle of a fresh character's screen, where
  // the friend stands: s1545 on f694ab05 photographed it in every frame (mask 0 and 26 px, both tries). Closed by
  // its x, as a player would, before any frame is taken.
  for (const c of [a, b]) await c.dismissTour();
  // Clear sky for both (s990's forced weather, the Bitter Coast region holds Seyda Neen).
  await runLine(ctx, b, 'fargoth', 'ChangeWeather "Bitter Coast Region" 0');
  for (const c of [a, b]) { await c.cmd('stance:none').catch(() => {}); await runLine(ctx, c, 'fargoth', 'DisableVanityMode'); }
  await runLine(ctx, b, 'fargoth', 'PCForce1stPerson');

  // B's camera: at the spawn, facing A's spot, chest height. Fixed for every frame.
  const bAt = await place(ctx, b, B_AT);
  await b.cmd(faceCommand(bAt, YAW, 0));
  await ctx.sleep(1_000);
  const bPose = await poseNow(b);
  const n0 = consoleLines(b).length;
  const idA = await a.eval('window.omw.state.playerId');

  // Each frame, then its own plate with A snapped away; A comes back (facing B) before the next step.
  const back = async () => { const p = await place(ctx, a, A_AT); await a.cmd(faceCommand(p, YAW + 180, 0)); return p; };
  const frame = async (name) => {
    const x = await shot(ctx, b, name);
    const aPose = await poseNow(a);
    await place(ctx, a, A_AWAY);
    const plate = await shot(ctx, b, `${name}-plate`);
    return { ...x, plate: plate.img, aPose };
  };
  await back();
  const solid = await frame('solid');

  // OT3-1538 (proof run 4af9ae17): `Player->Cast` on the PLAYER only selects the spell (OpCast,
  // vanilla too): the old steps never applied an effect, so every frame was A drawn solid. A now
  // casts for real, s156's way (a minted one-effect self spell, the spell stance and the use key), and
  // B's puppet of A must carry the effect before the frame, so a failure names the relay or the shader.
  await back();
  const chamId = await castSelf(ctx, a, 'chameleon', CHAM_MAG, 60);
  await a.cmd('stance:none').catch(() => {});
  await puppetCarries(ctx, b, idA, 1, 'Chameleon');
  const fadeCham = await puppetFade(ctx, b, idA, (f) => f.cham >= CHAM_MAG - 1 && f.alpha > 0 && f.alpha <= 0.55, `Chameleon ${CHAM_MAG} at alpha 0.5`);
  const cham = await frame('cham');

  await back();
  await a.cmd(`dispel:${chamId}`);
  await puppetCarries(ctx, b, idA, 0, 'nothing (Chameleon dispelled)');
  const invisId = await castSelf(ctx, a, 'invisibility', 100, 60);
  await a.cmd('stance:none').catch(() => {});
  await puppetCarries(ctx, b, idA, 1, 'Invisibility');
  const fadeInvis = await puppetFade(ctx, b, idA, (f) => f.inv > 0 && f.alpha >= 0 && f.alpha <= 0.1, 'Invisibility at alpha 0.05');
  const invis = await frame('invis');

  await back();
  await a.cmd(`dispel:${invisId}`);
  await puppetCarries(ctx, b, idA, 0, 'nothing (Invisibility dispelled)');
  const fadeAfter = await puppetFade(ctx, b, idA, (f) => f.inv === 0 && f.cham === 0 && f.alpha >= 0.99, 'solid again (alpha 1)');
  const after = await frame('after');

  // B's camera must not have moved, and A must have stood on its spot in every frame.
  const bEnd = await poseNow(b);
  const mask = maskOf(solid.plate, solid.img);
  const mimg = { width: solid.img.width, height: solid.img.height, data: Buffer.alloc(solid.img.data.length) };
  for (let i = 0; i < mask.m.length; i++) { const v = mask.m[i] ? 255 : 0; mimg.data.set([v, v, v, 255], i * 4); }
  writeFileSync(join(OUT, `${RENDERER}-mask.png`), encodePng(mimg));
  const opOf = (f) => opacity(solid.plate, solid.img, f.plate, f.img, mask);
  const op = { cham: opOf(cham), invis: opOf(invis), after: opOf(after) };
  const frames = { solid, cham, invis, after };
  const drift = Object.fromEntries(Object.entries(frames).map(([k, v]) => [k, controlDrift(v.plate, v.img)]));
  // The plates against each other: how far the scene itself moved over the run (record only).
  const plateDrift = Object.fromEntries(Object.entries(frames).map(([k, v]) => [k, controlDrift(solid.plate, v.plate)]));
  const aPoses = Object.fromEntries(Object.entries(frames).map(([k, v]) => [k, v.aPose]));
  const shaders = shaderErrors(consoleLines(b).slice(n0));
  const fade = { cham: fadeCham, invis: fadeInvis, after: fadeAfter };
  const rec = { renderer: RENDERER, maskPx: mask.size, op, fade, drift, plateDrift, shaders, bPose, bEnd, aPoses };
  writeFileSync(join(OUT, `${RENDERER}-index.json`), JSON.stringify(rec, null, 2));
  ctx.log(`friend fade (${RENDERER}): mask ${mask.size} px, opacity cham ${op.cham} invis ${op.invis} after ${op.after}; engine fade ${JSON.stringify(fade)}; control drift ${JSON.stringify(drift)}`);

  assert.ok(bEnd && bPose && Math.abs(bEnd.x - bPose.x) < 8 && Math.abs(bEnd.y - bPose.y) < 8, `B's camera moved during the frames: ${JSON.stringify({ bPose, bEnd })}`);
  for (const [k, p] of Object.entries(aPoses)) assert.ok(p && Math.hypot(p.x - A_AT.x, p.y - A_AT.y) <= 16, `A was not on its spot in ${k}: ${JSON.stringify(p)}`);
  assert.ok(mask.size >= MIN_MASK, `A covers ${mask.size} px in B's frame (< ${MIN_MASK}): A not in view or not drawn`);
  for (const [k, v] of Object.entries(drift)) assert.ok(v <= CONTROL_D, `the control box moved ${v} between ${k} and its plate (> ${CONTROL_D}): the scene changed, or the fade leaked beyond A`);
  assert.equal(shaders.length, 0, `shader errors in B's console: ${shaders.slice(0, 3).join(' | ')}`);
  assert.ok(op.cham !== null && op.cham <= CHAM_MAX, `A at Chameleon 50 is drawn at opacity ${op.cham} in B's frame (> ${CHAM_MAX}): the fade did not reach the ${RENDERER} shaders (OT3-1538)`);
  assert.ok(op.cham >= CHAM_MIN, `A at Chameleon 50 is drawn at opacity ${op.cham} (< ${CHAM_MIN}): a vanish, not a fade`);
  assert.ok(op.invis <= INVIS_MAX, `invisible A is drawn at opacity ${op.invis} in B's frame (> ${INVIS_MAX}): OT3-1538 not fixed on ${RENDERER}`);
  assert.ok(op.after >= AFTER_MIN, `A with the effects gone is drawn at opacity ${op.after} (< ${AFTER_MIN}): the fade stuck`);
}
