// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1790: A FRIEND WHO FLIES OR SWIMS IS SEEN DOING IT, SMOOTHLY (OT3-1063 finding 380, OT3-1752).
// The engine moves a levitating or swimming body along its PITCHED heading; the puppet steered
// with flat controls only, so B's copy of A stayed on the floor while A rose, until the 256 u
// distance snap, which then fired every second. Now the puppet steers in 3D (Interp.flyControls).
// A levitates straight up ~600 u and hovers: B's copy rises with A, never jumping between 4 Hz
// samples (a snap is 256 u+), and ends within 64 u of A. Then A swims up from the harbour floor and
// dives again: the same, under water. Written, not yet run.
import assert from 'node:assert/strict';

export const managedPeer = true;

const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
// Seyda Neen's harbour (Morrowind.esm, -2,-9), 4,000 u from the nearest fish: the floor is 465 u down, and
// snapto: lands ON it (s149). Until 2026-12-22 this was s149's spot, 1136 u deep, where A would have stood on
// the bottom waiting for Levitate to end, out of breath after 20 s, and could dive no deeper.
const SEA = { x: -8352, y: -72032, z: -200 };
const BANK = { x: -9560, y: -72100, z: 130 }; // dry ground 1,200 u from it
const START = { x: -12288, y: -69632, z: 87 };
const RISE = 600;
const NEAR = 64;
const MAX_STEP = 200; // between two samples 250-500 ms apart; a climb at <= 240 u/s covers 60-120, a snap >= 256
const LEVITATE_S = 40; // long enough for the climb and the hover, over before the swim (below)

const pose = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));

async function castSelf(c, ctx, effect, magnitude, seconds) { // s148's real cast path
  await c.eval("if (window.omw.state) { window.omw.state.mintedSpell = null; window.omw.state.actives = null; } 'cleared';");
  await c.cmd(`mintspell:${effect}:${magnitude}:${seconds}`);
  await c.waitFor("typeof window.omw.state.mintedSpell === 'string'", 10_000, 'the spell was minted and selected');
  const id = await c.eval('window.omw.state.mintedSpell');
  await c.waitFor(`Object.values(JSON.parse(window.omw.state.netRecords||"{}")).includes(${JSON.stringify(id)})`, 20_000, 'the minted spell is registered');
  await c.cmd('setskill:alteration:65');
  await c.cmd('setmp:300');
  await c.cmd('stance:spell');
  await ctx.sleep(700);
  for (let attempt = 0; attempt < 5; attempt++) {
    await c.cmd('press:500');
    await ctx.sleep(1_800);
    await c.eval("if (window.omw.state) window.omw.state.actives = null; 'cleared';");
    await c.cmd('actives');
    await c.waitFor("typeof window.omw.state.actives === 'string'", 10_000, 'actives answered');
    if (String(await c.eval('window.omw.state.actives')).split(',').includes(id)) return id;
  }
  throw new Error(`the cast of ${id} did not take`);
}

// Sample A's own z and B's copy of A at 4 Hz while `act` runs and for `holdMs` after. Every
// consecutive pair of B's samples must be within MAX_STEP (no snap), and the last within NEAR.
async function track(ctx, a, b, rowOf, label, ms) {
  const rows = [];
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const pa = await pose(a);
    const rb = JSON.parse(await b.eval(`JSON.stringify(${rowOf})`));
    rows.push({ a: pa.z, b: rb.z });
    await ctx.sleep(250);
  }
  let worst = 0;
  for (let i = 1; i < rows.length; i++) worst = Math.max(worst, Math.abs(rows[i].b - rows[i - 1].b));
  const last = rows[rows.length - 1];
  ctx.log(`${label}: ${rows.length} samples, A z ${rows[0].a.toFixed(0)} -> ${last.a.toFixed(0)}, B's copy ${rows[0].b.toFixed(0)} -> ${last.b.toFixed(0)}, largest step ${worst.toFixed(0)}`);
  assert.ok(worst <= MAX_STEP, `${label}: B's copy of A jumped ${worst.toFixed(0)} u between samples (a snap, not steering)`);
  assert.ok(Math.abs(last.a - last.b) <= NEAR, `${label}: B's copy ends ${Math.abs(last.a - last.b).toFixed(0)} u from A (z ${last.b.toFixed(0)} vs ${last.a.toFixed(0)})`);
  return rows;
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A is settled');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, 'the cell is peer-held');
  const idA = await a.eval('window.omw.state.playerId');
  const rowOf = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(idA))}]||{})`;
  await b.waitFor(`${rowOf}.x !== undefined`, STEP, 'B has a puppet of A');
  await ctx.sleep(4_000);
  const ground = (await pose(a)).z;

  // 1. LEVITATE STRAIGHT UP. Look almost vertically up (10 u of horizontal over 2000 up) and walk.
  const lev = await castSelf(a, ctx, 'levitate', 40, LEVITATE_S);
  const p0 = await pose(a);
  await a.cmd(`face:${p0.x},${p0.y + 10},${p0.z + 2000}`);
  await ctx.sleep(600);
  await a.cmd('walk:0,1,9000:run');
  await track(ctx, a, b, rowOf, 'rising', 11_000); // 2 s past the walk: the last sample is of a body at rest
  await a.waitFor(`JSON.parse(window.omw.state.pose||"{}").z > ${ground + RISE - 100}`, STEP, `A rose about ${RISE} u`);
  // 2. HOVER: the copy must stay up with A, not sink or pop.
  await track(ctx, a, b, rowOf, 'hovering', 6_000);
  ctx.log('ok: B saw A rise and hover, no snap');

  // 3. THE SEA. Back on the ground first: the spell must be over, or this is levitating under water and
  // swimming is never looked at.
  await a.cmd(`snapto:${START.x},${START.y},${START.z}`);
  await b.cmd(`snapto:${BANK.x},${BANK.y},${BANK.z}`);
  for (const until = Date.now() + (LEVITATE_S + 30) * 1000; ; await ctx.sleep(2_000)) {
    await a.eval("window.omw.state.actives = null; 'c'");
    await a.cmd('actives');
    await a.waitFor("typeof window.omw.state.actives === 'string'", 10_000, 'actives answered');
    if (!String(await a.eval('window.omw.state.actives')).split(',').includes(lev)) break;
    assert.ok(Date.now() < until, 'Levitate never ran out');
  }
  await a.cmd(`snapto:${SEA.x},${SEA.y},${SEA.z}`);
  await a.waitFor('JSON.parse(window.omw.state.pose||"{}").z < -250', STEP, 'A is on the harbour floor');
  await b.waitFor(`${rowOf}.z < -250`, STEP, "B's copy of A is on the harbour floor");
  await ctx.sleep(2_000); // (the breath lasts 20 s)
  const s0 = await pose(a);
  await a.cmd(`face:${s0.x},${s0.y + 200},${s0.z + 2000}`);
  await ctx.sleep(600);
  await a.cmd('walk:0,1,4000:run');
  await track(ctx, a, b, rowOf, 'surfacing', 6_000);
  const s1 = await pose(a);
  assert.ok(s1.z > s0.z + 150, `A did not swim up (z ${s0.z.toFixed(0)} -> ${s1.z.toFixed(0)})`);
  await a.cmd(`face:${s1.x},${s1.y + 200},${s1.z - 2000}`);
  await ctx.sleep(600);
  await a.cmd('walk:0,1,4000:run');
  await track(ctx, a, b, rowOf, 'diving', 6_000);
  const deep = (await pose(a)).z;
  assert.ok(deep < s1.z - 150, `A did not dive (z ${s1.z.toFixed(0)} -> ${deep.toFixed(0)})`);
  ctx.log('PASS: a friend levitating or swimming is seen rising, hovering, surfacing and diving, without a snap');
}
