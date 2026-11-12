// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s303 (OT3-293): EVERY KIND OF SINGLE-PLAYER MOD IS LIVE IN GAME. Four mods, made here at run
// time from scratch (_spmods.mjs: new s303_* records and files only, nothing from any game's
// data), installed into this browser through window.OmwSpMods exactly as the Mods page does:
//   plugins  s303-a.esp (GLOB s303_a=11, s303_order=1) + s303-b.omwaddon (s303_b=22, s303_order=2)
//   lua      s303.omwscripts + scripts/s303/probe.lua, installed through the ZIP path (addZip)
//   loose    s303/loose.txt
//   bsa      s303.bsa holding s303/inbsa.txt
// The probe (a GLOBAL Lua script) prints one line on its first update: the three globals and
// the length:checksum of each file as openmw.vfs reads it. So one line proves the Lua mod ran,
// the plugins' records are in the game (and which loaded last: s303_order), the loose file and
// the BSA file are readable through the VFS.
//
// Then: reorder the two plugins (b before a) -> cfg order and s303_order follow; switch
// s303-a.esp off -> gone from the cfg and s303_a nil after the reload; a page reload keeps the
// list, the order, the switch and the files; Remove all frees the store. Across every page
// this tab loads, no fetch/XHR/beacon/WebSocket body carried mod bytes (TOKEN, which is in
// every mod file and in nothing the probe prints).
//
// ONLINE is not booted here (it needs the gateway): that online never opens the mod store is
// pinned by server/test/spmods.test.ts (index.html sets __omwSpSource, and so mounts player
// mods, only under !window.__omwMPEnabled).
//
// Unverified until a bake of this branch and a harness run.
import assert from 'node:assert/strict';
import { TOKEN, PROBE_TAG, s303Mods, zip, parseProbe } from './_spmods.mjs';

export const bootTimeoutMs = 300_000;
const STEP = 60_000;
const MODS = s303Mods();
const k = (key, code, keyCode, text = key) => ({ key, code, keyCode, text });
const SPACE = k(' ', 'Space', 32);
const firstFrame = 'window.__omwBoot && window.__omwBoot.firstFrame !== undefined';
const running = '!!(window.Module && Module.__omwRunning)';

// Every network body this tab sends, on every document, checked for TOKEN before the page's
// own scripts run. Hits go to sessionStorage (same tab, survives navigation and reload).
const NET_SPY = `(function(){
  var TOKEN = ${JSON.stringify(TOKEN)}, KEY = '__s303net';
  window.__s303netOn = true;
  function hit(kind, url, how){ try { var a = JSON.parse(sessionStorage.getItem(KEY) || '[]'); a.push({ kind: kind, url: String(url).slice(0, 200), how: how }); sessionStorage.setItem(KEY, JSON.stringify(a)); } catch (e) {} }
  function latin1(u8){ var s = ''; for (var i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return s; }
  function check(kind, url, body){
    try {
      if (body == null) return;
      if (typeof body === 'string') { if (body.indexOf(TOKEN) >= 0) hit(kind, url, 'string'); return; }
      if (body instanceof ArrayBuffer) { if (latin1(new Uint8Array(body)).indexOf(TOKEN) >= 0) hit(kind, url, 'bytes'); return; }
      if (ArrayBuffer.isView(body)) { if (latin1(new Uint8Array(body.buffer, body.byteOffset, body.byteLength)).indexOf(TOKEN) >= 0) hit(kind, url, 'bytes'); return; }
      if (typeof Blob !== 'undefined' && body instanceof Blob) { body.arrayBuffer().then(function(b){ if (latin1(new Uint8Array(b)).indexOf(TOKEN) >= 0) hit(kind, url, 'blob'); }); return; }
      if (typeof FormData !== 'undefined' && body instanceof FormData) { body.forEach(function(v){ check(kind, url, v); }); return; }
      if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) { check(kind, url, body.toString()); return; }
      if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) { hit(kind, url, 'stream body (unchecked)'); return; }
    } catch (e) { hit(kind, url, 'spy error ' + e); }
  }
  var F = window.fetch;
  if (F) window.fetch = function(input, init){
    try {
      var url = typeof input === 'string' ? input : (input && input.url) || String(input);
      if (init && init.body !== undefined) check('fetch', url, init.body);
      else if (input && typeof Request !== 'undefined' && input instanceof Request && input.body) input.clone().arrayBuffer().then(function(b){ check('fetch', url, b); });
    } catch (e) {}
    return F.apply(this, arguments);
  };
  var X = XMLHttpRequest.prototype, open = X.open, send = X.send;
  X.open = function(m, url){ this.__s303url = url; return open.apply(this, arguments); };
  X.send = function(body){ check('xhr', this.__s303url, body); return send.apply(this, arguments); };
  if (navigator.sendBeacon) { var B = navigator.sendBeacon.bind(navigator); navigator.sendBeacon = function(url, data){ check('beacon', url, data); return B(url, data); }; }
  var W = window.WebSocket;
  if (W) { var ws = W.prototype.send; W.prototype.send = function(d){ check('websocket', this.url, d); return ws.apply(this, arguments); }; }
})();`;

async function goTo(c, ctx, path) {
  await c.eval(`window.__omwAllowLeave = true; setTimeout(function(){ location.href = ${JSON.stringify(path)}; }, 50); 'ok'`);
  await ctx.sleep(3_000);
}
const onFront = "!!window.OmwSpMods && !!document.getElementById('chooser')";

// The page-side half: base64 files -> Blobs, then OmwSpMods.install (or addZip for a .zip).
const files64 = (files) => files.map((f) => ({ rel: f.rel, b64: Buffer.from(f.bytes).toString('base64') }));
async function installMod(c, kind, mod, viaZip) {
  const payload = viaZip
    ? { name: mod.name, zipName: mod.archiveName, zip64: zip(mod.files).toString('base64') }
    : { name: mod.name, files: files64(mod.files) };
  const r = JSON.parse(await c.evalAsync(`(async function(){
    var P = ${JSON.stringify(payload)};
    function bytes(b64){ var s = atob(b64), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
    if (!window.OmwSpMods) return JSON.stringify({ ok: false, why: 'window.OmwSpMods missing' });
    var modlib = await import('./modlib.mjs'), r;
    if (P.zip64) r = await OmwSpMods.addZip(modlib, new File([bytes(P.zip64)], P.zipName), { name: P.name });
    else r = await OmwSpMods.install(modlib, { name: P.name, archiveName: '', files: P.files.map(function(f){
      var blob = new Blob([bytes(f.b64)]); return { rel: f.rel, size: blob.size, open: function(){ return blob.stream(); } }; }) });
    return JSON.stringify({ ok: !!r.ok, why: r.why || '', slug: r.mod && r.mod.slug, plugins: r.mod ? r.mod.plugins.map(function(p){ return p.file; }) : [],
      archives: r.mod ? r.mod.archives : [] });
  })()`));
  assert.equal(r.ok, true, `[${kind}] installing "${mod.name}"${viaZip ? ' through addZip (the zip path)' : ''} failed: ${r.why}`);
  return r;
}

// The active profile as the boot will read it: mods in order with their plugin switches.
async function profileState(c) {
  return JSON.parse(await c.evalAsync(`(async function(){
    var modlib = await import('./modlib.mjs'), st = await OmwSpMods.state(modlib);
    return JSON.stringify({ active: st.active.name, installed: st.installed.map(function(m){ return { slug: m.slug, name: m.name, files: (m.fileList || []).map(function(f){ return f.p + ':' + f.s; }) }; }),
      mods: st.active.doc.mods.map(function(m){ return { slug: m.slug, name: m.name, enabled: m.enabled, plugins: m.plugins.map(function(p){ return { file: p.file, enabled: p.enabled }; }) }; }) });
  })()`));
}
// Change the active profile's plugin mod the way the Mods page does (movePlugin / a switch,
// then saveProfiles). op: { move: [from, to] } | { off: file }
async function editPlugins(c, op) {
  const r = JSON.parse(await c.evalAsync(`(async function(){
    var OP = ${JSON.stringify(op)}, NAME = ${JSON.stringify(MODS.plugins.name)};
    var modlib = await import('./modlib.mjs'), st = await OmwSpMods.state(modlib), a = OmwSpMods.activeProfile(st.profiles);
    var mi = a.doc.mods.findIndex(function(m){ return m.name === NAME; });
    if (mi < 0) return JSON.stringify({ ok: false, why: 'the plugin mod is not in the active profile' });
    if (OP.move) a.doc = OmwSpMods.movePlugin(a.doc, mi, OP.move[0], OP.move[1]);
    if (OP.off) { var p = a.doc.mods[mi].plugins.filter(function(x){ return x.file === OP.off; })[0]; if (!p) return JSON.stringify({ ok: false, why: OP.off + ' not in the mod' }); p.enabled = false; }
    await OmwSpMods.saveProfiles(st.profiles); OmwSpMods.markChanged([]);
    var again = OmwSpMods.activeProfile((await OmwSpMods.state(modlib)).profiles).doc.mods[mi];
    return JSON.stringify({ ok: true, plugins: again.plugins.map(function(p){ return p.file + (p.enabled ? '' : ' (off)'); }) });
  })()`));
  assert.equal(r.ok, true, `editing the plugin order/switches (${JSON.stringify(op)}) failed: ${r.why}`);
  return r.plugins;
}

const cfgOf = async (c) => String(await c.eval("FS.readFile('/openmw.cfg',{encoding:'utf8'})")).split('\n').map((l) => l.trim());
const contentOf = (cfg) => cfg.filter((l) => l.startsWith('content=')).map((l) => l.slice(8));

// Boot the demo at `url`, start a New Game, and return { cfg, probe } from this boot.
// url null = the tab is already navigating to the demo (the launcher sent it).
async function bootAndProbe(c, ctx, url, what) {
  const seen = c.logMatches(new RegExp(PROBE_TAG)).length;
  if (url) await goTo(c, ctx, url);
  await c.waitFor(firstFrame, bootTimeoutMs, `first frame (${what})`);
  const cfg = await cfgOf(c);
  await c.eval("document.getElementById('canvas').focus(); 1");
  for (const by = Date.now() + STEP; Date.now() < by && !(await c.eval(running));) { await c.key(SPACE); await ctx.sleep(3_000); }
  assert.ok(await c.eval(running), `${what}: the game never started from the title menu (Space on New Game)`);
  // The harness keeps every console line of the tab (newer than `seen` = this boot); the page's
  // own #log is per document, so a probe line there is this boot's too.
  let line = null;
  for (const by = Date.now() + STEP; Date.now() < by && !line;) {
    const got = c.logMatches(new RegExp(PROBE_TAG));
    const page = String(await c.eval("(document.getElementById('log')||{}).innerText||''")).split('\n').filter((l) => l.includes(PROBE_TAG));
    if (got.length > seen) line = got[got.length - 1];
    else if (page.length) line = page[page.length - 1];
    else await ctx.sleep(2_000);
  }
  if (!line) {
    const lua = c.luaErrors().slice(-5).join(' | ');
    throw new Error(`[lua] ${what}: the probe never printed "${PROBE_TAG}" in ${STEP / 1000}s after New Game: the Lua mod did not run (s303.omwscripts in cfg: ${contentOf(cfg).includes('s303.omwscripts')}; Lua errors: ${lua || 'none'})`);
  }
  ctx.log(`  ${what}: ${line.slice(line.indexOf(PROBE_TAG))}`);
  return { cfg, probe: parseProbe(line) };
}

export default async function run(ctx) {
  const c = await ctx.launchClient('sp-mods', '', { rawPath: '/', noAuto: true, noJoin: true, newDocScript: NET_SPY });
  await c.waitFor("!document.getElementById('chooser').hidden", STEP, 'the chooser renders');
  assert.equal(await c.eval('window.__s303netOn === true'), true, 'the network spy did not install (newDocScript)');
  await c.evalAsync("(async function(){ await OmwSpMods.removeAll(); sessionStorage.removeItem('__s303net'); return 'ok'; })()");

  // 1. Install every kind through the page API (the Lua mod through the zip path).
  const pl = await installMod(c, 'plugin', MODS.plugins, false);
  assert.deepEqual(pl.plugins, ['s303-a.esp', 's303-b.omwaddon'], `[plugin] the mod lists plugins ${JSON.stringify(pl.plugins)}`);
  const lu = await installMod(c, 'lua', MODS.lua, true);
  assert.deepEqual(lu.plugins, ['s303.omwscripts'], `[lua] the zip install lists ${JSON.stringify(lu.plugins)} (want s303.omwscripts)`);
  const lo = await installMod(c, 'loose', MODS.loose, false);
  const bs = await installMod(c, 'bsa', MODS.bsa, false);
  assert.deepEqual(bs.archives, ['s303.bsa'], `[bsa] the mod lists archives ${JSON.stringify(bs.archives)}`);
  const slugs = { plugin: pl.slug, lua: lu.slug, loose: lo.slug, bsa: bs.slug };
  const st0 = await profileState(c);
  for (const [kind, slug] of Object.entries(slugs)) {
    const m = st0.mods.find((x) => x.slug === slug);
    assert.ok(m && m.enabled, `[${kind}] "${slug}" is not on in the active profile "${st0.active}" (${JSON.stringify(st0.mods.map((x) => x.slug + (x.enabled ? '' : ' off')))})`);
  }
  const usage0 = await c.evalAsync('(async function(){ try { return (await navigator.storage.estimate()).usage; } catch (e) { return -1; } })()');

  // 2. Boot the demo from the launcher (as a player does) and read everything back.
  await c.eval("document.getElementById('card-sp').click(); 'ok'");
  await c.waitFor("!document.getElementById('sp-source').hidden", 5_000, 'the source step opens');
  await c.eval("document.getElementById('src-demo').click(); 'ok'");
  await c.waitFor("/index\\.html\\?nomw/.test(location.href)", STEP, 'navigated to the demo');
  const demoUrl = String(await c.eval('location.pathname + location.search'));
  const b1 = await bootAndProbe(c, ctx, null, 'first boot');
  const ct1 = contentOf(b1.cfg);
  for (const f of ['s303-a.esp', 's303-b.omwaddon']) assert.ok(ct1.includes(f), `[plugin] ${f} is not a content= line of the generated cfg (content: ${ct1.join(', ')})`);
  assert.ok(ct1.indexOf('s303-a.esp') < ct1.indexOf('s303-b.omwaddon'), `[plugin] cfg order is not the installed order a, b: ${ct1.join(', ')}`);
  assert.ok(ct1.indexOf('ExampleSuite.omwaddon') >= 0 && ct1.indexOf('ExampleSuite.omwaddon') < ct1.indexOf('s303-a.esp'), `[plugin] the demo's content does not load before the mods: ${ct1.join(', ')}`);
  assert.ok(ct1.includes('s303.omwscripts'), `[lua] s303.omwscripts is not a content= line (content: ${ct1.join(', ')})`);
  assert.ok(b1.cfg.includes('fallback-archive=s303.bsa'), '[bsa] no fallback-archive=s303.bsa in the generated cfg');
  for (const [kind, slug] of Object.entries(slugs)) assert.ok(b1.cfg.includes('data=/omwspmods/' + slug), `[${kind}] no data=/omwspmods/${slug} in the generated cfg`);
  const p1 = b1.probe;
  assert.equal(p1.g.s303_a, '11', `[plugin] s303-a.esp's global s303_a is ${p1.g.s303_a} in game (want 11)`);
  assert.equal(p1.g.s303_b, '22', `[plugin] s303-b.omwaddon's global s303_b is ${p1.g.s303_b} in game (want 22)`);
  assert.equal(p1.g.s303_order, '2', `[plugin] s303_order is ${p1.g.s303_order}: s303-b.omwaddon (2) did not load after s303-a.esp (1)`);
  assert.equal(p1.f['s303/loose.txt'], MODS.expect['s303/loose.txt'], `[loose] openmw.vfs reads s303/loose.txt as ${p1.f['s303/loose.txt']} (want ${MODS.expect['s303/loose.txt']})`);
  assert.equal(p1.f['s303/inbsa.txt'], MODS.expect['s303/inbsa.txt'], `[bsa] openmw.vfs reads s303/inbsa.txt from s303.bsa as ${p1.f['s303/inbsa.txt']} (want ${MODS.expect['s303/inbsa.txt']})`);

  // 3. Reorder: b before a. The cfg and the last writer of s303_order follow.
  await goTo(c, ctx, '/');
  await c.waitFor(onFront, STEP, 'back on the front page (reorder)');
  ctx.log(`  reordered: ${(await editPlugins(c, { move: [1, 0] })).join(', ')}`);
  const b2 = await bootAndProbe(c, ctx, demoUrl, 'after reorder');
  const ct2 = contentOf(b2.cfg);
  assert.ok(ct2.indexOf('s303-b.omwaddon') >= 0 && ct2.indexOf('s303-b.omwaddon') < ct2.indexOf('s303-a.esp'), `[reorder] cfg order did not follow the move (b before a): ${ct2.join(', ')}`);
  assert.equal(b2.probe.g.s303_order, '1', `[reorder] s303_order is ${b2.probe.g.s303_order} after moving b above a (want 1: a loads last)`);

  // 4. Switch s303-a.esp off: gone after the reload, its record with it.
  await goTo(c, ctx, '/');
  await c.waitFor(onFront, STEP, 'back on the front page (disable)');
  ctx.log(`  switched off: ${(await editPlugins(c, { off: 's303-a.esp' })).join(', ')}`);
  const b3 = await bootAndProbe(c, ctx, demoUrl, 'after switching s303-a.esp off');
  const ct3 = contentOf(b3.cfg);
  assert.ok(!ct3.includes('s303-a.esp'), `[disable] s303-a.esp is still a content= line after it was switched off: ${ct3.join(', ')}`);
  assert.ok(ct3.includes('s303-b.omwaddon'), `[disable] switching a off also dropped s303-b.omwaddon: ${ct3.join(', ')}`);
  assert.equal(b3.probe.g.s303_a, 'nil', `[disable] s303_a is ${b3.probe.g.s303_a} in game with s303-a.esp off (want nil)`);
  assert.equal(b3.probe.g.s303_order, '2', `[disable] s303_order is ${b3.probe.g.s303_order} with only b on (want 2)`);

  // 5. A page reload keeps the list, the order, the switch and the files.
  await goTo(c, ctx, '/');
  await c.waitFor(onFront, STEP, 'back on the front page (persistence)');
  await c.reload();
  await c.waitFor(onFront, STEP, 'the front page after a reload');
  const st5 = await profileState(c);
  for (const [kind, slug] of Object.entries(slugs)) assert.ok(st5.installed.some((m) => m.slug === slug), `[persist] the ${kind} mod "${slug}" is gone after a reload`);
  const pm = st5.mods.find((m) => m.slug === slugs.plugin);
  assert.deepEqual(pm && pm.plugins, [{ file: 's303-b.omwaddon', enabled: true }, { file: 's303-a.esp', enabled: false }], `[persist] the plugin order/switches did not survive a reload: ${JSON.stringify(pm && pm.plugins)}`);
  for (const [kind, key] of [['plugin', 'plugins'], ['lua', 'lua'], ['loose', 'loose'], ['bsa', 'bsa']]) {
    const want = MODS[key].files.map((f) => f.rel + ':' + f.bytes.length).sort();
    const got = (st5.installed.find((m) => m.slug === slugs[kind]) || { files: [] }).files.slice().sort();
    assert.deepEqual(got, want, `[persist] the ${kind} mod's files after a reload: ${JSON.stringify(got)} (want ${JSON.stringify(want)})`);
  }

  // 6. Remove all: the store is empty and its folder gone.
  const rm = JSON.parse(await c.evalAsync(`(async function(){
    await OmwSpMods.removeAll();
    var left = await OmwSpMods.listInstalled(), root = await navigator.storage.getDirectory(), dir = false;
    for await (var e of root.keys()) if (e === OmwSpMods.ROOT_DIR) dir = true;
    var u = -1; try { u = (await navigator.storage.estimate()).usage; } catch (e) {}
    return JSON.stringify({ left: left.map(function(m){ return m.slug; }), dir: dir, usage: u });
  })()`));
  assert.deepEqual(rm.left, [], `[remove] mods still installed after Remove all: ${rm.left.join(', ')}`);
  assert.equal(rm.dir, false, `[remove] the OPFS folder ${'omw-sp-mods'} is still there after Remove all`);
  ctx.log(`  storage estimate: ${usage0} bytes with the mods, ${rm.usage} after Remove all (informational: the estimate is coarse)`);

  // 7. No request carried mod bytes, on any page this tab loaded.
  await ctx.sleep(2_000);   // a Blob body is checked asynchronously
  const net = JSON.parse(await c.eval("sessionStorage.getItem('__s303net') || '[]'"));
  assert.deepEqual(net, [], `[network] request(s) carried mod bytes: ${JSON.stringify(net.slice(0, 5))}`);
}
