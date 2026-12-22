// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (findings 960-979): WHO HARMS WHOM, one table. In a fight with friends and strangers around,
// a blow, a shot or a spell harms exactly the bodies the two players agreed to: a stranger never
// harms somebody who did not agree to it, and friends do not hurt each other by accident. ROWS below is the
// table; every layer that decides is asked the same rows:
//   engine  mwmp/playersides.hpp, compiled here with the host c++: whom a swing or a shot can meet, and
//           whether a harmful effect lands
// plus wiring checks that pin where the engine asks.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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

function driver(): string {
  const idx = (w: Who) => WHO.indexOf(w) + 1;
  const isSummon = (w: Who) => w.endsWith('Summon') || w === 'mySummon';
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
struct Row { int attacker, target; bool targetIsPlayer, targetIsSummon; };
static const Row rows[] = {
${ROWS.map((r) => `    { ${idx(r.attacker)}, ${idx(r.target)}, ${PLAYER[r.target] !== undefined}, ${isSummon(r.target)} },`).join('\n')}
};
int main()
{
    MWMP::PvpPairTable pairs;
    pairs.set({ ${DUELS.map(([a, b]) => `{ ${a}, { ${b} } }, { ${b}, { ${a} } }`).join(', ')} });
    for (const Row& r : rows)
    {
        const int a = side(r.attacker), t = side(r.target);
        const bool may = MWMP::playerSidesMayFight(a, t, pairs.allowed(a, t));
        std::printf("%d %d\\n", may ? 1 : 0, MWMP::strikePassesBy(may, r.targetIsPlayer, r.targetIsSummon) ? 1 : 0);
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
    assert.equal(got.length, ROWS.length);
    ROWS.forEach((r, i) => {
      assert.equal(got[i]![0] === 1, r.harm, `${r.attacker} -> ${r.target}: harm lands`);
      // A body that can neither be harmed nor become a private copy is not there for the blow: it goes on to
      // whoever stands behind. A companion is met: its copy may be fought (forkrule.lua decides).
      const passes = !r.harm && !r.target.endsWith('Companion');
      assert.equal(got[i]![1] === 1, passes, `${r.attacker} -> ${r.target}: a blow passes by`);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 961: the sim peer asks before a player\'s swing, arrow or thrown weapon picks its victim', srcOpts, () => {
  const util = fnOf(read('mwmechanics', 'actorutil.cpp'), 'bool strikePassesBy(const MWWorld::Ptr& attacker, const MWWorld::Ptr& target)');
  srcMatch(util, /if \(!MWMP::isSimPeer\(\)/, 'clients and single player: vanilla');
  srcMatch(util, /MWMP::strikePassesBy\(playerSidesMayFight\(attacker, target\)/);
  const contact = fnOf(read('mwmechanics', 'combat.cpp'), 'std::pair<MWWorld::Ptr, osg::Vec3f> getHitContact(');
  const skip = contact.search(/if \(whyNot && strikePassesBy\(actor, target\)\)/);
  assert.ok(skip > 0 && skip < contact.indexOf('MWMP::meleeContactBetter('), 'before the nearest body is chosen');
  const pm = read('mwworld', 'projectilemanager.cpp');
  for (const head of ['void ProjectileManager::moveProjectiles(', 'void ProjectileManager::moveMagicBolts('])
    srcMatch(fnOf(pm, head), /projectile->setPassedBy\(passedBy\(caster, projectile->getSimulationPosition\(\)\)\);/, head);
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
  const gate = fn.search(/if \(target != caster && !caster\.isEmpty\(\) && isHarmful && !MWMechanics::playerSidesMayFight\(caster, target\)\)\s*return MWMechanics::MagicApplicationResult::Type::REMOVED;/);
  assert.ok(gate > 0, 'refused');
  assert.ok(gate < fn.indexOf('Type::REFLECTED'), 'before a Reflect could send it back at its caster');
  assert.ok(gate < fn.indexOf('absorbSpell('), 'before Spell Absorption makes magicka of it');
  assert.ok(gate < fn.indexOf('.onHit(target'), 'before anybody is struck (a stagger, a cry, a fight, a crime)');
});
