// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-327: deploy/config.production.example.toml (the release overlay; deploy-compose.sh checks
// with --config-profile production by default) loads through the real loader, states only keys
// the loader reads, is refused only for its placeholders, and once filled passes the production
// profile with no ERROR and no WARN. Skips where deploy/ is absent (the peer image build).
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkText } from '../tools/check-config';
import { PHASE_TABLE_FILES } from '../src/core/content-table';
import { TABLES_SCHEMA_GENERATOR } from '../src/core/tables';

const FILE = join(import.meta.dirname, '..', '..', 'deploy', 'config.production.example.toml');
const skip = existsSync(FILE) ? false : 'deploy/config.production.example.toml is not in this tree';
const RAW = skip ? '' : readFileSync(FILE, 'utf8');
const FILL: Record<string, string> = {
  PUBLIC_HOST: 'play.example.org', PUBLIC_ORIGIN: 'https://play.example.org', DOCKER_SUBNET_CIDR: '172.18.0.0/16',
  ENGINE_HASH: '0123456789ab', OPERATOR_IP: '203.0.113.7', WEBHOOK_URL: 'https://hooks.example.org/x',
  GOOGLE_CLIENT_ID: 'example-google-client', DISCORD_CLIENT_ID: 'example-discord-client', APPEAL_CONTACT: 'appeals@example.org',
};
const filled = (): string => RAW.split('\n')
  .map((l) => (l.trimStart().startsWith('#') ? l : l.replace(/<([A-Z][A-Z0-9_]*)>/g, (m, n: string) => FILL[n] ?? m))).join('\n');

const tables = tmpDir('omw-prod-tables-');
for (const f of PHASE_TABLE_FILES) writeFileSync(join(tables, f), JSON.stringify({ x: 'y'.repeat(100) }));
writeFileSync(join(tables, 'content-table.json'), JSON.stringify({ items: ['a'] }));
writeFileSync(join(tables, 'door-links.json'), JSON.stringify({ links: { balmora: ['balmora, guild of mages'] } }));
writeFileSync(join(tables, 'cell-water.json'), JSON.stringify({ water: { 'vivec, arena pit': 0 } }));
writeFileSync(join(tables, 'weather-regions.json'), JSON.stringify({ regions: { 'ascadian isles region': [40, 30] }, cells: { '1,-5': 'ascadian isles region' } }));
writeFileSync(join(tables, 'tables-stamp.json'), JSON.stringify({ schema: TABLES_SCHEMA_GENERATOR, tool: 't', builtAt: 'x', encoding: 'win1252',
  content: [{ name: 'Morrowind.esm', size: 1, sha256: '' }, { name: 'Tribunal.esm', size: 1, sha256: '' }, { name: 'Bloodmoon.esm', size: 1, sha256: '' }] }));
test.after(() => rmSync(tables, { recursive: true, force: true }));

const ENV = { OMW_OIDC_GOOGLE_SECRET: 'not-a-secret', OMW_OIDC_DISCORD_SECRET: 'not-a-secret' };
function check(toml: string) {
  const before = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
  Object.assign(process.env, ENV);
  try { return checkText(toml, { profile: 'production', phaseTablesDir: tables, env: {} }); } finally {
    for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

test('the production example as committed is refused for its placeholders only', { skip }, () => {
  const r = check(RAW);
  assert.equal(r.code, 1);
  // <PUBLIC_ORIGIN> is not https, so the production URL rules refuse it too; <DOCKER_SUBNET_CIDR> is not a CIDR.
  const fromPlaceholders = ['config.placeholder', 'proxy.invalid', 'auth.redirect', 'locker.public_base'];
  assert.ok(r.findings.some((f) => f.rule === 'config.placeholder'));
  assert.deepEqual(r.findings.filter((f) => f.severity === 'ERROR' && !fromPlaceholders.includes(f.rule)).map((f) => f.rule), []);
});

test('the production example filled in passes the production profile: no ERROR, no WARN, no unknown key', { skip }, () => {
  const r = check(filled());
  assert.equal(r.code, 0, r.text);
  assert.deepEqual(r.findings.filter((f) => f.severity === 'ERROR' || f.severity === 'WARN').map((f) => `${f.rule} ${f.key}`), []);
});

test('the release decisions it sets (OT3-535)', { skip }, () => {
  const r = check(filled());
  const sevOf = (rule: string) => r.findings.filter((f) => f.rule === rule).map((f) => f.severity);
  assert.deepEqual(sevOf('social.summon'), ['OK']);          // summonFriend off
  assert.deepEqual(sevOf('social.inspect'), []);             // not "all"
  assert.deepEqual(sevOf('gateway.layers'), []);             // layers off
  assert.deepEqual(sevOf('simpeer.cluster'), []);            // cluster off
  assert.deepEqual(sevOf('simpeer.admit'), ['OK']);          // the admission valve on (decision 9)
  srcMatch(RAW, /^maxPlayers = 30$/m);                    // decision 9
  srcMatch(RAW, /^admitHeldCellsPerPeer = 72$/m);
  srcMatch(RAW, /^admitMinSimReal = 0\.9$/m);
  assert.deepEqual(sevOf('limits.probation'), ['OK']);       // 24 h on an open server
  assert.deepEqual(sevOf('product.changed'), []);            // every product key at its shipping value
  // Only the two movement checks are relaxed (to observe), nothing moved to enforce or off.
  assert.deepEqual(r.findings.filter((f) => f.rule === 'checks.mode').map((f) => `${f.severity} ${f.key}`).sort(),
    ['INFO [limits] positionClaimCheck', 'INFO [limits] sameCellJump']);
});
