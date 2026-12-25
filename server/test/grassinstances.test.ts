// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2494, finding 1351: grass (?grass=1, grass mods) was huge flat shards. Two faults, one behind the other:
//  1. WebGPU had no shader for it: the baked fade distance was 5529.600000, the engine's is a product of floats,
//     5529.599609, so no fragment source of the grass was ever the baked one and the page went to WebGL2.
//  2. On WebGL2 "one step a clump" is kept in the vertex array object, and OSG applies a stateset before it binds
//     the mesh's own: the mesh stepped its clumps a vertex at a time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const mw = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const here = existsSync(mw) && existsSync(join(ROOT, 'wasm-build', 'webgpu'));
const cxx = (() => { try { execFileSync('g++', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const skip = here ? {} : { skip: 'needs openmw/ and wasm-build/' };

// OSG as far as a draw goes: State applies the leaf's stateset, then Drawable::draw makes and binds its own vertex
// array object (include/osg/Drawable, INLINE_DRAWABLE_DRAW; the web forces the objects, osg-emscripten.patch).
const FAKE = `
#pragma once
#include <map>
#include <memory>
struct GL { unsigned vao = 0; std::map<unsigned, std::map<unsigned, unsigned>> divisor; };
inline GL gl;
namespace osg {
  struct CopyOp { enum { SHALLOW_COPY = 0 }; CopyOp(int = 0) {} };
  struct Object { virtual ~Object() = default; };
  struct GLExtensions { void (*glVertexAttribDivisor)(unsigned, unsigned) = [](unsigned i, unsigned d) { gl.divisor[gl.vao][i] = d; }; };
  struct VertexArrayState : Object { unsigned id; };
  struct State {
    GLExtensions ext;
    template <class T> const T* get() const { return &ext; }
    void bindVertexArrayObject(const VertexArrayState* v) { gl.vao = v->id; }
  };
  struct RenderInfo { State* state; State* getState() { return state; } };
  struct VertexAttribDivisor : Object {
    unsigned i, d;
    VertexAttribDivisor(unsigned a = 0, unsigned b = 0) : i(a), d(b) {}
    VertexAttribDivisor(const VertexAttribDivisor& o, const CopyOp& = {}) : i(o.i), d(o.d) {}
    virtual Object* cloneType() const { return new VertexAttribDivisor(i, 0); }
    virtual Object* clone(const CopyOp&) const { return new VertexAttribDivisor(*this); }
    unsigned getIndex() const { return i; } unsigned getDivisor() const { return d; }
    virtual void apply(State& s) const { s.ext.glVertexAttribDivisor(i, d); }
  };
  struct Drawable : Object {
    struct CreateVertexArrayStateCallback : Object {
      virtual VertexArrayState* createVertexArrayStateImplementation(RenderInfo& r, const Drawable* d) const { return d->createVertexArrayStateImplementation(r); }
    };
    CreateVertexArrayStateCallback* cb = nullptr; mutable VertexArrayState* vas = nullptr;
    VertexArrayState* createVertexArrayStateImplementation(RenderInfo&) const { static unsigned n = 0; auto* v = new VertexArrayState; v->id = ++n; return v; }
    unsigned draw(RenderInfo& r, unsigned attrib) const { // the divisor the draw is made with
      if (!vas) vas = cb ? cb->createVertexArrayStateImplementation(r, this) : createVertexArrayStateImplementation(r);
      r.state->bindVertexArrayObject(vas);
      return gl.divisor[gl.vao][attrib];
    }
  };
}`;

test('WebGL2: each clump mesh steps its clumps once an instance, in every frame, and no other mesh does', here && cxx ? {} : { skip: 'needs openmw/ and g++' }, () => {
  const dir = tmpDir('grassinst-');
  mkdirSync(join(dir, 'osg'));
  writeFileSync(join(dir, 'fake.hpp'), FAKE);
  for (const h of ['Drawable', 'GLExtensions', 'State', 'VertexArrayState', 'VertexAttribDivisor']) writeFileSync(join(dir, 'osg', h), '#include "../fake.hpp"\n');
  writeFileSync(join(dir, 't.cpp'), `
#include "instancedivisor.hpp"
#include <cstdio>
int main() {
  osg::State s; osg::RenderInfo r{ &s };
  MWRender::InstanceDivisor six(6, 1), seven(7, 1);
  auto* six0 = dynamic_cast<osg::VertexAttribDivisor*>(six.cloneType()); // what OSG goes back to after the grass
  if (six.getIndex() != 6 || six.getDivisor() != 1 || !six0 || six0->getDivisor() != 0) { std::puts("the WebGPU renderer reads these"); return 1; }
  osg::Drawable grass[3], stone; MWRender::InstancedVertexArray cb; for (auto& g : grass) g.cb = &cb;
  for (int frame = 0; frame < 3; ++frame) {
    if (stone.draw(r, 6) != 0) { std::printf("frame %d: a stone took the grass's step\\n", frame); return 1; }
    six.apply(s); seven.apply(s);
    for (auto& g : grass) if (g.draw(r, 6) != 1 || g.draw(r, 7) != 1) { std::printf("frame %d: clumps a vertex at a time\\n", frame); return 1; }
    six0->apply(s);
  }
  std::puts("ok");
}`);
  execFileSync('g++', ['-std=c++20', '-I', dir, '-I', mw, join(dir, 't.cpp'), '-o', join(dir, 't')]);
  assert.equal(execFileSync(join(dir, 't')).toString().trim(), 'ok');
});

test('the grass uses them, and nothing else in the game is drawn in instances', skip, () => {
  const gc = readFileSync(join(mw, 'groundcover.cpp'), 'utf8');
  srcMatch(gc, /setAttribute\(new InstanceDivisor\(6, 1\)\)/);
  srcMatch(gc, /setAttribute\(new InstanceDivisor\(7, 1\)\)/);
  srcMatch(gc, /geom\.setCreateVertexArrayStateCallback\(new InstancedVertexArray\)/);
  // Grass is off by default. Whatever else comes to be drawn in instances needs the same two classes.
  const uses: string[] = [];
  for (const dir of ['apps/openmw', 'components']) for (const f of readdirSync(join(ROOT, 'openmw', dir), { recursive: true, encoding: 'utf8' })) {
    if (!/\.[ch]pp$/.test(f) || /groundcover\.cpp$|instancedivisor\.hpp$/.test(f)) continue;
    if (/setNumInstances\s*\(|VertexAttribDivisor|Instanced(ARB|EXT)?\s*\(/.test(readFileSync(join(ROOT, 'openmw', dir, f), 'utf8'))) uses.push(f);
  }
  assert.deepEqual(uses, []);
});

test('WebGPU: the baked fade distances are the numbers the engine writes', skip, async () => {
  const rm = readFileSync(join(mw, 'renderingmanager.cpp'), 'utf8');
  srcMatch(rm, /globalDefines\["groundcoverFadeStart"\] = std::to_string\(groundcoverDistance \* 0\.9f\);/);
  srcMatch(rm, /const float groundcoverDistance = Settings::groundcover\(\)\.mRenderingDistance;/);
  const dist = Number(/^\[Groundcover\][\s\S]*?^rendering distance = ([\d.]+)/m.exec(readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8'))![1]);
  const { GLOBAL_DEFINES, permutations } = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs'));
  assert.equal(GLOBAL_DEFINES.groundcoverFadeStart, Math.fround(Math.fround(dist) * Math.fround(0.9)).toFixed(6));
  assert.equal(GLOBAL_DEFINES.groundcoverFadeEnd, dist.toFixed(6));
  // a clump mesh whose normal map the page made (mid and high) is another shader
  const frags = permutations().filter(([t]: [string]) => t === 'groundcover.frag').map((p: any[]) => p[1]);
  assert.ok(frags.some((d: any) => d.normalMap === '1' && d.reconstructNormalZ === '1' && d.alphaFunc === '518'));
});
