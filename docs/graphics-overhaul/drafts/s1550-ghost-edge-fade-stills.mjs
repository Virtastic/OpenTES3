// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// DRAFT (OT3-1065 pass 92, batch item 28), NOT IN wasm-build/mp-scenarios: it joins no sweep and no
// batch run until the coordinator copies it there under a free id (s1550 is a placeholder: check
// `ls wasm-build/mp-scenarios | grep ^s1550` first; duplicate ids are fatal). WRITTEN WITHOUT A RUN.
//
// s1550 (OT3-1065 item 28, actors-translucency-invisibility-chameleon-ghosts.md): THE BEFORE STILLS
// FOR TR1/TR2/TR3, the two see-through cases s1545 does not cover. s1545 (hotfix 9, OT3-1538) already
// proves and keeps the Chameleon 50 / Invisibility frames of a friend's puppet; this one adds:
//   ghost  a PHASE GHOST: an NPC with a purely local Chameleon at the engine's 0.25 floor, the exact
//          ghosts.lua path (types.Actor.activeEffects(o):modify(n,'chameleon') and mwscript
//          SetChameleon both change the base magic-effect modifier; CharacterController::setVisibility
//          -> Animation::setAlpha 0.25). Subject: Arrille (stands behind his counter, still).
//   edge   the RANGE-EDGE FADE (actors.cpp:1530-1542): friend A at 0.95 x the low tier's actors
//          processing range (3072 -> 2918 u, fade ratio 0.5), seen by B on ?tier=low; the SOLID
//          reference is the same pose seen by a second B boot on ?tier=mid (7168: no fade there).
// Both run on hotfix 9's engine (82dc48752 + 9f5cc2bc3, TEST_HOOKS=1): no new hook, mwscript: only.
//
// THE METRIC is s1545's (mask = |solid - plate| > MASK_D; op(X) = sum|X - plate| / sum|solid - plate|)
// plus two numbers that put the note's defects on a scale, so TR1 and TR2 have a baseline to beat:
//   spread  p90 - p10 of the PER-PIXEL opacity over the mask's strong pixels (den > STRONG_D). A clean
//           shell (one alpha over the whole body) is narrow; D1's self-overlap (dark seams, a hollow
//           torso, far limbs cut by near depth) widens it.
//   tint    D2 (the override material drops NIF/vertex colours): the implied actor colour
//           plate + (X - plate) / op, as chroma-normalised RGB, against the solid frame's; the summed
//           |d(r,g,b)/(r+g+b)| over the mask. 0 = colours kept; the white-lit override gives a grey shift.
// PLATES (pass 132, the flaw pass 131 found in s1546's proof run f694ab05, fixed in s1545 by c2cb956d1):
// every frame is judged against its OWN plate, taken right after it (Arrille locally Disabled, A
// snapped away), and measure() sees the frame rebased onto the solid pair's plate (x - plate(x) +
// plate(solid)), so a background drift the frame and its plate share cancels. The control box is the
// LOWER-left quarter (floor, street, walls), never the upper-left one, which outdoors at pitch 0 is
// mostly sky and drifts with wall time even with the clock frozen. The edge part's two boots are
// minutes apart, so its camDrift compares the lower-left quarters of the two plates.
// No PASS bar on the defects: this is a baseline (index.json); the asserts only check that the frame is
// valid (subject in view, camera still, the fade happened at all). gfx-batch-read.mjs 28 reads it.
//
// Out, in wasm-build/harness-out/fade-stills/: <renderer>-{plate,solid,ghost,after}.png (ghost part),
// <renderer>-edge-{plate,fade,platemid,solid}.png (edge part), masks, <renderer>-index.json.
//
//   SCENARIOS="s1550" [S1550_RENDERER=webgpu] [S1550_PART=ghost|edge|both] ENGINE_TAG=morrowind:test \
//     PEER_TAG=openmw-mp:tier2 bash ci/jenkins/run-harness.sh
//
// CALIBRATION RISKS (first run): (1) B is put ON Arrille by `Player->SetPos x (GetPos x)` run on his
// ref, which reads his pose without a hook; the counter may block some of the four candidate camera
// offsets: the one with the largest mask wins, and MIN_MASK fails the run if none sees him. (2) Local
// `Disable` for the plate: if the peer's actor sync re-enables him within SETTLE_MS, the plate shows him
// and the mask is empty: FAIL with that message. There is no other plate for an NPC the peer
// holds in place, so then the ghost half moves to a friend's puppet on a later engine
// with a puppet-ref hook (the note's original s990 MEASURE_* switch). (3) The edge spot along the street yaw must have a clear line at 2918 u;
// EDGE_YAW is a knob (S1550_EDGE_YAW).
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLine } from './_trib.mjs';
import { RETAIL } from './_phase.mjs';
import { decodePng, encodePng } from '../image-diff.mjs';
import { SERVER_RULES, SPOTS, faceCommand, shaderErrors } from '../look-ab.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 'fade-stills');
const RENDERER = process.env.S1550_RENDERER === 'webgpu' ? 'webgpu' : 'webgl2';
const RQ = RENDERER === 'webgpu' ? '&renderer=webgpu' : '';
const PART = /^(ghost|edge|both)$/.test(process.env.S1550_PART ?? '') ? process.env.S1550_PART : 'both';
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

export const windowSize = '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
export const serverRules = SERVER_RULES;

const MASK_D = 60, STRONG_D = 150, MIN_MASK = 1500, MIN_EDGE_MASK = 120, CONTROL_D = 6;
const SETTLE_MS = 6_000;
const SHOP = "Seyda Neen, Arrille's Tradehouse";
const CAM_GAP = 260;
const LOW_RANGE = 3072, EDGE_AT = 0.95 * LOW_RANGE; // fade ratio (d - 0.9R) / 0.1R = 0.5
const EDGE_YAW = Number(process.env.S1550_EDGE_YAW ?? 78.7);

const snap = (p) => `snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}`;
const poseNow = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"').catch(() => 'null')) || 'null');
const yawTo = (from, to) => (Math.atan2(to.x - from.x, to.y - from.y) * 180) / Math.PI;
const d3 = (a, b, o) => Math.abs(a.data[o] - b.data[o]) + Math.abs(a.data[o + 1] - b.data[o + 1]) + Math.abs(a.data[o + 2] - b.data[o + 2]);

async function place(ctx, c, at) {
  for (let i = 0; i < 4; i++) {
    await c.cmd(snap(at));
    await ctx.sleep(1_500);
    const p = await poseNow(c);
    if (p && Math.hypot(p.x - at.x, p.y - at.y) <= 16) return p;
  }
  throw new Error(`${c.name}: not at ${JSON.stringify(at)} after 4 snaps (pose ${JSON.stringify(await poseNow(c))})`);
}
async function shot(ctx, c, name) {
  await ctx.sleep(SETTLE_MS);
  const file = join(OUT, `${RENDERER}-${name}.png`);
  await c.screenshot(file);
  return decodePng(readFileSync(file));
}
function maskOf(plate, solid) {
  const n = plate.width * plate.height, m = new Uint8Array(n);
  let size = 0;
  for (let i = 0; i < n; i++) if (d3(solid, plate, i * 4) > MASK_D) { m[i] = 1; size++; }
  return { m, size };
}
function writeMask(name, plate, mask) {
  const img = { width: plate.width, height: plate.height, data: Buffer.alloc(plate.data.length) };
  for (let i = 0; i < mask.m.length; i++) { const v = mask.m[i] ? 255 : 0; img.data.set([v, v, v, 255], i * 4); }
  writeFileSync(join(OUT, `${RENDERER}-${name}-mask.png`), encodePng(img));
}
/** op, spread (p90 - p10 per-pixel op over strong pixels) and tint (chroma shift of the implied colour). */
function measure(plate, solid, x, mask) {
  let num = 0, den = 0;
  for (let i = 0; i < mask.m.length; i++) if (mask.m[i]) { num += d3(x, plate, i * 4); den += d3(solid, plate, i * 4); }
  const op = den ? num / den : null;
  const per = [];
  let tint = 0, k = 0;
  for (let i = 0; i < mask.m.length; i++) {
    if (!mask.m[i]) continue;
    const o = i * 4, ds = d3(solid, plate, o);
    if (ds <= STRONG_D) continue;
    per.push(d3(x, plate, o) / ds);
    if (!op || op < 0.05) continue;
    const imp = [0, 1, 2].map((c) => Math.max(0, plate.data[o + c] + (x.data[o + c] - plate.data[o + c]) / op));
    const sol = [0, 1, 2].map((c) => solid.data[o + c]);
    const si = imp[0] + imp[1] + imp[2], ss = sol[0] + sol[1] + sol[2];
    if (si < 30 || ss < 30) continue;
    tint += [0, 1, 2].reduce((p, c) => p + Math.abs(imp[c] / si - sol[c] / ss), 0); k++;
  }
  per.sort((p, q) => p - q);
  const q = (f) => (per.length ? per[Math.min(per.length - 1, Math.floor(f * per.length))] : null);
  const r3 = (v) => (v === null || !Number.isFinite(v) ? null : Number(v.toFixed(3)));
  return { op: r3(op), p10: r3(q(0.1)), p50: r3(q(0.5)), p90: r3(q(0.9)), spread: r3(q(0.9) - q(0.1)), tint: k ? r3(tint / k) : null, strongPx: per.length };
}
/** Mean |dRGB| over the lower-left quarter (below the horizon, away from the subject): never sky. */
export function controlDrift(plate, x) {
  const W = plate.width, H = plate.height;
  let s = 0, k = 0;
  for (let y = H >> 1; y < H; y++) for (let xx = 0; xx < W >> 2; xx++) { s += d3(x, plate, (y * W + xx) * 4); k++; }
  return Number((s / k).toFixed(2));
}
/** Frame x as seen over plate `to` instead of its own plate xp: x - xp + to, clamped. */
export function rebase(x, xp, to) {
  return { ...x, data: x.data.map((v, i) => Math.max(0, Math.min(255, v - xp.data[i] + to.data[i]))) };
}

async function ghostPart(ctx, rec) {
  const b = await ctx.launchClient('ghost-b', `&tier=high${RQ}`, { ...BOOT, startCell: SHOP });
  await b.waitFor('window.omw.state.journalSynced === "true"', 300_000, 'ghost-b: joined');
  await b.cmd('stance:none').catch(() => {});
  await runLine(ctx, b, 'arrille', 'DisableVanityMode');
  await runLine(ctx, b, 'arrille', 'PCForce1stPerson');
  // Arrille's pose without a hook: put B on him, read B's pose, then pick the camera spot.
  await runLine(ctx, b, 'arrille', 'Player->SetPos x ( GetPos x )');
  await runLine(ctx, b, 'arrille', 'Player->SetPos y ( GetPos y )');
  await ctx.sleep(1_000);
  const npc = await poseNow(b);
  assert.ok(npc, 'ghost-b: no pose after SetPos onto Arrille');
  const n0 = b.logMatches(/./).length;
  let best = null;
  for (const [dx, dy] of [[CAM_GAP, 0], [-CAM_GAP, 0], [0, CAM_GAP], [0, -CAM_GAP]]) {
    const at = { x: npc.x + dx, y: npc.y + dy, z: npc.z };
    let got; try { got = await place(ctx, b, at); } catch { continue; }
    await b.cmd(faceCommand(got, yawTo(got, npc), 0));
    await runLine(ctx, b, 'arrille', 'Disable');
    const plate = await shot(ctx, b, `plate-${dx}-${dy}`);
    await runLine(ctx, b, 'arrille', 'Enable');
    const solid = await shot(ctx, b, `solid-${dx}-${dy}`);
    const mask = maskOf(plate, solid);
    if (!best || mask.size > best.mask.size) best = { at: got, plate, solid, mask, dx, dy };
  }
  assert.ok(best && best.mask.size >= MIN_MASK, `Arrille covers ${best?.mask.size ?? 0} px from every camera spot (< ${MIN_MASK}): blocked view, or the local Disable did not hold`);
  await place(ctx, b, best.at);
  await b.cmd(faceCommand(best.at, yawTo(best.at, npc), 0));
  const bPose = await poseNow(b);
  // Each frame, then its own plate (Arrille locally Disabled), at the final camera.
  const withPlate = async (name) => {
    const x = await shot(ctx, b, name);
    await runLine(ctx, b, 'arrille', 'Disable');
    const xp = await shot(ctx, b, `${name}-plate`);
    await runLine(ctx, b, 'arrille', 'Enable');
    return { x, xp };
  };
  const sol = await withPlate('solid');
  const mask = maskOf(sol.xp, sol.x);
  await runLine(ctx, b, 'arrille', 'SetChameleon 100'); // alpha clamps at 0.25: ghosts.lua's floor (OT3-1080)
  const ghost = await withPlate('ghost');
  await runLine(ctx, b, 'arrille', 'SetChameleon 0');
  const after = await withPlate('after');
  const bEnd = await poseNow(b);
  writeMask('ghost', sol.xp, mask);
  const m = (f) => measure(sol.xp, sol.x, rebase(f.x, f.xp, sol.xp), mask);
  rec.ghost = {
    camera: { dx: best.dx, dy: best.dy }, maskPx: mask.size, searchMaskPx: best.mask.size, solidSelf: m(sol),
    ghost: m(ghost), after: m(after),
    drift: { solid: controlDrift(sol.xp, sol.x), ghost: controlDrift(ghost.xp, ghost.x), after: controlDrift(after.xp, after.x) }, shaders: shaderErrors(b.logMatches(/./).slice(n0)), bPose, bEnd,
  };
  assert.ok(mask.size >= MIN_MASK, `Arrille covers ${mask.size} px at the final camera (< ${MIN_MASK}): the re-placed camera lost him`);
  assert.ok(bEnd && Math.hypot(bEnd.x - bPose.x, bEnd.y - bPose.y) < 8, `ghost-b's camera moved: ${JSON.stringify({ bPose, bEnd })}`);
  assert.ok(rec.ghost.ghost.op !== null && rec.ghost.ghost.op <= 0.6, `Arrille at local Chameleon 100 is drawn at opacity ${rec.ghost.ghost.op} (> 0.6): the ghost fade did not reach the ${RENDERER} shaders`);
  assert.ok(rec.ghost.after.op >= 0.85, `Arrille after SetChameleon 0 is at opacity ${rec.ghost.after.op} (< 0.85): the fade stuck`);
  await b.close?.();
}

async function edgePart(ctx, rec) {
  const boot = { ...BOOT, startCell: 'Seyda Neen' };
  const a = await ctx.launchClient('edge-a', `&tier=high${RQ}`, boot);
  const bl = await ctx.launchClient('edge-b-low', `&tier=low${RQ}`, boot);
  for (const c of [a, bl]) await c.waitFor('window.omw.state.journalSynced === "true"', 300_000, `${c.name}: joined`);
  await runLine(ctx, bl, 'fargoth', 'ChangeWeather "Bitter Coast Region" 0');
  for (const c of [a, bl]) { await c.cmd('stance:none').catch(() => {}); await runLine(ctx, c, 'fargoth', 'DisableVanityMode'); }
  await runLine(ctx, bl, 'fargoth', 'PCForce1stPerson');
  const B_AT = { ...SPOTS.spawn };
  const A_AT = { x: B_AT.x + EDGE_AT * Math.sin((EDGE_YAW * Math.PI) / 180), y: B_AT.y + EDGE_AT * Math.cos((EDGE_YAW * Math.PI) / 180), z: B_AT.z + 40 };
  const A_AWAY = { x: A_AT.x + 4000, y: A_AT.y, z: A_AT.z + 200 };
  const bAt = await place(ctx, bl, B_AT);
  await bl.cmd(faceCommand(bAt, EDGE_YAW, -1));
  const aAt = await place(ctx, a, A_AT);
  await a.cmd(faceCommand(aAt, EDGE_YAW + 180, 0));
  const fade = await shot(ctx, bl, 'edge-fade');
  await place(ctx, a, A_AWAY); // the low plate right after the fade frame, not before it
  const plate = await shot(ctx, bl, 'edge-plate');
  const dist = Math.hypot(aAt.x - bAt.x, aAt.y - bAt.y);
  await bl.close?.();
  // The solid reference: the same pose from a mid-tier boot (range 7168: no fade at 2918 u).
  const bm = await ctx.launchClient('edge-b-mid', `&tier=mid${RQ}`, boot);
  await bm.waitFor('window.omw.state.journalSynced === "true"', 300_000, 'edge-b-mid: joined');
  await runLine(ctx, bm, 'fargoth', 'DisableVanityMode');
  await runLine(ctx, bm, 'fargoth', 'PCForce1stPerson');
  const bmAt = await place(ctx, bm, B_AT);
  await bm.cmd(faceCommand(bmAt, EDGE_YAW, -1));
  const solid = await shot(ctx, bm, 'edge-solid');
  await place(ctx, a, A_AWAY);
  const platemid = await shot(ctx, bm, 'edge-platemid');
  // The two boots' plates must agree (same camera), else the pair compares nothing. Tiers differ in
  // view distance and shadows, and the boots are minutes apart (sky drift), so the control is the
  // lower-left quarter (street below the horizon), with a looser bound.
  const camDrift = controlDrift(plate, platemid);
  const mask = maskOf(platemid, solid);
  writeMask('edge', platemid, mask);
  // op of the low-tier fade frame against the low plate, scaled by the mid pair's |solid - plate|.
  rec.edge = { distance: Math.round(dist), expectRatio: Number(((dist - 0.9 * LOW_RANGE) / (0.1 * LOW_RANGE)).toFixed(2)), maskPx: mask.size, camDrift,
    fade: measure(plate, rebase(solid, platemid, plate), fade, mask) };
  assert.ok(Math.abs(dist - EDGE_AT) <= 48, `A stands ${Math.round(dist)} u from B, not ${Math.round(EDGE_AT)}`);
  assert.ok(mask.size >= MIN_EDGE_MASK, `A covers ${mask.size} px at ${Math.round(dist)} u (< ${MIN_EDGE_MASK}): blocked line (S1550_EDGE_YAW) or not drawn`);
  assert.ok(camDrift <= 3 * CONTROL_D, `the low and mid boots' cameras differ (control drift ${camDrift}): the edge pair compares nothing`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  mkdirSync(OUT, { recursive: true });
  const rec = { renderer: RENDERER, part: PART };
  try {
    if (PART !== 'edge') await ghostPart(ctx, rec);
    if (PART !== 'ghost') await edgePart(ctx, rec);
  } finally {
    writeFileSync(join(OUT, `${RENDERER}-index.json`), JSON.stringify(rec, null, 2));
  }
  ctx.log(`fade stills (${RENDERER}): ${JSON.stringify({ ghost: rec.ghost?.ghost, edge: rec.edge?.fade })}`);
  if (rec.ghost) assert.equal(rec.ghost.shaders.length, 0, `shader errors: ${rec.ghost.shaders.slice(0, 3).join(' | ')}`);
}
