// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-913: ONE WATER PLANE PER HELD INTERIOR ROOM ON THE SIM PEER. PhysicsSystem's shared water
// plane has no PtrHolder, so it is room 0, the exterior (phasefilter.hpp roomOf); OT3-912 gave it
// to the held exteriors. Every held interior is its own room (OT3-874), and the room-filtered
// sweeps and rays (actor movement, traceDown, projectiles, door rays) never meet another room's
// objects, so a held interior with water had no plane at all: water walking and projectiles
// hitting water failed there. Now PhysicsSystem::setRoomWater keeps one plane per held wet
// interior, tagged with its room (a null user pointer and the room in user index 3), at the
// interior's own level, and Scene::syncSimPeerWater re-reads them on each load, unload and
// SetWaterLevel. The pure rule is apps/openmw/mwworld/waterplane.hpp (gtest:
// apps/openmw_tests/mwworld/testwaterplane.cpp, the same vectors as below); this file pins the
// rule and where the engine applies it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

// A model of waterplane.hpp's room rule, the same vectors as testwaterplane.cpp.
type Cell = { exterior: boolean; hasWater: boolean; level: number };
const roomLevel = (c: Cell): number | null => (c.exterior || !c.hasWater ? null : c.level);
type Rooms = Map<number, number>;
function diffRoomWater(current: Rooms, wanted: Rooms): { remove: number[]; set: [number, number][] } {
  const remove = [...current.keys()].filter((r) => r === 0 || !wanted.has(r));
  const set = [...wanted].filter(([r, l]) => r !== 0 && current.get(r) !== l);
  return { remove, set };
}
// A model of the room filter (phasefilter.hpp roomOf / sameRoom): a room plane is met only by a
// query cast in its room.
const meets = (queryRoom: number | null, planeRoom: number): boolean =>
  queryRoom === null ? planeRoom === 0 : queryRoom === planeRoom;

test('the rule: each held wet interior room gets its own plane, at its own level', () => {
  assert.equal(roomLevel({ exterior: false, hasWater: true, level: -512 }), -512);
  assert.equal(roomLevel({ exterior: false, hasWater: false, level: -1 }), null, 'a dry interior has none');
  assert.equal(roomLevel({ exterior: true, hasWater: true, level: 0 }), null, 'the exterior uses the shared room-0 plane');

  assert.deepEqual(diffRoomWater(new Map(), new Map([[3, -512]])), { remove: [], set: [[3, -512]] });
  assert.deepEqual(diffRoomWater(new Map([[3, -512], [5, 100]]), new Map([[3, -256], [5, 100]])),
    { remove: [], set: [[3, -256]] }, 'SetWaterLevel in room 3 moves only its plane');
  assert.deepEqual(diffRoomWater(new Map([[3, -256], [5, 100]]), new Map([[3, -256]])), { remove: [5], set: [] });
  assert.deepEqual(diffRoomWater(new Map([[0, 0]]), new Map([[0, 0]])), { remove: [0], set: [] }, 'room 0 is never a room plane');

  // The bug: before, the only plane was room 0, so an actor in room 3 never met water.
  assert.equal(meets(3, 0), false, 'the shared plane is out of a held interior\'s reach');
  assert.equal(meets(3, 3), true, 'its own room plane is not');
  assert.equal(meets(3, 5), false, 'another room\'s plane is not met');
  assert.equal(meets(null, 3), false, 'a query cast for no body never meets a room plane');
});

test('waterplane.hpp is that rule', { skip: skipEngine }, () => {
  const h = src('openmw/mwworld/waterplane.hpp');
  const lvl = block(h, 'inline std::optional<float> simPeerRoomWaterLevel(');
  assert.match(lvl, /if \(cell\.mExterior \|\| !cell\.mHasWater\)\s*return std::nullopt;\s*return cell\.mLevel;/);
  const diff = block(h, 'inline RoomWaterChanges diffRoomWater(');
  assert.match(diff, /if \(room == 0 \|\| it == wanted\.end\(\)\)\s*changes\.mRemove\.push_back\(room\);/);
  assert.match(diff, /if \(it == current\.end\(\) \|\| it->second != level\)\s*changes\.mSet\.emplace_back\(room, level\);/);
  const t = src('openmw_tests/mwworld/testwaterplane.cpp');
  assert.match(t, /peerGivesEachWetInteriorRoomItsOwnPlane/);
  assert.match(t, /roomPlanesFollowTheHeldCells/);
});

test('the room filter: a room plane carries its room; a query cast for no body skips it', { skip: skipEngine }, () => {
  const pf = src('openmw/mwphysics/phasefilter.hpp');
  assert.match(block(pf, 'inline bool isRoomWater('),
    /return object->getUserPointer\(\) == nullptr && object->getUserIndex3\(\) > 0;/);
  assert.match(block(pf, 'inline std::uint32_t roomOf('),
    /return isRoomWater\(object\) \? static_cast<std::uint32_t>\(object->getUserIndex3\(\)\) : 0;/);
  assert.match(block(pf, 'inline bool unroomedQueryMeets('), /return !isRoomWater\(other\);/);
  assert.match(src('openmw/mwphysics/closestnotmerayresultcallback.cpp'),
    /mRoomOf == nullptr \? unroomedQueryMeets\(/, 'castRay with no caster');
  assert.match(src('openmw/mwphysics/projectileconvexcallback.hpp'),
    /mCaster == nullptr\s*\? unroomedQueryMeets\(/, 'a projectile with no caster');
  assert.match(block(src('openmw/mwphysics/physicssystem.cpp'), 'RayCastingResult PhysicsSystem::castSphere('),
    /unroomedQueryMeets\(/, 'castSphere');
});

test('PhysicsSystem keeps one plane per room; the scene feeds it every held wet interior', { skip: skipEngine }, () => {
  const p = src('openmw/mwphysics/physicssystem.cpp');
  const set = block(p, 'void PhysicsSystem::setRoomWater(');
  assert.match(set, /const std::uint32_t room = roomOfCell\(cell\);\s*if \(room != 0\)\s*wanted\[room\] = level;/);
  assert.match(set, /MWWorld::diffRoomWater\(current, wanted\)/);
  assert.match(set, /std::make_unique<btStaticPlaneShape>\(btVector3\(0, 0, 1\), level\)/);
  assert.match(set, /setUserIndex3\(static_cast<int>\(room\)\)/);
  assert.match(set, /addCollisionObject\(\s*water\.mObject\.get\(\), CollisionType_Water, CollisionType_Actor \| CollisionType_Projectile\)/);
  assert.match(block(p, 'PhysicsSystem::~PhysicsSystem()'), /for \(auto& \[room, water\] : mRoomWater\)\s*mTaskScheduler->removeCollisionObject/);

  const fn = block(src('openmw/mwworld/scene.cpp'), 'void Scene::syncSimPeerWater(const CellStore* deciding)');
  assert.match(fn, /for \(const CellStore\* held : mActiveCells\)\s*\{\s*const std::optional<float> level = simPeerRoomWaterLevel\(/);
  const apply = fn.indexOf('mPhysics->setRoomWater(wetRooms);');
  assert.ok(apply > 0 && apply < fn.indexOf('if (!plane.has_value())'), 'room planes are synced before the shared plane can return early');
});
