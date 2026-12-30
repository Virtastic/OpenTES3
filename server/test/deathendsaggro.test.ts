// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2430, the maintainer's order of 27 December (OT3-3342): [rules] deathEndsAggro. An enemy that was fighting a player when
// that player died begins no fight with them any more, until they strike it, or are gone and come back. The rule itself is mwmp/donewith.hpp,
// compiled here with the host c++; where the simulator asks it is read from the source; what calls it from Lua is in the Lua runner.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config';
import { SimPeerSupervisor } from '../src/core/simpeer';
import { helpFor } from '../src/net/admin/help';
import { srcMatch } from './srcassert';
import { tmpDataDir } from './helpers';

const APPS = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const HDR = join(APPS, 'mwmp', 'donewith.hpp');
const CXX = process.env.CXX || 'c++';
const src = existsSync(APPS) ? {} : { skip: 'openmw/ is not part of the server image' };
const cxx = !existsSync(APPS) ? src : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]) => readFileSync(join(APPS, ...p), 'utf8');
/** The body of the function that starts with `head`, up to the next one of the class. */
const fn = (text: string, head: string) => {
  const at = text.indexOf(head);
  assert.ok(at >= 0, head);
  return text.slice(at, text.indexOf('\n    }\n', at));
};

test('finding 2430: who is done with whom: no time limit, one enemy and one player, over by a blow, by being apart, by its death', cxx, () => {
  assert.ok(existsSync(HDR), 'donewith.hpp');
  const dir = tmpDir('donewith-');
  try {
    writeFileSync(join(dir, 'main.cpp'), `
#include "donewith.hpp"
#include <cstdio>
#include <functional>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
using MWMP::Meeting;
int main()
{
    MWMP::DoneWith<int, std::hash<int>, std::equal_to<int>> d;
    auto all = [](Meeting m) { return [m](int, const std::string&) { return m; }; };
    CHECK(d.empty() && !d.any(1) && !d.has(1, "ann") && !d.excuses(1, "ann") && !d.end(1, "ann"));
    CHECK(d.note(1, "ann"));
    CHECK(!d.note(1, "ann")); // told of twice for one death
    CHECK(d.any(1) && d.has(1, "ann") && d.excuses(1, "ann"));
    CHECK(!d.has(1, "bob") && !d.has(2, "ann") && !d.any(2)); // a friend, another enemy
    // An hour at its side, and an hour logged out.
    for (int i = 0; i < 3600; ++i)
        CHECK(d.tick(1.f, all(Meeting::Near)).empty());
    for (int i = 0; i < 3600; ++i)
        CHECK(d.tick(1.f, all(Meeting::Unknown)).empty());
    CHECK(d.has(1, "ann"));
    // Out of the door and in again at once, twice: not gone.
    for (int i = 0; i < 2; ++i)
    {
        d.tick(1.f, all(Meeting::Apart));
        d.tick(1.f, all(Meeting::Apart));
        CHECK(d.has(1, "ann"));
        d.tick(1.f, all(Meeting::Near));
    }
    // Gone, one of two.
    d.note(1, "bob");
    auto annGone = [](int, const std::string& who) { return who == "ann" ? Meeting::Apart : Meeting::Near; };
    d.tick(1.f, annGone);
    d.tick(1.f, annGone);
    const auto over = d.tick(1.f, annGone);
    CHECK(over.size() == 1 && over[0].first == 1 && over[0].second == "ann");
    CHECK(!d.has(1, "ann") && d.has(1, "bob"));
    // Their blow.
    CHECK(d.end(1, "bob") && !d.end(1, "bob") && d.empty());
    // It is dead: at once.
    d.note(3, "ann");
    CHECK(d.tick(1.f, all(Meeting::Dead)).size() == 1 && d.empty());
    // The fine is paid: still left alone, but the next blow is a new assault. A new death in a fight is a new excuse.
    d.note(4, "ann");
    d.note(4, "bob");
    d.paid("ann");
    CHECK(d.has(4, "ann") && !d.excuses(4, "ann") && d.excuses(4, "bob"));
    d.note(4, "ann");
    CHECK(d.excuses(4, "ann"));
    // The character behind a body is known later than the body.
    d.note(5, "#7:1");
    d.rename("#7:1", "cat");
    CHECK(d.has(5, "cat") && !d.has(5, "#7:1"));
    // Bounded.
    for (int i = 0; i < 10000; ++i)
        d.note(100 + i, "ann");
    CHECK(d.has(10099, "ann"));
    return failed;
}
`);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', '-Wall', '-Werror', '-I', join(APPS, 'mwmp'), join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout.slice(0, 2000));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 2430: it is told of at the death, by whoever fought them, and before the fights are stopped', src, () => {
  const combat = fn(read('mwmechanics', 'aicombat.cpp'), 'bool AiCombat::execute(');
  srcMatch(combat, /isDead\(\)\)\s*noteFallen\(actor, target\);/, 'its target is dead');
  assert.ok(combat.indexOf('noteFallen(') < combat.indexOf('if (target.isEmpty()'), 'before the fight is given up');
  // Drop::Death is also said of a protected body, who did not die.
  srcMatch(read('mwmechanics', 'threat.cpp'), /why == MWMP::Aggro::Drop::Death && !body\.isEmpty\(\)\s*&& body\.getClass\(\)\.getCreatureStats\(body\)\.isDead\(\)\)\s*noteFallen\(actor, body\);/);
  srcMatch(read('mwmp', 'luabindings.cpp'), /api\["avatarFell"\][\s\S]{0,600}getActorsFighting\(body\)\)\s*MWMechanics::noteFallen\(foe, body\);/);
  srcMatch(fn(read('mwmechanics', 'actorutil.cpp'), 'void noteFallen('), /playerSide\(actor\) == 0/, 'a duel is not touched');
});

test('finding 2430: it begins no fight by itself, and everything else goes on', src, () => {
  const actors = read('mwmechanics', 'actors.cpp');
  const skip = actors.indexOf('if (done && doneWithSide(actor.getPtr(), other))'), engage = actors.indexOf('engageCombat(actor.getPtr(), other, cachedAllies');
  assert.ok(skip > 0 && skip < engage, 'asked before the fight begins');
  // A guard: not the attack on sight for a great bounty, but the arrest for a small one.
  srcMatch(actors, /if \((?:joins \|\| )?bounty >= cutoff \* iCrimeThresholdMultiplier\)\s*\{[^}]*if \(doneWithSide\(ptr, criminal\)\)\s*return false;[\s\S]{0,700}\}\s*else\s*\{?\s*(\/\/[^\n]*\s*)*creatureStats\.getAiSequence\(\)\.stack\(AiPursue/, 'arrest');
  srcMatch(actors, /tickFallen\(duration\);/);
  // Whatever begins otherwise (an order, a crime, the answer to a blow) goes through startCombat, begins, and ends it.
  const start = fn(read('mwmechanics', 'mechanicsmanagerimp.cpp'), 'void MechanicsManager::startCombat(');
  assert.ok(!/isDoneWith|doneWithSide/.test(start), 'an ordered fight is not held back');
  srcMatch(start, /isDead\(\)\)\s*MWMP::endDoneWith\(/);
});

test('finding 2430: whoever they strike strikes back, and it is no crime', src, () => {
  const mm = read('mwmechanics', 'mechanicsmanagerimp.cpp');
  srcMatch(fn(mm, 'bool MechanicsManager::actorAttacked('), /peaceful = \(fight == 0\)\s*&& !MWMP::isDoneWith\(/, 'finding 1378: calm for good');
  srcMatch(fn(mm, 'bool MechanicsManager::canCommitCrimeAgainst('), /if \(MWMP::doneWithExcuses\([^;]*\)\)\s*return false;/);
  srcMatch(read('mwmp', 'luabindings.cpp'), /const bool peaceful = !fought && [^;]*&& !isDoneWith\(vRef, aRef\);/, 'a private copy');
  srcMatch(read('mwmp', 'puppets.cpp'), /void noteAvatarHit\([^)]*\)\s*\{\s*busyAvatars\(\)\.blow\(avatar\);[^\n]*\s*endDoneWith\(victim, avatar\);/, 'a blow, a miss, a spell');
  for (const f of ['npc.cpp', 'creature.cpp']) {
    const hit = fn(read('mwclass', f), '::onHit(');
    // The crime is judged first: the blow itself ends what excuses it.
    const at = ['actorAttacked(ptr, attacker)', 'noteSummonBlow(ptr, attacker)', 'noteAvatarHit('].map((s) => hit.indexOf(s));
    assert.ok(at[0]! > 0 && at[0]! < at[1]! && at[1]! < at[2]!, `${f}: ${at}`);
  }
});

test('finding 2430: on unless the config says otherwise, and the simulator hears it either way', () => {
  const dir = tmpDataDir();
  const of = (line: string) => { writeFileSync(join(dir, 'config.toml'), `[rules]\n${line}\n`); return loadConfig(dir).rules.deathEndsAggro; };
  assert.equal(of(''), true);
  assert.equal(of('deathEndsAggro = true'), true);
  assert.equal(of('deathEndsAggro = false'), false);
  for (const [on, want] of [[undefined, '1'], [true, '1'], [false, '0']] as const) {
    const envs: NodeJS.ProcessEnv[] = [];
    new SimPeerSupervisor({
      settings: { enabled: true, binary: '/fake/openmw', configDir: '/fake/cfg', userDataDir: '/fake/user', startCell: 'Seyda Neen',
        maxPeers: 2, idleReapMs: 60_000, startTimeoutMs: 120_000, restartBackoffMs: 15_000 },
      wsUrl: () => 'ws://127.0.0.1:9/ws', password: 'pw', ...(on === undefined ? {} : { deathEndsAggro: on }),
      spawner: (_key, env) => {
        envs.push(env);
        return Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), pid: 1, kill: () => true }) as unknown as ChildProcess;
      },
    }).ensure('world');
    assert.equal(envs[0]?.OPENMW_MP_DEATH_ENDS_AGGRO, want, String(on));
  }
  srcMatch(readFileSync(join(import.meta.dirname, '..', 'src', 'server.ts'), 'utf8'), /deathEndsAggro: config\.rules\.deathEndsAggro !== false/);
  assert.match(helpFor('rules', 'deathEndsAggro')?.text ?? '', /done with them/);
});
