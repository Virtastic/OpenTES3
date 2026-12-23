// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1047: the land fog's clip distance glides when the dynamic view distance steps. The glide
// maths (openmw/apps/openmw/mwrender/webfog.hpp WebFog::ViewGlide) is compiled for the host.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const hpp = join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'webfog.hpp');
const opt = existsSync(hpp) ? {} : { skip: 'openmw/ is not part of the server image' };

// Script lines: "init V", "set V", "snap V", "step DT" -> prints the fog distance after each step.
function run(lines: string[]): number[] | null {
  const dir = mkdtempSync(join(tmpdir(), 'fogglide-'));
  const src = join(dir, 'g.cpp');
  writeFileSync(src, `#include "${hpp}"
#include <cstdio>
#include <cstring>
int main(){ MWRender::WebFog::ViewGlide g; char c[16]; float v;
 while (std::scanf("%15s %f", c, &v) == 2) {
  if (!std::strcmp(c,"set")) g.set(v); else if (!std::strcmp(c,"snap")) g.snap(v);
  else if (!std::strcmp(c,"step")) std::printf("%.3f\\n", g.step(v)); } }\n`);
  const exe = join(dir, 'g');
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-O1', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) return null;
  assert.equal(cc.status, 0, `webfog.hpp compiles: ${cc.stderr}`);
  const r = spawnSync(exe, [], { input: lines.join('\n') + '\n', encoding: 'utf8' });
  assert.equal(r.status, 0);
  return r.stdout.trim().split('\n').filter(Boolean).map(Number);
}
const steps = (n: number, dt = 1 / 30) => Array.from({ length: n }, () => `step ${dt}`);

test('a step down glides: monotonic, eased, and done in about 1.5 s', opt, () => {
  const o = run(['snap 16384', ...steps(2), 'set 15360', ...steps(60)]);
  if (!o) return;
  assert.equal(o[1], 16384, 'no move before the step');
  const g = o.slice(2);
  assert.ok(g[0]! > 15360 && g[0]! < 16384, 'first frame has moved only a little, not a jump');
  assert.ok(16384 - g[0]! < 60, `eased start (${16384 - g[0]!})`);
  for (let i = 1; i < g.length; i++) assert.ok(g[i]! <= g[i - 1]! + 1e-3, 'monotonic');
  assert.ok(Math.abs(g[44]! - 15360) < 1, `reaches the target by 1.5 s (${g[44]})`);
  assert.equal(g[59], 15360);
});

test('a reversal mid-glide turns from where the fog is, with no jump', opt, () => {
  const o = run(['snap 16384', 'set 15360', ...steps(15), 'set 16384', ...steps(1), ...steps(60)]);
  if (!o) return;
  const mid = o[14]!, next = o[15]!;
  assert.ok(mid < 16384 && mid > 15360);
  assert.ok(Math.abs(next - mid) < 60, `no jump on reversal (${mid} -> ${next})`);
  assert.equal(o[o.length - 1], 16384);
});

test('snap is immediate; the first set (no distance yet) snaps; paused frames do not move it', opt, () => {
  const a = run(['snap 16384', 'set 15360', ...steps(3), 'snap 8192', ...steps(1)]);
  if (!a) return;
  assert.equal(a[3], 8192);
  const b = run(['set 12000', ...steps(1)]);
  assert.equal(b![0], 12000);
  const c = run(['snap 16384', 'set 15360', 'step 0', 'step 0']);
  assert.equal(c![1], 16384);
});

test('the engine wires the glide: the Lua binding, the rendering manager and the fog all use it', opt, () => {
  const rm = readFileSync(join(root, 'openmw/apps/openmw/mwrender/renderingmanager.cpp'), 'utf8');
  srcMatch(rm, /mFogViewDistance\.step\(dt\)/);
  srcMatch(rm, /mFog->configure\(mFogViewDistance\.mInit \? mFogViewDistance\.mCur : mViewDistance, cell\)/);
  srcMatch(rm, /mFog->configure\(mFogViewDistance\.mInit \? mFogViewDistance\.mCur : mViewDistance, fogDepth/);
  srcMatch(rm, /mProjection|updateProjectionMatrix\(\)/); // culling still steps through the projection
});

test('OT3-2729: a room fades into its fog before the far plane does it in the last tenth, and only where the far plane stands nearer', opt, () => {
  const dir = mkdtempSync(join(tmpdir(), 'roomfog-'));
  writeFileSync(join(dir, 'r.cpp'), `#include "${hpp}"
#include <cstdio>
int main(){ const float all[] = {24576.f, 12288.f, 8192.f, 6144.f, 4096.f, 3600.f, 0.f}; for (float vd : all) std::printf("%.4f\\n", MWRender::WebFog::roomFogScale(7168.f, vd, 0.9f)); }\n`);
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-o', join(dir, 'r'), join(dir, 'r.cpp')], { encoding: 'utf8' });
  if (cc.error) return;
  assert.equal(cc.status, 0, `webfog.hpp compiles: ${cc.stderr}`);
  const k = spawnSync(join(dir, 'r'), [], { encoding: 'utf8' }).stdout.trim().split('\n').map(Number);
  assert.deepEqual(k.slice(0, 3), [1, 1, 1], 'no tier at its own view distance changes');
  assert.equal(k[6], 1);
  // fog.glsl: the room's fog, then the far plane's blend into the same colour. How much of a wall's own colour is left at d?
  const left = (d: number, density: number, vd: number, scale: number) => {
    const end = 7168 * scale, start = 7168 * (1 - density) * scale, blend = Math.min(1, Math.max(0, (vd - d) / (vd * 0.1)));
    return (1 - Math.min(1, Math.max(0, (d - start) / (end - start)))) * blend * blend;
  };
  for (const [i, vd] of [[3, 6144], [4, 4096], [5, 3600]] as const) for (const density of [0.25, 0.5, 1]) {
    const steep = (scale: number) => { let m = 0; for (let d = 100; d <= vd; d += 10) m = Math.max(m, left(d - 100, density, vd, scale) - left(d, density, vd, scale)); return m; };
    assert.ok(steep(k[i]!) < steep(1), `${vd}, density ${density}: the steepest 100 units are softer (${steep(1).toFixed(2)} -> ${steep(k[i]!).toFixed(2)})`);
    assert.ok(left(vd * 0.9, density, vd, k[i]!) < 1e-3, `${vd}, density ${density}: nothing is left for the hard blend`);
  }
  const fm = readFileSync(join(root, 'openmw/apps/openmw/mwrender/fogmanager.cpp'), 'utf8');
  srcMatch(fm, /mRoomScale = mExterior \? 1\.f : WebFog::roomFogScale\(mLandFogEnd, viewDistance, fadeStart\);/);
  srcMatch(fm, /mUnderwaterFogStart : mLandFogStart \* mRoomScale;[\s\S]*mUnderwaterFogEnd : mLandFogEnd \* mRoomScale;/);
  srcMatch(readFileSync(join(root, 'openmw/apps/openmw/mwrender/renderingmanager.cpp'), 'utf8'), /mFog->setRoomReach\([\s\S]{0,220}?float fogStart = mFog->getFogStart/);
});
