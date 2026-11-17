// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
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

// The run-level tables are the RETAIL tables: a scenario whose clients boot the `?nomw` example
// suite must not get them (the 2026-11-17 sweep: s10, s11, s20, s153, s159 refused every demo
// character's race "human" as unknown content, so no puppet was built).
const CONTENT = join(import.meta.dirname, '..', '..', 'wasm-build', 'scenario-content.mjs');
const SCENARIOS = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios');
const copts = existsSync(CONTENT) && existsSync(SCENARIOS) ? {} : { skip: 'wasm-build/ is not part of the server image' };

test('only scenarios that boot retail get the run-level phase tables', copts, async () => {
  const { bootsRetail } = await import(CONTENT) as { bootsRetail(f: string): boolean };
  for (const f of ['s10-move-puppet.mjs', 's11-visual.mjs', 's20-identity.mjs', 's153-made-item-relog.mjs', 's159-attribute-damage-relog.mjs']) {
    assert.equal(bootsRetail(join(SCENARIOS, f)), false, `${f} boots the example suite`);
  }
  assert.equal(bootsRetail(join(SCENARIOS, 's184-fargoth-lookout.mjs')), true, 's184 boots retail itself');
  const dir = tmpDir('omw-scenario-content-');
  try {
    writeFileSync(join(dir, '_boot.mjs'), "export const BOOT = { retail: true, joinTimeoutMs: 1 };\n");
    writeFileSync(join(dir, '_mid.mjs'), "export { BOOT } from './_boot.mjs';\n");
    writeFileSync(join(dir, 's1-via-helper.mjs'), "import { BOOT } from './_mid.mjs';\nexport default async () => BOOT;\n");
    writeFileSync(join(dir, 's2-demo.mjs'), "// retail: false here, no retail boot\nimport x from './s2-demo.mjs';\nexport default async (ctx) => ctx.launchClient('a', '', { retail: false });\n");
    assert.equal(bootsRetail(join(dir, 's1-via-helper.mjs')), true, 'retail through a helper two imports away');
    assert.equal(bootsRetail(join(dir, 's2-demo.mjs')), false, 'a demo scenario (and its self-import ends)');
    assert.equal(bootsRetail(join(dir, 'missing.mjs')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
