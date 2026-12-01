// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-841: which screencast frames s866 (wasm-build/mp-scenarios/s866-stalled-read-says-so.mjs)
// compares. The a7c4a005 re-check had no frame in the old fixed early window (tr+200..2700): the
// compositor sent frames at tr+17..183 and then nothing until the fade at tr+2983.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const LIB = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios', '_stallframes.mjs');
const skip = existsSync(LIB) ? false : 'wasm-build/ is not in this build context';

type Shot = { t: number };
interface Lib {
  pickStallFrames: (shots: Shot[], o: { tr: number; tEnd: number; stallMs: number; settleMs?: number; marginMs?: number }) => { early?: Shot; late?: Shot; settled: boolean; fadeFirst?: Shot };
}
const load = async () => await import(pathToFileURL(LIB).href) as Lib;
const TR = 1_000_000;
const at = (offs: number[]): Shot[] => offs.map((o) => ({ t: TR + o }));
const off = (s?: Shot) => (s ? s.t - TR : undefined);

test('OT3-841: the a7c4a005 frames give the last pre-notice frame (183) and the last fade frame (3250)', { skip }, async () => {
  const { pickStallFrames } = await load();
  const shots = at([-67, -50, -34, -17, 0, 17, 33, 50, 67, 83, 100, 117, 133, 150, 167, 183,
    2983, 3017, 3033, 3050, 3067, 3083, 3100, 3117, 3133, 3150, 3167, 3183, 3200, 3217, 3233, 3250]);
  const { early, late } = pickStallFrames(shots, { tr: TR, tEnd: TR + 32730, stallMs: 3000 });
  assert.equal(off(early), 183);
  assert.equal(off(late), 3250);
});

test('OT3-841: a notice that fades in early is what the early frame shows (the latest one before the cutoff)', { skip }, async () => {
  const { pickStallFrames } = await load();
  // The notice fades at tr+600..850 (a bug), so the compositor sends those frames and then nothing.
  const shots = at([17, 33, 50, 600, 617, 633, 650, 667, 700, 750, 800, 850]);
  const { early, late } = pickStallFrames(shots, { tr: TR, tEnd: TR + 30_000, stallMs: 3000 });
  assert.equal(off(early), 850, 'the frame with the notice fully in, so the early/late pixel difference collapses');
  assert.equal(late, undefined, 'and no frame late in the stall either');
});

test('OT3-841: a frame still presenting the page before its last drawn frame is never the reference', { skip }, async () => {
  const { pickStallFrames } = await load();
  const { early } = pickStallFrames(at([-200, -17, 0, 20, 45]), { tr: TR, tEnd: TR + 30_000, stallMs: 3000 });
  assert.equal(early, undefined, 'only frames within settleMs of tr: no honest reference');
  const { early: e2 } = pickStallFrames(at([-200, 20, 60]), { tr: TR, tEnd: TR + 30_000, stallMs: 3000 });
  assert.equal(off(e2), 60);
});

test('OT3-841: frames of the old window still win when the compositor sends them (latest before the cutoff)', { skip }, async () => {
  const { pickStallFrames } = await load();
  const { early, late } = pickStallFrames(at([3290, 17, 1200, 2650, 2750, 2990, 3100, 3250]), { tr: TR, tEnd: TR + 5000, stallMs: 3000 });
  assert.equal(off(early), 2650, '2750 is inside the 300 ms margin before the notice');
  assert.equal(off(late), 3290, 'unsorted input is sorted');
});

test('OT3-841: the stall ending before the cutoff bounds the early frame by its end', { skip }, async () => {
  const { pickStallFrames } = await load();
  const { early, late } = pickStallFrames(at([100, 1500, 2000]), { tr: TR, tEnd: TR + 1800, stallMs: 3000 });
  assert.equal(off(early), 1500, 'the frame at 2000 is after the stall ended');
  assert.equal(late, undefined);
});

test('OT3-887: the fb598a53 frames (one frame at +17, then the fade) fall back to +17, checked against the fade\'s first frame', { skip }, async () => {
  const { pickStallFrames } = await load();
  const shots = at([-313, -280, -146, 17, 2900, 2917, 2933, 2950, 2967, 2983, 3017, 3033, 3050, 3067, 3083, 3100, 3117, 3133, 3150, 3167]);
  const r = pickStallFrames(shots, { tr: TR, tEnd: TR + 32734, stallMs: 3000 });
  assert.equal(off(r.early), 17);
  assert.equal(r.settled, false, 'within settleMs: s866 must check it against the fade\'s first frame');
  assert.equal(off(r.fadeFirst), 2900);
  assert.equal(off(r.late), 3167);
});

test('OT3-887: a settled reference needs no check, and the fallback never hides an early notice', { skip }, async () => {
  const { pickStallFrames } = await load();
  const a7 = pickStallFrames(at([17, 33, 183, 2983, 3250]), { tr: TR, tEnd: TR + 30_000, stallMs: 3000 });
  assert.equal(off(a7.early), 183);
  assert.equal(a7.settled, true);
  assert.equal(a7.fadeFirst, undefined);
  // An early fade sends frames past settleMs before the cutoff: the settled pick takes them.
  const bug = pickStallFrames(at([17, 600, 650, 850, 3200]), { tr: TR, tEnd: TR + 30_000, stallMs: 3000 });
  assert.equal(off(bug.early), 850);
  assert.equal(bug.settled, true);
});

test('OT3-887: no fallback without a fade frame between the cutoff and the late frame', { skip }, async () => {
  const { pickStallFrames } = await load();
  const r = pickStallFrames(at([17, 3200]), { tr: TR, tEnd: TR + 30_000, stallMs: 3000 });
  assert.equal(off(r.late), 3200);
  assert.equal(r.early, undefined, 'the late frame alone: nothing to prove the reference is the frozen screen');
});
