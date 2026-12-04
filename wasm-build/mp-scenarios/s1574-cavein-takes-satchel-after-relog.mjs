// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1574: A BAMZ-AMSCHEND CAVE-IN STILL TAKES ITS SATCHEL AFTER A RELOG (OT3-1647/1646/1648,
// findings 172, 173, 174). cavein_script (act_dwe_cavein00) sets state 1 on the line BEFORE its
// "Place satchel charge?" box; the old client filed that mid-box 1 (172) and the scanner missed it
// (173), so every entry replayed state 1 onto an engine with no box: the cave-in never asked again
// and the satchel could not be placed. 174: once placed, the rest state 4 must be filed, or a relog
// runs the countdown and explosion again.
// Steps (one client, retail data, scriptClasses = off as live):
//   1. start in "Bamz-Amschend, Radac's Forge" (c:23923:1); give: two dwemer_satchel00; stand at
//      least SAFE units from the cave-in (its explosion sets the player's health 0 within 300).
//   2. activate: "Place satchel charge?"; wait 10 s on the box; relog WITHOUT answering.
//   3. activate: the box asks again (FAIL before 172/173); "Yes": one satchel is taken.
//   4. wait out the countdown (5 s) and the explosion; relog; activate: no box, no satchel taken
//      (174: state 4 kept).
// THE HOOKS: give:, count:, activate:, objpose:, snapto:, bot:msgbox. ASSUMPTIONS ONLY A REAL RUN
// CAN CONFIRM: activate: needs no reach; the spot SAFE units from the cave-in toward the start
// point is floor. Needs the phase tables (173) and an engine baked with 172/174. Unrun at commit.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, relog } from './_phase.mjs';
import { bot } from './_dialogue.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const START = "Bamz-Amschend, Radac's Forge";
export const CAVEIN = 'act_dwe_cavein00';
export const SATCHEL = 'dwemer_satchel00';
export const SAFE = 450; // cavein_script kills within 300
const ASK = /place satchel charge/i;
const boot = { ...BOOT, startCell: START };

/** A spot SAFE units from the cave-in, on the line from it to the player (or +x when on top of it). */
export function safeSpot(cave, me) {
  const dx = me.x - cave.x, dy = me.y - cave.y, d = Math.hypot(dx, dy);
  if (d >= SAFE) return null;
  const [ux, uy] = d < 1 ? [1, 0] : [dx / d, dy / d];
  return { x: Math.round(cave.x + ux * SAFE), y: Math.round(cave.y + uy * SAFE), z: Math.round(me.z) };
}
/** The verdict of the "Yes": null when exactly one satchel went. */
export function taken(before, after) {
  return before - after === 1 ? null : `satchels ${before} -> ${after}: the cave-in did not take one`;
}

const boxOf = (c) => bot(c, 'msgbox', { what: 'the message box on screen' });
async function waitBox(ctx, c, re, ms = 15_000) {
  for (const until = Date.now() + ms; Date.now() < until;) {
    const r = await boxOf(c);
    if (r.msgbox && re.test(r.msgboxText)) return r;
    await ctx.sleep(500);
  }
  return null;
}
async function asks(ctx, c) {
  for (let i = 0; i < 3; i++) {
    await c.cmd(`activate:${CAVEIN}`);
    if (await waitBox(ctx, c, ASK, 8_000)) return true;
  }
  return false;
}
async function count(c) {
  await c.eval("window.omw.state.count = null; 'cleared'");
  await c.cmd(`count:${SATCHEL}`);
  await c.waitFor("typeof window.omw.state.count === 'string'", 10_000, `count of ${SATCHEL} answered`);
  return Number(await c.eval('window.omw.state.count'));
}
async function pose(c, rec) {
  await c.eval("window.omw.state.objPose = null; 'cleared'");
  await c.cmd(`objpose:${rec}`);
  await c.waitFor('typeof window.omw.state.objPose === "string"', 10_000, `${c.name}: objpose answered`);
  const p = String(await c.eval('window.omw.state.objPose')).split('|');
  return p.length === 7 ? { x: Number(p[4]), y: Number(p[5]), z: Number(p[6]) } : null;
}
async function stepAway(ctx, c) {
  const cave = await pose(c, CAVEIN);
  assert.ok(cave, 'no cave-in in this cell');
  const me = JSON.parse(await c.eval('window.omw.state.pose||"null"'));
  const spot = me ? safeSpot(cave, me) : null;
  if (spot) { await c.cmd(`snapto:${spot.x},${spot.y},${spot.z}`); await ctx.sleep(3_000); }
}
async function pressButton(c, caption) {
  const r = await boxOf(c);
  const n = r.msgbox ? r.msgboxButtons.findIndex((b) => b.toLowerCase() === caption.toLowerCase()) : -1;
  assert.ok(n >= 0, `no "${caption}" button: ${r.msgbox ? JSON.stringify(r.msgboxButtons) : 'no box'}`);
  await bot(c, `msgbox:${n}`, { what: `the "${caption}" button` });
}
const settled = (c) => c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name}: the character is settled`);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(START)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let c = await ctx.launchClient('cavein', '', boot);
  await settled(c);
  assert.match(String(await c.eval('window.omw.state.cell||""')), /^bamz-amschend, radac's forge$/i, "not in Radac's Forge");
  await c.cmd(`give:${SATCHEL}`);
  await c.cmd(`give:${SATCHEL}`);
  await ctx.sleep(3_000);
  assert.equal(await count(c), 2, 'the two satchels did not arrive');
  await stepAway(ctx, c);

  // --- 2. asked, left open, relog.
  assert.ok(await asks(ctx, c), 'the cave-in did not ask on the first visit');
  await ctx.sleep(10_000);
  c = await relog(ctx, c, 'cavein', boot, { puppets: false });
  await settled(c);
  await ctx.sleep(3_000);
  await stepAway(ctx, c);

  // --- 3. it asks again; Yes takes a satchel.
  assert.ok(await asks(ctx, c), 'after a relog over an open box the cave-in no longer asks (findings 172/173: state 1 replayed)');
  const before = await count(c);
  await pressButton(c, 'Yes');
  await ctx.sleep(2_000);
  const after = await count(c);
  assert.equal(taken(before, after), null, taken(before, after) ?? '');
  ctx.log('ok: asked again after the relog; the satchel was placed');

  // --- 4. the explosion, then a relog: it stays done.
  await ctx.sleep(10_000);
  assert.ok(Number(await c.eval('window.omw.state.hp ?? 1')) !== 0, 'the explosion killed the player (stood within 300)');
  c = await relog(ctx, c, 'cavein', boot, { puppets: false });
  await settled(c);
  await ctx.sleep(3_000);
  await stepAway(ctx, c);
  await c.cmd(`activate:${CAVEIN}`);
  assert.equal(await waitBox(ctx, c, ASK, 8_000), null, 'the spent cave-in asked again after a relog (finding 174: state 4 not kept)');
  assert.equal(await count(c), after, 'a satchel went after the cave-in was spent');
  assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log('PASS: the cave-in asks after a relog over an open box, takes one satchel, and stays spent across a relog');
}
