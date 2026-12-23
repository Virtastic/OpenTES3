// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2077 (OT3-1859, finding 1086): SINGLE PLAYER LOSES ITS GRAPHICS CARD AND KEEPS ITS PROGRESS. The free demo
// runs, nothing has been saved, the graphics card goes: the page has the engine write an Autosave before it
// reloads, says so, and after the reload F9 at the title menu brings that game back. With WebGL2 the context
// is really taken away; with WebGPU the page is told what the engine tells it on a lost device.
// The journal is open at that moment (finding 1677: an open window cost the whole save).
import assert from 'node:assert/strict';

export const bootTimeoutMs = 300_000;
const STEP = 60_000;
const SPACE = { key: ' ', code: 'Space', keyCode: 32, text: ' ' };
const F9 = { key: 'F9', code: 'F9', keyCode: 120, text: '' };
const running = '!!(window.Module && Module.__omwRunning)';
const saves = "OmwSpSaves.listSaves('demo').then(function(l){ return JSON.stringify(l.map(function(x){ return [x.file, x.size, x.player]; })); })";

async function pressUntilRunning(c, ctx, key, what) {
  await c.eval("document.getElementById('canvas').focus(); 1");
  for (const by = Date.now() + STEP; Date.now() < by;) {
    if (await c.eval(running)) return;
    await c.key(key);
    await ctx.sleep(3_000);
  }
  throw new Error(`timeout (${STEP}ms) waiting for: engine running (${what})`);
}

export default async function run(ctx) {
  const c = await ctx.launchClient('sp-gpu', '', { rawPath: '/index.html?nomw', noAuto: true, noJoin: true });
  await c.waitFor('window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'first frame');
  await pressUntilRunning(c, ctx, SPACE, 'New Game from the title menu');
  await ctx.sleep(8_000);
  assert.deepEqual(JSON.parse(await c.evalAsync(saves)), [], 'nothing is saved yet');
  assert.equal(await c.eval("typeof Module._omw_rescue_save"), 'function', 'the engine has the export');

  await c.key({ key: 'j', code: 'KeyJ', keyCode: 74, text: 'j' });
  await ctx.sleep(3_000);
  const how = await c.eval(`(function(){
    window.__s2077 = 1; // gone after the reload
    if (window.__omwRenderer && window.__omwRenderer.chosen === 'webgpu') { window.omwWebGpuDeviceLost(1, 's2077'); return 'webgpu'; }
    document.getElementById('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); return 'webgl2'; })()`);
  await c.waitFor("/saved as .Autosave/.test((document.getElementById('omw-fatal-d') || {}).textContent || '')", 10_000, 'the panel says the game was saved');
  await c.waitFor('!window.__s2077 && window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'the page reloaded and drew');
  const list = JSON.parse(await c.evalAsync(saves));
  ctx.log(`  renderer=${how} saves after the reload: ${JSON.stringify(list)}`);
  assert.equal(list.length, 1);
  assert.match(list[0][0], /^Autosave/);
  assert.ok(list[0][1] > 20_000, 'a whole save');
  await pressUntilRunning(c, ctx, F9, 'F9 loads the Autosave');
}
