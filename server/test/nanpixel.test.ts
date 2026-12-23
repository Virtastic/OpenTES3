// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2334 (OT3-3421): a black band ran across Seyda Neen from a townsman's hand. A few pixels of the scene held no
// number (NaN), the god rays' mask multiplied them by 0, which is still none, and the 24 samples toward the light drew them
// out. No pass that reads its neighbours takes such a pixel in any more: god rays, bloom, eye adaptation. The expressions are
// cut from the shaders and worked out here; wasm-build/webgpu/nanpixel-check.mjs runs the real passes in a browser.
// Finding 2335 (OT3-3422): where those pixels came from, a tangent of no length (components/shader/tangents.hpp).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const DIRS = [join(ROOT, 'openmw', 'files', 'data', 'shaders'), join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders')];
const fx = DIRS.every((d) => existsSync(d)) ? {} : { skip: 'openmw/ or fsroot/ is not part of the server image' };
const visitor = join(ROOT, 'openmw', 'components', 'shader', 'shadervisitor.cpp');
const hosttest = join(ROOT, 'wasm-build', 'tangents-hosttest', 'test.cpp');
const engine = existsSync(visitor) && existsSync(hosttest) ? {} : { skip: 'openmw/ or wasm-build/ is not part of the server image' };
const host = Object.keys(engine).length ? engine : spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0 ? {} : { skip: 'no host g++' };

const BAD = [NaN, Infinity, -Infinity];
/** One expression of a shader, for one colour channel (a grey pixel: its luminance is the channel). */
function expression(file: string, re: RegExp, args: string[]): (...a: (number | boolean)[]) => number {
  const code = readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '');
  const m = re.exec(code.replace('dot(texel, vec3(1.0/3.0))) &', 'texel) &')); // grey: the mean is the channel
  assert.ok(m, `${file}: ${re}`);
  return new Function(...args, 'log2', 'max', 'floatBitsToUint', `return ${m[1]!.replace(/vec3\((0\.0)\)/g, '$1').replace(/\b(0x[0-9a-f]+)u\b/g, '$1')};`) as never;
}
const bits = (v: number) => new Uint32Array(Float32Array.of(v).buffer)[0]!;
const run = (f: (...a: never[]) => number, ...a: (number | boolean)[]) => (f as (...x: unknown[]) => number)(...a, Math.log2, Math.max, bits);

test('god rays: a pixel that is no number never enters the mask, and the sky enters it as before', fx, () => {
  for (const d of DIRS) {
    const mask = expression(join(d, 'godrays.omwfx'), /omw_FragColor = vec4\((.*c \* w.*), 1\.0\);/, ['sky', 'c', 'w']);
    const chosen = expression(join(d, 'godrays.omwfx'), /bool sky = ([^;]*);/, ['dist', 'omw', 'lum']);
    const sky = (isSky: boolean, lum: number) => Boolean((chosen as unknown as (...a: unknown[]) => unknown)(isSky ? 1000 : 200, { far: 1000 }, lum, 0, 0, bits));
    const w = (lum: number) => { const t = Math.min(Math.max((lum - 0.6) / 0.4, 0), 1); return t * t * (3 - 2 * t); };
    for (const bad of BAD) for (const above of [true, false]) assert.equal(run(mask, sky(above, bad), bad, w(bad)), 0, `${bad}, sky ${above}`);
    for (const lum of [0, 0.3, 0.6, 0.61, 0.8, 1, 4]) {
      assert.equal(run(mask, sky(true, lum), lum, w(lum)), lum * w(lum), `sky of ${lum}`);
      assert.equal(run(mask, sky(false, lum), lum, w(lum)), 0, `land of ${lum}`);
    }
    // The band itself: every pixel of a row whose 24 taps toward the middle meet the bad one.
    const row = Array.from({ length: 200 }, (_, x) => (x === 20 ? NaN : 0.4));
    const masked = row.map((c) => run(mask, sky(false, c), c, w(c)));
    const rays = row.map((_, x) => { let sum = 0; for (let i = 0; i < 24; i++) sum += masked[Math.round(x - (x * i) / 24)]!; return sum; });
    assert.deepEqual(rays.filter((v) => !Number.isFinite(v)), []);
  }
});

test('bloom and eye adaptation: such a pixel counts as black, every other as before', fx, () => {
  for (const d of DIRS) {
    const bloom = expression(join(d, 'bloomlinear.omwfx'), /texel = (\(floatBitsToUint[^;]*);/, ['texel']);
    const eye = expression(join(d, 'eyeadapt.omwfx'), /sum \+= (log2\([^;]*\));/, ['lum']);
    const log = (lum: number) => run(eye, lum);
    for (const bad of BAD) { assert.equal(run(bloom, bad), 0, `bloom ${bad}`); assert.equal(log(bad), Math.log2(0.0001), `eye ${bad}`); }
    for (const v of [0, 0.00005, 0.0001, 0.02, 0.5, 1, 30]) {
      assert.equal(run(bloom, v), v);
      assert.equal(log(v), Math.log2(Math.max(v, 0.0001)));
    }
    srcMatch(readFileSync(join(d, 'eyeadapt.omwfx'), 'utf8'), /float lum = dot\([^;]*, vec3\(0\.2126, 0\.7152, 0\.0722\)\);[^\n]*\n\s*sum \+=/);
  }
});

test('2335: a tangent of no length gets a direction across the normal, every other stays (tangents.hpp on the host)', host, () => {
  const exe = join(tmpDir('tangents-'), 'tangents');
  execFileSync('g++', ['-std=c++20', '-O2', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), hosttest, '-o', exe], { stdio: ['ignore', 'pipe', 'pipe'] });
  const run1 = spawnSync(exe, [], { encoding: 'utf8' });
  assert.equal(run1.status, 0, run1.stdout.slice(0, 1000));
  srcMatch(run1.stdout, /^0 failure\(s\)$/m);
});

test('2335: the shader visitor mends the tangents it has just made, before a mesh gets them', engine, () => {
  srcMatch(readFileSync(visitor, 'utf8'), /generator->generate\(&sourceGeometry[^;]*;[^;]*?if \(osg::Vec4Array\* tangents = generator->getTangentArray\(\)\)\s*mendTangents\(\*tangents, dynamic_cast<const osg::Vec3Array\*>\(sourceGeometry\.getNormalArray\(\)\)\);\s*sourceGeometry\.setTexCoordArray\(7,/);
});
