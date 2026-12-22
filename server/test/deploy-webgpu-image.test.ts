// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2124: WebGPU is every browser's default since 2026-12-09 ([renderer] webgpu = "default"), but
// deploy/build-prod.sh run as AGENTS.md documents it built the engine WITHOUT WebGPU (nobody had set
// OMW_WEBGPU), and deploy/lib/verify-images.sh let it through. The first half runs the real
// build-prod.sh in a dry run; the second runs the real image check on a made-up /srv.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = join(import.meta.dirname, '..', '..');
const build = join(repo, 'deploy', 'build-prod.sh');
const verify = join(repo, 'deploy', 'lib', 'verify-images.sh');
const skip = existsSync(build) && existsSync(verify) ? {} : { skip: 'deploy/ is not part of the server image' };

function dryBuild(env: Record<string, string> = {}, args: string[] = []) {
  const e: NodeJS.ProcessEnv = { ...process.env, MWDATA_DIR: '/tmp', MIN_FREE_GB: '0', ...env };
  if (!('OMW_WEBGPU' in env)) delete e.OMW_WEBGPU;
  const r = spawnSync('bash', [build, '--dry-run', ...args], { encoding: 'utf8', env: e });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
const engineLine = (out: string) => out.split('\n').find((l) => / docker build /.test(l) && /TEST_HOOKS=0/.test(l))!;
const peerLine = (out: string) => out.split('\n').find((l) => / docker build /.test(l) && /--target tier2/.test(l))!;

test('build-prod.sh as documented builds the WebGPU engine, and bakes its shaders first', skip, () => {
  const out = dryBuild();
  srcMatch(engineLine(out), /--build-arg OMW_WEBGPU=1 /);
  srcMatch(peerLine(out), /--build-arg OMW_WEBGPU=1 /);
  const bake = out.search(/^\+ node .*wgsl-bake\.mjs/m);
  assert.ok(bake > 0 && bake < out.indexOf(engineLine(out)), 'the shader bake runs before the engine build');
});

test('OMW_WEBGPU=0 builds the WebGL2-only engine on purpose, with no shader bake', skip, () => {
  const out = dryBuild({ OMW_WEBGPU: '0' });
  srcMatch(engineLine(out), /--build-arg OMW_WEBGPU=0 /);
  srcNoMatch(out, /^\+ node .*wgsl-bake\.mjs/m);
});

/** verify_engine_image for real: `docker run ... sh -c SCRIPT` runs SCRIPT here, on a fake /srv. */
function verifyEngine(shaders: number, env: Record<string, string> = {}) {
  const dir = tmpDir('verify-webgpu-');
  const srv = join(dir, 'srv'), v = '0123456789ab', e = join(srv, 'e', v), bin = join(dir, 'bin');
  for (const d of [e, join(srv, 'demo', 'x'), bin]) mkdirSync(d, { recursive: true });
  writeFileSync(join(srv, 'engine-version.txt'), v + '\n');
  const files = ['/openmw.cfg', '/icu/icudt68l.dat',
    ...Array.from({ length: shaders }, (_, i) => `/resources/shaders/wgsl/${i.toString(16).padStart(16, '0')}.frag.wgsl`)];
  writeFileSync(join(e, 'openmw.js'), `loadPackage({files:[${files.map((f) => `{filename:"${f}",start:0,end:1}`).join(',')}]});`);
  writeFileSync(join(e, 'openmw.data'), "require('scripts.mp.buildflags')\n");
  for (const f of ['openmw-demo.js', 'openmw-demo.data']) writeFileSync(join(srv, 'demo', 'x', f), 'x');
  writeFileSync(join(bin, 'docker'), `#!/usr/bin/env bash
while [ $# -gt 0 ]; do case "$1" in -e) export "$2"; shift 2 ;; -c) exec sh -c "\${2//\\/srv/$FAKE_SRV}" ;; *) shift ;; esac; done
exit 9
`);
  chmodSync(join(bin, 'docker'), 0o755);
  const penv: NodeJS.ProcessEnv = { ...process.env, ...env, PATH: `${bin}:${process.env.PATH}`, FAKE_SRV: srv };
  if (!('OMW_WEBGPU' in env)) delete penv.OMW_WEBGPU;
  const r = spawnSync('bash', ['-c', `set -euo pipefail; run() { "$@"; }; . '${verify}'; verify_engine_image opentes3:prod`], { encoding: 'utf8', env: penv });
  return { status: r.status, out: r.stdout + r.stderr };
}

test('verify-images.sh refuses an engine without WebGPU shaders, and one with only a few', skip, () => {
  const good = verifyEngine(533);
  assert.equal(good.status, 0, good.out);
  srcMatch(good.out, /ok {3}WebGPU: 533 baked shader files/);
  for (const n of [0, 12]) {
    const bad = verifyEngine(n);
    assert.equal(bad.status, 1, `${n} shaders must not pass: ${bad.out}`);
    srcMatch(bad.out, /FAIL .*WebGPU/);
  }
});

test('verify-images.sh: OMW_WEBGPU=0 says the WebGL2-only engine is meant', skip, () => {
  const r = verifyEngine(0, { OMW_WEBGPU: '0' });
  assert.equal(r.status, 0, r.out);
});

// OT3-2139: the live tables stamp says "8093645c32aa-dirty": hotfix 13 was built from a tree with changes that
// are in no commit, and build-prod.sh only wrote it down.
test('build-prod.sh refuses a tree with uncommitted changes to tracked files; ALLOW_DIRTY=1 insists', skip, () => {
  const dir = tmpDir('build-dirty-');
  const tree = join(dir, 'tree'), bin = join(dir, 'bin');
  mkdirSync(bin); mkdirSync(tree);
  cpSync(join(repo, 'deploy'), join(tree, 'deploy'), { recursive: true });
  writeFileSync(join(tree, 'Dockerfile'), 'FROM scratch\n');
  const git = (...a: string[]) => assert.equal(spawnSync('git', ['-C', tree, '-c', 'user.name=t', '-c', 'user.email=t@example.org', ...a], { encoding: 'utf8' }).status, 0, a.join(' '));
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'x');
  // docker stops the run at the first build: reaching it is what "went on" means here.
  writeFileSync(join(bin, 'docker'), '#!/bin/sh\necho DOCKER-REACHED\nexit 7\n'); chmodSync(join(bin, 'docker'), 0o755);
  const go = (env: Record<string, string> = {}) => {
    const r = spawnSync('bash', [join(tree, 'deploy', 'build-prod.sh'), '--only', 'peer'], { encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MWDATA_DIR: dir, MIN_FREE_GB: '0', LOCK: join(dir, 'lock'), ALLOW_DIRTY: '', ...env } });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  srcMatch(go().out, /DOCKER-REACHED/, 'a clean tree builds');
  writeFileSync(join(tree, 'untracked.txt'), 'x');
  srcMatch(go().out, /DOCKER-REACHED/, 'an untracked file (game data, shader bake) is no change');
  writeFileSync(join(tree, 'Dockerfile'), 'FROM scratch\n# changed\n');
  const bad = go();
  assert.notEqual(bad.status, 0);
  srcNoMatch(bad.out, /DOCKER-REACHED/);
  srcMatch(bad.out, /uncommitted changes[\s\S]*Dockerfile/);
  srcMatch(go({ ALLOW_DIRTY: '1' }).out, /DOCKER-REACHED/);
});
