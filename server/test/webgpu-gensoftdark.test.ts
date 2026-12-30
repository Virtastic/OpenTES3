// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2591, OT3-2576 with OT3-1249: a light that darkens softly (?softdark=1) has an ambient below zero and takes a share of the room's
// own light (lib/light/util.glsl darkShare). On the new WebGPU path it must stay in its cell, never have a map, and never go through a
// shadow. Read here from the shaders as they stand in the tree, not from a bake: a few are expanded, translated and rewritten as the
// engine does it. Needs the shader tools (GLSLANG, NAGA, OMW_SHADER_EXPAND or .tools). Nothing here runs on a graphics card.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..'), WG = join(ROOT, 'wasm-build', 'webgpu');
const here = existsSync(join(WG, 'gen', 'gen_lampshadow.hpp')) && existsSync(join(ROOT, 'openmw', 'files', 'shaders')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const CXX = process.env['CXX'] || 'c++';
/* eslint-disable @typescript-eslint/no-explicit-any */

test('in the shader it leaves the loop before the lamp\'s light and its shadow are made, and the engine marks it', here, () => {
  for (const tree of [['openmw', 'files'], ['fsroot', 'resources']]) {
    const read = (f: string) => readFileSync(join(ROOT, ...tree, 'shaders', 'lib', f), 'utf8');
    const util = read('light/util.glsl'), frag = read('core/lighting_fragment_impl.glsl');
    const loops = [util.slice(util.indexOf('void calcPointLighting(')), frag.slice(frag.indexOf('void doLightingPbr('))];
    for (const [i, t] of loops.entries()) {
      const dark = t.search(/if \(light\.ambient\.x < 0\.0\)\s*\{[^}]*darkShare\([^}]*(?:return|continue);\s*\}/), fade = t.indexOf('clusterFade(');
      assert.ok(dark > 0 && fade > dark, `${tree[0]}, loop ${i}: the darkening stands before the fade`);
    }
    assert.doesNotMatch(/float darkShare\([\s\S]*?\n\}/.exec(util)![0], /clusterFade/);
  }
  const osg = readFileSync(join(WG, 'osg', 'gen_frame_osg.cpp'), 'utf8');
  assert.match(osg, /if \(light->getDiffuse\(\)\.x\(\) < 0\.f \|\| light->getAmbient\(\)\.x\(\) < 0\.f\)[^\n]*\n\s+now\.flags \|= Light_Negative;/);
});

test('the shaders of the tree as they are now take cells and lamp shadows, and naga accepts both', { ...here, timeout: 300_000 }, async (t) => {
  const p: any = await import(join(WG, 'permutations.mjs')), b: any = await import(join(WG, 'wgsl-bake.mjs')), g: any = await import(join(WG, 'gen', 'gen-wgsl.mjs'));
  const tools = b.findTools(), expand = process.env['OMW_SHADER_EXPAND'] ?? p.EXPAND_BIN;
  if (!tools.glslang || !tools.naga || !existsSync(expand)) { t.skip('no glslang, naga or shader_expand here'); return; }
  if (spawnSync(CXX, ['--version']).status !== 0) { t.skip(`no host C++ compiler (${CXX})`); return; }
  const dir = tmpDir('omw-gensoftdark-');
  try {
    const exe = join(dir, 'shadow'), spec = join(dir, 'spec'), out = join(dir, 'out');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-o', exe, join(WG, 'test', 'gen_lampshadow_test.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 3000));
    const wanted: Record<string, string> = { 'objects diffuse': 'solid', 'terrain base layer': 'ground' };
    const perms = p.permutations().filter((x: any) => x[0].endsWith('.frag') && !x[4] && wanted[x[2]]);
    assert.equal(perms.length, 2, perms.map((x: any) => x[2]).join());
    let tried = 0;
    for (const pbr of ['0', '1']) {
      const globals = p.GLOBAL_DEFINE_SETS.find((s: any) => s.pbrLite === pbr);
      writeFileSync(spec, p.specText(globals, perms));
      const x = spawnSync(expand, [`${b.SHADER_DIR}/`, spec, out], { encoding: 'utf8' });
      assert.equal(x.status, 0, x.stderr.slice(0, 2000));
      for (const e of p.parseExpandOutput(readFileSync(out))) {
        const label = perms[e.index][2] as string, id = `${label}, pbr ${pbr}`;
        const r = await b.translate({ hash: b.hashSource(e.source), stage: 'frag', source: e.source, template: `compatibility/${perms[e.index][0]}` }, tools, dir);
        assert.ok(r.wgsl, `${id}: ${r.step}: ${r.error}`);
        const copy: string = g.genModule(b.compactWgsl(r.wgsl), 'frag', wanted[label]).wgsl;
        assert.match(copy, /^fn darkShare_/m, `${id}: this is not the new text`);
        const a = join(dir, 'a.wgsl'), to = join(dir, 'b');
        writeFileSync(a, copy);
        const w = spawnSync(exe, ['wgsl', a, to], { encoding: 'utf8' });
        assert.equal(w.status, 0, `${id}: ${w.stdout}${w.stderr}`);
        for (const kind of ['list', 'cell']) {
          const now = readFileSync(`${to}.${kind}.wgsl`, 'utf8');
          const v = spawnSync(tools.naga, [`${to}.${kind}.wgsl`], { encoding: 'utf8' });
          assert.equal(v.status, 0, `${id} (${kind}): naga refuses it: ${v.stderr.slice(0, 1500)}`);
          assert.equal(now.split('gen_lampShadow(').length - 1, 2, `${id} (${kind}): made once and asked in one place`);
          const body = now.split(/^(?=fn )/m).find((f) => /= darkShare_\w*\(/.test(f))!;
          assert.ok(body.search(/= darkShare_\w*\(/) < body.search(/= clusterFade_\w*\(/), `${id} (${kind}): it darkens before a shadow is asked for`);
          tried++;
        }
      }
    }
    assert.equal(tried, 8);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
