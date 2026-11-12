// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-322 (H1/H2): IS THIS CURE ONE THE SERVER SAW A REASON FOR?
//
// Since OT3-300 a client's report that an attribute's damage FELL, or that a spell left its book,
// is sent to the peer as a cure of the avatar (AvatarRestore `ad` / `cure`). Unchecked, a
// modified client cleared attribute damage and stripped diseases mid-fight at will. A cure now
// needs a CAUSE the server saw for that player within CURE_CAUSE_MS:
//   effect    the client's own active-spell add was accepted and relayed to the peer (a potion,
//             a spell or a scroll it used on itself: PlayerActiveSpells);
//   item      an item left the inventory in a declaration (a potion drunk: PlayerInventory);
//   cast      magicka was spent (a spell cast: PlayerStatsDynamic);
//   rest      a rest of at least an hour (WorldTimeRequest reason=rest);
//   level     a level-up (PlayerLevel);
//   quest     a journal write (JournalEntry: a quest script or dialogue result ran);
//   dialogue  a dialogue result touched a world object ("@dialogue:" ScriptEffect/ObjectEnabled).
// HONEST PATHS THE SERVER CANNOT MATCH: a shrine activation, a temple/healer cure bought in
// dialogue that writes no journal and touches no object, a quest script's RestoreAttribute /
// RemoveSpell with no journal write, the console. That is why [limits] cureCheck defaults to
// `observe` (counted + logged, applied) and `enforce` refuses them.
// ALWAYS ENFORCED, whatever the mode:
//   combat    an attribute cure while the player was hurt on the peer (an hp fall, an effect the
//             world landed on the avatar, or that attribute's damage rising) inside COMBAT_MS,
//             with no relayed `effect` cause: curing mid-fight needs a potion/spell the peer was
//             told about. (The relayed effect is applied by the peer itself, so the `ad` cure is
//             only the bookkeeping of something the peer already did.)
//   budget    more than CURE_BUDGET cures of one attribute per CURE_BUDGET_WINDOW_MS.
//   protected (H2, spells) a spell the client did not add itself and that no cure effect can
//             remove (curses, abilities, vampirism, lycanthropy, corprus): see spellprovenance.
import { log } from '../log';
import { metrics } from '../metrics';
import type { Player } from './players';

export type CureCheckMode = 'observe' | 'enforce';
export type CureCause = 'effect' | 'item' | 'cast' | 'rest' | 'level' | 'quest' | 'dialogue';

export const CURE_CAUSE_MS = 20_000;
export const COMBAT_MS = 5_000;
export const CURE_BUDGET = 4;
export const CURE_BUDGET_WINDOW_MS = 60_000;
const LOG_EVERY_MS = 10_000;

interface State {
  causes: Map<CureCause, number>;
  hitAt?: number;
  attrHitAt: Map<string, number>;
  budget: Map<string, { at: number; n: number }>;
  loggedAt?: number;
  suppressed: number;
}
const states = new WeakMap<Player, State>();
const stateOf = (p: Player): State => {
  let s = states.get(p);
  if (!s) states.set(p, (s = { causes: new Map(), attrHitAt: new Map(), budget: new Map(), suppressed: 0 }));
  return s;
};

export const cureCheck = {
  mode: 'observe' as CureCheckMode,
  now: () => Date.now(),

  noteCause(p: Player, kind: CureCause): void { stateOf(p).causes.set(kind, this.now()); },
  /** The player was hurt on the peer (hp fell, or the world landed an effect on the avatar). */
  noteHit(p: Player): void { stateOf(p).hitAt = this.now(); },
  /** This attribute's damage rose on the record (the peer's Damage Attribute coming back). */
  noteAttrHit(p: Player, attr: string): void {
    const s = stateOf(p);
    s.attrHitAt.set(attr, this.now());
    if (s.attrHitAt.size > 64) s.attrHitAt.clear();
  },

  /** The causes seen within CURE_CAUSE_MS. */
  causes(p: Player): CureCause[] {
    const now = this.now();
    return [...stateOf(p).causes].filter(([, at]) => now - at <= CURE_CAUSE_MS).map(([k]) => k);
  },

  /** H1: may this attribute's damage fall? accept = send the cure; false = drop and correct back. */
  attr(p: Player, attr: string): { accept: boolean; why: string } {
    const s = stateOf(p);
    const now = this.now();
    const causes = this.causes(p);
    const relayed = causes.includes('effect');
    const lastHit = Math.max(s.hitAt ?? -Infinity, s.attrHitAt.get(attr) ?? -Infinity);
    if (now - lastHit <= COMBAT_MS && !relayed) return this.refuse(p, 'attr_combat', { attr, causes });
    const b = s.budget.get(attr);
    const n = b && now - b.at <= CURE_BUDGET_WINDOW_MS ? b.n : 0;
    if (n >= CURE_BUDGET) return this.refuse(p, 'attr_budget', { attr, n });
    if (causes.length === 0) {
      if (this.mode === 'enforce') return this.refuse(p, 'attr_nocause', { attr });
      this.count(p, 'attr_nocause_observed', { attr });
    }
    s.budget.set(attr, { at: n > 0 ? b!.at : now, n: n + 1 });
    if (s.budget.size > 64) s.budget.clear();
    return { accept: true, why: causes.join(',') || 'observed' };
  },

  /** H2: may this curable spell (a common disease or blight) leave the book? */
  spell(p: Player, id: string): { accept: boolean; why: string } {
    const causes = this.causes(p);
    if (causes.length > 0) return { accept: true, why: causes.join(',') };
    if (this.mode === 'enforce') return this.refuse(p, 'spell_nocause', { spell: id });
    this.count(p, 'spell_nocause_observed', { spell: id });
    return { accept: true, why: 'observed' };
  },

  /** H2: a spell no bare declaration may remove. Always refused. */
  protectedSpell(p: Player, id: string): void { this.refuse(p, 'spell_protected', { spell: id }); },

  refuse(p: Player, kind: string, detail: Record<string, unknown>): { accept: false; why: string } {
    this.count(p, kind, detail);
    return { accept: false, why: kind };
  },
  count(p: Player, kind: string, detail: Record<string, unknown>): void {
    metrics.cureRefused.inc({ kind });
    const s = stateOf(p);
    const now = this.now();
    if (s.loggedAt !== undefined && now - s.loggedAt < LOG_EVERY_MS) { s.suppressed++; return; }
    log('warn', 'state.cure_refused', { kind, player: p.name, account: p.accountKey, mode: this.mode,
      ...(s.suppressed > 0 ? { suppressed: s.suppressed } : {}), ...detail });
    s.loggedAt = now;
    s.suppressed = 0;
  },
};
