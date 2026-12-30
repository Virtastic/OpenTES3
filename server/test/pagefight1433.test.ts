// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 1433 (docs/sp-with-friends/1433-the-page-picks-a-fight-nobody-ends.md): the page's own aggression
// check ran on its copies of the simulator's actors. A copy runs no AI, so the fight it picked never ended:
// Remasa Othril (Fight 90, calm toward this character on the simulator) and Dhaunayne Aundae answered "in
// combat" to a talk the server had granted, for as long as the page stood in the cell.
// Finding 1434: and the page never heard which actors its character has calmed, so they kept them from resting.
// mwmp/pagefight.hpp is compiled with the host c++; the wiring checks pin who asks it.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ENG = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const src = existsSync(ENG) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(ENG) ? src : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "clanlair.hpp"
#include "pagefight.hpp"
#include <cstdio>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    using MWMP::judgesOwnFights;
    CHECK(!judgesOwnFights(true, true)); // the page's copy of the simulator's actor
    // client, puppet, simulated, creating, openingRoom
    CHECK(judgesOwnFights(true, false, false, false, false)); // nobody simulates (the simulator away): the page runs them
    CHECK(judgesOwnFights(false, false)); // single player; the simulator's own actors
    CHECK(judgesOwnFights(false, true));
    // Finding 1901: the first moment in a cell, before the mark: the simulator decides there as well.
    CHECK(!judgesOwnFights(true, false, true, false, false));
    CHECK(judgesOwnFights(true, false, true, true, false)); // a character in the making: its page runs the opening
    CHECK(judgesOwnFights(true, false, true, false, true)); // the two rooms nobody simulates
    CHECK(judgesOwnFights(false, false, true, false, false));

    // Finding 1789: whose blows are only a picture. client, puppet, self, creating, openingRoom
    using MWMP::onlyShown;
    CHECK(onlyShown(true, true, false, false, false)); // a copy
    CHECK(onlyShown(true, false, false, false, false)); // the simulator away, or the first moment in a cell
    CHECK(!onlyShown(true, false, true, false, false)); // our own player
    CHECK(!onlyShown(true, false, false, true, false)); // a character in the making
    CHECK(!onlyShown(true, false, false, false, true));
    CHECK(!onlyShown(false, false, false, false, false)); // single player; the simulator's own actors

    MWMP::OwnFights<int> own;
    own.note(7);
    own.note(8);
    CHECK(own.take(7)); // it becomes a copy: the fight it had picked goes
    CHECK(!own.take(7)); // once
    own.forget(8); // the simulator said this fight since: it is real
    CHECK(!own.take(8));
    own.note(9);
    own.clear();
    CHECK(!own.take(9));

    // Marara (va_vampmarara 40), Fight 90, spares a vampire on the simulator (finding 980). The vampire's own page picked the
    // fight 0.6 s into their talk, companion.lua claimed it as the talk's outcome, and the server laid it on the shared Marara.
    const auto aundae = [](std::string_view spell) { return spell == "vampire aundae specials"; };
    const auto mortal = [](std::string_view) { return false; };
    const auto picksAFight = [](bool client, bool copy, auto&& body) {
        return judgesOwnFights(client, copy) && !MWMP::vampireSpares("mararaScript", body); // Actors::update, then isAggressive
    };
    CHECK(!picksAFight(true, true, aundae)); // her copy
    CHECK(!picksAFight(true, false, aundae)); // a page that runs her itself (finding 1434: its player counts)
    CHECK(!picksAFight(true, true, mortal)); // a copy never does: the simulator says it when she attacks a mortal
    CHECK(picksAFight(false, false, mortal)); // as in the original
    return failed == 0 ? 0 : 1;
}
`;
test('finding 1433: a copy picks no fight, and one picked before it was a copy goes when it becomes one', opts, () => {
  const dir = tmpDir('pagefight-');
  try {
    writeFileSync(join(dir, 'd.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', `-I${join(ENG, 'mwmp')}`, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('finding 1433: the engine asks the rule before every aggression check, and marks and drops the page\'s own fights', src, () => {
  const read = (p: string) => readFileSync(join(ENG, p), 'utf8');
  const actors = read('mwmechanics/actors.cpp');
  srcMatch(actors, /const bool judges = MWMP::judgesItsFights\(actor\.getPtr\(\)\);\s*for \(const Actor& otherActor : mActors\)\s*\{\s*if \(!judges\)\s*break;/);
  srcMatch(read('mwmp/puppets.cpp'), /bool judgesItsFights\(const MWWorld::Ptr& actor\)\s*\{\s*(?:\/\/[^\n]*\n\s*)*return !isClient\(\) \|\| !\(peerRulesBody\(\) \? isHurtElsewhere\(actor\) : isPuppet\(actor\.getCellRef\(\)\.getRefNum\(\)\)\);/); // findings 1901, 2139
  const mech = read('mwmechanics/mechanicsmanagerimp.cpp');
  srcMatch(mech, /MWMP::noteOwnFight\(ptr\.getCellRef\(\)\.getRefNum\(\)\);\s*stats\.getAiSequence\(\)\.stack\(MWMechanics::AiCombat\(target\), ptr\);/);
  srcMatch(read('mwlua/localscripts.cpp'), /MWMP::forgetOwnFight\(ptr\.getCellRef\(\)\.getRefNum\(\)\);\s*ai\.stack\(MWMechanics::AiCombat\(target\.ptr\(\)\), ptr, cancelOther\);/);
  const lua = read('mwmp/luabindings.cpp');
  srcMatch(lua, /const bool picked = on && becomesCopy\(id\);\s*setPuppet\(id, on\);/);
  srcMatch(lua, /api\["endFightWithUs"\][\s\S]{0,900}?getTypeId\(\) == MWMechanics::AiPackageTypeId::Combat && package->targetIs\(player\);/); // a friend's fight stays
  srcMatch(lua, /api\["fightSaid"\]/);
});

test('finding 1434: on the page the character\'s own calms and clan count for the player, as on the simulator for their body', src, () => {
  const read = (p: string) => readFileSync(join(ENG, p), 'utf8');
  const cc = read('mwmechanics/combat.cpp');
  srcMatch(cc, /const bool ownPage = MWMP::isClient\(\) && target == getPlayer\(\);/);
  srcMatch(cc, /avatar \|\| ownPage \? target/);
  srcMatch(cc, /if \(ownPage \|\| \(target != getPlayer\(\) && MWMP::isAvatar\(target\.getCellRef\(\)\.getRefNum\(\)\)\)\)/);
  // kept on the page, whose player is no avatar, and since finding 3860 on the simulator before the body is registered too
  srcMatch(read('mwmp/puppets.cpp'), /void setAvatarCalms\([^)]*\)\s*\{(?:\s*\/\/[^\n]*)*\s*if \(calms\.empty\(\)\)\s*calmsOfAvatars\(\)\.erase\(avatar\);\s*else\s*calmsOfAvatars\(\)\[avatar\] = std::move\(calms\);/);
});

test('finding 1789: every blow, shot and spell of an actor asks the rule, also with the simulator away', src, () => {
  const read = (p: string) => readFileSync(join(ENG, p), 'utf8');
  const cc = read('mwmechanics/character.cpp');
  srcMatch(cc, /const bool copy = MWMP::isOnlyShown\(mPtr\);/);
  srcMatch(cc, /if \(!MWMP::isOnlyShown\(mPtr\)\)[^\n]*\s*world->castSpell\(mPtr\);/);
  // a cast a script or a line of talk asked for stays real, unless the caster is a copy (then the simulator makes it)
  srcMatch(cc, /if \(mCanCast && \(mCastingScriptedSpell \? !MWMP::isPuppet\(mPtr\.getCellRef\(\)\.getRefNum\(\)\) : !copy\)\)\s*MWBase::Environment::get\(\)\.getWorld\(\)->castSpell\(mPtr, mCastingScriptedSpell\);/);
  srcMatch(cc, /if \(mCanCast\s*&& \(mCastingScriptedSpell \? !MWMP::isPuppet\(mPtr\.getCellRef\(\)\.getRefNum\(\)\)\s*: !MWMP::isOnlyShown\(mPtr\)\)\)\s*world->castSpell\(mPtr,/);
  // four hits, one shot, three casts: whoever adds a ninth must ask as well
  assert.equal(cc.match(/world->castSpell\(|getWorld\(\)->castSpell\(|charClass\.hit\(|mAnimation->releaseArrow\(/g)?.length, 8);
  srcMatch(read('mwmp/puppets.cpp'), /bool isOnlyShown\(const MWWorld::Ptr& actor\)[\s\S]{0,300}?if \(puppet \|\| !isClient\(\)\)\s*return puppet;/);
});
