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

test('firefox: the game\'s own socket refused is a line in the log with its time, as in Chrome; everything else that is an error still is', { skip }, async () => {
  const c = await client(() => ({})), no = 'Firefox can\u2019t establish a connection to the server at ';
  const err = (text: string) => { c.events.length = 0; c.event('log.entryAdded', { type: 'javascript', level: 'error', text, timestamp: Date.UTC(2026, 11, 25, 8, 28, 58, 776), source: { context: 'T' } }); return c.events.map((e) => e.method).join(); };
  assert.equal(err(`${no}ws://127.0.0.1:8910/w/vvardenfell.`), 'Runtime.exceptionThrown', 'no page yet: nothing is let through');
  await c.send('Page.navigate', { url: 'http://127.0.0.1:8910/?mp=ws%3A%2F%2F127.0.0.1%3A19200%2Fws' });
  assert.equal(err(`${no}ws://127.0.0.1:8910/w/vvardenfell.`), 'Log.entryAdded', 'the page\'s own host');
  assert.equal(c.events[0].params.entry.text, `${no}ws://127.0.0.1:8910/w/vvardenfell. [08:28:58.776]`);
  assert.equal(err(`${no}ws://127.0.0.1:19200/w/vvardenfell.`), 'Log.entryAdded', 'the server the page was given');
  for (const real of ['TypeError: boom', `${no}ws://127.0.0.1:1920/w/x.`, `${no}wss://elsewhere.test/x.`, `Error: ${no}ws://127.0.0.1:8910/w/x.`, `${no}ws://127.0.0.1:8910/w/x. TypeError: boom`,
    'The connection to ws://127.0.0.1:8910/w/x was interrupted while the page was loading.']) assert.equal(err(real), 'Runtime.exceptionThrown', real);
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

// The stop at the first key: whether the sound does it can only be told by a run without a sound device.
test('firefox: FIREFOX_PREFS adds prefs for one run and nothing when it is not set', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ffprefs-')), bin = (name: string, body: string) => { const f = join(dir, name); writeFileSync(f, '#!/bin/sh\n' + body); chmodSync(f, 0o755); return f; };
  const env = { ...process.env, WESTON_BIN: bin('weston', 'touch "$XDG_RUNTIME_DIR/omw"; exec sleep 5\n'), FIREFOX_BIN: bin('firefox', 'exit 0\n') };
  const { spawnFirefox } = await load(), prefs = async (name: string, more: Record<string, string>) => {
    await spawnFirefox({ profile: join(dir, name), webgpu: true, env: { ...env, FIREFOX_PREFS: '', ...more } }); return readFileSync(join(dir, name, 'user.js'), 'utf8'); };
  try {
    assert.doesNotMatch(await prefs('a', {}), /cubeb/);
    const js = await prefs('b', { FIREFOX_PREFS: '{"media.cubeb.force_null_context":true}' });
    assert.match(js, /user_pref\("media\.cubeb\.force_null_context", true\);/);
    assert.match(js, /user_pref\("dom\.webgpu\.enabled", true\);/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Firefox once died on its own right after the first world picture, and nothing said where: its recorder was switched off.
test('firefox, finding 1820: a page that captures the mouse never reaches the browser, which dies of it without a mouse', { skip }, async () => {
  const { bidiAsCdp, NO_MOUSE } = await load();
  const { calls, WS } = fakeFirefox(() => ({}));
  await bidiAsCdp('ws://x', { WS });
  const pre = calls.find((c: any) => c.method === 'script.addPreloadScript');
  assert.ok(pre && !pre.params.contexts && pre.params.functionDeclaration.includes(NO_MOUSE), 'in every tab, before the page\'s own scripts');
  // The page's side of it, in a page of its own.
  const said: string[] = [], native = () => { throw new Error('asked the browser'); };
  class Document { dispatchEvent(e: any) { said.push(`${e.type}:${!!(this as any).pointerLockElement}`); } exitPointerLock() { native(); } }
  class Element { isConnected = true; requestPointerLock(): Promise<void> { return native(); } }
  const document: any = new Document(), navigator = { userActivation: { isActive: false } }, canvas = new Element();
  new Function('Document', 'Element', 'document', 'navigator', 'setTimeout', NO_MOUSE)(Document, Element, document, navigator, (f: () => void) => f());
  await assert.rejects(canvas.requestPointerLock(), { name: 'NotAllowedError' }); // as Firefox: not without a key or a click
  assert.equal(document.pointerLockElement, null);
  navigator.userActivation.isActive = true;
  await canvas.requestPointerLock();
  assert.equal(document.pointerLockElement, canvas);
  document.exitPointerLock(); document.exitPointerLock();
  assert.equal(document.pointerLockElement, null);
  assert.deepEqual(said, ['pointerlockerror:false', 'pointerlockchange:true', 'pointerlockchange:false']);
  await canvas.requestPointerLock(); canvas.isConnected = false;
  assert.equal(document.pointerLockElement, null, 'an element that left the page holds nothing');
});

test('firefox: a browser that crashes leaves its dump beside the logs and says which module', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ffcrash-')), bin = (name: string, body: string) => { const f = join(dir, name); writeFileSync(f, '#!/bin/sh\n' + body); chmodSync(f, 0o755); return f; };
  // A dump as Breakpad lays it out: one module, one thread with a stack, the exception and the thread's name.
  const b = Buffer.alloc(4096), text = (o: number, s: string) => { b.writeUInt32LE(s.length * 2, o); b.write(s, o + 4, 'utf16le'); };
  b.write('MDMP', 0, 'latin1'); b.writeUInt32LE(4, 8); b.writeUInt32LE(32, 12);
  [[4, 100], [3, 300], [6, 400], [24, 600]].forEach(([kind, at], i) => { b.writeUInt32LE(kind!, 32 + i * 12); b.writeUInt32LE(at!, 40 + i * 12); });
  b.writeUInt32LE(1, 100); b.writeBigUInt64LE(0x10000n, 104); b.writeUInt32LE(0x1000, 112); b.writeUInt32LE(700, 124); text(700, '/usr/lib/libdriver.so');
  b.writeUInt32LE(1, 300); b.writeUInt32LE(7, 304); b.writeBigUInt64LE(0x5000n, 328); b.writeUInt32LE(32, 336); b.writeUInt32LE(3000, 340);
  b.writeBigUInt64LE(0x10040n, 3016);
  b.writeUInt32LE(7, 400); b.writeUInt32LE(11, 408); b.writeBigUInt64LE(0xe5n, 424); b.writeUInt32LE(1000, 564);
  b.writeBigUInt64LE(0x10020n, 1000 + 0xF8); b.writeBigUInt64LE(0x5008n, 1000 + 0x98);
  b.writeUInt32LE(1, 600); b.writeUInt32LE(7, 604); b.writeBigUInt64LE(800n, 608); text(800, 'Compositor');
  writeFileSync(join(dir, 'made.dmp'), b);
  const { spawnFirefox, crashOf } = await load();
  assert.equal(crashOf(b), 'signal 11 at 0xe5 in libdriver.so+0x20, thread "Compositor"; addresses on its stack: libdriver.so+0x40');
  const env = { ...process.env, WESTON_BIN: bin('weston', 'touch "$XDG_RUNTIME_DIR/omw"; exec sleep 5\n'),
    FIREFOX_BIN: bin('firefox', `echo "$MOZ_CRASHREPORTER $MOZ_CRASHREPORTER_NO_REPORT $MOZ_CRASHREPORTER_DISABLE." >&2\nmkdir -p "$HOME/minidumps"; cp ${join(dir, 'made.dmp')} "$HOME/minidumps/unit-test.dmp"; kill -SEGV $$\n`) };
  const lines: string[] = [], log = console.log, kept = join(ROOT, 'wasm-build', 'harness-out', 'firefox-unit-test.dmp');
  console.log = (l: string) => { lines.push(String(l)); };
  try {
    const p = await spawnFirefox({ profile: join(dir, 'p'), webgpu: true, env });
    const said = await new Promise<string>((ok) => { let t = ''; p.stderr.on('data', (d: Buffer) => { t += d; }); p.on('close', () => ok(t)); });
    assert.equal(said.trim(), '1 1 .', 'it records, and it sends nothing');
    assert.ok(lines.some((l) => /FIREFOX CRASHED \(exit SIGSEGV\): signal 11 at 0xe5 in libdriver\.so\+0x20/.test(l)), lines.join('\n'));
    assert.ok(existsSync(kept), 'the dump is kept after the profile goes');
  } finally { console.log = log; rmSync(kept, { force: true }); rmSync(dir, { recursive: true, force: true }); }
});

// OT3-1733: the scenarios that compare WebGPU with WebGL2 (s1000 to s1013) run in Firefox too.
test('firefox, OT3-1733: a half-size screenshot is half the size, and a size it cannot give is refused', { skip }, async () => {
  const { encodePng, decodePng } = await import(pathToFileURL(join(ROOT, 'wasm-build', 'image-diff.mjs')).href) as any;
  const data = new Uint8Array(4 * 2 * 4).fill(255); // 4 x 2: the left half black, the right half 200
  for (let i = 0; i < 8; i++) data.fill(i % 4 < 2 ? 0 : 200, i * 4, i * 4 + 3);
  const full = Buffer.from(encodePng({ width: 4, height: 2, data })).toString('base64');
  const c = await client((m) => m === 'browsingContext.captureScreenshot' && { data: full });
  const clip = { x: 0, y: 0, width: 4, height: 2 };
  const half = decodePng(Buffer.from((await c.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 0.5 } })).data, 'base64'));
  assert.deepEqual([half.width, half.height, [...half.data]], [2, 1, [0, 0, 0, 255, 200, 200, 200, 255]]);
  assert.equal((await c.send('Page.captureScreenshot', { format: 'png' })).data, full, 'a whole one is passed on as it is');
  assert.equal((await c.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } })).data, full);
  await assert.rejects(c.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 0.7 } }), /scale 0\.7/);
});

test('firefox, OT3-1733: its pictures lie beside Chrome\'s, its adapter needs no name, and its speed is not judged', { skip }, async () => {
  const { inBrowserDir } = await load(), FF = { HARNESS_BROWSER: 'firefox' };
  assert.equal(inBrowserDir('s1010', FF), 's1010-firefox');
  assert.equal(inBrowserDir('s1010', { HARNESS_BROWSER: 'chrome' }), 's1010');
  assert.equal(inBrowserDir('s1010', {}), 's1010');
  const { requiredVendor } = await import(pathToFileURL(join(ROOT, 'wasm-build', 'gpu-modes.mjs')).href) as any;
  assert.equal(requiredVendor({ HARNESS_GPU_VENDOR: 'intel', ...FF }), null, 'Firefox names no adapter: every client would fail');
  assert.equal(requiredVendor({ HARNESS_GPU_VENDOR: 'intel', HARNESS_BROWSER: 'chrome' }), 'intel');
  const sc = (f: string) => readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', f), 'utf8');
  for (const [f, dir] of [['s1010-webgpu-post', "'s1010'"], ['s1011-webgpu-gui', "'s1011'"], ['s1012-webgpu-depth', "'s1012'"], ['s1013-webgpu-soft', "'s1013'"], ['_webgpuab', 'dir']] as const) {
    assert.ok(sc(`${f}.mjs`).includes(`'harness-out', inBrowserDir(${dir}))`), `${f}: a folder for each browser`);
  }
  assert.match(sc('_webgpuab.mjs'), /const speed = wantsFirefox\(\) \? \{[^\n]*not measured in Firefox[^\n]*: speedSummary\(rows\);/);
});
