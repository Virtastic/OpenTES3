// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 610: the sim peer's actor stream reads an actor into Lua only when its stamp moved.
// mwmp/streamstamp.hpp is compiled with the host c++ and its driver (mwmp/test/streamstamp_test.cpp)
// and run; mp.actorStamp is pinned to cover every field the change-only events carry. That the
// events stay the same is the Lua runner's (wasm-build/lua-tests/peerstream.lua).
// Skips when openmw/ is absent (the server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const BINDINGS = join(MWMP, 'luabindings.cpp');
const ACTORS = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'actors.lua');
const DRIVER = join(MWMP, 'test', 'streamstamp_test.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const src = existsSync(BINDINGS) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(BINDINGS) ? src : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

test('finding 610: a stamp changes with every value in it, and with nothing else (host c++)', opts, () => {
  const out = tmpDir('omw-streamstamp-');
  try {
    const exe = join(out, 'streamstamp_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, DRIVER],
      { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('finding 610: mp.actorStamp covers every field the change-only events read', src, () => {
  const cpp = readFileSync(BINDINGS, 'utf8');
  srcMatch(cpp, /api\["actorStamp"\][\s\S]{0,500}?return streamStamps\(ptr\);/);
  const at = cpp.indexOf('streamStamps(const MWWorld::Ptr& ptr)');
  assert.ok(at > 0, 'streamStamps is missing');
  const body = cpp.slice(at, cpp.indexOf('\n        }\n', at));
  for (const field of [/addBar\(stats\.getDynamic\(i\)\.getCurrent\(\)\)/, /getSlot\(slot\)/, /gear\.add\(static_cast<std::uint64_t>\(servedPlayer\(/, /gear\.add\(servedByCommand\(/, /getRefId\(\)/, /isWerewolf\(\)/,
    /getBaseDisposition\(\)/, /AiSetting::Fight, MWMechanics::AiSetting::Flee, MWMechanics::AiSetting::Alarm/,
    /getFriendlyHits\(\)/, /getAttacked\(\)/, /isAlarmed\(\)/, /alarmedAboutPlayers\(ptr\)/, /running\.mType/,
    /running\.mTargetPlayer/, /running\.mTarget\)/, /running\.mWithPlayer/, /running\.mChasesPlayer/])
    srcMatch(body, field, `the stamp leaves out ${field.source}`);
  // The Lua side of the same list: a field added there has to be added to the stamp too.
  const lua = readFileSync(ACTORS, 'utf8');
  srcMatch(lua, /'ActorEquip',\s+withAddr\(\{ cellKey = cellKey, epoch = epoch, slots = slots, ww = ww, serves = serves, byCommand = byCommand \}, obj\)\)/); // OT3-3566
  srcMatch(lua, /local AI_SETTINGS = \{ 'fight', 'flee', 'alarm' \}/);
  srcMatch(lua, /return \{ fh = [^\n]*, att = m\.att == true,\n\s+al = m\.al == true or #alp > 0, alp = alp \}/);
  srcMatch(lua, /return \{ t = [^\n]*\n\s+tr = [^\n]*\n\s+tp = [^\n]*,\n\s+w = st\.with == true or nil,[^\n]*\n\s+ch = type\(st\.chases\) == 'number' and st\.chases or nil \}/); // w: finding 1233, ch: finding 1752
  srcMatch(lua, /local fp = dyn\.hp\.c \.\. '\/' \.\. dyn\.mp\.c \.\. '\/' \.\. dyn\.ft\.c/);
});

// Finding 618: one call answers for the whole pose. Each value must be the one the single property gave.
test('finding 618: mp.streamBody returns what the single properties return, in the order actors.lua reads', src, () => {
  const cpp = readFileSync(BINDINGS, 'utf8');
  const at = cpp.indexOf('api["streamBody"]');
  assert.ok(at > 0, 'mp.streamBody is missing');
  const body = cpp.slice(at, cpp.indexOf('\n        };', at));
  // walk: getWalkSpeed, but for a person in the water the walk of the water (finding 1972, puppetpace.test.ts).
  srcMatch(body, /float walk = cls\.getWalkSpeed\(ptr\);/, 'the walk speed');
  srcMatch(body, /return \{ number, where, gridX, gridY, ptr\.getCellRef\(\)\.getCount\(\), pos\.pos\[0\], pos\.pos\[1\], pos\.pos\[2\],\s+angles\.z\(\), angles\.x\(\), walk, cls\.getCurrentSpeed\(ptr\), stats\.isDead\(\),\s+static_cast<int>\(stats\.getDrawState\(\)\), stats\.getAttackingOrSpell\(\), attackKindOf\(stats\), bars, gear,\s+mind, stride \};/);
  srcMatch(body, /ptr\.isInCell\(\) && ptr\.getCell\(\) != &[^\n]*getDraftCell\(\)/);
  const lua = readFileSync(ACTORS, 'utf8');
  srcMatch(lua, /local ok, num, place, gx, gy, count, x, y, z, yaw, pitch, walk, speed, dead, stance, using, kind, bars, gear, mind, stride\n\s+= pcall\(mp\.streamBody, obj\)/);
});

// Finding 712: the same stamp for the client's object poll. That the poll says the same with it as
// without it is the Lua runner's (wasm-build/lua-tests/cellpoll.lua, on a model of this binding).
test('finding 712: mp.cellWatch covers every field the object poll reads', src, () => {
  const cpp = readFileSync(BINDINGS, 'utf8');
  const at = cpp.indexOf('api["cellWatch"]');
  assert.ok(at > 0, 'mp.cellWatch is missing');
  const body = cpp.slice(at, cpp.indexOf('\n        };', at));
  for (const field of [/State_Loaded\)\s+return sol::nullopt/, /isDeleted\(\)/, /id\.mContentFile/, /id\.mIndex/, /isEnabled\(\)/, /isLocked\(\)/,
    /getLockLevel\(\)/, /getTrap\(\)/, /REC_DOOR/, /REC_CONT/])
    srcMatch(body, field, `the stamp leaves out ${field.source}`);
  // What the poll reads off an object: a read added there has to be added to the stamp too.
  const lua = readFileSync(join(ACTORS, '..', 'objects.lua'), 'utf8');
  const from = lua.indexOf("guard.step('objects.enablePoll'");
  const poll = lua.slice(from, lua.indexOf('\n    end)\n', from)).replace(/--[^\n]*/g, '');
  const reads = new Set([...poll.matchAll(/obj[:.](\w+)|types\.(\w+\.\w+)\(obj|objects\.(\w+)[(,] ?obj/g)].map((m) => m[1] ?? m[2] ?? m[3]));
  assert.deepEqual([...reads].sort(), ['Door.isTeleport', 'Lockable.getLockLevel', 'Lockable.isLocked', 'Player.objectIsInstance',
    'doorOpens', 'enabled', 'id', 'isShutToOthers', 'isValid', 'trapPoll']); // the doors' swing is the peer's, which reads every cell
  // Finding 524: asked as a door swings, and answered from the lock and the trap, which the stamp has.
  const shut = lua.slice(lua.indexOf('function objects.isShutToOthers(obj)'));
  srcMatch(shut.slice(0, shut.indexOf('\nend\n')), /isLocked|getTrapSpell|getLockLevel/);
});

// OT3-3591: and for the topics. That the page says the same with it is wasm-build/lua-tests/lumps.lua's.
test('OT3-3591: mp.topicStamp covers what diffTopics looks for', src, () => {
  const cpp = readFileSync(BINDINGS, 'utf8');
  const at = cpp.indexOf('api["topicStamp"]');
  assert.ok(at > 0, 'mp.topicStamp is missing');
  const body = cpp.slice(at, cpp.indexOf('\n        };', at));
  for (const field of [/getKnownTopicCount\(\)/, /getJournal\(\)->getTopics\(\)/, /std::hash<ESM::RefId>\{\}\(id\)/, /stamp\.add\(topic\.size\(\)\)/, /topic\[topic\.size\(\) - 1\]\.mInfoId/])
    srcMatch(body, field, `the stamp leaves out ${field.source}`);
  // The topics are only ever added to: their number tells of every new one.
  const dialogue = readFileSync(join(MWMP, '..', 'mwdialogue', 'dialoguemanagerimp.cpp'), 'utf8');
  assert.ok(!/mKnownTopics\.erase/.test(dialogue), 'a topic can be unlearned: the number of topics no longer tells of a new one');
});

// OT3-3590: the same stamp for what the player carries. That the page says the same with it as without it is the Lua runner's
// (wasm-build/lua-tests/packcost.lua, on a model of this binding).
test('OT3-3590: mp.packWatch covers every field the looks at the pack read', src, () => {
  const cpp = readFileSync(BINDINGS, 'utf8');
  const at = cpp.indexOf('api["packWatch"]');
  assert.ok(at > 0, 'mp.packWatch is missing');
  const body = cpp.slice(at, cpp.indexOf('\n        };', at));
  const always = body.slice(0, body.indexOf('if (!states)'));
  for (const field of [/id\.mContentFile/, /id\.mIndex/, /getRefId\(\)/, /getCount\(\)/])
    srcMatch(always, field, `the stamp leaves out ${field.source}`);
  for (const field of [/ref\.getCharge\(\)/, /getChargeIntRemainder\(\)/, /getEnchantmentCharge\(\)/, /getSoul\(\)/])
    srcMatch(body.slice(always.length), field, `the stamp with states leaves out ${field.source}`);
  // What types.Item.itemData knows of a thing: a property added there has to be added to the stamp too.
  srcMatch(readFileSync(join(MWMP, '..', 'mwlua', 'itemdata.cpp'), 'utf8'), /properties = \{ "condition", "enchantmentCharge", "soul" \};/);
  // What the two looks read off a stack.
  const lua = readFileSync(join(ACTORS, '..', 'identity.lua'), 'utf8').replace(/--[^\n]*/g, '');
  const reads = (from: string, to: string): string[] => {
    const start = lua.indexOf(from);
    assert.ok(start > 0, `${from} is missing`);
    return [...new Set([...lua.slice(start, lua.indexOf(to, start)).matchAll(/(?:item|\bd)\.(\w+)/g)].map((m) => m[1]!))].sort();
  };
  assert.deepEqual(reads('function identity.packLook(seen)', '\nend\n'), ['condition', 'count', 'enchantmentCharge', 'recordId', 'soul']);
  assert.deepEqual(reads("step('identity.inventory'", '\n    end)\n'), ['count', 'recordId']);
});
