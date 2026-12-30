// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-269 (P7): A PLAYER'S FIGHT WITH A PER-CHARACTER ACTOR FORKS INTO THE ATTACKER'S PHASE.
//
// THE TRIGGER: THE FIRST BLOW, WITHHELD. The sim peer resolves every melee swing natively (the
// avatar swings, companion.lua's onHit handler runs on the victim) and lands every player spell
// (combat.lua MP_CombatSpellHit). Both already had the OT3-164 story veto, and that is the one
// place where a blow on the SHARED original can still be stopped before any damage lands. So:
//   - a blow from a player's avatar on an ORIGINAL content actor that forks (scripts/mp/
//     forkrule.lua) is refused there (return false: no damage, the engine's pipeline stops) and
//     the peer sends ActorForkRequest {cellKey, ref, recordId, playerId, hp} -- hp = the
//     original's health MINUS the withheld blow;
//   - this module writes the fork fact for the attacker (and who forks with them), which gives
//     them a peer phase of their own, and asks for a variant of the actor in that phase seeded
//     with that hp and in combat with the attacker: the first blow lands on the variant;
//   - from then on the attacker's avatar is tagged with the fork's phase, the original is
//     tagged "every phase but it", so their swings meet only the variant (melee contact and AI
//     are phase-filtered on the peer) and their spells are routed to it (variants.ts).
// Earlier points were rejected: a fork when a licence is granted would copy every story actor
// for every licensed player near it; one on "weapon drawn near X" forks bystanders who never
// attack and has no engine signal on the peer. The first blow is the latest point at which
// nothing has reached the shared original yet, and the peer's hit handler is where it is seen.
//
// THE FACT. {t:'forked', id} on the actor's ref (facts.ts). It projects into the PEER key (the
// overlay's `forked` map), so the attacker leaves the base phase for one nobody else holds (the
// id is fresh per fork); the viewer still sees their own copy of the actor, now puppeting the
// variant. On the variant's death every member's fact becomes `dead` (onDeath).
//
// DISENGAGE WITHOUT A KILL. When the variant is retired (nobody of the fork's phase in or beside
// the cell any more: the attacker fled or logged out; a key that only MOVED takes its fight along,
// THE FIGHT GOES WITH ITS PEOPLE below)
// the fork is dropped: the members' `forked` facts are cleared and they are back in the base
// phase, where the original stands at full health. Nothing of the fight survives. This is the
// simple choice and it cannot be abused: the copy's wounds never existed for anyone else, the
// original never took a blow, and walking away only resets the attacker's own fight. A restart
// loses every variant, so the same sweep clears any `forked` fact without a live fork.
//
// THE BUDGET. A fork needs a NEW peer phase. If the cell or its region has no slot
// (budget.ts hasRoom), the fork is refused, the blow stays withheld (it never landed on the
// shared original), the attacker is told "too many stories unfolding here" and it is counted.
//
// WHO FORKS WITH THE ATTACKER. `sharers` (same shape as capture.ts's hook, so the party ticket
// P11 can replace it): by default the attacker plus party members in or beside the cell who are
// licensed for the actor or present for credit (quests.ts presentForCredit). Only those whose
// peer phase in the cell is the attacker's own join (they then share the fork's phase key).
//
// OT3-270 (P8): PER-CHARACTER DEATHS FOR EVERY UNIQUE CONTENT ACTOR. Maintainer rule (2026-11-11):
// every content-file NPC or creature that is not a levelled spawn and not Respawn-flagged dies
// per character, quest-relevant or not, so nobody can empty a town for everyone. Which actors,
// with no table beyond what exists: a content ref ('c:') is placed by the content files; a
// levelled spawn and a summon are runtime refs ('n:' or none), and the Respawn flag rides the
// peer's own reports (forkrule.lua reads it for the fork, actors.lua's ActorDeath `respawns` for
// a death). The boundary (forkrule.lua) is:
//   - NOT hostile by default (AI Fight < 80: townsfolk, quest givers, guards, traders): any
//     player's blow forks exactly as a licensed story fight does (story actors still need the
//     licence), so the fight, the death and the corpse are private from the first blow;
//   - hostile by default (Fight >= 80: the bandit in a quest cave, most creatures): they aggro
//     on sight, and forking on aggro would copy a whole cave once per player and exhaust the
//     phase budget, so they fight in the SHARED world. At death (worldstate.ts actorDeath):
//       - phase-relevant (phase-refs.json), a story actor or a quest's kill target (story-kills.json,
//         OT3-511): every credited human (the killer and
//         everyone in phase who saw it, the set whose GetDeadCount it bumped) gets `dead`
//         (sharedDeath); the shared body is `reset` and stands again for others after 2 h;
//       - any other (no quest needs it; with no tables, every non-story one): an open-world mob.
//         No fact for anyone (a fact per witness would give every player in a dungeon their own
//         peer key and exhaust the budget); shared lootable corpse; back for everyone, the
//         killer included, after 72 h. Tallies stay per character;
//   - levelled spawns, Respawn-flagged actors and summons: shared, today's rules.
// The same split covers any other shared death of a unique actor (a guard or a creature killing
// an NPC, a fall), so no unique actor stays dead for the whole world.
// A character already fighting in a fork who strikes a second actor in the cell adds it to the
// SAME fork (same id: the peer key does not move; the new variant joins the phase). A death in a
// fork with other fights still running is held until the last of them ends, then every `dead` is
// written at once (one key change, instead of orphaning the variants still fighting). The kill
// credit is not held (it is the tally, written at the death).
//
// OT3-553: THE VICTIM'S FRIENDS COME TO ITS AID. Vanilla actorAttacked pulls every actor siding
// with the victim (getActorsSidingWith: who follows or escorts it, and whom it follows) into the
// fight. A fork copies only the victim, and its friends follow the ORIGINAL, tagged out of the
// attacker's phase, so the fight was one on one. When the peer forks a victim it asks the same
// for each sider it finds (companion.lua mpForkSider, ActorForkRequest `allyOf`): the sider joins
// the RUNNING fork (same id, same key, its variant fighting the attacker), never starts one, so
// no sider of a refused fork is copied. [phases] forkAllies = false turns it off.
// OT3-563: A COMPANION THAT TURNED ON ITS LEADER STOPS FOLLOWING. When the forked actor's original
// follows or escorts the attacker (worldstate followedBy), onForked drops that follow (the holder's
// package, the claim): the copy fights its leader in the fork, and nobody else's world shows the
// original still trailing the player who attacked it.
import { msg, type Msg } from '../l10n';
import { randomBytes } from 'node:crypto';
import { log } from '../log';
import { metrics } from '../metrics';
import { census } from '../metrics';
import { namedIn, type CellFacts, type Fact } from './facts';
import { layer, standsAsShared, without } from './layers';
import { stands } from './relocate';
import type { BlowOpts, ForeignOpts, Fought, VariantDeath, VariantStats, VariantWeaken } from './variants';

/** OT3-363: said to a member when their private fight is dropped (they left, or the fighter was
 *  retired) and the NPC goes back to the world whole. */
export const FORK_ENDED_TEXT = msg('srv.fork.ended');
/** OT3-363: the same, when the opponent is wounded and keeps its wounds for a while. */
export const FORK_ENDED_WOUNDED_TEXT = msg('srv.fork.ended_wounded');
/** OT3-363: said to a member who fell in the fight. */
export const FORK_FELL_TEXT = msg('srv.fork.fell');
/** OT3-363: how long a dropped fight's opponent keeps its wounds for the attacker who returns. */
export const WOUND_KEEP_MS = 5 * 60_000;
const MAX_WOUNDS = 2048;
/** Finding 1360: a walking copy nobody has ordered anywhere for this long gives its slot back. Longer than any
 *  pause between two legs of a scripted walk (Galbedir's is 30 s, a tracker waits for who lags behind). */
export const WALK_QUIET_MS = 10 * 60_000;
/** Finding 1400: when others wait for a place, a walk that went home (its last order lets it wander about) keeps its own for
 *  `homeMs`, any other that stands still for `pauseMs`: longer than the scripts' own pauses (8 s; Galbedir's 30 s). */
export const walkTimes = { homeMs: 15_000, pauseMs: 60_000 };
export const FORK_REFUSED_TEXT = msg('srv.fork.refused');
const CONTENT_REF = /^c:\d+:\d+$/;
/** How long a refused (capped) fork keeps the attacker from being told again. */
const TELL_EVERY_MS = 10_000;

export interface ForkRequest {
  cellKey: string;
  refKey: string;
  /** The actor's record id (lowercased here): what the story licence names. */
  recordId?: string;
  playerId: number;
  /** The original's health after the withheld blow: the variant starts with it. */
  hp?: { c: number; b: number };
  /** OT3-547: a player's withheld blow asked for this fork (ActorForkRequest), not a script's
   *  StartCombat (OT3-358): the player struck first, and the variant replays that blow (OT3-540). */
  blow?: boolean;
  /** Finding 1615: they were in a fight already when the blow fell (they had attacked the thief): no assault.
   *  'creature' (finding 1616): the blow was that of a summon or a companion of `playerId`. */
  fought?: Fought;
  /** OT3-553: this actor sides with `allyOf` (it follows or escorts it, or `allyOf` follows it:
   *  vanilla getActorsSidingWith) and joins the attacker's running fork of `allyOf` to come to
   *  its aid, as vanilla actorAttacked pulls a victim's siders into the fight. Never starts a fork. */
  allyOf?: string;
  /** Finding 1360: no fight: a script of `playerId` sends the NPC for a walk (AiTravel, core/scriptorders.ts). The
   *  copy walks for them; everybody else keeps the one at its post. */
  walk?: boolean;
  /** Finding 1476: where the copy stood when a restart of the server took it; a new one begins there. */
  at?: { x: number; y: number; z: number; rotZ: number };
}

export interface ForkPlayer { id: number; charId: string; cellKey?: string; system?: boolean; bot?: boolean; accountKey?: string; pose?: { x: number; y: number; z: number } }

/** `taken` (OT3-3405): what a bargain of theirs has taken from it (variants.ts health): the next copy is given that order again. */
export interface SeenHp { c: number; b: number; taken?: number }
/** The wounds of a fight that is dropped, without what the next copy loses anyway: 300 of 534 after a bargain for 100 is 400 of 634. */
const woundsOf = (hp: SeenHp): { c: number; b: number } => ({ c: hp.c + (hp.taken ?? 0), b: hp.b + (hp.taken ?? 0) });
/** live: its variant fights; dead: it died in the fork (the fact waits for the fork's end);
 *  gone: its variant was retired without a death (it goes back to the world). */
export interface ForkActor { refKey: string; recordId?: string; state: 'live' | 'dead' | 'gone'; /** the variant's last seen health (OT3-363) */ hp?: SeenHp;
  /** OT3-1063 finding 196: characters who saw the copy die in the fork's phase without being
   *  members (a friend who partied up mid-fight and follows a member, OT3-273). */
  witnesses?: string[];
  /** OT3-1063 finding 693: everyone who was there when the copy fell (the death's witnesses: in the
   *  fork's phase and in sight of it, or its killer). Only they hold the death. */
  there?: ReadonlySet<string>;
  /** Finding 1180: members who stood by while it fell and still need the dead for a quest of their own. The death is
   *  theirs only for as long as they stay (deps.onLoan). */
  spared?: ReadonlySet<string>;
  /** Finding 569: who began the fight with it: the character, whatever session they are on. Absent while it only walks
   *  (finding 1360): who sent it somewhere has not raised a hand against it. */
  begunBy?: string;
  /** Finding 2554: when its people last stood together with it, it fought nobody (a Calm spell): the parting broke off no fight. */
  calm?: boolean }

export interface Fork {
  id: string;
  cellKey: string;
  phase: string;
  members: string[];
  attacker: number;
  /** The actors fought in this fork (refKey -> state). The first is the one that started it. */
  actors: Map<string, ForkActor>;
  since: number;
  /** Finding 682: members who came to the fight after its first blow (gather). They leave it by
   *  walking away; those of the first blow stay members until it ends. */
  joined?: Set<string>;
  /** Finding 685: members standing near the fight in a world that does not hold its copies, since when. */
  apart?: Map<string, number>;
  /** Finding 1360: it began as a walk, no fight; when its people last ordered it somewhere. */
  walk?: { orderedAt: number; home?: boolean };
}

export type ForkOutcome = 'forked' | 'already' | 'capped' | 'unlicensed' | 'not_forkable' | 'no_player' | 'refused';

/** OT3-808: does a player's withheld blow land on the peer's actor after this answer? Only when
 *  there is nothing to fork for them (`not_forkable`: their own quest brought the actor in, an
 *  `enabled` fact, or not a content ref): no shared original to protect, so withholding would just
 *  eat the blow. Never on a grant (the variant replays it), `capped` (the shared original stays
 *  untouched and the player is told, see THE BUDGET), `unlicensed` (the OT3-164 story veto), or
 *  `refused` (a stale hit on an actor not in their world, an escort, a failed write). */
export function forkLandsBlow(outcome: ForkOutcome): boolean {
  return outcome === 'not_forkable';
}

export interface ForkDeps {
  /** OT3-1476: the record id of a content ref, for a request that names none (a script's
   *  StartCombat, OT3-358: server.ts onCombatOrderFork knows only the ref). Never gates the
   *  fork (the story licence reads the request's own id); it names the fork's actor. */
  recordOf?(cellKey: string, refKey: string): string | undefined;
  player(id: number): ForkPlayer | undefined;
  /** Online humans (the stale-fact sweep reads their facts). */
  online(): Iterable<ForkPlayer>;
  facts(charId: string, cellKey: string): CellFacts | undefined;
  allFacts(charId: string): Record<string, CellFacts> | undefined;
  /** Finding 1030: [cell, ref] of their facts that name a fight or a walk. Absent = found by walking through allFacts. */
  namedFacts?(charId: string): [string, string][];
  /** Writes (fact) or clears (undefined) one ref's fact for every listed character. */
  writeFacts(charIds: string[], cellKey: string, refKey: string, fact: Fact | undefined): boolean;
  /** The admitted peer key (undefined = base or capped). */
  keyOf(charId: string, cellKey: string): string | undefined;
  /** The peer key the facts ask for, before the budget. */
  wantedKeyOf(charId: string, cellKey: string): string | undefined;
  /** OT3-1063 finding 680: the character whose world `charId` sees and acts in here (the party
   *  anchor they follow, partyphase.ts). Absent = their own. */
  worldOf?(charId: string, cellKey: string): string;
  /** Finding 682: is this player in or beside the cell? With holderOf and rehomeVariant, the copies of
   *  a running fight go with its people when the world they stand in changes. Absent = they do not. */
  near?(p: ForkPlayer, cellKey: string): boolean;
  /** The sim peer that simulates the cell. */
  holderOf?(cellKey: string): number | undefined;
  /** Re-files a copy under another phase of the cell (worldstate.ts; escort.ts uses the same). */
  rehomeVariant?(peerId: number, fromCell: string, refKey: string, phase: string, toCell: string, toPhase: string): boolean;
  /** Finding 1360: may one more walk have a copy in this cell (fights need theirs more)? Absent = always. */
  walkRoom?(cellKey: string): boolean;
  /** Finding 1360: where the copy was last seen. */
  variantPose?(cellKey: string, refKey: string, phase: string): { x: number; y: number; z: number; rotZ: number } | undefined;
  /** Finding 1360: does the copy fight now? undefined = the simulator has not said. */
  variantFights?(cellKey: string, refKey: string, phase: string): boolean | undefined;
  /** Is there a peer phase slot for a new key in this cell? Absent = always. */
  hasRoom?(cellKey: string, walk?: boolean): boolean;
  requestVariant(cellKey: string, refKey: string, phase: string, opts: { combat?: number; seed?: VariantStats } & BlowOpts & ForeignOpts): { ok: boolean; reason?: string };
  /** OT3-540: does the replayed first blow commit the assault crime ([phases] forkAssaultCrime)?
   *  Absent = true, vanilla: the victim (and anyone of its phase) reports it. */
  assaultCrime?(): boolean;
  retireVariant(cellKey: string, refKey: string, phase: string, why: string): boolean;
  variantState(cellKey: string, refKey: string, phase: string): 'live' | 'dead' | undefined;
  /** A protected story actor (content-table storyActors): only a licensed player forks it. */
  isStory(recordId: string): boolean;
  licensed(p: ForkPlayer, recordId: string): boolean;
  /** OT3-644 ([phases] storyUnlicensedFork): an unlicensed player's blow on a story actor forks too
   *  (into their own world; nobody else's actor is touched). Absent = false (OT3-164: refused). */
  storyUnlicensed?(): boolean;
  /** Does this request fork? Default (OT3-270): every content actor the peer asks about -- the
   *  peer decides by forkrule.lua (not hostile by default, not Respawn-flagged). */
  forkable?(req: ForkRequest, story: boolean): boolean;
  /** The characters who fork with `attacker` (P11 replaces it). Default: the attacker alone. */
  sharers?(attacker: ForkPlayer, ctx: { cellKey: string; refKey: string; recordId?: string }): string[];
  tell?(playerId: number, m: Msg): void; // OT3-721: a coded server line
  now?(): number;
  /** OT3-278: these characters now hold `dead` for this actor (a fork's copy died, or a shared
   *  death credited them): their quest loot from its body (server.ts questCorpseLoot). */
  onDead?(charIds: string[], cellKey: string, refKey: string, recordId: string | undefined, how: 'fork' | 'shared'): void;
  /** Finding 1180: these characters hold `dead` for as long as they stay in sight of the place: nobody rises before their eyes,
   *  and the party may stand in one of these characters' world. Then the actor is back in their own. */
  onLoan?(charIds: string[], cellKey: string, refKey: string): void;
  /** OT3-363: the variant's last reported health (variants.ts stats). Absent = wounds are not kept. */
  variantHp?(cellKey: string, refKey: string, phase: string): SeenHp | undefined;
  /** OT3-363: did this player just fall (downed, dead or respawned)? Picks the message. */
  fell?(playerId: number): boolean;
  /** OT3-363: how long wounds are kept (ms; default WOUND_KEEP_MS, 0 = never). */
  woundMs?: number;
  /** OT3-816: clears the `forked` fact `id` on (cellKey, refKey) of a member whose character is
   *  not loaded (they left the world while the fight ran: facts() cannot see them). Through the
   *  store, so they come back to the base actor, not to a fork that ended. Absent = not cleared
   *  (the stale sweep clears it once they are back). */
  clearStored?(charId: string, cellKey: string, refKey: string, id: string): void;
  /** OT3-271: a `forked` id another owner keeps alive (an escort, escort.ts): not stale. */
  ownsId?(id: string): boolean;
  /** Finding 2554: his fight with this character is broken off, and he lives: a quest that set him on them does it again (core/calledout.ts). */
  brokenOff?(charId: string, refKey: string): void;
  /** Finding 2556: has a quest set him on this player, or on a friend beside them, and he only waits for the fight to go on? */
  setOn?(p: ForkPlayer, refKey: string): boolean;
  /** Finding 1928: a `forked` fact without its fight is about to go: it may have been a walk. */
  stale?(charId: string, cellKey: string, refKey: string, id: string): void;
  /** OT3-553: do a victim's siders join its fork ([phases] forkAllies)? Absent = true, vanilla. */
  allies?(): boolean;
  /** Finding 567: does a quest of theirs under way still need this one dead? */
  killAhead?(charId: string, recordId: string): boolean;
  /** OT3-563: `refKey` now fights `attacker` in a fork (a new fork or one joined). The server drops
   *  the ORIGINAL's follow of the attacker (a companion that turned on its leader stops following). */
  onForked?(attacker: ForkPlayer, cellKey: string, refKey: string): void;
  /** OT3-670: the attacker is about to get their own copy of an actor of this record (called
   *  right before the variant is requested, so what the server sends the peer here arrives
   *  before the copy and its replayed first blow). The fork may still be refused after it. */
  beforeFight?(attacker: ForkPlayer, recordId: string | undefined): void;
  /** OT3-900: the ash vampire weakening a copy of this record is stood up with, for the fork's
   *  members (core/deathweakens.ts forVariant). Absent / undefined = the record's own stats. */
  weaken?(recordId: string | undefined, members: readonly string[]): VariantWeaken | undefined;
}

export class PhaseForks {
  private forks = new Map<string, Fork>();
  private told = new Map<number, number>();
  /** OT3-363: `charId|cell|ref` -> the opponent's health when the fight was dropped, and until when. */
  private wounds = new Map<string, { hp: { c: number; b: number }; until: number }>();

  constructor(private deps: ForkDeps) {}

  private now(): number { return this.deps.now?.() ?? Date.now(); }

  get size(): number { return this.forks.size; }
  /** Finding 2380: is this a fight of players (and no walk), under this id? */
  fightIs(id: string): boolean { const f = this.forks.get(id); return f !== undefined && f.walk === undefined; }
  all(): Fork[] { return [...this.forks.values()]; }
  /** Is this `forked` id a fight that runs? */
  owns(id: string): boolean { return this.forks.has(id); }

  /** The fork fighting (cellKey, refKey) in phase `phase`. */
  find(cellKey: string, refKey: string, phase: string): Fork | undefined {
    for (const f of this.forks.values()) if (f.cellKey === cellKey && f.phase === phase && f.actors.has(refKey)) return f;
    return undefined;
  }

  /** The running fork `charId` is a member of in `cellKey`. */
  private forkOf(charId: string, cellKey: string): Fork | undefined {
    for (const f of this.forks.values()) if (f.cellKey === cellKey && f.members.includes(charId)) return f;
    return undefined;
  }

  get woundCount(): number { return this.wounds.size; }

  /** OT3-363: a fight dropped a few minutes ago resumes with the wounds it left: the health the copy is
   *  stood up with, the lower of those and `req.hp` (the withheld blow is already in it). Finding 689:
   *  the wounds of everybody who goes into the fight, not only of who strikes first: a friend who came
   *  back with them and struck before they did met the opponent whole. */
  private seeded(who: string[], req: ForkRequest): { seed?: VariantStats } {
    let kept: { c: number; b: number } | undefined;
    for (const c of new Set(who)) {
      const k = `${c}|${req.cellKey}|${req.refKey}`;
      const w = this.wounds.get(k);
      this.wounds.delete(k);
      if (w && w.until > this.now() && !(kept && kept.c <= w.hp.c)) kept = w.hp;
    }
    const hp = kept ? { c: Math.min(kept.c, req.hp?.c ?? kept.c), b: req.hp?.b ?? kept.b } : req.hp;
    if (kept) log('info', 'phase.fork_wounds_kept', { charId: who[0], cellKey: req.cellKey, refKey: req.refKey, hp });
    return hp ? { seed: { hp } } : {};
  }

  private keepWounds(f: Fork, a: ForkActor): boolean {
    const ms = this.deps.woundMs ?? WOUND_KEEP_MS;
    if (!(ms > 0) || !a.hp || !(a.hp.c > 0) || !(a.hp.c < a.hp.b)) return false;
    const until = this.now() + ms;
    for (const c of f.members) this.wounds.set(`${c}|${f.cellKey}|${a.refKey}`, { hp: woundsOf(a.hp), until });
    if (this.wounds.size > MAX_WOUNDS) this.pruneWounds();
    return true;
  }

  private pruneWounds(): void {
    const now = this.now();
    for (const [k, w] of this.wounds) if (w.until <= now) this.wounds.delete(k);
    for (const k of this.wounds.keys()) { if (this.wounds.size <= MAX_WOUNDS) break; this.wounds.delete(k); }
  }

  /** Finding 763: a copy of an NPC their quest placed in this cell starts where they see it. */
  private poseOf(cur: Fact | undefined): ForeignOpts {
    const at = layer(cur, 'moved');
    return at?.here ? { pose: { x: at.pos[0], y: at.pos[1], z: at.pos[2], rotZ: at.rot[2] } } : {};
  }

  /** The peer withheld a player's blow on an original and asks for the fork. */
  request(req: ForkRequest): ForkOutcome {
    const count = (result: string) => metrics.phaseForks.inc({ result });
    const p = this.deps.player(req.playerId);
    if (!p || p.system === true || p.bot === true) { count('refused_no_player'); return 'no_player'; }
    if (!CONTENT_REF.test(req.refKey)) { count('refused_not_content'); return 'not_forkable'; }
    const rid = req.recordId?.toLowerCase();
    const story = rid !== undefined && this.deps.isStory(rid);
    if (story && !req.walk && !this.deps.licensed(p, rid)) {
      if (this.deps.storyUnlicensed?.() !== true) { count('refused_unlicensed'); return 'unlicensed'; }
      count('story_unlicensed'); // OT3-644: their own world's story actor, theirs to kill
    }
    if (this.deps.forkable && !this.deps.forkable(req, story)) { count('refused_not_forkable'); return 'not_forkable'; }
    // OT3-1476: a script-started fork (OT3-358) names no record: the fork's actor, its log line
    // (phase.fork refId), the fighter's peer story (OT3-670), the death weakening (OT3-900) and
    // the party sharers read it from the content tables. The story gate above is unchanged.
    const actorId = rid ?? this.deps.recordOf?.(req.cellKey, req.refKey)?.toLowerCase();
    // OT3-1063 finding 680: a friend following the party's anchor fights in the ANCHOR's world: the
    // actor stands there by the anchor's facts, and the copy must stand in the phase the anchor's
    // key names. Read from the attacker's own facts, the fork was filed under a key nobody stood
    // in as soon as the two differed (the leader had killed somebody in this town once): never
    // admitted, so every blow was withheld and the friend was told too many stories unfold here.
    const world = this.deps.worldOf?.(p.charId, req.cellKey) ?? p.charId;
    const cur = this.deps.facts(world, req.cellKey)?.[req.refKey];
    if (cur?.t === 'forked') {
      if (this.deps.ownsId?.(cur.id) === true) { count('refused_has_fact'); return 'refused'; } // OT3-271: escorting it
      // A blow from a member whose variant is still standing: the peer's original did not see the
      // retag yet. Keep the variant fighting them; nothing else to do.
      const f = this.forks.get(cur.id);
      if (f && f.actors.get(req.refKey)?.state === 'live' && this.deps.variantState(f.cellKey, req.refKey, f.phase) === 'live') {
        if (req.walk) return 'already';
        f.actors.get(req.refKey)!.begunBy ??= p.charId; // it was on a walk
        this.deps.requestVariant(f.cellKey, req.refKey, f.phase, { combat: p.id });
        count('already');
        return 'already';
      }
    } else if (req.walk && stands(req.cellKey, cur)) {
      // Finding 1360: whoever stands there for them can be sent for a walk, one their quest brought in too: everybody
      // at that stage sees the same one.
    } else if (layer(cur, 'enabled') && stands(req.cellKey, cur)) {
      // THEIR OWN QUEST BROUGHT X IN (an `enabled` fact: capture.ts files it only over a base that
      // has X disabled). Nobody outside their phase sees X, so there is no bystander to keep out
      // of the fight and no shared original to protect: nothing to fork, the order goes on as is.
      // Refusing it (as below) dropped every StartCombat of a quest-enabled NPC (s212, sweep
      // 177300fd: drarelAndusScript, script_order_dropped why=fork_refused).
      count('not_forkable_enabled');
      return 'not_forkable';
    } else if (!standsAsShared(cur, req.cellKey)) { // finding 686: an item a quest gave the NPC is no absence
      // dead / disabled / moved: the original is not in their world (a stale hit). Nothing to fork.
      count('refused_has_fact');
      return 'refused';
    }

    // OT3-553: a sider of a victim only ever joins the attacker's running fight with that victim,
    // in the fork's own phase; it never starts a fork of its own (a capped or refused victim fork
    // leaves its friends in the shared world, where nothing was hit).
    // Finding 681: the running fight of the world they stand in, whether or not they were there at
    // its first blow. A friend who came later opened a second fork, which moved everybody's key and
    // dropped the fight the others were in.
    const running = this.forkOf(world, req.cellKey);
    if (req.allyOf !== undefined) {
      if (this.deps.allies?.() === false) { count('refused_ally_off'); return 'refused'; }
      if (!running || running.actors.get(req.allyOf)?.state !== 'live' || this.deps.keyOf(world, req.cellKey) !== running.phase) {
        count('refused_ally_no_fork');
        return 'refused';
      }
    }

    // OT3-540/547: a blow (not a script's StartCombat) is the player striking first; the new
    // variant replays it, with the assault report unless [phases] forkAssaultCrime is off.
    const foe = req.walk ? {} : { combat: p.id };
    if (req.walk && this.deps.walkRoom?.(req.cellKey) === false && !this.makeWalkRoom(req.cellKey)) return this.capped(p, req, 'walks');
    const mayJoin = (f: Fact | undefined): boolean => (req.walk ? stands(req.cellKey, f) && f?.t !== 'forked' : standsAsShared(f, req.cellKey));
    const theirs = (c: string): boolean => mayJoin(this.deps.facts(c, req.cellKey)?.[req.refKey]) && !this.elsewhere(c, req.cellKey, req.refKey, [world], actorId);
    const first = req.blow === true && req.allyOf === undefined;
    const fought = req.fought ?? (first && this.deps.setOn?.(p, req.refKey) === true ? 'self' : undefined); // finding 2556
    const blow: BlowOpts = first ? { struck: p.id, crime: !fought && (this.deps.assaultCrime?.() ?? true), ...(fought ? { fought } : {}) } : {};
    // OT3-270: already fighting in a fork here -> this actor joins it (same id, same key).
    if (running && this.deps.keyOf(world, req.cellKey) === running.phase) {
      const join = running.members.filter((c) => theirs(c) || c === world);
      if (!this.deps.writeFacts(join, req.cellKey, req.refKey, { t: 'forked', id: running.id })) {
        this.rollback(join, req.cellKey, req.refKey, running.id);
        count('refused_write');
        return 'refused';
      }
      if (!req.walk) this.deps.beforeFight?.(p, actorId);
      const weaken = this.deps.weaken?.(actorId, running.members); // OT3-900
      const v = this.deps.requestVariant(req.cellKey, req.refKey, running.phase, { ...foe, ...blow, ...this.poseOf(cur), ...(req.at ? { pose: req.at } : {}), ...this.seeded([p.charId, ...running.members], req), ...(weaken ? { weaken } : {}), ...(req.walk ? { walks: true } : {}) });
      if (!v.ok) { this.rollback(join, req.cellKey, req.refKey, running.id); return this.capped(p, req, v.reason ?? 'variant_refused'); }
      running.actors.set(req.refKey, { refKey: req.refKey, ...(actorId ? { recordId: actorId } : {}), state: 'live', ...(req.walk ? {} : { begunBy: p.charId }) });
      count(req.allyOf !== undefined ? 'ally_joined' : 'joined');
      log('info', 'phase.fork_joined', { id: running.id, cellKey: req.cellKey, refKey: req.refKey, refId: actorId ?? null, phase: running.phase,
        ...(req.allyOf !== undefined ? { allyOf: req.allyOf } : {}) });
      if (!req.walk) { this.deps.onForked?.(p, req.cellKey, req.refKey); }
      if (running.walk) running.walk.orderedAt = this.now();
      return 'forked';
    }

    const wanted = (c: string) => this.deps.wantedKeyOf(this.deps.worldOf?.(c, req.cellKey) ?? c, req.cellKey);
    const mine = wanted(p.charId);
    const listed = this.deps.sharers?.(p, { cellKey: req.cellKey, refKey: req.refKey, ...(actorId ? { recordId: actorId } : {}) }) ?? [p.charId];
    // Only characters who stand in the attacker's phase of the cell now land in the fork's phase
    // with them (same facts + the same fork id = the same key), and none who hold a fact on X. The
    // character whose world it is always holds the fact (finding 680: it is their key everybody
    // stands in); an attacker with a story of their own about X (they killed X long ago and now help
    // a friend) fights beside them and keeps it.
    const members = [p.charId, world, ...listed].filter((c) => c === world
      || (wanted(c) === mine && theirs(c)));
    const uniq = [...new Set(members)];

    if (this.deps.hasRoom && !this.deps.hasRoom(req.cellKey, req.walk === true)
      && !(req.walk && this.makeWalkRoom(req.cellKey) && this.deps.hasRoom(req.cellKey, true))) return this.capped(p, req, 'budget');
    const id = randomBytes(6).toString('hex');
    if (!this.deps.writeFacts(uniq, req.cellKey, req.refKey, { t: 'forked', id })) {
      this.rollback(uniq, req.cellKey, req.refKey, id);
      count('refused_write');
      return 'refused';
    }
    const phase = this.deps.keyOf(world, req.cellKey);
    if (phase === undefined) { this.rollback(uniq, req.cellKey, req.refKey, id); return this.capped(p, req, 'not_admitted'); }
    if (!req.walk) this.deps.beforeFight?.(p, actorId);
    const weaken = this.deps.weaken?.(actorId, uniq); // OT3-900
    const v = this.deps.requestVariant(req.cellKey, req.refKey, phase, { ...foe, ...blow, ...this.poseOf(cur), ...(req.at ? { pose: req.at } : {}), ...this.seeded([p.charId, ...uniq], req), ...(weaken ? { weaken } : {}), ...(req.walk ? { walks: true } : {}) });
    if (!v.ok) {
      this.rollback(uniq, req.cellKey, req.refKey, id);
      // A cell with MAX_VARIANTS_PER_CELL forks already is as full as a capped budget.
      return this.capped(p, req, v.reason ?? 'variant_refused');
    }
    this.forks.set(id, { id, cellKey: req.cellKey, phase, members: uniq, attacker: p.id, since: this.now(), ...(req.walk ? { walk: { orderedAt: this.now() } } : {}),
      actors: new Map([[req.refKey, { refKey: req.refKey, ...(actorId ? { recordId: actorId } : {}), state: 'live', ...(req.walk ? {} : { begunBy: p.charId }) }]]),
      // Finding 685: an anchor who is not in the fight (away from the keyboard, or just gone) only lends
      // it their world: out of it when they leave (gather), or the others' kill was theirs too.
      ...(listed.includes(world) || world === p.charId ? {} : { joined: new Set([world]) }) });
    count('forked');
    log('info', 'phase.fork', { id, cellKey: req.cellKey, refKey: req.refKey, refId: actorId ?? null, phase, attacker: p.id, members: uniq.length, ...(req.walk ? { walk: true } : {}) });
    if (!req.walk) this.deps.onForked?.(p, req.cellKey, req.refKey);
    return 'forked';
  }

  private capped(p: ForkPlayer, req: ForkRequest, why: string): ForkOutcome {
    if (req.walk) { // it waits for a place (core/walkqueue.ts): nothing is lost, nothing is said
      metrics.phaseForks.inc({ result: 'walk_capped' });
      log('debug', 'phase.walk_capped', { cellKey: req.cellKey, refKey: req.refKey, player: p.id, why });
      return 'capped';
    }
    metrics.phaseForks.inc({ result: 'capped' });
    census('fork_refused', { why, cell: req.cellKey, record: req.recordId }); // OT3-440 / OT3-400
    metrics.phaseForkCapped.inc({ why });
    log('warn', 'phase.fork_capped', { cellKey: req.cellKey, refKey: req.refKey, attacker: p.id, why,
      effect: 'the blow stays withheld; the shared actor is untouched' });
    const now = this.now();
    if ((this.told.get(p.id) ?? -Infinity) <= now - TELL_EVERY_MS) {
      this.told.set(p.id, now);
      this.deps.tell?.(p.id, FORK_REFUSED_TEXT);
    }
    if (this.told.size > 1024) for (const [k, at] of this.told) if (at <= now - TELL_EVERY_MS) this.told.delete(k);
    return 'capped';
  }

  /** Finding 1360: the copy got another order from its people: the walk goes on. */
  walkOrdered(cellKey: string, refKey: string, phase: string, home = false): void {
    const f = this.find(cellKey, refKey, phase);
    if (f?.walk) { f.walk.orderedAt = this.now(); f.walk.home = home; }
  }

  /** Finding 1400: every place for a walk in the cell is taken and somebody waits for one: the walk that has stood still
   *  longest gives its own up, once it is over (sent home to wander about) or its script has said nothing for longer than
   *  a scripted pause. True = there is one free. */
  private makeWalkRoom(cellKey: string): boolean {
    const quiet = (f: Fork): number => this.now() - f.walk!.orderedAt - (f.walk!.home ? walkTimes.homeMs : walkTimes.pauseMs);
    const over = [...this.forks.values()].filter((f) => f.cellKey === cellKey && f.walk && quiet(f) >= 0
      && ![...f.actors.values()].some((a) => a.state === 'live' && this.deps.variantFights?.(cellKey, a.refKey, f.phase) === true))
      .sort((a, b) => quiet(b) - quiet(a))[0];
    if (!over) return false;
    this.stopWalk(over);
    return this.deps.walkRoom?.(cellKey) !== false;
  }

  private stopWalk(f: Fork): number {
    let n = 0;
    for (const a of f.actors.values()) if (a.state === 'live') { this.deps.retireVariant(f.cellKey, a.refKey, f.phase, 'walk_quiet'); a.state = 'gone'; n++; }
    this.finish(f, 'walk_quiet');
    return n;
  }

  /** Finding 1360: the walk of (cellKey, refKey) that `charId` is in is over: what comes next (it follows them, it
   *  leaves the cell) begins where the copy was last seen. Undefined = no walk of theirs, or it has become a fight. */
  endWalk(charId: string, cellKey: string, refKey: string, why: string): { pose?: { x: number; y: number; z: number; rotZ: number } } | undefined {
    const fact = this.deps.facts(this.deps.worldOf?.(charId, cellKey) ?? charId, cellKey)?.[refKey];
    const f = fact?.t === 'forked' ? this.forks.get(fact.id) : undefined;
    const a = f?.actors.get(refKey);
    if (!f?.walk || a?.state !== 'live' || this.deps.variantFights?.(cellKey, refKey, f.phase) === true) return undefined;
    const pose = this.deps.variantPose?.(cellKey, refKey, f.phase);
    this.deps.retireVariant(cellKey, refKey, f.phase, why);
    a.state = 'gone';
    if ([...f.actors.values()].some((x) => x.state === 'live')) this.release(f, a);
    else this.finish(f, why);
    return pose ? { pose } : {};
  }

  /** Finding 1491: where the living copy of this ref in fork `id` was last seen; undefined = none, or it has not been reported yet. */
  seenAt(id: string, refKey: string): { x: number; y: number; z: number; rotZ: number } | undefined {
    const f = this.forks.get(id);
    return f?.actors.get(refKey)?.state === 'live' ? this.deps.variantPose?.(f.cellKey, refKey, f.phase) : undefined;
  }

  /** Clears the fork fact `id` wherever it is still held among `charIds`. */
  private rollback(charIds: string[], cellKey: string, refKey: string, id: string): void {
    const holding = charIds.filter((c) => { const f = this.deps.facts(c, cellKey)?.[refKey]; return f?.t === 'forked' && f.id === id; });
    if (holding.length) this.deps.writeFacts(holding, cellKey, refKey, undefined);
  }

  /** world.onVariantDeath: a fork's copy died. Its members' fact becomes `dead` -- at once when
   *  it was the fork's last running fight, else when the last one ends. True = ours. */
  onDeath(d: VariantDeath): boolean {
    const f = this.find(d.cellKey, d.refKey, d.phase);
    const a = f?.actors.get(d.refKey);
    if (!f || !a || a.state !== 'live') return false;
    a.state = 'dead';
    // OT3-802 (s716 on 31b30b2e): a server-ordered fork (a talker's fight, server.ts onCombatOrderFork)
    // is requested without a record id, and release() handed onDead that missing id, so the fork's
    // death paid no quest loot (questloot.ts returns without a record): Barilzar's Mazed Band never
    // came, and his corpse refused the take as absent_in_phase. The death names the record.
    if (!a.recordId && d.recordId) a.recordId = d.recordId.toLowerCase();
    // OT3-1063 FINDING 196: A FRIEND WHO PARTIED UP MID-FIGHT. The fork's members are fixed when
    // it starts (the attacker and the party then); a friend invited after the first blow follows
    // the anchor into the fork's phase (partyphase.ts), fights the copy, and worldstate's
    // variantDeath bumped their per-character tally as a witness of the phase. The `dead` fact
    // went to the members only, so the actor stood again in that friend's own world with their
    // GetDeadCount saying it was killed (finding 163's mismatch, through a fork). Every human
    // witness in the fork's phase takes the death with the members.
    const extra = this.latecomers(f, d).filter((c) => !this.elsewhere(c, d.cellKey, d.refKey, f.members, a.recordId));
    const there = new Set<string>(); // finding 693
    for (const id of d.witnesses ?? []) {
      const w = this.deps.player(id);
      if (w) there.add(w.charId);
    }
    const begun = extra.filter((c) => this.begunElsewhere(c, d.cellKey, d.refKey)), rest = extra.filter((c) => !begun.includes(c));
    if (rest.length) a.witnesses = rest;
    if (begun.length) { // finding 1776: now, not at the fight's end, when they may have begun on him again
      this.deps.writeFacts(begun, d.cellKey, d.refKey, { t: 'dead' });
      this.deps.onDead?.(begun, d.cellKey, d.refKey, a.recordId, 'fork');
    }
    if (d.witnesses) a.there = there;
    const spared = (d.spared ?? []).flatMap((id) => this.deps.player(id)?.charId ?? []).filter((c) => f.members.includes(c));
    if (spared.length) a.spared = new Set(spared);
    metrics.phaseForks.inc({ result: 'killed' });
    log('info', 'phase.fork_killed', { id: f.id, cellKey: f.cellKey, refKey: d.refKey, refId: a.recordId ?? d.recordId ?? null,
      held: [...f.actors.values()].some((x) => x.state === 'live') });
    if (![...f.actors.values()].some((x) => x.state === 'live')) this.finish(f, 'killed');
    else this.markFell(f, a);
    return true;
  }

  /** Finding 771: A DEATH THAT WAITS FOR THE FIGHT'S END IS ON THE RECORD. It was this process's alone: a player who logged
   *  out, or a server that restarted, before the other opponents were done took it along, and whoever they had killed
   *  stood there again, with the kill counted. The key does not move for it (overlayOf reads the id alone). */
  private markFell(f: Fork, a: ForkActor): void {
    const held = f.members.filter((c) => (a.there?.has(c) ?? true) && !a.spared?.has(c) && this.held(c, f.cellKey, a.refKey)?.id === f.id);
    if (held.length) this.deps.writeFacts(held, f.cellKey, a.refKey, { t: 'forked', id: f.id, fell: true });
  }

  /** The fight `charId`'s record has them in with this actor. */
  private held(charId: string, cellKey: string, refKey: string): Extract<Fact, { t: 'forked' }> | undefined {
    const x = this.deps.facts(charId, cellKey)?.[refKey];
    return x?.t === 'forked' ? x : undefined;
  }

  /** Finding 1776: is this opponent still alive in another fight of `charId`? They struck him beside somebody else and
   *  now stand beside this fight's people: the next passes part them from that fight (dropApart), the kill is theirs now. */
  private begunElsewhere(charId: string, cellKey: string, refKey: string): boolean {
    const x = this.held(charId, cellKey, refKey);
    return x !== undefined && !x.fell && standsAsShared(without(this.deps.facts(charId, cellKey)?.[refKey], 'forked'), cellKey);
  }

  /** The human witnesses of a copy's death who are not members of its fight (finding 196). */
  private latecomers(f: Fork, d: VariantDeath): string[] {
    const out: string[] = [];
    for (const id of d.witnesses ?? []) {
      const w = this.deps.player(id);
      if (!w || w.system === true || w.bot === true || f.members.includes(w.charId) || out.includes(w.charId)) continue;
      out.push(w.charId);
    }
    return out;
  }

  /** Finding 681: who loots the body of a copy that just died (called before onDeath): the fight's
   *  members, and every friend who came after its first blow and stands in its phase, as they take
   *  the death too (finding 196). One who already has a story of their own about the actor (they
   *  killed it before) has had their loot: a body is looted once per character. */
  corpseTakers(d: VariantDeath): string[] {
    const f = this.find(d.cellKey, d.refKey, d.phase);
    if (f?.actors.get(d.refKey)?.state !== 'live') return [];
    const spared = new Set((d.spared ?? []).map((id) => this.deps.player(id)?.charId)); // finding 1180: it is not their kill
    return [...f.members.filter((c) => !spared.has(c)), ...this.latecomers(f, d).filter((c) => (standsAsShared(this.deps.facts(c, d.cellKey)?.[d.refKey], d.cellKey) || this.begunElsewhere(c, d.cellKey, d.refKey)) && !this.elsewhere(c, d.cellKey, d.refKey, f.members, d.recordId))];
  }

  /** Finding 630: a script's Resurrect stood a fork's copy up again while another fight of the same
   *  fork still ran (its `dead` fact was held for that one): it is a running fight again, so the
   *  fork's end does not write the death it rose from. */
  noteRevive(cellKey: string, refKey: string, phase: string): boolean {
    const a = this.find(cellKey, refKey, phase)?.actors.get(refKey);
    if (!a || a.state !== 'dead') return false;
    a.state = 'live';
    const f = this.find(cellKey, refKey, phase)!, fell = f.members.filter((c) => this.held(c, cellKey, refKey)?.fell && this.held(c, cellKey, refKey)!.id === f.id);
    if (fell.length) this.deps.writeFacts(fell, cellKey, refKey, { t: 'forked', id: f.id }); // finding 771
    // Finding 1240: nothing of the death it rose from, or who was spared then (1180) or away (693) still
    // is at the next one, although they struck: the kill counted for them and the actor stood again.
    delete a.witnesses;
    delete a.there;
    delete a.spared;
    return true;
  }

  /** The fork ends: every actor that died in it is `dead` for the members, every other one goes
   *  back to the world (its `forked` fact cleared). */
  private finish(f: Fork, why: string): void {
    this.forks.delete(f.id);
    for (const a of f.actors.values()) this.release(f, a);
    log('info', 'phase.fork_end', { id: f.id, cellKey: f.cellKey, why, actors: f.actors.size,
      dead: [...f.actors.values()].filter((a) => a.state === 'dead').length, members: f.members.length });
  }

  /** Writes what the fork leaves of one actor: `dead` when it died in it, else no fact.
   *  OT3-816 (s728 on 991aa2e6): a member who left the world while the fight ran is no longer
   *  loaded, so facts() saw no `forked` and their stored fact outlived the fork: they came back
   *  holding it, their cell state routed the actor to the retired copy's phase, and the actor was
   *  gone from their world until the stale sweep. Every member who is not loaded has the fork's
   *  fact cleared through the store (never `dead`: they were not there when it fell, and the
   *  quest loot goes to who holds the fact). */
  private release(f: Fork, a: ForkActor): void {
    const holding = f.members.filter((c) => { const x = this.deps.facts(c, f.cellKey)?.[a.refKey]; return x?.t === 'forked' && x.id === f.id; });
    // OT3-1063 FINDING 693: ONLY WHO WAS THERE. A member who had fallen and respawned elsewhere (or
    // walked out) when the others finished the fight was still online, so they took the `dead` fact
    // with them, and nothing else: the tally, OnDeath and party credit all ask that they are in sight.
    // Almalexia, a writ's target: gone for them for good, the stage their death gives out of reach.
    // The actor goes back to their world, whole, like an unloaded member's (OT3-816) and as a shared
    // death does it (OT3-783): they can fight it again, alone or with the others beside them.
    const spared = a.state === 'dead' && a.spared ? holding.filter((c) => a.spared!.has(c)) : [];
    const away = a.state === 'dead' && a.there ? holding.filter((c) => !a.there!.has(c) && !spared.includes(c)) : [];
    const held = away.length || spared.length ? holding.filter((c) => !away.includes(c) && !spared.includes(c)) : holding;
    if (spared.length) {
      this.deps.onLoan?.(spared, f.cellKey, a.refKey); // first: it keeps what `dead` ends (finding 1956)
      this.deps.writeFacts(spared, f.cellKey, a.refKey, { t: 'dead' });
      log('info', 'phase.fork_death_spared', { id: f.id, cellKey: f.cellKey, refKey: a.refKey, refId: a.recordId ?? null, members: spared.length });
    }
    if (held.length) this.deps.writeFacts(held, f.cellKey, a.refKey, a.state === 'dead' ? { t: 'dead' } : undefined);
    if (away.length) {
      this.deps.writeFacts(away, f.cellKey, a.refKey, undefined);
      log('info', 'phase.fork_member_away', { id: f.id, cellKey: f.cellKey, refKey: a.refKey, refId: a.recordId ?? null, away: away.length, held: held.length });
    }
    // Finding 196: a non-member witness (loaded, no fact of their own on it yet) takes the death too.
    const seen = a.state === 'dead' ? (a.witnesses ?? []).filter((c) => this.deps.allFacts(c) !== undefined && standsAsShared(this.deps.facts(c, f.cellKey)?.[a.refKey], f.cellKey)) : [];
    if (seen.length) {
      this.deps.writeFacts(seen, f.cellKey, a.refKey, { t: 'dead' });
      log('info', 'phase.fork_death_witness', { id: f.id, cellKey: f.cellKey, refKey: a.refKey, witnesses: seen.length });
    }
    const credited = [...held, ...seen];
    if (credited.length && a.state === 'dead') this.deps.onDead?.(credited, f.cellKey, a.refKey, a.recordId, 'fork');
    for (const c of f.members) {
      if (holding.includes(c) || this.deps.allFacts(c) !== undefined) continue; // loaded: facts() answered for them
      this.deps.clearStored?.(c, f.cellKey, a.refKey, f.id);
    }
  }

  // OT3-1063 finding 682: THE FIGHT GOES WITH ITS PEOPLE. A fork's phase is one key, and a player's
  // key is the one of the world they stand in: it moves when the party's anchor walks in on the
  // fight (everybody near now stands in the anchor's world), when the anchor leaves it, goes offline
  // or is changed (back to their own), and when any other fact of the cell is written. The copies
  // stayed under the old key: nobody's phase, so the 2 s sweep retired them and the opponent stood
  // whole again in the middle of the fight. Now the fight is carried along: whoever stands in it
  // takes its facts (gather), and its copies are re-filed under the key they have now (rekey).

  private holds(charId: string, f: Fork): boolean {
    const cell = this.deps.facts(charId, f.cellKey);
    for (const a of f.actors.values()) { const x = cell?.[a.refKey]; if (x?.t === 'forked' && x.id === f.id) return true; }
    return false;
  }

  private here(f: Fork): ForkPlayer[] {
    return [...this.deps.online()].filter((p) => p.system !== true && p.bot !== true && this.deps.near!(p, f.cellKey));
  }

  /** The party standing in a member's fight joins it, first the anchor whose world the members now
   *  stand in, then the friends who follow a member. A party change or a cell change calls this
   *  before the peer is told the new keys; the 2 s sweep catches the rest. */
  gather(): void {
    if (this.forks.size === 0 || !this.deps.near || !this.deps.worldOf) return;
    this.mergeMet();
    for (const f of [...this.forks.values()]) {
      const here = this.here(f);
      const worldOf = new Map(here.map((p) => [p.charId, this.deps.worldOf!(p.charId, f.cellKey)]));
      for (const c of [...(f.joined ?? [])]) {
        if (worldOf.has(c) || [...worldOf.values()].includes(c) || !this.holds(c, f)) continue;
        this.leave(f, c, 'walked_away');
      }
      for (const [c, w] of worldOf) if (w !== c && f.members.includes(c) && !f.members.includes(w)) this.join(f, w, true);
      for (const [c, w] of worldOf) if (w !== c && !f.members.includes(c) && f.members.includes(w) && this.holds(w, f)) this.join(f, c);
    }
  }

  /** Finding 687: TWO FIGHTS THAT MEET IN ONE WORLD ARE ONE FIGHT. Friends who each fought in a world of
   *  their own (the leader was away and their stories differ, or they were no party yet) now stand in one.
   *  A world has one key, so only one of the fights could stay in it: the other lost its people, and the
   *  sweep dropped it with every blow they had struck. Every opponent comes along instead, and one that
   *  both were fighting is there once: the copy that is worse off. */
  private mergeMet(): void {
    if (this.forks.size < 2 || !this.deps.rehomeVariant) return;
    const met = new Map<string, Fork>();
    for (const f of [...this.forks.values()]) {
      const worlds = new Set(this.here(f).filter((p) => f.members.includes(p.charId)).map((p) => this.deps.worldOf!(p.charId, f.cellKey)));
      if (worlds.size !== 1) continue; // nobody here, or its people do not stand together (dropApart)
      const w = [...worlds][0]!;
      const k = `${f.cellKey}|${w}`;
      const other = met.get(k);
      const [into, from] = other && !this.holds(w, other) && this.holds(w, f) ? [f, other] : [other ?? f, f];
      if (into !== from) this.merge(into, from, w);
      met.set(k, into);
    }
  }

  private merge(into: Fork, from: Fork, world: string): void {
    const cellKey = into.cellKey;
    const peer = this.deps.holderOf?.(cellKey);
    if (peer === undefined) return; // no sim peer to move the copies: at a later pass
    this.forks.delete(from.id);
    const loaded = from.members.filter((c) => this.deps.allFacts(c) !== undefined);
    for (const c of loaded) if (!into.members.includes(c)) { into.members.push(c); if (from.joined?.has(c)) (into.joined ??= new Set()).add(c); }
    const left = (f: Fork, a: ForkActor): number => (this.deps.variantHp?.(cellKey, a.refKey, f.phase) ?? a.hp)?.c ?? Infinity;
    for (const a of from.actors.values()) {
      if (a.state === 'gone') continue; // it went back to the world, its facts with it
      const b = into.actors.get(a.refKey);
      if (!b && this.layDown(from, a, world)) continue; // finding 1480
      if (b?.state === 'dead' || (b?.state === 'live' && a.state === 'dead')) {
        // He fell in one of the two fights: a death for who was there, and nobody else's.
        if (a.state === 'live') this.deps.retireVariant(cellKey, a.refKey, from.phase, 'met');
        this.release(from, a);
        continue;
      }
      if (b?.state === 'live' && left(into, b) <= left(from, a)) this.deps.retireVariant(cellKey, a.refKey, from.phase, 'met');
      else {
        this.deps.rehomeVariant!(peer, cellKey, a.refKey, from.phase, cellKey, into.phase); // takes the place of the other copy
        into.actors.set(a.refKey, a);
      }
      const holding = loaded.filter((c) => { const x = this.deps.facts(c, cellKey)?.[a.refKey]; return x?.t === 'forked' && x.id === from.id; });
      for (const fell of [false, true]) { // finding 771
        const of = holding.filter((c) => (this.held(c, cellKey, a.refKey)?.fell === true) === fell);
        if (of.length) this.deps.writeFacts(of, cellKey, a.refKey, { t: 'forked', id: into.id, ...(fell ? { fell } : {}) });
      }
      for (const c of from.members) if (!loaded.includes(c)) this.deps.clearStored?.(c, cellKey, a.refKey, from.id); // OT3-816
    }
    // Everybody who stands here is in every fight of it, as a friend who walks in is (join).
    const here = this.here(into).map((p) => p.charId).filter((c) => into.members.includes(c));
    for (const a of into.actors.values()) {
      const open = a.state !== 'live' ? [] : here.filter((c) => this.shares(c, into, a));
      if (open.length) this.deps.writeFacts(open, cellKey, a.refKey, { t: 'forked', id: into.id });
    }
    metrics.phaseForks.inc({ result: 'merged' });
    log('info', 'phase.fork_merged', { id: into.id, from: from.id, cellKey, phase: into.phase, actors: into.actors.size, members: into.members.length });
  }

  /** `charId` is out of the fight, with what it left so far: an opponent who fell while they were
   *  there is dead for them (rolled back, he stood again in their world with their
   *  GetDeadCount saying he was killed), every other one is back in their own world. */
  private leave(f: Fork, charId: string, why: string): void {
    f.joined?.delete(charId);
    f.apart?.delete(charId);
    f.members = f.members.filter((m) => m !== charId);
    for (const a of f.actors.values()) {
      const x = this.deps.facts(charId, f.cellKey)?.[a.refKey];
      if (x?.t !== 'forked' || x.id !== f.id) continue;
      const fell = a.state === 'dead' && (a.there?.has(charId) ?? true); // finding 693: only who was there holds a death
      this.deps.writeFacts([charId], f.cellKey, a.refKey, fell ? { t: 'dead' } : undefined);
      if (fell) this.deps.onDead?.([charId], f.cellKey, a.refKey, a.recordId, 'fork');
      else this.brokenOff(a, [charId]);
    }
    metrics.phaseForks.inc({ result: 'left' });
    log('info', 'phase.fork_left', { id: f.id, cellKey: f.cellKey, charId, why });
  }

  /** Finding 685: A MEMBER THE FIGHT DID NOT FOLLOW. Kicked or gone from the party, or the leader whose
   *  world they shared has left: they stand in another world now, and the copies stay with the
   *  others (rekey). Their `forked` fact hid the opponent in their own world too, so he was gone
   *  from their screen until the others had finished, and then dead. They are out of it: he stands
   *  in their world, with his wounds when they strike him again (OT3-363).
   *  Finding 1487: or whoever came late, and left the party: one of this fight had fallen before they came and is alive in their
   *  own world. The fight's key names no opponents, so it was theirs still, and that one was nobody for them on the simulator. */
  private dropApart(f: Fork): void {
    if (!this.deps.near) return;
    const now = this.now();
    const keys = new Map<string, string | undefined>(), here = this.here(f);
    const worldOf = (c: string): string => this.deps.worldOf?.(c, f.cellKey) ?? c;
    const late = new Set<string>();
    for (const p of here) {
      if (!f.members.includes(p.charId)) continue;
      const w = worldOf(p.charId);
      if (!this.holds(w, f)) continue;
      keys.set(p.charId, this.deps.keyOf(w, f.cellKey));
      if (w === p.charId && !here.some((o) => o !== p && worldOf(o.charId) === w)
        && [...f.actors.values()].some((a) => a.state === 'dead' && this.shares(w, f, a))) late.add(w);
    }
    if (![...keys.values()].includes(f.phase)) { f.apart = undefined; return; } // nobody stands in it: rekey's, or the disengage rule's
    for (const c of [...(f.apart?.keys() ?? [])]) if (!keys.has(c)) f.apart!.delete(c);
    for (const [c, k] of keys) {
      if (k === undefined || (k === f.phase && !late.has(c))) { f.apart?.delete(c); continue; }
      const since = f.apart?.get(c);
      if (since === undefined) { (f.apart ??= new Map()).set(c, now); continue; } // once more, at the next pass: keys move together
      this.leave(f, c, 'apart');
      const ms = this.deps.woundMs ?? WOUND_KEEP_MS;
      for (const a of f.actors.values()) {
        if (ms > 0 && a.state === 'live' && a.hp && a.hp.c > 0 && a.hp.c < a.hp.b) this.wounds.set(`${c}|${f.cellKey}|${a.refKey}`, { hp: woundsOf(a.hp), until: now + ms });
      }
    }
  }

  /** Finding 778: has `charId` this NPC elsewhere in the cell, where a quest of theirs set him down, while the fight is with
   *  the one of `of`? Then he is not theirs to lose, unless a quest under way still needs him dead (as finding 567). */
  private elsewhere(charId: string, cellKey: string, refKey: string, of: readonly string[], recordId?: string): boolean {
    const at = (c: string) => layer(this.deps.facts(c, cellKey)?.[refKey], 'moved'), mine = at(charId);
    if (mine?.here !== true || mine.cell !== cellKey || of.some((c) => c !== charId && at(c)?.pos.join() === mine.pos.join())) return false;
    return !(recordId !== undefined && this.deps.killAhead?.(charId, recordId) === true);
  }
  /** Is the opponent the one `charId` has? */
  private shares(charId: string, f: Fork, a: ForkActor): boolean {
    return standsAsShared(this.deps.facts(charId, f.cellKey)?.[a.refKey], f.cellKey) && !this.elsewhere(charId, f.cellKey, a.refKey, f.members);
  }
  /** Finding 778: does `charId` only look on at the end of this fight's opponent, their own standing elsewhere? */
  watches(charId: string, cellKey: string, refKey: string, phase: string, recordId?: string): boolean {
    const f = this.find(cellKey, refKey, phase);
    return f !== undefined && f.actors.get(refKey)?.state !== 'gone' && this.held(charId, cellKey, refKey)?.id !== f.id && this.elsewhere(charId, cellKey, refKey, f.members, recordId);
  }

  private join(f: Fork, charId: string, theirs = false): void {
    const live = [...f.actors.values()].filter((a) => a.state === 'live');
    const open = live.filter((a) => this.shares(charId, f, a));
    if (open.length === 0) return; // a story of their own about the opponent: they keep it
    if (theirs) for (const a of live) if (!open.includes(a)) this.stayBehind(f, a, charId);
    if (theirs) for (const a of f.actors.values()) this.layDown(f, a, charId);
    f.members.push(charId);
    (f.joined ??= new Set()).add(charId);
    for (const a of open) this.deps.writeFacts([charId], f.cellKey, a.refKey, { t: 'forked', id: f.id });
    metrics.phaseForks.inc({ result: 'gathered' });
    log('info', 'phase.fork_gathered', { id: f.id, cellKey: f.cellKey, charId, members: f.members.length });
  }

  /** Finding 778: THE FIGHT MOVES INTO `world`, AND ONE OF ITS OPPONENTS IS SOMEBODY ELSE THERE: set down by the leader's
   *  quest, taken away or dead. His copy came along all the same, under the key the leader's own copy of him has: it took
   *  that one's place, and killed in the fight he was dead for the leader too. That one fight is over, with his wounds
   *  kept (OT3-363), unless somebody still stands in a world that has it. */
  private stayBehind(f: Fork, a: ForkActor, world: string): void {
    if (this.has(f, a, world) || this.here(f).some((p) => { const w = this.deps.worldOf!(p.charId, f.cellKey); return w !== world && this.has(f, a, w); })) return;
    this.keepWounds(f, a);
    this.deps.retireVariant(f.cellKey, a.refKey, f.phase, 'stays_behind');
    a.state = 'gone';
    this.release(f, a);
    this.brokenOff(a, f.members);
    log('info', 'phase.fork_stays_behind', { id: f.id, cellKey: f.cellKey, refKey: a.refKey, world });
  }

  /** Finding 1480: THE FIGHT MOVES INTO `world`, AND ONE OF ITS OPPONENTS LIES DEAD ALREADY, a death `world` has no part in: he
   *  lives there. The dead copy came along under the key they have now and kept the one who lives off the simulator: he stood
   *  on their screen, no blow reached him, and a fight with him never ended. The death does not wait for the end of the fight
   *  then: whoever was there has it now, and the copy gives up the place. */
  private layDown(f: Fork, a: ForkActor, world: string): boolean {
    if (a.state !== 'dead' || this.has(f, a, world) || this.deps.facts(world, f.cellKey)?.[a.refKey]?.t === 'dead') return false;
    this.release(f, a);
    a.state = 'gone';
    this.deps.retireVariant(f.cellKey, a.refKey, f.phase, 'laid_down');
    log('info', 'phase.fork_laid_down', { id: f.id, cellKey: f.cellKey, refKey: a.refKey, refId: a.recordId ?? null, world });
    return true;
  }
  private has(f: Fork, a: ForkActor, charId: string): boolean {
    const x = this.deps.facts(charId, f.cellKey)?.[a.refKey];
    return x?.t === 'forked' && x.id === f.id;
  }

  /** Keys moved in `cellKey`: its fights' copies are re-filed under the key their people have now.
   *  Called before the peer gets the cell state that drops the old key. While somebody still
   *  stands under the old one the copies stay (a party whose members' keys split). */
  rekeyCell(cellKey: string): void {
    if (this.forks.size === 0 || !this.deps.near || !this.deps.rehomeVariant) return;
    for (const f of this.forks.values()) if (f.cellKey === cellKey) this.rekey(f);
  }

  private rekey(f: Fork): void {
    const votes = new Map<string, number>();
    for (const p of this.here(f)) {
      if (!f.members.includes(p.charId)) continue;
      const w = this.deps.worldOf?.(p.charId, f.cellKey) ?? p.charId;
      const k = this.holds(w, f) ? this.deps.keyOf(w, f.cellKey) : undefined;
      if (k !== undefined) votes.set(k, (votes.get(k) ?? 0) + 1);
    }
    if (votes.size === 0 || votes.has(f.phase)) return;
    const to = [...votes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
    const peer = this.deps.holderOf?.(f.cellKey);
    if (peer === undefined) return;
    const from = f.phase;
    f.phase = to;
    for (const a of f.actors.values()) if (a.state !== 'gone') this.deps.rehomeVariant!(peer, f.cellKey, a.refKey, from, f.cellKey, to);
    metrics.phaseForks.inc({ result: 'rekeyed' });
    log('info', 'phase.fork_rekeyed', { id: f.id, cellKey: f.cellKey, phase: from, toPhase: to });
  }

  /** OT3-363: what each opponent has left, for a fight that is dropped. Before world.sweepVariants takes the
   *  copies nobody stands beside: read after it, the last two seconds of blows were lost (finding 689). */
  readHealth(): void {
    for (const f of this.forks.values()) {
      const together = this.together(f);
      for (const a of f.actors.values()) {
        if (a.state !== 'live') continue;
        a.hp = this.deps.variantHp?.(f.cellKey, a.refKey, f.phase) ?? a.hp;
        const fights = together ? this.deps.variantFights?.(f.cellKey, a.refKey, f.phase) : undefined;
        if (fights !== undefined) a.calm = !fights;
      }
    }
  }
  /** Does every member who is here stand in the fight's world? Once one of them does not, the simulator has him lose sight of
   *  them and say that he fights nobody: that is the parting, not a spell. */
  private together(f: Fork): boolean {
    if (!this.deps.near) return true;
    const here = this.here(f).filter((p) => f.members.includes(p.charId));
    return here.length > 0 && here.every((p) => this.deps.keyOf(this.deps.worldOf?.(p.charId, f.cellKey) ?? p.charId, f.cellKey) === f.phase);
  }
  private brokenOff(a: ForkActor, chars: readonly string[]): void {
    if (a.calm !== true) for (const c of chars) this.deps.brokenOff?.(c, a.refKey);
  }

  /** The 2 s pass, after world.sweepVariants: a fight whose variant is gone is abandoned (that
   *  actor goes back to the world: its fact cleared, the original whole), a fork with no fight
   *  left ends, and a `forked` fact no live fork owns (a restart, a write that outlived its
   *  fork) is cleared. */
  sweep(): number {
    let n = 0;
    this.gather();
    this.readHealth();
    for (const f of [...this.forks.values()]) {
      if (f.walk && this.now() - f.walk.orderedAt >= WALK_QUIET_MS) {
        const live = [...f.actors.values()].filter((a) => a.state === 'live');
        if (!live.some((a) => this.deps.variantFights?.(f.cellKey, a.refKey, f.phase) === true)) {
          n += this.stopWalk(f);
          continue;
        }
      }
      let changed = false;
      for (const a of f.actors.values()) {
        if (a.state !== 'live') continue;
        const st = this.deps.variantState(f.cellKey, a.refKey, f.phase);
        if (st === 'live' || st === 'dead') { // a 'dead' report is on its way to onDeath
          continue;
        }
        a.state = 'gone';
        changed = true;
        metrics.phaseForks.inc({ result: 'disengaged' });
        this.brokenOff(a, f.members);
        log('info', 'phase.fork_disengaged', { id: f.id, cellKey: f.cellKey, refKey: a.refKey, members: f.members.length });
        n++;
        // Other fights still run under the same id (the key does not move): back to the world now.
        if ([...f.actors.values()].some((x) => x.state === 'live')) this.release(f, a);
      }
      if (!changed) this.dropApart(f);
      if (changed && ![...f.actors.values()].some((x) => x.state === 'live')) {
        this.finish(f, 'disengaged');
        // OT3-363: nothing said the fight was dropped. Told, unless every fighter died in it. A wounded
        // opponent keeps its wounds for WOUND_KEEP_MS if the attacker returns.
        const gone = [...f.actors.values()].filter((x) => x.state === 'gone');
        if (gone.length) {
          const wounded = gone.map((x) => this.keepWounds(f, x)).some(Boolean);
          if (!f.walk || wounded) for (const m of this.deps.online()) { // finding 1360: a walk is over, no fight
            if (!f.members.includes(m.charId) || m.system === true || m.bot === true) continue;
            this.deps.tell?.(m.id, wounded ? (this.deps.fell?.(m.id) ? FORK_FELL_TEXT : FORK_ENDED_WOUNDED_TEXT) : FORK_ENDED_TEXT);
          }
        }
      }
    }
    if (this.wounds.size > 0) this.pruneWounds();
    for (const p of this.deps.online()) {
      if (p.system === true || p.bot === true) continue;
      n += this.returned(p.charId);
    }
    return n;
  }

  /** The fights on `charId`'s record that no longer run (they were away at the end, or the server restarted): whom they had
   *  killed in one is dead (finding 771), everybody else is back in the world. Also when they walk into a cell
   *  (finding 772: until the next pass an NPC they had fought would not follow them). */
  returned(charId: string): number {
    let n = 0;
    for (const [cellKey, refKey] of this.deps.namedFacts?.(charId) ?? namedIn(this.deps.allFacts(charId))) {
      const fact = this.deps.facts(charId, cellKey)?.[refKey];
      if (fact?.t !== 'forked' || this.forks.has(fact.id) || this.deps.ownsId?.(fact.id) === true) continue;
      if (!fact.fell) this.deps.stale?.(charId, cellKey, refKey, fact.id);
      this.deps.writeFacts([charId], cellKey, refKey, fact.fell ? { t: 'dead' } : undefined);
      if (fact.fell) this.deps.onDead?.([charId], cellKey, refKey, this.deps.recordOf?.(cellKey, refKey)?.toLowerCase(), 'fork');
      metrics.phaseForks.inc({ result: 'stale' });
      log('info', 'phase.fork_stale', { charId, cellKey, refKey, fell: fact.fell === true });
      n++;
    }
    return n;
  }

  /** OT3-270: a unique actor (content, not Respawn-flagged) died in the SHARED world (a hostile-
   *  by-default fight, or any death no fork held). Every credited character who does not yet hold
   *  a fact on it gets `dead`: it stays gone for them when the shared body stands again.
   *  OT3-901 (s963 on f8a771dc): a `moved` fact inside this same cell is no exception. It is only
   *  where that character's screen stands the body (LorkhanHeart's PositionCell of Dagoth Ur to
   *  the Heart, captured as A's fact), so it gives way to `dead`; kept, A killed Dagoth Ur and held
   *  no dead fact, and he would have stood again for A at the 2 h reset. */
  sharedDeath(cellKey: string, refKey: string, credited: number[], recordId?: string): string[] {
    const chars: string[] = [];
    for (const id of new Set(credited)) {
      const p = this.deps.player(id);
      if (!p || p.system === true || p.bot === true) continue;
      const had = this.deps.facts(p.charId, cellKey)?.[refKey];
      // OT3-1440 (s1340): an item a quest gave the NPC (`invDelta`, Ra'Zahr's skirt) or a quest's
      // enable (`enabled`) is no death and no absence: the body is here for them, so `dead` takes
      // its place. Without it B, whose dialogue gave Ra'Zahr the skirt and set Therana on him, got
      // the OnDeath but no `dead`: Ra'Zahr would stand again for B at the reset.
      if (!stands(cellKey, had)) continue;
      chars.push(p.charId);
    }
    if (chars.length) this.deps.writeFacts(chars, cellKey, refKey, { t: 'dead' });
    if (chars.length) metrics.phaseForks.inc({ result: 'shared_death' });
    if (chars.length) this.deps.onDead?.(chars, cellKey, refKey, recordId?.toLowerCase(), 'shared');
    return chars;
  }

  /** OT3-159: staff end a stuck fork. Every copy still fighting is retired and goes back to the
   *  world (its `forked` fact cleared, the original whole for the members); a copy that already
   *  died stays `dead` for them, as at a normal end. Undefined = no such fork. */
  staffEnd(id: string, by: string): { cellKey: string; members: number; released: number; dead: number } | undefined {
    const f = this.forks.get(id);
    if (!f) return undefined;
    let released = 0;
    for (const a of f.actors.values()) {
      if (a.state !== 'live') continue;
      this.deps.retireVariant(f.cellKey, a.refKey, f.phase, 'staff');
      a.state = 'gone';
      released++;
    }
    metrics.phaseForks.inc({ result: 'staff_end' });
    log('warn', 'phase.fork_staff_end', { id, cellKey: f.cellKey, by, released });
    this.finish(f, 'staff');
    return { cellKey: f.cellKey, members: f.members.length, released, dead: [...f.actors.values()].filter((a) => a.state === 'dead').length };
  }

  /** Server shutdown / tests. The variants go with the peer's state; facts are swept on return. */
  clear(): void { this.forks.clear(); this.wounds.clear(); }
}

/** The default "who forks with the attacker" (P11's party phase replaces it through the same
 *  hook): the attacker, and each party member in or beside the cell who is licensed for the
 *  actor (a story actor) or present for party credit. */
export function defaultForkSharers(attacker: ForkPlayer, ctx: { cellKey: string; recordId?: string }, deps: {
  party(attacker: ForkPlayer): ForkPlayer[];
  near(p: ForkPlayer, cellKey: string): boolean;
  licensed(p: ForkPlayer, recordId: string): boolean;
  present(p: ForkPlayer): boolean;
}): string[] {
  const out = [attacker.charId];
  for (const m of deps.party(attacker)) {
    if (m.id === attacker.id || m.system === true || m.bot === true || !deps.near(m, ctx.cellKey)) continue;
    if ((ctx.recordId !== undefined && deps.licensed(m, ctx.recordId)) || deps.present(m)) out.push(m.charId);
  }
  return out;
}
