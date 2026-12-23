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
//
// Finding 1478: and a quest script's `StartCombat <somebody>` (`foe`): Ignatius's robots fight for the player's bet behind a force
// field, each set on the other once. Such a fight is lost when the player walks out, reloads or the simulator starts again. It is
// given again then, and never once either of the two is dead for the character: one fight, one result. While one of them lies there
// from somebody else's fight, it waits until they stand.
import { log } from '../log';
import type { PlayerDoc } from '../persist/playerstore';
import type { Player } from './players';
import { cellsVisible } from './movement';
import { parseRefKey } from '../proto/ref';
import type { OrderInput, OrderResult } from './scriptorders';

export interface CalledOut { cell: string; script: string; stages: Record<string, number>; foe?: string }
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
  /** Finding 1478: the one actor of that record in the cell; undefined = none we know, or several. */
  foeRef(cellKey: string, recordId: string): string | undefined;
  /** Does the shared body lie there dead, whoever's death it was? */
  lies(cellKey: string, refKey: string): boolean;
  /** Finding 472's limit: whose fight it is was forgotten after two minutes. They stand by, and it goes on. */
  fighting(p: Player, refKey: string, foe: string): void;
  /** The simulator that has the cell. */
  holder(cellKey: string): number | undefined;
  order(p: Player, o: OrderInput): Promise<OrderResult>;
}

export class CalledOutFights {
  /** charId -> the session they are on, and each opponent they are away from (0) or back beside (passes since). */
  private readonly seen = new Map<string, { session: number; away: Map<string, number> }>();
  /** "charId refKey" of a fight just ordered. Its script may write the journal in the same frame (GidarScript: Journal
   *  CO_1 30 beside its StartCombat), and that can come in after the order: the next pass takes the stages again. */
  private readonly begunNow = new Set<string>();
  /** "charId refKey" of a fight between two others -> the simulator that was told. */
  private readonly toldTo = new Map<string, number>();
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
    this.toldTo.delete(`${charId} ${refKey}`);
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
    const target = typeof o.args.target === 'string' ? o.args.target.toLowerCase() : 'player';
    if (target !== 'player') {
      // Only a quest's fight, between two we can tell dead from alive; and it takes no fight with the player out of the record.
      const full = kept[key] === undefined && Object.keys(kept).length >= MAX_KEPT;
      if (full || Object.keys(next.stages).length === 0 || (kept[key] !== undefined && kept[key].foe === undefined)) return;
      const foe = this.deps.foeRef(o.cellKey, target);
      if (foe === undefined || foe === key || this.deps.dead(p.charId, o.cellKey, key) || this.deps.dead(p.charId, o.cellKey, foe)) return;
      next.foe = target;
      const holder = this.deps.holder(o.cellKey);
      if (holder !== undefined) this.toldTo.set(`${p.charId} ${key}`, holder);
    }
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
        const foe = f.foe === undefined ? undefined : this.deps.foeRef(f.cell, f.foe), told = `${p.charId} ${refKey}`;
        if (f.foe !== undefined) {
          if (foe === undefined || this.deps.dead(p.charId, f.cell, foe) || this.deps.dead(p.charId, f.cell, refKey)) { this.drop(p.charId, refKey); continue; }
          const holder = this.deps.holder(f.cell);
          if (holder === undefined || (this.toldTo.has(told) && this.toldTo.get(told) !== holder) || this.deps.lies(f.cell, refKey) || this.deps.lies(f.cell, foe)) {
            this.toldTo.delete(told);
            away.set(refKey, 0);
          } else if (p.cellKey === f.cell && !away.has(refKey)) this.deps.fighting(p, refKey, f.foe); // however long it takes
        }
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
        this.deps.order(p, { kind: 'combat', cellKey: f.cell, ref, args: { on: true, target: f.foe ?? 'player' }, script: f.script }).then((result) => {
          log('info', 'quest.fight_again', { from: p.name, cellKey: f.cell, key: refKey, script: f.script, result });
          if (result !== 'forwarded' && passes < MAX_TRIES) away.set(refKey, passes + 1);
        }).catch((err) => log('error', 'quest.fight_again_failed', { from: p.name, key: refKey, error: String(err) }));
      }
    }
    for (const c of this.seen.keys()) if (!here.has(c)) this.seen.delete(c);
    for (const k of this.toldTo.keys()) if (!here.has(k.slice(0, k.indexOf(' ')))) this.toldTo.delete(k);
  }
}
