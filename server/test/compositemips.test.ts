// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-917: the distant land darkened in square chunks on WebGL2. A terrain composite map is an
// RTT texture with a mipmapped min filter. OSG sees no texture storage on WebGL2, so the texture
// is mutable, and FrameBufferObject::apply builds its mip chain from the EMPTY level 0 when the
// attachment is set, before any pass draws. The passes write level 0 only, so every minified
// sample of a composite-mapped chunk read black. The renderer now rebuilds the mips once the map
// is finished, outside the FBO.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cmrPath = join(root, 'openmw', 'components', 'terrain', 'compositemaprenderer.cpp');
const cmPath = join(root, 'openmw', 'components', 'terrain', 'chunkmanager.cpp');
const engine = existsSync(cmrPath) && existsSync(cmPath) ? {} : { skip: 'openmw/ is not part of the server image' };

function compileBody(): string {
  const src = readFileSync(cmrPath, 'utf8');
  const at = src.indexOf('void CompositeMapRenderer::compile(');
  const end = src.indexOf('void CompositeMapRenderer::setMinimumTimeAvailableForCompile', at);
  assert.ok(at > 0 && end > at, 'compile() found');
  return src.slice(at, end);
}

test('the composite map RTT is mipmapped, so its mips must come from the drawn level 0', engine, () => {
  // The premise: the RTT takes the scene's (mipmapped) filter settings.
  const cm = readFileSync(cmPath, 'utf8');
  const rtt = cm.slice(cm.indexOf('ChunkManager::createCompositeMapRTT'), cm.indexOf('void ChunkManager::createCompositeMapGeometry'));
  srcMatch(rtt, /mSceneManager->applyFilterSettings\(texture\);/);
});

test('a finished composite map rebuilds its mip chain after the passes, outside the FBO', engine, () => {
  const body = compileBody();
  const lastDraw = body.lastIndexOf('drw->drawImplementation(renderInfo);');
  const unbind = body.lastIndexOf('ext->glBindFramebuffer(GL_FRAMEBUFFER_EXT, fboId);');
  const gen = body.indexOf('ext->glGenerateMipmap(GL_TEXTURE_2D);');
  assert.ok(lastDraw > 0, 'passes draw');
  assert.ok(gen > 0, 'the mip chain is generated');
  assert.ok(gen > lastDraw, 'after the passes have drawn level 0');
  assert.ok(gen > unbind, 'after the default framebuffer is bound again');
  // Only once the whole map is drawn, only when the filter samples mips, and on the right unit.
  const block = body.slice(body.indexOf('#ifdef __EMSCRIPTEN__', unbind), body.indexOf('#endif', gen));
  srcMatch(block, /if \(complete && /);
  srcMatch(block, /!= osg::Texture::LINEAR/);
  srcMatch(block, /state\.applyTextureAttribute\(0, compositeMap\.mTexture\.get\(\)\);/);
  // `complete` is taken before the drawables are released (OT3-811: on the web they are kept for a
  // second render when the readback says black, and released otherwise).
  const taken = body.indexOf('const bool complete = compositeMap.mCompiled == compositeMap.mDrawables.size();');
  assert.ok(taken > 0, 'complete is taken');
  srcMatch(body.slice(taken), /else if \(complete\)\s*compositeMap\.mDrawables = /);
  srcMatch(body.slice(taken), /#else\s*if \(complete\)\s*compositeMap\.mDrawables = /);
});
