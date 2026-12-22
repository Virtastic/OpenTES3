// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 669: the figure in the inventory window is built once, on the skeleton of the race the player has
// then. The race menu builds it again after it sets the race; the restore of a returning online player
// (mp.applyChargen, every join) did not, so their figure stood on the starting character's skeleton: a
// Khajiit had no tail ("Can't find attachment node Tail", six live sessions).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const opts = { skip: existsSync(APP) ? false : 'openmw/ is not part of the server image' };
const read = (...p: string[]) => readFileSync(join(APP, ...p), 'utf8');

test('finding 669: whoever sets the player\'s race builds the inventory figure again', opts, () => {
  srcMatch(read('mwgui', 'inventorywindow.cpp'), /void InventoryWindow::rebuildAvatar\(\)\s*\{\s*mPreview->rebuild\(\);/);
  for (const [file, from, to] of [
    ['mwgui/charactercreation.cpp', 'void CharacterCreation::selectRace()', 'removeDialog('],
    ['mwmp/luabindings.cpp', 'api["applyChargen"]', '"MPApplyChargen"'],
  ] as const) {
    const src = read(file), at = src.indexOf(from), fn = src.slice(at, src.indexOf(to, at));
    assert.ok(at >= 0 && fn, `${file}: ${from}`);
    srcMatch(fn, /setPlayerRace\([\s\S]*?getInventoryWindow\(\)[\s\S]{0,40}rebuildAvatar\(\);/, file);
  }
});
