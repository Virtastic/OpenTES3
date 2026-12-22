// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 603: the same movement of the hand turns the view by the same angle, whatever the size of
// the picture. SDL's emscripten backend multiplies every mouse delta by canvas pixels per CSS pixel
// (Emscripten_HandleMouseMove), so the look speed followed the antialiasing setting, the pixel budget
// and the window's size. SDL's arithmetic is modelled here with the page's own omwRenderSize, and
// components/sdlutil/webrelativemotion.hpp is compiled and run on what SDL hands over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { pageFn } from './pagecut';
import { srcMatch } from './srcassert';

const ROOT = join(process.cwd(), '..');
const PAGE = join(ROOT, 'play', 'index.html');
const WRAPPER = join(ROOT, 'openmw', 'components', 'sdlutil', 'sdlinputwrapper.cpp');
const HEADER = join(ROOT, 'openmw', 'components', 'sdlutil', 'webrelativemotion.hpp');
const skip = ![PAGE, WRAPPER].every(existsSync) ? 'play/ or openmw/ is not in this build context'
  : spawnSync('g++', ['--version'], { stdio: 'ignore' }).status !== 0 ? 'no host g++' : false;

// [name, CSS width, CSS height, devicePixelRatio, antialiasing (SSAA) factor]
const SCREENS: Array<[string, number, number, number, number]> = [
  ['1080p', 1920, 1080, 1, 1],
  ['1080p with antialiasing', 1920, 1080, 1, 2],
  ['1080p, a small window', 1100, 700, 1, 1],
  ['4K at 100%, a window', 2200, 1400, 1, 1],
  ['4K at 100%, full screen', 3840, 2160, 1, 1],
  ['a 1440x816 page at 200%', 1440, 816, 2, 1],
  ['a 1440x816 page at 200%, antialiasing', 1440, 816, 2, 2],
];

test('the look speed does not follow the canvas size', { skip }, () => {
  assert.ok(existsSync(HEADER), 'components/sdlutil/webrelativemotion.hpp exists');
  const P: Record<string, any> = {};
  vm.runInNewContext(`${pageFn(readFileSync(PAGE, 'utf8'), 'omwRenderSize')}\nthis.size = omwRenderSize;`, P);
  const rows = SCREENS.map(([, w, h, dpr, ss]) => [w, dpr, P.size(w, h, dpr, 4000000, 5500000, ss).w as number]);
  const cpp = `
#include <components/sdlutil/webrelativemotion.hpp>
#include <cstdio>
int main() {
  const double rows[][3] = { ${rows.map((r) => `{ ${r.join(', ')} }`).join(', ')} };
  for (const auto& r : rows) {
    SDLUtil::WebRelativeMotion motion; double sdlRest = 0; long turned = 0, slow = 0;
    for (int i = 0; i < 1000; ++i) { // SDL: residual += movementX * (window->w / client_w); the int part goes out
      sdlRest += 3 * (r[2] / r[0]); const int rel = static_cast<int>(sdlRest); sdlRest -= rel;
      turned += motion.x(rel, SDLUtil::WebRelativeMotion::scale(r[2], r[0], r[1]));
    }
    for (int i = 0; i < 300; ++i) { // a slow hand: one count a frame, the other way
      sdlRest -= r[2] / r[0]; const int rel = static_cast<int>(sdlRest); sdlRest -= rel;
      slow += motion.x(rel, SDLUtil::WebRelativeMotion::scale(r[2], r[0], r[1]));
    }
    std::printf("%ld %ld\\n", turned, slow);
  }
  std::printf("%g\\n", SDLUtil::WebRelativeMotion::scale(0, 0, 0));
}`;
  const dir = mkdtempSync(join(tmpdir(), 'lookspeed-'));
  try {
    writeFileSync(join(dir, 't.cpp'), cpp);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), join(dir, 't.cpp'), '-o', join(dir, 't')], { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split('\n');
    assert.equal(out.pop(), '1', 'no size yet: the motion passes unchanged');
    SCREENS.forEach(([name, , , dpr], i) => {
      const [turned, slow] = out[i]!.split(' ').map(Number) as [number, number];
      assert.ok(Math.abs(turned - 3000 * dpr) <= 3, `${name}: 3000 counts of the mouse turned ${turned}, not ${3000 * dpr}`);
      assert.ok(Math.abs(slow + 300 * dpr) <= 3, `${name}: 300 single counts turned ${slow}, not ${-300 * dpr}`);
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const src = readFileSync(WRAPPER, 'utf8');
  const pack = src.slice(src.indexOf('InputWrapper::_packageMouseMotion'));
  srcMatch(pack, /packEvt\.xrel = mWebMotion\.x\(packEvt\.xrel, scale\)/);
  srcMatch(pack, /packEvt\.yrel = mWebMotion\.y\(packEvt\.yrel, scale\)/);
});
