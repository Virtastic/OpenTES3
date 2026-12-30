// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1676: per-crossing timing on the [telemetry] line. The engine keeps running totals in
// globalThis.__omwCross (scene.cpp CrossingTimer; NIF/texture misses and physics inserts timed by
// Misc::CrossTiming scopes), objects.lua publishes state.crossState = 'n:ms', and the page prints
// the window's delta as crossN= crossMs= crossSfs= crossNif= crossTex= crossPhys= crossState=, only
// in a window that had a crossing. The server's /clientlog parsers and mp-health.py must tolerate them.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';
import { observeClientDraws, observeClientMemory, observeClientUnderwater, observeClientActorDraws, observePuppetDrift } from '../src/net/http';

const ROOT = join(import.meta.dirname, '..', '..');
const indexPath = join(ROOT, 'play', 'index.html');
const pageOpts = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const page = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
function lib(): { snap: (c: Any, st: Any) => Any; tel: (a: Any, b: Any) => string } {
  const m = /\n function omwCrossSnap\(c, st\)\{[\s\S]*?\n \}\n function omwCrossTelemetry\(a, b\)\{[\s\S]*?\n \}\n/.exec(page);
  assert.ok(m, 'omwCrossSnap and omwCrossTelemetry are defined');
  return new Function(m![0] + '; return { snap: omwCrossSnap, tel: omwCrossTelemetry };')();
}

test('page: no crossing, no fields; the first window (boot load) prints nothing', pageOpts, () => {
  const { snap, tel } = lib();
  const a = snap({ n: 1, ms: 9000, sfs: 4000, nif: 2000, tex: 1500, phys: 300 }, '1:200');
  assert.equal(tel(null, a), '');
  assert.equal(tel(a, snap({ n: 1, ms: 9000, sfs: 4000, nif: 2000, tex: 1500, phys: 300 }, '1:200')), '');
  assert.equal(tel(snap(undefined, undefined), snap(undefined, undefined)), '', 'an older engine: nothing');
});

test('page: a window with crossings prints the delta split, and crossState when the state came', pageOpts, () => {
  const { snap, tel } = lib();
  const a = snap({ n: 1, ms: 9000, sfs: 4000, nif: 2000, tex: 1500, phys: 300 }, '1:200');
  const b = snap({ n: 3, ms: 10300.4, sfs: 4650, nif: 2400.6, tex: 1700, phys: 380 }, '3:540');
  assert.equal(tel(a, b), ' crossN=2 crossMs=1300 crossSfs=650 crossNif=401 crossTex=200 crossPhys=80 crossState=340');
  // The state for the new cell can land in the next window: only crossState there.
  const c = snap({ n: 3, ms: 10300.4, sfs: 4650, nif: 2400.6, tex: 1700, phys: 380 }, '4:700');
  assert.equal(tel(b, c), ' crossState=160');
  const d = snap({ n: 4, ms: 10500, sfs: 4650, nif: 2400.6, tex: 1700, phys: 380 }, '4:700');
  assert.equal(tel(c, d), ' crossN=1 crossMs=200 crossSfs=0 crossNif=0 crossTex=0 crossPhys=0');
});

// OT3-2405: at the first step off the prison ship 1.3 to 3.2 s of the longest frame had no name (live, 10 sessions).
test('OT3-2405 page: the land, paging, objects, bodies and the place left are named when they took time', pageOpts, () => {
  const { snap, tel } = lib();
  const old = { n: 1, ms: 100, sfs: 0, nif: 10, tex: 5, phys: 3 };
  const a = snap({ ...old, land: 10, page: 20, obj: 30, act: 40, out: 50, scr: 60 }, '');
  const b = snap({ n: 2, ms: 2500, sfs: 0, nif: 410, tex: 105, phys: 203, land: 310, page: 620.4, obj: 230, act: 340, out: 50.2, scr: 160 }, '');
  assert.equal(tel(a, b), ' crossN=1 crossMs=2400 crossSfs=0 crossNif=400 crossTex=100 crossPhys=200 crossLand=300 crossPage=600 crossObj=200 crossAct=300 crossScr=100');
});

test('OT3-3253 page: the parts before a change are reported in their own window, also when no change follows', pageOpts, () => {
  const { snap, tel } = lib();
  const a = snap({ n: 2, ms: 1000 }, ''), b = snap({ n: 2, parts: 3, ms: 1240, obj: 90 }, ''), c = snap({ n: 3, parts: 4, ms: 1400, obj: 120 }, '');
  assert.equal(tel(a, b), ' crossN=0 crossMs=240 crossSfs=0 crossNif=0 crossTex=0 crossPhys=0 crossObj=90 crossParts=3');
  assert.equal(tel(b, c), ' crossN=1 crossMs=160 crossSfs=0 crossNif=0 crossTex=0 crossPhys=0 crossObj=30 crossParts=1');
  assert.equal(tel(c, c), '');
});

const CPP = `
#include <components/misc/crosstiming.hpp>
#include <cstdio>
using namespace Misc::CrossTiming;
static void wait(int ms) { std::this_thread::sleep_for(std::chrono::milliseconds(ms)); }
int main() {
  { Scope outside(Land); wait(5); } // no crossing: counts nothing
  begin();
  const Clock::time_point start = Clock::now();
  { Scope land(Land); wait(20); { Scope page(Page); wait(30); { Scope nif(Nif); wait(40); } } }
  { Scope act(Act); wait(10); }
  end();
  const double whole = std::chrono::duration<double, std::milli>(Clock::now() - start).count();
  const double* ms = state().mMs;
  double sum = 0; // counted twice, it would be over the whole
  for (int i = 0; i < PhaseCount; ++i) sum += ms[i];
  std::printf("%d%d%d%d %d%d%d\\n", ms[Land] >= 20, ms[Page] >= 30, ms[Nif] >= 40, ms[Act] >= 10, sum <= whole, ms[Obj] == 0.0, ms[Screen] == 0.0);
}`;
const header = join(ROOT, 'openmw', 'components', 'misc', 'crosstiming.hpp');
const host = { skip: !existsSync(header) ? 'openmw/ is not part of the server image' : spawnSync('g++', ['--version'], { stdio: 'ignore' }).status !== 0 ? 'no host g++' : false };
test('OT3-2405 engine: each part counts its own time only, a model read for the distant land as a model', host, () => {
  const dir = tmpDir('crosstiming-');
  writeFileSync(join(dir, 't.cpp'), CPP);
  execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), join(dir, 't.cpp'), '-o', join(dir, 't')], { stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim(), '1111 111');
});

test('OT3-2405 engine: the parts are timed where the work is, and sent', () => {
  if (!existsSync(header)) return;
  const app = join(ROOT, 'openmw', 'apps', 'openmw');
  const sc = readFileSync(join(app, 'mwworld', 'scene.cpp'), 'utf8');
  const grid = sc.slice(sc.indexOf('void Scene::changeCellGrid('), sc.indexOf('void Scene::addPostponedPhysicsObjects('));
  const land = grid.indexOf('Misc::CrossTiming::Scope crossLand('), load = grid.indexOf('preloadTerrain(pos,'), paged = grid.indexOf('getPagedRefnums(');
  assert.ok(land > 0 && land < load && load < paged, 'the land of the arrival is timed');
  srcMatch(sc, /Misc::CrossTiming::Scope crossOut\(Misc::CrossTiming::Out\)/);
  srcMatch(sc, /Scope crossBody\(\s*ptr\.getClass\(\)\.isActor\(\) \? Misc::CrossTiming::Act : Misc::CrossTiming::Obj\)/);
  const paging = readFileSync(join(app, 'mwrender', 'objectpaging.cpp'), 'utf8');
  srcMatch(paging, /Misc::CrossTiming::Scope crossPage\(Misc::CrossTiming::Page\)/);
  // The engine's loading screen draws whole frames inside the load, and the browser shows none of them (finding 923).
  const screen = readFileSync(join(app, 'mwgui', 'loadingscreen.cpp'), 'utf8');
  srcMatch(screen, /if \(!needToDrawLoadingScreen\(\)\)\s*return;\s*const Misc::CrossTiming::Scope crossScreen\(Misc::CrossTiming::Screen\)/);
  for (const k of ['land', 'page', 'obj', 'act', 'out', 'scr']) assert.ok(sc.includes(`c.${k} = (c.${k} || 0) + $`), `c.${k} is not sent`);
});

test('page: the telemetry line appends the crossing fields from __omwCross and state.crossState', pageOpts, () => {
  srcMatch(page, /var lastCross = null;/);
  srcMatch(page, /\+ omwCrossTelemetry\(lastCross, \(lastCross = omwCrossSnap\(globalThis\.__omwCross, s\.crossState\)\)\)/);
});

test('engine: crossings timed in scene.cpp, misses scoped in the scene and image managers', () => {
  const scene = join(ROOT, 'openmw', 'apps', 'openmw', 'mwworld', 'scene.cpp');
  if (!existsSync(scene)) return;
  const sc = readFileSync(scene, 'utf8');
  assert.equal((sc.match(/const CrossingTimer crossing\([^;]*\); \/\/ OT3-1676/g) ?? []).length, 2, 'changeCellGrid and changeToInteriorCell');
  srcMatch(sc, /globalThis\.__omwCross/);
  const sm = readFileSync(join(ROOT, 'openmw', 'components', 'resource', 'scenemanager.cpp'), 'utf8');
  srcMatch(sm, /Misc::CrossTiming::Scope crossNif\(Misc::CrossTiming::Nif\)/);
  const im = readFileSync(join(ROOT, 'openmw', 'components', 'resource', 'imagemanager.cpp'), 'utf8');
  srcMatch(im, /Misc::CrossTiming::Scope crossTex\(Misc::CrossTiming::Tex\)/);
});

const LINE = '[telemetry] fps=58.0 worstFrameMs=1308 pumps=58 frameMs=9 tier=mid heapMb=900 usedMb=700 draws=410'
  + ' crossN=1 crossMs=1290 crossSfs=640 crossNif=410 crossTex=180 crossPhys=60 crossState=220 uw=0.000 actorDraws=12 actorShadowDraws=3'
  + ' sfsMiss=12 sfsStallMs=640 cell=Balmora';

test('server: the /clientlog parsers read the same values with the crossing fields present', () => {
  assert.equal(observeClientMemory(LINE), 'heap');
  assert.equal(observeClientDraws(LINE), true);
  assert.equal(observeClientUnderwater(LINE), true);
  assert.equal(observeClientActorDraws(LINE), true);
  assert.equal(observePuppetDrift(LINE), false);
});

const script = join(ROOT, 'deploy', 'mp-health.py');
test('mp-health.py: tolerates the fields and sums the crossings', existsSync(script) ? {} : { skip: 'deploy/ is not part of the server image' }, () => {
  const dir = tmpDir('mphealth-cross-');
  const ts = new Date().toISOString();
  const line = (text: string) => JSON.stringify({ ts, level: 'info', event: 'client.log', session: 's1', text });
  const log = join(dir, 'openmw-mp.log');
  writeFileSync(log, [line(LINE), line(LINE.replace('crossN=1', 'crossN=1').replace('crossMs=1290', 'crossMs=710')),
    line('[telemetry] fps=58.0 worstFrameMs=30 pumps=58 frameMs=9 tier=mid cell=Balmora')].join('\n') + '\n');
  const out = execFileSync('python3', [script, '--log', log, '--hours', '1'], { encoding: 'utf8' });
  srcMatch(out, /cell crossings: 2, mean 1000 ms \(StreamFS wait 640, NIF 410, textures 180, physics\/navmesh 60\); server cell state total 440 ms/);
  srcMatch(out, /hitches: 2 visible windows/);
});
