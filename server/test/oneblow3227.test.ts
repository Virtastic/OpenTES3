// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3227 (finding 2507): the blow that opens a private fight and kills lands on the private copy itself. The copy was
// told of the assault as it stood up (mp.forkFirstBlow), so the engine does not count the same blow a second time.
// The way there (combat.lua, companion.lua) is the Lua runner's: run.lua OT3-3227.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const opts = existsSync(APP) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string): string => readFileSync(join(APP, p), 'utf8');

/** What onHit does about the assault: from its first line to where the two remember each other. */
function head(file: string, cls: string): string {
  const src = read(file);
  const fn = src.indexOf(`void ${cls}::onHit(`);
  const from = src.indexOf('CreatureStats& stats = getCreatureStats(ptr);', fn);
  const to = src.indexOf('// Attacker and target store each other', from);
  assert.ok(fn > 0 && from > fn && to > from, file);
  return src.slice(src.indexOf('\n', from), to);
}

test('OT3-3227: a blow the copy was told of is no second assault, and the next one is a blow like any other', opts, (t) => {
  const pup = read('mwmp/puppets.cpp');
  const from = pup.indexOf('    void noteBlowCounted('), to = pup.indexOf('    namespace\n', from);
  assert.ok(from > 0 && to > from, 'puppets.cpp keeps no counted blows');
  if (spawnSync(CXX, ['--version']).status !== 0) { t.diagnostic(`no host C++ compiler (${CXX}): not run`); return; }
  const one = (name: string, file: string, cls: string): string => `
static bool ${name}(const MWWorld::Ptr& ptr, const MWWorld::Ptr& attacker, MWMechanics::DamageSourceType sourceType)
{
    Stats& stats = *ptr.s;
${head(file, cls)}
    return setOnPcHitMe;
}
`;
  const dir = tmpDir('oneblow-');
  writeFileSync(join(dir, 'd.cpp'), `
#include <algorithm>
#include <cstddef>
#include <cstdio>
#include <utility>
#include <vector>
namespace ESM { struct RefNum { int i = 0; bool isSet() const { return i != 0; } bool operator==(const RefNum& o) const { return i == o.i; } }; }
static int assaults = 0;
namespace MWWorld { struct Ptr; }
struct Seq { bool in = false; bool isInCombat(const MWWorld::Ptr&) const { return in; } };
struct Stats { Seq seq; bool attacked = false; bool dead = false; Seq& getAiSequence() { return seq; } void setAttacked(bool v) { attacked = v; } bool isDead() const { return dead; } };
struct Cls { bool isActor() const { return true; } };
struct Cell { ESM::RefNum r; ESM::RefNum getRefNum() const { return r; } };
namespace MWWorld { struct Ptr { int id = 0; Stats* s = nullptr; bool isEmpty() const { return id == 0; } Cls getClass() const { return {}; } Cell getCellRef() const { return { { id } }; } }; }
namespace MWMechanics { enum class DamageSourceType { Melee, Ranged }; static bool friendlyHit(const MWWorld::Ptr&, const MWWorld::Ptr&, bool) { return false; } static void noteSummonBlow(const MWWorld::Ptr&, const MWWorld::Ptr&) {} }
struct Mech { bool actorAttacked(const MWWorld::Ptr&, const MWWorld::Ptr&) { ++assaults; return true; } };
namespace MWBase { struct Environment { Mech m; static Environment& get() { static Environment e; return e; } Mech* getMechanicsManager() { return &m; } }; }
namespace MWMP
{
static constexpr std::size_t sMaxForkAssaults = 4;
static std::vector<std::pair<ESM::RefNum, ESM::RefNum>>& countedBlows() { static std::vector<std::pair<ESM::RefNum, ESM::RefNum>> v; return v; }
${pup.slice(from, to)}
}
${one('npc', 'mwclass/npc.cpp', 'Npc')}
${one('creature', 'mwclass/creature.cpp', 'Creature')}
int main()
{
    int bad = 0;
    auto check = [&](bool ok, int line) { if (!ok) { ++bad; std::printf("line %d\\n", line); } };
    using T = MWMechanics::DamageSourceType;
    for (auto* onHit : { &npc, &creature })
    {
        Stats a, b; // both do not fight back (Fight 0 and an OnPCHitMe script): every blow would be an assault
        const MWWorld::Ptr copy{ 7, &a }, other{ 8, &b }, player{ 1, nullptr }, friendOf{ 2, nullptr };
        assaults = 0;
        MWMP::noteBlowCounted({ 7 }, { 1 });
        check(onHit(copy, friendOf, T::Melee) && assaults == 1, __LINE__); // somebody else's
        check(onHit(other, player, T::Melee) && assaults == 2, __LINE__); // on somebody else
        check(!onHit(copy, player, T::Melee) && assaults == 2 && !b.dead, __LINE__); // the one
        check(onHit(copy, player, T::Melee) && assaults == 3, __LINE__); // the next
        check(onHit(copy, player, T::Ranged) && assaults == 4, __LINE__);
        check(onHit(copy, {}, T::Melee) && assaults == 4, __LINE__); // nobody's
        for (int i = 10; i < 30; ++i) MWMP::noteBlowCounted({ i }, { 1 });
        check(MWMP::countedBlows().size() == 4, __LINE__);
        MWMP::countedBlows().clear();
    }
    return bad;
}
`);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-o', join(dir, 'd'), join(dir, 'd.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr?.slice(0, 2000));
  const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout?.slice(0, 1000));
});

test('OT3-3227: only the simulator counts blows, the very one, and the murder is still told of', opts, () => {
  // Noted in the breath before that blow's onHit: another swing of the same player cannot come between and take its place.
  srcMatch(read('mwlua/types/actor.cpp'), /counted = options\.get_or\("counted", false\)\][\s\S]{0,600}if \(counted && !attackerPtr\.isEmpty\(\) && MWMP::isSimPeer\(\)\)\s*MWMP::noteBlowCounted\([^;]*\);\s*self\.ptr\(\)\.getClass\(\)\.onHit\(/);
  const npc = read('mwclass/npc.cpp');
  const hit = npc.slice(npc.indexOf('void Npc::onHit('));
  srcMatch(hit, /if \(!wasDead && getCreatureStats\(ptr\)\.isDead\(\)\)[\s\S]{0,500}actorKilled\(ptr, attacker\);/);
});
