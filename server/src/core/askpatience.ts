// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1836: a question put on somebody's screen (a trade, a duel) that nobody answers may
// be put again, but not for ever. By account, so that signing in anew does not start the count again.
export const UNANSWERED_ASKS = 3;
export const UNANSWERED_WINDOW_MS = 10 * 60_000;

export class AskPatience {
  private readonly sent = new Map<string, number[]>(); // `${from}>${to}` -> when

  private recent(k: string, now: number): number[] { return (this.sent.get(k) ?? []).filter((t) => now - t < UNANSWERED_WINDOW_MS); }

  /** Has `from` asked `to` often enough for now? */
  spent(from: string, to: string, now: number): boolean { return this.recent(`${from}>${to}`, now).length >= UNANSWERED_ASKS; }

  asked(from: string, to: string, now: number): void {
    const k = `${from}>${to}`;
    this.sent.set(k, [...this.recent(k, now), now]);
    if (this.sent.size > 10_000) for (const key of this.sent.keys()) if (this.recent(key, now).length === 0) this.sent.delete(key);
  }

  /** They answered: the count starts anew, both ways. */
  answered(a: string, b: string): void { this.sent.delete(`${a}>${b}`); this.sent.delete(`${b}>${a}`); }
}
