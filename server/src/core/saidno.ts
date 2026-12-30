// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2515 (OT3-3523): WHICH MOVES WERE REFUSED, FOR A PAGE THAT NEVER HEARD THE ANSWER.
//
// The things of a refused move are put right by the record (refusalheard.ts). The gold of a trade is not: only the page can work
// out what one thing of a trade had cost (objects.lua barterSettle), and it pays that back when it hears the refusal. So the
// refusals of the last minutes are named in the Welcome's record (`saidNo`), and the page settles what it still waits for.
//
// The server pays nothing back here, and names a move by more than its number: another page of the same character may have used
// that number for something else. Lost with a restart: then the page takes the move for accepted and pays nothing back.
type Body = { get(k: string): unknown };

/** A move's outbox number: connection.ts takes the stamp off the body before anybody handles it. */
const SEQ = new WeakMap<object, number>();
export function stampMove(body: object, seq: number): void { SEQ.set(body, seq); }

export const SAID_NO_MS = 10 * 60_000;
const MOST = 128, MOST_CHARS = 2000;

/** The name of a move (objects.lua saidKey): its outbox number, its own number and the thing. undefined: not one that is said again. */
export function saidKey(body: Body): string | undefined {
  const seq = SEQ.get(body), op = body.get('opId'), id = body.get('itemId');
  if (seq === undefined || typeof op !== 'number' || typeof id !== 'string' || !Number.isInteger(op)) return undefined;
  return `${seq}.${op}.${id.toLowerCase()}`;
}

export class SaidNo {
  private readonly by = new Map<string, Map<string, number>>();

  note(charId: string, body: Body, now = Date.now()): void {
    const key = saidKey(body);
    if (!charId || key === undefined) return;
    let mine = this.by.get(charId);
    if (!mine) {
      if (this.by.size >= MOST_CHARS) this.by.delete(this.by.keys().next().value!);
      this.by.set(charId, mine = new Map());
    }
    mine.delete(key); // (the newest last)
    mine.set(key, now);
    if (mine.size > MOST) mine.delete(mine.keys().next().value!);
  }

  of(charId: string, now = Date.now()): string[] {
    const mine = this.by.get(charId);
    if (!mine) return [];
    for (const [k, at] of mine) if (now - at > SAID_NO_MS) mine.delete(k);
    if (mine.size === 0) this.by.delete(charId);
    return [...mine.keys()];
  }
}
