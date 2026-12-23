// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-535 decision 12: harness sweeps and the formal gate run with the phase tables on.
// ci/jenkins/run-harness.sh defaults HARNESS_PHASE_TABLES=auto when play/mwdata/Morrowind.esm
// exists; an explicit value (a directory, or off/0/none/"" to drop them) wins. The default block
// is cut out of the script and run with bash in a scratch dir, so the test needs no docker.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  // OT3-759: s50 boots the demo and imports duel() from a retail helper; its declaration wins.
  assert.equal(bootsRetail(join(SCENARIOS, 's50-combat.mjs')), false, 's50 boots the example suite (it says so)');
  const dir = tmpDir('omw-scenario-content-');
  try {
    writeFileSync(join(dir, '_boot.mjs'), "export const BOOT = { retail: true, joinTimeoutMs: 1 };\n");
    writeFileSync(join(dir, '_mid.mjs'), "export { BOOT } from './_boot.mjs';\n");
    writeFileSync(join(dir, 's1-via-helper.mjs'), "import { BOOT } from './_mid.mjs';\nexport default async () => BOOT;\n");
    writeFileSync(join(dir, 's2-demo.mjs'), "// retail: false here, no retail boot\nimport x from './s2-demo.mjs';\nexport default async (ctx) => ctx.launchClient('a', '', { retail: false });\n");
    assert.equal(bootsRetail(join(dir, 's1-via-helper.mjs')), true, 'retail through a helper two imports away');
    assert.equal(bootsRetail(join(dir, 's2-demo.mjs')), false, 'a demo scenario (and its self-import ends)');
    assert.equal(bootsRetail(join(dir, 'missing.mjs')), false);
    writeFileSync(join(dir, 's3-demo-uses-helper.mjs'), "import { BOOT } from './_mid.mjs';\nexport const retailWorld = false;\nexport default async () => BOOT;\n");
    writeFileSync(join(dir, '_says.mjs'), "export const retailWorld = false;\nexport const BOOT = { retail: true };\n");
    writeFileSync(join(dir, 's4-helper-says.mjs'), "import { BOOT } from './_says.mjs';\nexport default async () => BOOT;\n");
    assert.equal(bootsRetail(join(dir, 's3-demo-uses-helper.mjs')), false, "a scenario's own retailWorld = false wins over a retail helper");
    assert.equal(bootsRetail(join(dir, 's4-helper-says.mjs')), true, "a helper's declaration is not the scenario's");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// OT3-684: a scenario that spawns its own gateway (s170, s241 through the image's entrypoint;
// every _gateway.mjs scenario through dist/gateway.mjs) used process.env alone, so the worlds
// that gateway spawned had no OMW_PHASE_TABLES and ran with module 18 off
// (content_table.phase_tables_missing). The harness puts the tables its own world got on
// ctx.phaseTablesEnv; every such spawn must pass it on.
test('every scenario-spawned gateway gets the harness world\'s phase tables', copts, () => {
  const harness = readFileSync(join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-harness.mjs'), 'utf8');
  srcMatch(harness, /phaseTablesEnv: server\.phaseTables \? \{ OMW_PHASE_TABLES: server\.phaseTables \} : \{\}/);
  srcMatch(harness, /phaseTables: extraEnv\.OMW_PHASE_TABLES/);
  const spawners: string[] = [];
  for (const f of readdirSync(SCENARIOS).filter((n) => n.endsWith('.mjs'))) {
    const text = readFileSync(join(SCENARIOS, f), 'utf8');
    // Each spawn( call whose argument list names the gateway or the image entrypoint.
    for (const m of text.matchAll(/spawn\(([\s\S]*?)\n\s*\}\);/g)) {
      const args = m[1] ?? '';
      if (!/gateway\.mjs'|docker-entrypoint\.sh'/.test(args)) continue;
      spawners.push(f);
      srcMatch(args, /env: \{ \.\.\.process\.env, \.\.\.\(ctx\.phaseTablesEnv \?\? \{\}\)/, `${f}: its gateway spawn passes ctx.phaseTablesEnv`);
    }
  }
  for (const f of ['_gateway.mjs', 's170-fresh-install.mjs', 's241-new-player-to-friend.mjs']) {
    assert.ok(spawners.includes(f), `${f} spawns a gateway (the scan found it)`);
  }
});

test('the "no client applied a class table" guard asks only where a player joined, not for the sim peer or a single-player page', opts, async () => {
  const { anyoneJoined } = await import(CONTENT) as { anyoneJoined(log: string): boolean };
  const line = (name: string, system: boolean) => JSON.stringify({ ts: 'x', level: 'info', event: 'player.join_world', id: 1, name, system });
  assert.equal(anyoneJoined(`${line('simpeer-world', true)}\n${JSON.stringify({ event: 'other', system: false })}`), false);
  assert.equal(anyoneJoined(`${line('simpeer-world', true)}\n${line('a-1', false)}\n`), true);
  assert.match(readFileSync(join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-harness.mjs'), 'utf8'), /includes\('scriptClasses'\) && anyoneJoined\(server\.logTail\(400_000\)\)\) \{/);
});
