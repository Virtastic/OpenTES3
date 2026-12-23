// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3175: a strider, boat or guide showed no loading screen: the click made the trip in the same call, the load holds
// the page, and the picture stood still with the travel list on it. The wait (mwgui/tripdelay.hpp) is compiled with the
// host c++, the page's watcher runs as play/index.html has it; what calls what is read from the source.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const APP = join(ROOT, 'openmw', 'apps', 'openmw');
const PAGE = join(ROOT, 'play', 'index.html');
const CXX = process.env.CXX || 'c++';
const here = existsSync(APP) && existsSync(PAGE) ? {} : { skip: 'openmw/ and play/ are not part of the server image' };
const opts = here.skip || spawnSync(CXX, ['--version']).status === 0 ? here : { skip: `no host C++ compiler (${CXX})` };
const between = (s: string, a: string, b: string) => { const i = s.indexOf(a); assert.ok(i >= 0, a); return s.slice(i, s.indexOf(b, i + a.length)); };
const read = (...p: string[]) => readFileSync(join(APP, ...p), 'utf8');

/** In how many frames after the click the trip goes; also: once only, and not after it was called off. */
const DRIVER = `
#include "tripdelay.hpp"
#include <cstdio>
int main()
{
    MWGui::TripDelay d;
    if (d.waits() || d.due()) return 1;
    d.start();
    int frames = 0;
    while (!d.due()) { if (!d.waits() || ++frames > 100) return 2; }
    if (d.waits() || d.due()) return 3;
    d.start(); d.due(); d.stop();
    for (int i = 0; i < 10; ++i) if (d.due()) return 4;
    d.start();
    if (d.due() || !d.waits()) return 5; // a second trip waits as long as the first
    std::printf("%d", frames);
    return 0;
}
`;

/** One trip on a page of `ms` a frame. What the browser has drawn is what the page looked like at the end of a frame. */
function trip(o: { ms: number; engineFirst: boolean; wait: number; load: number; calledOff?: boolean }) {
  let now = 1_000_000, raf: (() => void)[] = [];
  const cls = new Set<string>(['hide']);
  const el = { style: { display: 'none' }, classList: { add: (c: string) => cls.add(c), remove: (c: string) => cls.delete(c), contains: (c: string) => cls.has(c) } };
  const calls: string[] = [];
  const up = (name: string) => () => { calls.push(name); el.style.display = ''; cls.delete('hide'); cls.delete('pending'); };
  const down = (name: string) => () => { calls.push(name); el.style.display = 'none'; cls.delete('pending'); cls.add('hide'); };
  const window = { omw: { state: { cell: 'here' } as Record<string, string> }, __omwLoading: { door: up('door'), hide: down('hide'), withdraw: down('withdraw') } };
  const src = between(readFileSync(PAGE, 'utf8'), '(function watchCellLoad(){', '// ---- keys: handled HERE');
  new Function('window', 'document', 'Date', 'requestAnimationFrame', src)(window, { getElementById: () => el }, { now: () => now }, (f: () => void) => raf.push(f));
  let drawn = false, during: boolean | null = null, seen = false;
  const CLICK = 5;
  for (let f = 0; f < CLICK + 200; f++) {
    now += o.ms;
    const engine = () => {
      if (f === CLICK) window.omw.state.cellLoad = 'trip-1';
      if (f === CLICK + o.wait && !o.calledOff) { during = drawn; now += o.load; window.omw.state.cell = 'there'; }
    };
    const page = () => { const q = raf; raf = []; for (const g of q) g(); };
    if (o.engineFirst) { engine(); page(); } else { page(); engine(); }
    drawn = el.style.display !== 'none';
    if (drawn && !cls.has('pending')) seen = true; // 'pending' is still transparent while frames flow
  }
  return { during, seen, up: drawn, calls };
}

test('OT3-3175: the loading screen is drawn before the load holds the page, and gone after it', opts, () => {
  const out = tmpDir('omw-trip-');
  let wait = -1;
  try {
    const src = join(out, 't.cpp'), exe = join(out, 't');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(APP, 'mwgui'), '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 3000));
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(run.status, 0);
    wait = Number(run.stdout);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
  for (const ms of [7, 16, 33, 66, 120]) for (const engineFirst of [true, false]) {
    const at = `${ms} ms a frame, the engine ${engineFirst ? 'before' : 'after'} the page`;
    for (const load of [900, 15_000]) {
      const t = trip({ ms, engineFirst, wait, load });
      assert.equal(t.during, true, `${at}: nothing on the display when the load began`);
      assert.equal(t.up, false, `${at}: the screen stayed`);
      assert.equal(t.calls.filter((c) => c === 'door').length, 1, `${at}: raised once`);
    }
    // Escape in the two frames: the screen goes again and was never to be seen.
    const off = trip({ ms, engineFirst, wait, load: 0, calledOff: true });
    assert.deepEqual([off.seen, off.up, off.calls], [false, false, ['door', 'withdraw']], at);
  }
  // As it was, and with one frame less: nothing was on the display (one frame is enough only if the engine comes first).
  for (const engineFirst of [true, false]) assert.equal(trip({ ms: 16, engineFirst, wait: 0, load: 900 }).during, false);
  assert.equal(trip({ ms: 16, engineFirst: false, wait: 1, load: 900 }).during, false);
});

test('OT3-3175: the click asks for the screen, and pays, rests and travels only when the trip goes', here, () => {
  const win = read('mwgui', 'travelwindow.cpp');
  const click = between(win, 'void TravelWindow::onTravelButtonClick(', '\n    }\n');
  const web = between(click, '#ifdef __EMSCRIPTEN__', '#else');
  srcMatch(web, /mTripDelay\.waits\(\)[\s\S]*return;[\s\S]*mTripDelay\.start\(\);[\s\S]*cellLoad = 'trip-'/);
  assert.ok(!/remove\(|setGoldPool|setPlayerTraveling|rest\(|advanceTime|travel\(/.test(web), 'a click in the browser does nothing else');
  srcMatch(click, /#else\s+travel\(trip\);\s+#endif/); // the desktop's trip is made by the click, as before
  // Left in between: nobody pays. The window stays until the trip: player.lua keeps its watch for a bought trip (the
  // party's offer, finding 152) 3 s from the close, and a load may take longer.
  srcMatch(between(win, 'void TravelWindow::updateWaitingTrip()', '\n    }\n'), /getMode\(\) != GM_Travel\)\s+mTripDelay\.stop\(\);\s+if \(mTripDelay\.due\(\)\)\s+travel\(mWaitingTrip\);/);
  srcMatch(between(win, 'void TravelWindow::travel(', '\n    }\n'), /playerGold < price[\s\S]*setPlayerTraveling\(true\)[\s\S]*remove\([\s\S]*removeGuiMode\(GM_Travel\)[\s\S]*action\.execute\(player\)/);
  srcMatch(between(win, 'void TravelWindow::setPtr(', 'clearDestinations();'), /mTripDelay\.stop\(\)/);
  // Where the click was: after the input, before the scripts (GetPCTraveling is true for that one frame).
  const frame = between(read('engine.cpp'), 'bool OMW::Engine::frame(', '// update game state');
  srcMatch(frame, /mInputManager->update\(frametime, false\);[\s\S]*mGuiWindowManager->updateWaitingTrip\(\);[\s\S]*mLuaManager->synchronizedUpdate\(\);/);
});
