// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-962: on WebGL2 the opaque depth (Tex_OpaqueDepth: soft particles, the distortion mask) was
// never written and omwfx depth (omw_SamplerDepth: bloomlinear's sky test, debug's depth view)
// read "far" everywhere. Two causes, both in engine C++ that only builds in a bake, so these guards
// read the source:
//   1. TransparentDepthBinCallback returned under __EMSCRIPTEN__ before the depth blit (87923fef).
//      A headless Chrome WebGL2 probe (2026-11-28) shows the blit FBO_Primary -> FBO_OpaqueDepth
//      (same DEPTH32F_STENCIL8 textures, NEAREST) is legal; WebGL2 raises INVALID_OPERATION only
//      for a read framebuffer with no depth / another format / the draw framebuffer itself.
//   2. Every post target got LINEAR filters, and GLES 3.0 leaves a depth texture with
//      TEXTURE_COMPARE_MODE NONE and a LINEAR filter INCOMPLETE: sampling it returns 0, the far
//      plane under the web's reverse-Z, even once written (the same probe: LINEAR 0, NEAREST 64).
// Skips when openmw/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const opts = existsSync(join(DIR, 'transparentpass.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string) => readFileSync(join(DIR, p), 'utf8');

/** The body of a C++ function from its signature to the brace closing it. */
function body(src: string, signature: string): string {
  const at = src.indexOf(signature);
  assert.ok(at >= 0, `missing: ${signature}`);
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  throw new Error(`unbalanced: ${signature}`);
}

/** Each `#ifdef __EMSCRIPTEN__ ... #endif` block (no nesting in these files' web blocks). */
function webBlocks(src: string): string[] {
  return [...src.matchAll(/#ifdef __EMSCRIPTEN__\n([\s\S]*?)\n#(?:endif|else)/g)].map((m) => m[1] ?? '');
}

test('OT3-962: the web no longer skips the opaque depth copy before the transparent bin', opts, () => {
  const draw = body(read('transparentpass.cpp'), 'void TransparentDepthBinCallback::drawImplementation(');
  const blit = draw.indexOf('::glBlitFramebuffer('); // the web blit (raw WebGL2 symbol)
  assert.ok(blit > 0, 'the depth blit is still there');
  // Before the blit, a web block may only bail out on the latched failure: an unconditional
  // early return (the 87923fef shape: draw the bin, return) must not come back.
  for (const block of webBlocks(draw.slice(0, blit))) {
    if (!/\breturn;/.test(block)) continue;
    assert.match(block, /if \(sWebBlitState < 0\)\s*\{\s*bin->drawImplementation\(renderInfo, previous\);\s*return;\s*\}/,
      'the only web return before the blit is the latched fallback');
    assert.doesNotMatch(block.replace(/if \(sWebBlitState < 0\)\s*\{[\s\S]*?return;\s*\}/, ''), /\breturn;/);
  }
  assert.match(draw, /static int sWebBlitState = 0;/);
});

test('OT3-962: the web binds the scene FBO as the blit READ side, checks the first copy once, latches a failure', opts, () => {
  const draw = body(read('transparentpass.cpp'), 'void TransparentDepthBinCallback::drawImplementation(');
  const blit = draw.indexOf('::glBlitFramebuffer('); // the web blit (raw WebGL2 symbol)
  const before = draw.slice(draw.lastIndexOf('#ifdef __EMSCRIPTEN__', blit), blit);
  assert.match(before, /\(msaaFbo \? msaaFbo : fbo\)->apply\(state, osg::FrameBufferObject::READ_FRAMEBUFFER\);/);
  // Stale errors drained only on the checked frame (glGetError is a sync round trip on WebGL).
  assert.match(before, /if \(sWebBlitState == 0\)\s*for \(int i = 0; i < 16 && glGetError\(\) != GL_NO_ERROR; \+\+i\)/);
  const after = draw.slice(blit, draw.indexOf('#endif', draw.indexOf('#endif', blit) + 1)); // past the native #else arm
  assert.match(after, /if \(sWebBlitState == 0\)\s*\{\s*\/\/[^\n]*\n\s*const GLenum err = glGetError\(\);\s*sWebBlitState = err == GL_NO_ERROR \? 1 : -1;/);
  // glGetError appears nowhere else in the callback: no per-frame sync.
  assert.equal((draw.match(/glGetError\(\)/g) ?? []).length, 2);
});

test('OT3-962: no transparent post-pass on the web (post reads Tex_Depth; WebGPU would record it)', opts, () => {
  const draw = body(read('transparentpass.cpp'), 'void TransparentDepthBinCallback::drawImplementation(');
  const binDraw = draw.indexOf('// draws scene into primary attachments');
  const postPass = draw.indexOf('if (!mPostPass)');
  assert.ok(binDraw > 0 && postPass > binDraw);
  assert.match(draw.slice(binDraw, postPass), /#ifdef __EMSCRIPTEN__\s*return;[^\n]*\n#endif/);
});

test('OT3-962: WebGL2 depth targets sample NEAREST (a LINEAR depth texture is incomplete and reads 0)', opts, () => {
  const create = body(read('postprocessor.cpp'), 'void PostProcessor::createObjectsForFrame(size_t frameId)');
  const lambda = create.slice(create.indexOf('auto setupDepth = [](osg::Texture* tex) {'));
  const setup = lambda.slice(0, lambda.indexOf('};') + 2);
  const web = webBlocks(setup).join('\n');
  assert.match(web, /tex->setFilter\(osg::Texture::MIN_FILTER, osg::Texture::NEAREST\);/);
  assert.match(web, /tex->setFilter\(osg::Texture::MAG_FILTER, osg::Texture::NEAREST\);/);
  // Both depth targets go through it, after the colour loop that sets LINEAR on every target.
  const loop = create.indexOf('texture->setFilter(osg::Texture2D::MIN_FILTER, osg::Texture::LINEAR);');
  assert.ok(loop > 0 && create.indexOf('setupDepth(textures[Tex_Depth]);') > loop);
  assert.ok(create.indexOf('setupDepth(textures[Tex_OpaqueDepth]);') > loop);
});

test('OT3-962: on the web omwfx depth is Tex_Depth (the scene depth WebGPU binds), Tex_OpaqueDepth elsewhere', opts, () => {
  const cull = body(read('postprocessor.cpp'), 'void PostProcessor::cull(unsigned frameId, osgUtil::CullVisitor* cv)');
  assert.match(cull,
    /#ifdef __EMSCRIPTEN__[\s\S]*?mCanvases\[frameId\]->setTextureDepth\(getTexture\(Tex_Depth, frameId\)\);\s*#else\s*mCanvases\[frameId\]->setTextureDepth\(getTexture\(Tex_OpaqueDepth, frameId\)\);\s*#endif/);
  // The in-scene readers keep the copy: soft particles' and the distortion bin's opaqueDepthTex.
  const rm = readFileSync(join(DIR, 'renderingmanager.cpp'), 'utf8');
  assert.match(rm, /setOpaqueDepthTex\(\s*mPostProcessor->getTexture\(PostProcessor::Tex_OpaqueDepth, 0\),\s*mPostProcessor->getTexture\(PostProcessor::Tex_OpaqueDepth, 1\)\);/);
  // And the WebGPU side it now matches: the post chain's depth unit is the scene depth.
  const wgPost = join(ROOT, 'wasm-build', 'webgpu', 'wg_post.hpp');
  if (existsSync(wgPost)) assert.match(readFileSync(wgPost, 'utf8'), /case kUnitDepth:[\s\S]*?return UnitSource::Depth;/);
});

test('OT3-962: the web blit calls the raw glBlitFramebuffer, never ext->glBlitFramebuffer (null on the web: "RuntimeError: null function" on 3c67c25d)', opts, () => {
  const src = read('transparentpass.cpp');
  assert.match(src, /extern "C" void glBlitFramebuffer\(GLint, GLint, GLint, GLint, GLint, GLint, GLint, GLint, GLbitfield, GLenum\);/,
    'the raw WebGL2 symbol is declared, as osg-emscripten.patch does for RenderStage');
  const fn = body(src, 'void TransparentDepthBinCallback::drawImplementation');
  // Every ext->glBlitFramebuffer in the function sits in the #else (native) arm of a web/native pair.
  const webArm = [...fn.matchAll(/#ifdef __EMSCRIPTEN__\n([\s\S]*?)\n#(?:endif|else)/g)].map((m) => m[1] ?? '').join('\n');
  assert.ok(webArm.includes('::glBlitFramebuffer('), 'the web arm blits through the raw symbol');
  assert.ok(!webArm.includes('ext->glBlitFramebuffer'), 'no web arm calls the null extension pointer');
  const outside = fn.replace(/#ifdef __EMSCRIPTEN__\n[\s\S]*?\n#endif/g, '');
  assert.ok(!/ext->glBlitFramebuffer/.test(outside), 'no unguarded ext->glBlitFramebuffer is compiled into the web build');
});

test('no mwrender source calls ext->glBlitFramebuffer in the web build (the pointer is null there)', opts, () => {
  const bad: string[] = [];
  for (const f of readdirSync(DIR).filter((n: string) => n.endsWith('.cpp'))) {
    // Drop the native arm of every `#ifdef __EMSCRIPTEN__ ... #else <native> #endif`, and every
    // `#ifndef __EMSCRIPTEN__ ... #endif` block: what is left is compiled into the web build.
    const web = read(f)
      .replace(/(#ifdef __EMSCRIPTEN__\n[\s\S]*?)\n#else\n[\s\S]*?\n#endif/g, '$1\n#endif')
      .replace(/#ifndef __EMSCRIPTEN__\n[\s\S]*?\n#endif/g, '');
    if (web.includes('ext->glBlitFramebuffer')) bad.push(f);
  }
  assert.deepEqual(bad, [], 'route these through the raw ::glBlitFramebuffer on the web');
});
