// OT3-183: the durable staff-action audit. One row per command through Admin.exec (the one
// gate every operator command passes), refusals included: who, what, on whom, with which
// args, why, and how it ended. The log ring stays for "what just happened"; this answers
// "who did this and why" after a restart.

import type { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { openDb } from '../persist/sqlite';

// OT3-295: the outcome is explicit and one of three. Before, a command that REFUSED inside its
// own body (the target outranks you, no such character, bad arguments) was written as 'ok' with
// the refusal only in `result`. `why` says which path: minrank | veto | outrank (refused);
// args | notfound | unavailable | invalid | exception (error); '' for ok.
export type AuditOutcome = 'ok' | 'refused' | 'error';
export const AUDIT_OUTCOMES: readonly AuditOutcome[] = ['ok', 'refused', 'error'];

export interface AuditRow {
  ts: number;
  actor: string;       // account key
  actorName: string;
  cmd: string;
  target: string;      // the resolved target's key (character key, account key, IP), else the first arg
  args: string;        // every arg, space-joined, capped (the exact list is fields.args)
  reason: string;      // the reason the actor gave ('' when the command takes none)
  outcome: AuditOutcome;
  result: string;      // what the actor was told, capped
  /** OT3-295: the target's character key / account key, and its name AT THE TIME. */
  targetKey?: string;
  targetName?: string;
  why?: string;
  /** OT3-295: { args: string[], ...what the command changed }, JSON in the table. */
  fields?: Record<string, unknown>;
}

const CAP = 500;
const FIELDS_CAP = 16384;
// OT3-277: the result keeps what a fact clear removed (enough to undo by hand), so it is longer.
const RESULT_CAP = 8192;

export class AdminAudit {
  private readonly db: DatabaseSync;
  constructor(dataDir: string) {
    this.db = openDb(join(dataDir, 'admin_audit.db'), [{
      name: '001-admin-audit',
      up: (db: DatabaseSync) => db.exec(`CREATE TABLE admin_audit (
        rowid INTEGER PRIMARY KEY, ts INTEGER NOT NULL, actor TEXT NOT NULL, actor_name TEXT NOT NULL,
        cmd TEXT NOT NULL, target TEXT NOT NULL, args TEXT NOT NULL, reason TEXT NOT NULL,
        outcome TEXT NOT NULL, result TEXT NOT NULL);
        CREATE INDEX admin_audit_ts ON admin_audit (ts)`),
    }, {
      // OT3-295: target key + name at the time, the refusal path, structured fields. Old rows
      // stay readable: 'vetoed' becomes refused/veto, 'failed' error/exception, an old
      // 'refused' was always the minimum-rank gate.
      name: '002-admin-audit-outcome',
      up: (db: DatabaseSync) => db.exec(`ALTER TABLE admin_audit ADD COLUMN target_key TEXT NOT NULL DEFAULT '';
        ALTER TABLE admin_audit ADD COLUMN target_name TEXT NOT NULL DEFAULT '';
        ALTER TABLE admin_audit ADD COLUMN why TEXT NOT NULL DEFAULT '';
        ALTER TABLE admin_audit ADD COLUMN fields TEXT NOT NULL DEFAULT '{}';
        UPDATE admin_audit SET outcome = 'refused', why = 'veto' WHERE outcome = 'vetoed';
        UPDATE admin_audit SET outcome = 'error', why = 'exception' WHERE outcome = 'failed';
        UPDATE admin_audit SET why = 'minrank' WHERE outcome = 'refused' AND why = '';
        UPDATE admin_audit SET target_key = target WHERE target_key = '';
        CREATE INDEX admin_audit_outcome ON admin_audit (outcome, ts)`),
    }]);
  }

  write(r: AuditRow): void {
    let fields = JSON.stringify(r.fields ?? {});
    if (fields.length > FIELDS_CAP) fields = JSON.stringify({ truncated: true, head: fields.slice(0, FIELDS_CAP - 64) });
    this.db.prepare(`INSERT INTO admin_audit (ts, actor, actor_name, cmd, target, args, reason, outcome, result,
      target_key, target_name, why, fields) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(r.ts, r.actor, r.actorName, r.cmd,
      r.target.slice(0, CAP), r.args.slice(0, CAP), r.reason.slice(0, CAP), r.outcome, r.result.slice(0, RESULT_CAP),
      (r.targetKey ?? r.target).slice(0, CAP), (r.targetName ?? '').slice(0, CAP), r.why ?? '', fields);
  }

  /** Newest first; `outcome` / `cmd` filter (the dashboard's Audit page). */
  recent(limit = 100, filter: { outcome?: AuditOutcome; cmd?: string; before?: number } = {}): AuditRow[] {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (filter.outcome) { where.push('outcome = ?'); params.push(filter.outcome); }
    if (filter.cmd) { where.push('cmd = ?'); params.push(filter.cmd); }
    if (filter.before !== undefined) { where.push('rowid < ?'); params.push(filter.before); }
    const rows = this.db.prepare(`SELECT rowid AS id, ts, actor, actor_name AS actorName, cmd, target, args, reason, outcome,
      result, target_key AS targetKey, target_name AS targetName, why, fields
      FROM admin_audit ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY rowid DESC LIMIT ?`)
      .all(...params, limit) as unknown as (Omit<AuditRow, 'fields'> & { id: number; fields: string })[];
    return rows.map((r) => {
      let fields: Record<string, unknown> = {};
      try { fields = JSON.parse(r.fields) as Record<string, unknown>; } catch { /* keep {} */ }
      return { ...r, fields };
    });
  }
}

// OT3-186: who logged in when, as which character, from where. Shared dir (one table for
// every world) so an alt on another world still shows up. Rows older than LOGIN_RETENTION_MS
// are pruned on write, at most once an hour.
export const LOGIN_RETENTION_MS = 90 * 86_400_000;
const PRUNE_EVERY_MS = 3_600_000;

export interface LoginRow { ts: number; account: string; character: string; ip: string }

export class LoginLog {
  private readonly db: DatabaseSync;
  private prunedAt = 0;
  constructor(dir: string) {
    this.db = openDb(join(dir, 'logins.db'), [{
      name: '001-logins',
      up: (db: DatabaseSync) => db.exec(`CREATE TABLE logins (
        ts INTEGER NOT NULL, account TEXT NOT NULL, character TEXT NOT NULL, ip TEXT NOT NULL);
        CREATE INDEX logins_account ON logins (account, ts);
        CREATE INDEX logins_ip ON logins (ip);
        CREATE INDEX logins_ts ON logins (ts)`),
    }]);
  }

  record(account: string, character: string, ip: string, now = Date.now()): void {
    this.db.prepare('INSERT INTO logins (ts, account, character, ip) VALUES (?, ?, ?, ?)')
      .run(now, account.toLowerCase(), character, ip);
    if (now - this.prunedAt >= PRUNE_EVERY_MS) {
      this.prunedAt = now;
      this.db.prepare('DELETE FROM logins WHERE ts < ?').run(now - LOGIN_RETENTION_MS);
    }
  }

  recent(account: string, limit = 10): LoginRow[] {
    return this.db.prepare('SELECT ts, account, character, ip FROM logins WHERE account = ? ORDER BY ts DESC LIMIT ?')
      .all(account.toLowerCase(), limit) as unknown as LoginRow[];
  }

  /** OT3-192: addresses more than one account logged in from since `since`, busiest first. */
  sharedIps(since: number, limit = 20): { ip: string; accounts: string[]; last: number }[] {
    const rows = this.db.prepare(`SELECT ip, GROUP_CONCAT(DISTINCT account) AS accts, MAX(ts) AS last
      FROM logins WHERE ts >= ? GROUP BY ip HAVING COUNT(DISTINCT account) > 1
      ORDER BY COUNT(DISTINCT account) DESC, last DESC LIMIT ?`).all(since, limit) as unknown as { ip: string; accts: string; last: number }[];
    return rows.map((r) => ({ ip: r.ip, accounts: r.accts.split(','), last: r.last }));
  }

  /** Other accounts seen on any address this account used, with the shared address. */
  sharingIp(account: string, limit = 20): { account: string; ip: string }[] {
    return this.db.prepare(`SELECT DISTINCT o.account AS account, o.ip AS ip FROM logins o
      WHERE o.ip IN (SELECT ip FROM logins WHERE account = ?) AND o.account <> ? LIMIT ?`)
      .all(account.toLowerCase(), account.toLowerCase(), limit) as unknown as { account: string; ip: string }[];
  }
}
