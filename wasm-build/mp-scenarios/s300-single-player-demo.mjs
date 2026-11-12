// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s300 (OT3-293 part 1): SINGLE PLAYER FROM THE FRONT PAGE. The chooser at "/" -> Morrowind ->
// "Try the free demo" boots index.html?nomw with NO multiplayer parameter, no socket and no mp
// Lua; a vanilla quicksave lands in IDBFS, survives a reload, and loads back.
//
// WRITTEN, NOT YET RUN. It needs one harness affordance that does not exist yet:
// launchClient(name, '', { rawPath: '/' }) -- open a page path as-is, without the mp=/mpauto
// fragment and query launchClient always builds, and without waiting for Joined (single
// player never joins). Until mp-harness.mjs grows that option this scenario SKIPs.
import assert from 'node:assert/strict';

export const bootTimeoutMs = 300_000;
const STEP = 60_000;
const SAVES = '/userdata/data-home/openmw/saves';

export default async function run(ctx) {
  let c;
  try {
    c = await ctx.launchClient('sp-demo', '', { rawPath: '/', noAuto: true, noJoin: true });
  } catch (e) {
    ctx.log(`SKIP: the harness cannot open a raw page yet (rawPath): ${e && e.message || e}`);
    return;
  }
  // 1. The chooser renders before any sign-in, Morrowind leads to the source step.
  await c.waitFor("!document.getElementById('chooser').hidden", STEP, 'the chooser renders');
  await c.eval("document.getElementById('card-sp').click(); 'ok'");
  await c.waitFor("!document.getElementById('sp-source').hidden", 5_000, 'the source step opens');
  await c.eval("document.getElementById('src-demo').click(); 'ok'");

  // 2. The demo boots as single player.
  await c.waitFor("/index\\.html\\?nomw/.test(location.href)", STEP, 'navigated to the demo');
  await c.waitFor('window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'first frame');
  assert.equal(await c.eval('!!window.__omwMPEnabled'), false, 'no multiplayer');
  assert.equal(await c.eval('document.title'), 'Morrowind');
  assert.equal(await c.eval("/mp\\.omwscripts/.test(FS.readFile('/openmw.cfg',{encoding:'utf8'}))"), false, 'no mp Lua');
  assert.equal(await c.eval('window.__omwSavesEnabled'), true);

  // 3. Into the game (the demo's chargen auto-confirms), then a vanilla quicksave (F5).
  await c.waitFor("Module.__omwRunning === true", STEP, 'engine running');
  await ctx.sleep(8_000);
  const before = await c.eval(`(function(){ try { return FS.readdir('${SAVES}').length; } catch(e){ return 0; } })()`);
  await c.eval("window.dispatchEvent(new KeyboardEvent('keydown',{key:'F5',code:'F5',keyCode:116})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'F5',code:'F5',keyCode:116})); 'ok'");
  // Saves live one folder per character under SAVES; count every .omwsave below it.
  const countSaves = `(function(){ var n=0; function w(d){ try { FS.readdir(d).forEach(function(e){ if(e==='.'||e==='..')return; var p=d+'/'+e; if(FS.isDir(FS.stat(p).mode)) w(p); else if(/\\.omwsave$/.test(e)) n++; }); } catch(e){} } w('${SAVES}'); return n; })()`;
  await c.waitFor(`${countSaves} > 0`, STEP, 'the quicksave is written');
  await c.eval("new Promise(function(r){ window.__omwSync(); setTimeout(function(){ r('synced'); }, 2000); })");
  ctx.log(`  saves before=${before} after=${await c.eval(countSaves)}`);

  // 4. Reload: the save is still there (IDBFS), and F9 loads it without a refusal box.
  await c.reload();
  await c.waitFor('window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'first frame after reload');
  await c.waitFor(`${countSaves} > 0`, STEP, 'the save survived the reload');
  await c.waitFor("Module.__omwRunning === true", STEP, 'engine running again');
  await c.eval("window.dispatchEvent(new KeyboardEvent('keydown',{key:'F9',code:'F9',keyCode:120})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'F9',code:'F9',keyCode:120})); 'ok'");
  await ctx.sleep(10_000);
  const log = String(await c.eval("(document.getElementById('log')||{}).innerText||''"));
  assert.doesNotMatch(log, /Loading is disabled in multiplayer|Saving is disabled in multiplayer/);
  assert.doesNotMatch(log, /\[mp\]/, 'no multiplayer lines in a single-player boot');
}
