// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s205 (OT3-294): NOBODY COMES, OR YOU GIVE UP. [rules] downed = true.
//   (c) A is downed and B stays away: the bleed-out (30 s here) runs out and A respawns the
//       usual way (PlayerDownedEnd bleedout, then the respawn teleport to Seyda Neen).
//   (d) A goes down again and holds G for 2 s: DownedGiveUp, an immediate respawn.
// Written without a run (no client bake in the authoring session): see the ticket's checklist.
import assert from 'node:assert/strict';
import { DOWNED_RULES, G, STEP, twoPlayers, downA, downedOf } from './_downed.mjs';

// OT3-278: the harness default respawn (26,25) is the Example Suite village -- open sea in retail
// data. Seyda Neen on land instead (s172's walk spot), where a probe can stand.
export const serverRules = `${DOWNED_RULES}respawnCellKey = "-2,-9"\nrespawnX = -12288.0\nrespawnY = -69632.0\nrespawnZ = 87.0\n`;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
const RESPAWN = { x: -12288, y: -69632, z: 87 }; // this scenario's [rules] respawn point (Seyda Neen)
const near = (p) => p && Math.hypot(p.x - RESPAWN.x, p.y - RESPAWN.y) < 256;

export default async function run(ctx) {
  const p = await twoPlayers(ctx, 'bleeda', 'bleedb');
  const { a, b } = p;
  await b.waitFor('window.omw.state.pvp === "true"', STEP, 'pvp on');

  // ---- (c) bleed out --------------------------------------------------------------------
  await downA(ctx, p);
  const t0 = Date.now();
  // The bleed-out counts down locally from the server's number: in the engine's downed panel
  // (OT3-296, reviveui.lua: "<n> s until you bleed out", mirrored as hudReviveDrawn) and in the
  // page's screen-reader timer.
  const s1 = (await downedOf(a)).self.bleedMs;
  await ctx.sleep(3_000);
  const drawn = JSON.parse(String(await a.eval("window.omw.state.hudReviveDrawn||'[]'")) || '[]');
  const line = drawn.map((t) => /^(\d+) s until you bleed out/.exec(t)).find(Boolean);
  assert.ok(line, `the engine draws the bleed-out seconds: ${JSON.stringify(drawn)}`);
  const ring = Number(line[1]);
  assert.ok(ring <= Math.ceil(s1 / 1000) - 2, `the bleed bar runs down (${s1} ms -> ${ring} s shown)`);
  const sr = String(await a.eval('document.getElementById("omw-dn-bleed").getAttribute("aria-label")'));
  assert.match(sr, /^\d+ seconds until you bleed out/, 'the screen-reader timer says it too');
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return d.on&&!d.self;})()', 45_000, 'the overlay clears at the bleed-out');
  const bledOutAt = Date.now(); // the server ended the down before the overlay cleared
  ctx.log(`bled out after ${((bledOutAt - t0) / 1000).toFixed(1)} s`);
  assert.ok(/downed\.end.*bleedout/.test(ctx.serverLogTail(1e9)), 'the server logged the bleed-out');
  await a.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${RESPAWN.x}),p.y-(${RESPAWN.y}))<256;})()`, 20_000, 'the usual respawn followed');
  await a.waitFor('Number(window.omw.state.hp||"0") > 0', 8_000, 'alive after the respawn');
  await b.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return (d.others||[]).length===0;})()', 20_000, 'B\'s marker for A cleared');

  // ---- (d) give up ------------------------------------------------------------------------
  // B comes to A (A is at the respawn point now) so A is not alone, then downs A again.
  const pa = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  await b.cmd(`snapto:${Math.round(pa.x + 300)},${Math.round(pa.y)},${Math.round(pa.z + 8)}`);
  await ctx.sleep(3_000);
  // A DEATH WITHIN RESEND_GUARD_MS (10 s) OF THE BLEED-OUT IS TAKEN FOR THE CLIENT'S 5 s RESEND
  // of the old one (core/downed.ts onDeath 'again'): a plain respawn, never a down. On the GPU
  // sweep (177300fd) the respawn, B's snap and the duel took only 5 s, so B's blow landed inside
  // the guard: player.death, pvp.duel_won, respawn.sent and no downed.down, twice. Sweep 4, at a
  // few fps, was past it by then. Wait the guard out (plus a margin).
  const guardLeft = bledOutAt + 11_000 - Date.now();
  if (guardLeft > 0) await ctx.sleep(guardLeft);
  await downA(ctx, p);
  const t1 = Date.now();
  await a.keyHold(G, 2_400);
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return d.on&&!d.self;})()', 20_000, 'giving up clears the overlay')
    .catch(async (e) => { // OT3-278: did DownedGiveUp reach the server at all (downed.end giveup)?
      const ends = (ctx.serverLogTail(1e9).match(/[^\n]*downed\.(end|down)[^\n]*/g) || []).slice(-3).join(' | ');
      throw new Error(`${e.message}\nA: ${JSON.stringify((await downedOf(a)).self ?? null)}\nserver: ${ends}`);
    });
  assert.ok(Date.now() - t1 < 8_000, 'the give-up respawn was immediate, not the bleed-out');
  assert.ok(/downed\.end.*giveup/.test(ctx.serverLogTail(1e9)), 'the server logged the give-up');
  await a.waitFor('Number(window.omw.state.hp||"0") > 0', 8_000, 'alive after the give-up respawn');
  assert.ok(near(JSON.parse(await a.eval('window.omw.state.pose||"null"'))), 'respawned at the respawn point');
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
}
