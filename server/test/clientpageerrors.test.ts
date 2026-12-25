// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 422 and 423: the page's own error handling, executed. The fetch wrapper, the
// fatal panel and the 'error'/'unhandledrejection' handlers are taken out of play/index.html and run
// against a fake window: a dropped openmw.data reloads once before it becomes a panel, the downloads
// a fatal panel cancels are not failures, and a browser extension's exceptions are not the game's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { clientLogLevel } from '../src/core/clientquirks';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const opts = html ? {} : { skip: 'play/ is not part of the server image' };

function cut(from: string, to: string): string {
  const a = html.indexOf(from);
  assert.ok(a >= 0, `play/index.html has ${JSON.stringify(from)}`);
  const b = html.indexOf(to, a);
  assert.ok(b > a, `...and ${JSON.stringify(to)} after it`);
  return html.slice(a, b);
}

const DATA = 'e/541aa95e601e/openmw.data', DEMO = 'demo/e5ee109bb99a/openmw-demo.data';

// One page load. `store` is the tab's sessionStorage, kept across loads.
function page(store: Record<string, string> = {}, running = false) {
  const wrapper = cut(' // WHICH REQUEST FAILED.', ' // OT3-642: BROWSER TAB MEMORY.');
  const fatal = cut(' function fatalOverlay(', ' // OT3-159 PRE-FLIGHT.');
  const handlers = cut(' // Finding 423: a browser extension', '</script>\n<script src="streamfs.js">');
  const logs: [string, string | undefined][] = [], timers: [() => void, number][] = [];
  const listeners: Record<string, (e: unknown) => void> = {};
  let panels = 0, reloads = 0, stops = 0, detail = '';
  const el = (): Record<string, unknown> => ({ style: {}, setAttribute() {}, addEventListener() {}, focus() {}, querySelector: () => null,
    appendChild(c: Record<string, unknown>) { if (c.id === 'omw-fatal-d') detail = String(c.textContent); } });
  const win: Record<string, unknown> = {
    Module: running ? { __omwRunning: true, calledRun: true } : {},
    addEventListener: (n: string, f: (e: unknown) => void) => { listeners[n] = f; },
    stop: () => { stops++; }, fetch: () => Promise.reject(new TypeError('NetworkError when attempting to fetch resource.')),
  };
  const ctx = {
    window: win, Module: win.Module, killEngine: () => {}, append: (t: string, c?: string) => { logs.push([t, c]); }, showLogOnce: () => { logs.push(['(debug log opened)', undefined]); },
    location: { origin: 'https://x.test', href: 'https://x.test/play', reload: () => { reloads++; } },
    document: { getElementById: () => (panels ? {} : null), createElement: el, body: { appendChild: () => { panels++; } } },
    sessionStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } },
    setTimeout: (f: () => void, ms: number) => { timers.push([f, ms]); return timers.length; },
  };
  new Function(...Object.keys(ctx), `${wrapper}\n${fatal}\n${handlers}\nwindow.fatalOverlay = fatalOverlay;`)(...Object.values(ctx));
  return {
    reject: (message: string, stack?: string) => { let prevented = false; const reason = { message, stack }; listeners.unhandledrejection!({ reason, preventDefault: () => { prevented = true; } }); return prevented; },
    error: (message: string, filename = '', stack = '') => listeners.error!({ message, filename, error: stack ? { stack } : undefined }),
    fatal: win.fatalOverlay as (t: string, d: string) => void,
    fetch: win.fetch as (u: string) => Promise<unknown>,
    logs, runTimers: () => { for (const [f] of timers.splice(0)) f(); },
    get panels() { return panels; }, get reloads() { return reloads; }, get stops() { return stops; }, get detail() { return detail; },
  };
}

test('finding 422: openmw.data lost to the network reloads once on its own, then says so', opts, () => {
  const tab: Record<string, string> = {};
  const p = page(tab);
  p.reject('Network Error: ' + DATA);
  assert.equal(p.panels, 0, 'no panel for the first drop');
  p.reject('Network Error: ' + DEMO); // the demo's two packages drop together
  assert.equal(p.panels, 0, 'the second package of the same drop does not flash a panel over the reload');
  p.runTimers();
  assert.equal(p.reloads, 1, 'one reload');
  assert.ok(p.logs.some(([t]) => t === '[boot] download interrupted -- reloading once'));
  const again = page(tab);
  again.reject('Network Error: ' + DATA);
  again.runTimers();
  assert.equal(again.reloads, 0, 'not a loop');
  assert.equal(again.panels, 1);
});

test('finding 422: a refused package (an HTTP status) and a lost one in a running game are not reloaded', opts, () => {
  const p = page();
  p.reject('404: https://x.test/' + DATA);
  assert.equal(p.panels, 1, 'a reload cannot fix a missing file');
  p.runTimers(); assert.equal(p.reloads, 0);
  const q = page({}, true);
  q.reject('Network Error: ' + DATA);
  q.runTimers(); assert.equal(q.reloads, 0, 'never under a running game');
});

test('finding 422: the downloads a fatal panel cancels are neither failures nor a reason to reload', opts, async () => {
  const p = page();
  p.fatal('Not enough memory to start the game', '...');
  assert.equal(p.stops, 1, 'the panel cancels the downloads');
  await assert.rejects(p.fetch('/' + DATA), /NetworkError/, 'the caller still hears of it');
  for (const m of ['Network Error: ' + DATA, 'Network Error: ' + DEMO, 'NetworkError when attempting to fetch resource.', 'Failed to fetch', 'network error'])
    p.reject(m);
  p.runTimers();
  assert.equal(p.reloads, 0, 'the panel stays: a reload would take the message away');
  assert.equal(p.logs.length, 0, 'nothing logged');
  assert.equal(p.panels, 1);
  p.reject('boom');
  assert.ok(p.logs.some(([t]) => t === 'unhandled rejection: boom'), 'any other rejection is still logged');
});

test('finding 422: a fetch that fails on its own is still named', opts, async () => {
  const p = page();
  await assert.rejects(p.fetch('/' + DATA));
  assert.equal(p.logs[0]![0], '[net] fetch failed: /' + DATA + ' (NetworkError when attempting to fetch resource.)');
});

test('finding 422: the server files a package the page reloads for as a warning', () => {
  assert.equal(clientLogLevel('unhandled rejection: Network Error: ' + DATA), 'warn');
  assert.equal(clientLogLevel('unhandled rejection: Network Error: ' + DEMO), 'warn');
  assert.equal(clientLogLevel('unhandled rejection: 404: https://x.test/' + DATA + ' error'), 'error');
});

// Live 2026-12: a Tampermonkey user script's keydown handler, 105 times in one session.
const EXT = 'chrome-extension://dhdgffkkebhmkfjojejmpbldmpobfkfo/userscript.html?name=x.user.js&id=1';
const MSG = "Uncaught TypeError: Cannot read properties of undefined (reading 'currentSrc')";
test('finding 423: a browser extension\'s exceptions are said once, never as the game\'s', opts, () => {
  const p = page();
  for (let i = 0; i < 5; i++) p.error(MSG, EXT, `TypeError: x\n    at a (${EXT}:40:7)`);
  p.error(MSG, '', `TypeError: x\n    at a (${EXT}:40:7)\n    at b (https://x.test/play:1:1)`); // no filename: the throwing frame decides
  p.error('Error: boom', 'moz-extension://1b2c/content.js', 'a@moz-extension://1b2c/content.js:1:1');
  assert.equal(p.reject('ext boom', `Error: ext boom\n    at a (${EXT}:40:7)`), false);
  assert.equal(p.logs.length, 1, 'one line per page: ' + JSON.stringify(p.logs));
  srcMatch(p.logs[0]![0], /^\[page\] a browser extension threw /);
  assert.equal(p.logs[0]![1], undefined, 'not an error');
  p.error('uncaught exception: out of memory', EXT);
  p.runTimers();
  assert.equal(p.reloads, 0, 'an extension out of memory does not restart the game');
});

test('finding 423: the page\'s own error keeps its line, stack and all, also when an extension called it', opts, () => {
  const p = page();
  p.error('TypeError: ours', 'https://x.test/play', `TypeError: ours\n    at ours (https://x.test/play:9:9)\n    at a (${EXT}:40:7)`);
  p.error('Error: bare');
  assert.deepEqual(p.logs.map(([t, c]) => [t.split('\n')[0], c]), [['window error: TypeError: ours', 'err'], ['STACK:', 'err'],
    ['(debug log opened)', undefined], ['window error: Error: bare', 'err'], ['(debug log opened)', undefined]]);
});
