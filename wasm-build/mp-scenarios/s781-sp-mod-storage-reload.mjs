// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s781: A MOD'S LUA STORAGE SURVIVES A PAGE RELOAD IN SINGLE PLAYER (OT3-521, the port of v1
// ef77b17f). A mod's permanent storage (global_storage.bin, player_storage.bin under
// /userdata/config/openmw) was written only at engine exit, which never comes in a tab, or when
// the Options window closes, so what a mod stored outside Options was gone at the next reload.
// Now the page's lifecycle flush (window.__omwSync: its 15 s timer, visibilitychange->hidden and
// pagehide) calls omw_save_settings, which also writes the storage when it changed, between
// frames, while a menu is open or the page is hidden (engine.cpp g_saveLuaStorage).
//
// The mod is made here at run time (new s781 files only, nothing from any game's data) and
// installed into this browser through window.OmwSpMods as the Mods page does (s303's way). Its
// GLOBAL script, on its first update, reads storage.globalSection('S781'), prints
//   S781-STORE boots=<n> prev=<token or nil>
// and writes boots=n+1 and this run's token.
//   1. Boot the ?nomw demo from the launcher, New Game: the line is printed (boots=n).
//   2. Open the main menu (Escape) and stay in it 35 s: the page's own 15 s timer writes the
//      storage (a menu is open). Nothing here calls the save.
//   3. Reload the demo (a navigation: what a player's F5 does), New Game: the line reads
//      boots=n+1 and prev=this run's token.
//   4. Remove all: the store is left empty.
// ONLINE keeps the old behaviour (written only when Options closes; OPENMW_MP_URL), so one
// account's online session is never persisted for the next in a shared browser: not booted here.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Escape after New Game opens the main menu in the demo
// (GUI mode); a Persistent global section is kept across a New Game (LuaManager loads
// global_storage.bin at start and a new game clears only temporary sections).
// No retail data, no server world, no peer. Unrun at commit time.
import assert from 'node:assert/strict';

export const bootTimeoutMs = 300_000;
const STEP = 60_000;
const TAG = 'S781-STORE';
const SPACE = { key: ' ', code: 'Space', keyCode: 32, text: ' ' };
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const firstFrame = 'window.__omwBoot && window.__omwBoot.firstFrame !== undefined';
const running = '!!(window.Module && Module.__omwRunning)';
const onFront = "!!window.OmwSpMods && !!document.getElementById('chooser')";

function modFiles(token) {
  const lua = `-- s781 (OT3-521): written by the harness at run time; see wasm-build/mp-scenarios/s781-sp-mod-storage-reload.mjs.
local storage = require('openmw.storage')
local done = false
return {
  engineHandlers = {
    onUpdate = function()
      if done then return end
      done = true
      local s = storage.globalSection('S781')
      local n = tonumber(s:get('boots')) or 0
      local prev = s:get('token')
      print('${TAG} boots=' .. string.format('%d', math.floor(n)) .. ' prev=' .. tostring(prev))
      s:set('boots', n + 1)
      s:set('token', ${JSON.stringify(token)})
    end,
  },
}
`;
  return [
    { rel: 's781.omwscripts', b64: Buffer.from('GLOBAL: scripts/s781/store.lua\n', 'latin1').toString('base64') },
    { rel: 'scripts/s781/store.lua', b64: Buffer.from(lua, 'latin1').toString('base64') },
  ];
}

async function goTo(c, ctx, path) {
  await c.eval(`window.__omwAllowLeave = true; setTimeout(function(){ location.href = ${JSON.stringify(path)}; }, 50); 'ok'`);
  await ctx.sleep(3_000);
}

const parse = (line) => {
  const m = new RegExp(`${TAG} boots=(\\d+)(?:\\.0+)? prev=(\\S+)`).exec(line);
  return m ? { boots: Number(m[1]), prev: m[2] } : null;
};

// Boot the demo (url null: the tab is already on its way there), New Game, and return the line.
async function bootAndRead(c, ctx, url, what) {
  const seen = c.logMatches(new RegExp(TAG)).length;
  if (url) await goTo(c, ctx, url);
  await c.waitFor(firstFrame, bootTimeoutMs, `first frame (${what})`);
  await c.eval("document.getElementById('canvas').focus(); 1");
  for (const by = Date.now() + STEP; Date.now() < by && !(await c.eval(running));) { await c.key(SPACE); await ctx.sleep(3_000); }
  assert.ok(await c.eval(running), `${what}: the game never started from the title menu (Space on New Game)`);
  let line = null;
  for (const by = Date.now() + STEP; Date.now() < by && !line;) {
    const got = c.logMatches(new RegExp(TAG));
    const page = String(await c.eval("(document.getElementById('log')||{}).innerText||''")).split('\n').filter((l) => l.includes(TAG));
    if (got.length > seen) line = got[got.length - 1];
    else if (page.length) line = page[page.length - 1];
    else await ctx.sleep(2_000);
  }
  if (!line) throw new Error(`${what}: the mod never printed "${TAG}" after New Game (Lua errors: ${c.luaErrors().slice(-5).join(' | ') || 'none'})`);
  ctx.log(`  ${what}: ${line.slice(line.indexOf(TAG))}`);
  const r = parse(line);
  assert.ok(r, `${what}: unreadable line ${line}`);
  return r;
}

export default async function run(ctx) {
  const token = `s781-${ctx.runId ?? Date.now()}`;
  const c = await ctx.launchClient('sp-store', '', { rawPath: '/', noAuto: true, noJoin: true });
  await c.waitFor("!document.getElementById('chooser').hidden", STEP, 'the chooser renders');
  await c.evalAsync('(async function(){ await OmwSpMods.removeAll(); return "ok"; })()');

  // Install the mod through the page API, as the Mods page does.
  const payload = { name: 's781 storage probe', files: modFiles(token) };
  const r = JSON.parse(await c.evalAsync(`(async function(){
    var P = ${JSON.stringify(payload)};
    function bytes(b64){ var s = atob(b64), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
    if (!window.OmwSpMods) return JSON.stringify({ ok: false, why: 'window.OmwSpMods missing' });
    var modlib = await import('./modlib.mjs');
    var r = await OmwSpMods.install(modlib, { name: P.name, archiveName: '', files: P.files.map(function(f){
      var blob = new Blob([bytes(f.b64)]); return { rel: f.rel, size: blob.size, open: function(){ return blob.stream(); } }; }) });
    return JSON.stringify({ ok: !!r.ok, why: r.why || '', plugins: r.mod ? r.mod.plugins.map(function(p){ return p.file; }) : [] });
  })()`));
  assert.equal(r.ok, true, `installing the s781 mod failed: ${r.why}`);
  assert.deepEqual(r.plugins, ['s781.omwscripts'], `the mod lists ${JSON.stringify(r.plugins)} (want s781.omwscripts)`);

  // 1. From the launcher to the demo, as a player does.
  await c.eval("document.getElementById('card-sp').click(); 'ok'");
  await c.waitFor("!document.getElementById('sp-source').hidden", 5_000, 'the source step opens');
  await c.eval("document.getElementById('src-demo').click(); 'ok'");
  await c.waitFor("/index\\.html\\?nomw/.test(location.href)", STEP, 'navigated to the demo');
  const demoUrl = String(await c.eval('location.pathname + location.search'));
  const first = await bootAndRead(c, ctx, null, 'first boot');
  assert.notEqual(first.prev, token, `first boot: the storage already held this run's token before the mod wrote it (${first.prev})`);

  // 2. A menu open long enough for the page's own flush (15 s timer) to write the storage.
  await ctx.sleep(3_000); // the write lands in the update after the print
  await c.key(ESC);
  await ctx.sleep(35_000);

  // 3. Reload the demo: the storage the mod wrote is read back.
  const second = await bootAndRead(c, ctx, demoUrl, 'after the reload');
  assert.equal(second.prev, token, `after a reload the mod's storage lost its token (read ${second.prev}, want ${token}): global_storage.bin was not written while the menu was open`);
  assert.equal(second.boots, first.boots + 1, `after a reload boots is ${second.boots} (want ${first.boots + 1})`);

  // 4. Leave the store empty.
  await goTo(c, ctx, '/');
  await c.waitFor(onFront, STEP, 'back on the front page');
  await c.evalAsync('(async function(){ await OmwSpMods.removeAll(); return "ok"; })()');
  ctx.log("PASS: a single-player mod's Lua storage survived a page reload (written by the page's own flush while a menu was open)");
}
