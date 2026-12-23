// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// ci/jenkins/run-harness.sh forwards scenario knobs into the harness container by prefix. s1280's
// DRAWUP_* were left out, so every draw-up A/B ran its defaults (OT3-1065 pass 62). The prefix
// forward loop is cut out of the script and run with bash, so the test needs no docker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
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

test('the forward reaches the OMW_* knobs scenarios read (OMW_PERF_REBASELINE, OT3-1065 pass 123)', opts, () => {
  const keys = ['OMW_PERF_REBASELINE', 'OMW_ALLOW_SKIP', 'OMW_HARNESS_WINDOW', 'OMW_CHAT_BUDGET_MS',
    'OMW_STEP_TIMEOUT_MS', 'OMW_S171_SPOT', 'OMW_S1313_SWINGS', 'S90_QUERY'];
  const got = forwarded(Object.fromEntries(keys.map((k) => [k, '1'])));
  for (const k of keys) assert.ok(got.includes(k), `${k} is forwarded`);
});

test('host OMW_SIM_PEER_BIN / OMW_FRESH_DATA / other OMW_* stay behind (container paths)', opts, () => {
  const got = forwarded({ OMW_SIM_PEER_BIN: '/host/bin', OMW_FRESH_DATA: '/host/d', OMW_WEBGPU: '1' });
  assert.deepEqual(got, []);
});

// OT3-1604: s90's S90_QUERY measures a variant, so a run with it must never write the baseline.
const S90 = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', 's90-perf-budget.mjs');
test('s90 takes S90_QUERY and never writes the baseline with it', existsSync(S90) ? {} : { skip: 'no wasm-build/' }, () => {
  const src = readFileSync(S90, 'utf8');
  srcMatch(src, /process\.env\.S90_QUERY/);
  srcMatch(src, /launchClient\('perf', '[^']*' \+ s90Query\)/);
  srcMatch(src, /if \(!s90Query && \(!hadBaseline \|\| process\.env\.OMW_PERF_REBASELINE\)\)/);
});

// OT3-2245: the server log of a passed run was thrown away, so the orders of real pages (world.script_order) were never seen.
const HARNESS = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-harness.mjs');
test('HARNESS_KEEP_SERVER_LOG reaches the harness, which then keeps the log of a passed run too', existsSync(HARNESS) ? opts : { skip: 'no wasm-build/' }, () => {
  const sh = readFileSync(SCRIPT, 'utf8');
  const start = sh.indexOf('for v in HARNESS_SHADERLOG'), end = sh.indexOf('done', start);
  const out = execFileSync('bash', ['-c', `PASS_ENV=""\n${sh.slice(start, end + 4)}\nprintf '%s' "$PASS_ENV"\n`], { env: { PATH: process.env.PATH ?? '', HARNESS_KEEP_SERVER_LOG: '1' }, encoding: 'utf8' });
  assert.equal(out.trim(), '-e HARNESS_KEEP_SERVER_LOG');
  const src = readFileSync(HARNESS, 'utf8');
  srcMatch(src, /if \(!err && process\.env\.HARNESS_KEEP_SERVER_LOG === '1'\) keepServerLog\(\);/);
  srcMatch(src, /if \(err\) \{[\s\S]{0,1500}\n    keepServerLog\(\);/);
});
