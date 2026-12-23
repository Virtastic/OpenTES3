// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 703: WHO WAITS FOR AN NPC TO ARRIVE. A client-run script orders an NPC to walk
// (ScriptOrder `ai`) and polls GetAiPackageDone. The holder's engine says "done" once, to the clients
// that see the cell then (backlog 221). A character who was away at that moment (a reload, a lost
// connection, a step outside) came back with the script still asking and nothing left to answer it.
// So the server remembers, per actor (and phase copy), which characters' orders are out and whether the
// walk is over; the word is said when such a character is given the cell, until their next order to that
// actor. In memory only: the walks belong to the peer's run, like a script pose.
// Finding 1475: AN ARRIVAL BELONGS TO ONE ORDER, and is told once to a page (a login). Told again with every
// cell message it met the script's next order on its way here, and the next leg was over before it began.
// A script's locals are filed every few seconds, so a reload can put it back before an answer it already had:
// a new login is told again, and so is one whose order is dropped here as a repeat (`repeated`).
import type { ObjRef } from '../proto/ref';

interface Wait { ref: ObjRef; vphase: string | undefined; doneIn?: string; told?: number }

export class AiWaits {
  static MAX_PER_CHAR = 64;
  static MAX_CHARS = 4096;
  /** charId -> `${refKey}|${vphase}` -> the last order they gave that actor. */
  private readonly byChar = new Map<string, Map<string, Wait>>();

  /** `charId`'s script gave the actor an AI package: whatever it finished before is not this one. */
  ordered(charId: string, ref: ObjRef, vphase: string | undefined): void {
    let m = this.byChar.get(charId);
    if (m) this.byChar.delete(charId); // re-inserted: the longest silent character goes first
    else if (this.byChar.size >= AiWaits.MAX_CHARS) this.byChar.delete(this.byChar.keys().next().value!);
    this.byChar.set(charId, (m ??= new Map()));
    const k = `${ref.key}|${vphase ?? ''}`;
    // Finding 1475: a script has one walk of an actor out. The last one, by a copy that is gone, was filed under the actor
    // itself (`lost`) and went on saying "arrived" while the new copy was on its way.
    for (const old of m.keys()) if (old.startsWith(`${ref.key}|`)) m.delete(old);
    if (m.size >= AiWaits.MAX_PER_CHAR) m.delete(m.keys().next().value!);
    m.set(k, { ref, vphase });
  }

  /** The holder says the actor's package is done, in this cell. */
  finished(refKey: string, vphase: string | undefined, cellKey: string): void {
    const k = `${refKey}|${vphase ?? ''}`;
    for (const m of this.byChar.values()) { const w = m.get(k); if (w) w.doneIn = cellKey; }
  }

  /** `charId`'s order was dropped as a repeat (their own after a reload, or a friend's to the copy they share): they wait for
   *  that walk as well. True = it is over already: say so, for the order has cleared what their page had heard. */
  repeated(charId: string, ref: ObjRef, vphase: string | undefined): boolean {
    const k = `${ref.key}|${vphase ?? ''}`, mine = this.byChar.get(charId)?.get(k);
    if (mine) return mine.doneIn !== undefined;
    for (const [other, m] of this.byChar) {
      const w = other === charId ? undefined : m.get(k);
      if (!w) continue;
      this.ordered(charId, ref, vphase);
      const now = this.byChar.get(charId)!.get(k)!;
      if (w.doneIn !== undefined) now.doneIn = w.doneIn;
      return w.doneIn !== undefined;
    }
    return false;
  }

  /** `playerId` (this login of `charId`) has just been told that the actor arrived. */
  toldNow(charId: string, playerId: number, refKey: string, vphase: string | undefined): void {
    const w = this.byChar.get(charId)?.get(`${refKey}|${vphase ?? ''}`);
    if (w?.doneIn !== undefined) w.told = playerId;
  }

  /** Finding 1360: the copy of the actor in `phase` is filed under `to` now: whoever waits for it waits for that one. */
  rekeyed(refKey: string, phase: string, to: string): void {
    for (const m of this.byChar.values()) {
      const w = m.get(`${refKey}|${phase}`);
      if (!w) continue;
      m.delete(`${refKey}|${phase}`);
      w.vphase = to;
      m.set(`${refKey}|${to}`, w);
    }
  }

  /** Finding 1360: the copy of the actor in `phase` is no more: it will not arrive anywhere. Told so, the script goes on
   *  with its next order; it waited for good. Returns the characters who were waiting. */
  lost(refKey: string, phase: string, cellKey: string): string[] {
    const out: string[] = [];
    for (const [charId, m] of this.byChar) {
      const w = m.get(`${refKey}|${phase}`);
      if (!w) continue;
      m.delete(`${refKey}|${phase}`);
      w.vphase = undefined;
      if (w.doneIn === undefined) out.push(charId);
      w.doneIn = cellKey;
      m.set(`${refKey}|`, w);
    }
    return out;
  }

  /** Finding 1400: `charId` waits for the shared one, which is not going anywhere for them: as good as arrived. */
  arrivedFor(charId: string, refKey: string, cellKey: string): void {
    const w = this.byChar.get(charId)?.get(`${refKey}|`);
    if (w) w.doneIn = cellKey;
  }

  /** The actors in `cellKey` that finished what `charId` ordered and of which this login has not heard. `phase`: their phase of the cell. */
  *arrived(charId: string, cellKey: string, phase: string, playerId: number): Generator<ObjRef> {
    for (const w of this.byChar.get(charId)?.values() ?? []) {
      if (w.doneIn !== cellKey || w.told === playerId || (w.vphase !== undefined && w.vphase !== phase)) continue;
      w.told = playerId;
      yield w.ref;
    }
  }

  /** The actor died: nobody waits for it any more. */
  forgetActor(refKey: string): void {
    for (const m of this.byChar.values()) for (const k of m.keys()) if (k.startsWith(`${refKey}|`)) m.delete(k);
  }
}
