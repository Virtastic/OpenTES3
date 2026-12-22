// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1242 (WF0): a normal or specular map the ShaderVisitor adds (auto use object normal / specular
// maps) sits on a new unit with no TexMat, so under a scrolling diffuse (a NIF UVController:
// waterfalls, lava, force fields) the relief stood still while the colour flowed. createProgram now
// sets normalMapFollowsDiffuse / specularMapFollowsDiffuse when the diffuse's unit has a TexMat and
// the map's does not, and objects.vert (and groundcover.vert) then read the diffuse's coordinates.
// Checks: the visitor's decision compiled and run on the host, the shader branches in both trees,
// the defaults, the WebGPU permutations and the host expansion (the normal map reads the diffuse's
// animated osg_TextureMatrix0).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const opts = existsSync(join(ROOT, 'openmw', 'components')) ? {} : { skip: 'openmw/ is not part of the server image' };
const TREES = ['openmw/files/shaders/compatibility', 'fsroot/resources/shaders/compatibility'];

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

test('OT3-1242: the visitor\'s decision (mapFollowsDiffuse), compiled from shadervisitor.cpp and run on the host', opts, (t) => {
  const src = read('openmw/components/shader/shadervisitor.cpp');
  const fn = /    bool mapFollowsDiffuse\(const std::map<int, std::string>& textures[\s\S]*?\n    \}\n/.exec(src);
  assert.ok(fn, 'shadervisitor.cpp defines mapFollowsDiffuse');
  srcMatch(src, /defineMap\["normalMapFollowsDiffuse"\] = mapFollowsDiffuse\(reqs\.mTextures, reqs\.mTexMatUnits, "normalMap"\)/);
  srcMatch(src, /defineMap\["specularMapFollowsDiffuse"\]\s*= mapFollowsDiffuse\(reqs\.mTextures, reqs\.mTexMatUnits, "specularMap"\)/);
  const cxx = process.env['CXX'] || 'c++';
  if (spawnSync(cxx, ['--version']).status !== 0) { t.skip('no host C++ compiler'); return; }
  const dir = tmpDir('uvfollow-');
  const file = join(dir, 't.cpp');
  writeFileSync(file, `#include <cstdio>
#include <map>
#include <string>
#include <string_view>
${fn[0]}
int main() {
  using M = std::map<int, std::string>;
  int bad = 0;
  auto check = [&](bool got, bool want, const char* what) { if (got != want) { std::printf("FAIL %s\\n", what); ++bad; } };
  // An auto normal map on unit 1, the diffuse on unit 0 scrolling (TexMat on unit 0 only).
  check(mapFollowsDiffuse(M{ { 0, "diffuseMap" }, { 1, "normalMap" } }, 1u << 0, "normalMap"), true, "scrolling diffuse, added normal map");
  check(mapFollowsDiffuse(M{ { 0, "diffuseMap" }, { 2, "specularMap" } }, 1u << 0, "specularMap"), true, "scrolling diffuse, added specular map");
  // A still diffuse: nothing to follow.
  check(mapFollowsDiffuse(M{ { 0, "diffuseMap" }, { 1, "normalMap" } }, 0u, "normalMap"), false, "still diffuse");
  // The map has its own TexMat (a NIF's own normal map under the same UVController): its own UVs.
  check(mapFollowsDiffuse(M{ { 0, "diffuseMap" }, { 1, "normalMap" } }, (1u << 0) | (1u << 1), "normalMap"), false, "map with its own TexMat");
  // No such map, or no diffuse.
  check(mapFollowsDiffuse(M{ { 0, "diffuseMap" } }, 1u, "normalMap"), false, "no normal map");
  check(mapFollowsDiffuse(M{ { 1, "normalMap" } }, 1u << 1, "normalMap"), false, "no diffuse");
  // A diffuse on another unit (its TexMat bit there).
  check(mapFollowsDiffuse(M{ { 2, "diffuseMap" }, { 3, "normalMap" } }, 1u << 2, "normalMap"), true, "diffuse on unit 2");
  check(mapFollowsDiffuse(M{ { 0, "diffuseMap" }, { 1, "normalMap" } }, 1u << 0, "specularMap"), false, "asks for a map that is not there");
  return bad;
}
`);
  const exe = join(dir, 't');
  const cc = spawnSync(cxx, ['-std=c++17', '-O0', '-o', exe, file], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr);
  const r = spawnSync(exe, [], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
});

test('OT3-1242: objects.vert and groundcover.vert read the diffuse\'s coordinates when told to (both trees); the defaults are 0', opts, () => {
  for (const dir of TREES) {
    const v = read(dir, 'objects.vert');
    srcMatch(v, /#if @normalMap\n#if @normalMapFollowsDiffuse\n(\s*\/\/[^\n]*\n)*\s*normalMapUV = diffuseMapUV;\n#else\n\s*normalMapUV = \(gl_TextureMatrix\[@normalMapUV\] \* gl_MultiTexCoord@normalMapUV\)\.xy;\n#endif\n#endif/, dir);
    srcMatch(v, /#if @specularMap\n#if @specularMapFollowsDiffuse\n\s*specularMapUV = diffuseMapUV;[^\n]*\n#else\n\s*specularMapUV = \(gl_TextureMatrix\[@specularMapUV\][^\n]*\n#endif\n#endif/, dir);
    assert.ok(v.indexOf('diffuseMapUV = (gl_TextureMatrix') < v.indexOf('normalMapUV = diffuseMapUV;'), `${dir}: the diffuse's coordinates are computed first`);
    const g = read(dir, 'groundcover.vert');
    srcMatch(g, /#if @normalMapFollowsDiffuse\n\s*normalMapUV = diffuseMapUV;/, dir);
  }
  const sm = read('openmw/components/shader/shadermanager.cpp');
  srcMatch(sm, /\{ "normalMapFollowsDiffuse", "0" \}/);
  srcMatch(sm, /\{ "specularMapFollowsDiffuse", "0" \}/);
});

test('OT3-1242: the WebGPU permutations carry the following maps; the expansion reads the normal map from the diffuse\'s animated matrix', { timeout: 300_000, ...opts }, async (t) => {
  const PERMS = join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs');
  if (!existsSync(PERMS)) { t.skip('no permutations.mjs'); return; }
  const m: Any = await import(PERMS);
  const labels = m.permutations().map((p: Any) => p[2]);
  for (const l of ['objects diffuse+auto normal (follows a scrolling diffuse)', 'objects diffuse+auto specular (follows a scrolling diffuse)']) assert.ok(labels.includes(l), l);
  const d = m.materialDefines(m.OBJECT_FOLLOW_MATERIALS['diffuse+auto normal+specular']);
  assert.equal(d.normalMapFollowsDiffuse, '1');
  assert.equal(d.specularMapFollowsDiffuse, '1');
  assert.equal(m.materialDefines({}).normalMapFollowsDiffuse, '0');
  try { m.buildExpander(); } catch (e) { t.skip(`no host expander: ${(e as Error).message.split('\n')[0]}`); return; }
  const x = m.expandAll([
    ['objects.vert', { ...d, textureMatrixUniforms: '0' }, 'follows', []],
    ['objects.vert', { ...m.materialDefines({ maps: { diffuseMap: 0, normalMap: 1 } }), textureMatrixUniforms: '0' }, 'old', []],
  ], undefined, tmpDir('expand-'));
  assert.deepEqual(x.failed, []);
  const src = (label: string) => x.sources.find((s: Any) => s.labels.includes(label))!.source as string;
  const f = src('follows');
  srcMatch(f, /diffuseMapUV = \(osg_TextureMatrix0 \* osg_MultiTexCoord0\)\.xy;/);
  srcMatch(f, /^#if 1\n(\s*\/\/[^\n]*\n)*\s*normalMapUV = diffuseMapUV;/m);
  // Without the define the added unit reads identity: the frozen relief this fixes.
  srcMatch(src('old'), /normalMapUV = \(mat4\(1\.0\) \* osg_MultiTexCoord1\)\.xy;/);
});
