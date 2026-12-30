// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3496, finding 2524: WHO SHOT IT HAS LEFT. A shot is judged by the room and the phases of its shooter's body (OT3-208, OT3-874), and
// asked that body for them at every step, also after the body had been taken out of the world. In the original game an arrow flies on when
// its archer is gone; so it does here, in the room and the phases it was shot in.
// OT3-3497: nor does a shot change rooms with its shooter, and whoever steps into one meets it by its shooter's room and phases.
// The real projectile.*, projectileconvexcallback.*, actorconvexcallback.*, phasefilter.hpp and ptrholder.hpp are compiled here with the host c++, with the real lines
// that make a shot ready for a frame, move it, add and remove a body, carry one into another room, and tell the shots of a new one (addActor). Bullet, the actors and the order of a frame are stand-ins: bodies are
// points on a line, one thread. That a second thread is kept out is read, not run (the last test).
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const haveTree = existsSync(join(APP, 'mwphysics', 'projectile.cpp'));
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = haveTree ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !haveTree ? srcOpts : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};
const read = (f: string) => readFileSync(join(APP, f), 'utf8');

/** The text from `head` to the end of that block (4 spaces deep, as everything in these files). */
function piece(file: string, head: string): string {
  const src = read(file);
  const from = src.indexOf(head);
  assert.ok(from >= 0, `${file} has ${head}`);
  const end = /\n    \};?\n/.exec(src.slice(from));
  assert.ok(end, `${file}: the end of ${head}`);
  return src.slice(from, from + end.index + end[0].length);
}

const VEC = `#pragma once
namespace osg {
struct Vec3f { double v[3]{}; Vec3f() = default; Vec3f(double x, double y, double z) : v{ x, y, z } {}
  double x() const { return v[0]; } double y() const { return v[1]; } double z() const { return v[2]; } double& z() { return v[2]; }
  Vec3f operator-(const Vec3f& o) const { return { v[0] - o.v[0], v[1] - o.v[1], v[2] - o.v[2] }; } double operator*(const Vec3f& o) const { return v[0] * o.v[0] + v[1] * o.v[1] + v[2] * o.v[2]; } void normalize() {}
  Vec3f operator+(const Vec3f& o) const { return { v[0] + o.v[0], v[1] + o.v[1], v[2] + o.v[2] }; } Vec3f operator*(double f) const { return { v[0] * f, v[1] * f, v[2] * f }; } };
using Vec3d = Vec3f; }
`;
// A body that has been freed stays readable here: whoever still asks it something is counted, and told nothing.
const BULLET = `#pragma once
#include <cstdlib>
#include <set>
#include <vector>
using btScalar = double;
struct btVector3 { double x_ = 0, y_ = 0, z_ = 0; btVector3() = default; btVector3(double x, double y, double z) : x_(x), y_(y), z_(z) {}
  double x() const { return x_; } double y() const { return y_; } double z() const { return z_; } bool operator==(const btVector3&) const = default;
  double dot(const btVector3& o) const { return x_ * o.x_ + y_ * o.y_ + z_ * o.z_; } };
struct btMatrix3x3 { btVector3 operator*(const btVector3& v) const { return v; } };
struct btQuaternion { static btQuaternion getIdentity() { return {}; } };
struct btTransform { btVector3 o; btTransform() = default; btTransform(const btQuaternion&, const btVector3& at) : o(at) {}
  void setOrigin(const btVector3& at) { o = at; } const btVector3& getOrigin() const { return o; } btMatrix3x3 getBasis() const { return {}; } };
struct btCollisionShape { virtual ~btCollisionShape() = default; bool isConvex() const { return true; } };
struct btConvexShape : btCollisionShape {};
struct btSphereShape : btConvexShape { explicit btSphereShape(double) {} };
struct btBroadphaseProxy { void* m_clientObject = nullptr; int m_collisionFilterGroup = 0, m_collisionFilterMask = 0; };
constexpr int DISABLE_DEACTIVATION = 4;
struct btCollisionObject {
  enum { CF_KINEMATIC_OBJECT = 2 };
  static inline std::set<const void*> freed; static inline int askedAfter = 0; static inline std::vector<void*> places; static inline bool samePlace = false;
  static void* operator new(std::size_t n) { if (samePlace && !places.empty()) { void* p = places.back(); places.pop_back(); return p; } return std::malloc(n); }
  static void operator delete(void* p) { places.push_back(p); }
  btCollisionObject() { freed.erase(this); } ~btCollisionObject() { freed.insert(this); }
  bool gone() const { if (freed.count(this) == 0) return false; ++askedAfter; return true; }
  void setCollisionFlags(int) {} void setActivationState(int) {} void setCollisionShape(btCollisionShape* s) { shape = s; } const btCollisionShape* getCollisionShape() const { return shape; }
  void setUserPointer(void* p) { user = p; } void* getUserPointer() const { return gone() ? nullptr : user; }
  int getUserIndex3() const { return gone() ? 0 : index3; } void setUserIndex3(int i) { index3 = i; }
  btTransform& getWorldTransform() { return at; } const btTransform& getWorldTransform() const { return at; } void setWorldTransform(const btTransform& t) { at = t; }
  btBroadphaseProxy* getBroadphaseHandle() { return &proxy; } const btBroadphaseProxy* getBroadphaseHandle() const { return &proxy; }
  btCollisionShape* shape = nullptr; void* user = nullptr; int index3 = 0; btTransform at; btBroadphaseProxy proxy; };
struct btManifoldPoint { double getDistance() const { return 1; } };
struct btCollisionObjectWrapper {};
struct btCollisionWorld {
  struct ContactResultCallback { virtual ~ContactResultCallback() = default; virtual btScalar addSingleResult(btManifoldPoint&, const btCollisionObjectWrapper*, int, int, const btCollisionObjectWrapper*, int, int) = 0; };
  struct LocalConvexResult { const btCollisionObject* m_hitCollisionObject; btScalar m_hitFraction; btVector3 m_hitPointLocal{}, m_hitNormalLocal{}; };
  struct ConvexResultCallback { btScalar m_closestHitFraction = 1; int m_collisionFilterGroup = 1, m_collisionFilterMask = -1; virtual ~ConvexResultCallback() = default;
    virtual bool needsCollision(btBroadphaseProxy* p) const { return (p->m_collisionFilterGroup & m_collisionFilterMask) != 0 && (m_collisionFilterGroup & p->m_collisionFilterMask) != 0; }
    virtual btScalar addSingleResult(LocalConvexResult&, bool) = 0; };
  struct ClosestConvexResultCallback : ConvexResultCallback { btVector3 from, to, m_hitPointWorld, m_hitNormalWorld; const btCollisionObject* m_hitCollisionObject = nullptr;
    ClosestConvexResultCallback(const btVector3& a, const btVector3& b) : from(a), to(b) {}
    btScalar addSingleResult(LocalConvexResult& r, bool) override { m_closestHitFraction = r.m_hitFraction; m_hitCollisionObject = r.m_hitCollisionObject; m_hitPointWorld = r.m_hitCollisionObject->at.o; return r.m_hitFraction; } };
  struct LocalRayResult { const btCollisionObject* m_collisionObject; };
  struct RayResultCallback { btScalar m_closestHitFraction = 1; const btCollisionObject* m_collisionObject = nullptr; virtual ~RayResultCallback() = default;
    virtual bool needsCollision(btBroadphaseProxy*) const { return true; } virtual btScalar addSingleResult(LocalRayResult&, bool) { return 1; } };
  struct ClosestRayResultCallback : RayResultCallback { ClosestRayResultCallback(const btVector3&, const btVector3&) {} };
  std::vector<btCollisionObject*> bodies;
  void addCollisionObject(btCollisionObject* b, int group, int mask) { b->proxy = { b, group, mask }; bodies.push_back(b); }
  void removeCollisionObject(btCollisionObject* b) { std::erase(bodies, b); }
  void convexSweepTest(const btConvexShape*, const btTransform& a, const btTransform& b, ConvexResultCallback& cb) const {
    for (btCollisionObject* body : bodies) {
      const double f = (body->at.o.x() - a.o.x()) / (b.o.x() - a.o.x());
      if (f < 0 || f > cb.m_closestHitFraction || !cb.needsCollision(&body->proxy)) continue;
      LocalConvexResult r{ body, f }; cb.addSingleResult(r, true); } } };
`;
const PTR = `#pragma once
namespace MWWorld { struct CellStore { unsigned room; };
struct Ptr { const char* mRef = nullptr; const CellStore* cell = nullptr; const CellStore* getCell() const { return cell; } bool isEmpty() const { return mRef == nullptr; } bool operator==(const Ptr& o) const { return mRef == o.mRef; } }; }
`;
const PHASES = `#pragma once
#include "phasemask.hpp"
namespace MWMP { inline bool playerCollision() { return false; }
@MEET@
}
`;
const HEADS = `#pragma once
#include <algorithm>
#include <map>
#include <memory>
#include <mutex>
#include <unordered_set>
#include <vector>
#include "collisiontype.hpp"
#include "ptrholder.hpp"
#include "phasefilter.hpp"
#include "projectile.hpp"
namespace MWPhysics {
class Projectile;
template <class M> struct MaybeExclusiveLock { MaybeExclusiveLock(M&, int) {} };
class PhysicsTaskScheduler { public:
  explicit PhysicsTaskScheduler(btCollisionWorld* w) : mCollisionWorld(w) {}
  void addCollisionObject(btCollisionObject* collisionObject, int collisionFilterGroup, int collisionFilterMask); void removeCollisionObject(btCollisionObject* collisionObject); void changeRoom(PtrHolder& body, std::uint32_t room);
  int mCollisionWorldMutex = 0, mLockingPolicy = 0; btCollisionWorld* mCollisionWorld;
@SETS@
};
struct Body : PtrHolder { PhysicsTaskScheduler* mTaskScheduler;
  Body(const char* who, double x, std::uint32_t room, int phase, int group, PhysicsTaskScheduler* s) : PtrHolder(MWWorld::Ptr{ who }, osg::Vec3f(x, 0, 0)), mTaskScheduler(s) {
    mCollisionObject = std::make_unique<btCollisionObject>(); mCollisionObject->setUserPointer(static_cast<PtrHolder*>(this)); mCollisionObject->at.o = btVector3(x, 0, 0);
    setRoom(room); retag(phase); mTaskScheduler->addCollisionObject(mCollisionObject.get(), group, -1); }
  void retag(int phase) { MWMP::PhaseMask m; if (phase > 0) m.set(phase); setPhaseMask(m); }
  ~Body() override { mTaskScheduler->removeCollisionObject(mCollisionObject.get()); } };
struct Actor final : Body { Actor(const char* who, double x, std::uint32_t room, int phase, PhysicsTaskScheduler* s) : Body(who, x, room, phase, CollisionType_Actor, s) {}
  MWWorld::Ptr standing; MWWorld::Ptr getStandingOnPtr() const { return standing; } void setStandingOnPtr(const MWWorld::Ptr& p) { standing = p; } };
struct Object final : Body { Object(const char* who, double x, std::uint32_t room, PhysicsTaskScheduler* s) : Body(who, x, room, 0, CollisionType_World, s) {} };
class PhysicsSystem { public: std::map<const char*, std::shared_ptr<Actor>> mActors; std::map<const char*, std::shared_ptr<Object>> mObjects;
  const Actor* getActor(const MWWorld::Ptr& p) const { const auto it = mActors.find(p.mRef); return it == mActors.end() ? nullptr : it->second.get(); }
  const Object* getObject(const MWWorld::Ptr& p) const { const auto it = mObjects.find(p.mRef); return it == mObjects.end() ? nullptr : it->second.get(); }
  void reportCollision(const btVector3&, const btVector3&) {}
  std::vector<std::pair<int, std::shared_ptr<Projectile>>> mProjectiles; PhysicsTaskScheduler* mTaskScheduler = nullptr; void updatePtr(const MWWorld::Ptr& old, const MWWorld::Ptr& updated); void addActor(const MWWorld::Ptr& ptr, std::shared_ptr<Actor> actor); };
}
`;
const CONVERT = `#pragma once
#include "bt.h"
#include <osg/Vec3f>
namespace Misc::Convert { inline btVector3 toBullet(const osg::Vec3f& v) { return { v.x(), v.y(), v.z() }; } inline osg::Vec3f toOsg(const btVector3& v) { return { v.x(), v.y(), v.z() }; } }
`;
const MAIN = `#include <cassert>
#include <cstdio>
#include "mwphysics/projectile.cpp"
#include "mwphysics/projectileconvexcallback.cpp"
#include "mwphysics/actorconvexcallback.cpp"
namespace MWPhysics {
void ContactTestWrapper::contactPairTest(btCollisionWorld*, btCollisionObject*, btCollisionObject*, btCollisionWorld::ContactResultCallback&) {}
static std::uint32_t roomOfCell(const MWWorld::CellStore* cell) { return cell == nullptr ? 0 : cell->room; }
@CHANGEROOM@
@UPDATEPTR@
@FRAMESTRUCT@
@FRAMEDATA@
struct MovementSolver { static void move(ProjectileFrameData& projectile, float time, const btCollisionWorld* collisionWorld); };
@MOVE@
@ADD@
@REMOVE@
void PhysicsSystem::addActor(const MWWorld::Ptr& ptr, std::shared_ptr<Actor> actor) {
@ADDACTOR@
}
}
using namespace MWPhysics;
static int bad = 0;
static void check(const char* what, bool ok) { if (!ok) { ++bad; std::printf("FAIL %s\\n", what); } }
static const char *archer = "archer", *guard = "guard", *enemy = "enemy", *elsewhere = "elsewhere", *wall = "wall", *otherWall = "otherWall";
struct Game {
  btCollisionWorld world; PhysicsTaskScheduler sched{ &world }; PhysicsSystem phys;
  Game() { btCollisionObject::askedAfter = 0; btCollisionObject::samePlace = false; phys.mTaskScheduler = &sched; }
  // Somebody's own step to x, as MovementSolver sweeps it (trace.cpp: the motion is told backwards).
  void walk(const char* who, double x) { btCollisionObject* me = phys.mActors[who]->getCollisionObject(); const btVector3 from = me->at.o; const btSphereShape shape(1);
    ActorConvexCallback cb(me, btVector3(from.x() - x, 0, 0), 0, &world); cb.m_collisionFilterGroup = CollisionType_Actor;
    world.convexSweepTest(&shape, btTransform(btQuaternion::getIdentity(), from), btTransform(btQuaternion::getIdentity(), btVector3(x, 0, 0)), cb); }
  void actor(const char* who, double x, std::uint32_t room, int phase) { phys.addActor(MWWorld::Ptr{ who }, std::make_shared<Actor>(who, x, room, phase, &sched)); }
  void object(const char* who, double x, std::uint32_t room) { phys.mObjects[who] = std::make_shared<Object>(who, x, room, &sched); }
  Projectile& shoot(const char* who, double x) { auto& shots = phys.mProjectiles; shots.emplace_back(0, std::make_shared<Projectile>(MWWorld::Ptr{ who }, osg::Vec3f(x, 0, 0), 1.f, &sched, &phys)); return *shots.back().second; }
  // One frame: the shot is made ready, then the game goes on, then the shot is moved by five.
  template <class F> void frame(Projectile& p, F&& meanwhile) {
    p.setVelocity(osg::Vec3f(5, 0, 0)); ProjectileFrameData data(p); meanwhile();
    if (p.isActive()) MovementSolver::move(data, 1.f, &world);
    p.setPosition(data.mPosition); p.updateCollisionObjectPosition(); }
  void frame(Projectile& p) { frame(p, [] {}); } };
static const auto nothing = [] {};
int main() {
  for (const bool leaves : { false, true }) { // room 5, phase 1; what another room and another phase hold is in the way
    Game g; g.actor(archer, 0, 5, 1); g.object(otherWall, 3, 7); g.actor(elsewhere, 4, 5, 2); g.object(wall, 8, 5);
    Projectile& p = g.shoot(archer, 0);
    if (leaves) g.frame(p, [&] { g.phys.mActors.erase(archer); }); else g.frame(p, nothing);
    check(leaves ? "left: it flies on past another room's wall and another phase's people" : "there: it flies on past another room's wall and another phase's people", p.isActive());
    g.frame(p);
    check(leaves ? "left: and stops at the wall of its own room" : "there: and stops at the wall of its own room", !p.isActive() && p.getTarget().mRef == wall);
    check(leaves ? "left: nothing is asked of a body that is gone" : "there: nothing is asked of a body that is gone", btCollisionObject::askedAfter == 0);
  }
  { // out of doors, no rooms: the phases alone
    Game g; g.actor(archer, 0, 0, 1); g.actor(elsewhere, 3, 0, 2); g.actor(enemy, 4, 0, 1); Projectile& p = g.shoot(archer, 0);
    g.frame(p, [&] { g.phys.mActors.erase(archer); });
    check("left: it hits somebody of its own phase, behind somebody of another", !p.isActive() && p.getTarget().mRef == enemy);
  }
  { // a shooter whose phase changes while the shot flies takes it along, as before
    Game g; g.actor(archer, 0, 5, 1); g.actor(elsewhere, 4, 5, 2); Projectile& p = g.shoot(archer, 0);
    g.frame(p, [&] { g.phys.mActors[archer]->retag(2); });
    check("there: it follows its shooter into another phase", !p.isActive() && p.getTarget().mRef == elsewhere);
  }
  { // somebody else's body comes to lie where the shooter's was
    Game g; g.actor(archer, 0, 5, 1); Projectile& p = g.shoot(archer, 0);
    const void* const was = g.phys.mActors[archer]->getCollisionObject();
    g.frame(p, [&] { g.phys.mActors.erase(archer); btCollisionObject::samePlace = true; g.actor(enemy, 3, 5, 1); btCollisionObject::samePlace = false; });
    check("(the test puts the new body in the old one's place)", was == g.phys.mActors[enemy]->getCollisionObject());
    check("left: a new body in the old one's place is not taken for the shooter", !p.isActive() && p.getTarget().mRef == enemy);
  }
  { // whom it hit is gone before the hit is dealt with
    Game g; g.actor(archer, 0, 5, 1); g.actor(enemy, 3, 5, 1); Projectile& p = g.shoot(archer, 0); g.frame(p);
    check("it hit", !p.isActive());
    g.phys.mActors.erase(enemy);
    check("whoever was hit has left: nobody was hit", p.getTarget().isEmpty());
    check("and nothing is asked of that body", btCollisionObject::askedAfter == 0);
  }
  { // two shots meet, and one of them is taken away first
    Game g; g.actor(archer, 0, 0, 0); g.actor(guard, 9, 0, 0); Projectile& p = g.shoot(archer, 0); g.shoot(guard, 3); g.frame(p);
    check("two shots meet", !p.isActive() && !g.phys.mProjectiles[1].second->isActive());
    g.phys.mProjectiles.pop_back();
    check("the other shot is gone: nobody was hit", p.getTarget().isEmpty() && btCollisionObject::askedAfter == 0);
  }
  { // two shots of one shooter go past each other, before and after
    Game g; g.actor(archer, 0, 0, 1); Projectile& p = g.shoot(archer, 0); g.shoot(archer, 3);
    g.frame(p, [&] { g.phys.mActors.erase(archer); });
    check("left: two shots of one shooter pass each other", p.isActive());
  }
  { // the game names the shooter again when the shooter has no body (updatePtr)
    Game g; g.actor(archer, 0, 5, 1); g.object(otherWall, 3, 7); Projectile& p = g.shoot(archer, 0); g.phys.mActors.erase(archer); p.setCaster(MWWorld::Ptr{ archer });
    g.frame(p); check("left: named again without a body, it keeps its room", p.isActive());
  }
  { // the shooter's body is made again in its place (addActor)
    Game g; g.actor(archer, 7, 5, 1); g.object(wall, 9, 5); Projectile& p = g.shoot(archer, 0);
    g.frame(p, [&] { g.phys.mActors.erase(archer); g.actor(archer, 7, 5, 1); }); g.frame(p);
    check("back: it goes past the shooter's new body", !p.isActive() && p.getTarget().mRef == wall);
  }
  { // and in another room: the shot is where it was
    Game g; g.actor(archer, 0, 5, 1); g.object(otherWall, 3, 7); g.object(wall, 8, 5); Projectile& p = g.shoot(archer, 0);
    g.frame(p, [&] { g.phys.mActors.erase(archer); g.actor(archer, 20, 7, 1); }); g.frame(p);
    check("back in another room: it stays in its own", !p.isActive() && p.getTarget().mRef == wall);
  }
  { // nobody shot it (a saved game's): every room's walls, no room's water, as before
    Game g; btCollisionObject water; water.setUserIndex3(7); water.at.o = btVector3(2, 0, 0); g.sched.addCollisionObject(&water, CollisionType_Water, -1); g.object(otherWall, 3, 7);
    Projectile& p = g.shoot("nobody", 0); g.frame(p); check("nobody's: a wall, not another room's water", !p.isActive() && p.getTarget().mRef == otherWall);
    g.sched.removeCollisionObject(&water);
  }
  // OT3-3497: somebody steps into a shot. It is there for them as they are there for it.
  struct Meeting { const char* what; std::uint32_t room; int phase; bool hit; };
  for (const Meeting& m : { Meeting{ "walks into it: in the shooter's room and phase, hit", 5, 1, true }, Meeting{ "walks into it: in no phase, hit", 5, 0, true },
           Meeting{ "walks into it: in another phase, not there for them", 5, 2, false }, Meeting{ "walks into it: in another room, not there for them", 7, 1, false },
           Meeting{ "walks into it: out of doors, not there for them", 0, 1, false } }) {
    Game g; g.actor(archer, 0, 5, 1); g.actor(guard, 6, m.room, m.phase); Projectile& p = g.shoot(archer, 3); g.walk(guard, 1);
    check(m.what, p.isActive() == !m.hit && (!m.hit || p.getTarget().mRef == guard));
  }
  for (const int phase : { 1, 2 }) { // out of doors, where all have room 0
    Game g; g.actor(archer, 0, 0, 1); g.actor(guard, 6, 0, phase); Projectile& p = g.shoot(archer, 3); g.walk(guard, 1);
    check(phase == 1 ? "walks into it out of doors: hit" : "walks into it out of doors: another phase's shot is not there", p.isActive() == (phase == 2));
  }
  { // the shooter runs after the shot; and one that nobody shot
    Game g; g.actor(archer, 0, 5, 1); g.actor(guard, 6, 5, 1); Projectile& p = g.shoot(archer, 3); g.walk(archer, 5);
    check("walks into it: not the shooter", p.isActive());
    Projectile& q = g.shoot("nobody", 4); g.walk(guard, 3.5); check("walks into it: nobody's shot, hit", !q.isActive());
  }
  const MWWorld::CellStore seventh{ 7 }, fifth{ 5 };
  for (const bool returns : { false, true }) { // the shooter is carried into another room that is held too (updatePtr)
    Game g; g.actor(archer, 0, 5, 1); g.object(otherWall, 3, 7); g.actor(elsewhere, 4, 7, 1); g.object(wall, 8, 5); Projectile& p = g.shoot(archer, 0);
    g.frame(p, [&] { g.phys.updatePtr({ archer }, { archer, &seventh }); g.phys.mActors[archer]->retag(3); if (returns) g.phys.updatePtr({ archer }, { archer, &fifth }); });
    check("changes rooms: the shot flies on in the old one", p.isActive() && g.phys.mActors[archer]->getRoom() == (returns ? 5u : 7u));
    if (returns) { g.phys.mActors[archer]->getCollisionObject()->at.o = btVector3(6, 0, 0); g.phys.mActors[archer]->retag(1); }
    g.frame(p); check(returns ? "comes back: the shot goes past the shooter" : "changes rooms: and stops at a wall of the old one", !p.isActive() && p.getTarget().mRef == wall);
  }
  { // whoever was just hit is carried into another room: the hit stays a hit
    Game g; g.actor(archer, 0, 5, 1); g.actor(enemy, 3, 5, 1); Projectile& p = g.shoot(archer, 0); g.frame(p); g.phys.updatePtr({ enemy }, { enemy, &seventh });
    check("hit, then carried into another room: still hit", !p.isActive() && p.getTarget().mRef == enemy);
  }
  { // from one outdoor cell into the next: one room, the shot follows its shooter's phases as before
    const MWWorld::CellStore next{ 0 }; Game g; g.actor(archer, 0, 0, 1); g.actor(elsewhere, 4, 0, 2); Projectile& p = g.shoot(archer, 0);
    g.frame(p, [&] { g.phys.updatePtr({ archer }, { archer, &next }); g.phys.mActors[archer]->retag(2); });
    check("next cell outdoors: it follows its shooter into another phase", !p.isActive() && p.getTarget().mRef == elsewhere);
  }
  std::printf("%d failure(s)\\n", bad);
  return bad != 0;
}
`;

test('OT3-3496, OT3-3497: a shot whose shooter has left flies on in its own room and phases, and asks nothing of the body', opts, () => {
  const dir = tmpDir('shooter-');
  const put = (f: string, text: string) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text); };
  try {
    put('bt.h', BULLET);
    for (const f of ['BroadphaseCollision/btBroadphaseProxy.h', 'CollisionDispatch/btCollisionObject.h', 'CollisionDispatch/btCollisionWorld.h', 'CollisionShapes/btSphereShape.h'])
      put(join('BulletCollision', f), '#include "../../bt.h"\n');
    put('LinearMath/btVector3.h', '#include "../bt.h"\n');
    for (const f of ['Vec3f', 'Vec3d']) put(join('osg', f), VEC.replace('#pragma once', '#ifndef STAND_IN_VEC\n#define STAND_IN_VEC') + '#endif\n');
    put('components/misc/convert.hpp', CONVERT);
    put('mwworld/ptr.hpp', PTR);
    put('mwmp/phases.hpp', PHASES.replace('@MEET@', () => piece('mwmp/phases.hpp', '    constexpr bool phaseMasksMeet(')));
    put('mwmp/puppets.hpp', '#pragma once\n');
    const sets = [...read('mwphysics/mtphysics.hpp').matchAll(/^ +std::unordered_set<const btCollisionObject\*> \w+;/gm)].map((m) => m[0]);
    assert.ok(sets.length > 0, 'mtphysics.hpp keeps its bodies in a set');
    put('mwphysics/standins.hpp', HEADS.replace('@SETS@', () => sets.join('\n')));
    for (const f of ['actor.hpp', 'object.hpp', 'mtphysics.hpp']) put(join('mwphysics', f), '#include "standins.hpp"\n');
    for (const f of ['mwmp/phasemask.hpp', 'mwmp/bodypass.hpp', ...['collisiontype.hpp', 'phasefilter.hpp', 'ptrholder.hpp', 'projectile.hpp', 'projectile.cpp',
      'projectileconvexcallback.hpp', 'projectileconvexcallback.cpp', 'actorconvexcallback.hpp', 'actorconvexcallback.cpp', 'contacttestwrapper.h'].map((n) => `mwphysics/${n}`)]) copyFileSync(join(APP, f), join(dir, f));
    const parts: Record<string, string> = {
      FRAMESTRUCT: piece('mwphysics/physicssystem.hpp', '    struct ProjectileFrameData\n'),
      FRAMEDATA: piece('mwphysics/physicssystem.cpp', '    ProjectileFrameData::ProjectileFrameData('),
      MOVE: piece('mwphysics/movementsolver.cpp', '    void MovementSolver::move(ProjectileFrameData&'),
      ADD: piece('mwphysics/mtphysics.cpp', '    void PhysicsTaskScheduler::addCollisionObject('),
      ADDACTOR: piece('mwphysics/physicssystem.cpp', '        mActors.emplace(ptr.mRef, std::move(actor));').replace(/ +\}\n$/, ''),
      CHANGEROOM: piece('mwphysics/mtphysics.cpp', '    void PhysicsTaskScheduler::changeRoom('),
      UPDATEPTR: piece('mwphysics/physicssystem.cpp', '    void PhysicsSystem::updatePtr('),
      REMOVE: piece('mwphysics/mtphysics.cpp', '    void PhysicsTaskScheduler::removeCollisionObject('),
    };
    put('t.cpp', MAIN.replace(/@([A-Z]+)@/g, (_, k: string) => parts[k]!));
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-I', dir, join(dir, 't.cpp'), '-o', join(dir, 't')], { encoding: 'utf8', maxBuffer: 1 << 20 });
    assert.equal(cc.status, 0, `does not compile: ${String(cc.stderr).split('\n').filter((l) => l.includes('error')).slice(0, 5).join('\n')}`);
    const run = spawnSync(join(dir, 't'), [], { encoding: 'utf8' });
    const out = String(run.stdout ?? '');
    assert.deepEqual(out.split('\n').filter((l) => l.startsWith('FAIL')), []);
    assert.equal(run.status, 0, `ended with ${run.status ?? run.signal}: ${String(run.stderr).slice(0, 300)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-3496: it happens on every way out of the world, with every sweep kept out', srcOpts, () => {
  srcMatch(piece('mwphysics/mtphysics.cpp', '    void PhysicsTaskScheduler::removeCollisionObject('),
    /\{\s*MaybeExclusiveLock lock\(mCollisionWorldMutex, mLockingPolicy\);[\s\S]*for \([^)]*: mShots\)\s*static_cast<Projectile\*>\(shot->getUserPointer\(\)\)->forgetBody\(collisionObject, kept\);/, 'told under the lock');
  srcMatch(read('mwphysics/mtphysics.cpp'), /Visitors::WithLockedPtr<Visitors::Move, MaybeLock> vis\{ impl, mCollisionWorldMutex, mLockingPolicy \};/, 'a shot is moved under that lock');
  for (const [file, head] of [['actor.cpp', '    Actor::~Actor()'], ['object.cpp', '    Object::~Object()'], ['projectile.cpp', '    Projectile::~Projectile()']] as const)
    srcMatch(piece(`mwphysics/${file}`, head), /mTaskScheduler->removeCollisionObject\(mCollisionObject\.get\(\)\);/, head.trim());
  // The shooter's body is asked for when the shot is moved; taken along from the start of the frame it could be gone by then.
  srcMatch(piece('mwphysics/movementsolver.cpp', '    void MovementSolver::move(ProjectileFrameData&'), /ProjectileConvexCallback resultCallback\(projectile\.mProjectile->getCasterCollisionObject\(\),/);
  // An arrow whose shooter is no longer anywhere may meet the ground, or somebody who has left.
  srcMatch(read('mwmechanics/combat.cpp'), /if \(!attacker\.isEmpty\(\) && attacker != getPlayer\(\) && MWMP::isAvatar\(attacker\.getCellRef\(\)\.getRefNum\(\)\)\)\s*Log\(Debug::Info\) << "\[mp\] avatar arrow hit/);
  assert.ok(!piece('mwphysics/physicssystem.hpp', '    struct ProjectileFrameData\n').includes('mCaster'), 'the frame carries no body of the shooter');
});
