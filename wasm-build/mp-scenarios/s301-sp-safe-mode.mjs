// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s301 (OT3-293): A BAD MOD NEVER LOCKS A PLAYER OUT. A player mod that breaks the boot is
// installed into this browser's mod store (OPFS, through play/spmods.js exactly as the Mods
// page does); the free demo then never reaches its first frame. The next visit to the front
// page offers safe mode (#ch-safe, from the boot record omw.sp.boot), naming the mod, and safe
// mode boots. Then /?play=sp&safe=1 opens the Morrowind step with safe mode already ticked and
// the demo boots from it with ?safe=1.
//
// THE BROKEN PLUGIN IS MADE HERE, at run time, from scratch: a valid TES3 header with no
// masters (so the mod rules keep it: nothing is missing) followed by one CELL record that
// claims 16 MB in a file a few hundred bytes long. The engine's ESM reader refuses it while
// loading content, before any frame. No game data, nothing derived from it, nothing committed.
//
// Same harness facilities as s300: launchClient(name, '', { rawPath, noAuto, noJoin }), eval,
// evalAsync, waitFor, click. Needs a bake with this branch's play/ (launcher deepSafe,
// spmods.js) -- unverified until then.
import assert from 'node:assert/strict';

export const bootTimeoutMs = 300_000;
const STEP = 60_000;
const MOD = 's301 broken plugin';
const PLUGIN = 's301-broken.esp';
// How long a boot gets to prove it is broken: the demo's first frame normally lands well
// inside this on the harness box (s300 waits up to bootTimeoutMs for it, the slow worst case).
const BROKEN_WAIT = 180_000;

function brokenPlugin() {
  const hedr = Buffer.alloc(300);
  hedr.writeFloatLE(1.3, 0);                 // version
  hedr.writeUInt32LE(0, 4);                  // file type: plugin
  hedr.write('s301', 8, 'latin1');           // author (32 bytes)
  hedr.write('deliberately broken test plugin', 40, 'latin1'); // description (256 bytes)
  hedr.writeUInt32LE(1, 296);                // record count
  const sub = Buffer.alloc(8); sub.write('HEDR', 0, 'latin1'); sub.writeUInt32LE(hedr.length, 4);
  const tes3 = Buffer.alloc(16); tes3.write('TES3', 0, 'latin1'); tes3.writeUInt32LE(8 + hedr.length, 4);
  // The lie: a CELL record of 16 MB, followed by 8 bytes.
  const cell = Buffer.alloc(16 + 8); cell.write('CELL', 0, 'latin1'); cell.writeUInt32LE(16 * 1024 * 1024, 4);
  cell.write('NAME', 16, 'latin1'); cell.writeUInt32LE(64, 20);
  return Buffer.concat([tes3, sub, hedr, cell]);
}

const firstFrame = 'window.__omwBoot && window.__omwBoot.firstFrame !== undefined';
async function goTo(c, ctx, path) {
  // The game page guards unload; a player leaving clicks Leave, so does this.
  await c.eval(`window.__omwAllowLeave = true; setTimeout(function(){ location.href = ${JSON.stringify(path)}; }, 50); 'ok'`);
  await ctx.sleep(3_000);
}

export default async function run(ctx) {
  const c = await ctx.launchClient('sp-safe', '', { rawPath: '/', noAuto: true, noJoin: true });
  await c.waitFor("!document.getElementById('chooser').hidden", STEP, 'the chooser renders');

  // 1. Install the broken mod, the way the Mods page does (spmods install into OPFS).
  const b64 = brokenPlugin().toString('base64');
  const inst = JSON.parse(await c.evalAsync(`(async function(){
    if (!window.OmwSpMods) return JSON.stringify({ ok: false, why: 'window.OmwSpMods missing on the front page' });
    var modlib = await import('./modlib.mjs');
    var bin = atob(${JSON.stringify(b64)}), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var blob = new Blob([bytes]);
    var r = await OmwSpMods.install(modlib, { name: ${JSON.stringify(MOD)}, archiveName: '',
      files: [{ rel: ${JSON.stringify(PLUGIN)}, size: blob.size, open: function(){ return blob.stream(); } }] });
    var st = await OmwSpMods.state(modlib);
    return JSON.stringify({ ok: r.ok, why: r.why, active: st.active.name,
      enabled: st.active.doc.mods.filter(function(m){ return m.enabled; }).map(function(m){ return m.name; }) });
  })()`));
  assert.equal(inst.ok, true, `installing the test mod failed: ${inst.why}`);
  assert.ok(inst.enabled.includes(MOD), `the test mod is not on in the active profile "${inst.active}" (on: ${inst.enabled.join(', ') || 'none'})`);
  ctx.log(`  installed "${MOD}" into profile "${inst.active}"`);

  // 2. Boot the demo with it: the boot is recorded and never reaches a first frame.
  await c.eval("document.getElementById('card-sp').click(); 'ok'");
  await c.waitFor("!document.getElementById('sp-source').hidden", 5_000, 'the source step opens');
  await c.eval("document.getElementById('src-demo').click(); 'ok'");
  await c.waitFor("/index\\.html\\?nomw/.test(location.href)", STEP, 'navigated to the demo');
  await c.waitFor("!!(window.OmwSpMods && OmwSpMods.lsGet('omw.sp.boot'))", STEP, 'the boot record (omw.sp.boot) is written');
  const rec = JSON.parse(await c.eval("JSON.stringify(OmwSpMods.lsGet('omw.sp.boot'))"));
  assert.ok((rec.mods || []).includes(MOD), `the boot did not load the test mod (mods: ${(rec.mods || []).join(', ') || 'none'})`);
  for (const by = Date.now() + BROKEN_WAIT; Date.now() < by;) {
    if (await c.eval(firstFrame)) throw new Error('the broken test plugin did not break the boot: the demo reached its first frame. s301 needs a plugin the engine refuses.');
    await ctx.sleep(5_000);
  }
  const after = JSON.parse(await c.eval("JSON.stringify(OmwSpMods.lsGet('omw.sp.boot'))") || 'null');
  ctx.log(`  boot never reached a first frame; the engine said: ${(after && after.error) || '(nothing logged)'}`);

  // 3. The next visit to the front page offers safe mode, naming the mod.
  await goTo(c, ctx, '/');
  await c.waitFor("!!document.getElementById('ch-safe') && !document.getElementById('ch-safe').hidden", STEP,
    'the front page offers safe mode after the broken boot (#ch-safe shown)');
  const why = String(await c.eval("document.getElementById('ch-safe-why').textContent"));
  assert.ok(why.includes(MOD), `the safe-mode offer does not name the mod: "${why}"`);

  // 4. Safe mode boots: ?safe=1, the player mod left out, a first frame.
  await c.click('#ch-safe-go');
  await c.waitFor("/index\\.html\\?nomw/.test(location.href) && /[?&]safe=1\\b/.test(location.search)", STEP, 'navigated to the demo with ?safe=1');
  await c.waitFor(firstFrame, bootTimeoutMs, 'first frame in safe mode');
  const cfg = String(await c.eval("FS.readFile('/openmw.cfg',{encoding:'utf8'})"));
  assert.ok(!cfg.toLowerCase().includes(PLUGIN.toLowerCase()), 'safe mode still loaded the broken plugin');
  // The page's #log keeps only its last 400 lines and the boot's addAnimSource warnings push the
  // early safe-mode line out (sweep 4): read the page's record (window.__omwSpSafeMode, also on the
  // console), and fall back on the DOM log for images baked before it existed.
  const safeRec = JSON.parse(String(await c.eval('JSON.stringify(window.__omwSpSafeMode || null)')));
  const log = String(await c.eval("(document.getElementById('log')||{}).innerText||''"));
  const consoleHit = c.logMatches ? c.logMatches(/\[sp-mods\] safe mode: \d+ mod\(s\)/).length : 0;
  assert.ok((safeRec && safeRec.left > 0) || consoleHit > 0 || /\[sp-mods\] safe mode: \d+ mod\(s\)/.test(log),
    'safe mode left no mod out (no window.__omwSpSafeMode, no "[sp-mods] safe mode" line)');

  // 5. /?play=sp&safe=1: the Morrowind step, safe mode ticked, and the demo boots with it.
  await goTo(c, ctx, '/?play=sp&safe=1');
  await c.waitFor("!document.getElementById('sp-source').hidden", STEP, '/?play=sp opens the Morrowind step');
  assert.equal(await c.eval("document.getElementById('sp-safe').checked"), true, '/?play=sp&safe=1 did not tick "Play without my mods"');
  await c.eval("document.getElementById('src-demo').click(); 'ok'");
  await c.waitFor("/index\\.html\\?nomw/.test(location.href) && /[?&]safe=1\\b/.test(location.search)", STEP, 'the demo from /?play=sp&safe=1 carries ?safe=1');
  await c.waitFor(firstFrame, bootTimeoutMs, 'first frame from /?play=sp&safe=1');
  const cfg2 = String(await c.eval("FS.readFile('/openmw.cfg',{encoding:'utf8'})"));
  assert.ok(!cfg2.toLowerCase().includes(PLUGIN.toLowerCase()), '/?play=sp&safe=1 loaded the broken plugin');

  // 6. Leave the browser profile as found (it is a throwaway profile, but say so if it fails).
  await goTo(c, ctx, '/');
  const rm = await c.evalAsync("(async function(){ try { await OmwSpMods.removeAll(); return 'removed'; } catch(e){ return 'remove failed: ' + e; } })()");
  ctx.log(`  test mod ${rm}`);
}
