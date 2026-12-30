// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// A HARNESS CLIENT IN FIREFOX (HARNESS_BROWSER=firefox). mp-harness.mjs drives Chrome by raw CDP over one socket;
// Firefox speaks WebDriver BiDi. bidiAsCdp() is that socket: it takes the CDP calls the harness and the scenarios make
// and answers them from BiDi, so every scenario runs unchanged. What Firefox has no answer for (tracing, CPU throttling,
// heap counts, a shaped link, a tablet) is refused by name: such a scenario says so, it does not pass for nothing.
//
// WHAT A PLAYER DOES NOT HAVE. PREFS below is all that is changed for a run; docs/FIREFOX.md repeats the list.
//  - WebGPU is off in Firefox on Linux (on by default on Windows and on Apple silicon), so a WebGPU run turns it on.
//  - Every run is on a display: Firefox without a window has no WebGL at all (measured, 162: "Exhausted GL driver
//    options"), and the page asks for WebGL2 before it starts, with WebGPU too (GLCHECK in play/index.html). A headless
//    Wayland compositor (weston) gives it one, on the box's GPU. A WebGL2 run is what a Linux player gets.
//  - That display had a clock of 39 pictures a second until OT3-3548: every frame time of a Firefox run before 25 December
//    2026 is a multiple of 25.2 ms, and "over 100 ms" began at a wait of 76. DISPLAY_CLOCK below gives it about 58 (17 ms).
//  - Firefox sets prefs of its own for every driven browser (remote.prefs.recommended): among them the "this page is
//    slowing down Firefox" bar is off. That bar cannot be tested here.
//  - FIREFOX_PREFS='{"name":value}' adds prefs for one run and says so in the log, to tell suspects apart:
//    {"media.cubeb.force_null_context":true} is a run in which Firefox never opens a sound device.
//  - A page cannot capture the mouse. weston without a screen has no mouse and no keyboard, and Firefox on Wayland asks
//    GTK for the first input device when a page captures the mouse: there is none, and the whole browser dies
//    (gdk_device_manager_get_client_pointer, a null pointer; finding 1820). It never happens on a computer with a mouse.
//    NO_MOUSE below answers the page instead: Firefox's own mouse capture is NOT tested here.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, readdirSync, readFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodePng, downscale, encodePng } from './image-diff.mjs';

export const wantsFirefox = (opts = {}, env = process.env) => (opts.browser ?? env.HARNESS_BROWSER ?? 'chrome') === 'firefox';

/** OT3-1733: where a run's pictures go: beside Chrome's, so that the one sheet never takes the other's place. */
export const inBrowserDir = (dir, env = process.env) => (wantsFirefox({}, env) ? `${dir}-firefox` : dir);

export const PREFS = {
  always: { 'browser.shell.checkDefaultBrowser': false, 'browser.aboutwelcome.enabled': false, 'datareporting.policy.dataSubmissionEnabled': false,
    'app.update.disabledForTesting': true, 'remote.active-protocols': 1 },
  webgpu: { 'dom.webgpu.enabled': true, 'gfx.webgpu.ignore-blocklist': true },
  webgl2: {},
};

// weston 13 without a screen shows a picture 16 ms after the last one, then waits a whole frame (16.7 ms) less the repaint window (7 ms, its
// default) before it asks for the next: 25.2 ms measured. A window of 16 leaves the 16 ms, plus the 1 ms it always waits.
export const DISPLAY_CLOCK = '[core]\nrepaint-window=16\n';
export const westonArgs = (socket, ini) => ['--backend=headless', '--renderer=gl', '--width=1920', '--height=1200', '--idle-time=0', '--config=' + ini, '--socket=' + socket];

let display = null; // the compositor of this harness process, one for all its clients
async function wayland(env) {
  if (display) return display;
  const dir = mkdtempSync(join(tmpdir(), 'omw-wl-')), socket = 'omw', ini = join(dir, 'weston.ini');
  writeFileSync(ini, DISPLAY_CLOCK);
  const p = spawn(env.WESTON_BIN || 'weston', westonArgs(socket, ini),
    { stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, XDG_RUNTIME_DIR: dir } });
  let said = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { said = (said + d).slice(-4000); });
  p.on('error', (e) => { said += e.message; });
  process.on('exit', () => { try { p.kill('SIGKILL'); } catch { /* gone */ } });
  for (let i = 0; i < 100 && !existsSync(join(dir, socket)); i++) await new Promise((r) => setTimeout(r, 100));
  if (!existsSync(join(dir, socket))) throw new Error('Firefox needs a display and weston gave none: ' + said.slice(-600));
  const gl = /GL renderer: (.*)/.exec(said);
  console.log('[harness] firefox: weston display, GL ' + (gl ? gl[1] : '?'));
  return display = { XDG_RUNTIME_DIR: dir, WAYLAND_DISPLAY: socket };
}

/** Starts Firefox on `profile`. The child is a process group of its own, as Chrome is. */
export async function spawnFirefox({ profile, webgpu, prefs = {}, env = process.env }) {
  mkdirSync(profile, { recursive: true });
  const all = { ...PREFS.always, ...(webgpu ? PREFS.webgpu : PREFS.webgl2), ...prefs, ...JSON.parse(env.FIREFOX_PREFS || '{}') };
  if (env.FIREFOX_PREFS) console.log('[harness] firefox: prefs for this run only: ' + env.FIREFOX_PREFS);
  writeFileSync(join(profile, 'user.js'), Object.entries(all).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(''));
  const screen = await wayland(env);
  const p = spawn(env.FIREFOX_BIN || 'firefox', ['--profile', profile, '--no-remote', '--remote-debugging-port=0', 'about:blank'], {
    stdio: ['ignore', 'ignore', 'pipe'], detached: true,
    // Off the developer machine there are no user namespaces for its sandbox (Chrome gets --no-sandbox there).
    env: { ...env, HOME: profile, MOZ_CRASHREPORTER: '1', MOZ_CRASHREPORTER_NO_REPORT: '1', MOZ_CRASHREPORTER_SHUTDOWN: '1', ...(env.CHROME_BIN ? { MOZ_DISABLE_CONTENT_SANDBOX: '1', MOZ_DISABLE_GPU_SANDBOX: '1', MOZ_DISABLE_RDD_SANDBOX: '1', MOZ_DISABLE_SOCKET_PROCESS_SANDBOX: '1' } : {}),
      ...screen, MOZ_ENABLE_WAYLAND: '1', GDK_BACKEND: 'wayland' } });
  // A browser that dies says where: its own dump stays on this machine (NO_REPORT), in harness-out/ beside the logs.
  p.on('exit', (code, signal) => {
    const dir = join(profile, 'minidumps');
    let dumps = [];
    try { dumps = readdirSync(dir).filter((f) => f.endsWith('.dmp')); } catch { /* it never got that far */ }
    for (const f of dumps) {
      let what; try { what = crashOf(readFileSync(join(dir, f))); } catch (e) { what = 'unreadable dump: ' + e.message; }
      console.log(`[harness] FIREFOX CRASHED (exit ${signal ?? code}): ${what}`);
      try { mkdirSync(OUT, { recursive: true }); copyFileSync(join(dir, f), join(OUT, 'firefox-' + f)); } catch (e) { console.log('[harness] the dump was not kept: ' + e.message); }
    }
  });
  return p;
}
const OUT = join(import.meta.dirname, 'harness-out');

/** Where a minidump (x86-64) says the process died: signal, address, thread, and the modules on that thread's stack. */
export function crashOf(b) {
  const u32 = (o) => b.readUInt32LE(o), u64 = (o) => b.readBigUInt64LE(o), at = new Map(), mods = [];
  if (b.toString('latin1', 0, 4) !== 'MDMP') throw new Error('no minidump');
  for (let i = 0, d = u32(12); i < u32(8); i++, d += 12) at.set(u32(d), u32(d + 8));
  const str = (o) => b.toString('utf16le', o + 4, o + 4 + u32(o)), M = at.get(4), X = at.get(6), T = at.get(3), N = at.get(24);
  for (let i = 0; i < u32(M); i++) { const o = M + 4 + i * 108; mods.push({ base: u64(o), end: u64(o) + BigInt(u32(o + 8)), name: str(u32(o + 20)).split('/').pop() }); }
  const where = (a) => { const m = mods.find((x) => a >= x.base && a < x.end); return m ? `${m.name}+0x${(a - m.base).toString(16)}` : null; };
  const tid = u32(X), ctx = u32(X + 164), rip = u64(ctx + 0xF8), rsp = u64(ctx + 0x98), stack = [];
  let thread = '?';
  if (N) for (let i = 0; i < u32(N); i++) if (u32(N + 4 + i * 12) === tid) thread = str(Number(u64(N + 8 + i * 12)));
  for (let i = 0; i < u32(T); i++) {
    const o = T + 4 + i * 48; if (u32(o) !== tid) continue;
    for (let p = Number(rsp - u64(o + 24)); p >= 0 && p + 8 <= u32(o + 32) && stack.length < 14; p += 8) { const w = where(u64(u32(o + 36) + p)); if (w) stack.push(w); }
  }
  return `signal ${u32(X + 8)} at 0x${u64(X + 24).toString(16)} in ${where(rip) ?? '0x' + rip.toString(16)}, thread "${thread}"; addresses on its stack: ${stack.join(' ')}`;
}
/** The address in a line of Firefox's stderr, or null. */
export const bidiUrl = (line) => { const m = /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(String(line)); return m ? m[1] + '/session' : null; };

/** A BiDi remote value as CDP's returnByValue gives it: what JSON would keep. */
export function plain(v) {
  if (!v) return undefined;
  switch (v.type) {
    case 'null': return null;
    case 'undefined': return undefined;
    case 'number': return typeof v.value === 'string' ? Number(v.value) : v.value; // 'NaN', '-0', 'Infinity', '-Infinity'
    case 'string': case 'boolean': return v.value;
    case 'bigint': return BigInt(v.value);
    case 'date': return v.value;
    case 'array': return (v.value || []).map((x) => { const p = plain(x); return p === undefined ? null : p; });
    case 'object': { const o = {}; for (const [k, x] of v.value || []) { const p = plain(x); if (p !== undefined) o[typeof k === 'string' ? k : plain(k)] = p; } return o; }
    default: return {};
  }
}
const words = (v) => (v.type === 'error' || v.type === 'function' ? { type: v.type, description: v.type } : { type: v.type, value: ['object', 'array'].includes(v.type) ? JSON.stringify(plain(v)) : plain(v) });

const NAMED = { Enter: '\uE006', NumpadEnter: '\uE007', Tab: '\uE004', Escape: '\uE00C', Backspace: '\uE003', Delete: '\uE017', Insert: '\uE016', Space: ' ',
  ArrowLeft: '\uE012', ArrowUp: '\uE013', ArrowRight: '\uE014', ArrowDown: '\uE015', Home: '\uE011', End: '\uE010', PageUp: '\uE00E', PageDown: '\uE00F',
  ShiftLeft: '\uE008', ControlLeft: '\uE009', AltLeft: '\uE00A', MetaLeft: '\uE03D', ShiftRight: '\uE050', ControlRight: '\uE051', AltRight: '\uE052' };
/** The WebDriver key for a CDP key event. */
export function keyValue({ key, code }) {
  const f = /^F(\d+)$/.exec(code || key || '');
  if (f) return String.fromCharCode(0xE030 + Number(f[1]));
  if (NAMED[code]) return NAMED[code];
  if (String(key ?? '').length === 1) return key;
  if (NAMED[key]) return NAMED[key];
  const side = NAMED[key + 'Left'];
  if (side) return side;
  throw new Error(`firefox: no WebDriver key for ${JSON.stringify({ key, code })}`);
}
/** OT3-1733: a PNG (base64) at 1/n of its size, as CDP's clip.scale gives it: BiDi has no such thing. */
export function scaledPng(data, scale) {
  const n = 1 / scale;
  if (!Number.isInteger(n)) throw new Error(`firefox: a screenshot at scale ${scale} (only 1/2, 1/3, ...)`);
  if (n === 1) return data;
  const { width, height, rgb } = downscale(decodePng(Buffer.from(data, 'base64')), n), out = new Uint8Array(width * height * 4).fill(255);
  for (let i = 0; i < width * height; i++) for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(rgb[i * 3 + c]);
  return Buffer.from(encodePng({ width, height, data: out })).toString('base64');
}
const BUTTON = { left: 0, middle: 1, right: 2, back: 3, forward: 4 };

/** In the page, before its own scripts: capturing the mouse as the page sees it, without asking the browser (above). */
export const NO_MOUSE = `
  let on = null;
  const told = (name) => setTimeout(() => document.dispatchEvent(new Event(name)), 0);
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get() { return on && on.isConnected ? on : null; } });
  Element.prototype.requestPointerLock = function () {
    if (!navigator.userActivation.isActive && !on) { told('pointerlockerror'); return Promise.reject(new DOMException('no gesture', 'NotAllowedError')); }
    on = this; told('pointerlockchange'); return Promise.resolve();
  };
  Document.prototype.exitPointerLock = function () { if (on) { on = null; told('pointerlockchange'); } };`;

/** The BiDi socket at `url` as the CDP socket mp-harness.mjs speaks to. */
// Firefox reports a WebSocket that cannot connect as an error of type "javascript". Nothing threw: the page gets its close event
// and dials again. Chrome says the same in Log.entryAdded ("WebSocket connection to 'ws://...' failed: ..."), and so do we, with
// the time; as an exception it failed a run whose own server stops before its pages do (s241, 2026-12-25). Only this message, whole,
// and only for the game's own address: the host the page came from, or one its address names (?mp=ws://...). All else stays as it was.
export function refusedSocket(text, pageUrl) {
  const m = /^Firefox can[\u2019']t establish a connection to the server at wss?:\/\/([^/\s]+)\/\S*$/.exec(text || '');
  if (!m || !pageUrl) return false;
  let host = '', plain = String(pageUrl); try { host = new URL(pageUrl).host; plain = decodeURIComponent(plain); } catch { /* as it is */ }
  return m[1] === host || new RegExp(`wss?://${m[1].replace(/[^\w]/g, '\\$&')}(?![\\w.:-])`).test(plain);
}

export async function bidiAsCdp(url, { width = 640, height = 360, WS = WebSocket } = {}) {
  const ws = new WS(url);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', () => rej(new Error('BiDi ws error')), { once: true }); });
  const listeners = new Set(), asked = new Map();
  let id = 1, held = Promise.resolve();
  const emit = (m) => { const data = JSON.stringify(m); for (const f of [...listeners]) f({ data }); };
  const bidi = (method, params = {}) => new Promise((res, rej) => { const n = id++; asked.set(n, { res, rej, method }); ws.send(JSON.stringify({ id: n, method, params })); });
  const sid = (ctx) => 'ff:' + ctx, ctxOf = (s) => String(s || '').slice(3);
  const seen = new Set(); // the tabs somebody attached to
  const at = new Map(); // tab -> the address it was sent to
  ws.addEventListener('close', () => { for (const a of asked.values()) a.rej(new Error('the browser is gone')); asked.clear(); });
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id != null) { const a = asked.get(m.id); asked.delete(m.id); if (a) m.type === 'error' ? a.rej(new Error(`${a.method}: ${m.error} ${m.message}`)) : a.res(m.result); return; }
    const p = m.params || {}, ctx = p.context || (p.source && p.source.context);
    if (!ctx || !seen.has(ctx)) return;
    const say = (method, params) => emit({ method, params, sessionId: sid(ctx) });
    if (m.method === 'log.entryAdded') {
      if (p.type === 'console') say('Runtime.consoleAPICalled', { type: p.method === 'warn' ? 'warning' : p.method, args: (p.args || []).map((a) => (a.type === 'error' ? { type: 'error', description: p.text } : words(a))) });
      else if (p.type === 'javascript' && p.level === 'error' && !refusedSocket(p.text, at.get(ctx))) say('Runtime.exceptionThrown', { exceptionDetails: { text: p.text, exception: { description: p.text + stackOf(p.stackTrace) } } });
      else say('Log.entryAdded', { entry: { level: p.level, text: p.type === 'javascript' && p.level === 'error' ? `${p.text} [${new Date(p.timestamp || Date.now()).toISOString().slice(11, 23)}]` : p.text } });
    } else if (m.method === 'browsingContext.load') say('Page.loadEventFired', { timestamp: p.timestamp });
    else if (m.method === 'browsingContext.userPromptOpened') say('Page.javascriptDialogOpening', { type: p.type, message: p.message });
  });
  const stackOf = (s) => ((s && s.callFrames) || []).map((f) => `\n    at ${f.functionName || '<anonymous>'} (${f.url}:${f.lineNumber + 1}:${f.columnNumber + 1})`).join('');
  const caps = await bidi('session.new', { capabilities: { alwaysMatch: { unhandledPromptBehavior: { default: 'ignore' } } } });
  console.log('[harness] firefox: version ' + caps.capabilities.browserVersion); // the image takes the newest when it is built
  await bidi('script.addPreloadScript', { functionDeclaration: `() => {${NO_MOUSE}\n}` });
  await bidi('session.subscribe', { events: ['log.entryAdded', 'browsingContext.load', 'browsingContext.userPromptOpened'] });

  const act = (context, source) => { const p = held.then(() => bidi('input.performActions', { context, actions: [source] })); held = p.catch(() => {}); return p; };
  const evaluate = async (context, { expression, awaitPromise = false }) => {
    const r = await bidi('script.evaluate', { expression, target: { context }, awaitPromise, resultOwnership: 'none', serializationOptions: { maxDomDepth: 0, maxObjectDepth: null }, userActivation: false });
    if (r.type === 'exception') { const d = r.exceptionDetails; return { result: { type: 'object' }, exceptionDetails: { text: d.text, exception: { description: d.text + stackOf(d.stackTrace) } } }; }
    return { result: { type: r.result.type, value: plain(r.result) } };
  };
  const M = { // CDP method -> (params, tab)
    'Browser.getVersion': async () => ({ product: 'Firefox/' + caps.capabilities.browserVersion, userAgent: caps.capabilities.userAgent }),
    'Browser.close': () => bidi('browser.close'),
    'Target.createTarget': async ({ url: u }) => {
      const { context } = await bidi('browsingContext.create', { type: 'tab' });
      await bidi('browsingContext.setViewport', { context, viewport: { width, height } });
      await bidi('browsingContext.activate', { context }); // a tab without the focus gets no mouse lock
      if (u && u !== 'about:blank') at.set(context, u);
      if (u && u !== 'about:blank') await bidi('browsingContext.navigate', { context, url: u, wait: 'none' });
      return { targetId: context };
    },
    'Target.attachToTarget': async ({ targetId }) => { seen.add(targetId); return { sessionId: sid(targetId) }; },
    'Target.closeTarget': async ({ targetId }) => { await bidi('browsingContext.close', { context: targetId, promptUnload: false }); return { success: true }; },
    'Runtime.evaluate': (p, ctx) => evaluate(ctx, p),
    'Page.navigate': async ({ url: u }, ctx) => { at.set(ctx, u); await bidi('browsingContext.navigate', { context: ctx, url: u, wait: 'interactive' }); return { frameId: ctx }; },
    'Page.reload': (p, ctx) => { bidi('browsingContext.reload', { context: ctx, wait: 'none' }).catch(() => {}); return Promise.resolve({}); }, // its answer waits for the leave question
    'Page.bringToFront': (p, ctx) => bidi('browsingContext.activate', { context: ctx }),
    'Page.handleJavaScriptDialog': (p, ctx) => bidi('browsingContext.handleUserPrompt', { context: ctx, accept: p.accept !== false, ...(p.promptText !== undefined ? { userText: p.promptText } : {}) }),
    'Page.addScriptToEvaluateOnNewDocument': async ({ source }, ctx) => ({ identifier: (await bidi('script.addPreloadScript', { functionDeclaration: `() => {\n${source}\n}`, contexts: [ctx] })).script }),
    'Page.captureScreenshot': async ({ format = 'png', quality, clip }, ctx) => ({ data: scaledPng((await bidi('browsingContext.captureScreenshot', { context: ctx,
      format: { type: 'image/' + format, ...(quality !== undefined && format !== 'png' ? { quality: quality / 100 } : {}) },
      ...(clip ? { clip: { type: 'box', x: clip.x, y: clip.y, width: clip.width, height: clip.height } } : {}) })).data, clip?.scale ?? 1) }),
    'Network.setCacheDisabled': ({ cacheDisabled }) => bidi('network.setCacheBehavior', { cacheBehavior: cacheDisabled ? 'bypass' : 'default' }),
    'Input.dispatchKeyEvent': (p, ctx) => {
      if (p.type === 'char') return Promise.resolve({});
      return act(ctx, { type: 'key', id: 'kb', actions: [{ type: p.type === 'keyUp' ? 'keyUp' : 'keyDown', value: keyValue(p) }] });
    },
    'Input.insertText': async ({ text }, ctx) => { for (const c of text) await act(ctx, { type: 'key', id: 'kb', actions: [{ type: 'keyDown', value: c }, { type: 'keyUp', value: c }] }); return {}; },
    'Input.dispatchMouseEvent': (p, ctx) => {
      const x = Math.round(p.x), y = Math.round(p.y), button = BUTTON[p.button] ?? 0;
      if (p.type === 'mouseWheel') return act(ctx, { type: 'wheel', id: 'wh', actions: [{ type: 'scroll', x, y, deltaX: Math.round(p.deltaX || 0), deltaY: Math.round(p.deltaY || 0) }] });
      const move = { type: 'pointerMove', x, y, duration: 0 };
      const actions = p.type === 'mouseMoved' ? [move] : [move, { type: p.type === 'mousePressed' ? 'pointerDown' : 'pointerUp', button }];
      return act(ctx, { type: 'pointer', id: 'ms', parameters: { pointerType: 'mouse' }, actions });
    },
  };
  // Asked for by the harness on every client and always so in BiDi.
  for (const k of ['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable', 'Runtime.runIfWaitingForDebugger', 'Emulation.setFocusEmulationEnabled']) M[k] = async () => ({});
  return {
    addEventListener(type, f, o) { if (type === 'message') listeners.add(f); else ws.addEventListener(type, f, o); },
    removeEventListener(type, f) { if (type === 'message') listeners.delete(f); else ws.removeEventListener(type, f); },
    close() { ws.close(); },
    send(text) {
      const { id: n, method, params = {}, sessionId } = JSON.parse(text);
      const f = M[method];
      Promise.resolve().then(() => { if (!f) throw new Error('not in Firefox (firefox-cdp.mjs)'); return f(params, ctxOf(sessionId)); })
        .then((result) => emit({ id: n, result: result || {}, sessionId }), (e) => emit({ id: n, error: { message: e.message }, sessionId }));
    },
  };
}
