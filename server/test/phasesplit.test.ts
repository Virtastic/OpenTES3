// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1825: on slow machines over half of the engine's frame is outside the renderer (live,
// 2026-12-13..22) and no telemetry said which part. The engine keeps running totals of its per-frame
// scopes (phasesplit.hpp), publishes them about once a second as globalThis.__omwPhases, and the page
// prints the window's ms per frame as phases=<name>:<ms>,... largest first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';
import { observeClientDraws, observeClientMemory } from '../src/net/http';

const ROOT = join(import.meta.dirname, '..', '..');
const indexPath = join(ROOT, 'play', 'index.html');
const page = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';
const pageOpts = page ? {} : { skip: 'play/ is not part of the server image' };
const app = join(ROOT, 'openmw', 'apps', 'openmw');
const cxx = (() => { try { execFileSync('g++', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const engOpts = existsSync(app) ? {} : { skip: 'openmw/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
function tel(): (a: Any, b: Any) => string {
  const m = /\n function omwPhaseTelemetry\(a, b\)\{[\s\S]*?\n \}\n/.exec(page);
  assert.ok(m, 'omwPhaseTelemetry is defined');
  return new Function(m![0] + '; return omwPhaseTelemetry;')();
}

test('page: ms per frame of each phase over the window, largest first; idle phases left out', pageOpts, () => {
  const t = tel();
  const a = { n: 100, ms: { upd: 500, rend: 1000, lua: 50, mech: 80, snd: 1 } };
  const b = { n: 200, ms: { upd: 1300, rend: 2250, lua: 70, mech: 480, snd: 2 } };
  assert.equal(t(a, b), ' phases=rend:12.5,upd:8.0,mech:4.0,lua:0.2');
  assert.equal(t(null, b), '', 'the first window (boot) prints nothing');
  assert.equal(t(b, b), '', 'no frames, nothing');
  assert.equal(t(undefined, undefined), '', 'an older engine: nothing');
  assert.equal(t({ n: 1, ms: {} }, { n: 3, ms: { rend: NaN, upd: 4 } }), ' phases=upd:2.0');
});

test('page: the telemetry line appends it, and the server still reads the line', pageOpts, () => {
  srcMatch(page, /\+ omwPhaseTelemetry\(lastPhases, \(lastPhases = globalThis\.__omwPhases \|\| null\)\)/);
  const line = '[telemetry] fps=31.0 frameMs=31 tier=high heapMb=1536 usedMb=700 draws=410 phases=rend:12.5,upd:8.0 cell=X';
  assert.equal(observeClientMemory(line), 'heap');
  assert.equal(observeClientDraws(line), true);
});

test('engine: totals add up per phase and publish about once a second, however slow the frames',
  existsSync(app) && cxx ? {} : { skip: 'needs openmw/ and g++' }, () => {
    const dir = tmpDir('phasesplit-');
    writeFileSync(join(dir, 't.cpp'), `
#include "phasesplit.hpp"
#include <cstdio>
using namespace OMW::PhaseSplit;
int main() {
  add(Render, 10); add(Render, 2.5); add(Lua, 1);
  int pub = 0;
  for (int i = 0; i < 300; ++i) pub += endFrame(100.0 + i / 60.0) ? 1 : 0;   // 5 s at 60 fps
  int slow = 0;
  for (int i = 0; i < 25; ++i) slow += endFrame(200.0 + i / 5.0) ? 1 : 0;    // 5 s at 5 fps
  std::printf("%.1f %.1f %.1f %u %d %d", totals().mMs[Render], totals().mMs[Lua], totals().mMs[Gui], totals().mFrames, pub, slow);
}`);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Werror', '-I', app, join(dir, 't.cpp'), '-o', join(dir, 't')]);
    const [render, lua, gui, frames, pub, slow] = execFileSync(join(dir, 't')).toString().split(' ').map(Number);
    assert.deepEqual([render, lua, gui, frames], [12.5, 1, 0, 325]);
    assert.ok(pub! >= 4 && pub! <= 6, `60 fps published ${pub} times in 5 s`);
    assert.ok(slow! >= 4 && slow! <= 6, `5 fps published ${slow} times in 5 s`);
  });

test('engine: every scope of the frame feeds a phase, plus the update and render traversals', engOpts, () => {
  const prof = readFileSync(join(app, 'profile.hpp'), 'utf8');
  srcMatch(prof, /PhaseSplit::add\(\*phase, /);
  const eng = readFileSync(join(app, 'engine.cpp'), 'utf8');
  srcMatch(eng, /PhaseSplit::Scope phase\(PhaseSplit::Update\);\s*#endif\s*mViewer->eventTraversal\(\);\s*mViewer->updateTraversal\(\);/);
  srcMatch(eng, /PhaseSplit::Scope phase\(PhaseSplit::Render\);\s*#endif\s*mViewer->renderingTraversals\(\);/);
  // Lua runs inline in finishUpdate on the web, so the publish has to come after it.
  assert.ok(eng.indexOf('__omwPhases') > eng.indexOf('mLuaWorker->finishUpdate('), 'published after the Lua update');
});
