// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2003 (OT3-2081, OT3-2084): THE CELL YOU EXPLORED SHOWS ON THE WORLD MAP ON WEBGPU. The world map copies the
// minimap tile of a newly entered exterior cell with a quad that names no program, so OSG draws it with its own
// default one. The shader bake lacked that program (live: "[gpu] wgsl miss" e99c0390334dd4ab and 089591c421cc5b5a),
// and the copy was made in the tile's first frame, before all of the tile's pipelines were there.
//
// One retail client per renderer on the same engine, a new character in Seyda Neen (look-ab.mjs 'street'), the
// map window opened (uimode:map), its World button clicked until the window changes (s1011's way), a shot.
// FAILS when WebGPU logs a miss of the default program, no "[gpu] rtt pass 'GlobalMap'" line, or one with 0 draws
// only. NOT ASSERTED, for the eye: the middle of the map window (the player's cell) of both renderers is written
// side by side (cell-webgl2.png, cell-webgpu.png) with its ssim. Out: wasm-build/harness-out/s2003/.
//
// INDOORS (OT3-2145), on the same clients after the noon sky: from the east gate of the Arena Pit in Vivec to its
// west gate, 3500 units away with the view distance held at 3600. fog.glsl fades what is beyond 0.9 of the viewing distance into the
// sky's picture, which has nothing in it indoors: GL clears it to the room's fog colour, WebGPU kept the noon sky,
// so the far wall was sky blue. FAILS when the far wall's mean colour differs by more than WALL_TOL between the
// renderers, each measured against the floor of its own picture: on fa9f1157 the whole WebGPU picture was a quarter
// brighter (floor 45,30,9 against 37,24,7) and the wall with it (99,78,56 against 77,61,44), the same brown.
// That brightness is no fault to fail for: WebGL2 never gets the float scene, so it has no filmic curve and no eye adaptation
// (OT3-2730, after the release).
//
// A LONG ROOM ON A SLOW MACHINE (OT3-2729), at the same place on both renderers: the dynamic view distance goes down to 4096 on the
// low setting, and the room's fog still began at 5376: clear up to the last tenth, then a flat patch with hard edges. Now the fog
// ends where that tenth begins (3686). Judged on the far wall, 3500 away, at 8192 (clear, as before) and at 4096: it must have
// gone into the haze, by HAZE_MIN or more, measured against the floor before the player's feet. Pictures: *-pit-clear.png, *-pit-4096.png.
// The world map's clear() has the same cause and no hook: by hand, in the single-player game, a new game after
// another one must start with a world map without explored cells.
// A LOOK OF THE WORLD MAP (OT3-1520): S2003_QUERY='&smoothmap=1' S2003_OUT=s2003-smooth is the after of the plain run's
// webgl2-world.png and webgpu-world.png: no squares, a coast without steps, and does the walked cell fit the coast round it.
// The engine's line "World map drawn in N ms" says what it costs, once a start: compare the two runs. By hand, online: the
// map after a second login. The server keeps the explored cells without their soft coast (GlobalMap::getTile): does it show?
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s2003 ... bash ci/jenkins/run-harness.sh
// Run on fa9f1157 (2026-12-23): the map was right, the wall's check was not. The pure half is server/test/webgpu-oncescenarios.test.ts.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareImages, decodePng, encodePng } from '../image-diff.mjs';
import { REGIONS, SERVER_RULES, WEATHER, poseOf } from '../look-ab.mjs';
import { cropImage, mapBox, mapToggled, worldButtonPoints } from '../webgpu-accept.mjs';
import { RENDERERS, acceptSkip, atPose, bootClient, faultLines, sameWorld } from './_abrun.mjs';
import { scriptMove } from './_contract.mjs';
import { pinViewDistance } from './_fixedpose.mjs';
import { lines } from './_wgproof.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', process.env.S2003_OUT || 's2003');
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
export const serverRules = SERVER_RULES;
export const windowSize = '1280,720';
export const DEFAULT_PROGRAM = ['e99c0390334dd4ab', '089591c421cc5b5a'];

/** Vivec, Arena Pit: inside the east gate (Morrowind.esm's door target), looking at the west gate. */
export const PIT = { cell: 'Vivec, Arena Pit', x: 1751, y: 2, z: -14, yaw: 270, pitch: 0 };
export const VIEW_DISTANCE = 3600, CLEAR_DISTANCE = 8192, SLOW_DISTANCE = 4096, HAZE_MIN = 6;
export const WALL = { fx: 0.45, fy: 0.44, fw: 0.1, fh: 0.08 };
export const FLOOR = { fx: 0.3, fy: 0.8, fw: 0.4, fh: 0.15 };
export const WALL_TOL = 16;

/** The mean [r, g, b] of a picture. Pure. */
export function meanColour(img) {
  const sum = [0, 0, 0], n = img.width * img.height;
  for (let i = 0; i < n * 4; i += 4) for (let k = 0; k < 3; k++) sum[k] += img.data[i + k];
  return sum.map((v) => Math.round(v / n));
}

/** What is wrong with the far wall: '' when both renderers fade it into the same colour. `floors`: the floor of the two
 *  pictures; how much brighter WebGPU's whole picture is does not count, a wall of another colour does. Pure. */
export function wallProblem(gl, gpu, floors) {
  const sum = (c) => c[0] + c[1] + c[2], k = sum(floors.webgpu) / Math.max(1, sum(floors.webgl2));
  const off = Math.max(...gl.map((v, i) => Math.abs(v - gpu[i] / k)));
  return off > WALL_TOL ? `the far wall of the Arena Pit is rgb(${gpu}) on WebGPU and rgb(${gl}) on WebGL2 (the floor ${k.toFixed(2)} times as bright): it fades into something else than the room's fog` : '';
}

/** What is wrong with a long room at the short view distance: '' when its far wall stands in the haze. Each picture is { wall, floor }. Pure. */
export function hazeProblem(clear, slow) {
  const sum = (c) => c[0] + c[1] + c[2], k = sum(slow.floor) / Math.max(1, sum(clear.floor));
  const off = Math.max(...clear.wall.map((v, i) => Math.abs(v - slow.wall[i] / k)));
  return off < HAZE_MIN ? `the far wall of the Arena Pit is as clear at a view distance of ${SLOW_DISTANCE} as at ${CLEAR_DISTANCE} (rgb(${slow.wall}) and rgb(${clear.wall})): the room's fog does not end before the far plane's blend begins` : '';
}

/** The most draws a 'GlobalMap' pass of the client's log had, or null when it reports none. Pure. */
export function globalMapDraws(all) {
  const n = all.map((l) => /\[gpu\] rtt pass 'GlobalMap' .*: (\d+) draws/.exec(l)).filter(Boolean).map((m) => Number(m[1]));
  return n.length ? Math.max(...n) : null;
}

/** What is wrong with the world map by the client's log ([] when nothing is). Pure. */
export function overlayProblems(all) {
  const out = [], draws = globalMapDraws(all);
  if (draws === null) out.push("no \"[gpu] rtt pass 'GlobalMap'\" line: no cell was copied into the world map");
  if (draws === 0) out.push("the world map's overlay passes drew nothing");
  for (const h of DEFAULT_PROGRAM) if (all.some((l) => l.includes('wgsl miss') && l.includes(h))) out.push(`the bake lacks OSG's default program (${h})`);
  return out;
}

export default async function run(ctx) {
  const why = acceptSkip(ctx);
  if (why) { ctx.log(`SKIP: ${why}`); return; }
  mkdirSync(OUT, { recursive: true });
  const failures = [], cells = {}, walls = {}, floors = {};
  for (const renderer of RENDERERS) {
    const c = await bootClient(ctx, renderer, `map-${renderer}`, `&vd=${CLEAR_DISTANCE}${process.env.S2003_QUERY ?? ''}`);
    failures.push(...await sameWorld(ctx, c, { hour: 12, regions: REGIONS.slice(0, 1), weather: WEATHER.clear }));
    await atPose(ctx, c, poseOf('street'));
    const shot = async (name) => { const path = join(OUT, `${renderer}-${name}.png`); await c.screenshot(path); return decodePng(readFileSync(path)); };
    await c.cmd('uimode:map');
    await c.waitFor('String(window.omw.state.uiMode||"none") === "Interface"', 15_000, 'the map window is open');
    await ctx.sleep(3_000);
    const local = await shot('local'), box = mapBox(local.width, local.height);
    const guiScale = Number(await c.eval('window.omw.state.guiScale||1').catch(() => 1));
    let world = null;
    for (const p of worldButtonPoints({ w: local.width, h: local.height, guiScale })) {
      await c.clickCanvas(p.fx, p.fy);
      await ctx.sleep(1_500);
      const now = await shot('world');
      if (mapToggled(compareImages(cropImage(local, box), cropImage(now, box))).toggled) { world = now; break; }
    }
    if (!world) failures.push(`${renderer}: no click on the World button switched the map`);
    else {
      const w = Math.round(box.w / 3), h = Math.round(box.h / 3);
      cells[renderer] = cropImage(world, { x: box.x + w, y: box.y + h, w, h });
      writeFileSync(join(OUT, `cell-${renderer}.png`), encodePng(cells[renderer]));
    }
    if (renderer === 'webgpu') {
      const all = lines(c);
      ctx.log(`WORLD MAP webgpu: the overlay passes drew ${globalMapDraws(all)}`);
      failures.push(...overlayProblems(all), ...faultLines(c));
    }
    await c.cmd('uimode:off').catch(() => {});
    await ctx.sleep(1_000);

    await scriptMove(ctx, c, 'fargoth', `Player->PositionCell ${PIT.x} ${PIT.y} ${PIT.z} ${PIT.yaw} "${PIT.cell}"`, /^vivec, arena pit$/i, 'at the east gate of the Arena Pit');
    await atPose(ctx, c, PIT, { rec: 'vilyn rervam' });
    const pitAt = async (vd, name) => {
      const pin = await pinViewDistance(ctx, c, { to: vd });
      if (!pin.ok) failures.push(`${renderer}: ${pin.problem}`);
      await ctx.sleep(5_000); // the fog glides for 1.5 s, the eye adaptation a little longer
      const pit = await shot(name);
      const mean = (b) => meanColour(cropImage(pit, { x: b.fx * pit.width, y: b.fy * pit.height, w: b.fw * pit.width, h: b.fh * pit.height }));
      const seen = { wall: mean(WALL), floor: mean(FLOOR) };
      ctx.log(`INDOORS ${renderer}: the far wall is rgb(${seen.wall}), the floor rgb(${seen.floor}), viewing distance ${await c.eval('String(window.omw.state.viewDistance||"")')}`);
      return seen;
    };
    const clear = await pitAt(CLEAR_DISTANCE, 'pit-clear'), slow = await pitAt(SLOW_DISTANCE, 'pit-4096');
    const haze = hazeProblem(clear, slow);
    if (haze) failures.push(`${renderer}: ${haze}`);
    ({ wall: walls[renderer], floor: floors[renderer] } = await pitAt(VIEW_DISTANCE, 'pit'));
    c.close();
  }
  if (cells.webgl2 && cells.webgpu) {
    const cmp = compareImages(cells.webgl2, cells.webgpu);
    ctx.log(`NOTE: NOT ASSERTED: the player's part of the world map, WebGL2 against WebGPU: ssim ${cmp.ssim}, ${Math.round(cmp.diffShare * 1000) / 10}% differ (cell-webgl2.png, cell-webgpu.png)`);
  }
  const wall = walls.webgl2 && walls.webgpu ? wallProblem(walls.webgl2, walls.webgpu, floors) : 'no shot of the Arena Pit from both renderers';
  if (wall) failures.push(wall);
  if (failures.length) assert.fail(failures.join('\n'));
  ctx.log('PASS: the explored cell is copied into the world map on WebGPU, a far wall indoors fades into the fog, and a long room at a short view distance does so in time');
}
