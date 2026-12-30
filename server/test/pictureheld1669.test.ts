// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1669 (OT3-1063): the loading screen lifted over a picture that was not whole. On WebGPU a mesh whose shader is
// still being made is left out, and at the start everything can be new. The engine's loading screen was meant to wait for
// the prepared list (OT3-1792, finding 830), but the first area loads in one call with the request for the graphics
// device: there is no device at its end, nothing is prepared yet, and it does not wait. The page's screen does now.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const page = join(root, 'play', 'index.html');
const opts = existsSync(page) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(page) ? readFileSync(page, 'utf8') : '';
const src = /window\.__omwLoading = (\(function\(\)\{[\s\S]*?\n \}\)\(\));/.exec(html)?.[1] ?? '';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** The page's loading screen over an engine that draws every 50 ms; `left(ms)`: the frame at that time left something out. */
function boot(o: { left: (ms: number) => boolean; window?: Any; module?: Any; device?: number }) {
  let now = 1_000;
  const later: { at: number; f: () => void }[] = [], lines: string[] = [];
  const node = () => ({ textContent: '', style: { display: '', setProperty() {} }, classList: { add() {}, remove() {}, contains: () => false } });
  const els: Record<string, Any> = {};
  for (const id of ['loading', 'ld-title', 'ld-status', 'ld-fill', 'ld-detail']) els[id] = node();
  const since = () => now - 1_000;
  const window: Any = { omw: { state: {} }, __omwBoot: {}, __omwMark: () => {}, __omwRenderer: { chosen: 'webgpu' },
    Module: { __omwRuntimeUp: true, _omw_webgpu_frames: () => Math.max(0, Math.floor((since() - (o.device ?? 0)) / 50)),
      _omw_wgpu_picture_waiting: () => (o.left(since()) ? 1 : 0), _omw_wgpu_prewarm: (which: number) => [1, 200, 70, 64, 0][which], ...o.module }, ...o.window };
  const ld = new Function('window', 'document', 'append', 'setInterval', 'setTimeout', 'Date', `function omwWaits() {} return ${src};`)(
    window, { getElementById: (id: string) => els[id], addEventListener() {} }, (t: string) => lines.push(t), () => 0,
    (f: () => void, ms: number) => { later.push({ at: now + ms, f }); return 0; }, { now: () => now });
  const pass = (ms: number) => { for (const end = now + ms; now < end;) { now += 10; for (const l of later.filter((x) => x.at <= now)) { later.splice(later.indexOf(l), 1); l.f(); } } };
  /** ms from being asked to go until it is gone. */
  const gone = () => { const t0 = now; ld.done(); while (ld.up() && now - t0 < 20_000) pass(10); return now - t0; };
  return { ld, window, lines, pass, gone, bootLine: () => lines.find((l) => l.startsWith('[boot] ')) ?? '' };
}

test('1669: the screen stays while the picture still lacks something, and goes once it is whole', opts, () => {
  const b = boot({ left: (ms) => ms < 1_200 }), ms = b.gone();
  assert.ok(ms >= 1_200 && ms <= 1_400, `gone after ${ms} ms`);
  assert.match(b.bootLine(), /pictureMs=1[234]\d\d listDone=64 listAll=200/);
});

test('1669: three seconds at most, and hardly at all where nothing is missing', opts, () => {
  const never = boot({ left: () => true }).gone();
  assert.ok(never >= 3_000 && never <= 3_200, `gone after ${never} ms`);
  const quick = boot({ left: () => false }).gone();
  assert.ok(quick <= 200, `gone after ${quick} ms`);
});

test('1669: a device that arrives late has drawn nothing yet: that is not a whole picture', opts, () => {
  const ms = boot({ left: () => false, device: 800 }).gone();
  assert.ok(ms >= 900 && ms <= 1_200, `gone after ${ms} ms`);
});

test('1669: no wait on WebGL2, for a new character, with the switch off, or with an older engine', opts, () => {
  const left = () => true;
  assert.equal(boot({ left, window: { __omwRenderer: { chosen: 'webgl2' } } }).gone(), 0);
  assert.equal(boot({ left, window: { __omwNewGame: true } }).gone(), 0, 'finding 582: Jiub speaks a second after the movie');
  assert.equal(boot({ left, window: { __omwFadeHold: false } }).gone(), 0);
  assert.equal(boot({ left, module: { _omw_wgpu_picture_waiting: undefined } }).gone(), 0);
  const trap = boot({ left, module: { _omw_wgpu_picture_waiting: () => { throw new Error('trap'); } } }).gone();
  assert.ok(trap <= 200, `a trap ends the wait: ${trap} ms`);
  assert.equal(boot({ left, window: { omw: { state: { state: 'Failed' } } } }).gone(), 0, 'the box with the reason is under it');
  assert.equal(boot({ left, window: { omw: { state: { profileRequired: 'true' } } } }).gone(), 0, 'so is the name picker');
});

test('1669: a screen somebody else puts up meanwhile is not taken down, and only the first release waits', opts, () => {
  const b = boot({ left: (ms) => ms < 1_000 });
  b.ld.done(); b.pass(300);
  b.ld.show('The server is restarting', 'Putting you back in…'); b.pass(5_000);
  assert.equal(b.ld.up(), true, 'the wait does not end another owner\'s screen');
  b.ld.hide(); b.pass(300);
  assert.equal(b.ld.up(), false);
  const c = boot({ left: () => true }); c.gone();
  c.ld.show('Loading', ''); c.ld.hide();
  assert.equal(c.ld.up(), false, 'later screens go at once, as before');
});

test('1669: why the page has to wait: the device is asked for in the call that loads the first area', opts, () => {
  const start = html.indexOf('window.omwRendererEngineReady(Module)');
  assert.ok(start > html.indexOf('onRuntimeInitialized: function(){'));
  // OT3-3339: main() follows in the same task unless ?wgprepare= makes it wait for the device (firstload3339.test.ts).
  assert.equal((html.match(/noInitialRun\s*[:=]/g) ?? []).length, 1, 'one place holds main() back');
  assert.match(html.slice(start), /if \(prep\) omwMainWithDevice\(/);
  const cpp = join(root, 'wasm-build', 'webgpu', 'omw_webgpu.cpp');
  if (existsSync(cpp)) assert.match(readFileSync(cpp, 'utf8'), /cb\.mode = WGPUCallbackMode_AllowSpontaneous;\s*cb\.callback = onAdapter;/, 'answered by an event of the browser');
});
