// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-677: test temp dirs clean themselves up (tmpdirs.ts). A small test file is run in a child
// process with a private TMPDIR, and what that child left behind is counted after it has exited:
// nothing, whether its tests passed or failed; everything with OMW_KEEP_TEST_DIRS=1.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, '..');
const FIXTURE = join(HERE, 'fixtures', 'tmpdirs-child.ts');
const OURS = /^(openmw-mp-test-|omw-tmpdirs-)/;

function child(extra: Record<string, string>): { status: number | null; out: string; made: string[]; live: string[]; left: string[]; priv: string } {
  const priv = tmpDir('omw-tmpdirs-priv-'); // the child's whole temp dir (removed with this process)
  const report = join(tmpDir('omw-tmpdirs-report-'), 'made.json');
  const env: Record<string, string | undefined> = { ...process.env, TMPDIR: priv, OMW_TMPDIRS_REPORT: report, ...extra };
  delete env['NODE_TEST_CONTEXT']; // the child is its own test run, not a subtest of this one
  if (!('OMW_KEEP_TEST_DIRS' in extra)) delete env['OMW_KEEP_TEST_DIRS'];
  const r = spawnSync(process.execPath, ['--import', 'tsx', FIXTURE], { cwd: SERVER, env, encoding: 'utf8', timeout: 240_000 });
  const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.slice(-4000);
  assert.ok(existsSync(report), `the child wrote no report (status ${r.status}, signal ${r.signal}):\n${out}`);
  const { made, live } = JSON.parse(readFileSync(report, 'utf8')) as { made: string[]; live: string[] };
  return { status: r.status, out, made, live, left: readdirSync(priv).filter((n) => OURS.test(n)), priv };
}

test('OT3-677 a test file leaves no temp dir behind when its process exits', () => {
  const c = child({ OMW_TMPDIRS_MODE: 'clean' });
  assert.equal(c.status, 0, `the child's own tests failed:\n${c.out}`);
  assert.equal(c.made.length, 4, 'the child made its four directories');
  assert.ok(c.made.some((d) => /openmw-mp-test-/.test(d)), 'one of them is a tmpDataDir');
  for (const d of c.made) assert.ok(d.startsWith(c.priv), `made outside the private temp dir: ${d}`);
  assert.deepEqual(c.left, [], 'directories survived the child');
  for (const d of c.made) assert.equal(existsSync(d), false, `${d} survived the child`);
});

test('OT3-677 a failing test file leaves none either', () => {
  const c = child({ OMW_TMPDIRS_MODE: 'fail' });
  assert.equal(c.status, 1, `the child was meant to fail one test:\n${c.out}`);
  assert.equal(c.made.length, 4);
  assert.deepEqual(c.left, [], 'directories survived a failing child');
});

test('OT3-677 OMW_KEEP_TEST_DIRS=1 keeps every directory', () => {
  const c = child({ OMW_TMPDIRS_MODE: 'clean', OMW_KEEP_TEST_DIRS: '1' });
  assert.equal(c.status, 0, `the child's own tests failed:\n${c.out}`);
  assert.equal(c.left.length, 4, `kept ${c.left.join(', ')}`);
  for (const d of c.made) assert.ok(existsSync(d), `${d} was removed although kept`);
});
