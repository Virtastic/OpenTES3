// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-650: the mail table (players.db migration 006-mail). Every write that moves items in or
// out of a letter's escrow takes the db handle it is GIVEN, so the caller runs it inside the
// same transaction as the character doc (PlayerStore.batchWith): the escrow and the pack are
// one commit. Reads and the item-free writes (seen, delete, expiry) run on their own.
import type { DatabaseSync } from 'node:sqlite';
import type { Item, States } from '../core/trade';
import type { StolenEntry } from '../core/stolen';

/** What a letter holds: the items, the per-stack states and stolen marks that left with them. `waits` (OT3-3804): the
 *  sender's engine has not said yet that it gave them up; such a letter is in nobody's box (`waits` below). */
export interface Escrow { items: Item[]; states?: States; stolen?: StolenEntry[]; waits?: true }

/** OT3-3804: not sent yet. One that went back to its sender waits for nobody. */
export const waits = (m: Pick<MailRow, 'escrow' | 'returned'>): boolean => m.escrow?.waits === true && !m.returned;
const WAITS = "returned = 0 AND escrow IS NOT NULL AND json_extract(escrow, '$.waits') IS 1";

export interface MailRow {
  id: number;
  toChar: string; toName: string;
  fromChar: string; fromName: string;
  sentAt: number; expiresAt?: number;
  subject: string; body: string;
  escrow?: Escrow;
  returned: boolean; seen: boolean;
}

export type NewMail = Omit<MailRow, 'id' | 'returned' | 'seen'>;

interface Raw {
  id: number; to_char: string; to_name: string; from_char: string; from_name: string;
  sent_at: number; expires_at: number | null; subject: string; body: string;
  escrow: string | null; returned: number; seen: number;
}

function fromRaw(r: Raw): MailRow {
  let escrow: Escrow | undefined;
  if (r.escrow !== null) {
    try { escrow = JSON.parse(r.escrow) as Escrow; } catch { escrow = { items: [] }; }
  }
  return {
    id: r.id, toChar: r.to_char, toName: r.to_name, fromChar: r.from_char, fromName: r.from_name,
    sentAt: r.sent_at, ...(r.expires_at !== null ? { expiresAt: r.expires_at } : {}),
    subject: r.subject, body: r.body, ...(escrow ? { escrow } : {}),
    returned: r.returned !== 0, seen: r.seen !== 0,
  };
}

export class MailStore {
  constructor(private readonly db: DatabaseSync) {}

  /** Inserts a letter on `db` (the caller's transaction). Returns its id. */
  insert(db: DatabaseSync, m: NewMail): number {
    const escrow = m.escrow && m.escrow.items.length > 0 ? JSON.stringify(m.escrow) : null;
    return Number(db.prepare(`INSERT INTO mail (to_char, to_name, from_char, from_name, sent_at, expires_at,
      subject, body, escrow) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(m.toChar, m.toName, m.fromChar, m.fromName, m.sentAt, m.expiresAt ?? null, m.subject, m.body, escrow)
      .lastInsertRowid);
  }

  /** Empties letter `id`'s escrow on `db` (the caller's transaction), only if `toChar` holds it
   *  and it still carries items. Throws otherwise, so the transaction rolls back: a second
   *  collect (another tab, another process, a replay) can never credit the items twice. */
  takeEscrow(db: DatabaseSync, id: number, toChar: string): void {
    const n = Number(db.prepare('UPDATE mail SET escrow = NULL, seen = 1 WHERE id = ? AND to_char = ? AND escrow IS NOT NULL')
      .run(id, toChar).changes);
    if (n !== 1) throw new Error('mail.escrow_gone');
  }

  get(id: number): MailRow | undefined {
    const r = this.db.prepare('SELECT * FROM mail WHERE id = ?').get(id) as Raw | undefined;
    return r ? fromRaw(r) : undefined;
  }

  /** A character's mailbox, newest first. */
  inbox(toChar: string, limit = 100): MailRow[] {
    return (this.db.prepare(`SELECT * FROM mail WHERE to_char = ? AND NOT (${WAITS}) ORDER BY id DESC LIMIT ?`).all(toChar, limit) as unknown as Raw[])
      .map(fromRaw);
  }

  /** OT3-3804: the engine gave the goods up: the letter goes out. False when it is no longer waiting. */
  goesOut(id: number): boolean {
    return Number(this.db.prepare(`UPDATE mail SET escrow = json_remove(escrow, '$.waits') WHERE id = ? AND ${WAITS}`).run(id).changes) === 1;
  }

  /** OT3-3804: a letter that never went out, or came back meanwhile, ends on `db` (the caller's transaction: its goods go
   *  into its sender's record there). Throws when it is not `sender`'s to take back. */
  takeBack(db: DatabaseSync, id: number, sender: string): void {
    const n = Number(db.prepare(`DELETE FROM mail WHERE id = ? AND escrow IS NOT NULL
      AND ((from_char = ? AND ${WAITS}) OR (to_char = ? AND returned = 1))`).run(id, sender, sender).changes);
    if (n !== 1) throw new Error('mail.escrow_gone');
  }

  /** OT3-3804: letters still waiting that were written before `before` (their server went down in between). */
  waitingSince(before: number): number[] {
    return (this.db.prepare(`SELECT id FROM mail WHERE ${WAITS} AND sent_at <= ? LIMIT 500`).all(before) as { id: number }[]).map((r) => r.id);
  }

  /** What lies in the box, and what `from` have on its way there: a letter that waits (OT3-3804) is not in the box, so it
   *  counts against its own writer alone. */
  count(toChar: string, from: string[] = []): number {
    return (this.db.prepare(`SELECT count(*) AS n FROM mail WHERE to_char = ? AND (NOT (${WAITS}) OR from_char IN (SELECT value FROM json_each(?)))`)
      .get(toChar, JSON.stringify(from)) as { n: number }).n;
  }

  /** Letters these characters wrote that still lie there (what came back to its sender is not one). */
  countFrom(toChar: string, fromChars: string[]): number {
    return (this.db.prepare('SELECT count(*) AS n FROM mail WHERE to_char = ? AND returned = 0 AND from_char IN (SELECT value FROM json_each(?))')
      .get(toChar, JSON.stringify(fromChars)) as { n: number }).n;
  }

  unseen(toChar: string): number {
    return (this.db.prepare('SELECT count(*) AS n FROM mail WHERE to_char = ? AND seen = 0').get(toChar) as { n: number }).n;
  }

  /** Letters `fromChar` sent at or after `since` (the send rate), returns not counted. */
  sentSince(fromChar: string, since: number): number {
    return (this.db.prepare('SELECT count(*) AS n FROM mail WHERE from_char = ? AND sent_at >= ? AND returned = 0')
      .get(fromChar, since) as { n: number }).n;
  }

  /** Everything in the box; what still waits (OT3-3804) is not in it, and comes as new. */
  markSeen(toChar: string): void {
    this.db.prepare(`UPDATE mail SET seen = 1 WHERE to_char = ? AND seen = 0 AND NOT (${WAITS})`).run(toChar);
  }

  /** Deletes an EMPTY letter (no escrow) of `toChar`. False when it is not theirs or still holds items. */
  deleteEmpty(id: number, toChar: string): boolean {
    return Number(this.db.prepare('DELETE FROM mail WHERE id = ? AND to_char = ? AND escrow IS NULL').run(id, toChar).changes) === 1;
  }

  /** Sends letter `id` back to its sender with its escrow, never to expire again. Only a letter
   *  that still holds items and was not already returned; `toChar` (when given) must hold it. */
  returnToSender(id: number, now: number, toChar?: string): boolean {
    const sql = `UPDATE mail SET to_char = from_char, to_name = from_name, from_char = to_char, from_name = to_name,
      returned = 1, seen = 0, expires_at = NULL, sent_at = ? WHERE id = ? AND escrow IS NOT NULL AND returned = 0`
      + (toChar === undefined ? '' : ' AND to_char = ?');
    const args: (number | string)[] = [now, id, ...(toChar === undefined ? [] : [toChar])];
    return Number(this.db.prepare(sql).run(...args).changes) === 1;
  }

  /** Letters whose time is up: the ones still holding items are returned (ids listed with the
   *  character now holding them), the empty ones deleted. */
  expire(now: number): { returned: { id: number; toChar: string; fromName: string }[]; deleted: number } {
    const due = (this.db.prepare('SELECT * FROM mail WHERE expires_at IS NOT NULL AND expires_at <= ? LIMIT 500').all(now) as unknown as Raw[]).map(fromRaw);
    const returned: { id: number; toChar: string; fromName: string }[] = [];
    let deleted = 0;
    for (const m of due) {
      if (m.escrow && !m.returned && m.fromName === DELETED) {
        // OT3-1063 finding 391: the sender was erased; the items are the recipient's to keep.
        this.db.prepare('UPDATE mail SET expires_at = NULL WHERE id = ?').run(m.id);
      } else if (m.escrow && !m.returned) {
        if (this.returnToSender(m.id, now)) returned.push({ id: m.id, toChar: m.fromChar, fromName: m.toName });
      } else if (!m.escrow) {
        deleted += Number(this.db.prepare('DELETE FROM mail WHERE id = ? AND escrow IS NULL').run(m.id).changes);
      }
    }
    return { returned, deleted };
  }
}

/** The sender name of a letter whose writer was erased. */
export const DELETED = '(deleted)';

/** OT3-650, on erasing a character: a letter TO them still holding someone else's items goes
 *  back to that sender; every other letter to them goes. Letters they WROTE lose their words and
 *  name, while the items in them stay the recipient's. Run inside the eraser's transaction. */
export function eraseCharMail(db: DatabaseSync, charId: string): void {
  db.prepare(`UPDATE mail SET to_char = from_char, to_name = from_name, from_char = to_char, from_name = '${DELETED}',
    subject = '', body = '', returned = 1, seen = 0, expires_at = NULL WHERE to_char = ? AND escrow IS NOT NULL AND returned = 0`).run(charId);
  db.prepare('DELETE FROM mail WHERE to_char = ?').run(charId);
  // Finding 391: their unclaimed letters no longer expire back to them (no one could open it).
  db.prepare(`UPDATE mail SET subject = '', body = '', from_name = '${DELETED}',
    expires_at = CASE WHEN escrow IS NOT NULL AND returned = 0 THEN NULL ELSE expires_at END WHERE from_char = ?`).run(charId);
}
