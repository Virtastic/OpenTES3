// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-874: ONE ROOM, ONE WORLD (sim peer physics). The peer holds every occupied interior at once
// (Scene::setSimAnchors, mSimAnchorInteriors) in ONE Bullet collision world, and interiors share
// coordinates: most rooms' refs sit within ~1500 u of the origin. Nothing kept two held rooms
// apart: the movement solver's unstuck contact test (ContactCollectionCallback) and its sweeps
// filtered only by phase, so an NPC in one held room was pushed by another held room's floors and
// walls, out through its own floor. The 80f43aa0 pair matrix is the evidence: there A and B play
// each step in turn, so A stands in the step's interior while B is still in the last step's one.
//   - Eydis Fire-Eye (Balmora, Guild of Fighters) ~300 u below the talker from fg_deseledebt 100
//     on: A talked to her while B stood in Suran, Desele's House of Earthly Delights.
//   - Lorbumol gro-Aglakh (Vivec, Guild of Fighters) 1660 u, then 847k..900k u (falling, nothing
//     beneath that room): A talked to him at fg_khajiitbounty 100 while B stood in Ald-ruhn,
//     Guild of Fighters.
//   - Berwen (Tel Mora, Berwen: Trader) 2919..10332 u: A talked to her at fg_corprusstalker 30
//     while B stood in Sadrith Mora, Wolverine Hall.
// The solo run holds one room at a time and showed none of it. The fix: every physics body on the
// peer carries its cell's ROOM (0 = exterior; 0 everywhere off the peer), and two bodies meet only
// in the same room (phasefilter.hpp phasesCollide, so every sweep, contact test and projectile
// filter that already asked about phases), plus traceDown's thin ground ray.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain ESM tool, no types
import { readRecords, zstr } from '../tools/esm-reader.mjs';

const PHYS = fileURLToPath(new URL('../../openmw/apps/openmw/mwphysics', import.meta.url));
const src = (rel: string): string => readFileSync(join(PHYS, rel), 'utf8');
const haveEngine = existsSync(join(PHYS, 'phasefilter.hpp'));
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

test('two physics bodies meet only in the same room, before any phase rule', { skip: skipEngine }, () => {
  const f = src('phasefilter.hpp');
  const roomOf = block(f, 'inline std::uint32_t roomOf(');
  srcMatch(roomOf, /if \(holder != nullptr\)\s*return holder->getRoom\(\);\s*return isRoomWater\(object\) \? static_cast<std::uint32_t>\(object->getUserIndex3\(\)\) : 0;/,
    'a body without a holder (heightfield) is room 0, the exterior; an interior water plane (OT3-913) is its own room');
  const pc = block(f, 'inline bool phasesCollide(const btCollisionObject* me, const btCollisionObject* other)');
  const room = pc.indexOf('if (!sameRoom(me, other))');
  assert.ok(room > 0, 'phasesCollide refuses bodies of two rooms');
  const untagged = pc.indexOf('phasedHolderOf(me)'); // OT3-1858: null = no phase tag, which meets everything
  assert.ok(untagged > 0 && room < untagged, 'the room test comes before the untagged fast path');
  // Every filter that asked about phases now asks about rooms too.
  srcMatch(block(f, 'inline bool bodiesCollide('), /phasesCollide\(me, other\)/, 'bodiesCollide goes through phasesCollide');
  srcMatch(src('actorconvexcallback.hpp'), /needsCollision\(proxy\) && meets\(proxy\);/);
  srcMatch(src('actorconvexcallback.cpp'), /return bodiesCollide\(mMe, proxy\);/, 'actor sweeps (movement, step, findGround)');
  srcMatch(src('projectileconvexcallback.hpp'), /phasesCollide\(mCaster, proxy\)/, 'projectiles fly in their caster\'s room');
  const ms = src('movementsolver.cpp');
  srcMatch(block(ms, 'class ContactCollectionCallback'), /bodiesCollide\(mMe, proxy\)/, 'the unstuck contact test: another room\'s overlap does not push us out');
  // traceDown's second, infinitely thin ray (World | HeightMap) ignored every filter.
  const td = block(ms, 'osg::Vec3f MovementSolver::traceDown(');
  srcMatch(td, /RoomRayResultCallback resultCallback1\(actor->getCollisionObject\(\), from, to\)/, 'traceDown\'s ground ray stays in the actor\'s room');
  assert.ok(!/btCollisionWorld::ClosestRayResultCallback resultCallback1/.test(td), 'no unfiltered ground ray left');
  // OT3-875 moved the room ray to phasefilter.hpp, shared with the line of sight.
  srcMatch(block(f, 'class RoomRayResultCallback'), /sameRoom\(mMe, static_cast<const btCollisionObject\*>\(proxy->m_clientObject\)\)/);
});

test('the room is cached on the body: its cell at add time, its new cell on a cross-cell move, 0 off the peer', { skip: skipEngine }, () => {
  const h = src('ptrholder.hpp');
  srcMatch(h, /std::atomic<std::uint32_t> mRoom\{ 0 \};/, 'atomic (set on the main thread, read by the physics workers), 0 by default');
  srcMatch(h, /void setRoom\(std::uint32_t room\)/);
  const p = src('physicssystem.cpp');
  const fn = block(p, 'std::uint32_t roomOfCell(const MWWorld::CellStore* cell)');
  srcMatch(fn, /cell == nullptr \|\| cell->isExterior\(\) \|\| !MWMP::isSimPeer\(\)\)\s*return 0;/, 'exterior, no cell, client or single player: room 0 (the rule is inert)');
  srcMatch(fn, /try_emplace\(cell->getCell\(\)->getId\(\), next\)/, 'one id per interior cell, interned');
  srcMatch(fn, /rooms\.size\(\) \+ 1/, 'interior ids start at 1: never the exterior\'s 0');
  srcMatch(p, /obj->setRoom\(roomOfCell\(ptr\.getCell\(\)\)\);/, 'addObject: statics, doors, activators');
  srcMatch(p, /actor->setRoom\(roomOfCell\(ptr\.getCell\(\)\)\);/, 'addActor');
  const up = block(p, 'void PhysicsSystem::updatePtr(');
  assert.equal((up.match(/changeRoom\(\*found(?:Object|Actor)->second, roomOfCell\(updated\.getCell\(\)\)\)/g) ?? []).length, 2, 'updatePtr re-rooms an object and an actor carried into another active cell (and the player on changePlayerCell)');
});

// ---- the evidence, on the retail data (play/mwdata or OMW_MWDATA; skipped without either)
const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && existsSync(join(d, 'Morrowind.esm')));

type Box = { min: number[]; max: number[]; n: number };

/** Per interior cell (lower-cased name): the bounding box of its refs' positions, and where the
 *  named NPC records stand in it. */
function interiors(file: string, cells: Set<string>, npcs: Set<string>): { boxes: Map<string, Box>; spots: Map<string, { cell: string; pos: number[] }> } {
  const boxes = new Map<string, Box>();
  const spots = new Map<string, { cell: string; pos: number[] }>();
  for (const r of readRecords(file)) {
    if (r.type !== 'CELL') continue;
    let name = '', interior = false, inRef = false, id = '';
    let box: Box | null = null;
    for (const [k, d] of r.subs as [string, Buffer][]) {
      if (!inRef && k === 'NAME' && name === '') { name = zstr(d).toLowerCase(); continue; }
      if (!inRef && k === 'DATA' && d.length === 12) {
        interior = (d.readUInt32LE(0) & 1) === 1;
        if (!interior || !cells.has(name)) break;
        box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], n: 0 };
        continue;
      }
      if (k === 'FRMR') { inRef = true; id = ''; continue; }
      if (!inRef || !box) continue;
      if (k === 'NAME') id = zstr(d).toLowerCase();
      else if (k === 'DATA' && d.length === 24) {
        const pos = [d.readFloatLE(0), d.readFloatLE(4), d.readFloatLE(8)];
        for (let i = 0; i < 3; i++) { box.min[i] = Math.min(box.min[i]!, pos[i]!); box.max[i] = Math.max(box.max[i]!, pos[i]!); }
        box.n++;
        if (npcs.has(id)) spots.set(id, { cell: name, pos });
      }
    }
    if (box) boxes.set(name, box);
  }
  return { boxes, spots };
}

test('Morrowind.esm: each NPC the pair matrix lost stands inside the room the other player held at that moment', { skip: mw ? false : 'no retail Morrowind.esm under play/mwdata' }, () => {
  const cases = [
    { npc: 'eydis fire-eye', home: 'balmora, guild of fighters', other: "suran, desele's house of earthly delights" },
    { npc: 'lorbumol gro-aglakh', home: 'vivec, guild of fighters', other: 'ald-ruhn, guild of fighters' },
    { npc: 'berwen', home: 'tel mora, berwen: trader', other: "sadrith mora, wolverine hall: fighter's guild" },
  ];
  const { boxes, spots } = interiors(join(mw!, 'Morrowind.esm'),
    new Set(cases.flatMap((c) => [c.home, c.other])), new Set(cases.map((c) => c.npc)));
  for (const c of cases) {
    const at = spots.get(c.npc);
    assert.ok(at, `${c.npc} not found among the refs of ${c.home}`);
    assert.equal(at.cell, c.home);
    const box = boxes.get(c.other);
    assert.ok(box && box.n > 20, `${c.other}: refs read`);
    const inside = at.pos.every((v, i) => v >= box.min[i]! && v <= box.max[i]!);
    assert.ok(inside, `${c.npc} at ${at.pos.map(Math.round)} in ${c.home} lies inside ${c.other}'s refs ` +
      `(${box.min.map(Math.round)} .. ${box.max.map(Math.round)}): the two rooms overlap in one collision world`);
  }
});

// ---- OT3-875: the room rule reaches the mechanics: AI target picking, sight and hearing, the
// rays an AI casts for itself, and the door push test. Without it an NPC in one held interior
// saw, heard, targeted and chased an actor standing in another held interior at the same
// coordinates (the peer holds them all in one world), and a door swinging in one room was
// blocked by, and pushed, an actor in another.
const APP = fileURLToPath(new URL('../../openmw/apps/openmw', import.meta.url));
const app = (rel: string): string => readFileSync(join(APP, rel), 'utf8');

test('OT3-875: roomsMeet compares the two interiors (exterior = one room), always true off the peer', { skip: skipEngine }, () => {
  srcMatch(app('mwmp/puppets.hpp'), /bool roomsMeet\(const MWWorld::Ptr& a, const MWWorld::Ptr& b\);/);
  const c = app('mwmp/puppets.cpp');
  const rm = block(c, 'bool roomsMeet(const MWWorld::Ptr& a, const MWWorld::Ptr& b)');
  srcMatch(rm, /if \(!isSimPeer\(\)\)\s*return true;/, 'inert on clients and single player');
  srcMatch(rm, /roomCellOf\(a\) == roomCellOf\(b\)/);
  const rc = block(c, 'const MWWorld::CellStore* roomCellOf(const MWWorld::Ptr& ptr)');
  srcMatch(rc, /cell->isExterior\(\) \? nullptr : cell/, 'every exterior cell is the one room 0, as physicssystem.cpp roomOfCell');
});

test('OT3-875: AI target picking, detection, hearing and crime witnesses stay in the actor\'s room', { skip: skipEngine }, () => {
  const actors = app('mwmechanics/actors.cpp');
  assert.ok((actors.match(/MWMP::roomsMeet\(/g) ?? []).length >= 4, 'actors.cpp: ally combat, guard pursuit, engageCombat, getEnemiesNearby');
  srcMatch(actors, /if \(!MWMP::roomsMeet\(actor\.getPtr\(\), other\)\)\s*continue;\s*engageCombat\(/, 'no engageCombat across rooms');
  const mm = app('mwmechanics/mechanicsmanagerimp.cpp');
  const aw = block(mm, 'bool MechanicsManager::awarenessCheck(');
  srcMatch(aw, /if \(!MWMP::roomsMeet\(ptr, observer\)\)\s*return false;/, 'sight and hearing (sneak) never cross rooms');
  assert.equal((mm.match(/std::erase_if\(neighbors, \[&\]\(const MWWorld::Ptr& n\) \{ return !MWMP::roomsMeet\(player, n\); \}\);/g) ?? []).length, 2,
    'commitCrime and reportCrime: witnesses only in the criminal\'s room');
  srcMatch(block(app('mwmechanics/aicombat.cpp'), 'bool AiCombat::execute('), /if \(!MWMP::roomsMeet\(actor, target\)\)\s*return true;/, 'a combat target in another room ends the fight');
  srcMatch(block(app('mwmechanics/aipursue.cpp'), 'bool AiPursue::execute('), /if \(!MWMP::roomsMeet\(actor, target\)\)\s*return true;/, 'and the pursuit');
  srcMatch(app('mwmechanics/combat.cpp'), /if \(!MWMP::roomsMeet\(actor, target\)\)\s*\{\s*if \(whyNot\)\s*reject\(target, "room", getDistanceToBounds\(actor, target\)\);\s*continue;/, 'a melee swing hits nobody in another room');
  srcMatch(app('mwmechanics/spellcasting.cpp'), /!MWMP::roomsMeet\(mCaster, affected\)/, 'area spells');
});

test('OT3-875: line of sight, the AI\'s rays and the door push test meet only the caster\'s room', { skip: skipEngine }, () => {
  const los = block(src('mtphysics.cpp'), 'bool PhysicsTaskScheduler::hasLineOfSight(');
  srcMatch(los, /if \(!sameRoom\(actor1->getCollisionObject\(\), actor2->getCollisionObject\(\)\)\)\s*return false;/);
  // OT3-2212: sight stops at the first wall, in a class of its own; it keeps to the room as the other does.
  srcMatch(los, /RoomRayBlockedCallback resultCallback\(actor1->getCollisionObject\(\)\);/);
  srcMatch(block(src('phasefilter.hpp'), 'class RoomRayBlockedCallback'), /RayResultCallback::needsCollision\(proxy\)\s*&& sameRoom\(mMe, static_cast<const btCollisionObject\*>\(proxy->m_clientObject\)\)/);
  assert.ok(!/btCollisionWorld::ClosestRayResultCallback resultCallback/.test(los), 'no unfiltered sight ray left');
  // PhysicsSystem::castRay keeps a ray in the room of the first body it ignores (the caster).
  const cr = block(src('physicssystem.cpp'), 'RayCastingResult PhysicsSystem::castRay(');
  srcMatch(cr, /roomOf = ignoreList\.empty\(\) \? nullptr : ignoreList\.front\(\);/);
  srcMatch(cr, /ClosestNotMeRayResultCallback resultCallback\(ignoreList, targetCollisionObjects, btFrom, btTo, roomOf\);/);
  srcMatch(block(src('closestnotmerayresultcallback.cpp'), 'bool ClosestNotMeRayResultCallback::needsCollision('),
    /mRoomOf == nullptr \? unroomedQueryMeets\([\s\S]*?: sameRoom\(mRoomOf, /);
  // The AI rays that passed no caster now pass the actor, so the filter applies.
  srcMatch(app('mwmechanics/aipackage.cpp'), /castRay\(startPoint, endPoint, \{ actor \}, \{\},/, 'shortcutPath');
  srcMatch(app('mwmechanics/pathfinding.cpp'), /castRay\(from, to, \{ actor \}, \{\}, mask\)/, 'the pathgrid shortcut');
  // Every ray AiCombat casts (the fallback-step obstacle and cliff rays, OT3-1611's side-step cliff
  // probe, and any later one) passes the actor; a count pinned to 2 broke when OT3-1611 added the third.
  const combatRays = app('mwmechanics/aicombat.cpp').match(/castRay\([^;]*/g) ?? [];
  assert.ok(combatRays.length >= 2, 'the fallback-step obstacle and cliff rays');
  for (const ray of combatRays) srcMatch(ray, /castRay\(source, destination, \{ actor \}, \{\}, mask\)/, `an AiCombat ray without the actor: ${ray}`);
  // Door push: World::processDoor asks getCollisionsPoints, whose contact test is room-filtered.
  srcMatch(block(src('contacttestresultcallback.cpp'), 'bool ContactTestResultCallback::needsCollision('),
    /sameRoom\(mTestedAgainst, /);
});
