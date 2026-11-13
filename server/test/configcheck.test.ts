// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-304: the config profile checker (src/configcheck.ts, tools/check-config.ts). Each rule is
// driven by a small fixture overlay on a config that is otherwise clean for the playtest, loaded
// through the real loader exactly as the tool loads it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkText, isMainModule } from '../tools/check-config';
import { PHASE_TABLE_FILES } from '../src/core/content-table';
import { logProfileCheck, summarise, type Finding, type Profile } from '../src/configcheck';
import { TABLES_SCHEMA_GENERATOR } from '../src/core/tables';
import { loadConfig } from '../src/config';

const tables = mkdtempSync(join(tmpdir(), 'omw-cc-tables-'));
for (const f of PHASE_TABLE_FILES) writeFileSync(join(tables, f), JSON.stringify({ x: 'y'.repeat(100) }));
writeFileSync(join(tables, 'content-table.json'), JSON.stringify({ items: ['a'] }));
writeFileSync(join(tables, 'tables-stamp.json'), JSON.stringify({ schema: TABLES_SCHEMA_GENERATOR, tool: 't', builtAt: 'x', encoding: 'win1252',
  content: [{ name: 'Morrowind.esm', size: 1, sha256: '' }, { name: 'Tribunal.esm', size: 1, sha256: '' }] }));

// Placeholder values only (documentation ranges, example domains).
const CLEAN = `
[server]
maxPlayers = 30
[engine]
pin = "0123456789ab"
enforce = "refuse"
[limits]
trustedProxies = ["172.18.0.0/16"]
probationHours = 0
[admin]
allowFrom = ["203.0.113.7"]
[metrics]
enabled = true
token = "0123456789abcdef0123456789abcdef"
[locker]
publicBase = "https://play.example.org"
[notifications]
webhookUrl = "https://hooks.example.org/x"
[auth]
requireSso = true
[auth.google]
enabled = true
clientId = "placeholder"
clientSecret = "placeholder"
redirectUri = "https://play.example.org/auth/google/callback"
`;

/** Overlay `extra` onto CLEAN: a later [section] header re-opening a table is a TOML error, so
 *  the overlay replaces whole lines by key where it repeats one. */
function cfgText(extra: Record<string, Record<string, string>>): string {
  let text = CLEAN;
  for (const [section, keys] of Object.entries(extra)) {
    for (const [k, v] of Object.entries(keys)) {
      const header = `[${section}]\n`;
      const re = new RegExp(`(\\[${section.replace('.', '\\.')}\\]\\n(?:(?!\\[).*\\n)*?)${k} = .*\\n`);
      if (re.test(text)) text = text.replace(re, `$1${k} = ${v}\n`);
      else if (text.includes(header)) text = text.replace(header, `${header}${k} = ${v}\n`);
      else text += `\n${header}${k} = ${v}\n`;
    }
  }
  return text;
}

function run(extra: Record<string, Record<string, string>> = {}, profile: Profile = 'playtest', phase: string | null = tables, env: Record<string, string> = {}) {
  return checkText(cfgText(extra), { profile, phaseTablesDir: phase ?? undefined, env });
}
const sev = (fs: Finding[], rule: string): string[] => fs.filter((f) => f.rule === rule).map((f) => f.severity);

test('the clean playtest fixture has no ERROR or WARN except registration', () => {
  const r = run();
  const bad = r.findings.filter((f) => f.severity === 'ERROR' || (f.severity === 'WARN' && f.rule !== 'login.registration'));
  assert.deepEqual(bad, []);
  assert.equal(r.code, 0);
});

test('harness auth and [limits] harness are ERRORs', () => {
  assert.deepEqual(sev(run({ login: { allowHarnessAuth: 'true' } }).findings, 'harness.auth'), ['ERROR']);
  const r = run({ limits: { harness: 'true' } });
  assert.deepEqual(sev(r.findings, 'harness.limits'), ['ERROR']);
  assert.equal(r.code, 1);
});

test('refuseTestBuilds off is an ERROR', () => {
  assert.deepEqual(sev(run({ engine: { refuseTestBuilds: 'false' } }).findings, 'engine.test_builds'), ['ERROR']);
});

test('engine pin empty and enforce not refuse are WARNs', () => {
  assert.deepEqual(sev(run({ engine: { pin: '""' } }).findings, 'engine.pin'), ['WARN']);
  assert.deepEqual(sev(run({ engine: { enforce: '"warn"' } }).findings, 'engine.enforce'), ['WARN']);
  assert.deepEqual(sev(run().findings, 'engine.enforce'), ['OK']);
});

test('trustedProxies empty is an ERROR for the playtest and a WARN for production; it says how to verify from the log', () => {
  const f = run({ limits: { trustedProxies: '[]' } }).findings.find((x) => x.rule === 'proxy.trusted')!;
  assert.equal(f.severity, 'ERROR');
  assert.match(f.fix!, /conn\.open/);
  assert.deepEqual(sev(run({ limits: { trustedProxies: '[]' } }, 'production').findings, 'proxy.trusted'), ['WARN']);
});

test('cdnClientIpHeader without cdnRanges is an ERROR (boot refuses it too)', () => {
  const r = run({ limits: { cdnClientIpHeader: '"cf-connecting-ip"' } });
  assert.deepEqual(sev(r.findings, 'proxy.invalid'), ['ERROR']);
  assert.match(r.findings.find((x) => x.rule === 'proxy.invalid')!.reason, /needs \[limits\]\.cdnRanges/);
  assert.deepEqual(sev(run({ limits: { cdnClientIpHeader: '"cf-connecting-ip"', cdnRanges: '["198.51.100.0/24"]' } }).findings, 'proxy.invalid'), []);
});

test('registration open is a WARN for a playtest, INFO for production; password beside SSO is a WARN', () => {
  assert.deepEqual(sev(run().findings, 'login.registration'), ['WARN']);
  assert.deepEqual(sev(run({}, 'production').findings, 'login.registration'), ['INFO']);
  assert.deepEqual(sev(run({ auth: { requireSso: 'false' } }).findings, 'auth.password'), ['WARN']);
  assert.deepEqual(sev(run().findings, 'auth.password'), []);
});

test('no SSO provider: nobody can sign in (ERROR)', () => {
  assert.deepEqual(sev(run({ 'auth.google': { enabled: 'false' }, auth: { requireSso: 'false' } }).findings, 'auth.providers'), ['ERROR']);
});

test('metrics enabled without a token is an ERROR', () => {
  assert.deepEqual(sev(run({ metrics: { token: '""' } }).findings, 'metrics.token'), ['ERROR']);
});

test('admin: empty allowFrom WARN; a dashboard token with no allow list ERROR', () => {
  assert.deepEqual(sev(run({ admin: { allowFrom: '[]' } }).findings, 'admin.allow'), ['WARN']);
  assert.deepEqual(sev(run({ admin: { allowFrom: '[]', dashboardToken: '"x"' } }).findings, 'admin.token_open'), ['ERROR']);
  assert.deepEqual(sev(run({ admin: { allowFrom: '["10.0.0.0/8"]' } }).findings, 'admin.allow_private'), ['WARN']);
});

test('publicBase / returnUrl / redirectUri not https: ERROR for production, WARN for a playtest', () => {
  assert.deepEqual(sev(run({ locker: { publicBase: '"http://play.example.org"' } }, 'production').findings, 'locker.public_base'), ['ERROR']);
  assert.deepEqual(sev(run({ locker: { publicBase: '"http://play.example.org"' } }).findings, 'locker.public_base'), ['WARN']);
  assert.deepEqual(sev(run({ locker: { publicBase: '""' } }, 'production').findings, 'locker.public_base'), ['ERROR']);
  assert.deepEqual(sev(run({ auth: { returnUrl: '"http://play.example.org/"' } }, 'production').findings, 'auth.return'), ['ERROR']);
  assert.deepEqual(sev(run({ 'auth.google': { redirectUri: '"http://play.example.org/auth/google/callback"' } }, 'production').findings, 'auth.redirect'), ['ERROR']);
});

test('probationHours > 0 is INFO for a playtest and says what testers experience', () => {
  const f = run({ limits: { probationHours: '24' } }).findings.find((x) => x.rule === 'limits.probation')!;
  assert.equal(f.severity, 'INFO');
  assert.match(f.reason, /cannot hand each other items/);
});

test('scriptClasses on, questEffectCheck enforce, killEffectCheck enforce: WARN', () => {
  assert.deepEqual(sev(run({ sharing: { scriptClasses: 'true' } }).findings, 'sharing.script_classes'), ['WARN']);
  assert.deepEqual(sev(run({ sharing: { questEffectCheck: '"enforce"' } }).findings, 'sharing.quest_effect'), ['WARN']);
  assert.deepEqual(sev(run({ sharing: { killEffectCheck: '"enforce"' } }).findings, 'sharing.kill_effect'), ['WARN']);
});

test('exitAfterUnsimulatedSec = 0 is INFO; an alert slower than the exit is a WARN', () => {
  assert.deepEqual(sev(run({ simPeer: { exitAfterUnsimulatedSec: '0' } }).findings, 'simpeer.exit'), ['INFO']);
  assert.deepEqual(sev(run({ simPeer: { alertAfterRecoveringSec: '4000' } }).findings, 'simpeer.alert_order'), ['WARN']);
});

test('notifications configured without the two outage events: WARN', () => {
  const r = run({ notifications: { events: '["server.crash"]' } });
  const f = r.findings.find((x) => x.rule === 'notify.outage')!;
  assert.equal(f.severity, 'WARN');
  assert.match(f.reason, /sim\.outage_alert and sim\.outage_recovered/);
});

test('maxPlayers far above the soak-tested number: WARN', () => {
  assert.deepEqual(sev(run({ server: { maxPlayers: '256' } }).findings, 'server.capacity'), ['WARN']);
});

test('phase tables missing or empty: ERROR; not visible: INFO', () => {
  const empty = mkdtempSync(join(tmpdir(), 'omw-cc-empty-'));
  assert.deepEqual(sev(run({}, 'playtest', empty).findings, 'phase.tables'), ['ERROR']);
  const thin = mkdtempSync(join(tmpdir(), 'omw-cc-thin-'));
  for (const f of PHASE_TABLE_FILES) writeFileSync(join(thin, f), '{}');
  assert.deepEqual(sev(run({}, 'playtest', thin).findings, 'phase.tables'), ['ERROR']);
  assert.deepEqual(sev(run({}, 'playtest', null).findings, 'phase.tables'), ['INFO']);
});

test('unknown keys and loader-ignored keys surface as WARN, once each', () => {
  const r = run({ limits: { noSuchKeyForTheChecker: '"observe"' }, login: { inviteCode: '"x"' } });
  const unknown = r.findings.filter((f) => f.rule === 'config.unknown').map((f) => f.key);
  assert.deepEqual(unknown, ['[limits] noSuchKeyForTheChecker']);
  assert.ok(r.findings.some((f) => f.rule === 'config.ignored' && f.severity === 'WARN' && /invite/.test(f.reason + (f.fix ?? ''))));
});

test('a test-only environment switch is reported', () => {
  assert.deepEqual(sev(run({}, 'playtest', tables, { OMW_ALLOW_TEST_BUILDS: '1' }).findings, 'env.test_switch'), ['WARN']);
});

test('a file the loader refuses exits 2 with the loader message', () => {
  const r = checkText('[engine]\nenforce = "nope"\n', { profile: 'playtest', env: {} });
  assert.equal(r.code, 2);
  assert.match(r.text, /server would not boot/);
});

test('the report never prints a secret value', () => {
  const r = run({ admin: { dashboardToken: '"s3cr3t-dashboard-value-xyz-123456"' } });
  assert.doesNotMatch(r.text, /s3cr3t|0123456789abcdef0123456789abcdef|hooks\.example/);
});

test('the boot summary is one line with rule ids and no values', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omw-cc-boot-'));
  writeFileSync(join(dir, 'config.toml'), cfgText({ metrics: { token: '""' } }));
  const cfg = loadConfig(dir);
  const lines: { level: string; event: string; fields: Record<string, unknown> }[] = [];
  logProfileCheck(cfg, (level, event, fields) => lines.push({ level, event, fields }), tables);
  assert.equal(lines.length, 1);
  assert.equal(lines[0]!.event, 'config.profile_check');
  assert.equal(lines[0]!.level, 'warn');
  assert.ok((lines[0]!.fields['errors'] as string[]).includes('metrics.token'));
  assert.deepEqual(summarise([], 'playtest')['errors'], []);
});

test('the tool is bundled by esbuild.mjs and recognises only its own name', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'esbuild.mjs'), 'utf8');
  assert.ok(src.includes("'check-config'"));
  const self = '/app/dist/tools/check-config.mjs';
  assert.equal(isMainModule(pathToFileURL(self).href, self), true);
  const other = '/app/dist/tools/repair-fact-keys.mjs';
  assert.equal(isMainModule(pathToFileURL(other).href, other), false);
  assert.ok(existsSync(join(import.meta.dirname, '..', 'tools', 'check-config.ts')));
});

test('a placeholder left from the example is an ERROR', () => {
  const r = run({ engine: { pin: '"<ENGINE_HASH>"' } });
  assert.ok(r.findings.some((f) => f.rule === 'config.placeholder' && f.key === '[engine] pin' && f.severity === 'ERROR'));
});

test('OT3-456/457: content-table.json and the tables stamp are checked next to the phase tables', () => {
  const sevOf = (dir: string, rule: string, list?: string[]) =>
    sev(checkText(cfgText({}), { profile: 'playtest', phaseTablesDir: dir, contentList: list, env: {} }).findings, rule);
  assert.deepEqual(sevOf(tables, 'content.table'), ['OK']);
  assert.deepEqual(sevOf(tables, 'phase.stamp'), ['OK']);
  assert.deepEqual(sevOf(tables, 'phase.stamp', ['Morrowind.esm', 'Tribunal.esm']), ['OK']);
  assert.deepEqual(sevOf(tables, 'phase.stamp', ['Morrowind.esm', 'Tribunal.esm', 'Mod.esp']), ['ERROR']);
  assert.deepEqual(sevOf(tables, 'phase.stamp', ['Tribunal.esm', 'Morrowind.esm']), ['ERROR']);
  const bare = mkdtempSync(join(tmpdir(), 'omw-cc-bare-'));
  for (const f of PHASE_TABLE_FILES) writeFileSync(join(bare, f), JSON.stringify({ x: 'y'.repeat(100) }));
  assert.deepEqual(sevOf(bare, 'content.table'), ['ERROR']);
  assert.deepEqual(sevOf(bare, 'phase.stamp'), ['ERROR']);
});
