// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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
import { DEFAULT_OWN_LOCAL_SCRIPTS, DEFAULT_PEER_CLIENT_SCRIPTS, FX_EFFECTS, type Config } from './config';
import { LEAST_MBIT_EACH } from './net/sharedline';
import { PHASE_TABLE_FILES } from './core/content-table';
import { checkSchema, checkStamp, describeProblem, readStamp } from './core/tables';
import { isPrivateAddress, validateProxyTrust } from './net/http';
import { lockerPublicBase } from './data/fsstorage';
import { LOCKER_ACCOUNT_MAX_BYTES } from './data/locker';
import { DOOR_LINKS_FILE } from './core/doorlinks';
import { CELL_WATER_FILE } from './core/cellwater';
import { WEATHER_REGIONS_FILE } from './core/regiontable';
import { envAliasReport, envValue } from './envnames';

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
  /** The phase tables directory the server would read (server.ts: OPENTES3_PHASE_TABLES or OMW_PHASE_TABLES, else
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
  /** OT3-638: dashboard owners, and how many of them have no TOTP enrolled. Only a booted
   *  server knows (server.ts reads accounts.db and admin-totp.json); the pre-deploy tool sees
   *  the config file alone and leaves it undefined. */
  adminTotp?: { owners: number; unenrolled: number };
  /** OT3-942: the 12-hex engine build about to be served (the engine image's
   *  /srv/engine-version.txt; deploy-compose.sh passes it). Undefined = not known here. */
  servedEngine?: string;
}

/** The soak that IS measured (server/README.md "Measured capacity"): 24 protocol-level bots, no
 *  sim peer. Nothing with the peer in the loop has been measured on an idle machine yet. */
export const SOAK_TESTED_PLAYERS = 24;
/** The maintainer's player limit for the live world (2026-12-22). */
const DECIDED_PLAYERS = 128;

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
  // OT3-713: the operator variables were renamed OMW_* -> OPENTES3_* (envnames.ts). The old
  // spelling still works; one set under BOTH names with different values is a half-edited host.
  const alias = envAliasReport(env);
  if (alias.conflicts.length) add('env.alias_conflict', '(environment)', 'ERROR',
    `${alias.conflicts.map((n) => `OPENTES3_${n} and OMW_${n}`).join(', ')} are both set, to different values; the OPENTES3_ one wins (envnames.ts)`,
    'keep one spelling: OPENTES3_<NAME> (OMW_<NAME> is the old name, still read)');
  if (alias.old.length) add('env.alias_old', '(environment)', 'INFO',
    `${alias.old.join(', ')} read under the old name (still honoured)`,
    'rename to OPENTES3_<NAME> at the next host edit (docs/RENAME-OPENTES3.md "What was aliased")');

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
    'pin = "<ENGINE_HASH>" (the 12-hex build in the engine image: /srv/engine-version.txt), or OPENTES3_ENGINE_PIN (old name OMW_ENGINE_PIN)');
  else add('engine.pin', '[engine] pin', 'OK', `pinned to ${cfg.engine.pin}`);
  if (cfg.engine.enforce !== 'refuse') add('engine.enforce', '[engine] enforce', 'WARN',
    `"${cfg.engine.enforce}": a client on another build is ${cfg.engine.enforce === 'off' ? 'not checked at all' : 'only logged (engine.hash_mismatch)'} (core/manifest.ts)`,
    'enforce = "refuse" together with a pin (a wrong pin then refuses EVERY player: check it against the served engine)');
  else if (cfg.engine.pin === '') add('engine.enforce', '[engine] enforce', 'WARN',
    '"refuse" with no pin: the first arrival is the standard, so on an empty server a foreign build becomes it', 'set [engine] pin');
  else add('engine.enforce', '[engine] enforce', 'OK', 'refuse, pinned');
  // OT3-942: every bake has a new hash and no deploy step moves the pin, so a pin that was right
  // for the last release is wrong for the next one.
  const served = (o.servedEngine ?? '').trim().toLowerCase();
  if (/^[0-9a-f]{12}$/.test(served) && cfg.engine.pin !== '') {
    const pin = cfg.engine.pin.trim().toLowerCase();
    const fix = `pin = "${served}" in [engine], or OPENTES3_ENGINE_PIN=${served} where the compose env sets it (the env wins)`;
    if (pin === served) add('engine.pin_served', '[engine] pin', 'OK', `matches the engine being served (${served})`);
    else if (cfg.engine.enforce === 'refuse') add('engine.pin_served', '[engine] pin', 'ERROR',
      `pinned to ${pin}, but the engine being served is ${served}: with enforce = "refuse" EVERY player is turned away with BAD_ENGINE (core/manifest.ts EngineGate)`, fix);
    else if (cfg.engine.enforce === 'warn') add('engine.pin_served', '[engine] pin', 'WARN',
      `pinned to ${pin}, but the engine being served is ${served}: every client logs engine.hash_mismatch, so the check tells nothing`, fix);
    else add('engine.pin_served', '[engine] pin', 'INFO', `pinned to ${pin}, the engine being served is ${served} (enforce = "off": not checked)`);
  }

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
  if (cfg.login.allowRegistration && cfg.login.requireInvite) add('login.registration', '[login] allowRegistration / requireInvite', 'INFO',
    `invite-only: a new account needs the server's invite code once (auth/invite.ts, OT3-700); ${cfg.login.inviteCode.trim() !== '' ? 'a code is set (owners read it on the dashboard overview)' : 'no code yet: the server generates one at boot'}`);
  // OT3-1011: open sign-up is the beta's answer (maintainer 2026-11-30: uncapped, no invite),
  // so it is INFO for the playtest profile too; what matters is that it comes with the grant below.
  else if (cfg.login.allowRegistration) add('login.registration', '[login] allowRegistration', 'INFO',
    `open: anyone who reaches the URL and has a verified ${providers.length ? providers.join('/') : 'SSO'} account gets an account (auth/routes.ts, [login] requireInvite is off)${cfg.auth.allowPasswordLogin ? '; password registration likewise reaches only loopback/harness' : ''}`);
  else add('login.registration', '[login] allowRegistration', 'INFO', 'closed: only existing accounts sign in; a new tester gets "this server does not accept new accounts"');
  if (cfg.content.serveToInvited) add('content.serve_invited', '[content] serveToInvited', 'INFO',
    'on: accounts that redeemed the invite code read this server\'s own Data Files without uploading their ESMs (OT3-700; docs/LEGAL.md, DECISIONS-V2)');
  // OT3-1011: OPEN SIGN-UP WITHOUT THE GRANT SENDS EVERY NEW PLAYER TO THE ESM UPLOAD. With
  // requireInvite off nobody new is ever marked invited (auth/routes.ts), so serveToInvited
  // reaches only accounts that came through an old invite link; serveToAll is the switch that
  // hands the hosted files to every signed-in account (data/locker-routes.ts hostedFilesGrant).
  const openSignup = cfg.login.allowRegistration && !cfg.login.requireInvite;
  if (cfg.content.serveToAll) add('content.serve_all', '[content] serveToAll', 'INFO',
    'on: every signed-in account reads this server\'s own Data Files without uploading its ESMs; the upload stays available, never required (OT3-1011; docs/LEGAL.md, DECISIONS-V2)');
  else if (openSignup) add('content.serve_all', '[content] serveToAll / [login] requireInvite', 'WARN',
    `open sign-up without the hosted-files grant: a new account is never marked invited, so ${cfg.content.serveToInvited ? 'serveToInvited does not reach it and ' : ''}every new player is sent to the ESM upload (data/locker-routes.ts hostedFilesGrant)`,
    'serveToAll = true (the open beta: no invite, no upload), or requireInvite = true with serveToInvited = true');
  if (!providers.length) add('auth.providers', '[auth.google] / [auth.discord] enabled', 'ERROR',
    'no SSO provider is enabled: password sign-in reaches only loopback and the harness (auth/routes.ts:325), so no tester can sign in',
    'enable [auth.google] and/or [auth.discord] with clientId, redirectUri (secret via OPENTES3_OIDC_<P>_SECRET or OMW_OIDC_<P>_SECRET)');
  for (const p of providers) {
    // OT3-96: one callback per domain, separated by spaces or commas, as auth/oidc.ts reads it.
    const uris = cfg.auth[p].redirectUri.split(/[\s,]+/).filter(Boolean);
    for (const uri of uris.length ? uris : ['']) {
      let path = '';
      try { path = new URL(uri).pathname; } catch { /* judged below */ }
      if (uri === '') add('auth.redirect', `[auth.${p}] redirectUri`, 'ERROR', 'empty: the provider refuses the callback', `redirectUri = "<PUBLIC_ORIGIN>/auth/${p}/callback", registered byte for byte`);
      else if (!uri.startsWith('https://')) add('auth.redirect', `[auth.${p}] redirectUri`, o.profile === 'production' ? 'ERROR' : 'WARN', `${uri} is not https: the code leaves through a plaintext redirect`, 'use the https:// public origin');
      else if (path !== `/auth/${p}/callback`) add('auth.redirect', `[auth.${p}] redirectUri`, 'ERROR',
        `${uri}: the gateway answers the ${p} callback only at /auth/${p}/callback (auth/routes.ts), so the sign-in comes back to a page that does not exist`,
        `redirectUri = "<PUBLIC_ORIGIN>/auth/${p}/callback"`);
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
    // OT3-586: the quota is over stored + in-flight bytes per account and cannot exceed the code's ceiling.
    if (cfg.locker.maxBytesPerAccount > LOCKER_ACCOUNT_MAX_BYTES) add('locker.quota', '[locker] maxBytesPerAccount', 'INFO',
      `${cfg.locker.maxBytesPerAccount} is above what an account may hold (${LOCKER_ACCOUNT_MAX_BYTES} bytes: three ESMs awaiting their hash, data/locker.ts LOCKER_ACCOUNT_MAX_BYTES); the lower value applies`,
      `maxBytesPerAccount = ${LOCKER_ACCOUNT_MAX_BYTES}`);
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
  // OT3-638 (net/admin/auth.ts passwordLogin, net/admin/totp-store.ts). /admin answers from the
  // internet behind this login (DECISIONS-V2, OT3-535 decision 1), so a password alone is thin.
  const prod = o.profile === 'production';
  const t = o.adminTotp;
  const enrolFix = 'each owner signs in at /admin, My security, "Set up two-factor"; then [admin] requireTotp = true in config.toml (docs/PLAYTEST-OPS.md)';
  if (t && t.unenrolled > 0) add('admin.totp', '[admin] requireTotp', prod || cfg.admin.requireTotp ? 'WARN' : 'INFO',
    cfg.admin.requireTotp
      ? `${t.unenrolled} of ${t.owners} dashboard owner(s) have no authenticator enrolled and requireTotp is on: they cannot sign in to /admin`
      : `${t.unenrolled} of ${t.owners} dashboard owner(s) have no authenticator enrolled: their password alone signs in to /admin`,
    cfg.admin.requireTotp ? 'requireTotp = false, restart, enrol, then set it true again' : enrolFix);
  else if (!cfg.admin.requireTotp) add('admin.totp', '[admin] requireTotp', 'INFO',
    t ? `every dashboard owner (${t.owners}) has an authenticator, but requireTotp is off: an account given a dashboard role later signs in with its password alone until it enrols`
      : 'off: an owner who has not enrolled an authenticator signs in to /admin with a password alone (this check sees the config only; the server\'s boot line config.profile_check counts the owners and warns)',
    t ? 'requireTotp = true' : enrolFix);
  else add('admin.totp', '[admin] requireTotp', 'OK', 'on: /admin signs in only accounts with an authenticator enrolled, and not through single sign-on');
  if (cfg.admin.requireTotp && tok !== '') add('admin.totp_token', '[admin] requireTotp + dashboardToken', 'WARN',
    'requireTotp is on, but the shared dashboardToken is still a moderator credential with no second factor (net/admin/auth.ts resolveAuth)',
    'dashboardToken = ""');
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
    `${cfg.limits.probationHours} h: a new account chats one line per 5 s and has no global chat (net/connection.ts, core/chat.ts); it may drop and sell (OT3-1102)${pt ? '. For a one-day playtest every tester is on probation the whole session: no global chat' : ''}`,
    pt ? 'probationHours = 0 for the playtest if global chat between testers is part of the plan' : undefined);
  else add('limits.probation', '[limits] probationHours', pt ? 'OK' : 'WARN', 'no probation', pt ? undefined : 'probationHours = 24 on an open server');
  // Finding 1933. Under 1 Mbit/s for each a piece of 2 MB comes near the page's own limit for it.
  const ceiling = cfg.limits.mwdataMbit ?? 0;
  if (ceiling > 0 && ceiling < cfg.server.maxPlayers * LEAST_MBIT_EACH) add('limits.mwdata_ceiling', '[limits] mwdataMbit', 'WARN',
    `${ceiling} Mbit/s for all downloads together is under ${LEAST_MBIT_EACH} Mbit/s for each of ${cfg.server.maxPlayers} places: with all of them downloading, pieces run into the page's own time limit`,
    `mwdataMbit = ${cfg.server.maxPlayers * LEAST_MBIT_EACH} or more, below the speed of the server's line, or 0`);
  if (cfg.limits.itemSourceCheck === 'off') add('limits.item_source', '[limits] itemSourceCheck', 'WARN',
    'off: no record of where inventory increases came from (core/itemsource.ts); observe costs nothing visible', 'itemSourceCheck = "observe"');

  // ---- sharing (per-character world) ----------------------------------------------------------
  // Finding 061 (DECISIONS-V2 2026-12-01, delegated): production runs the class table ON, once its proof
  // run (docs/sp-with-friends/061) passed on the images being shipped. Off, a client-class quest script
  // runs on the sim peer for everyone or on one client's AI-off puppets.
  if (cfg.sharing.scriptClasses) add('sharing.script_classes', '[sharing] scriptClasses', 'OK',
    'on: the decided production setting (DECISIONS-V2 2026-12-01); ship it on images whose scriptClasses proof run passed (docs/sp-with-friends/061)');
  else add('sharing.script_classes', '[sharing] scriptClasses', 'WARN',
    'off: a client-class quest script runs on the sim peer for everyone or on one client\'s puppets (findings 053, 055, 056; 061: Raven Rock\'s attack on Falco never happens)',
    'scriptClasses = true once the proof run of docs/sp-with-friends/061 passed on these images');
  if (cfg.sharing.questEffectCheck === 'enforce') add('sharing.quest_effect', '[sharing] questEffectCheck', 'WARN',
    'enforce: known false positives refuse honest quest effects (phase/effectcheck.ts)', 'questEffectCheck = "observe"');
  else if (cfg.sharing.questEffectCheck === 'off') add('sharing.quest_effect', '[sharing] questEffectCheck', 'WARN', 'off: nothing is counted', 'questEffectCheck = "observe"');
  if (cfg.sharing.killEffectCheck === 'enforce') add('sharing.kill_effect', '[sharing] killEffectCheck', pt ? 'WARN' : 'INFO',
    'enforce: a co-fighter outside the killer\'s party reads as a bystander and loses the kill\'s journal stage until relog (core/killeffects.ts)',
    pt ? 'killEffectCheck = "observe" and read omwmp_kill_effect_bystander_total after the playtest' : undefined);
  else if (cfg.sharing.killEffectCheck === 'off') add('sharing.kill_effect', '[sharing] killEffectCheck', 'WARN', 'off: bystander kill effects are neither counted nor refused', 'killEffectCheck = "observe"');
  // OT3-942: the defaults hold scripts the peer must never run for everyone (OT3-900, OT3-901);
  // a config that sets the key replaces the whole list.
  if (!cfg.sharing.scriptClasses) {
    const have = new Set(cfg.sharing.peerClientScripts.map((s) => s.toLowerCase()));
    const lost = DEFAULT_PEER_CLIENT_SCRIPTS.filter((s) => !have.has(s));
    if (lost.length) add('sharing.peer_client_scripts', '[sharing] peerClientScripts', 'WARN',
      `lacks ${lost.join(', ')} from the shipped list: the sim peer runs ${lost.length === 1 ? 'it' : 'them'} for the whole world (endgame/dagothdoordetector: one character's ending kills the shared Dagoth Ur, OT3-901; ashvampire: every vampire death weakens him for everyone, OT3-900; dreamerworkerscript: one character's Heart kills the chamber's workers for everyone)`,
      `peerClientScripts = [${DEFAULT_PEER_CLIENT_SCRIPTS.map((s) => `"${s}"`).join(', ')}] plus your own, or remove the key to take the default`);
  }
  if (!cfg.sharing.peerStoryIsolation && !cfg.sharing.scriptClasses) add('sharing.peer_story', '[sharing] peerStoryIsolation', 'WARN',
    'off with scriptClasses off: a sim-peer write to a story global can outrank a character\'s own (server.ts:917)', 'peerStoryIsolation = true');

  // ---- phase tables (core/content-table.ts:409) -----------------------------------------------
  if (o.phaseTablesDir === undefined) add('phase.tables', 'phase tables (OPENTES3_PHASE_TABLES or OMW_PHASE_TABLES / ./phase-tables)', 'INFO',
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
      'build the peer with --build-context mwdata=<Data Files> (deploy/build-prod.sh) or mount the tables and set OPENTES3_PHASE_TABLES');
    else add('phase.tables', 'phase tables', 'OK', `${PHASE_TABLE_FILES.length} tables in ${o.phaseTablesDir}`);
    // OT3-456: content-table.json (spell/item/chargen ceilings, cure effects) comes from the same build.
    const ct = join(o.phaseTablesDir, 'content-table.json');
    if (!existsSync(ct) || statSync(ct).size <= 2) add('content.table', 'content-table.json', 'ERROR',
      `${ct} missing: spell, item and chargen ceilings and the cure/repair checks are NOT enforced (content_table.missing); a content-table.json in the shared dir would stand in, and this check cannot see that`,
      'rebuild the peer image with the game data (tools/build-tables.sh), or run tools/gen-content-table.mjs');
    else add('content.table', 'content-table.json', 'OK', 'present');
    // OT3-388 / OT3-534: the same table build writes door-links.json and cell-water.json.
    const extra = [DOOR_LINKS_FILE, CELL_WATER_FILE].filter((f) => { const p = join(o.phaseTablesDir!, f); return !existsSync(p) || statSync(p).size <= 2; });
    if (extra.length) add('content.door_water', extra.join(', '), 'WARN',
      `missing from ${o.phaseTablesDir}: ${extra.includes(DOOR_LINKS_FILE) ? '[limits] doorLinkCheck judges no interior entry (core/doorlinks.ts)' : ''}${extra.length === 2 ? '; ' : ''}${extra.includes(CELL_WATER_FILE) ? 'every interior is taken as dry, so a player under interior water is not seen as swimming (core/cellwater.ts)' : ''}`,
      'rebuild the peer image with the game data (tools/build-tables.sh builds both; deploy/lib/verify-images.sh requires them)');
    else add('content.door_water', 'door-links.json, cell-water.json', 'OK', 'present');
    // OT3-582: the same build writes weather-regions.json.
    const wr = join(o.phaseTablesDir, WEATHER_REGIONS_FILE);
    if (!existsSync(wr) || statSync(wr).size <= 2) add('content.weather_regions', WEATHER_REGIONS_FILE, 'WARN',
      `missing from ${o.phaseTablesDir}: a client's region and its region weather are judged by the bounds only (core/weather.ts): a client claims any empty region's sky`,
      'rebuild the peer image with the game data (tools/build-tables.sh)');
    else add('content.weather_regions', WEATHER_REGIONS_FILE, 'OK', 'present');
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
  // OT3-308 / DECISIONS-V2 OT3-535 decision 9: the admission valve ships on. Without it a peer past
  // its measured ~72 held cells keeps taking new areas and slows every NPC in the world.
  const admitCells = sp.admitHeldCellsPerPeer ?? 0, admitSim = sp.admitMinSimReal ?? 0;
  if (admitCells === 0 && admitSim === 0) add('simpeer.admit', '[simPeer] admitHeldCellsPerPeer / admitMinSimReal', 'WARN',
    'both 0: the admission valve is off, so a peer past its cell budget still loads new areas and the whole world slows (docs/CAPACITY-2026-11-16.md)',
    'admitHeldCellsPerPeer = 72 and admitMinSimReal = 0.9');
  else add('simpeer.admit', '[simPeer] admitHeldCellsPerPeer / admitMinSimReal', 'OK',
    `valve on: ${admitCells || 'no'} held-cell budget, sim/real floor ${admitSim || 'none'}`);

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
  // The maintainer's number is 128 (2026-12-24, before that 256; DECISIONS-V2 OT3-535 decision 9). It was raised to 100 on
  // 2026-11-16 and the live file was back at 30 a month later without anybody deciding that, so a lower one is said.
  if (cfg.server.maxPlayers < DECIDED_PLAYERS && measured === 0) add('server.capacity', '[server] maxPlayers', 'WARN',
    `${cfg.server.maxPlayers}: the decided number is ${DECIDED_PLAYERS} (DECISIONS-V2 OT3-535 decision 9), so the world turns people away early`,
    `maxPlayers = ${DECIDED_PLAYERS}`);
  else if (measured === 0 && admitCells === 0 && admitSim === 0) add('server.capacity', '[server] maxPlayers', 'WARN',
    `${cfg.server.maxPlayers}, no capacity is measured with the sim peer and the admission valve is off: nothing keeps the world at real speed when it fills`,
    'admitHeldCellsPerPeer = 72 and admitMinSimReal = 0.9, or measure (OT3-209) and set measuredCapacityPerRegion');
  else if (measured === 0) add('server.capacity', '[server] maxPlayers', 'INFO',
    `${cfg.server.maxPlayers} heads, not measured with the sim peer; the admission valve queues whoever would open a new area when it is full (docs/CAPACITY-2026-11-16.md)`);
  else add('server.capacity', '[server] maxPlayers', 'OK', `${cfg.server.maxPlayers}${measured ? ` (measured ${measured}/region)` : ''}`);

  // ---- content / rules ------------------------------------------------------------------------
  // OT3-586: the bulk /mwdata reads leave for another origin (net/data-origin.ts, the X-Mwdata-Origin
  // header in net/mwdata-routes.ts). Only the manifest stays behind the ownership gate: an object
  // URL on that origin is readable by anyone who has or guesses it, and no gate for it is built
  // (docs/MWDATA-DATA-ORIGIN.md "Account gate").
  if (cfg.content.dataOrigin !== '') add('content.data_origin', '[content] dataOrigin', pt ? 'WARN' : 'ERROR',
    `${cfg.content.dataOrigin}: the retail archives are served from that origin with no account gate (only the manifest is gated here), so anyone with an object URL reads them; they go to verified owners only (docs/LEGAL.md)`,
    'dataOrigin = "" (every byte stays behind the ownership gate) until the data host has a gate (docs/MWDATA-DATA-ORIGIN.md)');
  else add('content.data_origin', '[content] dataOrigin', 'OK', 'empty: every /mwdata byte is served here, behind the ownership gate');
  if (cfg.content.enforce === 'off') add('content.enforce', '[content] enforce', 'WARN', 'off: clients with a different content list join (core ContentGate)', 'enforce = "names"');
  add('rules.downed', '[rules] downed', 'INFO', cfg.rules.downed === true
    ? `on: a player at 0 health lies downed for ${(cfg.rules.bleedOutSec ?? [45, 30, 15]).join('/')} s and can be revived by ${cfg.rules.reviveBy ?? 'anyone'} (core/downed.ts)`
    : 'off: death respawns as before (OT3-174 party Restore Health within 30 s)');

  // ---- OT3-327: keys added or re-defaulted since the 2026-11-09 production build -------------
  // Outcome checks (DECISIONS OT3-421: observe until a playtest shows zero false refusals; the
  // few that ship enforce refuse only what cannot be honest). One finding per check that is not
  // at its shipping mode; none moved = one OK line.
  let moved = 0;
  for (const c of checkModes(cfg)) {
    if (c.value === c.ships) continue;
    moved++;
    if (c.value === 'off') add('checks.mode', c.key, 'WARN', `off (ships "${c.ships}"): nothing is counted or refused (${c.code})`, `${c.key.replace(/^\[[^\]]+\] /, '')} = "${c.ships}"`);
    else if (c.value === 'enforce') add('checks.mode', c.key, 'WARN',
      `enforce (ships "${c.ships}"): refuses players before any playtest has shown it makes no false refusals (DECISIONS OT3-421, ${c.code})`,
      'leave "observe" until the playtest counters (omwmp_refused_total / the roster refusal list) show zero false refusals for this check');
    else add('checks.mode', c.key, 'INFO', `"${c.value}" (ships "${c.ships}"): counted and let through, not refused (${c.code})`);
  }
  for (const [k, on] of [['[economy] refuseUnownedPuts', cfg.economy.refuseUnownedPuts], ['[economy] containTrade', cfg.economy.containTrade]] as const) {
    if (on === false) { moved++; add('checks.mode', k, 'WARN', 'false (ships true): one of the few checks that ship enforced, because it refuses only what cannot be honest (AGENTS.md "Trust")', `${k.replace(/^\[[^\]]+\] /, '')} = true`); }
  }
  if (!moved) add('checks.mode', 'outcome checks', 'OK', 'every check at its shipping mode (docs/PLAYTEST-OPS.md "Checks")');

  // [social] (OT3-450, decisions in OT3-535).
  const so = cfg.social;
  if (so?.summonFriend) {
    if (!(so.summonFare > 0)) add('social.summon', '[social] summonFriend / summonFare', 'ERROR',
      'summon on with a fare of 0: a free teleport to any party member, anywhere, undercuts every strider, boat, guide and Mark/Recall (core/social.ts summonRequest)',
      'summonFare = 50 (near a silt strider fare), or summonFriend = false');
    else add('social.summon', '[social] summonFriend', 'WARN',
      `on (fare ${so.summonFare}): the decision digest (OT3-535) recommends off until party travel (s435) is proven`, 'summonFriend = false for the release unless the maintainer decided otherwise');
    if (so.summonDenyCells.length === 0) add('social.summon_deny', '[social] summonDenyCells', 'ERROR',
      'empty with summon on: a player can summon a friend out of a prison cell or into Dagoth Ur / Akulakhan\'s Chamber', 'leave the default list (config.default.toml)');
    if (so.summonCooldownSec === 0) add('social.summon_cooldown', '[social] summonCooldownSec', 'WARN', '0 with summon on: no cooldown between summons', 'summonCooldownSec = 300');
  } else add('social.summon', '[social] summonFriend', 'OK', 'off (the shipping default)');
  if (so?.inspect === 'all') add('social.inspect', '[social] inspect', 'WARN',
    '"all": any stranger sees any character\'s level, class and worn gear (OT3-450); the digest recommends party for the playtest, friends for the beta', 'inspect = "party" or "friends"');

  // OT3-503 layers: several world processes over one store. Not proven by any sweep.
  const ly = cfg.gateway.layers;
  if (ly?.enabled) add('gateway.layers', '[gateway.layers] enabled', pt ? 'ERROR' : 'WARN',
    `on: up to ${ly.maxLayers} world processes share the store, each with its own sim peer (gateway/layers.ts); no harness sweep or soak has proven it, and each layer needs its own peer's memory`,
    'enabled = false for the release (the default)');
  if (ly && ly.hubCells.length > 0 && !ly.enabled) add('gateway.hub_cells', '[gateway.layers] hubCells', 'ERROR',
    `${ly.hubCells.length} hub cell(s) with layers off: hub overflow needs the layer leases that exist only with layers on (server.ts HubCellGuard), so this list does nothing while saying it does`,
    'remove hubCells, or turn layers on deliberately');

  // OT3-501 / OT3-502 peer cluster. Off by default; not proven on the production box.
  const sp0 = cfg.simPeer;
  if (sp0.cluster?.enabled) add('simpeer.cluster', '[simPeer.cluster] enabled', pt ? 'ERROR' : 'WARN',
    `on: ${sp0.cluster.peers} sim peers own cell clusters with handover and failover (peers/cluster.ts); unproven on this box, and each peer is a full native OpenMW (RAM)`,
    'enabled = false for the release (the default: one peer for the world)');
  if ((sp0.remotePeers ?? []).length > 0) {
    add('simpeer.remote', '[[simPeer.remotePeers]]', 'WARN',
      `${sp0.remotePeers!.length} remote peer(s) may authenticate as the world's sim (net/connection.ts): a leaked token is a peer that writes the world. The public Caddy answers /ws with 502 by design, so they need a private route to the gateway`,
      'leave empty unless a remote peer host is really deployed; keep each token out of the repo (only its sha256 is here)');
  }
  if ((sp0.wsUrl ?? '') !== '' && /^ws:\/\//.test(sp0.wsUrl!) && !/^ws:\/\/(127\.|localhost|\[::1\])/.test(sp0.wsUrl!)) add('simpeer.ws_url', '[simPeer] wsUrl', 'WARN',
    'plaintext ws:// to a non-loopback address: the peer\'s credential crosses the network unencrypted', 'empty (loopback), or a wss:// / private-network URL');

  // Capacity and hygiene keys.
  if ((cfg.limits.maxVisiblePlayers ?? 50) === 0) add('limits.visible', '[limits] maxVisiblePlayers', 'WARN',
    '0 = no cap: every client is sent every other player in range (relay bytes grow with the square of a crowd; OT3-197)', 'maxVisiblePlayers = 50 (the default)');
  if (cfg.limits.peerCrashQuarantine === false) add('limits.quarantine', '[limits] peerCrashQuarantine', 'WARN',
    'off: a session in flight at two sim-peer crashes is not disconnected and flagged (core/peerquarantine.ts), so a crash-the-peer input can repeat', 'peerCrashQuarantine = true');
  if (!cfg.phases.requireMatchingTables) add('phases.matching_tables', '[phases] requireMatchingTables', 'WARN',
    'false: players are admitted while the table set was built for another content list (content_table.stamp_mismatch); per-character facts are then keyed against the wrong data', 'requireMatchingTables = true (the default outside the harness)');
  add('limits.coalesce', '[limits] coalesceWrites', 'INFO', `${cfg.limits.coalesceWrites ?? true ? 'on' : 'off'} (OT3-525 open decision: on saved no CPU at 80 bots, cut p99; bench at 200+ bots, then decide)`);
  if (cfg.limits.compressMessages === false) add('limits.compress', '[limits] compressMessages', 'INFO', 'off: messages to players go out as they are (finding 1950: in a crowd answers wait behind the compressor; more bytes for each player)');
  if (cfg.persist.viewIdleDays === 0) add('persist.view_idle', '[persist] viewIdleDays', 'INFO', '0: idle characters\' per-cell copies are kept forever (cell docs grow with every character that ever played)');
  if ((cfg.moderation.appealContact ?? '') === '') add('moderation.appeal', '[moderation] appealContact', o.profile === 'production' ? 'WARN' : 'INFO',
    'empty: a banned player is told to contact the operators but not how (net/connection.ts banDetail)', 'appealContact = "<an email, Discord invite or URL>"');

  // OT3-640: with no fixed-stock restock a crowd strips the shops for good; a very short one is a faucet.
  const fsh = cfg.economy.fixedStockRestockHours ?? 72;
  if (fsh === 0) add('economy.fixed_stock', '[economy] fixedStockRestockHours', 'WARN',
    '0: a merchant\'s one-of stock is sold once for the whole world, so the first players strip the starter towns for good (OT3-640)', 'fixedStockRestockHours = 72 (the default)');
  else if (fsh < 24) add('economy.fixed_stock', '[economy] fixedStockRestockHours', 'WARN',
    `${fsh} game hours: a merchant's whole first-seen stock returns faster than the vanilla 24 h restock of its restocking entries`, 'fixedStockRestockHours = 72 (the default), 24 at least');
  // OT3-641: a very short busy delay is a loot and skill faucet in every crowded cave.
  const rs = cfg.respawn;
  if (rs && rs.busyHours < 4) add('respawn.busy_hours', '[respawn] busyHours', 'WARN',
    `${rs.busyHours} game hours${(cfg.time?.scale ?? 0) > 0 ? ` (${Math.round(rs.busyHours * 600 / cfg.time.scale) / 10} real minutes at this [time] scale)` : ''}: hostiles in a busy cell return almost as fast as they are killed; loot is per character, so each return is a fresh payout for everyone there`,
    'busyHours = 12 (the default), 4 at least');
  // Finding 1795: the one switch that lets players hurt each other without a duel. Said either way; the running
  // server says it of config.toml and config.dashboard.toml together (config.profile_check).
  if (cfg.rules.pvp) add('rules.pvp', '[rules] pvp', 'WARN',
    'true: players can hurt each other without a duel (both flagged, or both in the Vivec Arena pit and neither sent there by a quest)', 'pvp = false (the default); [rules] duels stays');
  else add('rules.pvp', '[rules] pvp', 'OK', 'false: only a duel both accepted lets players hurt each other');
  // Finding 2332: the friend's living one stands in the friend's world, and beside the killer who leads they are in the leader's.
  if (cfg.rules.partyFailure === 'killer' && (cfg.rules.partyTarget ?? 'leader') === 'leader') add('rules.party_failure', '[rules] partyFailure / partyTarget', 'WARN',
    'partyFailure = "killer" with partyTarget = "leader": when the leader is the killer, the friend keeps the person but finds the leader\'s body whenever the two are together', 'partyTarget = "needed" or "story"');
  // Product keys whose shipping value is a maintainer decision: report any that moved.
  for (const d of productKeys(cfg)) if (d.value !== d.ships) add('product.changed', d.key, 'INFO', `${JSON.stringify(d.value)} (ships ${JSON.stringify(d.ships)}): ${d.why}`);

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

/** OT3-327: the outcome checks with their shipping mode and the code that applies them. Shipping
 *  modes are the loader's defaults (configcheck.test.ts compares them with loadConfig). */
export function checkModes(cfg: Config): { key: string; value: string; ships: string; code: string }[] {
  const l = cfg.limits, e = cfg.economy;
  return [
    { key: '[limits] cureCheck', value: l.cureCheck ?? 'observe', ships: 'observe', code: 'core/curecheck.ts' },
    { key: '[limits] chargenCeilingCheck', value: l.chargenCeilingCheck ?? 'observe', ships: 'observe', code: 'OT3-654 stats past what creation gives' },
    { key: '[limits] pickpocketCheck', value: l.pickpocketCheck ?? 'observe', ships: 'observe', code: 'OT3-386' },
    { key: '[limits] factionCheck', value: l.factionCheck ?? 'observe', ships: 'observe', code: 'faction claims' },
    { key: '[limits] castCheck', value: l.castCheck ?? 'observe', ships: 'observe', code: 'unpaid casts' },
    { key: '[limits] progressCheck', value: l.progressCheck ?? 'observe', ships: 'observe', code: 'progress claims' },
    { key: '[limits] spellCheck', value: l.spellCheck ?? 'observe', ships: 'observe', code: 'spell list claims' },
    { key: '[limits] reachCheck', value: l.reachCheck ?? 'observe', ships: 'observe', code: 'reach past 800 u' },
    { key: '[limits] doorLinkCheck', value: l.doorLinkCheck ?? 'observe', ships: 'observe', code: 'core/doorlinks.ts' },
    { key: '[limits] regionWeatherCheck', value: l.regionWeatherCheck ?? 'observe', ships: 'observe', code: 'core/weather.ts' },
    { key: '[limits] peerRecordIdCheck', value: l.peerRecordIdCheck ?? 'observe', ships: 'observe', code: 'core/peerguard.ts' },
    { key: '[limits] peerPoisonCheck', value: l.peerPoisonCheck ?? 'observe', ships: 'observe', code: 'core/peerquarantine.ts' },
    { key: '[limits] positionClaimCheck', value: l.positionClaimCheck ?? 'enforce', ships: 'enforce', code: 'ActorAI position claims' },
    { key: '[limits] sameCellJump', value: l.sameCellJump ?? 'enforce', ships: 'enforce', code: 'same-cell jumps over 1024 u' },
    { key: '[economy] merchantGoldCheck', value: e.merchantGoldCheck ?? 'enforce', ships: 'enforce', code: 'core/economy.ts' },
    { key: '[economy] redeclareCheck', value: e.redeclareCheck ?? 'observe', ships: 'observe', code: 'OT3-513 traded/dropped items declared back' },
    { key: '[rules] fineGuardCheck', value: cfg.rules.fineGuardCheck ?? 'observe', ships: 'observe', code: 'fines outside an arrest' },
  ];
}

/** OT3-327: product keys (decisions OT3-535 and earlier) with their shipping value and why. */
export function productKeys(cfg: Config): { key: string; value: unknown; ships: unknown; why: string }[] {
  const r = cfg.rules, so = cfg.social, pr = cfg.presence, e = cfg.economy;
  return [
    { key: '[rules] thiefShout', value: r.thiefShout ?? true, ships: true, why: 'a reported theft makes the witness shout "Thief!" for everyone near (OT3-510)' },
    { key: '[rules] restSky', value: r.restSky, ships: 'shared', why: 'one sun for everyone; "personal" lets each character\'s rest move its own clock' },
    { key: '[rules] restClock', value: r.restClock ?? 'character', ships: 'character', why: 'a rest moves the resting character\'s own clock in full for their scripts and dialogue ("come back tomorrow", night-only quest steps) while the sky stays shared (OT3-1096); "sky" = the clock follows the sky' },
    { key: '[rules] offlineDays', value: r.offlineDays ?? 'world', ships: 'world', why: 'the calendar runs on for a character who is logged out, about 30 days for a real one; "own" stops it for them (finding 748), once the maintainer has said so' },
    { key: '[rules] wolfDeathEndsNight', value: r.wolfDeathEndsNight ?? false, ships: false, why: 'a werewolf who dies comes back in town still a wolf; true: their own clock goes to the morning, or to the end of the six hours of the Ring of Hircine, and they turn back (finding 2501), once the maintainer has said so' },
    { key: '[rules] secondTry', value: r.secondTry ?? true, ships: true, why: 'Falco Galenus, lost in the attack at Raven Rock (CO_12 200), stands again two game hours after his attackers are dead, and the quest goes on; so do Unel Lloran (CO_10), Aldam Berendus (CO_Estate), Falura Llervu (B3_ZainabBride), Nartise Arobar (HR_ArobarKidnap) and Frelene Acques (HR_Stronghold), unless the player killed them (findings 2695, 2696); off: the line is over for that player, as in the original without a saved game' },
    { key: '[rules] oldStepThings', value: r.oldStepThings ?? true, ships: true, why: 'friends credited one of sixteen main-quest steps before 4 December without the thing it hands over get it at the next login, once (finding 2747); off: they are stuck until staff give it' },
    { key: '[rules] duels', value: r.duels, ships: true, why: 'a duel both accepted is the only player damage' },
    { key: '[rules] strayMonstersGoHome', value: r.strayMonstersGoHome ?? false, ships: false, why: 'an enemy led far away and left there goes home after a minute (finding 1796); off = it stays until somebody kills it' },
    { key: '[rules] fightsOverBorders', value: r.fightsOverBorders ?? false, ships: false, why: 'a private fight outdoors goes on when its player steps over the border of a cell (finding 2533); off until a run in the game has shown it: it also lets enemies of a player\'s own story see and chase them from the next cell' },
    { key: '[rules] homeThingsApart', value: r.homeThingsApart ?? false, ships: false, why: 'what is laid down in a player\'s home (a stronghold, the factor\'s estate) is seen only by its owner, their guests and whoever laid it down (finding 2363); off = by everybody who has such a home' },
    { key: '[rules] forgivenLineMs', value: r.forgivenLineMs ?? 0, ships: 0, why: 'the slowest line (ms there and back) whose blows also land where the enemy stood when the player saw it (finding 1919); 0 = off, 600 = the most' },
    { key: '[rules] respawnGraceSeconds', value: r.respawnGraceSeconds ?? 5, ships: 5, why: 'how long nobody attacks a respawned player on their own account (finding 2430); longer than 5 = also over at their first blow, hostile spell or taking' },
    { key: '[rules] deathEndsAggro', value: r.deathEndsAggro ?? true, ships: true, why: 'an enemy that was fighting a player when they died leaves them alone until they strike it, or go away and come back (finding 2430); the maintainer\'s order of 27 December' },
    { key: '[rules] playerCollision', value: r.playerCollision ?? 'off', ships: 'off', why: 'strangers do not block doorways' },
    { key: '[rules] partyCredit', value: r.partyCredit ?? 'adjacent', ships: 'adjacent', why: 'party quest credit only for a member one step behind the writer (OT3-409)' },
    { key: '[rules] partyTarget', value: r.partyTarget ?? 'leader', ships: 'leader', why: 'whose world a room shows a party whose leader has already killed the one a friend\'s quest wants dead: "needed" = that friend\'s, while they are there (finding 1802); "story" = also for somebody a friend must still speak with (finding 2270); the maintainer\'s decision' },
    { key: '[rules] partyKill', value: r.partyKill ?? 'shared', ships: 'shared', why: 'two friends with the same order to kill, one strikes: "needed" = the other keeps the person while another quest they have begun still needs them to speak (finding 2097); the maintainer\'s decision' },
    { key: '[rules] helperGold', value: r.helperGold ?? 'friend', ships: 'friend', why: 'the gold for helping with a quest step: "step" = once, however many of the party reach it within ten minutes (finding 1797); the maintainer\'s decision' },
    { key: '[rules] partyHoldSteps', value: r.partyHoldSteps ?? false, ships: false, why: 'two steps of Bloodmoon (BM_Draugr 100, BM_CursedCaptain 40) and Adusamsi\'s goodbye in the Imperial Cult (IC27_Oracle_A 40, 45, 50) are not credited to a friend who has yet to do the other quest they shut (findings 1604, 1622); the maintainer\'s decision' },
    { key: '[rules] partyFailure', value: r.partyFailure ?? 'shared', ships: 'shared', why: 'two friends are on a quest that somebody must survive and one kills them: "killer" = only the killer\'s quest has failed (finding 2332); the maintainer\'s decision' },
    { key: '[rules] partyAway', value: r.partyAway ?? 'own', ships: 'own', why: 'friends of a party who are together but not with the leader: "together" = they share one of their worlds, except whoever would lose somebody their own quest needs (finding 684); the maintainer\'s decision' },
    { key: '[rules] respawnInside', value: r.respawnInside ?? false, ships: false, why: 'the dead come back behind the town door, not outside it, when the outside would kill them again: a vampire by day, a bounty of 5000 or more, a death close to that door (finding 2804); the maintainer\'s decision' },
    { key: '[social] inspect', value: so?.inspect ?? 'party', ships: 'party', why: 'who may inspect a character (OT3-450)' },
    { key: '[mail] enabled', value: cfg.mail?.enabled ?? false, ships: false, why: 'letters with items and gold in escrow between characters (OT3-650); a new way for items to move, opened by the maintainer' },
    { key: '[presence] plateLevel', value: pr?.plateLevel ?? 'party', ships: 'party', why: 'who sees a player\'s level on the nameplate (OT3-504)' },
    { key: '[presence] friendCue', value: pr?.friendCue ?? true, ships: true, why: 'a friend\'s plate carries a cue (OT3-504)' },
    { key: '[presence] maxBusyMin', value: (pr?.maxBusyMs ?? 600_000) / 60_000, ships: 10, why: 'one unbroken busy claim shields from players for at most 10 minutes; busy never shields from NPCs (OT3-535 decision 4, OT3-580)' },
    { key: '[economy] merchantPurse', value: e.merchantPurse ?? 'character', ships: 'character', why: 'each character sees its own merchant purse; "shared" is the pre-fix rule' },
    { key: '[economy] fixedStockRestockHours', value: e.fixedStockRestockHours ?? 72, ships: 72, why: 'a merchant\'s sold one-of stock returns after 3 game days, quest and bound items never (OT3-640); 0 = sold once for the whole world' },
    { key: '[economy] restockingStays', value: e.restockingStays ?? false, ships: false, why: 'what a trader always has in stock is gone for everybody for 24 game hours once somebody bought it; true leaves it on the shelf, as in the original (finding 1960), once the maintainer has said so' },
    { key: '[economy] bindHandedOut', value: e.bindHandedOut ?? false, ships: false, why: 'the 65 quest items the game only hands out can be dropped, sold and given away as in the original (finding 791); true binds them, once the maintainer has said so' },
    { key: '[respawn] busyHours', value: cfg.respawn?.busyHours ?? 12, ships: 12, why: 'an ordinary hostile\'s death is forgotten after 12 game hours in a cell six characters use, 72 (vanilla) in a quiet one (OT3-641); 72 = vanilla everywhere' },
    { key: '[respawn] busyVisitors', value: cfg.respawn?.busyVisitors ?? 6, ships: 6, why: 'characters using a cell at which busyHours applies (OT3-641)' },
    { key: '[respawn] windowHours', value: cfg.respawn?.windowHours ?? 24, ships: 24, why: 'how long an entry counts as traffic (OT3-641)' },
    { key: '[respawn] killerHoldHours', value: cfg.respawn?.killerHoldHours ?? 24, ships: 24, why: 'a due respawn waits this long at most while its killer is still in the cell (OT3-641); 0 = respawns on top of them' },
    { key: '[economy] handUnlocksShared', value: e.handUnlocksShared ?? false, ships: false, why: 'a lock one player opened stays locked for others (OT3-381); true is the old shared rule' },
    { key: '[sharing] ownLocalScripts', value: (cfg.sharing.ownLocalScripts ?? DEFAULT_OWN_LOCAL_SCRIPTS).join(','), ships: DEFAULT_OWN_LOCAL_SCRIPTS.join(','), why: 'NPC locals filed per character outside conversations (the publicans\' rent scripts)' },
    { key: '[sharing] personalDayCounters', value: cfg.sharing.personalDayCounters ?? true, ships: true, why: 'the day counters (WaitOneDay, the smiths Bols Indalen and Brynjolfr ...) run per character, so a personal rest advances "come back tomorrow" as in single player (OT3-777, OT3-1063); false = the peer\'s shared clock' },
    { key: '[setup] singlePlayer', value: cfg.setup.singlePlayer, ships: true, why: 'the front page offers single player' },
    { key: '[renderer] webgpu', value: cfg.renderer?.webgpu ?? 'opt-in', ships: 'opt-in', why: 'WebGL2 for everyone unless a player opts in to WebGPU; "default" + webgpuFor flips browser families, "off" (or a webgpu-off file) stops it (OT3-258)' },
    { key: '[renderer] webgpuFor', value: (cfg.renderer?.webgpuFor ?? []).join(','), ships: '', why: 'no browser family defaults to WebGPU for the playtest (OT3-258)' },
    { key: '[fx] off', value: (cfg.fx?.off ?? []).join(','), ships: '', why: `every look effect stays on per tier; listing one (${FX_EFFECTS.join(', ')}) turns it off for every browser at its next page load, like ?x=0, after a restart (OT3-1743)` },
    { key: '[fx] on', value: (cfg.fx?.on ?? []).join(','), ships: '', why: 'dynres (OT3-1127): on the low tier the scene is drawn coarser while the graphics card is too slow; not until its pictures and a timing on a built-in card have been judged; cardtier (OT3-1134): a card whose own clock says it is too slow gets a lower quality at its next start; not until a run has measured it; applecap (OT3-1229): a base M1 or M2 gets what built-in graphics get; not until live numbers of such machines ask for it; truemem (OT3-3641): a computer with 8 GB keeps 192 MB of game files in memory instead of 384; not until the two have been compared on a walk' },
    { key: '[phases] forkAssaultCrime', value: cfg.phases.forkAssaultCrime ?? true, ships: true, why: 'assaulting a peaceful NPC in a forked fight raises vanilla\'s assault bounty (OT3-540)' },
    { key: '[phases] forkAllies', value: cfg.phases.forkAllies ?? true, ships: true, why: 'a forked victim\'s followers and escorts join its fight, as vanilla\'s ally aid (OT3-553)' },
  ];
}

/** File keys whose Config field has another name (parsePresence: seconds/minutes in the file,
 *  ms in Config). Without these the checker calls valid keys unknown. */
const FILE_KEY_FIELDS: Record<string, string> = {
  'presence.busyRenewSec': 'renewMs', 'presence.afkMin': 'afkMs', 'presence.recentCombatSec': 'recentCombatMs',
  'presence.hiddenAwaySec': 'hiddenAwayMs', 'presence.arrivalGraceSec': 'arrivalGraceMs', 'presence.arrivalCapSec': 'arrivalCapMs',
  'presence.maxBusyMin': 'maxBusyMs', // OT3-580
  'mail.expiryDays': 'expiryMs', // OT3-650
};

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
    if (path === 'fx.on') continue; // parseFx leaves an empty list out of the Config, and refuses a wrong name in a filled one
    const field = FILE_KEY_FIELDS[path] ?? key;
    if (typeof body !== 'object' || body === null || Array.isArray(body) || !(field in body)) out.push(path);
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
 *  OPENTES3_CONFIG_PROFILE (or the old OMW_CONFIG_PROFILE): playtest|production, default production. */
export function logProfileCheck(cfg: Config, log: (level: 'info' | 'warn', event: string, fields: Record<string, unknown>) => void, phaseTablesDir?: string, adminTotp?: CheckOptions['adminTotp']): void {
  try {
    const raw = (envValue('CONFIG_PROFILE') ?? '').trim();
    const profile: Profile = (PROFILES as readonly string[]).includes(raw) ? raw as Profile : 'production';
    const findings = checkConfig(cfg, { profile, phaseTablesDir, env: process.env, ...(adminTotp ? { adminTotp } : {}) });
    log(worst(findings) === 'ERROR' || worst(findings) === 'WARN' ? 'warn' : 'info', 'config.profile_check', summarise(findings, profile));
  } catch (err) {
    log('warn', 'config.profile_check', { failed: String(err) });
  }
}
