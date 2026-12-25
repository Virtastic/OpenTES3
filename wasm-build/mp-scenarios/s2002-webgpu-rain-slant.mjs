// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2002 (OT3-2056): RAIN LEANS WITH THE WIND ON WEBGPU AS ON WEBGL2. skyutil.cpp RainShooter turns each drop about
// its x axis by atan(wind / 50): about 3 degrees in rain, 5 in a thunderstorm. The WebGPU bridge passed the z angle
// only, so the drops moved sideways and were drawn as vertical lines.
//
// One retail client per renderer on the same engine, Seyda Neen, the street pose of s990 (look-ab.mjs 'street'),
// Thunderstorm forced. At four headings (the lean lies in one plane: it shows where the view is across it) PAIRS
// screenshots are taken in pairs, and the lines that moved between the two of a pair are measured (streakSlant, on the
// upper half of the picture, where no wave or grass moves).
// FAILS when WebGL2's largest lean over the headings is >= SEEN degrees and WebGPU's there is under half of it or
// leans the other way, or when WebGPU logs "[gpu] particle x/y rotation not reproduced". A WebGL2 lean under SEEN is
// a NOTE (the wind died down: run it again). Out: wasm-build/harness-out/s2002/.
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s2002 ... bash ci/jenkins/run-harness.sh
// WRITTEN, NOT RUN (2026-12-22): the pure half is server/test/webgpu-oncescenarios.test.ts.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../image-diff.mjs';
import { REGIONS, SERVER_RULES, WEATHER, poseOf } from '../look-ab.mjs';
import { RENDERERS, acceptSkip, atPose, bootClient, faultLines, sameWorld } from './_abrun.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 's2002');
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const serverRules = SERVER_RULES;
export const windowSize = '1280,720';
export const HEADINGS = [0, 90, 180, 270];
export const PAIRS = 6;
export const SEEN = 3; // of 5: half of a smaller lean is inside the measurement's own spread

/**
 * How far the lines that are in only one of two pictures lean from upright, in degrees (positive: the top to the
 * right), and how clearly they are lines (0 none .. 1): the sideways shift at which the picture's difference LAG rows
 * further down matches itself best. Pictures: { width, height, data } (RGBA8). Pure.
 */
export function streakSlant(a, b, { bottom = 0.5, lag = 16, reach = 6 } = {}) {
  const w = a.width, h = Math.floor(a.height * bottom), d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    d[i] = Math.abs((a.data[p] - b.data[p]) * 0.3 + (a.data[p + 1] - b.data[p + 1]) * 0.59 + (a.data[p + 2] - b.data[p + 2]) * 0.11);
  }
  const match = [];
  for (let dx = -reach; dx <= reach; dx++) {
    let sum = 0;
    for (let y = 0; y + lag < h; y++) for (let x = reach; x < w - reach; x++) sum += d[y * w + x] * d[(y + lag) * w + x + dx];
    match.push(sum);
  }
  const m = match.indexOf(Math.max(...match)), top = match[m];
  if (!(top > 0)) return { slant: 0, clear: 0 };
  // Between the pixels: the parabola through the best shift and its neighbours.
  const l = match[m - 1] ?? top, r = match[m + 1] ?? top, bend = l - 2 * top + r;
  const shift = m - reach + (bend < 0 ? (0.5 * (l - r)) / bend : 0);
  return { slant: (-Math.atan2(shift, lag) * 180) / Math.PI, clear: 1 - Math.min(...match) / top };
}

/** The verdict over the headings: gl and gpu are [{ slant }] in the same order. Pure. */
export function rainVerdict(gl, gpu) {
  const i = gl.reduce((m, s, k) => (Math.abs(s.slant) > Math.abs(gl[m].slant) ? k : m), 0);
  const want = gl[i].slant, got = gpu[i].slant;
  if (Math.abs(want) < SEEN) return { judged: false, i, want, got, pass: true };
  return { judged: true, i, want, got, pass: got * Math.sign(want) >= Math.abs(want) / 2 };
}

export default async function run(ctx) {
  const why = acceptSkip(ctx);
  if (why) { ctx.log(`SKIP: ${why}`); return; }
  mkdirSync(OUT, { recursive: true });
  const failures = [], leans = {};
  const street = poseOf('street');
  for (const renderer of RENDERERS) {
    const c = await bootClient(ctx, renderer, `rain-${renderer}`);
    failures.push(...await sameWorld(ctx, c, { hour: 12, regions: REGIONS.slice(0, 1), weather: WEATHER.thunder }));
    leans[renderer] = [];
    for (const yaw of HEADINGS) {
      await atPose(ctx, c, { ...street, yaw, pitch: -10 });
      let sum = 0, clear = 0;
      for (let k = 0; k < PAIRS; k++) {
        const shots = [];
        for (const half of ['a', 'b']) {
          const path = join(OUT, `${renderer}-${yaw}-${k}${half}.png`);
          await c.screenshot(path);
          shots.push(decodePng(readFileSync(path)));
        }
        const s = streakSlant(shots[0], shots[1]);
        sum += s.slant * s.clear; clear += s.clear;
      }
      const lean = { yaw, slant: clear > 0 ? sum / clear : 0, clear: clear / PAIRS };
      leans[renderer].push(lean);
      ctx.log(`RAIN ${renderer} heading ${yaw}: lean ${lean.slant.toFixed(1)} degrees (lines ${lean.clear.toFixed(2)})`);
    }
    if (renderer === 'webgpu') {
      failures.push(...faultLines(c));
      if (c.logMatches(/particle x\/y rotation not reproduced/).length) failures.push('WebGPU still draws particles without their x and y angles');
    }
    c.close();
  }
  const v = rainVerdict(leans.webgl2, leans.webgpu);
  ctx.log(`${v.judged ? '' : `NOTE: WebGL2 leans under ${SEEN} degrees at every heading, not judged. `}heading ${HEADINGS[v.i]}: WebGL2 ${v.want.toFixed(1)}, WebGPU ${v.got.toFixed(1)} degrees`);
  if (!v.pass) failures.push(`rain leans ${v.got.toFixed(1)} degrees on WebGPU and ${v.want.toFixed(1)} on WebGL2 at heading ${HEADINGS[v.i]}`);
  if (failures.length) assert.fail(failures.join('\n'));
  ctx.log('PASS: rain leans the same way on both renderers');
}
