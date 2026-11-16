// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s190: A WALKING CREATURE KEEPS PACE WITHOUT TELEPORTING. Prod 2026-10-16: an enemy "teleports
// around" in a fight. Traced (s990 diagnostic): a mudcrab the server walked at 34 u/s was drawn
// here at 23 u/s, fell 130-170 u behind, and puppet.lua's far-gap snap teleported it forward
// every ~10 s. getCurrentSpeed is a formula; a creature whose run animation carries it covers
// more ground, so the holder never set the run bit. actors.lua now sets it from the measured
// speed, and a puppet left 48 u behind runs. Before: 3 far snaps, p95 169 u; after: 0, p95 26 u.
//
// A mudcrab ~3000 u off is provoked (hitn) and walks to the player for 25 s. Sampled every
// 100 ms: the crab as the server sends it (page ws tap) and as this screen draws it (probe).
// Asserted: no far-gap snap, and the drawn crab within 96 u of the server's newest pose at p95
// (render delay and the 2 Hz probe's age account for ~25 u at this pace).
//
// JUDGED ONLY AT REAL TIME (OT3-596). A sweep at load ~37 failed it twice with 20-23 samples:
// the server relayed every frame of the crab's cell to A (actor.relay_stats: 600 of 600 in 30 s,
// 20 Hz), but A's frames took 2-4 s (liveness probe), and the 100 ms sampler and every puppet
// only run between frames. The engine simulates at most 200 ms a frame (maxSimulationInterval),
// so below 5 fps a puppet covers a fraction of the wall time the peer does, and the far-gap
// snap (128 u for 2 s of REAL time) fires on every NPC in view: 31 snaps that run, s192's
// "frozen" Eldafire the same sweep. The keep-pace bars (samples, no snap, p95) are asserted at
// >= S190_REALTIME_FPS (5) client frames a second, measured over the window; below it they are
// logged NOT JUDGED. At any rate: the crab's own poses reached A at >= 2 Hz (the server side of
// this test) and the server crab walked.
//
// RETAIL DATA REQUIRED.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const a = await ctx.launchClient('pacer', '', { retail: true, joinTimeoutMs: 420_000 });
  await ctx.sleep(5000);
  await a.cmd('hitn:mudcrab:1');
  await ctx.sleep(1000);
  // The crab's stream is found by the probe's id/net (play/index.html tapKey), not by whichever
  // pose stands nearest the drawn crab: at a few fps the drawn crab is 200+ u off its own pose.
  // rows: the crab's poses received, from the tap's 40-row history (a lower bound when a frame
  // outlasts 40 rows, 2 s at 20 Hz). frames: rAF callbacks over the window.
  await a.eval(`(function(){
    window.__tr = []; window.__trRows = 0; window.__trFrames = 0; window.__trT0 = Date.now(); var tap = window.__omwActorTap, lastT = 0;
    (function f(){ if (window.__trStop) return; window.__trFrames++; requestAnimationFrame(f); })();
    function key(p){ if (p.net != null) return 'n' + p.net; if (typeof p.id !== 'string' || !/^0x[0-9a-f]+$/i.test(p.id)) return null;
      var v = parseInt(p.id, 16); return Math.floor(v / 16777216) + ':' + (v % 16777216); }
    window.__trI = setInterval(function(){
      var pr = {}; try { pr = JSON.parse(window.omw.state.actorProbe||'{}'); } catch(e){}
      var c = pr.mudcrab; if (!c || c.dead) return;
      if (!window.__crabKey) { var kk = key(c); if (kk && tap.last[kk]) window.__crabKey = kk; }
      if (!window.__crabKey) { var bd = 200*200;
        for (var k in tap.last) { var r = tap.last[k]; if (Date.now()-r.t > 1000) continue; var d=(r.x-c.x)*(r.x-c.x)+(r.y-c.y)*(r.y-c.y); if (d<bd){bd=d;window.__crabKey=k;} } }
      var h = window.__crabKey && tap.hist[window.__crabKey];
      if (h) for (var i = 0; i < h.length; i++) if (h[i].t > lastT) { window.__trRows++; lastT = h[i].t; }
      var sv = window.__crabKey && tap.last[window.__crabKey];
      if (sv && Date.now() - sv.t <= 1000) window.__tr.push([Date.now(), sv.x, sv.y, c.x, c.y]);
    }, 100); return 1; })()`);
  await ctx.sleep(25_000);
  const tr = JSON.parse(await a.eval('clearInterval(window.__trI); window.__trStop = 1; JSON.stringify(window.__tr)'));
  const win = JSON.parse(await a.eval('JSON.stringify({ rows: window.__trRows, frames: window.__trFrames, s: (Date.now() - window.__trT0) / 1000, key: window.__crabKey || null })'));
  const fps = win.frames / win.s, rowHz = win.rows / win.s;
  const REALTIME_FPS = Number(process.env.S190_REALTIME_FPS ?? 5);
  const realtime = fps >= REALTIME_FPS;
  ctx.log(`client ${fps.toFixed(1)} fps over ${win.s.toFixed(0)} s (${realtime ? 'real time: judged' : `< ${REALTIME_FPS}: keep-pace NOT JUDGED`}); crab ${win.key}: >= ${rowHz.toFixed(1)} poses/s received`);
  let moved = 0;
  const off = [];
  for (let i = 1; i < tr.length; i++) {
    moved += Math.hypot(tr[i][1] - tr[i - 1][1], tr[i][2] - tr[i - 1][2]);
    off.push(Math.hypot(tr[i][1] - tr[i][3], tr[i][2] - tr[i][4]));
  }
  off.sort((x, y) => x - y);
  const p95 = off[Math.floor(off.length * 0.95)] ?? 0;
  const snaps = a.logMatches(/puppet far-gap snap/);
  ctx.log(`samples ${tr.length}, the server crab walked ${moved.toFixed(0)} u; drawn vs server p50 ${(off[off.length >> 1] ?? 0).toFixed(0)} p95 ${p95.toFixed(0)} max ${(off[off.length - 1] ?? 0).toFixed(0)}; far-gap snaps ${snaps.length}`);
  for (const l of snaps) ctx.log('  ' + l.slice(0, 200));
  assert.ok(win.key, 'never matched the drawn crab to a pose stream');
  // The server half, at any frame rate: own-cell actors are relayed every peer frame (20 Hz).
  assert.ok(rowHz >= 2, `the crab's poses reached A at ${rowHz.toFixed(1)}/s (the server starved the stream)`);
  assert.ok(moved >= 300, `the crab barely walked (${moved.toFixed(0)} u): nothing to keep pace with`);
  if (!realtime) {
    ctx.log(`NOT JUDGED here: ${tr.length} samples, ${snaps.length} far-gap snaps, p95 ${p95.toFixed(0)} u at ${fps.toFixed(1)} fps (the client simulates ${Math.min(100, Math.round(fps * 20))}% of wall time)`);
  } else {
    assert.ok(tr.length >= 100, `too few samples of the crab (${tr.length})`);
    assert.deepEqual(snaps, [], 'the walking crab was teleported to catch up');
    // 96: the crab speeds up and slows in a chase and the copy trails a step at each change, and the
    // probe is up to 0.5 s old (builder: p95 26-85 u across runs; 169 before the run bit).
    assert.ok(p95 < 96, `the drawn crab trailed the server's by ${p95.toFixed(0)} u at p95`);
  }
  assert.deepEqual(a.luaErrors(), [], 'no Lua error');
}
