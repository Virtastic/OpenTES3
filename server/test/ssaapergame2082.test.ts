// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2082: the page kept the antialiasing factor once for the whole site, Options keeps the choice per game. A factor
// chosen online was used in single player, where Options said Off and picking Off changed nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { pageFn } from './pagecut';

const file = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const page = { skip: existsSync(file) ? false : 'play/ is not part of the server image' };
const html = page.skip ? '' : readFileSync(file, 'utf8');
type Of = (txt: string, search: string) => number | null;
const of: Of = (txt, search) => {
  const src = pageFn(html, 'omwSavedSsaa');
  assert.ok(src, 'omwSavedSsaa is defined');
  return (new Function(src + '; return omwSavedSsaa;')() as Of)(txt, search);
};

test('finding 2082: the factor follows what Options of this game says', page, () => {
  for (const [n, want] of [[0, 1], [2, 1.5], [4, 2], [8, 2]]) // renderingmanager.cpp: 0/2/4 -> 1/1.5/2
    assert.equal(of(`[Video]\nantialiasing = ${n}\n`, '?stream'), want);
  assert.equal(of('[Camera]\nfield of view = 70\n', ''), 1, 'nothing chosen here: Off, whatever the other game has');
  assert.equal(of('', ''), 1);
});

test('finding 2082: a factor in the address holds for its own start', page, () => {
  for (const q of ['?ss=2', '?mp=1&ss=1.5', '?aa=4']) assert.equal(of('[Video]\nantialiasing = 0\n', q), null);
});

test('finding 2082: before the engine is up the new size is what its window is made with', page, () => {
  const at = html.indexOf('window.__omwSetSSAA = function(factor){'), end = html.indexOf('\n   };', at) + 6;
  const box: Record<string, unknown> = {};
  const canvas = { width: 2560, height: 1440 };
  const win: Record<string, unknown> = { devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720, __baseScale: 1, __ssaaCurrent: 2, __guiScale: 2, __canvasSnap: 1 };
  Object.assign(box, { window: win, canvas, append: () => {}, localStorage: { setItem: (k: string, v: string) => { win[k] = v; } }, omwCanvasSnap: (w: number, h: number) => ({ w, h }) });
  vm.runInNewContext(`${pageFn(html, 'omwScreenBox')}\n${pageFn(html, 'omwGuiScale')}\n${html.slice(at, end)}`, box);
  (win.__omwSetSSAA as (f: number) => void)(1);
  assert.deepEqual([win.__renderW, win.__renderH, win.__guiScale, canvas.width, canvas.height, win.opentes3_ss], [1280, 720, 1, 1280, 720, '1']);
});

test('finding 2082: it is asked where the store is mounted, before the engine makes its window', page, () => {
  const at = html.indexOf('function __mountUserStore(){'), body = html.slice(at, at + 11000);
  assert.match(body, /if \(!stored\.failed && !stored\.unread\.length\)[\s\S]{0,400}omwSavedSsaa\(/);
  assert.ok(body.indexOf('omwSavedSsaa(') < body.indexOf("removeRunDependency('idbfs-load')"));
});
