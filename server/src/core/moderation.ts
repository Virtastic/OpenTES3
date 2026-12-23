// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A4 moderation: a durable chat log and a player-report inbox.
//
// Chat already goes to stdout via log(), but stdout is the operator's stream: it is level
// filtered, interleaved with connection noise, and rotated by whatever supervises the
// process. An abuse report is worthless without the surrounding lines, so chat gets its own
// append-only stream under <dataDir>/logs/chat-YYYY-MM-DD.jsonl — one JSON object per line,
// rotated by UTC day, pruned to [moderation] retentionDays (default 14, matching the
// documented backup retention in README.md).
//
// Writes are appended through a single promise chain so lines can never interleave
// mid-record, and a failing append is LOGGED, never swallowed — a silently dead chat log is
// worse than no chat log, because an operator would believe they had evidence.

import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDb, tx } from '../persist/sqlite';
import { log } from '../log';
import { beat, guardedInterval } from './beat';

const MIGRATIONS = [
  {
    name: '001-moderation',
    up: (db: DatabaseSync) => {
      // tsMs alongside the ISO ts: every read is a time RANGE (last N minutes, older than
      // retention), and an integer compare is the thing an index can actually use.
      db.exec(`CREATE TABLE chat_lines (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        tsMs     INTEGER NOT NULL,
        ts       TEXT NOT NULL,
        playerId INTEGER NOT NULL,
        account  TEXT NOT NULL,
        name     TEXT NOT NULL,
        channel  TEXT NOT NULL,
        text     TEXT NOT NULL
      )`);
      db.exec('CREATE INDEX chat_lines_ts ON chat_lines (tsMs)');
      // Erasure and /chatlog both filter by person; without this they scan the whole log.
      db.exec('CREATE INDEX chat_lines_account ON chat_lines (account)');
      db.exec(`CREATE TABLE reports (
        file   TEXT PRIMARY KEY,   -- stable id, kept in the old filename shape
        tsMs   INTEGER NOT NULL,
        doc    TEXT NOT NULL       -- the ReportDoc as JSON
      )`);
      db.exec('CREATE INDEX reports_ts ON reports (tsMs)');
    },
  },
  {
    // OT3-188: a report is a work item (open -> assigned -> closed, with who has it), and
    // its context is read per person, so the account index carries the time too.
    name: '002-report-status',
    up: (db: DatabaseSync) => {
      db.exec("ALTER TABLE reports ADD COLUMN status TEXT NOT NULL DEFAULT 'open'");
      db.exec('ALTER TABLE reports ADD COLUMN assignee TEXT');
      db.exec('CREATE INDEX chat_lines_account_ts ON chat_lines (account, tsMs)');
    },
  },
  {
    // OT3-497: a quarantine is a stored decision with an end, not "any anomaly this process saw":
    // it outlives a restart, lifts itself at untilMs, and staff can list and lift it.
    name: '003-quarantine',
    up: (db: DatabaseSync) => {
      db.exec(`CREATE TABLE quarantine (
        account TEXT PRIMARY KEY,
        kind    TEXT NOT NULL,   -- the anomaly that started it (level_jump), or 'staff'
        sinceMs INTEGER NOT NULL,
        untilMs INTEGER NOT NULL
      )`);
    },
  },
  {
    // OT3-719: the names and texts of player-made records (spells, potions, enchanted items,
    // books), as typed, beside whether the word filter masked what others are shown.
    name: '004-record-texts',
    up: (db: DatabaseSync) => {
      db.exec(`CREATE TABLE record_texts (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        tsMs        INTEGER NOT NULL,
        account     TEXT NOT NULL,
        name        TEXT NOT NULL,   -- the character's name at the time
        kind        TEXT NOT NULL,   -- spell | potion | book | ...
        recordNetId TEXT NOT NULL,
        field       TEXT NOT NULL,   -- 'name' | 'text'
        text        TEXT NOT NULL,   -- as typed, first RECORD_TEXT_LOG_CHARS characters
        chars       INTEGER NOT NULL, -- the whole length
        masked      INTEGER NOT NULL  -- 1 when others are shown a filtered copy
      )`);
      db.exec('CREATE INDEX record_texts_account ON record_texts (account, id)');
    },
  },
];

export type ReportStatus = 'open' | 'assigned' | 'closed';

export interface ChatLine {
  ts: string; // ISO 8601, UTC
  playerId: number;
  account: string; // lower-cased account key
  name: string; // display casing at the time the line was sent
  channel: string; // 'say' | 'server' | 'whisper' | 'command' | 'elided' (OT3-583: a count of lines left out)
  text: string;
}

export interface ReportRow {
  id: number;
  file: string;
  doc: ReportDoc;
  status: ReportStatus;
  assignee: string | null;
}

export interface ReportDoc {
  ts: string;
  reporter: { id: number; name: string; account: string };
  target: { id: number | null; name: string; account: string | null; cellKey: string | null };
  reason: string;
  context: ChatLine[]; // what the reporter and target said in the minutes before the report
}

interface ModerationConfig {
  chatLog: boolean;
  retentionDays: number;
  contextLines: number;
}

const MAX_CONTEXT_SCAN_DAYS = 31; // bounds /chatlog work no matter what minutes it is given
const PRUNE_EVERY_MS = 3_600_000;
const DAY_MS = 86_400_000;
// OT3-497: a quarantine lifts itself after a day unless staff lift it sooner (or it is re-earned).
export const QUARANTINE_TTL_MS = DAY_MS;
const RING_DEPTH = 500;

// OT3-583: what one account may add to the DURABLE log. Every line a player types is recorded
// (whispers, say, party, commands), and the only bound was the connection's chat rate: 5 lines/s
// of 1024 characters is about 430 MB a day per spammer, kept for retentionDays. Each account
// now has a byte budget: LOG_BUDGET_BURST bytes at once, refilled at LOG_BUDGET_PER_HOUR (about
// 1.8 MB a day at most; conversation is a few KB an hour). A line past the budget is counted,
// not stored: one 'elided' row per LOG_ELIDED_ROW_MS says how many lines and bytes were left
// out, so a moderator still sees that (and when) the account flooded.
export const LOG_BUDGET_BURST = 256 * 1024;
export const LOG_BUDGET_PER_HOUR = 64 * 1024;
export const LOG_ELIDED_ROW_MS = 10 * 60_000;
const LOG_ROW_OVERHEAD = 96; // ts, name, channel and the row itself: an empty line is not free
interface LogBudget { tokens: number; at: number; gap?: { at: number; lines: number; bytes: number; rowId?: number } }

function dayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

// Anything a player can name ends up in a filename here: keep it to a set that cannot
// escape the directory or collide with the rotation glob.
function safeName(s: string): string {
  const cleaned = s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48);
  return cleaned.length > 0 ? cleaned : 'unknown';
}

// One line -> one JSON object. Parsing is per-line and tolerant: a torn last line (power
// loss mid-append) must not cost the operator the whole day's log.
function parseLines(raw: string): ChatLine[] {
  const out: ChatLine[] = [];
  for (const line of raw.split('\n')) {
    if (line.length === 0) continue;
    try {
      const doc = JSON.parse(line) as ChatLine;
      if (typeof doc.ts === 'string' && typeof doc.text === 'string') out.push(doc);
    } catch {
      // A torn line is expected at most once, at the tail; count it rather than throwing.
      log('warn', 'chatlog.bad_line', { chars: line.length });
    }
  }
  return out;
}

export class ChatLog {
  private readonly db: DatabaseSync;
  private readonly ring: ChatLine[] = [];
  private queue: Promise<void> = Promise.resolve();
  private readonly budgets = new Map<string, LogBudget>(); // OT3-583, by account

  constructor(
    dataDir: string,
    private readonly cfg: ModerationConfig,
  ) {
    this.db = openDb(join(dataDir, 'moderation.db'), MIGRATIONS);
    // At boot, for a server restarted more often than Moderation's hourly timer fires; the timer
    // is for one that stays up (finding 670).
    this.pruneSoon();
  }

  /** Queued behind the pending writes. Nothing to do with the chat log off, as before. */
  pruneSoon(): void {
    if (this.cfg.chatLog) this.enqueue(() => this.prune());
  }

  private enqueue(fn: () => Promise<void>): void {
    this.queue = this.queue.then(fn).catch((err) => {
      log('error', 'chatlog.write_failed', { error: String(err) });
    });
  }

  private insert(line: ChatLine): void {
    this.db
      .prepare(`INSERT INTO chat_lines (tsMs, ts, playerId, account, name, channel, text)
                VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(Date.parse(line.ts), line.ts, line.playerId, line.account, line.name, line.channel, line.text);
  }

  // Synchronous by design: the in-memory context ring must contain the line BEFORE the
  // /report that follows it in the same tick can read the ring.
  record(line: ChatLine): void {
    this.ring.push(line);
    // OT3-188: deeper than contextLines so a per-person filter still finds their lines
    // when the durable log is off.
    if (this.ring.length > Math.max(this.cfg.contextLines, RING_DEPTH)) this.ring.shift();
    if (!this.cfg.chatLog) return;
    if (!this.withinBudget(line)) return;
    this.enqueue(async () => this.insert(line));
  }

  // OT3-583: true when the line fits the account's byte budget. A line that does not is counted
  // on the account's current 'elided' row (written once, then updated in place: the row does not
  // grow with the flood). The clock is the line's own ts, as for the row.
  private withinBudget(line: ChatLine): boolean {
    const now = Date.parse(line.ts);
    const cost = Buffer.byteLength(line.text) + LOG_ROW_OVERHEAD;
    let b = this.budgets.get(line.account);
    if (!b) {
      // ponytail: one entry per account that ever typed; drop the refilled ones past 10k.
      if (this.budgets.size > 10_000) {
        for (const [k, v] of this.budgets) {
          if ((now - v.at) * LOG_BUDGET_PER_HOUR / 3_600_000 + v.tokens >= LOG_BUDGET_BURST) this.budgets.delete(k);
        }
      }
      b = { tokens: LOG_BUDGET_BURST, at: now };
      this.budgets.set(line.account, b);
    }
    if (now > b.at) {
      b.tokens = Math.min(LOG_BUDGET_BURST, b.tokens + (now - b.at) * LOG_BUDGET_PER_HOUR / 3_600_000);
      b.at = now;
    }
    if (b.tokens >= cost) {
      b.tokens -= cost;
      return true;
    }
    if (!b.gap || now - b.gap.at >= LOG_ELIDED_ROW_MS) b.gap = { at: now, lines: 0, bytes: 0 };
    const gap = b.gap;
    gap.lines += 1;
    gap.bytes += Buffer.byteLength(line.text);
    const text = `[${gap.lines} line(s), ${gap.bytes} bytes not logged: over this account's log budget]`;
    this.enqueue(async () => {
      if (gap.rowId === undefined) {
        const r = this.db
          .prepare(`INSERT INTO chat_lines (tsMs, ts, playerId, account, name, channel, text)
                    VALUES (?, ?, ?, ?, ?, 'elided', ?)`)
          .run(now, line.ts, line.playerId, line.account, line.name, text);
        gap.rowId = Number(r.lastInsertRowid);
      } else {
        this.db.prepare('UPDATE chat_lines SET text = ? WHERE id = ?').run(text, gap.rowId);
      }
    });
    return false;
  }

  // Last N lines seen by THIS process.
  context(): ChatLine[] {
    return this.ring.slice(-this.cfg.contextLines);
  }

  // OT3-188: report context is what THESE people said (reporter and target), on every
  // channel, over the last `minutes` -- not whoever happened to be talking in the ring.
  // The ring answers when the durable log is off (or for lines this process has not
  // flushed yet; drain() covers those when it is on).
  async contextFor(accounts: readonly string[], minutes = 30): Promise<ChatLine[]> {
    const want = [...new Set(accounts.map((a) => a.toLowerCase()))];
    const n = this.cfg.contextLines;
    if (!this.cfg.chatLog) return this.ring.filter((l) => want.includes(l.account)).slice(-n);
    await this.drain();
    const rows = this.db
      .prepare(`SELECT ts, playerId, account, name, channel, text FROM chat_lines
                WHERE account IN (${want.map(() => '?').join(',')}) AND tsMs >= ?
                ORDER BY id DESC LIMIT ?`)
      .all(...want, Date.now() - minutes * 60_000, n) as unknown as ChatLine[];
    return rows.reverse();
  }

  // Lets a caller (tests, /chatlog) observe everything recorded so far.
  drain(): Promise<void> {
    return this.queue;
  }

  // Reads back the last `minutes` of chat, optionally for one player. Backed by the table
  // rather than the ring so it still answers after a restart.
  async readRecent(minutes: number, nameFilter?: string): Promise<ChatLine[]> {
    await this.drain();
    // The scan is still bounded the way the day-file version was: a caller asking for a
    // year of chat must not be able to pull the whole table into memory.
    const cutoff = Math.max(
      Date.now() - minutes * 60_000,
      Date.now() - MAX_CONTEXT_SCAN_DAYS * DAY_MS,
    );
    const want = nameFilter?.toLowerCase();
    const rows = (
      want === undefined
        ? this.db
            .prepare(`SELECT ts, playerId, account, name, channel, text FROM chat_lines
                      WHERE tsMs >= ? ORDER BY id`)
            .all(cutoff)
        : this.db
            .prepare(`SELECT ts, playerId, account, name, channel, text FROM chat_lines
                      WHERE tsMs >= ? AND (LOWER(name) = ? OR account = ?) ORDER BY id`)
            .all(cutoff, want, want)
    ) as unknown as ChatLine[];
    return rows;
  }

  async prune(): Promise<void> {
    // Retention is counted in whole UTC DAYS, not exact milliseconds — that is the documented
    // policy (it matches the backup retention in README.md) and it is what the day-file
    // version enforced by comparing date strings. Flooring to the UTC midnight of the oldest
    // kept day preserves it: a line from exactly retentionDays ago survives its whole day
    // instead of being cut at the wall-clock instant the prune happens to run.
    const cutoff = Date.parse(dayKey(Date.now() - this.cfg.retentionDays * DAY_MS));
    const r = this.db.prepare('DELETE FROM chat_lines WHERE tsMs < ?').run(cutoff);
    if (Number(r.changes) > 0) log('info', 'chatlog.pruned', { lines: Number(r.changes) });
  }
}

export interface QuarantineRow { account: string; kind: string; sinceMs: number; untilMs: number }

// OT3-497: QUARANTINE, persisted with an expiry. Read straight from the db on every check (a
// point lookup per drop / container put) so every process sharing moderation.db agrees.
export class QuarantineStore {
  constructor(private readonly db: DatabaseSync) {}

  /** Start (or extend) a quarantine; never shortens one already running. */
  put(account: string, kind: string, ttlMs: number, now = Date.now()): QuarantineRow {
    const cur = this.get(account, now);
    const untilMs = Math.max(cur?.untilMs ?? 0, now + ttlMs);
    const row = { account, kind: cur?.kind ?? kind, sinceMs: cur?.sinceMs ?? now, untilMs };
    this.db.prepare('INSERT OR REPLACE INTO quarantine (account, kind, sinceMs, untilMs) VALUES (?, ?, ?, ?)')
      .run(row.account, row.kind, row.sinceMs, row.untilMs);
    return row;
  }

  /** The live quarantine of an account; an expired one is deleted on read. */
  get(account: string, now = Date.now()): QuarantineRow | undefined {
    const r = this.db.prepare('SELECT account, kind, sinceMs, untilMs FROM quarantine WHERE account = ?').get(account) as
      QuarantineRow | undefined;
    if (!r) return undefined;
    if (r.untilMs <= now) { this.lift(account); return undefined; }
    return { account: r.account, kind: r.kind, sinceMs: Number(r.sinceMs), untilMs: Number(r.untilMs) };
  }

  list(now = Date.now()): QuarantineRow[] {
    this.db.prepare('DELETE FROM quarantine WHERE untilMs <= ?').run(now);
    return (this.db.prepare('SELECT account, kind, sinceMs, untilMs FROM quarantine ORDER BY sinceMs DESC').all() as unknown as QuarantineRow[])
      .map((r) => ({ account: r.account, kind: r.kind, sinceMs: Number(r.sinceMs), untilMs: Number(r.untilMs) }));
  }

  lift(account: string): boolean {
    return Number(this.db.prepare('DELETE FROM quarantine WHERE account = ?').run(account).changes) > 0;
  }
}

// OT3-719: PLAYER-MADE RECORD TEXTS, for staff. A custom spell, potion, enchanted item or book
// carries a name (and a book its text) that other players are shown, so it is chat by another
// route: the word filter masks it at RecordCreate (m7.ts) and the text as typed is kept here,
// where /records lists an account's. Bounded per account (RECORD_TEXTS_PER_ACCOUNT newest rows;
// an account mints at most 1,000 records) and per row (a book's text is cut to
// RECORD_TEXT_LOG_CHARS, its length kept). Not pruned by age: an item outlives the chat retention.
export const RECORD_TEXT_LOG_CHARS = 4096;
export const RECORD_TEXTS_PER_ACCOUNT = 2000;

export interface RecordTextRow {
  tsMs: number;
  account: string;
  name: string;
  kind: string;
  recordNetId: string;
  field: 'name' | 'text';
  text: string;
  chars: number;
  masked: boolean;
}

export class RecordTextStore {
  constructor(private readonly db: DatabaseSync) {}

  record(rows: readonly Omit<RecordTextRow, 'chars'>[]): void {
    if (rows.length === 0) return;
    const ins = this.db.prepare(`INSERT INTO record_texts (tsMs, account, name, kind, recordNetId, field, text, chars, masked)
                                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const accounts = new Set<string>();
    tx(this.db, () => {
      for (const r of rows) {
        ins.run(r.tsMs, r.account, r.name, r.kind, r.recordNetId, r.field,
          r.text.slice(0, RECORD_TEXT_LOG_CHARS), r.text.length, r.masked ? 1 : 0);
        accounts.add(r.account);
      }
      for (const a of accounts) {
        this.db.prepare(`DELETE FROM record_texts WHERE account = ? AND id <= (
                           SELECT id FROM record_texts WHERE account = ? ORDER BY id DESC LIMIT 1 OFFSET ?)`)
          .run(a, a, RECORD_TEXTS_PER_ACCOUNT);
      }
    });
  }

  /** An account's record texts, newest first. */
  listFor(account: string, limit = 50): RecordTextRow[] {
    const n = Number.isFinite(limit) ? Math.max(1, Math.min(500, Math.trunc(limit))) : 50;
    return (this.db.prepare(`SELECT tsMs, account, name, kind, recordNetId, field, text, chars, masked
                             FROM record_texts WHERE account = ? ORDER BY id DESC LIMIT ?`)
      .all(account.toLowerCase(), n) as unknown as (Omit<RecordTextRow, 'masked'> & { masked: number })[])
      .map((r) => ({ ...r, tsMs: Number(r.tsMs), chars: Number(r.chars), field: r.field, masked: Number(r.masked) === 1 }));
  }
}

export class ReportStore {
  private readonly db: DatabaseSync;
  /** The moderation db, shared with the quarantine table (OT3-497). */
  get handle(): DatabaseSync { return this.db; }

  constructor(
    dataDir: string,
    private readonly retentionDays: number,
  ) {
    this.db = openDb(join(dataDir, 'moderation.db'), MIGRATIONS);
  }

  // Returns the report's id. Kept in the old filename shape so existing callers, admin output
  // and tests still have a stable, human-readable handle for one report.
  async write(doc: ReportDoc): Promise<string> {
    const file = `${doc.ts.replace(/[:.]/g, '-')}-${safeName(doc.reporter.name)}.json`;
    this.db
      .prepare('INSERT OR REPLACE INTO reports (file, tsMs, doc) VALUES (?, ?, ?)')
      .run(file, Date.parse(doc.ts), JSON.stringify(doc));
    return file;
  }

  // Newest first. A single unreadable report must not hide every other one, so a bad row is
  // logged and skipped rather than failing the whole listing. `id` is the short handle staff
  // type (/triage 12 close); `file` stays for callers that already key on it.
  async list(limit = 20, status?: ReportStatus): Promise<ReportRow[]> {
    const capped = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : -1;
    const rows = this.db
      .prepare(`SELECT rowid AS id, file, doc, status, assignee FROM reports
                ${status ? 'WHERE status = ?' : ''} ORDER BY file DESC LIMIT ?`)
      .all(...(status ? [status] : []), capped === -1 ? -1 : capped) as
        { id: number; file: string; doc: string; status: ReportStatus; assignee: string | null }[];
    const out: ReportRow[] = [];
    for (const r of rows) {
      try {
        out.push({ id: r.id, file: r.file, doc: JSON.parse(r.doc) as ReportDoc, status: r.status, assignee: r.assignee });
      } catch (err) {
        log('warn', 'reports.unreadable', { file: r.file, error: String(err) });
      }
    }
    return out;
  }

  // OT3-188: false when there is no such report. Closing keeps the assignee: "who closed it".
  setStatus(id: number, status: ReportStatus, assignee?: string): boolean {
    const r = status === 'open'
      ? this.db.prepare("UPDATE reports SET status = 'open', assignee = NULL WHERE rowid = ?").run(id)
      : this.db.prepare('UPDATE reports SET status = ?, assignee = COALESCE(?, assignee) WHERE rowid = ?')
        .run(status, assignee ?? null, id);
    return Number(r.changes) > 0;
  }

  async prune(): Promise<void> {
    const cutoff = Date.now() - this.retentionDays * DAY_MS;
    const r = this.db.prepare('DELETE FROM reports WHERE tsMs < ?').run(cutoff);
    if (Number(r.changes) > 0) log('info', 'reports.pruned', { reports: Number(r.changes) });
  }
}

// OT3-188: the dashboard's row. The original four fields keep their shape; id, status,
// assignee and context are additive (the old mapping dropped the context entirely).
export function reportView(r: ReportRow): {
  id: number; ts: string; reporter: string; target: string; cell: string | null; reason: string;
  status: ReportStatus; assignee: string | null; context: { ts: string; name: string; channel: string; text: string }[];
} {
  return {
    id: r.id, ts: r.doc.ts, reporter: r.doc.reporter.name, target: r.doc.target.name, cell: r.doc.target.cellKey ?? null, reason: r.doc.reason,
    status: r.status, assignee: r.assignee,
    context: (r.doc.context ?? []).map(({ ts, name, channel, text }) => ({ ts, name, channel, text })),
  };
}

export class Moderation {
  readonly chat: ChatLog;
  readonly reports: ReportStore;
  readonly quarantine: QuarantineStore;
  /** OT3-719: player-made record names and texts, for /records. */
  readonly recordTexts: RecordTextStore;
  // Phase 3.6: per-account anomaly tallies (implausible movement, capped hits, refused
  // content). In memory by design — this is a LIVE signal a moderator reads next to the
  // report queue ("this account tripped the speed envelope 400 times this session"), not
  // evidence to keep forever about someone who may simply have had a bad connection.
  private readonly anomalies = new Map<string, Map<string, number>>();

  noteAnomaly(accountKey: string, kind: string): void {
    const forAccount = this.anomalies.get(accountKey) ?? new Map<string, number>();
    forAccount.set(kind, (forAccount.get(kind) ?? 0) + 1);
    this.anomalies.set(accountKey, forAccount);
    // OT3-497: an anomaly with no honest path quarantines the account, persisted with an expiry.
    if (this.quarantineKinds.has(kind)) {
      const row = this.quarantine.put(accountKey, kind, this.quarantineTtlMs);
      log('warn', 'moderation.quarantined', { account: accountKey, kind, until: new Date(row.untilMs).toISOString() });
    }
  }

  // OT3-497: which anomaly kinds quarantine, and for how long (server.ts sets both).
  private quarantineKinds = new Set<string>();
  private quarantineTtlMs = QUARANTINE_TTL_MS;
  setQuarantinePolicy(kinds: readonly string[], ttlMs = QUARANTINE_TTL_MS): void {
    this.quarantineKinds = new Set(kinds);
    this.quarantineTtlMs = ttlMs;
  }
  isQuarantined(accountKey: string, now = Date.now()): boolean {
    return this.quarantine.get(accountKey, now) !== undefined;
  }

  anomaliesFor(accountKey: string): Record<string, number> {
    return Object.fromEntries(this.anomalies.get(accountKey) ?? []);
  }

  allAnomalies(): Record<string, Record<string, number>> {
    return Object.fromEntries([...this.anomalies].map(([k, v]) => [k, Object.fromEntries(v)]));
  }

  forgetAnomalies(accountKey: string): void {
    this.anomalies.delete(accountKey);
  }

  constructor(dataDir: string, cfg: ModerationConfig) {
    this.chat = new ChatLog(dataDir, cfg);
    this.reports = new ReportStore(dataDir, cfg.retentionDays);
    this.quarantine = new QuarantineStore(this.reports.handle);
    this.recordTexts = new RecordTextStore(this.reports.handle);
    const pruneReports = (): void => {
      void this.reports.prune().catch((err) => log('error', 'reports.prune_failed', { error: String(err) }));
    };
    pruneReports();
    // Finding 670: a world that stays up for weeks kept what players wrote past retentionDays,
    // until the next deploy. Hourly; a run after the db is gone is caught where each logs.
    guardedInterval('retention', beat({ pruneChat: () => this.chat.pruneSoon(), pruneReports }), PRUNE_EVERY_MS).unref();
  }

  // Called on the close path so a shutdown cannot truncate the evidence trail.
  flush(): Promise<void> {
    return this.chat.drain();
  }
}
