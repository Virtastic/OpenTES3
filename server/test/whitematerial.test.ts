// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1542: a plain white material without vertex colours is left out by the NIF loader, because the scene root has the
// same one to inherit. The web's shader set-up runs on the model alone and must fill in that white one, not GL's own
// default (ambient 0.2, diffuse 0.8): with it nearly every body, creature, garment and tree crown had a fifth of the
// ambient light, black in the shade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { srcMatch } from './srcassert';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const engine = existsSync(join(root, 'openmw', 'components', 'shader')) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');

/** The first three numbers of the vector after `at` in `text`. */
function rgb(text: string, at: RegExp, what: string): number[] {
  const m = new RegExp(at.source + String.raw`[^;]*?osg::Vec4f\(([^)]*)\)`).exec(text);
  assert.ok(m, what);
  return m[1]!.split(',').slice(0, 3).map((x) => parseFloat(x));
}

test('OT3-1542: a shape whose material the loader left out is lit as the scene root would light it', engine, () => {
  const visitor = read('openmw', 'components', 'shader', 'shadervisitor.cpp');
  const loader = read('openmw', 'components', 'nifosg', 'nifloader.cpp');
  const roots = [['renderingmanager.cpp', 'the world'], ['characterpreview.cpp', 'the inventory doll']]
    .map(([f, what]) => [what!, read('openmw', 'apps', 'openmw', 'mwrender', f!)] as const);
  for (const [name, gl] of [['Ambient', 0.2], ['Diffuse', 0.8], ['Specular', 0]] as const) {
    const left = rgb(loader, new RegExp(String.raw`mat->get${name}\(osg::Material::FRONT_AND_BACK\) !=`), `${name}: what the loader leaves out`);
    for (const [what, src] of roots) assert.deepEqual(rgb(src, new RegExp(String.raw`defaultMat->set${name}\(`), what), left, `${name}: ${what} has it to inherit`);
    const web = new RegExp(String.raw`sWhite${name}\s*=\s*new osg::Uniform\("osg_FrontMaterial_${name.toLowerCase()}",\s*`);
    // on: the same; off (?whitemat=0, the before picture): GL's
    if (name === 'Specular') assert.deepEqual(rgb(visitor, web, name), left);
    else {
      const m = new RegExp(web.source + String.raw`white \? osg::Vec4f\(([^)]*)\) : osg::Vec4f\(([^)]*)\)`).exec(visitor);
      assert.ok(m, `${name}: the web fills in the white default`);
      const v = (s: string): number[] => s.split(',').slice(0, 3).map((x) => parseFloat(x));
      assert.deepEqual(v(m[1]!), left, `${name}: the web fills in what the loader left out`);
      assert.deepEqual(v(m[2]!).map((x) => Math.round(x * 10) / 10), [gl, gl, gl]);
    }
  }
  srcMatch(visitor, /static const bool white = Settings::shaders\(\)\.mWebWhiteMaterial;/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb white material = true\n/);
});

test('OT3-1542: ?whitemat=0 is the before picture, for one boot', existsSync(join(root, 'play', 'index.html')) ? {} : { skip: 'play/ is not part of the server image' }, () => {
  srcMatch(read('play', 'index.html'), /\(\/\[\?&\]whitemat=0\(\?:&\|\$\)\/\.test\(location\.search\) \? 'web white material = false\\n' : ''\)/);
});
