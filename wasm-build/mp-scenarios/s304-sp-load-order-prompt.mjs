// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s304 (OT3-310): A SAVE MADE WITH A DIFFERENT LOAD ORDER WARNS BEFORE IT LOADS. The two s303
// test plugins (made here at run time, _spmods.mjs: s303-a.esp, s303-b.omwaddon) are installed
// in order [a, b]; a New Game is quicksaved (F5); the plugins are reordered to [b, a] the way
// the Mods page does; the demo boots again and F9 at the title menu loads that save through
// StateManager::loadGame, the same function the in-game Load menu calls. Every file is present,
// so the old missing-files prompt stays away; the new one (statemanagerimp.cpp confirmLoadOrder)
// must appear, naming the first differing position, and its default button (Yes = "load
// anyway") must load the game.
//
// The prompt's text is read from the engine log line it writes ("Saved game load order differs at
// position N: was X, now Y"); the box itself is MyGUI, not DOM. That the box is ON SCREEN, and its
// answer, go through the test-build export omw_debug_msgbox (engine.cpp, OT3-608; ints only):
// Module._omw_debug_msgbox(-1) is the number of buttons of the unanswered box (-1: none), and
// Module._omw_debug_msgbox(0) clicks the first button, Yes, through the button's own click event,
// which is what a mouse click on it fires. Single player loads no mp Lua, so OT3-626's bot:msgbox
// is not there to ask.
//
// ONE ANSWER, NEVER A KEY REPEATED UNTIL THE GAME RUNS (OT3-608). On 34ad269c and fa334381 the
// box never reached the screen: the load's own cleanup destroyed it, the player was back at the
// main menu, and the old Enter-every-3-s loop there pressed Load Game, then OK on the save, which
// started the same load again every 6 s. The log line alone could not tell that from a prompt.
//
// Two rounds. (1) From the title menu: F9, the box is up with Yes and No, Yes is clicked once, the
// game runs and nothing asks again. (2) From the running game: F9 asks again (the Yes was for one
// load), and this time the answer is one real Enter, which takes the default button; if Enter
// does not take it the round says so in the log and clicks Yes instead, and the load must still
// land.
//
// The quicksave is in IndexedDB (read back through OmwSpSaves.listSaves) before the page is left
// for the reorder: a navigation under an unfinished flush drops it (OT3-999, as OT3-753 for s300).
//
// Same harness facilities as s300/s303. Needs the engine baked from OT3-608's second commit.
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
// The unanswered interactive message box: its number of buttons, -1 when none is up, -9 when
// this engine has no omw_debug_msgbox (an image baked before OT3-608, or a release build).
const BOX = "((window.Module && typeof Module._omw_debug_msgbox === 'function') ? Module._omw_debug_msgbox(-1) : -9)";
const CLICK_YES = "((window.Module && typeof Module._omw_debug_msgbox === 'function') ? Module._omw_debug_msgbox(0) : -9)";
// Prompt lines from this tab: the harness console capture (kept across page loads), else the
// page's own #log. The larger of the two, never their sum: one prompt writes one line to each.
async function promptLines(c) {
  const page = String(await c.eval("(document.getElementById('log')||{}).innerText||''")).split('\n').filter((l) => PROMPT.test(l));
  const con = c.logMatches(PROMPT);
  return con.length >= page.length ? con : page;
}
// F9, then the load-order prompt: a new log line naming the two files, the game not running, and
// (with the export) the box on screen with its two buttons. Returns whether the export is there.
async function quickloadAsks(c, ctx, seen, what) {
  await c.eval("document.getElementById('canvas').focus(); 1");
  await c.key(F9);
  let line = null;
  for (const by = Date.now() + STEP; Date.now() < by && !line;) {
    const got = await promptLines(c);
    if (got.length > seen) line = got[got.length - 1];
    else await ctx.sleep(2_000);
  }
  assert.ok(line, `${what}: F9 loaded a reordered save with no load-order prompt (no "Saved game load order differs" line)`);
  const m = PROMPT.exec(line);
  ctx.log(`  ${what}: prompt: ${m[0]}`);
  assert.deepEqual([m[2], m[3]], ['s303-a.esp', 's303-b.omwaddon'], `${what}: the prompt names the wrong files: ${m[0]}`);
  await c.waitFor(`!${running}`, 15_000, `${what}: the game is not running while the prompt waits`);
  const hook = (await c.eval(BOX)) !== -9;
  if (hook) {
    // The box goes up on the frame after the load gave up.
    await c.waitFor(`${BOX} !== -1`, 20_000, `${what}: the load-order prompt is on screen (the log line was written, but no message box is up)`);
    assert.equal(await c.eval(BOX), 2, `${what}: the prompt's buttons (Yes, No)`);
    await ctx.sleep(3_000);
    assert.equal(await c.eval(BOX), 2, `${what}: the prompt stays up until it is answered`);
    assert.equal(await c.eval(running), false, `${what}: the game started before the prompt was answered`);
  }
  return hook;
}
// The page's storage lines (s300's set): what the mount, the flush and the SP store said.
async function storageLines(c) {
  const log = String(await c.eval("(document.getElementById('log')||{}).innerText||''").catch(() => ''));
  return JSON.stringify(log.split('\n').filter((l) => /\[(sp|idbfs|idbfs load err|idbfs setup err|syncfs|cfg|quit)\b/.test(l)).slice(-12));
}
// Every .omwsave in the running FS, path -> size.
const fsSaves = `(function(){ var o={}; function w(d){ try { FS.readdir(d).forEach(function(e){ if(e==='.'||e==='..')return; var p=d+'/'+e; var st=FS.stat(p); if(FS.isDir(st.mode)) w(p); else if(/\\.omwsave$/.test(e)) o[p]=st.size; }); } catch(e){} } w('${SAVES}'); return JSON.stringify(o); })()`;
// The demo's IndexedDB store read directly (spsaves.js listSaves: no engine, no mount), key -> size.
const dbSaves = "(async function(){ try { var o={}; (await OmwSpSaves.listSaves('demo')).forEach(function(s){ o[s.key]=s.size; }); return JSON.stringify(o); } catch (e) { return JSON.stringify({ error: String(e && e.message || e) }); } })()";
const syncState = "JSON.stringify({ syncing: window.__omwSyncing, again: window.__omwSyncAgain, stats: window.__omwSyncStats || null })";
// OT3-999: LEAVE THE GAME PAGE ONLY ONCE THE SAVE IS IN INDEXEDDB. FS.syncfs is asynchronous and a
// navigation aborts the transaction it has open; on 01d9ab99 one __omwSync and a fixed 2 s before
// the navigation lost the quicksave (the rebooted demo had none for 60 s), the failure OT3-753
// fixed in s300. Every save the running FS holds must be in the store at the same size; it syncs
// again every 2 s until then and fails HERE, naming the flush's state, if it never lands.
async function savesInStore(c, ctx) {
  const want = JSON.parse(await c.eval(fsSaves));
  assert.ok(Object.keys(want).length > 0, 'no .omwsave in the running FS to flush');
  let have = {};
  const t0 = Date.now();
  for (const by = t0 + STEP; Date.now() < by;) {
    have = JSON.parse(await c.evalAsync(dbSaves));
    if (Object.keys(want).every((k) => have[k] === want[k])) {
      // And nothing queued behind it (a page without __omwSyncIdle: an engine baked before OT3-999).
      await c.evalAsync("(async function(){ if (window.__omwSyncIdle) await window.__omwSyncIdle(10000); return 'idle'; })()");
      ctx.log(`  quicksave in IndexedDB after ${((Date.now() - t0) / 1000).toFixed(1)} s: ${Object.keys(want).length} save(s); flush ${await c.eval(syncState)}`);
      return Object.keys(want).length;
    }
    await c.eval("window.__omwSync(); 1");
    await ctx.sleep(2_000);
  }
  throw new Error(`the quicksave never reached IndexedDB /omwsp/demo in ${STEP} ms (FS ${JSON.stringify(want)}, store ${JSON.stringify(have)}, flush ${await c.eval(syncState)}): ${await storageLines(c)}`);
}

// The save loads after the answer, and the load that was confirmed did not ask again.
async function loadsOnce(c, ctx, asked, what) {
  await c.waitFor(running, STEP, `${what}: the save loads after Yes`);
  await ctx.sleep(5_000);
  assert.equal(await c.eval(running), true, `${what}: the game stopped again after loading`);
  assert.equal((await promptLines(c)).length, asked, `${what}: the confirmed load asked again instead of loading`);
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
  await savesInStore(c, ctx);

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

  // 4. Boot again, F9 at the title menu: the load-order prompt, answered once, loads the save.
  const seen = (await promptLines(c)).length;
  await goTo(c, ctx, demoUrl);
  await c.waitFor(firstFrame, bootTimeoutMs, 'first frame (plugins b, a)');
  try {
    await c.waitFor(`${countSaves} > 0`, STEP, 'the save survived the reboot');
  } catch (e) {
    // In the store but not in the mounted FS: the mount or its load lost it (OT3-999).
    throw new Error(`${e.message} (IndexedDB /omwsp/demo holds ${await c.evalAsync(dbSaves).catch(() => '?')}; page: ${await storageLines(c)})`);
  }
  const cfg = String(await c.eval("FS.readFile('/openmw.cfg',{encoding:'utf8'})")).split('\n').map((l) => l.trim())
    .filter((l) => l.startsWith('content=')).map((l) => l.slice(8));
  assert.ok(cfg.indexOf('s303-b.omwaddon') >= 0 && cfg.indexOf('s303-b.omwaddon') < cfg.indexOf('s303-a.esp'), `cfg order did not follow the move: ${cfg.join(', ')}`);
  // Round 1, from the title menu: the box is up, Yes is clicked once, the game runs.
  const hook = await quickloadAsks(c, ctx, seen, 'title menu');
  if (hook) {
    assert.equal(await c.eval(CLICK_YES), 2, 'title menu: clicking Yes');
    ctx.log('  title menu: Yes clicked (omw_debug_msgbox)');
  } else {
    // No export in this engine: one real Enter (Yes is the default button). Never repeated.
    ctx.log('  title menu: no omw_debug_msgbox in this engine; answering with one Enter');
    await ctx.sleep(3_000);
    await c.key(ENTER);
  }
  await loadsOnce(c, ctx, seen + 1, 'title menu');

  // Round 2, from the running game: the Yes was for one load, so F9 asks again; one real Enter.
  if (hook) {
    await quickloadAsks(c, ctx, seen + 1, 'in game');
    await c.key(ENTER);
    let entered = true;
    try { await c.waitFor(running, 20_000, 'Enter takes Yes'); } catch (e) { entered = false; }
    if (!entered) {
      const box = await c.eval(BOX);
      assert.equal(box, 2, `in game: after one Enter the prompt is gone (box ${box}) and the save did not load`);
      ctx.log('  in game: WARNING: one Enter did not take Yes (the default button has no key focus); clicking Yes instead');
      assert.equal(await c.eval(CLICK_YES), 2, 'in game: clicking Yes');
    } else ctx.log('  in game: one Enter took Yes');
    await loadsOnce(c, ctx, seen + 2, 'in game');
  }
  const log = String(await c.eval("(document.getElementById('log')||{}).innerText||''"));
  assert.doesNotMatch(log, /MissingContentFiles|is missing\./, 'the missing-files prompt fired for a save whose files are all present');

  // 5. Leave the store as found.
  await goTo(c, ctx, '/');
  const rm = await c.evalAsync("(async function(){ try { await OmwSpMods.removeAll(); return 'removed'; } catch(e){ return 'remove failed: ' + e; } })()");
  ctx.log(`  test mods ${rm}`);
}
