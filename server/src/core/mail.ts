// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-650 (decision OT3-424): MAIL between characters, with items and gold attached, for two
// players who are never online together. No auction house: a letter goes to one named character.
//
// THE ESCROW IS THE LETTER. Sending takes the attachments off the sender's server-held pack and
// writes the letter in ONE players.db transaction (Trades.escrowOut -> PlayerStore.batchWith), so
// a crash at any point leaves them in the pack or in the letter. Collecting is the same commit
// the other way (Trades.escrowIn), and it empties the letter only if it still holds them, so a
// second collect (another tab, a replay after a lost answer) rolls back with nothing credited.
// The recipient never needs to be online: only the online character's own doc is ever written,
// and a letter whose time runs out goes back to its sender as a letter, not into their pack.
//
// Wire (PROTOCOL.md "Mail"): MailList, MailSend {name, payload}, MailCollect {id}, MailReturn {id},
// MailDelete {id}; the server answers MailBox (the whole mailbox) and MailResult {op, ok, why?}.
import type { Player } from './players';
import type { LValue } from '../proto/lser';
import { parseWorn, type Item, type Trades, type Worn } from './trade';
import type { MailRow, MailStore } from '../persist/mailstore';
import { log } from '../log';
import { GOLD_ID } from './economy';
import { sanitizeChatText } from './chat';

export interface MailConfig {
  enabled: boolean;
  mailboxCap: number;
  expiryMs: number;
  sendsPerHour: number;
  maxBodyChars: number;
}

/** Finding 1792: how many letters of one stranger (all their characters) lie in a mailbox at a time. One person could fill
 *  somebody's in three hours, and then nobody else's letter arrived. */
const STRANGER_LETTERS = 5;

export interface MailDeps {
  store: MailStore;
  trades: Pick<Trades, 'escrowOut' | 'escrowIn'>;
  /** The players.db handle the letter rows are written on (inside the doc's transaction). */
  db: Parameters<MailStore['insert']>[0];
  /** A character by display name on any account (accounts.characterByName). */
  characterByName(name: string): { charId: string; key: string; name: string } | undefined;
  /** The online player playing `charId`, to tell them a letter came. */
  onlineChar(charId: string): Player | undefined;
  /** Blocked either way, or the recipient muted the sender. */
  refuses(fromAcct: string, toAcct: string): boolean;
  /** Finding 1792: friends, or in one party or fellowship. Absent = nobody is counted as a stranger. */
  friends?(a: string, b: string): boolean;
  /** Finding 1792: the ids of an account's characters. */
  charsOf?(account: string): string[];
  send(p: Player, event: string, body: Record<string, unknown>): void;
  now(): number;
  downed?(id: number): boolean;
  inCombat?(id: number): boolean;
}

export const MAX_LINES = 12;
const MAX_SUBJECT = 64;
const MAX_N = 1_000_000;

/** One parsed MailSend payload. */
export interface Draft { subject: string; body: string; items: Item[] }

/** {subject, body, items:[{id,n}], gold} -> a Draft, or the reason it is refused. */
export function parseDraft(payload: string, maxBody: number): Draft | string {
  let raw: unknown;
  try { raw = JSON.parse(payload); } catch { return 'bad_payload'; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'bad_payload';
  const o = raw as Record<string, unknown>;
  // Finding 320: a letter is shown to another player, so it follows the chat rules (OT3-278,
  // sanitizeChatText: no control characters, bidi overrides, isolates or zero-width spaces). The
  // subject is one line; the body keeps its line breaks (each line cleaned on its own).
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  const subject = sanitizeChatText(str(o['subject'])).trim().slice(0, MAX_SUBJECT);
  const body = str(o['body']).split(/\r\n|[\r\n\u2028\u2029]/).map((l) => sanitizeChatText(l).trim()).join('\n').trim();
  if (body.length > maxBody) return 'too_long';
  const sum = new Map<string, number>();
  const list = o['items'] === undefined ? [] : o['items'];
  if (!Array.isArray(list)) return 'bad_payload';
  for (const e of list) {
    const id = (e as Item)?.id, n = (e as Item)?.n;
    if (typeof id !== 'string' || id === '' || id.length > 64 || !Number.isInteger(n) || n < 1 || n > MAX_N) return 'bad_payload';
    sum.set(id.toLowerCase(), (sum.get(id.toLowerCase()) ?? 0) + n);
  }
  const gold = o['gold'] === undefined ? 0 : o['gold'];
  if (!Number.isInteger(gold) || (gold as number) < 0 || (gold as number) > MAX_N) return 'bad_payload';
  if ((gold as number) > 0) sum.set(GOLD_ID, (sum.get(GOLD_ID) ?? 0) + (gold as number));
  if (sum.size > MAX_LINES) return 'too_many_items';
  if (body === '' && subject === '' && sum.size === 0) return 'empty';
  return { subject, body, items: [...sum].map(([id, n]) => ({ id, n })) };
}

export class Mail {
  /** Sends per character in the last hour (a deleted letter still counts; the DB count covers a restart). */
  private readonly sends = new Map<string, number[]>();

  constructor(private readonly cfg: MailConfig, private readonly d: MailDeps) {}

  handleEvent(p: Player, name: string, value: LValue | undefined): boolean {
    if (!name.startsWith('Mail')) return false;
    const body = value instanceof Map ? value : undefined;
    const str = (k: string): string => { const v = body?.get(k); return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : ''; };
    const op = name.slice(4);
    if (!['List', 'Send', 'Collect', 'Return', 'Delete'].includes(op)) return false;
    if (p.system) return true;
    if (!this.cfg.enabled) { this.result(p, op, false, 'disabled'); return true; }
    try {
      switch (op) {
        case 'List': this.list(p); break;
        case 'Send': this.sendMail(p, str('name'), str('payload'), parseWorn(body?.get('worn'))); break;
        case 'Collect': this.collect(p, Number(str('id'))); break;
        case 'Return': this.giveBack(p, Number(str('id'))); break;
        case 'Delete': this.remove(p, Number(str('id'))); break;
      }
    } catch (err) {
      // SQLITE_BUSY and the like: nothing landed (every write is one transaction).
      log('warn', 'mail.op_failed', { op, player: p.name, error: String(err) });
      this.result(p, op, false, 'failed');
    }
    return true;
  }

  /** A joining character gets its mailbox (unread: the client says so), which is also how the
   *  page learns that mail is on here and shows the Mail tab. */
  onJoin(p: Player): void {
    if (!this.cfg.enabled || p.system) return;
    try {
      this.list(p, false);
    } catch (err) { log('warn', 'mail.join_failed', { player: p.name, error: String(err) }); }
  }

  /** Expiry: letters still holding items go back to their sender, empty ones are deleted. */
  sweep(): void {
    if (!this.cfg.enabled) return;
    const { returned, deleted } = this.d.store.expire(this.d.now());
    for (const r of returned) {
      log('info', 'mail.returned', { mail: r.id, to: r.toChar, unclaimedBy: r.fromName, why: 'expired' });
      const p = this.d.onlineChar(r.toChar);
      if (p) this.list(p, false);
    }
    if (deleted) log('info', 'mail.expired', { deleted });
  }

  private sendMail(p: Player, toName: string, payload: string, worn?: Worn): void {
    if (!p.inWorld || !p.charId) return this.result(p, 'Send', false, 'not_ready');
    if (this.d.downed?.(p.id) || this.d.inCombat?.(p.id)) return this.result(p, 'Send', false, 'busy');
    const draft = parseDraft(payload, this.cfg.maxBodyChars);
    if (typeof draft === 'string') return this.result(p, 'Send', false, draft);
    const to = this.d.characterByName(toName);
    // A block (either way) or a mute is not announced: the name reads as unknown.
    if (!to || this.d.refuses(p.accountKey, to.key)) return this.result(p, 'Send', false, 'no_such_player');
    if (to.charId === p.charId) return this.result(p, 'Send', false, 'self');
    const now = this.d.now();
    const recent = (this.sends.get(p.charId) ?? []).filter((t) => now - t < 3_600_000);
    this.sends.set(p.charId, recent);
    if (Math.max(recent.length, this.d.store.sentSince(p.charId, now - 3_600_000)) >= this.cfg.sendsPerHour) {
      return this.result(p, 'Send', false, 'rate');
    }
    if (this.d.store.count(to.charId) >= this.cfg.mailboxCap) return this.result(p, 'Send', false, 'mailbox_full');
    if (this.d.friends && !this.d.friends(p.accountKey, to.key)
      && this.d.store.countFrom(to.charId, this.d.charsOf?.(p.accountKey) ?? [p.charId]) >= STRANGER_LETTERS) return this.result(p, 'Send', false, 'mailbox_full');
    const letter = {
      toChar: to.charId, toName: to.name, fromChar: p.charId, fromName: p.name,
      sentAt: now, expiresAt: now + this.cfg.expiryMs, subject: draft.subject, body: draft.body,
    };
    // The cap is checked again INSIDE the commit: two senders racing for the last slot.
    const insert = (escrow?: MailRow['escrow']): number => {
      if (this.d.store.count(to.charId) >= this.cfg.mailboxCap) throw new Error('mailbox_full');
      return this.d.store.insert(this.d.db, { ...letter, ...(escrow ? { escrow } : {}) });
    };
    let id: number;
    if (draft.items.length > 0) {
      const r = this.d.trades.escrowOut(p, draft.items, to.charId, to.name, (load) => insert(load), worn);
      if (!r.ok) return this.result(p, 'Send', false, r.why === 'failed' && this.d.store.count(to.charId) >= this.cfg.mailboxCap ? 'mailbox_full' : r.why);
      id = r.id;
    } else {
      id = insert();
    }
    recent.push(now);
    if (this.sends.size > 5_000) this.sends.delete(this.sends.keys().next().value!);
    log('info', 'mail.sent', { mail: id, from: p.name, fromChar: p.charId, to: to.name, toChar: to.charId, items: draft.items });
    this.result(p, 'Send', true, String(id));
    const there = this.d.onlineChar(to.charId);
    if (there) this.list(there, false);
  }

  private collect(p: Player, id: number): void {
    const m = Number.isInteger(id) ? this.d.store.get(id) : undefined;
    if (!m || m.toChar !== p.charId) return this.result(p, 'Collect', false, 'no_such_mail');
    if (!m.escrow || m.escrow.items.length === 0) return this.result(p, 'Collect', false, 'empty');
    if (!p.inWorld) return this.result(p, 'Collect', false, 'not_ready');
    if (this.d.downed?.(p.id)) return this.result(p, 'Collect', false, 'busy');
    const ok = this.d.trades.escrowIn(p, m.escrow, m.id, m.fromName, () => this.d.store.takeEscrow(this.d.db, m.id, p.charId));
    if (!ok) return this.result(p, 'Collect', false, 'failed');
    this.result(p, 'Collect', true, String(id));
    this.list(p);
  }

  /** The recipient sends a letter's items back unopened. */
  private giveBack(p: Player, id: number): void {
    if (!Number.isInteger(id) || !this.d.store.returnToSender(id, this.d.now(), p.charId)) {
      return this.result(p, 'Return', false, 'no_such_mail');
    }
    const m = this.d.store.get(id);
    log('info', 'mail.returned', { mail: id, to: m?.toChar, by: p.name, why: 'refused' });
    this.result(p, 'Return', true, String(id));
    this.list(p);
    const there = m ? this.d.onlineChar(m.toChar) : undefined;
    if (there) this.list(there, false);
  }

  private remove(p: Player, id: number): void {
    if (!Number.isInteger(id) || !this.d.store.deleteEmpty(id, p.charId)) {
      const m = Number.isInteger(id) ? this.d.store.get(id) : undefined;
      return this.result(p, 'Delete', false, m && m.toChar === p.charId && m.escrow ? 'has_items' : 'no_such_mail');
    }
    this.result(p, 'Delete', true, String(id));
    this.list(p);
  }

  /** The whole mailbox. `read`: the player opened it (everything listed is now seen). */
  private list(p: Player, read = true): void {
    const rows = this.d.store.inbox(p.charId, this.cfg.mailboxCap + 50);
    const unseen = rows.filter((m) => !m.seen).length;
    this.d.send(p, 'MailBox', {
      unseen,
      mails: rows.map((m) => ({
        id: m.id, from: m.fromName, subject: m.subject, body: m.body, sentAt: m.sentAt,
        ...(m.expiresAt !== undefined ? { expiresAt: m.expiresAt } : {}),
        items: m.escrow?.items ?? [], returned: m.returned, seen: m.seen,
      })),
    });
    if (read && unseen > 0) this.d.store.markSeen(p.charId);
  }

  private result(p: Player, op: string, ok: boolean, detail: string): void {
    this.d.send(p, 'MailResult', { op, ok, detail });
  }
}
