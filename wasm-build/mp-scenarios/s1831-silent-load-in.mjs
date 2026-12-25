// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1831 (OT3-1917 / OT3-1063 finding 580): NOTHING IS HEARD UNTIL THE LOADING SCREEN LIFTS. A meter
// (an AnalyserNode beside every connection to the speakers) runs in the page from before its own
// scripts, and notes the loudest sample and whether the loading screen covers the game, 25 times a
// second. One retail client joins, then the same tab reloads without ?start (what a returning
// character does; s1713) and joins again.
// Asserted, on each of the two boots:
//   - the audio context ran while the screen was up (else the run proves nothing, FAIL and say so);
//   - every sample taken while the screen covered the game is silent;
//   - the game is heard within 60 s of the screen lifting (nobody is left muted).
//   HARNESS_LANES=1 SCENARIOS=s1831 ... bash ci/jenkins/run-harness.sh   (either renderer)
// WRITTEN, NOT RUN (2026-12-22). Page only: any engine image that carries this play/index.html.
import assert from 'node:assert/strict';
import { RETAIL, reloadJoined } from './_wgproof.mjs';

export const bootTimeoutMs = 420_000;
export const SILENT = 0.0005;
/** Runs in the page before its own scripts. */
export const METER = `(function(){
  var connect = AudioNode.prototype.connect, taps = [], buf = new Float32Array(2048);
  window.__heard = [];
  AudioNode.prototype.connect = function(d){
    if (d instanceof AudioDestinationNode) { var a = this.context.createAnalyser(); a.fftSize = 2048; connect.call(this, a); taps.push(a); }
    return connect.apply(this, arguments);
  };
  setInterval(function(){
    var pk = 0; if (!taps.length) return;
    taps.forEach(function(a){ a.getFloatTimeDomainData(buf); for (var i = 0; i < buf.length; i++) pk = Math.max(pk, Math.abs(buf[i])); });
    var el = document.getElementById('loading'), on = !!el && el.style.display !== 'none' && !el.classList.contains('hide');
    window.__heard.push([Math.round(performance.now()), pk, on ? 1 : 0, taps[0].context.state === 'running' ? 1 : 0]);
  }, 40);
})();`;

/** One boot's samples -> what was heard under the screen and after it. Pure (s1831plan.test.ts). */
export function judge(rec) {
  const lifted = rec.findIndex((r, i) => !r[2] && rec.slice(0, i).some((x) => x[2]));
  const under = rec.filter((r, i) => r[2] && r[3] && (i === 0 || rec[i - 1][2])); // not the sample the screen came up on
  const after = lifted < 0 ? [] : rec.slice(lifted).filter((r) => !r[2]);
  return { lifted: lifted < 0 ? null : rec[lifted][0], under: under.length, loudUnder: Math.max(0, ...under.map((r) => r[1])),
    loudAfter: Math.max(0, ...after.map((r) => r[1])) };
}

async function check(ctx, c, what) {
  let j = null;
  for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
    j = judge(JSON.parse(String(await c.eval('JSON.stringify(window.__heard)'))));
    if (j.lifted !== null && j.loudAfter > SILENT) break;
  }
  ctx.log(`${what}: ${JSON.stringify(j)}`);
  assert.ok(j.lifted !== null, `${what}: the loading screen never lifted`);
  assert.ok(j.under > 25, `${what}: only ${j.under} samples with running audio under the screen: nothing to prove`);
  assert.ok(j.loudUnder <= SILENT, `${what}: heard behind the loading screen (peak ${j.loudUnder})`);
  assert.ok(j.loudAfter > SILENT, `${what}: silent for 60 s after the screen lifted`);
}

export default async function run(ctx) {
  const c = await ctx.launchClient('hush', '', { ...RETAIL, noJoin: true, newDocScript: METER });
  // Chrome gives a page no sound before the player's first click (s590): one stands in for it on
  // each boot, early, so that the engine's audio context runs from its first sound on.
  const clicks = setInterval(() => { c.evalGesture('1').catch(() => {}); }, 1_000);
  try {
    await c.waitFor('window.omw && window.omw.state && window.omw.state.state === "Joined"', bootTimeoutMs, 'joined');
    await check(ctx, c, 'first join');
    await reloadJoined(ctx, c, { search: { start: null }, what: 'rejoined after a reload without ?start' });
    await check(ctx, c, 'returning join');
  } finally { clearInterval(clicks); }
  ctx.log('PASS: OT3-1917 (silent under the loading screen on both joins, heard after it)');
  c.close();
}
