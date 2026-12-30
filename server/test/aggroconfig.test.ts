// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1077: [aggro] reaches the sim peer. The config parses with the defaults the engine uses,
// refuses what the engine would clamp, and every key rides OPENMW_MP_AGGRO, always set; the engine's
// own parser (mwmp/aggro.cpp, host c++) applies every key of that string and nothing is lost.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { EventEmitter } from 'node:events';
import { spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config';
import { SimPeerSupervisor, type SimPeerSettings } from '../src/core/simpeer';
import { AGGRO_BOUNDS, AGGRO_DEFAULTS, aggroSpec, type AggroSettings } from '../src/core/aggro';
import { isPeerTriageLine } from '../src/core/triage';
import { tmpDataDir } from './helpers';

const SETTINGS: SimPeerSettings = {
  enabled: true, binary: '/fake/openmw', configDir: '/fake/cfg', userDataDir: '/fake/user', startCell: 'Seyda Neen',
  maxPeers: 2, idleReapMs: 60_000, startTimeoutMs: 120_000, restartBackoffMs: 15_000,
};

function spawnEnv(aggro?: AggroSettings): NodeJS.ProcessEnv {
  const envs: NodeJS.ProcessEnv[] = [];
  const sup = new SimPeerSupervisor({
    settings: { ...SETTINGS },
    wsUrl: () => 'ws://127.0.0.1:9/ws',
    password: 'pw',
    ...(aggro ? { aggro } : {}),
    spawner: (_key, env) => {
      envs.push(env);
      return Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), pid: 1, kill: () => true }) as unknown as ChildProcess;
    },
  });
  sup.ensure('world');
  assert.equal(envs.length, 1);
  return envs[0]!;
}

test('[aggro]: on by default with the engine\'s defaults (config.default.toml states the same values)', () => {
  const cfg = loadConfig(tmpDataDir());
  assert.deepEqual(cfg.aggro, { ...AGGRO_DEFAULTS });
  assert.equal(cfg.aggro.enabled, true);
});

test('[aggro]: overrides parse; out-of-range numbers and ranged < melee are refused at boot', () => {
  const dir = tmpDataDir();
  const c = loadConfig(dir, { aggro: { enabled: false, heal: 0.25, melee: 1.2, ranged: 1.5, resetHeal: false } });
  assert.equal(c.aggro.enabled, false);
  assert.equal(c.aggro.heal, 0.25);
  assert.equal(c.aggro.melee, 1.2);
  assert.equal(c.aggro.ranged, 1.5);
  assert.equal(c.aggro.resetHeal, false);
  for (const [k, [lo, hi]] of Object.entries(AGGRO_BOUNDS)) {
    assert.throws(() => loadConfig(dir, { aggro: { [k]: lo - 1 } }), new RegExp(`\\[aggro\\] ${k}`), `${k} below ${lo}`);
    assert.throws(() => loadConfig(dir, { aggro: { [k]: hi + 1 } }), new RegExp(`\\[aggro\\] ${k}`), `${k} above ${hi}`);
  }
  assert.throws(() => loadConfig(dir, { aggro: { melee: 1.5, ranged: 1.2 } }), /\[aggro\] ranged/);
});

test('sim peer: [aggro] reaches the spawner as OPENMW_MP_AGGRO, every key, always set', () => {
  const dflt = spawnEnv().OPENMW_MP_AGGRO;
  assert.equal(dflt, aggroSpec(AGGRO_DEFAULTS), 'absent = the defaults, stated');
  srcMatch(dflt!, /^enabled=1;damage=1;magic=1;heal=0\.5;buff=4;first=5;near=5;pull=1;melee=1\.1;ranged=1\.3;meleeRange=320;leash=4096;decay=0\.25;forget=10;resetHeal=1$/);
  const off = spawnEnv({ ...AGGRO_DEFAULTS, enabled: false, heal: 0.75 }).OPENMW_MP_AGGRO!;
  srcMatch(off, /(^|;)enabled=0(;|$)/);
  srcMatch(off, /(^|;)heal=0\.75(;|$)/);
});

test('OT3-3409: [aggro] hirelings: nobody by default, named ones ride the same string, what would break the string is refused', () => {
  assert.deepEqual(loadConfig(tmpDataDir()).aggro.hirelings, []);
  assert.equal(aggroSpec(AGGRO_DEFAULTS).includes('hired'), false, 'without a name the peer hears what it heard before');
  const c = loadConfig(tmpDataDir(), { aggro: { hirelings: [' Calvus Horatius', 'rat_pack_rerlas'] } });
  srcMatch(spawnEnv(c.aggro).OPENMW_MP_AGGRO!, /;resetHeal=1;hired=calvus horatius,rat_pack_rerlas$/);
  for (const bad of ['', 'a,b', 'a;enabled=0', 'x'.repeat(65)]) {
    assert.throws(() => loadConfig(tmpDataDir(), { aggro: { hirelings: [bad] } }), /\[aggro\] hirelings/, JSON.stringify(bad.slice(0, 20)));
  }
});

test('OT3-1077: the per-blow "aggro hit:" line is triage-only; switches, drops and resets are not', () => {
  assert.equal(isPeerTriageLine('[mp] aggro hit: mudcrab ref=0:341046 pid=3 +4 threat=19 target=pid=3'), true);
  assert.equal(isPeerTriageLine('[mp] combat way: "nix-hound" navmesh at -24223,57791'), true, 'finding 1750: kept off a real server');
  assert.equal(isPeerTriageLine('[mp] aggro target: mudcrab ref=0:341046 -> pid=4 (25) over pid=3 (19) [pid=4:25.0* pid=3:19.0]'), false);
  assert.equal(isPeerTriageLine('[mp] aggro drop: mudcrab ref=0:341046 pid=4 (left)'), false);
  assert.equal(isPeerTriageLine('[mp] aggro reset: mudcrab ref=0:341046 fights=0 healed=1'), false);
});

// The contract across the language line: the engine's parser applies every key the server sends.
const MWMP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwmp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
test('OT3-1077: mwmp/aggro.cpp parseTunables applies every key of OPENMW_MP_AGGRO (host c++)',
  !existsSync(join(MWMP, 'aggro.cpp')) ? { skip: 'openmw/ is not part of the server image' } : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {},
  () => {
    const spec = aggroSpec({ ...AGGRO_DEFAULTS, enabled: false, heal: 0.25, leash: 2048, resetHeal: false, hirelings: ['calvus horatius', 'rat_pack_rerlas'] });
    const out = tmpDir('omw-aggrocfg-');
    try {
      const src = join(out, 'main.cpp');
      const exe = join(out, 'main');
      writeFileSync(src, `#include "aggro.hpp"
#include <cstdio>
int main(int argc, char** argv) {
  MWMP::Aggro::Tunables t;
  const int n = MWMP::Aggro::parseTunables(argc > 1 ? argv[1] : "", t);
  std::printf("%d %d %g %g %d %s\\n", n, t.enabled ? 1 : 0, t.heal, t.leash, t.resetHeal ? 1 : 0, t.hired.size() == 2 ? t.hired[0].c_str() : "?");
  return 0;
}
`);
      const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Werror', '-I', MWMP, '-o', exe, src, join(MWMP, 'aggro.cpp')], { encoding: 'utf8' });
      assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
      const run = spawnSync(exe, [spec], { encoding: 'utf8', timeout: 30_000 });
      assert.equal(run.stdout.trim(), `${spec.split(';').length} 0 0.25 2048 0 calvus horatius`, `spec: ${spec}`);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
