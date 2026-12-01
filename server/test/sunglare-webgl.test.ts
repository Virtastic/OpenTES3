// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-925: WebGL2 drew neither the sun flash nor the sun glare (OSG finds no occlusion query
// support on the GLES3 build, so both pixel counts stayed 0). skyutil.cpp now has a web-only
// GridQueryGeometry (boolean ANY_SAMPLES_PASSED per cell of a 4x4 grid, the WebGPU path's
// substitute), behind [Video] web sun glare, ON by default since the maintainer's call of
// 2026-11-30 (?sunglare=0 turns it off for one boot, webgfxsettings.test.ts). These pin the gate:
// off = OSG's own QueryGeometry and the query StateSets exactly as before; desktop untouched. The
// grid logic is host-tested in wasm-build/webgpu/test/sun_query_grid_test.cpp (webgpu-logic.test.ts).
//
// The b7c67860 bake died the first time the sun was queried with ?sunglare=1: "[pump] frame threw:
// TypeError: Cannot read properties of null (reading 'createQueryEXT') at
// _emscripten_glGenQueriesEXT". osg::GLExtensions resolves glGenQueries & co through emscripten's
// GetProcAddress, whose "sloppy" lookup (system/lib/gl/gl.c) maps "glGenQueries" to WebGL1's
// EXT_disjoint_timer_query entry points, absent on a WebGL2 context. The grid now calls WebGL2's
// own query functions (GLES3/gl3.h) directly; the last test pins that.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const skyutilPath = join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'skyutil.cpp');
const gridPath = join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'sunquerygrid.hpp');
const videoPath = join(root, 'openmw', 'components', 'settings', 'categories', 'video.hpp');
const defaultsPath = join(root, 'openmw', 'files', 'settings-default.cfg');
const opts = existsSync(skyutilPath) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string): string => readFileSync(p, 'utf8');

/** The `#ifdef __EMSCRIPTEN__` block (to its matching #else/#endif) that contains `index`, or null. */
function webBlockAround(src: string, index: number): string | null {
  const lines = src.split('\n');
  let off = 0;
  const stack: { start: number; web: boolean }[] = [];
  for (const line of lines) {
    const t = line.trim();
    if (/^#if/.test(t)) stack.push({ start: off, web: t === '#ifdef __EMSCRIPTEN__' });
    else if (/^#else/.test(t) || /^#elif/.test(t)) {
      const top = stack[stack.length - 1];
      if (top && top.web && index >= top.start && index < off) return src.slice(top.start, off);
      if (top) top.web = false; // the other branch is not the web one
    } else if (/^#endif/.test(t)) {
      const top = stack.pop();
      if (top && top.web && index >= top.start && index < off) return src.slice(top.start, off);
    }
    off += line.length + 1;
  }
  return null;
}

test('OT3-925: [Video] web sun glare exists and is on by default', opts, () => {
  assert.match(read(videoPath), /SettingValue<bool> mWebSunGlare\{ mIndex, "Video", "web sun glare" \};/);
  const cfg = read(defaultsPath);
  const video = cfg.slice(cfg.indexOf('\n[Video]\n'), cfg.indexOf('\n[', cfg.indexOf('\n[Video]\n') + 1));
  assert.match(video, /^web sun glare = true$/m, 'the default is on (the maintainer, 2026-11-30): WebGL2 draws the sun flash and glare');
});

test('OT3-925: off (and on desktop) the sun queries are OSG\'s own QueryGeometry, as before', opts, () => {
  const su = read(skyutilPath);
  // Desktop: the upstream line, alone in the non-web branch.
  assert.match(su, /#else\n\s+osg::ref_ptr<osg::QueryGeometry> queryGeom = new osg::QueryGeometry\(oqn->getName\(\)\);\n#endif/);
  // Web: the setting decides, read once at creation; off is osg::QueryGeometry.
  const decl = su.indexOf('const bool gridQueries = Settings::video().mWebSunGlare;');
  assert.ok(decl > 0, 'the gate reads [Video] web sun glare');
  assert.ok(webBlockAround(su, decl), 'the gate is web-only');
  assert.match(su, /queryGeom = gridQueries\n\s+\? osg::ref_ptr<osg::QueryGeometry>\(new GridQueryGeometry\(oqn->getName\(\)\)\)\n\s+: osg::ref_ptr<osg::QueryGeometry>\(new osg::QueryGeometry\(oqn->getName\(\)\)\);/);
  // Every other use of the gate is a guarded statement inside a web block, so with it off the
  // code runs exactly the old statements (the grid cells, the PROTECTED depth state).
  const uses = [...su.matchAll(/gridQueries/g)].map((m) => m.index!);
  assert.equal(uses.length, 5, 'declaration, ternary, buildCells, visible depth, total depth test');
  for (const at of uses) {
    assert.ok(webBlockAround(su, at), `gridQueries at ${at} is inside #ifdef __EMSCRIPTEN__`);
    const line = su.slice(su.lastIndexOf('\n', at) + 1, su.indexOf('\n', at)).trim();
    if (line.startsWith('const bool gridQueries') || line.startsWith('osg::ref_ptr<osg::QueryGeometry> queryGeom = gridQueries')) continue;
    assert.equal(line, 'if (gridQueries)', `a guarded statement: ${line}`);
  }
  assert.match(su, /if \(gridQueries\)\n\s+static_cast<GridQueryGeometry\*>\(queryGeom\.get\(\)\)->buildCells\(\);/);
  assert.match(su, /if \(gridQueries\)\n\s+queryStateSet->setAttributeAndModes\(\n\s+depth, osg::StateAttribute::ON \| osg::StateAttribute::PROTECTED\);/);
  assert.match(su, /if \(gridQueries\)\n\s+queryStateSet->setMode\(GL_DEPTH_TEST, osg::StateAttribute::OFF \| osg::StateAttribute::PROTECTED\);/);
  // The unguarded upstream state stays (what desktop and the off path apply).
  assert.match(su, /depth->setWriteMask\(false\);\n\s+queryStateSet->setAttributeAndModes\(depth\);\n/);
  assert.match(su, /queryStateSet->setMode\(GL_DEPTH_TEST, osg::StateAttribute::OFF\);\n/);
  // getVisibleRatio still divides the two QueryGeometry pixel counts (where the grid writes).
  assert.match(su, /int visible = mOcclusionQueryVisiblePixels->getQueryGeometry\(\)->getNumPixels\(camera\);/);
  assert.match(su, /int total = mOcclusionQueryTotalPixels->getQueryGeometry\(\)->getNumPixels\(camera\);/);
});

test('OT3-925: the grid queries are web-only booleans, one per cell, written where getNumPixels reads', opts, () => {
  const su = read(skyutilPath);
  const cls = su.indexOf('class GridQueryGeometry : public osg::QueryGeometry');
  assert.ok(cls > 0);
  const block = webBlockAround(su, cls);
  assert.ok(block, 'GridQueryGeometry is compiled only under __EMSCRIPTEN__');
  assert.match(block, /constexpr GLenum anySamplesPassed = 0x8C2F; \/\/ GL_ANY_SAMPLES_PASSED/);
  assert.ok(!/glBeginQuery\(GL_SAMPLES_PASSED|GL_SAMPLES_PASSED_ARB|0x8914/.test(su), 'WebGL2 has no GL_SAMPLES_PASSED');
  assert.match(block, /::glBeginQuery\(anySamplesPassed, cam\.ids\[c\]\);\n\s+mCells->getPrimitiveSet\(c\)->draw\(state, usingVbo\);\n\s+::glEndQuery\(anySamplesPassed\);/);
  // An unanswered round keeps the previous count and issues nothing (WebGL answers a frame later).
  assert.match(block, /if \(!cam\.round\.answered\(available, cellCount\)\)\n\s+return;/);
  assert.match(block, /storeCount\(camera, MWRender::SunQueryGrid::countPassed\(answers, cellCount\)\);/);
  assert.match(block, /tr->_numPixels = static_cast<GLint>\(passed\);/);
  // The query geometry keeps the sun quad's 4 vertices; the cells are a separate geometry.
  assert.match(block, /MWRender::SunQueryGrid::buildCells\(corners, uvs, MWRender::SunQueryGrid::kGrid, pos, uv\);/);
  assert.match(block, /cells->addPrimitiveSet\(new osg::DrawArrays\(osg::PrimitiveSet::TRIANGLE_FAN, c \* 4, 4\)\);/);
  // The header is pure (host-tested): no OSG, no GL.
  const grid = read(gridPath);
  assert.doesNotMatch(grid, /#include <osg|#include <GL|#include <GLES/);
  assert.match(grid, /constexpr std::uint32_t kGrid = 4;/);
});

test('OT3-925: the grid queries call WebGL2\'s own query functions, never osg::GLExtensions\' (emscripten maps those to WebGL1 EXT)', opts, () => {
  const su = read(skyutilPath);
  const cls = su.indexOf('class GridQueryGeometry : public osg::QueryGeometry');
  const block = webBlockAround(su, cls)!;
  assert.ok(block);
  // No query call through an osg::GLExtensions pointer (ext->glGenQueries resolved to
  // emscripten_glGenQueriesEXT: GLctx.disjointTimerQueryExt.createQueryEXT on a null extension).
  assert.doesNotMatch(block, /ext->gl\w*Quer/, 'no query through osg::GLExtensions');
  assert.doesNotMatch(block, /get<osg::GLExtensions>|GLExtensions\s*\*/, 'GridQueryGeometry does not take osg::GLExtensions');
  // Every query entry point is the global GLES3 one.
  for (const fn of ['glGenQueries', 'glBeginQuery', 'glEndQuery', 'glGetQueryObjectuiv', 'glDeleteQueries']) {
    const calls = [...block.matchAll(new RegExp(`(\\S?)\\b${fn}\\(`, 'g'))];
    assert.ok(calls.length > 0, `${fn} is called`);
    for (const m of calls) assert.equal(m[1], ':', `${fn} is called as ::${fn} (WebGL2's own), not through a pointer`);
  }
  // OSG's deleteQueryObject goes through QueryObjectManager and the same EXT pointer.
  assert.doesNotMatch(block, /deleteQueryObject/);
  // Deleted only for a given context; releaseGLObjects(nullptr) forgets the names.
  assert.match(block, /if \(it->second\.init && state\)\n\s+::glDeleteQueries\(/);
  // The GLES3 prototypes come in only on the web build.
  const inc = su.indexOf('#include <GLES3/gl3.h>');
  assert.ok(inc > 0 && webBlockAround(su, inc), 'GLES3/gl3.h is included inside #ifdef __EMSCRIPTEN__');
});

test('OT3-925 review: a lost context (query id 0) never reaches beginQuery: the camera retries on a later frame', opts, () => {
  const src = read(skyutilPath);
  const gen = src.indexOf('::glGenQueries(');
  const init = src.indexOf('cam.init = true;', gen);
  assert.ok(gen > 0 && init > gen, 'glGenQueries then init');
  assert.match(src.slice(gen, init), /if \(cam\.ids\[c\] == 0\)\s*\n\s*return;/, 'an id of 0 leaves the camera uninitialised');
});
