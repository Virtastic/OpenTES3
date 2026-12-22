// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1292 and 1293: WHO MAKES A REST IMPOSSIBLE. A friend's summoned bear beside you did (its Fight is
// 90 and it follows somebody else), and an enemy that came while the Rest window was open did not: the original asks
// once, before the window opens, because its world stands still behind it.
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
const hostTest = join(root, 'wasm-build', 'restgate-hosttest', 'test.cpp');
const here = existsSync(join(app, 'mwgui', 'waitdialog.cpp')) && existsSync(hostTest);
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = here && hasGxx ? {} : { skip: here ? 'no host g++' : 'openmw/ is not part of the server image' };

const cut = (file: string, from: string, to: string): string => {
  const src = readFileSync(join(app, file), 'utf8');
  const at = src.indexOf(from), end = src.indexOf(to, at + 1);
  assert.ok(at > 0 && end > at, `${from.trim()} is in ${file}`);
  return src.slice(at, end);
};

test('1292, 1293: the real enemy list and the real check of the Rest button', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'restgate-'));
  try {
    writeFileSync(join(dir, 'enemies.inc'), cut('mwmechanics/actors.cpp', '    static bool servesAnotherPlayer(', '    void Actors::write('));
    writeFileSync(join(dir, 'window.inc'), cut('mwgui/waitdialog.cpp', '    bool WaitDialog::enemyCameSince()', '    void WaitDialog::startWaiting('));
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

test('1293: the button asks before anything of the rest has begun (no autosave, no fade, no hour)', host, () => {
  srcMatch(cut('mwgui/waitdialog.cpp', '    void WaitDialog::startWaiting(', '    void WaitDialog::onCancelButtonClicked('),
    /^    void WaitDialog::startWaiting\(int hoursToWait\)\n    \{\n        if \(enemyCameSince\(\)\)\n            return;\n/);
});
