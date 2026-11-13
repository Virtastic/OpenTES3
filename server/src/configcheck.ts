// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-304: IS THIS CONFIG SAFE FOR WHAT IT IS ABOUT TO BE USED FOR?
//
// About twenty keys were added in two days, each with a default chosen on its own. This reads a
// config the REAL loader produced (src/config.ts loadConfig; no parsing of its own) and says, per
// rule, what is dangerous or inconsistent for a profile:
//   playtest   - invited human testers on a public URL (PLAYTEST.md, docs/PLAYTEST-OPS.md)
//   production - an open public server
// Used twice: tools/check-config.ts (an operator, before a deploy; deploy-compose.sh
// --config-path) and server boot (one config.profile_check line; boot behaviour is unchanged).
// Every rule names the code that reads the key, so a finding can be checked by reading.

import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Config } from './config';
import { PHASE_TABLE_FILES } from './core/content-table';
import { checkSchema, checkStamp, describeProblem, readStamp } from './core/tables';
import { isPrivateAddress, validateProxyTrust } from './net/http';
import { lockerPublicBase } from './data/fsstorage';

export type Severity = 'ERROR' | 'WARN' | 'INFO' | 'OK';
export type Profile = 'playtest' | 'production';
export const PROFILES: readonly Profile[] = ['playtest', 'production'];

export interface Finding {
  /** Stable rule id (tests and the boot summary key on it). */
  rule: string;
  /** The config key(s) concerned, "[section] key". */
  key: string;
  severity: Severity;
  reason: string;
  fix?: string;
}

export interface CheckOptions {
  profile: Profile;
  /** The phase tables directory the server would read (server.ts: OMW_PHASE_TABLES, else
   *  ./phase-tables). Undefined = the checker cannot see it (INFO). */
  phaseTablesDir?: string;
  /** OT3-457: the content list the world will load (names, load order), compared with the tables' stamp. */
  contentList?: string[];
  /** config.ignored_* lines the loader logged while loading this config (tools capture them). */
  ignored?: { event: string; fix?: string; keys?: string[] }[];
  /** The environment the config was loaded under (loadConfig reads a few OMW_* switches). */
  env?: Record<string, string | undefined>;
  /** The port the gateway serves on (only to say what lockerPublicBase falls back to). */
  httpPort?: number;
}

/** The soak that IS measured (server/README.md "Measured capacity"): 24 protocol-level bots, no
 *  sim peer. Nothing with the peer in the loop has been measured on an idle machine yet. */
export const SOAK_TESTED_PLAYERS = 24;

/** Environment switches config.ts honours that weaken production checks (same list as
 *  deploy/deploy-compose.sh TEST_ONLY_ENV). */
const TEST_ONLY_ENV = ['OMW_ALLOW_TEST_BUILDS', 'OMW_ALLOW_HARNESS_AUTH', 'OMW_NO_PROBATION', 'OMW_DEV_BOTS', 'OMW_TRIAGE_DIAG'];

export function checkConfig(cfg: Config, o: CheckOptions): Finding[] {
  const out: Finding[] = [];
  const pt = o.profile === 'playtest';
  const add = (rule: string, key: string, severity: Severity, reason: string, fix?: string): void => {
    out.push({ rule, key, severity, reason, ...(fix ? { fix } : {}) });
  };
  const env = o.env ?? {};

  // ---- environment the loader read (config.ts loadConfig) ----------------------------------
  const envSet = TEST_ONLY_ENV.filter((v) => (env[v] ?? '') !== '' && env[v] !== '0');
  if (envSet.length) add('env.test_switch', '(environment)', 'WARN',
    `${envSet.join(', ')} set in the environment this config was loaded under; config.ts applies them over the file, so this report describes that environment, not the file alone`,
    'unset them, or check from a clean shell; deploy-compose.sh separately refuses them in the compose config');

  // ---- deploy/config.playtest.example.toml placeholders left in -----------------------------
  for (const path of placeholders(cfg)) add('config.placeholder', path.replace(/^([^.]+)\.(.+)$/, '[$1] $2'), 'ERROR',
    'still holds a <PLACEHOLDER> from the example', 'fill in the real value (never commit it)');

  // ---- harness / test affordances -------------------------------------------------------------
  if (cfg.login.allowHarnessAuth) add('harness.auth', '[login] allowHarnessAuth', 'ERROR',
    'a FIXED, publicly known password signs anyone in as any name (auth/routes.ts:325, config.ts harnessAuthExposure); it also lets TEST_HOOKS builds in (net/connection.ts refuseTestBuilds)',
    'allowHarnessAuth = false');
  else add('harness.auth', '[login] allowHarnessAuth', 'OK', 'off');
  if (cfg.limits.harness) add('harness.limits', '[limits] harness', 'ERROR',
    'harness world: relaxes the combat and skill-rate checks (core/combat.ts, core/playerstate.ts), turns on triage diagnostics (server.ts setTriageDiagnostics) and admits test builds',
    'harness = false');
  else add('harness.limits', '[limits] harness', 'OK', 'off');
  if (cfg.dev.bots > 0) add('dev.bots', '[dev] bots', 'ERROR',
    `${cfg.dev.bots} fake players hold real roster, friend and party rows (config.ts [dev])`, 'bots = 0 (and unset OMW_DEV_BOTS)');
  if (cfg.phases.soakVariantsPerCell > 0) add('phases.soak', '[phases] soakVariantsPerCell', 'ERROR',
    'synthetic per-character facts for the OT3-209 soak; test only', 'soakVariantsPerCell = 0');

  // ---- engine ---------------------------------------------------------------------------------
  if (!cfg.engine.refuseTestBuilds) add('engine.test_builds', '[engine] refuseTestBuilds', 'ERROR',
    'a TEST_HOOKS=1 client (give items, set levels/quest stages, run MWScript from the page) is admitted and its state stored as normal play (net/connection.ts:1733)',
    'refuseTestBuilds = true');
  else add('engine.test_builds', '[engine] refuseTestBuilds', 'OK', 'test builds refused');
  if (cfg.engine.pin === '') add('engine.pin', '[engine] pin', 'WARN',
    'empty: the FIRST client to connect defines the canonical engine build (core/manifest.ts EngineGate)',
    'pin = "<ENGINE_HASH>" (the 12-hex build in the engine image: /srv/engine-version.txt), or OMW_ENGINE_PIN');
  else add('engine.pin', '[engine] pin', 'OK', `pinned to ${cfg.engine.pin}`);
  if (cfg.engine.enforce !== 'refuse') add('engine.enforce', '[engine] enforce', 'WARN',
    `"${cfg.engine.enforce}": a client on another build is ${cfg.engine.enforce === 'off' ? 'not checked at all' : 'only logged (engine.hash_mismatch)'} (core/manifest.ts)`,
    'enforce = "refuse" together with a pin (a wrong pin then refuses EVERY player: check it against the served engine)');
  else if (cfg.engine.pin === '') add('engine.enforce', '[engine] enforce', 'WARN',
    '"refuse" with no pin: the first arrival is the standard, so on an empty server a foreign build becomes it', 'set [engine] pin');
  else add('engine.enforce', '[engine] enforce', 'OK', 'refuse, pinned');

  // ---- client address through the proxy chain (net/http.ts) ----------------------------------
  try {
    validateProxyTrust(cfg.limits);
    // The playtest runs behind the CDN and two Caddies (deploy/edge/README.md), so an empty list
    // is always wrong there: an ERROR. A production server may face clients directly: a WARN.
    if (cfg.limits.trustedProxies.length === 0) add('proxy.trusted', '[limits] trustedProxies', pt ? 'ERROR' : 'WARN',
      'empty: only the directly connected private peer is trusted (net/http.ts). Behind CDN -> edge Caddy -> engine Caddy -> gateway the last X-Forwarded-For entry is the EDGE container, so every player shares one address: loginPerMinPerIp (5/min) and maxConnsPerIp become server-wide. The checker cannot see the chain',
      'trustedProxies = ["<DOCKER_SUBNET_CIDR>"] (the network the two Caddies share; docker network inspect). Verify after the deploy: two different clients\' conn.open / auth.* log lines must show two different public addresses, never a private one (deploy/edge/README.md)');
    else add('proxy.trusted', '[limits] trustedProxies', 'OK', `${cfg.limits.trustedProxies.length} hop range(s); verify in the log that conn.open shows players' public addresses`);
    if (cfg.limits.cdnClientIpHeader.trim() !== '') add('proxy.cdn', '[limits] cdnClientIpHeader', 'INFO',
      `"${cfg.limits.cdnClientIpHeader}" honoured only when the walk ends inside cdnRanges (${cfg.limits.cdnRanges.length} ranges); refresh cdnRanges when the CDN publishes new ones`);
  } catch (err) {
    add('proxy.invalid', '[limits] trustedProxies / cdnClientIpHeader / cdnRanges', 'ERROR',
      `${(err as Error).message}: the server refuses to boot with this (net/http.ts configureProxyTrust)`,
      'fix the entry; a CDN header always needs the CDN\'s ranges');
  }
  const privateAllow = cfg.admin.allowFrom.filter((a) => isPrivateAddress(a.split('/')[0]!.trim()));
  if (privateAllow.length) add('admin.allow_private', '[admin] allowFrom', 'WARN',
    `lists private address(es) ${privateAllow.join(', ')}: if the proxy walk stops at a proxy (trustedProxies wrong), every player arrives from a private address and passes`,
    'list the operators\' public addresses only');

  // ---- sign-in --------------------------------------------------------------------------------
  const providers = (['google', 'discord'] as const).filter((p) => cfg.auth[p].enabled);
  if (providers.length && cfg.auth.allowPasswordLogin) add('auth.password', '[auth] allowPasswordLogin / requireSso', 'WARN',
    'password sign-in stays on beside SSO; it is honoured only for loopback, the sim peer and harness auth (auth/routes.ts:325), so on a public server it is a sign-in path nobody should use (gateway/frontdoor.ts:331 warns the same)',
    'requireSso = true (forces allowPasswordLogin off; the sim peer still authenticates by [server] password)');
  if (cfg.login.allowRegistration) add('login.registration', '[login] allowRegistration', pt ? 'WARN' : 'INFO',
    `open: anyone who reaches the URL and has a verified ${providers.length ? providers.join('/') : 'SSO'} account gets an account (auth/routes.ts:218; there is no invite code since OT3-40)${cfg.auth.allowPasswordLogin ? '; password registration likewise reaches only loopback/harness' : ''}`,
    pt ? 'keep it on until every invited tester has signed in once, then set it false on the dashboard (existing accounts keep working)' : undefined);
  else add('login.registration', '[login] allowRegistration', 'INFO', 'closed: only existing accounts sign in; a new tester gets "this server does not accept new accounts"');
  if (!providers.length) add('auth.providers', '[auth.google] / [auth.discord] enabled', 'ERROR',
    'no SSO provider is enabled: password sign-in reaches only loopback and the harness (auth/routes.ts:325), so no tester can sign in',
    'enable [auth.google] and/or [auth.discord] with clientId, redirectUri (secret via OMW_OIDC_<P>_SECRET)');
  for (const p of providers) {
    const uris = cfg.auth[p].redirectUri.split(/\s+/).filter(Boolean);
    for (const uri of uris.length ? uris : ['']) {
      if (uri === '') add('auth.redirect', `[auth.${p}] redirectUri`, 'ERROR', 'empty: the provider refuses the callback', `redirectUri = "<PUBLIC_ORIGIN>/auth/${p}/callback", registered byte for byte`);
      else if (!uri.startsWith('https://')) add('auth.redirect', `[auth.${p}] redirectUri`, o.profile === 'production' ? 'ERROR' : 'WARN', `${uri} is not https: the code leaves through a plaintext redirect`, 'use the https:// public origin');
      else add('auth.redirect', `[auth.${p}] redirectUri`, 'OK', uri);
    }
  }
  if (cfg.auth.returnUrl === '') add('auth.return', '[auth] returnUrl', 'OK', 'empty: derived from the origin the browser used (auth/routes.ts resolveReturn; the recommended setting)');
  else if (!cfg.auth.returnUrl.startsWith('https://')) add('auth.return', '[auth] returnUrl', o.profile === 'production' ? 'ERROR' : 'WARN',
    `${cfg.auth.returnUrl} is not https: the login ticket returns in a fragment over plaintext`, 'empty (derived from the request) or https://<PUBLIC_HOST>/');
  else add('auth.return', '[auth] returnUrl', 'OK', cfg.auth.returnUrl);

  // ---- storage --------------------------------------------------------------------------------
  if (cfg.locker.enabled && cfg.locker.endpoint === '') {
    const base = lockerPublicBase(cfg.setup.domain, o.httpPort ?? 8080, cfg.locker.publicBase);
    if (!base.startsWith('https://')) add('locker.public_base', '[locker] publicBase / [setup] domain', o.profile === 'production' ? 'ERROR' : 'WARN',
      `files on this server's disk are linked as ${base} (data/fsstorage.ts lockerPublicBase): ${/127\.0\.0\.1/.test(base) ? 'a loopback address no player can reach (also the password-reset mail base)' : 'not https'}`,
      'publicBase = "<PUBLIC_ORIGIN>" or [setup] domain = "<PUBLIC_HOST>"');
    else add('locker.public_base', '[locker] publicBase', 'OK', base);
  }

  // ---- admin dashboard (net/admin/auth.ts, net/http.ts gateAdmin) -----------------------------
  const tok = cfg.admin.dashboardToken;
  if (tok !== '' && cfg.admin.allowFrom.length === 0) add('admin.token_open', '[admin] dashboardToken + allowFrom', 'ERROR',
    'a standing moderator bearer (no account, no two-factor; net/admin/auth.ts) is accepted from any address, because allowFrom is empty = everyone (net/http.ts gateAdmin)',
    'dashboardToken = "" unless automation needs it; otherwise set allowFrom to the operators\' addresses');
  else if (tok !== '' && tok.length < 24) add('admin.token_short', '[admin] dashboardToken', 'WARN', `${tok.length} characters: guessable`, 'openssl rand -base64 32');
  if (cfg.admin.allowFrom.length === 0) add('admin.allow', '[admin] allowFrom', 'WARN',
    '/admin (account password + TOTP login, rate limited per address) answers from every address (net/http.ts:330, gateway/main.ts adminAllowFrom)',
    'allowFrom = ["<OPERATOR_IP>"]; only meaningful once trustedProxies gives real client addresses');
  else add('admin.allow', '[admin] allowFrom', 'OK', `${cfg.admin.allowFrom.length} entr(ies)`);
  if (cfg.admin.allowConsole) add('admin.console', '[admin] allowConsole', 'INFO',
    '/console runs Lua on a player\'s machine: owner-only, every use logged (core/admin.ts) and sent as admin.console if notifications are set');

  // ---- metrics (net/http.ts:478) --------------------------------------------------------------
  if (cfg.metrics.enabled && cfg.metrics.token === '') add('metrics.token', '[metrics] token', 'ERROR',
    'enabled with an empty token: /metrics answers 404 (net/http.ts:478 metricsOn needs both), so the scraper you set up gets nothing',
    'token = "<METRICS_TOKEN>" (openssl rand -hex 24), or enabled = false');
  else if (cfg.metrics.enabled && cfg.metrics.token.length < 16) add('metrics.token', '[metrics] token', 'WARN', 'shorter than 16 characters', 'a long random token');
  else if (cfg.metrics.enabled) add('metrics.token', '[metrics] enabled', 'OK', 'enabled with a token');
  else add('metrics.token', '[metrics] enabled', 'INFO', 'off: no Prometheus scrape (the dashboard reads the same counters directly)');

  // ---- limits ---------------------------------------------------------------------------------
  if (cfg.limits.probationHours > 0) add('limits.probation', '[limits] probationHours', pt ? 'INFO' : 'OK',
    `${cfg.limits.probationHours} h: a new account cannot drop items or put them in shared containers and chats one line per 5 s, no global chat (net/connection.ts:1086, :2281)${pt ? '. For a one-day playtest every tester is on probation the whole session: they cannot hand each other items' : ''}`,
    pt ? 'probationHours = 0 for the playtest if trading between testers is part of the plan' : undefined);
  else add('limits.probation', '[limits] probationHours', pt ? 'OK' : 'WARN', 'no probation', pt ? undefined : 'probationHours = 24 on an open server');
  if (cfg.limits.itemSourceCheck === 'off') add('limits.item_source', '[limits] itemSourceCheck', 'WARN',
    'off: no record of where inventory increases came from (core/itemsource.ts); observe costs nothing visible', 'itemSourceCheck = "observe"');

  // ---- sharing (per-character world) ----------------------------------------------------------
  if (cfg.sharing.scriptClasses) add('sharing.script_classes', '[sharing] scriptClasses', 'WARN',
    'on: the script-class split is not validated for a public playtest (server.ts:914); the audit says OFF', 'scriptClasses = false');
  else add('sharing.script_classes', '[sharing] scriptClasses', 'OK', 'off');
  if (cfg.sharing.questEffectCheck === 'enforce') add('sharing.quest_effect', '[sharing] questEffectCheck', 'WARN',
    'enforce: known false positives refuse honest quest effects (phase/effectcheck.ts)', 'questEffectCheck = "observe"');
  else if (cfg.sharing.questEffectCheck === 'off') add('sharing.quest_effect', '[sharing] questEffectCheck', 'WARN', 'off: nothing is counted', 'questEffectCheck = "observe"');
  if (cfg.sharing.killEffectCheck === 'enforce') add('sharing.kill_effect', '[sharing] killEffectCheck', pt ? 'WARN' : 'INFO',
    'enforce: a co-fighter outside the killer\'s party reads as a bystander and loses the kill\'s journal stage until relog (core/killeffects.ts)',
    pt ? 'killEffectCheck = "observe" and read omwmp_kill_effect_bystander_total after the playtest' : undefined);
  else if (cfg.sharing.killEffectCheck === 'off') add('sharing.kill_effect', '[sharing] killEffectCheck', 'WARN', 'off: bystander kill effects are neither counted nor refused', 'killEffectCheck = "observe"');
  if (!cfg.sharing.peerStoryIsolation && !cfg.sharing.scriptClasses) add('sharing.peer_story', '[sharing] peerStoryIsolation', 'WARN',
    'off with scriptClasses off: a sim-peer write to a story global can outrank a character\'s own (server.ts:917)', 'peerStoryIsolation = true');

  // ---- phase tables (core/content-table.ts:409) -----------------------------------------------
  if (o.phaseTablesDir === undefined) add('phase.tables', 'phase tables (OMW_PHASE_TABLES / ./phase-tables)', 'INFO',
    'not visible to this check; run it inside the peer image (it ships /app/phase-tables) to check them');
  else {
    const missing = PHASE_TABLE_FILES.filter((f) => {
      const p = join(o.phaseTablesDir!, f);
      return !existsSync(p) || statSync(p).size === 0;
    });
    const thin = (['phase-quests.json', 'phase-cells.json'] as const)
      .filter((f) => !missing.includes(f) && statSync(join(o.phaseTablesDir!, f)).size <= 64);
    if (missing.length || thin.length) add('phase.tables', 'phase tables', 'ERROR',
      `${o.phaseTablesDir}: ${[...missing.map((f) => `${f} missing/empty`), ...thin.map((f) => `${f} effectively empty`)].join(', ')}: the per-character world is SILENTLY off (quest effects, locks, story kills stay shared; content_table.phase_tables_missing)`,
      'build the peer with --build-context mwdata=<Data Files> (deploy/build-prod.sh) or mount the tables and set OMW_PHASE_TABLES');
    else add('phase.tables', 'phase tables', 'OK', `${PHASE_TABLE_FILES.length} tables in ${o.phaseTablesDir}`);
    // OT3-456: content-table.json (spell/item/chargen ceilings, cure effects) comes from the same build.
    const ct = join(o.phaseTablesDir, 'content-table.json');
    if (!existsSync(ct) || statSync(ct).size <= 2) add('content.table', 'content-table.json', 'ERROR',
      `${ct} missing: spell, item and chargen ceilings and the cure/repair checks are NOT enforced (content_table.missing); a content-table.json in the shared dir would stand in, and this check cannot see that`,
      'rebuild the peer image with the game data (tools/build-tables.sh), or run tools/gen-content-table.mjs');
    else add('content.table', 'content-table.json', 'OK', 'present');
    // OT3-457: which content list were the tables built for?
    const st = readStamp(o.phaseTablesDir);
    if (st.error || !st.stamp) add('phase.stamp', 'tables-stamp.json', 'ERROR',
      st.error ?? 'missing: nothing says which content list the tables were built for (stale or foreign tables go unnoticed)',
      'rebuild the peer image (tools/build-tables.sh writes tables-stamp.json)');
    else {
      const problems = [...checkSchema(st.stamp), ...(o.contentList ? checkStamp(st.stamp, o.contentList) : [])];
      if (problems.length) add('phase.stamp', 'tables-stamp.json', 'ERROR', problems.map(describeProblem).join('; '),
        'rebuild the peer image for the deployment\'s content list (deploy/build-prod.sh)');
      else add('phase.stamp', 'tables-stamp.json', 'OK', `${st.stamp.content.map((c) => c.name).join(', ')} (built ${st.stamp.builtAt})${o.contentList ? '' : '; pass --content-list to compare with the world\'s list'}`);
    }
  }

  // ---- sim peer recovery (server.ts:2465) -----------------------------------------------------
  const sp = cfg.simPeer;
  if ((sp.exitAfterUnsimulatedSec ?? 3600) === 0) add('simpeer.exit', '[simPeer] exitAfterUnsimulatedSec', 'INFO',
    '0: a world whose peer never comes back is never restarted by itself; someone has to', 'leave 3600 unless you watch it');
  if ((sp.recoverRetryMinSec ?? 60) > (sp.recoverRetryMaxSec ?? 300)) add('simpeer.retry', '[simPeer] recoverRetryMinSec / recoverRetryMaxSec', 'WARN',
    'min above max', 'recoverRetryMinSec <= recoverRetryMaxSec');
  const alertSec = sp.alertAfterRecoveringSec ?? 600, exitSec = sp.exitAfterUnsimulatedSec ?? 3600;
  if (alertSec > 0 && exitSec > 0 && alertSec >= exitSec) add('simpeer.alert_order', '[simPeer] alertAfterRecoveringSec', 'WARN',
    `${alertSec} s >= exitAfterUnsimulatedSec ${exitSec} s: the process restarts before the operator alert fires`, 'alertAfterRecoveringSec below exitAfterUnsimulatedSec');
  if ((sp.outageGraceSec ?? 300) !== 0 && (sp.outageGraceSec ?? 300) < (sp.refuseJoinsAfterSec ?? 120)) add('simpeer.grace_order', '[simPeer] outageGraceSec', 'INFO',
    'players in the world are disconnected before new joiners are refused');
  if (sp.slowRestart) add('simpeer.slow', '[simPeer] slowRestart', 'WARN',
    'on: thresholds are a server-side proxy not checked against this box (core/slowpeer.ts); a false trip restarts the peer under players', 'leave false for the playtest');

  // ---- notifications (server.ts:966, gateway/main.ts:85) ---------------------------------------
  const notifyOn = cfg.notifications.smtpHost !== '' || cfg.notifications.webhookUrl !== '';
  if (notifyOn) {
    const lack = ['sim.outage_alert', 'sim.outage_recovered'].filter((e) => !cfg.notifications.events.includes(e));
    if (lack.length) add('notify.outage', '[notifications] events', 'WARN',
      `configured, but ${lack.join(' and ')} not in events: a sim peer outage never reaches you (a list written before OT3-301 replaces the default)`,
      `add ${lack.map((e) => `"${e}"`).join(', ')} to events`);
    else add('notify.outage', '[notifications] events', 'OK', 'outage alerts included');
    if (alertSec === 0) add('notify.alert_off', '[simPeer] alertAfterRecoveringSec', 'WARN', '0: no sim.outage_alert is ever logged', 'alertAfterRecoveringSec = 600');
  } else add('notify.outage', '[notifications]', 'INFO', 'no smtpHost or webhookUrl: alerts are only in the log and on the dashboard; someone must watch them during the playtest');

  // ---- capacity (config.ts effectiveMaxPlayers) -----------------------------------------------
  const measured = cfg.server.measuredCapacityPerRegion ?? 0;
  if (measured === 0 && cfg.server.maxPlayers > SOAK_TESTED_PLAYERS * 2) add('server.capacity', '[server] maxPlayers', 'WARN',
    `${cfg.server.maxPlayers}, and no capacity is measured with the sim peer (measuredCapacityPerRegion = 0; the soak ran ${SOAK_TESTED_PLAYERS} bots without a peer, server/README.md "Measured capacity")`,
    pt ? 'maxPlayers = <number of invited testers> (30)' : 'measure (OT3-209) and set measuredCapacityPerRegion');
  else add('server.capacity', '[server] maxPlayers', 'OK', `${cfg.server.maxPlayers}${measured ? ` (measured ${measured}/region)` : ''}`);

  // ---- content / rules ------------------------------------------------------------------------
  if (cfg.content.enforce === 'off') add('content.enforce', '[content] enforce', 'WARN', 'off: clients with a different content list join (core ContentGate)', 'enforce = "names"');
  add('rules.downed', '[rules] downed', 'INFO', cfg.rules.downed === true
    ? `on: a player at 0 health lies downed for ${(cfg.rules.bleedOutSec ?? [45, 30, 15]).join('/')} s and can be revived by ${cfg.rules.reviveBy ?? 'anyone'} (core/downed.ts)`
    : 'off: death respawns as before (OT3-174 party Restore Health within 30 s)');

  // ---- keys the loader does not use --------------------------------------------------------
  for (const e of o.ignored ?? []) add('config.ignored', e.keys?.length ? e.keys.join(', ') : e.event, 'WARN', `the loader ignores it (${e.event})`, e.fix);
  for (const path of unknownKeys(cfg)) {
    const [section, key] = path.split('.');
    const covered = (o.ignored ?? []).some((e) => (e.keys ?? []).includes(key ?? '')
      || ((e.fix ?? '').includes(`[${section}]`) && (key === undefined || (e.fix ?? '').includes(key) || (e.fix ?? '').includes(`[${section}] table`))));
    if (!covered) add('config.unknown', key ? `[${section}] ${key}` : `[${section}]`, 'WARN',
      'not a key this build reads: it changes nothing (a typo, or a key from another branch)', 'remove it, or deploy the build that has it');
  }
  return out;
}

/** Config paths whose string value (or an array entry) still contains a <PLACEHOLDER>. */
export function placeholders(cfg: Config): string[] {
  const out: string[] = [];
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'string') { if (/<[A-Z][A-Z0-9_]*>/.test(v)) out.push(path); return; }
    if (Array.isArray(v)) { if (v.some((x) => typeof x === 'string' && /<[A-Z][A-Z0-9_]*>/.test(x))) out.push(path); return; }
    if (v && typeof v === 'object' && !(v instanceof Set)) for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k);
  };
  walk(cfg, '');
  return out;
}

/** "section.key" paths the operator stated (cfg.stated, set by loadConfig) that the validated
 *  Config has no field for. Two levels deep, like statedPaths. */
export function unknownKeys(cfg: Config): string[] {
  const c = cfg as unknown as Record<string, unknown>;
  const out: string[] = [];
  for (const path of [...(cfg.stated ?? [])].sort()) {
    const [section, key] = path.split('.') as [string, string | undefined];
    const body = c[section];
    if (body === undefined) { out.push(path); continue; }
    if (key === undefined) continue;
    if (typeof body !== 'object' || body === null || Array.isArray(body) || !(key in body)) out.push(path);
  }
  return out;
}

export function worst(findings: readonly Finding[]): Severity {
  for (const s of ['ERROR', 'WARN', 'INFO'] as const) if (findings.some((f) => f.severity === s)) return s;
  return 'OK';
}

/** One log line's worth: counts, and the rule ids per severity (no values: tokens never leave). */
export function summarise(findings: readonly Finding[], profile: Profile): Record<string, unknown> {
  const ids = (s: Severity): string[] => [...new Set(findings.filter((f) => f.severity === s).map((f) => f.rule))];
  return {
    profile, errors: ids('ERROR'), warnings: ids('WARN'),
    counts: { error: findings.filter((f) => f.severity === 'ERROR').length, warn: findings.filter((f) => f.severity === 'WARN').length, ok: findings.filter((f) => f.severity === 'OK').length },
    detail: 'node dist/tools/check-config.mjs <config.toml> --profile ' + profile,
  };
}

/** The report the tool prints. */
export function formatReport(findings: readonly Finding[], profile: Profile, source: string): string {
  const order: Record<Severity, number> = { ERROR: 0, WARN: 1, INFO: 2, OK: 3 };
  const lines = [`config check: ${source} (profile ${profile})`, ''];
  for (const f of [...findings].sort((a, b) => order[a.severity] - order[b.severity])) {
    lines.push(`${f.severity.padEnd(5)} ${f.key}: ${f.reason}`);
    if (f.fix && f.severity !== 'OK') lines.push(`      fix: ${f.fix}`);
  }
  const n = (s: Severity): number => findings.filter((f) => f.severity === s).length;
  lines.push('', `${n('ERROR')} error(s), ${n('WARN')} warning(s), ${n('INFO')} info, ${n('OK')} ok`);
  return lines.join('\n');
}

/** Boot: the same rules as one config.profile_check line (server.ts, gateway/main.ts). Never
 *  throws and changes nothing: the boot behaviour is exactly what it was. The profile is
 *  OMW_CONFIG_PROFILE (playtest|production), default production. */
export function logProfileCheck(cfg: Config, log: (level: 'info' | 'warn', event: string, fields: Record<string, unknown>) => void, phaseTablesDir?: string): void {
  try {
    const raw = process.env.OMW_CONFIG_PROFILE ?? '';
    const profile: Profile = (PROFILES as readonly string[]).includes(raw) ? raw as Profile : 'production';
    const findings = checkConfig(cfg, { profile, phaseTablesDir, env: process.env });
    log(worst(findings) === 'ERROR' || worst(findings) === 'WARN' ? 'warn' : 'info', 'config.profile_check', summarise(findings, profile));
  } catch (err) {
    log('warn', 'config.profile_check', { failed: String(err) });
  }
}
