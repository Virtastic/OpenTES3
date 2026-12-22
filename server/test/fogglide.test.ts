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
