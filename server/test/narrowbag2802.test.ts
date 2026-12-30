// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3737, finding 2802: in half a screen the inventory's row of kinds (All, Weapon, Apparel, Magic, Misc) and the
// field to search ran out of the window. rows.hpp is compiled with g++; the widths are those of the game's own font.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = join(process.cwd(), '..', 'openmw');
const WIDGETS = join(ROOT, 'components', 'widgets');
const skip = !existsSync(join(WIDGETS, 'box.cpp')) ? 'openmw/ is not in this build context'
  : spawnSync('g++', ['--version']).status !== 0 ? 'no g++' : false;
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

const KINDS = [44, 81, 77, 65, 56, -40]; // below nought: fills what is left, at least that much
type Place = { row: number; left: number; width: number };

test('OT3-3737: what does not fit side by side stands below, in order, and nothing leaves its room', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'narrowbag-'));
  try {
    writeFileSync(join(dir, 'main.cpp'), `#include "rows.hpp"
#include <cstdio>
#include <cstdlib>
int main(int n, char** a) {
  std::vector<Gui::RowItem> items;
  for (int i = 2; i < n; ++i) { const int w = std::atoi(a[i]); items.push_back({ std::abs(w), w < 0, w < 0 ? 0 : 12 }); }
  for (const Gui::RowPlace& p : Gui::placeInFewRows(items, std::atoi(a[1]), 4)) std::printf("%d %d %d\\n", p.mRow, p.mLeft, p.mWidth);
}
`);
    const built = spawnSync('g++', ['-std=c++20', '-Wall', '-Werror', '-I', WIDGETS, join(dir, 'main.cpp'), '-o', join(dir, 'm')], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr.slice(0, 800));
    const place = (room: number, items = KINDS): Place[] => spawnSync(join(dir, 'm'), [room, ...items].map(String), { encoding: 'utf8' })
      .stdout.trim().split('\n').filter(Boolean).map((l) => { const [row, left, width] = l.split(' ').map(Number); return { row: row!, left: left!, width: width! }; });

    // The room beside the figure at the size the window opens with: half of a 1366, a 1920, a 2560 screen, an upright 1080.
    for (const [room, rows] of [[194, 2], [260, 2], [336, 2], [154, 3], [382, 2], [383, 1], [501, 1], [1351, 1]] as const) {
      const p = place(room);
      const spare = room === 194 ? 12 : 0; // only where narrower buttons save the third row
      assert.equal(p.length, KINDS.length);
      assert.equal(p.at(-1)!.row + 1, rows, `${room} units`);
      for (const [i, x] of p.entries()) {
        assert.ok(x.left >= 0 && x.left + x.width <= room, `${room} units: thing ${i} ends at ${x.left + x.width}`);
        assert.ok(x.width >= Math.abs(KINDS[i]!) - (KINDS[i]! < 0 ? 0 : spare), `${room} units: thing ${i} is whole`);
        const before = p[i - 1];
        if (before) assert.ok(x.row === before.row ? x.left === before.left + before.width + 4 : x.row === before.row + 1 && x.left === 0, `${room} units: thing ${i} follows`);
      }
      assert.equal(p.at(-1)!.left + p.at(-1)!.width, room, `${room} units: the field takes the rest`);
    }
    assert.deepEqual(place(100, [30, -40, 20]), [{ row: 0, left: 0, width: 30 }, { row: 0, left: 34, width: 42 }, { row: 0, left: 80, width: 20 }]);
    assert.ok(place(194).slice(0, 5).every((x, i) => x.width === KINDS[i]! - 12), 'half of a 1366 screen');
    assert.deepEqual(place(-5, [30, 20]).map((x) => x.row), [0, 1], 'a window dragged to nothing');
    assert.deepEqual(place(100, []), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-3737: only the inventory asks for it, and gives the rows their height', { skip }, () => {
  const layout = read('files', 'data', 'mygui', 'openmw_inventory_window.layout');
  assert.match(layout, /<Widget type="HBox" position="0 6 350 28" align="Left Top HStretch" name="Categories">\s*<Property key="Wrap" value="true"\/>/);
  assert.match(layout, /position="0 38 350 185" name="ItemView" align="Left Top Stretch"/, 'one row leaves the list where it was: 10 + 28');
  const box = read('components', 'widgets', 'box.cpp');
  assert.match(box, /void HBox::align\(\)\s*\{\s*if \(mWrap && alignInRows\(\)\)[^\n]*\s*return;/);
  assert.match(box, /mWrap\(false\)/);
  assert.match(box, /mRow == 0 \|\| getClientCoord\(\)\.height < \(places\.back\(\)\.mRow \+ 1\) \* sRowHeight\)\s*return false;/, 'one row, or no height for more: as before');
  const bag = read('apps', 'openmw', 'mwgui', 'inventorywindow.cpp');
  const panes = bag.slice(bag.indexOf('void InventoryWindow::adjustPanes()'), bag.indexOf('void InventoryWindow::updatePlayer()'));
  assert.match(panes, /mRightPane->setCoord\([\s\S]*getRowCount\(width\)[\s\S]*rows = 1;[\s\S]*mCategories->setCoord\(MyGUI::IntCoord\(0, 6, width, height\)\);\s*mItemView->setCoord\(MyGUI::IntCoord\(0, 10 \+ height, width, things - height\)\);/);
});
