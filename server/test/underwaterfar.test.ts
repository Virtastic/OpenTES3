// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1340 (U6): under water the far plane is cut to the underwater fog end (read from the fog manager
// each frame) plus a margin, and restored on the way up; the telemetry line carries uw=<share of
// frames under water>. The C++ policy is compiled and run on the host (g++); the engine and the page
// are checked for the wiring. openmw/ and play/ are not in the peer image's server/: those skip.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { observeClientUnderwater } from '../src/net/http';
import { metrics, renderMetrics } from '../src/metrics';
import { bootPage } from './outdoorpage';

const ROOT = join(import.meta.dirname, '..', '..');
const MW = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const hpp = join(MW, 'underwaterfar.hpp');
const indexPath = join(ROOT, 'play', 'index.html');
const eng = existsSync(hpp) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };

function hasGpp(): boolean {
  try { execFileSync('g++', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; }
}

test('OT3-1340: the far-plane policy -- fog end + margin under water, none above, never past the view distance', { ...eng, skip: (eng as { skip?: string }).skip ?? (hasGpp() ? false : 'no g++') }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'uwfar-'));
  const src = join(dir, 't.cpp');
  writeFileSync(src, `#include "${hpp}"
#include <cstdio>
using namespace MWRender;
int main() {
  // today's 2457.6 end on a 16384 tier, and the original's ~102 m (1.4k units) one: read, not fixed
  std::printf("%g %g %g %g %g %g\\n",
    underwaterFarCap(true, 2457.6f, 16384.f), underwaterFarCap(false, 2457.6f, 16384.f),
    underwaterFarCap(true, 1400.f, 8192.f), underwaterFarCap(true, 9000.f, 8192.f),
    effectiveFar(16384.f, 2713.6f, 4.f), effectiveFar(16384.f, 0.f, 4.f));
  std::printf("%g\\n", effectiveFar(8192.f, 2.f, 4.f));
}`);
  const exe = join(dir, 't');
  execFileSync('g++', ['-std=c++17', src, '-o', exe]);
  const out = execFileSync(exe, { encoding: 'utf8' }).trim().split('\n');
  assert.equal(out[0], '2713.6 0 1656 0 2713.6 16384');
  assert.equal(out[1], '5', 'never below near + 1');
});

test('OT3-3384: in thick weather the picture ends just past the fog, in light weather nothing changes, and a change of weather never cuts', { ...eng, skip: (eng as { skip?: string }).skip ?? (hasGpp() ? false : 'no g++') }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'stormfar-'));
  const src = join(dir, 't.cpp');
  writeFileSync(src, `#include "${hpp}"
#include <cstdio>
int main() { float e, b, v; while (std::scanf("%f %f %f", &e, &b, &v) == 3) std::printf("%g\\n", MWRender::stormFarCap(e, b, v)); }`);
  const exe = join(dir, 't');
  execFileSync('g++', ['-std=c++17', src, '-o', exe]);
  const cap = (rows: number[][]) => execFileSync(exe, { input: rows.map((r) => r.join(' ')).join('\n'), encoding: 'utf8' }).trim().split('\n').map(Number);
  // weather.cpp addWeather: where each weather's fog ends (the page's reference 24576 x factor x (1 - offset)).
  const end = (f: number, o: number, view: number) => Math.min(view, 24576 * f * (1 - o));
  const thick = { foggy: [0.2, 0.3], ash: [0.2, 0.5], blight: [0.2, 0.6], blizzard: [0.16, 0.7] }, light = { clear: [1, 0], cloudy: [0.9, 0], overcast: [0.7, 0], rain: [0.5, 0.1] };
  for (const view of [8192, 12288, 24576]) {
    for (const [name, [f, o]] of Object.entries(thick)) {
      const e = end(f!, o!, view), c = cap([[e, 0.9, view]])[0]!;
      assert.ok(c * 0.9 >= e - 0.01, `${name}: the melting into the sky begins where the fog has closed (${e}, ${c})`);
      assert.ok(c <= Math.max(2112.1, e / 0.9 * 1.031), `${name} at ${view}: ends soon after (${c})`);
    }
    for (const [name, [f, o]] of Object.entries(light)) assert.deepEqual(cap([[end(f!, o!, view), 0.9, view]]), [0], `${name} at ${view}`);
    // Clear to blizzard, a unit of fog at a time: the cap comes in from the view distance by one step at most, and is never inside the fog.
    const ends = Array.from({ length: 2000 }, (_, i) => view - (view - 1180) * (i / 1999)), caps = cap(ends.map((e) => [e, 0.9, view])).map((c) => c || view);
    for (let i = 1; i < caps.length; i++) {
      assert.ok(caps[i]! <= caps[i - 1]! && caps[i - 1]! - caps[i]! <= caps[i]! * 0.1, `${view}: from ${caps[i - 1]} to ${caps[i]} at once, wider than the melting`);
      if (i === caps.length - 1) assert.ok(new Set(caps).size <= 90, `${view}: ${new Set(caps).size} projections, each one makes the kept draws anew`);
      assert.ok(caps[i]! >= 2100, 'the sky dome and the stars (2000) stay whole');
      assert.ok(caps[i]! >= Math.min(view, ends[i]!), `${view}: ${caps[i]} inside the fog (${ends[i]})`);
    }
  }
  assert.deepEqual(cap([[3.4e38, 0.9, 12288], [0, 0.9, 12288], [2000, 0, 12288]]), [0, 0, 0], 'no fog, nothing to melt into: no cap');
  const cpp = readFileSync(join(MW, 'renderingmanager.cpp'), 'utf8');
  srcMatch(cpp, /isUnderwater \? underwaterFarCap\([^)]*\)\s*: mSkyBlending && Settings::fog\(\)\.mWebStormFar && mFog->isExterior\(\)\s*\? stormFarCap\(fogEnd, Settings::fog\(\)\.mSkyBlendingStart, mViewDistance, mFog->getOriginalFog\(\)\)/);
});

test('OT3-3384: the page turns it on, ?stormfar=0 leaves it out', page, () => {
  const v = (q: string) => bootPage(`?stream&${q}`).cfg.get('Fog/web storm far');
  for (const tier of ['low', 'mid', 'high']) assert.deepEqual([v(`tier=${tier}`), v(`tier=${tier}&stormfar=0`)], ['true', 'false']);
});

test('OT3-1340: the engine wiring -- the cap is read from the fog manager, feeds the projection, the uniform and the post-processor', eng, () => {
  const cpp = readFileSync(join(MW, 'renderingmanager.cpp'), 'utf8');
  srcMatch(cpp, /underwaterFarCap\(isUnderwater, fogEnd, mViewDistance\)/, 'fogEnd comes from mFog->getFogEnd, no literal');
  srcMatch(cpp, /float fogEnd = mFog->getFogEnd\(isUnderwater\)/);
  srcNoMatch(cpp, /2457\.6|7168\.f\s*\+\s*256/, 'no hard-coded fog end');
  srcMatch(cpp, /perspective\(fov, aspect, mNearClip, farPlane\)/);
  srcMatch(cpp, /getReversedZProjectionMatrixAsPerspective\(fov, aspect, mNearClip, farPlane\)/);
  srcMatch(cpp, /setFar\(farPlane\)/);
  srcMatch(cpp, /setNearFar\(mNearClip, effectiveFar\(/);
  srcMatch(cpp, /mUnderwaterFarCap = cap;\s*updateProjectionMatrix\(\)/, 'a change re-projects (and cap 0 on surfacing restores)');
  srcMatch(cpp, /globalThis\.__omwUw = /);
});

test('OT3-1340: the page publishes uw= from the engine totals', page, () => {
  const html = readFileSync(indexPath, 'utf8');
  const block = /\/\*GLPERF\*\/([\s\S]*?)\/\*END GLPERF\*\//.exec(html)![1]!;
  const L = new Function(`${block}; return { omwUwTelemetry };`)();
  assert.equal(L.omwUwTelemetry({ frame: 100, uw: 10 }, { frame: 200, uw: 60 }), ' uw=0.500');
  assert.equal(L.omwUwTelemetry({ frame: 100, uw: 10 }, { frame: 200, uw: 10 }), ' uw=0.000');
  assert.equal(L.omwUwTelemetry(null, { frame: 4, uw: 0 }), '');
  assert.equal(L.omwUwTelemetry({ frame: 8, uw: 1 }, { frame: 8, uw: 1 }), '');
  srcMatch(html, /\+ omwUwTelemetry\(lastUw, \(lastUw = globalThis\.__omwUw/);
});

test('OT3-1340: the server files uw= by tier, clamped; a line without it files nothing', () => {
  metrics.clientUnderwater.reset();
  assert.equal(observeClientUnderwater('[telemetry] fps=60.0 tier=high heapMb=2600 uw=0.250 cell=x'), true);
  assert.equal(observeClientUnderwater('[telemetry] tier=<x> uw=9'), true);
  assert.equal(observeClientUnderwater('[telemetry] fps=60.0 tier=high'), false);
  assert.equal(observeClientUnderwater('chat: uw=0.5'), false);
  const out = renderMetrics();
  srcMatch(out, /omwmp_client_underwater_share_bucket\{tier="high",le="0.25"\} 1/);
  srcMatch(out, /omwmp_client_underwater_share_bucket\{tier="high",le="0.1"\} 0/);
  srcMatch(out, /omwmp_client_underwater_share_sum\{tier="unknown"\} 1\b/, 'clamped to 1');
});
