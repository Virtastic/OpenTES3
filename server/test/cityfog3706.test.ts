// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3706 (?cityfog=1): Mournhold's five squares had no fog in fair weather and a shut wall of it in the story's ash storm. There the
// original's rule stands for every weather. The rule itself (webfog.hpp) is compiled for the host and fed the page's and openmw.cfg's numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { bootPage, hasPage } from './outdoorpage';
import { tmpDir } from './tmpdirs';

const REPO = join(import.meta.dirname, '..', '..'), MW = join(REPO, 'openmw', 'apps', 'openmw', 'mwrender'), LOOKS = join(REPO, 'wasm-build', 'city-looks.mjs');
const opts = hasPage && existsSync(join(MW, 'webfog.hpp')) && existsSync(LOOKS) ? {} : { skip: 'play/, openmw/ or wasm-build/ is not part of the server image' };
// Mournhold's weathers: dlFactor, dlOffset / 100, the name in openmw.cfg, its place in weather.cpp's list.
const HERE: [number, number, string, number][] = [[1, 0, 'Clear', 0], [0.9, 0, 'Cloudy', 1], [0.2, 0.3, 'Foggy', 2], [0.7, 0, 'Overcast', 3], [0.5, 0.1, 'Rain', 4], [0.5, 0.2, 'Thunderstorm', 5], [0.2, 0.5, 'Ashstorm', 6]];

test('every weather there: fog from 32 m on in fair weather, and the ash storm no longer shut at 35 m; s2469 knows both by where the picture ends', opts, async (t) => {
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const m: any = await import(LOOKS), seen: Record<string, string> = { Clear: 'clear', Ashstorm: 'ash', Foggy: 'foggy' };
  const cfg = bootPage('?stream&tier=low&cityfog=1').cfg, dir = tmpDir('omw-cityfog-'), src = join(dir, 'f.cpp'), exe = join(dir, 'f'), ini = readFileSync(join(REPO, 'openmw', 'files', 'openmw.cfg'), 'utf8');
  const depth = (name: string, hour: string): number => Number(new RegExp(`^fallback=Weather_${name}_Land_Fog_${hour}_Depth,(.+)$`, 'm').exec(ini)![1]);
  writeFileSync(src, `#include "${join(MW, 'webfog.hpp')}"
#include "${join(MW, 'underwaterfar.hpp')}"
#include <cstdio>
int main(){ using namespace MWRender::WebFog; using MWRender::stormFarCap; float f,o,d,day,v; int w; while(std::scanf("%f %f %f %f %f %d",&f,&o,&d,&day,&v,&w)==6){
  const Range r=distantLandFog(${cfg.get('Fog/distant land fog start')}.f,${cfg.get('Fog/distant land fog end')}.f,f,o,v), n=originalFog(r,originalDepth(w,d,day),v,1.f); std::printf("%.1f %.1f %.1f %.1f %.1f %.1f\\n",r.mStart,r.mEnd,n.mStart,n.mEnd,stormFarCap(r.mEnd,0.9f,v,0.f),stormFarCap(n.mEnd,0.9f,v,1.f)); } }\n`);
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) return t.skip('no host C++ compiler');
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const cases = HERE.flatMap(([f, o, name, w]) => ['Day', 'Night'].flatMap((hour) => [8192, 12288, 24576].map((view) => ({ name, at: `${name}, ${hour}, view ${view}`, view, row: [f, o, depth(name, hour), depth(name, 'Day'), view, w] }))));
  const out = spawnSync(exe, [], { input: cases.map((c) => c.row.join(' ')).join('\n'), encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' ').map(Number));
  assert.equal(out.length, cases.length);
  cases.forEach((c, i) => {
    const [s0, e0, s, e, far0, far1] = out[i] as [number, number, number, number, number, number], hidden = (d: number): number => Math.min(1, Math.max(0, (d - s) / (e - s)));
    assert.equal(e, 7168, c.at);
    const short = seen[c.name];
    if (short) { // 0: no cap, the view distance
      assert.deepEqual([m.farWrong(short, false, far0 || c.view), m.farWrong(short, true, far1 || c.view)], [null, null], c.at);
      assert.ok(m.farWrong(short, true, far0 || c.view) && m.farWrong(short, false, far1 || c.view) && m.farWrong(short, true, null), `${c.at}: a switch that does nothing is seen`);
    }
    if (c.name === 'Ashstorm') return assert.ok(e0 < 2500 && hidden(46 * 70) < 0.6 && hidden(1050) > 0.2, `${c.at}: the statue, 46 m from the gate, is a shape (${hidden(3220)}), and it is a storm`);
    if (c.name === 'Foggy') return assert.ok(e0 < 3500 && hidden(1050) < 0.2 && hidden(5000) < 0.75, `${c.at}: ${s} to ${e}`);
    assert.ok(s0 > 5000 && s < 2300 && hidden(71 * 70) > 0.5 && hidden(71 * 70) < 0.75, `${c.at}: Godsreach's far gate is pale (${hidden(4970)}), it was sharp to ${s0}`);
  });
});

test('the engine: only where the cell is a room with a sky, whatever ?stormsight says; the page: off, on by request on every tier', opts, () => {
  const rm = readFileSync(join(MW, 'renderingmanager.cpp'), 'utf8');
  srcMatch(rm, /mWebOriginalCityFog && !MWBase::Environment::get\(\)\.getWorld\(\)->isCellExterior\(\)\)\s*share = 1\.f;\s*mFog->setOriginalFog\(share, depth\);/);
  assert.match(readFileSync(join(REPO, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /^web original city fog = false$/m);
  for (const tier of ['low', 'mid', 'high'])
    assert.deepEqual(['', '&cityfog=1'].map((q) => bootPage(`?stream&tier=${tier}${q}`).cfg.get('Fog/web original city fog')), [undefined, 'true'], tier);
});

test('the pictures: every pair is one switch apart and writes the line the scenario reads back', opts, async () => {
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const m: any = await import(LOOKS), names = new Set<string>();
  for (const tier of ['low', 'mid']) {
    const [off, on] = [false, true].map((x) => bootPage(`?stream${m.queryOf(tier, x)}`).text.split('\n'));
    assert.ok(on!.includes(m.LINE) && !off!.includes(m.LINE), tier);
    assert.deepEqual(on!.filter((l) => !off!.includes(l)), [m.LINE], tier);
    for (const v of m.VIEWS) for (const w of m.WEATHERS) for (const x of [false, true]) for (let i = 0; i < m.FRAMES; i++) names.add(m.shotName(tier, v.name, w.name, x, i));
  }
  assert.equal(names.size, 2 * m.VIEWS.length * m.WEATHERS.length * 2 * m.FRAMES, 'no picture written twice');
});
