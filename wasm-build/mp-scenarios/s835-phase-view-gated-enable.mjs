// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s835: A RETURNING CHARACTER'S ENGINE HOLDS THEIR VIEW OF A FAR REF, SO A SCRIPT'S ENABLE OF IT
// IS A REAL CHANGE AND IS REPORTED (OT3-723, option (a) of OT3-681).
//
// World::enable records a script note only when the ref WAS disabled on that engine. A ?start=
// client, like every returning character, never ran Startup: a cell it has not loaded holds every
// ref at the content default (enabled), whatever the world's base says. Dagoth Gares is disabled
// by vanilla Startup (the world's base since OT3-541), so an Enable of him from Balmora under a
// gate the server cannot judge (a global, a timer, a distance) changed nothing and sent nothing.
// OT3-676 covers only the orders' own stage; this scenario uses NO stage at all.
//
// Now the server sends the character's view at join (phase/viewmirror.ts: PhaseView), and the
// client loads the cave's store and switches Gares off there (objects.lua MP_PhaseView).
//
//   1. A starts in Caius's house, far from Ilunibi. The server logs phase.view_mirror for A
//      with the cave listed, and A's engine logs "[mp] phase view applied" with off >= 1.
//   2. One MWScript line runs on Caius (mwscript: hook): "dagoth gares"->Enable. No journal is
//      written. A's engine records the change and reports it: the server captures an enable of
//      Gares' ref in "Ilunibi, Soul's Rattle" from A's engine (from=human), written as A's
//      `enabled` fact. B, beside A, holds nothing on the ref.
//   3. Without the view (before OT3-723) step 2 captured nothing: the Enable was no change.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the mwscript: hook runs an explicit-ref line ("dagoth gares"->Enable) from Caius's context
//     against the ref in the far cave (the store the view loaded);
//   - the join's view is applied before the hook runs (a few cells per frame; waited for).
// SERVER CONFIG: the scanner's real tables; [sharing] stageEnables at its default (on).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, acctName, factsOf, hasFact, ownerToken, realTables, resolveRef, srvEvents, waitSrv } from './_phase.mjs';
import { STEP } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const HOUSE = "Balmora, Caius Cosades' House";
const CAIUS = 'caius cosades';
const CAVE = "Ilunibi, Soul's Rattle";
const GARES = 'dagoth gares';
const GARES_KEY_FALLBACK = 'c:470765:1';
const GARES_REF = /^c:470765:\d+$/;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: HOUSE };
  const a = await ctx.launchClient('pv-a', '', boot);
  const b = await ctx.launchClient('pv-b', '', boot);
  let garesKey = GARES_KEY_FALLBACK;
  try { garesKey = resolveRef(GARES, CAVE)?.key ?? garesKey; } catch (e) { ctx.log(`  (the tables do not resolve ${GARES}: ${e.message}; using ${garesKey})`); }
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CAIUS)}]`, 300_000, `${c.name} sees Caius`);
  }
  const token = await ownerToken(ctx);

  // --- 1. the view at join.
  const mirrors = srvEvents(ctx, 'phase.view_mirror');
  ctx.log(`view mirrors: ${JSON.stringify(mirrors.slice(-2))}`);
  assert.ok(mirrors.length >= 2 && mirrors.every((m) => m.off > 0), `the join sent no view with refs off (Startup disables Gares in the base): ${JSON.stringify(mirrors)}`);
  const until = Date.now() + STEP;
  while (a.logMatches(/\[mp\] phase view applied: cells=\d+ off=[1-9]/).length === 0) {
    assert.ok(Date.now() < until, `A's engine never applied the view (${a.logMatches(/\[mp\] phase view/).slice(-2).join(' | ') || 'no phase view line'})`);
    await ctx.sleep(500);
  }

  // --- 2. a script's Enable of the far ref, with no journal stage.
  const capturesBefore = srvEvents(ctx, 'phase.capture').length;
  const garesEnables = () => srvEvents(ctx, 'phase.capture').slice(capturesBefore)
    .filter((e) => e.kind === 'enable' && (e.refKey === garesKey || GARES_REF.test(String(e.refKey))) && String(e.cellKey).toLowerCase() === CAVE.toLowerCase());
  await a.cmd(`mwscript:${CAIUS}:"${GARES}"->Enable`);
  let cap;
  try {
    cap = await waitSrv(ctx, 'phase.capture', () => garesEnables()[0], STEP, `the server captured A's engine's enable of ${GARES} in "${CAVE}"`);
  } catch (e) {
    const notes = a.logMatches(/\[mp\] script enable note/).slice(-4).join('\n    ') || 'none (World::enable recorded no change: the view did not hold him off)';
    throw new Error(`${e.message}\n  A's engine on the enable:\n    ${notes}\n  hook: ${a.logMatches(/mpTestRunScript/).slice(-2).join(' | ') || 'no answer'}`);
  }
  ctx.log(`captured: ${JSON.stringify(cap)}`);
  assert.equal(cap.from, 'human', `the enable came from ${cap.from}, not A's own engine`);
  assert.equal(cap.result, 'written', `the enable was not written as a fact (result ${cap.result})`);
  const [fa, fb] = [await factsOf(ctx, token, acctName(ctx, 'pv-a')), await factsOf(ctx, token, acctName(ctx, 'pv-b'))];
  assert.ok(hasFact(fa, cap.cellKey, cap.refKey, 'enabled'), `A holds no enabled fact on ${cap.refKey}: ${JSON.stringify(fa).slice(0, 500)}`);
  assert.ok(!hasFact(fb, cap.cellKey, cap.refKey), `B holds a fact on ${cap.refKey}: ${JSON.stringify(fb).slice(0, 500)}`);
  assert.ok(garesEnables().every((e) => e.charId === cap.charId), `captured for another character: ${JSON.stringify(garesEnables())}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: a far Enable of ${GARES} with no stage became A's fact through A's engine (the view held him off)`);
}
