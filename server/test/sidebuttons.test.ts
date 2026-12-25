// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 602: a mouse's side buttons are the game's, as in the original. SDL's emscripten backend
// drops buttons 3 and 4 (Emscripten_HandleMouseButton: default: return 0), so they could not be bound,
// and the browser took them: Back leaves the page (measured in Chrome 159; the page's "Leave site?"
// guard asks first). The page's own block runs here; the engine's half is read from engine.cpp.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { srcMatch } from './srcassert';

const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const ENGINE = join(process.cwd(), '..', 'openmw', 'apps', 'openmw', 'engine.cpp');
const skip = [PAGE, ENGINE].every(existsSync) ? false : 'play/ or openmw/ is not in this build context';

test('a side button reaches the game, pressed and released, and never the browser', { skip }, () => {
  const html = readFileSync(PAGE, 'utf8');
  const a = html.indexOf('/*SIDEBUTTONS*/'), b = html.indexOf('/*END SIDEBUTTONS*/');
  assert.ok(a > 0 && b > a, 'the page handles the side buttons');
  const on: Record<string, (e: Record<string, unknown>) => void> = {};
  const got: string[] = [], canvas = {}, panel = {};
  const Module: Record<string, unknown> = { __omwRunning: true, __omwRuntimeUp: true, _omw_mouse_button: (n: number, d: number) => { got.push(`${n}:${d}`); } };
  const window = { Module, addEventListener: (t: string, f: never, cap: boolean) => { assert.equal(cap, true); on[t] = f; } };
  vm.runInNewContext(html.slice(a, b), { window, Module, canvas });
  const fire = (type: string, button: number, target: object = canvas): boolean => {
    let prevented = false;
    on[type]!({ type, button, target, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  assert.equal(fire('mousedown', 3), true); assert.equal(fire('mouseup', 3), true, 'Chrome goes back on the release');
  assert.equal(fire('mousedown', 4), true); assert.equal(fire('mouseup', 4), true);
  assert.deepEqual(got.splice(0), ['4:1', '4:0', '5:1', '5:0'], "SDL's numbers for them: X1 is 4, X2 is 5");
  for (const n of [0, 1, 2]) { assert.equal(fire('mousedown', n), false); assert.equal(fire('mouseup', n), false); }
  assert.equal(got.length, 0, 'the other buttons stay with SDL');
  assert.equal(fire('mousedown', 3, panel), true, 'over a page panel the browser does not leave either');
  fire('mouseup', 3, panel);
  assert.deepEqual((got.splice(0) as string[]).filter((x) => x.endsWith(':1')), [], 'but the game does not hear a press on the panel');
  Module.__omwRunning = false; Module.__omwRuntimeUp = false;
  assert.equal(fire('mousedown', 3), false, 'before the game runs the browser keeps its Back');
  assert.equal(got.length, 0);
  const eng = readFileSync(ENGINE, 'utf8');
  const fn = eng.slice(eng.indexOf('void omw_mouse_button('), eng.indexOf('void omw_mouse_button(') + 900);
  srcMatch(fn, /SDL_MOUSEBUTTONDOWN : SDL_MOUSEBUTTONUP/);
  srcMatch(fn, /SDL_PushEvent\(&event\)/);
});
