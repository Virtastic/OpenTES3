// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2685: MONEY THAT IS ONLY CARRIED. Manwe pays her guild dues and Ranis Athrys takes them (MG_PayDues 50, 100). The friend
// beside the one who fetched them was credited with the errand and without the money (credit gives no gold), Manwe had nothing more to say to
// them, and alone before Ranis they paid from their own purse. Seven errands of the three games are like this (phase-quests.json `carried`).
//
// So the friend credited with the fetching is given what the hand-in takes, once per quest and never beside what they fetched themselves. That
// they carry it stands on the character (PlayerDoc.carried), over a login too, whether a friend's step or their own brought it. Whoever is
// credited with the hand-in has the same sum taken: nobody earns by standing by. Where the writer's line took nothing, because the giver is
// dead, nothing is taken from the friend either. Who hands it in themselves has paid it. Who has spent it pays what is left: nobody goes below
// zero, and the errand is over all the same. A character from before this build has no note and pays nothing.
//
// Both may stand at the desk (finding 2220): what a friend's own line took is not taken a second time. The credit does not close the question on
// their page, and its answer still takes the money, however long they think about it. So nothing is taken while they talk, nor before their line
// has answered once more after that. What cannot be taken now (it is on the table of a trade, or on its way to them) is taken soon after the next
// pack their page declares; so is what was still due when a session ended (the first pack of the next comes before the stages its page repeats).
import { log } from '../log';
import { guardedTimeout } from './beat';
import { LINE_ANSWER_MS, LINE_HOLD_MS } from './owedgives';
import type { Player } from './players';
import type { CarriedRow } from '../phase/effectcheck';

/** PlayerDoc.carried: quest (lowercase) -> the money carried for it. `back`: a friend has handed it in; still to be taken. */
export type Carried = Record<string, { n: number; back?: true }>;
/** PlayerDoc.creditedItems: how many notes are kept. A note that falls out lets its line pay a second time. Counted for finding 2686: the retail
 *  tables can make 728 for items, 60 for counts, 224 for reputation and skills and up to 876 for a speaker's liking, 1,888 together. */
export const MAX_CREDITED_ITEMS = 4000;
const GOLD = 'gold_001';

interface Doc { carried?: Carried; creditedItems?: string[]; journalLog?: { q: string; i: number }[]; kills?: Record<string, number>; inventory?: { id: string; n: number }[] }
export interface CarriedDeps {
  row(quest: string): CarriedRow | undefined;
  docOf(charId: string): Doc | undefined;
  update(charId: string, fn: (doc: Doc) => void): void;
  give(p: Player, n: number, quest: string, idx: number): void;
  /** Takes up to `n` and says how much; undefined: not now. */
  take(p: Player, n: number, quest: string): number | undefined;
  talking(p: Player): boolean;
}

export class CarriedGold {
  /** The hand-ins that wait for a friend's own line, by session. */
  private readonly waits = new Set<string>();
  constructor(private readonly d: CarriedDeps) {}

  /** `p` has reached the stage by themselves: the line gave them the money. */
  fetched(p: Player, quest: string, idx: number): void {
    const n = this.d.row(quest)?.give[idx];
    if (n !== undefined && !this.d.docOf(p.charId)?.carried?.[quest]) this.note(p, quest, n);
  }

  /** `m` is credited with the stage `writer` has just reached. */
  credited(writer: Player, m: Player, quest: string, idx: number): void {
    const row = this.d.row(quest);
    if (!row) return;
    const doc = this.d.docOf(m.charId), n = row.give[idx], had = doc?.carried?.[quest];
    if (n !== undefined) {
      // Curio's gold after Arvel's (HH_RentCollector 65, 70): one rent, whoever fetched the first.
      if (doc?.creditedItems?.includes(`carried:${quest}`) || (doc?.journalLog ?? []).some((e) => e.q.toLowerCase() === quest && e.i !== idx && row.give[e.i] !== undefined)) return;
      this.note(m, quest, n);
      this.d.give(m, n, quest, idx);
      log('info', 'quest.party_credit_carried', { questId: quest, index: idx, to: m.name, gold: n });
      return;
    }
    const free = row.back[idx];
    if (!free || !had) return;
    const kills = Object.entries(this.d.docOf(writer.charId)?.kills ?? {});
    if (free.some((who) => kills.some(([id, k]) => k > 0 && id.toLowerCase() === who))) { this.over(m, quest, 'giver_dead'); return; }
    this.d.update(m.charId, (x) => { x.carried = { ...x.carried, [quest]: { n: had.n, back: true } }; });
    if (this.d.talking(m)) this.later(m, quest, this.goldOf(m)); else this.takeBack(m, quest);
  }

  /** Takes it back once they have stopped talking and their line has answered after that. `before`: their gold when a friend handed it in for them. */
  private later(m: Player, quest: string, before?: number): void {
    const key = `${m.id}:${quest}`;
    if (this.waits.has(key)) return;
    this.waits.add(key);
    const wait = (): void => void guardedTimeout('carried_gold', () => {
      if (m.inWorld && this.d.talking(m)) wait(); else if (m.peer.whenHeard) m.peer.whenHeard(LINE_ANSWER_MS, look); else look();
    }, LINE_HOLD_MS).unref();
    const look = (): void => {
      const due = this.d.docOf(m.charId)?.carried?.[quest];
      if (m.inWorld && due?.back && this.d.talking(m)) { wait(); return; }
      this.waits.delete(key);
      if (!m.inWorld || !due?.back) return; // the next session's first pack; or their own page has said the stage
      // Their page had the credit before they chose the answer, and says no stage twice; the gold went all the same. Half: Eydis pays 100 of the 200 back.
      if (before !== undefined && (before - this.goldOf(m)) * 2 >= due.n) this.over(m, quest, 'own_line'); else this.takeBack(m, quest);
    };
    wait();
  }

  /** Their own page reports the stage: at a hand-in their own line has taken the money. */
  handedIn(p: Player, quest: string, idx: number): void {
    if (this.d.docOf(p.charId)?.carried?.[quest] && this.d.row(quest)?.back[idx]) this.over(p, quest, 'handed_in');
  }

  /** The pack their page declared is in the record. */
  declared(p: Player): void {
    for (const [quest, c] of Object.entries(this.d.docOf(p.charId)?.carried ?? {})) if (c.back) this.later(p, quest);
  }

  private note(p: Player, quest: string, n: number): void {
    const key = `carried:${quest}`;
    this.d.update(p.charId, (x) => {
      x.carried = { ...x.carried, [quest]: { n } };
      if (!x.creditedItems?.includes(key)) x.creditedItems = [...(x.creditedItems ?? []), key].slice(-MAX_CREDITED_ITEMS);
    });
  }

  private takeBack(p: Player, quest: string): void {
    const due = this.d.docOf(p.charId)?.carried?.[quest];
    if (!due?.back) return;
    const taken = this.d.take(p, due.n, quest);
    if (taken !== undefined) this.over(p, quest, 'taken', taken);
  }

  private over(p: Player, quest: string, why: string, taken = 0): void {
    if (!this.d.docOf(p.charId)?.carried?.[quest]) return;
    this.d.update(p.charId, (x) => {
      const { [quest]: _, ...rest } = x.carried ?? {};
      if (Object.keys(rest).length > 0) x.carried = rest; else delete x.carried;
    });
    log('info', 'quest.party_credit_carried_over', { questId: quest, to: p.name, why, taken });
  }

  private goldOf(p: Player): number {
    return (this.d.docOf(p.charId)?.inventory ?? []).reduce((n, i) => (i.id.toLowerCase() === GOLD ? n + i.n : n), p.pendingAcquired?.get(GOLD) ?? 0);
  }
}
