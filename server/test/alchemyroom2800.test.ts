// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3735, finding 2800: the alchemy window opens at half the picture's height and never lower than its least size.
// With the old least size the list of ingredients was lower than one row of pictures and the bar to scroll.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DATA = join(process.cwd(), '..', 'openmw', 'files', 'data');
const LAYOUT = join(DATA, 'mygui', 'openmw_alchemy_window.layout');
const skip = !existsSync(LAYOUT) ? 'openmw/ is not in this build context' : false;
const nums = (re: RegExp, src: string) => { const m = re.exec(src); assert.ok(m, String(re)); return m.slice(1).map(Number); };

test('OT3-3735: two whole rows of ingredients are in view on every laptop, and the window still fits', { skip }, () => {
  const src = readFileSync(LAYOUT, 'utf8');
  const [, mainH] = nums(/position="0 0 (\d+) (\d+)" name="_Main"/, src) as [number, number];
  const [leastW, leastH] = nums(/key="MinSize" value="(\d+) (\d+)"/, src) as [number, number];
  const [listH] = nums(/type="ItemView"[^>]*position="\d+ \d+ \d+ (\d+)" name="ItemView" align="Left Top Stretch"/, src) as [number];
  const list = readFileSync(join(DATA, 'mygui', 'openmw_list.skin.xml'), 'utf8');
  const [own, inner] = nums(/name="MW_ItemView" size="516 (\d+)"[\s\S]*?skin="MW_ScrollViewH" offset="3 3 509 (\d+)"/, list) as [number, number];
  const code = readFileSync(join(process.cwd(), '..', 'openmw', 'apps', 'openmw', 'mwgui', 'itemview.cpp'), 'utf8');
  assert.match(code, /maxHeight -= 18;\s*mRows = std::max\(maxHeight \/ 42, 1\);/, 'the rule this test repeats');

  assert.ok(leastW <= 640 && leastH <= 550, 'the least picture has 640 x 550 units (OT3-2956)');
  for (const view of [550, 585, 633, 720, 729, 768, 864, 945, 1305, 2025]) {
    const window = Math.max(leastH, Math.trunc(view / 2));
    const room = listH + window - mainH - (own - inner);
    assert.ok(room - 14 >= 42 * 2, `picture ${view}: ${room} units, 14 of them the bar's`);
    assert.ok(Math.trunc((room - 18) / 42) >= 2, `picture ${view}: rows as itemview.cpp counts them`);
  }
});
