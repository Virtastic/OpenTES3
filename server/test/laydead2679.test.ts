// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2679: THE DEAD LIE THERE. The server's record of a cell names who died in it; the client builds them alive and
// took their health away, which the engine played as a death that happens now: at every page load, and in front of every
// friend who came later, everybody who had died there cried out and fell once more.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const app = join(root, 'openmw', 'apps', 'openmw');
const hostTest = join(root, 'wasm-build', 'laydead-hosttest', 'test.cpp');
const here = existsSync(join(app, 'mwmechanics', 'character.cpp')) && existsSync(hostTest);
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = here && hasGxx ? {} : { skip: here ? 'no host g++' : 'openmw/ is not part of the server image' };

const cut = (file: string, from: string, to: string): string => {
  const src = readFileSync(join(app, file), 'utf8');
  const at = src.indexOf(from), end = src.indexOf(to, at + 1);
  assert.ok(at > 0 && end > at, `${from.trim()} is in ${file}`);
  return src.slice(at, end);
};

test('OT3-2679: the real kill() and killDeadActors(): who died before we came lies there, who dies now falls, and both get up again (OT3-2718)', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'laydead-'));
  try {
    writeFileSync(join(dir, 'kill.inc'), cut('mwmechanics/character.cpp', '    CharacterController::KillResult CharacterController::kill()', '    void CharacterController::updateContinuousVfx()'));
    writeFileSync(join(dir, 'actors.inc'), cut('mwmechanics/actors.cpp', '    void Actors::resurrect(', '    void Actors::cleanupSummonedCreature('));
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

test('OT3-2679: mp.layDead sets both in one step, and leaves the player and a body out of the scene alone', host, () => {
  const f = cut('mwmp/luabindings.cpp', '        api["layDead"]', '        api["grantOnMurder"]');
  srcMatch(f, /target == MWMechanics::getPlayer\(\)\)\s+return;/);
  srcMatch(f, /stats\.isDead\(\) \|\| MWBase::Environment::get\(\)\.getWorld\(\)->getAnimation\(target\) == nullptr\)\s+return;/);
  srcMatch(f, /health\.setCurrent\(0\.f\);\s+stats\.setHealth\(health\);\s+stats\.setDeathAnimationFinished\(true\);/);
});
