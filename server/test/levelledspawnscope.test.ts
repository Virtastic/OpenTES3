// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-146 / OT3-97: a levelled spawn takes the LOWEST avatar level in ITS OWN cell, never a
// world-wide party level. Source-grep (the engine is C++; the harness covers the behaviour).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ACT = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'actors.cpp');
const LEV = join(ROOT, 'openmw', 'apps', 'openmw', 'mwclass', 'creaturelevlist.cpp');
const skip = existsSync(ACT) ? false : 'no openmw/ tree here (the server image)';

test('nearestAvatarLevel is per cell, lowest level, with no world-wide party override', { skip }, () => {
  const src = readFileSync(ACT, 'utf8');
  const body = src.slice(src.indexOf('int Actors::nearestAvatarLevel'), src.indexOf('void Actors::rest('));
  assert.match(body, /const MWWorld::CellStore\* cell/);
  assert.match(body, /lvl < cellLevel/);
  assert.doesNotMatch(body, /partyLevel/);
});

// OT3-598 (s199): the avatar whose arrival made the peer load the cell is in the cell's NPC refs
// (moved there out of the scene) but not yet in mActors when the cell's levelled lists roll
// (insertCell adds CreatureLevList before NPC). The cell's own refs are read first.
test('nearestAvatarLevel reads the cell refs for avatars before anything else', { skip }, () => {
  const src = readFileSync(ACT, 'utf8');
  const body = src.slice(src.indexOf('int Actors::nearestAvatarLevel'), src.indexOf('void Actors::rest('));
  const scan = body.indexOf('forEachType<ESM::NPC>');
  assert.ok(scan > 0, 'the spawn cell\'s NPC refs are scanned');
  const reg = body.indexOf('MWMP::avatarRefs()');
  assert.ok(scan < reg, 'the cell scan runs before the registry fallback');
  const block = body.slice(scan, reg);
  assert.match(block, /MWMP::isAvatar\(body\.getCellRef\(\)\.getRefNum\(\)\)/);
  assert.match(block, /lvl < cellLevel/, 'lowest level present (OT3-97)');
  assert.match(block, /return cellLevel;/);
  assert.match(src, /#include <components\/esm3\/loadnpc\.hpp>/);
});

// OT3-663: with nobody in the list's own cell, the fallback read mActors, which a body moved into
// a cell the peer has not inserted yet is not in (the ring cells on the dummy's side rolled at a
// veteran's level elsewhere, or the dummy's 1), and took the NEAREST, not the lowest. Now: the
// avatar registry, the LOWEST level in the 3x3 around the list's exterior cell, the nearest
// anywhere only when none is there.
test('nearestAvatarLevel falls back to the avatar registry: lowest in the 3x3, else the nearest (OT3-663)', { skip }, () => {
  const src = readFileSync(ACT, 'utf8');
  const body = src.slice(src.indexOf('int Actors::nearestAvatarLevel'), src.indexOf('void Actors::rest('));
  assert.doesNotMatch(body, /for \(const Actor& actor : mActors\)/, 'mActors misses a body in a cell not inserted yet');
  assert.match(body, /for \(const ESM::RefNum& ref : MWMP::avatarRefs\(\)\)/);
  assert.match(body, /getWorldModel\(\);/);
  assert.match(body, /std::abs\(at->getCell\(\)->getGridX\(\) - gx\) <= 1 && std::abs\(at->getCell\(\)->getGridY\(\) - gy\) <= 1/);
  assert.match(body, /at->getCell\(\)->getWorldSpace\(\) == ws/);
  assert.match(body, /if \(ringLevel == 0 \|\| lvl < ringLevel\)/, 'the lowest in the ring');
  assert.match(body, /return ringLevel > 0 \? ringLevel : nearLevel;/);
  const pup = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'puppets.cpp'), 'utf8');
  assert.match(pup, /std::vector<ESM::RefNum> avatarRefs\(\)\n    \{/);
  assert.match(readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'puppets.hpp'), 'utf8'), /std::vector<ESM::RefNum> avatarRefs\(\);/);
});

// OT3-663 (c, d): a roll is logged only where it is used (a client never rolls), and the sim
// peer logs a roll that found no avatar too.
test('a levelled roll is logged only where it is used, a blind one on the peer too (OT3-663)', { skip }, () => {
  const src = readFileSync(LEV, 'utf8');
  assert.match(src, /if \(MWMP::localSpawnsEnabled\(\) && !id\.empty\(\)\)\n        \{\n            if \(avatarLevel > 0\)/);
  assert.match(src, /else if \(MWMP::isSimPeer\(\)\)\n                Log\(Debug::Info\) << "\[mp\] levelled spawn "/);
  assert.match(src, /rolled at the dummy's level \(no avatar\)/);
});

test('levelled creature spawns pass their own cell to the level lookup', { skip }, () => {
  const src = readFileSync(LEV, 'utf8');
  assert.match(src, /nearestAvatarLevel\(\s*ptr\.getRefData\(\)\.getPosition\(\)\.asVec3\(\), ptr\.getCell\(\)\)/);
});

// OT3-662: s199 failed sweeps 4 and 5 with "no levelled roll was logged (nothing measured)" and
// it was the scenario. It started its peer by hand at -2,-9; a server without [simPeer] never
// runs simPeerPass, so that peer was sent no SimAnchors and never loaded the -2,-7 the players
// went to. Only the server's own peer (managedPeer) loads a cell because a player arrives.
test('a server without its own peer anchors nothing (a hand-started harness peer holds only its own grid)', () => {
  // Relative to this file, not to the repo root: the server image holds server/ alone.
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'server.ts'), 'utf8');
  assert.match(src, /config\.simPeer\.enabled = gameData\.ok && config\.simPeer\.binary !== ''/);
  const at = src.indexOf('const simPeerPass = (): void => {');
  assert.ok(at > 0, 'simPeerPass is where SimAnchors are sent from');
  assert.match(src.slice(at, at + 120), /if \(!config\.simPeer\.enabled\) return;/);
});

const S199 = join(ROOT, 'wasm-build', 'mp-scenarios', 's199-levelled-lowest-level.mjs');
test('s199 reads the rolls of the peer the server anchors', { skip: existsSync(S199) ? false : 'no wasm-build/ tree here (the server image)' }, () => {
  const src = readFileSync(S199, 'utf8');
  assert.match(src, /^export const managedPeer = true;$/m);
  assert.match(src, /srvEvents\(ctx, 'simpeer\.output'\)/, 'the managed peer speaks through the server log');
  assert.doesNotMatch(src, /peerLogTail/, 'a hand-started peer\'s stdout: empty under managedPeer');
  assert.match(src, /Date\.parse\(e\.ts\) >= since/, 'rolls are taken by server time, not by an index into a sliding tail');
});

// OT3-664: the server's respawn pace reaches levelled lists. The engine re-rolls a list only when
// it loads the cell (insertObjectRendering), so the roll is factored out (rollNow) and called on
// the server's word for a DEAD list spawn (rerollLevelledSpawn), deferred like every world change
// a Lua binding makes (addAction), and the death edge can tell a list spawn from a summon.
test('a levelled list can be re-rolled on the server\'s word, for a dead list spawn only (OT3-664)', { skip }, () => {
  const src = readFileSync(LEV, 'utf8');
  const ins = src.slice(src.indexOf('void CreatureLevList::insertObjectRendering('), src.indexOf('void CreatureLevList::rollNow('));
  assert.match(ins, /if \(!customData\.mSpawn\)\s*return;\s*rollNow\(ptr, customData\);/, 'a cell load rolls exactly as before');
  const re = src.slice(src.indexOf('bool rerollLevelledSpawn('), src.indexOf('void CreatureLevList::ensureCustomData('));
  assert.match(re, /!spawned\.getClass\(\)\.getCreatureStats\(spawned\)\.isDead\(\)\)\s*return false;/, 'a live creature is never replaced');
  assert.match(re, /const MWWorld::Ptr list = listOfSpawn\(spawned\);/);
  assert.match(re, /customData\.mSpawn = true;/);
  assert.match(re, /\.rollNow\(list, customData\);/);
  const find = src.slice(src.indexOf('MWWorld::Ptr listOfSpawn('), src.indexOf('bool isLevelledSpawn('));
  assert.match(find, /asCreatureLevListCustomData\(\)\.mSpawnedActor == ref/, 'only the list whose spawn it is');
  assert.match(find, /getWorldScene\(\)->getActiveCells\(\)/);
  const hpp = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwclass', 'creaturelevlist.hpp'), 'utf8');
  assert.match(hpp, /bool rerollLevelledSpawn\(const MWWorld::Ptr& spawned\);/);
  assert.match(hpp, /friend bool rerollLevelledSpawn\(const MWWorld::Ptr& spawned\);/);
  const lb = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'luabindings.cpp'), 'utf8');
  const bind = lb.slice(lb.indexOf('api["rerollLevelled"]'), lb.indexOf('"MPRerollLevelled"'));
  assert.match(bind, /luaManager->addAction\(/, 'the world change is deferred');
  assert.match(bind, /getWorldModel\(\)->getPtr\(ref\)/, 'resolved again when it runs');
  assert.match(lb, /api\["isLevelledSpawn"\]/);
  // NotNullPtr trap (bake 5): no cast on an Environment getter.
  assert.doesNotMatch(re + find + bind, /(dynamic|static)_cast<[^>]*>\(\s*MWBase::Environment/);
});
