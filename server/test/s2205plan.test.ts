// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2205 looks for the land in every weather on WebGL2 (finding 1678): its plan, its verdicts on made pictures, its probe on a made context.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { SCEN_DIR } from './esmfacts';

const NAME = 's2205-the-world-in-every-weather.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };

/** 640 x 360: a sky over whatever `land` gives (brightness at x, y). */
function picture(land: (x: number, y: number) => number) {
  const width = 640, height = 360, data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const v = y < height * 0.4 ? 200 : land(x, y);
    data.set([v, v, v, 255], (y * width + x) * 4);
  }
  return { width, height, data };
}
const houses = (x: number, y: number) => 60 + 40 * Math.sin(x / 50) + 25 * ((x * 7 + y * 13) % 5 === 0 ? 1 : 0);

test('s2205: always WebGL2, low and high, clear first and last, the weathers without a sun between; a row', opts, async () => {
  const p = await import(FILE);
  assert.equal(p.RENDERER, 'webgl2');
  assert.match(readFileSync(FILE, 'utf8'), /bootClient\(ctx, RENDERER,/);
  assert.deepEqual(p.TIERS, ['low', 'high']);
  assert.deepEqual(p.planOf({}).weathers, ['clear', 'rain', 'thunder', 'ash', 'blizzard', 'clear']);
  assert.equal(p.planOf({ S2205_QUERY: '?wxlight=0' }).query('low'), '&tier=low&wxlight=0');
  assert.throws(() => p.planOf({ S2205_WEATHERS: 'rain' }), /starts with clear/);
  assert.throws(() => p.planOf({ S2205_WEATHERS: 'clear,hail' }), /hail/);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2205-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2205 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2205: the other states only when asked for, in their own order, judged by the draws alone', opts, async () => {
  const p = await import(FILE), first = { gl: { draws: 900, refused: 0, codes: {} } };
  assert.deepEqual(p.planOf({}).states, []);
  assert.deepEqual(p.planOf({ S2205_STATES: 'all' }).states, Object.keys(p.STATES));
  assert.deepEqual(p.planOf({ S2205_STATES: 'room,sea' }).states, ['sea', 'room']);
  assert.throws(() => p.planOf({ S2205_STATES: 'cellar' }), /cellar/);
  assert.equal(p.judgeDraws({ draws: 900, refused: 0, codes: {} }, first).verdict, 'OK');
  assert.equal(p.judgeDraws({ draws: 900, refused: 40, codes: { '0x502': 40 } }, first).verdict, 'FAIL');
  assert.equal(p.judgeDraws({ draws: 0, refused: 0, codes: {} }, first).verdict, 'FAIL');
});

test('s2205: at the sea a player who slid a little on the shore is judged, one elsewhere or turned away is not', opts, async () => {
  const p = await import(FILE), { poseCheck } = await import(join(SCEN_DIR, '..', 'look-ab.mjs')), rad = (d: number): number => (d * Math.PI) / 180;
  const want = { ...p.STATES.sea.pose, x: p.STATES.sea.pose.x + 300 }; // as run() places the second player
  const at = (y: number, yaw: number) => ({ x: -14129, y, z: 384, yaw: rad(yaw), pitch: rad(5), cam: { mode: 'FirstPerson', yaw: rad(yaw), pitch: rad(5) } });
  assert.equal(poseCheck(want, at(-76837, -150)).ok, true, 'where 65b8c54f left them');
  assert.equal(poseCheck(want, at(-76850, -150)).ok, false);
  assert.equal(poseCheck(want, at(-76837, 30)).ok, false);
});

test('s2205: the two players stand apart, neither in the other\'s view', opts, async () => {
  const { SPOTS, TIERS } = await import(FILE);
  assert.deepEqual(Object.keys(SPOTS), TIERS);
  const { low, high } = SPOTS;
  assert.ok(Math.hypot(low.x - high.x, low.y - high.y) >= 100);
  for (const [me, other] of [[low, high], [high, low]]) {
    const off = (((Math.atan2(other.x - me.x, other.y - me.y) * 180) / Math.PI - me.yaw + 540) % 360) - 180;
    assert.ok(Math.abs(off) > 65, `${off} degrees off the middle of the picture`);
  }
});

test('s2205: greyer land is the world, grey or black without land is not, and a sky that never came is not judged', opts, async () => {
  const p = await import(FILE), fine = { draws: 900, refused: 0, codes: {} };
  const first = { band: p.bandOf(picture(houses)), gl: fine };
  const see = (land: (x: number, y: number) => number, o = {}) => p.judge({ weather: 'rain', arrived: true, band: p.bandOf(picture(land)), gl: fine, first, ...o }).verdict;
  assert.equal(p.judge({ weather: 'clear', arrived: true, band: first.band, gl: fine, first: null }).verdict, 'OK');
  assert.equal(see((x, y) => 90 + houses(x, y) * 0.4), 'OK', 'the same land through fog');
  assert.equal(see(() => 128), 'FAIL', 'one grey');
  assert.equal(see(() => 0), 'FAIL', 'black');
  assert.equal(see((x, y) => 90 + (houses(x, y) - 60) * 0.5 + (640 - x) / 12), 'OK', 'the same land, lit from the other side');
  for (const weather of ['ash', 'blizzard']) assert.equal(see(() => 128, { weather }), 'FAIL', weather);
  assert.equal(see((x, y) => 128 + ((x * 31 + y * 17) % 11)), 'FAIL', 'rain before a grey: textured, and not this street');
  assert.equal(see(houses, { gl: { draws: 900, refused: 700, codes: { '0x502': 700 } } }), 'FAIL', 'refused draws');
  assert.equal(see(houses, { gl: null }), 'FAIL', 'no draw seen');
  assert.equal(see(() => 128, { arrived: false }), 'NOT JUDGED');
  assert.equal(p.judge({ weather: 'clear', arrived: true, band: p.bandOf(picture(() => 128)), gl: fine, first: null }).verdict, 'FAIL', 'no land under a clear sky either');
});

test('s2205: the probe counts the draws the browser refused, only while it is on, and draws all of them', opts, async () => {
  const p = await import(FILE);
  let left = 0, drawn = 0;
  class WebGL2RenderingContext {
    CURRENT_PROGRAM = 1;
    getError() { const e = left; left = 0; return e; }
    getParameter() { return {}; }
    getUniformLocation(_: unknown, n: string) { return n; }
    getUniform(_: unknown, n: string) { return n === 'osg_Fog_color' ? [0.5, 0.5, 0.5, 1] : n === 'osg_Fog_end' ? 7000 : 100; }
    drawElements(bad: boolean) { drawn++; if (bad) left = 0x502; }
    drawArrays() { drawn++; }
    drawRangeElements() { drawn++; }
    drawElementsInstanced() { drawn++; }
    drawArraysInstanced() { drawn++; }
  }
  const window: Record<string, any> = { WebGL2RenderingContext };
  vm.runInNewContext(`(${p.drawProbe})()`, { window, WebGL2RenderingContext });
  const gl = new WebGL2RenderingContext(), s = window.__omwDraws;
  gl.drawElements(true);
  assert.equal(s.draws, 0);
  s.on = true;
  gl.drawElements(true); gl.drawElements(false); gl.drawArrays();
  assert.equal(drawn, 4);
  assert.deepEqual([s.draws, s.refused, { ...s.codes }], [3, 1, { '0x502': 1 }]);
  assert.deepEqual(Object.keys(s.fogs), ['[100,7000,[0.5,0.5,0.5,1]]']);
});
