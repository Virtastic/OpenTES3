// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Phase 3.5/3.55: the game-data storage locker.
//
// A player uploads their own Morrowind files once and streams them back on any device.
// The legal framing is a PRIVATE BACKUP LOCKER for files the user already owns, and the
// mechanics below are not implementation details — they are what makes that framing true
// (docs/LEGAL.md §2). Changing any of them re-opens the takedown pattern that killed DOS
// Zone's browser GTA:
//
//   * per-account prefix, always: gamedata/<accountId>/...
//   * ZERO dedup — each account stores its own bytes. Dedup would turn "their backup" into
//     our master copy, which is the entire distinction.
//   * streaming only to the authenticated owner: no public URLs, no sharing, ever
//   * an upload attestation is recorded before any byte is accepted
//   * the vanilla-manifest gate means we accept only the retail files the user attests to
//     owning, so this cannot become general file hosting
//
// This module is the CONTROL PLANE: attestation, per-file authorization, and manifest
// verification. The bytes themselves go straight between the browser and object storage
// via presigned URLs — routing 4 GB through the relay would be pointless cost and would
// make us the distributor in a way the presigned model does not.

import { acceptedEditionsText, describeEdition, expectedEditionText, KNOWN_EDITIONS, type Edition } from '../core/editions';
import { readFile } from 'node:fs/promises';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../persist/sqlite';

const LOCKER_MIGRATIONS = [
  {
    name: '001-locker',
    up: (db: DatabaseSync) => {
      // ONE ROW PER ACCOUNT, holding that account's own file list. Deliberately NOT a
      // content-addressed table keyed by hash: docs/LEGAL.md requires per-account copies with
      // zero dedup, and a schema that joined accounts by file hash would be legally wrong as
      // well as technically convenient.
      db.exec(`CREATE TABLE locker_files (
        accountKey TEXT PRIMARY KEY,
        files      TEXT NOT NULL   -- JSON array of LockerFile
      )`);
      // The attestation is what the user actually agreed to before a byte was accepted — the
      // DMCA evidence trail (docs/LEGAL.md §4). It is written by the SERVER at runtime, so it
      // is a store like any other and belongs here. Erasure DELETEs the row: an erasure that
      // leaves the record naming the person is not an erasure.
      db.exec(`CREATE TABLE locker_attestations (
        accountKey TEXT PRIMARY KEY,
        doc        TEXT NOT NULL
      )`);
    },
  },
  {
    // Dead since CL2 (v2 is esm-only, no media pack) but kept: the migration list is append-only.
    name: '002-media-pack-status',
    up: (db: DatabaseSync) => {
      db.exec(`CREATE TABLE locker_media_status (
        accountKey TEXT PRIMARY KEY,
        reason     TEXT NOT NULL,
        detail     TEXT,
        at         TEXT NOT NULL
      )`);
    },
  },
];
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { log } from '../log';

// Retail Morrowind, by sha256. Only the three ESMs are ever accepted, and only by exact hash —
// that is what keeps a backup locker from becoming a warez drop.
//
// EMPTY BY DEFAULT AND THAT IS DELIBERATE: an operator generates this from their own legally
// acquired copy (tools/gen-vanilla-manifest), which is also the only way the list matches the
// data their world runs. (OT3-643: the OTHER genuine releases a player may prove ownership with
// are catalogued by hash in core/editions.ts; a hash is not the file and opens nothing by itself,
// the server reads the uploaded bytes back.)
export interface VanillaManifest {
  files: { name: string; size: number; sha256: string }[];
}

interface Attestation {
  accountKey: string;
  at: string; // ISO
  // The exact words the user checked. Stored verbatim: what matters in a dispute is what
  // they were shown, not what the current build happens to say.
  statement: string;
  manifestHash: string; // hash of the file list they attested to
  ip: string;
}

export interface LockerFile {
  name: string;
  size: number;
  sha256: string;
  /** OT3-643: the MD5 the server measured, kept when the file was accepted by an MD5 entry (a
   *  catalogued edition known only by its store manifest's MD5), so ownsGame can re-check it. */
  md5?: string;
  /** The server hashed the bytes that landed and they matched. */
  verified?: boolean;
}

/** One row of the upload wizard's checklist. */
interface LockerNeed {
  name: string;
  size: number;
  /** The world this server runs loads this file. Never relaxed — see requiredManifest. */
  required: boolean;
}

// Proof of ownership is these three plugins, nothing else. The server
// hosts the rest, so a player uploads ~95 MB once instead of the whole Data Files folder.
const ESM_NAMES = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
// GOTY Morrowind.esm is ~80 MB; anything far past that is not one of these files.
export const ESM_MAX_BYTES = 128 * 2 ** 20;

// OT3-586: what one account's uploads may hold on this server's disk, stored and in flight. v2
// stores only the three ESMs, and only until they are hashed: under 100 MB for a retail set, so
// 256 MiB leaves room for a retry beside a finished upload. [locker] maxBytesPerAccount can only
// tighten this (it shipped as 6 GiB, a v1 library with mods, and was compared with the sizes of
// files already verified and deleted, never with what was stored).
export const LOCKER_ACCOUNT_MAX_BYTES = 2 * ESM_MAX_BYTES;
// A finished upload is hashed and deleted when the client confirms it. One never confirmed is
// abandoned once its upload URL (an hour) is long dead.
export const LOCKER_STALE_UPLOAD_MS = 2 * 60 * 60 * 1000;

type UploadRefusal =
  | 'no-attestation'
  | 'not-recognized'
  | 'too-large'
  | 'incomplete' // finding 2160: what was sent could not be read back; nothing is said about the file
  | 'quota';

interface LockerSettings {
  dataDir: string; // where locker.db (file lists + attestations) lives
  maxBytesPerAccount: number;
  // Object storage. Absent = the locker is disabled entirely and the client keeps using
  // its own disk (?src=local), which is the fallback posture in docs/LEGAL.md §8.
  storage?: {
    presignPut(key: string, contentLength: number): Promise<string>;
    /** Register a browser origin with the bucket's CORS policy. Optional: a storage backend
     *  that is not a real S3 (tests, local disk) has no such concept. */
    ensureCorsOrigin?(origin: string): Promise<void>;
    presignGet(key: string): Promise<string>;
    delete(prefix: string): Promise<void>;
    /** OT3-586: a byte quota per `<prefix><segment>/` and an age past which a stored object is
     *  removed. Optional: the test fakes store nothing. */
    limitPrefix?(prefix: string, opts: { maxBytes: number; staleAfterMs: number }): void;
    /** Bytes stored under a prefix, without `exceptKey`. */
    storedBytes?(prefix: string, exceptKey?: string): number;
  };
}

const ATTEST_STATEMENT =
  'These are my own backup copies of files from my legally purchased game.';

// <sharedDir>/vanilla-manifest.json, else an empty set (uploads refused until an operator
// generates one from their own legal copy — tools/gen-vanilla-manifest). A missing file is
// not an error: the locker simply accepts nothing, which is the safe default.
export async function loadVanillaManifest(dir: string): Promise<VanillaManifest> {
  try {
    const doc = JSON.parse(await readFile(join(dir, 'vanilla-manifest.json'), 'utf8')) as VanillaManifest;
    return { files: Array.isArray(doc.files) ? doc.files : [] };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      log('error', 'locker.bad_vanilla_manifest', { error: String(err) });
    }
    return { files: [] };
  }
}

export class Locker {
  private readonly db: DatabaseSync;
  private vanilla: VanillaManifest = { files: [] };
  private esmAccepted = new Map<string, Set<string>>(); // nameLower -> accepted sha256s
  // OT3-643: nameLower -> accepted md5 -> its size (undefined: an esmHashes entry, size unknown).
  private esmAcceptedMd5 = new Map<string, Map<string, number | undefined>>();
  private editionsAccepted: readonly Edition[] = [];

  constructor(private readonly settings: LockerSettings) {
    this.db = openDb(join(settings.dataDir, 'locker.db'), LOCKER_MIGRATIONS);
    settings.storage?.limitPrefix?.('gamedata/', { maxBytes: this.maxBytes, staleAfterMs: LOCKER_STALE_UPLOAD_MS });
  }

  /** OT3-586: the per-account stored-bytes quota in force. */
  get maxBytes(): number {
    return Math.min(this.settings.maxBytesPerAccount, LOCKER_ACCOUNT_MAX_BYTES);
  }

  get enabled(): boolean {
    return this.settings.storage !== undefined;
  }

  static get statement(): string {
    return ATTEST_STATEMENT;
  }

  // The ESM hashes this deployment accepts. Called at boot. Default: the hashes of the server's
  // OWN copies (the vanilla manifest is generated from its game-data folder), plus
  // "<Name>.esm:<sha256>" extras for other genuine releases. Never name+size: a verified ESM
  // unlocks the server's hosted copy of everything else.
  //
  // OT3-643: and, with acceptKnownEditions (on by default), every master catalogued in
  // core/editions.ts: the English, French and German GOTY releases, some known only by the MD5 in
  // GOG's public depot manifest. An MD5 entry is matched against the bytes the server reads back
  // (a second preimage of MD5 is out of reach; only collisions are cheap), with the size the
  // catalogue gives. A localized master is a proof of ownership: the world runs the server's data.
  configureAccepted(vanilla: VanillaManifest, opts: { esmHashes?: readonly string[]; acceptKnownEditions?: boolean } = {}): void {
    this.vanilla = vanilla;
    this.esmAccepted = new Map(ESM_NAMES.map((n) => [n.toLowerCase(), new Set<string>()]));
    this.esmAcceptedMd5 = new Map(ESM_NAMES.map((n) => [n.toLowerCase(), new Map<string, number | undefined>()]));
    const extra: { name: string; sha256?: string; md5?: string; size?: number }[] = [];
    for (const e of opts.esmHashes ?? []) {
      const m = /^([^:]+):([0-9a-f]{64})$/i.exec(e.trim());
      // "<Name>.esm:md5:<md5>[:<size>]": the size, when given, also gates the upload's claim.
      const m5 = /^([^:]+):md5:([0-9a-f]{32})(?::(\d+))?$/i.exec(e.trim());
      if (m) extra.push({ name: m[1]!, sha256: m[2]! });
      else if (m5) extra.push({ name: m5[1]!, md5: m5[2]!, ...(m5[3] ? { size: Number(m5[3]) } : {}) });
      else log('error', 'locker.bad_esm_hash', { entry: e });
    }
    for (const f of [...vanilla.files, ...extra]) {
      if (f.sha256) this.esmAccepted.get(f.name.toLowerCase())?.add(f.sha256.toLowerCase());
      if ('md5' in f && f.md5) this.esmAcceptedMd5.get(f.name.toLowerCase())?.set(f.md5.toLowerCase(), 'size' in f ? f.size : undefined);
    }
    const known = opts.acceptKnownEditions ?? true;
    if (known) {
      for (const ed of KNOWN_EDITIONS) {
        for (const [name, h] of Object.entries(ed.hashes ?? {})) {
          if (h.sha256) this.esmAccepted.get(name)?.add(h.sha256.toLowerCase());
          if (h.md5) this.esmAcceptedMd5.get(name)?.set(h.md5.toLowerCase(), ed.sizes[name]);
        }
      }
    }
    // The editions a refusal names: those whose three masters this server now accepts.
    this.editionsAccepted = KNOWN_EDITIONS.filter((ed) => ESM_NAMES.every((n) => {
      const k = n.toLowerCase();
      const h = ed.hashes?.[k];
      return (h?.sha256 !== undefined && this.esmAccepted.get(k)!.has(h.sha256))
        || (h?.md5 !== undefined && this.esmAcceptedMd5.get(k)!.has(h.md5));
    }));
    log('info', 'locker.accepted_configured', { vanilla: vanilla.files.length, knownEditions: known,
      editions: this.editionsAccepted.map((e) => e.name) });
  }

  /** OT3-643: the catalogued editions this server accepts as proof (named in refusals). */
  acceptedEditions(): readonly Edition[] { return this.editionsAccepted; }
  /** OT3-643: the upload wizard's sentence on which copies count and what the player gets. */
  acceptedEditionsText(): string { return acceptedEditionsText(this.editionsAccepted); }

  /** Before the bytes: may a claim of (name, size, sha256) be uploaded? The claimed sha256 is
   *  accepted, or an MD5 entry exists for the file of that size (or of any size, for an
   *  esmHashes MD5): the browser hashes SHA-256 only, and the read-back decides. */
  private mayUpload(nameLower: string, size: number, sha256: string): boolean {
    if (this.esmAccepted.get(nameLower)?.has(sha256.toLowerCase())) return true;
    for (const s of this.esmAcceptedMd5.get(nameLower)?.values() ?? []) if (s === undefined || s === size) return true;
    return false;
  }

  /** After the bytes: does what the server read match an accepted hash? */
  private acceptsBytes(nameLower: string, size: number, sha256: string, md5: string): 'sha256' | 'md5' | undefined {
    if (sha256 && this.esmAccepted.get(nameLower)?.has(sha256)) return 'sha256';
    const m = this.esmAcceptedMd5.get(nameLower);
    if (md5 && m?.has(md5) && (m.get(md5) === undefined || m.get(md5) === size)) return 'md5';
    return undefined;
  }

  /** The configured backend, for callers that must reach it directly (CORS registration). */
  get storage(): LockerSettings['storage'] { return this.settings.storage; }

  // The upload wizard's checklist: the three ESMs. All three are required — the hosted world
  // loads all three. Sizes are the display hint; hashes are deliberately not exposed here.
  requiredManifest(): LockerNeed[] {
    return ESM_NAMES.map((name) => ({
      name,
      size: this.vanilla.files.find((f) => f.name.toLowerCase() === name.toLowerCase())?.size ?? 0,
      required: true,
    }));
  }

  private putFiles(accountKey: string, files: LockerFile[]): void {
    this.db
      .prepare('INSERT OR REPLACE INTO locker_files (accountKey, files) VALUES (?, ?)')
      .run(accountKey, JSON.stringify(files));
  }

  // Recorded BEFORE any byte is accepted, with the statement the user actually saw. This
  // record — not a ToS clause — is the evidence trail (docs/LEGAL.md §4).
  async attest(accountKey: string, files: LockerFile[], ip: string): Promise<Attestation> {
    const manifestHash = createHash('sha256')
      .update(files.map((f) => `${f.name}:${f.size}:${f.sha256}`).sort().join('\n'))
      .digest('hex');
    const doc: Attestation = {
      accountKey,
      at: new Date().toISOString(),
      statement: ATTEST_STATEMENT,
      manifestHash,
      ip,
    };
    this.db
      .prepare('INSERT OR REPLACE INTO locker_attestations (accountKey, doc) VALUES (?, ?)')
      .run(accountKey, JSON.stringify(doc));
    log('info', 'locker.attested', { account: accountKey, files: files.length, manifestHash });
    return doc;
  }

  async attestationOf(accountKey: string): Promise<Attestation | undefined> {
    await Promise.resolve();
    const row = this.db
      .prepare('SELECT doc FROM locker_attestations WHERE accountKey = ?')
      .get(accountKey) as { doc: string } | undefined;
    if (!row) return undefined;
    try {
      return JSON.parse(row.doc) as Attestation;
    } catch {
      return undefined;
    }
  }

  // May this account upload this file? Refusals are specific so the client can say
  // something actionable — "that is not a Morrowind file we recognize" is a very different
  // problem for a player than "you are out of space".
  async authorizeUpload(
    accountKey: string,
    file: LockerFile,
  ): Promise<{ ok: true; url: string; key: string } | { ok: false; reason: UploadRefusal; detail?: string }> {
    if (!this.settings.storage) return { ok: false, reason: 'not-recognized' };
    if (!(await this.attestationOf(accountKey))) return { ok: false, reason: 'no-attestation' };
    const name = ESM_NAMES.find((n) => n.toLowerCase() === file.name.toLowerCase());
    if (!name) return { ok: false, reason: 'not-recognized' };
    if (file.size > ESM_MAX_BYTES) return { ok: false, reason: 'too-large', detail: `${name}: yours is ${file.size} bytes, bigger than any edition of it` };
    if (!this.mayUpload(name.toLowerCase(), Number(file.size), String(file.sha256))) {
      log('warn', 'locker.refused_esm', { account: accountKey, name: file.name, size: file.size, sha256: file.sha256,
        edition: describeEdition(name, Number(file.size)), fix: 'a genuine release this server does not know: add its hash to [locker] esmHashes (docs/DATA-RELEASE.md)' });
      return { ok: false, reason: 'not-recognized', detail: expectedEditionText(name, Number(file.size), this.editionsAccepted) }; // OT3-369
    }
    // OT3-586: the URL is signed for the size this server knows the claimed file has, not for
    // whatever the client says (up to 128 MB): its own copies carry a size, an extra accepted
    // hash does not.
    const known = this.vanilla.files.find((f) => f.name.toLowerCase() === name.toLowerCase()
      && f.sha256.toLowerCase() === String(file.sha256).toLowerCase())?.size;
    file = { ...file, name, size: known ?? file.size };
    // Per-account prefix. Never a shared or content-addressed key: dedup across accounts
    // is precisely what would make this our copy rather than theirs.
    const key = `gamedata/${accountKey}/${file.name}`;
    // OT3-586: the quota is over what the account has STORED (the slot this upload replaces is
    // not charged twice). A verified file is deleted once hashed, so its record costs nothing.
    // The PUT route checks again with the open uploads counted (fsstorage reservePut).
    const used = this.settings.storage.storedBytes?.(`gamedata/${accountKey}/`, key) ?? 0;
    if (used + file.size > this.maxBytes) return { ok: false, reason: 'quota' };
    return { ok: true, url: await this.settings.storage.presignPut(key, file.size), key };
  }

  // Read access is owner-only, always. There is no sharing feature and no public URL to
  // add one later without deleting this comment first.
  async authorizeDownload(accountKey: string, name: string): Promise<string | undefined> {
    if (!this.settings.storage) return undefined;
    const files = await this.filesOf(accountKey);
    if (!files.some((f) => f.name === name)) return undefined;
    return this.settings.storage.presignGet(`gamedata/${accountKey}/${name}`);
  }

  // Confirm an upload: hash the WHOLE object that landed, server-side. The client's claimed
  // hash only bought a presigned PUT; this read is what it cannot forge. A match records
  // verified ownership; either way the bytes are then deleted — the server hosts its own copy,
  // so keeping ~95 MB per player would be pure cost.
  async recordUploaded(
    accountKey: string, file: LockerFile,
  ): Promise<{ ok: true } | { ok: false; reason: UploadRefusal; detail?: string }> {
    const storage = this.settings.storage;
    const name = ESM_NAMES.find((n) => n.toLowerCase() === file.name.toLowerCase());
    if (!storage || !name) return { ok: false, reason: 'not-recognized' };
    const key = `gamedata/${accountKey}/${name}`; // the canonical name authorizeUpload signed
    let sha256 = '';
    let md5 = '';
    let size = 0;
    let read = false;
    try {
      const r = await fetch(await storage.presignGet(key));
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      const h = createHash('sha256');
      const h5 = createHash('md5'); // OT3-643: editions known by their store manifest's MD5
      for await (const chunk of r.body) {
        size += chunk.byteLength;
        if (size > ESM_MAX_BYTES) break;
        h.update(chunk);
        h5.update(chunk);
      }
      sha256 = h.digest('hex');
      md5 = h5.digest('hex');
      read = true;
    } catch (err) {
      log('error', 'locker.esm_read_failed', { account: accountKey, name, error: String(err) });
    }
    try { await storage.delete(key); } catch { /* already gone is fine */ }
    if (size > ESM_MAX_BYTES) return { ok: false, reason: 'too-large' };
    if (!read) return { ok: false, reason: 'incomplete' };
    const by = this.acceptsBytes(name.toLowerCase(), size, sha256, md5);
    if (!by) {
      log('warn', 'locker.rejected_esm_content', { account: accountKey, name, size, sha256, edition: describeEdition(name, size) });
      return { ok: false, reason: 'not-recognized', detail: expectedEditionText(name, size, this.editionsAccepted) }; // OT3-369
    }
    const files = (await this.filesOf(accountKey)).filter((f) => f.name.toLowerCase() !== name.toLowerCase());
    files.push({ name, size, sha256, ...(by === 'md5' ? { md5 } : {}), verified: true });
    this.putFiles(accountKey, files);
    // OT3-643: the edition, and for an MD5 match the SHA-256 the server measured, which is what
    // docs/DATA-RELEASE.md "Collected hashes" still lacks for the localized releases.
    log('info', 'locker.esm_verified', { account: accountKey, name, by, edition: describeEdition(name, size),
      ...(by === 'md5' ? { sha256 } : {}) });
    return { ok: true };
  }

  // Verified ownership of all three ESMs, against the CURRENT accepted set (an operator who
  // drops a hash revokes it). This, not a sign-in alone, is what unlocks the hosted files.
  async ownsGame(accountKey: string): Promise<boolean> {
    const files = await this.filesOf(accountKey);
    return ESM_NAMES.every((n) => files.some((f) => f.verified === true
      && f.name.toLowerCase() === n.toLowerCase()
      && (this.esmAccepted.get(n.toLowerCase())?.has(f.sha256.toLowerCase())
        || (f.md5 !== undefined && this.acceptsBytes(n.toLowerCase(), f.size, '', f.md5.toLowerCase()) === 'md5'))));
  }

  async filesOf(accountKey: string): Promise<LockerFile[]> {
    const row = this.db
      .prepare('SELECT files FROM locker_files WHERE accountKey = ?')
      .get(accountKey) as { files: string } | undefined;
    if (row) {
      try {
        return JSON.parse(row.files) as LockerFile[];
      } catch {
        return [];
      }
    }
    return [];
  }

  // Erasure (docs/LEGAL.md §5): the locker, its manifest and the attestation all go.
  async erase(accountKey: string): Promise<void> {
    await this.settings.storage?.delete(`gamedata/${accountKey}/`);
    // Both rows go. The attestation names the person, so keeping it after an erasure request
    // would be keeping a record about someone who asked to be forgotten.
    this.db.prepare('DELETE FROM locker_files WHERE accountKey = ?').run(accountKey);
    this.db.prepare('DELETE FROM locker_attestations WHERE accountKey = ?').run(accountKey);
    this.db.prepare('DELETE FROM locker_media_status WHERE accountKey = ?').run(accountKey);
    log('info', 'locker.erased', { account: accountKey });
  }

  async accounts(): Promise<string[]> {
    try {
      const rows = this.db.prepare('SELECT accountKey FROM locker_files').all() as
        { accountKey: string }[];
      return rows.map((r) => r.accountKey);
    } catch {
      return [];
    }
  }
}
