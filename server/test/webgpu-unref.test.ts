// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1653 (W12, docs/graphics-overhaul/webgpu-cpu-memory.md): every world texture stays in the wasm
// heap after its WebGPU upload. ?wgunref=1 frees the bytes once every texture that shows the image has
// uploaded it and only the image cache still holds it; a later load of that file decodes it again. Off by
// default until a GPU run. The rule is components/resource/imagerelease.hpp, run here on a stand-in for
// osg::Image that behaves as OSG's does (setImage drops the mip offsets and dirties; compare() reads both).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const res = join(ROOT, 'openmw', 'components', 'resource');
const here = existsSync(res) && existsSync(join(ROOT, 'wasm-build')) && existsSync(join(ROOT, 'play'));
const opts = here ? {} : { skip: 'openmw/, wasm-build/ and play/ are not part of the server image' };
const cxx = (() => { try { execFileSync('g++', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

test('rule: freed only when nobody else can read the bytes, and OSG still sees the same image', here && cxx ? {} : { skip: 'needs openmw/ and g++' }, () => {
  const dir = tmpDir('wgunref-');
  writeFileSync(join(dir, 't.cpp'), `
#include "imagerelease.hpp"
#include <cstdio>
#include <cstdlib>
#include <vector>
struct Image {
  enum AllocationMode { NO_DELETE, USE_NEW_DELETE };
  enum DataVariance { DYNAMIC, STATIC, UNSPECIFIED };
  unsigned char* bytes = new unsigned char[64]; int refs = 2; unsigned count = 5; DataVariance variance = UNSPECIFIED;
  unsigned char* data() { return bytes; }
  int referenceCount() const { return refs; }
  DataVariance getDataVariance() const { return variance; }
  unsigned getModifiedCount() const { return count; }
  void setModifiedCount(unsigned c) { count = c; }
  std::vector<unsigned> mips{ 32, 48 };
  const std::vector<unsigned>& getMipmapLevels() const { return mips; }
  void setMipmapLevels(const std::vector<unsigned>& m) { mips = m; }
  int s() const { return 8; } int t() const { return 4; } int r() const { return 1; }
  int getInternalTextureFormat() const { return 1; } unsigned getPixelFormat() const { return 2; } unsigned getDataType() const { return 3; }
  int getPacking() const { return 1; } int getRowLength() const { return 0; }
  void setImage(int, int, int, int, unsigned, unsigned, unsigned char* d, AllocationMode, int, int) { mips.clear(); delete[] bytes; bytes = d; count += 2; }
};
using Resource::ImageRelease; using Resource::releaseUploadedImage;
#define CHECK(x) do { if (!(x)) { std::printf("line %d: %s\\n", __LINE__, #x); return 1; } } while (0)
int main() {
  Image a;
  CHECK(releaseUploadedImage(a, &a, 1) == ImageRelease::Released);
  CHECK(a.data() == nullptr);
  CHECK(a.count == 5); // Image::compare reads it: a changed count stops a reloaded texture from being shared
  CHECK(a.mips.size() == 2); // compared too, and the mip count of the GPU copy
  CHECK(releaseUploadedImage(a, &a, 1) == ImageRelease::Never); // nothing left
  Image loader; loader.refs = 3; // a loading thread, or a texture not uploaded yet, holds it too
  CHECK(releaseUploadedImage(loader, &loader, 1) == ImageRelease::Later);
  CHECK(loader.data() != nullptr);
  loader.refs = 3; CHECK(releaseUploadedImage(loader, &loader, 2) == ImageRelease::Released); // two textures, both uploaded
  Image own, other; // not from the cache (made by code), or the cache holds a newer copy
  CHECK(releaseUploadedImage(own, static_cast<Image*>(nullptr), 1) == ImageRelease::Never);
  CHECK(releaseUploadedImage(own, &other, 1) == ImageRelease::Never);
  Image dyn; dyn.variance = Image::DYNAMIC; // written by the CPU again
  CHECK(releaseUploadedImage(dyn, &dyn, 1) == ImageRelease::Never);
  std::puts("ok");
}`);
  execFileSync('g++', ['-std=c++20', '-Wall', '-Werror', '-I', res, join(dir, 't.cpp'), '-o', join(dir, 't')]);
  assert.equal(execFileSync(join(dir, 't')).toString().trim(), 'ok');
});

test('engine: checked under the cache lock; a freed image in the cache is decoded again for the next load', opts, () => {
  const im = read('openmw', 'components', 'resource', 'imagemanager.cpp');
  srcMatch(im, /mCache->callLocked\(image\.getFileName\(\), \[&\]\(osg::Object\* cached\) \{\s*return releaseUploadedImage\(image, static_cast<osg::Image\*>\(cached\), uploads\);/);
  // The hit path: only an image that still has its bytes is handed out.
  srcMatch(im, /osg::ref_ptr<osg::Image> image\(static_cast<osg::Image\*>\(obj\.get\(\)\)\);\s*if \(image->data\(\) != nullptr\)\s*return image;/);
  srcMatch(read('openmw', 'components', 'resource', 'objectcache.hpp'), /auto callLocked\(const auto& key, F&& f\)\s*\{\s*const std::lock_guard<std::mutex> lock\(mMutex\);/);
});

test('bridge: a freed texture keeps its GPU copy: never read as a render target, no pointer left behind', opts, () => {
  const br = read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  const fn = br.slice(br.indexOf('const TextureSource* textureSource(const osg::Texture* tex)'));
  const kept = fn.indexOf('if (e.image && tex->getNumImages() == 1 && tex->getImage(0) == e.image && !e.image->data())');
  assert.ok(kept > 0 && kept < fn.indexOf('s = TextureSource();') && kept < fn.indexOf('s.renderTarget = true;'), 'before the record is rebuilt');
  srcMatch(br, /if \(!image->data\(\)\)\s*\{\s*e\.src\.layers\.clear\(\);/);
  srcMatch(br, /if \(scene\.inFrame\(\)\)\s*scene\.endFrame\(\);\s*releaseUploadedTextures\(\);/, 'after the frame is submitted');
  srcMatch(read('wasm-build', 'webgpu', 'wgpu_scene.cpp'), /bool Scene::textureUploaded\(const TextureSource& src\) const/);
});

test('page: what was freed is on the telemetry line, nothing without the switch', opts, () => {
  const m = /\n function omwUnrefTelemetry\(u\)\{[\s\S]*?\n \}\n/.exec(read('play', 'index.html'));
  const f = new Function(m![0] + '; return omwUnrefTelemetry;')() as (u: unknown) => string;
  assert.equal(f({ images: 512, mb: 84.3, reloads: 1 }), ' unrefMb=84 unrefImages=512 unrefReloads=1');
  assert.equal(f(undefined), '');
});

test('switch: ?wgunref=1 only, and only on a WebGPU boot', opts, () => {
  srcMatch(read('play', 'index.html'), /if \(\/\[\?&\]wgunref=1\(\?:&\|\$\)\/\.test\(location\.search\) && window\.__omwRenderer && window\.__omwRenderer\.chosen === 'webgpu'\) ENV\.OPENMW_WG_UNREF = '1';/);
  srcMatch(read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp'), /static const bool on = std::getenv\("OPENMW_WG_UNREF"\) != nullptr;/);
});
