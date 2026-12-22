// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-698: far-actor AI decimation on the sim peer ([simPeer] farAi / farAiDistance / farAiEvery).
// The engine half is openmw/apps/openmw/mwmechanics/farai.hpp (unit-tested in
// apps/openmw_tests/mwmechanics/testfarai.cpp) and Actors::update; this file pins the server half:
// the keys parse and are validated, they reach the peer process as its environment, and the names
// on both sides of that environment agree.
import { tmpDir } from './tmpdirs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { loadConfig, FAR_AI_MIN_DISTANCE } from '../src/config';
import { SimPeerSupervisor, type SimPeerSettings } from '../src/core/simpeer';
import { PROCESSING_RANGE_UNITS } from '../src/peers/regions';

class FakeChild extends EventEmitter {
  pid = 4242;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kill(sig: string): boolean {
    queueMicrotask(() => this.emit('exit', 0, sig));
    return true;
  }
}

const BASE: SimPeerSettings = {
  enabled: true, binary: '/fake/openmw', configDir: '/fake/cfg', userDataDir: '/fake/user', startCell: 'Seyda Neen',
  maxPeers: 1, idleReapMs: 60_000, startTimeoutMs: 120_000, restartBackoffMs: 15_000,
};

function spawnEnv(settings: SimPeerSettings): NodeJS.ProcessEnv {
  const envs: NodeJS.ProcessEnv[] = [];
  const sup = new SimPeerSupervisor({
    settings, wsUrl: () => 'ws://127.0.0.1:9/ws', password: 'pw', now: () => 1_000_000,
    spawner: (_key, env) => { envs.push(env); return new FakeChild() as unknown as ChildProcess; },
  });
  sup.ensure('world');
  assert.equal(envs.length, 1);
  return envs[0]!;
}

test('[simPeer] farAi is off by default, with distance 3500 and every 2', () => {
  const dir = tmpDir('farai-');
  try {
    writeFileSync(join(dir, 'config.toml'), '');
    const c = loadConfig(dir);
    assert.equal(c.simPeer.farAi, false);
    assert.equal(c.simPeer.farAiDistance, 3500);
    assert.equal(c.simPeer.farAiEvery, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('[simPeer] farAi keys parse and are validated', () => {
  const dir = tmpDir('farai-');
  try {
    writeFileSync(join(dir, 'config.toml'), '');
    const c = loadConfig(dir, { simPeer: { farAi: true, farAiDistance: 5000, farAiEvery: 4 } });
    assert.equal(c.simPeer.farAi, true);
    assert.equal(c.simPeer.farAiDistance, 5000);
    assert.equal(c.simPeer.farAiEvery, 4);
    assert.equal(loadConfig(dir, { simPeer: { farAiDistance: FAR_AI_MIN_DISTANCE } }).simPeer.farAiDistance, FAR_AI_MIN_DISTANCE);
    assert.equal(loadConfig(dir, { simPeer: { farAiDistance: PROCESSING_RANGE_UNITS } }).simPeer.farAiDistance, PROCESSING_RANGE_UNITS);
    // Under the floor a player would watch the decimated walkers; beyond the processing range
    // nothing runs AI at all, so the value would only hide a typo.
    assert.throws(() => loadConfig(dir, { simPeer: { farAiDistance: 500 } }), /farAiDistance/);
    assert.throws(() => loadConfig(dir, { simPeer: { farAiDistance: PROCESSING_RANGE_UNITS + 1 } }), /farAiDistance/);
    for (const bad of [1, 5, 2.5]) assert.throws(() => loadConfig(dir, { simPeer: { farAiEvery: bad } }), /farAiEvery/, String(bad));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the peer is always told: OPENMW_MP_FAR_AI 0 by default, 1 with the distance and every when on', () => {
  const off = spawnEnv(BASE);
  assert.equal(off.OPENMW_MP_FAR_AI, '0');
  assert.equal(off.OPENMW_MP_FAR_AI_DISTANCE, '3500');
  assert.equal(off.OPENMW_MP_FAR_AI_EVERY, '2');
  assert.equal(spawnEnv({ ...BASE, farAi: false }).OPENMW_MP_FAR_AI, '0');
  const on = spawnEnv({ ...BASE, farAi: true, farAiDistance: 4200, farAiEvery: 3 });
  assert.equal(on.OPENMW_MP_FAR_AI, '1');
  assert.equal(on.OPENMW_MP_FAR_AI_DISTANCE, '4200');
  assert.equal(on.OPENMW_MP_FAR_AI_EVERY, '3');
});

test('a loaded config reaches the peer unchanged (server.ts hands config.simPeer to the supervisor)', () => {
  const dir = tmpDir('farai-');
  try {
    writeFileSync(join(dir, 'config.toml'), '');
    const c = loadConfig(dir, { simPeer: { farAi: true, farAiDistance: 6000, farAiEvery: 4 } });
    // The deployment keys (binary, dirs, caps) are the fake ones; the far-AI keys are the loaded ones.
    const env = spawnEnv({ ...c.simPeer, ...BASE });
    assert.equal(env.OPENMW_MP_FAR_AI, '1');
    assert.equal(env.OPENMW_MP_FAR_AI_DISTANCE, '6000');
    assert.equal(env.OPENMW_MP_FAR_AI_EVERY, '4');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// The engine cannot be built in this suite, so the contract is pinned by reading its source: the
// names it reads are the names the supervisor sets, it is gated on the sim peer (a browser client
// never decimates, whatever its environment), and its floor matches the server's.
const MECH = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwmechanics');
test('engine contract: env names, the sim-peer gate, the floor', { skip: !existsSync(join(MECH, 'farai.hpp')) && 'openmw/ sources absent (image build)' }, () => {
  const actors = readFileSync(join(MECH, 'actors.cpp'), 'utf8');
  const farai = readFileSync(join(MECH, 'farai.hpp'), 'utf8');
  for (const name of ['OPENMW_MP_FAR_AI', 'OPENMW_MP_FAR_AI_DISTANCE', 'OPENMW_MP_FAR_AI_EVERY'])
    assert.ok(actors.includes(`std::getenv("${name}")`), `actors.cpp reads ${name}`);
  srcMatch(actors, /parseFarAiSettings\(MWMP::isSimPeer\(\),/, 'decimation is gated on the sim peer');
  srcMatch(farai, /s\.mEnabled = simPeer && on != nullptr && std::string_view\(on\) == "1";/);
  srcMatch(farai, new RegExp(`sMinDistance = ${FAR_AI_MIN_DISTANCE}\\.f;`), 'the engine floor is the server floor');
  srcMatch(farai, /float mDistance = 3500\.f;/, 'same default distance');
  srcMatch(farai, /int mEvery = 2;/, 'same default every');
});
