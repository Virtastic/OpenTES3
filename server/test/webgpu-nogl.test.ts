// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 822: a browser that refuses WebGL 2 for a moment (its GPU process is starting again, or it holds
// 3D back from a page whose GPU was lost twice within two minutes) got "Graphics are turned off in this
// browser", and the game was over until the player found out for themselves that it was not true.

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync } from 'node:fs';
import { srcMatch } from './srcassert';
import { html, indexUrl, rendererBlock } from './rendererboot';

const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
const GL = { getExtension: () => null, getParameter: () => 'ANGLE (Intel)', RENDERER: 1 };

/** The page start with WebGL 2 refused until backMs; ss: the tab's storage. Time is the test's own. */
function start(backMs: number, ss = new Map<string, string>(), t0 = 1_800_000_000_000) {
  let t = t0, reloads = 0;
  const timers: { at: number; f: () => void }[] = [], shown: { title: string; detail: string; opts: any }[] = [], logs: string[] = [];
  const g: any = { navigator: { userAgent: 'x' }, append: (s: string) => logs.push(s),
    fatalOverlay: (title: string, detail: string, _r: unknown, o: unknown) => shown.push({ title, detail, opts: o }),
    setTimeout: (f: () => void, ms: number) => timers.push({ at: t + ms, f }), Date: { now: () => t }, JSON, Number, String, Math,
    sessionStorage: { getItem: (k: string) => ss.get(k) ?? null, setItem: (k: string, v: string) => ss.set(k, v) },
    location: { pathname: '/index.html', reload: () => { reloads++; } }, AbortController, clearTimeout: () => {},
    fetch: () => new Promise(() => {}),
    document: { getElementById: () => null, createElement: () => ({ getContext: () => (t - t0 >= backMs ? GL : null) }) } };
  g.window = g;
  vm.runInNewContext(`${rendererBlock('PREFLIGHT')}\n${rendererBlock('GLCHECK')}\n${rendererBlock('GLWAIT')}\n${rendererBlock('GPURELOAD')}`, g);
  const run = (ms: number) => {
    for (const end = t + ms; timers.length;) {
      timers.sort((a, b) => a.at - b.at);
      if (timers[0]!.at > end) break;
      const next = timers.shift()!; t = next.at; next.f();
    }
  };
  return { g, ss, shown, logs, run, reloads: () => reloads, now: () => t };
}

test('WebGL 2 refused for a moment: the page starts again by itself once the browser gives it', opts, () => {
  const p = start(5000);
  p.g.omwGlRefused();
  assert.equal(p.shown.length, 1);
  assert.match(p.shown[0]!.title, /turned off/, 'nothing was lost: the settings are the likely reason');
  p.run(4000);
  assert.equal(p.reloads(), 0);
  p.run(4000);
  assert.equal(p.reloads(), 1);
  assert.equal(p.g.__omwAllowLeave, true);
  p.run(60_000);
  assert.equal(p.reloads(), 1, 'once');
});

test('WebGL 2 that never comes: one panel, and the asking ends', opts, () => {
  const p = start(Infinity);
  p.g.omwGlRefused();
  p.run(3600_000);
  assert.deepEqual([p.shown.length, p.reloads()], [1, 0]);
  assert.ok(p.now() < 1_800_000_000_000 + 10 * 60_000, 'no timer left after some minutes');
});

test('after a lost GPU the panel says so, and offers to try again', opts, () => {
  const a = start(0);
  a.g.__omwGpuReload(); // the page's own reload after a loss
  const b = start(130_000, a.ss, a.now() + 4000);
  b.g.omwGlRefused();
  assert.doesNotMatch(b.shown[0]!.title + b.shown[0]!.detail, /turned off|settings/);
  assert.deepEqual([b.shown[0]!.opts.actionLabel, b.shown[0]!.opts.actionHref], ['Try again', undefined]);
  b.run(140_000);
  assert.equal(b.reloads(), 1, 'back by itself when the two minutes are over');
});

test('a browser that refuses at every page start is not reloaded for ever', opts, () => {
  const ss = new Map<string, string>();
  let reloads = 0;
  for (let i = 0, t = 1_800_000_000_000; i < 10; i++, t += 5000) {
    const p = start(1000, ss, t);
    p.g.omwGlRefused(); p.run(4000); reloads += p.reloads();
  }
  assert.equal(reloads, 3);
});

test('the page start uses it', opts, () => {
  srcMatch(html, /if \(!omwGl\.ok\) \{[^}]*else omwGlRefused\(\);/); // with WebGPU: finding 1346
});
