// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-322 (H1/H2): IS THIS CURE ONE THE SERVER SAW A REASON FOR?
//
// Since OT3-300 a client's report that an attribute's damage FELL, or that a spell left its book,
// is sent to the peer as a cure of the avatar (AvatarRestore `ad` / `cure`). Unchecked, a
// modified client cleared attribute damage and stripped diseases mid-fight at will. A cure now
// needs a CAUSE the server saw for that player within CURE_CAUSE_MS, and the cause has to be one
// that could cure THAT thing: it carries the magic effects it applied ([effect, attribute]
// pairs from the content table, tools/gen-content-table.mjs):
//   effect    the client's own active-spell add was accepted and relayed to the peer (a potion,
//             a spell or a scroll it used on itself: PlayerActiveSpells; the record's effects at
//             the indexes the add names);
//   item      an item left the inventory in a declaration (a potion drunk, a scroll read, an
//             ingredient eaten: PlayerInventory; that item's effects);
//   charge    an enchanted item's charge fell (cast on use: PlayerInventory itemStates);
//   cast      magicka was spent (PlayerStatsDynamic), with the effects of the spells the player
//             pressed cast on just before (CombatCast);
//   activate  the player activated an object whose script casts at the player (a shrine, an
//             altar, a standing stone: ObjectActivated) -- OT3-949: the content ref the server
//             knows (blessing-refs.json), in the named cell and in reach, with the effects of the
//             spells THAT ref casts; never the client's `rid`;
//   dialogue  the player is (or just was) in conversation with a speaker whose dialogue results
//             cast at or remove a spell from the player (a healer's cure, a Temple/Cult blessing
//             bought in dialogue), or a dialogue result touched an object (ScriptEffect
//             `@dialogue:`) -- OT3-951: the speaker is the NPC the server knows the player talks
//             to (DialogueLock's granted ref: speaker-refs.json, in its cell; a net actor the
//             holder placed), never the client's `rid` or the `@dialogue:<speaker>` it names;
//   rest      a rest of at least an hour (WorldTimeRequest reason=rest) -- OT3-947: it cures
//             NOTHING. The engine's rest restores health, magicka and fatigue only
//             (actors.cpp Actors::rest / restoreDynamicStats), and a level-up raises bases and
//             health without touching damage (actorutil.cpp applyLevelup, npcstats.cpp levelUp;
//             AttributeValue::setBase keeps mDamage). Both were "any attribute" (and, by the
//             causes-only fallback, any disease) for CURE_CAUSE_MS: a free cure of everything
//             after any rest or level-up, under enforce too. They are still noted (progresscheck
//             reads `level`), but never judged. What a rest really cures is a running Restore
//             effect fast-forwarded through the hours (adjustMagicEffects), which then ends in the
//             same frame: the effect's own cause, kept ENDED_MS past its removal (below);
//   level     a level-up (PlayerLevel): the same -- noted, never a cure;
//   quest     a journal write (JournalEntry: a quest script or dialogue result ran): anything;
//   equip     (OT3-946) an item worn whose enchantment is CONSTANT and cures (a self-made Restore
//             Strength ring): it heals every second while worn, and the engine never reports an
//             equipment effect as an active spell (identity.lua snapActive skips fromEquipment), so
//             the worn set (PlayerEquipment, only items the pack holds) is a standing cause; valid
//             mid-fight (the avatar wears the same item). Kept ENDED_MS after it comes off;
//   transform (OT3-328) a lycanthrope's werewolf form changed (PlayerAppearance isWerewolf):
//             any attribute -- the engine's setWerewolf saves or restores the stats with the damage
//             cleared (actorutil.cpp applyWerewolfStats / restoreWerewolfStats), on the avatar too.
// OT3-328: STANDING CAUSES. A relayed effect is a cause for as long as it RUNS, not only for
// CURE_CAUSE_MS after its add: vanilla's "Restore <Attribute>" spells last 30 s, a brewed or
// spellmade Restore longer, and the damage falls every second of it. Every effect add the server
// relays (the client's own, PlayerActiveSpells) or sees landed by the world (the peer's
// AvatarEffectsBatch: a companion's or another player's Restore or Cure on the avatar) stands
// until its removal, for at most STANDING_MS. A shrine's activation (an object whose script
// casts a cure at the player) stands ACTIVATE_CURE_MS: its blessing is two message boxes after
// the activation (shrineTemple: "donate?", then "which blessing?").
// OT3-947: an effect that ENDS still explains a cure reported up to ENDED_MS later: its last tick
// and its removal fall in one frame (a rest fast-forwards a running Restore to its end), and the
// removal rides the 0.5 s active diff while the damage rides the 1 s attribute report.
// A cause whose effects the table does not know (an older table, an unknown or custom id) is
// "causes only": it matches anything, as before the table carried effects.
//
// WHAT IS REFUSED. Always, whatever the mode:
//   combat    an attribute cure while the player was hurt on the peer (an hp fall, an effect the
//             world landed on the avatar, or that attribute's damage rising) inside COMBAT_MS,
//             without a relayed `effect` cause that restores that attribute, or (OT3-278
//             false-positives F6) a potion drunk whose effects restore it: an instant Restore
//             potion may never show up as an active spell. An item the table cannot describe
//             explains a mid-fight cure only when no effect table is loaded at all;
//   protected (H2, spells) a curse, ability, vampirism, lycanthropy (not their blood disease: 1783) or corprus a bare
//             declaration removes (playerstate.ts spellRemovable; only a journal write lets one go).
// In `enforce` also: a cure with no cause (`*_nocause`) or only causes that cure something else
// (`*_mismatch`: a Restore Strength for an Agility cure, a Restore effect for a disease). In
// `observe` those are counted as `*_observed` and applied.
// BUDGET (OT3-496: counted, never refused under observe): more than CURE_BUDGET cures of one
// attribute per CURE_BUDGET_WINDOW_MS that no cause explains is `attr_budget_observed` under
// observe (the cure lands: observe must never undo honest play) and `attr_budget` under enforce.
// F6: a cure with a MATCHED cause never counts: five 10-point Restore potions for a 50-point
// drain all land; a timed Restore lowers damage every second.
// ORDER: a cause can land after the cure it explains (the inventory diff is 2 s, the attribute
// report 1 s), so an unmatched cure under enforce -- and a mid-fight one in either mode -- waits
// up to CURE_GRACE_MS for its cause before it is refused (`check` with `later`; `sweep`).
//
// INVARIANT: THIS MODULE CLASSIFIES, IT NEVER GRANTS. A cause report changes nothing by itself:
// it only lets a client's OWN declared fall (bounded by what the record held) through. No cause
// adds an item, a stat, a spell or an effect anywhere. (test/curecheck.test.ts asserts it.)
import { log } from '../log';
import { metrics } from '../metrics';
import type { Player } from './players';
import { refusals } from './refusals';

export type CureCheckMode = 'observe' | 'enforce';
export type CureCause = 'effect' | 'item' | 'charge' | 'cast' | 'activate' | 'dialogue' | 'rest' | 'level' | 'quest' | 'transform' | 'equip';
/** [magic effect index, attribute index or -1]; ESM order (components/esm3/loadmgef.cpp). */
export type Eff = [number, number];

export const EFFECT = {
  CureCommonDisease: 69, CureBlightDisease: 70, CureCorprusDisease: 71, CurePoison: 72, CureParalyzation: 73,
  RestoreAttribute: 74, RestoreHealth: 75, RestoreMagicka: 76, RestoreFatigue: 77, RestoreSkill: 78, RemoveCurse: 100,
} as const;
// OpenMW Lua's attribute ids, in ESM index order.
export const ATTRS = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'];
// A custom (spellmaker / enchanting) record's effects name ids as strings (world.lua EFFECT_FIELDS).
const EFFECT_BY_NAME: Record<string, number> = Object.assign(Object.create(null), {
  curecommondisease: 69, cureblightdisease: 70, curecorprusdisease: 71, curepoison: 72, cureparalyzation: 73,
  restoreattribute: 74, restorehealth: 75, restoremagicka: 76, restorefatigue: 77, restoreskill: 78, removecurse: 100,
  levitate: 10, dispel: 57, // finding 965 (combat.ts FRIENDS_ONLY)
});

export const CURE_CAUSE_MS = 20_000;
export const COMBAT_MS = 5_000;
export const CURE_BUDGET = 4;
export const CURE_BUDGET_WINDOW_MS = 60_000;
export const CURE_GRACE_MS = 3_000;
// Client-originated cause reports (activate, dialogue) are capped per kind: past it they are
// ignored (and counted as cause_capped). An honest player activates a shrine a few times a minute.
export const CAUSE_REPORT_CAP = 6;
export const CAUSE_REPORT_WINDOW_MS = 10_000;
// OT3-328: how long a running effect stands as a cause at most (a client that never sends the
// removal cannot keep one for the session), and how many stand at once per player.
export const STANDING_MS = 10 * 60_000;
const MAX_STANDING = 64;
// OT3-328: a shrine's (or altar's) activation, when its script cures something: its menus.
export const ACTIVATE_CURE_MS = 120_000;
// OT3-947: how long an ended running effect stays a cause (the reports' order, above).
export const ENDED_MS = CURE_GRACE_MS;
const MAX_CAUSES = 32;
const MAX_TALK_MS = 10 * 60_000; // a conversation "open" longer than this is a lost release
const LOG_EVERY_MS = 10_000;
const CAPPED_KINDS = new Set<CureCause>(['activate', 'dialogue']);
// Causes that heal attribute damage whatever it was (no effect list): a quest, a transformation.
const ANY_ATTR = new Set<CureCause>(['quest', 'transform']);
// OT3-947: noted, never a cure (the engine heals no damage on a rest or a level-up).
const NOT_A_CURE = new Set<CureCause>(['rest', 'level']);
const ANY_SPELL = new Set<CureCause>(['quest']);

/** What a cure takes away: an attribute's damage, or a curable spell (SPDT 2 blight, 3 disease). */
export type Need = { what: 'attr'; attr: string } | { what: 'spell'; id: string; t?: number };

interface Cause { kind: CureCause; at: number; effects?: Eff[]; ttl?: number }
interface Pending { need: Need; combat: boolean; at: number; later: { accept(): void; refuse(): void } }
interface Observing { need: Need; at: number }
interface State {
  causes: Cause[];
  hitAt?: number;
  attrHitAt: Map<string, number>;
  budget: Map<string, { at: number; n: number }>;
  reports: Map<CureCause, { at: number; n: number }>;
  pending: Map<string, Pending>;
  observing: Map<string, Observing>; // OT3-732: observe-mode cures whose count waits for a late cause
  talk?: { at: number; effects?: Eff[] };
  lastTalk?: { at: number; effects?: Eff[] }; // OT3-951: the conversation that just closed
  standing: Map<string, { at: number; effects: Eff[] }>; // OT3-328: running effects, by instance key
  equipped?: Eff[]; // OT3-946: the cure effects of the constant enchantments worn now
  loggedAt?: number;
  suppressed: number;
}
const states = new WeakMap<Player, State>();
const withPending = new Set<Player>();
const stateOf = (p: Player): State => {
  let s = states.get(p);
  if (!s) states.set(p, (s = { causes: [], attrHitAt: new Map(), budget: new Map(), reports: new Map(), pending: new Map(), observing: new Map(), standing: new Map(), suppressed: 0 }));
  return s;
};

/** A custom record's effects (RecordStore data: { effects: [{ id, affectedAttribute }] }), or undefined. */
export function customEffects(data: unknown): Eff[] | undefined {
  const fx = (data as { effects?: unknown } | undefined)?.effects;
  if (!Array.isArray(fx)) return undefined;
  return fx.map((e: { id?: unknown; affectedAttribute?: unknown }) => {
    const eff = typeof e?.id === 'string' ? EFFECT_BY_NAME[e.id.toLowerCase()] ?? -2 : -2;
    const a = typeof e?.affectedAttribute === 'string' ? ATTRS.indexOf(e.affectedAttribute.toLowerCase()) : -1;
    return [eff, a] as Eff;
  });
}

// OT3-328: the effects that can explain a cure (a standing cause keeps only these).
const CURE_EFFECTS = new Set<number>([EFFECT.CureCommonDisease, EFFECT.CureBlightDisease, EFFECT.RestoreAttribute, EFFECT.RemoveCurse]);
const ttlOf = (c: Cause): number => c.ttl ?? CURE_CAUSE_MS;

function matches(c: Cause, need: Need): boolean {
  if (need.what === 'attr') {
    if (ANY_ATTR.has(c.kind)) return true;
    if (!c.effects) return true; // causes-only fallback
    const ai = ATTRS.indexOf(need.attr);
    return c.effects.some(([e, a]) => e === EFFECT.RestoreAttribute && (a === ai || a < 0));
  }
  if (ANY_SPELL.has(c.kind)) return true;
  if (!c.effects) return true;
  const want = need.t === 3 ? [EFFECT.CureCommonDisease] : need.t === 2 ? [EFFECT.CureBlightDisease]
    : [EFFECT.CureCommonDisease, EFFECT.CureBlightDisease];
  return c.effects.some(([e]) => want.includes(e as 69 | 70));
}

export const cureCheck = {
  mode: 'observe' as CureCheckMode,
  now: () => Date.now(),
  // Content lookups (server.ts wires the ContentTable and RecordStore). Absent = no table:
  // every cause is "causes only".
  effectsOf: undefined as ((id: string) => Eff[] | undefined) | undefined,
  dialogueEffects: undefined as ((speaker: string) => Eff[] | undefined) | undefined,
  /**
   * OT3-951: the record id of the speaker the player really talks to -- the ref a DialogueLock was
   * granted for, as the SERVER knows it (server.ts: a placed NPC of speaker-refs.json whose content
   * cell, or the holder's actor stream, is the named cell; a net actor the holder placed). undefined
   * = not a speaker with results of its own: only the any-speaker results ('*') count.
   */
  speakerOf: undefined as ((cellKey: string, refKey: string) => string | undefined) | undefined,
  /** OT3-946: an item's effects when its enchantment is constant (content table or custom record); else undefined. */
  constantEffectsOf: undefined as ((itemId: string) => Eff[] | undefined) | undefined,

  /** The effects of these spells/items (union); undefined when any one is unknown to the table. */
  effectsOfIds(ids: Iterable<string>): Eff[] | undefined {
    if (!this.effectsOf) return undefined;
    const out: Eff[] = [];
    for (const id of ids) {
      const e = this.effectsOf(id);
      if (!e) return undefined;
      out.push(...e);
    }
    return out;
  },

  /** A cause the server saw. `effects` undefined = unknown (matches anything). Never grants. */
  noteCause(p: Player, kind: CureCause, effects?: Eff[], ttl?: number): void {
    const s = stateOf(p);
    const now = this.now();
    if (CAPPED_KINDS.has(kind)) {
      const r = s.reports.get(kind);
      const n = r && now - r.at <= CAUSE_REPORT_WINDOW_MS ? r.n : 0;
      if (n >= CAUSE_REPORT_CAP) { metrics.cureRefused.inc({ kind: 'cause_capped' }); return; }
      s.reports.set(kind, { at: n > 0 ? r!.at : now, n: n + 1 });
    }
    const c: Cause = effects ? { kind, at: now, effects: effects.slice(0, 64) } : { kind, at: now };
    if (ttl !== undefined && ttl > CURE_CAUSE_MS) c.ttl = ttl;
    s.causes = s.causes.filter((x) => now - x.at <= ttlOf(x));
    s.causes.push(c);
    while (s.causes.length > MAX_CAUSES) s.causes.shift();
    this.recheck(p, s);
  },
  /**
   * OT3-328: a running effect the server relayed or saw land on the avatar (`key` its instance),
   * a cause until dropActive (at most STANDING_MS). Only its cure effects are kept; an effect
   * list the table cannot describe stands for nothing (the add itself was noted as a cause).
   */
  noteActive(p: Player, key: string, effects: Eff[] | undefined): void {
    if (!effects) return;
    const cures = effects.filter(([e]) => CURE_EFFECTS.has(e));
    if (cures.length === 0) return;
    const s = stateOf(p);
    if (!s.standing.has(key) && s.standing.size >= MAX_STANDING) return;
    s.standing.set(key, { at: this.now(), effects: cures.slice(0, 64) });
    this.recheck(p, s);
  },
  /** OT3-328: that effect ended (expired, dispelled, cured). OT3-947: its cure effects stay a cause ENDED_MS. */
  dropActive(p: Player, key: string): void {
    const s = states.get(p);
    const a = s?.standing.get(key);
    if (!s || !a) return;
    s.standing.delete(key);
    const now = this.now();
    s.causes = s.causes.filter((x) => now - x.at <= ttlOf(x));
    s.causes.push({ kind: 'effect', at: now, effects: a.effects, ttl: ENDED_MS });
    while (s.causes.length > MAX_CAUSES) s.causes.shift();
  },
  standingCount(p: Player): number { return stateOf(p).standing.size; },
  /**
   * OT3-946: the items the player now wears (the server's checked set). Their constant cure
   * effects stand as an `equip` cause until the next set; what came off stays ENDED_MS.
   */
  noteEquipped(p: Player, itemIds: Iterable<string>): void {
    const fx: Eff[] = [];
    if (this.constantEffectsOf) {
      for (const id of itemIds) for (const e of this.constantEffectsOf(id) ?? []) if (CURE_EFFECTS.has(e[0])) fx.push(e);
    }
    const s = states.get(p) ?? (fx.length > 0 ? stateOf(p) : undefined);
    if (!s) return;
    const was = s.equipped;
    s.equipped = fx.length > 0 ? fx.slice(0, 64) : undefined;
    if (was && JSON.stringify(was) !== JSON.stringify(s.equipped)) {
      const now = this.now();
      s.causes = s.causes.filter((x) => now - x.at <= ttlOf(x));
      s.causes.push({ kind: 'equip', at: now, effects: was, ttl: ENDED_MS });
      while (s.causes.length > MAX_CAUSES) s.causes.shift();
    }
    if (s.equipped) this.recheck(p, s);
  },
  /** The player was hurt on the peer (hp fell, or the world landed an effect on the avatar). */
  noteHit(p: Player): void { stateOf(p).hitAt = this.now(); },
  /** This attribute's damage rose on the record (the peer's Damage Attribute coming back). */
  noteAttrHit(p: Player, attr: string): void {
    const s = stateOf(p);
    s.attrHitAt.set(attr, this.now());
    if (s.attrHitAt.size > 64) s.attrHitAt.clear();
  },

  /** The kinds of the causes seen within CURE_CAUSE_MS. */
  causes(p: Player): CureCause[] {
    return [...new Set(this.live(p).map((c) => c.kind))];
  },
  live(p: Player): Cause[] {
    const now = this.now();
    const s = stateOf(p);
    const out = s.causes.filter((c) => now - c.at <= ttlOf(c));
    for (const [key, a] of s.standing) {
      if (now - a.at > STANDING_MS) { s.standing.delete(key); continue; }
      out.push({ kind: 'effect', at: now, effects: a.effects });
    }
    if (s.equipped) out.push({ kind: 'equip', at: now, effects: s.equipped });
    // An open conversation is a standing dialogue cause (a result can run at any point in it).
    if (s.talk && now - s.talk.at <= MAX_TALK_MS) out.push(s.talk.effects ? { kind: 'dialogue', at: now, effects: s.talk.effects } : { kind: 'dialogue', at: now });
    return out;
  },

  /**
   * The player's conversation (DialogueLock): `speaker` = the record id the SERVER knows they now
   * talk to (speakerOf; '' = none with results of its own), its dialogue results' effects plus
   * every speaker's; undefined = the window closed (a cause for CURE_CAUSE_MS more: a result's
   * effect is reported after the window shuts). OT3-951: never the client's `rid` -- a modified
   * client talked to a guard, named `divayth fyr`, and had every disease cure for the conversation.
   */
  noteTalk(p: Player, speaker: string | undefined): void {
    const s = stateOf(p);
    if (speaker === undefined) {
      if (s.talk) {
        const fx = s.talk.effects;
        s.talk = undefined;
        s.lastTalk = { at: this.now(), ...(fx ? { effects: fx } : {}) };
        this.noteCause(p, 'dialogue', fx);
      }
      return;
    }
    s.talk = { at: this.now(), effects: this.dialogueEffects?.(speaker) };
    s.lastTalk = undefined;
    this.noteCause(p, 'dialogue', s.talk.effects);
  },
  /**
   * OT3-951: a dialogue result ran (ScriptEffect `@dialogue:<speaker>`): a cause with the effects
   * of the conversation the server knows -- the open one, or the one that closed within
   * CURE_CAUSE_MS (a result's effect lands after the window shuts) -- else only the any-speaker
   * results. The speaker the client names in the script is never read.
   */
  noteDialogueResult(p: Player): void {
    const s = stateOf(p);
    const now = this.now();
    const fx = s.talk && now - s.talk.at <= MAX_TALK_MS ? s.talk.effects
      : s.lastTalk && now - s.lastTalk.at <= CURE_CAUSE_MS ? s.lastTalk.effects
        : this.dialogueEffects?.('');
    this.noteCause(p, 'dialogue', fx);
  },
  /**
   * The player activated an object. OT3-949: `casts` is what the SERVER knows that object's script
   * casts at the player -- the spells of the content ref the player really activated
   * (blessing-refs.json via blessings.castsOf, the ref in the named cell and in reach: quests.ts
   * activated). Never the client's `rid`: a modified client activated a barrel, named a shrine's
   * record, and had the shrine's cures (every Restore Attribute, Cure Disease) for
   * ACTIVATE_CURE_MS. undefined = not an object the table lists (or no such table): a cause that
   * matches nothing (and still counts against the report cap). OT3-328: one that cures stands
   * through its menus, and cures only what its spells do.
   */
  noteActivate(p: Player, casts: readonly string[] | undefined): void {
    if (!this.effectsOf) { this.noteCause(p, 'activate'); return; }
    const fx = casts && casts.length > 0 ? this.effectsOfIds(casts) : [];
    this.noteCause(p, 'activate', fx, fx?.some(([e]) => CURE_EFFECTS.has(e)) ? ACTIVATE_CURE_MS : undefined);
  },

  /**
   * May this cure go through? 'accept' = now; 'refuse' = never (correct the client back);
   * 'pending' = only with `later`: it waits CURE_GRACE_MS for a cause, then `later.accept()` or
   * `later.refuse()` runs. A key already pending is replaced (keeping its start).
   */
  check(p: Player, key: string, need: Need, later?: Pending['later']): 'accept' | 'refuse' | 'pending' {
    const s = stateOf(p);
    const now = this.now();
    const live = this.live(p);
    let combat = false;
    if (need.what === 'attr') {
      const lastHit = Math.max(s.hitAt ?? -Infinity, s.attrHitAt.get(need.attr) ?? -Infinity);
      combat = now - lastHit <= COMBAT_MS;
      // A cure a cause explains is not budgeted: a Restore Attribute with a duration lowers the
      // damage every second, one report each, and five retail Restore potions in a row each
      // have their cause (integration of OT3-322 with false-positives F6: MATCHED, not only a
      // cause with known effects). The budget is for the rest (an unmatched cure under observe).
      if (this.judge(need, combat, live) !== 'ok') {
        const b = s.budget.get(need.attr);
        const n = b && now - b.at <= CURE_BUDGET_WINDOW_MS ? b.n : 0;
        // OT3-496: observe never undoes a cure -- an overrun is counted (attr_budget_observed),
        // and the cure lands below. Under enforce an unexplained cure is refused anyway.
        if (n >= CURE_BUDGET && this.mode === 'enforce') { this.refuse(p, 'attr_budget', { attr: need.attr, n }); return 'refuse'; }
        if (n >= CURE_BUDGET) this.count(p, 'attr_budget_observed', { attr: need.attr, n });
      }
    }
    const verdict = this.judge(need, combat, live);
    if (verdict === 'ok') return this.accepted(p, need, live, false);
    const base = need.what === 'attr' ? 'attr' : 'spell';
    const why = combat ? `${base}_combat` : `${base}_${verdict}`;
    if (!combat && this.mode === 'observe') {
      // OT3-732 (s431 step 4): the cure lands now (observe never undoes one), but its COUNT waits
      // CURE_GRACE_MS for the cause like an enforce refusal does (ORDER above): the potion's
      // declaration and the attribute report go out on separate beats, and when both fall in one
      // frame the attribute goes first, so an honest Restore potion was counted `attr_nocause_observed`
      // -- a false refusal on the surface that decides when the check may enforce.
      if (later) {
        const had = s.observing.get(key);
        s.observing.set(key, { need, at: had?.at ?? now });
        withPending.add(p);
      } else this.count(p, `${why}_observed`, this.detail(need, live));
      return this.accepted(p, need, live, true);
    }
    if (later) {
      const had = s.pending.get(key);
      s.pending.set(key, { need, combat, at: had?.at ?? now, later });
      withPending.add(p);
      return 'pending';
    }
    this.refuse(p, why, this.detail(need, live));
    return 'refuse';
  },

  /** The causes that may explain a cure made mid-fight: a relayed effect, or (F6) a potion
   *  drunk -- with known effects when a table is loaded (they must then match, like any cause). */
  combatPool(live: Cause[]): Cause[] {
    // OT3-328: and a werewolf transformation (the engine clears the damage on the avatar too).
    // OT3-946: ...and a worn constant enchantment (the avatar wears it too).
    return live.filter((c) => c.kind === 'effect' || c.kind === 'transform' || c.kind === 'equip' || (c.kind === 'item' && (c.effects !== undefined || !this.effectsOf)));
  },

  /** The causes that may explain a cure: OT3-947 never a rest or a level-up. */
  curePool(combat: boolean, live: Cause[]): Cause[] {
    return (combat ? this.combatPool(live) : live).filter((c) => !NOT_A_CURE.has(c.kind));
  },

  precise(need: Need, combat: boolean, live: Cause[]): boolean {
    return this.curePool(combat, live).some((c) => (c.effects !== undefined || ANY_ATTR.has(c.kind)) && matches(c, need));
  },

  judge(need: Need, combat: boolean, live: Cause[]): 'ok' | 'nocause' | 'mismatch' {
    const pool = this.curePool(combat, live);
    if (pool.some((c) => matches(c, need))) return 'ok';
    return pool.length === 0 ? 'nocause' : 'mismatch';
  },

  accepted(p: Player, need: Need, live: Cause[], _observed: boolean): 'accept' {
    if (need.what === 'attr' && this.judge(need, false, live) !== 'ok') {
      const s = stateOf(p);
      const now = this.now();
      const b = s.budget.get(need.attr);
      const n = b && now - b.at <= CURE_BUDGET_WINDOW_MS ? b.n : 0;
      s.budget.set(need.attr, { at: n > 0 ? b!.at : now, n: n + 1 });
      if (s.budget.size > 64) s.budget.clear();
    }
    return 'accept';
  },

  recheck(p: Player, s: State): void {
    if (s.pending.size === 0 && s.observing.size === 0) return;
    const live = this.live(p);
    for (const [key, e] of [...s.observing]) if (this.judge(e.need, false, live) === 'ok') s.observing.delete(key); // OT3-732: explained after all
    for (const [key, e] of [...s.pending]) {
      if (this.judge(e.need, e.combat, live) !== 'ok') continue;
      s.pending.delete(key);
      this.accepted(p, e.need, live, false);
      e.later.accept();
    }
    if (s.pending.size === 0 && s.observing.size === 0) withPending.delete(p);
  },

  /** Refuse every cure that waited CURE_GRACE_MS for a cause (server.ts ticks it). */
  sweep(): void {
    const now = this.now();
    for (const p of [...withPending]) {
      const s = stateOf(p);
      for (const [key, e] of [...s.pending]) {
        if (now - e.at < CURE_GRACE_MS) continue;
        s.pending.delete(key);
        const live = this.live(p);
        const base = e.need.what === 'attr' ? 'attr' : 'spell';
        this.refuse(p, e.combat ? `${base}_combat` : `${base}_${this.judge(e.need, false, live)}`, this.detail(e.need, live));
        e.later.refuse();
      }
      // OT3-732: an observed cure no cause explained within the grace is counted now.
      for (const [key, e] of [...s.observing]) {
        if (now - e.at < CURE_GRACE_MS) continue;
        s.observing.delete(key);
        const live = this.live(p);
        const verdict = this.judge(e.need, false, live);
        if (verdict === 'ok') continue;
        this.count(p, `${e.need.what === 'attr' ? 'attr' : 'spell'}_${verdict}_observed`, this.detail(e.need, live));
      }
      if (s.pending.size === 0 && s.observing.size === 0) withPending.delete(p);
    }
  },
  pendingCount(p: Player): number { return stateOf(p).pending.size; },
  /** OT3-732: observed cures still waiting for a cause before they are counted. */
  observingCount(p: Player): number { return stateOf(p).observing.size; },

  detail(need: Need, live: Cause[]): Record<string, unknown> {
    return { ...(need.what === 'attr' ? { attr: need.attr } : { spell: need.id }), causes: [...new Set(live.map((c) => c.kind))] };
  },

  /** A live cause whose KNOWN effects include `eff` (no causes-only fallback). */
  hasEffect(p: Player, eff: number): boolean {
    return this.live(p).some((c) => c.effects?.some(([e]) => e === eff) === true);
  },

  /** H2: a spell no bare declaration may remove. Always refused. */
  protectedSpell(p: Player, id: string): void { this.refuse(p, 'spell_protected', { spell: id }); },

  refuse(p: Player, kind: string, detail: Record<string, unknown>): void {
    this.count(p, kind, detail);
    refusals.refuse(p, `cure_${kind}`, 'no_cause_seen', { client: false, detail }); // OT3-278: the client is corrected by SelfAttrDamage/SelfSpells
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
