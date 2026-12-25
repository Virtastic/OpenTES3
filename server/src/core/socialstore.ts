// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Phase C persistence: the friends graph, blocks and pending friend requests.
//
// This is the first relational data in the project and the first departure from the
// per-entity JSON stores, which is deliberate and narrow. "Who are my friends" against
// per-entity files means reading every file, and a mutation that touches two files can be
// interrupted halfway; a graph wants a database. Everything already working — cell docs,
// player docs, accounts — stays JSON, because rewriting persistence that a 30-minute soak
// proves clean buys nothing.
//
// node:sqlite is only the right answer because the world is SINGLE-PROCESS (see
// docs/PHASE-C-SOCIAL.md). If the map is ever region-sharded across processes, social data
// has to move to a shared service first — a friend online in another process cannot be
// expressed by a file this process owns.

import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../persist/sqlite';
import { join } from 'node:path';
import { guardedMicrotask } from './beat';

// Keys are ACCOUNT keys, never player ids: player ids are per-session, so an id-keyed
// friendship would expire on every reconnect.
export type AccountKey = string;

export interface ChatHistoryRow {
  ts: number;
  channel: string;
  acct: AccountKey;
  name: string;
  text: string;
}

export interface PresenceRow {
  account: AccountKey;
  world: string;
  name: string;
  cellKey?: string;
  isBot: boolean;
  /** Legacy column from the solo/party world modes; always 'public' now and read by nothing. */
  mode?: string;
}

export interface FriendRow {
  account: AccountKey;
  since: number;
}

// How far back a sweep looks for departures. Wider than any plausible gap between two
// heartbeats, so a disconnect cannot slip through, and narrow enough that the scan does not
// grow with the lifetime of the server.
const SWEEP_WINDOW_MS = 60 * 60 * 1000;
// A presence row nobody has refreshed in this long belongs to a world process that died
// without cleaning up.
const PRESENCE_DEAD_MS = 5 * 60 * 1000;
// How long an offline row is kept before it is deleted outright.
const PRESENCE_KEEP_MS = 24 * 60 * 60 * 1000;

/** OT3-650: a fellowship, its members in join order. */
export interface FellowshipRow { id: number; name: string; leader: AccountKey; members: AccountKey[] }
/** OT3-650: the chat_history scope of a fellowship's channel. */
export const fellowshipScope = (id: number): string => `fellowship:${id}`;

export interface PartyRow { id: number; leader: AccountKey; members: AccountKey[]; anchor?: AccountKey }

export class SocialStore {
  private readonly db: DatabaseSync;

  // ':memory:' is accepted for tests.
  constructor(dataDir: string, filename = 'social.sqlite') {
    if (dataDir === ':memory:') {
      this.db = new DatabaseSync(':memory:');
      this.db.exec('PRAGMA foreign_keys = ON');
    } else {
      // THROUGH openDb, LIKE EVERY OTHER STORE. This was the one SQLite user in the repo that
      // opened its own handle, and so the one WITHOUT `PRAGMA busy_timeout` — while being the
      // only database genuinely shared by every world process. WAL admits a single writer, so
      // N worlds writing presence on a 10s heartbeat make SQLITE_BUSY a matter of when; with
      // no busy_timeout that is an instant throw instead of a short wait, and it surfaced
      // inside a setInterval where an uncaughtException kills the whole world process.
      //
      // The header comment above still says node:sqlite is safe because a world is
      // single-process. That stopped being true when the gateway started spawning one process
      // per world; this line is the correction.
      this.db = openDb(join(dataDir, filename));
    }
    this.migrate();
  }

  private migrate(): void {
    // One row per PAIR with a < b enforced by CHECK. Two rows per friendship allows a
    // half-applied mutation to leave A friends with B while B is not friends with A, and
    // then every read has to decide which direction is authoritative.
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS friend (
        a     TEXT NOT NULL,
        b     TEXT NOT NULL,
        since INTEGER NOT NULL,
        PRIMARY KEY (a, b),
        CHECK (a < b)
      );
      CREATE TABLE IF NOT EXISTS block (
        blocker TEXT NOT NULL,
        blocked TEXT NOT NULL,
        since   INTEGER NOT NULL,
        PRIMARY KEY (blocker, blocked)
      );
      CREATE INDEX IF NOT EXISTS block_blocked ON block(blocked);
      CREATE TABLE IF NOT EXISTS friend_request (
        fromAcct TEXT NOT NULL,
        toAcct   TEXT NOT NULL,
        sent     INTEGER NOT NULL,
        expires  INTEGER NOT NULL,
        PRIMARY KEY (fromAcct, toAcct)
      );
      CREATE INDEX IF NOT EXISTS friend_request_to ON friend_request(toAcct);
      -- World invites, persisted for the SAME reason friend requests are: worlds are
      -- separate processes, so an in-memory invite could only ever reach someone already in
      -- the sender's world. That made "invite your friend" work exactly when you did not
      -- need it. One row per (from, to): re-inviting refreshes rather than stacking.
      CREATE TABLE IF NOT EXISTS invite (
        fromAcct TEXT NOT NULL,
        toAcct   TEXT NOT NULL,
        kind     TEXT NOT NULL, -- always 'world'; the column predates the party removal
        sent     INTEGER NOT NULL,
        expires  INTEGER NOT NULL,
        PRIMARY KEY (fromAcct, toAcct)
      );
      CREATE INDEX IF NOT EXISTS invite_to ON invite(toAcct);
      -- Presence mode is a per-account PREFERENCE, so it persists.
      -- WHO IS ONLINE, SERVER-WIDE. Every world is its own PROCESS with its own roster, so a
      -- world could only ever see its own occupants (the front door and a restarting world
      -- each have their own roster). Presence is therefore shared state,
      -- like friendships and parties, rather than something each process infers alone.
      -- Rows are refreshed on a heartbeat and read with a TTL, so a world that dies without
      -- cleaning up ages out instead of leaving ghosts online forever.
      -- CHAT SCROLLBACK, shared and durable. The client's feed lives in the page, and a world
      -- change now RELOADS the page — so every switch wiped the conversation, and a player
      -- arriving anywhere saw an empty box with no idea what was being discussed. History is
      -- what makes a chat box feel inhabited rather than like a fresh terminal.
      --
      -- Shared, not per-world, for the same reason parties are: the public channel is one
      -- conversation across the whole server, and a player who steps into their own world and
      -- back should not lose it. Trimmed to a bounded tail — this is scrollback, not an
      -- archive; the moderation log is the archive and answers a different question.
      CREATE TABLE IF NOT EXISTS chat_history (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        ts       INTEGER NOT NULL,
        channel  TEXT NOT NULL,
        scope    TEXT NOT NULL,   -- the channel (OT3-46); one world, so no world id
        acct     TEXT NOT NULL,
        name     TEXT NOT NULL,
        text     TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS chat_history_scope ON chat_history (scope, id);
      -- OT3-46: scope was '' (server-wide) or a world id. World-scoped rows are dropped
      -- deliberately: old private worlds' chat must not replay on the one public world.
      -- Server-wide rows keep their place under their channel. Idempotent.
      -- OT3-650: a fellowship's channel is scoped 'fellowship:<id>' (and a faction's
      -- 'faction:<id>'), so this boot-time cleanup must leave those scopes alone or every
      -- restart would wipe their scrollback.
      DELETE FROM chat_history WHERE scope <> '' AND scope <> channel
        AND scope NOT LIKE 'fellowship:%' AND scope NOT LIKE 'faction:%';
      UPDATE chat_history SET scope = channel WHERE scope = '';
      CREATE TABLE IF NOT EXISTS presence (
        account       TEXT PRIMARY KEY,
        world         TEXT NOT NULL,
        name          TEXT NOT NULL,
        cell_key      TEXT,
        is_bot        INTEGER NOT NULL DEFAULT 0,
        updated_at    INTEGER NOT NULL,
        -- WHEN they went, not merely THAT they are gone. Deleting the row on leave made
        -- "offline" and "offline for a while" indistinguishable — and the difference is the
        -- whole question: leaving one world to join another IS a disconnect from the first,
        -- and treating that as quitting would dissolve a party every time someone switched.
        offline_since INTEGER
      );
      CREATE TABLE IF NOT EXISTS presence_pref (
        account TEXT PRIMARY KEY,
        mode    TEXT NOT NULL
      );
      -- Availability (Online/Offline) is a SEPARATE axis from presence: presence is "who may
      -- see my location", availability is "am I reachable". Offline hides the player from
      -- friends' online lists and refuses invites. Persists
      -- so a player who went Offline stays Offline across a reconnect until they choose Online.
      CREATE TABLE IF NOT EXISTS availability_pref (
        account TEXT PRIMARY KEY,
        state   TEXT NOT NULL
      );
      -- Mutes PERSIST: "I muted this person" must survive a relog, or the control is a
      -- suggestion. muter = '@server' is a moderator mute (applies to everyone), which is
      -- why this is one table rather than a per-player list — the lookup is identical.
      CREATE TABLE IF NOT EXISTS mute (
        muter TEXT NOT NULL,
        muted TEXT NOT NULL,
        since INTEGER NOT NULL,
        PRIMARY KEY (muter, muted)
      );
      CREATE INDEX IF NOT EXISTS mute_muter ON mute(muter);
      CREATE INDEX IF NOT EXISTS mute_muted ON mute(muted);
      -- OT3-67: Novice-channel mentors. state 'on' | 'off' | 'revoked'; a staff revoke sticks
      -- (the player cannot opt back in) until staff restore it.
      CREATE TABLE IF NOT EXISTS mentor (
        account TEXT PRIMARY KEY,
        state   TEXT NOT NULL
      );
      -- OT3-106: real parties, server-wide like friendships (members may be in different
      -- worlds, or offline: membership survives a reconnect). One party per account.
      CREATE TABLE IF NOT EXISTS party (
        id     INTEGER PRIMARY KEY AUTOINCREMENT,
        leader TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS party_member (
        account TEXT PRIMARY KEY,
        party   INTEGER NOT NULL,
        joined  INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS party_member_party ON party_member(party);
      -- Party invites get their own table: the world-invite PK is (from, to), so sharing it
      -- would let a party invite overwrite a pending world invite between the same two people.
      CREATE TABLE IF NOT EXISTS party_invite (
        fromAcct TEXT NOT NULL,
        toAcct   TEXT NOT NULL,
        sent     INTEGER NOT NULL,
        expires  INTEGER NOT NULL,
        PRIMARY KEY (fromAcct, toAcct)
      );
      -- Looking-for-group flags (OT3-73). They used to live in one world's memory, so a
      -- restart quietly took every player off the finder.
      CREATE TABLE IF NOT EXISTS party_lfg (
        account TEXT PRIMARY KEY,
        since   INTEGER NOT NULL
      );
      -- OT3-650 (OT3-424): FELLOWSHIPS, the persistent friend group. Unlike a party it has a
      -- name, no size of six and no phase: it is a roster and a channel that outlive every
      -- logout and restart. One fellowship per account, as one party per account. The name is
      -- unique without regard to case, so "Red Mountain" and "red mountain" are one name.
      CREATE TABLE IF NOT EXISTS fellowship (
        id      INTEGER PRIMARY KEY AUTOINCREMENT,
        name    TEXT NOT NULL COLLATE NOCASE UNIQUE,
        leader  TEXT NOT NULL,
        created INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS fellowship_member (
        account    TEXT PRIMARY KEY,
        fellowship INTEGER NOT NULL,
        joined     INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS fellowship_member_f ON fellowship_member(fellowship);
      -- One standing invite per (fellowship, invitee): re-inviting refreshes it. Kept for days,
      -- not minutes, like a friend request: the invitee is usually offline when it is sent.
      CREATE TABLE IF NOT EXISTS fellowship_invite (
        fellowship INTEGER NOT NULL,
        toAcct     TEXT NOT NULL,
        fromAcct   TEXT NOT NULL,
        sent       INTEGER NOT NULL,
        expires    INTEGER NOT NULL,
        PRIMARY KEY (fellowship, toAcct)
      );
      CREATE INDEX IF NOT EXISTS fellowship_invite_to ON fellowship_invite(toAcct);
    `);

    // COLUMNS ADDED TO AN EXISTING TABLE. `CREATE TABLE IF NOT EXISTS` above is a no-op on a
    // database that already has the table, so a new column never appears on a live server —
    // the code compiles, every test passes against a fresh temp dir, and production is the
    // only place that breaks. Add it explicitly; SQLite throws if it is already there.
    for (const [table, column, decl] of [
      ['presence', 'offline_since', 'INTEGER'],
      ['presence', 'mode', 'TEXT'],
      // Backlog 334: WHICH character of the account the row is about. The PK stays the account
      // (the friend list is per account); the one-character-one-world check compares char ids.
      ['presence', 'char_id', 'TEXT'],
      // OT3-185: timed moderator mutes. NULL until = permanent (every player mute).
      ['mute', 'until', 'INTEGER'],
      ['mute', 'reason', 'TEXT'],
      // The member the leader synced the party's world to (OT3-84). NULL = the leader. It was
      // in memory, so a restart snapped every party to the leader's world without a word.
      ['party', 'anchor', 'TEXT'],
    ] as const) {
      const has = (this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[])
        .some((c) => c.name === column);
      // CHECK-THEN-ACT ACROSS PROCESSES. The gateway starts several worlds at once and they
      // share social.sqlite: on the deploy that introduces a column both see it missing, both
      // ALTER, and the loser throws `duplicate column name` out of the constructor -- the
      // world process dies at boot and backs off. Losing the race is success here.
      if (!has) {
        try {
          this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`);
        } catch (err) {
          if (!String(err).includes('duplicate column')) throw err;
        }
      }
    }
  }

  // CLOSED IS A STATE, NOT A CLIFF. Social handlers await network work mid-flight (PartyTravel
  // waits on the gateway's world list with a 3s timeout), so a shutdown that begins during one
  // of those resumes into a synchronous write against a closed handle — which throws from a
  // detached promise nobody is awaiting. There are 29 write sites; guarding the STORE is one
  // change instead of 29, and "the server is going away" is the store's business, not each
  // caller's.
  private closed = false;

  // Every mutation routes through here, so the closed check exists once.
  private write(sql: string): { run: (...a: unknown[]) => unknown } {
    if (this.closed) return { run: () => undefined };
    if (/\b(party|party_member|mute|block)\b/.test(sql)) this.dropKept(); // a write of ours to a kept table (see keptFresh)
    return this.db.prepare(sql) as unknown as { run: (...a: unknown[]) => unknown };
  }

  // OT3-525: partyOf is read per recipient per 10 Hz movement tick (the display cap) and per
  // player per peer pass, and a mute and a block per listener of every line and per pair of the PvP
  // pass: SQLite queries that were the largest cost left in the gate 08 windows at 500 players.
  // Answers are kept until the database changes: every write to those tables through this store
  // clears them (no triggers or cascades touch them), and `PRAGMA data_version` moves when ANY OTHER
  // connection commits (the gateway, another layer's world, an erasure). That is checked at the first
  // read of each turn, not at every read (the check was itself the largest one): another process's
  // write is seen from the next turn on.
  private parties = new Map<AccountKey, PartyRow | null>();
  private mutesAgainst = new Map<AccountKey, Map<AccountKey, number | null>>(); // muted -> muter -> until
  private blockedPairs = new Map<AccountKey, Set<AccountKey>>(); // account -> everyone a block stands with, either way
  private keptVersion = -1;
  private keptChecked = false;
  private dropKept(): void {
    this.parties.clear();
    this.mutesAgainst.clear();
    this.blockedPairs.clear();
  }
  private keptFresh(): void {
    if (this.keptChecked) return;
    this.keptChecked = true;
    guardedMicrotask('social_kept', () => { this.keptChecked = false; });
    const v = (this.read('PRAGMA data_version').get() as { data_version: number }).data_version;
    if (v !== this.keptVersion) { this.dropKept(); this.keptVersion = v; }
  }

  /** True once close() has run. Writes after this point are dropped, not thrown. */
  get isClosed(): boolean {
    return this.closed;
  }

  // OT3-509: the hot reads (party of a player, a mute, a block: per listener per line, per pair
  // per move tick) PREPARED their statement on every call, which the module 08 gate bot measured
  // as the server's biggest cost at 200 players. Prepared once per SQL text instead.
  private readonly stmts = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  private read(sql: string): ReturnType<DatabaseSync['prepare']> {
    let s = this.stmts.get(sql);
    if (!s) this.stmts.set(sql, (s = this.db.prepare(sql)));
    return s;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stmts.clear();
    this.db.close();
  }

  // Pair ordering is applied in ONE place so no caller can accidentally insert (b, a).
  private static pair(x: AccountKey, y: AccountKey): [AccountKey, AccountKey] {
    return x < y ? [x, y] : [y, x];
  }

  // ------------------------------------------------------------------ friends

  areFriends(x: AccountKey, y: AccountKey): boolean {
    const [a, b] = SocialStore.pair(x, y);
    return this.db.prepare('SELECT 1 FROM friend WHERE a = ? AND b = ?').get(a, b) !== undefined;
  }

  // --- chat scrollback ------------------------------------------------------------------

  /** Append one line and trim the tail. Called for the channels a newcomer may replay. */
  appendChat(line: { ts: number; channel: string; scope: string; acct: string; name: string; text: string },
    keep: number): void {
    this.write(
      'INSERT INTO chat_history (ts, channel, scope, acct, name, text) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(line.ts, line.channel, line.scope, line.acct, line.name, line.text);
    // Bounded per scope, so a busy public channel cannot push a quiet party's history out.
    this.write(
      `DELETE FROM chat_history WHERE scope = ? AND id NOT IN
         (SELECT id FROM chat_history WHERE scope = ? ORDER BY id DESC LIMIT ?)`,
    ).run(line.scope, line.scope, keep);
  }

  /** Oldest-first tail for a scope, so a client can replay it in the order it was said. */
  recentChat(scope: string, limit: number): ChatHistoryRow[] {
    const rows = this.db.prepare(
      'SELECT ts, channel, acct, name, text FROM chat_history WHERE scope = ? ORDER BY id DESC LIMIT ?',
    ).all(scope, limit) as unknown as ChatHistoryRow[];
    return rows.reverse();
  }

  // --- server-wide presence -----------------------------------------------------------
  // A world writes its own occupants here and reads everyone's. See the presence table.

  /** Refresh this account's presence. Called on join and on the heartbeat. */
  setPresence(account: AccountKey, world: string, name: string,
    cellKey: string | undefined, isBot: boolean, now: number, mode?: string, charId?: string): void {
    this.write(
      `INSERT INTO presence (account, world, name, cell_key, is_bot, updated_at, offline_since, mode, char_id)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)
       ON CONFLICT(account) DO UPDATE SET
         world = excluded.world, name = excluded.name, cell_key = excluded.cell_key,
         is_bot = excluded.is_bot, updated_at = excluded.updated_at, offline_since = NULL,
         mode = excluded.mode, char_id = excluded.char_id`,
    ).run(account, world, name, cellKey ?? null, isBot ? 1 : 0, now, mode ?? null, charId ?? null);
  }

  /** Drop presence on leave. Deleting only OUR row matters: a player who moved to another
   *  world has already written a row naming that world, and a late delete from the world they
   *  left would wrongly mark them offline. */
  clearPresence(account: AccountKey, world: string, now: number): void {
    // Marked, not deleted: a party sweep has to know how LONG someone has been gone, and a
    // missing row cannot say. Reads still treat it as offline immediately.
    this.write(
      'UPDATE presence SET offline_since = ? WHERE account = ? AND world = ? AND offline_since IS NULL',
    ).run(now, account, world);
  }

  /** Accounts that have been offline EVERYWHERE for longer than `graceMs`. The grace is what
   *  separates a world switch from quitting. */
  goneLongerThan(now: number, graceMs: number): AccountKey[] {
    const cutoff = now - graceMs;
    // A LOWER BOUND AS WELL AS AN UPPER ONE. Nothing deletes presence rows — clearPresence
    // only stamps offline_since — so without a floor this matched every account that has ever
    // played, forever, and the caller ran a party lookup per row every 10 seconds in every
    // world process. The window only has to be wide enough that a departure cannot be missed
    // between two sweeps; anything older has already been handled.
    const floor = cutoff - SWEEP_WINDOW_MS;
    const rows = this.db.prepare(
      'SELECT account FROM presence WHERE offline_since IS NOT NULL'
      + ' AND offline_since <= ? AND offline_since > ?',
    ).all(cutoff, floor) as { account: string }[];
    // A world process that dies HARD never runs clearPresence, so its occupants keep
    // offline_since NULL with a frozen updated_at: they are hidden from presentEverywhere by
    // the TTL, but the sweep never fired for them and their party survived until the 24h
    // staleness. A row nobody has refreshed in far longer than the heartbeat is gone.
    const stale = this.db.prepare(
      'SELECT account FROM presence WHERE offline_since IS NULL AND updated_at <= ? AND updated_at > ?',
    ).all(cutoff - PRESENCE_DEAD_MS, floor - PRESENCE_DEAD_MS) as { account: string }[];
    return [...new Set([...rows, ...stale].map((r) => r.account))];
  }

  /** Delete presence rows for accounts long gone. Called from the same heartbeat as the sweep;
   *  without it the table grows by one row per account that ever played and never shrinks. */
  prunePresence(now: number): number {
    const res = this.write('DELETE FROM presence WHERE offline_since IS NOT NULL AND offline_since <= ?')
      .run(now - PRESENCE_KEEP_MS) as { changes?: number } | undefined;
    return Number(res?.changes ?? 0);
  }

  /** Where one account's presence row says it is. */
  presenceOf(account: AccountKey): { world: string; updatedAt: number; offline: boolean; charId?: string } | undefined {
    const r = this.db.prepare('SELECT world, updated_at AS updatedAt, offline_since AS offlineSince, char_id AS charId FROM presence WHERE account = ?')
      .get(account) as { world: string; updatedAt: number; offlineSince: number | null; charId: string | null } | undefined;
    return r ? { world: r.world, updatedAt: r.updatedAt, offline: r.offlineSince !== null, ...(r.charId !== null ? { charId: r.charId } : {}) } : undefined;
  }

  /** Everyone online across every world, fresher than `ttlMs`. */
  presentEverywhere(now: number, ttlMs: number): PresenceRow[] {
    const rows = this.db.prepare(
      'SELECT account, world, name, cell_key AS cellKey, is_bot AS isBot, mode FROM presence'
      + ' WHERE offline_since IS NULL AND updated_at >= ?',
    ).all(now - ttlMs) as { account: string; world: string; name: string; cellKey: string | null; isBot: number; mode: string | null }[];
    return rows.map((r) => ({
      account: r.account, world: r.world, name: r.name,
      cellKey: r.cellKey ?? undefined, isBot: r.isBot === 1, mode: r.mode ?? undefined,
    }));
  }

  friendsOf(account: AccountKey): FriendRow[] {
    const rows = this.db
      .prepare('SELECT a, b, since FROM friend WHERE a = ? OR b = ? ORDER BY since')
      .all(account, account) as { a: string; b: string; since: number }[];
    return rows.map((r) => ({ account: r.a === account ? r.b : r.a, since: r.since }));
  }

  addFriend(x: AccountKey, y: AccountKey, now: number): void {
    if (x === y) return; // self-friendship is meaningless and would violate CHECK(a < b)
    const [a, b] = SocialStore.pair(x, y);
    this.write('INSERT OR IGNORE INTO friend (a, b, since) VALUES (?, ?, ?)').run(a, b, now);
  }

  removeFriend(x: AccountKey, y: AccountKey): void {
    const [a, b] = SocialStore.pair(x, y);
    this.write('DELETE FROM friend WHERE a = ? AND b = ?').run(a, b);
  }

  // ------------------------------------------------------------------- blocks

  // Directional by nature: A blocking B is not B blocking A.
  addBlock(blocker: AccountKey, blocked: AccountKey, now: number): void {
    if (blocker === blocked) return;
    this.write('INSERT OR IGNORE INTO block (blocker, blocked, since) VALUES (?, ?, ?)')
      .run(blocker, blocked, now);
  }

  removeBlock(blocker: AccountKey, blocked: AccountKey): void {
    this.write('DELETE FROM block WHERE blocker = ? AND blocked = ?').run(blocker, blocked);
  }

  // EITHER direction counts. A block must suppress interaction both ways, or the blocked
  // party still sees presence and can still be invited by the person who blocked them —
  // and can trivially re-establish contact.
  blockedEitherWay(x: AccountKey, y: AccountKey): boolean {
    this.keptFresh();
    let others = this.blockedPairs.get(x);
    if (!others) {
      const rows = this.read('SELECT blocker, blocked FROM block WHERE blocker = ? OR blocked = ?').all(x, x) as { blocker: string; blocked: string }[];
      this.blockedPairs.set(x, (others = new Set(rows.map((r) => (r.blocker === x ? r.blocked : r.blocker)))));
    }
    return others.has(y);
  }

  blockedBy(blocker: AccountKey): AccountKey[] {
    return (this.db.prepare('SELECT blocked FROM block WHERE blocker = ?').all(blocker) as { blocked: string }[])
      .map((r) => r.blocked);
  }

  // ----------------------------------------------------------------- requests

  addRequest(from: AccountKey, to: AccountKey, now: number, ttlMs: number): void {
    this
      .write('INSERT OR REPLACE INTO friend_request (fromAcct, toAcct, sent, expires) VALUES (?, ?, ?, ?)')
      .run(from, to, now, now + ttlMs);
  }

  // Expiry is enforced on READ as well as by the sweep: a request that outlived its TTL
  // must not be acceptable just because the sweep has not run yet.
  hasRequest(from: AccountKey, to: AccountKey, now: number): boolean {
    return this.db
      .prepare('SELECT 1 FROM friend_request WHERE fromAcct = ? AND toAcct = ? AND expires > ?')
      .get(from, to, now) !== undefined;
  }

  removeRequest(from: AccountKey, to: AccountKey): void {
    this.write('DELETE FROM friend_request WHERE fromAcct = ? AND toAcct = ?').run(from, to);
  }

  pendingFor(to: AccountKey, now: number): AccountKey[] {
    return (this.db
      .prepare('SELECT fromAcct FROM friend_request WHERE toAcct = ? AND expires > ? ORDER BY sent')
      .all(to, now) as { fromAcct: string }[]).map((r) => r.fromAcct);
  }

  /** Every account this one has an outstanding request TO. One query instead of one per
   *  candidate — see Social.relationsFor. */
  sentTo(from: AccountKey, now: number): AccountKey[] {
    return (this.db
      .prepare('SELECT toAcct FROM friend_request WHERE fromAcct = ? AND expires > ?')
      .all(from, now) as { toAcct: string }[]).map((r) => r.toAcct);
  }

  // Outstanding requests SENT by an account, used to cap them — without a cap this is a
  // spam channel that costs the sender nothing.
  outstandingFrom(from: AccountKey, now: number): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM friend_request WHERE fromAcct = ? AND expires > ?')
      .get(from, now) as { n: number };
    return row.n;
  }

  // ------------------------------------------------------------------ invites
  // Same contract as requests above, including expiry-on-read.

  addInvite(from: AccountKey, to: AccountKey, kind: string, now: number, ttlMs: number): void {
    this
      .write('INSERT OR REPLACE INTO invite (fromAcct, toAcct, kind, sent, expires) VALUES (?, ?, ?, ?, ?)')
      .run(from, to, kind, now, now + ttlMs);
  }

  invitesFor(to: AccountKey, now: number): { from: AccountKey; kind: string }[] {
    return (this.db
      .prepare('SELECT fromAcct, kind FROM invite WHERE toAcct = ? AND expires > ? ORDER BY sent')
      .all(to, now) as { fromAcct: string; kind: string }[])
      .map((r) => ({ from: r.fromAcct, kind: r.kind }));
  }

  hasInvite(from: AccountKey, to: AccountKey, now: number): boolean {
    return this.db
      .prepare('SELECT 1 FROM invite WHERE fromAcct = ? AND toAcct = ? AND expires > ?')
      .get(from, to, now) !== undefined;
  }

  removeInvite(from: AccountKey, to: AccountKey): void {
    this.write('DELETE FROM invite WHERE fromAcct = ? AND toAcct = ?').run(from, to);
  }

  // ------------------------------------------------------------ presence mode

  getPresenceMode(account: AccountKey): string | undefined {
    const row = this.db.prepare('SELECT mode FROM presence_pref WHERE account = ?').get(account) as
      { mode: string } | undefined;
    return row?.mode;
  }

  setPresenceMode(account: AccountKey, mode: string): void {
    this.write('INSERT OR REPLACE INTO presence_pref (account, mode) VALUES (?, ?)').run(account, mode);
  }

  // ------------------------------------------------------------ availability

  getAvailability(account: AccountKey): string | undefined {
    const row = this.db.prepare('SELECT state FROM availability_pref WHERE account = ?').get(account) as
      { state: string } | undefined;
    return row?.state;
  }

  setAvailability(account: AccountKey, state: string): void {
    this.write('INSERT OR REPLACE INTO availability_pref (account, state) VALUES (?, ?)').run(account, state);
  }

  // -------------------------------------------------------------------- mentors

  getMentor(account: AccountKey): string | undefined {
    const row = this.db.prepare('SELECT state FROM mentor WHERE account = ?').get(account) as
      { state: string } | undefined;
    return row?.state;
  }

  setMentor(account: AccountKey, state: 'on' | 'off' | 'revoked'): void {
    this.write('INSERT OR REPLACE INTO mentor (account, state) VALUES (?, ?)').run(account, state);
  }

  // ------------------------------------------------------------------- parties (OT3-106)

  partyOf(account: AccountKey): PartyRow | undefined {
    if (this.closed) return this.partyOfUncached(account);
    this.keptFresh();
    let r = this.parties.get(account);
    if (r === undefined) {
      r = this.partyOfUncached(account) ?? null;
      this.parties.set(account, r);
    }
    // A copy: callers may sort or splice the member list.
    return r === null ? undefined : { ...r, members: [...r.members] };
  }

  private partyOfUncached(account: AccountKey): PartyRow | undefined {
    const row = this.read(
      'SELECT p.id AS id, p.leader AS leader, p.anchor AS anchor FROM party_member m JOIN party p ON p.id = m.party WHERE m.account = ?',
    ).get(account) as { id: number; leader: string; anchor: string | null } | undefined;
    if (!row) return undefined;
    const members = (this.read('SELECT account FROM party_member WHERE party = ? ORDER BY joined, rowid')
      .all(row.id) as { account: string }[]).map((r) => r.account);
    return { id: row.id, leader: row.leader, members, ...(row.anchor !== null ? { anchor: row.anchor } : {}) };
  }

  /** The synced phase anchor (undefined = the leader). */
  setPartyAnchor(party: number, anchor: AccountKey | undefined): void {
    this.write('UPDATE party SET anchor = ? WHERE id = ?').run(anchor ?? null, party);
  }

  setLfg(account: AccountKey, on: boolean, now: number): void {
    if (on) this.write('INSERT OR REPLACE INTO party_lfg (account, since) VALUES (?, ?)').run(account, now);
    else this.write('DELETE FROM party_lfg WHERE account = ?').run(account);
  }

  isLfg(account: AccountKey): boolean {
    return this.db.prepare('SELECT 1 FROM party_lfg WHERE account = ?').get(account) !== undefined;
  }

  createParty(leader: AccountKey, now: number): number {
    const r = this.write('INSERT INTO party (leader) VALUES (?)').run(leader) as { lastInsertRowid?: number | bigint } | undefined;
    const id = Number(r?.lastInsertRowid ?? 0);
    this.addPartyMember(id, leader, now);
    return id;
  }

  addPartyMember(party: number, account: AccountKey, now: number): void {
    this.write('INSERT OR REPLACE INTO party_member (account, party, joined) VALUES (?, ?, ?)')
      .run(account, party, now);
  }

  removePartyMember(account: AccountKey): void {
    this.write('DELETE FROM party_member WHERE account = ?').run(account);
  }

  setPartyLeader(party: number, leader: AccountKey): void {
    this.write('UPDATE party SET leader = ? WHERE id = ?').run(leader, party);
  }

  disbandParty(party: number): void {
    this.write('DELETE FROM party_member WHERE party = ?').run(party);
    this.write('DELETE FROM party WHERE id = ?').run(party);
  }

  addPartyInvite(from: AccountKey, to: AccountKey, now: number, ttlMs: number): void {
    this.write('INSERT OR REPLACE INTO party_invite (fromAcct, toAcct, sent, expires) VALUES (?, ?, ?, ?)')
      .run(from, to, now, now + ttlMs);
  }

  partyInvitesFor(to: AccountKey, now: number): AccountKey[] {
    return (this.db
      .prepare('SELECT fromAcct FROM party_invite WHERE toAcct = ? AND expires > ? ORDER BY sent')
      .all(to, now) as { fromAcct: string }[]).map((r) => r.fromAcct);
  }

  hasPartyInvite(from: AccountKey, to: AccountKey, now: number): boolean {
    return this.db
      .prepare('SELECT 1 FROM party_invite WHERE fromAcct = ? AND toAcct = ? AND expires > ?')
      .get(from, to, now) !== undefined;
  }

  removePartyInvite(from: AccountKey, to: AccountKey): void {
    this.write('DELETE FROM party_invite WHERE fromAcct = ? AND toAcct = ?').run(from, to);
  }

  // ------------------------------------------------------------- fellowships (OT3-650)

  fellowshipOf(account: AccountKey): FellowshipRow | undefined {
    const row = this.read(
      'SELECT f.id AS id, f.name AS name, f.leader AS leader FROM fellowship_member m JOIN fellowship f ON f.id = m.fellowship WHERE m.account = ?',
    ).get(account) as { id: number; name: string; leader: string } | undefined;
    if (!row) return undefined;
    return { id: row.id, name: row.name, leader: row.leader, members: this.fellowshipMembers(row.id) };
  }

  fellowshipById(id: number): FellowshipRow | undefined {
    const row = this.read('SELECT id, name, leader FROM fellowship WHERE id = ?').get(id) as
      { id: number; name: string; leader: string } | undefined;
    return row ? { id: row.id, name: row.name, leader: row.leader, members: this.fellowshipMembers(row.id) } : undefined;
  }

  /** Join order (the next leader is the longest-standing member). */
  fellowshipMembers(id: number): AccountKey[] {
    return (this.read('SELECT account FROM fellowship_member WHERE fellowship = ? ORDER BY joined, rowid')
      .all(id) as { account: string }[]).map((r) => r.account);
  }

  fellowshipNameTaken(name: string): boolean {
    return this.read('SELECT 1 FROM fellowship WHERE name = ?').get(name) !== undefined;
  }

  /** The new fellowship's id, or 0 when the name is taken (another process won the race). */
  createFellowship(name: string, leader: AccountKey, now: number): number {
    if (this.closed) return 0;
    try {
      const r = this.write('INSERT INTO fellowship (name, leader, created) VALUES (?, ?, ?)')
        .run(name, leader, now) as { lastInsertRowid?: number | bigint } | undefined;
      const id = Number(r?.lastInsertRowid ?? 0);
      if (id > 0) this.addFellowshipMember(id, leader, now);
      return id;
    } catch (err) {
      if (String(err).includes('UNIQUE')) return 0;
      throw err;
    }
  }

  addFellowshipMember(id: number, account: AccountKey, now: number): void {
    this.write('INSERT OR REPLACE INTO fellowship_member (account, fellowship, joined) VALUES (?, ?, ?)')
      .run(account, id, now);
  }

  removeFellowshipMember(account: AccountKey): void {
    this.write('DELETE FROM fellowship_member WHERE account = ?').run(account);
  }

  setFellowshipLeader(id: number, leader: AccountKey): void {
    this.write('UPDATE fellowship SET leader = ? WHERE id = ?').run(leader, id);
  }

  /** Members, pending invites and the channel's scrollback go with it. */
  disbandFellowship(id: number): void {
    this.write('DELETE FROM fellowship_member WHERE fellowship = ?').run(id);
    this.write('DELETE FROM fellowship_invite WHERE fellowship = ?').run(id);
    this.write('DELETE FROM chat_history WHERE scope = ?').run(fellowshipScope(id));
    this.write('DELETE FROM fellowship WHERE id = ?').run(id);
  }

  addFellowshipInvite(id: number, from: AccountKey, to: AccountKey, now: number, ttlMs: number): void {
    this.write('INSERT OR REPLACE INTO fellowship_invite (fellowship, toAcct, fromAcct, sent, expires) VALUES (?, ?, ?, ?, ?)')
      .run(id, to, from, now, now + ttlMs);
  }

  fellowshipInvitesFor(to: AccountKey, now: number): { id: number; name: string; from: AccountKey }[] {
    return (this.read(
      `SELECT i.fellowship AS id, f.name AS name, i.fromAcct AS fromAcct FROM fellowship_invite i
         JOIN fellowship f ON f.id = i.fellowship WHERE i.toAcct = ? AND i.expires > ? ORDER BY i.sent`,
    ).all(to, now) as { id: number; name: string; fromAcct: string }[]).map((r) => ({ id: r.id, name: r.name, from: r.fromAcct }));
  }

  fellowshipInvitesFrom(id: number, now: number): AccountKey[] {
    return (this.read('SELECT toAcct FROM fellowship_invite WHERE fellowship = ? AND expires > ? ORDER BY sent')
      .all(id, now) as { toAcct: string }[]).map((r) => r.toAcct);
  }

  removeFellowshipInvite(id: number, to: AccountKey): void {
    this.write('DELETE FROM fellowship_invite WHERE fellowship = ? AND toAcct = ?').run(id, to);
  }

  // --------------------------------------------------------------------- mutes

  static readonly SERVER_MUTER = '@server';

  // A repeat mute keeps `since` but takes the new expiry and reason: a moderator extending
  // or making permanent a timed mute means the latest call.
  addMute(muter: AccountKey, muted: AccountKey, now: number, until?: number, reason?: string): void {
    if (muter === muted) return;
    this.write(`INSERT INTO mute (muter, muted, since, until, reason) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (muter, muted) DO UPDATE SET until = excluded.until, reason = excluded.reason`)
      .run(muter, muted, now, until ?? null, reason ?? null);
  }

  removeMute(muter: AccountKey, muted: AccountKey): void {
    this.write('DELETE FROM mute WHERE muter = ? AND muted = ?').run(muter, muted);
  }

  // True when `listener` should not hear/see `speaker`: either they muted them, or a
  // moderator muted the speaker for everyone.
  // OT3-185: an expired timed mute stops counting here, the moment it expires; the sweep
  // only tidies the row away.
  isMuted(listener: AccountKey, speaker: AccountKey, now = Date.now()): boolean {
    this.keptFresh();
    let by = this.mutesAgainst.get(speaker);
    if (!by) {
      const rows = this.read('SELECT muter, until FROM mute WHERE muted = ?').all(speaker) as { muter: string; until: number | null }[];
      this.mutesAgainst.set(speaker, (by = new Map(rows.map((r) => [r.muter, r.until]))));
    }
    const stands = (muter: AccountKey): boolean => { const until = by.get(muter); return until === null || (until !== undefined && until > now); };
    return stands(listener) || stands(SocialStore.SERVER_MUTER);
  }

  mutesOf(muter: AccountKey): AccountKey[] {
    return (this.db.prepare('SELECT muted FROM mute WHERE muter = ? ORDER BY since').all(muter) as
      { muted: string }[]).map((r) => r.muted);
  }

  sweepExpired(now: number): number {
    const count = (t: string): number =>
      (this.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    const before = count('friend_request') + count('invite');
    this.write('DELETE FROM friend_request WHERE expires <= ?').run(now);
    // Invites expire on the same sweep. Left out, a dead invite sits in the mailbox and is
    // re-delivered on every join — expiry-on-read hides it, but it never goes away.
    this.write('DELETE FROM invite WHERE expires <= ?').run(now);
    this.write('DELETE FROM party_invite WHERE expires <= ?').run(now);
    this.write('DELETE FROM fellowship_invite WHERE expires <= ?').run(now); // OT3-650
    this.write('DELETE FROM mute WHERE until IS NOT NULL AND until <= ?').run(now); // OT3-185
    return before - (count('friend_request') + count('invite'));
  }
}
