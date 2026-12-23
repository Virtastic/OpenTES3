// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2742: ?lowfog=1, low only. A light weather's fog starts at 0.4 of its end there, not at 0.75: no wall of fog from 6144 to
// 8192. The engine's own function (mwrender/webfog.hpp) is compiled for the host and fed what the page writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { bootPage, hasPage } from './outdoorpage';

const MW = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender');
const opts = hasPage && existsSync(join(MW, 'webfog.hpp')) ? {} : { skip: 'play/ or openmw/ is not part of the server image' };
const START = 'Fog/web early fog start';

/** Each [dlFactor, dlOffset, view distance, fraction] -> the fog's [start, end] before and after, with the page's reference pair. */
function fog(rows: number[][]): { was: number; start: number; end: number }[] | null {
  const cfg = bootPage('?stream&tier=low').cfg, dir = mkdtempSync(join(tmpdir(), 'lowfog-'));
  try {
    writeFileSync(join(dir, 'f.cpp'), `#include "${join(MW, 'webfog.hpp')}"
#include <cstdio>
int main(){ using namespace MWRender::WebFog; const float S=${cfg.get('Fog/distant land fog start')}.f,E=${cfg.get('Fog/distant land fog end')}.f; float f,o,v,x;
 while(std::scanf("%f %f %f %f",&f,&o,&v,&x)==4){ const Range r=distantLandFog(S,E,f,o,v); std::printf("%.3f %.3f %.3f\\n",r.mStart,earlyFogStart(r,f*(1.f-o)*E,x),r.mEnd); } }\n`);
    const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-o', join(dir, 'f'), join(dir, 'f.cpp')], { encoding: 'utf8' });
    if (cc.error) return null;
    assert.equal(cc.status, 0, cc.stderr);
    const out = spawnSync(join(dir, 'f'), [], { input: rows.map((r) => r.join(' ')).join('\n'), encoding: 'utf8' }).stdout;
    return out.trim().split('\n').map((l) => { const [was, start, end] = l.split(' ').map(Number); return { was: was!, start: start!, end: end! }; });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const share = (f: { start: number; end: number }, d: number): number => Math.min(1, Math.max(0, (d - f.start) / (f.end - f.start)));
// weather.cpp's addWeather list: dlFactor, dlOffset / 100.
const LIGHT = { clear: [1, 0], cloudy: [0.9, 0], overcast: [0.7, 0], rain: [0.5, 0.1], thunder: [0.5, 0.2], snow: [0.5, 0.4] };
const THICK = { foggy: [0.2, 0.3], ash: [0.2, 0.5], blight: [0.2, 0.6], blizzard: [0.16, 0.7] };

test('the page writes it for low alone, on request, and not beside the haze', opts, () => {
  const v = (q: string) => { const b = bootPage(`?stream&${q}`); return [b.cfg.get(START), b.fx['lowfog']]; };
  assert.deepEqual(v('tier=low'), [undefined, false]);
  assert.deepEqual(v('tier=low&lowfog=1'), ['0.4', true]);
  for (const q of ['tier=mid&lowfog=1', 'tier=high&lowfog=1', 'tier=low&lowfog=1&volfog=1', 'tier=low&lowfog=1&modernfog=0']) assert.deepEqual(v(q), [undefined, false], q);
});

test('clear weather on low fades over a distance and stays clearer than the original; 0 changes nothing', opts, (t) => {
  const r = fog([[1, 0, 8192, 0.4], [1, 0, 8192, 0]]);
  if (!r) return t.skip('no host C++ compiler');
  assert.deepEqual([r[0]!.was, r[1]!.start, r[0]!.end], [6144, 6144, 8192]);
  assert.ok(Math.abs(r[0]!.start - 3276.8) < 0.1);
  const original = { start: 7168 * 0.31, end: 7168 }; // Land Fog Day Depth of Clear, 0.69
  for (const d of [1024, 2048, 3072, 4096, 5120, 6144, 7168]) assert.ok(share(r[0]!, d) <= share(original, d), `${d} units`);
  assert.equal(share(r[0]!, 3072), 0, 'nothing within 3,072 units, as far as people are drawn');
});

test('no light weather gets clearer than a lighter one, and the thick ones do not change on any view distance', opts, (t) => {
  const light = fog(Object.values(LIGHT).map((w) => [...w, 8192, 0.4]));
  if (!light) return t.skip('no host C++ compiler');
  for (const d of [4096, 5120, 6144, 7168]) for (let i = 1; i < light.length; i++)
    assert.ok(share(light[i]!, d) >= share(light[i - 1]!, d) - 1e-4, `${Object.keys(LIGHT)[i]} at ${d}`);
  for (const vd of [8192, 6144, 4096]) for (const r of fog(Object.values(THICK).map((w) => [...w, vd, 0.4]))!) assert.equal(r.start, r.was);
});

test('it moves without a jump while the weather changes and while the view distance glides', opts, (t) => {
  const mix = Array.from({ length: 201 }, (_, i) => [1 + (0.2 - 1) * i / 200, 0.3 * i / 200, 8192, 0.4]); // clear into fog
  const glide = Array.from({ length: 201 }, (_, i) => [1, 0, 8192 - 4096 * i / 200, 0.4]);
  for (const rows of [mix, glide]) {
    const r = fog(rows);
    if (!r) return t.skip('no host C++ compiler');
    for (let i = 1; i < r.length; i++) {
      assert.ok(Math.abs(r[i]!.start - r[i - 1]!.start) < 150, `step ${i}: ${r[i - 1]!.start} -> ${r[i]!.start}`);
      assert.ok(r[i]!.start < r[i]!.end);
    }
  }
});

test('the engine uses it, and the default is off', opts, () => {
  srcMatch(readFileSync(join(MW, 'fogmanager.cpp'), 'utf8'), /mLandFogStart = WebFog::earlyFogStart\(\s*land,/);
  assert.match(readFileSync(join(MW, '..', '..', '..', 'files', 'settings-default.cfg'), 'utf8'), /^web early fog start = 0$/m);
});
