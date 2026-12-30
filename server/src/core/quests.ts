// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M6 quest layer (PROTOCOL.md §M6): shared journal, MWScript globals/locals, factions,
// crime, and the dialogue lock. Sharing is a POLICY decision and lives in the `sharing`
// plugin — this module asks the hook bus per family and only mechanises the arbitration:
//   journal  monotonic-max per questId (regression relayed only via regressAllowlist)
//   globals  last-write-wins with a per-variable seq (stale seq dropped); the M7 time
//            globals are excluded here entirely
//   locals   cell-scoped, stored in the cell doc
// Individual mode stores per-player and never relays.

import { giveName, lineSaid } from './owedgives';
import { CarriedGold, MAX_CREDITED_ITEMS } from './carriedgold';
import type { CarriedRow } from '../phase/effectcheck';
import { listStanding, standingNamed, standingSaid, type StandingGift } from './standinggifts'; // finding 1385
import { creditedViews, type ViewLine } from './factionviews'; // finding 2745
import { roadGift, type Hearer, type Road, type RoadGift } from './roadgifts'; // finding 2744
import { msg } from '../l10n';
import { serverLine } from './chat';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { lToJs, tbl, finite, str, type LTable, type LValue, type JsLike, bounded } from '../proto/lser';
import { objRefToJs, parseObjRef, parseRefKey, type ObjRef } from '../proto/ref';
import type { Player, Roster } from './players';
import { INPUT_DRIVING_MS } from './players';

const PEER_MEMBER_TTL_MS = 10 * 60_000; // backlog 196: how long a peer-written member var stays "peer-owned" in memory
import { cellsAround, cellsVisible, isChargenArea } from './movement';
import { partyNear } from '../phase/partyphase';
import { NO_COPIES } from '../persist/celltext';
import { cellMapFull, MAX_KEYS_PER_CELL, type CellStore, type FactionState } from '../persist/cellstore';
import type { OpenMenu, PlayerDoc, PlayerStore } from '../persist/playerstore';
import { calendarAfter, daysPassed, ownHours } from './worldtime';
import { FIVE_HOURS, asTheyLeftIt } from './fivehours';
import { guardedTimeout } from './beat';
import { sendInParts } from './inparts';
import { log } from '../log';
import { cureCheck } from './curecheck';
import { blessings } from './blessings';
import { statRaises } from './statraises';
import { hintGold } from './economy';
import { itemSources } from './itemsource';
import type { ScriptClassLists } from './content-table';
import { countedCauserOf } from './causer';
import { boundedClaws } from './playerstate';
import { WORLD_SETUP_SCRIPTS, isWorldSetupScript } from './worldsetup';
import type { KillEffects } from './killeffects';
import { GreetOwners, type FoughtRow } from './greetowners';
import { addShown } from './mapshown';
import type { SkyRow } from './weather';
import { lawTalkBefore, noteLawTalk } from './lawtalk';
import { metrics, census } from '../metrics';
import { TokenBucket } from '../net/ratelimit';
import { fanOut, pinPayload } from '../proto/fanout';
// OT3-278 (wire audit): bounds for client-declared standing. Vanilla faction reputation stays in
// the hundreds; a bounty past ten million is no crime spree a player can commit.
const MAX_FACTION_REP = 100_000;
const RANK_GIVEN_MS = 30_000; // finding 1282: how long a rank party credit gave needs no other cause
const MAX_BOUNTY = 10_000_000;

// 5000 (backlog 321): 2000 dropped the BEGINNING of a long campaign (Tamriel Rebuilt passes it).
// The bound is the JournalSync frame: an entry is 12 LSER nodes ({q,i,d,m,dm}), so 5000 is
// ~60k of the 65,536-node ceiling with room for a ~2000-quest map beside it (pinned by a
// test: 5000 entries + 700 quests = 61.4k). Past that the sync must be chunked like
// RecordsSync; it is not, yet.
export const MAX_JOURNAL_LOG = 5000;
const MAX_CELL_KEY = 128;
const MAX_INDEX = 0x7fffffff;

// M7 owns the clock: these never travel as GlobalVarUpdate.
const TIME_GLOBALS = new Set(['gamehour', 'day', 'month', 'year', 'dayspassed']);

// CLIENT-OWNED globals: never stored, never restored. These describe engine-level state the
// client is authoritative over, and GlobalVarSync applies stored values UNCONDITIONALLY —
// there is no monotonicity check, because quest globals legitimately go both ways.
//
// chargenstate is the tutorial's own progress counter, and it counts DOWN to -1 ("creation
// finished"), so no ordering rule can protect it. Storing it meant a rejoin could write an
// older value back over a finished tutorial, and the Census door then correctly refused to
// let the player out: "I gave the item and clicked duties, and it still says I have to do
// it." The client already latches chargen completion on its own (global.lua chargenTick), so
// there is nothing to restore here and everything to break.
//
// random100 is a dice roll, not state: Morrowind.esm's always-running `Main` script does
// `Set Random100 to Random, 101` on EVERY frame outside menus (dialogue filters read it). Every
// engine -- each client and the peer -- rolls its own. Taken as a story global it was a
// GlobalVarUpdate per player per second through the one-shot outbox, a doc write per player per
// second, a relay to the peer and the peer's campaign seed; and the client's outbox could never
// drain, because the next roll was always in flight before the previous one's Ack (OT3-528).
// The client no longer sends it (quests.lua LOCAL_GLOBALS); dropped here for older clients and
// stripped from the sync for docs that already hold one.
const CLIENT_GLOBALS = new Set(['chargenstate', 'random100']);

// CHARACTER globals: the vampire/werewolf state the vanilla and Bloodmoon scripts keep in
// globals although it describes ONE BODY (GLOB records of Morrowind.esm / Bloodmoon.esm).
// They used to shadow to the CAMPAIGN doc like every other character global, so a guest
// turning vampire made the host a vampire on the host's next login and the peer's dummy a
// werewolf (backlog #151). Persisted to the writer's OWN character doc, relayed to nobody
// (not even the peer), never seeded from the campaign doc.
const CHARACTER_GLOBALS = new Set([
  'pcvampire', 'vampclan', 'vampkills',
  'pcwerewolf', 'pcknownwerewolf', 'pcknownreset',
  // Finding 596: the strength of the werewolf form's claws (25; Hircine's first dream sets 35). The
  // peer rolls every claw with its own copy: one dreamer's 35 written there armed every werewolf of
  // the world, and the reset when they left (0) made every claw harmless. The peer hears it for that
  // body alone (AvatarClaws, AvatarState.claw).
  'werewolfclawmult',
]);

// Phase 4: mwscript globals split into WORLD-SHARED and CHARACTER-SHADOWED.
//
// Morrowind gates most quests on globals, not on the journal index. With per-character
// journals, relaying every global world-wide makes two party members at different stages
// fight over the same variable through the 1 s diff sync — each client re-asserting its
// own value, forever. So the default is INVERTED from M6: a global is character-shadowed
// (stored on the character, never relayed) unless it describes the WORLD rather than a
// character's progress.
//
// The world-shared set is deliberately small and conservative, because the failure modes
// are asymmetric: wrongly sharing a progress global causes the ping-pong above and can
// skip a player's quest; wrongly shadowing a world global only means it does not
// propagate, which reads as vanilla single-player behaviour. Operators extend it via
// [sharing].worldGlobals for total conversions that keep world state in globals. Every world
// global, built-in or listed, is written only by the sim peer (OT3-575, OT3-535 decision 3).
const WORLD_GLOBALS = new Set([
  // Weather/environment the whole realm observes.
  'weather', 'nextweather', 'weatherregion', 'currentweather',
  // Blight/ash storm and the Ghostfence — realm-visible world state in vanilla.
  'blightdisease', 'ghostfence', 'gamehourlast',
  // Vampire clock and the werewolf state are per-character despite the naming; NOT here.
]);

// A dialogue topic id is a record id; the cap on how many can arrive at once is generous
// because a single conversation can turn on several, and mean because TES3MP's version of
// this feature is remembered for packet storms.
// OT3-565: how many distinct ids a HUMAN may put in a character's journal, globals and factions.
// Morrowind + Tribunal + Bloodmoon have ~700 journal ids, ~300 globals and 30 factions; mods
// add some. Past these a new id is refused (an existing one still updates): without them a
// client grew its doc, and the shared campaign seed every peer boots from, one id per message.
export const MAX_DOC_QUESTS = 4096;
export const MAX_DOC_GLOBALS = 2048;
export const MAX_DOC_FACTIONS = 256;
export const MAX_CAMPAIGN_GLOBALS = 4096;
const MAX_TOPIC_ID = 64;
const MAX_TOPICS_PER_EVENT = 64;
const MAX_OPEN_MENUS = 16; // OT3-1849: unanswered choice menus kept per character, newest last
const MAX_TOPICS = 4096; // backlog 51: persisted per campaign doc
const LOCAL_CREDIT_MS = 5_000; // OT3-1063 finding 096: a result's Set and its Journal land together
// Finding 885: a local named with its object (`state@c:14127:2`) is waited for this long. Its script may open a message
// box before the Set (Sotha Sil's body), and a client files no local until the box is answered (finding 172).
const LOCAL_CREDIT_BOX_MS = 600_000;
/** OT3-1063 (finding 395): a credit-local entry is a bare name (finding 096: the speaker's local, any
 *  ref) or `name@refKey` (finding 394: the activator's own local, that ref only -- another object's
 *  same-named `state` set in the window stays the writer's). */
function creditWants(want: ReadonlySet<string>, lower: string, refKey: string): boolean {
  return want.has(lower) || want.has(`${lower}@${refKey.toLowerCase()}`);
}
// OT3-278 (state F4): Topics-tab entries kept, most recent last. Finding 2674: it was 2,000, and the game has 17,015 different answers to
// a topic; the first ones heard fell out of the journal after some forty hours. About 75 bytes each.
const MAX_TOPIC_LOG = 10_000;
// ...and so many of them, the newest, go with the login: with the rest of a long game's more would come near the size at which a slow line
// is cut (maxBufferedBytesHard). A page that can asks for the older ones, and gets them in parts (TopicLogGet).
export const TOPIC_LOG_TOLD = 2_000;
const TOPIC_LOG_PER_PART = 400;
const MAX_TOPIC_ENTRIES_PER_EVENT = 64;
const MAX_REACTIONS = 512; // OT3-278 (state F7)
const MAX_REACTIONS_PER_EVENT = 64;

// OT3-51/OT3-113: only the map is still a shared family; progression is per character.
export type ShareFamily = 'map';

export const QUEST_EVENTS = new Set([
  'JournalEntry',
  'JournalWritten',
  'GlobalVarUpdate',
  'MemberVarUpdate',
  'FactionUpdate',
  'CrimeUpdate',
  'DialogueLock',
  'TopicsLearned',
  'TopicLogGet',
  'DialogueMenu', // OT3-1849 (finding 436): a choice menu opened with a journal stage, or answered
  'FactionReactions', // OT3-278 (state F7)
  'GlobalScriptsUpdate',
  'GlobalScriptVars', // OT3-278: a running global script's locals, per character
  'ItemScriptVars', // OT3-1982 (finding 594): a carried item's script locals, per character
  'ObjectActivated',
  'ScriptActivate',
  'ScriptStart',
  'ScriptDefaultActivate', // OT3-290: peer -> the activating player's client
  'PeerScriptStart', // OT3-292: peer -> the causing player's client
  'PeerMurder', // OT3-451: peer -> the murderer's client (ActorOnMurder)
  'PeerResentment', // finding 2660: peer -> what somebody struck thinks of the attacker from now on
  'PeerKnockout', // OT3-451: peer -> the fighters' clients (ActorOnKnockout)
  'ScriptDisposition', // OT3-451: a client-class script's disposition change, the character's own
  'PeerScriptRuns', // OT3-451 (#13): the sim peer's causer-less script runs, counted per id (census)
  'ActorFought', // OT3-715: peer -> a player landed a blow on a scripted actor (ForcedGreeting owners)
]);
// OT3-451: one PeerScriptRuns report names at most this many ids (the engine keeps 2048 in all).
const MAX_SCRIPT_RUN_IDS = 512;
// ...and an id there may carry a hyphen (vanilla BILL_TT_Bulfim_gra-Shugharz).
const CENSUS_SCRIPT_ID = /^[A-Za-z0-9_ '-]{1,64}$/;
const SCRIPT_TARGET_ID = /^[^\x00-\x1f\x7f]{1,64}$/; // finding 469: a record id
// OT3-95: a script record id (MWScript ids are short; vanilla's longest is well under 32).
const SCRIPT_ID = /^[A-Za-z0-9_ ]{1,64}$/;
// A campaign's running global scripts: vanilla plus the expansions start well under a hundred.
const MAX_SCRIPTS = 256;
// OT3-278: running global scripts' locals kept per character. Bounded: a stateful quest controller
// has a handful (sleepers ~5, colony timers ~10); the widest vanilla global script has under 40.
export const MAX_SCRIPT_VAR_SCRIPTS = 64;
export const MAX_SCRIPT_VARS = 64;
const SCRIPT_VAR = /^[A-Za-z0-9_]{1,32}$/;
// OT3-1982 (finding 594): carried items whose script locals are kept, per character. Retail has 136
// scripts on carriable records; a pack holds a handful of them at once. Finding 1958: a long game's pack may hold them all.
export const MAX_ITEM_VAR_ITEMS = 256;

/** The record ids in this character's pack, lowercased. */
function carriedIds(doc: PlayerDoc): Set<string> {
  return new Set((doc.inventory ?? []).map((i) => String(i.id).toLowerCase()));
}

export interface QuestCtx {
  roster: Roster;
  /** OT3-1063 finding 100: the part of a rest offset the character's clock applies (worldtime.ts
   *  clockOffsetHours under the configured rules). Absent = the world's calendar (unit tests). */
  clockOffsetOf?(hours: number): number;
  cells: CellStore;
  players: PlayerStore;
  // Quest ids permitted to regress (operator config, surfaced via the plugin).
  regressAllowed(questId: string): boolean;
  // Operator additions to the world-shared global set (total conversions).
  worldGlobals?: string[];
  worldPeer?(): Player | undefined;
  /** OT3-584: is this connection one of the world's own sim peers (not merely `system`, which
   *  anything holding the peer password can be)? Absent = every system player counts (unit tests). */
  isPeer?(p: Player): boolean;
  /** Region peer for a cell (falls back to worldPeer). */
  peerFor?(cellKey?: string): Player | undefined;
  /** Every region peer, for world-wide facts (globals). */
  allPeers?(): Player[];
  /** Finding 2004 (worldstate.ts). */
  finePaid?(player: Player, quest?: Record<string, { foe?: string }>): void;
  // Who simulates a cell (worldstate.ts): the holder hears its cells wherever it stands.
  holderOf?(cellKey: string): number | undefined;
  /** OT3-278 (dialogue F6) / OT3-790: is this NPC fighting the talker ('combat': refused), fighting
   *  another player ('fighting') or following/escorting one ('follow': both talked to walking,
   *  never parked)? worldstate.ts npcBusyFor. */
  npcBusyFor?(refKey: string, player: Player, copy?: { cellKey: string; vphase: string }): 'combat' | 'fighting' | 'follow' | 'chase' | undefined;
  /** OT3-278: how long one talker may park an NPC for everyone ([sharing] dialogueParkSeconds,
   *  in ms; 0 = no cap). Not renewed by quest traffic or by asking again. */
  dialogueParkMs?(): number;
  // OT3-267: is this ref in the player's phase of the cell (worldstate.ts phaseRefused, which
  // logs and counts a refusal)? true = refused.
  phaseRefused?(player: Player, name: string, cellKey: string, refKey: string): boolean;
  /** Finding 2912: the body of this player's own kill lies there, though he is out of their phase (worldstate.ts ownBody). */
  ownBody?(player: Player, cellKey: string, refKey: string): boolean;
  // OT3-269: the variant (its phase key) a human naming `refKey` is routed to (worldstate.ts
  // variantRouteFor); undefined = the original. A conversation parks the copy it is held with.
  variantRoute?(player: Player, cellKey: string, refKey: string): string | undefined;
  /** OT3-3528: the cell next door in which this player's own copy of `refKey` stands (worldstate.ts ownCopyNextDoor). */
  ownCopyNextDoor?(player: Player, cellKey: string, refKey: string): string | undefined;
  /** Finding 1992: the copy of theirs that does not run yet; null = there will be none (worldstate.ts comingCopy). */
  comingCopy?(player: Player, cellKey: string, refKey: string): string | null | undefined;
  /** Finding 1504: is the actor everybody shares, in `cellKey`, the one `player` sees (no copy of their own, not taken elsewhere)? */
  seesShared?(player: Player, cellKey: string, refKey: string): boolean;
  /** Finding 1504: the actors from other cells that stand in `cellKey` in the world `player` sees. */
  arrivals?(player: Player, cellKey: string): readonly { refKey: string }[] | undefined;
  /** Finding 775: is this actor dead in the world `player` sees? */
  deadFor?(player: Player, cellKey: string, refKey: string): boolean;
  // OT3-274: a conversation started / an object was used (pulse) / a conversation ended: the
  // ghost view (phase/ghosts.ts via worldstate.engageGhost) of everyone outside that ref's phase.
  ghostEngage?(player: Player, kind: 'talk' | 'use', cellKey: string, refKey: string, vphase?: string): void;
  ghostRelease?(playerId: number, refKey: string): void;
  // #366: anomaly sink (moderation), same contract as movement/playerstate.
  noteAnomaly?(accountKey: string, kind: string): void;
  /** OT3-566: does what the world knows contradict this human's claim that `ref` is in `cellKey`
   *  (worldstate.ts refClaim, which logs and counts a refusal)? undefined = no contradiction. */
  refClaim?(player: Player, name: string, cellKey: string, ref: ObjRef, mode: 'touch' | 'see', seeFrom?: string): 'elsewhere' | 'far' | undefined;
  /** OT3-1063 finding 067: is `refKey` in `p`'s OWN world (worldstate.ts ownWorldAgrees)? False
   *  only for a party follower (or stronghold guest) looking at an object the anchor's facts put
   *  there or took away. */
  ownWorldAgrees?(p: Player, cellKey: string, refKey: string): boolean;
  /** Finding 1602: the stages ("quest:index") that switch this person on (phase-refs.json), and the cell they are placed in. */
  comesWith?(refKey: string): { cellKey: string; stages: readonly string[] } | undefined;
  // OT3-105: is this player in a menu/dialogue right now (busy.ts)? Counts as presence for credit.
  busyOf?(player: Player): boolean;
  /** Finding 2200: when they went through a door whose far side their page is still loading (busy.ts). */
  atDoorSince?(player: Player): number | undefined;
  // Finding 1534: since when this player has had a window open without a break (busy.ts); undefined: none is.
  windowSince?(player: Player): number | undefined;
  // OT3-90: party accounts for an account, itself included (social.ts partyMembers).
  partyMembers?(accountKey: string): string[];
  // OT3-278: 'adjacent' (default) | 'any'; see creditParty. Absent = 'any'.
  partyCreditRule?(): 'adjacent' | 'any';
  /** Finding 1604 ([rules] partyHoldSteps): a step that shuts another quest is not handed on before that quest is past the door. */
  partyHoldSteps?(): boolean;
  // OT3-278: the quest's journal stage indices, ascending (effectcheck questStages); undefined = no table.
  questStages?(questId: string): readonly number[] | undefined;
  /** Finding 2868: the title players read in the journal; undefined = the quest has none. */
  questName?(questId: string): string | undefined;
  // OT3-661: an index the content sets with no journal record (a script's Journal call): a real
  // stage for helper gold and party credit, but not in questStages (the 'adjacent' rule's list).
  unlistedStage?(questId: string, idx: number): boolean;
  /** OT3-1463: stages `a` and `b` of the quest are written in different arms of one script if/else
   *  (MT_WritSaren 80 seen / 90 unseen): reaching one never passes through the other. */
  alternativeStages?(questId: string, a: number, b: number): boolean;
  // OT3-1063 (finding 085): the topics the stage's own dialogue adds (AddTopic beside its Journal);
  // party credit hands them on with the stage. Lowercased quest id.
  stageTopics?(questId: string, idx: number): readonly string[] | undefined;
  // Finding 558: the places a ShowMap beside the stage's Journal marks on the map (lowercase names).
  stageMaps?(questId: string, idx: number): readonly string[] | undefined;
  // OT3-1063 (finding 086): the faction reputation and rank the stage's writers always give with it
  // (ModPCFacRep / PCRaiseRank beside its Journal); party credit hands them on. Lowercased quest id.
  stageStanding?(questId: string, idx: number): { rep: Readonly<Record<string, number>>; raise: readonly string[]; join?: readonly string[]; pardon?: boolean } | undefined;
  // OT3-1063 (finding 087): the story globals every writer of the stage sets with it (a constant,
  // or an increment of the global's own value); party credit hands them on. Lowercased quest id.
  /** OT3-1063 (finding 093): is `idx` a finishing stage of the quest / a finishing stage that is a
   *  choice (two endings set one story global to different values)? Lowercased quest id. */
  finishingStage?(questId: string, idx: number): boolean;
  choiceStage?(questId: string, idx: number): boolean;
  /** OT3-1063 (finding 108): is `idx` a stage only the sleeper's own dream writes (A1_Dreams)? */
  dreamStage?(questId: string, idx: number): boolean;
  /** OT3-1063 (finding 110): is `idx` written only while the writer is a vampire or werewolf (or cured)? */
  bodyStage?(questId: string, idx: number): boolean;
  /** OT3-1063 (finding 111, OT3-1568): is `idx` written by a line that also moves the writer elsewhere (TR_SothaSil 20)? */
  journeyStage?(questId: string, idx: number): boolean;
  /** Finding 1851: does `idx` say that the writer alone went wrong (the vow broken, TT_SanctusShrine 70)? */
  slipStage?(questId: string, idx: number): boolean;
  /** Finding 1856: is `idx` a stage of another road of the quest than the one a character at `have` is on (MS_Hannat 60 and 110)? */
  otherRoad?(questId: string, have: number, idx: number): boolean;
  /** Finding 2292: the sex every line that goes on from `idx` asks for, when it is one (MV_VictimRomance 100: a woman). */
  sexStage?(questId: string, idx: number): 'female' | 'male' | undefined;
  /** OT3-1063 (finding 503): is `idx` a journal stage nothing in the game ever writes (TT_Hassour 50)? */
  unwrittenStage?(questId: string, idx: number): boolean;
  /** OT3-1063 (finding 504): do the lines that write `idx` give different items or spells (IC29_Crusher 50)? */
  pickStage?(questId: string, idx: number): boolean;
  /** Finding 468: the global script whose own day counter alone writes this stage (Colony_update by ColonyTimer);
   *  '*' for a deadline an NPC's own script keeps (finding 1290: BM_BearHunt1 105). */
  clockStage?(questId: string, idx: number): string | undefined;
  /** OT3-1063 (finding 094): are `a` and `b` different answers to one dialogue Choice of the quest
   *  (phase-quests.json `choices`)? / does finishing stage `a` go on to finishing stage `b` by its own
   *  effects (`chains`: BM_WolfGiver 110 -> 120, so not two endings)? Lowercased quest id. */
  choiceBetween?(questId: string, a: number, b: number): boolean;
  /** Finding 473: are `a` and `b` two different endings the answers to one question lead to (nested questions included)? */
  otherEnding?(questId: string, a: number, b: number): boolean;
  endingContinues?(questId: string, a: number, b: number): boolean;
  stageGlobals?(questId: string, idx: number): { set: Readonly<Record<string, number>>; add: Readonly<Record<string, number>>; need?: Readonly<Record<string, number>>; side?: Readonly<Record<string, readonly number[]>> } | undefined;
  /** OT3-1063 (finding 095): the items (record id -> count) the stage's writer hands the player with it. */
  stageItems?(questId: string, idx: number): Readonly<Record<string, number>> | undefined;
  /** OT3-1063 (finding 109): the spells the stage's writer adds to / removes from the player beside it
   *  (A2_3_CorprusCure 50: corprus off, the immunities on), and the hook that applies them to a member. */
  stageSpells?(questId: string, idx: number): { readonly add: readonly string[]; readonly remove: readonly string[] } | undefined;
  /** Finding 1261: PCVampire or VampClan was stored for this character. */
  vampireChanged?(player: Player): void;
  creditSpells?(m: Player, add: readonly string[], remove: readonly string[], questId: string, idx: number): void;
  /** Finding 737: the item a line gave the one who talked is owed until their page shows it. Nothing is sent. */
  oweLineItem?(p: Player, item: string, count: number, questId: string, idx: number): void;
  /** Finding 736: what the stage's writer adds to the player's reputation, attributes and skills with it, and the hook
   *  that puts it on the record. `told`: this character's page did not run the line, and is told. */
  stageRaises?(questId: string, idx: number): Readonly<Record<string, number>> | undefined;
  /** Finding 2744: the lines that write the stage, where one gives more standing than another. */
  stageThanks?(questId: string, idx: number): readonly Road[] | undefined;
  /** Finding 2745: the lines that write the stage, where one changes what a faction thinks of another. */
  stageViews?(questId: string, idx: number): readonly ViewLine[] | undefined;
  /** Finding 2686: by how much whoever says the stage's line likes the player more for it. */
  stageLikes?(questId: string, idx: number): number | undefined;
  creditRaises?(p: Player, raises: Readonly<Record<string, number>>, told: boolean, questId: string, idx: number, hold?: boolean): void;
  /** Finding 2220: a line on this page wrote the stage: a raise that is held for it (`hold`) is theirs already. */
  raiseSaid?(p: Player, questId: string, idx: number): void;
  /** Finding 1000: the sky the stage's writer gives a region with it (C3_DestroyDagoth 20 ends the blight storms over
   *  Red Mountain), and the hook that makes it a member's own. */
  stageSky?(questId: string, idx: number): readonly SkyRow[] | undefined;
  /** Finding 1601: items whose carrier is gone from the world with this stage, while a later line still asks for them. */
  stageFound?(questId: string, idx: number): readonly string[] | undefined;
  /** Finding 1620: what the stage's line takes for its reward, where it stays open to whoever stands there with theirs. */
  stageHandIn?(questId: string, idx: number): Readonly<Record<string, number>> | undefined;
  /** Finding 2685: the money of the quest one person has the player carry to another, and the hook that takes up to `n` of it
   *  out of a pack (how much it took; undefined: not now). */
  carriedGold?(questId: string): CarriedRow | undefined;
  takeCarried?(p: Player, n: number, questId: string): number | undefined;
  /** Finding 1800: whom the stage rests on being dead (record id -> how many), while a later line counts them again. */
  stageFell?(questId: string, idx: number): Readonly<Record<string, number>> | undefined;
  creditSky?(m: Player, sky: readonly SkyRow[]): void;
  /** OT3-1063 (finding 095): put a credited stage's item on a party member (ledgered, AdminGive). */
  creditItem?(m: Player, item: string, count: number, questId: string, idx: number, line?: boolean): void; // line: the stage's own line gives it (2220)
  /** OT3-1063 (finding 096): the sources that write the stage (`info:..`, `script:..`): an item one of
   *  them gives is credited to a character once, whichever of its stages credits it. */
  stageWriters?(questId: string, idx: number): readonly string[] | undefined;
  /** OT3-1063 (finding 096): the speaker's locals that stop the stage's item-giving line from playing twice. */
  stageLocals?(questId: string, idx: number): readonly string[] | undefined;
  /** OT3-1063 (finding 097): the quest-driver global scripts the stage's writer starts (All_Hortator). */
  stageScripts?(questId: string, idx: number): readonly string[] | undefined;
  // OT3-676: a human's own journal write of (quest, index) was just stored; and a human's
  // journal was just sent at join. The enables those stages' writers make (phase/stageenable.ts).
  /** `via` (OT3-717): a dialogue result's write (the character is talking, or just let go) or a
   *  script's. */
  /** `how`: 'stored' (finding 1556), an earlier page left it behind, with nothing else its line did; 'credit' (finding 2589), a friend wrote it. */
  stageReached?(player: Player, questId: string, idx: number, via?: 'dialogue' | 'script', how?: 'stored' | 'credit'): void;
  /** Finding 2320: a script's number that a closed page had left behind is on the character's record now. */
  memberStored?(player: Player): void;
  /** Finding 1560: the steps the party took while this member's page was away are theirs now. */
  stepsCaughtUp?(player: Player): void;
  /** Finding 1430: a human's page reports this stage, whatever becomes of it. */
  stageReported?(player: Player, questId: string, idx: number): void;
  /** OT3-717: a human's engine reports these global scripts started (accepted onto their doc). */
  scriptsStarted?(player: Player, started: string[]): void;
  journalJoined?(player: Player): void;
  // OT3-91: pay a co-present party member the quest credit gave nothing (see helperrewards.ts).
  helperReward?(writer: Player, helper: Player, questId: string, idx: number): void;
  // OT3-102: run a cell-doc mutation in the world's serial queue (worldstate.inQueue).
  inQueue?(fn: () => Promise<void> | void): Promise<void>;
  // OT3-278: FactionUpdate plausibility. The faction's rank count (content table), undefined =
  // no such faction, 'unchecked' = the table has no faction list. Mode from [limits] factionCheck.
  factionRanks?(id: string): number | undefined | 'unchecked';
  /** Finding 621: the most ranks one dialogue result gives in the faction (content table factionSteps). */
  factionSteps?: (factionId: string) => number;
  /** Finding 1281: a script in this cell readmits an expelled member with nobody talking (expelledMG). */
  forgivesIn?: (cellKey: string) => boolean;
  /** Finding 1283: this player's rank or good standing in a faction changed: their body on the simulator is told. */
  standingMoved?: (player: Player) => void;
  factionCheck?: 'observe' | 'enforce';
  // [limits] harness: the scenarios set ranks directly (setFactionRank test hooks).
  harness?: boolean;
  // OT3-282: the script-class table to ship at join; undefined = none (switch off or no table).
  scriptClasses?(): ScriptClassLists | undefined;
  /** OT3-451 (#13, the OT3-440 census): the scanner's class of a script id (content-table
   *  censusClassOf), whatever [sharing] scriptClasses says; undefined = not in the table. */
  scriptCensusClass?(id: string): string | undefined;
  /** Finding 727: a peer script whose locals nobody's word can set (content-table selfKeptScript). */
  selfKeptScript?(id: string): boolean;
  /** OT3-715 (s718): is the ref in the phase `p` sees the cell in (worldstate.refPresentFor)? */
  refPresentFor?(p: Player, cellKey: string, refKey: string): boolean;
  /** OT3-803: the phase key `p`'s avatar stands in there (worldstate.avatarPhaseKey). */
  viewerPhaseKey?(p: Player, cellKey: string): string | undefined;
  /** OT3-803: is the ref in the base phase of the cell (worldstate.refInBase)? */
  refInBase?(cellKey: string, refKey: string): boolean;
  /** Finding 2120: is the greeting of this actor, sent to a player by a script, this character's (worldstate.ts sentGreeting)? */
  sentGreeting?(charId: string, refKey: string): boolean | undefined;
  /** OT3-350: with the class table off, the table only the sim peer gets (peerOnlyScriptClasses). */
  peerScriptClasses?(): ScriptClassLists | undefined;
  /** OT3-153: with the class table off, the client-class ids a human's client keeps filed outside
   *  a conversation ([sharing] ownLocalScripts, ownLocalScriptIds); empty/undefined = none. */
  ownLocalScripts?(): readonly string[] | undefined;
  /** OT3-1063 (finding 171): this value of this content ref's local only means "its MessageBox is
   *  waiting for an answer" (ContentTable.isMenuWait, menu-locals.json): never filed. */
  menuWait?(cellKey: string, refKey: string, name: string, value: number): boolean;
  // OT3-284: the globals client-class (quest) scripts read or write (content-table storyGlobals),
  // lowercased; undefined = script classes off or no table = today's shared campaign seed.
  storyGlobals?(): ReadonlySet<string> | undefined;
  // OT3-284 (OFF mode too): the same story set, for the WRITE-BACK rule only. A peer write to one
  // never wins over the character's own (no INPUT_DRIVING_MS ownership) and credits only a named
  // causer; the peer's seed and its hearing of human writes stay as storyGlobals decides.
  // undefined = no table or [sharing] peerStoryIsolation off.
  peerStoryWrites?(): ReadonlySet<string> | undefined;
  /** Finding 2626: the globals only world-run scripts use (content-table worldRunGlobals), lowercased; undefined = classes off or no table. */
  worldRunGlobals?(): ReadonlySet<string> | undefined;
  /** Finding 2626: does this script write one of them (content-table worldRunScripts)? Never with the classes off. */
  worldRunScript?(id: string): boolean;
  /** OT3-670: the story globals a script attached to this actor record reads or writes
   *  (content-table actorStoryGlobals), lowercased; undefined = none or no table. */
  actorStoryGlobals?(recordId: string): ReadonlySet<string> | undefined;
  /** OT3-670: the online humans fighting, in a fork of their own, an actor whose script reads
   *  this story global (lowercased). */
  storyFighters?(lowerGlobal: string): Player[];
  // OT3-292: kill-reached effects from bystanders ([sharing] killEffectCheck, core/killeffects.ts).
  killEffects?: KillEffects;
  /** Finding 860: who struck this actor in its last 30 s, blows an earlier sim peer saw included. */
  recentHitters?(refKey: string, vphase?: string): number[];
  /** OT3-616: the content's value of a global (lowercased id; global-defaults.json): what the
   *  engine of a character with no stored value holds. Unset / undefined = not known. */
  globalDefault?(name: string): number | undefined;
  // OT3-319: a sim-peer journal entry naming no causer, at a stage no recent death reaches.
  // 'drop' (default): counted and dropped -- with script classes off every client runs the same
  // local scripts in its active cells and its own character's globals, so the character the
  // stage belongs to writes it itself; 'holders': the old fallback, every online holder of the quest.
  peerJournalFallback?(): 'drop' | 'holders';
  // OT3-319: NPC locals with script classes off ([sharing] memberVarIsolation, default on): a
  // peer write that follows one character's touch of that NPC is that character's; a peer write
  // with no causer never overwrites a character's own value; a character's own var is never
  // refused for the peer having driven it.
  memberVarIsolation?(): boolean;
  // OT3-340: with script classes off, a sim-peer write of a local that a CLIENT-class script
  // keeps (the peer names the script: quests.lua flushMemberVars) -- 'observe' (default): counted
  // and logged, handled as before; 'drop': not filed, attributed or relayed. See memberVar.
  peerClientLocals?(): 'observe' | 'drop';
  // Finding 130 (OT3-1594): member-writes.json -- a client-class script on a ref in `from` writes
  // `name` of `refKey` in another cell (core/content-table.ts memberWriteAllowed). Absent = none.
  memberWriteAllowed?(from: string, cellKey: string, refKey: string, name: string): boolean;
  // The same table as rows, sent to every human client at join (MemberWrites) so it watches them.
  memberWriteList?(): readonly { from: string; cellKey: string; refKey: string; vars: string[] }[];
}

// OT3-282: ids per ScriptClasses frame. Each id is 2 LSER nodes, so 8000 is ~16k of the 65,536
// ceiling; retail is ~1200 ids (one frame). The cap bounds a runaway table, not a real one.
export const SCRIPT_CLASSES_PER_FRAME = 8000;
export const MAX_SCRIPT_CLASS_IDS = 64_000;

/** OT3-90: a party member who has shown no sign of being at the keyboard for this long earns
 *  no party credit (nor helper gold, OT3-91). */
export const PARTY_CREDIT_AFK_MS = 5 * 60_000;

/** OT3-90/105: is this member at the keyboard for party credit? Movement input is only one sign:
 *  a player reading a conversation, in the inventory or bartering sends no PlayerInput at all.
 *  So a member counts as present when ANY of these holds -- PlayerInput, or a keyboard-only event
 *  (menu/dialogue edge, dialogue line, container, pickup, chat; Player.lastActivityAt) within
 *  PARTY_CREDIT_AFK_MS, or right now busy in a menu (OT3-105, server-capped and cleared by damage)
 *  or in a conversation (ended after DIALOGUE_IDLE_MS of silence). Anti-AFK farming still holds:
 *  someone who walked away sends none of these, and both live states expire on their own. */
export function presentForCredit(m: Pick<Player, 'lastInputAt' | 'lastActivityAt'>, now: number,
  live: { busy?: boolean; talking?: boolean } = {}): boolean {
  if (live.busy || live.talking) return true;
  const fresh = (t: number | undefined) => t !== undefined && now - t <= PARTY_CREDIT_AFK_MS;
  return fresh(m.lastInputAt) || fresh(m.lastActivityAt);
}

type JournalLogEntry = NonNullable<PlayerDoc['journalLog']>[number];
type OwnLocal = { cellKey: string; ref: ObjRef; name: string; lower: string; value: number; body: JsLike; at: number };
/** Finding 1560: a step the party took while this member's page was away, with what the writer's page said around it. */
type MissedStep = { writer: Player; questId: string; idx: number; speaker?: string | undefined; writerWas?: number | undefined; at: number; how: 'dialogue' | 'script'; menus: Map<string, OpenMenu>; locals: OwnLocal[];
  /** Finding 2686: who said it, and where. */
  said?: { key: string; cellKey: string } | undefined;
  /** Finding 2200: the cell it was taken in, for a friend still at the door of it. */
  where?: string | undefined;
  /** ...and they are known to have gone through a door by then (a second one may follow). */
  through?: boolean;
  /** Finding 2592: ...and when their time there began anew: they are back after a restart of the server. */
  since?: number };
/** Finding 2529: a step as it stands in waiting-steps.json. */
type PaperStep = Omit<MissedStep, 'menus' | 'since'> & { menus: [string, OpenMenu][] };
const onPaper = ({ since: _since, ...s }: MissedStep) => ({ ...s, writer: { id: 0, charId: s.writer.charId, name: s.writer.name, accountKey: s.writer.accountKey }, menus: [...s.menus] });
const offPaper = (s: PaperStep): MissedStep => ({ ...s, menus: new Map(s.menus) });
const sameQuest = (s: { questId: string }, q: string): boolean => s.questId.toLowerCase() === q.toLowerCase();
/** Stages from which an enemy's own script no longer brings them in, and the one their death writes. */
const SCENES: Record<string, { from: number; falls: number }> = { tr_sothasil: { from: 70, falls: 100 } };
/** Finding 2200: a friend whose page loads the room behind a door, and what waits for them. */
interface AtDoor { charId: string; name: string; accountKey: string; missed: MissedStep[];
  /** Finding 2592: from the last server's file, and when it was read, until their page has said its cell. */
  held?: number | undefined; restored?: true }
/** ...and the member, as they were when it went. */
interface Gone { charId: string; name: string; cellKey?: string | undefined; lastInputAt?: number | undefined; lastActivityAt?: number | undefined; at: number; missed: MissedStep[] }

/** OT3-1063 (finding 011): a JournalEntry's `actor`, the speaker whose dialogue wrote the entry
 *  (an NPC record's name: retail's longest is under 32 characters). Anything else is no speaker:
 *  the replay then uses the player, as before. Control characters are refused, not stripped. */
export const MAX_SPEAKER_NAME = 64;
export function speakerArg(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  if (t === '' || t.length > MAX_SPEAKER_NAME || /[\u0000-\u001f\u007f]/.test(t)) return undefined;
  return t;
}

function index(v: LValue | undefined): number | undefined {
  const n = finite(v);
  return n !== undefined && Number.isInteger(n) && n >= 0 && n <= MAX_INDEX ? n : undefined;
}

export const DIALOGUE_IDLE_MS = 5 * 60_000;

// OT3-283: the quest events a sim peer's `by` attributes (peerCredit). A StartScript a human
// forwarded is remembered this long, so the peer's GlobalScriptsUpdate that reports it running
// is credited to the starter even though that diff carries no `by`.
const CAUSED_QUEST_EVENTS = new Set(['JournalEntry', 'GlobalVarUpdate', 'GlobalScriptsUpdate']);

/** Finding 697: the arena's duelling ground, and the global that says a duel is on (vivecArenaScript). */
const ARENA_PIT = 'vivec, arena pit';
const DUEL_ACTIVE = 'DuelActive';
/** Finding 2585: the steps at which vivecArenaScript brings a quest's fight into the pit (test/arenaquest2585.test.ts holds them to it). */
export const ARENA_STAGES: Readonly<Record<string, number>> = { b5_venimhort: 30, hr_archmaster: 50, mg_guildmaster: 50, il_grandmaster: 10, hr_cowarddisgrace: 50, hh_berosupport: 50 };

// OT3-800: AN MWSCRIPT GLOBAL IS ONE VARIABLE, WHATEVER ITS CASE. The engine looks names up
// case-insensitively, but a doc keyed by the name as sent kept "Rent_Vos_Varo" (a Lua-side write)
// and "rent_vos_varo" (the engine's own spelling: mwscript and the store's pairs lowercase it)
// as two values. Only one of them moved after that, and GlobalVarSync replayed both at the next
// join in key order, so the stale spelling could win. A write replaces every spelling; the
// sync sends one value per global.
export function putDocGlobal(globals: Record<string, number>, name: string, value: number): void {
  const lower = name.toLowerCase();
  for (const k of Object.keys(globals)) if (k !== name && k.toLowerCase() === lower) delete globals[k];
  globals[name] = value;
}
/** One key per global (in place). A doc written before OT3-800 may hold several spellings;
 *  the lowercase one is the engine's own (every mwscript and peer write) and wins. */
export function oneKeyPerGlobal(globals: Record<string, number>): void {
  const seen = new Map<string, string>();
  for (const k of Object.keys(globals)) {
    const lower = k.toLowerCase();
    const had = seen.get(lower);
    if (had === undefined) { seen.set(lower, k); continue; }
    const keep = had === lower ? had : k === lower ? k : had;
    delete globals[keep === had ? k : had];
    seen.set(lower, keep);
  }
}
const SCRIPT_START_CREDIT_MS = 60_000;
// Finding 072: how long after a cell change a member write may still name the cell left.
const MEMBER_LEFT_GRACE_MS = 5_000;
// Finding 130 (OT3-1594): rows of member-writes.json sent at join (retail has 12).
const MAX_MEMBER_WRITE_ROWS = 1024;
// Finding 131 (OT3-1595): how long after a global script stopped its cross-cell writes are accepted.
const SCRIPT_STOP_GRACE_MS = 10_000;

/** Finding 2272: refused first talks kept per character; the game has two people who can matter. */
const MAX_UNHEARD = 64;

export class Quests {
  // refKey -> everyone talking to that NPC right now (OT3-155: a conversation is not a lock;
  // twenty new players all talk to Fargoth at once), each with the cell it started in.
  // `at`: the talker's last quest activity (OT3-168: a stalled talker stops parking the NPC).
  // OT3-269: `vphase` = the talker spoke to the variant of that phase (a fork), not the original:
  // the hold parks the copy they see, and the original is let go when ITS last talker leaves.
  // `asked`: the cell the page named, when the one talked to stands in the next (OT3-3528); leaving either ends the talk.
  private dialogueLocks = new Map<string, Map<number, { cellKey: string; ref: ObjRef; at: number; vphase?: string; parked?: boolean; asked?: string }>>();
  // OT3-446: recentKey(ref, player) -> when that conversation began and this character's stored
  // modifier over the shared base then (0 when none is stored): a persuasion claim is bounded
  // from it. Kept past the release (the claim and the Goodbye race), until the next grant.
  private readonly talkStarts = new Map<string, { since: number; m?: number }>();
  private static readonly TALK_START_MS = 30 * 60_000;
  // OT3-278: recentKey(ref, player) -> how long this player has made that NPC stand still (`held`, and `since` for the
  // talk that is going on), and when their last conversation with it ended (undefined while talking). A park is not
  // renewed by asking again until the player has been away from the NPC for the cap's length.
  // Finding 2931: the time between two talks is not counted: it was, and the second talk was cut after a few seconds.
  private readonly parkBudget = new Map<string, { held: number; since?: number; lastEnd?: number }>();

  constructor(private readonly ctx: QuestCtx) {}

  // OT3-283: script id -> who asked the peer to start it (scriptStart), for GlobalScriptsUpdate.
  private startedBy = new Map<string, { charId: string; at: number }>();

  // OT3-283: ONE SHAPE FOR WHO CAUSED IT. A human sender is the causer of its own scripts' writes;
  // a peer names the causing player as `by`, mapped here to the character, and handed to
  // peerCredit as `charId` (the field it always read and nothing ever set). A human's `by` or
  // `charId` is dropped: it cannot speak for another character. Returns the causer's charId.
  private stampCauser(player: Player, name: string, body: LTable): string | undefined {
    if (player.system !== true) {
      body.delete('by');
      body.delete('charId');
      return countedCauserOf(player, body, this.ctx.roster, name).causerCharId;
    }
    let c = countedCauserOf(player, body, this.ctx.roster, name);
    if (c.causerCharId === undefined && name === 'GlobalScriptsUpdate') {
      const charId = this.starterOf(body);
      if (charId !== undefined) c = { causerCharId: charId, source: 'peer' };
    }
    if (c.causerCharId !== undefined) body.set('charId', c.causerCharId);
    else body.delete('charId'); // `by` named a player who has gone: unattributed, not misfiled
    return c.causerCharId;
  }

  // The one character who started every script this diff reports started, if any.
  private starterOf(body: LTable): string | undefined {
    const started = body.get('started');
    if (!(started instanceof Map) || started.size === 0) return undefined;
    const now = Date.now();
    let who: string | undefined;
    for (const [, v] of started) {
      const id = str(v)?.toLowerCase();
      const s = id === undefined ? undefined : this.startedBy.get(id);
      if (!s || now - s.at > SCRIPT_START_CREDIT_MS || (who !== undefined && who !== s.charId)) return undefined;
      who = s.charId;
    }
    for (const [, v] of started) { const id = str(v)?.toLowerCase(); if (id) this.startedBy.delete(id); }
    return who;
  }

  private drop(player: Player, name: string, why: string): void {
    log('warn', 'quest.dropped', { from: player.name, name, why });
  }

  // OT3-566: HOW OFTEN one human may send the three events that reach the peer's own world. They
  // rode the session's general budget (60 messages a second): 60 world-script activations, parks
  // or NPC locals a second from one modified client. An honest client activates and talks at a
  // hand's pace, and reports a watched script's locals a few times a second (quests.lua
  // MEMBER_POLL 0.25 s inside a conversation, 1 s otherwise), so each gets its own bucket, per
  // connection: [per second, burst].
  private static readonly EVENT_RATES: Record<string, readonly [number, number]> = {
    ScriptActivate: [4, 12], DialogueLock: [2, 10], MemberVarUpdate: [20, 200],
  };
  private readonly eventBuckets = new WeakMap<Player, Map<string, TokenBucket>>();
  private withinRate(player: Player, name: string): boolean {
    const rate = Quests.EVENT_RATES[name];
    if (!rate || player.system) return true;
    let mine = this.eventBuckets.get(player);
    if (!mine) this.eventBuckets.set(player, (mine = new Map()));
    let b = mine.get(name);
    if (!b) mine.set(name, (b = new TokenBucket(rate[0], rate[1])));
    if (b.take(1)) return true;
    metrics.protocolErrors.inc({ kind: 'quest_event_rate' });
    this.ctx.noteAnomaly?.(player.accountKey, 'quest_event_rate');
    this.drop(player, name, 'rate');
    return false;
  }

  // A bounty DROP stands only within this long of the player's own dialogue (crime()).
  private static readonly GUEST_WRITE_GRACE_MS = 10_000;
  holdsDialogue(playerId: number): boolean {
    for (const talkers of this.dialogueLocks.values()) if (talkers.has(playerId)) return true;
    return false;
  }
  /** OT3-319: talking now, or let go of an NPC within RECENT_LOCK_MS (or forced into it). */
  talkingOrJustTalked(playerId: number, now = Date.now()): boolean {
    if (this.holdsDialogue(playerId)) return true;
    const tail = `#${playerId}`;
    for (const [k, r] of this.recentlyHeld) if (k.endsWith(tail) && now - r.at <= (r.ttl ?? Quests.RECENT_LOCK_MS)) return true;
    return false;
  }
  /** Finding 1431: everybody this player talks to, or let go of within RECENT_LOCK_MS. */
  talkingWith(playerId: number, now = Date.now()): string[] {
    const tail = `#${playerId}`;
    const out = [...this.dialogueLocks].filter(([, talkers]) => talkers.has(playerId)).map(([key]) => key);
    for (const [k, r] of this.recentlyHeld) if (k.endsWith(tail) && now - r.at <= (r.ttl ?? Quests.RECENT_LOCK_MS)) out.push(k.slice(0, -tail.length));
    return out;
  }
  /** Finding 1602: whose line it can be that this player reports now: everybody they talk to; nobody: the last one they let go of. */
  speakersOf(playerId: number, now = Date.now()): string[] {
    const held = [...this.dialogueLocks].filter(([, talkers]) => talkers.has(playerId)).map(([key]) => key);
    if (held.length > 0) return held;
    const tail = `#${playerId}`;
    const [last] = [...this.recentlyHeld].filter(([k, r]) => k.endsWith(tail) && now - r.at <= (r.ttl ?? Quests.RECENT_LOCK_MS)).sort((a, b) => b[1].at - a[1].at);
    return last ? [last[0].slice(0, -tail.length)] : [];
  }
  // Relays exclude the sender: it already applied the change locally, and clients seed
  // their diff caches from applied state (the §M6 echo guard).
  private relayAll(exceptId: number, name: string, body: JsLike): void {
    fanOut(body, (b) => { for (const p of this.ctx.roster.inWorld()) if (p.id !== exceptId) p.peer.sendEvent(name, b); });
  }

  // WHO A PEER WRITE BELONGS TO (OT3-19). The peer runs ONE MWScript state for the whole world,
  // so its journal/global/script writes used to land in every online human's doc. A peer event
  // may name the causing character (`charId`); that human alone is credited. Without one, the
  // fallback decides: the journal credits the humans who already have that quest (the peer is
  // advancing THEIR quest), globals and scripts credit nobody (the shared seed still keeps
  // them for the peer). Never everyone: one player's progress is not another's.
  private peerCredit(body: LTable, fallback: (h: Player) => boolean): Player[] {
    const humans = this.ctx.roster.humansInWorld().filter((q) => !q.bot);
    const named = str(body.get('charId'));
    if (named !== undefined) {
      const h = humans.find((q) => q.charId === named);
      if (!h) log('debug', 'quest.peer_credit_offline', { charId: named });
      return h ? [h] : [];
    }
    return humans.filter(fallback);
  }

  // The same predicate as worldstate.ts hears(): the holder anchors far cells while its own
  // avatar stands elsewhere, and an NPC's locals written in one of them must reach the
  // engine that runs that NPC's script (backlog 222).
  private relayCell(cellKey: string, exceptId: number, name: string, body: JsLike, skip?: (p: Player) => boolean): void {
    fanOut(body, (b) => {
      for (const p of this.ctx.roster.inWorld()) {
        if (p.id === exceptId) continue;
        if (skip?.(p) === true) { metrics.memberVarIsolation.inc({ result: 'own_not_overwritten' }); continue; }
        // (prod 2026-10-26) No script locals into a character still in creation: see memberVar.
        if (p.inChargen === true) continue;
        if (cellsVisible(p.cellKey, cellKey) || (p.system === true && this.ctx.holderOf?.(cellKey) === p.id)) p.peer.sendEvent(name, b);
      }
    });
  }

  handleEvent(player: Player, name: string, value: LValue | undefined): boolean {
    if (!QUEST_EVENTS.has(name)) return false;
    const body = tbl(value);
    if (!body) {
      this.drop(player, name, 'malformed body');
      return true;
    }
    if (!player.system) this.touchDialogue(player.id, Date.now());
    const asked = name === 'DialogueLock' ? this.talkNextDoor(player, body) : undefined;
    if (this.refusedAcrossPhase(player, name, body)) return true; // OT3-267
    if ((name === 'ObjectActivated' || name === 'ScriptActivate') && !player.system && this.ctx.ghostEngage) { // OT3-274: a pulse
      const r = parseObjRef(body);
      const ck = str(body.get('cellKey'), MAX_CELL_KEY);
      if (r && ck) this.ctx.ghostEngage(player, 'use', ck, r.key, this.ctx.variantRoute?.(player, ck, r.key));
    }
    if (CAUSED_QUEST_EVENTS.has(name)) this.stampCauser(player, name, body);
    switch (name) {
      case 'JournalEntry': this.journal(player, body); break;
      case 'JournalWritten': this.journal(player, body, true); break;
      case 'GlobalVarUpdate': this.globalVar(player, body); break;
      case 'MemberVarUpdate': this.memberVar(player, body); break;
      case 'FactionUpdate': this.faction(player, body); break;
      case 'CrimeUpdate': this.crime(player, body); break;
      case 'TopicsLearned': this.topics(player, body); break;
      case 'TopicLogGet': this.topicLogGet(player); break;
      case 'DialogueMenu': this.dialogueMenu(player, body); break;
      case 'FactionReactions': this.factionReactions(player, body); break;
      case 'DialogueLock': this.dialogueLock(player, body, asked); break;
      case 'GlobalScriptsUpdate': this.scripts(player, body); break;
      case 'GlobalScriptVars': this.scriptVars(player, body); break;
      case 'ItemScriptVars': this.itemScriptVars(player, body); break;
      case 'ObjectActivated': this.activated(player, body); break;
      case 'ScriptActivate': this.scriptActivate(player, body); break;
      case 'ScriptStart': this.scriptStart(player, body); break;
      case 'ScriptDefaultActivate': this.defaultActivate(player, body); break;
      case 'PeerScriptStart': this.peerScriptStart(player, body); break;
      case 'PeerMurder': this.peerMurder(player, body); break;
      case 'PeerResentment': this.peerResentment(player, body); break;
      case 'PeerKnockout': this.peerKnockout(player, body); break;
      case 'ScriptDisposition': this.scriptDisposition(player, body); break;
      case 'PeerScriptRuns': this.peerScriptRuns(player, body); break;
      case 'ActorFought': this.actorFought(player, body); break;
    }
    return true;
  }

  // A client activated an object that runs a local MWScript (quests.lua onActivate). Nothing
  // is relayed or stored: it stamps questTriggerAt, so it is reach-gated like every object edit -- you activate what you
  // can see.
  private activated(player: Player, body: LTable): void {
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    if (!ref || !cellKey) { this.drop(player, 'ObjectActivated', 'invalid shape'); return; }
    if (player.system === true) return;
    if (!cellsVisible(player.cellKey, cellKey)) { this.drop(player, 'ObjectActivated', 'activation from afar'); return; }
    player.questTriggerAt = Date.now();
    this.noteBorrowedUse(player, cellKey, ref, 'ObjectActivated'); // OT3-1063 finding 067
    if (!this.ctx.ownBody?.(player, cellKey, ref.key)) this.noteMemberTouch(player, cellKey, ref.key); // OT3-319; finding 2912: the one on the simulator is somebody else's
    // OT3-945: a shrine's (altar's, standing stone's) script casts its blessing on this client next:
    // the spells THIS content ref casts may land as the player's own active spells (blessings.ts).
    // Not the client's `rid`: the ref the table knows, in the named cell and in reach.
    const casts = ref.kind === 'ref' ? blessings.castsOf?.(cellKey, ref.key) : undefined;
    // Finding 192: the stats THIS content ref's script raises (the Bittercup), same rule.
    const raises = ref.kind === 'ref' ? statRaises.raisesOf?.(cellKey, ref.key) : undefined;
    const claimed = (casts !== undefined || raises !== undefined) && this.ctx.refClaim?.(player, 'ObjectActivated', cellKey, ref, 'touch') === undefined;
    const real = casts !== undefined && claimed;
    // OT3-322: a shrine's cast is a cure cause. OT3-949: the same ref's spells, never the `rid`.
    cureCheck.noteActivate(player, real ? casts : undefined);
    if (real) blessings.noteActivated(player, cellKey, ref.key);
    if (raises !== undefined && claimed) statRaises.noteActivated(player, cellKey, ref.key);
  }

  // OT3-95: a client activated an object whose local script is WORLD-class (scripts/mp/
  // scriptclasses.lua). That script runs only on the cell's holder, so the activation goes there
  // -- reach-gated exactly like ObjectActivated, and it stamps the same quest trace.
  private scriptActivate(player: Player, body: LTable): void {
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    if (!ref || !cellKey) { this.drop(player, 'ScriptActivate', 'invalid shape'); return; }
    if (player.system === true) return; // the peer runs these scripts itself
    if (!cellsVisible(player.cellKey, cellKey)) { this.drop(player, 'ScriptActivate', 'activation from afar'); return; }
    // OT3-566: a character in creation is never told a cell has a holder (it runs the opening's
    // scripts itself); the ref must be where the claim says; and a hand's pace.
    if (player.inChargen === true) { this.drop(player, 'ScriptActivate', 'in chargen'); return; }
    if (!this.withinRate(player, 'ScriptActivate')) return;
    const miss = this.ctx.refClaim?.(player, 'ScriptActivate', cellKey, ref, 'touch');
    if (miss !== undefined) { this.drop(player, 'ScriptActivate', miss === 'far' ? 'object out of reach' : 'object is not in the named cell'); return; }
    player.questTriggerAt = Date.now();
    this.noteBorrowedUse(player, cellKey, ref, 'ScriptActivate'); // OT3-1063 finding 067
    const holderId = this.ctx.holderOf?.(cellKey);
    const holder = holderId === undefined ? undefined : this.ctx.roster.get(holderId);
    if (!holder || holder.system !== true) {
      // Nobody (or a client) simulates the cell: no engine runs world scripts there. OT3-290:
      // the player activates it locally, as in single player (the script just does not run).
      this.drop(player, 'ScriptActivate', 'no peer holds the cell');
      player.peer.sendEvent('ScriptDefaultActivate', { ...objRefToJs(ref), cellKey });
      return;
    }
    holder.peer.sendEvent('ScriptActivate', { ...objRefToJs(ref), cellKey, by: player.id });
  }

  // (OT3-1479: the log line's field is `via`, not `event`: a field named event replaces the line's own event name, and s1344 never saw quest.use_not_own_world.)
  // OT3-1063 FINDING 067: AN OBJECT FROM THE ANCHOR'S WORLD WRITES NOTHING INTO A FOLLOWER'S
  // STORY. A party member co-present with the anchor sees the anchor's world (OT3-273), so they
  // can read the Note to Amaya the anchor's dialogue enabled, and its OnActivate (AmayaJournal:
  // `Journal A2_4_MiloGone 10`, no other check) runs on their own engine and writes the anchor's
  // story beat into their journal. Finding 066 kept such an actor's OnDeath from them; this is
  // the same rule for a use: a journal stage the follower's engine reports within
  // BORROWED_USE_MS of using an object their own world does not have is refused and their engine
  // put back to their character's stage (as for a bystander's kill stage, OT3-877). The use
  // itself (reading, opening, the default action) is untouched.
  static readonly BORROWED_USE_MS = 3000;
  private readonly borrowedUse = new WeakMap<Player, { cellKey: string; refKey: string; at: number }>();

  private noteBorrowedUse(player: Player, cellKey: string, ref: ObjRef, name: string): void {
    if (ref.kind !== 'ref' || !this.ctx.ownWorldAgrees || this.ctx.ownWorldAgrees(player, cellKey, ref.key)) {
      this.borrowedUse.delete(player);
      return;
    }
    this.borrowedUse.set(player, { cellKey, refKey: ref.key, at: Date.now() });
    log('info', 'quest.use_not_own_world', { from: player.name, via: name, cellKey, refKey: ref.key });
  }

  /** Finding 2272: a line of the refused quest was taken from somebody whose earlier one was refused: that was their first talk. */
  private heardAtLast(player: Player, questId: string): void {
    const waiting = this.ctx.players.getCached(player.charId)?.unheard;
    const now = waiting && this.speakersOf(player.id).filter((k) => waiting[k] === questId.toLowerCase());
    if (!now?.length) return;
    this.ctx.players.update(player.charId, (doc) => {
      const left = Object.entries(doc.unheard ?? {}).filter(([k]) => !now.includes(k));
      if (left.length > 0) doc.unheard = Object.fromEntries(left); else delete doc.unheard;
      doc.talkedTo = [...new Set([...(doc.talkedTo ?? []), ...now])]; // the page may have reported them before the line
    });
    player.peer.sendEvent('SelfTalkedTo', { list: now.map(parseRefKey).filter((r): r is ObjRef => r !== null).map(objRefToJs) }); // a TalkNotCounted from the login may still wait there
  }

  /** Finding 1602: whom `player` talks to, if that is somebody only the anchor's world has, whom this very quest switches on at a stage
   *  the player has not reached, and `idx` lies past it. Caius sends a player to Dagoth Gares (A2_2_6thHouse 5 enables him); a friend who
   *  came along began the quest at his 40, and Caius then had no line left for his first five orders. The first lines of a quest are
   *  each one's own: the friend takes the errand from whoever gives it. */
  private notYetSentTo(player: Player, questId: string, idx: number): string | undefined {
    if (!this.ctx.comesWith || !this.ctx.ownWorldAgrees) return undefined;
    const q = questId.toLowerCase(), mine = this.storedStage(player.charId, questId) ?? -1;
    const early = (refKey: string): boolean => {
      const comes = this.ctx.comesWith!(refKey);
      const at = (comes?.stages ?? []).filter((s) => s.slice(0, s.lastIndexOf(':')) === q).map((s) => Number(s.slice(s.lastIndexOf(':') + 1)));
      const first = Math.min(...at); // Infinity: another quest's doing
      return mine < first && idx > first && !this.ctx.ownWorldAgrees!(player, comes!.cellKey, refKey);
    };
    const all = this.speakersOf(player.id);
    return all.every(early) ? all[0] : undefined; // two at once: it may be the other one's line
  }

  /** The borrowed object `player` used within the window, if any. */
  private borrowedUseOf(player: Player, now = Date.now()): { cellKey: string; refKey: string } | undefined {
    const u = this.borrowedUse.get(player);
    if (u === undefined) return undefined;
    if (now - u.at > Quests.BORROWED_USE_MS) { this.borrowedUse.delete(player); return undefined; }
    return u;
  }

  // OT3-290: A WORLD SCRIPT'S DEFAULT ACTION IS THE ACTIVATING PLAYER'S. The peer ran the
  // object's script on a forwarded activation and it asked for the default action (Activate), or
  // did not take the activation at all. That action (a conversation, a loot window, a book, a
  // door) happens on the player's client, which runs the standard activation without forwarding
  // it again. Only a sim peer may say so, only for a player it names (`by`), and only toward
  // that player, who must still see the object's cell. Anything else is dropped.
  private defaultActivate(player: Player, body: LTable): void {
    if (this.notPeer(player)) { this.drop(player, 'ScriptDefaultActivate', 'not a peer'); return; }
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    if (!ref || !cellKey) { this.drop(player, 'ScriptDefaultActivate', 'invalid shape'); return; }
    const c = countedCauserOf(player, body, this.ctx.roster, 'ScriptDefaultActivate');
    const target = c.causerId === undefined ? undefined : this.ctx.roster.get(c.causerId);
    if (!target || !target.inWorld) { this.drop(player, 'ScriptDefaultActivate', `no player (${c.source})`); return; }
    if (!cellsVisible(target.cellKey, cellKey)) { this.drop(player, 'ScriptDefaultActivate', 'player out of reach'); return; }
    target.peer.sendEvent('ScriptDefaultActivate', { ...objRefToJs(ref), cellKey });
  }

  // OT3-292: ONDEATH REACHES THE CREDITED CHARACTERS ONLY. An NPC dies on the peer, which (with
  // the class table on) does not run its client-class script; every client that sees the puppet
  // die plays the death, but a client-class script there reads OnDeath only with this grant
  // (mwscript OpOnDeath, mp.grantOnDeath). `credited` is the witnesses the death belongs to
  // (killeffects deathOwners: the fighters -- killer, assists, a summon's owner -- and the party
  // sharing the kill; every witness when no human fought it); `bystanders` saw it and get
  // nothing (named in the log). actorDeath runs once per death.
  sendOnDeath(cellKey: string, ref: Record<string, JsLike>, credited: number[], bystanders: string[] = []): void {
    if (!this.ctx.scriptClasses?.()) return;
    const to: string[] = [];
    for (const id of new Set(credited)) {
      const p = this.ctx.roster.get(id);
      if (!p || p.system || p.bot || !p.inWorld) continue;
      p.peer.sendEvent('ActorOnDeath', { ...ref, cellKey });
      to.push(p.name);
    }
    // One line per death (s214 reads it): who was granted OnDeath, or that nobody was.
    log('info', 'quest.ondeath_grant', { cellKey, credited: credited.length, to, ...(bystanders.length ? { bystanders } : {}) });
  }

  // OT3-451: ONMURDER IS THE MURDERER'S. An avatar murdered an NPC on the peer, the only engine
  // whose copy of the victim gets the murdered flag (reportCrime). The victim's local script is
  // client-class for every vanilla OnMurder reader (Athyn Sarethi, the Redoran councillors), so
  // the murderer's client -- and nobody else's -- is granted OnMurder on its copy (mwscript
  // OpOnMurder, mp.grantOnMurder). Peer only; the causer is the peer's `by`.
  private peerMurder(player: Player, body: LTable): void {
    if (this.notPeer(player)) { this.drop(player, 'PeerMurder', 'not a peer'); return; }
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    if (!ref || !cellKey) { this.drop(player, 'PeerMurder', 'invalid shape'); return; }
    const c = countedCauserOf(player, body, this.ctx.roster, 'PeerMurder');
    const target = c.causerId === undefined ? undefined : this.ctx.roster.get(c.causerId);
    if (!target || !target.inWorld) {
      log('warn', 'quest.onmurder_unattributed', { cellKey, ref: ref.key, source: c.source });
      return;
    }
    target.peer.sendEvent('ActorOnMurder', { ...objRefToJs(ref), cellKey });
    log('info', 'quest.onmurder_grant', { cellKey, ref: ref.key, to: target.name });
  }

  // Finding 2660: SOMEBODY STRUCK THINKS LESS OF THE ATTACKER, FOR GOOD (reportCrime's fDispAttacking, 10 in the
  // retail game, fine paid or not). The blow is judged on the peer, which kept the change to itself: the attacker's
  // dialogue, prices and persuasion, and every later simulator, knew nothing of it. It is the character's own, like a
  // persuasion: kept, told to their page and to the holder.
  private peerResentment(player: Player, body: LTable): void {
    if (this.notPeer(player)) { this.drop(player, 'PeerResentment', 'not a peer'); return; }
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    const change = finite(body.get('change'));
    if (!ref || ref.kind !== 'ref' || !cellKey || change === undefined || change >= 0 || change < -100) {
      this.drop(player, 'PeerResentment', 'invalid shape');
      return;
    }
    const c = countedCauserOf(player, body, this.ctx.roster, 'PeerResentment');
    const target = c.causerId === undefined ? undefined : this.ctx.roster.get(c.causerId);
    if (!target || !target.inWorld) return;
    const had = this.ctx.players.getCached(target.charId)?.dispositions?.[ref.key];
    const m = Math.max(-100, Math.min(100, Math.round((had ? had.m ?? this.modOf(ref.key, had.d) ?? 0 : 0) + change)));
    const d = Math.max(0, Math.min(100, Math.round((this.sharedDispositionOf?.(ref.key) ?? 50) + m)));
    log('info', 'actor.resentment', { of: target.name, cellKey, key: ref.key, change, mod: m });
    this.notePersonalDisposition(target, ref, cellKey, d, m);
    this.tellOwnDisposition(target, ref, cellKey, { d, m }, true);
  }

  // OT3-451 (mwscript #13, measured by the OT3-440 soak): WHICH SCRIPTS THE PEER RUNS FOR
  // NOBODY. The sim peer counts every script run with no causer (mwmp noteScriptRun: a local
  // script nobody activated or hit, a global nobody started) and reports the counts per id
  // every few seconds. Filed under census peer_script_ran by script and by the scanner's class
  // (why: world | client | unreferenced | ambient | both | unclassified). A script the scanner
  // calls unreferenced -- nothing it can see runs it, so it is "both" -- that runs anyway is the
  // evidence #13 waits for: census unreferenced_ran by script, and one warn line per id.
  private unreferencedSeen = new Set<string>();
  private peerScriptRuns(player: Player, body: LTable): void {
    if (this.notPeer(player)) { this.drop(player, 'PeerScriptRuns', 'not a peer'); return; }
    const runs = body.get('runs');
    if (!(runs instanceof Map) || runs.size > MAX_SCRIPT_RUN_IDS) { this.drop(player, 'PeerScriptRuns', 'invalid shape'); return; }
    for (const [k, v] of runs) {
      const id = typeof k === 'string' && CENSUS_SCRIPT_ID.test(k) ? k.toLowerCase() : undefined;
      const n = finite(v);
      if (!id || n === undefined || !Number.isInteger(n) || n < 1 || n > 1e9) continue;
      const cls = this.ctx.scriptCensusClass?.(id) ?? 'unclassified';
      census('peer_script_ran', { script: id, why: cls }, n);
      if (cls !== 'unreferenced') continue;
      census('unreferenced_ran', { script: id }, n);
      if (this.unreferencedSeen.size < MAX_SCRIPTS && !this.unreferencedSeen.has(id)) {
        this.unreferencedSeen.add(id);
        log('warn', 'quest.unreferenced_ran', { script: id, runs: n });
      }
    }
  }

  // OT3-715: A FORCED GREETING FROM A FOUGHT ACTOR IS ITS FIGHTERS' (core/greetowners.ts). The
  // peer names who landed a blow on a scripted actor it simulates (actors.lua noteHitBy, once a
  // minute per player and actor; a fork's variant as its original plus `vphase`); a relayed
  // spell hit counts too (server.ts combat actorHit -> noteFought). Every human who sees the cell,
  // in the actor's phase, is told whether they are among its fighters (ForcedGreeting {mine}):
  // a client that is not blocks the actor's ForceGreeting (mwscript OpForceGreeting), so a
  // bystander's copy of dandrasScript cannot open Dandras's deathbed greeting and its journal.
  readonly greetOwners = new GreetOwners();
  /** Finding 887: a character's own local of `refKey` has been filed. */
  onOwnLocal?: (player: Player, cellKey: string, refKey: string, vars: Record<string, number>) => void;
  /** OT3-900: told after every fighter is noted (server.ts: core/deathweakens.ts weakens the shared
   *  Dagoth Ur to the fight's fighters' ash vampire kills). */
  onFought?: (cellKey: string, ref: ObjRef, vphase: string | undefined, fighter: Player, script: string | undefined) => void;
  private actorFought(player: Player, body: LTable, now = Date.now()): void {
    if (this.notPeer(player)) { this.drop(player, 'ActorFought', 'not a peer'); return; }
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    if (!ref || !cellKey) { this.drop(player, 'ActorFought', 'invalid shape'); return; }
    const c = countedCauserOf(player, body, this.ctx.roster, 'ActorFought');
    const fighter = c.causerId === undefined ? undefined : this.ctx.roster.get(c.causerId);
    if (!fighter || !fighter.charId) return; // a player gone, a bot, the peer's own dummy: nobody's
    // Finding 2921: the first blow's word may come when the copy is made already, and then it names none.
    this.noteFought(fighter, cellKey, ref, str(body.get('vphase'), 64) ?? this.ctx.variantRoute?.(fighter, cellKey, ref.key) ?? undefined, now, str(body.get('script'), 64));
  }

  /** OT3-715: `fighter` landed a blow on actor `ref` in `cellKey` (the peer's report, a relayed spell). */
  noteFought(fighter: Player, cellKey: string, ref: ObjRef, vphase?: string, now = Date.now(), script?: string): void {
    if (fighter.system === true || fighter.bot === true || !fighter.charId) return;
    const { row, changed } = this.greetOwners.note(cellKey, ref, vphase, fighter.charId, now);
    // OT3-803: the phase the fight is in (the first fighter's key; later fighters share the row).
    if (row.phaseKey === undefined) { const k = this.ctx.viewerPhaseKey?.(fighter, cellKey); if (k !== undefined) { row.phaseKey = k; this.greetOwners.save(cellKey, now); } }
    this.onFought?.(cellKey, ref, vphase, fighter, script); // OT3-900
    if (!changed) return;
    log('info', 'quest.forced_greeting_owners', { cellKey, ref: ref.key, ...(vphase !== undefined ? { vphase } : {}),
      owners: row.owners.size, by: fighter.name });
    for (const p of this.ctx.roster.inWorld()) {
      if (p.system === true || !cellsVisible(p.cellKey, cellKey)) continue;
      if ((this.ctx.variantRoute?.(p, cellKey, ref.key) ?? undefined) !== row.vphase) continue;
      if (!this.seesFight(p, row)) continue;
      this.sendForcedGreeting(p, row);
    }
  }

  /** Finding 2921: A BLOW THAT MADE A COPY IS NO FIGHT WITH THE ONE EVERYBODY SEES. The peer tells the first blow at the shared
   *  body; the copy is made of it a moment later (phase/fork.ts) and the shared one stands there untouched. The row stayed with it for six
   *  hours: every other player's page took itself for a bystander of a fight and held the NPC's script and greeting back (Lette, cured by
   *  the friend beside whom she had been killed, never wrote TT_CuringTouch 50). It goes with the fight: the fighters who see that
   *  copy now own the copy's row, and whoever sees the shared one is told that it is theirs again. */
  fightGoesToCopy(fighter: Player, cellKey: string, refKey: string): void {
    const copyOf = (p: Player) => this.ctx.variantRoute?.(p, cellKey, refKey) ?? undefined, to = copyOf(fighter);
    if (to === undefined || !fighter.charId) return;
    const theirs = new Set([fighter.charId]);
    for (const p of this.ctx.roster.inWorld()) if (p.charId && copyOf(p) === to) theirs.add(p.charId);
    if (this.greetOwners.toCopy(cellKey, refKey, to, theirs)) this.settleGreetings();
  }

  /** OT3-715 (s718 on a8e57a07): is `p` a viewer of this fight? A's Almalexia is an `enabled`-fact
   *  ref in A's phase (fork.ts refuses to fork it), so the peer's report names no vphase, and B,
   *  whose world does not hold her, was told {mine:false}: B's own Sotha_Alma was held as a
   *  bystander's for 6 h. Not a viewer: a player whose world (phase) does not hold the actor (the
   *  peer tags it to the fighter's phase only). A shared copy (Dandras) stands for everyone, so
   *  its bystanders are still told: unchanged. A fork's variant is matched by vphase above. */
  private seesFight(p: Player, row: { cellKey: string; ref: ObjRef; vphase?: string; phaseKey?: string; owners: Map<string, number> }): boolean {
    if (row.vphase !== undefined || GreetOwners.mine(row, p.charId)) return true;
    if (this.ctx.refPresentFor?.(p, row.cellKey, row.ref.key) === false) return false;
    // OT3-803 (s718 on 31b30b2e): a copy no base holds (A's quest-enabled Almalexia) is the fight of
    // the phase it was fought in. B, whose own quest later enabled her too (B's phase now holds her),
    // was told {mine:false} by the 6 h record and held. A non-fighter in another phase is no bystander.
    if (row.phaseKey !== undefined && this.ctx.refInBase?.(row.cellKey, row.ref.key) === false
      && this.ctx.viewerPhaseKey?.(p, row.cellKey) !== row.phaseKey) return false;
    return true;
  }

  /** OT3-815 (s716): the fight with actor `refKey` in `cellKey` is over (its shared death was forgotten:
   *  it stands again for everyone). The record is dropped, and every human who sees the cell and was
   *  routed to a fought row's copy is told the greeting is theirs again ({mine:true}): a client
   *  block (puppets.cpp blockForcedGreeting) never expires on its own, so a bystander of the old
   *  fight would otherwise be refused the actor's next forced greeting until they relogged. */
  fightOver(cellKey: string, refKey: string): number {
    const rows = this.greetOwners.rowsOf(cellKey, refKey);
    if (rows.length === 0) return 0;
    this.greetOwners.forget(cellKey, refKey);
    for (const row of rows) {
      for (const p of this.ctx.roster.inWorld()) {
        if (p.system === true || !cellsVisible(p.cellKey, cellKey)) continue;
        if ((this.ctx.variantRoute?.(p, cellKey, refKey) ?? undefined) !== row.vphase) continue;
        this.tellGreeting(p, row, true);
      }
    }
    log('info', 'quest.forced_greeting_over', { cellKey, ref: refKey, rows: rows.length });
    return rows.length;
  }

  /** OT3-715: a player now sees `cellKey` (its cell state was just sent): the fought actors there. */
  replayForcedGreetings(player: Player, cellKey: string, now = Date.now()): void {
    if (player.system === true) return;
    for (const row of this.greetOwners.rowsIn(cellKey, now)) {
      if ((this.ctx.variantRoute?.(player, cellKey, row.ref.key) ?? undefined) !== row.vphase) continue;
      if (!this.seesFight(player, row)) continue; // OT3-715 (s718)
      this.sendForcedGreeting(player, row);
    }
  }

  private sendForcedGreeting(p: Player, row: { cellKey: string; ref: ObjRef; vphase?: string; owners: Map<string, number> }): void {
    this.tellGreeting(p, row, GreetOwners.mine(row, p.charId));
  }
  /** playerId -> the actors whose greeting they were told is not theirs, and not since that it is. */
  private readonly greetHeld = new Map<number, Map<string, { cellKey: string; ref: ObjRef }>>();
  tellGreeting(p: Player, at: { cellKey: string; ref: ObjRef }, mine: boolean): void {
    mine = this.ctx.sentGreeting?.(p.charId, at.ref.key) ?? mine; // finding 2120: sent to somebody, and no blow makes his word another's
    const held = this.greetHeld.get(p.id);
    if (!mine) { if (held) held.set(at.ref.key, { cellKey: at.cellKey, ref: at.ref }); else this.greetHeld.set(p.id, new Map([[at.ref.key, { cellKey: at.cellKey, ref: at.ref }]])); }
    else if (held?.delete(at.ref.key) && held.size === 0) this.greetHeld.delete(p.id);
    // Without the copy's key: a player's game has the one NPC, and looked for a copy and did nothing (finding 775).
    p.peer.sendEvent('ForcedGreeting', { ...objRefToJs(at.ref), cellKey: at.cellKey, mine });
  }
  /** Finding 1552: the actor dies now, and the death counts for `p`, who struck no blow: its script runs for them too. */
  deathIsTheirs(p: Player, cellKey: string, refKey: string): void {
    for (const row of this.greetOwners.rowsOf(cellKey, refKey)) {
      if (!this.greetsNot(p, row)) continue;
      this.tellGreeting(p, this.greetOwners.note(cellKey, row.ref, row.vphase, p.charId).row, true);
    }
  }
  private greetsNot(p: Player, row: FoughtRow): boolean {
    return !GreetOwners.mine(row, p.charId) && (this.ctx.variantRoute?.(p, row.cellKey, row.ref.key) ?? undefined) === row.vphase && this.seesFight(p, row);
  }
  /** Finding 775: `p` sees another world now (they joined or left a party): the fights of it are told, and whoever they
   *  were held from greets them again when the one that stands there now is not the one others fought. A hold never
   *  ends by itself on the client, and with it the NPC's own script stands still. */
  worldChanged(p: Player): void {
    if (p.system === true || p.inWorld !== true) return;
    this.freeGreetings(p);
    for (const row of this.greetOwners.all()) {
      if (cellsVisible(p.cellKey, row.cellKey) && !this.greetHeld.get(p.id)?.has(row.ref.key) && this.greetsNot(p, row)) this.tellGreeting(p, row, false);
    }
  }
  /** Finding 775, every sim-peer pass: also when the fight they watched has ended without a death. */
  settleGreetings(): void {
    for (const id of [...this.greetHeld.keys()]) {
      const p = this.ctx.roster.get(id);
      if (p) this.freeGreetings(p); else this.greetHeld.delete(id);
    }
  }
  private freeGreetings(p: Player): void {
    for (const at of [...(this.greetHeld.get(p.id)?.values() ?? [])]) {
      if (this.ctx.deadFor?.(p, at.cellKey, at.ref.key) === true) continue; // nobody to greet them; their next one is told
      if (this.greetOwners.rowsOf(at.cellKey, at.ref.key).some((row) => this.greetsNot(p, row))) continue;
      this.tellGreeting(p, at, true);
    }
  }

  // OT3-451: ONKNOCKOUT IS THE FIGHTERS'. An actor the peer simulates was knocked out; every
  // client's puppet goes down with it (the fatigue is mirrored), so a client-class script's
  // OnKnockout (the Redoran duels: Garding, Giras Indaram, Ondres Nerano, Denegor) reads only
  // this grant (mwscript OpOnKnockout, mp.grantOnKnockout). Its owners are a death's
  // (killeffects deathOwners): the peer's `hitters`, the fights the server saw, the party
  // sharing them -- every witness when no human fought it. A watcher at the same duel stage is
  // a bystander and gets nothing. Witnesses: humans who see the cell, in the actor's phase (a
  // fork's knockout names its `vphase`). The same knockout reported twice (a second peer's
  // copy) within KNOCKOUT_DEDUP_MS grants once.
  private static readonly KNOCKOUT_DEDUP_MS = 3_000;
  private knockedAt = new Map<string, number>();
  private peerKnockout(player: Player, body: LTable, now = Date.now()): void {
    if (this.notPeer(player)) { this.drop(player, 'PeerKnockout', 'not a peer'); return; }
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    if (!ref || !cellKey) { this.drop(player, 'PeerKnockout', 'invalid shape'); return; }
    if (!this.ctx.scriptClasses?.()) return; // classes off: every client runs the script anyway
    const vphase = str(body.get('vphase'), 64);
    const dedupKey = `${ref.key}|${vphase ?? ''}`;
    const last = this.knockedAt.get(dedupKey);
    if (last !== undefined && now - last < Quests.KNOCKOUT_DEDUP_MS) return;
    if (this.knockedAt.size >= 1024) this.knockedAt.clear();
    this.knockedAt.set(dedupKey, now);
    const hitters: number[] = [];
    const hv = body.get('hitters');
    if (hv instanceof Map) {
      for (const x of hv.values()) {
        if (hitters.length >= 1024) break; // a whole world, as at a death (findings 513, 1876)
        if (typeof x === 'number' && Number.isInteger(x) && x > 0 && !hitters.includes(x)) hitters.push(x);
      }
    }
    for (const id of this.ctx.recentHitters?.(ref.key, vphase) ?? []) if (!hitters.includes(id)) hitters.push(id); // finding 860
    const witnesses: Player[] = [];
    for (const p of this.ctx.roster.inWorld()) {
      if (p.system === true || p.bot || !cellsVisible(p.cellKey, cellKey)) continue;
      if ((this.ctx.variantRoute?.(p, cellKey, ref.key) ?? undefined) !== vphase) continue;
      witnesses.push(p);
    }
    const recordId = (str(body.get('recordId'), 64) ?? '').toLowerCase();
    const kill = { recordId, cellKey, refKey: ref.key, all: true as const, ...(hitters.length ? { hitters } : {}) };
    const { owners, bystanders } = this.ctx.killEffects
      ? this.ctx.killEffects.deathOwners(kill, witnesses, now)
      : { owners: witnesses.filter((p) => hitters.length === 0 || hitters.includes(p.id)), bystanders: witnesses.filter((p) => hitters.length > 0 && !hitters.includes(p.id)) };
    const to: string[] = [];
    for (const p of owners) {
      p.peer.sendEvent('ActorOnKnockout', { ...objRefToJs(ref), cellKey });
      to.push(p.name);
    }
    log('info', 'quest.onknockout_grant', { cellKey, ref: ref.key, recordId, to, ...(bystanders.length ? { bystanders: bystanders.map((p) => p.name) } : {}) });
  }

  // OT3-451: A SCRIPT'S DISPOSITION CHANGE IS THE CHARACTER'S. A client-class script on this
  // player's client set or modded an NPC's disposition outside any conversation (vivecArenaScript,
  // the Follow scripts, the vampire clans...). Disposition is personal (OT3-278 modifier over the
  // shared base): the client sends its new modifier and it is stored like a persuasion's, replayed
  // on entering the cell and told to the holder. Not a dialogue: no lock is needed, so it is held
  // to what a script can plausibly do -- a content NPC in a cell the player sees, the modifier in
  // -100..100, at most SCRIPT_DISP_PER_MIN per character per minute (the rest dropped, logged).
  private static readonly SCRIPT_DISP_PER_MIN = 20;
  private scriptDispAt = new Map<number, number[]>();
  private scriptDisposition(player: Player, body: LTable, now = Date.now()): void {
    if (player.system === true) { this.drop(player, 'ScriptDisposition', 'not a client'); return; }
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    const mod = finite(body.get('mod'));
    if (!ref || ref.kind !== 'ref' || !cellKey || mod === undefined) { this.drop(player, 'ScriptDisposition', 'invalid shape'); return; }
    // Finding 730: or somebody absent whom the conversation is about (Fargoth's good word with Arrille).
    if (!cellsVisible(player.cellKey, cellKey) && !this.talkingOrJustTalked(player.id, now)) { this.drop(player, 'ScriptDisposition', 'from afar'); return; }
    const recent = (this.scriptDispAt.get(player.id) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= Quests.SCRIPT_DISP_PER_MIN) {
      this.scriptDispAt.set(player.id, recent);
      this.drop(player, 'ScriptDisposition', 'rate');
      return;
    }
    recent.push(now);
    this.scriptDispAt.set(player.id, recent);
    if (this.scriptDispAt.size > 4096) this.scriptDispAt.clear();
    // `add`: the client has not met this NPC yet this session and does not know what we hold.
    const add = finite(body.get('add'));
    const had = add === undefined ? undefined : this.ctx.players.getCached(player.charId)?.dispositions?.[ref.key];
    const before = had && (had.m ?? this.modOf(ref.key, had.d));
    const m = Math.max(-100, Math.min(100, Math.round(add !== undefined && before !== undefined ? before + add : mod)));
    const base = this.sharedDispositionOf?.(ref.key);
    const d = Math.max(0, Math.min(100, Math.round((base ?? 50) + m)));
    const script = str(body.get('script'), 64);
    log('info', 'actor.script_disposition', { from: player.name, cellKey, key: ref.key, mod: m, ...(script ? { script } : {}) });
    this.notePersonalDisposition(player, ref, cellKey, d, m);
  }

  // OT3-292: a world script on the peer started a CLIENT-class global script (Main-like quest
  // drivers, the Great House councillor topics, the Dark Brotherhood attacks). Only the
  // causing player's client runs it. No causer: logged, counted and started on no one.
  private peerScriptStart(player: Player, body: LTable): void {
    if (this.notPeer(player)) { this.drop(player, 'PeerScriptStart', 'not a peer'); return; }
    const script = str(body.get('script'), 64);
    if (!script || !SCRIPT_ID.test(script)) { this.drop(player, 'PeerScriptStart', 'invalid shape'); return; }
    const c = countedCauserOf(player, body, this.ctx.roster, 'PeerScriptStart');
    const target = c.causerId === undefined ? undefined : this.ctx.roster.get(c.causerId);
    if (!target || !target.inWorld) {
      log('warn', 'quest.peer_script_start_unattributed', { script, source: c.source });
      return;
    }
    // `x->StartScript`: x travels (a content ref and its cell) when the causer can see that cell;
    // otherwise the script starts untargeted, as it would have before.
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    const on = ref && cellKey && cellsVisible(target.cellKey, cellKey) ? ref : undefined;
    log('info', 'quest.peer_script_start', { script, to: target.name, ...(on ? { on: on.key } : {}) });
    target.peer.sendEvent('ClientScriptStart', { script: script.toLowerCase(), ...(on ? { ...objRefToJs(on), cellKey: cellKey! } : {}) });
  }

  // OT3-95: a client's StartScript of a WORLD-class global script. Only a peer runs those, so it
  // goes to the peer for the player's cell. Starting a script already running is a no-op there.
  private scriptStart(player: Player, body: LTable): void {
    const script = str(body.get('script'), 64);
    if (!script || !SCRIPT_ID.test(script)) { this.drop(player, 'ScriptStart', 'invalid shape'); return; }
    if (player.system === true) return;
    // OT3-564: ONLY A WORLD-CLASS SCRIPT, NEVER A NEW GAME'S. The engine notes a StartScript only
    // for a script its class table calls world-class (no table: it runs every script itself and
    // sends none), so anything else is forged -- and the peer's startGlobalScript runs any SCPT it
    // has: Startup, MarkTRStartScript or a quest driver, re-run on the shared simulator.
    const lowerId = script.toLowerCase();
    if (isWorldSetupScript(lowerId) || !this.worldScripts().has(lowerId)) {
      this.drop(player, 'ScriptStart', 'not a world-class script');
      return;
    }
    const peer = this.ctx.peerFor?.(player.cellKey) ?? this.ctx.worldPeer?.();
    if (!peer) { this.drop(player, 'ScriptStart', 'no peer'); return; }
    player.questTriggerAt = Date.now();
    log('info', 'quest.script_start', { from: player.name, script });
    // OT3-283: the peer runs the script as this player's (its notes and writes carry `by`), and
    // the GlobalScriptsUpdate that reports it running is credited to this character.
    const id = script.toLowerCase();
    if (this.startedBy.size >= MAX_SCRIPTS) this.startedBy.delete(this.startedBy.keys().next().value as string);
    this.startedBy.set(id, { charId: player.charId, at: Date.now() });
    peer.peer.sendEvent('ScriptStart', { script: id, by: player.id });
  }

  // ---------------------------------------------------------------- global scripts

  // RUNNING GLOBAL SCRIPTS ARE CAMPAIGN STATE (backlog 219). Sleepers, VampireCheck and
  // MoveMehra are started once by a script and expected to run for the rest of the game; the
  // engine here starts every session with nothing running, so a relog silently ended them.
  // A diff, not a list: two engines (the host and the peer) each report what they run, and
  // a full list from one would erase what the other started. Stopped is honoured too --
  // scripts end themselves (StopScript) and a stale entry would restart them every join.
  private scripts(player: Player, body: LTable): void {
    const ids = (v: LValue | undefined): string[] | undefined => {
      if (v === undefined) return [];
      if (!(v instanceof Map) || v.size > MAX_SCRIPTS) return undefined;
      const out: string[] = [];
      for (const [, id] of v) {
        const s = str(id);
        if (!s) return undefined;
        out.push(s.toLowerCase());
      }
      return out;
    };
    const started = ids(body.get('started')), stopped = ids(body.get('stopped')), targets = body.get('targets');
    if (!started || !stopped || (started.length === 0 && stopped.length === 0)) {
      this.drop(player, 'GlobalScriptsUpdate', 'invalid shape');
      return;
    }
    const apply = (list: string[] | undefined): string[] => {
      const set = new Set(list ?? []);
      for (const s of stopped) set.delete(s);
      for (const s of started) set.add(s);
      return [...set].slice(0, MAX_SCRIPTS);
    };
    // STANDALONE (1.7.1): like its globals, the peer's scripts persist to every human, and the
    // union is kept on the shared state the peer is seeded from (its own doc is throwaway).
    // OT3-116: the shared list is the PEER'S OWN report only, pruned the moment it stops a script.
    // A human's scripts live on their character and are not added to it: the union used to take
    // every script any player ever started and start all of them on every client at join.
    if (player.system === true) {
      const shared = this.ctx.cells.worldShared();
      shared.scripts = apply(shared.scripts);
      this.ctx.cells.saveShared();
      for (const h of this.peerCredit(body, () => false)) {
        this.ctx.players.update(h.charId, (doc) => { doc.scripts = apply(doc.scripts); });
      }
      return;
    }
    // OT3-564: a human's list is replayed to the peer (sendScriptsSync), so a new game's setup
    // script never lands on the character, nor an id no script could have.
    {
      const keep = started.filter((s) => CENSUS_SCRIPT_ID.test(s) && !isWorldSetupScript(s));
      if (keep.length !== started.length) {
        log('info', 'quest.scripts_refused', { from: player.name, scripts: started.filter((s) => !keep.includes(s)).slice(0, 16) });
        started.length = 0;
        started.push(...keep);
      }
    }
    // OT3-285: a world-class script is the peer's. A client's StartScript of one still lists it
    // as running there (the engine adds it, then skips it), so it must not land on the character
    // and be started on the client again at every join. Stopped ids still apply (that cleans up).
    const world = this.worldScripts();
    if (world.size > 0) {
      const refused = started.filter((s) => world.has(s));
      if (refused.length > 0) {
        log('info', 'quest.world_scripts_refused', { from: player.name, scripts: refused.slice(0, 16) });
        const keep = started.filter((s) => !world.has(s));
        started.length = 0;
        started.push(...keep);
      }
    }
    if (stopped.length > 0) { // finding 131 (OT3-1595)
      const at = (player.scriptsStoppedAt ??= new Map());
      const now = Date.now();
      for (const [k, t] of at) if (now - t > SCRIPT_STOP_GRACE_MS) at.delete(k);
      for (const s of stopped.slice(0, 64)) at.set(s, now);
    }
    this.ctx.players.update(player.charId, (doc) => {
      doc.scripts = apply(doc.scripts);
      // OT3-278: a stopped script's locals go with it (a fresh StartScript starts fresh).
      if (doc.scriptVars) for (const s of stopped) delete doc.scriptVars[s];
      // Finding 469: the NPC it was started on. A report without one keeps what is known.
      if (doc.scriptTargets) for (const s of stopped) delete doc.scriptTargets[s];
      if (targets instanceof Map) {
        for (const [k, v] of targets) {
          const id = typeof k === 'string' ? k.toLowerCase() : '', on = str(v)?.toLowerCase();
          if (on && SCRIPT_TARGET_ID.test(on) && started.includes(id) && doc.scripts.includes(id)) (doc.scriptTargets ??= {})[id] = on;
        }
      }
    });
    if (started.length > 0) this.ctx.scriptsStarted?.(player, [...started]);
  }

  // OT3-278: C->S GlobalScriptVars {id, vars={name=value}}: the locals of one of this character's
  // running global scripts (only the vars that changed; the client diffs). Stored on the doc and
  // handed back with GlobalScriptsSync, so a relog or a restart resumes a quest controller (the
  // sleepers' stage, a stronghold's build day, a writ counter) instead of starting it over. The
  // peer's are not kept: its scripts serve whoever is online and restart with the world.
  private scriptVars(player: Player, body: LTable): void {
    if (player.system === true || player.bot === true || !player.charId) return;
    const id = str(body.get('id'))?.toLowerCase();
    const vars = body.get('vars');
    if (!id || !SCRIPT_ID.test(id) || !(vars instanceof Map)) {
      this.drop(player, 'GlobalScriptVars', 'invalid shape');
      return;
    }
    const doc = this.ctx.players.getCached(player.charId);
    if (!(doc?.scripts ?? []).includes(id)) return; // not one of theirs (yet): its update comes first
    const clean: Record<string, number> = {};
    for (const [k, v] of vars) {
      if (typeof k !== 'string' || !SCRIPT_VAR.test(k) || typeof v !== 'number' || !Number.isFinite(v)) continue;
      clean[k.toLowerCase()] = v;
    }
    if (Object.keys(clean).length === 0) return;
    this.ctx.players.update(player.charId, (d) => {
      const all = (d.scriptVars ??= {});
      if (!all[id] && Object.keys(all).length >= MAX_SCRIPT_VAR_SCRIPTS) {
        log('warn', 'quest.script_vars_full', { from: player.name, script: id, cap: MAX_SCRIPT_VAR_SCRIPTS });
        return;
      }
      const mine = (all[id] ??= {});
      for (const [k, v] of Object.entries(clean)) {
        if (!(k in mine) && Object.keys(mine).length >= MAX_SCRIPT_VARS) continue;
        mine[k] = v;
      }
    });
  }

  // OT3-1982 (finding 594): C->S ItemScriptVars {id, vars={name=value}}: all the locals of the script
  // on one carried item (whole, not a diff); empty = the item left the pack. A save game holds them
  // and nothing else did: a relog under the Ring of Hircine put its `usering` back to 0, and only the
  // ring's own script ends the wolf's form. Handed back with GlobalScriptsSync.
  private itemScriptVars(player: Player, body: LTable): void {
    if (player.system === true || player.bot === true || !player.charId) return;
    const id = str(body.get('id'))?.toLowerCase();
    const vars = body.get('vars');
    if (!id || id.length > 64 || id === '__proto__' || !(vars instanceof Map)) {
      this.drop(player, 'ItemScriptVars', 'invalid shape');
      return;
    }
    const clean: Record<string, number> = {};
    for (const [k, v] of vars) {
      if (typeof k !== 'string' || !SCRIPT_VAR.test(k) || typeof v !== 'number' || !Number.isFinite(v)) continue;
      if (Object.keys(clean).length >= MAX_SCRIPT_VARS) break;
      clean[k.toLowerCase()] = v;
    }
    const gone = Object.keys(clean).length === 0;
    if (gone && !this.ctx.players.getCached(player.charId)?.itemVars?.[id]) return;
    this.ctx.players.update(player.charId, (d) => {
      const all = (d.itemVars ??= {});
      if (gone) { delete all[id]; return; }
      if (!Object.hasOwn(all, id) && Object.keys(all).length >= MAX_ITEM_VAR_ITEMS) {
        // Full: what is no longer carried makes room.
        const carried = carriedIds(d);
        for (const k of Object.keys(all)) if (!carried.has(k)) delete all[k];
        if (Object.keys(all).length >= MAX_ITEM_VAR_ITEMS) return;
      }
      all[id] = clean;
    });
  }

  // OT3-285: the table's world ids (empty when no table is shipped). Rebuilt only when the table changes.
  private worldScriptsOf?: { table: ScriptClassLists; set: Set<string> };
  private worldScripts(): ReadonlySet<string> {
    const table = this.ctx.scriptClasses?.();
    if (!table) return new Set();
    if (this.worldScriptsOf?.table !== table) this.worldScriptsOf = { table, set: new Set(table.world) };
    return this.worldScriptsOf.set;
  }

  // OT3-282: WHERE EACH SCRIPT RUNS. Sent first at join to every engine, humans and peers alike
  // (the table is game data and is never baked into the browser build). Chunked: the client
  // collects parts 1..parts and applies the whole table once, on the last.
  sendScriptClasses(player: Player): void {
    const table = this.ctx.scriptClasses?.() ?? (player.system === true ? this.ctx.peerScriptClasses?.() : undefined);
    if (!table) {
      // OT3-153: no table for this engine, so it runs every script and cannot tell its own; name
      // the ones whose locals it files outside a conversation (a publican's rental).
      const own = player.system === true ? undefined : this.ctx.ownLocalScripts?.();
      if (own && own.length > 0) player.peer.sendEvent('OwnScripts', { ids: own.slice(0, SCRIPT_CLASSES_PER_FRAME) });
      return;
    }
    for (const body of this.classFrames(table, player.system === true)) player.peer.sendEvent('ScriptClasses', body);
  }

  /** Finding 1031: the parts of one class table, the same for every player: made and encoded once, not at each join. The sim
   *  peer's are its own (finding 1570), also when both are made of the same table. */
  private classFramesOf = { player: new WeakMap<ScriptClassLists, JsLike[]>(), peer: new WeakMap<ScriptClassLists, JsLike[]>() };
  private classFrames(table: ScriptClassLists, system: boolean): JsLike[] {
    const cache = this.classFramesOf[system ? 'peer' : 'player'];
    const made = cache.get(table);
    if (made) return made;
    const frames: JsLike[] = [];
    // OT3-290: worldOnActivate rides in the same parts (an engine that does not know it ignores it).
    const all: [keyof ScriptClassLists, string][] = [];
    // OT3-607: and selfGates (the peer's table only); OT3-665: and refGates ("script|target").
    for (const k of ['world', 'client', 'both', 'worldOnActivate', 'selfGates', 'refGates'] as const) for (const id of table[k] ?? [])
      // Finding 1570: the world's new game runs on the peer whatever its class (BMStartUpScript reads the journal: client
      // class). Its engine starts that one itself before this table is there; a guard for when the table is first.
      all.push([system && k === 'client' && isWorldSetupScript(id) ? 'world' : k, id]);
    if (all.length > MAX_SCRIPT_CLASS_IDS) {
      log('error', 'quest.script_classes_capped', { ids: all.length, cap: MAX_SCRIPT_CLASS_IDS });
      all.length = MAX_SCRIPT_CLASS_IDS;
    }
    const parts = Math.max(1, Math.ceil(all.length / SCRIPT_CLASSES_PER_FRAME));
    for (let part = 1; part <= parts; part++) {
      const body: ScriptClassLists & { [k: string]: JsLike } = { world: [], client: [], both: [], part, parts };
      if (table.worldOnActivate) body.worldOnActivate = [];
      if (table.selfGates) body.selfGates = [];
      if (table.refGates) body.refGates = [];
      for (const [k, id] of all.slice((part - 1) * SCRIPT_CLASSES_PER_FRAME, part * SCRIPT_CLASSES_PER_FRAME)) (body[k] ??= []).push(id);
      pinPayload(body);
      frames.push(body);
    }
    cache.set(table, frames);
    return frames;
  }

  sendScriptsSync(player: Player): void {
    if (player.system === true) this.sendWorldStartup(player);
    // A human gets exactly their character's scripts. The peer, which runs the world's copy for
    // everyone online, gets its own list plus the online characters' (bounded), so a script
    // nobody online needs is not started.
    let running: string[];
    if (player.system === true) {
      const set = new Set(this.ctx.cells.worldShared().scripts ?? []);
      for (const h of this.ctx.roster.humansInWorld()) {
        if (h.bot === true) continue;
        // OT3-564: a character's list never restarts the world's new-game scripts.
        for (const s of this.ctx.players.getCached(h.charId)?.scripts ?? []) if (!isWorldSetupScript(s)) set.add(s);
      }
      running = [...set].slice(0, MAX_SCRIPTS);
    } else {
      // OT3-285: never a world-class one (a doc written before the table may still hold some).
      const world = this.worldScripts();
      running = (this.ctx.players.getCached(player.charId)?.scripts ?? []).filter((s) => !world.has(s));
    }
    // OT3-1982 (finding 594): and the script locals of what they carry. Only of what they carry: an
    // item handed over or taken by the server since the last report has none to give back.
    const items: Record<string, Record<string, number>> = {};
    const doc = player.system === true ? undefined : this.ctx.players.getCached(player.charId);
    if (doc?.itemVars) {
      const carried = carriedIds(doc);
      for (const [id, vars] of Object.entries(doc.itemVars)) if (carried.has(id)) items[id] = { ...vars };
    }
    const anyItems = Object.keys(items).length > 0;
    if (running.length === 0 && !anyItems) return;
    // OT3-278: and their locals, restored as soon as each script is running again.
    const saved = player.system === true ? undefined : this.ctx.players.getCached(player.charId)?.scriptVars;
    const vars: Record<string, Record<string, number>> = {};
    for (const s of running) if (saved?.[s] && Object.keys(saved[s]!).length > 0) vars[s] = { ...saved[s]! };
    // Finding 2652: written down too. The page files only what differs from what it was told: the new start never would be.
    const five = vars[FIVE_HOURS];
    if (five) {
      const mine = (vars[FIVE_HOURS] = asTheyLeftIt(five, this.hourOf(doc)));
      this.ctx.players.update(player.charId, (d) => { (d.scriptVars ??= {})[FIVE_HOURS] = { ...mine }; });
    }
    // Finding 469: and the NPC each was started on (its orders without a ref mean that NPC).
    const on = player.system === true ? undefined : this.ctx.players.getCached(player.charId)?.scriptTargets;
    const targets: Record<string, string> = {};
    for (const s of running) if (on?.[s]) targets[s] = on[s]!;
    player.peer.sendEvent('GlobalScriptsSync', { running: [...running], ...(Object.keys(vars).length > 0 ? { vars } : {}),
      ...(Object.keys(targets).length > 0 ? { targets } : {}), ...(anyItems ? { items } : {}) });
  }

  /** The hour on a character's own clock. */
  private hourOf(doc: Parameters<typeof ownHours>[0]): number {
    const h = this.ctx.cells.worldM7().time.gameHour + (this.ctx.clockOffsetOf?.(ownHours(doc)) ?? 0);
    return ((h % 24) + 24) % 24;
  }

  // OT3-541 / OT3-543: THE WORLD'S NEW GAME (core/worldsetup.ts). Vanilla's Startup, Tribunal's
  // MarkTRStartScript and Bloodmoon's BMStartUpScript set a new game's base state, the same for
  // every character. The first peer to join a world runs each once, for nobody (no causer): its
  // writes are the shared doc's defaults (worldstate: a setup write never overrides a row the
  // world already has, and never becomes one character's fact). Persisted per script, so a world
  // that ran Startup before OT3-543 still runs the expansions' once; a script the loaded content
  // does not define (no Bloodmoon) is neither sent nor recorded.
  private sendWorldStartup(peer: Player): void {
    const shared = this.ctx.cells.worldShared();
    const ran = new Set(shared.setupRan ?? []);
    if (shared.startupRan === true) ran.add('startup'); // OT3-541's flag
    const defined = (id: string): boolean => {
      const cls = this.ctx.scriptCensusClass;
      // No table loaded (censusClassOf knows nothing, not even Main): send; the peer logs a miss.
      if (!cls || cls('main') === undefined) return true;
      return cls(id) !== undefined;
    };
    const due = WORLD_SETUP_SCRIPTS.filter((id) => !ran.has(id) && defined(id));
    if (due.length === 0) return;
    for (const id of due) ran.add(id);
    shared.setupRan = [...ran];
    delete shared.startupRan;
    this.ctx.cells.saveShared();
    for (const script of due) {
      log('info', 'quest.world_startup', { peer: peer.name, script });
      peer.peer.sendEvent('ScriptStart', { script });
    }
  }

  // ---------------------------------------------------------------- journal

  // `written` (finding 559, JournalWritten): the entry went into the writer's journal below the quest's
  // stage, which the engine does not report as a change: the log gets it, the stage stays.
  private journal(player: Player, body: LTable, written = false): void {
    const questId = str(body.get('questId'));
    const idx = index(body.get('index'));
    const actorRefId = body.get('actorRefId');
    const speaker = speakerArg(body.get('actor')); // OT3-1063 finding 011
    // OT3-292: a bystander's kill-reached stage (its engine ran the dead NPC's OnDeath too) is
    // not theirs: observed, or refused before any reward hint under enforce.
    if (questId && idx !== undefined && this.ctx.killEffects && !this.ctx.killEffects.allowJournal(player, questId, idx)) {
      // OT3-877 enforce: refused on the server, but the bystander's engine still held the stage
      // (s490: B's B6_YnglingHort 70 for A's kill of Yngling stayed in B's journal, gated B's
      // dialogue and rode B's next report). Their engine goes back to their character's stage,
      // as a refused global does (globalVar below): an authorised move down (regress), 0 when the
      // character never had the quest (GetJournalIndex reads 0 for a quest never started).
      const mine = this.storedStage(player.charId, questId);
      if (mine !== idx) player.peer.sendEvent('JournalEntry', { questId, index: mine ?? 0, regress: true });
      log('info', 'quest.kill_journal_corrected', { questId, refused: idx, to: mine ?? 0, from: player.name });
      return;
    }
    // OT3-1063 finding 067: a stage written by an object only the anchor's world has.
    // A conversation's stage (the follower talking, in their own story) is never one.
    const borrowed = player.system === true || !questId || idx === undefined || this.holdsDialogue(player.id) ? undefined : this.borrowedUseOf(player);
    if (borrowed !== undefined) {
      const mine = this.storedStage(player.charId, questId!);
      if (mine !== idx) player.peer.sendEvent('JournalEntry', { questId, index: mine ?? 0, regress: true });
      log('info', 'quest.use_journal_corrected', { questId, refused: idx, to: mine ?? 0, from: player.name, cellKey: borrowed.cellKey, refKey: borrowed.refKey });
      return;
    }
    // Finding 1602: ...and neither does somebody who stands only in the anchor's world, before the quest has sent this player to them.
    const early = player.system === true || written || !questId || idx === undefined ? undefined : this.notYetSentTo(player, questId, idx);
    if (early !== undefined) {
      const mine = this.storedStage(player.charId, questId!);
      player.peer.sendEvent('JournalEntry', { questId, index: mine ?? 0, regress: true });
      log('info', 'quest.talk_journal_corrected', { questId, refused: idx, to: mine ?? 0, from: player.name, refKey: early });
      // Finding 2272: nor were they greeted by this person yet. The witch of the Gloomy Cave writes BM_WolfGiver 40 the first time you talk to her
      // and never again (the one at the altar her 90): kept as known to her, a friend she met too early could not go on. She greets them as new (OT3-3428: at once).
      // Saved: after a dropped line the page, whose game still remembers the talk, reports them as met once more.
      this.ctx.players.update(player.charId, (doc) => {
        doc.unheard = Object.fromEntries([...Object.entries(doc.unheard ?? {}).filter(([k]) => k !== early), [early, questId!.toLowerCase()]].slice(-MAX_UNHEARD));
        if (doc.talkedTo?.includes(early)) doc.talkedTo = doc.talkedTo.filter((k) => k !== early);
      });
      const them = parseRefKey(early);
      if (them) player.peer.sendEvent('TalkNotCounted', { list: [objRefToJs(them)] }); // OT3-3428: and their own game forgets it too, now
      return;
    }
    hintGold(player, 'quest'); // OT3-189: a reward lands in the next declaration
    cureCheck.noteCause(player, 'quest'); // OT3-322: a quest/dialogue script ran (it may cure)
    // OT3-278: player->AddItem is never reported -- by an older client. OT3-314: a client that
    // reports its item sources sends the reward itself (ItemGain why="script"), exactly.
    if (player.itemSourceReports !== true) itemSources.credit(player, 'quest', undefined, 1, player.cellKey);
    if (!questId || idx === undefined || (actorRefId !== undefined && !str(actorRefId))) {
      this.drop(player, 'JournalEntry', 'invalid shape');
      return;
    }
    if (player.system !== true) { this.heardAtLast(player, questId); this.ctx.stageReported?.(player, questId, idx); }
    if (this.newKeyOverCap(player, 'journal', questId, MAX_DOC_QUESTS, 'JournalEntry')) return;
    // ONE WORLD, ONE LOG PER CHARACTER (OT3-31/51): there is no world owner, host or guest, so
    // a journal entry is the character's own and writes to their charId.
    //
    // The doc write happens AFTER arbitration, never before: writing first let a stale
    // client put 20 into the character's save while the live log correctly kept 40, and the
    // two then disagreed permanently.
    // THE PEER: the same rule the globals half uses. The peer's own doc is ephemeral, so a peer-advanced journal entry was
    // relayed live and then lost -- leaving globals saying "done" and the journal saying
    // stage 10, the exact split the comment above forbids. Persist to every human instead.
    // OT3-51: every journal is the character's own; there is no shared log any more. The peer
    // advances only the characters it credits, and only they hear it.
    if (player.system === true) {
      // OT3-284: with script classes in force the peer runs no quest scripts, so a journal entry
      // it reports with no causer is nobody's: counted and dropped, no fallback credit.
      if (this.ctx.storyGlobals?.() !== undefined && body.get('charId') === undefined) {
        metrics.peerStoryDropped.inc({ kind: 'journal' });
        log('info', 'quest.peer_journal_unattributed', { questId, index: idx, credited: 0 });
        return;
      }
      // OT3-292: with no causer, a stage a recent death reaches is the killer's alone (each
      // human's own engine also ran that OnDeath; party members get it through their own
      // report or creditParty), and with no killer named, the witnesses' on the quest. Never
      // every holder of the quest across the map.
      const kill = body.get('charId') === undefined ? this.ctx.killEffects?.killerOfStage(questId, idx) : undefined;
      const hasQuest = (h: Player) => this.ctx.players.getCached(h.charId)?.journal?.[questId] !== undefined;
      // OT3-319: no causer and no death: not the map's quest holders' (see peerJournalFallback).
      if (kill?.found !== true && body.get('charId') === undefined && (this.ctx.peerJournalFallback?.() ?? 'holders') === 'drop') {
        metrics.peerStoryDropped.inc({ kind: 'journal_fallback' });
        log('info', 'quest.peer_journal_unattributed', { questId, index: idx, credited: 0, fallback: 'drop',
          holders: this.ctx.roster.humansInWorld().filter((q) => !q.bot && hasQuest(q)).length });
        return;
      }
      const credited = kill?.found === true
        ? this.peerCredit(body, (kill.fighters ?? []).length > 0
          ? (h) => kill.fighters!.includes(h.id) // OT3-319: who fought it (killeffects.ts)
          : (h) => hasQuest(h) && cellsVisible(h.cellKey, kill.cellKey!))
        : this.peerCredit(body, hasQuest);
      // Max: the one peer runs every character's scripts, so its lower stage is another
      // character's state, not this one's restart.
      for (const h of credited) {
        // OT3-1063 finding 067: a world-class OnActivate the follower forwarded (ScriptActivate)
        // for an object only the anchor's world has names the follower as its causer.
        const borrowed = body.get('charId') !== undefined ? this.borrowedUseOf(h) : undefined;
        if (borrowed !== undefined) {
          log('info', 'quest.use_journal_corrected', { questId, refused: idx, to: this.storedStage(h.charId, questId) ?? 0, from: h.name, cellKey: borrowed.cellKey, refKey: borrowed.refKey, peer: true });
          continue;
        }
        this.ctx.players.update(h.charId, (doc) => {
          const log = (doc.journal ??= {});
          log[questId] = Math.max(log[questId] ?? -1, idx);
          this.logEntry(doc, questId, idx, speaker);
        }, 'now');
        h.peer.sendEvent('JournalEntry', { questId, index: idx, ...(speaker ? { actor: speaker } : {}) });
      }
      // OT3-283: no causer named (or nobody to credit) -- counted in omwmp_event_causers_total
      // {event="JournalEntry",source="unattributed"} too; `credited` is the fallback's reach.
      if (credited.length === 0 || body.get('charId') === undefined) {
        log('info', 'quest.peer_journal_unattributed', { questId, index: idx, credited: credited.length });
      }
      return;
    }
    // THE PLAYER'S OWN LOG (backlog 320), never relayed (OT3-51). Same arbitration the shared log
    // had, against the character's own doc: a lagging client cannot rewind it, and a relog's
    // replay of JournalSync's log (backlog 335) writes nothing.
    const doc0 = this.ctx.players.getCached(player.charId);
    const current = doc0?.journal?.[questId];
    if (written) {
      if (player.system || current === undefined || idx > current) return; // only JournalEntry raises a stage
      this.ctx.players.update(player.charId, (doc) => this.logEntry(doc, questId, idx, speaker), 'debounced');
      return;
    }
    lineSaid(player, questId, idx); // finding 2220
    if (speaker !== undefined && body.get('stored') !== true) this.ctx.raiseSaid?.(player, questId, idx);
    this.carried.handedIn(player, questId.toLowerCase(), idx); // finding 2685: also where a friend's credit came first
    if (current === idx) return;
    const regressing = current !== undefined && idx < current;
    if (regressing && !this.ctx.regressAllowed(questId)) {
      log('debug', 'quest.journal_regress_blocked', { questId, have: current, got: idx, from: player.name });
      return;
    }
    if (regressing && this.inReplayWindow(player) && (doc0?.journalLog ?? []).some((e) => e.q === questId && e.i === idx)) {
      log('debug', 'quest.journal_regress_replay', { questId, have: current, got: idx, from: player.name });
      return;
    }
    // Phase 3.7: journal advances flush AT THE WRITE, not on the 45 s sweep. A verified
    // TES3MP failure is a disconnect mid-quest permanently corrupting progression
    // (Tribunal MQ, issue #268 — open since 2017): the stage was in memory and the crash
    // took it. A quest step a player has earned must survive the next instant.
    this.ctx.players.update(player.charId, (doc) => {
      (doc.journal ??= {})[questId] = idx;
      this.logEntry(doc, questId, idx, speaker);
    }, 'debounced');
    // OT3-676: the enables this stage's result script makes are this character's, whether or not
    // its engine reports them (a ref it holds enabled already reports nothing).
    this.ctx.stageReached?.(player, questId, idx, this.talkingOrJustTalked(player.id) ? 'dialogue' : 'script', body.get('stored') === true ? 'stored' : undefined);
    // Finding 1261: the spells the line gives or takes come from the page up to three frames later. The record takes them
    // with the stage: once, or a spell its owner deleted since would come back.
    if (!regressing) {
      const sp = this.ctx.stageSpells?.(questId.toLowerCase(), idx);
      if (sp && (sp.add.length > 0 || sp.remove.length > 0)) this.ctx.creditSpells?.(player, sp.add, sp.remove, questId, idx);
      this.creditRaise(player, questId, idx, body.get('stored') === true); // finding 736
      // Finding 737: their page has the item, and shows it up to a quarter of a second after the stage. Not for a stage an
      // earlier page left behind: that page's own report of the item is stored too and follows (finding 1159).
      if (body.get('stored') !== true) for (const [item, count] of this.lineItems(player, questId, idx)) this.ctx.oweLineItem?.(player, item, count, questId, idx);
      this.carried.fetched(player, questId.toLowerCase(), idx); // finding 2685
      this.creditParty(player, questId, idx, speaker, current, body.get('stored') === true);
    }
  }

  // OT3-90: party credit. A member gets the stage the writer just reached when they are
  // online, co-present (same or visible cell), not AFK (presentForCredit), already on the quest (eligibility:
  // a quest they never started, e.g. another faction's, gives nothing) and behind it. Only
  // ever forward: a member at or past the stage keeps theirs, so a branch they already took
  // is never overwritten. Each write is to the member's OWN journal (OT3-51), and their
  // client hears it as the peer-credit path does; its echo then matches and writes nothing.
  //
  // OT3-278 SKIPPED STAGES. Copying a stage number does not copy what the stages in between
  // did: their additem/removeitem, their globals, their topics and the NPC facts they wrote
  // (disable, move, kill). A member three stages behind used to land on the newest stage with
  // none of that, so the quest giver did not react the way the journal says and later stage
  // checks could fail. Rule 'adjacent' (the default, [rules] partyCredit): only a member at the
  // stage immediately before `idx` in the quest's scanned stage list (or below the first) is
  // moved up; anyone further behind is told to catch up, paid as a helper, and logged
  // (quest.party_credit_gap). Nothing can be skipped, so nothing can be missing.
  // Finding 471: "behind" is measured from where the WRITER stood, not only on the stage list: a
  // member at the writer's previous stage or past it skips nothing the writer did not (creditGap).
  // NOT DONE (the other option, for a decision): replay the skipped stages' per-character
  // consequences from the tables (phase-ref-effects.json by stage): facts (disable/enable,
  // move, lock) through the member's own fact writer, topics, and the globals those stages
  // set, but NEVER items or gold (inventory is client-declared; a replayed additem is a
  // duplication path), logging the skipped item effects for staff. Blockers: the effect table
  // lists ops by target but not their arguments for every op (a SetPos/Position destination,
  // the value a global is set to), stages reached by dialogue result scripts are listed
  // without the condition that picked the branch, and exclusive branches (a stage that only
  // one of two routes sets) are indistinguishable from "skipped" without per-quest data.
  /** OT3-82/90, factored for OT3-273: may party member `m` share what `from` just did? Online
   *  in the world, co-present (partyNear: the same cell or one visible from it) and at the
   *  keyboard. The quest part (on the quest and behind / at a stage the effect applies to) is
   *  the caller's: creditParty below, phase/partyphase.ts sharers for facts. */
  creditEligible(from: { cellKey?: string }, m: Player, now = Date.now()): boolean {
    if (m.system || !m.inWorld || m.inChargen === true || !partyNear(from, m)) return false; // creation: finding 1586
    return presentForCredit(m, now, { busy: this.ctx.busyOf?.(m), talking: this.holdsDialogue(m.id) });
  }

  /** OT3-584: a peer-only event (attribution, OnMurder/OnKnockout grants, a client script start)
   *  is taken only from one of the world's sim peers, not from any system-authenticated link. */
  private notPeer(player: Player): boolean {
    return player.system !== true || (this.ctx.isPeer !== undefined && !this.ctx.isPeer(player));
  }

  /** OT3-584: a stage the quest's content really has. Helper gold is paid for a stage a partner
   *  reached; a made-up quest id or index (an alt writing its own journal) pays nothing. No stage
   *  table at all (questStages unwired, or a server with no tables) checks nothing. */
  private realStage(questId: string, idx: number): boolean {
    if (!this.ctx.questStages) return true;
    const stages = this.ctx.questStages(questId.toLowerCase());
    return stages === undefined || stages.includes(idx) || this.ctx.unlistedStage?.(questId.toLowerCase(), idx) === true;
  }

  /** OT3-1063 (finding 086): the faction standing a credited stage gives (FG_SilenceMagistrate
   *  100's "ModPCFacRep 10", the Blades' PCRaiseRank). The member's journal now says the quest is
   *  done, so the giver will never give it them again: without this the guild's reward for the
   *  quest was lost for good. A rank is raised only for a member (the dialogue that
   *  raises it is filtered to members) and never goes past the faction's last. The points go to anybody
   *  (finding 1801: Aengoth's helm gives +5 with Redoran, im_kilaya's slave +10 with the
   *  Twin Lamps, and no line asks for membership; the page tells such points since finding 1160). The server
   *  writes the doc and sends the member's client the new state (its applier caches it, so the
   *  client's next diff echoes nothing).
   *  Finding 1282: and the credit alone (`add`), which the client lays on what it has: both hand something in to
   *  the same guild master, and our numbers do not hold what they earned within the last second.
   *  Finding 2370: ONE THROWN OUT GETS BOTH TOO, for the day they are taken back, as PCRaiseRank and ModPCFacRep have it. Alone
   *  they could not have finished the errand, and had it left to do; credited, its points were lost for good, and the Imperial
   *  Legion and the Temple have hardly more points than their last ranks ask for. They stay out: only their own amends end that. */
  private creditStanding(m: Player, questId: string, idx: number, road?: RoadGift): void {
    const all = this.ctx.stageStanding?.(questId.toLowerCase(), idx);
    if (!all && (!road || (Object.keys(road.rep).length === 0 && road.raise.length === 0))) return;
    // Finding 2744: what the reporter's own line gave, where it is more than every line gives.
    const st: { rep: Record<string, number>; raise: string[]; join?: readonly string[]; pardon?: boolean } = { ...all, rep: { ...all?.rep }, raise: [...(all?.raise ?? [])] };
    for (const [f, n] of Object.entries(road?.rep ?? {})) st.rep[f] = Math.max(st.rep[f] ?? 0, n);
    for (const f of new Set(road?.raise ?? [])) for (let n = st.raise.filter((r) => r === f).length; n < road!.raise.filter((r) => r === f).length; n++) st.raise.push(f);
    if (st.pardon === true) this.pardon(m, questId, idx);
    const changed: Array<{ factionId: string; rank: number; reputation?: number; expelled?: boolean }> = [];
    const join = st.join ?? [];
    const before = new Map<string, FactionState | undefined>();
    const gifts: StandingGift[] = [];
    this.ctx.players.update(m.charId, (doc) => {
      for (const f of [...join, ...Object.keys(st.rep), ...st.raise]) before.set(f, doc.factions?.[f]);
      // OT3-1063 (finding 088): the faction the stage's dialogue joins (A1_1_FindSpymaster 14's
      // PCJoinFaction "Blades", A2_1_MeetSulMatuul 45's Ashlanders). The member's journal is past
      // the line that joins, so without this they could never join: no Blades trainers, and every
      // later PCRaiseRank skipped them. Never a faction that expelled them; a member keeps their rank.
      for (const f of join) {
        const had = doc.factions?.[f];
        if (had && (had.rank >= 1 || had.expelled === true)) continue;
        const next = { ...(had ?? {}), rank: 1, reputation: had?.reputation ?? 0 };
        (doc.factions ??= {})[f] = next;
        changed.push({ factionId: f, ...next });
      }
      for (const f of new Set([...Object.keys(st.rep), ...st.raise])) {
        const had = doc.factions?.[f];
        if (!had || had.rank < 1) {
          const add = st.rep[f] ?? 0;
          if (add <= 0) continue;
          const next = { ...(had ?? {}), rank: 0, reputation: Math.min(MAX_FACTION_REP, (had?.reputation ?? 0) + add) };
          (doc.factions ??= {})[f] = next;
          changed.push({ factionId: f, ...next });
          continue;
        }
        const max = this.ctx.factionRanks?.(f);
        // Finding 621: `raise` names a faction once per rank the stage gives.
        const up = had.rank + st.raise.filter((r) => r === f).length;
        const rank = typeof max === 'number' ? Math.max(had.rank, Math.min(up, max)) : up;
        const add = st.rep[f] ?? 0;
        const reputation = add > 0 ? Math.min(MAX_FACTION_REP, (had.reputation ?? 0) + add) : had.reputation;
        if (rank === had.rank && reputation === had.reputation) continue;
        const next = { ...had, rank, ...(reputation !== undefined ? { reputation } : {}) };
        (doc.factions ??= {})[f] = next;
        const at = changed.findIndex((c) => c.factionId === f);
        if (at >= 0) changed.splice(at, 1);
        changed.push({ factionId: f, ...next });
      }
      for (const c of changed) {
        const had = before.get(c.factionId);
        const joined = (had?.rank ?? 0) < 1 && c.rank > 0;
        const max = this.ctx.factionRanks?.(c.factionId), k = giveName();
        gifts.push({ k, at: Date.now(), factionId: c.factionId, rank: c.rank, add: { k, q: questId.toLowerCase(), i: idx, rank: c.rank - (joined ? 1 : had?.rank ?? 0), reputation: (c.reputation ?? 0) - (had?.reputation ?? 0),
          ...(joined ? { join: true } : {}), ...(typeof max === 'number' ? { max } : {}) } });
      }
      listStanding(doc, gifts.filter((g) => !before.get(g.factionId)?.expelled)); // finding 1385
    }, 'now');
    for (const [n, c] of changed.entries()) {
      // Finding 2370: a page lays nothing on what a faction that threw it out holds (`add`): it takes the figures as they are. Without
      // `expelled`, which it then leaves alone: the amends may be on their way to us.
      m.peer.sendEvent('FactionUpdate', c.expelled === true ? { factionId: c.factionId, rank: c.rank, reputation: c.reputation ?? 0 } : { ...c, add: gifts[n]!.add });
      const given = this.rankGiven.get(m) ?? new Map<string, { rank: number; at: number }>();
      this.rankGiven.set(m, given.set(c.factionId, { rank: c.rank, at: Date.now() }));
      log('info', 'quest.party_credit_standing', { questId, index: idx, to: m.name, faction: c.factionId, rank: c.rank, reputation: c.reputation });
    }
    if (changed.some((c) => c.rank !== before.get(c.factionId)?.rank)) this.ctx.standingMoved?.(m);
  }

  /** Finding 2744: what the line the reporter said gave them, for the friend who could have heard it too. Once per character and stage. `have`,
   *  `writerWas`: where the two stood before. */
  private roadFor(writer: Player, writerWas: number | undefined, m: Player, have: number, questId: string, idx: number): RoadGift | undefined {
    const q = questId.toLowerCase(), roads = this.ctx.stageThanks?.(q, idx);
    if (!roads) return undefined;
    const key = `road:${q}:${idx}`;
    if (this.ctx.players.getCached(m.charId)?.creditedItems?.includes(key)) return undefined;
    const hearer = (p: Player, was: number): Hearer => {
      const doc = this.ctx.players.getCached(p.charId);
      const journal = new Map(Object.entries(doc?.journal ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
      const globals = new Map(Object.entries(doc?.globals ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
      return { rank: (f) => doc?.factions?.[f]?.rank ?? 0, at: (k) => k === q ? was : journal.get(k) ?? 0, num: (g) => { const v: unknown = globals.get(g); return typeof v === 'number' ? v : undefined; } };
    };
    const gift = roadGift(roads, hearer(writer, writerWas ?? 0), hearer(m, have));
    if (gift) this.ctx.players.update(m.charId, (doc) => { doc.creditedItems = [...(doc.creditedItems ?? []), key].slice(-MAX_CREDITED_ITEMS); }, 'now');
    return gift;
  }

  /** OT3-1063 (finding 087): the [name, value] pairs a credited stage sets in member `m`'s story
   *  globals. Never a time, client, body (CHARACTER_GLOBALS) or world global; an increment counts
   *  from the member's own value (stored, else the content's default, else 0). */
  private creditGlobals(writer: Player, m: Player, questId: string, idx: number): Array<[string, number]> {
    const st = this.ctx.stageGlobals?.(questId.toLowerCase(), idx);
    if (!st) return [];
    const out: Array<[string, number]> = [];
    const ok = (g: string): boolean => !TIME_GLOBALS.has(g) && !CLIENT_GLOBALS.has(g) && !CHARACTER_GLOBALS.has(g) && !this.isWorldGlobal(g);
    for (const [g, v] of Object.entries(st.set)) if (ok(g)) out.push([g, v]);
    // Finding 465: one count per WRITER, on the ledger the items use (096). A Skaal stone's script
    // writes BM_Water 100 and BM_Stones 60 beside one `stones + 1`: both credited is still one stone.
    const writers = this.ctx.stageWriters?.(questId.toLowerCase(), idx)?.filter((w) => w.length > 0) ?? [];
    for (const [g, n] of Object.entries(st.add)) {
      if (!ok(g) || st.set[g] !== undefined) continue;
      const keys = writers.map((w) => `${w}|global:${g}`);
      const had = this.ctx.players.getCached(m.charId)?.creditedItems ?? [];
      if (keys.some((k) => had.includes(k))) continue;
      if (keys.length > 0) this.ctx.players.update(m.charId, (doc) => {
        doc.creditedItems = [...(doc.creditedItems ?? []), ...keys].slice(-MAX_CREDITED_ITEMS);
      }, 'now');
      out.push([g, (this.storedGlobal(m.charId, g) ?? this.ctx.globalDefault?.(g) ?? 0) + n]);
    }
    // Finding 1271: what the stage RESTS on. Helseth writes TR_Champion 80 only to somebody who beat Karrod; a friend who
    // was away for the end of the duel kept KarrodBeaten 0, and the throne room's doors stayed barred for them. They take
    // the writer's own value (KarrodBeaten 2: Karrod has said his piece), never one below what the line asks for.
    for (const [g, least] of Object.entries(st.need ?? {})) {
      if (!ok(g) || (this.storedGlobal(m.charId, g) ?? this.ctx.globalDefault?.(g) ?? 0) >= least) continue;
      out.push([g, Math.max(least, this.storedGlobal(writer.charId, g) ?? 0)]);
    }
    return out;
  }

  /** Finding 1272: is `m` on the side of the story this stage belongs to (`side`; true when it belongs to none)? */
  private onSideOf(m: Player, q: string, idx: number): boolean {
    return Object.entries(this.ctx.stageGlobals?.(q, idx)?.side ?? {}).every(([g, may]) => may.includes(this.storedGlobal(m.charId, g) ?? this.ctx.globalDefault?.(g) ?? 0));
  }

  // OT3-1849 (finding 436): THE MENU GOES WITH THE STAGE. A line that writes a stage and opens a
  // choice menu is said once: at that stage its topic never offers the menu again (EB_Deed 20).
  // The client reports the menu when it opens and when it is answered (cutmenu.lua); it stays on
  // the character until then. A member credited the stage never saw the menu, and an answer that is
  // an ending is never made for them (finding 094), so they get the menu to answer themselves. The
  // stage and the menu are two reports in either order: whichever comes second hands it over.
  /** charId -> the last stage party credit gave them, per lower-case quest. */
  private creditedStage = new Map<string, Map<string, { idx: number; from: string }>>();

  private creditMenu(from: Player, m: Player, quest: string, idx: number, kept?: Map<string, OpenMenu>): void {
    let mine = this.creditedStage.get(m.charId);
    if (!mine) this.creditedStage.set(m.charId, mine = new Map());
    mine.set(quest, { idx, from: from.charId });
    const old = Object.entries(this.ctx.players.getCached(m.charId)?.openMenus ?? {}).filter(([, o]) => o.quest === quest && o.stage !== idx);
    if (old.length > 0) this.setOpenMenus(m, (menus) => { for (const [npc] of old) delete menus[npc]; });
    for (const [npc, menu] of kept ?? Object.entries(this.ctx.players.getCached(from.charId)?.openMenus ?? {})) {
      if (menu.quest === quest && menu.stage === idx) this.giveMenu(from, m, npc, menu);
    }
  }

  private giveMenu(from: Player, m: Player, npc: string, menu: OpenMenu): void {
    this.setOpenMenus(m, (menus) => { delete menus[npc]; menus[npc] = { ...menu }; });
    m.peer.sendEvent('DialogueMenus', { menus: [{ npc, ...menu }] });
    log('info', 'quest.party_credit_menu', { questId: menu.quest, index: menu.stage, npc, from: from.name, to: m.name });
  }

  private setOpenMenus(player: Player, change: (menus: Record<string, OpenMenu>) => void): void {
    this.ctx.players.update(player.charId, (doc) => {
      const menus = { ...(doc.openMenus ?? {}) };
      change(menus);
      const keys = Object.keys(menus);
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_OPEN_MENUS))) delete menus[k];
      if (Object.keys(menus).length > 0) doc.openMenus = menus; else delete doc.openMenus;
    }, 'debounced');
  }

  /** C->S DialogueMenu {npc, menu?}: a line opened a choice menu with a journal stage or after
   *  taking an item (menu {topic, info, quest?, stage?}), or it was answered (no menu). */
  private dialogueMenu(player: Player, body: LTable): void {
    if (player.system === true) return;
    const npc = str(body.get('npc'), MAX_TOPIC_ID)?.toLowerCase();
    if (!npc) { this.drop(player, 'DialogueMenu', 'bad speaker'); return; }
    const raw = body.get('menu');
    if (raw === undefined || raw === null) {
      if (this.ctx.players.getCached(player.charId)?.openMenus?.[npc]) this.setOpenMenus(player, (menus) => { delete menus[npc]; });
      return;
    }
    const t = tbl(raw);
    const topic = str(t?.get('topic'), MAX_TOPIC_ID)?.toLowerCase();
    const info = str(t?.get('info'), MAX_TOPIC_ID);
    if (!topic || !info) { this.drop(player, 'DialogueMenu', 'bad menu'); return; }
    // A line that took an item before it asked (Caius's package) has no stage of its own.
    if ((t?.get('quest') ?? undefined) === undefined && (t?.get('stage') ?? undefined) === undefined) {
      const item = str(t?.get('item'), MAX_TOPIC_ID)?.toLowerCase();
      const left = t?.get('left');
      const due = item && typeof left === 'number' && Number.isInteger(left) && left >= 0
        && this.packHolds(player.charId, item) > left ? { item, left } : {};
      this.setOpenMenus(player, (menus) => { delete menus[npc]; menus[npc] = { topic, info, ...due }; });
      return;
    }
    const quest = str(t?.get('quest'), MAX_TOPIC_ID)?.toLowerCase();
    const stage = t?.get('stage');
    if (!quest || typeof stage !== 'number' || !Number.isInteger(stage) || stage < 0 || stage > MAX_INDEX
      || !this.realStage(quest, stage)) { this.drop(player, 'DialogueMenu', 'bad menu'); return; }
    const menu: OpenMenu = { topic, info, quest, stage };
    this.setOpenMenus(player, (menus) => { delete menus[npc]; menus[npc] = menu; });
    for (const s of this.missedOf(player.charId)) if (s.questId.toLowerCase() === quest && s.idx === stage) s.menus.set(npc, menu); // finding 1560
    for (const acct of this.ctx.partyMembers?.(player.accountKey) ?? []) {
      const m = acct === player.accountKey ? undefined : this.ctx.roster.activeForAccount(acct);
      if (!m) continue;
      const c = this.creditedStage.get(m.charId)?.get(quest);
      if (c?.from === player.charId && c.idx === stage && this.storedStage(m.charId, quest) === stage) this.giveMenu(player, m, npc, menu);
    }
  }

  private packHolds(charId: string, item: string): number {
    return (this.ctx.players.getCached(charId)?.inventory ?? []).reduce((n, i) => (i.id.toLowerCase() === item ? n + i.n : n), 0);
  }

  /** Finding 2685 (carriedgold.ts). */
  private readonly carried = new CarriedGold({
    row: (q) => this.ctx.carriedGold?.(q),
    docOf: (id) => this.ctx.players.getCached(id),
    update: (id, fn) => void this.ctx.players.update(id, fn, 'now'),
    give: (p, n, q, i) => this.ctx.creditItem?.(p, 'gold_001', n, q, i, true),
    take: (p, n, q) => this.ctx.takeCarried?.(p, n, q),
    talking: (p) => this.talkingOrJustTalked(p.id),
  });

  /** The pack this page declared is in the record. */
  packCame(player: Player): void {
    this.packDeclared(player);
    this.carried.declared(player);
  }

  /** Finding 884: a menu asked after taking an item goes out at once and outlives the page (the outbox); the pack is a
   *  2 s diff that does neither. A page closed between the two left the record with both: the menu open and the item
   *  still there (Galms Seles's last question for 1000 gold, and the 1000 gold). So such a menu stands only with its
   *  payment: this declaration shows it, or the line never took anything and the speaker asks for it again. */
  packDeclared(player: Player): void {
    const due = Object.entries(this.ctx.players.getCached(player.charId)?.openMenus ?? {}).filter(([, m]) => m.item !== undefined);
    if (due.length === 0) return;
    this.setOpenMenus(player, (menus) => {
      for (const [npc, { item, left, ...menu }] of due) {
        if (this.packHolds(player.charId, item!) <= (left ?? 0)) { menus[npc] = menu; continue; }
        delete menus[npc];
        log('info', 'quest.open_menu_unpaid', { npc, item, left, from: player.name });
      }
    });
  }

  /** At join: the menus still open for this character. One whose quest has moved on is dropped. */
  sendOpenMenus(player: Player): void {
    this.packDeclared(player); // the record's pack is what the client gets back
    const menus = Object.entries(this.ctx.players.getCached(player.charId)?.openMenus ?? {});
    if (player.system === true || menus.length === 0) return;
    const live = menus.filter(([, m]) => m.quest === undefined || this.storedStage(player.charId, m.quest) === m.stage);
    if (live.length < menus.length) {
      const keep = new Set(live.map(([npc]) => npc));
      this.setOpenMenus(player, (doc) => { for (const npc of Object.keys(doc)) if (!keep.has(npc)) delete doc[npc]; });
    }
    if (live.length > 0) player.peer.sendEvent('DialogueMenus', { menus: live.map(([npc, m]) => ({ npc, ...m })) });
  }

  private creditParty(player: Player, questId: string, idx: number, speaker?: string, writerWas?: number, stored = false): void {
    const members = this.ctx.partyMembers?.(player.accountKey) ?? [];
    const now = Date.now();
    // OT3-660: a stage the quest's content does not have (a modified client's made-up index) is
    // credited to nobody: copying it would put a member's journal and engine on an index no
    // dialogue filter matches. OT3-584 already kept the helper gold from it. Script-set stages
    // with no journal record are real (realStage, OT3-661) and still credited.
    if (members.length > 1 && !this.realStage(questId, idx)) {
      log('info', 'quest.party_credit_unreal', { questId, index: idx, from: player.name });
      return;
    }
    // Finding 1561: a step the closed page left behind is said before the page says its cell: the line was said where that page went.
    const at = player.cellKey ?? this.ctx.players.getCached(player.charId)?.position?.cellKey;
    const from = at === undefined ? {} : { cellKey: at };
    for (const acct of members) {
      if (acct === player.accountKey) continue;
      const m = this.ctx.roster.activeForAccount(acct);
      const g = this.gone.get(acct);
      const held = [...this.atDoor.values()].find((w) => w.accountKey === acct && w.held !== undefined && w.missed.some((s) => sameQuest(s, questId)));
      if (held && g && presentForCredit(g, now)) { this.keepBehind(held, from, player, questId, idx, speaker, writerWas, now); continue; } // finding 2592: in order
      if (!m || !m.inWorld || m.cellKey === undefined) {
        if (g && partyNear(from, g) && presentForCredit(g, now)) this.keepStep(g, player, questId, idx, speaker, writerWas, now);
        continue;
      }
      // Finding 2202: "Done, come on!": they were beside the writer as the word was said, and out of the door before it reached the server.
      const left = m.prevCellKey !== undefined && now - (m.cellChangedAt ?? 0) <= Quests.LEFT_MS && partyNear(from, { cellKey: m.prevCellKey })
        && m.system !== true && m.inChargen !== true && presentForCredit(m, now);
      const near = left || this.creditEligible(from, m, now);
      if ((g === undefined || this.atDoor.get(m.charId)?.missed.some((s) => sameQuest(s, questId))) && this.waitsAtDoor(m, near, player, questId, now)) { this.keepAtDoor(m, from, near, player, questId, idx, speaker, writerWas, now); continue; }
      if (!near) continue;
      // In order, and after what their page still has to say itself: a step they took too on a dead line, with its reward.
      if (g?.charId === m.charId) { this.keepStep(g, player, questId, idx, speaker, writerWas, now); continue; }
      this.creditMember(player, m, questId, idx, speaker, writerWas);
      if (stored || left) this.ctx.stepsCaughtUp?.(m); // the closed page cannot tell whom its line sent away
    }
  }

  // Finding 1560: A FRIEND WHOSE PAGE IS LOADING AGAIN IS STILL THERE. Credit asked who was in the world in the second of the write:
  // a friend beside the leader who reloaded just then got nothing, and by the rule 'adjacent' nothing of that quest any more. They
  // count as long as somebody who stands still does (presentForCredit), by their last session; the steps wait until they are back
  // and their page has said its own unsent ones, each with the menu it opened and the locals its line set (findings 436 and 096), which the writer has long gone past by then.
  // The first seconds back count as away, until the page has said its cell: nobody was near them, or at the keyboard, by what the server knew.
  private gone = new Map<string, Gone>(); // by account
  static MISSED_AFTER_MS = 8_000; // the page has its journal and its pack by then
  static MISSED_KEPT_MS = 30 * 60_000; // a machine that had to be started again
  static RESTART_LOAD_MS = 10 * 60_000; // finding 1562: a page that has to load a new engine, on top of the five minutes

  /** Finding 1562: A SERVER THAT HAS JUST STARTED HAS SEEN NOBODY LEAVE, so the first friend back went on alone. Who was playing, and
   *  where, is in the file the last one wrote for the reconnects (resume.ts); a crash leaves none. */
  expectBack(were: readonly { accountKey: string; accountName?: unknown; charId?: unknown; cellKey?: unknown; activeAt?: unknown; seatUntil?: number; stoppedAt: number }[]): number {
    const now = Date.now();
    for (const t of were) {
      if (typeof t.charId !== 'string' || typeof t.cellKey !== 'string') continue;
      if (typeof t.activeAt === 'number' && t.stoppedAt - t.activeAt > PARTY_CREDIT_AFK_MS) continue; // had left the keyboard before
      this.gone.set(t.accountKey, { charId: t.charId, name: String(t.accountName ?? ''), cellKey: t.cellKey, lastActivityAt: now + Quests.RESTART_LOAD_MS, at: now, missed: [] });
    }
    return this.gone.size;
  }

  // Finding 2200: A FRIEND WHOSE PAGE IS LOADING THE ROOM IS ON THE THRESHOLD. The leader is through the door, says the word and
  // the quest moves; the friend clicked the same door and their page still loads for ten seconds. For the server they stand in the
  // street, so they were nobody's company, and by the rule 'adjacent' every later step of the quest passed them by. Their page says when it
  // goes through a door (UiBusy loading). A step taken meanwhile waits, and counts if they come out where it was taken.
  private atDoor = new Map<string, AtDoor>(); // by character
  static LEFT_MS = 5_000; // finding 2202: as long as what they saw there counts elsewhere (finding 1501)
  static DOOR_KEPT_MS = 60_000; // from the step: the slowest load, and a second door behind the first

  private waitsAtDoor(m: Player, near: boolean, by: Player, questId: string, now: number): boolean {
    if (this.atDoor.get(m.charId)?.missed.some((s) => sameQuest(s, questId))) return true; // in order: behind the steps of that quest that wait already
    const since = this.ctx.atDoorSince?.(m);
    // Finding 2202: their click on the door may be seconds late as well. Whoever stands where the writer came from has that long to say so.
    const behind = by.prevCellKey !== undefined && now - (by.cellChangedAt ?? 0) <= Quests.DOOR_KEPT_MS && partyNear({ cellKey: by.prevCellKey }, m);
    return !near && (behind || (since !== undefined && now - since <= Quests.DOOR_KEPT_MS)) && m.system !== true && m.bot !== true && m.inChargen !== true && presentForCredit(m, now);
  }

  private keepAtDoor(m: Player, from: { cellKey?: string }, near: boolean, by: Player, questId: string, idx: number, speaker: string | undefined, writerWas: number | undefined, now: number): void {
    let w = this.atDoor.get(m.charId);
    if (!w) this.atDoor.set(m.charId, w = { charId: m.charId, name: m.name, accountKey: m.accountKey, missed: [] });
    const n = w.missed.length;
    this.keepStep(w, by, questId, idx, speaker, writerWas, now);
    const step = w.missed[n];
    if (!step) { if (w.missed.length === 0) this.atDoor.delete(m.charId); return; }
    step.where = near ? undefined : from.cellKey;
    step.through = now - (this.ctx.atDoorSince?.(m) ?? 0) <= Quests.DOOR_KEPT_MS;
    this.looksAgain(m);
  }

  private looksAgain(m: Player): void {
    for (const ms of [Quests.LEFT_MS, Quests.DOOR_KEPT_MS]) guardedTimeout('step_at_door', () => { if (m.inWorld) this.arrived(m); }, ms + 50).unref();
  }

  // Finding 2592: A SERVER THAT ENDS WHILE A FRIEND IS IN THE DOOR. The steps that waited for them were in memory only, and an orderly stop dropped them
  // before anything was written, for it ends every session as if the page had closed. They are in the file of finding 2529 now, and are judged as before once
  // the friend's page has said its cell: their time begins again there, and what is theirs goes in front of what was kept for them while they were away: the order is that of the steps.
  private stopping = false;
  /** Before the sessions are ended: nobody leaves the door they are in by that. */
  serverStops(): void { this.stopping = true; }

  /** The leader goes on before the friend is back: behind the step of that quest that waits already. */
  private keepBehind(w: AtDoor, from: { cellKey?: string }, by: Player, questId: string, idx: number, speaker: string | undefined, writerWas: number | undefined, now: number): void {
    const n = w.missed.length;
    if (from.cellKey === undefined) return;
    this.keepStep(w, by, questId, idx, speaker, writerWas, now);
    const step = w.missed[n];
    if (step) { step.where = from.cellKey; step.through = true; }
  }

  /** They are in another cell, or a step has waited long enough: what was taken there is theirs, in order. */
  arrived(m: Player): void {
    const w = this.atDoor.get(m.charId);
    if (!w) return;
    const now = Date.now();
    if (w.held !== undefined) {
      if (m.cellKey === undefined) return;
      w.held = undefined;
      for (const s of w.missed) s.since = now;
      this.looksAgain(m);
    }
    const clicked = this.ctx.atDoorSince?.(m);
    const due: MissedStep[] = [], waits: MissedStep[] = [];
    for (const s of w.missed) {
      if (w.restored && !(this.ctx.partyMembers?.(s.writer.accountKey) ?? []).includes(m.accountKey)) {
        log('info', 'quest.party_step_not_followed', { questId: s.questId, index: s.idx, from: s.writer.name, to: m.name, why: 'parted' });
        continue;
      }
      if (waits.some((x) => sameQuest(x, s.questId))) { waits.push(s); continue; }
      const since = s.since ?? s.at;
      const there = s.where === undefined || partyNear({ cellKey: s.where }, m);
      if (clicked !== undefined && Math.abs(clicked - since) <= (clicked > since ? Quests.LEFT_MS : Quests.DOOR_KEPT_MS)) s.through = true;
      if (!there && now - since < (s.through ? Quests.DOOR_KEPT_MS : Quests.LEFT_MS)) { waits.push(s); continue; }
      if (!there) { log('info', 'quest.party_step_not_followed', { questId: s.questId, index: s.idx, from: s.writer.name, to: m.name }); continue; }
      due.push(s);
    }
    w.missed = waits;
    if (waits.length === 0) this.atDoor.delete(m.charId);
    const g = w.restored ? this.gone.get(m.accountKey) : undefined;
    if (g?.charId === m.charId) { g.missed.push(...due); g.missed.sort((x, y) => x.at - y.at); return; } // their page is not up yet (creditMissed); two rooms may come in one after the other
    for (const s of due) this.creditMember(s.writer, m, s.questId, s.idx, s.speaker, s.writerWas, s);
    if (due.length > 0) this.ctx.stepsCaughtUp?.(m);
  }

  private keepStep(g: Pick<Gone, 'charId' | 'name' | 'missed'>, by: Player, questId: string, idx: number, speaker: string | undefined, writerWas: number | undefined, at: number): void {
    if (g.missed.length >= 32) return;
    // Almalexia shows herself in the Clockwork City only to a journal below 70, and 100 is her death. Who was away for both would have
    // the end without her, and her body has the only way out of the city: they see her for themselves.
    const scene = SCENES[questId.toLowerCase()];
    if (scene && idx >= scene.falls && (this.ctx.players.getCached(g.charId)?.journal?.[questId] ?? 0) < scene.from) {
      log('info', 'quest.party_scene_missed', { questId, index: idx, from: by.name, to: g.name });
      g.missed.splice(0, g.missed.length, ...g.missed.filter((s) => !sameQuest(s, questId)));
      return;
    }
    const writer = { id: by.id, charId: by.charId, name: by.name, accountKey: by.accountKey } as Player; // not the whole of them, for half an hour
    const q = questId.toLowerCase();
    const menus = new Map(Object.entries(this.ctx.players.getCached(writer.charId)?.openMenus ?? {}).filter(([, o]) => o.quest === q && o.stage === idx));
    const step: MissedStep = { writer, questId, idx, speaker, writerWas, at, how: this.talkingOrJustTalked(writer.id) ? 'dialogue' : 'script', menus, locals: [], said: this.saidBy(by) };
    for (const w of this.recentOwnLocals.get(writer.charId) ?? []) this.keepLocal(step, w);
    g.missed.push(step);
    log('info', 'quest.party_step_waits', { questId, index: idx, from: writer.name, to: g.name });
  }

  private *missedOf(writer: string): Generator<MissedStep> {
    for (const from of [this.gone, this.atDoor]) for (const g of from.values()) for (const s of g.missed) if (s.writer.charId === writer) yield s;
  }

  private keepLocal(s: MissedStep, w: OwnLocal): void {
    const names = this.ctx.stageLocals?.(s.questId.toLowerCase(), s.idx) ?? [];
    const by = names.find((n) => creditWants(new Set([n.toLowerCase()]), w.lower, w.ref.key));
    if (by !== undefined && s.locals.length < 32 && Math.abs(w.at - s.at) <= (by.includes('@') && w.at > s.at ? LOCAL_CREDIT_BOX_MS : LOCAL_CREDIT_MS)) s.locals.push(w);
  }

  // Finding 2529: WHAT WAITS FOR A FRIEND OUTLIVES THE SERVER. The steps taken beside a friend whose page was loading, and the values of the writer's
  // script a credited friend still waits for (finding 1270: up to ten minutes, while a message box is open), were in memory only. A second
  // restart before they were back, and by the rule 'adjacent' the quest went on without them for good. Written when it changes (the two-second
  // pass) and at the stop, so a killed server leaves it as well. What was read stays there until that pass has written what still waits:
  // a server that ended while it was starting took the steps with it.
  private waitingWas: string | undefined = ''; // undefined: the last server's file is still there
  saveWaiting(path: string, now = Date.now()): number {
    const steps = [...this.gone].filter(([, g]) => g.missed.length > 0 && now - g.at <= Quests.MISSED_KEPT_MS).map(([accountKey, g]) => ({ accountKey, charId: g.charId, name: g.name, cellKey: g.cellKey,
      missed: g.missed.map(onPaper) }));
    for (const [c, w] of this.atDoor) if (w.held !== undefined && now - w.held > Quests.MISSED_KEPT_MS) this.atDoor.delete(c); // never came back
    const door = [...this.atDoor.values()].filter((w) => w.missed.length > 0).map((w) => ({ accountKey: w.accountKey, charId: w.charId, name: w.name, missed: w.missed.map(onPaper) }));
    const locals = [...this.pendingLocalCredit].map(([writer, l]) => [writer, l.filter((p) => p.until >= now).map((p) => ({ ...p, names: [...p.names] }))] as const).filter(([, l]) => l.length > 0);
    const n = steps.length + locals.length + door.length, text = n > 0 ? JSON.stringify({ steps, locals, door }) : '';
    if (text === this.waitingWas) return n;
    if (n === 0) { try { unlinkSync(path); } catch { /* none */ } }
    else { // whole, or the one before
      writeFileSync(`${path}.new`, `{"v":1,"at":${now},${text.slice(1)}`, { mode: 0o600 });
      renameSync(`${path}.new`, path);
    }
    this.waitingWas = text;
    return n;
  }
  /** After expectBack: whom the last server saw playing is known. */
  loadWaiting(path: string, now = Date.now()): number {
    if (!existsSync(path)) return 0;
    let n = 0;
    try {
      const f = JSON.parse(readFileSync(path, 'utf8')) as { v?: unknown; at: number; steps: (Omit<Gone, 'at' | 'missed'> & { accountKey: string; missed: PaperStep[] })[];
        locals: [string, { names: string[]; charId: string; until: number }[]][]; door?: { accountKey: string; charId: string; name: string; missed: PaperStep[] }[] };
      if (f.v === 1 && now - f.at <= Quests.MISSED_KEPT_MS) {
        for (const g of f.steps) {
          const were = this.gone.get(g.accountKey);
          if (were && were.charId !== g.charId) continue; // they played another character since
          const missed = g.missed.map(offPaper);
          this.gone.set(g.accountKey, { charId: g.charId, name: g.name, cellKey: were?.cellKey ?? g.cellKey, lastActivityAt: now + Quests.RESTART_LOAD_MS, at: now, missed });
          n += missed.length;
        }
        for (const w of f.door ?? []) { // finding 2592
          const were = this.gone.get(w.accountKey);
          if (were && were.charId !== w.charId) continue;
          if (!were) this.gone.set(w.accountKey, { charId: w.charId, name: w.name, lastActivityAt: now + Quests.RESTART_LOAD_MS, at: now, missed: [] });
          this.atDoor.set(w.charId, { ...w, missed: w.missed.map(offPaper), held: now, restored: true });
          n += w.missed.length;
        }
        for (const [writer, l] of f.locals) this.pendingLocalCredit.set(writer, l.filter((p) => p.until >= now).map((p) => ({ ...p, names: new Set(p.names) })));
      }
    } catch (err) { log('warn', 'quests.waiting_unread', { error: String(err) }); }
    this.waitingWas = undefined;
    return n;
  }

  /** They are in the world again: what they missed comes when their page is up. */
  onCharacterBack(player: Player): void {
    const g = this.gone.get(player.accountKey);
    if (!g || player.system === true) return;
    const now = Date.now(), door = this.atDoor.get(g.charId)?.held !== undefined;
    if (player.bot === true || player.inChargen === true || g.charId !== player.charId || now - g.at > Quests.MISSED_KEPT_MS
      || (g.missed.length === 0 && !door && now - g.at > PARTY_CREDIT_AFK_MS && !presentForCredit(g, now))) { this.gone.delete(player.accountKey); if (door) this.atDoor.delete(g.charId); return; }
    player.lastActivityAt ??= Math.min(now, Math.max(g.lastInputAt ?? 0, g.lastActivityAt ?? 0)); // at the keyboard as before, until the first key
    const land = (): void => void guardedTimeout('missed_steps', () => { if (player.inWorld && player.cellKey === undefined) { land(); return; }
      if (player.inWorld) this.arrived(player); // finding 2592: a page that resumes in its own cell changes none
      this.creditMissed(player); }, Quests.MISSED_AFTER_MS).unref();
    land();
  }

  creditMissed(m: Player): void {
    const g = this.gone.get(m.accountKey);
    if (!g || !m.inWorld || g.charId !== m.charId) return;
    this.gone.delete(m.accountKey);
    if (Date.now() - g.at > Quests.MISSED_KEPT_MS) return;
    for (const s of g.missed) this.creditMember(s.writer, m, s.questId, s.idx, s.speaker, s.writerWas, s);
    if (g.missed.length > 0) this.ctx.stepsCaughtUp?.(m);
  }

  /** `late`: the step waited for them (finding 1560). */
  private creditMember(player: Player, m: Player, questId: string, idx: number, speaker?: string, writerWas?: number, late?: MissedStep): void {
    {
      const have = this.ctx.players.getCached(m.charId)?.journal?.[questId];
      if (have === undefined || have >= idx) { this.ctx.helperReward?.(player, m, questId, idx); return; } // OT3-91
      // OT3-1063 (finding 093): an ending is each character's own. A member who already finished
      // the quest on one ending is never moved to another ending (CO_Choice 40, Falco, is below 50, Carnius: "only
      // forward" alone flipped them to the friend's side and set their ColonySide 2), and a stage
      // that is a choice (CO_Choice 40/50) is never made for a member who has not made it.
      const ql = questId.toLowerCase();
      // OT3-1063 (finding 094): a member on one answer of a dialogue Choice (MV_InnocentAshlanders 80, refused the
      // hides) is never moved to the friend's other answer (85, accepted), and an ending that goes on to a later
      // one by its own script (BM_WolfGiver 110 -> 120) is not two endings.
      const endToEnd = this.ctx.finishingStage?.(ql, have) === true && this.ctx.finishingStage?.(ql, idx) === true && this.ctx.endingContinues?.(ql, have, idx) !== true;
      if (endToEnd || this.ctx.choiceStage?.(ql, idx) === true || this.ctx.choiceBetween?.(ql, have, idx) === true) {
        log('info', 'quest.party_credit_choice', { questId, index: idx, have, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // Finding 1272: a stage of one side of the story is not for a friend on the other. Two friends built Raven Rock
      // side by side, one for Falco and one for Carnius: Carnius's word on the grove (CO_10 110) moved Falco's friend past
      // the 100 his next line asks for, and their Factor line was over.
      if (!this.onSideOf(m, ql, idx)) {
        log('info', 'quest.party_credit_side', { questId, index: idx, have, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // OT3-1063 (finding 108): a dream is the sleeper's own (Sleepers' A1_Dreams 1-15, the Wild
      // Hunt's BM_WildHunt 20). A friend awake beside them was moved past their own dream, which
      // then never came: each is a one-time message the script shows only below that stage.
      if (this.ctx.dreamStage?.(ql, idx) === true) {
        log('info', 'quest.party_credit_dream', { questId, index: idx, have, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // OT3-1063 (finding 110): a stage written only behind a test of the writer's own body (PCWerewolf,
      // PCVampire, IsWerewolf: Lycanthropycure's BM_Lycanthropycure 20, Molag Bal's MS_VampireCure 50,
      // the werewolf dreams, the clan stages) is the writer's own cure or transformation. Credited, the
      // friend's journal moved on while their own PCWerewolf/PCVampire (never credited) stayed, so their
      // own cure never came (the scroll runs only below 20).
      if (this.ctx.bodyStage?.(ql, idx) === true) {
        log('info', 'quest.party_credit_body', { questId, index: idx, have, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // OT3-1063 (finding 111, OT3-1568): a stage written by a line that also moves the writer (Almalexia's
      // "must be stopped": Journal TR_SothaSil 20 + StartScript SothaSilTeleport, the only way into the
      // Clockwork City, offered only at TR_SothaSil == 10). Credited, the friend stayed behind with a
      // journal past the offer and could never make the trip. It stays theirs to take.
      if (this.ctx.journeyStage?.(ql, idx) === true) {
        log('info', 'quest.party_credit_journey', { questId, index: idx, have, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // Finding 1851: a stage that says the writer went wrong, by a word, a refusal or by being seen (the vow of
      // silence broken, Azura's wager disturbed). Since 471 a friend in step was handed it, and their own quest was
      // lost by somebody else's mistake. Unlike the stages above it is no step: a later stage passes over it.
      if (this.ctx.slipStage?.(ql, idx) === true) {
        log('info', 'quest.party_credit_slip', { questId, index: idx, have, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // Finding 2371: a writ's target is dead, and whose crime it was is each one's own. The killer somebody saw stands at 80 (75: one
      // of two), and a guard asks for exactly 80, or the 100 that is paid on it, before he honours the writ. The friend who only stood
      // there writes 90 (85) from the same script, and it was the killer's too: no pardon, 1000 gold or jail, and at 85 the 80 of
      // the second death came too late. The friend's page may also be the first to say it: the simulator has told us of the crime by
      // then (finding 398), and the killer's own page writes their stage. Both finish from where they stand (80 -> 100, 90 -> 110 or 100).
      if (ql.startsWith('mt_writ') && (idx === 85 || idx === 90) && (have === 75 || have === 80 || (have < 75 && this.crimeJustSeen(m)))) {
        log('info', 'quest.party_credit_crime', { questId, index: idx, have, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // OT3-1063 (finding 504): a stage whose lines give different things, by the answer or by the character
      // (Foe-Grinder or Foe-Quern for IC29_Crusher 50, the spell of IC2_Muck 15). Credit can hand on neither,
      // and past the stage the line is gone: the friend finished the quest with nothing. It stays theirs to take.
      if (this.ctx.pickStage?.(ql, idx) === true) {
        log('info', 'quest.party_credit_pick', { questId, index: idx, have, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // Finding 468: a stage a day timer writes (ColonyTimer's Colony_update 20-70) comes from the member's own
      // timer when their character runs it. The friend's earlier day also carried its ColonyState along, past
      // the one their open Factor quest asks for (CO_3 starts only at 3), and closed the line for good.
      const timer = this.ctx.clockStage?.(ql, idx);
      // Finding 1290: '*' is a deadline an NPC's own script keeps (the Ristaag's morning), which every engine runs.
      if (timer !== undefined && (timer === '*' || (this.ctx.players.getCached(m.charId)?.scripts ?? []).includes(timer))) {
        log('info', 'quest.party_credit_clock', { questId, index: idx, have, script: timer, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // OT3-1063 (finding 112): under 'any', a jump over a stage the friend must take themselves (a
      // dream, a body-state stage, a journey, an ending choice: the skips above) is refused like that
      // stage would be. TR_SothaSil 10 -> 50 crossed the Clockwork City trip (20) the rule above keeps
      // theirs, and they were left in Mournhold past it. 'adjacent' already refuses every jump.
      const own = this.ownStagesCrossed(m, ql, have, idx);
      if (own.length > 0) {
        log('info', 'quest.party_credit_crosses_own', { questId, index: idx, have, own, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // Finding 473: in step with the writer (471), but the writer went past one ending to another answer's (MS_BattleBots1
      // 20 -> 90, the wager declined; 60 is the wager). An ending is each character's own (093): theirs is still open.
      if ((this.ctx.partyCreditRule?.() ?? 'any') === 'adjacent' && writerWas !== undefined && have >= writerWas
        && this.stagesBetween(ql, have, idx).some((s) => this.ctx.otherEnding?.(ql, s, idx) === true)) {
        log('info', 'quest.party_credit_choice', { questId, index: idx, have, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // Finding 1856: two roads of one quest, numbered through each other. The friend who has brought Hannat home (MS_Hannat 60,
      // his father's thanks still to come) was moved to 110, dead on the way, by a writer who set out later and lost him.
      // A writer who stood where the friend stands is on the friend's own road, whatever the tables say.
      if (have !== writerWas && this.ctx.otherRoad?.(ql, have, idx) === true) {
        log('info', 'quest.party_credit_road', { questId, index: idx, have, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // Finding 2292: a stage only a woman's (or a man's) story goes on from. Maurrie sends a woman to Barnand Erelie (MV_VictimRomance
      // 100) and a man to Emusette Bracques (105): the man credited with 100 found that Barnand had nothing to say to him, and
      // could not give Maurrie the note again. He stays where he is, with his own note to give.
      const sex = this.ctx.sexStage?.(ql, idx), look = sex && this.ctx.players.getCached(m.charId)?.appearance;
      if (look && look.isMale !== (sex === 'male')) {
        log('info', 'quest.party_credit_sex', { questId, index: idx, have, asks: sex, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      // Finding 1604: a player alone gets to this step only through the other quest, which it shuts (Tharsten only says goodbye from BM_Draugr
      // 100 on, and BM_CariusGone 100 is his word). It is theirs to take, when they like.
      const first = this.heldFor(m, ql, idx);
      if (first !== undefined) {
        log('info', 'quest.party_credit_held', { questId, index: idx, have, first, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        return;
      }
      const gap = this.creditGap(m, questId, have, idx, writerWas);
      if (gap.length > 0) {
        log('info', 'quest.party_credit_gap', { questId, index: idx, have, skipped: gap, from: player.name, to: m.name });
        this.ctx.helperReward?.(player, m, questId, idx);
        const title = this.ctx.questName?.(questId); // finding 2868: the name the journal has, never the file's own ("MS_Performers")
        m.peer.sendEvent('ChatMessage', serverLine(title ? msg('srv.party.quest_behind', { quest: title }) : msg('srv.party.quest_behind_unnamed')));
        return;
      }
      // OT3-1063 (finding 085): the topics the writer's dialogue added with this stage (EB_Express
      // 20's "delivery for Llaalam Dredil"). The member did not hear that dialogue, so without them
      // the journal sends them to someone who has nothing to say about it.
      const topics = this.ctx.stageTopics?.(questId.toLowerCase(), idx) ?? [];
      // OT3-1063 (finding 087): the story globals the stage's writer sets with it (BM_Smugglers
      // 30's LuciusChosen, TR_Blade 60's BladeFix): the dialogue after the stage filters on them.
      const globals = this.creditGlobals(player, m, questId, idx);
      const road = this.roadFor(player, writerWas, m, have ?? 0, questId, idx); // finding 2744
      // Finding 558: the places the line marks on the map: the member stood beside it, and is not told again.
      const maps = this.ctx.stageMaps?.(ql, idx) ?? [];
      this.ctx.players.update(m.charId, (doc) => {
        (doc.journal ??= {})[questId] = idx;
        this.logEntry(doc, questId, idx, speaker);
        if (topics.length > 0) {
          const set = new Set(doc.topics ?? []);
          for (const t of topics) set.add(t);
          doc.topics = [...set].slice(-MAX_TOPICS);
        }
        if (maps.length > 0) addShown(doc, maps);
        for (const [name, value] of globals) putDocGlobal((doc.globals ??= {}), name, value);
      }, 'now');
      m.peer.sendEvent('JournalEntry', { questId, index: idx, ...(speaker ? { actor: speaker } : {}) });
      // Finding 1001: who the stage shows is shown in the member's own world too, as for the writer (journal, OT3-676/681).
      this.ctx.stageReached?.(m, questId, idx, late?.how ?? (this.talkingOrJustTalked(player.id) ? 'dialogue' : 'script'), 'credit');
      this.creditMenu(player, m, ql, idx, late?.menus);
      if (topics.length > 0) {
        m.peer.sendEvent('TopicsLearned', { topics: [...topics] });
        // Logged so a run can tell "never sent" from "sent, not applied" (s1552 on f694ab05 could not).
        log('info', 'quest.party_credit_topics', { questId, index: idx, to: m.name, topics: [...topics] });
      }
      if (maps.length > 0) {
        m.peer.sendEvent('MapShown', { names: [...maps] });
        log('info', 'quest.party_credit_maps', { questId, index: idx, to: m.name, maps: [...maps] });
      }
      for (const [name, value] of globals) m.peer.sendEvent('GlobalVarUpdate', { name, value });
      if (globals.length > 0) log('info', 'quest.party_credit_globals', { questId, index: idx, to: m.name, globals: Object.fromEntries(globals) });
      this.creditStanding(m, questId, idx, road);
      // OT3-1063 (finding 095): the items the stage's dialogue hands over (B8_MeetVivec 50's
      // Wraithguard). The member's journal is past the line that gives them, so without this a
      // quest item was lost for good (no Wraithguard: the main quest could not be finished).
      // OT3-1063 (finding 096): once per writer and item. One line can write several stages
      // (Athyn Sarethi's Hortator package writes B5_RedoranHort 50 and B8_MeetVivec 1: two credits,
      // one ring), and a quest whose journal may move back is credited again: the ledger on the
      // member's doc keeps each line's item to the one copy the line itself gives.
      // Finding 1620: Trebonius still takes the friend's own copy of the book, and pays them for it. Paid with the credit as well,
      // they had what one person gets twice. Who has nothing to hand in is paid here, once: not for Odral's deed again when a
      // friend sells theirs to the other traitor (HH_ReplaceDocs 50, then 55).
      const due = Object.entries(this.ctx.stageHandIn?.(ql, idx) ?? {});
      const theirs = due.length > 0 && due.every(([item, n]) => this.packHolds(m.charId, item) >= n);
      if (theirs) log('info', 'quest.party_credit_own_hand_in', { questId, index: idx, to: m.name, items: due.map(([item]) => item) });
      const paid = !theirs && due.length > 0 && (this.ctx.players.getCached(m.charId)?.journalLog ?? []).some((e) => e.q.toLowerCase() === ql && e.i !== idx
        && due.some(([item]) => this.ctx.stageHandIn?.(ql, e.i)?.[item] !== undefined));
      if (paid) log('info', 'quest.party_credit_paid_before', { questId, index: idx, to: m.name });
      for (const [item, count] of theirs || paid ? [] : this.lineItems(m, questId, idx)) {
        this.ctx.creditItem?.(m, item, count, questId, idx, true);
        log('info', 'quest.party_credit_item', { questId, index: idx, to: m.name, item, count });
      }
      this.carried.credited(player, m, ql, idx); // finding 2685
      // Finding 1601: the leader had searched the healer's body, the line took the body away (MS_WhiteGuar 70), and the last
      // line asks for the amulet that was on it. A friend who had not searched it could never finish.
      for (const item of this.ctx.stageFound?.(ql, idx) ?? []) {
        if (this.packHolds(m.charId, item) > 0) continue;
        this.ctx.creditItem?.(m, item, 1, questId, idx);
        log('info', 'quest.party_credit_found', { questId, index: idx, to: m.name, item });
      }
      // Finding 1800: the leader had killed the Orcs' chief while the friend waited at the farm, and Alof's thanks (FG_AlofsFarm
      // 50) reached both. Eydis pays by the same count, so she gave the friend the order once more.
      const fell = Object.entries(this.ctx.stageFell?.(ql, idx) ?? {});
      for (const [who, n] of fell) this.creditFell(m, who, n);
      if (fell.length > 0) log('info', 'quest.party_credit_fell', { questId, index: idx, to: m.name, fell: Object.fromEntries(fell) });
      // OT3-1063 (finding 109): the spells the line gives or takes with the stage. Divayth Fyr's potion
      // (A2_3_CorprusCure 50) is the only cure for Corprus: a member moved past it by a friend's drink
      // got the journal's "cured" and kept the disease for good (his potion topic says "It worked" from 50).
      const sp = this.ctx.stageSpells?.(ql, idx);
      if (sp && (sp.add.length > 0 || sp.remove.length > 0)) {
        this.ctx.creditSpells?.(m, sp.add, sp.remove, questId, idx);
        log('info', 'quest.party_credit_spells', { questId, index: idx, to: m.name, add: [...sp.add], remove: [...sp.remove] });
      }
      this.creditRaise(m, questId, idx, true, this.talkingOrJustTalked(m.id), road?.raises); // finding 736; held: finding 2220
      this.creditViews(m, questId, idx);
      if (!theirs && !paid) this.creditLiking(m, questId, idx, late ? late.said : this.saidBy(player)); // finding 2686
      // Finding 1000: EndGame ran on the writer's engine only, and a script's sky is the character's own: the friend's
      // journal said the Blight was over and the blight storms over Red Mountain never ended for them.
      const sky = this.ctx.stageSky?.(ql, idx);
      if (sky && sky.length > 0) {
        this.ctx.creditSky?.(m, sky);
        log('info', 'quest.party_credit_sky', { questId, index: idx, to: m.name, regions: sky.map((r) => r.region) });
      }
      // OT3-1063 (finding 096): the speaker's locals that stop the item line from playing twice
      // (Baladas's givenReward): the writer's own write of them goes onto the member too.
      const locals = theirs ? [] : this.ctx.stageLocals?.(ql, idx) ?? []; // 1620: the line has to stay open to them
      if (locals.length > 0) this.creditLocals(player, m, locals, late);
      // OT3-1063 (finding 097): the quest-driver scripts the writer starts with the stage (MoonAndStar's
      // All_Hortator and All_Nerevarine: they write B8_All_Hortator 50 once the three Houses have named
      // the character; the stronghold timers that build it). Never run for the member, their quest never
      // moved on. They run on the member's own engine and are kept on their character (backlog 219).
      const scripts = this.ctx.stageScripts?.(ql, idx) ?? [];
      if (scripts.length > 0) {
        this.ctx.players.update(m.charId, (doc) => {
          const set = new Set(doc.scripts ?? []);
          for (const s of scripts) set.add(s);
          doc.scripts = [...set].slice(0, MAX_SCRIPTS);
        }, 'now');
        for (const script of scripts) m.peer.sendEvent('ClientScriptStart', { script });
        log('info', 'quest.party_credit_scripts', { questId, index: idx, to: m.name, scripts: [...scripts] });
      }
      log('info', 'quest.party_credit', { questId, index: idx, from: player.name, to: m.name });
    }
  }

  /** Finding 1800: at least `n` dead of `who` on this character's own count. */
  private creditFell(m: Player, who: string, n: number): void {
    const kills = this.ctx.players.getCached(m.charId)?.kills ?? {};
    const id = Object.keys(kills).find((k) => k.toLowerCase() === who) ?? who;
    if ((kills[id] ?? 0) >= n) return;
    this.ctx.players.update(m.charId, (doc) => { (doc.kills ??= {})[id] = n; }, 'now');
    m.peer.sendEvent('WorldKillCount', { refId: id, count: n });
  }

  /** The items a stage's line gives that this character has not had from that line (finding 096); noted as given. */
  private lineItems(p: Player, questId: string, idx: number): Array<[string, number]> {
    const q = questId.toLowerCase();
    const items = Object.entries(this.ctx.stageItems?.(q, idx) ?? {});
    if (items.length === 0) return [];
    const writers = this.ctx.stageWriters?.(q, idx)?.filter((w) => w.length > 0) ?? [];
    const keys = writers.length > 0 ? writers : [`stage:${q}:${idx}`];
    const had = new Set(this.ctx.players.getCached(p.charId)?.creditedItems ?? []);
    const give: Array<[string, number]> = [];
    for (const [item, count] of items) {
      if (keys.some((k) => had.has(`${k}|${item}`))) {
        log('info', 'quest.party_credit_item_had', { questId, index: idx, to: p.name, item });
        continue;
      }
      for (const k of keys) had.add(`${k}|${item}`);
      give.push([item, count]);
    }
    if (give.length > 0) this.ctx.players.update(p.charId, (doc) => { doc.creditedItems = [...had].slice(-MAX_CREDITED_ITEMS); }); // on disk with the debt: creditItem or oweLineItem writes the row (finding 1161)
    return give;
  }

  /** Finding 736: the reputation or the skill the line gives (A2_6_Incarnate 50's +5), once per line, on the ledger the
   *  items use (096): Athyn Sarethi's one line writes B5_RedoranHort 50 and B8_MeetVivec 1, and the page may close (and
   *  the second stage be replayed by the next one) between the two. */
  private creditRaise(p: Player, questId: string, idx: number, told: boolean, hold = false, road?: Readonly<Record<string, number>>): void {
    const q = questId.toLowerCase();
    const all = this.ctx.stageRaises?.(q, idx), raises: Record<string, number> = { ...all };
    for (const [k, n] of Object.entries(road ?? {})) raises[k] = Math.max(raises[k] ?? 0, n); // finding 2744
    if (Object.keys(raises).length === 0) return;
    const writers = this.ctx.stageWriters?.(q, idx)?.filter((w) => w.length > 0) ?? [];
    const keys = (writers.length > 0 ? writers : [`stage:${q}:${idx}`]).map((w) => `${w}|raise`);
    if (keys.some((k) => this.ctx.players.getCached(p.charId)?.creditedItems?.includes(k))) return;
    this.ctx.players.update(p.charId, (doc) => { doc.creditedItems = [...(doc.creditedItems ?? []), ...keys].slice(-MAX_CREDITED_ITEMS); }, 'now');
    this.ctx.creditRaises?.(p, raises, told, questId, idx, hold);
  }

  /** Finding 2745: what the stage's line changes between two factions, on the friend's own record too, once, and told to their page. */
  private creditViews(m: Player, questId: string, idx: number): void {
    const q = questId.toLowerCase(), lines = this.ctx.stageViews?.(q, idx), doc = this.ctx.players.getCached(m.charId), key = `views:${q}:${idx}`;
    if (!lines || !doc || doc.creditedItems?.includes(key)) return;
    const views = creditedViews(lines, (f) => (doc.factions?.[f]?.rank ?? 0) >= 1, doc.factionReactions ?? {});
    if (Object.keys(views).length === 0) return;
    this.ctx.players.update(m.charId, (d) => {
      d.creditedItems = [...(d.creditedItems ?? []), key].slice(-MAX_CREDITED_ITEMS);
      d.factionReactions = { ...(d.factionReactions ?? {}), ...views };
    }, 'now');
    m.peer.sendEvent('FactionViews', { list: Object.entries(views).map(([k, v]) => { const [a, b] = k.split('|') as [string, string]; return { a, b, v }; }) });
    log('info', 'quest.party_credit_views', { questId, index: idx, to: m.name, views });
  }

  /** Whose line it can be that this player reports now (speakersOf), and the cell they talk in. */
  private saidBy(player: Player): { key: string; cellKey: string } | undefined {
    const [key] = this.speakersOf(player.id);
    const cellKey = key !== undefined && player.lastTalkKey === key ? player.lastTalkCell : undefined;
    return key !== undefined && cellKey !== undefined ? { key, cellKey } : undefined;
  }

  /** Finding 2686: WHO SAYS THE LINE LIKES THE PLAYER MORE FOR IT, and a friend credited with the stage as much (nearly every
   *  contract's last line: +5 to +15, the speaker's). They have done it too, and are past the line. Once per line, on the ledger the
   *  items use (096). Kept like what their own talks change, on top of it; a talk of theirs that is open with the same person
   *  began that much lower than what it will tell (OT3-446 measures from there). */
  private creditLiking(m: Player, questId: string, idx: number, by: { key: string; cellKey: string } | undefined): void {
    const q = questId.toLowerCase(), n = this.ctx.stageLikes?.(q, idx), ref = by && parseRefKey(by.key);
    if (!n || !by || ref?.kind !== 'ref') return;
    const writers = this.ctx.stageWriters?.(q, idx)?.filter((w) => w.length > 0) ?? [];
    const keys = (writers.length > 0 ? writers : [`stage:${q}:${idx}`]).map((w) => `${w}|like`);
    const doc = this.ctx.players.getCached(m.charId), had = doc?.dispositions?.[ref.key];
    if (keys.some((k) => doc?.creditedItems?.includes(k))) return;
    this.ctx.players.update(m.charId, (d) => { d.creditedItems = [...(d.creditedItems ?? []), ...keys].slice(-MAX_CREDITED_ITEMS); });
    const mod = Math.min(100, ((had && (had.m ?? this.modOf(ref.key, had.d))) ?? 0) + n);
    const d = Math.max(0, Math.min(100, Math.round((this.sharedDispositionOf?.(ref.key) ?? 50) + mod)));
    this.notePersonalDisposition(m, ref, by.cellKey, d, mod);
    const talk = this.talkStarts.get(recentKey(ref.key, m.id));
    if (talk?.m !== undefined) talk.m += n;
    if (m.inWorld && cellsVisible(m.cellKey, by.cellKey)) this.tellOwnDisposition(m, ref, by.cellKey, { d, m: mod });
    log('info', 'quest.party_credit_liking', { questId, index: idx, to: m.name, by: ref.key, add: n, mod });
  }

  /** OT3-1063 (finding 112): the stages strictly between `have` and `idx` that party credit never
   *  hands a member (dream 108, body 110, journey 111, ending choice 093), whatever the rule. The other
   *  arm of the same if/else as idx (OT3-1463) is not crossed. Under 'adjacent' creditGap already
   *  refuses any stage in between; this keeps the skips from being jumped under 'any'. */
  private ownStagesCrossed(m: Player, q: string, have: number, idx: number): number[] {
    if ((this.ctx.partyCreditRule?.() ?? 'any') === 'adjacent') return []; // creditGap refuses it (and says why)
    return this.stagesBetween(q, have, idx).filter((s) => this.ownStage(q, s) || this.heldFor(m, q, s) !== undefined);
  }

  /** The stages strictly between `have` and `idx`. OT3-1463: a stage the content writes INSTEAD of
   *  idx (the other arm of the same if/else) is not between them: A's unseen kill (90) never passed
   *  through the seen kill (80). Finding 503: nor is one nothing in the game writes (TT_Hassour 50). */
  private stagesBetween(q: string, have: number, idx: number): number[] {
    return (this.ctx.questStages?.(q) ?? []).filter((s) => s > have && s < idx && this.ctx.alternativeStages?.(q, s, idx) !== true
      && this.ctx.unwrittenStage?.(q, s) !== true);
  }

  /** A stage no friend is ever handed: a dream (108), a body-state stage (110), a journey (111), an ending choice (093),
   *  a reward that differs by answer or by character (504). */
  private ownStage(q: string, s: number): boolean {
    return this.ctx.dreamStage?.(q, s) === true || this.ctx.bodyStage?.(q, s) === true
      || this.ctx.journeyStage?.(q, s) === true || this.ctx.choiceStage?.(q, s) === true || this.ctx.pickStage?.(q, s) === true;
  }

  /** OT3-278: the stages strictly between `have` and `idx` the 'adjacent' rule would skip
   *  (empty = may be credited). 'any', or no stage table for the quest, skips nothing.
   *  Finding 471 (OT3-1960): `writerWas` is the stage the writer stood at. A member there or past it
   *  misses nothing the writer did: the stages between are the quest's other route (TR_Bamz 15/17 on
   *  12 -> 50) or an optional step. Only a stage that is always the member's own still stops them.
   *  `writerWas` undefined: the writer never had the quest, which proves nothing, so every stage between counts. */
  private creditGap(m: Player, questId: string, have: number, idx: number, writerWas?: number): number[] {
    if ((this.ctx.partyCreditRule?.() ?? 'any') !== 'adjacent') return [];
    const q = questId.toLowerCase();
    const between = this.stagesBetween(q, have, idx);
    return writerWas !== undefined && have >= writerWas ? between.filter((s) => this.ownStage(q, s) || this.heldFor(m, q, s) !== undefined) : between;
  }

  /** Finding 1604: the steps that shut another quest, and the stage of that quest at which nothing is lost any more: in all three games
   *  these two (docs/sp-with-friends/1604-lost-by-credit-alone.md says how they were searched for), and Adusamsi's goodbye (OT3-3430): to whoever has it
   *  before Lalatia sent them she never speaks of that errand. */
  private static readonly HELD_BY: Readonly<Record<string, readonly [quest: string, past: number]>> = { 'bm_draugr:100': ['bm_cariusgone', 100], 'bm_cursedcaptain:40': ['bm_sadseer', 40],
    'ic27_oracle_a:40': ['ic27_oracle', 1], 'ic27_oracle_a:45': ['ic27_oracle', 1], 'ic27_oracle_a:50': ['ic27_oracle', 1] };
  /** The other quest `m` has to be through before a friend's stage `s` of `q` is theirs too, if any. */
  heldFor(m: Pick<Player, 'charId'>, q: string, s: number): string | undefined {
    const held = this.ctx.partyHoldSteps?.() === true ? Quests.HELD_BY[`${q}:${s}`] : undefined;
    if (!held) return undefined;
    const at = Object.entries(this.ctx.players.getCached(m.charId)?.journal ?? {}).find(([id]) => id.toLowerCase() === held[0])?.[1] ?? 0;
    return at < held[1] ? held[0] : undefined;
  }

  // The join-time replay window: JournalSync was sent this long ago at most. Echoes of its
  // replayed log arrive a frame or so after the client applies it; a slow boot applies late.
  static REPLAY_WINDOW_MS = 15_000;
  private inReplayWindow(player: Player): boolean {
    return player.journalSyncAt !== undefined && Date.now() - player.journalSyncAt <= Quests.REPLAY_WINDOW_MS;
  }

  // Backlog 257: the dated, ordered log behind the questId->index map. One line per entry
  // the engine would keep (Journal::addEntry ignores a repeat of the same stage).
  // OT3-1063 (finding 011): `speaker`, the NPC whose dialogue wrote it (speakerArg), kept as `n`.
  // OT3-1063 finding 100: dated on the CHARACTER's calendar (the world's plus the part of their rest
  // offset their clock applies, as their engine dated it live), not the world's: a relog rebuilt a
  // friend's journal 30 days earlier than it read before, after the entries earned before the rest.
  private logEntry(doc: { journalLog?: JournalLogEntry[]; timeOffsetHours?: number; awayHours?: number }, q: string, i: number, speaker?: string): void {
    const w = this.ctx.cells.worldM7().time;
    const off = this.ctx.clockOffsetOf?.(ownHours(doc)) ?? 0; // finding 748: less the days away
    const t = off !== 0 ? calendarAfter(w, off) : w;
    const logList = (doc.journalLog ??= []);
    if (logList.some((e) => e.q === q && e.i === i)) return;
    logList.push({ q, i, d: daysPassed(t), m: t.month, dm: t.day, ...(speaker ? { n: speaker } : {}) });
    if (logList.length > MAX_JOURNAL_LOG) logList.splice(0, logList.length - MAX_JOURNAL_LOG);
  }

  // The old creditParty (instance-owned model) is gone; OT3-90's creditParty above writes
  // only members' own journals, under the one-world model (OT3-31/51).

  // Full journal state for a joining client: the shared map, or their own in individual
  // mode. Always sent (an empty map is a valid, meaningful answer).
  // The bounty this world holds the player to, at join (players.ts `bounty` says why it is
  // not the doc's): the party's one record when crime is shared, else the player's own
  // (backlog 147: personal crime seeded a guest with the HOST's bounty; crime() below
  // only ever writes a personal bounty to the player's own doc, so read it from there).
  seedBounty(player: Player): void {
    player.bounty = this.ctx.players.getCached(player.charId)?.bounty ?? 0;
    delete player.bountyClaimed;
    delete player.bountyTold;
  }

  sendJournalSync(player: Player): void {
    this.seedBounty(player);
    // Each character reads its own log (OT3-51).
    const quests = { ...(this.ctx.players.getCached(player.charId)?.journal ?? {}) };
    // The dated log lives on the player's own doc (OT3-31: one world, no owner).
    const journalLog = (this.ctx.players.getCached(player.charId)?.journalLog ?? []).map((e) => ({ ...e }));
    const topics = [...(this.ctx.players.getCached(player.charId)?.topics ?? [])];
    // OT3-278 (state F4): the journal's Topics-tab entries, as INFO references.
    const heard = this.ctx.players.getCached(player.charId)?.topicLog ?? [];
    const topicLog = heard.slice(-TOPIC_LOG_TOLD).map((e) => ({ ...e }));
    const topicLogOlder = heard.length - topicLog.length;
    player.topicLogOwed = topicLogOlder > 0;
    player.journalSyncAt = Date.now(); // opens the replay window (journal() backlog 335)
    // OT3-278 (state F7): the faction reactions this character's scripts changed.
    const factionReactions = Object.entries(this.ctx.players.getCached(player.charId)?.factionReactions ?? {}).map(([k, v]) => {
      const [a, b] = k.split('|');
      return { a, b, v };
    });
    // OT3-454: which journal this is (the character and its revision). A client rejoining the
    // same one keeps the stages written while its last link was dying (quests.lua MP_JournalSync).
    const epoch = `${player.charId}:${this.ctx.players.getCached(player.charId)?.journalEpoch ?? ''}`;
    // OT3-278 outbox: the one-shot seq this state already includes. A client still holding an
    // un-acknowledged stage above it keeps its own for that quest instead of regressing to this.
    player.peer.sendEvent('JournalSync', { quests, journalLog, topics, epoch, ...(topicLog.length > 0 ? { topicLog } : {}),
      ...(topicLogOlder > 0 ? { topicLogOlder } : {}),
      ...(factionReactions.length > 0 ? { factionReactions } : {}),
      ...(player.oseqApplied !== undefined ? { oseq: player.oseqApplied } : {}) });
    if (player.system !== true) this.ctx.journalJoined?.(player); // OT3-676
  }

  // Finding 2674, the second half: C->S TopicLogGet {}: the answers older than the ones the sync brought, oldest first. Once a sync.
  private topicLogGet(player: Player): void {
    if (player.topicLogOwed !== true) return;
    player.topicLogOwed = false;
    const older = (this.ctx.players.getCached(player.charId)?.topicLog ?? []).slice(0, -TOPIC_LOG_TOLD).map((e) => ({ ...e }));
    sendInParts(this.ctx.roster, player, 'TopicLog', Array.from({ length: Math.max(1, Math.ceil(older.length / TOPIC_LOG_PER_PART)) },
      (_, i) => ({ list: older.slice(i * TOPIC_LOG_PER_PART, (i + 1) * TOPIC_LOG_PER_PART) })));
  }

  // ---------------------------------------------------------------- globals

  // Phase 4E: WHO OWNS AN MWSCRIPT WRITE. Under the one-peer model the peer runs every cell
  // script authoritatively -- but each client's engine runs its LOCAL COPY of the same
  // scripts on the same (puppeted) actors, so the same global or member variable gets
  // written twice, and character globals were last-writer-wins. The peer's write wins: a
  // client write to a name the peer wrote within INPUT_DRIVING_MS is dropped. Names the
  // peer never writes (dialogue-result scripts run only on the client that talked) are
  // untouched, so dialogue-driven quest state stays exactly as it was.
  //
  // THE REFUSED CLIENT IS TOLD (1.7.1). The drop was silent, and the client's diff cache
  // already held its own value as "sent", so its engine kept the losing value -- its Global
  // filters and script copies ran the other way -- until the next login. The winning value
  // goes back to the refused writer, which applies it like any relay and converges.
  // ponytail: "the peer wins" is wrong for a peer write from a script that reads Player --
  // on the peer that is the parked dummy (GetDistance player, GetItemCount on the dummy), so
  // the peer's value can be the dummy's answer, not the party's. Telling which script wrote a
  // global needs engine-side attribution (the interpreter's current script and whether it
  // touched the player ref); until then such a global converges to the peer's value.
  private peerGlobalAt = new Map<string, { at: number; value: number }>();
  private peerMemberAt = new Map<string, { at: number; value: number }>();
  private peerMemberWrites = 0;
  // OT3-319: cellKey|refKey -> the human who last touched that object's locals (their own
  // MemberVarUpdate, forwarded to the peer, or an ObjectActivated). A peer write to the same
  // object within MEMBER_CAUSE_MS is the peer's copy reacting to that character's action.
  private memberTouch = new Map<string, { id: number; charId: string; at: number; other?: boolean }>();
  static MEMBER_CAUSE_MS = 3_000;
  // OT3-278: cell|ref|name -> a human's last own write of that NPC local (the peer-echo rule).
  private humanMemberWrite = new Map<string, { id: number; at: number; value: number }>();
  // OT3-1063 (finding 096): a human's recent writes of NPC locals, and the credited members waiting
  // for the writer's write of a gating local (the result's Set may come before or after its Journal).
  // Both by character: a writer whose page closed on the message box comes back on a new connection (finding 1270).
  private recentOwnLocals = new Map<string, OwnLocal[]>();
  private pendingLocalCredit = new Map<string, Array<{ names: Set<string>; charId: string; until: number }>>();

  private noteOwnLocal(player: Player, cellKey: string, ref: ObjRef, name: string, value: number, body: JsLike, now: number): void {
    const lower = name.toLowerCase();
    const list = (this.recentOwnLocals.get(player.charId) ?? []).filter((w) => now - w.at <= LOCAL_CREDIT_MS);
    const own: OwnLocal = { cellKey, ref, name, lower, value, body, at: now };
    list.push(own);
    for (const s of this.missedOf(player.charId)) this.keepLocal(s, own); // finding 1560
    this.recentOwnLocals.set(player.charId, list.slice(-32));
    const pend = (this.pendingLocalCredit.get(player.charId) ?? []).filter((p) => p.until >= now);
    if (pend.length === 0) { this.pendingLocalCredit.delete(player.charId); return; }
    this.pendingLocalCredit.set(player.charId, pend);
    for (const p of pend) {
      if (!creditWants(p.names, lower, ref.key)) continue;
      const m = this.ctx.roster.inWorld().find((h) => h.system !== true && h.charId === p.charId);
      if (m) this.mirrorLocal(m, cellKey, ref, name, value, body);
      else { // finding 1270: their page closed meanwhile; it waits for them on their character
        this.storeCharMemberVar(p.charId, cellKey, ref, name, value, player.name);
        log('info', 'quest.party_credit_local', { to: p.charId, away: true, cellKey, ref: ref.key, name, value });
      }
      p.until = Math.min(p.until, now + LOCAL_CREDIT_MS); // finding 885: it came; what the writer does with the object later is theirs
    }
  }

  private creditLocals(writer: Player, m: Player, names: readonly string[], late?: MissedStep): void {
    if (m.bot === true) return;
    const now = late?.at ?? Date.now();
    const want = new Set(names.map((n) => n.toLowerCase()));
    const came = new Set<string>();
    for (const w of late?.locals ?? this.recentOwnLocals.get(writer.charId) ?? []) {
      if (now - w.at > LOCAL_CREDIT_MS || !creditWants(want, w.lower, w.ref.key)) continue;
      this.mirrorLocal(m, w.cellKey, w.ref, w.name, w.value, w.body);
      came.add(`${w.lower}@${w.ref.key.toLowerCase()}`);
    }
    const pend = (this.pendingLocalCredit.get(writer.charId) ?? []).filter((p) => p.until >= now);
    // One wait per name, so that one object's write ends its own wait only (finding 885).
    for (const n of want) pend.push({ names: new Set([n]), charId: m.charId, until: now + (n.includes('@') && !came.has(n) ? LOCAL_CREDIT_BOX_MS : LOCAL_CREDIT_MS) });
    this.pendingLocalCredit.set(writer.charId, pend.slice(-32));
    if (this.pendingLocalCredit.size > 1024) for (const [k, v] of this.pendingLocalCredit) if (v.every((p) => p.until < now)) this.pendingLocalCredit.delete(k);
    if (this.recentOwnLocals.size > 1024) for (const [k, v] of this.recentOwnLocals) if (v.every((x) => now - x.at > LOCAL_CREDIT_MS)) this.recentOwnLocals.delete(k);
  }

  /** The member's own copy of the speaker's local takes the writer's value: filed on their doc (replayed
   *  when the cell loads) and sent at once when they can see the cell. */
  private mirrorLocal(m: Player, cellKey: string, ref: ObjRef, name: string, value: number, body: JsLike): void {
    if (m.bot === true) return;
    if (this.ownMemberVar(m.charId, cellKey, ref.key, name) === value) { this.noteFiled(m.charId, ref, name, value); return; }
    this.storeCharMemberVar(m.charId, cellKey, ref, name, value, m.name);
    if (m.inWorld && m.inChargen !== true && cellsVisible(m.cellKey, cellKey)) m.peer.sendEvent('MemberVarUpdate', { ...(body as Record<string, JsLike>) });
    log('info', 'quest.party_credit_local', { to: m.name, cellKey, ref: ref.key, name, value });
  }

  private noteMemberTouch(player: Player, cellKey: string, refKey: string, now = Date.now()): void {
    if (player.system === true || player.bot === true || this.ctx.memberVarIsolation?.() !== true) return;
    const k = `${cellKey}|${refKey}`;
    const prev = this.memberTouch.get(k);
    // Two characters touching the same NPC inside the window: nobody's (the shared path).
    const other = prev !== undefined && prev.id !== player.id && now - prev.at <= Quests.MEMBER_CAUSE_MS;
    this.memberTouch.set(k, { id: player.id, charId: player.charId, at: now, ...(other ? { other: true } : {}) });
    if (this.memberTouch.size > 4096) for (const [kk, t] of this.memberTouch) if (now - t.at > Quests.MEMBER_CAUSE_MS) this.memberTouch.delete(kk);
  }
  private memberCauser(cellKey: string, refKey: string, now: number): Player | undefined {
    const t = this.memberTouch.get(`${cellKey}|${refKey}`);
    if (!t || t.other || now - t.at > Quests.MEMBER_CAUSE_MS) return undefined;
    const h = this.ctx.roster.get(t.id);
    return h && h.charId === t.charId && h.system !== true ? h : undefined;
  }
  private ownMemberVar(charId: string, cellKey: string, refKey: string, name: string): number | undefined {
    return this.ctx.players.getCached(charId)?.memberVars?.[cellKey]?.[refKey]?.[name];
  }

  /** OT3-565: a human adding a NEW id to a capped per-character map (journal/globals/factions). */
  private newKeyOverCap(player: Player, field: 'journal' | 'globals' | 'factions', key: string, cap: number, event: string): boolean {
    if (player.system === true || !player.charId) return false;
    const map = this.ctx.players.getCached(player.charId)?.[field] as Record<string, unknown> | undefined;
    if (!map || map[key] !== undefined || Object.keys(map).length < cap) return false;
    this.drop(player, event, `${field} full`);
    return true;
  }

  /** The character's stored value of a global, whatever case it was first written in. */
  /** OT3-877: the character's stored stage of `questId` (keys compared case-blind). */
  private storedStage(charId: string, questId: string): number | undefined {
    const j = this.ctx.players.getCached(charId)?.journal;
    if (!j) return undefined;
    if (j[questId] !== undefined) return j[questId];
    const lower = questId.toLowerCase();
    for (const k of Object.keys(j)) if (k.toLowerCase() === lower) return j[k];
    return undefined;
  }

  /** OT3-292 enforce: a bystander's OnDeath write is not theirs. true = refused: their engine goes
   *  back to their character's value (the same answer the peer-owned refusal gives).
   *  OT3-616: also when the character never stored one: its value is then the content's
   *  (global-defaults.json). Left alone, the bystander's engine kept the count (s223: B's
   *  ratskilled 0 -> 4 for A's four rats, each report refused), and the next write that WAS
   *  theirs carried it into their record: one rat of their own stored 5. */
  private refusedKillGlobal(player: Player, name: string, lower: string, value: number): boolean {
    const mine = this.storedGlobal(player.charId, name) ?? this.ctx.globalDefault?.(lower);
    if (!this.ctx.killEffects || this.ctx.killEffects.allowGlobal(player, lower)) {
      this.ctx.killEffects?.noteGlobal(player, lower, value - (mine ?? 0)); // finding 1554: a refused one counted nobody's death
      return false;
    }
    if (mine !== undefined) player.peer.sendEvent('GlobalVarUpdate', { name, value: mine });
    else log('info', 'quest.kill_global_uncorrected', { name, from: player.name });
    return true;
  }

  private storedGlobal(charId: string, name: string): number | undefined {
    const g = this.ctx.players.getCached(charId)?.globals;
    if (!g) return undefined;
    if (g[name] !== undefined) return g[name];
    const lower = name.toLowerCase();
    for (const k of Object.keys(g)) if (k.toLowerCase() === lower) return g[k];
    return undefined;
  }

  /** A character's own (not world-shared) global: into their record, and to the peer unless it is a
   *  quest's with the class table on. */
  private storeOwnGlobal(player: Player, name: string, value: number): void {
    const lower = name.toLowerCase();
    this.ctx.players.update(player.charId, (doc) => {
      putDocGlobal((doc.globals ??= {}), name, value); // OT3-800: one key per global, whatever its case
    });
    if (this.isStoryGlobal(lower)) return;
    for (const pr of this.ctx.allPeers?.() ?? [this.ctx.worldPeer?.()].filter((x): x is Player => x !== undefined)) pr.peer.sendEvent('GlobalVarUpdate', { name, value });
    // OT3-278: the peer hears a character's story write live (its NPCs act for whoever plays
    // now), but it is never its seed: one player's ending (HeartDestroyed) would otherwise be
    // the peer's truth for every later player, across restarts.
    if (this.isIsolatedStory(lower)) { this.notePeerStory(lower, name, player.charId); this.yieldPeerStory(lower, name, value, player.charId); } // OT3-670
    else this.noteCampaignGlobal(name, value); // the peer's seed
  }

  /** Finding 2585 (OT3-2855): does a quest of theirs send them into the pit just now? Read once, at the door, as the script does (CellChanged),
   *  and it holds until they leave: nobody gets out of a fight by it, and who has just beaten Venim is not struck down beside him. */
  arenaCause(player: Player, cellKey: string): void {
    player.arenaQuest = player.system !== true && player.bot !== true && cellKey.toLowerCase() === ARENA_PIT
      && Object.entries(this.ctx.players.getCached(player.charId)?.journal ?? {}).some(([q, i]) => ARENA_STAGES[q.toLowerCase()] === i);
  }

  /** Finding 697 (OT3-2050): A LOST ARENA DUEL CAN BE FOUGHT AGAIN. vivecArenaScript brings the opponent into
   *  the Arena Pit, makes him hostile and sets DuelActive 1; at 1 it does nothing, and only his death (or
   *  Garding's yielding) sets it back. In the original a dead challenger loads a save, and one who walks
   *  out finds him still hostile. Here the hostile copy goes away with the challenger and the next one
   *  stands there calm: a respawned challenger could only strike him unprovoked, a crime. So the duel is
   *  over for a character who is not in the pit; on their return the script sets it up afresh. Inside
   *  the pit it is left alone: Vatinius's and Trebonius's death scripts pay nothing at 0. */
  leftArenaPit(player: Player, cellKey: string | undefined): void {
    if (player.system === true || player.bot === true || cellKey === undefined || cellKey.toLowerCase() === ARENA_PIT) return;
    if ((this.storedGlobal(player.charId, DUEL_ACTIVE) ?? 0) === 0) return;
    this.storeOwnGlobal(player, DUEL_ACTIVE, 0);
    player.peer.sendEvent('GlobalVarUpdate', { name: DUEL_ACTIVE, value: 0 });
    log('info', 'quest.arena_duel_ended', { from: player.name, cellKey });
  }

  private globalVar(player: Player, body: LTable): void {
    const name = str(body.get('name'));
    const value = finite(body.get('value'));
    const rawSeq = body.get('seq');
    const seq = rawSeq === undefined ? undefined : finite(rawSeq);
    if (!name || value === undefined || (rawSeq !== undefined && seq === undefined)) {
      this.drop(player, 'GlobalVarUpdate', 'invalid shape');
      return;
    }
    const lower = name.toLowerCase();
    if (!this.isWorldGlobal(lower) && this.newKeyOverCap(player, 'globals', name, MAX_DOC_GLOBALS, 'GlobalVarUpdate')) return;
    if (TIME_GLOBALS.has(lower)) {
      // M7 owns the clock; accepting these here would fight WorldTime.
      log('debug', 'quest.time_global_dropped', { name, from: player.name });
      return;
    }
    if (CLIENT_GLOBALS.has(lower)) {
      log('debug', 'quest.client_global_dropped', { name, from: player.name });
      return;
    }
    if (this.isWorldRunGlobal(lower)) {
      // Finding 2626: how far a script on the simulator is just now (a gate of the Ghostgate is moving). It ends with that simulator, as
      // the script's own locals and the gate's pose do: kept, the next one was told that the gate still moves, and no switch worked again.
      // So it is nobody's record, no seed and no other simulator's business, and a page, which does not run the script, has no say in it.
      log(player.system === true ? 'info' : 'debug', 'quest.world_run_global', { name, value, from: player.name });
      return;
    }
    if (CHARACTER_GLOBALS.has(lower)) {
      // One body's state: the writer's own doc, nobody else's, and nobody told. The peer's
      // dummy and a bot have no character to keep it for.
      if (player.system !== true && player.bot !== true) {
        // OT3-1063 (finding 036): a CHARACTER global can be an OnDeath effect too. The clan lair
        // vampires' scripts (Vampire_Aundae/_Berne/_Quarra) move VampKills, the clan war's count
        // the clan leaders check, when one of them dies; with the class table off every client in
        // the cell runs that OnDeath, and this branch stored the bystander's write before the
        // kill-effect check below was reached: a friend's kills counted for a vampire watching.
        if (this.refusedKillGlobal(player, name, lower, value)) return;
        const before = this.ctx.players.getCached(player.charId)?.globals?.[name];
        this.ctx.players.update(player.charId, (doc) => { putDocGlobal((doc.globals ??= {}), name, value); });
        // OT3-348: found out (or forgiven): the peer's NPCs judge this body by it. Join seeds it
        // through AvatarState.kw; a change mid-session reaches the holder of their cell.
        if (lower === 'pcknownwerewolf' && (before !== 0 && before !== undefined) !== (value !== 0)) {
          (this.ctx.peerFor ? this.ctx.peerFor(player.cellKey) : this.ctx.worldPeer?.())?.peer
            .sendEvent('AvatarKnownWerewolf', { id: player.id, on: value !== 0 });
        }
        if (lower === 'werewolfclawmult' && before !== value) { // finding 596
          (this.ctx.peerFor ? this.ctx.peerFor(player.cellKey) : this.ctx.worldPeer?.())?.peer
            .sendEvent('AvatarClaws', { id: player.id, mult: boundedClaws(value) });
        }
        // Finding 1261. A page that is still being built from the older record would lose what is given here.
        if ((lower === 'pcvampire' || lower === 'vampclan') && !this.inReplayWindow(player)) this.ctx.vampireChanged?.(player);
      }
      return;
    }
    if (player.system !== true && this.isWorldGlobal(lower)) {
      // OT3-575: the realm's weather, blight and Ghostfence are the world's, written by the
      // scripts the peer runs (OT3-284). A human's GlobalVarUpdate for one would be stored,
      // saved and relayed to everyone, so a modified client set them for the whole world. It
      // is counted and refused; the writer's engine gets the stored value back (none stored:
      // its local copy stays local). OT3-535 decision 3: operator-listed [sharing].worldGlobals
      // are the same, peer-only: a shared global is a world-wide effect, and only the authority
      // (the peer, which runs the same scripts) writes it.
      metrics.protocolErrors.inc({ kind: 'world_global_client_write' });
      log('debug', 'quest.world_global_client_refused', { name, from: player.name });
      const globals = this.ctx.cells.worldShared().globals;
      const key = name in globals ? name : Object.keys(globals).find((k) => k.toLowerCase() === lower);
      const stored = key !== undefined ? globals[key] : undefined;
      if (stored !== undefined && stored.value !== value) player.peer.sendEvent('GlobalVarUpdate', { name, value: stored.value, seq: stored.seq });
      return;
    }
    // Phase 4: character-shadowed globals are the DEFAULT, and shadowing is PERSISTENCE,
    // not relaying — so it happens for every character alike. Store on
    // the character (a rejoin or world hop restores the player's own quest state) and
    // relay to nobody: relaying is what makes two party members at different stages
    // overwrite each other forever.
    const nowMs = Date.now();
    const isolated = this.isIsolatedStory(lower);
    if (isolated) {
      // OT3-284: a story global is the character's. The peer's copy of a quest script ran for
      // whichever character it serves (or for nobody), so its write never outranks a client's.
    } else if (player.system === true) {
      this.peerGlobalAt.set(lower, { at: nowMs, value });
    } else {
      const owned = this.peerGlobalAt.get(lower);
      if (owned !== undefined && nowMs - owned.at <= INPUT_DRIVING_MS) {
        log('debug', 'quest.global_peer_owned', { name, from: player.name });
        if (owned.value !== value) {
          const seqNow = this.isWorldGlobal(lower) ? this.ctx.cells.worldShared().globals[name]?.seq : undefined;
          player.peer.sendEvent('GlobalVarUpdate', { name, value: owned.value, ...(seqNow !== undefined ? { seq: seqNow } : {}) });
        }
        return;
      }
    }
    if (!this.isWorldGlobal(lower) && player.system !== true && this.refusedKillGlobal(player, name, lower, value)) return;
    if (!this.isWorldGlobal(lower)) {
      // STORY GLOBALS ARE THE CHARACTER'S (OT3-51). Morrowind gates most quests on globals,
      // so these follow the journal: the writer's own doc, and no other human hears it --
      // relaying (backlog 224) is what made two players at different stages overwrite each
      // other. The peer hears a human's write (it runs the world's copy of the scripts), and
      // a peer write reaches only the character it credits. The campaign map stays as the
      // peer's seed (OT3-62/116 decide what that union should be).
      // OT3-284: with script classes in force a story global (one a quest script reads or
      // writes) is the character's alone: never the peer's seed, never relayed to a peer, and a
      // peer write naming no character is counted and dropped.
      const story = this.isStoryGlobal(lower);
      if (player.system === true) {
        if ((story || isolated) && body.get('charId') === undefined) {
          metrics.peerStoryDropped.inc({ kind: 'global' });
          log('debug', 'quest.peer_story_global_unattributed', { name });
          return;
        }
        let first: Player | undefined;
        for (const h of this.peerCredit(body, () => false)) {
          // OT3-1480: a kill's OnDeath counter the credited character's own engine also runs.
          if (this.ctx.killEffects?.peerKillEcho(h, lower) === true) {
            metrics.peerStoryDropped.inc({ kind: 'kill_echo' });
            log('debug', 'quest.peer_kill_global_echo', { name, value, to: h.name });
            continue;
          }
          this.ctx.players.update(h.charId, (doc) => { putDocGlobal((doc.globals ??= {}), name, value); });
          h.peer.sendEvent('GlobalVarUpdate', { name, value });
          first ??= h;
        }
        // Finding 616: THE OTHER PEERS HEAR IT, as they hear a player's own write below: each engine has its
        // own copy of the variable, and a script in a town another peer runs kept reading the old one.
        // The same rules as there: never a `story` one, and an isolated one only once it is somebody's.
        // No loop: the receiver files the value before it writes it (quests.lua), so it is not sent back.
        if (!story && (!isolated || first)) {
          for (const pr of this.ctx.allPeers?.() ?? []) if (pr.id !== player.id) pr.peer.sendEvent('GlobalVarUpdate', { name, value });
        }
        // OT3-278: a story value the peer holds is one character's, for as long as they play.
        // OT3-670: ...unless someone else is fighting an actor whose script reads it.
        if (isolated) { if (first) { this.notePeerStory(lower, name, first.charId); this.yieldPeerStory(lower, name, value, first.charId); } }
        else if (!story) this.noteCampaignGlobal(name, value);
        return;
      }
      this.storeOwnGlobal(player, name, value);
      return;
    }

    // WORLD globals (clock-adjacent weather, [sharing].worldGlobals): the one shared state left.
    const shared = this.ctx.cells.worldShared();
    const prev = shared.globals[name];
    if (seq !== undefined && prev !== undefined && seq <= prev.seq) {
      log('debug', 'quest.global_stale_seq', { name, have: prev.seq, got: seq, from: player.name });
      // Answered, not silent (1.7.1): a relogged client's per-name seq restarts at 1 while the
      // stored one survives, and every write it made was refused with no reply. The stored
      // value and seq bring it level; its next write then outbids the store.
      player.peer.sendEvent('GlobalVarUpdate', { name, value: prev.value, seq: prev.seq });
      return;
    }
    // Absent seq = plain last-write-wins; keep the stored seq monotonic regardless. Only the peer
    // gets here (OT3-535 decision 3: every world global is peer-only), so its seq is taken as
    // sent (OT3-565's bounded lead was for a human's seq, which is now refused above).
    const nextSeq = seq !== undefined ? seq : (prev ? prev.seq + 1 : 1);
    shared.globals[name] = { value, seq: nextSeq };
    this.ctx.cells.saveShared();
    this.relayAll(player.id, 'GlobalVarUpdate', { name, value, seq: nextSeq });
  }

  // OT3-278: isolated story globals whose value on the peer is a character's (lowercased name ->
  // { the name as written, that character }). When the character leaves the world the peer goes
  // back to the neutral value (0: what a fresh game holds for a story global; the seed has none).
  private peerStoryOf = new Map<string, { name: string; charId: string }>();
  private notePeerStory(lower: string, name: string, charId: string): void {
    this.peerStoryOf.set(lower, { name, charId });
  }
  // OT3-670: THE PEER'S COPY OF A STORY GLOBAL IS THE FIGHTER'S. The peer has one global store,
  // and with script classes off its copy of an actor's script is the only one that sees a blow
  // (HitOnMe, OnPCHitMe: the avatar's swing resolves there). LorkhanHeart starts with
  // "if ( HeartDestroyed == 1 ) return": once the peer's copy had set it for the first player
  // (and the peer kept it for as long as they played), every later player's Sunder and Keening
  // were ignored on their own fork of the Heart, which was no longer even immortal (SetHealth
  // 5000 comes after that return). Nobody else could finish the main quest until the first
  // player logged out. Two rules, both for the globals the fought actor's script reads:
  //   - a fork starts (the withheld first blow) while the peer holds ANOTHER character's value:
  //     the peer gets the attacker's own, sent before their copy of the actor is asked for
  //     (fork.ts beforeFight);
  //   - the peer writes one for a character while another character fights such an actor in a
  //     fork of their own: the peer goes back to that fighter's value (the write itself is
  //     already credited to its causer and sent to them).
  // Only where the peer hears story values at all (script classes off, peerStoryIsolation on):
  // with the class table on, or peerWorldSeedOnly, the peer runs no story script and holds none.
  private peerHoldsStory(lower: string): boolean {
    return this.isIsolatedStory(lower) && !this.isStoryGlobal(lower);
  }
  private ownGlobal(charId: string, lower: string): { value: number } | undefined {
    const g = this.ctx.players.getCached(charId)?.globals;
    if (!g) return undefined;
    for (const k of Object.keys(g)) if (k.toLowerCase() === lower) return { value: g[k]! };
    return undefined;
  }
  private handPeerStory(lower: string, name: string, charId: string, value: number, why: string): void {
    const peers = this.ctx.allPeers?.() ?? [this.ctx.worldPeer?.()].filter((x): x is Player => x !== undefined);
    for (const pr of peers) pr.peer.sendEvent('GlobalVarUpdate', { name, value });
    if (value === 0) this.peerStoryOf.delete(lower); // neutral: nobody's
    else this.notePeerStory(lower, name, charId);
    metrics.peerStoryDropped.inc({ kind: 'handed' });
    log('info', 'quest.peer_story_handed', { name, charId, value, why });
  }
  /** OT3-670: `player` starts a private fight (a fork) with an actor of this record. */
  peerStoryForFight(player: Player, recordId: string | undefined): void {
    if (player.system === true || !player.charId || recordId === undefined) return;
    const names = this.ctx.actorStoryGlobals?.(recordId.toLowerCase());
    if (!names) return;
    for (const lower of names) {
      if (!this.peerHoldsStory(lower)) continue;
      // Only a value the peer holds for SOMEONE ELSE is replaced. A neutral peer (nobody's, 0)
      // is left alone even when the fighter's own value is not 0: nothing blocks them there, and
      // their value would become what every other script on the peer reads. The name sent is
      // one an engine wrote (the peer's cache and echo guard are keyed by it).
      const held = this.peerStoryOf.get(lower);
      if (!held || held.charId === player.charId) continue;
      this.handPeerStory(lower, held.name, player.charId, this.ownGlobal(player.charId, lower)?.value ?? 0, 'fork');
    }
  }
  private yieldPeerStory(lower: string, name: string, value: number, writer: string): void {
    if (!this.peerHoldsStory(lower)) return;
    for (const h of this.ctx.storyFighters?.(lower) ?? []) {
      if (h.charId === writer || h.system === true) continue;
      const theirs = this.ownGlobal(h.charId, lower)?.value ?? 0;
      if (theirs === value) continue;
      this.handPeerStory(lower, name, h.charId, theirs, 'fighting');
      return;
    }
  }

  /** OT3-278: a character left the world: the story values the peer holds for them are reset. */
  onCharacterLeft(player: Player): void {
    if (player.system === true || !player.charId) return;
    // Finding 2200: they come back in front of the door they were in. What was taken at their side and waited in order is theirs all the same.
    const w = this.atDoor.get(player.charId), stays = w !== undefined && (this.stopping || w.held !== undefined); // finding 2592
    const beside = stays ? [] : (w?.missed ?? []).filter((s) => s.where === undefined);
    if (!stays) this.atDoor.delete(player.charId);
    if (player.bot === true || player.inChargen === true) this.gone.delete(player.accountKey);
    else { // finding 1560
      const before = this.gone.get(player.accountKey);
      const kept = before?.charId === player.charId ? before : undefined;
      const { charId, name, cellKey, lastInputAt, lastActivityAt } = player;
      // Gone again before the page had said its cell: they stand where they stood.
      if (!kept || cellKey !== undefined || beside.length > 0) this.gone.set(player.accountKey, { charId, name, cellKey, lastInputAt, lastActivityAt, at: kept?.missed.length || beside.length ? kept?.at ?? Date.now() : Date.now(), missed: [...kept?.missed ?? [], ...beside] });
      if (this.gone.size > 512) for (const [k, g] of this.gone) if (Date.now() - g.at > (g.missed.length > 0 ? Quests.MISSED_KEPT_MS : PARTY_CREDIT_AFK_MS)) this.gone.delete(k);
    }
    if (this.ctx.roster.inWorld().some((p) => p.id !== player.id && p.charId === player.charId)) return;
    this.creditedStage.delete(player.charId); // OT3-1849: only a menu opened this session is handed on
    const peers = this.ctx.allPeers?.() ?? [this.ctx.worldPeer?.()].filter((x): x is Player => x !== undefined);
    for (const [lower, v] of this.peerStoryOf) {
      if (v.charId !== player.charId) continue;
      this.peerStoryOf.delete(lower);
      for (const pr of peers) pr.peer.sendEvent('GlobalVarUpdate', { name: v.name, value: 0 });
      metrics.peerStoryDropped.inc({ kind: 'reset' });
    }
  }

  // Standalone only: the latest value of every campaign global anyone in the world wrote --
  // what the peer, which simulates that one shared world, is seeded with (sendGlobalSync).
  private noteCampaignGlobal(name: string, value: number): void {
    const shared = this.ctx.cells.worldShared();
    const seed = (shared.campaignGlobals ??= {});
    if (seed[name] === undefined && Object.keys(seed).length >= MAX_CAMPAIGN_GLOBALS) { // OT3-565
      metrics.protocolErrors.inc({ kind: 'campaign_globals_full' });
      return;
    }
    putDocGlobal(seed, name, value); // OT3-800
    this.ctx.cells.saveShared();
  }

  // OT3-284: a non-world global some quest script reads or writes, when script classes are in
  // force. With them off (or no table) nothing is "story" here and every rule is today's.
  private isStoryGlobal(lowerName: string): boolean {
    const story = this.ctx.storyGlobals?.();
    return story !== undefined && story.has(lowerName) && !this.isWorldGlobal(lowerName);
  }

  // OT3-284: the write-back rule's set (peerStoryWrites), or the full split's when that is on.
  private isIsolatedStory(lowerName: string): boolean {
    if (this.isStoryGlobal(lowerName)) return true;
    const set = this.ctx.peerStoryWrites?.();
    return set !== undefined && set.has(lowerName) && !this.isWorldGlobal(lowerName);
  }

  // Finding 2626: a global that is only the running memory of a script on the simulator.
  private isWorldRunGlobal(lowerName: string): boolean {
    return this.ctx.worldRunGlobals?.()?.has(lowerName) === true && !this.isWorldGlobal(lowerName);
  }

  private isWorldGlobal(lowerName: string): boolean {
    if (WORLD_GLOBALS.has(lowerName)) return true;
    return (this.ctx.worldGlobals ?? []).some((g) => g.toLowerCase() === lowerName);
  }

  // A joining client gets its character's shadowed globals back, so quest state that never
  // travels world-wide still survives a relog or a world hop.
  //
  // The CAMPAIGN's globals, which is the sender's own only on a standalone stack: a guest
  // runs the host's quest scripts and the peer simulates the host's world, and both used to
  // be seeded from their own doc -- a guest's home-campaign values inside the host's world,
  // and the peer's empty ephemeral doc -- so a script gated on a global the host had set
  // ran the other way on the very engine that simulates it.
  sendGlobalSync(player: Player): void {
    const source = player.charId;
    this.leftArenaPit(player, this.ctx.players.getCached(source)?.position?.cellKey); // finding 697
    // The peer's own doc is throwaway; the shared campaign map is its seed (1.7.1).
    const globals = player.system === true
      ? { ...(this.ctx.cells.worldShared().campaignGlobals ?? {}) }
      : { ...(this.ctx.players.getCached(source)?.globals ?? {}) };
    // Filter on the way OUT too, not just on the way in: characters saved before
    // CLIENT_GLOBALS existed already have a chargenstate on disk, and sending it would
    // re-break exactly the players this fixes. Same for CHARACTER_GLOBALS: a campaign doc
    // written before the split may carry a guest's PCVampire; the player's own doc is the
    // only source for those.
    for (const k of Object.keys(globals)) {
      const l = k.toLowerCase();
      if (CLIENT_GLOBALS.has(l) || CHARACTER_GLOBALS.has(l)) delete globals[k];
      // Finding 2626: a seed and a character saved before it may hold the 10 of a gate that was moving as the simulator ended.
      else if (this.isWorldRunGlobal(l)) delete globals[k];
      // OT3-284: the peer runs world scripts only; a campaign map from before the split may
      // still hold story values, last writer's, which are nobody's to seed it with.
      // OT3-278: with script classes off too (peerStoryIsolation): the peer starts neutral,
      // never from the last writer's story value.
      else if (player.system === true && this.isIsolatedStory(l)) delete globals[k];
    }
    if (player.system !== true) {
      const own = this.ctx.players.getCached(player.charId)?.globals ?? {};
      for (const k of Object.keys(own)) {
        if (CHARACTER_GLOBALS.has(k.toLowerCase())) globals[k] = own[k]!;
      }
    }
    oneKeyPerGlobal(globals); // OT3-800: a pre-fix doc may hold one global under two spellings
    // WORLD-SHARED globals too, with their seqs (1.7.1). They live on the shared state, never
    // on a doc, so a joiner was never given them -- and its per-name seq restarts at 1, so
    // every write it made after a relog was refused as stale. `seqs` seeds the client's.
    const seqs: Record<string, number> = {};
    for (const [k, g] of Object.entries(this.ctx.cells.worldShared().globals)) {
      if (TIME_GLOBALS.has(k.toLowerCase()) || !this.isWorldGlobal(k.toLowerCase())) continue;
      globals[k] = g.value;
      seqs[k] = g.seq;
    }
    // Finding 2597: an empty one goes to a player too: it is what makes the page look for what its scripts moved while the line was down.
    if (player.system === true && Object.keys(globals).length === 0) return;
    player.peer.sendEvent('GlobalVarSync', { globals, ...(Object.keys(seqs).length > 0 ? { seqs } : {}),
      ...(player.oseqApplied !== undefined ? { oseq: player.oseqApplied } : {}) }); // OT3-278: what it covers
  }

  // Per-object MWScript locals, filed under the OBJECT's cell.
  private memberVar(player: Player, body: LTable): void {
    if (player.system !== true && body.get('key') !== undefined) { this.storedMemberVar(player, body); return; }
    const ref = parseObjRef(body);
    const name = str(body.get('name'));
    const value = finite(body.get('value'));
    // The peer names the cell (#217): it watches scripted objects in every cell it holds,
    // which is rarely the one its dummy stands in. A client names it too since 1.7.1 -- an
    // NPC's locals were filed under the cell the PLAYER stood in, so a neighbour-cell NPC's
    // state was stored (and restored) against the wrong cell doc. A client's cell must be
    // one it can see. CL15: naming it is required -- v2 ships no client that omits it.
    const named = str(body.get('cellKey'), MAX_CELL_KEY);
    // A character still in creation files nothing (below); said before the reach check, so the
    // census office's scripted doors (CharGenDoorExitCaptain) are not a warn on every new account.
    if (player.inChargen === true && player.system !== true) {
      log('debug', 'quest.member_in_chargen', { name, ref: ref?.key, from: player.name });
      return;
    }
    // OT3-1063 (finding 072): THE CELL JUST LEFT THROUGH A SCRIPTED DOOR. A door's script that sets
    // its own local and then Activates (CavernIncarnateDoor: state 10 -> 0, then through; the
    // Mournhold chapel and Helseth's doors: done = 1) writes the local on the frame the player is
    // teleported; the client's watch reads it a poll later and names the door's cell, which the
    // server already sees as left. Refused, the last value filed stayed the one before: the
    // Cavern of the Incarnate's door kept state 10, and the next replay (a relog) ran its 5 s
    // countdown again and pulled the player back inside. The cell left within MEMBER_LEFT_GRACE_MS
    // is still the writer's for this.
    const justLeft = named !== undefined && player.system !== true && !cellsVisible(player.cellKey, named)
      && player.prevCellKey !== undefined && cellsVisible(player.prevCellKey, named)
      && player.cellChangedAt !== undefined && Date.now() - player.cellChangedAt <= MEMBER_LEFT_GRACE_MS;
    if (named !== undefined && player.system !== true && !justLeft && !cellsVisible(player.cellKey, named)) {
      if (this.crossMemberWrite(player, named, body)) return; // finding 130 (OT3-1594)
      this.drop(player, 'MemberVarUpdate', 'cell out of reach');
      return;
    }
    const cellKey = named;
    // A content ref, or the net id of a runtime actor the holder named (a script-placed NPC
    // runs its own local script like any other).
    if (!ref || !name || value === undefined || !cellKey) {
      this.drop(player, 'MemberVarUpdate', 'invalid shape or no cell');
      return;
    }
    // A character still in creation runs the opening's scripts alone (prod 2026-10-26: the
    // dock guard's CharGenRaceNPC `state` is a member var, and since 1.7.1 the peer's copy
    // measures GetDistance Player to the nearest avatar, so its headless engine -- SayDone is
    // always true there -- ran 20 -> -1 in a second and a half while the client still waited
    // on Dock1. The relayed -1 skipped Enableracemenu/EnablePlayerControls: controls stayed
    // off, no race menu, and the stored -1 met every later new character the same way). So:
    // nothing they write is filed, and nothing anyone writes reaches them -- the relay below
    // and worldstate.ts sendCellState both skip an in-chargen player.
    if (player.inChargen === true) {
      log('debug', 'quest.member_in_chargen', { name, ref: ref.key, from: player.name });
      return;
    }
    // OT3-566: a human's write is filed on their character and forwarded to the peer, which sets
    // the local on ITS copy of the object, found by RefNum wherever it is loaded. The cell was
    // the only tie: the ref must be in a cell this player's engine runs scripts in, and the rate
    // is a watched script's, not the socket's (the name is at most 64 characters: lser str).
    if (player.system !== true) {
      this.localsFiled++;
      if (!this.withinRate(player, 'MemberVarUpdate')) return;
      if (this.ctx.refClaim?.(player, 'MemberVarUpdate', cellKey, ref, 'see', justLeft ? player.prevCellKey : undefined) !== undefined) {
        this.drop(player, 'MemberVarUpdate', 'object is not in a cell in reach');
        return;
      }
    }
    const memberKey = `${cellKey}|${ref.key}|${name}`;
    const nowMs = Date.now();
    // Finding 2626: THE LOCALS OF A SCRIPT THAT KEEPS A RUNNING GLOBAL (the Ghostgate's switches: `state` 10, 20, 0) are how far it is just now,
    // like that global (globalVar). Filed, the 0 of the last run was given back to the simulator that read the cell's record again in the middle
    // of the next one: the run stopped, the global stayed 10, and the switches were dead for everybody. So none is filed or sent on, and what
    // the record still holds of that object goes. The simulator names the script with each local, once a second at most.
    const runs = player.system === true ? str(body.get('script'), 64) : undefined;
    if (runs !== undefined && this.ctx.worldRunScript?.(runs) === true) {
      void this.forgetMemberVars(cellKey, ref);
      return;
    }
    // OT3-340: THE PEER'S COPY OF A CLIENT-CLASS SCRIPT. With script classes off every engine runs
    // every script, the peer's copy against its dummy: GetJournalIndex 0, GetPCCell wherever the
    // dummy is parked, SayDone at once true, GetButtonPressed -1, its own Random rolls. The
    // character's client runs the same script with the real answers, so the peer's locals of a
    // script the scanner classes `client` are a guess, and relayed per cell they pushed the
    // dummy's branch onto every client there (and filed it in the shared cell record). The peer
    // names the script (quests.lua); 'drop' keeps such a write off the record, the causer and the
    // cell; 'observe' (the default, until the effect census measures which scripts misfire) only
    // counts it. A world-class or 'both' script's locals, an unnamed script and classes on are
    // untouched.
    if (player.system === true && this.ctx.scriptClasses?.() === undefined) {
      const script = str(body.get('script'), 64)?.toLowerCase();
      if (script !== undefined && this.ctx.scriptCensusClass?.(script) === 'client') {
        // OT3-792: 'drop' is the default (unset = drop). s726: the peer's copy of hircine2Script ran
        // ahead of A's on its dummy (SayDone at once) and its relayed speech=11 / messageOn=1
        // overwrote A's own copy mid-line: A's engine skipped Journal 85 and the MessageBox and
        // polled GetButtonPressed for ever. 'observe' (measure only) is the operator's opt-out.
        const drop = this.ctx.peerClientLocals?.() !== 'observe';
        metrics.memberVarIsolation.inc({ result: drop ? 'peer_client_class_dropped' : 'peer_client_class_observed' });
        log('debug', 'quest.member_peer_client_class', { name, ref: ref.key, script, value, dropped: drop });
        if (drop) return;
      }
    }
    const isolate = this.ctx.memberVarIsolation?.() === true;
    if (isolate && player.system === true) {
      // OT3-319: the peer's copy of this NPC's script reacting to one character's touch (their
      // own write forwarded to it, their activation): that character's, like their own write.
      // Finding 727: unless nobody's word can set that script's locals: Mehra Milo's walk ended, for everybody.
      const script = str(body.get('script'), 64);
      const causer = script !== undefined && this.ctx.selfKeptScript?.(script) === true ? undefined : this.memberCauser(cellKey, ref.key, nowMs);
      // OT3-278: THE PEER ANSWERING A CHARACTER'S OWN VALUE WITH ITS OWN CLOCK. With script
      // classes off the client runs the NPC's local script too, against the character's
      // PERSONAL clock (world.lua: the time globals include the rest offset), while the peer runs
      // it against the shared one. WaitOneDay (Yagrum Bagarn, Synnolian Tunifus, ...) keeps
      // `currentDay` = Day: the client writes its Day, the peer's copy sees a different Day,
      // rewrites it and bumps the day counter, that is attributed back to the character, the
      // client rewrites its Day again -- a loop for as long as both hold the cell, and "come back
      // tomorrow" passes at once. A peer write of the SAME var the causer itself wrote inside the
      // window, with a different value, is the peer's copy disagreeing; the character's copy
      // (which runs the same script) stands. Only with classes off: with them on, a world-class
      // local runs on the peer alone and its reaction is the only one there is.
      const own = causer ? this.humanMemberWrite.get(memberKey) : undefined;
      if (causer && own && own.id === causer.id && nowMs - own.at <= Quests.MEMBER_CAUSE_MS && own.value !== value
        && this.ctx.scriptClasses?.() === undefined) {
        metrics.memberVarIsolation.inc({ result: 'peer_echo_dropped' });
        log('debug', 'quest.member_peer_echo', { name, ref: ref.key, to: causer.name, own: own.value, peer: value });
        return;
      }
      if (causer) {
        metrics.memberVarIsolation.inc({ result: 'peer_attributed' });
        log('debug', 'quest.member_peer_attributed', { name, ref: ref.key, to: causer.name });
        if (causer.bot !== true) this.storeCharMemberVar(causer.charId, cellKey, ref, name, value, causer.name);
        if (causer.inWorld && causer.inChargen !== true && cellsVisible(causer.cellKey, cellKey)) causer.peer.sendEvent('MemberVarUpdate', { ...(lToJs(body) as Record<string, JsLike>) });
        return;
      }
    }
    if (player.system === true) {
      this.peerMemberAt.set(memberKey, { at: nowMs, value });
      // Backlog 196: one entry per cell|ref|name the peer ever wrote, never removed -- prune
      // what is long past INPUT_DRIVING_MS (10 min is generous) every few thousand writes,
      // so the map tracks what the peer is CURRENTLY driving rather than everything it has.
      if (++this.peerMemberWrites % 4096 === 0) {
        for (const [k, w] of this.peerMemberAt) if (nowMs - w.at > PEER_MEMBER_TTL_MS) this.peerMemberAt.delete(k);
      }
    } else {
      const owned = this.peerMemberAt.get(memberKey);
      // OT3-319: a var this character already keeps as its own is never refused for the peer.
      const mine = isolate && player.bot !== true && this.ownMemberVar(player.charId, cellKey, ref.key, name) !== undefined;
      if (mine && owned !== undefined && nowMs - owned.at <= INPUT_DRIVING_MS) metrics.memberVarIsolation.inc({ result: 'own_kept' });
      if (!mine && owned !== undefined && nowMs - owned.at <= INPUT_DRIVING_MS) {
        log('debug', 'quest.member_peer_owned', { name, ref: ref.key, from: player.name });
        // Told, like a refused global (above): the writer's watch cache thinks its value went out.
        if (owned.value !== value) player.peer.sendEvent('MemberVarUpdate', { ...(lToJs(body) as Record<string, JsLike>), value: owned.value });
        return;
      }
    }
    // OT3-113: a HUMAN's NPC local is that character's own (a quest flag kept in an NPC's
    // local var is progress). It is filed on their doc, replayed to them alone when the cell
    // loads (worldstate.ts charMemberVars), and told to the peer, which runs the NPC's script.
    // No other human hears it, so player B's dialogue with the same NPC is unaffected by A's
    // progress. The PEER's writes (the NPC's own world state: AI timers, animations) stay
    // cell-scoped and shared.
    if (player.system !== true) {
      if (player.bot !== true) this.storeCharMemberVar(player.charId, cellKey, ref, name, value, player.name, player);
      this.noteMemberTouch(player, cellKey, ref.key, nowMs);
      if (player.bot !== true) this.noteOwnLocal(player, cellKey, ref, name, value, lToJs(body) as JsLike, nowMs); // OT3-1063 finding 096
      if (player.bot !== true) this.onOwnLocal?.(player, cellKey, ref.key, { [name]: value });
      if (isolate) {
        this.humanMemberWrite.set(memberKey, { id: player.id, at: nowMs, value });
        if (this.humanMemberWrite.size > 4096) for (const [k, w] of this.humanMemberWrite) if (nowMs - w.at > Quests.MEMBER_CAUSE_MS) this.humanMemberWrite.delete(k);
      }
      const peer = this.ctx.peerFor ? this.ctx.peerFor(cellKey) : this.ctx.worldPeer?.();
      if (peer && peer.id !== player.id) peer.peer.sendEvent('MemberVarUpdate', { ...(lToJs(body) as Record<string, JsLike>) });
      return;
    }
    void this.storeMemberVar(cellKey, ref, name, value, player.name);
    // OT3-319: an unattributed peer value is the world's; it does not overwrite, in a
    // character's engine, the value that character keeps as its own (OT3-113).
    const skip = !isolate ? undefined : (p: Player) => {
      if (p.system === true || p.bot === true) return false;
      const own = this.ownMemberVar(p.charId, cellKey, ref.key, name);
      return own !== undefined && own !== value;
    };
    this.relayCell(cellKey, player.id, 'MemberVarUpdate', { ...(lToJs(body) as Record<string, JsLike>) }, skip);
  }

  /**
   * OT3-1063 (finding 1162): A LOCAL FROM THE CLOSED PAGE'S STORED TAIL. The next page says it right behind Ready, before
   * it stands in any cell, and names the object by its refKey (an engine handle does not outlive a page). So: only
   * within STORED_MEMBER_MS of the join, only an object of the game files that is in the cell it names, and filed on
   * the writer's own character. A friend credited with the stage and the peer hear it as they would have.
   */
  static STORED_MEMBER_MS = 60_000; // the replay is paced (20 events a second, up to 600 of them)
  private storedMemberVar(player: Player, body: LTable): void {
    const ref = parseRefKey(str(body.get('key'), 64) ?? '');
    const name = str(body.get('name'));
    const value = finite(body.get('value'));
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    if (!ref || ref.kind !== 'ref' || !name || value === undefined || !cellKey) { this.drop(player, 'MemberVarUpdate', 'invalid stored local'); return; }
    if (player.inChargen === true || player.bot === true) return;
    if (player.journalSyncAt === undefined || Date.now() - Math.max(player.journalSyncAt, player.replayFrom ?? 0) > Quests.STORED_MEMBER_MS) {
      this.drop(player, 'MemberVarUpdate', 'a stored local long after the join');
      return;
    }
    if (!this.withinRate(player, 'MemberVarUpdate')) return;
    if (this.ctx.refClaim?.(player, 'MemberVarUpdate', cellKey, ref, 'see', cellKey) !== undefined) {
      this.drop(player, 'MemberVarUpdate', 'object is not in the named cell');
      return;
    }
    log('info', 'quest.member_stored', { name, ref: ref.key, cellKey, from: player.name, value });
    this.storeCharMemberVar(player.charId, cellKey, ref, name, value, player.name);
    this.ctx.memberStored?.(player);
    const live = { ...objRefToJs(ref), name, value, cellKey };
    this.noteOwnLocal(player, cellKey, ref, name, value, live, Date.now());
    if (body.get('cross') === true) return; // finding 130: the world's copy is not this character's
    const peer = this.ctx.peerFor ? this.ctx.peerFor(cellKey) : this.ctx.worldPeer?.();
    if (peer && peer.id !== player.id) peer.peer.sendEvent('MemberVarUpdate', live);
  }

  /**
   * OT3-1063 (finding 130, OT3-1594): A CLIENT SCRIPT'S WRITE TO AN OBJECT LOCAL IN ANOTHER CELL.
   * sirilonweChest (Vivec's guild) sets Edwinna's bookInBox (Ald-ruhn's guild), landDeedChest
   * Odral's replacedDocs, alvisTeriScript Neminda's murderedAlvisTeri, ... The writer runs on the
   * character's own client, so the value is that character's; refused as out of reach, it lived
   * only in their engine for the session: lost at relog, and an older value they had filed for
   * that ref (MG_StealBook's dialogue files bookInBox 0) replayed over it at the target's cell
   * entry. Accepted exactly when member-writes.json lists (writer cell, target cell, ref, local)
   * and the player stands in the writer cell (or left it inside MEMBER_LEFT_GRACE_MS). Filed on
   * the writer's character only: never relayed to the cell, never forwarded to the peer (the
   * world's copy of that NPC is not this character's), never another character's row.
   * Returns false (the caller refuses as before) for anything else.
   */
  private crossMemberWrite(player: Player, cellKey: string, body: LTable): boolean {
    if (player.system === true || player.inChargen === true || !this.ctx.memberWriteAllowed) return false;
    const ref = parseObjRef(body);
    const name = str(body.get('name'));
    const value = finite(body.get('value'));
    if (!ref || ref.kind !== 'ref' || !name || value === undefined) return false;
    const allowed = (from: string | undefined): boolean => from !== undefined && this.ctx.memberWriteAllowed!(from, cellKey, ref.key, name);
    const leftRecently = player.cellChangedAt !== undefined && Date.now() - player.cellChangedAt <= MEMBER_LEFT_GRACE_MS;
    if (!allowed(player.cellKey) && !(leftRecently && allowed(player.prevCellKey)) && !this.scriptMemberWrite(player, allowed)) return false;
    if (!this.withinRate(player, 'MemberVarUpdate')) return true;
    metrics.memberVarIsolation.inc({ result: 'own_cross_cell' });
    log('debug', 'quest.member_cross_cell', { name, ref: ref.key, cellKey, from: player.name, value });
    if (player.bot !== true) this.storeCharMemberVar(player.charId, cellKey, ref, name, value, player.name);
    return true;
  }

  /**
   * OT3-1063 (finding 131, OT3-1595): A DIALOGUE-STARTED GLOBAL SCRIPT'S CROSS-CELL WRITE.
   * TherdonCellCheck, HolmarCellCheck, VelasCellCheck, ... are client-class globals with no cell
   * of their own: on CellChanged (the player just left the target's cell) they set the NPC's
   * local. member-writes.json keys them "script:<id>"; such a row is honoured only while that
   * script runs for this character (doc.scripts) or stopped inside SCRIPT_STOP_GRACE_MS.
   */
  private scriptMemberWrite(player: Player, allowed: (from: string | undefined) => boolean): boolean {
    const now = Date.now();
    for (const [s, t] of player.scriptsStoppedAt ?? []) if (now - t <= SCRIPT_STOP_GRACE_MS && allowed(`script:${s}`)) return true;
    for (const s of this.ctx.players.getCached(player.charId)?.scripts ?? []) if (allowed(`script:${s}`)) return true;
    return false;
  }

  private memberWritesOf?: { rows: object; body: JsLike };
  /** Finding 130 (OT3-1594): the cross-cell writes this client should watch (member-writes.json). */
  sendMemberWrites(player: Player): void {
    if (player.system === true) return;
    const rows = this.ctx.memberWriteList?.() ?? [];
    if (rows.length === 0) return;
    if (this.memberWritesOf?.rows !== rows) { // finding 1031
      const w = rows.slice(0, MAX_MEMBER_WRITE_ROWS).map((r) => ({ from: r.from, cellKey: r.cellKey, ref: r.refKey, vars: [...r.vars] }));
      this.memberWritesOf = { rows, body: { w } as unknown as JsLike };
      pinPayload(this.memberWritesOf.body as object);
    }
    player.peer.sendEvent('MemberWrites', this.memberWritesOf!.body);
  }

  /** The script variables players' pages filed since the last call (server.ts scripts.summary). */
  private localsFiled = 0;
  takeLocalsFiled(): number { const n = this.localsFiled; this.localsFiled = 0; return n; }

  /** OT3-3047 (s2066): A PAGE IS NOT TOLD ITS OWN NUMBERS. It files a script's locals while its player stands in the object's cell and up to ten
   *  seconds after, in the cells around only those of the rarest scripts (finding 2650), but every script runs on there. Back in the cell, the cell state brought what the page had filed before that, and
   *  the page takes the first replay of each local in a login: trackerScript heard again that Rolf and Grerid had arrived, skipped their second
   *  walk and killed her. So what a login filed itself is not sent back to it, until somebody else writes that local (a friend's credit, staff,
   *  the simulator). Its engine keeps the locals for as long as the page is open; a new login, resumed or not, is another one and gets them all.
   *  charId -> the login (the Player and its JournalSync), and `${refKey}|${name}` -> the value it filed last. */
  private readonly filedHere = new Map<string, { player: Player; join: number | undefined; vals: Map<string, number> }>();
  static readonly MAX_FILED_HERE = 4096;
  private noteFiled(charId: string, ref: ObjRef, name: string, value: number, own?: Player): void {
    const k = `${ref.key}|${name}`, was = this.filedHere.get(charId);
    if (!own) { was?.vals.delete(k); return; }
    const mine = was && was.player === own && was.join === own.journalSyncAt ? was : { player: own, join: own.journalSyncAt, vals: new Map<string, number>() };
    if (mine !== was) {
      if (this.filedHere.size > 1024) for (const [c, f] of this.filedHere) if (this.ctx.roster.get(f.player.id) !== f.player) this.filedHere.delete(c);
      this.filedHere.set(charId, mine);
    }
    if (mine.vals.size >= Quests.MAX_FILED_HERE && !mine.vals.has(k)) mine.vals.delete(mine.vals.keys().next().value!);
    mine.vals.set(k, value);
  }
  /** Did this very login file `value` for the local, and nobody anything since? Then its engine has that or something newer. */
  filedByPage(player: Player, refKey: string, name: string, value: number): boolean {
    const f = this.filedHere.get(player.charId);
    return f !== undefined && f.player === player && f.join === player.journalSyncAt && f.vals.get(`${refKey}|${name}`) === value;
  }

  /** `own`: the login whose page files it; none: anybody else's word. */
  private storeCharMemberVar(charId: string, cellKey: string, ref: ObjRef, name: string, value: number, by: string, own?: Player): void {
    this.noteFiled(charId, ref, name, value, own);
    if (this.isMenuWait(cellKey, ref, name, value)) return; // finding 171
    const now = this.ctx.players.getCached(charId);
    const at = now?.facts?.[cellKey]?.[ref.key];
    if (now?.memberVars?.[at?.t === 'moved' ? at.cell : cellKey]?.[ref.key]?.[name] === value) return; // finding 1032: nothing to write
    this.ctx.players.update(charId, (doc) => {
      const cells = (doc.memberVars ??= {});
      const f = doc.facts?.[cellKey]?.[ref.key]; // finding 742: named by its home cell, standing elsewhere for them
      const vars = (cells[f?.t === 'moved' ? f.cell : cellKey] ??= {});
      const own = (vars[ref.key] ??= {});
      if (!(name in own)) { // finding 1032: a value that changes adds nothing to count
        let total = 0;
        for (const c of Object.values(cells)) for (const v of Object.values(c)) total += Object.keys(v).length;
        if (total >= MAX_CHAR_MEMBER_VARS) {
          log('warn', 'quest.char_member_vars_full', { by, cellKey });
          return;
        }
      }
      own[name] = value;
    }, this.neverRests(`${charId}|${cellKey}|${ref.key}|${name}`) ? 'debounced' : 'soon');
  }

  /** Finding 1033: a timer in a script changes at every look of the page (once a second), and each time the whole character
   *  was written to disk. From the sixth change on, none more than MOVING_MS after the last, the write may wait
   *  EQUIP_DEBOUNCE_MS; a quest's state that moves on a few times is written as soon as ever. */
  private static readonly MOVING_MS = 3000;
  private static readonly MOVING_AFTER = 5;
  private readonly moving = new Map<string, { at: number; n: number }>();
  /** Finding 1508: is this the next value of such a timer? Asked before it is filed. */
  timerRuns(player: Player, body: LTable, now = Date.now()): boolean {
    const ref = parseObjRef(body), name = str(body.get('name')), cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    const m = ref && name && cellKey ? this.moving.get(`${player.charId}|${cellKey}|${ref.key}|${name}`) : undefined;
    return m !== undefined && now - m.at <= Quests.MOVING_MS && m.n >= Quests.MOVING_AFTER;
  }
  private neverRests(key: string, now = Date.now()): boolean {
    const m = this.moving.get(key);
    if (m && now - m.at <= Quests.MOVING_MS) { m.at = now; return ++m.n > Quests.MOVING_AFTER; }
    if (!m && this.moving.size >= 4096) {
      for (const [k, v] of this.moving) if (now - v.at > Quests.MOVING_MS) this.moving.delete(k);
      if (this.moving.size >= 4096) this.moving.clear();
    }
    this.moving.set(key, { at: now, n: 1 });
    return false;
  }

  /**
   * OT3-1063 (finding 046): an actor walked from `fromCell` to `toCell`: each character's own
   * locals of it (filed under the cell it stood in) move with it, so the cell it left no longer
   * replays an older value onto it and the peer-echo rule (ownMemberVar) reads the right row.
   * The characters in the world: a character offline keeps its rows until its next write.
   */
  rehomeCharMemberVars(fromCell: string, toCell: string, refKey: string): number {
    let moved = 0;
    for (const p of this.ctx.roster.inWorld()) {
      if (p.system === true || p.bot === true || !p.charId) continue;
      if (this.moveCharMemberVars(p.charId, fromCell, toCell, refKey)) moved++;
    }
    return moved;
  }

  /** OT3-1063 (finding 742): the same for one character: the NPC stands somewhere else in their world
   *  now (their fact of it changed place), with everybody else's where it was. */
  moveCharMemberVars(charId: string, fromCell: string, toCell: string, refKey: string): boolean {
    if (this.ctx.players.getCached(charId)?.memberVars?.[fromCell]?.[refKey] === undefined) return false;
    this.ctx.players.update(charId, (doc) => {
      const cells = doc.memberVars;
      const vars = cells?.[fromCell]?.[refKey];
      if (!cells || vars === undefined) return;
      const there = (cells[toCell] ??= {});
      there[refKey] = { ...(there[refKey] ?? {}), ...vars };
      delete cells[fromCell]![refKey];
      if (Object.keys(cells[fromCell]!).length === 0) delete cells[fromCell];
    });
    return true;
  }

  // OT3-1063 (FINDING 171): A SHRINE'S OPEN QUESTION IS NOT A STATE TO KEEP. shrineImperial sets
  // QuestionState 10 when it asks "donate?" and 20 for "which blessing?", and goes back to 0 on the
  // answer. The activation watch (quests.lua, 6 s) filed the 10 and had expired by the time the
  // player answered, so the 0 never came: every later cell entry replayed 10 onto a fresh engine,
  // whose script then polled GetButtonPressed (-1, no box open) for ever and swallowed every
  // activation -- Fort Frostmoth's altar "won't let me interact with it anymore". Such a value is
  // never filed (the last value filed, the rest state, stands), and one filed before is not replayed.
  private isMenuWait(cellKey: string, ref: ObjRef, name: string, value: number): boolean {
    if (ref.kind !== 'ref' || this.ctx.menuWait?.(cellKey, ref.key, name, value) !== true) return false;
    log('debug', 'quest.member_menu_wait', { name, ref: ref.key, value });
    return true;
  }

  private storeMemberVar(cellKey: string, ref: ObjRef, name: string, value: number, by: string): Promise<void> {
    if (this.isMenuWait(cellKey, ref, name, value)) return Promise.resolve(); // finding 171
    const work = (): Promise<void> => this.storeMemberVarNow(cellKey, ref, name, value, by);
    return this.ctx.inQueue ? this.ctx.inQueue(work) : work();
  }

  /** Finding 2626: nothing in the cell's record speaks for this object's script any more. */
  private forgetMemberVars(cellKey: string, ref: ObjRef): Promise<void> {
    const work = async (): Promise<void> => {
      const vars = (await this.ctx.cells.get(cellKey)).memberVars;
      if (vars?.[ref.key] === undefined) return;
      delete vars[ref.key];
      this.ctx.cells.markDirty(cellKey);
      log('info', 'quest.world_run_locals_forgotten', { cellKey, ref: ref.key });
    };
    return this.ctx.inQueue ? this.ctx.inQueue(work) : work();
  }

  private async storeMemberVarNow(cellKey: string, ref: ObjRef, name: string, value: number, by: string): Promise<void> {
    const doc = await this.ctx.cells.get(cellKey);
    const vars = (doc.memberVars ??= {});
    const own = vars[ref.key] ?? {};
    // Capped on STORE, not only on send (worldstate.ts drops the whole map from the snapshot
    // past the cap): a doc that kept growing was still persisted and still too big to ship.
    const count = (): number => Object.values(vars).reduce((n, v) => n + Object.keys(v).length, 0);
    let total = count();
    if (!(name in own) && total >= MAX_KEYS_PER_CELL) { // finding 2153: creatures that are gone (no loaded cell has their row) take no room from a quest
      const gone = Object.keys(vars).filter((k) => k.startsWith('n:') && k !== ref.key && !this.ctx.cells.placedInLoaded(k));
      for (const k of gone) delete vars[k];
      if (gone.length > 0) { this.ctx.cells.markDirty(cellKey); log('info', 'world.cell_vars_swept', { cellKey, gone: gone.length, had: total }); }
      total = count();
    }
    // OT3-452: a refused store leaves the doc as it was (it used to leave an empty row for the
    // ref, unmarked, which the next cell-state send carried).
    if (cellMapFull(own, name, cellKey, 'memberVars', by, total)) return;
    vars[ref.key] = own;
    own[name] = value;
    this.ctx.cells.markDirty(cellKey, NO_COPIES);
  }

  // --------------------------------------------------------- factions/crime

  private faction(player: Player, body: LTable): void {
    // The peer's idle dummy is nobody's character: its PCRaiseRank/PCExpell from OnDeath scripts (backlog 215) must not touch the campaign.
    if (player.system) return;
    const factionId = str(body.get('factionId'));
    const rank = finite(body.get('rank'));
    // OT3-278 (wire audit): bounded, not only finite (vanilla reputation stays in the hundreds).
    const reputation = body.get('reputation') === undefined ? undefined : bounded(body.get('reputation'), -MAX_FACTION_REP, MAX_FACTION_REP);
    const expelledRaw = body.get('expelled');
    const expelled = expelledRaw === undefined ? undefined : expelledRaw === true;
    if (
      !factionId || rank === undefined || !Number.isInteger(rank) || rank < -1 || rank > 20 ||
      (body.get('reputation') !== undefined && reputation === undefined) ||
      (expelledRaw !== undefined && typeof expelledRaw !== 'boolean')
    ) {
      this.drop(player, 'FactionUpdate', 'invalid shape');
      return;
    }
    if (this.newKeyOverCap(player, 'factions', factionId, MAX_DOC_FACTIONS, 'FactionUpdate')) return;
    // OT3-319: a bystander's engine ran the dead NPC's PCRaiseRank too: not their standing.
    if (this.ctx.killEffects && !this.ctx.killEffects.allowEffect(player, 'faction', factionId)) return;
    // OT3-278: PLAUSIBILITY. The rank is client-declared; a modified client could claim any rank
    // of any faction and wear it as a nameplate title. Honest paths: PCJoinFaction / PCRaiseRank
    // run from a dialogue result (talking, or just let go of the NPC) or a quest script that also
    // writes the journal; a rank moves one step per PCRaiseRank (two in one result arrive as one
    // +2 diff, hence observe by default). PCLowerRank and PCExpell (a crime against a member) need
    // no cause: losing standing is never checked. A first update for a faction is a join (rank 1).
    let rankOut = rank;
    let unverified = false;
    const hadRaw = body.get('had'), said: string[] = []; // finding 1385: the friends' credits these numbers have in
    if (hadRaw instanceof Map) for (const [, k] of hadRaw) if (typeof k === 'string' && k.length <= 32 && said.length < 8) said.push(k);
    // Finding 621: the most ranks one dialogue result of the content gives in this faction (Hlaalu 2,
    // Telvanni 3, the East Empire Company 10); the client reports them as one change.
    const steps = this.ctx.factionSteps?.(factionId) ?? 1;
    if (!this.ctx.harness) {
      const had = this.ctx.players.getCached(player.charId)?.factions?.[factionId];
      const hadRank = had?.rank ?? 0;
      const why: string[] = [];
      const ranks = this.ctx.factionRanks ? this.ctx.factionRanks(factionId) : 'unchecked';
      if (ranks === undefined) why.push('unknown_faction');
      // Some FACT records name no ranks (Sixth House, Talos Cult): a join there is still rank 1.
      else if (ranks !== 'unchecked' && rank > Math.max(ranks, 1)) why.push('rank_bound');
      const rises = rank > hadRank;
      const reinstated = had?.expelled === true && expelled === false;
      // Finding 190: the character's own kill of a guild master whose OnDeath raises the rank
      // (sjoringScript, enoHlaaluScript: two PCRaiseRank, no dialogue, no journal) is the cause,
      // and its two steps are honest.
      const killCause = rises && this.ctx.killEffects?.ownKillEffect(player, 'faction') === true;
      if (rank - hadRank > (killCause ? Math.max(2, steps) : steps) && !this.givenRank(player, factionId, rank, said)) why.push('multi_step');
      // Finding 1281: the Mages Guild readmits by the script on a ring in its halls, not by a conversation.
      const forgiven = reinstated && !rises && this.ctx.forgivesIn?.(player.cellKey ?? '') === true;
      // Finding 1282: a rank we gave them ourselves, said again after a report from before it had arrived.
      const ours = !reinstated && this.givenRank(player, factionId, rank, said);
      if ((rises || reinstated) && !killCause && !forgiven && !ours && !this.factionCause(player)) why.push('no_cause');
      if (why.length > 0) {
        const enforce = this.ctx.factionCheck === 'enforce';
        // Enforce: a multi-step rise WITH a cause is clamped to what one result gives; anything else refused.
        const clamp = enforce && why.length === 1 && why[0] === 'multi_step';
        const result = !enforce ? 'observed' : clamp ? 'clamped' : 'refused';
        for (const w of why) metrics.factionChecks.inc({ why: w, result });
        this.ctx.noteAnomaly?.(player.accountKey, 'faction_' + why[0]);
        if (this.factionLogBudget(player)) {
          log('warn', 'quest.faction_implausible', { player: player.name, faction: factionId, from: hadRank, to: rank, why: why.join(','), result });
        }
        if (enforce && !clamp) return;
        if (clamp) rankOut = hadRank + steps;
        else unverified = true;
      }
    }
    const state = { rank: rankOut, ...(reputation !== undefined ? { reputation } : {}), ...(expelled !== undefined ? { expelled } : {}) };
    const was = this.ctx.players.getCached(player.charId)?.factions?.[factionId];
    const moved = Math.max(was?.rank ?? 0, 0) !== Math.max(state.rank, 0) || (was?.expelled === true) !== (state.expelled === true);
    // The character's own standing (OT3-51): nobody else's rank moves with it.
    this.ctx.players.update(player.charId, (doc) => {
      const hadRank = doc.factions?.[factionId]?.rank ?? 0;
      (doc.factions ??= {})[factionId] = state;
      if (said.length > 0) standingSaid(doc, said);
      // The mark holds the last VERIFIED rank: an implausible update sets it (keeping an older
      // mark), and the nameplate title shows at most that rank. It clears once the stored rank
      // is back within one plausible step of it.
      const marks = doc.factionsUnverified;
      if (unverified) (doc.factionsUnverified ??= {})[factionId] = Math.min(marks?.[factionId] ?? hadRank, hadRank);
      else if (marks && marks[factionId] !== undefined && state.rank <= marks[factionId]! + steps) {
        delete marks[factionId];
        if (Object.keys(marks).length === 0) delete doc.factionsUnverified;
      }
    });
    if (moved) this.ctx.standingMoved?.(player);
  }

  // OT3-278: a dialogue (held now or just released), or a journal/dialogue cause in the curecheck
  // window (a quest script that writes the journal beside its PCRaiseRank).
  private factionCause(player: Player): boolean {
    if (this.talkingOrJustTalked(player.id)) return true;
    const causes = cureCheck.causes(player);
    return causes.includes('quest') || causes.includes('dialogue');
  }
  private readonly rankGiven = new WeakMap<Player, Map<string, { rank: number; at: number }>>();
  private givenRank(player: Player, factionId: string, rank: number, said: readonly string[]): boolean {
    const g = this.rankGiven.get(player)?.get(factionId);
    return (g !== undefined && rank <= g.rank && Date.now() - g.at <= RANK_GIVEN_MS)
      || standingNamed(this.ctx.players.getCached(player.charId), factionId, rank, said); // finding 1385
  }
  private readonly factionLogAt = new WeakMap<Player, number>();
  private factionLogBudget(player: Player): boolean {
    const now = Date.now();
    const at = this.factionLogAt.get(player);
    if (at !== undefined && now - at < 10_000) return false;
    this.factionLogAt.set(player, now);
    return true;
  }

  // OT3-115: a crime the PEER saw raises the criminal's bounty server-side, so a client that
  // never reports its own CrimeUpdate is still wanted. The record is the character's own (OT3-51).
  /** OT3-477: when the peer last raised this player's bounty itself (observe-mode corroboration). */
  private readonly peerCrimeAt = new Map<number, number>();
  /** Finding 2371: the simulator saw a crime of theirs a moment ago (one fight long), and it is not paid. */
  private crimeJustSeen(m: Player): boolean {
    return (m.bounty ?? 0) > 0 && Date.now() - (this.peerCrimeAt.get(m.id) ?? 0) < 300_000;
  }
  raiseBounty(player: Player, delta: number): void {
    if (delta <= 0) return;
    this.peerCrimeAt.set(player.id, Date.now());
    const bounty = (player.bounty ?? 0) + delta;
    player.bounty = bounty;
    if (player.charId !== undefined) this.ctx.players.update(player.charId, (doc) => (doc.bounty = bounty));
    // OT3-278: THE SERVER OWNS THE BOUNTY, so it says so to the peer now. Until the owner's own
    // CrimeUpdate round-tripped (and never, for a client that does not send one) the peer's
    // guards read the pre-crime figure, and only the next AvatarState carried the new one.
    (this.ctx.peerFor ? this.ctx.peerFor(player.cellKey) : this.ctx.worldPeer?.())?.peer.sendEvent('CrimeUpdate', { bounty, byId: player.id, ...this.charKey(player) });
  }

  /** The character key the peer files crime marks under (`ck`): stable across sessions/bodies. */
  private charKey(player: Player): { ck?: string } {
    return typeof player.charId === 'string' && player.charId.length > 0 ? { ck: player.charId } : {};
  }

  // CRIMES PAID, SAID BY THE OWNER OF THE BOUNTY (crime-law F2). The peer used to infer a paid
  // fine from a drop between two CrimeUpdates it had seen; the first fine after a login had no
  // earlier figure to drop from, so nobody calmed. Every peer hears it: a witness may stand in
  // a cell another region peer simulates.
  private crimeCleared(player: Player): void {
    const body = { byId: player.id, ...this.charKey(player) };
    const peers = this.ctx.allPeers?.() ?? [this.ctx.worldPeer?.()].filter((x): x is Player => x !== undefined);
    for (const pr of peers) pr.peer.sendEvent('CrimeCleared', body);
    this.ctx.finePaid?.(player, this.ctx.players.getCached(player.charId)?.calledOut); // finding 2004: the fights that wait for the next simulator
  }

  /** Finding 2374: a credited stage whose every line takes the price off the hearer's head (`SetPCCrimeLevel 0`: Habasi, Aengoth, Big
   *  Helende, Ahnassi, Larrius Varro) takes it off the member's too. A theft their page has not told us of yet comes with the old total
   *  as its `base`, and counts on its own. Once for each quest, on the ledger the items use (096): a bounty earned later stays. */
  private pardon(m: Player, questId: string, idx: number): void {
    const had = m.bounty ?? 0, key = `pardon:${questId.toLowerCase()}`;
    if (this.ctx.players.getCached(m.charId)?.creditedItems?.includes(key)) return;
    this.ctx.players.update(m.charId, (doc) => { doc.creditedItems = [...(doc.creditedItems ?? []), key].slice(-MAX_CREDITED_ITEMS); }, 'now');
    if (had <= 0) return;
    // Before a guard: the walk to the prison is explained as after a fine (153), as long as that window is open (pardonedWindow).
    if (this.arrestStands(m) || this.holdsDialogue(m.id)) m.sentenceAt = Date.now();
    if (m.arrestBy !== undefined && this.arrestStands(m)) m.arrestBy.pardoned = true; else delete m.arrestBy;
    m.bounty = m.bountyTold = 0;
    this.ctx.players.update(m.charId, (doc) => { doc.bounty = 0; delete doc.lawTalk; }, 'now');
    (this.ctx.peerFor ? this.ctx.peerFor(m.cellKey) : this.ctx.worldPeer?.())?.peer.sendEvent('CrimeUpdate', { bounty: 0, byId: m.id, ...this.charKey(m) });
    this.crimeCleared(m);
    m.peer.sendEvent('CrimeUpdate', { bounty: 0 });
    log('info', 'quest.party_credit_pardon', { questId, index: idx, to: m.name, had });
  }

  /** Finding 2374: a pardoned player's window with the guard is still open, or closes now (the page says so every 20 s, and at the
   *  end). Who chooses jail in it owes nothing, so no fine tells us of the walk to the prison that follows. */
  pardonedWindow(player: Player, open: boolean): void {
    if (player.arrestBy?.pardoned !== true) return;
    const stands = this.arrestStands(player);
    if (stands) player.sentenceAt = Date.now();
    if (!open || !stands) delete player.arrestBy;
  }

  private crime(player: Player, body: LTable): void {
    let bounty = bounded(body.get('bounty'), 0, MAX_BOUNTY, true); // OT3-278 (wire audit): an integer, bounded
    const kind = body.get('kind');
    if (bounty === undefined || (kind !== undefined && !str(kind))) {
      this.drop(player, 'CrimeUpdate', 'invalid shape');
      return;
    }
    // #366: ONE RECORD, RAISED BY ANYONE, LOWERED ONLY OUT OF A GUARD'S DIALOGUE. A human's
    // bare drop is the party-wide forgiveness a modified client hands out (bounty 0 ->
    // everyone walks). The peer never lowers a bounty (fines are paid in the guard's dialogue
    // on the client), so "peer-only drops" would mean no fine is ever paid; the cheap
    // correlation is the conversation itself: a drop within 10 s of this player's own
    // DialogueLock traffic (pay the fine / go to jail) stands, any other is refused.
    // The record is the character's own (OT3-51); the peer still has to hunt this avatar.
    // crime-law F7: `base` is the last server total the client had applied. A claim made before
    // a peer-reported raise reached it (PlayerCrime) is relative to that base: its own change is
    // added to the current record instead of being read as a drop (which refused the client's
    // theft, flagged an honest player and, with the late PlayerCrime, counted the raise twice).
    const baseRaw = finite(body.get('base'));
    // OT3-1063 finding 560: AND ITS OWN CLAIMS. `base` was only ever what the server had SAID, so a
    // client that logged in at 0 and stole 35 still named base 0 with the paid fine: 35 + (0 - 0)
    // kept the bounty, handed it back, and the guard took the gold again (live 2026-12-18); a second
    // theft of 35 made 105. What this client claimed and we took, it knows; only a raise it has not
    // heard of (the peer's) lies above that.
    const said = baseRaw !== undefined && baseRaw >= 0 ? baseRaw : undefined;
    // Finding 1702: ...unless it names the very figure we answered its last claim with: that one it has heard.
    const base = said === undefined || said === player.bountyTold ? said : Math.max(said, player.bountyClaimed ?? 0);
    const claimed = bounty;
    // Finding 1702: a base ABOVE the record is a total from before we took its own fine (the report of a crime crossed
    // the payment): only what it changed since is news. Taken whole, the paid fine was on the record again.
    if (player.system !== true && base !== undefined && base !== (player.bounty ?? 0)) {
      bounty = Math.min(MAX_BOUNTY, Math.max(0, (player.bounty ?? 0) + (claimed - base))); // integration: the rebased figure keeps wire's bound
    }
    // ECONOMY FIX 8. (a) An ARREST is held open: the arrest window takes no lock and stamps
    // nothing on close, so a player who read the guard's lines for more than 10 s had the fine
    // refused and was arrested again. It stands while that window is open (arrestStands).
    // (b) Otherwise the player is talking (lock held, however long) or let go within 10 s --
    // and the NPC must be a known guard (fineGuardCheck), not any shopkeeper.
    const now = Date.now();
    const arrested = this.arrestStands(player, now);
    const talked = this.holdsDialogue(player.id)
      || (player.lastDialogueAt !== undefined && now - player.lastDialogueAt <= Quests.GUEST_WRITE_GRACE_MS);
    // Finding 1440: ...or was when the line died: the session before this one knew.
    const cutShort = player.system !== true && !arrested && !talked && bounty < (player.bounty ?? 0)
      ? lawTalkBefore(this.ctx.players.getCached(player.charId), player.replayFrom ?? player.joinedWorldAt, now) : undefined;
    const spokenTo = cutShort?.key ?? player.lastTalkKey;
    // Finding 2911: IN CREATION THE GUARD'S FIRST WORD SETTLES IT. The player's own game runs the guards there, so no arrest is known here, and
    // the original's greeting for them takes the goods back and sets the price to 0 as the window opens. All of it, and only what was earned there.
    const creation = player.system !== true && player.inChargen === true && isChargenArea(player.cellKey);
    const letOff = creation && bounty === 0 && (player.bounty ?? 0) > 0 && (player.bounty ?? 0) <= (player.bountyInCreation ?? 0);
    if (letOff) log('info', 'quest.crime_settled_in_chargen', { from: player.name, have: player.bounty ?? 0 });
    let nonGuard = false;
    if (player.system !== true && !letOff && !arrested && (talked || cutShort) && bounty < (player.bounty ?? 0)
        && !(spokenTo !== undefined && this.isGuard(spokenTo))) {
      nonGuard = true;
      log('warn', 'quest.crime_drop_nonguard', { from: player.name, have: player.bounty ?? 0, got: bounty, npc: spokenTo ?? null, mode: this.fineGuardCheck });
      this.ctx.noteAnomaly?.(player.accountKey, 'crime_drop_nonguard');
    }
    if (player.system !== true && !letOff && ((!talked && !arrested && !cutShort) || (nonGuard && this.fineGuardCheck === 'enforce')) && bounty < (player.bounty ?? 0)) {
      const have = player.bounty ?? 0;
      log('warn', 'quest.crime_drop_refused', { from: player.name, have, got: bounty });
      this.ctx.noteAnomaly?.(player.accountKey, 'crime_drop');
      // Not silent (backlog 386): the client would otherwise keep 0 while the peer keeps hunting.
      player.bountyTold = have;
      player.peer.sendEvent('CrimeUpdate', { bounty: have });
      return;
    }
    const before = player.bounty ?? 0;
    // OT3-477 (OBSERVE): theft, trespass, pickpocket and werewolf bounties are decided by the
    // thief's own client; the server cannot yet roll detection for them. Until the peer does,
    // record every client-claimed raise, whether the peer corroborated a crime of its own just
    // before, and the kind, so a client that never reports (or inflates) shows in the log.
    if (player.system !== true && bounty > before) {
      const peerAt = this.peerCrimeAt.get(player.id);
      log('info', 'quest.crime_client_report', {
        from: player.name, kind: typeof kind === 'string' ? kind : null, delta: bounty - before, total: bounty,
        peerCorroborated: peerAt !== undefined && Date.now() - peerAt <= 30_000,
      });
    }
    if (creation) player.bountyInCreation = bounty > before ? (player.bountyInCreation ?? 0) + bounty - before : Math.min(player.bountyInCreation ?? 0, bounty);
    if (bounty < before) {
      // Paid: the arrest is over. Finding 1538: not while some of it is left. The Morag Tong's writs lower the bounty to what
      // they do not cover, and the same guard then asks for that.
      if (bounty === 0) delete player.arrestBy;
      // Finding 153: a sentence's release (the jail screen, after the window closes) may follow.
      if (player.system !== true) player.sentenceAt = now;
    }
    const lowered = bounty < before && player.system !== true;
    this.ctx.players.update(player.charId, (doc) => { doc.bounty = bounty; if (lowered && bounty === 0) delete doc.lawTalk; });
    player.bounty = bounty;
    player.bountyClaimed = claimed;
    (this.ctx.peerFor ? this.ctx.peerFor(player.cellKey) : this.ctx.worldPeer?.())?.peer.sendEvent('CrimeUpdate', { bounty, byId: player.id, ...this.charKey(player), ...(typeof kind === 'string' ? { kind } : {}) });
    if (before > 0 && bounty === 0 && player.system !== true) this.crimeCleared(player);
    if (bounty !== claimed) { player.bountyTold = bounty; player.peer.sendEvent('CrimeUpdate', { bounty }); } // converge the client
    if (player.system !== true) this.thiefShout(player, bounty > before, kind);
  }

  // OT3-510: "THIEF!" FOR EVERYONE IN EARSHOT. Theft is judged on the thief's own client, whose
  // witness shouts there and nowhere else. No new claim: the shout rides a bounty RAISE this
  // player's own CrimeUpdate already made (the cost of asking is a real bounty), tagged
  // kind 'theft' by the client that heard its own witness shout (the tag may come with the raise
  // or on a re-send of the same figure up to THIEF_SHOUT_WINDOW_MS after it). One shout per
  // raise, at most one per THIEF_SHOUT_GAP_MS per player. The PEER picks the witness (an NPC
  // it simulates near this player's avatar) and its engine picks the line; the line comes back
  // as an ordinary peer ActorSay, so every viewer hears the same shout.
  static readonly THIEF_SHOUT_WINDOW_MS = 3000;
  static readonly THIEF_SHOUT_GAP_MS = 3000;
  private readonly thiefRaise = new Map<number, { at: number; shouted: boolean }>();
  private readonly thiefShoutAt = new Map<number, number>();
  private thiefShoutOn = true;
  setThiefShout(on: boolean): void { this.thiefShoutOn = on; }
  private thiefShout(player: Player, raised: boolean, kind: LValue | undefined): void {
    const now = Date.now();
    if (raised) {
      if (this.thiefRaise.size >= 10_000) this.thiefRaise.clear(); // bounded
      this.thiefRaise.set(player.id, { at: now, shouted: false });
    }
    if (!this.thiefShoutOn || (kind !== 'theft' && kind !== 'pickpocket' && kind !== 'trespass')) return; // trespass: finding 2661, "Intruder!"
    const r = this.thiefRaise.get(player.id);
    if (!r || r.shouted || now - r.at > Quests.THIEF_SHOUT_WINDOW_MS) return;
    const last = this.thiefShoutAt.get(player.id);
    if (last !== undefined && now - last < Quests.THIEF_SHOUT_GAP_MS) return;
    r.shouted = true;
    if (this.thiefShoutAt.size >= 10_000) this.thiefShoutAt.clear();
    this.thiefShoutAt.set(player.id, now);
    const pr = this.ctx.peerFor ? this.ctx.peerFor(player.cellKey) : this.ctx.worldPeer?.();
    if (!pr || !player.cellKey) return;
    pr.peer.sendEvent('CrimeShout', { byId: player.id, cellKey: player.cellKey, kind });
    log('info', 'quest.thief_shout', { from: player.name, cellKey: player.cellKey, kind });
  }

  // Dialogue topics: the character's own knowledge, persisted with its journal (OT3-51).
  // OT3-278 (state F7): faction reactions a script changed (ModFactionReaction/SetFactionReaction),
  // per character: 'a|b' -> value, capped. Replayed in JournalSync.factionReactions. A reaction is
  // a dialogue modifier of this character's own engine; shape and range only.
  private factionReactions(player: Player, body: LTable): void {
    const list = body.get('list');
    if (!(list instanceof Map) || list.size === 0 || list.size > MAX_REACTIONS_PER_EVENT) {
      this.drop(player, 'FactionReactions', 'invalid shape');
      return;
    }
    const got: [string, number][] = [];
    for (const [, v] of list) {
      if (!(v instanceof Map)) continue;
      const a = str(v.get('a'), MAX_TOPIC_ID), b = str(v.get('b'), MAX_TOPIC_ID), n = v.get('v');
      if (!a || !b || a.includes('"') || b.includes('"') || typeof n !== 'number' || !Number.isInteger(n) || Math.abs(n) > 1000) continue;
      got.push([`${a}|${b}`, n]);
    }
    if (got.length === 0) return;
    this.ctx.players.update(player.charId, (doc) => {
      const m: Record<string, number> = Object.assign(Object.create(null), doc.factionReactions ?? {});
      for (const [k, n] of got) if (k in m || Object.keys(m).length < MAX_REACTIONS) m[k] = n;
      doc.factionReactions = { ...m };
    });
  }

  private topics(player: Player, body: LTable): void {
    const list = body.get('topics');
    // OT3-278 (state F4): the Topics-tab entries ride along (an entry under a topic already
    // known comes with an empty `topics`). References only: topic id, INFO id, speaker name.
    const rawEntries = body.get('entries');
    if (rawEntries instanceof Map && rawEntries.size > 0 && rawEntries.size <= MAX_TOPIC_ENTRIES_PER_EVENT) {
      const entries: { t: string; i: string; a: string }[] = [];
      for (const [, v] of rawEntries) {
        if (!(v instanceof Map)) continue;
        const t = str(v.get('t'), MAX_TOPIC_ID), i = str(v.get('i'), MAX_TOPIC_ID);
        const a = typeof v.get('a') === 'string' ? (v.get('a') as string).slice(0, 64) : '';
        if (t && i) entries.push({ t, i, a });
      }
      if (entries.length > 0) {
        this.ctx.players.update(player.charId, (doc) => {
          const log = doc.topicLog ?? [];
          const have = new Set(log.map((e) => `${e.t}\0${e.i}`));
          for (const e of entries) if (!have.has(`${e.t}\0${e.i}`)) { have.add(`${e.t}\0${e.i}`); log.push(e); }
          doc.topicLog = log.slice(-MAX_TOPIC_LOG);
        });
      }
      if (!(list instanceof Map) || list.size === 0) return;
    }
    if (!(list instanceof Map) || list.size === 0 || list.size > MAX_TOPICS_PER_EVENT) {
      this.drop(player, 'TopicsLearned', 'invalid shape');
      return;
    }
    const topics: string[] = [];
    for (const [, v] of list) {
      const id = str(v, MAX_TOPIC_ID);
      if (!id) { this.drop(player, 'TopicsLearned', 'bad topic id'); return; }
      topics.push(id);
    }
    // OT3-319: an OnDeath AddTopic that ran in a bystander's engine.
    if (this.ctx.killEffects && !this.ctx.killEffects.allowEffect(player, 'topic', topics.join(','))) return;
    // Persisted with the journal (backlog 51): relayed live and then forgotten, so a relog
    // greeted every NPC with the topics this character had already learned missing.
    this.ctx.players.update(player.charId, (doc) => {
      const set = new Set(doc.topics ?? []);
      for (const t of topics) set.add(t);
      doc.topics = [...set].slice(-MAX_TOPICS);
    });
  }

  // --------------------------------------------------------- dialogue locks

  // OT3-155: any number of players may converse with one NPC at once. Each conversation runs
  // on its talker's own client against their own character, so nothing is contended; the
  // grant still gates the actor facts a talker may state (worldstate.ts) and parks the NPC.
  private dialogueLock(player: Player, body: LTable, asked?: string): void {
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    const want = body.get('want');
    // A content ref, or the net id of a runtime actor the holder named (a script-placed
    // quest NPC is one): the lock keys on ref.key either way.
    if (!ref || !cellKey || typeof want !== 'boolean') {
      this.drop(player, 'DialogueLock', 'invalid shape');
      return;
    }
    const talkers = this.dialogueLocks.get(ref.key);
    // #361/#366 (403): lastDialogueAt is stamped only on a GRANTED lock or a real release --
    // a refused request (far cell, held by someone else) is not a conversation and must not
    // buy the same-cell jump or bounty-drop passes.
    if (!want) {
      if (talkers?.has(player.id)) {
        if (!player.system) { player.lastDialogueAt = Date.now(); cureCheck.noteTalk(player, undefined); this.lawTalk(player, ref.key, Quests.GUEST_WRITE_GRACE_MS); } // OT3-322
        this.endTalk(ref.key, player.id);
        // A dialogue's consequences land AFTER the window closes -- a taunted NPC or a guard
        // whose arrest was resisted starts combat on "Goodbye" -- and the client's report of
        // that state polls at 1 Hz. Keep "who was just talking to it" for a moment.
        this.noteRecent(recentKey(ref.key, player.id), { at: Date.now() });
      }
      // OT3-352 (s340): marked as the answer to a RELEASE. Unmarked, a client that let go and
      // at once asked again (a 'noopen' release, then the re-run activation landing late at
      // 1-2 fps) read this ack as the refusal of its new request and ignored the real grant
      // that followed: the server kept the lock and the park, the client thought it held
      // nothing and never released, and the NPC stood parked through the escort it was given.
      player.peer.sendEvent('DialogueLockResult', { ref: refBody(ref), granted: false, released: true });
      return;
    }
    // #367: you talk to what you can see, and to one NPC at a time -- a new request ends the
    // conversation the client claims it is still having (it can only have one window open).
    if (!player.system && !cellsVisible(player.cellKey, cellKey)) {
      this.drop(player, 'DialogueLock', 'lock from afar');
      player.peer.sendEvent('DialogueLockResult', { ref: refBody(ref), granted: false });
      return;
    }
    // OT3-566: a grant parks the NPC for everyone and admits this talker's facts about it; the
    // ref was never tied to the named cell. Refused like a lock from afar when the holder streams
    // that actor only somewhere the claim cannot mean, or (a net object, a content ref) the world
    // knows it elsewhere; and two requests a second (a new request ends the last conversation and
    // moves the park). Nothing is released or stamped by a refused request.
    if (!player.system) {
      const miss = !this.withinRate(player, 'DialogueLock') ? 'rate' : this.ctx.refClaim?.(player, 'DialogueLock', cellKey, ref, 'touch');
      if (miss !== undefined) {
        if (miss !== 'rate') this.drop(player, 'DialogueLock', miss === 'far' ? 'speaker out of reach' : 'speaker is not in the named cell');
        player.peer.sendEvent('DialogueLockResult', { ref: refBody(ref), granted: false });
        return;
      }
    }
    const routed = player.system ? undefined : this.ctx.variantRoute?.(player, cellKey, ref.key);
    // Finding 1992: held by the name of their copy, also before it runs: without it the one at home stood still beside a stranger.
    const coming = player.system || routed !== undefined ? undefined : this.ctx.comingCopy?.(player, cellKey, ref.key);
    const vphase = routed ?? coming ?? undefined;
    // OT3-278 (dialogue F6) / OT3-790: as vanilla, an NPC refuses a talk with the one it is
    // fighting; one fighting ANOTHER player, following, escorting or arresting one, is talked to WALKING:
    // never parked, so their fight or their quest does not stall.
    // Finding 904: so does the copy of it a private fight or an escort made, by its own foe and leader.
    let busy = player.system ? undefined : this.ctx.npcBusyFor?.(ref.key, player, vphase !== undefined ? { cellKey, vphase } : undefined);
    // OT3-827 (s716 on 780a3d98): A FORCED GREETING IS NOT AN ACTIVATION. Vanilla refuses a talk
    // with the one an NPC fights in Npc::activate only; mwscript ForceGreeting (OpForceGreeting)
    // opens the window whatever the fight. The client says `forced` when the window is already open
    // (quests.lua onDialogueForced). Refused, it shut the window: B's barilzarScript greeting (whose
    // own result is StartCombat Player) never showed, because the peer's Barilzar already fought B.
    // Granted walking, as 'fighting': the fight is never frozen by a park.
    if (busy === 'combat' && body.get('forced') === true) busy = 'fighting';
    if (busy === 'combat') {
      this.drop(player, 'DialogueLock', 'busy_combat');
      player.peer.sendEvent('DialogueLockResult', { ref: refBody(ref), granted: false, reason: 'busy_combat' });
      return;
    }
    if (!player.system) { this.releaseDialogueLocks(player.id); player.lastDialogueAt = Date.now(); player.lastTalkKey = ref.key; player.lastTalkCell = cellKey; this.lawTalk(player, ref.key); this.noteTalk(player, ref.key); }
    let map = this.dialogueLocks.get(ref.key);
    if (!map) this.dialogueLocks.set(ref.key, (map = new Map()));
    const now = Date.now();
    const park = busy === undefined && coming !== null && this.parkAllowed(ref.key, player.id, cellKey, now);
    map.set(player.id, { cellKey, ref, at: now, ...(vphase !== undefined ? { vphase } : {}), parked: park, ...(asked !== undefined ? { asked } : {}) });
    if (!player.system) {
      for (const [k, v] of this.talkStarts) if (now - v.since > Quests.TALK_START_MS) this.talkStarts.delete(k);
      const stored = this.ctx.players?.getCached(player.charId)?.dispositions?.[ref.key];
      const m = stored ? (stored.m ?? this.modOf(ref.key, stored.d)) : 0;
      this.talkStarts.set(recentKey(ref.key, player.id), { since: now, ...(m !== undefined ? { m } : {}) });
    }
    // Parked while anyone talks (within the cap); it turns to face the latest talker.
    if (park) this.holdForDialogue(ref, cellKey, true, player.id, vphase);
    else log('info', 'quests.dialogue_not_parked', { ref: ref.key, by: player.name, why: busy ?? 'park_cap' });
    if (!player.system) this.ctx.ghostEngage?.(player, 'talk', cellKey, ref.key, vphase); // OT3-274
    // OT3-322: the speaker's dialogue results may cure (a healer, a Temple/Cult blessing).
    // OT3-951: the speaker is the ref just granted (claimed in the named cell above), as the server
    // knows it (cureCheck.speakerOf); never the client's `rid`.
    if (!player.system) cureCheck.noteTalk(player, cureCheck.speakerOf?.(cellKey, ref.key) ?? '');
    player.peer.sendEvent('DialogueLockResult', { ref: refBody(ref), granted: true });
  }

  /** OT3-3528: a talk asked for over the line of a cell is held in the cell where the player's own copy stands: the check of their world,
   *  the reach, the hold and its end all take that one. Returns the cell the page named, when it was another. */
  private talkNextDoor(player: Player, body: LTable): string | undefined {
    if (player.system || body.get('want') !== true || !this.ctx.ownCopyNextDoor) return undefined;
    const ref = parseObjRef(body), cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    if (ref?.kind !== 'ref' || !cellKey) return undefined;
    const near = this.ctx.ownCopyNextDoor(player, cellKey, ref.key);
    if (near === undefined) return undefined;
    body.set('cellKey', near);
    log('info', 'quests.talk_next_door', { from: player.name, ref: ref.key, asked: cellKey, cellKey: near });
    return cellKey;
  }

  // OT3-267: talking to, or activating, an actor or object that is absent from the requester's
  // phase of the cell is refused. A dialogue request gets the ordinary refusal; letting go of a
  // conversation (want=false) always passes.
  private refusedAcrossPhase(player: Player, name: string, body: LTable): boolean {
    if (player.system || !this.ctx.phaseRefused) return false;
    if (name !== 'DialogueLock' && name !== 'ObjectActivated' && name !== 'ScriptActivate') return false;
    if (name === 'DialogueLock' && body.get('want') !== true) return false;
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    if (!ref || !cellKey) return false;
    if (name === 'ObjectActivated' && this.ctx.ownBody?.(player, cellKey, ref.key)) return false; // finding 2912: searching it is no talk
    if (!this.ctx.phaseRefused(player, name, cellKey, ref.key)) return false;
    this.drop(player, name, 'absent_in_phase');
    if (name === 'DialogueLock') player.peer.sendEvent('DialogueLockResult', { ref: refBody(ref), granted: false, reason: 'absent_in_phase' });
    return true;
  }

  // #77: in single player the world stops for a conversation; here the holder kept the NPC
  // wandering, so it walked off on everyone else's screen and the talker's copy jumped to
  // wherever it had got to when the window closed. The holder parks the NPC (a distance-0
  // Wander on top of its stack, companion.lua) for as long as the lock is held.
  // `by`: who is talking, so the holder can turn the NPC to face them -- the engine's own
  // greeting turn (actors.cpp updateGreetingState) faces the PEER's dummy player, not them.
  private holdForDialogue(ref: ObjRef, cellKey: string, hold: boolean, by?: number, vphase?: string, again = false): void {
    const holderId = this.ctx.holderOf?.(cellKey);
    const holder = holderId === undefined ? undefined : this.ctx.roster.get(holderId);
    // Logged both ways: "they walked away while I talked" is either a hold nobody could take
    // (no holder for that cell) or one the peer did not apply (its [mp] dialogue hold line).
    log('info', 'quests.dialogue_hold', { ref: ref.key, cellKey, hold, holder: holder?.inWorld ? holder.name : null, vphase: vphase ?? null });
    if (!holder?.inWorld) return;
    holder.peer.sendEvent('ActorAI', { ...objRefToJs(ref), cellKey, epoch: 0, hold, ...(hold && by !== undefined ? { by } : {}),
      ...(vphase !== undefined ? { vphase } : {}), ...(again ? { again } : {}) });
  }
  /** Finding 866: the cell has another engine (the peer started again, another one took over): whoever is in a
   *  conversation there stays parked. `again`: it stands as the snapshot has it, turned to its talker already. */
  replayHolds(cellKey: string): void {
    for (const talkers of this.dialogueLocks.values()) {
      const said = new Set<string | undefined>(); // the original and a private copy are parked apart
      for (const [playerId, t] of talkers) {
        if (!t.parked || t.cellKey !== cellKey || said.has(t.vphase)) continue;
        said.add(t.vphase);
        this.holdForDialogue(t.ref, cellKey, true, playerId, t.vphase, true);
      }
    }
  }

  // OT3-278 outbox: a conversation that ended while the connection was already dead sent its
  // ActorDisposition into that socket; the replay arrives on the NEXT session, after the lock
  // went with the old one. What the character was talking to when its session closed is kept
  // here for a short while, and admits that one replay (worldstate.ts ActorDisposition).
  private readonly droppedTalks = new Map<string, number>();
  private readonly droppedTold = new Map<string, Set<string>>(); // finding 1442: what each has admitted already
  private static readonly DROPPED_TALK_MS = 120_000;
  /** Finding 1445: a line can be dead for longer than that. An older talk still admits what the page says first thing: in the
   *  first minute of the next session. */
  private static readonly DROPPED_TALK_KEEP_MS = 6 * 3_600_000;
  private static readonly DROPPED_TALK_REPLAY_MS = 60_000;
  noteDroppedTalks(player: Player, now = Date.now()): void {
    if (player.system) return;
    for (const [k, at] of this.droppedTalks) if (now - at > Quests.DROPPED_TALK_KEEP_MS) { this.droppedTalks.delete(k); this.droppedTold.delete(k); }
    const note = (key: string): void => { this.droppedTalks.set(`${player.charId}|${key}`, now); this.droppedTold.delete(`${player.charId}|${key}`); };
    for (const [key, talkers] of this.dialogueLocks) if (talkers.has(player.id)) note(key);
    for (const [k, r] of this.recentlyHeld) { // ...or had just stopped talking to (the lock's own 5 s grace)
      const tail = `#${player.id}`;
      if (k.endsWith(tail) && now - r.at <= (r.ttl ?? Quests.RECENT_LOCK_MS)) note(k.slice(0, -tail.length));
    }
  }
  /** Single use: true once for a (character, NPC) pair noted above, inside the window. Finding 1442: once for each kind of
   *  result (`what`): one talk can change what the NPC thinks of them and have it come along. */
  takeDroppedTalk(refKey: string, charId: string, now = Date.now(), what = 'disposition', joinedAt?: number): boolean {
    const k = `${charId}|${refKey}`;
    const at = this.droppedTalks.get(k) ?? this.talkBefore(refKey, charId);
    if (at === undefined || now - at > Quests.DROPPED_TALK_KEEP_MS) return false;
    if (now - at > Quests.DROPPED_TALK_MS && !(joinedAt !== undefined && at <= joinedAt && now - joinedAt <= Quests.DROPPED_TALK_REPLAY_MS)) return false;
    const told = this.droppedTold.get(k) ?? new Set<string>();
    if (told.has(what)) return false;
    this.droppedTold.set(k, told.add(what));
    return true;
  }
  // Finding 2530: A SERVER THAT IS KILLED WRITES NO LIST. The page says "they come along" to the next process, which knew of no talk and
  // refused it, while the stage of the same line was taken: 28 speakers of the game never say it again (finding 414). So whom they talk to is on
  // the record from the talk's beginning, and the last one before this process began admits what a note of `droppedTalks` would.
  private readonly startedAt = Date.now();
  private noteTalk(player: Player, refKey: string): void {
    const was = this.ctx.players?.getCached(player.charId)?.lastTalk, at = Date.now();
    if (!player.charId || (was?.ref === refKey && was.at >= this.startedAt && at - was.at < 60_000)) return;
    this.ctx.players.update(player.charId, (doc) => { doc.lastTalk = { ref: refKey, at }; }, 'soon');
  }
  private talkBefore(refKey: string, charId: string): number | undefined {
    const t = this.ctx.players?.getCached(charId)?.lastTalk;
    return t?.ref === refKey && t.at < this.startedAt ? t.at : undefined;
  }
  // OT3-557: ACROSS A GRACEFUL RESTART. close() disconnects every session first (each one notes
  // its talks above), so a conversation the restart cut has its entry here; its ActorDisposition
  // is replayed into the NEXT process, which held no entry and refused it (the disposition the
  // talk earned was lost on every deploy). Like the departures (departures.ts) the live entries go
  // to a file at shutdown and the next boot reads it once. Wall clock: the downtime counts. A
  // crash writes nothing: `lastTalk` above stands in for it.
  saveDroppedTalks(path: string, now = Date.now()): number {
    const rows: [string, number][] = [];
    for (const [k, at] of this.droppedTalks) if (now - at <= Quests.DROPPED_TALK_KEEP_MS) rows.push([k, at]);
    if (rows.length === 0) { try { unlinkSync(path); } catch { /* none */ } return 0; }
    writeFileSync(path, JSON.stringify({ v: 1, talks: rows }), { mode: 0o600 });
    return rows.length;
  }
  /** Read once and delete (a file left behind must not be replayed by a later boot). */
  loadDroppedTalks(path: string, now = Date.now()): number {
    if (!existsSync(path)) return 0;
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { raw = null; }
    try { unlinkSync(path); } catch { /* already gone */ }
    const r = raw as { v?: unknown; talks?: unknown } | null;
    if (r?.v !== 1 || !Array.isArray(r.talks)) return 0;
    let n = 0;
    for (const row of r.talks.slice(-Quests.MAX_DROPPED_TALKS)) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || !row[0].includes('|') || row[0].length > 512) continue;
      const at = row[1];
      if (typeof at !== 'number' || !Number.isFinite(at) || at > now + 60_000 || now - at > Quests.DROPPED_TALK_KEEP_MS) continue;
      this.droppedTalks.set(row[0], at);
      n++;
    }
    return n;
  }
  private static readonly MAX_DROPPED_TALKS = 10_000;

  // Release every lock held by a player (disconnect), or only those bound to a cell they
  // just left (cell change) — walking away ends the conversation.
  releaseDialogueLocks(playerId: number, onlyCellKey?: string, grace = false): void {
    for (const [key, talkers] of [...this.dialogueLocks]) {
      const mine = talkers.get(playerId);
      if (!mine) continue;
      if (onlyCellKey !== undefined && mine.cellKey !== onlyCellKey && mine.asked !== onlyCellKey) continue;
      this.endTalk(key, playerId);
      // A CELL CHANGE gets the same grace as a Goodbye: a travel service moves the player (this
      // release) and its fare lands a frame later (worldstate.ts merchantGold isDialogueHolder).
      if (grace) this.noteRecent(recentKey(key, playerId), { at: Date.now() });
    }
  }

  // OT3-168: any quest event (topic, journal, disposition-bearing dialogue) is the talker
  // still talking. A conversation with none for DIALOGUE_IDLE_MS is over: an AFK player or a
  // stalled bot no longer parks a quest NPC for everyone. Disconnect already releases.
  private touchDialogue(playerId: number, now: number): void {
    for (const talkers of this.dialogueLocks.values()) {
      const mine = talkers.get(playerId);
      if (mine) mine.at = now;
    }
  }

  /** OT3-1063 finding 222: a service window's own traffic (a barter's ops, a reopened Barter,
   *  the pack's gold moving at a trainer or spell merchant) is the talker still talking to that
   *  NPC. Only quest events touched the lock, and a service window sends none, so a player
   *  trading or reading a spell list for DIALOGUE_IDLE_MS had the window closed as idle. Touches
   *  only a lock the player already holds on that ref: an AFK talker sends none of this. */
  touchTalk(refKey: string, playerId: number, now = Date.now()): void {
    const mine = this.dialogueLocks.get(refKey)?.get(playerId);
    if (mine) mine.at = now;
  }

  /** Finding 2931: the cap is there for the others: does anybody but `playerId` see the cell the NPC stands in? */
  private othersNear(cellKey: string, playerId: number): boolean {
    for (const p of this.ctx.roster.inWorld()) if (!p.system && p.id !== playerId && cellsVisible(p.cellKey, cellKey)) return true;
    return false;
  }
  private overCap(refKey: string, playerId: number, cellKey: string, now: number): boolean {
    const cap = this.ctx.dialogueParkMs?.() ?? 0, b = this.parkBudget.get(recentKey(refKey, playerId));
    return cap > 0 && b !== undefined && b.held + (b.since === undefined ? 0 : now - b.since) >= cap && this.othersNear(cellKey, playerId);
  }

  // OT3-278: may this player park this NPC now? The budget is spent by their talks with it and is
  // reset only after they have stayed away from it for as long as the cap.
  private parkAllowed(refKey: string, playerId: number, cellKey: string, now: number): boolean {
    const cap = this.ctx.dialogueParkMs?.() ?? 0;
    if (cap <= 0) return true;
    const k = recentKey(refKey, playerId);
    let b = this.parkBudget.get(k);
    if (!b || (b.lastEnd !== undefined && now - b.lastEnd >= cap)) this.parkBudget.set(k, (b = { held: 0 }));
    b.lastEnd = undefined;
    b.since ??= now;
    return !this.overCap(refKey, playerId, cellKey, now);
  }

  expireIdleDialogue(now = Date.now()): void {
    const cap = this.ctx.dialogueParkMs?.() ?? 0;
    for (const [key, talkers] of [...this.dialogueLocks]) {
      for (const [playerId, t] of [...talkers]) {
        if (now - t.at < DIALOGUE_IDLE_MS) continue;
        log('info', 'quests.dialogue_idle_released', { ref: key, playerId, idleMs: now - t.at });
        // OT3-278 (dialogue F8): not silent. The client closes the window and sends what the
        // conversation agreed (disposition, follow, travel); the grace below admits it.
        const p = this.ctx.roster.get(playerId);
        this.endTalk(key, playerId);
        this.noteRecent(recentKey(key, playerId), { at: now, ttl: Quests.IDLE_COMMIT_MS });
        p?.peer.sendEvent('DialogueLockResult', { ref: refBody(t.ref), granted: false, reason: 'idle' });
      }
      // OT3-278 (dialogue F6): the park ends at the cap (while somebody else is there, finding 2931), or once the NPC is busy with another
      // player (it started following or fighting someone); the conversation itself goes on.
      for (const [playerId, t] of talkers) {
        if (!t.parked) continue;
        const p = this.ctx.roster.get(playerId);
        const busy = p ? this.ctx.npcBusyFor?.(key, p, t.vphase !== undefined ? { cellKey: t.cellKey, vphase: t.vphase } : undefined) : undefined;
        if (!(busy !== undefined || this.overCap(key, playerId, t.cellKey, now))) continue;
        t.parked = false;
        log('info', 'quests.dialogue_park_ended', { ref: key, playerId, why: busy ?? 'park_cap' });
        if (![...talkers.values()].some((o) => o.parked && o.vphase === t.vphase)) this.holdForDialogue(t.ref, t.cellKey, false, undefined, t.vphase);
      }
    }
    for (const [k, b] of this.parkBudget) if (b.lastEnd !== undefined && now - b.lastEnd >= Math.max(cap, 1)) this.parkBudget.delete(k);
  }

  /** Finding 770: the copy somebody talks to goes on under another key (their quest moved on in the talk, or it
   *  walked through a door): the end of the talk lets go of that one. Under the old key it stood still for good. */
  copyRenamed(fromCell: string, refKey: string, phase: string, toCell: string, toPhase: string): void {
    this.greetOwners.rename(fromCell, refKey, phase, toCell, toPhase); // finding 775
    for (const held of this.greetHeld.values()) { const at = held.get(refKey); if (at?.cellKey === fromCell) at.cellKey = toCell; }
    for (const t of this.dialogueLocks.get(refKey)?.values() ?? []) {
      if (t.vphase === phase && t.cellKey === fromCell) { t.vphase = toPhase; t.cellKey = toCell; }
    }
  }

  // One talker leaves; the NPC is let go when the last one does.
  private endTalk(refKey: string, playerId: number): void {
    const talkers = this.dialogueLocks.get(refKey);
    const mine = talkers?.get(playerId);
    if (!talkers || !mine) return;
    talkers.delete(playerId);
    if (talkers.size === 0) this.dialogueLocks.delete(refKey);
    this.ctx.ghostRelease?.(playerId, refKey); // OT3-274: the talk ghost lingers, then fades
    const b = this.parkBudget.get(recentKey(refKey, playerId));
    if (b) {
      b.lastEnd = Date.now();
      if (b.since !== undefined) b.held += Math.max(0, b.lastEnd - b.since);
      b.since = undefined;
    }
    // Let go of the copy this talker held once nobody else parks that same copy (OT3-278: a
    // talker who never parked it, or whose park ran out, has nothing to let go of).
    if (!mine.parked) return;
    for (const t of talkers.values()) if (t.vphase === mine.vphase && t.parked) return;
    this.holdForDialogue(mine.ref, mine.cellKey, false, undefined, mine.vphase);
  }

  // recentKey(refKey, playerId) -> when that player stopped talking to it (or was forced to).
  private readonly recentlyHeld = new Map<string, { at: number; ttl?: number }>();
  // OT3-565: entries were deleted only by a lookup of that exact key, so lock/unlock pairs on
  // client-chosen refs grew this for the life of the process (and every check scans it).
  private noteRecent(k: string, v: { at: number; ttl?: number }): void {
    if (this.recentlyHeld.size >= 4096) {
      for (const [kk, r] of this.recentlyHeld) if (v.at - r.at > (r.ttl ?? Quests.RECENT_LOCK_MS)) this.recentlyHeld.delete(kk);
      if (this.recentlyHeld.size >= 8192) this.recentlyHeld.delete(this.recentlyHeld.keys().next().value as string);
    }
    this.recentlyHeld.set(k, v);
  }
  private static readonly RECENT_LOCK_MS = 5_000;
  private static readonly FORCED_DIALOGUE_MS = 120_000;
  /** Finding 1534: AN ARREST STANDS AS LONG AS ITS WINDOW IS OPEN, however long the player thinks it over: the
   *  window has no lock, but the page says that one is open (UiBusy, every 20 s). For FORCED_DIALOGUE_MS without that word. */
  arrestStands(player: Player, now = Date.now()): boolean {
    const at = player.arrestBy?.at;
    if (at === undefined) return false;
    if (now - at <= Quests.FORCED_DIALOGUE_MS) return true;
    const open = this.ctx.windowSince?.(player);
    return open !== undefined && open <= at + Quests.ARREST_OPENS_MS;
  }
  /** The guard's window is on the screen this long after the peer's word at the latest. */
  private static readonly ARREST_OPENS_MS = 10_000;
  // OT3-278: after an idle release, the window the client has to send what was agreed.
  private static readonly IDLE_COMMIT_MS = 30_000;
  // #44: an arrest dialogue is forced onto the wanted player's screen by the peer (no lock is
  // requested, backlog 343), yet "the guard now fights me" needs the holder gate to pass.
  // The peer names the guard and the player; the player counts as its holder for a while.
  /** Economy fix 8: the peer arrested this player by this guard (connection.ts PlayerArrest).
   *  The arrest is held open for FORCED_DIALOGUE_MS, and the guard becomes a known guard. */
  noteArrest(player: Player, guardKey: string): void {
    const now = Date.now(), prev = player.arrestBy;
    const others = prev && now - prev.at <= Quests.FORCED_DIALOGUE_MS
      ? [prev.key, ...(prev.others ?? [])].filter((k) => k !== guardKey).slice(0, 8) : [];
    player.arrestBy = { key: guardKey, at: now, ...(others.length > 0 ? { others } : {}) };
    if (this.knownGuards.size >= 50_000) this.knownGuards.clear(); // ponytail: bounded
    this.knownGuards.add(guardKey);
    this.lawTalk(player, guardKey, Quests.FORCED_DIALOGUE_MS);
  }
  /** Finding 1440: a wanted character's conversation, on their record (core/lawtalk.ts). `ms`: how long it stands; none: it is open. */
  private lawTalk(player: Player, key: string, ms?: number): void {
    if (!((player.bounty ?? 0) > 0)) return;
    const now = Date.now();
    this.ctx.players.update(player.charId, (doc) => noteLawTalk(doc, key, now, ms === undefined ? undefined : now + ms));
  }
  private readonly knownGuards = new Set<string>();
  /** OT3-780: a placed NPC of class Guard in the content files (ContentTable.isGuardRef, wired in
   *  server.ts). The learned set alone missed every guard that had arrested nobody yet (s654: the
   *  Seyda Neen imperial guard a sentence was served with was flagged crime_drop_nonguard). */
  contentGuard: ((refKey: string) => boolean) | undefined = undefined;
  private isGuard(refKey: string): boolean { return this.knownGuards.has(refKey) || this.contentGuard?.(refKey) === true; }
  private fineGuardCheck: 'enforce' | 'observe' = 'observe';
  setFineGuardCheck(mode: 'enforce' | 'observe', guards?: Iterable<string>): void {
    this.fineGuardCheck = mode;
    for (const g of guards ?? []) this.knownGuards.add(g);
  }

  noteForcedDialogue(refKey: string, playerId: number): void {
    this.noteRecent(recentKey(refKey, playerId), { at: Date.now(), ttl: Quests.FORCED_DIALOGUE_MS });
  }
  /** Is (or was, a moment ago) this player talking to this NPC? */
  /** OT3-357: does a player other than `playerId` hold a conversation with the ref right now? */
  heldByOther(refKey: string, playerId: number): boolean {
    for (const id of this.dialogueLocks.get(refKey)?.keys() ?? []) if (id !== playerId) return true;
    return false;
  }

  isDialogueHolder(refKey: string, playerId: number): boolean {
    if (this.dialogueLocks.get(refKey)?.has(playerId)) return true;
    const k = recentKey(refKey, playerId);
    const recent = this.recentlyHeld.get(k);
    if (recent && Date.now() - recent.at <= (recent.ttl ?? Quests.RECENT_LOCK_MS)) return true;
    if (recent) this.recentlyHeld.delete(k);
    const p = this.ctx.roster.get(playerId); // finding 1534: the guard whose arrest is still on the screen
    return p?.arrestBy !== undefined && (p.arrestBy.key === refKey || p.arrestBy.others?.includes(refKey) === true) && this.arrestStands(p);
  }

  // ------------------------------------------------- personal disposition (OT3-155)

  /** OT3-446: when this player's live conversation with an NPC began, and their modifier then
   *  (undefined when unknown: an older stored absolute value with no shared base heard). */
  conversationStart(refKey: string, playerId: number): { since: number; m?: number } | undefined {
    return this.talkStarts.get(recentKey(refKey, playerId));
  }

  /** OT3-278: the shared base the cell's holder last broadcast for an NPC (worldstate.ts),
   *  to turn an older client's absolute value into a modifier. Wired in server.ts. */
  sharedDispositionOf?: (refKey: string) => number | undefined;

  /** A conversation changed how an NPC feels about THIS character. Kept on their doc, keyed
   *  by the content ref; runtime (net-id) actors do not outlive the session, so not kept.
   *  OT3-278: `mod` is the character's MODIFIER over the shared base (`d`, the absolute value,
   *  stays for older clients). The holder hears the modifier too, for its AI about this avatar.
   *  Finding 732: `mercantile` is the merchant's own skill as a line left it (absent = this talk said nothing of it). */
  notePersonalDisposition(player: Player, ref: ObjRef, cellKey: string, disposition: number, mod?: number, mercantile?: number): void {
    if (player.system) return;
    const m = mod ?? this.modOf(ref.key, disposition);
    if (m !== undefined) this.tellHolderPersonal(player, ref, cellKey, m);
    if (ref.kind !== 'ref') return;
    this.ctx.players.update(player.charId, (doc) => {
      const all = (doc.dispositions ??= {});
      const mc = mercantile ?? all[ref.key]?.mc;
      delete all[ref.key]; // re-inserted last: the cap drops the least recently changed
      all[ref.key] = { cellKey, d: disposition, ...(m !== undefined ? { m } : {}), ...(mc !== undefined ? { mc } : {}) };
      const keys = Object.keys(all);
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DISPOSITIONS))) delete all[k];
    });
  }

  private modOf(refKey: string, d: number): number | undefined {
    const base = this.sharedDispositionOf?.(refKey);
    return base === undefined ? undefined : Math.max(-100, Math.min(100, Math.round(d - base)));
  }

  private tellHolderPersonal(player: Player, ref: ObjRef, cellKey: string, m: number): void {
    const holderId = this.ctx.holderOf?.(cellKey);
    const holder = holderId === undefined ? undefined : this.ctx.roster.get(holderId);
    if (!holder?.inWorld || holder.id === player.id) return;
    holder.peer.sendEvent('ActorDisposition', { ...objRefToJs(ref), cellKey, epoch: 0, personalFor: player.id, personal: m });
  }

  /** Finding 564: a player usually enters a room before any peer simulates it (the peer takes it up
   *  to 2 s later), so what sendPersonalDispositions tells the holder on entry had nobody to go to.
   *  The holder's own report of an NPC says it has him: the characters near him are told then. */
  tellHolderOfNpc(holder: Player, ref: ObjRef, cellKey: string): void {
    if (ref.kind !== 'ref') return;
    for (const p of this.ctx.roster.humansInWorld()) {
      if (!cellsVisible(p.cellKey, cellKey)) continue;
      const e = this.ctx.players.getCached(p.charId)?.dispositions?.[ref.key];
      // Finding 1533: he has walked, or been moved, out of the cell they talked in: they are told here, and it is kept under this one.
      // Finding 1504: but not by one they do not see, while their own stands where a quest took it.
      if (e && e.cellKey !== cellKey && this.ctx.seesShared?.(p, cellKey, ref.key) !== false) {
        this.tellOwnDisposition(p, ref, cellKey, e);
        this.ctx.players.update(p.charId, (doc) => { const kept = doc.dispositions?.[ref.key]; if (kept) kept.cellKey = cellKey; });
      }
      const m = e && (e.m ?? this.modOf(ref.key, e.d));
      if (m === undefined) continue;
      holder.peer.sendEvent('ActorDisposition', { ...objRefToJs(ref), cellKey, epoch: 0, personalFor: p.id, personal: m });
    }
  }

  /** On entering a cell: reapply this character's own standing with the NPCs there. OT3-278:
   *  as a modifier (`personal`) the client adds to the shared base, so the holder's broadcast
   *  of that base cannot overwrite it; `own` (absolute) when no modifier is known yet, and
   *  `disposition` for clients older than OT3-278 (they overwrite, as they always did).
   *  Finding 1533: outdoors the cells around are loaded too, and who stands there can be talked to over the line.
   *  Told of the entered cell only, such an NPC met the character as a stranger after a login, and the next talk
   *  was kept in place of all there had been. `from`: the cell left; what was in sight from there has been told.
   *  Finding 1504: whom a quest took elsewhere for this character alone stands there, wherever the two last talked. */
  sendPersonalDispositions(player: Player, cellKey: string, from?: string): void {
    const all = this.ctx.players.getCached(player.charId)?.dispositions;
    if (!all) return;
    const came = new Map<string, string>();
    for (const c of [cellKey, ...cellsAround(cellKey)]) for (const a of this.ctx.arrivals?.(player, c) ?? []) came.set(a.refKey, c);
    for (const [key, e] of Object.entries(all)) {
      const at = came.get(key) ?? e.cellKey;
      const near = at === cellKey || (cellsVisible(cellKey, at) && !cellsVisible(from, at));
      const ref = near ? parseRefKey(key) : null;
      if (!ref) continue;
      const m = this.tellOwnDisposition(player, ref, at, e);
      if (m !== undefined) this.tellHolderPersonal(player, ref, at, m);
    }
  }

  private tellOwnDisposition(player: Player, ref: ObjRef, cellKey: string, e: { d: number; m?: number; mc?: number }, heard?: boolean): number | undefined {
    const m = e.m ?? this.modOf(ref.key, e.d);
    player.peer.sendEvent('ActorDisposition', { ...objRefToJs(ref), cellKey, epoch: 0, disposition: e.d, own: e.d,
      ...(m !== undefined ? { personal: m } : {}), ...(e.mc !== undefined ? { mc: e.mc } : {}), ...(heard ? { heard } : {}) });
    return m;
  }
}

// Finding 1958: 500, and the 501st made the character forget whom they had won over first. 3,441 people are placed in the content files.
const MAX_DISPOSITIONS = 4096;
export const MAX_CHAR_MEMBER_VARS = 4000; // OT3-113: NPC locals one character may keep
const recentKey = (refKey: string, playerId: number): string => `${refKey}#${playerId}`;

function refBody(ref: ObjRef): JsLike {
  return ref.kind === 'ref' ? { __refnum: { index: ref.index, contentFile: ref.contentFile } } : ref.netId;
}
