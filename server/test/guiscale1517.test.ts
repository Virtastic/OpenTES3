// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1517 (OT3-2768): the window goes to a screen with the same pixels and another scaling, or the browser is
// zoomed: the drawing buffer stays, the pixels per CSS pixel do not, and the engine must hear of it (it sizes the
// menus by them). The page's own resize handler, executed; the engine's half by its source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { pageFn } from './pagecut';
import { srcMatch } from './srcassert';

const path = join(process.cwd(), '..', 'play', 'index.html');
const engine = join(process.cwd(), '..', 'openmw', 'apps', 'openmw', 'engine.cpp');

function page(cssW: number, cssH: number, dpr: number) {
  const html = readFileSync(path, 'utf8');
  const a = html.indexOf('   var resizeTimer = null;'), b = html.indexOf('   // DEVICE PIXEL RATIO CHANGE WITHOUT A RESIZE', a);
  assert.ok(a > 0 && b > a);
  const sent: string[] = []; let onResize = () => {};
  const w: any = { innerWidth: cssW, innerHeight: cssH, devicePixelRatio: dpr, addEventListener: (_t: string, f: () => void) => { onResize = f; } };
  const canvas = { width: Math.round(cssW * dpr), height: Math.round(cssH * dpr) };
  w.__guiScale = canvas.width / cssW;
  w.Module = { __omwRuntimeUp: true, __omwRunning: true, _omw_set_resolution: (x: number, y: number) => { sent.push(`${x}x${y}`); canvas.width = x; canvas.height = y; } };
  vm.runInNewContext(`${pageFn(html, 'omwRenderSize')}\n${pageFn(html, 'omwScreenBox')}\n${pageFn(html, 'omwGuiScale')}\n${pageFn(html, 'omwCanvasSnap')}\n${html.slice(a, b)}`,
    { window: w, canvas, Module: w.Module, append: () => {}, clearTimeout: () => {}, setTimeout: (f: () => void) => { f(); return 1; } });
  return { sent, w, to: (x: number, y: number, r: number) => { w.innerWidth = x; w.innerHeight = y; w.devicePixelRatio = r; onResize(); return sent.splice(0); } };
}

test('the same pixels at another scaling reach the engine; nothing changed does not', { skip: !existsSync(path) }, () => {
  const p = page(1280, 720, 1.5); // a laptop at 150 %
  assert.deepEqual(p.to(1280, 720, 1.5), []);
  assert.deepEqual(p.to(1920, 1080, 1), ['1920x1080'], 'full screen on a 100 % monitor of the same resolution');
  assert.equal(p.w.__guiScale, 1);
  assert.deepEqual(p.to(1920, 1080, 1), []);
  assert.deepEqual(p.to(960, 540, 2), ['1920x1080'], 'the browser zoomed to 200 %');
  assert.deepEqual(p.to(1600, 900, 1), ['1600x900'], 'an ordinary resize, once');
});

test('the engine passes a size that stays on to the GUI: SDL sends no event for it', { skip: !existsSync(engine) }, () => {
  const src = readFileSync(engine, 'utf8');
  const f = src.slice(src.indexOf('void omw_set_resolution('), src.indexOf('void omw_set_render_scale('));
  srcMatch(f, /SDL_GetWindowSize\(window, &oldW, &oldH\);\s*SDL_SetWindowSize\(window, w, h\);[\s\S]*if \(oldW == w && oldH == h\)[\s\S]*SDL_WINDOWEVENT_SIZE_CHANGED;[\s\S]*SDL_PushEvent\(&event\);/);
});
