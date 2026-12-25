// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1842: A COMPANION HEALS WHILE ITS PLAYER SLEEPS. Finding 591 (OT3-1935). Vanilla restores every NPC
// near a sleeper; here the rest ran on the sleeper's client only, on copies, and the real follower on the
// sim peer stayed wounded.
//
// What it proves (A recruits a peaceful NPC in Seyda Neen by s1334's path; B stands there, awake):
//   1. two small friendly blows of A wound it, and both screens show the same wound;
//   2. two hours pass on A's clock with no sleep (rest: moves the clock only): the wound stays;
//   3. A SLEEPS eight hours: its health rises on B's screen, who never slept (so the peer's own actor
//      healed, not A's copy), and has not fallen back 10 s later on either.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: as s1334 (hitn: goes through the peer's friendlyHit, the claim
// is admitted); sleep: is the engine's own sleep (s150).
// RETAIL DATA + sim peer + TEST_HOOKS; engine, server and peer with OT3-1935. Unrun at commit time.
import assert from 'node:assert/strict';
import { goToCompanion } from './_companion.mjs';
import { PEACEFUL, RETAIL, STEP, pickShared, rowOf, seydaPair, srvEvents, waitSrv } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, ['cst-a', 'cst-b']);
  // Tribunal's sleep ambush would wake A (s150): past its first stage it rolls no more.
  await a.cmd('quest:tr_dbattack:50');
  const rec = await pickShared(ctx, [a, b], PEACEFUL);
  const start = await rowOf(a, rec);
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await ctx.sleep(5_000);
  await a.cmd(`dlg:${rec}`);
  await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', STEP, `the dialogue lock on "${rec}"`);
  const before = srvEvents(ctx, 'actor.follow_claim').length;
  await a.cmd(`follow:${rec}`);
  await a.cmd('dlg:release');
  await waitSrv(ctx, 'actor.follow_claim', (ev) => ev.slice(before).find((e) => e.from === a.name && e.follow != null), STEP,
    `the server admitted A's claim on "${rec}"`);
  const at = await goToCompanion(ctx, a, rec, start);
  await b.cmd(`snapto:${Math.round(at.x - 200)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
  await ctx.sleep(8_000);

  const hp = async (c) => Number((await rowOf(c, rec))?.hp);
  const until = async (c, ok, ms) => { let v = await hp(c); for (const t = Date.now() + ms; Date.now() < t && !ok(v); v = await hp(c)) await ctx.sleep(500); return v; };
  const full = await hp(b);
  assert.ok(full > 0, `no health for "${rec}" on B's screen`);

  // --- 1. the wound (two blows: a leader's first three are forgiven).
  for (let i = 0; i < 2; i++) { await a.cmd(`hitn:${rec}:8`); await ctx.sleep(3_000); }
  const hurt = await until(b, (v) => v < full - 4, STEP);
  assert.ok(hurt < full - 4, `the blows left no wound on B's screen (${full} -> ${hurt})`);
  ctx.log(`"${rec}": ${full} -> ${hurt}`);

  // --- 2. a wait heals nobody.
  await a.cmd('rest:2');
  await ctx.sleep(8_000);
  const waited = await hp(b);
  assert.ok(waited < hurt + 1, `two hours without sleep healed the companion (${hurt} -> ${waited})`);

  // --- 3. a sleep does.
  await a.eval("window.omw.state.slept = ''; 1");
  await a.cmd('sleep:8');
  await a.waitFor('String(window.omw.state.slept||"") !== ""', STEP, 'the engine answered the sleep');
  const slept = await until(b, (v) => v > waited + 4, STEP);
  assert.ok(slept > waited + 4, `eight hours of sleep left the companion wounded on B's screen (${waited} -> ${slept}, full ${full})`);
  await ctx.sleep(10_000);
  const [la, lb] = [await hp(a), await hp(b)];
  assert.ok(la > waited + 4 && lb > waited + 4, `the healed bar fell back (A ${la}, B ${lb}, wounded ${waited})`);
  const errs = [...a.luaErrors(), ...b.luaErrors()];
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: ${waited} -> ${slept} over A's sleep, on the screen of B who stayed awake`);
}
