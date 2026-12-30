// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Account store: <dataDir>/accounts.db, argon2id (OWASP 2024 baseline: m=19456 KiB, t=2,
// p=1). Mutations write through the dirty queue; flush() drains it (SIGUSR1 / shutdown /
// 30 s timer).

import { msg, type Msg } from '../l10n';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { hash, verify, Algorithm } from '@node-rs/argon2';
import { DatabaseSync } from 'node:sqlite';
import { readdir } from 'node:fs/promises';
import { checkpoint, checkpointSoon, openDb, tx } from '../persist/sqlite';

// v2 starts on a fresh data dir (CL16, OT3-230): no v1 data is migrated, so the one-time
// migrations for v1 shapes are gone. This marker is applied FIRST on a fresh accounts.db, so a
// second process opening it mid-creation already sees it; an accounts.db that has 001 but not
// this marker came from v1 and is refused at open (assertV2DataDir).
const V2_BASELINE = 'v2-baseline';
const ACCOUNT_MIGRATIONS = [
  { name: V2_BASELINE, up: (): void => {} },
  {
    name: '001-accounts',
    up: (db: DatabaseSync) => {
      // Keyed by `key` (the lowercased login name). The JSON layout made that key a FILENAME,
      // which for an SSO account is the person's real name sitting in a directory listing
      // ("accounts/jane smith.json"). A column has no such problem: the display name is
      // ordinary data and nothing about the storage exposes it.
      db.exec(`CREATE TABLE accounts (key TEXT PRIMARY KEY, doc TEXT NOT NULL)`);
      // Username uniqueness used to be "a file exists at usernames/<handle>.json". A PRIMARY
      // KEY is the real constraint: the database refuses a duplicate outright instead of a
      // racing caller winning by creating a file first.
      db.exec(`CREATE TABLE usernames (
        username      TEXT PRIMARY KEY,
        accountKey    TEXT NOT NULL,
        reservedUntil TEXT
      )`);
      db.exec('CREATE INDEX usernames_account ON usernames (accountKey)');
    },
  },
];
import { log } from '../log';
import { metrics } from '../metrics';
import { guardedInterval } from './beat';

// A character slot. The character — not the account — owns a PlayerDoc (inventory, stats,
// journal), and its id is the PlayerStore key. Lives on the SHARED account record so the
// same characters exist in every world; each world keeps only that character's position.
export interface CharacterSummary {
  id: string; // PlayerStore key; also the future private-world id
  name: string; // display name in-world
  createdAt: string;
  lastPlayedAt: string;
  // True once Morrowind's character creation (race/class/sign) FINISHED for this slot. Until
  // then the slot is provisional. Player state is never destroyed on the strength of this
  // flag — an in-progress creation resumes in place — but the flag gates the multiplayer
  // features that make no sense before a character exists.
  completed?: boolean;
}

export interface Account {
  name: string; // display casing as registered
  // Phase B: optional. An SSO-only account has no password at all — not an empty hash, not
  // a hash of a random string: absent. verifyLogin() refuses it cleanly.
  pwHash?: string;
  createdAt: string;
  lastSeenAt: string;
  rank: number; // 0 = player, >=1 = admin (seeded by editing the JSON by hand in M0)
  banned?: boolean;
  // Absent until the first authed session creates the first slot.
  characters?: CharacterSummary[];
  // Ids of characters this account has DELETED. The gateway and every world write this whole
  // document, so a write has to merge the character list rather than replace it (see
  // writeNow) — and a plain union would resurrect deleted slots forever. Bounded: the tail is
  // dropped, because a tombstone only has to outlive other processes' stale caches.
  deletedCharacters?: string[];
  // Onboarding profile. email is CONTACT data: it must never appear in any wire payload
  // or peer-visible surface — only the owner's own profile view and the CRM hook see it.
  // username is the unique public handle shown everywhere in-game (nametags, chat,
  // friends, admin views); account `name` remains the login identifier only.
  email?: string;
  // OT3-47: true only when the address came from a provider that verified it (OIDC
  // email_verified / Discord verified). A typed address is a contact hint, never proof of
  // ownership: nothing may link, ban or recover an account by it.
  emailVerified?: boolean;
  username?: string;
  marketingOptIn?: boolean;
  usernameChangedAt?: string; // rename rate-limit anchor
  /** OT3-323: a staff /handle change locks the handle until then: the player cannot change it
   *  (nor back to the offensive one) from the sign-in page or in game. */
  usernameLockedUntil?: string;
  // Web dashboard access, deliberately SEPARATE from `rank`. "May run /console in-game" and
  // "may edit [economy] in a browser" are different questions that usually travel together
  // and occasionally must not: a trusted in-world admin is not automatically someone who
  // should be able to rewrite the server's storage backend from a phone. Absent = no
  // dashboard access at all, which is the default for every account that ever registers.
  dashboardRole?: DashboardRole;
  // TOTP shared secret (base32) for the PASSWORD login path. Absent = not enrolled.
  totpSecret?: string;
  /** OT3-700: when this account redeemed the server's invite code (at sign-up, or later by
   *  signing in through an invite link), or an owner marked it invited on the dashboard.
   *  Absent = not invited, which every account made before OT3-700 is. With [content]
   *  serveToInvited on, it may read the server's own /mwdata without uploading its ESMs. */
  invitedAt?: string;
}

// Ordered least -> most privileged; `roleAtLeast` relies on the index.
export const DASHBOARD_ROLES = ['viewer', 'moderator', 'owner'] as const;
export type DashboardRole = (typeof DASHBOARD_ROLES)[number];

/** Does `have` meet or exceed `need`? Absent role = no access to anything gated. */
export function roleAtLeast(have: DashboardRole | undefined, need: DashboardRole): boolean {
  if (!have) return false;
  return DASHBOARD_ROLES.indexOf(have) >= DASHBOARD_ROLES.indexOf(need);
}

export const MAX_CHARACTERS = 8;

// Placeholder for a slot auto-created before character creation has run. Public (tile label,
// PlayerAppearance, other players' screens), so never derived from the account — an SSO
// account name is the person's real name.
export const DEFAULT_CHARACTER_NAME = 'Adventurer';
// Every label a slot can carry before chargen names it. Two paths create slots (auth
// auto-create and the launcher's "+ New character" tile) and they used different words, so a
// rename that knew only one left half the characters showing a placeholder forever.
// OT3-798: and the name the engine itself gives a character nobody named: the player NPC record's
// "player" (Morrowind.esm and Tribunal.esm FNAM), which a skipped chargen sends as the appearance
// name. Accepted, it was first come first served: the first such character was named "player" for
// good, every later one refused as "taken" (s845, cd895b59). As a placeholder it is refused like
// "Adventurer" (the session name stands in) and never written onto a slot.
const PLACEHOLDER_NAMES = new Set([DEFAULT_CHARACTER_NAME.toLowerCase(), 'new character', 'player']);
/** OT3-809: a name nobody chose (the engine's "player", the slot label). Refused as a name, but
 *  never reported to the player as a refusal: they did not type it. */
export function isPlaceholderCharacterName(name: string): boolean {
  return PLACEHOLDER_NAMES.has(name.trim().toLowerCase());
}

// Public handle rules: tighter than account names (no spaces — it is a handle, not a
// paragraph), case-insensitively unique, and never something that reads as staff.
export const HANDLE_MAX = 20; // play/index.html and launcher.html maxlength must match (test)
const USERNAME_RE = /^[A-Za-z0-9]{3,20}$/; // letters and numbers only — the public handle
const USERNAME_BLOCKLIST = new Set([
  'admin', 'administrator', 'moderator', 'mod', 'staff', 'gm', 'gamemaster',
  'system', 'server', 'owner', 'operator', 'support', 'virtastic', 'openmw',
  'opentes3', 'opentes', // OT3-675: the product's own name, so nobody plays as "OpenTES3"
]);
/** OT3-1063 finding 657: a staff word, or its plural. The callers also try two neighbouring words as one
 *  ("Game Master", "Mod-Erator") and a handle without the digits behind it ("admin1"). */
function readsAsStaff(word: string): boolean {
  return USERNAME_BLOCKLIST.has(word) || (word.endsWith('s') && USERNAME_BLOCKLIST.has(word.slice(0, -1)));
}
/** Finding 1791: what a name looks like over a head: a capital I and a 1 are an l there, a 0 is an o. A small i is not. */
export function nameLook(name: string): string {
  return name.trim().normalize('NFC').replace(/[I1]/g, 'l').replace(/0/g, 'o').toLowerCase();
}
const LOOKED_LIKE: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };
// The words that stand for a person with a say: refused as a part of a handle too ("AdminBob", "TheGM"), where
// "SystemShock" and "OpenMWFan" are only names.
const STAFF_PEOPLE = /^(?:admin|administrator|moderator|mod|staff|gm|gamemaster|support|operator|opentes3?|virtastic)s?$/;
function handleReadsAsStaff(handle: string): boolean {
  const whole = (h: string) => readsAsStaff(h) || readsAsStaff(h.replace(/\d+$/, ''));
  const plain = handle.toLowerCase();
  const read = (h: string) => h.replace(/[013457]/g, (d) => LOOKED_LIKE[d]!);
  if (whole(plain) || readsAsStaff(read(plain)) || readsAsStaff(read(plain.replace(/\d+$/, '')))) return true;
  return handle.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/).some((w) => STAFF_PEOPLE.test(w.toLowerCase()));
}
/** Finding 1793: a fellowship's name, which stands on the invitation a stranger reads. Narrower than for a person: a
 *  "Staff of Magnus" or a "Mod Squad" is only a name. A word of Latin and Cyrillic or Greek letters mixed is made to deceive. */
export function groupReadsAsStaff(name: string): boolean {
  const words = name.split(/[ '-]+/).flatMap((w) => w.split(/(?<=[a-z0-9])(?=[A-Z])/)).map((w) => w.replace(/[013457]/g, (d) => LOOKED_LIKE[d]!).toLowerCase());
  const people = /^(?:admin|administrator|moderator|gm|gamemaster|virtastic|opentese?)s?$/;
  return words.some((w, i) => people.test(w) || people.test((words[i - 1] ?? '') + w)
      || (/^(?:official|server|game)$/.test(words[i - 1] ?? '') && /^(?:staff|team|support|mods?|help)$/.test(w)))
    || name.split(/[ '-]+/).some((w) => /\p{Script=Latin}/u.test(w) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(w));
}
// Character names (OT3-32): what other players read over a head on the one public world. Words
// of letters joined by single spaces, apostrophes or hyphens ("M'aiq", "Jo-Ann Telvanni"),
// ASCII only so nobody can wear a look-alike of someone else's name.
const CHARACTER_NAME_RE = /^[A-Za-z]+(?:[ '-][A-Za-z]+)*$/;
const CHARACTER_NAME_MIN = 2;
const CHARACTER_NAME_MAX = 24;
// Names that would read as a god, a quest-critical NPC or the game itself. Whole-name match.
// ponytail: a short hand list, not the ESM's NPC table; feed it from the content table if
// players start impersonating lesser NPCs.
const RESERVED_CHARACTER_NAMES = new Set([
  'vivec', 'almalexia', 'sotha sil', 'dagoth ur', 'azura', 'nerevar', 'nerevarine', 'indoril nerevar',
  'caius cosades', 'fargoth', 'jiub', 'yagrum bagarn', 'divayth fyr', 'uriel septim', 'hasphat antabolis',
  'sixth house', 'tribunal', 'lord vivec', 'lord nerevar', 'the nerevarine',
  // OT3-450: the rest of the gods and the quest-critical or famous NPCs a stranger would trust.
  'mehrunes dagon', 'molag bal', 'malacath', 'boethiah', 'mephala', 'sheogorath', 'hircine',
  'clavicus vile', 'namira', 'nocturnal', 'meridia', 'peryite', 'jyggalag', 'hermaeus mora',
  'tiber septim', 'martin septim', 'helseth', 'king helseth', 'barenziah', 'queen barenziah',
  'hlaalu helseth', 'dagon fel', 'ghostgate', 'sul matuul', 'sul-matuul', 'aryon', 'neloth',
  'master neloth', 'athyn sarethi', 'tholer saryoni', 'brara morvayn', 'hassour zainsubani',
  'orvas dren', 'dram bero', 'ranis athrys', 'nibani maesa', 'crassius curio', 'larrius varro',
  'sjoring hard-heart', 'mehra milo', 'danso indules', 'edwinna elbert', 'ajira', 'sharn gra-muzgob',
  'trebonius artorius', 'volrina quarra', 'ralyn othravel', 'eno hlaalu', 'miner arobar',
  'hasphat antabolis', 'ra\'virr', 'ra-virr', 'kahlina', 'sinnammu mirpal', 'endryn llethan',
  'baladas demnevanni', 'gilvas barelo', 'tarhiel', 'tr\'dar', 'wulf', 'gaenor', 'wise woman',
]);
// Every Dagoth is a Sixth House lord; the whole family is off limits.
const RESERVED_NAME_PREFIXES = ['dagoth ', 'dagoth-'];
// OT3-450: the people of the world, from the content table (npcNames: a name exactly one NPC
// record carries). Only names of two or more parts are reserved ("Caius Cosades", "Ra'Virr",
// "Also-He-Washes"): a single-word NPC name
// ("Nina", "Aldi", "Anora") is often an ordinary first name, and refusing it would block players
// far more than it protects anyone; the famous single names are in the hand list above.
let npcReservedNames: ReadonlySet<string> = new Set();
export function setReservedNpcNames(names: Iterable<string>): number {
  const s = new Set<string>();
  for (const n of names) {
    const k = characterNameKey(n);
    if (/[ '-]/.test(k)) s.add(k);
  }
  npcReservedNames = s;
  return s.size;
}

/** Why a character name is refused, as a sentence the player can act on; null when it is fine. */
/** How two character names are compared (uniqueness, staff lookups): trimmed, Unicode NFC (so a
 *  precomposed and a combining "ñ" are one letter), then case-folded in full Unicode. Accents
 *  are kept: "Ñandu" and "ñandu" are one name, "Nandu" another. */
export function characterNameKey(name: string): string {
  return name.trim().normalize('NFC').toLowerCase();
}

/** OT3-1063 finding 102: a name typed in character creation by a character still in it. Creation
 *  writes no slot until ChargenComplete (adoptCharacter), so characterNameTaken, which reads the
 *  slots, cannot see it: two friends in the census office at once could both take "Nerevar" and
 *  both keep it. The world asks this with its live characters in creation (server.ts); the
 *  caller's own account never clashes, as with the slots. */
export function nameHeldInCreation(name: string, exceptAccountKey: string,
  inCreation: Iterable<{ accountKey: string; name: string | undefined }>): boolean {
  const want = characterNameKey(name);
  const look = nameLook(name);
  const me = exceptAccountKey.toLowerCase();
  for (const c of inCreation) {
    if (c.accountKey.toLowerCase() === me || typeof c.name !== 'string') continue;
    if (characterNameKey(c.name) === want || nameLook(c.name) === look) return true;
  }
  return false;
}

export function characterNameProblem(name: string): string | null {
  return characterNameProblemMsg(name)?.text ?? null;
}

/** OT3-721: the same, as a coded message (the in-world notice is rendered in the player's language). */
export function characterNameProblemMsg(name: string): Msg | null {
  const n = name.trim();
  if (n.length < CHARACTER_NAME_MIN || n.length > CHARACTER_NAME_MAX) {
    return msg('srv.name.length', { min: CHARACTER_NAME_MIN, max: CHARACTER_NAME_MAX });
  }
  if (!CHARACTER_NAME_RE.test(n)) return msg('srv.name.letters');
  const lower = n.toLowerCase();
  if (PLACEHOLDER_NAMES.has(lower) || RESERVED_CHARACTER_NAMES.has(lower) || RESERVED_CHARACTER_NAMES.has(nameLook(n)) || RESERVED_NAME_PREFIXES.some((x) => lower.startsWith(x))
    || npcReservedNames.has(characterNameKey(n))) return msg('srv.name.npc');
  const words = lower.split(/[ '-]/);
  if (words.some((w, i) => readsAsStaff(w) || (i > 0 && readsAsStaff(words[i - 1]! + w)))) return msg('srv.name.staff');
  return null;
}

// Deliberately loose: the point is catching typos ("a@b"), not RFC 5322 conformance.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const USERNAME_RENAME_COOLDOWN_MS = 7 * 24 * 3600 * 1000;
// After a rename the OLD handle stays reserved for its previous owner, so nobody can
// snatch it and impersonate them while friends still know them by it.
export const USERNAME_RESERVE_MS = 30 * 24 * 3600 * 1000;
// OT3-583: a case-only change of one's own handle (bob -> Bob) skips the rename cooldown, but
// each one is two writes and a PlayerJoinWorld to everyone in the world (Roster.renameLive), so
// alternating bob/BOB at the message rate flooded every client. One per this long per account.
export const USERNAME_CASE_COOLDOWN_MS = 60_000;

export function validUsername(username: string): 'ok' | 'badformat' | 'reserved-word' {
  if (!USERNAME_RE.test(username)) return 'badformat';
  if (handleReadsAsStaff(username)) return 'reserved-word';
  return 'ok';
}

export function validEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_RE.test(email);
}

const ARGON2_OPTS = { algorithm: Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

// A hash of a throwaway string, used to spend the same time on a failed lookup as on a real
// one. A CONSTANT rather than something computed at startup: verifying costs the same either
// way (the work is set by the parameters encoded in the string), while computing it lazily
// meant a promise that, if it ever rejected, stayed rejected for the life of the process and
// turned every subsequent failed login into a 500. Publishing it gives nothing away — it is
// the hash of a value nobody uses, and knowing a hash does not help you produce a password.
const DECOY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$RU6yeWfVvzoWBMQhyahFpg$K4iaLtJpJx++1tpgeJ4ot/gUn8Fueld+CkWt63pKBvQ';
// A login identifier is either a plain name or an email address. Plain names were the only
// option and the cap was 24, which rejected an email outright — and since the dashboard's
// setup wizard now asks for one, that rejection was the first thing a new operator hit.
//
// `name` is the LOGIN identifier only. What other players see is `username` (see the Account
// doc comment and server.ts's displayName), so putting an email here does not put it in
// chat, nametags or the friends list.
const NAME_RE = /^[A-Za-z0-9_ -]{2,32}$/;

// Deliberately narrower than RFC 5322: no quoted local parts, and the local charset is only
// letters, digits and . _ % + -. That is every address a real mailbox actually uses, and it
// contains no "/", no "\" and no space — which matters, because the lowercased name becomes
// a storage key that is concatenated into blob paths (locker.ts: `gamedata/${key}/...`).
// Consecutive dots are refused separately, so ".." can never appear either.
// Distinct from EMAIL_RE above, which validates the PROFILE email and is deliberately loose
// (it only has to catch typos). This one gates a value that becomes an account key, so it is
// strict on purpose.
const LOGIN_EMAIL_RE =
  /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

export function looksLikeEmail(name: string): boolean {
  return name.length <= 254 && !name.includes('..')
    && !name.startsWith('.') && !name.includes('.@') && LOGIN_EMAIL_RE.test(name);
}

export function validAccountName(name: string): boolean {
  return NAME_RE.test(name) || looksLikeEmail(name);
}

/**
 * Why a name was refused, in the words of what the person actually typed.
 *
 * "must be 2-24 characters: letters, numbers, spaces, _ or -" states the rule and leaves
 * you to diff it against your own input, which is how someone types an email address, reads
 * "letters, numbers", and concludes the server is broken. Name the offending character.
 */
export function accountNameProblem(name: string): string | null {
  if (validAccountName(name)) return null;
  const trimmed = name.trim();
  if (trimmed === '') return 'is required.';
  if (name !== trimmed) return 'has a space at the start or end. Remove it and try again.';
  if (name.includes('@')) {
    // They meant an email; say what is wrong with THIS email rather than offering the
    // plain-name rule, which is not the rule they were trying to follow.
    if (name.includes('..')) return 'has two dots in a row, which no mail provider allows.';
    if (!/@[^@]+\.[^@]+$/.test(name)) return 'looks like an email but has no domain after the @ (for example name@example.com).';
    if ((name.match(/@/g) ?? []).length > 1) return 'has more than one @.';
    return 'is not a valid email address. Check it for stray characters.';
  }
  if (trimmed.length < 2) return 'is too short: at least 2 characters.';
  if (trimmed.length > 32) return `is too long: ${trimmed.length} characters, and the limit is 32.`;
  const bad = [...trimmed].find((c) => !/[A-Za-z0-9_ -]/.test(c));
  if (bad !== undefined) {
    return `cannot contain "${bad}". Use an email address, or letters, numbers, spaces, _ and - only.`;
  }
  return 'is not usable. Try an email address instead.';
}

/** Refuse a v1 data dir: v2 boots on a fresh one (CL16). Every process that opens the shared
 *  dir (front door, worlds, the account CLI) goes through AccountStore, so this one check
 *  covers boot everywhere. */
export function assertV2DataDir(path: string): void {
  if (!existsSync(path)) return;
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const has = (name: string): boolean => {
      try { return db.prepare('SELECT 1 FROM schema_migrations WHERE name = ?').get(name) !== undefined; }
      catch { return false; } // no schema_migrations table: nothing applied yet
    };
    if (has('001-accounts') && !has(V2_BASELINE)) {
      throw new Error(`${path} is a v1 data dir. v2 starts on a fresh one (CL16): point the server at an empty data directory.`);
    }
  } finally {
    db.close();
  }
}

export class AccountStore {
  private cache = new Map<string, Account>(); // key = nameLower
  // Queued FIELDS, not queued docs: flush() patches exactly these onto a fresh read of the row.
  // Writing the whole cached doc back reverted whatever another process wrote since we read it.
  private dirty = new Map<string, Partial<Account>>();
  private flushTimer: NodeJS.Timeout;

  private readonly db: DatabaseSync;
  private readonly keysOnDisk = new Set<string>(); // existsNow() without touching the disk
  // H1: provisional character id -> the account it was handed to. A world is only ever built
  // for an id THIS account was given (or a real slot), never any string of the right shape.
  // In memory: a gateway restart forgets them and the launcher mints a fresh one.
  private readonly provisional = new Map<string, string>();
  private readonly caseChangedAt = new Map<string, number>(); // OT3-583, in memory: a restart may reset it
  private readonly provisionalBy = new Map<string, string[]>(); // OT3-586: account -> its ids, oldest first
  static PROVISIONAL_PER_ACCOUNT = 4;

  constructor(dataDir: string) {
    assertV2DataDir(join(dataDir, 'accounts.db'));
    this.db = openDb(join(dataDir, 'accounts.db'), ACCOUNT_MIGRATIONS);
    this.flushTimer = guardedInterval('accounts_flush', () => this.flush(), 30_000);
    this.flushTimer.unref();
    for (const r of this.db.prepare('SELECT key FROM accounts').all() as { key: string }[]) {
      this.keysOnDisk.add(r.key);
    }
  }

  // Write-through for the registration paths. An account that exists in memory but not in
  // storage means a crash right after signup loses it, and anything that looks the account up
  // from outside the process (erasure, another world) finds nothing.
  private writeNow(key: string, account: Account): void {
    // MERGE THE SLOT LIST, never replace it. The gateway and every world process hold their
    // own AccountStore over this one file and each writes the WHOLE document, so the last
    // flush won outright: a process whose cached copy predated a character wiped that
    // character off the account. Observed live — three player docs with real journals and an
    // account with ZERO slots, which is a finished character that has to run chargen again
    // because the character screen cannot see it. Read-through on get() fixed stale READS;
    // this is the same disease on the write side.
    //
    // Union by id, newest lastPlayedAt wins, minus this account's deletion tombstones — a
    // plain union would resurrect every deleted character the moment a stale process flushed.
    const row = this.db.prepare('SELECT doc FROM accounts WHERE key = ?').get(key) as
      { doc: string } | undefined;
    const merged: Account = { ...account };
    if (row) {
      try {
        const disk = JSON.parse(row.doc) as Account;
        const tombs = new Set([...(account.deletedCharacters ?? []), ...(disk.deletedCharacters ?? [])]);
        const byId = new Map<string, CharacterSummary>();
        for (const c of disk.characters ?? []) byId.set(c.id, c);
        for (const c of account.characters ?? []) {
          const prev = byId.get(c.id);
          // A slot we know about wins unless disk's copy was played more recently.
          if (!prev || (prev.lastPlayedAt ?? '') <= (c.lastPlayedAt ?? '')) byId.set(c.id, c);
        }
        for (const id of tombs) byId.delete(id);
        merged.characters = [...byId.values()];
        if (tombs.size > 0) merged.deletedCharacters = [...tombs].slice(0, 64);
      } catch { /* unreadable row: our copy is the best we have */ }
    }
    this.db.prepare('INSERT OR REPLACE INTO accounts (key, doc) VALUES (?, ?)')
      .run(key, JSON.stringify(merged));
    // Keep the in-memory copy consistent with what is now on disk, or the next mutation
    // would rebuild the same stale list and undo the merge we just did.
    account.characters = merged.characters;
    if (merged.deletedCharacters) account.deletedCharacters = merged.deletedCharacters;
    this.keysOnDisk.add(key);
  }

  // Sync lookups for user-initiated, low-frequency actions (Phase C friend requests and
  // blocks). Answered from the key set loaded at boot, so no query and nothing on a hot path
  // is tempted to block.
  existsNow(name: string): boolean {
    const key = name.toLowerCase();
    if (this.cache.has(key) || this.keysOnDisk.has(key)) return true;
    // The boot-time key set is a snapshot, and under the gateway the OTHER worlds keep
    // registering accounts into this same file all day. Whoever signed up after this world
    // started simply did not exist to us until a restart. One indexed primary-key lookup on a
    // path the comment above already calls low-frequency, memoised into the set so a repeat
    // never queries twice.
    const row = this.db.prepare('SELECT 1 AS hit FROM accounts WHERE key = ?').get(key);
    if (row) this.keysOnDisk.add(key);
    return row !== undefined;
  }

  // Display casing for an account that may be offline; undefined when it is not cached.
  cachedByKey(key: string): Account | undefined {
    return this.cache.get(key);
  }

  /** Account key -> public handle, ACROSS PROCESSES.
   *
   *  cachedByKey only knows accounts this process has touched, and every world is its own
   *  process — so a friend, a game owner or a pending request from anyone who onboarded
   *  elsewhere resolved to no display name at all, and every caller's fallback is the ACCOUNT
   *  KEY, which for an SSO account is the person's real name. That is the exact leak
   *  displayName was written to prevent, reopened by the process boundary. The usernames table
   *  is shared and already carries an index on accountKey (usernames_account) that nothing
   *  queried.
   *
   *  Rows with a reservedUntil are OLD handles held so nobody can impersonate the player;
   *  the live one is the row without it. The handle comes back lowercased (that is how the
   *  uniqueness table stores it) — the account doc holds the display casing, and reading that
   *  is an async disk hit this sync path cannot take. Lowercase and correct beats cased and
   *  leaking a login identifier. */
  usernameOf(key: string): string | undefined {
    const row = this.db
      .prepare('SELECT username FROM usernames WHERE accountKey = ? AND reservedUntil IS NULL')
      .get(key.toLowerCase()) as { username: string } | undefined;
    return row?.username;
  }

  // Username -> account key. Players type the PUBLIC HANDLE (it is what every social surface
  // shows), so anything resolving a typed name has to accept it. Case-insensitive, straight
  // off the uniqueness table that already owns the mapping.
  keyForUsername(username: string): string | undefined {
    const row = this.db
      .prepare('SELECT accountKey FROM usernames WHERE username = ?')
      .get(username.toLowerCase()) as { accountKey: string } | undefined;
    return row?.accountKey;
  }

  /** Read-modify-WRITE-THROUGH under one synchronous critical section.
   *
   *  THE CHARACTER-LOSS BUG. flush() writes `this.cache.get(key)` — the CACHED object — while
   *  get() replaced that cached object on every read-through miss. ChargenComplete issues two
   *  concurrent get()s on the same account, so the second one swapped the cache to a fresh
   *  object B while the caller still held A; adoptCharacter then pushed the character onto A
   *  and flush() wrote B. The player finished creation, the log said character.created, and
   *  the account kept zero slots — five finished characters were orphaned this way on the dev
   *  server, their PlayerDocs intact and nothing pointing at them.
   *
   *  Object identity was load-bearing and invisible. It is not any more: mutations re-read by
   *  KEY, apply, and write immediately (node:sqlite is synchronous, so this whole body runs
   *  without interleaving). A caller's stale Account reference is simply ignored. */
  private mutate<T>(account: Account, fn: (doc: Account) => T | undefined): T | undefined {
    const key = account.name.toLowerCase();
    // Fold what is on disk INTO the caller's object rather than building a rival copy, so
    // every holder of this account converges on one identity instead of diverging. Callers
    // read their own reference back immediately (Welcome lists account.characters), so a
    // mutation applied to a private copy is invisible to them — and a mutation applied to
    // THEIR copy while flush wrote a different one is how characters got lost.
    const row = this.db.prepare('SELECT doc FROM accounts WHERE key = ?').get(key) as
      { doc: string } | undefined;
    // No row: the account was erased (possibly by another process). Writing would resurrect it.
    if (!row) return undefined;
    // REPLACE, not overlay: Object.assign never deletes, so a key another process removed
    // (a revoked dashboardRole, a reset totpSecret, an unban) survived on a held object and
    // was written straight back.
    try {
      const disk = JSON.parse(row.doc) as Account;
      for (const k of Object.keys(account)) if (!(k in disk)) delete (account as unknown as Record<string, unknown>)[k];
      Object.assign(account, disk);
      this.withOwed(account); // finding 2836: whatever is written of the account next takes it along
    } catch { /* keep ours */ }
    const out = fn(account);
    if (out === undefined) return undefined; // the mutation declined; nothing to write
    this.writeNow(key, account); // keeps the cross-process character merge + tombstones
    this.cache.set(key, account); // this object is now THE cached one
    return out;
  }

  async get(name: string): Promise<Account | undefined> {
    const key = name.toLowerCase();
    const cached = this.cache.get(key);
    // Always read through, with this process's queued fields laid on top. A cached doc is only
    // a first impression: the gateway and every world share accounts.db, and each used to
    // serve whatever was true the first time it looked, forever. A long-running world then authenticated players
    // against a character list from another era — stale slots, stale completed flags — which
    // put one into a DELETED character's still-running world with inChargen wrongly false,
    // where the sim peer took the cell and froze the chargen guard. Third instance of the
    // same never-re-read disease (PlayerStore had it twice). Serving the dirty copy as-is also
    // hid a ban made elsewhere from a player who rejoined within the 30 s flush window.
    const row = this.db.prepare('SELECT doc FROM accounts WHERE key = ?').get(key) as
      { doc: string } | undefined;
    const loaded = row ? this.withOwed({ ...(JSON.parse(row.doc) as Account), ...this.dirty.get(key) }) : undefined;
    if (loaded) this.cache.set(key, loaded);
    // Row gone but cached: deletion raced us; the delete path owns cache eviction.
    return loaded ?? cached;
  }

  // 'exists' | 'badname' | the new account. Uniqueness is case-insensitive.
  async register(name: string, password: string): Promise<Account | 'exists' | 'badname'> {
    if (!validAccountName(name)) return 'badname';
    if (await this.get(name)) return 'exists';
    const now = new Date().toISOString();
    const account: Account = {
      name,
      pwHash: await hash(password, ARGON2_OPTS),
      createdAt: now,
      lastSeenAt: now,
      rank: 0,
    };
    const key = name.toLowerCase();
    this.cache.set(key, account);
    this.writeNow(key, account);
    metrics.accountsCreated.inc();
    return account;
  }

  // Phase B: an account created through SSO, with no password. The caller has ALREADY
  // checked that the name is free and picked one that cannot collide.
  async createSso(name: string): Promise<Account | 'exists' | 'badname'> {
    if (!validAccountName(name)) return 'badname';
    if (await this.get(name)) return 'exists';
    const now = new Date().toISOString();
    const account: Account = { name, createdAt: now, lastSeenAt: now, rank: 0 };
    const key = name.toLowerCase();
    this.cache.set(key, account);
    this.writeNow(key, account);
    metrics.accountsCreated.inc();
    return account;
  }

  // null on unknown account, an SSO-only account, or a wrong password (indistinguishable
  // to the caller by design). The pwHash guard is what keeps a password attempt against an
  // SSO-only account a clean refusal instead of an argon2 throw.
  async verifyLogin(name: string, password: string): Promise<Account | null> {
    const account = await this.get(name);
    // BURN THE SAME TIME ON A MISS. argon2id at these parameters takes tens of milliseconds,
    // so returning early for "no such account" or "SSO-only account with no password" made
    // the response time itself an account oracle — far outside network jitter, and the
    // identical error body did nothing to hide it. Verifying against a fixed throwaway hash
    // costs the same work and reveals nothing. Both the dashboard and the game login come
    // through here, so this covers both.
    if (!account?.pwHash) {
      await verify(DECOY_HASH, password).catch(() => false);
      return null;
    }
    return (await verify(account.pwHash, password)) ? account : null;
  }

  // Character slots. Mutations go through the dirty queue; callers hold a cached account
  // (every auth path has just awaited get()).
  /** An id for a character that does not exist yet. The slot is only written once creation
   *  FINISHES (adoptCharacter), so a player who quits during Morrowind's opening leaves
   *  nothing behind — no tile, no row, no doc. Nothing to hide and nothing to delete, which
   *  matters because the one signal that says "creation finished" is client-reported and can
   *  go missing: an earlier revision deleted real characters by treating its absence as proof
   *  of abandonment (see the regression test in characters.test.ts). */
  provisionalCharacterId(accountKey?: string): string {
    const id = `c${randomBytes(12).toString('hex')}`;
    if (accountKey !== undefined) {
      // OT3-586: an account holds at most PROVISIONAL_PER_ACCOUNT ids; its own oldest goes. A loop
      // of POST /auth/characters used to evict OTHER players' ids mid-chargen out of the shared map.
      const mine = this.provisionalBy.get(accountKey) ?? [];
      while (mine.length >= AccountStore.PROVISIONAL_PER_ACCOUNT) {
        const old = mine.shift()!;
        if (this.provisional.get(old) === accountKey) this.provisional.delete(old);
      }
      mine.push(id);
      this.provisionalBy.set(accountKey, mine);
      this.provisional.set(id, accountKey);
      // ponytail: oldest-first eviction at 10k; a player mid-chargen past that re-mints an id.
      if (this.provisional.size > 10_000) {
        const [oldId, oldAcct] = this.provisional.entries().next().value!;
        this.provisional.delete(oldId);
        const l = this.provisionalBy.get(oldAcct)?.filter((x) => x !== oldId);
        if (l && l.length > 0) this.provisionalBy.set(oldAcct, l); else this.provisionalBy.delete(oldAcct);
      }
    }
    return id;
  }

  /** H1: was this provisional id handed to this account? */
  isProvisionalFor(accountKey: string, charId: string): boolean {
    return this.provisional.get(charId) === accountKey;
  }

  /** Write a provisional character into the account, now that creation has finished. Same cap
   *  as createCharacter — the check has to happen HERE, since nothing was reserved up front. */
  adoptCharacter(account: Account, charId: string, name: string): CharacterSummary | 'full' | 'exists' | 'later' {
    const now = new Date().toISOString();
    const char: CharacterSummary = { id: charId, name, createdAt: now, lastPlayedAt: now, completed: true };
    try {
      return this.mutate(account, (doc) => {
        const chars = (doc.characters ??= []);
        if (chars.some((c) => c.id === charId)) return 'exists' as const;
        if (chars.length >= MAX_CHARACTERS) return 'full' as const;
        chars.push(char);
        return char;
      }) ?? 'full';
    } catch (err) { // finding 2836: a full disk; said once by the page, so it is kept here until it is written
      this.owedSlots.set(charId, { account, char });
      log('error', 'accounts.slot_flush_failed', { account: account.name, charId, error: String(err) });
      return 'later';
    }
  }
  /** Finding 2836: finished characters whose slot could not be written yet; every flush() tries again. */
  private readonly owedSlots = new Map<string, { account: Account; char: CharacterSummary }>();
  /** ...and meanwhile they are on the account all the same: a login by an id without a slot is a new game, which begins the record anew. */
  private withOwed(doc: Account): Account {
    for (const { account, char } of this.owedSlots.values()) {
      if (account.name.toLowerCase() !== doc.name.toLowerCase() || doc.deletedCharacters?.includes(char.id)) continue;
      const chars = (doc.characters ??= []);
      if (chars.length < MAX_CHARACTERS && !chars.some((c) => c.id === char.id)) chars.push({ ...char });
    }
    return doc;
  }
  /** OT3-3767. */
  owedSlotIds(): string[] { return [...this.owedSlots.keys()]; }

  createCharacter(account: Account, name: string): CharacterSummary | 'full' {
    return this.mutate(account, (doc) => {
      const chars = (doc.characters ??= []);
      if (chars.length >= MAX_CHARACTERS) return 'full' as const;
      return this.buildCharacter(chars, name);
    }) ?? 'full';
  }

  private buildCharacter(chars: CharacterSummary[], name: string): CharacterSummary {
    const now = new Date().toISOString();
    const char: CharacterSummary = {
      // 'c' + 24 hex chars, the shape resolveCharacter accepts for a provisional id.
      id: `c${randomBytes(12).toString('hex')}`,
      name,
      createdAt: now,
      lastPlayedAt: now,
    };
    chars.push(char);
    return char;
  }

  // Marks creation finished for a slot. Written through IMMEDIATELY rather than riding the
  // 30 s dirty sweep: finish creation, refresh inside that window, and the flag never reached
  // disk — the slot then looked like an unfinished creation on the next login. It fires once
  // per character, so the cost is nothing.
  completeCharacter(account: Account, charId: string): void {
    try {
      this.mutate(account, (doc) => {
        const char = doc.characters?.find((c) => c.id === charId);
        if (!char || char.completed) return undefined;
        char.completed = true;
        return true as const;
      });
    } catch (err) { // finding 2835: a join asks this too, for a character without the mark; the next login tries again
      log('warn', 'accounts.completed_flush_failed', { account: account.name, charId, error: String(err) });
    }
  }

  // Delete a character slot. The slot record goes; the character's PlayerDoc is erased by the
  // caller (it owns the PlayerStore). Returns false when the id does not belong to this
  // account — never trust a client-supplied id to name someone else's character.
  deleteCharacter(account: Account, charId: string): boolean {
    // No precheck against the caller's copy: mutate() re-reads the doc by key, so a check out
    // here can only disagree with the one inside. The closure below is the whole decision.
    const gone = this.mutate(account, (doc) => {
      const list = doc.characters;
      if (!list) return undefined;
      const at = list.findIndex((c) => c.id === charId);
      if (at < 0) return undefined;
      list.splice(at, 1);
      const tomb = doc.deletedCharacters ?? [];
      if (!tomb.includes(charId)) tomb.unshift(charId);
      doc.deletedCharacters = tomb.slice(0, 64);
      return true as const;
    }) === true;
    if (gone) this.owedSlots.delete(charId); // finding 2836: or the next flush() gave the deleted character its place back
    return gone;
  }

  // Chargen is where a character is really named; the name reaches the server in the
  // appearance. Only ever replaces the PLACEHOLDER, so a slot the player named themselves is
  // never overwritten. Flushed now: it is once per character and the tile shows it immediately.
  nameCharacter(account: Account, charId: string, name: string): void {
    // Never accept a placeholder AS the name: the client used to send the session name, which
    // before chargen is the slot label, so "New character" was written in as though the player
    // had chosen it — and then this guard refused every later correction, because the slot no
    // longer looked like a placeholder. Reject the placeholder on the way in as well as out.
    if (PLACEHOLDER_NAMES.has(name.trim().toLowerCase())) return;
    this.mutate(account, (doc) => {
      const c = doc.characters?.find((x) => x.id === charId);
      if (!c || c.name === name || !PLACEHOLDER_NAMES.has(c.name.toLowerCase())) return undefined;
      c.name = name;
      return true as const;
    });
  }

  /** OT3-32: another account already has a character by this name (case-insensitive, in any
   *  script: compared by characterNameKey in JS, since SQLite's lower() folds ASCII only, so
   *  "Ñandu" and "ñandu" are the same name; accents are NOT stripped, so "Nandu" differs).
   *  Only a NEW name is checked: two existing characters that collide only under this rule
   *  keep their names (nothing re-checks or renames them). The accounts row is written through
   *  on every mutate, so the table is current.
   *  ponytail: a JSON scan of every account; add a names table if chargen gets hot. */
  characterNameTaken(name: string, exceptAccountKey: string): boolean {
    const want = characterNameKey(name);
    const look = nameLook(name); // finding 1791
    return (this.db.prepare(
      `SELECT json_extract(c.value, '$.name') AS name FROM accounts, json_each(accounts.doc, '$.characters') c
        WHERE accounts.key <> ?`,
    ).all(exceptAccountKey.toLowerCase()) as { name: unknown }[])
      .some((r) => typeof r.name === 'string' && (characterNameKey(r.name) === want || nameLook(r.name) === look));
  }

  /** The ids of an account's characters, from the table. */
  characterIds(accountKey: string): string[] {
    return (this.db.prepare("SELECT json_extract(c.value, '$.id') AS id FROM accounts, json_each(accounts.doc, '$.characters') c WHERE accounts.key = ?")
      .all(accountKey.toLowerCase()) as { id: unknown }[]).flatMap((r) => typeof r.id === 'string' ? [r.id] : []);
  }

  /** The refusal for a character name, rules then uniqueness; null when it may be used. */
  characterNameRefusal(name: string, accountKey: string): string | null {
    return this.characterNameRefusalMsg(name, accountKey)?.text ?? null;
  }

  /** OT3-721: the same, as a coded message. */
  characterNameRefusalMsg(name: string, accountKey: string): Msg | null {
    return characterNameProblemMsg(name) ?? (this.characterNameTaken(name, accountKey) ? msg('srv.name.taken') : null);
  }

  /** OT3-194: staff force a new name on a character (the nameCharacter placeholder guard does
   *  not apply). Same rules and uniqueness as chargen. Returns the old name, or a refusal. */
  async renameCharacter(charId: string, name: string): Promise<{ old: string } | string> {
    const n = name.trim();
    const row = this.db.prepare(
      `SELECT accounts.key AS key FROM accounts, json_each(accounts.doc, '$.characters') c
        WHERE json_extract(c.value, '$.id') = ? LIMIT 1`,
    ).get(charId) as { key: string } | undefined;
    if (!row) return `No character "${charId}" on any account.`;
    const refusal = this.characterNameRefusal(n, row.key);
    if (refusal) return refusal;
    const account = await this.get(row.key);
    if (!account) return `No character "${charId}" on any account.`;
    return this.mutate(account, (doc) => {
      const c = doc.characters?.find((x) => x.id === charId);
      if (!c) return undefined;
      const old = c.name;
      c.name = n;
      return { old };
    }) ?? `No character "${charId}" on any account.`;
  }

  /** OT3-277: the account key that owns a character and the character's name, or undefined. */
  characterOwner(charId: string): { key: string; name?: string } | undefined {
    const row = this.db.prepare(
      `SELECT accounts.key AS key, json_extract(c.value, '$.name') AS name FROM accounts, json_each(accounts.doc, '$.characters') c
        WHERE json_extract(c.value, '$.id') = ? LIMIT 1`,
    ).get(charId) as { key: string; name: string | null } | undefined;
    return row ? { key: row.key, ...(row.name ? { name: row.name } : {}) } : undefined;
  }

  /** OT3-295: a character by its display name (case-insensitive) on any account, for staff
   *  tools naming an OFFLINE character. Undefined when none or when two characters share it. */
  characterByName(name: string): { charId: string; key: string; name: string } | undefined {
    // SQLite's lower() folds ASCII only, so a name with an Ñ is compared here, in JS.
    const want = characterNameKey(name);
    const rows = (this.db.prepare(
      `SELECT accounts.key AS key, json_extract(c.value, '$.id') AS id, json_extract(c.value, '$.name') AS name
        FROM accounts, json_each(accounts.doc, '$.characters') c`,
    ).all() as { key: string; id: string | null; name: string | null }[])
      .filter((r) => r.id && r.name && characterNameKey(r.name) === want);
    return rows.length === 1 ? { charId: rows[0]!.id!, key: rows[0]!.key, name: rows[0]!.name! } : undefined;
  }

  /** Finding 2866: whom a letter is for. A name on a letter is what people can read, over heads, in chat and in every
   *  list: the PUBLIC name, as a friend request or a whisper takes it (`online`: whoever is called that in the world). A
   *  public name stands for the character that player is in the world with (`playing`), else the one they played last.
   *  OT3-3805: a character's own name is shown to nobody but its player (`sender`), who may write to another of theirs by
   *  it; anybody else's is a name nobody has. */
  letterTo(name: string, sender: string, online: (name: string) => string | undefined, playing: (accountKey: string) => string | undefined):
  { charId: string; key: string; name: string } | undefined {
    const asked = name.trim();
    // Last, an account without a public name, which goes by its own; one that has a public name, or an address for its own, does not.
    const key = this.keyForUsername(asked) ?? online(asked)
      ?? (!asked.includes('@') && this.usernameOf(asked) === undefined && this.existsNow(asked) ? asked.toLowerCase() : undefined);
    const rows = (this.db.prepare(
      `SELECT json_extract(c.value, '$.id') AS id, json_extract(c.value, '$.name') AS name, json_extract(c.value, '$.lastPlayedAt') AS at
        FROM accounts, json_each(accounts.doc, '$.characters') c WHERE accounts.key = ?`,
    ).all(key ?? sender) as { id: string | null; name: string | null; at: string | null }[]).filter((r) => r.id);
    if (key === undefined) {
      const own = rows.find((r) => r.name && characterNameKey(r.name) === characterNameKey(asked));
      return own ? { charId: own.id!, key: sender, name: own.name! } : undefined;
    }
    const now = playing(key);
    const to = rows.find((r) => r.id === now) ?? rows.sort((a, b) => ((a.at ?? '') < (b.at ?? '') ? 1 : -1))[0];
    return to ? { charId: to.id!, key, name: to.name || name } : undefined;
  }

  touchCharacter(account: Account, charId: string): void {
    // Finding 2835: a date that could not be written (full disk, locked database) threw out of the join, after the way back in
    // had been spent: whoever lost the line then was out until saving worked again. A stamp keeps nobody out.
    try {
      this.mutate(account, (doc) => {
        const char = doc.characters?.find((c) => c.id === charId);
        if (!char) return undefined;
        char.lastPlayedAt = new Date().toISOString();
        return true as const;
      });
    } catch (err) {
      log('warn', 'accounts.last_played_flush_failed', { account: account.name, charId, error: String(err) });
    }
  }

  /** Finding 1791: somebody else has a handle that looks the same ("KaIdor" beside "Kaldor"). The index row holds small
   *  letters only, so the handles are read as they are shown. Asked when a handle is chosen, never of one there already. */
  private handleLooksTaken(username: string, exceptAccountKey: string): boolean {
    const look = nameLook(username);
    return (this.db.prepare("SELECT json_extract(doc, '$.username') AS name FROM accounts WHERE key <> ?")
      .all(exceptAccountKey) as { name: unknown }[]).some((r) => typeof r.name === 'string' && nameLook(r.name) === look);
  }

  // Onboarding. Sets/changes the unique public handle. The index write is awaited (a
  // uniqueness race must lose loudly, not eventually); the account itself rides the dirty
  // queue like every other mutation.
  async setUsername(
    account: Account,
    username: string,
  ): Promise<'ok' | 'badformat' | 'reserved-word' | 'taken' | 'cooldown'> {
    const valid = validUsername(username);
    if (valid !== 'ok') return valid;
    const accountKey = account.name.toLowerCase();
    const usernameLower = username.toLowerCase();
    const oldLower = account.username?.toLowerCase();
    if (oldLower === usernameLower) {
      // Case-only change of one's own handle: no uniqueness question and not the rename
      // cooldown, but its own short one (OT3-583). The same handle again is no change at all.
      if (account.username === username) return 'ok';
      const now = Date.now();
      const last = this.caseChangedAt.get(accountKey);
      if (last !== undefined && now - last < USERNAME_CASE_COOLDOWN_MS) return 'cooldown';
      if (this.caseChangedAt.size > 10_000) {
        for (const [k, t] of this.caseChangedAt) if (now - t >= USERNAME_CASE_COOLDOWN_MS) this.caseChangedAt.delete(k);
      }
      this.caseChangedAt.set(accountKey, now);
      this.mutate(account, (doc) => { doc.username = username; return 'ok'; });
      return 'ok';
    }
    if (account.usernameLockedUntil !== undefined && Date.parse(account.usernameLockedUntil) > Date.now()) return 'cooldown'; // OT3-323
    if (account.username !== undefined && account.usernameChangedAt !== undefined) {
      const since = Date.now() - Date.parse(account.usernameChangedAt);
      if (since < USERNAME_RENAME_COOLDOWN_MS) return 'cooldown';
    }
    // Uniqueness is the table's PRIMARY KEY now, not "a file exists at this path".
    const row = this.db
      .prepare('SELECT accountKey, reservedUntil FROM usernames WHERE username = ?')
      .get(usernameLower) as { accountKey: string; reservedUntil: string | null } | undefined;
    const existing = row
      ? { accountKey: row.accountKey, reservedUntil: row.reservedUntil ?? undefined }
      : undefined;
    if (existing && existing.accountKey !== accountKey) {
      const reserved = existing.reservedUntil !== undefined && Date.parse(existing.reservedUntil) > Date.now();
      if (reserved || existing.reservedUntil === undefined) return 'taken';
      // Reservation expired: the handle is free again.
    }
    if (this.handleLooksTaken(username, accountKey)) return 'taken';
    // The claim and the old handle's reservation are ONE transaction: a crash between them
    // would either free a handle nobody can reclaim or leave two rows pointing at this
    // account with no reservation window.
    const reservedUntil =
      oldLower !== undefined ? new Date(Date.now() + USERNAME_RESERVE_MS).toISOString() : undefined;
    tx(this.db, () => {
      const put = this.db.prepare(
        'INSERT OR REPLACE INTO usernames (username, accountKey, reservedUntil) VALUES (?, ?, ?)',
      );
      put.run(usernameLower, accountKey, null);
      // Keep the old handle pointing at us as a time-boxed reservation: nobody can take it
      // and impersonate the player their friends still know by that name.
      if (oldLower !== undefined) put.run(oldLower, accountKey, reservedUntil ?? null);
    });
    // WRITE-THROUGH, not the dirty queue. flush() writes this.cache.get(key) while get()
    // swaps the cached object on every clean read-through — the same shape that lost
    // characters. Here it was worse than a lost field: the usernames row above is already
    // committed, so a dropped write left the handle CLAIMED and reserved for 30 days while the
    // account doc had no username. The player reads as un-onboarded and nobody, including
    // them, can ever claim that handle.
    this.mutate(account, (doc) => {
      doc.username = username;
      doc.usernameChangedAt = new Date().toISOString();
      return 'ok';
    });
    return 'ok';
  }

  /** OT3-323: staff replace an (offensive) handle. The same format, reserved-word and uniqueness
   *  rules as setUsername, without the player's cooldown; the old handle is held for nobody to
   *  claim (a reservation in this account's name, at least as long as the lock), and the account
   *  cannot change its handle again until `lockUntil` (setUsername answers 'cooldown'). */
  async staffSetUsername(account: Account, username: string, lockUntil: number):
    Promise<{ ok: true; old?: string } | { ok: false; why: 'badformat' | 'reserved-word' | 'taken' | 'same' }> {
    const valid = validUsername(username);
    if (valid !== 'ok') return { ok: false, why: valid };
    const accountKey = account.name.toLowerCase();
    const usernameLower = username.toLowerCase();
    const old = account.username;
    const oldLower = old?.toLowerCase();
    if (old === username) return { ok: false, why: 'same' };
    if (oldLower !== usernameLower) {
      const row = this.db.prepare('SELECT accountKey, reservedUntil FROM usernames WHERE username = ?')
        .get(usernameLower) as { accountKey: string; reservedUntil: string | null } | undefined;
      if (row && row.accountKey !== accountKey && (row.reservedUntil === null || Date.parse(row.reservedUntil) > Date.now())) return { ok: false, why: 'taken' };
      if (this.handleLooksTaken(username, accountKey)) return { ok: false, why: 'taken' };
      const holdUntil = new Date(Math.max(lockUntil, Date.now() + USERNAME_RESERVE_MS)).toISOString();
      tx(this.db, () => {
        const put = this.db.prepare('INSERT OR REPLACE INTO usernames (username, accountKey, reservedUntil) VALUES (?, ?, ?)');
        put.run(usernameLower, accountKey, null);
        if (oldLower !== undefined) put.run(oldLower, accountKey, holdUntil);
      });
    }
    this.mutate(account, (doc) => {
      doc.username = username;
      doc.usernameChangedAt = new Date().toISOString();
      doc.usernameLockedUntil = new Date(lockUntil).toISOString();
      return 'ok';
    });
    return { ok: true, ...(old !== undefined ? { old } : {}) };
  }

  setEmail(account: Account, email: string, marketingOptIn?: boolean, verified = false): void {
    // Write-through: this takes a CALLER-HELD Account, so the dirty queue could write a
    // different object than the one just mutated. See setUsername.
    this.mutate(account, (doc) => {
      doc.email = email;
      if (verified) doc.emailVerified = true;
      else delete doc.emailVerified;
      if (marketingOptIn !== undefined) doc.marketingOptIn = marketingOptIn;
      return 'ok';
    });
  }

  // M8: rank/ban. Written through rather than queued — a ban that a later flush drops is a
  // banned player still playing. The account must be in cache (every caller has just awaited
  // get()).
  setRank(name: string, rank: number): void {
    const account = this.cache.get(name.toLowerCase());
    if (!account) return;
    this.mutate(account, (doc) => { doc.rank = rank; return 'ok'; });
  }

  // --- Web dashboard access -------------------------------------------------------------
  // These take the name and load through get(), unlike setRank/setBanned which only touch
  // the cache: the dashboard acts on accounts that are not online and so were never cached.

  async setDashboardRole(name: string, role: DashboardRole | undefined): Promise<boolean> {
    const account = await this.get(name);
    if (!account) return false;
    this.cache.set(name.toLowerCase(), account); // mutate() writes through the cached object
    this.mutate(account, (doc) => {
      if (role) doc.dashboardRole = role;
      else delete doc.dashboardRole;
      return 'ok';
    });
    return true;
  }

  /** Set (or replace) the password. Used by the lockout-recovery CLI path. */
  async setPassword(name: string, password: string): Promise<boolean> {
    const account = await this.get(name);
    if (!account) return false;
    const pwHash = await hash(password, ARGON2_OPTS);
    this.cache.set(name.toLowerCase(), account);
    this.mutate(account, (doc) => { doc.pwHash = pwHash; return 'ok'; });
    return true;
  }

  /** OT3-700: mark (or unmark) an account invited. Written through, like a ban: it decides
   *  what the account may download. False when the account does not exist. */
  async setInvited(name: string, invited: boolean): Promise<boolean> {
    const account = await this.get(name);
    if (!account) return false;
    this.cache.set(name.toLowerCase(), account);
    this.mutate(account, (doc) => {
      if (invited) doc.invitedAt ??= new Date().toISOString();
      else delete doc.invitedAt;
      return 'ok';
    });
    return true;
  }

  async setTotpSecret(name: string, secret: string | undefined): Promise<boolean> {
    const account = await this.get(name);
    if (!account) return false;
    this.cache.set(name.toLowerCase(), account);
    this.mutate(account, (doc) => {
      if (secret) doc.totpSecret = secret;
      else delete doc.totpSecret;
      return 'ok';
    });
    return true;
  }

  /** Finding 1253: the accounts whose e-mail a PROVIDER verified to be this one (never a typed address: anybody
   *  can type yours). For telling a player which sign-in is theirs, never for signing them in (H6). */
  keysByVerifiedEmail(email: string): string[] {
    const rows = this.db.prepare(`SELECT key FROM accounts WHERE json_extract(doc, '$.emailVerified') = 1
      AND lower(json_extract(doc, '$.email')) = ?`).all(email.trim().toLowerCase()) as { key: string }[];
    return rows.map((r) => r.key);
  }

  /**
   * Every account on disk. Small by construction — a self-hosted world's account table is
   * hundreds of rows, not millions — so the dashboard's browser and the first-run check can
   * both afford a full scan rather than carrying an index that has to be kept true.
   */
  listAll(): Account[] {
    const rows = this.db.prepare('SELECT key, doc FROM accounts').all() as
      { key: string; doc: string }[];
    const out: Account[] = [];
    for (const r of rows) {
      // Queued fields win, exactly as get() does: they are what this process is about to flush.
      try { out.push({ ...(JSON.parse(r.doc) as Account), ...this.dirty.get(r.key) }); } catch { /* unreadable row: skip */ }
    }
    return out;
  }

  /**
   * Does anyone hold dashboard `owner` yet? This is the first-run test: false means the
   * onboarding wizard runs, true means it does not. Deliberately NOT "is rank 3" — an
   * in-world owner seeded by [admin].owners has not necessarily ever opened the dashboard,
   * and treating them as one would skip setup on a server nobody has actually configured.
   */
  hasDashboardOwner(): boolean {
    return this.listAll().some((a) => a.dashboardRole === 'owner');
  }

  setBanned(name: string, banned: boolean): void {
    const account = this.cache.get(name.toLowerCase());
    if (!account) return;
    this.mutate(account, (doc) => {
      if (banned) doc.banned = true;
      else delete doc.banned;
      return 'ok';
    });
  }

  // Erasure (--delete-account): forget the cached copy so nothing rewrites the file we
  // are about to unlink.
  forget(name: string): void {
    const key = name.toLowerCase();
    this.cache.delete(key);
    this.dirty.delete(key);
    for (const [id, o] of [...this.owedSlots]) if (o.account.name.toLowerCase() === key) this.owedSlots.delete(id);
    // keysOnDisk too, or existsNow keeps answering true for an account whose row is about to
    // be unlinked — which made a deleted account still resolve for friend-request name lookup
    // until the next restart.
    this.keysOnDisk.delete(key);
  }

  // The one mutation that stays on the dirty queue on purpose: it fires on every join and
  // carries nothing anyone would miss, so batching it is right. Only the field is queued.
  touchLastSeen(name: string): void {
    const key = name.toLowerCase();
    const account = this.cache.get(key);
    if (!account) return;
    account.lastSeenAt = new Date().toISOString();
    this.dirty.set(key, { ...this.dirty.get(key), lastSeenAt: account.lastSeenAt });
  }

  // Patch the queued fields onto a FRESH read of the row, in one transaction. Never write the
  // cached doc: the gateway and every world share this file, and a world's copy from join time
  // reverted ranks, bans, dashboard roles and passwords set elsewhere since. A row that is gone
  // was erased; writing it back would resurrect the account.
  async flush(): Promise<void> {
    const owed = [...this.owedSlots];
    this.owedSlots.clear();
    for (const [charId, o] of owed) {
      if (this.adoptCharacter(o.account, charId, o.char.name) === 'full') log('warn', 'character.adopt_full', { account: o.account.name, charId });
    }
    const pending = [...this.dirty];
    this.dirty.clear();
    for (const [key, patch] of pending) {
      try {
        tx(this.db, () => {
          const row = this.db.prepare('SELECT doc FROM accounts WHERE key = ?').get(key) as
            { doc: string } | undefined;
          if (!row) return;
          this.db.prepare('UPDATE accounts SET doc = ? WHERE key = ?')
            .run(JSON.stringify({ ...(JSON.parse(row.doc) as Account), ...patch }), key);
        });
      } catch (err) {
        this.dirty.set(key, patch); // retry on the next flush
        log('error', 'accounts.flush_failed', { account: key, error: String(err) });
      }
    }
    void checkpointSoon(this.db); // OT3-954: off the event loop (persist/sqlite.ts, the disk worker)
  }

  async close(): Promise<void> {
    clearInterval(this.flushTimer);
    await this.flush();
    // OT3-954: shutdown only -- the loop has nothing left to serve. Folds the WAL back now (the sweeps
    // leave it to the disk worker), so the files a stopped world leaves are one .db each.
    checkpoint(this.db);
  }
}
