// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-713 (rename phase 2): the operator environment variables, under their new names.
//
// Every variable an operator sets on the production host (docs/RENAME-OPENTES3.md 3.1 a) is now
// OPENTES3_<NAME>. The old OMW_<NAME> spelling stays readable, because the live compose files
// set OMW_ENGINE_PIN and an unread pin silently unpins the engine. Rules, the same everywhere
// (the shell twin is server/docker-entrypoint.sh):
//   - the new name wins when it is non-blank; else the old name; else unset;
//   - BLANK COUNTS AS UNSET for both: compose passes `OMW_ENGINE_PIN=${OMW_ENGINE_PIN:-}`, an
//     empty string, when the host has no value, and that must fall through, never erase;
//   - both set to different values is a mistake (a half-edited host): the new one still wins,
//     and checkConfig reports env.alias_conflict as an ERROR so the pre-deploy check refuses it;
//   - an old name that supplied the value is reported by name only (env.alias_old, INFO), never
//     with its value: two of these are OAuth secrets.
// Test-only switches (OMW_ALLOW_*, OMW_NO_PROBATION, OMW_DEV_BOTS, OMW_TRIAGE_DIAG) and the
// internal/engine contracts (OMW_WORLD_ID, OPENMW_MP_*) are NOT aliased: the deploy refuses the
// test switches by name, and a second spelling would be a second name both guards must know.
// When the old names can go: docs/RENAME-OPENTES3.md "What was aliased".

export const ENV_PREFIX = 'OPENTES3_';
export const LEGACY_ENV_PREFIX = 'OMW_';

/** The operator-facing names, without a prefix. OIDC_<PROVIDER>_SECRET is open-ended (one per
 *  provider id); these are the two the server knows. */
export const ALIASED_ENV = [
  'ENGINE_PIN', 'CONFIG_PROFILE', 'PHASE_TABLES', 'OIDC_GOOGLE_SECRET', 'OIDC_DISCORD_SECRET',
  'HEAP_MB', 'DATA', 'CLIENT', 'PORT', 'BASE_PORT', 'RUN_AS', 'SQLITE_CHECK',
] as const;

type Env = Record<string, string | undefined>;

const nonBlank = (v: string | undefined): string | undefined => (v !== undefined && v.trim() !== '' ? v : undefined);

/** The value of OPENTES3_<name>, else OMW_<name>; undefined when both are unset or blank.
 *  Returned untrimmed: the readers trim where they always did. */
export function envValue(name: string, env: Env = process.env): string | undefined {
  return nonBlank(env[ENV_PREFIX + name]) ?? nonBlank(env[LEGACY_ENV_PREFIX + name]);
}

export interface EnvAliasReport {
  /** Old names whose value is in use (the new name is unset or blank). */
  old: string[];
  /** Names set non-blank under both spellings to different values (the new one wins). */
  conflicts: string[];
}

/** The names the images bake a default for under the OLD spelling (server/Dockerfile*,
 *  `ENV OMW_RUN_AS`, `ENV OMW_HEAP_MB`). Every container has them, so they say nothing about the
 *  host, and an operator's OPENTES3_HEAP_MB beside the baked OMW_HEAP_MB=512 is the intended
 *  override, not a conflict. Left out of the report. */
export const BAKED_ENV: readonly string[] = ['HEAP_MB', 'RUN_AS'];

/** Which old spellings this environment still relies on, and which names it sets twice. */
export function envAliasReport(env: Env = process.env): EnvAliasReport {
  const names = new Set<string>(ALIASED_ENV.filter((n) => !BAKED_ENV.includes(n)));
  // Any other provider's secret, spelled either way.
  for (const k of Object.keys(env)) {
    const m = /^(?:OPENTES3|OMW)_(OIDC_[A-Z0-9]+_SECRET)$/.exec(k);
    if (m) names.add(m[1]!);
  }
  const old: string[] = [];
  const conflicts: string[] = [];
  for (const n of [...names].sort()) {
    const now = nonBlank(env[ENV_PREFIX + n]);
    const was = nonBlank(env[LEGACY_ENV_PREFIX + n]);
    if (was === undefined) continue;
    if (now === undefined) old.push(LEGACY_ENV_PREFIX + n);
    else if (now.trim() !== was.trim()) conflicts.push(n);
  }
  return { old, conflicts };
}
