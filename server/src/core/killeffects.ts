// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-292: A KILL'S SCRIPT CONSEQUENCES ARE THE KILLER'S (with [sharing] scriptClasses OFF).
//
// With the class table off every engine runs every MWScript. An NPC dies on the sim peer and
// every client that sees its puppet die runs that NPC's local script, where `OnDeath` reads 1:
// each bystander's own engine writes the journal stage / story global the death reaches, for a
// kill they did not make (the ON-mode grant in mwscript OpOnDeath is skipped for a script that
// is not Client-class, and with the table off none is). No engine change fixes that for Monday,
// so the server judges what a client reports:
//
//   A client's JournalEntry (quest, index) or story GlobalVarUpdate is KILL-REACHED when an
//   actor whose death the game data links to it (story-kills.json for stages; an OnDeath script
//   attached to the actor writing that global, script-classes.json) died within WINDOW_MS in a
//   cell the reporter can see. It is the reporter's own when the death names no killer (a guard,
//   a fall: the witness rule worldstate actorDeath already applies to the kill tally), when the
//   reporter is the killer, or a party member of the killer the OT3-90 party-credit rule would
//   credit (quests.ts creditEligible: online, co-present, at the keyboard). Anyone else is a
//   BYSTANDER.
//
// [sharing] killEffectCheck: off | observe (default: count + log, apply anyway) | enforce (the
// bystander's report is not applied to their character).
//
// OT3-319: WHO KILLED IT. ActorDeath's killerPlayerId is the HOLDER that reported the death
// (actors.lua ownIdFn), so a peer-held NPC's death names the sim peer: no human. The server never
// sees a melee blow either (the peer's avatar swings, combat.lua), so "the killer" is the set of
// FIGHTERS: a human killerId (a degraded-mode holder), the actor's combat target at death, and
// every human it targeted (ActorAI combat) or who landed a relayed hit on it (combat.ts:
// spells, test hooks) within ASSIST_MS. No fighter = the witness rule. The peer also names, with
// the death (ActorDeath `hitters`), every player whose avatar, summon or follower landed a blow in
// the last 30 s, so a melee co-fighter the NPC never targeted, and a summon's kill, are fighters.
//
// OT3-616: BEING ATTACKED IS NOT FIGHTING. A hostile NPC targets whoever is in the room, so the
// targeting proxy (ActorAI combat, the target at death) made the bystander it swung at an owner
// of the death: s430's B, who never touched Odaishah, got the writ's stage 90, the tally and the
// OnDeath grant. The blows are now known (the peer's `hitters`, relayed hits), so a target counts
// only when NO human is known to have landed one (degraded attribution: a peer without
// `hitters`); next to a known hitter it is a bystander like any other witness.
//
// OT3-616: A REPLAYED DEATH IS STILL THE KILLER'S. The death stays on the cell's record, and a
// client that enters the cell (or relogs in it) kills its puppet to match: with the class table
// off the corpse's script read OnDeath again on that engine, so s430's B, refused inside the
// window, relogged beside the body and reported the writ's stage 90 a minute later, when no death
// was "recent" any more and every report was applied. New clients no longer replay OnDeath for a
// recorded death (actors.lua, mp.muteOnDeath); for the ones that do, a death a human fought is
// remembered with the CHARACTERS it belongs to (the fighters and the party sharing it at that
// moment: a relog changes the player id, not the character) for REPLAY_MS, and a stage or global
// it reaches, reported later from a cell that sees it by a character it does not belong to, is
// judged like a bystander's (not while they are talking: a dialogue result is theirs). A death
// nobody fought stays every arrival's, as before; the coarse effect kinds (item, faction, topic)
// are judged in the 15 s window only.
import { log } from '../log';
import { metrics } from '../metrics';
import { cellsVisible } from './movement';
import type { Player } from './players';

export type KillEffectMode = 'off' | 'observe' | 'enforce';

export interface KillEffectsCtx {
  mode(): KillEffectMode;
  isKillStage(actor: string, quest: string, index: number): boolean;
  isKillGlobal(actor: string, name: string): boolean;
  /** OT3-319: does an OnDeath script on `actor` give the player an item / faction / topic effect? */
  isKillEffect?(actor: string, kind: 'item' | 'faction' | 'topic'): boolean;
  /** OT3-616: does an OnDeath script on `actor` add `spell` to the player (Dagoth Gares:
   *  corprus)? 'exact' = the script names it; 'coarse' = it adds some spell (an older table). */
  isKillSpell?(actor: string, spell: string): 'exact' | 'coarse' | false;
  /** OT3-319: is this player in a conversation, or just out of one? Its effects are its own. */
  talking?(p: Player): boolean;
  /** Finding 1554: `p`'s own engine reports something a death's script may have done. `moved`: by how much a global changed. */
  reported?(p: Player, kind: 'global' | 'item' | 'faction' | 'topic', what: string, moved?: number): void;
  /** The killer's party members this reporter shares the kill with (OT3-90 rule). */
  sharesKill(killerId: number, reporter: Player): boolean;
  /** Finding 472: does a speaker's own script count this record's deaths into a local their journal
   *  lines filter on (Ignatius's robots: BotDead)? A fight ordered on it is the orderer's alone. */
  ownDeath?(recordId: string): boolean;
  /** Finding 1180: does `p`, who struck no blow, still need the dead for their own story (content-table.ts storyGoesOnWith)?
   *  Then a friend's kill is not theirs. `wanted` (finding 1284): a line of a fighter's own began the fight. */
  keepsForStory?(recordId: string, p: Player, fighters: number[], wanted: boolean): boolean;
  /** OT3-319: is this id an online human (not the sim peer, not a bot)? ActorDeath's
   *  killerPlayerId is the reporting HOLDER (actors.lua ownIdFn), so a peer-held NPC's death
   *  names the peer: that is no killer at all. Unset (tests) = every id is a human. */
  isHuman?(id: number): boolean;
  /** Finding 569: the id the character of session `id` has now (players.ts sameCharacter). */
  idNow?(id: number): number;
  /** OT3-616: the online player with this id (a death's owners are kept by character). Unset
   *  (tests) = owners are known by player id only, and no death is remembered past the window. */
  playerOf?(id: number): Player | undefined;
}

/** A death as noteKill / tallyCredit hear it (worldstate.ts actorDeath / variantDeath). */
export interface KillInfo { recordId: string; cellKey: string; killerId?: number; refKey?: string; foe?: number; hitters?: number[];
  /** OT3-616: the humans who saw it die (worldstate onKill): the party sharing it is among them. */
  witnesses?: number[];
  /** Finding 2263: with no fighter it is everybody's who saw it, whatever they need: a knockout (nobody died), the death of a private copy. */
  all?: true;
  /** Finding 1469: they keep this death for good whatever the rules of party credit say (a private fight's partners): it is theirs. */
  holders?: number[] }
// `fighters`: the humans who fought it (OT3-319): a human killerId, the actor's last combat
// target, and anyone who hit it or was its target within ASSIST_MS. Empty = no human killer
// known (a guard, a fall, and -- ActorDeath names the HOLDER -- most peer-held deaths).
// `owners` (OT3-616): the charIds it belongs to, when a human fought it and they could be resolved.
// `solo` (finding 472): the fighters whose party does not share this death (soloOf).
interface Death { recordId: string; cellKey: string; fighters: number[]; solo?: number[]; wanted?: number[]; all?: true; at: number; owners?: Set<string>; replay?: true }
type Recent = Map<string, Map<number, number>>;

export class KillEffects {
  static WINDOW_MS = 15_000;
  /** OT3-319: a hit on (or being the target of) an actor this long before its death is an assist. */
  static ASSIST_MS = 30_000;
  /** OT3-616: how long a fought death is remembered with its owners, against a replayed OnDeath. */
  static REPLAY_MS = 6 * 3600_000;
  private static readonly MAX = 256;
  private static readonly MAX_SETTLED = 1024;
  private deaths: Death[] = [];
  // OT3-616: the fought deaths of the last REPLAY_MS, oldest first (the window's are in `deaths` too).
  private settled: Death[] = [];
  // refKey -> human id -> when they last landed a relayed hit on it (combat.ts).
  private fights: Recent = new Map();
  // OT3-616: refKey -> human id -> when it last targeted them (ActorAI combat). Weak evidence.
  private targets: Recent = new Map();
  // Finding 054: refKey (the ordered attacker) or `rec:<record id>` (the actor it was ordered to
  // fight) -> human id -> when their script ordered that fight. Kept ORDER_MS.
  private ordered: Recent = new Map();
  // Finding 136: the ordered attacker's refKey -> the record id it was ordered to fight (last order).
  private orderedTarget = new Map<string, string>();
  // Finding 1284: refKey -> human id -> when their own dialogue line made that actor fight them. Kept TALK_MS.
  private talkFights: Recent = new Map();
  static TALK_MS = 2 * 3600_000;
  /** Finding 054: how long a scripted NPC-on-NPC fight stays its orderer's. */
  static ORDER_MS = 120_000;

  /** OT3-319: `playerId` landed a harmful hit on actor `refKey` (combat.ts actorHit). */
  noteFight(refKey: string, playerId: number, now = Date.now()): void {
    this.note(this.fights, refKey, playerId, now);
  }

  /** OT3-616: actor `refKey` made `playerId` its combat target (ActorAI). A fighter only when
   *  no human is known to have landed a blow on it (fightersOf). */
  noteTarget(refKey: string, playerId: number, now = Date.now()): void {
    this.note(this.targets, refKey, playerId, now);
  }

  /** OT3-1063 (finding 054): `playerId`'s quest script ordered actor `refKey` to fight the actor of
   *  record `targetRecordId` (a dialogue result's `Therana->StartCombat "Ra'Zahr"`, scriptorders.ts).
   *  Neither is a human's fight, so a death in it named no fighter and every witness owned it: a
   *  friend standing in the room took the quest NPC's `dead` fact for good. The fight is the
   *  ordering character's: both actors count them as a fighter for ORDER_MS. */
  noteOrderedFight(refKey: string, targetRecordId: string, playerId: number, now = Date.now()): void {
    this.note(this.ordered, refKey, playerId, now);
    this.note(this.ordered, `rec:${targetRecordId.toLowerCase()}`, playerId, now);
    if (this.ctx.mode() !== 'off') {
      if (this.orderedTarget.size >= 4096 && !this.orderedTarget.has(refKey)) this.orderedTarget.delete(this.orderedTarget.keys().next().value as string);
      this.orderedTarget.set(refKey, targetRecordId.toLowerCase());
    }
  }

  /** Finding 1284: a line `playerId` spoke set actor `refKey` on them (Eno Hlaalu, "Slay him"): this death, if it comes, is
   *  what they chose, as if a quest of theirs had asked for it. Kept TALK_MS: they may run and come back. */
  noteTalkFight(refKey: string, playerId: number, now = Date.now()): void {
    this.note(this.talkFights, refKey, playerId, now);
  }
  /** Whose own line began this fight: a fighter among them, or nobody. A friend who chose it as well has their part of it. */
  private wantedBy(kill: KillInfo, fighters: number[], now: number): number[] | undefined {
    const by = [...(kill.refKey !== undefined ? this.talkFights.get(kill.refKey) : undefined) ?? []].flatMap(([id, at]) => (now - at <= KillEffects.TALK_MS ? [this.idNow(id)] : []));
    return by.some((id) => fighters.includes(id)) ? by : undefined;
  }

  /** Finding 136: the NPC fight a script ordered actor `refKey` into, while it is live (ORDER_MS):
   *  its target's record and the humans whose scripts ordered it. Undefined when none. */
  orderedFightOf(refKey: string, now = Date.now()): { target: string; by: number[] } | undefined {
    const target = this.orderedTarget.get(refKey);
    const m = this.ordered.get(refKey);
    if (target === undefined || !m) return undefined;
    const by = [...m].filter(([, at]) => now - at <= KillEffects.ORDER_MS).map(([id]) => id);
    return by.length > 0 ? { target, by } : undefined;
  }

  private note(map: Recent, refKey: string, playerId: number, now: number): void {
    if (this.ctx.mode() === 'off' || (this.ctx.isHuman && !this.ctx.isHuman(playerId))) return;
    let m = map.get(refKey);
    if (!m) {
      if (map.size >= 4096) KillEffects.pruneRecent(map, now, map === this.ordered ? KillEffects.ORDER_MS : map === this.talkFights ? KillEffects.TALK_MS : KillEffects.ASSIST_MS);
      map.set(refKey, (m = new Map()));
    }
    m.set(playerId, now);
  }

  private static pruneRecent(map: Recent, now: number, ms = KillEffects.ASSIST_MS): void {
    for (const [k, m] of map) {
      for (const [id, at] of m) if (now - at > ms) m.delete(id);
      if (m.size === 0) map.delete(k);
    }
  }

  /** Finding 569: a blow is the character's, not the session's. */
  private idNow(id: number): number { return this.ctx.idNow?.(id) ?? id; }

  /** The humans credited with fighting this death (see Death.fighters): those who dealt it
   *  damage; the ones it merely targeted only when nobody is known to have (OT3-616). */
  fightersOf(kill: KillInfo, now = Date.now()): number[] {
    const out = new Set<number>();
    const human = (id: number | undefined): id is number => id !== undefined && (this.ctx.isHuman?.(id) ?? true);
    const recent = (map: Recent) => {
      for (const [id, at] of (kill.refKey !== undefined ? map.get(kill.refKey) : undefined) ?? []) {
        if (now - at <= KillEffects.ASSIST_MS) out.add(this.idNow(id));
      }
    };
    const struck = [kill.killerId, ...(kill.hitters ?? [])].map((id) => (id === undefined ? id : this.idNow(id)));
    for (const id of struck) if (human(id)) out.add(id);
    recent(this.fights);
    // Finding 054: a fight a character's quest script ordered is theirs (noteOrderedFight).
    for (const key of [kill.refKey, `rec:${kill.recordId.toLowerCase()}`]) {
      for (const [id, at] of (key !== undefined ? this.ordered.get(key) : undefined) ?? []) {
        if (now - at <= KillEffects.ORDER_MS && human(this.idNow(id))) out.add(this.idNow(id));
      }
    }
    if (out.size > 0) return [...out];
    const foe = kill.foe === undefined ? undefined : this.idNow(kill.foe);
    if (human(foe)) out.add(foe);
    recent(this.targets);
    return [...out];
  }

  /** Is `p` the death's own: a fighter, a party member sharing a fighter's kill, or anyone when no human fought it (finding 2263: unless
   *  their own story still needs the dead alive)? */
  private owns(recordId: string, fighters: number[], p: Player, solo: readonly number[] = [], wanted?: readonly number[], all = false): boolean {
    if (fighters.length === 0) return all || this.ctx.mode() === 'off' || this.ctx.keepsForStory?.(recordId, p, fighters, false) !== true;
    return fighters.includes(p.id)
      || (fighters.some((f) => !solo.includes(f) && this.ctx.sharesKill(f, p)) && (wanted?.includes(p.id) === true || this.ctx.keepsForStory?.(recordId, p, fighters, wanted !== undefined) !== true));
  }

  /** Finding 1180: a private copy fell with `p` standing by: is the death not theirs, because their own story with the dead goes on? */
  spared(kill: KillInfo, p: Player, now = Date.now()): boolean {
    if (p.system === true || !this.ctx.keepsForStory) return false;
    const fighters = this.fightersOf(kill, now), wanted = this.wantedBy(kill, fighters, now);
    return fighters.length > 0 && !fighters.includes(p.id) && wanted?.includes(p.id) !== true && this.ctx.keepsForStory(kill.recordId.toLowerCase(), p, fighters, wanted !== undefined);
  }

  /** Finding 2265: the humans whose own blow reached the dead (whom it only fought, or who aimed at it, is not enough). */
  strikersOf(kill: KillInfo, now = Date.now()): number[] {
    const hit = kill.refKey !== undefined ? this.fights.get(kill.refKey) : undefined;
    const by = [kill.killerId, ...(kill.hitters ?? []), ...[...(hit ?? [])].flatMap(([id, at]) => (now - at <= KillEffects.ASSIST_MS ? [id] : []))];
    return [...new Set(by.flatMap((id) => (id === undefined ? [] : [this.idNow(id)])).filter((id) => this.ctx.isHuman?.(id) ?? true))];
  }

  /** Finding 2263: is no player known to have fought it? Asked before noteKill, which forgets the fight. */
  unfought(kill: KillInfo): boolean { return this.ctx.mode() !== 'off' && this.fightersOf(kill).length === 0; }

  /** Finding 472 (OT3-2003, MS_BattleBots1): the fighters whose party does not share this death. Ignatius's script
   *  reads GetDeadCount of his robots into BotDead / WinLose, once: a friend beside the bet who got the count and the
   *  `dead` facts could never settle a bet of their own. Such a death is only the orderer's (each of them, when two
   *  bet), unless a human fought the robot too; the friend gets the stage by party credit. */
  private soloOf(kill: KillInfo, fighters: number[], now: number): number[] {
    if (this.ctx.ownDeath?.(kill.recordId.toLowerCase()) !== true) return [];
    const hit = kill.refKey !== undefined ? this.fights.get(kill.refKey) : undefined;
    const struck = new Set([kill.killerId, ...(kill.hitters ?? []), ...[...(hit ?? [])].flatMap(([id, at]) => (now - at <= KillEffects.ASSIST_MS ? [id] : []))]
      .flatMap((id) => (id === undefined ? [] : [this.idNow(id)])));
    return fighters.filter((f) => !struck.has(f));
  }

  constructor(private readonly ctx: KillEffectsCtx) {}

  /** worldstate onKill: one call per death (shared or a variant's). */
  noteKill(kill: KillInfo, now = Date.now()): void {
    if (this.ctx.mode() === 'off') return;
    this.prune(now);
    const fighters = this.fightersOf(kill, now);
    const solo = this.soloOf(kill, fighters, now);
    const wanted = this.wantedBy(kill, fighters, now);
    const owners = this.ownersOf(kill.recordId, fighters, kill.witnesses ?? [], solo, wanted, solo.length === 0 ? kill.holders : undefined);
    const d: Death = { recordId: kill.recordId.toLowerCase(), cellKey: kill.cellKey, fighters, ...(solo.length > 0 ? { solo } : {}), ...(wanted ? { wanted } : {}), ...(kill.all ? { all: true as const } : {}), at: now, ...(owners ? { owners } : {}) };
    this.deaths.push(d);
    if (owners) {
      this.settled.push({ ...d, replay: true });
      if (this.settled.length > KillEffects.MAX_SETTLED) this.settled.splice(0, this.settled.length - KillEffects.MAX_SETTLED);
    } else if (this.settled.length > 0) {
      // The newest death of this record here is nobody's in particular (a guard, a fall): a
      // late report of it must not be judged against an older, fought one.
      this.settled = this.settled.filter((o) => o.recordId !== d.recordId || o.cellKey !== d.cellKey);
    }
    if (kill.refKey !== undefined) { this.fights.delete(kill.refKey); this.targets.delete(kill.refKey); this.ordered.delete(kill.refKey); this.orderedTarget.delete(kill.refKey); }
    // Finding 1284: of this fight only: a stranger may have begun their own with the same person.
    const talks = kill.refKey !== undefined ? this.talkFights.get(kill.refKey) : undefined;
    if (talks) for (const id of [...talks.keys()]) if (fighters.includes(this.idNow(id))) talks.delete(id);
    this.ordered.delete(`rec:${kill.recordId.toLowerCase()}`);
    if (this.deaths.length > KillEffects.MAX) this.deaths.splice(0, this.deaths.length - KillEffects.MAX);
  }

  /** OT3-616: the characters a fought death belongs to: its fighters and the witnesses sharing
   *  their kill now. undefined = nobody fought it, or the players cannot be resolved. */
  private ownersOf(recordId: string, fighters: number[], witnesses: number[], solo: readonly number[], wanted: readonly number[] | undefined, holders?: readonly number[]): Set<string> | undefined {
    const playerOf = this.ctx.playerOf;
    if (fighters.length === 0 || !playerOf) return undefined;
    const out = new Set<string>();
    for (const id of new Set([...fighters, ...witnesses])) {
      const p = playerOf(id);
      if (p && p.system !== true && (this.owns(recordId, fighters, p, solo, wanted) || holders?.includes(id) === true)) out.add(p.charId);
    }
    return out.size > 0 ? out : undefined;
  }

  /** The recent death this kill-linked report belongs to, attributed to someone else; undefined = the reporter's own.
   *  `replayLinked` (OT3-616, exact links only: a stage, a global, a named spell): with no death
   *  in the window, also an older fought death still remembered that it links, whose OnDeath the
   *  reporter's engine replayed. */
  private foreignKill(reporter: Player, linked: (actor: string) => boolean, now: number, replayLinked?: (actor: string) => boolean): Death | undefined {
    this.prune(now);
    let own = false, foreign: Death | undefined;
    for (const d of this.deaths) {
      if (!linked(d.recordId) || !cellsVisible(reporter.cellKey, d.cellKey)) continue;
      // By character too: the killer who relogged inside the window has a new player id.
      if (this.owns(d.recordId, d.fighters, reporter, d.solo, d.wanted, d.all) || d.owners?.has(reporter.charId) === true) own = true;
      else foreign ??= d;
    }
    if (own || foreign || !replayLinked || this.settled.length === 0) return own ? undefined : foreign;
    if (this.ctx.talking?.(reporter) === true) return undefined;
    for (const d of this.settled) {
      if (!replayLinked(d.recordId) || !cellsVisible(reporter.cellKey, d.cellKey)) continue;
      if (d.owners?.has(reporter.charId) === true) return undefined;
      foreign ??= d;
    }
    return foreign;
  }

  /** Nothing to judge a report against: no death in the window, none remembered. */
  private idle(): boolean {
    return this.deaths.length === 0 && this.settled.length === 0;
  }

  /** true = apply the report; false = enforce refused it. Humans only (the peer has its own rule). */
  allowJournal(reporter: Player, quest: string, index: number, now = Date.now()): boolean {
    if (reporter.system === true || this.ctx.mode() === 'off' || this.idle()) return true;
    const linked = (a: string) => this.ctx.isKillStage(a, quest, index);
    const d = this.foreignKill(reporter, linked, now, linked);
    return d === undefined || this.flag(reporter, 'journal', `${quest}:${index}`, d);
  }

  /** Finding 1554: the page sends a global once a second with the value it has by then: two deaths in between are one report of 2. */
  noteGlobal(reporter: Player, name: string, moved: number): void {
    if (reporter.system !== true && moved !== 0) this.ctx.reported?.(reporter, 'global', name, Math.max(1, Math.round(Math.abs(moved))));
  }
  allowGlobal(reporter: Player, name: string, now = Date.now()): boolean {
    if (reporter.system === true || this.ctx.mode() === 'off' || this.idle()) return true;
    const linked = (a: string) => this.ctx.isKillGlobal(a, name);
    const d = this.foreignKill(reporter, linked, now, linked);
    return d === undefined || this.flag(reporter, 'global', name, d);
  }

  /** OT3-1480: THE PEER'S COPY OF A KILL'S ONDEATH COUNTER IS AN ECHO. With the class table off
   *  the actor's local script runs on the peer (its body dies there) AND on the engine of every
   *  human who saw it die; the killer's own OnDeath write is the one that counts (allowGlobal).
   *  The peer's write is credited to the same character (its causer, OT3-283) and used to be
   *  stored and sent to them as well: both engines wrote "set huntersdead to ( huntersdead + 1 )"
   *  from their own copy, and when one engine's value reached the other before its own OnDeath
   *  read, the death counted twice (s1221: hunter2Script's huntersdead 12 after 10 deaths,
   *  huntercount -1, so BM_Ceremony2 50 never came). true = this peer write of `name` is the
   *  OnDeath of a death in the window that `credited` owns and saw (a cell they can see): their
   *  own engine runs that OnDeath, so the peer's copy is not applied to their character. */
  peerKillEcho(credited: Player, name: string, now = Date.now()): boolean {
    if (credited.system === true || this.ctx.mode() === 'off' || this.deaths.length === 0) return false;
    this.prune(now);
    const lower = name.toLowerCase();
    return this.deaths.some((d) => this.ctx.isKillGlobal(d.recordId, lower) && cellsVisible(credited.cellKey, d.cellKey)
      && (this.owns(d.recordId, d.fighters, credited, d.solo, d.wanted, d.all) || d.owners?.has(credited.charId) === true));
  }

  /** OT3-616: A SPELL A DEAD NPC'S ONDEATH GIVES (s445). Dagoth Gares' CorprusOnPC says
   *  `player->AddSpell "Corprus"` beside its journal stage, and the Skaal werewolf's script gives
   *  "werewolf blood" (the only two in the retail data); with the class table off every witness's
   *  engine runs it and declares the spell in its next PlayerSpellbook. The stage was judged, the
   *  spell was not: the bystander's record got Corprus, a disease only Divayth Fyr's quest takes
   *  off. A spell the book did not hold, declared by a character the death does not belong to, is
   *  judged like the stage (not while they are talking: a bought or taught spell is theirs).
   *  true = store it; false = enforce refused it (the caller takes it off the client again). */
  allowSpell(reporter: Player, spell: string, now = Date.now()): boolean {
    if (reporter.system === true || this.ctx.mode() === 'off' || this.idle() || !this.ctx.isKillSpell) return true;
    if (this.ctx.talking?.(reporter) === true) return true;
    const isKillSpell = this.ctx.isKillSpell;
    const d = this.foreignKill(reporter, (a) => isKillSpell(a, spell) !== false, now, (a) => isKillSpell(a, spell) === 'exact');
    return d === undefined || this.flag(reporter, 'spell', spell, d);
  }

  /** OT3-319: an item grant (ItemGain why="script"), faction change or topic a bystander's own
   *  engine reports inside the window of a death whose OnDeath script gives that kind of effect.
   *  Not while the reporter is talking (a dialogue result is theirs). true = apply; items are
   *  only ever counted (nothing can be taken back server-side). */
  allowEffect(reporter: Player, kind: 'item' | 'faction' | 'topic', what: string, now = Date.now()): boolean {
    const ok = this.effectAllowed(reporter, kind, what, now);
    if (ok && reporter.system !== true) this.ctx.reported?.(reporter, kind, what); // finding 1554
    return ok;
  }
  private effectAllowed(reporter: Player, kind: 'item' | 'faction' | 'topic', what: string, now: number): boolean {
    if (reporter.system === true || this.ctx.mode() === 'off' || this.deaths.length === 0 || !this.ctx.isKillEffect) return true;
    if (this.ctx.talking?.(reporter) === true) return true;
    const d = this.foreignKill(reporter, (a) => this.ctx.isKillEffect!(a, kind), now);
    return d === undefined || this.flag(reporter, kind, what, d);
  }

  /** Finding 190: did the reporter itself just kill (WINDOW_MS, a cell it sees; the killer, a
   *  party member sharing it, or every witness of a death no human fought) an actor whose OnDeath
   *  script gives this kind of effect? That death is the cause of the effect: sjoringScript
   *  (Fighters Guild master) and enoHlaaluScript (Morag Tong grandmaster) run PCRaiseRank twice
   *  from OnDeath with no dialogue and no journal write. Off mode keeps no deaths: never a cause. */
  ownKillEffect(reporter: Player, kind: 'item' | 'faction' | 'topic', now = Date.now()): boolean {
    if (reporter.system === true || !this.ctx.isKillEffect) return false;
    this.prune(now);
    return this.deaths.some((d) => this.ctx.isKillEffect!(d.recordId, kind) && cellsVisible(reporter.cellKey, d.cellKey) &&
      (this.owns(d.recordId, d.fighters, reporter, d.solo, undefined, d.all) || d.owners?.has(reporter.charId) === true));
  }

  /** OT3-319: does witness `p`'s own kill tally (GetDeadCount, Dead filters) count this death?
   *  Yes for a death no human is named for (a guard, a fall: every witness, as before), the
   *  killer, a party member sharing the kill and an assist; a bystander is not credited, in
   *  observe and enforce alike (logged as a bystander tally either way). Off: every witness.
   *  OT3-1452 (s1340 on f3fde568): observe used to count the bystander. The tally is the server's
   *  own delivery like deathOwners, not a client report a false refusal could hurt, and OT3-812
   *  already gives the storied `dead` fact to the owners only: so the witness of B's ordered fight
   *  (Therana on Ra'Zahr) held GetDeadCount 1 for a Ra'Zahr still standing in A's world, and every
   *  Dead filter and kill-count gate read him as dead. */
  tallyCredit(p: Player, kill: KillInfo, now = Date.now()): boolean {
    if (this.ctx.mode() === 'off' || p.system === true) return true;
    const fighters = this.fightersOf(kill, now);
    if (this.owns(kill.recordId, fighters, p, this.soloOf(kill, fighters, now))) return true;
    this.flag(p, 'tally', kill.recordId, { recordId: kill.recordId, cellKey: kill.cellKey, fighters, at: now });
    return false;
  }

  /** OT3-292: whose engine may run this death's client-class OnDeath (script classes ON, the
   *  ActorOnDeath grant). The witnesses that own it -- a fighter (the killer, its combat target,
   *  an assist, the player whose summon or follower landed the blow: the peer's `hitters`), a
   *  party member sharing a fighter's kill, or every witness when no human fought it (a guard, a
   *  fall) -- get it; any other witness is a bystander and never does. Unlike the reports above
   *  this is the server's own delivery, so it holds in every killEffectCheck mode. */
  deathOwners(kill: KillInfo, witnesses: Player[], now = Date.now()): { owners: Player[]; bystanders: Player[] } {
    const fighters = this.fightersOf(kill, now);
    const solo = this.soloOf(kill, fighters, now), wanted = this.wantedBy(kill, fighters, now);
    const owners: Player[] = [], bystanders: Player[] = [];
    for (const p of witnesses) (this.owns(kill.recordId, fighters, p, solo, wanted, kill.all) || (solo.length === 0 && kill.holders?.includes(p.id) === true) ? owners : bystanders).push(p);
    return { owners, bystanders };
  }

  /** The killer of a recent death linked to this stage (the peer's unattributed journal). */
  killerOfStage(quest: string, index: number, now = Date.now()): { found: boolean; fighters?: number[]; cellKey?: string } {
    this.prune(now);
    for (let i = this.deaths.length - 1; i >= 0; i--) {
      const d = this.deaths[i]!;
      if (this.ctx.isKillStage(d.recordId, quest, index)) return { found: true, cellKey: d.cellKey, fighters: d.fighters };
    }
    return { found: false };
  }

  private flag(reporter: Player, kind: 'journal' | 'global' | 'item' | 'faction' | 'topic' | 'tally' | 'spell', what: string, d: Death): boolean {
    const mode = this.ctx.mode();
    metrics.killEffectBystander.inc({ kind, mode });
    log('info', 'quest.kill_effect_bystander', { from: reporter.name, kind, what, actor: d.recordId, cellKey: d.cellKey, fighters: d.fighters, mode,
      ...(d.replay ? { replay: true } : {}) });
    return mode !== 'enforce';
  }

  private prune(now: number): void {
    let i = 0;
    while (i < this.deaths.length && now - this.deaths[i]!.at > KillEffects.WINDOW_MS) i++;
    if (i > 0) this.deaths.splice(0, i);
    let j = 0;
    while (j < this.settled.length && now - this.settled[j]!.at > KillEffects.REPLAY_MS) j++;
    if (j > 0) this.settled.splice(0, j);
  }
}
