// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2475: somebody at another stage of a quest is drawn as one see-through shape in his own colours. The two halves run
// here as they are: the drawing order (sceneutil/ghostshell.hpp) on stand-ins shaped as osgUtil's, drawn into one pixel
// with a depth buffer, and the shading (lib/material/ghost.glsl) as C++.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { glslCut, hasGpp, runGlsl } from './glslhost';
import { srcMatch, srcNoMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..'), MW = join(ROOT, 'openmw');
const TREES = [join(MW, 'files', 'shaders'), join(ROOT, 'fsroot', 'resources', 'shaders')];
const engine = existsSync(join(MW, 'apps')) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = existsSync(join(MW, 'apps')) && hasGpp ? {} : { skip: 'openmw/ or g++ is absent' };
const read = (...p: string[]) => readFileSync(join(MW, ...p), 'utf8');

const CPP = String.raw`
#include <components/sceneutil/ghostshell.hpp>
#include <cstdio>
#include <map>
#include <memory>
#include <string>
using namespace SceneUtil;
struct StateSet { std::string name; };
struct Drawable { char id; float front; float alpha; };           // front: its nearest surface at our pixel
struct Matrix {};
struct Leaf { std::shared_ptr<Drawable> _drawable; std::shared_ptr<Matrix> _modelview; float _depth; };
struct Graph {
  const StateSet* set = nullptr; Graph* _parent = nullptr;
  std::map<const StateSet*, std::shared_ptr<Graph>> _children; std::vector<std::shared_ptr<Leaf>> _leaves;
  const StateSet* getStateSet() const { return set; }
  Graph* child(const StateSet* s) { auto& c = _children[s]; if (!c) { c = std::make_shared<Graph>(); c->set = s; c->_parent = this; } return c.get(); }
};
struct Visitor {
  Graph* at; std::vector<Graph*>* bin; int depth = 0;
  void pushStateSet(const StateSet* s) { at = at->child(s); ++depth; }
  void popStateSet() { at = at->_parent; --depth; }
  void addDrawableAndDepth(Drawable* d, Matrix* m, float z) {
    if (at->_leaves.empty()) bin->push_back(at);
    at->_leaves.push_back(std::make_shared<Leaf>(Leaf{ std::shared_ptr<Drawable>(d, [](auto*) {}), std::shared_ptr<Matrix>(m, [](auto*) {}), z }));
  }
};
static int bad = 0;
static void expect(bool ok, const std::string& what) { if (!ok) { std::printf("FAIL %s\n", what.c_str()); ++bad; } }
static StateSet depthOnly{ "depth" }, light{ "light" }, skin{ "skin" }, robe{ "robe" }, hairs{ "hair" }, glow{ "glow" }, fire{ "fire" };
struct Scene {
  StateSet own{ "ghost" }; Graph root; Graph* ghost; std::vector<Graph*> bin; Visitor v; std::vector<std::shared_ptr<Drawable>> all; Matrix m;
  Scene() : v{ &root, &bin } { v.pushStateSet(&own); ghost = v.at; }
  // centre: what the bin sorts by today; front: where its surface is at our pixel
  void part(char id, const StateSet* s, float centre, float front, float alpha = 1) {
    all.push_back(std::make_shared<Drawable>(Drawable{ id, front, alpha }));
    v.pushStateSet(&light); v.pushStateSet(s); v.addDrawableAndDepth(all.back().get(), &m, centre); v.popStateSet(); v.popStateSet();
  }
  std::size_t lay(bool twice) {
    return layGhostShell(v, *ghost, depthOnly, twice, [](Graph& g, Leaf&) { return g.set == &glow ? GhostPart::Over : g.set == &fire ? GhostPart::Apart : GhostPart::Body; });
  }
  // The bin's own order (the farthest first), one pixel, LEQUAL. Colours that passed, in order.
  std::string draw(bool colourWritesDepth) {
    std::vector<std::pair<Graph*, Leaf*>> order; for (Graph* g : bin) for (auto& l : g->_leaves) order.push_back({ g, l.get() });
    std::sort(order.begin(), order.end(), [](auto& a, auto& b) { return a.second->_depth > b.second->_depth; });
    float z = 1e9f; std::string seen;
    for (auto& [g, l] : order) {
      const Drawable& d = *l->_drawable;
      if (d.front > z) continue;
      if (g->set == &depthOnly) { if (d.alpha >= 0.5f) z = d.front; }
      else { seen += d.id; if (colourWritesDepth && g->set != &glow && g->set != &fire) z = d.front; }
    }
    return seen;
  }
};
// a robe over a body, an arm behind it, a face with teeth in it, by today's sorting centres
static void person(Scene& s) { s.part('a', &skin, 320, 318); s.part('b', &skin, 300, 295); s.part('t', &skin, 299, 296); s.part('r', &robe, 298, 290); }
int main() {
  { Scene s; person(s); std::string now = s.draw(true); expect(now == "abr", "today the arm, the body and the robe show through each other: " + now); }
  { Scene s; person(s); expect(s.lay(true) == 4, "a leaf more per part"); std::string got = s.draw(false); expect(got == "r", "near: the robe alone, got " + got); expect(s.v.at == s.ghost && s.v.depth == 1, "the visitor is where it was"); }
  { Scene s; person(s); expect(s.lay(false) == 0, "far: no leaf more"); }
  { Scene s; s.part('b', &skin, 300, 300); s.part('a', &skin, 330, 330); s.part('r', &robe, 290, 290); s.lay(false); std::string got = s.draw(true); expect(got == "r", "far: the nearest part first, got " + got); }
  // hair: its soft edge lies over the head, and leaves no hole in it
  { Scene s; s.part('h', &hairs, 290, 290, 0.2f); s.part('b', &skin, 300, 300); s.lay(true); std::string got = s.draw(false); expect(got == "bh", "the head, then the soft hair over it, got " + got); }
  { Scene s; s.part('h', &hairs, 290, 290, 0.9f); s.part('b', &skin, 300, 300); s.lay(true); std::string got = s.draw(false); expect(got == "h", "thick hair hides the head, got " + got); }
  // a spell's shell round the body comes after it, on whichever side its centre is; a flame keeps its own place
  { Scene s; person(s); s.part('g', &glow, 350, 285); s.lay(true); std::string got = s.draw(false); expect(got == "rg", "the glow over the robe, got " + got); }
  { Scene s; person(s); s.part('f', &fire, 350, 340); s.lay(true); std::string got = s.draw(false); expect(got == "fr", "a flame behind him is seen through him, got " + got); }
  { Scene s; person(s); s.part('f', &fire, 250, 240); s.lay(true); std::string got = s.draw(false); expect(got == "rf", "a flame before him, got " + got); }
  // he stands around the eye (friends do not collide): his middle is behind it, and the order stays
  { Scene s; for (auto [id, set, at] : { std::tuple('a', &skin, 40.f), std::tuple('b', &skin, -30.f), std::tuple('r', &robe, -40.f) }) s.part(id, set, at, at + 50); s.part('g', &glow, -20, 5); s.lay(true);
    std::string got = s.draw(false); expect(got == "rg", "around the eye: the robe, then the glow, got " + got); }
  // against everything else see-through he is one thing; and nothing to draw
  { Scene s; person(s); s.lay(true); for (Graph* g : s.bin) for (auto& l : g->_leaves) expect(l->_depth > 304.2f && l->_depth <= 304.3f, "all of him at one place among the see-through things"); }
  { Scene s; s.part('f', &fire, 350, 340); expect(s.lay(true) == 0 && s.draw(false) == "f", "no body, no shell"); }
  // the fade: in with the tag, out without it, and never somebody who is only chameleoned
  { GhostFade f; expect(f.update(false, 75) == 0, "a chameleoned person is no ghost");
    float last = 0; for (int c = 15; c <= 75; c += 15) { float g = f.update(true, c); expect(g > last, "in"); last = g; } expect(last == 1, "a whole ghost at 75");
    for (int c = 60; c > 0; c -= 15) { float g = f.update(false, c); expect(g > 0 && g < last, "out, still a ghost"); last = g; }
    expect(f.update(false, 0) == 0, "solid again"); expect(f.update(false, 40) == 0, "and a later Chameleon is a Chameleon"); }
  { GhostFade f; f.update(true, 95); f.update(false, 60); f.update(false, 20); f.update(false, 20); f.update(false, 20); expect(f.update(false, 20) == 0, "his own Chameleon left over is no ghost"); }
  std::printf("%d failures\n", bad);
}
`;

test('a ghost shows one surface at every pixel: no inner parts, no teeth, no holes in the head behind soft hair', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'cleanghosts-'));
  try {
    writeFileSync(join(dir, 't.cpp'), CPP);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined', '-I', MW, join(dir, 't.cpp'), '-o', join(dir, 't')], { stdio: ['ignore', 'pipe', 'pipe'] });
    assert.equal(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim(), '0 failures');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('his own colours, seen through in the middle, an outline that stands out by day and at night', host, () => {
  const glsl = glslCut(readFileSync(join(TREES[0]!, 'lib', 'material', 'ghost.glsl'), 'utf8'), 'const float GHOST_MIDDLE', 'ghostShade');
  // over(background): what reaches the screen. cloth, ground, facing, amount.
  const at = (cloth: number, ground: number, facing: number, amount: number, fade = 1) => Number(runGlsl(glsl,
    `float a[5]; for (int i = 0; i < 5; ++i) a[i] = std::atof(argv[i + 1]); vec4 c = ghostShade(vec4(a[0], a[0], a[0], 1.0f), a[2], vec2(a[3], a[4])); std::printf("%.5f\\n", c.x * c.w + a[1] * (1 - c.w));`,
    [cloth, ground, facing, amount, fade].map(String))[0]);
  const rgb = runGlsl(glsl, 'vec4 c = ghostShade(vec4(0.6f, 0.2f, 0.1f, 1.0f), 1.0f, vec2(1.0f, 1.0f)); std::printf("%.3f %.3f %.3f %.3f\\n", c.x, c.y, c.z, c.w);')[0];
  assert.equal(rgb, '0.600 0.200 0.100 0.400', 'a red robe stays red');
  // By day: more than half of the ground comes through him, and hardly any at his outline.
  assert.ok(Math.abs(at(0, 1, 1, 1) - 0.6) < 1e-3 && at(0, 1, 0, 1) < 0.25);
  // At night a real person in dark cloth before dark ground differs by nothing; a ghost's outline by 20 of 255 and more.
  assert.ok(at(0.03, 0.03, 0, 1) - 0.03 > 20 / 255, `outline at night: ${at(0.03, 0.03, 0, 1)}`);
  assert.ok(at(0.03, 0.03, 1, 1) - 0.03 < 1 / 255, 'his middle has no light of its own');
  // The start of the fade is a solid person; invisible as well, he is gone.
  assert.ok(Math.abs(at(0.5, 0.1, 0.3, 0) - 0.5) < 1e-3);
  assert.ok(at(0, 1, 0, 1, 0.05) > 0.9);
});

test('no shader more: one uniform in both trees, neutral for everything that is no ghost, and the depth goes by the same shader', engine, () => {
  for (const dir of TREES) {
    const frag = readFileSync(join(dir, 'compatibility', 'objects.frag'), 'utf8');
    assert.doesNotMatch(frag + readFileSync(join(dir, 'lib', 'material', 'ghost.glsl'), 'utf8'), /@\w*ghost/i, dir);
    srcMatch(frag, /alphaTest\(gl_FragData\[0\]\.a, alphaRef\);[^}]*if \(ghostLook\.x < 0\.0\)\s*\{\s*if \(gl_FragData\[0\]\.a < GHOST_DEPTH_CUT\)\s*discard;\s*return;/);
    srcMatch(frag, /if \(ghostLook\.x > 0\.0\)\s*gl_FragData\[0\] = ghostShade\([^;]*;\s*gl_FragData\[0\] = applyFogAtPos/);
  }
  for (const file of ['renderingmanager.cpp', 'characterpreview.cpp'])
    srcMatch(read('apps', 'openmw', 'mwrender', file), /new osg::Uniform\("ghostLook", osg::Vec2f\(0\.f, 1\.f\)\)/);
});

test('only the look: shadows go by the old alpha, and only the ghost tag makes a ghost', engine, () => {
  const anim = read('apps', 'openmw', 'mwrender', 'animation.cpp'), ctrl = read('apps', 'openmw', 'mwmechanics', 'character.cpp');
  srcMatch(anim, /getName\(\) != "ShadowCamera"\)\s*\{\s*cullGhost/);
  srcMatch(ctrl, /mAnimation->setAlpha\(std::min\(visibility, alpha\), ghost, std::min\(visibility, unseen\)\)/);
  srcMatch(ctrl, /mCleanGhosts\s*\? mGhostFade\.update\(chameleon > 0\.f && MWMP::isGhostRef/);
  // the tag is the one ghosts.lua sets, and its Chameleon is the one GhostFade measures by
  const lua = read('files', 'data', 'scripts', 'mp', 'ghosts.lua');
  srcMatch(lua, /ghosts\.GHOST_PHASE = '\\0ghost'/);
  srcMatch(lua, /local CHAMELEON = 75\b/);
  srcMatch(read('apps', 'openmw', 'mwmp', 'phases.cpp'), /key\("\\0ghost", 6\)/);
  srcNoMatch(lua, /ghostLook|cleanGhost/);
});

test('s2140: everybody stands before the camera facing it, each view has a ghost beside a real person, and it is listed', engine, async () => {
  const WB = join(ROOT, 'wasm-build');
  if (!existsSync(WB)) return;
  const m = await import(join(WB, 'ghost-looks.mjs')) as {
    VIEWS: { name: string; hour?: number; people: { kind: string; record: string; ahead: number; right: number }[] }[];
    placeCommand: (who: object, at: object) => string; standing: (dump: string) => number;
  };
  assert.deepEqual(m.VIEWS.map((v) => v.name), ['day', 'twenty', 'fog', 'night', 'room']);
  for (const v of m.VIEWS) {
    const kinds = v.people.map((p) => p.kind);
    if (v.name === 'twenty') assert.equal(kinds.filter((k) => k === 'ghost').length, 20);
    else assert.deepEqual(kinds.slice(0, 3), ['real', 'ghost', 'cham'], v.name);
  }
  // looking east from the origin: ahead is +x, right is -y, and they look west
  assert.equal(m.placeCommand({ kind: 'ghost', record: 'x', ahead: 200, right: 50 }, { x: 0, y: 0, z: 0, yaw: 90 }), 'ghosttest:ghost:200.0,-50.0,10.0,-90.0:x');
  assert.equal(m.standing('g15728640=obj/75 g15728641=obj/0 g15728642=obj/30 g15728643=none/0 p7=on/75'), 2);
  // the pattern player.lua reads takes what placeCommand writes
  srcMatch(read('files', 'data', 'scripts', 'mp', 'player.lua'), /\^ghosttest:\(%a\+\):\(\[%d\.-\]\+\),\(\[%d\.-\]\+\),\(\[%d\.-\]\+\),\(\[%d\.-\]\+\):\(\.\+\)\$/);
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8'), /^\| s2140 \| s2140-clean-ghosts-ab\.mjs \|/m);
});
