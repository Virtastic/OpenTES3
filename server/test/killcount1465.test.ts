// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1465: ONE DEATH COUNTED TWICE FOR A MOMENT. The server says how many of a record a character has killed as the actor
// falls; when the fall ends, the engine added one of its own, and actors.lua took it back up to half a second later. The scripts
// that wait for the last of several read OnDeath in that very frame: the Skaal village was saved after one of its two
// werewolves (BM_SkaalAttack 30), the Shrine of the Dead clean after four of five Profane (TR_ShrineDead 50).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const mech = join(root, 'openmw', 'apps', 'openmw', 'mwmechanics');
const hostTest = join(root, 'wasm-build', 'killcount-hosttest', 'test.cpp');
const here = existsSync(join(mech, 'actors.cpp')) && existsSync(hostTest);
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = here && hasGxx ? {} : { skip: here ? 'no host g++' : 'openmw/ is not part of the server image' };

test('finding 1465: the engine does not count a death again that the server has counted', host, () => {
  const cpp = readFileSync(join(mech, 'actors.cpp'), 'utf8'), hpp = readFileSync(join(mech, 'actors.hpp'), 'utf8');
  const cut = (src: string, from: string, to: string): string => {
    const at = src.indexOf(from), end = src.indexOf(to, at + 1);
    assert.ok(at > 0 && end > at, `${from.trim()} is there`);
    return src.slice(at, end);
  };
  const dir = mkdtempSync(join(tmpdir(), 'killcount-'));
  try {
    writeFileSync(join(dir, 'actors.inc'), [
      cut(cpp, '    void Actors::notifyDied(', '    void Actors::killDeadActors()'),
      cut(cpp, '    int Actors::countDeaths(', '    void Actors::forceStateUpdate('),
      cut(cpp, '    void Actors::clear()', '    void Actors::updateMagicEffects('),
    ].join('\n'));
    writeFileSync(join(dir, 'setdeaths.inc'), cut(hpp, '        void setDeaths(', '        bool isAttackPreparing('));
    writeFileSync(join(dir, 'members.inc'), cut(hpp, '        std::map<ESM::RefId, int> mDeathCount;', '        std::list<Actor> mActors;'));
    const exe = join(dir, 't');
    const cc = spawnSync('g++', ['-std=c++20', '-O1', '-Wall', '-I', dir, hostTest, '-o', exe], { encoding: 'utf8', maxBuffer: 1 << 20 });
    assert.equal(cc.status, 0, `does not compile: ${String(cc.stderr).split('\n').filter((l) => l.includes('error')).slice(0, 5).join('\n')}`);
    const out = String(spawnSync(exe, [], { encoding: 'utf8' }).stdout ?? '');
    assert.deepEqual(out.split('\n').filter((l) => l.startsWith('FAIL')), []);
    srcMatch(out, /0 failure\(s\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
