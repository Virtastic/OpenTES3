// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1521: on a screen with a scale of 125 or 150 %, or with the browser zoomed, the picture was often a pixel wider or
// higher than the screen's: the page took it from innerWidth, a whole number of CSS pixels. The browser then squeezed all of
// it by that pixel, and the middle went soft. The page's own code at the start, after a resize and after a change of the
// antialiasing, in a window that is W x H pixels of the screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { pageFn } from './pagecut';
import { srcMatch } from './srcassert';

const file = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const page = { skip: existsSync(file) ? false : 'play/ is not part of the server image' };
const html = page.skip ? '' : readFileSync(file, 'utf8');
const cut = (from: string, to: string) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a > 0 && b > a, from); return html.slice(a, b + to.length); };

/* eslint-disable @typescript-eslint/no-explicit-any */
// Chromium cuts innerWidth (AdjustInt, absolute_zoom), Firefox rounds it; both lay the canvas out on whole pixels of the screen.
const ROUND: Record<string, (n: number) => number> = { cut: (n) => Math.floor(n + 0.01), round: Math.round };
function tab(W: number, H: number, dpr: number, how = 'cut', box = true) {
  const sent: string[] = [], w: any = { addEventListener: (t: string, f: () => void) => { if (t === 'resize') w.onResize = f; } };
  const canvas: any = { width: 300, height: 150, focus: () => {}, addEventListener: () => {} };
  const to = (x: number, y: number, r: number) => {
    const css = (n: number) => ROUND[how]!((how === 'cut' && r !== 1 ? n + 0.5 : n) / r);
    Object.assign(w, { innerWidth: css(x), innerHeight: css(y), devicePixelRatio: r });
    if (box) canvas.getBoundingClientRect = () => ({ width: Math.fround(x / r), height: Math.fround(y / r) });
  };
  to(W, H, dpr);
  const kept: Record<string, string> = {};
  const c = { window: w, canvas, location: { search: '' }, localStorage: { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } },
    append: () => {}, clearTimeout: () => {}, setTimeout: (f: () => void) => { f(); return 1; }, Module: undefined as any };
  const fns = ['omwScreenBox', 'omwGuiScale', 'omwRenderSize', 'omwCanvasSnap', 'omwCanvasSnapOn', 'omwFullRes'].map((f) => pageFn(html, f) ?? '').join('\n');
  vm.runInNewContext(`${fns}\n${cut('   var dpr = window.devicePixelRatio || 1;', 'canvas.width = window.__renderW; canvas.height = window.__renderH;')}
${cut('   var resizeTimer = null;', '\n   });\n')}\n${cut('   window.__omwSetSSAA = function(factor){', '\n   };\n')}
${html.includes('window.__omwDrawNative = ') ? cut('   window.__omwDrawNative = function(){', '\n   };\n') : ''}`, c);
  const size = () => `${canvas.width}x${canvas.height}`;
  const engine = () => { c.Module = w.Module = { __omwRuntimeUp: true, __omwRunning: true, _omw_set_resolution: (x: number, y: number) => { sent.push(`${x}x${y}`); canvas.width = x; canvas.height = y; } }; };
  return { w, size, engine, sent, to: (x: number, y: number, r: number) => { to(x, y, r); w.onResize(); return size(); } };
}

const SCREENS: [number, number, number][] = [ // the window in pixels of the screen, and the ratio
  [2560, 1305, 1.5], [2560, 1481, 1.5], [1920, 952, 1.25], [1920, 949, 1.5], [1920, 953, 1.1], [1920, 951, 1.375],
  [2560, 1306, 1.65], [2400, 1351, 2], [2160, 1241, 3], [1920, 953, 1], [1366, 633, 1],
];
for (const how of Object.keys(ROUND)) test(`OT3-1521: a pixel drawn is a pixel of the screen (innerWidth: ${how})`, page, () => {
  const bad: string[] = [];
  for (const [W, H, dpr] of SCREENS) {
    const t = tab(W, H, dpr, how), want = `${W}x${H}`;
    if (t.size() !== want) bad.push(`start at ${dpr}: ${t.size()}, not ${want}`);
    const u = tab(1000, 700, 1, how); u.engine();
    if (u.to(W, H, dpr) !== want) bad.push(`resized at ${dpr}: ${u.size()}, not ${want}`);
    u.w.__omwSetSSAA(1.2); u.w.__omwSetSSAA(1);
    if (u.size() !== want) bad.push(`antialiasing off again at ${dpr}: ${u.size()}, not ${want}`);
  }
  assert.deepEqual(bad.slice(0, 5), []);
});

test('OT3-1521: the menus keep their size, and a window that stays sends the engine nothing', page, () => {
  const t = tab(2560, 1305, 1.5); t.engine();
  assert.ok(Math.abs(t.w.__guiScale - 1.5) < 0.002, String(t.w.__guiScale));
  t.to(2560, 1305, 1.5);
  assert.deepEqual(t.sent, []);
});

test('OT3-1521: an odd window at 200 or 300 % makes the letters at 2 or 3, not one size up', page, () => {
  const scales: string[] = [];
  for (const how of Object.keys(ROUND)) for (const [W, H, dpr] of [[2401, 1351, 2], [2399, 1351, 2], [2161, 1241, 3], [2162, 1241, 3], [2160, 1240, 3]] as const) {
    const t = tab(W, H, dpr, how), at = `${W} wide at ${dpr} (${how})`;
    if (t.w.__guiScale !== dpr) scales.push(`${at}: ${t.w.__guiScale}`);
    const u = tab(1000, 700, 1, how); u.engine(); u.to(W, H, dpr);
    if (u.w.__guiScale !== dpr) scales.push(`${at}, resized: ${u.w.__guiScale}`);
    u.w.__omwSetSSAA(1.2); u.w.__omwSetSSAA(1);
    if (u.w.__guiScale !== dpr) scales.push(`${at}, antialiasing off again: ${u.w.__guiScale}`);
  }
  assert.deepEqual(scales.slice(0, 5), []);
  assert.equal(tab(2560, 1305, 1.5).w.__guiScale.toFixed(4), '1.5000', 'what lies between stays');
});

test('OT3-1521: the 4 megapixels stay, and a box that is not the window is not believed', page, () => {
  const t = tab(3840, 2025, 1.5), [w, h] = t.size().split('x').map(Number) as [number, number];
  assert.ok(w * h <= 4_000_000 * 1.001 && w * h > 3_990_000, t.size());
  assert.equal(tab(1920, 950, 1.25, 'cut', false).size(), '1920x950', 'no box: as before');
  const f = new Function(`${pageFn(html, 'omwScreenBox')}; return omwScreenBox;`)() as (c: unknown, w: unknown) => unknown;
  assert.deepEqual(f({ getBoundingClientRect: () => ({ width: 0, height: 0 }) }, { innerWidth: 1280, innerHeight: 720 }), { w: 1280, h: 720 });
});

test('OT3-1521: ?fullres=1: only a strong card on high draws more than 4 megapixels', page, () => {
  const may = new Function(`${pageFn(html, 'omwFullRes')}; return omwFullRes;`)() as (q: string, tier: string, gpu: string) => boolean;
  for (const gpu of ['dgpu', 'apple']) assert.equal(may('?mp=1&fullres=1', 'high', gpu), true, gpu);
  for (const [q, tier, gpu] of [['?fullres=1', 'high', 'igpu'], ['?fullres=1', 'high', ''], ['?fullres=1', 'high', 'sw'], ['?fullres=1', 'mid', 'dgpu'], ['?fullres=1', 'low', 'dgpu'], ['', 'high', 'dgpu'], ['?fullres=0', 'high', 'dgpu']] as const)
    assert.equal(may(q, tier, gpu), false, `${q} ${tier} ${gpu}`);
  // The engine's window is made with the size that comes out of it. A card or a chip held below its tier (OT3-1134, OT3-1229) gets no more pixels.
  srcMatch(html, /if \(!__cardCap && !__appleCap && omwFullRes\(location\.search, __tier, __gpuClass\)\) \{ window\.__omwDrawNative\(\); rW = window\.__renderW; rH = window\.__renderH; \}/);
  assert.ok(html.indexOf('window.__omwDrawNative(); rW') < html.indexOf("'resolution x = ' + rW"));
});

test('OT3-1521: with it a dense laptop is drawn pixel for pixel, 4K up to 5.5 megapixels, and both stay so', page, () => {
  const t = tab(2880, 1580, 2);
  assert.notEqual(t.size(), '2880x1580', 'as it is: 4 megapixels');
  t.w.__omwDrawNative();
  assert.deepEqual([t.size(), t.w.__renderW, t.w.__renderH, t.w.__guiScale], ['2880x1580', 2880, 1580, 2]);
  t.engine();
  assert.equal(t.to(2880, 1700, 2), '2880x1700', 'after a resize too');
  t.w.__omwSetSSAA(1.5); t.w.__omwSetSSAA(1);
  assert.equal(t.size(), '2880x1700');
  const k = tab(3840, 2025, 1.5); k.w.__omwDrawNative();
  const [w, h] = k.size().split('x').map(Number) as [number, number];
  assert.ok(w * h > 5_490_000 && w * h <= 5_500_000 * 1.001, k.size());
  const s = tab(1920, 950, 1.25); s.w.__omwDrawNative();
  assert.equal(s.size(), '1920x950', 'a small screen has nothing more to draw');
  const held = tab(2880, 1580, 2), was = held.size(); held.w.__maxPixels = 2_000_000; held.w.__omwDrawNative();
  assert.equal(held.size(), was, 'a budget somebody has set stays');
});

// OT3-3674: 100vh on a tablet or a phone goes on behind the address bar, innerHeight does not: the page drew for innerHeight, the
// browser stretched it over the taller canvas, and the lowest strip, with the health bars, lay outside.
test('OT3-3674: the canvas is as high as what the browser shows', page, () => {
  const rule = /^ #canvas\{([^}]*)\}/m.exec(html)?.[1] ?? '';
  const heights = rule.split(';').filter((d) => d.startsWith('height:'));
  assert.deepEqual(heights, ['height:100vh', 'height:100dvh'], 'the last one counts; a browser without dvh keeps the first');
});
