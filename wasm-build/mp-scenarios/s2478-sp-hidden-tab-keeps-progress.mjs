// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2478 (OT3-3742, finding 2790): SINGLE PLAYER IN A TAB NOBODY LOOKS AT KEEPS ITS PROGRESS. The free demo runs, nothing has
// been saved, the tab is hidden for a little over two minutes: an Autosave stands in the browser's store while the tab is still
// hidden, made once, and nothing shows on the screen. Back in front the game goes on at once. Hidden again at once: nothing was
// played, nothing is saved. Hidden with the journal open: no save, and the journal stays. Then the page is loaded anew, and F9 at the
// title menu brings the saved game back; played on and hidden again, the same file is written over.
// The tab is hidden by answering document.hidden for the browser (s2095's way): the pump, the engine and the page all ask it. That the
// browser really throws a tab away is not played here.
//
// About 13 minutes, most of it waiting. NOT RUN.
import assert from 'node:assert/strict';
import { FORCE } from './s2095-hidden-tab-rests.mjs';

export const bootTimeoutMs = 300_000;
const STEP = 60_000;
const SPACE = { key: ' ', code: 'Space', keyCode: 32, text: ' ' };
const F9 = { key: 'F9', code: 'F9', keyCode: 120, text: '' };
const J = { key: 'j', code: 'KeyJ', keyCode: 74, text: 'j' };
const running = '!!(window.Module && Module.__omwRunning)';
const saves = "OmwSpSaves.listSaves('demo').then(function(l){ return JSON.stringify(l.map(function(x){ return [x.file, x.size]; })); })";
/** Counts what the engine is asked and what it answers, and how long the save takes. */
const WATCH = `(function(){ var f = Module._omw_away_save; window.__away = [];
  Module._omw_away_save = function(){ var t = performance.now(), r = f(); window.__away.push([r, Math.round(performance.now() - t)]); return r; }; return 1; })()`;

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
  const c = await ctx.launchClient('sp-away', '', { rawPath: '/index.html?nomw', noAuto: true, noJoin: true });
  await c.waitFor('window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'first frame');
  await pressUntilRunning(c, ctx, SPACE, 'New Game from the title menu');
  assert.equal(await c.eval('typeof Module._omw_away_save'), 'function', 'the engine has the export');
  await c.eval(WATCH);
  await ctx.sleep(45_000); // more than the 30 s that are worth a save, also at a low frame rate
  assert.deepEqual(JSON.parse(await c.evalAsync(saves)), [], 'nothing is saved yet');
  const asked = async () => JSON.parse(await c.eval('JSON.stringify(window.__away)'));
  const hide = async (on) => assert.equal(await c.eval(`${FORCE}(${on})`), on);

  await hide(true);
  await ctx.sleep(100_000);
  assert.deepEqual(await asked(), [], 'a short look at another tab costs nothing');
  await c.waitFor('window.__away.length > 0', STEP, 'the engine is asked after two minutes');
  await ctx.sleep(5_000);
  const first = await asked(), list = JSON.parse(await c.evalAsync(saves));
  ctx.log(`  saved in ${first[0][1]} ms; in the store while still hidden: ${JSON.stringify(list)}`);
  assert.equal(first.length, 1);
  assert.equal(first[0][0], 1, 'the engine saved');
  assert.equal(list.length, 1);
  assert.match(list[0][0], /^Autosave/);
  assert.ok(list[0][1] > 5_000, `a save of ${list[0][1]} bytes`);

  await c.eval(`(function(){ var f = Module._omw_pump_frame, t = performance.now(); window.__back = null;
    Module._omw_pump_frame = function(){ var r = f(); if (window.__back === null) window.__back = Math.round(performance.now() - t); return r; }; return 1; })()`);
  await hide(false);
  await c.waitFor('window.__back !== null', 15_000, 'a frame after the return');
  ctx.log(`  back in front: the first frame was done after ${await c.eval('window.__back')} ms`);

  await hide(true);
  await c.waitFor('window.__away.length > 1', 180_000, 'the engine is asked again');
  assert.equal((await asked())[1][0], 0, 'nothing was played since, so nothing is saved');
  await hide(false);

  await ctx.sleep(45_000);
  await c.key(J);
  await ctx.sleep(3_000);
  await hide(true);
  await c.waitFor('window.__away.length > 2', 180_000, 'the engine is asked with the journal open');
  assert.equal((await asked())[2][0], 0, 'F5 is refused with a window open, and so is this');
  await hide(false);
  assert.deepEqual(JSON.parse(await c.evalAsync(saves)), list, 'the one save is as it was');

  await c.eval('setTimeout(function(){ window.__omwAllowLeave = true; location.reload(); }, 50); window.__s2478 = 1');
  await c.waitFor('!window.__s2478 && window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'the page loaded anew and drew');
  await pressUntilRunning(c, ctx, F9, 'F9 loads the Autosave');

  // Played on from the Autosave and hidden once more: the same file is written over, and F9 still loads it.
  await c.eval(WATCH);
  await ctx.sleep(45_000);
  await hide(true);
  await c.waitFor('window.__away.length > 0', 180_000, 'the engine is asked after the load');
  assert.equal((await asked())[0][0], 1, 'the engine saved again');
  await hide(false);
  const again = JSON.parse(await c.evalAsync(saves));
  assert.deepEqual(again.map((x) => x[0]), list.map((x) => x[0]), 'over the same file');
}
