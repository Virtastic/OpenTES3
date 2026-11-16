// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s192: THE TOWN STILL MOVES WHEN YOU COME BACK OUT. Prod 2026-10-17 (ar5tbvgs, Pelagiad): a player
// walked out of the fort and ~5 NPCs stood 200-500 u off for the rest of the session, ignoring
// the poses that kept arriving for them. Two faults (#161): the server dropped the interior from
// the peer's anchors before taking the player out of it, so the client heard "holder lost" and
// degraded every puppet (puppeted 34 -> 1); and a degraded puppet whose script was unloaded and
// reloaded came back with no key and AI off, frozen.
//
// Seyda Neen: count the puppets, go into the nearest building, wait long enough for the street's
// scripts to unload, come back out. Asserted: the puppet count did not collapse at the door, and
// no NPC with its own pose stream sits more than 150 u from it for 5 s running.
//
// AT A FEW FPS A LAGGING PUPPET IS NOT A FROZEN ONE (OT3-596). A sweep at load ~37 failed this
// twice on Eldafire (356 u off) while A's frames took 2-4 s: the engine simulates at most 200 ms
// a frame, so every walking NPC falls behind its poses and is far-gap snapped every few seconds
// (s190 failed the same sweep the same way). The server relayed every frame of the cell. Below
// S192_REALTIME_FPS (5) client frames a second, an NPC counts as frozen only when its drawn body
// also did not move (< 16 u) through those 5 samples -- the #161 fault (no key, AI off) never
// moves it; a lagging puppet steps or is snapped. At real time the 150 u bar alone stands.
//
// RETAIL DATA REQUIRED.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

// Each probe NPC (one of its record in the cell, alive, a puppet) against its OWN newest pose
// (play/index.html tapKey: 'n<net>' for a runtime actor, '<contentFile>:<index>' for a content ref).
const OFF = `(function(){
  var pr = {}; try { pr = JSON.parse(window.omw.state.actorProbe || '{}'); } catch (e) {}
  var tap = window.__omwActorTap, now = Date.now(), out = {};
  function key(p){ if (p.net != null) return 'n' + p.net; if (typeof p.id !== 'string' || !/^0x[0-9a-f]+$/i.test(p.id)) return null;
    var v = parseInt(p.id, 16); return Math.floor(v / 16777216) + ':' + (v % 16777216); }
  for (var rec in pr) { var p = pr[rec]; if (rec === 'player' || !p || p.dead || (p.n || 1) !== 1 || !p.puppet) continue;
    var k = key(p), m = k && tap.last[k]; if (!m || now - m.t > 1000) continue;
    out[rec] = [Math.round(Math.hypot(m.x - p.x, m.y - p.y)), Math.round(p.x), Math.round(p.y)]; }
  return JSON.stringify(out); })()`;

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const a = await ctx.launchClient('townie', '', { retail: true, joinTimeoutMs: 420_000 });
  await ctx.sleep(8000);
  const puppeted = async () => Number(await a.eval('window.omw.state.puppetedActors || "0"'));
  const cell = async () => String(await a.eval('String(window.omw.state.cell || "")'));
  const before = await puppeted();
  const street = await cell();
  ctx.log(`in ${street}: ${before} puppets`);
  assert.ok(before >= 5, `too few puppets on the street to judge (${before})`);

  await a.cmd('door:enter');
  await a.waitFor(`String(window.omw.state.cell || "") !== ${JSON.stringify(street)}`, 60_000, 'went indoors');
  const inside = await cell();
  ctx.log(`indoors: ${inside}`);
  await ctx.sleep(15_000); // the street's scripts unload (onSave) while we are gone

  await a.cmd('door:enter');
  await a.waitFor(`String(window.omw.state.cell || "") !== ${JSON.stringify(inside)}`, 60_000, 'back outside');
  await ctx.sleep(6000);
  const after = await puppeted();
  ctx.log(`back in ${await cell()}: ${after} puppets (before ${before})`);

  // 12 s of samples: an NPC is frozen if it stays > 150 u from its own pose for 5 s running (and,
  // below real time, its drawn body stood still through them).
  await a.eval('(function(){ window.__s192f = 0; window.__s192t0 = Date.now(); (function f(){ if (window.__s192stop) return; window.__s192f++; requestAnimationFrame(f); })(); return 1; })()');
  const run_ = {}, path = {}, lag = [];
  for (let i = 0; i < 12; i++) {
    const off = JSON.parse(await a.eval(OFF));
    for (const [rec, [d, x, y]] of Object.entries(off)) {
      if (d > 150) { run_[rec] = (run_[rec] || 0) + 1; (path[rec] ||= []).push([x, y]); } else { run_[rec] = 0; path[rec] = []; }
      if (run_[rec] >= 5 && !lag.some((l) => l.rec === rec)) {
        const p = path[rec].slice(-5);
        lag.push({ rec, d, still: Math.max(...p.map(([px, py]) => Math.hypot(px - p[0][0], py - p[0][1]))) < 16 });
      }
    }
    if (i === 0) ctx.log(`tracked NPCs: ${Object.keys(off).length}; offsets ${JSON.stringify(Object.fromEntries(Object.entries(off).map(([r, v]) => [r, v[0]]))).slice(0, 300)}`);
    await ctx.sleep(1000);
  }
  const win = JSON.parse(await a.eval('window.__s192stop = 1; JSON.stringify({ f: window.__s192f, s: (Date.now() - window.__s192t0) / 1000 })'));
  const fps = win.f / win.s, REALTIME_FPS = Number(process.env.S192_REALTIME_FPS ?? 5), realtime = fps >= REALTIME_FPS;
  const frozen = lag.filter((l) => realtime || l.still).map((l) => l.rec);
  ctx.log(`client ${fps.toFixed(1)} fps (${realtime ? 'real time' : `< ${REALTIME_FPS}: only a body that did not move counts`}); >150 u for 5 samples: ${lag.length ? lag.map((l) => `${l.rec}${l.still ? ' (still)' : ' (moving)'}`).join(', ') : 'none'}`);
  ctx.log(`frozen: ${frozen.length ? frozen.join(', ') : 'none'}`);
  assert.ok(after >= Math.floor(before * 0.6), `the puppets collapsed at the door: ${before} -> ${after}`);
  assert.deepEqual(frozen, [], 'NPCs stood still while their own poses arrived');
  assert.deepEqual(a.luaErrors(), [], 'no Lua error');
}
