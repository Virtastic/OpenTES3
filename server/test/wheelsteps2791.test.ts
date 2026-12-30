// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2791: SDL takes 100 pixels for one step of the mouse wheel, and only Chrome on Windows at a page zoom of 100% says
// 100 for a notch. In Firefox, on ChromeOS and with the page zoomed in every first or second notch did nothing. Runs the page's
// block against events with each browser's own figures and counts the steps as SDL does (Emscripten_HandleWheel).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const pageUrl = new URL('../../play/index.html', import.meta.url);
const html = existsSync(pageUrl) ? readFileSync(pageUrl, 'utf8') : '';
const page = html ? {} : { skip: 'play/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
class Wheel {
  stopped = false; prevented = false; type = 'wheel';
  constructor(_t: string, o: object) { Object.assign(this, { deltaMode: 0, deltaX: 0, deltaY: 0, wheelDeltaX: 0, wheelDeltaY: 0, ctrlKey: false }, o); }
  stopImmediatePropagation() { this.stopped = true; }
  preventDefault() { this.prevented = true; }
}
/** Firefox: pixels to whoever reads a delta first, lines to whoever asks for the unit first. */
function firefox(lines: number, pxPerLine: number) {
  let asked: boolean | null = null;
  const e: any = new Wheel('wheel', { wheelDeltaY: -lines * 40 });
  Object.defineProperty(e, 'deltaMode', { get: () => { asked ??= true; return asked ? 1 : 0; } });
  Object.defineProperty(e, 'deltaY', { get: () => { asked ??= false; return asked ? lines : lines * pxPerLine; } });
  return e;
}

/** The steps the game gets, one entry per event. */
function steps(events: any[], block = true) {
  let sum = 0, given = 0;
  const seen: any[] = [], on: Array<(e: any) => void> = [];
  const sdl = (e: any) => { // the deltas are read before the unit, as emscripten does
    seen.push(e);
    const y = e.deltaY; sum += e.deltaMode === 1 ? y / 3 : y / 100; e.preventDefault();
  };
  const canvas = { addEventListener: (_t: string, f: (e: any) => void) => on.push(f),
    dispatchEvent: (e: any) => { for (const f of [...on, sdl]) { f(e); if (e.stopped) break; } return !e.prevented; } };
  if (block) {
    const m = /\/\*WHEELSTEPS\*\/([\s\S]*?)\/\*END WHEELSTEPS\*\//.exec(html);
    assert.ok(m, 'the WHEELSTEPS block is in play/index.html');
    new Function('canvas', 'WheelEvent', m[1]!)(canvas, Wheel);
  }
  const out = events.map((e) => { canvas.dispatchEvent(e); const n = Math.trunc(sum + Math.sign(sum) * 1e-9) - given; given += n; return n; });
  assert.equal(seen.length, events.length, 'the game gets each turn of the wheel once');
  assert.ok(events.every((e) => e.prevented), 'the page does not scroll or zoom');
  return { out, seen };
}
const chrome = (deltaY: number, wheelDeltaY: number, more = {}) => new Wheel('wheel', { deltaY, wheelDeltaY, ...more });

test('2791: one notch is one step, whatever the browser says of it', page, () => {
  const notch: Array<[string, () => any]> = [
    ['Chrome, Windows, 100%', () => chrome(100, -120)], ['Chrome, zoom 125%', () => chrome(80, -96)], ['Chrome, zoom 150%', () => chrome(66.67, -80)],
    ['Chrome, zoom 110%', () => chrome(90.91, -109)], ['Chrome, zoom 175%', () => chrome(57.14, -68)], ['Chrome, zoom 200%', () => chrome(50, -60)], ['Chrome, zoom 90%', () => chrome(111.1, -133)],
    ['Chrome, zoom 80%', () => chrome(125, -150)], ['Chrome, zoom 75%', () => chrome(133.3, -160)], ['Chrome, zoom 67%', () => chrome(150, -180)], ['Chrome, Linux', () => chrome(120, -120)], ['ChromeOS', () => chrome(53, -120)], ['Firefox', () => firefox(3, 19)]];
  for (const [what, make] of notch) assert.deepEqual(steps([make(), make(), make(), make(), make(), make()]).out, [1, 1, 1, 1, 1, 1], what);
  assert.deepEqual(steps([chrome(-80, 96), chrome(80, -96)]).out, [-1, 1], 'both ways');
  assert.deepEqual(steps([chrome(200, -240)]).out, [2], 'a fast turn keeps its two');
  assert.deepEqual(steps([chrome(160, -192)]).out, [2], 'at 125% too');
  assert.deepEqual(steps([chrome(53, -120, { ctrlKey: true })]).out, [1], 'with Ctrl held, on ChromeOS too');
});

test('2791: what it was: SDL alone loses notches', page, () => {
  assert.deepEqual(steps([firefox(3, 19), firefox(3, 19)], false).out, [0, 1]);
  assert.deepEqual(steps([chrome(80, -96), chrome(80, -96)], false).out, [0, 1]);
});

test('2791: a touchpad and a wheel without notches go their way as before', page, () => {
  const pad = [4, 11, 25, 40, 60].map((d) => chrome(d, -3 * d));
  const r = steps(pad);
  assert.deepEqual(r.seen, pad, 'the very same events');
  assert.deepEqual(steps(Array.from({ length: 8 }, () => chrome(12.5, -15))).out, [0, 0, 0, 0, 0, 0, 0, 1], 'eighths of a notch add up');
});

test('2791: a pinch does not race: Chrome gives each of its events a whole notch for next to no pixels', page, () => {
  const pinch = Array.from({ length: 30 }, () => chrome(1.5, -120, { ctrlKey: true })), r = steps(pinch);
  assert.deepEqual(r.seen, pinch, 'the very same events');
  assert.equal(r.out.reduce((a, b) => a + b, 0), 0);
});

test('2791: a touchpad that counts in parts of a notch keeps its parts, no event of a swipe is rounded up', page, () => {
  const swipe = (n: number, w: number, d: number) => steps(Array.from({ length: n }, () => chrome(d, -w))).out.reduce((a, b) => a + b, 0);
  assert.equal(swipe(10, 72, 60), 6);
  assert.equal(swipe(10, 90, 40), 7);
});

test('2791: the place and the keys held go with it', page, () => {
  const { seen } = steps([chrome(80, -96, { clientX: 7, clientY: 9, ctrlKey: true })]);
  assert.deepEqual([seen[0].clientX, seen[0].clientY, seen[0].ctrlKey, seen[0].deltaMode], [7, 9, true, 0]);
});
