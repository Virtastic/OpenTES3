// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2095 (finding 828): A TAB NOBODY LOOKS AT PLAYS ON AND DRAWS ONCE A SECOND. One retail player on WebGPU in
// Seyda Neen; another tab comes to the front for 20 s, then the game's own again. Where the browser of the harness does not
// call the page hidden, document.hidden is answered for it (said in the log): the engine and the page both ask it.
//
// FAILS: hidden, more than 2 or fewer than 0.5 drawn frames a second; fewer than 10 engine frames a second (the world must go
// on); the connection lost; on return, the first drawn frame later than 1 s, or fewer than 5 a second after it.
//
// Run: HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s2095 ... bash ci/jenkins/run-harness.sh
// WRITTEN, NOT RUN (2026-12-22).
import assert from 'node:assert/strict';
import { RETAIL, LOADING_CLEAR, gpuErrors, webgpuRun } from './_wgproof.mjs';

export const bootTimeoutMs = 420_000;
export const FORCE = `(function(on){ Object.defineProperty(document, 'hidden', { configurable: true, get: function(){ return on; } });
  document.dispatchEvent(new Event('visibilitychange')); return document.hidden; })`;

/** What is wrong with the three stretches ({ s, drawn, pumped } each; backMs: to the first drawn frame). */
export function hiddenProblems({ hidden, shown, backMs }) {
  const out = [], rate = (n, s) => (s > 0 ? n / s : 0);
  const drawn = rate(hidden.drawn, hidden.s), pumped = rate(hidden.pumped, hidden.s);
  if (drawn > 2) out.push(`hidden, ${drawn.toFixed(1)} frames a second are drawn, limit 2`);
  if (drawn < 0.5) out.push(`hidden, ${drawn.toFixed(2)} frames a second are drawn: what is freed by drawing piles up`);
  if (pumped < 10) out.push(`hidden, the engine runs ${pumped.toFixed(1)} frames a second: the world stands still`);
  if (!(backMs <= 1000)) out.push(`back in front, the first drawn frame came after ${backMs} ms`);
  if (rate(shown.drawn, shown.s) < 5) out.push(`back in front, ${rate(shown.drawn, shown.s).toFixed(1)} frames a second`);
  return out;
}

export default async function run(ctx) {
  if (!webgpuRun()) { ctx.log('NOTE: s2095 needs a WebGPU run (HARNESS_RENDERER=webgpu); nothing was tested'); return; }
  const c = await ctx.launchClient('hidden', '', { ...RETAIL, renderer: 'webgpu' });
  await c.waitFor(LOADING_CLEAR, 60_000, 'the loading screen cleared');
  await c.dismissTour?.();
  await ctx.sleep(8_000);
  await c.eval(`(function(){ var f = Module._omw_pump_frame; window.__pumped = 0;
    Module._omw_pump_frame = function(){ window.__pumped++; return f.apply(this, arguments); }; return 1; })()`);
  const read = async () => JSON.parse(String(await c.eval('JSON.stringify({ t: performance.now(), drawn: Module._omw_webgpu_frames(), pumped: window.__pumped })')));
  const span = async (ms) => { const a = await read(); await ctx.sleep(ms); const b = await read(); return { s: (b.t - a.t) / 1000, drawn: b.drawn - a.drawn, pumped: b.pumped - a.pumped }; };
  const before = await span(5_000);

  let target = await c.cdp('Target.createTarget', { url: 'about:blank' }).catch(() => null);
  await ctx.sleep(1_500);
  const real = (await c.eval('document.hidden')) === true;
  if (!real) {
    if (target) await c.cdp('Target.closeTarget', { targetId: target.targetId }).catch(() => {});
    target = null;
    assert.equal(await c.eval(`${FORCE}(true)`), true, 'the page could not be hidden');
  }
  await ctx.sleep(2_000);
  const hidden = await span(20_000);
  assert.equal(await c.eval('document.hidden'), true, 'the page was not hidden all the time');
  assert.equal(await c.eval('window.omw.state.state'), 'Joined', 'the connection was lost in the background');

  // Timed in the page: from the moment it is shown again to the next drawn frame.
  await c.eval(`(function(){ window.__back = null; var n;
    function look(){ if (Module._omw_webgpu_frames() > n) window.__back = Math.round(performance.now() - t); else setTimeout(look, 5); }
    var t = 0; document.addEventListener('visibilitychange', function f(){ if (document.hidden) return; document.removeEventListener('visibilitychange', f); t = performance.now(); n = Module._omw_webgpu_frames(); look(); }); return 1; })()`);
  if (target) { await c.cdp('Target.closeTarget', { targetId: target.targetId }).catch(() => {}); await c.cdp('Page.bringToFront').catch(() => {}); } else await c.eval(`${FORCE}(false)`);
  await c.waitFor('window.__back !== null', 15_000, 'a frame drawn after the return');
  const backMs = Number(await c.eval('window.__back'));
  const shown = await span(5_000);
  ctx.log(`${real ? 'another tab in front' : 'document.hidden answered for the browser'}: before ${JSON.stringify(before)}, hidden ${JSON.stringify(hidden)}, back after ${backMs} ms, ${JSON.stringify(shown)}`);
  assert.deepEqual(gpuErrors(c), []);
  assert.deepEqual(hiddenProblems({ hidden, shown, backMs }), []);
  ctx.log('PASS: the hidden tab played on and drew about once a second');
  c.close();
}
