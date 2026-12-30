// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1292: both cloud pictures (this weather's and the next one's) get the game's anisotropic filter. Since OT3-2654 one function loads
// them, and a picture can also go from one layer to the other: so every picture a layer is given has to come from there or from the other layer.
// Skips without openmw/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SKY = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp');

/** What stands between the bracket at `open` and the one that closes it. */
function inside(src: string, open: number): string {
  const close = src[open] === '{' ? '}' : ')';
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === src[open]) depth++;
    else if (src[i] === close && --depth === 0) return src.slice(open + 1, i);
  }
  throw new Error(`no ${close} for the bracket at ${open}`);
}

const opts = existsSync(SKY) ? {} : { skip: 'openmw/ is not part of the server image' };
const sky = () => readFileSync(SKY, 'utf8').replace(/\/\/.*$/gm, ''); // a line that is only a comment does nothing

test('OT3-1292: the function that loads a cloud picture filters it, always, before it gives it back', opts, () => {
  const src = sky(), at = src.indexOf('const auto loadClouds = [');
  assert.ok(at > 0, 'loadClouds');
  const load = inside(src, src.indexOf('{', at));
  const tex = /osg::ref_ptr<osg::Texture2D> (\w+)\s*=\s*new osg::Texture2D\(/.exec(load)?.[1];
  assert.ok(tex, 'it makes the texture');
  assert.equal(load.split(/\breturn\b/).length - 1, 1, 'one way out');
  assert.ok(!/[{}]/.test(load), 'no branch in it');
  const steps = load.split(';').map((x) => x.trim()); // whole statements: an if before one makes it another statement
  const filtered = steps.indexOf(`mSceneManager->applyFilterSettings(${tex})`), given = steps.indexOf(`return ${tex}`);
  assert.ok(filtered >= 0, 'the picture is filtered');
  assert.ok(given > filtered, 'filtered before it is given back');
});

test('OT3-1292, OT3-2654: each picture a cloud layer is given comes from that function or from the other layer', opts, () => {
  const src = sky(), loads = new Set<string>();
  for (const m of src.matchAll(/(\w*CloudUpdater)->setTexture\(/g)) {
    const given = inside(src, m.index! + m[0].length - 1), ask = given.indexOf('?');
    for (const from of (ask < 0 ? [given] : given.slice(ask + 1).split(/(?<!:):(?!:)/)).map((x) => x.trim())) {
      if (/^loadClouds\(\w+\)$/.test(from)) loads.add(m[1]!);
      else assert.match(from, /^m(Next)?CloudUpdater->getTexture\(\)$/, `${m[1]} is given a picture from somewhere else`);
    }
  }
  assert.deepEqual([...loads].sort(), ['mCloudUpdater', 'mNextCloudUpdater'], 'this weather and the next');
});
