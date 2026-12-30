// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-291: WHAT A CLIENT-CLASS SCRIPT ORDERS A PEER-OWNED ACTOR TO DO.
//
// With [sharing] scriptClasses on, a client-class script (it reads the player, the journal or a
// story global) runs only on its character's client, where every NPC the sim peer simulates is
// an AI-off puppet. An AiFollow, StartCombat, Cast, SetFight or SetHealth it issues there landed
// on the puppet, was overwritten by the holder's stream and never reached the actor that matters.
// The engine now withholds such an effect from the puppet (mwmp/puppets.hpp ordersPuppet) and
// reports it as a ScriptEffect with `args.order = true`; worldstate.ts hands those here, and an
// admitted one goes to the HOLDER of the cell as
//
//   ScriptOrder {ref|net, cellKey, kind, args, by = the reporting player's id, script?}
//
// which the peer applies to its authoritative actor with "player" = the reporter's avatar
// (scripts/mp/scriptorders.lua).
//
// Orders are per character by construction -- each character's client runs its own copy of the
// script -- so the rules here are about what one character may make a shared actor do:
//   - "player" is always the reporter: `by` is the sender's own id and a target naming another
//     player's body (a generated record) is refused. No order can turn an NPC on someone else.
//   - reach (the reporter sees the cell), a holder that is not the reporter, the ref present in
//     the reporter's phase (OT3-267), and per-kind argument bounds (a SetHealth order is never
//     lethal: a lethal health change is the kill path's, not an order).
//   - a follower / escort wanted by two characters: the first claim wins, through the same
//     follower-claim arbitration a recruit uses (worldstate.ts followedBy, OT3-118/119); the
//     second is refused and told (ScriptOrderRefused).
//   - repeats: the same order from the same character within ORDER_REPEAT_MS is dropped; an
//     order that does not depend on who issued it (AiTravel to a spot, SetFight 90) and that
//     another character already sent within that window is dropped too (one walk, not two).
//   - rate: per character per ref per kind, and per character overall.
//   - OT3-271: a follow / escort of a PHASE-RELEVANT NPC is not claimed on the shared actor: it
//     forks the NPC for the character (phase/escort.ts) and the copy follows them; a second
//     character gets their own. Any other order from a viewer whose world has a copy of the NPC
//     (an escort, a relocated NPC) reaches that copy (`vphase`), and a non-follow AI order on an
//     escorted NPC ends the escort (the NPC stays) instead of reaching anything.
//   - OT3-357: AiTravel / AiWander on a PHASE-RELEVANT NPC that reaches the shared original (no
//     copy of it in the reporter's world). Smallest safe rule that keeps quests working:
//       * an AiTravel whose destination is in ANOTHER exterior cell relocates the NPC for the
//         character instead (an at-rest `moved` fact at the destination, the same fact a quest's
//         PositionCell writes: relocate.ts stands a copy there for them, everyone else keeps the
//         original at its post). It arrives rather than walks; the quest's NPC is where the
//         script sent it. A refused or unwritten fact falls back to the shared order, as before.
//       * any other travel / wander (inside the cell: the NPC stays in reach of everyone) still
//         moves the shared original, but never out of another player's conversation: while a
//         different character talks to it the order waits (re-checked every ORDER_DEFER_STEP_MS)
//         and goes out when that conversation ends, or after ORDER_DEFER_MAX_MS (the ~2 min park
//         cap of DECISIONS-V2 OT3-413). The latest waiting order per NPC wins.
//   - Finding 1360: an AiTravel inside the cell gives the character their own copy of such an NPC (a
//     fork without a fight, phase/fork.ts), and the rest of the walk goes to it. One shared Fargoth
//     could not lead two watchers to his stump: each script pulled him off the other's route, every arrival
//     was told to both, and whoever talked to him held each leg for up to two minutes. The
//     rule above is what is left when the cell has no slot for another copy.
//   - OT3-902: an order on the actor's OWN condition (SetHealth / SetMagicka, AddSpell /
//     RemoveSpell, SetFight ..., Resurrect) that reaches the SHARED actor while humans fight it is
//     taken only from a character whose story agrees with the fight's. Each client runs its own
//     copy of the actor's script against its own character's story globals: B, whose
//     HeartDestroyed is 0, ran DagothUrCreature2's "keep alive" (SetHealth 1000, SetMagicka 1000,
//     the shields) on the one shared Dagoth Ur while A, whose Heart fell, fought him capped at
//     200. So when the order's script reads a story global (content-table scriptStoryGlobals) on
//     which the reporter differs from a fighter of the actor (who landed a blow on it lately; when
//     nobody has, the human it targets), and the reporter is not a fighter, the order is dropped
//     ('story_mismatch'). The same rule as the class table off (quests.ts OT3-670: the peer's copy
//     of the script runs on the fighter's value). A fighter's own copy is always taken, and with
//     nobody fighting it, nothing changes. Finding 698: a health, magicka or fatigue the script SETS
//     goes by the quest stages it asks for as well (Almalexia's SetHealth 3000 from a late friend).
//   - Finding 124: a RELATIVE stat order (ModHealth, ModRestoration ...) on one actor is a one-shot
//     of that actor, not of each client. The scripts issuing them gate the change on a local of the
//     actor (Vampire_Aundae/_Berne/_Quarra's `done`, Plague_Gedna's `doonce`, the spriggans'
//     `playonce`), and on a client that local is the client's: every friend whose client first sees
//     a clan vampire, and every relog or page reload, ran `ModRestoration 75` again, so the one
//     shared vampire climbed +75 per visit; Gedna Relvel gained level*800 health per arriving
//     client. Per (holder session, actor or copy, script, stat, |value|) the server keeps the net
//     sign of what it forwarded; an order is taken only while the net stays 0 or the first order's
//     sign (a bribe and its restore: -40 then +40, again for the next briber). Anything past that
//     is dropped ('mod_applied'). Finding 125 widens it to ModCurrent<stat> and the relative AI
//     settings (ModFight ...); dialogue results stay per line. The actor's death (resurrect:
//     spriggans) and a new holder session (fresh actors) forget it.
//   - OT3-900: an order from a script whose effect on other actors the server computes itself
//     (ashvampire: each ash vampire a character killed weakens THEIR Dagoth Ur, core/deathweakens.ts)
//     is dropped ('server_computed'): the weakening comes from the character's facts, not a copy of
//     the script that any witness of a vampire's death might run.
//   - Finding 188 (OT3-1673): a CALMING SetAlarm / SetFight (an absolute value below the shared
//     actor's) from a script that reads a story global, on a shared actor nobody is fighting, is
//     the reporter's own view of that actor, not a change of it ('private'): Tribunal's
//     karrodfightstopScript / helsethScript calm the King's guards and Helseth for the duellist
//     (karrodFightStart is theirs); a friend in the throne room is still reported, Helseth keeps
//     his Alarm for everyone, and the view ends with the duellist's session. worldstate.ts
//     privateAiOrder keeps it and rewrites the holder's Fight/Alarm beats for that one player.
//   - Finding 634: an order is a repeat only of the last thing asked of the actor. trackerScript stops
//     the Skaal's hunters while the player lags behind (AiWander 0) and then gives them the SAME
//     AiTravel; lookoutScript does it to Fargoth. Inside the ten seconds that was dropped and never
//     asked again, so they stood for good. For the kinds that set a state (AI package, combat, an
//     absolute AI setting) an order the character has asked for since asking for something else is
//     taken: it settles RETURN_SETTLE_MS first, so a script that flickers between two orders every
//     frame costs one, and over the minute's bound it waits instead of being lost. A friend's copy of
//     the script that runs a moment behind is still a repeat.
//   - Finding 625: a script that turns a PEACEFUL quest NPC hostile (SetFight 80 or more, no
//     StartCombat: girasScript on Giras Indaram's two brothers) turns it on its own character: the
//     NPC forks for them, as a StartCombat does (OT3-358), and the copy gets the order. On the
//     shared actor it was hostile to every player, and stayed so (the peer's snapshot keeps it).

import { msg } from '../l10n';
import { serverLine } from './chat';
import { str, type JsLike } from '../proto/lser';
import { objRefToJs, type ObjRef } from '../proto/ref';
import { cellsVisible, MAX_ABS_COORD } from './movement';
import { metrics } from '../metrics';
import { log } from '../log';
import type { WalkCopy } from './walkqueue';
import { orderedWalkEnd, type EscortOrder } from '../phase/walkend';
import type { Player } from './players';
import { guardedTimeout } from './beat';
import { BAR_OF, isBar } from './scriptmade';

const MAX_RECORD_ID = 64;
/** forkrule.lua HOSTILE_FIGHT: at or above this Fight an NPC attacks on sight. */
const HOSTILE_FIGHT = 80;
/** Finding 1454: scripts that make their actor stronger by an amount of the player's level (all three masters read: one). */
const BY_LEVEL = new Set(['plague_gedna']);

/** Every ScriptEffect kind that can arrive as an order. */
export const ORDER_KINDS = new Set(['ai', 'combat', 'aisetting', 'cast', 'spell', 'stat', 'resurrect', 'werewolf', 'drop', 'arm', 'face']);
/** The kinds that exist ONLY as orders (worldstate.ts SCRIPT_EFFECT_KINDS adds them). */
export const ORDER_ONLY_KINDS = ['aisetting', 'cast', 'spell', 'stat', 'resurrect', 'werewolf', 'drop', 'arm', 'face'] as const;

const AI_SETTINGS = new Set(['fight', 'flee', 'alarm', 'hello']);
const DYNAMIC_STATS = new Set(['health', 'magicka', 'fatigue']);
const MAX_STAT = 10_000;
// Finding 065: a client-class script's Set/Mod<Attribute> and Set/Mod<Skill> on a shared NPC
// (karrodScript, ColonyAssassin's Falco, mastriusScript), by the Lua stat id. Base values only.
export const BASE_STATS = new Set(['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck',
  'block', 'armorer', 'mediumarmor', 'heavyarmor', 'bluntweapon', 'longblade', 'axe', 'spear', 'athletics',
  'enchant', 'destruction', 'alteration', 'illusion', 'conjuration', 'mysticism', 'restoration', 'alchemy', 'unarmored',
  'security', 'sneak', 'acrobatics', 'lightarmor', 'shortblade', 'marksman', 'mercantile', 'speechcraft', 'handtohand']);
const MAX_BASE_STAT = 1_000;
// Finding 1572: ModResist<effect> on a shared actor (the spriggans, at each rising). The scripts change it by 100 at most.
const RESISTS = new Set(['fire', 'frost', 'shock', 'magicka', 'poison', 'paralysis', 'normalweapons', 'commondisease', 'blightdisease', 'corprusdisease'].map((x) => `resist${x}`));
const isResist = (kind: string, stat: unknown): boolean => kind === 'stat' && typeof stat === 'string' && RESISTS.has(stat);
/** OT3-1659: the most one Drop order may name (retail drops 1). */
const MAX_DROP = 100;

/** Argument shape of the order-only kinds (objects.lua effectArgs); ai / combat are checked by
 *  worldstate.ts scriptEffectArgsOk. Strict on types and bounds. */
export function orderArgsOk(kind: string, a: Record<string, JsLike>): boolean {
  const id = (v: JsLike | undefined) => typeof v === 'string' && v.length > 0 && v.length <= MAX_RECORD_ID;
  const fin = (v: JsLike | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
  switch (kind) {
    case 'aisetting':
      return (a.op === 'set' || a.op === 'mod') && typeof a.setting === 'string' && AI_SETTINGS.has(a.setting)
        && fin(a.value) && Number.isInteger(a.value)
        && (a.op === 'set' ? a.value >= 0 && a.value <= 100 : Math.abs(a.value) <= 100);
    case 'cast':
      return id(a.spell) && (a.target === undefined || id(a.target));
    case 'spell':
      return id(a.spell) && (a.added === undefined || typeof a.added === 'boolean');
    case 'stat':
      if (isResist(kind, a.stat)) return a.op === 'mod' && fin(a.value) && Number.isInteger(a.value) && Math.abs(a.value) <= 100;
      if (typeof a.stat === 'string' && BASE_STATS.has(a.stat)) {
        return (a.op === 'set' || a.op === 'mod') && fin(a.value) && Number.isInteger(a.value)
          && (a.op === 'set' ? a.value >= 0 && a.value <= MAX_BASE_STAT : Math.abs(a.value) <= MAX_BASE_STAT);
      }
      // SetHealth 0 is a kill (the engine never orders it); an order keeps the actor standing.
      return (a.op === 'set' || a.op === 'mod' || a.op === 'modcurrent') && typeof a.stat === 'string'
        && DYNAMIC_STATS.has(a.stat) && fin(a.value) && Math.abs(a.value) <= MAX_STAT
        && !(a.op === 'set' && a.stat === 'health' && a.value < 1)
        && !(a.op === 'set' && a.value < 0);
    case 'resurrect':
      return true;
    case 'werewolf': // OT3-1652: BecomeWerewolf / UndoWerewolf
      return typeof a.on === 'boolean';
    case 'drop': // OT3-1659: Drop from a peer actor's inventory (the holder drops up to what it has)
      return id(a.item) && fin(a.count) && Number.isInteger(a.count) && a.count >= 1 && a.count <= MAX_DROP;
    case 'arm': // OT3-1665: AddItem of a weapon/ammo on a peer actor (the holder tops up to count, never above)
      return id(a.item) && fin(a.count) && Number.isInteger(a.count) && a.count >= 1 && a.count <= MAX_DROP;
    case 'face': // finding 2681: Face x y, the place to turn to
      return fin(a.x) && fin(a.y) && Math.abs(a.x) <= MAX_ABS_COORD && Math.abs(a.y) <= MAX_ABS_COORD;
  }
  return false;
}

/** A target string that names a player's body (a generated record: the peer's avatars and a
 *  client's player puppets) -- never something a game-data script can name. */
function namesPlayerBody(target: string): boolean {
  return /^generated:/i.test(target) || target.includes('$dynamic');
}

export type OrderResult =
  | 'forwarded' | 'peer' | 'unknown' | 'early' | 'out_of_reach' | 'no_holder' | 'own_holder' | 'absent_in_phase'
  | 'target' | 'bounds' | 'duplicate' | 'idempotent' | 'rate' | 'follower_owned' | 'follower_cap'
  | 'escort_forked' | 'escort_already' | 'escort_capped' | 'escort_refused' | 'escort_ended' | 'fork_refused'
  | 'relocated' | 'relocate_refused' | 'deferred' | 'story_mismatch' | 'server_computed' | 'mod_applied' | 'private';

/** OT3-902: the order kinds that change the ordered actor's own condition. */
export const SELF_KINDS = new Set(['stat', 'spell', 'aisetting', 'resurrect', 'werewolf']);

/** OT3-902: the first story global (of the order's script) on which `reporter` disagrees with a
 *  fighter of the actor, and that fighter; undefined = the reporter fights it, nobody does, or
 *  they agree. `valueOf` is a character's value of a lowercased global. */
export function storyConflictOf(reporter: string, globals: ReadonlySet<string> | undefined,
  fighters: readonly { charId: string; name: string }[], valueOf: (charId: string, lowerGlobal: string) => number,
): { global: string; fighter: string } | undefined {
  if (!globals || globals.size === 0 || fighters.length === 0) return undefined;
  if (fighters.some((f) => f.charId === reporter)) return undefined;
  for (const g of globals) {
    const mine = valueOf(reporter, g);
    for (const f of fighters) if (valueOf(f.charId, g) !== mine) return { global: g, fighter: f.name };
  }
  return undefined;
}

export interface OrderInput {
  kind: string;
  cellKey: string;
  ref: ObjRef;
  args: Record<string, JsLike>;
  script?: string;
  /** Findings 1476 and 2001: no simulator there is has heard it: this one may still be loading the place. */
  again?: true;
  /** Finding 2260: what the scripts made of him, for a new body: the number of this giving (scriptorders.lua). */
  made?: number;
  /** Finding 2543: from a closed page's stored tail: this page is still loading, so it waits longer for its cell. */
  stored?: boolean;
}

export interface ScriptOrderDeps {
  holderOf(cellKey: string): number | undefined;
  player(id: number): Player | undefined;
  /** True = refused (worldstate.ts phaseRefused logs and counts it). */
  phaseRefused(p: Player, name: string, cellKey: string, refKey: string): boolean;
  /** The follower-claim arbitration (worldstate.ts followedBy): may `p` take this actor as its
   *  follower / escort? Stores the claim when it may. */
  claimFollow(p: Player, ref: ObjRef, cellKey: string, escort?: EscortOrder): Promise<'ok' | 'owned' | 'cap'>;
  now?(): number;
  /** OT3-271: fork a phase-relevant NPC for an escort / follow of `p` (escort.ts). Unset or
   *  'not_relevant' = the shared follower claim above. */
  escort?(p: Player, ref: ObjRef, cellKey: string, escort?: EscortOrder): 'forked' | 'already' | 'capped' | 'refused' | 'not_relevant';
  /** OT3-271: the variant `p`'s request about the ref reaches (worldstate.ts variantRouteFor). */
  variantRoute?(p: Player, cellKey: string, refKey: string): string | undefined;
  /** Finding 1992: the name of the reporter's copy that does not run yet; null = there will be none (worldstate.ts comingCopy). */
  comingCopy?(p: Player, cellKey: string, refKey: string): string | null | undefined;
  /** OT3-271: a non-follow AI order from `p` on an NPC they escort ends that escort. True = ended. */
  escortOrderEnd?(p: Player, refKey: string): boolean;
  /** OT3-358: a scripted StartCombat on a story NPC forks it for `p` first (phase/fork.ts), so the
   *  fight is private from the first order. 'not_forkable' = not a story actor / not forkable:
   *  the shared actor, as before. Anything but forked / already / not_forkable drops the order. */
  forkForCombat?(p: Player, ref: ObjRef, cellKey: string): 'forked' | 'already' | 'capped' | 'unlicensed' | 'not_forkable' | 'no_player' | 'refused';
  /** Finding 625: the shared actor's Fight as its holder last said it; undefined = not said yet. */
  sharedFight?(refKey: string): number | undefined;
  /** OT3-357: is the ref phase-relevant (phase-refs.json lists it in its home cell)? */
  phaseRelevant?(p: Player, cellKey: string, refKey: string): boolean;
  /** OT3-357: relocate the ref for `p` (an at-rest `moved` fact to `dest`). True = written. */
  relocateForOrder?(p: Player, ref: ObjRef, cellKey: string, dest: { cellKey: string; x: number; y: number; z: number }, script?: string, home?: string): boolean;
  /** Finding 2270: their script was told that a walk is over, and nobody has walked or was put there: it is on no record any more. */
  walkUnwalked?(p: Player, refKey: string): void;
  /** Finding 1360: `p`'s own copy of the ref for a walk inside its cell (phase/fork.ts). None = the shared one walks;
   *  full = `later` is called when there is a place for it (finding 1400, walkqueue.ts). */
  walk?(p: Player, ref: ObjRef, cellKey: string, later: (p: Player) => void): WalkCopy;
  /** Finding 1400: is `p`'s walk of the ref still waiting for a copy, or over without one? */
  walkWaits?(p: Player, refKey: string): boolean;
  /** Finding 2270: gone like that, asked of one whom phaseRefused lets through: whose home is elsewhere has no tag here. */
  goneWithLeader?(p: Player, ref: ObjRef, cellKey: string): boolean;
  /** Finding 2270: `p`'s walk of the ref is in that line, and their script has not been told yet. */
  walkLined?(p: Player, refKey: string): boolean;
  /** Finding 2270: the ref is not in the world `p` sees, a leader's, and stands in their own, in `at` (the named cell or one beside it; `home`: the
   *  cell their story has it under). True = so it is. What `later` answers is called when they are in their own world again (the line of finding 1400). */
  walkAway?(p: Player, ref: ObjRef, cellKey: string, later: (at: string, home: string) => ((p: Player) => void) | undefined): boolean;
  /** Finding 1400: it follows them or leaves the cell now: no walk waits any more. */
  walkDrop?(p: Player, refKey: string): void;
  /** Finding 1360: that walk is over (the next leg leaves the cell). True = there was one. */
  walkEnd?(p: Player, ref: ObjRef, cellKey: string): boolean;
  /** OT3-2504: is the body (or `p`'s copy of it) in a fight with a player (worldstate.ts npcBusyFor)? Not every fight was a script's order. */
  inFight?(p: Player, refKey: string, copy: { cellKey: string; vphase: string } | undefined): boolean;
  /** OT3-2504: does the actor go with `p` by now (a line of talk is no order), or is it dead for them? */
  walkGone?(p: Player, cellKey: string, refKey: string): boolean;
  /** OT3-357: is a character other than `p` in conversation with the ref? */
  talkedToByOther?(p: Player, refKey: string): boolean;
  /** OT3-902: does `p`'s story disagree with a fighter of the shared actor on a story global that
   *  `script` reads (storyConflictOf), or with `stages` on a quest stage it asks for (finding 698)?
   *  Unset / undefined = no conflict. */
  storyConflict?(p: Player, cellKey: string, refKey: string, script: string, stages?: boolean): { global: string; fighter: string } | undefined;
  /** OT3-900: is what this script does to other actors the server's to compute (ashvampire's
   *  weakening of Dagoth Ur: core/deathweakens.ts)? Its orders are then dropped ('server_computed'). */
  serverComputed?(script: string): boolean;
  /** Finding 188: keep an absolute Fight / Alarm order as `p`'s own view of the shared actor
   *  (worldstate.ts privateAiOrder). True = kept there, never forwarded. */
  privateAi?(p: Player, cellKey: string, ref: ObjRef, setting: string, value: number, script: string): boolean;
  /** Finding 1444: said of a copy: it goes there as ever, and a hostile one's calm is on `p`'s own record too. */
  calmOnRecord?(p: Player, cellKey: string, ref: ObjRef, value: number, script: string): void;
  /** Finding 054: `p`'s script ordered actor `refKey` to fight the actor of record `target`. */
  orderedFight?(p: Player, refKey: string, target: string): void;
  /** Finding 1378: `p`'s script set him on them, or called him off (core/calledout.ts). */
  fightBegun?(p: Player, o: OrderInput): void;
  fightOver?(p: Player, refKey: string): void;
  /** Finding 2580: he was set on them and there is no place for one more private fight: it is owed. */
  fightWaits?(p: Player, o: OrderInput): void;
  /** Finding 2260: `p`'s script says what becomes of a story actor (core/scriptmade.ts). */
  made?(p: Player, o: OrderInput): void;
  /** OT3-3405: what the order takes from a bar is kept for their own copy (core/scriptmade.ts): the body everybody sees keeps it. */
  barKept?(p: Player, refKey: string, o: OrderInput): boolean;
  /** OT3-3405: `p`'s own copy is told of its health, or was made with that taken from it already. */
  barTaken?(p: Player, cellKey: string, refKey: string, vphase: string, o: OrderInput): void;
  /** Finding 1453: `p`'s own quest brought this actor in (an `enabled` fact) -> the party friends in that cell who see it
   *  too; undefined = it stands there for everybody. */
  broughtIn?(p: Player, cellKey: string, refKey: string): Player[] | undefined;
  /** Finding 1453: is the script a person's own, not a clan's (43 vampires say it of themselves)? */
  onePerson?(script: string | undefined): boolean;
  /** Finding 703: `p`'s script gave the actor (or its phase copy) an AI package (core/aiwaits.ts). */
  aiOrdered?(p: Player, ref: ObjRef, vphase: string | undefined, cellKey: string, home: boolean, sig: string, walk?: { o: OrderInput; holder: number }): void;
  /** Finding 1475: an `ai` order of theirs was dropped as a repeat: their script waits for that walk all the same. */
  aiRepeated?(p: Player, ref: ObjRef, vphase: string | undefined, cellKey: string, sig: string): void;
  /** OT3-3435: a walk of theirs was dropped. It is the one their script waits for all the same, not the one before it: until it is said to be over, or a friend's same order goes out. */
  walkUnsent?(p: Player, o: OrderInput, vphase: string | undefined, sig: string): void;
  /** Finding 2461: a walk of theirs that nobody carries out: as good as arrived for the script that waits. `p`: of them, only who they are (they
   *  may have signed out, or in anew). `late`: said ten seconds after it was dropped, unless they have heard "done" of the NPC by then. */
  walkRefused?(p: Player, ref: ObjRef, cellKey: string, sig: string, late?: boolean): void;
  /** Finding 2001: `p`'s script said this while nobody simulated the cell (core/unheard.ts). */
  unheard?(p: Player, o: OrderInput): void;
  /** Finding 2001: `p`'s script says this and there is a simulator to hear it. */
  heard?(p: Player, o: OrderInput): void;
  /** Finding 1476: an `ai` order their script waits for, whether it went out, waits in line or was a repeat. */
  aiKept?(p: Player, o: OrderInput): void;
}

/** The exterior cell a world position falls in. */
export function exteriorCellOf(x: number, y: number): string {
  return `${Math.floor(x / 8192)},${Math.floor(y / 8192)}`;
}
const EXTERIOR = /^-?\d+,-?\d+$/;
/** An AiTravel out of the exterior cell the actor stands in. */
function leavesCell(cellKey: string, args: Record<string, JsLike>): boolean {
  return EXTERIOR.test(cellKey) && exteriorCellOf(args.x as number, args.y as number) !== cellKey;
}

export class ScriptOrders {
  static ORDER_REPEAT_MS = 10_000;
  static MAX_PER_REF_KIND_PER_MIN = 6;
  /** Finding 1361: a scripted walk is two orders a leg (stand, go on), and a short leg takes some eight seconds: the
   *  seventh in a minute was dropped, and the script waited for an arrival nobody had been sent to. */
  static MAX_AI_PER_REF_PER_MIN = 30;
  static MAX_PER_CHAR_PER_MIN = 60;
  /** Finding 1326: a clan vampire is given seven spells in one frame, and Ashmelech has ten vampires. */
  static MAX_SPELLS_PER_CHAR_PER_MIN = 120;
  /** Finding 1760: what the actor was last told, said again: a script's standing line, six times a minute an actor. */
  static MAX_SAME_PER_CHAR_PER_MIN = 120;
  static ORDER_DEFER_STEP_MS = 2_000;
  static ORDER_DEFER_MAX_MS = 120_000;
  static RETURN_SETTLE_MS = 500;
  /** OT3-3435: so long after a walk was dropped for the rate limit its script hears that it is over, as in walkqueue.ts: at once, a script that
   *  goes to and fro would order the next leg at once, and never come under the limit again. */
  static RATE_OVER_MS = 10_000;
  private static readonly MAX_REMEMBERED = 4096;

  private readonly recent = new Map<string, { at: number; n: number }>(); // dedupe key -> when, and in what order
  private seq = 0;
  /** Finding 634: (character, actor, state slot) -> the last order asked, and the number of the last different one before it. */
  private readonly asked = new Map<string, { sig: string; n: number; turnedAt: number }>();
  /** Finding 634: (holder session, phase copy, actor, state slot) -> the order last sent, and who has said it (finding 1760). */
  private readonly applied = new Map<string, { sig: string; by: Set<number> }>();
  /** Finding 634: (character, actor, state slot) -> the order it went back to, waiting to settle. */
  private readonly returning = new Map<string, NodeJS.Timeout>();
  /** OT3-2504: those of them that are walks which found the minute full, and the body each is for. `along`: it went with them when the script said it. */
  private readonly fullWalks = new Map<string, { refKey: string; vphase: string | undefined; along: boolean; sig: string }>();
  /** Finding 124: one-shot relative stat orders, key -> { net, first } (see the header). */
  private readonly modNet = new Map<string, { net: number; first: number }>();
  /** Finding 1454: holder|copy|actor|stat -> what it was given in all, and what each character's script asked for. */
  private readonly levelGifts = new Map<string, { has: number; of: Map<string, Set<number>> }>();
  private readonly rates = new Map<string, number[]>(); // rate key -> times
  private ratesSweepAt = ScriptOrders.MAX_REMEMBERED;
  /** OT3-1652: (holder session, phase copy, actor) -> the werewolf state last forwarded. */
  private readonly werewolf = new Map<string, boolean>();
  /** OT3-357: refKey -> the travel / wander orders waiting for another player's conversation, by
   *  player, oldest first. Finding 517: one slot per NPC lost everyone's order when the player who
   *  ordered last logged out. */
  private readonly deferred = new Map<string, { timer: NodeJS.Timeout; since: number; orders: Map<number, OrderInput> }>();

  /** OT3-3435: `charId|refKey` -> the walk of theirs that was dropped (the rate limit, no body for it). */
  private readonly unsent = new Map<string, { timer: NodeJS.Timeout; player: Player; o: OrderInput; vphase: string | undefined; sig: string }>();

  constructor(private readonly deps: ScriptOrderDeps) {}

  /** Nobody was sent on this walk: their script waits for an arrival that will not come. A newer order of theirs ends the wait. It is said to
   *  the character, not the login: whoever has reconnected meanwhile has the same script waiting, and whoever is away hears it when they are back. */
  private overLater(player: Player, o: OrderInput, vphase: string | undefined, sig: string, unwalked = false): void {
    const k = `${player.charId}|${o.ref.key}`;
    if (this.unsent.get(k)?.sig === sig) return; // the same one said again: the ten seconds run
    this.dropUnsent(k);
    this.ownWalkIsPast(player.charId, o.ref.key, sig);
    this.deps.walkUnsent?.(player, o, vphase, sig);
    if (this.unsent.size >= ScriptOrders.MAX_REMEMBERED) return;
    const arm = (): NodeJS.Timeout => { const x = guardedTimeout('script_walk_over', end, ScriptOrders.RATE_OVER_MS); x.unref?.(); return x; };
    const end = (): void => {
      // OT3-3637: it still waits for its minute and will be sent. Told "over", the script said its next leg, that one took this one's
      // place, and he cut across to the last. Whoever has gone keeps no walk (settle), so for them it is over.
      const u = this.unsent.get(k);
      if (u && this.deps.player(player.id) !== undefined && this.ownWalkKept(player.charId, o.ref.key, sig)) { u.timer = arm(); return; }
      this.unsent.delete(k);
      this.deps.walkRefused?.(player, o.ref, o.cellKey, sig, true);
      if (unwalked) this.deps.walkUnwalked?.(player, o.ref.key);
    };
    this.unsent.set(k, { timer: arm(), player, o, vphase, sig });
  }
  private dropUnsent(k: string): void {
    const u = this.unsent.get(k);
    if (u === undefined) return;
    clearTimeout(u.timer);
    this.unsent.delete(k);
  }
  /** The body is sent on this walk: whoever's same order was dropped before waits for it to arrive, as after a repeat. They heard "over" while it walked. */
  private joinWalk(ref: ObjRef, vphase: string | undefined, sig: string): void {
    for (const [k, u] of this.unsent) {
      if (u.o.ref.key === ref.key && u.vphase === vphase && u.sig === sig) this.dropUnsent(k);
    }
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  private tally: Record<string, number> = {};
  private count(kind: string, result: OrderResult): OrderResult {
    const k = ORDER_KINDS.has(kind) ? kind : 'unknown';
    metrics.scriptOrders.inc({ kind: k, result });
    this.tally[`${k}.${result}`] = (this.tally[`${k}.${result}`] ?? 0) + 1;
    return result;
  }
  /** The orders since the last call, "kind.result" -> how many (server.ts scripts.summary: `ai` and `combat` have no log line). */
  takeTally(): Record<string, number> { const t = this.tally; this.tally = {}; return t; }

  private withinRate(key: string, max: number, at: number): boolean {
    const times = (this.rates.get(key) ?? []).filter((t) => at - t < 60_000);
    if (times.length >= max) { this.rates.set(key, times); return false; }
    times.push(at);
    this.rates.set(key, times);
    if (this.rates.size >= this.ratesSweepAt) {
      // Finding 672: a row whose newest order is over a minute old counts for nothing (the filter
      // above empties it), so only those go. The next sweep waits for the map to double: a crowd
      // of live rows is not walked again on every order.
      for (const [k, ts] of this.rates) if (at - (ts[ts.length - 1] ?? 0) >= 60_000) this.rates.delete(k);
      this.ratesSweepAt = Math.max(ScriptOrders.MAX_REMEMBERED, this.rates.size * 2);
    }
    return true;
  }

  /** What one order counts against: per actor and kind, and per character. Finding 1326: a spell counts per SPELL and in an
   *  allowance of its own. The seventh of a clan vampire's seven was dropped, and in a full lair the spells used up the
   *  player's minute, so the last vampires got none, nor the SetFight that sets them on an intruder. */
  private static buckets(charId: string, refKey: string, kind: string, args: Record<string, unknown>): { ref: string; char: string; charMax: number } {
    const own = kind === 'stat' && typeof args.stat === 'string' ? `stat:${args.stat}`
      : kind === 'spell' ? `spell:${String(args.spell).toLowerCase()}` : kind;
    return { ref: `k|${charId}|${refKey}|${own}`,
      // Finding 1572: four spriggans rising twice are 50 resistance orders in a minute; they never cost a Resurrect its place.
      char: `${kind === 'spell' ? 's' : isResist(kind, args.stat) ? 'r' : 'p'}|${charId}`,
      charMax: kind === 'spell' ? ScriptOrders.MAX_SPELLS_PER_CHAR_PER_MIN : ScriptOrders.MAX_PER_CHAR_PER_MIN };
  }
  private static perRef(kind: string): number { return kind === 'ai' ? ScriptOrders.MAX_AI_PER_REF_PER_MIN : ScriptOrders.MAX_PER_REF_KIND_PER_MIN; }

  /** The number of the same order inside the window, or undefined. */
  private repeated(key: string, at: number): number | undefined {
    const prev = this.recent.get(key);
    return prev !== undefined && at - prev.at < ScriptOrders.ORDER_REPEAT_MS ? prev.n : undefined;
  }

  private remember(key: string, at: number): void {
    if (this.recent.size >= ScriptOrders.MAX_REMEMBERED) {
      for (const [k, t] of this.recent) if (at - t.at >= ScriptOrders.ORDER_REPEAT_MS) this.recent.delete(k);
      if (this.recent.size >= ScriptOrders.MAX_REMEMBERED) this.recent.clear();
    }
    this.recent.set(key, { at, n: ++this.seq });
  }

  /** Finding 634: note what the character asks of the slot now; returns the number of the last
   *  DIFFERENT order it asked there (0 = none). A changed mind drops the order still settling. */
  private turned(key: string, sig: string): number {
    const cur = this.asked.get(key);
    if (cur && cur.sig === sig) return cur.turnedAt;
    this.stopReturning(key);
    if (!cur && this.asked.size >= ScriptOrders.MAX_REMEMBERED) this.asked.clear();
    // Its own number is taken now, whatever becomes of it: the next different order counts from here.
    this.asked.set(key, { sig, n: ++this.seq, turnedAt: cur?.n ?? 0 });
    return cur?.n ?? 0;
  }

  /** OT3-2504: the body has a newer order, or is sent into a fight (a walk given now would end it): a walk that still waits for its minute is past. */
  private walkIsPast(charId: string, refKey: string, vphase: string | undefined): void {
    for (const [k, w] of [...this.fullWalks]) if (w.refKey === refKey && (w.vphase === vphase || k.startsWith(`${charId}|`))) this.stopReturning(k);
  }

  private ownWalkKept(charId: string, refKey: string, sig: string): boolean {
    for (const [k, w] of this.fullWalks) if (w.refKey === refKey && w.sig === sig && k.startsWith(`${charId}|`)) return true;
    return false;
  }
  /** OT3-3637: their newer walk waits for a body of its own (walkqueue.ts) or was dropped: their older one is past; what others said of the
   *  shared one is not. */
  private ownWalkIsPast(charId: string, refKey: string, sig: string): void {
    for (const [k, w] of [...this.fullWalks]) if (w.refKey === refKey && w.sig !== sig && k.startsWith(`${charId}|`)) this.stopReturning(k);
  }

  private stopReturning(key: string): void {
    this.fullWalks.delete(key);
    const t = this.returning.get(key);
    if (t) { clearTimeout(t); this.returning.delete(key); }
  }

  /** Finding 634: send the order `playerId` went back to, once it has settled and the minute allows. */
  private settle(playerId: number, o: OrderInput, key: string, rate: { ref: string; char: string; charMax: number }): void {
    this.stopReturning(key);
    const since = this.now();
    const step = (): void => {
      this.returning.delete(key);
      const player = this.deps.player(playerId);
      if (!player) { this.fullWalks.delete(key); return; }
      const at = this.now();
      const full = (k: string, max: number) => (this.rates.get(k) ?? []).filter((t) => at - t < 60_000).length >= max;
      // A walk that waited waits on while nobody holds the cell, and while the body fights a player: a walk given now would end the
      // fight (AiSequence::stack), where the original, which said it at once, has it lie under the fight. Never past the limit.
      const kept = this.fullWalks.get(key);
      // They have asked him along since: the walk would send him away from them, also once they have parted again.
      // Whoever went with them already is sent away by this very walk (finding 2464).
      if (kept !== undefined && !kept.along && this.deps.walkGone?.(player, o.cellKey, kept.refKey) === true) { this.fullWalks.delete(key); return; }
      // The body it would go to now: whoever struck him since has a copy of him, and that one fights.
      const body = kept === undefined ? undefined : this.deps.variantRoute?.(player, o.cellKey, kept.refKey) ?? kept.vphase;
      const fights = kept !== undefined
        && this.deps.inFight?.(player, kept.refKey, body === undefined ? undefined : { cellKey: o.cellKey, vphase: body }) === true;
      const nobody = kept !== undefined && this.deps.holderOf(o.cellKey) === undefined;
      if ((nobody || fights || full(rate.ref, ScriptOrders.perRef(o.kind)) || full(rate.char, rate.charMax))
        && at - since < ScriptOrders.ORDER_DEFER_MAX_MS) { arm(); return; }
      this.fullWalks.delete(key);
      if (fights) return;
      this.handle(player, o, true).catch((err) => log('error', 'world.script_order_settle_failed', { from: player.name, key: o.ref.key, error: String(err) }));
    };
    const arm = (): void => {
      const t = guardedTimeout('script_order_settle', step, ScriptOrders.RETURN_SETTLE_MS);
      t.unref?.();
      this.returning.set(key, t);
    };
    arm();
  }

  /** Finding 2462: A ROOM'S SCRIPT SPEAKS BEFORE ITS PLAYER IS SAID TO BE THERE. The scripts of a room run in the frame it
   *  has loaded, the page names its new cell a frame later (22 to 116 ms), and krishScript says its calm once. So an order that
   *  only the cell stands against waits for the page's next cell and is then judged like any other, by every rule; the line of
   *  the drop comes when the wait is over. Player id -> theirs, in the order they were said. */
  static CELL_WAIT_MS = 2_000;
  /** Finding 2543: a page that has just loaded names its first cell some seconds after its first word. */
  static STORED_WAIT_MS = 60_000;
  /** Seven spells for each of a lair's ten vampires are one frame (finding 1326); what is over it is judged at once. */
  static readonly MAX_CELL_WAIT = 80;
  private readonly early = new Map<number, { player: Player; orders: { o: OrderInput; until: number }[]; timer?: NodeJS.Timeout }>();

  /** The orders of `player` whose cell they are in by now, each handed out once (worldstate.ts giveHeld). */
  takeArrived(player: Player): OrderInput[] {
    const e = this.early.get(player.id);
    if (!e) return [];
    const there = e.orders.filter((x) => cellsVisible(player.cellKey, x.o.cellKey));
    if (there.length > 0) this.keepEarly(e, e.orders.filter((x) => !there.includes(x)));
    return there.map((x) => x.o);
  }
  private keepEarly(e: { player: Player; orders: { o: OrderInput; until: number }[]; timer?: NodeJS.Timeout }, orders: { o: OrderInput; until: number }[]): void {
    clearTimeout(e.timer);
    e.orders = orders;
    if (orders.length === 0) { this.early.delete(e.player.id); return; }
    this.early.set(e.player.id, e);
    e.timer = guardedTimeout('script_order_cell', () => {
      const at = this.now(), over = e.orders.filter((x) => x.until <= at);
      this.keepEarly(e, e.orders.filter((x) => x.until > at));
      if (this.deps.player(e.player.id) !== e.player) return; // gone meanwhile
      for (const x of over) this.handle(e.player, x.o, false, true).catch((err) => log('error', 'world.script_order_cell_failed', { from: e.player.name, key: x.o.ref.key, error: String(err) }));
    }, Math.max(1, Math.min(...orders.map((x) => x.until)) - this.now()));
    e.timer.unref?.();
  }

  /** One order from `player`. Returns what became of it (counted in omwmp_script_orders_total). `waited`: for its cell, in vain. */
  async handle(player: Player, o: OrderInput, settledReturn = false, waited = false): Promise<OrderResult> {
    const { kind, cellKey, ref } = o;
    const args: Record<string, JsLike> = { ...o.args };
    delete args.order;
    if (player.system === true) return this.count(kind, 'peer'); // the peer applies, never orders
    if (!ORDER_KINDS.has(kind)) {
      log('warn', 'world.script_order_unknown', { from: player.name, kind });
      return this.count(kind, 'unknown');
    }
    const drop = (result: OrderResult, extra: Record<string, JsLike> = {}) => {
      log(result === 'duplicate' || result === 'idempotent' ? 'debug' : 'warn', 'world.script_order_dropped',
        { from: player.name, kind, cellKey, key: ref.key, why: result, script: o.script ?? null, ...extra });
      return this.count(kind, result);
    };
    // Finding 1378: their script called him off. Finding 1419: whether or not anybody can carry the order out just now.
    if (!waited && kind === 'combat' && args.on === false && (typeof args.target !== 'string' || args.target.toLowerCase() === 'player')) this.deps.fightOver?.(player, ref.key);
    // OT3-900: ashvampire's ModHealth on Dagoth Ur is the server's, from the character's facts.
    if (o.script !== undefined && this.deps.serverComputed?.(o.script) === true) return drop('server_computed');
    if (!cellsVisible(player.cellKey, cellKey)) {
      const e = this.early.get(player.id) ?? { player, orders: [] };
      if (settledReturn || waited || e.orders.length >= ScriptOrders.MAX_CELL_WAIT) return drop('out_of_reach');
      this.keepEarly(e, [...e.orders, { o, until: this.now() + (o.stored ? ScriptOrders.STORED_WAIT_MS : ScriptOrders.CELL_WAIT_MS) }]);
      return this.count(kind, 'early');
    }
    // Before every check that is about the one body: another's same order, or nobody there to carry it out, leaves theirs as it is.
    if (!settledReturn && ref.kind === 'ref') this.deps.made?.(player, { ...o, args }); // finding 2260
    const holderId = this.deps.holderOf(cellKey);
    const holder = holderId === undefined ? undefined : this.deps.player(holderId);
    // No holder: nobody puppets the actor, so the client applied it itself (ordersPuppet is false
    // for a non-puppet) -- an order here raced a release. The reporter holding it: same.
    if (!holder) {
      // Finding 2001: kept, and told when there is one. It is the newer order (OT3-3435), so what was dropped before it is not "over" any more.
      if (!settledReturn) { this.deps.unheard?.(player, { ...o, args }); if (kind === 'ai') this.dropUnsent(`${player.charId}|${ref.key}`); }
      return drop('no_holder');
    }
    if (!settledReturn) this.deps.heard?.(player, { ...o, args }); // finding 2001
    if (holder.id === player.id) return drop('own_holder');
    // OT3-271: their world's copy of the NPC (an escort, a relocated NPC) is what the order is about.
    let vphase = this.deps.variantRoute?.(player, cellKey, ref.key);
    const coming = vphase === undefined ? this.deps.comingCopy?.(player, cellKey, ref.key) : undefined;
    // From the review of 1992: where no copy comes at all, a walk was gone and the script waited for good, and who was asked to come along
    // stood there. A walk waits in the line (finding 1400), a follow makes its own copy or waits for one (515): neither needs a name.
    const waits = coming !== undefined && kind === 'ai' && (args.package === 'travel' ? !leavesCell(cellKey, args)
      : args.package === 'wander' ? this.deps.walkWaits?.(player, ref.key) === true
        : (args.package === 'follow' || args.package === 'escort') && typeof args.target === 'string' && args.target.toLowerCase() === 'player');
    if (coming !== undefined && !waits) {
      if (coming === null) { // OT3-3435: out of the cell, so it cannot wait in the line either: nobody walks (as below)
        if (kind === 'ai' && args.package === 'travel') this.overLater(player, { kind, cellKey, ref, args, script: o.script }, undefined, argSig(args));
        return drop('absent_in_phase');
      }
      vphase = coming;
    }
    if (vphase === undefined && (this.deps.phaseRefused(player, 'ScriptOrder', cellKey, ref.key) || (kind === 'ai' && this.deps.goneWithLeader?.(player, ref, cellKey) === true))) {
      if (kind !== 'ai') return this.count(kind, 'absent_in_phase');
      // OT3-271, as below: whatever is no following ends one, also one that rests while the leader's world has no place for him (finding 747). It would
      // begin again when the two part, and he would have two masters.
      const follows = (args.package === 'follow' || args.package === 'escort') && typeof args.target === 'string' && args.target.toLowerCase() === 'player';
      if (!follows && this.deps.escortOrderEnd?.(player, ref.key) === true) {
        this.count(kind, 'escort_ended');
        return args.package === 'travel' ? this.handle(player, o, true) : 'escort_ended';
      }
      return this.count(kind, this.orderWhileAway(player, { kind, cellKey, ref, args, script: o.script }));
    }

    // Targets: "player" is the reporter, always; a player's body is never nameable.
    const target = typeof args.target === 'string' ? args.target.toLowerCase() : undefined;
    if (target !== undefined && namesPlayerBody(target)) return drop('target', { target });
    const toPlayer = target === 'player';
    if (kind === 'cast' && target !== undefined && !toPlayer) {
      // A scripted cast hits the player or the caster (retail: 111 of 113 client-class Cast lines
      // target the player). Aimed at another NPC it would be a remote kill of anything nearby.
      return drop('target', { target });
    }
    // OT3-902: the shared actor's own condition follows the story of the character fighting it.
    if (SELF_KINDS.has(kind) && vphase === undefined && o.script !== undefined) {
      // Finding 698: a bar the script SETS (Almalexia's SetHealth 3000 through her speech) goes by the
      // quests it asks about too: a friend still at the stage before the fight made her whole in it.
      const c = this.deps.storyConflict?.(player, cellKey, ref.key, o.script, kind === 'stat' && args.op === 'set');
      if (c) return drop('story_mismatch', { global: c.global, fighter: c.fighter });
    }
    // Finding 188: a story script's calming of a shared actor is the reporter's view of it. Before
    // the repeat checks: each character's identical calming is their own.
    if (kind === 'aisetting' && args.op === 'set' && vphase === undefined && o.script !== undefined
      && !o.script.startsWith('@dialogue:') && typeof args.setting === 'string' && typeof args.value === 'number'
      && this.deps.privateAi?.(player, cellKey, ref, args.setting, args.value, o.script) === true) {
      log('info', 'world.script_order', { from: player.name, kind, cellKey, key: ref.key, script: o.script, private: String(args.setting) });
      return this.count(kind, 'private');
    }
    if (kind === 'stat' && vphase === undefined && this.deps.barKept?.(player, ref.key, { ...o, args }) === true) { // OT3-3405: taken from their own copy, when it stands
      log('info', 'world.script_order', { from: player.name, kind, cellKey, key: ref.key, script: o.script ?? null, private: String(args.stat) });
      return this.count(kind, 'private');
    }
    if (kind === 'aisetting' && args.op === 'set' && args.setting === 'fight' && vphase !== undefined && o.script !== undefined && typeof args.value === 'number') {
      this.deps.calmOnRecord?.(player, cellKey, ref, args.value, o.script); // finding 1444
    }
    if (kind === 'ai') {
      const pkg = args.package;
      if (pkg === 'travel') {
        // AiTravel walks: within two cells of the actor's own, as the travel claim (backlog 84).
        const x = args.x as number, y = args.y as number;
        const home = /^(-?\d+),(-?\d+)$/.exec(cellKey);
        const hx = home ? Number(home[1]) : 0, hy = home ? Number(home[2]) : 0;
        if (typeof x !== 'number' || typeof y !== 'number'
          || Math.abs(Math.floor(x / 8192) - hx) > 2 || Math.abs(Math.floor(y / 8192) - hy) > 2) return drop('bounds');
      }
      if (pkg === 'wander') {
        const range = args.range ?? 0, duration = args.duration ?? 0;
        if (typeof range !== 'number' || range < 0 || range > 10_000 || typeof duration !== 'number' || duration < 0) return drop('bounds');
      }
      if ((pkg === 'follow' || pkg === 'escort') && target === undefined) return drop('target');
      for (const k of ['x', 'y', 'z'] as const) {
        const v = args[k];
        if (v !== undefined && (typeof v !== 'number' || Math.abs(v) > MAX_ABS_COORD)) return drop('bounds');
      }
    }

    const mineKey = `c|${player.charId}|${ref.key}|${kind}|${argSig(args)}`;
    // OT3-3435: a newer order, before the walks that wait in a line for a body (1400): theirs is said by that line.
    if (kind === 'ai' && this.unsent.get(`${player.charId}|${ref.key}`)?.sig !== argSig(args)) this.dropUnsent(`${player.charId}|${ref.key}`);
    // Finding 1360: before the repeat checks: another character's same order moved another body.
    if (kind === 'ai' && args.package === 'travel' && this.deps.phaseRelevant?.(player, cellKey, ref.key) === true) {
      const leaves = leavesCell(cellKey, args);
      if (leaves) {
        if (vphase !== undefined && this.deps.walkEnd?.(player, ref, cellKey) === true) vphase = undefined;
        this.deps.walkDrop?.(player, ref.key);
      } else if (vphase === undefined && this.repeated(mineKey, this.now()) === undefined) {
        const got = this.deps.walk?.(player, ref, cellKey, this.sendsLater({ kind, cellKey, ref, args, script: o.script }));
        if (got === 'copy') vphase = this.deps.variantRoute?.(player, cellKey, ref.key);
        else if (got === 'full') { this.ownWalkIsPast(player.charId, ref.key, argSig(args)); this.dropUnsent(`${player.charId}|${ref.key}`); this.remember(mineKey, this.now()); this.deps.aiKept?.(player, o); return this.count(kind, 'deferred'); }
      }
    } else if (kind === 'ai' && vphase === undefined && this.deps.walkWaits?.(player, ref.key) === true) { // finding 1400
      // A wander about is the end of a walk (Hrisskar's last line, the script's last step); one on the spot is the pause
      // between two legs. Neither is about the shared one, which never went anywhere for them.
      if (args.package !== 'wander' || Number(args.range) > 0) this.deps.walkDrop?.(player, ref.key);
      if (args.package === 'wander') return this.count(kind, 'private');
    }
    if (waits && vphase === undefined && !(args.package === 'follow' || args.package === 'escort')) { // said again while it waits
      if (coming === null) {
        // OT3-3435: nobody walks, and it was the newest order. Not at once: this is before the rate limit, and a script that goes to and fro would never meet it.
        // One that waits in the line (1400) is no such walk: the line itself says when it is over.
        if (args.package === 'travel' && this.deps.walkWaits?.(player, ref.key) !== true) this.overLater(player, { kind, cellKey, ref, args, script: o.script }, undefined, argSig(args));
        return drop('absent_in_phase');
      }
      vphase = coming;
    }

    // Finding 054: an NPC ordered to fight another NPC fights for this character's quest (the
    // fight is the shared originals', but its deaths are theirs, killeffects.ts). Noted before the
    // repeat checks: a friend on the same quest step whose copy of the order is the idempotent
    // repeat of this one ordered the same fight.
    if (kind === 'combat' && args.on !== false && target !== undefined && !toPlayer) {
      this.deps.orderedFight?.(player, ref.key, target);
      this.deps.fightBegun?.(player, { ...o, args }); // finding 1478: theirs too when a stranger's bet began the same fight
    }

    // Repeats and rate. A player-relative order (it names or means the reporter) is per
    // character; any other is the same order whoever sends it.
    // OT3-1652 (finding 176): the werewolf form is a STATE of the actor: wildwereScript orders
    // BecomeWerewolf every frame on every client that sees a hound. Only a change is relayed (per
    // holder session, so a restarted peer's fresh actor takes it again).
    const wkey = kind === 'werewolf' ? `${holder.id}|${vphase ?? ''}|${ref.key}` : undefined;
    if (wkey !== undefined && this.werewolf.get(wkey) === args.on) return drop('idempotent');
    const at = this.now(), rate = ScriptOrders.buckets(String(player.charId), ref.key, kind, args);
    // Finding 625: hostile to the reporter, so it is an order about them too.
    const turnsHostile = kind === 'aisetting' && args.setting === 'fight' && args.op === 'set' && vphase === undefined
      && (args.value as number) >= HOSTILE_FIGHT && (this.deps.sharedFight?.(ref.key) ?? 0) < HOSTILE_FIGHT;
    const playerRelative = toPlayer || turnsHostile || (kind === 'combat' && args.on !== true);
    const sig = argSig(args);
    // Finding 514: the same order to the same BODY. Two characters at one quest step each have their
    // own copy of the NPC (`vphase`): without it in anyKey the second copy was never ordered.
    const slot = stateSlot(kind, args);
    const appliedKey = slot === undefined ? undefined : `${holder.id}|${vphase ?? ''}|${ref.key}|${slot}`;
    // Finding 2461: a walk out of the cell puts the NPC there for whoever's script orders it, and for nobody else. A stranger at the same step
    // within ten seconds had their own order dropped as this one said again, and the NPC stayed where it was for them.
    const putsForThem = kind === 'ai' && args.package === 'travel' && vphase === undefined && leavesCell(cellKey, args)
      && this.deps.phaseRelevant?.(player, cellKey, ref.key) === true;
    const anyKey = playerRelative || putsForThem ? undefined : `w|${vphase ?? ''}|${ref.key}|${kind}|${sig}`;
    const repeat = (why: 'duplicate' | 'idempotent' | 'rate'): OrderResult => {
      if (kind === 'ai') {
        this.deps.aiKept?.(player, o);
        // Finding 1361: nobody waits for a wander to arrive. "He is there", said for the pause, could meet the script's next walk.
        if (args.package !== 'wander') this.deps.aiRepeated?.(player, ref, vphase, cellKey, sig);
      }
      return drop(why);
    };
    const askKey = `${player.charId}|${ref.key}|${slot ?? ''}`;
    if (!settledReturn) {
      const since = slot === undefined ? 0 : this.turned(askKey, sig);
      const mine = this.repeated(mineKey, at), anyone = anyKey === undefined ? undefined : this.repeated(anyKey, at);
      if (mine !== undefined && mine > since) return repeat('duplicate');
      if (mine === undefined) this.remember(mineKey, at);
      if (anyone !== undefined && anyone > since) {
        // This character's script is where the other's was when it gave that order: what the other
        // asked after it is still ahead of this one (a friend's copy running a moment behind).
        const cur = slot === undefined ? undefined : this.asked.get(askKey);
        if (cur) cur.n = anyone;
        return repeat('idempotent');
      }
      if (mine !== undefined || anyone !== undefined) {
        this.remember(mineKey, at);
        this.settle(player.id, o, askKey, rate);
        return this.count(kind, 'deferred');
      }
    } else if (kind !== 'combat' && appliedKey !== undefined && this.applied.get(appliedKey)?.sig === sig) {
      return repeat('idempotent'); // it is what the actor was last told: the flicker ended where it began
    }
    // Finding 065 (s1343): a stat order is rated per STAT. Ra'tesh's bribe is seven stat orders on
    // Karrod in one frame (Short Blade, Block, Medium Armor, Strength, Speed, Health, Fatigue) and
    // the duel's end seven more: one bucket of six for the kind dropped the seventh (`rate`), so the
    // paid-for Karrod kept his Fatigue and the restore lost a stat. The per-character bound stands.
    // Finding 1760: AN ORDER THAT CHANGES NOTHING ASKS FOR NOTHING. A script's line without a condition of its own (a follower's
    // `SetHello 0`, `SetFight 100` on the ten vampires of Ashmelech) is said again every ten seconds. Six of those were the
    // actor's whole minute, and sixty the player's: the next order that did change something (`SetHello 30` at the walk's end,
    // said once) was dropped. A repeat of what the actor was last told, by the same character where it is about them, has an
    // allowance of its own; the actor may be a new one (the simulator restarted), so it still goes out.
    const told = appliedKey === undefined ? undefined : this.applied.get(appliedKey);
    const again = told !== undefined && told.sig === sig && (!playerRelative || told.by.has(player.id));
    if (again ? !this.withinRate(`g|${player.charId}`, ScriptOrders.MAX_SAME_PER_CHAR_PER_MIN, at)
      : !this.withinRate(rate.ref, ScriptOrders.perRef(kind), at) || !this.withinRate(rate.char, rate.charMax, at)) {
      if (kind === 'ai' && args.package === 'travel') {
        if (again) return repeat('rate'); // the body is on this very walk (a friend's, or theirs), or has done it
        // OT3-2504: a script says a walk once and then waits for the arrival. It is sent as soon as the minute has room, unless something newer is said.
        if (!settledReturn) {
          this.walkIsPast(player.charId, ref.key, vphase); // the newest word for this body is the one that waits, whoever said it
          this.settle(player.id, { kind, cellKey, ref, args, script: o.script }, askKey, rate);
          this.fullWalks.set(askKey, { refKey: ref.key, vphase, along: this.deps.walkGone?.(player, cellKey, ref.key) === true, sig });
        }
        this.overLater(player, { kind, cellKey, ref, args, script: o.script }, vphase, sig);
      } else if (kind === 'ai') this.deps.aiKept?.(player, o); // the walk before it is not wanted any more: left on the record, a restart gave it again
      return drop('rate');
    }
    if (anyKey !== undefined) this.remember(anyKey, at); // sent, not only asked for: a friend's same order is a repeat of it from here on
    if (wkey !== undefined) {
      if (this.werewolf.size >= ScriptOrders.MAX_REMEMBERED && !this.werewolf.has(wkey)) this.werewolf.clear();
      this.werewolf.set(wkey, args.on === true);
    }

    // Finding 124: a relative stat change is the actor's one-shot, not each client's.
    // Finding 125: the same for the other relative changes to the actor's own condition: a
    // ModFight / ModAlarm / ModFlee / ModHello (clientScript's `"Audenian Valius"->ModFight 30`
    // once its `state` local is set, per client) and a ModCurrent<stat> (PlagueOrdBasement's
    // `modcurrentfatigue -10000` knockout under its `knockedout` local). A dialogue result is a
    // line the player chose (an insult's ModFight 10 is repeatable in the single-player game too):
    // never deduped here.
    const relative = (kind === 'stat' && (args.op === 'mod' || args.op === 'modcurrent'))
      || (kind === 'aisetting' && args.op === 'mod');
    if (relative && kind === 'stat' && typeof args.value === 'number' && args.value > 0 && BY_LEVEL.has((o.script ?? '').toLowerCase())) {
      // Finding 1454: 100, 400 and 300 times the player's level. The one body has the most any one visitor would give it.
      const key = `${holder.id}|${vphase ?? ''}|${ref.key}|${String(args.stat)}`;
      const g = this.levelGifts.get(key) ?? { has: 0, of: new Map<string, Set<number>>() };
      const mine = g.of.get(player.charId) ?? new Set<number>();
      mine.add(args.value);
      if (g.of.size < 512) g.of.set(player.charId, mine);
      this.levelGifts.set(key, g);
      const more = [...mine].reduce((a, b) => a + b, 0) - g.has;
      if (more <= 0) return drop('mod_applied', { stat: String(args.stat), value: args.value });
      g.has += more;
      args.value = more;
    } else if (relative && typeof args.value === 'number' && args.value !== 0 && !(o.script ?? '').startsWith('@dialogue:')) {
      if (!this.countMod(holder.id, vphase, ref.key, o.script, kind, args)) return drop('mod_applied', { stat: String(args.stat ?? args.setting), value: args.value });
    }
    if (kind === 'stat' && args.stat === 'health' && vphase !== undefined) this.deps.barTaken?.(player, cellKey, ref.key, vphase, { ...o, args });

    // A follower / escort of THIS character: one owner per actor (the recruit's arbitration).
    if (kind === 'ai' && toPlayer && (args.package === 'follow' || args.package === 'escort')) {
      const escort = orderedWalkEnd(args, MAX_ABS_COORD); // finding 1064: a follow can have one as well
      // OT3-271: a phase-relevant NPC forks for this character; its copy carries the order.
      const forked = this.deps.escort?.(player, ref, cellKey, escort);
      if (appliedKey !== undefined) this.applied.delete(appliedKey); // finding 634: its escort drives it now
      if (forked === 'forked' || forked === 'already') {
        log('info', 'world.script_order', { from: player.name, kind, cellKey, key: ref.key, script: o.script ?? null, escort: forked });
        return this.count(kind, forked === 'forked' ? 'escort_forked' : 'escort_already');
      }
      if (forked === 'capped') {
        player.peer.sendEvent('ScriptOrderRefused', { ...objRefToJs(ref), cellKey, kind, why: 'escort_capped' });
        return drop('escort_capped');
      }
      if (forked === 'refused' || coming !== undefined) return drop('escort_refused'); // never the one at home
      const claim = await this.deps.claimFollow(player, ref, cellKey, escort);
      if (claim !== 'ok') {
        player.peer.sendEvent('ScriptOrderRefused', {
          ...objRefToJs(ref), cellKey, kind, why: claim === 'owned' ? 'follower_owned' : 'follower_cap',
        });
        // OT3-278 (F5): said to the player too, not only to the log and the scenario mirror.
        if (claim === 'owned') player.peer.sendEvent('ChatMessage', serverLine(msg('srv.follow.owned_later')));
        return drop(claim === 'owned' ? 'follower_owned' : 'follower_cap');
      }
    }

    // OT3-271: "stay here" / "walk there" for an NPC they escort: the escort is over, it stays.
    if (kind === 'ai' && !(toPlayer && (args.package === 'follow' || args.package === 'escort'))
      && this.deps.escortOrderEnd?.(player, ref.key) === true) {
      this.count(kind, 'escort_ended');
      if (args.package !== 'travel') return 'escort_ended';
      // Finding 2464: the walk itself was dropped here, and a script that waits for its end (dulniScript, rigmorScript) waited for good. The
      // copy that followed is gone: the walk is for whoever stands there now, asked for anew as the script's first word to them.
      this.recent.delete(mineKey);
      return this.handle(player, o, true);
    }
    // OT3-357: travel / wander on the shared original of a phase-relevant NPC.
    const pkg = kind === 'ai' ? args.package : undefined;
    if ((pkg === 'travel' || pkg === 'wander') && vphase === undefined && !toPlayer
      && this.deps.phaseRelevant?.(player, cellKey, ref.key) === true) {
      if (pkg === 'travel' && EXTERIOR.test(cellKey) && typeof args.x === 'number' && typeof args.y === 'number') {
        const dest = exteriorCellOf(args.x, args.y);
        if (dest !== cellKey && this.deps.relocateForOrder?.(player, ref, cellKey,
          { cellKey: dest, x: args.x, y: args.y, z: typeof args.z === 'number' ? args.z : 0 }, o.script) === true) {
          log('info', 'world.script_order', { from: player.name, kind, cellKey, key: ref.key, script: o.script ?? null, relocated: dest });
          return this.count(kind, 'relocated');
        }
        // Finding 2461: not even for them, so for nobody. Handed on, it sent the NPC everybody shares out of the cell.
        // Nobody walks, so nobody will say "arrived": their script hears it now, or waits for good (OT3-3435).
        if (dest !== cellKey) { this.deps.walkRefused?.(player, ref, cellKey, sig); return drop('relocate_refused'); }
      }
      if (this.deps.talkedToByOther?.(player, ref.key) === true) {
        this.defer(player.id, { kind, cellKey, ref, args, script: o.script });
        log('info', 'world.script_order', { from: player.name, kind, cellKey, key: ref.key, script: o.script ?? null, deferred: 'in_conversation' });
        return this.count(kind, 'deferred');
      }
    }
    // OT3-358: StartCombat on a story NPC forks it for the character before the order lands, so a
    // bystander in the same cell is never attacked by the shared original.
    if ((turnsHostile || (kind === 'combat' && args.on !== false && toPlayer)) && vphase === undefined && this.deps.forkForCombat) {
      const forked = this.deps.forkForCombat(player, ref, cellKey);
      if (forked === 'forked' || forked === 'already') vphase = this.deps.variantRoute?.(player, cellKey, ref.key);
      else if (forked !== 'not_forkable') {
        if (forked === 'capped' && (kind === 'combat' || this.deps.onePerson?.(o.script) === true)) this.deps.fightWaits?.(player, { ...o, args });
        return drop('fork_refused', { fork: forked });
      }
      // Finding 1453: Almalexia in the Clockwork City. She stands there by the character's own quest, so there is no copy,
      // and the one body of the sim peer serves everybody who gets that far. Raised for good, it struck the next player in
      // her speech, their controls held. It is a fight with them, and with the friends they brought.
      const mates = turnsHostile && forked === 'not_forkable' ? this.deps.broughtIn?.(player, cellKey, ref.key) : undefined;
      if (mates) {
        const fight: OrderInput = { kind: 'combat', cellKey, ref, args: { on: true, target: 'player' }, script: o.script };
        for (const p of [player, ...mates]) { this.forward(holder, p, fight, undefined); this.deps.fightBegun?.(p, fight); }
        return this.count(kind, 'forwarded');
      }
    }
    this.forward(holder, player, { kind, cellKey, ref, args, script: o.script, ...(o.again ? { again: true } : {}) }, vphase);
    if (kind === 'combat' && args.on !== false && toPlayer) this.deps.fightBegun?.(player, o); // finding 1378
    // Finding 1453: his copy goes away with them as after a StartCombat, and the script raises him once (the Talos traitors).
    if (turnsHostile && vphase !== undefined && this.deps.onePerson?.(o.script) === true) this.deps.fightBegun?.(player, o);
    return this.count(kind, 'forwarded');
  }

  /** The walk that waits in the line (findings 1400 and 2270) goes out to whichever body is theirs by then. */
  private sendsLater(o: OrderInput): (p: Player) => void {
    return (p) => {
      const id = this.deps.holderOf(o.cellKey), to = id === undefined ? undefined : this.deps.player(id);
      if (to && to.id !== p.id) this.forward(to, p, o, this.deps.variantRoute?.(p, o.cellKey, o.ref.key));
    };
  }

  /** Finding 2270: THE LEADER'S STORY HAS PUT AWAY WHOM THIS FRIEND'S SCRIPT SENDS ON. The simulator has nobody to send while the friend sees
   *  the leader's world, and the refused order was forgotten: the script waited for good, also after the two had parted. The walk waits in the
   *  line of finding 1400: it goes out when the friend is in their own world again, and after a while the script hears that it is over. */
  private orderWhileAway(player: Player, o: OrderInput): OrderResult {
    const { cellKey, ref, args } = o, k = `${player.charId}|${ref.key}`, sig = argSig(args);
    if (this.unsent.get(k)?.sig !== sig) this.dropUnsent(k);
    if (args.package !== 'travel') { // on the spot: the pause between two legs. Anything else is the end of the walk
      if (args.package !== 'wander' || Number(args.range) > 0) this.deps.walkDrop?.(player, ref.key);
      return 'absent_in_phase';
    }
    const { x, y, z } = args;
    if (typeof x !== 'number' || typeof y !== 'number' || ![x, y, z ?? 0].every((v) => typeof v === 'number' && Math.abs(v) <= MAX_ABS_COORD)) return 'absent_in_phase';
    const key = `c|${player.charId}|${ref.key}|${o.kind}|${sig}`;
    if (this.deps.walkLined?.(player, ref.key) === true && this.repeated(key, this.now()) !== undefined) return 'duplicate';
    let theirs = o, home: string | undefined; // in the cell he stands in, in their own world
    const away = this.deps.walkAway?.(player, ref, cellKey, (at, from) => {
      theirs = { ...o, cellKey: at };
      home = from;
      return leavesCell(at, args) ? undefined : this.sendsLater(theirs);
    });
    if (away !== true) return 'absent_in_phase';
    if (leavesCell(theirs.cellKey, args)) { // in their own world he stands there from now on, as in finding 1360, and nobody walks
      this.deps.walkDrop?.(player, ref.key);
      const at = /^(-?\d+),(-?\d+)$/.exec(theirs.cellKey);
      const there = at !== null && Math.abs(Math.floor(x / 8192) - Number(at[1])) <= 2 && Math.abs(Math.floor(y / 8192) - Number(at[2])) <= 2
        && this.deps.relocateForOrder?.(player, ref, theirs.cellKey, { cellKey: exteriorCellOf(x, y), x, y, z: typeof z === 'number' ? z : 0 }, o.script, home) === true;
      this.overLater(player, theirs, undefined, sig, !there);
      return 'absent_in_phase';
    }
    this.remember(key, this.now());
    this.deps.aiKept?.(player, theirs);
    log('info', 'world.script_order', { from: player.name, kind: o.kind, cellKey: theirs.cellKey, key: ref.key, script: o.script ?? null, deferred: 'away_with_leader' });
    return 'deferred';
  }

  private forward(holder: Player, player: Player, o: OrderInput, vphase: string | undefined): void {
    const { kind, cellKey, ref, args } = o;
    const script = o.script === undefined ? undefined : str(o.script, MAX_RECORD_ID + 16);
    if (kind === 'ai') this.dropUnsent(`${player.charId}|${ref.key}`); // OT3-3435: whichever body it goes to (their copy may have come since)
    if (kind === 'ai' || (kind === 'combat' && args.on !== false)) this.walkIsPast(player.charId, ref.key, vphase);
    holder.peer.sendEvent('ScriptOrder', {
      ...objRefToJs(ref), cellKey, kind, args, by: player.id, ...(script !== undefined ? { script } : {}),
      ...(vphase !== undefined ? { vphase } : {}), ...(o.again ? { again: true } : {}), ...(o.made !== undefined ? { made: o.made } : {}),
    });
    if (kind === 'ai') this.deps.aiKept?.(player, o); // finding 1476
    if (kind === 'ai') this.deps.aiOrdered?.(player, ref, vphase, cellKey, args.package === 'wander' && Number(args.range) > 0, argSig(args),
      args.package === 'travel' ? { o, holder: holder.id } : undefined); // findings 703, 1400 and 2001
    if (kind === 'ai' && args.package === 'travel') this.joinWalk(ref, vphase, argSig(args));
    const slot = stateSlot(kind, args);
    if (slot !== undefined) {
      if (this.applied.size >= ScriptOrders.MAX_REMEMBERED) this.applied.clear();
      const key = `${holder.id}|${vphase ?? ''}|${ref.key}|${slot}`, sig = argSig(args), told = this.applied.get(key);
      if (told?.sig === sig) told.by.add(player.id); // friends whose pages say the same line, each about themselves
      else this.applied.set(key, { sig, by: new Set([player.id]) });
    }
    log(kind === 'ai' || kind === 'combat' ? 'debug' : 'info', 'world.script_order', {
      from: player.name, to: holder.name, kind, cellKey, key: ref.key, script: script ?? null,
    });
  }

  /** OT3-357: hold a travel / wander order until no other character talks to the NPC. There is one
   *  body, so the newest order whose player is still in reach is the one that goes out. */
  private defer(playerId: number, o: OrderInput): void {
    const refKey = o.ref.key;
    const prev = this.deferred.get(refKey);
    if (prev) clearTimeout(prev.timer);
    const orders = prev?.orders ?? new Map<number, OrderInput>();
    orders.delete(playerId); // re-inserted: the newest is last
    orders.set(playerId, o);
    const since = prev?.since ?? this.now();
    const wait = (): void => {
      const timer = guardedTimeout('script_order_defer', step, ScriptOrders.ORDER_DEFER_STEP_MS);
      timer.unref?.();
      this.deferred.set(refKey, { timer, since, orders });
    };
    const step = (): void => {
      let next: { player: Player; order: OrderInput } | undefined;
      let asker: Player | undefined; // out of reach counts only when the conversation is over
      for (const [id, order] of orders) {
        const player = this.deps.player(id);
        if (!player) { orders.delete(id); continue; } // they left: their order goes with them
        asker = player;
        if (cellsVisible(player.cellKey, order.cellKey)) next = { player, order };
      }
      asker = next?.player ?? asker;
      if (asker && this.deps.talkedToByOther?.(asker, refKey) === true && this.now() - since < ScriptOrders.ORDER_DEFER_MAX_MS) {
        wait();
        return;
      }
      this.deferred.delete(refKey);
      if (orders.size === 0) return;
      const holderId = next && this.deps.holderOf(next.order.cellKey);
      const holder = holderId === undefined ? undefined : this.deps.player(holderId);
      if (!next || !holder || holder.id === next.player.id) {
        if (next && !holder) this.deps.unheard?.(next.player, next.order); // finding 2001
        this.count(o.kind, 'no_holder');
        return;
      }
      this.forward(holder, next.player, next.order, undefined);
      this.count(next.order.kind, 'forwarded');
    };
    wait();
  }

  private makes = 0;
  /** Finding 2260: a new private copy of theirs is as their scripts made him. Not through handle(): nothing here is a repeat. */
  remake(holder: Player, player: Player, cellKey: string, ref: ObjRef, vphase: string, orders: readonly { kind: string; args: Record<string, JsLike>; script: string }[],
    again = false, // a simulator that takes the cell loads the place first (finding 1476), or has him still
    waiting: (o: { kind: string; args: Record<string, JsLike>; script: string }) => OrderInput | undefined = () => undefined, // the same order, said while nobody had the cell
    barsKnown: ReadonlySet<'hp' | 'mp' | 'ft'> = new Set()): void { // the bars the copy stands up with as it had them: taken from it already (OT3-3405)
    const made = ++this.makes;
    const unsaid: { o: OrderInput; undo: () => void }[] = [];
    for (const o of orders) {
      if (!orderArgsOk(o.kind, o.args)) continue; // a record from elsewhere
      const w = again ? waiting(o) : undefined;
      const known = isBar(o) && barsKnown.has(BAR_OF[String(o.args.stat)]!);
      if (known && w !== undefined) continue; // what nobody has heard yet is told by itself (finding 2001)
      if (isBar(o) && o.args.stat === 'health') this.deps.barTaken?.(player, cellKey, ref.key, vphase, { ...o, cellKey, ref });
      if (known) { // counted, so a friend who pays now takes nothing more
        this.countMod(holder.id, vphase, ref.key, o.script, o.kind, o.args, true);
        continue;
      }
      const wolf = `${holder.id}|${vphase}|${ref.key}`, was = this.werewolf.get(wolf);
      const mod = this.modKey(holder.id, vphase, ref.key, o.script, o.kind, o.args), had = this.modNet.get(mod);
      if (o.kind === 'werewolf') this.werewolf.set(wolf, o.args.on === true);
      if (o.kind === 'stat' && (o.args.op === 'mod' || o.args.op === 'modcurrent') && Number(o.args.value) !== 0) {
        // The new body has nothing yet; counted, so a friend who pays while it stands does not take it from him twice.
        this.countMod(holder.id, vphase, ref.key, o.script, o.kind, o.args, true);
      }
      const now = this.modNet.get(mod);
      if (w !== undefined) unsaid.push({ o: w, undo: () => {
        if (o.kind === 'werewolf') { if (was === undefined) this.werewolf.delete(wolf); else this.werewolf.set(wolf, was); }
        if (this.modNet.get(mod) === now) { if (had === undefined) this.modNet.delete(mod); else this.modNet.set(mod, had); }
      } });
      this.forward(holder, player, { kind: o.kind, cellKey, ref, args: { ...o.args }, script: o.script, made, ...(again ? { again: true as const } : {}) }, vphase);
    }
    if (unsaid.length === 0) return;
    if (this.unsaid.size >= 256) this.unsaid.delete(this.unsaid.keys().next().value!);
    this.unsaid.set(made, { holder: holder.id, charId: player.charId, orders: unsaid });
  }

  /** Finding 2260: the givings with something in them that no simulator had heard, until the simulator says that the body stands already. */
  private readonly unsaid = new Map<number, { holder: number; charId: string; orders: { o: OrderInput; undo: () => void }[] }>();
  /** That simulator left the giving `made` out: what was said into the gap has not reached the body, and does not count as done. */
  bodyStays(holderId: number, made: number): { charId: string; orders: OrderInput[] } | undefined {
    const g = this.unsaid.get(made);
    if (!g || g.holder !== holderId) return undefined;
    this.unsaid.delete(made);
    for (const x of g.orders) x.undo();
    return { charId: g.charId, orders: g.orders.map((x) => x.o) };
  }

  private modKey(holderId: number, vphase: string | undefined, refKey: string, script: string | undefined, kind: string, args: Record<string, JsLike>): string {
    const what = kind === 'stat' ? `${args.op}:${String(args.stat)}` : `ai:${String(args.setting)}`;
    return `${holderId}|${vphase ?? ''}|${refKey}|${(script ?? '').toLowerCase()}|${what}|${Math.abs(Number(args.value))}`;
  }

  /** One script's relative change of one actor: false when the body has it already (once each way). */
  private countMod(holderId: number, vphase: string | undefined, refKey: string, script: string | undefined, kind: string, args: Record<string, JsLike>, fresh = false): boolean {
    const value = Number(args.value);
    const key = this.modKey(holderId, vphase, refKey, script, kind, args);
    const sign = Math.sign(value);
    if (fresh) this.modNet.delete(key); // a new body
    const cur = this.modNet.get(key);
    const next = (cur?.net ?? 0) + sign;
    const first = cur?.first ?? sign;
    if (next !== 0 && next !== first) return false;
    if (this.modNet.size >= ScriptOrders.MAX_REMEMBERED && !cur) this.modNet.clear();
    this.modNet.set(key, { net: next, first });
    return true;
  }

  /** Finding 1479: a private copy went away, or (`renamed`) goes on in another phase. The next one in this phase (the one who left
   *  is back, or a stranger is at the same step) is a fresh body that fights nobody: the order that sets it on somebody is no repeat. */
  forgetCopyFight(refKey: string, vphase: string, renamed = false): void {
    const any = `w|${vphase}|${refKey}|combat|`, mine = `|${refKey}|combat|`;
    for (const k of this.recent.keys()) if (k.startsWith(any) || (!renamed && k.startsWith('c|') && k.includes(mine))) this.recent.delete(k);
  }

  /** Finding 2424: a private copy died: what `forgetActor` does, for this copy and the characters whose copy it is. A spriggan killed
   *  again within ten seconds, in a fight that was still on, had her second Resurrect dropped as a repeat of the first. */
  forgetCopyLife(refKey: string, vphase: string, charIds: readonly string[]): void {
    const copy = `|${vphase}|${refKey}|`, own = charIds.map((c) => `${c}|${refKey}|`);
    for (const k of this.recent.keys()) if (k.startsWith(`w${copy}`) || own.some((o) => k.startsWith(`c|${o}`))) this.recent.delete(k);
    for (const k of this.asked.keys()) if (own.some((o) => k.startsWith(o))) this.asked.delete(k);
    for (const k of [...this.returning.keys()]) if (own.some((o) => k.startsWith(o))) this.stopReturning(k);
    for (const k of this.applied.keys()) if (k.includes(copy)) this.applied.delete(k);
    for (const k of this.modNet.keys()) if (k.includes(copy)) this.modNet.delete(k);
    for (const k of this.werewolf.keys()) if (k.endsWith(`|${vphase}|${refKey}`)) this.werewolf.delete(k);
  }

  /** Finding 124: the actor died (or was reset): its next life takes its scripts' changes again. */
  forgetActor(refKey: string): void {
    const tag = `|${refKey}|`;
    for (const k of this.modNet.keys()) if (k.includes(tag)) this.modNet.delete(k);
    for (const k of this.levelGifts.keys()) if (k.includes(tag)) this.levelGifts.delete(k);
    // Finding 630: nor are its next life's orders the repeats of the last one's. A spriggan killed
    // twice within ORDER_REPEAT_MS had its second Resurrect (the same bare order) dropped as a
    // duplicate, and her script, which orders it once, waited for a third death for good.
    for (const k of this.recent.keys()) if (k.includes(tag)) this.recent.delete(k);
    for (const k of this.asked.keys()) if (k.includes(tag)) this.asked.delete(k);
    for (const k of this.applied.keys()) if (k.includes(tag)) this.applied.delete(k);
    for (const k of [...this.returning.keys()]) if (k.includes(tag)) this.stopReturning(k);
    // OT3-1652: a respawned actor is a man again; its next BecomeWerewolf is a change.
    for (const k of this.werewolf.keys()) if (k.endsWith(`|${refKey}`)) this.werewolf.delete(k);
  }

  /** Clears waiting orders (shutdown, tests). */
  close(): void {
    for (const d of this.deferred.values()) clearTimeout(d.timer);
    this.deferred.clear();
    for (const k of [...this.unsent.keys()]) this.dropUnsent(k);
    for (const k of [...this.returning.keys()]) this.stopReturning(k);
    for (const e of this.early.values()) clearTimeout(e.timer);
    this.early.clear();
  }
}

/** Finding 634: the state of the actor an order sets, undefined for a one-shot (a cast, a relative change). */
export function stateSlot(kind: string, args: Record<string, JsLike>): string | undefined {
  if (kind === 'ai' || kind === 'combat') return kind;
  return kind === 'aisetting' && args.op === 'set' ? `aisetting:${String(args.setting)}` : undefined;
}

/** Order args as a stable string (numbers to the unit: a re-issued AiTravel recomputes floats).
 *  Finding 1361: AiWander names no place. The one in the order is where the page saw the actor stand (OpAiWander), and the
 *  simulator does not use it. Counted, `AiWander 0`, said in every frame of a pause, was a new order for each last step. */
export function argSig(args: Record<string, JsLike>): string {
  const keys = args.package === 'wander' ? Object.keys(args).filter((k) => k !== 'x' && k !== 'y' && k !== 'z') : Object.keys(args);
  return keys.sort().map((k) => {
    const v = args[k];
    return `${k}=${typeof v === 'number' ? Math.round(v) : typeof v === 'string' ? v.toLowerCase() : JSON.stringify(v)}`;
  }).join(',');
}
