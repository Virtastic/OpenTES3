// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1378: A QUEST'S FIGHT WAITS FOR ITS PLAYER. A quest script orders StartCombat Player once and
// goes on (KarrodMovement stops itself; RitualTransform and Raven Rock's fighters set a local). In the original the
// opponent stays hostile: he attacks again whenever the player comes back. Here his copy goes away with the
// player (phase/fork.ts, DISENGAGE WITHOUT A KILL), so after a Recall, a death or a reload he stood calm: striking
// him was a crime, and Karrod's throne room is barred until he is beaten. So the order is kept on the character and
// given again when they are back in his cell. It ends when their script calls the fight off, when he is dead for
// them, or when a quest that script reads has moved on without the fight.
//
// A line of talk that sets him on them counts only when it cannot be said again (finding 1379: `quests` is given). A
// fight the player began, a taunt or any other line's fight is over when they break it off: they can begin it again.
// Finding 1418: also when a script puts it into words (`if ( OnPCHitMe == 1 ) StartCombat Player`: Almalexia, Helseth, the three
// of CO_1). Kept, one stray blow made them enemies for good, and an online character has no earlier save to go back to.
import { log } from '../log';
import type { PlayerDoc } from '../persist/playerstore';
import type { Player } from './players';
import { cellsVisible } from './movement';
import { parseRefKey } from '../proto/ref';
import type { OrderInput, OrderResult } from './scriptorders';

export interface CalledOut { cell: string; script: string; stages: Record<string, number> }
const MAX_KEPT = 16, MAX_TRIES = 5;

export interface CalledOutDeps {
  online(): Iterable<Player>;
  doc(charId: string): PlayerDoc | undefined;
  update(charId: string, fn: (doc: PlayerDoc) => void): unknown;
  /** The quests the script asks about (content-table.ts scriptJournalRead). */
  reads(script: string): Iterable<string> | undefined;
  /** Does the script give the order only because the player struck (OnPCHitMe)? */
  answersBlow(script: string): boolean;
  /** Is he dead for the character (their own fact)? */
  dead(charId: string, cellKey: string, refKey: string): boolean;
  order(p: Player, o: OrderInput): Promise<OrderResult>;
}

export class CalledOutFights {
  /** charId -> the session they are on, and each opponent they are away from (0) or back beside (passes since). */
  private readonly seen = new Map<string, { session: number; away: Map<string, number> }>();
  /** "charId refKey" of a fight just ordered. Its script may write the journal in the same frame (GidarScript: Journal
   *  CO_1 30 beside its StartCombat), and that can come in after the order: the next pass takes the stages again. */
  private readonly begunNow = new Set<string>();
  constructor(private readonly deps: CalledOutDeps) {}

  private stagesOf(charId: string, quests: Iterable<string>): Record<string, number> {
    const out: Record<string, number> = {};
    for (const q of quests) out[q.toLowerCase()] = 0;
    for (const [q, i] of Object.entries(this.deps.doc(charId)?.journal ?? {})) {
      const k = q.toLowerCase();
      if (k in out && i > out[k]!) out[k] = i;
    }
    return out;
  }

  private drop(charId: string, refKey: string): void {
    this.seen.get(charId)?.away.delete(refKey);
    this.begunNow.delete(`${charId} ${refKey}`);
    if (this.deps.doc(charId)?.calledOut?.[refKey] === undefined) return;
    this.deps.update(charId, (d) => {
      delete d.calledOut![refKey];
      if (Object.keys(d.calledOut!).length === 0) delete d.calledOut;
    });
  }

  /** A new session, or a server that has just started, holds no copy of any of them: they count as left. */
  private state(p: Player): Map<string, number> {
    let s = this.seen.get(p.charId);
    if (s?.session !== p.id) {
      s = { session: p.id, away: new Map(Object.keys(this.deps.doc(p.charId)?.calledOut ?? {}).map((k) => [k, 0])) };
      this.seen.set(p.charId, s);
    }
    return s.away;
  }

  /** `p`'s script set him on them (the order went to the sim peer). */
  begun(p: Player, o: OrderInput, quests?: string[]): void {
    if (o.script === undefined || (o.script.startsWith('@') && !quests) || o.ref.kind !== 'ref') return;
    const script = o.script.toLowerCase(), key = o.ref.key;
    if (this.deps.answersBlow(script)) return;
    const next: CalledOut = { cell: o.cellKey, script, stages: this.stagesOf(p.charId, quests ?? this.deps.reads(script) ?? []) };
    const kept = this.deps.doc(p.charId)?.calledOut ?? {};
    this.state(p).delete(key);
    this.begunNow.add(`${p.charId} ${key}`);
    if (JSON.stringify(kept[key]) === JSON.stringify(next)) return;
    if (kept[key] === undefined && Object.keys(kept).length >= MAX_KEPT) this.drop(p.charId, Object.keys(kept)[0]!);
    this.deps.update(p.charId, (d) => { (d.calledOut ??= {})[key] = next; });
  }

  /** `p`'s script called him off. */
  over(p: Player, refKey: string): void { this.drop(p.charId, refKey); }

  /** The 2 s pass. */
  sweep(): void {
    const here = new Set<string>();
    for (const p of this.deps.online()) {
      if (p.system === true || p.bot === true) continue;
      here.add(p.charId);
      const kept = this.deps.doc(p.charId)?.calledOut;
      if (!kept) { this.seen.delete(p.charId); continue; }
      const away = this.state(p);
      for (const [refKey, f] of Object.entries(kept)) {
        if (!cellsVisible(p.cellKey, f.cell)) away.set(refKey, 0);
        const passes = away.get(refKey);
        const now = this.stagesOf(p.charId, Object.keys(f.stages));
        const moved = Object.entries(f.stages).some(([q, i]) => now[q] !== i);
        if (this.begunNow.delete(`${p.charId} ${refKey}`) && passes === undefined && moved) {
          this.deps.update(p.charId, (d) => { d.calledOut![refKey]!.stages = now; });
        }
        if (passes === undefined || p.cellKey !== f.cell) continue;
        const ref = parseRefKey(refKey);
        if (!ref || this.deps.dead(p.charId, f.cell, refKey) || moved) { this.drop(p.charId, refKey); continue; }
        away.set(refKey, passes + 1);
        if (passes === 0) continue; // the pass that finds them back: their body is only just being put there
        away.delete(refKey);
        this.deps.order(p, { kind: 'combat', cellKey: f.cell, ref, args: { on: true, target: 'player' }, script: f.script }).then((result) => {
          log('info', 'quest.fight_again', { from: p.name, cellKey: f.cell, key: refKey, script: f.script, result });
          if (result !== 'forwarded' && passes < MAX_TRIES) away.set(refKey, passes + 1);
        }).catch((err) => log('error', 'quest.fight_again_failed', { from: p.name, key: refKey, error: String(err) }));
      }
    }
    for (const c of this.seen.keys()) if (!here.has(c)) this.seen.delete(c);
  }
}
