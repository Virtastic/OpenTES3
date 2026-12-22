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
import { execFileSync } from 'node:child_process';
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

test('page: the telemetry line appends the crossing fields from __omwCross and state.crossState', pageOpts, () => {
  srcMatch(page, /var lastCross = null;/);
  srcMatch(page, /\+ omwCrossTelemetry\(lastCross, \(lastCross = omwCrossSnap\(globalThis\.__omwCross, s\.crossState\)\)\)/);
});

test('engine: crossings timed in scene.cpp, misses scoped in the scene and image managers', () => {
  const scene = join(ROOT, 'openmw', 'apps', 'openmw', 'mwworld', 'scene.cpp');
  if (!existsSync(scene)) return;
  const sc = readFileSync(scene, 'utf8');
  assert.equal((sc.match(/const CrossingTimer crossing; \/\/ OT3-1676/g) ?? []).length, 2, 'changeCellGrid and changeToInteriorCell');
  srcMatch(sc, /globalThis\.__omwCross/);
  const sm = readFileSync(join(ROOT, 'openmw', 'components', 'resource', 'scenemanager.cpp'), 'utf8');
  srcMatch(sm, /Misc::CrossTiming::Scope crossNif\(Misc::CrossTiming::Nif\)/);
  const im = readFileSync(join(ROOT, 'openmw', 'components', 'resource', 'imagemanager.cpp'), 'utf8');
  srcMatch(im, /Misc::CrossTiming::Scope crossTex\(Misc::CrossTiming::Tex\)/);
});

const LINE = '[telemetry] fps=58.0 worstFrameMs=1308 pumps=58 frameMs=9 tier=mid heapMb=900 usedMb=700 peakUsedMb=800 draws=410'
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
