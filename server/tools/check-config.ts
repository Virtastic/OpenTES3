// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-304: CHECK A config.toml BEFORE IT IS DEPLOYED.
//
//   node dist/tools/check-config.mjs <config.toml | -> [--profile playtest|production]
//        [--phase-tables <dir>] [--content-list <file>] [--json]
//
// Loads the file through the REAL loader (src/config.ts loadConfig: defaults + this file, the
// same validation boot applies) and prints every rule of src/configcheck.ts as ERROR / WARN /
// INFO / OK with the reason and the fix. Exit 0 = no ERROR, 1 = an ERROR, 2 = usage, or the
// loader itself refused the file (the server would not boot).
//
// READ-ONLY: the file is copied into a private temporary directory and loaded from there, so
// the tokens loadConfig mints for an empty [gateway] serverToken / [server] password land in
// that directory (deleted on exit), never next to the operator's file. "-" reads stdin
// (deploy-compose.sh streams the host's file into the peer image this way). No value of any
// key is printed except URLs, CIDR counts and the engine pin; secrets never appear.
//
// Phase tables: --phase-tables, else OMW_PHASE_TABLES, else ./phase-tables when it exists (the
// peer image's WORKDIR /app has them), as server.ts reads them. None visible = INFO.
//
// OT3-942: --served-engine <12 hex>, else OPENTES3_SERVED_ENGINE: the engine build the deploy is
// about to serve (the engine image's /srv/engine-version.txt); the [engine] pin is judged against
// it. deploy-compose.sh passes the environment form, which an older image simply ignores.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../src/config';
import { onLog } from '../src/log';
import { checkConfig, formatReport, PROFILES, type Finding, type Profile } from '../src/configcheck';
import { envValue } from '../src/envnames';

export interface RunResult { code: number; findings: Finding[]; text: string }

/** Load `toml` (the file's text) through loadConfig in a scratch dir and check it. */
export function checkText(toml: string, o: { profile: Profile; phaseTablesDir?: string; contentList?: string[]; source?: string; env?: Record<string, string | undefined>; servedEngine?: string }): RunResult {
  const dir = mkdtempSync(join(tmpdir(), 'omw-check-config-'));
  const ignored: { event: string; fix?: string; keys?: string[] }[] = [];
  const unhook = onLog((e) => {
    if (e.event.startsWith('config.ignored_')) ignored.push({ event: e.event, fix: e['fix'] as string | undefined, keys: e['keys'] as string[] | undefined });
  });
  // The loader logs JSON to stdout; captured above, so keep it out of the report.
  const write = process.stdout.write.bind(process.stdout);
  const quiet = (chunk: unknown, ...rest: unknown[]): boolean =>
    typeof chunk === 'string' && chunk.startsWith('{"ts":') ? true : write(chunk as string, ...(rest as []));
  process.stdout.write = quiet as typeof process.stdout.write;
  try {
    writeFileSync(join(dir, 'config.toml'), toml, { mode: 0o600 });
    let cfg;
    try {
      cfg = loadConfig(dir);
    } catch (err) {
      const text = `config check: ${o.source ?? 'config'} (profile ${o.profile})\n\nERROR the loader refuses this file, the server would not boot: ${(err as Error).message}\n`;
      return { code: 2, findings: [{ rule: 'config.invalid', key: '(file)', severity: 'ERROR', reason: (err as Error).message }], text };
    }
    const findings = checkConfig(cfg, { profile: o.profile, phaseTablesDir: o.phaseTablesDir, contentList: o.contentList, ignored, env: o.env ?? process.env, servedEngine: o.servedEngine });
    const code = findings.some((f) => f.severity === 'ERROR') ? 1 : 0;
    return { code, findings, text: formatReport(findings, o.profile, o.source ?? 'config') };
  } finally {
    process.stdout.write = write;
    unhook();
    rmSync(dir, { recursive: true, force: true });
  }
}

const USAGE = 'usage: check-config <config.toml | -> [--profile playtest|production] [--phase-tables <dir>] [--served-engine <hash>] [--json]';

export function cli(argv: string[]): number {
  let file: string | undefined, profile: Profile = 'playtest', phase: string | undefined, contentListFile: string | undefined, asJson = false;
  let servedEngine = process.env['OPENTES3_SERVED_ENGINE'] || undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--profile') {
      const p = argv[++i] as Profile;
      if (!PROFILES.includes(p)) { console.error(USAGE); return 2; }
      profile = p;
    } else if (a === '--phase-tables') phase = argv[++i];
    else if (a === '--content-list') contentListFile = argv[++i];
    else if (a === '--served-engine') servedEngine = argv[++i];
    else if (a === '--json') asJson = true;
    else if (a === '-h' || a === '--help') { console.log(USAGE); return 0; }
    else if (file === undefined && (a === '-' || !a.startsWith('-'))) file = a;
    else { console.error(USAGE); return 2; }
  }
  if (file === undefined) { console.error(USAGE); return 2; }
  let text: string;
  try { text = readFileSync(file === '-' ? 0 : resolve(file), 'utf8'); } catch (err) { console.error(`check-config: cannot read ${file}: ${(err as Error).message}`); return 2; }
  const fallback = join(process.cwd(), 'phase-tables');
  const phaseTablesDir = phase ?? envValue('PHASE_TABLES') ?? (existsSync(fallback) ? fallback : undefined);
  let contentList: string[] | undefined;
  if (contentListFile) {
    try {
      contentList = readFileSync(resolve(contentListFile), 'utf8').split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim().replace(/^.*[\\/]/, '')).filter(Boolean);
    } catch (err) { console.error(`check-config: cannot read ${contentListFile}: ${(err as Error).message}`); return 2; }
  }
  const r = checkText(text, { profile, phaseTablesDir, contentList, servedEngine, source: file === '-' ? '(stdin)' : file });
  console.log(asJson ? JSON.stringify({ profile, findings: r.findings }, null, 2) : r.text);
  return r.code;
}

// The bundle's own URL and argv[1] are the same file; the name check keeps a bundle that
// inlines this module from running its cli (as in migrate-quest-facts).
export const isMainModule = (url: string, argv1: string | undefined): boolean =>
  url === pathToFileURL(argv1 ?? '').href && /(^|[\\/])check-config\.[cm]?[jt]s$/.test(argv1 ?? '');
if (isMainModule(import.meta.url, process.argv[1])) process.exitCode = cli(process.argv.slice(2));
