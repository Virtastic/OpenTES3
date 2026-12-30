// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3716 (?starlite=1): the small stars as a mesh (mwrender/starfield.hpp) are the ones sky.frag works out in every pixel:
// both are compiled on the host and compared, star by star and along the Milky Way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bootPage } from './outdoorpage';
import { glslCut, hasGpp, runGlsl } from './glslhost';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const MW = join(ROOT, 'openmw/apps/openmw/mwrender'), HEADER = join(MW, 'starfield.hpp');
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8');
const opts = existsSync(MW) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = existsSync(MW) && hasGpp ? {} : { skip: 'no openmw/ or no g++' };
const page = existsSync(join(ROOT, 'play', 'index.html')) ? {} : { skip: 'play/ is not part of the server image' };
const run = (main: string): number[] => {
  const glsl = glslCut(read('openmw/files/shaders/compatibility/sky.frag'), 'const float STAR_GRID', 'omwStarQuad');
  return runGlsl(`#include "${HEADER}"\n${glsl}\nnamespace SF = MWRender::StarField;`, `const SF::Mesh mesh = SF::build();\nconst int way = (int)mesh.mPoints.size() - 4 * mesh.mStars;\n${main}`)[0]!.split(' ').map(Number);
};

test('every star of the shader above the horizon is in the mesh, and the mesh is small', host, () => {
  const [shader, stars, points, bad] = run(`
  int n = 0;
  for (int f = 0; f < 6; ++f) for (int i = -64; i < 64; ++i) for (int j = -64; j < 64; ++j) {
    vec3 key(i + 97.f, j + 97.f, f * 41.f + 13.f); if (!(omwStarHash(key) < STAR_SHARE)) continue;
    vec2 at((i + .5f + .6f * (omwStarHash(key + 17.f) - .5f)) / 64, (j + .5f + .6f * (omwStarHash(key + 43.f) - .5f)) / 64); float up = f % 2 ? 1.f : -1.f;
    vec3 c = normalize(f < 2 ? vec3(at, up) : f < 4 ? vec3(up, at) : vec3(at.x, up, at.y));
    if (SF::fade({ c.x, c.y, c.z }) > 0) ++n;
  }
  int bad = 0; for (unsigned short v : mesh.mTriangles) if (v >= mesh.mPoints.size()) ++bad;
  std::printf("%d %d %d %d\\n", n, mesh.mStars, (int)mesh.mPoints.size(), bad);`);
  assert.equal(stars, shader);
  assert.ok(stars! > 1200 && stars! < 2100, `${stars} stars`);
  assert.ok(points! < 20000, `${points} points`); // an index has 16 bits
  assert.equal(bad, 0);
});

test('a star of the mesh has the place, colour and size of the shader\'s, at 1080, 720 and 480 lines', host, () => {
  const [all, far, bright] = run(`
  int all = 0, far = 0, bright = 0;
  for (int s = 0; s < mesh.mStars; ++s) {
    const SF::Point* p = &mesh.mPoints[way + 4 * s];
    vec3 c, r(p[1].mAt.x - p[0].mAt.x, p[1].mAt.y - p[0].mAt.y, p[1].mAt.z - p[0].mAt.z); r = normalize(r);
    for (int i = 0; i < 4; ++i) c += vec3(p[i].mAt.x, p[i].mAt.y, p[i].mAt.z) * .25f;
    for (float px : { 0.00097f, 0.00145f, 0.0022f }) for (float at : { 0.f, 0.4f, 0.8f, 1.2f }) {
      vec3 d = normalize(c + r * (at * STAR_RADIUS)), a = omwStarField(d, px), b = omwStarQuad(vec3(p->mColour.x, p->mColour.y, p->mColour.z), vec2(at, 0.f), px / STAR_RADIUS);
      const SF::Vec w = SF::milkyWay({ d.x, d.y, d.z });
      ++all; if (b.z > 0.3f) ++bright;
      if (max(abs(a.x - b.x - w.x), max(abs(a.y - b.y - w.y), abs(a.z - b.z - w.z))) > 0.02f) ++far;
    }
  }
  std::printf("%d %d %d\\n", all, far, bright);`);
  assert.ok(bright! > 1000, `${bright} samples on something bright`);
  assert.ok(far! < all! / 100, `${far} of ${all} samples differ by more than 5 steps of 255`); // a star at the rim of its cell is cut there by the shader alone
});

test('the band of the Milky Way is the shader\'s between its points too', host, () => {
  const [all, far, worst] = run(`
  int all = 0, far = 0; float worst = 0;
  for (size_t t = 0; t + 2 < mesh.mTriangles.size() && mesh.mTriangles[t] < way; t += 3) {
    const SF::Point &a = mesh.mPoints[mesh.mTriangles[t]], &b = mesh.mPoints[mesh.mTriangles[t + 1]], &c = mesh.mPoints[mesh.mTriangles[t + 2]];
    if (a.mU != 0 || a.mV != 0) std::printf("-1 ");
    vec3 d = normalize(vec3(a.mAt.x + b.mAt.x + c.mAt.x, a.mAt.y + b.mAt.y + c.mAt.y, a.mAt.z + b.mAt.z + c.mAt.z));
    float off = abs(omwStarField(d, 0.00097f).z - (a.mColour.z + b.mColour.z + c.mColour.z) / 3);
    ++all; if (off > 0.004f) ++far; else worst = max(worst, off); // 0.004: one step of 255; a star stands in the way now and then
  }
  std::printf("%d %d %.5f\\n", all, far, worst);`);
  assert.ok(all! > 4000, `${all} triangles`);
  assert.ok(far! < all! / 50, `${far} of ${all} are more than a step of 255 off (${worst})`);
});

test('off by default; the shader takes the mesh by the uniform it has, no new variant', opts, () => {
  srcMatch(read('openmw/files/settings-default.cfg'), /\nweb star quads = false\n/);
  srcMatch(read('openmw/apps/openmw/mwrender/sky.cpp'), /if \(Settings::shaders\(\)\.mWebStarField\)\s*\{\s*osg::ref_ptr<osg::Node> stars = createStarDome\(Settings::shaders\(\)\.mWebStarQuads\);/);
  srcMatch(read('openmw/apps/openmw/mwrender/skyutil.cpp'), /if \(quads\)\s*stateset->getUniform\("starLayer"\)->set\(2\.f\);/);
  const frag = read('openmw/files/shaders/compatibility/sky.frag');
  srcMatch(frag, /if \(starLayer > 1\.5\)\s*\{\s*float pixel = max\(length\(dFdx\(diffuseMapUV\)\), length\(dFdy\(diffuseMapUV\)\)\);\s*color = vec4\(omwStarQuad\(passColor\.rgb, diffuseMapUV, pixel\), passColor\.a \* opacity\);\s*return;\s*\}\s*if \(starLayer > 0\.5\)/);
  assert.ok(!/@\w*[sS]tar/.test(frag), 'no define');
});

test('?starlite=1 brings the stars along on low; ?stars=0 and the server\'s off list win', page, () => {
  const lines = (q: string): string => bootPage(`?stream${q}`).text.split('\n').filter((l) => l.startsWith('web star ')).join('; ');
  assert.equal(lines('&tier=low'), 'web star field = true; web star quads = true', 'on for low (the maintainer, 2026-12-27)');
  assert.equal(lines('&tier=low&starlite=0'), '');
  assert.equal(lines('&tier=low&starlite=1'), 'web star field = true; web star quads = true');
  assert.equal(lines('&tier=low&starlite=1&stars=0'), '');
  assert.equal(lines('&tier=low&stars=1&starlite=1&stars=0'), 'web star field = true; web star quads = true', 'the first one counts, as for every look');
  assert.equal(lines('&tier=mid'), 'web star field = true');
  assert.equal(lines('&tier=mid&starlite=1'), 'web star field = true; web star quads = true');
});
