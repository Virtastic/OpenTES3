// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3696 (?stormsight=1): ash and blight hid half the land at 15 to 26 m; the original's own rule says 46 m by day, 41 by night. Fog
// (34 to 40 m, 51 there) and blizzard (white at 14 m, nine tenths at 74 there) are nearer too, and take the same rule. The engine's functions (webfog.hpp, underwaterfar.hpp) are compiled for the host and fed what the page and openmw.cfg write.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { bootPage, hasPage } from './outdoorpage';
import { tmpDir } from './tmpdirs';

const REPO = join(import.meta.dirname, '..', '..'), MW = join(REPO, 'openmw', 'apps', 'openmw', 'mwrender');
const opts = hasPage && existsSync(join(MW, 'webfog.hpp')) ? {} : { skip: 'play/ or openmw/ is not part of the server image' };
// weather.cpp's addWeather list: dlFactor, dlOffset / 100, the haze's height; the name in openmw.cfg; its place in the list.
type Weather = [number, number, number, string, number];
const STORMS: Weather[] = [[0.2, 0.5, 3000, 'Ashstorm', 6], [0.2, 0.6, 3000, 'Blight', 7], [0.2, 0.3, 700, 'Foggy', 2], [0.16, 0.7, 2500, 'Blizzard', 9]];
const OTHERS: Weather[] = [[1, 0, 1800, 'Clear', 0], [0.9, 0, 1800, 'Cloudy', 1], [0.7, 0, 1800, 'Overcast', 3], [0.5, 0.1, 2500, 'Rain', 4],
  [0.5, 0.2, 2500, 'Thunderstorm', 5], [0.5, 0.4, 2500, 'Snow', 8]];
const VIEWS = [24576, 12288, 8192, 7168, 4096];
const depth = (name: string, hour: 'Day' | 'Night'): number =>
  Number(new RegExp(`^fallback=Weather_${name}_Land_Fog_${hour}_Depth,(.+)$`, 'm').exec(readFileSync(join(REPO, 'openmw', 'files', 'openmw.cfg'), 'utf8'))![1]);

type Fog = { was: [number, number]; now: [number, number]; share: number; far: number; hazy: number };
/** Per [factor, offset, haze height, the hour's fog depth, the day's, view distance, weather, share (-1: the weather's own)]: the fog before and after, how much of a storm it is, where the picture ends, and where half the land goes with medium's haze on top. */
function fog(rows: number[][]): Fog[] | null {
  const cfg = bootPage('?stream&tier=low&stormsight=1').cfg, dir = tmpDir('omw-stormsight-'), src = join(dir, 'f.cpp'), exe = join(dir, 'f');
  writeFileSync(src, `#include "${join(MW, 'webfog.hpp')}"
#include "${join(MW, 'webaerial.hpp')}"
#include "${join(MW, 'underwaterfar.hpp')}"
#include <cstdio>
int main(){ using namespace MWRender; const float S=${cfg.get('Fog/distant land fog start')}.f,E=${cfg.get('Fog/distant land fog end')}.f; float f,o,h,d,day,v,s; int w;
 while(std::scanf("%f %f %f %f %f %f %d %f",&f,&o,&h,&d,&day,&v,&w,&s)==8){ if(s<0){ s=WebFog::nearerThanOriginal(w); d=WebFog::originalDepth(w,d,day); } const auto r=WebFog::distantLandFog(S,E,f,o,v); const auto n=WebFog::originalFog(r,d,v,s);
  auto p=WebAerial::params(f,o,E,1.f,h); p.mSigma*=WebFog::hazeLeft(s); float d2=0; // eye and land at the median height
  while(d2<v&&WebAerial::haze(std::clamp((d2-n.mStart)/(n.mEnd-n.mStart),0.f,1.f),d2,1300.f,1300.f,p)<0.5f) d2+=4.f;
  std::printf("%.3f %.3f %.3f %.3f %.4f %.1f %.0f\\n",r.mStart,r.mEnd,n.mStart,n.mEnd,s,stormFarCap(n.mEnd,0.9f,v,s),d2); } }\n`);
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) return null;
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  return spawnSync(exe, [], { input: rows.map((r) => r.join(' ')).join('\n'), encoding: 'utf8' }).stdout.trim().split('\n')
    .map((l) => { const [a, b, c, d, share, far, hazy] = l.split(' ').map(Number); return { was: [a!, b!], now: [c!, d!], share: share!, far: far!, hazy: hazy! }; });
}
const half = ([start, end]: [number, number]): number => (start + end) / 2;
const row = ([f, o, h, name, w]: Weather, hour: 'Day' | 'Night', view: number): number[] => [f, o, h, depth(name, hour), depth(name, 'Day'), view, w, -1];
const hidden = ([start, end]: [number, number], d: number): number => Math.min(1, Math.max(0, (d - start) / (end - start)));

test('the four: the original rule, by day and by night, at every view distance, and still a storm', opts, (t) => {
  for (const hour of ['Day', 'Night'] as const) for (const view of VIEWS) {
    const r = fog(STORMS.map((w) => row(w, hour, view)));
    if (!r) return t.skip('no host C++ compiler');
    r.forEach((s, i) => {
      const [, , , name] = STORMS[i]!, at = `${name}, ${hour}, view ${view}`, reach = Math.min(view, 7168), d = depth(name, name === 'Foggy' ? 'Day' : hour);
      assert.ok(Math.abs(s.now[0] - reach * (1 - d)) < 1 && Math.abs(s.now[1] - reach) < 1, `${at}: ${s.now}`);
      assert.equal(s.share, 1, at);
      if (view < 7168) return; // a slow machine: everything stands nearer
      assert.ok(s.was[1] < 3500 && hidden(s.now, 3500) < 0.85, `${at}: at 50 m all was gone, now ${hidden(s.now, 3500)}`);
      if (name === 'Blizzard') return assert.ok(hidden(s.now, 0) > 0.6 && hidden(s.now, 0) < 0.7 && hidden(s.now, 5168) > 0.89, `${at}: white from the feet on, shapes to 74 m`);
      assert.ok(half(s.now) > 2800 && half(s.now) < 3600 && half(s.now) > half(s.was) * 1.2, `${at}: half the land goes at ${half(s.now)}, was ${half(s.was)}`);
      assert.ok(hidden(s.now, 1050) > 0.14 && hidden(s.now, 1050) < 0.32, `${at}: a tree 15 m away stands in it and is not washed out (OT3-958)`);
    });
  }
});

test('every other weather keeps its fog to the bit', opts, (t) => {
  for (const view of VIEWS) {
    const r = fog(OTHERS.map((w) => row(w, 'Night', view)));
    if (!r) return t.skip('no host C++ compiler');
    r.forEach((s, i) => { assert.deepEqual(s.now, s.was, `${OTHERS[i]![3]} at ${view}`); assert.equal(s.share, 0); });
  }
});

test('from every other weather into each of the four the fog comes in without a jump, and does not close and open again', opts, (t) => {
  const n = 400;
  for (const from of OTHERS) for (const into of STORMS) {
    const a = row(from, 'Day', 12288), b = row(into, 'Day', 12288);
    const r = fog(Array.from({ length: n + 1 }, (_, i) => [...a.slice(0, 6).map((x, k) => x + (b[k]! - x) * i / n), 0, i / n]));
    if (!r) return t.skip('no host C++ compiler');
    const at = `${from[3]} into ${into[3]}`;
    for (let i = 1; i <= n; i++) for (const d of [512, 1024, 2048, 4096, 7000])
      assert.ok(Math.abs(hidden(r[i]!.now, d) - hidden(r[i - 1]!.now, d)) < 0.05, `${at}, step ${i} at ${d}`);
    // `hazy` has the haze that is left on medium and high.
    const end = r[n]!.hazy, nearest = Math.min(...r.map((s) => s.hazy));
    assert.ok(nearest > 0.85 * end - 1, `${at}: on the way in half the land is gone at ${nearest}, then at ${end}`);
    if (into[3] !== 'Blizzard') assert.ok(Math.abs(end - half(r[n]!.now)) < 8, `${at}: no haze is left in the storm itself (${end})`);
  }
});

test('the picture ends where the storm has closed: just past 7168, not at the view distance', opts, (t) => {
  const r = fog([24576, 12288, 8192, 7168].flatMap((v) => STORMS.map((w) => row(w, 'Day', v))));
  if (!r) return t.skip('no host C++ compiler');
  r.forEach((s, i) => {
    if (i < 12) assert.ok(s.far * 0.9 >= 7168 && s.far < 7168 / 0.9 * 1.031, `${s.far}`);
    else assert.equal(s.far, 0, 'nothing to cut at a view of 7168');
  });
});

test('the engine: last of the storm rules, no haze on top, gone in a room, the far plane told; the page: off, on by request on every tier', opts, () => {
  const cpp = readFileSync(join(MW, 'fogmanager.cpp'), 'utf8');
  srcMatch(cpp, /stormFogStart\([^;]*;\s*if \(mOriginalFog > 0\.f\)[^{]*\{\s*const WebFog::Range original\s*= WebFog::originalFog\(\{ mLandFogStart, mLandFogEnd \}, mOriginalFogDepth, viewDistance, mOriginalFog\);\s*mLandFogStart = original\.mStart;\s*mLandFogEnd = original\.mEnd;/);
  srcMatch(cpp, /osg::Vec4f\(p\.mSigma \* WebFog::hazeLeft\(mOriginalFog\), p\.mStart, p\.mHeight, 0\.f\)/);
  srcMatch(cpp, /mExterior = false;\s*mAerialHaze = osg::Vec4f\(\);\s*mOriginalFog = 0\.f;/);
  // The simulator is built without __EMSCRIPTEN__ and compiles configureAerialHaze too.
  assert.ok(cpp.indexOf('#include "webfog.hpp"') < cpp.indexOf('#ifdef __EMSCRIPTEN__'), 'webfog.hpp is there for every build');
  const rm = readFileSync(join(MW, 'renderingmanager.cpp'), 'utf8'), weather = readFileSync(join(MW, '..', 'mwworld', 'weather.cpp'), 'utf8');
  srcMatch(rm, /stormFarCap\([^;]*mViewDistance, mFog->getOriginalFog\(\)\)/);
  srcMatch(rm, /share = Settings::fog\(\)\.mWebOriginalStorm \? weatherShare : 0\.f;/);
  srcMatch(weather, /mRendering\.setOriginalFog\(mResult\.mOriginalFog, mResult\.mOriginalFogDepth\);[^\n]*\s*mRendering\.configureFog\(/);
  for (const f of ['mOriginalFog', 'mOriginalFogDepth']) srcMatch(weather, new RegExp(`mResult\\.${f} = lerp\\(current\\.${f}, other\\.${f}, factor\\);`));
  assert.match(readFileSync(join(REPO, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /^web original storm = false$/m);
  for (const tier of ['low', 'mid', 'high'])
    assert.deepEqual(['', '&stormsight=1'].map((q) => bootPage(`?stream&tier=${tier}${q}`).cfg.get('Fog/web original storm')), [undefined, 'true'], tier);
});
