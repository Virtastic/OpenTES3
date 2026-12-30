// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 604: Esc in play must not whip the view round. The browser ends the pointer lock at once, the
// menu opens a quarter of a second later (OT3-326), and in between SDL turns the free cursor's position
// into a motion counted from where its own cursor had drifted during the lock: a jump of up to the whole
// window. SDL_PrivateSendMouseMotion and SDL_PerformWarpMouseInWindow (SDL 2.32.10, SDL_mouse.c) are
// modelled here; components/sdlutil/webrelativemotion.hpp decides which motion is the camera's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(process.cwd(), '..');
const WRAPPER = join(ROOT, 'openmw', 'components', 'sdlutil', 'sdlinputwrapper.cpp');
const skip = !existsSync(WRAPPER) ? 'openmw/ is not in this build context'
  : spawnSync('g++', ['--version'], { stdio: 'ignore' }).status !== 0 ? 'no host g++' : false;

const CPP = `
#include <components/sdlutil/webrelativemotion.hpp>
#include <cstdio>
#include <cstdlib>
#include <algorithm>
struct Sdl { // one axis; the window is 1920 wide, relative mode is on (in play)
  int x = 960, last = 960; bool has = true;
  int motion(bool relative, int v) {
    int rel = 0, pos = v;
    if (relative) { rel = v; pos = last + v; } else if (has) rel = v - last;
    if (!has) { x = v; has = true; }
    x = std::clamp(x + rel, 0, 1919);
    last = relative ? x : pos;
    return rel;
  }
  void windowOpened() { last = x; has = false; } // SDL_SetRelativeMouseMode(false): the warp
};
int main() {
  Sdl sdl; SDLUtil::WebRelativeMotion web; long look = 0;
  auto move = [&](bool locked, int v) { const int rel = sdl.motion(locked, v); if (web.isLook(locked)) look += rel; return rel; };
  // before any lock (a browser that refuses it): the free cursor does turn the view, by its own steps
  move(false, 965); std::printf("%ld ", look); look = 0;
  for (int i = 0; i < 400; ++i) move(true, 6); // turning right for a while
  std::printf("%ld ", look); look = 0;
  // Esc: the cursor comes back where it was before the lock, and the hand still moves
  const int jump = move(false, 700); move(false, 704); move(false, 709);
  std::printf("%d %ld ", jump, look); look = 0;
  move(true, 5); // the click takes the lock back: the camera is the mouse's again
  std::printf("%ld\\n", look);
}`;

test('after Esc the free cursor does not turn the view', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'freecursor-'));
  try {
    writeFileSync(join(dir, 't.cpp'), CPP);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), join(dir, 't.cpp'), '-o', join(dir, 't')], { stdio: ['ignore', 'pipe', 'pipe'] });
    const [unlocked, turned, jump, free, back] = execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split(' ').map(Number);
    assert.equal(unlocked, 5, 'where no lock was ever given, the free cursor is all there is');
    assert.equal(turned, 2400);
    assert.equal(jump, 700 - 1919, "SDL's first free motion counts from where its cursor had drifted");
    assert.equal(free, 0, 'the view turned with no mouse captured');
    assert.equal(back, 5);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const src = readFileSync(WRAPPER, 'utf8');
  const cap = src.slice(src.indexOf('void InputWrapper::capture'), src.indexOf('case SDL_MOUSEWHEEL'));
  srcMatch(cap, /mWebMotion\.isLook\(EM_ASM_INT\(\{ return document\.pointerLockElement \? 1 : 0; \}\) != 0\);/);
  // which motion is judged by the lock it came in under: loadedlook.test.ts (finding 2900) runs the real file
  srcMatch(cap, /const bool look = mWebMotion\.isLook\(evt\.motion\.which != WebRelativeMotion::sFreeCursor\);\s*if \(look \|\| !mWantRelative\)/);
});
