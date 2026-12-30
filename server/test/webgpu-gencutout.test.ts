// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2589, OT3-2592: leaves, fences and other cut-outs on the new WebGPU path (?wgen=1&wgencut=1). Their shader copies are made as the
// solid statics' are and stand in a file of their own; without the switch no such shape is claimed. The baked part needs a folder of
// modules (OMW_GEN_BAKED=<folder of modules>:<corpus>); in a bake from before OT3-2593 the mark @invariant is put on here first.
// Nothing here runs on a graphics card.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..'), WG = join(ROOT, 'wasm-build', 'webgpu');
const GEN = join(WG, 'gen', 'gen-wgsl.mjs');
const CXX = process.env['CXX'] || 'c++';
const here = existsSync(GEN) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const haveCxx = existsSync(GEN) && spawnSync(CXX, ['--version']).status === 0;
const cxx = !existsSync(GEN) ? here : haveCxx ? {} : { skip: `no host C++ compiler (${CXX})` };
const [OUT = join(WG, 'wgsl', 'out'), CORPUS = join(WG, 'wgsl', 'corpus.host.json')] = process.env['OMW_GEN_BAKED']?.split(':') ?? [];
const baked = existsSync(GEN) && existsSync(OUT) && existsSync(CORPUS) ? {} : { skip: 'no baked modules here (OMW_GEN_BAKED)' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const load = async (): Promise<Any> => import(GEN);
const src = (...p: string[]) => readFileSync(join(WG, ...p), 'utf8');

const FLAGS = ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined', '-fno-sanitize-recover=all'];
function program<T>(use: (exe: string, dir: string) => T): T {
  const dir = tmpDir('omw-gencutout-');
  try {
    const r = spawnSync(CXX, [...FLAGS, '-o', join(dir, 'x'), join(WG, 'test', 'gen_cutout_test.cpp')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr.slice(0, 3000));
    return use(join(dir, 'x'), dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('the switch, the state and the material of a cut-out', cxx, () => {
  program((exe) => {
    const r = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 0, r.stdout.slice(-2000) + r.stderr.slice(0, 2000));
  });
});

test('which programs are cut-outs: tested, not blended, no coverage', here, async () => {
  const g = await load();
  const source = (hash: string, more: Record<string, string>) => {
    const d = { alphaFunc: '516', adjustCoverage: '1', alphaToCoverage: '0', additiveBlending: '0', particle: '0', softParticles: '0', parallax: '0', normalMap: '0', specularMap: '0', ...more };
    return { hash, template: 'compatibility/objects.frag', labels: ['objects'], key: ['objects', ...Object.entries(d).map(([k, v]) => `${k}=${v}`)].join('|') };
  };
  const corpus = { sources: [
    source('leaf', {}), source('geq', { alphaFunc: '518' }), source('solid', { alphaFunc: '519', adjustCoverage: '0' }), source('blended', { adjustCoverage: '0' }),
    source('coverage', { alphaToCoverage: '1' }), source('added', { additiveBlending: '1' }), source('spark', { particle: '1' }), source('oldnormals', { normalMap: '1' }),
    { ...source('ground', {}), template: 'compatibility/terrain.frag' },
  ], programs: ['leaf', 'geq', 'solid', 'blended', 'coverage', 'added', 'spark', 'oldnormals', 'ground'].map((f) => ['v', f]) };
  const { takesCutout }: Any = await import(join(WG, 'gen', 'gen-cutout.mjs'));
  assert.deepEqual(g.solidPrograms(corpus, takesCutout).map((p: string[]) => p[1]), ['leaf', 'geq']);
  assert.deepEqual(g.solidPrograms(corpus).map((p: string[]) => p[1]), ['solid'], 'the statics\' list is what it was');
});

const fns = (t: string) => t.slice(t.search(/^(?:fn |@(?:vertex|fragment))/m));
test('every baked module of a cut-out has its copy, function for function, with its test', baked, async (t) => {
  const g = await load(), { checkPrograms, findTools, withInvariantPosition }: Any = await import(join(WG, 'wgsl-bake.mjs'));
  let old = 0;
  const read = (f: string) => {
    const s = readFileSync(join(OUT, f), 'utf8');
    if (!f.endsWith('.vert.wgsl') || s.includes('@invariant')) return s;
    ++old;
    return withInvariantPosition(s); // as the bake does it now
  };
  const corpus = JSON.parse(readFileSync(CORPUS, 'utf8')), r = g.genAll(corpus, read, 'cutout'), solid = g.genAll(corpus, read);
  assert.ok(r.programs.length >= 20, `${r.programs.length} programs`);
  for (const why of r.left.keys()) assert.match(why, /^(?:reads (?:glowMap|darkMap|envMap|bumpMap|glossMap)|a texture that moves|no place left between the stages)/, why);
  const both = new Set(solid.programs.map((p: string[]) => p[1]));
  assert.ok(!r.programs.some((p: string[]) => both.has(p[1]!)), 'no program is in both files');
  let same = 0;
  for (const [id, m] of r.modules) if (g.restored(m.wgsl, read(`${id}.wgsl`)) === fns(read(`${id}.wgsl`))) ++same;
  assert.equal(same, r.modules.size, 'functions byte for byte');
  for (const [, f] of r.programs) {
    const m = r.modules.get(`${f}.frag`).wgsl;
    assert.ok(/\bdiscard;/.test(m) && m.includes('gen_material.alphaRef'), `${f}: its test, with the material's value`);
  }
  const byHash = new Map<string, string>([...r.modules].map(([id, m]: Any) => [id.split('.')[0], m.wgsl]));
  assert.deepEqual(checkPrograms(r.programs, (h: string) => byHash.get(h)).slice(0, 3), [], 'both stages hand over the same');
  const { naga } = findTools();
  if (naga) {
    const dir = tmpDir('omw-cutout-naga-');
    try {
      for (const [id, m] of r.modules) {
        writeFileSync(join(dir, 'm.wgsl'), m.wgsl);
        const n = spawnSync(naga, [join(dir, 'm.wgsl')], { encoding: 'utf8' });
        assert.equal(n.status, 0, `${id}: ${n.stderr.slice(0, 1500)}`);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  if (haveCxx) program((exe, dir) => {
    writeFileSync(join(dir, 'pack'), g.packText(r, 'astamp'));
    const p = spawnSync(exe, ['pack', join(dir, 'pack'), 'astamp'], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(p.status, 0, p.stdout.slice(0, 1500) + p.stderr.slice(0, 1500));
  });
  t.diagnostic(`${r.programs.length} programs, ${r.modules.size} modules, ${naga ? 'all accepted by naga' : 'naga is not here'}${old ? '; an old bake: the mark @invariant was put on here' : ''}`);
});

test('without ?wgencut=1 no cut-out is claimed and no file is asked for', here, () => {
  // one place turns it on: the page's switch
  const glue = src('osg', 'gen_glue.cpp');
  assert.deepEqual(glue.match(/takeCutouts\(/g), ['takeCutouts('], 'once');
  assert.match(glue, /takeCutouts\(EM_ASM_INT\(\{ return [^\n]*\[\?&\]wgencut=1\(&\|#\|\$\)[^\n]*\? 1 : 0; \}\) != 0\);/);
  assert.match(glue, /if \(cutoutsTaken\(\)\)\n\s+fetchPack\(\*mGpu, stamp, Surface::CutOut\);/);
  assert.ok(glue.indexOf('takeCutouts(') < glue.indexOf('SceneUtil::WGen::setHooks(gGlue)'), 'before the first chunk can be made');
  for (const f of ['gen_state_osg.cpp', 'gen_world_osg.cpp', 'gen_ground_osg.cpp']) assert.ok(!src('osg', f).includes('takeCutouts('), f);
  assert.match(src('osg', 'gen_state_osg.cpp'), /ground \|\| !cutoutsTaken\(\) \? nullptr/);
  assert.match(src('gen', 'gen_pack_fetch.cpp'), /surface == Surface::CutOut \? "gen-wgsl\.txt\.cutout\?"/);
  assert.match(src('gen', 'gen-wgsl.mjs'), /\['cutout', 'cut-outs', 'wgencut'\]/);
});
