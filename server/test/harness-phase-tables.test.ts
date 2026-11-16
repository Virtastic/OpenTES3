// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-535 decision 12: harness sweeps and the formal gate run with the phase tables on.
// ci/jenkins/run-harness.sh defaults HARNESS_PHASE_TABLES=auto when play/mwdata/Morrowind.esm
// exists; an explicit value (a directory, or off/0/none/"" to drop them) wins. The default block
// is cut out of the script and run with bash in a scratch dir, so the test needs no docker.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(import.meta.dirname, '..', '..', 'ci', 'jenkins', 'run-harness.sh');
const opts = existsSync(SCRIPT) ? {} : { skip: 'ci/ is not part of the server image' };

function block(): string {
  const text = readFileSync(SCRIPT, 'utf8');
  const start = text.indexOf('if [ -z "${HARNESS_PHASE_TABLES+set}" ]');
  const end = text.indexOf('echo "==> phase tables:', start);
  assert.ok(start >= 0 && end > start, 'run-harness.sh has the phase-table default block');
  // Print what the docker run would pass (`-e HARNESS_PHASE_TABLES` only when non-empty).
  return `${text.slice(start, end)}\nprintf '%s' "\${HARNESS_PHASE_TABLES:-}"\n`;
}

function run(retail: boolean, value?: string): string {
  const dir = tmpDir('omw-harness-tables-');
  try {
    mkdirSync(join(dir, 'play', 'mwdata'), { recursive: true });
    if (retail) writeFileSync(join(dir, 'play', 'mwdata', 'Morrowind.esm'), 'x');
    const env: Record<string, string> = { PATH: process.env.PATH ?? '/usr/bin:/bin' };
    if (value !== undefined) env.HARNESS_PHASE_TABLES = value;
    return execFileSync('bash', ['-euo', 'pipefail', '-c', block()], { cwd: dir, env, encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('phase tables default on with retail data, off without, explicit values win', opts, () => {
  assert.equal(run(true), 'auto');
  assert.equal(run(false), '');
  assert.equal(run(true, 'off'), '');
  assert.equal(run(true, '0'), '');
  assert.equal(run(true, ''), '');
  assert.equal(run(true, '/tmp/tables'), '/tmp/tables');
  assert.equal(run(false, 'auto'), 'auto');
});
