// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (findings 960-979): WHO HARMS WHOM, one table. In a fight with friends and strangers around,
// a blow, a shot or a spell harms exactly the bodies the two players agreed to: a stranger never
// harms somebody who did not agree to it, and friends do not hurt each other by accident. ROWS below is the
// table; every layer that decides is asked the same rows:
//   engine  mwmp/playersides.hpp, compiled here with the host c++: whom a swing or a shot can meet, and
//           whether a harmful effect lands
//   server  core/combat.ts with the real pvp plugin: every kind of spell cast at another player
//   scripts the sim peer's Lua, one row per way to act (played in wasm-build/lua-tests/run.lua)
// plus wiring checks that pin where the engine asks.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Combat } from '../src/core/combat';
import type { Player, Roster } from '../src/core/players';
import { pvp } from '../src/plugins/builtin/pvp';
import { OwnPairs } from '../src/core/pvp-pairs';
import { log, recentLogs } from '../src/log';
import type { PluginApi } from '../src/plugins/api';

const ROOT = join(import.meta.dirname, '..', '..');
const APP = join(ROOT, 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const haveTree = existsSync(join(APP, 'mwmechanics', 'actors.cpp'));
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = haveTree ? {} : { skip: 'openmw/ is not part of the server image' };
const cxxOpts = !haveTree ? srcOpts : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};
const read = (...p: string[]) => readFileSync(join(APP, ...p), 'utf8');
const fnOf = (src: string, head: string): string => {
  const at = src.indexOf(head);
  assert.ok(at >= 0, `missing: ${head}`);
  const end = src.indexOf('\n    }\n', at);
  assert.ok(end > at, `no end of: ${head}`);
  return src.slice(at, end);
};

// The cast. I am player 1; 2 is a friend (my party), 3 a stranger, 4 my opponent in an accepted duel.
// A summon and a companion are on their player's side; the rest are the world's.
type Who = 'me' | 'mySummon' | 'myCompanion' | 'friend' | 'friendSummon' | 'friendCompanion'
  | 'stranger' | 'strangerSummon' | 'strangerCompanion' | 'rival' | 'rivalSummon' | 'rivalCompanion'
  | 'npc' | 'guard' | 'merchant' | 'questNpc' | 'questEnemy' | 'trap';
const PLAYER: Partial<Record<Who, number>> = { me: 1, friend: 2, stranger: 3, rival: 4 };
const OWNER: Partial<Record<Who, Who>> = {
  mySummon: 'me', myCompanion: 'me', friendSummon: 'friend', friendCompanion: 'friend',
  strangerSummon: 'stranger', strangerCompanion: 'stranger', rivalSummon: 'rival', rivalCompanion: 'rival',
};
const WHO: Who[] = ['me', 'mySummon', 'myCompanion', 'friend', 'friendSummon', 'friendCompanion', 'stranger', 'strangerSummon',
  'strangerCompanion', 'rival', 'rivalSummon', 'rivalCompanion', 'npc', 'guard', 'merchant', 'questNpc', 'questEnemy', 'trap'];
const sideOf = (w: Who): number => PLAYER[w] ?? (OWNER[w] ? PLAYER[OWNER[w]!]! : 0);

// THE RULE, one line per pair of sides: may harm pass between them? Inside a side, and between a side and
// the world, vanilla decides ("yes" here). DUELS lists who agreed.
const DUELS: [number, number][] = [[1, 4]];
const agreed = (a: number, b: number) => DUELS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
const mayHarm = (a: Who, t: Who): boolean => {
  const sa = sideOf(a), st = sideOf(t);
  return sa === 0 || st === 0 || sa === st || agreed(sa, st);
};
const ROWS = WHO.flatMap((attacker) => WHO.filter((t) => t !== 'trap').map((target) => ({ attacker, target, harm: mayHarm(attacker, target) })));
// A companion is of one of two kinds: somebody unique, whom a stranger may fight in a copy of their own, or a
// hireling, a pack animal or a commanded creature, of whom there is no copy. My party never fights either.
const PARTY: Record<number, number> = { 1: 7, 2: 7 };
const sameParty = (a: Who, t: Who): boolean => PARTY[sideOf(a)] !== undefined && PARTY[sideOf(a)] === PARTY[sideOf(t)];
// Finding 972. The people everybody shares, who live in peace until somebody starts a fight with them.
const PEACEFUL: Who[] = ['npc', 'guard', 'merchant', 'questNpc'];
const isCreatureOf = (w: Who): boolean => OWNER[w] !== undefined;
const BLOWS = ROWS.flatMap((r) => (r.target.endsWith('Companion') ? [true, false] : [false]).map((copy) => ({ ...r, copy })));

function driver(): string {
  const idx = (w: Who) => WHO.indexOf(w) + 1;
  return `
#include "playersides.hpp"
#include <cstdio>
#include <map>
#include <vector>
static std::map<int, int> players{ ${WHO.filter((w) => PLAYER[w]).map((w) => `{ ${idx(w)}, ${PLAYER[w]} }`).join(', ')} };
static std::map<int, std::vector<int>> masters{ ${WHO.filter((w) => OWNER[w]).map((w) => `{ ${idx(w)}, { ${idx(OWNER[w]!)} } }`).join(', ')} };
static int side(int body)
{
    return MWMP::playerSideOf(
        body, [](int b) { const auto it = players.find(b); return it == players.end() ? 0 : it->second; },
        [](int b) { const auto it = masters.find(b); return it == masters.end() ? std::vector<int>{} : it->second; });
}
struct Row { int attacker, target; bool canBecomeCopy, sameParty, attackerIsPlayer, targetPeaceful; };
static const Row rows[] = {
${BLOWS.map((r) => `    { ${idx(r.attacker)}, ${idx(r.target)}, ${r.copy}, ${sameParty(r.attacker, r.target)}, ${PLAYER[r.attacker] !== undefined}, ${PEACEFUL.includes(r.target)} },`).join('\n')}
};
int main()
{
    MWMP::PvpPairTable pairs;
    pairs.set({ ${DUELS.map(([a, b]) => `{ ${a}, { ${b} } }, { ${b}, { ${a} } }`).join(', ')} });
    for (const Row& r : rows)
    {
        const int a = side(r.attacker), t = side(r.target);
        const bool may = MWMP::playerSidesMayFight(a, t, pairs.allowed(a, t));
        std::printf("%d %d %d %d %d %d %d %d\\n", may ? 1 : 0, MWMP::strikePassesBy(may, r.canBecomeCopy, r.sameParty) ? 1 : 0,
            MWMP::strayMagicSpares(a, r.attackerIsPlayer, t, r.targetPeaceful, false) ? 1 : 0,
            MWMP::strayMagicSpares(a, r.attackerIsPlayer, t, r.targetPeaceful, true) ? 1 : 0,
            MWMP::magicRefused(may, true, false, r.sameParty) ? 1 : 0, MWMP::magicRefused(may, false, true, r.sameParty) ? 1 : 0,
            MWMP::creatureForks(a, r.attackerIsPlayer, t, r.targetPeaceful) ? 1 : 0, MWMP::creatureForks(a, r.attackerIsPlayer, t, false) ? 1 : 0);
    }
}
`;
}

test('the matrix is the whole one: every attacker against every target', () => {
  assert.equal(ROWS.length, WHO.length * (WHO.length - 1));
  const refused = ROWS.filter((r) => !r.harm).length;
  // 4 players with 3 bodies each: 6 pairs of sides, one of them a duel; 5 x 9 x 2 directions.
  assert.equal(refused, 90);
});

test('engine: whom a swing or a shot can meet, and whether harm lands, for every pair', cxxOpts, () => {
  const dir = tmpDir('friendlymatrix-');
  try {
    writeFileSync(join(dir, 'main.cpp'), driver());
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', '-I', join(APP, 'mwmp'), join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 1500));
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0);
    const got = run.stdout.trim().split('\n').map((l) => l.split(' ').map(Number));
    assert.equal(got.length, BLOWS.length);
    BLOWS.forEach((r, i) => {
      assert.equal(got[i]![0] === 1, r.harm, `${r.attacker} -> ${r.target}: harm lands`);
      // A body that can neither be harmed nor become a private copy is not there for the blow: it goes on to
      // whoever stands behind. A stranger's quest companion is met: its copy may be fought (forkrule.lua decides).
      // Finding 971: a friend's is not, nor is a hireling: that blow is refused, and it is lost to the enemy.
      const passes = !r.harm && (!r.copy || sameParty(r.attacker, r.target));
      assert.equal(got[i]![1] === 1, passes, `${r.attacker} -> ${r.target}${r.copy ? ' (unique)' : ''}: a blow passes by`);
      // Finding 972: an area spell of a player's creature spares the peaceful people it is not fighting. The world's
      // own (an enemy mage, a trap) and a player's (who gets a private fight for it) are as ever.
      const stray = isCreatureOf(r.attacker) && PEACEFUL.includes(r.target);
      assert.equal(got[i]![2] === 1, stray, `${r.attacker} -> ${r.target}: a stray area spell does nothing`);
      assert.equal(got[i]![3], 0, `${r.attacker} -> ${r.target}: whoever fights us is hit`);
      assert.equal(got[i]![4] === 1, !r.harm, `${r.attacker} -> ${r.target}: a harmful effect is refused`);
      // Finding 974: Dispel and Levitate, which the game does not call harmful: a friend's lands, a stranger's does not.
      assert.equal(got[i]![5] === 1, !r.harm && !sameParty(r.attacker, r.target), `${r.attacker} -> ${r.target}: a Dispel is refused`);
      // Finding 1616: what a player's creature does to a peaceful person who fights them is the player's own fight.
      assert.equal(got[i]![6] === 1, stray, `${r.attacker} -> ${r.target}: a private fight for its master`);
      assert.equal(got[i]![7], 0, `${r.attacker} -> ${r.target}: nobody who would not fork for the player does for a creature of theirs`);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 961: the sim peer asks before a player\'s swing, arrow or thrown weapon picks its victim', srcOpts, () => {
  const util = fnOf(read('mwmechanics', 'actorutil.cpp'), 'bool strikePassesBy(const MWWorld::Ptr& attacker, const MWWorld::Ptr& target)');
  srcMatch(util, /if \(!MWMP::isSimPeer\(\)/, 'clients and single player: vanilla');
  srcMatch(util, /const bool copy = !MWMP::isAvatar\(body\) && !MWMP::summonerOf\(body\)\.isSet\(\) && forksForStriker\(target\);/);
  srcMatch(util, /MWMP::strikePassesBy\(false, copy, sameParty\(attacker, target\)\);/);
  const contact = fnOf(read('mwmechanics', 'combat.cpp'), 'std::pair<MWWorld::Ptr, osg::Vec3f> getHitContact(');
  const skip = contact.search(/if \(whyNot && strikePassesBy\(actor, target\)\)/);
  assert.ok(skip > 0 && skip < contact.indexOf('MWMP::meleeContactBetter('), 'before the nearest body is chosen');
  const pm = read('mwworld', 'projectilemanager.cpp');
  for (const head of ['void ProjectileManager::moveProjectiles(', 'void ProjectileManager::moveMagicBolts('])
    srcMatch(fnOf(pm, head), /projectile->setPassedBy\(\s*passedBy\(caster, projectile->getSimulationPosition\(\)/, head);
  srcMatch(read('mwphysics', 'projectile.cpp'), /std::find\(mPassedBy\.begin\(\), mPassedBy\.end\(\), target\) != mPassedBy\.end\(\)\)\s*return false;/);
});

test('finding 961: a body a shot passes by does not hide the one behind it in the same step', srcOpts, () => {
  const src = read('mwphysics', 'projectileconvexcallback.cpp');
  const base = src.indexOf('ClosestConvexResultCallback::addSingleResult(result');
  const valid = src.indexOf('isValidTarget(hitObject)');
  assert.ok(valid > 0 && valid < base, 'asked before the base class takes its distance as the closest hit');
});

test('finding 962: no harmful effect passes between two sides that may not fight, whatever carried it', srcOpts, () => {
  // The one gate every effect goes through once: a strike's enchantment and its blast, a summon's or a
  // companion's area spell, a reflected spell, a spell relayed from the caster's own game.
  const src = read('mwmechanics', 'spelleffects.cpp');
  const fn = fnOf(src, 'MWMechanics::MagicApplicationResult::Type applyProtections(');
  srcMatch(fn, /const bool takesAway\s*= effect\.mEffectId == ESM::MagicEffect::Dispel \|\| effect\.mEffectId == ESM::MagicEffect::Levitate;/, 'finding 974: as combat.ts FRIENDS_ONLY');
  const gate = fn.search(/if \(target != caster && !caster\.isEmpty\(\) && MWMechanics::magicRefused\(caster, target, isHarmful, takesAway\)\)\s*return MWMechanics::MagicApplicationResult::Type::REMOVED;/);
  srcMatch(fnOf(read('mwmechanics', 'actorutil.cpp'), 'bool magicRefused('),
    /MWMP::magicRefused\(playerSidesMayFight\(caster, target\), harmful, takesAway, sameParty\(caster, target\)\)/);
  assert.ok(gate > 0, 'refused');
  assert.ok(gate < fn.indexOf('Type::REFLECTED'), 'before a Reflect could send it back at its caster');
  assert.ok(gate < fn.indexOf('absorbSpell('), 'before Spell Absorption makes magicka of it');
  assert.ok(gate < fn.indexOf('.onHit(target'), 'before anybody is struck (a stagger, a cry, a fight, a crime)');
});

test('finding 972: the area spell of a summon or companion asks before it lands on somebody peaceful', srcOpts, () => {
  const fn = fnOf(read('mwmechanics', 'spelleffects.cpp'), 'MWMechanics::MagicApplicationResult::Type applyProtections(');
  const gate = fn.search(/if \(target != caster && isHarmful && MWMechanics::strayMagicSpares\(caster, target\)\)\s*return MWMechanics::MagicApplicationResult::Type::REMOVED;/);
  assert.ok(gate > 0 && gate < fn.indexOf('.onHit(target') && gate < fn.indexOf('Type::REFLECTED'), 'before a hit, a crime or a Reflect');
  const util = fnOf(read('mwmechanics', 'actorutil.cpp'), 'bool strayMagicSpares(const MWWorld::Ptr& caster, const MWWorld::Ptr& target)');
  srcMatch(util, /if \(!MWMP::isSimPeer\(\)/, 'clients and single player: vanilla');
  srcMatch(util, /victim\.placed && !victim\.dead && victim\.fight < MWMP::kHostileFight/);
  srcMatch(util, /fightsSide\(caster, target, side\)/);
  const fights = read('mwmechanics', 'actorutil.cpp').split('bool fightsSide(')[1]!.slice(0, 700);
  srcMatch(fights, /isInCombat\(target\)/, 'it fights them');
  srcMatch(fights, /getCombatTargets\(foes\)/, 'or they fight somebody of ours');
});

test('finding 1617: an elemental shield or a Reflect of a player does not burn the peaceful person everybody shares', srcOpts, () => {
  const util = fnOf(read('mwmechanics', 'actorutil.cpp'), 'bool backfireForks(const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim)');
  srcMatch(util, /!MWMP::isSimPeer\(\)/, 'clients and single player: vanilla');
  srcMatch(util, /!forksForStriker\(attacker\)/, 'only where a blow of the player would open a private fight: a copy, a bandit and a creature burn');
  srcMatch(util, /MWMP::creatureForks\(side, false, playerSide\(attacker\), true\)/, 'not between two players\' sides');
  const shields = fnOf(read('mwmechanics', 'combat.cpp'), 'void applyElementalShields(');
  assert.ok(shields.indexOf('backfireForks(attacker, victim)') > shields.indexOf('if (!magnitude)'), 'only with a shield up');
  assert.ok(shields.indexOf('backfireForks(attacker, victim)') < shields.indexOf('health.setCurrent('), 'before it burns');
  srcMatch(read('mwmechanics', 'activespells.cpp'), /if \(!backfireForks\(caster, ptr\)\)[^\n]*\n\s*caster\.getClass\(\)\.getCreatureStats\(caster\)\.getActiveSpells\(\)\.addSpell\(\*reflected\);/);
});

test('finding 1615: a blow at somebody who was fighting already is no assault, and their death a murder only if they saw a crime', srcOpts, () => {
  const src = read('mwmp', 'luabindings.cpp');
  const fn = src.slice(src.indexOf('api["forkFirstBlow"]'), src.indexOf('api["forkFirstBlow"]') + 4500);
  srcMatch(fn, /const bool crime = !fought && /, 'no assault');
  srcMatch(fn, /const int sawCrime = fought \? witnessCrimeId\(original\.as<MWLua::Object>\(\)\.id\(\), aRef\) : -1;/, 'what the original saw');
  srcMatch(fn, /if \(fought \? sawCrime != -1\s*: mechanics->canCommitCrimeAgainst\(v, a\)\)\s*noteForkAssault\(vRef, aRef\);/, 'vanilla actorKilled');
  // Finding 1867: the copy knows it too, so the paid fine ends its fight.
  srcMatch(fn, /if \(sawCrime != -1\)\s*\{[^}]*noteWitnessCrime\(vRef, aRef, sawCrime, 0, 0\);\s*addAvatarGrudge\(vRef, aRef, avatarGrudge\(original\.as<MWLua::Object>\(\)\.id\(\), aRef\)\);\s*\}/, 'finding 1867: the copy');
  srcMatch(fn, /bool setOnPcHitMe = !\(byCreature\.is<bool>\(\) && byCreature\.as<bool>\(\)\);/, 'a creature of the player is not the player (1616)');
  srcMatch(fn, /const bool peaceful = !fought && /, 'they fight on');
  // Finding 1868: a theft is judged on the thief's page: the simulator files it as a crime seen, but only when that page says it was one.
  const told = src.slice(src.indexOf('api["noteCrimeFight"]'), src.indexOf('api["noteCrimeFight"]') + 1100);
  srcMatch(told, /if \(!seen\.value_or\(false\)\)\s*return;[^}]*noteCrimeOffender\(id, avatar\.id\(\)\);\s*noteWitnessCrime\(witness\.id\(\), avatar\.id\(\), id, 0, 0\);/, 'finding 1868: a theft seen');
  // What the request says is the engine's own rule, the package half of canCommitCrimeAgainst: a guard on the way to arrest them too.
  const at = src.indexOf('api["foughtAlready"]'), ask = src.slice(at, at + 2200);
  srcMatch(ask, /if \(seq\.isPursuing\(by\)\)\s*return true;/, 'on the way to arrest them');
  srcMatch(ask, /if \(arrestPromptPending\(by\.getCellRef\(\)\.getRefNum\(\), ptr\.getCellRef\(\)\.getRefNum\(\)\)\)\s*return true;/, 'and in the seconds after he reached them (OT3-1083)');
  srcMatch(ask, /return MWMechanics::foughtBySideOf\(ptr, by\);/, 'a fight, but not a stranger\'s');
  srcMatch(fnOf(read('mwmechanics', 'actorutil.cpp'), 'bool foughtBySideOf(const MWWorld::Ptr& target, const MWWorld::Ptr& attacker)'),
    /MWMP::fightExcusesBlow\(side, playerSide\(foe\), foe\.getClass\(\)\.isNpc\(\), sameParty\(attacker, foe\)\)/, 'playersides.hpp decides');
  // Finding 1862: and the engine's own question about the shared body: the guards who fought somebody wanted could be killed by
  // any stranger for free.
  const crime = fnOf(read('mwmechanics', 'mechanicsmanagerimp.cpp'), 'bool MechanicsManager::canCommitCrimeAgainst(');
  srcMatch(crime, /const bool engaged = MWMP::isAvatar\(attacker\.getCellRef\(\)\.getRefNum\(\)\) \? foughtBySideOf\(target, attacker\)\s*: seq\.isEngagedWithActor\(\);/,
    'a player: by the same rule; pages and single player: vanilla');
  srcMatch(crime, /&& !engaged\s*&& !seq\.isPursuing\(attacker\)/, 'the same two');
});

test('finding 1616: a harmful spell of a player\'s creature at somebody peaceful who fights them waits for the private fight', srcOpts, () => {
  const util = fnOf(read('mwmechanics', 'actorutil.cpp'), 'int creatureForksFor(const MWWorld::Ptr& caster, const MWWorld::Ptr& target)');
  srcMatch(util, /!MWMP::isSimPeer\(\)/, 'clients and single player: vanilla');
  srcMatch(util, /!forksForStriker\(target\)/, 'only where a blow of the player would open one');
  srcMatch(util, /MWMP::creatureForks\(side, false, playerSide\(target\), true\) && fightsSide\(caster, target, side\)/, 'a bystander stays spared (finding 972)');
  const inflict = fnOf(read('mwmechanics', 'spellcasting.cpp'), 'void CastSpell::inflict(');
  const gate = inflict.indexOf('creatureForksFor(mCaster, target)');
  assert.ok(gate > inflict.indexOf('explodeSpell(effects, target, range)'), 'the blast still reaches the others');
  assert.ok(gate > 0 && gate < inflict.indexOf('getActiveSpells().addSpell(params)'), 'before it lands');
  srcMatch(inflict, /ESM::MagicEffect::Harmful/, 'a heal lands');
  srcMatch(inflict, /HeldStrike held\{ [^}]*\{\}, exploded \|\| !mStrike, true \};/, 'a struck enchantment waits for its blow, a spell and a blast ask themselves');
  srcMatch(inflict, /MWMP::recordHeldStrike\(MWMP::avatarOfPlayer\(player\), std::move\(held\)\);\s*return;/);
});

test('finding 973: harm that was allowed when it landed ends with the permission, also when its caster has left', srcOpts, () => {
  const src = read('mwmechanics', 'spelleffects.cpp');
  const apply = fnOf(src, 'MagicApplicationResult applyMagicEffect(');
  const gate = apply.search(/else if \(shouldRemoveEffect\(target, effect\) \|\| harmOutlivedItsFight\(target, spellParams, effect\)\)\s*\{\s*onMagicEffectRemoved\(target, spellParams, effect\);/);
  assert.ok(gate > 0, 'asked at every tick, and what it did to the stats is given back');
  assert.ok(gate < apply.indexOf('applied |= applyActorMagicEffect('), 'before this tick hurts');
  const over = fnOf(src, 'bool harmOutlivedItsFight(');
  srcMatch(over, /if \(!MWMP::isSimPeer\(\)/, 'clients and single player: vanilla');
  srcMatch(over, /Flag_Applied/, 'what is still landing is the gate of finding 962');
  srcMatch(over, /Flag_Temporary/, 'a disease or a curse is not a blow');
  srcMatch(over, /ESM::MagicEffect::Harmful/, 'a heal stays');
  srcMatch(over, /MWMP::avatarPlayerOnce\(spellParams\.getCaster\(\)\)/, 'a caster who logged out');
});

test('finding 966: the blast of an enchanted strike goes the way of its blow, for whoever stands in it', srcOpts, () => {
  const cast = read('mwmechanics', 'spellcasting.cpp');
  const blast = fnOf(cast, 'void CastSpell::explodeSpell(');
  srcMatch(blast, /if \(mStrike && strikeWaits\(mCaster, applyPair\.first\)\)\s*\{\s*holdStrike\(applyPair\.first, effectsToApply, true\);\s*continue;\s*\}\s*inflict\(/,
    'a peaceful bystander is not wounded for everybody');
  const strike = fnOf(cast, 'bool CastSpell::cast(const MWWorld::Ptr& item, bool launchProjectile)');
  srcMatch(strike, /mStrike = type == ESM::Enchantment::WhenStrikes;/);
  const held = /if \(mStrike && strikeWaits\(mCaster, mTarget\)\)\s*\{([\s\S]*?)return true;\s*\}/.exec(strike)?.[1] ?? '';
  srcMatch(held, /explodeSpell\(enchantment->mEffects, mTarget, ESM::RT_Touch\);\s*explodeSpell\(enchantment->mEffects, mTarget, ESM::RT_Target\);/,
    'a held strike still has its blast');
  srcMatch(read('mwmp', 'luabindings.cpp'), /e\["splash"\] = s\.mSplash;/);
  const lua = (f: string) => readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', f), 'utf8');
  srcMatch(lua('avatars.lua'), /pcall\(land, id, s\.victim, s\.item, s\.indexes, s\.splash, s\.indirect\)/);
});

// The sim peer's scripts judge what the engine's rule leaves to them. One row per way to act; the behaviour is in
// wasm-build/lua-tests/run.lua under the finding named, this pins that the place asked is still there.
const LUA = (f: string) => readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', f), 'utf8');
const SCRIPT_GATES: { way: string; finding: number; file: string; asks: RegExp }[] = [
  { way: 'a blow at a player: damage, fatigue, knockdown', finding: 960, file: 'avatar.lua',
    asks: /if not pvp\.allows\(attack\.attacker\) then sayVeto\('pvp pair not listed', attack\); return false end/ },
  { way: 'an effect on a player: a heal or a buff stays, harm goes', finding: 960, file: 'avatar.lua',
    asks: /not pvp\.allows\(sp\.caster\) and pvp\.harms\(sp\) then drop/ },
  { way: 'a blow at a companion or a commanded creature', finding: 963, file: 'companion.lua',
    asks: /if attack\.attacker and mayFight and mayFight\(attack\.attacker, self\.object\) == false then[\s\S]{0,200}?return false/ },
  { way: 'a harmful spell or a Dispel at a companion or a summon', finding: 965, file: 'combat.lua',
    asks: /if others and \(combat\.effectHarms\(e\) or \(string\.lower\(tostring\(e\.id\)\) == 'dispel'/ },
  { way: 'Command, Frenzy, Calm, Demoralize, Rally at a companion or a summon', finding: 964, file: 'combat.lua',
    asks: /if combat\.anothers\(victim, attackerId\) and \(id == 'commandcreature' or id == 'frenzycreature'/ },
  { way: 'the blast of an enchanted strike on a peaceful bystander', finding: 966, file: 'combat.lua',
    asks: /if splash then hitOrFork\(victim, data\); return end/ },
  { way: 'a spell at a story character', finding: 967, file: 'combat.lua',
    asks: /if not story\.open and not combat\.storyMayHurt\(victim, data\.attackerId\) then/ },
  { way: 'my own stray blow at my companion', finding: 968, file: 'companion.lua',
    asks: /info\.friendlyHits = true, countFriendly\(hand, by == 'leader' or info\.party\)/ },
  { way: 'a duel between two worlds', finding: 970, file: 'global.lua',
    asks: /if #keys > 0 and av\.pvpAble\[string\.format\('%\.0f', id\)\] then keys\[#keys \+ 1\] = 'pvp' end/ },
];
test('scripts: every way to act on somebody asks the rule, and the Lua runner plays it', srcOpts, () => {
  const runner = join(ROOT, 'wasm-build', 'lua-tests', 'run.lua');
  const run = existsSync(runner) ? readFileSync(runner, 'utf8') : undefined;
  for (const g of SCRIPT_GATES) {
    srcMatch(LUA(g.file), g.asks, `${g.way} (${g.file})`);
    if (run !== undefined) assert.ok(new RegExp(`check\\(['"](finding )?${g.finding}:`).test(run), `${g.way}: finding ${g.finding} in run.lua`);
  }
  // Nobody starts a fight, whoever asks for it, between two sides that may not have one.
  srcMatch(read('mwmechanics', 'mechanicsmanagerimp.cpp'),
    /if \(MWMP::isAvatar\(ptr\.getCellRef\(\)\.getRefNum\(\)\) \|\| !playerSidesMayFight\(ptr, target\)\)\s*return;/);
});

// ------------------------------------------------------------------ spells cast at another player
// Cast by hand at somebody, each of the game's effects is one of these. `flag`: the game's data calls it
// harmful. WHO may be reached: 'agreed' = only somebody I may harm; 'friend' = my party too (it takes something
// from them, or moves them about, though nothing calls it harmful); 'anyone' = help; 'nobody' = no player ever.
type Reach = 'agreed' | 'friend' | 'anyone' | 'nobody';
const SPELLS: { effect: string; index: number; flag: boolean; reach: Reach }[] = [
  ...([['Burden', 7], ['FireDamage', 14], ['ShockDamage', 15], ['FrostDamage', 16], ['DrainAttribute', 17], ['DrainHealth', 18],
    ['DrainMagicka', 19], ['DrainFatigue', 20], ['DrainSkill', 21], ['DamageAttribute', 22], ['DamageHealth', 23], ['DamageMagicka', 24],
    ['DamageFatigue', 25], ['DamageSkill', 26], ['Poison', 27], ['WeaknessToFire', 28], ['WeaknessToFrost', 29], ['WeaknessToShock', 30],
    ['WeaknessToMagicka', 31], ['WeaknessToCommonDisease', 32], ['WeaknessToBlightDisease', 33], ['WeaknessToCorprusDisease', 34],
    ['WeaknessToPoison', 35], ['WeaknessToNormalWeapons', 36], ['DisintegrateWeapon', 37], ['DisintegrateArmor', 38], ['Paralyze', 45],
    ['Silence', 46], ['Blind', 47], ['Sound', 48], ['AbsorbAttribute', 85], ['AbsorbHealth', 86], ['AbsorbMagicka', 87],
    ['AbsorbFatigue', 88], ['AbsorbSkill', 89], ['TurnUndead', 101]] as [string, number][])
    .map(([effect, index]) => ({ effect, index, flag: true, reach: 'agreed' as const })),
  ...([['Levitate', 10], ['Dispel', 57]] as [string, number][]).map(([effect, index]) => ({ effect, index, flag: false, reach: 'friend' as const })),
  ...([['WaterBreathing', 0], ['SwiftSwim', 1], ['WaterWalking', 2], ['Shield', 3], ['FireShield', 4], ['LightningShield', 5], ['FrostShield', 6],
    ['Feather', 8], ['Jump', 9], ['SlowFall', 11], ['Invisibility', 39], ['Chameleon', 40], ['Light', 41], ['Sanctuary', 42], ['NightEye', 43],
    ['Charm', 44], ['SpellAbsorption', 67], ['Reflect', 68], ['CureCommonDisease', 69], ['CureBlightDisease', 70], ['CureCorprusDisease', 71],
    ['CurePoison', 72], ['CureParalyzation', 73], ['RestoreAttribute', 74], ['RestoreHealth', 75], ['RestoreMagicka', 76], ['RestoreFatigue', 77],
    ['RestoreSkill', 78], ['FortifyAttribute', 79], ['FortifyHealth', 80], ['FortifyMagicka', 81], ['FortifyFatigue', 82], ['FortifySkill', 83],
    ['FortifyMaximumMagicka', 84], ['ResistFire', 90], ['ResistFrost', 91], ['ResistShock', 92], ['ResistMagicka', 93], ['ResistCommonDisease', 94],
    ['ResistBlightDisease', 95], ['ResistCorprusDisease', 96], ['ResistPoison', 97], ['ResistNormalWeapons', 98], ['ResistParalysis', 99],
    ['RemoveCurse', 100], ['FortifyAttack', 117]] as [string, number][]).map(([effect, index]) => ({ effect, index, flag: false, reach: 'anyone' as const })),
  { effect: 'Soultrap', index: 58, flag: true, reach: 'nobody' },
  ...([['Lock', 12], ['Open', 13], ['CalmHumanoid', 49], ['CalmCreature', 50], ['FrenzyHumanoid', 51], ['FrenzyCreature', 52], ['DemoralizeHumanoid', 53],
    ['DemoralizeCreature', 54], ['RallyHumanoid', 55], ['RallyCreature', 56], ['Telekinesis', 59], ['Mark', 60], ['Recall', 61], ['DivineIntervention', 62],
    ['AlmsiviIntervention', 63], ['CommandCreature', 118], ['CommandHumanoid', 119]] as [string, number][])
    .map(([effect, index]) => ({ effect, index, flag: false, reach: 'nobody' as const })),
];
const reaches = (reach: Reach, t: Who): boolean =>
  reach === 'anyone' || (reach === 'friend' && t === 'friend') || (reach !== 'nobody' && mayHarm('me', t));

type Sent = { name: string; body: Record<string, unknown> };
/** One cast of mine at `t` on a fresh server: did it go out to them? pvp off and duels on, as we run it. */
function castReaches(t: Who, record: number[], claim: { id: string; beneficial: boolean }, indexes?: number[],
  at: { cell?: string; unknown?: boolean } = {}): boolean {
  const cast = (w: Who): Player => {
    const sent: Sent[] = [];
    return { id: PLAYER[w], name: w, accountKey: w, charId: w, inWorld: true, cellKey: w === 'me' ? '0,0' : at.cell ?? '0,0',
      peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent } } as unknown as Player;
  };
  const me = cast('me'), them = cast(t);
  const roster = { get: (id: number) => [me, them].find((p) => p.id === id), inWorld: () => [me, them], interest: { near: () => {} } } as unknown as Roster;
  const party = (id: number) => (id === PLAYER.me || id === PLAYER.friend ? 7 : undefined);
  const api = { config: { rules: { pvp: false, duels: true, pvpZone: 'all', safeCells: [] } }, log: () => {}, partyIdOf: party,
    pvpConsent: (a: number, v: number) => (agreed(a, v) ? 'duel' : undefined), cellOfPlayer: () => '0,0', levelOfPlayer: () => 20 } as unknown as PluginApi;
  const combat = new Combat({
    roster, maxHitDamage: 1000, worldPeer: () => undefined, holderOf: () => undefined, epochOf: () => 1, knowsSource: () => (at.unknown ? false : 'spell' as const),
    allowPlayerHit: (a, v, name) => pvp.onPlayerHit!(api, { id: a.id, name: a.name } as never, v, name) !== false,
    effectsOf: () => record, sameParty: (a, b) => party(a) !== undefined && party(a) === party(b),
  });
  me.casts = new Map([['a spell', Date.now()]]);
  combat.handleEvent(me, 'CombatSpellHit', new Map<string, unknown>([
    ['target', new Map<string, unknown>([['playerId', them.id]])], ['spellId', 'a spell'], ['casterId', me.id], ['beneficial', claim.beneficial],
    ['effects', new Map<number, unknown>([[1, new Map<string, unknown>([['id', claim.id], ['magnitude', 10], ['duration', 5], ['beneficial', claim.beneficial]])]])],
    ...(indexes ? [['indexes', new Map(indexes.map((n, i) => [i + 1, n]))] as [string, unknown]] : []),
  ]) as never);
  return (them.peer as unknown as { sent: Sent[] }).sent.some((e) => e.name === 'CombatSpellHit');
}

test('server: every kind of spell cast at a friend, a stranger and an opponent reaches whom it should', () => {
  for (const s of SPELLS) for (const t of ['friend', 'stranger', 'rival'] as Who[]) {
    assert.equal(castReaches(t, [s.index], { id: s.effect.toLowerCase(), beneficial: !s.flag }), reaches(s.reach, t), `my ${s.effect} at the ${t}`);
  }
});

test('finding 979: a refused blow is in the server log under its own name', () => {
  const api = { config: { rules: { pvp: false, duels: true, pvpZone: 'all', safeCells: [] } }, log } as unknown as PluginApi;
  assert.equal(pvp.onPlayerHit!(api, { id: 1, name: 'someone979' } as never, 3, 'CombatSpellHit'), false);
  const said = recentLogs(200).filter((e) => (e as unknown as { attacker?: string }).attacker === 'someone979');
  assert.deepEqual(said.map((e) => [e.event, (e as unknown as { name?: string }).name]), [['pvp.blocked', 'CombatSpellHit']]);
});

test('finding 965: what the spell is decides, not what the client says of it', () => {
  const heal = { id: 'restorehealth', beneficial: true };
  assert.equal(castReaches('stranger', [57], heal), false, 'a Dispel called a heal');
  assert.equal(castReaches('stranger', [75, 57], heal), false, 'a heal with a Dispel beside it');
  assert.equal(castReaches('stranger', [57, 75], heal, [1]), true, 'only its heal hit them: the Dispel is on the caster');
  assert.equal(castReaches('stranger', [57, 75], heal, [0]), false);
  assert.equal(castReaches('friend', [57, 75], heal), true);
});

test('the spell table above is the whole of what can be cast at somebody, with the flags the game has', srcOpts, () => {
  const src = readFileSync(join(ROOT, 'openmw', 'components', 'esm3', 'loadmgef.cpp'), 'utf8');
  const flags = /HardcodedFlags\[NumberOfHardcodedFlags\] = \{([^}]*)\}/.exec(src)![1]!.split(',').map((x) => Number(x.trim()));
  const names = [...src.slice(src.indexOf('MagicEffect::WaterBreathing,')).matchAll(/MagicEffect::(\w+),/g)].map((m) => m[1]!).slice(0, flags.length);
  const HARMFUL = 0x10, TOUCH_OR_TARGET = 0x80 | 0x100;
  for (const s of SPELLS) {
    assert.equal(names[s.index], s.effect, `effect ${s.index}`);
    assert.equal((flags[s.index]! & HARMFUL) !== 0, s.flag, `${s.effect}: harmful`);
  }
  // Two effects that no spell a player can have carries: ExtraSpell and StuntedMagicka (the Atronach's).
  const missing = names.filter((n, i) => (flags[i]! & TOUCH_OR_TARGET) !== 0 && !SPELLS.some((s) => s.index === i));
  assert.deepEqual(missing, ['ExtraSpell', 'StuntedMagicka']);
});

// ------------------------------------------------------------------ the shooter's own game
// A spell cast at a target flies in the caster's own game, and what it touches there is what it hits.
test('finding 977: my spell flies past a player it can do nothing to, and meets whom it can help or harm', cxxOpts, () => {
  const targets: Who[] = ['friend', 'stranger', 'rival'];
  const TAKES = ['Levitate', 'Dispel'];
  const rows = targets.flatMap((t) => SPELLS.map((s) => ({ t, s })));
  const row = (t: Who, fx: { effect: string; flag: boolean; reach: Reach }[]) =>
    `    p({ ${fx.map((e) => `{ ${e.flag}, ${TAKES.includes(e.effect)}, ${e.reach === 'nobody'} }`).join(', ')} }, ${mayHarm('me', t)}, ${sameParty('me', t)});`;
  const by = (n: string) => SPELLS.find((s) => s.effect === n)!;
  const dir = tmpDir('friendlybolt-');
  try {
    writeFileSync(join(dir, 'main.cpp'), `#include "playersides.hpp"
#include <cstdio>
static void p(const std::vector<MWMP::BoltEffect>& fx, bool may, bool party) { std::printf("%d\\n", MWMP::boltPassesBy(fx, may, party) ? 1 : 0); }
int main() {
${rows.map(({ t, s }) => row(t, [s])).join('\n')}
${row('stranger', [by('FireDamage'), by('RestoreHealth')])}
${row('stranger', [by('FireDamage'), by('Soultrap')])}
}
`);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', '-I', join(APP, 'mwmp'), join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 800));
    const got = spawnSync(bin, [], { encoding: 'utf8' }).stdout.trim().split('\n');
    assert.equal(got.length, rows.length + 2);
    rows.forEach(({ t, s }, i) => assert.equal(got[i] === '0', reaches(s.reach, t), `${s.effect} at ${t}`));
    assert.equal(got[rows.length], '0', 'a spell that burns and heals meets a stranger: the server keeps the heal');
    assert.equal(got[rows.length + 1], '1', 'one that burns and traps souls does not');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const pm = read('mwworld', 'projectilemanager.cpp');
  srcMatch(fnOf(pm, 'void ProjectileManager::moveMagicBolts('), /projectile->setPassedBy\(\s*passedBy\(caster, projectile->getSimulationPosition\(\), &magicBoltState\.mEffects\)\);/);
  const mine = fnOf(pm, 'std::vector<MWWorld::Ptr> passedByOwnShot(');
  srcMatch(mine, /MWMP::playerOfPuppet\(/, 'only another player\'s body');
  srcMatch(mine, /MWMP::pvpPairAllowed\(MWMP::localPlayer\(\), player\)/);
});

test('finding 977: the server tells each player whom they may hurt, when it changes', () => {
  const mine = new OwnPairs<{ id: number }>();
  const p1 = { id: 1 }, p2 = { id: 2 };
  assert.deepEqual(mine.changed([p1, p2], { v: {} }), [], 'nobody: that is what the game assumes');
  assert.deepEqual(mine.changed([p1, p2], { v: { 2: [1], 1: [2] } }), [[p1, { v: { 2: [1] } }], [p2, { v: { 1: [2] } }]]);
  assert.deepEqual(mine.changed([p1, p2], { v: { 1: [2], 2: [1] } }), [], 'once');
  assert.deepEqual(mine.changed([p1, p2], { v: {} }), [[p1, { v: {} }], [p2, { v: {} }]], 'the duel is over');
  mine.changed([p1], { v: { 2: [1] } });
  assert.deepEqual(mine.changed([{ id: 1 }], { v: {} }), [], 'the next player with the same number starts anew');
  const srv = join(ROOT, 'server', 'src', 'server.ts');
  if (existsSync(srv)) srcMatch(readFileSync(srv, 'utf8'), /for \(const \[p, own\] of ownPairs\.changed\(roster\.humansInWorld\(\), body\)\) p\.peer\.sendEvent\('PvpPairs', own\);/);
});

// ------------------------------------------------------------------ what comes with a blow, and with a place
test('nothing of a refused blow is left: every side effect of a hit comes after the choice of the victim', srcOpts, () => {
  // Whom a swing can meet is the matrix above (strikePassesBy). Behind it, in the engine's order: the burn of
  // the victim's Fire Shield on the striker, a caught disease, the damage or fatigue, the fall.
  srcMatch(fnOf(read('mwmechanics', 'combat.cpp'), 'getHitContact('), /strikePassesBy\(actor, target\)/);
  for (const file of ['npc.cpp', 'creature.cpp']) {
    const src = read('mwclass', file);
    const hit = fnOf(src, `void ${file === 'npc.cpp' ? 'Npc' : 'Creature'}::hit(`);
    const none = hit.search(/if \(victim\.isEmpty\(\)/);
    assert.ok(none > 0, `${file}: no victim, no hit`);
    for (const effect of ['applyOnStrikeEnchantment(', 'applyElementalShields(', 'diseaseContact(', 'getLuaManager()->onHit('])
      assert.ok(hit.indexOf(effect) > none, `${file}: ${effect}`);
    // The Lua chain (its veto: run.lua "a refused blow never reaches the game's own hit") ends in onHit: fatigue, the
    // knockdown, the friendly-hit count and the crime are all there and nowhere before.
    const on = fnOf(src, `void ${file === 'npc.cpp' ? 'Npc' : 'Creature'}::onHit(`);
    for (const effect of ['actorAttacked(', 'setKnockedDown(true)', 'setFatigue(', 'setHealth(']) assert.ok(on.includes(effect), `${file} onHit: ${effect}`);
    for (const effect of ['actorAttacked(', 'setKnockedDown(true)']) assert.ok(!hit.includes(effect), `${file} hit: ${effect}`);
  }
  const run = join(ROOT, 'wasm-build', 'lua-tests', 'run.lua');
  if (existsSync(run)) srcMatch(readFileSync(run, 'utf8'), /a refused blow never reaches the game\\'s own hit/);
});

test('crime: no player is a crime victim to another, on the peer or on a client; a townsman is', cxxOpts, () => {
  const src = read('mwmechanics', 'mechanicsmanagerimp.cpp');
  const body = fnOf(src, 'bool MechanicsManager::canCommitCrimeAgainst(');
  const dir = tmpDir('friendlycrime-');
  try {
    // The function itself, with the few types it uses. Refs: 1 an avatar, 2 a player's puppet, 3 a townsman, 4 the attacker, 5 nobody.
    writeFileSync(join(dir, 'main.cpp'), `#include <cstdio>
#include <initializer_list>
namespace ESM { struct MagicEffect { enum E { Vampirism }; }; }
namespace MWMP { bool isAvatar(int r) { return r == 1; } bool isPlayerPuppet(int r) { return r == 2; }
  static int foe = 0; bool isAvatarFoe(int by, int r) { return by == 1 && r == foe; } // finding 2556: a quest set foe on the avatar's player
  static int done = 0; bool doneWithExcuses(int r, int by) { return by == 1 && r == done; } } // finding 2430: they died in a fight with it
namespace MWWorld { struct Class; struct CellRef { int r; int getRefNum() const { return r; } };
  struct Ptr { int r; CellRef getCellRef() const { return { r }; } bool isEmpty() const { return r == 0; } const Class& getClass() const; }; }
namespace MWMechanics {
  static bool fights = false, ours = false; // is the victim in a fight with a person, and is that the attacker's side (finding 1862)
  struct AiSequence { bool isEngagedWithActor() const { return fights; } bool isPursuing(const MWWorld::Ptr&) const { return false; } };
  struct Mag { float getMagnitude() const { return 0; } };
  struct MagicEffects { Mag getOrDefault(ESM::MagicEffect::E) const { return {}; } };
  struct CreatureStats { AiSequence s; MagicEffects m; const AiSequence& getAiSequence() const { return s; } const MagicEffects& getMagicEffects() const { return m; } bool isWerewolf() const { return false; } };
  using NpcStats = CreatureStats;
}
namespace MWWorld { struct Class { MWMechanics::CreatureStats st; bool isNpc() const { return true; }
  const MWMechanics::CreatureStats& getCreatureStats(const Ptr&) const { return st; } const MWMechanics::NpcStats& getNpcStats(const Ptr&) const { return st; } };
  static Class cls; const Class& Ptr::getClass() const { return cls; } }
namespace MWMechanics { struct MechanicsManager { bool isAggressive(const MWWorld::Ptr&, const MWWorld::Ptr&) { return false; }
  bool canCommitCrimeAgainst(const MWWorld::Ptr& target, const MWWorld::Ptr& attacker); };
bool foughtBySideOf(const MWWorld::Ptr&, const MWWorld::Ptr&) { return ours; }
${body}
}
}
int main() { MWMechanics::MechanicsManager m; for (int r : { 1, 2, 3 }) std::printf("%d", m.canCommitCrimeAgainst({ r }, { 4 }) ? 1 : 0);
  MWMechanics::fights = true; for (bool o : { false, true }) { MWMechanics::ours = o; for (int by : { 1, 4 }) std::printf("%d", m.canCommitCrimeAgainst({ 3 }, { by }) ? 1 : 0); }
  MWMechanics::fights = MWMechanics::ours = false; MWMP::foe = 3;
  std::printf("%d%d%d", m.canCommitCrimeAgainst({ 3 }, { 1 }), m.canCommitCrimeAgainst({ 3 }, { 4 }), m.canCommitCrimeAgainst({ 5 }, { 1 }));
  MWMP::foe = 0; MWMP::done = 3; std::printf("%d%d", m.canCommitCrimeAgainst({ 3 }, { 1 }), m.canCommitCrimeAgainst({ 3 }, { 4 })); }
`);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 800));
    assert.equal(spawnSync(bin, [], { encoding: 'utf8' }).stdout, '001100001101',
      'avatar, puppet, townsman; then a townsman in a fight: another player\'s (an avatar\'s blow is a crime, the player\'s own page as the original), and the attacker\'s own; then finding 2556: the one a quest set on the avatar\'s player, struck by them, by another, and somebody else; then finding 2430: the one who killed them, struck by them, by another');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  srcMatch(fnOf(src, 'bool MechanicsManager::actorAttacked('), /if \(canCommitCrimeAgainst\(target, attacker\)\)\s*commitCrime\(/, 'assault');
  srcMatch(fnOf(src, 'void MechanicsManager::actorKilled('), /&& canCommitCrimeAgainst\(victim, attacker\);/, 'murder');
});

test('across a cell border the rule is the same, for help and for harm, and far away nothing lands', () => {
  for (const s of SPELLS) for (const t of ['friend', 'stranger', 'rival'] as Who[]) {
    const claim = { id: s.effect.toLowerCase(), beneficial: !s.flag };
    assert.equal(castReaches(t, [s.index], claim, undefined, { cell: '1,-1' }), reaches(s.reach, t), `my ${s.effect} at the ${t} in the next cell`);
    for (const cell of ['2,0', 'Balmora, Guild of Mages']) assert.equal(castReaches(t, [s.index], claim, undefined, { cell }), false, `${s.effect} at ${cell}`);
  }
});

test('traps: the blast of a trap I spring is not a spell of mine at whoever stands beside me', () => {
  // It bursts on my own body (trapselfharm.test.ts); in my game it touches the others too, and my client reports that
  // as a hit with a spell I do not have. 233 of the game's 446 trapped things have a blast of 1 foot, six one of 5.
  for (const [effect, index] of [['firedamage', 14], ['poison', 27], ['paralyze', 45], ['silence', 46]] as [string, number][])
    for (const t of ['friend', 'stranger', 'rival'] as Who[]) assert.equal(castReaches(t, [index], { id: effect, beneficial: false }, undefined, { unknown: true }), false, `${effect} at the ${t}`);
});

test('Charm on another player\'s companion changes what the caster is told, and nothing the companion does', srcOpts, () => {
  const src = LUA('combat.lua');
  const charm = /function combat\.localCharm\([\s\S]*?\nend\n/.exec(src)?.[0] ?? '';
  srcMatch(charm, /if mp\.isSystem\(\) then return nil end/, 'the caster\'s own copy, never the one that acts');
  srcMatch(charm, /objectIsInstance\(victim\)/);
});
