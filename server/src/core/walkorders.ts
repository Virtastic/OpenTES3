// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1476: A WALK A RESTART OF THE SERVER INTERRUPTS. A quest script on the player's page sends somebody walking
// (AiTravel) and polls GetAiPackageDone. With the server the order was gone, the character's own copy, its place and who waits
// (core/aiwaits.ts). The person stood still and the script waited for good. (The simulator alone: finding 2001, unheard.ts.)
//
// THE ORDER IS WHAT IS KEPT, in the character's record (PlayerDoc.walkOrders), with where the copy stood. A walk this process has
// not heard of is put once with what no simulator has heard (unheard.ts), which tells it by the road it came from their page:
// a friend's same order to the shared copy is the repeat it always was, and the arrival belongs to it as to any other.
// One that was carried out is not given again: whoever waits is told so at the login (`restored`).
import { log } from '../log';
import type { ObjRef } from '../proto/ref';
import { parseRefKey } from '../proto/ref';
import type { JsLike } from '../proto/lser';
import type { PlayerDoc } from '../persist/playerstore';
import type { Player } from './players';
import { argSig, type OrderInput } from './scriptorders';

export interface WalkPlace { x: number; y: number; z: number; rotZ: number }
/** `at`: where the copy was last seen, while it stands; `done`: he is there. */
export interface WalkOrder { cell: string; args: Record<string, JsLike>; script?: string; at?: WalkPlace; done?: true }

export interface WalkOrdersDeps {
  online(): Iterable<Player>;
  doc(charId: string): PlayerDoc | undefined;
  update(charId: string, fn: (doc: PlayerDoc) => void, flush: 'soon' | 'sweep'): void;
  /** The session that simulates the cell. */
  holder(cellKey: string): number | undefined;
  sees(p: Player, cellKey: string): boolean;
  /** Where the character's own copy of the actor stands; undefined: they have none. */
  place(p: Player, cellKey: string, refKey: string): WalkPlace | undefined;
  /** What this process knows of the wait (aiwaits.ts): out, over, or nothing at all. */
  wait(charId: string, refKey: string): 'out' | 'done' | undefined;
  /** He goes with the character by now, or is dead for them: nobody is on that walk. */
  gone(p: Player, cellKey: string, refKey: string): boolean;
  /** This process learns of a walk that was over before it began. */
  over(charId: string, ref: ObjRef, cellKey: string, sig: string): void;
  /** The order once more, to the simulator that comes to have the place. */
  again(p: Player, o: OrderInput): void;
}

export class WalkOrders {
  static MAX_PER_CHAR = 32;
  static MAX_KNOWN = 16_384;
  /** An order that was refused (nobody may be ordered just now) is not given again before this. */
  static RETRY_MS = 15_000;
  /** So often is a walk offered that is never taken (somebody talks to him, there is no room for a copy). */
  static MAX_TRIES = 5;
  /** Less than this is not worth a write. */
  static MOVED = 64;
  /** `${charId}|${refKey}`: a simulator of this process was told their walk. */
  private readonly known = new Set<string>();
  private readonly tried = new Map<string, { at: number; n: number }>();
  constructor(private readonly deps: WalkOrdersDeps) {}

  /** Their script gave the actor this AI package (carried out, waiting in line, or a repeat of a friend's). */
  ordered(p: Player, o: OrderInput): void {
    const { cellKey, ref, args, script } = o, pkg = args['package'], k = `${p.charId}|${ref.key}`, cur = this.deps.doc(p.charId)?.walkOrders?.[ref.key];
    if (p.system === true || !p.charId || ref.kind !== 'ref') return;
    if (pkg === 'travel') {
      if (this.deps.holder(cellKey) !== undefined) {
        if (this.known.size >= WalkOrders.MAX_KNOWN && !this.known.has(k)) this.known.delete(this.known.keys().next().value!);
        this.known.add(k);
        this.tried.delete(k);
      }
      const { order: _own, ...kept } = args;
      const at = cur?.cell === cellKey ? cur.at : undefined;
      if (cur && !cur.done && cur.cell === cellKey && JSON.stringify(cur.args) === JSON.stringify(kept)) return;
      this.deps.update(p.charId, (doc) => {
        const all = (doc.walkOrders ??= {});
        delete all[ref.key]; // re-inserted: the oldest goes first
        const names = Object.keys(all);
        if (names.length >= WalkOrders.MAX_PER_CHAR) delete all[names[0]!];
        all[ref.key] = { cell: cellKey, args: kept, ...(script !== undefined ? { script } : {}), ...(at ? { at } : {}) };
      }, 'soon');
    } else if (cur && pkg === 'wander' && !(Number(args['range']) > 0) && (cur.done || this.deps.wait(p.charId, ref.key) === 'done')) {
      // On the spot, after he was there: the pause between two legs. His place counts for the next one.
      if (!cur.done) this.deps.update(p.charId, (doc) => { const mine = doc.walkOrders?.[ref.key]; if (mine) mine.done = true; }, 'soon');
    } else if (cur) { // stopped on the way, home, or it follows somebody (phase/escort.ts keeps that)
      this.known.delete(k);
      this.drop(p.charId, ref.key);
    }
  }

  /** Where a copy made for their walk begins: where the last one stood when the server went down. */
  begins(charId: string, cellKey: string, refKey: string): WalkPlace | undefined {
    const o = this.deps.doc(charId)?.walkOrders?.[refKey];
    return o?.cell === cellKey && !this.known.has(`${charId}|${refKey}`) ? o.at : undefined;
  }

  /** Finding 2461: the copy went over the edge of its cell with its place: the order is for the cell it is in now. */
  crossed(charId: string, refKey: string, from: string, to: string): void {
    if (this.deps.doc(charId)?.walkOrders?.[refKey]?.cell !== from) return;
    this.deps.update(charId, (doc) => { const mine = doc.walkOrders?.[refKey]; if (mine?.cell === from) mine.cell = to; }, 'soon');
  }

  /** Before the character is told what arrived in a cell: what was over before this process began. */
  restored(charId: string): void {
    for (const [refKey, o] of Object.entries(this.deps.doc(charId)?.walkOrders ?? {})) {
      const ref = o.done === true && this.deps.wait(charId, refKey) === undefined ? parseRefKey(refKey) : undefined;
      if (ref) this.deps.over(charId, ref, o.cell, argSig(o.args));
    }
  }

  /** The 2 s pass. */
  sweep(now = Date.now()): void {
    for (const p of this.deps.online()) {
      if (p.system === true || !p.charId) continue;
      for (const [refKey, o] of Object.entries(this.deps.doc(p.charId)?.walkOrders ?? {})) this.look(p, refKey, o, now);
    }
  }

  private look(p: Player, refKey: string, o: WalkOrder, now: number): void {
    const wait = this.deps.wait(p.charId, refKey), k = `${p.charId}|${refKey}`;
    const done = o.done === true || wait === 'done';
    if (!done && this.deps.gone(p, o.cell, refKey)) { this.known.delete(k); this.drop(p.charId, refKey); return; }
    if (!done && wait === undefined && !this.known.has(k) && this.deps.holder(o.cell) !== undefined && this.deps.sees(p, o.cell)) {
      const ref = parseRefKey(refKey);
      // Whoever follows them since (a line of dialogue is no order, `ordered` never heard of it) is phase/escort.ts's.
      if (!ref || this.deps.doc(p.charId)?.escortWaits?.[refKey] !== undefined) { this.drop(p.charId, refKey); return; }
      const was = this.tried.get(k);
      if (was && (was.n >= WalkOrders.MAX_TRIES || now - was.at < WalkOrders.RETRY_MS)) return;
      if (this.tried.size >= WalkOrders.MAX_KNOWN) this.tried.clear();
      this.tried.set(k, { at: now, n: (was?.n ?? 0) + 1 });
      log('info', 'quest.walk_again', { from: p.name, cellKey: o.cell, key: refKey, script: o.script ?? null });
      this.deps.again(p, { kind: 'ai', cellKey: o.cell, ref, args: { ...o.args, order: true }, again: true, ...(o.script !== undefined ? { script: o.script } : {}) });
      return;
    }
    // Of a walk this process knows: where he is, and that he is there. A copy that is gone has no place.
    if (wait === undefined) return;
    const at = this.deps.place(p, o.cell, refKey), was = o.at;
    const moved = at === undefined ? was !== undefined : was === undefined || Math.hypot(at.x - was.x, at.y - was.y, at.z - was.z) >= WalkOrders.MOVED;
    if (!moved && done === (o.done === true)) return;
    this.deps.update(p.charId, (doc) => {
      const mine = doc.walkOrders?.[refKey];
      if (!mine) return;
      if (moved) { if (at) mine.at = { x: at.x, y: at.y, z: at.z, rotZ: at.rotZ }; else delete mine.at; }
      if (done) mine.done = true;
    }, done && o.done !== true ? 'soon' : 'sweep');
  }

  /** Finding 2270: their script was told that the walk is over, and nobody has walked. */
  unwalked(charId: string, refKey: string): void { this.known.delete(`${charId}|${refKey}`); this.drop(charId, refKey); }

  private drop(charId: string, refKey: string): void {
    this.deps.update(charId, (doc) => {
      if (!doc.walkOrders) return;
      delete doc.walkOrders[refKey];
      if (Object.keys(doc.walkOrders).length === 0) delete doc.walkOrders;
    }, 'soon');
  }
}
