// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s302 (OT3-293): SINGLE PLAYER IS VANILLA. In the free demo with no multiplayer parameter:
//   - the console opens on the console key (s49 proves multiplayer refuses it) and runs a
//     command: `set gamehour to 13`;
//   - Esc pauses: game time does not move while the menu is up (against a baseline measured
//     in the same run, the same box, unpaused);
//   - wait/rest (T) advances the clock by the hours chosen;
//   - the engine log has no `[mp]` line, and the page opened no WebSocket at all (single
//     player never talks to the gateway).
//
// HOW IT READS THE ENGINE WITHOUT mp LUA. Single player loads no mp scripts, so there is no
// window.omw.state mirror. Game time is read from the game's own save instead: a vanilla
// quicksave (F5), then the newest .omwsave in the running FS, parsed for the SAVE record's
// TSTM sub-record (ESM::EpochTimeStamp: float hour, int day, int month, int year; savedgame.cpp.
// 'TIME' is the time played, a double: reading it never found an hour, OT3-606). The WebSocket
// check is a newDocScript wrapper installed before any page script runs.
//
// Keys are real CDP key presses (c.key), as in s300. Unverified until a bake of this branch
// and a harness run.
import assert from 'node:assert/strict';

export const bootTimeoutMs = 300_000;
const STEP = 60_000;
const SAVES = '/omwsp/demo/saves';
const k = (key, code, keyCode, text = key) => ({ key, code, keyCode, text });
const F5 = k('F5', 'F5', 116, '');
const ESC = k('Escape', 'Escape', 27, '');
const ENTER = k('Enter', 'Enter', 13, '\r');
const SPACE = k(' ', 'Space', 32);
const TILDE = k('`', 'Backquote', 192);
const T = k('t', 'KeyT', 84);
const UP = k('ArrowUp', 'ArrowUp', 38, '');
function charKey(ch) {
  if (ch === ' ') return SPACE;
  if (/[0-9]/.test(ch)) return k(ch, 'Digit' + ch, 48 + Number(ch));
  return k(ch, 'Key' + ch.toUpperCase(), ch.toUpperCase().charCodeAt(0));
}

// Every WebSocket the page constructs, recorded before the page's own scripts run.
const WS_SPY = `(function(){
  var W = window.WebSocket; if (!W) return;
  window.__s302ws = [];
  window.WebSocket = function(url, p){ window.__s302ws.push(String(url)); return p === undefined ? new W(url) : new W(url, p); };
  window.WebSocket.prototype = W.prototype;
  ['CONNECTING','OPEN','CLOSING','CLOSED'].forEach(function(n){ window.WebSocket[n] = W[n]; });
})();`;

// The newest save in the running FS: its key, mtime, and the SAVE record's TSTM (in-game time).
const NEWEST = `(function(){
  var best = null;
  (function walk(d){ try { FS.readdir(d).forEach(function(e){ if (e === '.' || e === '..') return; var p = d + '/' + e, st = FS.stat(p);
    if (FS.isDir(st.mode)) walk(p); else if (/\\.omwsave$/.test(e)) { var t = st.mtime.getTime(); if (!best || t > best.mtime) best = { key: p, mtime: t }; } }); } catch (e) {} })(${JSON.stringify(SAVES)});
  if (!best) return JSON.stringify(null);
  var b = FS.readFile(best.key), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  var tag = function(o){ return String.fromCharCode(b[o], b[o+1], b[o+2], b[o+3]); };
  var hend = 16 + dv.getUint32(4, true);
  if (tag(0) !== 'TES3' || tag(hend) !== 'SAVE') { best.why = 'not a save'; return JSON.stringify(best); }
  var end = hend + 16 + dv.getUint32(hend + 4, true);
  for (var o = hend + 16; o + 8 <= end;) {
    var n = dv.getUint32(o + 4, true);
    if (tag(o) === 'TSTM' && n >= 16) { best.hour = dv.getFloat32(o + 8, true); best.day = dv.getInt32(o + 12, true);
      best.month = dv.getInt32(o + 16, true); best.year = dv.getInt32(o + 20, true); break; }
    o += 8 + n;
  }
  return JSON.stringify(best);
})()`;
// Game hours since an epoch good enough for differences of under a month.
const hoursOf = (t) => ((t.year * 12 + t.month) * 31 + t.day) * 24 + t.hour;

const running = "!!(window.Module && Module.__omwRunning)";

export default async function run(ctx) {
  const c = await ctx.launchClient('sp-vanilla', '', { rawPath: '/index.html?nomw', noAuto: true, noJoin: true, newDocScript: WS_SPY });
  await c.waitFor('window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'first frame');
  assert.equal(await c.eval('!!window.__omwMPEnabled'), false, 'the demo booted as multiplayer');
  assert.equal(await c.eval('Array.isArray(window.__s302ws)'), true, 'the WebSocket spy did not install (newDocScript)');

  // New Game from the title menu (as s300).
  await c.eval("document.getElementById('canvas').focus(); 1");
  for (const by = Date.now() + STEP; Date.now() < by && !(await c.eval(running));) { await c.key(SPACE); await ctx.sleep(3_000); }
  assert.ok(await c.eval(running), 'the game never started from the title menu (Space on New Game)');
  await ctx.sleep(8_000);

  async function quicksave(what) {
    const before = JSON.parse(await c.eval(NEWEST));
    await c.key(F5);
    const by = Date.now() + STEP;
    for (;;) {
      const now = JSON.parse(await c.eval(NEWEST));
      if (now && now.hour !== undefined && (!before || now.mtime > before.mtime)) return now;
      if (Date.now() > by) throw new Error(`no new quicksave with a TSTM (in-game time) record after F5 (${what}); newest: ${JSON.stringify(now)}`);
      await ctx.sleep(1_000);
    }
  }

  // 1. The console: opens, runs `set gamehour to 13`, closes.
  await c.key(TILDE);
  await ctx.sleep(2_000);
  for (const ch of 'set gamehour to 13') await c.key(charKey(ch));
  await c.key(ENTER);
  await ctx.sleep(1_500);
  await c.key(TILDE);
  await ctx.sleep(1_500);
  const s1 = await quicksave('after the console command');
  assert.ok(Math.abs(s1.hour - 13) < 0.5, `the console did not run "set gamehour to 13": the save says hour ${s1.hour} (console key did not open it, or input did not reach it)`);
  ctx.log(`  console: hour ${s1.hour.toFixed(2)} after set gamehour to 13`);

  // 2. Pause: baseline unpaused, then the same wall time with the menu up.
  const WAIT = 30_000;
  const a0 = await quicksave('baseline start');
  await ctx.sleep(WAIT);
  const a1 = await quicksave('baseline end');
  const unpaused = hoursOf(a1) - hoursOf(a0);
  const p0 = await quicksave('pause start');
  await c.key(ESC);
  await ctx.sleep(WAIT);
  await c.key(ESC);
  await ctx.sleep(1_000);
  const p1 = await quicksave('pause end');
  const paused = hoursOf(p1) - hoursOf(p0);
  ctx.log(`  pause: ${(paused * 60).toFixed(1)} game min over ${WAIT / 1000}s with the menu up, ${(unpaused * 60).toFixed(1)} unpaused`);
  assert.ok(unpaused > 0, `game time did not move unpaused (${unpaused} h): the baseline is useless`);
  assert.ok(paused < unpaused / 2, `game time moved with the menu up: ${(paused * 60).toFixed(1)} game min vs ${(unpaused * 60).toFixed(1)} unpaused (Esc did not pause)`);

  // 3. Wait/rest: T, three ArrowUps (1 -> 4 hours, key focus moves to Wait/Rest), Space.
  const w0 = await quicksave('before waiting');
  await c.key(T);
  await ctx.sleep(2_000);
  for (let i = 0; i < 3; i++) { await c.key(UP); await ctx.sleep(300); }
  await c.key(SPACE);
  await ctx.sleep(15_000);
  const w1 = await quicksave('after waiting');
  const waited = hoursOf(w1) - hoursOf(w0);
  ctx.log(`  wait: ${waited.toFixed(2)} game hours`);
  assert.ok(waited > 3.5 && waited < 5, `wait/rest for 4 hours moved the clock ${waited.toFixed(2)} h (the T dialog did not open, or Up/Space did not reach it)`);

  // 4. Nothing multiplayer: no [mp] line, no socket.
  const log = String(await c.eval("(document.getElementById('log')||{}).innerText||''"));
  const mpLines = log.split('\n').filter((l) => /\[mp\]/.test(l)).concat(c.logMatches(/\[mp\]/));
  assert.equal(mpLines.length, 0, `[mp] lines in a single-player boot: ${mpLines.slice(0, 5).join(' | ')}`);
  const sockets = await c.eval('window.__s302ws.slice()');
  assert.deepEqual(sockets, [], `single player opened WebSocket(s): ${JSON.stringify(sockets)}`);
  assert.equal(await c.eval("/mp\\.omwscripts/.test(FS.readFile('/openmw.cfg',{encoding:'utf8'}))"), false, 'mp Lua in a single-player cfg');
}
