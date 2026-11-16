// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-407: deploy/config.playtest.example.toml still says what was decided for the 2026-11-16
// playtest. The file is loaded through the real loader (src/config.ts loadConfig, merged over
// config.default.toml exactly as at boot) and judged by the real checker (tools/check-config.ts).
// A changed default, a changed example or a key the loader does not read fails here.
//
// The file lives outside server/, so every test skips when it is absent (the peer image runs
// this suite against a copy of server/ alone).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, type Config } from '../src/config';
import { placeholders, unknownKeys } from '../src/configcheck';
import { checkText } from '../tools/check-config';
import { PHASE_TABLE_FILES } from '../src/core/content-table';
import { TABLES_SCHEMA_GENERATOR } from '../src/core/tables';
import { pvp } from '../src/plugins/builtin/pvp';
import type { PluginApi } from '../src/plugins/api';

const FILE = join(import.meta.dirname, '..', '..', 'deploy', 'config.playtest.example.toml');
const skip = existsSync(FILE) ? false : 'deploy/config.playtest.example.toml is not in this tree';
const RAW = skip ? '' : readFileSync(FILE, 'utf8');

// What an operator fills in. Documentation ranges and example domains only.
const FILL: Record<string, string> = {
  PUBLIC_HOST: 'play.example.org',
  PUBLIC_ORIGIN: 'https://play.example.org',
  DOCKER_SUBNET_CIDR: '172.18.0.0/16',
  ENGINE_HASH: '0123456789ab',
  OPERATOR_IP: '203.0.113.7',
  WEBHOOK_URL: 'https://hooks.example.org/x',
  GOOGLE_CLIENT_ID: 'example-google-client',
  DISCORD_CLIENT_ID: 'example-discord-client',
};
/** The example with every placeholder on a live (uncommented) line filled in. */
const filled = (): string => RAW.split('\n')
  .map((line) => (line.trimStart().startsWith('#') ? line : line.replace(/<([A-Z][A-Z0-9_]*)>/g, (m, name: string) => FILL[name] ?? m)))
  .join('\n');

// The provider secrets come from the environment, as the example says. Dummy values.
const ENV = { OMW_OIDC_GOOGLE_SECRET: 'not-a-secret', OMW_OIDC_DISCORD_SECRET: 'not-a-secret' };
function withEnv<T>(fn: () => T): T {
  const before = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
  Object.assign(process.env, ENV);
  try { return fn(); } finally {
    for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

/** loadConfig on `toml` as the data dir's config.toml. The loader's JSON log lines are dropped. */
function load(toml: string): Config {
  const dir = mkdtempSync(join(tmpdir(), 'omw-playtest-profile-'));
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: unknown, ...rest: unknown[]): boolean =>
    typeof chunk === 'string' && chunk.startsWith('{"ts":') ? true : write(chunk as string, ...(rest as []))) as typeof process.stdout.write;
  try {
    writeFileSync(join(dir, 'config.toml'), toml, { mode: 0o600 });
    return withEnv(() => loadConfig(dir));
  } finally {
    process.stdout.write = write;
    rmSync(dir, { recursive: true, force: true });
  }
}

const tables = mkdtempSync(join(tmpdir(), 'omw-playtest-tables-'));
for (const f of PHASE_TABLE_FILES) writeFileSync(join(tables, f), JSON.stringify({ x: 'y'.repeat(100) }));
// OT3-327: the checker also wants the content table and the tables stamp next to the phase tables.
writeFileSync(join(tables, 'content-table.json'), JSON.stringify({ items: ['a'] }));
writeFileSync(join(tables, 'door-links.json'), JSON.stringify({ links: { 'balmora': ['balmora, guild of mages'] }, travel: [] }));
writeFileSync(join(tables, 'cell-water.json'), JSON.stringify({ water: { 'vivec, arena pit': 0 }, arrivals: {} }));
writeFileSync(join(tables, 'weather-regions.json'), JSON.stringify({ regions: { 'ascadian isles region': [40, 30] }, cells: { '1,-5': 'ascadian isles region' } }));
writeFileSync(join(tables, 'tables-stamp.json'), JSON.stringify({ schema: TABLES_SCHEMA_GENERATOR, tool: 't', builtAt: 'x', encoding: 'win1252',
  content: [{ name: 'Morrowind.esm', size: 1, sha256: '' }, { name: 'Tribunal.esm', size: 1, sha256: '' }, { name: 'Bloodmoon.esm', size: 1, sha256: '' }] }));
test.after(() => rmSync(tables, { recursive: true, force: true }));
const check = (toml: string) => withEnv(() => checkText(toml, { profile: 'playtest', phaseTablesDir: tables, env: {} }));

/** Replace one `key = value` line that is not a comment. Fails when the example has no such line. */
function setLine(toml: string, key: string, value: string): string {
  const re = new RegExp(`^${key} = .*$`, 'm');
  assert.match(toml, re, `the example has no live "${key} = " line`);
  return toml.replace(re, `${key} = ${value}`);
}

test('every key the example sets is a key the loader reads', { skip }, () => {
  const cfg = load(filled());
  assert.ok((cfg.stated?.size ?? 0) > 10, 'the loader recorded the keys the example states');
  assert.deepEqual(unknownKeys(cfg), [], 'keys the loader has no field for');
  const r = check(filled());
  assert.deepEqual(r.findings.filter((f) => f.rule === 'config.unknown' || f.rule === 'config.ignored'), []);
  // The detector itself: a misspelt key and an unknown table are both reported.
  const typo = load(filled().replace('probationHours = 0', 'probationHours = 0\nprobationHour = 0') + '\n[nosuchtable]\nx = 1\n');
  assert.deepEqual(unknownKeys(typo), ['limits.probationHour', 'nosuchtable.x']);
});

test('the example as committed: placeholders are the only reason the checker refuses it', { skip }, () => {
  const r = check(RAW);
  assert.equal(r.code, 1, 'an unfilled example must not pass');
  const errors = r.findings.filter((f) => f.severity === 'ERROR');
  assert.ok(errors.some((f) => f.rule === 'config.placeholder'));
  // <DOCKER_SUBNET_CIDR> is not a CIDR, so the proxy rule refuses it as well.
  assert.deepEqual(errors.filter((f) => f.rule !== 'config.placeholder' && f.rule !== 'proxy.invalid'), []);
});

test('the example with its placeholders filled passes the playtest profile', { skip }, () => {
  const text = filled();
  assert.deepEqual(placeholders(load(text)), [], 'FILL covers every placeholder on a live line');
  const r = check(text);
  assert.equal(r.code, 0, r.text);
  // Open registration is the one accepted warning (closed on the dashboard once testers are in).
  assert.deepEqual(r.findings.filter((f) => f.severity === 'ERROR' || (f.severity === 'WARN' && f.rule !== 'login.registration')), [], r.text);
});

test('decided: script classes off', { skip }, () => {
  assert.equal(load(filled()).sharing.scriptClasses, false);
});

test('decided: open PvP off, duels on, no party friendly fire', { skip }, () => {
  const cfg = load(filled());
  assert.equal(cfg.rules.pvp, false);
  assert.equal(cfg.rules.duels, true);
  // Friendly fire has no config key: the pvp plugin decides every player-on-player blow, so it
  // must be loaded, and with this config it must refuse a party member and a stranger alike and
  // allow only an accepted duel.
  assert.ok(cfg.plugins.includes('pvp'), 'the pvp plugin is loaded');
  const api = (consent: 'duel' | 'flag' | 'arena' | undefined, sameParty: boolean): PluginApi => ({
    config: cfg, log: () => {}, pvpConsent: () => consent, partyIdOf: (id: number) => (sameParty ? 7 : id),
    cellOfPlayer: () => '0,0', levelOfPlayer: () => 20,
  }) as unknown as PluginApi;
  const hit = (a: PluginApi) => pvp.onPlayerHit?.(a, { id: 1, name: 'A', rank: 0 }, 2, 'CombatHit');
  for (const consent of [undefined, 'flag', 'arena'] as const) {
    assert.equal(hit(api(consent, true)), false, `party member, consent ${consent}`);
    assert.equal(hit(api(consent, false)), false, `stranger, consent ${consent}`);
  }
  assert.equal(hit(api('duel', true)), true, 'a duel both accepted, inside a party');
  assert.equal(hit(api('duel', false)), true, 'a duel both accepted');
});

test('decided: downed / revive off', { skip }, () => {
  assert.equal(load(filled()).rules.downed, false);
});

test('decided: per-character merchant purse, shared sun, no player collision, adjacent party credit', { skip }, () => {
  const cfg = load(filled());
  assert.equal(cfg.economy.merchantPurse, 'character');
  assert.equal(cfg.rules.restSky, 'shared');
  assert.equal(cfg.rules.playerCollision, 'off');
  assert.equal(cfg.rules.partyCredit, 'adjacent');
});

test('decided: the kill-effect, faction, cure, reach and position-claim checks observe (OT3-421)', { skip }, () => {
  const cfg = load(filled());
  assert.equal(cfg.sharing.killEffectCheck, 'observe');
  assert.equal(cfg.limits.factionCheck, 'observe');
  assert.equal(cfg.limits.cureCheck, 'observe');
  assert.equal(cfg.limits.reachCheck, 'observe');
  assert.equal(cfg.limits.positionClaimCheck, 'observe');
});

test('no check key is in enforce except the ones listed here', { skip }, () => {
  const cfg = load(filled()) as unknown as Record<string, Record<string, unknown>>;
  // [economy] merchantGoldCheck: no decision moved it to observe; it stays at its default.
  const allowedEnforce = ['economy.merchantGoldCheck'];
  const enforcing: string[] = [];
  for (const [section, body] of Object.entries(cfg)) {
    if (body === null || typeof body !== 'object' || Array.isArray(body) || body instanceof Set) continue;
    for (const [key, value] of Object.entries(body)) if (/Check$/.test(key) && value === 'enforce') enforcing.push(`${section}.${key}`);
  }
  assert.deepEqual(enforcing.sort(), allowedEnforce);
});

test('decided: same-cell jump check observes (when this build has the key)', { skip }, () => {
  const limits = load(filled()).limits as unknown as Record<string, unknown>;
  // [limits] sameCellJump arrives with the false-positives branch. Until then the loader has no
  // such key (the example must not state it: the unknown-key test above) and the refusal in
  // net/connection.ts has no switch. Once the key exists, the example must set it to observe.
  if (!('sameCellJump' in limits)) return;
  assert.equal(limits['sameCellJump'], 'observe');
});

test('decided: container seed fallback on, no probation', { skip }, () => {
  const cfg = load(filled());
  assert.equal(cfg.economy.containerSeedFallback, true);
  assert.equal(cfg.limits.probationHours, 0);
});

test('decided: engine pinned and a foreign build refused; an empty pin or "warn" is flagged', { skip }, () => {
  const cfg = load(filled());
  assert.equal(cfg.engine.pin, FILL['ENGINE_HASH']);
  assert.equal(cfg.engine.enforce, 'refuse');
  assert.equal(cfg.engine.refuseTestBuilds, true);
  const sev = (toml: string, rule: string) => check(toml).findings.filter((f) => f.rule === rule).map((f) => f.severity);
  assert.deepEqual(sev(filled(), 'engine.enforce'), ['OK']);
  assert.deepEqual(sev(setLine(filled(), 'pin', '""'), 'engine.pin'), ['WARN']);
  assert.deepEqual(sev(setLine(filled(), 'enforce', '"warn"'), 'engine.enforce'), ['WARN']);
});

test('decided: 30 players, the admission valve on, one peer (OT3-308, OT3-535 decision 9)', { skip }, () => {
  const cfg = load(filled());
  assert.equal(cfg.server.maxPlayers, 30);
  assert.equal(cfg.simPeer.admitHeldCellsPerPeer, 72);
  assert.equal(cfg.simPeer.admitMinSimReal, 0.9);
  assert.equal(cfg.simPeer.cluster?.enabled ?? false, false);
  const sev = (rule: string) => check(filled()).findings.filter((f) => f.rule === rule).map((f) => f.severity);
  assert.deepEqual(sev('simpeer.admit'), ['OK']);
  assert.deepEqual(sev('simpeer.cluster'), []);
});

test('decided: SSO only', { skip }, () => {
  const cfg = load(filled());
  assert.equal(cfg.auth.requireSso, true);
  assert.equal(cfg.auth.allowPasswordLogin, false);
  assert.equal(cfg.login.allowHarnessAuth, false);
  assert.equal(cfg.limits.harness, false);
});

test('decided: trustedProxies is required; the checker refuses the profile when it is empty', { skip }, () => {
  assert.deepEqual(load(filled()).limits.trustedProxies, [FILL['DOCKER_SUBNET_CIDR']]);
  const r = check(setLine(filled(), 'trustedProxies', '[]'));
  assert.equal(r.code, 1, r.text);
  assert.deepEqual(r.findings.filter((f) => f.severity === 'ERROR').map((f) => f.rule), ['proxy.trusted']);
});
