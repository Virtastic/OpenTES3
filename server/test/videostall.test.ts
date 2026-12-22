// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 733: a movie clicked away before its first picture made the next one end on its first tick:
// two quick clicks at the logos, and the opening movie of the new game was never seen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(process.cwd(), '..');
const GUI = join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui');
const engine = existsSync(join(GUI, 'windowmanagerimp.cpp')) ? false : 'openmw/ is not in this build context';
const skip = engine || (spawnSync('g++', ['--version'], { stdio: 'ignore' }).status !== 0 ? 'no host g++' : false);

const CPP = `
#include <apps/openmw/mwgui/videostall.hpp>
#include <cstdio>
int main() {
  MWGui::VideoStall s;
  s.begin();                                   // the second logo, clicked away before its first picture
  const bool logo = s.stalled(0, 1000) || s.stalled(0, 1016);
  s.begin();                                   // New Game, a minute later: no picture yet either
  const bool intro = s.stalled(0, 61000) || s.stalled(0, 61050) || s.stalled(7, 61100) || s.stalled(8, 71000);
  const bool wait = s.stalled(8, 80999), end = s.stalled(8, 81000); // its last picture stands for 10 s
  std::printf("%d %d %d %d\\n", logo, intro, wait, end);
}`;

test('733: every movie gets its own ten seconds without a picture', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'vstall-'));
  try {
    writeFileSync(join(dir, 't.cpp'), CPP);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), join(dir, 't.cpp'), '-o', join(dir, 't')], { stdio: ['ignore', 'pipe', 'pipe'] });
    assert.equal(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim(), '0 0 0 1');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('733: the window manager starts the count with the movie and keeps none of its own', { skip: engine }, () => {
  const src = readFileSync(join(GUI, 'windowmanagerimp.cpp'), 'utf8');
  const play = src.slice(src.indexOf('void WindowManager::playVideo('), src.indexOf('void WindowManager::updateVideoPlayback('));
  srcMatch(play, /mVideoStall\.begin\(\)/);
  const tick = src.slice(src.indexOf('void WindowManager::updateVideoPlayback('), src.indexOf('void WindowManager::sizeVideo('));
  srcMatch(tick, /if \(!mVideoStall\.stalled\(mVideoWidget->getFrameCounter\(\), emscripten_get_now\(\)\)\)\s*return;/);
  assert.ok(!/\bstatic\b/.test(tick), 'nothing outlives the movie');
});
