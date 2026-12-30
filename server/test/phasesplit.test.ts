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

// OT3-3484: lua was 4.4 to 4.7 ms of the page's frame (2026-12-24) and only the simulator said of what.
test('page (OT3-3484): luaParts= names the parts of Lua, ms per frame, largest first', pageOpts, () => {
  const m = /\n function omwLuaTelemetry\(a, b\)\{[\s\S]*?\n \}\n/.exec(page);
  assert.ok(m, 'omwLuaTelemetry is defined');
  const t = new Function(m![0] + '; return omwLuaTelemetry;')() as (a: Any, b: Any) => string;
  const a = { n: 100, ms: {}, lua: { gc: 0, local: 100, sync: 50, events: 7 } };
  const b = { n: 200, ms: {}, lua: { gc: 1, local: 210, sync: 192.5, events: 68 } };
  assert.equal(t(a, b), ' luaParts=sync:1.43,local:1.10,events:0.61');
  assert.equal(t(null, b), '', 'the first window prints nothing');
  assert.equal(t(b, b), '');
  assert.equal(t({ n: 1, ms: {} }, { n: 2, ms: {} }), '', 'an older engine: nothing');
  srcMatch(page, /\+ omwLuaTelemetry\(lastPhases, globalThis\.__omwPhases\)[^\n]*\n\s*\+ omwPhaseTelemetry\(lastPhases, \(lastPhases = /, 'read before lastPhases moves on');
});

test('engine (OT3-3484): the browser measures the parts of Lua too; what is in none of them is the synchronized update',
  existsSync(app) && cxx ? {} : { skip: 'needs openmw/ and g++' }, () => {
    const dir = tmpDir('luaparts-');
    // <emscripten.h> is not needed by phasesplit.hpp: the define alone chooses the browser's side of it.
    writeFileSync(join(dir, 't.cpp'), `
#define __EMSCRIPTEN__ 1
#include "phasesplit.hpp"
#include <thread>
using namespace OMW::PhaseSplit;
int main() {
  LuaLap lap;
  std::this_thread::sleep_for(std::chrono::milliseconds(20));
  lap.ended(LuaLocal); lap.ended(LuaGlobal);
  const double local = luaParts()[LuaLocal];
  add(Lua, local + luaParts()[LuaGlobal] + 5);
  std::printf("%d %d %.2f", local >= 20, luaParts()[LuaGlobal] < 5, luaSyncMs());
}`);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Werror', '-I', app, join(dir, 't.cpp'), '-o', join(dir, 't')]);
    assert.equal(execFileSync(join(dir, 't')).toString(), '1 1 5.00');
    const eng = readFileSync(join(app, 'engine.cpp'), 'utf8');
    srcMatch(eng, /globalThis\.__omwPhases = p;[\s\S]*globalThis\.__omwPhases\.lua = ms;/);
    srcMatch(eng, /ms\.local = \$6; ms\.global = \$7; ms\.send = \$8; ms\.sync = \$9;/);
  });

test('engine: every scope of the frame feeds a phase, plus the update and render traversals', engOpts, () => {
  const prof = readFileSync(join(app, 'profile.hpp'), 'utf8');
  srcMatch(prof, /PhaseSplit::add\(\*phase, /);
  const eng = readFileSync(join(app, 'engine.cpp'), 'utf8');
  srcMatch(eng, /PhaseSplit::Scope phase\(PhaseSplit::Update\);\s*mViewer->eventTraversal\(\);\s*mViewer->updateTraversal\(\);/);
  srcMatch(eng, /PhaseSplit::Scope phase\(PhaseSplit::Render\);\s*#endif\s*(?:if \(auto\* wgen = SceneUtil::WGen::hooks\(\)\)[^\n]*\n\s*wgen->frameBegins\(\);\s*)?mViewer->renderingTraversals\(\);/); // OT3-2587: the hook counts as rendering
  // Lua runs inline in finishUpdate on the web, so the publish has to come after it.
  assert.ok(eng.indexOf('__omwPhases') > eng.indexOf('mLuaWorker->finishUpdate('), 'published after the Lua update');
  assert.ok(eng.indexOf('globalThis.__omwPhase = {}') > eng.indexOf('mLuaWorker->finishUpdate('), 'OT3-2653: and so is ?perfstats=1');
});

// phases= is an average over 5 s: one frame of a second in it reads as a few ms. The parts of the
// window's longest frame are said on their own (live, 2026-12-13..22: in 232 of the 809 windows with a
// frame over 200 ms neither stream waits nor pipelines made up half of it; 123 changed cell, 109 did not).
test('page: long= names the parts of the longest frame of the window, once', pageOpts, () => {
  const m = /\n function omwLongFrame\(f\)\{[\s\S]*?\n \}\n/.exec(page);
  assert.ok(m, 'omwLongFrame is defined');
  const long = new Function(m![0] + '; return omwLongFrame;')() as (f: Any) => string;
  assert.equal(long({ t: 1240.4, ms: { wrld: 1100.2, lua: 90, gc: 61, rend: 40, upd: 3 } }), ' long=1240/wrld:1100,lua:90,gc:61,rend:40');
  assert.equal(long({ t: 130, ms: { rend: 128, lua: 1.4 } }), ' long=130/rend:128', 'parts under 5 ms are left out');
  assert.equal(long(null), '', 'no long frame, nothing');
  assert.equal(long(undefined), '', 'an older engine: nothing');
  srcMatch(page, /\+ omwLongFrame\(globalThis\.__omwLong\)/);
  srcMatch(page, /globalThis\.__omwLong = null;/, 'the next window starts without it');
});

test('engine: the longest frame over 100 ms since the last publish is kept with its parts',
  existsSync(app) && cxx ? {} : { skip: 'needs openmw/ and g++' }, () => {
    const dir = tmpDir('longframe-');
    writeFileSync(join(dir, 't.cpp'), `
#include "phasesplit.hpp"
#include <cstdio>
using namespace OMW::PhaseSplit;
static void show() { double p[PhaseCount]; double ms = takeLongFrame(p); std::printf("%.0f:%.0f:%.0f:%.0f ", ms, p[World], p[Lua], p[Gc]); }
int main() {
  add(Render, 40); endFrame(1); show();                                      // an ordinary frame
  add(World, 300); add(Lua, 20); add(Gc, 15); endFrame(2);                   // gc is inside lua: not added twice
  add(World, 700); add(Lua, 9); endFrame(3);
  add(World, 200); endFrame(4); show();
  show();                                                                    // taken: gone
  add(World, 99); endFrame(5); show();
  std::printf("%.0f", totals().mMs[World]);
}`);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Werror', '-I', app, join(dir, 't.cpp'), '-o', join(dir, 't')]);
    assert.equal(execFileSync(join(dir, 't')).toString(), '0:0:0:0 709:700:9:0 0:0:0:0 0:0:0:0 1299');
    const eng = readFileSync(join(app, 'engine.cpp'), 'utf8');
    srcMatch(eng, /globalThis\.__omwLong/);
    const lua = readFileSync(join(app, 'mwlua', 'luamanagerimp.cpp'), 'utf8');
    srcMatch(lua, /PhaseSplit::Scope \w+\(OMW::PhaseSplit::Gc\);[^\n]*\n#endif\s*lua_gc\(mLua\.unsafeState\(\), LUA_GCSTEP, steps\);/);
  });

// Finding 2032: the simulator's own frame. Its log had the number of actors and objects and no word of what
// a frame costs: a harness run showed half of it in the Lua thread, and nothing said in what.
test('engine (finding 2032): the sim peer says where its frame went once in 600 frames, a desktop game nothing',
  existsSync(app) && cxx ? {} : { skip: 'needs openmw/ and g++' }, () => {
    const dir = tmpDir('simframe-');
    writeFileSync(join(dir, 't.cpp'), `
#include "phasesplit.hpp"
#include <thread>
using namespace OMW::PhaseSplit;
int main() {
  SimFrame f;
  for (int i = 0; i < 1300; ++i) {
    add(Mechanics, 3); add(Lua, 4); add(Physics, i == 700 ? 61 : 1);
    LuaLap lap;
    if (i == 100) std::this_thread::sleep_for(std::chrono::milliseconds(60));
    lap.ended(LuaEvents); lap.ended(LuaLocal);
    if (const std::string s = f.end(); !s.empty()) std::printf("%d %s\\n", i, s.c_str());
  }
}`);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Werror', '-I', app, join(dir, 't.cpp'), '-o', join(dir, 't')]);
    const run = (env: NodeJS.ProcessEnv) => execFileSync(join(dir, 't'), { env }).toString().trim().split('\n');
    const [one, two, more] = run({ OPENMW_MP_SYSTEM: '1' });
    assert.equal(more, undefined);
    assert.match(one!, /^599 all=8\.00 worst=8\.00 lua=4\.00 mech=3\.00 phys=1\.00 \| lua: gc=0\.00 lists=0\.00 inbound=0\.00 timers=0\.00 events=0\.1\d engine=0\.00 local=0\.00 global=0\.00 send=0\.00$/);
    assert.match(two!, /^1199 all=8\.10 worst=68\.00 lua=4\.00 mech=3\.00 phys=1\.10 \| lua: .*events=0\.00 /, 'each line is its own 600 frames');
    assert.match(run({})[0]!, / events=0\.00 /, 'no clock is read off the sim peer');
    const eng = readFileSync(join(app, 'engine.cpp'), 'utf8');
    srcMatch(eng, /if \(PhaseSplit::enabled\(\)\)[^\n]*\s*\{\s*static PhaseSplit::SimFrame simFrame;[\s\S]*?"\[mp\] sim frame: "/);
    assert.ok(eng.indexOf('SimFrame simFrame') > eng.indexOf('mLuaWorker->finishUpdate('), 'read after the Lua thread is done');
    const lua = readFileSync(join(app, 'mwlua', 'luamanagerimp.cpp'), 'utf8');
    assert.deepEqual([...lua.matchAll(/lap\.ended\(OMW::PhaseSplit::(\w+)\)/g)].map((m) => m[1]),
      ['LuaGc', 'LuaLists', 'LuaInbound', 'LuaTimers', 'LuaEvents', 'LuaEngine', 'LuaLocal', 'LuaGlobal', 'LuaSend']);
  });

// Finding 2213: the simulator stood still for 67 s in one frame, and its log said only the worst time in 600 frames.
test('engine (finding 2213): a frame of 2 s or more is said at once, with what held it',
  existsSync(app) && cxx ? {} : { skip: 'needs openmw/ and g++' }, () => {
    const dir = tmpDir('stoodstill-');
    writeFileSync(join(dir, 't.cpp'), `
#include "phasesplit.hpp"
using namespace OMW::PhaseSplit;
int main() {
  SimFrame f;
  for (int i = 0; i < 1300; ++i) {
    add(Mechanics, 3); add(Lua, 4); add(Gc, 2); add(Physics, 0.5);
    add(World, i == 40 ? 1990 : i == 700 ? 33570 : i == 1199 ? 2100 : 1);
    const std::string line = f.end();
    if (!f.stoodStill().empty()) std::printf("%d %s%s\\n", i, f.stoodStill().c_str(), line.empty() ? "" : " +line");
  }
}`);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Werror', '-I', app, join(dir, 't.cpp'), '-o', join(dir, 't')]);
    assert.deepEqual(execFileSync(join(dir, 't')).toString().trim().split('\n'), [
      '700 all=33577.50 lua=4.00 mech=3.00 world=33570.00 gc=2.00',
      '1199 all=2107.50 lua=4.00 mech=3.00 world=2100.00 gc=2.00 +line',
    ], 'not at 1997.5 ms, once each, also in the frame of the usual line');
    srcMatch(readFileSync(join(app, 'engine.cpp'), 'utf8'),
      /simFrame\.end\(\);[\s\S]{0,200}?if \(!simFrame\.stoodStill\(\)\.empty\(\)\)[^\n]*\s*Log\(Debug::Info\) << "\[mp\] sim stood still in one frame: "/);
  });
