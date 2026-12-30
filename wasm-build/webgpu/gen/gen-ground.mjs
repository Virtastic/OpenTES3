// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 2, the ground (OT3-2602): what gen-wgsl.mjs needs to copy the terrain's modules the way it
// copies those of solid statics. The same rules hold: values come from other places, no function changes, and what is not
// known is refused. gen/gen_ground.hpp has the same tables for the C++ side; server/test/webgpu-genground.test.ts compares them.

// Behind GpuMaterial's 160 bytes in the ground's block (GpuGroundMore). naga ends a name in a digit with '_'.
export const GROUND_MORE = [['osg_TextureMatrix0_', 'mat4x4<f32>'], ['osg_TextureMatrix1_', 'mat4x4<f32>'], ['layerGrain', 'vec4<f32>']];
// The members of GpuMaterial that a shader of the ground may read (kGroundBase): the reader of its passes fills no other.
export const GROUND_BASE = ['osg_FrontMaterial_emission', 'osg_FrontMaterial_ambient', 'osg_FrontMaterial_diffuse', 'osg_FrontMaterial_specular',
  'osg_FrontMaterial_shininess', 'colorMode', 'matF0', 'matParams', 'selfGrain', 'whiteWater'];
export const GROUND_MAPS = ['diffuseMap', 'normalMap', 'blendMap', 'diffuseMap1', 'blendMap1', 'diffuseMap2', 'blendMap2', 'diffuseMap3', 'blendMap3'];

// The programs of the corpus that terrain/material.cpp draws a piece of ground with: one layer a pass (terrain.frag) or up to four
// (terrain_layers.frag). Not those that draw into a composite map, not those only a mod's textures ask for, and not the layers with
// normal maps of ?groundpass=1 (OT3-1073), which a bake may hold with the look off: their values have no place here, and one alone
// would stop the whole file. With that look on this ground stays on the old path.
export function groundPrograms(corpus) {
  const byHash = new Map(corpus.sources.map((s) => [s.hash, s]));
  return corpus.programs.filter(([, f]) => {
    const s = byHash.get(f);
    if (s?.template !== 'compatibility/terrain.frag' && s?.template !== 'compatibility/terrain_layers.frag') return false;
    const d = new Map(s.key.split('|').slice(1).map((x) => { const i = x.indexOf('='); return [x.slice(0, i), x.slice(i + 1)]; }));
    if (s.template === 'compatibility/terrain_layers.frag' && d.get('normalMap') !== '0') return false;
    return d.get('textureMatrixUniforms') === '0,1' && d.get('parallax') === '0' && d.get('specularMap') === '0'
      && (d.get('normalMap') === '0' || d.get('reconstructNormalZ') === '1');
  });
}
