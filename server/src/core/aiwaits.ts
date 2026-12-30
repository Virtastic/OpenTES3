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
// a new login is told again, and so is one whose order is dropped here as a repeat (`repeated`): judged by what the
// body itself was last told (`walks`), never by an answer to another order. And so is whoever left the cell soon after
// (`left`): the word may have met a page that was already through the door, which keeps it for a minute only.
import type { ObjRef } from '../proto/ref';
import { argSig, type OrderInput } from './scriptorders';

/** Finding 2001: a walk as it was ordered, and the simulator (its session) that was told of it. */
export interface Walk { o: OrderInput; holder: number; tries?: number }
/** `sig`: the order they wait for; none: a walk that waits for a copy (walkqueue.ts), or a page's own claim (then `walk` is here). */
interface Wait { ref: ObjRef; vphase: string | undefined; sig?: string; doneIn?: string; pkg?: number; told?: number; toldAt?: number; walk?: Walk }

export class AiWaits {
  static MAX_PER_CHAR = 64;
  static MAX_CHARS = 4096;
  static MAX_WALKS = 4096;
  /** As long as a page keeps the word for an actor it does not have yet (actors.lua DONE_WAIT_S). */
  static TOLD_SURE_MS = 60_000;
  /** charId -> `${refKey}|${vphase}` -> the last order they gave that actor. */
  private readonly byChar = new Map<string, Map<string, Wait>>();
  /** `${refKey}|${vphase}` -> the last order that body was given, by whomever, where it carried it out, and the orders before. */
  private readonly walks = new Map<string, { sig: string; at: number; doneIn?: string; before: string[]; walk?: Walk }>();

  /** `charId`'s script gave the actor an AI package: whatever it finished before is not this one. */
  ordered(charId: string, ref: ObjRef, vphase: string | undefined, sig?: string, walk?: Walk): void {
    this.wait(charId, { ref, vphase, ...(sig !== undefined ? { sig } : walk ? { walk } : {}) });
    if (sig === undefined) return;
    const k = `${ref.key}|${vphase ?? ''}`;
    const last = this.walks.get(k);
    this.walks.delete(k);
    if (this.walks.size >= AiWaits.MAX_WALKS) this.walks.delete(this.walks.keys().next().value!);
    this.walks.set(k, { sig, at: Date.now(), before: last ? [last.sig, ...last.before].filter((x) => x !== sig).slice(0, 8) : [], ...(walk ? { walk } : {}) });
  }

  /** So often a walk is offered to the simulator that does not take it (the copy is gone, somebody talks to it). */
  static MAX_TRIES = 5;
  /** Finding 2001: the walks `charId` waits for whose simulator is gone (`alive` says whether a session is). */
  adrift(charId: string, alive: (session: number) => boolean): Walk[] {
    const out: Walk[] = [];
    for (const [k, w] of this.byChar.get(charId) ?? []) {
      const body = this.walks.get(k), walk = w.walk ?? (body && body.sig === w.sig ? body.walk : undefined);
      if (walk && w.doneIn === undefined && !alive(walk.holder) && (walk.tries ?? 0) < AiWaits.MAX_TRIES) out.push(walk);
    }
    return out;
  }

  /** Finding 2461: where the walk leads that this body is on (none: it has arrived, or was told nothing). */
  leadsTo(refKey: string, vphase: string): readonly [number, number, number] | undefined {
    const w = this.walks.get(`${refKey}|${vphase}`), a = w && w.doneIn === undefined && w.walk ? w.walk.o.args : undefined;
    return a && [a.x, a.y, a.z].every((n) => typeof n === 'number') ? [a.x as number, a.y as number, a.z as number] : undefined;
  }

  /** ... and the cell its order names from now on, should a new simulator have to be told of it. */
  crossed(refKey: string, vphase: string, cellKey: string): void {
    const k = `${refKey}|${vphase}`;
    for (const w of [this.walks.get(k), ...[...this.byChar.values()].map((m) => m.get(k))]) if (w?.walk) w.walk = { ...w.walk, o: { ...w.walk.o, cellKey } };
  }

  private wait(charId: string, w: Wait): void {
    const { ref, vphase } = w;
    let m = this.byChar.get(charId);
    if (m) this.byChar.delete(charId); // re-inserted: the longest silent character goes first
    else if (this.byChar.size >= AiWaits.MAX_CHARS) this.byChar.delete(this.byChar.keys().next().value!);
    this.byChar.set(charId, (m ??= new Map()));
    const k = `${ref.key}|${vphase ?? ''}`;
    // Finding 1475: a script has one walk of an actor out. The last one, by a copy that is gone, was filed under the actor
    // itself (`lost`) and went on saying "arrived" while the new copy was on its way.
    for (const old of m.keys()) if (old.startsWith(`${ref.key}|`)) m.delete(old);
    if (m.size >= AiWaits.MAX_PER_CHAR) m.delete(m.keys().next().value!);
    m.set(k, w);
  }

  /** For the log (OT3-3047): the order `charId` waits for, and the last one the body was given, how long ago, and whether it is over. */
  about(charId: string | undefined, refKey: string, vphase: string | undefined): Record<string, string | number | boolean | null> {
    const k = `${refKey}|${vphase ?? ''}`, w = charId === undefined ? undefined : this.byChar.get(charId)?.get(k), body = this.walks.get(k);
    return { ...(charId === undefined ? {} : { waits: w === undefined ? null : w.sig ?? 'unnamed', waitsDone: w?.doneIn !== undefined }),
      order: body?.sig ?? null, orderDone: body?.doneIn !== undefined, orderAgeMs: body ? Date.now() - body.at : null };
  }

  /** The holder says the actor's package is done, in this cell. `pkg` (finding 1064): which one, when it says so. */
  finished(refKey: string, vphase: string | undefined, cellKey: string, pkg?: number): void {
    const k = `${refKey}|${vphase ?? ''}`;
    for (const m of this.byChar.values()) { const w = m.get(k); if (w) { w.doneIn = cellKey; if (pkg !== undefined) w.pkg = pkg; } }
    const walk = this.walks.get(k);
    if (walk) walk.doneIn = cellKey;
  }

  /** `charId`'s order was dropped as a repeat (their own after a reload, or a friend's to the copy they share): they wait for
   *  that walk as well. True = it is over already: say so, for the order has cleared what their page had heard. */
  repeated(charId: string, ref: ObjRef, vphase: string | undefined, sig: string, cellKey: string): boolean {
    const k = `${ref.key}|${vphase ?? ''}`, mine = this.byChar.get(charId)?.get(k), walk = this.walks.get(k);
    // Finding 2526: a page's own claim names its walk too. Taken for any order, its arrival was the answer to the next one.
    const asked = mine && (mine.sig ?? (mine.walk && argSig(mine.walk.o.args)));
    if (mine && (asked === undefined || asked === sig)) return mine.doneIn !== undefined;
    // On its way with this order, or not sent off yet (deferred: somebody talks to it): they wait. Sent on since (they run
    // behind): that walk is over for them as well.
    const doneIn = walk?.sig === sig ? walk.doneIn : walk?.before.includes(sig) ? cellKey : undefined;
    this.wait(charId, { ref, vphase, sig, ...(doneIn !== undefined ? { doneIn } : {}) });
    return doneIn !== undefined;
  }

  /** OT3-3435: `charId`'s script asked for this walk and nobody was sent: it waits for this one all the same. By the one before it, which was
   *  over, a new login heard "done", and "over" ten seconds later as well. */
  joins(charId: string, ref: ObjRef, vphase: string | undefined, sig: string): void { this.wait(charId, { ref, vphase, sig }); }

  /** `playerId` (this login of `charId`) has just been told that the actor arrived. */
  toldNow(charId: string, playerId: number, refKey: string, vphase: string | undefined): void {
    const w = this.byChar.get(charId)?.get(`${refKey}|${vphase ?? ''}`);
    if (w?.doneIn !== undefined) { w.told = playerId; w.toldAt = Date.now(); }
  }

  /** `charId` is somewhere else now and `sees` these cells: what they were told a moment ago of a cell they have left is told again at their return. */
  left(charId: string, sees: (cellKey: string) => boolean, now = Date.now()): void {
    for (const w of this.byChar.get(charId)?.values() ?? []) {
      if (w.told !== undefined && w.doneIn !== undefined && now - (w.toldAt ?? 0) <= AiWaits.TOLD_SURE_MS && !sees(w.doneIn)) delete w.told;
    }
  }

  /** Finding 1360: the copy of the actor in `phase` is filed under `to` now: whoever waits for it waits for that one. */
  rekeyed(refKey: string, phase: string, to: string): void {
    const walk = this.walks.get(`${refKey}|${phase}`);
    if (walk) { this.walks.delete(`${refKey}|${phase}`); this.walks.set(`${refKey}|${to}`, walk); }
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
    this.walks.delete(`${refKey}|${phase}`);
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

  /** Finding 2461: the body `chars` waited for goes on in `phase`, which is not their world: one of their own stands at the end of the way.
   *  Returns those who had not heard yet that it is there. */
  parted(refKey: string, phase: string, chars: ReadonlySet<string>, cellKey: string): string[] {
    const out: string[] = [], k = `${refKey}|${phase}`;
    for (const charId of chars) {
      const m = this.byChar.get(charId), w = m?.get(k);
      if (!m || !w) continue;
      m.delete(k);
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
      w.told = playerId; w.toldAt = Date.now();
      yield w.ref;
    }
  }

  /** Finding 1064: the package that was done, for whoever is told of it later. */
  packageOf(charId: string, refKey: string): number | undefined {
    for (const [k, w] of this.byChar.get(charId) ?? []) if (k.startsWith(`${refKey}|`)) return w.pkg;
    return undefined;
  }

  /** Finding 1476: the walk of this actor that `charId` waits for; undefined = this process has never heard of one. */
  stateOf(charId: string, refKey: string): 'out' | 'done' | undefined {
    for (const [k, w] of this.byChar.get(charId) ?? []) if (k.startsWith(`${refKey}|`)) return w.doneIn !== undefined ? 'done' : 'out';
    return undefined;
  }

  /** The copy (phase) of this actor that `charId` waits for, for the log. */
  waitOf(charId: string, refKey: string): string | undefined {
    for (const [k, w] of this.byChar.get(charId) ?? []) if (k.startsWith(`${refKey}|`)) return w.vphase;
    return undefined;
  }

  /** Finding 1476: it was over before this process began. `sig`: that walk, and no other (finding 2526). */
  overBefore(charId: string, ref: ObjRef, cellKey: string, sig: string): void { this.wait(charId, { ref, vphase: undefined, sig, doneIn: cellKey }); }

  /** The actor died: nobody waits for it any more. */
  forgetActor(refKey: string): void {
    for (const m of this.byChar.values()) for (const k of m.keys()) if (k.startsWith(`${refKey}|`)) m.delete(k);
    for (const k of this.walks.keys()) if (k.startsWith(`${refKey}|`)) this.walks.delete(k);
  }
}
