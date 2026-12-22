// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1296: outdoors, chimney smoke and the steam of the fumaroles take the light of the hour ([Shaders] web plume
// light, ?plume=0): dark at night, coloured at sunset, white by day. What must hold: at noon and all afternoon they look
// as before whichever way the chimney was turned, at night they are far darker; fire, lava, magic and blight keep their
// own light; and nothing indoors changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { srcMatch } from './srcassert';
// @ts-ignore -- a plain .mjs tool, no types
import { openArchives, parseNif } from '../tools/mesh-cost.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const clamps = join(root, 'openmw', 'components', 'sceneutil', 'webclamps.hpp');
const engine = existsSync(clamps) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(root, 'openmw', ...p), 'utf8');
const data = process.env.OMW_MWDATA ?? join(root, 'play', 'mwdata');
const PLUMES = ['meshes/chimney_smoke02.nif', 'meshes/chimney_smoke_small.nif', 'meshes/chimney_smoke_green.nif', 'meshes/x/ex_volcano_steam.nif'];

/** The engine's own header, run: "is <path>" -> 0|1, "col <key> <emission>". */
function run(lines: string[]): string[] | null {
  const dir = mkdtempSync(join(tmpdir(), 'plume-')), src = join(dir, 'main.cpp'), exe = join(dir, 'main');
  writeFileSync(src, `#include "${clamps}"
#include <cstdio>
#include <cstring>
using namespace SceneUtil::WebClamps;
int main(){char f[16],p[256];float a,b;while(std::scanf("%15s",f)==1){
 if(!std::strcmp(f,"is")){std::scanf("%255s",p);std::printf("%d\\n",isPlume(p)?1:0);}
 else{std::scanf("%f %f",&a,&b);std::printf("%.4f\\n",plumeColour(a,b));}}}
`);
  const cc = spawnSync('g++', ['-std=c++20', '-O1', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) return null;
  assert.equal(cc.status, 0, cc.stderr.slice(0, 800));
  const r = spawnSync(exe, { input: lines.join('\n') + '\n', encoding: 'utf8' });
  assert.equal(r.status, 0);
  return r.stdout.trim().split('\n');
}

test('which effects: the four plumes; lava steam, fires, magic, ghosts, weather and the cloud over Red Mountain keep their own light', engine, (t) => {
  const others = ['meshes/x/terrain_lava_vent.nif', 'meshes/x/terrain_lava_ventlg.nif', 'meshes/steam_lavariver.nif', 'meshes/steam_bluegreen.nif', 'meshes/f/active_blight_large.nif',
    'meshes/f/act_bm_pipe_parts00.nif', 'meshes/l/light_fire.nif', 'meshes/r/ancestorghost.nif', 'meshes/e/magic_cast.nif', 'meshes/ashcloud.nif', 'meshes/snow.nif',
    'meshes/i/act_sotha_fabsteam.nif', 'chimney_smoke02.nif', ''].filter(Boolean);
  const out = run([...PLUMES, ...others].map((p) => `is ${p}`));
  if (!out) return t.skip('no host compiler');
  assert.deepEqual(out.map(Number), [...PLUMES.map(() => 1), ...others.map(() => 0)]);
});

// The light of a clear day (openmw.cfg Weather_Clear_*; weather.cpp's sun with "match sunlight to sun", which the page sets).
const A = { noon: [137, 140, 160], dusk: [68, 75, 96], night: [32, 35, 42] }, S = { noon: [255, 252, 238], dusk: [255, 114, 79], night: [59, 97, 176] };
const sun = (h: number): number[] => {
  const orbit = h >= 6 && h < 20 ? 1 - (2 * (h - 6)) / 14 : (2 * ((h + 24 - 20) % 24)) / 10 - 1;
  const x = 400 * orbit, y = -75, z = 400 - Math.abs(x), l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};
const dot = (a: number[], b: number[]) => Math.max(0, a.reduce((s, v, i) => s + v * b[i]!, 0));

test('noon and the afternoon as before, sunset dim and warm, midnight under half', engine, (t) => {
  const out = run(['col 0.74 0.76', 'col 0 0.76', 'col 0.1 0.65']);
  if (!out) return t.skip('no host compiler');
  const albedo = Number(out[0]), up = [0, 0, 1];
  assert.deepEqual(out.map(Number), [0.8, 0.76, 0.75], 'the light it had is in the colour now');
  const lit = (h: number, k: keyof typeof A) => A[k].map((a, i) => Math.min(1, albedo * (a + S[k][i]! * dot(up, sun(h))) / 255));
  const before = (h: number, k: keyof typeof A) => A[k].map((a, i) => Math.min(1, 0.74 * (a + S[k][i]! * dot([0.577, 0.577, 0.577], sun(h))) / 255 + 0.76));
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / 3;
  for (const h of [10, 12, 14, 16, 17]) assert.ok(mean(lit(h, 'noon')) > 0.85 * mean(before(h, 'noon')), `${h}:00: ${lit(h, 'noon')}`); // facing (1, 1, 1): 0.56 of it from 16:00 on
  const night = mean(lit(0, 'night')) / mean(before(0, 'night')), dusk = lit(18.5, 'dusk');
  assert.ok(night < 0.5 && night > 0.2, `midnight: ${night}`);
  assert.ok(dusk[0]! > 1.1 * dusk[2]!, `sunset is warm: ${dusk}`);
});

test('the engine: only outdoors, only this object, and both the material and the uniform the shaders read', engine, () => {
  const anim = read('apps', 'openmw', 'mwrender', 'animation.cpp');
  srcMatch(anim, /if \(mObjectRoot && Settings::shaders\(\)\.mWebPlumeLight && SceneUtil::WebClamps::isPlume\(model\)\n\s+&& \(ptr\.getCell\(\)->isExterior\(\) \|\| ptr\.getCell\(\)->isQuasiExterior\(\)\)\)\n\s+NifOsg::lightPlume\(\*mObjectRoot\);/);
  const cpp = read('components', 'nifosg', 'particle.cpp');
  const fn = cpp.slice(cpp.indexOf('class LightPlumeVisitor'), cpp.indexOf('bool lightPlume('));
  srcMatch(fn, /new osg::StateSet\(\*old, osg::CopyOp::SHALLOW_COPY\)/, 'the template\'s state is shared with the plumes indoors');
  srcMatch(fn, /new ParticleColorAffector\(\*keys/, 'so are its colour keys');
  srcMatch(fn, /setNormal\(osg::Vec3f\(0\.f, 0\.f, 1\.f\)\)/, 'up, or it goes dark at 16:00 and under a northern moon');
  srcMatch(fn, /osg_FrontMaterial_emission/, 'what WebGL2 and WebGPU read');
  srcMatch(read('files', 'settings-default.cfg'), /\nweb plume light = false\n/);
  // WebGPU draws a particle system from its own arrays: it must take the normal of the system, not a constant.
  const bridge = readFileSync(join(root, 'wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  srcMatch(bridge, /nif->\*get\(NifParticleNormalTag\{\}\);[\s\S]{0,120}stream\(VertexSlot::Normal, &\(\*n\)\[0\]\[0\], 1, 3, true\);/);
});

test('the retail plumes: one system each with colour keys, no turned node above it (up stays up)', existsSync(join(data, 'Morrowind.bsa')) ? {} : { skip: 'no Morrowind.bsa' }, () => {
  const a = openArchives([join(data, 'Morrowind.bsa')]);
  try {
    for (const p of PLUMES) {
      const nif = parseNif(a.read(p.replace(/\//g, '\\'))!), blocks = nif.blocks as { type: string; name?: string; rot?: number[]; particles?: boolean }[];
      assert.ok(!nif.error && !nif.stoppedAt, p);
      assert.equal(blocks.filter((b) => b.particles).length, 1, `${p}: one particle system`);
      assert.equal(blocks.filter((b) => b.type === 'NiParticleColorModifier').length, 1, `${p}: colour keys`);
      for (const b of blocks) if (b.type === 'NiBSParticleNode' || b.particles)
        assert.deepEqual([...b.rot!].map((v) => Math.round(v * 1000) / 1000 + 0), [1, 0, 0, 0, 1, 0, 0, 0, 1], `${p}: ${b.type} is not turned`);
    }
  } finally { a.close(); }
});
