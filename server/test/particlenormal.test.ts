// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1526: whole rocks, trees, walls and pieces of land were drawn black on WebGL2 now and then after coming into a new cell. A
// particle system handed OSG its one normal as an array without a buffer. If it had no particle yet, nothing took that back, and
// emscripten (FULL_ES3) keeps "this input comes from memory" for all vertex array objects together: the next things drawn got a
// buffer of one byte for their normals, for good, and a normal of (0,0,0) is lit with no number.
// NifOsg::ParticleSystem::drawImplementation as it stands in particle.cpp, compiled with g++ and played on small stand-ins for the
// two: OSG 3.6.5 (VertexArrayState::setArray and the lazy disabling, AttributeDispatchers, osgParticle's drawImplementation) and
// emscripten 6.0.1's GL glue (clientBuffers, preDrawHandleClientVertexAttribBindings).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const FILE = join(import.meta.dirname, '..', '..', 'openmw', 'components', 'nifosg', 'particle.cpp');
const host = { skip: !existsSync(FILE) ? 'openmw/ is not part of the server image' : spawnSync('g++', ['--version']).status !== 0 ? 'no g++' : false };

const STAND_INS = String.raw`
#include <array>
#include <cstdio>
#include <map>
#include <string>
#include <vector>
namespace gl { // WebGL2 below, emscripten's glue above it
  enum { N = 3 }; // position, normal, colour
  struct Input { bool on = false; int buffer = 0; };
  using Vao = std::array<Input, N>;
  std::map<int, Vao> vaos; int vao = 0, arrayBuffer = 0; constexpr int ONE_BYTE = -1;
  struct Client { bool enabled = false, clientside = false; };
  std::array<Client, N> client; // one record for all vertex array objects
  std::array<float, 3> constantNormal{ 0, 0, 0 };
  void enable(int i) { client[i].enabled = true; vaos[vao][i].on = true; }
  void disable(int i) { client[i].enabled = false; vaos[vao][i].on = false; }
  void pointer(int i) { if (!arrayBuffer) { client[i].clientside = true; return; } client[i].clientside = false; vaos[vao][i].buffer = arrayBuffer; }
  Vao draw() { for (int i = 0; i < N; ++i) if (client[i].clientside && client[i].enabled) vaos[vao][i].buffer = ONE_BYTE; return vaos[vao]; }
}
namespace osg {
  struct Vec3f { float x, y, z; };
  struct Vec2f { float a, b; float x() const { return a; } float y() const { return b; } };
  struct Array { int buffer = 0; std::vector<Vec3f> v; Vec3f& operator[](int i) { return v[i]; } };
  using Vec3Array = Array;
  struct Dispatch { Array* array = nullptr; bool active = false; };
  struct VertexArrayState {
    int id, currentVBO = 0; std::array<Dispatch, gl::N> all; std::vector<int> actives, previous;
    void assignNormalArrayDispatcher() {}
    void set(int i, Array* a) {
      Dispatch& d = all[i];
      if (!d.active) { d.active = true; actives.push_back(i); }
      if (a != d.array) {
        if (a->buffer) { if (a->buffer != currentVBO) { gl::arrayBuffer = currentVBO = a->buffer; } }
        else if (currentVBO) { gl::arrayBuffer = 0; currentVBO = 0; }
        if (!d.array) gl::enable(i);
        gl::pointer(i);
      }
      d.array = a;
    }
    template <class S> void setNormalArray(S&, Array* a) { set(1, a); }
    void lazyDisablingOfVertexAttributes() { actives.swap(previous); actives.clear(); for (int i : previous) all[i].active = false; }
    void applyDisablingOfVertexAttributes() { for (int i : previous) if (!all[i].active) { gl::disable(i); all[i].array = nullptr; } previous.clear(); }
  };
  struct AttributeDispatchers {
    bool alias = false;
    void reset() { alias = false; }
    void setUseVertexAttribAlias(bool on) { alias = on; }
    void activateNormalArray(Array* a) { if (alias) gl::constantNormal = { a->v[0].x, a->v[0].y, a->v[0].z }; } // else glNormal3fv: WebGL has none
  };
  struct State {
    VertexArrayState* vas = nullptr; AttributeDispatchers dispatchers;
    bool useVertexArrayObject(bool) { return true; } // forced on: osg-emscripten.patch
    bool getUseVertexAttributeAliasing() const { return true; } // engine.cpp
    VertexArrayState* getCurrentVertexArrayState() { return vas; }
    AttributeDispatchers& getAttributeDispatchers() { return dispatchers; }
    void bind(VertexArrayState& v) { vas = &v; gl::vao = v.id; }
  };
  struct RenderInfo { State* state; State* getState() const { return state; } };
}
struct Drawn { gl::Vao vao; std::array<float, 3> normal; };
std::vector<Drawn> drawn;
namespace osgParticle { struct Particle { float size = 1.f, alpha = 1.f; };
struct ParticleSystem {
  int particles = 0; osg::Array vertices, colours; std::array<Particle, 5> each; mutable float drawnSize = 0.f, drawnAlpha = 0.f;
  int numParticles() const { return particles; }
  Particle* getParticle(int i) { return &each[i]; }
  bool getUseVertexArrayObject() const { return false; }
  void drawImplementation(osg::RenderInfo& r) const {
    if (particles <= 0) return;
    drawnSize = each[4].size; drawnAlpha = each[4].alpha;
    osg::VertexArrayState* vas = r.getState()->getCurrentVertexArrayState();
    vas->lazyDisablingOfVertexAttributes();
    vas->set(0, const_cast<osg::Array*>(&vertices)); vas->set(2, const_cast<osg::Array*>(&colours));
    vas->applyDisablingOfVertexAttributes();
    const gl::Vao v = gl::draw(); drawn.push_back({ v, gl::constantNormal });
  }
}; }
namespace NifOsg {
namespace ParticleLook { float& size(osgParticle::Particle& p) { return p.size; } float& alpha(osgParticle::Particle& p) { return p.alpha; } }
namespace LeastSize { float dim(float wider) { return 1.f / wider; } }
struct ParticleSystem : osgParticle::ParticleSystem {
  mutable osg::Array normal{ 0, { { 0.f, 0.f, 1.f } } }; osg::Array* mNormalArray = &normal;
  float wider = 1.f; // what getWiden finds: more than 1 for snow and ash far off (OT3-1195)
  void turnNormal(const osg::State&) const {}
  float getWiden(const osg::State&) const { return wider; }
  void drawImplementation(osg::RenderInfo& renderInfo) const;
}; }
`;
const PLAY = String.raw`
int main() {
  osg::State state; osg::RenderInfo info{ &state };
  // a rock, seen before: its inputs stand in its vertex array object, and OSG sets them no more
  osg::Array position{ 11 }, normal{ 11 }, colour{ 11 }; osg::VertexArrayState rock{ 1 };
  state.bind(rock); rock.set(0, &position); rock.set(1, &normal); rock.set(2, &colour);
  auto drawRock = [&](const char* when) { state.bind(rock); std::printf("%s: %d\n", when, gl::draw()[1].buffer); };
  drawRock("before");
  // a fire that has just come into the world, drawn once before its first spark; the cell left behind took the bound buffer with it
  NifOsg::ParticleSystem fire; fire.vertices.buffer = fire.colours.buffer = 22; osg::VertexArrayState fires{ 2 };
  gl::arrayBuffer = 0;
  state.bind(fires); fire.drawImplementation(info);
  drawRock("after an empty fire");
  // ... and with its sparks, drawn in two frames
  for (int i = 0; i < 3; ++i) {
    fire.wider = i == 2 ? 2.f : 1.f; // the third time far off, drawn wider and dimmer
    fire.particles = 5; gl::constantNormal = { 9, 9, 9 }; // another thing's
    state.bind(fires); fire.drawImplementation(info);
    const Drawn& d = drawn.back();
    std::printf("fire: %s %g %g %g, drawn %g %g, left %g %g\n", d.vao[1].on ? "array" : "constant", d.normal[0], d.normal[1], d.normal[2],
      fire.drawnSize, fire.drawnAlpha, fire.each[4].size, fire.each[4].alpha);
  }
  drawRock("after a burning fire");
}
`;

test('a particle system leaves the normals of what is drawn after it alone, and is drawn with its own', host, () => {
  const code = readFileSync(FILE, 'utf8');
  const at = code.indexOf('    void ParticleSystem::drawImplementation(');
  const body = code.slice(at, code.indexOf('\n    }\n', at) + 7);
  assert.ok(at > 0 && body.includes('osgParticle::ParticleSystem::drawImplementation(renderInfo);'), 'particle.cpp has the function');
  const dir = mkdtempSync(join(tmpdir(), 'particlenormal-'));
  try {
    writeFileSync(join(dir, 'main.cpp'), `${STAND_INS}\nnamespace NifOsg {\n${body}\n}\n${PLAY}`);
    const built = spawnSync('g++', ['-std=c++20', '-O0', '-o', join(dir, 'play'), join(dir, 'main.cpp')], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr.slice(0, 3000));
    const lines = spawnSync(join(dir, 'play'), { encoding: 'utf8' }).stdout.trim().split('\n');
    assert.deepEqual(lines, [
      'before: 11',
      'after an empty fire: 11', // -1, the buffer of one byte, was the black rock
      'fire: constant 0 0 1, drawn 1 1, left 1 1',
      'fire: constant 0 0 1, drawn 1 1, left 1 1',
      'fire: constant 0 0 1, drawn 2 0.5, left 1 1', // the particles themselves stay as they were
      'after a burning fire: 11',
    ]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
