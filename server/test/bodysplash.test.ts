// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1207 (?bodysplash=1): nothing flew up where somebody fell into the water. The rules (mwrender/bodysplash.hpp) run on the
// host against ways of a body frame by frame; who calls them is read from the source. OT3-1215 (?wakefoam=1): the foam behind a wader.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { bootPage, hasPage } from './outdoorpage';
import { tmpDir } from './tmpdirs';

const OMW = join(import.meta.dirname, '..', '..', 'openmw');
const CXX = process.env.CXX || 'g++';
const engine = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = !existsSync(OMW) ? engine : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]): string => readFileSync(join(OMW, 'apps', 'openmw', ...p), 'utf8');

function build(name: string, body: string): string {
  const dir = tmpDir('omw-bodysplash-'), src = join(dir, `${name}.cpp`), exe = join(dir, name);
  writeFileSync(src, `#include "apps/openmw/mwrender/bodysplash.hpp"\n#include <cstdio>\nusing namespace MWRender::BodySplash;\nint main() {\n${body}\n}\n`);
  const cc = spawnSync(CXX, ['-std=c++20', '-I', OMW, '-o', exe, src], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  return exe;
}
const lines = (exe: string, input = ''): number[][] =>
  spawnSync(exe, [], { encoding: 'utf8', input }).stdout.trim().split('\n').map((l) => l.split(' ').map(Number));

type Frame = [x: number, y: number, z: number, water: number, dt: number, grounded?: number];
const G = 627.2;
/** The body's place at every frame of `seconds`. */
const way = (fps: number, seconds: number, at: (t: number) => [number, number, number], water = 0): Frame[] =>
  Array.from({ length: Math.ceil(fps * seconds) }, (_, i) => [...at(i / fps), water, 1 / fps] as unknown as Frame);
/** Stands half a second at `from`, then falls, through the water to the floor 32 under it. */
const fall = (from: number) => (t: number): [number, number, number] => {
  const z = from - (G * Math.max(0, t - 0.5) ** 2) / 2;
  return [100, 200, Math.max(-32, z)];
};

test('a fall into the water is one splash; steps, slopes, a door, a swimmer and a risen tide are none', host, () => {
  const exe = build('track', 'Track t; float x, y, z, w, dt; int g; while (std::scanf("%f %f %f %f %f %d", &x, &y, &z, &w, &dt, &g) == 6) std::printf("%.2f\\n", entrySpeed(t, x, y, z, w, dt, g != 0));');
  const hits = (frames: Frame[]): number[] => lines(exe, frames.map((f) => `${f.slice(0, 5).join(' ')} ${f[5] ?? 0}`).join('\n')).map((l) => l[0]!).filter((v) => v !== 0);
  for (const fps of [15, 30, 60, 144]) {
    for (const from of [60, 120, 400]) {
      const got = hits(way(fps, 3, fall(from))), v = Math.sqrt(2 * G * from);
      assert.equal(got.length, 1, `${fps}/s from ${from}: ${got.length} splashes`);
      assert.ok(got[0]! > 0.6 * v && got[0]! < 1.15 * v, `${fps}/s from ${from}: ${got[0]}, the fall ends at ${v.toFixed(0)}`);
    }
    // Runs along a jetty 80 high and jumps off it, 60 up, or only runs off its end.
    const jetty = (up: number) => (t: number): [number, number, number] => { const s = Math.max(0, t - 0.5); return [t * 400, 0, Math.max(-32, 80 + Math.sqrt(2 * G * up) * s - (G * s * s) / 2)]; };
    for (const up of [60, 0]) assert.equal(hits(way(fps, 3, jetty(up))).length, 1, `${fps}/s: from a jetty at a run, ${up} up`);
    // The player runs down a long slope and off a rock 100 over the water: the slope does not count, the ground is known.
    const rock = way(fps, 4, (t) => [t * 400, 0, t < 2 ? 500 - t * 200 : Math.max(-32, 100 - 200 * (t - 2) - (G * (t - 2) ** 2) / 2)]).map((f, i) => [...f, i / fps < 2 ? 1 : 0] as unknown as Frame);
    assert.equal(hits(rock).length, 1, `${fps}/s: off a rock at a run`);
    const none: [string, Frame[]][] = [
      ['one step of a stair', way(fps, 2, (t) => [t * 100, 0, t < 1 ? 20 : -14])],
      ...[20, 30, 45].flatMap((deg) => [290, 550].map((pace): [string, Frame[]] => // the engine keeps the pace over the ground
        [`down a bank of ${deg} degrees at ${pace}`, way(fps, 3, (t) => [t * pace, 0, Math.max(-32, 200 - Math.max(0, t - 0.5) * pace * Math.tan((deg * Math.PI) / 180))])])),
      ['a friend put right by 60 units', way(fps, 2, (t) => [0, 0, t < 1 ? 30 : -30])],
      ['somebody who floats down on a spell', way(fps, 3, (t) => [0, 0, 100 - t * 100])],
      ['a swimmer', way(fps, 6, (t) => [t * 150, 0, -80 + 6 * Math.sin(t * 4)])],
      ['a door: from a tower to under the water', way(fps, 2, (t) => (t < 1 ? [0, 0, 3000] : [9000, 0, -40]))],
      ['the same place, far down', way(fps, 2, (t) => (t < 1 ? [0, 0, 3000] : [0, 0, -40]))],
      ['first seen under the water', way(fps, 1, () => [0, 0, -40])],
      ['the water rises', [...way(fps, 1, () => [0, 0, 10], 0), ...way(fps, 1, () => [0, 0, 10], 50)]],
      ['a fall on dry land', way(fps, 3, (t) => { const [x, y, z] = fall(300)(t); return [x, y, Math.max(5, z)]; })],
    ];
    for (const [what, frames] of none) assert.deepEqual(hits(frames), [], `${fps}/s: ${what}`);
  }
  const bank = way(10, 3, (t) => [t * 550, 0, Math.max(-32, 500 - t * 550)]).map((f) => [...f, 1] as unknown as Frame);
  assert.deepEqual(hits(bank), [], 'the player down a bank of 45 degrees at ten frames a second: 55 units a frame, but on the ground');
  const slow = way(15, 3, fall(200)), half = Math.floor(15 * 0.95);
  assert.equal(hits([...slow.slice(0, half), [...slow[half - 1]!] as unknown as Frame, ...slow.slice(half)]).length, 1, 'one frame without a step at 15 a second');
  // A menu is opened in the middle of the fall, and a friend's picture stands still for one frame.
  const f = way(60, 3, fall(200)), mid = 60 / 2 + 30;
  assert.equal(hits([...f.slice(0, mid), ...Array.from({ length: 20 }, () => [...f[mid]!.slice(0, 4), 0] as unknown as Frame), ...f.slice(mid)]).length, 1, 'paused');
  assert.equal(hits([...f.slice(0, mid), [...f[mid - 1]!] as unknown as Frame, ...f.slice(mid)]).length, 1, 'one frame without a step');
});

test('a harder fall and a wider body throw up more, within bounds; a drop is over when it is back at the water', host, () => {
  const b = lines(build('burst', 'for (float w : { 0.f, 12.f, 29.f, 200.f }) for (float s : { 160.f, 350.f, 3000.f }) { Burst b = bodyBurst(s, w); std::printf("%d %d %f %f %f\\n", b.mDrops, b.mFoam, b.mRadius, b.mUp, b.mSize); }'));
  assert.equal(b.length, 12);
  for (const [i, [drops, foam, , up]] of b.entries()) {
    assert.ok(drops! >= 8 && drops! <= 80 && foam! >= 2 && foam! <= 6, `${i}: ${drops} drops, ${foam} patches`);
    assert.ok((up! * up!) / (2 * G) < 160, `${i}: ${((up! * up!) / (2 * G)).toFixed(0)} units high`);
    if (i % 3) assert.ok(drops! >= b[i - 1]![0]! && up! >= b[i - 1]![3]!, `${i}: harder is not less`);
    if (i > 2) assert.ok(drops! >= b[i - 3]![0]!, `${i}: wider is not less`);
  }
  const d = lines(build('drop', 'const Burst b = bodyBurst(350.f, 29.f); for (int i = 0; i < 81; ++i) { const Drop d = dropOf(b, (i % 3) / 2.f, (i / 3 % 3) / 2.f, (i / 9 % 3) / 2.f, (i / 27) / 2.f); std::printf("%f %f %f %f %f %f\\n", std::hypot(d.mX, d.mY), d.mVz, std::hypot(d.mVx, d.mVy), d.mLife, d.mSize, b.mRadius); }'));
  assert.equal(d.length, 81);
  for (const [from, up, out, life, size, radius] of d) {
    assert.ok(Math.abs(up! * life! - (G * life! * life!) / 2) < 0.05, `back at the water: ${up! * life! - (G * life! * life!) / 2}`);
    assert.ok(from! <= radius! + 1e-3 && out! < up! / 2 && life! > 0.2 && life! < 1.4 && size! > 1 && size! < 13, `${from} ${up} ${out} ${life} ${size}`);
  }
  assert.deepEqual(lines(build('through', 'std::printf("%g %g %g %g\\n", through(30, -10, 0), through(-5, -20, 0), through(20, 5, 0), through(-5, 20, 0));'))[0], [0.75, -1, -1, -1]);
});

test('OT3-1215: foam behind who wades or swims, as thick at any frame rate; none behind who stands, stops, walks ashore or is moved', host, () => {
  const exe = build('wake', 'Wake w; float x, y, dt; int in; while (std::scanf("%f %f %d %f", &x, &y, &in, &dt) == 4) std::printf("%.3f\\n", foamDue(w, x, y, in != 0, dt));');
  const due = (fps: number, seconds: number, at: (t: number) => [number, boolean]): { t: number; v: number }[] =>
    lines(exe, Array.from({ length: Math.ceil(fps * seconds) }, (_, i) => { const [x, wades] = at(i / fps); return `${x} 5 ${wades ? 1 : 0} ${1 / fps}`; }).join('\n'))
      .map(([v], i) => ({ t: i / fps, v: v! })).filter((d) => d.v > 0);
  for (const fps of [15, 30, 60, 144]) {
    for (const pace of [100, 200, 400]) {
      const got = due(fps, 5, (t) => [t * pace, true]), want = (5 * pace) / Math.max(14, pace / 12);
      assert.ok(got.length > want * 0.5 && got.length <= want + 3, `${fps}/s at ${pace}: ${got.length} patches, about ${want.toFixed(0)} wanted`);
      assert.ok(got.every((d) => d.v >= 0.35 && d.v <= 1), `${fps}/s at ${pace}: strength`);
    }
    assert.equal(due(fps, 3, () => [7, true]).length, 0, `${fps}/s: stands`);
    assert.equal(due(fps, 3, (t) => [t * 40, true]).length, 0, `${fps}/s: drifts`);
    assert.equal(due(fps, 3, (t) => [t * 300, false]).length, 0, `${fps}/s: runs ashore`);
    assert.equal(due(fps, 4, (t) => [Math.min(t, 2) * 300, true]).filter((d) => d.t > 2.4).length, 0, `${fps}/s: has stopped`);
    assert.equal(due(fps, 4, (t) => [t * 300, t < 2]).filter((d) => d.t >= 2).length, 0, `${fps}/s: has come ashore`);
    assert.equal(due(fps, 2, (t) => [t < 1 ? 0 : 5000, true]).length, 0, `${fps}/s: a door`);
  }
});

test('the engine: off by default; every body by its place, arrows and bolts of friends too; nothing without a water plane', engine, () => {
  srcMatch(readFileSync(join(OMW, 'files', 'settings-default.cfg'), 'utf8'), /^web body splash = false$/m);
  const splashes = read('mwrender', 'bodysplashes.cpp'), rings = read('mwrender', 'ripplesimulation.cpp'), water = read('mwrender', 'water.cpp');
  srcMatch(readFileSync(join(OMW, 'files', 'settings-default.cfg'), 'utf8'), /^web wake foam = false$/m);
  srcMatch(splashes, /if \(!Settings::water\(\)\.mWebBodySplash && !Settings::water\(\)\.mWebWakeFoam\)\s*return nullptr;/);
  srcMatch(splashes, /return mShown && dx \* dx \+ dy \* dy <= BodySplash::kFar \* BodySplash::kFar;/);
  srcMatch(splashes, /::splash\([^)]*\)\s*\{\s*if \(!mSplash \|\| !seen\(x, y, eye\)\)\s*return;/);
  srcMatch(splashes, /::wade\([^)]*\)\s*\{\s*if \(!mWake\)\s*return;[\s\S]{0,160}strength <= 0\.f \|\| !seen\(feet\.x\(\), feet\.y\(\), eye\)\)\s*return;/);
  srcMatch(rings, /shouldEmit && currentPos\.z\(\) < getWaterHeight\(\) - 2\.f,/);
  srcMatch(splashes, /if \(!p\)\s*break;/);
  srcMatch(rings, /osg::Vec3f currentPos\(ptr\.getRefData\(\)\.getPosition\(\)\.asVec3\(\)\);[\s\S]{0,300}if \(mSplashes\)[^\n]*\s*\{[\s\S]{0,500}mSplashes->follow\(emitter\.mTrack, currentPos,[\s\S]{0,200}ptr == player && world->isOnGround\(player\),\s*world->isWalkingOnWater\(ptr\)\);/);
  srcMatch(splashes, /if \(speed > 0\.f && !onWater\)/);
  srcMatch(rings, /if \(!mSplashes \|\| std::abs\(pos\.z\(\) - getWaterHeight\(\)\) >= 20\)\s*return;/);
  srcMatch(water, /mSimulation->emitRipple\(pos\);\s*mSimulation->splashAt\(BodySplash::kArrow, pos\);/);
  srcMatch(water, /bool visible = mEnabled && mToggled;[\s\S]{0,900}mSimulation->setWaterShown\(visible\);/);
  // Before the place is overwritten, and before the branch that ends a friend's bolt.
  srcMatch(read('mwworld', 'projectilemanager.cpp'), /mRendering->boltMoved\(magicBoltState\.mNode->getPosition\(\), pos\);[^\n]*\s*magicBoltState\.mNode->setPosition\(pos\);[\s\S]{0,700}if \(magicBoltState\.mCosmetic\)/);
  srcMatch(read('CMakeLists.txt'), /ripplesimulation bodysplashes\b/);
});

test('the page writes both lines by default (the maintainer, 2026-12-27), and each goes by itself', hasPage ? {} : { skip: 'play/ is not part of the server image' }, () => {
  for (const tier of ['low', 'mid', 'high']) {
    assert.equal(bootPage(`?stream&tier=${tier}&bodysplash=0`).cfg.get('Water/web body splash'), undefined, tier);
    assert.equal(bootPage(`?stream&tier=${tier}`).cfg.get('Water/web body splash'), 'true', tier);
    assert.equal(bootPage(`?stream&tier=${tier}&wakefoam=0`).cfg.get('Water/web wake foam'), undefined, tier);
    assert.equal(bootPage(`?stream&tier=${tier}&bodysplash=0`).cfg.get('Water/web wake foam'), 'true', tier);
  }
});

const PLAN = join(import.meta.dirname, '..', '..', 'wasm-build', 'outdoor-looks.mjs');
test('its films: let fall by day and by night, and once from no higher than the water', existsSync(PLAN) ? {} : { skip: 'wasm-build/ is not part of the server image' }, async () => {
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const m: any = await import(PLAN);
  const scenes = m.outdoorPlan({ looks: ['bodysplash'], tiers: ['mid'] })[1].groups.flatMap((g: { scenes: { name: string; fall: number; clip: number }[] }) => g.scenes);
  assert.deepEqual(Object.fromEntries(scenes.map((s: { name: string; fall: number }) => [s.name, s.fall])), { 'splash-noon': 200, 'splash-night': 200, 'splash-low': 0 });
  assert.deepEqual(m.LOOKS.wakefoam.scenes.map((s: { name: string; wade?: number }) => [s.name, s.wade ?? 0]), [['foam-stand', 0], ['foam-run', 700], ['foam-night', 700]]);
  const s2009 = readFileSync(join(PLAN, '..', 'mp-scenarios', 's2009-outdoor-looks-ab.mjs'), 'utf8');
  srcMatch(s2009, /s\.fall !== undefined \? await fallFilm\(ctx, c, s\)/);
  const wade = s2009.indexOf('if (s.wade) { // out');
  assert.ok(wade > s2009.indexOf('await atPose(ctx, c, s, { snap: false });') && wade < s2009.indexOf('await shoot(c'), 'the run comes between the pose and the pictures');
  srcMatch(s2009, /import \{ runLine \} from '\.\/_trib\.mjs';/);
});
