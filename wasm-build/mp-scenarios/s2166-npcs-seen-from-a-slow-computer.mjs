// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2166: NPCS SEEN FROM A SLOW COMPUTER (findings 1405 and 1406). The maintainer, in play: "when a computer is slow
// npcs start to rubber band in there view". On a slow page every NPC ran past the place where it stopped and walked
// back, because the script saw its own orders a frame late and gave them twice.
//
// ONE client stands in Seyda Neen among the townspeople, at full speed for FAST_MS and then with its CPU throttled to
// about 10 frames a second (Emulation.setCPUThrottlingRate, as s1548). Beside every place an NPC is DRAWN at (the
// actorProbe mirror) the page keeps the place the server last sent for it (its own socket tap), and `stepsBack` counts
// the way the drawn body goes against its NPC's own last way: a turn is not counted, a step back after a stop is.
//
// THE CHECK: how much of its way an NPC walks back per stop, all NPCs together, as the time it walks in that way
// forwards (so a slow walker counts like a fast one), at most BAR ms. The mirror writes twice a second and misses part
// of each step back; the model of the real scripts (wasm-build/lua-tests/slowview.lua), read through this same count
// at that rate, gives 69 to 593 ms on the engine before the fixes and 3 to 45 ms with them (5 to 13 fps; walking,
// running, a companion). So an engine without the fixes FAILS here. It reads the drawn places, not the new counter,
// and so can be run on any engine.
// A NUMBER WITHOUT A VERDICT, for finding 1917 (OT3-3064): the page's own count of the steps back, every frame of every
// NPC, added up over the slow minutes: units a minute walked, and a stop. A build with 1405 alone passes the check above;
// this is where 1917 shows. Model, at 10, 12 and 15 fps: 105, 77 and 52 u a minute walked before it (7, 5 and 3.5 a stop), 40, 31
// and 21 with it (2.7, 2.1 and 1.4). Townspeople who stop less often walk back less a minute: compare the number a stop.
// Second check: the engine reports its lag and the page's puppetDrift line carries the counted steps (npcBack=).
//
// NOT JUDGED is no pass: a page that did not run at 5 to 13 fps, too few stops, or a server stream with holes leaves
// 1405 NOT JUDGED and the run red. Load alone should give that, not FAIL.
//
// One client and the managed peer, 7 to 9 minutes, up to 12 when few NPCs stop. Retail data. No environment variables.
import { BOOT, RETAIL } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const SPOT = '-12288,-69632,87'; // Seyda Neen, the retail start on land (s172)
export const TARGET_FPS = 10, FPS_MIN = 5, FPS_MAX = 13; // above 13 the mirror hardly sees the old fault
export const BAR = 55;      // ms of walking, back, per stop
export const MIN_STOPS = 6; // fewer prove nothing
const FAST_MS = 75_000, SLOW_MIN_MS = 120_000, SLOW_MAX_MS = 420_000;

// Every write of actorProbe, as [t, key, drawn x, y, the server's last x, y, how old that is (ms)].
const RECORD = `(function(){
  if (window.__s2166) return 'already';
  var R = window.__s2166 = [], tap = window.__omwActorTap, target = window.omw.state;
  function key(p){ if (p.net != null) return 'n' + p.net;
    if (typeof p.id !== 'string' || !/^0x[0-9a-f]+$/i.test(p.id)) return null;
    var v = parseInt(p.id, 16); return Math.floor(v / 16777216) + ':' + (v % 16777216); }
  window.omw.state = new Proxy(target, { set: function(o, k, v){ o[k] = v;
    if (k === 'actorProbe') try {
      var now = Date.now(), all = JSON.parse(v);
      for (var rec in all) { var p = all[rec], id = key(p), w = id && tap.last[id];
        if (w && p.puppet && !p.dead && !p.far && R.length < 60000) R.push([now, id, p.x, p.y, w.x, w.y, now - w.t]); }
    } catch (e) {}
    return true; } });
  return 'ok';
})()`;
const DRAIN = 'JSON.stringify(window.__s2166.splice(0))';
const fpsOf = (c, ms = 3000) => c.evalAsync(`new Promise(function(r){var n=0,t0=performance.now();function f(){n++; if(performance.now()-t0<${ms}) requestAnimationFrame(f); else r(n/((performance.now()-t0)/1000));} requestAnimationFrame(f);})`);

/** What the rows show: { walkS, way (units the NPCs went), stops, back (units), backs (steps), jumps, stale (share of rows with old places), bodies }. */
export function stepsBack(rows) {
  const by = new Map();
  for (const r of rows) { if (!by.has(r[1])) by.set(r[1], []); by.get(r[1]).push(r); }
  const out = { walkS: 0, way: 0, stops: 0, back: 0, backs: 0, jumps: 0, stale: 0, bodies: 0 };
  let walking = 0;
  for (const list of by.values()) {
    let way = null, went = false, goingBack = false, wayAt = 0, stood = 0, walked = 0, walkedAny = false;
    for (let i = 1; i < list.length; i++) {
      const [t0, , x0, y0, sx0, sy0] = list[i - 1], [t, , x, y, sx, sy, age] = list[i];
      const dt = (t - t0) / 1000;
      if (dt <= 0) continue;
      if (dt > 1.5) { way = null; went = goingBack = false; walked = stood = 0; continue; } // out of view meanwhile
      const vx = (sx - sx0) / dt, vy = (sy - sy0) / dt, v = Math.hypot(vx, vy);
      if (v >= 20 && v < 700) {
        const u = [vx / v, vy / v];
        if (!way || u[0] * way[0] + u[1] * way[1] < 0.5) went = false; // it turned: from here on, that way
        way = u; wayAt = t; walked += dt; stood = 0; out.walkS += dt; out.way += v * dt; walkedAny = true;
        walking++; if (age > 700) out.stale++;
      } else {
        stood += dt;
        if (stood >= 0.8 && walked >= 0.8) out.stops++;
        if (stood >= 0.8) walked = 0;
        if (t - wayAt > 1500) { way = null; went = goingBack = false; }
      }
      const dx = x - x0, dy = y - y0;
      if (Math.hypot(dx, dy) > 60 + 500 * dt) { out.jumps++; went = false; continue; }
      if (!way) continue;
      const along = dx * way[0] + dy * way[1];
      if (along > 1) { went = true; goingBack = false; }
      else if (along < -1 && went) { out.back -= along; if (!goingBack) out.backs++; goingBack = true; }
    }
    if (walkedAny) out.bodies++;
  }
  out.stale = walking ? out.stale / walking : 1;
  return out;
}

/** 'ok', 'bad' or 'skip', and why. */
export function judge(s, fps) {
  const perStop = 1000 * s.back / Math.max(1, s.stops) / Math.max(20, s.way / Math.max(0.1, s.walkS));
  const said = `${s.back.toFixed(0)} u walked back in ${s.backs} steps at ${s.stops} stops (${perStop.toFixed(0)} ms of walking a stop, at most ${BAR}), ${s.jumps} jumps, ${s.bodies} NPCs, ${s.walkS.toFixed(0)} s of walking, ${fps.toFixed(1)} fps`;
  if (!(fps >= FPS_MIN && fps <= FPS_MAX)) return ['skip', `the page was to run at ${FPS_MIN} to ${FPS_MAX} fps: ${said}`];
  if (s.stops < MIN_STOPS) return ['skip', `fewer than ${MIN_STOPS} stops: ${said}`];
  if (s.stale > 0.1) return ['skip', `${(100 * s.stale).toFixed(0)}% of the places the server sent were older than 0.7 s: ${said}`];
  return [perStop <= BAR ? 'ok' : 'bad', said];
}

/** The page's puppetDrift line: { lag, back, units, walk, jumps } of its NPCs, or null. */
export function told(line) {
  const n = /\bnpcBack=(\d+):(\d+):(\d+):(\d+)/.exec(line), l = /\blag=(\d+)/.exec(line);
  return n && l ? { lag: +l[1], back: +n[1], units: +n[2], walk: +n[3], jumps: +n[4] } : null;
}

/** All of a stretch's puppetDrift lines added up: { back, units, walk }. */
export function toldAll(lines) {
  const out = { back: 0, units: 0, walk: 0 };
  for (const l of lines) { const t = told(l); if (t) { out.back += t.back; out.units += t.units; out.walk += t.walk; } }
  return out;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, { 1405: 'on a slow computer NPCs walk on and stop where they stop' });
  await v.play(async () => {
    const c = await v.need('one client in Seyda Neen', async () => {
      const one = await ctx.launchClient('slow', '', BOOT);
      await one.cmd('snapto:' + SPOT);
      await one.waitFor('Number(window.omw.state.puppetedActors||0) > 3', 180_000, 'the peer drives the townspeople');
      ctx.log(`recorder: ${await one.eval(RECORD)}`);
      return one;
    });
    const drain = async () => JSON.parse(await c.eval(DRAIN));

    // The same place at full speed first: what the slow minutes are compared with.
    await ctx.sleep(5_000); await drain();
    const fast0 = await fpsOf(c);
    await ctx.sleep(FAST_MS);
    const fast = stepsBack(await drain()), fastFps = (fast0 + await fpsOf(c)) / 2;
    ctx.log(`full speed: ${judge(fast, fastFps)[1]}`);

    let rate = 1, fps = fastFps;
    for (const r of [2, 3, 4, 5, 6, 8, 10, 12, 16, 20]) {
      if (fps <= TARGET_FPS * 1.15) break;
      rate = r;
      await c.cdp('Emulation.setCPUThrottlingRate', { rate });
      await ctx.sleep(2_000);
      fps = await fpsOf(c);
    }
    ctx.log(`throttled ${rate}x: ${fps.toFixed(1)} fps`);
    try {
      await ctx.sleep(4_000); await drain();
      const rows = [], rates = [fps], t0 = Date.now();
      let slow = stepsBack(rows), report = null;
      await c.eval(`(function(){window.__s2166d=[];var was=window.omw.state.puppetDrift;window.__s2166t=setInterval(function(){var l=window.omw.state.puppetDrift;if(l&&l!==was){was=l;window.__s2166d.push(l);}},1000);return 1;})()`);
      while (Date.now() - t0 < SLOW_MAX_MS && (Date.now() - t0 < SLOW_MIN_MS || slow.stops < MIN_STOPS * 2)) {
        await ctx.sleep(15_000);
        rows.push(...await drain());
        rates.push(await fpsOf(c, 2000));
        const line = String(await c.eval('window.omw.state.puppetDrift||""'));
        if (told(line)?.walk > 0) report = line;
        slow = stepsBack(rows);
      }
      const med = [...rates].sort((a, b) => a - b)[Math.floor(rates.length / 2)];
      ctx.log(`fps while slow: ${rates.map((r) => r.toFixed(1)).join(' ')}`);
      const [how, why] = judge(slow, med);
      ctx.log(`slow: ${why}`);
      if (how === 'ok') v.ok(1405, why); else if (how === 'bad') v.fail(1405, `NPCs walk past their place and back: ${why}`); else v.skip(1405, why);
      ctx.log(`the page's own count: ${report ?? 'none'}`);
      const all = toldAll(JSON.parse(await c.eval('clearInterval(window.__s2166t);JSON.stringify(window.__s2166d)')));
      ctx.log(all.walk > 0 ? `1917, for comparing builds: ${(60 * all.units / all.walk).toFixed(0)} u walked back a minute of walking, ${(all.units / Math.max(1, slow.stops)).toFixed(1)} u a stop (${all.units} u in ${all.back} steps, ${all.walk} s walked, ${slow.stops} stops seen, ${med.toFixed(1)} fps)` : '1917: no count from the page');
      if (how !== 'skip') await v.beat([1405], 'the page counts its NPCs\' steps back and says the engine\'s lag', async () => {
        if (!report) throw new Error('no npcBack= in the puppetDrift line: the engine is older than the fix');
      });
    } finally { await c.cdp('Emulation.setCPUThrottlingRate', { rate: 1 }); }
  });
}
