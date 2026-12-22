// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1323: every playing sound was told its volume, pitch, place, direction and speed at each sound update, moved
// or not. The throttle (mwsound/sourcethrottle.hpp) sends what is another value.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const root = join(import.meta.dirname, '..', '..');
const cpp = join(root, 'openmw', 'apps', 'openmw', 'mwsound', 'openaloutput.cpp');
const engine = existsSync(cpp) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = existsSync(cpp) && spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0 ? {} : { skip: 'needs openmw/ and g++' };

test('finding 1323: the host test of the source throttle passes', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'sthrottle-'));
  try {
    const exe = join(dir, 't');
    execFileSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(root, 'openmw'), join(root, 'wasm-build', 'sourcethrottle-hosttest', 'test.cpp'), '-o', exe], { stdio: 'pipe' });
    const run = spawnSync(exe, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, String(run.stdout).slice(-1500));
    assert.match(run.stdout, /345 calls \(old code: 4500\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('finding 1323: updateCommon sends through the throttle, and a source set up anew is told everything', engine, () => {
  const src = readFileSync(cpp, 'utf8');
  const body = (name: string) => { const at = src.indexOf(`void OpenALOutput::${name}(`); assert.ok(at > 0, name); return src.slice(at, src.indexOf('\n    }\n', at)); };
  srcMatch(body('updateCommon'), /mSentSources\.update\(source, finiteOr\(gain, 0\.f\), finiteOr\(pitch, 1\.f\), spos\.ptr\(\), svel\.ptr\(\), al\);/);
  // gain, pitch, place and speed of a source are set nowhere else but where it is set up, which forgets it
  const setters = /alSource(?:f|fv|3f)\([^,]+, AL_(?:GAIN|PITCH|POSITION|DIRECTION|VELOCITY)/g;
  let known = 0;
  for (const f of ['initCommon2D', 'initCommon3D']) {
    srcMatch(body(f), /mSentSources\.forget\(source\);/);
    known += body(f).match(setters)!.length;
  }
  assert.equal(known, 10);
  assert.equal(src.match(setters)!.length, known + 5);
  srcMatch(src, /mSentSources\.clear\(\);[^\n]*\n\s*mSentPos\.invalidate\(\);/);
});

// The page's own OpenAL (emscripten's, cut out of a built openmw.js, with wasm-build/js/omw_al_glue.js as linked) on
// a fake audio context: two worlds hear the same walk, one told everything at each update, one only what changed.
const built = process.env.OMW_OPENMW_JS || join(root, 'play', 'openmw.js');
const page = existsSync(built) && existsSync(cpp) ? {} : { skip: 'needs a built play/openmw.js (or OMW_OPENMW_JS)' };

test('finding 1323: in the page\'s own OpenAL a source told only what changed sounds the same', page, () => {
  const js = readFileSync(built, 'utf8');
  const from = js.indexOf('var AL={') + 7;
  let end = from, depth = 0, quote = '';
  for (; ; end++) {
    const c = js[end]!;
    if (quote) { if (c === '\\') end++; else if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}' && !--depth) break;
  }
  const library = readFileSync(join(root, 'wasm-build', 'js', 'omw_al_glue.js'), 'utf8');
  const world = (all: boolean) => {
    let touched = 0;
    const param = (v = 0) => ({ get value() { touched++; return v; }, set value(x: number) { touched++; v = Math.fround(x); }, peek: () => v });
    const node = (...names: string[]) => ({ connect() {}, disconnect() {}, start() {}, stop() {}, ...Object.fromEntries(names.map(n => [n, param()])) }) as any;
    const audioCtx = {
      currentTime: 1, sampleRate: 48000, listener: node('positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ'),
      createPanner: () => node('positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ'),
      createBufferSource: () => node('playbackRate'), createGain: () => node('gain'),
    };
    // one scope, as the link step places the library's own objects
    const { AL, glue, process_ } = new Function('err', 'location', 'document', 'MainLoop', `
      var omwAlGlue, process_; function addToLibrary(l) { omwAlGlue = l.$omwAlGlue; process_ = l.alcProcessContext; }
      var AL=${js.slice(from, end + 1)};
      ${library}
      omwAlGlue.install(); return { AL, glue: omwAlGlue, process_ };`)((m: string) => assert.fail(m), { search: '' }, { visibilityState: 'visible' }, { timingMode: 0 });
    assert.equal(glue.on, true);
    const ctx: any = { id: 1, audioCtx, listener: { position: [0, 0, 0], velocity: [0, 0, 0], direction: [0, 1, 0], up: [0, 0, 1] }, sources: [], distanceModel: 53252, sourceDistanceModel: false, dopplerFactor: 1, speedOfSound: 343.3, hrtf: false, gain: node('gain'), err: 0 };
    AL.currentCtx = ctx; AL.contexts[1] = ctx;
    const buf = { id: 7, refCount: 1, audioBuf: { duration: 1e6 }, channels: 1, bytesPerSample: 2, frequency: 48000, length: 1 };
    AL.buffers[7] = buf;
    for (const id of [1, 2, 3]) {
      ctx.sources[id] = {
        context: ctx, id, type: 4136, state: 4113, bufQueue: [buf], audioQueue: [], looping: true, pitch: 1, dopplerShift: 1, relative: false,
        refDistance: 100, maxDistance: 4000, rolloffFactor: 1, position: [0, 0, 0], velocity: [0, 0, 0], direction: [0, 0, 0], coneOuterGain: 0, coneInnerAngle: 360, coneOuterAngle: 360,
        distanceModel: 53252, spatialize: 1, get playbackRate(): number { return this.pitch * this.dopplerShift; }, bufsProcessed: 0, bufStartTime: Number.NEGATIVE_INFINITY, bufOffset: 0, gain: node('gain'), panner: null,
      };
      AL.initSourcePanner(ctx.sources[id]);
    }
    const told = new Map<string, string>();
    const tell = (id: number, what: number, v: number | number[]) => {
      const k = `${id}/${what}`, x = JSON.stringify(v);
      if (!all && told.get(k) === x) return;
      told.set(k, x);
      AL.setSourceParam('alSource', id, what, v);
    };
    return {
      ctx, touched: () => { const n = touched; touched = 0; return n; },
      update(f: number) {
        const at = [[500, 40, 10], [900 + (f < 60 ? 8 * f : 480), 5, 10], [-300, 700, 0]];
        const speed = [[0, 0, 0], [f < 60 ? 240 : 0, 0, 0], [0, 0, 0]];
        for (const id of [1, 2, 3]) {
          tell(id, 4106, id === 3 ? Math.min(1, f / 30) : 0.5);
          tell(id, 4099, id === 3 ? 0.75 : 1);
          tell(id, 4100, at[id - 1]!); tell(id, 4101, [0, 0, 0]); tell(id, 4102, speed[id - 1]!);
          if (f === 0) AL.setSourceState(ctx.sources[id], 4114);
        }
        // the player stands still, walks, and stands again
        if (f >= 20 && f < 90) { ctx.listener.position = [f * 6, f, 0]; ctx.listener.velocity = [180, 30, 0]; AL.updateListenerSpace(ctx); }
        process_(1);
      },
      heard: () => ctx.sources.filter(Boolean).map((s: any) => ({
        state: s.state, rate: s.playbackRate, shift: s.dopplerShift, gain: s.gain.gain.peek(), played: s.audioQueue.map((a: any) => a.playbackRate.peek()),
        at: ['positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ'].map(k => s.panner[k].peek()),
      })),
    };
  };
  const before = world(true), now = world(false);
  let a = 0, b = 0, stillA = 0, stillB = 0;
  for (let f = 0; f < 120; f++) {
    before.update(f); now.update(f);
    const x = before.touched(), y = now.touched();
    a += x; b += y;
    if (f >= 100) { stillA += x; stillB += y; }
    assert.deepEqual(now.heard(), before.heard(), `update ${f}`);
    assert.equal(now.ctx.err, 0);
  }
  console.log(`# audio parameters touched: ${a} before, ${b} now; nobody moving, 20 updates: ${stillA} before, ${stillB} now`);
  assert.ok(stillA > 0);
  assert.equal(stillB, 0);
  assert.ok(b < a / 2);
});
