// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2791 (?roomshape=1): a dark room's lift to the minimum interior brightness goes to its directional light too, so it
// keeps the shape it was recorded with. OT3-2792 (?lavalight=1): lava indoors lights the rock around it. The engine's own function (sceneutil/webclamps.hpp) is compiled for the host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const OMW = join(import.meta.dirname, '..', '..', 'openmw');
const opts = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(OMW, ...p), 'utf8');

/** Runs `body`, which reads stdin and prints, with `header` of components/sceneutil; null without a host compiler. */
function host(header: string, body: string, input: string): string[] | null {
  const dir = mkdtempSync(join(tmpdir(), 'roomlooks-'));
  try {
    writeFileSync(join(dir, 'f.cpp'), `#include "${join(OMW, 'components', 'sceneutil', header)}"\n#include <cstdio>\n#include <iostream>\n#include <string>\n#include <vector>\n${body}\n`);
    const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-o', join(dir, 'f'), join(dir, 'f.cpp')], { encoding: 'utf8' });
    if (cc.error) return null;
    assert.equal(cc.status, 0, cc.stderr);
    return spawnSync(join(dir, 'f'), [], { input, encoding: 'utf8' }).stdout.trim().split('\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const F = 0.25; // the page's minimum interior brightness
/** Each [ambient, directional, strongest channel] -> the two factors. */
function shape(rows: number[][]): { ambient: number; directional: number }[] | null {
  const out = host('webclamps.hpp', `int main(){ float a,d,s,m; while(std::cin>>a>>d>>s>>m){ const auto r=SceneUtil::WebClamps::roomShape(a,d,s,m); std::printf("%.6f %.6f\\n",r.mAmbient,r.mDirectional); } }`,
    rows.map((r) => [...r, F].join(' ')).join('\n'));
  return out && out.map((l) => { const [ambient, directional] = l.split(' ').map(Number); return { ambient: ambient!, directional: directional! }; });
}
// Medians of the retail interiors, as luminance: ambient, directional.
const ROOMS: Record<string, [number, number]> = { cave: [0.059, 0.102], tomb: [0.176, 0.169], dwemer: [0.039, 0.084], daedric: [0.06, 0.098],
  stronghold: [0.059, 0.087], telvanni: [0.199, 0.179], sewer: [0.103, 0.103], vivec: [0.216, 0.179] };

test('a dark room gets back a share of its shape, and on average over all directions it is as bright as before', opts, (t) => {
  const names = Object.keys(ROOMS), got = shape(names.map((n) => [...ROOMS[n]!, ROOMS[n]![1]]));
  if (!got) return t.skip('no host C++ compiler');
  names.forEach((n, i) => {
    const [a, d] = ROOMS[n]!, r = got[i]!, amb = F * r.ambient, dir = d * r.directional;
    assert.ok(Math.abs(amb + dir / 4 - (F + d / 4)) < 1e-4, `${n}: the mean`);
    assert.ok(dir / amb > d / F && dir / amb <= d / a + 1e-3, `${n}: ${(d / F).toFixed(2)} -> ${(dir / amb).toFixed(2)}, recorded ${(d / a).toFixed(2)}`);
    assert.ok(amb >= 0.7 * F - 1e-6, `${n}: what faces away stays readable`);
    if (['cave', 'dwemer', 'daedric', 'stronghold'].includes(n)) assert.ok(dir / d > 2, `${n}: the change can be seen`);
  });
});

test('no glare, no jump at the minimum, and nothing at all for a lit room or one without a directional light', opts, (t) => {
  const steps = Array.from({ length: 251 }, (_, i) => i / 1000);
  const rows = [0.02, 0.1, 0.3, 0.6, 1].flatMap((d) => [1, 3, 10].flatMap((k) => steps.map((a) => [a, d, Math.min(1, d * k)])));
  const got = shape([...rows, [0.25, 0.2, 0.2], [0.4, 0.2, 0.2], [0.1, 0, 0], [0, 0, 0]]);
  if (!got) return t.skip('no host C++ compiler');
  for (const r of got.splice(rows.length)) assert.deepEqual(r, { ambient: 1, directional: 1 });
  rows.forEach(([a, d, s], i) => {
    const r = got[i]!, at = `${a}/${d}/${s}`;
    assert.ok(r.ambient >= 0.7 - 1e-5 && r.ambient <= 1 + 1e-5 && r.directional >= 1 - 1e-5, at);
    assert.ok(d! * r.directional <= Math.max(d!, 0.5) + 1e-4 && s! * r.directional <= 1 + 1e-4, `${at}: glare`);
    if (a! > 0) assert.ok(Math.abs(r.ambient - got[i - 1]!.ambient) < 0.05, `${at}: a step`);
    if (a === 0.25) assert.ok(Math.abs(r.ambient - 1) < 1e-4, `${at}: at the minimum`);
  });
});

test('the engine: only in a room it lifts, highlights and what metal mirrors as before, off by default', opts, () => {
  const rm = read('apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  const fn = /void RenderingManager::configureAmbient\([\s\S]*?\n {4}\}\n/.exec(rm)?.[0] ?? '';
  srcMatch(fn, /if \(relativeLuminance < minimumAmbientLuminance\)[\s\S]*?if \(Settings::shaders\(\)\.mWebRoomShape\)[\s\S]*?WebClamps::roomShape\(/);
  srcMatch(fn, /const osg::Vec4f specular = diffuse;\s[\s\S]*mRoomFill = osg::Vec3f\(\);[\s\S]*setSunColour\(diffuse, specular, 1\.f\);/);
  srcMatch(rm, /const osg::Vec3f room = ambient \+ mRoomFill;[\s\S]*?!exposed\s*\? room[\s\S]*?\(exposed \? ambient : room\) \* 0\.5f\)/);
  srcMatch(read('files', 'settings-default.cfg'), /\nweb room shape = false\n/);
});

test('OT3-2792: from a quarter of its radius on, a lava light is nearer to the original\'s than the clamp for model-less lights leaves it', opts, (t) => {
  const at = [0.25, 0.3, 0.4, 0.5, 0.7]; // distance in radii; interior lamps fall off with 3 / radius
  const out = host('webclamps.hpp', 'int main(){ float x; while(std::cin>>x) std::printf("%.4f %.4f\\n",1.f/(SceneUtil::WebClamps::sLavaConstantAttenuation+3.f*x),1.f/(SceneUtil::WebClamps::sModellessConstantAttenuation+3.f*x)); }', at.join('\n'));
  if (!out) return t.skip('no host C++ compiler');
  out.forEach((l, i) => {
    const [now, before] = l.split(' ').map(Number), original = Math.min(1, 1 / (3 * at[i]!));
    assert.ok(now! <= original && now! >= original * 0.76, `${at[i]}: ${now}, the original ${original}`);
    assert.ok(Math.abs(now! - original) < Math.abs(before! - original), `${at[i]}: nearer than ${before}`);
  });
});

test('OT3-2792: only the lights for molten rock, only indoors, only with the look on', opts, () => {
  const s = read('components', 'sceneutil', 'lightutil.cpp');
  srcMatch(s, /return esmLight\.mLava && !esmLight\.mNegative && !isExterior && Settings::shaders\(\)\.mWebLavaLight;/);
  srcMatch(s, /if \(isLavaLamp\(esmLight, isExterior\)\)\s*light->setConstantAttenuation\(WebClamps::sLavaConstantAttenuation\);\s*else if \(esmLight\.mModelless/);
  srcMatch(s, /\(!esmLight\.mModelless \|\| isLavaLamp\(esmLight, isExterior\)\)/);
  srcMatch(read('components', 'sceneutil', 'lightcommon.cpp'), /mLava = mModelless && light\.mId\.contains\("lava"\);/);
  srcMatch(read('files', 'settings-default.cfg'), /\nweb lava light = false\n/);
});
