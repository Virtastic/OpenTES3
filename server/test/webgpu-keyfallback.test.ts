// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1801 (coverage gap 7): a scene program whose exact WGSL modules the bake lacks draws with the
// nearest baked key of the same template pair and global define set instead of drawing nothing.
// The chooser (FallbackIndex, fallbackDefineSets) is host-tested by scene_logic_test.cpp
// (webgpu-logic.test.ts compiles it); the device code, the bridge and the engine tag only build in an
// OMW_WEBGPU=1 bake, so these guards read their source. Skips when wasm-build/ or openmw/ is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'webgpu');
const SM = join(ROOT, 'openmw', 'components', 'shader', 'shadermanager.cpp');
const opts = existsSync(join(DIR, 'wgpu_scene.cpp')) && existsSync(SM) ? {} : { skip: 'wasm-build/ or openmw/ is not part of the server image' };
const read = (p: string) => readFileSync(join(DIR, p), 'utf8');

test('OT3-1801: ShaderManager tags each web shader with its permutation key; the bridge reads it', opts, () => {
  const sm = readFileSync(SM, 'utf8');
  srcMatch(sm, /#ifdef __EMSCRIPTEN__[\s\S]{0,400}shader->setUserValue\("omwKey", key\);/);
  const br = read('osg/osg_wgpu_bridge.cpp');
  // Finding 1354: a StateSet variant (the character preview's FORCE_OPAQUE) has a key of its own, no longer none.
  srcMatch(br, /sh->getUserValue\("omwKey", info\.key\);\s*if \(!info\.key\.empty\(\)\)\s*info\.key \+= variantKey\(defineStr\);/);
  srcMatch(br, /s\.key = info\.key;/);
});

test('OT3-1801: a draw miss tries the nearest key before skipping; missingModules counts true misses only', opts, () => {
  const sc = read('wgpu_scene.cpp');
  srcMatch(sc, /auto fb = I\.fallbackPair\(draw\.vertex, draw\.fragment, clipHw\);\s*if \(!fb\.first\)\s*\{\s*\+\+I\.stats\.missingModules;\s*return skip\(\);\s*\}\s*\+\+I\.stats\.fallbackDraws;/);
  // the miss line the page turns into a WebGL2 reload (OT3-1787) is printed only when no fallback exists
  srcMatch(sc, /if \(!out\.first\)\s*\{\s*if \(!moduleFor\(v, clipDistances, true\)\)\s*logMiss\(v\);/);
  srcMatch(sc, /logOnce\("fallback:" \+ std::string\(f\.key\),\s*"\[gpu\] wgsl fallback: "/);
  srcMatch(sc, /readFile\(wgslRoot \+ "\/fallback\.idx", text\)/);
  srcMatch(sc, /I\.fallbackByPair\.erase\(it\)/); // forgetObject: a new shader may come back at a freed address
  const page = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  srcMatch(page, /\/\^\\\[gpu\\\] wgsl miss: \(\\S\*\) \(\[0-9a-f\]\{16\}\)\\b\//);
});

test('OT3-1801: the corpus carries [set, hash, key] and the bake writes the translated ones to fallback.idx', opts, async () => {
  const bake = await import(join(DIR, 'wgsl-bake.mjs'));
  const text = bake.fallbackIndexText([[0, 'aaaaaaaaaaaaaaaa', 'compatibility/objects.vert|x=1'], [1, 'bbbbbbbbbbbbbbbb', 'compatibility/objects.vert|x=1'],
    [0, 'aaaaaaaaaaaaaaaa', 'compatibility/objects.vert|x=1']], [{ hash: 'aaaaaaaaaaaaaaaa' }]);
  assert.equal(text, '0\taaaaaaaaaaaaaaaa\tcompatibility/objects.vert|x=1\n');
  assert.equal(bake.fallbackIndexText([], []), '');
  srcMatch(read('permutations.mjs'), /keyIndex\.push\(\[set, hash, key \+ variantKey\(osgDefines\)\]\);/);
});

test('finding 1354: a gap the nearest shader covers still fails the runs that look for one', opts, async () => {
  srcMatch(read('wgpu_scene.cpp'), /c->nearest \? " \(nearest; asked: " : " \(asked: "/);
  const { wgslMisses } = await import(join(ROOT, 'wasm-build', 'mp-scenarios', '_wgproof.mjs'));
  const t = '[gpu] wgsl fallback: compatibility/objects.frag 0123456789abcdef -> fedcba9876543210 ';
  const all = [`${t}(nearest; asked: a; drawn: b)`, `${t}(asked: a; drawn: b)`, '[gpu] wgsl miss: compatibility/objects.frag 0123456789abcdef (asked: a)'];
  assert.deepEqual(wgslMisses({ logTail: () => all.join('\n') }), [all[0], all[2]]);
});

// Finding 1354: a campfire in the sewers of Old Mournhold asked for a shader nobody had baked, and the whole tab went
// to WebGL2. The list has it now (keycheck.mjs names such a gap); this is for the next one: with any one of the baked
// object shaders taken away, what it drew still draws, with the nearest that is left.
const CXX = process.env.CXX || 'c++';
const cxx = opts.skip ? opts : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
test('finding 1354: one missing object shader never costs WebGPU: every key, and every material of the retail meshes in every state, has a nearest one', cxx, async () => {
  const pm = await import(join(DIR, 'permutations.mjs')), kc = await import(join(DIR, 'keycheck.mjs'));
  const dir = tmpDir('omw-nearest-');
  try {
    const exe = join(dir, 'nearestkey'), idx = join(dir, 'fallback.idx');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-o', exe, join(DIR, 'test', 'nearestkey.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 3000));
    // An index as wgsl-bake.mjs writes it, with a number for each key's hash.
    const seen = new Map<string, string>();
    for (const [t, d, , , osg] of pm.permutations()) {
      if (!/^(objects|terrain|terrain_layers|groundcover)\./.test(t)) continue;
      const k: string = pm.permutationKey(t, d) + pm.variantKey(osg);
      if (!seen.has(k)) seen.set(k, String(seen.size).padStart(16, '0'));
    }
    writeFileSync(idx, [...seen].map(([k, h]) => `0\t${h}\t${k}\n`).join(''));
    const ask = (lines: string[]): string[] => {
      const r = spawnSync(exe, [idx, '0'], { input: lines.join('\n') + '\n', encoding: 'utf8', timeout: 120_000, maxBuffer: 1 << 26 });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trimEnd().split('\n');
    };
    const vertexOf = (frag: string) => frag.replace('objects.frag', 'objects.vert').replace(/\|#.*$/, '');
    const on = (defines: string) => defines.split('|').filter((x) => /^(additiveBlending|alphaFunc|particle|\w+Map)=/.test(x) && !/=0$|=519$/.test(x)).join(' ');

    // 1. Any one taken away.
    const frags = [...seen].filter(([k]) => k.startsWith('compatibility/objects.frag|'));
    assert.ok(frags.length > 100);
    const left = ask(frags.map(([k, h]) => `${vertexOf(k)}\t${k}\t${h}`));
    const none = frags.filter((_, i) => left[i] === '-').map(([k]) => on(k) + (/\|(#.*)$/.exec(k)?.[1] ?? ''));
    assert.deepEqual(none.sort(), ['', '#FORCE_OPAQUE=0', '#FORCE_OPAQUE=1'], 'only a mesh with no picture at all has no neighbour');

    // 2. Every retail material in every state the engine adds after loading: a magic effect's own picture on unit 0
    // (overrideFirstRootTexture), the enchantment glow on any unit, generated maps, weather, the character preview.
    const asks = new Map<string, string>();
    for (const t of pm.readNifMaterials()) for (const over of [false, true]) for (const glow of [-1, 0, 1, 2, 3, 4, 5]) for (const simple of [false, true]) for (const osg of ['', `#define FORCE_OPAQUE ${t.blend ? 0 : 1}\n`]) {
      let maps = { ...t.maps };
      if (over) maps = { ...Object.fromEntries(Object.entries(maps).filter(([, u]) => u !== 0)), diffuseMap: 0 };
      if (glow >= 0) { if (Object.values(maps).some((u) => Number(u) >= glow)) continue; maps = { ...maps, glowMap: glow }; }
      const d = { ...kc.materialToDefines({ ...t, maps }), ...(simple ? { simpleLighting: '1', forcePPL: '0' } : {}) };
      const f = pm.permutationKey('objects.frag', d) + pm.variantKey(osg);
      asks.set(`${pm.permutationKey('objects.vert', d)}\t${f}`, `${t.example}: ${on(f)}${osg}`);
    }
    const got = ask([...asks.keys()]);
    assert.deepEqual([...asks.values()].filter((_, i) => got[i] === '-'), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
