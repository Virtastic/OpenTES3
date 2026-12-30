// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1350: a texture whose read failed while the connection was away stayed purple on everything already
// placed until its cell was loaded again. Each such file has a stand-in image of its own now, which gets the
// real picture as soon as the page has the bytes. The rule is components/resource/cutoffimages.hpp, run here on
// stand-ins for osg::Image and its pointers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const res = join(ROOT, 'openmw', 'components', 'resource');
const here = existsSync(res);
const cxx = (() => { try { execFileSync('g++', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const read = (...p: string[]) => readFileSync(join(ROOT, 'openmw', ...p), 'utf8');

test('rule: one stand-in a file, filled in place once, never waited for', here && cxx ? {} : { skip: 'needs openmw/ and g++' }, () => {
  const dir = tmpDir('cutoff-');
  writeFileSync(join(dir, 't.cpp'), `
#include "cutoffimages.hpp"
#include <cstdio>
#include <cstring>
struct Image {
  enum AllocationMode { NO_DELETE, USE_NEW_DELETE };
  int w = 8, h = 8; unsigned pf = 1, count = 0, bytes = 4; unsigned char* d = new unsigned char[4]{ 9, 9, 9, 9 };
  std::vector<unsigned> mips;
  ~Image() { delete[] d; }
  int s() const { return w; } int t() const { return h; } int r() const { return 1; }
  int getInternalTextureFormat() const { return int(pf); } unsigned getPixelFormat() const { return pf; } unsigned getDataType() const { return 3; }
  int getPacking() const { return 1; } int getRowLength() const { return 0; }
  unsigned getTotalSizeInBytesIncludingMipmaps() const { return bytes; }
  const unsigned char* data() const { return d; }
  const std::vector<unsigned>& getMipmapLevels() const { return mips; }
  void setMipmapLevels(const std::vector<unsigned>& m) { mips = m; }
  void setImage(int s, int t, int, int, unsigned p, unsigned, unsigned char* n, AllocationMode, int, int) { w = s; h = t; pf = p; delete[] d; d = n; mips.clear(); }
  void dirty() { ++count; }
};
struct Weak { std::weak_ptr<Image> p; Weak() = default; Weak(const std::shared_ptr<Image>& i) : p(i) {}
  bool lock(std::shared_ptr<Image>& out) const { out = p.lock(); return out != nullptr; } };
using List = Resource::CutOffImages<Image, std::shared_ptr<Image>, Weak>;
#define CHECK(x) do { if (!(x)) { std::printf("line %d: %s\\n", __LINE__, #x); return 1; } } while (0)
int main() {
  List l; auto make = [] { return std::make_shared<Image>(); };
  auto a = l.standIn("textures/a.dds", false, make);
  CHECK(l.standIn("textures/a.dds", false, make) == a);            // every user of the file shares it
  CHECK(l.standIn("textures/b.dds", false, make) != a);            // and no other file does; nobody holds b
  CHECK(l.holds("textures/a.dds") && !l.holds("textures/b.dds"));    // no relief is made from a warning picture
  int page = 0, loads = 0;
  auto real = std::make_shared<Image>(); real->w = 256; real->h = 128; real->pf = 7; real->mips = { 2, 3 }; std::memset(real->d, 5, 4);
  std::shared_ptr<Image> answer = a;                                // still cut off: the loader hands out the stand-in again
  auto ready = [&](const std::string&) { return page; };
  auto get = [&](const std::string&, bool) { ++loads; return answer; };
  CHECK(l.refill(ready, get) == 0 && loads == 0);                   // coming: nothing is read, the game does not wait
  CHECK(l.size() == 1);                                             // b had no user left
  page = 2; CHECK(l.refill(ready, get) == 0 && loads == 0);         // the fetch failed: asked again later
  page = 1; CHECK(l.refill(ready, get) == 0 && loads == 1 && a->count == 0);
  answer = real; CHECK(l.refill(ready, get) == 1);
  CHECK(a->w == 256 && a->h == 128 && a->pf == 7 && a->mips.size() == 2 && a->data()[3] == 5);
  CHECK(a->data() != real->data() && a->count == 1);                // its own bytes, and the renderers see a change
  CHECK(l.size() == 0 && !l.holds("textures/a.dds"));               // and one from the real picture may be
  // a broken file, all of it here: a few tries, then it stays as it is
  auto c = l.standIn("textures/c.dds", false, make); answer = c; loads = 0;
  for (int i = 0; i < 50; ++i) l.refill(ready, get);
  CHECK(loads == 3 && l.size() == 0);
  std::puts("ok");
}`);
  execFileSync('g++', ['-std=c++20', '-Wall', '-Werror', '-I', res, join(dir, 't.cpp'), '-o', join(dir, 't')]);
  assert.equal(execFileSync(join(dir, 't')).toString().trim(), 'ok');
});

test('engine: a cut-off file gets its stand-in, the frame fills it, and it never goes into an atlas', here ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const im = read('components', 'resource', 'imagemanager.cpp');
  srcMatch(im, /if \(mVFS->exists\(path\)\)\s*\{\s*noteTransientLoadFailure\(\);\s*return mCutOff\.standIn\(/);
  srcMatch(im, /void ImageManager::refillCutOff\(\)[\s\S]*?__omwSoon[\s\S]*?mCutOff\.refill\(/);
  srcMatch(read('apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), /getImageManager\(\)->refillCutOff\(\);/);
  // The relief of a texture is made from its picture and kept for the session: never from the purple one, and never by a
  // read the game would wait for.
  srcMatch(read('apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), /if \(imageManager->isCutOff\(path\)\)\s*return nullptr;\s*[^;]*getImage\(path\);\s*return imageManager->isCutOff\(path\) \? nullptr : image;/);
  srcMatch(read('components', 'resource', 'generatedmaps.cpp'), /mLoadDiffuse\([^;]*;\s*if \(!image\)[^\n]*\n\s*return std::nullopt;/);
  srcMatch(read('components', 'resource', 'scenemanager.cpp'), /if \(mTextureAtlas && canOptimize\(path\.value\(\)\) && transientLoadFailures\(\) == failures\)/);
});
