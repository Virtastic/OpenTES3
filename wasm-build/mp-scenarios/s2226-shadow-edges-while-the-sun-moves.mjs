// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2226 (OT3-1065, asked for by the graphics notes): DO SHADOW EDGES SHIVER WHILE THE PLAYER STANDS STILL AND THE SUN MOVES? Every other
// shadow scenario (s993, s1002, s2005, s2009) freezes the clock, so none could show it. A measurement, not a gate: it SKIPS unless
// MEASURE_ON=1, and it fails only when it could not measure.
//   One player in Seyda Neen, clear sky, first person, s993's `ground` pose: shadow edges of the houses on the ground a few metres off.
//   noon     SHOTS pictures of the ground, one after the other, at about 13:00 with the clock running (scale 30, as live). A number only:
//            so near noon the light's axes turn so fast that an edge still steps once or twice a second with finding 2162 mended;
//   run      the same at about 16:00: this is the one that is read. Before 2162 about 1 % is expected, after it nothing (drawn, not seen);
//   frozen   the same with the clock stopped by a script line (set timescale to 0). The page takes the server's clock again after
//            some 2 s, so there may be no control, and the line says so: then the run before the mend and the one after it are compared.
// READ: a pixel SHIVERS when it goes lighter and darker again at least TURNS times in one series: a shadow that wanders over it, or a
// person who walks past, turns it at most once or twice. RESULT names the share of the ground that shivers, running and frozen.
// AND (2026-12-23, after the first run) THE EDGE ITSELF: on 65b8c54f the share was 0.00 % although the edge stepped back 4 to 5 pixels, time and again: at 16:00
// this ground is dark and sun against shadow only 7 to 11 steps of 255, under STEP_MIN; and with a smaller step the creek counts. So the place of the
// house's shadow edge on the dry bank is followed on eight rows. A fault is a step of BACK pixels against its own way in the same picture on two rows or more
// (a25c730b22ff648a3 counted all eight on 65b8c54f: up to 5 px, in the same pictures, while the ground beside it stood still). This is what RESULT goes by.
// Out: harness-out/s2226/<series>-NN.png, <series>-map.png (white: the pixels that shiver), index.json.
// RETAIL DATA + managed peer + TEST_HOOKS. S2226_TIER (default high). About 5 minutes, a guess. Unrun at commit time.
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s2226 ... bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from '../image-diff.mjs';
import { REGIONS, WEATHER, poseCheck, poseOf, restHoursTo } from '../look-ab.mjs';
import { GROUND_MASK } from '../shadow-swim.mjs';
import { forceWeather, poseNow, reachPose, settleScene, setupCamera } from './_fixedpose.mjs';
import { measuring } from './_measure.mjs';
import { runLine } from './_trib.mjs';
import { awaitSky } from './_webgpuab.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url)))), OUT = join(ROOT, 'wasm-build', 'harness-out', 's2226');
const TIER = process.env.S2226_TIER || 'high';
export const windowSize = '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const serverRules = '\n[rules]\nrestSky = "personal"\n[time]\nscale = 30\n';
export const SHOTS = 16, NOON = 13, HOUR = 16, VIEW = 'ground';
/** Brightness steps under STEP_MIN of 255 are noise; TURNS changes of direction in one series are a shiver. */
export const STEP_MIN = 10, TURNS = 3;
/** Shivering is seen when this share of the ground does it, and MORE times what the frozen clock shows. */
export const SEEN = 0.001, MORE = 3;

/** Where the shadow edge lies near 16:00, in the clip: rows on the dry bank, and the columns it walks through. */
export const EDGE = { rows: [10, 20, 30, 40, 50, 60, 70, 80], x0: 1050, x1: 1178 }, BACK = 2;
/** The place of the strongest fall from light (left) to dark (right) on each row, picture by picture: { rows: [[x, ...], ...], step, back }. `step`: the least
 *  light against dark, `back`: the furthest step against the way the edge goes that two rows (or the only one) make in the same picture. Pure. */
export function edgeWalk(images, { rows, x0, x1 } = EDGE) {
  const K = 6, lum = ({ width, data }, x, y) => { const i = (y * width + x) * 4; return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; };
  let step = Infinity;
  const out = rows.map((y) => {
    const xs = images.map((im) => {
      const v = []; for (let x = x0; x < x1; x++) v.push((lum(im, x, y - 1) + lum(im, x, y) + lum(im, x, y + 1)) / 3);
      let at = K, best = -Infinity;
      for (let i = K; i <= v.length - K; i++) {
        let d = 0; for (let k = 0; k < K; k++) d += v[i - 1 - k] - v[i + k];
        if (d > best) { best = d; at = i; }
      }
      step = Math.min(step, best / K);
      return x0 + at;
    });
    return xs;
  });
  const way = Math.sign(out.reduce((n, xs) => n + xs.at(-1) - xs[0], 0)) || 1;
  let back = 0;
  for (let k = 1; k < images.length; k++) back = Math.max(back, out.map((xs) => (xs[k - 1] - xs[k]) * way).sort((a, b) => b - a)[Math.min(1, out.length - 1)]);
  return { rows: out, step: Math.round(step * 10) / 10, back };
}
/** Under 4 steps of 255 there is no edge to follow. */
export const edgeSaid = (e) => (e.step < 4 ? `EDGE NOT JUDGED: light and shadow differ by ${e.step} of 255 only`
  : `EDGE ${e.back >= BACK ? 'SHIVERS' : 'does not shiver'}: it steps back ${e.back} px at most in one picture (${BACK} or more on two rows is the fault), light against shadow ${e.step} of 255`);

/** `images`: decoded pictures of one size. { share, n, map }: the pixels whose brightness turned at least TURNS times. Pure. */
export function shiver(images, { step = STEP_MIN, turns = TURNS } = {}) {
  const { width, height } = images[0], n = width * height, map = Buffer.alloc(n * 4), lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  let hit = 0;
  for (let p = 0; p < n; p++) {
    let at = lum(images[0].data, p * 4), dir = 0, count = 0; // `at` follows the last step that counted
    for (let k = 1; k < images.length; k++) {
      const l = lum(images[k].data, p * 4), d = l - at;
      if (Math.abs(d) < step) continue;
      if (dir && Math.sign(d) !== dir) count++;
      dir = Math.sign(d); at = l;
    }
    const on = count >= turns;
    if (on) hit++;
    map.fill(on ? 255 : 0, p * 4, p * 4 + 3); map[p * 4 + 3] = 255;
  }
  return { share: hit / n, n, map: { width, height, data: map } };
}
/** The reading. `frozen` null: the clock could not be stopped. Pure. */
export function reading(run, frozen) {
  const pc = (x) => `${(x * 100).toFixed(2)} %`;
  if (frozen === null) return `${run >= SEEN ? 'SHIVERS' : 'does not shiver'}: ${pc(run)} of the ground with the sun moving; NO CONTROL, the clock could not be stopped`;
  return `${run >= SEEN && run > frozen * MORE ? 'SHIVERS' : 'does not shiver more than with the clock stopped'}: ${pc(run)} of the ground with the sun moving, ${pc(frozen)} with the clock stopped`;
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const c = await ctx.launchClient('s2226', `&tier=${TIER}`, { retail: true, joinTimeoutMs: 420_000 });
  const hour = async () => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').gameHour);
  /** Hours the clock gains in `ms`. */
  const gains = async (ms) => { const h = await hour(); await ctx.sleep(ms); return ((await hour()) - h + 24) % 24; };
  await c.dismissTour();
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled');
  await c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'the restore hold lapsed').catch(() => {});
  const clear = () => forceWeather(ctx, c, REGIONS.slice(0, 1), WEATHER.clear);
  await clear();
  const sky = await awaitSky(ctx, c, WEATHER.clear, { reforce: clear });
  assert.ok(sky.arrived, `clear weather did not come in ${sky.waitedS} s`);
  await setupCamera(ctx, c);
  const want = poseOf(VIEW);
  await reachPose(ctx, c, want, {});
  await settleScene(ctx, c, { minS: 10 });
  const w = 1280, h = 720, clip = { x: Math.round(GROUND_MASK.x0 * w), y: Math.round(GROUND_MASK.y0 * h), scale: 1 };
  clip.width = Math.round(GROUND_MASK.x1 * w) - clip.x; clip.height = Math.round(GROUND_MASK.y1 * h) - clip.y;
  const series = async (name) => {
    const before = await poseNow(c), h0 = await hour(), t0 = Date.now(), shots = [];
    for (let i = 0; i < SHOTS; i++) shots.push(Buffer.from((await c.cdp('Page.captureScreenshot', { format: 'png', clip })).data, 'base64'));
    const ms = Date.now() - t0, h1 = await hour(), held = poseCheck(want, await poseNow(c));
    assert.ok(held.ok && poseCheck(want, before).ok, `${name}: the player did not stand still at the pose`);
    shots.forEach((b, i) => writeFileSync(join(OUT, `${name}-${String(i).padStart(2, '0')}.png`), b));
    const pics = shots.map((b) => decodePng(b)), { share, map } = shiver(pics), edge = name === 'noon' ? null : edgeWalk(pics);
    writeFileSync(join(OUT, `${name}-map.png`), encodePng(map));
    ctx.log(`${name}: ${SHOTS} pictures in ${ms} ms, hour ${h0} to ${h1}, ${(share * 100).toFixed(3)} % of the ground shivers`);
    if (edge) ctx.log(`${name}: ${edgeSaid(edge)}; ${edge.rows.map((x, i) => `row ${EDGE.rows[i]}: ${x.join(' ')}`).join('; ')}`);
    return { edge, share, ms, h0, h1 };
  };
  /** Rests until about `to`; half an hour goes by in every minute, so this comes last before a series. */
  const until = async (to) => {
    const n = restHoursTo(await hour(), to);
    if (n > 0) { await c.cmd(`rest:${n}`); await ctx.sleep(12_000); }
    await reachPose(ctx, c, want, {});
    await settleScene(ctx, c, { minS: 6, capS: 30 });
    const at = await hour();
    assert.ok(Math.abs(at - to) < 1.5, `it is ${at} o'clock and not about ${to}`);
  };
  assert.ok(await gains(5_000) > 0.01, 'the clock does not run: nothing to measure');
  const noon = await until(NOON).then(() => series('noon')).catch((e) => { ctx.log(`noon: not measured: ${String(e?.message ?? e).split('\n')[0].slice(0, 200)}`); return null; });
  await until(HOUR);
  const running = await series('run');
  await runLine(ctx, c, 'fargoth', 'set timescale to 0');
  await ctx.sleep(3_000);
  const stopped = await gains(6_000) < 0.002;
  const frozen = stopped ? await series('frozen') : null;
  const said = reading(running.share, frozen?.share ?? null);
  writeFileSync(join(OUT, 'index.json'), `${JSON.stringify({ measure: 's2226', tier: TIER, noon, running, frozen, said }, null, 2)}\n`);
  ctx.log(`RESULT ${TIER}: ${edgeSaid(running.edge)}; the ground: ${said}; near noon ${noon ? `${(noon.share * 100).toFixed(2)} %` : 'not measured'}`);
}
