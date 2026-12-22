// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-245 (WG3) / OT3-246 (WG4): the opt-in WebGPU bake. With OMW_WEBGPU unset or 0 the link line
// gains nothing (the default engine is byte-for-byte unchanged); prod never passes the flag; the
// engine-side feature list matches the page's. The C++ itself is checked by the first bake.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const ROOT = join(import.meta.dirname, '..', '..');
const LINK = join(ROOT, 'wasm-build', 'link-openmw.sh');
const CPP = join(ROOT, 'wasm-build', 'webgpu', 'omw_webgpu.cpp');
const opts = existsSync(LINK) && existsSync(CPP) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

test('link-openmw.sh: WEBGPU_LINK is empty unless OMW_WEBGPU=1, and expands to no argument when empty', opts, () => {
  const s = read('wasm-build', 'link-openmw.sh');
  srcMatch(s, /WEBGPU_LINK=\(\)\nif \[ "\$\{OMW_WEBGPU:-0\}" = 1 \]; then/);
  // Every wasm-build/webgpu/*.cpp (omw_webgpu.cpp + the WG9-WG12 wg_*.cpp), all inside the if.
  srcMatch(s, /for src in "\$ROOT"\/wasm-build\/webgpu\/\*\.cpp; do/);
  srcMatch(s, /WEBGPU_LINK=\(--use-port=emdawnwebgpu "\$\{WEBGPU_OBJS\[@\]\}"/);
  const block = /\nif \[ "\$\{OMW_WEBGPU:-0\}" = 1 \]; then\n([\s\S]*?)\nfi\n/.exec(s)![1]!;
  srcMatch(block, /wasm-build\/webgpu\/\*\.cpp/, 'the webgpu sources compile only inside the OMW_WEBGPU=1 branch');
  assert.equal(s.split('wasm-build/webgpu/*.cpp').length - 1, block.split('wasm-build/webgpu/*.cpp').length - 1);
  // WG6: the OSG bridge and the WGSL preload are also inside the opt-in branch only.
  srcMatch(block, /wasm-build\/webgpu\/osg\/osg_wgpu_bridge\.cpp/);
  assert.equal(s.split('osg_wgpu_bridge.cpp').length, block.split('osg_wgpu_bridge.cpp').length);
  assert.equal(s.split('wasm-build/webgpu/wgsl/').length, block.split('wasm-build/webgpu/wgsl/').length,
    'the default openmw.data preloads fsroot/ only');
  assert.equal(s.match(/\$\{WEBGPU_LINK\[@\]\+"\$\{WEBGPU_LINK\[@\]\}"\}/g)?.length, 1, 'one use, on the link line');
  srcNoMatch(s, /-sUSE_WEBGPU=/, 'the deprecated setting is not used');
  // The exact expansion the link line uses, under the script's own set -u.
  const r = spawnSync('bash', ['-c', 'set -euo pipefail; WEBGPU_LINK=(); f(){ echo $#; }; f a ${WEBGPU_LINK[@]+"${WEBGPU_LINK[@]}"} b'], { encoding: 'utf8' });
  assert.equal(r.stdout.trim(), '2', 'an empty WEBGPU_LINK adds no argument (not even an empty one)');
  // The WebGPU bake's EXPORTED_RUNTIME_METHODS repeats the default list plus specialHTMLTargets.
  const def = /-sEXPORTED_RUNTIME_METHODS=\[([^\]]*)\] \\/.exec(s)![1];
  const gpu = /"-sEXPORTED_RUNTIME_METHODS=\[([^\]]*)\]"/.exec(s)![1];
  assert.equal(gpu, def + ",'specialHTMLTargets'", 'keep the two lists in step');
});

test('Dockerfile / build scripts: OMW_WEBGPU defaults to 0 and only an explicit --build-arg sets it', opts, () => {
  srcMatch(read('Dockerfile'), /\nARG OMW_WEBGPU=0\nRUN --mount=type=cache/);
  // The opt-in bake is the local engine command plus --build-arg OMW_WEBGPU=1 (docs/WEBGPU.md).
  // Since 2026-12-01 prod ships the WebGPU engine (maintainer: WebGPU on Chrome/Edge): build-prod
  // passes OMW_WEBGPU through ONLY when the caller sets it, never on its own.
  const prod = read('deploy', 'build-prod.sh');
  // OT3-1500's WGSL rebake is gated on the same caller value (`if [ "${OMW_WEBGPU:-0}" = 1 ]`):
  // a read, never an assignment. What must not appear is build-prod setting it itself.
  for (const line of prod.split('\n').filter((l) => /OMW_WEBGPU/.test(l)))
    srcMatch(line, /\$\{OMW_WEBGPU:\+--build-arg OMW_WEBGPU=\$OMW_WEBGPU\}|^\s*if \[ "\$\{OMW_WEBGPU:-0\}" = 1 \]; then$/, `build-prod sets OMW_WEBGPU only from the caller: ${line}`);
  srcNoMatch(prod, /^\s*(export\s+)?OMW_WEBGPU=|--build-arg OMW_WEBGPU=1/m, 'build-prod never sets OMW_WEBGPU on its own');
  srcNoMatch(read('ci', 'jenkins', 'build-engine.sh'), /OMW_WEBGPU/);
});

test('engine and page require and offer the same adapter features', opts, () => {
  const cpp = readFileSync(CPP, 'utf8');
  const html = read('play', 'index.html');
  const feat = /var OMW_GPU_FEATURES = \{\s*required: \[([^\]]*)\],\s*optional: \[([^\]]*)\]/.exec(html)!;
  const list = (x: string) => [...x.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
  const engine = [...cpp.matchAll(/\{ WGPUFeatureName_\w+, "([a-z0-9-]+)", (true|false), (true|false) \}/g)].map((m) => [m[1], m[2] === 'true', m[3] === 'true'] as const);
  assert.deepEqual(engine.filter(([, req]) => req).map(([n]) => n), list(feat[1]!));
  assert.deepEqual(engine.filter(([, req]) => !req).map(([n]) => n), list(feat[2]!));
  assert.ok(engine.every(([, req, plain]) => plain || !req), 'a required feature is asked for on the last try too (finding 820)');
  // The surface selector the engine uses is the attribute the page sets.
  srcMatch(cpp, /canvas\[data-omw-surface=\\"webgpu\\"\]/);
  srcMatch(html, /main\.setAttribute\('data-omw-surface', 'webgpu'\)/);
  srcMatch(cpp, /window\.omwWebGpuDeviceLost\(\$0, msg\)/);
  srcMatch(html, /M\._omw_webgpu_start\(\)/);
  srcMatch(cpp, /EMSCRIPTEN_KEEPALIVE int omw_webgpu_start\(\)/);
});

// OT3-2037: 4.5% of live sessions (Mali phones) are refused for having no BC textures, though the upload
// decodes them. ?wgnobc=1 hides the feature from the engine, so that path can be proved on any GPU.
test('?wgnobc=1: the engine runs as on a GPU without BC: not asked for, not counted as had, not refused', opts, () => {
  const cpp = readFileSync(CPP, 'utf8');
  const loop = cpp.slice(cpp.indexOf('WGPUFeatureName want[kFeatureCount];'), cpp.indexOf('[gpu] features: have='));
  srcMatch(loop, /const bool noBc = EM_ASM_INT\(\{ return \/\[\?&\]wgnobc=1\(&\|\$\)\/\.test\(location\.search\)/);
  srcMatch(loop, /const bool masked = noBc && f\.name == WGPUFeatureName_TextureCompressionBC;/);
  srcMatch(loop, /const bool ok = !masked && wgpuAdapterHasFeature\(adapter, f\.name\);/);
  srcMatch(loop, /if \(!ok && f\.required && !masked\)/);
});

// OT3-253 (WG11): the opt-in bake compiles the engine with -DOMW_WEBGPU (the MyGUI hook at the end
// of myguirendermanager.cpp); every other configure produces exactly the flags it did before.
const CONFIGURE = join(ROOT, 'configure-openmw.sh');
test('configure-openmw.sh: -DOMW_WEBGPU only when OMW_WEBGPU=1, the default CMAKE_CXX_FLAGS unchanged', existsSync(CONFIGURE) ? opts : { skip: 'configure-openmw.sh is absent' }, () => {
  const s = read('configure-openmw.sh');
  const m = /-DCMAKE_CXX_FLAGS="(\$\(\[ "\$\{OMW_TEST_HOOKS:-0\}" = 1 \] && echo -DOMW_TEST_HOOKS\)[^\n]*?) -D_LIBCPP_ENABLE_CXX17_REMOVED_FEATURES /.exec(s);
  assert.ok(m, 'the CMAKE_CXX_FLAGS prefix is where this test expects it');
  const prefix = m![1]!;
  const expand = (env: Record<string, string>) => {
    const r = spawnSync('bash', ['-c', `set -euo pipefail; printf '[%s]' "${prefix}"`], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...env } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  // Before OT3-253 the prefix was the OMW_TEST_HOOKS substitution alone: these are its outputs.
  assert.equal(expand({}), '[]');
  assert.equal(expand({ OMW_WEBGPU: '0' }), '[]');
  assert.equal(expand({ OMW_TEST_HOOKS: '1' }), '[-DOMW_TEST_HOOKS]');
  assert.equal(expand({ OMW_WEBGPU: '1' }), '[ -DOMW_WEBGPU]');
  assert.equal(expand({ OMW_WEBGPU: '1', OMW_TEST_HOOKS: '1' }), '[-DOMW_TEST_HOOKS -DOMW_WEBGPU]');
  // The Dockerfile's ARG reaches configure-openmw.sh (it is declared before the RUN that calls it).
  srcMatch(read('Dockerfile'), /\nARG OMW_WEBGPU=0\nRUN [\s\S]*?bash configure-openmw\.sh/);
});

const COMPOSITE = join(ROOT, 'openmw', 'components', 'terrain', 'compositemaprenderer.cpp');
test('OT3-248: terrain composite maps reach the WebGPU recorder through one OMW_WEBGPU hook in compile(); the GL path (OT3-917 mips) is untouched', existsSync(COMPOSITE) ? opts : { skip: 'openmw/ is not present' }, () => {
  const src = readFileSync(COMPOSITE, 'utf8');
  // A declaration and one call, each its own #ifdef; the call returns before the FBO setup.
  assert.equal(src.match(/^#ifdef OMW_WEBGPU$/gm)?.length, 2);
  srcMatch(src, /namespace Terrain::WebGpu\n\{\n {4}bool compileCompositeMap\(CompositeMap& compositeMap, osg::RenderInfo& renderInfo\);\n\}/);
  const call = src.indexOf('if (WebGpu::compileCompositeMap(compositeMap, renderInfo))');
  assert.ok(call > 0 && call < src.indexOf('osg::FrameBufferAttachment attach'), 'the hook runs before the GL FBO');
  assert.ok(call > src.indexOf('referenceCount() <= 1'), 'an unreferenced map is still dropped first');
  // drawImplementation (the time budget and the queues) has no WebGPU branch: both renderers share it.
  const draw = src.slice(src.indexOf('void CompositeMapRenderer::drawImplementation'), src.indexOf('void CompositeMapRenderer::compile'));
  srcNoMatch(draw, /OMW_WEBGPU|WebGpu/);
  srcMatch(src, /ext->glGenerateMipmap\(GL_TEXTURE_2D\)/, 'the WebGL2 mip rebuild stays');
  // The bridge defines the hook, keeps the passes alive until the submit and mips the finished map.
  const bridge = read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  srcMatch(bridge, /bool compileCompositeMap\(CompositeMap& compositeMap, osg::RenderInfo& renderInfo\)/);
  srcMatch(bridge, /keepUntilSubmit\.push_back\(std::move\(map\.mDrawables\[i\]\)\)/);
  srcMatch(bridge, /scene\.generateMips\(dst\)/);
  srcNoMatch(bridge, /nameHas\(drawable, "CompositeMapRenderer"\)/, 'no longer logged as not recorded');
});

const MYGUI_RM = join(ROOT, 'openmw', 'components', 'myguiplatform', 'myguirendermanager.cpp');
test('WG11: the MyGUI WebGPU hook is one OMW_WEBGPU block at the end of myguirendermanager.cpp; the GL draw is untouched', existsSync(MYGUI_RM) ? opts : { skip: 'openmw/ is not present' }, () => {
  const src = readFileSync(MYGUI_RM, 'utf8');
  // One block, the file's tail: nothing above it moves, so __LINE__ in MyGUI's macros (and so the
  // default engine's bytes) stays as it was.
  assert.equal(src.match(/^#if(def)? .*OMW_WEBGPU/gm)?.length, 1, 'one #ifdef OMW_WEBGPU');
  const at = src.indexOf('\n#ifdef OMW_WEBGPU\n');
  assert.ok(at > 0);
  srcMatch(src.slice(at), /^\n#ifdef OMW_WEBGPU\n[\s\S]*\n#endif\n$/, 'the block runs to the end of the file');
  const before = src.slice(0, at);
  srcNoMatch(before, /OMW_WEBGPU|myguiwebgpu|WebGpu/);
  // A single, unnested block.
  assert.equal(src.slice(at).match(/^#(if|ifdef|ifndef)\b/gm)?.length, 1);
  srcMatch(src.slice(at), /#include "myguiwebgpu\.hpp"/);
  srcMatch(src.slice(at), /bool WebGpu::draw\(osg::RenderInfo& renderInfo, const osg::Drawable\* drawable\)/);
  // The bridge implements the other half and calls draw() for the GUI drawable.
  const bridge = read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  srcMatch(bridge, /#include <components\/myguiplatform\/myguiwebgpu\.hpp>/);
  srcMatch(bridge, /void drawBatch\(osg::RenderInfo& renderInfo, const void\* vertices, std::size_t vertexCount, std::size_t arrayBytes\)/);
  srcMatch(bridge, /MyGUIPlatform::WebGpu::draw\(info, drawable\)/);
  // Nothing else in the platform includes the header.
  for (const f of ['myguiplatform.cpp', 'myguirendermanager.hpp', 'myguidatamanager.cpp']) {
    const p = join(ROOT, 'openmw', 'components', 'myguiplatform', f);
    if (existsSync(p)) srcNoMatch(readFileSync(p, 'utf8'), /myguiwebgpu|OMW_WEBGPU/, f);
  }
  // OT3-248: myguitexture.cpp's one OMW_WEBGPU block keeps the GUI images (the WebGPU recorder
  // reads them after the hidden GL upload); every other engine keeps the upstream line.
  const tex = readFileSync(join(ROOT, 'openmw', 'components', 'myguiplatform', 'myguitexture.cpp'), 'utf8');
  srcNoMatch(tex, /myguiwebgpu/);
  assert.equal(tex.match(/OMW_WEBGPU/g)?.length, 1);
  srcMatch(tex, /#ifdef OMW_WEBGPU\n(\s*\/\/[^\n]*\n)*\s*newTexture->setUnRefImageDataAfterApply\(false\);\n#else\n\s*newTexture->setUnRefImageDataAfterApply\(mUsage\.isValue\(MyGUI::TextureUsage::Static\) \? true : false\);\n#endif\n/);
});

const SKYUTIL = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'skyutil.cpp');
test('OT3-249 (WG7): the sun occlusion queries and every particle system are recorded by the bridge alone; the sky, the particles and the WebGL2 draw are untouched', existsSync(SKYUTIL) ? opts : { skip: 'openmw/ is not present' }, () => {
  // No WebGPU code in the engine's sky or particle sources: the default (WebGL2) engine is unchanged.
  for (const f of [['apps', 'openmw', 'mwrender', 'skyutil.cpp'], ['apps', 'openmw', 'mwrender', 'sky.cpp'], ['components', 'nifosg', 'particle.cpp'], ['components', 'nifosg', 'particle.hpp']])
    srcNoMatch(read('openmw', ...f), /OMW_WEBGPU|WebGpu|wgpu/, f.join('/'));
  const su = read('openmw', 'apps', 'openmw', 'mwrender', 'skyutil.cpp');
  // What the bridge mirrors: the queried sun quad, the "visible" query pinned to the far plane,
  // the "total" query without the depth test, and the ratio of their pixel counts.
  srcMatch(su, /queryGeom->addPrimitiveSet\(mGeom->getPrimitiveSet\(0\)\);/);
  srcMatch(su, /depth->setZNear\(far\);\n\s+depth->setZFar\(far\);/);
  srcMatch(su, /queryStateSet->setMode\(GL_DEPTH_TEST, osg::StateAttribute::OFF\);/);
  srcMatch(su, /int visible = mOcclusionQueryVisiblePixels->getQueryGeometry\(\)->getNumPixels\(camera\);/);
  srcMatch(su, /geom->addPrimitiveSet\(new osg::DrawArrays\(osg::PrimitiveSet::TRIANGLE_FAN, 0, 4\)\);/);
  const bridge = read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  const rec = bridge.slice(bridge.indexOf('void Recorder::record(osg::RenderInfo& info, const osg::Drawable* drawable)'));
  const q = rec.indexOf('dynamic_cast<const osg::QueryGeometry*>(drawable)');
  assert.ok(q > 0 && q < rec.indexOf('dynamic_cast<const osg::Geometry*>(drawable)'), 'a QueryGeometry is caught before the generic Geometry branch');
  srcMatch(bridge, /applyQueryDepth\(d\.gl, queryDepthOf\(qg\)\);\n\s+d\.occlusion\.geometry = &qg;\n\s+d\.occlusion\.camera = info\.getCurrentCamera\(\);/);
  srcMatch(bridge, /tr->_numPixels = static_cast<GLint>\(r\.passed\);/);
  srcNoMatch(bridge, /tr->_init = |tr->_active = /, 'OSG\'s GL query bookkeeping is left alone');
  srcMatch(bridge, /template struct ExposeAuto<NifParticleNormalTag, &NifOsg::ParticleSystem::mNormalArray>;/);
  srcMatch(bridge, /stream\(VertexSlot::Normal, &\(\*n\)\[0\]\[0\], 1, 3, true\);/);
  srcNoMatch(bridge, /particle shape not recorded \(only QUAD\)/, 'HEXAGON/USER/QUAD_TRIANGLESTRIP draw as quads, as osgParticle does');
  // WebGL2 (the page did not start WebGPU, or the device is gone): exactly the GL draw.
  srcMatch(bridge, /if \(mOriginal\.valid\(\)\)\n\s+mOriginal->drawImplementation\(info, drawable\);\n\s+else\n\s+drawable->drawImplementation\(info\);/);
  const scene = read('wasm-build', 'webgpu', 'wgpu_scene.cpp');
  assert.equal(scene.match(/d\.occlusionQuerySet = I\.occlusionSet;/g)?.length, 2, 'the canvas/RTT passes and the post scene pass');
  assert.equal(scene.match(/I\.passQueries = I\.occlusionSet != nullptr;/g)?.length, 2);
  srcMatch(scene, /const bool queried = draw\.occlusion\.geometry && I\.passQueries;/);
  srcMatch(scene, /cb\.mode = WGPUCallbackMode_AllowSpontaneous; \/\/ no ASYNCIFY/);
  // (OT3-1017: through the scene pass's recorder, I.passSetViewport.)
  srcMatch(scene, /if \(depthRanged\)\n\s+I\.passSetViewport\(I\.passViewport\[0\], I\.passViewport\[1\], I\.passViewport\[2\], I\.passViewport\[3\], 0\.f, 1\.f\);/);
});

test('finding 825: a pipeline refused off the main thread is not an invisible object for the session', opts, () => {
  const cpp = read('wasm-build', 'webgpu', 'wgpu_scene.cpp');
  const known = cpp.slice(cpp.indexOf('for (PipelineSlot& slot : bucket)'), cpp.indexOf('if (!slot.noted)'));
  srcNoMatch(known, /if \(slot\.failed\)\s*return nullptr;/);
  srcMatch(known, /if \(!slot\.failed && !lastTarget\.syncPipelines\)[^]*?return nullptr;\s*\}[^]*?slot\.pipeline = createNow\(d\);/);
  const done = cpp.slice(cpp.indexOf('static void onPipelineAsync('), cpp.indexOf('// ---- ?wgdump=1'));
  srcMatch(done, /slot\.failed = !ok;/);
});

const S1998 = join(ROOT, 'wasm-build', 'mp-scenarios', 's1998-pipelines-refused.mjs');
test('s1998: its script refuses every pipeline made off the main thread', existsSync(S1998) ? {} : { skip: 'wasm-build/ is not here' }, async () => {
  const { REFUSE_SCRIPT } = await import(pathToFileURL(S1998).href) as { REFUSE_SCRIPT: string };
  class GPUDevice { async createRenderPipelineAsync() { return 'made'; } }
  class GPUPipelineError extends Error { reason: string; constructor(m: string, o: { reason: string }) { super(m); this.reason = o.reason; } }
  const g: Record<string, unknown> = { GPUDevice, GPUPipelineError, Promise }; g.window = g;
  vm.runInNewContext(REFUSE_SCRIPT, g);
  await assert.rejects(new GPUDevice().createRenderPipelineAsync(), (e: GPUPipelineError) => e.reason === 'internal');
  assert.equal(g.__s1998, 1);
});
