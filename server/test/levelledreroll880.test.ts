// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 880: A BUSY PLACE DIED OUT. When the server forgets the death of a levelled list's
// creature the sim peer rolls the list again (OT3-664), and that roll kept the list's "chance of
// nothing" (75% for a cliff racer's, 25% for the sea's; 5,346 of the 7,478 placed lists have one).
// An empty roll left the spot empty until the peer loaded the cell anew, which it never does while
// people keep walking through it. The re-roll now always stands a creature up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const roll = join(root, 'openmw', 'apps', 'openmw', 'mwmechanics', 'levelledlist.cpp');
const lev = join(root, 'openmw', 'apps', 'openmw', 'mwclass', 'creaturelevlist.cpp');
const hostTest = join(root, 'wasm-build', 'levelledreroll-hosttest', 'test.cpp');
const here = existsSync(roll) && existsSync(hostTest);
const engine = here ? {} : { skip: 'openmw/ is not part of the server image' };
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = here && hasGxx ? {} : { skip: here ? 'no host g++' : 'openmw/ is not part of the server image' };

test('880: the real roll: a killed creature\'s spot is never rolled empty, a cell load rolls as before', host, () => {
  const src = readFileSync(roll, 'utf8');
  const at = src.indexOf('    ESM::RefId getLevelledItem('), end = src.indexOf('    std::optional<int> levelledItemLevel(');
  assert.ok(at > 0 && end > at, 'getLevelledItem is in levelledlist.cpp');
  const dir = mkdtempSync(join(tmpdir(), 'levreroll-'));
  try {
    writeFileSync(join(dir, 'roll.inc'), src.slice(at, end));
    const exe = join(dir, 'roll');
    const cc = spawnSync('g++', ['-std=c++20', '-O1', '-Wall', '-I', dir, hostTest, '-o', exe], { encoding: 'utf8', maxBuffer: 1 << 20 });
    assert.equal(cc.status, 0, `does not compile: ${String(cc.stderr).split('\n').filter((l) => l.includes('error')).slice(0, 5).join('\n')}`);
    const out = (() => { try { return execFileSync(exe, [], { encoding: 'utf8' }); } catch (e) { return String((e as { stdout?: unknown }).stdout ?? ''); } })();
    assert.deepEqual(out.split('\n').filter((l) => l.startsWith('FAIL')), []);
    srcMatch(out, /0 failure\(s\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('880: only the server\'s re-roll is certain; a cell load keeps the content\'s chance of nothing', engine, () => {
  const src = readFileSync(lev, 'utf8');
  const ins = src.slice(src.indexOf('void CreatureLevList::insertObjectRendering('), src.indexOf('void CreatureLevList::rollNow('));
  srcMatch(ins, /rollNow\(ptr, customData\);/);
  const now = src.slice(src.indexOf('void CreatureLevList::rollNow('), src.indexOf('MWWorld::Ptr listOfSpawn('));
  srcMatch(now, /avatarLevel > 0 \? std::optional<int>\(avatarLevel\) : std::nullopt, certain\);/);
  const re = src.slice(src.indexOf('bool rerollLevelledSpawn('), src.indexOf('void CreatureLevList::ensureCustomData('));
  srcMatch(re, /\.rollNow\(list, customData, true\);/);
});
