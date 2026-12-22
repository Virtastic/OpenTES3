// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1291: TWO SKIES OVER ONE PLACE. The engine forgets every region's weather each 20 hours of the
// character's own clock, which a rest moves for that player alone (OT3-1096), and rolled a new one: rain for the
// one who had rested, sun for the friend beside them, until the region's holder spoke again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const app = join(root, 'openmw', 'apps', 'openmw');
const hostTest = join(root, 'wasm-build', 'weatherexpiry-hosttest', 'test.cpp');
const here = existsSync(join(app, 'mwworld', 'weather.cpp')) && existsSync(hostTest);
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = here && hasGxx ? {} : { skip: here ? 'no host g++' : 'openmw/ is not part of the server image' };

const cut = (file: string, from: string, to: string): string => {
  const src = readFileSync(join(app, file), 'utf8');
  const at = src.indexOf(from), end = src.indexOf(to, at + 1);
  assert.ok(at > 0 && end > at, `${from.trim()} is in ${file}`);
  return src.slice(at, end);
};

test('1291: a client keeps the weather it was told until it is told another', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'weatherexpiry-'));
  try {
    writeFileSync(join(dir, 'expiry.inc'), cut('mwworld/weather.cpp', '    inline bool WeatherManager::updateWeatherTime()', '    inline bool WeatherManager::updateWeatherRegion('));
    writeFileSync(join(dir, 'rolled.inc'), cut('mwmp/puppets.cpp', '    static std::vector<ESM::RefId> sRolledRegions;', '    // end rolled regions'));
    const exe = join(dir, 't');
    const cc = spawnSync('g++', ['-std=c++20', '-O1', '-Wall', '-I', dir, hostTest, '-o', exe], { encoding: 'utf8', maxBuffer: 1 << 20 });
    assert.equal(cc.status, 0, `does not compile: ${String(cc.stderr).split('\n').filter((l) => l.includes('error')).slice(0, 5).join('\n')}`);
    const out = String(spawnSync(exe, [], { encoding: 'utf8' }).stdout ?? '');
    assert.deepEqual(out.split('\n').filter((l) => l.startsWith('FAIL')), []);
    srcMatch(out, /0 failure\(s\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
