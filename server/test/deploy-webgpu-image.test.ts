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
const skip = existsSync(build) && existsSync(verify) && existsSync(join(repo, 'wasm-build', 'webgpu', 'wgsl-pack.mjs')) ? {} : { skip: 'deploy/ or wasm-build/ is not part of the server image' };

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
async function verifyEngine(shaders: number, env: Record<string, string> = {}, also: string[] = [], copies?: string, named = '0123456789ab') {
  const { packModules } = await import(join(repo, 'wasm-build', 'webgpu', 'wgsl-pack.mjs'));
  const dir = tmpDir('verify-webgpu-');
  const srv = join(dir, 'srv'), v = '0123456789ab', e = join(srv, 'e', v), bin = join(dir, 'bin');
  for (const d of [e, join(srv, 'demo', 'x'), bin]) mkdirSync(d, { recursive: true });
  writeFileSync(join(srv, 'engine-version.txt'), v + '\n');
  writeFileSync(join(srv, 'index.html'), `<script>\nvar __ENGINE_VER = "${named}";\n</script>`);
  const files = ['/openmw.cfg', '/icu/icudt68l.dat', '/resources/shaders/wgsl/fallback.idx', ...(shaders ? ['/resources/shaders/wgsl/modules.pack'] : [])];
  const names = Array.from({ length: shaders }, (_, i) => `${i.toString(16).padStart(16, '0')}.frag.wgsl`).concat(also);
  const pack: Buffer = packModules(names.flatMap((n) => [[n, Buffer.from('fn main() {}\n')], [`${n}.reflect`, Buffer.from('omw-wgsl-reflect 1\n')]]));
  const STAMP = '0f1e2d3c4b5a6978\n', head = Buffer.from('before'); // content.hash, somewhere in openmw.data
  const hash = `,{filename:"/resources/shaders/wgsl/content.hash",start:${head.length},end:${head.length + STAMP.length}}`;
  if (copies !== undefined) writeFileSync(join(srv, 'gen-wgsl.txt'), `omw-gen-wgsl 1 ${copies} 2 3\np a b\n`);
  writeFileSync(join(e, 'openmw.js'), `loadPackage({files:[${files.map((f) => `{filename:"${f}",start:0,end:1}`).join(',')}${shaders ? hash : ''}]});`);
  writeFileSync(join(e, 'openmw.data'), Buffer.concat([head, Buffer.from(STAMP), Buffer.from([0, 255, 97]), Buffer.from("require('scripts.mp.buildflags')\n"), shaders ? pack : Buffer.alloc(0), Buffer.from('0\t00000000000000aa\tcompatibility/objects.frag|x=1\n')]));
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

test('verify-images.sh refuses an engine without WebGPU shaders, and one with only a few', skip, async () => {
  const good = await verifyEngine(533);
  assert.equal(good.status, 0, good.out);
  srcMatch(good.out, /ok {3}WebGPU: 533 baked shader files/);
  for (const n of [0, 12]) {
    const bad = await verifyEngine(n);
    assert.equal(bad.status, 1, `${n} shaders must not pass: ${bad.out}`);
    srcMatch(bad.out, /FAIL .*WebGPU/);
  }
  // OT3-1865: the names are read out of the pack now; the shaders Windows refuses are still found.
  const old = await verifyEngine(533, {}, ['6054c91f3902cb9e.frag.wgsl']);
  assert.equal(old.status, 1, old.out);
  srcMatch(old.out, /FAIL .*FXC-rejected WGSL 6054c91f3902cb9e/);
});

// OT3-2589: ?wgen=1 takes only shader copies of the image's own bake; the wrong ones would only show as "nothing new drawn".
test('verify-images.sh says whether the copies for ?wgen=1 are of this bake; it never refuses for them', skip, async () => {
  const same = await verifyEngine(533, {}, [], '0f1e2d3c4b5a6978');
  assert.equal(same.status, 0, same.out);
  srcMatch(same.out, /^ok {3}shader copies for \?wgen=1 of the same bake/m);
  for (const [copies, told] of [['ffffffffffffffff', 'ffffffffffffffff'], [undefined, 'missing']] as const) {
    const r = await verifyEngine(533, {}, [], copies);
    assert.equal(r.status, 0, r.out);
    srcMatch(r.out, new RegExp(`^WARN no shader copies of this bake for \\?wgen=1 \\(image: 0f1e2d3c4b5a6978, \\S*/srv/gen-wgsl.txt: ${told}\\)`, 'm'));
  }
});

test('OT3-3656: verify-images.sh refuses a page that names another engine than the one in the image', skip, async () => {
  const r = await verifyEngine(533, {}, [], undefined, 'ba9876543210');
  assert.equal(r.status, 1, r.out); srcMatch(r.out, /FAIL index\.html does not name the engine 0123456789ab/);
});

test('verify-images.sh: OMW_WEBGPU=0 says the WebGL2-only engine is meant', skip, async () => {
  const r = await verifyEngine(0, { OMW_WEBGPU: '0' });
  assert.equal(r.status, 0, r.out);
});

// OT3-2139: the live tables stamp says "8093645c32aa-dirty": hotfix 13 was built from a tree with changes that
// are in no commit, and build-prod.sh only wrote it down.
test('OT3-3656: build-prod.sh refuses a tree whose commit git cannot name', skip, () => {
  const dir = tmpDir('build-nogit-'), tree = join(dir, 'tree'), bin = join(dir, 'bin');
  mkdirSync(bin); mkdirSync(tree); cpSync(join(repo, 'deploy'), join(tree, 'deploy'), { recursive: true }); writeFileSync(join(tree, 'Dockerfile'), 'FROM scratch\n');
  writeFileSync(join(bin, 'docker'), '#!/bin/sh\necho DOCKER-REACHED\nexit 7\n'); chmodSync(join(bin, 'docker'), 0o755);
  const r = spawnSync('bash', [join(tree, 'deploy', 'build-prod.sh'), '--only', 'peer'], { encoding: 'utf8',
    env: { ...process.env, GIT_CEILING_DIRECTORIES: dir, PATH: `${bin}:${process.env.PATH}`, MWDATA_DIR: dir, MIN_FREE_GB: '0', LOCK: join(dir, 'lock'), ALLOW_DIRTY: '' } });
  assert.notEqual(r.status, 0); srcNoMatch(r.stdout, /DOCKER-REACHED/); srcMatch(r.stdout + r.stderr, /git does not say which commit/);
});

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
