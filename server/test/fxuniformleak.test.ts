// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: the browser's PostProcessor::update sets its brightness uniforms again on every frame. Each set went into the shader
// settings, a yaml-cpp document that keeps every node ever assigned: some hundred bytes a call, 6 to 7 MB a minute (s2069's hour).

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const HOST = join(ROOT, 'wasm-build', 'fxuniform-hosttest');
const present = existsSync(join(ROOT, 'openmw', 'components', 'fx', 'types.hpp')) && existsSync(HOST);
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;

/** yaml-cpp, fetched and built by wasm-build/nif-hosttest/run.sh, in this checkout or the main one (as pbrlite.test.ts). */
function yamlCache(): string | null {
  const roots = [join(ROOT, '.hosttest')];
  const common = spawnSync('git', ['-C', ROOT, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' });
  if (common.status === 0) roots.push(join(String(common.stdout).trim(), '..', '.hosttest'));
  if (process.env.HOSTTEST_CACHE) roots.unshift(process.env.HOSTTEST_CACHE);
  return roots.find((r) => existsSync(join(r, 'yaml', 'include', 'yaml-cpp', 'yaml.h')) && existsSync(join(r, 'obj', 'libs', '.done'))) ?? null;
}
const cache = present && hasGxx ? yamlCache() : null;
const host = !present ? { skip: 'openmw/ is not part of the server image' } : !hasGxx ? { skip: 'no host g++' }
  : cache ? {} : { skip: 'no yaml-cpp host cache: run ci/capped.sh 4 -- bash wasm-build/nif-hosttest/run.sh once' };

test('a uniform set to the value it holds leaves nothing in the shader settings; changes and new techniques still arrive', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'fxuniform-'));
  try {
    const exe = join(dir, 'fxuniform'), libs = join(cache!, 'obj', 'libs');
    execFileSync('g++', ['-std=c++20', '-O1', '-I', join(HOST, 'stubs'), '-I', join(ROOT, 'openmw'), '-I', join(cache!, 'yaml', 'include'),
      join(HOST, 'test.cpp'), ...readdirSync(libs).filter((f) => f.endsWith('.o') && !f.startsWith('gtest')).map((f) => join(libs, f)), '-o', exe], { stdio: ['ignore', 'pipe', 'pipe'] });
    const run = spawnSync(exe, [join(dir, 'shaders.yaml')], { encoding: 'utf8', maxBuffer: 1 << 20 });
    assert.equal(run.status, 0, String(run.stdout ?? '').slice(0, 2000) + String(run.stderr ?? '').slice(0, 500));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
