// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 805: a wanted player Recalled out of town and the guards ran after them. In the
// single-player game an actor more than 7168 units from the player is not run at all, so the chase
// stops where it is. On the sim peer a friend who stayed in town kept the guard running, to the edge
// of the loaded cells, where it stood for as long as the bounty lasted. The threat table's leash
// (OT3-1077) leaves guards, pursuers and fights with a wanted player out. mwmp/chaserange.hpp is
// compiled with the host c++ and run; the engine's uses are pinned. Skips without openmw/ (the server
// image) or a host compiler.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const src = existsSync(APP) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (rel: string): string => readFileSync(join(APP, rel), 'utf8');

test('805: a guard whose thief has gone goes back to the post (host c++)',
  !existsSync(APP) ? src : haveCxx ? {} : { skip: `no host C++ compiler (${CXX})` }, () => {
    assert.ok(existsSync(join(MWMP, 'chaserange.hpp')), 'mwmp/chaserange.hpp is missing: no distance ends a chase outdoors');
    const out = tmpDir('omw-chase-');
    try {
      const exe = join(out, 'chaserange_test');
      const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe,
        join(MWMP, 'test', 'chaserange_test.cpp')], { encoding: 'utf8' });
      assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
      const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
      assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
      srcMatch(run.stdout, /\d+ checks, 0 failed/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

test('805: a pursuit and a fight both end on it', src, () => {
  srcMatch(read('mwmechanics/aipursue.cpp'),
    /if \(!MWMP::roomsMeet\(actor, target\)\)\s*return true;[^{}]*if \(MWMP::chaseLost\(actor, target\)\)\s*return true;/);
  srcMatch(read('mwmechanics/aicombat.cpp'),
    /if \(MWMP::chaseLost\(actor, target\)\)\s*\{\s*actor\.getClass\(\)\.getCreatureStats\(actor\)\.setAttackingOrSpell\(false\);[^\n]*\s*return true;\s*\}/,
    'and a swing already wound up is let go');
});

test('805: a guard does not pick a wanted player from beyond the range', src, () => {
  srcMatch(read('mwmechanics/actors.cpp'),
    /if \(!MWMP::roomsMeet\(ptr, body\)\)\s*continue;[^{}]*if \(!MWMP::chasePicks\(ptr, body\)\)\s*continue;/);
});

test('805: only the sim peer, only a player\'s body, only outdoors', src, () => {
  const s = read('mwmp/puppets.cpp');
  srcMatch(s, /bool chaseOutdoors\([^)]*\)\s*\{\s*return isSimPeer\(\) && isAvatar\(target\.getCellRef\(\)\.getRefNum\(\)\)\s*&& actor\.isInCell\(\) && target\.isInCell\(\)\s*&& roomCellOf\(actor\) == nullptr && roomCellOf\(target\) == nullptr;/);
});
