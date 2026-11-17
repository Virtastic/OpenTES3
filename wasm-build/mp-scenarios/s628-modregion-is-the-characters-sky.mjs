// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s628: A QUEST SCRIPT'S ModRegion (THE ENDGAME BLIGHT) AND ChangeWeather LEAVE THE ENGINE THAT RAN
// THEM, ARE SAVED ON THAT CHARACTER, AND REACH EXACTLY THE PLAYERS WHO SEE ITS WORLD (OT3-83,
// with OT3-278's [sharing] weatherOverrides = "character", the default).
//
// OT3-83: skyextensions.cpp notes ModRegion and ChangeWeather as ScriptNotes; avatars.lua sends
// them (WorldModRegion / WorldWeatherScript). In mode 'character' (OT3-278) the server files them
// on the running character's doc (core/weather.ts personalOverride: weather.override), sends them
// to that character's party followers and replays them at join (WeatherOverrides); world.lua
// mirrors the set it applied as window.omw.state.weatherOverrides ("m:<region>" for a ModRegion,
// "w:<region>=<n>" for a ChangeWeather).
//
//   1. A and B stand in Seyda Neen (Bitter Coast Region), not in a party. A's engine runs
//      `ModRegion "Bitter Coast Region" 0 0 0 0 0 0 0 100 0 0` (blight only) with Fargoth as the
//      implicit ref (the mwscript: hook = a dialogue result's line): the server files it as A's
//      (weather.override kind modregion); B's sky set does not get it.
//   2. A's engine runs `ChangeWeather "Bitter Coast Region" 4` (rain): filed as A's too (kind
//      weather) -- a non-holder's script weather is no longer lost.
//   3. A invites B to a party: B now sees A's world (the anchor is the leader) and B's sky set
//      holds A's ModRegion.
//   4. A relogs: the saved ModRegion is replayed to A at join.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run): the region record id is
// "Bitter Coast Region"; the hook's MWScript compiler takes ModRegion's ten chances space-separated.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { FARGOTH, RETAIL, SEYDA, STEP, partyUp, relog, seydaPair, srvEvents, waitSrv } from './_phase.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
const REGION = 'Bitter Coast Region';
const MOD = `m:${REGION.toLowerCase()}`;
const skyOf = async (c) => String(await c.eval('window.omw.state.weatherOverrides||""')).split(',').filter(Boolean);

/** mwscript:<rec>:<line> on `c`, waiting for the hook's own answer (s209's runHook). */
async function runHook(ctx, c, rec, line, budgetMs = 4 * STEP) {
  const said = () => c.logMatches(/\[mp\] (mpTestRunScript|nearestContentRef)/);
  const until = Date.now() + budgetMs;
  let last = '';
  while (Date.now() < until) {
    const n0 = said().length;
    await c.cmd(`mwscript:${rec}:${line}`);
    let ran, missed;
    while (Date.now() < until && !ran && !missed) {
      await ctx.sleep(500);
      const fresh = said().slice(n0);
      if (fresh.length) last = fresh.join(' | ');
      assert.ok(!fresh.some((l) => /engine built without OMW_TEST_HOOKS/.test(l)), 'the engine has no mp.testRunResult: bake it with TEST_HOOKS=1');
      ran = fresh.find((l) => /mpTestRunScript: \S+.* id=/.test(l));
      missed = fresh.some((l) => /mpTestRunScript: no ref of/.test(l));
    }
    if (ran) return ran;
    if (missed) await ctx.sleep(2_000);
  }
  throw new Error(`${c.name}: mwscript:${rec}:${line} never ran (console: ${last || 'no answer from the hook'})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await seydaPair(ctx, ['wo-a', 'wo-b']);
  const nameA = `wo-a-${ctx.runId}`.toLowerCase(), nameB = `wo-b-${ctx.runId}`.toLowerCase();
  const filed = (who, kind) => srvEvents(ctx, 'weather.override').filter((e) => String(e.from).toLowerCase() === who
    && e.kind === kind && String(e.region).toLowerCase() === REGION.toLowerCase());
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(FARGOTH.id)}]`, 4 * STEP,
    "A's engine shows no Fargoth near A: the hook would find no ref");

  // --- 1. ModRegion: A's, not B's.
  ctx.log(`hook: ${await runHook(ctx, a, FARGOTH.id, `ModRegion "${REGION}" 0 0 0 0 0 0 0 100 0 0`)}`);
  await waitSrv(ctx, 'weather.override', () => filed(nameA, 'modregion')[0], 3 * STEP,
    `A's engine ran ModRegion but the server never filed it on A (no weather.override kind modregion)`);
  await ctx.sleep(5_000);
  assert.ok(!(await skyOf(b)).includes(MOD), `B, not in A's world, got A's ModRegion: ${JSON.stringify(await skyOf(b))}`);
  assert.deepEqual(filed(nameB, 'modregion'), [], 'the ModRegion was filed on B as well');
  assert.equal(srvEvents(ctx, 'weather.modregion').length, 0, 'the ModRegion was saved as the WORLD\'s sky (mode shared), not A\'s');
  ctx.log('ok: ModRegion filed on A only');

  // --- 2. ChangeWeather from a non-holder: filed, not lost.
  ctx.log(`hook: ${await runHook(ctx, a, FARGOTH.id, `ChangeWeather "${REGION}" 4`)}`);
  await waitSrv(ctx, 'weather.override', () => filed(nameA, 'weather')[0], 3 * STEP,
    `A's engine ran ChangeWeather but the server never filed it (no weather.override kind weather)`);
  ctx.log(`ok: ChangeWeather filed on A (A is weather holder: ${await a.eval('window.omw.state.isWeatherHolder')})`);

  // --- 3. A party: B sees A's world, and A's sky with it.
  await partyUp(ctx, a, [[b, 'wo-b']]);
  await b.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(MOD)}) >= 0`, STEP,
    'B, following A\'s world in A\'s party, did not get A\'s ModRegion');
  ctx.log(`ok: B's sky set in A's party: ${JSON.stringify(await skyOf(b))}`);

  // --- 4. Saved: A relogs and gets it back.
  a = await relog(ctx, a, 'wo-a');
  await a.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(MOD)}) >= 0`, STEP,
    'A\'s ModRegion was not replayed to A at join');
  ctx.log('PASS: a quest\'s ModRegion and ChangeWeather are filed on the character that ran them, reach its party, and survive a relog');
}
