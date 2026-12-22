// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The canvas and the engine agree on the picture's size, inside the page's budget, at boot and after a
// resize. SDL 2.32.10's emscripten window code (CreateWindow, SetWindowSize, HandleResize,
// GetWindowSizeInPixels) is modelled below, driven by the page's own omwRenderSize and
// omwInstallCanvasClamp and by the window flags engine.cpp passes on the web. The first test pins the
// model to live sequences ('[gpu] surface configured', 2026-12-13..22) with the flags they ran on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { pageFn } from './pagecut';

const ROOT = join(process.cwd(), '..');
const PAGE = join(ROOT, 'play', 'index.html');
const ENGINE = join(ROOT, 'openmw', 'apps', 'openmw', 'engine.cpp');
const skip = [PAGE, ENGINE].every(existsSync) ? false : 'play/ or openmw/ is not in this build context';

type Size = [number, number];
interface Shot { canvas: Size; engine: Size }
interface Flags { resizable: boolean; hidpi: boolean }

function run(css: Size, dpr: number, resizes: Size[], flags: Flags, clamp: boolean): Shot[] {
  const html = readFileSync(PAGE, 'utf8');
  const P: Record<string, any> = {};
  vm.runInNewContext(`${pageFn(html, 'omwRenderSize')}\n${pageFn(html, 'omwInstallCanvasClamp')}\nthis.size = omwRenderSize; this.clamp = omwInstallCanvasClamp;`, P);
  const st: Record<string, number> = { width: 300, height: 150 }, proto = {};
  for (const k of ['width', 'height']) Object.defineProperty(proto, k, { configurable: true, get: () => st[k], set: (v: number) => { st[k] = v; } });
  const canvas = Object.create(proto) as { width: number; height: number };
  const win = { innerWidth: css[0], innerHeight: css[1], devicePixelRatio: dpr };
  if (clamp) P.clamp(canvas, win, proto, () => {});
  const ratio = flags.hidpi ? dpr : 1, w = { w: 0, h: 0 };
  const setCanvas = (x: number, y: number) => { canvas.width = Math.trunc(x); canvas.height = Math.trunc(y); };
  const drawable = (): Size => [Math.trunc(w.w * ratio), Math.trunc(w.h * ratio)];
  const setWindowSize = (x: number, y: number) => { w.w = Math.trunc(x); w.h = Math.trunc(y); setCanvas(w.w * ratio, w.h * ratio); };
  const want = () => P.size(win.innerWidth, win.innerHeight, dpr, 4000000, 5500000, 1) as { w: number; h: number };
  const cssSized = () => { w.w = Math.trunc(win.innerWidth); w.h = Math.trunc(win.innerHeight); setCanvas(win.innerWidth * ratio, win.innerHeight * ratio); };
  const shot = (): Shot => ({ canvas: [canvas.width, canvas.height], engine: drawable() });
  const out: Shot[] = [];
  // engine.cpp createWindow: SDL_CreateWindow at the page's size, then the drawable correction.
  const b = want();
  if (flags.resizable) cssSized(); else setWindowSize(b.w, b.h);
  const d = drawable();
  if (d[0] !== w.w || d[1] !== w.h) setWindowSize(b.w * w.w / d[0] + 0.5, b.h * w.h / d[1] + 0.5);
  out.push(shot());
  for (const r of resizes) {
    [win.innerWidth, win.innerHeight] = r;
    if (flags.resizable) { cssSized(); out.push(shot()); }           // SDL's own resize handler
    const q = want();                                                // the page's debounced timer
    if (q.w !== canvas.width || q.h !== canvas.height) setWindowSize(q.w, q.h);
    out.push(shot());
  }
  return out;
}

function engineFlags(): Flags {
  const src = readFileSync(ENGINE, 'utf8');
  const i = src.indexOf('Uint32 flags = SDL_WINDOW_OPENGL');
  assert.ok(i > 0, 'engine.cpp still builds the window flags');
  const cut = /#ifdef __EMSCRIPTEN__[^#]*?flags &= ~static_cast<Uint32>\(([^)]*)\);\s*#endif/.exec(src.slice(i, i + 1600))?.[1] ?? '';
  return { resizable: !cut.includes('SDL_WINDOW_RESIZABLE'), hidpi: !cut.includes('SDL_WINDOW_ALLOW_HIGHDPI') };
}

test('the SDL model gives the canvas sizes live logged', { skip }, () => {
  const old: Flags = { resizable: true, hidpi: true };
  const sizes = (css: Size, dpr: number, to: Size) => run(css, dpr, [to], old, false).map((s) => s.canvas.join('x'));
  assert.deepEqual(sizes([1280, 635], 3, [1280, 720]), ['2841x1410', '3840x2160', '8001x4500']);
  assert.deepEqual(sizes([1440, 816], 2, [1440, 815]), ['2658x1506', '2880x1630', '5316x3010']);
  assert.deepEqual(sizes([3440, 1307], 1, [3440, 1307]), ['3440x1307', '3440x1307', '3245x1233']);
  assert.equal(sizes([384, 750], 3.75, [384, 694])[2], '5400x9761');
});

const CASES: Array<[string, Size, number, Size[]]> = [
  ['a 4K screen at 300%, then fullscreen', [1280, 635], 3, [[1280, 720]]],
  ['a 1440x900 laptop at 200%, resized', [1440, 800], 2, [[1440, 900]]],
  ['a 4K screen at 100%, boot', [3840, 2160], 1, []],
  ['a 5120x1440 screen at 100%, boot', [5120, 1440], 1, []],
  ['a 1080p laptop at 125%, fullscreen', [1536, 730], 1.25, [[1536, 864]]],
  ['a 1080p laptop at 150%, a size SDL and the page round differently', [1280, 593], 1.5, [[1280, 593]]],
  ['a phone at 375%, rotated bars', [384, 750], 3.75, [[384, 694]]],
];
for (const [name, css, dpr, resizes] of CASES) {
  test(`one size for canvas and engine, inside the budget: ${name}`, { skip }, () => {
    const shots = run(css, dpr, resizes, engineFlags(), true);
    const native = Math.max(...[css, ...resizes].map(([w, h]) => w * dpr * h * dpr));
    for (const s of shots) {
      assert.equal(s.engine.join('x'), s.canvas.join('x'), 'the engine draws another size than the canvas holds');
      const px = s.canvas[0] * s.canvas[1];
      assert.ok(px <= 4000000 * 1.005, `${s.canvas.join('x')} is past the 4 MP budget`);
      assert.ok(px <= native * 1.01, `${s.canvas.join('x')} is more pixels than the screen has`);
    }
  });
}
