// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-987: A PLACEMENT IS NOT A SCRIPT'S ENABLE. world.createObject builds its object disabled in
// the draft cell, and the Lua teleport that places it ends with World::enable, which records an
// mp "enable" note for every Enable (the ObjectEnabled relay). Every client therefore reported
// each net actor the peer spawned around it (244 object.not_owner warns in the s995 playtest on
// 01d9ab99, cellKey -3,-9 ..., key n:1..) and every local body it built (OUTBOUND DROPPED:
// ObjectEnabled why=unaddressable). The engine code only builds in a bake, so these guards read
// its source; the Lua half (objects.lua othersNet) is in the Lua runner.
// Skips when openmw/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const BINDINGS = join(ROOT, 'openmw', 'apps', 'openmw', 'mwlua', 'objectbindings.cpp');
const opts = existsSync(BINDINGS) && existsSync(join(MWMP, 'puppets.cpp'))
  ? {} : { skip: 'openmw/ is not part of the server image' };

/** The body of a C++ function from its signature to the brace closing it. */
function body(src: string, signature: string): string {
  const at = src.indexOf(signature);
  assert.ok(at >= 0, `missing: ${signature}`);
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  throw new Error(`unbalanced: ${signature}`);
}

test('OT3-987: recordScriptNote drops an "enable" note while a PlacementScope is alive', opts, () => {
  const hpp = readFileSync(join(MWMP, 'puppets.hpp'), 'utf8');
  assert.match(hpp, /class PlacementScope\s*\{\s*public:\s*explicit PlacementScope\(bool on = true\);\s*~PlacementScope\(\);/);
  assert.match(hpp, /bool placing\(\);/);
  const cpp = readFileSync(join(MWMP, 'puppets.cpp'), 'utf8');
  const rec = body(cpp, 'void recordScriptNote(ScriptNote note)');
  const mute = rec.indexOf('if (note.mKind == "enable" && placing())');
  assert.ok(mute >= 0, 'recordScriptNote does not mute a placement');
  assert.ok(mute < rec.indexOf('note.mScript = runningScript()'), 'the mute comes before the note is stamped and queued');
  // Counted, so nested scopes (a placement inside a placement) stay muted until the outer ends.
  assert.match(body(cpp, 'PlacementScope::PlacementScope(bool on)'), /if \(mOn\)\s*\+\+sPlacing;/);
  assert.match(body(cpp, 'PlacementScope::~PlacementScope()'), /if \(mOn\)\s*--sPlacing;/);
  assert.match(body(cpp, 'bool placing()'), /return sPlacing > 0;/);
});

test('OT3-987: the Lua teleport mutes the enable of an object it PLACES (draft cell, out of a container), not of a ref already in the world', opts, () => {
  const src = readFileSync(BINDINGS, 'utf8');
  assert.match(src, /#include "\.\.\/mwmp\/puppets\.hpp"/);
  const tp = body(src, 'void teleportNotPlayer(');
  assert.match(tp, /const bool placement = fromContainer \|\| srcCell == &wm->getDraftCell\(\);/);
  // The scope wraps exactly the enable, and only when placing.
  assert.match(tp, /if \(!newPtr\.getRefData\(\)\.isEnabled\(\)\)\s*\{[\s\S]*?MWMP::PlacementScope muted\(placement\);\s*world->enable\(newPtr\);\s*\}/);
  assert.equal((tp.match(/world->enable\(/g) ?? []).length, 1, 'one enable in teleportNotPlayer, and it is the scoped one');
  // The signature carries the container flag, and the from-container action passes it.
  assert.match(src, /void teleportNotPlayer\(const MWWorld::Ptr& ptr, MWWorld::CellStore\* destCell, const osg::Vec3f& pos,\s*const osg::Vec3f& rot, bool placeOnGround, bool fromContainer = false\)/);
  assert.match(src, /newPtr\.getRefData\(\)\.disable\(\);\s*teleportNotPlayer\(newPtr, cell, pos, rot, placeOnGround, true\);/);
  // The plain TeleportAction (an object already in a cell) is not a placement.
  assert.match(src, /object\.ptr\(\)\.getCellRef\(\)\.setCount\(count\);\s*teleportNotPlayer\(object\.ptr\(\), cell, pos, rot, placeOnGround\);/);
});

test('OT3-987: world.createObject still builds its object disabled in the draft cell (what the mute keys on)', opts, () => {
  const wb = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwlua', 'worldbindings.cpp'), 'utf8');
  const create = wb.slice(wb.indexOf('api["createObject"]'), wb.indexOf('api["getObjectByFormId"]'));
  assert.match(create, /ptr\.getRefData\(\)\.disable\(\);\s*MWWorld::CellStore& cell = MWBase::Environment::get\(\)\.getWorldModel\(\)->getDraftCell\(\);/);
  // World::enable is still the choke point that notes a scripted Enable (it must keep noting those).
  const world = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwworld', 'worldimp.cpp'), 'utf8');
  assert.match(body(world, 'void World::enable(const Ptr& reference)'), /MWMP::recordScriptNote\(\{ "enable", reference\.getCellRef\(\)\.getRefNum\(\), true/);
});
