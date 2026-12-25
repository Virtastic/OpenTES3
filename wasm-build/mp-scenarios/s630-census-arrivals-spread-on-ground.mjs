// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s630 (OT3-147): NEW CHARACTERS LEAVING THE CENSUS OFFICE ARE SPREAD ROUND THE DOORSTEP, AND
// EVERY SPOT THEY CAN BE SPREAD TO IS SOLID GROUND. On launch day twenty new characters finish
// creation inside a minute and all walk out of the same door onto the same spot. The server
// (core/arrivals.ts, wired in net/connection.ts PlayerCellChange) leaves the first arrival in a
// 60 s window where it landed and sends each later one an AdminTeleport onto a ring round that
// landing pose: 8 slots per ring, rings 96 u apart, 3 rings (19 of the 24 slots, finding 1585), lifted 64 u so it drops
// onto the ground. test/arrivals.test.ts proves the arithmetic; only the engine can say whether
// a slot is ground, a wall of the office, a roof, the sea or the void. The ticket's acceptance:
// "20 bots finishing chargen within a minute exit without overlapping or blocking the door;
// nobody spawns in the void."
//
// Asserted:
//   1. REAL SPREAD. Two new characters (A, B) step out of the office into Seyda Neen within the
//      window. One keeps the door's landing spot; the other is moved to ring 1 slot 0 (96 u off,
//      not on top of the first). That is the server's own AdminTeleport, nothing scripted.
//   2. EVERY SLOT IS STANDABLE. 20 bots use the 19 places after the first. B is put on each
//      of them the way the AdminTeleport puts a player there (MWScript Position: x, y, z + 64,
//      no ground snap -- the same teleport admin.lua's teleportFn makes) and must, at every slot:
//      not fall into the void (no "falling into the void" reset), settle (z still for a second),
//      stand above the sea and below the office's roofline, and be free to walk away (>= 40 u
//      in one of four directions: not stuck inside a wall or the door's frame).
// The per-slot table is logged on every run, pass or fail, so a bad slot is named by number.
//
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run):
//   - mwscript:"chargen exit door":Player->Position x y z 0 run in the office moves the player
//     to the exterior at (x, y, z) (OpenMW's Position on the player changes to the exterior
//     cell); if it does not, PositionCell ... "Seyda Neen" is tried;
//   - the exit door's destination (-10199, -71534, 232, Morrowind.esm DODT of "CharGen Exit
//     Door") is where the engine lands a character leaving the office, as s590 measures.
// RETAIL DATA + an engine baked with TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { cellOf, poseOf } from './_journey.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const STEP = 60_000;
const OFFICE = 'Seyda Neen, Census and Excise Office';
const BOOT = { retail: true, joinTimeoutMs: 420_000, startCell: OFFICE };
const EXIT_DOOR = 'chargen exit door'; // inside the office: the mwscript hook's anchor ref
const OUTSIDE_REF = 'chargen customs door'; // the dock's door into the office, in exterior -2,-9
const EXIT_TO = { x: -10199, y: -71534, z: 232 }; // "CharGen Exit Door" DODT, exterior -2,-9
const OUTDOORS = '/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))';

// server/src/core/arrivals.ts, copied: the scenario checks the places the server can hand out.
// Finding 1585: five of the 24 (12, 13, 19, 20, 21 from 0) are inside the office or on its roof; this
// scenario passed them on 2026-12 runs with 16 to 19 u of walking, so the walk asked for is 40 u now.
const RING_STEP = 96, PER_RING = 8, MAX_RINGS = 3, LIFT = 64, MIN_WALK = 40;
const PLACES = Array.from({ length: PER_RING * MAX_RINGS }, (_, i) => i).filter((i) => ![12, 13, 19, 20, 21].includes(i));
function slotPose(k, landed) { // k = 1..19: the k-th arrival after the first
  const slot = PLACES[(k - 1) % PLACES.length];
  const ring = Math.floor(slot / PER_RING) + 1;
  const angle = ((slot % PER_RING) + (ring - 1) * 0.5) * (2 * Math.PI / PER_RING);
  const r = ring * RING_STEP;
  return { ring, x: landed.x + r * Math.cos(angle), y: landed.y + r * Math.sin(angle), z: landed.z + LIFT };
}
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const voidResets = (c) => c.logMatches(/falling into the void/).length;

async function clearWindows(ctx, c) {
  // A new character in the office can have a creation window up (s155); a window owns the keys.
  for (let i = 0; i < 3; i++) {
    const ok = await c.waitFor("String(window.omw.state.uiMode||'none') === 'none'", 10_000, 'no engine window is up').then(() => true, () => false);
    if (ok) return;
    ctx.log(`  ${c.name}: uiMode=${await c.eval('window.omw.state.uiMode')}: sending Escape`);
    await c.eval(`document.getElementById('canvas').focus()`);
    await c.key({ key: 'Escape', code: 'Escape', keyCode: 27, text: '' });
  }
}

async function stepOut(ctx, c) {
  await c.cmd(`mwscript:${EXIT_DOOR}:Player->Position ${EXIT_TO.x} ${EXIT_TO.y} ${EXIT_TO.z} 0`);
  const out = await c.waitFor(OUTDOORS, 30_000, `${c.name} outdoors`).then(() => true, () => false);
  if (out) return;
  ctx.log(`  ${c.name}: Position did not leave "${await cellOf(c)}"; trying PositionCell "Seyda Neen"`);
  await c.cmd(`mwscript:${EXIT_DOOR}:Player->PositionCell ${EXIT_TO.x} ${EXIT_TO.y} ${EXIT_TO.z} 0 "Seyda Neen"`);
  await c.waitFor(OUTDOORS, STEP, `${c.name} left the census office for Seyda Neen (cell "${await cellOf(c)}")`);
}

/** z after it stops changing (or the last reading after `ms`). */
async function settledPose(ctx, c, ms = 8_000) {
  const until = Date.now() + ms;
  let prev = await poseOf(c);
  while (Date.now() < until) {
    await ctx.sleep(1_000);
    const p = await poseOf(c);
    if (p && prev && Math.abs(p.z - prev.z) < 8 && flat(p, prev) < 8) return { pose: p, still: true };
    prev = p;
  }
  return { pose: prev, still: false };
}

async function freeToWalk(ctx, c) {
  let best = 0;
  for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    const p0 = await poseOf(c);
    await c.cmd(`walk:${dx},${dy},2000`);
    await ctx.sleep(2_500);
    const p1 = await poseOf(c);
    if (p0 && p1) best = Math.max(best, flat(p0, p1));
    if (best >= MIN_WALK) break;
  }
  return best;
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) ctx.log('note: no simulating sim peer (OMW_SIM_PEER_BIN unset); the spread is the server\'s, it does not need one');
  const a = await ctx.launchClient('arrive-a', '', BOOT);
  const b = await ctx.launchClient('arrive-b', '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', STEP, `${c.name} settled`);
    assert.match((await cellOf(c)).toLowerCase(), /census/, `${c.name} must start in the census office`);
    await clearWindows(ctx, c);
  }

  // --- 1. two arrivals inside one window: one keeps the doorstep, the other is spread.
  const voids0 = new Map([[a, voidResets(a)], [b, voidResets(b)]]);
  await Promise.all([stepOut(ctx, a), stepOut(ctx, b)]);
  await ctx.sleep(3_000); // the second arrival's AdminTeleport lands after its cell change
  const [sa, sb] = await Promise.all([settledPose(ctx, a), settledPose(ctx, b)]);
  assert.ok(sa.pose && sb.pose, 'both clients publish a pose outdoors');
  const da = flat(sa.pose, EXIT_TO), db = flat(sb.pose, EXIT_TO);
  ctx.log(`A: ${await cellOf(a)} ${Math.round(da)} u from the door's landing (z ${Math.round(sa.pose.z)}); B: ${await cellOf(b)} ${Math.round(db)} u (z ${Math.round(sb.pose.z)}); A-B ${Math.round(flat(sa.pose, sb.pose))} u`);
  const [kept, spread] = da <= db ? [da, db] : [db, da];
  assert.ok(kept < 48, `neither arrival kept the door's landing spot (${Math.round(da)} / ${Math.round(db)} u): the first in a window must stay where the door put it`);
  assert.ok(spread >= 60 && spread <= 160, `the second arrival is ${Math.round(spread)} u from the door's landing: expected ring 1 (96 u), i.e. spread and not stacked (server arrival.spread did ${spread < 60 ? 'not fire' : 'overshoot'})`);
  assert.ok(flat(sa.pose, sb.pose) >= 60, `the two arrivals overlap (${Math.round(flat(sa.pose, sb.pose))} u apart)`);
  for (const c of [a, b]) assert.equal(voidResets(c), voids0.get(c), `${c.name} fell into the void on the way out`);
  ctx.log('ok: the second arrival in the window was spread off the doorstep, the first kept it');
  a.close(); // B alone walks the ring; one client is enough and halves the load

  // --- 2. every slot the server can hand out is ground a character can stand on and walk off.
  const rows = [];
  for (let k = 1; k <= PLACES.length; k++) {
    const s = slotPose(k, EXIT_TO);
    const v0 = voidResets(b);
    await b.cmd(`mwscript:${OUTSIDE_REF}:Player->Position ${s.x.toFixed(0)} ${s.y.toFixed(0)} ${s.z.toFixed(0)} 0`);
    await ctx.sleep(1_500);
    const { pose, still } = await settledPose(ctx, b);
    const cell = await cellOf(b);
    const walked = pose ? await freeToWalk(ctx, b) : 0;
    const row = {
      k, ring: s.ring, cell, off: pose ? Math.round(flat(pose, s)) : null, z: pose ? Math.round(pose.z) : null,
      still, walked: Math.round(walked), voids: voidResets(b) - v0,
    };
    const why = [];
    if (!pose) why.push('no pose');
    if (!/^-?\d+,-?\d+$/.test(cell)) why.push(`left the exterior ("${cell}")`);
    if (row.off !== null && row.off > 64) why.push(`not placed (${row.off} u from the slot)`);
    if (row.voids > 0) why.push('fell into the void');
    if (!still) why.push('never settled (still falling or sliding)');
    if (row.z !== null && row.z <= 0) why.push(`below sea level (z ${row.z})`);
    if (row.z !== null && row.z > EXIT_TO.z + 150) why.push(`on a roof (z ${row.z})`);
    if (walked < MIN_WALK) why.push(`stuck (best walk ${row.walked} u)`);
    row.bad = why.join('; ');
    rows.push(row);
    ctx.log(`  slot ${String(k).padStart(2)} ring ${s.ring}: cell ${cell}, z ${row.z}, ${row.off} u off, walked ${row.walked} u${row.bad ? '  <-- ' + row.bad : ''}`);
  }
  const bad = rows.filter((r) => r.bad);
  assert.equal(bad.length, 0, `${bad.length}/${rows.length} arrival slots round the census office door are not standable ground:\n  `
    + bad.map((r) => `slot ${r.k} (ring ${r.ring}): ${r.bad}`).join('\n  '));
  ctx.log(`PASS: arrivals are spread off the doorstep, and all ${rows.length} ring slots are ground a character stands on and walks off`);
}
