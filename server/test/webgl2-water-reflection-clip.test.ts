// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1016: the web water reflection's shader clip kept the wrong half-space. The @useGLES scene
// shaders (objects/terrain/bs; groundcover the same way) compute passClipDist on
// osg_ViewMatrixInverse * viewPos. osgUtil::SceneView sets osg_ViewMatrixInverse once per frame from
// the MAIN camera, and the reflection RTT camera is RELATIVE_RF (CullVisitor pre-multiplies its view
// matrix onto the main view), so inside it the shader sees a scene point times the reflection's own
// view matrix, the mirror scale(1,1,-1) * translate(0,0,2wl): z' = 2wl - z. water.cpp published the
// world-space plane (0,0,1,-wl), "keep z >= wl", which in that frame keeps true z <= wl: the
// reflection held the underwater geometry and dropped everything above the water, the opposite of
// desktop's ClipCullNode. Hidden on the live web because play/index.html defaults [Water]
// reflection detail to 0 (sky + Mask_Scene; the sky shaders do not clip). Fix: the Reflection asks
// its ClipCullNode to publish the plane (setPublishWebClip), as the refraction does since OT3-1014:
// desktop's plane, clipFudge and flip included, carried through the camera's view matrix.
// This test reads the source and checks the maths against desktop's ClipNode at sample points.
// Skips the source checks when openmw/ is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const OPENMW = join(ROOT, 'openmw');
const MWRENDER = join(OPENMW, 'apps', 'openmw', 'mwrender');
const SHADERS = join(OPENMW, 'files', 'shaders', 'compatibility');
const opts = existsSync(join(MWRENDER, 'water.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string) => readFileSync(p, 'utf8');

/** The `#ifdef __EMSCRIPTEN__ ... #endif` blocks of a source (no nesting in these web blocks). */
function webBlocks(src: string): string[] {
  return [...src.matchAll(/#ifdef __EMSCRIPTEN__\n([\s\S]*?)\n\s*#(?:endif|else)/g)].map((m) => m[1] ?? '');
}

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

/** Reflection::setWaterLevel's view matrix; it is its own inverse. */
const mirror = (wl: number): Mat => mul(scale([1, 1, -1]), translate([0, 0, 2 * wl]));

test('OT3-1016: the web reflection publishes the clip node\'s plane; the old world-space plane is gone', opts, () => {
  const water = read(join(MWRENDER, 'water.cpp'));
  const reflection = water.slice(water.indexOf('class Reflection : public SceneUtil::RTTNode'), water.indexOf('class DepthClampCallback'));
  assert.ok(webBlocks(reflection).some((b) => /mClipCullNode->setPublishWebClip\(true\);/.test(b)), 'web-only publish');
  srcNoMatch(reflection, /mClipPlane/, 'no fixed (0,0,1,-wl) plane any more');
  srcNoMatch(reflection, /clip->set\(/, 'apply() no longer overwrites the published plane');
  // The uniform still exists on the camera (FlipCallback writes it; WebGPU flags the clip pass by it).
  assert.ok(webBlocks(reflection).some((b) => /addUniform\(new osg::Uniform\("clipPlane"/.test(b)));
  // The frame the maths below assumes: a RELATIVE_RF camera with the mirror view, the desktop plane
  // (0,0,1) at the water level, and the shaders' passClipDist on osg_ViewMatrixInverse * viewPos.
  srcMatch(reflection, /camera->setReferenceFrame\(osg::Camera::RELATIVE_RF\);/);
  srcMatch(reflection, /mViewMatrix = osg::Matrix::scale\(1, 1, -1\) \* osg::Matrix::translate\(0, 0, 2 \* waterLevel\);/);
  srcMatch(reflection, /mClipCullNode->setPlane\(osg::Plane\(osg::Vec3d\(0, 0, 1\), osg::Vec3d\(0, 0, waterLevel\)\)\);/);
  for (const f of ['objects.vert', 'terrain.vert', join('bs', 'default.vert'), join('bs', 'nolighting.vert')])
    srcMatch(read(join(SHADERS, f)), /passClipDist = dot\(\(osg_ViewMatrixInverse \* viewPos\)\.xyz, clipPlane\.xyz\) \+ clipPlane\.w;/, f);
  srcMatch(read(join(SHADERS, 'groundcover.vert')), /vec4 worldPos = osg_ViewMatrixInverse \* gl_ModelViewMatrix \* displacedVertex;/);
});

test('OT3-1016: the published reflection plane keeps exactly what desktop\'s ClipNode keeps; the old plane kept the other side', () => {
  // The reflection camera's modelview is mirror(wl) * mainView, so the eye FlipCallback sees
  // (cv->getEyePoint(), the inverse modelview's translation) is the main eye mirrored in the water.
  // FlipCallback: node = T(n * clipFudge) * [S(1,1,-1) if flipped] * T(n * -d); the ClipNode keeps
  // dot(n, x) >= 0 for x in its frame (scene point p = x * node). The shader sees p * mirror(wl).
  let rnd = 4242;
  const rand = (lo: number, hi: number) => { rnd = (rnd * 16807) % 2147483647; return lo + (hi - lo) * (rnd / 2147483647); }; // Park-Miller
  const n = [0, 0, 1];
  let checked = 0, oldAgrees = 0, far = 0, flippedSeen = 0;
  for (let trial = 0; trial < 800; trial++) {
    const wl = rand(-500, 500), mainEyeZ = rand(-1500, 1500), fov = rand(30, 100);
    const view = mirror(wl);
    const eyeZ = rowMul([rand(-5000, 5000), rand(-5000, 5000), mainEyeZ, 1], view)[2]!; // mirror is self-inverse
    const d = -dot(n, [0, 0, wl]);
    const flipped = dot(n, [0, 0, eyeZ]) + d > 0; // eye under the water -> mirrored eye above -> flipped
    if (flipped) flippedSeen++;
    assert.equal(flipped, mainEyeZ < wl);
    const clipFudge = Math.abs(Math.abs(d) - eyeZ) * fov / -15000 - 2.5;
    const node = mul(mul(translate(n.map((x) => x * clipFudge)), flipped ? scale([1, 1, -1]) : ident()), translate(n.map((x) => x * -d)));
    const plane = webShaderClipPlane(n, d, flipped, clipFudge, view);
    const oldPlane = [0, 0, 1, -wl];
    for (let k = 0; k < 10; k++) {
      const x = [rand(-3000, 3000), rand(-3000, 3000), rand(-3000, 3000)];
      if (Math.abs(dot(n, x)) < 1e-3) continue;
      const p = rowMul([...x, 1], node);
      const shader = rowMul(p, view);
      const desktop = dot(n, x) >= 0;
      assert.equal(dot(plane, shader) >= 0, desktop, `wl ${wl} eye ${mainEyeZ} flipped ${flipped}`);
      checked++;
      // The old plane, outside the few units of clip fudge around the water level.
      if (!flipped && Math.abs(p[2]! - wl) > 50) {
        far++;
        if ((dot(oldPlane, shader) >= 0) === desktop) oldAgrees++;
      }
    }
  }
  assert.ok(checked > 7000, `checked ${checked}`);
  assert.ok(flippedSeen > 100 && flippedSeen < 700, 'both the above- and under-water eye are sampled');
  assert.ok(far > 2000);
  assert.equal(oldAgrees, 0, 'the old plane kept the opposite half-space at every point away from the water level');
  // Eye 200 u above water at 0, fov 60: desktop's reflection keeps z >= -3.3. Shader frame z' = -z,
  // so the published plane is (0,0,-1,3.3); the old one, (0,0,1,0), kept z <= 0.
  const p = webShaderClipPlane(n, 0, false, 200 * 60 / -15000 - 2.5, mirror(0));
  assert.deepEqual(p.map((v) => Math.round(v * 1000) / 1000 + 0), [0, 0, -1, 3.3]);
  const dockTop = rowMul([0, 0, 120, 1], mirror(0)), seabed = rowMul([0, 0, -300, 1], mirror(0));
  assert.ok(dot(p, dockTop) >= 0 && dot(p, seabed) < 0, 'new: the dock is reflected, the seabed is not');
  assert.ok(dot([0, 0, 1, 0], dockTop) < 0 && dot([0, 0, 1, 0], seabed) >= 0, 'old: the other way round');
});
