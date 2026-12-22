// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 882: AN ENEMY THAT CAME BACK WAS INVISIBLE TO WHOEVER HAD RESTED. A cell load deletes a body
// 72 hours old by the engine's OWN clock, which a rest moves for that player alone (OT3-1096). When the shared
// world stood the actor up again, that engine revived the deleted reference: alive, fighting, and not there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const app = join(root, 'openmw', 'apps', 'openmw');
const hostTest = join(root, 'wasm-build', 'clearedrevive-hosttest', 'test.cpp');
const here = existsSync(join(app, 'mwworld', 'cellstore.cpp')) && existsSync(hostTest);
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const engine = here ? {} : { skip: 'openmw/ is not part of the server image' };
const host = here && hasGxx ? {} : { skip: here ? 'no host g++' : 'openmw/ is not part of the server image' };

const cut = (file: string, from: string, to: string): string => {
  const src = readFileSync(join(app, file), 'utf8');
  const at = src.indexOf(from), end = src.indexOf(to, at + 1);
  assert.ok(at > 0 && end > at, `${from.trim()} is in ${file}`);
  return src.slice(at, end);
};

test('882: the real corpse clearing, then the real revive: the body is in the world again', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'clearedrevive-'));
  try {
    writeFileSync(join(dir, 'clear.inc'), cut('mwworld/cellstore.cpp', '    static void clearCorpse(', '    void CellStore::rest('));
    writeFileSync(join(dir, 'world.inc'), cut('mwworld/worldimp.cpp', '    void World::deleteObject(', '    MWWorld::Ptr World::moveObject('));
    writeFileSync(join(dir, 'revive.inc'), cut('mwmp/luabindings.cpp', '        bool reviveBody(', '        // OT3-826: mp.resurrect(obj, { fresh = true })'));
    const exe = join(dir, 't');
    const cc = spawnSync('g++', ['-std=c++20', '-O1', '-Wall', '-I', dir, hostTest, '-o', exe], { encoding: 'utf8', maxBuffer: 1 << 20 });
    assert.equal(cc.status, 0, `does not compile: ${String(cc.stderr).split('\n').filter((l) => l.includes('error')).slice(0, 5).join('\n')}`);
    const out = (() => { try { return execFileSync(exe, [], { encoding: 'utf8' }); } catch (e) { return String((e as { stdout?: unknown }).stdout ?? ''); } })();
    assert.deepEqual(out.split('\n').filter((l) => l.startsWith('FAIL')), []);
    srcMatch(out, /0 failure\(s\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('882: mp.resurrect reads "deleted" when it is asked, not only when it runs (a teleport is count 0 too)', engine, () => {
  const src = cut('mwmp/luabindings.cpp', 'api["resurrect"] = ', '"MPResurrect"');
  srcMatch(src, /const bool cleared = !target\.isEmpty\(\) && target\.mRef->isDeleted\(\);/);
  srcMatch(src, /const bool wasDead = reviveBody\(target, cleared\);/);
});
