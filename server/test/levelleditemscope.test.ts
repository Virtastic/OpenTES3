// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-599: levelled ITEM lists (LEVI: container loot, corpse and NPC inventories, script AddItem)
// roll at the same level as levelled creatures (OT3-97/146/598: the lowest avatar level in the
// holder's cell, else the nearest avatar), never at the sim peer's idle level-1 dummy player.
// Source-grep (the engine is C++; a harness scenario covers the behaviour).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = join(ROOT, 'openmw', 'apps', 'openmw');
const LEVH = join(APP, 'mwmechanics', 'levelledlist.hpp');
const LEVC = join(APP, 'mwmechanics', 'levelledlist.cpp');
const STORE = join(APP, 'mwworld', 'containerstore.cpp');
const SCRIPT = join(APP, 'mwscript', 'containerextensions.cpp');
const skip = existsSync(LEVC) ? false : 'no openmw/ tree here (the server image)';

test('levelledItemLevel asks nearestAvatarLevel with the holder cell and falls back to vanilla', { skip }, () => {
  srcMatch(readFileSync(LEVH, 'utf8'), /std::optional<int> levelledItemLevel\(const MWWorld::Ptr& holder\);/);
  const src = readFileSync(LEVC, 'utf8');
  const body = src.slice(src.indexOf('std::optional<int> levelledItemLevel('));
  assert.ok(body.length > 0);
  srcMatch(body, /holder\.isInCell\(\) \? holder\.getCell\(\) : nullptr/, 'only a ptr in a cell has a cell to scan');
  srcMatch(body, /getMechanicsManager\(\)->nearestAvatarLevel\(\s*holder\.getRefData\(\)\.getPosition\(\)\.asVec3\(\), cell\)/);
  srcMatch(body, /if \(avatarLevel <= 0\)\s*return std::nullopt;/, 'no avatar: the vanilla player level');
  // NotNullPtr trap: no casts on the Environment getter.
  srcNoMatch(body, /dynamic_cast|static_cast/);
});

test('container and inventory fills roll levelled items at the holder level', { skip }, () => {
  const src = readFileSync(STORE, 'utf8');
  const imp = src.slice(src.indexOf('void MWWorld::ContainerStore::addInitialItemImp'),
    src.indexOf('void MWWorld::ContainerStore::clear()'));
  srcMatch(imp, /MWMechanics::levelledItemLevel\(getPtr\(\)\)/);
  srcMatch(imp, /getLevelledItem\(ptr\.get<ESM::ItemLevList>\(\)->mBase, false, \*prng, avatarLevel\)/);
  // Every LEVI roll in the store goes through the level lookup (no bare 3-argument call left).
  srcNoMatch(src, /getLevelledItem\([^;]*, false, \*prng\)/);
});

test('script AddItem of a levelled list rolls at the receiving holder level', { skip }, () => {
  const src = readFileSync(SCRIPT, 'utf8');
  const fn = src.slice(src.indexOf('void addRandomToStore('), src.indexOf('namespace MWScript'));
  srcMatch(fn, /getLevelledItem\([\s\S]*?MWMechanics::levelledItemLevel\(store\.getPtr\(\)\)\)/);
});
