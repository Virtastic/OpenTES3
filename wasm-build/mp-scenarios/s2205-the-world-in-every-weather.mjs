// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2205 (OT3-2910, finding 1678): WITHOUT WEBGPU THE WORLD IS DRAWN IN EVERY WEATHER. On 1152f3dc a WebGL2 client outdoors in a
// thunderstorm saw sky and rain and no ground, house or person: while the sky has no sun the shadow samplers got a colour
// texture, and WebGL refuses such a draw.
//
// Two retail clients, tier low and tier high, ALWAYS on WebGL2 (launchClient renderer: 'webgl2', and the boot fails on another),
// whatever HARNESS_RENDERER says. At noon in Seyda Neen, low in look-ab.mjs 'street', high on the other bank of the stream (SPOTS),
// both looking the same way: two players on one spot stand in each other's picture. They get clear, rain, thunder, ash, blizzard
// and clear again, each waited for (skyWeather). In each, for both:
//   the picture   wasm-build/harness-out/s2205/<tier>-<n>-<weather>.png; the band under the horizon and over the HUD (BAND) is
//                 cut into tiles of 8 x 8: TEXTURED is the share that is not flat, LIKE how well the tiles' brightness follows
//                 the first clear picture from the same spot. Measured at 'street' on older right pictures: 0.86 clear, 0.84 and
//                 0.97 rain, 0.82 and 0.96 thunder; none of ash or blizzard. TEXTURED on the broken ones of s1481: 0.02 to 0.40;
//   the draws     for PROBE_MS every draw call is followed by gl.getError(): how many the browser refused, with which code, and
//                 the fog (start, end, colour) of the programs that ran.
// One line per tier and weather: OK, FAIL or NOT JUDGED (the weather never came). FAILS on any FAIL and on any NOT JUDGED.
// It must FAIL in rain, thunder, ash and blizzard on 1152f3dc and 60271e3a, and pass with OT3-2909.
//   HARNESS_LANES=1 SCENARIOS=s2205 ... bash ci/jenkins/run-harness.sh
//   -e S2205_QUERY='wxlight=0' (HARNESS_DOCKER_ARGS): page switches for both clients. wxlight=0 or noshadow=1 leaves the fault out.
//   -e S2205_WEATHERS=clear,rain: fewer of them, clear first.
//   -e S2205_STATES=all, or some of STATES by name: after the weathers, the other places where WebGL2 draws with other programs
//      and textures: a stormy sea, under water, the inventory and the map window, an evening without a moon, a night with one, a
//      lamp-lit room. Only the draws are judged there (a picture is kept). About 6 minutes more; with S2205_WEATHERS=clear alone
//      about 9 with the boot. S2205_QUERY='indoorshadow=0' for the room without shadows.
// WRITTEN, NOT RUN (2026-12-23), about 8 minutes by the weathers' own transitions: server/test/s2205plan.test.ts has the pure half.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RETAIL, ROOT } from './_phase.mjs';
import { bootClient, errMsg } from './_abrun.mjs';
import { forceWeather, pinHour, pinViewDistance, poseNow, reachPose, setupCamera } from './_fixedpose.mjs';
import { awaitSky } from './_webgpuab.mjs';
import { enterDoor } from './_journey.mjs';
import { VIEWS } from '../light-looks.mjs';
import { decodePng } from '../image-diff.mjs';
import { REGIONS, SERVER_RULES, WEATHER, faceCommand, poseOf } from '../look-ab.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const serverRules = SERVER_RULES;
export const windowSize = '1280,720';

export const RENDERER = 'webgl2';
export const TIERS = ['low', 'high'];
export const WEATHERS = ['clear', 'rain', 'thunder', 'ash', 'blizzard', 'clear'];
export const BAND = { x0: 0.05, x1: 0.95, y0: 0.5, y1: 0.78 };
export const TILE = 8, FLAT = 1.5; // a tile is flat when its brightness spreads less than this (of 255)
// Likeness is measured on `steps` (what is there), not on brightness: sun on a slope is gone in rain, and high's good pictures got 0.45 in rain and -0.20 in a
// blizzard (2026-12-23). By steps the same pictures have 0.54 to 0.81, a clear sky again 0.99, and the other player's place 0.02.
export const LEAST = { textured: 0.5, like: 0.4 }, LEAST_THICK = { textured: 0.2, like: 0.3 }, THICK = ['ash', 'blizzard'];
// The other bank, in the retail files: the land is some 95 high there, and the nearest thing placed is a rock 670 units off, behind.
export const SPOTS = { low: poseOf('street'), high: { ...poseOf('street'), spot: 'other-bank', x: -12288, y: -68864, z: 200 } };
// In this order: the clock only goes on, and the room is last because the players leave the street for it.
// The shore falls off: the second player, 300 to the east, came to rest 14 u from the spot on 65b8c54f (24 December). Only the draws count here.
const SEA = { spot: 'point', x: -14432, y: -76824, z: 400, yaw: 210, pitch: 5, slip: 25 };
export const STATES = {
  sea: { weather: 'thunder', pose: SEA },
  underwater: { weather: 'clear', pose: poseOf('dive-floor') },
  inventory: { weather: 'clear', open: 'ui:Interface' },
  map: { weather: 'clear', open: 'uimode:map' },
  evening: { weather: 'clear', hour: 21 }, // no sun, and Masser is not up yet: the shadow samplers have no map
  moon: { weather: 'clear', hour: 1 }, // moonlight and its shadows, where the tier has them
  room: { weather: 'clear', hour: 12, room: VIEWS.arrille },
};
export const REFUSED_MAX = 0.02; // of the draws, over what the first clear sky had
const PROBE_MS = 1000, ARRIVE_S = 150;

/** The page switches and the weathers of this run. */
export function planOf(env = process.env) {
  const q = (env.S2205_QUERY ?? '').trim().replace(/^[?&]+/, '');
  const weathers = env.S2205_WEATHERS ? env.S2205_WEATHERS.split(',') : WEATHERS;
  for (const w of weathers) if (!(w in WEATHER)) throw new Error(`S2205_WEATHERS: ${w} is none of ${Object.keys(WEATHER).join(', ')}`);
  if (weathers[0] !== 'clear') throw new Error('S2205_WEATHERS starts with clear: the others are compared with it');
  const states = !env.S2205_STATES ? [] : env.S2205_STATES === 'all' ? Object.keys(STATES) : env.S2205_STATES.split(',');
  for (const n of states) if (!(n in STATES)) throw new Error(`S2205_STATES: ${n} is none of ${Object.keys(STATES).join(', ')}`);
  return { weathers, states: Object.keys(STATES).filter((n) => states.includes(n)), query: (tier) => `&tier=${tier}${q ? `&${q}` : ''}` };
}

/** The band of a picture ({ width, height, data } RGBA8): { means, steps, textured, colours }; a step: a tile's brightness against the tiles two to its left and right. Pure. */
export function bandOf(img, r = BAND) {
  const w = img.width, d = img.data, means = [], seen = new Set();
  const x0 = Math.floor(w * r.x0), x1 = Math.floor(w * r.x1), y0 = Math.floor(img.height * r.y0), y1 = Math.floor(img.height * r.y1);
  let textured = 0;
  for (let y = y0; y + TILE <= y1; y += TILE) for (let x = x0; x + TILE <= x1; x += TILE) {
    let sum = 0, square = 0;
    for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) {
      const o = ((y + j) * w + x + i) * 4, l = 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2];
      sum += l; square += l * l;
      seen.add((d[o] >> 4) << 8 | (d[o + 1] >> 4) << 4 | d[o + 2] >> 4);
    }
    const n = TILE * TILE, mean = sum / n;
    means.push(mean);
    if (Math.sqrt(Math.max(0, square / n - mean * mean)) > FLAT) textured++;
  }
  const across = Math.floor((x1 - x0) / TILE);
  const steps = means.flatMap((m, i) => (i % across > 1 && i % across < across - 2 ? [m - (means[i - 2] + means[i + 2]) / 2] : []));
  return { means, steps, textured: means.length ? textured / means.length : 0, colours: seen.size };
}

/** How two rows of numbers go together: 1 the same course, 0 none (also when one of them is flat). Pure. */
export function likeness(a, b) {
  if (a.length !== b.length || !a.length) return 0;
  const avg = (v) => v.reduce((s, x) => s + x, 0) / v.length, ma = avg(a), mb = avg(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { const p = a[i] - ma, q = b[i] - mb; ab += p * q; aa += p * p; bb += q * q; }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

const share = (g) => (g?.draws > 0 ? g.refused / g.draws : 0);
/**
 * One tier in one weather. `arrived`: the sky was there; `band`, `gl` now; `first`: { band, gl } of the first clear sky, null when
 * this is it. { verdict: 'OK' | 'FAIL' | 'NOT JUDGED', why, like }. Pure.
 */
export function judge({ weather, arrived, band, gl, first }) {
  if (!arrived) return { verdict: 'NOT JUDGED', why: ['the weather never came'], like: null };
  const why = [], least = THICK.includes(weather) ? LEAST_THICK : LEAST;
  const like = first ? likeness(first.band.steps, band.steps) : null;
  if (band.textured < least.textured) why.push(`${Math.round(band.textured * 100)} % of the land's place is textured, ${Math.round(least.textured * 100)} at least`);
  if (like !== null && like < least.like) why.push(`it is not the picture of the clear sky (${like.toFixed(2)}, ${least.like} at least)`);
  if (!(gl?.draws > 0)) why.push('no draw call was seen');
  else if (share(gl) - share(first?.gl) > REFUSED_MAX) why.push(`the browser refused ${gl.refused} of ${gl.draws} draws (${Object.keys(gl.codes).join(' ')})`);
  return { verdict: why.length ? 'FAIL' : 'OK', why, like };
}

/** The draws alone, in a state whose picture is not the street's. Pure. */
export function judgeDraws(gl, first) {
  if (!(gl?.draws > 0)) return { verdict: 'FAIL', why: ['no draw call was seen'] };
  const over = share(gl) - share(first?.gl) > REFUSED_MAX;
  return { verdict: over ? 'FAIL' : 'OK', why: over ? [`the browser refused ${gl.refused} of ${gl.draws} draws (${Object.keys(gl.codes).join(' ')})`] : [] };
}

/** In the page, before its own scripts: while window.__omwDraws.on is set, every draw is followed by getError(). */
export function drawProbe() {
  const P = window.WebGL2RenderingContext && WebGL2RenderingContext.prototype;
  if (!P) return;
  const s = window.__omwDraws = { on: false, draws: 0, refused: 0, codes: {}, fogs: {} };
  const fogOf = (gl) => {
    const p = gl.getParameter(gl.CURRENT_PROGRAM), at = p && gl.getUniformLocation(p, 'osg_Fog_end');
    if (!at) return;
    const get = (n) => { const l = gl.getUniformLocation(p, n); return l === null ? null : gl.getUniform(p, l); };
    const colour = get('osg_Fog_color');
    const k = JSON.stringify([get('osg_Fog_start'), gl.getUniform(p, at), colour && Array.from(colour, (v) => Math.round(v * 100) / 100)]);
    s.fogs[k] = (s.fogs[k] || 0) + 1;
  };
  for (const name of ['drawElements', 'drawArrays', 'drawRangeElements', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const draw = P[name];
    P[name] = function (...a) {
      if (!s.on) return draw.apply(this, a);
      for (let i = 0; i < 8 && this.getError(); i++); // what an earlier call left
      draw.apply(this, a);
      const e = this.getError();
      s.draws++;
      if (e) { s.refused++; const k = '0x' + e.toString(16); s.codes[k] = (s.codes[k] || 0) + 1; }
      if (s.draws <= 400) fogOf(this);
    };
  }
}

async function drawsOf(ctx, c) {
  await c.eval('(function(){var s=window.__omwDraws;if(s){s.draws=0;s.refused=0;s.codes={};s.fogs={};s.on=true;}})()');
  await ctx.sleep(PROBE_MS);
  return JSON.parse(await c.eval('(function(){var s=window.__omwDraws;if(!s)return "null";s.on=false;return JSON.stringify(s);})()'));
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const out = join(ROOT, 'wasm-build', 'harness-out', 's2205'), plan = planOf(), failures = [], lines = [];
  mkdirSync(out, { recursive: true });
  const clients = await Promise.all(TIERS.map(async (tier) => {
    const c = await bootClient(ctx, RENDERER, `weather-${tier}`, plan.query(tier), { newDocScript: `(${drawProbe})()` });
    const is = await c.eval('String((window.__omwTier||{}).tier||"")');
    assert.equal(is, tier, `${c.name}: asked for tier ${tier}`);
    const clock = await pinHour(ctx, c, 12);
    if (clock.problem) failures.push(`${tier}: ${clock.problem}`);
    await setupCamera(ctx, c);
    const pin = await pinViewDistance(ctx, c, { to: 'max' });
    if (!pin.ok) ctx.log(`  ${c.name}: ${pin.problem}`);
    await reachPose(ctx, c, SPOTS[tier]);
    return { tier, c, first: null };
  }));
  for (const [n, weather] of plan.weathers.entries()) {
    const force = (c) => forceWeather(ctx, c, REGIONS.slice(0, 1), WEATHER[weather]);
    await Promise.all(clients.map(async (k) => {
      const { tier, c } = k, what = `${tier} ${n + 1} ${weather}`;
      try {
        await force(c);
        const sky = await awaitSky(ctx, c, WEATHER[weather], { timeoutS: ARRIVE_S, reforce: () => force(c) });
        await reachPose(ctx, c, SPOTS[tier], { snap: false });
        await ctx.sleep(3000); // the particles and what the turn brought in
        const png = join(out, `${tier}-${n + 1}-${weather}.png`);
        await c.screenshot(png);
        const band = bandOf(decodePng(readFileSync(png))), gl = await drawsOf(ctx, c);
        const v = judge({ weather, arrived: sky.arrived, band, gl, first: k.first });
        if (!k.first) k.first = { band, gl };
        const line = `${v.verdict} ${what}: textured ${band.textured.toFixed(2)}, like clear ${v.like === null ? '-' : v.like.toFixed(2)}, colours ${band.colours}, `
          + `draws refused ${gl?.refused ?? '?'} of ${gl?.draws ?? '?'} ${JSON.stringify(gl?.codes ?? {})}${v.why.length ? `: ${v.why.join('; ')}` : ''}`;
        lines.push(line);
        ctx.log(`S2205 ${line}`);
        ctx.log(`  ${what}: sky ${JSON.stringify(sky.sky ?? null)} after ${sky.waitedS} s; ${c.renderer?.tag}; fog [start, end, colour] x programs' draws ${JSON.stringify(gl?.fogs ?? {}).slice(0, 600)}`);
        if (v.verdict !== 'OK') failures.push(line);
      } catch (e) { failures.push(`FAIL ${what}: ${errMsg(e)}`); ctx.log(`S2205 FAIL ${what}: ${errMsg(e)}`); }
    }));
  }
  for (const name of plan.states) {
    const st = STATES[name];
    await Promise.all(clients.map(async (k) => {
      const { tier, c } = k, what = `${tier} ${name}`;
      try {
        const force = () => forceWeather(ctx, c, REGIONS.slice(0, 1), WEATHER[st.weather]);
        await force();
        const sky = await awaitSky(ctx, c, WEATHER[st.weather], { timeoutS: ARRIVE_S, reforce: force });
        if (!sky.arrived) throw new Error('the weather never came');
        if (st.hour !== undefined) { const clock = await pinHour(ctx, c, st.hour); if (clock.problem) throw new Error(clock.problem); }
        if (st.room) { await enterDoor(ctx, c, st.room.interior); await ctx.sleep(3000); await c.cmd(faceCommand(await poseNow(c), st.room.yaw, st.room.pitch)); } // both come in by one door: turned, not placed
        else await reachPose(ctx, c, st.pose ? { ...st.pose, x: st.pose.x + 300 * TIERS.indexOf(tier) } : SPOTS[tier]);
        if (st.open) { await c.cmd(st.open); await c.waitFor('String(window.omw.state.uiMode||"none") === "Interface"', 15_000, `${name} is open`); }
        await ctx.sleep(3000);
        await c.screenshot(join(out, `${tier}-${name}.png`));
        const gl = await drawsOf(ctx, c), v = judgeDraws(gl, k.first);
        const line = `${v.verdict} ${what}: draws refused ${gl?.refused ?? '?'} of ${gl?.draws ?? '?'} ${JSON.stringify(gl?.codes ?? {})}${v.why.length ? `: ${v.why.join('; ')}` : ''}`;
        lines.push(line);
        ctx.log(`S2205 ${line}`);
        if (v.verdict !== 'OK') failures.push(line);
      } catch (e) { failures.push(`FAIL ${what}: ${errMsg(e)}`); ctx.log(`S2205 FAIL ${what}: ${errMsg(e)}`); }
      if (st.open) { await c.cmd(name === 'map' ? 'uimode:off' : 'svc:close:Interface').catch(() => {}); await c.cmd('bot:close').catch(() => {}); await ctx.sleep(1000); }
    }));
  }
  for (const { tier, c } of clients) {
    const said = new Map();
    for (const l of c.logMatches(/GL_INVALID|INVALID_OPERATION|GL ERROR|\[\.WebGL/i)) { const t = l.replace(/0x[0-9a-f]{6,}/g, '0x..').slice(0, 220); said.set(t, (said.get(t) ?? 0) + 1); }
    ctx.log(`  ${tier}: the console's GL lines: ${said.size ? [...said].map(([t, k]) => `${t} (x${k})`).join(' | ') : 'none'}`);
  }
  ctx.log(`S2205 SUMMARY (${plan.query('*')})\n  ${lines.sort().join('\n  ')}`);
  if (failures.length) assert.fail(failures.join('\n'));
  ctx.log(`PASS: the world is drawn in every weather on WebGL2${plan.states.length ? `, and no draw is refused in ${plan.states.join(', ')}` : ''}`);
}
