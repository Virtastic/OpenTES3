// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1014: on the web the water never saw the shore. RTTNode (components/sceneutil/rtt.cpp) gave
// its depth attachments LINEAR filters, and GLES 3.0 section 3.8.13 leaves a depth texture with no
// compare mode and a LINEAR filter INCOMPLETE: WebGL2 read (0,0,0,1), the far plane under the web's
// reverse-Z, from water.frag's refractionDepthMap at every texel -- the full depth tint in the
// shallows, no shore fade, no bump suppression (desktop draws a soft shore). Precipitation
// occlusion's orthoDepthMap had the same setup (rain through roofs, when that setting is on).
// Fix: NEAREST under __EMSCRIPTEN__ (as OT3-962 did for the post depth targets), and the web
// refraction's shader clip plane now takes the clip node's clipFudge (and flip): without it the
// refraction lost the geometry right at the waterline, and with a real shore depth those texels
// showed the RTT clear colour as a dotted bright fringe. Engine C++ only builds in a bake, so this
// reads the source; the clip plane's formula is also checked numerically against the matrix chain
// ClipCullNode's FlipCallback builds. WebGPU follows by itself (OT3-1012's glReadsIncompleteDepth
// judges the filter; scene_logic_test.cpp has the NEAREST case). Skips when openmw/ is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const OPENMW = join(ROOT, 'openmw');
const MWRENDER = join(OPENMW, 'apps', 'openmw', 'mwrender');
const opts = existsSync(join(MWRENDER, 'water.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string) => readFileSync(p, 'utf8');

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

/** The `#ifdef __EMSCRIPTEN__ ... #endif` blocks of a source (no nesting in these web blocks). */
function webBlocks(src: string): string[] {
  return [...src.matchAll(/#ifdef __EMSCRIPTEN__\n([\s\S]*?)\n\s*#(?:endif|else)/g)].map((m) => m[1] ?? '');
}

test('OT3-1014: RTTNode depth attachments sample NEAREST on the web, after the LINEAR every attachment gets', opts, () => {
  const rtt = read(join(OPENMW, 'components', 'sceneutil', 'rtt.cpp'));
  // The helper: depth formats only (colour attachments keep LINEAR), NEAREST min and mag.
  const helper = body(rtt, 'void setWebDepthFilter(osg::Texture* texture, GLint internalFormat)');
  assert.match(helper, /if \(!SceneUtil::isDepthFormat\(internalFormat\)\)\s*return;/);
  assert.match(helper, /texture->setFilter\(osg::Texture::MIN_FILTER, osg::Texture::NEAREST\);/);
  assert.match(helper, /texture->setFilter\(osg::Texture::MAG_FILTER, osg::Texture::NEAREST\);/);
  assert.ok(webBlocks(rtt).some((b) => b.includes('void setWebDepthFilter(')), 'the helper is web-only');
  // Both creators call it under __EMSCRIPTEN__, after their LINEAR filters (a later setFilter wins).
  for (const [sig, v] of [
    ['osg::Texture2D* RTTNode::createTexture(GLint internalFormat)', 'texture'],
    ['osg::Texture2DArray* RTTNode::createTextureArray(GLint internalFormat)', 'textureArray'],
  ] as const) {
    const fn = body(rtt, sig);
    const linear = fn.indexOf(`${v}->setFilter(osg::Texture::MAG_FILTER, osg::Texture::LINEAR);`);
    const call = fn.indexOf(`setWebDepthFilter(${v}, internalFormat);`);
    assert.ok(linear > 0, `${sig}: LINEAR (desktop unchanged)`);
    assert.ok(call > linear, `${sig}: the web NEAREST follows the LINEAR`);
    assert.ok(webBlocks(fn).some((b) => b.includes(`setWebDepthFilter(${v}, internalFormat);`)), `${sig}: web-only`);
  }
  // The texture the water samples is one of those: no depth texture attached by setDefaults.
  const water = read(join(MWRENDER, 'water.cpp'));
  assert.match(water, /setDepthBufferInternalFormat\(GL_DEPTH24_STENCIL8\);/);
  assert.match(water, /stateset->setTextureAttributeAndModes\(3, mRefraction->getDepthTexture\(cv\), osg::StateAttribute::ON\);/);
  assert.doesNotMatch(water, /attach\(osg::Camera::PACKED_DEPTH_STENCIL_BUFFER/);
  assert.match(read(join(OPENMW, 'components', 'sceneutil', 'depth.cpp')), /GL_DEPTH24_STENCIL8,/); // isDepthFormat knows it
});

test('OT3-1014: precipitation occlusion\'s orthoDepthMap samples NEAREST on the web', opts, () => {
  const src = read(join(MWRENDER, 'precipitationocclusion.cpp'));
  const ctor = body(src, 'PrecipitationOccluder::PrecipitationOccluder(');
  const linear = ctor.indexOf('mDepthTexture->setFilter(osg::Texture::MAG_FILTER, osg::Texture::LINEAR);');
  assert.ok(linear > 0, 'desktop keeps LINEAR');
  const web = webBlocks(ctor).join('\n');
  assert.match(web, /mDepthTexture->setFilter\(osg::Texture::MIN_FILTER, osg::Texture::NEAREST\);/);
  assert.match(web, /mDepthTexture->setFilter\(osg::Texture::MAG_FILTER, osg::Texture::NEAREST\);/);
  assert.ok(ctor.indexOf('osg::Texture::NEAREST') > linear, 'NEAREST after the LINEAR');
  assert.doesNotMatch(ctor, /setShadowComparison/); // no compare mode: the filter decides completeness
});

// ---- the clip plane ---------------------------------------------------------------------------

type Mat = number[][]; // OSG row-vector convention: p' = p * M, translation in row 3
const ident = (): Mat => [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (i === j ? 1 : 0)));
const mul = (a: Mat, b: Mat): Mat => a.map((_, i) => [0, 1, 2, 3].map((j) => a[i]!.reduce((s, _v, k) => s + a[i]![k]! * b[k]![j]!, 0)));
const translate = (v: number[]): Mat => { const m = ident(); m[3] = [v[0]!, v[1]!, v[2]!, 1]; return m; };
const scale = (v: number[]): Mat => { const m = ident(); m[0]![0] = v[0]!; m[1]![1] = v[1]!; m[2]![2] = v[2]!; return m; };
const rowMul = (p: number[], m: Mat) => [0, 1, 2, 3].map((j) => p.reduce((s, v, k) => s + v * m[k]![j]!, 0));
const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i]!, 0);

/** water.cpp webShaderClipPlane, transcribed: (Sn, d * dot(Sn, n) - clipFudge), then Plane::transform(view). */
function webShaderClipPlane(n: number[], d: number, flipped: boolean, clipFudge: number, viewInverse: Mat): number[] {
  const sn = flipped ? [n[0]!, n[1]!, -n[2]!] : n;
  const p = [...sn, d * dot(sn, n) - clipFudge];
  // osg::Plane::transform(M) = transformProvidingInverse(M^-1): vec = M^-1 * vec (column form)
  return [0, 1, 2, 3].map((i) => dot(viewInverse[i]!, p));
}

test('OT3-1014: the web refraction clip plane is the clip node\'s, clipFudge and flip included, published in the camera\'s cull', opts, () => {
  const water = read(join(MWRENDER, 'water.cpp'));
  // The formula the numeric test below proves.
  const fn = body(water, 'static osg::Vec4f webShaderClipPlane(');
  assert.match(fn, /const osg::Vec3d sn = flipped \? osg::Vec3d\(n\.x\(\), n\.y\(\), -n\.z\(\)\) : n;/);
  assert.match(fn, /osg::Plane plane\(sn, cullPlane\[3\] \* \(sn \* n\) - clipFudge\);/);
  assert.match(fn, /plane\.transform\(cameraView\);/);
  // FlipCallback: the same flip test and clipFudge it applies to the ClipNode, then the uniform of
  // the camera being culled (the RTT camera), with that camera's own view matrix.
  const flip = body(water, 'void operator()(osg::Node* node, osgUtil::CullVisitor* cv)\n            {\n                osg::Vec3d eyePoint');
  assert.match(flip, /const bool flipped\s*= mCullPlane->intersect\(osg::BoundingSphere\(osg::Vec3d\(0, 0, eyePoint\.z\(\)\), 0\)\) > 0;\s*if \(flipped\)/);
  assert.match(flip, /constexpr double clipFudgeMin = 2\.5;/);
  const fudge = flip.indexOf('modelViewMatrix->preMultTranslate(mCullPlane->getNormal() * clipFudge);');
  const publish = flip.indexOf('clip->set(webShaderClipPlane(*mCullPlane, flipped, clipFudge, camera->getViewMatrix()));');
  assert.ok(fudge > 0 && publish > fudge, 'published after the fudge is computed');
  assert.ok(publish < flip.indexOf('traverse(node, cv);'), 'before the scene below is culled');
  const web = webBlocks(flip).join('\n');
  assert.match(web, /if \(\*mPublishWebClip\)/);
  assert.match(web, /osg::Camera\* camera = cv->getCurrentCamera\(\);/);
  assert.match(web, /stateset->getUniform\("clipPlane"\)/);
  // Only the refraction publishes (the reflection keeps its own plane, OT3-1014 left it as it was).
  const refraction = water.slice(water.indexOf('class Refraction : public SceneUtil::RTTNode'), water.indexOf('class Reflection : public SceneUtil::RTTNode'));
  const reflection = water.slice(water.indexOf('class Reflection : public SceneUtil::RTTNode'), water.indexOf('class DepthClampCallback'));
  assert.ok(webBlocks(refraction).some((b) => /mClipCullNode->setPublishWebClip\(true\);/.test(b)));
  assert.doesNotMatch(reflection, /setPublishWebClip/);
  // The old unfudged per-frame plane (exactly the water level) is gone from the refraction.
  assert.doesNotMatch(refraction, /mClipPlane/);
  assert.match(refraction, /addUniform\(new osg::Uniform\("clipPlane", osg::Vec4f\(0\.f, 0\.f, -1\.f, 0\.f\)\)\)/); // WebGPU's WG8 still sees it
});

test('OT3-1014: the published plane keeps exactly what desktop\'s ClipNode keeps, and the refraction reaches above the waterline', () => {
  // FlipCallback: MV' = T(n * clipFudge) * [S(1,1,-1) if flipped] * T(n * -d) * MV (preMult order);
  // the ClipNode keeps dot(n, x) >= 0 in that frame. The shader sees scene point * camera view.
  let rnd = 12345;
  const rand = (lo: number, hi: number) => { rnd = (rnd * 16807) % 2147483647; return lo + (hi - lo) * (rnd / 2147483647); }; // Park-Miller
  let checked = 0;
  for (let trial = 0; trial < 400; trial++) {
    const wl = rand(-500, 500), eyeZ = rand(-1500, 1500), fov = rand(30, 100);
    for (const n of [[0, 0, -1], [0, 0, 1]]) { // refraction, reflection
      const d = -dot(n, [0, 0, wl]);
      const flipped = dot(n, [0, 0, eyeZ]) + d > 0;
      const clipFudge = Math.abs(Math.abs(d) - eyeZ) * fov / -15000 - 2.5;
      const node = mul(mul(translate(n.map((x) => x * clipFudge)), flipped ? scale([1, 1, -1]) : ident()), translate(n.map((x) => x * -d)));
      const rs = [1, 0.5, 0.8][trial % 3]!; // [Water] refraction scale
      const view = mul(scale([1, 1, rs]), translate([0, 0, (1 - rs) * wl]));
      const viewInverse = mul(translate([0, 0, -(1 - rs) * wl]), scale([1, 1, 1 / rs]));
      const plane = webShaderClipPlane(n, d, flipped, clipFudge, viewInverse);
      for (let k = 0; k < 10; k++) {
        const x = [rand(-3000, 3000), rand(-3000, 3000), rand(-3000, 3000)];
        if (Math.abs(dot(n, x)) < 1e-3) continue;
        const shader = rowMul(rowMul([...x, 1], node), view);
        assert.equal(dot(plane, shader) >= 0, dot(n, x) >= 0, `wl ${wl} eye ${eyeZ} n ${n} flipped ${flipped}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 7000);
  // The case of the fringe: eye 200 u above water at 0, fov 60 -> the refraction keeps z <= 3.3
  // (the unfudged web plane kept z <= 0, losing the shore right at the waterline).
  const p = webShaderClipPlane([0, 0, -1], 0, false, 200 * 60 / -15000 - 2.5, ident());
  assert.deepEqual(p.map((v) => Math.round(v * 1000) / 1000 + 0), [0, 0, -1, 3.3]);
});
