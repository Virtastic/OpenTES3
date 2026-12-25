// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 018): A FRIEND'S STRAY BLOW ON YOUR COMPANION. Vanilla forgives a follower its
// leader's first three blows (MWMechanics::friendlyHit); with friends, the other members of the
// leader's party fight beside it too, and one stray swing of theirs was an assault (a crime, the
// companion and its allies fighting the friend) and, on a unique content actor, a fork whose copy
// then died for the whole party. Now a party member's blow is a friendly hit, never counted on the
// follower: the leader's grace stays the leader's (a friend can never make it turn on its leader).
// Finding 525: nor on the friend, however many blows land (it used to turn on the friend's own 4th).
// mwmp/friendlyfire.hpp is the rule, compiled here with the host c++; the wiring checks pin
// combat.cpp, CreatureStats, the registry and the binding.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const APP = join(ROOT, 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const HDR = join(MWMP, 'friendlyfire.hpp');
const COMBAT = join(APP, 'mwmechanics', 'combat.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = existsSync(COMBAT) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(COMBAT)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "friendlyfire.hpp"
#include <cstdio>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
using MWMP::FriendlyBy;
int main()
{
    // The leader's own blow: vanilla's own counter, whatever the parties.
    CHECK(MWMP::friendlyBy(true, 0, {}) == FriendlyBy::Leader);
    CHECK(MWMP::friendlyBy(true, 7, { 9 }) == FriendlyBy::Leader);
    // A member of the leader's party (party 7) strikes the leader's companion.
    CHECK(MWMP::friendlyBy(false, 7, { 7 }) == FriendlyBy::Party);
    CHECK(MWMP::friendlyBy(false, 7, { 9, 7 }) == FriendlyBy::Party);
    // Another party, no party, or nobody leads it: vanilla's assault.
    CHECK(MWMP::friendlyBy(false, 7, { 9 }) == FriendlyBy::None);
    CHECK(MWMP::friendlyBy(false, 0, { 0 }) == FriendlyBy::None);
    CHECK(MWMP::friendlyBy(false, 7, {}) == FriendlyBy::None);
    CHECK(MWMP::friendlyBy(false, -1, { -1 }) == FriendlyBy::None);
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('finding 018: a blow of a member of the leader\'s party is a friendly hit; anyone else\'s is not', opts, () => {
  assert.ok(existsSync(HDR), 'mwmp/friendlyfire.hpp: the rule');
  const dir = tmpDir('friendlyfire-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', '-I', MWMP, join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr);
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 018, 525: friendlyHit never counts a party member\'s blows; the leader\'s own 4th still turns it', srcOpts, () => {
  const src = readFileSync(COMBAT, 'utf8');
  srcMatch(src, /#include "\.\.\/mwmp\/friendlyfire\.hpp"/);
  const at = src.indexOf('bool friendlyHit(const MWWorld::Ptr& attacker, const MWWorld::Ptr& target, bool complain)');
  assert.ok(at > 0);
  const fn = src.slice(at, src.indexOf('\n    }\n', at));
  srcMatch(fn, /if \(!isPlayerOrAvatar\(attacker\)\)\s*return false;/, 'still players and avatars only');
  // The leaders: the other avatars the target sides with, by their party.
  srcMatch(fn, /getActorsSidingWith\(target, sidesWith\)/);
  srcMatch(fn, /MWMP::partyOfPlayer\(attackerPlayer\)/);
  srcMatch(fn, /ally == attacker \? 0 : MWMP::avatarPlayer\(ally\.getCellRef\(\)\.getRefNum\(\)\)/);
  srcMatch(fn, /MWMP::friendlyBy\(leads, attackerParty, leaderParties\)/);
  srcMatch(fn, /if \(by == MWMP::FriendlyBy::None\)\s*return false;/);
  // The leader keeps vanilla's counter and its 4th blow; a party member's blows turn nothing.
  srcMatch(fn, /if \(by == MWMP::FriendlyBy::Leader\)\s*\{\s*statsTarget\.friendlyHit\(\);\s*if \(statsTarget\.getFriendlyHits\(\) >= 4\)\s*return false;\s*\}/);
  srcNoMatch(fn, /friendlyHitBy/, 'no count of a friend\'s blows');
});

test('finding 018: the peer learns the parties', srcOpts, () => {
  const pc = readFileSync(join(MWMP, 'puppets.cpp'), 'utf8');
  srcMatch(pc, /void setPlayerParties\(std::map<int, int> parties\)/);
  srcMatch(pc, /int partyOfPlayer\(int playerId\)/);
  const b = readFileSync(join(MWMP, 'luabindings.cpp'), 'utf8');
  const fn = b.slice(b.indexOf('api["setPlayerParties"]'), b.indexOf('api["partyLevel"]'));
  assert.ok(fn.length > 0, 'the binding exists');
  srcMatch(fn, /if \(player > 0 && party > 0\)\s*parties\[player\] = party;/);
  srcMatch(fn, /setPlayerParties\(std::move\(parties\)\);/);
});

// OT3-1063 (finding 022): A FRIEND'S COMPANION IS NO WITNESS AGAINST YOU. Vanilla's followers never
// report their leader's crimes; on the peer the companions of the criminal's party members were
// witnesses like anyone (a bounty, the companion turning on the friend). The exemption is the
// friendly-hit rule, and it is the witness test's only: startCombat's allies stay the criminal's own.
test('finding 022: followers of the criminal\'s party report none of its crimes', srcOpts, () => {
  const src = readFileSync(join(APP, 'mwmechanics', 'mechanicsmanagerimp.cpp'), 'utf8');
  srcMatch(src, /#include "\.\.\/mwmp\/friendlyfire\.hpp"/);
  const h = src.slice(src.indexOf('void addPartyFollowers('), src.indexOf('namespace MWMechanics'));
  assert.ok(h.length > 0, 'the helper exists, before MWMechanics');
  srcMatch(h, /MWMP::partyOfPlayer\(criminalPlayer\)/);
  srcMatch(h, /if \(party <= 0\)\s*return;/);
  srcMatch(h, /hasPackage\(\s*MWMechanics::AiPackageTypeId::Follow\)/, 'followers only, as vanilla');
  srcMatch(h, /ally == criminal \? 0 : playerOfBody\(ally\)/);
  srcMatch(h, /MWMP::friendlyBy\(false, party, leaderParties\) == MWMP::FriendlyBy::Party/);
  for (const name of ['bool MechanicsManager::commitCrime(', 'bool MechanicsManager::reportCrime(']) {
    const at = src.indexOf(name);
    assert.ok(at > 0, name);
    const fn = src.slice(at, src.indexOf('\n    }\n', at));
    srcMatch(fn, /std::set<MWWorld::Ptr> notWitnesses = playerFollowers;\s*addPartyFollowers\(player, neighbors, notWitnesses\);/, name);
    srcNoMatch(fn, /canReportCrime\([a-z]+, victim, playerFollowers/, `${name}: every witness test uses notWitnesses`);
    srcNoMatch(fn, /startCombat\([^;]*notWitnesses/, `${name}: never the combat allies`);
  }
});

// Finding 1526: the same companions beside a sneaking friend put the sneak sign out, and Sneak never trained: the player's
// own followers are passed over as observers, a party member's were not.
test('finding 1526: a party member\'s companion does not put the sneak sign out', srcOpts, () => {
  const src = readFileSync(join(APP, 'mwmechanics', 'actors.cpp'), 'utf8');
  const at = src.indexOf('void Actors::updateSneaking(');
  const fn = src.slice(at, src.indexOf('\n    }\n', at));
  srcMatch(fn, /getActorsSidingWith\(player, sidingActors\);\s*addPartyFollowersOf\(player, observers, sidingActors\);/);
  assert.ok(fn.indexOf('addPartyFollowersOf(') < fn.indexOf('sidingActors.find(observer)'), 'before the observers are asked');
  srcMatch(readFileSync(join(APP, 'mwmechanics', 'mechanicsmanagerimp.cpp'), 'utf8'), /void addPartyFollowersOf\([^)]*\)\s*\{\s*addPartyFollowers\(player, neighbors, out\);/);
});

// OT3-1063 (finding 022, the client half): a theft or a pickpocket is judged on the thief's own client
// (commitCrime with getPlayer()), where a party member's companion is a copy following that friend's
// PUPPET. The same exemption needs whose body each is there: our own player (localPlayer, from the
// session), a player puppet (playerOfPuppet, puppet.lua passes its playerId), an avatar on the peer.
test('finding 022: on a client, a party member\'s companion is no witness to the theft', srcOpts, () => {
  const src = readFileSync(join(APP, 'mwmechanics', 'mechanicsmanagerimp.cpp'), 'utf8');
  const h = src.slice(src.indexOf('int playerOfBody('), src.indexOf('namespace MWMechanics'));
  assert.ok(h.length > 0 && h.indexOf('int playerOfBody(') < h.indexOf('void addPartyFollowers('), 'the resolver precedes the helper');
  srcMatch(h, /if \(body == MWMechanics::getPlayer\(\)\)\s*return MWMP::localPlayer\(\);/);
  srcMatch(h, /if \(const int avatar = MWMP::avatarPlayer\(ref\)\)\s*return avatar;\s*return MWMP::playerOfPuppet\(ref\);/);
  srcMatch(h, /const int criminalPlayer = playerOfBody\(criminal\);/, 'the criminal: getPlayer() on a client');
  const pc = readFileSync(join(APP, 'mwmp', 'puppets.cpp'), 'utf8');
  srcMatch(pc, /void setPlayerPuppet\(ESM::RefNum ref, bool on, int playerId\)/);
  srcMatch(pc, /playerPuppets\(\)\[ref\] = playerId > 0 \? playerId : 0;/);
  srcMatch(pc, /int playerOfPuppet\(ESM::RefNum ref\)/);
  srcMatch(pc, /void setLocalPlayer\(int playerId\)/);
  const ph = readFileSync(join(APP, 'mwmp', 'puppets.hpp'), 'utf8');
  srcMatch(ph, /void setPlayerPuppet\(ESM::RefNum ref, bool on, int playerId = 0\);/);
  srcMatch(ph, /int playerOfPuppet\(ESM::RefNum ref\);/);
  srcMatch(ph, /int localPlayer\(\);/);
  const lb = readFileSync(join(APP, 'mwmp', 'luabindings.cpp'), 'utf8');
  srcMatch(lb, /api\["setPlayerPuppet"\] = \[\]\(const sol::object& obj, bool on, sol::optional<int> playerId\)/);
  srcMatch(lb, /setPlayerPuppet\(obj\.as<MWLua::Object>\(\)\.id\(\), on, playerId\.value_or\(0\)\);/);
  srcMatch(lb, /api\["setLocalPlayer"\] = \[\]\(int playerId\) \{ setLocalPlayer\(playerId\); \};/);
});
