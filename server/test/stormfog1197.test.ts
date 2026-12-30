// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1197 (?stormfog=1): without the aerial haze (low) ash, blight, blizzard and fog were clear air and then a wall. Their fog
// starts at the eye now. The engine's own functions (webfog.hpp, webaerial.hpp) are compiled for the host and fed what the page writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { bootPage, hasPage } from './outdoorpage';
import { tmpDir } from './tmpdirs';

const MW = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender');
const opts = hasPage && existsSync(join(MW, 'webfog.hpp')) ? {} : { skip: 'play/ or openmw/ is not part of the server image' };
const IGPU = 'ANGLE (Intel, Intel(R) UHD Graphics 630, OpenGL 4.6)';
// weather.cpp's addWeather list: dlFactor, dlOffset / 100, the haze's height; and an eye height usual where the weather is.
const THICK: Record<string, number[]> = { foggy: [0.2, 0.3, 700, 750], ash: [0.2, 0.5, 3000, 1900], blight: [0.2, 0.6, 3000, 1900], blizzard: [0.16, 0.7, 2500, 1000] };
const LIGHT: Record<string, number[]> = { clear: [1, 0], cloudy: [0.9, 0], overcast: [0.7, 0], rain: [0.5, 0.1], thunder: [0.5, 0.2], snow: [0.5, 0.4] };

type Row = { was: number; start: number; end: number; haze: number[] };
const STEP = 64, N = 64;
/** Per [factor, offset, haze height, eye, view distance]: the fog's start before and after, its end, and what medium draws every 64 units. */
function fog(rows: number[][]): Row[] | null {
  const cfg = bootPage('?stream&tier=low').cfg, dir = tmpDir('omw-stormfog-'), src = join(dir, 'f.cpp'), exe = join(dir, 'f');
  writeFileSync(src, `#include "${join(MW, 'webfog.hpp')}"
#include "${join(MW, 'webaerial.hpp')}"
#include <cstdio>
int main(){ using namespace MWRender; const float S=${cfg.get('Fog/distant land fog start')}.f,E=${cfg.get('Fog/distant land fog end')}.f; float f,o,h,z,v;
 while(std::scanf("%f %f %f %f %f",&f,&o,&h,&z,&v)==5){ const auto r=WebFog::distantLandFog(S,E,f,o,v); const auto p=WebAerial::params(f,o,E,1.f,h);
  std::printf("%.3f %.3f %.3f",r.mStart,WebFog::stormFogStart(r,f*(1.f-o)*E,h),r.mEnd);
  for(int i=0;i<${N};++i){ const float d=${STEP}.f*i, l=std::clamp((d-r.mStart)/(r.mEnd-r.mStart),0.f,1.f); std::printf(" %.4f",WebAerial::haze(l,d,z,z-100.f,p)); }
  std::printf("\\n"); } }\n`);
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) return null;
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  return spawnSync(exe, [], { input: rows.map((r) => r.join(' ')).join('\n'), encoding: 'utf8' }).stdout.trim().split('\n')
    .map((l) => { const [was, start, end, ...haze] = l.split(' ').map(Number); return { was: was!, start: start!, end: end!, haze }; });
}
const share = (start: number, end: number, d: number): number => Math.min(1, Math.max(0, (d - start) / (end - start)));

test('the page writes it where there is no haze: low by default (the maintainer, 2026-12-27) and a card without a name, not beside the haze, which built-in graphics have too', opts, () => {
  // Built-in graphics lose the god rays of their tier, not its haze (omwTierGpuCap).
  const v = (q: string, o = {}) => { const b = bootPage(`?stream${q}`, o); return [b.cfg.get('Fog/web storm fog'), b.fx['stormfog']]; };
  assert.deepEqual([v('&tier=low'), v('&tier=low&stormfog=0'), v('', { gl: IGPU })], [['true', true], [undefined, false], [undefined, false]]);
  assert.deepEqual([v('&tier=low&stormfog=1'), v('&volfog=0&stormfog=1', { gl: IGPU }), v('&tier=mid&volfog=0&stormfog=1')], [['true', true], ['true', true], ['true', true]]);
  for (const q of ['&tier=mid&stormfog=1', '&tier=high&stormfog=1', '&tier=low&volfog=1&stormfog=1', '&tier=low&modernfog=0&stormfog=1']) assert.deepEqual(v(q), [undefined, false], q);
  assert.deepEqual(v('&stormfog=1', { gl: IGPU }), [undefined, false], 'built-in graphics on the tier of their memory');
});

test('each thick weather: fog from the eye on, ash and blight from a quarter of the way, the same end, and nearer to what medium and high draw, at every distance', opts, (t) => {
  const r = fog(Object.values(THICK).map((w) => [...w, 8192]));
  if (!r) return t.skip('no host C++ compiler');
  Object.keys(THICK).forEach((name, i) => {
    const f = r[i]!, upTo = Math.floor(f.end / STEP), off = (start: number) => {
      let sum = 0;
      for (let k = 0; k <= upTo; k++) sum += Math.abs(share(start, f.end, k * STEP) - f.haze[k]!);
      return sum / (upTo + 1);
    };
    const dust = name === 'ash' || name === 'blight';
    assert.ok(f.was > 190 && Math.abs(f.start - (dust ? f.end / 4 : 0)) < 0.1, `${name}: ${f.was} -> ${f.start}`);
    // Not only on average: from the eye, ash was 0.17 and 0.21 thicker than medium at 13 and 18 m. 71 units are a metre.
    for (const m of [9, 13, 18, 26]) {
      const low = share(f.start, f.end, m * 71), medium = f.haze[Math.round(m * 71 / STEP)]!;
      assert.ok(low - medium < 0.08 && medium - low < 0.15, `${name} at ${m} m: ${low.toFixed(2)}, medium ${medium.toFixed(2)}`);
    }
    assert.ok(off(f.start) < 0.8 * off(f.was), `${name}: ${off(f.was).toFixed(3)} -> ${off(f.start).toFixed(3)} from medium`);
  });
});

test('clear weather to snow: nothing changes, at any view distance', opts, (t) => {
  for (const vd of [24576, 12288, 8192, 4096]) {
    const r = fog(Object.values(LIGHT).map((w) => [...w, 1800, 1000, vd]));
    if (!r) return t.skip('no host C++ compiler');
    r.forEach((f, i) => assert.equal(f.start, f.was, `${Object.keys(LIGHT)[i]} at ${vd}`));
  }
});

test('from clear into an ash storm it comes in without a jump', opts, (t) => {
  const n = 400, r = fog(Array.from({ length: n + 1 }, (_, i) => [1 - 0.8 * i / n, 0.5 * i / n, 1800 + 1200 * i / n, 1000, 8192]));
  if (!r) return t.skip('no host C++ compiler');
  for (let i = 1; i < r.length; i++) for (const d of [512, 1024, 2048, 4096])
    assert.ok(Math.abs(share(r[i]!.start, r[i]!.end, d) - share(r[i - 1]!.start, r[i - 1]!.end, d)) < 0.05, `step ${i} at ${d}`);
});

test('the engine uses it after the early start, and it is off', opts, () => {
  srcMatch(readFileSync(join(MW, 'fogmanager.cpp'), 'utf8'), /if \(Settings::fog\(\)\.mWebStormFog\)\s*mLandFogStart = WebFog::stormFogStart\(\{ mLandFogStart, mLandFogEnd \}, weatherEnd, hazeHeight\);/);
  srcMatch(readFileSync(join(MW, '..', 'mwworld', 'weather.cpp'), 'utf8'), /configureFog\(\s*mResult\.mFogDepth,[^;]*mResult\.mFogColor, mResult\.mAerialHeight\);/);
  assert.match(readFileSync(join(MW, '..', '..', '..', 'files', 'settings-default.cfg'), 'utf8'), /^web storm fog = false$/m);
});
