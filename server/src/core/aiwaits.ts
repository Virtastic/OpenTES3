// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 703: WHO WAITS FOR AN NPC TO ARRIVE. A client-run script orders an NPC to walk
// (ScriptOrder `ai`) and polls GetAiPackageDone. The holder's engine says "done" once, to the clients
// that see the cell then (backlog 221). A character who was away at that moment (a reload, a lost
// connection, a step outside) came back with the script still asking and nothing left to answer it.
// So the server remembers, per actor (and phase copy), which characters' orders are out and whether the
// walk is over; the word is said again each time such a character is given the cell, until their next
// order to that actor. Again and not once: a script's locals are filed every few seconds, so a reload
// can put it back before the answer it already had. The client's flag is sticky, so saying it twice
// changes nothing. In memory only: the walks belong to the peer's run, like a script pose.
import type { ObjRef } from '../proto/ref';

interface Wait { ref: ObjRef; vphase: string | undefined; doneIn?: string }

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
    m.delete(k);
    if (m.size >= AiWaits.MAX_PER_CHAR) m.delete(m.keys().next().value!);
    m.set(k, { ref, vphase });
  }

  /** The holder says the actor's package is done, in this cell. */
  finished(refKey: string, vphase: string | undefined, cellKey: string): void {
    const k = `${refKey}|${vphase ?? ''}`;
    for (const m of this.byChar.values()) { const w = m.get(k); if (w) w.doneIn = cellKey; }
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

  /** The actors in `cellKey` that finished what `charId` ordered. `phase`: their phase of the cell. */
  *arrived(charId: string, cellKey: string, phase: string): Generator<ObjRef> {
    for (const w of this.byChar.get(charId)?.values() ?? []) {
      if (w.doneIn === cellKey && (w.vphase === undefined || w.vphase === phase)) yield w.ref;
    }
  }

  /** The actor died: nobody waits for it any more. */
  forgetActor(refKey: string): void {
    for (const m of this.byChar.values()) for (const k of m.keys()) if (k.startsWith(`${refKey}|`)) m.delete(k);
  }
}
