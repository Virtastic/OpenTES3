// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1698 (finding 240): a live window resize (F11, fullscreen, browser zoom, a split screen)
// recomputed the canvas at native size and dropped the player's SSAA factor; the page still
// recorded the old factor, so re-picking antialiasing in Options did nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { pageFn } from './pagecut';
import { srcMatch } from './srcassert';

const path = join(process.cwd(), '..', 'play', 'index.html');

test('a window resize keeps the SSAA factor (finding 240)', { skip: !existsSync(path) }, () => {
  const html = readFileSync(path, 'utf8');
  const src = pageFn(html, 'omwRenderSize');
  assert.ok(src, 'one render-size formula exists');
  const ctx: { omwRenderSize?: (...a: number[]) => { w: number; h: number; eff: number } } = {};
  vm.runInNewContext(src + '\nthis.omwRenderSize = omwRenderSize;', ctx);
  const f = ctx.omwRenderSize!;
  // 1280x720 at DPR 1 with 2x SSAA: the canvas is 2560x1440 before and after a resize to the same size.
  const r = f(1280, 720, 1, 4000000, 5500000, 2);
  assert.equal(r.w, 2560); assert.equal(r.h, 1440); assert.equal(r.eff, 2);
  // A 4K window: 2x would pass the memory ceiling, so the factor is clamped, never dropped to native.
  const big = f(3840, 2160, 1, 4000000, 5500000, 2);
  assert.ok(big.eff > 1 && big.w * big.h <= 5500000 + 4000, 'clamped, still supersampled');
  assert.equal(f(1280, 720, 1, 4000000, 5500000, 1).w, 1280, 'no SSAA: native');
  // The resize handler must go through it with the wanted factor, not the bare native size.
  const resize = html.slice(html.indexOf("window.addEventListener('resize'"), html.indexOf('window.__omwSetSSAA = function'));
  srcMatch(resize, /omwRenderSize\([^;]*window\.__ssaaWanted/);
  srcMatch(resize, /window\.__ssaaCurrent = rs\.eff/);
  srcMatch(html, /window\.__ssaaWanted = factor;/);
});
