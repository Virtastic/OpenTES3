// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2956: on a laptop with a browser zoom of 125 or 150 % the picture has fewer CSS pixels than the race menu,
// level-up or Options are high: Options and level-up lost their OK, the race menu half of it. webguiscale.hpp is compiled with g++ and
// asked for the screens players have; the sizes of the windows are read from the layouts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = join(process.cwd(), '..', 'openmw');
const GUI = join(ROOT, 'apps', 'openmw', 'mwgui');
const LAYOUTS = join(ROOT, 'files', 'data', 'mygui');
const skip = !existsSync(join(GUI, 'windowmanagerimp.cpp')) || !existsSync(LAYOUTS) ? 'openmw/ is not in this build context'
  : spawnSync('g++', ['--version']).status !== 0 ? 'no g++' : false;

// What a player must be able to reach. Not in the list: books, the journal and scrolls (their layer scales itself),
// what stretches with the picture, and the post processing panel (F2, for makers of effects).
const windows = () => readdirSync(LAYOUTS).filter((f) => f.endsWith('.layout') && !/postprocessor/.test(f)).flatMap((f) => {
  const src = readFileSync(join(LAYOUTS, f), 'utf8');
  const main = /<Widget [^>]*name="_Main"[^>]*>(?:\s*<Property key="MinSize" value="(\d+) (\d+)"\/>)?/.exec(src);
  if (!main || /layer="JournalBooks"|align="[^"]*Stretch/.test(main[0])) return [];
  const pos = /position="\d+ \d+ (\d+) (\d+)"/.exec(main[0])!;
  // A window with a least size of its own and an edge to drag opens at a share of the picture: the least counts.
  return [{ f, w: Number(main[1] ?? pos[1]), h: Number(main[2] ?? pos[2]) }];
});

// CSS size of the page (a maximised Chrome: 135 less for its bars and the task bar) and drawn pixels per CSS pixel.
const SCREENS: Record<string, [number, number, number]> = {
  '1366x768': [1366, 633, 1], '1366x768, zoom 125 %': [1093, 506, 1.25], '1366x768, zoom 150 %': [911, 422, 1.5],
  '1280x720, zoom 125 %': [1024, 468, 1.25], '1920x1080 at 150 %, zoom 150 %': [853, 390, 2.25],
  '1920x1080': [1920, 945, 1], '2560x1440': [2560, 1305, 1], 'MacBook Air': [1440, 790, 1.75],
  '4K at 100 %': [3840, 2025, 0.71], 'half of a 1080p screen': [960, 945, 1], 'a strip': [420, 945, 1], '3440x1440': [3440, 1305, 0.94],
};

test('OT3-2956: every window of the interface fits the picture on every screen, and where there is room nothing changes', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'guifits-'));
  try {
    writeFileSync(join(dir, 'main.cpp'), `#include "webguiscale.hpp"
#include <cstdio>
#include <cstdlib>
int main(int n, char** a) { for (int i = 1; i + 2 < n; i += 3) std::printf("%.6f\\n", MWGui::webGuiScale(std::atof(a[i]), std::atoi(a[i + 1]), std::atoi(a[i + 2]))); }
`);
    const built = spawnSync('g++', ['-std=c++20', '-Wall', '-Werror', '-I', GUI, join(dir, 'main.cpp'), '-o', join(dir, 'm')], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr.slice(0, 800));
    const scale = (wanted: number, w: number, h: number) => Number(spawnSync(join(dir, 'm'), [wanted, w, h].map(String), { encoding: 'utf8' }).stdout);
    const list = windows();
    assert.ok(list.length > 30 && list.some((x) => x.f.includes('race')) && list.some((x) => x.f.includes('settings') && x.h === 550), `${list.length} windows`);
    for (const [name, [cssW, cssH, ratio]] of Object.entries(SCREENS)) {
      const w = Math.round(cssW * ratio), h = Math.round(cssH * ratio), s = scale(ratio, w, h);
      // The view size as MyGUIPlatform::RenderManager::setViewSize cuts it.
      const view = { w: Math.trunc(w * Math.fround(1 / s)), h: Math.trunc(h * Math.fround(1 / s)) };
      assert.deepEqual(list.filter((x) => x.w > view.w || x.h > view.h).map((x) => x.f), [], `${name}: ${view.w}x${view.h}`);
      if (cssW >= 641 && cssH >= 551) assert.ok(Math.abs(s - ratio) < 1e-5, `${name}: ${s}, wanted ${ratio}`);
      else assert.ok(s >= ratio * 0.6 && s < ratio, `${name}: ${s} of ${ratio}`);
    }
    assert.ok(Math.abs(scale(8, 1920, 945) - 945 / 550.5) < 1e-3, 'a scaling factor set too large leaves Options reachable');
    assert.equal(scale(1, 0, 0), 1, 'no picture yet');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-2956: the start and a resize use the one rule', { skip }, () => {
  const src = readFileSync(join(GUI, 'windowmanagerimp.cpp'), 'utf8');
  const web = src.split('mScalingFactor\n').join('mScalingFactor ').match(/mScalingFactor\s*= [^;]*;/g)!.map((l) => l.replace(/\s+/g, ' '));
  assert.equal(web.filter((l) => /= webGuiScale\(/.test(l)).length, 2, web.join('\n'));
  assert.equal(web.filter((l) => !/= webGuiScale\(/.test(l)).length, 1, 'the desktop keeps its own');
});

test('OT3-2957: a window that is open while the browser window changes size is laid out again', { skip }, () => {
  const read = (f: string) => readFileSync(join(GUI, f), 'utf8');
  const wm = read('windowmanagerimp.cpp');
  assert.match(wm.slice(wm.indexOf('void WindowManager::windowResized(')), /^[\s\S]*?setSize\([\s\S]*?window->onResChange\(x, y\);[\s\S]*?\n    }/, 'told after the tracked windows have their new size');
  // Every window that lays itself out when the player drags its edge does it here too: MyGUI does not call it then.
  const dragged = readdirSync(GUI).filter((f) => f.endsWith('.cpp') && !/windowmanagerimp|postprocessorhud/.test(f) && /eventWindowChangeCoord\s*\+=/.test(read(f)));
  assert.deepEqual(dragged.sort(), ['dialogue.cpp', 'inventorywindow.cpp', 'settingswindow.cpp', 'statswindow.cpp']);
  for (const f of dragged) assert.match(read(f.replace('.cpp', '.hpp')), /void onResChange\(/, f);
  assert.match(read('statswindow.hpp'), /void onResChange\(int, int\) override \{ onOpen\(\); \}/);
  assert.match(read('dialogue.cpp'), /DialogueWindow::onResChange\([^)]*\)\s*\{[^}]*isVisible\(\)\)\s*onWindowResize\(/);
  assert.match(read('inventorywindow.cpp'), /InventoryWindow::onResChange\([^)]*\)\s*\{[^}]*setGuiMode\(mGuiMode\);\s*updatePreviewSize\(\);/);
});
