// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1464: WHO SHOULD HAVE RISEN AND DID NOT. The four spriggans of Raven Rock's grove die three times (CO_10 30)
// and the innocent of the Rite of the Wolf Giver twice (BM_WolfGiver 120, the cure). Their scripts order the Resurrect once and
// remember that they did. With [sharing] scriptClasses off the server refused that order (finding 184), so whoever played there
// before the switch has a dead actor for good, a quest that cannot go on, and in the Rite a curse that nothing lifts. The same
// is left when a page goes away between the order and the rise.
//
// So: the quest still waits for a further death, and the actor has been dead for the character for WAIT_MS while they were
// there: the order is given again, as their own script gives it. Its next death is counted by the script as always. Once for
// each actor and visit, since their page is there for the next one. A rise is shared with the friends beside them who share
// the death, so never while it was the last one for one of those: theirs would stand up again as well.
// Finding 2666: and never while a window is open on their page. Those scripts do nothing then, so the 15 s ran out before the
// script had read the death, and the rise took it away: one death more was asked for.
import { log } from '../log';
import type { PlayerDoc } from '../persist/playerstore';
import type { Player } from './players';
import { cellsVisible } from './movement';
import type { JsLike } from '../proto/lser';

interface Rise {
  quest: string; from: number; until: number; cell: string; recs: readonly string[]; script: string;
  /** Has it died for the last time? `vars`: the character's own locals of the actor, `kills`: their count of its record. */
  last(vars: Record<string, number> | undefined, kills: number): boolean;
  after: readonly { kind: string; args: Record<string, JsLike> }[];
}
const FIGHT = { kind: 'combat', args: { on: true, target: 'player' } } as const;
const RISES: readonly Rise[] = [
  { quest: 'co_10', from: 10, until: 30, cell: '-24,19', recs: ['bm_spriggan_co1', 'bm_spriggan_co2', 'bm_spriggan_co3', 'bm_spriggan_co4'], script: 'colonyspriggan',
    // Her script's own count, where their page has filed it; else the deaths counted for them, struck by them or a friend beside.
    last: (vars, kills) => (Object.entries(vars ?? {}).find(([k]) => k.toLowerCase() === 'deathvar')?.[1] ?? kills) >= 3, after: [FIGHT] },
  { quest: 'bm_wolfgiver', from: 110, until: 120, cell: '-23,23', recs: ['wolfgiver_f_nord'], script: 'ritualtransform',
    last: (_vars, kills) => kills > 1, after: [{ kind: 'stat', args: { op: 'mod', stat: 'health', value: 250 } }, { kind: 'werewolf', args: { on: true } }, FIGHT] },
];

export interface LeftDeadDeps {
  online(): Iterable<Player>;
  doc(charId: string): PlayerDoc | undefined;
  /** The refs of that record the game files place in the cell. */
  refs(cellKey: string, recordId: string): string[];
  dead(charId: string, cellKey: string, refKey: string): boolean;
  /** Is a window open on their page (their scripts stand still)? */
  inMenu?(p: Player): boolean;
  /** The friends beside them for whom the actor would rise too. */
  sharers(charId: string, cellKey: string, refKey: string): Iterable<string>;
  /** Their script's order, by the same road as from their page. */
  order(p: Player, cellKey: string, refKey: string, kind: string, args: Record<string, JsLike>, script: string): void;
}

export class LeftDead {
  static WAIT_MS = 15_000;
  /** "charId session refKey" -> since when they stand by the dead actor. */
  private readonly since = new Map<string, number>();
  /** "charId session refKey" of an order given in this visit. */
  private readonly given = new Set<string>();
  constructor(private readonly deps: LeftDeadDeps) {}

  /** The 2 s pass. */
  sweep(now = Date.now()): void {
    const here = new Set<string>(), visiting = new Set<string>();
    for (const p of this.deps.online()) {
      if (p.system === true || p.bot === true || p.inChargen === true) continue;
      for (const r of RISES) {
        if (!cellsVisible(p.cellKey, r.cell)) continue;
        const doc = this.deps.doc(p.charId);
        const stage = Math.max(0, ...Object.entries(doc?.journal ?? {}).filter(([q]) => q.toLowerCase() === r.quest).map(([, i]) => i));
        if (!doc || stage < r.from || stage >= r.until) continue;
        for (const rec of r.recs) for (const refKey of this.deps.refs(r.cell, rec)) {
          const k = `${p.charId} ${p.id} ${refKey}`;
          visiting.add(k);
          if (this.given.has(k) || !this.deps.dead(p.charId, r.cell, refKey)) continue;
          const last = (d: PlayerDoc | undefined): boolean => d !== undefined && r.last(d.memberVars?.[r.cell]?.[refKey], d.kills?.[rec] ?? 0);
          if (last(doc) || [...this.deps.sharers(p.charId, r.cell, refKey)].some((c) => last(this.deps.doc(c)))) continue;
          here.add(k);
          const at = this.since.get(k);
          if (at === undefined || this.deps.inMenu?.(p) === true) { this.since.set(k, now); continue; }
          if (now - at < LeftDead.WAIT_MS) continue;
          this.given.add(k);
          const script = r.script === 'colonyspriggan' ? `colonyspriggan${rec.at(-1)}` : r.script;
          log('info', 'quest.risen_late', { from: p.name, cellKey: r.cell, key: refKey, rec, quest: r.quest, stage });
          for (const o of [{ kind: 'resurrect', args: {} }, ...r.after]) this.deps.order(p, r.cell, refKey, o.kind, { ...o.args, order: true }, script);
        }
      }
    }
    for (const k of this.since.keys()) if (!here.has(k)) this.since.delete(k);
    for (const k of this.given) if (!visiting.has(k)) this.given.delete(k);
  }
}
