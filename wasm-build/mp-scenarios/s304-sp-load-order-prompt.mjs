// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s304 (OT3-310): A SAVE MADE WITH A DIFFERENT LOAD ORDER WARNS BEFORE IT LOADS. The two s303
// test plugins (made here at run time, _spmods.mjs: s303-a.esp, s303-b.omwaddon) are installed
// in order [a, b]; a New Game is quicksaved (F5); the plugins are reordered to [b, a] the way
// the Mods page does; the demo boots again and F9 at the title menu loads that save through
// StateManager::loadGame, the same function the in-game Load menu calls. Every file is present,
// so the old missing-files prompt stays away; the new one (statemanagerimp.cpp confirmLoadOrder)
// must appear, naming the first differing position, and its default button (Yes = "load
// anyway") must load the game.
//
// The prompt is read from the engine log line it writes ("Saved game load order differs at
// position N: was X, now Y") -- the box itself is MyGUI, not DOM. Yes is the box's default key
// focus (InteractiveMessageBox::getDefaultKeyFocus picks the #{sYes} button), so Enter takes it.
//
// Same harness facilities as s300/s303. Unverified until a bake of this branch and a harness run.
import assert from 'node:assert/strict';
import { s303Mods } from './_spmods.mjs';

export const bootTimeoutMs = 300_000;
const STEP = 60_000;
const SAVES = '/omwsp/demo/saves';
const MODS = s303Mods();
const k = (key, code, keyCode, text = '') => ({ key, code, keyCode, text });
const SPACE = k(' ', 'Space', 32, ' ');
const F5 = k('F5', 'F5', 116);
const F9 = k('F9', 'F9', 120);
const ENTER = k('Enter', 'Enter', 13, '\r');
const firstFrame = 'window.__omwBoot && window.__omwBoot.firstFrame !== undefined';
const running = '!!(window.Module && Module.__omwRunning)';
const onFront = "!!window.OmwSpMods && !!document.getElementById('chooser')";
const PROMPT = /Saved game load order differs at position (\d+): was (\S+), now (\S+)/;
const countSaves = `(function(){ var n=0; function w(d){ try { FS.readdir(d).forEach(function(e){ if(e==='.'||e==='..')return; var p=d+'/'+e; if(FS.isDir(FS.stat(p).mode)) w(p); else if(/\\.omwsave$/.test(e)) n++; }); } catch(e){} } w('${SAVES}'); return n; })()`;

async function goTo(c, ctx, path) {
  await c.eval(`window.__omwAllowLeave = true; setTimeout(function(){ location.href = ${JSON.stringify(path)}; }, 50); 'ok'`);
  await ctx.sleep(3_000);
}
async function pressUntilRunning(c, ctx, key, what) {
  await c.eval("document.getElementById('canvas').focus(); 1");
  for (const by = Date.now() + STEP; Date.now() < by;) {
    if (await c.eval(running)) return;
    await c.key(key);
    await ctx.sleep(3_000);
  }
  if (!(await c.eval(running))) throw new Error(`timeout (${STEP}ms) waiting for: engine running (${what})`);
}
// Prompt lines from this tab: the harness console capture, else the page's own #log.
async function promptLines(c) {
  const page = String(await c.eval("(document.getElementById('log')||{}).innerText||''")).split('\n');
  return [...c.logMatches(PROMPT), ...page.filter((l) => PROMPT.test(l))];
}

export default async function run(ctx) {
  const c = await ctx.launchClient('sp-order', '', { rawPath: '/', noAuto: true, noJoin: true });
  await c.waitFor("!document.getElementById('chooser').hidden", STEP, 'the chooser renders');
  await c.evalAsync("(async function(){ await OmwSpMods.removeAll(); return 'ok'; })()");

  // 1. Install the two plugins, in order [a, b] (OmwSpMods.install, as the Mods page does).
  const files = MODS.plugins.files.map((f) => ({ rel: f.rel, b64: Buffer.from(f.bytes).toString('base64') }));
  const inst = JSON.parse(await c.evalAsync(`(async function(){
    var F = ${JSON.stringify(files)};
    function bytes(b64){ var s = atob(b64), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
    var modlib = await import('./modlib.mjs');
    var r = await OmwSpMods.install(modlib, { name: ${JSON.stringify(MODS.plugins.name)}, archiveName: '', files: F.map(function(f){
      var blob = new Blob([bytes(f.b64)]); return { rel: f.rel, size: blob.size, open: function(){ return blob.stream(); } }; }) });
    return JSON.stringify({ ok: !!r.ok, why: r.why || '', plugins: r.mod ? r.mod.plugins.map(function(p){ return p.file; }) : [] });
  })()`));
  assert.equal(inst.ok, true, `installing the test plugins failed: ${inst.why}`);
  assert.deepEqual(inst.plugins, ['s303-a.esp', 's303-b.omwaddon'], `installed plugin order ${JSON.stringify(inst.plugins)}`);

  // 2. Boot the demo, New Game, quicksave with [a, b].
  await c.eval("document.getElementById('card-sp').click(); 'ok'");
  await c.waitFor("!document.getElementById('sp-source').hidden", 5_000, 'the source step opens');
  await c.eval("document.getElementById('src-demo').click(); 'ok'");
  await c.waitFor("/index\\.html\\?nomw/.test(location.href)", STEP, 'navigated to the demo');
  const demoUrl = String(await c.eval('location.pathname + location.search'));
  await c.waitFor(firstFrame, bootTimeoutMs, 'first frame (plugins a, b)');
  await pressUntilRunning(c, ctx, SPACE, 'New Game from the title menu');
  await ctx.sleep(8_000);
  await c.key(F5);
  await c.waitFor(`${countSaves} > 0`, STEP, 'the quicksave is written');
  await c.eval("new Promise(function(r){ window.__omwSync(); setTimeout(function(){ r('synced'); }, 2000); })");

  // 3. Reorder to [b, a] the way the Mods page does.
  await goTo(c, ctx, '/');
  await c.waitFor(onFront, STEP, 'back on the front page');
  const moved = JSON.parse(await c.evalAsync(`(async function(){
    var NAME = ${JSON.stringify(MODS.plugins.name)};
    var modlib = await import('./modlib.mjs'), st = await OmwSpMods.state(modlib), a = OmwSpMods.activeProfile(st.profiles);
    var mi = a.doc.mods.findIndex(function(m){ return m.name === NAME; });
    if (mi < 0) return JSON.stringify({ ok: false, why: 'the plugin mod is not in the active profile' });
    a.doc = OmwSpMods.movePlugin(a.doc, mi, 1, 0);
    await OmwSpMods.saveProfiles(st.profiles); OmwSpMods.markChanged([]);
    var again = OmwSpMods.activeProfile((await OmwSpMods.state(modlib)).profiles).doc.mods[mi];
    return JSON.stringify({ ok: true, plugins: again.plugins.map(function(p){ return p.file; }) });
  })()`));
  assert.equal(moved.ok, true, `reordering failed: ${moved.why}`);
  assert.deepEqual(moved.plugins, ['s303-b.omwaddon', 's303-a.esp'], `reorder result ${JSON.stringify(moved.plugins)}`);

  // 4. Boot again, F9 at the title menu: the load-order prompt, then Enter (Yes) loads.
  const seen = (await promptLines(c)).length;
  await goTo(c, ctx, demoUrl);
  await c.waitFor(firstFrame, bootTimeoutMs, 'first frame (plugins b, a)');
  await c.waitFor(`${countSaves} > 0`, STEP, 'the save survived the reboot');
  const cfg = String(await c.eval("FS.readFile('/openmw.cfg',{encoding:'utf8'})")).split('\n').map((l) => l.trim())
    .filter((l) => l.startsWith('content=')).map((l) => l.slice(8));
  assert.ok(cfg.indexOf('s303-b.omwaddon') >= 0 && cfg.indexOf('s303-b.omwaddon') < cfg.indexOf('s303-a.esp'), `cfg order did not follow the move: ${cfg.join(', ')}`);
  await c.eval("document.getElementById('canvas').focus(); 1");
  await c.key(F9);
  let line = null;
  for (const by = Date.now() + STEP; Date.now() < by && !line;) {
    const got = await promptLines(c);
    if (got.length > seen) line = got[got.length - 1];
    else await ctx.sleep(2_000);
  }
  assert.ok(line, 'F9 loaded a reordered save with no load-order prompt (no "Saved game load order differs" line)');
  const m = PROMPT.exec(line);
  ctx.log(`  prompt: ${m[0]}`);
  assert.deepEqual([m[2], m[3]], ['s303-a.esp', 's303-b.omwaddon'], `the prompt names the wrong files: ${m[0]}`);
  assert.equal(await c.eval(running), false, 'the game started before the prompt was answered');
  await pressUntilRunning(c, ctx, ENTER, '"load anyway" (Yes) on the load-order prompt');
  await ctx.sleep(5_000);
  const log = String(await c.eval("(document.getElementById('log')||{}).innerText||''"));
  assert.doesNotMatch(log, /MissingContentFiles|is missing\./, 'the missing-files prompt fired for a save whose files are all present');

  // 5. Leave the store as found.
  await goTo(c, ctx, '/');
  const rm = await c.evalAsync("(async function(){ try { await OmwSpMods.removeAll(); return 'removed'; } catch(e){ return 'remove failed: ' + e; } })()");
  ctx.log(`  test mods ${rm}`);
}
