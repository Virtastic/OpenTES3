// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1799: SDL's emscripten backend (RESIZABLE | ALLOW_HIGHDPI, CSS-sized canvas) writes the canvas
// at CSS size x devicePixelRatio, past the page's omwRenderSize cap: live saw 9144x3936 (36 MP).
// The page clamps every canvas.width/height write to the hard budget at the window's aspect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { pageFn } from './pagecut';
import { srcMatch } from './srcassert';

const path = join(process.cwd(), '..', 'play', 'index.html');

type Clamp = (c: object, w: object, p: object, log: (m: string) => void) => boolean;

function fakeCanvasProto() {
  const store = new WeakMap<object, { w: number; h: number }>();
  const st = (o: object) => { let s = store.get(o); if (!s) { s = { w: 300, h: 150 }; store.set(o, s); } return s; };
  const proto = {};
  Object.defineProperty(proto, 'width', { configurable: true, get(this: object) { return st(this).w; }, set(this: object, v: number) { st(this).w = v; } });
  Object.defineProperty(proto, 'height', { configurable: true, get(this: object) { return st(this).h; }, set(this: object, v: number) { st(this).h = v; } });
  return proto;
}

test('a 36 MP canvas write (SDL at CSS x DPR 3) is clamped to the budget, logged once', { skip: !existsSync(path) }, () => {
  const html = readFileSync(path, 'utf8');
  const src = pageFn(html, 'omwInstallCanvasClamp');
  assert.ok(src, 'the canvas clamp exists');
  const ctx: { omwInstallCanvasClamp?: Clamp } = {};
  vm.runInNewContext(src + '\nthis.omwInstallCanvasClamp = omwInstallCanvasClamp;', ctx);
  const proto = fakeCanvasProto();
  const canvas = Object.create(proto) as { width: number; height: number };
  const win: Record<string, number> = { innerWidth: 3048, innerHeight: 1312, devicePixelRatio: 3 };
  const logs: string[] = [];
  assert.equal(ctx.omwInstallCanvasClamp!(canvas, win, proto, (m) => logs.push(m)), true);
  // The page's own capped size passes untouched.
  canvas.width = 3049; canvas.height = 1312;
  assert.deepEqual([canvas.width, canvas.height], [3049, 1312]);
  assert.equal(logs.length, 0);
  // SDL writes CSS x DPR.
  canvas.width = 9144; canvas.height = 3936;
  assert.ok(canvas.width * canvas.height <= 5500000 * 1.01, `clamped to the budget, got ${canvas.width}x${canvas.height}`);
  assert.ok(Math.abs(canvas.width / canvas.height - 3048 / 1312) < 0.01, 'window aspect kept');
  assert.equal(logs.length, 1, 'logged once');
  assert.match(logs[0]!, /^\[resize\] clamped 9144x1312 -> \d+x1312/);
  assert.equal(win.__omwCanvasClamps, 2);
  // A lower tier budget is honoured.
  win.__maxRenderPixels = 2500000;
  canvas.width = 9144; canvas.height = 3936;
  assert.ok(canvas.width * canvas.height <= 2500000 * 1.01);
  // Installed before the page's first write, on the main canvas.
  const iife = html.indexOf("try { omwInstallCanvasClamp(canvas, window, HTMLCanvasElement.prototype");
  assert.ok(iife > 0 && iife < html.indexOf('canvas.width = window.__renderW; canvas.height = window.__renderH;'));
  srcMatch(html, /omwInstallCanvasClamp\(canvas, window, HTMLCanvasElement\.prototype/);
});
