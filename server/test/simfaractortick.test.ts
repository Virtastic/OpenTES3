// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-656: distance-tiered actor simulation on the sim peer ([simPeer] farActorTick). The config
// and the spawner env are run here; the engine side is C++ and is source-checked (the capacity
// soak measures it: bots/run-playtest-soak.sh --profile playtest --capacity --only spread30).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config';
import { SimPeerSupervisor, type SimPeerSettings } from '../src/core/simpeer';
import { tmpDataDir } from './helpers';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MECH = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics');
const skip = existsSync(join(MECH, 'actors.cpp')) ? false : 'no openmw/ tree here (the server image)';
const read = (f: string) => readFileSync(join(MECH, f), 'utf8');
/** `src` from the first `from` up to the next `to` after it. */
const between = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `missing: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `missing after it: ${to}`);
  return src.slice(a, b);
};

const SETTINGS: SimPeerSettings = {
  enabled: true, binary: '/fake/openmw', configDir: '/fake/cfg', userDataDir: '/fake/user', startCell: 'Seyda Neen',
  maxPeers: 2, idleReapMs: 60_000, startTimeoutMs: 120_000, restartBackoffMs: 15_000,
};

function spawnEnv(over: Partial<SimPeerSettings>): NodeJS.ProcessEnv {
  const envs: NodeJS.ProcessEnv[] = [];
  const sup = new SimPeerSupervisor({
    settings: { ...SETTINGS, ...over },
    wsUrl: () => 'ws://127.0.0.1:9/ws',
    password: 'pw',
    spawner: (_key, env) => {
      envs.push(env);
      return Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), pid: 1, kill: () => true }) as unknown as ChildProcess;
    },
  });
  sup.ensure('world');
  assert.equal(envs.length, 1);
  return envs[0]!;
}

test('[simPeer] farActorTick: on by default at 4, 0 turns it off, and only 0 or 2..20 parse', () => {
  const dir = tmpDataDir();
  assert.equal(loadConfig(dir).simPeer.farActorTick, 4, 'on by default');
  assert.equal(loadConfig(dir, { simPeer: { farActorTick: 0 } }).simPeer.farActorTick, 0);
  assert.equal(loadConfig(dir, { simPeer: { farActorTick: 2 } }).simPeer.farActorTick, 2);
  assert.equal(loadConfig(dir, { simPeer: { farActorTick: 20 } }).simPeer.farActorTick, 20);
  for (const bad of [1, -1, 21, 2.5]) {
    assert.throws(() => loadConfig(dir, { simPeer: { farActorTick: bad } }), /farActorTick/, `refused: ${bad}`);
  }
});

// The env is always set, so the peer never guesses (the same rule as OPENMW_MP_SCRIPT_RANGE_GATE).
test('sim peer: [simPeer] farActorTick reaches the spawner as OPENMW_MP_FAR_ACTOR_TICK', () => {
  assert.equal(spawnEnv({}).OPENMW_MP_FAR_ACTOR_TICK, '4', 'absent = the default');
  assert.equal(spawnEnv({ farActorTick: 0 }).OPENMW_MP_FAR_ACTOR_TICK, '0', 'off reaches the peer as 0');
  assert.equal(spawnEnv({ farActorTick: 8 }).OPENMW_MP_FAR_ACTOR_TICK, '8');
});

test('config.default.toml documents farActorTick with the default the code uses', () => {
  // Relative to server/ itself: the server image runs this suite from /app (server/ alone), where
  // ROOT/server does not exist.
  const toml = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'config.default.toml'), 'utf8');
  assert.match(toml, /^farActorTick = 4$/m);
  assert.match(toml, /OPENMW_MP_FAR_ACTOR_TICK/);
});

// ---------------------------------------------------------------- the engine (source checks)

test('simFarActorTick is 0 off the sim peer, and reads the env once', { skip }, () => {
  const fn = between(read('actorutil.cpp'), 'int simFarActorTick()', 'bool isSimAsleep(');
  // Clients and single player return 0 before the env is looked at: they never tier.
  assert.ok(fn.indexOf('if (!MWMP::isSimPeer())') >= 0, 'gated on the sim peer');
  assert.ok(fn.indexOf('if (!MWMP::isSimPeer())') < fn.indexOf('std::getenv("OPENMW_MP_FAR_ACTOR_TICK")'),
    'the peer check comes before the env read');
  assert.match(fn, /static const int tick/, 'read once');
  assert.match(fn, /return n <= 1 \? 0 : std::min\(n, 20\);/, '0 and 1 are off; capped at 20');
});

test('isSimAsleep: only an idle, living, non-player actor out of every player\'s range sleeps', { skip }, () => {
  const fn = between(read('actorutil.cpp'), 'bool isSimAsleep(', 'SimTierCounts& simTierCounts()');
  assert.match(fn, /if \(inProcessingRange \|\| simFarActorTick\(\) == 0 \|\| actor\.isEmpty\(\)\)\s+return false;/,
    'in range (a held interior included), or tiering off: awake');
  assert.match(fn, /getSimAnchorGrid\(\)\.empty\(\) \|\| actor == world->getPlayerPtr\(\)/, 'no anchors yet, or the peer\'s own player: awake');
  assert.match(fn, /MWMP::isAvatar\(ref\) \|\| MWMP::isPuppet\(ref\) \|\| MWMP::isPlayerPuppet\(ref\)/, 'a player\'s body never sleeps');
  assert.match(fn, /stats\.isDead\(\) \|\| stats\.getKnockedDown\(\)/);
  assert.match(fn, /seq\.isInCombat\(\) \|\| seq\.isInPursuit\(\)/, 'a fight or a pursuit wakes it');
  assert.match(fn, /hasPackage\(AiPackageTypeId::Follow\) \|\| seq\.hasPackage\(AiPackageTypeId::Escort\)/, 'followers and escorts stay awake');
  assert.match(fn, /return active == AiPackageTypeId::Wander \|\| active == AiPackageTypeId::None;/,
    'a script-given package (travel, activate, cast) keeps it awake');
  // Nothing is cached: the answer is recomputed, so waking needs no event.
  assert.doesNotMatch(fn, /static /);
});

test('Actors::update: an asleep actor skips frames, keeps the skipped time, and pays it on its tick', { skip }, () => {
  const src = read('actors.cpp');
  const update = between(src, 'void Actors::update(float duration, bool paused)', 'void Actors::notifyDied(');
  assert.match(update, /const int farTick = simFarActorTick\(\);/);
  const gate = between(update, 'float actorDuration = duration;', '// If dead or no longer in combat');
  assert.match(gate, /if \(farTick > 0\)/, 'the whole block is the peer\'s: farTick is 0 everywhere else');
  assert.match(gate, /const bool asleep = !isPlayer && isSimAsleep\(actor\.getPtr\(\), inProcessingRange\);/);
  assert.match(gate, /\(mSimTickFrame \+ slot\) % static_cast<unsigned>\(farTick\) != 0/, 'staggered by the ref number');
  const skipped = between(gate, '% static_cast<unsigned>(farTick) != 0', '++tiers.mAsleepTicked;');
  assert.match(skipped, /actor\.addSimSleepDt\(duration\);/, 'a skipped frame banks its time');
  assert.match(skipped, /updateEquippedLight\(actor\.getPtr\(\), updateEquippedLightInterval, showTorches\);/, 'a carried light still burns by the second');
  assert.match(skipped, /continue;/);
  assert.match(gate, /actorDuration \+= actor\.takeSimSleepDt\(\);/, 'the tick (and a wake) pays the banked time');
  // Every time-based step of the loop body takes the accumulated time, not the frame's.
  const rest = update.slice(update.indexOf('actorDuration += actor.takeSimSleepDt();'), update.indexOf('predictAndAvoidCollisions(duration);'));
  assert.match(rest, /updateEngageCombatTimer\(aiDuration\)/); // OT3-698: = actorDuration unless farAi skips
  assert.match(rest, /adjustMagicEffects\(actor\.getPtr\(\), actorDuration\)/);
  assert.match(rest, /updateActor\(actorPtr, actorDuration\)/, 'magic effects and fatigue advance by the same total');
  // OT3-698: the in-range AI run takes aiDuration, which IS actorDuration unless [simPeer] farAi
  // decimates this actor (then it is actorDuration plus the frames it skipped).
  assert.match(rest, /float aiDuration = actorDuration;/);
  assert.match(rest, /getFarAi\(\)\.step\(isFar, actorDuration,/);
  assert.match(rest, /execute\(actor\.getPtr\(\), ctrl, aiDuration\)/);
  assert.match(rest, /execute\(actor\.getPtr\(\), ctrl, actorDuration, \/\*outOfRange\*\/ true\)/);
  assert.match(rest, /updateDrowning\(actor\.getPtr\(\), actorDuration,/);
  assert.match(rest, /updateCrimePursuit\(actor\.getPtr\(\), aiDuration, cachedAllies\)/);
  assert.doesNotMatch(rest, /\((?:actorPtr|actor\.getPtr\(\)(?:, ctrl)?), duration[,)]/, 'no per-actor step left on the raw frame time');
  // Head tracking turns a bone nobody renders on the peer; clients keep it (farTick == 0).
  assert.match(rest, /if \(mTimerUpdateHeadTrack == 0 && farTick == 0\)\s+updateHeadTracking\(/);
});

test('Actors::update: the tier counts go to the peer\'s log line and to the OSG stats', { skip }, () => {
  const update = between(read('actors.cpp'), 'void Actors::update(float duration, bool paused)', 'void Actors::notifyDied(');
  assert.match(update, /if \(farTick > 0 && mSimTickFrame % 600 == 0\)\s+Log\(Debug::Info\) << "\[mp\] sim tiers: actors="/);
  for (const field of ['inRange=', 'asleep=', 'asleepTicked=', 'objects=', 'objectsSkipped=', 'farActorTick=']) {
    assert.ok(update.includes(`" ${field}"`), `the log line carries ${field}`);
  }
  const stats = between(read('mechanicsmanagerimp.cpp'), 'void MechanicsManager::reportStats(', 'int MechanicsManager::getGreetingTimer(');
  for (const name of ['Mechanics Actors InRange', 'Mechanics Actors Asleep', 'Mechanics Actors AsleepTicked', 'Mechanics Objects Skipped']) {
    assert.ok(stats.includes(`"${name}"`), `OSG stats attribute ${name}`);
  }
});

test('predictAndAvoidCollisions: asleep actors are left out and the peer looks only at nearby actors', { skip }, () => {
  const src = read('actors.cpp');
  const fn = between(src, 'void Actors::predictAndAvoidCollisions(float duration) const', 'void Actors::update(float duration, bool paused)');
  assert.match(fn, /if \(farTick > 0 && actor\.isSimAsleep\(\)\)\s+continue;/);
  assert.match(fn, /const bool useGrid = farTick > 0 && cache\.size\(\) > 32;/, 'the grid is the peer\'s; clients run the full loop');
  // Both paths run the same body, and the grid hands its candidates back in cache order.
  assert.match(fn, /grid\.nearby\(basePos, nearby\);\s+for \(const std::size_t index : nearby\)\s+considerOther\(cache\[index\]\);/);
  assert.match(fn, /for \(const CacheEntry& otherCached : cache\)\s+considerOther\(otherCached\);/);
  assert.doesNotMatch(between(fn, 'const auto considerOther = [&]', '};\n\n            // Iterate through all other actors'), /continue;/,
    'the loop body became a lambda: no stray continue');
  const grid = between(src, 'class AvoidanceGrid', 'float getTimeToDestination(');
  const bucket = Number(/static constexpr float sBucketSize = (\d+)\.f;/.exec(grid)?.[1]);
  const reach = Number(/const float maxDistForPartialAvoiding = (\d+)\.f;/.exec(fn)?.[1]);
  assert.ok(bucket >= reach && reach > 0, `a bucket (${bucket}) is at least the farthest an actor looks (${reach})`);
  assert.match(grid, /std::sort\(out\.begin\(\), out\.end\(\)\);/, 'candidates in the order the full loop visits them');
});

test('Objects::update: on the peer an object outside every player\'s range is not animated', { skip }, () => {
  const fn = between(read('objects.cpp'), 'void Objects::update(float duration, bool paused)', 'bool Objects::onOpen(');
  const peer = between(fn, 'if (simFarActorTick() > 0)', 'for (CharacterController& object : mObjects)\n                object.update(duration);\n        }');
  assert.match(peer, /if \(!inSimProcessingRange\(object\.getPtr\(\)\)\)\s+\{\s+\+\+tiers\.mObjectsSkipped;\s+continue;/);
  assert.match(peer, /object\.update\(duration\);\s+\}\s+return;/, 'in range (or a held interior): updated as before');
  // The vanilla loop is still there, untouched, for clients and single player.
  assert.match(fn, /return;\s+\}\s+for \(CharacterController& object : mObjects\)\s+object\.update\(duration\);/);
});

// The brief's compile trap: Environment getters return Misc::NotNullPtr, which a cast does not unwrap.
test('no cast is applied straight to an Environment getter in the files this touches', { skip }, () => {
  for (const f of ['actorutil.cpp', 'objects.cpp']) {
    assert.doesNotMatch(read(f), /(?:dynamic|static)_cast<[^>]+>\(\s*MWBase::Environment::get\(\)/, f);
  }
});
