// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1712 pinned without a browser: the page knobs it lifts and the lines it reads exist, its two windows are
// what each leg needs under the page's own sizing, and its judge fails the clamped-canvas, 36 MP-engine case.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { pageFn } from './pagecut';

const ROOT = join(import.meta.dirname, '..', '..');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's1712-wide-canvas.mjs');
const PAGE = join(ROOT, 'play', 'index.html');
const WG = join(ROOT, 'wasm-build', 'webgpu');
const skip = [FILE, PAGE, WG].every(existsSync) ? false : 'wasm-build/ or play/ is not in this build context';
const load = async () => await import(pathToFileURL(FILE).href) as Record<string, any>;

test('s1712: the lift sets both page knobs, only with its own query', { skip }, async () => {
  const s = await load(), html = readFileSync(PAGE, 'utf8');
  for (const [search, px] of [['?mp=x&s1712=lift', 4e7], ['?mp=x', undefined]] as const) {
    const window: Record<string, number> = {};
    vm.runInNewContext(s.LIFT, { window, location: { search } });
    assert.deepEqual([window.__maxPixels, window.__maxRenderPixels], [px, px]);
  }
  assert.ok(html.includes(`window.__maxRenderPixels || ${s.BUDGET}`), 'BUDGET is the page default');
  assert.ok(html.includes('window.__maxPixels || 4000000'));
});

test('s1712: leg A is past the budget, leg B is over 8192 px and only without the caps', { skip }, async () => {
  const s = await load(), c: Record<string, any> = {};
  vm.runInNewContext(`${pageFn(readFileSync(PAGE, 'utf8'), 'omwRenderSize')}\nthis.f = omwRenderSize;`, c);
  const [w, h] = s.HIDPI.full, a = c.f(w, h, s.HIDPI.dpr, 4e6, s.BUDGET, 1);
  assert.ok(w * h * s.HIDPI.dpr ** 2 > s.BUDGET && a.w * a.h <= 4e6 * 1.001);
  assert.deepEqual([c.f(...s.WIDE, 1, 4e7, 4e7, 1)].map((r: any) => [r.w, r.h])[0], [...s.WIDE]);
  assert.ok(c.f(...s.WIDE, 1, 4e6, s.BUDGET, 1).w < 8192, 'with the caps the same window stays under the old limit');
});

test('s1712: the size lines and the judge', { skip }, async () => {
  const s = await load();
  assert.match(readFileSync(join(WG, 'omw_webgpu.cpp'), 'utf8'), /\[gpu\] surface configured %dx%d/);
  assert.match(readFileSync(join(WG, 'wg_post.cpp'), 'utf8'), /\[gpu\] post targets %dx%d samples=/);
  const log = ['[gpu] surface configured 2841x1410', '[gpu] post targets 2841x1410 samples=1 normals=0 depthResolve=0', '[gpu] post targets 8001x4500 samples=1 normals=0 depthResolve=0'];
  assert.deepEqual([s.surfaceOf(log), s.postOf(log), s.postOf([])], [[2841, 1410], [8001, 4500], null]);
  const css = [1280, 720], ok = [2667, 1500];
  assert.equal(s.sizeVerdict({ css, canvas: ok, surface: ok, post: ok }), '');
  assert.match(s.sizeVerdict({ css, canvas: [8001, 4500], surface: [8001, 4500], post: [8001, 4500] }), /past the 5.5 MP budget/);
  assert.match(s.sizeVerdict({ css, canvas: [3128, 1760], surface: [3128, 1760], post: [8001, 4500] }), /the engine draws 8001x4500 \(36\.0 MP\) behind a 3128x1760 canvas/);
  assert.match(s.sizeVerdict({ css, canvas: ok, surface: [2841, 1410], post: ok }), /surface is 2841x1410/);
  assert.match(s.sizeVerdict({ css: [3440, 1307], canvas: ok, surface: ok, post: ok }), /aspect/);
  assert.match(s.sizeVerdict({ css, canvas: ok, surface: ok, post: null }), /none logged/);
});
