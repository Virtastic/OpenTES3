// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2819: the engine publishes what its memory is made of (globalThis.__omwCensus); the page puts it on the
// [telemetry] line and the grand tours print it at every stop. The names on both sides must be the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const PAGE = join(ROOT, 'play', 'index.html'), APP = join(ROOT, 'openmw', 'apps', 'openmw'), COMP = join(ROOT, 'openmw', 'components');
const opts = { skip: existsSync(PAGE) && existsSync(APP) ? false : 'play/ and openmw/ are not in this build context' };
const read = (...p: string[]) => readFileSync(join(...p), 'utf8');
const fn = () => /\n function omwCensusTelemetry\(c\)\{[\s\S]*?\n \}\n/.exec(read(PAGE))![0];

test('OT3-2819: the page prints the census, and nothing on an engine without one', opts, () => {
  const tel = new Function(`${fn()}; return omwCensusTelemetry;`)() as (c?: Record<string, number>) => string;
  assert.equal(tel(undefined), '');
  assert.equal(tel({ 'Cell Count': 212, 'Ref Count': 61022, 'Lua UsedMemory': 41 * 1048576, 'Image Count': 803, 'Image Bytes': 120.4 * 1048576,
    'Node Count': 640, 'Shape Count': 310, 'Terrain Chunk Count': 90, 'Physics Objects': 1450, 'LeftBehind Count': 7 }),
  ' census=cells:212,refs:61022,luaMb:41,pics:803,picMb:120,models:640,shapes:310,ground:90,solid:1450,left:7');
  // OT3-1724: and all pictures read so far, on an engine that counts them.
  assert.equal(tel({ 'Image Bytes': 1048576, 'Image Read Bytes': 310.2 * 1048576 }), ' census=cells:0,refs:0,luaMb:0,pics:0,picMb:1,models:0,shapes:0,ground:0,solid:0,left:0,picReadMb:310');
  srcMatch(read(PAGE), /\+ omwCensusTelemetry\(globalThis\.__omwCensus\)/);
});

test('OT3-2819: every name the page asks for is one the engine gives', opts, () => {
  const names = [...fn().matchAll(/(?:n|mb)\('([^']+)'\)/g)].map((m) => m[1]!);
  assert.equal(names.length, 11);
  const engine = read(APP, 'engine.cpp'), caches = ['resource/imagemanager.cpp', 'resource/scenemanager.cpp', 'resource/bulletshapemanager.cpp', 'terrain/chunkmanager.cpp'].map((f) => read(COMP, f)).join('\n');
  const direct = engine + read(APP, 'mwlua', 'luamanagerimp.cpp') + read(APP, 'mwphysics', 'physicssystem.cpp');
  for (const name of names)
    assert.ok(direct.includes(`"${name}"`) || caches.includes(`reportStats("${name.replace(/ Count$/, '')}"`), name);
  srcMatch(read(COMP, 'resource', 'imagemanager.cpp'), /mReadBytes \+= image->getTotalSizeInBytesIncludingMipmaps\(\);\s*mCache->addEntryToObjectCache\(path\.value\(\), image\);/);
  srcMatch(engine, /EM_ASM\(\{ globalThis\.__omwCensus = JSON\.parse\(UTF8ToString\(\$0\)\); \}, json\.c_str\(\)\);/);
});
