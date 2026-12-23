// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1530: a loose thing taken from the world keeps the number of that reference in the pack (ContainerStore::add copies
// it), and a whole stack laid down took it along. objects.lua passes over whatever carries a content file's number: it is
// what lies there anyway. So nobody was told of the drop. Laid down on a server, it is a new object.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const skip = existsSync(join(APP, 'mwgui', 'worlditemmodel.hpp')) ? false : 'no engine source here';

test('what a player lays down on a server is a new object', { skip }, () => {
  const src = readFileSync(join(APP, 'mwgui', 'worlditemmodel.hpp'), 'utf8');
  const fn = src.slice(src.indexOf('dropItemImpl('), src.indexOf('public:'));
  const at = fn.search(/if \(MWMP::isClient\(\)\)\s*copy = true;/);
  assert.ok(at > 0, 'a copy, never the moved reference');
  assert.ok(at < fn.indexOf('world.placeObject('), 'before it is placed');
  // The copy is what sheds the number, and single player keeps the engine's own way.
  const cls = readFileSync(join(APP, 'mwworld', 'class.cpp'), 'utf8');
  const copy = cls.slice(cls.indexOf('Class::copyToCell(const ConstPtr& ptr, CellStore& cell, int count)'));
  assert.ok(copy.slice(0, 400).includes('newPtr.getCellRef().unsetRefNum();'), 'copyToCell unsets the number');
});
