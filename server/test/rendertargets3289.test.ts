// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3289 (after findings 1682 and 1772): on WebGL2 a render target is made through osg::State before OSG's framebuffer would
// make it behind State's back, on whatever unit is active. Engine C++ that only builds in a bake, so this reads the source: every
// file that asks for a framebuffer is known here, with what it does about it. A new one has to be looked at.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..', 'openmw');
const opts = existsSync(join(ROOT, 'components')) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (f: string): string => readFileSync(join(ROOT, f), 'utf8').replace(/\/\/.*$/gm, '');
const sources = (re: RegExp): string[] => ['apps/openmw', 'components'].flatMap((d) => readdirSync(join(ROOT, d), { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.[ch]pp$/.test(f)).map((f) => `${d}/${f.replaceAll('\\', '/')}`)).filter((f) => re.test(read(f))).sort();

test('OT3-3289: what is missing is made through State, on WebGL2 only', opts, () => {
  const h = read('components/sceneutil/rendertargets.hpp');
  srcMatch(h, /#ifdef __EMSCRIPTEN__\s*#ifdef OMW_WEBGPU\s*if \(MWRender::WebGpu::ownsPicture\(\)\)\s*return;\s*#endif\s*if \(texture && texture->getTextureWidth\(\) > 0 && !texture->getTextureObject\(state\.getContextID\(\)\)\)\s*\{\s*state\.haveAppliedTextureAttribute\(0, osg::StateAttribute::TEXTURE\);\s*state\.applyTextureAttribute\(0, texture\);\s*\}\s*#endif/);
  // the initial callback, not the pre-draw one: OSG sets the framebuffer up between the two
  srcMatch(h, /camera\.addInitialDrawCallback\(new MakeTargetsCallback\);/);
  srcMatch(h, /for \(const auto& \[component, attachment\] : camera->getBufferAttachmentMap\(\)\)\s*makeTarget\(/);
});

test('OT3-3289: every camera that draws into a texture does it', opts, () => {
  const own = ['apps/openmw/mwrender/globalmap.cpp', 'apps/openmw/mwrender/precipitationocclusion.cpp', 'components/sceneutil/mwshadowtechnique.cpp', 'components/sceneutil/rtt.cpp'];
  const other: Record<string, string> = {
    'apps/openmw/mwrender/characterpreview.cpp': 'an RTTNode',
    'apps/openmw/mwrender/localmap.cpp': 'an RTTNode',
    'apps/openmw/mwrender/postprocessor.cpp': 'the main camera: makeTargets',
    'components/stereo/multiview.cpp': 'stereo: not on the web',
  };
  assert.deepEqual(sources(/setRenderTargetImplementation\(\s*osg::Camera::FRAME_BUFFER_OBJECT/), [...own, ...Object.keys(other)].sort());
  for (const f of own) srcMatch(read(f), /\bmakeTargetsBeforeDraw\(\*\w+\);/, f);
  for (const [f, why] of Object.entries(other)) if (why === 'an RTTNode') srcMatch(read(f), /public SceneUtil::RTTNode/, f);
});

test('OT3-3289: the framebuffers without a camera: made first, or State is told', opts, () => {
  assert.deepEqual(sources(/new osg::FrameBufferObject\b/), ['apps/openmw/mwrender/luminancecalculator.cpp', 'apps/openmw/mwrender/pingpongcanvas.cpp',
    'apps/openmw/mwrender/postprocessor.cpp', 'apps/openmw/mwrender/ripples.cpp', 'components/fx/technique.hpp', 'components/stereo/multiview.cpp', 'components/terrain/compositemaprenderer.cpp']);
  const ripples = read('apps/openmw/mwrender/ripples.cpp');
  const made = ripples.search(/if \(!mUseCompute\)\s*for \(const osg::ref_ptr<osg::Texture2D>& texture : mTextures\)\s*SceneUtil::makeTarget\(state, texture\.get\(\)\);/);
  assert.ok(made > 0 && made < ripples.indexOf('mFBOs[1]->apply('), 'both ripple textures, before their framebuffers');
  srcMatch(read('components/terrain/compositemaprenderer.cpp'), /state\.haveAppliedTextureAttribute\(state\.getActiveTextureUnit\(\), osg::StateAttribute::TEXTURE\);/);
  const post = read('apps/openmw/mwrender/postprocessor.cpp');
  srcMatch(post, /Tex_Distortion, Tex_Normal \}\)/);
  srcMatch(post, /state\.haveAppliedTextureAttribute\(0, osg::StateAttribute::TEXTURE\);\s*state\.applyTextureAttribute\(0, texture\);/, 'not skipped at the address of a deleted one');
  srcMatch(post, /if \(index == Tex_Normal && !\(mNormals && mNormalsSupported\)\)\s*continue;/, 'no target nobody draws into');
});
