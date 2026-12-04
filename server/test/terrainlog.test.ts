// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-811: a live client drew no land at all (objects floating over a white void) and the server
// had nothing to tell a GPU driver, a failed streamed read or a terrain world left off apart.
// The page now ships the GPU it draws with and the engine's "[terrain]" lines to /clientlog, and
// the land manager names a LAND record it could not read instead of caching the short load.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../../', import.meta.url));
const indexPath = join(root, 'play', 'index.html');
const landPath = join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'landmanager.cpp');
const rmPath = join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const engine = existsSync(landPath) && existsSync(rmPath) ? {} : { skip: 'openmw/ is not part of the server image' };

/** The clientlog filter, lifted out of index.html and run as it is. */
function shipFilter(mode: string): (text: string, cls?: string) => boolean {
  const html = readFileSync(indexPath, 'utf8');
  const at = html.indexOf('function want(text, cls){');
  assert.ok(at > 0, 'index.html has the clientlog want() filter');
  const end = html.indexOf('\n   }\n', at);
  assert.ok(end > at, 'want() ends');
  const src = html.slice(at, end + 5);
  return vm.runInNewContext(`var mode = ${JSON.stringify(mode)};\n${src}\nwant`) as (t: string, c?: string) => boolean;
}

test('the GPU line and the engine terrain lines ship by default', page, () => {
  const want = shipFilter('default');
  assert.equal(want('[gl] renderer: ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11) (powerPreference: high-performance)'), true);
  assert.equal(want('[00:20:01.123 I] [terrain] on worldspace sys::default (quadtree)'), true);
  assert.equal(want('[00:20:01.123 I] [terrain] off worldspace sys::default (quadtree)'), true);
  assert.equal(want('[00:20:01.123 E] [terrain] land -3,-2 from "/data/Morrowind.esm"@123 not read: record size mismatch'), true);
  // Still quiet about the chatty engine lines.
  assert.equal(want('[00:20:01.123 I] Loading cell Seyda Neen'), false);
  assert.equal(want('[00:20:01.123 I] terrain chunk 12'), false);
});

test('clientlog=0 still ships nothing', page, () => {
  // mode 0 returns before want() is reached; want() itself is only asked in default/all.
  const html = readFileSync(indexPath, 'utf8');
  srcMatch(html, /if \(mode === '0' \|\| mode === 'off'\) return function\(\)\{\};/);
});

test('a LAND read that fails is logged and not cached', engine, () => {
  const src = readFileSync(landPath, 'utf8');
  const body = src.slice(src.indexOf('LandManager::getLand'), src.indexOf('LandManager::reportStats'));
  srcMatch(body, /try\s*\{\s*landObj = new ESMTerrain::LandObject\(\*land, mLoadFlags\);\s*\}\s*catch \(const std::exception& e\)/);
  srcMatch(body, /\[terrain\] land /);
  // Both failure paths return before the cache insert.
  const cacheAt = body.indexOf('mCache->addEntryToObjectCache');
  assert.ok(cacheAt > 0);
  const failPaths = body.slice(0, cacheAt);
  srcMatch(failPaths, /report\(e\.what\(\)\);\s*return nullptr;/);
  srcMatch(failPaths, /landObj->getData\(want\) == nullptr[\s\S]*?return landObj; \/\/ not cached/);
  // The include trap: everything it names is declared by a header it includes.
  for (const inc of ['<atomic>', '<exception>', '<string>', '<components/debug/debuglog.hpp>'])
    assert.ok(src.includes(`#include ${inc}`), `landmanager.cpp includes ${inc}`);
});

test('the terrain world logs each on/off change', engine, () => {
  const src = readFileSync(rmPath, 'utf8');
  const body = src.slice(src.indexOf('void RenderingManager::enableTerrain'), src.indexOf('void RenderingManager::setSkyEnabled'));
  srcMatch(body, /mTerrain->enable\(enable\);[\s\S]*Log\(Debug::Info\) << "\[terrain\] "/);
  assert.ok(src.includes('#include <components/debug/debuglog.hpp>'));
  assert.ok(src.includes('#include <components/terrain/quadtreeworld.hpp>'));
});

test('a LAND stream that failed part way throws instead of marking its layers loaded', engine, () => {
  const loadLand = join(root, 'openmw', 'components', 'esm3', 'loadland.cpp');
  const reader = join(root, 'openmw', 'components', 'esm3', 'esmreader.hpp');
  const src = readFileSync(loadLand, 'utf8');
  const body = src.slice(src.indexOf('void Land::loadData(int dataTypes, LandData& data) const'), src.indexOf('void Land::unloadData'));
  srcMatch(body, /loadLandRecordData\(dataTypes, reader, data\);\s*[\s\S]*?if \(reader\.streamFailed\(\)\)\s*reader\.fail\(/);
  srcMatch(readFileSync(reader, 'utf8'), /bool streamFailed\(\) const \{ return mEsm != nullptr && mEsm->fail\(\); \}/);
});

test('a terrain chunk built while a LAND read failed is not cached either', engine, () => {
  const src = readFileSync(landPath, 'utf8');
  const body = src.slice(src.indexOf('LandManager::getLand'), src.indexOf('LandManager::reportStats'));
  // Every failed read moves the transient-failure count before it is reported...
  srcMatch(body, /const auto report = \[&\]\(std::string_view what\) \{[\s\S]*?Resource::noteTransientLoadFailure\(\);[\s\S]*?\};/);
  assert.ok(src.includes('#include <components/resource/imagemanager.hpp>'), 'landmanager.cpp declares it');
  // ...and the chunk manager does not cache a chunk whose build saw that count move.
  const cm = readFileSync(join(root, 'openmw', 'components', 'terrain', 'chunkmanager.cpp'), 'utf8');
  srcMatch(cm, /const unsigned failures = Resource::transientLoadFailures\(\);\s*osg::ref_ptr<osg::Node> node = createChunk\([^;]*\);\s*if \(Resource::transientLoadFailures\(\) == failures\)[^\n]*\n\s*mCache->addEntryToObjectCache\(key, node\.get\(\)\);/);
});
