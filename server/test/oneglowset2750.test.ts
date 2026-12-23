// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2750: all enchanted things that glow use one set of the 32 glow pictures. Each had 32 textures of its own: a new
// one to upload every 1/16 s for the first 2 s after every glowing item came into view.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const root = join(import.meta.dirname, '..', '..');
const util = join(root, 'openmw', 'components', 'sceneutil', 'util.cpp');
const opts = existsSync(util) ? {} : { skip: 'openmw/ is not part of the server image' };

test('a glow takes the textures that are there, and makes only the missing ones', opts, () => {
  const src = readFileSync(util, 'utf8');
  const at = src.indexOf('osg::ref_ptr<GlowUpdater> addEnchantedGlow(');
  const fn = src.slice(at, src.indexOf('FindLowestUnusedTexUnitVisitor findLowestUnusedTexUnitVisitor;', at));
  srcMatch(fn, /static std::array<osg::observer_ptr<osg::Texture2D>, glowTextureNames\.size\(\)> shared;/, 'watched, not held: they go with the last glow');
  srcMatch(fn, /if \(shared\[i\]\.lock\(tex\)\)\s*\{\s*textures\.push_back\(tex\);\s*continue;\s*\}/);
  srcMatch(fn, /tex = new osg::Texture2D\(image\);\s*shared\[i\] = tex;/);
  assert.equal(fn.split('new osg::Texture2D(').length - 1, 1);
});

test('nobody changes a shared texture: the updater only puts them on', opts, () => {
  const src = readFileSync(util, 'utf8');
  const upd = src.slice(src.indexOf('GlowUpdater::GlowUpdater('), src.indexOf('osg::Vec4f colourFromRGB('));
  const uses = [...upd.matchAll(/mTextures[^\n;]*/g)].map((m) => m[0]);
  assert.ok(uses.length >= 2, String(uses));
  for (const u of uses) assert.ok(/^mTextures(\(textures\)|\.size\(\)|\[index\], osg::StateAttribute::ON)/.test(u), u);
});
