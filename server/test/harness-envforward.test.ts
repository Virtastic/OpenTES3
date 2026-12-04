// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// ci/jenkins/run-harness.sh forwards scenario knobs into the harness container by prefix. s1280's
// DRAWUP_* were left out, so every draw-up A/B ran its defaults (OT3-1065 pass 62). The prefix
// forward loop is cut out of the script and run with bash, so the test needs no docker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SCRIPT = join(import.meta.dirname, '..', '..', 'ci', 'jenkins', 'run-harness.sh');
const opts = existsSync(SCRIPT) ? {} : { skip: 'ci/ is not part of the server image' };

function forwarded(env: Record<string, string>): string[] {
  const text = readFileSync(SCRIPT, 'utf8');
  const start = text.indexOf('for v in $(compgen -e');
  const end = text.indexOf('done', start);
  assert.ok(start >= 0 && end > start, 'run-harness.sh has the prefix forward loop');
  const loop = `PASS_ENV=""\n${text.slice(start, end + 4)}\nprintf '%s' "$PASS_ENV"\n`;
  const out = execFileSync('bash', ['-c', loop], { env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8' });
  return out.split(' -e ').map((s) => s.trim()).filter(Boolean);
}

test('the prefix forward reaches DRAWUP_*, MEASURE_*, PLAYTEST_*, S<id>_* and PERF_MACHINE', opts, () => {
  const keys = ['DRAWUP_PLACES', 'DRAWUP_HOURS', 'DRAWUP_KEEP', 'DRAWUP_QUERY', 'DRAWUP_VD',
    'MEASURE_AB_QUERY', 'MEASURE_LOOK_TICKETS', 'PLAYTEST_ON', 'S1281_NPC', 'PERF_MACHINE'];
  const got = forwarded(Object.fromEntries(keys.map((k) => [k, '1'])));
  for (const k of keys) assert.ok(got.includes(k), `${k} is forwarded`);
});

test('the prefix forward leaves unrelated host variables behind', opts, () => {
  const got = forwarded({ DRAWUPX: '1', HOME_SECRET: 'x', SOMETHING_ELSE: '1' });
  assert.deepEqual(got, []);
});
