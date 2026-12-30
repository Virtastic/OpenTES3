// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1337, OT3-1342: chimney smoke and the steam of the fumaroles bend with the wind and spread as they rise ([Shaders]
// web plume wind, ?plumewind=1). Before, they rose plumb through an ash storm and every puff shrank to nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { srcMatch } from './srcassert';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const hostTest = join(root, 'wasm-build', 'plumewind-hosttest', 'test.cpp');
const engine = existsSync(join(root, 'openmw', 'components')) && existsSync(hostTest) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(root, 'openmw', ...p), 'utf8');

/** The retail numbers (docs/graphics-overhaul/archive/smoke-steam-plumes-lit-wind-distance.md): speed up, gravity up, size, life. */
const PLUMES = { chimney: [104, 50, 45, 2], small: [67, 67, 32, 2], steam: [206, 52, 75, 1.45] } as const;
/** Weather_*_Wind_Speed. */
const WIND = { clear: 0.1, thunderstorm: 0.5, ashstorm: 0.8, blizzard: 0.9 };

const compile = (dir: string): string | null => {
  const exe = join(dir, 't');
  const cc = spawnSync('g++', ['-std=c++20', '-O1', '-Wall', '-I', join(root, 'openmw'), hostTest, '-o', exe], { encoding: 'utf8' });
  if (cc.error) return null;
  assert.equal(cc.status, 0, cc.stderr.slice(0, 800));
  return exe;
};
interface Plume { height: number; x: number; y: number; halfX: number; halfY: number; sizeHalf: number; sizeEnd: number }
function run(cases: (readonly number[])[]): Plume[] | null {
  const dir = mkdtempSync(join(tmpdir(), 'plumewind-'));
  try {
    const exe = compile(dir);
    if (!exe) return null;
    const r = spawnSync(exe, { input: cases.map((c) => c.join(' ')).join('\n') + '\n', encoding: 'utf8' });
    assert.equal(r.status, 0);
    return r.stdout.trim().split('\n').map((l) => {
      const [height, x, y, halfX, halfY, sizeHalf, sizeEnd] = l.split(' ').map(Number) as [number, number, number, number, number, number, number];
      return { height, x, y, halfX, halfY, sizeHalf, sizeEnd };
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** Births spread over a minute, so no one gust decides. */
const TIMES = [0, 3.1, 7.7, 12.4, 19.9, 28.3, 36.6, 47.2, 55.5];

test('a clear day leans it a little, an ashstorm lays it over, always downwind', engine, (t) => {
  for (const [name, p] of Object.entries(PLUMES)) {
    const at = (w: number) => run(TIMES.map((s) => [...p, 0, w, s]));
    const clear = at(WIND.clear), ash = at(WIND.ashstorm), bliz = at(WIND.blizzard);
    if (!clear || !ash || !bliz) return t.skip('no host compiler');
    const mean = (v: Plume[], f: (q: Plume) => number) => v.reduce((s, q) => s + f(q), 0) / v.length;
    const lean = (v: Plume[]) => mean(v, (q) => q.y / q.height);
    assert.ok(lean(clear) > 0.03 && lean(clear) < 0.25, `${name}, clear: ${lean(clear)}`);
    assert.ok(lean(ash) > 0.45 && lean(ash) < 1.6, `${name}, ashstorm: ${lean(ash)}`);
    assert.ok(lean(bliz) > lean(ash), name);
    for (const q of ash) assert.ok(q.y > 0.35 * q.height && Math.abs(q.x) < 0.35 * q.y, `${name}: downwind, not across: ${JSON.stringify(q)}`);
    // It leaves the chimney straight and bends as it climbs: under a third of its way at half its life.
    for (const q of ash) assert.ok(q.halfY < 0.34 * q.y, `${name}: bent, not tilted: ${JSON.stringify(q)}`);
    for (const q of clear) assert.ok(Math.hypot(q.x, q.y) < 0.4 * q.height, `${name}: on a still day it goes up: ${JSON.stringify(q)}`);
  }
});

test('in every one of the ten weathers smoke leans the way of what flies in it: rain south, blizzard and clouds north, ash away from Red Mountain', engine, (t) => {
  const cfg = read('files', 'openmw.cfg');
  const num = (w: string, k: string): number => Number(new RegExp(`^fallback=Weather_${w}_${k},(.+)$`, 'm').exec(cfg)?.[1] ?? 0);
  const south = [0, -1], north = [0, 1], out = [0.6, -0.8]; // out: from Red Mountain to a player south-east of it
  const flies: Record<string, number[]> = { Clear: north, Cloudy: north, Foggy: north, Overcast: north, Rain: south, Thunderstorm: south, Ashstorm: out, Blight: out, Snow: north, Blizzard: north };
  const names = Object.keys(flies), strength = names.map((w) => num(w, 'Wind_Speed'));
  assert.deepEqual(names.filter((w) => num(w, 'Using_Precip') === 1 && num(w, 'Rain_Diameter') > 0), ['Rain', 'Thunderstorm']);
  const dir = mkdtempSync(join(tmpdir(), 'plumewind-'));
  try {
    const exe = compile(dir);
    if (!exe) return t.skip('no host compiler');
    const lines = names.map((w, i) => [flies[w] === south ? 1 : 0, strength[i]!, 8 * strength[i]!, ...(flies[w] === out ? out : north)].join(' '));
    const r = spawnSync(exe, ['wind'], { input: lines.join('\n') + '\n', encoding: 'utf8' });
    const wind = r.stdout.trim().split('\n').map((l) => l.split(' ').map(Number));
    assert.equal(wind.length, 10);
    const plumes = run(wind.flatMap((w) => TIMES.map((s) => [...PLUMES.chimney, w[1]!, w[2]!, s])))!;
    names.forEach((w, i) => {
      const [drift, x, y] = wind[i] as [number, number, number], way = flies[w]!;
      if (way === south) assert.ok(drift < -10, `${w}: the drops drift south: ${drift}`);
      for (const [got, want] of [[x, way[0]! * strength[i]!], [y, way[1]! * strength[i]!]] as const) assert.ok(Math.abs(got - want) < 0.002, `${w}: ${x} ${y}`);
      const mine = plumes.slice(i * TIMES.length, (i + 1) * TIMES.length);
      const lean = mine.reduce((sum, q) => sum + q.x * way[0]! + q.y * way[1]!, 0) / mine.length;
      if (strength[i]! > 0) assert.ok(lean > 5, `${w}: smoke goes along: ${lean}`);
      else assert.ok(Math.abs(lean) < 40, `${w}: no wind, no lean: ${lean}`); // fog and snow, which falls straight down
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('still air: a slow curl, no ruler; and the same after a week of play', engine, (t) => {
  const out = run([...TIMES, 604800.5].map((s) => [...PLUMES.chimney, 0, 0, s]));
  if (!out) return t.skip('no host compiler');
  const drift = out.map((q) => Math.hypot(q.x, q.y));
  assert.ok(Math.max(...drift) > 8 && Math.max(...drift) < 60, `${drift}`);
});

test('every puff spreads to twice its size and never shrinks', engine, (t) => {
  const out = run([[...PLUMES.chimney, 0, 0, 0]]);
  if (!out) return t.skip('no host compiler');
  assert.deepEqual([out[0]!.sizeHalf, out[0]!.sizeEnd], [67.5, 90]);
});

test('the engine: this object only, outdoors only, with the wind of the weather', engine, () => {
  const cpp = read('components', 'nifosg', 'plumewind.cpp');
  srcMatch(cpp, /dynamic_cast<GrowFadeAffector\*>\(program->getOperator\(i\)\)\)\s*program->removeOperator\(i\);/, 'the original shrink goes');
  srcMatch(cpp, /mLongStep = particles && particles->getRest\(\)\.isLongStep\(\);/, 'smoke that rested unseen is as wide as its age says (OT3-1720)');
  srcMatch(cpp, /new osg::StateSet\(\*old, osg::CopyOp::SHALLOW_COPY\);\s*stateset->addUniform\(new osg::Uniform\("particleSize", PlumeMath::puffSize\(size, 1\.f, 1\.f\)\)\);/, 'the soft edge is as deep as the largest puff, on this object only');
  srcMatch(cpp, /transform3x3\(mPush, program->getWorldToLocalMatrix\(\)\)/, 'a turned house does not turn the wind');
  srcMatch(read('apps', 'openmw', 'mwrender', 'animation.cpp'), /mWebPlumeWind && SceneUtil::WebClamps::isPlume\(model\)\n\s+&& \(ptr\.getCell\(\)->isExterior\(\) \|\| ptr\.getCell\(\)->isQuasiExterior\(\)\)\)\n\s+NifOsg::windPlume\(\*mObjectRoot\);/);
  srcMatch(read('apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), /setWindSpeed\(windSpeed\);[^}]*?if \(mSky->isEnabled\(\)\)[^\n]*\n\s*NifOsg::setPlumeWind\(mSky->getLowWind\(\),/, 'every frame, where the wind is known (the draft had it in the block that a new field of view opens)');
  const sky = read('apps', 'openmw', 'mwrender', 'sky.cpp');
  srcMatch(sky, /const osg::Vec3f rain = mRainShooter \? mRainShooter->getVelocity\(\)[^;]*;\s*const LowWind::Way wind = LowWind::of\(mRainShooter\.valid\(\),/, 'the drops that fall say where it blows');
  srcMatch(sky, /float angle = LowWind::rainAngle\(mWindSpeed\);\s*mRainShooter->setVelocity\(osg::Vec3f\(0, mRainSpeed \* std::sin\(angle\),/);
  srcMatch(read('files', 'settings-default.cfg'), /\nweb plume wind = false\n/);
});
