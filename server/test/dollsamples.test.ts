// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1519: the figure in the inventory window is drawn at up to twice its shown size, inside the 512 x 1024
// texture it has. previewsize.hpp is compiled with g++ and asked for the boxes players see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const GUI = join(process.cwd(), '..', 'openmw', 'apps', 'openmw', 'mwgui');
const skip = !existsSync(join(GUI, 'previewsize.hpp')) ? 'openmw/ is not in this build context' : spawnSync('g++', ['--version']).status !== 0 ? 'no g++' : false;

// The doll's box for a window of CSS size w x h with s buffer pixels per CSS pixel: the inventory window is
// 0.38 of the height ([Windows] inventory h), less its frame, bars and the armour line (inventorywindow.cpp
// adjustPanes, openmw_inventory_window.layout), and half as wide as it is high.
const box = (h: number, s: number) => { const high = 0.38 * h - 44 - 24 - 38; return [Math.round((high / 2) * s), Math.round(high * s)] as const; };

test('OT3-1519: the doll gets four samples a pixel on common screens, never less than one while it fits, and is never stretched', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'doll-'));
  try {
    writeFileSync(join(dir, 'main.cpp'), `#include "previewsize.hpp"
#include <cstdio>
#include <cstdlib>
int main(int n, char** a) { for (int i = 1; i + 2 < n; i += 3) { const auto s = MWGui::previewSize(std::atof(a[i]), std::atof(a[i + 1]), 512, 1024, std::atof(a[i + 2])); std::printf("%d %d\\n", s.mWidth, s.mHeight); } }
`);
    const built = spawnSync('g++', ['-std=c++20', '-Wall', '-Werror', '-I', GUI, join(dir, 'main.cpp'), '-o', join(dir, 'm')], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr.slice(0, 800));
    const ask = (...boxes: (readonly [number, number, number])[]) => spawnSync(join(dir, 'm'), boxes.flat().map(String), { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' ').map(Number) as [number, number]);
    const screens = { '1366x768': box(650, 1), '1920x1080': box(950, 1), '2560x1440': box(1310, 1), 'MacBook Air, DPR 2 in the 4 MP budget': box(790, 1.87) };
    const got = ask(...Object.values(screens).map((b) => [...b, 2] as const));
    Object.entries(screens).forEach(([name, b], i) => assert.deepEqual(got[i], [b[0] * 2, b[1] * 2], `${name}: ${b.join('x')} shown`));
    const [large, tall, desktop, none] = ask([400, 800, 2], [900, 1200, 2], [150, 300, 1], [0, 300, 2]);
    assert.deepEqual(large, [512, 1024], 'a large window takes what the texture has');
    assert.ok(Math.abs(tall![0] / tall![1] - 900 / 1200) < 0.01 && tall![0] <= 512, 'one share for both sides: no stretched figure');
    assert.deepEqual(desktop, [150, 300], 'desktop as upstream');
    assert.deepEqual(none, [0, 0]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-1519: shut, the window costs what it did: gear changed by a quick key draws the doll once, at one sample a pixel', { skip }, () => {
  const src = readFileSync(join(GUI, 'inventorywindow.cpp'), 'utf8');
  const body = (fn: string) => { const at = src.indexOf(fn); assert.ok(at > 0, fn); return src.slice(at, src.indexOf('\n    }', at)); };
  assert.match(body('float InventoryWindow::previewSamples() const'), /return isVisible\(\) \? 2\.f : 1\.f;/);
  assert.match(body('void InventoryWindow::updatePreviewSize()'), /^[^\n]*\n\s*\{\s*mPreviewSamples = previewSamples\(\);/);
  // Every opening and every change of gear comes through here.
  assert.match(body('void InventoryWindow::dirtyPreview()'), /mPreview->update\(\);\s*if \(mPreviewSamples != previewSamples\(\)\)\s*updatePreviewSize\(\);/);
  assert.match(body('void InventoryWindow::onOpen()'), /notifyContentChanged\(\);/);
  assert.match(body('MyGUI::IntSize InventoryWindow::getPreviewViewportSize() const'), /mPreviewSamples\);/, 'a click asks the size the doll was drawn at');
});

test('OT3-1519: drawing, the picture\'s place in the texture and a click on the doll use the one size', { skip }, () => {
  const src = readFileSync(join(GUI, 'inventorywindow.cpp'), 'utf8');
  for (const fn of ['InventoryWindow::updatePreviewSize()', 'InventoryWindow::mapPreviewWindowToViewport(int x, int y) const']) {
    const at = src.indexOf(fn);
    assert.ok(at > 0 && src.slice(at, src.indexOf('\n    }', at)).includes('getPreviewViewportSize()'), fn);
  }
});
