// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s300 (OT3-293 part 1): SINGLE PLAYER FROM THE FRONT PAGE. The chooser at "/" -> Morrowind ->
// "Try the free demo" boots index.html?nomw with NO multiplayer parameter, no socket and no mp
// Lua; a vanilla quicksave lands in IDBFS, survives a reload, and loads back.
//
// The harness opens the chooser with launchClient(name, '', { rawPath: '/', noJoin: true })
// (OT3-278: a page path as-is, no mp=/mpauto, no Joined wait, no loading-screen gate). The keys
// are REAL key presses (CDP Input, c.key): a synthetic KeyboardEvent is untrusted and the engine's
// SDL input never sees it.
import assert from 'node:assert/strict';

export const bootTimeoutMs = 300_000;
const STEP = 60_000;
const SAVES = '/omwsp/demo/saves'; // single player's own store (OT3-293 saves isolation)
const F5 = { key: 'F5', code: 'F5', keyCode: 116, text: '' };
const F9 = { key: 'F9', code: 'F9', keyCode: 120, text: '' };
const SPACE = { key: ' ', code: 'Space', keyCode: 32, text: ' ' };
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
// THE DEMO OPENS ON THE TITLE MENU. index.html?nomw passes no --skip-menu (only ?start= and mp=
// do: "normal boots keep the full menu -> intro -> chargen"), so the engine sits in the main
// menu and Module.__omwRunning stays 0 until a game runs (engine.cpp: State_Running). The
// 2026-11-12 run timed out on 'engine running' with the log ending at "Title music not found",
// i.e. at the menu. The menu gives key focus to New Game when there is no save (mainmenu.cpp),
// and Space presses a focused button -- what a player's Enter/A does. Re-pressed until the game
// runs: the menu fades in, and a press before it is drawn lands on nothing.
const running = "!!(window.Module && Module.__omwRunning)";
async function pressUntilRunning(c, ctx, key, what) {
  await c.eval("document.getElementById('canvas').focus(); 1");
  for (const by = Date.now() + STEP; Date.now() < by;) {
    if (await c.eval(running)) return;
    await c.key(key);
    await ctx.sleep(3_000);
  }
  if (!(await c.eval(running))) throw new Error(`timeout (${STEP}ms) waiting for: engine running (${what})`);
}

// The page's own storage lines (#log: [sp], [idbfs], [syncfs], [cfg]), for a failure message.
async function storageLines(c) {
  const log = String(await c.eval("(document.getElementById('log')||{}).innerText||''").catch(() => ''));
  return JSON.stringify(log.split('\n').filter((l) => /\[(sp|idbfs|idbfs load err|idbfs setup err|syncfs|cfg)\b/.test(l)).slice(-12));
}

export default async function run(ctx) {
  const c = await ctx.launchClient('sp-demo', '', { rawPath: '/', noAuto: true, noJoin: true });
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

  // 3. New Game from the title menu (the demo's chargen auto-confirms), then a vanilla
  //    quicksave (F5).
  await pressUntilRunning(c, ctx, SPACE, 'New Game from the title menu');
  await ctx.sleep(8_000);
  // Saves live one folder per character under SAVES; count every .omwsave below it. (The
  // count before used to be FS.readdir(SAVES).length, which is 2 for an empty folder -- '.' and
  // '..' -- so the log read "before=2 after=1" with no save lost; OT3-605.)
  const countSaves = `(function(){ var n=0; function w(d){ try { FS.readdir(d).forEach(function(e){ if(e==='.'||e==='..')return; var p=d+'/'+e; if(FS.isDir(FS.stat(p).mode)) w(p); else if(/\\.omwsave$/.test(e)) n++; }); } catch(e){} } w('${SAVES}'); return n; })()`;
  const before = await c.eval(countSaves);
  await c.key(F5);
  await c.waitFor(`${countSaves} > 0`, STEP, 'the quicksave is written');
  await c.eval("new Promise(function(r){ window.__omwSync(); setTimeout(function(){ r('synced'); }, 2000); })");
  ctx.log(`  saves before=${before} after=${await c.eval(countSaves)}`);
  // OT3-753: the reload is only a test of the store once the save IS in the store. A fixed 2 s
  // after one sync was the whole wait, and on ee5bc661 (both tries) the reloaded page found no
  // save with nothing to say whether it never reached IndexedDB or was not read back. The
  // database is read directly (spsaves.js listSaves, no engine, no mount), syncing again while
  // it is not there; a save that never lands fails HERE, naming the sync state and the page's
  // own storage lines.
  const inDb = "(async function(){ try { return (await OmwSpSaves.listSaves('demo')).length; } catch (e) { return -1; } })()";
  let dbSaves = 0;
  for (const by = Date.now() + STEP; Date.now() < by;) {
    dbSaves = Number(await c.evalAsync(inDb));
    if (dbSaves > 0) break;
    await c.eval("window.__omwSync(); 1");
    await ctx.sleep(2_000);
  }
  if (!(dbSaves > 0)) {
    throw new Error(`the quicksave never reached IndexedDB /omwsp/demo (listSaves ${dbSaves}, syncing=${await c.eval('String(window.__omwSyncing)')}): ${await storageLines(c)}`);
  }
  ctx.log(`  saves in IndexedDB before the reload: ${dbSaves}`);

  // 4. Reload: the save is still there (IDBFS), and F9 at the title menu loads it without a
  //    refusal box. At the menu there is no current character, and the browser build's F9 loads
  //    the newest save across characters (statemanagerimp.cpp quickLoad, __EMSCRIPTEN__ branch).
  //    The game running again IS the load landing.
  await c.reload();
  await c.waitFor('window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'first frame after reload');
  try {
    await c.waitFor(`${countSaves} > 0`, STEP, 'the save survived the reload');
  } catch (e) {
    // In the store but not in the mounted FS: the mount or its load is what lost it.
    const after = Number(await c.evalAsync(inDb).catch(() => -2));
    throw new Error(`${e.message} (IndexedDB /omwsp/demo holds ${after} save(s); page: ${await storageLines(c)})`);
  }
  await pressUntilRunning(c, ctx, F9, 'F9 quickload from the title menu');
  await ctx.sleep(10_000);
  const log = String(await c.eval("(document.getElementById('log')||{}).innerText||''"));
  assert.doesNotMatch(log, /Loading is disabled in multiplayer|Saving is disabled in multiplayer/);
  assert.doesNotMatch(log, /\[mp\]/, 'no multiplayer lines in a single-player boot');

  // 5. "Download save" from inside the running game (OT3-293): the single-player-only button
  //    is there, a real click produces the newest save as a download. The harness has no
  //    download capture, so the page's test hook (window.__omwSpLastExport, set right after the
  //    Blob is built and the <a download> clicked) is read and checked against the FS file.
  await c.waitFor("!!document.getElementById('sp-dl-save')", STEP, 'the in-game "Download save" button (single player only)');
  // OT3-605: in play the game holds (or is about to take) the pointer lock. A held lock has no
  // cursor to point at the button with, so a player presses Esc first (the game menu opens and
  // the engine lets the mouse go); with no lock held, the press goes straight to the button,
  // which acts on the press and keeps it from SDL (the press used to hand the lock to the game,
  // the release went to the canvas and no click reached the button: s300 on 34ad269c, twice).
  const lockedAtClick = await c.eval('!!document.pointerLockElement');
  if (lockedAtClick) {
    await c.key(ESC);
    await c.waitFor('!document.pointerLockElement', 15_000, 'Esc lets the pointer go');
  }
  const hit = await c.click('#sp-dl-save');
  ctx.log(`  download click: locked before=${lockedAtClick}, landed on ${hit}, locked after=${await c.eval('!!document.pointerLockElement')}`);
  await c.waitFor('!!window.__omwSpLastExport', 10_000, 'the download-save hook reports a result');
  const ex = JSON.parse(await c.eval('JSON.stringify(window.__omwSpLastExport)'));
  assert.equal(ex.ok, true, `download save refused: ${ex.why}`);
  assert.match(ex.name, /\.omwsave$/, `downloaded file name is not an .omwsave: ${ex.name}`);
  assert.ok(ex.key.startsWith(SAVES + '/'), `exported from outside the single-player store: ${ex.key}`);
  const fsSize = await c.eval(`FS.stat(${JSON.stringify(ex.key)}).size`);
  assert.ok(ex.size > 1024 && ex.size === fsSize, `implausible download: ${ex.size} bytes (file on FS: ${fsSize})`);
  assert.equal(await c.eval(`(function(){ var b = FS.readFile(${JSON.stringify(ex.key)}); return String.fromCharCode(b[0],b[1],b[2],b[3]); })()`), 'TES3');
  ctx.log(`  downloaded ${ex.name} (${ex.size} bytes, player ${ex.player})`);
}
