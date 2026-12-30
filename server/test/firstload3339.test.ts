// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3339: WebGPU's prepared shaders are asked for before main() loads the first area (?wgprepare=N; off without it).
// main() is one long call: no event of the browser arrives meanwhile, so what is not asked for before it is not made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pageFn } from './pagecut';

const root = join(import.meta.dirname, '..', '..');
const page = join(root, 'play', 'index.html');
const opts = existsSync(page) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(page) ? readFileSync(page, 'utf8') : '';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** The page's start with a clock. `up`: when the device is there; `state`: what the engine says until then. */
function start(o: { search?: string; chosen?: string; up?: number; state?: number; hidden?: boolean; args?: string[]; fatalAt?: number; mainThrows?: boolean; engine?: Any }) {
  let now = 0;
  const later: { at: number; f: () => void }[] = [], calls: string[] = [], said: string[] = [], got: Any[] = [], rejected: Any[] = [];
  const M: Any = { __omwRuntimeUp: true, _omw_webgpu_state: () => (now >= (o.up ?? 0) && now > 0 ? 2 : o.state ?? 1),
    _omw_webgpu_prepare: (n: number) => { calls.push(`prepare ${n}`); return n - 1; },
    _omw_webgpu_first_load_done: () => { calls.push('done'); },
    callMain: (a: string[]) => { calls.push(`main@${now} up=${M.__omwRuntimeUp}`); got.push([...a]); a.unshift('./this.program'); if (o.mainThrows) throw new Error('trap'); }, ...o.engine };
  class P { constructor(f: () => void) { try { f(); } catch (e) { rejected.push(e); } } }
  const src = `var OMW_WGPREPARE = 0;\n${pageFn(html, 'omwPrepareCount')}\n${pageFn(html, 'omwMainWithDevice')}\nreturn { omwPrepareCount, omwMainWithDevice };`;
  const f = new Function('setTimeout', 'Date', 'Promise', src)((g: () => void, ms: number) => { later.push({ at: now + ms, f: g }); }, { now: () => now }, P);
  const boot: Any = {}, args = o.args ?? ['--skip-menu'];
  const n = f.omwPrepareCount(o.search ?? '?wgprepare=64', { chosen: o.chosen ?? 'webgpu' }, M, !!o.hidden);
  if (n) f.omwMainWithDevice(M, args, n, () => o.fatalAt !== undefined && now >= o.fatalAt, boot, (t: string) => said.push(t));
  const held = M.noInitialRun === true;
  for (; now < 10_000; now += 10) for (const l of later.filter((x) => x.at <= now)) { later.splice(later.indexOf(l), 1); l.f(); }
  return { n, held, calls, boot, args, got, said, rejected, M };
}

test('3339: with the device up, the shaders are asked for, then main() runs once, then the engine may use the device', opts, () => {
  const s = start({ up: 150 });
  assert.equal(s.held, true, 'emscripten leaves main() to the page');
  assert.equal(s.calls.length, 3, s.calls.join(' | '));
  assert.equal(s.calls[0], 'prepare 64');
  assert.match(s.calls[1]!, /^main@1[5-7]0 up=true$/);
  assert.equal(s.calls[2], 'done');
  assert.equal(s.boot.prepared, 63);
  assert.ok(s.boot.deviceMs >= 150 && s.boot.deviceMs <= 170, `deviceMs ${s.boot.deviceMs}`);
});

test('3339: a device that takes longer than a second, or fails, holds nobody up: main() once, as before', opts, () => {
  const late = start({ up: 5_000 });
  assert.match(late.calls.join(' '), /^main@10[0-2]0 up=true done$/);
  assert.equal(late.boot.prepared, 0);
  for (const state of [3, 4]) assert.equal(start({ up: 1e9, engine: { _omw_webgpu_state: (() => { let i = 0; return () => (i++ ? state : 1); })() } }).calls[0], 'main@0 up=true', `state ${state}`);
});

test('3339: off without the switch, on WebGL2, in a hidden tab, with an older engine: emscripten calls main() as always', opts, () => {
  assert.match(html, /\n var OMW_WGPREPARE = 0;\n/, 'off until a run has measured it');
  const off: Record<string, Parameters<typeof start>[0]> = { 'no switch': { search: '' }, zero: { search: '?wgprepare=0' }, webgl2: { chosen: 'webgl2' }, hidden: { hidden: true },
    'no export': { engine: { _omw_webgpu_prepare: undefined } }, 'start refused': { up: 1e9, state: 3 } };
  for (const [why, o] of Object.entries(off)) {
    const s = start(o);
    assert.deepEqual([s.n, s.held, s.calls.length, s.M.__omwRuntimeUp], [0, false, 0, true], why);
  }
});

test('3339: a fatal panel that comes up during the wait: no game starts under it', opts, () => {
  const s = start({ up: 500, fatalAt: 300 });
  assert.deepEqual(s.calls, []);
  assert.equal(s.M.__omwRuntimeUp, false, 'and the page does not call into it');
});

test('3339: the start arguments reach main() unchanged and are not used up', opts, () => {
  const args = ['--skip-menu', '--start', 'Seyda Neen'];
  const s = start({ up: 20, args });
  assert.deepEqual(s.got, [['--skip-menu', '--start', 'Seyda Neen']]);
  assert.equal(args.length, 3);
  assert.match(html, /window\.__omwMainArgs = a\.slice\(\); return a; \}\)/, 'kept where they are built');
});

test('3339: a main() that throws still gives the engine its device, and the page hears of it as a rejection', opts, () => {
  const s = start({ up: 20, mainThrows: true });
  assert.equal(s.calls.at(-1), 'done');
  assert.equal(s.rejected.length, 1);
  const p = start({ up: 20, engine: { _omw_webgpu_prepare: () => { throw new Error('no'); } } });
  assert.match(p.calls.join(' '), /^main@\d+ up=true done$/, 'a prepare that throws does not stop the start');
  assert.match(p.said.join(), /prepare threw/);
});

test('3339: the engine hides the device from itself until the first load is over', opts, () => {
  const dir = join(root, 'wasm-build', 'webgpu'), dev = join(dir, 'omw_webgpu.cpp');
  if (!existsSync(dev)) return;
  const cpp = readFileSync(dev, 'utf8'), scene = readFileSync(join(dir, 'wgpu_scene.cpp'), 'utf8');
  const has = (s: string, re: RegExp, why: string) => assert.ok(re.test(s), why);
  has(cpp, /WGPUDevice device\(\)\s*\{\s*if \(g\.state != State::Running \|\| g\.firstLoad\)\s*return nullptr;/, 'device()');
  has(cpp, /State::Running && !g\.firstLoad \? g\.queue : nullptr/, 'queue()');
  has(cpp, /instance\(\)\.prepare\([^;]*;\s*g\.firstLoad = true;/, 'asked for before the device is hidden');
  // no event arrives inside main(): a loading screen that waited there for the shaders would wait for nothing
  has(scene, /int omw_wgpu_prewarm_hold\(double heldMs\)\s*\{[^}]*?if \(omw::wg::deviceStarting\(\)\)\s*return 0;/, 'the engine\'s loading screen');
  has(scene, /const std::size_t limit = st\.inFlight;\s*st\.inFlight = std::max\(limit, most\);\s*mImpl->prewarmTick\(\);\s*st\.inFlight = limit;/, 'the limit goes back');
});
