// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 525): A SUMMON TURNED ON ITS SUMMONER'S FRIEND. A friend's stray blow with an
// enchanted blade on the summoner is vetoed as a blow, but its on-strike enchantment runs the
// engine's onHit, and the summoner's body on the sim peer remembered the friend as the one it
// fights (CreatureStats hit-attempt actor). That memory never went stale, because a body that a
// monster had ever struck held a Combat package for good, so every creature summoned later came
// up already fighting the friend (Actors::engageCombat, an ally's hit-attempt actor), 20 minutes
// after the blow. mwmp/playersides.hpp is the rule: the bodies of two players' sides fight only
// while the server's PvpPairs lets the one hurt the other. It is compiled here with the host c++;
// the wiring checks pin every place the peer starts, joins, remembers or continues a fight.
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
const MECH = join(APP, 'mwmechanics');
const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp');
const CXX = process.env.CXX || 'c++';
const haveTree = existsSync(join(MECH, 'actors.cpp'));
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = haveTree ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !haveTree ? srcOpts : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const read = (...p: string[]) => readFileSync(join(...p), 'utf8');
/** The body of the first function whose definition starts with `head` (4-space indented). */
const fnOf = (src: string, head: string): string => {
  const at = src.indexOf(head);
  assert.ok(at >= 0, `missing: ${head}`);
  const end = src.indexOf('\n    }\n', at);
  assert.ok(end > at, `no end of: ${head}`);
  return src.slice(at, end);
};

const DRIVER = `
#include "playersides.hpp"
#include <cstdio>
#include <map>
#include <vector>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)

// Bodies are ints here. 1 and 2 are the avatars of players 101 and 102, 3 of player 103.
static std::map<int, int> avatars{ { 1, 101 }, { 2, 102 }, { 3, 103 } };
static std::map<int, std::vector<int>> masters;
static int side(int body)
{
    return MWMP::playerSideOf(
        body, [](int b) { const auto it = avatars.find(b); return it == avatars.end() ? 0 : it->second; },
        [](int b) { const auto it = masters.find(b); return it == masters.end() ? std::vector<int>{} : it->second; });
}
static MWMP::PvpPairTable pairs;
static bool may(int actor, int target)
{
    const int a = side(actor), t = side(target);
    return MWMP::playerSidesMayFight(a, t, pairs.allowed(a, t));
}

int main()
{
    masters[10] = { 1 }; // player 101's summon
    masters[11] = { 1 }; // 101's hired companion
    masters[12] = { 11 }; // the companion's own summon
    masters[20] = { 2 }; // 102's summon
    masters[30] = { 40 }; // an NPC following another NPC
    masters[31] = { 40, 1 }; // follows an NPC in its record, and 101 now
    masters[50] = { 51 };
    masters[51] = { 50 }; // two NPCs following each other
    // Finding 1615: whose fight makes a blow of player 101's at somebody no assault.
    CHECK(MWMP::fightExcusesBlow(101, 101, true, false)); // he had gone for 101
    CHECK(MWMP::fightExcusesBlow(101, 102, true, true)); // for a friend in 101's party
    CHECK(!MWMP::fightExcusesBlow(101, 103, true, false)); // for a stranger: he is not free to beat up
    CHECK(MWMP::fightExcusesBlow(101, 0, true, false)); // for somebody of the world, as in the original
    CHECK(!MWMP::fightExcusesBlow(101, 0, false, false)); // he fights off a rat
    // Finding 1866: player 101 has paid the fine; with whom does the witness stop fighting?
    CHECK(MWMP::fineEndsFight(101, 101, false, 0)); // 101's companion or summons
    CHECK(MWMP::fineEndsFight(101, 102, true, 0)); // a friend of the party who had come to help, and owes nothing
    CHECK(!MWMP::fineEndsFight(101, 102, true, 40)); // the friend has a crime of their own to pay for
    CHECK(!MWMP::fineEndsFight(101, 103, false, 0)); // a stranger's fight is a stranger's
    CHECK(!MWMP::fineEndsFight(101, 0, false, 0)); // and one with somebody of the world goes on

    // Whose side a body is on.
    CHECK(side(1) == 101);
    CHECK(side(10) == 101);
    CHECK(side(11) == 101);
    CHECK(side(12) == 101);
    CHECK(side(20) == 102);
    CHECK(side(31) == 101);
    CHECK(side(30) == 0);
    CHECK(side(40) == 0);
    CHECK(side(50) == 0); // ends

    // Nobody told us of a duel: no player's side fights another's, body or follower, either way.
    for (const int a : { 1, 10, 11, 12 })
        for (const int b : { 2, 20, 3 })
        {
            CHECK(!may(a, b));
            CHECK(!may(b, a));
        }
    // The world is fought as ever, and it fights back.
    for (const int a : { 1, 10, 11, 12, 20 })
    {
        CHECK(may(a, 40));
        CHECK(may(40, a));
    }
    CHECK(may(30, 40));
    // Inside one side vanilla decides (the 4th blow of the leader turns a follower on it).
    CHECK(may(10, 1));
    CHECK(may(11, 10));

    // A duel of 101 and 102: their followers join, a bystander's do not.
    pairs.set({ { 102, { 101 } }, { 101, { 102 } } });
    CHECK(may(10, 2));
    CHECK(may(10, 20));
    CHECK(may(20, 1));
    CHECK(!may(10, 3));
    CHECK(!may(3, 10));
    // One way only (a victim under a shield): the table is {victim: attackers}.
    pairs.set({ { 102, { 101 } } });
    CHECK(may(10, 2));
    CHECK(!may(20, 1));
    // The duel is over, or they partied up: the next table no longer lists the pair.
    pairs.set({});
    CHECK(!may(10, 2));
    CHECK(!may(20, 1));

    // Command ran out: no master any more, so it is the world's creature again.
    masters.erase(20);
    CHECK(side(20) == 0);
    CHECK(may(20, 1));
    CHECK(may(10, 20));

    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('finding 525: two players\' sides fight only while the pair is allowed; the world is fought as ever', opts, () => {
  assert.ok(existsSync(join(MWMP, 'playersides.hpp')), 'mwmp/playersides.hpp: the rule');
  const dir = tmpDir('playersides-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', '-I', MWMP, join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 525: whose side a body is on, from the registry, the summoner and the follow packages (peer only)', srcOpts, () => {
  const src = read(MECH, 'actorutil.cpp');
  srcMatch(src, /#include "\.\.\/mwmp\/playersides\.hpp"/);
  const side = fnOf(src, 'int playerSide(const MWWorld::Ptr& actor)');
  srcMatch(side, /if \(!MWMP::isSimPeer\(\)/, 'clients and single player: nobody has a side, all vanilla');
  srcMatch(side, /MWMP::playerSideOf\(/);
  srcMatch(side, /MWMP::avatarPlayer\(/);
  const masters = fnOf(src, 'std::vector<MWWorld::Ptr> mastersOf(const MWWorld::Ptr& actor)');
  srcMatch(masters, /MWMP::summonerOf\(/, 'a summon is its summoner\'s, whatever its packages say');
  srcMatch(masters, /sideWithTarget\(\)/, 'follow, escort and Command');
  srcMatch(masters, /isInCombat\(target\)/, 'a follower fighting its own leader has left its side');
  const may = fnOf(src, 'bool playerSidesMayFight(const MWWorld::Ptr& actor, const MWWorld::Ptr& target)');
  srcMatch(may, /MWMP::playerSidesMayFight\(/);
  srcMatch(may, /MWMP::pvpPairAllowed\(/);
});

test('finding 525: no fight starts between two sides, and an avatar never holds a Combat package', srcOpts, () => {
  const fn = fnOf(read(MECH, 'mechanicsmanagerimp.cpp'), 'void MechanicsManager::startCombat(');
  const guard = fn.search(/if \(MWMP::isAvatar\(ptr\.getCellRef\(\)\.getRefNum\(\)\) \|\| !playerSidesMayFight\(ptr, target\)\)\s*return;/);
  assert.ok(guard > 0, 'startCombat refuses an avatar as the fighter, and a barred side');
  assert.ok(guard < fn.indexOf('.stack(MWMechanics::AiCombat(target), ptr)'), 'before the package');
  // The followers of a struck avatar still come to its aid (the loop after the avatar's own call).
  const hit = fnOf(read(MECH, 'mechanicsmanagerimp.cpp'), 'bool MechanicsManager::actorAttacked(');
  srcMatch(hit, /follower != attacker && !isPlayerOrAvatar\(follower\)\)\s*startCombat\(follower, attacker, &attackerAllies\);/);
});

test('finding 525: an actor on a player\'s side never engages a barred one, whatever an ally remembers', srcOpts, () => {
  const src = read(MECH, 'actors.cpp');
  const call = src.indexOf('engageCombat(actor.getPtr(), other, cachedAllies,');
  assert.ok(call > 0);
  srcMatch(src.slice(src.lastIndexOf('for (const Actor& otherActor : mActors)', call), call),
    /if \(actorOnSide && !playerSidesMayFight\(actor\.getPtr\(\), other\)\)\s*continue;/);
  srcMatch(src.slice(0, call), /const bool actorOnSide = playerSide\(actor\.getPtr\(\)\) > 0;/, 'once per actor, not per pair');
  // The avatar's own memory: dropped with the pair, and a duel opponent's kept only while blows fall.
  const mem = src.slice(src.indexOf('The avatar\'s side of the player\'s two clears'), src.indexOf('OT3-698: an actor far from every player body'));
  srcMatch(mem, /!playerSidesMayFight\(actor\.getPtr\(\), foe\)/);
  srcMatch(mem, /MWMP::lastAvatarAttacker\(foeNum, MWMP::kPlayerBlowMemorySec\)/);
});

test('finding 525: a running fight stops when the pair is no longer allowed', srcOpts, () => {
  const fn = fnOf(read(MECH, 'aisequence.cpp'), 'void AiSequence::execute(');
  srcMatch(fn, /const bool barred = !target\.isEmpty\(\) && !playerSidesMayFight\(actor, target\);\s*if \(target\.isEmpty\(\) \|\| barred\)\s*\{\s*it = erase\(it\);/);
});

for (const cls of ['npc', 'creature']) {
  test(`finding 525: ${cls}.cpp onHit: a barred blow, spell or enchantment is not remembered by either body`, srcOpts, () => {
    const src = read(APP, 'mwclass', `${cls}.cpp`);
    const fn = fnOf(src, `void ${cls === 'npc' ? 'Npc' : 'Creature'}::onHit(`);
    srcMatch(fn, /&& MWMechanics::playerSidesMayFight\(ptr, attacker\)\)\s*stats\.setHitAttemptActor\(attacker/);
    srcMatch(fn, /&& MWMechanics::playerSidesMayFight\(attacker, ptr\)\)\s*statsAttacker\.setHitAttemptActor\(ptr/);
  });
}

test('finding 525: a duel of two party members is a fight for their followers too', srcOpts, () => {
  const fn = fnOf(read(MECH, 'combat.cpp'), 'bool friendlyHit(');
  srcMatch(fn, /if \(by == MWMP::FriendlyBy::Party && playerSidesMayFight\(target, attacker\)\)\s*return false;/);
});

test('finding 525: the peer\'s engine gets the pair table the Lua has', srcOpts, () => {
  const pc = read(MWMP, 'puppets.cpp');
  srcMatch(pc, /void setPvpPairs\(/);
  srcMatch(pc, /bool pvpPairAllowed\(int attacker, int victim\)/);
  const b = read(MWMP, 'luabindings.cpp');
  srcMatch(b, /api\["setPvpPairs"\]/);
  srcMatch(b, /api\["sidesMayFight"\]/);
  const av = read(LUA, 'avatars.lua');
  const fn = av.slice(av.indexOf('function M.applyPvpPairs(data)'), av.indexOf('\nend\n', av.indexOf('function M.applyPvpPairs(data)')));
  srcMatch(fn, /if mp\.setPvpPairs then pcall\(mp\.setPvpPairs, may\) end/);
  srcNoMatch(fn, /setPvpPairs, data/, 'the parsed table, not the wire body');
});
