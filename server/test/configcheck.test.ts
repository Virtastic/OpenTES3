// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-304: the config profile checker (src/configcheck.ts, tools/check-config.ts). Each rule is
// driven by a small fixture overlay on a config that is otherwise clean for the playtest, loaded
// through the real loader exactly as the tool loads it.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { checkText, isMainModule } from '../tools/check-config';
import { PHASE_TABLE_FILES } from '../src/core/content-table';
import { checkModes, logProfileCheck, productKeys, summarise, type Finding, type Profile } from '../src/configcheck';
import { TABLES_SCHEMA_GENERATOR } from '../src/core/tables';
import { loadConfig } from '../src/config';

const tables = tmpDir('omw-cc-tables-');
for (const f of PHASE_TABLE_FILES) writeFileSync(join(tables, f), JSON.stringify({ x: 'y'.repeat(100) }));
writeFileSync(join(tables, 'content-table.json'), JSON.stringify({ items: ['a'] }));
writeFileSync(join(tables, 'tables-stamp.json'), JSON.stringify({ schema: TABLES_SCHEMA_GENERATOR, tool: 't', builtAt: 'x', encoding: 'win1252',
  content: [{ name: 'Morrowind.esm', size: 1, sha256: '' }, { name: 'Tribunal.esm', size: 1, sha256: '' }] }));
writeFileSync(join(tables, 'door-links.json'), JSON.stringify({ links: { 'balmora': ['balmora, guild of mages'] }, travel: [] }));
writeFileSync(join(tables, 'cell-water.json'), JSON.stringify({ water: { 'vivec, arena pit': 0 }, arrivals: {} }));
writeFileSync(join(tables, 'weather-regions.json'), JSON.stringify({ regions: { 'ascadian isles region': [40, 30] }, cells: { '1,-5': 'ascadian isles region' } }));

// Placeholder values only (documentation ranges, example domains).
const CLEAN = `
[server]
maxPlayers = 256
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
[simPeer]
admitHeldCellsPerPeer = 72
admitMinSimReal = 0.9
[content]
serveToAll = true
[sharing]
scriptClasses = true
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

test('the clean playtest fixture has no ERROR or WARN', () => {
  const r = run();
  const bad = r.findings.filter((f) => f.severity === 'ERROR' || f.severity === 'WARN');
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
  srcMatch(f.fix!, /conn\.open/);
  assert.deepEqual(sev(run({ limits: { trustedProxies: '[]' } }, 'production').findings, 'proxy.trusted'), ['WARN']);
});

test('cdnClientIpHeader without cdnRanges is an ERROR (boot refuses it too)', () => {
  const r = run({ limits: { cdnClientIpHeader: '"cf-connecting-ip"' } });
  assert.deepEqual(sev(r.findings, 'proxy.invalid'), ['ERROR']);
  srcMatch(r.findings.find((x) => x.rule === 'proxy.invalid')!.reason, /needs \[limits\]\.cdnRanges/);
  assert.deepEqual(sev(run({ limits: { cdnClientIpHeader: '"cf-connecting-ip"', cdnRanges: '["198.51.100.0/24"]' } }).findings, 'proxy.invalid'), []);
});

test('registration open is INFO for both profiles (OT3-1011, the uncapped beta); password beside SSO is a WARN', () => {
  assert.deepEqual(sev(run().findings, 'login.registration'), ['INFO']);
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
  srcMatch(f.reason, /no global chat/);
  srcMatch(f.reason, /may drop and sell \(OT3-1102\)/); // probation no longer contains
});

test('finding 061: scriptClasses off is a WARN (the decided production setting is on), on is OK', () => {
  assert.deepEqual(sev(run({ sharing: { scriptClasses: 'true' } }).findings, 'sharing.script_classes'), ['OK']);
  const off = run({ sharing: { scriptClasses: 'false' } }).findings.find((x) => x.rule === 'sharing.script_classes')!;
  assert.equal(off.severity, 'WARN');
  srcMatch(off.reason, /061/);
});

test('questEffectCheck enforce, killEffectCheck enforce: WARN', () => {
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
  srcMatch(f.reason, /sim\.outage_alert and sim\.outage_recovered/);
});

test('OT3-308: the admission valve off is a WARN; either knob on is OK (release decision 9)', () => {
  assert.deepEqual(sev(run().findings, 'simpeer.admit'), ['OK']);
  assert.deepEqual(sev(run({ simPeer: { admitHeldCellsPerPeer: '0', admitMinSimReal: '0' } }).findings, 'simpeer.admit'), ['WARN']);
  assert.deepEqual(sev(run({ simPeer: { admitHeldCellsPerPeer: '0', admitMinSimReal: '0' } }, 'production').findings, 'simpeer.admit'), ['WARN']);
  assert.deepEqual(sev(run({ simPeer: { admitHeldCellsPerPeer: '0' } }).findings, 'simpeer.admit'), ['OK']);
});

test('maxPlayers: 128 is the decided number; less is said, and so is a full world without the admission valve', () => {
  const cap = (t: Parameters<typeof run>[0], profile?: 'production') => sev(run(t, profile).findings, 'server.capacity');
  assert.deepEqual(cap({ server: { maxPlayers: '128' } }), ['INFO']);
  assert.deepEqual(cap({ server: { maxPlayers: '127' } }), ['WARN']);
  assert.deepEqual(cap({ server: { maxPlayers: '30' } }), ['WARN']);
  assert.deepEqual(cap({ server: { maxPlayers: '30' } }, 'production'), ['WARN']);
  assert.deepEqual(cap({ simPeer: { admitHeldCellsPerPeer: '0', admitMinSimReal: '0' } }), ['WARN']);
});

test('phase tables missing or empty: ERROR; not visible: INFO', () => {
  const empty = tmpDir('omw-cc-empty-');
  assert.deepEqual(sev(run({}, 'playtest', empty).findings, 'phase.tables'), ['ERROR']);
  const thin = tmpDir('omw-cc-thin-');
  for (const f of PHASE_TABLE_FILES) writeFileSync(join(thin, f), '{}');
  assert.deepEqual(sev(run({}, 'playtest', thin).findings, 'phase.tables'), ['ERROR']);
  assert.deepEqual(sev(run({}, 'playtest', null).findings, 'phase.tables'), ['INFO']);
});

test('unknown keys and loader-ignored keys surface as WARN, once each', () => {
  // OT3-700: [login] inviteCode is a real key again, so the loader-ignored example is a dead [sharing] switch.
  const r = run({ limits: { noSuchKeyForTheChecker: '"observe"' }, sharing: { journal: 'true' } });
  const unknown = r.findings.filter((f) => f.rule === 'config.unknown').map((f) => f.key);
  assert.deepEqual(unknown, ['[limits] noSuchKeyForTheChecker']);
  assert.ok(r.findings.some((f) => f.rule === 'config.ignored' && f.severity === 'WARN' && /journal/.test(f.key + f.reason + (f.fix ?? ''))));
});

test('a test-only environment switch is reported', () => {
  assert.deepEqual(sev(run({}, 'playtest', tables, { OMW_ALLOW_TEST_BUILDS: '1' }).findings, 'env.test_switch'), ['WARN']);
});

test('a file the loader refuses exits 2 with the loader message', () => {
  const r = checkText('[engine]\nenforce = "nope"\n', { profile: 'playtest', env: {} });
  assert.equal(r.code, 2);
  srcMatch(r.text, /server would not boot/);
});

test('the report never prints a secret value', () => {
  const r = run({ admin: { dashboardToken: '"s3cr3t-dashboard-value-xyz-123456"' } });
  srcNoMatch(r.text, /s3cr3t|0123456789abcdef0123456789abcdef|hooks\.example/);
});

test('the boot summary is one line with rule ids and no values', () => {
  const dir = tmpDir('omw-cc-boot-');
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
  const bare = tmpDir('omw-cc-bare-');
  for (const f of PHASE_TABLE_FILES) writeFileSync(join(bare, f), JSON.stringify({ x: 'y'.repeat(100) }));
  assert.deepEqual(sevOf(bare, 'content.table'), ['ERROR']);
  assert.deepEqual(sevOf(bare, 'phase.stamp'), ['ERROR']);
});

// ---- OT3-327: keys added or re-defaulted since the 2026-11-09 production build --------------

test('OT3-327: every key config.default.toml states is a known key (none reported unknown)', () => {
  const all = readFileSync(join(import.meta.dirname, '..', 'config.default.toml'), 'utf8');
  const r = checkText(all, { profile: 'production', phaseTablesDir: tables, env: {} });
  assert.deepEqual(r.findings.filter((f) => f.rule === 'config.unknown').map((f) => f.key), []);
});

test('OT3-327: code-only keys and nested tables are known keys', () => {
  const r = run({ limits: { coalesceWrites: 'false', compressMessages: 'false' }, 'gateway.layers': { enabled: 'false', leaseSec: '900' },
    'simPeer.cluster': { enabled: 'false', peers: '4' }, simPeer: { wsUrl: '""' }, presence: { busyRenewSec: '60', afkMin: '15', arrivalCapSec: '20' },
    phases: { requireMatchingTables: 'true' }, content: { dataOrigin: '""' } });
  assert.deepEqual(r.findings.filter((f) => f.rule === 'config.unknown').map((f) => f.key), []);
});

test('OT3-3629: [fx] on is a known key, empty or filled; a wrong name in it is refused and a misspelt key beside it still named', () => {
  const unknown = (fx: Record<string, string>) => run({ fx }).findings.filter((f) => f.rule === 'config.unknown').map((f) => f.key);
  assert.deepEqual(unknown({ off: '[]', on: '[]' }), []);
  assert.deepEqual(unknown({ on: '["dynres"]' }), []);
  assert.deepEqual(unknown({ on: '[]', onn: '["dynres"]' }), ['[fx] onn']);
  const wrong = run({ fx: { on: '["dynress"]' } }).findings.filter((f) => f.severity === 'ERROR');
  assert.ok(wrong.some((f) => /\[fx\]\.on.*got "dynress"/.test(f.reason)), JSON.stringify(wrong.map((f) => f.reason)));
});

// OT3-586: a data origin serves the retail archives with no account gate; nothing flagged it.
test('OT3-586: a non-empty [content] dataOrigin is an ERROR for production and a WARN for a playtest', () => {
  assert.deepEqual(sev(run({ content: { dataOrigin: '"https://data.example.org"' } }, 'production').findings, 'content.data_origin'), ['ERROR']);
  assert.deepEqual(sev(run({ content: { dataOrigin: '"https://data.example.org"' } }, 'playtest').findings, 'content.data_origin'), ['WARN']);
  assert.deepEqual(sev(run({}, 'production').findings, 'content.data_origin'), ['OK']);
  assert.deepEqual(sev(run({ content: { dataOrigin: '""' } }, 'production').findings, 'content.data_origin'), ['OK']);
  // A v1-sized locker quota is reported as cut to the ceiling, not refused.
  assert.deepEqual(sev(run({ locker: { maxBytesPerAccount: '6442450944' } }, 'production').findings, 'locker.quota'), ['INFO']);
  assert.deepEqual(sev(run({}, 'production').findings, 'locker.quota'), []);
});

test('finding 1795: player fights without a duel are a WARN, and off is said', () => {
  for (const p of ['production', 'playtest'] as const) {
    assert.deepEqual(sev(run({}, p).findings, 'rules.pvp'), ['OK'], p);
    assert.deepEqual(sev(run({ rules: { pvp: 'true' } }, p).findings, 'rules.pvp'), ['WARN'], p);
  }
});

test('OT3-327: the checker\'s shipping modes and product values are the loader\'s defaults', () => {
  const cfg = loadConfig(tmpDir('omw-cc-defaults-'));
  for (const c of checkModes(cfg)) assert.equal(c.value, c.ships, c.key);
  for (const d of productKeys(cfg)) assert.deepEqual(d.value, d.ships, d.key);
});

test('OT3-327: a check moved to enforce or off is a WARN; one relaxed to observe is INFO', () => {
  const at = (r: ReturnType<typeof run>, key: string) => r.findings.filter((f) => f.rule === 'checks.mode' && f.key === key).map((f) => f.severity);
  assert.deepEqual(at(run({ limits: { pickpocketCheck: '"enforce"' } }), '[limits] pickpocketCheck'), ['WARN']);
  assert.deepEqual(at(run({ economy: { redeclareCheck: '"off"' } }), '[economy] redeclareCheck'), ['WARN']);
  assert.deepEqual(at(run({ limits: { positionClaimCheck: '"observe"' } }), '[limits] positionClaimCheck'), ['INFO']);
  assert.deepEqual(at(run({ economy: { containTrade: 'false' } }), '[economy] containTrade'), ['WARN']);
  assert.deepEqual(sev(run().findings, 'checks.mode'), ['OK']);
});

test('OT3-327: summon a friend with no fare or no deny list is an ERROR; on at all is a WARN', () => {
  assert.deepEqual(sev(run({ social: { summonFriend: 'true', summonFare: '0' } }).findings, 'social.summon'), ['ERROR']);
  assert.deepEqual(sev(run({ social: { summonFriend: 'true', summonDenyCells: '[]' } }).findings, 'social.summon_deny'), ['ERROR']);
  assert.deepEqual(sev(run({ social: { summonFriend: 'true' } }).findings, 'social.summon'), ['WARN']);
  assert.deepEqual(sev(run().findings, 'social.summon'), ['OK']);
  assert.deepEqual(sev(run({ social: { inspect: '"all"' } }).findings, 'social.inspect'), ['WARN']);
});

test('OT3-327: hubCells with layers off is an ERROR; layers or the peer cluster on is an ERROR for a playtest, a WARN for production', () => {
  assert.deepEqual(sev(run({ 'gateway.layers': { hubCells: '["-3,-2"]' } }).findings, 'gateway.hub_cells'), ['ERROR']);
  assert.deepEqual(sev(run({ 'gateway.layers': { enabled: 'true', hubCells: '["-3,-2"]' } }).findings, 'gateway.hub_cells'), []);
  assert.deepEqual(sev(run({ 'gateway.layers': { enabled: 'true' } }).findings, 'gateway.layers'), ['ERROR']);
  assert.deepEqual(sev(run({ 'gateway.layers': { enabled: 'true' } }, 'production').findings, 'gateway.layers'), ['WARN']);
  assert.deepEqual(sev(run({ 'simPeer.cluster': { enabled: 'true' } }, 'production').findings, 'simpeer.cluster'), ['WARN']);
});

test('OT3-327: remote peers are a WARN; one without a token hash is refused by the loader', () => {
  const hash = 'a'.repeat(64);
  const ok = checkText(cfgText({}) + `\n[[simPeer.remotePeers]]\nkey = "world"\naccount = "remote1"\ntokenSha256 = "${hash}"\n`, { profile: 'production', phaseTablesDir: tables, env: {} });
  assert.deepEqual(sev(ok.findings, 'simpeer.remote'), ['WARN']);
  const bad = checkText(cfgText({}) + '\n[[simPeer.remotePeers]]\nkey = "world"\naccount = "remote1"\n', { profile: 'production', env: {} });
  assert.equal(bad.code, 2);
  assert.deepEqual(sev(run({ simPeer: { wsUrl: '"ws://10.0.0.5:8080/ws"' } }).findings, 'simpeer.ws_url'), ['WARN']);
  assert.deepEqual(sev(run({ simPeer: { wsUrl: '"wss://peer.example.org/ws"' } }).findings, 'simpeer.ws_url'), []);
});

test('OT3-327: no visible-player cap, no quarantine or mismatched tables admitted: WARN; appeal contact empty WARN only for production', () => {
  assert.deepEqual(sev(run({ limits: { maxVisiblePlayers: '0' } }).findings, 'limits.visible'), ['WARN']);
  assert.deepEqual(sev(run({ limits: { peerCrashQuarantine: 'false' } }).findings, 'limits.quarantine'), ['WARN']);
  assert.deepEqual(sev(run({ phases: { requireMatchingTables: 'false' } }).findings, 'phases.matching_tables'), ['WARN']);
  assert.deepEqual(sev(run({}, 'production').findings, 'moderation.appeal'), ['WARN']);
  assert.deepEqual(sev(run({ moderation: { appealContact: '"appeals@example.org"' } }, 'production').findings, 'moderation.appeal'), []);
  assert.deepEqual(sev(run().findings, 'limits.coalesce'), ['INFO']);
});

test('OT3-327: a product key moved off its shipping value is reported (INFO)', () => {
  for (const [rules, want] of [[{}, []], [{ partyFailure: '"killer"' }, ['WARN']], [{ partyFailure: '"killer"', partyTarget: '"needed"' }, []], [{ partyFailure: '"killer"', partyTarget: '"story"' }, []]] as const) {
    assert.deepEqual(sev(run({ rules }).findings, 'rules.party_failure'), want, JSON.stringify(rules)); // finding 2332
  }
  const r = run({ rules: { restSky: '"personal"' }, presence: { plateLevel: '"all"' } });
  assert.deepEqual(r.findings.filter((f) => f.rule === 'product.changed').map((f) => f.key).sort(), ['[presence] plateLevel', '[rules] restSky']);
  assert.deepEqual(sev(run().findings, 'product.changed'), []);
});

test('OT3-327: door-links.json / cell-water.json missing from the tables: WARN', () => {
  const bare = tmpDir('omw-cc-nodw-');
  for (const f of [...PHASE_TABLE_FILES, 'content-table.json', 'tables-stamp.json']) writeFileSync(join(bare, f), readFileSync(join(tables, f)));
  assert.deepEqual(sev(run({}, 'playtest', bare).findings, 'content.door_water'), ['WARN']);
  assert.deepEqual(sev(run().findings, 'content.door_water'), ['OK']);
  assert.deepEqual(sev(run({}, 'playtest', bare).findings, 'content.weather_regions'), ['WARN'], 'OT3-582');
  assert.deepEqual(sev(run().findings, 'content.weather_regions'), ['OK']);
});

// OT3-942: every bake has a new engine hash and no deploy step moves the pin.
test('the pin is judged against the engine being served: refuse + stale = ERROR, warn + stale = WARN, match = OK', () => {
  const served = (extra: Record<string, Record<string, string>>, s?: string) => checkText(cfgText(extra), { profile: 'playtest', phaseTablesDir: tables, env: {}, servedEngine: s });
  const stale = served({}, 'fedcba987654');
  assert.deepEqual(sev(stale.findings, 'engine.pin_served'), ['ERROR']);
  assert.equal(stale.code, 1, 'refuses the deploy: every player would get BAD_ENGINE');
  srcMatch(stale.findings.find((f) => f.rule === 'engine.pin_served')!.fix ?? '', /pin = "fedcba987654"/);
  assert.deepEqual(sev(served({ engine: { enforce: '"warn"' } }, 'fedcba987654').findings, 'engine.pin_served'), ['WARN']);
  assert.deepEqual(sev(served({ engine: { enforce: '"off"' } }, 'fedcba987654').findings, 'engine.pin_served'), ['INFO']);
  assert.deepEqual(sev(served({}, '0123456789AB').findings, 'engine.pin_served'), ['OK'], 'case-insensitive');
  assert.deepEqual(sev(served({}).findings, 'engine.pin_served'), [], 'no served hash: no judgement');
  assert.deepEqual(sev(served({}, 'not-a-hash').findings, 'engine.pin_served'), []);
  assert.deepEqual(sev(served({ engine: { pin: '""' } }, 'fedcba987654').findings, 'engine.pin_served'), [], 'no pin: engine.pin warns already');
});

test('check-config reads the served engine from --served-engine or OPENTES3_SERVED_ENGINE', () => {
  const dir = tmpDir('omw-cc-served-');
  const file = join(dir, 'config.toml');
  writeFileSync(file, cfgText({}));
  const tool = join(import.meta.dirname, '..', 'tools', 'check-config.ts');
  const go = (args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, ['--import', 'tsx', tool, file, '--phase-tables', tables, '--json', ...args],
    { encoding: 'utf8', env: { ...process.env, OPENTES3_SERVED_ENGINE: '', ...env } });
  const rule = (r: ReturnType<typeof go>) => (JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).findings as Finding[]).filter((f) => f.rule === 'engine.pin_served').map((f) => f.severity);
  assert.deepEqual(rule(go(['--served-engine', 'fedcba987654'])), ['ERROR']);
  assert.deepEqual(rule(go([], { OPENTES3_SERVED_ENGINE: '0123456789ab' })), ['OK']);
  // The compose env's pin wins over the file's (config.ts), and the deploy passes it the same way.
  assert.deepEqual(rule(go([], { OPENTES3_SERVED_ENGINE: 'fedcba987654', OPENTES3_ENGINE_PIN: 'fedcba987654' })), ['OK']);
  assert.deepEqual(rule(go([])), []);
});

test('a peerClientScripts override that drops the OT3-900/901 scripts is a WARN', () => {
  const ok = run({ sharing: { scriptClasses: 'false' } }); // the check is for the table off
  assert.deepEqual(sev(ok.findings, 'sharing.peer_client_scripts'), [], 'the default has them');
  const old = run({ sharing: { scriptClasses: 'false', peerClientScripts: '["strong*"]' } });
  assert.deepEqual(sev(old.findings, 'sharing.peer_client_scripts'), ['WARN']);
  srcMatch(old.findings.find((f) => f.rule === 'sharing.peer_client_scripts')!.reason, /dagothdoordetector, endgame, ashvampire/);
  assert.deepEqual(sev(run({ sharing: { scriptClasses: 'false', peerClientScripts: '["Strong*", "DagothDoorDetector", "EndGame", "AshVampire", "DreamerWorkerScript", "mine"]' } }).findings, 'sharing.peer_client_scripts'), []);
  // finding 037: a list written before dreamerworkerscript joined the default is told so.
  const four = run({ sharing: { scriptClasses: 'false', peerClientScripts: '["strong*", "dagothdoordetector", "endgame", "ashvampire"]' } });
  assert.deepEqual(sev(four.findings, 'sharing.peer_client_scripts'), ['WARN']);
  srcMatch(four.findings.find((f) => f.rule === 'sharing.peer_client_scripts')!.reason, /lacks dreamerworkerscript /);
  assert.deepEqual(sev(run({ sharing: { peerClientScripts: '["strong*"]', scriptClasses: 'true' } }).findings, 'sharing.peer_client_scripts'), [], 'ignored with scriptClasses on');
});

// OT3-96: the per-domain callback list is read as auth/oidc.ts reads it (spaces or commas).
test('redirectUri lists are judged per callback, comma- or space-separated, and the path must be the gateway\'s', () => {
  const two = run({ 'auth.google': { redirectUri: '"https://play.example.org/auth/google/callback,https://example.org/auth/google/callback"' } });
  assert.deepEqual(sev(two.findings, 'auth.redirect'), ['OK', 'OK']);
  const plain = run({ 'auth.google': { redirectUri: '"https://play.example.org/auth/google/callback, http://example.org/auth/google/callback"' } }, 'production');
  assert.deepEqual(sev(plain.findings, 'auth.redirect'), ['OK', 'ERROR'], 'the second, plaintext one is caught after a comma');
  const path = run({ 'auth.google': { redirectUri: '"https://play.example.org/auth/discord/callback"' } });
  assert.deepEqual(sev(path.findings, 'auth.redirect'), ['ERROR'], 'another provider\'s path');
  assert.deepEqual(sev(run({ 'auth.google': { redirectUri: '"https://play.example.org/callback"' } }).findings, 'auth.redirect'), ['ERROR']);
});

// OT3-1011: open sign-up without [content] serveToAll sends every new player to the ESM upload: a
// new account is never marked invited, so serveToInvited does not reach it.
test('open sign-up without serveToAll is a WARN; with it, INFO; invite-only or closed is not flagged', () => {
  for (const profile of ['playtest', 'production'] as const) {
    assert.deepEqual(sev(run({ content: { serveToAll: 'false' } }, profile).findings, 'content.serve_all'), ['WARN'], profile);
    const both = run({ content: { serveToAll: 'false', serveToInvited: 'true' } }, profile).findings.find((f) => f.rule === 'content.serve_all')!;
    assert.equal(both.severity, 'WARN', 'serveToInvited alone does not cover open sign-up');
    srcMatch(both.reason, /serveToInvited does not reach it/);
    srcMatch(both.fix!, /serveToAll = true/);
    assert.deepEqual(sev(run({}, profile).findings, 'content.serve_all'), ['INFO'], `${profile}: on`);
    assert.deepEqual(sev(run({ content: { serveToAll: 'false' }, login: { requireInvite: 'true' } }, profile).findings, 'content.serve_all'), [], 'invite-only');
    assert.deepEqual(sev(run({ content: { serveToAll: 'false' }, login: { allowRegistration: 'false' } }, profile).findings, 'content.serve_all'), [], 'closed');
  }
});
