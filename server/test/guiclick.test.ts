// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// _guiclick.mjs: a scenario's click lands on the engine's button although a low picture draws the interface smaller (OT3-2956). The two numbers are
// webguiscale.hpp's, the travel window's height is its layout's, and in a picture that is high enough the points are the ones measured before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SCEN_DIR } from './esmfacts';

type Box = { l: number; t: number; w: number; h: number };
type Gui = { GUI_MIN: { w: number; h: number }; EXIT: [number, number]; EXIT_YES: [number, number]; unitPx: (w: number, h: number) => number;
  covered: (before: number, after: number) => boolean; pointAt: (b: Box, dx: number, dy: number) => { x: number; y: number }; travelRow: (n: number) => [number, number] };
const FILE = join(SCEN_DIR, '_guiclick.mjs'), MW = join(process.cwd(), '..', 'openmw');
const HPP = join(MW, 'apps', 'openmw', 'mwgui', 'webguiscale.hpp'), TRAVEL = join(MW, 'files', 'data', 'mygui', 'openmw_travel_window.layout');
const skip = !existsSync(FILE) ? 'wasm-build/ is not part of the server image' : false;
const at = (h: number, w = 640): Box => ({ l: 0, t: 0, w, h });

test('guiclick: the numbers are the engine\'s', { skip: skip || (existsSync(HPP) && existsSync(TRAVEL) ? false : 'openmw/ is not in this build context') }, async () => {
  const g = await import(FILE) as Gui, src = readFileSync(HPP, 'utf8');
  assert.equal(Number(/sWebGuiMinWidth = (\d+)/.exec(src)![1]), g.GUI_MIN.w);
  assert.equal(Number(/sWebGuiMinHeight = (\d+)/.exec(src)![1]), g.GUI_MIN.h);
  assert.match(src, /width \/ \(sWebGuiMinWidth \+ 0\.5f\), height \/ \(sWebGuiMinHeight \+ 0\.5f\)/, 'the rule itself');
  assert.match(readFileSync(TRAVEL, 'utf8'), /position="0 0 500 250"[^>]*name="_Main"/, 'travelRow counts from the top of a window 250 high');
});

test('guiclick: Exit, Yes and the travel list in a low and in a high picture', { skip }, async () => {
  const g = await import(FILE) as Gui;
  const high = at(633, 1280);
  assert.equal(g.unitPx(high.w, high.h), 1, 'a 1280 x 720 window: nothing changed');
  assert.deepEqual(g.pointAt(high, ...g.EXIT), { x: 640, y: 364.5 });
  // Three buttons of 48 units, centred: the third, in shares of the picture, whatever its size.
  for (const h of [273, 360]) {
    const units = h / g.unitPx(640, h), y = g.pointAt(at(h), ...g.EXIT).y / h;
    assert.ok(y > (units / 2 + 24) / units && y < (units / 2 + 72) / units, `Exit in a picture ${h} high`);
    assert.ok(0.68 > (units / 2 + 72) / units, 'the old point was below it');
    const rows = [...Array(12).keys()].map((n) => g.pointAt(at(h), ...g.travelRow(n)).y);
    const top = h / 2 - 125 * g.unitPx(640, h);
    assert.ok(rows.every((r) => r > top && r < h / 2), 'every try is inside the travel window');
  }
});

test('guiclick: Options over the menu is noticed, the question about leaving is not taken for it', { skip }, async () => {
  const g = await import(FILE) as Gui; // light of the place clickExit looks at, from the pictures of 65b8c54f, 12-23 20:37
  assert.equal(g.covered(29.7, 4.6), true, 'the old Yes point opened Options');
  assert.equal(g.covered(29.7, 27.6), false, 'the candles flicker');
  assert.equal(g.covered(6, 2), false, 'a dark room: nobody can say');
});

test('guiclick: no scenario in the small window counts an engine window in pixels', { skip }, () => {
  const bad = readdirSync(SCEN_DIR).filter((f) => /^s\d+.*\.mjs$/.test(f)).filter((f) => {
    const s = readFileSync(join(SCEN_DIR, f), 'utf8');
    return !/export const windowSize/.test(s) && /\(c\.height - \d+\) \/ 2|clickCanvas\(\.\.\./.test(s);
  });
  assert.deepEqual(bad, [], 'use _guiclick.mjs');
});
