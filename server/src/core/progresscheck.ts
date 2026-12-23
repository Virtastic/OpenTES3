// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// IS THIS PLAYER'S PROGRESSION AND SPELLBOOK PLAUSIBLE? OBSERVE ONLY (OT3-383, OT3-384).
//
// Skills, attributes, level and the spellbook are the client's own declarations. The server
// already budgets a stat's rate (playerstate.ts STAT_BUCKET_*) and refuses a multi-level jump, but
// nothing ties a level to the skill increases that earn it, an attribute rise to a level-up, or a
// retail spell id to a way of learning it. This module WATCHES those links and counts them; it
// never refuses (OT3-421: switch to enforce only after a playtest shows no false refusals).
//   level_ok / level_no_skill   a level-up with at least / fewer than 10 skill increases behind it
//                               (the server's own accepted skill rises this session, plus the
//                               stored levelProgress it first saw; misc-skill rises count too, so
//                               this is a LOWER bound on what an honest level-up needed).
//   attr_ok / attr_no_level     a base attribute rise within ATTR_LEVEL_MS of a level-up, or with
//                               a quest/dialogue/activate cause; without either.
//   progress_jump               one declaration moving levelProgress by more than PROGRESS_STEP.
//   spell_add (separate counter, result label): chargen | caused:<cause> | uncaused. A retail
//   spell id the client adds with no chargen, dialogue (vendor), quest, activate, item or level
//   cause seen in the last CURE_CAUSE_MS. The cause list is curecheck's.
// KNOWN LIMITS: a cheater who declares levelProgress 10 before its first skill rise passes the level
// check once per session (the baseline is the client's); the peer counting skill uses fixes that.
// [limits] progressCheck / spellCheck = "observe" counts and logs; "off" does nothing.
import { log } from '../log';
import { metrics } from '../metrics';
import type { Player } from './players';

export type ProgressCheckMode = 'observe' | 'off';
export const INCREASES_PER_LEVEL = 10;
export const ATTR_LEVEL_MS = 30_000;
export const PROGRESS_STEP = 5;
const LOG_EVERY_MS = 10_000;

interface State {
  base?: number; // stored levelProgress when first seen
  rises: number; // accepted whole skill points since the last level-up
  levelAt?: number;
  attrPending: { key: string; at: number }[];
  loggedAt?: number;
}
const states = new WeakMap<Player, State>();
const stateOf = (p: Player): State => {
  let s = states.get(p);
  if (!s) states.set(p, (s = { rises: 0, attrPending: [] }));
  return s;
};

export const progressCheck = {
  mode: 'observe' as ProgressCheckMode,
  spellMode: 'observe' as ProgressCheckMode,

  /** Stored levelProgress at first sight of the player (so a relog mid-level is not a flag). */
  seed(p: Player, storedProgress: number | undefined): void {
    const s = stateOf(p);
    if (s.base === undefined) s.base = storedProgress ?? 0;
  },

  /** Accepted skill points (the server's own deltas, after the budget). */
  noteSkillRise(p: Player, points: number): void {
    if (this.mode === 'off' || p.system === true || !(points > 0)) return;
    const s = stateOf(p);
    s.rises = Math.min(s.rises + points, 10_000);
  },

  /** A base attribute rise (not a `_damage` key) accepted from the client. */
  noteAttrRise(p: Player, key: string, causes: readonly string[], now = Date.now()): void {
    if (this.mode === 'off' || p.system === true) return;
    this.sweep(p, now);
    const s = stateOf(p);
    if ((s.levelAt !== undefined && now - s.levelAt <= ATTR_LEVEL_MS)
      || causes.some((c) => c === 'quest' || c === 'dialogue' || c === 'activate' || c === 'level' || c === 'item' || c === 'ability')) {
      metrics.progressCheck.inc({ kind: 'attr_ok' });
      return;
    }
    // the level-up may be declared a moment AFTER its attributes: judged by sweep()
    if (s.attrPending.length < 16) s.attrPending.push({ key, at: now });
  },

  /** Finding 191: a learned ability fortifying `key` explains its rise (it reaches the base). */
  explainAttr(p: Player, key: string): void {
    const s = states.get(p);
    if (!s) return;
    const before = s.attrPending.length;
    s.attrPending = s.attrPending.filter((a) => a.key !== key);
    for (let i = s.attrPending.length; i < before; i++) metrics.progressCheck.inc({ kind: 'attr_ok' });
  },

  /** Judge attribute rises whose level-up window has closed. */
  sweep(p: Player, now = Date.now()): void {
    if (this.mode === 'off') return;
    const s = states.get(p);
    if (!s) return;
    while (s.attrPending.length > 0 && now - s.attrPending[0]!.at > ATTR_LEVEL_MS) {
      const a = s.attrPending.shift()!;
      this.flag(p, s, 'attr_no_level', { attr: a.key });
    }
  },

  /** An ACCEPTED level rise from `from` to `to`. `left`: the count the same declaration still shows. Finding 1871: what
   *  a level-up does not use stays for the next one (25 stored increases are two levels in a row), at most what the
   *  client says is left and at most what this check itself saw beyond the ten. */
  noteLevelUp(p: Player, from: number, to: number, now = Date.now(), left = 0): void {
    if (this.mode === 'off' || p.system === true || !(to > from)) return;
    this.sweep(p, now);
    const s = stateOf(p);
    s.base ??= 0;
    const need = (to - from) * INCREASES_PER_LEVEL;
    const have = s.base + s.rises;
    s.levelAt = now;
    // attribute rises that came first are explained by this level-up
    for (const a of s.attrPending.splice(0)) if (now - a.at <= ATTR_LEVEL_MS) metrics.progressCheck.inc({ kind: 'attr_ok' });
    if (have >= need) metrics.progressCheck.inc({ kind: 'level_ok' });
    else this.flag(p, s, 'level_no_skill', { from, to, need, have });
    s.rises = 0;
    s.base = Math.max(0, Math.min(have - need, left));
  },

  /** A levelProgress declaration moved the stored counter by `delta`. */
  noteProgress(p: Player, delta: number): void {
    if (this.mode === 'off' || p.system === true) return;
    if (delta > PROGRESS_STEP) this.flag(p, stateOf(p), 'progress_jump', { delta });
  },

  /**
   * Retail spell ids the client added that the book did not hold. `causes` = curecheck's live
   * causes; `chargen` = the character has no stored level or is in character creation.
   */
  noteSpellAdd(p: Player, ids: readonly string[], causes: readonly string[], chargen: boolean): void {
    if (this.spellMode === 'off' || p.system === true || ids.length === 0) return;
    if (chargen) { metrics.spellAddCheck.inc({ result: 'chargen' }, ids.length); return; }
    const why = causes.find((c) => c === 'dialogue' || c === 'quest' || c === 'activate' || c === 'item' || c === 'level' || c === 'cast');
    if (why) { metrics.spellAddCheck.inc({ result: `caused:${why}` }, ids.length); return; }
    metrics.spellAddCheck.inc({ result: 'uncaused' }, ids.length);
    const s = stateOf(p);
    const now = Date.now();
    if (s.loggedAt !== undefined && now - s.loggedAt < LOG_EVERY_MS) return;
    s.loggedAt = now;
    log('info', 'state.spell_add_uncaused', { player: p.name, ids: ids.slice(0, 8).join(','), n: ids.length, mode: this.spellMode });
  },

  flag(p: Player, s: State, kind: 'level_no_skill' | 'attr_no_level' | 'progress_jump', what: Record<string, unknown>): void {
    metrics.progressCheck.inc({ kind });
    const now = Date.now();
    if (s.loggedAt !== undefined && now - s.loggedAt < LOG_EVERY_MS) return;
    s.loggedAt = now;
    log('info', 'state.progress_implausible', { player: p.name, kind, ...what, mode: this.mode });
  },
};
