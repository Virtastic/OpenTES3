// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2001: WHAT A SCRIPT TOLD AN NPC WHILE NO SIMULATOR WAS UP. A quest script says "walk there", "cast this" or
// "attack" once and goes on. With the simulator down for some seconds the order was dropped, and nobody ever said it again. It is kept here
// until the cell is simulated again and its character sees it. Of what sets a state (a walk, a fight, a mood) the last word
// counts. In memory: an order is about a moment, and is worth nothing after MAX_WAIT_MS.
import { argSig, stateSlot, type OrderInput } from './scriptorders';

export class Unheard {
  static MAX_WAIT_MS = 5 * 60_000;
  /** As ScriptOrders.MAX_CELL_WAIT: seven spells for each of a lair's ten vampires are one frame. */
  static MAX_PER_CHAR = 80;
  private readonly byChar = new Map<string, Map<string, { o: OrderInput; at: number }>>();

  private static key(o: OrderInput): string { return `${o.ref.key}|${o.kind}|${stateSlot(o.kind, o.args) ?? argSig(o.args)}`; }

  add(charId: string, o: OrderInput, now = Date.now()): void {
    if (!charId) return;
    let m = this.byChar.get(charId);
    if (!m) this.byChar.set(charId, (m = new Map()));
    const k = Unheard.key(o);
    m.delete(k); // said again: its place is the newest
    if (m.size >= Unheard.MAX_PER_CHAR) { // a walk or a fight goes last: a script waits for its end
      const least = [...m].find(([, w]) => w.o.kind !== 'ai' && w.o.kind !== 'combat')?.[0] ?? m.keys().next().value!;
      m.delete(least);
    }
    m.set(k, { o, at: now });
  }

  /** The script says it to a simulator now: what it said into the gap about the same thing is out of date. */
  said(charId: string, o: OrderInput): void {
    const m = this.byChar.get(charId);
    if (m?.delete(Unheard.key(o)) && m.size === 0) this.byChar.delete(charId);
  }

  /** Is there a later word for what `o` sets? */
  newer(charId: string, o: OrderInput): boolean { return this.byChar.get(charId)?.has(Unheard.key(o)) === true; }

  /** What waits for this actor, oldest first; it stays kept. */
  about(charId: string, refKey: string): OrderInput[] { return [...(this.byChar.get(charId)?.values() ?? [])].map((w) => w.o).filter((o) => o.ref.key === refKey); }

  /** What can be told now, in the order it was said. It is not kept any longer. */
  take(charId: string, can: (o: OrderInput) => boolean): OrderInput[] {
    const m = this.byChar.get(charId), out: OrderInput[] = [];
    if (!m) return out;
    for (const [k, w] of m) if (can(w.o)) { out.push(w.o); m.delete(k); }
    if (m.size === 0) this.byChar.delete(charId);
    return out;
  }

  sweep(now = Date.now()): void {
    for (const [c, m] of this.byChar) {
      for (const [k, w] of m) if (now - w.at > Unheard.MAX_WAIT_MS) m.delete(k);
      if (m.size === 0) this.byChar.delete(c);
    }
  }
}
