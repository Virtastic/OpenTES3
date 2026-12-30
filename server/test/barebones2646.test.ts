// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2646: the cameras do not walk bones that carry nothing (openmw/components/nifosg/matrixtransform.cpp). The real file is
// compiled with g++ against a small scene graph that keeps OSG's rules for bounds: found when asked for, thrown away up to the
// root when anything below is attached, taken off or moved. A camera has to reach everything that draws or acts, always.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = join(import.meta.dirname, '..', '..');
const COMPONENTS = join(ROOT, 'openmw', 'components');
const SOURCE = join(COMPONENTS, 'nifosg', 'matrixtransform.cpp');
const engine = { skip: !existsSync(SOURCE) ? 'openmw/ is not part of the server image' : false };
const host = { skip: engine.skip || (spawnSync('g++', ['--version']).status !== 0 ? 'no g++' : false) };

// Only what matrixtransform.{hpp,cpp} and nif/niftypes.hpp use. dirtyBound, getBound, addChild, removeChild and
// Group::computeBound are OSG's own rules (src/osg/Node.cpp, Group.cpp): an absolute transform is left out of its parent's bound.
const OSG = `#pragma once
#include <algorithm>
#include <vector>
namespace osg {
struct Vec3f { float x = 0, y = 0, z = 0; bool operator==(const Vec3f&) const = default; };
struct Quat { float w = 1; bool operator==(const Quat&) const = default; };
struct Matrixf { float m[4][4] = {}; Matrixf() = default; explicit Matrixf(const Quat&) {}
  float& operator()(int i, int j) { return m[i][j]; } void setTrans(const Vec3f& t) { m[3][0] = t.x; } void setRotate(const Quat&) {} };
struct CopyOp {};
struct BoundingSphere { float r = -1; bool valid() const { return r >= 0; } void expandBy(const BoundingSphere& o) { r = std::max(r, o.r); } };
class Node; class Group; class MatrixTransform;
class NodeVisitor { public:
  enum VisitorType { NODE_VISITOR, UPDATE_VISITOR, CULL_VISITOR };
  VisitorType type; explicit NodeVisitor(VisitorType t) : type(t) {} virtual ~NodeVisitor() = default;
  VisitorType getVisitorType() const { return type; }
  bool validNodeMask(const Node& n) const;
  void pushOntoNodePath(Node* n) { path.push_back(n); } void popFromNodePath() { path.pop_back(); }
  virtual void apply(Node&) = 0; std::vector<Node*> path; };
struct Callback {};
class Node { public:
  Node() = default;
  Node(const Node& o, const CopyOp&) : mask(o.mask), cull(o.cull), _computed(o._computed), _bound(o._bound) {} // the bound too, as OSG's Node.cpp
  virtual ~Node() = default;
  virtual void accept(NodeVisitor& nv) { if (nv.validNodeMask(*this)) { nv.pushOntoNodePath(this); nv.apply(*this); nv.popFromNodePath(); } }
  virtual void traverse(NodeVisitor&) {}
  virtual BoundingSphere computeBound() const { return {}; }
  const BoundingSphere& getBound() const { if (!_computed) { _bound = computeBound(); _computed = true; } return _bound; }
  void dirtyBound() { if (_computed) { _computed = false; for (Node* p : parents) p->dirtyBound(); } }
  const Callback* getCullCallback() const { return cull; }
  unsigned mask = ~0u; const Callback* cull = nullptr; std::vector<Node*> parents;
private: mutable bool _computed = false; mutable BoundingSphere _bound; };
inline bool NodeVisitor::validNodeMask(const Node& n) const { return n.mask != 0; }
class Group : public Node { public:
  Group() = default; Group(const Group& o, const CopyOp& c) : Node(o, c) {} // the copies of the children are added by hand below
  unsigned getNumChildren() const { return children.size(); } Node* getChild(unsigned i) const { return children[i]; }
  void addChild(Node* n) { children.push_back(n); n->parents.push_back(this); dirtyBound(); }
  void removeChild(Node* n) { std::erase(children, n); std::erase(n->parents, this); dirtyBound(); }
  void traverse(NodeVisitor& nv) override { for (Node* c : children) c->accept(nv); }
  BoundingSphere computeBound() const override;
  std::vector<Node*> children; };
class Transform : public Group { public: Transform() = default; Transform(const Transform& o, const CopyOp& c) : Group(o, c), absolute(o.absolute) {} bool absolute = false; };
class MatrixTransform : public Transform { public:
  MatrixTransform() = default; explicit MatrixTransform(const Matrixf& m) : _matrix(m) {}
  MatrixTransform(const MatrixTransform& o, const CopyOp& c) : Transform(o, c), _matrix(o._matrix) {}
  Matrixf _matrix; bool _inverseDirty = false; };
inline BoundingSphere Group::computeBound() const { BoundingSphere b;
  for (Node* c : children) { auto* t = dynamic_cast<Transform*>(c); if (!t || !t->absolute) b.expandBy(c->getBound()); } return b; }
}
#define META_Object(library, name)
#define META_Node(library, name)
`;
const MAIN = `#include <components/nifosg/matrixtransform.hpp>
#include <cstdio>
#include <deque>
using Bone = NifOsg::MatrixTransform;
struct Shape : osg::Node { float r; explicit Shape(float r = 5) : r(r) {} osg::BoundingSphere computeBound() const override { return { r }; } };
struct Acts : osg::Node {}; // an emitter, an updater, a lamp: no bound, works while a camera walks by
struct Switch : osg::Group {};
struct Camera : osg::NodeVisitor { int walked = 0, reached = 0; explicit Camera(VisitorType t = CULL_VISITOR) : osg::NodeVisitor(t) {}
  void apply(osg::Node& n) override { ++walked; if (dynamic_cast<Shape*>(&n) || dynamic_cast<Acts*>(&n)) ++reached; n.traverse(*this); } };
static void look(const char* what, osg::Node& root) { Camera c, u(osg::NodeVisitor::UPDATE_VISITOR), p(osg::NodeVisitor::NODE_VISITOR);
  root.accept(c); root.accept(u); root.accept(p); std::printf("%s %d %d %d %d\\n", what, c.walked, c.reached, u.walked, p.walked); }
int main() {
  std::deque<Bone> b(12); osg::Group root, plain; osg::Callback cb;
  // root > body(shape), pelvis > spine > hand > finger > tip; hand > plain > nail; pelvis > tail
  Shape skin; root.addChild(&skin); root.addChild(&b[0]); b[0].addChild(&b[1]); b[1].addChild(&b[2]); b[2].addChild(&b[3]);
  b[3].addChild(&b[4]); b[2].addChild(&plain); plain.addChild(&b[5]); b[0].addChild(&b[6]);
  look("bare", root);
  Shape sword; b[4].addChild(&sword); look("sword", root);
  b[1].setRotation(osg::Quat()); look("moved", root);
  sword.mask = 0; look("hidden", root); sword.mask = ~0u; look("shown", root);
  b[4].removeChild(&sword); look("sheathed", root);
  Acts lamp; b[5].addChild(&lamp); look("lamp", root); b[5].removeChild(&lamp); look("out", root);
  Shape empty(-1); b[6].addChild(&empty); look("noverts", root); b[6].removeChild(&empty);
  Switch sw; b[6].addChild(&sw); Acts fire; sw.addChild(&fire); look("switch", root); b[6].removeChild(&sw); look("off", root);
  b[8].absolute = true; Shape sky; b[8].addChild(&sky); b[4].addChild(&b[8]); look("absolute", root); b[4].removeChild(&b[8]);
  Bone late; b[4].addChild(&late); look("deeper", root); Acts smoke; late.addChild(&smoke); look("smoke", root); late.removeChild(&smoke);
  b[0].cull = &cb; look("owncall", root); b[0].cull = nullptr;
  Bone called; called.cull = &cb; b[4].addChild(&called); look("call", root); b[4].removeChild(&called);
  look("again", root); std::printf("bare %d %d\\n", Bone::isBare(b[0]), Bone::isBare(osg::MatrixTransform()));
  // A skeleton copied after its bounds were found (every person is a copy of a loaded one): the end bone keeps its bound.
  osg::Group other; Bone hip(b[0], osg::CopyOp()), tail(b[6], osg::CopyOp()); hip.addChild(&tail); other.addChild(&hip); look("copied", other);
  Bone::setSkipBare(false); look("off0", root); std::printf("bare %d %d\\n", Bone::isBare(b[0]), 0);
}
`;

test('OT3-2646: a camera leaves bare bones out and reaches everything that draws or acts; other walks see every bone', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'barebones-'));
  try {
    mkdirSync(join(dir, 'osg'));
    for (const h of ['MatrixTransform', 'Matrixf', 'Quat', 'Vec3f']) writeFileSync(join(dir, 'osg', h), h === 'MatrixTransform' ? OSG : '#include <osg/MatrixTransform>\n');
    writeFileSync(join(dir, 'main.cpp'), MAIN);
    const built = spawnSync('g++', ['-std=c++20', '-O1', '-I', dir, '-I', join(ROOT, 'openmw'), join(dir, 'main.cpp'), SOURCE, '-o', join(dir, 'a')], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr?.slice(0, 3000));
    const run = spawnSync(join(dir, 'a'), { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr?.slice(0, 1000));
    // what, nodes the camera walked, of these: shapes and actors, nodes the update walked, nodes a search or the mouse walked
    assert.deepEqual(run.stdout.trim().split('\n'), [
      'bare 2 1 10 10', // the root and the skin; not one of eight nodes of the skeleton
      'sword 9 2 11 11', // the way to the sword and the plain group beside it, not the nail below that and not the tail
      'moved 9 2 11 11',
      'hidden 8 1 10 10',
      'shown 9 2 11 11',
      'sheathed 2 1 10 10',
      'lamp 8 2 11 11',
      'out 2 1 10 10',
      'noverts 5 2 11 11',
      'switch 6 2 12 12',
      'off 2 1 10 10',
      'absolute 10 2 12 12',
      'deeper 2 1 11 11',
      'smoke 10 2 12 12',
      'owncall 3 1 11 11',
      'call 9 1 12 12',
      'again 2 1 11 11',
      'bare 1 0',
      'copied 1 0 3 3', // 3 0 3 3 when the copy keeps "found" and not what was found
      'off0 11 1 11 11',
      'bare 0 0',
    ]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-2646: the shadow map\'s own walk leaves them out too, and the switch reaches the engine', engine, () => {
  const shadow = readFileSync(join(COMPONENTS, 'sceneutil', 'mwshadowtechnique.cpp'), 'utf8');
  assert.match(shadow, /ComputeLightSpaceBounds::apply\(osg::MatrixTransform& transform\)\s*\{[^}]*if \(NifOsg::MatrixTransform::isBare\(transform\)\) return;/);
  assert.match(readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), 'utf8'),
    /NifOsg::MatrixTransform::setSkipBare\(Settings::shaders\(\)\.mWebSkipBareBones\)/);
});

const REAL = join(ROOT, 'deps', 'src', 'osg', 'src', 'osg');
test('OT3-2646: the OSG we build still throws bounds away as the small scene graph above does', { skip: !existsSync(join(REAL, 'Group.cpp')) ? 'no OSG source here' : false }, () => {
  const group = readFileSync(join(REAL, 'Group.cpp'), 'utf8');
  for (const f of ['insertChild', 'removeChildren', 'setChild']) {
    const at = group.indexOf(`bool Group::${f}(`);
    assert.ok(at > 0 && group.slice(at, group.indexOf('\nbool Group::', at + 5)).includes('dirtyBound();'), f);
  }
  const node = readFileSync(join(REAL, 'Node.cpp'), 'utf8');
  assert.match(node, /Node::Node\(const Node& \w+,\s*const CopyOp& \w+\)[\s\S]{0,900}_boundingSphereComputed\(\w+\._boundingSphereComputed\)/, 'a copy keeps the bound');
  assert.match(node, /void Node::dirtyBound\(\)\s*\{\s*if \(_boundingSphereComputed\)\s*\{\s*_boundingSphereComputed = false;[\s\S]{0,400}\(\*itr\)->dirtyBound\(\);/);
});
