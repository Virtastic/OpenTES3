// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Phase C: friends, presence and invites. Storage lives in socialstore.ts; this file is the
// policy — who may see whom, who may contact whom, and what a reconnect looks like to your
// friends.
//
// Identity on the wire is the ACCOUNT KEY (`acct`), never the player id. Player ids are
// per-session, so an id-keyed friendship would expire on every reconnect; the live playerId
// is carried alongside, and only when the friend is actually online.

import { msg, type Msg } from '../l10n';
import { groupReadsAsStaff } from './accounts';
import type { Player, Roster } from './players';
import { SocialStore, type AccountKey, type PresenceRow } from './socialstore';
import type { LValue, LTable, JsLike } from '../proto/lser';
import { log } from '../log';
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MENTOR_MIN_LEVEL, NOVICE_MAX_LEVEL, noviceEligible, sanitizeChatText, serverLine } from './chat';
import { isChargenCell, parseExterior, cellsVisible } from './movement';
import { guardedTimeout } from './beat';
import { AskPatience } from './askpatience';

interface SocialTuning {
  requestTtlMs: number;
  maxOutstandingRequests: number;
  inviteTtlMs: number;
  // A rejoin within this window never shows as offline to friends. Without it, a client
  // that drops and auto-reconnects (which A1 makes routine) flashes offline/online to
  // everyone who has friended them.
  presenceGraceMs: number;
  // A party whose leader (or synced anchor) has been offline this long hands the lead (or the
  // anchor) on to the longest-present online member. 0 = never (the pre-fix behaviour).
  partyLeadGraceMs: number;
  // Unsolicited party invites and friend requests (anyone can type a handle): the same sender
  // to the same target once per pairCooldownMs; a sender at most senderCap per spamWindowMs;
  // a target at most targetCap from NON-friends per spamWindowMs. Refused as too_many_requests.
  pairCooldownMs?: number;
  senderCap?: number;
  targetCap?: number;
  /** Finding 1799: the same for friend requests. Ten friends on their first evening are nine requests to one of them:
   *  at six, three were told "Too many requests pending" for up to ten minutes. */
  friendTargetCap?: number;
  spamWindowMs?: number;
}

export const socialTuning: SocialTuning = {
  requestTtlMs: 7 * 24 * 60 * 60 * 1000,
  maxOutstandingRequests: 50,
  inviteTtlMs: 2 * 60 * 1000,
  presenceGraceMs: 15_000,
  partyLeadGraceMs: 2 * 60_000,
  pairCooldownMs: 30_000,
  senderCap: 10,
  targetCap: 6,
  friendTargetCap: 10,
  spamWindowMs: 10 * 60_000,
};

// Finding 589: a party invite to somebody still creating their character. They have no chat and no Social panel
// until they leave the Census office, so it is kept (creation takes as long as it takes) and told on the way out,
// with time to read the welcome first.
const CREATION_INVITE_TTL_MS = 2 * 60 * 60_000;
const AFTER_CREATION_INVITE_TTL_MS = 10 * 60_000;

interface FriendView {
  acct: AccountKey;
  name: string;
  online: boolean;
  playerId?: number;
  cellKey?: string;
}

// Who may see where you are, and who may invite you.
//   public  — anyone in the world
//   friends — friends only (the default; matches what Phase C shipped)
//   private — nobody; you appear online with no location, and invites are refused
// This is a PRIVACY control, so the server enforces it on every path that could disclose a
// location or deliver an invite. A client-side filter would be decorative.
// ('party' was a mode once; the party concept is gone and the migration maps it to 'friends'.)
const PRESENCE_MODES = ['public', 'friends', 'private'] as const;
type PresenceMode = (typeof PRESENCE_MODES)[number];
const DEFAULT_PRESENCE: PresenceMode = 'friends';

type SocialFailure =
  | 'no_such_player'
  | 'blocked'
  | 'already_friends'
  | 'self'
  | 'too_many_requests'
  | 'no_request'
  | 'not_online'
  | 'not_friends'
  | 'private'
  | 'revoked'
  | 'too_low'
  | 'not_leader'
  | 'party_full'
  | 'in_party'
  | 'not_in_party'
  | 'cannot_afford'
  | 'disabled'
  | 'not_allowed'
  | 'cooldown'
  | 'in_combat'
  | 'no_teleport'
  // OT3-503 (layers): the party plays in a layer that is at its hard cap.
  | 'layer_full'
  // OT3-650: fellowships.
  | 'in_fellowship'
  | 'not_in_fellowship'
  | 'fellowship_full'
  | 'bad_name'
  | 'name_taken';

/** OT3-450: [social] inspect. */
export type InspectMode = 'off' | 'party' | 'friends' | 'all';
/** OT3-450: an inspect shows only what is already visible on the body: no pack, no sheet. */
export interface InspectView { level: number; race: string; class: string; equipped: string[] }
/** OT3-450: an inspector gets one answer per INSPECT_GAP_MS and INSPECT_CAP per minute. */
export const INSPECT_GAP_MS = 1_000;
export const INSPECT_CAP = 15;
const INSPECT_WINDOW_MS = 60_000;

/** OT3-450: summon a party member to you ([social] summonFriend). */
export interface SummonRules {
  enabled: boolean;
  /** What the summoned member pays (server-taken, as the group travel fare). */
  fareGold: number;
  /** One summon per summoner per this long. */
  cooldownMs: number;
  /** Cells nobody may be summoned into (case-insensitive prefix of the cell name). */
  denyCells: string[];
}

/** OT3-650: how many accounts a fellowship holds. A friend group, not a guild (OT3-424). */
export const FELLOWSHIP_MAX = 30;
/** OT3-650: a fellowship invite waits this long (the invitee is usually offline when it is sent). */
export const FELLOWSHIP_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** OT3-650: a fellowship's name: 3 to 24 letters, digits, spaces, apostrophes and hyphens,
 *  starting with a letter or digit. Returns the tidied name, or undefined. */
export function fellowshipName(raw: string): string | undefined {
  const n = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (n.length < 3 || n.length > 24) return undefined;
  return /^[\p{L}\p{N}][\p{L}\p{N} '\-]*$/u.test(n) && !groupReadsAsStaff(n) ? n : undefined;
}

/** Finding 302: a guard's arrest window holds this long at most (quests.ts FORCED_DIALOGUE_MS). */
const ARREST_HOLD_MS = 120_000;

/** OT3-106: party size cap. */
export const PARTY_MAX = 6;
/** OT3-73: how many looking-for-group players the party finder lists. */
const FINDER_MAX = 10;
/** Finding 1885: how long a paid ride that never arrived is kept, and how long after a join its place is looked at
 *  (a page that made the trip on a dead line says so in its first seconds, finding 1441). */
export const RIDE_KEPT_MS = 10 * 60_000;
export const RIDE_LOOK_MS = 8_000;
/** OT3-79: how long a "follow the leader?" prompt stays answerable. */
export const FOLLOW_TTL_MS = 60_000;
/** OT3-579: a PartyTravel is believed only this soon after the leader's accepted cell change. */
export const PARTY_TRAVEL_WINDOW_MS = 15_000;
/** Finding 2400: ...but it waits its turn in the page's outbox, up to 600 events at 20 a second: after the move, and after a join. */
export const PARTY_TRAVEL_TOLD_MS = 30_000;
/** Finding 2000: how long after the move a trip may still be told, by a session that has just come back. */
export const TRIP_RETOLD_MS = 120_000;
const besidePort = (cell: string, from: string): boolean => cell === from
  || (parseExterior(cell) !== null && parseExterior(from) !== null && cellsVisible(cell, from));
/** Finding 082: the most game hours one trip takes. Vvardenfell's longest strider or boat leg is
 *  well under 12 h at the retail fTravelTimeMult (16000 u per hour); a claim beyond is clamped. */
export const MAX_TRAVEL_HOURS = 24;
/** Finding 082: a claimed trip's hours as a whole number in [0, MAX_TRAVEL_HOURS] (the engine
 *  truncates: travelwindow.cpp `int hours = d / fTravelTimeMult`). */
export function travelHours(h: unknown): number {
  const n = typeof h === 'number' && Number.isFinite(h) ? Math.floor(h) : 0;
  return Math.max(0, Math.min(n, MAX_TRAVEL_HOURS));
}

/** How long a presence row stays believable without a refresh. Comfortably longer than the
 *  heartbeat, so a hiccup does not blink everyone offline, and short enough that a world which
 *  died without cleaning up ages out rather than leaving ghosts online forever. */
const PRESENCE_TTL_MS = 30_000;

interface SocialDeps {
  store: SocialStore;
  roster: Roster;
  /** This world's id, so shared presence can name where a player actually is. */
  worldId?: string;
  // Display name for an account that may be offline. Returns undefined for an unknown one.
  displayName(acct: AccountKey): string | undefined;
  // Resolve a typed-in display name to an account key (case-insensitive).
  resolveName(name: string): AccountKey | undefined;
  /** OT3-278 (wire F7): the account of a CHARACTER by its name (players report what they saw). */
  characterAccount?(name: string): AccountKey | undefined;
  now(): number;
  // OT3-67: the character's level, for the Novice channel and the mentor opt-in. Absent = 1.
  levelOf?(player: Player): number;
  // OT3-84: the character's journal (questId -> stage), for the party's out-of-phase hint.
  journalOf?(player: Player): Record<string, number>;
  // OT3-273: a party, its leader or its phase anchor changed (phase/partyphase.ts refresh).
  partyChanged?(): void;
  // OT3-503 (layers, off by default): a party plays in ONE layer, its leader's. Refuse a join
  // into a leader's layer at its hard cap; after a join, move the joiner there (a handoff).
  // Absent (layers off, one world) = a party never spans processes and nothing moves.
  partyLayerRefusal?(acct: AccountKey, leader: AccountKey): 'layer_full' | undefined;
  partyJoined?(acct: AccountKey, leader: AccountKey): void;
  // OT3-114: the character's current/base health, magicka and fatigue, for the party frame.
  busyOf?(player: Player): boolean; // OT3-105
  /** Finding 2862: `player` has just blocked `other`, who is here: a duel or a trade between them ends. */
  blockedNow?(player: Player, acct: AccountKey, other?: Player): void;
  vitalsOf?(player: Player): { hp: [number, number]; mp: [number, number]; ft: [number, number] } | undefined;
  /** OT3-450: [social] inspect -- who may inspect a character. Absent = 'party'. */
  inspect?: InspectMode;
  /** OT3-450: what an inspect shows: what a player standing beside them already sees. */
  inspectOf?(player: Player): InspectView | undefined;
  /** OT3-450: [social] summonFriend and its rules. Absent = off. */
  summon?: SummonRules;
  /** OT3-450: a player who may not be moved or move someone right now (summon). */
  inCombat?(player: Player): boolean;
  /** Finding 1802: whose world this player is shown while the leader's place is lent (partyphase.ts). */
  lentAnchor?(player: Player): AccountKey | undefined;
  downed?(player: Player): boolean;
  /** Finding 692: this player is in a place their open quest sent them into once (questplace.ts):
   *  a party teleport would leave them outside for good. Vanilla turns teleporting off there. */
  questHeld?(player: Player): boolean;
  /** OT3-1063 (finding 302): the player holds an NPC conversation (a DialogueLock). */
  talking?(player: Player): boolean;
  /** OT3-450: take `gold` from this player's pack on the server (Trades.charge): the group
   *  travel fare. false = they cannot cover it (nothing taken). Absent = the client pays (old). */
  chargeGold?(player: Player, gold: number, reason: string): boolean;
  /** OT3-3807: a fare back into their pack: the ride it paid for was never made. false = not written, nothing given. */
  refundGold?(player: Player, gold: number, reason: string): boolean;
  // A4/3.8: file a report into the moderation queue (the same store /report writes).
  /** OT3-650: the public-channel word filter (chat.ts makeChatFilter), applied to fellowship
   *  names: a name every member wears is as public as a world line. Absent = no filtering. */
  nameFilter?(text: string): string;
  /** OT3-536: the secret wireId hashes under. Pass loadWireSecret(sharedDir) so an account's
   *  wire id survives a restart and agrees between worlds. Absent = a per-process secret. */
  wireSecret?: Buffer;
  report?(doc: {
    reporter: { id: number; account: string; name: string };
    target: { id: number | null; account: string | null; name: string; cellKey: string | null };
    reason: string;
  }): Promise<unknown>;
}

/** OT3-536: the wire-id secret, kept in `dir` (the shared dir every world of this server reads)
 *  as `social-wire-secret`, 0600, minted on first use like gateway-token and peer-password.
 *  An unreadable or unwritable dir falls back to a per-process secret (ids then change on a
 *  restart, the old behaviour) rather than failing the boot. */
export function loadWireSecret(dir: string): Buffer {
  const path = join(dir, 'social-wire-secret');
  const read = (): Buffer | undefined => {
    if (!existsSync(path)) return undefined;
    const b = Buffer.from(readFileSync(path, 'utf8').trim(), 'base64url');
    return b.length >= 32 ? b : undefined;
  };
  try {
    const have = read();
    if (have) return have;
    mkdirSync(dir, { recursive: true });
    const minted = randomBytes(32);
    const text = minted.toString('base64url');
    // Two worlds starting on a fresh shared dir race here: create-if-absent ('wx'), and the loser
    // reads the winner's secret back (waiting out the instant between its create and its write),
    // so every world hashes under ONE secret.
    try {
      writeFileSync(path, text, { mode: 0o600, flag: 'wx' });
      return minted;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    for (let i = 0; i < 50; i++) {
      const won = read();
      if (won) return won;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
    // Present but still short half a second on (a damaged file): replace it, as before.
    writeFileSync(path, text, { mode: 0o600 });
    log('warn', 'social.wire_secret_replaced', { path });
    return minted;
  } catch (e) {
    log('warn', 'social.wire_secret_unpersisted', { error: String(e) });
    return randomBytes(32);
  }
}

export class Social {
  private readonly d: SocialDeps;
  private readonly tuning: SocialTuning;
  // acct -> timer that will announce them offline once the grace window lapses.
  private readonly offlineTimers = new Map<AccountKey, NodeJS.Timeout>();
  // Latched by stop(). Guards against re-arming timers while the server is tearing down.
  private stopped = false;
  // Invites live in the SHARED STORE (socialstore `invite`), not here. They used to be an
  // in-memory Map, which meant an invite could only ever reach someone already connected to
  // the SAME world process — so "invite your friend" worked exactly when you did not need
  // it. A TTL plus the expiry sweep is what stops a restart resurrecting dead invitations,
  // which is what the memory-only design was really buying.
  /** Cached for a second: a friend list of N would otherwise scan the table N times. */
  private presenceCache: { at: number; rows: PresenceRow[] } | undefined;
  /** OT3-632: the party invites this process has already pushed to each player here (inviter
   *  accounts), so the heartbeat sends only the ones that were never pushed. */
  private partyInvitePushed = new Map<AccountKey, Set<AccountKey>>();

  constructor(deps: SocialDeps, tuning: SocialTuning = socialTuning) {
    this.d = deps;
    this.tuning = tuning;
    this.wireSecret = deps.wireSecret ?? randomBytes(32);
  }

  // OT3-278: WHAT ANOTHER CLIENT IS TOLD AN ACCOUNT IS. The account key is the login identifier
  // (for a password account, the login name: half a credential), and it rode every friend row,
  // party row, finder row and invite to other players. The wire now carries an opaque id: an
  // HMAC of the key under a per-process secret, so it is stable for the life of this world
  // process (a heartbeat snapshot matches the last one) and means nothing outside it. Inbound
  // `acct` fields are mapped back (acctIn); a raw key is still accepted, as before, for older
  // clients and the harness. Staff tools read accounts server-side and are unaffected.
  // OT3-536: the secret is read from the shared data dir (loadWireSecret), not minted per
  // process: with a per-process secret every deploy, restart or crash gave every account a new
  // id, so the party leader, member and friend rows and the invites a client held from before
  // it no longer matched anything (s426: 'the party leader changed across the deploy' with no
  // handover), and two layer worlds named one account differently. The id is therefore a STABLE
  // pseudonym (across restarts, worlds and renames), a known trade-off (docs/DECISIONS-V2.md).
  private readonly wireSecret: Buffer;
  private readonly fromWire = new Map<string, AccountKey>();
  wireId(acct: AccountKey): string {
    if (acct === '') return '';
    const id = 'p' + createHmac('sha256', this.wireSecret).update(acct).digest('hex').slice(0, 20);
    if (!this.fromWire.has(id)) {
      if (this.fromWire.size > 200_000) this.fromWire.clear(); // bounded; a stale id answers no_such_player
      this.fromWire.set(id, acct);
    }
    return id;
  }
  acctIn(v: string): AccountKey { return this.fromWire.get(v) ?? v; }
  /** A display name for the wire: never the account key as a fallback. OT3-980: an account
   *  with no handle (requireProfile off: the harness, any account that skipped the profile) is
   *  named by its CHARACTER while it is in the world (server.ts displayName falls back to the
   *  roster), and that fallback ends the moment it logs out -- the party frame's offline row
   *  for it read "Someone", so a party never saw WHO had left (s874: "A's frame has C offline"
   *  timed out on a row named Someone). The last in-world name this process saw stands in
   *  instead: the same name the frame showed a second earlier, nothing new disclosed. */
  private nameOf(acct: AccountKey): string { return this.d.displayName(acct) ?? this.lastNames.get(acct) ?? 'Someone'; }
  /** OT3-980: account -> the name it last had in this world (onJoin, onLeave, every frame row). */
  private readonly lastNames = new Map<AccountKey, string>();
  private rememberName(p: Player): void {
    if (p.system || p.bot || !p.name) return;
    if (this.lastNames.size > 50_000 && !this.lastNames.has(p.accountKey)) this.lastNames.clear(); // bounded
    this.lastNames.set(p.accountKey, p.name);
  }

  // Reports are retained by TIME, not count, so one player could file thousands inside the
  // window. A real report takes longer than this to write. Keyed per reporter AND target:
  // two griefers in one minute is two reports, the same one twice is spam.
  private readonly lastReportAt = new Map<string, number>();
  private static readonly REPORT_COOLDOWN_MS = 30_000;
  // OT3-278 (wire F7): and per REPORTER, whatever the target: five in ten minutes is a bad evening,
  // fifty is a flood. Over it the report is answered 'too_soon' and not written.
  private readonly reportsBy = new Map<AccountKey, number[]>();
  private static readonly REPORTS_PER_WINDOW = 5;
  private static readonly REPORT_WINDOW_MS = 10 * 60_000;

  // OT3-278: invite/request spam. In memory per world process: a sender spread across worlds
  // gets a cap per world, which still bounds the toasts any one target sees per window.
  private readonly spamSent = new Map<string, number[]>();
  /** Finding 2864: what `from` asked of `to` without a yes, over every kind of asking (as trades and duels, finding 1836). */
  private readonly patience = new AskPatience();
  private spamRefused(kind: 'party' | 'friend' | 'fellowship', from: AccountKey, to: AccountKey): boolean {
    const t = this.tuning;
    const now = this.d.now();
    const win = t.spamWindowMs ?? 600_000;
    const recent = (k: string): number[] => {
      const a = (this.spamSent.get(k) ?? []).filter((x) => now - x < win);
      this.spamSent.set(k, a);
      return a;
    };
    const pair = recent(`${kind}|p|${from}|${to}`);
    const sender = recent(`${kind}|s|${from}`);
    const friends = this.d.store.areFriends(from, to);
    const target = recent(`${kind}|t|${to}`);
    const refuse = (pair.length > 0 && now - pair[pair.length - 1]! < (t.pairCooldownMs ?? 30_000))
      || sender.length >= (t.senderCap ?? 10)
      || (!friends && this.patience.spent(from, to, now))
      || (!friends && pair.length === 0 && target.length >= (kind === 'friend' ? t.friendTargetCap ?? 10 : t.targetCap ?? 6));
    if (refuse) {
      log('info', 'social.spam_refused', { kind, from, to, sent: sender.length, received: target.length });
      return true;
    }
    // How many DIFFERENT strangers may ask: one who asks again does not use up the others' places (finding 2864).
    if (!friends && pair.length === 0) target.push(now);
    if (!friends) this.patience.asked(from, to, now);
    pair.push(now); sender.push(now);
    if (this.spamSent.size > 50_000) this.spamSent.clear(); // bounded; a clear only forgives
    return false;
  }

  // ------------------------------------------------------------------ presence

  private onlinePlayer(acct: AccountKey): Player | undefined {
    const p = this.d.roster.activeForAccount(acct);
    return p?.inWorld ? p : undefined;
  }

  /** PRESENCE IS SERVER-WIDE, not per-world. Every world is its own process with its own
   *  roster, so asking the local roster alone answered "is my friend online?" with "is my
   *  friend in MY process?" — the front door and a restarting world each hold their own
   *  roster. Local first (it is authoritative and current), then the
   *  shared presence table for everyone else. */
  private presenceOf(acct: AccountKey): { online: boolean; cellKey?: string; world?: string } {
    const local = this.onlinePlayer(acct);
    if (local) return { online: true, cellKey: local.cellKey, world: this.d.worldId };
    const row = this.presentRows().find((r) => r.account === acct);
    return row ? { online: true, cellKey: row.cellKey, world: row.world } : { online: false };
  }

  /** Cached for one tick of calls: a friend list of N asks N times, and this is a table scan.
   *  Finding 752: a row that names THIS world counts only while the roster has them in it. Who had just
   *  left stood in the cached rows for up to a second, and whoever logged in then was told they were
   *  online until the next beat; so did, for 30 s, everybody a crash had thrown out of this world. */
  private presentRows(): PresenceRow[] {
    const now = this.d.now();
    if (!this.presenceCache || now - this.presenceCache.at >= 1000) this.presenceCache = { at: now, rows: this.d.store.presentEverywhere(now, PRESENCE_TTL_MS) };
    const here = this.d.worldId;
    return this.presenceCache.rows.filter((r) => here === undefined || r.world !== here || this.onlinePlayer(r.account) !== undefined);
  }

  /** How the VIEWER stands with this person: already friends, or a request pending in either
   *  direction. The Players list offered "add friend" to everyone — including people you were
   *  already friends with, and people whose request you had already sent — because a roster row
   *  carries only {id, name} and the client was guessing the account key from the display name,
   *  which has not matched since handles were introduced.
   *
   *  Computed here and sent as FLAGS rather than shipping the account key: an account key is
   *  the login identifier, which for an SSO account is the person's real name. The panel needs
   *  to know the relationship, not who someone is. */
  relationTo(viewer: AccountKey, subject: AccountKey): { friend?: true; reqOut?: true; reqIn?: true } {
    if (viewer === subject) return {};
    const now = this.d.now();
    if (this.d.store.areFriends(viewer, subject)) return { friend: true };
    if (this.d.store.hasRequest(viewer, subject, now)) return { reqOut: true };
    if (this.d.store.hasRequest(subject, viewer, now)) return { reqIn: true };
    return {};
  }

  /** relationTo for a WHOLE list, in three queries instead of three per subject.
   *
   *  The Players panel is rebuilt every 10 seconds for every player in the world, against
   *  everyone online server-wide — so relationTo ran once per PAIR, each call costing up to
   *  three freshly-prepared SQLite statements against the cross-process WAL file, on the event
   *  loop. At 200 players here and 256 online that is ~51,000 pairs and up to ~150,000
   *  synchronous queries every 10 seconds, in every world process at once. Invisible below
   *  about 50 concurrent players and a wall above it. */
  relationsFor(viewer: AccountKey): (subject: AccountKey) => { friend?: true; reqOut?: true; reqIn?: true } {
    const now = this.d.now();
    const friends = new Set(this.d.store.friendsOf(viewer).map((f) => f.account));
    const out = new Set(this.d.store.sentTo(viewer, now));
    const inc = new Set(this.d.store.pendingFor(viewer, now));
    return (subject) => {
      if (viewer === subject) return {};
      if (friends.has(subject)) return { friend: true };
      if (out.has(subject)) return { reqOut: true };
      if (inc.has(subject)) return { reqIn: true };
      return {};
    };
  }

  /** Everyone online anywhere on the server, for the Players list. */
  onlineEverywhere(): PresenceRow[] {
    return this.presentRows();
  }

  /** Re-send the friend panel to everyone here.
   *
   *  The view is pushed when the RELATIONSHIP changes — someone accepts, leaves, is removed —
   *  which is correct for membership and useless for presence: the panel said "Offline" about
   *  someone the player could see standing in front of them. Presence moves on its own
   *  heartbeat, so the view has to follow it. */
  refreshPresenceViews(): void {
    this.presenceCache = undefined; // the whole point is to pick up what changed elsewhere
    for (const p of this.d.roster.inWorld()) {
      if (p.system || p.bot) continue; // nothing is listening on those peers
      this.sendFriendList(p);
      this.pushPendingPartyInvites(p);
    }
  }

  /** The party invites this player can answer now: none in creation (finding 589: onCreationDone tells
   *  them) and none in a party (moot, partyAccept refuses). */
  private openPartyInvites(player: Player): AccountKey[] {
    const acct = player.accountKey;
    if (player.inChargen === true || this.d.store.partyOf(acct)) return [];
    return this.d.store.partyInvitesFor(acct, this.d.now()).filter((from) => !this.d.store.blockedEitherWay(acct, from));
  }

  /** OT3-632: A PARTY INVITE CROSSES A WORLD OR LAYER ON THE HEARTBEAT. partyInvite pushes
   *  PartyInviteReceived through the local roster only, and drainInvites runs at join, so an
   *  invite to someone playing in another process (another layer of a crowded world, s540) was
   *  stored, answered 'ok' to the leader and never shown until the invitee reconnected: two
   *  friends in one town but different layers could not party up, and the party is the only
   *  way to join the leader's layer. Friend requests and world invites cross in the FriendList
   *  snapshot; party invites have their own event, so the heartbeat pushes each pending one
   *  that this process has not pushed yet (the client keeps one per inviter either way). */
  private pushPendingPartyInvites(player: Player): void {
    if (player.inChargen === true) return; // finding 589: onCreationDone tells them
    const acct = player.accountKey;
    const pending = this.openPartyInvites(player);
    const was = this.partyInvitePushed.get(acct);
    const now = new Set<AccountKey>();
    for (const from of pending) {
      now.add(from);
      if (was?.has(from)) continue;
      player.peer.sendEvent('PartyInviteReceived', { fromAcct: this.wireId(from), fromName: this.nameOf(from) });
    }
    // Only the still-pending ones are remembered: a declined or expired invite sent again is new.
    if (now.size > 0) this.partyInvitePushed.set(acct, now); else this.partyInvitePushed.delete(acct);
  }

  /** Finding 589: this player's character exists now. Every party invite that waited for it starts
   *  its time here and is told once. Finding 1109: every "come to me" too. */
  onCreationDone(player: Player): void {
    const me = player.accountKey, now = this.d.now();
    for (const inv of this.d.store.invitesFor(me, now)) {
      this.d.store.addInvite(inv.from, me, inv.kind, now, AFTER_CREATION_INVITE_TTL_MS);
      if (!this.d.store.blockedEitherWay(me, inv.from)) this.deliverInvite(me, inv.from, this.nameOf(inv.from));
    }
    for (const from of this.d.store.partyInvitesFor(me, now)) {
      this.d.store.addPartyInvite(from, me, now, AFTER_CREATION_INVITE_TTL_MS);
    }
    this.pushPendingPartyInvites(player);
  }

  private markPartyInvitePushed(to: AccountKey, from: AccountKey): void {
    const set = this.partyInvitePushed.get(to) ?? new Set<AccountKey>();
    set.add(from);
    this.partyInvitePushed.set(to, set);
  }

  // cellKey is included ONLY for friends. It is a location disclosure, and a stranger — or
  // someone this player has blocked — must never receive it.
  friendList(acct: AccountKey): FriendView[] {
    return this.d.store.friendsOf(acct).map((f) => this.presenceView(acct, f.account));
  }

  /** How `viewer` sees `subject`'s presence: one row of the friend list, and one entry of a
   *  PresenceDelta (OT3-76), so the two can never disagree about what a viewer may know. */
  private presenceView(viewer: AccountKey, subject: AccountKey): FriendView {
    const p = this.onlinePlayer(subject);
    // cellKey is gated by the SUBJECT's presence mode, not merely by friendship: a player
    // who set themselves to private stays hidden from friends too, which is
    // the entire point of choosing it.
    // Availability is a hard gate over connectedness: an Offline player is CONNECTED (in the
    // one world, playing) but must read as offline to friends — hidden, and
    // with no location, exactly as if disconnected.
    // Server-wide: `p` is only this world's copy, and a friend elsewhere is still online.
    const where = this.presenceOf(subject);
    const available = where.online && this.isAvailable(subject);
    const showWhere = available && where.cellKey !== undefined && this.maySeeLocation(viewer, subject);
    return {
      acct: subject,
      name: this.nameOf(subject),
      online: available,
      // playerId is a LOCAL connection id and only means anything in this world — a friend
      // elsewhere is online with no id here, which is exactly right: you cannot click
      // through to a session this process does not hold. The location comes from shared
      // presence, so it is correct wherever they are.
      ...(available && p ? { playerId: p.id } : {}),
      ...(showWhere ? { cellKey: where.cellKey } : {}),
    };
  }

  // OT3-76: what the last heartbeat saw, per account (its cell; absent = offline). The heartbeat used
  // to push EVERY player a full PlayerList of everyone online every 10 s (O(N) bytes per player per
  // beat, O(N^2) in total, idle). Now it diffs this and tells only the friends and party mates of
  // whoever changed, so an idle server sends nothing.
  private lastSeen: Map<AccountKey, string> | undefined;

  /** Run on the presence heartbeat, after this world's rows are published. Sends a PresenceDelta
   *  `{ changes: FriendView[] }` to each friend / party mate of an account that joined, left or
   *  changed cell since the last call. Returns the number of changed accounts. */
  presenceDeltas(): number {
    this.presenceCache = undefined;
    const now = new Map<AccountKey, string>();
    for (const r of this.presentRows()) if (!r.isBot) now.set(r.account, r.cellKey ?? '');
    const before = this.lastSeen;
    this.lastSeen = now;
    if (!before) return 0; // first beat: everyone already got their list on join
    const changed: AccountKey[] = [];
    for (const [a, cell] of now) if (before.get(a) !== cell) changed.push(a);
    for (const a of before.keys()) if (!now.has(a)) changed.push(a);
    if (changed.length === 0) return 0;
    const out = new Map<Player, FriendView[]>();
    for (const subject of changed) {
      const audience = new Set<AccountKey>(this.d.store.friendsOf(subject).map((f) => f.account));
      for (const m of this.partyMembers(subject)) audience.add(m);
      audience.delete(subject);
      for (const a of audience) {
        const viewer = this.onlinePlayer(a);
        if (!viewer || viewer.system || viewer.bot) continue;
        let list = out.get(viewer);
        if (!list) out.set(viewer, (list = []));
        list.push(this.presenceView(a, subject));
      }
    }
    for (const [viewer, changes] of out) viewer.peer.sendEvent('PresenceDelta', { changes: changes.map((c) => ({ ...c, acct: this.wireId(c.acct) })) as unknown as never });
    // OT3-650: a fellowship's roster shows who is online; a member who came, went or (in
    // another world) changed state re-sends the roster to the mates here, once per fellowship.
    // A cell change alone is not a roster change (the roster carries no location).
    const fellowships = new Set<number>();
    for (const subject of changed) {
      if (before.has(subject) === now.has(subject)) continue;
      const f = this.d.store.fellowshipOf(subject);
      if (f && !fellowships.has(f.id)) { fellowships.add(f.id); for (const m of f.members) this.sendFellowshipState(m); }
    }
    return changed.length;
  }

  // Friends, the two lists a player can only ever ADD to from the panel (blocked, muted --
  // without them a mis-click was permanent), and the friend requests WAITING for them.
  //
  // The requests are the load-bearing part. FriendRequestReceived is delivered to the target
  // only if they are in the SENDER'S world at that moment, and everyone normally sits in their
  // own game -- so "add a friend by their username", the one flow that exists precisely for
  // someone who is not standing next to you, stored the request and told nobody. The recipient
  // never saw it, in that session or any later one. The store had an index on the recipient
  // (friend_request_to) and a pendingFor() query that only the co-present Players list used.
  // Sent on join and after every mutation, so it is also self-healing: a live event missed
  // during a reconnect comes back with the next snapshot.
  private sendFriendList(player: Player): void {
    const acct = player.accountKey;
    const named = (a: AccountKey): { acct: string; name: string } => ({ acct: this.wireId(a), name: this.nameOf(a) });
    player.peer.sendEvent('FriendList', {
      friends: this.friendList(acct).map((f) => ({ ...f, acct: this.wireId(f.acct) })) as unknown as never,
      blocked: this.d.store.blockedBy(acct).map(named) as unknown as never,
      muted: this.d.store.mutesOf(acct).map(named) as unknown as never,
      requests: this.d.store.pendingFor(acct, this.d.now()).map(named) as unknown as never,
      // AND THE INVITES, for the same reason the requests are here. InviteReceived is pushed
      // through the local roster only, and drainInvites runs at JOIN — so "come and play with
      // me" sent to a friend sitting in their own game was stored and never mentioned until
      // the next time they reconnected. They are stored shared precisely so they can cross a
      // world; this is the delivery half. Carried in the snapshot, which the presence
      // heartbeat resends, so it arrives while they are online and heals a missed event.
      invites: (player.inChargen === true ? [] : this.d.store.invitesFor(acct, this.d.now())) // creation: finding 1109
        .filter((inv) => !this.d.store.blockedEitherWay(acct, inv.from))
        .map((inv) => named(inv.from)) as unknown as never,
      // Finding 1100: the party invites too. Their own event says an invite came; only the snapshot can
      // say one ended, and without it the card of a dead invite stayed and hid the next one.
      partyInvites: this.openPartyInvites(player).map(named) as unknown as never,
      // Finding 1101: this player's own two settings. They are kept here, and a client that only heard its
      // own changes showed "Friends" after a login to somebody nobody could invite.
      presence: this.presenceMode(acct),
      availability: this.availability(acct),
      // OT3-67: the Novice tab and the mentor switch. Resent with every snapshot, so a sprout
      // crossing the level line loses the tab at the next heartbeat.
      mentor: this.d.store.getMentor(acct) ?? 'off',
      novice: noviceEligible(this.d.levelOf?.(player) ?? 1, this.d.store.getMentor(acct)),
    });
  }

  // Tell this account's friends about a presence change. Blocks are honoured here too: a
  // block should stop presence leaking in both directions, not just stop messages.
  private notifyFriends(acct: AccountKey, online: boolean): void {
    // Finding 1110: a player who chose Offline is connected and hidden. The join said "online" regardless.
    if (online && !this.isAvailable(acct)) return;
    const p = online ? this.onlinePlayer(acct) : undefined;
    for (const f of this.d.store.friendsOf(acct)) {
      if (this.d.store.blockedEitherWay(acct, f.account)) continue;
      const peer = this.onlinePlayer(f.account);
      if (!peer) continue;
      peer.peer.sendEvent('PresenceUpdate', {
        acct: this.wireId(acct),
        online,
        ...(p ? { playerId: p.id } : {}),
      });
    }
  }

  onJoin(player: Player): void {
    const acct = player.accountKey;
    this.rememberName(player); // OT3-980
    // Cancel a pending offline announcement: this is a reconnect inside the grace window,
    // so as far as friends are concerned they never left.
    const t = this.offlineTimers.get(acct);
    if (t) {
      clearTimeout(t);
      this.offlineTimers.delete(acct);
      this.sendFriendList(player);
      this.drainInvites(player);
      this.offerAgain(player);
      this.lookForRide(player);
      this.pushParty(acct);
      this.sendFellowshipState(acct); // OT3-650
      return; // no PresenceUpdate at all — they were never shown offline
    }
    this.sendFriendList(player);
    // Anything sent to them while they were in another world (or offline) arrives now.
    this.drainInvites(player);
    this.offerAgain(player);
    this.lookForRide(player);
    // The party is persisted, so a reconnect lands straight back in it; the rest of the
    // party is re-pushed too so they see this member come online.
    this.pushParty(acct);
    // OT3-650: the fellowship is persisted like the party; the mates see this member come online.
    this.pushFellowship(acct);
    this.notifyFriends(acct, true);
  }

  onLeave(player: Player): void {
    const acct = player.accountKey;
    this.rememberName(player); // OT3-980: the name it left with (a rename mid-session included)
    // Shutdown closes the sockets, so onLeave fires for every connected player DURING
    // teardown — after stop() has already drained the map. Scheduling here would arm a
    // timer nothing will ever clear, and presenceGraceMs later it wakes up and calls
    // notifyFriends against a closed SQLite handle ("database is not open", uncaught).
    // unref() hides it in production (the process exits first) but under test the process
    // stays alive and it kills whatever test is running.
    if (this.stopped) return;
    this.partyInvitePushed.delete(acct); // a rejoin drains every pending invite again
    // Invites deliberately SURVIVE a disconnect now: they live in the shared store so they
    // can reach another world, and binning them on logout would defeat that.
    const existing = this.offlineTimers.get(acct);
    if (existing) clearTimeout(existing);
    const timer = guardedTimeout('presence_grace', () => {
      this.offlineTimers.delete(acct);
      // Re-check: the account may have come back on a different connection.
      if (this.onlinePlayer(acct)) return;
      this.notifyFriends(acct, false);
      this.pushParty(acct);
      this.pushFellowship(acct); // OT3-650
    }, this.tuning.presenceGraceMs);
    timer.unref?.();
    this.offlineTimers.set(acct, timer);
  }

  // Test/shutdown hook: pending timers would otherwise hold a process open.
  // Latches `stopped` so a socket closing later in teardown cannot arm a fresh timer —
  // clearing the map is not enough on its own, since onLeave still runs after this.
  stop(): void {
    this.stopped = true;
    for (const t of this.offlineTimers.values()) clearTimeout(t);
    this.offlineTimers.clear();
    for (const t of this.rideTimers.values()) clearTimeout(t);
    this.rideTimers.clear();
  }

  // ------------------------------------------------------------------- friends

  requestFriend(player: Player, name: string): SocialFailure | 'sent' | 'accepted' {
    const from = player.accountKey;
    const to = this.d.resolveName(name);
    if (!to) return 'no_such_player';
    if (to === from) return 'self';
    // OT3-583: a block (either way) and a 'private' target answer exactly as an unknown name
    // does. 'blocked' / 'private' told anyone, for any handle, whether that player had blocked
    // them and what their privacy mode was. (The blocker knows their own blocks: the list.)
    if (this.d.store.blockedEitherWay(from, to)) return 'no_such_player';
    if (this.d.store.areFriends(from, to)) return 'already_friends';
    const now = this.d.now();
    const answering = this.d.store.hasRequest(to, from, now);
    // 'private' means do not contact me; answering their own request is not contact.
    if (!answering && this.presenceMode(to) === 'private') return 'no_such_player';
    if (!answering && this.spamRefused('friend', from, to)) return 'too_many_requests';

    // If they already asked us, this IS the acceptance. Otherwise two people who both
    // pressed "add friend" sit forever holding requests for each other.
    if (this.d.store.hasRequest(to, from, now)) {
      this.completeFriendship(from, to, now);
      return 'accepted';
    }
    if (this.d.store.outstandingFrom(from, now) >= this.tuning.maxOutstandingRequests) {
      return 'too_many_requests';
    }
    this.d.store.addRequest(from, to, now, this.tuning.requestTtlMs);
    const target = this.onlinePlayer(to);
    target?.peer.sendEvent('FriendRequestReceived', { fromAcct: this.wireId(from), fromName: player.name });
    return 'sent';
  }

  acceptFriend(player: Player, fromAcct: AccountKey): SocialFailure | 'ok' {
    const me = player.accountKey;
    const now = this.d.now();
    if (!this.d.store.hasRequest(fromAcct, me, now)) return 'no_request';
    // Checked at ACCEPT time, not only at request time: a block placed after the request
    // was sent must still take effect.
    if (this.d.store.blockedEitherWay(me, fromAcct)) {
      this.d.store.removeRequest(fromAcct, me);
      return 'blocked';
    }
    this.completeFriendship(me, fromAcct, now);
    return 'ok';
  }

  private completeFriendship(a: AccountKey, b: AccountKey, now: number): void {
    this.d.store.addFriend(a, b, now);
    this.d.store.removeRequest(a, b);
    this.d.store.removeRequest(b, a);
    for (const acct of [a, b]) {
      const p = this.onlinePlayer(acct);
      if (p) this.sendFriendList(p);
    }
    log('info', 'social.friend_added', { a, b });
  }

  removeFriend(player: Player, other: AccountKey): void {
    this.d.store.removeFriend(player.accountKey, other);
    // Both sides get a fresh list: an unfriend that only updates the initiator leaves the
    // other player believing they still have a friend they cannot see.
    for (const acct of [player.accountKey, other]) {
      const p = this.onlinePlayer(acct);
      if (p) this.sendFriendList(p);
    }
  }

  // -------------------------------------------------------------------- blocks

  block(player: Player, name: string): SocialFailure | 'ok' {
    const target = this.d.resolveName(name);
    if (!target) return 'no_such_player';
    if (target === player.accountKey) return 'self';
    const now = this.d.now();
    this.d.store.addBlock(player.accountKey, target, now);
    // Blocking implies unfriending and drops any pending requests either way — otherwise a
    // blocked person remains in the friends list, still leaking presence and location.
    this.d.store.removeFriend(player.accountKey, target);
    this.d.store.removeRequest(player.accountKey, target);
    this.d.store.removeRequest(target, player.accountKey);
    this.dropInvitesBetween(player.accountKey, target);
    this.sendFriendList(player);
    const other = this.onlinePlayer(target);
    if (other) this.sendFriendList(other);
    this.d.blockedNow?.(player, target, other); // finding 2862; also when their line is down: a trade is held for them then
    return 'ok';
  }

  unblock(player: Player, target: AccountKey): void {
    this.d.store.removeBlock(player.accountKey, target);
  }

  // ------------------------------------------------------------------- invites

  // Push an invite to the target if they are in THIS world. If they are not, the row in the
  // store is the delivery: whichever world they next join drains it in onJoin.
  private deliverInvite(to: AccountKey, from: AccountKey, fromName: string): void {
    const p = this.onlinePlayer(to);
    if (!p) return;
    p.peer.sendEvent('InviteReceived', { fromAcct: this.wireId(from), fromName });
  }

  // Everything addressed to this player while they were elsewhere (or offline).
  private drainInvites(player: Player): void {
    if (player.inChargen === true) return; // findings 589, 1109: onCreationDone tells them
    for (const inv of this.d.store.invitesFor(player.accountKey, this.d.now())) {
      if (this.d.store.blockedEitherWay(player.accountKey, inv.from)) continue;
      this.deliverInvite(player.accountKey, inv.from, this.nameOf(inv.from));
    }
    for (const from of this.d.store.partyInvitesFor(player.accountKey, this.d.now())) {
      if (this.d.store.blockedEitherWay(player.accountKey, from)) continue;
      player.peer.sendEvent('PartyInviteReceived', { fromAcct: this.wireId(from), fromName: this.nameOf(from) });
      this.markPartyInvitePushed(player.accountKey, from);
    }
  }


  /** Finding 806: an offer to follow the leader (or a summon) lasts a minute here, but its card is on the page:
   *  a reload in that minute lost it, and the friend was left behind. */
  private offerAgain(player: Player): void {
    const offer = this.offerTo(player);
    if (!offer || offer.expires < this.d.now()
        || !this.d.store.partyOf(player.accountKey)?.members.includes(offer.leader)
        || this.d.store.blockedEitherWay(player.accountKey, offer.leader)) return; // OT3-3807
    player.peer.sendEvent('PartyFollowPrompt', { leaderAcct: this.wireId(offer.leader),
      leaderName: this.nameOf(offer.leader), fare: offer.fare, ...(offer.summon ? { summon: true } : {}) });
  }

  private dropInvitesBetween(x: AccountKey, y: AccountKey): void {
    this.d.store.removeInvite(x, y);
    this.d.store.removeInvite(y, x);
  }

  invite(player: Player, targetAcct: AccountKey): SocialFailure | 'ok' {
    const from = player.accountKey;
    if (targetAcct === from) return 'self';
    // OT3-583: a block unfriends, so a blocked pair is simply not friends; say only that.
    if (this.d.store.blockedEitherWay(from, targetAcct)) return 'not_friends';
    // Friends only (backlog 371): an invite is "come to my world", which a stranger has no
    // business sending to every account on the server. The friend request is the front door.
    if (!this.d.store.areFriends(from, targetAcct)) return 'not_friends';
    // 'private' means do not contact me, not just do not locate me. OT3-583: it answers as
    // offline (private hides presence too), not as 'private'.
    if (this.presenceMode(targetAcct) === 'private') return 'not_online';
    // Availability is the reachability rule — NOT "are they in my world". Requiring the
    // latter meant you could only invite someone already standing next to you, which is the
    // one case where you did not need an invite. Being in another world is the normal case.
    if (!this.isAvailable(targetAcct)) return 'not_online';
    const now = this.d.now();
    // Persisted, not held in memory: worlds are separate processes, so an in-memory invite
    // could only reach someone already standing next to you. One row per sender, so
    // re-inviting refreshes rather than stacking.
    // In creation: kept until they are out, and told then (finding 1109, as 589 does for a party).
    const creating = this.onlinePlayer(targetAcct)?.inChargen === true;
    this.d.store.addInvite(from, targetAcct, 'world', now, creating ? CREATION_INVITE_TTL_MS : this.tuning.inviteTtlMs);
    if (!creating) this.deliverInvite(targetAcct, from, player.name);
    return 'ok';
  }

  // ------------------------------------------------------------ presence mode

  presenceMode(acct: AccountKey): PresenceMode {
    const raw = this.d.store.getPresenceMode(acct);
    return (PRESENCE_MODES as readonly string[]).includes(raw ?? '') ? (raw as PresenceMode) : DEFAULT_PRESENCE;
  }

  setPresenceMode(player: Player, mode: string): SocialFailure | 'ok' {
    if (!(PRESENCE_MODES as readonly string[]).includes(mode)) return 'no_such_player';
    this.d.store.setPresenceMode(player.accountKey, mode);
    // Everyone who can see this player re-reads them: going private must take effect now,
    // not whenever their next friend list happens to be rebuilt.
    this.sendFriendList(player);
    for (const f of this.d.store.friendsOf(player.accountKey)) {
      const p = this.onlinePlayer(f.account);
      if (p) this.sendFriendList(p);
    }
    return 'ok';
  }

  // ------------------------------------------------------------ availability
  // Online/Offline — a DIFFERENT axis from presence (see availability_pref). Offline hides
  // the player from friends' online lists and refuses inbound invites. Default Online.

  availability(acct: AccountKey): 'online' | 'offline' {
    return this.d.store.getAvailability(acct) === 'offline' ? 'offline' : 'online';
  }

  isAvailable(acct: AccountKey): boolean {
    return this.availability(acct) !== 'offline';
  }

  setAvailability(player: Player, state: string): SocialFailure | 'ok' {
    if (state !== 'online' && state !== 'offline') return 'no_such_player';
    this.d.store.setAvailability(player.accountKey, state);
    // Take effect immediately: refresh the player's own list, and push presence to friends so
    // an Offline player vanishes from their online lists at once (not on the next rebuild).
    this.sendFriendList(player);
    this.notifyFriends(player.accountKey, state === 'online');
    for (const f of this.d.store.friendsOf(player.accountKey)) {
      const p = this.onlinePlayer(f.account);
      if (p) this.sendFriendList(p);
    }
    return 'ok';
  }

  // OT3-67: a player opts in or out as a Novice-channel mentor; staff (admin.ts /mentor)
  // revoke or restore. A revoke sticks: the player cannot opt back in over it.
  setMentor(player: Player, state: string, byStaff = false): SocialFailure | 'ok' {
    if (byStaff ? state !== 'revoked' && state !== 'off' : state !== 'on' && state !== 'off') return 'no_such_player';
    if (!byStaff && this.d.store.getMentor(player.accountKey) === 'revoked') return 'revoked';
    if (!byStaff && state === 'on' && (this.d.levelOf?.(player) ?? 1) < MENTOR_MIN_LEVEL) return 'too_low';
    this.d.store.setMentor(player.accountKey, state as 'on' | 'off' | 'revoked');
    this.sendFriendList(player);
    return 'ok';
  }

  // May `viewer` see where `subject` is? The single place this question is answered, so a
  // new surface cannot accidentally disclose a location the player asked to hide.
  private maySeeLocation(viewer: AccountKey, subject: AccountKey): boolean {
    if (viewer === subject) return true;
    if (this.d.store.blockedEitherWay(viewer, subject)) return false;
    switch (this.presenceMode(subject)) {
      case 'public': return true;
      case 'friends': return this.d.store.areFriends(viewer, subject);
      case 'private': return false;
    }
  }

  // ---------------------------------------------------------------------- mutes

  // Player-level mute: persistent by design. A mute that evaporates on relog is not a
  // control, it is a suggestion — and "I can silence this person" is the single thing that
  // keeps an open voice/chat space usable.
  mute(player: Player, targetAcct: AccountKey): SocialFailure | 'ok' {
    if (targetAcct === player.accountKey) return 'self';
    this.d.store.addMute(player.accountKey, targetAcct, this.d.now());
    return 'ok';
  }

  unmute(player: Player, targetAcct: AccountKey): void {
    this.d.store.removeMute(player.accountKey, targetAcct);
  }

  // Moderator mute: one row under the server pseudo-muter, so every listener's check is
  // the same query and nobody has to remember to consult two lists.
  // OT3-185: `until` (epoch ms) makes it a timed mute that lifts itself; absent = permanent.
  setServerMuted(targetAcct: AccountKey, muted: boolean, until?: number, reason?: string): void {
    if (muted) this.d.store.addMute(SocialStore.SERVER_MUTER, targetAcct, this.d.now(), until, reason);
    else this.d.store.removeMute(SocialStore.SERVER_MUTER, targetAcct);
    log('info', 'social.server_mute', { account: targetAcct, muted, until, reason });
  }

  private readonly heldMutes = new Set<AccountKey>();
  /** Finding 1117: on the 2 s tick, tell a player in the world that their staff mute ran out or was lifted. */
  sweepMutes(): void {
    const here = new Set<AccountKey>();
    for (const p of this.d.roster.inWorld()) {
      if (p.system || p.bot) continue;
      here.add(p.accountKey);
      if (this.isMuted(SocialStore.SERVER_MUTER, p.accountKey)) this.heldMutes.add(p.accountKey);
      else if (this.heldMutes.delete(p.accountKey)) p.peer.sendEvent('ChatMessage', serverLine(msg('srv.staff.mute_over')));
    }
    for (const a of this.heldMutes) if (!here.has(a)) this.heldMutes.delete(a);
  }

  isMuted(listener: AccountKey, speaker: AccountKey): boolean {
    return this.d.store.isMuted(listener, speaker, this.d.now());
  }

  // ------------------------------------------------------------------ dispatch

  // Returns true when the event belonged to this family, matching the other core modules.
  // Every failure is reported back to the caller rather than dropped: a friend request that
  // silently does nothing is indistinguishable from a broken server to the player.
  // Resolve an op's target to a REAL account key. The client's roster carries {id, name}
  // only, and it used to guess the key as the lowercased display name — wrong since
  // usernames, so mute/invite/report all landed on a phantom account and reported success.
  // A name is resolved against the live roster (you target people you can SEE); a raw acct
  // is accepted only if someone in this world actually has it.
  private targetAcct(body: LTable | undefined): string | undefined {
    const s = (k: string): string => {
      const v = body?.get(k);
      return typeof v === 'string' ? v : '';
    };
    const nm = s('name');
    // The local roster FIRST (a co-present player is matched on the name actually shown in
    // this world), then the shared account index for everyone else. Roster-only meant every
    // op routed through here could act only on someone standing next to you — and the two
    // that matter most are exactly the ones for people who are NOT. FriendAccept resolved to
    // undefined, fell through to an empty acct and answered 'no_request', so a request from
    // anyone in their own game could be received and read and never accepted: the whole
    // add-a-friend-by-username flow dead-ended on its last step. MuteAdd had the same hole
    // for a friend talking to you from another world. Broadening is safe because each op
    // gates itself — accept needs a request actually addressed to you, mute is self-scoped.
    // OT3-538: player.lua routes every by-person op's argument into `name`, but the Requests
    // card's accept button (play/index.html) sends the row's acct, which since OT3-278 is the
    // opaque wire id: no name resolves to it, the accept fell through to an empty acct and was
    // refused no_request (s45 'A sees the friendship'). A name that resolves to no one is tried
    // as a wire id this world handed out; never as a raw account key, so a name cannot probe one.
    if (nm !== '') return this.d.roster.findByName(nm)?.accountKey ?? this.d.resolveName(nm) ?? this.fromWire.get(nm);
    const acct = this.acctIn(s('acct'));
    if (acct === '') return undefined;
    return this.d.roster.inWorld().some((p) => p.accountKey === acct) ? acct : undefined;
  }

  handleEvent(player: Player, name: string, value: LValue | undefined): boolean {
    // LSER decodes tables to Map, not to a plain object. Reading it as an object silently
    // yields '' for every field, which the policy then correctly reports as
    // "no_such_player" — a failure that looks like a lookup bug and is actually a decode
    // bug. Matches the accessor every other event family uses.
    const body = value instanceof Map ? value : undefined;
    const str = (k: string): string => {
      const v = body?.get(k);
      const out = typeof v === 'string' ? v : '';
      return k === 'acct' ? this.acctIn(out) : out; // OT3-278: the wire carries wireId
    };
    switch (name) {
      case 'FriendRequest': {
        const r = this.requestFriend(player, str('name'));
        this.reply(player, 'FriendRequest', r === 'sent' || r === 'accepted', r);
        return true;
      }
      case 'FriendAccept': {
        // By NAME from the panel (the account key is not on the wire), by acct from the older
        // request list. targetAcct takes either.
        const who = this.targetAcct(body) ?? str('acct');
        const r = this.acceptFriend(player, who);
        this.reply(player, 'FriendAccept', r === 'ok', r);
        return true;
      }
      // Finding 2839: a request or a "come to me" could be accepted, or its sender blocked, and nothing else; left alone
      // it lay there for seven days. Its sender is not told: "no" is nobody's business but theirs.
      case 'FriendDecline':
      case 'InviteDecline': {
        const who = str('acct');
        if (name === 'FriendDecline') this.d.store.removeRequest(who, player.accountKey);
        else this.d.store.removeInvite(who, player.accountKey);
        this.sendFriendList(player); // the card goes, also one that had run out
        this.reply(player, name, true, 'ok');
        return true;
      }
      case 'FriendRemove':
        this.removeFriend(player, str('acct'));
        this.reply(player, 'FriendRemove', true, 'ok');
        return true;
      case 'BlockAdd': {
        const r = this.block(player, str('name'));
        this.reply(player, 'BlockAdd', r === 'ok', r);
        this.sendFriendList(player);
        return true;
      }
      case 'BlockRemove':
        this.unblock(player, str('acct'));
        this.reply(player, 'BlockRemove', true, 'ok');
        this.sendFriendList(player);
        return true;
      case 'InviteSend': {
        const r = this.invite(player, str('acct'));
        this.reply(player, 'InviteSend', r === 'ok', r);
        return true;
      }
      case 'PresenceMode': {
        // The client's generic social:<Op>:<arg> router puts the argument in `acct`, so accept
        // either. Reading only `mode` meant every privacy change was refused with
        // no_such_player, silently, forever.
        const mode = str('mode') || str('acct');
        const r = this.setPresenceMode(player, mode);
        this.reply(player, 'PresenceMode', r === 'ok', r === 'ok' ? mode : r);
        return true;
      }
      case 'SetAvailability': {
        const state = str('state') || str('acct');
        const r = this.setAvailability(player, state);
        this.reply(player, 'SetAvailability', r === 'ok', r === 'ok' ? state : r);
        return true;
      }
      // Phase 3.8: report from the player context menu. Same store and the same bounded
      // reason as the /report command — this is the surface, not a second system. Being an
      // event rather than a typed command is what makes it one click from the social hub,
      // which is the difference between a report flow that gets used and one that does not.
      case 'ReportPlayer': {
        // THE ONLY WAY TO REPORT, now that the typed /report is gone -- so it must accept
        // what /report accepted: a name that is no longer online. The griefer who logs off
        // the moment they are done is the ordinary case, not the edge. An online player
        // resolves to an account; an offline name is recorded as typed, with no account.
        // Finding 321: the typed name and the reason reach the staff dashboard and the moderation
        // trail, so they follow the chat text rule (no bidi, zero-width, controls or line breaks).
        const typed = sanitizeChatText(str('name')).trim().slice(0, 64);
        // OT3-278 (wire F7): the reporter's own budget first (a name lookup is not free).
        {
          const t0 = this.d.now();
          const recent = (this.reportsBy.get(player.accountKey) ?? []).filter((at) => t0 - at < Social.REPORT_WINDOW_MS);
          if (recent.length >= Social.REPORTS_PER_WINDOW) {
            log('warn', 'social.report_flood', { by: player.accountKey, inWindow: recent.length });
            this.reply(player, 'ReportPlayer', false, 'too_soon');
            return true;
          }
        }
        // ...and it must be a name that exists: an account, or a character by
        // the name players saw. An invented name is a free new target per report.
        const targetAcct = this.targetAcct(body)
          ?? (typed !== '' ? this.d.resolveName(typed) ?? this.d.characterAccount?.(typed) : undefined);
        const reason = sanitizeChatText(str('reason')).trim().slice(0, 500);
        if (targetAcct === undefined) { this.reply(player, 'ReportPlayer', false, 'no_such_player'); return true; }
        if (targetAcct === player.accountKey) {
          this.reply(player, 'ReportPlayer', false, 'self');
          return true;
        }
        if (reason === '') {
          this.reply(player, 'ReportPlayer', false, 'no_reason');
          return true;
        }
        const nowMs = this.d.now();
        const pair = `${player.accountKey}->${targetAcct}`;
        const last = this.lastReportAt.get(pair) ?? 0;
        const mine = (this.reportsBy.get(player.accountKey) ?? []).filter((at) => nowMs - at < Social.REPORT_WINDOW_MS);
        if (nowMs - last < Social.REPORT_COOLDOWN_MS) {
          this.reply(player, 'ReportPlayer', false, 'too_soon');
          return true;
        }
        mine.push(nowMs);
        this.reportsBy.set(player.accountKey, mine);
        if (this.lastReportAt.size > 10_000) { // bounded: the cooldown only needs the last 30 s
          for (const [k, at] of this.lastReportAt) if (nowMs - at >= Social.REPORT_COOLDOWN_MS) this.lastReportAt.delete(k);
          for (const [k, l] of this.reportsBy) if (l.every((at) => nowMs - at >= Social.REPORT_WINDOW_MS)) this.reportsBy.delete(k);
        }
        this.lastReportAt.set(pair, nowMs);
        const target = targetAcct ? this.onlinePlayer(targetAcct) : undefined;
        void this.d.report?.({
          reporter: { id: player.id, account: player.accountKey, name: player.name },
          target: {
            id: target?.id ?? null,
            account: targetAcct ?? null,
            name: (targetAcct && this.d.displayName(targetAcct)) ?? typed,
            cellKey: target?.cellKey ?? null,
          },
          reason,
        });
        log('info', 'social.reported', { by: player.accountKey, target: targetAcct });
        this.reply(player, 'ReportPlayer', true, 'ok');
        return true;
      }
      case 'InspectPlayer': {
        // OT3-450: by name (Players tab) or acct (party/friend rows).
        const who = this.targetAcct(body) ?? str('acct');
        const r = this.inspect(player, who);
        if (r !== 'ok') this.reply(player, 'InspectPlayer', false, r);
        return true;
      }
      case 'MuteAdd': {
        const muteTarget = this.targetAcct(body);
        if (muteTarget === undefined) { this.reply(player, 'MuteAdd', false, 'no_such_player'); return true; }
        const r = this.mute(player, muteTarget);
        this.reply(player, 'MuteAdd', r === 'ok', r);
        this.sendFriendList(player);
        return true;
      }
      case 'SetLfg': {
        // OT3-73: "looking for a group". In memory on purpose: it means "right now".
        const on = str('state') === 'on';
        this.d.store.setLfg(player.accountKey, on, this.d.now());
        this.reply(player, 'SetLfg', true, on ? 'on' : 'off');
        this.sendPartyFinder(player, false);
        return true;
      }
      case 'LfgQuery':
        this.sendPartyFinder(player, false);
        return true;
      case 'PartyTravel': {
        // OT3-79: the leader's client saw itself travel. state = the cell it left, value = fare.
        // Finding 082: `hours` = the trip's game hours (an exterior strider or boat: distance /
        // fTravelTimeMult; a guild guide: 0), which a member who follows spends as the leader did.
        const fare = body?.get('value');
        const hours = body?.get('hours');
        this.partyTravel(player, str('state'), typeof fare === 'number' ? fare : 0, typeof hours === 'number' ? hours : 0, body?.get('stored') === true);
        return true;
      }
      case 'PartyFollow': {
        const r = this.partyFollow(player, str('acct'));
        if (r !== 'ok') this.reply(player, 'PartyFollow', false, r);
        return true;
      }
      case 'SummonRequest': { // OT3-450: by acct (party rows)
        const r = this.summonRequest(player, this.targetAcct(body) ?? str('acct'));
        this.reply(player, 'SummonRequest', r === 'ok', r);
        return true;
      }
      case 'PartyFollowDecline':
        if (this.offerTo(player)?.ride) this.payBack(player); // OT3-3807
        this.follows.delete(player.accountKey);
        this.reply(player, 'PartyFollowDecline', true, this.wireId(str('acct')));
        return true;
      case 'MentorOptIn': {
        const state = str('state') || str('acct');
        const r = this.setMentor(player, state);
        this.reply(player, 'MentorOptIn', r === 'ok', r === 'ok' ? state : r);
        return true;
      }
      case 'MuteRemove':
        this.unmute(player, str('acct'));
        this.reply(player, 'MuteRemove', true, 'ok');
        this.sendFriendList(player);
        return true;
      case 'PartyInvite':
      case 'PartyAccept':
      case 'PartyDecline':
      case 'PartyKick':
      case 'PartyLead':
      case 'PartySync':
      case 'PartyLeave': {
        // By name from the Players tab, by acct from party/invite rows; targetAcct takes either.
        const who = this.targetAcct(body) ?? str('acct');
        let r: SocialFailure | 'ok';
        switch (name) {
          case 'PartyInvite': r = this.partyInvite(player, who); break;
          case 'PartyAccept': r = this.partyAccept(player, who); break;
          case 'PartyDecline': this.d.store.removePartyInvite(who, player.accountKey); r = 'ok'; break;
          case 'PartyKick': r = this.partyKick(player, who); break;
          case 'PartyLead': r = this.partyLead(player, who); break;
          case 'PartySync': r = this.partySync(player, who); break;
          default: r = this.partyLeave(player.accountKey);
        }
        // A decline echoes the inviter so the client can drop that card.
        this.reply(player, name, r === 'ok', name === 'PartyDecline' ? this.wireId(who) : r);
        if (name === 'PartyAccept' && r === 'no_request') this.sendFriendList(player); // finding 1100: its card goes now
        return true;
      }
      // OT3-650: fellowships. Create/Invite take a name; Accept/Decline the fellowship's id;
      // Kick/Lead a member (name or acct); Leave/Disband nothing.
      case 'FellowshipCreate':
      case 'FellowshipInvite':
      case 'FellowshipAccept':
      case 'FellowshipDecline':
      case 'FellowshipKick':
      case 'FellowshipLead':
      case 'FellowshipLeave':
      case 'FellowshipDisband': {
        const idRaw = body?.get('id');
        const id = typeof idRaw === 'number' ? idRaw : typeof idRaw === 'string' ? Number(idRaw) : NaN;
        let r: SocialFailure | 'ok';
        switch (name) {
          case 'FellowshipCreate': r = this.fellowshipCreate(player, str('name')); break;
          case 'FellowshipInvite': r = this.fellowshipInvite(player, this.targetAcct(body) ?? ''); break;
          case 'FellowshipAccept': r = this.fellowshipAccept(player, id); break;
          case 'FellowshipDecline': r = this.fellowshipDecline(player, id); break;
          case 'FellowshipKick': r = this.fellowshipKick(player, this.targetAcct(body) ?? str('acct')); break;
          case 'FellowshipLead': r = this.fellowshipLead(player, this.targetAcct(body) ?? str('acct')); break;
          case 'FellowshipDisband': r = this.fellowshipDisband(player); break;
          default: r = this.fellowshipLeave(player.accountKey);
        }
        this.reply(player, name, r === 'ok', r);
        return true;
      }
      case 'InviteAccept': {
        const from = str('acct');
        const r = this.acceptInvite(player, from);
        if (r.ok) {
          // #394/OT3-579: the teleport this asks for is explained (#361), but only a landing on the
          // host's spot (serverMove), not any jump for the next seconds (lastDoorAt).
          player.serverMove = { cellKey: r.cellKey, x: r.x, y: r.y, z: r.z, at: Date.now() };
          player.peer.sendEvent('InviteAccepted', { cellKey: r.cellKey, x: r.x, y: r.y, z: r.z });
        } else {
          this.reply(player, 'InviteAccept', false, r.reason);
        }
        return true;
      }
      default:
        return false;
    }
  }

  private reply(player: Player, op: string, ok: boolean, detail: string): void {
    player.peer.sendEvent('SocialResult', { op, ok, detail });
  }

  // Returns the inviter's live position for the client to travel to, or a failure.
  acceptInvite(player: Player, fromAcct: AccountKey):
  | { ok: true; cellKey: string; x: number; y: number; z: number }
  | { ok: false; reason: SocialFailure } {
    const now = this.d.now();
    if (!this.d.store.hasInvite(fromAcct, player.accountKey, now)) return { ok: false, reason: 'no_request' };
    if (this.d.store.blockedEitherWay(player.accountKey, fromAcct)) return { ok: false, reason: 'blocked' };
    const host = this.onlinePlayer(fromAcct);
    if (!host || !host.cellKey || !host.pose) return { ok: false, reason: 'not_online' };
    // OT3-579: an accepted invite is a teleport to the host, so it obeys the summon rules: neither
    // end in chargen, combat or downed, and the host's cell must take arrivals.
    const why = this.summonBlocked(player) ?? this.summonBlocked(host);
    if (why) return { ok: false, reason: why };
    if (this.summonDenied(host.cellKey) || this.d.questHeld?.(player)) return { ok: false, reason: 'no_teleport' };
    this.d.store.removeInvite(fromAcct, player.accountKey);
    return { ok: true, cellKey: host.cellKey, x: host.pose.x, y: host.pose.y, z: host.pose.z };
  }

  // ------------------------------------------------------------------- parties (OT3-106)
  // Server-wide and persisted (socialstore party tables): membership outlives a disconnect.
  // Only the leader invites, kicks or passes lead; anyone may be invited (the party finder
  // pairs strangers), but blocks and private presence still refuse.

  partyInvite(player: Player, targetAcct: AccountKey): SocialFailure | 'ok' {
    const from = player.accountKey;
    if (!targetAcct) return 'no_such_player';
    if (targetAcct === from) return 'self';
    // The sender's own state first: it reveals nothing about the target.
    const party = this.d.store.partyOf(from);
    if (party && party.leader !== from) return 'not_leader';
    if (party && party.members.length >= PARTY_MAX) return 'party_full';
    // OT3-583: every refusal about the TARGET that the sender has no right to learn is one answer,
    // not_online: a block (either way), 'private', the Offline setting, and (OT3-392) a stranger
    // neither standing in this world nor in the party finder. Before, these answered blocked /
    // private / not_online / in_party ahead of the stranger gate, so anyone could probe any
    // handle for a block, a privacy mode and a party.
    if (this.d.store.blockedEitherWay(from, targetAcct) || this.presenceMode(targetAcct) === 'private'
        || !this.isAvailable(targetAcct)) return 'not_online';
    if (!this.d.store.areFriends(from, targetAcct) && !this.d.store.isLfg(targetAcct) && !this.onlinePlayer(targetAcct)) return 'not_online';
    if (this.d.store.partyOf(targetAcct)) return 'in_party';
    if (this.spamRefused('party', from, targetAcct)) return 'too_many_requests';
    // In this process: pushed now. Elsewhere (another world or layer): the target's own process
    // pushes it on its next presence heartbeat (pushPendingPartyInvites, OT3-632). In creation: kept
    // until they are out (finding 589).
    const here = this.onlinePlayer(targetAcct);
    const creating = here?.inChargen === true;
    // Finding 1100: the last one ran out (or was declined), so this is news even to a client that still shows it.
    const fresh = !this.d.store.hasPartyInvite(from, targetAcct, this.d.now());
    this.d.store.addPartyInvite(from, targetAcct, this.d.now(), creating ? CREATION_INVITE_TTL_MS : this.tuning.inviteTtlMs);
    if (here && !creating) {
      here.peer.sendEvent('PartyInviteReceived', { fromAcct: this.wireId(from), fromName: player.name, ...(fresh ? { fresh: true } : {}) });
      this.markPartyInvitePushed(targetAcct, from);
    }
    return 'ok';
  }

  partyAccept(player: Player, fromAcct: AccountKey): SocialFailure | 'ok' {
    const me = player.accountKey;
    const now = this.d.now();
    if (!this.d.store.hasPartyInvite(fromAcct, me, now)) return 'no_request';
    // OT3-583: an inviter who blocked you since is an invite that is gone, not an announced block.
    if (this.d.store.blockedEitherWay(me, fromAcct)) return 'no_request';
    const mine = this.d.store.partyOf(me);
    // Finding 1798: they invited each other and both pressed Join. The second was told "Leave your current party first",
    // which was the party with that friend.
    if (mine?.members.includes(fromAcct)) { this.d.store.removePartyInvite(fromAcct, me); return 'ok'; }
    if (mine) return 'in_party';
    const party = this.d.store.partyOf(fromAcct);
    // OT3-1063 finding 300: only the leader admits members. An invite sent while the inviter was
    // unpartied (or led) is void once they joined someone else's party or passed the lead.
    if (party && party.leader !== fromAcct) { this.d.store.removePartyInvite(fromAcct, me); return 'no_request'; }
    // The inviter's party filled up while the invite was pending.
    if (party && party.members.length >= PARTY_MAX) return 'party_full';
    const leader = party?.leader ?? fromAcct;
    const layerFull = this.d.partyLayerRefusal?.(me, leader);
    if (layerFull) return layerFull;
    const id = party?.id ?? this.d.store.createParty(fromAcct, now);
    this.d.store.addPartyMember(id, me, now);
    this.d.store.setLfg(me, false, now); // found one
    if (this.d.store.partyOf(fromAcct)!.members.length >= PARTY_MAX) this.d.store.setLfg(fromAcct, false, now);
    this.d.store.removePartyInvite(fromAcct, me);
    this.patience.answered(me, fromAcct);
    this.pushParty(me);
    this.d.partyJoined?.(me, leader);
    return 'ok';
  }

  partyLeave(acct: AccountKey): SocialFailure | 'ok' {
    const party = this.d.store.partyOf(acct);
    if (!party) return 'not_in_party';
    this.d.store.removePartyMember(acct);
    // OT3-1063 finding 301: a synced anchor who leaves stops being the anchor for good; the row
    // kept their account, so a later re-invite silently lined the party up on them again.
    if (party.anchor === acct) this.d.store.setPartyAnchor(party.id, undefined);
    const rest = party.members.filter((m) => m !== acct);
    if (rest.length < 2) {
      this.d.store.disbandParty(party.id); // a party of one is no party
    } else if (party.leader === acct) {
      // Next by join order among those who are here (finding 1112); nobody here: by join order alone.
      this.d.store.setPartyLeader(party.id, rest.find((m) => this.presenceOf(m).online) ?? rest[0]!);
      this.leadAway.delete(party.id); // the grace of the one who left is not the next one's
    }
    this.sendPartyState(acct);
    for (const m of rest) this.sendPartyState(m);
    this.d.partyChanged?.();
    return 'ok';
  }

  partyKick(player: Player, targetAcct: AccountKey): SocialFailure | 'ok' {
    const party = this.d.store.partyOf(player.accountKey);
    if (!party) return 'not_in_party';
    if (party.leader !== player.accountKey) return 'not_leader';
    if (targetAcct === player.accountKey) return 'self';
    if (!party.members.includes(targetAcct)) return 'not_in_party';
    return this.partyLeave(targetAcct);
  }

  partyLead(player: Player, targetAcct: AccountKey): SocialFailure | 'ok' {
    const party = this.d.store.partyOf(player.accountKey);
    if (!party) return 'not_in_party';
    if (party.leader !== player.accountKey) return 'not_leader';
    if (!party.members.includes(targetAcct)) return 'not_in_party';
    this.d.store.setPartyLeader(party.id, targetAcct);
    this.d.store.setPartyAnchor(party.id, undefined); // a new leader brings the party to their own phase
    this.leadAway.delete(party.id);
    this.pushParty(targetAcct);
    return 'ok';
  }

  // ------------------------------------------------------------ party phase (OT3-84)
  // Whose progress the party is lined up on: the leader's, unless the leader synced to a
  // member. Persisted on the party row: a restart used to snap every party back to the
  // leader's world without telling anyone.

  /** The leader lines the party up on `targetAcct`'s progress (their own acct resets it). */
  partySync(player: Player, targetAcct: AccountKey): SocialFailure | 'ok' {
    const party = this.d.store.partyOf(player.accountKey);
    if (!party) return 'not_in_party';
    if (party.leader !== player.accountKey) return 'not_leader';
    if (!party.members.includes(targetAcct)) return 'not_in_party';
    this.d.store.setPartyAnchor(party.id, targetAcct === party.leader ? undefined : targetAcct);
    this.pushParty(targetAcct);
    return 'ok';
  }

  /** The party's phase anchor: the synced member while they are still in it, else the leader. */
  phaseAnchorOf(party: { id: number; leader: AccountKey; members: AccountKey[]; anchor?: AccountKey }): AccountKey {
    const a = party.anchor ?? this.d.store.partyOf(party.leader)?.anchor;
    return a !== undefined && party.members.includes(a) ? a : party.leader;
  }

  /** Finding 1802: the member whose world `acct` is shown while the leader's place is lent to them, else the anchor. */
  private shownAnchor(acct: AccountKey, party: { id: number; leader: AccountKey; members: AccountKey[]; anchor?: AccountKey }): AccountKey {
    const p = this.onlinePlayer(acct);
    return (p && this.d.lentAnchor?.(p)) ?? this.phaseAnchorOf(party);
  }

  /** OT3-273: whose world `acct` is lined up on and the quests where they differ, for the
   *  PhaseShift event (the same fields as PartyState.phase). Undefined when unpartied. */
  phaseHint(acct: AccountKey): { anchor: AccountKey; anchorName: string; youAnchor: boolean; offBy?: number; quests?: string[]; stages?: Record<string, [number, number]> } | undefined {
    const party = this.d.store.partyOf(acct);
    if (!party) return undefined;
    const anchor = this.shownAnchor(acct, party);
    return {
      anchor: this.wireId(anchor), anchorName: this.nameOf(anchor), youAnchor: anchor === acct,
      ...this.phaseFields(acct, anchor),
    };
  }

  /** offBy/quests (the first 5 differing ids) and, OT3-273 client pass, `stages`: for each of
   *  those ids [this member's stage, the anchor's stage], so the Stories panel can say "further
   *  along than you" / "not started" without the client seeing the anchor's journal. Additive:
   *  an older client ignores it. Empty when the diff is unknown (either journal offline). */
  private phaseFields(acct: AccountKey, anchor: AccountKey): { offBy?: number; quests?: string[]; stages?: Record<string, [number, number]> } {
    const diff = this.phaseDiff(acct, anchor);
    if (diff === undefined) return {};
    const quests = diff.slice(0, 5);
    const me = this.onlinePlayer(acct), them = this.onlinePlayer(anchor);
    if (quests.length === 0 || !me || !them || !this.d.journalOf) return { offBy: diff.length, quests };
    const a = this.d.journalOf(me), b = this.d.journalOf(them);
    const stages: Record<string, [number, number]> = {};
    for (const q of quests) stages[q] = [a[q] ?? 0, b[q] ?? 0];
    return { offBy: diff.length, quests, stages };
  }

  /** Quests where `acct` and the anchor stand at different stages. Undefined when either is
   *  offline (no journal to read): the hint then says nothing rather than guessing. */
  private phaseDiff(acct: AccountKey, anchor: AccountKey): string[] | undefined {
    if (acct === anchor || !this.d.journalOf) return [];
    const me = this.onlinePlayer(acct), them = this.onlinePlayer(anchor);
    if (!me || !them) return undefined;
    const a = this.d.journalOf(me), b = this.d.journalOf(them);
    const out: string[] = [];
    for (const q of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if ((a[q] ?? 0) !== (b[q] ?? 0)) out.push(q);
    }
    return out.sort();
  }

  // ------------------------------------------------------------ away leader / anchor
  // A leader who went offline used to lead forever: only they could invite, kick or re-sync,
  // and the party's world was theirs, so following stopped for everyone. After
  // partyLeadGraceMs offline the lead passes to the longest-present ONLINE member (join
  // order); it does not come back on its own when they return (they ask for it). A synced
  // anchor who goes offline for as long is cleared, so the party shares the leader's world.
  // The "since" is per world process: a restart restarts the grace, which only delays; so does a time as long
  // as the grace in which nobody of the party is here (finding 2623).
  private readonly leadAway = new Map<number, number>(); // party id -> leader first seen offline
  private readonly anchorAway = new Map<number, number>(); // party id -> anchor first seen offline
  private readonly nobodyHere = new Map<number, number>(); // of those two: party id -> since when none of its members is in the world

  /** Finding 1563: until when those who were playing as the last process stopped may still be loading their page (a release: a new engine).
   *  Their two minutes begin then: the lead went to whoever was back first, for good, and the party's world became another one. */
  private readonly loading = new Map<AccountKey, number>();
  expectBack(accounts: Iterable<AccountKey>, loadMs: number): void {
    for (const a of accounts) this.loading.set(a, this.d.now() + loadMs);
  }

  /** Run on the 2 s tick. Returns the number of parties changed. */
  sweepAwayLeads(): number {
    const grace = this.tuning.partyLeadGraceMs;
    if (grace <= 0) return 0;
    const now = this.d.now();
    // Finding 2623: a party that has all gone is not waiting for anybody. The time ran on from the evening before, and the friend who was on
    // first the next day had the lead (or the Sync Up was gone) at the first pass, seconds before the other one was in. Not at once: a friend
    // whose page comes and goes would begin the time again each time, and never have the lead.
    for (const [id, since] of this.nobodyHere) if (now - since >= grace) for (const map of [this.leadAway, this.anchorAway, this.nobodyHere]) map.delete(id);
    const seen = new Set<number>();
    let changed = 0;
    for (const p of this.d.roster.inWorld()) {
      if (p.system || p.bot) continue;
      const party = this.d.store.partyOf(p.accountKey);
      if (!party || seen.has(party.id)) continue;
      seen.add(party.id);
      this.nobodyHere.delete(party.id);
      const online = (a: AccountKey): boolean => this.presenceOf(a).online;
      const away = (map: Map<number, number>, who: AccountKey): boolean => {
        if (online(who)) { map.delete(party.id); this.loading.delete(who); return false; }
        const since = map.get(party.id);
        if (since === undefined) { map.set(party.id, Math.max(now, this.loading.get(who) ?? 0)); return false; }
        return now - since >= grace;
      };
      const tell = (m: Msg): void => {
        const line = serverLine(m);
        for (const a of party.members) this.onlinePlayer(a)?.peer.sendEvent('ChatMessage', line);
      };
      const name = (a: AccountKey): string => this.nameOf(a);
      if (party.anchor !== undefined && party.anchor !== party.leader && away(this.anchorAway, party.anchor)) {
        this.anchorAway.delete(party.id);
        this.d.store.setPartyAnchor(party.id, undefined);
        log('info', 'party.anchor_away', { party: party.id, anchor: party.anchor, leader: party.leader });
        tell(msg('srv.party.anchor_away', { away: name(party.anchor), leader: name(party.leader) }));
        this.pushParty(party.leader);
        changed++;
        continue; // the leader rule runs on the next tick against the fresh row
      }
      if (!away(this.leadAway, party.leader)) continue;
      const next = party.members.find((m) => m !== party.leader && online(m));
      if (next === undefined) continue; // nobody to hand it to; keep waiting
      this.leadAway.delete(party.id);
      this.d.store.setPartyLeader(party.id, next);
      // The old leader's world went with them; an explicit online anchor is kept.
      if (party.anchor === undefined || party.anchor === party.leader) this.d.store.setPartyAnchor(party.id, undefined);
      log('info', 'party.lead_away', { party: party.id, from: party.leader, to: next });
      const anchorNow = this.phaseAnchorOf(this.d.store.partyOf(next)!);
      tell(msg('srv.party.lead_away', { away: name(party.leader), next: name(next), anchor: name(anchorNow) }));
      this.pushParty(next);
      changed++;
    }
    for (const map of [this.leadAway, this.anchorAway]) for (const id of map.keys()) if (!seen.has(id) && !this.nobodyHere.has(id)) this.nobodyHere.set(id, now);
    return changed;
  }

  // ------------------------------------------------------------ party finder (OT3-73)
  private readonly lfg = {
    has: (a: AccountKey): boolean => this.d.store.isLfg(a),
  };

  /** Called on every cell change. A sprout (below the Novice level) stepping out of the
   *  chargen cells with no party gets the finder pushed once, flagged as a nudge so the
   *  overlay opens it; it is the "you are free now, go find people" moment. */
  onCellChange(player: Player, from: string | undefined, to: string): void {
    const ride = this.rides.get(player.charId); // finding 1885: they arrived
    if (ride && this.rodeTo(ride.dest.cellKey, to)) {
      if (this.offerTo(player)?.ride) this.payBack(player); // OT3-3807: by other means, the lost ride still on the card
      else this.rode(player);
    }
    // OT3-667: the travel a PartyTravel announced a frame early has now really happened (see
    // partyTravel): the accepted change out of the cell it named, soon enough after the claim.
    if (from !== undefined && !player.system) {
      const at = this.d.now();
      if (this.lastLeft.size >= 512) for (const [k, l] of this.lastLeft) if (at - l.at > TRIP_RETOLD_MS) this.lastLeft.delete(k);
      this.lastLeft.set(player.accountKey, { charId: player.charId, from, at });
    }
    const claim = player.travelClaim;
    if (claim) {
      delete player.travelClaim;
      const party = this.d.store.partyOf(player.accountKey);
      if (from !== undefined && claim.from.toLowerCase() === from.toLowerCase()
          && this.d.now() - claim.at <= PARTY_TRAVEL_WINDOW_MS && party?.leader === player.accountKey) {
        this.offerFollow(player, party.members, claim.from, claim.fare, claim.hours ?? 0);
      }
    }
    if (player.system || player.bot) return;
    this.lateToPort(player, to);
    if (!from || !isChargenCell(from) || isChargenCell(to)) return;
    if ((this.d.levelOf?.(player) ?? 1) >= NOVICE_MAX_LEVEL) return;
    if (this.d.store.partyOf(player.accountKey)) return;
    this.sendPartyFinder(player, true);
  }

  /** Who is looking for a group and could take this player: online here, flagged LFG, not
   *  blocked either way, not private, and unpartied or leading a party with room. Nearby
   *  first (same or visible cell), then lowest level, so sprouts find sprouts. */
  partyFinder(player: Player): Array<{ acct: string; name: string; level: number; near: boolean }> {
    const me = player.accountKey;
    const out: Array<{ acct: string; name: string; level: number; near: boolean }> = [];
    for (const p of this.d.roster.inWorld()) {
      const a = p.accountKey;
      if (a === me || p.system || p.bot || !this.lfg.has(a)) continue;
      if (this.d.store.blockedEitherWay(me, a) || this.presenceMode(a) === 'private') continue;
      const party = this.d.store.partyOf(a);
      if (party && (party.leader !== a || party.members.length >= PARTY_MAX)) continue;
      const here = player.cellKey, there = p.cellKey;
      const near = !!here && !!there && (here === there
        || (parseExterior(here) !== null && parseExterior(there) !== null && cellsVisible(here, there)));
      out.push({ acct: a, name: p.name, level: this.d.levelOf?.(p) ?? 1, near });
    }
    out.sort((x, y) => Number(y.near) - Number(x.near) || x.level - y.level);
    return out.slice(0, FINDER_MAX);
  }

  // ------------------------------------------------------------ inspect (OT3-450)
  private readonly inspectsBy = new Map<AccountKey, number[]>();

  /** OT3-450: INSPECT. The server decides who may look ([social] inspect) and answers with what
   *  is already visible on the body (InspectResult: name, level, race, class, worn gear) -- never
   *  the pack, the sheet or the journal. Refused: off, self, offline, blocked either way (as
   *  no_such_player: a block is not announced), private outside the party, not party/friend as
   *  the mode asks, a stranger ('all') not in a visible cell (all three not_allowed), and over
   *  the rate limit. */
  inspect(player: Player, targetAcct: AccountKey | undefined): SocialFailure | 'ok' {
    const mode = this.d.inspect ?? 'party';
    if (mode === 'off') return 'disabled';
    const me = player.accountKey;
    if (!targetAcct) return 'no_such_player';
    if (targetAcct === me) return 'self';
    if (this.d.store.blockedEitherWay(me, targetAcct)) return 'no_such_player';
    // The relationship is judged BEFORE presence, and a stranger who may not look is told
    // not_allowed whether the target is online or not: inspect is no way to probe who is on.
    const sameParty = this.d.store.partyOf(me)?.members.includes(targetAcct) ?? false;
    const friends = this.d.store.areFriends(me, targetAcct);
    const known = sameParty || (mode !== 'party' && friends);
    if (!known && mode !== 'all') return 'not_allowed';
    if (!sameParty && this.presenceMode(targetAcct) === 'private') return 'not_allowed';
    const target = this.onlinePlayer(targetAcct);
    if (!known) { // 'all', a stranger: only one you could see from where you stand
      const here = player.cellKey, there = target?.cellKey;
      const near = !!here && !!there && (here === there
        || (parseExterior(here) !== null && parseExterior(there) !== null && cellsVisible(here, there)));
      if (!target || target.system || !near) return 'not_allowed';
    }
    if (!target || target.system) return 'not_online';
    const now = this.d.now();
    const mine = (this.inspectsBy.get(me) ?? []).filter((at) => now - at < INSPECT_WINDOW_MS);
    if (mine.length >= INSPECT_CAP || (mine.length > 0 && now - mine[mine.length - 1]! < INSPECT_GAP_MS)) {
      this.inspectsBy.set(me, mine);
      return 'too_many_requests';
    }
    mine.push(now);
    this.inspectsBy.set(me, mine);
    if (this.inspectsBy.size > 10_000) { // bounded: only the last minute matters
      for (const [k, l] of this.inspectsBy) if (l.every((at) => now - at >= INSPECT_WINDOW_MS)) this.inspectsBy.delete(k);
    }
    const v = this.d.inspectOf?.(target);
    player.peer.sendEvent('InspectResult', {
      acct: this.wireId(targetAcct),
      name: target.name,
      level: v?.level ?? this.d.levelOf?.(target) ?? 1,
      race: v?.race ?? '',
      class: v?.class ?? '',
      equipped: (v?.equipped ?? []).slice(0, 32),
    });
    return 'ok';
  }

  // ------------------------------------------------------------ group travel (OT3-79)
  /** `dest`: where the leader's trip set them down (finding 151); absent for a summon. `ride` (OT3-3807): a lost ride
   *  offered again (`rides`), and the character it belongs to: the other characters of the account are not asked. */
  private follows = new Map<AccountKey, { leader: AccountKey; fare: number; expires: number; summon?: true; hours?: number;
    dest?: { cellKey: string; x: number; y: number; z: number }; ride?: string }>();
  /** Finding 1885: rides said yes to (and paid) whose arrival has not been seen, by character. The page is told once
   *  where to go: on a line that dies there it never hears it, and the fare is gone with the ride. OT3-3807: `paid` is the
   *  fare taken for it, which goes back when the ride ends without them (payBack); `lost`: the line went since the yes. */
  // `owed`: the part of `paid` that was for the trip before, and could not be written back yet; `made`: they rode, only that is left.
  private rides = new Map<string, { leader: AccountKey; until: number; paid: number; owed?: number; made?: true; hours?: number; lost?: true;
    dest: { cellKey: string; x: number; y: number; z: number } }>();
  /** Finding 2000: the cell each account's character last left, kept over a dropped line (Player is new then). */
  private readonly lastLeft = new Map<AccountKey, { charId: string; from: string; at: number }>();
  private readonly rideTimers = new Map<AccountKey, ReturnType<typeof setTimeout>>();

  /** There, or set down just over the edge of that cell. */
  private rodeTo(dest: string, cellKey: string | undefined): boolean {
    return cellKey !== undefined && (cellKey.toLowerCase() === dest.toLowerCase() || cellsVisible(cellKey, dest));
  }

  /** The offer that waits for this very character. */
  private offerTo(player: Player) {
    const offer = this.follows.get(player.accountKey);
    return offer?.ride !== undefined && offer.ride !== player.charId ? undefined : offer;
  }

  /** Finding 1885: back on the line, and a moment later still not where the ride went: it is offered again, for
   *  nothing. Not made at once: a page that did ride says so in its first seconds (finding 1441). */
  private lookForRide(player: Player): void {
    this.lookAgain(player.accountKey);
    const ride = this.rides.get(player.charId);
    if (!ride) return;
    ride.lost = true;
    this.lookAgain(player.accountKey, RIDE_LOOK_MS);
  }

  /** When to look at their lost ride next; without `ms`, not any more. */
  private lookAgain(acct: AccountKey, ms?: number): void {
    clearTimeout(this.rideTimers.get(acct));
    this.rideTimers.delete(acct);
    if (ms === undefined) return;
    const timer = guardedTimeout('ride_lost', () => { this.rideTimers.delete(acct); this.lostRide(acct); }, ms);
    timer.unref?.();
    this.rideTimers.set(acct, timer);
  }

  private lostRide(acct: AccountKey): void {
    const p = this.onlinePlayer(acct), ride = p && this.rides.get(p.charId);
    if (!p || !ride) return; // arrived, or gone again: the next join looks
    const now = this.d.now(), offer = this.offerTo(p);
    if (offer && offer.expires >= now) return this.lookAgain(acct, offer.expires - now + 1); // one card at a time
    if (ride.made) return this.payBack(p);
    if (this.rodeTo(ride.dest.cellKey, p.cellKey)) return this.rode(p);
    // OT3-3807: nobody said yes to it, or it can be offered no more (too long ago, another party, a block): the fare goes back.
    if (offer?.ride || ride.until < now || !this.d.store.partyOf(acct)?.members.includes(ride.leader)
        || this.d.store.blockedEitherWay(acct, ride.leader)) return this.payBack(p);
    this.follows.set(acct, { leader: ride.leader, fare: 0, expires: now + FOLLOW_TTL_MS, dest: ride.dest, ride: p.charId,
      ...(ride.hours ? { hours: ride.hours } : {}) });
    log('info', 'social.ride_again', { acct, cellKey: ride.dest.cellKey });
    this.offerAgain(p);
    this.lookAgain(acct, FOLLOW_TTL_MS + 1);
  }

  /** They are there: the ride is over, but not a fare still owed for the one before it (OT3-3807). */
  private rode(player: Player): void {
    const ride = this.rides.get(player.charId);
    if (!ride?.owed) { this.rides.delete(player.charId); return; }
    ride.made = true;
    ride.paid = ride.owed;
    this.payBack(player);
  }

  /** OT3-3807: a ride that was paid for and never made is over, and the fare is theirs again, once: it goes with the ride.
   *  What could not be written now is still on record for the next time they are back. */
  private payBack(player: Player): void {
    const ride = this.rides.get(player.charId);
    if (this.offerTo(player)?.ride) this.follows.delete(player.accountKey);
    this.lookAgain(player.accountKey);
    if (!ride || (ride.paid > 0 && this.d.refundGold?.(player, ride.paid, 'fare') === false)) return;
    this.rides.delete(player.charId);
    if (ride.paid > 0) log('info', 'social.fare_back', { acct: player.accountKey, gold: ride.paid });
  }
  private readonly lastSummonAt = new Map<AccountKey, number>();

  /** The leader took a travel service out of `from`. Members standing in that cell (or one
   *  visible from it) are offered to follow; each pays the fare the leader paid, out of
   *  their own purse, on their own client (a member who cannot pay stays). */
  partyTravel(player: Player, from: string, fare: number, hours = 0, stored = false): void {
    const me = player.accountKey;
    const party = this.d.store.partyOf(me);
    if (!party || party.leader !== me || !from) return;
    // OT3-579: the leader must really have left `from` a moment ago (the server's own record of
    // its last accepted cell change). Otherwise any leader could name a member's cell and pull
    // that member to wherever the leader stands, anywhere, any time.
    const now = this.d.now(), left = player.cellChangedAt;
    // Finding 2000: a trip told again after a dead line. This session never left `from`, the one before it did.
    const last = this.lastLeft.get(me), back = player.replayFrom ?? player.joinedWorldAt;
    const before = left === undefined && last !== undefined && last.charId === player.charId && last.from.toLowerCase() === from.toLowerCase()
      && back !== undefined && Math.abs(now - back) <= PARTY_TRAVEL_TOLD_MS && now - last.at <= TRIP_RETOLD_MS;
    if (!before && (player.prevCellKey?.toLowerCase() !== from.toLowerCase() || left === undefined
        || now - left > PARTY_TRAVEL_TOLD_MS)) {
      // OT3-667: THE ENGINE'S TRAVEL SAYS IT FIRST. The Travel window moves the player during the
      // input update; player.lua's onFrame runs before the engine refreshes the player's cell
      // for Lua, so its first report is a same-cell jump (the old cell key, the new position),
      // the travel watch fires on it, and the cell change itself follows a frame later:
      // PlayerCellChange(from) -> PartyTravel(from) -> PlayerCellChange(to). Dropped here, no
      // party was ever offered a real strider, boat or guide trip (release sweep 5, s407). A
      // claim made while the leader still stands in `from` is kept for that cell change
      // (onCellChange): still only a real, accepted change out of that very cell is believed.
      // Not from a page that did not make the trip (finding 2000: `stored`, a reload): it stands at the port again, and
      // the change it would be kept for is a walk over the edge of the cell.
      if (!stored && player.cellKey?.toLowerCase() === from.toLowerCase()) player.travelClaim = { from, fare, at: now, hours };
      return;
    }
    this.offerFollow(player, party.members, from, fare, hours);
  }

  /** The follow offer itself, once the leader's travel out of `from` is the server's own record. */
  private offerFollow(player: Player, members: readonly AccountKey[], from: string, fare: number, hours = 0): void {
    const me = player.accountKey;
    fare = Math.max(0, Math.min(Math.round(fare), 100_000));
    hours = travelHours(hours);
    const expires = this.d.now() + FOLLOW_TTL_MS;
    // Finding 151: the trip's landing, read now (the accepted cell change out of `from` has just
    // set the leader down; lastDeclared is the arrival even before player.pose is rewritten).
    const at = player.lastDeclared ?? player.pose;
    const dest = player.cellKey && player.cellKey.toLowerCase() !== from.toLowerCase() && at
      ? { cellKey: player.cellKey, x: at.x, y: at.y, z: at.z } : undefined;
    for (const m of members) {
      if (m === me) continue;
      const p = this.onlinePlayer(m);
      const there = p?.cellKey;
      if (!p || !there || this.d.store.blockedEitherWay(me, m)) continue; // finding 2862
      const offer = { leader: me, fare, expires, ...(hours > 0 ? { hours } : {}), ...(dest ? { dest } : {}) };
      this.lateRides.delete(m);
      if (!besidePort(there, from)) { this.lateRides.set(m, { from, offer }); continue; }
      this.follows.set(m, offer);
      p.peer.sendEvent('PartyFollowPrompt', { leaderAcct: this.wireId(me), leaderName: player.name, fare });
    }
  }

  /** Finding 2204: the leader was at the guide and gone while a friend's page still loaded the hall. For the server they stood in
   *  the street, and nobody asked them. Whoever comes to the place the trip began, in the minute an offer lasts, is asked then. */
  private readonly lateRides = new Map<AccountKey, { from: string; offer: { leader: AccountKey; fare: number; expires: number; hours?: number; dest?: { cellKey: string; x: number; y: number; z: number } } }>();
  private lateToPort(player: Player, to: string): void {
    const me = player.accountKey, late = this.lateRides.get(me);
    if (!late) return;
    const now = this.d.now();
    if (late.offer.expires < now) { this.lateRides.delete(me); return; }
    if (!besidePort(to, late.from)) return;
    this.lateRides.delete(me);
    this.follows.set(me, { ...late.offer, expires: now + FOLLOW_TTL_MS });
    log('info', 'social.ride_offered_late', { acct: me, from: late.from });
    this.offerAgain(player); // asks whether they are in one party still
  }

  /** A member said yes: send them to where the leader is NOW (the server's copy, as with
   *  InviteAccept). OT3-450: THE SERVER TAKES THE FARE (chargeGold, the trade's server-side
   *  debit) before it sends them, so a modified client cannot ride free; a member who cannot
   *  pay is refused and stays. PartyFollowGo then carries fare 0 (the client deducted it
   *  itself before) and `paid`, the amount already taken, for the notice. */
  partyFollow(player: Player, leaderAcct: AccountKey): SocialFailure | 'ok' {
    const me = player.accountKey;
    const offer = this.offerTo(player);
    if (!offer || offer.leader !== leaderAcct || offer.expires < this.d.now()) return 'no_request';
    // OT3-1063 finding 461: AN OFFER IS USED UP BY THE RIDE, not by a refusal that passes. A yes said in the
    // middle of a talk or a fight, or a few coins short, used to spend it, and nothing offered the trip again.
    // Those refusals (below) keep it for the rest of its minute; every other answer ends it here.
    this.follows.delete(me);
    const later = (why: SocialFailure): SocialFailure => { this.follows.set(me, offer); return why; };
    const over = (why: SocialFailure): SocialFailure => { if (offer.ride) this.payBack(player); return why; }; // OT3-3807
    if (!this.d.store.partyOf(me)?.members.includes(leaderAcct)) return over('not_in_party');
    if (this.d.store.blockedEitherWay(me, leaderAcct)) return over('no_request'); // finding 2862: blocked since the offer: it is gone
    // Finding 1884: a leader whose line dropped at the far end (the load there) has still travelled: the trip's
    // landing is on record, and a ticket of one's own does not ask who else is there. A summon needs its summoner.
    const online = this.onlinePlayer(leaderAcct);
    const leader = online?.cellKey && online.pose ? { p: online, cellKey: online.cellKey, pose: online.pose } : undefined;
    if (!leader && !offer.dest) return 'not_online';
    // OT3-450: everything that held at the ask must still hold at the answer. OT3-579: a group
    // travel follow is the same teleport, so the same rules apply to it (both ends, and the
    // destination cell).
    if (offer.summon && !this.d.summon?.enabled) return 'disabled';
    // Finding 151: A TRIP FOLLOWED IS THAT TRIP. While the leader still stands in the cell the
    // trip set them down in, the member lands beside them (their live spot). Once the leader has
    // gone on -- a second strider or guide, a door into a dungeon or a house locked for the
    // member, a Recall -- the member lands where the TRIP ended, as the member's own ticket would
    // have put them, not wherever the leader went next for the first trip's fare.
    // Finding 461: the same when the leader is still there but talking, fighting or down. That refused the
    // member's ride because the leader had greeted somebody; their own ticket would have taken them.
    const moved = offer.dest !== undefined && (!leader || leader.cellKey.toLowerCase() !== offer.dest.cellKey.toLowerCase()
      || this.summonBlocked(leader.p) !== undefined);
    const land = moved ? offer.dest! : { cellKey: leader!.cellKey, x: leader!.pose.x, y: leader!.pose.y, z: leader!.pose.z };
    const why = (moved ? undefined : this.summonBlocked(leader!.p)) ?? this.summonBlocked(player);
    if (why) return later(why);
    if (this.summonDenied(land.cellKey) || this.d.questHeld?.(player)) return over('no_teleport');
    const had = this.rides.get(player.charId);
    if (had?.lost && !offer.ride) this.payBack(player); // OT3-3807: another trip instead of the one that was lost
    let fare = offer.fare, paid = 0;
    if (fare > 0 && this.d.chargeGold) {
      if (!this.d.chargeGold(player, fare, offer.summon ? 'summon_fare' : 'party_fare')) return later('cannot_afford');
      paid = fare; fare = 0;
    }
    if (had && !had.lost && !offer.ride) this.payBack(player); // OT3-3807: said yes to the next trip before the first was made
    const owed = offer.ride ? 0 : this.rides.get(player.charId)?.paid ?? 0; // a fare that could not be written back now
    this.lookAgain(me);
    // Finding 1885: kept until they are seen to arrive (onCellChange). A free summon is asked for again instead.
    // Nor one that ends where they stand: no arrival would ever be seen.
    if ((offer.dest || paid > 0) && !this.rodeTo(land.cellKey, player.cellKey)) {
      this.rides.set(player.charId, { leader: leaderAcct, until: this.d.now() + RIDE_KEPT_MS, dest: land, paid: offer.ride ? had?.paid ?? 0 : paid + owed,
        ...((offer.ride ? had?.owed : owed) ? { owed: offer.ride ? had?.owed : owed } : {}),
        ...(offer.hours && !offer.summon ? { hours: offer.hours } : {}) });
    }
    // The teleport this asks for is explained (#361), only as a landing on that spot.
    player.serverMove = { ...land, at: Date.now() };
    player.peer.sendEvent('PartyFollowGo', {
      cellKey: land.cellKey, x: land.x, y: land.y, z: land.z, fare,
      ...(paid > 0 ? { paid } : {}),
      // Finding 082: the trip's hours, which the member's client rests and advances as the
      // Travel window does for the leader (a summon is no trip: none).
      ...(offer.hours && !offer.summon ? { hours: offer.hours } : {}),
    });
    return 'ok';
  }

  /** OT3-450: SUMMON A FRIEND ([social] summonFriend, off by default: a teleport to a friend is
   *  a travel-economy decision). A party member asks another member to come to them; the target
   *  gets the follow prompt (PartyFollowPrompt, summon: true) and, on yes, the server takes the
   *  fare from THEM (they travel) and moves them to the summoner's live spot, exactly as a
   *  group-travel follow. Refused: off, not in your party, offline, either side in combat,
   *  downed or in character creation, the summoner in a chargen or [social] summonDenyCells cell, and within
   *  the summoner's cooldown. All of it is checked again when the answer arrives. */
  summonRequest(player: Player, targetAcct: AccountKey | undefined): SocialFailure | 'ok' {
    const rules = this.d.summon;
    if (!rules?.enabled) return 'disabled';
    const me = player.accountKey;
    if (!targetAcct) return 'no_such_player';
    if (targetAcct === me) return 'self';
    if (!this.d.store.partyOf(me)?.members.includes(targetAcct)) return 'not_in_party';
    const target = this.onlinePlayer(targetAcct);
    if (!target?.cellKey || !player.cellKey || !player.pose) return 'not_online';
    if (this.d.store.blockedEitherWay(me, targetAcct)) return 'blocked';
    const why = this.summonBlocked(player) ?? this.summonBlocked(target);
    if (why) return why;
    if (this.summonDenied(player.cellKey) || this.d.questHeld?.(target)) return 'no_teleport';
    const now = this.d.now();
    const last = this.lastSummonAt.get(me);
    if (last !== undefined && now - last < rules.cooldownMs) return 'cooldown';
    this.lastSummonAt.set(me, now);
    const fare = Math.max(0, Math.min(Math.round(rules.fareGold), 100_000));
    this.follows.set(targetAcct, { leader: me, fare, expires: now + FOLLOW_TTL_MS, summon: true });
    target.peer.sendEvent('PartyFollowPrompt', { leaderAcct: this.wireId(me), leaderName: player.name, fare, summon: true });
    log('info', 'social.summon_asked', { by: me, target: targetAcct, cellKey: player.cellKey });
    return 'ok';
  }

  /** Why this player may not take part in a summon right now (either end), or undefined. */
  private summonBlocked(p: Player): SocialFailure | undefined {
    // Either end in character creation (the prison ship, the Census office): a summon would pull
    // a new character out of chargen, or into it.
    if (p.inChargen === true || (p.cellKey !== undefined && isChargenCell(p.cellKey))) return 'not_allowed';
    if (this.d.inCombat?.(p)) return 'in_combat';
    if (this.d.downed?.(p)) return 'in_combat';
    // OT3-1063 (finding 302): never out of a conversation. The follow/summon card is page DOM,
    // clickable while the dialogue window is open, so a member answered it mid-talk (or in a
    // guard's arrest window: pay or go to jail) and was moved away with the NPC's lock, its
    // park and the arrest left behind. Vanilla travel cannot start in a dialogue.
    if (this.d.talking?.(p)) return 'not_allowed';
    if (p.arrestBy !== undefined && this.d.now() - p.arrestBy.at <= ARREST_HOLD_MS) return 'not_allowed'; // longer while its window is open: `talking`
    return undefined;
  }

  /** The summoner's cell refuses arrivals: chargen, or a [social] summonDenyCells prefix. */
  private summonDenied(cellKey: string): boolean {
    if (isChargenCell(cellKey)) return true;
    const k = cellKey.toLowerCase();
    return (this.d.summon?.denyCells ?? []).some((c) => c !== '' && k.startsWith(c.toLowerCase()));
  }

  private sendPartyFinder(player: Player, nudge: boolean): void {
    player.peer.sendEvent('PartyFinder', {
      nudge,
      lfg: this.lfg.has(player.accountKey),
      players: this.partyFinder(player).map((r) => ({ ...r, acct: this.wireId(r.acct) })) as unknown as never,
    });
  }

  /** Party accounts for `acct`, itself included; empty when unpartied (for OT3-90 kill credit). */
  // ------------------------------------------------------------ fellowships (OT3-650)
  // OT3-424: no player guilds for the beta, but a FELLOWSHIP: a named friend group with a
  // roster (who is online) and its own chat channel, persisted in the social store so it
  // outlives every logout, restart and deploy. One per account. The leader invites, kicks,
  // passes the lead and disbands; anyone leaves. Blocks refuse an invite (answered as
  // not_online, as a party invite is, so a handle cannot be probed for a block), and chat
  // delivery honours mutes and blocks like every other channel (chat.ts isMuted).

  fellowshipMembers(acct: AccountKey): AccountKey[] {
    return this.d.store.fellowshipOf(acct)?.members ?? [];
  }

  /** The chat_history scope of this account's fellowship channel, or undefined. */
  fellowshipIdOf(acct: AccountKey): number | undefined {
    return this.d.store.fellowshipOf(acct)?.id;
  }

  fellowshipCreate(player: Player, rawName: string): SocialFailure | 'ok' {
    const me = player.accountKey;
    if (this.d.store.fellowshipOf(me)) return 'in_fellowship';
    const name = fellowshipName(rawName);
    if (name === undefined) return 'bad_name';
    if (this.d.nameFilter && this.d.nameFilter(name) !== name) return 'bad_name';
    if (this.d.store.fellowshipNameTaken(name)) return 'name_taken';
    const id = this.d.store.createFellowship(name, me, this.d.now());
    if (id === 0) return 'name_taken';
    log('info', 'social.fellowship_created', { id, leader: me });
    this.sendFellowshipState(me);
    return 'ok';
  }

  fellowshipInvite(player: Player, targetAcct: AccountKey): SocialFailure | 'ok' {
    const from = player.accountKey;
    if (!targetAcct) return 'no_such_player';
    if (targetAcct === from) return 'self';
    const f = this.d.store.fellowshipOf(from);
    if (!f) return 'not_in_fellowship';
    if (f.leader !== from) return 'not_leader';
    if (f.members.length >= FELLOWSHIP_MAX) return 'fellowship_full';
    // As a party invite (OT3-583): a block either way and 'private' answer as not_online. A
    // stranger may be asked only while standing in this world; a friend may be asked offline
    // (the invite waits for them, which is the point of a group that spans time zones).
    if (this.d.store.blockedEitherWay(from, targetAcct) || this.presenceMode(targetAcct) === 'private') return 'not_online';
    if (!this.d.store.areFriends(from, targetAcct) && !this.onlinePlayer(targetAcct)) return 'not_online';
    if (this.d.store.fellowshipOf(targetAcct)?.id === f.id) return 'in_fellowship';
    if (this.spamRefused('fellowship', from, targetAcct)) return 'too_many_requests';
    this.d.store.addFellowshipInvite(f.id, from, targetAcct, this.d.now(), FELLOWSHIP_INVITE_TTL_MS);
    const here = this.onlinePlayer(targetAcct);
    if (here) {
      here.peer.sendEvent('FellowshipInviteReceived', { id: f.id, name: f.name, fromAcct: this.wireId(from), fromName: player.name });
      this.sendFellowshipState(targetAcct); // the pending card rides the snapshot too
    }
    return 'ok';
  }

  fellowshipAccept(player: Player, id: number): SocialFailure | 'ok' {
    const me = player.accountKey;
    const now = this.d.now();
    const inv = this.d.store.fellowshipInvitesFor(me, now).find((i) => i.id === id);
    if (!inv) return 'no_request';
    // An inviter who blocked you since: the invite is gone (not an announced block).
    if (this.d.store.blockedEitherWay(me, inv.from)) return 'no_request';
    if (this.d.store.fellowshipOf(me)) return 'in_fellowship';
    const f = this.d.store.fellowshipById(id);
    if (!f) { this.d.store.removeFellowshipInvite(id, me); return 'no_request'; }
    if (f.members.length >= FELLOWSHIP_MAX) return 'fellowship_full';
    this.d.store.addFellowshipMember(id, me, now);
    this.d.store.removeFellowshipInvite(id, me);
    this.patience.answered(me, inv.from);
    log('info', 'social.fellowship_joined', { id, account: me });
    this.pushFellowship(me);
    return 'ok';
  }

  fellowshipDecline(player: Player, id: number): SocialFailure | 'ok' {
    this.d.store.removeFellowshipInvite(id, player.accountKey);
    this.sendFellowshipState(player.accountKey);
    return 'ok';
  }

  fellowshipLeave(acct: AccountKey): SocialFailure | 'ok' {
    const f = this.d.store.fellowshipOf(acct);
    if (!f) return 'not_in_fellowship';
    const rest = f.members.filter((m) => m !== acct);
    if (rest.length === 0) {
      this.d.store.disbandFellowship(f.id); // the last member out closes it
    } else {
      this.d.store.removeFellowshipMember(acct);
      if (f.leader === acct) this.d.store.setFellowshipLeader(f.id, rest[0]!); // next by join order
    }
    this.sendFellowshipState(acct);
    for (const m of rest) this.sendFellowshipState(m);
    return 'ok';
  }

  fellowshipKick(player: Player, targetAcct: AccountKey): SocialFailure | 'ok' {
    const f = this.d.store.fellowshipOf(player.accountKey);
    if (!f) return 'not_in_fellowship';
    if (f.leader !== player.accountKey) return 'not_leader';
    if (targetAcct === player.accountKey) return 'self';
    if (!f.members.includes(targetAcct)) return 'not_in_fellowship';
    return this.fellowshipLeave(targetAcct);
  }

  fellowshipLead(player: Player, targetAcct: AccountKey): SocialFailure | 'ok' {
    const f = this.d.store.fellowshipOf(player.accountKey);
    if (!f) return 'not_in_fellowship';
    if (f.leader !== player.accountKey) return 'not_leader';
    if (!f.members.includes(targetAcct)) return 'not_in_fellowship';
    this.d.store.setFellowshipLeader(f.id, targetAcct);
    for (const m of f.members) this.sendFellowshipState(m);
    return 'ok';
  }

  fellowshipDisband(player: Player): SocialFailure | 'ok' {
    const f = this.d.store.fellowshipOf(player.accountKey);
    if (!f) return 'not_in_fellowship';
    if (f.leader !== player.accountKey) return 'not_leader';
    this.d.store.disbandFellowship(f.id);
    log('info', 'social.fellowship_disbanded', { id: f.id, by: player.accountKey });
    for (const m of f.members) this.sendFellowshipState(m);
    return 'ok';
  }

  /** Re-send the fellowship view to every member of acct's fellowship (or just acct). */
  private pushFellowship(acct: AccountKey): void {
    for (const m of this.d.store.fellowshipOf(acct)?.members ?? [acct]) this.sendFellowshipState(m);
  }

  /** OT3-650: the whole fellowship view, to one ONLINE account: its fellowship (id 0 = none)
   *  with the roster's online state, and the invites waiting for it. Sent on join, after every
   *  change, and when a member's presence changes (presenceDeltas). Online follows the same
   *  rule as a friend row: the Offline setting reads as offline. No location is carried. */
  sendFellowshipState(acct: AccountKey): void {
    const p = this.onlinePlayer(acct);
    if (!p || p.system || p.bot) return;
    const now = this.d.now();
    const invites = this.d.store.fellowshipInvitesFor(acct, now)
      .filter((i) => !this.d.store.blockedEitherWay(acct, i.from))
      .map((i) => ({ id: i.id, name: i.name, fromAcct: this.wireId(i.from), fromName: this.nameOf(i.from) }));
    const f = this.d.store.fellowshipOf(acct);
    if (!f) {
      p.peer.sendEvent('FellowshipState', { id: 0, name: '', leader: '', youLead: false, members: [], invites: invites as unknown as never });
      return;
    }
    p.peer.sendEvent('FellowshipState', {
      id: f.id,
      name: f.name,
      leader: this.wireId(f.leader),
      youLead: f.leader === acct,
      members: f.members.map((m) => {
        const online = m === acct || (this.presenceOf(m).online && this.isAvailable(m));
        const local = online ? this.onlinePlayer(m) : undefined;
        return {
          acct: this.wireId(m),
          name: this.nameOf(m),
          online,
          ...(m === f.leader ? { leader: true } : {}),
          ...(local ? { playerId: local.id } : {}),
        };
      }) as unknown as never,
      invites: invites as unknown as never,
    });
  }

  partyMembers(acct: AccountKey): AccountKey[] {
    return this.d.store.partyOf(acct)?.members ?? [];
  }

  // Re-send the party view to every member of acct's party (or just acct when unpartied).
  private pushParty(acct: AccountKey): void {
    const members = this.d.store.partyOf(acct)?.members ?? [acct];
    for (const m of members) this.sendPartyState(m);
    this.d.partyChanged?.();
  }

  /** OT3-114/OT3-120: the low-rate party frame. To each ONLINE member of a party of two or more:
   *  the OTHER members' name, bars, cell and position (the compass reads the position). Only a
   *  member's own party ever receives a row, so this is no way to track a stranger. Called from
   *  the server's 2 s tick; cheap (<= PARTY_MAX^2 small rows per party, zero when nobody is
   *  partied). */
  pushPartyUpdates(): void {
    const seen = new Set<number>();
    for (const p of this.d.roster.inWorld()) {
      const party = this.d.store.partyOf(p.accountKey);
      if (!party || party.members.length < 2 || seen.has(party.id)) continue;
      seen.add(party.id);
      const rows = party.members.map((m) => {
        const local = this.onlinePlayer(m);
        if (local) this.rememberName(local); // OT3-980: named the same once it goes offline
        const v = local ? this.d.vitalsOf?.(local) : undefined;
        return {
          acct: this.wireId(m),
          name: this.nameOf(m),
          ...(local ? { playerId: local.id } : {}),
          ...(v ? { hp: v.hp, mp: v.mp, ft: v.ft } : {}),
          ...(local && this.d.busyOf?.(local) ? { busy: true } : {}),
          ...(local?.cellKey !== undefined ? { cell: local.cellKey } : {}),
          ...(local?.pose ? { x: Math.round(local.pose.x), y: Math.round(local.pose.y), z: Math.round(local.pose.z) } : {}),
        };
      });
      for (const m of party.members) {
        const to = this.onlinePlayer(m);
        if (!to) continue;
        // Finding 2862: a block holds in a party too: name and health stay, the place does not.
        const mine = rows.flatMap((r, i) => {
          if (party.members[i] === m) return [];
          if (!this.d.store.blockedEitherWay(m, party.members[i]!)) return [r];
          const { cell: _c, x: _x, y: _y, z: _z, ...rest } = r;
          return [rest];
        });
        to.peer.sendEvent('PartyUpdate', { id: party.id, members: mine as unknown as never });
      }
    }
  }

  private sendPartyState(acct: AccountKey): void {
    const p = this.onlinePlayer(acct);
    if (!p) return;
    const party = this.d.store.partyOf(acct);
    if (!party) {
      p.peer.sendEvent('PartyState', { id: 0, leader: '', members: [] });
      return;
    }
    const anchor = this.shownAnchor(acct, party);
    p.peer.sendEvent('PartyState', {
      id: party.id,
      leader: this.wireId(party.leader),
      youLead: party.leader === acct, // the client does not know its own account key
      // OT3-84: whose progress the party is lined up on, and how far this member is from it.
      phase: {
        anchor: this.wireId(anchor),
        anchorName: this.nameOf(anchor),
        youAnchor: anchor === acct,
        ...this.phaseFields(acct, anchor),
      } as unknown as never,
      members: party.members.map((m) => {
        const local = this.onlinePlayer(m);
        return {
          acct: this.wireId(m),
          name: this.nameOf(m),
          online: this.presenceOf(m).online,
          ...(local ? { playerId: local.id } : {}),
        };
      }),
    });
  }
}
