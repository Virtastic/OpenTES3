// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// HARNESS_BROWSER=firefox: the harness speaks CDP, Firefox speaks WebDriver BiDi, wasm-build/firefox-cdp.mjs translates.
// Against a BiDi end that answers as Firefox 162 did.

import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..'), FILE = join(ROOT, 'wasm-build', 'firefox-cdp.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const load = () => import(pathToFileURL(FILE).href) as Promise<any>;

function fakeFirefox(answer: (method: string, p: any) => any) {
  const calls: { method: string; params: any }[] = [];
  let sock: any;
  class WS extends EventTarget {
    constructor() { super(); sock = this; setTimeout(() => this.dispatchEvent(new Event('open')), 0); }
    close() {}
    send(text: string) {
      const { id, method, params } = JSON.parse(text);
      calls.push({ method, params });
      const r = method === 'session.new' ? { capabilities: { browserVersion: '162.0.2', userAgent: 'ua' } } : answer(method, params) ?? {};
      setTimeout(() => this.say(r.error ? { type: 'error', id, ...r } : { type: 'success', id, result: r }), 0);
    }
    say(m: any) { this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(m) })); }
  }
  return { WS, calls, event: (method: string, params: any) => sock.say({ type: 'event', method, params }) };
}
async function client(answer: (method: string, p: any) => any) {
  const { bidiAsCdp } = await load();
  const f = fakeFirefox((m, p) => (m === 'browsingContext.create' ? { context: 'T' } : answer(m, p)));
  const sock = await bidiAsCdp('ws://x', { WS: f.WS });
  const events: any[] = [];
  let n = 1;
  sock.addEventListener('message', (e: any) => { const m = JSON.parse(e.data); if (m.method) events.push(m); });
  const send = (method: string, params: any = {}, sessionId?: string) => new Promise<any>((res, rej) => {
    const id = n++;
    const on = (e: any) => { const m = JSON.parse(e.data); if (m.id !== id) return; sock.removeEventListener('message', on); if (m.error) rej(new Error(m.error.message)); else res(m.result); };
    sock.addEventListener('message', on);
    sock.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  return { ...f, events, send: (m: string, p?: any) => send(m, p, sessionId) };
}

test('firefox: an evaluate gives the value Chrome gives by value', { skip }, async () => {
  const c = await client((m) => m === 'script.evaluate' && { type: 'success', result: { type: 'object', value: [['a', { type: 'array', value: [{ type: 'number', value: 1 }, { type: 'undefined' }] }], ['n', { type: 'number', value: '-Infinity' }], ['u', { type: 'undefined' }]] } });
  assert.deepEqual((await c.send('Runtime.evaluate', { expression: 'x', returnByValue: true })).result.value, { a: [1, null], n: null }, 'as it arrives over the socket');
});

test('firefox: a thrown error, a console line, an uncaught error and the leave question reach the harness', { skip }, async () => {
  const c = await client((m) => m === 'script.evaluate' && { type: 'exception', exceptionDetails: { text: 'ReferenceError: nope is not defined', stackTrace: { callFrames: [] } } });
  assert.match((await c.send('Runtime.evaluate', { expression: 'nope' })).exceptionDetails.exception.description, /nope is not defined/);
  c.event('log.entryAdded', { type: 'console', method: 'warn', level: 'warn', text: 'a 1', args: [{ type: 'string', value: 'a' }, { type: 'number', value: 1 }], source: { context: 'T' } });
  c.event('log.entryAdded', { type: 'javascript', level: 'error', text: 'TypeError: boom', source: { context: 'T' } });
  c.event('log.entryAdded', { type: 'console', method: 'log', level: 'info', text: 'other tab', args: [], source: { context: 'other' } });
  c.event('browsingContext.userPromptOpened', { context: 'T', type: 'beforeunload', message: '' });
  c.event('browsingContext.load', { context: 'T', timestamp: 1 });
  assert.deepEqual(c.events.map((e) => e.method), ['Runtime.consoleAPICalled', 'Runtime.exceptionThrown', 'Page.javascriptDialogOpening', 'Page.loadEventFired']);
  assert.equal(c.events[0].params.type, 'warning');
  assert.deepEqual(c.events[0].params.args.map((a: any) => a.value), ['a', 1]);
});

test('firefox: keys and the mouse are the browser\'s own, in order', { skip }, async () => {
  const c = await client(() => ({}));
  await Promise.all([c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'w', code: 'KeyW' }), c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'w', code: 'KeyW' }),
    c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' }), c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 5.4, y: 6, button: 'right' })]);
  const acts = c.calls.filter((k) => k.method === 'input.performActions').map((k) => k.params.actions[0].actions);
  assert.deepEqual(acts, [[{ type: 'keyDown', value: 'w' }], [{ type: 'keyUp', value: 'w' }], [{ type: 'keyDown', value: '\uE00C' }],
    [{ type: 'pointerMove', x: 5, y: 6, duration: 0 }, { type: 'pointerDown', button: 2 }]]);
});

test('firefox: what it cannot do is refused by name, never passed over', { skip }, async () => {
  const c = await client(() => ({}));
  await assert.rejects(c.send('Emulation.setCPUThrottlingRate', { rate: 4 }), /not in Firefox/);
  const { keyValue } = await load();
  assert.throws(() => keyValue({ key: 'Hyper', code: 'Hyper' }), /no WebDriver key/);
});

test('firefox: only a WebGPU run turns WebGPU on, and Chrome stays the default', { skip }, async () => {
  const { PREFS, wantsFirefox } = await load();
  assert.deepEqual(PREFS.webgl2, {}, 'a WebGL2 run is what a Linux player has');
  assert.equal(PREFS.always['dom.webgpu.enabled'], undefined);
  assert.equal(PREFS.webgpu['dom.webgpu.enabled'], true);
  assert.equal(wantsFirefox({}, {}), false);
  assert.equal(wantsFirefox({}, { HARNESS_BROWSER: 'firefox' }), true);
  const sh = readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  assert.ok(sh.includes('-e HARNESS_BROWSER=firefox'), 'the container is told');
});

// A run with WebGPU had no window, and Firefox without one has no WebGL2: the page asks for WebGL2 before anything else
// (GLCHECK), so every such run would have ended at "Graphics are turned off in this browser".
test('firefox: a WebGPU run has a display too, because the page needs WebGL2 in both', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ffstart-')), bin = (name: string, body: string) => { const f = join(dir, name); writeFileSync(f, '#!/bin/sh\n' + body); chmodSync(f, 0o755); return f; };
  const env = { ...process.env, WESTON_BIN: bin('weston', 'touch "$XDG_RUNTIME_DIR/omw"; exec sleep 5\n'), FIREFOX_BIN: bin('firefox', 'echo "$WAYLAND_DISPLAY $MOZ_ENABLE_WAYLAND $*" >&2\n') };
  const { spawnFirefox } = await load();
  try {
    for (const webgpu of [true, false]) {
      const p = await spawnFirefox({ profile: join(dir, 'p' + webgpu), webgpu, env });
      const said = await new Promise<string>((ok) => { let t = ''; p.stderr.on('data', (d: Buffer) => { t += d; }); p.on('close', () => ok(t)); });
      assert.match(said, /^omw 1 /, `webgpu ${webgpu}: on the display`);
      assert.doesNotMatch(said, /--headless/);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
