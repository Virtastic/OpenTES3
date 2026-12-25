// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// run-harness.sh expands SCENARIOS itself (to deal the list out to its lanes). It took every id as a
// prefix, so SCENARIOS="s98" also ran s987, s988 and s989 (2026-12-22: five ids ran seven scenarios),
// while mp-harness.mjs reads a bare id as that scenario only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = new URL('../../ci/jenkins/run-harness.sh', import.meta.url);
const opts = existsSync(script) ? {} : { skip: 'ci/ is not part of the server image' };

function pick(scenarios: string): string[] {
  const src = readFileSync(script, 'utf8');
  const from = src.indexOf('ALL=()\n'), to = src.indexOf('mapfile -t ALL', from);
  assert.ok(from > 0 && to > from, 'the selection block is found');
  const dir = mkdtempSync(join(tmpdir(), 'harness-ids-'));
  try {
    const at = join(dir, 'wasm-build', 'mp-scenarios');
    mkdirSync(at, { recursive: true });
    for (const f of ['s98-joindiag', 's987-contract', 's988-vista', 's9-old']) writeFileSync(join(at, `${f}.mjs`), '// a scenario\n');
    writeFileSync(join(at, 's170-fresh.mjs'), 'export const standalone = true;\n');
    return execFileSync('bash', ['-c', `${src.slice(from, to)}\nprintf '%s\\n' "\${ALL[@]}"`],
      { cwd: dir, env: { PATH: process.env.PATH ?? '', SCENARIOS: scenarios }, encoding: 'utf8' }).split('\n').filter(Boolean).sort();
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('SCENARIOS: a bare id is that scenario only', opts, () => {
  assert.deepEqual(pick('s98'), ['s98-joindiag']);
  assert.deepEqual(pick('s98 s9'), ['s9-old', 's98-joindiag']);
});
test('SCENARIOS: an id with a dash is a prefix, and empty is every scenario that is not standalone', opts, () => {
  assert.deepEqual(pick('s988-v'), ['s988-vista']);
  assert.deepEqual(pick(''), ['s9-old', 's98-joindiag', 's987-contract', 's988-vista']);
});
