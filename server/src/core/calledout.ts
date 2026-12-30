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
//
// The second half of finding 1378 (OT3-3454, finding 2544): WHO FALLS TO HIM MAY STAND UP IN HIS OWN ROOM. Every cell of Mournhold is an interior, so
// the town's point is the last room entered; Sotha Sil and the Mortrag Glacier have their own. They were never away, and he stood calm
// for good. The order is given again there too, but only once they WALK UP TO HIM: at his mercy from the first second, whoever is
// too weak for him would die again and again behind barred doors. Until then they can heal, read a scroll or take their time.
//
// Finding 2554: AND THE FIGHT MAY BE BROKEN OFF AROUND THEM (kicked from the party, the leader gone, or the leader walked in and has him dead). They
// were never away either. It is given again as after a return, once he stands in the world they see.
//
// Finding 2557: THE SAME FOR WHOEVER A QUEST HAS SET DOWN OR SWITCHED ON. He has no private fight that could end: he is one body for
// everybody at that stage, and when the party parts the player sees another one, new and calm. So the body they see is watched.
//
// Finding 2556: AND WHILE HE WAITS, A BLOW AT HIM IS NO CRIME. In the original he would be in the fight still (owed, below).
import { log } from '../log';
import type { PlayerDoc } from '../persist/playerstore';
import type { Player } from './players';
import { cellsVisible } from './movement';
import { parseRefKey } from '../proto/ref';
import type { OrderInput, OrderResult } from './scriptorders';

export interface CalledOut { cell: string; script: string; stages: Record<string, number>; foe?: string }
const MAX_KEPT = 16, MAX_TRIES = 5;
/** Foes begin no new fight with a body in its first 5 s (avatars.lua RESPAWN_GRACE_S): the order would be lost. */
const RISEN_MS = 6_000;
/** This much nearer to him than they have been since: a walk towards him, not a step aside. */
const WALKS_UP = 150;
type Spot = { x: number; y: number; z: number };
const apart = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export interface SeenBody { body: unknown; shared: boolean; fights?: boolean; foe?: number }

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
  /** Lies `p` downed, or do they wait for a death to end? */
  fallen(p: Player): boolean;
  /** Finding 2557: which body of him `p` sees; undefined = none. `shared`: no private fight's copy. `fights`: undefined = not known yet. */
  body(p: Player, cellKey: string, refKey: string): SeenBody | undefined;
  /** Finding 2554: is he dead, gone or set down elsewhere in the world `p` sees? */
  gone(p: Player, cellKey: string, refKey: string): boolean;
  /** The same by the record alone: false as well while the simulator is only just making the copy `p` will see. */
  elsewhere(p: Player, cellKey: string, refKey: string): boolean;
  /** Does the shared body lie there dead, whoever's death it was? */
  lies(cellKey: string, refKey: string): boolean;
  /** Finding 472's limit: whose fight it is was forgotten after two minutes. They stand by, and it goes on. */
  fighting(p: Player, refKey: string, foe: string): void;
  /** Where he stands in the world `p` sees; undefined = not known yet (asking makes it known within a second or so). */
  at(p: Player, cellKey: string, refKey: string): Spot | undefined;
  /** The simulator that has the cell. */
  holder(cellKey: string): number | undefined;
  order(p: Player, o: OrderInput): Promise<OrderResult>;
  /** Finding 2580: how many more private fights the cell has a place for. */
  room(cellKey: string): number;
  /** Finding 2556: a fight was ordered or called off: whoever judges a blow has to know. */
  changed?(): void;
}

export class CalledOutFights {
  /** charId -> the session they are on, and each opponent they are away from (0) or back beside (passes since). */
  private readonly seen = new Map<string, { session: number; away: Map<string, number> }>();
  /** "charId refKey" of a fight just ordered. Its script may write the journal in the same frame (GidarScript: Journal
   *  CO_1 30 beside its StartCombat), and that can come in after the order: the next pass takes the stages again. */
  private readonly begunNow = new Set<string>();
  /** "charId refKey" of a fight between two others -> the simulator that was told. */
  private readonly toldTo = new Map<string, number>();
  /** "charId refKey" -> the last time they stood up again that is settled, the one that is not, and since then their spot farthest from him. */
  private readonly risen = new Map<string, { settled: number; at?: number; from?: Spot }>();
  /** Finding 2557: "charId refKey" -> the body they saw at the last pass; `lost`: they have seen none since. */
  private readonly saw = new Map<string, SeenBody & { lost?: boolean }>();
  /** Finding 2580: "charId refKey" of a fight there was no place for, the longest wait first. */
  private readonly full = new Set<string>();
  /** The order is on its way again; true: there was no place this time either. */
  private readonly asking = new Map<string, boolean>();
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
    this.risen.delete(`${charId} ${refKey}`);
    this.saw.delete(`${charId} ${refKey}`);
    this.full.delete(`${charId} ${refKey}`);
    if (this.deps.doc(charId)?.calledOut?.[refKey] === undefined) return;
    this.deps.update(charId, (d) => {
      delete d.calledOut![refKey];
      if (Object.keys(d.calledOut!).length === 0) delete d.calledOut;
    });
    this.deps.changed?.();
  }

  /** Has a quest the fight was ordered for moved on since? */
  private moved(charId: string, f: CalledOut): boolean {
    const now = this.stagesOf(charId, Object.keys(f.stages));
    return Object.entries(f.stages).some(([q, i]) => now[q] !== i);
  }

  /** Finding 2556: who has been set on `p` by a quest and lives, at the stage it was done at: read now, not at the last pass.
   *  Not a fight between two others (`foe`): nobody was set on the player there. */
  owed(p: Player): { cell: string; refKey: string }[] {
    const kept = this.deps.doc(p.charId)?.calledOut;
    if (!kept) return [];
    return Object.entries(kept).filter(([refKey, f]) => f.foe === undefined
      && (this.begunNow.has(`${p.charId} ${refKey}`) || !this.moved(p.charId, f))
      && !this.deps.dead(p.charId, f.cell, refKey) && !this.deps.elsewhere(p, f.cell, refKey))
      .map(([refKey, f]) => ({ cell: f.cell, refKey }));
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

  /** OT3-3454: `p` fell and stood up again without having been away from him. True once they walk up to him. */
  private walksUp(p: Player, refKey: string, cell: string): boolean {
    const key = `${p.charId} ${refKey}`, rose = p.respawnAt ?? 0;
    let r = this.risen.get(key);
    if (!r) this.risen.set(key, (r = { settled: rose }));
    if (rose <= r.settled) return false;
    if (r.at !== rose) { r.at = rose; delete r.from; }
    const his = this.deps.at(p, cell, refKey), pose = p.pose;
    if (!pose || Date.now() - rose < RISEN_MS) return false;
    const now = { x: pose.x, y: pose.y, z: pose.z };
    if (r.from === undefined || (his && apart(now, his) > apart(r.from, his))) r.from = now;
    return (his ? apart(r.from, his) - apart(now, his) : apart(r.from, now)) >= WALKS_UP;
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
    this.risen.set(`${p.charId} ${key}`, { settled: p.respawnAt ?? 0 });
    if (JSON.stringify(kept[key]) === JSON.stringify(next)) return;
    if (kept[key] === undefined && Object.keys(kept).length >= MAX_KEPT) this.drop(p.charId, Object.keys(kept)[0]!);
    this.deps.update(p.charId, (d) => { (d.calledOut ??= {})[key] = next; });
    this.deps.changed?.();
  }

  /** Finding 2554: `p`'s fight with him was broken off, and he lives. Who has stood up since has to walk up to him (OT3-3454). */
  brokenOff(p: Player, refKey: string): void {
    const f = this.deps.doc(p.charId)?.calledOut?.[refKey], rose = p.respawnAt ?? 0;
    if (!f || f.foe !== undefined || this.deps.fallen(p) || rose > (this.risen.get(`${p.charId} ${refKey}`)?.settled ?? rose)) return;
    this.state(p).set(refKey, 0);
  }

  /** Finding 2557: does `p` see another body of him than at the last pass, and did the old one fight? Whom a spell had calmed stays
   *  calm. Who has fallen is asked again once they are up. */
  private parted(p: Player, refKey: string, cell: string): void {
    const key = `${p.charId} ${refKey}`, was = this.saw.get(key);
    if (this.deps.fallen(p)) return;
    const now = this.deps.body(p, cell, refKey);
    if (!now) { if (was) was.lost = true; return; }
    if (this.begunNow.has(key) && now.fights !== true) delete now.fights; // ordered a moment ago: the simulator has not said
    else if (now.fights === undefined && was?.fights === false) now.fights = false; // a new body nobody has said a word about: he was calm, and still is at the next change
    this.saw.set(key, now);
    if (was && (was.lost || was.body !== now.body) && was.shared && now.shared && was.fights !== false && now.foe !== p.id) this.brokenOff(p, refKey);
  }

  /** Finding 2580: he was set on `p`, and the cell had no place for one more private fight. The script says it once, so it is kept as owed
   *  and given when a place comes free. `o`: the script's order; none = a line of a talk, noted by `begun` itself. */
  waits(p: Player, refKey: string, o?: OrderInput): void {
    const key = `${p.charId} ${refKey}`;
    if (this.asking.has(key)) { this.asking.set(key, true); this.full.delete(key); } // refused on their turn: behind the others, or they take every turn
    else if (o) this.begun(p, o);
    this.full.add(key);
  }
  /** Who of them has their turn in this pass: the longest wait first, as many as there are places. */
  private turns(): Set<string> {
    const out = new Set<string>(), left = new Map<string, number>();
    if (this.full.size === 0) return out;
    const by = new Map([...this.deps.online()].map((p) => [p.charId, p] as const));
    for (const key of this.full) {
      const cut = key.indexOf(' '), refKey = key.slice(cut + 1), p = by.get(key.slice(0, cut)), f = p && this.deps.doc(p.charId)?.calledOut?.[refKey];
      if (!p || !f || p.cellKey !== f.cell || this.asking.has(key) || this.deps.fallen(p) || this.deps.gone(p, f.cell, refKey)) continue;
      const n = left.get(f.cell) ?? this.deps.room(f.cell);
      left.set(f.cell, n - 1);
      if (n > 0) out.add(key);
    }
    return out;
  }

  /** `p`'s script called him off. */
  over(p: Player, refKey: string): void { this.drop(p.charId, refKey); }

  /** The 2 s pass. */
  sweep(): void {
    const here = new Set<string>(), turns = this.turns();
    for (const p of this.deps.online()) {
      if (p.system === true || p.bot === true) continue;
      here.add(p.charId);
      const kept = this.deps.doc(p.charId)?.calledOut;
      if (!kept) { this.seen.delete(p.charId); continue; }
      const away = this.state(p);
      for (const [refKey, f] of Object.entries(kept)) {
        // Written at the login (stuckrepair.ts, finding 2545), a cell has its name as the tables spell it.
        if (p.cellKey !== undefined && p.cellKey !== f.cell && p.cellKey.toLowerCase() === f.cell.toLowerCase()) {
          f.cell = p.cellKey;
          this.deps.update(p.charId, (d) => { if (d.calledOut?.[refKey]) d.calledOut[refKey]!.cell = p.cellKey!; });
        }
        if (!cellsVisible(p.cellKey, f.cell)) { away.set(refKey, 0); this.saw.delete(`${p.charId} ${refKey}`); this.full.delete(`${p.charId} ${refKey}`); }
        else if (f.foe === undefined) this.parted(p, refKey, f.cell);
        const foe = f.foe === undefined ? undefined : this.deps.foeRef(f.cell, f.foe), told = `${p.charId} ${refKey}`;
        if (f.foe !== undefined) {
          if (foe === undefined || this.deps.dead(p.charId, f.cell, foe) || this.deps.dead(p.charId, f.cell, refKey)) { this.drop(p.charId, refKey); continue; }
          const holder = this.deps.holder(f.cell);
          if (holder === undefined || (this.toldTo.has(told) && this.toldTo.get(told) !== holder) || this.deps.lies(f.cell, refKey) || this.deps.lies(f.cell, foe)) {
            this.toldTo.delete(told);
            away.set(refKey, 0);
          } else if (p.cellKey === f.cell && !away.has(refKey)) this.deps.fighting(p, refKey, f.foe); // however long it takes
        }
        const up = f.foe === undefined && this.walksUp(p, refKey, f.cell);
        const passes = away.get(refKey) ?? (up || (turns.has(told) && !this.begunNow.has(told)) ? 1 : undefined); // 1: their body is there already
        const moved = this.moved(p.charId, f);
        if (this.begunNow.delete(`${p.charId} ${refKey}`) && passes === undefined && moved) {
          const now = this.stagesOf(p.charId, Object.keys(f.stages));
          this.deps.update(p.charId, (d) => { d.calledOut![refKey]!.stages = now; });
        }
        if (passes === undefined || p.cellKey !== f.cell) continue;
        const ref = parseRefKey(refKey);
        if (!ref || this.deps.dead(p.charId, f.cell, refKey) || moved) { this.drop(p.charId, refKey); continue; }
        away.set(refKey, passes + 1);
        if (passes === 0) continue; // the pass that finds them back: their body is only just being put there
        if (this.deps.gone(p, f.cell, refKey)) { away.set(refKey, 1); continue; } // until they stand in their own world
        away.delete(refKey);
        this.risen.set(told, { settled: p.respawnAt ?? 0 });
        this.asking.set(told, false);
        this.deps.order(p, { kind: 'combat', cellKey: f.cell, ref, args: { on: true, target: f.foe ?? 'player' }, script: f.script }).then((result) => {
          log('info', 'quest.fight_again', { from: p.name, cellKey: f.cell, key: refKey, script: f.script, result });
          const noPlace = this.asking.get(told) === true;
          this.asking.delete(told);
          if (noPlace) return;
          this.full.delete(told);
          if (result !== 'forwarded' && passes < MAX_TRIES) away.set(refKey, passes + 1);
        }).catch((err) => { this.asking.delete(told); log('error', 'quest.fight_again_failed', { from: p.name, key: refKey, error: String(err) }); });
      }
    }
    for (const c of this.seen.keys()) if (!here.has(c)) this.seen.delete(c);
    for (const k of this.risen.keys()) if (!here.has(k.slice(0, k.indexOf(' ')))) this.risen.delete(k);
    for (const k of this.saw.keys()) if (!here.has(k.slice(0, k.indexOf(' ')))) this.saw.delete(k);
    for (const k of this.full) if (!here.has(k.slice(0, k.indexOf(' ')))) this.full.delete(k);
    for (const k of this.toldTo.keys()) if (!here.has(k.slice(0, k.indexOf(' ')))) this.toldTo.delete(k);
  }
}
