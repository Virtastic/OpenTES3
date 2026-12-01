// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1071 (the stable per-object light cut) and OT3-1049 (the light-list StateSet cache keyed by
// light ids only). "Dark to light shading" (the maintainer, OT3-1032): a lamp pool that comes and
// goes as the player walks, because the quadtree splits a terrain or paging chunk, its bound's
// centre moves, and the old cut (radius / distance^2 to the centre) picked other lamps. The cut is
// now lightcut.hpp: the gap to the nearest point of the bound, ties by reach and id, last frame's
// lamps held. Both renderers use this path (the WebGPU renderer records the same per-object
// LightBuffer uniform), so one engine change fixes both.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lm = join(root, 'openmw', 'components', 'sceneutil', 'lightmanager.cpp');
const lmh = join(root, 'openmw', 'components', 'sceneutil', 'lightmanager.hpp');
const cut = join(root, 'openmw', 'components', 'sceneutil', 'lightcut.hpp');
const hostTest = join(root, 'wasm-build', 'lightcut-hosttest', 'test.cpp');
const engine = existsSync(lm) ? {} : { skip: 'openmw/ is not part of the server image' };
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = existsSync(lm) && hasGxx ? {} : { skip: existsSync(lm) ? 'no host g++' : 'openmw/ is not part of the server image' };
const read = (p: string): string => readFileSync(p, 'utf8');

/** The body of LightListCallback::pushLightState. */
function pushLightState(): string {
  const src = read(lm);
  const at = src.indexOf('bool LightListCallback::pushLightState(');
  assert.ok(at > 0, 'pushLightState is in lightmanager.cpp');
  return src.slice(at);
}

test('OT3-1071: the host test of the cut passes (a chunk split keeps the lamps that lit it; near-equal lamps do not flip)', host, () => {
  assert.ok(existsSync(cut), 'components/sceneutil/lightcut.hpp exists');
  const dir = mkdtempSync(join(tmpdir(), 'lightcut-'));
  try {
    const exe = join(dir, 'lightcut');
    execFileSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(root, 'openmw'), hostTest, '-o', exe],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    const run = spawnSync(exe, [], { encoding: 'utf8', maxBuffer: 1 << 20 });
    const out = String(run.stdout ?? '');
    assert.equal(run.status, 0, `lightcut host test failed:\n${out.split('\n').filter((l) => l.startsWith('FAIL')).join('\n') || out.slice(-2000)}`);
    assert.match(out, /0 failure\(s\)/);
    assert.match(out, /^ok {3}the old centre-distance cut loses \d+ lamps/m, 'the test still shows the old cut popping');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-1071: pushLightState cuts with LightCut::select, not the centre-distance sort', engine, () => {
  const body = pushLightState();
  assert.match(body, /LightCut::select\(bound, mCutLights, maxLights, mHeldIds, mCutWinners\)/);
  assert.doesNotMatch(body, /nodeBound\.center\(\) - left->mViewBound\.center\(\)/, 'the old key (distance to the bound centre) is gone');
  assert.doesNotMatch(body, /mLightList\.resize\(maxLights\)/, 'no plain resize after a sort');
  // The held list is the first view's, refreshed once per frame.
  assert.match(body, /if \(newFrame\)\s*\{\s*mHeldIds\.clear\(\);/);
  assert.match(read(lmh), /std::vector<int> mHeldIds;/);
});

test('OT3-1071: the cut key is the gap to the bound over the reach; ties by reach then id; a held lamp needs a margin to lose', engine, () => {
  const src = read(cut);
  assert.match(src, /std::sqrt\(dx \* dx \+ dy \* dy \+ dz \* dz\) - bound\.radius/, 'the distance to the nearest point of the sphere');
  assert.match(src, /outside \/ light\.reach/);
  assert.match(src, /return lights\[a\]\.reach > lights\[b\]\.reach;\s*return lights\[a\]\.id < lights\[b\]\.id;/);
  const factor = Number(/kHoldFactor = ([\d.]+)f/.exec(src)?.[1]);
  const slack = Number(/kHoldSlack = ([\d.]+)f/.exec(src)?.[1]);
  assert.ok(factor >= 1.1 && factor <= 1.5, `hold factor ${factor}: a margin, not a lock`);
  assert.ok(slack > 0 && slack <= 0.05, `hold slack ${slack}: breaks gap-0 ties toward the held lamp`);
});

test('OT3-1049: the light-list StateSet cache is keyed by the view matrix and the ids, and another view re-picks the list', engine, () => {
  const src = read(lm);
  const fn = src.slice(src.indexOf('osg::ref_ptr<osg::StateSet> LightManager::getLightListStateSet('));
  const head = fn.slice(0, fn.indexOf('mLightListStateSetCache.find(key)'));
  assert.match(head, /lightListStateSetKey\(\*viewMatrix, lightList\)/, 'the key takes the view');
  assert.doesNotMatch(head, /std::vector<int> key;\s*key\.reserve\(lightList\.size\(\)\);/, 'not the ids alone');
  const keyFn = src.slice(src.indexOf('std::vector<int> lightListStateSetKey('), src.indexOf('bool sameView('));
  assert.match(keyFn, /std::memcpy\(key\.data\(\), view\.ptr\(\), viewInts \* sizeof\(int\)\)/, 'the 16 values as raw bits first');
  assert.match(keyFn, /key\.push_back\(bound->mLightSource->getId\(\)\)/, 'then the ids');
  const body = pushLightState();
  assert.match(body, /if \(newFrame \|\| !mHasView \|\| !sameView\(mLastView, \*viewMatrix\)\)/,
    'the list is picked again when a camera with another view culls the node in the same frame');
  assert.match(body, /mLastView = \*viewMatrix;/);
});
