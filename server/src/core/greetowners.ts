// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-715: A FORCED GREETING FROM A FOUGHT ACTOR IS ITS FIGHTERS'.
//
// A local script that greets on a beaten actor (Tribunal's dandrasScript: `GetHealth <= 50` ->
// deathbed 1 -> ForceGreeting, whose greeting writes Journal TR_DBHunt 100; karrodScript's
// KarrodBeaten yield; the vanilla yield/brawl scripts) is CLIENT-class (it reads the player):
// every client in the cell runs its own copy against its puppet of the actor, and the puppet's
// health is the peer's, the same on every screen. A bystander's copy therefore saw the actor
// beaten by someone else, opened the greeting on the bystander's screen and ran its results:
// the journal stage, the INFO's script. The lock that arrives after (quests.lua onDialogueForced)
// can close the window, never undo what the greeting already ran.
//
// So the window must not open at all. The peer knows who lands blows on the actors it simulates
// (actors.lua noteHitBy: avatars, their summons and followers) and reports each player once a
// minute per scripted actor (ActorFought); relayed spells count too (combat.ts actorHit). The
// server keeps, per actor, the CHARACTERS who fought it, and tells every client that sees the
// cell whether it is one of them (ForcedGreeting {mine}): a client that is not blocks the
// actor's ForceGreeting in its engine (mwscript OpForceGreeting, mp.blockForcedGreeting); a
// fighter's is free. An actor nobody fought is unaffected (the greetings a player's approach
// triggers stay every approaching player's own). A player entering the cell later is told
// with the cell state (replayIn). Remembered for MEMORY_MS after the last blow (a fought death's
// owners are kept as long: killeffects.ts REPLAY_MS): the bystander's engine keeps the beaten
// state in the script's local, and would greet the moment the block lifted. Fighting the actor
// yourself makes you an owner: your own run of the beat greets you.
//
// OT3-3268: AND OVER A RESTART OF THE SERVER. The rows are kept with the cell's document (CellDoc.fought) and read again the
// first time the cell is asked about. A bystander's page that played on through the restart holds the greeting back until it hears
// nothing more of the fight (finding 2003); without the rows it then got the greeting of a fight it had only watched.
import type { CellDoc } from '../persist/cellstore';
import { parseRefKey, type ObjRef } from '../proto/ref';

export interface FoughtRow {
  cellKey: string;
  ref: ObjRef;
  /** OT3-268: the phase whose variant was fought; undefined = the original. */
  vphase?: string;
  /** charId -> when they last landed a blow (ms). */
  owners: Map<string, number>;
  /** OT3-803: the phase key the first fighter saw the actor in (undefined = unknown). */
  phaseKey?: string;
  /** OT3-3268: when it was last written to the cell's document (ms). */
  savedAt?: number;
}
/** The cell documents. `read`: undefined = the cell is not loaded. */
export interface FoughtKeep {
  read(cellKey: string): NonNullable<CellDoc['fought']> | undefined;
  write(cellKey: string, rows: NonNullable<CellDoc['fought']>): void;
}

export class GreetOwners {
  static MEMORY_MS = 6 * 3600_000;
  static MAX_ROWS = 2048;
  /** Finding 513: at 32 the 33rd fighter pushed out the first, whose greeting was then blocked. */
  static MAX_OWNERS = 1024;
  /** A further blow by somebody already on the row is written this often: what counts is the hours since the last one. */
  static RESAVE_MS = 10 * 60_000;
  private rows = new Map<string, FoughtRow>();
  keep?: FoughtKeep;
  /** The cells whose stored rows are in `rows`: from then on `rows` is right and the document follows it. */
  private readonly known = new Set<string>();

  private recall(cellKey: string, now = Date.now()): void {
    if (this.known.has(cellKey)) return;
    const stored = this.keep?.read(cellKey);
    if (!stored) return;
    this.known.add(cellKey);
    for (const [refKey, list] of Object.entries(stored)) {
      const ref = parseRefKey(refKey);
      if (!ref || !Array.isArray(list)) continue;
      for (const r of list) {
        const owners = new Map(Object.entries(r.by ?? {}).filter(([, at]) => now - at <= GreetOwners.MEMORY_MS).sort((a, b) => a[1] - b[1]));
        const key = GreetOwners.keyOf(cellKey, refKey, r.v), had = this.rows.get(key);
        if (owners.size === 0) continue;
        for (const [c, at] of had?.owners ?? []) { owners.delete(c); owners.set(c, at); }
        this.rows.set(key, { cellKey, ref, ...(r.v !== undefined ? { vphase: r.v } : {}), ...(r.k !== undefined ? { phaseKey: r.k } : {}), ...had, owners });
      }
    }
  }

  /** The cell's document says what the rows say. */
  save(cellKey: string, now = Date.now()): void {
    if (!this.keep) return;
    const out: NonNullable<CellDoc['fought']> = {};
    for (const row of this.rows.values()) {
      if (row.cellKey !== cellKey || row.owners.size === 0) continue;
      row.savedAt = now;
      (out[row.ref.key] ??= []).push({ ...(row.vphase !== undefined ? { v: row.vphase } : {}), ...(row.phaseKey !== undefined ? { k: row.phaseKey } : {}), by: Object.fromEntries(row.owners) });
    }
    this.keep.write(cellKey, out);
  }

  private static keyOf(cellKey: string, refKey: string, vphase?: string): string {
    return `${cellKey}|${refKey}|${vphase ?? ''}`;
  }

  /** `charId` fought the actor. Returns the row and whether its owners changed (a new fighter,
   *  or one whose memory had lapsed): only then are the viewers told. */
  note(cellKey: string, ref: ObjRef, vphase: string | undefined, charId: string, now = Date.now()): { row: FoughtRow; changed: boolean } {
    this.recall(cellKey, now);
    const key = GreetOwners.keyOf(cellKey, ref.key, vphase);
    let row = this.rows.get(key);
    if (row) this.expire(row, now);
    if (!row || row.owners.size === 0) {
      if (row) this.rows.delete(key);
      if (this.rows.size >= GreetOwners.MAX_ROWS) this.prune(now);
      if (this.rows.size >= GreetOwners.MAX_ROWS) this.rows.delete(this.rows.keys().next().value!);
      row = { cellKey, ref, ...(vphase !== undefined ? { vphase } : {}), owners: new Map() };
      this.rows.set(key, row);
    }
    const had = row.owners.has(charId);
    if (!had && row.owners.size >= GreetOwners.MAX_OWNERS) {
      let oldest: string | undefined;
      for (const [c, at] of row.owners) if (oldest === undefined || at < row.owners.get(oldest)!) oldest = c;
      if (oldest !== undefined) row.owners.delete(oldest);
    }
    // Re-inserted, so the map stays oldest-first by last blow.
    row.owners.delete(charId);
    row.owners.set(charId, now);
    this.rows.delete(key);
    this.rows.set(key, row);
    if (!had || now - (row.savedAt ?? 0) > GreetOwners.RESAVE_MS) this.save(cellKey, now);
    return { row, changed: !had };
  }

  /** OT3-803: the fight with this actor is over (its death became its fighters' private fact and the
   *  peer stands the copy up again): forget its rows, so a later phase is no bystander of it. */
  forget(cellKey: string, refKey: string): number {
    this.recall(cellKey);
    let n = 0;
    for (const [key, row] of this.rows) if (row.cellKey === cellKey && row.ref.key === refKey) { this.rows.delete(key); n++; }
    if (n > 0) this.save(cellKey);
    return n;
  }

  /** Finding 775: the fought copy goes on under another key (the quest moved on in the fight), or in another cell. */
  rename(fromCell: string, refKey: string, vphase: string, toCell: string, toPhase: string): void {
    this.recall(fromCell); this.recall(toCell);
    const from = GreetOwners.keyOf(fromCell, refKey, vphase), row = this.rows.get(from);
    if (!row) return;
    this.rows.delete(from);
    const to = GreetOwners.keyOf(toCell, refKey, toPhase), there = this.rows.get(to);
    this.rows.set(to, { ...row, cellKey: toCell, vphase: toPhase, owners: new Map([...(there?.owners ?? []), ...row.owners]) });
    this.save(fromCell);
    if (toCell !== fromCell) this.save(toCell);
  }

  /** Finding 2921: the blows of `who` at the shared actor were the first of a fight with their own copy, `to`. The shared one's row keeps the others. */
  toCopy(cellKey: string, refKey: string, to: string, who: ReadonlySet<string>): boolean {
    this.recall(cellKey);
    const from = GreetOwners.keyOf(cellKey, refKey), row = this.rows.get(from), moved = [...row?.owners ?? []].filter(([c]) => who.has(c));
    if (!row || moved.length === 0) return false;
    for (const [c] of moved) row.owners.delete(c);
    if (row.owners.size === 0) this.rows.delete(from);
    const key = GreetOwners.keyOf(cellKey, refKey, to), there = this.rows.get(key);
    this.rows.set(key, { cellKey, ref: row.ref, vphase: to, ...there, owners: new Map([...(there?.owners ?? []), ...moved]) });
    this.save(cellKey);
    return true;
  }

  all(): IterableIterator<FoughtRow> { return this.rows.values(); }

  /** OT3-815: every row (each phase's variant) on this actor, remembered or lapsed. */
  rowsOf(cellKey: string, refKey: string): FoughtRow[] {
    this.recall(cellKey);
    const out: FoughtRow[] = [];
    for (const row of this.rows.values()) if (row.cellKey === cellKey && row.ref.key === refKey) out.push(row);
    return out;
  }

  /** OT3-902: the characters who landed a blow on the SHARED actor (no fork's copy) in the last
   *  `withinMs`, cell keys compared without case. */
  recentFighters(cellKey: string, refKey: string, withinMs: number, now = Date.now()): string[] {
    this.recall(cellKey, now);
    const out = new Set<string>();
    const ck = cellKey.toLowerCase();
    for (const row of this.rows.values()) {
      if (row.vphase !== undefined || row.ref.key !== refKey || row.cellKey.toLowerCase() !== ck) continue;
      for (const [c, at] of row.owners) if (now - at <= withinMs) out.add(c);
    }
    return [...out];
  }

  /** The rows of `cellKey` with a fighter still remembered. */
  rowsIn(cellKey: string, now = Date.now()): FoughtRow[] {
    this.recall(cellKey, now);
    const out: FoughtRow[] = [];
    for (const [key, row] of this.rows) {
      if (row.cellKey !== cellKey) continue;
      this.expire(row, now);
      if (row.owners.size === 0) this.rows.delete(key);
      else out.push(row);
    }
    return out;
  }

  /** May `charId` be force-greeted by this actor? Yes when nobody fought it, or they did. */
  static mine(row: FoughtRow, charId: string | undefined): boolean {
    return row.owners.size === 0 || (charId !== undefined && row.owners.has(charId));
  }

  get size(): number { return this.rows.size; }

  private expire(row: FoughtRow, now: number): void {
    for (const [c, at] of row.owners) if (now - at > GreetOwners.MEMORY_MS) row.owners.delete(c);
  }

  private prune(now: number): void {
    for (const [key, row] of this.rows) {
      this.expire(row, now);
      if (row.owners.size === 0) this.rows.delete(key);
    }
  }
}
