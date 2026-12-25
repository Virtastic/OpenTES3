// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The pure halves of s2001 (what is drawn once is whole), s2002 (rain leans on WebGPU as on WebGL2), s2003 (an
// explored cell shows on the world map) and s2004 (what is behind the player shades the ground before them): a run
// costs an engine bake, so what they judge by is checked here. Skips without wasm-build/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const opts = existsSync(join(DIR, '_abrun.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
type Img = { width: number; height: number; data: Uint8Array };
type Lean = { slant: number; clear?: number };

/** Grey picture with anti-aliased lines, each leaning `deg` from upright (the top to the right). */
function rain(deg: number, seed: number): Img {
  const width = 640, height = 360, data = new Uint8Array(width * height * 4).fill(90);
  let r = seed;
  const rnd = (n: number) => (r = (r * 1103515245 + 12345) % 2147483648) / 2147483648 * n;
  for (let k = 0; k < 160; k++) {
    const x0 = rnd(width), y0 = rnd(height / 2), len = 30 + rnd(30);
    for (let s = 0; s < len; s++) {
      const y = Math.floor(y0 + s), x = x0 - s * Math.tan(deg * Math.PI / 180), i = Math.floor(x);
      if (y >= height || i < 0 || i + 1 >= width) continue;
      for (const [px, a] of [[i, 1 - (x - i)], [i + 1, x - i]] as const)
        for (let ch = 0; ch < 3; ch++) data[(y * width + px) * 4 + ch] = Math.min(255, data[(y * width + px) * 4 + ch]! + 70 * a);
    }
  }
  return { width, height, data };
}

test('s2002: the lean of the lines that moved between two pictures is measured to within a degree', opts, async () => {
  const { streakSlant, rainVerdict } = await import(join(DIR, 's2002-webgpu-rain-slant.mjs')) as {
    streakSlant: (a: Img, b: Img) => { slant: number; clear: number }; rainVerdict: (a: Lean[], b: Lean[]) => { judged: boolean; pass: boolean; i: number } };
  for (const deg of [0, 3, 5, -5]) {
    const s = streakSlant(rain(deg, 11), rain(deg, 977));
    assert.ok(Math.abs(s.slant - deg) < 1, `${deg} degrees measured as ${s.slant.toFixed(2)}`);
    assert.ok(s.clear > 0.5, `lines: ${s.clear}`);
  }
  assert.deepEqual(streakSlant(rain(3, 11), rain(3, 11)), { slant: 0, clear: 0 }); // nothing moved
  const gl = [{ slant: 0.3 }, { slant: -4.6 }, { slant: 0.1 }, { slant: 4.4 }];
  assert.deepEqual([rainVerdict(gl, gl).pass, rainVerdict(gl, gl).i], [true, 1]);
  assert.equal(rainVerdict(gl, gl.map(() => ({ slant: 0.2 }))).pass, false); // the defect: upright lines
  assert.equal(rainVerdict(gl, gl.map((s) => ({ slant: -s.slant }))).pass, false); // the wrong way
  assert.equal(rainVerdict([{ slant: 0.4 }], [{ slant: 0 }]).judged, false); // no wind: not a verdict
});

test('s2001, s2003: their probes read the lines and names the engine has', opts, async () => {
  type Stats = { dominant: number; dominantRgb: number[]; meanLum: number };
  const once = await import(join(DIR, 's2001-webgpu-drawn-once.mjs')) as { isBlack: (f: Stats | null) => string; CHAINS: string[][]; SET: [string, number][] };
  const map = await import(join(DIR, 's2003-webgpu-world-map-explored.mjs')) as { overlayProblems: (l: string[]) => string[]; DEFAULT_PROGRAM: string[] };
  assert.equal(once.isBlack({ dominant: 0.93, dominantRgb: [0, 0, 0], meanLum: 4 }) !== '', true);
  assert.equal(once.isBlack({ dominant: 0.35, dominantRgb: [0, 0, 0], meanLum: 22 }), ''); // a dark interior
  assert.equal(once.isBlack({ dominant: 0.9, dominantRgb: [170, 187, 204], meanLum: 180 }), '');

  const drawn = "[gpu] rtt pass 'GlobalMap' 18x18 colour 1 depth none clear no-colour rgba(0.00,0.00,0.00,0.00): 1 draws";
  assert.deepEqual(map.overlayProblems([drawn.replace(': 1 ', ': 0 '), drawn]), []);
  assert.equal(map.overlayProblems([drawn.replace(': 1 ', ': 0 ')]).length, 1);
  assert.equal(map.overlayProblems(["[gpu] rtt pass 'LocalMap' 256x256 colour 1: 40 draws"]).length, 1);
  assert.equal(map.overlayProblems([drawn, `[gpu] wgsl miss: ${map.DEFAULT_PROGRAM[0]}`]).length, 1);

  const bridge = readFileSync(join(ROOT, 'wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  assert.ok(bridge.includes(`"[gpu] rtt pass '%s' %s: %u draws\\n"`));
  assert.ok(bridge.includes('[gpu] post: a pass is still compiling'));
  const p = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs')) as { osgDefaultSources: () => { hash: string }[] };
  assert.deepEqual(p.osgDefaultSources().map((s) => s.hash.slice(0, 16)), map.DEFAULT_PROGRAM);
  const { TECHNIQUES } = await import(join(ROOT, 'wasm-build', 'webgpu-accept.mjs')) as { TECHNIQUES: string[] };
  for (const t of once.CHAINS.flat()) assert.ok(TECHNIQUES.includes(t), `${t} is a technique`);
  assert.equal(new Set(once.SET.map(([, slot]) => slot)).size, once.SET.length);
});

test('s2001: only the doll is compared, and a missing pair of boots is over the limit', opts, async () => {
  const m = await import(join(DIR, 's2001-webgpu-drawn-once.mjs')) as { part: (i: Img, r: object) => Img; DOLL: { x: number; y: number; w: number; h: number }; SAME: number };
  const { compareImages } = await import(join(ROOT, 'wasm-build', 'image-diff.mjs')) as { compareImages: (a: Img, b: Img) => { diffShare: number } };
  const cfg = readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8');
  for (const [k, v] of [['x', m.DOLL.x], ['y', m.DOLL.y], ['h', m.DOLL.h]]) assert.ok(cfg.includes(`\ninventory ${k} = ${v}\n`), String(k));
  const frame = (...rects: number[][]): Img => {
    const data = new Uint8Array(1280 * 720 * 4).fill(60);
    for (const [x, y, w, h] of rects as [number, number, number, number][]) for (let j = y; j < y + h; j++) data.fill(180, (j * 1280 + x) * 4, (j * 1280 + x + w) * 4);
    return { width: 1280, height: 720, data };
  };
  const diff = (a: Img, b: Img) => compareImages(m.part(a, m.DOLL), m.part(b, m.DOLL)).diffShare;
  assert.equal(diff(frame(), frame([600, 200, 200, 300])), 0); // the trader took a step
  assert.ok(diff(frame([110, 580, 40, 25]), frame()) > m.SAME); // the boots
});

test('s2003: a long room that stays clear up to the blend fails, one in the haze passes (OT3-2729)', opts, async () => {
  type Seen = { wall: number[]; floor: number[] };
  const m = await import(join(DIR, 's2003-webgpu-world-map-explored.mjs')) as { hazeProblem: (clear: Seen, slow: Seen) => string;
    PIT: { x: number }; VIEW_DISTANCE: number; SLOW_DISTANCE: number; CLEAR_DISTANCE: number };
  const clear = { wall: [40, 32, 24], floor: [37, 24, 7] };
  assert.match(m.hazeProblem(clear, { wall: [41, 33, 24], floor: [37, 24, 7] }), /as clear at a view distance of 4096/);
  assert.match(m.hazeProblem(clear, { wall: [50, 40, 30], floor: [46, 30, 9] }), /as clear/, 'the eye adapted, the wall did not change');
  assert.equal(m.hazeProblem(clear, { wall: [70, 55, 40], floor: [37, 24, 7] }), '');
  // The wall is clear at both distances with the room's own fog (5376 to 7168), and hazy at the short one with the fog brought in.
  const wall = 3500, fog = (k: number) => (wall - 5376 * k) / (1792 * k);
  assert.ok(wall < m.SLOW_DISTANCE * 0.9 && wall < 5376 && m.CLEAR_DISTANCE * 0.9 > 7168 && m.VIEW_DISTANCE * 0.9 < wall);
  assert.ok(fog((m.SLOW_DISTANCE * 0.9) / 7168) > 0.6);
});

test('s2003: a far wall that fades into the noon sky fails, one in the fog colour of its room passes', opts, async () => {
  const m = await import(join(DIR, 's2003-webgpu-world-map-explored.mjs')) as {
    meanColour: (i: Img) => number[]; wallProblem: (gl: number[], gpu: number[], floors: { webgl2: number[]; webgpu: number[] }) => string;
    PIT: { cell: string; x: number }; VIEW_DISTANCE: number;
  };
  const flat = (r: number, g: number, b: number): Img => ({ width: 4, height: 2, data: Uint8Array.from(Array.from({ length: 8 }, () => [r, g, b, 255]).flat()) });
  assert.deepEqual(m.meanColour(flat(66, 50, 34)), [66, 50, 34]);
  const even = { webgl2: [37, 24, 7], webgpu: [37, 24, 7] }, seen = { webgl2: [37, 24, 7], webgpu: [45, 30, 9] };
  assert.equal(m.wallProblem([66, 50, 34], [70, 52, 36], even), '');
  assert.equal(m.wallProblem([77, 61, 44], [99, 78, 56], seen), '', 'fa9f1157: the whole picture was brighter, the wall as brown');
  assert.match(m.wallProblem([77, 61, 44], [99, 78, 56], even), /Arena Pit/, 'the wall alone brighter');
  assert.match(m.wallProblem([66, 50, 34], [120, 150, 190], seen), /Arena Pit/);
  assert.match(m.wallProblem([66, 50, 34], [120, 150, 190], even), /Arena Pit/);
  assert.match(m.wallProblem([66, 50, 34], [0, 0, 0], even), /Arena Pit/); // a session that never saw the sky
  // The west gate (x -1848 in Morrowind.esm) lies in the fade (fog.glsl: from 0.9 of the viewing distance on).
  const wall = m.PIT.x + 1848;
  assert.ok(wall > 0.97 * m.VIEW_DISTANCE && wall <= m.VIEW_DISTANCE + 1, `${wall} units of ${m.VIEW_DISTANCE}`);
});

test('s2004: the view goes along the light, and only a darker ground that stays dark passes', opts, async () => {
  const m = await import(join(DIR, 's2004-shadow-from-behind.mjs')) as { yawAlong: (x: number, y: number) => number; shadeVerdict: (v: { lit: number; shaded: number; back: number }) => string[] };
  assert.equal(Math.round(m.yawAlong(-0.8, 0)), -90); // a morning sun in the east: look west
  assert.equal(Math.round(m.yawAlong(0, 0.7)), 0);
  assert.deepEqual(m.shadeVerdict({ lit: 100, shaded: 70, back: 71 }), []);
  assert.equal(m.shadeVerdict({ lit: 100, shaded: 99, back: 99 }).length, 1); // the defect
  assert.equal(m.shadeVerdict({ lit: 100, shaded: 70, back: 98 }).length, 1);

  // The tower's shadow covers the patch: the sun's way (weather.cpp: 6 to 20, sunDir), its height over the horizon.
  const { TOWER, TOWER_TOP, TOWER_AT, HOUR, FORCED, SPOT } = m as unknown as { TOWER: string; TOWER_TOP: number; TOWER_AT: number; HOUR: number; FORCED: string[]; SPOT: string };
  assert.match(readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp'), 'utf8'), /sunDir\(-400\.f \* orbit, 75\.f, -100\.f\)/);
  const tan = 100 / Math.hypot(400 * (1 - (2 * (HOUR - 6)) / 14), 75);
  assert.ok(TOWER_TOP / tan - TOWER_AT > 600);
  // Clear weather is forced where the view stands.
  const { SPOTS, VIEWS } = await import(join(ROOT, 'wasm-build', 'look-ab.mjs')) as { SPOTS: Record<string, { x: number; y: number }>; VIEWS: Record<string, { spot: string }> };
  const at = SPOTS[VIEWS[SPOT]!.spot]!;
  const esm = join(process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata'), 'Morrowind.esm');
  if (!existsSync(esm)) return;
  const buf = readFileSync(esm), cell = [Math.floor(at.x / 8192), Math.floor(at.y / 8192)];
  let region = '', tower = false;
  for (let o = 0; o < buf.length; o += 16 + buf.readUInt32LE(o + 4)) {
    const type = buf.toString('latin1', o, o + 4);
    if (type !== 'CELL' && type !== 'STAT') continue;
    let grid: number[] = [], rgn = '';
    for (let s = o + 16, end = s + buf.readUInt32LE(o + 4); s < end; s += 8 + buf.readUInt32LE(s + 4)) {
      const sub = buf.toString('latin1', s, s + 4), len = buf.readUInt32LE(s + 4), text = () => buf.toString('latin1', s + 8, s + 8 + len).replace(/\0+$/, '');
      if (sub === 'FRMR') break;
      if (type === 'STAT' && sub === 'NAME' && text().toLowerCase() === TOWER) tower = true;
      if (sub === 'DATA' && len === 12 && !(buf.readUInt32LE(s + 8) & 1)) grid = [buf.readInt32LE(s + 12), buf.readInt32LE(s + 16)];
      if (sub === 'RGNN') rgn = text();
    }
    if (grid[0] === cell[0] && grid[1] === cell[1]) region = rgn;
  }
  assert.ok(tower, TOWER);
  assert.ok(FORCED.includes(region), `${SPOT} is in "${region}"`);
});
