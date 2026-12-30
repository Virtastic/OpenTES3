// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 1431): SOMEBODY ELSE'S LINE GIVES THEM TO YOU. Four retail results make an actor other than their speaker
// follow the player: Relam Arinith hands over Rabinna (MV_SlaveMule), Llovyn Andus his guar Corky (HH_RentCollector), Hlormar
// Wine-Sot sets Sosia Caristiana on your side (MV_AbusedHealer), Baladas Demnevanni lends his centurion. A client's "this one
// follows me" was believed only from whoever talks to the FOLLOWER (#363), so these four never came along.
//   - The claim holds while the player talks (or just talked) to the speaker whose line gives that actor (follow-gifts.json).
//   - A client reports a follow once. A character whose report was refused by an older server, or lost with the line, holds the
//     stage only that line writes and has nobody: when they are where the actor stands, the order is given again. Once per
//     character and actor (PlayerDoc.given): who was left behind later is the escort's business (phase/escort.ts THE WAIT).
//   - Finding 709: so has whoever paid Savile Imayn for a slave. slaveScript says "follow" once, in the pit, on the first frame there, and
//     that was no order. The slave is theirs (slaveStatus 2) and the word is spent (doOnce 1): given again as well, once.
import { log } from '../log';
import { SLAVE_SALES } from './stuckrepair';
import type { Fact } from '../phase/facts';
import { layer } from '../phase/layers';

export interface FollowGift { speaker: string; actor: string; stage?: string; held?: readonly string[] }
interface Doc { journal?: Record<string, number>; journalLog?: readonly { q: string; i: number }[]; given?: string[]; escortWaits?: Record<string, unknown>;
  memberVars?: Record<string, Record<string, Record<string, number>>> }
const local = (vars: Record<string, number> | undefined, name: string): number | undefined => Object.entries(vars ?? {}).find(([k]) => k.toLowerCase() === name)?.[1];
interface Who { id: number; charId: string; system?: boolean }

export interface HandOverDeps<P extends Who> {
  gifts: () => readonly FollowGift[];
  /** The record id of a speaker of such a line, by its ref. */
  speaker: (refKey: string) => string | undefined;
  /** Whom the player talks to, or did a moment ago. */
  talkingWith: (playerId: number) => readonly string[];
  recordOf: (home: string, refKey: string) => string | undefined;
  placed: (actor: string) => readonly { cellKey: string; refKey: string }[];
  doc: (charId: string) => (Doc & { facts?: Record<string, Record<string, Fact>> }) | undefined;
  update: (charId: string, fn: (d: Doc) => void) => void;
  /** Still in the world, in or beside that cell. */
  sees: (p: P, cellKey: string) => boolean;
  order: (p: P, home: string, cellKey: string, refKey: string) => string;
  schedule: (fn: () => void, ms: number) => void;
}

export class HandOvers<P extends Who> {
  /** After an arrival: the page's scripts have placed and shown whom they place (the centurion outside Arvs-Drelen). */
  static ARRIVE_MS = [3_000, 12_000];
  private readonly waiting = new Set<string>();
  constructor(private readonly deps: HandOverDeps<P>) {}

  /** May this player say that `refKey` follows them now, on the word of the one they talk to? */
  given(p: P, home: string, refKey: string): boolean {
    const gifts = this.deps.gifts();
    if (gifts.length === 0) return false;
    const actor = this.deps.recordOf(home, refKey)?.toLowerCase();
    if (actor === undefined || !gifts.some((g) => g.actor === actor)) return false;
    const by = this.deps.talkingWith(p.id).map((k) => this.deps.speaker(k));
    return gifts.some((g) => g.actor === actor && by.includes(g.speaker));
  }

  /** They follow this player: nothing is owed any more. */
  taken(p: P, home: string, refKey: string): void {
    const actor = this.deps.recordOf(home, refKey)?.toLowerCase();
    if (actor === undefined || !(this.deps.gifts().some((g) => g.actor === actor) || actor in SLAVE_SALES) || this.deps.doc(p.charId)?.given?.includes(actor)) return;
    this.deps.update(p.charId, (d) => { (d.given ??= []).push(actor); });
  }

  /** `p` was sent this cell: somebody who was given to them and never came may stand in it. */
  onArrive(p: P, cellKey: string): void {
    if (p.system === true || this.owed(p, cellKey).length === 0) return;
    const k = `${p.id}|${cellKey}`;
    if (this.waiting.has(k)) return;
    this.waiting.add(k);
    HandOvers.ARRIVE_MS.forEach((ms, i) => this.deps.schedule(() => {
      if (i === HandOvers.ARRIVE_MS.length - 1) this.waiting.delete(k);
      if (!this.deps.sees(p, cellKey)) return;
      for (const o of this.owed(p, cellKey)) {
        const outcome = this.deps.order(p, o.home, cellKey, o.refKey);
        log('info', 'quest.hand_over_again', { charId: p.charId, cellKey, refKey: o.refKey, actor: o.actor, stage: o.stage, outcome });
      }
    }, ms));
  }

  private owed(p: P, cellKey: string): { home: string; refKey: string; actor: string; stage: string }[] {
    const doc = this.deps.doc(p.charId);
    if (!doc) return [];
    const out: { home: string; refKey: string; actor: string; stage: string }[] = [];
    for (const g of this.deps.gifts()) {
      if (g.stage === undefined || doc.given?.includes(g.actor)) continue;
      const at = g.stage.lastIndexOf(':'), quest = g.stage.slice(0, at), index = Number(g.stage.slice(at + 1));
      const now = Object.entries(doc.journal ?? {}).find(([q]) => q.toLowerCase() === quest)?.[1];
      if (now === undefined || !(now === index || (g.held?.includes(`${quest}:${now}`) === true
        && (doc.journalLog ?? []).some((e) => e.i === index && e.q.toLowerCase() === quest)))) continue;
      for (const at of this.idle(doc, g.actor, cellKey)) out.push({ ...at, actor: g.actor, stage: g.stage });
    }
    for (const actor of Object.keys(SLAVE_SALES)) {
      if (doc.given?.includes(actor)) continue;
      for (const at of this.idle(doc, actor, cellKey)) {
        // Wherever they stand, and with no place on record too: nothing in the game can tell a bought slave to wait (no line gives one an order, and
        // slaveScript stops only whoever is set free), so one who walks with nobody never came or was lost on the way.
        if (Object.values(doc.memberVars ?? {}).some((c) => local(c[at.refKey], 'slavestatus') === 2 && local(c[at.refKey], 'doonce') === 1)) out.push({ ...at, actor, stage: 'bought' });
      }
    }
    return out;
  }

  /** Where `actor` stands in this cell for them, alive and walking with nobody. */
  private idle(doc: NonNullable<ReturnType<HandOverDeps<P>['doc']>>, actor: string, cellKey: string): { home: string; refKey: string }[] {
    return this.deps.placed(actor).filter(({ cellKey: home, refKey }) => {
      const f = doc.facts?.[home]?.[refKey];
      if (doc.escortWaits?.[refKey] !== undefined || f?.t === 'forked' || layer(f, 'dead') || layer(f, 'disabled')) return false;
      const moved = layer(f, 'moved');
      return moved?.id === undefined && (moved?.cell ?? home).toLowerCase() === cellKey.toLowerCase();
    }).map(({ cellKey: home, refKey }) => ({ home, refKey }));
  }
}
