// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1127: a coarser picture while the graphics card is what makes the frames long: only then, in two large steps,
// not back up at once, never against a size the player picked. The page's own code (DYNRES) against a made-up card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { srcMatch } from './srcassert';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PAGE = join(ROOT, 'play/index.html');
const opts = { skip: existsSync(PAGE) ? false : 'play/ is not part of the server image' };
const html = existsSync(PAGE) ? readFileSync(PAGE, 'utf8') : '';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = (): Any => {
  const m = /\/\*DYNRES\*\/([\s\S]*?)\/\*END DYNRES\*\//.exec(html);
  assert.ok(m, 'DYNRES block present');
  return new Function('append', 'omwFxSearch', `${m[1]}; return { omwDynResConf, omwDynResNew, omwDynResStep, omwDynResTick, omwDynResTelemetry };`)(
    () => undefined, (s: string, off?: string[]) => (off?.includes('dynres') && !/dynres=/.test(s) ? `${s}${s ? '&' : '?'}dynres=0` : s));
};

// A machine: `main` ms of engine a frame, a card that needs `px` ms for the pixels at full size and `fix` for the rest.
// The screen shows a frame every 16.7 ms at best. The card's clock is a mean of 5 s, given out every 5 s, or none.
interface Box { main: number; px: number; fix: number; clock?: boolean }
function play(L: Any, box: (t: number) => Box, secs: number, search = '', tier = 'low', lines = 1080, away: (t: number) => boolean = () => false): Any {
  const s = L.omwDynResNew(L.omwDynResConf(search, tier, true), 0);
  const log: string[] = [], limit: boolean[] = [], sizes: number[] = [];
  let sum = 0, n = 0, gpuMs: number | null = null, win = 0;
  for (let i = 1; i <= secs; i++) {
    const b = box(i), card = b.fix + b.px * s.scale * s.scale;
    const ms = Math.max(1000 / 60, b.main, card);
    sum += card; n++;
    const at = s.scale;
    if (L.omwDynResStep(s, { t: i * 1000, ms, main: b.main, card: gpuMs, px: 0, win, lines, hidden: away(i) })) log.push(`${i}:${at}>${s.scale}`);
    limit.push(s.limit); sizes.push(s.scale);
    if (i % 5 === 0) { gpuMs = b.clock === false ? null : sum / n; sum = n = 0; win++; }
  }
  return { s, log, limit, sizes };
}

test('who gets it: nobody unasked; low when the server asks, a switch off, on and at one size, ?rs= leaves it off', opts, () => {
  const { omwDynResConf } = lib();
  const is = (search: string, tier: string, on = true): string => { const c = omwDynResConf(search, tier, on); return `${c.mode} ${c.scale}`; };
  for (const tier of ['low', 'mid', 'high']) assert.equal(is('', tier, false), 'off 1', tier);
  assert.equal(is('?dynres=1', 'low', false), 'auto 1'); assert.equal(is('?dynres=0.6', 'low', false), 'fixed 0.6');
  assert.equal(is('', 'low'), 'auto 1');
  assert.equal(is('', 'mid'), 'off 1'); assert.equal(is('', 'high'), 'off 1');
  assert.equal(is('?dynres=0', 'low'), 'off 1'); assert.equal(is('?tier=high&dynres=1', 'high'), 'auto 1');
  assert.equal(is('?dynres=0.75&x=1', 'high'), 'fixed 0.75'); assert.equal(is('?dynres=0.05', 'high'), 'off 1');
  assert.equal(is('?rs=0.5', 'low'), 'off 1');
});

for (const clock of [true, false]) {
  test(`a slow card gets fewer pixels, and it stays there (${clock ? 'with' : 'without'} a clock)`, opts, () => {
    const { s, log } = play(lib(), () => ({ main: 13, px: 40, fix: 4, clock }), 600);
    assert.equal(s.scale, 0.75); // 4 + 40 * 0.5625 = 26.5 ms
    assert.ok(log.length <= 1 || !clock, log.join(' ')); // by the clock it knows that full size will not fit
    assert.ok(log.length <= 9, log.join(' ')); // without one it may only try, less and less often
  });
}

test('a very slow card goes to the last step at once, not through the middle one', opts, () => {
  const { log } = play(lib(), () => ({ main: 20, px: 90, fix: 5 }), 120);
  assert.equal(log.length, 1, log.join(' ')); srcMatch(log[0]!, /:1>0\.6$/);
});

test('a small window is not made smaller than 400 lines', opts, () => {
  assert.equal(play(lib(), () => ({ main: 20, px: 90, fix: 5 }), 120, '', 'low', 600).s.scale, 0.75);
  assert.equal(play(lib(), () => ({ main: 20, px: 90, fix: 5 }), 120, '', 'low', 500).s.scale, 1);
});

test('a slow processor keeps its picture, and the view distance is never held', opts, () => {
  for (const clock of [true, false]) {
    const r = play(lib(), () => ({ main: 50, px: 15, fix: 3, clock }), 300);
    assert.equal(r.log.length, 0, r.log.join(' ')); assert.ok(!r.limit.includes(true));
  }
});

test('a steady 30 or 60 frames are left alone on low; on mid the line is 22 ms', opts, () => {
  assert.equal(play(lib(), () => ({ main: 10, px: 30, fix: 3.3 }), 300).log.length, 0);
  assert.equal(play(lib(), () => ({ main: 10, px: 30, fix: 3.3 }), 300, '?dynres=1', 'mid').s.scale, 0.75);
});

test('frames that fewer pixels do not help: sharp again, and longer each time before the next try', opts, () => {
  const { s, log } = play(lib(), () => ({ main: 13, px: 1, fix: 45 }), 1800);
  assert.equal(s.scale, 1);
  const tries = log.filter((l: string) => /:1>/.test(l)).map((l: string) => parseInt(l, 10));
  assert.ok(tries.length >= 3 && tries.length <= 5, log.join(' '));
  assert.ok(tries[2]! - tries[1]! > 1.7 * (tries[1]! - tries[0]!), log.join(' '));
});

test('up again when the sharper picture would fit with room, after a wait; no flicker at a door', opts, () => {
  const slow = { main: 13, px: 40, fix: 4 }, quick = { main: 10, px: 12, fix: 2 };
  const { log } = play(lib(), (t) => (t < 60 ? slow : quick), 200);
  assert.equal(log.length, 2, log.join(' '));
  assert.ok(parseInt(log[1]!, 10) >= 60 + 20, log.join(' '));
  // in and out of a shop every 15 s for ten minutes: one change
  const door = play(lib(), (t) => (Math.floor(t / 15) % 2 ? quick : slow), 600);
  assert.ok(door.log.length <= 1, door.log.join(' '));
  // a place that needs just over what fits: it stays down rather than going to and fro
  assert.ok(play(lib(), () => ({ main: 13, px: 33, fix: 3 }), 1200).log.length <= 1);
});

test('the view distance is asked to wait while the picture can still give, and no longer', opts, () => {
  const r = play(lib(), () => ({ main: 13, px: 40, fix: 4 }), 200);
  const at = parseInt(r.log[0]!, 10);
  assert.equal(r.limit[at - 2], true, 'a second before the change'); assert.equal(r.limit[at + 2], true, 'while it is judged');
  assert.ok(!r.limit.slice(at + 12).includes(true), 'then free');
  // at the last step and still slow: the land may try
  const worst = play(lib(), () => ({ main: 20, px: 150, fix: 10 }), 300);
  assert.equal(worst.s.scale, 0.6); assert.equal(worst.limit[299], false);
});

test('a step is judged by what the player saw after it: not by the first second back in the tab, nor by one door', opts, () => {
  const slow = { main: 13, px: 40, fix: 4 };
  for (const clock of [true, false]) {
    const at = parseInt(play(lib(), () => ({ ...slow, clock }), 60).log[0]!, 10);
    // ten seconds in another tab right after the step, and a long second on coming back
    const tab = play(lib(), (t) => ({ ...slow, clock, main: t === at + 11 ? 60 : 13 }), at + 40, '', 'low', 1080, (t) => t > at && t <= at + 10);
    assert.deepEqual([tab.log.length, tab.s.undone, tab.s.scale], [1, 0, 0.75], tab.log.join(' '));
    // one second at a door, short enough not to count as a load
    const door = play(lib(), (t) => ({ ...slow, clock, main: t === at + 4 ? 240 : 13 }), at + 40);
    assert.deepEqual([door.log.length, door.s.undone, door.s.scale], [1, 0, 0.75], door.log.join(' '));
  }
});

test('frames of over 250 ms ever after a step: the size stays, and the land may try after 20 seconds', opts, () => {
  const at = parseInt(play(lib(), () => ({ main: 13, px: 40, fix: 4 }), 60).log[0]!, 10);
  const r = play(lib(), (t) => (t <= at ? { main: 13, px: 40, fix: 4 } : { main: 300, px: 40, fix: 4 }), at + 60);
  assert.equal(r.log.length, 1, r.log.join(' ')); assert.equal(r.s.scale, 0.75);
  assert.equal(r.limit[at + 15], true, 'a load of 15 seconds keeps the judgement open');
  assert.ok(!r.limit.slice(at + 20).includes(true), 'then free');
});

test('a start, a load and a hidden tab say nothing', opts, () => {
  const L = lib(), s = L.omwDynResNew(L.omwDynResConf('', 'low', true), 0);
  const v = { ms: 60, main: 10, card: 55, px: 0, win: 1, lines: 1080, hidden: false };
  for (let t = 1000; t < 15000; t += 1000) assert.equal(L.omwDynResStep(s, { ...v, t }), false);
  for (let t = 15000; t < 40000; t += 1000) assert.equal(L.omwDynResStep(s, { ...v, t, ...(t % 2000 ? { hidden: true } : { ms: 900 }) }), false);
  assert.equal(s.scale, 1); assert.equal(s.limit, false);
});

test('the page tells the engine once a change, minds a resolution picked in Options, and says what it did', opts, () => {
  const L = lib(), calls: string[] = [];
  let took = 1;
  const M = { __omwRuntimeUp: true, __omwRunning: 1, _omw_set_load_scale: (k: number, l: number) => { calls.push(`${k}/${l}`); return took; } };
  const g: Any = { __omwFxOn: ['dynres'], __omwTier: { tier: 'low' }, __renderH: 1080, __omwRenderer: { chosen: 'webgpu' }, __omwWgpuPerf: { frame: 1, gpuMs: 40, gpuScene: 35, gpuPost: 3 } };
  const run = (from: number, to: number): void => { for (let i = from; i <= to; i++) L.omwDynResTick(i * 1000, 52, 12, M, g, '', false); };
  run(1, 15); assert.deepEqual(calls, [], 'nothing to say at full size');
  run(16, 22); assert.equal(calls[0], '1/1', 'the land waits first'); assert.equal(calls.at(-1), '0.75/1');
  assert.equal(L.omwDynResTelemetry(g.__omwDynRes), ' res=0.75/1/0/0');
  took = 0; run(23, 30);
  assert.equal(g.__omwDynRes.scale, 1); assert.equal(L.omwDynResTelemetry(g.__omwDynRes), ' res=picked');
  const n = calls.length; run(31, 60); assert.equal(calls.length, n, 'and never again');
  // off: not a call, not a field
  for (const off of [{ __omwTier: { tier: 'low' } }, { __omwFxOn: ['dynres'], __omwTier: { tier: 'low' }, __omwFx: { off: ['dynres'] } }] as Any[]) {
    L.omwDynResTick(1000, 90, 5, M, off, '', false);
    assert.equal(calls.length, n); assert.equal(L.omwDynResTelemetry(off.__omwDynRes), '');
  }
  // one size, held
  const held: Any = { __omwTier: { tier: 'high' } }; took = 1;
  L.omwDynResTick(1000, 16, 5, M, held, '?dynres=0.6', false);
  assert.equal(calls.at(-1), '0.6/0');
  // an older engine
  L.omwDynResTick(1000, 90, 5, { __omwRuntimeUp: true, __omwRunning: 1 }, {}, '', false);
});

test('its line and aim are the view distance\'s', { skip: opts.skip || !existsSync(join(ROOT, 'openmw')) ? 'play/ or openmw/ absent' : false }, () => {
  const lua = readFileSync(join(ROOT, 'openmw/files/data/scripts/mp/viewdistctl.lua'), 'utf8');
  const num = (k: string): number => { const m = new RegExp(`^M\\.${k} = (?:1 / )?([\\d.]+)`, 'm').exec(lua); assert.ok(m, k); return Number(m[1]); };
  const { omwDynResConf } = lib(), low = omwDynResConf('', 'low'), high = omwDynResConf('', 'high');
  assert.ok(Math.abs(low.aim - 1000 / num('LOW_TARGET')) < 1e-9); assert.ok(Math.abs(low.line - low.aim * (1 + num('LOW_DOWN_OVER'))) < 0.1);
  assert.equal(high.aim, 1000 / num('TARGET')); assert.ok(Math.abs(high.line - high.aim * (1 + num('DOWN_OVER'))) < 1e-9);
});

test('the engine: never a saved setting, the water keeps its textures, a memory step and this one multiply', { skip: existsSync(join(ROOT, 'openmw')) ? false : 'openmw/ is not part of the server image' }, () => {
  const src = (p: string): string => readFileSync(join(ROOT, 'openmw', p), 'utf8');
  const engine = src('apps/openmw/engine.cpp'), at = engine.indexOf('int omw_set_load_scale(');
  assert.ok(at > 0);
  const fn = engine.slice(at, engine.indexOf('\n}', at));
  assert.ok(!/\.set\(|Settings::video\(\)/.test(fn), 'writes no setting');
  srcMatch(fn, /isUserSetting\("internal render scale", "Video"\)/);
  const caps = src('apps/openmw/mwrender/webrtcaps.hpp');
  assert.equal(caps.split('sSceneScale = sCapScale * sLoadScale;').length - 1, 2);
  srcMatch(src('apps/openmw/mwrender/renderingmanager.cpp'), /sApplyScale = \[this\] \{ mPostProcessor->resize\(\); \};/);
  // A change of size keeps the chain's programs: made again only when their source changed.
  const pass = src('components/fx/pass.cpp');
  srcMatch(pass, /if \(mProgram\)\s*\{\s*applyProgram\(stateSet\);\s*return;/);
  srcMatch(pass.slice(pass.indexOf('void Pass::dirty()')), /^[^}]*mProgram = nullptr;/);
});
