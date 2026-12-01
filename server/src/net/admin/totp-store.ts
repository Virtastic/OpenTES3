// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-638: where the dashboard's second factor lives, and the rules for spending it.
//
// ONE FILE, <shared data dir>/admin-totp.json, mode 0600, beside the other secrets
// (config.toml, setup-token). Per enrolled account: the TOTP secret, the last time step a
// code was accepted for, and the SHA-256 of each unused recovery code.
//
// Not in the account document (accounts.db), where the secret used to sit: that document is
// handed around whole (the accounts page, the export, every `accounts.get`), so "never
// returned after enrolment" was one careless spread away from false. Nothing outside this
// module reads a secret back; the only way one leaves is the enrolment answer.
//
// Read on every call, written whole through a rename. The gateway and the world process both
// serve /admin against the same shared dir, sign-ins are rare, and it makes the operator's
// escape hatch work on a running server: delete the file (or run --admin-totp-reset) and the
// next sign-in sees nobody enrolled. That needs a shell on the box, which is the proof of
// ownership --admin-reset already relies on.
//
// An UNREADABLE file (not a missing one) throws. Treating garbage as "nobody enrolled" would
// turn a truncated write into a silently dropped second factor.

import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { matchTotpStep } from './totp';

export const TOTP_FILE = 'admin-totp.json';
export const RECOVERY_CODE_COUNT = 8;

interface Entry {
  /** base32, as the authenticator app holds it. */
  secret: string;
  enrolledAt: string;
  /** The newest time step a code was accepted for; that step and older ones are refused. */
  lastStep: number;
  /** sha256 hex of each unused recovery code. Spent ones are removed. */
  recovery: string[];
}
interface Doc { v: 1; accounts: Record<string, Entry> }

export type SecondFactor =
  | 'ok'        // a fresh six-digit code
  | 'recovery'  // an unused recovery code, now spent
  | 'bad'       // matches nothing
  | 'replay'    // a real code whose time step was already accepted
  | 'none';     // this account has no second factor

const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // no 0/O, 1/I/L, U: read aloud and typed by hand

/** 16 characters (78 bits) in four groups. Long enough that hashing it unsalted and fast is fine. */
function newRecoveryCode(): string {
  let out = '';
  for (const b of randomBytes(32)) {
    if (b >= 240) continue; // 240 = 8 * 30: keep the pick uniform
    out += ALPHABET[b % ALPHABET.length];
    if (out.length === 16) break;
  }
  if (out.length < 16) return newRecoveryCode();
  return out.replace(/(.{4})(?=.)/g, '$1-').toLowerCase();
}

const normalise = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
const recoveryHash = (key: string, code: string): string =>
  createHash('sha256').update(`${key}\n${normalise(code)}`).digest('hex');

export class AdminTotpStore {
  constructor(private readonly dir: string) {}

  get path(): string { return join(this.dir, TOTP_FILE); }

  private read(): Doc {
    if (!existsSync(this.path)) return { v: 1, accounts: {} };
    let doc: unknown;
    try { doc = JSON.parse(readFileSync(this.path, 'utf8')); } catch (err) {
      throw new Error(`${TOTP_FILE} is unreadable (${(err as Error).message}); delete it to clear every dashboard second factor`);
    }
    const accounts = (doc as Doc | null)?.accounts;
    if (accounts === null || typeof accounts !== 'object' || Array.isArray(accounts)) {
      throw new Error(`${TOTP_FILE} has no accounts table; delete it to clear every dashboard second factor`);
    }
    return { v: 1, accounts };
  }

  private write(doc: Doc): void {
    mkdirSync(this.dir, { recursive: true });
    if (Object.keys(doc.accounts).length === 0) { rmSync(this.path, { force: true }); return; }
    const tmp = `${this.path}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(doc, null, 1)}\n`, { mode: 0o600 });
    chmodSync(tmp, 0o600); // the mode option is masked by umask and ignored for an existing file
    // The CLI run as root (`docker exec` without -u) must not leave a file the server's own
    // user cannot read: hand it to whoever owns the data dir. Not root: it is ours already.
    try { const owner = statSync(this.dir); chownSync(tmp, owner.uid, owner.gid); } catch { /* not ours to give */ }
    renameSync(tmp, this.path);
  }

  private entry(doc: Doc, key: string): Entry | undefined {
    const e = Object.hasOwn(doc.accounts, key) ? doc.accounts[key] : undefined;
    if (!e || typeof e.secret !== 'string' || e.secret === '') return undefined;
    // A hand-edited file: missing bookkeeping is no reason to drop the factor.
    if (!Array.isArray(e.recovery)) e.recovery = [];
    if (!Number.isFinite(e.lastStep)) e.lastStep = 0;
    return e;
  }

  enrolled(key: string): boolean {
    return this.entry(this.read(), key.toLowerCase()) !== undefined;
  }

  /** Account keys with a second factor (the accounts page and the profile check). */
  enrolledKeys(): Set<string> {
    const doc = this.read();
    return new Set(Object.keys(doc.accounts).filter((k) => this.entry(doc, k) !== undefined));
  }

  recoveryLeft(key: string): number {
    return this.entry(this.read(), key.toLowerCase())?.recovery.length ?? 0;
  }

  /**
   * Switch the second factor on (or replace it). `step` is the time step of the code that
   * confirmed the secret, so that code cannot be the first sign-in as well. Returns the
   * recovery codes: the only time they exist in the clear.
   */
  enrol(key: string, secret: string, step: number): string[] {
    const doc = this.read();
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
    const k = key.toLowerCase();
    doc.accounts[k] = {
      secret, enrolledAt: new Date().toISOString(), lastStep: step,
      recovery: codes.map((c) => recoveryHash(k, c)),
    };
    this.write(doc);
    return codes;
  }

  /** A secret enrolled before OT3-638 (in the account document): kept working, no recovery codes. */
  adoptLegacy(key: string, secret: string): void {
    const doc = this.read();
    const k = key.toLowerCase();
    if (this.entry(doc, k)) return;
    doc.accounts[k] = { secret, enrolledAt: new Date().toISOString(), lastStep: 0, recovery: [] };
    this.write(doc);
  }

  /**
   * Spend what the operator typed: six digits are a TOTP code, anything else a recovery code.
   * A TOTP code is accepted once per time step and never for a step at or before the last one
   * accepted; a recovery code is accepted once, ever.
   */
  verify(key: string, presented: string, nowMs = Date.now()): SecondFactor {
    const doc = this.read();
    const k = key.toLowerCase();
    const e = this.entry(doc, k);
    if (!e) return 'none';
    const typed = presented.replace(/[\s-]/g, '');
    if (/^\d{6}$/.test(typed)) {
      const step = matchTotpStep(e.secret, typed, nowMs);
      if (step === null) return 'bad';
      if (step <= e.lastStep) return 'replay';
      e.lastStep = step;
      this.write(doc);
      return 'ok';
    }
    const want = Buffer.from(recoveryHash(k, typed));
    let hit = -1;
    // Every stored hash is compared, so a wrong code costs the same as a right one.
    e.recovery.forEach((h, i) => {
      const have = Buffer.from(String(h));
      if (have.length === want.length && timingSafeEqual(have, want)) hit = i;
    });
    if (hit === -1) return 'bad';
    e.recovery.splice(hit, 1);
    this.write(doc);
    return 'recovery';
  }

  /** Switch the second factor off for one account. False when it had none. */
  remove(key: string): boolean {
    const doc = this.read();
    const k = key.toLowerCase();
    if (!Object.hasOwn(doc.accounts, k)) return false;
    delete doc.accounts[k];
    this.write(doc);
    return true;
  }
}

/** For the boot profile check (configcheck.ts admin.totp): dashboard owners, and how many have
 *  no second factor. Undefined when the file cannot be read (the sign-in refuses and says so). */
export function ownersWithoutTotp(
  accounts: { listAll(): { name: string; dashboardRole?: string; totpSecret?: string }[] },
  dir: string,
): { owners: number; unenrolled: number } | undefined {
  try {
    const enrolled = new AdminTotpStore(dir).enrolledKeys();
    const owners = accounts.listAll().filter((a) => a.dashboardRole === 'owner');
    return {
      owners: owners.length,
      unenrolled: owners.filter((a) => !enrolled.has(a.name.toLowerCase()) && !a.totpSecret).length,
    };
  } catch { return undefined; }
}

const MAX_KEYS = 10_000;

/**
 * At most `max` FAILURES per key inside `windowMs`; a success costs nothing, so an operator
 * who signs in all day is never throttled. The sign-in page keeps one per account and one per
 * address (auth.ts): the per-address login budget alone leaves an attacker who has the
 * password and many addresses a million codes to walk through.
 */
export class FailureWindow {
  private readonly fails = new Map<string, number[]>();

  constructor(readonly max: number, readonly windowMs: number) {}

  private live(key: string, now: number): number[] {
    const kept = (this.fails.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (kept.length === 0) this.fails.delete(key); else this.fails.set(key, kept);
    return kept;
  }

  blocked(key: string, now = Date.now()): boolean {
    return this.live(key, now).length >= this.max;
  }

  fail(key: string, now = Date.now()): void {
    const kept = this.live(key, now);
    kept.push(now);
    // Re-insert so the map stays ordered by last failure; evict the stalest key, never the
    // one being hammered (the same reasoning as IpRateLimiter).
    this.fails.delete(key);
    this.fails.set(key, kept.slice(-this.max));
    while (this.fails.size > MAX_KEYS) {
      const oldest = this.fails.keys().next();
      if (oldest.done) break;
      this.fails.delete(oldest.value);
    }
  }
}
