// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The pure halves of s2093 and s2094 (findings 826-829: no freeze and no hole while a new thing is prepared): a run
// costs an engine bake, so what they judge by is checked here. Skips without wasm-build/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const DIR = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios');
const opts = existsSync(join(DIR, '_smooth.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
type Hitch = { ms: number; causes: string[] };
type Seen = { a: { play: { frames: number }; hitches: Hitch[] }; h: { frames: number; holed: number; longestMs: number; wholeMs: number } };
type Lib = { HOLES: string; RECORD: string; holesOf: (l: number[]) => Seen['h']; smoothProblems: (w: string, s: Seen, l?: object) => string[] };
const lib = async () => await import(join(DIR, '_smooth.mjs')) as Lib;

test('_smooth: holes are counted per WebGPU frame, with the longest stretch and the whole time at the end', opts, async () => {
  const { holesOf } = await lib();
  assert.deepEqual(holesOf([]), { frames: 0, holed: 0, longestMs: 0, wholeMs: 0 });
  assert.deepEqual(holesOf([0, 0, 100, 1, 200, 1, 300, 0, 400, 1, 500, 0, 900, 0]), { frames: 7, holed: 3, longestMs: 200, wholeMs: 500 });
  assert.deepEqual(holesOf([0, 0, 100, 1, 700, 1]), { frames: 3, holed: 2, longestMs: 600, wholeMs: 0 }); // never whole again
});

test('_smooth: a freeze fails, a file on its way and the loading screen do not count', opts, async () => {
  const { smoothProblems } = await lib();
  const seen = (hitches: Hitch[], wholeMs = 5000, frames = 300): Seen => ({ a: { play: { frames }, hitches }, h: { frames, holed: 2, longestMs: 60, wholeMs } });
  assert.deepEqual(smoothProblems('x', seen([{ ms: 180, causes: ['unattributed'] }]), { wholeAtEndMs: 2000 }), []);
  assert.deepEqual(smoothProblems('x', seen([{ ms: 4000, causes: ['asset-fetch'] }, { ms: 2000, causes: ['loading-screen'] }])), []);
  assert.equal(smoothProblems('x', seen([{ ms: 1400, causes: ['door-load'] }])).length, 1);
  assert.equal(smoothProblems('x', seen(Array.from({ length: 11 }, () => ({ ms: 120, causes: ['unattributed'] })))).length, 1);
  assert.equal(smoothProblems('x', seen([], 300), { wholeAtEndMs: 2000 }).length, 1);
  assert.equal(smoothProblems('x', seen([], 5000, 0)).length, 1); // nothing was recorded: not a pass
});

test('_smooth: the recorder takes one entry per WebGPU frame once the engine runs, by names the engine exports', opts, async () => {
  const { HOLES, RECORD } = await lib();
  let raf: ((t: number) => void) | null = null;
  let frames = 0, hole = 0;
  const win: Record<string, unknown> = {};
  vm.runInNewContext(HOLES, { window: win, requestAnimationFrame: (f: (t: number) => void) => { raf = f; } });
  const step = (t: number) => raf!(t);
  step(0); // no Module yet
  const mod: Record<string, unknown> = { _omw_webgpu_frames: () => frames, _omw_wgpu_picture_waiting: () => hole };
  win['Module'] = mod;
  step(10); // the runtime is not up: a call would abort it
  mod['__omwRunning'] = 1;
  step(20); step(30); // one frame, seen twice
  frames = 1; hole = 1; step(40);
  assert.deepEqual([...(win['__omwHoles'] as number[])], [20, 0, 40, 1]);
  new vm.Script(RECORD);
  const wg = (f: string) => readFileSync(join(DIR, '..', 'webgpu', f), 'utf8');
  assert.ok(wg('wgpu_scene.cpp').includes('EMSCRIPTEN_KEEPALIVE int omw_wgpu_picture_waiting()'));
  assert.ok(wg('omw_webgpu.cpp').includes('EMSCRIPTEN_KEEPALIVE double omw_webgpu_frames()'));
  assert.ok(wg('wgpu_scene.cpp').includes('wgrealgl') || wg(join('osg', 'osg_wgpu_bridge.cpp')).includes('wgrealgl'));
  for (const s of ['s2093-webgpu-smooth-balmora.mjs', 's2094-webgpu-whole-behind-a-door.mjs'])
    assert.equal(typeof (await import(join(DIR, s)) as { default: unknown }).default, 'function', s);
});
