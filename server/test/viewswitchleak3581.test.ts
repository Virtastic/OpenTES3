// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3581 (OpenMW !5899): at every change between first and third person the root bone of the new body got the callback that had
// stood on the old one's, with everything still hanging behind it, and the maps of blend controllers kept the bones of every body
// so far. The three places of mwrender/animation.cpp that hang callbacks up and take them down are cut out as they are and run
// on the host with callbacks that nest as OSG's do (include/osg/Callback, Node). Skips without openmw/ or a host compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const SRC = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender', 'animation.cpp');
const CXX = process.env.CXX || 'g++';
const host = !existsSync(SRC) ? { skip: 'openmw/ is not part of the server image' } : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

const cut = (s: string, from: string, to: string, after = 0): string => {
  const a = s.indexOf(from, after), b = s.indexOf(to, a);
  assert.ok(a > 0 && b > a, `not found: ${from}`);
  return s.slice(a, b);
};

test('200 changes of view leave the root bone with the callbacks of one body, and no old bone alive', host, () => {
  const s = readFileSync(SRC, 'utf8');
  const drop = cut(s, '        mNodeMap.clear();\n        mNodeMapCreated = false;', '        std::string defaultSkeleton;', s.indexOf('void Animation::setObjectRoot('));
  const reset = s.indexOf('void Animation::resetActiveGroups()');
  const takeDown = cut(s, '        for (auto it = mActiveControllers.begin()', '        for (size_t blendMask', reset);
  const hangUp = cut(s, '                        // make sure reset is last', '                    }\n                }\n            }', reset);
  const dir = tmpDir('omw-viewswitch-'), src = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(src, `#include <cstdio>
#include <map>
#include <memory>
#include <utility>
#include <vector>
static int alive = 0, bones = 0;
struct Callback; using CB = std::shared_ptr<Callback>;
struct Callback : std::enable_shared_from_this<Callback> { // nests as osg::Callback does
  CB mNested; Callback() { ++alive; } virtual ~Callback() { --alive; }
  void setNestedCallback(CB c) { mNested = std::move(c); }
  void addNestedCallback(CB c) { if (mNested) mNested->addNestedCallback(c); else mNested = c; }
  void removeNestedCallback(const CB& c) { if (mNested == c) { CB next = c->mNested; c->mNested = nullptr; mNested = next; } else if (mNested) mNested->removeNestedCallback(c); }
};
struct Node { CB mFirst; Node() { ++bones; } ~Node() { --bones; }
  void addUpdateCallback(CB c) { if (mFirst) mFirst->addNestedCallback(c); else mFirst = c; }
  void removeUpdateCallback(const CB& c) { if (!mFirst) return; if (mFirst == c) { CB next = c->mNested; c->mNested = nullptr; mFirst = next; } else mFirst->removeNestedCallback(c); }
  int count() const { int n = 0; for (CB c = mFirst; c; c = c->mNested) ++n; return n; } };
template <class T> struct Ref : std::shared_ptr<T> { using std::shared_ptr<T>::shared_ptr; Ref() = default; Ref(T* p) : std::shared_ptr<T>(p) {} Ref(std::shared_ptr<T> p) : std::shared_ptr<T>(std::move(p)) {} operator T*() const { return this->get(); } };
namespace osg { using Node = ::Node; }
struct ResetAccumRootCallback : Callback { int mShows = 0; };
struct Animation {
  std::map<int, Ref<Node>> mNodeMap; bool mNodeMapCreated = false;
  std::vector<std::pair<Ref<Node>, CB>> mActiveControllers;
  std::map<Ref<Node>, CB> mAnimBlendControllers, mBoneAnimBlendControllers;
  Ref<Node> mAccumRoot; CB mAccumCtrl, mSmooth; Ref<ResetAccumRootCallback> mResetAccumRootCallback; int mShown = 0;
  void updateRootInPicture() { if (mResetAccumRootCallback) mResetAccumRootCallback->mShows = mShown; }
  void setObjectRoot() {
${drop}
    mAccumRoot = Ref<Node>(new Node); mNodeMap[0] = mAccumRoot;
  }
  void resetActiveGroups() {
${takeDown}
    auto hang = [&](CB c) { mAccumRoot->addUpdateCallback(c); mActiveControllers.emplace_back(mAccumRoot, c); };
    auto& blend = mAnimBlendControllers[mAccumRoot]; if (!blend) blend = std::make_shared<Callback>(); // [Game] smooth animation transitions
    hang(blend);
${hangUp}
    hang(std::make_shared<Callback>()); // addControllers: the turn of the body on "bip01"
  }
};
int main() {
  Animation a; a.setObjectRoot(); a.resetActiveGroups(); a.mShown = 7; a.updateRootInPicture();
  std::printf("%d %d %d %d\\n", a.mAccumRoot->count(), alive, bones, a.mResetAccumRootCallback->mShows);
  for (int i = 0; i < 200; ++i) { a.setObjectRoot(); a.resetActiveGroups(); a.resetActiveGroups(); }
  std::printf("%d %d %d %d\\n", a.mAccumRoot->count(), alive, bones, a.mResetAccumRootCallback->mShows);
}`);
  const cc = spawnSync(CXX, ['-std=c++20', '-w', '-o', exe, src], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const [first, last] = spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim().split('\n');
  assert.equal(first, '3 3 1 7', 'callbacks on the root bone, callbacks alive, root bones alive, what the picture shows of the way');
  assert.equal(last, first, 'the same after 200 changes; a dance goes on being shown (finding 1970)');
});
