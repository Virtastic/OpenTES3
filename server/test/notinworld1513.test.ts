// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1513: one thing whose place or size is not a number makes the whole scene infinite (findings 1398, 1511).
// Moves, turns and effects were guarded; what is NEW in the world was not: a thing a script or a hand puts down, a
// changed size, a shot. What `Misc::usable3` refuses is run by farthing1511.test.ts and viewnan1398.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const engine = existsSync(APP) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]) => readFileSync(join(APP, ...p), 'utf8');
/** The text of a function: from its head to the next line that ends one at that depth. */
const body = (s: string, head: string) => {
  const at = s.indexOf(head);
  assert.ok(at >= 0, head);
  return s.slice(at, s.indexOf('\n    }\n', at));
};

test('1513: nothing comes into the scene without a place and a size', engine, () => {
  const s = read('mwworld', 'scene.cpp');
  const add = body(s, 'void addObject(const MWWorld::Ptr& ptr, const MWWorld::World& world, const std::vector<ESM::RefNum>& pagedRefs,');
  const guard = add.search(/if \(!Misc::usable3\(ptr\.getRefData\(\)\.getPosition\(\)\.asVec3\(\)\)\s*\|\| !Misc::usable3\(ptr\.getRefData\(\)\.getPosition\(\)\.asRotationVec3\(\)\)\s*\|\| !Misc::usable\(ptr\.getCellRef\(\)\.getScale\(\)\)\)\s*throw /);
  assert.ok(guard > 0 && guard < add.indexOf('insertObjectRendering'), 'before it is drawn');
  // Both callers go on with the next thing.
  srcMatch(body(s, 'void InsertVisitor::insert(AddObject&& addObject)'), /try\s*\{\s*addObject\(ptr\);\s*\}\s*catch \(const std::exception& e\)/);
  srcMatch(body(s, 'void Scene::addObjectToScene(const Ptr& ptr)'), /try\s*\{\s*addObject\([\s\S]*catch \(std::exception& e\)/);
});

test('1513: a thing that is put down badly stays where it was, and a bad size is not taken', engine, () => {
  const w = read('mwworld', 'worldimp.cpp');
  for (const [fn, act] of [['copyObjectToCell', '.copyToCell('], ['moveObjectToCell', '.moveToCell(']] as const) {
    const f = body(w, `Ptr World::${fn}(`);
    const guard = f.indexOf('if (!Misc::usable3(pos.asVec3()))');
    assert.ok(guard > 0 && guard < f.indexOf('positionToExteriorCellLocation') && guard < f.indexOf(act), fn);
  }
  const scale = body(w, 'void World::scaleObject(');
  const guard = scale.search(/if \(!usableFor\(ptr, osg::Vec3f\(scale, scale, scale\), "size"\)\)[^\n]*\n\s*return;/);
  assert.ok(guard > 0 && guard < scale.indexOf('setScale(scale)'), 'scaleObject');
  const t = read('mwlua', 'objectbindings.cpp');
  const tele = t.slice(t.indexOf('objectT["teleport"] = '));
  srcMatch(tele, /^[^{]*\{\s*(\/\/[^\n]*\s*)*if \(!Misc::usable3\(pos\)\)\s*throw [^;]*;\s*MWWorld::CellStore\* cell = findCell\(/);
});

test('1513: no shot flies from or to a place that is not a number, whoever shoots', engine, () => {
  const p = read('mwworld', 'projectilemanager.cpp');
  srcMatch(body(p, 'static bool canFly('), /if \(Misc::usable3\(pos\) && Misc::usable3\(way\)\)\s*return true;/);
  for (const fn of ['launchMagicBolt', 'launchCosmeticMagicBolt', 'launchProjectile', 'launchCosmeticProjectile']) {
    const f = body(p, `void ProjectileManager::${fn}(`);
    const guard = f.indexOf('!canFly(pos, ');
    assert.ok(guard > 0 && guard < f.indexOf('createModel('), fn);
  }
});

test('1513: one thing far outside a room does not make a map of thousands of pictures', engine, () => {
  const m = body(read('mwrender', 'localmap.cpp'), 'void LocalMap::requestInteriorMap(');
  const guard = m.search(/if \(!Misc::usable3\(bounds\._min\) \|\| !Misc::usable3\(bounds\._max\)\s*\|\| \(bounds\.xMax\(\) - bounds\.xMin\(\)\) \* \(bounds\.yMax\(\) - bounds\.yMin\(\)\)\s*> 256\.f \* mMapWorldSize \* mMapWorldSize\)/);
  assert.ok(guard > 0 && guard < m.indexOf('mBounds = bounds;'), 'before anything is kept');
});
