// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-713 (rename phase 2): the operator variables are OPENTES3_<NAME>; the old OMW_<NAME> keeps
// working, because the live compose sets OMW_ENGINE_PIN and an unread pin unpins the engine.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { ALIASED_ENV, envAliasReport, envValue } from '../src/envnames';
import { resolveTablesDir } from '../src/core/tables';
import { checkConfig } from '../src/configcheck';
import { loadConfig } from '../src/config';
import { tmpDir } from './tmpdirs';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

test('envValue: new name, old name, both, blank, neither', () => {
  assert.equal(envValue('ENGINE_PIN', { OPENTES3_ENGINE_PIN: 'aaa' }), 'aaa');
  assert.equal(envValue('ENGINE_PIN', { OMW_ENGINE_PIN: 'bbb' }), 'bbb', 'the old name still works');
  assert.equal(envValue('ENGINE_PIN', { OPENTES3_ENGINE_PIN: 'aaa', OMW_ENGINE_PIN: 'bbb' }), 'aaa', 'the new name wins');
  assert.equal(envValue('ENGINE_PIN', { OPENTES3_ENGINE_PIN: '', OMW_ENGINE_PIN: 'bbb' }), 'bbb', 'blank new falls through');
  assert.equal(envValue('ENGINE_PIN', { OPENTES3_ENGINE_PIN: '  ', OMW_ENGINE_PIN: '' }), undefined, 'blank both = unset');
  assert.equal(envValue('ENGINE_PIN', {}), undefined);
});

test('every aliased name resolves under each spelling', () => {
  for (const n of ALIASED_ENV) {
    assert.equal(envValue(n, { [`OMW_${n}`]: 'old' }), 'old', `OMW_${n}`);
    assert.equal(envValue(n, { [`OPENTES3_${n}`]: 'new', [`OMW_${n}`]: 'old' }), 'new', `OPENTES3_${n}`);
  }
});

test('test-only switches are NOT aliased (the deploy refuses them by their one name)', () => {
  for (const n of ['ALLOW_TEST_BUILDS', 'ALLOW_HARNESS_AUTH', 'NO_PROBATION', 'DEV_BOTS', 'TRIAGE_DIAG', 'WORLD_ID']) {
    assert.ok(!(ALIASED_ENV as readonly string[]).includes(n), n);
  }
});

test('envAliasReport: old names in use and conflicts, never values', () => {
  const r = envAliasReport({
    OMW_ENGINE_PIN: 'abc', // old only -> old
    OPENTES3_PHASE_TABLES: '/t', OMW_PHASE_TABLES: '/t', // same value -> fine
    OPENTES3_DATA: '/a', OMW_DATA: '/b', // differ -> conflict
    OMW_OIDC_TWITCH_SECRET: 's3cret', // any provider
    OPENTES3_CONFIG_PROFILE: 'playtest', OMW_CONFIG_PROFILE: '', // blank old -> nothing
  });
  assert.deepEqual(r.old, ['OMW_ENGINE_PIN', 'OMW_OIDC_TWITCH_SECRET']);
  assert.deepEqual(r.conflicts, ['DATA']);
  srcNoMatch(JSON.stringify(r), /s3cret|abc/);
});

test('envAliasReport: the image-baked OMW_HEAP_MB / OMW_RUN_AS are neither old names in use nor conflicts', () => {
  // server/Dockerfile.simpeer bakes OMW_HEAP_MB=512 and OMW_RUN_AS=app; the operator overrides with the new name.
  const r = envAliasReport({ OMW_HEAP_MB: '512', OMW_RUN_AS: 'app', OPENTES3_HEAP_MB: '2048' });
  assert.deepEqual(r, { old: [], conflicts: [] });
});

test('resolveTablesDir reads both spellings, the new one first', () => {
  assert.equal(resolveTablesDir('/shared', { OMW_PHASE_TABLES: '/old' }, '/app'), '/old');
  assert.equal(resolveTablesDir('/shared', { OPENTES3_PHASE_TABLES: '/new', OMW_PHASE_TABLES: '/old' }, '/app'), '/new');
  assert.equal(resolveTablesDir('/shared', { OPENTES3_PHASE_TABLES: '' }, '/app'), join('/app', 'phase-tables'));
});

/** loadConfig reads process.env; set the names for one call and put everything back. */
function withEnv<T>(env: Record<string, string>, fn: () => T): T {
  const keys = new Set([...Object.keys(env), ...ALIASED_ENV.flatMap((n) => [`OMW_${n}`, `OPENTES3_${n}`])]);
  const saved = new Map([...keys].map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, env);
  try { return fn(); } finally {
    for (const [k, v] of saved) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

/** A data dir holding a minimal config.toml (loadConfig takes the directory). */
function cfgFile(): string {
  const dir = tmpDir('envnames-');
  writeFileSync(join(dir, 'config.toml'), '[server]\npassword = "x"\n');
  return dir;
}

test('[engine] pin: OMW_ENGINE_PIN (the live compose) and OPENTES3_ENGINE_PIN both pin', () => {
  const p = cfgFile();
  assert.equal(withEnv({ OMW_ENGINE_PIN: 'aaaaaaaaaaaa' }, () => loadConfig(p).engine.pin), 'aaaaaaaaaaaa');
  assert.equal(withEnv({ OPENTES3_ENGINE_PIN: 'bbbbbbbbbbbb' }, () => loadConfig(p).engine.pin), 'bbbbbbbbbbbb');
  assert.equal(withEnv({ OPENTES3_ENGINE_PIN: 'bbbbbbbbbbbb', OMW_ENGINE_PIN: 'aaaaaaaaaaaa' }, () => loadConfig(p).engine.pin), 'bbbbbbbbbbbb');
  assert.equal(withEnv({ OPENTES3_ENGINE_PIN: '', OMW_ENGINE_PIN: 'aaaaaaaaaaaa' }, () => loadConfig(p).engine.pin), 'aaaaaaaaaaaa', 'the compose ${X:-} blank');
  assert.equal(withEnv({}, () => loadConfig(p).engine.pin), '');
});

test('checkConfig: a name set twice to different values is an ERROR; an old name is INFO', () => {
  const p = cfgFile();
  const cfg = withEnv({}, () => loadConfig(p));
  const f1 = checkConfig(cfg, { profile: 'production', env: { OPENTES3_ENGINE_PIN: 'pinvalue111', OMW_ENGINE_PIN: 'pinvalue222' } });
  const c = f1.find((f) => f.rule === 'env.alias_conflict');
  assert.equal(c?.severity, 'ERROR');
  srcMatch(c!.reason, /OPENTES3_ENGINE_PIN and OMW_ENGINE_PIN/);
  srcNoMatch(JSON.stringify(f1), /pinvalue/, 'no values in any finding');
  const f2 = checkConfig(cfg, { profile: 'production', env: { OMW_ENGINE_PIN: 'b' } });
  assert.equal(f2.find((f) => f.rule === 'env.alias_conflict'), undefined);
  assert.equal(f2.find((f) => f.rule === 'env.alias_old')?.severity, 'INFO');
  const f3 = checkConfig(cfg, { profile: 'production', env: { OPENTES3_ENGINE_PIN: 'b' } });
  assert.equal(f3.find((f) => f.rule.startsWith('env.alias')), undefined, 'the new names alone: nothing to say');
});
