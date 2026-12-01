// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-912: THE SIM PEER'S ONE PHYSICS WATER PLANE. PhysicsSystem keeps a single water collision
// object (an infinite plane: water walking, projectiles hitting water, the door rays in
// Scene::addObject, World::getDistToNearestRayHit with water). Vanilla's Scene::loadCell set it
// from each cell it loaded, which is right with one area loaded at a time. The sim peer holds the
// exteriors and many interiors at once (setSimAnchors, loadSimAnchorQueue), so the last cell
// loaded decided for all of them: a dry interior anchor queued after the exteriors switched the
// plane off for every held exterior, a wet one moved it to its own level, and a SetWaterLevel run
// in the peer's interior moved it too. The plane has no PtrHolder, so it is room 0, the exterior
// (phasefilter.hpp roomOf): on the peer it belongs to the held exteriors. The rule is the pure
// apps/openmw/mwworld/waterplane.hpp (gtest: apps/openmw_tests/mwworld/testwaterplane.cpp, the
// same vectors as below); this file pins the rule and where the engine applies it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APPS = fileURLToPath(new URL('../../openmw/apps', import.meta.url));
const src = (rel: string): string => readFileSync(join(APPS, rel), 'utf8');
const haveEngine = existsSync(join(APPS, 'openmw/mwworld/scene.cpp'));
const skipEngine = haveEngine ? false : 'engine sources absent (server-only copy)';

/** The text of one brace-balanced block starting at the first `{` after `sig`. */
function block(text: string, sig: string): string {
  const at = text.indexOf(sig);
  assert.ok(at >= 0, `${sig} not found`);
  const i = text.indexOf('{', at);
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    if (text[j] === '{') depth++;
    else if (text[j] === '}' && --depth === 0) return text.slice(at, j + 1);
  }
  throw new Error(`${sig}: unbalanced`);
}

// A model of waterplane.hpp, the same vectors as testwaterplane.cpp.
type Cell = { exterior: boolean; hasWater: boolean; level: number };
type Plane = { enabled: boolean; height: number };
const cellWaterPlane = (c: Cell): Plane => ({ enabled: c.hasWater || c.exterior, height: c.level });
const simPeerWaterPlane = (heldExteriorLevel: number | null, deciding: Cell | null): Plane | null =>
  heldExteriorLevel !== null ? { enabled: true, height: heldExteriorLevel } : deciding ? cellWaterPlane(deciding) : null;
const same = (a: Plane | null, b: Plane | null): boolean =>
  a === null || b === null ? a === b : a.enabled === b.enabled && (!a.enabled || a.height === b.height);

const exterior: Cell = { exterior: true, hasWater: true, level: 0 };
const dryInterior: Cell = { exterior: false, hasWater: false, level: -1 };
const wetInterior: Cell = { exterior: false, hasWater: true, level: -512 };

/** The plane after loading `cells` in order: vanilla (each load decides) or the peer's rule. */
function afterLoads(cells: Cell[], peer: boolean): Plane | null {
  let plane: Plane | null = null;
  const held: Cell[] = [];
  for (const c of cells) {
    held.push(c);
    if (!peer) plane = cellWaterPlane(c);
    else {
      const ext = held.find((h) => h.exterior);
      plane = simPeerWaterPlane(ext ? ext.level : null, c) ?? plane;
    }
  }
  return plane;
}

test('the rule: a held exterior keeps the plane; otherwise the deciding cell, as vanilla', () => {
  assert.ok(same(simPeerWaterPlane(0, dryInterior), { enabled: true, height: 0 }), 'a dry interior no longer switches it off');
  assert.ok(same(simPeerWaterPlane(0, wetInterior), { enabled: true, height: 0 }), 'a wet interior no longer moves it');
  assert.ok(same(simPeerWaterPlane(0, null), { enabled: true, height: 0 }));
  assert.ok(same(simPeerWaterPlane(null, dryInterior), { enabled: false, height: 0 }));
  assert.ok(same(simPeerWaterPlane(null, wetInterior), { enabled: true, height: -512 }));
  assert.equal(simPeerWaterPlane(null, null), null, 'nothing to decide: leave the plane');
  assert.ok(same(cellWaterPlane({ exterior: true, hasWater: false, level: 0 }), { enabled: true, height: 0 }), 'an exterior always has water');
  // The ticket's case: the exteriors, then a dry interior anchor from the queue.
  const order = [exterior, exterior, dryInterior];
  assert.ok(same(afterLoads(order, false), { enabled: false, height: 0 }), 'vanilla\'s rule turns the exteriors\' water off (the bug, were it on the peer)');
  assert.ok(same(afterLoads(order, true), { enabled: true, height: 0 }), 'the peer keeps it');
  assert.ok(same(afterLoads([dryInterior, wetInterior, exterior, wetInterior], true), { enabled: true, height: 0 }));
});

test('waterplane.hpp is that rule', { skip: skipEngine }, () => {
  const h = src('openmw/mwworld/waterplane.hpp');
  assert.match(block(h, 'inline WaterPlane cellWaterPlane('), /WaterPlane\{ cell\.mHasWater \|\| cell\.mExterior, cell\.mLevel \}/);
  const peer = block(h, 'inline std::optional<WaterPlane> simPeerWaterPlane(');
  const ext = peer.indexOf('if (heldExteriorLevel.has_value())');
  const dec = peer.indexOf('if (deciding != nullptr)');
  assert.ok(ext > 0 && dec > ext, 'a held exterior wins over the deciding cell');
  assert.match(peer, /return WaterPlane\{ true, \*heldExteriorLevel \};/);
  assert.match(peer, /return cellWaterPlane\(\*deciding\);/);
  assert.match(peer, /return std::nullopt;/);
  assert.match(src('openmw_tests/CMakeLists.txt'), /mwworld\/testwaterplane\.cpp/, 'the gtest is built with the unit tests');
});

test('the scene applies it on the peer only: each load (before insertCell), each unload, SetWaterLevel', { skip: skipEngine }, () => {
  const s = src('openmw/mwworld/scene.cpp');
  const load = block(s, 'void Scene::loadCell(CellStore& cell');
  const sync = load.indexOf('syncSimPeerWater(&cell)');
  assert.ok(sync > load.indexOf('mActiveCells.insert(&cell)'), 'after the cell counts as held');
  assert.ok(sync < load.indexOf('insertCell(cell, loadingListener'), 'before addObject\'s door rays cast against CollisionType_Water');
  assert.match(load, /const bool simPeerWater = MWMP::isSimPeer\(\);\s*if \(simPeerWater\)\s*syncSimPeerWater\(&cell\);/);
  // Vanilla's own toggle stays, for a client and single player only.
  assert.match(load, /if \(!simPeerWater\)\s*mPhysics->enableWater\(waterLevel\);/);
  assert.match(load, /else if \(!simPeerWater\)\s*mPhysics->disableWater\(\);/);
  assert.equal((load.match(/mPhysics->(enable|disable)Water\(/g) ?? []).length, 2, 'no other physics water toggle in loadCell');

  const unload = block(s, 'void Scene::unloadCell(CellStore* cell');
  const erase = unload.indexOf('mActiveCells.erase(cell);');
  const resync = unload.indexOf('if (MWMP::isSimPeer())\n            syncSimPeerWater(nullptr);');
  assert.ok(erase > 0 && resync > erase, 'the last exterior gone hands the plane to the current cell, after the erase');

  const fn = block(s, 'void Scene::syncSimPeerWater(const CellStore* deciding)');
  assert.match(fn, /deciding = mCurrentCell;/, 'nullptr: the current cell decides');
  assert.match(fn, /mActiveCells\.find\(const_cast<CellStore\*>\(deciding\)\) == mActiveCells\.end\(\)\)\s*deciding = nullptr;/, 'a cell no longer held never decides');
  assert.match(fn, /if \(held->getCell\(\)->isExterior\(\)\)\s*\{\s*heldExteriorLevel = held->getWaterLevel\(\);/);
  assert.match(fn, /simPeerWaterPlane\(heldExteriorLevel, deciding != nullptr \? &info : nullptr\)/);

  const w = block(src('openmw/mwworld/worldimp.cpp'), 'void World::setWaterHeight(const float height)');
  assert.match(w, /if \(MWMP::isSimPeer\(\)\)\s*mWorldScene->syncSimPeerWater\(\);\s*else\s*mPhysics->setWaterHeight\(height\);/,
    'SetWaterLevel in the peer\'s interior does not move the exteriors\' plane');
});

// OT3-912/913: WHAT THE PEER SAYS. Scene::syncSimPeerWater says one "[mp] water planes" line when
// its decision changes (waterplane.hpp describeSimPeerWater); s912 reads it through
// wasm-build/mp-scenarios/_waterplanes.mjs. The strings below are testwaterplane.cpp's.
const WATER_LIB = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios', '_waterplanes.mjs');
const skipLib = existsSync(WATER_LIB) ? false : 'wasm-build/ is not in this build context';
type Parsed = { shared: { on: boolean | null; at: number | null; why: string }; rooms: { cell: string; level: number }[]; dry: string[] } | null;
interface WaterLib {
  parseWaterPlanes: (text: string) => Parsed;
  exteriorPlaneOn: (p: NonNullable<Parsed>) => boolean;
  listsDry: (p: NonNullable<Parsed>, cell: string) => boolean;
  roomPlaneOf: (p: NonNullable<Parsed>, cell: string) => { cell: string; level: number } | null;
}
const loadWater = async () => await import(pathToFileURL(WATER_LIB).href) as WaterLib;

test('s912 reads the line the peer says (the C++ test\'s strings)', { skip: skipLib }, async () => {
  const { parseWaterPlanes, exteriorPlaneOn, listsDry, roomPlaneOf } = await loadWater();
  const line = '[22:44:02.190 I] [mp] water planes: shared on at -1 (an exterior is held) | rooms: Addamasartus at -760; Zeta Cave at -760'
    + ' | dry: Arrille; Seyda Neen, Census and Excise Office';
  const p = parseWaterPlanes(line);
  assert.ok(p);
  assert.deepEqual(p.shared, { on: true, at: -1, why: 'exterior' });
  assert.equal(exteriorPlaneOn(p), true);
  assert.deepEqual(roomPlaneOf(p, 'addamasartus'), { cell: 'Addamasartus', level: -760 });
  assert.equal(listsDry(p, 'Seyda Neen, Census and Excise Office'), true, 'a cell name with a comma is one name');
  assert.equal(listsDry(p, 'Addamasartus'), false);
  const none = parseWaterPlanes('water planes: shared unchanged (nothing decides) | rooms: none | dry: none');
  assert.ok(none);
  assert.deepEqual(none, { shared: { on: null, at: null, why: 'unchanged' }, rooms: [], dry: [] });
  const off = parseWaterPlanes("water planes: shared off (the deciding cell) | rooms: none | dry: Fargoth's House");
  assert.ok(off);
  assert.deepEqual(off.shared, { on: false, at: null, why: 'deciding' });
  assert.equal(exteriorPlaneOn(off), false, 'the bug\'s shape: the exteriors\' plane switched off');
  assert.equal(exteriorPlaneOn(parseWaterPlanes('water planes: shared on at -760 (the deciding cell) | rooms: none | dry: none')!), false);
  assert.equal(parseWaterPlanes('[mp] avatar #2 submerged: breath=20'), null);
});

test('the peer says it on a change of the level-free key, with "[mp]" (simpeer.ts logs only those at info)', { skip: skipEngine }, () => {
  const fn = block(src('openmw/mwworld/scene.cpp'), 'void Scene::syncSimPeerWater(const CellStore* deciding)');
  assert.match(fn, /std::string key = describeSimPeerWater\(plane, fromExterior, rooms, dry, false\);/);
  assert.match(fn, /if \(key != saidKey\)/);
  assert.match(fn, /Log\(Debug::Info\) << "\[mp\] " << describeSimPeerWater\(plane, fromExterior, rooms, dry, true\);/);
  assert.ok(fn.indexOf('describeSimPeerWater') < fn.indexOf('if (!plane.has_value())'), 'said before the unchanged-plane return');
  const h = block(src('openmw/mwworld/waterplane.hpp'), 'inline std::string describeSimPeerWater(');
  for (const lit of ['"water planes: shared "', '"unchanged (nothing decides)"', '" (an exterior is held)"', '" (the deciding cell)"', '" | rooms:"', '" | dry:"', '" none"'])
    assert.ok(h.includes(lit), `describeSimPeerWater says ${lit} (_waterplanes.mjs parses it)`);
  assert.match(src('openmw_tests/mwworld/testwaterplane.cpp'), /peerSaysItsPlanesSortedAndKeyedWithoutLevels/);
});
