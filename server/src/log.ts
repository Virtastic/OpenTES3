// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Structured single-line JSON logging. No dep.
//
// Three sinks, all fed by the same call:
//   stdout      — what `docker compose logs` shows, and what a supervisor collects.
//   ring buffer — what the dashboard's live log view tails, with no disk read per poll.
//   file        — <dataDir>/logs/server.log, rotated. This is the one that survives a crash.
//                 Written off the event loop (logfile.ts, OT3-3495): a line is in it a moment later, not at once.
//
// The file sink is deliberately a plain rotating file rather than journald or the Windows
// event log: this ships to Linux, Windows and macOS hosts, and a file behaves identically on
// all three. Anything platform-native would work on one and silently do nothing on the others.

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { LogFile } from './logfile';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  ts: string;
  level: LogLevel;
  event: string;
  [field: string]: unknown;
}

const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

/**
 * FIELDS WHOSE VALUE MUST NEVER BE WRITTEN DOWN.
 *
 * Every sink here is durable in a way a variable is not: the file survives the crash it was
 * written to explain, the ring is served to anyone with the dashboard's log view, and stdout is
 * whatever the host's collector keeps forever. So a token that reaches log() is not a token
 * that was briefly visible — it is one that has been published to three places, and rotating
 * it is the only fix.
 *
 * Pattern-based rather than a list, and deliberately the same shape the settings page masks by
 * (net/admin/api-settings.ts): a list only fails closed while somebody remembers to extend it,
 * which is the wrong default for credentials. Matching on the NAME means the next field called
 * `...Token` is masked because of what it is called, not because it was remembered.
 */
const SECRET_FIELD = /pass|secret|token|apikey|api_key|webhook|credential|accesskey|access_key|authorization|cookie/i;
const REDACTED = '[redacted]';

/** Mask secret-looking fields, one level deep — which is how log fields are actually shaped. */
function redact(fields: Record<string, unknown>): Record<string, unknown> {
  let out: Record<string, unknown> | undefined;
  for (const [k, v] of Object.entries(fields)) {
    if (!SECRET_FIELD.test(k) || v === undefined || v === null || v === '') continue;
    out ??= { ...fields };
    out[k] = REDACTED;
  }
  return out ?? fields;
}

const minLevel: LogLevel = (process.env.LOG_LEVEL as LogLevel) in ORDER ? (process.env.LOG_LEVEL as LogLevel) : 'info';

// --- ring buffer ------------------------------------------------------------------------
// Sized for "what just happened" — a few minutes of a busy server. History beyond this is
// the file sink's job, so this stays small enough to never be a memory consideration.
const RING_SIZE = 2000;
const ring: LogEntry[] = [];

/**
 * Most recent entries, newest last, optionally filtered by an event-name prefix.
 *
 * The audit view is just this with filter='admin.' — the admin actions are already
 * structured log events, so a separate audit store would be a second copy of the truth.
 */
export function recentLogs(limit = 200, filter = ''): LogEntry[] {
  const matched = filter === '' ? ring : ring.filter((e) => e.event.startsWith(filter));
  return matched.slice(-Math.max(1, limit));
}

// --- file sink --------------------------------------------------------------------------
const MAX_BYTES = 8 * 1024 * 1024;
const KEEP = 5;
/** Lines waiting for the disk, at most. A quiet hour is far less; a client's biggest log post is 1 MB. */
const MAX_QUEUE = 16 * 1024 * 1024;
let logPath: string | undefined;
let sink: LogFile | undefined;
let failedOnce = false;
let hooked = false;

/** OT3-3495: everything logged so far into the file, NOW, on this thread. For the moments after which nobody may be left
 *  to write it: a crash (main.ts, gateway/main.ts) and every exit (enableFileLog hooks it). Never throws. */
export function flushLogSync(): void { sink?.flushSync(); }

/** OT3-3495: resolves when everything logged so far is in the file, or after `maxMs` with a disk that does not take it. */
export async function logSettled(maxMs = 2_000): Promise<void> {
  if (!sink) return;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([sink.settled(), new Promise<void>((r) => { timer = setTimeout(r, maxMs); })]);
  clearTimeout(timer);
}

/** Point the file sink at <dir>/logs/. Safe to call once at boot; no-op if it cannot. */
export function enableFileLog(dir: string): void {
  sink?.retire();
  sink = undefined;
  try {
    const logDir = join(dir, 'logs');
    mkdirSync(logDir, { recursive: true });
    logPath = join(logDir, 'server.log');
    sink = new LogFile(logPath, { maxBytes: MAX_BYTES, keep: KEEP, maxQueue: MAX_QUEUE, onError: writeFailed });
    // process.exit, an uncaught error and an event loop with nothing left to do all end here. SIGTERM ends in process.exit
    // (main.ts); a signal nobody handles, and SIGKILL, do not.
    if (!hooked) { hooked = true; process.on('exit', flushLogSync); }
  } catch (err) {
    logPath = undefined;
    // A read-only or missing data dir must not stop the server from running; stdout still
    // works and that is enough to diagnose why this failed.
    process.stdout.write(JSON.stringify({
      ts: new Date().toISOString(), level: 'warn', event: 'log.file_disabled', error: String(err),
    }) + '\n');
  }
}

// Report the first failure to stdout and then stay quiet: a full disk would otherwise
// turn every subsequent log call into two more lines of noise about the same problem.
function writeFailed(err: unknown): void {
  if (failedOnce) return;
  failedOnce = true;
  process.stdout.write(JSON.stringify({
    ts: new Date().toISOString(), level: 'error', event: 'log.file_write_failed', error: String(err),
  }) + '\n');
}

/** Read back the on-disk history the ring buffer has already dropped. (What still waits for the disk is in the ring.) */
export function readLogFile(limit = 500): LogEntry[] {
  if (!logPath || !existsSync(logPath)) return [];
  try {
    const lines = readFileSync(logPath, 'utf8').split('\n').filter((l) => l !== '');
    const out: LogEntry[] = [];
    for (const line of lines.slice(-limit)) {
      try { out.push(JSON.parse(line) as LogEntry); } catch { /* torn final line: skip */ }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * The dashboard's log view: the live ring, and when that is shorter than asked for, the
 * on-disk history behind it. The ring alone forgot everything on restart, which is exactly
 * when an operator reads the log — a game that crashed three times and backed off, a roll
 * that halted — and readLogFile existed without a single caller.
 */
export function logHistory(limit = 200, filter = ''): LogEntry[] {
  const live = recentLogs(limit, filter);
  if (live.length >= limit) return live;
  const seen = new Set(live.map((e) => e.ts + e.event));
  const older = readLogFile(limit * 4)
    .filter((e) => (filter === '' || e.event.startsWith(filter)) && !seen.has(e.ts + e.event));
  return [...older, ...live].slice(-limit);
}

/**
 * OT3-159: a bug report's slice of the log: every entry between `since` and `until` (epoch ms)
 * whose event starts with `filter` and whose JSON contains `text` (a character key, a name, a
 * cell), oldest first, across the current file AND its rotations (8 MB x 5), capped at `limit`
 * (the newest kept). Read on demand from disk; nothing is indexed.
 * Finding 2112: the search runs in the process that moves everybody (47 MB on the live server). So a few milliseconds at a
 * time and then the game's turn, newest file first, and no longer than SEARCH_MS in all.
 */
const SEARCH_MS = 10_000;
export async function logWindow(o: { since?: number; until?: number; filter?: string; text?: string; limit?: number }): Promise<LogEntry[]> {
  const limit = Math.min(Math.max(1, o.limit ?? 2000), 20_000);
  const text = (o.text ?? '').toLowerCase(), began = performance.now();
  await logSettled(); // OT3-3495: the newest lines may still wait for the disk
  let out: LogEntry[] = [];
  const take = (raw: string): void => {
    if (raw === '' || (text !== '' && !raw.toLowerCase().includes(text))) return; // before the parse: most lines end here
    let e: LogEntry;
    try { e = JSON.parse(raw) as LogEntry; } catch { return; } // torn line
    const t = Date.parse(e.ts);
    if ((o.since !== undefined && !(t >= o.since)) || (o.until !== undefined && !(t <= o.until))) return;
    if (o.filter && !e.event.startsWith(o.filter)) return;
    out.push(e);
    if (out.length > 2 * limit) out = out.slice(-limit);
  };
  // No file sink (tests, a read-only dir): the ring is all there is.
  if (!logPath) for (const e of ring) take(JSON.stringify(e));
  else for (const f of [logPath, ...Array.from({ length: KEEP }, (_, i) => `${logPath}.${i + 1}`)]) {
    const newer = out;
    if (newer.length >= limit || performance.now() - began > SEARCH_MS) break;
    out = [];
    const all = await readFile(f, 'utf8').catch(() => ''); // missing or unreadable: skip
    for (let at = 0, since = performance.now(); at < all.length && since - began < SEARCH_MS;) {
      const end = all.indexOf('\n', at), stop = end < 0 ? all.length : end;
      take(all.slice(at, stop));
      at = stop + 1;
      if (performance.now() - since > 4) { await new Promise((r) => setImmediate(r)); since = performance.now(); }
    }
    out = [...out, ...newer];
  }
  return out.slice(-limit);
}

/** The entries as somebody may read them who is not to see where players connect from: no `ip`, and only those whose rest holds `text`. */
export function withoutAddresses(entries: LogEntry[], text = ''): LogEntry[] {
  const needle = text.toLowerCase();
  return entries.map((e) => { const { ip: _ip, ...rest } = e as LogEntry & { ip?: unknown }; return rest as LogEntry; })
    .filter((e) => needle === '' || JSON.stringify(e).toLowerCase().includes(needle));
}

// --- subscribers ------------------------------------------------------------------------
// One tap for anything that wants to react to events the server already logs — currently
// the notifier (email/webhook on a ban, a console command, a config rollback). A subscriber
// rather than notifyEvent() calls at each site, because the alternative is remembering to
// add one every time a notable event is logged, and the ones people forget are exactly the
// ones worth being told about.
type Subscriber = (entry: LogEntry) => void;
const subscribers: Subscriber[] = [];

/** Returns an unsubscribe function. Throwing subscribers are isolated, never fatal. */
export function onLog(fn: Subscriber): () => void {
  subscribers.push(fn);
  return () => {
    const i = subscribers.indexOf(fn);
    if (i !== -1) subscribers.splice(i, 1);
  };
}

/** A command line tool prints its report on stdout: its log lines go beside it, or nobody can read the report (OT3-2732). */
let toStderr = false;
export function logToStderr(): void { toStderr = true; }

export function log(level: LogLevel, event: string, fields?: Record<string, unknown>): void {
  if (ORDER[level] < ORDER[minLevel]) return;
  const entry: LogEntry = {
    ts: new Date().toISOString(), level, event, ...(fields ? redact(fields) : undefined),
  };
  const line = JSON.stringify(entry);
  (toStderr ? process.stderr : process.stdout).write(line + '\n');

  ring.push(entry);
  if (ring.length > RING_SIZE) ring.splice(0, ring.length - RING_SIZE);

  for (const fn of subscribers) {
    // A broken notifier must never take down the thing it is reporting on, and must never
    // recurse: anything it logs about its own failure comes back through here.
    try { fn(entry); } catch { /* deliberately swallowed */ }
  }

  sink?.add(line); // never waits for the disk and never throws (logfile.ts)
}
