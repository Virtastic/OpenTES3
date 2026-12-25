// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1231 (finding 923): the engine read a loading picture of 3 MB, the game stopped, that the browser never shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const SCREEN = join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui', 'loadingscreen.cpp');
const PAGE = join(ROOT, 'play', 'index.html');

test('OT3-1231: the browser build reads no loading picture', { skip: existsSync(SCREEN) ? false : 'openmw/ is not here' }, () => {
  const s = readFileSync(SCREEN, 'utf8');
  const i = s.indexOf('void LoadingScreen::changeWallpaper()');
  const fn = s.slice(i, s.indexOf('\n    }\n', i));
  // Everything that names a picture is on the other side of the #ifndef; the widget is hidden either way.
  const web = fn.replace(/#ifndef __EMSCRIPTEN__[\s\S]*?#endif/g, '');
  assert.notEqual(web, fn);
  srcNoMatch(web, /mSplashScreens|randomSplash/);
  srcMatch(web, /mSplashImage->setVisible\(false\);/);
  srcMatch(fn, /#ifndef __EMSCRIPTEN__[\s\S]*setBackgroundImage\(randomSplash/, 'a desktop build still shows one');
  // The premise: the engine's loop is one call for the whole load, so nothing drawn during it reaches the screen.
  srcNoMatch(readFileSync(join(ROOT, 'wasm-build', 'link-openmw.sh'), 'utf8'), /-s ?(ASYNCIFY|JSPI)(=[12])?\b/);
});

test('OT3-1231: the page does not fetch the 33 MB of them either', { skip: existsSync(PAGE) ? false : 'play/ is not here' }, () => {
  const p = readFileSync(PAGE, 'utf8');
  srcNoMatch(p, /StreamFS\.mounted\([^;]*splash/);
  srcMatch(p, /var music = StreamFS\.mounted\(\/\^\\\/mwdata\\\/music\\\/explore/, 'the music that shared the line stays');
  srcMatch(p, /StreamFS\.prefetchPaths\(music\.map\(/);
});
