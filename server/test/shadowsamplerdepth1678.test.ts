// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1678 (OT3-2909): WebGL refuses every draw whose sampler2DShadow meets a colour texture (INVALID_OPERATION, "Mismatch
// between texture format and sampler type"). The stand-in for the shadow maps while there are no shadows was one: on WebGL2
// nothing that takes shadows was drawn in rain. Every texture made for a shadow sampler must have a sized depth format.
// openmw/ is not in the peer image's server/ copy: the test skips there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..', 'openmw');
const opts = existsSync(ROOT) ? {} : { skip: 'openmw/ is not part of the server image' };
const code = (s: string) => s.replace(/\/\/[^\n]*/g, '');
const TECHNIQUE = 'components/sceneutil/mwshadowtechnique.cpp';

/** The variables given a shadow comparison without a sized depth format in the lines around. */
function colourShadowMaps(src: string): string[] {
  const s = code(src);
  return [...s.matchAll(/(\w+)->setShadowComparison\(true\)/g)]
    .filter((m) => !new RegExp(`\\b${m[1]}->setInternalFormat\\(GL_DEPTH_COMPONENT(16|24|32F)\\)`).test(s.slice(Math.max(0, m.index - 1500), m.index + 1500)))
    .map((m) => m[1]!);
}

test('1678: every texture made for a shadow sampler has a sized depth format', opts, () => {
  assert.deepEqual(colourShadowMaps('t = new osg::Texture2D(rgba); t->setShadowComparison(true);'), ['t']);
  const files = ['components', 'apps/openmw'].flatMap((d) => (readdirSync(join(ROOT, d), { recursive: true }) as string[])
    .filter((f) => /\.[ch]pp$/.test(f)).map((f) => join(d, f)));
  let seen = 0;
  for (const f of files) {
    const src = readFileSync(join(ROOT, f), 'utf8');
    if (!src.includes('setShadowComparison(true)')) continue;
    seen++;
    assert.deepEqual(colourShadowMaps(src), [], f);
  }
  assert.ok(seen >= 3, `${seen} files make one: the cascades, the lit stand-in, the inventory figure`);
});

test('1678: while shadows are off, the stand-in the scene gets is the lit depth map', opts, () => {
  const src = code(readFileSync(join(ROOT, TECHNIQUE), 'utf8'));
  assert.deepEqual([...src.matchAll(/_fallbackShadowMapTexture = ([^;]+);/g)].map((m) => m[1]), ['createLitShadowMap()']);
  assert.match(src, /_disabledDummyStateSet->setTextureAttribute\(i, _fallbackShadowMapTexture,/);
});
