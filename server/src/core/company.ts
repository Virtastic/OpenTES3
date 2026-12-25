// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2290: WHO IS SHOWN HOWEVER MANY STAND NEARER. In a crowd a client is sent at most [limits] maxVisiblePlayers
// others, the nearest. The party always was among them; so is whoever a player has to do with: the partner of a trade
// or a duel (their own tables know them), whom one has whispered to, and whom one has fought. By account key; a whisper
// counts for whoever wrote it, so that nobody puts themselves on somebody else's screen by writing to them.

export const FOUGHT_MS = 60_000;
export const WHISPERED_MS = 10 * 60_000; // chat.ts ANSWERED_MS
const MOST = 16; // of one player at once: the newest

export class Company {
  private readonly of_ = new Map<string, Map<string, number>>(); // account -> the other -> until

  constructor(private readonly now: () => number = Date.now) {}

  private note(a: string, b: string, ms: number): void {
    if (a === b) return;
    let mine = this.of_.get(a);
    if (!mine) {
      if (this.of_.size >= 2_000) for (const [k, m] of this.of_) if ([...m.values()].every((until) => until <= this.now())) this.of_.delete(k);
      this.of_.set(a, (mine = new Map()));
    }
    const until = Math.max(this.now() + ms, mine.get(b) ?? 0);
    mine.delete(b); // the newest last
    mine.set(b, until);
    if (mine.size > MOST) mine.delete(mine.keys().next().value!);
  }

  whispered(from: string, to: string): void { this.note(from, to, WHISPERED_MS); }
  fought(a: string, b: string): void { this.note(a, b, FOUGHT_MS); this.note(b, a, FOUGHT_MS); }

  /** Everybody to be shown to `account`: `party` and `partners`, and those it has to do with now. */
  shownTo(account: string, party: readonly string[] | undefined, partners: readonly (string | undefined)[]): ReadonlySet<string> | undefined {
    let out: Set<string> | undefined = party && party.length > 0 ? new Set(party) : undefined;
    for (const p of partners) if (p !== undefined) (out ??= new Set()).add(p);
    const mine = this.of_.get(account);
    if (mine) {
      const now = this.now();
      for (const [other, until] of mine) if (until <= now) mine.delete(other); else (out ??= new Set()).add(other);
      if (mine.size === 0) this.of_.delete(account);
    }
    return out;
  }
}
