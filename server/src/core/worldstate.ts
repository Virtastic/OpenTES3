// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M3 world objects & containers (PROTOCOL.md §M3). The server is the serialization
// point: every op runs through a single promise queue, so ops apply and rebroadcast in
// server-arrival order even though cell docs load lazily from disk. Relays are
// cell-scoped (same visibility rule as movement) and carry the sender id. Containers
// are transactional: first-opener contents become canonical, take/put conserve items,
// the losing racer gets ok=false.

import { msSince, steadyNow } from './clock';
import type { StageActRef } from '../phase/stageenable';
import { randomUUID } from 'node:crypto';
import { serverLine } from './chat';
import { msg } from '../l10n';
import { lToJs, lserNodeCount, str, finite, type LTable, type LValue, type JsLike, PROTO_KEYS, jsToL } from '../proto/lser';
import { parseObjRef, objRefToJs, netRefKey, parseRefKey, contentRefKey, type ObjRef } from '../proto/ref';
import { WEAKEN_SCRIPT, type Weakening } from './deathweakens';
import { GOLD_PEAK_MS, INPUT_DRIVING_MS, noteCame, type BoughtGoods, type Player, type Roster } from './players';
import { noteUnpaidFee, purseRose, unpaidFee } from './feepair';
import { BatchParts, cutBatch, UseChanges } from './actorparts';
import { cellsVisible, lodStride, parseExterior, MAX_ABS_COORD, type InterestSettings, loadedCells, isChargenCell } from './movement';
import { MONTH_DAYS } from './worldtime';
import { cellsAround, CellTraffic, CORPSE_RESPAWN_HOURS, DEFAULT_RESPAWN_RULES, respawnDelayHours, type RespawnRules } from './respawnpace';
import { peekActorMoveBatchEpoch, unpackMove, unquantYaw } from '../proto/movement';
import { MSG_ACTOR_MOVE_BATCH, packEnvelope, nextBroadcastSeq } from '../proto/envelope';
import { Authority, snapshotEntryKey, snapshotWithHomes, withoutSnapshotActor, type ActorSnapshot } from './authority';
import { CellQueue } from '../world/cellqueue';
import { NO_COPIES } from '../persist/celltext';
import { MAX_ROOM_ROWS, accountCount, crowdedRoom, forgetHome, laidDown, roomCount, roomOf, seenAtHome, type HomeView } from './homethings';
import { CellStore, cellMapFull, depositsOver, emptyCellDoc, pruneCharacters, type CellDoc, type ContainerItems, type PlacedObject } from '../persist/cellstore';
import { log } from '../log';
import { levStockIds } from './organic-loot';
import { cureCheck } from './curecheck';
import { metrics } from '../metrics';
import { fanOut, eventPayload, pinPayload } from '../proto/fanout';
import { BUY_PRICE_FLOOR, hintGold, notePickup, notePursePaid } from './economy';
import { refusals } from './refusals';
import { itemSources } from './itemsource';
import { openTake, rememberUndone, resumeTakes, takeLeft, type OpenTake } from './opentakes'; // OT3-1063 finding 915
import type { KeptClick } from './content-table'; // finding 2411
import type { SavedTake } from '../persist/playerstore';
import { addStates, dropOldStates, takeNamed, parseNamedStacks, wireItems, deltaStates, type NamedStack, type ItemMax } from './containerstates';
import type { ItemStateDoc, OwedSpawn, SpawnAsk } from '../persist/playerstore';
import { notePickedSoul } from './pickedsouls';
import { peerPhaseView, BASE_PHASE, type PhaseOverlay } from '../phase/peertags';
import { PhaseStreamState } from '../phase/stream';
import { RecentBlows } from './blows';
import { CATTLE_SCRIPT, SUBMISSION } from './cattle';
import { Ghosts, ghostBatch, isGhostNetRef, LOOT_LINGER_MS, type EngageKind } from '../phase/ghosts';
import { layBodies, packCounts, type FollowerPack, type FollowerPacks, type PackOf, type StolenLot } from '../phase/followerpack';
import { VariantRegistry, type Variant, type BlowOpts, type ForeignOpts, withPeerVariants, variantTagSets, variantPhaseOf, withoutVariantField, VARIANT_FIELD, type VariantDeath, type VariantPose, type VariantStats } from '../phase/variants';
import { escortOrder, readEnd, storedEnd, type EscortOrder } from '../phase/walkend';
import { forkLandsBlow, type ForkOutcome, type ForkRequest } from '../phase/fork';
import { applyViewerFacts, factDelta, factGoverns, phaseKeyOf, heldOwn, canonical, type CellFacts, type Fact, type Lies, MAX_INV_DELTA_ITEMS } from '../phase/facts';
import { bodyHere, crossCell, stands, type ArrivalRow, type FarBody } from '../phase/relocate';
import { causerOf, countedCauserOf } from './causer';
import type { CaptureEvent, PhaseCapture } from '../phase/capture';
import { WalkQueue, type WalkCopy } from './walkqueue';
import { Unheard } from './unheard';
import type { WalkOrders, WalkPlace } from './walkorders';
import { AiWaits } from './aiwaits';
import type { SeenBody } from './calledout';
import { ScriptOrders, ORDER_KINDS, ORDER_ONLY_KINDS, argSig, exteriorCellOf, orderArgsOk, type OrderInput, type OrderResult } from './scriptorders';
import { isBar, sameMade, type MadeOrder } from './scriptmade';
import { PickpocketRolls } from './pickpocket';
import { ScriptFx, SCRIPT_FX_EVENTS } from './scriptfx';
import { BodyFlashes, parseFlash } from './bodyflash';
import { isWorldSetupScript } from './worldsetup';
import { laidMark, noteLaid, isLaid, spendSinceLaid, type LaidMark, takeSent, takeDone, fitDeclaredAhead, declaredAheadOf, spendPaidAhead, expectReport, reportedEarly, takeOnLane, takesBefore, takesElsewhere, type LaneTake, noteShort, spendShort } from './takesinflight';
import { leavingAsked, leavingDecided, leavingUndone, leavingPaid, noteRefused, takeAsked, takeDecided } from './refusalheard';
import { SaidNo } from './saidno';
import { moveStolen, type StolenEntry } from './stolen';
import { itemsOf, layer, put, withLock, laid } from '../phase/layers';
import { guardedTimeout } from './beat';
import { InvEcho, invDeltaOf, withInvDelta, planTake, consumeDelta, deltaCount, lockedByFact, lockRefused, privateSwing, doorOpenRelayed,
  refHiddenFor, variantInvDelta, negateDelta, type ContentLock } from '../phase/inventory';

const MAX_RECORD_ID = 64;
const LEFT_CELL_MS = 5_000; // finding 1501 (sawCell)
// Kill credit (killeffects.ts): the players the PEER saw land a blow on the actor in its last
// 30 s (ActorDeath `hitters`: melee, arrows, their summons and followers -- none of which reach
// the server). Only a sim peer's list is believed: a degraded-mode human holder could name anyone.
// Finding 513: the peer lists ids in ascending order, so a cap below the fighters there can be
// dropped the players who joined last (at 32: 29 of 61 fighters had no kill). Room for a whole world.
const MAX_HITTERS = 1024;
function hittersOf(from: Player, body: LTable): number[] | undefined {
  if (from.system !== true) return undefined;
  const v = body.get('hitters');
  if (!(v instanceof Map)) return undefined;
  const out: number[] = [];
  for (const x of v.values()) {
    if (out.length >= MAX_HITTERS) break;
    if (typeof x === 'number' && Number.isInteger(x) && x > 0 && !out.includes(x)) out.push(x);
  }
  return out.length > 0 ? out : undefined;
}
/** OT3-530: AiPackageTypeId Escort / Follow (aipackagetypeid.hpp), as ActorDisposition `ap.t`. */
const FOLLOW_PACKAGES = new Set([2, 3]);
/** OT3-530: what a holder's event about a FOLLOWED actor looks like to anyone but its owner:
 *  `body` itself when nothing differs; a copy whose follow / escort package reads none (-1); or
 *  null for ActorAI `done` (the follow's arrival, which is the owner's alone). */
export function bystanderView(name: string, body: Record<string, JsLike>): Record<string, JsLike> | null {
  if (name === 'ActorAI' && body['done'] === true) return null;
  const ap = body['ap'];
  if (name === 'ActorDisposition' && ap !== null && typeof ap === 'object' && !Array.isArray(ap)
    && FOLLOW_PACKAGES.has((ap as Record<string, JsLike>)['t'] as number)) {
    return { ...body, ap: { ...(ap as Record<string, JsLike>), t: -1 } };
  }
  return body;
}

const MAX_COUNT = 10000;
const MAX_CELL_KEY = 128;
/** OT3-267: the reason every phase-gated request is refused with (an actor or object that is not
 *  in the requester's phase of the cell). */
export const PHASE_REFUSED = 'absent_in_phase';
/** OT3-795: forkrule.lua HOSTILE_FIGHT: at or above this Fight an NPC is hostile by default. */
const TALK_HOSTILE_FIGHT = 80;
const TALK_FIGHT_WAIT_MS = 2_000, TALK_FIGHT_POLL_MS = 200; // OT3-802: an unknown Fight waits this long for the holder's report
/** OT3-795: how long after a talker's Fight raise their combat claim is taken as its consequence. */
const TALK_RAISE_MS = 15_000;
const MAX_CONTAINER_ENTRIES = 512;
// A human's FIRST open of a container (the roll that becomes canonical): the richest purse
// (Creeper, Mudcrab) is 5,000-10,000. Stacks are bounded by MAX_CONTAINER_ENTRIES only
// (backlog 344): a 64-stack cap silently refused every bigger merchant or corpse forever.
const MAX_FIRST_OPEN_GOLD = 50_000;
// OT3-278 (containers): ops ONE PLAYER may park on a container's pending seed ask (parkOnSeed).
// Finding 513: it was 32 for everyone together, openers included, so in a crowd the 33rd opener of a
// fresh chest or corpse was never answered. An opener is parked once per player: no cap needed.
const SEED_ASK_MAX_PARKED = 32;
// OT3-678: how long past the seed wait the holder's read of a copy it was asked about at its
// death is still taken (the copy itself is gone from the registry by then).
const VARIANT_SEED_GRACE_MS = 5000;
// OT3-278: quest item ids an ActorStripLoot names to keep (the content table's list is short).
const MAX_STRIP_KEEP = 256;
// Backlog 337: a far ObjectEnabled may name an exterior this many cells from the origin
// (MAX_ABS_COORD / 8192), or an interior the session has been sent, up to this many distinct.
const MAX_FAR_CELL_COORD = Math.floor(MAX_ABS_COORD / 8192);
// A new game's own Startup enables/disables refs in 77 distinct cells (prod, every new
// character since 2026-10-10: 64 accepted + the same 13 refused), so 64 left a new character
// no budget at all: a later quest enable into a new far cell ("balmora, guild of mages")
// was refused for the rest of the session. 128 is Startup plus room for play.
const MAX_FAR_ENABLE_CELLS = 128;
// Backlog 368. A far ENABLE reveals a quest ref; a far DISABLE hides a door, an NPC or a
// quest trigger for every entrant, and it persists in the cell doc. Both come from the same
// client message, and the server cannot tell a script's disable from a hand-written one --
// so the legitimate pattern is what is allowed: a client's Startup disables a hundred refs
// across the world in a burst as its world loads, and after that a far disable is a rare,
// quest-driven event. The burst is free -- a budget of 256 a session, which covers a vanilla
// Startup twice over whenever its scripts happen to run -- and a session that keeps streaming
// disables past it is capped. This BOUNDS the grief, it does not end it: ending it needs the
// server to know which refs the content's scripts toggle, which it cannot without reading
// them. A far ENABLE -- the quest reveal -- is never capped.
const FAR_DISABLE_FREE = 256;
const FAR_DISABLE_WINDOW_MS = 60_000;
const MAX_FAR_DISABLES_PER_WINDOW = 12;
const MAX_HUMAN_ACTOR_SPAWN_COUNT = 10; // backlog 338
/** Finding 1761: the only items a retail script places: rings that cast a light and are gone three seconds later. Nobody ever
 *  holds one, so every player who got there was marked for a forged drop. */
const SCRIPT_LIGHTS: ReadonlySet<string> = new Set(['hroldar_ring', 'ulfgar_ring', 'ritual_ring', 'glenmoril_ring_bm']);
// #365: one stack in a first-open roll. No levelled list or merchant stocks more than a few
// dozen of one thing; "64 stacks x 10,000 daedric" was legit for friends via server take.
const MAX_FIRST_OPEN_STACK = 100;
// Finding 1762: BUT THE GAME DOES. Missun Akin sells 200 bonemold arrows, two chests in the Vivec cantons hold 500 chitin
// arrows, a closet in the Corprusarium 246 Dwemer coins: 19 records hold more than a hundred of one thing. A stack up to the
// largest of those, and worth no more than a purse may hold, is a list, not a claim.
const MAX_CONTENT_STACK = 500;
const MAX_CONTENT_STACK_WORTH = 15_000; // the dearest, the 246 coins: 12,300
// #364: how far a player may reach for a loose object whose position the server knows
// (spawned or moved refs; content refs have no server-side pose). A little past activation
// distance plus the pose stream's lag.
const OBJECT_REACH = 512;
/** Finding 1442: how long an "I come along" of a dead line is good for (actors.lua LATE_FOLLOW_S). */
const LATE_YES_MS = 60_000;
/** Finding 1446: how long after a join a claim may come from the page before. */
const STORED_FOLLOW_MS = 60_000;
/** Finding 1444: from this Fight on an actor attacks whoever comes near, whatever it thinks of them. */
const HOSTILE_ON_SIGHT = 70;
const STOPPED_WITH_CALM_MS = 3_000;
/** Finding 1444: whose own story script calms somebody whose record attacks on sight (all of them in the three games, the ones below left
 *  out). The simulator tells an NPC's Fight a moment after the place has loaded and a creature's never (actors.lua: it goes with the
 *  disposition), while the script says its calm once, in its first frame: Krish and the spriggans were never calm toward anybody. */
const HOSTILE_BY_RECORD = new Set(['krishscript', 'treesprigscript', 'spuriousscript', 'smugscript', 'mandasguards']);
/** Not a story's calm: the vampires' scripts go by the body in front of them (mwmp/clanlair.hpp), a mine's blighted workers
 *  (one record in twenty mines) by the queen of the mine. */
const NO_STORY_CALM = new Set(['vampire_aundae', 'vampire_berne', 'vampire_quarra', 'mararascript', 'mertascript', 'irarakscript',
  'diseaseashchancrekw']);
// OT3-1063 (sp-with-friends 005): what Telekinesis lets an honest hand take or open. OpenMW adds the
// effect's magnitude in feet (22.1 units each) to iMaxActivateDist (192): a 100 ft custom spell
// reaches ~2400 units. A loose object's TAKE or LOCK (an Open spell cast at it) up to this far is
// let through and counted (metric reach/observed), never noted for moderation; past it, refused.
const LOOSE_TELEKINESIS_REACH = 2500;
// OT3-278 (wire F3): the content-position reach (see docAndRef). Not ObjectEnabled: scripts toggle
// far refs as a matter of course. Not BarterDone: its ref is the merchant, an actor.
const REACH_CHECKED = new Set(['ObjectTakeRequest', 'ObjectDelete', 'ObjectMove', 'ObjectLock', 'DoorState', 'ContainerOpen', 'ContainerOpRequest']);
const REACH_NEAR = 800;
const REACH_FAR = 3000;
// #364: an actor the holder has streamed is not loot. Refs seen in ActorMoveBatch are
// remembered per cell for this long; take/delete/move on one is refused as `actor_ref`.
const ACTOR_REF_TTL_MS = 10 * 60_000;
/** Finding 1757: how long an honest page may still show an actor in the cell it left. */
const ACTOR_LEFT_MS = 5_000;
/** Finding 1759: the horker of BM_Water: the only actor placed by the three masters whose record has a package about the player. */
const RECORD_ESCORTS_PLAYER = 'bm_horker_swim_unique';
// #363: scripted "this NPC is now there" claims per player per minute (a Heart-chamber
// script fires once; a modified client teleporting every quest NPC into the void does not).
const MAX_POSITION_CLAIMS_PER_MIN = 5;
// A scripted walk is a chain of short AITravel legs (Fargoth's lookout: seven in about a minute),
// so it gets its own, wider bucket than a position or crime claim.
const MAX_TRAVEL_CLAIMS_PER_MIN = 12;
// OT3-446: how far a talker's disposition modifier may move from its conversation-start value:
// one big step at once (a bribe, a result script's ModDisposition), then this much a second.
const PERSUADE_STEP = 50;
const PERSUADE_PER_S = 40;
// A CELL'S STATE IS ONE FRAME, AND THE WIRE HAS A CEILING. WorldCellState and CellSnapshotReplace
// carry every placed object and every tombstone in a cell in a single LSER value, and LSER
// refuses anything past 65,536 nodes. A placed object is ~19 nodes, so around 3,400 dropped
// items made the cell undecodable for everyone entering it, permanently, because the doc is
// persisted. Nothing bounded either set: drops needed only inventory credit and a tombstone
// needed only an addressable ref, which for content objects the server cannot check exists.
// Two thousand each is far past any honest cell and leaves half the ceiling for the rest.
const MAX_PLACED_PER_CELL = MAX_ROOM_ROWS;
// OT3-1063 finding 650: what a human may send about a spawned (net) object only in the cell whose
// doc holds it. A take and the container family answer for themselves ('gone', the seed ask).
const NET_HERE_ONLY: ReadonlySet<string> = new Set(['ObjectDelete', 'ObjectMove', 'ObjectLock', 'ObjectTrap', 'ObjectEnabled']);
const MAX_DELETED_PER_CELL = 2000;
// OT3-167: litter caps. What players drop (not what the world peer places) is bounded per
// account per cell and per cell; at a cap the OLDEST such drop expires to make room, so a
// griefer bot dropping a thousand items leaves at most these, and honest drops never fail.
export const MAX_LITTER_PER_ACCOUNT = 100;
export const MAX_LITTER_PER_CELL = 500;
/** Finding 2676: a room grows past 500 by the shares of newcomers, to here. The rest of MAX_PLACED_PER_CELL is for the simulator, for quests and scripts. */
export const MAX_LITTER_PER_ROOM = 1200;
// OT3-165 per-character takes. OT3-278: capped PER CHARACTER (a cell has at most
// MAX_KEYS_PER_CELL content refs, and a character takes each once), not summed over everyone:
// the summed cap closed a popular cell to every pickup for good after a few hundred characters.
// The cell-wide figure is only a memory guard; an erased character's entries are pruned
// (cellstore.ts pruneCharacters).
const MAX_TAKEN_PER_CHAR_PER_CELL = 2_000;
const MAX_TAKEN_PER_CELL = 1_000_000;
const MAX_UNLOCKED_PER_CHAR_PER_CELL = 2_000; // OT3-381: hand unlocks one character keeps in a cell
const MAX_MEMBER_VARS_PER_CELL = 2000;
// The per-map caps do not add up to a cell that fits: every map merely AT its cap is past
// 65,536 nodes (placed alone is ~40k), and a doc that cannot be decoded makes every
// entrant BAD_PROTO forever. So the frame is budgeted at SEND time: what does not fit is
// trimmed, least essential first, and logged. 60k leaves the envelope and the rest of the
// event some room under the ceiling.
export const CELL_STATE_NODE_BUDGET = 60_000;
/** Finding 2153: what of a place's script values goes out. One value over the cap (an actor who walked in with five into a place
 *  that held 1,999) and NONE went, without a word: after a restart of the simulator every script there began from nothing.
 *  Now the cap's worth goes, whole rows, the game's own people and things (`c:`) before creatures made on the way. */
function memberVarsToSend(doc: CellDoc, cellKey: string): CellDoc['memberVars'] {
  const rows = Object.entries(doc.memberVars ?? {});
  let n = 0;
  for (const [, vars] of rows) n += Object.keys(vars).length;
  if (n <= MAX_MEMBER_VARS_PER_CELL) return doc.memberVars;
  const out: NonNullable<CellDoc['memberVars']> = {};
  let sent = 0;
  for (const own of [true, false]) for (const [ref, vars] of rows) {
    const k = Object.keys(vars).length;
    if (ref.startsWith('c:') !== own || sent + k > MAX_MEMBER_VARS_PER_CELL) continue;
    out[ref] = vars; sent += k;
  }
  log('warn', 'world.cell_vars_trimmed', { cellKey, values: n, sent, cap: MAX_MEMBER_VARS_PER_CELL });
  return out;
}
// A single barter window cannot move more gold than the richest vendor in the game holds many
// times over. This does not stop a player selling honestly; it bounds GRIEFING -- a negative
// delta drains a merchant's purse for everyone in the world, and nothing else caps it.
const MAX_GOLD_DELTA = 1000000;
const MAX_BARTER_ENTRIES = 32; // OT3-314: per side of a BarterDone (the client truncates to this)
// fBarterGoldResetDelay. The engine restocks a merchant's purse every 24 GAME hours
// (dialogue.cpp), and only the purse -- not their stock -- so this matches that exactly
// rather than inventing a richer rule.
const GOLD_RESTOCK_HOURS = 24;
// Merchant purse check (merchantGold): one op per service/barter window close, so 30 a minute
// is far past honest play; a BarterDone pairs with the purse op sent in the same close.
// Integration (OT3-278): the client now sends that purse op only once every item op of the trade
// is answered, or at its 10 s settle deadline (objects.lua BARTER_SETTLE_S), so the pairing window
// is 20 s: the settle deadline plus round trips. The settled delta (refunds taken off) is never
// larger than the unsettled one, so the exceeds_* bounds still hold.
const GOLD_OPS_PER_MIN = 30;
const BARTER_PAIR_MS = 20_000;
const PAID_SEEN_MS = 30_000; // ...and the price of one has been seen to leave the pack by then
const MAX_BILLS = 10_000;
const BOUGHT_HEARD_MS = 120_000; // finding 1960: what a BarterDone names is a purchase this long: a line found dead, and the page back on it
const TOLD_BEFORE_MS = 1000; // a pack told this shortly before the BarterDone, its gold changed by as much: that trade's
// OT3-1063 finding 040: an item op that failed this long before the BarterDone still counts as the
// trade's own (the client sends the BarterDone first, but a put refused at request time is answered
// before the BarterDone's lane runs).
const DROPPED_BARTER_SLACK_MS = 2_000;
// OT3-585: how long the puts into a merchant's stock count toward that merchant's next purse op
// (a barter window can stay open for minutes; the purse op comes at its close).
const SALE_TALLY_MS = 30 * 60_000;
// OT3-585: the most a sale fetches over base value without fortify magic: the 0.75 offer cap
// times the best haggle a 100/100/100 character at disposition 100 can win (worldstate noteSold).
const SALE_HAGGLE_MAX = 0.75 * 100 / 32;
const MAX_PURSE_VIEWS = 2000; // per-character purse views per merchant (merchantPurse = character)
// fCorpseRespawnDelay (vanilla 72): a peer-rolled levelled spawn (n:) or an actor whose record
// carries the Respawn flag is forgotten after this many game hours, at which point the engine's
// own CellStore::respawn stands a fresh one up. Every other content actor stays dead (OT3-10):
// each boot is a fresh game, so a forgotten Fargoth would stand back up for good. No GMST
// table is read server-side; the value is the unmodded default, like GOLD_RESTOCK_HOURS.
// OT3-641: CORPSE_RESPAWN_HOURS lives in respawnpace.ts now; a content actor's `paced` death is
// forgotten sooner in a cell many characters use (liveDeaths).
// OT3-270: WHEN A UNIQUE ACTOR (a content ref without the Respawn flag) DIES IN THE SHARED WORLD
// -- a hostile-by-default fight, or any death no fork held (a guard, a fall) -- one of two delays:
//   UNIQUE_RESET_HOURS (2): the ref matters to a story -- it is phase-relevant (phase-refs.json:
//     some quest references or changes it), a story actor, or a quest's kill target (OT3-511:
//     story-kills.json, a stage needs it dead). The credited witnesses keep it dead
//     through their own `dead` fact (phase/fork.ts sharedDeath); for everyone else the body is
//     back soon (about four real minutes at the default timescale), so nobody's quest waits on it.
//     Finding 2538: and somebody peaceful (Fight under 80) whom no player fought, without a fact for anyone.
//   UNIQUE_OPEN_WORLD_HOURS (72 = CORPSE_RESPAWN_HOURS): it matters to no quest (a cave bandit, a
//     tomb guardian). No fact for anyone -- a fact per witness would mint a peer phase key per
//     player in every dungeon and exhaust the budget -- so it is an open-world mob: one shared
//     death, a shared lootable corpse, back for everyone (the killer too) after the vanilla
//     corpse delay. Kill tallies stay per character, so "kill N of X" is unaffected.
//   With NO phase tables loaded (no game data in the build) nothing can say which refs a quest
//   needs, so every unique actor that is not a story actor takes the open-world rule.
// Levelled spawns and Respawn-flagged actors keep CORPSE_RESPAWN_HOURS as before.
// OT3-641: an open-world mob's and a Respawn-flagged content actor's death is `paced`: the delay
// falls with the cell's traffic ([respawn], respawnpace.ts). `reset` deaths keep their 2 h.
const UNIQUE_RESET_HOURS = 2;
const UNIQUE_OPEN_WORLD_HOURS = CORPSE_RESPAWN_HOURS;

// Morrowind's calendar collapsed to one number so two readings can be compared; only
// DIFFERENCES matter, so the epoch is arbitrary.
//
// MONTHS ARE NOT ALL 28 DAYS. This used to assume they were, while the clock that produces
// these values rolls the real MW lengths (31/28/31/30/...). The two disagreed, so crossing
// out of a 31-day month made the "absolute" hour count go BACKWARDS by up to three days --
// and a merchant whose restock fell due around a month boundary was simply not restocked
// until the calendar caught up again. MONTH_DAYS is imported rather than restated for that
// reason: one copy of the calendar, or it drifts again.
export function absGameHours(t: { gameHour: number; day: number; month: number; year: number }): number {
  let days = t.year * 365 + (t.day - 1); // sum(MONTH_DAYS) === 365; no leap years in-game
  for (let m = 0; m < t.month - 1; m++) days += MONTH_DAYS[m] ?? 30;
  return days * 24 + t.gameHour;
}

/** OT3-475: Confiscated messages one player may file in a minute; finding 1536: with this many stacks in one (a page sends 100). */
const MAX_CONFISCATED_PER_MIN = 64;
const MAX_PACK_LOTS = 64;
const MAX_CONFISCATED_AT_ONCE = 128;

const WORLD_EVENTS = new Set([
  'ObjectSpawnRequest',
  'ObjectDelete',
  'ObjectMove',
  'ObjectLock',
  'ObjectTrap', // OT3-366
  'Confiscated', // OT3-475
  'ObjectEnabled',
  'DoorState',
  'DoorUsed',
  'ContainerOpen',
  'ContainerOpRequest',
  'ObjectTakeRequest',
  'ResyncRequest',
  'ScriptEffect',
  'BarterDone', // OT3-314
  'PeerArrowStuck', // OT3-1063 finding 294
  'FollowerUsed', // OT3-1063 finding 751
]);

// OT3-286: WHAT A QUEST SCRIPT DID TO A REF (mwmp/puppets.hpp ScriptNote effect kinds, sent by
// scripts/mp objects.onScriptEffect from the client and the peer alike). Checked for shape and
// reach, counted and logged -- and NOT applied: a later ticket decides where each effect is
// stored (the causing character's facts or the shared world). The state they lead to still
// arrives through the events that carried it before (ObjectLock poll, actor streams).
// OT3-265: on a phase-relevant ref an attributed effect is stored as the causer's fact
// (phase/capture.ts), never in the shared doc.
export const SCRIPT_EFFECT_KINDS = new Set(['additem', 'removeitem', 'setdelete', 'lock', 'unlock', 'kill', 'move', 'ai', 'combat',
  ...ORDER_ONLY_KINDS]); // OT3-291: order-only kinds (core/scriptorders.ts)
const AI_PACKAGES = new Set(['travel', 'follow', 'escort', 'wander']);
/** One accepted ScriptEffect, as the server keeps it for whoever stores effects next. */
/** OT3-159: one write of a ref's shared death / enable state, for the staff /refstate. */
export interface RefWrite { event: 'death' | 'disable' | 'enable'; at: number; by: string; byChar: string; killer?: string; killerChar?: string }
const REF_WRITES_PER_REF = 5;
// OT3-993: a session's own fact report is echoed back to it this long after the server sent it a
// whole frame of the cell (pushFactDelta, reporterMayBeStale). Generous: the frame is applied in
// a later engine frame, and a loaded browser (a cell load, a stream stall) reads it seconds late.
const REPORTER_FRAME_MS = 10_000;
const VIEW_FRAME_CELLS = 24;
const REF_WRITES_REFS = 5000;

export interface ScriptEffect {
  kind: string;
  cellKey: string;
  key: string; // the ref's key (c:idx:file | n:netId)
  args: Record<string, JsLike>;
  script?: string;
  fromId: number;
  system: boolean;
  // OT3-283: the character whose action ran the script (core/causer.ts): the sender for a
  // human, the peer's `by` mapped to a character, absent when the peer named nobody.
  causerCharId?: string;
}
/** OT3-283: an accepted ObjectEnabled / ObjectLock / ObjectMove and who caused it. */
export interface CausedObjectEvent {
  event: 'ObjectEnabled' | 'ObjectLock' | 'ObjectMove';
  cellKey: string;
  key: string;
  causerCharId?: string;
}

// M4 actor events (all holder-only, epoch-guarded). ActorSnapshot is stored, not relayed;
// ActorDeath is deduped/persisted/tallied; the rest relay cell-scoped (excluding sender).
// ActorDisposition joins these because base disposition is genuinely SHARED state, not a
// per-player opinion: getBaseDisposition(npc, player) ignores its player argument entirely and
// reads getNpcStats(npc).getBaseDisposition(). One value on the NPC, so a bribe or a threat by
// one player has to reach the others or the world stops agreeing about who likes whom.
// ActorEffects (#296): the magic that SHOWS on an NPC (invisibility, chameleon, paralyze,
// levitate...), diffed by the holder; puppets add/remove the same active effects.
// ActorSay (#217): a scripted Say the peer's engine played to nobody; puppets play the line.
// ActorProjectile (finding 537): a shot or spell bolt an NPC or creature loosed on the peer; the
// viewers' engines fly a cosmetic copy from its puppet (combat.ts projectile() is the players').
// ActorCast (finding 538): the spell an NPC or creature starts, for its gesture, sound and glow.
// ActorFlash (OT3-3667): what a spell or a blade shows on the body it lands on (core/bodyflash.ts).
const ACTOR_RELAY_EVENTS = new Set([
  'ActorStatsDynamic', 'ActorEquip', 'ActorAI', 'ActorDisposition', 'ActorCellChange', 'ActorEffects', 'ActorSay',
  'ActorProjectile', 'ActorCast', 'ActorFlash',
]);
// ActorRevive (#293) is ActorDeath's inverse: the doc forgets the death, then it relays.
// ActorRerolled (OT3-664): the holder's answer to an ActorReroll (a levelled list re-rolled, or not).
const ACTOR_EVENTS = new Set([...ACTOR_RELAY_EVENTS, 'ActorSnapshot', 'ActorDeath', 'ActorRevive', 'ActorRerolled', 'ActorHitBy', 'ActorMadeStays']);

function coord(v: LValue | undefined): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= MAX_ABS_COORD ? v : undefined;
}

// OT3-1220: where the holder's actor took the blow that this bar report carries, so a watcher's
// puppet bleeds at the contact point. Cosmetic: only a finite in-world x/y/z, in whole units,
// travels; anything else is stripped and the bars relay without it.
const ARMOUR_SOUNDS = new Set(['Light Armor Hit', 'Medium Armor Hit', 'Heavy Armor Hit']); // omw/combat/local.lua applyArmor
function boundHitPos(out: Record<string, JsLike>): void {
  const was = out['was']; // finding 639: what an NPC last wounded it with
  if (was !== undefined && !(typeof was === 'string' && was.length > 0 && was.length <= 64)) delete out['was'];
  if (out['kd'] !== undefined && out['kd'] !== true) delete out['kd']; // finding 1977: the blow threw it down
  if (out['blk'] !== undefined && !ARMOUR_SOUNDS.has(out['blk'] as string)) delete out['blk']; // finding 1978: a shield stopped it
  if (out['pn'] !== undefined && out['pn'] !== true) delete out['pn']; // finding 1979: a punch landed
  if (out['arm'] !== undefined && !ARMOUR_SOUNDS.has(out['arm'] as string)) delete out['arm']; // finding 2100: the armour it met
  const h = out['hit'];
  if (h === undefined) return;
  const t = h !== null && typeof h === 'object' && !Array.isArray(h) ? h as Record<string, JsLike> : undefined;
  const x = coord(t?.['x'] as LValue), y = coord(t?.['y'] as LValue), z = coord(t?.['z'] as LValue);
  if (x === undefined || y === undefined || z === undefined) delete out['hit'];
  else {
    const by = t?.['by']; // finding 633: the record id of what an NPC struck with
    out['hit'] = { x: Math.round(x), y: Math.round(y), z: Math.round(z), ...(typeof by === 'string' && by.length > 0 && by.length <= 64 ? { by } : {}) };
  }
}

// Finding 537: a shot as combat.ts projectile() bounds a player's: a known kind, a short id, a launch
// point in the world, a unit direction and a sane speed. undefined = malformed.
const SHOT_KINDS = new Set(['arrow', 'bolt', 'thrown', 'magic']);
function actorShot(body: LTable): Record<string, JsLike> | undefined {
  const vec = (k: string): { x: number; y: number; z: number } | undefined => {
    const t = body.get(k);
    if (!(t instanceof Map)) return undefined;
    const x = coord((t as LTable).get('x')), y = coord((t as LTable).get('y')), z = coord((t as LTable).get('z'));
    return x === undefined || y === undefined || z === undefined ? undefined : { x, y, z };
  };
  const kind = body.get('kind');
  const from = vec('from'), dir = vec('dir'), speed = finite(body.get('speed'));
  if (typeof kind !== 'string' || !SHOT_KINDS.has(kind) || !from || !dir || speed === undefined || speed < 0 || speed > 10_000) return undefined;
  const len = Math.hypot(dir.x, dir.y, dir.z);
  const idKey = kind === 'magic' ? 'spellId' : 'recordId';
  const id = str(body.get(idKey), 64);
  if (!id || len < 0.9 || len > 1.1) return undefined;
  return { kind, [idKey]: id, from, dir: { x: dir.x / len, y: dir.y / len, z: dir.z / len }, speed };
}

// GOLD IS A STACK (see playerstate.ts): 10,001 gold dropped or stashed was silently invalid
// -- no refusal on the wire -- so it lay on the ground on the dropper's screen alone and was
// gone after a resync, while their inventory had already told the server they no longer
// held it. Everything else keeps the ceiling.
const MAX_GOLD = 100_000_000;
const GOLD = 'gold_001';
// The wire form of a cell doc, for WorldCellState and CellSnapshotReplace alike, trimmed to
// fit the LSER ceiling: moved first (the object still exists, at its content-file pose),
// then containers (a re-open re-rolls from origin), then memberVars (script defaults), and
// as the last resort the newest placed objects (2,000 drops with item state are ~48k nodes
// on their own; a cell nobody can enter is worse than a cell missing its latest litter). An
// entry is dropped whole; the log line says how many of each.
// AN EMPTY FIRST OPEN NOTHING HAS TOUCHED SINCE is not a canonical "empty", it is "nobody had
// put anything here yet". Fargoth's stump is empty in Morrowind.esm; lookoutScript AddItems the
// gold and the pick on the walking client only, and the server never hears of a script add. So
// anyone who looked in the stump first made [] canonical, and that [] was forced back over the
// script's items on the next cell entry and the next open (prod 1.7.14: the hiding place emptied
// as the player walked up). Such a row is not sent and the next opener re-seeds it. A corpse is
// excluded: its [] can be the unique no-drop strip (actorDeath), which must stand.
// OT3-286: the args each ScriptEffect kind carries (objects.lua effectArgs). Loose on optional
// fields, strict on types, so a malformed sender is told apart from an old one.
export function scriptEffectArgsOk(kind: string, a: Record<string, JsLike>): boolean {
  const num = (v: JsLike | undefined, opt = true) => (v === undefined ? opt : typeof v === 'number' && Number.isFinite(v));
  const s = (v: JsLike | undefined, max: number, opt = true) => (v === undefined ? opt : typeof v === 'string' && v.length <= max);
  switch (kind) {
    case 'additem': case 'removeitem':
      return s(a.item, MAX_RECORD_ID, false) && num(a.count, false) && Number.isInteger(a.count) && (a.count as number) > 0
        && (a.count as number) <= 65535;
    case 'setdelete': return a.deleted === undefined || typeof a.deleted === 'boolean';
    case 'lock': case 'unlock': return num(a.level) && Math.abs((a.level as number | undefined) ?? 0) <= 1000;
    case 'kill': return true;
    case 'move':
      return num(a.x, false) && num(a.y, false) && num(a.z, false) && num(a.rotZ)
        && Math.abs(a.x as number) <= MAX_ABS_COORD && Math.abs(a.y as number) <= MAX_ABS_COORD
        && s(a.destCellKey, MAX_CELL_KEY) && s(a.cellName, MAX_CELL_KEY);
    case 'ai':
      return typeof a.package === 'string' && AI_PACKAGES.has(a.package) && s(a.target, MAX_RECORD_ID)
        && s(a.destCellKey, MAX_CELL_KEY) && num(a.x) && num(a.y) && num(a.z)
        && (a.sneak === undefined || typeof a.sneak === 'boolean') // finding 2062: the walk of somebody told to sneak
        && (a.run === undefined || typeof a.run === 'boolean'); // finding 2680: ... or to run
    case 'combat': return (a.on === undefined || typeof a.on === 'boolean') && s(a.target, MAX_RECORD_ID);
  }
  return orderArgsOk(kind, a); // OT3-291
}

/** The destination a claim names, checked (phase/walkend.ts). */
function claimedEscort(body: LTable): EscortOrder | undefined {
  const t = body.get('escort');
  return t instanceof Map ? escortOrder(lToJs(t) as Record<string, JsLike>, MAX_ABS_COORD) : undefined;
}

/** OT3-577: A HUMAN'S ActorAI CLAIM CARRIES ONLY WHAT ITS BRANCH CHECKED. The relay used to
 *  forward the client's whole body, and the peer's MP_ActorAI reads `hold` (the server's own
 *  dialogue park, quests.ts holdForDialogue) before travel/combat: {travel, hold:true} or
 *  {combat:self, crime:true, hold:true} parked any visible shared NPC with no conversation.
 *  `hold` and `done` are never a client's to send; everything else unchecked is dropped too. */
const AI_ADDRESS_KEYS = ['ref', 'net', 'cellKey', 'epoch', VARIANT_FIELD] as const;
export function aiClaimBody(body: LTable, keys: readonly string[]): Record<string, JsLike> {
  const all = lToJs(body) as Record<string, JsLike>;
  const out: Record<string, JsLike> = {};
  for (const k of [...AI_ADDRESS_KEYS, ...keys]) if (all[k] !== undefined) out[k] = all[k]!;
  return out;
}

function isUnseededContainer(c: CellDoc['containers'][string], dead: boolean): boolean {
  // OT3-611: a character's own copy (a put or a take, OT3-82) means the row was used: a placed chest
  // opened empty and then filled by its placer is not "unseeded". Read as one, the next holder's open
  // re-seeded the base row with its claim and dropped the views (anyone could take the placer's item).
  if (c.views && Object.keys(c.views).length > 0) return false;
  return c.stateSeq === 1 && c.items.length === 0 && c.gold === undefined && !dead;
}

/** A body the holder is asked for (WorldState.seedForkCorpse, seedCopyCorpse). `ops`: what its killers took from it meanwhile (finding 2912). */
interface ForkCorpseAsk {
  chars: string[]; recordId?: string; fell?: VariantPose; script?: Record<string, number>; sold?: SoldLeft; walk?: Parameters<FollowerPacks['bury']>[0]; timer: ReturnType<typeof setTimeout>;
  waiters: { player: Player; body: LTable }[]; ops?: { player: Player; body: LTable }[]; gifts?: { charId: string; item: string; n: number }[]; late?: boolean; cleared?: string[];
}
/** A killer's own part of a body's record goes (not `chars`). */
function forgetBody(fc: NonNullable<CellDoc['forkCorpses']>[string], charId: string): void {
  for (const k of ['views', 'gifts', 'since', 'laid'] as const) {
    const m = fc[k];
    if (m?.[charId] === undefined) continue;
    delete m[charId];
    if (Object.keys(m).length === 0) delete fc[k];
  }
}

/** OT3-82: PER-CHARACTER LOOT. Every corpse and chest is looted from the character's own copy,
 *  so three players who killed one mudcrab each find its loot, and a take never empties anyone
 *  else's view. Merchants (a purse) stay shared -- their stock is one shop -- and so does the
 *  peer, whose world scripts act on the shared row. The copy is made on the first take/put
 *  (`create`); until then the character sees the shared roll. */
export function containerView(cont: CellDoc['containers'][string], charId: string | undefined, system: boolean,
  create: boolean, nowH?: number, roll?: ContainerItems): { items: ContainerItems; stateSeq: number; atH?: number; roll?: ContainerItems } {
  if (system || !charId || cont.gold !== undefined) return cont;
  const own = cont.views?.[charId];
  if (own || !create) return own ?? cont;
  cont.views ??= {};
  // OT3-1607 (finding 137): a plant's copy made from the character's OWN roll keeps that roll, the
  // base its deposits are judged against (expireOrganicViews).
  const organicRoll = cont.organic && roll ? roll : undefined;
  return (cont.views[charId] = { items: (organicRoll ?? cont.items).map((i) => ({ ...i })), stateSeq: cont.stateSeq,
    ...(cont.organic && nowH !== undefined ? { atH: nowH } : {}),
    ...(organicRoll ? { roll: organicRoll.map((i) => ({ ...i })) } : {}) });
}

/** Finding 1721: `items` on top of what `to` holds, their wear and charge with them. */
function addItems(to: { items: ContainerItems }, items: ContainerItems): void {
  for (const i of items) {
    let have = to.items.find((x) => x.id.toLowerCase() === i.id.toLowerCase());
    if (have) have.n += i.n; else to.items.push(have = { id: i.id, n: i.n });
    if (i.st) addStates(have, i.st);
  }
}
/** Finding 1721: what each character has PUT into a row: over what it holds and first held. */
function laidBy(cont: CellDoc['containers'][string], had?: (charId: string, itemId: string) => boolean): [string, ContainerItems][] {
  const base = [...cont.items, ...depositsOver(cont.items, cont.origin ?? [])];
  // `had` (finding 1722): an artifact they have taken from it before can only be there because they put it back.
  return Object.entries(cont.views ?? {}).map(([c, v]): [string, ContainerItems] =>
    [c, depositsOver(had ? base.filter((i) => !had(c, i.id)) : base, v.items)]).filter(([, i]) => i.length > 0);
}

type SoldLeft = NonNullable<CellDoc['soldLeft']>[string];
/** Finding 2622: the goods an engine reads off a trader, without what waits for him in `soldLeft`. A Respawn-flagged one is stood up by the
 *  simulator's engine, and only when his place loads again: until then his old body lies there with the sold things still on it, and read as
 *  his goods they were there twice, once on the body and once more when he traded. Only what is over his own first-seen count comes off. */
function withoutSold(items: ContainerItems, sold: SoldLeft): ContainerItems {
  const off: Record<string, number> = {};
  for (const s of sold.items) {
    const k = s.id.toLowerCase(), have = items.reduce((n, i) => n + (i.id.toLowerCase() === k ? i.n : 0), 0);
    const over = Math.min(s.n, have - (sold.own[k] ?? 0));
    if (over > 0) off[k] = -over;
  }
  return withInvDelta(items, off);
}

/** OT3-380: a plant regrows. A character's view of an organic container older than this many
 *  game hours (30 days, vanilla's monthly refill) is dropped, so they see the shared roll again. */
export const ORGANIC_REFILL_HOURS = 30 * 24;
/** OT3-1063 finding 099: `nowH` is the WORLD clock; `own` names the opener and their personal clock
 *  (world + their rest offset). A view is stamped on its owner's personal clock (a friend who rested
 *  30 days by the plant sees it regrown, as in single player); another character's view is judged
 *  on the world clock, which never runs ahead of theirs, so it is never dropped early, and the
 *  "stamp implausibly far ahead" reset applies only to the opener's own view. */
export function expireOrganicViews(cont: CellDoc['containers'][string], nowH: number,
  own?: { charId: string; nowH: number }): boolean {
  if (!cont.organic || !cont.views || cont.stash) return false;
  let any = false;
  for (const [c, v] of Object.entries(cont.views)) {
    // OT3-322 (review 2026-11-13): `organic` is the opener's claim, so a griefer could flag any
    // chest. A view holding anything the shared roll does not (the character PUT it there) is
    // storage, not a picked plant, and is never dropped: a vanilla plant takes no puts.
    if (depositsOver(v.roll ?? cont.items, v.items).length > 0) continue; // OT3-1607: a rolled copy's own base
    if (v.atH === undefined) continue;
    const mine = own !== undefined && own.charId === c;
    const at = mine ? own.nowH : nowH;
    if (at - v.atH >= ORGANIC_REFILL_HOURS || (mine && v.atH - at > ORGANIC_REFILL_HOURS)) { delete cont.views[c]; any = true; }
  }
  if (Object.keys(cont.views).length === 0) delete cont.views;
  return any;
}

/** OT3-165: the content refs this character took here (gone for them, nobody else). */
function takenBy(doc: CellDoc, charId: string | undefined): string[] {
  if (!charId || !doc.taken) return [];
  return Object.keys(doc.taken).filter((k) => doc.taken![k]!.includes(charId));
}

/** OT3-381: the content refs this character opened by hand here (open for them, locked for others). */
function unlockedBy(doc: CellDoc, charId: string | undefined): string[] {
  if (!charId || !doc.unlocked) return [];
  return Object.keys(doc.unlocked).filter((k) => doc.unlocked![k]!.includes(charId));
}

/** OT3-1063 (finding 021): the traps gone for THIS character: the shared removals and their own
 *  disarms and springs. `{}` when there are none (the body then carries no `traps`). */
function trapsFor(doc: CellDoc, charId: string | undefined): { traps?: Record<string, true> } {
  const out: Record<string, true> = { ...(doc.traps ?? {}) };
  if (charId && doc.disarmed) for (const [k, ids] of Object.entries(doc.disarmed)) if (ids.includes(charId)) out[k] = true;
  return Object.keys(out).length ? { traps: out } : {};
}

/** OT3-381: the lock of a ref as THIS character sees it: null (open) when they opened it by
 *  hand, else the shared row. */
export function docLockFor(doc: CellDoc, refKey: string, charId: string | undefined): number | null | undefined {
  return charId !== undefined && doc.unlocked?.[refKey]?.includes(charId) ? null : doc.locks[refKey];
}

/** OT3-278: does this player receive the shared actor stream (batches and actor events)? Not a
 *  character still in creation: it is never told a cell has a holder, its engine runs the
 *  opening's actors itself, and a peer frame would puppet over them (authorityEnter). */
export function actorStreamed(p: Pick<Player, 'system' | 'inChargen'>): boolean {
  return p.system === true || p.inChargen !== true;
}

/** OT3-1063 finding 270: WHY A PRIVATE SPAWN IS SWEPT, or undefined to keep it. A script's actor
 *  spawn is private to its character's world (OT3-278) and goes when its owner leaves or after
 *  the TTL: an ambusher, a summoned guard. But a spawn that FOLLOWS its own character is a
 *  companion the player paid for: Rerlas Mon's pets (MS_BadPets: PlaceAtPC rat_pack_rerlas for
 *  100 gold, the pack rat whose inventory is a companion share, and the rat and scrib) vanished
 *  15 minutes after the purchase or at the owner's logout, with everything stored in the pack
 *  rat. It is kept while its follow claim names its owner's character (`followCharId`).
 *  Finding 636: and a LIVING spawn its owner's quest counts (`countedAlive`): hunterScript adds one
 *  to `huntercount` for the Skaal hunter it places, the hunter's OnDeath takes it back and BM_Ceremony2
 *  waits for zero. The count is saved with the character, so the hunter waits for them too. */
export function privateSpawnSweep(s: { charId: string; at: number; by?: string; pet?: true }, gone: string | undefined, online: ReadonlySet<string>,
  now: number, ttlMs: number, followCharId: string | undefined, countedAlive = false, ownerExists: () => boolean = () => false): 'owner_left' | 'timeout' | undefined {
  if (followCharId !== undefined && followCharId === (s.by ?? s.charId)) return undefined;
  // Finding 746: a pet that was told to stay, or was killed, is still its buyer's, with what it carries
  // (the body goes by the rule for bodies, liveDeaths). `at` = the last time it was told anything.
  // Finding 2677: for as long as there is such a character, however long they are away, as in a save.
  if (countedAlive || s.pet) return now - s.at > COUNTED_SPAWN_TTL_MS && !ownerExists() ? 'timeout' : undefined;
  const here = (c: string | undefined): boolean => c !== undefined && c !== gone && online.has(c);
  if (!here(s.charId) && !here(s.by)) return 'owner_left';
  return now - s.at > ttlMs ? 'timeout' : undefined;
}

type PrivateAsk = { id: number; charId: string; tag?: string; by: string; also?: string[]; ask?: number; k?: string | undefined; left: number; at: number; x: number; y: number; z: number; to?: number };

/** Finding 1756: "Stay" this fresh belongs to the talk the last session was cut in. */
const STAY_TALK_MS = 2 * 60_000;

/** Finding 636: a counted spawn or a pet this old is asked for its owner; it goes only when that character was deleted (finding 2677). */
const COUNTED_SPAWN_TTL_MS = 60 * 24 * 3600_000;

/** OT3-1063 finding 271: may this character claim the follow of this private spawn without a
 *  conversation with it? Only its own (a pet its PlaceAtPC bought: nobody else can see it). */
export function ownPrivateSpawnClaim(s: { charId: string; by?: string } | undefined, charId: string): boolean {
  return s !== undefined && (s.by ?? s.charId) === charId;
}

/** OT3-1063 finding 704: is this private spawn in the world of `viewChar` (viewerOf)? It stands in the
 *  world its asker saw (finding 120: a party follower's is the leader's) AND in the asker's own (`by`):
 *  when the leader went, the hunters a follower's own script placed and counts, their pet, their
 *  assassin were gone for them, with nothing to bring them back. */
export function spawnInWorld(s: { charId: string; by?: string }, viewChar: string | undefined): boolean {
  return viewChar !== undefined && (s.charId === viewChar || s.by === viewChar);
}

/** OT3-278: a cell body for one human viewer: another character's private spawns left out
 *  (`viewChar` = the character whose world they see). The same object when the cell has none.
 *  `shown` (finding 744): worldstate's own answer for one, undefined = it does not know it. */
export function withoutPrivateSpawns(body: Record<string, JsLike>, doc: CellDoc, viewChar: string | undefined,
  viewPhase?: string, shown?: (netId: number) => boolean | undefined): Record<string, JsLike> {
  const hidden = Object.values(doc.placed).filter((p) => (p.owner !== undefined && !(shown?.(p.netId) ?? spawnInWorld(p.owner, viewChar)))
    || (p.phases !== undefined && viewPhase !== undefined && !p.phases.includes(viewPhase) && shown?.(p.netId) !== true)); // OT3-805, finding 777
  if (hidden.length === 0) return body;
  const gone = new Set(hidden.map((p) => p.netId));
  return { ...body, placed: (body['placed'] as { netId: number }[]).filter((p) => !gone.has(p.netId)) as unknown as JsLike };
}

/** OT3-805: the phase keys a sim peer's summon inherited from its summoner (ObjectSpawnRequest
 *  `phases`), bounded; undefined = none (it is in every phase, as before). */
const MAX_SPAWN_PHASES = 256; // as many as the engine tells apart (phasemask.hpp); at 32 the 33rd phase in the cell showed the summon to all (finding 1876)
export function spawnPhasesOf(body: LTable): string[] | undefined {
  const v = body.get('phases');
  if (!(v instanceof Map)) return undefined;
  const out: string[] = [];
  for (const x of v.values()) {
    if (out.length >= MAX_SPAWN_PHASES) return undefined; // not a list we trust: every phase
    const k = str(x, 128);
    if (k && !out.includes(k)) out.push(k);
  }
  return out.length > 0 ? out.sort() : undefined;
}
/** OT3-452: shared cell-state bases kept (worldstate.ts sharedCellBase), oldest dropped first. */
const CELL_BASE_MAX = 256;

/** OT3-452: does this viewer get exactly the viewer-less cellStateBody of this cell? True when
 *  nothing in it is theirs: no ref they took or opened by hand, no container copy of their own,
 *  no own NPC locals (pass undefined when the body carries none), no facts, no arrivals. */
/** Finding 1140: where the sim peer says an actor fell (ActorDeath x/y/z/rotZ). */
function fellAt(body: LTable): VariantPose | undefined {
  const [x, y, z] = [finite(body.get('x')), finite(body.get('y')), finite(body.get('z'))];
  if (x === undefined || y === undefined || z === undefined || Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > MAX_ABS_COORD) return undefined;
  return { x, y, z, rotZ: finite(body.get('rotZ')) ?? 0 };
}

export function viewerFree(doc: CellDoc, charId: string | undefined, ownMemberVars: Record<string, unknown> | undefined,
  facts: CellFacts | undefined, arrivals: readonly ArrivalRow[] | undefined): boolean {
  if (ownMemberVars && Object.keys(ownMemberVars).length > 0) return false;
  if (facts && Object.keys(facts).length > 0) return false;
  if (arrivals && arrivals.length > 0) return false;
  if (charId === undefined) return true;
  for (const who of Object.values(doc.taken ?? {})) if (who.includes(charId)) return false;
  for (const who of Object.values(doc.unlocked ?? {})) if (who.includes(charId)) return false;
  for (const who of Object.values(doc.disarmed ?? {})) if (who.includes(charId)) return false; // finding 021
  for (const c of Object.values(doc.containers)) if (c.views?.[charId] !== undefined) return false;
  for (const b of Object.values(doc.forkCorpses ?? {})) if (b.chars.includes(charId)) return false; // finding 1140
  return true;
}

/** A placed thing as the pages are told of it: whose it is stays here. */
const wireRow = ({ byAccount: _owner, owner: _private, phases: _phases, stolen: _stolen, engine: _engine, ...row }: PlacedObject) => row;

type SharedWaits = (cellKey: string, vars: CellDoc['memberVars']) => CellDoc['memberVars'];

export function cellStateBody(cellKey: string, doc: CellDoc, deaths: string[], withMemberVars: boolean,
  charId?: string, ownMemberVars?: Record<string, Record<string, number>>, facts?: CellFacts,
  arrivals?: readonly ArrivalRow[], corpse?: (refKey: string) => boolean | VariantPose, ownOver: readonly string[] = [],
  staleShared?: (refKey: string) => boolean, waits?: SharedWaits): Record<string, JsLike> {
  const locks: Record<string, JsLike> = {};
  for (const [key, level] of Object.entries(doc.locks)) locks[key] = level === null ? {} : { lockLevel: level };
  for (const key of unlockedBy(doc, charId)) locks[key] = {}; // OT3-381: what this character opened by hand
  const body: Record<string, JsLike> = {
    cellKey,
    placed: Object.values(doc.placed).map(wireRow), // the owner (and OT3-805 phases) stay server-side
    deleted: [...doc.deleted, ...takenBy(doc, charId)],
    moved: { ...doc.moved },
    locks,
    // OT3-366: refKey -> true for a trap disarmed or sprung (only when the cell has one): the shared
    // removals plus this character's own (finding 021).
    ...trapsFor(doc, charId),
    doors: { ...doc.doors },
    containers: Object.fromEntries(
      Object.entries(doc.containers)
        .filter(([key, c]) => !isUnseededContainer(c, deaths.includes(key)))
        .map(([key, c]) => {
          const v = containerView(c, charId, false, false);
          return [key, { items: wireItems(v.items), stateSeq: v.stateSeq }]; // OT3-972: + each entry's stateful stacks (st)
        }),
    ),
    disabled: disabledKeys(doc),
    enabled: enabledKeys(doc),
    deaths,
    // Every named actor of the cell is in `placed`: a client drops copies the list lacks.
    actorsComplete: true,
    // OT3-1063 (finding 048): content actors away from home -- this cell's own (`away`) and those
    // standing here (`visitors`); only when there are any (objects.lua carries a fresh copy there).
    ...(doc.awayActors && Object.keys(doc.awayActors).length > 0 ? { away: { ...doc.awayActors } } : {}),
    ...(doc.visitors && Object.keys(doc.visitors).length > 0 ? { visitors: { ...doc.visitors } } : {}),
  };
  if (withMemberVars) {
    // Finding 818: without what is no longer filed (a skull's "already moved"): old rows would reach every new sim peer.
    const saved = memberVarsToSend(doc, cellKey);
    const mv: Record<string, Record<string, number>> = { ...(waits ? waits(cellKey, saved) : saved) };
    // OT3-1063 (finding 185): a client-class script's locals in the SHARED record are the sim peer's
    // dummy run from before OT3-792 (live 2026-11-16..28; hircine2Script speech 11 polls a box that
    // never opens). Nobody writes them any more (scriptClasses on, or peerClientLocals "drop"), so
    // they are left out; each character's own value (below) and the script's default stand.
    if (staleShared) for (const ref of Object.keys(mv)) if (staleShared(ref)) delete mv[ref];
    // OT3-113: this character's own NPC locals win over the cell's (their progress, not anyone's).
    for (const [ref, vars] of Object.entries(ownMemberVars ?? {})) mv[ref] = { ...(mv[ref] ?? {}), ...vars };
    body['memberVars'] = mv;
  }
  // OT3-266: the viewer's own facts over the shared base (phase/facts.ts). None: untouched.
  applyViewerFacts(cellKey, body, facts, arrivals, corpse); // OT3-271 (+ OT3-1481 corpse): + refs moved in from other cells
  // OT3-1619 (finding 150): `facts` are another character's world (a party follower sees the
  // anchor's) and `charId` is the player's own rows: a lock they opened by hand stays open for
  // them over the anchor's quest lock, as every server check reads it (WorldState.lockView): `ownOver`, from ownOpened.
  for (const key of ownOver) locks[key] = {};
  let nodes = lserNodeCount(body);
  if (nodes <= CELL_STATE_NODE_BUDGET) return body;
  const dropped: Record<string, number> = {};
  // OT3-972: a chest's item states are fidelity (the row keeps them, a take still moves them):
  // they go before any container, move or placement does.
  let statesDropped = 0;
  for (const c of Object.values((body['containers'] ?? {}) as Record<string, { items?: { st?: unknown }[] }>)) {
    for (const it of c?.items ?? []) if (it && it.st !== undefined) { delete it.st; statesDropped++; }
  }
  if (statesDropped > 0) {
    dropped['containerStates'] = statesDropped;
    nodes = lserNodeCount(body);
    if (nodes <= CELL_STATE_NODE_BUDGET) {
      log('warn', 'world.cell_state_trimmed', { cellKey, nodes, ...dropped });
      return body;
    }
  }
  // placed is trimmed from its TAIL (newest first), which is where the net ACTORS the holder
  // still streams sit (backlog 345). Move them to the front so loose litter goes first.
  const placed = body['placed'] as Record<string, JsLike>[];
  const actorAt = (p: Record<string, JsLike>): number => (p['actor'] === true ? 1 : 0);
  placed.sort((a, b) => actorAt(b) - actorAt(a));
  for (const field of ['moved', 'containers', 'memberVars', 'placed']) {
    const map = body[field] as Record<string, JsLike> | JsLike[] | undefined;
    if (!map) continue;
    for (const k of Object.keys(map).reverse()) {
      if (nodes <= CELL_STATE_NODE_BUDGET) break;
      nodes -= 1 + lserNodeCount((map as Record<string, JsLike>)[k]!);
      if (Array.isArray(map)) map.pop(); else delete map[k];
      dropped[field] = (dropped[field] ?? 0) + 1;
    }
  }
  // Trimmed placed may have lost actors (they go last): the list no longer proves absence.
  if (dropped['placed']) body['actorsComplete'] = false;
  log('warn', 'world.cell_state_trimmed', { cellKey, nodes, ...dropped });
  return body;
}

/** OT3-206: on the peer's copy of a cell state, every active phase is loaded side by side and
 *  the refs that differ carry `phaseRefs` (refKey -> phase keys). No active overlay: untouched. */
export function withPeerPhases(body: Record<string, JsLike>, overlays: Record<string, PhaseOverlay> | undefined): void {
  const view = peerPhaseView({ enabled: body['enabled'] as string[], disabled: body['disabled'] as string[] }, overlays);
  if (!view) return;
  body['enabled'] = view.enabled;
  body['disabled'] = view.disabled;
  body['phaseRefs'] = view.phaseRefs;
}

/** OT3-266: the ref a shared ObjectEnabled / ObjectMove / ObjectLock relay names, as a refKey. */
const FACT_RELAYS = new Set(['ObjectEnabled', 'ObjectMove', 'ObjectLock']);
function factRelayRef(name: string, body: JsLike): string | undefined {
  if (!FACT_RELAYS.has(name) || !body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const b = body as Record<string, JsLike>;
  const rn = (b['ref'] as { __refnum?: { index: number; contentFile: number } } | undefined)?.__refnum;
  if (rn) return contentRefKey(rn.index, rn.contentFile);
  return typeof b['net'] === 'number' ? netRefKey(b['net']) : undefined;
}

/** OT3-541 / OT3-543: an ObjectEnabled the engine made while running a world new-game script. */
export const isStartupWrite = isWorldSetupScript;

const disabledKeys = (doc: CellDoc): string[] => Object.keys(doc.enabled ?? {}).filter((k) => doc.enabled![k] === false);
const enabledKeys = (doc: CellDoc): string[] => Object.keys(doc.enabled ?? {}).filter((k) => doc.enabled![k] === true);

/** OT3-641: a shared death's kind, for the death / respawn counters. */
function deathKind(key: string, d: { respawns?: true; reset?: true; openWorld?: true; story?: true; lev?: true }): string {
  return d.reset === true || d.story === true ? 'story' : d.openWorld === true ? 'open_world' : d.lev === true ? 'levelled'
    : key.startsWith('n:') ? 'spawned' : d.respawns === true ? 'respawning' : 'content';
}

function itemCount(v: LValue | undefined, id?: string): number | undefined {
  const cap = id === GOLD ? MAX_GOLD : MAX_COUNT;
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= cap ? v : undefined;
}

/** OT3-126: top a merchant's stock back up to each restocking entry's first-seen count. Only
 *  the SHORTFALL is minted (what players bought); stock at or over the count -- including
 *  what players sold in -- is left as it is, so nothing doubles. Returns the units added. */
export function restockStock(items: ContainerItems, restock: ContainerItems): number {
  let added = 0;
  for (const r of restock) {
    const k = r.id.toLowerCase();
    const have = items.reduce((n, i) => n + (i.id.toLowerCase() === k ? i.n : 0), 0);
    if (have >= r.n) continue;
    const stack = items.find((i) => i.id.toLowerCase() === k);
    if (stack) stack.n += r.n - have; else items.push({ id: r.id, n: r.n - have });
    added += r.n - have;
  }
  return added;
}

/** OT3-640: A MERCHANT'S FIXED STOCK COMES BACK. Only the record's restocking entries ever
 *  returned (OT3-126), so in one shared world every other item a merchant sold was gone for
 *  every later character: the first players bought out the starter towns for good. The
 *  first-seen stock (`origin`) that is NOT a restocking entry now returns too, each record id
 *  on its own timer: `fixedOutAt` holds the game hour an id was first seen below its first-seen
 *  count (noteStockShort, at the sale), and `afterH` game hours later the SHORTFALL is minted
 *  back. Never more than the first-seen count, so a sale back that covers the shortfall clears
 *  the timer and nothing doubles; what players sold in is not in `origin` and never returns;
 *  `never` names what stays sold once for the world (quest and bound items: DECISIONS-V2
 *  OT3-410). A shortfall with no stamp (a doc from before this rule) starts its timer now.
 *  Returns the units added and whether the row changed at all (stamps included). */
export function restockFixedStock(cont: CellDoc['containers'][string], nowH: number, afterH: number,
  never: (id: string) => boolean): { added: number; changed: boolean } {
  if (!cont.origin || !(afterH > 0)) return { added: 0, changed: false };
  const base = new Map<string, { id: string; n: number }>();
  for (const o of cont.origin) {
    const k = o.id.toLowerCase();
    const b = base.get(k);
    if (b) b.n += o.n; else base.set(k, { id: o.id, n: o.n });
  }
  const restocking = new Set((cont.restock ?? []).map((r) => r.id.toLowerCase()));
  for (const k of levStockIds(cont.levStock)) restocking.add(k); // OT3-1608: re-rolled, not refilled
  const held = new Map<string, number>();
  for (const i of cont.items) held.set(i.id.toLowerCase(), (held.get(i.id.toLowerCase()) ?? 0) + i.n);
  const out = cont.fixedOutAt ?? {};
  let added = 0, changed = false;
  for (const k of Object.keys(out)) { // an id that left the fixed stock (or was never in it) keeps no timer
    if (!base.has(k) || restocking.has(k) || never(k)) { delete out[k]; changed = true; }
  }
  for (const [k, b] of base) {
    if (k === GOLD || restocking.has(k) || never(k)) continue;
    const have = held.get(k) ?? 0;
    if (have >= b.n) {
      if (out[k] !== undefined) { delete out[k]; changed = true; }
      continue;
    }
    const at = out[k];
    // No stamp, or one ahead of the clock (the calendar was set back): the timer starts now.
    if (at === undefined || at > nowH) { out[k] = nowH; changed = true; continue; }
    if (nowH - at < afterH) continue;
    const stack = cont.items.find((i) => i.id.toLowerCase() === k);
    if (stack) stack.n += b.n - have; else cont.items.push({ id: b.id, n: b.n - have });
    added += b.n - have;
    delete out[k];
    changed = true;
  }
  if (Object.keys(out).length > 0) cont.fixedOutAt = out; else delete cont.fixedOutAt;
  return { added, changed };
}

/** OT3-640: a take just left a merchant's row: if `itemId` is fixed stock now below its
 *  first-seen count and has no timer yet, its timer starts (restockFixedStock). True = stamped. */
export function noteStockShort(cont: CellDoc['containers'][string], itemId: string, nowH: number,
  never: (id: string) => boolean): boolean {
  const k = itemId.toLowerCase();
  if (cont.gold === undefined || !cont.origin || k === GOLD || cont.fixedOutAt?.[k] !== undefined || never(k)) return false;
  if (cont.restock?.some((r) => r.id.toLowerCase() === k)) return false;
  if (levStockIds(cont.levStock).has(k)) return false; // OT3-1608
  const base = cont.origin.reduce((n, o) => n + (o.id.toLowerCase() === k ? o.n : 0), 0);
  if (base === 0) return false; // something a player sold in: it never comes back
  const have = cont.items.reduce((n, i) => n + (i.id.toLowerCase() === k ? i.n : 0), 0);
  if (have >= base) return false;
  (cont.fixedOutAt ??= {})[k] = nowH;
  return true;
}

/** OT3-367: SOLD-IN STOCK EXPIRES. A shared merchant kept everything every player ever sold it,
 *  so its stock (and the cell doc) only grew, up to the 512-entry cap past which every sale of a
 *  new kind is refused. At each 24h restock, per record id, the units over the first-seen stock
 *  (`origin`; 0 for an id it never held) that were ALSO over it at the previous restock are
 *  removed: a sale stays buyable back for at least one restock period (one to two game days).
 *  Quest items are never touched. `seen` is what was over at the previous restock and has not been
 *  bought since (noteSoldTaken); returns the units removed and what is still over, after the trim.
 *  Finding 917: UNITS, NOT IDS. `seen` named the ids only, so at a trader where others sell the same
 *  thing every day a sale of a minute ago went with yesterday's (an older build's list, `soldSeen`, counts for nothing). */
export function expireSoldStock(items: ContainerItems, origin: ContainerItems, seen: Readonly<Record<string, number>> | undefined,
  keep: (id: string) => boolean = () => false): { removed: number; seen: Record<string, number> } {
  const base = new Map<string, number>();
  for (const o of origin) base.set(o.id.toLowerCase(), (base.get(o.id.toLowerCase()) ?? 0) + o.n);
  const have = new Map<string, number>();
  for (const i of items) have.set(i.id.toLowerCase(), (have.get(i.id.toLowerCase()) ?? 0) + i.n);
  const before = new Map(Object.entries(seen ?? {}));
  const next: Record<string, number> = {};
  let removed = 0;
  for (const [k, n] of have) {
    if (k === GOLD || keep(k)) continue;
    const over = n - (base.get(k) ?? 0);
    if (over <= 0) continue;
    const old = Math.min(over, before.get(k) ?? 0);
    if (over > old) next[k] = over - old;
    // Trim from the last stacks first (a put appends; the roll's stack comes first).
    let left = old;
    for (let j = items.length - 1; j >= 0 && left > 0; j--) {
      const it = items[j]!;
      if (it.id.toLowerCase() !== k) continue;
      const cut = Math.min(it.n, left);
      dropOldStates(it, cut, over - old); // OT3-969: the sold-in stacks are the surplus, their states with them
      it.n -= cut; left -= cut; removed += cut;
      if (it.n === 0) items.splice(j, 1);
    }
  }
  return { removed, seen: next };
}

/** Finding 3853: how many of `itemId` a merchant has beside what he was first seen with: what players sold him. */
function soldBeside(cont: Pick<CellDoc['containers'][string], 'items' | 'origin'>, itemId: string): number {
  return countOf(cont.items, itemId) - countOf(cont.origin ?? [], itemId);
}

/** Finding 917: some of `itemId` just left a merchant's row: of what was over its first-seen stock at the last restock,
 *  no more is left than is over it now. */
export function noteSoldTaken(cont: Pick<CellDoc['containers'][string], 'items' | 'origin' | 'soldOver'>, itemId: string): void {
  const k = itemId.toLowerCase();
  if (cont.soldOver?.[k] === undefined) return;
  const count = (list: ContainerItems | undefined): number => (list ?? []).reduce((n, i) => n + (i.id.toLowerCase() === k ? i.n : 0), 0);
  const over = count(cont.items) - count(cont.origin);
  if (over > 0) cont.soldOver[k] = Math.min(cont.soldOver[k], over); else delete cont.soldOver[k];
  if (Object.keys(cont.soldOver).length === 0) delete cont.soldOver;
}

/** Finding 1960: what a Barter window said was bought (`got`) and given (`gave`), as far as no take or put has brought it yet. `ahead`: takes, puts
 *  and refused takes (`no`) no window has named: they can be a frame before its word. `waits`: bought out of what he always has, and not paid for yet. `price`: see billed();
 *  `pay` and `owed`: what of it is for goods that were to be had; `later`: owed once the goods are heard. `all`: the value of everything it named; `first`: the
 *  units that are not out of his own stock, charged first. `worth`: what has come in; `spent`: what the units that stayed cost at the least. */
interface Purchase {
  key: string; at: number; got: Map<string, number>; gave: Map<string, number>; waits: Map<string, number>;
  ahead: { op: 'take' | 'put' | 'no'; id: string; n: number; dip: number; worth: number; at: number }[];
  gold: number; price: Price; pay: number | undefined; owed: number; later: number; all: number; first: Map<string, number>; worth: number; spent: number;
}
interface Bill { at: number; owed: number; seen: number }
interface Price { pay: number | undefined; owed: number; bill?: Bill | undefined }
/** ...with room for one more: the oldest goes. */
function bounded<V>(map: Map<string, V>, most: number): Map<string, V> {
  if (map.size >= most) map.delete(map.keys().next().value!);
  return map;
}

/** Finding 1960: how many of `itemId` a trader always has (the record's restocking entries, levelled ones too), as first seen; 0 for a one-off. */
export function shelfFloor(cont: Pick<CellDoc['containers'][string], 'gold' | 'restock' | 'levStock'>, itemId: string): number {
  if (cont.gold === undefined) return 0; // no shop: a chest, or a trader who died
  return Math.max(countOf(cont.restock ?? [], itemId), (cont.levStock ?? []).reduce((n, e) => n + countOf(e.got, itemId), 0));
}
function countOf(list: ContainerItems, itemId: string): number {
  const k = itemId.toLowerCase();
  return list.reduce((n, i) => n + (i.id.toLowerCase() === k ? i.n : 0), 0);
}

/** Finding 788: A TRADER WHO DIED IS A BODY. The purse is what makes a row one shop for everybody (containerView), and
 *  every living actor somebody traded with or pickpocketed has one. It stayed on the body: the first character to loot it
 *  left nothing for the friends who fought beside them. The row loses its shop at the death and is looted like any other
 *  body, each from their own copy. Not while it holds more than it was first seen with: that is what players sold or
 *  stored there, one thing each, and copies would multiply it. True = changed. */
export function traderToBody(cont: CellDoc['containers'][string]): boolean {
  if (cont.gold === undefined || !cont.origin) return false;
  const own = new Map<string, number>();
  for (const o of cont.origin) own.set(o.id.toLowerCase(), (own.get(o.id.toLowerCase()) ?? 0) + o.n);
  for (const i of cont.items) own.set(i.id.toLowerCase(), (own.get(i.id.toLowerCase()) ?? 0) - i.n);
  const rolled = levStockIds(cont.levStock); // a restock's fresh roll is the trader's own
  for (const [id, left] of own) if (left < 0 && !rolled.has(id)) return false;
  for (const k of ['gold', 'goldOrigin', 'goldRestockAt', 'purses', 'restock', 'soldSeen', 'soldOver', 'fixedOutAt', 'levStock'] as const) delete cont[k];
  cont.origin = cont.items.map((i) => ({ ...i }));
  cont.stateSeq += 1;
  return true;
}

/** OT3-126: the client's list of restocking record ids (strings), bounded like contents. */
function parseIdList(v: LValue | undefined): Set<string> | undefined {
  if (!(v instanceof Map) || v.size > MAX_CONTAINER_ENTRIES) return undefined;
  const out = new Set<string>();
  for (const [, e] of v) {
    const id = str(e, MAX_RECORD_ID);
    if (id) out.add(id.toLowerCase());
  }
  return out;
}

/** The same things in the same numbers, whatever the order, the spelling or the split into entries. */
export function sameContents(a: ContainerItems, b: ContainerItems): boolean {
  const n = new Map<string, number>();
  for (const i of a) n.set(i.id.toLowerCase(), (n.get(i.id.toLowerCase()) ?? 0) + i.n);
  for (const i of b) n.set(i.id.toLowerCase(), (n.get(i.id.toLowerCase()) ?? 0) - i.n);
  return [...n.values()].every((v) => v === 0);
}
function parseItems(v: LValue | undefined): ContainerItems | undefined {
  if (!(v instanceof Map) || v.size > MAX_CONTAINER_ENTRIES) return undefined;
  const out: ContainerItems = [];
  for (const [, entry] of v) {
    const t = entry instanceof Map ? entry : undefined;
    const id = t ? str(t.get('id'), MAX_RECORD_ID) : undefined;
    const n = t ? itemCount(t.get('n'), id) : undefined;
    if (!id || n === undefined) return undefined;
    out.push({ id, n });
  }
  return out;
}

/** Finding 1435: the players of an ActorAI's `also`, or undefined: none, or not a list of player ids. */
function alsoOf(body: LTable): number[] | undefined {
  const ids = lToJs(body.get('also'));
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_HITTERS) return undefined;
  return ids.every((id) => Number.isInteger(id) && (id as number) >= 0) ? ids as number[] : undefined;
}

export class WorldState {
  // OT3-98: one lane per cell plus a global lane. A keyed op rolls its cell back if it throws.
  private readonly queue = new CellQueue({
    onWait: (ms) => metrics.opQueueWait.observe({}, ms / 1000),
    onError: (err, cellKey) => log('error', 'world.op_failed', { error: String(err), ...(cellKey ? { cellKey } : {}) }),
    snapshot: (cellKey) => this.cells.snapshotCell(cellKey),
    restore: (cellKey, snap) => this.cells.restoreCell(cellKey, snap as ReturnType<CellStore['snapshotCell']>),
  });
  private readonly authority: Authority;
  // cellKey -> count of ActorMoveBatch frames relayed for that cell, the phase source for
  // actor LOD striding. Cleared when the cell empties.
  private readonly actorBatchNo = new Map<string, number>();
  /** Finding 2688: the use bits of the same streams, by the same keys. */
  private readonly actorUse = new Map<string, UseChanges>();
  // RELAY ACCOUNTING, logged every 30 s while there is traffic (actor.relay_stats): frames
  // accepted per cell, rejected by reason, and relayed per recipient. A client whose NPCs
  // stand still can then be told apart from a peer that is not streaming, a holder/epoch
  // mismatch, and a relay that skips the player -- without enabling /metrics.
  private relayStats = { accepted: new Map<string, number>(), rejected: new Map<string, number>(), sent: new Map<string, number>(), shed: new Map<string, number>(), phaseWait: new Map<string, number>() };
  // OT3-1063 finding 351: the per-RECIPIENT counts (sent, shed, phaseWait) are kept by Player and
  // cell, not by a `${name}@${cell}` string: that string, its Map bump and a clock read ran once
  // per recipient per actor batch (~40% of the relay's CPU) for a line written twice a minute.
  // Named only when the line is written (flushRelayStats), so the line is unchanged.
  private relayTo = { sent: new Map<Player, Map<string | undefined, number>>(), shed: new Map<Player, Map<string | undefined, number>>(), phaseWait: new Map<Player, Map<string | undefined, number>>() };
  private relayStatsAt = Date.now();
  private noteRelay(kind: 'accepted' | 'rejected', key: string): void {
    const m = this.relayStats[kind];
    m.set(key, (m.get(key) ?? 0) + 1);
    const now = Date.now();
    if (now - this.relayStatsAt < 30_000) return;
    for (const k of ['sent', 'shed', 'phaseWait'] as const) {
      for (const [p, byCell] of this.relayTo[k]) {
        for (const [cell, n] of byCell) {
          const key2 = `${p.name}@${cell}`;
          this.relayStats[k].set(key2, (this.relayStats[k].get(key2) ?? 0) + n);
        }
      }
    }
    const obj = (x: Map<string, number>) => Object.fromEntries([...x].sort());
    log('info', 'actor.relay_stats', { secs: Math.round((now - this.relayStatsAt) / 1000),
      accepted: obj(this.relayStats.accepted), rejected: obj(this.relayStats.rejected), sent: obj(this.relayStats.sent), shed: obj(this.relayStats.shed),
      ...(this.relayStats.phaseWait.size ? { phaseWait: obj(this.relayStats.phaseWait) } : {}) });
    this.relayStats = { accepted: new Map(), rejected: new Map(), sent: new Map(), shed: new Map(), phaseWait: new Map() };
    this.relayTo = { sent: new Map(), shed: new Map(), phaseWait: new Map() };
    this.relayStatsAt = now;
  }
  /** Finding 351: one recipient's count, no allocation once the (player, cell) entry exists. */
  private noteRelayTo(kind: 'sent' | 'shed' | 'phaseWait', p: Player, cellKey: string | undefined): void {
    const m = this.relayTo[kind];
    let byCell = m.get(p);
    if (!byCell) m.set(p, (byCell = new Map()));
    byCell.set(cellKey, (byCell.get(cellKey) ?? 0) + 1);
  }
  // #364: cellKey -> refKey -> last time the holder streamed it as an actor.
  private readonly actorRefs = new Map<string, Map<string, number>>();
  /** Finding 1757: refKey -> the cell the holder last said it left, and when. */
  private readonly actorLeft = new Map<string, { from: string; at: number }>();
  /** OT3-3454: content actors somebody asked after (actorSpot) -> when, and where the shared one (BASE_PHASE) and each copy was last streamed. */
  private readonly askedSpots = new Map<string, { asked: number; at: Map<string, { x: number; y: number; z: number }> }>();
  private isActorRef(cellKey: string, refKey: string): boolean {
    const at = this.actorRefs.get(cellKey)?.get(refKey);
    return at !== undefined && Date.now() - at <= ACTOR_REF_TTL_MS;
  }
  /** OT3-566: the holder streams this actor in ANOTHER cell and not in `cellKey`: a claim that it
   *  stands in `cellKey` is false. The peer resolves a hit's victim by RefNum wherever it is
   *  loaded, so the claimed cell was the only reach check and an NPC across the map could be hit.
   *  An actor nobody streamed (just loaded, not sampled yet) is never refused here. */
  /** OT3-951: the holder streams this actor in `cellKey` now (an NPC that walked from where the files put it). */
  actorStreamedIn(cellKey: string, refKey: string): boolean { return this.isActorRef(cellKey, refKey); }
  /** OT3-951: the record id of a runtime actor the holder placed in this cell (a script-placed NPC); undefined = none. */
  netActorRecord(cellKey: string, refKey: string): string | undefined {
    const p = this.cells.getCached(cellKey)?.placed[refKey];
    return p?.actor === true ? p.recordId.toLowerCase() : undefined;
  }
  /** OT3-1063 (finding 014): THE HOLDER SAID THIS ACTOR LEFT `from` FOR `to` (ActorCellChange).
   *  The stream is sampled one batch in twenty and an entry lives ACTOR_REF_TTL_MS (cleared early
   *  only when its cell empties), so a follower who went through a door with its player stayed
   *  "streamed" in the cell it left for up to ten minutes while a friend stood there, and was
   *  streamed nowhere else until the new cell's next sample (up to a second, longer while the
   *  peer loads the cell). In that gap every reach check (refClaim, a hit's actorElsewhere) on
   *  the follower in the cell it now stands in read "streamed in another cell": a talk, a
   *  companion share or a blow there refused and noted for moderation. The holder's word moves
   *  the entry at once. */
  // OT3-1063 (finding 020): `keepFrom` for a phase copy (an escort's variant). The copy goes under
  // the ORIGINAL's key, and the original still stands in the cell the copy left (in everyone else's
  // world): dropping that entry would refuse a talk with the original there until its next sample.
  private actorRefMoved(from: string, to: string, refKey: string, keepFrom = false): void {
    if (from === to) return;
    if (!keepFrom) {
      if (this.actorLeft.size > 4096) this.actorLeft.clear();
      this.actorLeft.set(refKey, { from, at: Date.now() });
    }
    const left = keepFrom ? undefined : this.actorRefs.get(from);
    if (left) { left.delete(refKey); if (left.size === 0) this.actorRefs.delete(from); }
    // Only into a cell someone stands in (a follower follows a player; onCellVacated clears it):
    // a key for nobody's cell would never be cleared. Not recorded = streamed nowhere = never refused.
    if (!this.roster.interest.occupied(to)) return;
    const there = this.actorRefs.get(to) ?? new Map<string, number>();
    there.set(refKey, Date.now());
    this.actorRefs.set(to, there);
  }
  actorStreamedElsewhere(cellKey: string, refKey: string, player?: Player): boolean {
    if (this.isActorRef(cellKey, refKey)) return false;
    if (player && this.refHome(player, cellKey, refKey) !== undefined) return false; // finding 1990
    const now = Date.now();
    for (const [k, refs] of this.actorRefs) {
      if (k === cellKey) continue;
      const at = refs.get(refKey);
      if (at !== undefined && now - at <= ACTOR_REF_TTL_MS && !(player && this.othersCopyOnly(player, k, cellKey, refKey))) return true;
    }
    return false;
  }
  /** Finding 1990: THE STREAM IS REMEMBERED BY THE PERSON, NOT BY WHOSE WORLD IT WAS SEEN FOR. One a quest moved for A only is
   *  streamed at home (for B) and in the new place (for A) under one key, so seen in one, the other's true claim read as "streamed
   *  in another cell": no talk, no blow, no script local, until the next sample there. A copy in `seen` that `player` does not
   *  have says nothing about where the person stands for them; the files say where that is. */
  private othersCopyOnly(player: Player, seen: string, claimed: string, refKey: string): boolean {
    if (this.variantRouteFor(player, seen, refKey) !== undefined || !this.variants.inCell(seen).some((v) => v.refKey === refKey)) return false;
    const home = this.contentActorCell?.(refKey);
    return home === undefined || cellsVisible(home.toLowerCase(), claimed.toLowerCase());
  }

  /** OT3-566: where the content files place a ref, whatever cell a claim names
   *  (ContentTable.refCell: the lower-cased cell key). Unset/undefined = unknown. */
  contentRefCell?: (refKey: string) => string | undefined;
  /** OT3-1063 (finding 048): the cell the content files load a placed ACTOR in (ContentTable.actorHome,
   *  actor-homes.json). contentRefCell cannot say: ref-positions.json holds interactables only. */
  contentActorCell?: (refKey: string) => string | undefined;
  /** Finding 2467: the cell a ref is placed in, asked with one a quest brings it to (ContentTable.movedInFrom). */
  movedInFrom?: (cellKey: string, refKey: string) => string | undefined;
  /**
   * OT3-566: DOES WHAT THE WORLD KNOWS CONTRADICT A HUMAN'S CLAIM ABOUT WHERE A REF IS? Quest
   * events (ScriptActivate, MemberVarUpdate, DialogueLock) reach-checked only the cell the client
   * named; the ref was never tied to it, and the peer resolves a RefNum wherever it is loaded.
   *   'touch' (an activation, a conversation): the ref must be in the named cell, in reach.
   *   'see'   (a script local the client's engine runs): the ref must be in a cell the player sees.
   * Sources: the holder's actor stream (an actor streamed only in cells the claim cannot mean),
   * the content position of an interactable ref (ref-positions.json), and a placed net object's
   * pose. 'elsewhere' is refused always; 'far' (in the named cell, past REACH_FAR) follows
   * [limits] reachCheck like every other reach miss (observed and let through by default). A ref
   * nothing here knows is never refused: a missing fact is not a contradiction.
   */
  // `seeFrom` (finding 072): the cell a 'see' is judged from, when not the player's own (the cell
  // they just left, quests.ts memberVar).
  refClaim(player: Player, name: string, cellKey: string, ref: ObjRef, mode: 'touch' | 'see', seeFrom?: string): 'elsewhere' | 'far' | undefined {
    if (player.system) return undefined;
    const lc = cellKey.toLowerCase();
    const viewer = (seeFrom ?? player.cellKey)?.toLowerCase();
    const near = (other: string): boolean => (mode === 'see'
      ? cellsVisible(viewer, other) : cellsVisible(lc, other));
    // 1. An actor the holder streams (a moved actor is where the stream says, not where the files do).
    if (near(lc) && this.refHome(player, cellKey, ref.key) !== undefined) return undefined; // finding 1990: it stands there in their world
    const now = Date.now();
    let streamed = false;
    for (const [k, refs] of this.actorRefs) {
      const at = refs.get(ref.key);
      if (at === undefined || now - at > ACTOR_REF_TTL_MS) continue;
      // The same cell, or outdoors a neighbouring one (an actor that just crossed a border).
      if (near(k.toLowerCase())) return undefined;
      if (this.othersCopyOnly(player, k, cellKey, ref.key)) continue; // finding 1990
      streamed = true;
    }
    if (streamed) {
      // Finding 1757: it left this very room a moment ago (a friend's follower gone through the door with them), and the page had not
      // heard yet. Refused, as it is not there; no forged claim.
      const left = this.actorLeft.get(ref.key);
      if (left && now - left.at <= ACTOR_LEFT_MS && near(left.from.toLowerCase())) {
        metrics.wireChecks.inc({ check: 'ref_cell', result: 'refused' });
        log('debug', 'quest.ref_just_left', { from: player.name, name, cellKey, key: ref.key });
        return 'elsewhere';
      }
      return this.refClaimMiss(player, name, cellKey, ref, 'elsewhere', 'actor streamed in another cell');
    }
    const pose = player.pose;
    const dist = (at: { x: number; y: number; z: number }): number | undefined => (pose
      ? Math.sqrt((at.x - pose.x) ** 2 + (at.y - pose.y) ** 2 + (at.z - pose.z) ** 2) : undefined);
    // 2. An object the server placed or moved in the named cell: its pose is the server's own.
    const doc = this.cells.getCached(cellKey);
    const placed = doc?.placed[ref.key] ?? doc?.moved[ref.key];
    let at: { x: number; y: number; z: number } | undefined = placed;
    if (!at && ref.kind === 'ref') {
      // 3. Where the game files put it.
      const home = this.contentRefCell?.(ref.key);
      if (home === undefined) return undefined;
      if (!near(home)) return this.refClaimMiss(player, name, cellKey, ref, 'elsewhere', `content ref of ${home}`);
      at = this.contentRefPos?.(home, ref.key);
    }
    if (mode !== 'touch' || !at) return undefined;
    // Distances compare only inside one cell, or outdoors (one coordinate space).
    if (!(player.cellKey === cellKey || (parseExterior(cellKey) !== null && parseExterior(player.cellKey ?? '') !== null))) return undefined;
    const d = dist(at);
    if (d === undefined || d <= REACH_NEAR) return undefined;
    // Past a whole exterior cell's width (8192 units) is not a reach miss, it is another place.
    if (d > 8192) return this.refClaimMiss(player, name, cellKey, ref, 'elsewhere', `${Math.round(d)} units away`);
    if (d <= REACH_FAR || this.reachCheck === 'off') {
      if (this.reachCheck !== 'off') metrics.wireChecks.inc({ check: 'reach', result: 'observed' });
      return undefined;
    }
    const refuse = this.reachCheck === 'enforce';
    metrics.wireChecks.inc({ check: 'reach', result: refuse ? 'refused' : 'observed' });
    log(refuse ? 'warn' : 'info', 'object.content_out_of_reach', { from: player.name, name, cellKey, key: ref.key, dist: Math.round(d), refused: refuse });
    if (refuse) this.moderationNote?.(player.accountKey, 'object_reach');
    return refuse ? 'far' : undefined;
  }
  private refClaimMiss(player: Player, name: string, cellKey: string, ref: ObjRef, verdict: 'elsewhere', why: string): 'elsewhere' {
    metrics.wireChecks.inc({ check: 'ref_cell', result: 'refused' });
    log('warn', 'quest.ref_not_in_cell', { from: player.name, name, cellKey, key: ref.key, why });
    this.moderationNote?.(player.accountKey, 'ref_cell');
    return verdict;
  }

  // Phase 4: lowercased record ids of quest-critical items that must never deplete from a
  // container (see containerOp). Loaded from the content table; empty = vanilla behaviour.
  private questItems: ReadonlySet<string> = new Set();
  private isStash: (cellKey: string, refKey: string) => boolean = () => false;
  private stashSkipLogged = new Set<string>();
  // Phase 3 public economy: named/unique actors whose corpses drop nothing in a world
  // that respawns everything, and whether this world enforces that rule at all.
  private uniqueActors: ReadonlySet<string> = new Set();
  private noDrop = false;

  // OT3-178: bound items may not reach the ground or a container; `lootParty` names who
  // shares a notable item's 2 h trade window (binding.ts).
  private binding?: { isBound(id: string): boolean; mayLeave(charId: string | undefined, id: string, how: 'drop' | 'sell'): boolean; noteLoot(charId: string, id: string, party: string[]): void };
  private lootParty?: (player: Player) => string[];

  setBinding(b: WorldState['binding'], lootParty: (player: Player) => string[]): void {
    this.binding = b;
    this.lootParty = lootParty;
  }

  /** OT3-179: is this container a personal stash (ContentTable.isStash: the generated rented-room
   *  chests plus the operator's list)? Asked at open, so a content list adopted later counts. */
  setStashes(isStash: (cellKey: string, refKey: string) => boolean,
    mayStore?: (player: Player, cellKey: string, refKey: string) => boolean): void {
    this.isStash = isStash;
    this.mayStoreInStash = mayStore;
  }
  /** OT3-716: may this character put things into this stash (a guild stash: its members only)?
   *  Absent = anyone. */
  private mayStoreInStash?: (player: Player, cellKey: string, refKey: string) => boolean;

  /** Integration (OT3-278): the quest items an actor record carries (content table questCarriers). */
  questItemsCarriedBy?: (recordId: string) => string[];
  /** A quest item (questloot.ts pays it at its carrier's death). */
  isQuestItem(id: string): boolean { return this.questItems.has(id.toLowerCase()); }

  setQuestItems(ids: Iterable<string>, keys: Iterable<string> = [], sold: Iterable<string> = []): void {
    this.questItems = new Set([...ids].map((s) => s.toLowerCase()));
    this.keptItems = new Set([...this.questItems, ...[...keys].map((s) => s.toLowerCase())]);
    this.soldKept = new Set([...this.questItems, ...[...sold].map((s) => s.toLowerCase())]);
  }
  /** What a shared row (a living NPC's pocket, a merchant) keeps for the next character: the quest
   *  items, and the keys actors carry (finding 783). A key is not bound: only `questItems` are. */
  private keptItems: ReadonlySet<string> = new Set();
  /** Finding 1163: what a merchant's clear-out (expireSoldStock) leaves: the one copy there is, sold by mistake. */
  private soldKept: ReadonlySet<string> = new Set();

  // OT3-51: each character's own GetDeadCount tally, kept on its doc. Absent (tests) = humans
  // get the world tally like the peer.
  private charKills?: { bump(charId: string, refId: string): number; all(charId: string): [string, number][] };
  setCharacterKills(k: NonNullable<WorldState['charKills']>): void {
    this.charKills = k;
  }
  /** One more kill on `p`'s own tally (GetDeadCount, the Dead filters); returns the new count.
   *  OT3-1063 finding 642: NOT for an actor already dead in their own world. A party member stands in
   *  the anchor's world (partyphase.ts), so one who had killed a quest's target saw it alive again beside
   *  a friend on the same quest, and the friend's kill made their tally 2. Quests ask `Dead <X> = 1` of
   *  some 110 targets that stand once in the world: no line fitted any more, the quest could not end.
   *  The unchanged count still goes to their engine, whose own counter moved with the death it saw. A
   *  `dead` fact written within the capture window is THIS death (a script's kill arrives first). */
  /** Finding 1802: is `p` in a room lent to a friend whose quest needs a kill there (partyphase.ts)? */
  lentRoom?: (p: Player) => boolean;
  /** Findings 1802, 684: whom they killed and have not searched yet, `charId|cellKey|refKey` -> when. Memory only, and only with `lentRoom`. */
  static UNSEARCHED_MS = 120_000;
  private readonly unsearched = new Map<string, number>();
  /** Finding 1802: did they kill somebody `of` here just now, whom they have not searched yet? The room stays theirs for that long. */
  awaitsSearch(p: Player, of: (refKey: string) => boolean): boolean {
    const now = Date.now();
    for (const [k, at] of this.unsearched) {
      if (now - at > WorldState.UNSEARCHED_MS) { this.unsearched.delete(k); continue; }
      const [c, cellKey, refKey] = k.split('|') as [string, string, string];
      if (c === p.charId && cellsVisible(p.cellKey, cellKey) && of(refKey)) return true;
    }
    return false;
  }
  private tallyKill(p: Player, cellKey: string, refKey: string, recordId: string): number {
    const home = this.refHome(p, cellKey, refKey) ?? cellKey;
    if (this.viewerFacts?.(p.charId, home)?.[refKey]?.t === 'dead' && this.phaseCapture?.fresh(home, refKey, 'death', p.charId) !== true) {
      const have = this.charKills!.all(p.charId).find(([id]) => id === recordId)?.[1] ?? 0;
      if (have > 0) { if (this.lentRoom?.(p)) this.noShare(p.charId, cellKey, refKey); return have; }
    }
    if (this.lentRoom && refKey.startsWith('c:')) {
      if (this.unsearched.size >= 1024) this.unsearched.delete(this.unsearched.keys().next().value!);
      this.unsearched.set(`${p.charId}|${cellKey}|${refKey}`, Date.now());
    }
    // Finding 2596: a friend's step can bring the count without the death (1800, quests.ts creditFell). Who dies once only is not counted
    // again when the friend then meets it alive in their own world: Hrundi's line for the corprus stalker asks exactly one.
    if (this.diesOnce?.(recordId) === true) {
      const had = this.charKills!.all(p.charId).find(([id]) => id.toLowerCase() === recordId.toLowerCase())?.[1] ?? 0;
      if (had > 0) return had;
    }
    return this.charKills!.bump(p.charId, recordId);
  }
  /** Finding 2596: stands once in the world, nothing brings it back, and something asks exactly one death of it (content table killedOnce, 942). */
  diesOnce?: (recordId: string) => boolean;
  /** OT3-319: may this witness's own tally count the death? (core/killeffects.ts tallyCredit:
   *  the killer, the party sharing it and, OT3-319 assists, who fought it; [sharing]
   *  killEffectCheck decides what happens to a bystander.) Unset = every witness, as before. */
  tallyCredit?: (p: Player, kill: { recordId: string; cellKey: string; killerId?: number; refKey?: string; foe?: number; hitters?: number[] }) => boolean;
  /** OT3-319: an actor's holder says it now fights this player (ActorAI combat). OT3-616: only a
   *  fighter of its death when no human is known to have landed a blow (killeffects noteTarget). */
  onFight?: (refKey: string, playerId: number) => void;
  /** OT3-715: a HUMAN's state for `cellKey` was just sent: the fought actors there and whether
   *  their forced greetings are this player's (quests.ts replayForcedGreetings). */
  cellStateSent?: (player: Player, cellKey: string) => void;
  /** Finding 1431 (core/handovers.ts): the one this player talks to has just given them this actor. */
  handedOver?: (player: Player, home: string, refKey: string) => boolean;

  // Public-realm rules: unique NPCs respawn (the world is stateless) and therefore must
  // not be farmable. Off by default — a private or party campaign keeps vanilla loot.
  /** Turn the unowned-drop SIGNAL into a refusal. Requires clients that report acquisitions
   *  per event (PlayerItemAcquired); see the spawn handler for why it is not on by default. */
  private refuseUnownedDrops = false;

  setDropEnforcement(on: boolean): void {
    this.refuseUnownedDrops = on;
  }

  // Merchant purse rules ([economy] merchantGoldCheck / merchantPurse; worldstate merchantGold).
  private goldCheck: 'enforce' | 'observe' | 'off' = 'enforce';
  private purseMode: 'character' | 'shared' = 'shared';
  /** This character's personal clock offset in game hours (m7.ts personalRest). */
  personalOffsetHours?: (player: Player) => number;
  /** OT3-640: game hours after which a merchant's sold fixed stock returns (0 = never, the old rule). */
  private fixedStockHours = 0;
  /** Finding 1960 ([economy] restockingStays): a purchase leaves what a trader always has on the shelf. */
  private restockingStays = false;
  private readonly neverRestocks = (id: string): boolean => this.questItems.has(id.toLowerCase()) || this.binding?.isBound(id) === true;
  setMerchantRules(opts: { goldCheck: 'enforce' | 'observe' | 'off'; purse: 'character' | 'shared'; fixedStockHours?: number; restockingStays?: boolean }): void {
    this.goldCheck = opts.goldCheck;
    this.purseMode = opts.purse;
    this.fixedStockHours = opts.fixedStockHours ?? 0;
    this.restockingStays = opts.restockingStays === true;
  }

  setEconomyRules(opts: { uniqueActors: Iterable<string>; noDrop: boolean }): void {
    this.uniqueActors = new Set([...opts.uniqueActors].map((s) => s.toLowerCase()));
    this.noDrop = opts.noDrop;
  }

  // Conservation on drop. ObjectSpawnRequest takes a recordId and a count and places them in
  // the world for everyone — with no check that the sender owns any. That is the direct route
  // for a modified client to put anything into the shared world, in front of 256 people, and
  // it was completely unguarded (noDrop only strips unique-actor CORPSES).
  //
  // Injected: worldstate does not own character docs. Returns how many of `recordId` the
  // player is believed to hold, or undefined when we have no doc to judge by (never punish
  // missing information).
  private heldCount?: (player: Player, recordId: string) => number | undefined;

  // OT3-1689 (finding 195): STOLEN GOODS DROPPED FOR A FRIEND. A trade and the mail move the
  // stolen marks with the items (trade.ts moveStolen); a drop moved none, so a stolen spoon
  // dropped and picked up by a friend arrived clean and the thief kept a mark for a spoon they
  // no longer held. The drop records the dropper's marks for the dropped count on the placed
  // object; the dropper keeps them meanwhile (their engine does: a drop changes no registry,
  // and picking your own drop back up stays vanilla -- a no-op here). Another character's
  // accepted take moves them: off the dropper (bounded by what they still hold of that id),
  // onto the taker, and each connected engine gets its whole new list the way a trade's
  // TradeApply.stolen gives it, so its next PlayerStolen snapshot does not overwrite the move.
  private stolenStore?: { stolenOf(charId: string): StolenEntry[] | undefined; updateStolen(charId: string, fn: (list: StolenEntry[]) => StolenEntry[]): StolenEntry[] };

  setStolenStore(s: { stolenOf(charId: string): StolenEntry[] | undefined; updateStolen(charId: string, fn: (list: StolenEntry[]) => StolenEntry[]): StolenEntry[] }): void {
    this.stolenStore = s;
  }

  private dropMarks(player: Player, recordId: string, count: number): { stolen?: { from: string; marks: StolenEntry[] } } {
    const mine = this.stolenStore?.stolenOf(player.charId);
    if (!mine?.length) return {};
    const m = moveStolen(mine, [], [{ id: recordId, n: count }]);
    return m.changed ? { stolen: { from: player.charId, marks: m.to } } : {};
  }

  private takeMarks(player: Player, recordId: string, count: number, carried: { from: string; marks: StolenEntry[] }): void {
    const store = this.stolenStore;
    if (!store || carried.from === player.charId) return; // your own drop back: your marks never left
    const n = Math.min(count, carried.marks.reduce((a, e) => a + e.count, 0));
    // Read-modify-write on each doc (an offline dropper's is loaded, never taken as empty).
    const giver = store.updateStolen(carried.from, (l) => moveStolen(l, [], [{ id: recordId, n }]).from);
    const taker = store.updateStolen(player.charId, (l) => moveStolen(carried.marks, l, [{ id: recordId, n }]).to);
    log('info', 'world.stolen_marks_taken', { by: player.name, recordId, n });
    const tell = (p: Player | undefined, list: StolenEntry[]) =>
      p?.peer.sendEvent('TradeApply', { id: 0, seq: 0, remove: [], add: [], stolen: list as unknown as JsLike });
    tell(player, taker);
    tell(this.roster.inWorld().find((p) => !p.system && p.charId === carried.from), giver);
  }

  /** Finding 1861: what goes through a companion's pack that friends share: as on the floor, the mark stays with who put the
   *  thing in, and goes to another who takes it out. */
  private packMarks(player: Player, pack: FollowerPack, op: 'put' | 'take', id: string, n: number): void {
    const same = (l: StolenLot): boolean => l.marks[0]!.item.toLowerCase() === id.toLowerCase();
    let lots = pack.stolen ?? [];
    if (op === 'put') {
      const sum = (l: readonly StolenEntry[]): number => l.reduce((k, e) => k + (e.item.toLowerCase() === id.toLowerCase() ? e.count : 0), 0);
      const inside = lots.reduce((k, l) => k + (l.from === player.charId ? sum(l.marks) : 0), 0); // each mark goes in once
      const k = Math.min(n, sum(this.stolenStore?.stolenOf(player.charId) ?? []) - inside);
      const lot = k > 0 ? this.dropMarks(player, id, k).stolen : undefined;
      if (lot) lots = [...lots, lot].slice(-MAX_PACK_LOTS);
    } else {
      let left = n;
      for (const lot of [...lots].sort((a, b) => Number(b.from === player.charId) - Number(a.from === player.charId))) { // one's own first
        if (left <= 0 || !same(lot)) continue;
        const k = Math.min(left, lot.marks.reduce((sum, e) => sum + e.count, 0));
        this.takeMarks(player, id, k, lot);
        lot.marks = moveStolen(lot.marks, [], [{ id, n: k }]).from;
        left -= k;
      }
      const gone = !pack.items.some((i) => i.id.toLowerCase() === id.toLowerCase() && i.n > 0);
      lots = lots.filter((l) => l.marks.length > 0 && !(gone && same(l)));
    }
    if (lots.length) pack.stolen = lots; else delete pack.stolen;
  }

  setInventoryOracle(fn: (player: Player, recordId: string) => number | undefined): void {
    this.heldCount = fn;
  }

  // SPENDING the per-event acquisition credit, which is not optional bookkeeping.
  //
  // The credit exists because the inventory snapshot is a 2 s diff and a player can pick
  // something up and drop it before their own declaration catches up. But a snapshot is only
  // sent when the inventory CHANGES, and acquire-then-drop leaves it unchanged — so no snapshot
  // arrives, the credit is never superseded, and it sits there funding a second drop of
  // something that was only ever acquired once. Consume it at the point it is used.
  /** OT3-969: returns the record's stateful stacks the debit took off (server.ts debitInventory).
   *  OT3-972: `named`, the stacks a put names, picks which of the record's stacks those are.
   *  OT3-992: `drop`, a drop's debit (its placement's state came from dropState, which spent
   *  what a declaration that overtook it parked: the debit leaves those alone). */
  private debitAcquired?: (player: Player, recordId: string, count: number, named?: readonly NamedStack[], drop?: boolean) => ItemStateDoc[] | void;

  setInventoryDebit(fn: (player: Player, recordId: string, count: number, named?: readonly NamedStack[], drop?: boolean) => ItemStateDoc[] | void): void {
    this.debitAcquired = fn;
  }

  private moderationNote?: (accountKey: string, kind: string) => void;

  /** Economy fix 2: how many of `recordId` this player has on the table in an open trade
   *  (trade.ts lockedFor). Unset = no trades. */
  tradeLock?: (player: Player, recordId: string) => number;
  /** Give back a put's synchronous debit when the put did not land (server.ts); OT3-969: with
   *  the stacks' states the debit took. */
  creditBack?: (player: Player, recordId: string, count: number, states?: readonly ItemStateDoc[]) => void;
  /** Finding 2514: how many of `recordId` they handed over without their page having heard it (trade.ts). */
  handedOverUnheard?: (player: Player, recordId: string) => number;
  /** Finding 2163: a refused take a told pack had put on the record goes off it again. */
  takeBack?: (player: Player, recordId: string, count: number) => void;
  private refuseUnownedPuts = true;
  setPutEnforcement(on: boolean): void { this.refuseUnownedPuts = on; }

  /** Would moving `count` of `recordId` out of the pack eat into what is offered in a trade? */
  private tradeBlocks(player: Player, recordId: string, count: number): boolean {
    const locked = this.tradeLock?.(player, recordId) ?? 0;
    if (locked <= 0) return false;
    const held = this.heldCount?.(player, recordId);
    return held === undefined || held - count < locked;
  }

  /** The synchronous half of a human put (see handleEvent): the trade lock, then the debit. */
  private prePut(player: Player, body: LTable): { itemId: string; n: number; held?: number; debited: boolean; ahead?: number; waits?: LaneTake[]; refuse?: string; states?: ItemStateDoc[]; named?: NamedStack[]; refused?: true } | undefined {
    if (player.system || body.get('op') !== 'put') return undefined;
    const itemId = str(body.get('itemId'), MAX_RECORD_ID);
    const n = itemCount(body.get('n'), itemId);
    if (!itemId || n === undefined) return undefined;
    this.leaves(player, body, itemId, n); // finding 2168
    if (this.tradeBlocks(player, itemId, n)) {
      metrics.tradeLocked.inc({ action: 'put' });
      log('info', 'trade.locked_put', { player: player.name, itemId, n });
      return { itemId, n, debited: false, refuse: 'trade_locked' };
    }
    const held = this.heldCount?.(player, itemId);
    // Only what the pack has comes off it, and only that is given back on a refusal.
    const take = held === undefined ? 0 : Math.min(n, held);
    // OT3-969: the states that left the record with it go into the row when the put lands.
    // OT3-972: the stacks the op names pick WHICH of the record's stacks those are (never a state
    // the record does not hold: containerstates.ts pickNamed).
    const named = parseNamedStacks(body.get('stacks'), n);
    const paid = (): number => player.paidAhead?.get(itemId.toLowerCase()) ?? 0, before = paid();
    const fromLeft = Math.min(take, this.overtaken(player, itemId));
    const states = take > 0 ? this.debitAcquired?.(player, itemId, take, named) ?? undefined : undefined;
    leavingPaid(player, body, take, fromLeft);
    return { itemId, n: take, held, debited: take > 0 && this.debitAcquired !== undefined, ahead: paid() - before, waits: takesBefore(player, itemId, this.laneOf(body)), ...(states && states.length ? { states } : {}), ...(named ? { named } : {}) };
  }


  setModerationNote(fn: (accountKey: string, kind: string) => void): void {
    this.moderationNote = fn;
  }

  // CONTAINMENT. Character state is client-declared (playerstate.ts) and the server can only
  // DETECT implausible declarations, not prevent them. So instead of trying to verify every
  // item — which needs acquisition paths the server cannot yet see (barter, alchemy, world
  // pickups) — bound the blast radius: an account that has declared impossible state cannot
  // hand anything to anyone else in the SHARED world. They may still cheat their own
  // campaign, which harms nobody.
  //
  // Per-item provenance now EXISTS (PlayerItemAcquired + refuseUnownedDrops, on by default
  // since OT3-38), but it covers drops only. Containment stays: it is the backstop for every acquisition
  // path the ledger does not see, and for the case where the ledger is switched off.
  private quarantined?: (accountKey: string) => boolean;

  setQuarantineCheck(fn: (accountKey: string) => boolean): void {
    this.quarantined = fn;
  }

  // Shared world only: `noDrop` is already "this world enforces public-economy rules".
  // OT3-1102 (DECISIONS-V2, delegated 2026-12-01): a brand-new account is NOT contained any more.
  // H2 probation used to refuse every drop and every sale to a merchant for its first day, and
  // honest new players hit it (OT3-1063 finding 009/033, s1336). Merchants' real purses are
  // enforced (merchantGold), which bounds what selling can mint; a new account's sales are
  // watched instead (noteNewAccountSale). Probation still slows chat (net/connection.ts, chat.ts).
  /** Economy fix 5: the same rule, for trade (server.ts). */
  isContained(player: Player): boolean { return this.contained(player); }

  private contained(player: Player): boolean {
    if (!this.noDrop) return false;
    if (this.quarantined?.(player.accountKey) === true) {
      // OT3-278 (false-positives F10): say why, once a session, and how it ends.
      refusals.refuse(player, 'quarantine', 'account_under_review', { client: false,
        tell: msg('srv.contain.review') });
      return true;
    }
    return false;
  }

  // OT3-1102: the new-account sales watch. OBSERVE ONLY: every sale (a merchant purse fall paid to
  // the player) by an account younger than `hours` is logged with its running total, and a total
  // past `noteGold` is noted once (moderation ledger, metric, warn line). Nothing is refused. The
  // totals are in memory: a restart starts them again, which only makes the note later.
  private newSales = { hours: 24, noteGold: 50000 };
  private newSalesTotals = new Map<string, { gold: number; sales: number; noted: boolean }>();
  setNewAccountSalesWatch(hours: number, noteGold: number): void { this.newSales = { hours, noteGold }; }

  private noteNewAccountSale(player: Player, gold: number, cellKey: string): void {
    const created = player.accountCreatedAt;
    if (player.system || created === undefined || this.newSales.hours <= 0 || gold <= 0) return;
    const now = Date.now();
    const until = created + this.newSales.hours * 3_600_000;
    if (now >= until) { this.newSalesTotals.delete(player.accountKey); return; }
    let t = this.newSalesTotals.get(player.accountKey);
    if (!t) {
      // The map only holds accounts still inside their window: drop the ones past it.
      if (this.newSalesTotals.size > 4096) this.newSalesTotals.clear();
      t = { gold: 0, sales: 0, noted: false };
      this.newSalesTotals.set(player.accountKey, t);
    }
    t.gold += gold; t.sales += 1;
    const over = this.newSales.noteGold > 0 && t.gold > this.newSales.noteGold;
    metrics.newAccountSales.inc({ result: over ? 'over_threshold' : 'observed' });
    metrics.newAccountSalesGold.inc({}, gold);
    log('info', 'world.new_account_sale', { by: player.name, account: player.accountKey, gold, total: t.gold,
      sales: t.sales, ageHours: Math.round((now - created) / 360_000) / 10, cellKey });
    if (over && !t.noted) {
      t.noted = true;
      this.moderationNote?.(player.accountKey, 'new_account_sales');
      log('warn', 'world.new_account_sales_high', { by: player.name, account: player.accountKey, total: t.gold,
        sales: t.sales, threshold: this.newSales.noteGold, hours: this.newSales.hours });
    }
  }

  /** Set by the server: a cell gained an authority holder. See the grant callback below. */
  onHolderGained?: (cellKey: string) => void;
  /** OT3-113: a character's own NPC locals in one cell (refKey -> name -> value). */
  charMemberVars?: (charId: string, cellKey: string) => Record<string, Record<string, number>> | undefined;
  /** OT3-3047 (server.ts): is this local of a script that players' pages alone run what this very login filed (quests.ts filedByPage)? */
  filedByPage?: (player: Player, refKey: string, name: string, value: number) => boolean;
  private withoutOwnFiled(player: Player, body: Record<string, JsLike>, own: Record<string, Record<string, number>>): Record<string, JsLike> {
    let mv: Record<string, Record<string, number>> | undefined;
    for (const [ref, vars] of Object.entries(own)) for (const [name, value] of Object.entries(vars)) {
      if (!this.filedByPage!(player, ref, name, value)) continue;
      mv ??= { ...(body['memberVars'] as Record<string, Record<string, number>>) };
      const { [name]: _, ...rest } = mv[ref] ?? {};
      if (Object.keys(rest).length > 0) mv[ref] = rest; else delete mv[ref];
    }
    return mv ? { ...body, memberVars: mv } : body;
  }
  /** OT3-1063 (finding 185): true for a ref whose shared-record locals are stale peer residue (its
   *  script is client class and peer writes of it are no longer filed). Unset = none. */
  staleSharedLocal?: (refKey: string) => boolean;
  /** Finding 818: a cell's shared script locals without the values that are never filed (findings 171, 187). */
  sharedWaits?: SharedWaits;
  /** Finding 887: do a character's own locals of this ref say its script has hidden it for good? */
  hidByOwnScript?: (cellKey: string, refKey: string, vars: Record<string, number>) => boolean;
  /** ...has `p`'s own script hidden `refKey` for good, so that nothing said about it may show it to them again? */
  private hidForGood(p: Player, cellKey: string, refKey: string): boolean {
    const own = p.system === true ? undefined : this.charMemberVars?.(p.charId, cellKey)?.[refKey];
    return own !== undefined && this.hidByOwnScript?.(cellKey, refKey, own) === true;
  }
  /** Finding 887, on the very visit: `p`'s page has just said that its script hid its object for good. What we sent
   *  before we heard it may have shown the object again: the end of a private fight with the Heart (payForkRestore)
   *  was paid as its victor came back, 43 ms after their script had hidden it. It is hidden once more, for them alone. */
  hideForGood(p: Player, cellKey: string, refKey: string, vars: Record<string, number>): void {
    if (p.system === true || this.hidByOwnScript?.(cellKey, refKey, vars) !== true) return;
    const ref = parseRefKey(refKey);
    if (!ref) return;
    p.peer.sendEvent('ObjectEnabled', { ...objRefToJs(ref), cellKey, byId: 0, enabled: false });
    log('info', 'world.hidden_for_good', { cellKey, refKey, player: p.name });
  }
  /** Finding 886: takes back what hides a way this character has opened for good, before the cell is told to them. */
  keepWays?: (charId: string, cellKey: string) => void;
  /** Finding 1410: the refs of this cell whose story has not begun on this character's page (ContentTable.asleepIn). */
  asleepIn?: (cellKey: string, vars: Record<string, Record<string, number>> | undefined) => string[];
  /** Finding 2761: what a character's own script has moved out of their way for good, or stands behind them; and all such things of a cell.
   *  On the peer they are always out of the way: a companion walks through behind whoever has opened it. */
  movedAway?: (cellKey: string, vars: Record<string, Record<string, number>> | undefined, pos?: { x: number; y: number }) => string[];
  movableAway?: (cellKey: string) => string[];
  wakesByItself?: (refKey: string) => boolean;
  /** OT3-1063 (finding 046): an actor walked from one cell to another: each character's own
   *  locals of it move with it (quests.ts rehomeCharMemberVars). */
  moveCharMemberVars?: (fromCell: string, toCell: string, refKey: string) => void;
  /** OT3-278: an item moved between this cell and the character (signed `credit` to the
   *  character, when the server knows it): both docs are persisted together (persist/atomic.ts). */
  /** OT3-969: a take's `states` (the row's stacks it moved) land on the character's record; a
   *  debit returns the record's stacks it took off (for the row). */
  /** Finding 2510: `also`, other characters' records this move changed (a companion's pack lies on its owner's): in the same write. */
  /** Finding 2510: `lay`, called with the stacks a debit took off the record, before the write: the row they land in is written with them. */
  /** Finding 915: how many of a record the character holds: the doc plus the credits not declared yet. */
  packCount?: (player: Player, recordId: string) => number;
  /** Finding 915: the open takes into the character's record (the commit of the take writes it). */
  saveOpenTakes?: (player: Player) => void;
  valueMoved?: (player: Player, cellKey: string, credit?: { id: string; n: number; states?: readonly ItemStateDoc[]; named?: readonly NamedStack[]; more?: boolean; pickup?: true; asked?: true; since?: { ahead: number; came: number }; also?: readonly string[]; lay?: (left: readonly ItemStateDoc[]) => void }) => ItemStateDoc[] | void;
  /** OT3-965: the state a human's placement of `recordId` gets, from the server's record of the
   *  stack it came out of (server.ts, core/dropstate.ts); `fromInventory`: that stack leaves the
   *  pack now (the debit right after takes it). Unset: the bounded claim, as before. OT3-992:
   *  `count`, the units dropped (a drop a declaration overtook is judged by what it took). */
  dropState?: (player: Player, recordId: string, claim: { condition?: number; charge?: number; soul?: string }, fromInventory: boolean, count: number)
    => { condition?: number; charge?: number; soul?: string };
  /** OT3-206: the cell's ACTIVE phase overlays (phase key -> refs it turns on/off against the
   *  base). Unset, or nothing active: the peer gets exactly today's body. Server phases (step
   *  18) wire it; the peer then holds every phase side by side, refs tagged (phase/peertags.ts). */
  phaseOverlays?: (cellKey: string) => Record<string, PhaseOverlay> | undefined;
  /** OT3-207: this character's phase key for a cell, when the cell has active overlays. The
   *  peer tags the avatar with it, so the body only collides with that phase's refs. Unset
   *  or undefined: the avatar stays untagged and collides with everything, as today. */
  /** `anyIn` false (finding 1022): the peer holds this cell in the base phase only, so there is no key for anybody and
   *  whose world a viewer sees need not be found out (it is asked for every receiver of every NPC frame). */
  playerPhaseKey?: ((charId: string, cellKey: string) => string | undefined) & { anyIn?: (cellKey: string) => boolean };
  // Is this player (one of) those talking to an NPC (quests.ts)? Wired by server.ts; the
  // actor facts a non-holder may state hang off it (see actorEvent, ActorDisposition).
  talkingTo?: (refKey: string, playerId: number) => boolean;
  talkedBeforeDrop?: (refKey: string, player: Player, what?: string) => boolean; // OT3-278 outbox (quests.takeDroppedTalk)
  /** OT3-1063 finding 222: a service window's traffic keeps the talker's conversation (quests.touchTalk). */
  touchTalk?: (refKey: string, playerId: number) => void;
  /** Finding 055: the actors a dialogue result of `speaker` may set on `target` (content table
   *  dialogueFights). Unset = none: every dialogue combat order is refused, as before. */
  dialogueFightActors?: (speaker: string, target: string) => string[];
  /** Finding 1375: the actors a dialogue result of `speaker` has cast `spell` at the player
   *  (content-table.json dialogueCasts). Unset = none: every dialogue cast order is refused. */
  dialogueCastActors?: (speaker: string, spell: string) => string[];
  /** Finding 1379: the quests of `speaker`'s lines that set `actor` on the player and cannot be said again (questAttacks). */
  questAttackQuests?: (speaker: string, actor: string) => string[];
  /** Finding 056: the actors a dialogue-started script may calm (content table dialogueCalms).
   *  Unset = none: such an order is refused without a class table, as before. */
  dialogueCalmActors?: (script: string, what: 'stopcombat' | 'fight', fight?: number) => string[];
  /** Finding 620: keep a calm on an actor of a cell the talker is not in, on the character's record. */
  farCalm?: (charId: string, recordId: string, fight: number) => void;
  /** Finding 1444: a character's own calm on a quest actor that attacks everybody on sight (server.ts: kept on the record
   *  as farCalm's, the holders told at once). `fight` undefined: it is over. Returns whom it covers: them and their party. */
  ownCalm?: (p: Player, recordId: string, fight: number | undefined) => Player[];
  /** Finding 1444: does this client-run script ask the player's journal (scriptJournalRead)? */
  orderScriptJournal?: (script: string) => boolean;
  /** Finding 1444: the records a local script is attached to (script-classes.json attachedTo). */
  scriptCarriers?: (script: string) => string[];
  /** Finding 1453 (server.ts, party phase): the friends who share this character's story right now. */
  partySharers?: (charId: string) => string[];
  // OT3-155: a conversation's disposition is the talker's own (quests.ts notePersonalDisposition).
  personalDisposition?: (player: Player, ref: ObjRef, cellKey: string, disposition: number, mod?: number, mercantile?: number) => void;
  /** Finding 564: the holder spoke of this NPC's disposition: it is told how the NPC feels about the
   *  characters near him (quests.tellHolderOfNpc). */
  holderSeesNpc?: (holder: Player, ref: ObjRef, cellKey: string) => void;
  /** OT3-446: when the talker's live conversation began and their modifier then (quests.ts). */
  conversationStart?: (refKey: string, playerId: number) => { since: number; m?: number } | undefined;
  /** OT3-278: refKey -> the shared base disposition the cell's holder last broadcast. */
  private readonly sharedDisp = new Map<string, number>();
  sharedDispositionOf(refKey: string): number | undefined { return this.sharedDisp.get(refKey); }
  /** OT3-278 (dialogue F6): is this actor busy for a talk by `player`? Read by quests.ts before it
   *  parks the actor for a talk.
   *  - 'combat': it is fighting `player` (vanilla Npc::activate: no talk with the one it is in
   *    combat with, "#{sActorInCombat}");
   *  - 'fighting': it is fighting ANOTHER player. OT3-790: talked to as vanilla allows (an NPC in
   *    combat with someone else still talks to you), but WALKING, never parked, so a third party's
   *    greeting cannot freeze a fight. It used to refuse with busy_combat: in s728 Arrille joined
   *    an assassin's fight against A and B could not greet him for as long as A was in the world;
   *  - 'follow': it follows or escorts another character (talked to walking, as before);
   *  - 'chase' (finding 1863): a guard on the way to arrest another player. Parked for a talker, he stood still: whoever
   *    greeted him, a friend of the thief's or by chance, held up the arrest for as long as they talked. */
  npcBusyFor(refKey: string, player: Player, copy?: { cellKey: string; vphase: string }): 'combat' | 'fighting' | 'follow' | 'chase' | undefined {
    if (copy) { // finding 904: a private fight's or an escort's copy has its own foe and its own leader
      const v = this.variants.get(copy.cellKey, refKey, copy.vphase);
      if (v?.state !== 'live') return undefined;
      if (v.also?.includes(player.id)) return 'combat'; // finding 1435
      if (v.foe !== undefined && this.roster.get(v.foe)?.inWorld) return v.foe === player.id ? 'combat' : 'fighting';
      return v.follow !== undefined && v.follow !== player.id && this.roster.get(v.follow)?.inWorld ? 'follow' : undefined;
    }
    if (this.alsoFights.get(refKey)?.includes(player.id)) return 'combat'; // finding 1435
    const foe = this.combatOf.get(refKey);
    if (foe !== undefined && this.roster.get(foe)?.inWorld) return foe === player.id ? 'combat' : 'fighting';
    const f = this.followedBy.get(refKey);
    if (f && f.charId !== player.charId) return 'follow';
    const hunted = this.roster.get(this.chaseOf.get(refKey) ?? -1);
    if (hunted?.inWorld && hunted.id !== player.id && (hunted.bounty ?? 0) > 0 && cellsVisible(hunted.cellKey, player.cellKey)) return 'chase';
    return undefined;
  }
  /** OT3-278 (dialogue F7): refKey -> the Fight/Flee/Alarm the holder last broadcast. */
  private readonly sharedAi = new Map<string, Record<string, number>>();
  /** OT3-795: "refKey|playerId" -> when that talker's dialogue raised the NPC's Fight to hostile. */
  private readonly talkerFightRaise = new Map<string, number>();
  /** Finding 2140: "actor|player" of the fights that wait for the next simulator -> still wanted (their script or a line may end it). */
  private readonly fightsAwaited = new Map<string, boolean>();
  static FIGHT_AWAIT_MS = 1_000;
  /** [sharing] talkerAiRaise: 'private' (default) keeps a talker's RAISE of Fight or Alarm off
   *  the shared NPC (the taunt reaches the holder as a combat claim naming the talker only);
   *  'shared' relays it to everyone, as before OT3-278. Set by server.ts. */
  talkerAiRaise: 'private' | 'shared' = 'private';
  // The cells simPeerPass has the peer holding right now (anchors and the ring around each
  // player). Set by server.ts; absent (tests, no peer) = none.
  peerHolds?: (cellKey: string) => boolean;
  /** OT3-501: with several sim peers (regions or cluster slots), may THIS peer hold the cell: is
   *  it the peer of the region that owns it? Absent = any peer may (one peer, the whole world). */
  peerMayHold?: (peer: Player, cellKey: string) => boolean;
  /** OT3-501: the holder's ActorSnapshot of a cell was stored (a cluster handover waits on it). */
  onActorSnapshot?: (p: Player, cellKey: string) => void;
  /** OT3-199/200: an actor of `recordId` died in `cellKey`. `killerId` when a player was
   *  named; `witnesses` are the humans credited with it (the killer and everyone who saw it). */
  onKill?: (kill: { recordId: string; cellKey: string; killerId?: number; witnesses: number[]; refKey?: string; foe?: number; hitters?: number[]; holders?: number[];
    /** Finding 2696: a copy's own fight as it fell: with a player, with anybody (`foe` is the shared one's for a copy that walks). */
    fights?: { player?: number; on: boolean } }) => void;
  /** OT3-292: the same death and its witnesses, with the actor's address and who fought it, for
   *  OnDeath delivery (server.ts narrows the witnesses to the killer and the party sharing it).
   *  Called BEFORE onKill: onKill forgets the actor's recent fights (killeffects noteKill). `took` (finding 1006): who has
   *  just taken this death as a fact of their own, so it is theirs, whatever the world they look at says by now. */
  onDeathCredit?: (cellKey: string, ref: Record<string, JsLike>, witnesses: number[],
    kill: { recordId: string; cellKey: string; killerId?: number; refKey?: string; foe?: number; hitters?: number[]; took?: ReadonlySet<number>; holders?: number[] }) => void;
  /** OT3-672: [sharing] killEffectCheck = "enforce" only: the player ids among `viewers` that are
   *  bystanders of this death (killeffects.deathOwners). Their ActorDeath carries `mute`, so their
   *  engine's OnDeath reads 0 and the dead actor's script runs its consequences on the owners'
   *  engines only. Undefined (unset, observe, off) = nobody is muted. */
  deathBystanders?: (kill: { recordId: string; cellKey: string; killerId?: number; refKey?: string; foe?: number; hitters?: number[] },
    viewers: Player[]) => Set<number> | undefined;
  /** Finding 1552, script classes off: asked before a death is sent. Whoever it belongs to is freed from OT3-718's hold;
   *  returned are the viewers for whom the dead one's own script must not read it, in every killEffectCheck mode. */
  deathPages?: (kill: { recordId: string; cellKey: string; killerId?: number; refKey?: string; foe?: number; hitters?: number[]; took?: ReadonlySet<number> },
    viewers: Player[]) => Set<number> | undefined;
  /** OT3-812: the player ids among `viewers` that own this death (killeffects.deathOwners: a
   *  fighter, a party member sharing it, or everyone when no human fought it), in every
   *  killEffectCheck mode. A storied death's `dead` fact and quest loot go to these only. */
  killOwnerIds?: (kill: { recordId: string; cellKey: string; killerId?: number; refKey?: string; foe?: number; hitters?: number[] },
    viewers: Player[]) => Set<number>;
  /** OT3-270: a unique content actor died in the shared world; `witnesses` = the credited humans. */
  onSharedUniqueDeath?: (cellKey: string, refKey: string, witnesses: number[], recordId?: string, respawns?: boolean) => string[] | void;
  /** Finding 1470: does a quest this character is on still need `recordId` dead, by a kill they have not made (server.ts)? */
  stillToKill?: (charId: string, recordId: string) => boolean;
  /** Finding 1605: or has it a word to say in one, right now? */
  stillToHear?: (charId: string, recordId: string) => boolean;
  /** Finding 2263: no player is known to have fought this death (killeffects.ts unfought). */
  unfought?: (kill: { recordId: string; cellKey: string; killerId?: number; refKey?: string; foe?: number; hitters?: number[] }) => boolean;
  /** Finding 2450: the friends of these characters, whose kill it is, who are here and to whom it does not count (finding 1180). */
  stoodBy?: (by: readonly string[], cellKey: string) => string[];
  /** Finding 1802: is `p` the friend this room is lent to, so that everybody there sees their world (partyphase.ts lentTo)? */
  ownRoom?: (p: Player) => boolean;
  /** ... and it rises for `wanters`: for the others who see it (but not who is in a party with one of them) it stays dead
   *  until they have left. Returns the characters who keep it dead. */
  lendDeath?: (cellKey: string, refKey: string, others: Player[], wanters: Player[], waits: readonly Player[]) => string[]; // `waits` (2450): he comes back to them after two hours, there or not
  /** OT3-278: a character took a quest item from a container or corpse (it never depletes). */
  onQuestItemTaken?: (p: Player, cellKey: string, refKey: string, itemId: string) => void;
  /** OT3-386: has this character already taken this quest item from this ref (questloot.ts ledger)? */
  questItemTakenBefore?: (p: Pick<Player, 'charId'>, cellKey: string, refKey: string, itemId: string) => boolean;
  /** OT3-270: does this unique actor matter to a story (phase-relevant ref or story actor)? Unset = no. */
  storyRelevant?: (cellKey: string, refKey: string, recordId: string | undefined) => boolean;
  /** OT3-272: a ref's lock in the content files (content-table.ts phaseLock, phase-locks.json).
   *  Unset/undefined = unknown: only a lock FACT is enforced on it, as before. */
  contentLock?: (cellKey: string, refKey: string) => ContentLock | undefined;
  /** Finding 1185: the lock a quest's ref has in the content files as a screen shows it: a level, null = it is
   *  not locked. undefined = not known (no table, or a ref no quest touches). */
  contentLockLevel?: (cellKey: string, refKey: string) => number | null | undefined;
  /** OT3-314: a content ref's record id where the server knows it (phase-refs.json: the refs a
   *  quest touches). Unset/undefined = unknown. */
  contentRefId?: (cellKey: string, refKey: string) => string | undefined;
  /** OT3-974: the record id and soul of a content ref the content files fill with a soul
   *  (ContentTable.refSoul); undefined = none, or no table. */
  contentRefSoul?: (refKey: string) => { id: string; soul: string } | undefined;
  /** Finding 2511: the record id and number of a dear loose thing of the content (ContentTable.dearRef). */
  contentDearRef?: (refKey: string) => { id: string; n: number } | undefined;
  /** Findings 2411, 2412: the loose things whose script does not always hand a click on (ContentTable.keptClick), by placed ref
   *  and, for one somebody dropped, by record. A take the script cannot have allowed is not written down. Unset = none. */
  keptClick?: (refKey: string) => KeptClick | undefined;
  keptClickOf?: (recordId: string) => KeptClick | undefined;
  /** The stage this character's own journal has reached (0 = not begun); the quest in lower case. */
  stageAt?: (charId: string, quest: string) => number;
  /** ...and what was written down as taken before that was known, and never was, is there again: for everybody where nobody can take
   *  it; the puzzle box for `player`, whose journal lacks the stage that its script writes with every real take. */
  private returnKept(player: Player, doc: CellDoc, cellKey: string): void {
    if (player.system || !doc.taken || !this.keptClick) return;
    let back = 0;
    for (const [k, who] of Object.entries(doc.taken)) {
      const rule = this.keptClick(k);
      if (!rule || rule.asks) continue;
      let left: string[] = [];
      if (rule.from) {
        if (!who.includes(player.charId) || (this.stageAt?.(player.charId, rule.from.quest) ?? rule.from.took) >= rule.from.took) continue;
        if (player.openTakes?.some((t) => t.ref === k)) continue; // taken this moment
        left = who.filter((c) => c !== player.charId);
      }
      if (left.length) doc.taken[k] = left; else delete doc.taken[k];
      back++;
    }
    if (back === 0) return;
    if (Object.keys(doc.taken).length === 0) delete doc.taken;
    this.cells.markDirty(cellKey);
    log('info', 'world.kept_clicks_returned', { cellKey, charId: player.charId, refs: back });
  }
  /** OT3-794: is this (lowercased) script one whose implicit Disable runs on a fresh journal
   *  (EffectTables.baseSelfDisablers)? Unset = none. */
  baseSelfDisable?: (script: string) => boolean;
  /** OT3-803: a phase copy's death became its witnesses' private fact (quests.greetOwners.forget). */
  onPhaseCopyDeath?: (cellKey: string, refKey: string) => void;
  /** Finding 770: a phase copy goes on under another key, or in another cell: whoever talks to it still does. */
  onVariantRenamed?: (fromCell: string, refKey: string, phase: string, toCell: string, toPhase: string) => void;
  /** OT3-815 (s716): a shared death row was forgotten (liveDeaths: its reset, a respawn): the actor
   *  stands again for everyone, so the fight that killed it is over (quests.fightOver). */
  onDeathForgotten?: (cellKey: string, refKey: string) => void;
  /** OT3-817 (s718): is `refKey` a ref some script of the cell Enables (ContentTable.enableTargets)?
   *  Unset = none. */
  scriptEnableTarget?: (cellKey: string, refKey: string) => boolean;
  /** Finding 630: is `refKey` a ref some script Resurrects (ContentTable.risesByScript)? Unset = none. */
  scriptRiseTarget?: (cellKey: string, refKey: string) => boolean;
  /** Finding 2264: does the actor's own script stand him up after a death in the SHARED world (ContentTable.risesForWords)? */
  risesForWords?: (cellKey: string, refKey: string) => boolean;
  /** OT3-1481: a viewer's `dead` fact on a ref some script of the cell Enables is sent as a corpse
   *  (phase/facts.ts applyViewerFacts), not a hide that script would undo. */
  private corpseIn(cellKey: string): ((refKey: string) => boolean) | undefined {
    const t = this.scriptEnableTarget;
    return t ? (refKey) => t(cellKey, refKey) : undefined;
  }
  /** Finding 1140: which `dead` refs of `p`'s world lie there as bodies when they load the cell: `corpseIn`'s,
   *  and whoever they killed in a private fight, where it fell, for as long as its loot is kept. */
  private corpseFor(p: Player, doc: CellDoc, cellKey: string): (refKey: string) => boolean | VariantPose {
    const kept = this.corpseIn(cellKey);
    const walked = this.followerPacks?.fallen(p, cellKey) ?? []; // finding 1142
    return (refKey) => {
      const body = this.bodyRow(p, doc, cellKey, refKey) ?? walked.find((b) => b.refKey === refKey);
      return body ? body.fell ?? true : kept?.(refKey) === true;
    };
  }
  /** Finding 1143: the NPCs a quest had brought here from another cell whom `p` killed: as long as their loot is kept
   *  (finding 1140), and while the world `p` stands in has them dead. */
  private farBodiesOf(p: Player, doc: CellDoc, cellKey: string): Parameters<typeof layBodies>[1] {
    if (p.system === true || !p.charId) return [];
    const viewer = this.viewerOf(p, cellKey);
    const laid = [...(viewer === undefined ? [] : this.viewerBodies?.(viewer, cellKey) ?? [])]; // finding 1490
    // Finding 1723: whoever was lured here and killed, and has stood up again for the others: the body is a killer's own now
    // (finding 1720). Without its home a page that was not here at the death does not have the actor to lay down.
    for (const [refKey, fc] of Object.entries(doc.forkCorpses ?? {})) {
      const home = fc.fell && this.contentActorCell?.(refKey);
      if (!home || home === cellKey || viewer === undefined || laid.some((b) => b.refKey === refKey) || !this.bodyRow(p, doc, cellKey, refKey)) continue;
      if (this.viewerFacts?.(viewer, cellKey)?.[refKey]?.t === 'dead') laid.push({ refKey, home, fell: { ...fc.fell! } });
    }
    // Finding 1471: and before that, in the two hours the death is everybody's: a page whose home cell hid them has them nowhere.
    for (const [refKey, d] of Object.entries(doc.actorDeaths ?? {})) {
      const home = d.by?.includes(p.charId) ? this.contentActorCell?.(refKey) : undefined, spot = this.deathSpots.get(`${cellKey}|${refKey}`)?.at[0];
      const fell = d.fell ?? (spot && { x: spot.x, y: spot.y, z: spot.z, rotZ: 0 });
      if (!home || home === cellKey || !fell || viewer === undefined || laid.some((b) => b.refKey === refKey)) continue;
      if ([cellKey, home].every((c) => this.viewerFacts?.(viewer, c)?.[refKey]?.t === 'dead')) laid.push({ refKey, home, fell: { x: fell.x, y: fell.y, z: fell.z, rotZ: fell.rotZ } });
    }
    if (!doc.farBodies) return laid;
    return [...laid, ...Object.entries(doc.farBodies).flatMap(([refKey, by]) => {
      const b = by[p.charId];
      if (!b || doc.containers[refKey] === undefined || Date.now() - b.at > this.bodyLies(doc.containers[refKey]!, p.charId)) return [];
      if (viewer === undefined || this.viewerFacts?.(viewer, b.from)?.[refKey]?.t !== 'dead') return [];
      if (this.viewerFacts?.(viewer, cellKey)?.[refKey]?.t === 'disabled') return []; // a script's Disable, filed where the body lies
      return [{ refKey, home: b.from, fell: { x: b.x, y: b.y, z: b.z, rotZ: b.rotZ } }];
    })];
  }
  private noteFarBody(cellKey: string, refKey: string, from: string, chars: string[], fell: VariantPose): void {
    this.enqueue(async () => {
      const doc = await this.cells.get(cellKey), all = (doc.farBodies ??= {}), at = Date.now();
      for (const [k, by] of Object.entries(all)) for (const [c, b] of Object.entries(by)) { // farBodiesOf judges the shorter time; finding 1845
        if (at - b.at > WorldState.KEPT_CORPSE_TTL_MS && !(doc.containers[k] && this.holdsOnly(doc.containers[k]!, c))) delete by[c];
      }
      for (const c of chars) (all[refKey] ??= {})[c] = { from, x: fell.x, y: fell.y, z: fell.z, rotZ: fell.rotZ, at };
      for (const [k, by] of Object.entries(all)) if (Object.keys(by).length === 0) delete all[k];
      this.cells.markDirty(cellKey);
    }, cellKey);
  }
  /** A frame of `cellKey` for `p` with the bodies from other cells laid in it (findings 1142, 1143). */
  private withBodies<T extends Record<string, unknown>>(p: Player, doc: CellDoc, cellKey: string, body: T): T {
    return this.notHereButThere(p, cellKey, layBodies(this.followerPacks?.withFallen(p, cellKey, body) ?? body, this.farBodiesOf(p, doc, cellKey)));
  }
  /** Finding 1723: the cell besides `cellKey` where `charId` holds `refKey` dead (the one it fell in). Unset = none. */
  diedAt?: (charId: string, cellKey: string, refKey: string) => string | undefined;
  /** Finding 1723: hidden at home because they killed it next door: the page has ONE object for it, and that one is the body
   *  (`elsewhere`, finding 1460: not switched off where it lies). */
  private notHereButThere<T extends Record<string, unknown>>(p: Player, cellKey: string, body: T): T {
    const viewer = p.system === true ? undefined : this.viewerOf(p, cellKey), facts = viewer === undefined ? undefined : this.viewerFacts?.(viewer, cellKey);
    if (!facts || !this.diedAt) return body;
    const there = (body['disabled'] as string[] | undefined ?? []).flatMap((r) => {
      const at = facts[r]?.t === 'dead' && this.contentActorCell?.(r) === cellKey ? this.diedAt!(viewer!, cellKey, r) : undefined;
      return at === undefined ? [] : [[r, at] as const];
    });
    return there.length === 0 ? body : { ...body, elsewhere: { ...Object.fromEntries(there), ...(body['elsewhere'] as Record<string, string> | undefined) } };
  }
  /** Finding 1140: a quest's script cleared this body away (Disable, SetDelete): it is not shown to them again. */
  clearBody(charIds: string[], cellKey: string, refKey: string): void {
    for (const c of charIds) this.followerPacks?.cleared(c, refKey); // finding 2932
    for (const at of new Set(this.roster.inWorld().flatMap((p) => (charIds.includes(p.charId) && p.cellKey ? [p.cellKey] : [])))) {
      const by = this.cells.getCached(at)?.farBodies?.[refKey]; // finding 1143: the ref's facts, and `cellKey`, are its home's
      for (const c of charIds) if (by?.[c]) { delete by[c]; this.cells.markDirty(at); }
    }
    for (const [k, ask] of this.forkCorpseAsks) if (k.startsWith(`${cellKey}|${refKey}|`)) (ask.cleared ??= []).push(...charIds); // finding 2364
    const doc = this.cells.getCached(cellKey);
    const row = doc?.forkCorpses?.[refKey];
    if (!row || !charIds.some((c) => row.chars.includes(c))) return;
    row.chars = row.chars.filter((c) => !charIds.includes(c));
    if (row.chars.length === 0) delete doc!.forkCorpses![refKey];
    this.cells.markDirty(cellKey);
    log('info', 'phase.fork_corpse_cleared', { cellKey, refKey, chars: charIds.length });
  }
  /** OT3-799: a captured script kill of a quest carrier: these characters hold its `dead` fact. */
  onCapturedDeath?: (charIds: string[], cellKey: string, refKey: string, recordId: string, hide: boolean) => void;

  /** OT3-799: pay a captured kill of a quest carrier to the in-world characters whose fact on the
   *  ref is `dead` (plus `causer`, whose fact the capture just wrote). Called at the capture of the
   *  script kill itself (the live game: the peer only hides a ref a `dead` fact covers, so it never
   *  reports that death) and on a peer death report of it; the questLoot ledger pays once. */
  private payCapturedDeath(cellKey: string, refKey: string, recordId: string, via: 'kill' | 'death', causer?: string): void {
    if (!this.onCapturedDeath || (this.questItemsCarriedBy?.(recordId.toLowerCase()) ?? []).length === 0) return;
    const chars = new Set<string>();
    for (const p of this.roster.inWorld()) {
      if (p.system === true || p.bot === true || !p.charId) continue;
      // Finding 1006: THEIR OWN fact, not that of the world they are shown. Finding 2553: a party follower stands in the leader's, where he
      // is dead; in their own he lives, with the thing still on him, and gives it to them there: paid for the leader's kill, they had two.
      if (p.charId === causer || this.viewerFacts?.(p.charId, cellKey)?.[refKey]?.t === 'dead') chars.add(p.charId);
    }
    if (chars.size === 0) return;
    log('info', 'quest.captured_death_loot', { cellKey, refKey, recordId: recordId.toLowerCase(), chars: chars.size, via });
    // OT3-807: paid at the script kill's capture, the body is NOT hidden: the kill is the start of its
    // scene (Dandras's deathbed greeting runs on the dying actor); the peer-death path still hides.
    this.onCapturedDeath([...chars], cellKey, refKey, recordId.toLowerCase(), via !== 'kill');
  }
  /** OT3-792 (s719): with script classes off, a script whose outcome is one character's (client-class,
   *  reads a story global): the [sharing] peerClientLocals mode for the peer's toggles it makes;
   *  undefined = not such a script. With classes on, every client-class script: 'drop' (finding 1587). */
  peerPlayerScoped?: (script: string) => 'drop' | 'observe' | undefined;
  /** Finding 1587: the invisible walls round the prison ship (CharGenDisable). They stand while a character is being made and
   *  go when that is over: every engine's own business. The sim peer's "gone" was filed as everybody's (live 2026-11-16 to
   *  -28, before OT3-792), and nothing would ever have put them back. */
  staleSharedToggle?: (refKey: string) => boolean;
  private readonly togglesChecked = new WeakSet<CellDoc>();
  private dropStaleToggles(doc: CellDoc, cellKey: string): void {
    if (!doc.enabled || !this.staleSharedToggle || this.togglesChecked.has(doc)) return;
    this.togglesChecked.add(doc);
    const away = this.movableAway?.(cellKey) ?? []; // finding 2761: everybody's since somebody's second visit
    const stale = Object.keys(doc.enabled).filter((k) => this.staleSharedToggle!(k) || away.includes(k));
    if (stale.length === 0) return;
    for (const k of stale) delete doc.enabled[k];
    this.cells.markDirty(cellKey);
    log('info', 'world.stale_toggles_dropped', { cellKey, refs: stale.length });
  }
  /** OT3-794 (s717): is this record hidden by such a Disable (EffectTables.baseSelfDisabled)? */
  baseSelfDisabledRecord?: (recordId: string) => boolean;

  /** OT3-794 (s717 on cd895b59): THE BASE OF A REF ITS OWN SCRIPT HIDES ON A FRESH JOURNAL IS
   *  DISABLED, whether or not the peer has reported that Disable yet. Before the peer's report filed
   *  the row, a character's enable (Gavas's result: almalexia->enable) was judged against the content
   *  default (standing), so it was no fact (their own engine's earlier Disable, then the enable,
   *  cleared each other), and the peer's later Disable, filed as the base row, hid Almalexia from
   *  A and B alike, 140 ms after B's enable. Read as disabled, the enable is their `enabled` fact,
   *  which the base row never overrides. Undefined = the content default, as before. */
  private baseOnOf(doc: Pick<CellDoc, 'enabled'>, cellKey: string, refKey: string): boolean | undefined {
    const row = doc.enabled?.[refKey];
    if (row !== undefined || !this.baseSelfDisabledRecord) return row;
    const rec = this.contentRefId?.(cellKey, refKey);
    return rec !== undefined && this.baseSelfDisabledRecord(rec.toLowerCase()) ? false : undefined;
  }
  /** Finding 2270: switched off in the world everybody shares (Tarvyn Faren before HH_EscortMerchant 10): whoever has no fact of their own about
   *  them does not see them. */
  hiddenInBase(cellKey: string, refKey: string): boolean { return this.baseOnOf(this.cells.getCached(cellKey) ?? {}, cellKey, refKey) === false; }
  /** OT3-278 (wire F3): where the content files put a ref (ContentTable.refPosition). */
  contentRefPos?: (cellKey: string, refKey: string) => { x: number; y: number; z: number } | undefined;
  /** OT3-574: is this ref a `stolen_goods` evidence chest (evidence-chests.json)? undefined = no
   *  table loaded, in which case no confiscation is filed. */
  evidenceChest?: (cellKey: string, refKey: string) => boolean | undefined;
  /** OT3-574: does (or did, a moment ago) this character's stolen registry name this item? */
  wasStolen?: (player: Player, itemId: string) => boolean;
  /** OT3-585: is this content ref an organic / respawning container (ContentTable.refOrganic)?
   *  undefined = the tables cannot say (no table, or one scanned before the flag was recorded). */
  contentOrganic?: (cellKey: string, refKey: string) => boolean | undefined;
  /** OT3-1063 finding 655: is this content ref a container at all (ContentTable.refContainer)?
   *  false = a door, an activator or an item; undefined = the tables cannot say. */
  contentContainer?: (cellKey: string, refKey: string) => boolean | undefined;
  /** OT3-1063 finding 656: does this world run a simulator (it holds, or is about to hold, every cell a
   *  player stands in but the two chargen rooms)? */
  simExpected: () => boolean = () => false;
  /** Finding 656: is a ref-positions table loaded, so that a ref it does not list is no container? */
  contentRefsKnown: () => boolean = () => false;
  /** OT3-1607 (finding 137): this character's own roll of a plant (organic-loot.json at their
   *  level); undefined = the tables do not know the ref, so the copy is the shared row's. `claim`:
   *  what their engine shows in it, which is their roll when the plant could give it (finding 451). */
  organicRoll?: (cellKey: string, refKey: string, player: Player, claim?: ContainerItems) => ContainerItems | undefined;
  /** OT3-1608 (finding 138): a merchant ref's restocking levelled entries (organic-loot.json restock);
   *  the first-seen units they spawned (seedLevStock); the 24h restock's re-roll at the opener's
   *  level (restockLevelled), returning the units added. Unset = levelled stock refills as fixed stock. */
  merchantLevEntries?: (cellKey: string, refKey: string) => [number, string][] | undefined;
  seedLevStock?: (origin: ContainerItems, entries: [number, string][]) => CellDoc['containers'][string]['levStock'];
  restockLevRoll?: (cont: CellDoc['containers'][string], player: Player) => number;
  /** OT3-278 (wire F3): 'observe' counts a reach miss on a content position and lets it through;
   *  'enforce' refuses one past REACH_FAR; 'off' = the old rule (known positions only). */
  reachCheck: 'observe' | 'enforce' | 'off' = 'observe';
  /** OT3-561: ScriptEffect orders (OT3-291) are honoured only with [sharing] scriptClasses on. */
  acceptScriptOrders = false;
  /** OT3-314: is this a record id the deployment's content defines? (content table `items`) */
  isKnownItem?: (recordId: string) => boolean;
  /** OT3-972: a record's true maximum condition (h) and charge (ch), from the content table: a
   *  stack holding none is fresh when a container op's named stack is matched. */
  itemMax?: (recordId: string) => ItemMax;
  /** OT3-199: a human unlocked a lock (lockpick, key or Open). */
  onUnlock?: (player: Player, cellKey: string) => void;
  // OT3-286: every accepted ScriptEffect (nothing stores them yet; tests and later tickets do).
  onScriptEffect?: (effect: ScriptEffect) => void;
  // OT3-283: every applied object event that a script may have caused, with its causer.
  onCausedObjectEvent?: (e: CausedObjectEvent) => void;
  /** OT3-198: whose copy of this cell a human sees, and whether they may only look. Undefined
   *  (or absent) = their own, as before. A stronghold guest sees the owner's and takes nothing. */
  viewAs?: (player: Player, cellKey: string) => { charId: string; readOnly: boolean } | undefined;
  /** OT3-1063 finding 330: is this cell a player's home (a stronghold interior), where a drop stays
   *  its dropper's and no litter cap deletes it? Absent = nowhere. */
  ownedHome?: (cellKey: string) => boolean;
  /** Finding 2363 (OT3-3346), [rules] homeThingsApart: what is laid down in such a home is seen only in the world it was laid down in. */
  homeThingsApart = false;
  /** Finding 2363: whose guest a player is there; undefined = nobody's, they are in their own world. Not the party's leader's: a factor
   *  who follows a friend keeps their shelves in their own house. */
  homeHost?: (player: Player, cellKey: string) => Player | undefined;
  private homesApart(cellKey: string): boolean { return this.homeThingsApart && this.ownedHome?.(cellKey) === true; }
  private homeView(p: Player, cellKey: string): HomeView {
    const own = { charId: p.charId, accountKey: p.accountKey }, host = this.homeHost?.(p, cellKey);
    return host ? { charId: host.charId, accountKey: host.accountKey, own } : own;
  }
  /** The room with the things `p` may see: `doc` itself when that is all of them, and everywhere outside a home. */
  private roomFor(p: Player, cellKey: string, doc: CellDoc): CellDoc {
    if (this.ownedHome?.(cellKey) !== true) return doc;
    return p.system !== true && this.homeThingsApart ? roomOf(doc, this.homeView(p, cellKey)) : crowdedRoom(doc, p.accountKey);
  }
  private seesAtHome(p: Player, doc: CellDoc, cellKey: string, refKey: string): boolean {
    return p.system === true || !this.homesApart(cellKey) || seenAtHome(doc, refKey, this.homeView(p, cellKey));
  }
  /** Finding 2363: the things of a home each connection has been shown, by room, and in whose world. A page adds what a room's state names and
   *  takes nothing away for what it leaves out: whoever was a guest and is not any more (the party parted, here or while they were
   *  out of the house) went on seeing the host's things among their own. */
  private readonly homeShown = new Map<number, Map<string, { world: string; nets: Set<number> }>>();
  /** On the cell's lane: `p`'s screen shows the things they may see there and no others. `told`: a state of the room has just named them. */
  private tidyHome(p: Player, cellKey: string, doc: CellDoc, told: boolean): void {
    if (p.system === true || !this.homesApart(cellKey)) return;
    const v = this.homeView(p, cellKey), rows = Object.values(this.roomFor(p, cellKey, doc).placed).filter(laidDown);
    let rooms = this.homeShown.get(p.id);
    if (!rooms) this.homeShown.set(p.id, rooms = new Map());
    const had = rooms.get(cellKey)?.nets, nets = new Set(rows.map((r) => r.netId));
    rooms.set(cellKey, { world: v.charId, nets });
    for (const net of had ?? []) if (!nets.has(net)) p.peer.sendEvent('ObjectDelete', { net, cellKey, byId: 0 });
    if (!told) for (const r of rows) if (!had?.has(r.netId)) p.peer.sendEvent('ObjectPlace', wireRow(r));
  }
  /** A party formed or parted, or somebody came or went: whoever stands in a home and is in another world there now. */
  homeWorlds(): void {
    if (!this.homeThingsApart) return;
    const here = this.roster.humansInWorld();
    for (const p of here) {
      const cellKey = p.cellKey, was = cellKey ? this.homeShown.get(p.id)?.get(cellKey) : undefined;
      if (!cellKey || !was || was.world === this.homeView(p, cellKey).charId) continue; // not told of the room yet: they will be, as it is then
      void this.inCellQueue(cellKey, async () => {
        const doc = await this.cells.get(cellKey);
        if (p.cellKey === cellKey) this.tidyHome(p, cellKey, doc, false);
      });
    }
    const on = new Set(here.map((p) => p.id));
    for (const id of this.homeShown.keys()) if (!on.has(id)) this.homeShown.delete(id);
  }
  /** What the limit of a room counts: in a home, the fuller of the world `p` is in there and their account's part of the room; for whoever
   *  walks in and the simulator, not the players' things. */
  private rowsIn(cellKey: string, doc: CellDoc, p?: Player): number {
    if (!this.homesApart(cellKey)) return Object.keys(doc.placed).length;
    return p && p.system !== true ? Math.max(roomCount(doc, this.homeView(p, cellKey)), accountCount(doc, p.accountKey)) : roomCount(doc, undefined);
  }
  /** OT3-503 slice 7 (core/hubcells.ts): a hub cell this layer serves as an overflow COPY of
   *  another layer's. Nothing there is written back, so a human's value move (take, put, purse,
   *  pickup, drop) is refused 'hub_copy'. Unset (the default) = no copies. */
  cellCopy?: (cellKey: string) => boolean;
  /** OT3-273: the party anchor's character while `player` follows them and can see the cell
   *  (phase/partyphase.ts partyWorldOf). Checked after viewAs: a stronghold view wins. */
  partyWorld?: (player: Player, cellKey: string) => string | undefined;
  /** OT3-266: one character's facts for one cell (PlayerDoc.facts). Unset/undefined = none. */
  viewerFacts?: (charId: string, cellKey: string) => CellFacts | undefined;
  /** OT3-271: the character's refs of other cells moved INTO this one (phase/relocate.ts
   *  MovedIndex). Unset/undefined = none. */
  viewerArrivals?: (charId: string, cellKey: string) => readonly ArrivalRow[] | undefined;
  /** Finding 1490: the bodies a quest's script laid INTO this cell from another one, for this character. */
  viewerBodies?: (charId: string, cellKey: string) => readonly FarBody[];
  /** OT3-271: the arrival row behind an active peer key's `arrived` ref in a cell (the pose its
   *  at-rest variant stands at). */
  arrivalFor?: (cellKey: string, phase: string, refKey: string) => ArrivalRow | undefined;
  /** Finding 3865: the characters the escort copy follows or walks beside (phase/escort.ts); none: no escort. */
  variantWalkers?: (cellKey: string, refKey: string, phase: string) => readonly string[];
  /** OT3-271: a variant walked into another cell (escort.ts). True = it keeps going there. */
  onVariantCellChange?: (from: Player, cellKey: string, refKey: string, phase: string, toCellKey: string,
    pose: { x: number; y: number; z: number; rotZ: number }) => boolean;
  /** Finding 2461: a fact written without a word to the screens: they have followed the body (server.ts changeFact, `quiet`). */
  fileQuietly?: (charId: string, cellKey: string, refKey: string, fact: Fact) => boolean;
  /** OT3-265: quest effects on phase-relevant refs become the causer's facts (phase/capture.ts).
   *  Unset (tests, no phase table) = every object event takes the shared path, as before. */
  phaseCapture?: PhaseCapture;
  /** OT3-272: writes (fact) or clears (undefined) one fact of one character (server.ts
   *  phaseFacts): a recovered quest gift, a hand unlock of a ref their quest locked. */
  writeFact?: (charId: string, cellKey: string, refKey: string, fact: Fact | undefined) => boolean;
  /** OT3-272: the double-report guard for script item ops (phase/inventory.ts). */
  readonly invEcho = new InvEcho(() => this.phaseCapture?.windowMs ?? 3000);
  /** OT3-814: how long a phase copy's death is shown before its `dead` fact hides the body from the
   *  characters who took it (their engine runs the body's OnDeath only while it stands enabled).
   *  OT3-818 (s723 on 991aa2e6): 8 s, not 2. The engine sets the died flag OnDeath reads only when the
   *  death ANIMATION ends (mwmechanics/actors.cpp Result_DeathAnimJustFinished -> notifyDied;
   *  statsextensions.cpp OpOnDeath reads hasDied), and a disabled ref never finishes it. Creature
   *  death animations run 2-4 s, longer on a loaded client, so the 2 s hide took each Skaal werewolf
   *  off A's screen first and skaalwereNScript never counted it (BM_SkaalAttack stuck at 10). The
   *  body's alive copy on the peer (stood up at once) is not streamed to them meanwhile: their
   *  `dead` fact already makes the ref absent from their phase. */
  static DEATH_SHOW_MS = 8000;
  static DRAWN_OFF_MS = 120_000; // finding 1472
  /** OT3-814: `${charId}|${cellKey}|${refKey}` -> Date.now() until which the `dead`-fact hide waits. */
  private readonly deathShown = new Map<string, number>();
  /** OT3-814: send `p` the events that hide `refKey` for `charId`'s new `dead` fact; held until the
   *  copy's death was on their screen for DEATH_SHOW_MS, and then only if the fact is still `dead`. */
  private sendDeadHide(p: Player, charId: string, cellKey: string, refKey: string, out: [string, JsLike][]): void {
    const k = `${charId}|${cellKey}|${refKey}`;
    // Finding 1483: a body kept for them (its loot, or a script that would only show it again: 071) lies there on their next
    // visit, so it is not taken from under their eyes either.
    const seen = this.deathShown.has(k);
    const lies = (): boolean => seen && this.viewerOf(p, cellKey) === charId && this.corpseFor(p, this.cells.getCached(cellKey) ?? emptyCellDoc(), cellKey)(refKey) !== false;
    const send = (): void => { if (!lies()) for (const [name, body] of out) this.sendDelta(p, this.cells.getCached(cellKey) ?? emptyCellDoc(), cellKey, refKey, name, body); };
    const until = this.deathShown.get(k);
    const wait = until === undefined ? 0 : until - Date.now();
    if (wait <= 0) {
      if (until !== undefined) this.deathShown.delete(k);
      send();
      return;
    }
    const tk = `${k}|${p.id}`;
    clearTimeout(this.hideTimers.get(tk));
    const timer = guardedTimeout('late_hide', () => {
      this.hideTimers.delete(tk);
      if (!p.inWorld || this.viewerFacts?.(charId, cellKey)?.[refKey]?.t !== 'dead') return;
      send();
    }, wait);
    timer.unref?.();
    this.hideTimers.set(tk, timer);
  }
  /** Finding 1430: is `refKey` still dead for this character: their own fact, or (a script's spawn has none) the shared row?
   *  undefined: it is in a fight of theirs, also when their copy has fallen and somebody else fights on (finding 771): not settled. */
  deadFor(charId: string, cellKey: string, refKey: string): boolean | undefined {
    const t = this.viewerFacts?.(charId, cellKey)?.[refKey]?.t;
    if (t === 'dead') return true;
    if (t === 'forked') return undefined;
    return !refKey.startsWith('c:') && this.cells.getCached(cellKey)?.actorDeaths?.[refKey] !== undefined;
  }
  /** Finding 1481: does `p` stand in somebody else's world here (a party's leader's), in which `refKey` is alive? */
  livesInTheirWorld(p: Player, cellKey: string, refKey: string): boolean {
    const viewer = this.viewerOf(p, cellKey);
    return viewer !== undefined && viewer !== p.charId && this.deadFor(viewer, cellKey, refKey) === false
      && this.cells.getCached(cellKey)?.actorDeaths?.[refKey] === undefined
      && this.variants.get(cellKey, refKey, this.avatarPhaseKey(p, cellKey) ?? BASE_PHASE)?.state !== 'dead';
  }
  /** Finding 1430 (deathscene.ts): `p`'s own kill dies once more on their page, so that its script reads the death. The body is
   *  shown and stood up, dies unmuted, and is hidden again after DEATH_SHOW_MS unless it lies there for them anyway.
   *  false: they see somebody else's world here (a party's leader's), and there it is not dead. */
  replayDeath(p: Player, cellKey: string, refKey: string): boolean {
    const ref = parseRefKey(refKey), viewer = this.viewerOf(p, cellKey);
    if (!ref || p.system === true || viewer === undefined || (viewer !== p.charId && this.deadFor(viewer, cellKey, refKey) !== true)) return false;
    const doc = this.cells.getCached(cellKey) ?? emptyCellDoc();
    const lies = !refKey.startsWith('c:') || this.corpseFor(p, doc, cellKey)(refKey) !== false;
    const at = { ...objRefToJs(ref), cellKey };
    p.peer.sendEvent('ObjectEnabled', { ...at, byId: 0, enabled: true, revive: true });
    p.peer.sendEvent('ActorDeath', { ...at, epoch: this.authority.currentEpoch(cellKey) ?? 0, deathNo: doc.actorDeaths?.[refKey]?.deathNo ?? 1 });
    if (!lies) {
      this.deathShown.set(`${p.charId}|${cellKey}|${refKey}`, Date.now() + WorldState.DEATH_SHOW_MS);
      this.sendDeadHide(p, p.charId, cellKey, refKey, [['ObjectEnabled', { ...at, byId: 0, enabled: false }]]);
    }
    return true;
  }
  /** `${charId}|${cellKey}|${refKey}|${session}` -> the hide still waiting for that death. */
  private readonly hideTimers = new Map<string, NodeJS.Timeout>();
  /** Finding 630: a script stood `refKey` up again: the hides of the death it rose from are off.
   *  Kept, one fired on the body of its NEXT death, before that death's OnDeath could run. */
  private dropDeadHides(cellKey: string, refKey: string): void {
    const at = `|${cellKey}|${refKey}`;
    // Another character's own death of it keeps its hide: their `dead` fact still stands.
    const risen = (k: string): boolean => this.viewerFacts?.(k.slice(0, k.indexOf(at)), cellKey)?.[refKey]?.t !== 'dead';
    for (const [k, t] of this.hideTimers) if (k.includes(`${at}|`) && risen(k)) { clearTimeout(t); this.hideTimers.delete(k); }
    for (const k of this.deathShown.keys()) if (k.endsWith(at) && risen(k)) this.deathShown.delete(k);
  }

  /** OT3-265: run one object event or ScriptEffect through the capture. 'world' = go on as before. */
  private captured(player: Player, body: LTable, ev: Omit<CaptureEvent, 'fromId' | 'system' | 'causerCharId'>,
    applyWorld?: () => void): boolean {
    if (!this.phaseCapture) return false;
    const { causerCharId } = causerOf(player, body, this.roster);
    // OT3-271: an effect on a ref that, for this viewer, stands here although it belongs to
    // another cell (a relocated NPC) is about the ref of its HOME cell, where its fact lives.
    const home = this.effectHome(player, causerCharId, ev.cellKey, ev.refKey);
    if (home !== ev.cellKey) ev = { ...ev, cellKey: home };
    const v = this.phaseCapture.capture({ ...ev, fromId: player.id, system: player.system === true,
      ...(causerCharId !== undefined ? { causerCharId } : {}) }, applyWorld);
    return v !== 'world';
  }

  /** Finding 651: a human's enable/disable of a content ref no quest lists, written as their own fact.
   *  False = no quest tables (or a character-less account): the caller's shared path. */
  private ownToggle(player: Player, body: LTable, cellKey: string, refKey: string, on: boolean, baseOn: boolean | undefined): boolean {
    if (!this.phaseCapture || !player.charId) return false;
    const { causerCharId } = causerOf(player, body, this.roster);
    const script = body.get('script');
    return this.phaseCapture.captureOwn({ kind: on ? 'enable' : 'disable', origin: 'object', cellKey, refKey, args: {}, fromId: player.id, system: false,
      ...(baseOn !== undefined ? { baseOn } : {}), ...(causerCharId !== undefined ? { causerCharId } : {}),
      ...(typeof script === 'string' ? { script } : {}) }) !== 'world';
  }

  /** OT3-676: THE SERVER'S OWN ENABLE, DERIVED FROM A JOURNAL STAGE (phase/stageenable.ts).
   *  The stage `player`'s character holds lists an enable of this ref (the tables: the result
   *  script that writes the stage enables it in the same block), and the client's own report of
   *  it may never come: World::enable records a change only, and an engine that did not run
   *  Startup this session (every returning character) holds the ref enabled already. Run through
   *  the capture exactly as that client's ObjectEnabled would be (same base row, same rank and
   *  party rules), so a report that does arrive is the same fact again. */
  stageEnable(player: Player, cellKey: string, refKey: string, stage: string): void {
    if (this.wakesByItself?.(refKey) === true) return; // finding 1410: its own script has to show it
    if (!this.phaseCapture || player.system === true || !player.charId) return;
    const charId = player.charId;
    this.enqueue(async () => {
      if (!this.phaseCapture?.relevant(cellKey, refKey)) return;
      const cur = this.viewerFacts?.(charId, cellKey)?.[refKey];
      if (layer(cur, 'enabled') && cur?.t !== 'disabled') return; // the client's report came first
      // No doc = nobody ever changed the cell (cells.get would create one): the ref is at the content default, or
      // hidden by its own script (finding 1647: Constans Atrius, for whoever took his stage while his room was empty).
      const baseOn = this.baseOnOf(this.cells.has(cellKey) ? await this.cells.get(cellKey) : {}, cellKey, refKey); // OT3-794
      // Only where it changes what this character sees: a base that holds the ref disabled
      // (Startup), or their own `disabled` fact. A ref that stands anyway gets no fact.
      if (baseOn !== false && cur?.t !== 'disabled') return;
      this.phaseCapture.capture({ kind: 'enable', origin: 'object', cellKey, refKey, args: {}, baseOn,
        causerCharId: charId, fromId: player.id, system: false, derived: true, script: `stage:${stage}` });
    }, cellKey);
  }

  /** Finding 1414: ...and what the same lines hide in its place (the old door of Rigmor's hut, where the door of the house the
   *  player was given stands now). The script does both only if it finds its own object hidden. */
  stageHide(player: Player, cellKey: string, refKey: string, stage: string): void {
    if (!this.phaseCapture || player.system === true || !player.charId) return;
    const charId = player.charId;
    this.enqueue(async () => {
      if (!this.phaseCapture?.relevant(cellKey, refKey) || this.viewerFacts?.(charId, cellKey)?.[refKey] !== undefined) return;
      this.phaseCapture.capture({ kind: 'disable', origin: 'object', cellKey, refKey, args: {},
        causerCharId: charId, fromId: player.id, system: false, derived: true, script: `stage:${stage}` });
    }, cellKey);
  }

  /** Finding 2469: ...and who fell in the fight that this stage ends, while they were not looking: dead, and nothing lies there for them. */
  stageOver(player: Player, r: { cellKey: string; refKey: string; stage: string }): void {
    if (!this.phaseCapture || player.system === true || !player.charId) return;
    const charId = player.charId, { cellKey, refKey, stage } = r;
    this.enqueue(async () => {
      const f = this.viewerFacts?.(charId, cellKey)?.[refKey];
      if (f?.t === 'dead' || layer(f, 'forked') || !this.phaseCapture?.relevant(cellKey, refKey)) return;
      if (this.writeFact?.(charId, cellKey, refKey, { t: 'dead' })) log('info', 'phase.stage_over', { charId, cellKey, refKey, stage });
    }, cellKey);
  }

  /** Finding 1556: ...and whom the line that wrote the stage placed elsewhere or took away. `missed`: only where they have no fact yet. */
  stageAct(player: Player, r: StageActRef, missed: boolean): void {
    if (!this.phaseCapture || player.system === true || !player.charId) return;
    const charId = player.charId, { cellKey, refKey } = r;
    this.enqueue(async () => {
      if (!this.phaseCapture?.relevant(cellKey, refKey) || (missed && this.viewerFacts?.(charId, cellKey)?.[refKey] !== undefined)) return;
      const baseOn = this.cells.has(cellKey) ? this.baseOnOf(await this.cells.get(cellKey), cellKey, refKey) : undefined;
      this.phaseCapture.capture({ kind: r.op, origin: r.op === 'disable' ? 'object' : 'effect', cellKey, refKey, args: r.to ?? {}, ...(baseOn !== undefined ? { baseOn } : {}),
        causerCharId: charId, fromId: 0, system: false, derived: true, script: `stage:${r.stage}` });
      log('info', 'phase.stage_act', { charId, cellKey, refKey, stage: r.stage, op: r.op, missed });
    }, cellKey);
  }

  /** Finding 1920: AT THE JOIN, THE NPCS A QUEST PLACED WITHIN THEIR OWN CELL BEFORE THE RELEASE OF 2026-12-25. The build of 16 November
   *  stored the place without `here` (finding 763), and without it the NPC stands on its first spot. The same rule as for a placing that
   *  happens now; one the world hides, and this character's quest has not brought in, stays as it is. */
  placedBefore(player: Player, facts: Record<string, Record<string, Fact>> | undefined): void {
    const charId = player.charId;
    if (player.system === true || !charId) return;
    const old = (home: string, f: Fact | undefined): f is Extract<Fact, { t: 'moved' }> => f?.t === 'moved' && f.cell === home && f.id === undefined && f.here !== true;
    for (const [cellKey, refs] of Object.entries(facts ?? {})) for (const refKey of Object.keys(refs)) {
      if (!old(cellKey, refs[refKey]) || this.contentActorCell?.(refKey)?.toLowerCase() !== cellKey.toLowerCase()) continue;
      this.enqueue(async () => {
        const baseOn = this.baseOnOf(this.cells.has(cellKey) ? await this.cells.get(cellKey) : {}, cellKey, refKey);
        const f = this.viewerFacts?.(charId, cellKey)?.[refKey];
        if (!old(cellKey, f) || (baseOn === false && !layer(f, 'enabled')) || !this.placedApart(player, cellKey, refKey)) return;
        if (this.writeFact?.(charId, cellKey, refKey, { ...f, here: true })) log('info', 'phase.placed_before', { charId, cellKey, refKey });
      }, cellKey);
    }
  }

  /** OT3-266: whose world a human sees in this cell (a stronghold guest: the host's; OT3-273 a
   *  party follower: the anchor's). The same order as partyphase.ts worldOf. */
  private viewerOf(p: Player, cellKey: string): string | undefined {
    return p.system ? undefined : (this.viewAs?.(p, cellKey)?.charId ?? this.partyWorld?.(p, cellKey) ?? p.charId);
  }
  /** OT3-1619 (finding 150): WHOSE PER-CHARACTER ROWS a human sees in a cell: the refs taken,
   *  the locks opened by hand, the traps disarmed, the container copies. Their own, also while
   *  they follow a party anchor (the anchor's FACTS are the world they see, viewerOf, but every
   *  take, open and lock check reads the player's own rows); a stronghold guest's are the host's
   *  (read-only, as ContainerOpen shows the host's chest). Before, the cell body used viewerOf:
   *  a follower saw the anchor's picked locks open (their open was then refused as locked) and
   *  their own picked locks shut, and their own taken refs back. */
  private rowsCharOf(p: Player, cellKey: string): string | undefined {
    return p.system ? undefined : (this.viewAs?.(p, cellKey)?.charId ?? p.charId);
  }
  /** OT3-1619: the lock row and lock fact a human's opens, takes and swings are judged by. A lock
   *  their own rows opened by hand beats the lock fact of ANOTHER character's world they see
   *  (a follower who picks a door the anchor's quest locked: it is open for the one who picked
   *  it). In their own world their pick already cleared their fact (lock), and a later quest
   *  relock of theirs wins, as before. */
  private lockView(p: Player, doc: CellDoc, cellKey: string, refKey: string): { docLock: number | null | undefined; fact: Fact | undefined } {
    if (p.system) return { docLock: doc.locks[refKey], fact: undefined };
    const rows = this.rowsCharOf(p, cellKey);
    const fact = this.factsFor(p, cellKey)?.[refKey];
    if (rows !== this.viewerOf(p, cellKey) && this.opened(doc, cellKey, refKey, rows)) return { docLock: null, fact: withLock(fact, undefined) };
    return { docLock: docLockFor(doc, refKey, rows), fact };
  }
  /** Did `rows` open it, by hand or (finding 1567) by a script of their own story: the room they paid for? Beside a leader who
   *  never rented it the door was locked again before them, and the gold was gone. Their day over, the script's lock ends it. */
  private opened(doc: CellDoc, cellKey: string, refKey: string, rows: string | undefined): boolean {
    return rows !== undefined && (doc.unlocked?.[refKey]?.includes(rows) === true || layer(this.viewerFacts?.(rows, cellKey)?.[refKey], 'lock')?.level === 0);
  }
  /** The locks `p` opened themself and sees open in another character's world as well; none in their own (its facts say it). */
  private ownOpened(p: Player, doc: CellDoc, cellKey: string): string[] {
    const rows = this.rowsCharOf(p, cellKey);
    if (rows === undefined || rows === this.viewerOf(p, cellKey)) return [];
    return [...new Set([...unlockedBy(doc, rows), ...Object.keys(this.viewerFacts?.(rows, cellKey) ?? {})])].filter((r) => this.opened(doc, cellKey, r, rows));
  }
  /** OT3-271: `refKey`'s home cell when, in the world `p` sees, it stands in `cellKey` although it
   *  belongs to another cell; undefined otherwise (the usual case, one lookup). */
  refHome(p: Player, cellKey: string, refKey: string): string | undefined {
    if (!this.viewerArrivals) return undefined;
    const c = this.viewerOf(p, cellKey);
    return c === undefined ? undefined : this.viewerArrivals(c, cellKey)?.find((r) => r.refKey === refKey)?.from;
  }
  /** The cell a quest effect on `refKey`, reported from `cellKey`, is filed under: its home when it
   *  stands here for the reporter, or (the peer's report of a copy it runs) for the causer. */
  private effectHome(player: Player, causerCharId: string | undefined, cellKey: string, refKey: string, movedTo?: string): string {
    if (player.system !== true) return this.refHome(player, cellKey, refKey) ?? this.lyingBody(player, cellKey, refKey)?.home ?? this.movedOnFrom(cellKey, refKey, movedTo) ?? cellKey;
    return (causerCharId === undefined ? undefined : this.viewerArrivals?.(causerCharId, cellKey)?.find((r) => r.refKey === refKey)?.from ?? this.movedOnFrom(cellKey, refKey, movedTo)) ?? cellKey;
  }
  /** Finding 2467: the home of somebody sent on to `movedTo` from a cell a quest had only brought them to. Two friends' pages run the
   *  same script; when the second one's report comes the first has moved them on already: they stand in `cellKey` for nobody any more,
   *  yet it is not their home. undefined = no such cell by the tables, or no move out of it. */
  private movedOnFrom(cellKey: string, refKey: string, movedTo: string | undefined): string | undefined {
    return movedTo === undefined || movedTo === cellKey ? undefined : this.movedInFrom?.(cellKey, refKey);
  }
  /** Finding 760: the fact the world `p` sees holds on `refKey`, which stands in `cellKey` for them, and
   *  the cell it is filed under (a relocated NPC's home: what a quest gave it went with it). */
  private factAt(p: Player, cellKey: string, refKey: string): { home: string; fact: Fact | undefined } {
    const c = this.viewerOf(p, cellKey);
    const home = this.refHome(p, cellKey, refKey) ?? cellKey;
    return { home, fact: c === undefined ? undefined : this.viewerFacts?.(c, home)?.[refKey] };
  }
  /** Finding 1490: the body of `refKey` that a quest's script left in `cellKey` in the world `p` sees. */
  private lyingBody(p: Player, cellKey: string, refKey: string): { home: string; lies: Lies } | undefined {
    const c = this.viewerOf(p, cellKey);
    if (c === undefined) return undefined;
    const home = this.viewerBodies?.(c, cellKey).find((b) => b.refKey === refKey)?.home ?? cellKey;
    const f = this.viewerFacts?.(c, home)?.[refKey];
    return f?.t === 'dead' && f.lies && (f.lies.cell ?? home) === cellKey ? { home, lies: f.lies } : undefined;
  }
  private factsFor(p: Player, cellKey: string): CellFacts | undefined {
    const c = this.viewerOf(p, cellKey);
    return c === undefined ? undefined : this.withOwnWay(p, c, cellKey, this.viewerFacts?.(c, cellKey));
  }
  /** Finding 2283: the refs of a way that a character with these facts opened in this cell for good (content-table.ts wholeWay). Unset = none. */
  wholeWay?: (cellKey: string, facts: CellFacts | undefined) => ReadonlySet<string>;
  /** Finding 2283: A WAY SOMEBODY HAS OPENED STAYS OPEN BEFORE THEM. Beside a party's leader one sees the leader's world, and what a quest's stage opens is
   *  given to a friend at that stage. The Puzzle Canal has no stage: whoever drowned there before the leader was healed, and the force field stood on.
   *  `facts` = those of `charId`'s world; the refs of a way `p` has opened are as `p`'s own world has them. */
  withOwnWay(p: Player, charId: string, cellKey: string, facts: CellFacts | undefined): CellFacts | undefined {
    if (!this.wholeWay || p.system === true || charId === p.charId) return facts;
    const own = this.viewerFacts?.(p.charId, cellKey), way = this.wholeWay(cellKey, own);
    if (way.size === 0) return facts;
    const out: CellFacts = { ...facts };
    for (const r of way) if (own![r]) out[r] = own![r]!; else delete out[r];
    return out;
  }

  /** OT3-266: a fact of `charId` about `refKey` in `cellKey` went from `before` to `after`.
   *  Everyone who sees the cell AS that character (themselves, or a stronghold guest of theirs)
   *  and can see it now gets the minimal live events; nobody else gets anything. */
  pushFactDelta(charId: string, cellKey: string, refKey: string, before: Fact | undefined, after: Fact | undefined,
    skipPlayerId?: number): Promise<void> {
    // OT3-267: their key for this cell may have moved: regroup its tagged-actor recipients now
    // (the peer's new tags follow with the cell state server.ts changeFact re-sends).
    this.roster.interest.rephase(cellKey);
    return this.inCellQueue(cellKey, async () => {
      const ref = parseRefKey(refKey);
      if (!ref) return;
      // OT3-265: skipPlayerId = the session that reported the effect and already shows it --
      // unless a whole frame of the cell went to it just before (OT3-993, reporterMayBeStale):
      // then it hears the visibility and lock events again, which only repeat its own report.
      const reporter = skipPlayerId !== undefined ? this.roster.get(skipPlayerId) : undefined;
      const resendTo = reporter && after?.t !== 'dead' && this.reporterMayBeStale(reporter, cellKey) ? reporter.id : undefined;
      const viewers = this.roster.inWorld().filter((p) => p.system !== true && (p.id !== skipPlayerId || p.id === resendTo)
        && cellsVisible(p.cellKey, cellKey) && this.viewerOf(p, cellKey) === charId
        && (p.charId === charId || this.wholeWay?.(cellKey, this.viewerFacts?.(p.charId, cellKey)).has(refKey) !== true)); // finding 2283
      // OT3-271: a move to another cell. The viewers of the home cell AND of the destination are
      // told to move their own object there (objects.lua MP_ObjectRelocate); nobody is told to
      // hide it (the hide would find the object wherever it stands and switch it off there).
      if (crossCell(cellKey, after)) {
        const to = after.cell;
        // Finding 760: only what it carries changed (a gift to an NPC that stands there): it is there already.
        if (crossCell(cellKey, before) && before.cell === to && canonical([before.pos, before.rot]) === canonical([after.pos, after.rot])) return;
        const more = this.roster.inWorld().filter((p) => p.system !== true && p.id !== skipPlayerId && !viewers.includes(p)
          && cellsVisible(p.cellKey, to) && this.viewerOf(p, to) === charId);
        const ev = { ...objRefToJs(ref), refKey, cellKey: to, from: cellKey, x: after.pos[0], y: after.pos[1], z: after.pos[2], rotZ: after.rot[2] };
        for (const p of [...viewers, ...more]) if (p.id !== skipPlayerId) p.peer.sendEvent('ObjectRelocate', ev); // OT3-993: never a move back to its reporter
        return;
      }
      // Finding 760: hidden where it stands: whoever sees the cell it was moved to is told too.
      if (crossCell(cellKey, before) && after?.t === 'disabled') {
        for (const p of this.roster.inWorld()) {
          if (p.system === true || p.id === skipPlayerId || viewers.includes(p) || !cellsVisible(p.cellKey, before.cell) || this.viewerOf(p, before.cell) !== charId) continue;
          p.peer.sendEvent('ObjectEnabled', { ...objRefToJs(ref), cellKey: before.cell, byId: 0, enabled: false });
        }
      } else if (crossCell(cellKey, before)) await this.sendHomeAgain(charId, cellKey, refKey, before.cell, after, skipPlayerId);
      // OT3-1453 (finding 070): a fork dropped while its member is away (the 2 s sweep retires the copy
      // as soon as they take a door). The OT3-816 restore below reaches only screens that show the
      // cell, and their next WorldCellState says nothing about a ref they hold no fact on, so their
      // engine kept the body as the copy's fight left it. Owed to each such session, paid on its
      // next WorldCellState of the cell (payForkRestore).
      if (before?.t === 'forked' && stands(cellKey, after)) {
        for (const p of this.roster.inWorld()) {
          if (p.system === true || viewers.includes(p) || this.viewerOf(p, cellKey) !== charId) continue;
          let set = this.forkRestoreOwed.get(p);
          if (!set) this.forkRestoreOwed.set(p, (set = new Set()));
          if (set.size < 64) set.add(`${cellKey}\0${refKey}`);
        }
      }
      // Finding 1492: killed by a quest's script on one page: a friend in the same world sees them fall too. The simulator tells
      // nobody of such a death, so they went out like a light, or stood on for good if the script had first sent them off.
      if (after?.t === 'dead' && after.lies && before?.t !== 'dead') {
        const at = after.lies.cell ?? cellKey, there = at === cellKey ? viewers : this.roster.inWorld().filter((p) => p.system !== true
          && p.id !== skipPlayerId && cellsVisible(p.cellKey, at) && this.viewerOf(p, at) === charId);
        for (const p of there) p.peer.sendEvent('ActorDeath', { ...objRefToJs(ref), cellKey: at, epoch: this.authority.currentEpoch(at) ?? 0, deathNo: 1, mute: true });
        return;
      }
      if (viewers.length === 0) return;
      const doc = this.cells.getCached(cellKey) ?? (await this.cells.get(cellKey)) ?? emptyCellDoc();
      const out = this.refDeltaEvents(doc, cellKey, refKey, before, after);
      for (const p of viewers) {
        if (p.id === skipPlayerId) {
          // OT3-993: only what a cell frame also carries (ObjectEnabled, ObjectLock), never a move:
          // a script walking an object would be pulled back to a pose it has left.
          const again = out.filter(([name]) => name === 'ObjectEnabled' || name === 'ObjectLock');
          if (again.length) log('info', 'phase.reporter_view_resent', { cellKey, refKey, charId, player: p.name, after: after?.t ?? null });
          for (const [name, body] of again) this.sendDelta(p, doc, cellKey, refKey, name, body);
        } else if (after?.t === 'dead') this.sendDeadHide(p, charId, cellKey, refKey, out); // OT3-814
        else for (const [name, body] of out) this.sendDelta(p, doc, cellKey, refKey, name, body);
      }
    });
  }

  /** Finding 2211: AN NPC STANDS AT HOME AGAIN FOR `charId`, and their page has it where it went. A page never fetches a body for the
   *  poses of its copy, and no cell state sends home one that walked with a copy (actors.lua phaseMoved): Krish stood at the castle door
   *  for the server, and in no room the player could enter for the rest of that session. Said to their page wherever they are: he comes
   *  back to the door while they are out of the castle. Not to a friend beside whom he stands. */
  private async sendHomeAgain(charId: string, home: string, refKey: string, was: string, after: Fact | undefined, skipPlayerId?: number): Promise<void> {
    const ref = parseRefKey(refKey);
    if (!ref || (after?.t !== 'forked' && !stands(home, after)) || layer(after, 'moved')) return; // a pose at home is an ObjectMove of its own
    const doc = this.cells.getCached(home) ?? (await this.cells.get(home)) ?? emptyCellDoc();
    if (doc.enabled?.[refKey] === false && !layer(after, 'enabled')) return; // nobody is there in the world's own state
    const to = this.roster.inWorld().filter((p) => p.system !== true && p.id !== skipPlayerId && this.viewerOf(p, home) === charId
      && (p.charId === charId || cellsVisible(p.cellKey, home) || cellsVisible(p.cellKey, was))
      && (p.cellKey === undefined || this.refHome(p, p.cellKey, refKey) === undefined));
    for (const p of to) p.peer.sendEvent('ObjectRelocate', { ...objRefToJs(ref), refKey, cellKey: home, from: home, home: true });
    if (to.length) log('info', 'world.home_again', { cellKey: home, refKey, charId, was, to: to.map((p) => p.name) });
  }

  /** OT3-1453: per session, the fork restores (cellKey \0 refKey) owed since the fork was dropped
   *  while they were away. A relog starts a fresh engine: nothing owed (WeakMap on the Player). */
  private readonly forkRestoreOwed = new WeakMap<Player, Set<string>>();
  /** OT3-1453: after a human's WorldCellState of `cellKey`: the OT3-816 restore (enabled, stood up)
   *  of each fork actor dropped while they were away -- unless their world now holds a fact on it
   *  (a new fork, a death, a hide), which the cell state already carried. */
  private payForkRestore(p: Player, cellKey: string): void {
    const set = this.forkRestoreOwed.get(p);
    if (!set || set.size === 0) return;
    for (const k of [...set]) {
      const at = k.indexOf('\0');
      if (k.slice(0, at) !== cellKey) continue;
      set.delete(k);
      const refKey = k.slice(at + 1);
      const fact = this.factsFor(p, cellKey)?.[refKey];
      if (!stands(cellKey, fact) || this.hidForGood(p, cellKey, refKey)) continue; // finding 887
      const doc = this.cells.getCached(cellKey);
      if (doc && (doc.actorDeaths?.[refKey] !== undefined || (doc.enabled?.[refKey] === false && !layer(fact, 'enabled')))) continue; // the shared world hides it
      const ref = parseRefKey(refKey);
      if (!ref) continue;
      p.peer.sendEvent('ObjectEnabled', { ...objRefToJs(ref), cellKey, byId: 0, enabled: true, revive: true });
      log('info', 'phase.fork_restore_paid', { cellKey, refKey, player: p.name });
    }
  }

  /** OT3-993: how long after a whole frame of a cell (WorldCellState, CellSnapshotReplace) went
   *  to a session that session's own fact report is echoed back to it (pushFactDelta). */
  reporterFrameMs = REPORTER_FRAME_MS;
  /** OT3-993: a whole frame of `cellKey` went to `p` (its engine applies it when it is read). */
  noteViewFrame(p: Player, cellKey: string): void {
    if (p.system === true) return;
    const at = Date.now();
    const m = (p.viewFrameAt ??= new Map());
    m.delete(cellKey.toLowerCase());
    m.set(cellKey.toLowerCase(), at);
    // Oldest first (re-inserted above): a nine-cell entry plus the interiors walked through.
    for (const k of m.keys()) { if (m.size <= VIEW_FRAME_CELLS) break; m.delete(k); }
  }
  /** OT3-993: THE REPORTER'S SCREEN MAY NOT SHOW WHAT IT REPORTED. A session's own fact report is
   *  normally not echoed (it applied the effect itself, OT3-265). But a frame of the cell this
   *  server built BEFORE the fact (the cell lane runs it first) may still be on its way to that
   *  engine, or read in a later frame than the script ran: s492 on 01d9ab99, takeref:'s hop
   *  re-sent the cavern's frame ("ghosts disabled") at 43.440, MoonAndStar enabled the six
   *  ghosts at 43.476 (captured as A's facts at 43.485-.498), and A's engine applied the frame
   *  at 43.512: A never saw Peakstar, the server held A's six `enabled` facts and nothing put A's
   *  screen back. OT3-855's client keep covers only the frame read before the script ran. The
   *  wire to one session is FIFO, so a delta sent after the write lands after that frame. */
  reporterMayBeStale(p: Player, cellKey: string): boolean {
    const at = p.viewFrameAt?.get(cellKey.toLowerCase());
    return at !== undefined && Date.now() - at <= this.reporterFrameMs;
  }

  /** OT3-758: a private fight's corpse leaves the screens of the characters whose `dead` fact it
   *  is, now (factDelta sends nothing for forked -> dead: OT3-269 leaves the body lying until the
   *  next load of the cell). Called when the server has paid its quest loot: the body is not in
   *  their phase, so a take from it is refused, and what it carried for the story is in the pack.
   *  The events are the ones a `dead` fact on a standing actor gets (ObjectEnabled false). */
  hideCorpseFor(charIds: string[], cellKey: string, refKey: string): Promise<void> {
    const chars = new Set(charIds);
    return this.inCellQueue(cellKey, () => this.hideCorpseForNow([...chars], cellKey, refKey)); // OT3-814 (sendDeadHide)
  }

  /** The live events (name, body) that move a screen from fact `before` to `after` for one ref. */
  private refDeltaEvents(doc: CellDoc, cellKey: string, refKey: string, before: Fact | undefined, after: Fact | undefined,
    ownUnlocked = false): [string, JsLike][] {
    const ref = parseRefKey(refKey);
    if (!ref) return [];
    const placed = doc.placed[refKey];
    const lock = ownUnlocked ? null : doc.locks[refKey] === undefined ? this.contentLockLevel?.(cellKey, refKey) : doc.locks[refKey]; // OT3-1619: opened by hand for this recipient; finding 1185
    const { events, unrestorable } = factDelta(cellKey, {
      enabled: doc.enabled?.[refKey],
      dead: doc.actorDeaths?.[refKey] !== undefined,
      pose: doc.moved[refKey] ?? (placed ? { x: placed.x, y: placed.y, z: placed.z, rotZ: placed.rotZ ?? 0 } : undefined),
      lock: lock === undefined ? undefined : lock,
    }, before, after);
    if (unrestorable.length) log('info', 'world.fact_delta_unrestorable', { cellKey, refKey, fields: unrestorable });
    const at = { ...objRefToJs(ref), cellKey, byId: 0 };
    return events.map((e): [string, JsLike] => e.name === 'ObjectEnabled' ? ['ObjectEnabled', { ...at, enabled: e.enabled, ...(e.revive ? { revive: true } : {}) }]
      : e.name === 'ObjectMove' ? ['ObjectMove', { ...at, ...e.pose }]
      : ['ObjectLock', { ...at, ...(e.lockLevel === null ? {} : { lockLevel: e.lockLevel }) }]);
  }

  /** OT3-273: `p`'s view of `cellKey` moved from facts `before` to `after` (joined / left a
   *  party's world, the anchor changed). Only `p` hears it: the minimal per-ref events, or, past
   *  `cap` differing refs, one CellSnapshotReplace built for `after`. No load screen either way.
   *  Resolves to what was sent. */
  pushViewShift(p: Player, cellKey: string, before: CellFacts | undefined, after: CellFacts | undefined,
    cap: number): Promise<'none' | 'deltas' | 'snapshot'> {
    let sent: 'none' | 'deltas' | 'snapshot' = 'none';
    const refs = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].sort()
      .filter((r) => canonical(before?.[r] ?? null) !== canonical(after?.[r] ?? null));
    if (refs.length === 0) return Promise.resolve(sent);
    return this.inCellQueue(cellKey, async () => {
      const doc = this.cells.getCached(cellKey) ?? (await this.cells.get(cellKey)) ?? emptyCellDoc();
      // OT3-1501: a `dead` fact gained here on a ref some script Enables would be a hide that
      // script undoes; only the cell state sends it as the corpse it is (OT3-1481).
      const corpse = this.corpseFor(p, doc, cellKey); // finding 1140: and for a body of their own fight
      const corpseGained = refs.some((r) => after?.[r]?.t === 'dead' && before?.[r]?.t !== 'dead' && (corpse(r) !== false || bodyHere(cellKey, after[r]) !== false));
      if (refs.length > cap || corpseGained) {
        this.sendViewNow(p, doc, cellKey, after);
        sent = 'snapshot';
        return;
      }
      // OT3-1619: the deltas read the lock as they see it (their own hand unlock over the shared
      // row, and over the new world's lock fact when that world is another character's).
      const rows = this.rowsCharOf(p, cellKey);
      const foreign = rows !== this.viewerOf(p, cellKey);
      for (const r of refs) {
        if (this.sendMoveShift(p, cellKey, r, before?.[r], after?.[r])) continue;
        const own = foreign ? this.opened(doc, cellKey, r, rows) : rows !== undefined && doc.unlocked?.[r]?.includes(rows) === true;
        const to = own && foreign ? withLock(after?.[r], undefined) : after?.[r];
        // Finding 779: a fight or a walk of the world they leave, and dead in the one they see now. Only a copy that
        // died on this screen needs no word more (factDelta); this one stood there alive.
        const was = to?.t === 'dead' ? laid(before?.[r], undefined) : before?.[r];
        for (const [name, body] of this.refDeltaEvents(doc, cellKey, r, was, to, own)) this.sendDelta(p, doc, cellKey, r, name, body);
      }
      this.noteViewFrame(p, cellKey); // finding 1486: a report of theirs already on its way is older than this, and is said again
      sent = 'deltas';
    }).then(() => sent);
  }

  /** One CellSnapshotReplace of `cellKey` for `p` alone, as they see it now. */
  private sendViewNow(p: Player, doc: CellDoc, cellKey: string, after?: CellFacts): void {
    const rows = this.rowsCharOf(p, cellKey); // OT3-1619: the snapshot keeps their own rows
    // Finding 1484: a picture of the whole cell needs all that the world they see says of it; `after` may name one ref only
    // (server.ts settle), and everybody else the leader's quests had hidden, moved or killed stood there again.
    const whole = this.viewerFacts ? this.factsFor(p, cellKey) : after;
    const body = cellStateBody(cellKey, this.roomFor(p, cellKey, doc), this.liveDeaths(doc, cellKey), false, rows, undefined, whole, undefined, this.corpseFor(p, doc, cellKey),
      this.ownOpened(p, doc, cellKey));
    this.holdView(p, cellKey, doc, body); // finding 812
    p.peer.sendEvent('CellSnapshotReplace', p.system ? body : withoutPrivateSpawns(this.withFallenCopies(p, cellKey, this.withBodies(p, doc, cellKey, this.withShownLocks(p, cellKey, this.withOwnHides(p, cellKey, body)))), doc, this.viewerOf(p, cellKey), this.avatarPhaseKey(p, cellKey), (n) => this.spawnShown(p, cellKey, netRefKey(n))));
    this.noteViewFrame(p, cellKey); // OT3-993
    if (p.system !== true) this.notePetsShown(p, cellKey, doc);
    this.tidyHome(p, cellKey, doc, true); // finding 2363
  }
  /** Finding 1566: the same for whoever's view of a whole cell changed, facts, chests and what was taken. */
  sendView(p: Player, cellKey: string): Promise<void> {
    return this.inCellQueue(cellKey, async () => {
      const doc = this.cells.getCached(cellKey) ?? (await this.cells.get(cellKey)) ?? emptyCellDoc();
      if (p.cellKey === cellKey) this.sendViewNow(p, doc, cellKey);
    });
  }

  /** Finding 773: a quest of one of the two worlds has this NPC in another cell: `p`'s own object goes there, or comes back
   *  from there. The hide at home (refDeltaEvents) would switch it off wherever it stands. False: nothing more to say
   *  than about any other ref. */
  private sendMoveShift(p: Player, home: string, refKey: string, before: Fact | undefined, after: Fact | undefined): boolean {
    const ref = parseRefKey(refKey), was = crossCell(home, before) ? before.cell : undefined;
    if (!ref) return false;
    if (crossCell(home, after)) {
      const at = layer(before, 'moved');
      if (at && at.cell === after.cell && was !== undefined && canonical([at.pos, at.rot]) === canonical([after.pos, after.rot])) return true;
      p.peer.sendEvent('ObjectRelocate', { ...objRefToJs(ref), refKey, cellKey: after.cell, from: home, x: after.pos[0], y: after.pos[1], z: after.pos[2], rotZ: after.rot[2] });
      return true;
    }
    if (was === undefined) return false;
    if (after?.t !== 'forked' && !stands(home, after)) { p.peer.sendEvent('ObjectEnabled', { ...objRefToJs(ref), cellKey: was, byId: 0, enabled: false }); return true; }
    p.peer.sendEvent('ObjectRelocate', { ...objRefToJs(ref), refKey, cellKey: home, from: home, home: true });
    return after === undefined;
  }

  // OT3-1063 finding 812: A WORLD THAT IS NOT THE VIEWER'S OWN HOLDS AGAINST THEIR SCRIPTS. Some 320 scripts
  // show or hide their own object from the character's journal or globals on every frame, so what a party
  // follower (or a stronghold guest) was shown of another's world, their own script undid on the next frame,
  // and the correction for that was undone too, without end. Each ref that stands the other way round in the
  // two worlds goes out with `own`, how it stands in the viewer's: their engine keeps it as the server
  // says and lets their scripts read and change `own` alone (mwmp/viewhold.hpp). An ObjectEnabled without
  // `own`, and a cell state that does not name the ref in `hold`, end it.
  /** How `refKey` stands in `p`'s own world where the one they see has it the other way round. */
  private heldFor(p: Player, doc: CellDoc, cellKey: string, refKey: string): boolean | undefined {
    const viewer = p.system === true ? undefined : this.viewerOf(p, cellKey);
    if (viewer === undefined || viewer === p.charId || this.phaseCapture?.relevant(cellKey, refKey) !== true) return undefined;
    return heldOwn(cellKey, { enabled: doc.enabled?.[refKey], dead: doc.actorDeaths?.[refKey] !== undefined },
      this.baseOnOf(doc, cellKey, refKey) ?? true, this.corpseIn(cellKey)?.(refKey) === true, this.viewerFacts?.(p.charId, cellKey)?.[refKey], this.factsFor(p, cellKey)?.[refKey]);
  }

  /** Adds `hold` to a cell state built for `p` (never to a frame shared with others). */
  private holdView(p: Player, cellKey: string, doc: CellDoc, body: Record<string, JsLike>): void {
    const hold = this.holdsFor(p, cellKey, doc);
    if (hold) body['hold'] = hold;
  }

  /** What `p`'s own scripts keep hidden, in every frame of a whole cell. A CellSnapshotReplace shows again whatever it does not list
   *  (objects.lua). A copy: the frame may be shared.
   *  Finding 887: the script ran on their client only, its Disable is refused where the peer holds the cell, and the local that says
   *  "done" comes back with every login: hidden with it. From their own locals, never a fact: a friend who follows them has their own
   *  Heart to strike. */
  private withOwnHides(p: Player, cellKey: string, body: Record<string, JsLike>): Record<string, JsLike> {
    if (p.system === true || p.inChargen === true) return body;
    const own = this.charMemberVars?.(p.charId, cellKey), disabled = body['disabled'] as string[];
    const off = Object.keys(own ?? {}).filter((r) => this.hidByOwnScript?.(cellKey, r, own![r]!) === true && !disabled.includes(r));
    for (const r of this.movedAway?.(cellKey, own, p.cellKey === cellKey ? p.pose : undefined) ?? []) if (!disabled.includes(r)) off.push(r); // finding 2761
    return this.withAsleep(p, cellKey, off.length > 0 ? { ...body, disabled: [...disabled, ...off] } : body, own);
  }

  /** Finding 1410: a script that begins its story when it shows its own object finds the object hidden until it has: Azura at the
   *  end of the main quest, shown already on a new page or by a friend's page, stood there for ever. In a world that is
   *  not their own (a party's leader) the ref stands as that world has it, held against their own, which is hidden. */
  private withAsleep(p: Player, cellKey: string, body: Record<string, JsLike>, own: Record<string, Record<string, number>> | undefined): Record<string, JsLike> {
    const asleep = this.asleepIn?.(cellKey, own) ?? [];
    if (asleep.length === 0) return body;
    const disabled = body['disabled'] as string[], viewer = this.viewerOf(p, cellKey);
    if (viewer !== undefined && viewer !== p.charId) {
      const hold = { ...(body['hold'] as Record<string, boolean> | undefined) };
      for (const r of asleep) if (disabled.includes(r)) delete hold[r]; else hold[r] = false;
      return { ...body, hold };
    }
    return { ...body, enabled: (body['enabled'] as string[]).filter((r) => !asleep.includes(r)), disabled: [...new Set([...disabled, ...asleep])] };
  }

  private holdsFor(p: Player, cellKey: string, doc: CellDoc): Record<string, boolean> | undefined {
    const viewer = p.system === true ? undefined : this.viewerOf(p, cellKey);
    if (viewer === undefined || viewer === p.charId) return undefined;
    const hold: Record<string, boolean> = {};
    for (const r of new Set([...Object.keys(this.viewerFacts?.(p.charId, cellKey) ?? {}), ...Object.keys(this.viewerFacts?.(viewer, cellKey) ?? {})])) {
      const own = this.heldFor(p, doc, cellKey, r);
      if (own !== undefined) hold[r] = own;
    }
    return Object.keys(hold).length ? hold : undefined;
  }

  /** One live event of a fact delta, with `own` on an ObjectEnabled `p` is to hold. */
  // OT3-1063 finding 1185: A LOCK STAYS ON THE ENGINE THAT WAS SHOWN IT. A cell state names the locks that differ from
  // the content files, so a door locked in the leader's story stayed locked on a friend's screen after they had left
  // the party somewhere else: their own cell state said nothing about it. Each lock a session was shown is kept here,
  // and a later state that does not name it says how the content files have it.
  private readonly shownLocks = new WeakMap<Player, Map<string, Set<string>>>();
  private noteLocks(p: Player, cellKey: string, refs: string[]): void {
    if (p.system || refs.length === 0) return;
    let cells = this.shownLocks.get(p);
    if (!cells) this.shownLocks.set(p, cells = new Map());
    const set = cells.get(cellKey);
    if (set) for (const r of refs) set.add(r); else cells.set(cellKey, new Set(refs));
  }
  /** `body` (a cell state or snapshot for `p`), with the locks this session was shown and it does not name. */
  private withShownLocks(p: Player, cellKey: string, body: Record<string, JsLike>): Record<string, JsLike> {
    if (p.system) return body;
    const locks = body['locks'] as Record<string, JsLike>, shown = this.shownLocks.get(p)?.get(cellKey);
    let out = body;
    for (const r of shown ?? []) {
      if (locks[r] !== undefined) continue;
      const level = this.contentLockLevel?.(cellKey, r);
      if (level === undefined) continue;
      if (out === body) out = { ...body, locks: { ...locks } };
      (out['locks'] as Record<string, JsLike>)[r] = level === null ? {} : { lockLevel: level };
      shown!.delete(r);
    }
    this.noteLocks(p, cellKey, Object.keys(locks).filter((r) => this.phaseCapture?.relevant(cellKey, r) === true));
    return out;
  }

  private sendDelta(p: Player, doc: CellDoc, cellKey: string, refKey: string, name: string, body: JsLike): void {
    if (name === 'ObjectLock') this.noteLocks(p, cellKey, [refKey]);
    // Finding 887: the private fight with it ended while they stood there.
    if (name === 'ObjectEnabled' && (body as Record<string, JsLike>)['enabled'] === true && this.hidForGood(p, cellKey, refKey)) return;
    const own = name === 'ObjectEnabled' ? this.heldFor(p, doc, cellKey, refKey) : undefined;
    // Finding 1485: alive in the world they see, dead in their own: their page may have the body, and showing it stands nobody up.
    const up = name === 'ObjectEnabled' && (body as Record<string, JsLike>)['enabled'] === true && this.raisedFor(p, doc, cellKey, refKey);
    p.peer.sendEvent(name, own === undefined && !up ? body : { ...(body as Record<string, JsLike>), ...(own === undefined ? {} : { own }), ...(up ? { revive: true } : {}) });
  }

  /** Has `p` killed `refKey` in a game of their own, while it lives in the world of whoever they are with? */
  private raisedFor(p: Player, doc: CellDoc, cellKey: string, refKey: string): boolean {
    const viewer = p.system === true ? undefined : this.viewerOf(p, cellKey);
    return viewer !== undefined && viewer !== p.charId && this.viewerFacts?.(p.charId, cellKey)?.[refKey]?.t === 'dead'
      && doc.actorDeaths?.[refKey] === undefined && this.viewerFacts?.(viewer, cellKey)?.[refKey]?.t !== 'dead';
  }

  /** `p`'s own script made a held ref `on` for their character alone (their fact is written): nothing
   *  changed on that screen. When the world they see has it so as well, the hold ends. */
  settleHeld(p: Player, cellKey: string, refKey: string, on: boolean): Promise<void> {
    const ref = parseRefKey(refKey);
    if (!ref) return Promise.resolve();
    return this.inCellQueue(cellKey, async () => {
      const doc = this.cells.getCached(cellKey) ?? (await this.cells.get(cellKey)) ?? emptyCellDoc();
      if (this.heldFor(p, doc, cellKey, refKey) === undefined) p.peer.sendEvent('ObjectEnabled', { ...objRefToJs(ref), cellKey, byId: 0, enabled: on });
    });
  }

  /** Backlog 298: the peer's manifest just became the world's content list (connection.ts
   *  handleHello, ContentGate.setAuthoritative). Every c:<index>:<contentFile> key in the cell
   *  docs is an index into THAT list, so a list that differs from the one the docs were
   *  written under is remapped by file name before any event touches a cell. */
  adoptContentList(manifest: { name: string; idx: number }[]): void {
    const names = [...manifest].sort((a, b) => a.idx - b.idx).map((e) => e.name);
    // OT3-265: the characters' keys first, from the list the cell docs are still stamped with:
    // a crash between the two leaves the characters stamped (a rerun skips them) and the cells
    // still on the old stamp (a rerun remaps them), never a doc remapped twice.
    this.onCharacterContentList?.(names, this.cells.contentList());
    this.cells.setContentList(names);
    this.onContentList?.(names); // OT3-278: the phase tables are re-keyed into the same list
  }
  /** OT3-278: the phase-table half of adoptContentList alone, for a loopback peer's list in a
   *  world that does not pin one (no game data on disk): the tables follow, the cell docs do not. */
  adoptPhaseContentList(manifest: { name: string; idx: number }[]): void {
    this.onContentList?.([...manifest].sort((a, b) => a.idx - b.idx).map((e) => e.name));
  }
  /** OT3-265: remap every character's keys into `names` from `previous` (server.ts:
   *  PlayerStore.adoptContentList). Runs before the cell docs follow. */
  onCharacterContentList?: (names: string[], previous: string[] | undefined) => void;
  /** OT3-322 (M5): do these content names match the phase scan's load order by name (server.ts:
   *  ContentTable.scanOrder)? Absent / no order file = no. */
  phaseListMatchesScan?: (names: string[]) => boolean;
  /** OT3-322: the phase tables were already re-keyed by some list (a refusal is then not news). */
  contentListAdoptedFor?: () => boolean;
  /** OT3-278: the world's content list was adopted (server.ts: ContentTable.adoptContentList). */
  onContentList?: (names: string[]) => void;

  constructor(
    private readonly roster: Roster,
    private readonly cells: CellStore,
    private readonly interest?: InterestSettings,
    // Multiplayer (SSO) servers are server-authoritative ONLY: the sim peer is the sole entity
    // that may hold cell authority. Off (dev/test without SSO) keeps the legacy behaviour where
    // a capable client can hold, so the existing authority-mechanism tests still exercise it.
  ) {
    // OT3-267: the interest index groups recipients of a phase-tagged cell by their key for it.
    this.roster.interest.setPhaseKey((p, cellKey) => this.viewerPhaseKey(p, cellKey));
    // OT3-274: a viewer's cell or phase group changed: the ghosts they see may have (no-op unless
    // someone is engaged across phases); a player who left takes their ghosts with them.
    this.roster.interest.onRegroup = (p, gone) => { if (gone && p) this.ghosts.forget(p.id); else this.ghosts.touch(); };
    this.authority = new Authority({
      grant: (playerId, cellKey, epoch, snapshot) => {
        const withHomes = snapshotWithHomes(snapshot, cellKey, this.contentActorCell); // OT3-1063 (finding 048)
        this.replayLate(playerId, cellKey); // finding 1442: ahead of every order it is about, the copies' too
        this.roster.get(playerId)?.peer.sendEvent('ActorAuthorityGrant', { cellKey, epoch, snapshot: withHomes });
        this.blows.cellHeld(cellKey); // finding 860
        if (withHomes !== snapshot) this.enqueue(() => this.fileAwayFromGrant(cellKey, withHomes), cellKey);
        this.replayFollows(playerId, cellKey); // a new holder (a restarted peer) learns who follows whom
        this.remakeCopies(cellKey);
        this.replayFights(playerId, cellKey, epoch, withHomes); // findings 615, 863
        // A cell that just got a simulator may have swings parked on it (combat.ts `hold`),
        // from the window where it had none. Deliver them now rather than having cost those
        // players the attack.
        this.onHolderGained?.(cellKey);
        this.flushRevives(cellKey); // OT3-634
      },
      revoke: (playerId, cellKey, epoch) =>
        this.roster.get(playerId)?.peer.sendEvent('ActorAuthorityRevoke', { cellKey, epoch }),
      info: (playerId, cellKey, holderId, epoch) =>
        // holderId undefined = HOLDER LOST (peer gone): the client clears its holder mirror
        // and detaches its actor puppets so local AI resumes (degraded mode). Sent as an
        // absent key so a pre-4F client that never expected it simply sees nil.
        this.roster.get(playerId)?.peer.sendEvent('ActorAuthorityInfo',
          holderId === undefined ? { cellKey, epoch } : { cellKey, holderId, epoch }),
      loadOverrides: async (cellKey) => {
        const doc = await this.cells.get(cellKey);
        this.hydrateFollows(cellKey, doc); // first grant since the process started: the doc's claims come back
        return (doc.actorOverrides as ActorSnapshot | undefined) ?? { actors: [] };
      },
      foldOverrides: async (cellKey, snapshot) => {
        const doc = await this.cells.get(cellKey);
        doc.actorOverrides = snapshot;
        this.cells.markDirty(cellKey, NO_COPIES);
        this.blows.cellLost(cellKey); // finding 860: the fights there stand still until a peer holds it again
      },
    }, {
      // SERVER-AUTHORITATIVE ONLY: the sole entity that may hold a cell's actor authority is
      // the sim peer (a system peer). A normal client is NEVER eligible — even if it declares
      // simulatesActors — so NPC simulation cannot be authored by a player's machine. Cells the
      // sim peer does not cover simply have no holder and wait for the server (Authority returns
      // no candidate); there is no client-simulation fallback. This is the single-mechanism model.
      caps: {
        canSimulate: (playerId) => {
          const p = this.roster.get(playerId);
          if (!p) return false;
          // ONLY the sim peer may hold a cell. Not a knob: it was tied to auth.requireSso,
          // which has nothing to do with who simulates NPCs — so a non-SSO server silently
          // fell back to letting a PLAYER'S BROWSER author NPC state for everyone, which is
          // the exact thing server authority exists to prevent. A cell the peer does not
          // cover simply has no holder and waits for it.
          return p.system === true;
        },
      },
    });
  }

  // Serializes all world mutations/reads; errors are logged, never break the chain.
  // `cellKey` names the ONE cell the op touches (it then waits only for that cell's earlier ops);
  // without it the op takes the global lane and serialises against everything.
  private enqueue(fn: () => Promise<void> | void, cellKey?: string): void {
    if (!cellKey) { void this.queue.runGlobal(fn); return; }
    // OT3-452: an op on a cell's lane may change its doc, marked dirty or not: it moves the cell's
    // generation before and after it runs, so a cached cell-state base built across it is not
    // reused (sendCellState's own read-only sends do not).
    void this.queue.run(cellKey, async () => {
      this.cells.touch(cellKey);
      try { await fn(); } finally { this.cells.touch(cellKey); }
    });
  }

  // The cell an object/container op names, for lane selection. Absent or oversize -> global lane
  // (the op itself rejects the body).
  private laneOf(body: LTable): string | undefined {
    return str(body.get('cellKey'), MAX_CELL_KEY) || undefined;
  }

  // Tests/shutdown: resolves when every enqueued op so far has applied.
  /** OT3-1063 finding 410: before a graceful stop kills the sim peers, ask each for a fresh
   *  ActorSnapshot of every cell it holds (SimFreeze, actors.lua MP_SimFreeze; the handover's
   *  request), so the fold at shutdown keeps where the NPCs stand now, not the periodic snapshot
   *  up to 5 s old. Resolves once every asked cell has answered or after `timeoutMs`. */
  async freezeSimCells(peers: Player[], timeoutMs: number): Promise<{ asked: number; missing: number }> {
    const pending = new Set<string>();
    for (const p of peers) {
      const cells = this.authority.cellsHeldBy(p.id);
      if (cells.length === 0) continue;
      for (const c of cells) pending.add(`${p.id}|${c}`);
      try { p.peer.sendEvent('SimFreeze', { cells }); } catch { for (const c of cells) pending.delete(`${p.id}|${c}`); }
    }
    const asked = pending.size;
    if (asked === 0) return { asked, missing: 0 };
    const prev = this.onActorSnapshot;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      timer.unref?.();
      this.onActorSnapshot = (p, cellKey) => {
        prev?.(p, cellKey);
        if (pending.delete(`${p.id}|${cellKey}`) && pending.size === 0) { clearTimeout(timer); resolve(); }
      };
    });
    this.onActorSnapshot = prev;
    return { asked, missing: pending.size };
  }

  drain(): Promise<void> {
    return this.queue.drain();
  }

  /** Ops queued or running (omwmp_op_queue_depth). */
  get queueDepth(): number { return this.queue.depth; }

  // The HOLDER hears everything about a cell it simulates, wherever its own avatar stands:
  // the peer anchors far interiors and exteriors, and a door opened there must open for its
  // pathing too, not only for the players within a cell of it.
  //
  // AND THE RING AROUND EACH HELD EXTERIOR. The peer's engine loads the vanilla 3x3 around
  // every anchor (Scene::setSimAnchors) and runs the AI there out to 7168 units of the
  // anchoring player -- what that player's own engine does. A door opened, a ref disabled, a
  // crate moved in a neighbour reached every client that could see it and never the peer, so
  // its copy of the street diverged one cell from each player and the avatar walked into what
  // the player could not see. Hearing is not holding: who simulates NPCs is unchanged (see
  // loadedCells). The ring's recorded state reaches the peer from server.ts simPeerPass.
  private hears(p: Player, cellKey: string): boolean {
    if (cellsVisible(p.cellKey, cellKey)) return true;
    if (p.system !== true) return false;
    if (this.authority.holderOf(cellKey) === p.id) return true;
    const at = parseExterior(cellKey);
    if (!at) return false;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (this.authority.holderOf(`${at.x + dx},${at.y + dy}`) === p.id) return true;
      }
    }
    return false;
  }

  // OT3-69: relays go through the interest index -- the 3x3 around the cell plus any sim peer that
  // holds it -- never a scan of the whole roster.
  private relayCell(cellKey: string, name: string, body: JsLike, skip?: (p: Player) => boolean): void {
    const refKey = this.viewerFacts ? factRelayRef(name, body) : undefined;
    fanOut(body, (b) => this.roster.interest.hearers(cellKey, (peer) => this.hears(peer, cellKey), (p) => {
      if (skip?.(p)) return; // OT3-272: a door swing a viewer's lock fact rules out
      // OT3-266: a shared change to a ref the viewer holds a fact about must not overwrite the
      // fact on their screen (the doc still records it for everyone else and the base).
      if (refKey !== undefined && factGoverns(this.factsFor(p, cellKey)?.[refKey], name, cellKey)) return;
      p.peer.sendEvent(name, b);
    }));
  }

  // Actor relays exclude the sender: the holder simulates locally and doesn't puppet its
  // own actors.
  private relayCellExcept(cellKey: string, exceptId: number, name: string, body: JsLike, actorOnly = false): void {
    fanOut(body, (b) => this.roster.interest.hearers(cellKey, (peer) => this.hears(peer, cellKey), (p) => {
      if (p.id !== exceptId && (!actorOnly || actorStreamed(p))) p.peer.sendEvent(name, b);
    }));
  }

  // ------------------------------------------------- OT3-267: phases on the actor stream

  /** What the peer was last sent as each cell's phaseRefs, and the tag-set ids of its batches. */
  readonly phaseStream = new PhaseStreamState();

  /** OT3-274: ghost players and ghost targets per viewer (phase/ghosts.ts). */
  readonly ghosts: Ghosts = new Ghosts({
    get: (id) => this.roster.get(id),
    near: (cellKey, fn) => this.roster.interest.near(cellKey, fn),
    present: (v, cellKey, refKey, vphase) => vphase !== undefined
      ? (this.viewerPhaseKey(v, cellKey) ?? BASE_PHASE) === vphase
      : this.refPresentFor(v, cellKey, refKey),
    // A content ref no phase changes is there for all; a runtime one may be somebody's own (refPresentFor).
    forAll: (cellKey, refKey) => refKey.charCodeAt(0) === 99 /* c */ && !this.phaseStream.tagged(this.phaseStream.judgeCell(cellKey, refKey), refKey),
    setIdOf: (cellKey, refKey, vphase) => this.phaseStream.setIdOf(cellKey, refKey, vphase),
    dead: (cellKey, refKey, vphase) => vphase !== undefined && this.variants.get(cellKey, refKey, vphase)?.state === 'dead',
    refBody: (refKey) => { const r = parseRefKey(refKey); return r ? objRefToJs(r) as Record<string, JsLike> : undefined; },
    now: () => Date.now(),
    setTimer: (fn, ms) => { const t = guardedTimeout('world_timer', fn, ms); t.unref?.(); return t; },
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  });

  /** OT3-274: `p` acts on (cell, ref): an actor when the holder streams it or it is a variant. */
  engageGhost(p: Player, kind: EngageKind, cellKey: string, refKey: string, opts: { vphase?: string; pulse?: boolean; linger?: number } = {}): void {
    if (p.system === true || !this.phaseStream.phased(this.phaseStream.judgeCell(cellKey, refKey))) return; // unphased: every ref is in every phase (OT3-1165: judged by its tag home)
    const actor = opts.vphase !== undefined || this.actorRefs.get(cellKey)?.has(refKey) === true;
    this.ghosts.engage(p.id, kind, cellKey, refKey, { ...opts, actor });
  }

  /** OT3-3667: who gets which light on a body (players' bodies too: connection.ts AvatarFlash). */
  readonly flashes = new BodyFlashes();
  // OT3-291: client-class script orders on peer-owned actors (core/scriptorders.ts).
  // OT3-307: a world script's pose, sound and message from the sim peer (core/scriptfx.ts).
  readonly scriptFx = new ScriptFx({
    holderOf: (cellKey) => this.authority.holderOf(cellKey),
    epochOf: (cellKey) => this.authority.currentEpoch(cellKey),
    roster: { get: (id) => this.roster.get(id) },
    relay: (cellKey, exceptId, name, body, refKey) => this.relayActor(cellKey, exceptId, name, body, refKey),
    present: (p, cellKey, refKey) => this.refPresentFor(p, cellKey, refKey),
  });

  /** OT3-386: the holder's detection roll on a pickpocket take (core/pickpocket.ts). */
  readonly pickpocket = new PickpocketRolls({
    holderOf: (cellKey) => this.authority.holderOf(cellKey),
    player: (id) => this.roster.get(id),
    variantRoute: (p, cellKey, refKey) => this.variantRouteFor(p, cellKey, refKey),
  });

  readonly scriptOrders = new ScriptOrders({
    inFight: (p, refKey, copy) => { const b = this.npcBusyFor(refKey, p, copy); return b === 'combat' || b === 'fighting'; }, // OT3-2504
    walkGone: (p, cellKey, refKey) => this.walkGone(p, cellKey, refKey),
    holderOf: (cellKey) => this.authority.holderOf(cellKey),
    player: (id) => this.roster.get(id),
    phaseRefused: (p, name, cellKey, refKey) => this.phaseRefused(p, name, cellKey, refKey),
    claimFollow: (p, ref, cellKey, escort) => this.claimFollowByOrder(p, ref, cellKey, escort),
    // OT3-271: escorts of phase-relevant NPCs fork (phase/escort.ts); a copy is what an order reaches.
    escort: (p, ref, cellKey, escort) => this.onEscortOrder?.(p, this.refHome(p, cellKey, ref.key) ?? cellKey, cellKey, ref.key, escort) ?? 'not_relevant',
    variantRoute: (p, cellKey, refKey) => this.variantRouteFor(p, cellKey, refKey),
    comingCopy: (p, cellKey, refKey) => this.comingCopy(p, cellKey, refKey), // finding 1992
    escortOrderEnd: (p, refKey) => this.onEscortOrderEnd?.(p, refKey) === true,
    // OT3-358: only a phase-listed / story NPC forks on a scripted StartCombat.
    forkForCombat: (p, ref, cellKey) => this.forkForOrder(p, ref, cellKey),
    // OT3-357: travel / wander on a phase-listed NPC (scriptorders.ts).
    phaseRelevant: (p, cellKey, refKey) => this.phaseCapture?.relevant(this.refHome(p, cellKey, refKey) ?? cellKey, refKey) === true,
    relocateForOrder: (p, ref, cellKey, dest, script, home) => {
      if (!this.phaseCapture || p.system) return false;
      // The at-rest `moved` fact a quest's PositionCell writes (capture.ts nextFact 'move'), filed
      // under the ref's home cell. fromId 0: no session is skipped, the reporter's own screen
      // never applied the withheld order and needs the relocation too.
      const v = this.phaseCapture.capture({
        kind: 'move', origin: 'effect', cellKey: home ?? this.refHome(p, cellKey, ref.key) ?? this.movedOnFrom(cellKey, ref.key, dest.cellKey) ?? cellKey, refKey: ref.key,
        fromId: 0, system: false, causerCharId: p.charId, ...(script !== undefined ? { script } : {}),
        args: { x: dest.x, y: dest.y, z: dest.z, rotZ: 0, destCellKey: dest.cellKey },
      });
      return v === 'captured';
    },
    walk: (p, ref, cellKey, later) => { // findings 1360 and 1400
      const got = this.walkCopy(p, ref.key, cellKey);
      if (got === 'full') this.walkQueue.add(p, ref, cellKey, later); else this.walkQueue.drop(p.charId, ref.key);
      return got;
    },
    walkWaits: (p, refKey) => this.walkQueue.holds(p.charId, refKey),
    goneWithLeader: (p, ref, cellKey) => this.awayWithLeader(p, cellKey, ref.key) !== undefined,
    walkLined: (p, refKey) => this.walkQueue.waits(p.charId, refKey),
    walkAway: (p, ref, cellKey, later) => { // finding 2270
      const at = this.awayWithLeader(p, cellKey, ref.key), go = at === undefined ? undefined : later(at.cellKey, at.home);
      if (at !== undefined && go) this.walkQueue.add(p, ref, at.cellKey, go);
      return at !== undefined;
    },
    walkUnwalked: (p, refKey) => this.walkOrders?.unwalked(p.charId, refKey),
    walkDrop: (p, refKey) => this.walkQueue.drop(p.charId, refKey),
    walkEnd: (p, ref, cellKey) => this.onWalkEnd?.(p, cellKey, ref.key) === true,
    talkedToByOther: (p, refKey) => this.talkedToByOther?.(refKey, p.id) === true,
    storyConflict: (p, cellKey, refKey, script, stages) => this.orderStoryConflict?.(p, cellKey, refKey, script, stages),
    privateAi: (p, cellKey, ref, setting, value, script) => this.privateAiOrder(p, cellKey, ref, setting, value, script), // finding 188
    calmOnRecord: (p, cellKey, ref, value, script) => this.calmOnRecord(p, cellKey, ref, value, script), // finding 1444
    serverComputed: (script) => this.orderServerComputed?.(script) === true, // OT3-900
    sharedFight: (refKey) => this.sharedAi.get(refKey)?.fight, // finding 625
    orderedFight: (p, refKey, target) => this.onOrderedFight?.(refKey, target, p.id), // finding 054
    unheard: (p, o) => { // findings 2001 and 1476
      if (!this.simExpected()) return;
      this.unheard.add(p.charId, o);
      if (o.kind === 'ai') this.walkOrders?.ordered(p, o);
    },
    heard: (p, o) => this.unheard.said(p.charId, o),
    aiOrdered: (p, ref, vphase, cellKey, home, sig, walk) => { // finding 703
      if (p.system || !p.charId) return;
      this.aiWaits.ordered(p.charId, ref, vphase, sig, walk);
      log('info', 'npc.walk_ordered', { player: p.id, cellKey, key: ref.key, phase: vphase ?? null, order: sig });
      if (vphase !== undefined) this.onCopyOrdered?.(cellKey, ref.key, vphase, home); // finding 1360
    },
    aiKept: (p, o) => this.walkOrders?.ordered(p, o), // finding 1476
    aiRepeated: (p, ref, vphase, cellKey, sig) => { // finding 1475
      if (p.system || !p.charId) return;
      const before = this.aiWaits.about(p.charId, ref.key, vphase), over = this.aiWaits.repeated(p.charId, ref, vphase, sig, cellKey);
      if (over || before['waits'] !== sig) this.logArrived(over ? 'repeat' : 'repeat_waits', p, cellKey, ref.key, vphase, { asked: sig, ...before });
      if (!over) return;
      p.peer.sendEvent('ActorAI', { ...objRefToJs(ref), cellKey, done: true });
      this.aiWaits.toldNow(p.charId, p.id, ref.key, vphase);
    },
    walkUnsent: (p, o, vphase, sig) => { // OT3-3435: on the record as well: after a restart of the server it is given again (finding 1476)
      if (p.system || !p.charId) return;
      this.aiWaits.joins(p.charId, o.ref, vphase, sig);
      this.walkOrders?.ordered(p, o);
    },
    walkRefused: (p, ref, cellKey, sig, late) => { // finding 2461
      if (p.system || !p.charId || (late && this.aiWaits.stateOf(p.charId, ref.key) === 'done')) return;
      this.aiWaits.overBefore(p.charId, ref, cellKey, sig);
      this.sayOver(ref.key, cellKey, [p.charId]);
    },
    fightBegun: (p, o) => { if (!p.system && p.charId) this.onQuestFight?.begun(p, o); }, // finding 1378
    fightOver: (p, refKey) => { if (!p.system && p.charId) this.onQuestFight?.over(p, refKey); },
    fightWaits: (p, o) => { if (!p.system && p.charId && o.ref.kind === 'ref') this.onQuestFight?.waits(p, o.ref.key, o); },
    made: (p, o) => { // finding 2260
      if (!p.system && p.charId && this.phaseCapture?.relevant(this.refHome(p, o.cellKey, o.ref.key) ?? o.cellKey, o.ref.key) === true) this.scriptMade?.note(p, o);
    },
    barKept: (p, refKey, o) => !p.system && p.charId !== '' && isBar(o) && this.scriptMade?.of(p.charId, refKey)?.some((x) => isBar(x) && x.script === o.script?.toLowerCase()
      && x.args['stat'] === o.args.stat && x.args['value'] === o.args.value && o.args.op === 'mod') === true, // OT3-3405
    barTaken: (p, cellKey, refKey, vphase, o) => {
      const v = this.variants.get(cellKey, refKey, vphase), { op, value } = o.args;
      if (!v || typeof value !== 'number') return;
      if (op === 'set') { delete v.taken; return; }
      const by = `${(o.script ?? '').toLowerCase()}|${Math.abs(value)}`;
      if (op === 'mod' && value > 0) v.taken?.delete(by);
      else if (op === 'mod' && this.scriptMade?.of(p.charId, refKey)?.some((x) => isBar(x) && x.script === o.script?.toLowerCase() && x.args['stat'] === 'health' && x.args['value'] === value)) (v.taken ??= new Map()).set(by, -value);
    },
    broughtIn: (p, cellKey, refKey) => { // finding 1453
      const home = this.refHome(p, cellKey, refKey) ?? cellKey;
      const shown = (x: Player): boolean => layer(this.viewerFacts?.(this.viewerOf(x, home) ?? x.charId, home)?.[refKey], 'enabled') !== undefined;
      if (!shown(p)) return undefined;
      const mates = new Set(this.partySharers?.(p.charId) ?? []);
      return this.roster.inWorld().filter((x) => x.id !== p.id && x.system !== true && x.cellKey === p.cellKey && mates.has(x.charId) && shown(x));
    },
    onePerson: (script) => { const n = script === undefined ? 0 : this.scriptCarriers?.(script).length ?? 0; return n > 0 && n <= 8; },
  });
  /** Finding 703: the walks characters' scripts wait for (core/aiwaits.ts). */
  private readonly aiWaits = new AiWaits();
  /** Finding 2001: what scripts said while no simulator was up (core/unheard.ts). */
  private readonly unheard = new Unheard();
  /** Finding 2001 (server.ts): does the actor go with this character (phase/escort.ts)? */
  escorting?: (charId: string, refKey: string) => boolean;
  /** Finding 2001: cellKey -> its simulator's session, and when a pass first saw it there. */
  private readonly heldSince = new Map<string, { id: number; at: number }>();
  /** How long a simulator has a cell before it is told what the last one was, or nobody: it loads the cell first. */
  static TELL_AFTER_MS = 3_000;
  /** Finding 2001, every sim-peer pass: what a quest script told an NPC and no simulator knows is told to the one there is
   *  now. Through the same checks as at first, and never what the simulator that has it was told. */
  sweepOrders(): void {
    const now = Date.now(), settled = new Map<string, boolean>();
    const ready = (cellKey: string): boolean => {
      let r = settled.get(cellKey);
      if (r !== undefined) return r;
      const id = this.authority.holderOf(cellKey);
      if (id === undefined || this.roster.get(id)?.system !== true) { this.heldSince.delete(cellKey); r = false; } else {
        const s = this.heldSince.get(cellKey);
        if (s?.id !== id) this.heldSince.set(cellKey, { id, at: now });
        r = s?.id === id && now - s.at >= WorldState.TELL_AFTER_MS;
      }
      settled.set(cellKey, r);
      return r;
    };
    this.unheard.sweep(now);
    for (const p of this.roster.inWorld()) {
      if (p.system === true || !p.charId) continue;
      const can = (o: OrderInput): boolean => cellsVisible(p.cellKey, o.cellKey) && ready(o.cellKey);
      // Who goes with them by now was sent on that walk before: told of it again, he left them.
      const adrift = this.aiWaits.adrift(p.charId, (id) => this.roster.get(id) !== undefined).filter(({ o }) => can(o) && !this.unheard.newer(p.charId, o)
        && this.escorting?.(p.charId, o.ref.key) !== true && this.followedBy.get(o.ref.key)?.charId !== p.charId);
      const walks = new Map(adrift.map((w) => [w.o, w]));
      for (const o of [...this.unheard.take(p.charId, can), ...walks.keys()]) {
        // Dead since, for everybody: there is nobody to tell.
        if (o.kind !== 'resurrect' && this.cells.getCached(o.cellKey)?.actorDeaths?.[o.ref.key] !== undefined && this.variantRouteFor(p, o.cellKey, o.ref.key) === undefined) continue;
        void this.orderAgain(p, { ...o, again: true }).then((result) => {
          const walk = walks.get(o);
          if (walk && result !== 'no_holder') walk.tries = (walk.tries ?? 0) + 1; // told, it has a new entry
          if (result === 'no_holder' && !this.unheard.newer(p.charId, o)) this.unheard.add(p.charId, o); // it is gone again
          log('info', 'world.script_order_again', { from: p.name, kind: o.kind, cellKey: o.cellKey, key: o.ref.key, script: o.script ?? null, result });
        });
      }
    }
    for (const k of this.heldSince.keys()) if (!settled.has(k)) this.heldSince.delete(k);
  }
  /** Finding 2430 (server.ts): somebody who has died and come back in this session takes something. */
  onTaking?: (p: Player) => void;
  /** Finding 1378 (server.ts): the fights quest scripts ordered against their player (core/calledout.ts). */
  onQuestFight?: { begun(p: Player, o: OrderInput, quests?: string[]): void; over(p: Player, refKey: string): void; waits(p: Player, refKey: string, o?: OrderInput): void };
  /** Finding 2260 (server.ts): what characters' scripts made of story actors (core/scriptmade.ts). */
  scriptMade?: { note(p: Player, o: OrderInput): void; of(charId: string, refKey: string): readonly MadeOrder[] | undefined };
  /** A new copy stands up: as the scripts of whoever fights him made him, or else those of a friend who is in it. */
  private remakeCopy(cellKey: string, refKey: string, phase: string, first: number | undefined, again = false): void {
    const ref = parseRefKey(refKey), holderId = this.authority.holderOf(cellKey);
    const holder = holderId === undefined ? undefined : this.roster.get(holderId);
    if (!ref || holder?.system !== true) return; // nobody up: remakeCopies, with the next one
    const theirs = this.roster.inWorld().filter((p) => p.system !== true && (p.id === first || (this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE) === phase));
    for (const p of theirs.sort((a, b) => Number(b.id === first) - Number(a.id === first))) {
      const orders = this.scriptMade?.of(p.charId, refKey);
      if (!orders?.length) continue;
      const kept = this.unheard.about(p.charId, refKey).map((o) => ({ o, m: sameMade(o) })), v = this.variants.get(cellKey, refKey, phase);
      if (v?.heard?.has('hp') !== true) delete v?.taken; // OT3-3405: a body with all its health, whatever the last one had been told
      this.scriptOrders.remake(holder, p, cellKey, ref, phase, orders, again,
        (x) => kept.find(({ m }) => m?.kind === x.kind && m.script === x.script && argSig(m.args) === argSig(x.args))?.o, v?.heard);
      return;
    }
  }
  /** Finding 2260: a simulator that takes a cell builds the copies there from the record, a new one and also the same one that had let the
   *  cell go for a moment. Whether a body has stayed only the simulator knows: one that stands is not made twice (scriptorders.lua). Not
   *  those a quest put there at rest: they are made without these orders from the start. */
  private remakeCopies(cellKey: string): void {
    for (const v of this.variants.inCell(cellKey)) {
      if (v.state === 'live' && v.kind !== 'rest') this.remakeCopy(cellKey, v.refKey, v.phase, v.combat ?? v.struck, true);
    }
  }
  /** Finding 1378: one of them given again; past the repeat checks, it is not the script's own repeat. */
  orderAgain(p: Player, o: OrderInput): Promise<OrderResult> {
    return new Promise((done) => this.enqueue(async () => { done(p.inWorld ? await this.giveOrder(p, o, true) : 'out_of_reach'); }));
  }
  /** Finding 1476: the walks as the characters' records keep them (core/walkorders.ts); wired by server.ts. */
  walkOrders?: WalkOrders;
  /** A walk from before this process: told by the pass above, like all that no simulator has heard; a later word of theirs counts. */
  walkAgain(p: Player, o: OrderInput): void { if (!this.unheard.newer(p.charId, o)) this.unheard.add(p.charId, o); }
  /** He goes with them by now, or is dead in the world they stand in. */
  walkGone(p: Player, cellKey: string, refKey: string): boolean {
    return this.escorting?.(p.charId, refKey) === true || this.followedBy.get(refKey)?.charId === p.charId
      || this.deadFor(this.viewerOf(p, cellKey) ?? p.charId, cellKey, refKey) === true;
  }
  walkWait(charId: string, refKey: string): 'out' | 'done' | undefined { return this.aiWaits.stateOf(charId, refKey); }
  walkOver(charId: string, ref: ObjRef, cellKey: string, sig: string): void { this.aiWaits.overBefore(charId, ref, cellKey, sig); }
  /** Where this character's own copy of the actor stands. */
  copyPlace(p: Player, cellKey: string, refKey: string): WalkPlace | undefined {
    const phase = this.variantRouteFor(p, cellKey, refKey), v = phase === undefined ? undefined : this.variants.get(cellKey, refKey, phase);
    return v?.seenAt ?? v?.pose;
  }
  /** OT3-3454: where he stands in the world `p` sees: their own copy, else the shared one. Its place is read from the stream only
   *  while somebody asks, so the first answer may be undefined. */
  actorSpot(p: Player, cellKey: string, refKey: string): { x: number; y: number; z: number } | undefined {
    const now = Date.now();
    for (const [k, s] of this.askedSpots) if (now - s.asked > ACTOR_REF_TTL_MS) this.askedSpots.delete(k);
    const s = this.askedSpots.get(refKey) ?? { asked: now, at: new Map() };
    s.asked = now;
    this.askedSpots.set(refKey, s);
    const phase = this.variantRouteFor(p, cellKey, refKey);
    return phase === undefined ? s.at.get(BASE_PHASE) : s.at.get(phase) ?? this.copyPlace(p, cellKey, refKey);
  }
  /** Finding 2557: which body of him `p` sees here, and does it fight? A copy, or the shared one. Undefined: none (dead or absent in the
   *  world they see, or the simulator is still making the copy). */
  bodyFor(p: Player, cellKey: string, refKey: string): SeenBody | undefined {
    const phase = this.variantRouteFor(p, cellKey, refKey), v = phase === undefined ? undefined : this.variants.get(cellKey, refKey, phase);
    if (v) return v.state !== 'live' ? undefined : { body: v, shared: v.kind === 'rest', ...(v.fighting !== undefined ? { fights: v.fighting } : {}), ...(v.fighting && v.foe !== undefined ? { foe: v.foe } : {}) };
    if (this.comingCopy(p, cellKey, refKey) !== undefined || !this.refPresentFor(p, cellKey, refKey)) return undefined;
    // Off in the shared world, and nobody here sees one that has him on: then the simulator says of no phase that he is in it, and he read as there.
    if (this.cells.getCached(cellKey)?.enabled?.[refKey] === false && !this.phaseStream.tagged(this.phaseStream.judgeCell(cellKey, refKey), refKey)) {
      const says = this.ownFactsSay(p, cellKey, refKey); // (of the world they see)
      if (says === false || (says !== true && !layer(this.factsFor(p, cellKey)?.[refKey], 'enabled'))) return undefined;
    }
    const foe = this.combatOf.get(refKey);
    return { body: 'shared', shared: true, fights: foe !== undefined, ...(foe !== undefined ? { foe } : {}) };
  }
  /** Finding 1400: the walks that wait for a copy of their own (core/walkqueue.ts); server.ts sweeps it. */
  readonly walkQueue: WalkQueue = new WalkQueue({
    online: (charId) => this.roster.inWorldAs(charId).find((p) => p.system !== true),
    sees: (p, cellKey) => this.hears(p, cellKey),
    copy: (p, refKey, cellKey) => this.walkCopy(p, refKey, cellKey),
    away: (p, refKey, cellKey) => !this.standsFor(p, cellKey, refKey), // finding 2270
    unwalked: (charId, ref) => this.walkOrders?.unwalked(charId, ref.key),
    waiting: (charId, ref) => this.aiWaits.ordered(charId, ref, undefined),
    arrived: (charId, ref, cellKey) => {
      this.aiWaits.arrivedFor(charId, ref.key, cellKey);
      const p = this.roster.inWorldAs(charId)[0];
      if (!p || !this.hears(p, cellKey)) return;
      this.logArrived('queue', p, cellKey, ref.key, undefined);
      p.peer.sendEvent('ActorAI', { ...objRefToJs(ref), cellKey, done: true });
      this.aiWaits.toldNow(charId, p.id, ref.key, undefined);
    },
  });
  /** Finding 2465 (server.ts): somebody a quest sends across the room who walks as the shared one, for everybody. */
  walksHerself?: (cellKey: string, refKey: string) => boolean;
  /** Finding 1360 (server.ts): a walk of a character's own copy of an NPC (phase/fork.ts): begin, end, go on. */
  onWalkOrder?: (p: Player, cellKey: string, refKey: string) => ForkOutcome;
  onWalkEnd?: (p: Player, cellKey: string, refKey: string) => boolean;
  onCopyOrdered?: (cellKey: string, refKey: string, phase: string, home?: boolean) => void;
  /** Finding 054 (server.ts): a character's script ordered one NPC to fight another (killeffects.ts). */
  onOrderedFight?: (refKey: string, targetRecordId: string, playerId: number) => void;
  /** OT3-900 (server.ts): a script whose orders on other actors the server computes itself. */
  orderServerComputed?: (script: string) => boolean;
  /** OT3-902 (server.ts): `p`'s story disagrees with a fighter of the shared actor (scriptorders.ts). */
  /** Finding 188 (server.ts): does this client-run script read a story global (scriptStoryGlobals)? */
  orderScriptStory?: (script: string) => boolean;
  /** Finding 189 (server.ts): does this client-run script also send StartCombat (combatScripts)? */
  orderScriptCombat?: (script: string) => boolean;
  /** Finding 188: refKey -> player id -> the Fight / Alarm that player's own story set on the SHARED
   *  actor (scriptorders.ts 'private'). Their client sees these; everyone else sees the holder's. */
  private readonly privateAi = new Map<string, Map<number, Record<string, number>>>();

  /** Finding 188: one character's karrodfightstopScript / helsethScript calms the King's guards and
   *  Helseth (SetAlarm 0, SetFight 0) for THEIR duel. Applied to the shared actors it left friends'
   *  crimes in the throne room unreported, Helseth at Alarm 0 for the world, and (a duel never
   *  finished) the guards calm until the peer restarted. A calming (below the shared value, the
   *  actor fighting nobody) from a story script is kept as the reporter's view; their next order at
   *  or above the shared value ends it (the script's own restore). True = handled, not forwarded. */
  privateAiOrder(p: Player, cellKey: string, ref: ObjRef, setting: string, value: number, script: string): boolean {
    const refKey = ref.key;
    if (setting !== 'fight' && setting !== 'alarm') return false;
    if (p.system === true) return false;
    // Finding 189 (OT3-1675): a Fight RAISE from a client script that also sends StartCombat
    // (vivecArenaScript's SetFight 100 before StartCombat Player) is carried by that StartCombat's
    // per-player fork (OT3-358). On the shared actor it would turn it on every avatar: dropped.
    // A raise with no StartCombat in its script (vampire clans at 110) stays the shared order.
    if (setting === 'fight' && value > (this.sharedAi.get(refKey)?.fight ?? 30) && value >= 70
      && this.orderScriptCombat?.(script) === true && this.privateAi.get(refKey)?.get(p.id)?.fight === undefined) {
      return true;
    }
    if (script.toLowerCase() === CATTLE_SCRIPT) return false; // finding 1262: the one being struck must hold still
    if (setting === 'fight' && !NO_STORY_CALM.has(script.toLowerCase())
      && (this.orderScriptStory?.(script) === true || this.orderScriptJournal?.(script) === true) && this.calmHostile(p, cellKey, ref, value, script)) return true;
    if (this.orderScriptStory?.(script) !== true) return false;
    const shared = this.sharedAi.get(refKey)?.[setting];
    if (shared === undefined) return false; // no holder beat seen yet: the shared order, as before
    const views = this.privateAi.get(refKey);
    const mine = views?.get(p.id);
    if (value < shared && this.combatOf.get(refKey) === undefined) {
      const m = this.privateAi.get(refKey) ?? new Map<number, Record<string, number>>();
      if (m.size >= MAX_HITTERS && !m.has(p.id)) return false; // finding 1876: at 64 the 65th calmed it for everybody
      m.set(p.id, { ...m.get(p.id), [setting]: value });
      this.privateAi.set(refKey, m);
      this.sendPrivateAi(p, cellKey, ref, { [setting]: value });
      return true;
    }
    if (mine?.[setting] === undefined) return false;
    delete mine[setting];
    if (Object.keys(mine).length === 0) views!.delete(p.id);
    if (views!.size === 0) this.privateAi.delete(refKey);
    if (value !== shared) return false; // a raise past the shared value: the shared order, as before
    this.sendPrivateAi(p, cellKey, ref, { [setting]: shared });
    return true;
  }

  private calmedRecs(p: Player, cellKey: string, ref: ObjRef, script?: string): readonly string[] {
    const rec = this.contentRefId?.(this.refHome(p, cellKey, ref.key) ?? cellKey, ref.key)?.toLowerCase();
    // Who carries the script, when no table names this one (Mandas' guards): each of them says the same of itself.
    return rec !== undefined ? [rec] : script !== undefined ? this.scriptCarriers?.(script) ?? [] : [];
  }
  /** Finding 1444, from the review: a friend's script says its calm while the party's one copy stands, and once only. It went to that copy
   *  alone: with the leader gone, the friend's next copy had its record's Fight again and struck the one it followed. */
  private calmOnRecord(p: Player, cellKey: string, ref: ObjRef, value: number, script: string): void {
    if (p.system === true || !HOSTILE_BY_RECORD.has(script.toLowerCase())) return;
    const recs = this.calmedRecs(p, cellKey, ref, script);
    if (recs.length === 0 || recs.length > 8) return;
    for (const r of recs) this.ownCalm?.(p, r, value >= HOSTILE_ON_SIGHT ? undefined : value);
    log('info', 'world.hostile_calmed', { from: p.name, cellKey, key: ref.key, recs, fight: value, copy: true });
  }
  /** Finding 1444: AN ACTOR THAT ATTACKS EVERYBODY ON SIGHT, CALMED BY ONE CHARACTER'S STORY (Gualtierus Spurius and his four
   *  smugglers, Krish). Finding 188's view was drawn on that player's screen only, and the simulator's actor struck them all
   *  the same; in a fight, or by a line of a talk, the shared actor went calm for everybody. The calm is the character's own,
   *  as finding 620's from afar, and their party's. Handled = nothing about the shared actor changes. */
  private calmHostile(p: Player, cellKey: string, ref: ObjRef, value: number, script?: string): boolean {
    const shared = this.sharedAi.get(ref.key)?.fight ?? (script !== undefined && HOSTILE_BY_RECORD.has(script.toLowerCase()) ? HOSTILE_ON_SIGHT : undefined);
    const recs = this.calmedRecs(p, cellKey, ref, script);
    if (shared === undefined || shared < HOSTILE_ON_SIGHT || recs.length === 0 || recs.length > 8 || !this.ownCalm) return false;
    const views = this.privateAi.get(ref.key);
    if (value >= HOSTILE_ON_SIGHT) { // the story turned him on them again
      for (const r of recs) this.ownCalm(p, r, undefined);
      if (views?.get(p.id)?.fight === undefined) return false;
      delete views.get(p.id)!.fight;
      return false;
    }
    const m = views ?? new Map<number, Record<string, number>>();
    if (m.size >= MAX_HITTERS && !m.has(p.id)) return false;
    m.set(p.id, { ...m.get(p.id), fight: value });
    this.privateAi.set(ref.key, m);
    this.sendPrivateAi(p, cellKey, ref, { fight: value });
    let spared: Player[] = [];
    for (const r of recs) spared = this.ownCalm(p, r, value);
    // A fight he is in does not end by being calm: the script's StopCombat came a moment before the calm did.
    const foe = this.combatOf.get(ref.key), stop = this.stoppedBy.get(`${ref.key}|${p.id}`);
    if (spared.some((q) => q.id === foe) || (stop !== undefined && Date.now() - stop <= STOPPED_WITH_CALM_MS)) this.standDownFor(spared, cellKey, ref);
    log('info', 'world.hostile_calmed', { from: p.name, cellKey, key: ref.key, recs, fight: value, shared, spared: spared.length });
    return true;
  }
  /** Finding 1444: refKey|player -> when that player's script or line last stopped the actor's fight with them. */
  private readonly stoppedBy = new Map<string, number>();
  private standDownFor(players: Player[], cellKey: string, ref: ObjRef): void {
    const holder = this.roster.get(this.authority.holderOf(cellKey) ?? -1);
    if (holder?.system !== true) return;
    for (const q of players) {
      if (cellsVisible(q.cellKey, cellKey)) holder.peer.sendEvent('ScriptOrder', { ...objRefToJs(ref), cellKey, kind: 'combat', args: { on: false }, by: q.id });
    }
  }

  private sendPrivateAi(p: Player, cellKey: string, ref: ObjRef, ai: Record<string, number>): void {
    p.peer.sendEvent('ActorDisposition', { ...objRefToJs(ref), cellKey, epoch: 0, ai });
  }

  orderStoryConflict?: (p: Player, cellKey: string, refKey: string, script: string, stages?: boolean) => { global: string; fighter: string } | undefined;
  /** OT3-900: hands the SHARED actor's ash vampire weakening (core/deathweakens.ts) to the cell's
   *  holder, as a server-made ScriptOrder of kind `weaken` (no `by`: no player issued it), which the
   *  peer's scriptorders.lua gives to the actor's own script. False = no peer holds the cell. */
  sendWeaken(cellKey: string, ref: ObjRef, w: Weakening): boolean {
    const id = this.authority.holderOf(cellKey);
    const holder = id === undefined ? undefined : this.roster.get(id);
    if (holder?.system !== true) return false;
    holder.peer.sendEvent('ScriptOrder', { ...objRefToJs(ref), cellKey, kind: 'weaken', script: WEAKEN_SCRIPT,
      args: { steps: w.steps, attributes: { ...w.attributes }, dynamic: { ...w.dynamic } } });
    return true;
  }
  /** Finding 1262: the cattle `p` struck holds still for them (core/cattle.ts). */
  sendSubmission(p: Player, cellKey: string, ref: ObjRef, vphase?: string): void {
    const id = this.authority.holderOf(cellKey);
    const holder = id === undefined ? undefined : this.roster.get(id);
    if (holder?.system !== true) return;
    for (const { kind, args } of SUBMISSION) {
      holder.peer.sendEvent('ScriptOrder', { ...objRefToJs(ref), cellKey, kind, args: { ...args }, by: p.id, script: CATTLE_SCRIPT, ...(vphase !== undefined ? { vphase } : {}) });
    }
    log('info', 'world.cattle_submits', { charId: p.charId, cellKey, key: ref.key });
  }
  /** OT3-902: the human the holder last said the actor fights (ActorAI combat); undefined = none. */
  combatTargetOf(refKey: string): number | undefined { return this.combatOf.get(refKey); }
  /** OT3-357: is a player other than `playerId` in conversation with the ref? (quests.ts) */
  talkedToByOther?: (refKey: string, playerId: number) => boolean;
  /** Finding 1284: a line of `playerId`'s own set this actor on them. */
  onTalkFight?: (refKey: string, playerId: number) => void;
  /** OT3-358 (phase/fork.ts): fork `refKey` (home `home`) for `p` ahead of a scripted StartCombat. */
  onCombatOrderFork?: (p: Player, home: string, refKey: string) => 'forked' | 'already' | 'capped' | 'unlicensed' | 'not_forkable' | 'no_player' | 'refused';
  /** OT3-271 (phase/escort.ts): a quest script's follow / escort order on a ref (home `home`,
   *  standing in `cellKey` for the player), and a non-follow order on an escorted one. */
  onEscortOrder?: (p: Player, home: string, cellKey: string, refKey: string,
    escort?: EscortOrder) => 'forked' | 'already' | 'capped' | 'refused' | 'not_relevant';
  /** Finding 1463: does `p` lead `refKey` already, on the way to another place than `to`? */
  escortSentOn?: (p: Player, refKey: string, to: { x: number; y: number; z: number; cell?: string }) => boolean;
  /** `spoken` false: the client's own report, outside a conversation (escort.ts orderOnEscorted). */
  onEscortOrderEnd?: (p: Player, refKey: string, spoken?: boolean) => boolean;

  /** A viewer's phase key for a cell: their character's (a stronghold guest: the host's);
   *  undefined = base. A system peer has none (it holds every phase). */
  private viewerPhaseKey(p: Player, cellKey: string): string | undefined {
    if (this.playerPhaseKey?.anyIn?.(cellKey) === false) return undefined; // finding 1022
    const c = this.viewerOf(p, cellKey);
    return c === undefined ? undefined : this.playerPhaseKey?.(c, cellKey);
  }

  /** OT3-273: the peer key `p`'s avatar is tagged with in `cellKey` (AvatarPhase,
   *  PlayerCellChange): the key of the world they see there. Undefined = base / system. */
  // OT3-801: a human in the base phase is tagged BASE_PHASE (untagged meets every phase on the peer).
  avatarPhaseKey(p: Player, cellKey: string): string | undefined { return this.viewerPhaseKey(p, cellKey) ?? (p.system === true ? undefined : BASE_PHASE); }

  /** Finding 2533, [rules] fightsOverBorders: THE PLAYER'S HALF. A key is a cell's own, so a body one step over an outdoor border met nothing of
   *  its world that stands on the other side: the opponent of its private fight, an enemy a quest brought in. It has the keys its world
   *  has in the cells beside this one as well (never base, which is one word for every cell). Empty: nothing to say. */
  fightsOverBorders = false;
  besideField(p: Player, cellKey: string): { beside?: string[] } {
    if (!this.fightsOverBorders || p.system === true || !parseExterior(cellKey)) return {};
    const own = this.viewerPhaseKey(p, cellKey), keys = new Set<string>();
    for (const c of cellsAround(cellKey)) {
      const k = this.viewerPhaseKey(p, c);
      if (k !== undefined && k !== BASE_PHASE && k !== own) keys.add(k);
    }
    return keys.size > 0 ? { beside: [...keys].sort() } : {};
  }

  /** Is `refKey` present in the phase `p` sees `cellKey` in? Untagged refs, unphased cells and
   *  the system peer: always. One map lookup per call; no scan. */
  refPresentFor(p: Player, cellKey: string, refKey: string): boolean {
    if (p.system === true) return true;
    if (refKey.charCodeAt(0) === 110 /* n */ && isGhostNetRef(refKey)) return false; // OT3-274: a ghost is nobody's to touch
    if (refKey.charCodeAt(0) === 110 /* n */ && this.privateSpawns.size > 0) { // OT3-278: another character's private spawn
      if (this.spawnShown(p, cellKey, refKey) === false) return false;
    }
    if (refKey.charCodeAt(0) === 110 /* n */) { // OT3-805: a phase spawn is in its phases only
      const phases = this.cells.getCached(cellKey)?.placed[refKey]?.phases;
      if (phases && !phases.includes(this.avatarPhaseKey(p, cellKey) ?? BASE_PHASE) && !this.summonedIn(p, cellKey, refKey)) return false;
    }
    // OT3-1165: a tagged actor that wandered out of the cell whose phase view tagged it (its tag
    // home) is judged there, with the viewer's key FOR THAT CELL: the cell it stands in has no tag
    // for it, and read as untagged it reached every viewer (duma gro-lag2 in -9,5).
    const judge = this.phaseStream.judgeCell(cellKey, refKey);
    // Finding 1763: no place for their world on the peer (budget.ts): their key is in no tag for as long as that lasts. Judged as the
    // base, the quest person on their own screen was refused to them once somebody else at that step had a place.
    if (this.waitsForPlace(p, judge)) return this.ownFactsSay(p, judge, refKey) ?? this.phaseStream.present(judge, refKey, BASE_PHASE);
    if (!this.phaseStream.tagged(judge, refKey)) return true; // unphased cell, or a ref no phase changes (finding 1035: said before the viewer's key is worked out)
    const key = this.viewerPhaseKey(p, judge) ?? BASE_PHASE;
    // Finding 1060: the character's phase changed a moment ago (a stage just written) and the peer,
    // whose tags these are, has not been sent it: the key is in no tag, and every actor somebody
    // else has dead or turned on read as absent. Their own fact, else the base world, says it.
    if (!this.phaseStream.answersFor(judge, refKey, key)) {
      return this.ownFactsSay(p, judge, refKey) ?? this.phaseStream.present(judge, refKey, BASE_PHASE);
    }
    return this.phaseStream.present(judge, refKey, key);
  }
  /** Does `refKey` stand in `cellKey` in the world `p` sees, by the facts of that world? Undefined: they say nothing about it. */
  private ownFactsSay(p: Player, cellKey: string, refKey: string): boolean | undefined {
    const fact = this.factsFor(p, cellKey)?.[refKey];
    if (fact?.t === 'enabled') return true;
    if (fact?.t === 'dead' || fact?.t === 'disabled' || (fact?.t === 'moved' && fact.cell !== cellKey)) return false;
    return this.refHome(p, cellKey, refKey) !== undefined ? true : undefined; // a quest moved it here
  }

  /** OT3-1063 finding 066: does `p`'s OWN world agree with the world they are looking at about
   *  `refKey`? True when they see their own world (alone, the anchor, the sim peer); for a party
   *  follower or a stronghold guest, true when their own character's fact about the actor is the
   *  one of the character whose world they see (both none, or the same kind): an actor the anchor's
   *  hunt enabled, or the anchor's facts keep alive, is not in a follower's own world. */
  ownWorldAgrees(p: Player, cellKey: string, refKey: string): boolean {
    const seen = this.viewerOf(p, cellKey);
    if (p.system === true || seen === undefined || seen === p.charId) return true;
    const home = this.refHome(p, cellKey, refKey) ?? cellKey;
    const theirs = this.viewerFacts?.(seen, home)?.[refKey], mine = this.viewerFacts?.(p.charId, home)?.[refKey];
    // OT3-1063 FINDING 197 (OT3-1691): a `forked` fact is the same actor, alive, in a fight copy (fork.ts): a
    // friend who partied up mid-fight and followed the anchor into the fork has that actor in their
    // own world too (the untouched original). Read as "not theirs", a Morag Tong writ holder who
    // helped kill the copy was refused its OnDeath (BILL_MT_Writ*: Journal 80/90) while finding 196
    // wrote the death into their world: the target dead for them, the writ stranded at 10.
    // Finding 760: and so is one a quest gave something, unlocked or set down elsewhere in its own cell:
    // only whether it stands there counts, not what it carries.
    const kind = (f: Fact | undefined): string | null => (f?.t === 'dead' || f?.t === 'disabled' ? f.t
      : crossCell(home, f) ? `moved:${f.cell}` : layer(f, 'enabled') ? 'enabled' : null);
    return kind(theirs) === kind(mine);
  }

  /** OT3-400: does the world of this character in `cellKey` wait for a place on the peer right now (server.ts: PhaseBudget)?
   *  Finding 1763: asked by character. The key of a waiting world is withheld (facts.ts keyOf), so asked by key it was never true. */
  phaseWaits?: (cellKey: string, whose: () => string | undefined) => boolean;
  private waitsForPlace(p: Player, cellKey: string): boolean { return this.phaseWaits?.(cellKey, () => this.viewerOf(p, cellKey)) === true; }

  /** OT3-400 (decision OT3-423): a capped viewer's own facts have `refKey` dead or disabled. Their
   *  peer key fell back to BASE, where the ref stands, so their hits on it are dropped at the
   *  combat router. False for the sim peer, an uncapped viewer, and any ref their world shows. */
  cappedHides(p: Player, cellKey: string, refKey: string): boolean {
    if (p.system === true || !this.waitsForPlace(p, cellKey)) return false;
    const t = this.factsFor(p, cellKey)?.[refKey]?.t;
    return t === 'dead' || t === 'disabled';
  }

  /** OT3-274: a request naming a ghost target (a viewer-local object with no server ref). */
  ghostRefused(p: Player, name: string, refKey: string): void {
    metrics.phaseRefused.inc({ event: name });
    log('warn', 'phase.refused', { from: p.name, name, refKey, reason: 'ghost' });
  }

  /** OT3-785: THE KILLER LOOTS THE SHARED CORPSE WHILE IT LIES THERE. A storied shared death is a
   *  `dead` fact for its credited witnesses (fork.ts sharedDeath), which makes the ref absent from
   *  their phase, yet their view shows the base's corpse (facts.ts applyViewerFacts keeps a ref
   *  that is dead in the base in `deaths`) and questloot.ts says that corpse is looted from each
   *  character's own view until the grace pays what is still owed. Their open and take of it were
   *  refused absent_in_phase (s712: A's take of Dandras' contract). True while the base still
   *  has the death row and the character's fact is `dead`; once the row resets the fact hides
   *  the body and this is false again. */
  sharedCorpseOf(p: Player, doc: CellDoc, cellKey: string, refKey: string): boolean {
    if (p.system === true || doc.actorDeaths?.[refKey] === undefined) return false;
    return this.factsFor(p, cellKey)?.[refKey]?.t === 'dead';
  }

  /** OT3-803: is `refKey` in the BASE phase of `cellKey` (an unphased cell or an untagged ref: yes)?
   *  False = the peer holds it only in some characters' phases (a quest-enabled copy). */
  refInBase(cellKey: string, refKey: string): boolean {
    const judge = this.phaseStream.judgeCell(cellKey, refKey); // OT3-1165
    if (!this.phaseStream.phased(judge)) return true;
    return this.phaseStream.present(judge, refKey, BASE_PHASE);
  }

  /** Is there a body of `refKey` for `p` here, the shared one, a copy, or one a quest moved here? */
  private standsFor(p: Player, cellKey: string, refKey: string): boolean {
    if (this.variantRouteFor(p, cellKey, refKey) !== undefined || this.refHome(p, cellKey, refKey) !== undefined) return true;
    // Whose home is far from here carries no tag here, and without one everybody counts as present (Rigmor's is a hut, his walk is outdoors).
    const home = this.contentActorCell?.(refKey), seen = home === undefined ? undefined : this.viewerOf(p, cellKey);
    if (home !== undefined && seen !== undefined && seen !== p.charId && home.toLowerCase() !== cellKey.toLowerCase() && !cellsVisible(home, cellKey)) return false;
    return this.refPresentFor(p, cellKey, refKey);
  }
  /** Finding 2270: `refKey` is not in the world `p` sees here, somebody else's (their party's leader's), and stands in `p`'s own: the cell it stands
   *  in there, the named one or one beside it, and its home, under which their own story has it (who followed them out of a door may have been left on the other side of an edge). */
  awayWithLeader(p: Player, cellKey: string, refKey: string): { cellKey: string; home: string } | undefined {
    const seen = this.viewerOf(p, cellKey);
    if (p.system === true || !p.charId || seen === undefined || seen === p.charId || this.standsFor(p, cellKey, refKey)) return undefined;
    const row = this.viewerArrivals?.(p.charId, cellKey)?.find((r) => r.refKey === refKey);
    if (row) return { cellKey, home: row.from }; // a quest of theirs moved it here
    const known = this.contentActorCell?.(refKey), home = known === undefined || known.toLowerCase() === cellKey.toLowerCase() ? cellKey : known;
    const mine = this.viewerFacts?.(p.charId, home)?.[refKey] ?? this.viewerFacts?.(p.charId, cellKey)?.[refKey];
    if (mine?.t === 'dead' || mine?.t === 'disabled') return undefined;
    const at = layer(mine, 'moved')?.cell ?? home;
    if (at !== cellKey && (!cellsVisible(p.cellKey, at) || this.standsFor(p, at, refKey))) return undefined;
    const there = at !== home || layer(mine, 'enabled') !== undefined || this.phaseStream.present(this.phaseStream.judgeCell(home, refKey), refKey, BASE_PHASE);
    return there ? { cellKey: at, home } : undefined;
  }

  /** A request on a ref absent from the requester's phase: refused, logged and counted. True =
   *  refused (the caller answers with its own refusal shape). */
  phaseRefused(p: Player, name: string, cellKey: string, refKey: string): boolean {
    // Finding 567: a copy at rest that fell to somebody else is theirs to search; for `p` it rises in a moment.
    const v = p.system === true || !this.variants.hasAny(cellKey) ? undefined : this.variants.get(cellKey, refKey, this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE);
    const theirs = v?.state !== 'dead' || !v.owners || v.owners.has(p.charId);
    // Finding 1991: moved here in their own world, it is here, whichever cell the simulator was last sent its tag with (judgeCell: next door).
    if (theirs && (this.refPresentFor(p, cellKey, refKey) || this.refHome(p, cellKey, refKey) !== undefined)) return false;
    metrics.phaseRefused.inc({ event: name });
    log('warn', 'phase.refused', { from: p.name, name, cellKey, refKey, reason: theirs ? PHASE_REFUSED : 'not_their_kill' });
    return true;
  }

  // OT3-829: WHICH PHASES THE PEER HAS ACTUALLY APPLIED, per cell. A viewer's peer key for a
  // cell is admitted by the budget (and their stream group set) the moment they arrive or a fact
  // changes, but the peer only learns the new phase with the cell state that follows, on the cell's
  // lane, and keeps streaming what it simulated before until it has processed it: untagged (a cell
  // it held unphased) or under the old tag sets. Relayed to that viewer, those frames carry actors
  // their phase lacks -- s660 on 780a3d98: A relogged after killing Vivec privately, A's key had
  // been released while A was away, and A's new client got one batch of the living Vivec. So a
  // viewer whose non-base key the holder has not acknowledged (ActorPhaseSetsApplied, the peer's
  // echo of ActorPhaseSets.gen) gets none of the cell's actor batches until it has. A peer that
  // never acknowledges (an older build) is trusted after PHASE_ACK_FALLBACK_MS, logged.
  static PHASE_ACK_FALLBACK_MS = 2_000;
  // OT3-1063 finding 459: a wait nobody has asked about for this long belongs to a viewer who left
  // before the answer. The key is a hash of the facts, so it comes back whenever somebody holds
  // those facts again, and the old wait read as "timed out" on their first frame (live: 5 days).
  static PHASE_WAIT_STALE_MS = 10_000;
  private phaseSetsGen = 0;
  private readonly peerAck = new Map<string, { peerId: number; held: Set<string>; pending?: { gen: number; keys: Set<string> }; waiting: Map<string, { since: number; last: number }> }>();
  private peerAckOf(peer: Player, cellKey: string): { peerId: number; held: Set<string>; pending?: { gen: number; keys: Set<string> }; waiting: Map<string, { since: number; last: number }> } {
    let a = this.peerAck.get(cellKey);
    // Another peer (a restart, a region handoff) has applied nothing of what the last one held.
    if (!a || a.peerId !== peer.id) this.peerAck.set(cellKey, (a = { peerId: peer.id, held: new Set(), waiting: new Map() }));
    return a;
  }
  /** The holder's answer to ActorPhaseSets: it now simulates (and tags) the phases of state `gen`. */
  private phaseSetsApplied(peer: Player, value: LValue | undefined): void {
    const body = value instanceof Map ? value : undefined;
    const cellKey = body ? str(body.get('cellKey'), MAX_CELL_KEY) : undefined;
    const gen = body ? finite(body.get('gen')) : undefined;
    if (!peer.system || !cellKey || gen === undefined) { this.invalid(peer, 'ActorPhaseSetsApplied'); return; }
    const a = this.peerAck.get(cellKey);
    if (!a || a.peerId !== peer.id || !a.pending || gen < a.pending.gen) return; // an older state's echo
    for (const k of a.pending.keys) { a.held.add(k); a.waiting.delete(k); }
    a.pending = undefined;
  }
  /** Must `p` wait for `holder` to apply their phase of `cellKey` before getting its actor batches? */
  private awaitsPeerPhase(holder: Player, p: Player, cellKey: string): boolean {
    if (p.system === true) return false;
    const key = this.viewerPhaseKey(p, cellKey);
    if (key === undefined || key === BASE_PHASE) return false;
    const a = this.peerAckOf(holder, cellKey);
    if (a.held.has(key)) return false;
    const now = Date.now();
    const w = a.waiting.get(key);
    if (w === undefined || now - w.last > WorldState.PHASE_WAIT_STALE_MS) {
      for (const [k, v] of a.waiting) if (now - v.last > WorldState.PHASE_WAIT_STALE_MS) a.waiting.delete(k);
      a.waiting.set(key, { since: now, last: now });
      return true;
    }
    w.last = now;
    if (now - w.since < WorldState.PHASE_ACK_FALLBACK_MS) return true;
    a.waiting.delete(key);
    a.held.add(key);
    log('warn', 'phase.peer_ack_timeout', { cellKey, key, waitedMs: now - w.since, pending: a.pending?.keys.has(key) === true });
    return false;
  }

  /** The peer was just sent this cell's state; `body.phaseRefs` is what it now holds tagged.
   *  Records it, tells the peer the tag-set ids its batches must carry (ActorPhaseSets, only when
   *  the cell is or was phased), and keeps the interest index's phase groups in step. */
  private notePeerPhases(peer: Player, cellKey: string, body: Record<string, JsLike>): void {
    const sets = this.phaseStream.peerState(cellKey, body['phaseRefs'] as Record<string, string[]> | undefined,
      variantTagSets(this.variants.inCell(cellKey))); // OT3-268: each variant streams under its own [K]
    // OT3-829: the peer keys this state holds; the ones the peer has not acknowledged yet wait for
    // its ActorPhaseSetsApplied (echoing `gen`). A key dropped from the state stops counting at once.
    const keys = new Set(Object.keys(this.phaseOverlays?.(cellKey) ?? {}));
    this.phaseStream.noteKeys(cellKey, keys);
    const ack = this.peerAckOf(peer, cellKey);
    for (const k of [...ack.held]) if (!keys.has(k)) ack.held.delete(k);
    // Finding 447: nor does a wait for it go on: counted from an earlier visit, it was over at once.
    for (const k of [...ack.waiting.keys()]) if (!keys.has(k)) ack.waiting.delete(k);
    const fresh = [...keys].some((k) => !ack.held.has(k));
    const gen = ++this.phaseSetsGen;
    if (fresh) ack.pending = { gen, keys };
    else ack.pending = undefined;
    if (!sets && !fresh) return;
    peer.peer.sendEvent('ActorPhaseSets', { ...(sets ?? { cellKey, sets: {} }), gen } as unknown as JsLike);
    if (!sets) return;
    if (this.phaseStream.phased(cellKey)) this.roster.interest.trackPhases(cellKey);
    else this.roster.interest.untrackPhases(cellKey);
  }

  /** An actor event about `refKey`: relayed like relayCellExcept, but not to a viewer whose
   *  phase (for `tagCell`, the actor's own cell) lacks the actor. Discrete and low-rate, so the
   *  per-recipient check is fine; an unphased cell takes the plain path. */
  /** `alt` (OT3-530): the viewers `to` selects get `alt.body` instead (null: nothing). */
  private relayActor(cellKey: string, exceptId: number, name: string, body: JsLike, refKey: string, tagCell = cellKey,
    alt?: { body: JsLike | null; to: (p: Player) => boolean; not?: ReadonlySet<number> }): void {
    const vphase = variantPhaseOf(body); // OT3-268: an event about a variant reaches its phase only
    if (vphase !== undefined) { this.relayVariant(cellKey, exceptId, name, body as Record<string, JsLike>, vphase, tagCell, alt); return; }
    // OT3-278: never to a character in creation -- it runs these actors itself (authorityEnter).
    const phased = this.phaseStream.phased(this.phaseStream.judgeCell(tagCell, refKey)); // OT3-1165: or its tag home
    const send = (b: JsLike, a: JsLike | null) => this.roster.interest.hearers(cellKey, (peer) => this.hears(peer, cellKey), (p) => {
      if (p.id === exceptId || !actorStreamed(p) || (phased && !this.refPresentFor(p, tagCell, refKey))) return;
      let use = alt && alt.to(p) ? a : b;
      // Finding 188: their own calming of this actor stays theirs under the holder's beats.
      const view = name === 'ActorDisposition' ? this.privateAi.get(refKey)?.get(p.id) : undefined;
      if (view && use !== null && typeof use === 'object' && !Array.isArray(use)) {
        const ai = (use as Record<string, JsLike>)['ai'];
        if (ai !== null && typeof ai === 'object' && !Array.isArray(ai)) use = { ...(use as Record<string, JsLike>), ai: { ...(ai as Record<string, JsLike>), ...view } };
      }
      if (use !== null) p.peer.sendEvent(name, use);
    });
    fanOut(body, (b) => (alt && alt.body !== null ? fanOut(alt.body, (a) => send(b, a)) : send(b, null)));
  }

  // ------------------------------------------------- OT3-268: phase-only variants (phase/variants.ts)

  /** (cell, original refKey, phase) -> the peer's runtime copy of that actor, in that phase only. */
  readonly variants = new VariantRegistry();
  /** A variant died on the peer. Not written to the shared cell doc: P7/P8 record the fact for
   *  the characters in its phase from this (refKey is the ORIGINAL's). */
  onVariantDeath?: (death: VariantDeath) => void;
  /** OT3-1063 finding 496: does `p` only walk along with this escort copy (escort.ts guestOf)? Finding 2265: whoever struck it does not. */
  variantGuest?: (p: Player, cellKey: string, refKey: string, phase: string, recordId?: string, kill?: { recordId: string; cellKey: string; refKey: string; killerId?: number; hitters?: number[] }) => boolean;
  /** Finding 1180: did `p` only stand by at the death of this fight copy, their own story with the dead going on? 'walks' (finding 2265):
   *  the copy walked with them, and the walk goes on: they are told of no death. */
  variantSpared?: (p: Player, phase: string, kill: { recordId: string; cellKey: string; refKey: string; killerId?: number; foe?: number; hitters?: number[] }) => boolean | 'walks';
  /** Finding 740: what the NPCs who walk with a character carry (phase/followerpack.ts). */
  followerPacks?: FollowerPacks;
  /** Finding 630: a script stood a variant up again (forks.noteRevive). */
  onVariantRevive?: (cellKey: string, refKey: string, phase: string) => void;

  /** The peer's view of a cell: every active phase side by side (OT3-206), then the variants
   *  (the original retagged "every phase but K", a `variants` row per live one). */
  private withPeerView(cellKey: string, body: Record<string, JsLike>,
    overlays: Record<string, PhaseOverlay> | undefined = this.phaseOverlays?.(cellKey)): void {
    const away = this.movableAway?.(cellKey) ?? []; // finding 2761
    if (away.length > 0) body['disabled'] = [...new Set([...(body['disabled'] as string[]), ...away])];
    withPeerPhases(body, overlays);
    // Finding 903: a private spawn this engine builds from its row stands in its owner's world only
    // (finding 120), as one it places itself does (QuestSpawn `phase`).
    const doc = this.cells.getCached(cellKey);
    if (doc && Object.values(doc.placed).some((p) => p.owner)) {
      body['placed'] = (body['placed'] as Record<string, JsLike>[]).map((p) => {
        const owner = doc.placed[netRefKey(p['netId'] as number)]?.owner;
        return owner ? { ...p, own: WorldState.tagOf(owner) } : p;
      });
    }
    this.syncArrivalVariants(cellKey, overlays);
    if (this.variants.hasAny(cellKey)) withPeerVariants(body, this.variants.inCell(cellKey), Object.keys(overlays ?? {}),
      (refKey, phase) => this.variantInv(cellKey, refKey, phase), (v) => {
        if (v.from === undefined) { const sold = this.soldBeside(doc, v.refKey, v.sold); if (sold) v.sold = sold; } // finding 2594
        const pack = this.followerPacks?.carried(cellKey, v.refKey, v.phase);
        if (pack) v.ownThings = (pack.origin ?? []).map((i) => ({ id: i.id, n: i.n }));
        return pack && packCounts(pack);
      });
  }

  /** OT3-271: every active key whose overlay holds a ref moved in from another cell gets an
   *  at-rest variant of it here (at the fact's pose); an at-rest variant no active key asks for
   *  any more (the fact changed) goes. Escort variants (escort.ts) are left alone. Runs while
   *  the peer's body is built, so the rows below already reflect it. */
  private syncArrivalVariants(cellKey: string, overlays: Record<string, PhaseOverlay> | undefined): void {
    const want = new Map<string, { k: string; r: string; row: ArrivalRow }>();
    for (const [k, o] of Object.entries(overlays ?? {})) {
      for (const r of o.arrived ?? []) {
        const row = this.arrivalFor?.(cellKey, k, r);
        if (row && row.id === undefined) want.set(`${r}|${k}`, { k, r, row }); // an escort still walking it owns its variant
      }
    }
    // Finding 2154: who goes, goes first. In a cell with all sixteen copies out the place of one that was no longer needed came
    // free after the newcomer had been refused, and nothing looked again until something else in the cell changed.
    for (const v of this.variants.inCell(cellKey)) {
      if (v.kind === 'rest' && !want.has(`${v.refKey}|${v.phase}`)) {
        this.variants.retire(cellKey, v.refKey, v.phase);
        this.calmVariantFight(cellKey, v); // OT3-679
        log('info', 'phase.variant_retire', { cellKey, key: v.refKey, phase: v.phase, why: 'relocation_gone', state: v.state });
      }
    }
    const empty = this.emptied.get(cellKey);
    for (const slot of empty ?? []) if (!want.has(slot)) empty!.delete(slot);
    if (empty?.size === 0) this.emptied.delete(cellKey);
    for (const { k, r, row } of want.values()) {
      if (empty?.has(`${r}|${k}`) && !this.phaseHasMembers(cellKey, k)) continue; // sweepVariants asks again when somebody is back
      const have = this.variants.get(cellKey, r, k);
      if (have?.kind === 'escort') continue;
      if (have?.kind === 'rest') { // finding 765: it stands where it was last seen, not back at the quest's spot
        if (this.restRises(cellKey, have)) this.raiseRest(cellKey, have);
        have.viewers = this.phaseChars(cellKey, k);
        continue;
      }
      const pose = { x: row.pos[0], y: row.pos[1], z: row.pos[2], rotZ: row.rot[2] };
      const res = this.variants.request(cellKey, r, k, { from: row.from, pose, kind: 'rest' });
      if (!res.ok) { log('warn', 'phase.variant_refused', { cellKey, key: r, phase: k, reason: res.reason, why: 'relocated' }); continue; }
      res.variant.place = row.pos.join();
      res.variant.viewers = this.phaseChars(cellKey, k);
      if (res.created) log('info', 'phase.relocated_variant', { cellKey, key: r, phase: k, from: row.from });
    }
  }

  /** Finding 765: how long a copy at rest lies dead for those whose kill it was not. */
  static REST_RISE_MS = 2000;

  /** Finding 2598: cell -> ref -> in whose world (a character's id; '*': the shared one) its own script was the last to raise it, and it has not
   *  died since. Her script counts her deaths on each page. Whoever left after a death and comes back finds her in no list of the dead, and their page
   *  stood her up as somebody the world had forgotten: with her count at 0. */
  private readonly raised = new Map<string, Map<string, Set<string>>>();
  private noteRaised(cellKey: string, refKey: string, vphase: string | undefined, byScript: boolean, causer?: string): void {
    let at = this.raised.get(cellKey);
    if (!byScript && !at?.has(refKey)) return;
    const who = new Set<string>(vphase === undefined ? ['*'] : this.variants.get(cellKey, refKey, vphase)?.owners ?? []);
    if (causer !== undefined) who.add(causer);
    if (vphase !== undefined && vphase !== BASE_PHASE) for (const p of this.roster.inWorld()) if (p.system !== true && p.charId && (this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE) === vphase) who.add(this.viewerOf(p, cellKey) ?? p.charId);
    if (byScript) {
      if (!at) {
        if (this.raised.size >= 1024) this.raised.delete(this.raised.keys().next().value!);
        this.raised.set(cellKey, (at = new Map()));
      }
      at.set(refKey, new Set([...at.get(refKey) ?? [], ...who]));
      return;
    }
    const had = at!.get(refKey)!;
    if (vphase === undefined) had.clear(); else for (const c of who) had.delete(c);
    if (had.size === 0) at!.delete(refKey);
    if (at!.size === 0) this.raised.delete(cellKey);
  }
  private withRaised(p: Player, cellKey: string, body: Record<string, JsLike>): Record<string, JsLike> {
    const at = p.system === true ? undefined : this.raised.get(cellKey);
    if (!at) return body;
    const viewer = this.viewerOf(p, cellKey) ?? p.charId, dead = new Set(body['deaths'] as string[] | undefined ?? []);
    const refs = [...at].filter(([ref, who]) => !dead.has(ref) && (who.has(viewer) || who.has('*'))).map(([ref]) => ref);
    return refs.length > 0 ? { ...body, raised: refs } : body;
  }

  /** Finding 567: a cell state says a copy of `p`'s world that lies dead lies there. The facts say where the quest put
   *  it, or that it fights: whoever walked in met it on its feet, and a client stands up a body no state lists. */
  private withFallenCopies(p: Player, cellKey: string, body: Record<string, JsLike>): Record<string, JsLike> {
    return this.withRaised(p, cellKey, this.withFallen(p, cellKey, body));
  }
  private withFallen(p: Player, cellKey: string, body: Record<string, JsLike>): Record<string, JsLike> {
    if (p.system === true || !this.variants.hasAny(cellKey)) return body;
    const phase = this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE;
    const gone = body['disabled'] as string[] | undefined;
    const down = this.variants.inCell(cellKey).filter((v) => v.state === 'dead' && v.phase === phase && gone?.includes(v.refKey) !== true);
    if (down.length === 0) return body;
    const out: Record<string, JsLike> = { ...body, deaths: [...new Set([...((body['deaths'] as string[] | undefined) ?? []), ...down.map((v) => v.refKey)])] };
    for (const at of ['foreign', 'moved']) for (const v of down) {
      const spots = out[at] as Record<string, Record<string, JsLike>> | undefined;
      if (v.pose && spots?.[v.refKey]) out[at] = { ...spots, [v.refKey]: { ...spots[v.refKey], ...v.pose } };
    }
    return out;
  }

  /** Finding 567: ...and not before the eyes of who killed it: a killer who stands in the world of a friend
   *  whose kill it was not (the friend leads) had two seconds to search the body. */
  private restRises(cellKey: string, v: Variant): boolean {
    if (v.kind !== 'rest' || v.state !== 'dead' || steadyNow() - (v.diedAt ?? 0) < WorldState.REST_RISE_MS) return false;
    return !v.owners || ![...this.phaseChars(cellKey, v.phase)].some((c) => v.owners!.has(c));
  }

  /** Finding 765: a copy at rest somebody else killed stands up again, a new body on the holder (the dead
   *  one went with the cell state in between), for those who still have the NPC there. */
  private raiseRest(cellKey: string, v: Variant): void {
    this.variants.noteRevive(cellKey, v.refKey, v.phase);
    this.calmVariantFight(cellKey, v);
    for (const k of ['stats', 'foe', 'fighting', 'fightSeenBy', 'diedAt', 'owners'] as const) delete v[k];
    const ref = parseRefKey(v.refKey);
    if (ref) this.relayVariant(cellKey, this.authority.holderOf(cellKey) ?? 0, 'ActorRevive', { ...objRefToJs(ref), cellKey, [VARIANT_FIELD]: v.phase, script: true }, v.phase, cellKey);
    log('info', 'phase.rest_risen', { cellKey, key: v.refKey, phase: v.phase });
  }

  /** The characters (humans, in world) in phase `phase` of `cellKey`, in or beside it. */
  private phaseChars(cellKey: string, phase: string): Set<string> {
    const out = new Set<string>();
    for (const p of this.roster.inWorld()) {
      if (p.system !== true && cellsVisible(p.cellKey, cellKey) && (this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE) === phase) out.add(p.charId);
    }
    return out;
  }

  /** Finding 765: a quest effect gave the viewers of a copy at rest another key here. The body they talk to
   *  or fight goes with them, before the holder is told the new keys: with the one it fights, else with
   *  most of them. Whoever stays behind gets a copy of their own from the next cell state. Finding 769: when
   *  their quest sets down anew the one they fight, that one goes there, as in a private fight. */
  rekeyRest(cellKey: string): void {
    const holder = this.authority.holderOf(cellKey);
    const peer = holder === undefined ? undefined : this.roster.get(holder);
    if (peer?.system !== true || !this.variants.hasAny(cellKey)) return;
    let moved = false;
    for (const v of this.variants.inCell(cellKey)) {
      if (v.kind !== 'rest' || v.state !== 'live' || !v.viewers) continue;
      const votes = new Map<string, number>();
      let to: string | undefined, at: ArrivalRow | undefined;
      for (const p of this.roster.inWorld()) {
        if (p.system === true || !v.viewers.has(p.charId) || !cellsVisible(p.cellKey, cellKey)) continue;
        const k = this.viewerPhaseKey(p, cellKey);
        const row = k === undefined ? undefined : this.arrivalFor?.(cellKey, k, v.refKey);
        if (k === undefined || !row || row.id !== undefined || (row.pos.join() !== v.place && p.id !== v.foe)) continue;
        votes.set(k, (votes.get(k) ?? 0) + 1);
        if (p.id === v.foe) { to = k; at = row; }
      }
      to ??= votes.has(v.phase) ? v.phase : [...votes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
      if (to === undefined || to === v.phase) continue;
      const there = this.variants.get(cellKey, v.refKey, to);
      if (there && (there.kind !== 'rest' || there.fighting || !v.fighting)) continue;
      const phase = v.phase;
      if (!this.variants.rehome(cellKey, v.refKey, phase, cellKey, to)) continue;
      peer.peer.sendEvent('VariantRehome', { ref: v.refKey, phase, toCellKey: cellKey, toPhase: to });
      this.onVariantRenamed?.(cellKey, v.refKey, phase, cellKey, to);
      this.scriptOrders.forgetCopyFight(v.refKey, phase, true); // finding 1479
      const ref = parseRefKey(v.refKey);
      if (ref && at && at.pos.join() !== v.place) {
        const [x, y, z] = at.pos, rotZ = at.rot[2];
        v.place = at.pos.join(); v.pose = { x, y, z, rotZ }; delete v.seenAt; delete v.restAt;
        peer.peer.sendEvent('ActorAI', { ...objRefToJs(ref), cellKey, position: { x, y, z, rotZ }, [VARIANT_FIELD]: to });
      }
      log('info', 'phase.rest_rekeyed', { cellKey, key: v.refKey, phase, toPhase: to });
      moved = true;
    }
    if (moved) this.resendPeerCell(cellKey);
  }

  /** OT3-272: the invDelta a variant of `refKey` for `phase` carries: what its members (humans
   *  who see the cell in that phase, their effective world's facts) agree on (inventory.ts). */
  private variantInv(cellKey: string, refKey: string, phase: string): Record<string, number> | undefined {
    if (!this.viewerFacts) return undefined;
    const deltas: (Record<string, number> | undefined)[] = [];
    for (const p of this.roster.inWorld()) {
      if (p.system === true || !cellsVisible(p.cellKey, cellKey) || (this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE) !== phase) continue;
      deltas.push(itemsOf(this.factAt(p, cellKey, refKey).fact));
    }
    return variantInvDelta(deltas);
  }

  /** Finding 763: does a quest that places the actor `refKey` within `cellKey` for `p` leave the running
   *  one alone and give them a copy at the place? Not in a fight: a private one's copy, or the shared
   *  one while it fights (Dagoth Ur goes to the Heart in the middle of his), is moved itself. Finding 768:
   *  one that quests brought in for them and for a stranger alike is moved only by whose fight it is. */
  placedApart(p: Player, cellKey: string, refKey: string): boolean {
    if (this.contentActorCell?.(refKey) === undefined) return false; // a door, a crate: no copy of those
    const phase = this.variantRouteFor(p, cellKey, refKey);
    const kind = phase === undefined ? undefined : this.variants.get(cellKey, refKey, phase)?.kind;
    if (phase !== undefined) return kind !== undefined;
    const foe = this.combatOf.get(refKey);
    if (foe === undefined) return true;
    if (!layer(this.factAt(p, cellKey, refKey).fact, 'enabled')) return false;
    return this.killOwnerIds?.({ recordId: '', cellKey, refKey, foe, hitters: this.recentHitters(refKey) }, [p]).has(p.id) === false;
  }

  /** The variant a human's request about `refKey` is routed to: its phase, or undefined (the
   *  original, phase-checked as before). */
  variantRouteFor(p: Player, cellKey: string, refKey: string): string | undefined {
    if (p.system === true || this.variants.size === 0) return undefined;
    return this.variants.route(cellKey, refKey, this.viewerPhaseKey(p, cellKey));
  }

  /** Finding 2533: A FIGHT'S COPY THAT STEPPED OVER THE BORDER. It stays filed under the cell its fight began in (variants.lua besideFight),
   *  and so does its body; a page names the cell it sees it in. The claim is about that copy: it goes to the fight's cell. Called for
   *  what a player says of an actor (combat, orders, a body's things). */
  toFightCell(p: Player, name: string, body: LTable): void {
    const target = body.get('target'), at = target instanceof Map ? target as LTable : body;
    const cellKey = str(at.get('cellKey'), MAX_CELL_KEY);
    const corpse = name === 'ContainerOpen' || name === 'ContainerOpRequest';
    if (p.system === true || !cellKey || (this.variants.size === 0 && !corpse)) return;
    const ref = parseObjRef(at);
    if (ref?.kind !== 'ref' || this.variantRouteFor(p, cellKey, ref.key) !== undefined || (corpse && this.killedBy(p, cellKey, ref.key))) return;
    if (corpse && this.cells.getCached(cellKey)?.farBodies?.[ref.key]?.[p.charId]) return; // finding 1143: a body of theirs lies in the cell they name
    const home = cellsAround(cellKey).find((c) => {
      if (!cellsVisible(p.cellKey, c)) return false;
      const phase = this.variantRouteFor(p, c, ref.key), v = phase === undefined ? undefined : this.variants.get(c, ref.key, phase);
      return (v !== undefined && v.kind === undefined) || (corpse && this.killedBy(p, c, ref.key));
    });
    if (home === undefined) return;
    at.set('cellKey', home);
    if (at.has('epoch')) at.set('epoch', this.authority.currentEpoch(home) ?? 0);
    log('debug', 'phase.fight_next_door', { player: p.name, name, cellKey, home, key: ref.key });
  }
  /** Is the body of their private fight with it filed in this cell, or asked for? */
  private killedBy(p: Player, cellKey: string, refKey: string): boolean {
    return this.cells.getCached(cellKey)?.forkCorpses?.[refKey]?.chars.includes(p.charId) === true
      || [...this.forkCorpseAsks].some(([k, ask]) => k.startsWith(`${cellKey}|${refKey}|`) && ask.chars.includes(p.charId));
  }

  /** Finding 1992: a quest moved `refKey` here in `p`'s world and their copy does not run yet (or there is no room for it): the
   *  name it will have. The simulator keeps what is asked of a copy it does not know yet for ten seconds, in order (scriptorders.lua
   *  holdOrder); asked without a name it finds the body by its number, at home, beside a stranger. Null: they have no world of
   *  their own there, so there is nobody to ask. Undefined: not moved here, or the copy runs. */
  comingCopy(p: Player, cellKey: string, refKey: string): string | null | undefined {
    if (p.system === true || this.refHome(p, cellKey, refKey) === undefined || this.variantRouteFor(p, cellKey, refKey) !== undefined) return undefined;
    const key = this.viewerPhaseKey(p, cellKey);
    return key === undefined || key === BASE_PHASE ? null : key;
  }

  /** OT3-3528 (s2242): THE ONE ACROSS THE LINE. A page names its player's own cell when it asks for a talk (quests.lua requestLock). Rolf Long-Tooth
   *  stands 72 units over the edge of a cell: to whoever came from the other side he was "not here in the story you are in", at every click.
   *  The outdoor cell next to `cellKey` in which `p`'s own world has `refKey`: their living copy runs there, or a quest of theirs put it
   *  there. Undefined: it is in the named cell, or they have none next door, and the named cell answers as ever. */
  ownCopyNextDoor(p: Player, cellKey: string, refKey: string): string | undefined {
    const at = p.system === true ? undefined : parseExterior(cellKey);
    if (!at || this.variantRouteFor(p, cellKey, refKey) !== undefined || this.refHome(p, cellKey, refKey) !== undefined) return undefined;
    let sent: string | undefined;
    for (let x = at.x - 1; x <= at.x + 1; x++) for (let y = at.y - 1; y <= at.y + 1; y++) {
      const near = `${x},${y}`;
      if (near === cellKey || !cellsVisible(p.cellKey, near)) continue;
      const v = this.variantRouteFor(p, near, refKey);
      if (v !== undefined && this.variants.get(near, refKey, v)?.state === 'live') return near;
      if (v === undefined && this.refHome(p, near, refKey) !== undefined) sent = near;
    }
    return sent;
  }

  /** An event about a variant: to the system peers as is, to the humans in its phase without the
   *  variant's name, to nobody else. Discrete and low-rate (the poses ride the K-tagged batch). */
  private relayVariant(cellKey: string, exceptId: number, name: string, body: Record<string, JsLike>, vphase: string, tagCell: string,
    alt?: { body: JsLike | null; to: (p: Player) => boolean; not?: ReadonlySet<number> }, walkers?: ReadonlySet<string>): void {
    const plain = withoutVariantField(body);
    const altPlain = alt?.body ? withoutVariantField(alt.body as Record<string, JsLike>) : undefined;
    this.roster.interest.hearers(cellKey, (peer) => this.hears(peer, cellKey), (p) => {
      if (p.id === exceptId || alt?.not?.has(p.id)) return;
      if (p.system === true) { p.peer.sendEvent(name, body); return; }
      // Finding 3865: whoever this one follows, in their own world or in one of theirs, whatever the room it left is called by now.
      const theirs = walkers?.has(p.charId) === true && walkers.has(this.viewerOf(p, cellKey) ?? p.charId);
      if (!theirs && (this.viewerPhaseKey(p, tagCell) ?? BASE_PHASE) !== vphase) {
        // Finding 2211: it comes in where they stand, and they see the world of its walker here (their party's leader's): in the room it left they
        // are judged by their own. The friend up in the hall had Krish taken home when the leader came up, and the leader's never came in.
        const c = tagCell === cellKey ? undefined : this.viewerOf(p, cellKey);
        if (c === undefined || c === p.charId || this.playerPhaseKey?.(c, tagCell) !== vphase) return;
      }
      const other = alt?.to(p) === true;
      if (other && alt!.body === null) return; // OT3-3667: nothing for them, as in relayActor
      p.peer.sendEvent(name, other && altPlain ? altPlain : plain);
    });
  }

  /** The holder's report about one of its variants (the body names the original + `vphase`).
   *  True = handled here; false = the ordinary path relays it (relayActor keeps it in phase). */
  private variantHolderEvent(player: Player, name: string, cellKey: string, ref: ObjRef, body: LTable): boolean {
    const vphase = variantPhaseOf(Object.fromEntries(body));
    if (vphase === undefined || !this.variants.get(cellKey, ref.key, vphase)) {
      // Retired a moment ago (or never ours): a stale report must not reach anyone as the original.
      log('info', 'phase.variant_stale', { name, cellKey, key: ref.key, phase: vphase ?? null });
      return true;
    }
    // OT3-540: a report about it means the holder stood it up and replayed the first blow.
    this.variants.noteStood(cellKey, ref.key, vphase);
    const out = lToJs(body) as Record<string, JsLike>;
    switch (name) {
      case 'ActorDeath': this.variantDeath(player, cellKey, ref, body, vphase); return true;
      case 'ActorRevive':
        if (this.variants.noteRevive(cellKey, ref.key, vphase)) this.onVariantRevive?.(cellKey, ref.key, vphase);
        this.noteRaised(cellKey, ref.key, vphase, out['script'] === true);
        this.relayActor(cellKey, player.id, name, out, ref.key);
        return true;
      case 'ActorCellChange': { // OT3-271: an escort walking its player through a door / border
        const to = str(body.get('toCellKey'), MAX_CELL_KEY);
        const x = finite(body.get('x')), y = finite(body.get('y')), z = finite(body.get('z'));
        if (!to || x === undefined || y === undefined || z === undefined) { this.invalid(player, name); return true; }
        // Relayed BEFORE the re-home: both relays judge the phase by the cell it left, where the
        // escorting viewers still hold K; their client carries its one object across.
        // OT3-1063 (finding 049): `phased` tells that client the move is its phase's, filed as a
        // fact and never as a shared away/visitor row: no cell state's silence sends it home.
        const moved = { ...out, ...this.homeIfElsewhere(cellKey, ref.key), phased: true };
        // Finding 3865: two friends through a door at once, each with a follower: the first one's crossing renamed the world of the
        // room behind them, where neither stood any more, and the second follower's player was not in the old name.
        const walkers = new Set(this.variantWalkers?.(cellKey, ref.key, vphase) ?? []);
        this.relayVariant(cellKey, player.id, name, moved, vphase, cellKey, undefined, walkers);
        if (to !== cellKey) this.relayVariant(to, player.id, name, moved, vphase, cellKey, undefined, walkers);
        // OT3-1063 (finding 020): the reach checks find the copy in the room it entered at once, as
        // finding 014 made them find a follower; the original keeps its entry where it stands.
        this.actorRefMoved(cellKey, to, ref.key, true);
        const rotZ = finite(body.get('rotZ')) ?? 0;
        if (!this.onVariantCellChange?.(player, cellKey, ref.key, vphase, to, { x, y, z, rotZ })) {
          log('warn', 'phase.variant_left_cell', { cellKey, key: ref.key, phase: vphase, to });
        }
        return true;
      }
      case 'ActorStatsDynamic': {
        boundHitPos(out); // OT3-1220
        const bar = (k: string): { c: number; b: number } | undefined => {
          const t = out[k] as { c?: unknown; b?: unknown } | undefined;
          return t && typeof t.c === 'number' && typeof t.b === 'number' ? { c: t.c, b: t.b } : undefined;
        };
        const hp = bar('hp'), mp = bar('mp'), ft = bar('ft');
        this.variants.noteStats(cellKey, ref.key, vphase, { ...(hp ? { hp } : {}), ...(mp ? { mp } : {}), ...(ft ? { ft } : {}) });
        this.relayActor(cellKey, player.id, name, out, ref.key);
        return true;
      }
      case 'ActorAI': // never the original's combatOf / handoff bookkeeping
        if (out['done'] === true) this.walkDone(ref.key, vphase, cellKey, finite(body.get('pkg'))); // finding 703
        if (out['also'] !== undefined && alsoOf(body) === undefined) delete out['also'];
        this.relayActor(cellKey, player.id, name, out, ref.key);
        if (body.has('combat')) this.noteVariantFight(cellKey, ref.key, vphase, body);
        return true;
      default: return false;
    }
  }

  /** A variant died: its phase sees it and gets the kill credit; the shared doc and everyone
   *  else's world are untouched (the original still stands there). */
  private variantDeath(player: Player, cellKey: string, ref: ObjRef, body: LTable, vphase: string): void {
    const deathNo = finite(body.get('deathNo'));
    if (deathNo === undefined) { this.invalid(player, 'ActorDeath'); return; }
    if (!this.variants.noteDeath(cellKey, ref.key, vphase, deathNo, fellAt(body))) return; // duplicate
    this.noteRaised(cellKey, ref.key, vphase, false);
    // OT3-1063 finding 496: an escort's guest (escort.ts) sees it die; the death is not theirs: no
    // OnDeath on their engine (a stage of a quest they never took), no tally, no credit.
    const killer = finite(body.get('killerPlayerId'));
    const recordId = str(body.get('killedRecordId'), MAX_RECORD_ID);
    const v = this.variants.get(cellKey, ref.key, vphase);
    const vfoe = v?.kind === 'rest' ? v.foe : this.combatOf.get(ref.key); // OT3-319
    const vhitters = this.hittersFor(player, body, ref.key, vphase);
    this.blows.forget(ref.key, vphase);
    const vkill = { recordId: (recordId ?? '').toLowerCase(), cellKey, ...(killer !== undefined ? { killerId: killer } : {}),
      refKey: ref.key, all: true as const, ...(vfoe !== undefined ? { foe: vfoe } : {}), ...(vhitters ? { hitters: vhitters } : {}) };
    const spared: number[] = []; // finding 1180: they see it die as a guest does, and their story with the dead goes on
    const walksOn = new Set<number>(), struck: number[] = []; // finding 2265: for these nobody died; who only came along, and struck
    if (recordId && this.variantSpared) for (const p of this.roster.inWorld()) {
      if (p.system === true || p.bot || (this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE) !== vphase) continue;
      const how = this.variantSpared(p, vphase, vkill);
      if (how) spared.push(p.id);
      if (how === 'walks') walksOn.add(p.id);
    }
    const guest = (p: Player): boolean => this.variantGuest?.(p, cellKey, ref.key, vphase, recordId, vkill) === true || spared.includes(p.id);
    const present: Player[] = [];
    for (const p of this.roster.inWorld()) {
      if (p.system === true || p.bot || !actorStreamed(p) || (this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE) !== vphase) continue;
      if (p.id !== killer && !cellsVisible(p.cellKey, cellKey)) continue;
      if (guest(p)) continue;
      present.push(p);
      if (this.variantGuest?.(p, cellKey, ref.key, vphase, recordId) === true) struck.push(p.id);
    }
    this.scriptOrders.forgetCopyLife(ref.key, vphase, present.map((p) => p.charId)); // finding 2424
    // Finding 765: a copy at rest is everybody's at that stage, strangers too. As for a quest's own spawn
    // (finding 163) the death is the fighters' and their party's: the others see it fall, no more.
    const owners = v?.kind === 'rest' && recordId ? this.killOwnerIds?.(vkill, present) : undefined;
    if (v && owners) v.owners = new Set(present.filter((p) => owners.has(p.id)).map((p) => p.charId)); // finding 567
    const looksOn = (p: Player): boolean => guest(p) || (owners !== undefined && !owners.has(p.id));
    const out = lToJs(body) as Record<string, JsLike>;
    boundHitPos(out); // finding 2905: the blow that killed it
    const muted = recordId ? this.deathPages?.(vkill, present.filter((p) => !looksOn(p))) : undefined; // finding 1552
    this.relayActor(cellKey, player.id, 'ActorDeath', out, ref.key, cellKey, { body: { ...out, mute: true }, to: (p) => looksOn(p) || muted?.has(p.id) === true, not: walksOn });
    // OT3-549: the holder's engine bumped its own death counter for the copy's record, and the
    // peer's GetDeadCount is the WORLD's tally (its scripts read it). The world lost nobody: the
    // unchanged tally goes back, and actors.lua (authKills) holds the peer to it.
    if (recordId) player.peer.sendEvent('WorldKillCount', { refId: recordId, count: this.cells.killCount(recordId), ...objRefToJs(ref), vphase });
    const witnesses: number[] = [];
    for (const p of present) {
      if (looksOn(p)) continue;
      witnesses.push(p.id);
      // Per-character tallies only: the shared tally (and the peer's) did not lose that NPC.
      if (recordId && this.charKills) p.peer.sendEvent('WorldKillCount', { refId: recordId, count: this.tallyKill(p, cellKey, ref.key, recordId), ...objRefToJs(ref) });
    }
    // OT3-269/292: OnDeath for the phase's credited only; before onKill, which forgets the fights.
    // Finding 1469: these are the ones who keep the death for good, so each of them reads its OnDeath.
    this.onDeathCredit?.(cellKey, objRefToJs(ref), witnesses, { ...vkill, holders: witnesses });
    if (recordId) this.onKill?.({ ...vkill, witnesses, holders: witnesses, ...(v ? { fights: { ...(v.foe !== undefined ? { player: v.foe } : {}), on: v.fighting === true } } : {}) });
    const from = v?.from; // OT3-678: a relocated copy's home cell
    this.onVariantDeath?.({ cellKey, refKey: ref.key, phase: vphase, ...(recordId ? { recordId } : {}),
      ...(killer !== undefined ? { killerId: killer } : {}), witnesses, ...(spared.length > 0 ? { spared } : {}), ...(struck.length > 0 ? { struck } : {}), deathNo, ...(from !== undefined ? { from } : {}) });
    if (owners && owners.size < present.length + spared.length) { // the cell state after the wait stands it up for the others (raiseRest)
      guardedTimeout('rest_rise', () => this.enqueue(async () => { this.resendPeerCell(cellKey); }, cellKey), WorldState.REST_RISE_MS + 100).unref();
    }
    log('info', 'phase.variant_death', { cellKey, key: ref.key, phase: vphase, refId: recordId ?? null, witnesses: witnesses.length, ...(spared.length > 0 ? { spared: spared.length } : {}) });
    this.ghosts.releaseRef(cellKey, ref.key, vphase); // OT3-274: the fight's ghosts fade; the corpse ghost shows dead
  }

  /** Is anyone (human, in world) in phase `phase` of `cellKey`, in or beside it? */
  private phaseHasMembers(cellKey: string, phase: string): boolean {
    for (const p of this.roster.inWorld()) {
      if (p.system === true || !cellsVisible(p.cellKey, cellKey)) continue;
      if ((this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE) === phase) return true;
    }
    return false;
  }

  /** The holder of the cell re-reads it (variants and the original's tag ride the cell state). */
  private resendPeerCell(cellKey: string): void {
    const holder = this.authority.holderOf(cellKey);
    const peer = holder === undefined ? undefined : this.roster.get(holder);
    if (peer?.system === true) void this.sendCellState(peer, cellKey);
  }

  /** OT3-268 API: stand up a variant of content actor `refKey` in phase `phase` of `cellKey`
   *  (P7's story-fight fork calls this; `combat` = the player it starts fighting). */
  requestVariant(cellKey: string, refKey: string, phase: string, opts: { combat?: number; seed?: VariantStats } & BlowOpts & ForeignOpts = {}): { ok: boolean; reason?: string } {
    const { seed: _seed, ...rest } = opts; // OT3-271: from / pose / follow / escortTo / kind ride along (OT3-540: struck / crime)
    const r = this.variants.request(cellKey, refKey, phase, rest);
    if (!r.ok) { log('warn', 'phase.variant_refused', { cellKey, key: refKey, phase, reason: r.reason }); return { ok: false, reason: r.reason }; }
    if (opts.seed && r.created) this.variants.noteStats(cellKey, refKey, phase, opts.seed, true); // OT3-269: the withheld first blow
    log('info', 'phase.variant_request', { cellKey, key: refKey, phase, created: r.created });
    this.resendPeerCell(cellKey);
    const fighter = opts.combat !== undefined ? this.roster.get(opts.combat) : undefined; // OT3-274
    if (fighter) this.ghosts.engage(fighter.id, 'fight', cellKey, refKey, { vphase: phase, actor: true });
    if (r.created) this.remakeCopy(cellKey, refKey, phase, opts.combat); // finding 2260
    return { ok: true };
  }

  /** OT3-271 API: a variant crossed from `fromCell` into `toCell` and is in `toPhase` there. The
   *  peer that reported it re-files its body (VariantRehome) BEFORE the new cell's state reaches
   *  it, so the row there matches the body it already has; both cells are re-sent. */
  rehomeVariant(peerId: number, fromCell: string, refKey: string, phase: string, toCell: string, toPhase: string,
    pose?: { x: number; y: number; z: number; rotZ: number }): boolean {
    const v = this.variants.rehome(fromCell, refKey, phase, toCell, toPhase, pose);
    if (!v) return false;
    if (phase !== toPhase) this.aiWaits.rekeyed(refKey, phase, toPhase); // finding 1360
    const peer = this.roster.get(peerId);
    if (peer?.system === true) peer.peer.sendEvent('VariantRehome', { ref: refKey, phase, toCellKey: toCell, toPhase });
    this.onVariantRenamed?.(fromCell, refKey, phase, toCell, toPhase);
    if (phase !== toPhase) this.scriptOrders.forgetCopyFight(refKey, phase, true); // finding 1479
    log('info', 'phase.variant_rehome', { from: fromCell, to: toCell, key: refKey, phase, toPhase });
    this.resendPeerCell(toCell);
    if (toCell !== fromCell) this.resendPeerCell(fromCell);
    return true;
  }

  /** Finding 2461: A COPY A QUEST PUT SOMEWHERE WENT OVER THE EDGE OF THE CELL (Rolf Long-Tooth's second walk in the Ristaag leads
   *  back into his home cell). Its row stayed where the quest had put it: from the new cell nobody heard that it arrived and no order
   *  found it, and the next stage stood it up at the old place. Its place goes with it for everybody whose quest had put it there: to
   *  where the walk leads when that is in the new cell (as OT3-357 files a walk out of a cell), else to where it went over. False =
   *  nobody has it there any more (a quest has moved it since). */
  restCrossed(peerId: number, cellKey: string, refKey: string, phase: string, toCell: string, pose: { x: number; y: number; z: number; rotZ: number }): boolean {
    const v = this.variants.get(cellKey, refKey, phase);
    if (v?.kind !== 'rest' || v.state !== 'live') return false;
    if (toCell === cellKey) return true;
    const home = v.from ?? cellKey, to = this.aiWaits.leadsTo(refKey, phase);
    const pos: [number, number, number] = to && exteriorCellOf(to[0], to[1]) === toCell ? [...to] : [pose.x, pose.y, pose.z];
    // Finding 2525: also who sees his walker's world (their party's leader's) in the new cell only, two cells from the old one: relayVariant shows
    // them that he comes in. The leader's place for him moves on by them as well, should the leader see neither cell.
    const walker = (p: Player): string | undefined => {
      if (this.viewerPhaseKey(p, cellKey) === phase) return this.viewerOf(p, cellKey) ?? p.charId;
      const c = this.viewerOf(p, toCell);
      return c !== undefined && c !== p.charId && this.playerPhaseKey?.(c, cellKey) === phase ? c : undefined;
    };
    const seers = this.roster.inWorld().filter((p) => p.system !== true && (cellsVisible(p.cellKey, cellKey) || cellsVisible(p.cellKey, toCell))
      && walker(p) !== undefined);
    // A friend with the same record as the leader counts by their own world in the old cell: the leader is asked about by the new one as well.
    const leads = (p: Player): string[] => { const c = this.viewerOf(p, toCell); return c !== undefined && this.playerPhaseKey?.(c, cellKey) === phase ? [c] : []; };
    const chars = new Set(seers.flatMap((p) => [walker(p)!, p.charId, ...leads(p)]));
    let filed = 0;
    for (const c of chars) {
      const f = this.viewerFacts?.(c, home)?.[refKey];
      if (f?.t !== 'moved' || f.id !== undefined || f.cell !== cellKey || f.pos.join() !== v.place) continue;
      if (this.fileQuietly?.(c, home, refKey, put(f, { t: 'moved', cell: toCell, pos, rot: [0, 0, pose.rotZ], ...(toCell === home ? { here: true as const } : {}) }))) { filed++; this.walkOrders?.crossed(c, refKey, cellKey, toCell); }
    }
    if (filed === 0) return false;
    this.aiWaits.crossed(refKey, phase, toCell);
    const votes = new Map<string, number>();
    for (const p of seers) { const k = this.viewerPhaseKey(p, toCell); if (k !== undefined) votes.set(k, (votes.get(k) ?? 0) + 1); }
    const toPhase = [...votes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
    log('info', 'phase.rest_crossed', { from: cellKey, to: toCell, key: refKey, phase, toPhase: toPhase ?? null, filed });
    if (toPhase === undefined) return true; // no place for their world there now: the cell state stands it up when there is
    if (!this.rehomeVariant(peerId, cellKey, refKey, phase, toCell, toPhase, pose)) return true;
    v.place = pos.join();
    v.viewers = this.phaseChars(toCell, toPhase);
    // The body goes with most of them. Another world's copy stands at the end of the way at once: they need not wait for this one.
    const others = seers.filter((p) => { const k = this.viewerPhaseKey(p, toCell); return k !== undefined && k !== toPhase; });
    this.sayOver(refKey, toCell, this.aiWaits.parted(refKey, toPhase, new Set(others.flatMap((p) => [this.viewerOf(p, toCell) ?? p.charId, p.charId])), toCell));
    return true;
  }

  /** OT3-268 API: tear a variant down; the original goes back to its phases. */
  retireVariant(cellKey: string, refKey: string, phase: string, why = 'api'): boolean {
    const v = this.variants.retire(cellKey, refKey, phase);
    if (!v) return false;
    log('info', 'phase.variant_retire', { cellKey, key: refKey, phase, why, state: v.state });
    this.resendPeerCell(cellKey);
    this.ghosts.releaseRef(cellKey, refKey, phase); // OT3-274
    this.calmVariantFight(cellKey, v); // OT3-679
    if (v.state === 'live' && (why === 'phase_empty' || why === 'walk_quiet' || why === 'staff')) { // finding 1360
      this.sayOver(refKey, cellKey, this.aiWaits.lost(refKey, phase, cellKey), 'copy_gone', { copy: phase, why });
    }
    return true;
  }

  /** Whoever of `charIds` sees the cell hears that the walk their script waits for is over (the others when they are given the cell). */
  private sayOver(refKey: string, cellKey: string, charIds: readonly string[], why = 'over', more: Record<string, unknown> = {}): void {
    const waiting = new Set(charIds), ref = parseRefKey(refKey);
    if (ref && waiting.size > 0) for (const p of this.roster.inWorld()) {
      if (!p.charId || !waiting.has(p.charId) || !this.hears(p, cellKey)) continue;
      this.logArrived(why, p, cellKey, refKey, undefined, more);
      p.peer.sendEvent('ActorAI', { ...objRefToJs(ref), cellKey, done: true });
      this.aiWaits.toldNow(p.charId, p.id, refKey, undefined);
    }
  }

  // OT3-679: A FORK'S FIGHT ON ITS PLAYERS' SCREENS. The holder reports a copy's fight as ActorAI
  // (the original's ref + vphase) and its phase's viewers stack a state-only Combat package on
  // their copy of the original (actors.lua MP_ActorAI): rest is refused and the battle music
  // plays, as for a shared NPC. Only an explicit `combat = false` removes that package, and a
  // retired copy reports nothing more (a late report is phase.variant_stale). So the server
  // remembers who was shown the fight and, when the copy is retired (its phase left the cell,
  // staff, an escort's end), tells each of them the original is calm: now if they still hear
  // the cell, else on their next WorldCellState of it. A relog starts a fresh engine: nothing owed.
  private readonly calmOwed = new WeakMap<Player, Set<string>>(); // cellKey \0 refKey
  private noteVariantFight(cellKey: string, refKey: string, phase: string, body: LTable): void {
    const v = this.variants.get(cellKey, refKey, phase);
    if (!v) return;
    const fighting = finite(body.get('combat')) !== undefined || body.get('foeRef') !== undefined || body.get('foeNet') !== undefined;
    v.fighting = fighting;
    const foe = finite(body.get('combat'));
    if (foe !== undefined) v.foe = foe; else delete v.foe; // OT3-1614: whom (a player id), for variantFollowClaim
    const also = alsoOf(body);
    if (also) v.also = also; else delete v.also;
    if (!fighting) { delete v.fightSeenBy; return; }
    const seen = new Set(v.fightSeenBy ?? []);
    for (const p of this.roster.inWorld()) {
      if (p.system === true || !this.hears(p, cellKey) || (this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE) !== phase) continue;
      seen.add(p.id);
      this.calmOwed.get(p)?.delete(`${cellKey}\0${refKey}`); // shown fighting again: the live fight wins
    }
    v.fightSeenBy = [...seen].slice(-32);
  }
  private calmVariantFight(cellKey: string, v: { refKey: string; phase: string; fighting?: boolean; fightSeenBy?: number[] }): void {
    this.scriptOrders.forgetCopyFight(v.refKey, v.phase); // finding 1479: gone, or on its feet again
    if (v.fighting !== true || !v.fightSeenBy?.length) return;
    const ref = parseRefKey(v.refKey);
    if (!ref) return;
    const body = { ...objRefToJs(ref), cellKey, combat: false };
    let now = 0, owed = 0;
    for (const id of v.fightSeenBy) {
      const p = this.roster.get(id);
      if (!p || p.system === true || !p.inWorld) continue;
      if (this.hears(p, cellKey)) { p.peer.sendEvent('ActorAI', body); now++; continue; }
      let set = this.calmOwed.get(p);
      if (!set) this.calmOwed.set(p, (set = new Set()));
      if (set.size < 64) { set.add(`${cellKey}\0${v.refKey}`); owed++; }
    }
    log('info', 'phase.variant_calm', { cellKey, key: v.refKey, now, owed });
  }
  /** OT3-679: after a human's WorldCellState of `cellKey`, the calm owed for a copy retired while
   *  they were away -- unless a copy of that ref in their phase is fighting now. */
  private payCalm(p: Player, cellKey: string): void {
    const set = this.calmOwed.get(p);
    if (!set || set.size === 0) return;
    const phase = this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE;
    for (const k of [...set]) {
      const at = k.indexOf('\0');
      if (k.slice(0, at) !== cellKey) continue;
      set.delete(k);
      const refKey = k.slice(at + 1);
      if (this.variants.get(cellKey, refKey, phase)?.fighting === true) continue;
      const ref = parseRefKey(refKey);
      if (ref) p.peer.sendEvent('ActorAI', { ...objRefToJs(ref), cellKey, combat: false });
    }
  }

  /** The holder says a walk is over: noted, and that the relay which follows tells whoever hears the cell (finding 1475). */
  private walkDone(refKey: string, vphase: string | undefined, cellKey: string, pkg?: number): void {
    const before = this.aiWaits.about(undefined, refKey, vphase), told: number[] = [];
    this.aiWaits.finished(refKey, vphase, cellKey, pkg);
    for (const p of this.roster.inWorld()) {
      if (p.system === true || !p.charId || !this.hears(p, cellKey)) continue;
      if (vphase === undefined || (this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE) === vphase) { this.aiWaits.toldNow(p.charId, p.id, refKey, vphase); told.push(p.id); }
    }
    // Every guard's and trader's walk ends here too: only one that a script ordered is worth a line.
    if (before['order'] !== null) log('info', 'npc.arrived', { why: 'simulator', players: told.slice(0, 16), cellKey, key: refKey, phase: vphase ?? null, ...before });
  }
  /** OT3-3047: one page alone hears "arrived", or a friend's same order is told to wait: the order it asked for, the one it answers. */
  private logArrived(why: string, p: Player, cellKey: string, refKey: string, vphase: string | undefined, more: Record<string, unknown> = {}): void {
    log('info', 'npc.arrived', { why, player: p.id, cellKey, key: refKey, phase: vphase ?? null, ...this.aiWaits.about(p.charId, refKey, vphase), ...more });
  }
  /** Finding 703: the actors here that finished what this character's script told them to do. */
  private sayArrived(p: Player, cellKey: string): void {
    if (!p.charId) return;
    this.walkOrders?.restored(p.charId); // finding 1476
    for (const ref of this.aiWaits.arrived(p.charId, cellKey, this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE, p.id)) {
      const pkg = this.aiWaits.packageOf(p.charId, ref.key); // finding 1064
      const mine = this.aiWaits.waitOf(p.charId, ref.key);
      this.logArrived('cell', p, cellKey, ref.key, mine);
      p.peer.sendEvent('ActorAI', { ...objRefToJs(ref), cellKey, done: true, ...(pkg !== undefined ? { pkg } : {}) });
    }
  }

  /** Finding 2461: cell -> `ref|phase` of the copies at rest that went because nobody of their world is near. The simulator still has that
   *  world in the cell for a while, and each of its cell states stood the copy up again, for the next sweep to take away. */
  private readonly emptied = new Map<string, Set<string>>();

  /** Retires every variant whose phase has nobody in or beside its cell. Cheap when there are
   *  none (the usual case); called on the sim-peer pass (server.ts). */
  sweepVariants(): number {
    for (const [cellKey, slots] of this.emptied) {
      if (![...slots].some((s) => this.phaseHasMembers(cellKey, s.slice(s.indexOf('|') + 1)))) continue;
      this.emptied.delete(cellKey);
      this.resendPeerCell(cellKey);
    }
    if (this.variants.size === 0) return 0;
    let n = 0;
    const rises = new Set<string>(); // finding 567: whoever killed it has gone
    for (const cellKey of this.variants.cellKeys()) {
      for (const v of this.variants.inCell(cellKey)) {
        if (v.kind === 'escort') continue; // OT3-271: escort.ts keeps it through a grace (abandonment)
        if (v.kind === 'rest') v.viewers = this.phaseChars(cellKey, v.phase); // finding 765: who came or left since
        if (!this.phaseHasMembers(cellKey, v.phase)) {
          if (v.kind === 'rest') this.emptied.set(cellKey, (this.emptied.get(cellKey) ?? new Set()).add(`${v.refKey}|${v.phase}`));
          if (this.retireVariant(cellKey, v.refKey, v.phase, 'phase_empty')) n++;
        } else if (v.owners && this.restRises(cellKey, v)) rises.add(cellKey);
      }
    }
    for (const cellKey of rises) this.resendPeerCell(cellKey);
    return n;
  }

  /** OT3-269: the peer withheld a player's blow on an original and asks for the fork
   *  (phase/fork.ts). Only the cell's holding peer may ask; everything else is dropped.
   *  OT3-808: the outcome answers a withheld blow's `token` (ActorForkResult). */
  onForkRequest?: (req: ForkRequest) => ForkOutcome | void;
  private forkRequest(player: Player, value: LValue | undefined): void {
    const body = value instanceof Map ? value : undefined;
    const cellKey = body ? str(body.get('cellKey'), MAX_CELL_KEY) : undefined;
    const ref = body ? parseObjRef(body) : undefined;
    const playerId = body ? finite(body.get('playerId')) : undefined;
    if (player.system !== true || !body || !cellKey || !ref || playerId === undefined) { this.invalid(player, 'ActorForkRequest'); return; }
    if (this.authority.holderOf(cellKey) !== player.id) {
      log('info', 'phase.fork_not_holder', { from: player.name, cellKey });
      return;
    }
    const hpT = body.get('hp');
    const c = hpT instanceof Map ? finite(hpT.get('c')) : undefined;
    const b = hpT instanceof Map ? finite(hpT.get('b')) : undefined;
    const recordId = str(body.get('recordId'), MAX_RECORD_ID);
    // OT3-553: `allyOf` = the victim this actor sides with (companion.lua mpForkSider): it joins
    // that victim's fork to come to its aid. No blow of the player's landed on it (no replay).
    const rawAlly = body.get('allyOf');
    const ally = rawAlly === undefined ? undefined : parseObjRef(new Map<LValue, LValue>([['ref', rawAlly]]));
    if (ally === null) { this.invalid(player, 'ActorForkRequest'); return; }
    const fought = body.get('fought'); // finding 1615
    const outcome = this.onForkRequest?.({ cellKey, refKey: ref.key, playerId, ...(ally ? { allyOf: ally.key } : { blow: true, ...(fought === 'self' || fought === 'creature' ? { fought } : {}) }), ...(recordId ? { recordId } : {}),
      ...(c !== undefined && b !== undefined && b > 0 ? { hp: { c: Math.max(1, Math.min(c, b)), b } } : {}) });
    // OT3-808: the peer held the blow back for this fork; answer it, so a refusal that leaves
    // nothing to fork lands the blow on the peer's actor (combat.lua MP_ActorForkResult) instead
    // of losing it. Any other outcome only frees the peer's token.
    const token = finite(body.get('token'));
    if (token !== undefined && !ally) {
      const land = outcome !== undefined && forkLandsBlow(outcome);
      if (land) log('info', 'phase.fork_refused_blow_lands', { cellKey, refKey: ref.key, playerId, why: outcome });
      player.peer.sendEvent('ActorForkResult', { token, land, why: outcome ?? 'none' });
    }
  }

  private invalid(player: Player, name: string): void {
    log('warn', 'world.invalid_body', { from: player.name, name });
  }

  // Sync router called from the connection; returns true when `name` is ours.
  handleEvent(player: Player, name: string, value: LValue | undefined): boolean {
    if (name === 'ActorForkRequest') { this.forkRequest(player, value); return true; } // OT3-269
    if (name === 'ActorPhaseSetsApplied') { this.phaseSetsApplied(player, value); return true; } // OT3-829
    if (name === 'PickpocketVerdict') { // OT3-386: the holder's answer to a PickpocketRoll
      if (value instanceof Map) this.pickpocket.onVerdict(player, value);
      else this.invalid(player, name);
      return true;
    }
    if (ACTOR_EVENTS.has(name)) {
      const body = value instanceof Map ? value : undefined;
      if (!body || (name === 'ActorAI' && body.get('key') !== undefined && !this.storedFollow(player, body))) this.invalid(player, name);
      else this.enqueue(() => this.actorEvent(player, name, body));
      return true;
    }
    if (SCRIPT_FX_EVENTS.has(name)) { // OT3-307
      if (value instanceof Map) this.scriptFx.handle(player, name, value);
      else this.invalid(player, name);
      return true;
    }
    if (!WORLD_EVENTS.has(name)) return false;
    const body = value instanceof Map ? value : undefined;
    if (!body) {
      this.invalid(player, name);
      return true;
    }
    // OT3-1063 finding 222: trading at the NPC the player talks to is that conversation going on.
    if ((name === 'BarterDone' || name === 'ContainerOpen' || name === 'ContainerOpRequest')
      && !player.system && player.lastTalkKey !== undefined) this.touchTalk?.(player.lastTalkKey, player.id);
    if (!player.system && player.respawnAt !== undefined && (name === 'ObjectTakeRequest' || (name === 'ContainerOpRequest' && body.get('op') === 'take'))) this.onTaking?.(player);
    if (!player.system && (name === 'ObjectEnabled' || name === 'ScriptEffect') && body.get('key') !== undefined && !this.storedAct(player, name, body)) return true;
    if (!player.system && name === 'ObjectSpawnRequest' && body.get('stored') === true && this.storedSpawn(player, body)) return true;
    switch (name) {
      case 'ObjectSpawnRequest': {
        // ECONOMY FIX 2: an item offered in an open trade cannot leave the pack (wire order).
        const recordId = str(body.get('recordId'), MAX_RECORD_ID);
        const count = itemCount(body.get('count'), recordId);
        const tempId = finite(body.get('tempId'));
        if (body.get('fromInventory') === true && recordId && count !== undefined) this.leaves(player, body, recordId, count); // finding 2168
        if (!player.system && body.get('fromInventory') === true && recordId && count !== undefined
            && this.tradeBlocks(player, recordId, count)) {
          metrics.tradeLocked.inc({ action: 'drop' });
          log('info', 'trade.locked_drop', { player: player.name, recordId, count });
          this.refuseDrop(player, tempId ?? 0, 'trade_locked', { recordId, count, of: body });
          break;
        }
        const thing = body.get('fromInventory') === true ? str(body.get('recordId'), MAX_RECORD_ID) : undefined;
        const waits = thing && !player.system ? takesBefore(player, thing, this.laneOf(body)) : []; // finding 1500
        const mark = thing && !player.system ? this.markLaidDown(player, thing, count ?? 0) : undefined; // finding 2980
        this.enqueue(async () => { try { await this.spawn(player, body, waits, mark); } finally { leavingDecided(player, body); } }, this.laneOf(body));
        break;
      }
      case 'ObjectDelete': this.enqueue(() => this.delete(player, body), this.laneOf(body)); break;
      case 'ObjectTakeRequest': {
        // Finding 2163: taken by the game first (a window was open): what a pack told from here on says of it is this take.
        const own = body.get('native') === true && !player.system ? str(body.get('itemId'), MAX_RECORD_ID) : undefined;
        const on = own ? itemCount(body.get('n') ?? 1, own) : undefined;
        const what = str(body.get('itemId'), MAX_RECORD_ID);
        const net = own !== undefined ? parseObjRef(body)?.key : undefined;
        if (own) this.saysRest(player, body, 'take'); // finding 2981 (off a trader's shelf)
        if (what && !player.system && !isLaid(player, net)) this.fitAhead(player, what); // (finding 2980: what has come since they laid it down is this one)
        if (own && on !== undefined) takeAsked(player, body, own, on);
        const was = own && on !== undefined ? { id: own, n: on, ahead: declaredAheadOf(player, own) } : undefined;
        this.enqueue(() => this.take(player, body, was), this.laneOf(body));
        break;
      }
      case 'ObjectMove': this.enqueue(() => this.move(player, body), this.laneOf(body)); break;
      case 'ObjectLock': this.enqueue(() => this.lock(player, body), this.laneOf(body)); break;
      case 'ObjectTrap': this.enqueue(() => this.trap(player, body), this.laneOf(body)); break; // OT3-366
      case 'Confiscated': this.enqueue(() => this.confiscated(player, body), this.laneOf(body)); break; // OT3-475
      case 'ObjectEnabled': this.enqueue(() => this.enabled(player, body), this.laneOf(body)); break;
      case 'DoorState': this.enqueue(() => this.door(player, body), this.laneOf(body)); break;
      // OT3-278 (F1): a LOAD door was activated (a same-cell trapdoor's jump is then explained).
      case 'DoorUsed': if (!player.system) player.lastTeleportDoorAt = Date.now(); break;
      case 'ScriptEffect': this.scriptEffect(player, body); break;
      case 'BarterDone': { // OT3-314
        const then = { packs: player.packsTold ?? 0, reports: player.itemsReported ?? 0, said: player.goldSaid?.n ?? 0, at: Date.now() }, told = player.goldTold;
        // The page's look at its pack may have come before the window's word: that report is of this price.
        const gold = finite(body.get('gold')) ?? 0, s = player.goldSaid;
        if (s && gold > 0 && s.last === gold && s.packs === then.packs && Date.now() - s.at <= TOLD_BEFORE_MS) then.said -= gold;
        const price = this.restockingStays && player.system !== true ? this.billed(player, gold) : undefined; // finding 1960: before a later pack is heard
        this.enqueue(async () => {
          try { await this.barterDone(player, body, { ...then, price }, told); }
          finally { if (price && this.purchases.get(player.charId)?.price !== price) this.notOwed(player.charId, price, price.owed); } // no purchase
        }, this.laneOf(body));
        break;
      }
      case 'ContainerOpen': this.enqueue(() => this.containerOpen(player, body), this.laneOf(body)); break;
      case 'PeerArrowStuck': this.arrowStuck(player, body); break; // OT3-1063 finding 294
      case 'FollowerUsed': this.enqueue(async () => this.followerUsed(player, body), this.laneOf(body)); break; // finding 751
      case 'ContainerOpRequest': {
        this.saysRest(player, body, str(body.get('op'), 8)); // finding 2981
        // ECONOMY FIX 2: a put takes the item out of the server's copy of the pack NOW, in wire
        // order, not when the cell lane gets to it: a trade confirmed in between was checked
        // against a pack that still listed it (the chest/trade dupe). A refused put gives it back.
        const pre = this.prePut(player, body);
        if (pre?.refuse) {
          const opId = finite(body.get('opId'));
          if (opId !== undefined) player.peer.sendEvent('ContainerOpResult', { opId, ok: false, reason: pre.refuse, stateSeq: 0 });
          this.keepRefused(player, pre.itemId, pre.n, body);
          const rk = parseObjRef(body)?.key; // OT3-1063 finding 040
          if (rk && !player.system) player.containerOpFailed = { key: rk, at: Date.now() };
          break;
        }
        // OT3-736: a take is on its way from here until containerOpWith decides it; a declaration
        // that overtakes it defers what it could bring (takesinflight.ts).
        if (!player.system && body.get('op') === 'take') {
          const tid = str(body.get('itemId'), MAX_RECORD_ID);
          const tn = tid ? itemCount(body.get('n'), tid) : undefined;
          if (tid && tn !== undefined) {
            this.fitAhead(player, tid);
            takeSent(player, tid, tn);
            if (body.get('script') !== true) { takeAsked(player, body, tid, tn); expectReport(player, tid, tn); } // (a script's is in no pack)
          }
        }
        const takes = !player.system && body.get('op') === 'take' && body.get('script') !== true ? str(body.get('itemId'), MAX_RECORD_ID) : undefined;
        const judged = takes ? takeOnLane(player, takes, this.laneOf(body)) : undefined; // finding 1500
        const land = (): void => this.enqueue(async () => { try { await this.containerOpWith(player, body, pre); } finally { judged?.(); } }, this.laneOf(body));
        // OT3-386: a pickpocket take (the client's watch was a Container window on a live actor)
        // is rolled by the holder, which owns the NPC; under enforce the take waits for it.
        if (!player.system && body.get('op') === 'take' && body.get('pick') === true && this.pickpocket.mode !== 'off') {
          const ref = parseObjRef(body);
          const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
          const itemId = str(body.get('itemId'), MAX_RECORD_ID);
          const n = itemCount(body.get('n'), itemId);
          if (ref && cellKey && itemId && n !== undefined) {
            const enforce = this.pickpocket.mode === 'enforce';
            const rolled = this.pickpocket.roll(player, ref, cellKey, itemId, n).then((v) => {
              this.pickpocket.noteOutcome(v, enforce && v === 'detected');
              return v;
            });
            if (enforce) {
              void rolled.then((v) => {
                if (v === 'detected') {
                  log('info', 'world.pickpocket_refused', { thief: player.name, cellKey, key: ref.key, itemId, n });
                  takeDone(player, itemId, n); // OT3-736
                  const opId = finite(body.get('opId'));
                  if (opId !== undefined) player.peer.sendEvent('ContainerOpResult', { opId, ok: false, reason: 'detected', stateSeq: 0 });
                  this.takeRefused(player, body, itemId, n);
                  judged?.();
                  return;
                }
                land();
              });
              break;
            }
          }
        }
        land();
        break;
      }
      case 'ResyncRequest': {
        const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
        // #370: a resync reads (and creates) a cell doc, so it is reach-gated like an edit.
        if (cellKey && player.system) this.sendCellState(player, cellKey);
        else if (cellKey && cellsVisible(player.cellKey, cellKey)) this.resyncBudgeted(player, cellKey);
        else if (cellKey) log('warn', 'object.out_of_reach', { from: player.name, name, at: player.cellKey ?? null, cellKey });
        else this.invalid(player, name);
        break;
      }
    }
    return true;
  }

  // OT3-278 (wire F6): A RESYNC BUILDS AND SENDS A WHOLE CELL STATE, so a human gets its own small
  // budget per cell (one per RESYNC_EVERY_MS, a burst of RESYNC_BURST): a client recovering from a
  // gap asks once or twice; a loop asking 60 times a second gets one answer every two seconds.
  // Asks over the budget are coalesced into one pending answer, never dropped: the last ask
  // always gets the state as it is when its turn comes.
  static RESYNC_EVERY_MS = 2_000;
  private static readonly RESYNC_BURST = 3;
  private resyncBuckets = new Map<string, { tokens: number; at: number; pending?: NodeJS.Timeout }>();
  private resyncBudgeted(player: Player, cellKey: string): void {
    const key = `${player.id}|${cellKey}`;
    const now = Date.now();
    const b = this.resyncBuckets.get(key) ?? { tokens: WorldState.RESYNC_BURST, at: now };
    b.tokens = Math.min(WorldState.RESYNC_BURST, b.tokens + msSince(b.at, now) / WorldState.RESYNC_EVERY_MS);
    b.at = now;
    this.resyncBuckets.set(key, b);
    if (b.tokens >= 1) { b.tokens -= 1; this.sendCellState(player, cellKey); return; }
    metrics.wireChecks.inc({ check: 'resync', result: 'refused' });
    if (b.pending) return; // already coalesced
    b.pending = guardedTimeout('resync', () => {
      b.pending = undefined;
      b.tokens = Math.max(0, Math.min(WorldState.RESYNC_BURST, b.tokens + msSince(b.at, Date.now()) / WorldState.RESYNC_EVERY_MS) - 1);
      b.at = Date.now();
      const p = this.roster.get(player.id);
      if (p && p === player && cellsVisible(p.cellKey, cellKey)) this.sendCellState(p, cellKey);
    }, Math.ceil((1 - b.tokens) * WorldState.RESYNC_EVERY_MS));
    b.pending.unref?.();
    if (this.resyncBuckets.size > 10_000) { // bounded: drop idle buckets
      for (const [k, v] of this.resyncBuckets) if (!v.pending && now - v.at > 60_000) this.resyncBuckets.delete(k);
    }
  }

  // Authority accessors for the M5 combat router (actor targets are holder+epoch gated).
  holderOf(cellKey: string): number | undefined {
    return this.authority.holderOf(cellKey);
  }

  epochOf(cellKey: string): number | undefined {
    return this.authority.currentEpoch(cellKey);
  }

  // ------------------------------------------------------- authority (M4)

  // Called from the PlayerCellChange path (enqueued so contested entry serializes here).
  // A PLAYER occupies exactly the cell it stands in. THE SIM PEER occupies every cell it has
  // loaded — itself plus the eight exterior neighbours — because that is what a running engine
  // actually simulates. Without this the peer held ONE cell per world and every other occupied
  // cell had no holder at all, so NPCs were frozen for anyone who walked a cell away from
  // wherever the peer happened to be standing.
  authorityEnter(player: Player, cellKey: string): void {
    // CHARGEN IS A PRIVATE VIEW, NOT A PRIVATE CELL (OT3-278). A character still in creation
    // runs the opening's scripts on its own engine: it is never an occupant here, so it is
    // never told the cell has a holder (actors.lua then never attaches puppets or switches the
    // chargen actors' AI off), and the actor stream, actor events and script locals skip it
    // (handleActorMoveBatch, relayActor, quests.ts memberVar). The CELL is unaffected: the peer
    // holds and simulates Seyda Neen for everyone else exactly as if nobody were in creation.
    // This replaced a sanctuary that refused (and evicted) the peer from any cell a chargen
    // player stood in -- so every new character froze the starting town for everyone in it,
    // and a character parked unfinished froze it indefinitely. ChargenComplete (connection.ts)
    // calls this again with inChargen false: from then on they are an ordinary occupant.
    // The two named chargen ROOMS stay unheld for all (the peer never claims them, below).
    if (!player.system && player.inChargen === true) {
      log('debug', 'authority.chargen_private', { cellKey, player: player.name });
      return;
    }
    // OT3-501: ONE PEER PER CELL MEANS THE OWNER'S PEER. A peer also arrives here by its own
    // avatar's PlayerCellChange (the dummy boots at [simPeer] startCell or wherever `place` puts
    // it), which with one peer is harmless: that peer owns everything. With several, the dummy of
    // slot B standing in a cell of slot A took it when it was dormant (a cell held by a peer that
    // is never sent its anchors: frozen actors, and A's stream refused as not the holder), or
    // queued for it as an occupant and inherited it the moment A left (authority.ts onLeave).
    const cells = (player.system ? loadedCells(cellKey) : [cellKey]).filter((c) => !isChargenCell(c)
      && (player.system !== true || this.peerMayHold === undefined || this.peerMayHold(player, c)));
    if (cells.length === 0) return;
    this.enqueue(async () => {
      for (const c of cells) {
        // Finding 445: a peer taking a cell nobody holds has only the bodies it named itself.
        if (player.system === true && this.authority.holderOf(c) === undefined) await this.purgeNamedActors(c, this.engineOf(player));
        await this.authority.onEnter(player.id, c);
      }
    });
  }

  /** OT3-278: a sim peer is expected but nothing simulates the world (server.ts SimHealth).
   *  While true, a cell with no holder is NOT a peerless cell whose humans decide: client
   *  claims that would stand in for the simulation (spawns, reveal toggles, loot seeds) wait. */
  simOutage: (cellKey: string) => boolean = () => false; // OT3-301: per region with [[simPeer.regions]]
  // OT3-322 (L2) / OT3-278: the hold is lifted only in a real chargen room. A character in
  // creation is held like anyone in a shared cell: what its opening does there (toggles, loot
  // seeds) is its own engine's, never the shared doc's -- and its script spawns go to its own
  // engine regardless (objectSpawn), so the escort walk needs no exemption. One character
  // parked in creation therefore lifts nothing, for anyone, anywhere outside those two rooms.
  private outageHolds(cellKey: string, _by: Player): boolean {
    return this.simOutage(cellKey) && !isChargenCell(cellKey);
  }

  // Cell change out or disconnect. Captured id/cell because the roster entry may already
  // be gone by the time the queued turn runs.
  // Mirrors authorityEnter: a peer releases its whole footprint, not just the anchor cell,
  // or cells it has walked out of would keep it listed as their holder forever.
  // WALKING OUT of a cell: the 3x3 the avatar was loading, nothing more. A peer that merely
  // moved its avatar must NOT drop the anchors it holds elsewhere -- doing so made every peer
  // cell change release the whole footprint and simPeerPass re-grant it, bumping every cell's
  // epoch and forcing every client to re-sync that cell's actors.
  authorityLeaveAll(playerId: number, cellKey: string, connected: boolean, system: boolean): void {
    const cells = system ? loadedCells(cellKey) : [cellKey];
    for (const c of cells) {
      // OCCUPIED CELLS SURVIVE THE PEER WALKING AWAY. For a system player this is the 3x3 it
      // was loading, and any of those cells may still hold players -- their anchor keeps the
      // peer simulating them, so dropping authority here only produced a dormancy window that
      // clients now see (puppets detach, swings stop landing) before simPeerPass re-grants.
      if (system && this.roster.interest.occupied(c)) continue;
      // ...AND NEITHER DO CELLS THE PASS HOLDS. The peer now holds the 3x3 around every player,
      // and its dummy follows the first player's cell: stepping from -2,-9 to -2,-8 released
      // -2,-9 (nobody standing IN it) although it is the player's neighbour, and the next pass
      // re-granted it at a new epoch. Every creature there flipped to the client's local AI
      // and back, mid-fight (dev box, 2026-09-23). simPeerPass owns this footprint and
      // releases a cell itself, by its diff, when it truly leaves every player's ring.
      if (system && this.peerHolds?.(c)) continue;
      this.authorityLeave(playerId, c, connected);
    }
  }

  // DISCONNECT: release every cell this player holds. A peer holds cells all over the map via
  // anchors; releasing only the 3x3 around its avatar left the rest owned by a dead id
  // forever, and a restarted peer could never re-take them (onEnter only INFORMS when a
  // foreign holder exists), so after any peer crash the world was unsimulated except where
  // the peer happened to be standing.
  authorityReleaseEverything(playerId: number, cellKey: string | undefined, connected: boolean): void {
    // Finding 2171: a companion waits FOLLOW_IDLE_MS from now, not from the last door its leader went through.
    for (const f of this.followedBy.values()) if (f.follow === playerId) f.at = Date.now();
    // Finding 188: a character's private calming of a shared actor ends with their session.
    for (const [k, m] of this.privateAi) if (m.delete(playerId) && m.size === 0) this.privateAi.delete(k);
    // Finding 350: the session's rate buckets go with it (they leaked until the 16-bit id wrapped,
    // and a recycled id inherited a stranger's window).
    for (const m of [this.actorSpawnsBy, this.placesBy, this.positionClaimsBy, this.travelClaimsBy, this.crimeClaimsBy, this.confiscations]) m.delete(playerId);
    // Finding 445: and the ones it had let go: its engine kept their creatures, and is gone now.
    const cells = new Set<string>([...this.authority.cellsHeldBy(playerId), ...this.authority.cellsLetGoBy(playerId)]);
    if (cellKey) for (const c of loadedCells(cellKey)) cells.add(c);
    for (const c of cells) this.authorityLeave(playerId, c, connected);
  }

  authorityLeave(playerId: number, cellKey: string, connected: boolean): void {
    this.enqueue(async () => {
      await this.authority.onLeave(playerId, cellKey, connected);
      // NAMED RUNTIME ACTORS DIE WITH THEIR ENGINE. A levelled-list creature the peer named exists
      // on the peer's engine; when the peer is gone nothing has it, and the next one rolls and names
      // its own. Left in the doc they would pile up, one generation per restart, as statues on
      // every client.
      // OT3-1063 (finding 445): NOT WITH THE HOLD. A peer that only lets the cell go (its last
      // player went next door, or two minutes indoors) keeps every creature of it, unloaded, as the
      // retail game does. Purged here, a room taken again was streamed under names no client had
      // (creatures nobody could see, that still attack), and outdoors the delete reached the peer:
      // the list rolled again, so what was killed two minutes ago stood alive, its corpse gone.
      if (this.authority.holderOf(cellKey) !== undefined) return;
      this.peerAck.delete(cellKey); // finding 447: what it had applied, and the waits for it, are of this hold
      if (!connected) await this.purgeNamedActors(cellKey);
    });
  }

  /** Finding 445: which engine has the body of an actor `player` names: this process's session of
   *  that peer. A row of an earlier process, or of a peer that is gone, names nobody's body. */
  private readonly engineRun = randomUUID().slice(0, 8);
  private engineOf(player: Player): string { return `${this.engineRun}:${player.id}`; }

  /** Finding 2053: a runtime actor's name is never used again: what was noted under it goes with its row. A death clears its
   *  fight only, and one that goes without dying (its engine gone, a spell over, a list rolled again) cleared nothing.
   *  Its script's variables stayed in the cell's own record, on disk too, and count against the cell's limit. */
  private forgetNet(doc: CellDoc, key: string): void {
    if (!key.startsWith('n:')) return;
    delete doc.memberVars?.[key];
    delete doc.enabled?.[key]; // finding 2351: hidden by its own script, then taken: net ids are never used again
    for (const m of [this.sharedDisp, this.sharedAi, this.combatOf, this.alsoFights, this.chaseOf, this.fightToldBy, this.peerEnabledAt, this.followWaiters, this.privateAi]) m.delete(key);
  }

  /** Drops the cell's named runtime actors, except those whose body `keep` (an engineOf) has. */
  private async purgeNamedActors(cellKey: string, keep?: string): Promise<void> {
    const doc = await this.cells.get(cellKey);
    let n = 0;
    for (const [key, p] of Object.entries(doc.placed)) {
      if (p.actor !== true || (keep !== undefined && p.engine === keep)) continue;
      // A private spawn from before a restart is built again by the new engine from its row, and
      // swept by its own rule (OT3-278, sendCellState). Findings 705, 903: so the row stays when the old
      // engine goes, too: a bought pack rat was deleted with all it carried at every peer restart and
      // every deploy. What a private spawn conjured ends with the engine that ran the spell.
      if (p.owner && p.owner.summon !== true) { if (keep !== undefined) p.engine = keep; continue; }
      // Finding 2620: nor a body with somebody's things on it (finding 1721 promises them the original's 72 hours): the next engine
      // builds it from its row and the record lays it down, where it fell. No list has that body any more: nothing is rolled for it.
      const d = doc.actorDeaths?.[key], on = doc.containers[key];
      if (d && on?.views && laidBy(on).length > 0) {
        const spot = this.deathSpots.get(`${cellKey}|${key}`)?.at[0];
        if (spot) { p.x = spot.x; p.y = spot.y; p.z = spot.z; delete doc.moved[key]; }
        if (keep !== undefined) p.engine = keep;
        delete d.lev;
        d.kept = true;
        this.cells.markDirty(cellKey);
        continue;
      }
      delete doc.placed[key];
      delete doc.moved[key];
      this.privateSpawns.delete(key); // finding 481: a purged body is not a live one
      this.forgetNet(doc, key);
      // Its death and loot are of a body nobody has (net ids are never used again).
      if (doc.actorDeaths) delete doc.actorDeaths[key];
      delete doc.containers[key];
      delete doc.stuckArrows?.[key];
      n++;
      this.relayActorDelete(cellKey, p.netId);
    }
    if (n > 0) {
      this.cells.markDirty(cellKey);
      log('info', 'world.named_actors_purged', { cellKey, n });
    }
  }

  /** A named runtime actor is gone from the record: every viewer's copy goes, and the body on every
   *  sim peer -- one that let the cell go does not hear it, and would stream the body unnamed when it
   *  takes the cell again (finding 445). A peer that never had it ignores the id. */
  private relayActorDelete(cellKey: string, netId: number): void {
    const body = { net: netId, cellKey, byId: 0 };
    this.relayCell(cellKey, 'ObjectDelete', body, (p) => p.system === true);
    for (const p of this.roster.systemsInWorld()) p.peer.sendEvent('ObjectDelete', body);
  }

  // Validates {cellKey, epoch} against the current authority for the sender's cell.
  // Actors are content refs only.
  /** OT3-1063 (finding 068): how long after walking out of a cell its last holder may still say
   *  an actor left it (ActorCellChange only). Matches the peer's DEPART_GRACE_S (actors.lua). */
  static readonly DEPART_GRACE_MS = 5000;

  private authCheck(player: Player, body: LTable, name: string): { cellKey: string; ref: ObjRef } | undefined {
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    const epoch = finite(body.get('epoch'));
    const ref = parseObjRef(body);
    // Content refs, or the net id of a runtime-spawned actor the holder named (spawn()).
    if (!cellKey || epoch === undefined || !ref) {
      this.invalid(player, name);
      return undefined;
    }
    if (this.authority.holderOf(cellKey) !== player.id || this.authority.currentEpoch(cellKey) !== epoch) {
      // OT3-1063 (finding 068): the companion the peer carried out of the house it just left.
      if (name === 'ActorCellChange' && player.system === true
        && this.authority.recentlyHeld(cellKey, player.id, epoch, WorldState.DEPART_GRACE_MS)) {
        log('info', 'actor.cellchange_after_revoke', { from: player.name, cellKey, epoch, key: ref.key });
        return { cellKey, ref };
      }
      log('warn', 'actor.dropped', { from: player.name, name, cellKey, epoch }); // stale/non-holder
      return undefined;
    }
    return { cellKey, ref };
  }

  // THE ONE ACTOR FACT A NON-HOLDER MAY STATE: "this actor follows me" (or stopped).
  // Recruiting a companion is a dialogue action, and dialogue runs on the recruiting player's
  // client -- never the holder on a peer-simulated world -- so under the holder-only rule the
  // fact died where it was born and no companion ever followed anyone. Bounded to exactly
  // that claim: the follow target must be the sender, the sender must be near the cell, and
  // only the player being followed may say the following stopped.
  // Keyed by the ACTOR, not the cell: a companion walks through doors, and a dismissal from
  // the new cell has to find the claim made in the old one. The cell rides along (updated by
  // the holder's ActorCellChange) so a claim can be replayed to whoever next holds that cell
  // -- the peer restarts, and a fresh process has never heard who follows whom.
  private readonly followedBy = new Map<string, { ref: ObjRef; cellKey: string; follow: number; charId: string; escort?: EscortOrder; at: number }>();
  // OT3-204: who each actor is fighting, as its holder last said (ActorAI.combat). A border
  // crossing hands the actor to another peer, whose copy was an AI-off puppet that may never
  // have heard the fight start; the new holder is told again so the chase goes on.
  private readonly combatOf = new Map<string, number>();
  /** OT3-3383: who serves whom, as the simulator says it with what they wear: refKey#phase of a private copy -> the player. */
  private readonly servesWhom = new Map<string, number>();
  private noteServes(key: string, owner: number | undefined): void {
    if (owner === undefined) { this.servesWhom.delete(key); return; }
    // A summon whose time is up says nothing more: whoever serves somebody that left is forgotten, now and then.
    if (this.servesWhom.size >= 512) for (const [k, o] of this.servesWhom) if (this.roster.get(o)?.inWorld !== true) this.servesWhom.delete(k);
    if (this.servesWhom.size >= 4096) this.servesWhom.clear();
    this.servesWhom.set(key, owner);
  }
  /** Every player whom somebody serves (a summon, a pack animal, a companion) -> the players these are fighting. */
  servedPlayers(): ReadonlyMap<number, readonly number[]> {
    const out = new Map<number, number[]>();
    for (const [k, owner] of this.servesWhom) {
      let foes = out.get(owner);
      if (!foes) out.set(owner, (foes = []));
      const refKey = k.slice(0, k.lastIndexOf('#')), foe = this.combatOf.get(refKey);
      if (foe !== undefined) foes.push(foe);
      foes.push(...(this.alsoFights.get(refKey) ?? [])); // they are next on its list, and it may strike at them already
    }
    return out;
  }
  /** Finding 1435: the other players it fights (ActorAI `also`): they are next on its list, or it strikes at a companion. */
  private readonly alsoFights = new Map<string, number[]>();
  // Finding 863: whom a guard is on its way to arrest (the holder's `ap`: Pursue, a player), and which
  // holder last said whom an actor fights or chases.
  private readonly chaseOf = new Map<string, number>();
  private readonly fightToldBy = new Map<string, number>();
  /** Finding 860: who landed blows on which actor, kept past the peer that saw them. */
  private readonly blows = new RecentBlows();

  /** Finding 860: a relayed spell's blow (server.ts combat actorHit). */
  noteBlow(p: Player, cellKey: string, refKey: string): void {
    if (p.charId) this.blows.note(cellKey, refKey, this.variantRouteFor(p, cellKey, refKey), p.charId);
  }

  /** The players online who struck this actor in its last 30 s: what the server heard (finding 860). */
  recentHitters(refKey: string, vphase?: string): number[] {
    return this.blows.of(refKey, vphase).flatMap((c) => this.roster.activeForChar(c)?.id ?? []);
  }

  /** The hitters of a death: the peer's own list and the blows an earlier peer reported (finding 860). */
  private hittersFor(from: Player, body: LTable, refKey: string, vphase?: string): number[] | undefined {
    if (from.system !== true) return undefined;
    const all = new Set([...(hittersOf(from, body) ?? []), ...this.recentHitters(refKey, vphase)]);
    return all.size > 0 ? [...all] : undefined;
  }
  // OT3-634: content actors whose shared death the server just FORGOT (liveDeaths: a `reset`
  // unique's 2 h, an open-world mob's 72 h, a legacy story death) but whose body the holder may
  // still have dead. Nothing else stands them up: the engine's own respawn is for Respawn-flagged
  // records only, and a running peer keeps every cell's state, so the nest crab A killed stayed a
  // corpse on the peer (and on every puppet) after its death was forgotten, and B's hitn: found
  // no live crab (s486). cellKey -> refKeys; sent to the holder as ActorRevive until it says the
  // actor stood up (its revive edge) or died again, for at most REVIVE_DUE_MS.
  private readonly reviveDue = new Map<string, Map<string, number>>();
  // OT3-664: levelled list spawns (`n:` rows with `lev`) whose death the server forgot. The engine
  // re-rolls a list only when it loads the cell, 72 h after the death on its own clock, so in a
  // cell the peer keeps loaded the corpse stayed and nothing came back. cellKey -> refKeys; sent
  // to the holder as ActorReroll (actors.lua MP_ActorReroll: mp.rerollLevelled) until it answers
  // ActorRerolled, for at most REVIVE_DUE_MS. The new creature is named like any list spawn.
  private readonly rerollDue = new Map<string, Map<string, number>>();
  // OT3-641: POPULATION-AWARE RESPAWN ([respawn], respawnpace.ts). `traffic` is who entered which
  // cell lately. `killers` is who landed a blow on each recorded death and has not left the cell
  // since ("<cellKey>|<refKey>" -> charIds; `held` = its hold was counted); `killsOf` is the same
  // by character. All memory only: after a restart every cell is quiet (vanilla's 72 h) and no
  // respawn waits for a killer.
  respawnRules: RespawnRules = DEFAULT_RESPAWN_RULES;
  private readonly traffic = new CellTraffic();
  private readonly killers = new Map<string, { chars: Set<string>; held?: true }>();
  private readonly killsOf = new Map<string, Set<string>>();
  private static readonly KILLERS_MAX = 8192;
  private static readonly KILLERS_PER_DEATH = 8;
  private noteKillers(cellKey: string, refKey: string, playerIds: readonly (number | undefined)[]): void {
    const k = `${cellKey}|${refKey}`;
    this.dropKillers(k);
    const chars = new Set(playerIds.map((id) => (id === undefined ? undefined : this.roster.get(id)))
      .filter((p): p is Player => p !== undefined && p.system !== true && !!p.charId && p.cellKey === cellKey)
      .map((p) => p.charId).slice(0, WorldState.KILLERS_PER_DEATH));
    if (chars.size === 0) return;
    if (this.killers.size >= WorldState.KILLERS_MAX) this.dropKillers(this.killers.keys().next().value!);
    this.killers.set(k, { chars });
    for (const c of chars) {
      let mine = this.killsOf.get(c);
      if (!mine) this.killsOf.set(c, (mine = new Set()));
      mine.add(k);
    }
  }
  private dropKillers(k: string): void {
    const e = this.killers.get(k);
    if (!e) return;
    this.killers.delete(k);
    for (const c of e.chars) {
      const mine = this.killsOf.get(c);
      mine?.delete(k);
      if (mine?.size === 0) this.killsOf.delete(c);
    }
  }
  /** `charId` is in `cellKey` now: it no longer stands by its kills anywhere else (a killer who
   *  comes back later is an entrant like any other, as in vanilla). */
  private killerMoved(charId: string, cellKey: string): void {
    const mine = this.killsOf.get(charId);
    if (!mine) return;
    for (const k of [...mine]) {
      if (k.startsWith(`${cellKey}|`)) continue;
      mine.delete(k);
      const e = this.killers.get(k);
      e?.chars.delete(charId);
      if (e?.chars.size === 0) this.killers.delete(k);
    }
    if (mine.size === 0) this.killsOf.delete(charId);
  }
  /** Is a character that landed a blow on this death still standing in the cell? */
  private killerHere(cellKey: string, refKey: string): boolean {
    const k = this.killers.get(`${cellKey}|${refKey}`);
    if (!k) return false;
    const here = this.roster.humansInWorld().some((p) => p.cellKey === cellKey && k.chars.has(p.charId));
    if (here && !k.held) { k.held = true; metrics.actorRespawnHeld.inc(); }
    return here;
  }
  /** OT3-1063 finding 1145: NOR ON TOP OF ANYBODY ELSE. By "<cellKey>|<refKey>", where the body of each recorded death
   *  lies and where it will rise (its own place, finding 529). Is somebody within RISE_CLEAR of either who did not come in
   *  just now? A cell is judged whenever anybody is sent it, so a friend who walked in late stood the strangers' dead up
   *  around the party already inside, out of the body it was searching. The original brings a place back as you enter it,
   *  never around you. It waits killerHoldHours from the first time it had to (`heldH`), not from when it was due: when
   *  that is changes with every visitor. Memory only, as `killers`. */
  private readonly deathSpots = new Map<string, { at: { x: number; y: number; z: number }[]; heldH?: number }>();
  private static readonly RISE_CLEAR = 1_500; // about a room
  private noteDeathSpot(cellKey: string, refKey: string, body: LTable): void {
    const home = body.get('home');
    const at = [fellAt(body), home instanceof Map ? fellAt(home as LTable) : undefined].filter((p) => p !== undefined);
    const k = `${cellKey}|${refKey}`;
    this.deathSpots.delete(k);
    if (at.length === 0) return;
    if (this.deathSpots.size >= WorldState.KILLERS_MAX) this.deathSpots.delete(this.deathSpots.keys().next().value!);
    this.deathSpots.set(k, { at });
  }
  private somebodyBeside(cellKey: string, refKey: string, nowH: number): boolean {
    const spot = this.deathSpots.get(`${cellKey}|${refKey}`), hold = this.respawnRules.killerHoldHours;
    if (!spot || hold <= 0 || (spot.heldH !== undefined && nowH - spot.heldH >= hold)) return false;
    const since = Date.now() - WorldState.SETTLED_IN_MS;
    const here = this.roster.humansInWorld().some((p) => p.pose !== undefined && cellsVisible(p.cellKey, cellKey)
      && Math.max(p.cellChangedAt ?? 0, p.joinedWorldAt ?? 0) <= since
      && spot.at.some((at) => Math.hypot(p.pose!.x - at.x, p.pose!.y - at.y, p.pose!.z - at.z) <= WorldState.RISE_CLEAR));
    if (here && spot.heldH === undefined) { spot.heldH = nowH; metrics.actorRespawnHeld.inc(); }
    return here;
  }
  /** Distinct characters using `cellKey` (an exterior: its 3x3): whoever entered within the
   *  window, and whoever stands there now (their entry is refreshed). */
  private visitorsOf(cellKey: string, nowH: number): number {
    const around = new Set(cellsAround(cellKey));
    for (const p of this.roster.humansInWorld()) {
      if (p.charId && p.cellKey !== undefined && around.has(p.cellKey)) this.traffic.note(p.cellKey, p.charId, nowH);
    }
    return this.traffic.visitors(cellKey, nowH, this.respawnRules.windowHours);
  }
  /** Finding 1145: whoever came in less than this ago is an entrant: what is due stands up for them, as in vanilla. */
  static SETTLED_IN_MS = 10_000;
  private static readonly REVIVE_DUE_MAX = 512;
  private static readonly REVIVE_DUE_MS = 10 * 60_000;
  private static readonly MAX_FOLLOWERS = 16; // per player
  // OT3-278 (F5): who asked for a follower another character had (refKey -> playerIds), told
  // when it is free again; the order is theirs to repeat (talk to it again).
  private readonly followWaiters = new Map<string, Set<number>>();
  static readonly FOLLOWER_OWNED_TEXT = msg('srv.follow.owned');
  static readonly FOLLOWER_FREE_TEXT = msg('srv.follow.free');
  private tellFollowWaiters(refKey: string): void {
    const waiting = this.followWaiters.get(refKey);
    if (!waiting) return;
    this.followWaiters.delete(refKey);
    for (const id of waiting) this.roster.get(id)?.peer.sendEvent('ChatMessage', serverLine(WorldState.FOLLOWER_FREE_TEXT));
  }
  // OT3-118: a claim whose character has been gone (offline, not seen to claim or change
  // cell) this long lets the companion go -- no escort NPC held forever by one player.
  static FOLLOW_IDLE_MS = 15 * 60_000;
  private followStale(f: { follow: number; at: number }): boolean {
    return !(f.follow >= 0 && this.roster.get(f.follow)) && Date.now() - f.at >= WorldState.FOLLOW_IDLE_MS;
  }
  private async expireFollows(): Promise<void> {
    for (const [key, f] of [...this.followedBy]) {
      if (!this.followStale(f)) continue;
      // Finding 270: a private spawn following its own character (a pet bought from Rerlas Mon)
      // is nobody else's to free: it waits for its owner, as in single player.
      if (this.privateSpawnAsker(key) === f.charId) continue;
      this.followedBy.delete(key);
      await this.storeFollow(f.cellKey, key);
      if (f.follow >= 0) this.ghosts.release(f.follow, 'follow', key); // OT3-274
      this.tellFollowWaiters(key);
      log('info', 'actor.follow_expired', { cellKey: f.cellKey, key });
    }
  }
  private static readonly MAX_ACTOR_SPAWNS_PER_MIN = 10; // a sleeper ambush is one or two
  private actorSpawnsBy = new Map<number, number[]>(); // playerId -> recent request times (spawn)
  static readonly MAX_HUMAN_PLACES_PER_MIN = 120; // OT3-560: drops and item placements
  private placesBy = new Map<number, number[]>(); // playerId -> recent placement times
  private static readonly SCRIPT_SPAWN_DEDUPE_MS = 5_000; // OT3-109: one script, N clients
  private recentScriptSpawns = new Map<string, { at: number; by: number; ask: number }>(); // cellKey|recordId -> first asker; `ask` is on its asks and bodies too (finding 2170)
  private lastAsk = 0;
  /** OT3-278: [sharing] privateScriptSpawns: a human's script actor spawn is private to its
   *  character's world (server.ts sets it from config; default on). */
  privateScriptSpawns = false;
  /** How long a private spawn (alive or a corpse not looted) outlives its request. */
  static PRIVATE_SPAWN_TTL_MS = 15 * 60_000;
  /** OT3-278: net refKey -> the private spawn's owner. */
  private privateSpawns = new Map<string, { cellKey: string; charId: string; tag?: string; ownerId: number; at: number; recordId: string; by?: string; also?: string[]; ask?: number; pet?: true; owed?: true; uncounted?: true; reading?: { g: string; n: number } }>();
  /** Finding 746: this private spawn follows, or has followed, the character it was made for. Kept with
   *  its row, so that it is known after a restart too. `stays` (finding 1756): it was told to. */
  private async notePet(cellKey: string, refKey: string, stays: boolean): Promise<void> {
    const s = this.privateSpawns.get(refKey), owner = (await this.cells.get(cellKey)).placed[refKey]?.owner;
    if (!s || !owner) return;
    s.pet = owner.pet = true;
    if (stays) owner.stays = Date.now(); else delete owner.stays;
    s.at = owner.at = Date.now();
    this.cells.markDirty(cellKey);
  }
  /** Finding 637: the character whose script placed this private spawn (a party follower's stands in
   *  the anchor's world, so not always the world's), undefined for anything else. */
  privateSpawnAsker(refKey: string): string | undefined {
    const s = this.privateSpawns.get(refKey);
    return s?.by ?? s?.charId;
  }
  /** Finding 2119: did this character's own script ask for this private spawn: placed for them, or one body for a party that slept together (`also`)? */
  askedForSpawn(charId: string, refKey: string): boolean {
    const s = this.privateSpawns.get(refKey);
    return s !== undefined && ((s.by ?? s.charId) === charId || s.also?.includes(charId) === true);
  }
  /** ... `charId`'s script asked for what was asked for as `ask` a moment ago: the same body, standing or about to, kept with its row. False: there is none any more. */
  private shareSpawn(charId: string, ask: number): boolean {
    const add = (o: { also?: string[] }): void => { if (!o.also?.includes(charId)) (o.also ??= []).push(charId); };
    let n = 0;
    for (const list of this.privateAsks.values()) for (const a of list) if (a.ask === ask) { add(a); n++; }
    for (const [key, s] of this.privateSpawns) {
      if (s.ask !== ask) continue;
      add(s); n++;
      const row = this.cells.getCached(s.cellKey)?.placed[key]?.owner;
      if (row) { row.also = [...s.also!]; this.cells.markDirty(s.cellKey); }
    }
    return n > 0;
  }
  /** Finding 2120: somebody a script sent to a player, whose own greeting sets them on whoever hears it (Lucan Ostorius's second
   *  self): is that greeting this character's? Undefined for everybody else. */
  sentGreeting(charId: string, refKey: string): boolean | undefined {
    const rec = this.privateSpawns.size > 0 ? this.privateSpawns.get(refKey)?.recordId : undefined;
    return rec === undefined || !this.questAttackQuests?.(rec, rec).length ? undefined : this.askedForSpawn(charId, refKey);
  }
  /** ... and their page is told right after it was shown him, before his script runs there. */
  private tellSentGreeting(p: Player, cellKey: string, refKey: string): void {
    const mine = p.system === true ? undefined : this.sentGreeting(p.charId, refKey), ref = parseRefKey(refKey);
    if (mine !== undefined && ref) this.onSentGreeting?.(p, { cellKey, ref }, mine);
  }
  onSentGreeting?: (p: Player, at: { cellKey: string; ref: ObjRef }, mine: boolean) => void;
  /** OT3-1063 finding 744: A PET IS IN THE WORLD ITS OWNER STANDS IN. A private spawn is in the worlds it
   *  was asked in (spawnInWorld). One that follows the character it was made for (Rerlas Mon's pack rat)
   *  goes with them: once its owner joined a party and stood in the leader's world, their own rat was
   *  hidden from them and refused them, with all it carried. Its owner always sees it, and so does
   *  everybody in the world the owner stands in now. undefined = no private spawn we know. */
  private spawnShown(p: Player, cellKey: string, refKey: string): boolean | undefined {
    const s = this.privateSpawns.get(refKey);
    if (!s) return this.summonedIn(p, cellKey, refKey) || undefined; // finding 777
    const pet = this.petOwner(refKey), view = this.viewerOf(p, cellKey), askers = [s.by ?? s.charId, ...((pet === undefined && s.also) || [])]; // finding 2170: each of those it came for
    // Finding 774: one that is no pet goes with whom it was placed for as well (the assassin sent for them when they join
    // a friend); it also stays in the world it was asked in.
    return askers.some((a) => p.charId === a || view === this.petWorld(a)) || (pet === undefined && spawnInWorld(s, view));
  }
  /** The character whose pet this private spawn is: it was made for them and follows them, or did (finding 746). */
  private petOwner(refKey: string): string | undefined {
    const asker = this.privateSpawnAsker(refKey);
    return this.privateSpawns.get(refKey)?.pet || (asker !== undefined && this.followedBy.get(refKey)?.charId === asker) ? asker : undefined;
  }
  /** Finding 777: a summon's row holds the KEYS of the worlds its summoner stood in (OT3-805), and a world gets another key
   *  with any quest effect in the cell: the fighter could not touch what their opponent had called up any more, and
   *  who joined them was not shown it. net refKey -> the characters whose worlds those were. */
  private readonly summonWorlds = new Map<string, { cellKey: string; worlds: Set<string> }>();
  private summonedIn(p: Player, cellKey: string, refKey: string): boolean {
    const w = this.summonWorlds.size > 0 ? this.viewerOf(p, cellKey) ?? p.charId : undefined;
    return w !== undefined && this.summonWorlds.get(refKey)?.worlds.has(w) === true;
  }
  /** Where a spawn that is not everybody's stands. */
  private spawnCell(refKey: string): string | undefined { return this.privateSpawns.get(refKey)?.cellKey ?? this.summonWorlds.get(refKey)?.cellKey; }
  private petWorld(owner: string): string {
    const o = this.roster.activeForChar(owner);
    return (o?.inWorld === true && o.cellKey ? this.viewerOf(o, o.cellKey) : undefined) ?? owner;
  }
  /** playerId -> the private spawns of others on their screen (a pet; finding 774: an ambusher): shown as soon as they and the owner share a world,
   *  taken away when they part. A client that has one already ignores the place. */
  private readonly petsShown = new Map<number, Set<string>>();
  /** Finding 1488: a picture of the whole cell shows them as well. Left to the next pass, one who parted from the owner before it kept them. */
  private notePetsShown(p: Player, cellKey: string, doc: CellDoc): void {
    if (this.privateSpawns.size === 0 && this.summonWorlds.size === 0) return;
    for (const key of Object.keys(doc.placed)) {
      if (this.spawnCell(key) === undefined || this.privateSpawnAsker(key) === p.charId || this.spawnShown(p, cellKey, key) !== true) continue;
      const had = this.petsShown.get(p.id);
      if (had) had.add(key); else this.petsShown.set(p.id, new Set([key]));
    }
  }
  private showSpawn(p: Player, at: string, key: string): void {
    const doc = this.cells.getCached(at), row = doc?.placed[key], dead = doc?.actorDeaths?.[key];
    if (!row) return;
    p.peer.sendEvent('ObjectPlace', { netId: row.netId, recordId: row.recordId, cellKey: at, x: row.x, y: row.y, z: row.z, rotZ: row.rotZ, count: row.count, byId: 0, actor: true });
    this.tellSentGreeting(p, at, key); // finding 2120
    if (dead) p.peer.sendEvent('ActorDeath', { ...objRefToJs(parseRefKey(key)!), cellKey: at, epoch: this.authority.currentEpoch(at) ?? 0, deathNo: dead.deathNo, mute: true });
  }
  private syncPets(p: Player, here: readonly string[]): void {
    const had = this.petsShown.get(p.id);
    if (!had && here.length === 0) return;
    const now = new Set<string>();
    for (const key of here) {
      const at = this.spawnCell(key);
      if (at === undefined || this.privateSpawnAsker(key) === p.charId || !cellsVisible(p.cellKey, at)) continue;
      now.add(key);
      if (!had?.has(key)) this.showSpawn(p, at, key);
    }
    for (const key of had ?? []) {
      const at = this.spawnCell(key), ref = parseRefKey(key);
      if (!now.has(key) && at !== undefined && ref && cellsVisible(p.cellKey, at)) p.peer.sendEvent('ObjectDelete', { ...objRefToJs(ref), cellKey: at, byId: 0 });
    }
    if (now.size > 0) this.petsShown.set(p.id, now); else this.petsShown.delete(p.id);
  }
  /** Finding 2677: is there still such a character? Unset: yes. */
  characterExists?: (charId: string) => boolean;
  /** Finding 636: does a character's quest count this actor's death (ContentTable.countsForCharacter)? */
  countsForCharacter?: (recordId: string) => boolean;
  /** Finding 638: does a quest's script set this actor on another, or another on it (ContentTable.setOnByScript)? */
  setOnByScript?: (recordId: string) => boolean;
  /** Finding 1555: it fell a moment ago, and its character's page has not counted it yet. */
  spawnUncounted?: (refKey: string) => boolean;
  /** OT3-1063 finding 481: A SCRIPT-PLACED KILL TARGET IS OWED UNTIL IT IS KILLED. Navil Ienith's
   *  script places Ranes Ienith once (its doOnce persists) and Ranes stands nowhere in the content, so
   *  a private spawn that went (15 min, the owner's logout, a released cell, a restart) left
   *  MT_WritNavil 75..100 and TG_KillIenith 100 out of reach for good. `needed` = a quest stage needs
   *  this record dead (story-kills.json); `killed` = this character's own tally has it. Finding 2546: or he was sent
   *  to say something, and `killed` is also that it has been said. */
  owedSpawns?: {
    needed(recordId: string): boolean;
    killed(charId: string, recordId: string): boolean;
    /** Finding 1432: killed, but its killer had left before its script had read the death: it is owed once more. */
    unread?(charId: string, recordId: string): boolean;
    all(charId: string): Record<string, OwedSpawn> | undefined;
    set(charId: string, recordId: string, at: OwedSpawn | undefined): void;
  };
  static readonly MAX_OWED_SPAWNS = 16; // per character; retail has seven such records in all
  private spawnOwed(charId: string, recordId: string): boolean {
    return this.owedSpawns?.all(charId)?.[recordId] !== undefined && !this.owedSpawns.killed(charId, recordId);
  }
  private noteOwedSpawn(charId: string, recordId: string, at: OwedSpawn): void {
    const o = this.owedSpawns;
    if (!o || !o.needed(recordId) || o.killed(charId, recordId)) return;
    const all = o.all(charId) ?? {};
    if (all[recordId] || Object.keys(all).length >= WorldState.MAX_OWED_SPAWNS) return; // the first place it stood is where it waits
    o.set(charId, recordId, at);
  }
  /** Finding 481, every sim-peer pass: a character back at the spot of a target they still have to
   *  kill, whose body is gone, gets it placed again as their script placed it: private, by the holder,
   *  in the world they see (finding 704: with a party, the leader's; one body there is enough). */
  private restoreOwedSpawns(): void {
    const o = this.owedSpawns;
    if (!o || !this.privateScriptSpawns) return;
    for (const p of this.roster.inWorld()) {
      if (p.system === true || p.bot || p.inChargen === true) continue;
      const all = o.all(p.charId);
      if (!all) continue;
      for (const [recordId, at] of Object.entries(all)) {
        if (o.killed(p.charId, recordId)) { o.set(p.charId, recordId, undefined); continue; }
        if (!cellsVisible(p.cellKey, at.cellKey)) continue;
        const world = this.viewerOf(p, at.cellKey) ?? p.charId;
        this.enqueue(async () => {
          const doc = await this.cells.get(at.cellKey);
          for (const [k, pl] of Object.entries(doc.placed)) { // still standing since before a restart
            if (pl.owner && (spawnInWorld(pl.owner, world) || pl.owner.also?.includes(p.charId)) && pl.recordId.toLowerCase() === recordId && !this.privateSpawns.has(k)) {
              this.privateSpawns.set(k, { cellKey: at.cellKey, charId: pl.owner.charId, ownerId: p.id, at: pl.owner.at, recordId,
                ...(pl.owner.by !== undefined ? { by: pl.owner.by } : {}), ...(pl.owner.tag !== undefined ? { tag: pl.owner.tag } : {}), ...(pl.owner.also ? { also: [...pl.owner.also] } : {}), ...(pl.owner.pet ? { pet: true } : {}), ...(pl.owner.owed ? { owed: true } : {}), ...(pl.owner.uncounted ? { uncounted: true } : {}), ...(pl.owner.reading ? { reading: pl.owner.reading } : {}) });
            }
          }
          const shown = [...this.privateSpawns].filter(([k, s]) => s.recordId === recordId && this.spawnShown(p, at.cellKey, k) === true);
          // Finding 1432: what lies there is the body whose death was missed: it makes room, and the next pass places it anew.
          if (shown.length > 0 && o.unread?.(p.charId, recordId) === true && shown.every(([k]) => doc.actorDeaths?.[k] !== undefined)) {
            for (const [k] of shown) this.takePrivateSpawn(doc, at.cellKey, k, 'unread_death');
            return;
          }
          if (shown.length > 0) return;
          const now = Date.now();
          const asked = this.privateAsks.get(`${at.cellKey}|${recordId}`)?.some((a) => (spawnInWorld(a, world) || a.also?.includes(p.charId)) && (a.to === undefined || now - a.at < 60_000));
          const holder = this.authority.holderOf(at.cellKey);
          const to = holder === undefined ? undefined : this.roster.get(holder);
          if (asked || to?.system !== true || p.inWorld !== true) return;
          const phase = this.notePrivateAsk(p, at.cellKey, recordId, 1, at, to.id);
          to.peer.sendEvent('QuestSpawn', { recordId, cellKey: at.cellKey, x: at.x, y: at.y, z: at.z, count: 1, forId: p.id,
            private: true, phase });
          log('info', 'world.owed_spawn_restored', { recordId, cellKey: at.cellKey, by: p.name });
        }, at.cellKey);
      }
    }
  }
  /** OT3-278: the private asks forwarded to a holder and not named yet: cellKey|recordId -> asks. `to`: the
   *  sim peer that has it; undefined while none does (finding 889, replayPrivateAsks). */
  private privateAsks = new Map<string, PrivateAsk[]>();
  /** Finding 120 (OT3-1584): the peer tag a private spawn of `world` stands under; the avatars
   *  that see that world carry it too while it has one (reconcileOwnTags), and nobody else. */
  static ownKey(world: string): string { return `own:${world}`; }
  static tagOf(s: { charId: string; tag?: string }): string { return s.tag ?? WorldState.ownKey(s.charId); }
  /** Finding 2550: the tag for the next one placed in `world`. A body that came for two friends stays with both when their party ends (2170), and
   *  one that came for a follower goes with them (774): they carry this world's tag from then on, and would meet whoever is placed under it
   *  later without being shown them. So that one gets a tag which nobody outside this world carries. undefined = the world's own. */
  private freshTag(world: string): string | undefined {
    const out = new Set<string>(), all = [...this.privateSpawns.values(), ...[...this.privateAsks.values()].flat()].filter((s) => s.charId === world);
    for (const s of all) if ([s.by ?? s.charId, ...(s.also ?? [])].some((c) => this.petWorld(c) !== world)) out.add(WorldState.tagOf(s));
    if (!out.has(WorldState.ownKey(world))) return undefined;
    return all.map(WorldState.tagOf).find((k) => !out.has(k)) ?? `${WorldState.ownKey(world)}/${Date.now().toString(36)}`;
  }
  /** Finding 2550, the rest: ONE TAG, ONE SET OF EYES. Two who stand under one tag and are not (any more) seen by the same worlds part as well: the simulator
   *  gives the one that fewer know another tag. Placed for the leader before the party parted, it met the friend who no longer sees it. */
  private partTags(peers: readonly Player[]): void {
    const seenBy = (s: { charId: string; by?: string; also?: string[] }, pet: boolean): string => {
      const out = [...new Set([s.by ?? s.charId, ...((!pet && s.also) || [])].map((c) => this.petWorld(c)).filter((c) => c !== s.charId))].sort();
      return out.length > 0 ? `${pet ? 'pet ' : ''}${out.join(' ')}` : ''; // a pet that went with its owner is not in the world it was asked in
    };
    const all = [...this.privateSpawns].map(([key, s]) => ({ key, s, eyes: seenBy(s, this.petOwner(key) !== undefined) }));
    if (!all.some((a) => a.eyes !== '')) return;
    all.sort((a, b) => Number(a.eyes === '') - Number(b.eyes === '')); // whoever others see as well keeps the tag they carry
    const whose = new Map<string, string>(); // tag -> the eyes it stands for
    for (const a of all) if (!whose.has(WorldState.tagOf(a.s))) whose.set(WorldState.tagOf(a.s), a.eyes);
    for (const a of [...this.privateAsks.values()].flat()) if (!whose.has(WorldState.tagOf(a))) whose.set(WorldState.tagOf(a), seenBy(a, false));
    for (const { key, s, eyes } of all) {
      const old = WorldState.tagOf(s), own = WorldState.ownKey(s.charId);
      if (whose.get(old) === eyes) continue;
      let tag = [...whose].find(([k, e]) => e === eyes && (k === own || k.startsWith(`${own}/`)))?.[0] ?? own;
      for (let n = 0; whose.has(tag) && whose.get(tag) !== eyes; n++) tag = `${own}/${(Date.now() + n).toString(36)}`;
      whose.set(tag, eyes);
      const file = (o: { tag?: string }, k: string): void => { if (k === own) delete o.tag; else o.tag = k; };
      const tell = (k: string): void => { for (const peer of peers) peer.peer.sendEvent('SpawnOwn', { netId: Number(key.slice(2)), own: k }); };
      file(s, tag);
      tell(tag);
      const row = this.cells.getCached(s.cellKey)?.placed[key]?.owner, cellKey = s.cellKey;
      if (row) { file(row, tag); this.cells.markDirty(cellKey); }
      else this.enqueue(async () => { // nobody stands in its cell, and the row is on disk only: it would tell the old tag to the next simulator that asks
        const late = (await this.cells.get(cellKey)).placed[key]?.owner, now = this.privateSpawns.get(key);
        if (late && now) { file(late, WorldState.tagOf(now)); this.cells.markDirty(cellKey); tell(WorldState.tagOf(now)); } // once more: the old row may have been read meanwhile
        if (this.roster.interest.occupied(cellKey)) return;
        await this.cells.flushKey(cellKey);
        if (!this.roster.interest.occupied(cellKey)) this.cells.evictClean(cellKey);
      }, cellKey);
      log('info', 'world.private_spawn_retagged', { key, cellKey: s.cellKey, recordId: s.recordId, from: old, to: tag });
    }
  }
  private ownSent = new Map<number, string>(); // playerId -> the own keys last sent to the peers, one per line
  private ownPeers = '';
  /** Finding 120: every human whose world (viewerOf, in their cell) has a live private spawn is
   *  tagged with that world's own key on the sim peer; the rest are untagged. Only changes go out.
   *  Finding 704: a spawn stands under the key of the world it was asked in and is in its asker's own
   *  world too (spawnInWorld), so a world can need more than one key: then `own` is a list.
   *  Finding 744: a pet's key goes with its owner (spawnShown). */
  reconcileOwnTags(): void {
    const all = this.roster.inWorld();
    const peers = all.filter((p) => p.system === true);
    this.partTags(peers);
    const within = new Map<string, string[]>(), mine = new Map<string, string[]>(); // world -> the spawns in it | whom they were placed for -> theirs
    for (const [key, s] of this.privateSpawns) {
      const asker = s.by ?? s.charId, pet = this.petOwner(key) !== undefined, askers = new Set([asker, ...((!pet && s.also) || [])]); // finding 774: any of them goes with its character, not only a pet; 2170: with each it came for
      for (const a of askers) mine.set(a, [...(mine.get(a) ?? []), key]);
      for (const w of new Set([...[...askers].map((a) => this.petWorld(a)), ...(pet ? [] : [s.charId, asker])])) within.set(w, [...(within.get(w) ?? []), key]);
    }
    for (const [key, s] of this.summonWorlds) if (this.cells.getCached(s.cellKey)?.placed[key] === undefined) this.summonWorlds.delete(key); // its time was up
    // A peer that (re)joined has no tags: everything is told again.
    const peerIds = peers.map((p) => p.id).sort().join(',');
    if (peerIds !== this.ownPeers) { this.ownPeers = peerIds; this.ownSent.clear(); }
    const seen = new Set<number>();
    for (const p of all) {
      if (p.system === true) continue;
      seen.add(p.id);
      const w = p.cellKey ? this.viewerOf(p, p.cellKey) : undefined;
      const here = (w !== undefined && within.get(w)) || [];
      this.syncPets(p, this.summonWorlds.size === 0 ? here : [...here, ...[...this.summonWorlds].filter(([k, s]) => cellsVisible(p.cellKey, s.cellKey) && this.refPresentFor(p, s.cellKey, k)).map(([k]) => k)]);
      const list = [...new Set([...[...here, ...(mine.get(p.charId) ?? [])].map((k) => this.privateSpawns.get(k)!)
        .filter((s) => !s.also || cellsVisible(p.cellKey, s.cellKey)).map((s) => WorldState.tagOf(s))])].sort();
      const want = list.join('\n');
      if ((this.ownSent.get(p.id) ?? '') === want) continue;
      if (want) this.ownSent.set(p.id, want); else this.ownSent.delete(p.id);
      for (const peer of peers) peer.peer.sendEvent('AvatarOwn', { id: p.id, own: list.length > 1 ? list : want });
    }
    for (const id of [...this.ownSent.keys()]) if (!seen.has(id)) this.ownSent.delete(id);
    for (const id of [...this.petsShown.keys()]) if (!seen.has(id)) this.petsShown.delete(id);
  }
  private notePrivateAsk(player: Player, cellKey: string, recordId: string, count: number, at: { x: number; y: number; z: number }, to?: number, ask?: number): string {
    const k = `${cellKey}|${recordId.toLowerCase()}`;
    const now = Date.now();
    const list = (this.privateAsks.get(k) ?? []).filter((a) => a.to === undefined || now - a.at < 60_000);
    // Finding 120: the spawn belongs to the WORLD the asker sees (a party follower: the anchor's),
    // the one it is shown in; owned by the follower's own character it was shown to nobody.
    const charId = this.viewerOf(player, cellKey) ?? player.charId, tag = this.freshTag(charId);
    list.push({ id: player.id, charId, ...(tag !== undefined ? { tag } : {}), by: player.charId, left: Math.max(1, Math.min(count, MAX_HUMAN_ACTOR_SPAWN_COUNT)), at: now,
      x: at.x, y: at.y, z: at.z, ...(to !== undefined ? { to } : {}), ...(ask !== undefined ? { ask } : {}) });
    list[list.length - 1]!.k = this.keepAsk(player.charId, { rec: recordId.toLowerCase(), cellKey, x: at.x, y: at.y, z: at.z, n: list[list.length - 1]!.left });
    this.privateAsks.set(k, list.slice(-16));
    return WorldState.tagOf({ charId, tag });
  }
  /** Finding 2528: A SCRIPT ASKS ONCE, AND THE SERVER MAY STOP BEFORE ANYBODY STANDS THERE. `hunterScript` has counted its hunter by then
   *  and `navil ienith` has his doOnce; the ask was in memory only, and the body's row up to 45 s from the disk. So an ask for somebody a
   *  quest counts is on the character's record until the simulator has named the body and its cell is written. A kill target is
   *  owed from the ask on (finding 481), not from the naming. */
  spawnAsks?: { all(charId: string): SpawnAsk[] | undefined; set(charId: string, asks: SpawnAsk[]): void };
  private readonly askedHere = new Set<string>(); // the keys of the asks this process has made
  private readonly askBusy = new Set<string>(); // ... and of those that are just being looked at, or written
  private readonly askUnwritten = new Set<string>(); // ... and of those whose body stands, and its cell could not be written
  private askNo = 0;
  private keepAsk(charId: string, at: Omit<SpawnAsk, 'k'>): string | undefined {
    this.noteOwedSpawn(charId, at.rec, { cellKey: at.cellKey, x: at.x, y: at.y, z: at.z });
    if (!this.spawnAsks || this.countsForCharacter?.(at.rec) !== true) return undefined;
    const k = `${Date.now().toString(36)}.${++this.askNo}`;
    this.askedHere.add(k);
    this.spawnAsks.set(charId, [...this.spawnAsks.all(charId) ?? [], { k, ...at }].slice(-WorldState.MAX_OWED_SPAWNS));
    return k;
  }
  private askDone(charId: string, k: string): void {
    this.askedHere.delete(k);
    this.askUnwritten.delete(k);
    const all = this.spawnAsks?.all(charId);
    if (all?.some((a) => a.k === k)) this.spawnAsks!.set(charId, all.filter((a) => a.k !== k));
  }
  /** The body stands: its row goes to disk at once, then the ask is over. A write that failed is tried again at the next pass, and the ask stays on
   *  the record until then. */
  private async askStands(cellKey: string, asker: string, k: string | undefined, last: boolean): Promise<void> {
    if (k !== undefined) this.askBusy.add(k);
    await this.cells.flushKey(cellKey);
    if (k === undefined) return;
    this.askBusy.delete(k);
    if (!last) return;
    if (this.cells.unwritten(cellKey)) this.askUnwritten.add(k); else this.askDone(asker, k);
  }
  /** Every sim-peer pass: what the last process was asked for and nobody has named is asked for once more, when its character is back there.
   *  An ask of this process that has run out (finding 889) is over. */
  private askOnceMore(): void {
    const kept = this.spawnAsks;
    if (!kept || !this.privateScriptSpawns) return;
    const open = new Set([...this.privateAsks.values()].flat().map((a) => a.k));
    for (const p of this.roster.inWorld()) {
      if (p.system === true || p.bot || p.inChargen === true) continue;
      for (const a of kept.all(p.charId) ?? []) {
        if (this.askBusy.has(a.k) || open.has(a.k)) continue;
        if (this.askUnwritten.has(a.k)) { this.askBusy.add(a.k); this.enqueue(() => this.askStands(a.cellKey, p.charId, a.k, true), a.cellKey); continue; }
        if (this.askedHere.has(a.k)) { this.askDone(p.charId, a.k); continue; }
        if (!cellsVisible(p.cellKey, a.cellKey)) continue;
        this.askBusy.add(a.k);
        this.enqueue(async () => {
          try {
            const doc = await this.cells.get(a.cellKey);
            if (p.inWorld !== true) return;
            this.askDone(p.charId, a.k);
            const left = a.n - Object.values(doc.placed).filter((pl) => pl.owner?.k === a.k).length; // named and written, and then the server went
            if (left <= 0) return;
            this.notePrivateAsk(p, a.cellKey, a.rec, left, a); // the next pass asks the holder (finding 889)
            log('info', 'world.spawn_asked_again', { recordId: a.rec, cellKey: a.cellKey, by: p.name });
          } finally { this.askBusy.delete(a.k); }
        }, a.cellKey);
      }
    }
  }
  /** Finding 890: a counted spawn (`huntercount`) died and the character whose script placed it was not there
   *  to have it come off their count: it is owed to them, with its row, until they are back. */
  oweCountedKill(cellKey: string, refKey: string, uncounted = false): void {
    const s = this.privateSpawns.get(refKey), doc = this.cells.getCached(cellKey);
    if (!s || (doc && !doc.placed[refKey]?.owner)) return;
    s.owed = true;
    if (uncounted) s.uncounted = true;
    this.countedRow(cellKey, refKey, (owner) => {
      if (s.owed !== true) return; // forgiven before the cell was read
      owner.owed = true;
      if (s.uncounted) owner.uncounted = true;
      delete owner.reading;
      log('info', 'world.counted_spawn_owed', { cellKey, refKey, recordId: s.recordId });
    });
  }
  /** Finding 2913: the character was alone there and is gone: their cell has left memory when it shows that the death was never counted.
   *  Its row is read again; nothing was owed before, and the hunt could not end. */
  private countedRow(cellKey: string, refKey: string, write: (owner: NonNullable<PlacedObject['owner']>) => void): void {
    const now = (): void => {
      const owner = this.cells.getCached(cellKey)?.placed[refKey]?.owner;
      if (!owner) return;
      write(owner);
      this.cells.markDirty(cellKey);
    };
    if (this.cells.getCached(cellKey)) { now(); return; }
    this.enqueue(async () => {
      await this.cells.get(cellKey);
      now();
      this.onCellVacated(cellKey); // and out of memory again, unless somebody came
    }, cellKey);
  }
  /** Finding 1555: the page had counted it, and the report came with its next session: nothing is owed. */
  forgiveCountedKill(cellKey: string, refKey: string): void {
    const s = this.privateSpawns.get(refKey);
    if (s?.uncounted !== true) return;
    delete s.owed;
    delete s.uncounted;
    this.countedRow(cellKey, refKey, (owner) => { delete owner.owed; delete owner.uncounted; });
  }
  /** Finding 1555: THE SERVER STOPPED BETWEEN A HUNTER'S DEATH AND ITS COUNT. Who watches the page is only in memory, so the row keeps what
   *  the count comes to once this death is in it. Read from a row, it is from before a restart: judged by the character's record before
   *  anything new is counted. One short: owed, and a late report may still take that back. Never both: the hunt ends at a count of zero only. */
  noteReading(cellKey: string, refKey: string, until: { g: string; n: number } | undefined): void {
    const doc = this.cells.getCached(cellKey), owner = doc?.placed[refKey]?.owner;
    if (doc && (!owner || (until === undefined && owner.reading === undefined))) return;
    this.countedRow(cellKey, refKey, (row) => { if (until) row.reading = until; else delete row.reading; });
  }
  /** What a global stands at in this character's record; undefined: not loaded. */
  countOf?: (charId: string, global: string) => number | undefined;
  private judgeReading(key: string, s: { cellKey: string; charId: string; by?: string; reading?: { g: string; n: number } }): void {
    const now = s.reading && this.countOf?.(s.by ?? s.charId, s.reading.g), doc = this.cells.getCached(s.cellKey);
    if (!s.reading || now === undefined || (doc && !doc.placed[key]?.owner)) return;
    const short = now < s.reading.n;
    delete s.reading;
    if (short) this.oweCountedKill(s.cellKey, key, true); else this.noteReading(s.cellKey, key, undefined);
  }
  /** Finding 1555: what this character is owed because their page left first. Read from the rows, so also after a restart. */
  uncountedOf(charId: string): { cell: string; ref: string; rec: string }[] {
    for (const [key, s] of this.privateSpawns) if (s.reading && (s.by ?? s.charId) === charId) this.judgeReading(key, s);
    return [...this.privateSpawns].filter(([, s]) => s.uncounted === true && (s.by ?? s.charId) === charId).map(([ref, s]) => ({ cell: s.cellKey, ref, rec: s.recordId }));
  }
  stoodAgain?: (refKey: string) => void;
  /** Findings 1554 and 1555: a page that is back first sends what its last session could not: at most 600 events, 30 at once, then
   *  20 a second (outbox.lua). Until then a count may still be on its way. */
  static UNSENT_MS = 40_000;
  static allSent(p: Player): boolean { return Date.now() - (p.replayFrom ?? p.joinedWorldAt ?? 0) >= WorldState.UNSENT_MS; }
  /** Finding 890, every sim-peer pass: the owed one stands again where it was placed, for its character
   *  alone to count, once they are in sight of the place. */
  private standAgain(): void {
    for (const [key, s] of this.privateSpawns) {
      if (s.reading && this.roster.activeForChar(s.by ?? s.charId)?.inWorld === true) this.judgeReading(key, s); // finding 1555
      if (s.owed !== true) continue;
      const p = this.roster.activeForChar(s.by ?? s.charId);
      if (p?.inWorld !== true || !cellsVisible(p.cellKey, s.cellKey)) continue;
      if (s.uncounted && !WorldState.allSent(p)) continue;
      this.enqueue(async () => {
        const doc = await this.cells.get(s.cellKey), row = doc.placed[key];
        if (this.privateSpawns.get(key) !== s || s.owed !== true) return;
        this.privateSpawns.delete(key);
        this.stoodAgain?.(key);
        if (!row) return;
        delete doc.placed[key];
        delete doc.moved[key];
        delete doc.actorDeaths?.[key];
        delete doc.containers[key];
        this.cells.markDirty(s.cellKey);
        this.relayActorDelete(s.cellKey, row.netId);
        this.notePrivateAsk(p, s.cellKey, s.recordId, 1, row); // the next pass asks the holder (finding 889)
        log('info', 'world.counted_spawn_again', { cellKey: s.cellKey, recordId: s.recordId, by: p.name });
      }, s.cellKey);
    }
  }
  /** Finding 889, every sim-peer pass: AN ACTOR A SCRIPT PLACED WHILE NOBODY SIMULATED THE CELL. The script asks
   *  once. An ask made in an outage, or one its peer had not named when it died, was forgotten: a hunter
   *  `huntercount` already held never stood, and BM_Ceremony2 waits for zero. The next holder is asked for it. */
  private replayPrivateAsks(): void {
    const now = Date.now();
    for (const [k, all] of [...this.privateAsks]) {
      const cut = k.lastIndexOf('|'), cellKey = k.slice(0, cut), recordId = k.slice(cut + 1);
      const holder = this.authority.holderOf(cellKey), to = holder === undefined ? undefined : this.roster.get(holder);
      const list = all.filter((a) => now - a.at < (a.to === undefined ? WorldState.PRIVATE_SPAWN_TTL_MS : 60_000));
      for (const a of list) {
        if (a.to !== undefined && this.roster.get(a.to) === undefined) delete a.to; // it died with the ask
        if (a.to !== undefined || to?.system !== true) continue;
        a.to = to.id;
        a.at = now;
        to.peer.sendEvent('QuestSpawn', { recordId, cellKey, x: a.x, y: a.y, z: a.z, count: a.left, forId: a.id, private: true, phase: WorldState.tagOf(a) });
        log('info', 'world.actor_spawn_after_outage', { recordId, cellKey, to: to.name, count: a.left });
      }
      if (list.length > 0) this.privateAsks.set(k, list); else this.privateAsks.delete(k);
    }
  }
  private takePrivateAsk(forId: number | undefined, cellKey: string, recordId: string): { id: number; charId: string; tag?: string; by?: string; also?: string[]; ask?: number; k?: string; last?: boolean } | undefined {
    if (forId === undefined) return undefined;
    const rec = recordId.toLowerCase(), mine = (key: string): PrivateAsk | undefined => this.privateAsks.get(key)?.find((x) => x.id === forId && Date.now() - x.at < 60_000);
    let k = `${cellKey}|${rec}`, a = mine(k);
    // Finding 2941: whoever interrupts a rest comes up to 220 units from the sleeper, a cell's border may lie between, and the
    // simulator names them where they stand. Not found, they were everybody's, and no avatar met them.
    if (!a) for (const key of this.privateAsks.keys()) {
      const cut = key.lastIndexOf('|');
      if (key.slice(cut + 1) === rec && cellsVisible(key.slice(0, cut), cellKey) && (a = mine(key))) { k = key; break; }
    }
    const list = this.privateAsks.get(k);
    if (!a || !list) {
      metrics.privateSpawns.inc({ result: 'unasked' });
      return undefined; // a claim nobody asked for: named as an ordinary shared actor
    }
    if (--a.left <= 0) list.splice(list.indexOf(a), 1);
    if (list.length === 0) this.privateAsks.delete(k);
    return { id: a.id, charId: a.charId, ...(a.tag !== undefined ? { tag: a.tag } : {}), ...(a.by !== a.charId ? { by: a.by } : {}), ...(a.also ? { also: [...a.also] } : {}), ...(a.ask !== undefined ? { ask: a.ask } : {}), ...(a.k !== undefined ? { k: a.k } : {}), last: a.left <= 0 };
  }
  /** OT3-278: private spawns whose owner left the world or that outlived the TTL are removed
   *  (the peer's object with them: the ObjectDelete reaches the holder). `gone`: a character
   *  that just left; called on the sim-peer pass with none. */
  sweepPrivateSpawns(gone?: string): number {
    const n = this.sweepPrivateSpawnsOnly(gone);
    if (gone === undefined) { this.replayPrivateAsks(); this.askOnceMore(); this.standAgain(); this.restoreOwedSpawns(); this.sweepDueResets(); } // findings 481, 483
    this.reconcileOwnTags(); // finding 120: also follows party and cell changes, within a pass
    return n;
  }
  private sweepPrivateSpawnsOnly(gone?: string): number {
    if (this.privateSpawns.size === 0) return 0;
    const now = Date.now();
    const online = new Set(this.roster.inWorld().filter((p) => p.system !== true).map((p) => p.charId));
    let n = 0;
    for (const [key, s] of [...this.privateSpawns]) {
      const counted = s.recordId !== undefined && this.countsForCharacter?.(s.recordId) === true
        && (s.owed === true || s.reading !== undefined || this.spawnUncounted?.(key) === true || this.cells.getCached(s.cellKey)?.actorDeaths?.[key] === undefined);
      if (s.pet && this.cells.getCached(s.cellKey)?.placed[key] === undefined && this.cells.getCached(s.cellKey)) { this.privateSpawns.delete(key); continue; } // its body is gone
      const why = privateSpawnSweep(s, gone, online, now, WorldState.PRIVATE_SPAWN_TTL_MS, this.followedBy.get(key)?.charId, counted, () => {
        const there = [s.by ?? s.charId, ...(s.also ?? [])].some((c) => this.characterExists?.(c) !== false);
        if (there) s.at = now; // in memory: not asked again on every pass
        return there;
      });
      if (!why) continue;
      if (why === 'owner_left' && this.petOwner(key) === undefined && this.inheritSpawn(key, s)) continue; // finding 2170
      // Finding 481: a target they still have to kill is not taken away under their eyes.
      if (why === 'timeout' && this.roster.inWorld().some((p) => p.system !== true && cellsVisible(p.cellKey, s.cellKey)
        && this.spawnShown(p, s.cellKey, key) === true && this.spawnOwed(p.charId, s.recordId))) continue;
      this.privateSpawns.delete(key);
      n++;
      metrics.privateSpawns.inc({ result: why });
      this.enqueue(async () => this.takePrivateSpawn(await this.cells.get(s.cellKey), s.cellKey, key, why), s.cellKey);
    }
    return n;
  }
  /** Finding 2170: ONE BODY FOR TWO WHO ASKED. Friends' scripts asked for the same person in the same moment and one body served both
   *  (OT3-109, finding 2119). It was the first one's: when they left the game it was taken from the other, whose script never asks again. It
   *  is the other's from then on, under the tag it has on the simulator; whoever left finds it there if they are back in time. */
  private passOn(s: { charId: string; by?: string; also?: string[] }): Player | undefined {
    const heir = s.also?.map((c) => this.roster.activeForChar(c)).find((p) => p?.inWorld === true);
    if (!heir) return undefined;
    s.also = [...s.also!.filter((c) => c !== heir.charId), s.by ?? s.charId];
    s.by = heir.charId;
    return heir;
  }
  private inheritSpawn(key: string, s: { cellKey: string; charId: string; ownerId: number; recordId: string; by?: string; also?: string[] }): boolean {
    const heir = this.passOn(s);
    if (!heir) return false;
    s.ownerId = heir.id;
    const row = this.cells.getCached(s.cellKey)?.placed[key]?.owner;
    if (row) { row.by = heir.charId; row.also = [...s.also!]; this.cells.markDirty(s.cellKey); }
    if (!this.petsShown.get(heir.id)?.delete(key) && cellsVisible(heir.cellKey, s.cellKey)) this.showSpawn(heir, s.cellKey, key); // on their screen it was the other's until now
    log('info', 'world.private_spawn_inherited', { cellKey: s.cellKey, key, recordId: s.recordId, by: heir.name });
    return true;
  }
  private takePrivateSpawn(doc: CellDoc, cellKey: string, key: string, why: string): void {
    this.privateSpawns.delete(key);
    const p = doc.placed[key];
    this.forgetNet(doc, key);
    if (!p) return;
    delete doc.placed[key];
    delete doc.moved[key];
    this.cells.markDirty(cellKey);
    this.relayActorDelete(cellKey, p.netId);
    log('info', 'world.private_spawn_removed', { cellKey, netId: p.netId, recordId: p.recordId, why });
  }
  private positionClaimsBy = new Map<number, number[]>(); // #363: playerId -> recent lock-less claims
  private travelClaimsBy = new Map<number, number[]>(); // scripted travel legs, same shape
  private crimeClaimsBy = new Map<number, number[]>(); // finding 1757: witnesses of a crime, same shape
  /** OT3-278 (wire F2): a human's position claim needs a cause the server saw. 'enforce' drops a
   *  claim without one; 'observe' counts and logs it and lets it through; 'off' = the old rule. */
  positionClaimCheck: 'enforce' | 'observe' | 'off' = 'enforce';
  /** Scripts the content's tables say teleport a ref (ContentTable.moveScripts); undefined = no table. */
  moveScripts?: () => ReadonlySet<string> | undefined;
  // playerId|refKey -> the last `move` ScriptEffect that player reported on that ref.
  private moveEffects = new Map<string, { at: number; script?: string }>();
  // playerId|refKey -> a position claim waiting for its ScriptEffect (the engine notes the
  // 'position' relay before the 'move' effect of the same op, so the claim usually comes first).
  private pendingPositions = new Map<string, { timer: NodeJS.Timeout; decide: () => void }>();

  /** #363: lock-less ActorAI claims (position, crime) share one MAX_POSITION_CLAIMS_PER_MIN
   *  bucket per player -- a script fires once, a loop does not. */
  private claimWithinRate(player: Player, name: string, cellKey: string, note: string,
    max = MAX_POSITION_CLAIMS_PER_MIN, by = this.positionClaimsBy, mark = true): boolean {
    const nowMs = Date.now();
    const recent = (by.get(player.id) ?? []).filter((t) => nowMs - t < 60_000);
    if (recent.length >= max) {
      log('warn', 'actor.dropped', { from: player.name, name, cellKey, why: note.replace('_', ' ') + ' rate' });
      if (mark) this.moderationNote?.(player.accountKey, note);
      return false;
    }
    recent.push(nowMs);
    by.set(player.id, recent);
    return true;
  }
  /** OT3-278 (wire F2): WHAT AN HONEST POSITION CLAIM LOOKS LIKE. A script (or a dialogue result)
   *  that PositionCells an NPC on a client moves its AI-off puppet; the engine notes the move
   *  twice -- the 'position' relay (this claim) and a `move` ScriptEffect naming the script that
   *  ran (transformationextensions.cpp noteScriptMove / noteMoveEffect). So a claim is admitted
   *  only with a cause the server saw from the same player for the same NPC: the conversation
   *  with it open, or that player's `move` effect on it in the last few seconds. A move into
   *  another cell, or further than two exterior cells, needs more: the effect's script must be one
   *  the tables list as teleporting a ref (or the dialogue with that very NPC). */
  private admitPosition(player: Player, cellKey: string, refKey: string, cell: string, x: number, y: number, forward: () => void): void {
    if (this.positionClaimCheck === 'off') { forward(); return; }
    const key = `${player.id}|${refKey}`;
    const decide = (final: boolean): boolean => {
      const why = this.positionCause(player, cellKey, refKey, cell, x, y);
      if (why === 'wait' && !final) return false;
      if (why === 'ok') { forward(); return true; }
      const result = this.positionClaimCheck === 'observe' ? 'observed' : 'refused';
      metrics.wireChecks.inc({ check: 'position', result });
      log('warn', 'actor.position_claim_uncaused', { from: player.name, cellKey, key: refKey, cell, why: why === 'wait' ? 'no cause' : why, result });
      if (result === 'observed') forward();
      return true;
    };
    if (decide(false)) return;
    const prev = this.pendingPositions.get(key);
    if (prev) clearTimeout(prev.timer); // a newer claim on the same NPC supersedes it
    const timer = guardedTimeout('position_claim', () => { this.pendingPositions.delete(key); decide(true); }, WorldState.POSITION_CAUSE_WAIT_MS);
    timer.unref?.();
    this.pendingPositions.set(key, { timer, decide: () => { clearTimeout(timer); this.pendingPositions.delete(key); decide(true); } });
  }
  static POSITION_CAUSE_WAIT_MS = 2_000;
  private static readonly MOVE_EFFECT_TTL_MS = 10_000;

  private positionCause(player: Player, cellKey: string, refKey: string, cell: string, x: number, y: number): 'ok' | 'wait' | string {
    const talking = this.talkingTo?.(refKey, player.id) === true;
    const eff = this.moveEffects.get(`${player.id}|${refKey}`);
    const effect = eff && Date.now() - eff.at <= WorldState.MOVE_EFFECT_TTL_MS ? eff : undefined;
    if (!talking && !effect) return 'wait';
    const interior = parseExterior(cellKey) === null;
    const crossCell = cell !== '' && cell.toLowerCase() !== cellKey.toLowerCase();
    const home = parseExterior(cellKey) ?? { x: 0, y: 0 };
    const far = !interior && cell === ''
      && (Math.abs(Math.floor(x / 8192) - home.x) > 2 || Math.abs(Math.floor(y / 8192) - home.y) > 2);
    const leavesInterior = interior && cell === ''; // an interior NPC put out into an exterior
    if (!crossCell && !far && !leavesInterior) return 'ok';
    const script = effect?.script?.toLowerCase();
    if (script?.startsWith('@dialogue:')) return talking ? 'ok' : 'dialogue move of an NPC not in this conversation';
    if (script) {
      const listed = this.moveScripts?.();
      if (listed === undefined || listed.has(script)) return 'ok'; // no table: the script effect is the cause
      return `script ${script} does not teleport refs`;
    }
    return talking ? 'ok' : 'cross-cell move without a script';
  }

  private replayFollows(holderId: number, cellKey: string): void {
    const holder = this.roster.get(holderId);
    if (!holder) return;
    for (const f of this.followedBy.values()) {
      if (f.cellKey !== cellKey || f.follow < 0) continue; // < 0: hydrated, character not back yet (rebindFollows)
      holder.peer.sendEvent('ActorAI', { ...objRefToJs(f.ref), cellKey, epoch: 0, follow: f.follow, ...(f.escort ? { escort: f.escort } : {}) });
    }
  }
  // Findings 615, 863: A CELL THAT GETS ANOTHER ENGINE BRINGS ITS FIGHTS. The new holder (a peer that took
  // the patch over, or the only one, started again) has the snapshot, but who was fighting or chasing
  // whom lived in the old engine: an NPC a player had provoked stood down in the middle of the fight, and
  // hitting it back was a fresh assault. An engine that reported the fight itself still has it (the cell
  // only slept), and a player who is not near is not attacked for something long past.
  private replayFights(holderId: number, cellKey: string, epoch: number, snapshot: ActorSnapshot): void {
    const holder = this.roster.get(holderId);
    const actors = (snapshot as { actors?: unknown } | null | undefined)?.actors;
    if (holder?.system !== true || !Array.isArray(actors)) return;
    for (const a of actors as JsLike[]) {
      const key = snapshotEntryKey(a);
      if (key === undefined || this.fightToldBy.get(key) === holderId) continue;
      const claim = this.fightClaim(key, cellKey), ref = claim && parseRefKey(key);
      if (ref) holder.peer.sendEvent('ActorAI', { ...objRefToJs(ref), cellKey, epoch, ...claim });
    }
  }
  /** Whom an actor is fighting, or on its way to arrest, as an order for another engine. `again`: one that has
   *  noticed the player by itself keeps the one fight it has. `crime`: they owe a fine, so paying it
   *  ends this too (the crime's own mark stayed in the old engine). */
  private fightClaim(key: string, nearCell?: string): Record<string, JsLike> | undefined {
    const foe = this.combatOf.get(key), who = foe ?? this.chaseOf.get(key);
    const p = who === undefined ? undefined : this.roster.get(who);
    if (!p?.inWorld || (nearCell !== undefined && !cellsVisible(p.cellKey, nearCell))) return undefined;
    const owes = (p.bounty ?? 0) > 0;
    if (foe === undefined) return owes ? { combat: who!, pursue: true, crime: true, again: true } : undefined;
    return { combat: foe, again: true, ...(owes ? { crime: true } : {}) };
  }
  /** Finding 2004: this player's fine is paid. A simulator that is up ends the fights over it itself and reports that. A fight whose
   *  simulator is gone waits here for the next one, which would be told to go on with it and that no fine is about it: over, as it
   *  would be had they paid after it was told. Not a fight with them that a quest's script ordered (`quest`, finding 1378; `foe`: one with somebody else). */
  finePaid(player: Player, quest?: Record<string, { foe?: string }>): void {
    for (const [key, foe] of [...this.combatOf]) {
      const by = this.fightToldBy.get(key);
      if (foe !== player.id || (by !== undefined && this.roster.get(by) !== undefined) || (quest?.[key] && quest[key].foe === undefined)) continue;
      this.combatOf.delete(key);
      log('info', 'actor.fight_paid_off', { player: player.name, key });
    }
  }
  // THE COMPANION SURVIVES THE WORLD'S RESTART. replayFollows only ever helped a restarted
  // PEER; a restarted world process had an empty map and every companion stood where it was
  // left. The claims live in the doc of the cell the companion stands in (storeFollow, written
  // with every set/clear/move/death) and come back when that cell is first granted again.
  // The doc names the character; the session is whoever is in as that character right now,
  // or -1 until rebindFollows sees them.
  private async storeFollow(cellKey: string, key: string, f?: { charId: string; escort?: EscortOrder }): Promise<void> {
    const doc = await this.cells.get(cellKey);
    const follows = (doc.follows ??= {});
    const { escortTo, followTo } = storedEnd(f?.escort);
    if (f) follows[key] = { charId: f.charId, ...(escortTo ? { escort: escortTo } : {}), ...(followTo ? { followTo } : {}) };
    else delete follows[key];
    this.cells.markDirty(cellKey);
  }
  private hydrateFollows(cellKey: string, doc: CellDoc): void {
    for (const [key, f] of Object.entries(doc.follows ?? {})) {
      const ref = parseRefKey(key);
      if (!ref || this.followedBy.has(key)) continue;
      const o = this.roster.activeForChar(f.charId);
      const owner = o?.inWorld ? o : undefined, escort = readEnd(f);
      this.followedBy.set(key, { ref, cellKey, follow: owner?.id ?? -1, charId: f.charId, at: Date.now(), ...(escort ? { escort } : {}) });
    }
  }
  // THE COMPANION SURVIVES THE PLAYER'S RELOG. A claim names a SESSION id; the peer drops the
  // follow when that session leaves (a reload, a dropped connection), and the same character
  // came back under a new id with nobody told. Called on every cell change: the claims that
  // named this character now name this session, and the holder of each companion's cell is
  // told again. Idempotent -- a claim already on this id is skipped.
  rebindFollows(player: Player): void {
    if (player.system) return;
    this.enqueue(() => this.expireFollows());
    for (const [key, f] of this.followedBy) {
      if (f.charId !== player.charId || (this.followStale(f) && this.privateSpawnAsker(key) !== f.charId)) continue; // a pet waits as long as it takes (270)
      f.at = Date.now();
      if (f.follow === player.id) continue;
      f.follow = player.id;
      const holder = this.authority.holderOf(f.cellKey);
      const holderPlayer = holder === undefined ? undefined : this.roster.get(holder);
      holderPlayer?.peer.sendEvent('ActorAI', { ...objRefToJs(f.ref), cellKey: f.cellKey, epoch: 0, follow: f.follow, ...(f.escort ? { escort: f.escort } : {}) });
      log('info', 'actor.follow_rebound', { to: player.name, cellKey: f.cellKey, key: f.ref.key });
    }
  }
  /** Finding 708 (phase/walktold.ts): the shared followers of this session's player. */
  *followersOf(playerId: number): Generator<{ refKey: string; cellKey: string; escort?: EscortOrder }> {
    for (const [refKey, f] of this.followedBy) if (f.follow === playerId) yield { refKey, cellKey: f.cellKey, ...(f.escort ? { escort: f.escort } : {}) };
  }
  // The four non-holder claims below accept a content ref OR the net id of a runtime actor
  // the holder named: a quest NPC placed by a script is a net actor, and it can be talked
  // to, recruited, taunted and sent walking like any other.
  /** Finding 745: where the escorts' copies in this batch stand (escort.ts, WHERE IT STANDS); finding 1491: and the walkers'. */
  private noteEscortPoses(cellKey: string, tagKeys: readonly string[], payload: Buffer): void {
    for (const v of this.variants.inCell(cellKey)) {
      const rests = v.follow === undefined && v.walks !== true; // finding 2461
      if ((rests && v.kind !== 'rest') || v.state !== 'live' || !tagKeys.includes(v.phase)) continue;
      const m = /^c:(\d+):(\d+)$/.exec(v.refKey)!;
      for (let i = 0, off = 5, n = payload.readUInt8(4); i < n; i++, off += 28) {
        if (payload.readUInt32LE(off) !== Number(m[1]) || payload.readInt32LE(off + 4) !== Number(m[2])) continue;
        const { x, y, z, yaw } = unpackMove(payload.subarray(off + 8, off + 28));
        if ([x, y, z].every((c) => Number.isFinite(c) && Math.abs(c) <= MAX_ABS_COORD)) v[rests ? 'restAt' : 'seenAt'] = { x, y, z, rotZ: unquantYaw(yaw) };
        break;
      }
    }
  }
  /** OT3-1063 (finding 083): a follow claim about a VARIANT the claimant sees (variantRouteFor set
   *  `vphase`). A dialogue result runs on the talker's client, on the copy's puppet, and only the
   *  claim (companion.lua -> ActorAI) tells the server. The copy is their escort's (escort.ts):
   *  "follow me" starts or re-orders it there (escort.start: a running escort answers `already`, a
   *  copy at rest in another cell walks on from there), "wait here" ends it where it stands
   *  (orderOnEscorted). Never the shared one-owner claim: the original stays at its post. */
  private variantFollowClaim(player: Player, cellKey: string, ref: ObjRef, follow: number | undefined, body: LTable): void {
    if (follow === undefined) {
      // OT3-1614 (finding 143): A DISMISSAL WHILE THE COPY FIGHTS SOMEONE ELSE IS AN ECHO. AiCombat
      // stacks on top of the Escort (aisequence.cpp), and a client or peer that read the ACTIVE
      // package (finding 142, any engine baked before the fix) reported "follows nobody": the
      // puppets dropped the Escort and the escorting client sent this end, which turned the escort
      // into an at-rest copy in the middle of the road. Nobody can talk to an NPC in a fight, and an
      // escort cannot complete under AiCombat, so the only real end mid-fight is turning on the
      // leader itself (its foe is this player).
      const vphase = str(body.get(VARIANT_FIELD), 64);
      const v = vphase !== undefined ? this.variants.get(cellKey, ref.key, vphase) : undefined;
      if (v?.fighting === true && v.foe !== player.id) {
        log('info', 'actor.variant_follow_end_in_fight', { from: player.name, cellKey, key: ref.key });
        return;
      }
      const talking = this.talkingTo?.(ref.key, player.id) === true || this.talkedBeforeDrop?.(ref.key, player, 'follow') === true;
      const ended = this.onEscortOrderEnd?.(player, ref.key, talking) === true;
      log('info', 'actor.variant_follow_end', { from: player.name, cellKey, key: ref.key, ended });
      return;
    }
    const escort = claimedEscort(body);
    // Finding 1431: handed over by another speaker's line; finding 1442: or agreed as the line died (single use, so asked last);
    // finding 1463: or it is theirs already and its script sends it on to the next halt, minutes after the talk.
    if (!this.talkingTo?.(ref.key, player.id) && !this.handedOver?.(player, this.refHome(player, cellKey, ref.key) ?? cellKey, ref.key)
      && !(escort && this.escortSentOn?.(player, ref.key, escort)) && !this.agreedAsLineDied(player, cellKey, ref)) {
      // The copy's own report again (a door crossed, a reload): its escort already stands.
      log('debug', 'actor.dropped', { from: player.name, name: 'ActorAI', cellKey, why: 'variant follow claim without the conversation', key: ref.key });
      return;
    }
    const forked = this.onEscortOrder?.(player, this.refHome(player, cellKey, ref.key) ?? cellKey, cellKey, ref.key, escort) ?? 'not_relevant';
    log('info', 'actor.follow_claim', { from: player.name, cellKey, key: ref.key, follow, escort: escort !== undefined, by: 'variant', fork: forked });
    if (forked !== 'forked' && forked !== 'already') { // their client takes its puppet's package back off
      player.peer.sendEvent('ScriptOrderRefused', { ...objRefToJs(ref), cellKey, kind: 'ai', why: forked === 'capped' ? 'escort_capped' : 'follower_owned' });
    }
  }

  /** Finding 1442: is this the "I come along" of the talk the last session was cut in (single use)? The player has run on since
   *  and the engine starts a Follow only near its leader and in sight: the holder is told, ahead of the order itself, that
   *  this one starts from where they are (actors.lua startsNow). Whoever was alone there comes back to a cell nobody holds yet
   *  (their line's end had emptied it): kept for as long as the holder itself would keep it, and said to who gets the cell. */
  private agreedAsLineDied(player: Player, cellKey: string, ref: ObjRef): boolean {
    if (this.talkedBeforeDrop?.(ref.key, player, 'follow') !== true) return false;
    this.lateYes.set(ref.key, { ref, cellKey, follow: player.id, until: Date.now() + LATE_YES_MS });
    this.replayLate(this.authority.holderOf(cellKey), cellKey, ref.key);
    return true;
  }
  private readonly lateYes = new Map<string, { ref: ObjRef; cellKey: string; follow: number; until: number }>();
  private replayLate(holderId: number | undefined, cellKey: string, only?: string): void {
    const holder = holderId === undefined ? undefined : this.roster.get(holderId);
    for (const [key, y] of this.lateYes) {
      if (y.until < Date.now() || this.roster.get(y.follow) === undefined) { this.lateYes.delete(key); continue; }
      if (y.cellKey === cellKey && (only === undefined || only === key)) holder?.peer.sendEvent('ActorAI', { ...objRefToJs(y.ref), cellKey, epoch: 0, late: y.follow });
    }
  }

  /** Finding 1446: A FOLLOW CLAIM FROM A CLOSED PAGE'S STORED TAIL (outbox.lua) names the NPC by its refKey: an engine handle does
   *  not outlive a page. Only first thing in a session, and only an object of the game files; the rest is the claim's
   *  own rules (the talk the last session was cut in, the cell). True = it names its NPC now as any claim does. */
  private storedFollow(player: Player, body: LTable): boolean {
    const ref = parseRefKey(str(body.get('key'), 64) ?? '');
    body.delete('key');
    if (ref?.kind !== 'ref' || body.get('mine') !== true || player.system === true) return false;
    const from = player.replayFrom ?? player.joinedWorldAt;
    if (from === undefined || Date.now() - from > STORED_FOLLOW_MS) return false;
    for (const [k, v] of jsToL(objRefToJs(ref)) as LTable) body.set(k, v);
    body.set('stored', true); // the page that says it has no package on its copy: it is told like the others
    return true;
  }

  /** Finding 2543: WHAT A SCRIPT DID ON A PAGE THAT IS GONE (outbox.lua), said first thing by the next one: it showed, hid, locked, moved or
   *  killed somebody, or ordered them to do something. Only an object of the game files, only right behind a join. The page's tail comes back only if the
   *  server has heard nothing newer from this character, and what friends did for them meanwhile lands after it (finding 1560), so for
   *  the character's own story it is in its right place however late it is. The shared world has gone on without them: nothing of it is changed by
   *  such a report. An order takes the way of every order, with all its rules. True = it goes on like the live one. */
  private storedAct(player: Player, name: string, body: LTable): boolean {
    const ref = parseRefKey(str(body.get('key'), 64) ?? ''), cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    body.delete('key');
    if (ref?.kind !== 'ref' || !cellKey || player.inChargen === true || player.bot === true) { this.invalid(player, name); return false; }
    const from = player.replayFrom ?? player.joinedWorldAt, args = body.get('args');
    const order = name === 'ScriptEffect' && args instanceof Map && args.get('order') === true;
    const why = from === undefined || Date.now() - from > STORED_FOLLOW_MS ? 'long after the join'
      : !order && this.phaseCapture?.relevant(this.refHome(player, cellKey, ref.key) ?? cellKey, ref.key) !== true ? 'not of their own story' : undefined;
    log('info', why ? 'world.stored_act_dropped' : 'world.stored_act', { from: player.name, name, kind: str(body.get('kind'), 16) ?? null, cellKey, key: ref.key, script: str(body.get('script'), 80) ?? null, ...(why ? { why } : {}) });
    if (why) return false;
    for (const [k, v] of jsToL(objRefToJs(ref)) as LTable) body.set(k, v);
    body.set('stored', true);
    return true;
  }
  /** Finding 2543: and an actor a script placed beside the player (PlaceAtPC, asked for once): the page stands nowhere yet, and a script places in
   *  sight of its player only. True = it waits for the page's first cell (ordersArrived) and is judged there like any other. */
  private readonly spawnsLater = new WeakMap<Player, LTable[]>();
  private storedSpawn(player: Player, body: LTable): boolean {
    body.delete('stored');
    if (body.get('actor') !== true || player.cellKey !== undefined || player.inChargen === true) return false;
    const later = this.spawnsLater.get(player) ?? [];
    if (later.length < WorldState.MAX_ACTOR_SPAWNS_PER_MIN) later.push(body);
    this.spawnsLater.set(player, later);
    return true;
  }

  private async followClaim(player: Player, body: LTable): Promise<void> {
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    const ref = parseObjRef(body);
    // Finding 1442: `mine` = whoever says it. A claim the outbox says again names the id of the session that died.
    if (body.get('mine') === true && body.has('follow')) body.set('follow', player.id);
    const rawFollow = body.get('follow');
    const follow = rawFollow === undefined ? undefined : finite(rawFollow);
    if (!cellKey || !ref || (rawFollow !== undefined && follow !== player.id)) {
      this.invalid(player, 'ActorAI');
      return;
    }
    if (player.system || !cellsVisible(player.cellKey, cellKey)) {
      log('warn', 'actor.dropped', { from: player.name, name: 'ActorAI', cellKey, why: 'follow claim from afar' });
      return;
    }
    // THE CHARGEN ESCORT IS LOCAL. The prison ship's guard follows each new character on
    // that character's own engine; nobody holds a chargen cell, so there is no one to relay
    // to, and a stored claim there would outlive the opening. Not a forged claim either: it
    // was a moderation note on every new character (prod, 16 in 72 h, all c:397568:1).
    // Only DURING creation: the census office is an ordinary room afterwards, and a finished
    // character's claim there must not vanish (a dismissal swallowed left the companion following).
    // OT3-278: and in ANY cell while in creation -- the Seyda Neen exterior is peer-held now,
    // and a chargen escort claim relayed to the peer would walk the shared guard for everyone.
    if (player.inChargen === true) return;
    await this.expireFollows();
    if (body.has(VARIANT_FIELD)) { this.variantFollowClaim(player, cellKey, ref, follow, body); return; }
    // #363: RECRUITING IS A CONVERSATION, like travel: the player who holds (or just held,
    // 5 s) this NPC's dialogue lock may say it follows them. A claim already theirs may be
    // updated or dismissed without one (a scripted escort ends by script, not by talking).
    // Finding 271: A PET'S OWN FOLLOW IS ITS OWNER'S CLAIM. Rerlas Mon's pets (MS_BadPets) carry a
    // built-in AI Follow of the player and are placed by the buyer's PlaceAtPC as a private spawn
    // (OT3-278). The conversation was with Rerlas Mon, never the new pet, so the buyer's client
    // reporting its puppet's record follow was refused here (and noted for moderation), no claim
    // ever named the buyer, and finding 270's exemption never fired.
    const ownPet = ownPrivateSpawnClaim(this.privateSpawns.get(ref.key), player.charId);
    // Finding 1756: BUT NOT AFTER "STAY". A page that builds its copy anew (a reload, another computer, a walk away and back) reads
    // the follow off its record again, and the pet walked after its owner. Once told to stay, only a talk with it takes it along. The
    // page takes the follow off its copy (scriptorders.lua), so that a later "Come" is a change it reports. A talk the last session was
    // cut in vouches for a "Come" (finding 1442), but not when "Stay" was said in it: a page reloaded right after the word.
    const stays = follow !== undefined && ownPet && !this.talkingTo?.(ref.key, player.id) && !this.followedBy.has(ref.key)
      ? (await this.cells.get(cellKey)).placed[ref.key]?.owner?.stays : undefined;
    if (stays !== undefined && (Date.now() - stays < STAY_TALK_MS || !this.agreedAsLineDied(player, cellKey, ref))) {
      log('debug', 'actor.dropped', { from: player.name, name: 'ActorAI', cellKey, why: 'the pet was told to stay', key: ref.key });
      player.peer.sendEvent('ScriptOrderRefused', { ...objRefToJs(ref), cellKey, kind: 'ai', why: 'follower_owned' });
      return;
    }
    // Finding 1431: or somebody else's line gave it to them (Relam Arinith hands over Rabinna: core/handovers.ts).
    if (follow !== undefined && !ownPet && !this.talkingTo?.(ref.key, player.id) && this.followedBy.get(ref.key)?.follow !== player.id
      && !this.handedOver?.(player, this.refHome(player, cellKey, ref.key) ?? cellKey, ref.key)
      && !this.agreedAsLineDied(player, cellKey, ref)) { // finding 1442: or agreed as the line died
      // Finding 1757: a friend who sees somebody's pet has it from the same record: on their page it follows them. No forged claim.
      // (Who does not see it is turned away before this: phaseRefused.)
      if (this.privateSpawns.has(ref.key)) {
        log('debug', 'actor.dropped', { from: player.name, name: 'ActorAI', cellKey, why: 'somebody else\'s private spawn', key: ref.key });
        player.peer.sendEvent('ScriptOrderRefused', { ...objRefToJs(ref), cellKey, kind: 'ai', why: 'follower_owned' });
        return;
      }
      // Finding 1759: the one placed actor whose own record escorts the player: every page that sees it reads that and says so. Its
      // script's order (swimmerscript) is what starts the swim; this is refused as before, but it is no forged claim.
      if (body.has('escort') && this.contentRefId?.(this.refHome(player, cellKey, ref.key) ?? cellKey, ref.key) === RECORD_ESCORTS_PLAYER) {
        log('debug', 'actor.dropped', { from: player.name, name: 'ActorAI', cellKey, why: 'the escort of its own record', key: ref.key });
        return;
      }
      // Named so a red like s123 says WHICH conversation was missing: the claim's key against
      // who the server thinks is (or just was) talking to it.
      log('warn', 'actor.dropped', { from: player.name, name: 'ActorAI', cellKey, why: 'follow claim without the conversation',
        key: ref.key, follow });
      this.moderationNote?.(player.accountKey, 'follow_claim');
      return;
    }
    // An escort is a follow with a destination: four finite numbers (finding 1064: and whether they lead), or nothing.
    const escort = claimedEscort(body);
    if (body.has('escort') && !escort) {
      this.invalid(player, 'ActorAI');
      return;
    }
    if (follow === undefined) {
      if (this.followedBy.get(ref.key)?.charId !== player.charId) return; // not yours to dismiss (by character: finding 1442)
      // Before the sweep can find it without a claim. An end that no talk with it explains is not "Stay" (finding 1756).
      if (ownPet) await this.notePet(cellKey, ref.key, this.talkingTo?.(ref.key, player.id) === true || this.talkedBeforeDrop?.(ref.key, player, 'follow') === true);
      this.followedBy.delete(ref.key);
      await this.storeFollow(cellKey, ref.key);
      this.ghosts.release(player.id, 'follow', ref.key); // OT3-274
      this.tellFollowWaiters(ref.key);
    } else {
      this.walkQueue.drop(player.charId, ref.key); // finding 1400: it goes with them, nowhere else
      // OT3-119: ONE OWNER. The server arbitrates: a companion already following someone else
      // (a claim not yet expired, OT3-118) refuses the second recruiter.
      const owner = this.followedBy.get(ref.key);
      // s722 (sweep of 1d545cd5): A QUEST NPC A DIALOGUE RECRUITS FORKS FOR THE RECRUITER, as the
      // same AiFollow from a script order does (OT3-271, scriptorders.ts). Rigmor Halfhand's
      // "investigate a crime" result (AiFollow Player) claimed the SHARED original for A: he walked
      // out of his hut after A, and B, on the same case later, found him "streamed in another
      // cell" (DialogueLock dropped) and never got to talk to him. A phase-relevant NPC with no
      // owner now becomes the recruiter's escort copy; the original stays at its post for everyone
      // else. Anything escort.ts does not start (not phase-relevant, refused) keeps the shared
      // one-owner claim below. Finding 515: but not when it is only out of phase slots: in a crowd
      // the shared quest NPC then left with one player, gone for everyone else. escort.ts told them
      // and starts their own copy when a slot frees.
      if (!owner && !ownPet && this.onEscortOrder) {
        const forked = this.onEscortOrder(player, this.refHome(player, cellKey, ref.key) ?? cellKey, cellKey, ref.key, escort);
        if (forked === 'forked' || forked === 'already') {
          log('info', 'actor.follow_claim', { from: player.name, cellKey, key: ref.key, follow, escort: escort !== undefined, by: 'fork' });
          return;
        }
        if (forked === 'capped') {
          player.peer.sendEvent('ScriptOrderRefused', { ...objRefToJs(ref), cellKey, kind: 'ai', why: 'escort_capped' });
          return;
        }
      }
      if (owner && owner.charId !== player.charId) {
        // OT3-278 (F5): A SECOND CHARACTER ON THE SAME ESCORT. Their dialogue already advanced
        // their journal; refusing in silence left "she agreed to come but just stands there".
        // A phase-relevant NPC forks for them (escort.ts, the ScriptOrder path's mechanism): their
        // own copy follows them while the original keeps following its owner. Otherwise (no copy
        // can be made: not phase-relevant, or no phase slot) they are told, the claim is
        // refused (their client drops its local package), and they hear when the NPC is free.
        const forked = this.onEscortOrder?.(player, this.refHome(player, cellKey, ref.key) ?? cellKey, cellKey, ref.key, escort) ?? 'not_relevant';
        if (forked === 'forked' || forked === 'already') {
          log('info', 'actor.follow_claim', { from: player.name, cellKey, key: ref.key, follow, escort: escort !== undefined, by: 'fork', owner: owner.charId });
          return;
        }
        log('warn', 'actor.dropped', { from: player.name, name: 'ActorAI', cellKey, why: 'follower owned', key: ref.key, fork: forked });
        player.peer.sendEvent('ScriptOrderRefused', { ...objRefToJs(ref), cellKey, kind: 'ai', why: forked === 'capped' ? 'escort_capped' : 'follower_owned' });
        if (forked !== 'capped') { // escort.ts tells a capped player itself
          player.peer.sendEvent('ChatMessage', serverLine(WorldState.FOLLOWER_OWNED_TEXT));
        }
        let waiting = this.followWaiters.get(ref.key);
        if (!waiting) this.followWaiters.set(ref.key, (waiting = new Set()));
        waiting.add(player.id);
        return;
      }
      // A recruit needs a conversation; a claim needs a message. Vanilla has no cap because
      // it has no forged claims. Eight is more companions than any quest hands out at once,
      // and it stops "every guard in Balmora follows me" from being one loop on a modified client.
      let mine = 0;
      for (const f of this.followedBy.values()) if (f.follow === player.id) mine++;
      if (mine >= WorldState.MAX_FOLLOWERS && this.followedBy.get(ref.key)?.follow !== player.id) {
        log('warn', 'actor.dropped', { from: player.name, name: 'ActorAI', cellKey, why: 'follower cap' });
        return;
      }
      this.followedBy.set(ref.key, { ref, cellKey, follow, charId: player.charId, at: Date.now(), ...(escort ? { escort } : {}) });
      await this.storeFollow(cellKey, ref.key, { charId: player.charId, ...(escort ? { escort } : {}) });
      if (ownPet) { await this.notePet(cellKey, ref.key, false); this.reconcileOwnTags(); } // finding 744: it goes with them from now
      this.engageGhost(player, 'follow', cellKey, ref.key); // OT3-274
    }
    log('info', 'actor.follow_claim', { from: player.name, cellKey, key: ref.key, follow: follow ?? null, escort: escort !== undefined });
    this.relayCellExcept(cellKey, body.get('stored') === true ? -1 : player.id, 'ActorAI', { ...aiClaimBody(body, ['follow']), ...(escort ? { escort: { ...escort } } : {}) }, true); // OT3-278: not into a chargen view; OT3-577: checked fields only
  }

  /** OT3-563: the actor `refKey` turned on the character it follows or escorts (a fork of it by
   *  that character: the copy fights them in the fork's phase). Vanilla's companion stops following
   *  the leader it fights; here the ORIGINAL kept its AiFollow on the leader's avatar, so every
   *  other world showed it trailing that player (and, after the copy died, a companion its leader
   *  killed). The claim is dropped as a dismissal is: forgotten and stored, the holder (and every
   *  viewer's puppet) told with a bare ActorAI (actors.lua MP_ActorAI: no follow = Follow and
   *  Escort removed), and anyone waiting for the companion told it is free. True = dropped. */
  dropFollowOnTurn(charId: string, refKey: string): boolean {
    const f = this.followedBy.get(refKey);
    if (!f || f.charId !== charId) return false;
    this.followedBy.delete(refKey);
    this.enqueue(() => this.storeFollow(f.cellKey, refKey));
    if (f.follow >= 0) this.ghosts.release(f.follow, 'follow', refKey); // OT3-274
    this.tellFollowWaiters(refKey);
    this.relayCellExcept(f.cellKey, -1, 'ActorAI', { ...objRefToJs(f.ref), cellKey: f.cellKey, epoch: 0 }, true);
    log('info', 'actor.follow_turned', { cellKey: f.cellKey, key: refKey, charId });
    return true;
  }

  /** Finding 136: the NPC fight a script ordered actor `refKey` into (KillEffects.orderedFightOf). */
  orderedFightOf?: (refKey: string) => { target: string; by: number[] } | undefined;

  /** Finding 136 (OT3-1063, s1341 on bada13b8): AN ORDERED NPC FIGHT MOVES WITH THE FORK. B's
   *  ColonyAssassin set the shared Capiton Popillius and Cimber Valerius on Falco Galenus (an order on
   *  the originals, finding 054); B's first blow forked each into B's phase and B killed the copies,
   *  but the ORIGINALS went on fighting the shared Falco for a minute: 31 blows on him, knocked out
   *  twice (quest.onknockout_grant) in every world that holds him, A's included, by attackers A's
   *  world hides (ColonyAssassinItems' disable is A's fact), until Falco killed the original Capiton,
   *  a death nobody owned (the copy's death had forgotten the order): a shared death row. Once the
   *  fight's only orderers are this fork's attacker, the original stands down from it, and its
   *  target from the original (scriptorders.lua `standDown`). Another character's order keeps it. */
  standDownOrderedFight(p: Player, cellKey: string, refKey: string): boolean {
    const f = this.orderedFightOf?.(refKey);
    if (!f || !f.by.includes(p.id)) return false;
    if (f.by.some((id) => id !== p.id)) {
      log('info', 'actor.ordered_fight_kept', { cellKey, key: refKey, target: f.target, by: f.by, forkedBy: p.id });
      return false;
    }
    const ref = parseRefKey(refKey);
    const holderId = this.authority.holderOf(cellKey);
    const holder = holderId === undefined ? undefined : this.roster.get(holderId);
    if (!ref || !holder) return false;
    holder.peer.sendEvent('ScriptOrder', { ...objRefToJs(ref), cellKey, kind: 'combat', args: { on: false, standDown: f.target }, by: p.id, script: '@fork' });
    log('info', 'actor.ordered_fight_stood_down', { cellKey, key: refKey, target: f.target, by: p.id });
    return true;
  }

  /** OT3-291: a client-class script's AiFollow / AiEscort on `player` -- the followClaim rules
   *  without the conversation (the script is the licence; core/scriptorders.ts rate-bounds it):
   *  one owner per actor, MAX_FOLLOWERS per player, stored and replayed like a recruit. */
  async claimFollowByOrder(player: Player, ref: ObjRef, cellKey: string, escort?: EscortOrder): Promise<'ok' | 'owned' | 'cap'> {
    await this.expireFollows();
    const owner = this.followedBy.get(ref.key);
    if (owner && owner.charId !== player.charId) {
      log('warn', 'actor.dropped', { from: player.name, name: 'ScriptOrder', cellKey, why: 'follower owned', key: ref.key });
      return 'owned';
    }
    let mine = 0;
    for (const f of this.followedBy.values()) if (f.follow === player.id) mine++;
    if (mine >= WorldState.MAX_FOLLOWERS && owner?.follow !== player.id) return 'cap';
    this.followedBy.set(ref.key, { ref, cellKey, follow: player.id, charId: player.charId, at: Date.now(), ...(escort ? { escort } : {}) });
    await this.storeFollow(cellKey, ref.key, { charId: player.charId, ...(escort ? { escort } : {}) });
    this.engageGhost(player, 'follow', cellKey, ref.key); // OT3-274
    log('info', 'actor.follow_claim', { from: player.name, cellKey, key: ref.key, follow: player.id, escort: escort !== undefined, by: 'script' });
    return 'ok';
  }

  /** Finding 864: the snapshot's private copies: where each stands, its own mood, what it is under. */
  private noteCopies(cellKey: string, copies: LValue | undefined): void {
    if (!(copies instanceof Map)) return;
    for (const row of copies.values()) {
      const ref = row instanceof Map ? parseObjRef(row) : undefined;
      if (!ref || !(row instanceof Map)) continue;
      const phase = str(row.get(VARIANT_FIELD), 128);
      const [x, y, z] = [finite(row.get('x')), finite(row.get('y')), finite(row.get('z'))];
      if (!phase || x === undefined || y === undefined || z === undefined) continue;
      const ai: Record<string, number> = {};
      const mood = row.get('ai'), fx = row.get('fx'), disp = finite(row.get('disp'));
      if (mood instanceof Map) for (const k of ['fight', 'flee', 'alarm', 'hello']) {
        const n = finite(mood.get(k));
        if (n !== undefined) ai[k] = Math.max(0, Math.min(100, n));
      }
      this.variants.noteSeen(cellKey, ref.key, phase, { x, y, z, rotZ: finite(row.get('rotZ')) ?? 0 }, {
        ...(Object.keys(ai).length > 0 ? { ai } : {}), ...(disp !== undefined ? { disp } : {}),
        ...(fx instanceof Map && fx.size > 0 ? { fx: Object.values(lToJs(fx) as Record<string, JsLike>).slice(0, 8) } : {}) });
    }
  }

  private async actorEvent(player: Player, name: string, body: LTable): Promise<void> {
    if (name === 'ActorSnapshot') {
      // Snapshot has no single ref; validate cell+epoch+holder directly, then store.
      const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
      const epoch = finite(body.get('epoch'));
      const actors = body.get('actors');
      if (!cellKey || epoch === undefined || !(actors instanceof Map)) {
        this.invalid(player, name);
        return;
      }
      if (this.authority.holderOf(cellKey) !== player.id || this.authority.currentEpoch(cellKey) !== epoch) {
        log('warn', 'actor.dropped', { from: player.name, name, cellKey, epoch });
        return;
      }
      this.authority.setSnapshot(cellKey, { actors: lToJs(actors) as JsLike });
      if (player.system === true) this.noteCopies(cellKey, body.get('copies'));
      this.onActorSnapshot?.(player, cellKey);
      return;
    }
    if (name === 'ActorHitBy') { // finding 860: a player landed a blow on an actor the peer simulates
      const cellKey = str(body.get('cellKey'), MAX_CELL_KEY), ref = parseObjRef(body), by = finite(body.get('by'));
      if (player.system !== true || !cellKey || !ref || by === undefined) { this.invalid(player, name); return; }
      const fighter = this.roster.get(by);
      if (this.authority.holderOf(cellKey) !== player.id || !fighter?.inWorld || fighter.system === true || fighter.bot === true || !fighter.charId) return;
      this.blows.note(cellKey, ref.key, str(body.get(VARIANT_FIELD), MAX_RECORD_ID), fighter.charId);
      return;
    }
    if (name === 'ActorMadeStays') { // finding 2260: the copy stands already, and the simulator left out what the scripts had made of him
      const cellKey = str(body.get('cellKey'), MAX_CELL_KEY), made = finite(body.get('made'));
      if (player.system !== true || !cellKey || made === undefined) { this.invalid(player, name); return; }
      const g = this.scriptOrders.bodyStays(player.id, made);
      for (const o of g?.orders ?? []) if (!this.unheard.newer(g!.charId, o)) this.unheard.add(g!.charId, o); // told by the next pass
      return;
    }
    // OT3-278: A CHARACTER IN CREATION TALKS ONLY TO ITS OWN ACTORS. It never holds a cell
    // (authorityEnter) and its engine runs the opening's actors locally, so every claim it
    // makes about one (escort follow, a dialogue AITravel, a script Position, a disposition)
    // is about its private copy. Relayed, the peer would move the shared NPC for everyone, and
    // a second new character in the same census office would have its scripted NPCs walked by
    // the first one's script. ActorAI follow claims are dropped the same way (followClaim).
    if (player.system !== true && player.inChargen === true && name !== 'ActorSnapshot') {
      log('debug', 'actor.dropped', { from: player.name, name, why: 'in chargen: private view' });
      return;
    }
    // OT3-267: a human's claim about an actor (follow, travel, combat, position, disposition)
    // is refused when that actor is absent from their phase. The holder's own reports pass.
    if (player.system !== true) {
      body.delete(VARIANT_FIELD); // OT3-268: only the server names a variant
      const ck = str(body.get('cellKey'), MAX_CELL_KEY);
      const r = ck ? parseObjRef(body) : undefined;
      if (ck && r && this.authority.holderOf(ck) !== player.id) {
        // OT3-268: a viewer in a variant's phase naming the original means the variant.
        if (isGhostNetRef(r.key)) { this.ghostRefused(player, name, r.key); return; } // OT3-274
        const vphase = this.variantRouteFor(player, ck, r.key);
        if (vphase !== undefined) { body.set(VARIANT_FIELD, vphase); this.engageGhost(player, 'fight', ck, r.key, { vphase }); }
        else {
          const coming = this.comingCopy(player, ck, r.key); // finding 1992
          const walks = coming !== undefined && name === 'ActorAI' && body.get('position') === undefined && body.get('travel') !== undefined; // waits in the line below (1400)
          const comes = name === 'ActorAI' && ['position', 'travel', 'combat'].every((k) => body.get(k) === undefined); // "come along", "stay": their escort's, by any name
          if (coming === null && !walks && !comes) { log('info', 'actor.dropped', { from: player.name, name, why: 'own copy not there yet' }); return; }
          if (coming !== undefined) { if (!walks) body.set(VARIANT_FIELD, coming ?? BASE_PHASE); }
          else if (this.phaseRefused(player, name, ck, r.key)) return;
        }
      }
    }
    if (name === 'ActorAI' &&this.authority.holderOf(str(body.get('cellKey'), MAX_CELL_KEY) ?? '') !== player.id) {
      if (body.get('position') !== undefined) {
        // "THIS NPC IS NOW THERE" (backlog 216): a PositionCell/Position from a player-gated
        // script (GetDistance Player, OnActivate, a dialogue result) ran on one client, on an
        // AI-off puppet. Sent to the HOLDER only, who teleports the real actor; everyone else
        // sees it move through the actor stream. Same admission as travel minus the dialogue
        // lock (a Heart-chamber script has no conversation), so: a human, near the cell, with
        // finite in-world coordinates and a bounded destination name.
        const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
        const ref = parseObjRef(body);
        const p = body.get('position');
        const pt = p instanceof Map ? p as LTable : undefined;
        const x = pt ? finite(pt.get('x')) : undefined, y = pt ? finite(pt.get('y')) : undefined, z = pt ? finite(pt.get('z')) : undefined;
        const cell = pt?.get('cell');
        const rotZ = pt?.get('rotZ'); // 1.7.1: SetAngle/SetAtStart facing, radians
        if (!cellKey || !ref || x === undefined || y === undefined || z === undefined
          || (rotZ !== undefined && (finite(rotZ) === undefined || Math.abs(rotZ as number) > 64))
          || Math.abs(x) > MAX_ABS_COORD || Math.abs(y) > MAX_ABS_COORD || Math.abs(z) > MAX_ABS_COORD
          || (cell !== undefined && (typeof cell !== 'string' || cell.length > MAX_CELL_KEY))) {
          this.invalid(player, name);
          return;
        }
        if (player.system || !cellsVisible(player.cellKey, cellKey)) {
          log('warn', 'actor.dropped', { from: player.name, name, cellKey, why: 'position claim from afar' });
          return;
        }
        // #363: NOT dialogue-gated -- these come from scripts (216: Dagoth Ur to the Heart,
        // OnActivate, CellChanged) with no conversation to hold a lock on -- but rate-bounded
        // per player, same shape as actor spawns: a script fires once, a loop does not.
        // OT3-271: a phase-relevant NPC moved by a quest is the CAUSER's move (the ScriptEffect
        // `move` capture writes their fact); the shared actor stays where it is for everyone else.
        // Finding 763: one within the cell too (their own copy stands there, facts.ts overlayOf), but
        // the one a fight goes on with is moved in the fight. The engine names an interior in the
        // content's own letters, the cell key is lower case.
        const inCell = typeof cell !== 'string' || cell === '' || cell.toLowerCase() === cellKey.toLowerCase();
        if (this.phaseCapture?.relevant(this.refHome(player, cellKey, ref.key) ?? cellKey, ref.key)
          && (!inCell || this.placedApart(player, cellKey, ref.key))) {
          log('info', 'actor.dropped', { from: player.name, name, cellKey, why: 'position claim on a phase ref (a fact)', key: ref.key });
          return;
        }
        // Finding 1758: counted only now. Raven Rock's ColonyAssassin moves seven people in one frame, each a fact of the character's own:
        // the claims past the fifth were marks, and a script's move that does go to the holder had no allowance left for that minute.
        if (!this.claimWithinRate(player, name, cellKey, 'position_claim')) return;
        const forward = (): void => {
          const holder = this.authority.holderOf(cellKey);
          const to = holder === undefined ? undefined : this.roster.get(holder);
          if (!to) return; // nobody simulates it: the client's own move stands
          to.peer.sendEvent(name, aiClaimBody(body, ['position'])); // OT3-577
        };
        this.admitPosition(player, cellKey, ref.key, typeof cell === 'string' ? cell : '', x, y, forward);
        return;
      }
      if (body.get('travel') !== undefined) {
        // "THIS NPC NOW WALKS TO X", a dialogue result (AITravel) -- same admission as the
        // combat claim below: the player who was just talking to it, near the cell, finite
        // in-world coordinates. The holder walks the real actor there.
        const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
        const ref = parseObjRef(body);
        const t = body.get('travel');
        const tt = t instanceof Map ? t as LTable : undefined;
        const x = tt ? finite(tt.get('x')) : undefined, y = tt ? finite(tt.get('y')) : undefined, z = tt ? finite(tt.get('z')) : undefined;
        if (!cellKey || !ref || x === undefined || y === undefined || z === undefined
          || Math.abs(x) > MAX_ABS_COORD || Math.abs(y) > MAX_ABS_COORD || Math.abs(z) > MAX_ABS_COORD) {
          this.invalid(player, name);
          return;
        }
        if (player.system || !cellsVisible(player.cellKey, cellKey)) {
          log('warn', 'actor.dropped', { from: player.name, name, cellKey, why: 'travel claim from afar' });
          return;
        }
        // NO CONVERSATION IS NOT NO SCRIPT. A world script that walks an NPC on a player's
        // trigger (Fargoth's lookoutScript: journal index, GetDistance Player, the hour) runs
        // on that player's client, where the NPC is an AI-off puppet -- the peer's dummy player
        // never meets those conditions. The claim is held to the same bounds as a dialogue
        // result (a human near the cell, a destination within two cells) and, without the
        // conversation, a rate: a script walks an NPC a few legs a minute, a loop does not.
        if (!this.talkingTo?.(ref.key, player.id)
          && !this.claimWithinRate(player, name, cellKey, 'travel_claim', MAX_TRAVEL_CLAIMS_PER_MIN, this.travelClaimsBy)) return;
        // Bounded by the actor's cell (backlog 84): AITravel walks, it does not teleport, and a
        // dialogue result sends an NPC across the street, not across the map. Within two cells
        // of the actor's own; an interior's coordinates are local, so its cell is the origin.
        const home = parseExterior(cellKey) ?? { x: 0, y: 0 };
        if (Math.abs(Math.floor(x / 8192) - home.x) > 2 || Math.abs(Math.floor(y / 8192) - home.y) > 2) {
          log('warn', 'actor.dropped', { from: player.name, name, cellKey, why: 'travel destination beyond reach', x, y });
          return;
        }
        // Finding 1360: a line that sends the speaker across the room (Mehra Milo to the back of the library), and with
        // script classes off a script's walk, are this character's: their own copy walks, the others keep theirs.
        // Finding 1461: a room has no neighbours, whatever the sign of its coordinates.
        const leaves = parseExterior(cellKey) !== null && (Math.floor(x / 8192) !== home.x || Math.floor(y / 8192) !== home.y);
        const walk = (p: Player, own = true): void => {
          const phase = own && !body.has(VARIANT_FIELD) ? this.variantRouteFor(p, cellKey, ref.key) : undefined;
          if (phase !== undefined) body.set(VARIANT_FIELD, phase);
          else if (!body.has(VARIANT_FIELD)) { // finding 1992: out of the cell, before their copy stands
            const coming = this.comingCopy(p, cellKey, ref.key);
            if (coming === null) return;
            if (coming !== undefined) body.set(VARIANT_FIELD, coming);
          }
          const copy = str(body.get(VARIANT_FIELD), 128);
          const holder = this.authority.holderOf(cellKey);
          const o: OrderInput = { kind: 'ai', cellKey, ref, args: { package: 'travel', x, y, z, ...(tt!.get('sneak') === true ? { sneak: true } : {}) } }; // finding 2062
          if (holder !== undefined) this.unheard.said(p.charId, o); else if (p.system !== true && this.simExpected()) this.unheard.add(p.charId, o); // finding 2001
          // Finding 2509: Mehra Milo has no copy (2465), and a restart on her way lost the walk: hers is kept as theirs is.
          if (p.charId && (copy !== undefined || this.walksHerself?.(cellKey, ref.key) === true)) {
            this.aiWaits.ordered(p.charId, ref, copy, undefined, holder === undefined ? undefined : { o, holder }); if (copy !== undefined) this.onCopyOrdered?.(cellKey, ref.key, copy);
            this.walkOrders?.ordered(p, o); // finding 1476
          }
          this.relayActor(cellKey, p.id, name, aiClaimBody(body, ['travel']), ref.key); // OT3-577
        };
        const got = !body.has(VARIANT_FIELD) && ref.kind === 'ref' && !leaves
          && this.phaseCapture?.relevant(this.refHome(player, cellKey, ref.key) ?? cellKey, ref.key) === true ? this.walkCopy(player, ref.key, cellKey) : 'none';
        if (got === 'full') { this.walkQueue.add(player, ref, cellKey, walk); return; } // finding 1400
        this.walkQueue.drop(player.charId, ref.key);
        walk(player, got === 'copy');
        return;
      }
      if (body.get('combat') !== undefined) {
        // "THIS NPC NOW FIGHTS ME." A taunt, or resisting arrest, starts combat as a dialogue
        // result -- on the talking player's client, where the NPC is a puppet, so the fight
        // never reached the holder and the NPC glared. The player who was just talking to it
        // may say so, about themselves only; the holder starts the real fight.
        const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
        const ref = parseObjRef(body);
        const combat = finite(body.get('combat'));
        if (!cellKey || !ref || combat !== player.id) { this.invalid(player, name); return; }
        // `crime` (#146): theft/trespass are judged on the thief's client, where the witness
        // that decided to fight is an AI-off puppet. No conversation to hold a lock on; the
        // claim still names only the claimant as the target, so it can hurt nobody else.
        const crime = body.get('crime') === true;
        if (player.system || (!crime && !this.talkingTo?.(ref.key, player.id)) || !cellsVisible(player.cellKey, cellKey)) {
          log('warn', 'actor.dropped', { from: player.name, name, cellKey, why: 'combat claim without the conversation' });
          return;
        }
        // A lock-less claim is rate-bounded like a position claim (#363's bucket): one crime
        // aggroes one witness; a loop aggroing every guard in town onto itself does not.
        // Finding 1757: one theft in front of six guards (or a friend's followers) is six honest claims. Past the rate they are dropped as
        // ever, without a mark: a claim names only its claimant. And they no longer use up the bucket of the scripts' moves.
        if (crime && !this.claimWithinRate(player, name, cellKey, 'crime_claim', MAX_POSITION_CLAIMS_PER_MIN, this.crimeClaimsBy, false)) return;
        // OT3-795 (s728): A DIALOGUE THAT TURNS A PEACEFUL NPC HOSTILE IS THE SPEAKER'S OWN FIGHT. The
        // INFO "Begone, fiend" (Morrowind.esm, to a vampire) runs ModFight 50: Arrille went from 30
        // to 80 and the fight with A ran on the shared copy, in everyone's world, and he killed A
        // again just past the respawn grace (OT3-788). Like a story script's SetFight (OT3-787) and
        // a quest's StartCombat (OT3-358), the talker's claim on a content NPC that is not hostile
        // by default, made right after that talker's dialogue raised its Fight to hostile (the
        // ActorDisposition `ai` raise above, talkerFightRaise), asks the fork first: the copy in the
        // speaker's own world fights them (fork.ts: licence, budget, a death as their fact) and the
        // shared NPC never turns; when A dies the fork ends, so the shared NPC has nobody to
        // re-acquire after the respawn grace. A crime or arrest claim, a claim with no such raise, a
        // hostile-by-default NPC, and a fork the rules refuse (capped, their own quest's enabled
        // copy: not_forkable) keep the old path: the holder starts the fight on the shared NPC.
        // OT3-795 follow-up (s728 on a8e57a07): the fork did not take. The Fight raise (ActorDisposition)
        // and the combat claim come in no fixed order, and the claim arrived first, so it went to the
        // shared Arrille (B saw him swing, and his summon killed A). A talker's non-crime claim on a
        // content NPC not hostile by default (shared Fight unknown or below 80) is ALWAYS the
        // speaker's fork now, raise or not; a refused fork drops the claim (logged), it never reaches
        // the shared NPC. A hostile-by-default NPC, a crime claim and the arresting guard's fight
        // (resisting arrest: a guard's fight is the world's) keep the old path.
        this.talkerFightRaise.delete(`${ref.key}|${player.id}`);
        const arrest = player.arrestBy !== undefined && (player.arrestBy.key === ref.key || player.arrestBy.others?.includes(ref.key) === true); // the arresting guard's fight: shared
        if (!crime && !arrest) this.onTalkFight?.(ref.key, player.id); // finding 1284
        const eligible = !crime && !arrest && ref.kind === 'ref' && body.has(VARIANT_FIELD) === false && this.onCombatOrderFork !== undefined;
        // OT3-802 (s716 on 31b30b2e): AN UNKNOWN FIGHT IS NOT "NOT HOSTILE". Lich Barilzar is Fight 90,
        // but the holder's `ai` report had not arrived when A's claim did, so "unknown" forked him:
        // A's private fight, whose death paid nothing and whose corpse refused the take. The holder
        // reports an actor's AI within moments of holding it (try 1 of the same run took the shared
        // path), so an unknown Fight waits for it, up to TALK_FIGHT_WAIT_MS: then below 80 is the
        // speaker's fork (OT3-795), 80 or more is the shared NPC's fight, and still unknown keeps the
        // old path (the shared NPC's fight), never a fork by default.
        // Finding 2140: nobody simulates the cell just now (a crash, a restart). The line is said once, and the fight it began was
        // lost with the page's own copy: it waits for the next simulator, for as long as an order would (core/unheard.ts).
        // OT3-3569 (rest of finding 525): a line set the copy that walks with a friend on the one who said it. Only the server knows that they were
        // talking; the simulator lets his walk rest for this fight, or he would be on the friend's side (actors.lua turnOn). Not a taunt: nobody may
        // provoke a friend's companion and kill him. A line's StartCombat comes as `crime` that was not `seen` (1868); a taunt has neither word.
        const byLine = body.has(VARIANT_FIELD) && !arrest && crime && body.get('seen') === false && body.get('pursue') !== true && this.talkingTo?.(ref.key, player.id) === true;
        const waitKey = `${ref.key}|${player.id}`;
        let owed = false; // a bounty stood while it waited
        if (!crime) this.unheard.said(player.charId, { kind: 'combat', cellKey, ref, args: { on: false } }); // a "stop" kept from before this line is out of date
        const decide = (waitedMs: number, awayMs = 0): void => {
          owed ||= (player.bounty ?? 0) > 0;
          if (this.authority.holderOf(cellKey) === undefined && this.simExpected() && player.inWorld && awayMs < Unheard.MAX_WAIT_MS) {
            const waits = awayMs === 0 && this.fightsAwaited.has(waitKey);
            if (awayMs === 0) this.fightsAwaited.set(waitKey, true);
            if (waits) return;
            guardedTimeout('talk_fight_away', () => decide(waitedMs, awayMs + WorldState.FIGHT_AWAIT_MS), WorldState.FIGHT_AWAIT_MS).unref?.();
            return;
          }
          if (awayMs > 0) {
            const wanted = this.fightsAwaited.get(waitKey) === true;
            this.fightsAwaited.delete(waitKey);
            if (!wanted) return; // told to stop meanwhile
            if (awayMs >= Unheard.MAX_WAIT_MS || !player.inWorld || !cellsVisible(player.cellKey, cellKey)) return;
            if ((crime || arrest) && owed && !player.bounty) return; // the fine was paid meanwhile
          }
          const fight = this.sharedAi.get(ref.key)?.fight;
          if (eligible && fight === undefined && waitedMs < TALK_FIGHT_WAIT_MS) {
            guardedTimeout('talk_fight', () => decide(waitedMs + TALK_FIGHT_POLL_MS), TALK_FIGHT_POLL_MS).unref?.();
            return;
          }
          if (eligible && fight !== undefined && fight < TALK_HOSTILE_FIGHT) {
            const home = this.refHome(player, cellKey, ref.key) ?? cellKey;
            const forked = this.onCombatOrderFork!(player, home, ref.key);
            log('info', 'actor.talker_fight_fork', { from: player.name, cellKey, key: ref.key, fight, waitedMs, fork: forked });
            if (forked !== 'forked' && forked !== 'already' && forked !== 'not_forkable') {
              log('warn', 'actor.dropped', { from: player.name, name, cellKey, why: 'talker fight fork refused', fork: forked });
            }
            if (forked === 'capped') this.onQuestFight?.waits(player, ref.key); // finding 2580
            if (forked !== 'not_forkable') return;
          } else if (eligible) {
            log('info', 'actor.talker_fight_shared', { from: player.name, cellKey, key: ref.key, fight: fight ?? null, waitedMs });
          }
          if (!player.inWorld) return; // left while the holder's report was awaited
          // `seen` (finding 1868): whether this one saw a crime, or a quest's script sent them at the player. The simulator files the former.
          const claim = aiClaimBody(body, ['combat', 'crime', 'pursue', ...(typeof body.get('seen') === 'boolean' ? ['seen'] : [])]); // OT3-577
          if (byLine) claim['turns'] = true;
          this.relayActor(cellKey, player.id, name, claim, ref.key);
        };
        decide(0);
        return;
      }
      // OT3-1063 (finding 083): a follow claim on a variant (the player's escort copy, or the copy an
      // earlier escort left at rest in another cell) is that copy's, never the original's: see
      // followClaim. It used to be dropped here, so a dialogue "follow me" to a relocated copy did
      // nothing and a dialogue "wait here" to a running escort copy left it following.
      await this.followClaim(player, body);
      return;
    }
    if (name === 'ActorDisposition' && this.authority.holderOf(str(body.get('cellKey'), MAX_CELL_KEY) ?? '') !== player.id) {
      // PERSUASION HAPPENS IN A DIALOGUE, on the talking player's client -- never the holder
      // on a peer-simulated world. Only a player the server let talk to it may say how the NPC
      // now feels (the client sends this before releasing), bounded to [0,100].
      // OT3-155: and it feels that way about THEM. The disposition is kept on the talker's
      // character and replayed to them on entering the cell; it is not relayed, so one
      // player's bribe is not everyone's. The Fight/Flee/Alarm a taunt wrote (`ai`) is shared
      // state -- the guard fights in everyone's world -- and still relays, without it.
      const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
      const ref = parseObjRef(body);
      const disposition = finite(body.get('disposition'));
      // OT3-278: the talker's modifier over the shared base (absent from older clients).
      const rawMod = body.get('mod');
      const mod = rawMod === undefined ? undefined : finite(rawMod);
      // Finding 732: the merchant's Mercantile as a line of this talk left it (Elbert Nermarc, Gadayn Andarys).
      const rawMc = body.get('mc');
      const mc = rawMc === undefined ? undefined : finite(rawMc);
      // `ai` (#229): the Fight/Flee/Alarm a result script or a taunt wrote, same trust, same bound.
      const ai = body.get('ai');
      const aiOk = ai === undefined || (ai instanceof Map && [...ai.values()].every((v) => {
        const n = finite(v);
        return n !== undefined && n >= 0 && n <= 100;
      }));
      if (!cellKey || !ref || disposition === undefined || disposition < 0 || disposition > 100 || !aiOk
        || (rawMod !== undefined && (mod === undefined || mod < -100 || mod > 100))
        || (rawMc !== undefined && (mc === undefined || !Number.isInteger(mc) || mc < 0 || mc > 100))) {
        this.invalid(player, name);
        return;
      }
      // OT3-278 outbox: or the conversation its previous session was in when it dropped (the
      // replay of a result sent into the dead socket), once.
      if (player.system || !cellsVisible(player.cellKey, cellKey)
        || !(this.talkingTo?.(ref.key, player.id) || this.talkedBeforeDrop?.(ref.key, player))) {
        log('warn', 'actor.dropped', { from: player.name, name, cellKey, why: 'disposition without the conversation' });
        return;
      }
      // OT3-446 (dialogue #11): the claim is an absolute value the client picks. A persuasion
      // or result script moves it in steps, one click at a time, so the modifier may move from
      // its value at the conversation's start by PERSUADE_STEP plus PERSUADE_PER_S a second
      // of conversation: an honest run of bribes gets there, an instant 0 -> 100 does not.
      // Clamped, not refused, so the honest part of the change still lands.
      let d = disposition, m = mod === undefined ? undefined : Math.round(mod);
      const start = m === undefined ? undefined : this.conversationStart?.(ref.key, player.id);
      if (m !== undefined && start?.m !== undefined) {
        const reach = PERSUADE_STEP + PERSUADE_PER_S * Math.max(0, Date.now() - start.since) / 1000;
        const bounded = Math.round(Math.max(start.m - reach, Math.min(start.m + reach, m)));
        if (bounded !== m) {
          log('warn', 'actor.disposition_bounded', { from: player.name, cellKey, key: ref.key, claimed: m, kept: bounded, start: start.m });
          d = Math.max(0, Math.min(100, d + bounded - m));
          m = bounded;
        }
      }
      this.personalDisposition?.(player, ref, cellKey, d, m, mc);
      if (ai !== undefined) {
        const { disposition: _mine, mod: _myMod, mc: _mc, cm: _cm, ap: _ap, ...rest } = lToJs(body) as Record<string, JsLike>; // cm (OT3-505), ap (OT3-356) are the holder's to state
        // OT3-568: and only the ref, the cell and the `ai` travel. `personal` / `personalFor` /
        // `own` set a RECIPIENT's modifier (actors.lua): relayed from a talker they let one
        // player set how the NPC feels about everyone else in the cell, or the peer's for a victim.
        const shared: Record<string, JsLike> = {};
        for (const [k, v] of Object.entries(rest)) if (k !== 'personal' && k !== 'personalFor' && k !== 'own') shared[k] = v;
        // OT3-278 (dialogue F7): A TAUNT IS BETWEEN THE NPC AND THE TAUNTER. A raised Fight or
        // Alarm on the shared NPC turned it on every player whose (unchanged) disposition no
        // longer outweighed it. The fight itself reaches the holder as the talker's combat claim
        // (ActorAI combat=talker, a StartCombat on that avatar only), so only a LOWERED value
        // stays shared. Unknown holder value = treated as a raise.
        // Finding 983: nor a raised Flee. "Get away from me, vampire!" is ModFlee 100: shared, the
        // townsman or the guard ran from every fight from then on. The holder hears it as this
        // player's (actors.lua personalFor), and there he runs from their avatar only.
        if (this.talkerAiRaise === 'private' && shared['ai'] !== null && typeof shared['ai'] === 'object') {
          const known = this.sharedAi.get(ref.key);
          const kept: Record<string, JsLike> = {};
          for (const [k, v] of Object.entries(shared['ai'] as Record<string, JsLike>)) {
            const raise = known?.[k] === undefined || (v as number) > known[k]!;
            if (raise && k === 'flee') {
              this.roster.get(this.authority.holderOf(cellKey) ?? -1)?.peer.sendEvent('ActorDisposition',
                { ...objRefToJs(ref), cellKey, epoch: 0, personalFor: player.id, flee: v });
            }
            // OT3-795: a dialogue result raised the NPC's Fight to hostile for this talker: their
            // combat claim that follows is their own fight (a fork), not the shared NPC's.
            if (raise && k === 'fight' && (v as number) >= TALK_HOSTILE_FIGHT) {
              if (this.talkerFightRaise.size > 1024) this.talkerFightRaise.clear();
              this.talkerFightRaise.set(`${ref.key}|${player.id}`, Date.now());
            }
            if (k === 'fight' && known?.[k] !== undefined && this.calmHostile(player, cellKey, ref, v as number)) continue; // finding 1444
            if (raise) log('info', 'actor.talker_ai_private', { from: player.name, cellKey, key: ref.key, setting: k, value: v as number, shared: known?.[k] ?? null });
            else kept[k] = v;
          }
          if (Object.keys(kept).length === 0) return;
          shared['ai'] = kept;
        }
        this.relayActor(cellKey, player.id, name, shared, ref.key);
      }
      return;
    }
    const checked = this.authCheck(player, body, name);
    if (!checked) return;
    const { cellKey, ref } = checked;
    if (body.has(VARIANT_FIELD) && this.variantHolderEvent(player, name, cellKey, ref, body)) return; // OT3-268
    if (name === 'ActorDeath') {
      await this.actorDeath(player, cellKey, ref, body);
      return;
    }
    if (name === 'ActorRerolled') { // OT3-664: rolled (a fresh creature is being named) or not a list spawn there
      this.rerollDone(cellKey, ref.key);
      log('info', 'world.levelled_rerolled', { cellKey, refKey: ref.key, ok: body.get('ok') === true });
      if (body.get('ok') === true) metrics.levelledRerolls.inc();
      return;
    }
    if (name === 'ActorRevive') {
      // OT3-781 (s595 on cd895b59): the hop the client side cannot see. Said, so a run tells a revive
      // the peer never sent from one it sent that never stood the viewer's copy up.
      log('info', 'world.revive_done', { cellKey, refKey: ref.key, from: player.name });
      this.reviveDone(cellKey, ref.key); // OT3-634
      this.blows.forget(ref.key, undefined);
      this.phaseCapture?.risen(cellKey, ref.key); // finding 781
      this.noteRaised(cellKey, ref.key, undefined, body.get('script') === true);
      const doc = await this.cells.get(cellKey);
      if (doc.actorDeaths?.[ref.key] !== undefined) {
        delete doc.actorDeaths[ref.key];
        // Finding 788: a raised actor has its record's things again (the engine drops its old pack), and its purse:
        // the body's row goes, as when a death is forgotten, or a raised trader has no shop.
        this.keepLaid(doc, cellKey, ref.key);
        if (doc.containers[ref.key]?.gold === undefined) delete doc.containers[ref.key];
        this.cells.markDirty(cellKey);
      }
      // Finding 1482: the copy of an actor only quests bring in stands up for the next character, never for whoever killed it.
      // Alone, their `dead` fact leaves no tag in the cell (dead and not brought in are the same to the simulator), so the
      // event went to everybody: their kill got up on their screen, before its script could read the death.
      this.relayActor(cellKey, player.id, name, lToJs(body) as Record<string, JsLike>, ref.key, cellKey,
        { body: null, to: (p) => this.factsFor(p, this.phaseStream.judgeCell(cellKey, ref.key))?.[ref.key]?.t === 'dead' });
      return;
    }
    if (name === 'ActorCellChange') {
      // RELAYED TO BOTH CELLS. Everyone still standing where the actor WAS has to stop
      // drawing it there, and everyone where it is GOING has to have it arrive -- and those
      // are different rooms full of different people. Every other actor event concerns one
      // cell because the actor is in it; this one is the exception by definition.
      const toCellKey = str(body.get('toCellKey'), MAX_CELL_KEY);
      if (!toCellKey) {
        this.invalid(player, name);
        return;
      }
      const payload = { ...lToJs(body) as Record<string, JsLike>, ...this.homeIfElsewhere(cellKey, ref.key) };
      // OT3-267: both relays judge presence by the cell the actor LEFT (its tag lives there; the
      // destination has no tag for it until a P6 variant exists there).
      this.relayActor(cellKey, player.id, name, payload, ref.key);
      if (toCellKey !== cellKey) this.relayActor(toCellKey, player.id, name, payload, ref.key, cellKey);
      this.handOffActor(player, ref, cellKey, toCellKey);
      // OT3-1163: a named runtime actor's record (its `placed` row) goes with it.
      if (ref.kind === 'net' && toCellKey !== cellKey) {
        const x = finite(body.get('x')), y = finite(body.get('y')), z = finite(body.get('z'));
        await this.rehomeNet(cellKey, toCellKey, ref.key, x !== undefined && y !== undefined && z !== undefined ? { x, y, z } : undefined);
      } else if (toCellKey !== cellKey) await this.rehomeActorRow(cellKey, toCellKey, ref.key); // OT3-1063 (finding 044)
      if (toCellKey !== cellKey) await this.forgetSnapshotActor(cellKey, ref.key); // OT3-1063 (finding 045)
      if (toCellKey !== cellKey) await this.rehomeMemberVars(cellKey, toCellKey, ref.key); // OT3-1063 (finding 046)
      if (toCellKey !== cellKey) await this.rehomeEnabledRow(cellKey, toCellKey, ref.key); // OT3-1063 (finding 047)
      if (toCellKey !== cellKey && ref.kind === 'ref') { // OT3-1063 (finding 048)
        const x = finite(body.get('x')), y = finite(body.get('y')), z = finite(body.get('z'));
        if (x !== undefined && y !== undefined && z !== undefined) await this.noteActorAway(cellKey, toCellKey, ref.key, { x, y, z, rotZ: finite(body.get('rotZ')) ?? 0 },
          this.combatOf.has(ref.key) || this.chaseOf.has(ref.key) || body.get('led') === true); // finding 2422: under a Command
      }
      this.actorRefMoved(cellKey, toCellKey, ref.key); // OT3-1063 (finding 014)
      this.blows.moved(ref.key, toCellKey);
      const f = this.followedBy.get(ref.key);
      if (f && f.cellKey !== toCellKey) {
        const was = f.cellKey;
        await this.storeFollow(was, ref.key);
        f.cellKey = toCellKey;
        await this.storeFollow(toCellKey, ref.key, { charId: f.charId, ...(f.escort ? { escort: f.escort } : {}) });
        this.cells.walkedBetween(was, toCellKey); // finding 2590: whom they follow
      }
      return;
    }
    // Stats/Equip/AI: relay verbatim cell-scoped (excluding the holder).
    const out = { ...lToJs(body) as Record<string, JsLike> };
    if (name === 'ActorStatsDynamic') boundHitPos(out); // OT3-1220
    // OT3-1652 (finding 176 follow-up): the holder's NPC in a werewolf's form (actors.lua equip
    // beat); a puppet calls setWerewolf on it, so only a boolean travels.
    if (name === 'ActorEquip' && out['ww'] !== undefined && typeof out['ww'] !== 'boolean') delete out['ww'];
    // Finding 1146: the player this creature serves (a summon's caster): only the peer knows, and only a player's id travels.
    if (name === 'ActorEquip' && !(player.system === true && Number.isInteger(out['serves']) && (out['serves'] as number) > 0)) delete out['serves'];
    // OT3-3383: somebody of the world under a Command stays the world's: everybody sees them, whoever cast it.
    if (name === 'ActorEquip' && !(out['serves'] !== undefined && out['byCommand'] === true)) delete out['byCommand'];
    if (name === 'ActorEquip' && player.system === true) this.noteServes(`${ref.key}#${variantPhaseOf(out) ?? ''}`, out['byCommand'] === true ? undefined : out['serves'] as number | undefined);
    if (name === 'ActorAI' && out['done'] === true) this.walkDone(ref.key, undefined, cellKey, finite(body.get('pkg'))); // finding 703
    if (name === 'ActorAI' && body.get('combat') !== undefined) {
      const foe = finite(body.get('combat'));
      if (foe !== undefined) { this.combatOf.set(ref.key, foe); this.fightToldBy.set(ref.key, player.id); this.onFight?.(ref.key, foe); }
      else this.combatOf.delete(ref.key);
      const also = alsoOf(body);
      if (also) this.alsoFights.set(ref.key, also); else this.alsoFights.delete(ref.key);
    }
    if (name === 'ActorAI' && out['also'] !== undefined && alsoOf(body) === undefined) delete out['also'];
    // #401: the holder's ActorDisposition.ai is bounded like the dialogue path's (0..100 per key).
    // OT3-278: the holder's disposition is the SHARED base; remembered to turn an older
    // client's absolute value into a modifier. A holder never states anyone's modifier.
    // OT3-720: a fork's copy's (`vphase`) is its phase's alone: relayed to K below, never the
    // original's shared base or Fight/Flee/Alarm.
    const ofCopy = variantPhaseOf(out) !== undefined;
    if (name === 'ActorDisposition') {
      delete out['personal']; delete out['personalFor']; delete out['own']; delete out['mod'];
      const d = out['disposition'];
      if (typeof d === 'number' && Number.isFinite(d) && !ofCopy) this.sharedDisp.set(ref.key, Math.max(0, Math.min(100, d)));
      if (player.system && !ofCopy) this.holderSeesNpc?.(player, ref, cellKey); // finding 564
    }
    // OT3-505: the holder's combat memory (dialogue filters FriendHit/Attacked/Alarmed):
    // three bounded fields or nothing.
    if (name === 'ActorDisposition' && out['cm'] !== undefined) {
      const cm = out['cm'];
      if (cm !== null && typeof cm === 'object' && !Array.isArray(cm)) {
        const m = cm as Record<string, JsLike>;
        const fh = typeof m['fh'] === 'number' && Number.isFinite(m['fh']) ? Math.max(0, Math.min(4, Math.floor(m['fh']))) : 0;
        // OT3-1063 (finding 015): `alp`, the players the witness is alarmed ABOUT (each client
        // reads Alarmed as "about me"). Absent = an older holder (the shared flag).
        const rawAlp = m['alp'];
        const alpIn = Array.isArray(rawAlp) ? rawAlp : rawAlp !== null && typeof rawAlp === 'object' ? Object.values(rawAlp) : undefined;
        const alp = alpIn?.filter((v): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0).slice(0, MAX_HITTERS);
        out['cm'] = { fh, att: m['att'] === true, al: m['al'] === true, ...(alp !== undefined ? { alp } : {}) };
      } else delete out['cm'];
    }
    // OT3-356: the holder's AI package and combat target (GetCurrentAIPackage / GetTarget on a
    // client's puppet): a type id, a record id or a player id, or nothing.
    if (name === 'ActorDisposition' && out['ap'] !== undefined) {
      const ap = out['ap'];
      if (ap !== null && typeof ap === 'object' && !Array.isArray(ap)) {
        const a = ap as Record<string, JsLike>;
        const t = typeof a['t'] === 'number' && Number.isInteger(a['t']) && a['t'] >= -1 && a['t'] <= 32 ? a['t'] : -1;
        const tr = typeof a['tr'] === 'string' && a['tr'].length > 0 && a['tr'].length <= 64 ? a['tr'] : undefined;
        const tp = typeof a['tp'] === 'number' && Number.isInteger(a['tp']) && a['tp'] > 0 ? a['tp'] : undefined;
        // Finding 1752: the package of a guard on its way to arrest somebody never was in `t` (the engine keeps the last one a
        // script may ask for), so the chase below was never known. It has a field of its own: the player's id.
        const ch = typeof a['ch'] === 'number' && Number.isInteger(a['ch']) && a['ch'] > 0 ? a['ch'] : undefined;
        // Finding 1233: `w`, it walks with a player: every client hears it (bystanderView hides only the package), for it stops nobody.
        out['ap'] = { t, ...(tr !== undefined ? { tr } : {}), ...(tp !== undefined ? { tp } : {}), ...(a['w'] === true ? { w: true } : {}), ...(ch !== undefined ? { ch } : {}) };
        if (player.system === true && !ofCopy) { // finding 863
          if (ch !== undefined) { this.chaseOf.set(ref.key, ch); this.fightToldBy.set(ref.key, player.id); }
          else this.chaseOf.delete(ref.key);
        }
      } else delete out['ap'];
    }
    if (name === 'ActorDisposition' && out['ai'] !== null && typeof out['ai'] === 'object') {
      out['ai'] = Object.fromEntries(Object.entries(out['ai'] as Record<string, JsLike>).map(([k, v]) => [k, Math.max(0, Math.min(100, typeof v === 'number' && Number.isFinite(v) ? v : 0))]));
      if (!ofCopy) this.sharedAi.set(ref.key, { ...this.sharedAi.get(ref.key), ...(out['ai'] as Record<string, number>) }); // OT3-278
    }
    // ActorSay (#217) is a script line the PEER's engine spoke: only the system peer sends it,
    // and its strings are bounded -- a human holder in degraded mode must not push free text
    // as an NPC subtitle past chat moderation.
    if (name === 'ActorSay') {
      if (player.system !== true) { this.invalid(player, name); return; }
      const clip = (v: LValue | undefined, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
      out['file'] = clip(body.get('file'), 128);
      out['text'] = clip(body.get('text'), 256);
      // OT3-278: a combat voice the peer's own AI picked (not a scripted Say); viewers seeing
      // one stop rolling their own (actors.lua mayRollVoice). Only ever true or absent.
      if (body.get('voice') === true) out['voice'] = true; else delete out['voice'];
      // OT3-510: the player a "Thief!" is about; their own engine already played its witness's
      // shout, so their client skips this one. A player id only.
      const about = body.get('about');
      if (typeof about === 'number' && Number.isInteger(about) && about > 0) out['about'] = about; else delete out['about'];
    }
    // Findings 537, 538: the peer's alone, and rebuilt: an address, a shot or a spell, nothing else.
    if (name === 'ActorProjectile' || name === 'ActorCast') {
      const spellId = name === 'ActorCast' ? str(body.get('spellId'), 64) : undefined;
      const shot = player.system !== true ? undefined : name === 'ActorProjectile' ? actorShot(body) : spellId ? { spellId } : undefined;
      if (!shot) { this.invalid(player, name); return; }
      const vphase = out[VARIANT_FIELD];
      this.relayActor(cellKey, player.id, name, { ...objRefToJs(ref), cellKey, epoch: out['epoch'] as JsLike, ...shot,
        ...(vphase !== undefined ? { [VARIANT_FIELD]: vphase } : {}) }, ref.key);
      return;
    }
    if (name === 'ActorFlash') { // OT3-3667
      const f = player.system === true ? parseFlash(body) : undefined;
      if (!f) { this.invalid(player, name); return; }
      const vphase = out[VARIANT_FIELD];
      if (!this.flashes.body(`${ref.key}|${typeof vphase === 'string' ? vphase : ''}`)) return;
      this.relayActor(cellKey, player.id, name, { ...objRefToJs(ref), cellKey, epoch: out['epoch'] as JsLike, ...f.out,
        ...(vphase !== undefined ? { [VARIANT_FIELD]: vphase } : {}) }, ref.key, cellKey, { body: null, to: (p) => !this.flashes.to(p, f) });
      return;
    }
    // OT3-530: A SHARED FOLLOWER'S ESCORT IS ITS OWNER'S. The first character to recruit a
    // phase-relevant NPC in dialogue walks the SHARED original (followClaim; only a second one
    // forks), and the NPC's follow script (madurafollow, huleeyafollow, ~30 retail escorts) is
    // client-class: every client with it loaded runs a copy, gated on the mirrored package
    // (GetCurrentAiPackage == 3, GetAIPackageDone) plus the reader's OWN cell. A bystander
    // standing at the destination took the journal stage, reputation, faction rep and
    // disposition, and its AiWander order ended the owner's escort. To anyone but the owner the
    // NPC is not following (or escorting) them: that package reads none, and its "done" never
    // arrives. A variant's events (vphase) already reach only its phase.
    const f = this.followedBy.get(ref.key);
    if (f && variantPhaseOf(out) === undefined) {
      const alt = bystanderView(name, out);
      if (alt !== out) {
        this.relayActor(cellKey, player.id, name, out, ref.key, cellKey, { body: alt, to: (p) => p.charId !== f.charId });
        return;
      }
    }
    if (name === 'ActorStatsDynamic' && !ofCopy) {
      // Finding 1466: ...and as with the revive (finding 1482), the health of the copy that stands again is not told to whoever
      // killed it: it filled the bar of their dead one, and a bar that comes later than 1.5 s stands a body up (actors.lua).
      const bar = (out['hp'] as Record<string, JsLike> | undefined)?.['c'];
      if (typeof bar === 'number' && bar > 0) {
        this.relayActor(cellKey, player.id, name, out, ref.key, cellKey,
          { body: null, to: (p) => this.factsFor(p, this.phaseStream.judgeCell(cellKey, ref.key))?.[ref.key]?.t === 'dead' });
        return;
      }
    }
    this.relayActor(cellKey, player.id, name, out, ref.key);
  }

  // OT3-204: A BORDER CROSSING IS AN ACTOR HANDOFF BETWEEN PEERS. With region peers the cell an
  // actor walks into may be held by ANOTHER peer (the 3x3 ring straddling a border is loaded on
  // both sides, each cell claimed by its one owner). The new holder already has the
  // ActorCellChange (it hears the cell it holds): its puppet detaches and its AI takes over.
  // The OLD holder still has its own copy loaded, running its own AI; told ActorHandoff, it
  // puppets that copy, so exactly one peer simulates the actor. The fight goes with it: the new
  // holder is told who the actor was fighting. One holder for both cells (one region) = no-op.
  private handOffActor(from: Player, ref: ObjRef, cellKey: string, toCellKey: string): void {
    if (toCellKey === cellKey) return;
    const toHolderId = this.authority.holderOf(toCellKey);
    if (toHolderId === undefined || toHolderId === from.id) return;
    const toHolder = this.roster.get(toHolderId);
    if (!toHolder) return;
    const addr = objRefToJs(ref);
    from.peer.sendEvent('ActorHandoff', { ...addr, cellKey: toCellKey, holderId: toHolderId });
    // Finding 615: and whom it follows. The claim went to the peers near the place it was made; one
    // further on, already holding this cell, never heard it, and the companion stopped at the border.
    const f = this.followedBy.get(ref.key);
    if (f !== undefined && f.follow >= 0) {
      toHolder.peer.sendEvent('ActorAI', { ...addr, cellKey: toCellKey, epoch: 0, follow: f.follow, ...(f.escort ? { escort: f.escort } : {}) });
    }
    const foe = this.combatOf.get(ref.key), claim = this.fightClaim(ref.key); // the fight, or the chase (finding 863)
    if (claim) toHolder.peer.sendEvent('ActorAI', { ...addr, cellKey: toCellKey, epoch: this.authority.currentEpoch(toCellKey) ?? 0, ...claim });
    metrics.actorHandoffs.inc();
    log('info', 'actor.region_handoff', { key: ref.key, from: cellKey, to: toCellKey, fromHolder: from.id, toHolder: toHolderId,
      combat: foe ?? null });
  }

  /**
   * OT3-1163 (s1310 on fb7ea79e): A NAMED RUNTIME ACTOR'S RECORD LIVES IN THE CELL IT IS IN. A shore
   * mudcrab the peer spawned in -3,-9 (world.spawn: its `placed` row in -3,-9's doc) walked into
   * -2,-9 and died there: its death row went to -2,-9's doc, the `placed` row stayed in -3,-9's.
   * Every cell state then disagreed with the world. -2,-9's complete placed list lacked the crab, so
   * a client handed it (B's snap: the 3x3 burst) removed its copy there (objects.lua actorsComplete);
   * -3,-9's list still named it, with no death beside it, so the client built it again ALIVE. B saw
   * a crab A had killed standing for the rest of the fight and struck the corpse on the peer. A late
   * arrival got the same live copy. The row now moves with the actor (ActorCellChange), and a death
   * re-files a row left behind before it is written (netHomeHere), so the state of the cell the
   * actor is in names it, its death and its corpse together, and no other cell names it at all.
   * Its loot rows move with it. False = nothing moved (no row there, or the destination is full).
   */
  private async rehomeNet(fromCell: string, toCell: string, refKey: string, pos?: { x: number; y: number; z: number },
    why: 'walked' | 'died' = 'walked'): Promise<boolean> {
    if (fromCell === toCell) return false;
    const from = await this.cells.get(fromCell);
    const row = from.placed[refKey];
    if (!row) return false;
    const to = await this.cells.get(toCell);
    if (to.placed[refKey] === undefined && this.rowsIn(toCell, to) >= MAX_PLACED_PER_CELL) {
      log('warn', 'world.net_rehome_refused', { refKey, from: fromCell, to: toCell, why: 'cell_full' });
      return false;
    }
    delete from.placed[refKey];
    to.placed[refKey] = { ...row, cellKey: toCell, ...(pos ? { x: pos.x, y: pos.y, z: pos.z } : {}) };
    const cont = from.containers[refKey];
    if (cont !== undefined && to.containers[refKey] === undefined) { to.containers[refKey] = cont; delete from.containers[refKey]; }
    const taken = from.taken?.[refKey];
    if (taken !== undefined && to.taken?.[refKey] === undefined) { (to.taken ??= {})[refKey] = taken; delete from.taken![refKey]; }
    const priv = this.privateSpawns.get(refKey);
    if (priv) priv.cellKey = toCell;
    const summon = this.summonWorlds.get(refKey); // finding 777: a note left at the old cell is swept away, and its fighter cannot strike it any more
    if (summon) summon.cellKey = toCell;
    this.cells.markDirty(fromCell);
    this.cells.markDirty(toCell);
    if (row.owner !== undefined || to.containers[refKey] !== undefined) this.cells.walkedBetween(fromCell, toCell); // finding 2590
    metrics.netRehomed.inc();
    // A wandering creature crosses often (a fish along a corner: every few seconds): debug. A row
    // re-filed by a death is one a crossing missed: said.
    log(why === 'died' ? 'info' : 'debug', 'world.net_rehomed', { refKey, from: fromCell, to: toCell, why });
    this.placeForNewEyes(fromCell, toCell, refKey);
    return true;
  }

  /** Finding 2057: A SPAWNED CREATURE IS TOLD TO WHO SEES THE CELL IT COMES INTO. Its ObjectPlace went to the hearers of the cell it was
   *  spawned in, and the cell states are for who enters: a friend who waited at the mouth of the cave was never told that what chased
   *  the runner out exists, and every pose of it named nobody. A page that has it already ignores the row. A private one goes to whom it was made for; its
   *  other viewers are told by syncPets. */
  private placeForNewEyes(fromCell: string, toCell: string, refKey: string): void {
    const row = this.cells.getCached(toCell)?.placed[refKey];
    if (!row || row.actor !== true) return;
    const { netId, recordId, x, y, z, rotZ, count, phases, owner } = row, asker = this.privateSpawnAsker(refKey) ?? owner?.charId;
    const seen = (p: Player) => (owner ? p.charId === asker : !phases || phases.includes(this.avatarPhaseKey(p, toCell) ?? BASE_PHASE) || this.summonedIn(p, toCell, refKey));
    for (const p of this.roster.humansInWorld()) {
      if (!actorStreamed(p) || !this.hears(p, toCell) || this.hears(p, fromCell) || !seen(p)) continue;
      p.peer.sendEvent('ObjectPlace', { netId, recordId, cellKey: toCell, x, y, z, rotZ, count, byId: 0, actor: true, standing: true });
    }
  }

  /**
   * OT3-1063 (finding 044): A CONTENT ACTOR'S INVENTORY ROW GOES WITH IT. A live actor's inventory
   * is a container row (the companion share, a merchant's stock and purse) filed in the doc of the
   * cell the window was opened in, and only a runtime actor's row moved (rehomeNet). A follower
   * handed potions in Balmora kept that row in Balmora's doc when it followed its player indoors;
   * there the next share seeded a second row from the peer's copy. Every later state of either
   * cell rewrote the follower (objects.lua resolves a row by its ref, wherever the actor stands):
   * walk back into Balmora, after a relog or not, and the follower carried the Balmora list again,
   * so what was taken back indoors could be taken a second time and what was given indoors was gone.
   * The same for an outdoor trader crossing a cell border (a second stock and a full purse). The row
   * now moves with the actor; a row the destination already holds for it is an older copy left by
   * a crossing before this fix, and is replaced.
   */
  private async rehomeActorRow(fromCell: string, toCell: string, refKey: string): Promise<boolean> {
    const from = await this.cells.get(fromCell);
    const cont = from.containers[refKey];
    if (cont === undefined) return false;
    const to = await this.cells.get(toCell);
    const replaced = to.containers[refKey] !== undefined;
    to.containers[refKey] = cont;
    delete from.containers[refKey];
    this.cells.markDirty(fromCell);
    this.cells.markDirty(toCell);
    this.cells.walkedBetween(fromCell, toCell); // finding 2590: a trader's stock and purse
    log('debug', 'world.actor_row_rehomed', { refKey, from: fromCell, to: toCell, replaced });
    return true;
  }

  /**
   * OT3-1063 (finding 048): WHERE A CONTENT ACTOR AWAY FROM HOME STANDS IS FILED. Every engine loads
   * a content actor at its placement; the world's only record of one that walked elsewhere was the
   * snapshot of the cell it stands in, which the peer applied only when the actor's home store was
   * loaded, and no client ever heard. After a peer restart (every deploy) a companion left in a
   * dungeon stood on its spot at home, alive if it had died there, until both cells loaded; a
   * friend who was not there when it crossed saw it frozen at home and nothing where it was. The
   * home cell's doc names where it went (`awayActors`), the doc of the cell it stands in where it
   * came from (`visitors`); a return home clears both. Both reach the cell states (cellStateBody).
   */
  private async noteActorAway(fromCell: string, toCell: string, refKey: string,
    pose: { x: number; y: number; z: number; rotZ: number }, fighting = false): Promise<void> {
    const home = this.contentActorCell?.(refKey)?.toLowerCase(); // never contentRefCell: it knows no actor
    if (home === undefined) return;
    const from = fromCell.toLowerCase(), to = toCell.toLowerCase();
    if (from !== home) {
      const left = await this.cells.get(fromCell);
      if (left.visitors?.[refKey] !== undefined) {
        delete left.visitors[refKey];
        if (Object.keys(left.visitors).length === 0) delete left.visitors;
        this.cells.markDirty(fromCell);
      }
    }
    const homeDoc = await this.cells.get(home);
    // Finding 1472: drawn off by a fight (finding 2422: or a Command spell), and by nobody who had it walk along or left it somewhere before.
    const drawn = to !== home && !this.followedBy.has(refKey) && (homeDoc.drawnOff?.[refKey] !== undefined || (fighting && homeDoc.awayActors?.[refKey] === undefined));
    if (drawn) (homeDoc.drawnOff ??= {})[refKey] = Date.now();
    else if (homeDoc.drawnOff) { delete homeDoc.drawnOff[refKey]; if (Object.keys(homeDoc.drawnOff).length === 0) delete homeDoc.drawnOff; }
    if (to === home) {
      if (homeDoc.awayActors?.[refKey] !== undefined) {
        delete homeDoc.awayActors[refKey];
        if (Object.keys(homeDoc.awayActors).length === 0) delete homeDoc.awayActors;
        this.cells.markDirty(home);
      }
      log('debug', 'world.actor_home', { refKey, from: fromCell });
      return;
    }
    const away = (homeDoc.awayActors ??= {});
    if (!cellMapFull(away, refKey, home, 'awayActors', 'ActorCellChange')) {
      away[refKey] = { cell: toCell, ...pose };
      this.cells.markDirty(home);
    }
    const there = await this.cells.get(toCell);
    const visitors = (there.visitors ??= {});
    if (!cellMapFull(visitors, refKey, toCell, 'visitors', 'ActorCellChange')) {
      visitors[refKey] = { from: home, ...pose };
      this.cells.markDirty(toCell);
    }
    log('debug', 'world.actor_away', { refKey, home, from: fromCell, to: toCell });
  }

  /** Finding 2057: a page finds a content actor only once it has loaded the cell the content files place it in. ActorCellChange names
   *  the cell it left; for an actor two rooms from home that is another one, so the relay says its home as well. */
  private homeIfElsewhere(cellKey: string, refKey: string): { home?: string } {
    const home = this.contentActorCell?.(refKey);
    return home !== undefined && home.toLowerCase() !== cellKey.toLowerCase() ? { home } : {};
  }

  /** Finding 1472: THE ENEMY A RUNNER LEFT BEHIND GOES HOME. A fight had drawn it over a border and the runner is out of its sight. Nobody
   *  loads that place, so it walks nowhere (and a new simulator has forgotten the way), and who comes to its home for it finds
   *  nobody. As `p` comes into sight of either end, it is put back, unless somebody else sees it or `p` had it behind them. */
  private async bringDrawnHome(p: Player, cellKey: string): Promise<void> {
    const was = this.stoodIn.get(p);
    this.stoodIn.set(p, cellKey);
    const at = parseExterior(cellKey), ring = at ? [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => `${at.x + dx},${at.y + dy}`)) : [cellKey];
    const cands = new Map<string, string>(); // refKey -> its home
    for (const ck of ring) {
      const doc = await this.cells.get(ck);
      for (const r of Object.keys(doc.drawnOff ?? {})) cands.set(r, ck);
      for (const [r, v] of Object.entries(doc.visitors ?? {})) cands.set(r, v.from);
    }
    for (const [refKey, home] of cands) {
      const doc = await this.cells.get(home), row = doc.awayActors?.[refKey], since = doc.drawnOff?.[refKey];
      if (!row || since === undefined || Date.now() - since < WorldState.DRAWN_OFF_MS || this.followedBy.has(refKey)) continue;
      if (was !== undefined && cellsVisible(was, row.cell)) continue;
      if (this.roster.humansInWorld().some((q) => q.id !== p.id && !!q.cellKey && cellsVisible(q.cellKey, row.cell))) continue;
      const there = await this.cells.get(row.cell);
      if (there.actorDeaths?.[refKey] !== undefined) continue; // it lies there: finding 529 has it rise at home
      const ref = parseRefKey(refKey);
      if (!ref || ref.kind !== 'ref') continue;
      const from = row.cell;
      this.combatOf.delete(refKey); this.chaseOf.delete(refKey);
      await this.rehomeActorRow(from, home, refKey);
      await this.forgetSnapshotActor(from, refKey);
      await this.rehomeMemberVars(from, home, refKey);
      await this.rehomeEnabledRow(from, home, refKey);
      await this.noteActorAway(from, home, refKey, row);
      this.actorRefMoved(from, home, refKey);
      this.blows.moved(refKey, home);
      for (const q of this.roster.inWorld()) {
        if (q.system === true) q.peer.sendEvent('ActorGoHome', { ...objRefToJs(ref), cellKey: home });
        else if (q.id !== p.id && !!q.cellKey && cellsVisible(q.cellKey, home)) void this.sendCellState(q, home); // their page has it away
      }
      log('info', 'world.drawn_off_home', { refKey, home, from, awaySec: Math.round((Date.now() - since) / 1000) });
    }
  }
  private readonly stoodIn = new WeakMap<Player, string>();

  /** OT3-1063 (finding 048): an actor the grant names away from home with no row filed for it yet
   *  (it crossed before the rows existed, or the crossing was missed) is filed now, at its pose. */
  private async fileAwayFromGrant(cellKey: string, snapshot: ActorSnapshot): Promise<void> {
    const actors = (snapshot as { actors?: unknown }).actors;
    if (!Array.isArray(actors)) return;
    const doc = await this.cells.get(cellKey);
    for (const a of actors as Record<string, JsLike>[]) {
      const key = snapshotEntryKey(a), home = a['home'];
      const x = a['x'], y = a['y'], z = a['z'], rotZ = a['rotZ'];
      if (key === undefined || typeof home !== 'string' || doc.visitors?.[key] !== undefined) continue;
      if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') continue;
      await this.noteActorAway(home, cellKey, key, { x, y, z, rotZ: typeof rotZ === 'number' ? rotZ : 0 });
    }
  }

  /**
   * OT3-1063 (finding 045): THE CELL AN ACTOR LEFT NO LONGER NAMES IT IN ITS SNAPSHOT. The next
   * grant of a cell teleports every actor of its last snapshot to that pose, wherever the actor
   * stands (authority.ts withoutSnapshotActor): a follower that walked indoors with its player
   * was still in the street's last 5 s snapshot, folded into the street's doc when the street
   * emptied, and the next grant of the street (a friend walking by, the player coming out, a peer
   * restart) put it back there, inside the house's coordinates. Both copies go: the live one the
   * authority holds and the one folded into the doc.
   */
  private async forgetSnapshotActor(cellKey: string, refKey: string): Promise<void> {
    const live = this.authority.dropSnapshotActor(cellKey, refKey);
    const doc = await this.cells.get(cellKey);
    let folded = false;
    if (doc.actorOverrides !== undefined) {
      const next = withoutSnapshotActor(doc.actorOverrides as ActorSnapshot, refKey);
      if (next !== doc.actorOverrides) {
        doc.actorOverrides = next;
        this.cells.markDirty(cellKey);
        folded = true;
      }
    }
    if (live || folded) log('debug', 'world.snapshot_actor_left', { cellKey, refKey, live, folded });
  }

  /**
   * OT3-1063 (finding 046): AN ACTOR'S SCRIPT LOCALS GO WITH IT. Its locals are filed under the
   * cell it stood in when they were written (the shared row: the peer's writes; each character's
   * own: their dialogue results, quests.ts storeCharMemberVar), and every cell state replays a
   * row onto its ref WHEREVER the actor stands (objects.lua WorldCellState.memberVars; a replay
   * passes the peer's claimed-cell check). A follower whose script state changed indoors still had
   * the street's older row: the street's next state, to the peer on its next grant or to a client
   * walking by, wound the follower's script back to what it was on the street. The rows now move
   * with the actor; a value written where it is going earlier is older and the moving one wins.
   */
  private async rehomeMemberVars(fromCell: string, toCell: string, refKey: string): Promise<void> {
    const from = await this.cells.get(fromCell);
    const vars = from.memberVars?.[refKey];
    if (vars !== undefined) {
      const to = await this.cells.get(toCell);
      const there = (to.memberVars ??= {});
      // Finding 2153: whatever that cell holds already. They exist, so nothing grows, and with no room they were lost here.
      there[refKey] = { ...(there[refKey] ?? {}), ...vars };
      this.cells.markDirty(toCell);
      // Left behind either way: in the cell it left, the row only ever rewinds it.
      delete from.memberVars![refKey];
      this.cells.markDirty(fromCell);
      this.cells.walkedBetween(fromCell, toCell); // finding 2590
      log('debug', 'world.member_vars_rehomed', { refKey, from: fromCell, to: toCell, vars: Object.keys(vars).length });
    }
    this.moveCharMemberVars?.(fromCell, toCell, refKey);
  }

  /**
   * OT3-1063 (finding 047): AN ACTOR'S SCRIPTED ENABLE ROW GOES WITH IT. A script's Enable or
   * Disable of a ref is the shared row `enabled[ref]` of the cell named with it, which is where
   * the actor stood, and every cell state applies its rows by ref wherever the actor stands
   * (objects.lua WorldCellState.enabled / .disabled). A quest NPC revealed on the street (a row
   * `true` there) that walked indoors and was Disabled there by a later script (a row `false`
   * indoors) came back: the street's next state, to a client passing by or to the peer on the
   * street's next grant, enabled it again wherever it stood. The row moves with the actor; the
   * moving one wins over an older row at the destination.
   */
  private async rehomeEnabledRow(fromCell: string, toCell: string, refKey: string): Promise<void> {
    const from = await this.cells.get(fromCell);
    const on = from.enabled?.[refKey];
    // Finding 1498: the hide of an object that hides itself belongs to the place it is put in: who walks here is the copy
    // of somebody whose quest has brought it in, and everybody else's stays hidden at home.
    if (on === undefined || (!on && this.cells.hiddenByOwnScript(fromCell, refKey))) return;
    const to = await this.cells.get(toCell);
    const there = (to.enabled ??= {});
    if (!cellMapFull(there, refKey, toCell, 'enabled', 'actor_cell_change')) {
      there[refKey] = on;
      this.cells.markDirty(toCell);
    }
    delete from.enabled![refKey];
    this.cells.markDirty(fromCell);
    this.cells.walkedBetween(fromCell, toCell); // finding 2590
    log('debug', 'world.enabled_row_rehomed', { refKey, from: fromCell, to: toCell, enabled: on });
  }

  /** OT3-1163: where a named runtime actor's `placed` row is, when not in `cellKey`: the cells
   *  around it (an exterior's 3x3, which is as far as one walk between two reports goes), loaded
   *  or not. Moved into `cellKey` when found. */
  private async netHomeHere(cellKey: string, refKey: string): Promise<void> {
    if ((await this.cells.get(cellKey)).placed[refKey] !== undefined) return;
    const at = parseExterior(cellKey);
    if (!at) return;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        const ck = `${at.x + dx},${at.y + dy}`;
        if ((await this.cells.get(ck)).placed[refKey] !== undefined) {
          await this.rehomeNet(ck, cellKey, refKey, undefined, 'died');
          return;
        }
      }
    }
  }

  /** OT3-1163: is this actor's shared death on record, its body dead on the holder? A death row
   *  in the cached doc younger than the engine's own corpse respawn (72 h: before that, only the
   *  server's revive stands the body up, and a revive deletes the row first) and no revive due.
   *  The deathNo, or undefined. */
  recordedDeath(cellKey: string, refKey: string): number | undefined {
    const d = this.cells.getCached(cellKey)?.actorDeaths?.[refKey] as number | { deathNo: number; atH: number } | undefined;
    if (d === undefined || this.reviveDue.get(cellKey)?.has(refKey)) return undefined;
    if (typeof d === 'number') return d;
    if (absGameHours(this.cells.worldM7().time) - d.atH >= CORPSE_RESPAWN_HOURS) return undefined;
    return d.deathNo;
  }

  /** OT3-1163: a human struck a body the world has dead (its screen kept it standing): their
   *  client is told the death again, as a bystander's (`mute`: OnDeath stays the fighters'),
   *  at most once per 2 s per actor. */
  private readonly deathRetold = new Map<string, number>();
  retellDeath(p: Player, cellKey: string, refKey: string, deathNo: number): void {
    const ref = parseRefKey(refKey);
    if (!ref || p.system === true) return;
    const k = `${p.id}|${refKey}`, now = Date.now();
    if ((this.deathRetold.get(k) ?? 0) > now) return;
    if (this.deathRetold.size > 512) for (const [kk, t] of this.deathRetold) if (t <= now) this.deathRetold.delete(kk);
    this.deathRetold.set(k, now + 2_000);
    p.peer.sendEvent('ActorDeath', { ...objRefToJs(ref), cellKey, epoch: this.authority.currentEpoch(cellKey) ?? 0, deathNo, mute: true });
    log('info', 'world.death_retold', { to: p.name, cellKey, refKey });
  }

  private async actorDeath(player: Player, cellKey: string, ref: ObjRef, body: LTable): Promise<void> {
    const deathNo = finite(body.get('deathNo'));
    if (deathNo === undefined) {
      this.invalid(player, 'ActorDeath');
      return;
    }
    // OT3-1163: a named runtime actor that died away from the cell holding its `placed` row (a
    // crossing the record never followed: an older row, a missed ActorCellChange) is re-filed here
    // first, so its death and its row share one cell doc (see rehomeNet).
    if (ref.kind === 'net') await this.netHomeHere(cellKey, ref.key);
    // Finding 124: its next life (a spriggan's resurrect, a reset) takes its scripts' changes again.
    this.scriptOrders.forgetActor(ref.key);
    this.aiWaits.forgetActor(ref.key); // finding 703
    this.privateAi.delete(ref.key); // finding 188
    const doc = await this.cells.get(cellKey);
    const nowH = absGameHours(this.cells.worldM7().time);
    const deaths = this.deathsOf(doc, nowH);
    if ((deaths[ref.key]?.deathNo ?? -Infinity) >= deathNo) return; // duplicate death event
    // OT3-634: a body the server forgot and asked the holder to stand up, reported dead with no
    // blow on it: the holder's fresh tracker (a re-granted cell) seeing the old corpse, not a new
    // death. Recorded, it was a fresh 2 h / 72 h death credited to whoever stood there. The holder
    // has the actor loaded now, so the revive goes again. A real kill names its hitters.
    if (this.reviveDue.get(cellKey)?.has(ref.key) && hittersOf(player, body) === undefined) {
      log('info', 'world.stale_corpse_death', { cellKey, refKey: ref.key, deathNo });
      this.flushRevives(cellKey);
      return;
    }
    this.reviveDone(cellKey, ref.key); // OT3-634: it died again; nothing to stand up
    const hitters = this.hittersFor(player, body, ref.key); // every player a peer saw land a blow (finding 860)
    this.blows.forget(ref.key, undefined);
    // OT3-265: the death of a script kill just captured as a character's fact is theirs, not the
    // world's: not recorded in the shared doc and not relayed (the tally below still counts it).
    let phased = this.captured(player, body, { kind: 'death', origin: 'object', cellKey, refKey: ref.key, args: {} });
    const deadRecord = str(body.get('killedRecordId'), MAX_RECORD_ID)?.toLowerCase();
    // OT3-803 (s718 on 31b30b2e): A COPY NO BASE HOLDS DIES IN THE PHASE THAT HOLDS IT. A's fight ran
    // on Almalexia's quest-enabled copy (an `enabled` fact: fork.ts does not fork it), so her death
    // came here as an ordinary shared death: a world death row and no `dead` fact for A. B's own
    // Sotha_Alma then wrote the same `enabled` fact, B's phase became A's, and B found her dead.
    // A ref the peer holds outside the base phase dies as the `dead` fact of the characters whose
    // world holds it and who were there (in sight, or its killer); no shared death row.
    // OT3-813 (s718 on c3e811ae): the base may hold the ref too. Almalexia's ESM ref is enabled and
    // Sotha_Alma's start-up Disable is each character's own fact, so the peer tagged her base+<A's
    // key>: refInBase was true, her death went shared, nothing stood the peer's copy up, and B's own
    // enable later showed B that corpse. A copy the killer (or a hitter) holds by their own `enabled`
    // fact dies in their phase as well; then only the characters holding that fact take the death
    // (a base-phase witness's world holds the ESM ref, not this copy).
    const copyDeathSeen = new Set<number>(); // OT3-814: the humans shown this phase copy's death
    const copyTook = new Set<number>(); // finding 1006: those who took it as their own `dead` fact
    // OT3-817 (s718 on 991aa2e6): the real order leaves no `enabled` fact. Each character's Sotha_Alma
    // first writes `disable`, then A's speech writes `enable`, and capture.ts takes enable-after-disable
    // as "back to the world's state" and CLEARS the fact. So at the kill A held nothing and this branch
    // never ran. A character also holds the copy when the ref is one a script of the cell Enables and
    // their world shows it now; B, whose own `disabled` fact still hides her, does not.
    const enableTarget = this.scriptEnableTarget?.(cellKey, ref.key) === true;
    const copyHeld = (p: Player | undefined): boolean => {
      if (p === undefined) return false;
      const f = this.factsFor(p, cellKey)?.[ref.key];
      if (layer(f, 'enabled') && f?.t !== 'disabled') return true;
      return enableTarget && this.refPresentFor(p, cellKey, ref.key);
    };
    const inBase = !phased && player.system === true && this.phaseCapture !== undefined && this.refInBase(cellKey, ref.key);
    const copyKill = inBase && [finite(body.get('killerPlayerId')), ...(hitters ?? [])]
      .some((id) => id !== undefined && copyHeld(this.roster.get(id)));
    if (!phased && player.system === true && this.phaseCapture && (!inBase || copyKill)) {
      const killerId = finite(body.get('killerPlayerId'));
      const hit = hitters ?? [];
      let n = 0, shared = false;
      const took: Player[] = [];
      // OT3-1472 (s1344 on 91d737a5): who sees the copy is read BEFORE any death is written. A party
      // follower sees the anchor's world, so once the anchor's `dead` fact was captured the ref was
      // already absent for the follower and they dropped out: the friend who landed the killing
      // blows on the anchor's Hircine aspect was no witness (no death on their screen, no OnDeath
      // judgement, so finding 066's quest.ondeath_not_own_world never named them).
      const sees = this.roster.inWorld().filter((p) => p.system !== true && p.bot !== true && actorStreamed(p) && !!p.charId && this.refPresentFor(p, cellKey, ref.key));
      // Finding 631: and so is whether a follower's own world has the copy too. Compared after the
      // anchor's `dead` fact was written, the friend's untouched fact no longer matched it: whenever
      // the leader had joined the server before the friend, the friend took no death and no OnDeath
      // of any quest-enabled actor the two of them killed (the Skaal's werewolves, the hunters...).
      const notTheirs = new Set(sees.filter((p) => this.viewerOf(p, cellKey) !== p.charId && !this.ownWorldAgrees(p, cellKey, ref.key)));
      // Finding 1006: and so is whose world holds a copy the base holds as well: a follower's view is the anchor's,
      // and after the anchor's `dead` fact it held none, so the friend saw no death and took neither count nor OnDeath.
      const holds = new Set(inBase ? sees.filter(copyHeld) : sees);
      // A viewer of someone else's world whose own world never held the copy (finding 066) is shown
      // the death but takes no fact of it: the death is the world owner's.
      const shownOnly: Player[] = [];
      const spared: Player[] = [];
      // OT3-1637 (finding 163): THE COPY'S DEATH IS ITS OWNERS'. Two friends NOT in a party share one
      // phase while their facts agree (TR_MHAttack: both enabled the same 8 fabricants). Every witness
      // took the `dead` fact of A's kill while only A's tally counted it (OT3-319), so a split of the
      // "kill 4 of each" left both under 4 with nothing left to kill: stranded. As for a storied death
      // (OT3-783/812), only the kill's owners (fighters, their party; every witness of a death no human
      // fought) take the fact; a bystander's world keeps the copy, stood up again (OT3-803 revive).
      const deathFor = { recordId: deadRecord ?? '', cellKey, ...(killerId !== undefined ? { killerId } : {}), refKey: ref.key,
        ...(this.combatOf.get(ref.key) !== undefined ? { foe: this.combatOf.get(ref.key)! } : {}), ...(hit.length ? { hitters: hit } : {}) };
      const copyOwners = this.killOwnerIds && deadRecord ? this.killOwnerIds(deathFor, sees) : undefined;
      for (const p of sees) {
        if (!holds.has(p)) continue;
        // Finding 693: in sight, or its killer. A hitter who has fallen and respawned elsewhere is neither:
        // their engine runs no OnDeath for it, so the death would only take the boss from them.
        if (!(p.id === killerId || cellsVisible(p.cellKey, cellKey))) continue;
        if (copyOwners && !copyOwners.has(p.id)) { spared.push(p); log('info', 'phase.copy_death_bystander', { cellKey, refKey: ref.key, name: p.name }); continue; }
        if (notTheirs.has(p)) { shownOnly.push(p); continue; }
        // OT3-814: the hide the write queues waits for the death to be shown (set before the write).
        const shown = `${p.charId}|${cellKey}|${ref.key}`;
        if (this.deathShown.size > 256) for (const [k, t] of this.deathShown) if (t <= Date.now()) this.deathShown.delete(k);
        this.deathShown.set(shown, Date.now() + WorldState.DEATH_SHOW_MS);
        const v = this.phaseCapture.capture({ kind: 'death', origin: 'effect', cellKey, refKey: ref.key, args: {}, fromId: player.id,
          system: false, causerCharId: p.charId, derived: true });
        if (v === 'captured') { n++; took.push(p); copyTook.add(p.id); } else this.deathShown.delete(shown);
        if (v === 'world') shared = true; // no quest's: whoever sees the copy is told by the shared death below
      }
      // Finding 1955: a friend whose own story keeps him (finding 1180) stands in the leader's world here. If he is dead in that
      // one, they see him fall there as well: told nothing, he went on standing on their screen beside the leader.
      shownOnly.push(...spared.filter((p) => { const world = this.viewerOf(p, cellKey); return world !== p.charId && took.some((o) => o.charId === world); }));
      if (n > 0) {
        phased = true;
        log('info', 'phase.phase_copy_death', { cellKey, refKey: ref.key, recordId: deadRecord ?? null, chars: n, names: took.map((p) => p.name) });
        // OT3-814 (s723 on c3e811ae): THE CHARACTERS WHO TAKE A PHASE COPY'S DEATH SEE IT DIE. Their new
        // `dead` fact makes the ref absent from their phase, so the relay below (skipped: phased) and
        // refPresentFor gave them nothing but the fact's hide: no death on their engine, so the body's
        // client-class OnDeath (skaalwere1-6Script: WerewolfDead, BM_SkaalAttack 20) never ran. Each is
        // sent the peer's ActorDeath directly (a bystander's under enforce with `mute`, OT3-672), and the
        // hide waits DEATH_SHOW_MS (sendDeadHide): a disabled ref's local script does not run. They are
        // this death's witnesses in the tally below (kill count, OnDeath credit), as a variant's phase is.
        const out = lToJs(body) as Record<string, JsLike>;
        const alt = this.deathMuteAlt(cellKey, ref.key, body, out, this.combatOf.get(ref.key), hitters, copyTook);
        for (const p of took.concat(shownOnly)) {
          copyDeathSeen.add(p.id);
          p.peer.sendEvent('ActorDeath', alt && alt.to(p) ? alt.body : out);
        }
        // s718 on 846a5381: the peer holds ONE object for the ref, and it was still the corpse of A's
        // fight: when B's own quest enabled her, that dead object was tagged into B's phase (OnDeath
        // muted, forced greeting blocked, local script held). The death is A's fact now (it hides her
        // from A), so the peer stands its copy up again (the OT3-634 resurrect, re-sent until it
        // answers), and the ended fight's greeting record is forgotten.
        if (ref.kind === 'ref') {
          this.seedCopyCorpse(cellKey, ref.key, took.map((p) => p.charId), deadRecord, fellAt(body)); // finding 780: before the revive
          this.noteReviveDue(cellKey, ref.key);
          this.flushRevives(cellKey);
        }
        this.onPhaseCopyDeath?.(cellKey, ref.key);
      } else if (!inBase && !shared && ref.kind === 'ref') {
        // Finding 1063: NOBODY'S WORLD HOLDS THE COPY ANY MORE. A friend's second blow at the leader's spriggan (CO_10) landed as they were
        // shown their own world again, where she was dead already. The shared world never had her, so this is no death of its: filed there,
        // she lay dead for two game hours for every stranger whose quest shows her. The simulator's one body stands up again.
        phased = true;
        log('info', 'phase.copy_death_nobodys', { cellKey, refKey: ref.key, recordId: deadRecord ?? null });
        this.noteReviveDue(cellKey, ref.key);
        this.flushRevives(cellKey);
        this.onPhaseCopyDeath?.(cellKey, ref.key);
      }
    }
    // OT3-799 (s712 on a8e57a07): A SCRIPT KILL OF A QUEST CARRIER PAYS ITS KILLER. Dandras dies by his
    // greeting's SetHealth 0 on A's client: a captured script kill, so the death is A's `dead` fact
    // and nothing else (no death row, no shared death), so questLoot.onDead never ran and his body,
    // out of A's phase, refused A's take of the contract (absent_in_phase). The characters whose fact
    // on the ref is now `dead` are owed its quest items at once and the body leaves their screens,
    // as for a private kill (OT3-758); a second report pays nothing (questLoot keeps the ledger).
    if (phased && deadRecord !== undefined) this.payCapturedDeath(cellKey, ref.key, deadRecord, 'death');
    // OT3-269: a licensed fight with a story actor forks into the killer's phase (phase/fork.ts)
    // and an unlicensed blow is vetoed on the peer, so a story actor no longer dies here at the
    // hands of a player; any other death of it is an ordinary content death.
    const respawns = body.get('respawns') === true;
    // OT3-270: a unique actor's shared death resets for the world (the credited keep it dead).
    const unique = !phased && !respawns && ref.key.startsWith('c:');
    // Finding 985: or one that respawns and that a character's quest counts one by one (the clan war's
    // vampires, VampKills). It is the counting that makes it a quest's, not a stage: an Ordinator respawns too.
    // Finding 638: or that a quest's script sets on another (the plaza guards of TR_MHAttack). Both come back after 72 h for whose it was, too.
    const counted = !phased && respawns && ref.key.startsWith('c:') && deadRecord !== undefined
      && (this.countsForCharacter?.(deadRecord) === true || this.setOnByScript?.(deadRecord) === true);
    const storied = counted || (unique && this.storyRelevant?.(cellKey, ref.key, deadRecord) === true);
    // Finding 2538: SOMEBODY PEACEFUL WHOM NOBODY FOUGHT (a caravaner, a smith; a player's blow makes a copy of their own) is no
    // open-world mob: back as soon as a quest's person, not away from everybody for up to three days. A creature's Fight is never told: as before.
    const killedBy = finite(body.get('killerPlayerId')), fought = this.combatOf.get(ref.key);
    const peaceful = !phased && unique && !storied && deadRecord !== undefined && (this.sharedAi.get(ref.key)?.fight ?? TALK_HOSTILE_FIGHT) < TALK_HOSTILE_FIGHT
      && this.unfought?.({ recordId: deadRecord, cellKey, refKey: ref.key, ...(killedBy !== undefined ? { killerId: killedBy } : {}),
        ...(fought !== undefined ? { foe: fought } : {}), ...(hitters ? { hitters } : {}) }) === true;
    // OT3-641: an ordinary content actor that comes back anyway (Respawn-flagged, or an open-world
    // mob) is `paced`: sooner in a busy cell. Not a named actor (the content table's unique list),
    // not a quest item's carrier, not one whose record the holder did not name: those keep 72 h.
    // OT3-664: a runtime actor the holder says a levelled list rolled (not a summon or a script's
    // PlaceAt: those it cannot tell apart from the net id alone) is paced too, and re-rolled on
    // the holder when its death is forgotten (liveDeaths -> ActorReroll).
    const lev = !phased && ref.key.startsWith('n:') && body.get('lev') === true;
    const paced = !phased && !storied && !peaceful && (lev || (ref.key.startsWith('c:') && (respawns || unique))) && deadRecord !== undefined
      && !this.uniqueActors.has(deadRecord) && (this.questItemsCarriedBy?.(deadRecord) ?? []).length === 0;
    if (!phased) this.noteRaised(cellKey, ref.key, undefined, false);
    if (!phased) deaths[ref.key] = { deathNo, atH: nowH, ...(respawns ? { respawns: true } : {}),
      ...(storied || peaceful ? { reset: true } : unique ? { openWorld: true } : {}), ...(paced ? { paced: true } : {}), ...(lev ? { lev: true } : {}) };
    if (!phased) metrics.actorDeathsShared.inc({ kind: deathKind(ref.key, deaths[ref.key]!) });
    const row = phased ? undefined : doc.containers[ref.key];
    if (row && traderToBody(row)) log('info', 'world.trader_body', { cellKey, key: ref.key, stacks: row.items.length }); // finding 788
    if (!phased) this.noteRefWriter(cellKey, ref.key, 'death', player, finite(body.get('killerPlayerId')));
    this.cells.markDirty(cellKey);
    // A corpse follows nobody: a restarted peer replayed the claim and stood the companion up.
    this.followedBy.delete(ref.key);
    this.followWaiters.delete(ref.key); // a corpse is free for nobody
    const foe = this.combatOf.get(ref.key); // OT3-319: who it was fighting is a fighter of its death
    if (!phased) this.noteKillers(cellKey, ref.key, [...(hitters ?? []), foe]); // OT3-641: no respawn on top of them
    if (!phased) this.noteDeathSpot(cellKey, ref.key, body); // finding 1145
    this.combatOf.delete(ref.key);
    this.alsoFights.delete(ref.key);
    this.chaseOf.delete(ref.key);
    this.fightToldBy.delete(ref.key);
    delete doc.follows?.[ref.key];
    if (!phased) {
      const out = lToJs(body) as Record<string, JsLike>;
      boundHitPos(out); // finding 2905
      this.relayActor(cellKey, player.id, 'ActorDeath', out, ref.key, cellKey, this.deathMuteAlt(cellKey, ref.key, body, out, foe, hitters));
    }
    // Shared kill tally. Counted for EVERY death that names a record, not only
    // player-attributed ones: vanilla `GetDeadCount` counts deaths of a record regardless
    // of cause, and quest gates depend on that. An NPC finished off by a guard, a trap, a
    // fall or another creature still has to satisfy "kill the smugglers", so gating this
    // on killerPlayerId would silently strand co-op quests. killerPlayerId stays as
    // optional attribution for logs and future per-player stats.
    const killer = finite(body.get('killerPlayerId'));
    const killedRecordId = str(body.get('killedRecordId'), MAX_RECORD_ID);
    // Phase 3 public economy: in a world that resets by construction, a named NPC is an
    // infinite loot faucet. Killing Vivec with twenty strangers stays a spectacle; it is
    // just not a payday. The corpse is stripped for EVERYONE in the cell (an event, not a
    // per-player view) so no client can opt out of the rule by ignoring it.
    if (this.noDrop && killedRecordId && this.uniqueActors.has(killedRecordId.toLowerCase())) {
      // OT3-278: QUEST ITEMS STAY ON THE BODY. The strip is against minting artifacts, not
      // against the note or key a quest needs from this NPC; `keep` names them (the content
      // table's short list) so every engine's strip leaves them.
      // Integration: with the generated list (~290 ids on retail) the whole set no longer fits
      // MAX_STRIP_KEEP, so this actor's own quest items (questCarriers) go first.
      const carried = this.questItemsCarriedBy?.(killedRecordId) ?? [];
      const keep = [...new Set([...carried, ...this.questItems])].slice(0, MAX_STRIP_KEEP);
      this.relayActor(cellKey, -1, 'ActorStripLoot', { ...objRefToJs(ref), cellKey, reason: 'unique', ...(keep.length ? { keep } : {}) }, ref.key);
      // The canonical corpse is empty too. The holder snapshots the fresh corpse before its own
      // strip lands, and that first open became the contents: the next looter's ContainerState
      // recreated every unique the strip had removed. A seed already here keeps its quest items;
      // one still to come is filtered to them on arrival (`stripped`).
      const had = doc.containers[ref.key];
      const kept = (had?.items ?? []).filter((i) => this.questItems.has(i.id.toLowerCase())).map((i) => ({ ...i }));
      doc.containers[ref.key] = { items: kept, stateSeq: (had?.stateSeq ?? 0) + 1, origin: kept.map((i) => ({ ...i })), ...(had ? {} : { stripped: true as const }) };
      log('info', 'world.unique_no_drop', { refId: killedRecordId, cellKey });
    }
    if (killedRecordId) {
      // The world tally is the PEER's GetDeadCount (it runs the world's scripts). A human's is
      // their own (OT3-51): the killer's, plus every human who saw it die -- an unattributed
      // death (a guard, a fall) still counts for whoever was there, as vanilla counts it for its
      // one player. Someone across the map who never saw it keeps their quest step open.
      // OT3-319: a death a human killer is named for counts for the killer, their party and
      // whoever fought it (tallyCredit); a bystander is not counted (OT3-1452: observe too).
      const count = this.cells.bumpKill(killedRecordId);
      const witnesses: number[] = [];
      // OT3-783: the witnesses whose kill this is (the set whose GetDeadCount was bumped). Only they
      // hold the storied death as a `dead` fact (fork.ts sharedDeath): a bystander the tally
      // refused kept the actor dead for good with no count, and their own quest was stranded
      // (s713: B held both goblin warchiefs dead, stage 40 for ever). Every witness when
      // per-character tallies are off.
      const credited: number[] = [];
      for (const p of this.roster.inWorld()) {
        // OT3-267: a human whose phase lacks the actor neither saw it die nor gets credit for it.
        // Finding 1506: nor has a character in creation, who runs these actors on their own page and is not told (actorStreamed).
        const inPhase = actorStreamed(p) && (copyDeathSeen.has(p.id) || this.refPresentFor(p, cellKey, ref.key)); // OT3-814: they saw it die
        const witness = !p.system && !p.bot && inPhase && (p.id === killer || cellsVisible(p.cellKey, cellKey));
        if (witness) witnesses.push(p.id);
        if (witness && !this.charKills) credited.push(p.id);
        if (p.system || !this.charKills) {
          if (p.system || inPhase) p.peer.sendEvent('WorldKillCount', { refId: killedRecordId, count, ...objRefToJs(ref) });
          continue;
        }
        if (p.bot || !inPhase || (p.id !== killer && !cellsVisible(p.cellKey, cellKey))) continue;
        // OT3-319: a "kill N of X" gate (GetDeadCount, a Dead dialogue filter) is the killer's
        // and their party's, not every stranger's in sight -- unless nobody human killed it.
        if (this.tallyCredit && !this.tallyCredit(p, { recordId: killedRecordId.toLowerCase(), cellKey, refKey: ref.key,
          ...(killer !== undefined ? { killerId: killer } : {}), ...(foe !== undefined ? { foe } : {}), ...(hitters ? { hitters } : {}) })) {
          p.peer.sendEvent('KillNotCounted', objRefToJs(ref)); // finding 1465: their engine sees the fall too
          continue;
        }
        credited.push(p.id);
        p.peer.sendEvent('WorldKillCount', { refId: killedRecordId, count: this.tallyKill(p, cellKey, ref.key, killedRecordId), ...objRefToJs(ref) });
      }
      const kill = { recordId: killedRecordId.toLowerCase(), cellKey, ...(killer !== undefined ? { killerId: killer } : {}),
        refKey: ref.key, ...(foe !== undefined ? { foe } : {}), ...(hitters ? { hitters } : {}) };
      // OT3-812 (s716 on c3e811ae): THE STORIED DEATH IS ITS OWNERS'. Under killEffectCheck "observe"
      // the tally counts a bystander (that count is the trust check's observation), so `credited`
      // held every witness, and sharedDeath wrote B the `dead` fact and owed B Barilzar's band for
      // A's kill: B never met a standing Barilzar. The fact and its quest loot go to the kill's
      // owners only (killeffects.deathOwners: fighters, party, hitters; every witness when no human
      // fought it), in every mode. Read before onKill, which forgets the actor's recent fights.
      const owners = storied && this.killOwnerIds
        ? this.killOwnerIds(kill, credited.map((id) => this.roster.get(id)).filter((p): p is Player => p !== undefined))
        : undefined;
      const storiedCredit = owners ? credited.filter((id) => owners.has(id)) : credited;
      // Finding 2263: nobody fought it, and these keep a storied dead for their own story. What killed him may stand there still: they wait as in 2450.
      const kept = this.unfought?.(kill) === true ? witnesses.filter((id) => storied && !storiedCredit.includes(id)) : undefined;
      // OT3-292: before onKill, which forgets the actor's recent fights (the OnDeath credit reads them).
      this.onDeathCredit?.(cellKey, objRefToJs(ref), witnesses, copyTook.size > 0 ? { ...kill, took: copyTook } : kill);
      this.onKill?.({ ...kill, witnesses });
      const by = storied ? this.onSharedUniqueDeath?.(cellKey, ref.key, storiedCredit, killedRecordId, respawns) : undefined;
      if (!phased && deaths[ref.key] && ref.key.startsWith('c:')) { // finding 1470: who may have to stand up again, and whose body it is
        deaths[ref.key]!.rec = killedRecordId.toLowerCase();
        if (by?.length) {
          deaths[ref.key]!.by = by.slice(0, MAX_HITTERS); // finding 1847: a whole world may have fought him
          const fell = fellAt(body);
          if (fell) deaths[ref.key]!.fell = fell; // finding 1720: kept, a restart may lie in between
          this.clearBody(by, cellKey, ref.key); // a body of his earlier life is not theirs any more
        }
        // Finding 2450: not from `by`: who has him dead already (he stood up for the one they follow, and they killed him again) is not in it.
        const mates = kept?.flatMap((id) => this.roster.get(id)?.charId || []) ?? this.stoodBy?.(storiedCredit.map((id) => this.roster.get(id)?.charId ?? ''), cellKey) ?? [];
        if (mates.length > 0) deaths[ref.key]!.mates = mates.slice(0, MAX_HITTERS);
        // ... and his quest things are not on his body for them: they are to be had from him alive, or once at a kill of their own.
        const his = kept?.length ? this.questItemsCarriedBy?.(killedRecordId.toLowerCase()) ?? [] : [];
        if (his.length > 0) for (const c of mates) ((deaths[ref.key]!.paid ??= {})[c] ??= []).push(...his);
        const host = mates.find((c) => { const m = this.roster.activeForChar(c); return m !== undefined && this.ownRoom?.(m) === true; });
        if (host !== undefined) deaths[ref.key]!.host = host;
        this.noteFellNow(cellKey, ref.key);
      }
      // OT3-270: phase-relevant / story only; OT3-783: credited only; OT3-812: owners only
      log('info', 'world.kill', { refId: killedRecordId, count, by: killer !== undefined ? player.name : 'unattributed' });
    }
  }

  /** OT3-672: the relay's per-recipient body for a death's bystanders under killEffectCheck =
   *  "enforce": the same ActorDeath with `mute` (actors.lua MP_ActorDeath mutes OnDeath instead of
   *  lifting it). Undefined when nobody is muted. */
  private deathMuteAlt(cellKey: string, refKey: string, body: LTable, out: Record<string, JsLike>, foe: number | undefined,
    hitters: number[] | undefined, took?: ReadonlySet<number>): { body: JsLike; to: (p: Player) => boolean } | undefined {
    if (!this.deathBystanders) return undefined;
    const recordId = str(body.get('killedRecordId'), MAX_RECORD_ID)?.toLowerCase();
    if (!recordId) return undefined;
    const killer = finite(body.get('killerPlayerId'));
    const viewers: Player[] = [];
    for (const p of this.roster.inWorld()) if (p.system !== true && this.hears(p, cellKey)) viewers.push(p);
    if (viewers.length === 0) return undefined;
    const kill = { recordId, cellKey, refKey, ...(killer !== undefined ? { killerId: killer } : {}),
      ...(foe !== undefined ? { foe } : {}), ...(hitters ? { hitters } : {}), ...(took ? { took } : {}) };
    const mute = new Set([...(this.deathPages?.(kill, viewers) ?? []), ...(this.deathBystanders(kill, viewers) ?? [])]);
    if (mute.size === 0) return undefined;
    log('info', 'world.death_muted', { cellKey, refKey, refId: recordId, muted: mute.size });
    return { body: { ...out, mute: true }, to: (p) => mute.has(p.id) };
  }

  // ActorMoveBatch (binary 0x0200): validate holder+epoch, relay the raw payload
  // cell-scoped (excluding the holder). Synchronous: the holder/epoch reads are in-memory,
  // and enqueueing put the 20 Hz NPC stream behind every DB-awaiting op on the mutation
  // chain (one cold cell read stalled it for everyone).
  handleActorMoveBatch(player: Player, payload: Buffer): void {
    let epoch: number;
    try {
      epoch = peekActorMoveBatchEpoch(payload);
    } catch (err) {
      log('warn', 'actor.bad_batch', { from: player.name, error: String(err) });
      return;
    }
    // OT3-267: a PHASE-TAGGED batch carries its tag-set id in the epoch's high byte (PROTOCOL.md
    // "Phase-tagged actor batches"). Only read as such when the full value names no cell, so a
    // live epoch of 2^24 or more still works untagged exactly as before.
    let tagId = 0;
    if ((epoch >>> 24) !== 0 && this.authority.cellOfEpoch(epoch) === undefined
      && this.authority.cellOfEpoch(epoch & 0xffffff) !== undefined) {
      tagId = epoch >>> 24;
      epoch &= 0xffffff;
    }
    // The epoch names the cell (authority.ts cellOfEpoch): the peer streams every cell it
    // anchors, not only the one its avatar stands in.
    const cellKey = this.authority.cellOfEpoch(epoch) ?? player.cellKey;
    if (!cellKey || this.authority.holderOf(cellKey) !== player.id) {
      // The anti-cheat chokepoint: only the cell's holder may author its actors. Counted
      // (not just dropped) so forgery is VISIBLE — a modified client trying to move
      // everyone's NPCs shows up in /metrics instead of failing silently.
      metrics.actorBatchRejected.inc({ reason: cellKey ? 'not_holder' : 'no_cell' });
      this.noteRelay('rejected', `${cellKey ?? '?'}:${cellKey ? 'not_holder' : 'no_cell'}`);
      return;
    }
    if (this.authority.currentEpoch(cellKey) !== epoch) {
      metrics.actorBatchRejected.inc({ reason: 'stale_epoch' });
      this.noteRelay('rejected', `${cellKey}:stale_epoch`);
      return;
    }
    // A tag-set id the server never gave out for this cell is never relayed: its recipients are
    // unknown, and an untagged guess would show a phase-only actor to every phase.
    let tagKeys: readonly string[] | undefined;
    if (tagId !== 0) {
      tagKeys = this.phaseStream.tagSet(cellKey, tagId);
      if (!tagKeys) {
        metrics.actorBatchRejected.inc({ reason: 'unknown_tag_set' });
        this.noteRelay('rejected', `${cellKey}:unknown_tag_set`);
        return;
      }
      // Clients never see the tag: the relayed payload carries the plain epoch. One copy per
      // batch, still serialised once for the whole fan-out.
      payload = Buffer.from(payload);
      payload.writeUInt32LE(epoch >>> 0, 0);
    }
    // Liveness: this holder is demonstrably doing the job. Recorded only for ACCEPTED
    // frames, so a stale-epoch sender cannot keep a dead cell looking alive.
    this.authority.noteActorFrame(cellKey);
    this.noteRelay('accepted', cellKey);
    // Counted per (cell, tag set): the peer sends one batch of each per frame, so a shared
    // counter would pin the 1-in-20 ref sample and the stride phase to one of them.
    const batchKey = tagId === 0 ? cellKey : `${cellKey}#${tagId}`;
    const batchNo = (this.actorBatchNo.get(batchKey) ?? 0) + 1;
    this.actorBatchNo.set(batchKey, batchNo);
    // #364: remember WHICH refs the holder streams as actors (one frame in twenty: the set
    // changes on the minute, the stream runs at 20 Hz), so an object op on one is refused.
    // Only the 8-byte refs are read; the poses stay undecoded (#271).
    if (batchNo % 20 === 1) {
      const seen = this.actorRefs.get(cellKey) ?? new Map<string, number>();
      const count = payload.readUInt8(4);
      const nowMs = Date.now();
      for (let i = 0, off = 5; i < count; i++, off += 28) {
        const key = contentRefKey(payload.readUInt32LE(off), payload.readInt32LE(off + 4));
        seen.set(key, nowMs);
        const spot = this.askedSpots.size > 0 ? this.askedSpots.get(key) : undefined;
        if (!spot) continue;
        const { x, y, z } = unpackMove(payload.subarray(off + 8, off + 28));
        if ([x, y, z].every((c) => Number.isFinite(c) && Math.abs(c) <= MAX_ABS_COORD)) {
          const copies = (tagKeys ?? []).filter((phase) => this.variants.get(cellKey, key, phase) !== undefined);
          for (const phase of copies.length > 0 ? copies : [BASE_PHASE]) spot.at.set(phase, { x, y, z });
        }
      }
      this.actorRefs.set(cellKey, seen);
      if (tagKeys) this.noteEscortPoses(cellKey, tagKeys, payload); // finding 745
    }
    // Distance is only comparable between exterior cells (same reason as pose interest
    // management); interiors keep the flat cell-granular stream. Measured from the STREAMED
    // cell's centre, not the holder's pose: the peer's dummy is parked wherever it last
    // walked, so measuring from it put the NPCs in a player's own cell at the far rate.
    const c = this.interest ? parseExterior(cellKey) : null;
    const cx = c ? (c.x + 0.5) * 8192 : 0;
    const cy = c ? (c.y + 0.5) * 8192 : 0;
    // Finding 2688: whoever swings, bites or casts from this batch on, or is done with it. Those are never thinned.
    let use = c ? this.actorUse.get(batchKey) : undefined;
    if (c && !use) this.actorUse.set(batchKey, (use = new UseChanges()));
    const changed = use?.of(payload, batchNo);
    let parts: BatchParts | undefined;
    let blows: Buffer | undefined; // the frame with `changed` alone, for everybody who is not due and has nobody near
    // Serialized ONCE for the whole fan-out: unlike pose batches (whose entry list differs
    // per recipient), every peer gets byte-identical actor bytes, so re-enveloping per peer
    // was pure copying. Safe because the envelope seq is server-global, not per-connection.
    let frame: Buffer | undefined;
    // One number for the batch, whole or cut: nobody gets more than one frame of it (proto/envelope.ts, the count comes round).
    let seq: number | undefined;
    const pack = (body: Buffer): Buffer => packEnvelope(MSG_ACTOR_MOVE_BATCH, seq ??= nextBroadcastSeq(), body);
    const deliver = (p: Player): void => {
      if (p.id === player.id || !actorStreamed(p)) return; // OT3-278: chargen is a private view
      if (this.awaitsPeerPhase(player, p, cellKey)) { this.noteRelayTo('phaseWait', p, cellKey); return; } // OT3-829
      // LOD: a player across the cell does not need 15 Hz NPC updates. The recipient's own
      // cell is never strided or culled: those are the NPCs standing next to them.
      // OT3-280: beyond actorCullRadius nothing is sent. Actors have no leave-view signal, so
      // a cut stream freezes NPC puppets; that radius is set so none of this cell's NPCs can
      // be inside the client's draw range (actors processing range) out there, and the stream
      // resumes before one can be. A sim peer is never culled or strided (OT3-500): another
      // region's peer hearing this cell drives its border puppets of these actors from it.
      const due = this.streamReaches(p, c, cx, cy, cellKey, batchNo);
      if (due === 'no') return;
      let mine: Buffer;
      if (due === 'thinned') {
        const part = (parts ??= new BatchParts(payload, changed)).at(p.pose!.x, p.pose!.y);
        if (!part) return;
        mine = part === changed ? (blows ??= pack(cutBatch(payload, part))) : pack(cutBatch(payload, part));
      } else mine = frame ??= pack(payload);
      const ok = p.peer.sendBinaryFrame(MSG_ACTOR_MOVE_BATCH, mine);
      this.noteRelayTo(ok ? 'sent' : 'shed', p, p.cellKey);
    };
    // OT3-267: an untagged batch goes to everyone near, exactly as before. A tagged one goes only
    // to the near recipients whose phase key for THIS cell is in its tag set (and to near system
    // peers): the interest index keeps them grouped, so no non-matching recipient is visited.
    // OT3-268: a phase-only variant rides its [K] set's batch under its ORIGINAL's ref, unchanged.
    // OT3-500 BORDER PUPPETS. With 2+ regions the peer of the region NEXT to this cell has it
    // loaded too (its anchor's ring crosses the border) and, told nothing, ran its own AI on its
    // copy of every actor here: two simulators for one creature, which fought the other peer's
    // (non-canonical) avatar and walked into cells where it was then a duplicate. Every system peer
    // that HEARS the cell (it holds the cell or one next to it, `hears`) now gets the holder's
    // stream wherever its own dummy stands, and actors.lua puppets an actor on its first pose (AI
    // off, driven by the owner) -- the same path a browser takes. One region: the only peer is
    // the holder, which deliver() skips, so nothing changes.
    if (tagKeys) {
      this.roster.interest.inPhases(cellKey, tagKeys, deliver);
      this.roster.interest.systems((s) => {
        if (s.cellKey !== undefined && cellsVisible(s.cellKey, cellKey)) return; // inPhases saw it
        if (this.hears(s, cellKey)) deliver(s);
      });
      // OT3-274: viewers outside the set who watch a ghost of one of its actors get ONE copy per
      // subscription group, cut to their ghosts and addressed by ghost id (phase/ghosts.ts).
      const groups = this.ghosts.groupsFor(cellKey, tagId);
      if (groups) {
        for (const g of groups) {
          const ghost = ghostBatch(payload, g.gids);
          if (!ghost) continue;
          let gframe: Buffer | undefined;
          let gseq: number | undefined;
          const gpack = (body: Buffer): Buffer => packEnvelope(MSG_ACTOR_MOVE_BATCH, gseq ??= nextBroadcastSeq(), body);
          for (const p of g.players) {
            if (!actorStreamed(p)) continue;
            const due = this.streamReaches(p, c, cx, cy, cellKey, batchNo);
            if (due === 'no') continue;
            if (due === 'thinned') { // finding 2688, for a ghost too
              const part = (parts ??= new BatchParts(payload, changed)).at(p.pose!.x, p.pose!.y);
              const some = part && ghostBatch(cutBatch(payload, part), g.gids);
              if (some) p.peer.sendBinaryFrame(MSG_ACTOR_MOVE_BATCH, gpack(some));
              continue;
            }
            gframe ??= gpack(ghost);
            p.peer.sendBinaryFrame(MSG_ACTOR_MOVE_BATCH, gframe);
          }
        }
      }
    } else this.roster.interest.hearers(cellKey, (peer) => this.hears(peer, cellKey), deliver);
  }

  /** The actor stream's LOD/cull for one recipient: this batch goes to them whole ('due'), not at all ('no': too far),
   *  or it is one of those left out for them ('thinned': they get core/actorparts.ts BatchParts of it, finding 2688). */
  private streamReaches(p: Player, c: { x: number; y: number } | null, cx: number, cy: number, cellKey: string, batchNo: number): 'due' | 'thinned' | 'no' {
    if (!c || !p.pose || p.cellKey === cellKey || p.system === true) return 'due';
    const dx = p.pose.x - cx;
    const dy = p.pose.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 > (this.interest!.actorCullR2 ?? Infinity)) return 'no';
    const st = lodStride(d2, this.interest!);
    return st > 1 && (batchNo + p.id) % st !== 0 ? 'thinned' : 'due';
  }

  // ---------------------------------------------------------------- objects

  /**
   * Finding 059: A REFUSED DROP GOES BACK INTO THE PACK, AND THE SERVER SAID SO. The client placed
   * the item optimistically and, on ObjectSpawnRefused, moves it back into the inventory
   * (objects.lua MP_ObjectSpawnRefused). Its declarations then show the count fall and rise
   * again, and the rise had no credit: itemsource logged item.unexplained_increase against the
   * honest player (live, release 6: a new account's bread, refused by probation, 2026-12-01
   * 16:42). `drop` is a human's inventory drop; its return is credited as a client-side credit:
   * classification only, never serverCredit() (itemsource THE INVARIANT).
   * Since finding 2168 the record keeps what was refused, so the pack that has it again shows no
   * rise. Only a pack that overtook the drop took it off the record, and that much is credited.
   */
  private refuseDrop(player: Player, tempId: number, reason: string, drop?: { recordId: string; count: number; of: LTable }): void {
    player.peer.sendEvent('ObjectSpawnRefused', { tempId, ok: false, reason });
    if (!drop || player.system === true) return;
    this.keepRefused(player, drop.recordId, drop.count, drop.of); // finding 2168
    const n = Math.min(drop.count, this.overtaken(player, drop.recordId));
    if (n > 0) itemSources.credit(player, 'returned', drop.recordId, n, player.cellKey, Date.now(), true);
  }

  private async spawn(player: Player, body: LTable, waits: readonly LaneTake[] = [], mark?: LaidMark): Promise<void> {
    const tempId = finite(body.get('tempId'));
    // Finding 1528: a purse on the ground is one pile, gold_005 to gold_100 by its size, and its count is the money
    // (mwclass/misc.cpp createGold). In every pack and record it is gold_001: by the pile's name the pack held none,
    // and each drop of five gold or more was refused.
    const named = str(body.get('recordId'), MAX_RECORD_ID);
    const recordId = named !== undefined && /^gold_(005|010|025|100)$/i.test(named) ? GOLD : named;
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    const x = coord(body.get('x'));
    const y = coord(body.get('y'));
    const z = coord(body.get('z'));
    const rotZ = finite(body.get('rotZ'));
    const count = itemCount(body.get('count'), recordId);
    if (tempId === undefined || !recordId || !cellKey || x === undefined || y === undefined || z === undefined
      || rotZ === undefined || count === undefined) {
      this.invalid(player, 'ObjectSpawnRequest');
      return;
    }
    // You cannot drop what you do not have. `held === undefined` means we have no doc to
    // judge by, which is never treated as guilt.
    //
    // fromInventory distinguishes a DROP from a PLACEMENT. Without it this op is just
    // "put an object in the world", which scripts and tools use for things nobody carries
    // (s31 spawns a chest) — so conservation could only ever be counted, never enforced.
    // Gold is never a placement (backlog 82): no script or tool of a human's spawns a purse
    // on the ground, so a human's gold always came out of an inventory -- flag or no flag.
    const fromInventory = body.get('fromInventory') === true || (recordId === GOLD && !player.system);
    // The holder naming a runtime-spawned actor owns nothing of the kind and is not dropping
    // anything: the ownership ledger does not apply (and would flag the peer's account).
    const actor = body.get('actor') === true && player.system === true;
    if (body.get('actor') === true && !actor) {
      // A HUMAN'S SCRIPT WANTS AN ACTOR (backlog 214). PlaceAtPC from a GetPCSleep, OnActivate
      // or dialogue result runs on the player's client only, whose engine declined to build a
      // statue and asked instead. Not placed here: the HOLDER of the cell spawns it (its own
      // naming sweep then registers it as a net actor everyone sees) through the same
      // QuestSpawn replay the Staada rule used. Rate-capped per player: a modified client
      // could otherwise fill a cell with dremora one event at a time.
      // Where the asker could see (backlog 338): a script places an actor beside the player,
      // never across the map. And no more than a handful at once -- a levelled-list roll is
      // one body; a "count" of 10,000 dremora lords is not a script.
      if (!cellsVisible(player.cellKey, cellKey) || count > MAX_HUMAN_ACTOR_SPAWN_COUNT) {
        log('warn', 'object.actor_spawn_refused', { from: player.name, recordId, cellKey, at: player.cellKey ?? null, count });
        player.peer.sendEvent('ObjectSpawnRefused', { tempId, ok: false, reason: 'reach' });
        return;
      }
      const now = Date.now();
      const recent = (this.actorSpawnsBy.get(player.id) ?? []).filter((t) => now - t < 60_000);
      if (recent.length >= WorldState.MAX_ACTOR_SPAWNS_PER_MIN) {
        log('warn', 'object.actor_spawn_refused', { from: player.name, recordId, cellKey, inLastMinute: recent.length });
        player.peer.sendEvent('ObjectSpawnRefused', { tempId, ok: false, reason: 'rate' });
        return;
      }
      recent.push(now);
      this.actorSpawnsBy.set(player.id, recent);
      // OT3-109: N clients in the cell run the same local script, so one PlaceAtPC arrives N
      // times (each at its own PC). The first client's ask goes to the holder; ANOTHER client
      // asking for the same record in that cell within the window is that same spawn. The same
      // client asking again is its script really running twice (the rate cap governs that).
      // ponytail: keyed on record+cell; key on the script stage if two players ever really
      // trigger the same summon seconds apart.
      // OT3-278: a private spawn is one per requesting CHARACTER: no cross-player dedupe (two
      // sleepers in one inn get an assassin each), only the same client's double report.
      const isPrivate = this.privateScriptSpawns && player.system !== true;
      // Finding 637: nor inside a party for an actor the asker's quest counts: each friend's hunterScript
      // has added the hunter it asks for to its own `huntercount`.
      const dupWorld = this.countsForCharacter?.(recordId) === true ? player.charId : this.viewerOf(player, cellKey) ?? player.charId;
      const dupKey = isPrivate ? `${dupWorld}|${cellKey}|${recordId}` : `${cellKey}|${recordId}`;
      for (const [k, v] of this.recentScriptSpawns) if (now - v.at > WorldState.SCRIPT_SPAWN_DEDUPE_MS) this.recentScriptSpawns.delete(k);
      let first = this.recentScriptSpawns.get(dupKey);
      if (isPrivate && first && first.by !== player.id) { // finding 1777: it went with a friend who has parted from this world since
        const by = this.roster.get(first.by);
        if (by && by.charId !== player.charId && (this.viewerOf(by, cellKey) ?? by.charId) !== dupWorld) first = undefined;
      }
      const shared = isPrivate && first !== undefined && first.by !== player.id && this.shareSpawn(player.charId, first.ask); // finding 2119
      if (isPrivate && first && first.by !== player.id && !shared && !this.roster.get(first.by)) first = undefined; // finding 2170: it went with whoever has left the game since
      if (first && first.by !== player.id) {
        // Finding 704: the one body serves the party, but this friend's script has asked for the only
        // time it ever will: a target their own quest needs dead is owed to them as well.
        if (isPrivate) {
          this.noteOwedSpawn(player.charId, recordId.toLowerCase(), { cellKey, x, y, z });
          for (const [k, s] of this.privateSpawns) if (s.recordId === recordId.toLowerCase() && this.spawnShown(player, s.cellKey, k)) this.tellSentGreeting(player, s.cellKey, k); // finding 2120
        }
        log('debug', 'world.actor_spawn_deduped', { recordId, cellKey, by: player.name });
        return;
      }
      first ??= { at: now, by: player.id, ask: ++this.lastAsk };
      this.recentScriptSpawns.set(dupKey, first);
      // OT3-278: A CHARACTER IN CREATION SPAWNS INTO ITS OWN VIEW. Its opening runs on its own
      // engine (authorityEnter), so a script's PlaceAtPC there is that engine's to place, never
      // the holder's: forwarded to the peer it would put a chargen actor in everyone's town.
      if (player.inChargen === true && player.system !== true) {
        player.peer.sendEvent('QuestSpawn', { recordId, cellKey, x, y, z, count, forId: player.id });
        log('info', 'world.actor_spawn_private', { recordId, cellKey, by: player.name });
        return;
      }
      const holder = this.authority.holderOf(cellKey);
      if (holder === undefined && (this.outageHolds(cellKey, player) || (isPrivate && this.simExpected()))) { // OT3-278: the peer spawns it once it is back
        // Finding 889: the script asks once, and may have counted it (hunterScript: `huntercount`).
        if (isPrivate) this.notePrivateAsk(player, cellKey, recordId, count, { x, y, z }, undefined, first.ask);
        log('info', 'world.actor_spawn_unsimulated', { recordId, cellKey, by: player.name, count, kept: isPrivate });
        player.peer.sendEvent('ObjectSpawnRefused', { tempId, ok: false, reason: 'unsimulated' });
        return;
      }
      const to = (holder === undefined ? undefined : this.roster.get(holder)) ?? player; // no simulator: the asker's own engine
      if (isPrivate && to.system === true) {
        // Finding 120: tagged with its world's own key, not the phase key friends may share (or
        // none in an unphased cell, which met every avatar): only the avatars shown it meet it.
        // OT3-278: the holder names it back with `forId`; only an ask we forwarded is honoured.
        const phase = this.notePrivateAsk(player, cellKey, recordId, count, { x, y, z }, to.id, first.ask);
        to.peer.sendEvent('QuestSpawn', { recordId, cellKey, x, y, z, count, forId: player.id, private: true, phase });
        log('info', 'world.actor_spawn_private_forwarded', { recordId, cellKey, by: player.name, to: to.name, phase: phase ?? null });
        return;
      }
      to.peer.sendEvent('QuestSpawn', { recordId, cellKey, x, y, z, count, forId: player.id });
      log('info', 'world.actor_spawn_forwarded', { recordId, cellKey, by: player.name, to: to.name });
      return;
    }
    // OT3-560: A HUMAN PLACES ONLY WHERE THEY ARE. The actor ask above was reach-checked and
    // rate-capped, but a plain placement was neither: a modified client could litter any cell of
    // the world (and push honest drops out under the per-cell cap) from anywhere. A drop or a
    // script's PlaceAtPC lands beside the player, so the cell must be one they can see, and a
    // per-player rate bounds the rest.
    if (!player.system) {
      if (!cellsVisible(player.cellKey, cellKey) && !(fromInventory && this.sawCell(player, cellKey))) {
        log('warn', 'object.place_out_of_reach', { from: player.name, recordId, cellKey, at: player.cellKey ?? null });
        this.refuseDrop(player, tempId, 'reach', fromInventory ? { recordId, count, of: body } : undefined);
        return;
      }
      const now = Date.now();
      const recent = (this.placesBy.get(player.id) ?? []).filter((t) => now - t < 60_000);
      if (recent.length >= WorldState.MAX_HUMAN_PLACES_PER_MIN) {
        log('warn', 'object.place_rate', { from: player.name, recordId, cellKey, inLastMinute: recent.length });
        this.refuseDrop(player, tempId, 'rate', fromInventory ? { recordId, count, of: body } : undefined);
        return;
      }
      recent.push(now);
      if (this.placesBy.size > 4096) this.placesBy.clear();
      this.placesBy.set(player.id, recent);
    }
    // COUNTED, NOT REFUSED — and that is a measured decision, not caution.
    //
    // Refusing unowned spawns in the shared world was implemented and then backed out: this
    // op is the generic "place an object", not "drop an item from my inventory". Scripts and
    // tools legitimately spawn things nobody carries (s31 spawns a CHEST), so conservation
    // refused them and the scenario broke. The protocol has no way to tell a drop from a
    // placement, so enforcement needs a client change first — a distinct op, or a flag on the
    // request saying this came out of an inventory.
    //
    // Until then this is the signal, and it is a sharp one: a drop of something the sender
    // never declared has no innocent explanation for a real client.
    // A REFUSED DROP MUST SAY SO. Both refusals below used to return in silence: the client kept
    // the item in its world unnetted and unacknowledged, the player saw a drop that simply did
    // not happen, and the only test of this behaviour had to infer "refused" from a missing ack
    // inside a one-second window -- which on a slower box (the prod runner is a shared VPS) read a
    // GRANTED drop as refused and failed every multiplayer deploy since 2026-09-02. Named `reply`
    // so the Lua suite discovers these reasons and holds the client to wording each of them.
    const reply = (ok: boolean, reason: string) => ok
      ? player.peer.sendEvent('ObjectSpawnRefused', { tempId, ok, reason })
      : this.refuseDrop(player, tempId, reason, fromInventory && !actor ? { recordId, count, of: body } : undefined);
    // OT3-503 slice 7: a drop into an overflow copy of a hub cell would never be written.
    if (fromInventory && !player.system && this.cellCopy?.(cellKey)) { reply(false, 'hub_copy'); return; }
    // Finding 2240: nor in the two rooms of the opening: no page shows what the server keeps there, so it was gone at the next login.
    // During creation what is laid down stays on their own page, as before.
    if (fromInventory && !player.system && player.inChargen !== true && isChargenCell(cellKey)) { reply(false, 'refused'); return; }
    if (fromInventory && !player.system && !actor) { // finding 1500: a refused take's thing is not dropped either
      await takesElsewhere(player, waits);
      const lacks = count - (this.heldCount?.(player, recordId) ?? count);
      const short = lacks > 0 ? spendShort(player, `drop:${recordId}`, lacks) : 0;
      if (short > 0) { this.refuseDrop(player, tempId, 'unowned', { recordId, count: count - short, of: body }); return; } // (what that take did not bring is not theirs to keep)
    }
    // The world peer owns nothing and drops nothing: what it places is the world's (a missed
    // arrow, a creature's death drop, a scripted item, a named runtime actor). Never judged.
    const held = actor || player.system === true ? undefined : this.heldCount?.(player, recordId);
    // Finding 1761: a light ring of four Bloodmoon scripts. By name: other things worth nothing (a report to hand in, a key) matter.
    const effectOnly = !fromInventory && SCRIPT_LIGHTS.has(recordId.toLowerCase());
    // Finding 2519: the page tells nobody of a pickup in the rooms of the opening, so one laid down again within the quarter of a second before
    // the pack's growth is told was refused. It lies on their own page only, as everything there: answered, and not kept here (no record had it).
    if (held !== undefined && held < count && fromInventory && player.inChargen === true && isChargenCell(cellKey) && player.cellKey === cellKey) {
      if (held > 0) { this.debitAcquired?.(player, recordId, held); this.valueMoved?.(player, cellKey); }
      player.peer.sendEvent('ObjectSpawnAck', { tempId, netId: this.cells.allocNetId() });
      log('info', 'world.spawn_untold', { recordId, count, held, cellKey, by: player.name });
      return;
    }
    if (held !== undefined && held < count && !effectOnly) {
      metrics.unownedDrops.inc();
      this.moderationNote?.(player.accountKey, 'unowned_drop');
      log('warn', 'object.unowned_drop', {
        player: player.name, account: player.accountKey, recordId, count, held,
        fromInventory, refused: fromInventory && this.noDrop,
      });
      // REFUSABLE AT LAST — both blockers are gone, and it took both.
      //
      // fromInventory fixed the first false positive: this op is the generic "place an object",
      // which scripts and tools use for things nobody carries (s30/s31 spawn a CHEST), so
      // without it conservation refused legitimate placements.
      //
      // The second was a RACE, not a rule: a player who picks something up and drops it
      // immediately outruns their own 2 s inventory diff, so the server had not yet been told
      // they held it. PlayerItemAcquired now credits acquisitions per event and the oracle adds
      // them, so "you cannot drop what you do not have" is finally a question the server can
      // answer in time. That is what `refuseUnownedDrops` turns on.
      //
      // OFF BY DEFAULT, and that is deliberate rather than timid: the credit path is only as
      // complete as the client that reports it, and this repo has already backed this
      // enforcement out once. It stays a signal until the browser scenarios have exercised
      // every acquisition path against a real engine. Account-level containment (contained())
      // is unchanged and still the working defence in the meantime.
      if (this.refuseUnownedDrops && fromInventory) {
        metrics.unownedDropsRefused.inc();
        log('warn', 'object.unowned_drop_refused', {
          player: player.name, account: player.accountKey, recordId, count, held,
        });
        reply(false, 'unowned'); // no placement -- but SAY so (see reply above)
        return;
      }
    }
    if (fromInventory && !player.system && this.binding?.mayLeave(player.charId, recordId, 'drop') === false) {
      log('info', 'world.bound_drop_refused', { player: player.name, recordId });
      reply(false, 'bound');
      return;
    }
    if (this.contained(player)) {
      metrics.containedActions.inc({ action: 'drop' });
      log('warn', 'contain.drop_refused', { player: player.name, account: player.accountKey, recordId });
      reply(false, 'contained'); // no placement: nothing they declared reaches the shared world
      return;
    }
    // The drop is going ahead, so whatever credit backed it is now spent (see setInventoryDebit).
    const doc = await this.cells.get(cellKey);
    // Finding 330: never in a stronghold, where a drop is a display, not litter (the 2000 cap
    // below still bounds the cell, and refuses instead of deleting).
    if (!player.system && !actor && !this.ownedHome?.(cellKey)) {
      if (parseExterior(cellKey) !== null) this.expireLitter(doc, cellKey, player.accountKey, player);
      else if (!this.roomTakes(doc, cellKey, player.accountKey, fromInventory && !this.isOnly({ id: recordId }))) { // finding 2676
        log('info', 'world.room_full_for', { by: player.name, account: player.accountKey, cellKey, recordId });
        reply(false, 'cell_full');
        return;
      }
    }
    // Refused BEFORE the debit: a drop that is not going ahead must not spend the credit that
    // backed it, or the item is gone from the count and never appears on the ground.
    if (this.rowsIn(cellKey, doc, player) >= MAX_PLACED_PER_CELL) { // finding 2363: in a home, each world's own, and each account's
      log('warn', 'world.cell_full', { cellKey, by: player.name, cap: MAX_PLACED_PER_CELL });
      this.refuseDrop(player, tempId, 'cell_full', fromInventory && !actor ? { recordId, count, of: body } : undefined);
      return;
    }
    // The item's own state rides along, bounded: a number is a number, a soul is a record id.
    const stRaw = body.get('state'); const st = stRaw instanceof Map ? stRaw : undefined;
    let state: { condition?: number; charge?: number; soul?: string } = {};
    if (st) {
      const c = finite(st.get('condition')), ch = finite(st.get('charge')), soul = str(st.get('soul'), MAX_RECORD_ID);
      if (c !== undefined && c >= 0 && c <= 1e6) state.condition = c;
      if (ch !== undefined && ch >= 0 && ch <= 1e6) state.charge = ch;
      if (soul) state.soul = soul;
    }
    // OT3-965: a human's placement holds what the server's RECORD of their stack holds, never
    // just their word (core/dropstate.ts): a forged soul laundered through the world reached the
    // picker's record (OT3-961). Before the debit, which takes the stack this names.
    if (!player.system && !actor && this.dropState) state = this.dropState(player, recordId, state, fromInventory, count);
    if (fromInventory) this.debitAcquired?.(player, recordId, count, undefined, !player.system && !actor && this.dropState !== undefined);
    else if (!player.system && takeLeft(player, recordId, count)) this.saveOpenTakes?.(player); // finding 2411: the debit does it for the pack's own
    // A runtime-spawned ACTOR the holder is naming (levelled-list creature, script spawn).
    // Holder-only by construction: a client's actor placement would be a body it can then
    // steer nowhere; the flag is carried so every client builds an actor, not an item.
    const netId = this.cells.allocNetId();
    // OT3-278: the holder naming a private spawn it made for `forId` (one we forwarded).
    let owner: { id: number; charId: string; tag?: string; by?: string; also?: string[]; ask?: number; k?: string; last?: boolean } | undefined = actor ? this.takePrivateAsk(finite(body.get('forId')), cellKey, recordId) : undefined;
    const asker = owner && (owner.by ?? owner.charId), askKey = owner?.k, askLast = owner?.last === true;
    if (owner && this.roster.activeForChar(asker!)?.inWorld !== true) owner.id = this.passOn(owner)?.id ?? owner.id; // finding 2170: gone before it stood
    // OT3-805: a summon of a phase-tagged actor stands in its summoner's phases (actors.lua).
    let phases = actor && !owner ? spawnPhasesOf(body) : undefined;
    // Finding 121 (OT3-1063): a summon of a PRIVATE spawn inherits its `own:<world>` tag (finding
    // 120). No viewer's phase is that key, so as a phase spawn it was shown to nobody, its owner
    // included: an invisible attacker. It is private to that world, like its summoner (peer only,
    // and only for a world that has a private spawn live).
    const ownKey = player.system === true ? phases?.find((k) => k.startsWith('own:')) : undefined;
    if (ownKey !== undefined) {
      const every = [...this.privateSpawns.values()].filter((s) => WorldState.tagOf(s) === ownKey), near = every.filter((s) => cellsVisible(s.cellKey, cellKey)), all = near.length ? near : every, live = all[0];
      const rest = phases!.filter((k) => !k.startsWith('own:'));
      phases = rest.length > 0 ? rest : undefined;
      if (live) { // which of them called it up is not said: it is whose they all are (finding 2170)
        const also = live.also?.filter((c) => all.every((s) => s.also?.includes(c) === true));
        owner = { id: live.ownerId, charId: live.charId, ...(live.tag !== undefined ? { tag: live.tag } : {}), ...(live.by !== undefined && all.every((s) => s.by === live.by) ? { by: live.by } : {}), ...(also?.length ? { also } : {}) };
      }
    }
    const placed = { netId, recordId, cellKey, x, y, z, rotZ, count, byId: player.id, ...(player.system ? {} : { byAccount: player.accountKey }), ...(actor ? { actor: true, engine: this.engineOf(player) } : {}), ...(Object.keys(state).length ? { state } : {}),
      ...(owner ? { owner: { charId: owner.charId, at: Date.now(), ...(owner.tag !== undefined ? { tag: owner.tag } : {}), ...(owner.by !== undefined ? { by: owner.by } : {}), ...(owner.also ? { also: [...owner.also] } : {}), ...(owner.k !== undefined ? { k: owner.k } : {}) } } : {}), ...(phases ? { phases } : {}),
      ...(fromInventory && !player.system && !actor ? this.dropMarks(player, recordId, count) : {}) };
    doc.placed[netRefKey(netId)] = placed;
    if (mark && !actor) noteLaid(player, netRefKey(netId), mark); // finding 2980
    if (!player.system && !actor && this.ownedHome?.(cellKey)) { // finding 2363
      const home = this.homeThingsApart ? this.homeView(player, cellKey).charId : player.charId;
      (doc.homes ??= {})[netRefKey(netId)] = home;
      if (home !== player.charId) (doc.homesBy ??= {})[netRefKey(netId)] = player.charId;
    }
    this.cells.markDirty(cellKey, NO_COPIES);
    // Ack first: the requester is in the cell-scoped broadcast set, and per-connection
    // WS FIFO guarantees it maps tempId->netId before its own ObjectPlace arrives. Before the tags too: a
    // simulator that does not know the name yet drops a SpawnOwn for it (finding 2550).
    player.peer.sendEvent('ObjectSpawnAck', { tempId, netId });
    if (owner) {
      this.privateSpawns.set(netRefKey(netId), { cellKey, charId: owner.charId, ownerId: owner.id, at: Date.now(), recordId: recordId.toLowerCase(),
        ...(owner.tag !== undefined ? { tag: owner.tag } : {}), ...(owner.by !== undefined ? { by: owner.by } : {}), ...(owner.also ? { also: owner.also } : {}), ...(owner.ask !== undefined ? { ask: owner.ask } : {}) });
      if (ownKey === undefined) this.noteOwedSpawn(asker!, recordId.toLowerCase(), { cellKey, x, y, z }); // finding 481; not its summons
      else doc.placed[netRefKey(netId)]!.owner!.summon = true; // finding 903
      metrics.privateSpawns.inc({ result: 'placed' });
      this.reconcileOwnTags(); // finding 120: its world's avatars meet it from now
    }
    if (phases) { // finding 777
      const worlds = new Set(this.roster.inWorld().filter((p) => p.system !== true && cellsVisible(p.cellKey, cellKey) && phases.includes(this.avatarPhaseKey(p, cellKey) ?? BASE_PHASE)).map((p) => this.viewerOf(p, cellKey) ?? p.charId));
      this.summonWorlds.set(netRefKey(netId), { cellKey, worlds });
      this.reconcileOwnTags(); // whom it is shown to, and taken from when they part
    }
    if (fromInventory && !player.system) this.valueMoved?.(player, cellKey); // OT3-278: debited above
    const wire = wireRow(placed);
    // A private spawn is shown to its owner's world only (them, party members following them);
    // OT3-805: a phase spawn to the viewers of its phases only.
    this.relayCell(cellKey, 'ObjectPlace', wire, owner ? (p) => p.system !== true && (this.spawnShown(p, cellKey, netRefKey(netId)) !== true || this.petsShown.get(p.id)?.has(netRefKey(netId)) === true) // finding 774: told above
      : phases ? (p) => p.system !== true && (!phases.includes(this.avatarPhaseKey(p, cellKey) ?? BASE_PHASE) || this.petsShown.get(p.id)?.has(netRefKey(netId)) === true)
      : this.homesApart(cellKey) ? (p) => { // finding 2363
        if (!this.seesAtHome(p, doc, cellKey, netRefKey(netId))) return true;
        if (laidDown(placed)) this.homeShown.get(p.id)?.get(cellKey)?.nets.add(netId); // never what is everybody's: it stays when they part
        return false;
      } : undefined);
    if (owner) for (const p of this.roster.inWorld()) if (cellsVisible(p.cellKey, cellKey) && this.spawnShown(p, cellKey, netRefKey(netId)) === true) this.tellSentGreeting(p, cellKey, netRefKey(netId)); // finding 2120
    log('info', 'world.spawn', { netId, recordId, cellKey, by: player.name, ...(phases ? { phases } : {}) });
    if (asker !== undefined) await this.askStands(cellKey, asker, askKey, askLast); // finding 2528
  }

  static readonly LITTER_EXPIRED_TEXT = msg('srv.litter.expired');
  private readonly litterWarnAt = new Map<string, number>();

  private readonly roomSaid = new Map<string, number>(); // cell -> the hundreds already said (world.room_filling)
  /** Finding 2676: A ROOM REFUSES WHAT IS TOO MUCH AND KEEPS WHAT LIES THERE. In the original a house in town is a store for a whole
   *  game; here the hundred-and-first thing threw out the cheapest. `byHand`: laid down by a player, and no thing of a quest nor one of
   *  its kind. The others (a script's too) have as much room again, which no honest game fills: all scripts of the game together lay
   *  down four rings and some lights. No more than that: a few accounts must not be able to fill a room for the rest.
   *  At 500 in all, whoever has their share of them (500 by the people who have things there, present or not) is refused, and the others
   *  still lay theirs down: nothing goes for it, the room grows a little, up to MAX_LITTER_PER_ROOM. So a few cannot fill a room against the rest. */
  private roomTakes(doc: CellDoc, cellKey: string, accountKey: string, byHand: boolean): boolean {
    const had = new Map<string, number>([[accountKey, 0]]);
    let all = 0;
    for (const p of Object.values(doc.placed)) if (laidDown(p)) { all++; had.set(p.byAccount!, (had.get(p.byAccount!) ?? 0) + 1); }
    const mine = had.get(accountKey)!, hundreds = Math.floor(all / 100);
    if (all < MAX_LITTER_PER_ROOM - 300) this.roomSaid.delete(cellKey); // cleared up: said again the next time
    else if (hundreds > (this.roomSaid.get(cellKey) ?? 0)) { // for the staff, in time (PLAYTEST-OPS)
      this.roomSaid.set(cellKey, hundreds);
      log('warn', 'world.room_filling', { cellKey, things: all, cap: MAX_LITTER_PER_ROOM, people: [...had.values()].filter((n) => n > 0).length, most: [...had].sort((a, b) => b[1] - a[1]).slice(0, 3) });
    }
    if (!byHand) return mine < 2 * MAX_LITTER_PER_ACCOUNT;
    return mine < MAX_LITTER_PER_ACCOUNT && all < MAX_LITTER_PER_ROOM && (all < MAX_LITTER_PER_CELL || mine < Math.max(1, MAX_LITTER_PER_CELL / had.size));
  }

  // OT3-167: make room for one more human drop. Oldest = lowest netId (allocNetId is monotonic).
  private expireLitter(doc: CellDoc, cellKey: string, accountKey: string, dropper?: Player): void {
    let ownExpired = 0;
    // Finding 2361: of one account's drops the CHEAPEST goes first, the oldest of those that are worth the same: a hundred
    // bottles threw away the sword that was laid down first. What has no price or is worth nothing (papers, keys), and what there is one of, goes last.
    const worth = new Map<string, number>();
    const litter = Object.entries(doc.placed)
      .filter(([, p]) => p.byAccount !== undefined && (p as { actor?: boolean }).actor !== true);
    for (const [k, p] of litter) { // finding 2769: a filled gem is worth its soul (as boughtWith counts one), not the empty gem's price
      const base = this.itemValue?.(p.recordId) || Infinity;
      worth.set(k, this.isOnly({ id: p.recordId }) ? Infinity : (p.state?.soul ? Math.max(base, 3 * base * base) : base) * Math.max(1, p.count));
    }
    litter.sort(([i, a], [j, b]) => { const x = worth.get(i)!, y = worth.get(j)!; return x === y ? a.netId - b.netId : x < y ? -1 : 1; });
    // OT3-1063 finding 653: a full CELL makes room from the account with the most drops there (a tie: whose
    // first to go is older). By age alone, a few players with a hundred bottles each
    // threw away the one thing somebody else had laid down.
    const piles = new Map<string, typeof litter>(); // each account's, in the order they go
    for (const e of litter) { const k = e[1].byAccount!; const l = piles.get(k); if (l) l.push(e); else piles.set(k, [e]); }
    const mine = piles.get(accountKey) ?? [];
    const expire = mine.splice(0, Math.max(0, mine.length - MAX_LITTER_PER_ACCOUNT + 1));
    for (let over = litter.length - expire.length - MAX_LITTER_PER_CELL + 1; over > 0; over--) {
      let most = mine;
      for (const l of piles.values()) if (l.length > most.length || (l.length === most.length && l.length > 0 && l[0]![1].netId < most[0]![1].netId)) most = l;
      expire.push(most.shift()!);
    }
    for (const [key, p] of expire) {
      delete doc.placed[key];
      delete doc.moved[key];
      delete doc.locks[key];
      delete doc.unlocked?.[key];
      delete doc.traps?.[key];
      delete doc.disarmed?.[key];
      delete doc.doors[key];
      delete doc.containers[key];
      delete doc.stuckArrows?.[key];
      this.relayCell(cellKey, 'ObjectDelete', { net: p.netId, cellKey, byId: 0 });
      log('info', 'world.litter_expired', { cellKey, netId: p.netId, recordId: p.recordId, account: p.byAccount });
      if (p.byAccount === accountKey) ownExpired++;
    }
    // OT3-449: tell the dropper that drops are transient, at most once a minute so a full cell
    // does not turn every drop into a notice.
    if (dropper && ownExpired > 0) {
      const now = Date.now();
      if (now - (this.litterWarnAt.get(accountKey) ?? 0) > 60_000) {
        this.litterWarnAt.set(accountKey, now);
        dropper.peer.sendEvent('ChatMessage', serverLine(WorldState.LITTER_EXPIRED_TEXT));
      }
    }
    if (expire.length) this.cells.markDirty(cellKey);
  }

  // Loads the doc and parses the union; drops ops addressing tombstoned objects.
  /** Finding 1501: WHAT WAS DONE JUST BEFORE THE DOOR IS HEARD BEHIND IT. A thing taken, put away or dropped, and then a door:
   *  at once, or while the line was dead (then it is said again in the first minute back, from the room they stand in by now).
   *  The cell just left, for a few seconds, and the one the line died in. */
  private sawCell(player: Player, cellKey: string): boolean {
    const now = Date.now();
    return (now - (player.cellChangedAt ?? 0) <= LEFT_CELL_MS && player.prevCellKey !== undefined && cellsVisible(player.prevCellKey, cellKey))
      || ((player.replaysUntil ?? 0) > now && player.replayCell !== undefined && cellsVisible(player.replayCell, cellKey));
  }

  private async docAndRef(
    player: Player, body: LTable, name: string,
  ): Promise<{ doc: CellDoc; ref: ObjRef; cellKey: string } | undefined> {
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    if (!ref || !cellKey) {
      this.invalid(player, name);
      return undefined;
    }
    // REACH. The actor family checks holder+epoch; this family checked NOTHING, so any authed
    // client could delete, move, lock or unlock any object in any cell in the world, from
    // anywhere, persisted (delete writes a permanent tombstone). Holder+epoch is the wrong
    // instrument here — object edits are authored by ordinary players in their own cell, not
    // by the authority holder — but PROXIMITY is exactly right and already the rule every
    // relay uses: you may edit what you could see. The sim peer is exempt: it legitimately
    // acts on cells it does not stand in (anchored interiors), and it is server-run.
    // THE FARE. A travel service moves the player and closes its window in the same breath,
    // and the strider's purse delta goes out one frame after the cell change -- from a cell
    // the player is no longer near. The merchant purse op alone may name the cell just left.
    const fare = name === 'ContainerOpRequest' && body.get('op') === 'gold' && cellKey === player.prevCellKey;
    // NO REACH GATE FOR ENABLE/DISABLE (backlog 213/218). Scripts toggle FAR cells as a matter
    // of course -- Startup disables a hundred quest refs across Vvardenfell, a dialogue result
    // enables Dagoth Gares in a cave the player has never seen -- and the client reports the
    // OBJECT's cell, not its own. Abuse buys little: an unlock or a delete is loot, a disable
    // is a hidden statue, and the peer's window still wins over a contrary human write.
    // ...but not ANY key (backlog 337): cells.get creates and persists a doc for whatever it
    // is handed, so a far exterior must be well-formed inside the world's bounds, and a
    // session names no more than MAX_FAR_ENABLE_CELLS distinct far cells. An interior needs
    // no prior visit (backlog 384): a quest enable into a never-visited interior is the
    // ordinary case, and refusing it left the enable on one client only.
    // Finding 2002: a take the game made before the ask (a window was open, the book's own window, a shelf) is in the pack already, and is
    // said again after a dead line, from wherever they have walked to meanwhile.
    const inPack = name === 'ObjectTakeRequest' && body.get('native') === true;
    const again = inPack && (player.replaysUntil ?? 0) > Date.now();
    const farOk = name === 'ObjectEnabled' && (player.system === true || this.farEnableAllowed(player, cellKey, body.get('enabled') === false));
    if (!player.system && !fare && !farOk && !cellsVisible(player.cellKey, cellKey) && !((name === 'ContainerOpRequest' || name === 'BarterDone' || inPack) && this.sawCell(player, cellKey))) {
      log('warn', 'object.out_of_reach', { from: player.name, name, at: player.cellKey ?? null, cellKey });
      return undefined;
    }
    const doc = await this.cells.get(cellKey);
    // OT3-1063 finding 650: A SPAWNED OBJECT IS TOUCHED IN THE CELL THAT HOLDS IT. "Only its placer"
    // (mayAlter) was asked of the cell the sender named, and an id that cell does not hold passed as
    // "already gone, nothing to grief". Every client resolves a net id wherever it stands, so naming
    // a neighbouring cell removed, moved, locked or hid anybody's drop (or a quest's spawned actor)
    // on every screen around and on the peer; and a row stored for an id not given out yet waited for
    // that later object. Gone from here = nothing to do: no row, no relay. (A take answers 'gone'.)
    if (!player.system && ref.kind === 'net' && NET_HERE_ONLY.has(name) && doc.placed[ref.key] === undefined) {
      metrics.wireChecks.inc({ check: 'net_not_here', result: 'refused' });
      log('debug', 'object.net_not_here', { from: player.name, name, cellKey, key: ref.key });
      return undefined;
    }
    // Finding 2363: nor what lies in somebody else's world. (A take answers 'gone', a chest's op 'refused'.)
    if (!player.system && ref.kind === 'net' && name !== 'ObjectTakeRequest' && !this.seesAtHome(player, doc, cellKey, ref.key)) {
      log('debug', 'object.other_home', { from: player.name, name, cellKey, key: ref.key });
      return undefined;
    }
    // #364: WHAT A HUMAN MAY TOUCH. An actor the holder streams is not an object (deleting
    // Caius, "taking" a guard); and a loose object the server knows the position of (spawned
    // or moved) must be within reach of the player's last pose -- exterior neighbours
    // included, since exterior coordinates are world coordinates. A content ref that was
    // never moved has no server-side position and keeps the cell-visibility rule alone.
    if (!player.system && (name === 'ObjectTakeRequest' || name === 'ObjectDelete' || name === 'ObjectMove' || name === 'ObjectLock')) {
      if (name !== 'ObjectLock' && this.isActorRef(cellKey, ref.key)) {
        log('warn', 'object.actor_ref', { from: player.name, name, cellKey, key: ref.key });
        this.moderationNote?.(player.accountKey, 'actor_ref');
        return undefined;
      }
      const at = doc.placed[ref.key] ?? doc.moved[ref.key];
      const pose = player.pose;
      if (at && pose && (cellKey === player.cellKey || parseExterior(cellKey) !== null)) {
        const dx = at.x - pose.x, dy = at.y - pose.y, dz = at.z - pose.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        // OT3-1063 (005): a take or an unlock past the hand's reach is Telekinesis's, up to its
        // reach: a dropped or spawned item lifted with it was refused and the player flagged.
        const telekinetic = (name === 'ObjectTakeRequest' || name === 'ObjectLock')
          && d2 > OBJECT_REACH * OBJECT_REACH && d2 <= LOOSE_TELEKINESIS_REACH * LOOSE_TELEKINESIS_REACH;
        if (telekinetic || (again && d2 > OBJECT_REACH * OBJECT_REACH)) {
          metrics.wireChecks.inc({ check: 'reach', result: 'observed' });
          log('info', 'object.telekinetic_reach', { from: player.name, name, cellKey, key: ref.key, dist: Math.round(Math.sqrt(d2)) });
        } else if (d2 > OBJECT_REACH * OBJECT_REACH) {
          log('warn', 'object.out_of_reach', { from: player.name, name, cellKey, key: ref.key, dist: Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz)) });
          this.moderationNote?.(player.accountKey, 'object_reach');
          return undefined;
        }
      }
    }
    // OT3-278 (wire F3): THE SAME REACH FOR WHAT THE GAME FILES PLACED, and for containers and
    // doors. A content ref that never moved has the pose the files gave it (ref-positions.json).
    // Graded: within REACH_NEAR is a hand's reach plus lag; up to REACH_FAR is what Telekinesis
    // allows (vanilla tops out near 50 ft, a custom spell at 100 ft = ~2200 units), counted as
    // observed and let through; past that the claim is refused under 'enforce'.
    if (!player.system && this.reachCheck !== 'off' && !fare && cellsVisible(player.cellKey, cellKey) && REACH_CHECKED.has(name)
      && doc.placed[ref.key] === undefined && doc.moved[ref.key] === undefined && ref.kind === 'ref') {
      const at = this.contentRefPos?.(cellKey, ref.key);
      const pose = player.pose;
      if (at && pose && !this.tradingIn(player, name, cellKey) && !this.scriptsHand(name, cellKey, ref.key, body) && (cellKey === player.cellKey || parseExterior(cellKey) !== null)) {
        const d = Math.sqrt((at.x - pose.x) ** 2 + (at.y - pose.y) ** 2 + (at.z - pose.z) ** 2);
        if (d > REACH_NEAR) {
          const refuse = this.reachCheck === 'enforce' && d > REACH_FAR && !again;
          metrics.wireChecks.inc({ check: 'reach', result: refuse ? 'refused' : 'observed' });
          log(refuse ? 'warn' : 'info', 'object.content_out_of_reach', { from: player.name, name, cellKey, key: ref.key, dist: Math.round(d), refused: refuse });
          if (refuse) { this.moderationNote?.(player.accountKey, 'object_reach'); return undefined; }
        }
      }
    }
    // A take has to be told about a dead object, not silently dropped: the client suppressed
    // its own pickup and is waiting for an answer.
    if (name !== 'ObjectDelete' && name !== 'ObjectTakeRequest' && doc.deleted.includes(ref.key))
      return undefined; // dead object
    return { doc, ref, cellKey };
  }

  /** OT3-1063 finding 908: a container a SCRIPT changed, reported by the player's engine wherever the
   *  player stands (Fargoth fills the stump while they watch from the lighthouse). What it holds and
   *  what went in cost nobody anything; a take is one only where a quest does move items. */
  private scriptsHand(name: string, cellKey: string, refKey: string, body: LTable): boolean {
    if (body.get('script') !== true) return false;
    return name === 'ContainerOpen' || (name === 'ContainerOpRequest'
      && (body.get('op') === 'put' || this.phaseCapture?.relevant(cellKey, refKey) === true));
  }

  /** OT3-1063 finding 901: a trader sells from their own crates and shelves, wherever the content files
   *  stand them (Arrille's crates are 5400 units off, outside the walls). Whoever talks to somebody in this cell, or has
   *  just closed a trade there, may be buying from one: their hand reaches nothing. */
  private tradingIn(player: Player, name: string, cellKey: string): boolean {
    if (!(name.startsWith('Container') || name === 'ObjectTakeRequest') || cellKey !== player.cellKey) return false;
    const bd = player.lastBarter;
    return (player.lastTalkKey !== undefined && this.talkingTo?.(player.lastTalkKey, player.id) === true)
      || (bd?.cellKey === cellKey && Date.now() - bd.at <= BARTER_PAIR_MS);
  }

  private farEnableAllowed(player: Player, cellKey: string, hiding: boolean): boolean {
    if (cellsVisible(player.cellKey, cellKey)) return true;
    const ext = parseExterior(cellKey);
    if (ext && (Math.abs(ext.x) > MAX_FAR_CELL_COORD || Math.abs(ext.y) > MAX_FAR_CELL_COORD)) return false;
    if (hiding && !this.farDisableAllowed(player)) return false;
    // THE BUDGET IS FOR CELLS THAT WOULD BE NEW. What it guards (backlog 337) is get()
    // minting and persisting a doc for any key it is handed. A cell that already has a doc
    // costs nothing to write to, and charging it spent the whole budget in the first second:
    // the client's own Startup toggles a hundred refs across Vvardenfell on every load, into
    // cells the peer's Startup has already written. A later quest enable or disable into a
    // genuinely far cell was then refused, the peer's world kept the old state, and the
    // avatar walked through (or into) something the player's world did not have.
    if (this.cells.has(cellKey)) return true;
    const far = (player.farEnableCells ??= new Set());
    if (!far.has(cellKey) && far.size >= MAX_FAR_ENABLE_CELLS) return false;
    far.add(cellKey);
    return true;
  }

  // The disable half of the far-enable gate (backlog 368): free through the world-load burst,
  // then a rate cap. A refusal is a moderation signal, not a protocol error -- the client's
  // own copy keeps whatever its scripts decided, exactly as an out-of-reach op does.
  private farDisableAllowed(player: Player): boolean {
    const now = Date.now();
    const total = (player.farDisableTotal ?? 0) + 1;
    player.farDisableTotal = total;
    if (total <= FAR_DISABLE_FREE) return true;
    const at = (player.farDisablesAt ??= []);
    while (at.length > 0 && now - at[0]! > FAR_DISABLE_WINDOW_MS) at.shift();
    if (at.length >= MAX_FAR_DISABLES_PER_WINDOW) {
      log('warn', 'object.far_disable_capped', { from: player.name, account: player.accountKey, total });
      metrics.rateLimited.inc({ budget: 'far_disable' });
      this.moderationNote?.(player.accountKey, 'far_disable');
      return false;
    }
    at.push(now);
    return true;
  }

  private async delete(player: Player, body: LTable): Promise<void> {
    const got = await this.docAndRef(player, body, 'ObjectDelete');
    if (!got) return;
    const { doc, ref, cellKey } = got;
    if (!this.mayAlter(player, doc, ref, cellKey, 'ObjectDelete')) return;
    // A deleted spawned object drops its placed entry AND leaves a tombstone; all
    // per-object state dies with it. Idempotent: re-deletes change nothing.
    delete doc.placed[ref.key];
    delete doc.moved[ref.key];
    delete doc.locks[ref.key];
    delete doc.unlocked?.[ref.key];
    delete doc.traps?.[ref.key];
    delete doc.disarmed?.[ref.key];
    delete doc.doors[ref.key];
    delete doc.containers[ref.key];
    delete doc.stuckArrows?.[ref.key];
    forgetHome(doc, ref.key);
    this.forgetNet(doc, ref.key);
    if (!doc.deleted.includes(ref.key)) this.tombstone(doc, ref.key, cellKey, player.name);
    this.cells.markDirty(cellKey);
    this.relayCell(cellKey, 'ObjectDelete', { ...objRefToJs(ref), cellKey, byId: player.id });
  }

  // PICKING UP A WORLD ITEM IS A REQUEST, NOT AN ANNOUNCEMENT.
  //
  // ObjectDelete is how a pickup used to travel: the client moved the item into its inventory
  // natively and told everyone afterwards, and delete() accepts that idempotently ("re-deletes
  // change nothing"). Two players activating the same item therefore BOTH kept it -- the second
  // delete was a silent no-op on a tombstone, but both clients had already taken the item
  // locally. A duplication race in the most ordinary interaction in the game.
  //
  // Containers were never like this: ContainerOpRequest asks, the server answers, and the
  // losing side of a race is told 'gone'. This is the same shape for loose items. The client's
  // activation handler suppresses the native take and waits for the Result; on ok it runs the
  // real ActionTake (so theft detection and everything else in that path still happens), on
  // 'gone' it does nothing and the relayed ObjectDelete removes the item from its view.
  private async take(player: Player, body: LTable, was?: { id: string; n: number; ahead: number }): Promise<void> {
    const opId = finite(body.get('opId'));
    if (opId === undefined) {
      this.invalid(player, 'ObjectTakeRequest');
      return;
    }
    const reply = (ok: boolean, reason?: string) => {
      player.peer.sendEvent('ObjectTakeResult', { opId, ok, ...(reason ? { reason } : {}) });
      if (!ok && !player.system) this.saidNo.note(player.charId, body); // finding 2515
      if (!was) return;
      if (ok) { takeDecided(player, body); return; }
      const told = Math.min(was.n, declaredAheadOf(player, was.id) - was.ahead);
      if (told > 0) this.takeBack?.(player, was.id, told); // a pack told since the ask has it on the record
      this.undoAcquired(player, was.id, was.n);
      this.refusedStays(player, was.id, was.n, true, was.n - takeDecided(player, body));
    };
    const got = await this.docAndRef(player, body, 'ObjectTakeRequest');
    if (!got) {
      reply(false, 'unreachable'); // out of reach or unaddressable -- never leave a client waiting
      return;
    }
    if (player.takesClosed) { // finding 915: the session ended while this waited: it did not happen
      if (was) { this.markInv?.(player, was.id); if (!player.system) this.saidNo.note(player.charId, body); } // findings 2163, 2515: the page had it in its pack already
      return;
    }
    const { doc, ref, cellKey } = got;
    if (this.phaseRefused(player, 'ObjectTakeRequest', cellKey, ref.key)) { reply(false, PHASE_REFUSED); return; } // OT3-267
    if (!player.system && this.cellCopy?.(cellKey)) { reply(false, 'hub_copy'); return; } // OT3-503: an overflow copy
    // A spawned object's truth is doc.placed (backlog 318): gone from there = gone, no
    // tombstone needed or written. Content refs are tombstoned, and when the cell cannot
    // hold another the take is REFUSED rather than answered ok and forgotten on reload --
    // an ok that does not persist is the loot duping on every reload.
    if (doc.deleted.includes(ref.key) || (ref.kind === 'net' && (!(ref.key in doc.placed) || !this.seesAtHome(player, doc, cellKey, ref.key)))
      || (!player.system && doc.taken?.[ref.key]?.includes(player.charId))) {
      reply(false, 'gone'); // the losing racer, or a stale client view
      return;
    }
    // OT3-165: a placed content item -- Fargoth's ring, a quest note, an artifact on its
    // stand -- is there once PER CHARACTER. A human's take is recorded against their
    // character and answered to them alone: nobody else's copy goes, so a griefer camping
    // the spot denies no one. Spawned (net) objects and the peer's takes stay shared.
    // Finding 397: except their OWN drop. A guest's drop is not refused (it is one shared world
    // object, not the owner's copy), so refusing its take stranded it: the owner gets not_yours.
    const ownDrop = ref.kind === 'net' && doc.placed[ref.key]?.byAccount === player.accountKey;
    if (!player.system && !ownDrop && this.viewAs?.(player, cellKey)?.readOnly) {
      reply(false, 'guest'); // OT3-198: a stronghold guest may look, not take
      return;
    }
    // OT3-1063 finding 330: a stronghold is its builder's (OT3-422), but a drop is one shared world
    // object. What a player left there (a trophy on a shelf) is taken back by its dropper only:
    // a passer-by or a co-builder taking it emptied the owner's display.
    if (!player.system && ref.kind === 'net' && this.ownedHome?.(cellKey)) {
      const p = doc.placed[ref.key];
      // Finding 2363: in their own world the owner takes what a guest left there; a guest takes back their own.
      if (p !== undefined && laidDown(p) && p.byAccount !== player.accountKey && !(this.homeThingsApart && this.homeView(player, cellKey).charId === player.charId)) {
        log('info', 'world.home_drop_not_yours', { player: player.name, cellKey, netId: p.netId, recordId: p.recordId });
        reply(false, 'not_yours');
        return;
      }
    }
    // OT3-272: a content ref hidden in the taker's world (a note only someone else's quest
    // placed, one their own quest removed) is not theirs to take. Enabled by their fact: it is.
    if (ref.kind === 'ref' && !player.system && refHiddenFor(cellKey, doc.enabled?.[ref.key], this.factsFor(player, cellKey)?.[ref.key])) {
      metrics.phaseRefused.inc({ event: 'ObjectTakeRequest' });
      reply(false, PHASE_REFUSED);
      return;
    }
    const placed = ref.kind === 'net' ? doc.placed[ref.key] : undefined;
    const rule = player.system ? undefined : placed ? this.keptClickOf?.(placed.recordId) : this.keptClick?.(ref.key);
    if (rule && ref.kind === 'ref' && body.get('native') === true
      && (rule.from ? this.stageAt !== undefined && this.stageAt(player.charId, rule.from.quest) < rule.from.took : !rule.asks)) {
      // Picked up past its script, with a window open: the page takes the copy out of the pack again. Written down, returnKept
      // would put the thing back while the copy stayed: a new one at every visit.
      log('info', 'world.kept_click_native_refused', { player: player.name, cellKey, key: ref.key });
      reply(false);
      return;
    }
    const kept = body.get('native') === true ? undefined : rule;
    if (kept && !kept.from && !kept.asks) { // finding 2411: its script answers the click, and it stays
      player.questTriggerAt = Date.now();
      reply(true);
      return;
    }
    // Finding 2412: too early: its script does nothing with the click. No answer either: the page forgets an unanswered click,
    // and a refusal would put a line on the screen that the game does not have.
    if (kept?.from && this.stageAt && this.stageAt(player.charId, kept.from.quest) < kept.from.stage) return;
    if (ref.kind === 'ref' && !player.system) {
      let total = 0;
      let mine = 0;
      for (const ids of Object.values(doc.taken ?? {})) {
        total += ids.length;
        if (ids.includes(player.charId)) mine++;
      }
      if (mine >= MAX_TAKEN_PER_CHAR_PER_CELL || total >= MAX_TAKEN_PER_CELL) {
        log('warn', 'world.takes_full', { cellKey, by: player.name, mine, total });
        reply(false, 'cell_full');
        return;
      }
      ((doc.taken ??= {})[ref.key] ??= []).push(player.charId);
      this.cells.markDirty(cellKey, NO_COPIES);
      const rs = this.contentRefSoul?.(ref.key);
      this.openContentTake(player, body, cellKey, ref.key, kept?.asks, rs && { soul: rs.soul }); // finding 915: in the commit below
      this.valueMoved?.(player, cellKey); // OT3-278: the record is client-claimed: no credit here
      player.questTriggerAt = Date.now();
      this.creditContentPickup(player, body, cellKey, ref.key);
      // OT3-974: a gem the content files fill (a CELL ref's XSOL) holds that soul on the picker's
      // engine; the server knows it from the table, as it knows a dropped gem's from its
      // placement (OT3-961), and credits it the same way. Without it the declaration that
      // shows the filled gem never takes the soul (the client's word), and the record, the
      // avatar's copy, a trade and the relog all held it empty.
      if (rs) notePickedSoul(player, rs.id, rs.soul);
      reply(true); // the client runs the real take; nothing to relay
      return;
    }
    if (ref.kind === 'ref' && !this.tombstone(doc, ref.key, cellKey, player.name)) {
      reply(false, 'cell_full');
      return;
    }
    // First to ask wins. Exactly what delete() does, plus an answer.
    const placedObj = doc.placed[ref.key];
    if (placedObj) itemSources.credit(player, 'pickup', placedObj.recordId, placedObj.count, cellKey); // OT3-278
    if (placedObj?.state?.soul && !player.system) notePickedSoul(player, placedObj.recordId, placedObj.state.soul, Date.now(), true); // OT3-961
    if (placedObj?.stolen && !player.system) this.takeMarks(player, placedObj.recordId, placedObj.count, placedObj.stolen); // OT3-1689
    delete doc.placed[ref.key];
    delete doc.moved[ref.key];
    delete doc.locks[ref.key];
    delete doc.unlocked?.[ref.key];
    delete doc.traps?.[ref.key];
    delete doc.disarmed?.[ref.key];
    delete doc.doors[ref.key];
    const copies = doc.containers[ref.key]?.views ? undefined : NO_COPIES;
    delete doc.containers[ref.key];
    delete doc.stuckArrows?.[ref.key];
    forgetHome(doc, ref.key);
    this.forgetNet(doc, ref.key);
    this.cells.markDirty(cellKey, copies);
    const base = !player.system && placedObj ? this.packCount?.(player, placedObj.recordId) ?? 0 : 0;
    if (!player.system) this.valueMoved?.(player, cellKey, placedObj ? { id: placedObj.recordId, n: placedObj.count, pickup: true, ...(body.get('native') === true ? isLaid(player, ref.key) ? { since: spendSinceLaid(player, ref.key, placedObj.count) } : {} : { asked: true as const }), // findings 2518, 2980
      ...(placedObj.state ? { states: [{ n: placedObj.count, ...placedObj.state }] } : {}) } : undefined); // OT3-278; finding 2768: in the state it lay there in
    if (!player.system && placedObj && body.get('native') === true) this.broughtByTake(player, placedObj.recordId, placedObj.count); // finding 2517
    if (!player.system && placedObj && body.get('native') !== true) // finding 915 (behind its own credit: finding 1500)
      openTake(player, { id: placedObj.recordId, n: placedObj.count, base, at: Date.now(), ...(placedObj.state ? { st: { ...placedObj.state } } : {}) });
    if (!player.system) player.questTriggerAt = Date.now(); // a pickup runs OnPCAdd (quests.ts guestWriteUnbacked)
    reply(true);
    this.relayCell(cellKey, 'ObjectDelete', { ...objRefToJs(ref), cellKey, byId: player.id });
  }

  // Finding 915: until the client shows the item, the take can still be taken back (opentakes.ts). `native`:
  // the item was in the pack before the ask (a book window's Take, the cursor, a shelf purchase).
  private openContentTake(player: Player, body: LTable, cellKey: string, refKey: string, asks?: KeptClick['asks'], st?: OpenTake['st']): void {
    const id = str(body.get('itemId'), MAX_RECORD_ID);
    if (!id) return;
    const n = body.get('n') === undefined ? 1 : itemCount(body.get('n'), id.toLowerCase());
    if (n === undefined) return;
    if (body.get('native') === true) {
      const bd = player.lastBarter, k = id.toLowerCase();
      if (bd?.got?.has(k)) (bd.shelf ??= new Map()).set(k, (bd.shelf.get(k) ?? 0) + n); // finding 2517
      return;
    }
    const unanswered = (): boolean => !!asks && (this.stageAt?.(player.charId, asks.quest) ?? asks.stage) < asks.stage;
    openTake(player, { id, n, base: this.packCount?.(player, id) ?? 0, at: Date.now(), ...this.takeAt(player.charId, cellKey, refKey),
      ...(asks && unanswered() ? { waits: unanswered } : {}), ...(st ? { st } : {}) }); // the stage there before the click (a friend's credit) answers nothing
    this.saveOpenTakes?.(player);
  }

  /** Finding 915: a login after the server was killed (opentakes.ts resumeTakes). */
  resumeOpenTakes(player: Player, saved: readonly SavedTake[], inv: readonly { id: string; n: number }[]): void {
    saved = saved.filter((t) => t.c); // (a dropped pile's: playerstore.ts, before the Welcome)
    const undone = resumeTakes(player.charId, saved.map((t) => ({ id: t.id, n: t.n, base: t.b, at: 0, ...(t.st ? { st: t.st } : {}), ...this.takeAt(player.charId, t.c, t.r) })), inv);
    if (!undone.length) return;
    log('info', 'state.open_takes_resumed', { player: player.name, undone });
    this.commitUndone(player, new Set(saved.map((t) => t.c)));
  }

  /** Finding 1559: a login after a restart: what the last session's end had taken back (opentakes.ts). */
  rememberUndone(player: Player, saved: readonly SavedTake[], inv: readonly { id: string; n: number }[]): void {
    rememberUndone(player.charId, saved.map((t) => ({ id: t.id, n: t.n, base: t.b, at: 0, ...(t.st ? { st: t.st } : {}), ...this.takeAt(player.charId, t.c, t.r) })), inv);
  }

  /** Finding 1500: pickups undone, with the record that no longer calls them open, in one write. An undo in a place nobody is in
   *  any more runs when its cell is loaded: written before that, a server killed later had the thing nowhere. */
  commitUndone(player: Player, cells: Iterable<string>): void {
    for (const cell of cells) void this.cells.get(cell).then(() => this.valueMoved?.(player, cell)).catch(() => {}); // (behind the undo's own get)
  }

  private takeAt(charId: string, cellKey: string, refKey: string): Pick<OpenTake, 'cell' | 'ref' | 'undo' | 'redo'> {
    let want = true; // finding 1500: the last word counts: an undo that waited for its cell came after the page's own report
    const file = (taken: boolean): void => {
      want = taken;
      const change = (doc: CellDoc): void => {
        const list = (doc.taken?.[refKey] ?? []).filter((c) => c !== charId);
        if (want) list.push(charId);
        if (list.length) (doc.taken ??= {})[refKey] = list; else if (doc.taken) delete doc.taken[refKey];
        this.cells.markDirty(cellKey, NO_COPIES);
      };
      const now = this.cells.getCached(cellKey);
      if (now) change(now); else void this.cells.get(cellKey).then(change).catch(() => {});
    };
    return { cell: cellKey, ref: refKey, undo: () => file(false), redo: () => file(true) };
  }

  // OT3-314: WHAT A CONTENT PICKUP CREDITS. The server does not have the content's refs (only
  // the cell docs and, for the refs a quest touches, phase-refs.json's record id, for the dear ones dear-refs.json's), so a content
  // ref's take names no record on the server's side. A client since OT3-314 says what it picked
  // up ({itemId, n}: it holds the object); that is checked where the server can check it -- the
  // id must be a known record (content table `items`), and must BE the ref's record where
  // phase-refs.json has one -- and credited exactly. A claim that fails a check credits nothing
  // (the increase then reads unexplained, which is the point). No itemId (an older client): one
  // wildcard use, as before. Classification only: the take itself was decided above.
  private creditContentPickup(player: Player, body: LTable, cellKey: string, refKey: string): void {
    const rawId = body.get('itemId');
    if (rawId === undefined) {
      itemSources.credit(player, 'pickup', undefined, 1, cellKey); // OT3-278: an older client names no record id
      return;
    }
    const itemId = str(rawId, MAX_RECORD_ID)?.toLowerCase();
    const n = body.get('n') === undefined ? 1 : itemCount(body.get('n'), itemId);
    if (!itemId || n === undefined) {
      metrics.itemCreditReports.inc({ kind: 'pickup', result: 'invalid' });
      return;
    }
    const dear = this.contentDearRef?.(refKey); // finding 2511
    const known = this.contentRefId?.(cellKey, refKey) ?? dear?.id;
    if ((known !== undefined && known !== itemId) || this.isKnownItem?.(itemId) === false) {
      metrics.itemCreditReports.inc({ kind: 'pickup', result: 'implausible' });
      log('info', 'item.pickup_claim_mismatch', { from: player.name, cellKey, key: refKey, claimed: itemId, known: known ?? null });
      return;
    }
    itemSources.reportCredits(player, 'pickup', [{ id: itemId, n }], cellKey);
    const sure = known === itemId ? Math.min(n, dear?.n ?? 1) : 0; // as many as the server knows of; the rest is the page's word
    if (sure > 0) notePickup(player, itemId, sure, true); // finding 2066
    if (n > sure) notePickup(player, itemId, n - sure, false);
  }

  // OT3-314: A COMPLETED BARTER, reported once at the window's close: what came into the pack
  // (`got`), what left it (`gave`), and the player's gold delta, against the merchant ref.
  // CLASSIFICATION ONLY (core/itemsource.ts THE INVARIANT): nothing here moves an item or gold.
  // Checked where the server can check it: the ref is a merchant the server holds a purse for
  // (a ContainerOpen with gold, reach-checked by docAndRef), the lists are bounded, and items
  // bought with nothing sold must have cost gold. A report failing a check credits nothing.
  private async barterDone(player: Player, body: LTable, then: { packs: number; reports: number; said: number; at: number; price?: Price | undefined }, told: Player['goldTold']): Promise<void> {
    if (player.system) return;
    const got = await this.docAndRef(player, body, 'BarterDone');
    if (!got) return;
    const { doc, ref, cellKey } = got;
    const side = (v: LValue | undefined): { id: string; n: number }[] | undefined => {
      const t = v === undefined ? new Map() : v instanceof Map ? v : undefined;
      if (!t || t.size > MAX_BARTER_ENTRIES) return undefined;
      const out: { id: string; n: number }[] = [];
      for (const [, e] of t) {
        const row = e instanceof Map ? e : undefined;
        const id = row ? str(row.get('id'), MAX_RECORD_ID)?.toLowerCase() : undefined;
        const n = row ? itemCount(row.get('n'), id) : undefined;
        if (!id || n === undefined || id === GOLD) return undefined;
        out.push({ id, n });
      }
      return out;
    };
    const bought = side(body.get('got'));
    const sold = side(body.get('gave'));
    const gold = finite(body.get('gold'));
    if (!bought || !sold || gold === undefined || !Number.isInteger(gold) || Math.abs(gold) > MAX_GOLD_DELTA) {
      metrics.itemCreditReports.inc({ kind: 'barter', result: 'invalid' });
      return;
    }
    const merchant = doc.containers[ref.key];
    // The purse op that follows (same close, same lane) is checked against this (merchantGold).
    // OT3-1063 finding 040: where, so a session that drops before its purse op is settled here.
    const shown = told !== undefined && Date.now() - told.at <= TOLD_BEFORE_MS && (gold < 0 ? told.by <= gold : told.by >= gold);
    player.lastBarter = { key: ref.key, gold, at: Date.now(), cellKey, ref, reports: then.reports, said: then.said, ...(shown ? {} : { packs: then.packs }), ...this.boughtUntaken(player, bought, then.at), gave: new Set(sold.map((s) => s.id)) };
    if (then.price && player.charId && (gold < 0 || sold.length > 0)) this.boughtHere(player, cellKey, ref, { bought, sold, gold, price: then.price }, doc);
    const why = merchant?.gold === undefined ? 'not_a_merchant'
      : (bought.length > 0 && sold.length === 0 && gold >= 0) ? 'free_goods' : undefined;
    if (why) {
      metrics.itemCreditReports.inc({ kind: 'barter', result: 'implausible' });
      log('info', 'item.barter_claim_refused', { from: player.name, cellKey, key: ref.key, why, got: bought.length, gold });
      return;
    }
    if (gold > 0) hintGold(player, 'merchant'); // a sale's gold, as the purse op hints it
    itemSources.reportCredits(player, 'barter', bought, cellKey);
    for (const s of sold) if (takeLeft(player, s.id, s.n)) this.saveOpenTakes?.(player); // finding 2411
  }

  /** Finding 2517: what a trade (heard `at`) says was bought, less what takes and reports have brought since a moment before it: the page's look at its pack
   *  can come before the window's word. Such a report is the trade's goods heard (`goods`): they are on the ledger, and the price is due. */
  private boughtUntaken(player: Player, bought: BoughtGoods[], at: number): Pick<NonNullable<Player['lastBarter']>, 'got' | 'goods'> {
    const got = new Map<string, number>();
    for (const b of bought) got.set(b.id, (got.get(b.id) ?? 0) + b.n);
    const took = (player.tookLately ?? []).filter((t) => got.has(t.id) && at - t.at <= TOLD_BEFORE_MS);
    for (const t of took) got.set(t.id, got.get(t.id)! - t.n);
    return { got, ...(took.some((t) => t.told) ? { goods: true as const } : {}) };
  }
  /** Finding 2517: a take has brought `n` of `id`: the trade it belongs to (heard before it or right after) owes that many less. */
  private broughtByTake(player: Player, itemId: string, n: number): void {
    const id = itemId.toLowerCase(), got = player.lastBarter?.got;
    if (got?.has(id)) got.set(id, got.get(id)! - n);
    noteCame(player, { id, n, at: Date.now() });
  }
  /** Finding 2517: OUT OF WHAT A TRADER ALWAYS HAS NOTHING IS TAKEN (the engine leaves such a stack as it is, finding 1960), so no take tells of it: only the
   *  page's next look at its pack does. Nor is what was bought off his shelves on the record by its take (`native`). What of a trade is such goods, was paid for, and has not been reported (playerstate.ts). `paid`: the gold
   *  the server takes for it and the worth of what it saw arrive in exchange, not what the page says of either. */
  private boughtUntold(player: Player, bd: NonNullable<Player['lastBarter']>, cont: CellDoc['containers'][string], paid: number): BoughtGoods[] {
    const out = [...bd.got ?? []].flatMap(([id, n]) => (n > 0 && n <= (bd.shelf?.get(id) ?? 0) + (this.neverRestocks(id) ? 0 : shelfFloor(cont, id)) ? [{ id, n }] : []));
    const least = this.itemValue?.(GOLD) === undefined ? 0 : out.reduce((v, g) => v + g.n * (this.itemValue?.(g.id) ?? Infinity) * BUY_PRICE_FLOOR, 0);
    return least <= paid ? out : [];
  }

  /** Finding 1960: charId -> their last purchase at a trader. By character: the page that says a take again after a dead line has a new session. */
  private readonly purchases = new Map<string, Purchase>();
  /** ...and the price of the purchases whose gold no pack has been seen to lose yet: since when, how much, and how much of it has gone. */
  private readonly bills = new Map<string, Bill>();
  /** ...and gold that has left the pack and paid none of them yet: the pack can be heard before the window's word. `was`: what it held before. */
  private readonly goldGone = new Map<string, { at: number; n: number; was: number }>();
  private purchaseOf(charId: string, key: string): Purchase {
    const old = this.purchases.get(charId);
    return old?.key === key && Date.now() - old.at <= BOUGHT_HEARD_MS ? old : this.newPurchase(charId, key, 0, { pay: 0, owed: 0 });
  }
  private newPurchase(charId: string, key: string, gold: number, price: Price): Purchase {
    const now = Date.now();
    for (const [k, p] of this.purchases) if (now - p.at > BOUGHT_HEARD_MS) this.purchases.delete(k);
    const p: Purchase = { key, at: now, got: new Map(), gave: new Map(), waits: new Map(), ahead: [], gold, price, pay: price.pay, owed: price.owed, later: 0, all: 1, first: new Map(), worth: 0, spent: 0 };
    this.purchases.set(charId, p);
    return p;
  }

  /** What a purchase heard just now is paid with. `pay`: the gold it says, at most what was seen in the pack (with what a trade before it has moved
   *  since the pack was last told); undefined: the price of an earlier one has not been seen to leave the pack yet, long after it: nothing stays until it is.
   *  `owed`: how much of it has not been seen to leave, on which `bill`. */
  private billed(player: Player, gold: number): Price {
    if (!(gold < 0) || !player.charId) return { pay: 0, owed: 0 };
    const now = Date.now(), bill = this.bills.get(player.charId), gone = this.goldGone.get(player.charId);
    if (bill && now - bill.at > PAID_SEEN_MS) return { pay: undefined, owed: 0 };
    const held = this.heldCount?.(player, GOLD);
    if (held === undefined) return { pay: -gold, owed: 0 }; // no pack to judge by
    const pay = Math.min(-gold, Math.max(0, held + this.goldInTrade(player), gone && now - gone.at <= PAID_SEEN_MS ? gone.was : 0));
    return { pay, ...this.owe(player.charId, pay) };
  }
  /** `n` more is to leave this character's pack; what is left of it after what has gone already. */
  private owe(charId: string, n: number): Pick<Price, 'owed' | 'bill'> {
    const now = Date.now(), gone = this.goldGone.get(charId);
    if (gone && now - gone.at <= PAID_SEEN_MS) { const k = Math.min(n, gone.n); gone.n -= k; n -= k; }
    if (gone && (gone.n <= 0 || now - gone.at > PAID_SEEN_MS)) this.goldGone.delete(charId);
    if (n <= 0) return { owed: 0 };
    let bill = this.bills.get(charId);
    if (bill) bill.owed += n; else bounded(this.bills, MAX_BILLS).set(charId, bill = { at: now, owed: n, seen: 0 });
    return { owed: n, bill };
  }
  /** `n` of that price is not to leave after all: that much was not bought. false: its bill is settled, and a newer one has nothing to do with it. */
  private notOwed(charId: string, price: Price, n: number): boolean {
    const bill = this.bills.get(charId);
    if (n <= 0 || !bill || bill !== price.bill) return false;
    if ((bill.owed -= n) < 1 || bill.seen * 2 >= bill.owed) this.bills.delete(charId);
    return true;
  }
  /** `n` gold has left this character's pack, which held `was`. Half of the price is enough: some coins may have come in with the same look at the pack. */
  packGoldFell(charId: string, n: number, was = n): void {
    if (!this.restockingStays) return;
    const now = Date.now(), bill = this.bills.get(charId), old = this.goldGone.get(charId);
    if (bill) {
      bill.seen += n;
      if (bill.seen * 2 < bill.owed) return;
      this.bills.delete(charId);
      n = bill.seen - bill.owed;
    }
    if (n <= 0) return;
    const live = old && now - old.at <= PAID_SEEN_MS ? old : { n: 0, was: 0 };
    this.goldGone.delete(charId);
    bounded(this.goldGone, MAX_BILLS).set(charId, { at: now, n: live.n + n, was: Math.max(live.was, was) });
  }
  /** A take of `n` was refused: if a purchase named it, the page pays that much back. Its window's word can be a frame behind. */
  private refusedHere(charId: string, body: LTable, id: string, n: number): void {
    const key = parseObjRef(body)?.key, cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    if (!key || (this.purchases.get(charId)?.key !== key && (!cellKey || this.cells.getCached(cellKey)?.containers[key]?.gold === undefined))) return; // no trader
    const p = this.purchaseOf(charId, key), named = Math.min(n, p.got.get(id) ?? 0);
    this.notBought(charId, p, id, named);
    if (n > named) p.ahead = [...p.ahead.slice(-MAX_BARTER_ENTRIES), { op: 'no', id, n: n - named, dip: 0, worth: 0, at: Date.now() }];
  }
  /** `n` of `id` named by a purchase were not to be had: their share of the price stays in the pack. */
  private notBought(charId: string, p: Purchase, id: string, n: number): void {
    const had = p.got.get(id) ?? 0, k = Math.min(n, had);
    if (k <= 0) return;
    p.got.set(id, had - k);
    const share = k * (this.itemValue?.(id) || 1) / p.all, first = Math.min(k, p.first.get(id) ?? 0);
    if (p.pay !== undefined) p.pay = Math.max(0, p.pay - (p.price.pay ?? 0) * share);
    const owed = Math.min(p.owed, p.price.owed * share);
    p.owed -= owed;
    p.later = Math.max(0, p.later - p.price.owed * share);
    this.notOwed(charId, p.price, owed);
    if (first > 0) { p.first.set(id, p.first.get(id)! - first); p.spent -= first * (this.itemValue?.(id) ?? 0) * BUY_PRICE_FLOOR; }
  }

  /** How many of `n` bought out of what the trader always has were paid for: each at no less than BUY_PRICE_FLOOR of its value. */
  private paidFor(p: Purchase, id: string, n: number): number {
    if (p.pay === undefined || n <= 0) return 0;
    if (this.itemValue?.(GOLD) === undefined) return n; // no table of values
    const value = this.itemValue(id);
    if (value === undefined) return 0;
    // What was put in counts by its value; where gold came out as well, by the most it can have fetched, less that gold.
    const money = p.gold > 0 ? Math.min(p.worth, SALE_HAGGLE_MAX * p.worth - p.gold) : p.worth + p.pay;
    const unit = value * BUY_PRICE_FLOOR, k = unit > 0 ? Math.max(0, Math.min(n, Math.floor((money - p.spent) / unit + 1e-6))) : n;
    p.spent += k * unit;
    return k;
  }

  /** `n` of `id` have left a trader's row, `dip` of them out of what he always has: how many of those stay on the shelf, because they were bought. */
  private boughtStay(charId: string, p: Purchase, id: string, n: number, dip: number): number {
    const said = Math.min(n, p.got.get(id) ?? 0), due = Math.min(dip, said), stay = this.paidFor(p, id, due);
    if (said > 0) p.got.set(id, p.got.get(id)! - said);
    if (said > 0 && p.later > 0) { const { owed, bill } = this.owe(charId, p.later); p.owed = owed; p.price.bill = bill; p.later = 0; }
    if (due > stay) p.waits.set(id, (p.waits.get(id) ?? 0) + due - stay); // until what was given for it is there
    if (n > said) p.ahead = [...p.ahead.slice(-MAX_BARTER_ENTRIES), { op: 'take', id, n: n - said, dip: dip - due, worth: 0, at: Date.now() }]; // not said yet, or no purchase at all
    return stay;
  }
  /** `n` of `id` have come in, worth `worth` each. */
  private boughtWith(p: Purchase, id: string, n: number, worth: number): void {
    const said = Math.min(n, p.gave.get(id) ?? 0);
    if (said > 0) { p.gave.set(id, p.gave.get(id)! - said); p.worth += said * worth; }
    if (n > said) p.ahead = [...p.ahead.slice(-MAX_BARTER_ENTRIES), { op: 'put', id, n: n - said, dip: 0, worth, at: Date.now() }];
  }

  /** The Barter window has closed: what it says was bought and given. What a take a moment ago took below the trader's own stock comes back at once. */
  private boughtHere(player: Player, cellKey: string, ref: ObjRef, trade: { bought: { id: string; n: number }[]; sold: { id: string; n: number }[]; gold: number; price: Price }, doc: CellDoc): void {
    const before = this.purchases.get(player.charId), now = Date.now();
    const ahead = before?.key === ref.key ? before.ahead.filter((a) => now - a.at <= TOLD_BEFORE_MS) : [];
    this.purchases.delete(player.charId);
    const cont = this.shelfOf(player, cellKey, ref, doc).cont;
    if (trade.bought.length === 0 || !cont) return;
    const p = this.newPurchase(player.charId, ref.key, trade.gold, trade.price);
    for (const g of trade.sold) p.gave.set(g.id, (p.gave.get(g.id) ?? 0) + g.n);
    for (const b of trade.bought) p.got.set(b.id, (p.got.get(b.id) ?? 0) + b.n);
    p.all = [...p.got].reduce((v, [id, n]) => v + n * (this.itemValue?.(id) || 1), 0);
    for (const [id, said] of p.got) {
      const had = countOf(cont.items, id) + ahead.reduce((n, a) => n + (a.op === 'take' && a.id === id ? a.n : 0), 0), n = Math.min(said, had), first = Math.min(n, Math.max(0, had - shelfFloor(cont, id)));
      this.notBought(player.charId, p, id, said - n); // no more than there is
      p.first.set(id, first);
      p.spent += first * (this.itemValue?.(id) ?? 0) * BUY_PRICE_FLOOR; // the rest of the bill
    }
    for (const a of ahead) if (a.op === 'no') this.notBought(player.charId, p, a.id, a.n);
    for (const a of ahead) if (a.op === 'put') this.boughtWith(p, a.id, a.n, a.worth);
    for (const a of ahead) if (a.op === 'take') this.shelfBack(player, cellKey, ref, a.id, this.boughtStay(player.charId, p, a.id, a.n, a.dip), doc);
  }
  /** Something has been put into a trader's stock: it may be what a purchase was paid with, and the goods have gone ahead of it. */
  private boughtWithPut(player: Player, cellKey: string, ref: ObjRef, itemId: string, n: number, filled: number, doc: CellDoc): void {
    if (!player.charId) return;
    const id = itemId.toLowerCase(), p = this.purchaseOf(player.charId, ref.key);
    const base = this.itemValue?.(id) ?? 0;
    if (filled > 0) this.boughtWith(p, id, filled, Math.max(base, 3 * base * base)); // a soul in it: noteSold
    if (n > filled) this.boughtWith(p, id, n - filled, base);
    for (const [w, k] of p.waits) {
      const back = this.paidFor(p, w, k);
      if (back <= 0) continue;
      p.waits.set(w, k - back);
      this.shelfBack(player, cellKey, ref, w, back, doc);
    }
  }
  private shelfOf(player: Player, cellKey: string, ref: ObjRef, doc: CellDoc) {
    const packOf = this.followerPacks?.of(player, cellKey, ref.key);
    return { packOf, cont: packOf ? this.followerPacks!.row(packOf.owner, ref.key) : doc.containers[ref.key] };
  }
  private shelfBack(player: Player, cellKey: string, ref: ObjRef, id: string, n: number, doc: CellDoc): void {
    const { packOf, cont } = this.shelfOf(player, cellKey, ref, doc);
    const back = cont ? Math.min(n, Math.max(0, shelfFloor(cont, id) - countOf(cont.items, id))) : 0;
    if (!cont || back <= 0) return;
    const stack = cont.items.find((i) => i.id.toLowerCase() === id);
    if (stack) stack.n += back; else cont.items.push({ id, n: back });
    cont.stateSeq += 1;
    const update = { ...objRefToJs(ref), delta: { itemId: id, dn: back }, stateSeq: cont.stateSeq };
    if (packOf) { this.followerPacks!.touch(packOf.owner); player.peer.sendEvent('ContainerUpdate', update); this.relayFollowerPack(player, packOf, ref.key, update); }
    else { this.cells.markDirty(cellKey, NO_COPIES); this.relayCell(cellKey, 'ContainerUpdate', update); }
  }

  // H3: A HUMAN DELETES OR LOCKS ONLY WHAT IT DROPPED. Both used to accept any object in
  // sight, persisted: a delete tombstoned world content forever, a lock sealed any door at any
  // level. A content ref leaves through take() (reach-checked, first asker wins) and is
  // relocked by the sim peer, which runs the cell's scripts. A net ref this cell does not hold
  // is a no-op before it gets here (docAndRef, finding 650).
  /** A net object this human dropped, in the cell that holds it: theirs to lock and unlock for all.
   *  (One this cell does not hold never gets here: docAndRef, finding 650.) */
  private ownDrop(player: Player, doc: CellDoc, ref: ObjRef): boolean {
    return ref.kind === 'net' && doc.placed[ref.key]?.byAccount === player.accountKey;
  }

  private mayAlter(player: Player, doc: CellDoc, ref: ObjRef, cellKey: string, name: string): boolean {
    if (player.system || this.ownDrop(player, doc, ref)) return true;
    log('warn', 'object.not_owner', { from: player.name, name, cellKey, key: ref.key });
    // An honest client's cell poll still reports the relocks its own scripts make, so only a
    // delete (which no shipped client sends for content) is a moderation signal.
    if (name === 'ObjectDelete') this.moderationNote?.(player.accountKey, 'not_owner');
    return false;
  }

  private async move(player: Player, body: LTable, bypassCapture = false): Promise<void> {
    const got = await this.docAndRef(player, body, 'ObjectMove');
    if (!got) return;
    const { doc, ref, cellKey } = got;
    const x = coord(body.get('x'));
    const y = coord(body.get('y'));
    const z = coord(body.get('z'));
    const rotZ = finite(body.get('rotZ'));
    if (x === undefined || y === undefined || z === undefined || rotZ === undefined) {
      this.invalid(player, 'ObjectMove');
      return;
    }
    // OT3-509 (the module 14 griefer bot): A MOVE IS AN ALTERATION. Delete and lock already asked
    // mayAlter, but a move did not, so any player could carry another player's dropped item off
    // (or under the floor) and every client was told. No shipped client sends ObjectMove (only the
    // peer's scripts do), so the same two rules as ObjectEnabled hold: a placed item is its
    // dropper's, a content ref in a cell a sim peer holds (or while it is down) is the peer's.
    if (!player.system) {
      if (ref.kind === 'net' && !this.mayAlter(player, doc, ref, cellKey, 'ObjectMove')) return;
      if (ref.kind === 'ref') {
        const holder = this.authority.holderOf(cellKey);
        if ((holder !== undefined && this.roster.get(holder)?.system === true)
            || (holder === undefined && (this.outageHolds(cellKey, player) || this.simExpected()))) { // finding 656: nor before it holds the cell
          log('debug', 'world.move_peer_only', { key: ref.key, cellKey, from: player.name });
          return;
        }
      }
    }
    // #364: the destination is bounded the same way the source is -- a human moves what it
    // can reach to where it stands, not across the cell.
    if (!player.system && player.pose && (cellKey === player.cellKey || parseExterior(cellKey) !== null)) {
      const dx = x - player.pose.x, dy = y - player.pose.y, dz = z - player.pose.z;
      if (dx * dx + dy * dy + dz * dz > OBJECT_REACH * OBJECT_REACH) {
        log('warn', 'object.out_of_reach', { from: player.name, name: 'ObjectMove', cellKey, key: ref.key, to: true });
        this.moderationNote?.(player.accountKey, 'object_reach');
        return;
      }
    }
    // OT3-265: the pose a captured script move left is that character's, not the world's.
    if (!bypassCapture && this.captured(player, body, { kind: 'move', origin: 'object', cellKey, refKey: ref.key, args: { x, y, z, rotZ } },
      player.system ? () => this.enqueue(() => this.move(player, body, true), cellKey) : undefined)) return;
    const placed = doc.placed[ref.key];
    if (placed) Object.assign(placed, { x, y, z, rotZ }); // spawned: placed entry is truth
    else {
      if (cellMapFull(doc.moved, ref.key, cellKey, 'moved', player.name)) return;
      doc.moved[ref.key] = { x, y, z, rotZ };
    }
    this.cells.markDirty(cellKey);
    this.noteCaused(player, body, 'ObjectMove', cellKey, ref.key);
    this.relayCell(cellKey, 'ObjectMove', { ...objRefToJs(ref), cellKey, x, y, z, rotZ, byId: player.id });
  }

  /** OT3-381: [world] locksShared = true keeps the old rule: a hand unlock opens the lock for everyone. */
  locksShared = false;

  private async lock(player: Player, body: LTable, bypassCapture = false): Promise<void> {
    const got = await this.docAndRef(player, body, 'ObjectLock');
    if (!got) return;
    const { doc, ref, cellKey } = got;
    const raw = body.get('lockLevel'); // omitted = nil = unlocked
    const lockLevel = raw === undefined ? null : finite(raw);
    if (lockLevel === undefined) {
      this.invalid(player, 'ObjectLock');
      return;
    }
    // OT3-265: a scripted lock on a phase-relevant ref is the causer's (a lockpick stays shared).
    if (!bypassCapture && this.captured(player, body, { kind: lockLevel === null ? 'unlock' : 'lock', origin: 'object', cellKey, refKey: ref.key,
      args: { level: lockLevel } }, player.system ? () => this.enqueue(() => this.lock(player, body, true), cellKey) : undefined)) return;
    // An unlock is a lockpick, a key or an Open spell, and the reach gate already ran.
    if (lockLevel !== null && !this.mayAlter(player, doc, ref, cellKey, 'ObjectLock')) {
      // OT3-1618 (finding 149): A HUMAN'S RELOCK (a Lock spell, or the poll's report of one of
      // their own scripts' Lock) never touches the shared row or anyone else's own unlock, but it
      // does end THEIR OWN hand unlock: their engine shows it locked, and the next entry must
      // not open it again for them alone (cellStateBody would send their unlock back).
      const mine = player.charId ? doc.unlocked?.[ref.key] : undefined;
      const at = mine ? mine.indexOf(player.charId!) : -1;
      if (mine && at >= 0) {
        mine.splice(at, 1);
        if (mine.length === 0) delete doc.unlocked![ref.key];
        this.cells.markDirty(cellKey);
        log('info', 'world.own_unlock_relocked', { player: player.name, cellKey, key: ref.key });
      }
      return;
    }
    if (cellMapFull(doc.locks, ref.key, cellKey, 'locks', player.name)) return;
    const alreadyOpen = doc.locks[ref.key] === null; // N clients report the same unlock
    // OT3-381: A HAND UNLOCK IS THE CHARACTER'S OWN. A lockpick or key (the client marks it
    // `hand`) opens the lock for the one who did the work: it is remembered per character
    // (doc.unlocked, the way `taken` is), told to them on every entry (cellStateBody) and to
    // nobody else, so Security and keys keep their meaning for the next player. The shared row
    // and every other client are left as they were. A script's or the peer's lock change stays
    // shared, and any change of the shared row forgets the hand unlocks on that ref.
    const hand = lockLevel === null && !player.system && body.get('hand') === true && !alreadyOpen && !this.locksShared;
    // OT3-576 (OT3-535 decision 2): AN UNLOCK WITHOUT `hand` FROM A HUMAN IS NEVER SHARED. It is
    // the cell poll's report of a script's Unlock on that client (or a modified client): the
    // shared lock changes only by the peer (which runs the world's scripts and reports its own
    // unlock) or by a hand-pick the server saw. It becomes the sender's own unlock, kept like a
    // hand unlock, so the sender's engine and the server agree and nobody else is touched, with
    // [economy] handUnlocksShared or without. A quest-relevant ref's script unlock is already
    // the causer's fact (phase capture); this is everything the tables do not list. Only the
    // owner's unlock of its own drop stays shared (as its lock does, mayAlter).
    const unflagged = lockLevel === null && !player.system && body.get('hand') !== true && !this.ownDrop(player, doc, ref);
    if (unflagged) metrics.unflaggedUnlocks.inc({ result: alreadyOpen ? 'noop' : 'own' });
    if (hand || unflagged) {
      // Already open for everyone (an unflagged report only): nothing to keep, nothing to relay.
      const mine = alreadyOpen ? undefined : ((doc.unlocked ??= {})[ref.key] ??= []);
      if (mine && !mine.includes(player.charId)) {
        if (Object.values(doc.unlocked!).reduce((n, ids) => n + (ids.includes(player.charId) ? 1 : 0), 0) >= MAX_UNLOCKED_PER_CHAR_PER_CELL) {
          log('warn', 'world.unlocks_full', { cellKey, by: player.name });
          return;
        }
        mine.push(player.charId);
        this.cells.markDirty(cellKey, NO_COPIES);
      }
      if (mine) this.onUnlock?.(player, cellKey);
      if (this.viewerOf(player, cellKey) === player.charId
        && lockedByFact(this.viewerFacts?.(player.charId, cellKey)?.[ref.key])) this.writeFact?.(player.charId, cellKey, ref.key, withLock(this.viewerFacts?.(player.charId, cellKey)?.[ref.key], undefined));
      this.noteCaused(player, body, 'ObjectLock', cellKey, ref.key);
      return;
    }
    if (doc.unlocked?.[ref.key]) delete doc.unlocked[ref.key];
    doc.locks[ref.key] = lockLevel;
    this.cells.markDirty(cellKey);
    if (lockLevel === null && !player.system && !alreadyOpen) this.onUnlock?.(player, cellKey);
    // OT3-272: a hand unlock stays shared; a lock THEIR quest put there is opened for them too.
    if (lockLevel === null && !player.system && this.viewerOf(player, cellKey) === player.charId
      && lockedByFact(this.viewerFacts?.(player.charId, cellKey)?.[ref.key])) this.writeFact?.(player.charId, cellKey, ref.key, withLock(this.viewerFacts?.(player.charId, cellKey)?.[ref.key], undefined));
    this.noteCaused(player, body, 'ObjectLock', cellKey, ref.key);
    this.relayCell(cellKey, 'ObjectLock', {
      ...objRefToJs(ref),
      cellKey,
      ...(lockLevel === null ? {} : { lockLevel }),
      byId: player.id,
    });
  }

  // OT3-366: A TRAP DISARMED (a probe) OR SPRUNG (the activation casts it and clears it). Each
  // client engine kept its own trap, so a disarmed trap was armed again after a relog and for
  // everyone else. Shared and persisted like a hand unlock (OT3-272: a lockpick stays shared),
  // replayed in WorldCellState.traps and relayed to the cell. Only a removal is carried: nothing
  // in play re-arms a trap, and a cell reset forgets the row (the content's trap is back).
  // No reach gate: the client's cell poll reports it up to a second later, telekinesis springs
  // one from afar, and a removal only ever costs the world a trap.
  // OT3-1063 (finding 021): A HUMAN'S DISARM OR SPRING IS THEIR OWN. OT3-366 shared it "like a
  // hand unlock", and OT3-381 (decision OT3-420) then made a hand unlock the character's own, but the
  // trap stayed shared: A's probe disarmed the trapped chest for everyone, for good, while the lock
  // A picked stayed locked for B, and the first character through a dungeon took every trap out of
  // it for every later one. Now it is kept per character (doc.disarmed, the way `unlocked` is), told
  // to them on every entry (cellStateBody) and relayed to nobody. [economy] handUnlocksShared keeps
  // the old shared rule for both. Nothing re-arms a trap in play; a cell reset forgets both rows.
  private async trap(player: Player, body: LTable): Promise<void> {
    const got = await this.docAndRef(player, body, 'ObjectTrap');
    if (!got) return;
    const { doc, ref, cellKey } = got;
    if (doc.traps?.[ref.key]) return; // already gone for everyone
    if (!player.system && player.charId && !this.locksShared) {
      const mine = ((doc.disarmed ??= {})[ref.key] ??= []);
      if (mine.includes(player.charId)) return; // the poll and the echo report the same removal
      if (Object.values(doc.disarmed).reduce((n, ids) => n + (ids.includes(player.charId) ? 1 : 0), 0) >= MAX_UNLOCKED_PER_CHAR_PER_CELL) {
        if (mine.length === 0) delete doc.disarmed[ref.key];
        log('warn', 'world.disarms_full', { cellKey, by: player.name });
        return;
      }
      mine.push(player.charId);
      this.cells.markDirty(cellKey);
      return;
    }
    doc.traps ??= {};
    if (cellMapFull(doc.traps, ref.key, cellKey, 'traps', player.name)) return;
    doc.traps[ref.key] = true;
    this.cells.markDirty(cellKey);
    this.relayCell(cellKey, 'ObjectTrap', { ...objRefToJs(ref), cellKey, byId: player.id });
  }

  // OT3-475: CONFISCATED GOODS GO TO THE EVIDENCE CHEST. An arrest (or a paid fine) moves the
  // character's stolen goods into the nearest prison's `stolen_goods` chest on their engine,
  // a chest in a far cell that nobody opened, so the server never heard of it and the goods were
  // gone with the session. Filed under the character's OWN view of that chest (OT3-82), seen by
  // nobody else and recovered by breaking in as in vanilla. No reach gate: the prison is elsewhere.
  // OT3-574: THE CLIENT NAMES THE CHEST AND THE GOODS, SO BOTH ARE CHECKED. Any ref used to be
  // accepted, and a ref with no row got a seeded EMPTY shared row, so one message per chest
  // emptied every never-opened chest, corpse and merchant for everyone; and any item at any
  // count landed in the sender's view, to be taken out later as loot. Now:
  //  - the ref must be a `stolen_goods` chest of the content files (evidence-chests.json; no
  //    table = nothing is filed). Vanilla evidence chests are empty, so their seeded empty
  //    shared row is the truth, and no other container is ever touched;
  //  - the item must be in the character's stolen registry (OT3-505), or have left it a moment
  //    ago (the engine drops the marks as it confiscates and may report that first);
  //  - only what the server's copy of the pack holds is filed, and it comes off the pack
  //    (debit + journal, like a put): the chest can only receive what the character loses.
  private confiscations = new Map<number, { from: number; n: number }>();
  private async confiscated(player: Player, body: LTable): Promise<void> {
    if (player.system || !player.charId) return;
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    // Finding 1536: `items`, all that one arrest took; an older page says one stack a message.
    const list = body.get('items');
    const lots: { itemId: string; n: number }[] = [];
    if (!(list instanceof Map) || list.size <= MAX_CONFISCATED_AT_ONCE) {
      for (const lot of list instanceof Map ? [...list.values()].map((v) => (v instanceof Map ? { id: v.get('id'), n: v.get('n') } : {})) : [{ id: body.get('itemId'), n: body.get('n') }]) {
        const itemId = str(lot.id, MAX_RECORD_ID);
        const n = itemCount(lot.n, itemId);
        if (itemId && n !== undefined) lots.push({ itemId, n });
      }
    }
    if (!ref || ref.kind !== 'ref' || !cellKey || lots.length === 0) {
      this.invalid(player, 'Confiscated');
      return;
    }
    const now = Date.now();
    const rate = this.confiscations.get(player.id);
    if (this.confiscations.size > 4096) this.confiscations.clear();
    if (!rate || now - rate.from > 60_000) this.confiscations.set(player.id, { from: now, n: 1 });
    else if (++rate.n > MAX_CONFISCATED_PER_MIN) {
      log('warn', 'world.confiscated_rate', { player: player.name, cellKey, stacks: lots.length });
      return;
    }
    const evidence = this.evidenceChest?.(cellKey, ref.key);
    if (evidence !== true) {
      log('warn', 'world.confiscated_refused', { player: player.name, cellKey, key: ref.key, stacks: lots.length,
        reason: evidence === false ? 'not_evidence_chest' : 'no_table' });
      if (evidence === false) this.moderationNote?.(player.accountKey, 'confiscated_not_evidence');
      return;
    }
    const doc = await this.cells.get(cellKey);
    // No wait between two (the pack is declared without them next), and one write for them all: at 4 ms each a full bag held up everybody.
    for (const lot of lots) this.confiscatedLot(player, ref, cellKey, doc, lot.itemId, lot.n);
    if (doc.containers[ref.key]) this.valueMoved?.(player, cellKey);
  }

  private confiscatedLot(player: Player, ref: ObjRef, cellKey: string, doc: CellDoc, itemId: string, n: number): void {
    if (this.wasStolen?.(player, itemId) !== true) {
      // Finding 062: an arrest DURING character creation (a theft in the Census and Excise Office
      // before its back door) confiscates goods the server never heard of: the client sends neither
      // its stolen marks nor its pack until creation ends (identity.lua baselineReady). Nothing can
      // be filed (no registry, no pack to debit), and it is no anomaly: noted at info, once per item.
      if (player.inChargen === true) {
        log('info', 'world.confiscated_in_chargen', { player: player.name, cellKey, key: ref.key, itemId, n });
        return;
      }
      log('warn', 'world.confiscated_refused', { player: player.name, cellKey, key: ref.key, itemId, n, reason: 'not_stolen' });
      this.moderationNote?.(player.accountKey, 'confiscated_not_stolen');
      return;
    }
    const held = this.heldCount?.(player, itemId) ?? 0;
    const take = Math.min(n, held);
    if (take <= 0) {
      log('warn', 'world.confiscated_refused', { player: player.name, cellKey, key: ref.key, itemId, n, reason: 'not_held' });
      return;
    }
    let cont = doc.containers[ref.key];
    if (!cont) {
      if (cellMapFull(doc.containers, ref.key, cellKey, 'containers', player.name)) return;
      cont = doc.containers[ref.key] = { items: [], stateSeq: 2, origin: [] };
    }
    const view = containerView(cont, player.charId, false, true);
    if (view === cont) return; // a merchant's row is never an evidence chest
    const have = view.items.find((i) => i.id === itemId);
    if (have) have.n += take; else view.items.push({ id: itemId, n: take });
    view.stateSeq++;
    // OT3-1063 (finding 019): THE CHEST IS LOCKED AGAIN, as vanilla locks it at every confiscation
    // (MechanicsManager::confiscateStolenItems: lock(50)). A character who once picked it kept it
    // open for good (their hand unlock, OT3-381), so the next arrest's goods were back in reach
    // without a pick. Only their own unlock: the shared row and anyone else's are not theirs.
    const pickers = doc.unlocked?.[ref.key];
    if (pickers?.includes(player.charId)) {
      const left = pickers.filter((c) => c !== player.charId);
      if (left.length) doc.unlocked![ref.key] = left; else delete doc.unlocked![ref.key];
    }
    this.cells.markDirty(cellKey);
    const debited = this.valueMoved?.(player, cellKey, { id: itemId, n: -take, more: true }); // off the pack; confiscated() journals both docs
    if (debited && debited.length) { const at = view.items.find((i) => i.id === itemId); if (at) { addStates(at, debited); this.cells.markDirty(cellKey, [['c', ref.key, player.charId]]); } } // OT3-969
    log('info', 'world.confiscated', { player: player.name, cellKey, key: ref.key, itemId, n: take, ...(take < n ? { claimed: n } : {}) });
  }

  // Phase 4: enable/disable of a placed ref. Morrowind's quest scripts reveal and hide
  // world objects constantly (the Ghostfence coming down, a quest NPC appearing, a door
  // becoming real) — none of it was synced before this, so one player's scripted reveal
  // was invisible to everyone else in the cell. Persisted like locks so a late joiner
  // and a cell reload both see the current truth.
  // WHO OWNS A SCRIPTED ENABLE. The peer runs the cell scripts authoritatively and every
  // client runs its local copy; when two engines disagree on a global (one's dialogue moved
  // it, the other's did not) their scripts flip the same ref opposite ways once a second,
  // forever, through this relay. Same rule as quest globals: the peer's write wins for a
  // window, a client's write to a ref the peer just wrote is dropped. Last-writer-wins only
  // between humans, where no simulator has an opinion.
  private peerEnabledAt = new Map<string, number>();
  private async enabled(player: Player, body: LTable, bypassCapture = false): Promise<void> {
    const got = await this.docAndRef(player, body, 'ObjectEnabled');
    if (!got) return;
    const { doc, ref, cellKey } = got;
    const on = body.get('enabled');
    if (typeof on !== 'boolean') {
      this.invalid(player, 'ObjectEnabled');
      return;
    }
    // OT3-567: a net ref (a player's drop, a peer-spawned actor) is toggled only by its placer or
    // the peer, the same rule move and delete use: any client could hide anyone's drop, or a quest
    // spawn, for everyone.
    if (ref.kind === 'net' && !this.mayAlter(player, doc, ref, cellKey, 'ObjectEnabled')) return;
    // OT3-541: vanilla Startup (the world's new-game state, quests.ts sendWorldStartup) only sets a
    // DEFAULT. A ref the world already holds a row for keeps it -- a later run (a chargen client's,
    // forwarded to the peer) must not undo what play has since revealed -- and the peer, which
    // applied the toggle to its one copy, is put back to that row.
    if (player.system === true && isStartupWrite(body.get('script')) && doc.enabled?.[ref.key] !== undefined) {
      const row = doc.enabled[ref.key]!;
      if (row !== on) player.peer.sendEvent('ObjectEnabled', { ...objRefToJs(ref), cellKey, enabled: row, byId: 0 });
      log('debug', 'world.startup_kept_row', { cellKey, key: ref.key, enabled: row });
      return;
    }
    // OT3-543: and the peer's run of one is the WORLD's, never a character's fact nor a dropped
    // unattributed copy (BMStartUpScript is client-class: [sharing] peerUnattributedPhase dropped
    // all of it, and the base kept the Caenlorn wolves, the Gandrung smugglers ... enabled).
    if (player.system === true && isStartupWrite(body.get('script'))) bypassCapture = true;
    // OT3-794: and the peer's implicit Disable from a script that hides its own object on a fresh
    // journal (skaalwere1Script: "if GetJournalIndex BM_SkaalAttack < 10: Disable") is the object's
    // base state, filed once as the row when the world has none. A character whose script enables
    // it (stage 10) then holds an `enabled` fact over that base and has their own copy (a phase
    // tag, which the peer's copy of the script leaves alone); everyone else meets it hidden, as in
    // a new game, instead of the peer's armed copy (s723: B killed in Skaal Village 16 s after
    // arriving, twice).
    if (player.system === true && on === false && doc.enabled?.[ref.key] === undefined) {
      const script = body.get('script');
      if (typeof script === 'string' && this.baseSelfDisable?.(script.toLowerCase()) === true) {
        bypassCapture = true;
        log('info', 'world.base_self_disable', { cellKey, key: ref.key, script });
      }
    }
    // s720 (sweep of 1d545cd5): and a HUMAN's run of one is nothing. A fresh browser runs the
    // expansions' start scripts at its new game, before the character's journal is restored
    // (BMStartUpScript then reads BM_Smugglers 0), so A's relog sent "Saenus Lusius"->Disable and
    // it became A's fact over the enable A's own return to Fort Frostmoth had made: A no longer
    // saw him. The world's run set the defaults; a character's state is its own facts.
    if (player.system !== true && isStartupWrite(body.get('script'))) {
      log('debug', 'world.startup_client_dropped', { cellKey, key: ref.key, enabled: on, from: player.name });
      return;
    }
    // OT3-792 (s719 on cd895b59): THE PEER'S COPY OF A PLAYER-SCOPED SCRIPT DECIDES NOTHING SHARED.
    // With script classes off the peer also runs client-class scripts that read a story global, on
    // the story globals it was handed (OT3-278: the last character's): treeliveScript withered
    // Mournhold's living trees with A's MournWeather 7, and, the trees being in no quest table
    // (capture: 'world'), the peer's Disable became the shared row and reached B, whose own
    // MournWeather is 0. A causer-less peer toggle from such a script of a ref that is no phase
    // ref is dropped ([sharing] peerClientLocals, the same switch as the peer's copy of their
    // locals: "observe" counts and keeps the old path); each client's own copy decides on its own
    // globals. A phase ref takes the capture below (a fact or the peer-unattributed rule), so a
    // peer toggle of a player-scoped script never reaches shared state or another character's facts.
    if (player.system === true && !bypassCapture && this.peerPlayerScoped) {
      const script = body.get('script');
      const mode = typeof script === 'string' ? this.peerPlayerScoped(script.toLowerCase()) : undefined;
      if (mode !== undefined && causerOf(player, body, this.roster).causerCharId === undefined
        && this.phaseCapture?.relevant(cellKey, ref.key) !== true) {
        metrics.memberVarIsolation.inc({ result: mode === 'drop' ? 'peer_client_toggle_dropped' : 'peer_client_toggle_observed' });
        log('info', 'world.enabled_peer_client_class', { cellKey, key: ref.key, script, enabled: on, dropped: mode === 'drop' });
        if (mode === 'drop') return;
      }
    }
    // Finding 2912: a hand's "Dispose of Corpse" is no quest's Disable (every script's report names the script). The page has hidden
    // the body for its player; taken for a Disable it took the row away under the things they had just taken from it.
    if (player.system !== true && on === false && ref.kind === 'ref' && body.get('script') === undefined
      && (doc.actorDeaths?.[ref.key] !== undefined || this.ownBody(player, cellKey, ref.key))) {
      log('info', 'world.corpse_disposed', { from: player.name, cellKey, key: ref.key });
      return;
    }
    // Finding 2761: what each character moves away for themselves never becomes everybody's (script classes off: the peer runs the crank too).
    if (player.system === true && this.movableAway?.(cellKey).includes(ref.key)) return;
    // OT3-265: a quest toggle of a phase-relevant ref is the causer's fact; the peer's unattributed
    // copy is held and dropped when an attributed one matches (phase/capture.ts).
    if (!bypassCapture && this.captured(player, body, {
      kind: on ? 'enable' : 'disable', origin: 'object', cellKey, refKey: ref.key, args: {}, baseOn: this.baseOnOf(doc, cellKey, ref.key),
      ...(typeof body.get('script') === 'string' ? { script: body.get('script') as string } : {}),
      ...(player.system !== true && body.get('held') === true ? { held: true } : {}), // finding 812
      ...(player.system !== true && body.get('stored') === true ? { stored: true } : {}), // finding 2543
    }, player.system ? () => this.enqueue(() => this.enabled(player, body, true), cellKey) : undefined)) return;
    if (player.system !== true && body.get('held') === true) return; // finding 812: it changed nothing there
    const nowMs = Date.now();
    if (player.system === true) this.peerEnabledAt.set(ref.key, nowMs);
    else {
      // OT3-166: a content ref in a cell a sim peer holds is the peer's alone -- its scripts
      // decide what is revealed, so a client's toggle (stale script copy or a forged message)
      // is refused outright, not just inside the window below. Cells no simulator holds keep
      // last-writer-wins between humans (a far quest cell's Startup disables, 213/218).
      const holder = ref.kind === 'ref' ? this.authority.holderOf(cellKey) : undefined;
      if ((holder !== undefined && this.roster.get(holder)?.system === true)
          || (ref.kind === 'ref' && holder === undefined && this.outageHolds(cellKey, player))) { // OT3-278: nor while it is down
        log('debug', 'world.enabled_peer_only', { key: ref.key, cellKey, from: player.name });
        return;
      }
      const at = this.peerEnabledAt.get(ref.key);
      if (at !== undefined && nowMs - at <= INPUT_DRIVING_MS) {
        log('debug', 'world.enabled_peer_owned', { key: ref.key, cellKey, from: player.name });
        return;
      }
      // OT3-1063 finding 651: NOR IS IT THE WORLD'S WHERE NOBODY SIMULATES. A far cell's content ref
      // that no quest touches took a human's toggle as the shared, stored row, so a merchant or a
      // door disabled from the other end of the island was gone for everyone, for good (backlog 368's
      // budget only slowed it). It is the sender's own fact, like a quest's effect (OT3-265) and an
      // unflagged unlock (OT3-576): their world shows what their script did, nobody else's changes.
      if (ref.kind === 'ref' && this.ownToggle(player, body, cellKey, ref.key, on, this.baseOnOf(doc, cellKey, ref.key))) return;
    }
    // BOTH STATES PERSIST (backlog 218). "Enabled is the vanilla default" was true until a
    // human's Startup disables were persisted (213): now a ref the content files ship ENABLED
    // may be disabled by one script and re-enabled by a later one (Dagoth Gares, the
    // stronghold stages), and a stored `true` is what replays that reveal to the next
    // entrant instead of the disable it undid. A row per touched ref, not per object.
    const map = (doc.enabled ??= {});
    // OT3-109: every client in the cell runs the same local script and reports the same
    // toggle. The first one changes the world; the rest are the same fact again.
    if (map[ref.key] === on) return;
    if (cellMapFull(map, ref.key, cellKey, 'enabled', player.name)) return;
    map[ref.key] = on;
    this.cells.markDirty(cellKey, NO_COPIES);
    this.noteCaused(player, body, 'ObjectEnabled', cellKey, ref.key);
    this.noteRefWriter(cellKey, ref.key, on ? 'enable' : 'disable', player);
    this.relayCell(cellKey, 'ObjectEnabled', { ...objRefToJs(ref), cellKey, enabled: on, byId: player.id });
  }

  // OT3-159: who last wrote a ref's SHARED death or enable state (memory only, this process).
  // The staff answer to "who killed/disabled Fargoth for everyone": the sender (often the sim
  // peer, which applies scripts) and, for a death, the killer the peer named.
  private readonly refWriters = new Map<string, RefWrite[]>();
  private noteRefWriter(cellKey: string, refKey: string, event: RefWrite['event'], sender: Player, killerId?: number): void {
    const k = `${cellKey}|${refKey}`;
    const list = this.refWriters.get(k) ?? [];
    this.refWriters.delete(k); // re-insert: the map's order is least-recently-written first
    const killer = killerId !== undefined ? this.roster.get(killerId) : undefined;
    list.push({ event, at: Date.now(), by: sender.name, byChar: sender.system === true ? '(sim peer)' : sender.charId,
      ...(killer ? { killer: killer.name, killerChar: killer.charId } : killerId !== undefined ? { killer: `#${killerId}` } : {}) });
    if (list.length > REF_WRITES_PER_REF) list.shift();
    this.refWriters.set(k, list);
    if (this.refWriters.size > REF_WRITES_REFS) this.refWriters.delete(this.refWriters.keys().next().value!);
  }

  /** OT3-159 staff: a ref's SHARED state (what everyone without a fact on it sees) and its writers. */
  async staffRefState(cellKey: string, refKey: string): Promise<{ enabled?: boolean; death?: NonNullable<CellDoc['actorDeaths']>[string]; writers: RefWrite[] }> {
    const doc = await this.cells.get(cellKey);
    return { ...(doc.enabled?.[refKey] !== undefined ? { enabled: doc.enabled[refKey] } : {}),
      ...(doc.actorDeaths?.[refKey] !== undefined ? { death: doc.actorDeaths[refKey] } : {}),
      writers: [...(this.refWriters.get(`${cellKey}|${refKey}`) ?? [])] };
  }

  /** OT3-159 staff: drop a leaked shared death and/or disable of one ref, so it stands (and is
   *  enabled) for everyone again; characters whose own fact says otherwise keep their fact (the
   *  relay skips them). A stored `true` (a script reveal) is kept. Undefined = bad key. */
  async staffClearRef(cellKey: string, refKey: string, by: string): Promise<{ wasDead: boolean; wasDisabled: boolean } | undefined> {
    const ref = parseRefKey(refKey);
    if (!ref) return undefined;
    const doc = await this.cells.get(cellKey);
    const wasDead = doc.actorDeaths?.[refKey] !== undefined;
    // Finding 1570: a hide by the object's own script is nobody's leak (with the class table off the peer makes it again at once).
    const wasDisabled = doc.enabled?.[refKey] === false && !this.cells.hiddenByOwnScript(cellKey, refKey);
    if (wasDead) { delete doc.actorDeaths![refKey]; delete doc.placed[refKey]; }
    if (wasDisabled) delete doc.enabled![refKey];
    if (!wasDead && !wasDisabled) return { wasDead, wasDisabled };
    this.cells.markDirty(cellKey);
    this.relayCell(cellKey, 'ObjectEnabled', { ...objRefToJs(ref), cellKey, enabled: true, ...(wasDead ? { revive: true } : {}), byId: 0 });
    log('warn', 'world.ref_staff_cleared', { cellKey, refKey, by, wasDead, wasDisabled });
    return { wasDead, wasDisabled };
  }

  /** Finding 1230: the server's own Enable or Disable of a content ref, for everybody (core/skyfall.ts). */
  setSharedEnabled(cellKey: string, refKey: string, on: boolean): void {
    const ref = parseRefKey(refKey);
    if (!ref) return;
    this.enqueue(async () => {
      const doc = await this.cells.get(cellKey);
      const map = (doc.enabled ??= {});
      if (map[refKey] === on || cellMapFull(map, refKey, cellKey, 'enabled', 'server')) return;
      map[refKey] = on;
      this.cells.markDirty(cellKey);
      this.relayCell(cellKey, 'ObjectEnabled', { ...objRefToJs(ref), cellKey, enabled: on, byId: 0 });
      log('info', 'world.enabled_by_server', { cellKey, key: refKey, enabled: on });
    }, cellKey);
  }

  // OT3-283: who caused an applied object event, in the one shape later tickets read.
  private noteCaused(player: Player, body: LTable, event: CausedObjectEvent['event'], cellKey: string, key: string): void {
    const { causerCharId } = countedCauserOf(player, body, this.roster, event);
    this.onCausedObjectEvent?.({ event, cellKey, key, ...(causerCharId !== undefined ? { causerCharId } : {}) });
  }

  // OT3-286: see SCRIPT_EFFECT_KINDS. Synchronous and doc-free: nothing is stored, so a far
  // effect mints no cell doc. Reach is the enable rule without its budget: a human reports
  // what happened in a cell it can see, one the world already knows (a dialogue result moves
  // an NPC into a quest cell the server has a doc for) or on a ref the game files place there
  // (OT3-1458: a dialogue result's AddItem on a chest in another cell); the peer reports anywhere.
  /** Finding 1464 (core/leftdead.ts): an order their script gave once and that was lost, on the road it takes from their page. */
  scriptOrderFor(player: Player, cellKey: string, refKey: string, kind: string, args: Record<string, JsLike>, script: string): void {
    const ref = parseRefKey(refKey);
    if (ref) this.scriptEffect(player, jsToL({ ...objRefToJs(ref), cellKey, kind, args, script }) as LTable);
  }

  private scriptEffect(player: Player, body: LTable): void {
    const kind = str(body.get('kind'), 16);
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    const rawArgs = body.get('args');
    const rawScript = body.get('script');
    const script = rawScript === undefined ? undefined : str(rawScript, MAX_RECORD_ID + 16);
    const stored = !player.system && body.get('stored') === true;
    const args = rawArgs === undefined ? {} : rawArgs instanceof Map ? lToJs(rawArgs) as Record<string, JsLike> : undefined;
    const bad = (why: string) => {
      metrics.scriptEffects.inc({ kind: kind && SCRIPT_EFFECT_KINDS.has(kind) ? kind : 'unknown', result: 'invalid' });
      log('warn', 'world.script_effect_invalid', { from: player.name, kind: kind ?? null, why });
    };
    if (!kind || !SCRIPT_EFFECT_KINDS.has(kind)) return bad('kind');
    if (!ref || !cellKey || !args || (rawScript !== undefined && script === undefined)) return bad('shape');
    if (!scriptEffectArgsOk(kind, args)) return bad('args');
    // OT3-322: a dialogue result ran: its speaker's results' effects (the table's), causes only without one.
    // OT3-951: the speaker of the conversation the server granted, never the one the script names.
    if (!player.system && script?.startsWith('@dialogue:')) cureCheck.noteDialogueResult(player);
    // Finding 620: a dialogue-started script's calm on an actor of a cell this client has not loaded
    // (ShishiOdirniranFights): no holder has that actor awake, so there is nobody to order. It is the
    // character's own (server.ts pushCalms). The actor is named by its record, and only a line the
    // content has counts, so the ref and the cell need no check.
    if (kind === 'aisetting' && args.order === true && !player.system && typeof args.target === 'string') {
      const actor = args.target.toLowerCase();
      const ok = script !== undefined && this.dialogueCalmOf(player, kind, args, script)?.includes(actor) === true;
      metrics.scriptEffects.inc({ kind, result: ok ? 'accepted' : 'order_refused' });
      log(ok ? 'info' : 'debug', 'world.far_calm', { from: player.name, actor, fight: args.value ?? null, script: script ?? null, ok });
      if (ok) this.farCalm?.(player.charId, actor, args.value as number);
      return;
    }
    // OT3-1458 (s1124): or a ref the game files place in that cell. Aengoth's result runs
    // `"chest_small_02_anararen"->AddItem "devil_tanto_tgamg" 1` in the Rat in the Pot, on a chest
    // in the Guild of Mages, a cell nobody had loaded yet: the effect was dropped here, so the job's
    // tanto never became the thief's fact, the peer seeded the chest with its 25 gold and the take
    // of the tanto A's engine holds was refused ('gone'). A placed ref is a real one (the fallback
    // seed's rule, fallbackSeedable), and the effect only ever becomes its causer's own fact.
    // Finding 622: an actor is not in that table (it lists what a player activates), so a ref a quest
    // touches (phase-refs.json) counts too: Neminda's orders, the slaves Savile Imayn sells.
    const noteStop = (): void => { // finding 1444
      if (kind !== 'combat' || player.system || args.on === true) return;
      if (this.stoppedBy.size > 1024) this.stoppedBy.clear();
      this.stoppedBy.set(`${ref.key}|${player.id}`, Date.now());
      if (this.fightsAwaited.has(`${ref.key}|${player.id}`)) this.fightsAwaited.set(`${ref.key}|${player.id}`, false); // finding 2140
    };
    if (!player.system && !cellsVisible(player.cellKey, cellKey) && !this.cells.has(cellKey)
        && this.contentRefPos?.(cellKey, ref.key) === undefined && this.contentRefId?.(cellKey, ref.key) === undefined
        && this.refHome(player, cellKey, ref.key) === undefined) { // finding 760: it stands there in their world
      // Finding 2462: a script's ORDER is said a frame before its cell. It waits for that cell with the others and is judged there
      // (scriptorders.ts); of what it did to the world nothing is noted from here, for nobody has loaded the room yet.
      if (args.order === true && ORDER_KINDS.has(kind) && this.acceptScriptOrders && script !== undefined && !script.startsWith('@')) {
        metrics.scriptEffects.inc({ kind, result: 'early' });
        noteStop();
        delete args.actors;
        this.enqueue(() => this.giveOrder(player, { kind, cellKey, ref, args, script, ...(stored ? { stored: true } : {}) }).then(() => undefined));
        return;
      }
      metrics.scriptEffects.inc({ kind, result: 'out_of_reach' });
      log('warn', 'object.out_of_reach', { from: player.name, name: 'ScriptEffect', at: player.cellKey ?? null, cellKey });
      return;
    }
    metrics.scriptEffects.inc({ kind, result: 'accepted' });
    if (kind === 'combat' && !player.system && player.charId) this.noteLineFight(player, cellKey, ref, args, script);
    noteStop();
    if (kind === 'move' && !player.system) { // OT3-278 (wire F2): the cause a position claim needs
      const mk = `${player.id}|${ref.key}`;
      this.moveEffects.delete(mk); // re-inserted last: the map is pruned oldest-first
      this.moveEffects.set(mk, { at: Date.now(), ...(script !== undefined ? { script } : {}) });
      if (this.moveEffects.size > 4096) this.moveEffects.delete(this.moveEffects.keys().next().value!);
      this.pendingPositions.get(mk)?.decide();
    }
    const { causerCharId } = countedCauserOf(player, body, this.roster, 'ScriptEffect');
    const effect: ScriptEffect = {
      kind, cellKey, key: ref.key, args, ...(script !== undefined ? { script } : {}),
      fromId: player.id, system: player.system === true, ...(causerCharId !== undefined ? { causerCharId } : {}),
    };
    // move / ai come once per settled pose per ref; the rest are rare quest beats.
    log(kind === 'move' || kind === 'ai' ? 'debug' : 'info', 'world.script_effect', {
      from: player.name, kind, cellKey, key: ref.key, script: script ?? null, causer: causerCharId ?? null,
    });
    // Finding 630: is this a Resurrect of an actor that is dead in the causer's own world only?
    // Only a ref the content's scripts do resurrect: a made-up order would stand any quest actor a
    // player killed up again, to be looted again.
    const ordered = kind === 'resurrect' && args.order === true && !player.system && this.acceptScriptOrders;
    const words = ordered && this.risesForWords?.(cellKey, ref.key) === true;
    const mayRise = words || (ordered && this.scriptRiseTarget?.(cellKey, ref.key) === true);
    const row = mayRise ? this.cells.getCached(cellKey) : undefined;
    // Finding 2264: Dandras Vules attacks on sight, so his is a shared death: while it stands, one of his killers' pages may have him rise.
    const killers = row?.actorDeaths?.[ref.key]?.by;
    if (words && row?.actorDeaths?.[ref.key] !== undefined && (causerCharId === undefined || killers?.includes(causerCharId) !== true)) return; // nobody else has him rise: it would undo the killers' own order
    const rises = mayRise && causerCharId !== undefined && (words ? killers?.includes(causerCharId) === true : row?.actorDeaths?.[ref.key] === undefined)
      && this.viewerFacts?.(causerCharId, cellKey)?.[ref.key]?.t === 'dead';
    const home = this.effectHome(player, causerCharId, cellKey, ref.key, kind === 'move' && typeof args.destCellKey === 'string' ? args.destCellKey : undefined); // OT3-271, finding 760
    const homeDoc = kind === 'move' || kind === 'kill' ? this.cells.getCached(home) : undefined;
    const riseInBase = rises && row?.enabled?.[ref.key] !== false && this.refInBase(cellKey, ref.key);
    const alsoRises = words && rises ? this.roster.humansInWorld().filter((p) => p.charId !== causerCharId && killers!.includes(p.charId) && cellsVisible(p.cellKey, cellKey)) : [];
    // OT3-265: an effect on a phase-relevant ref becomes the causer's fact.
    // Finding 645: an item put on an escort's body away from home is judged as at home, where the ref is known.
    const bodyHome = kind === 'additem' && causerCharId === player.charId ? this.escortBodyHome(player, cellKey, ref.key) : undefined;
    const verdict = kind === 'resurrect' && !rises ? undefined : this.phaseCapture?.capture({
      kind: kind as CaptureEvent['kind'], origin: 'effect', cellKey: bodyHome ?? home, refKey: ref.key, fromId: player.id, system: player.system === true,
      ...(causerCharId !== undefined ? { causerCharId } : {}), ...(script !== undefined ? { script } : {}),
      ...(rises ? { baseOn: riseInBase } : {}),
      ...(stored ? { stored: true } : {}), // finding 2543
      // Finding 760: placed while the world does not show it (Startup hid it): it is still hidden.
      ...(homeDoc && this.baseOnOf(homeDoc, home, ref.key) === false ? { baseOn: false } : {}),
      args: {
        ...(typeof args.level === 'number' ? { level: args.level } : {}), ...(typeof args.item === 'string' ? { item: args.item } : {}),
        ...(typeof args.count === 'number' ? { count: args.count } : {}), ...(typeof args.x === 'number' ? { x: args.x } : {}),
        ...(typeof args.y === 'number' ? { y: args.y } : {}), ...(typeof args.z === 'number' ? { z: args.z } : {}),
        ...(typeof args.rotZ === 'number' ? { rotZ: args.rotZ } : {}),
        ...(typeof args.destCellKey === 'string' ? { destCellKey: args.destCellKey } : home !== cellKey ? { destCellKey: cellKey } : {}),
        ...(typeof args.deleted === 'boolean' ? { deleted: args.deleted } : {}),
      },
    });
    // OT3-272: remember it, so the engine's own report of the same item move (OT3-72) does not
    // land in a container on top of the fact (phase/inventory.ts InvEcho).
    if ((kind === 'additem' || kind === 'removeitem') && (bodyHome !== undefined || this.phaseCapture?.relevant(home, ref.key) === true)
      && typeof args.item === 'string' && typeof args.count === 'number' && Number.isInteger(args.count) && args.count > 0) {
      this.invEcho.note(cellKey, ref.key, args.item, kind === 'additem' ? args.count : -args.count, {
        system: player.system === true, fromId: player.id,
        ...(causerCharId !== undefined && (verdict === 'captured' || verdict === 'refused') ? { charId: causerCharId, fact: verdict === 'captured' } : {}),
      });
      if (kind === 'additem' && verdict === 'captured' && causerCharId !== undefined && !player.system
        && this.factsFor(player, bodyHome ?? home)?.[ref.key]?.t === 'dead') { // finding 482
        const { item, count } = args as { item: string; count: number };
        this.enqueue(() => this.deathGift(causerCharId, cellKey, ref.key, item, count), cellKey);
      }
      // The peer seeded the row before this attributed report arrived: its seed held this effect.
      const late = causerCharId !== undefined && verdict === 'captured'
        ? this.invEcho.lateSeed(cellKey, ref.key, args.item, kind === 'additem' ? args.count : -args.count) : 0;
      const row = late !== 0 ? this.cells.getCached(cellKey)?.containers[ref.key] : undefined; // seeded just now: cached
      if (row) {
        const fix = { [args.item]: -late };
        row.items = withInvDelta(row.items, fix);
        if (row.origin) row.origin = withInvDelta(row.origin, fix);
        row.stateSeq += 1;
        this.cells.markDirty(cellKey);
        log('info', 'world.container_seed_corrected', { cellKey, key: ref.key, item: args.item, n: -late });
      }
    }
    // OT3-799 (s712 on 31b30b2e): A SCRIPT KILL OF A QUEST CARRIER PAYS AT ITS CAPTURE. Dandras dies by
    // his greeting's SetHealth 0 on A's client only; captured as A's `dead` fact, the peer's copy is
    // HIDDEN in A's phase (facts.ts), not killed, so the peer never reports the death and the
    // actorDeath path never runs. Paid here, to the characters the kill is a fact of.
    if (kind === 'kill' && verdict === 'captured' && causerCharId !== undefined) {
      const rec = this.contentRefId?.(cellKey, ref.key);
      if (rec !== undefined) this.payCapturedDeath(cellKey, ref.key, rec, 'kill', causerCharId);
    }
    this.onScriptEffect?.(effect);
    // Finding 630: A SCRIPT STANDS UP AN ACTOR THIS CHARACTER KILLED IN THEIR OWN WORLD. Colony-
    // Spriggan1-4 and treesprigScript die three times and RitualTransform's innocent twice: 1 s after
    // the death the script orders Resurrect, then a fight and stronger stats. The death was the
    // character's `dead` fact, so the order was refused (absent_in_phase) and the fact stood: she
    // never rose, `deathvar` never reached 3, and CO_10, BM_Trees' seeds and the Rite's cure ended
    // there. The capture above took the fact back. An actor the shared world shows too rises as
    // this character's own copy (the fork StartCombat makes next, OT3-358), at once: the orders
    // that follow (BecomeWerewolf, ModHealth) must not land on the body every other player sees.
    if (words && rises && verdict === 'captured') {
      // Finding 2264: it is the shared one who gets up, by the order itself (below), as the forest's spriggans do. A copy cannot be made of a dead
      // one. His killers' deaths are taken back, so that each of their pages may hear him; what he says kills him for whoever hears it.
      this.dropDeadHides(cellKey, ref.key);
      for (const p of alsoRises) {
        if (this.viewerFacts?.(p.charId, cellKey)?.[ref.key]?.t === 'dead') this.phaseCapture?.capture({ kind: 'resurrect', origin: 'effect', cellKey: home, refKey: ref.key,
          fromId: player.id, system: false, causerCharId: p.charId, derived: true, baseOn: true, args: {} });
      }
      log('info', 'quest.rises_for_words', { cellKey, refKey: ref.key, name: player.name, killers: 1 + alsoRises.length });
    } else if (rises && verdict === 'captured') {
      this.dropDeadHides(cellKey, ref.key);
      if (causerCharId !== undefined) this.noteRaised(cellKey, ref.key, this.viewerPhaseKey(player, cellKey) ?? BASE_PHASE, true, causerCharId);
      const forked = riseInBase ? this.forkForOrder(player, ref, cellKey) : undefined;
      log('info', 'phase.risen', { cellKey, refKey: ref.key, name: player.name, script: script ?? null, inBase: riseInBase, fork: forked ?? null });
      if (forked === 'forked' || forked === 'already') return; // the copy stands up alive
    }
    // Finding 115: A SCRIPT'S SetDelete OF A PLACEMENT IT MADE ENDS THE PLACEMENT. Retail's
    // effect rings (glenmoril_ring_bm, hroldar_ring, ulfgar_ring, ritual_ring) are PlaceAtPC'd,
    // cast their visual, disable and SetDelete themselves 3 s later. The placement (OT3-75) was
    // stored and nothing removed it, so every later visitor's engine (and the placer's after a
    // relog) built the ring again and its script replayed the spell. Only the placer's own report
    // (or the peer's) counts: anyone else could delete a friend's drop this way.
    if (kind === 'setdelete' && args.deleted !== false && args.order !== true && ref.kind === 'net') {
      this.enqueue(async () => {
        if (!this.cells.has(cellKey)) return; // no doc, no placement: mint none
        const doc = await this.cells.get(cellKey);
        const p = doc.placed[ref.key];
        if (!p || (p as { actor?: boolean }).actor === true) return;
        if (!player.system && p.byAccount !== player.accountKey) return;
        delete doc.placed[ref.key];
        delete doc.moved[ref.key];
        delete doc.locks[ref.key];
        delete doc.unlocked?.[ref.key];
        delete doc.traps?.[ref.key];
        delete doc.disarmed?.[ref.key];
        delete doc.doors[ref.key];
        delete doc.containers[ref.key];
    delete doc.stuckArrows?.[ref.key];
        delete doc.stuckArrows?.[ref.key];
        forgetHome(doc, ref.key);
        this.cells.markDirty(cellKey);
        this.relayCell(cellKey, 'ObjectDelete', { net: ref.netId, cellKey, byId: player.id });
        log('info', 'world.placed_script_deleted', { cellKey, netId: ref.netId, recordId: p.recordId, by: player.name, script: script ?? null });
      }, cellKey);
    }
    // OT3-291: the client withheld it from its puppet; the holder must carry it out.
    // OT3-561: only with [sharing] scriptClasses on. With it off an honest engine never marks an
    // order (puppets.hpp ordersPuppet needs a class table), so an order then is a forged one: any
    // client could knock out, set hostile or set fighting any NPC in sight for everyone.
    if (args.order === true) {
      // Finding 055: a DIALOGUE RESULT's NPC-on-NPC fight (Therana->StartCombat "Ra'Zahr") comes as
      // an order whatever the class table (mwmp dialogueOrdersFight): admitted only for a line the
      // content has, from a player in (or just out of) a conversation; the peer checks the actor.
      delete args.actors;
      if (!player.system && script?.startsWith('@dialogue:')) {
        const actors = this.dialogueFightOf(player, kind, args, script) ?? this.dialogueCastOf(player, kind, args, script);
        if (!actors) {
          metrics.scriptEffects.inc({ kind, result: 'order_refused' });
          log('warn', 'world.script_order_forged', { from: player.name, kind, cellKey, key: ref.key, script, why: 'not a dialogue fight or cast' });
          return;
        }
        args.actors = actors;
        this.enqueue(() => this.giveOrder(player, { kind, cellKey, ref, args, script }).then(() => undefined));
        return;
      }
      if (!this.acceptScriptOrders && !player.system) {
        // Finding 056: with no class table an honest client orders a global script's calm on a
        // puppet (mwmp globalScriptOrdersPuppet): admitted for a calming line of a script the
        // content's dialogue results start, from a player in (or just out of) a conversation.
        const calm = script !== undefined && !script.startsWith('@') ? this.dialogueCalmOf(player, kind, args, script) : undefined;
        if (calm) {
          args.actors = calm;
          this.enqueue(() => this.giveOrder(player, { kind, cellKey, ref, args, script }).then(() => undefined));
          return;
        }
        metrics.scriptEffects.inc({ kind, result: 'order_refused' });
        // Such a global script's other AI lines now come as orders from every honest client too
        // (the peer runs that script itself): noted at debug, not as a forgery.
        const fromGlobal = script !== undefined && !script.startsWith('@') && (kind === 'aisetting' || (kind === 'combat' && args.on !== true));
        log(fromGlobal ? 'debug' : 'warn', 'world.script_order_forged', { from: player.name, kind, cellKey, key: ref.key, ...(fromGlobal ? { script, why: 'not a content calm' } : {}) });
        return;
      }
      this.enqueue(() => this.giveOrder(player, { kind, cellKey, ref, args, script, ...(stored ? { stored: true } : {}) }).then(() => undefined));
    }
  }

  /** Finding 2157: SWITCHED ON, THEN ORDERED. A script's Enable and its next line leave a page in one frame. The switch
   *  asks for the cell state on the cell's lane, and an order (the global lane) already queued goes before it: the simulator
   *  gave the order to an actor that was still switched off. What the simulator is owed of this cell is sent first. Orders
   *  run one at a time, so they keep their own order. */
  private async giveOrder(p: Player, o: OrderInput, settledReturn?: boolean): Promise<OrderResult> {
    await this.giveHeld(p); // theirs that waited for this cell were said before this one
    const holder = this.roster.get(this.authority.holderOf(o.cellKey) ?? -1);
    if (holder?.system === true && this.stateOwed.has(`${holder.id}|${o.cellKey}`)) await this.sendCellStateNow(holder, o.cellKey);
    return this.scriptOrders.handle(p, o, settledReturn);
  }
  private async giveHeld(p: Player): Promise<void> {
    for (const o of this.scriptOrders.takeArrived(p)) { // one that fails takes no other along
      await this.giveOrder(p, o).catch((err) => log('error', 'world.script_order_cell_failed', { from: p.name, key: o.ref.key, error: String(err) }));
    }
  }
  /** Finding 2462 (server.ts): `p` is in a new cell: what its scripts ordered a frame too early (scriptorders.ts). */
  ordersArrived(p: Player): void {
    for (const body of this.spawnsLater.get(p) ?? []) this.enqueue(() => this.spawn(p, body), this.laneOf(body)); // finding 2543
    this.spawnsLater.delete(p);
    this.enqueue(() => this.giveHeld(p));
  }
  /** `<player id>|<cell>`: a cell state asked for (sendCellState) and not begun yet. Simulators only. */
  private readonly stateOwed = new Set<string>();

  /** OT3-358: this character's own copy of a story actor, for a fight their script orders. */
  private forkForOrder(p: Player, ref: ObjRef, cellKey: string) {
    const home = this.refHome(p, cellKey, ref.key) ?? cellKey;
    return (this.storyRelevant?.(home, ref.key, undefined) === true ? this.onCombatOrderFork?.(p, home, ref.key) : undefined) ?? 'not_forkable' as const;
  }

  /** Finding 1360: does this character now have a copy of the NPC for a walk? Only where the original itself stands. */
  private walkCopy(p: Player, refKey: string, cellKey: string): WalkCopy {
    if (this.comingCopy(p, cellKey, refKey) !== undefined) return 'full'; // moved here for them, and their copy does not run yet (1992)
    const got = (this.refHome(p, cellKey, refKey) ?? cellKey) === cellKey ? this.onWalkOrder?.(p, cellKey, refKey) : undefined;
    return got === 'forked' || got === 'already' ? 'copy' : got === 'capped' ? 'full' : 'none';
  }

  /** Finding 055: the actors this dialogue-result combat order may move (a fight the content's
   *  dialogue results start, by the speaker the script names, on that target), or undefined when it
   *  is none: not a fight on another actor, no such line, or no conversation behind it. */
  private dialogueFightOf(player: Player, kind: string, args: Record<string, JsLike>, script: string): string[] | undefined {
    if (kind !== 'combat' || args.on !== true || typeof args.target !== 'string') return undefined;
    const target = args.target.toLowerCase();
    if (target === 'player') return undefined;
    const talking = player.lastTalkKey !== undefined && this.talkingTo?.(player.lastTalkKey, player.id) === true;
    if (!talking) return undefined;
    const actors = this.dialogueFightActors?.(script.slice('@dialogue:'.length), target) ?? [];
    return actors.length > 0 ? actors : undefined;
  }

  /** Finding 1379: a quest line that cannot be said again set its NPC on the player (the fight itself is their combat
   *  claim), or a line called him off. Only a line the content has, from a conversation the server granted. */
  private noteLineFight(player: Player, cellKey: string, ref: ObjRef, args: Record<string, JsLike>, script: string | undefined): void {
    if (args.on === false) { this.onQuestFight?.over(player, ref.key); return; }
    if (args.on !== true || script?.startsWith('@dialogue:') !== true || String(args.target).toLowerCase() !== 'player') return;
    if (player.lastTalkKey === undefined || this.talkingTo?.(player.lastTalkKey, player.id) !== true) return;
    const speaker = script.slice('@dialogue:'.length);
    const actor = this.contentRefId?.(cellKey, ref.key) ?? (ref.key === player.lastTalkKey ? speaker : undefined);
    const quests = actor === undefined ? [] : this.questAttackQuests?.(speaker, actor) ?? [];
    if (quests.length > 0) this.onQuestFight?.begun(player, { kind: 'combat', cellKey, ref, args: { on: true, target: 'player' }, script }, quests);
  }

  /** Finding 1375: the actors that may carry out this dialogue-result cast order (a spell the speaker's
   *  results have them cast at the player), or undefined: not a cast at the player, no such line, or no
   *  conversation behind it. */
  private dialogueCastOf(player: Player, kind: string, args: Record<string, JsLike>, script: string): string[] | undefined {
    if (kind !== 'cast' || typeof args.spell !== 'string' || typeof args.target !== 'string' || args.target.toLowerCase() !== 'player') return undefined;
    if (player.lastTalkKey === undefined || this.talkingTo?.(player.lastTalkKey, player.id) !== true) return undefined;
    const actors = this.dialogueCastActors?.(script.slice('@dialogue:'.length), args.spell) ?? [];
    return actors.length > 0 ? actors : undefined;
  }

  /** Finding 056: the actors this order from a dialogue-started global script may calm (a
   *  StopCombat, or a SetFight to the value a calming line of `script` sets), or undefined: not a
   *  calm, no such line, or no conversation behind it (the script runs on the frame after the
   *  result, inside the conversation). */
  private dialogueCalmOf(player: Player, kind: string, args: Record<string, JsLike>, script: string): string[] | undefined {
    let actors: string[] | undefined;
    if (kind === 'combat' && args.on !== true && args.target === undefined) actors = this.dialogueCalmActors?.(script, 'stopcombat');
    else if (kind === 'aisetting' && args.op === 'set' && args.setting === 'fight' && typeof args.value === 'number') {
      actors = this.dialogueCalmActors?.(script, 'fight', args.value);
    }
    if (!actors || actors.length === 0) return undefined;
    const talking = player.lastTalkKey !== undefined && this.talkingTo?.(player.lastTalkKey, player.id) === true;
    return talking ? actors : undefined;
  }

  private async door(player: Player, body: LTable): Promise<void> {
    const got = await this.docAndRef(player, body, 'DoorState');
    if (!got) return;
    const { doc, ref, cellKey } = got;
    const open = body.get('open');
    if (ref.kind !== 'ref' || typeof open !== 'boolean') { // doors are content refs only
      this.invalid(player, 'DoorState');
      return;
    }
    if (!player.system) player.lastDoorAt = player.questTriggerAt = Date.now(); // #361: a door used is a teleport explained
    // OT3-272: a swing by someone whose world holds a lock fact on this door is theirs: not
    // stored; an OPEN swing reaches the sim peer (their avatar must pass, #199) and only the
    // viewers it can be open for (inventory.ts doorOpenRelayed).
    const { docLock: myLock, fact: mine } = this.lockView(player, doc, cellKey, ref.key); // OT3-1619
    const content = this.contentLock?.(cellKey, ref.key);
    // Locked for the swinger (their quest lock, or a content lock only someone else's quest
    // opened): refused, stored and relayed nowhere (inventory.ts lockRefused).
    if (open && !player.system && lockRefused(myLock, mine, content)) {
      metrics.phaseRefused.inc({ event: 'DoorState' });
      log('info', 'world.door_locked_for_viewer', { player: player.name, cellKey, key: ref.key });
      return;
    }
    const skip = !open ? undefined : (p: Player) => p.system !== true && p.id !== player.id
      && !doorOpenRelayed(docLockFor(doc, ref.key, p.charId), mine, this.factsFor(p, cellKey)?.[ref.key], content);
    // OT3-381: opened by hand for this character only: their swing is theirs too (not stored).
    // Finding 524: and so is the peer's when a companion opens a door only its leader has unlocked (`own`).
    if (privateSwing(mine) || (!player.system && myLock !== doc.locks[ref.key]) || (player.system && open && body.get('own') === true)) {
      this.relayCell(cellKey, 'DoorState', { ...objRefToJs(ref), cellKey, open, byId: player.id }, skip);
      return;
    }
    // OT3-1063 finding 654: a full map forgets its oldest swing, it does not stop the doors. Refusing
    // here left every door not listed yet shut on the others' screens and for the sim peer.
    if (cellMapFull(doc.doors, ref.key, cellKey, 'doors', player.name)) delete doc.doors[Object.keys(doc.doors)[0]!];
    doc.doors[ref.key] = open;
    this.cells.markDirty(cellKey, NO_COPIES);
    this.relayCell(cellKey, 'DoorState', { ...objRefToJs(ref), cellKey, open, byId: player.id }, skip);
  }

  // ------------------------------------------------------------- containers

  // OT3-278 (containers): THE HOLDER IS ASKED FOR A FIRST SEED. Since OT3-130 only the cell's
  // holder (the sim peer) may make a container's first contents canonical, and nothing on the
  // peer opened a chest, a plant or a merchant by itself: a human's first open in a held cell
  // got no state, every take answered `nostate`, and a purchase was undone. Now such an open is
  // PARKED and the holder is sent ContainerSeedAsk; its ContainerOpen seeds the row as before and
  // every parked opener (and every take/put/gold op that came in meanwhile) is then served from
  // it. A holder that does not answer within `seedWaitMs` (an old peer, a ref it cannot resolve)
  // falls back to the first opener's own roll (bounded like any trusted first open), so nobody is
  // left at "still opening"; `[economy] containerSeedFallback = false` keeps them waiting instead.
  private seedWaitMs = 2500;
  private seedFallback = true;
  private readonly seedAsks = new Map<string, {
    waiters: { player: Player; body: LTable }[];
    ops: { player: Player; body: LTable }[];
    timer?: ReturnType<typeof setTimeout>;
  }>();
  /** OT3-1063 finding 552: a creation started again: what its first run took, opened or unlocked in
   *  these cells is there again (the ring in the courtyard barrel, which the captain's door asks for). */
  forgetCharacter(charId: string, cellKeys: Iterable<string>): void {
    for (const cellKey of cellKeys) this.enqueue(async () => { // behind the first run's own last ops there
      if (!this.cells.has(cellKey)) return;
      const n = pruneCharacters(await this.cells.get(cellKey), (id) => id === charId);
      if (n === 0) return;
      this.cells.markDirty(cellKey);
      log('info', 'world.creation_restarted', { charId, cellKey, entries: n });
    }, cellKey);
  }

  /** Finding 656: how often, and how many times, an ask looks for the holder its cell has not got yet. A
   *  joining player's cell is held about 2-4 s after they arrive (server.ts JOIN_SETTLE_MS + a pass). */
  private static readonly SEED_HOLDER_POLL_MS = 250;
  private static readonly SEED_HOLDER_POLLS = 40;
  setContainerSeeding(waitMs: number, fallback: boolean): void {
    this.seedWaitMs = Math.max(0, waitMs);
    this.seedFallback = fallback;
  }

  private askSeed(player: Player, body: LTable, cellKey: string, ref: ObjRef, refKey: string, holder: number | undefined): void {
    const k = `${cellKey}|${refKey}`;
    const ask = this.seedAsks.get(k);
    if (ask) {
      if (!ask.waiters.some((w) => w.player === player)) ask.waiters.push({ player, body });
      return;
    }
    this.seedAsks.set(k, { waiters: [{ player, body }], ops: [] });
    if (holder === undefined) this.awaitSeedHolder(player, cellKey, ref, refKey, 0); else this.sendSeedAsk(player, cellKey, ref, refKey, holder);
  }

  /** OT3-1063 finding 656: nobody holds the cell yet: the ask goes out when somebody does. */
  private awaitSeedHolder(player: Player, cellKey: string, ref: ObjRef, refKey: string, polls: number): void {
    const k = `${cellKey}|${refKey}`;
    const ask = this.seedAsks.get(k);
    if (!ask) return;
    const next = async (): Promise<void> => {
      if (this.seedAsks.get(k) !== ask) return; // answered meanwhile
      const holder = this.authority.holderOf(cellKey);
      if (holder !== undefined) this.sendSeedAsk(player, cellKey, ref, refKey, holder);
      else if (polls + 1 >= WorldState.SEED_HOLDER_POLLS || !ask.waiters.some((w) => this.online(w.player))) await this.seedTimedOut(k, cellKey);
      else this.awaitSeedHolder(player, cellKey, ref, refKey, polls + 1);
    };
    ask.timer = guardedTimeout('seed_poll', () => this.enqueue(next, cellKey), WorldState.SEED_HOLDER_POLL_MS);
    ask.timer.unref?.();
  }

  private sendSeedAsk(player: Player, cellKey: string, ref: ObjRef, refKey: string, holder: number): void {
    const k = `${cellKey}|${refKey}`;
    const ask = this.seedAsks.get(k);
    if (!ask) return;
    ask.timer = guardedTimeout('seed_timeout', () => this.enqueue(() => this.seedTimedOut(k, cellKey), cellKey), this.seedWaitMs);
    ask.timer.unref?.();
    const hp = this.roster.get(holder);
    // OT3-678: the opener's copy of a ref that stands here from another cell is the holder's
    // variant of it (phase/relocate.ts), so the holder is asked about THAT body.
    const vphase = this.foreignVariantFor(player, cellKey, refKey);
    // ...and a corpse already asked for at its death (seedVariantCorpse) is on its way: the
    // opener only waits for it (a second, unnamed ask would be answered from the original).
    const now = Date.now();
    const onItsWay = vphase === undefined && [...this.variantSeeds].some(([vk, v]) => v.until >= now && vk.startsWith(`${k}|`));
    if (!onItsWay) hp?.peer.sendEvent('ContainerSeedAsk', { ...objRefToJs(ref), cellKey, ...(vphase !== undefined ? { [VARIANT_FIELD]: vphase } : {}) });
    log('info', 'world.container_seed_ask', { player: player.name, cellKey, key: refKey, holder, ...(vphase !== undefined ? { phase: vphase } : {}) });
  }

  // OT3-678: THE CONTAINER OF A RELOCATED NPC. A quest script moved R from its home cell H to D
  // for a character (a `moved` fact, phase/relocate.ts), and the holder stands a copy of R in D
  // for that character's phase K (an at-rest variant). Every other request about R from a K
  // viewer already reached the copy (variantRouteFor); a container open did not: the holder was
  // asked about "R in D", resolved the ORIGINAL (alive, in H), answered for H, and the ask for D
  // timed out. No barter with a relocated merchant, no loot from one killed (s460: Brallion's
  // ring, "container op rejected: nostate"). Now the ask names the copy (`vphase`), the holder
  // reads the copy and answers with the same name, and that read seeds the row (D, R). The row
  // key is unambiguous: R's own row lives in H's doc, and every character loots their own view
  // of a row (OT3-82), so two phases with a copy of R in D share nothing but the first contents.
  // Never for a variant in its home cell (a fork): the row there is the original's.
  private foreignVariantFor(p: Player, cellKey: string, refKey: string): string | undefined {
    const vphase = this.variantRouteFor(p, cellKey, refKey);
    return vphase !== undefined && this.variants.get(cellKey, refKey, vphase)?.from !== undefined ? vphase : undefined;
  }
  /** cell|ref|phase -> a corpse the holder was asked about at its death (seedVariantCorpse). */
  private readonly variantSeeds = new Map<string, { until: number; recordId?: string; own?: ContainerItems; laid?: Record<string, number>; gifts?: { charId: string; items: Record<string, number> }[] }>();

  /** OT3-678: a relocated copy just died and its phase is about to lose it (the killers' `dead`
   *  fact takes the place of `moved`, so the holder drops the body with its next cell state).
   *  Ask the holder for the corpse NOW, before that state is sent: its answer is the row the
   *  killers loot from the body still lying on their screens. No answer (an older peer): no row,
   *  as before. Finding 566: `gifts` = what each killer's own quests had handed the NPC (or taken from it):
   *  theirs to find on the body, and not in the row, which is everybody's. */
  seedVariantCorpse(cellKey: string, refKey: string, phase: string, recordId?: string, gifts?: { charId: string; items: Record<string, number> }[], chars: string[] = []): boolean {
    const ref = parseRefKey(refKey);
    const holder = this.authority.holderOf(cellKey);
    const hp = holder === undefined ? undefined : this.roster.get(holder);
    if (!ref || hp?.system !== true || this.variants.get(cellKey, refKey, phase)?.from === undefined) return false;
    const { from, pose } = this.variants.get(cellKey, refKey, phase)!;
    if (from !== undefined && pose && chars.length > 0) this.noteFarBody(cellKey, refKey, from, chars, pose); // finding 1143
    const now = Date.now();
    if (this.variantSeeds.size > 256) for (const [k, v] of this.variantSeeds) if (v.until < now) this.variantSeeds.delete(k);
    const own = this.variants.get(cellKey, refKey, phase)?.ownThings; // finding 740
    this.variantSeeds.set(`${cellKey}|${refKey}|${phase}`, { until: now + this.seedWaitMs + VARIANT_SEED_GRACE_MS, ...(recordId ? { recordId } : {}), ...(own ? { own } : {}),
      laid: this.variantInv(cellKey, refKey, phase) ?? {}, ...(gifts?.length ? { gifts } : {}) });
    hp.peer.sendEvent('ContainerSeedAsk', { ...objRefToJs(ref), cellKey, [VARIANT_FIELD]: phase });
    log('info', 'world.container_seed_ask', { player: null, cellKey, key: refKey, holder, phase, why: 'relocated_corpse' });
    return true;
  }

  // OT3-1063 (finding 069): A PRIVATE FIGHT'S CORPSE BELONGS TO ITS KILLERS (DECISIONS-V2 OT3-644),
  // AND THEY LOOT IT AS IN VANILLA. A fork's copy and its inventory live only on the holder, the
  // copy goes with the cell state that writes the members' `dead` fact, and that fact puts the
  // ref out of their phase: every open of the body still lying on their screens was refused
  // absent_in_phase (live, release 7: three killers of Thavere Vedrano, 19 refusals), and the
  // original's row is the living NPC's (everyone else's). So at the copy's death the holder is
  // asked for that body (as OT3-678 asks for a relocated copy's), before the fact is written; its
  // answer becomes a row of its own (`forkCorpses`) that only the fork's members open, each from
  // their own copy (containerView, OT3-82). The quest items questloot.ts already paid are not in
  // it. No answer by FORK_CORPSE_WAIT_MS, or nothing left to take: the body is taken off their
  // screens (OT3-758's hide), so it never invites a take the server must refuse.
  static FORK_CORPSE_WAIT_MS = 8000;
  static FORK_CORPSE_TTL_MS = 6 * 3600_000; // finding 1140: the body lies there as long (7 game days; vanilla: 3)
  static KEPT_CORPSE_TTL_MS = 14 * 86400_000; // after this only what there is one of is still on it (finding 1844)
  static MAX_FORK_CORPSES = 32; // per cell (the oldest goes)
  static MAX_FORK_CORPSE_CHARS = 256; // (a full world: finding 1847) earlier killers whose body a new kill of the actor keeps (finding 782), beside those of `bodyWaits`
  private readonly forkCorpseAsks = new Map<string, ForkCorpseAsk>();
  /** Finding 2364: how long an answer that missed FORK_CORPSE_WAIT_MS is still taken. He is dead for his killers for good, so
   *  what he had on him was lost with it. The simulator reads the body when it comes to the ask, before the order after it that
   *  takes the body away or stands him up again, so its answer is about that body however late it is.
   *  Less than the four minutes after which somebody a quest needs stands again. */
  static FORK_CORPSE_LATE_MS = 3 * 60_000;

  /** OT3-1063 (finding 482): AN ITEM THE ACTOR'S OWN DEATH SCRIPT PUTS ON THE BODY. girasscript (the 2000
   *  gold HR_BillCollect asks for), enohlaaluscript (the Sanguine items handed in), staceyscript
   *  (Skeleton_key): OnDeath runs on each killer's engine once the server has written their `dead` fact, and an
   *  invDelta cannot stand beside that fact, so the gift was lost. It goes on that killer's own copy of the
   *  body, or waits for the holder's answer. One gift per item, killer and body: OnDeath runs once. */
  private async deathGift(charId: string, cellKey: string, refKey: string, itemId: string, n: number): Promise<void> {
    const item = itemId.toLowerCase();
    if (PROTO_KEYS.has(item) || itemCount(n, item) === undefined) return;
    for (const [k, ask] of this.forkCorpseAsks) {
      if (!k.startsWith(`${cellKey}|${refKey}|`) || !ask.chars.includes(charId)) continue;
      const gifts = (ask.gifts ??= []);
      if (gifts.length < MAX_INV_DELTA_ITEMS * ask.chars.length && !gifts.some((g) => g.charId === charId && g.item === item)) gifts.push({ charId, item, n });
      return;
    }
    const doc = this.cells.getCached(cellKey) ?? (await this.cells.get(cellKey));
    const row = doc?.forkCorpses?.[refKey];
    if (row?.chars.includes(charId)) this.giveToCorpse(cellKey, refKey, row, charId, item, n);
    else if (this.followerPacks?.gift(charId, refKey, item, n)) log('info', 'phase.fork_corpse_gift', { cellKey, refKey, item, n }); // finding 743
    else {
      // Finding 1621: a body everybody shares (the clans' vampires are Fight 90): nobody had the dust he turns to. It waits for
      // this character's own copy (openBody), once for this death.
      const d = doc?.actorDeaths?.[refKey];
      if (typeof d !== 'object') return;
      const mine = ((d.gifts ??= {})[charId] ??= {});
      if (Object.hasOwn(mine, item) || Object.keys(mine).length >= MAX_INV_DELTA_ITEMS) return;
      mine[item] = n;
      this.cells.markDirty(cellKey);
      log('info', 'world.shared_corpse_gift', { cellKey, refKey, item, n });
    }
  }
  /** Findings 645, 743: the home cell of an NPC whose body lies in `cellKey` (or is being asked for) since it
   *  died walking with this character: the `dead` fact is filed there, and the ref may be no phase ref here. */
  private escortBodyHome(p: Player, cellKey: string, refKey: string): string | undefined {
    if (p.system === true || !p.charId) return undefined;
    const pack = this.followerPacks?.row(p.charId, refKey);
    if (pack?.dead === cellKey) return pack.home;
    for (const [k, ask] of this.forkCorpseAsks) if (ask.walk && k.startsWith(`${cellKey}|${refKey}|`) && ask.chars.includes(p.charId)) return ask.walk.home;
    return undefined;
  }
  private giveToCorpse(cellKey: string, refKey: string, row: NonNullable<CellDoc['forkCorpses']>[string], charId: string, item: string, n: number): void {
    const had = ((row.gifts ??= {})[charId] ??= []);
    if (had.includes(item) || had.length >= MAX_INV_DELTA_ITEMS) return;
    had.push(item);
    // Finding 646: with script classes off the holder ran the same script on its copy, and its answer
    // (`origin`) holds the item already. An actor who owned that many of it from the start loses one gift.
    const held = (row.origin ?? []).reduce((sum, i) => sum + (i.id.toLowerCase() === item ? i.n : 0), 0);
    if (held >= n) { log('info', 'phase.fork_corpse_gift_held', { cellKey, refKey, item, n, held }); this.cells.markDirty(cellKey); return; }
    const view = containerView(row, charId, false, true);
    const stack = view.items.find((i) => i.id.toLowerCase() === item && !i.st);
    if (stack) stack.n += n; else view.items.push({ id: item, n });
    view.stateSeq += 1;
    this.cells.markDirty(cellKey);
    log('info', 'phase.fork_corpse_gift', { cellKey, refKey, item, n });
  }

  /** True while the holder's answer for this fork corpse is awaited (questloot's hide waits for it). */
  forkCorpseAsked(cellKey: string, refKey: string): boolean {
    for (const [k, ask] of this.forkCorpseAsks) if (!ask.late && k.startsWith(`${cellKey}|${refKey}|`)) return true;
    return false;
  }

  /** The fork copy (cellKey, refKey, phase) just died, `chars` are the fork's members: ask the
   *  holder for its body now. False = nothing asked (no holder, no such copy). */
  seedForkCorpse(cellKey: string, refKey: string, phase: string, chars: string[], recordId?: string, walk?: Parameters<FollowerPacks['bury']>[0]): boolean {
    const ref = parseRefKey(refKey);
    const holder = this.authority.holderOf(cellKey);
    const hp = holder === undefined ? undefined : this.roster.get(holder);
    const members = [...new Set(chars.filter(Boolean))];
    const copy = this.variants.get(cellKey, refKey, phase), fell = copy?.pose;
    if (!ref || hp?.system !== true || members.length === 0 || copy === undefined) return false;
    const sold = walk || copy.from !== undefined ? undefined : this.soldBeside(this.cells.getCached(cellKey), refKey, copy.sold); // finding 2594
    const k = `${cellKey}|${refKey}|${phase}`;
    const had = this.forkCorpseAsks.get(k);
    if (had) clearTimeout(had.timer);
    const timer = guardedTimeout('fork_corpse', () => this.enqueue(() => this.forkCorpseUnanswered(k, cellKey, refKey), cellKey), WorldState.FORK_CORPSE_WAIT_MS);
    (timer as { unref?: () => void }).unref?.();
    this.forkCorpseAsks.set(k, { chars: members, ...(recordId ? { recordId } : {}), ...(fell ? { fell } : {}), ...(walk ? { walk } : {}), ...(sold ? { sold } : {}), timer, waiters: had?.waiters ?? [], ...(had?.ops ? { ops: had.ops } : {}) });
    hp.peer.sendEvent('ContainerSeedAsk', { ...objRefToJs(ref), cellKey, [VARIANT_FIELD]: phase });
    log('info', 'world.container_seed_ask', { player: null, cellKey, key: refKey, holder, phase, why: 'fork_corpse', members: members.length });
    return true;
  }

  // OT3-1063 (finding 780): A PHASE COPY'S BODY IS ITS KILLERS' TOO. An actor only some characters'
  // worlds hold (an `enabled` fact, or a ref a script Enables: Almalexia in the Clockwork City,
  // Hircine's aspects, Solstheim's draugr and hunters) is no fork: its death writes the killers'
  // `dead` fact and the peer stands its one object up again for the next character. The body lay on
  // the killers' screens and every open was dropped (absent_in_phase); Almalexia's holds the Mazed
  // Band, the only way out of Sotha Sil. The holder is asked for the body before it is told to
  // stand it up; `corpse` names the ask (the object has no phase of its own) and comes back with the answer.
  private copyCorpseNo = 0;
  private static copyCorpseKey(cellKey: string, refKey: string, no: number): string { return `${cellKey}|${refKey}|copy:${no}`; }
  private seedCopyCorpse(cellKey: string, refKey: string, chars: string[], recordId?: string, fell?: VariantPose, script?: Record<string, number>): void {
    const ref = parseRefKey(refKey);
    const holder = this.authority.holderOf(cellKey);
    const hp = holder === undefined ? undefined : this.roster.get(holder);
    const members = [...new Set(chars.filter(Boolean))];
    if (!ref || hp?.system !== true || members.length === 0) return;
    const no = ++this.copyCorpseNo;
    const k = WorldState.copyCorpseKey(cellKey, refKey, no);
    const timer = guardedTimeout('fork_corpse', () => this.enqueue(() => this.forkCorpseUnanswered(k, cellKey, refKey), cellKey), WorldState.FORK_CORPSE_WAIT_MS);
    (timer as { unref?: () => void }).unref?.();
    const sold = this.soldBeside(this.cells.getCached(cellKey), refKey); // finding 2594
    this.forkCorpseAsks.set(k, { chars: members, ...(recordId ? { recordId } : {}), ...(fell ? { fell } : {}), ...(script ? { script } : {}), ...(sold ? { sold } : {}), timer, waiters: [] });
    hp.peer.sendEvent('ContainerSeedAsk', { ...objRefToJs(ref), cellKey, corpse: no });
    log('info', 'world.container_seed_ask', { player: null, cellKey, key: refKey, holder, why: 'copy_corpse', members: members.length });
  }

  private async forkCorpseUnanswered(k: string, cellKey: string, refKey: string): Promise<void> {
    const ask = this.forkCorpseAsks.get(k);
    if (!ask) return;
    if (ask.late || ask.walk || ask.script) this.forkCorpseAsks.delete(k); // an escort's is its followers' (finding 743); a script's is asked for again (1490)
    if (ask.late) return;
    if (!ask.walk && !ask.script) { // finding 2364
      ask.late = true;
      ask.waiters = [];
      ask.timer = guardedTimeout('fork_corpse', () => this.enqueue(() => this.forkCorpseUnanswered(k, cellKey, refKey), cellKey), WorldState.FORK_CORPSE_LATE_MS);
      (ask.timer as { unref?: () => void }).unref?.();
    }
    metrics.phaseRefused.inc({ event: 'ForkCorpseUnanswered' });
    log('warn', 'phase.fork_corpse_unanswered', { cellKey, refKey, members: ask.chars.length });
    if (!ask.script) await this.hideCorpseForNow(ask.chars, cellKey, refKey); // finding 1490: that one is there to be found
    ask.waiters = [];
    await this.bodyLooked(ask); // what was taken meanwhile is answered
  }

  /** The holder's read of a fork copy's body: it becomes the members' corpse row. */
  private forkCorpseAnswered(k: string, doc: CellDoc, cellKey: string, refKey: string, contents: ContainerItems,
    ask: ForkCorpseAsk): { hide: boolean } {
    clearTimeout(ask.timer);
    this.forkCorpseAsks.delete(k);
    if (ask.late) { // finding 2364: not for whom a script has cleared him away, and nobody's body is filled a second time
      ask.chars = ask.chars.filter((c) => ask.cleared?.includes(c) !== true && doc.forkCorpses?.[refKey]?.chars.includes(c) !== true);
      if (ask.chars.length === 0) return { hide: false };
    }
    // questloot.ts paid the quest items of its own record at the death, so they are not in the row. Finding 790:
    // one that somebody HANDED the actor (Widowmaker to Botrir, a line's AddItem) is paid to nobody: it lies there.
    // OT3-1103 (DECISIONS-V2, 2026-12-02, delegated): the unique no-drop rule does NOT apply here.
    // A fork is a licensed, per-character fight (OT3-269/644): each member can kill this actor once,
    // in their own world, so the copy's body is no faucet. Almalexia's Hopesfire and Vivec's Muatra
    // were emptied from it (`unique ? []`), and every named actor's killers found a bare body.
    // Each member loots their own copy once (containerView, OT3-82); nobody else is a member.
    const unique = this.noDrop && ask.recordId !== undefined && this.uniqueActors.has(ask.recordId.toLowerCase());
    const paid = new Set((ask.recordId !== undefined && this.questItemsCarriedBy?.(ask.recordId.toLowerCase())) || []);
    const his = ask.sold ? withoutSold(contents, ask.sold) : contents; // finding 2594
    const items = (ask.script ? withInvDelta(his, ask.script) : his).filter((i) => !paid.has(i.id.toLowerCase())).map((i) => ({ ...i }));
    // OT3-1103: a named NPC's corpse keeps its unique items, one copy per killer (no `unique` strip).
    // OT3-1445: AN EMPTY BODY IS HIDDEN ONLY WHERE OT3-758 HID IT: a quest carrier, whose items
    // questloot.ts just paid. Any other body is the scene its own OnDeath still plays on the
    // killers' engines -- hidden 40 ms after the death (finding 069's first cut), dagoth_ur_1 was
    // disabled before DagothUrCreature1's OnDeath swung the akula doors open (s963 on 2cdbf4ea:
    // 90 -> 90 deg, both tries; 0ed264dd: 90 -> 135). It stays as an empty row the killers may
    // open (nothing refused), as vanilla's body with nothing on it.
    // Finding 1842: nor one a script enables, which is not hidden (hideCorpseForNow): without an empty row of their own the killers
    // opened the pack of the one who stands there for the next, and had the thing a second time.
    if (items.length === 0 && paid.size > 0 && !ask.gifts?.length && !ask.script && this.corpseIn(cellKey)?.(refKey) !== true) {
      log('info', 'phase.fork_corpse_empty', { cellKey, refKey, members: ask.chars.length, unique });
      return { hide: true };
    }
    const row = { items, stateSeq: 2, origin: items.map((i) => ({ ...i })), chars: [...ask.chars], at: Date.now(), ...(ask.script ? { script: true } : {}), ...(ask.fell ? { fell: { ...ask.fell } } : {}) } as NonNullable<CellDoc['forkCorpses']>[string];
    for (const c of ask.chars) this.laterBody(row, c, cellKey, refKey); // finding 2212
    this.putForkCorpse(doc, cellKey, refKey, row);
    for (const g of ask.gifts ?? []) this.giveToCorpse(cellKey, refKey, row, g.charId, g.item, g.n); // finding 482
    this.cells.markDirty(cellKey);
    this.lookAgain(refKey);
    log('info', 'phase.fork_corpse_seeded', { cellKey, refKey, members: ask.chars.length, stacks: items.length });
    return { hide: false };
  }
  private putForkCorpse(doc: CellDoc, cellKey: string, refKey: string, row: NonNullable<CellDoc['forkCorpses']>[string]): void {
    const rows = (doc.forkCorpses ??= {});
    const old = rows[refKey];
    rows[refKey] = row;
    // Finding 782: ANOTHER CHARACTER'S KILL OF THE SAME ACTOR LEAVES THE FIRST KILLER'S BODY ALONE. The
    // row was replaced, so whoever had not looted theirs yet was refused. What is left on each
    // earlier killer's body goes along as their own copy.
    if (old?.script) row.script = true;
    // Each keeps their own time (`since`), or a busy boss's bodies would never grow old. Finding 1846: whoever still has something
    // to fetch there does not lose it to the 65th killer after them.
    const before = old ? old.chars.filter((c) => !row.chars.includes(c) && !this.bodyAged(old, c, cellKey, refKey)) : [];
    const rest = before.filter((c) => !this.bodyWaits(old!, c, cellKey, refKey)), drop = new Set(rest.slice(0, Math.max(0, rest.length - WorldState.MAX_FORK_CORPSE_CHARS)));
    for (const c of before) {
      if (drop.has(c)) continue;
      (row.since ??= {})[c] = old!.since?.[c] ?? old!.at;
      (row.views ??= {})[c] = containerView(old!, c, false, true);
      if (old!.gifts?.[c]) (row.gifts ??= {})[c] = old!.gifts[c]!;
      if (old!.laid?.[c]) (row.laid ??= {})[c] = old!.laid[c]!;
      row.chars.push(c);
    }
    for (const [c, items] of Object.entries(doc.leftOn?.[refKey] ?? {})) if (row.chars.includes(c)) this.noteLaid(row, c, items.map((i) => i.id)); // finding 2362
    this.applyLaid(doc, cellKey, refKey, row, row.chars); // finding 1721
    const keys = Object.keys(rows);
    if (keys.length > WorldState.MAX_FORK_CORPSES) {
      const spare = keys.filter((k) => !rows[k]!.chars.some((c) => this.bodyWaits(rows[k]!, c, cellKey, k))).sort((a, b) => rows[a]!.at - rows[b]!.at);
      for (const k of spare.slice(0, keys.length - WorldState.MAX_FORK_CORPSES)) delete rows[k];
    }
  }

  /** The fork corpse row `p` may loot here, if any: a member, whose own world has the actor
   *  dead (or still in the fight), while the row is fresh. */
  private forkCorpseOf(p: Player, doc: CellDoc, cellKey: string, refKey: string): NonNullable<CellDoc['forkCorpses']>[string] | undefined {
    const fc = this.bodyRow(p, doc, cellKey, refKey, false);
    const t = fc && this.factsFor(p, cellKey)?.[refKey]?.t;
    if (t === 'dead' || t === 'forked' || (fc && this.lyingBody(p, cellKey, refKey))) return fc;
    // Finding 567: their kill, lying in the world of a friend for whom it was not one.
    const v = fc && this.variants.get(cellKey, refKey, this.viewerPhaseKey(p, cellKey) ?? BASE_PHASE);
    return v?.state === 'dead' && v.owners?.has(p.charId) ? fc : undefined;
  }
  /** Finding 1840: WHAT THERE IS ONE OF WAITS FOR ITS KILLER. Six hours are seven days of the world's clock, and an evening
   *  away from it: whoever fell to the next enemy, or had to go, came back to an empty floor and the Daedric Crescent, the
   *  only key of a chest or a named ring was gone for that character for ever (in the original the clock stands while they are
   *  away). A copy that still holds such a thing lies there until they have taken it (finding 1845). */
  onlyOne?: (itemId: string) => boolean;
  private readonly isOnly = (i: { id: string }): boolean => this.keptItems.has(i.id.toLowerCase()) || this.onlyOne?.(i.id) === true;
  /** Finding 2362: and what they PUT on a body themselves (`laid`): he is dead for them for good, so no next body of his (finding
   *  1721) will ever have it. */
  private staysOn(row: CellDoc['containers'][string] & { laid?: Record<string, string[]> }, charId: string): (i: { id: string }) => boolean {
    const own = row.laid?.[charId];
    return (i) => this.isOnly(i) || own?.includes(i.id.toLowerCase()) === true;
  }
  private noteLaid(row: CellDoc['containers'][string] & { laid?: Record<string, string[]> }, charId: string, ids: string[]): void {
    const own = ((row.laid ??= {})[charId] ??= []);
    for (const id of ids) if (!own.includes(id.toLowerCase()) && own.length < MAX_CONTAINER_ENTRIES) own.push(id.toLowerCase());
  }
  private holdsOnly(row: CellDoc['containers'][string], charId: string): boolean { return containerView(row, charId, false, false).items.some(this.staysOn(row, charId)); }
  private bodyLies(row: CellDoc['containers'][string], charId: string): number {
    return this.holdsOnly(row, charId) ? Infinity : WorldState.FORK_CORPSE_TTL_MS;
  }
  /** Findings 1844, 1845: A BODY THAT MUST NOT BE FORGOTTEN, however long its killer is away. A body some script keeps lies there at every
   *  load: without its row it was full again after 14 days (Danar's ring, the amulets of Hircine's aspects). And one with something
   *  on it that there is one of: its killer has him dead for good, so there is no second try. */
  private bodyWaits(row: NonNullable<CellDoc['forkCorpses']>[string], charId: string, cellKey: string, refKey: string): boolean {
    return row.script === true || this.corpseIn(cellKey)?.(refKey) === true || this.holdsOnly(row, charId); // `script`: the facts of somebody who is away are not in memory
  }
  private bodyAge(fc: NonNullable<CellDoc['forkCorpses']>[string], charId: string): number { return Date.now() - (fc.since?.[charId] ?? fc.at); }
  /** Is this killer's body gone? One that waits keeps only what there is one of once it is old: the rows stay small. */
  private bodyAged(fc: NonNullable<CellDoc['forkCorpses']>[string], charId: string, cellKey: string, refKey: string): boolean {
    const age = this.bodyAge(fc, charId);
    if (age <= WorldState.FORK_CORPSE_TTL_MS) return false;
    if (!this.bodyWaits(fc, charId, cellKey, refKey)) return true;
    if (age > WorldState.KEPT_CORPSE_TTL_MS && containerView(fc, charId, false, false).items.some((i) => !this.staysOn(fc, charId)(i))) {
      const view = containerView(fc, charId, false, true);
      view.items = view.items.filter(this.staysOn(fc, charId));
      view.stateSeq += 1;
      this.cells.markDirty(cellKey);
    }
    return false;
  }
  /** The row of a body `p` earned, while it is fresh. It goes when they load the cell (`visit`), never under their hands: with the
   *  one thing taken out of it, the rest is still in the window they have open (finding 1840). */
  private bodyRow(p: Player, doc: CellDoc, cellKey: string, refKey: string, visit = true): NonNullable<CellDoc['forkCorpses']>[string] | undefined {
    const fc = doc.forkCorpses?.[refKey];
    if (!fc || p.system === true || !p.charId || !fc.chars.includes(p.charId)) return undefined;
    if (visit && this.bodyAge(fc, p.charId) > WorldState.FORK_CORPSE_TTL_MS) {
      if (!fc.script && this.lyingBody(p, cellKey, refKey)) { fc.script = true; this.cells.markDirty(cellKey); } // a row from an earlier fight, before a script laid them there
      const keep = fc.chars.filter((c) => !this.bodyAged(fc, c, cellKey, refKey)); // finding 1840: each their own time
      if (keep.length < fc.chars.length) {
        for (const c of fc.chars) if (!keep.includes(c)) forgetBody(fc, c);
        fc.chars = keep;
        if (fc.chars.length === 0) delete doc.forkCorpses![refKey];
        if (Object.keys(doc.forkCorpses!).length === 0) delete doc.forkCorpses;
        this.cells.markDirty(cellKey);
      }
      return keep.includes(p.charId) ? fc : undefined;
    }
    return fc;
  }

  /** The ask for a body that is to be `p`'s, while the holder's answer is on its way. */
  private bodyAsked(p: Player, cellKey: string, refKey: string): ForkCorpseAsk | undefined {
    if (p.system === true || !p.charId) return undefined;
    for (const [k, ask] of this.forkCorpseAsks) if (!ask.late && k.startsWith(`${cellKey}|${refKey}|`) && ask.chars.includes(p.charId)) return ask;
    return undefined;
  }
  /** A member's open while the holder's answer is on its way: it waits for it. */
  private parkOnForkCorpse(p: Player, body: LTable, cellKey: string, refKey: string): boolean {
    const ask = this.bodyAsked(p, cellKey, refKey);
    if (ask && !ask.waiters.some((w) => w.player === p)) ask.waiters.push({ player: p, body });
    return ask !== undefined;
  }
  /** The holder has answered (or never will): whoever waited looks into the body, and what they took meanwhile is judged (finding 2912). */
  private async bodyLooked(ask: ForkCorpseAsk): Promise<void> {
    for (const w of ask.waiters) if (this.online(w.player)) await this.containerOpen(w.player, w.body, 'answered');
    for (const o of ask.ops?.splice(0) ?? []) if (this.online(o.player)) await this.replayParkedOp(o.player, o.body);
  }
  /** Finding 2912: is the body lying in `cellKey` `p`'s to search although their own world has the actor no more (or will it be, once
   *  the holder has answered)? The same bodies whose open and take are served. */
  ownBody(p: Player, cellKey: string, refKey: string): boolean {
    if (p.system === true || !p.charId) return false;
    const doc = this.cells.getCached(cellKey);
    return (doc !== undefined && (this.forkCorpseOf(p, doc, cellKey, refKey) !== undefined || this.sharedCorpseOf(p, doc, cellKey, refKey)))
      || this.bodyAsked(p, cellKey, refKey) !== undefined
      || this.followerPacks?.bodyHere(p, cellKey, refKey) === true; // finding 2932: who died walking with them
  }

  // Finding 740 (phase/followerpack.ts): nobody has looked into this follower's pack yet: the holder
  // reads the copy that walks (never its original), and that is the pack. Asked again while somebody
  // waits: the copy may still be on its way up.
  static PACK_ASK_TRIES = 4;
  private readonly packAsks = new Map<string, { waiters: { player: Player; body: LTable }[]; ops: { player: Player; body: LTable }[]; timer?: ReturnType<typeof setTimeout> }>();
  private askFollowerPack(v: PackOf, ref: ObjRef, tries = 1): { waiters: { player: Player; body: LTable }[]; ops: { player: Player; body: LTable }[] } {
    const k = `${v.owner}|${ref.key}`;
    const had = this.packAsks.get(k);
    if (had && tries === 1) return had;
    const ask: NonNullable<typeof had> = had ?? { waiters: [], ops: [] };
    this.packAsks.set(k, ask);
    const e = this.followerPacks!.walk(v.owner, ref.key);
    const hp = e && this.roster.get(this.authority.holderOf(e.cellKey) ?? -1);
    if (e && hp?.system === true) hp.peer.sendEvent('ContainerSeedAsk', { ...objRefToJs(ref), cellKey: e.cellKey, [VARIANT_FIELD]: e.phase });
    log('info', 'world.follower_pack_ask', { key: ref.key, owner: v.owner, cellKey: e?.cellKey ?? null, holder: hp?.id ?? null, tries });
    ask.timer = guardedTimeout('seed_ask', () => this.enqueue(async () => {
      if (this.packAsks.get(k) !== ask) return;
      if (tries < WorldState.PACK_ASK_TRIES && ask.waiters.some((w) => this.online(w.player))) { this.askFollowerPack(v, ref, tries + 1); return; }
      this.packAsks.delete(k);
      log('warn', 'world.follower_pack_unanswered', { key: ref.key, owner: v.owner });
      for (const o of ask.ops) if (this.online(o.player)) await this.replayParkedOp(o.player, o.body); // answered: nostate
    }, v.cellKey ?? v.home), this.seedWaitMs);
    ask.timer.unref?.();
    return ask;
  }
  /** OT3-126: of a trader's first-seen goods, those its record marks as restocking (never a quest or bound item). */
  private restockingOf(items: ContainerItems, body: LTable): ContainerItems {
    const ids = parseIdList(body.get('restocking'));
    if (!ids?.size) return [];
    return items.filter((i) => i.id.toLowerCase() !== GOLD && ids.has(i.id.toLowerCase())
      && !this.questItems.has(i.id.toLowerCase()) && !this.binding?.isBound(i.id)).map((i) => ({ ...i }));
  }
  /** Finding 1764: the 24 h restock of a trader who walked with a player and sells from that player's pack since. Only
   *  the restocking goods: what a player gave them stays. The purse has its own clock (purseOf). */
  private restockPack(by: Player, v: PackOf, ref: ObjRef, pack: FollowerPack): void {
    if (!pack.restock || pack.goldRestockAt === undefined || pack.dead !== undefined) return;
    const nowH = absGameHours(this.cells.worldM7().time);
    if (nowH < pack.goldRestockAt) return;
    pack.goldRestockAt = nowH + GOLD_RESTOCK_HOURS;
    for (const g of pack.restock) {
      const dn = restockStock(pack.items, [g]);
      if (dn === 0) continue;
      pack.stateSeq += 1;
      this.relayFollowerPack(by, v, ref.key, { ...objRefToJs(ref), delta: { itemId: g.id, dn }, stateSeq: pack.stateSeq });
    }
    this.followerPacks!.touch(v.owner);
  }
  private async followerPackAnswered(cellKey: string, refKey: string, phase: string, body: LTable): Promise<boolean> {
    const e = this.followerPacks?.walkAt(cellKey, refKey, phase);
    const ask = e && this.packAsks.get(`${e.owner}|${refKey}`);
    if (!e || !ask) return false;
    const items = body.get('contents') === undefined ? [] : parseItems(body.get('contents'));
    if (items === undefined) return false;
    clearTimeout(ask.timer);
    this.packAsks.delete(`${e.owner}|${refKey}`);
    const gold = finite(body.get('gold'));
    if (!this.followerPacks!.row(e.owner, refKey)) {
      const restock = gold === undefined ? [] : this.restockingOf(items, body);
      this.followerPacks!.open(e, refKey, { home: e.home, items, stateSeq: 1,
        ...(gold !== undefined && gold >= 0 ? { gold: Math.floor(gold), goldOrigin: Math.floor(gold) } : {}),
        ...(restock.length ? { restock, goldRestockAt: absGameHours(this.cells.worldM7().time) + GOLD_RESTOCK_HOURS } : {}) });
      // OT3-3563: no room for it on the record (MAX_FOLLOWER_PACKS). A look played again would ask the holder again, for ever: it goes
      // unanswered, as one the holder never answers, and what is laid in or taken out is refused (nostate).
      const kept = this.followerPacks!.row(e.owner, refKey) !== undefined;
      log(kept ? 'info' : 'warn', kept ? 'world.follower_pack_seeded' : 'world.follower_pack_no_room', { key: refKey, owner: e.owner, cellKey, stacks: items.length });
      if (!kept) ask.waiters.length = 0;
    }
    for (const w of ask.waiters) if (this.online(w.player)) await this.containerOpen(w.player, w.body, 'answered');
    for (const o of ask.ops) if (this.online(o.player)) await this.replayParkedOp(o.player, o.body);
    return true;
  }
  /** Finding 751: the arrows a character's companion shot, the potions it drank and the scrolls it read, as its body
   *  on the sim peer reports them (variants.lua usedUp). Off the pack; the body has them no more already. */
  static MAX_USED = 32;
  private followerUsed(player: Player, body: LTable): void {
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    const phase = str(body.get(VARIANT_FIELD), 64);
    const named = body.get('used');
    if (player.system !== true || !ref || !cellKey || !phase || !(named instanceof Map) || named.size > WorldState.MAX_USED) { this.invalid(player, 'FollowerUsed'); return; }
    if (this.authority.holderOf(cellKey) !== player.id) return;
    const used: [string, number][] = [];
    for (const [k, v] of named) {
      const id = str(k, MAX_RECORD_ID), n = finite(v);
      if (id && n !== undefined && n >= 1) used.push([id, Math.floor(n)]);
    }
    const was = this.followerPacks?.used(cellKey, ref.key, phase, used);
    if (!was?.off.length) return;
    log('info', 'world.follower_used', { cellKey, key: ref.key, owner: was.owner, used: Object.fromEntries(was.off) });
    for (const id of this.followerPacks!.sharers(was.owner, ref.key)) {
      for (const [itemId, n] of was.off) this.roster.get(id)?.peer.sendEvent('ContainerUpdate', { ...objRefToJs(ref), delta: { itemId, dn: -n }, stateSeq: was.pack.stateSeq });
    }
  }

  /** What went in or out of the pack, for the friends on the same walk and for the body that carries it. */
  private relayFollowerPack(by: Player, v: PackOf, refKey: string, update: Record<string, JsLike>): void {
    for (const id of this.followerPacks!.sharers(v.owner, refKey)) if (id !== by.id) this.roster.get(id)?.peer.sendEvent('ContainerUpdate', update);
    if (v.cellKey === undefined || v.phase === undefined) return;
    const hp = this.roster.get(this.authority.holderOf(v.cellKey) ?? -1);
    if (hp?.system === true) hp.peer.sendEvent('ContainerUpdate', { ...update, cellKey: v.cellKey, [VARIANT_FIELD]: v.phase });
  }

  /** hideCorpseFor from inside the cell's queue (the caller already holds it). */
  private async hideCorpseForNow(charIds: string[], cellKey: string, refKey: string): Promise<void> {
    const chars = new Set(charIds);
    const viewers = this.roster.inWorld().filter((p) => p.system !== true && cellsVisible(p.cellKey, cellKey)
      && chars.has(this.viewerOf(p, cellKey) ?? ''));
    if (viewers.length === 0) return;
    // OT3-1501 (finding 071): A BODY SOME SCRIPT ENABLES STAYS A CORPSE. Hiding it (ObjectEnabled
    // false) is what that script waits for: hunter3Script ('GetDisabled == 1 and BM_Ceremony2 >=
    // 10: Enable') stood the killed skaal_hunter2 straight back up on the killer's screen, alive,
    // in the session (OT3-1481 closed the relog path only). The body died on these screens and
    // reads GetDisabled 0 there, as at their next load of the cell (cellStateBody lists it in
    // deaths), so nothing is sent.
    if (this.corpseIn(cellKey)?.(refKey) === true) {
      log('info', 'phase.private_corpse_kept', { cellKey, refKey, viewers: viewers.map((p) => p.name), why: 'script_enable_target' });
      return;
    }
    const doc = this.cells.getCached(cellKey) ?? (await this.cells.get(cellKey)) ?? emptyCellDoc();
    const out = this.refDeltaEvents(doc, cellKey, refKey, undefined, { t: 'dead' });
    for (const p of viewers) this.sendDeadHide(p, this.viewerOf(p, cellKey) ?? '', cellKey, refKey, out);
    log('info', 'phase.private_corpse_hidden', { cellKey, refKey, viewers: viewers.map((p) => p.name) });
  }

  /** A take/put/gold op on a container whose seed is being asked for waits for it. */
  private parkOnSeed(player: Player, body: LTable, cellKey: string, refKey: string): boolean {
    const ask = player.system ? undefined : this.seedAsks.get(`${cellKey}|${refKey}`);
    if (!ask || ask.ops.filter((o) => o.player === player).length >= SEED_ASK_MAX_PARKED) return false;
    ask.ops.push({ player, body });
    return true;
  }

  private online(p: Player): boolean {
    return this.roster.get(p.id) === p;
  }

  /** The holder's seed landed: serve everyone who waited, then replay their ops in order. */
  private async seedAnswered(cellKey: string, refKey: string): Promise<void> {
    const k = `${cellKey}|${refKey}`;
    const ask = this.seedAsks.get(k);
    if (!ask) return;
    this.seedAsks.delete(k);
    clearTimeout(ask.timer);
    for (const w of ask.waiters) if (this.online(w.player)) await this.containerOpen(w.player, w.body, 'answered');
    for (const o of ask.ops) if (this.online(o.player)) await this.replayParkedOp(o.player, o.body);
  }

  private async seedTimedOut(k: string, cellKey: string): Promise<void> {
    const ask = this.seedAsks.get(k);
    if (!ask) return;
    this.seedAsks.delete(k);
    const waiters = ask.waiters.filter((w) => this.online(w.player));
    const refKey = k.slice(cellKey.length + 1);
    // OT3-322 (review 2026-11-13): the fallback makes a HUMAN's declared contents canonical, and
    // the holder stays silent for a ref it cannot find -- so a made-up ref was a container of
    // anything (512 stacks, 50k gold) per request. Only a ref the world knows exists falls back:
    // one the game files place (ref-positions.json), an object the server placed, or a corpse
    // whose death it recorded. Anything else waits, as with containerSeedFallback = false.
    const fallback = this.seedFallback && waiters.length > 0 && await this.fallbackSeedable(cellKey, refKey);
    log('warn', 'world.container_seed_timeout', { cellKey, key: refKey, waiters: waiters.length, ops: ask.ops.length, fallback });
    if (this.seedFallback && waiters.length && !fallback) metrics.wireChecks.inc({ check: 'seed_fallback_unknown_ref', result: 'refused' });
    if (fallback) {
      await this.containerOpen(waiters[0]!.player, waiters[0]!.body, 'fallback');
      for (const w of waiters.slice(1)) await this.containerOpen(w.player, w.body, 'answered');
    } else if (waiters.length && (await this.cells.get(cellKey)).containers[refKey] !== undefined) {
      // OT3-592: no claim may seed it, but a row is already there (its placer's first open in a
      // cell it held, s175): the waiters get that row as it is, nothing of theirs becomes it.
      // Left parked they never got a state at all.
      for (const w of waiters) await this.containerOpen(w.player, w.body, 'answered');
    } else if (waiters.length && (await this.cells.get(cellKey)).placed[refKey]?.byAccount !== undefined) {
      // OT3-711: a PLAYER-PLACED container in a cell the peer holds, opened before any row exists.
      // The peer cannot resolve it (a dynamic record only its placer has: OT3-592), so it never
      // answers, and its placer's claim may not seed it (OT3-585). It starts EMPTY: nothing of
      // anyone's claim becomes it, every later put is conserved against the putter's pack. Left
      // parked, the chest never answered an open at all (s431 on 177300fd).
      const doc = await this.cells.get(cellKey);
      doc.containers[refKey] = { items: [], stateSeq: 1, origin: [] };
      this.cells.markDirty(cellKey);
      log('info', 'world.container_seeded_empty', { cellKey, key: refKey, why: 'player_placed', waiters: waiters.length });
      for (const w of waiters) await this.containerOpen(w.player, w.body, 'answered');
    }
    for (const o of ask.ops) if (this.online(o.player)) await this.replayParkedOp(o.player, o.body);
  }

  /** OT3-322: a ref the world knows exists, so a human's roll for it may seed it (seedTimedOut). */
  private async fallbackSeedable(cellKey: string, refKey: string): Promise<boolean> {
    if (this.contentRefPos?.(cellKey, refKey) !== undefined) return true;
    const doc = await this.cells.get(cellKey);
    // OT3-585: a player-placed object's contents are its placer's claim; with the peer silent
    // they never become the row.
    const placed = doc.placed[refKey];
    return (placed !== undefined && placed.byAccount === undefined) || doc.actorDeaths?.[refKey] !== undefined;
  }

  /** OT3-2641: the last body each player opened that was not theirs to search. The right to it can be written a moment later (their kill counts,
   *  their quest gets that far): the window they stand at says nothing by then, and an honest player walks away. */
  private readonly refusedLooks = new Map<number, { player: Player; body: LTable; refKey: string; cellKey: string; at: number }>();
  static LOOK_AGAIN_MS = 60_000;
  /** A character's own word about this actor was written, or a body of its killers' own laid down: whoever was refused it a moment ago is asked for again. */
  lookAgain(refKey: string): void {
    for (const [id, l] of this.refusedLooks) {
      const there = Date.now() - l.at <= WorldState.LOOK_AGAIN_MS && this.online(l.player) && cellsVisible(l.player.cellKey, l.cellKey);
      if (there && l.refKey !== refKey) continue;
      this.refusedLooks.delete(id);
      if (there) this.enqueue(() => this.containerOpen(l.player, l.body), l.cellKey); // on the cell's lane: after what is being written now
    }
  }

  private async containerOpen(player: Player, body: LTable, mode: 'open' | 'answered' | 'fallback' = 'open'): Promise<void> {
    const got = await this.docAndRef(player, body, 'ContainerOpen');
    if (!got) return;
    const { doc, ref, cellKey } = got;
    if (body.get('script') !== true) this.refusedLooks.delete(player.id); // they look at something else now, or are judged again
    // OT3-678: the holder's read of a COPY (askSeed / seedVariantCorpse named it). Only a copy
    // that stands here from another cell seeds a row: in its home cell the row is the
    // original's, and a read that outlived both the copy and the ask is stale.
    const vphase = player.system === true ? variantPhaseOf(Object.fromEntries(body)) : undefined;
    let corpseStrip = false;
    let corpseGifts: { charId: string; items: Record<string, number> }[] = []; // finding 566
    const copyNo = player.system === true && vphase === undefined ? finite(body.get('corpse')) : undefined; // finding 780
    if (copyNo !== undefined) {
      const k = WorldState.copyCorpseKey(cellKey, ref.key, copyNo);
      const ask = this.forkCorpseAsks.get(k);
      const contents = body.get('contents') === undefined ? [] : parseItems(body.get('contents'));
      if (contents === undefined) { this.invalid(player, 'ContainerOpen'); return; }
      if (!ask) return; // answered too late: never the shared row's contents
      const { hide } = this.forkCorpseAnswered(k, doc, cellKey, ref.key, contents, ask);
      if (hide) await this.hideCorpseForNow(ask.chars, cellKey, ref.key);
      await this.bodyLooked(ask);
      return;
    }
    if (vphase !== undefined) {
      const k = `${cellKey}|${ref.key}|${vphase}`;
      if (await this.followerPackAnswered(cellKey, ref.key, vphase, body)) return; // finding 740
      const fork = this.forkCorpseAsks.get(k); // OT3-1063 (finding 069): a fork copy's body
      if (fork) {
        const contents = body.get('contents') === undefined ? [] : parseItems(body.get('contents'));
        if (contents === undefined) { this.invalid(player, 'ContainerOpen'); return; }
        if (fork.walk) { // finding 743: an escort's body: kept with each of them (followerpack.ts)
          clearTimeout(fork.timer);
          this.forkCorpseAsks.delete(k);
          this.followerPacks?.bury(fork.walk, cellKey, contents, fork.fell);
          for (const g of fork.gifts ?? []) this.followerPacks?.gift(g.charId, ref.key, g.item, g.n); // finding 482
        } else {
          const { hide } = this.forkCorpseAnswered(k, doc, cellKey, ref.key, contents, fork);
          if (hide) await this.hideCorpseForNow(fork.chars, cellKey, ref.key);
        }
        await this.bodyLooked(fork);
        return;
      }
      const asked = this.variantSeeds.get(k);
      this.variantSeeds.delete(k);
      // Finding 740: this body carries what one character gave it; for everybody else it has its own things.
      const own = asked?.own ?? this.variants.get(cellKey, ref.key, vphase)?.ownThings;
      // Finding 566: and so does one a quest handed something before it moved him: the row is without it.
      const laid = own ? undefined : asked?.laid ?? this.variantInv(cellKey, ref.key, vphase);
      const read = laid && Object.keys(laid).length > 0 ? parseItems(body.get('contents')) : undefined;
      const plain = own ?? (read && withInvDelta(read, negateDelta(laid!)));
      if (plain) body.set('contents', jsToL(plain.map((i) => ({ id: i.id, n: i.n }))));
      corpseGifts = asked?.gifts ?? [];
      if (this.variants.get(cellKey, ref.key, vphase)?.from === undefined && !(asked && asked.until >= Date.now())) {
        log('info', 'phase.variant_stale', { name: 'ContainerOpen', cellKey, key: ref.key, phase: vphase });
        return;
      }
      // The unique no-drop rule (actorDeath) holds for a copy's corpse too: quest items only.
      corpseStrip = this.noDrop && asked?.recordId !== undefined && this.uniqueActors.has(asked.recordId.toLowerCase());
      const had = doc.containers[ref.key];
      if (corpseStrip && had) { // a row from when it stood (its barter stock)
        const kept = had.items.filter((i) => this.questItems.has(i.id.toLowerCase())).map((i) => ({ ...i }));
        doc.containers[ref.key] = { items: kept, stateSeq: had.stateSeq + 1, origin: kept.map((i) => ({ ...i })) };
        this.cells.markDirty(cellKey);
        log('info', 'world.unique_no_drop', { refId: asked?.recordId ?? null, cellKey, phase: vphase });
      }
    }
    // OT3-1063 (finding 069): a fork's member opens the corpse of the copy they killed: their own copy of it.
    const forkCorpse = vphase === undefined ? this.forkCorpseOf(player, doc, cellKey, ref.key) : undefined;
    if (forkCorpse) {
      const view = containerView(forkCorpse, player.charId, false, false);
      this.unsearched.delete(`${player.charId}|${cellKey}|${ref.key}`); // finding 1802
      player.peer.sendEvent('ContainerState', { ...objRefToJs(ref), items: wireItems(view.items), stateSeq: view.stateSeq });
      log('info', 'phase.fork_corpse_open', { player: player.name, cellKey, key: ref.key });
      return;
    }
    if (vphase === undefined && this.parkOnForkCorpse(player, body, cellKey, ref.key)) return;
    // Finding 1490: nobody has looked at this body yet. The living one on the sim peer has the same things on it.
    const lying = vphase === undefined && !player.system ? this.lyingBody(player, cellKey, ref.key) : undefined;
    if (lying) {
      this.seedCopyCorpse(cellKey, ref.key, [player.charId], this.contentRefId?.(lying.home, ref.key), undefined, lying.lies.items ?? {});
      if (this.parkOnForkCorpse(player, body, cellKey, ref.key)) return;
    }
    const packOf = player.system ? undefined : this.followerPacks?.of(player, cellKey, ref.key); // finding 740
    if (packOf) {
      const pack = this.followerPacks!.row(packOf.owner, ref.key);
      if (!pack) { this.askFollowerPack(packOf, ref).waiters.push({ player, body }); return; }
      this.restockPack(player, packOf, ref, pack);
      const purse = pack.gold === undefined ? undefined : this.purseOf(player, pack, cellKey);
      player.peer.sendEvent('ContainerState', { ...objRefToJs(ref), items: wireItems(pack.items), stateSeq: pack.stateSeq, ...(purse ? { gold: purse.gold } : {}) });
      return;
    }
    if (!this.sharedCorpseOf(player, doc, cellKey, ref.key) && this.phaseRefused(player, 'ContainerOpen', cellKey, ref.key)) { // OT3-267: no state for a ref not in their phase; OT3-785: but the shared corpse they killed
      // OT3-2641: their page shows its own copy of the gear on a body that is not theirs to search. Said apart from ContainerState:
      // an empty list there would undress the body, and the NPC once it is alive for them again.
      if (!player.system) {
        player.peer.sendEvent('ContainerNotYours', objRefToJs(ref));
        this.refusedLooks.set(player.id, { player, body, refKey: ref.key, cellKey, at: Date.now() });
      }
      return;
    }
    this.engageGhost(player, 'loot', cellKey, ref.key, { pulse: true, linger: LOOT_LINGER_MS }); // OT3-274
    // OT3-272: locked in their world (their quest's lock, or a content lock only someone else's
    // quest opened): no contents for them. A hand unlock clears / overrides both first.
    if (!player.system && ((v) => lockRefused(v.docLock, v.fact, this.contentLock?.(cellKey, ref.key)))(this.lockView(player, doc, cellKey, ref.key))) { // OT3-1619
      log('info', 'world.container_locked_for_viewer', { player: player.name, cellKey, key: ref.key });
      return;
    }
    let cont = doc.containers[ref.key];
    // OT3-380: a client-reported plant regrows for a character after 30 game days.
    // OT3-179: a stash starts empty whatever the opener declares; each character's first put
    // makes their own copy (containerView), so nobody sees anyone else's.
    if (!cont?.stash && this.isStash(cellKey, ref.key)) {
      if (!cont) {
        cont = doc.containers[ref.key] = { items: [], stateSeq: 1, stash: true };
        this.cells.markDirty(cellKey);
      } else if (cont.items.length === 0 && cont.gold === undefined) {
        // A chest that became a stash after it was first opened (the rented-room set shipped
        // over a live world): it holds nothing shared, so nothing is copied into anyone's view;
        // what a character already put there (their own view) stays theirs.
        cont.stash = true;
        cont.stateSeq += 1;
        this.cells.markDirty(cellKey);
        log('info', 'world.stash_adopted', { cellKey, key: ref.key, views: Object.keys(cont.views ?? {}).length });
      } else if (!this.stashSkipLogged.has(`${cellKey}|${ref.key}`)) {
        // Shared items in it already: as a stash every character's first view would copy them.
        // Left shared (an operator can empty it); said once per process.
        this.stashSkipLogged.add(`${cellKey}|${ref.key}`);
        log('warn', 'world.stash_not_adopted', { cellKey, key: ref.key, sharedItems: cont.items.length });
      }
    }
    if (cont?.stripped && player.system === true) {
      // OT3-278: the holder's corpse after a unique's no-drop strip: only its quest items count.
      const seed = body.get('contents') === undefined ? [] : parseItems(body.get('contents'));
      delete cont.stripped;
      const kept = (seed ?? []).filter((i) => this.questItems.has(i.id.toLowerCase()));
      if (kept.length) {
        cont.items = kept;
        cont.origin = kept.map((i) => ({ ...i }));
        cont.stateSeq += 1;
      }
      this.cells.markDirty(cellKey);
    }
    // 'answered': the holder just seeded this row (maybe empty, which stays "unseeded" for the
    // next cell entry): serve it as it is rather than ask again.
    if (!cont || (mode !== 'answered' && !cont.stash && isUnseededContainer(cont, doc.actorDeaths?.[ref.key] !== undefined))) {
      // OT3-130 LEDGER SOURCES. Levelled lists and Random roll per ENGINE, so a contents list
      // is only authoritative from the engine that simulates the cell: the world peer, or the
      // cell's holder. Every later count is server-derived (take/put conserve against this
      // seed; gold moves by delta). A non-holder's roll legitimately differs and is never
      // credited -- the cell stays unseeded until the holder (or peer) opens it.
      const holder = this.authority.holderOf(cellKey);
      if (player.system !== true && mode !== 'fallback' && holder !== undefined && holder !== player.id) {
        this.askSeed(player, body, cellKey, ref, ref.key, holder); // answered by its ContainerOpen
        return;
      }
      if (player.system !== true && mode !== 'fallback' && holder === undefined && this.outageHolds(cellKey, player)) { // OT3-278: unseeded until simulated
        log('info', 'world.container_seed_not_holder', { player: player.name, cellKey, key: ref.key, holder });
        return;
      }
      // OT3-1063 finding 656: NOBODY HOLDS IT YET IS NOT "NOBODY WILL". For a second or two after a login
      // the player's cell has no holder, and their list was believed there, for any ref at all, real
      // or made up. It waits for the holder like any first open. The chargen rooms are never held:
      // there the opener's own engine rolls the loot, but only of something the files put there.
      if (player.system !== true && mode !== 'fallback' && holder === undefined && this.simExpected()) {
        if (!isChargenCell(cellKey)) {
          this.askSeed(player, body, cellKey, ref, ref.key, undefined);
          return;
        }
        if (this.contentRefsKnown() && this.contentActorCell?.(ref.key)?.toLowerCase() !== cellKey.toLowerCase() && !(await this.fallbackSeedable(cellKey, ref.key))) {
          metrics.wireChecks.inc({ check: 'seed_fallback_unknown_ref', result: 'refused' });
          log('warn', 'world.container_seed_refused', { player: player.name, cellKey, key: ref.key, why: 'unknown_ref' });
          return;
        }
      }
      // OT3-1063 finding 655: A DOOR HOLDS NOTHING. The holder never answers for a ref that is no
      // container (it has no contents to read), so the fallback made a human's list the contents of a
      // door, a lever or a cup, and any item could be taken out of it.
      if (player.system !== true && ref.kind === 'ref' && this.contentContainer?.(cellKey, ref.key) === false) {
        metrics.wireChecks.inc({ check: 'seed_not_a_container', result: 'refused' });
        log('warn', 'world.container_seed_refused', { player: player.name, cellKey, key: ref.key, why: 'not_a_container' });
        this.moderationNote?.(player.accountKey, 'container_first_open');
        return;
      }
      // First opener's contents are the leveled-loot roll and become canonical; an
      // absent list captures an empty container. Later opens never overwrite -- except an
      // untouched empty row (isUnseededContainer), which a non-empty open re-seeds.
      const contents = body.get('contents') === undefined ? [] : parseItems(body.get('contents'));
      if (contents === undefined) {
        this.invalid(player, 'ContainerOpen');
        return;
      }
      // A FIRST OPEN IS TRUSTED, so its GOLD is bounded like a hoard: a client that walked
      // through a town declaring every chest full of 10,000 gold made that canonical for the
      // world. No merchant purse holds more; over that is not a container, it is a
      // declaration. The container still becomes canonical and the opener still gets a
      // state (backlog 344) -- minus the gold, which is the only part in question.
      let gold = finite(body.get('gold'));
      // OT3-272: the peer's copy already took in a quest's AddItem/RemoveItem that is someone's
      // fact: that amount is not the world's (phase/inventory.ts InvEcho.stripSeed).
      const relevant = this.phaseCapture?.relevant(cellKey, ref.key) === true;
      let items = player.system === true && relevant ? this.invEcho.stripSeed(cellKey, ref.key, contents) : contents;
      if (corpseStrip) { // OT3-678
        items = items.filter((i) => this.questItems.has(i.id.toLowerCase()));
        log('info', 'world.unique_no_drop', { cellKey, key: ref.key, phase: vphase ?? null });
      }
      if (player.system !== true) {
        const goldIn = contents.filter((i) => i.id === 'gold_001').reduce((n, i) => n + i.n, 0);
        // #365: no levelled list or merchant stocks more than a few dozen of one thing; a
        // stack past MAX_FIRST_OPEN_STACK is clamped, not trusted, and the gold is stripped
        // as before (#344 keeps the stack COUNT unbounded -- big containers become canonical).
        const over = (i: { id: string; n: number }) => i.id !== GOLD && i.n > MAX_FIRST_OPEN_STACK
          && !(i.n <= MAX_CONTENT_STACK && i.n * (this.itemValue?.(i.id) ?? Infinity) <= MAX_CONTENT_STACK_WORTH);
        const bigStack = contents.find(over);
        if (goldIn > MAX_FIRST_OPEN_GOLD || (gold ?? 0) > MAX_FIRST_OPEN_GOLD || bigStack) {
          log('warn', 'world.container_first_open_implausible', { player: player.name, cellKey, key: ref.key, stacks: contents.length, gold: goldIn, purse: gold ?? 0, ...(bigStack ? { stack: bigStack.id, n: bigStack.n } : {}) });
          this.moderationNote?.(player.accountKey, 'container_first_open');
          items = contents.filter((i) => i.id !== 'gold_001').map((i) => (over(i) ? { ...i, n: MAX_FIRST_OPEN_STACK } : i));
          gold = undefined;
        }
      }
      // OT3-272: a human opener's client already shows its world's delta on its own copy
      // (invDeltas, or its engine ran the AddItem): that part of its contents is not the world's.
      const ownDelta = player.system === true ? undefined : itemsOf(this.factAt(player, cellKey, ref.key).fact);
      if (ownDelta) items = withInvDelta(items, negateDelta(ownDelta));
      if (player.system === true && relevant) this.invEcho.noteSeed(cellKey, ref.key);
      const sold = vphase === undefined ? doc.soldLeft?.[ref.key] : undefined;
      if (sold) items = withoutSold(items, sold); // finding 2622: what waits for him is there and nowhere else
      // An unseeded row opened empty again stays as it is. A re-seed climbs past stateSeq 1,
      // so from then on the row is canonical like any other.
      if (!cont || items.length > 0 || gold !== undefined) {
        // origin: a copy, not an alias — `items` is mutated in place by every take/put.
        cont = { items, stateSeq: (cont?.stateSeq ?? 0) + 1, origin: items.map((i) => ({ ...i })) };
        // A merchant's purse becomes canonical on the same first-opener rule as the stock, and
        // goldOrigin is captured for the same reason `origin` is: a restock has to have
        // something to restore to, and only the first opener ever sees the untouched figure.
        if (gold !== undefined && gold >= 0) {
          cont.gold = Math.floor(gold);
          cont.goldOrigin = cont.gold;
          cont.goldRestockAt = absGameHours(this.cells.worldM7().time) + GOLD_RESTOCK_HOURS;
          // OT3-126: the entries the RECORD marks as restocking (negative count), at their
          // first-seen counts. Trusted on the same first-opener rule as the stock it names, and
          // intersected with it: an id the merchant was not seen holding never restocks, and a
          // quest or bound (notable) item never does, whatever the client claims.
          const restock = this.restockingOf(items, body);
          if (restock.length) cont.restock = restock;
          // OT3-1608 (finding 138): the record's restocking LEVELLED entries (the tables'), and
          // which first-seen units each spawned: the 24h restock rolls the sold ones again.
          const lev = this.merchantLevEntries?.(cellKey, ref.key);
          if (lev && cont.origin) {
            const seeded = this.seedLevStock?.(cont.origin, lev);
            if (seeded?.length) cont.levStock = seeded;
          }
        }
        // OT3-678: a stripped corpse with nothing left is canonical, not "nobody looked yet".
        if (corpseStrip && cont.stateSeq < 2) cont.stateSeq = 2;
        if (sold && cont.gold !== undefined) { // finding 2622: he stands again, and what players had sold him is for sale again
          addItems(cont, sold.items);
          delete doc.soldLeft![ref.key];
          if (Object.keys(doc.soldLeft!).length === 0) delete doc.soldLeft;
        }
        doc.containers[ref.key] = cont;
        this.cells.markDirty(cellKey);
      }
    }
    // OT3-678: the copy's read is not the original's state: the holder is sent nothing (a
    // ContainerState naming R would be laid over the original in its home cell).
    if (vphase !== undefined) {
      for (const g of cont && cont.gold === undefined ? corpseGifts : []) { // finding 566
        const view = containerView(cont!, g.charId, false, true);
        view.items = withInvDelta(view.items, g.items);
        view.stateSeq += 1;
        this.cells.markDirty(cellKey);
      }
      await this.seedAnswered(cellKey, ref.key);
      return;
    }
    // OT3-380: a client-reported plant (organic) regrows for a character after 30 game days.
    if (!player.system && cont.gold === undefined) {
      // OT3-585: whether it regrows is the CONTENT's word (the container record's Organic or
      // Respawn flag, ref-positions.json) when the tables carry it; the opener's claim let any
      // looted chest or boss corpse be re-looted after 30 game days. A claim stands only with
      // no such table, and a row a claim flagged before is put right.
      const known = this.contentOrganic?.(cellKey, ref.key);
      const organic = known ?? body.get('organic') === true;
      if (organic && !cont.organic && !cont.stash) { cont.organic = true; this.cells.markDirty(cellKey); } // OT3-322: never a stash
      else if (known === false && cont.organic) { delete cont.organic; this.cells.markDirty(cellKey); }
      const worldH = absGameHours(this.cells.worldM7().time);
      const own = player.charId ? { charId: player.charId, nowH: worldH + (this.personalOffsetHours?.(player) ?? 0) } : undefined;
      if (expireOrganicViews(cont, worldH, own)) this.cells.markDirty(cellKey);
      // OT3-1607 (finding 137): a character with no copy of a plant (never opened, or regrown after
      // 30 days) gets one rolled from the record's levelled entries at their own level, as vanilla
      // rolls a plant at each regrowth. The shared row stays as the peer rolled it.
      if (cont.organic && !cont.stash && own && !cont.views?.[own.charId]
          && (this.viewAs?.(player, cellKey)?.charId ?? player.charId) === own.charId) {
        const roll = this.organicRoll?.(cellKey, ref.key, player, parseItems(body.get('contents')) ?? []);
        if (roll) {
          containerView(cont, own.charId, false, true, own.nowH, roll); this.cells.markDirty(cellKey);
          // s1561: each character's roll, beside the shared row it leaves alone.
          log('info', 'container.organic_roll', { player: player.name, charId: own.charId, cellKey, refKey: ref.key,
            roll: roll.map((i) => [i.id, i.n]), shared: cont.items.map((i) => [i.id, i.n]), sharedSeq: cont.stateSeq });
        }
      }
    }
    // THE 24h RESTOCK, checked on open because that is when anyone can observe it. Without
    // this a merchant drained on day one stays drained for the life of the world: the engine
    // restocks on the client's own calendar, which only ever moved that client's LOCAL value,
    // and canonical is set once by the first opener and never again.
    // OT3-1063 finding 900: ...of a SHOP, which the content files place. Every live actor has a purse, so
    // a bought pack animal's share (a runtime actor) is such a row too: its owner's goods were "sold-in
    // stock", thrown away at the second restock.
    const shop = ref.kind === 'ref' && doc.actorDeaths?.[ref.key] === undefined; // finding 2622: nor does a dead trader restock or clear out
    if (shop && cont.goldOrigin !== undefined && cont.goldRestockAt !== undefined) {
      const nowH = absGameHours(this.cells.worldM7().time);
      if (nowH >= cont.goldRestockAt) {
        // Snapped forward from NOW rather than advanced by one period: a world left alone for
        // a month should restock once on the next visit, not run the loop thirty times.
        cont.goldRestockAt = nowH + GOLD_RESTOCK_HOURS;
        let changed = false;
        if (cont.gold !== cont.goldOrigin) {
          cont.gold = cont.goldOrigin;
          changed = true;
        }
        // STOCK: only the entries the record marks as restocking (OT3-126, reported by the
        // client binding at first open). Backlog 165 refilled the whole first-seen list and so
        // duped every unique a merchant held (Creeper's one-off loot); `restock` names only the
        // negative-count entries, and only the shortfall comes back.
        if (cont.restock && restockStock(cont.items, cont.restock) > 0) changed = true;
        // OT3-1608 (finding 138): the levelled entries' sold units, rolled afresh at the opener's level.
        if (cont.levStock && this.restockLevRoll && !player.system) {
          const n = this.restockLevRoll(cont, player);
          if (n > 0) { changed = true; log('info', 'world.merchant_lev_restock', { cellKey, key: ref.key, player: player.name, units: n }); }
          this.cells.markDirty(cellKey);
        }
        // OT3-367: what players sold in, still there a restock later, goes (stock stays bounded).
        if (cont.origin) {
          const exp = expireSoldStock(cont.items, cont.origin, cont.soldOver, (k) => this.soldKept.has(k));
          if (Object.keys(exp.seen).length) cont.soldOver = exp.seen; else delete cont.soldOver;
          delete cont.soldSeen; // the list an older build left
          this.cells.markDirty(cellKey);
          if (exp.removed > 0) {
            changed = true;
            log('debug', 'world.merchant_sold_expired', { cellKey, key: ref.key, units: exp.removed });
          }
        }
        if (changed) {
          cont.stateSeq += 1;
          this.cells.markDirty(cellKey);
          log('debug', 'world.merchant_restock', { cellKey, gold: cont.gold });
        }
      }
    }
    // OT3-640: the FIXED stock (first-seen, not a restocking entry) on its own per-item timer,
    // checked on every open like the 24h restock. Not on a corpse: a dead merchant sells nothing.
    if (shop && cont.gold !== undefined && this.fixedStockHours > 0) {
      const fixed = restockFixedStock(cont, absGameHours(this.cells.worldM7().time), this.fixedStockHours, this.neverRestocks);
      if (fixed.changed) this.cells.markDirty(cellKey);
      if (fixed.added > 0) {
        cont.stateSeq += 1;
        metrics.merchantFixedRestocked.inc({}, fixed.added);
        log('debug', 'world.merchant_fixed_restock', { cellKey, key: ref.key, units: fixed.added });
      }
    }
    if (doc.actorDeaths?.[ref.key] !== undefined && this.openBody(player, doc, cellKey, ref.key, cont)) this.cells.markDirty(cellKey); // findings 294, 1721, 1722
    if (this.chestWithoutTaken(player, cont, cellKey, ref.key)) this.cells.markDirty(cellKey); // finding 1722
    const view = containerView(cont, player.system ? player.charId : (this.viewAs?.(player, cellKey)?.charId ?? player.charId), player.system === true, false);
    const purse = cont.gold === undefined ? undefined : this.purseOf(player, cont, cellKey);
    const given = player.system ? view.items : withInvDelta(view.items, itemsOf(this.factAt(player, cellKey, ref.key).fact));
    // Said, not judged: the page rolls a crate itself and shows that until this answer is there. On a slow line that is seconds,
    // and a crate closed before it is emptied again by the engine ("not ours, not reported" in the page's log, live 2026-12-22).
    const shown = player.system || cont.gold !== undefined ? undefined : parseItems(body.get('contents'));
    if (shown && !sameContents(shown, given)) log('info', 'container.page_differed', { player: player.name, cellKey, refKey: ref.key,
      page: shown.reduce((a, i) => a + i.n, 0), given: given.reduce((a, i) => a + i.n, 0), seeded: mode === 'answered' });
    player.peer.sendEvent('ContainerState', {
      ...objRefToJs(ref),
      // OT3-272: plus what their world's quests gave to / took from it (phase/inventory.ts).
      // OT3-972: each entry carries its stateful stacks (st): the client writes them onto the
      // objects it rebuilds, so a stored filled gem shows filled (an older client reads id and count).
      items: wireItems(given),
      stateSeq: view.stateSeq,
      ...(purse !== undefined ? { gold: purse.gold } : {}),
      // OT3-179: the client clears the chest's owner, so taking back what you stored is no theft.
      ...(cont.stash ? { stash: true } : {}),
    });
    if (player.system === true || mode === 'fallback') await this.seedAnswered(cellKey, ref.key);
  }

  /** The purse this player trades against: their own view (merchantPurse = character; made
   *  at the merchant's first-seen purse, refilled every GOLD_RESTOCK_HOURS on their personal
   *  clock) or the world's row (shared, and always for the peer). Restocks a due view. */
  private purseOf(player: Player, cont: CellDoc['containers'][string], cellKey: string): { gold: number } {
    if (this.purseMode === 'shared' || player.system || !player.charId || cont.goldOrigin === undefined) {
      return cont as { gold: number };
    }
    const nowH = absGameHours(this.cells.worldM7().time) + (this.personalOffsetHours?.(player) ?? 0);
    const purses = (cont.purses ??= {});
    let mine = purses[player.charId];
    // Due, or the restock stamp is implausibly far ahead (a clock reset): a fresh purse.
    if (mine && (nowH >= mine.restockAt || mine.restockAt - nowH > 2 * GOLD_RESTOCK_HOURS)) {
      delete purses[player.charId];
      mine = undefined;
      this.cells.markDirty(cellKey);
    }
    return mine ?? { gold: cont.goldOrigin };
  }

  /** Finding 2515: the item moves refused lately, for a page that comes back without having heard it. */
  readonly saidNo = new SaidNo();
  /** OT3-1063 finding 040: dropped sessions' barters this world settled itself: charId -> the
   *  merchant ref key, the purse delta applied, when. Spent by the late purse op of a resumed
   *  session (merchantGold), or forgotten after BARTER_PAIR_MS. */
  private readonly droppedBarters = new Map<string, { key: string; delta: number; at: number }>();
  /** charId -> a trade cut off before any of its goods were heard. */
  private readonly cutBarters = new Map<string, NonNullable<Player['lastBarter']>>();
  /** Finding 2981: the page whose trade was cut off is back and says the rest of it (`its`: this is of that trade): from here on it is followed like any other, to
   *  the pack that shows it. That pack may have been told already in this session: then neither price nor goods are owed to the record. */
  private takeUpCut(player: Player, its: (cut: NonNullable<Player['lastBarter']>) => boolean): void {
    if (player.system || !player.charId || player.lastBarter) return;
    const cut = this.cutBarters.get(player.charId);
    if (!cut || !its(cut)) return;
    this.cutBarters.delete(player.charId);
    if (Date.now() - cut.at > BARTER_PAIR_MS) return;
    const { packs, got, ...rest } = cut;
    player.lastBarter = { ...rest, reports: 0, said: 0, ...(packs !== undefined && (player.packsTold ?? 0) === 0 ? { packs: 0 } : {}), // (what this session has reported by now is what the page had still to say)
      ...this.boughtUntaken(player, [...got ?? []].flatMap(([id, n]) => (n > 0 ? [{ id, n }] : [])), Date.now()) };
  }
  /** ...a take of what it bought, or a put of what it sold. */
  private saysRest(player: Player, body: LTable, op: string | undefined): void {
    const id = str(body.get('itemId'), MAX_RECORD_ID)?.toLowerCase();
    if (id === undefined || player.system) return;
    this.takeUpCut(player, (cut) => cut.cellKey === body.get('cellKey') && (op === 'take' ? cut.got : op === 'put' ? cut.gave : undefined)?.has(id) === true);
  }
  /** `n` coins of a trade its session never showed go to (or off) the character's record, unless they are back already; and the `goods` nothing else has told of. */
  tradeGold?: (player: Player, cellKey: string, n: number, goods?: BoughtGoods[]) => boolean; // booked

  /**
   * OT3-1063 finding 040: A BARTER WHOSE SESSION DROPPED BEFORE ITS PURSE OP IS SETTLED HERE. The
   * engine closes the Barter window on every accepted offer (tradewindow.cpp
   * onOfferButtonClicked), and the client then sends the BarterDone and the trade's item ops at
   * once, but the merchant's purse delta only once the server has answered every item op
   * (objects.lua settleBarter, OT3-278: a refused item is refunded first). A tab closed in that
   * round trip kept the items and the pack's gold (both declared) while the purse never moved:
   * a sale left the purse full for that character, a purchase left it short, and a sale's gold was
   * never credited as a sale. Run on the merchant's cell lane, so after every item op the session
   * sent; settled as the client would have, through merchantGold's own checks (the talk the
   * close released is not asked for), and only when no item op of the trade failed: a refused one
   * needs the client's refund, which the server cannot make for it.
   */
  settleDroppedBarter(player: Player): void {
    const untold = player.goldUntold;
    delete player.goldUntold;
    const owed = (due: number, said?: number): number => this.notReported(player, due, said);
    if (!player.system && untold && untold.packs === (player.packsTold ?? 0)) {
      const quiet = (player.itemsReported ?? 0) === untold.reports, goods = (untold.goods ?? []).filter((g) => g.n > 0);
      // Finding 2517: a price, and of what it bought not a word: neither is booked. The trade is whole either way.
      const late = owed(untold.n - (quiet && goods.length === 0 ? untold.alone ?? 0 : 0), untold.said);
      if (late || goods.length > 0) this.bookGold(player, untold.cellKey, late, goods);
    }
    const bd = player.lastBarter;
    if (player.system || !bd || !bd.cellKey || !bd.ref || bd.gold === 0) return;
    const cellKey = bd.cellKey;
    const ref = bd.ref;
    const settle = (doc: CellDoc): void => {
      if (player.lastBarter !== bd) return; // its purse op came after all
      const now = Date.now();
      if (now - bd.at > BARTER_PAIR_MS) return;
      if (!bd.goods) { // nothing of it was heard: it never was, unless the same page comes back and says the rest
        if (player.charId) {
          for (const [k, b] of this.cutBarters) if (now - b.at > BARTER_PAIR_MS) this.cutBarters.delete(k);
          const unshown = bd.packs !== undefined && bd.packs === (player.packsTold ?? 0);
          this.cutBarters.set(player.charId, { key: bd.key, gold: bd.gold, at: now, cellKey, ref, ...(unshown ? { packs: 0 } : {}),
            ...(bd.got ? { got: bd.got } : {}), ...(bd.gave ? { gave: bd.gave } : {}) });
          const p = this.purchases.get(player.charId); // finding 1960
          if (p?.key === bd.key && this.notOwed(player.charId, p.price, p.owed)) { p.later = p.owed; p.owed = 0; }
        }
        log('info', 'world.dropped_barter_unsettled', { by: player.name, gold: bd.gold, why: 'no_goods', cellKey });
        return;
      }
      const failed = player.containerOpFailed;
      if (failed && failed.key === bd.key && failed.at >= bd.at - DROPPED_BARTER_SLACK_MS) {
        log('info', 'world.dropped_barter_unsettled', { by: player.name, gold: bd.gold, why: 'item_op_failed', cellKey });
        return;
      }
      const cont = doc.containers[bd.key];
      if (!cont) return;
      let landed = false;
      const given = this.saleWorth(player, bd.key, now)?.worth ?? 0; // (closed by the purse op)
      const sale = this.merchantGold(player, cont, ref, cellKey, -bd.gold, (ok) => { landed = ok; }, true) ?? 0;
      // The page tells its pack up to a quarter of a second after the trade: cut in between, the record had the thing bought and
      // the gold it was paid with, or neither the thing sold nor its price. Never more for a sale than what was seen sold fetches.
      const due = owed(bd.gold < 0 ? bd.gold : sale, bd.said);
      const goods = this.boughtUntold(player, bd, cont, Math.max(0, Math.min(-bd.gold, this.heldCount?.(player, GOLD) ?? Infinity)) + given);
      if (landed && (due !== 0 || goods.length > 0) && bd.packs !== undefined && bd.packs === (player.packsTold ?? 0)) this.bookGold(player, cellKey, due, goods);
      log('info', 'world.dropped_barter_settled', { by: player.name, goldDelta: -bd.gold, landed, cellKey });
      if (landed && player.charId) this.droppedBarters.set(player.charId, { key: bd.key, delta: -bd.gold, at: now });
    };
    // At once when no op of the merchant's cell is under way: a login that takes the character over reads its record in this very
    // turn, and began with the old gold (finding 1899).
    const doc = this.queue.idle(cellKey) ? this.cells.getCached(cellKey) : undefined;
    if (doc) settle(doc);
    else this.enqueue(async () => settle(await this.cells.get(cellKey)), cellKey);
  }

  private bookGold(player: Player, cellKey: string, n: number, goods: BoughtGoods[] = []): void {
    if (this.tradeGold?.(player, cellKey, n, goods) === true && n < 0) this.packGoldFell(player.charId, -n); // finding 1960 (not booked: the page that is back tells it)
  }

  /** A sale's price the page has reported as gained (`said`: its count before the trade) is in the record with the ledger: not once more. */
  private notReported(player: Player, due: number, said = 0): number { return due > 0 ? Math.max(0, due - ((player.goldSaid?.n ?? 0) - said)) : due; }

  /** OT3-2586: A SERVER KILLED IN THE MIDDLE OF A TRADE runs no settleDroppedBarter. The goods are on disk with their op and the price waits for the
   *  page's next pack: with the page gone too, a thing sold was paid with nothing and a thing bought had cost nothing. So the character's row carries
   *  the coins such a trade has moved and no pack has shown (server.ts, as `gains`): what the purse has booked, or, before its op, what the window
   *  said, a sale by no more than what was seen sold fetches. Nothing once the session is being written for the last time: settleDroppedBarter books
   *  them right after it, on a record read back from that very row. */
  goldInTrade(player: Player, row = false): number {
    if (player.takesClosed) return 0;
    const packs = player.packsTold ?? 0, u = player.goldUntold, bd = player.lastBarter;
    // Finding 2517: `row`: a purchase of which only the price was heard is written neither with its price nor with its goods.
    const alone = row && u && (player.itemsReported ?? 0) === u.reports ? u.alone ?? 0 : 0;
    const told = u && u.packs === packs ? this.notReported(player, u.n - alone, u.said) : 0;
    if (player.system || !bd || bd.gold === 0 || !bd.goods || bd.packs !== packs || Date.now() - bd.at > BARTER_PAIR_MS) return told;
    const failed = player.containerOpFailed;
    if (failed && failed.key === bd.key && failed.at >= bd.at - DROPPED_BARTER_SLACK_MS) return told; // the page's refund decides
    if (bd.gold < 0) return told + bd.gold;
    const cont = bd.cellKey === undefined ? undefined : this.cells.getCached(bd.cellKey)?.containers[bd.key];
    const worth = this.saleWorth(player, bd.key, Date.now())?.worth;
    if (!cont || worth === undefined) return told;
    const purse = (this.purseMode === 'shared' ? undefined : cont.purses?.[player.charId]?.gold ?? cont.goldOrigin) ?? cont.gold ?? 0;
    return told + this.notReported(player, Math.min(bd.gold, purse, Math.ceil(SALE_HAGGLE_MAX * worth)), bd.said);
  }

  /** MERCHANT PURSE OP (economy finding 1). The delta is client-stated, so: only a player in
   *  conversation with that merchant (dialogue lock or its grace -- every service window is
   *  opened from dialogue, and the travel fare lands inside the grace); a FALL of the purse
   *  only as the other half of this player's own BarterDone for this merchant (their gold rose
   *  by at least as much), and never below 0; at most GOLD_OPS_PER_MIN. Refused ops change
   *  nothing (the client's local figure is corrected by the next ContainerState). */
  private merchantGold(player: Player, cont: CellDoc['containers'][string], ref: ObjRef, cellKey: string,
    goldDelta: number, reply: (ok: boolean, reason: string | undefined, stateSeq: number) => void, dropped = false, feeOnly = false): number | undefined {
    // OT3-1063 finding 040: the purse op of a barter the server already settled when the session
    // dropped (settleDroppedBarter), sent late by the same client once its session resumed: it is
    // that same trade, so it is answered as landed and changes nothing (a sale's fall would be
    // refused as no_barter and noted; a purchase's rise would be paid twice).
    if (!player.system && !dropped && !feeOnly && player.charId) {
      this.takeUpCut(player, (cut) => cut.key === ref.key);
      const d = this.droppedBarters.get(player.charId);
      const bd = player.lastBarter;
      const ownPair = bd && bd.key === ref.key && Date.now() - bd.at <= BARTER_PAIR_MS;
      if (d && Date.now() - d.at > BARTER_PAIR_MS) this.droppedBarters.delete(player.charId);
      else if (d && !ownPair && d.key === ref.key && goldDelta !== 0 && Math.sign(goldDelta) === Math.sign(d.delta)
        && Math.abs(goldDelta) <= Math.abs(d.delta)) {
        this.droppedBarters.delete(player.charId);
        log('info', 'world.dropped_barter_late_op', { by: player.name, goldDelta, settled: d.delta, cellKey });
        reply(true, undefined, cont.stateSeq);
        return;
      }
    }
    // What this player's own BarterDone at this merchant says they paid (read before the
    // refusal check consumes it): a purchase is the purse's rise matched by the pack's fall.
    // OT3-539: the claim is the client's own, so it counts only up to gold the server saw in the
    // pack: what it holds now, or held before a recent snapshot showed it fall (the payment
    // itself). No pack doc to judge by (never treated as guilt): the claim as stated.
    // Finding 1692: `feeOnly`: the client says no Barter window made this rise (training, a spell, a repair, a trip).
    // The trade before it is another matter: an even swap sends no purse op of its own, and a sale's waits for its
    // items' answers. Judged by that trade, the fee was refused, or it used up the sale's half. A fee is held to the
    // pack like any other (feepair.ts), so the word buys nothing.
    const bd = feeOnly ? undefined : player.lastBarter;
    const claimed = bd && bd.key === ref.key && Date.now() - bd.at <= BARTER_PAIR_MS ? Math.max(0, -bd.gold) : 0;
    const heldGold = claimed > 0 ? this.heldCount?.(player, GOLD) : undefined;
    const peak = player.goldPeak && Date.now() - player.goldPeak.at <= GOLD_PEAK_MS ? player.goldPeak.n : 0;
    const paidIn = heldGold === undefined ? claimed : Math.min(claimed, Math.max(heldGold, peak));
    // OT3-585: what the server saw this player sell here since the last purse op (closed by this one).
    const tally = player.system || feeOnly ? undefined : this.closeSaleTally(player, ref.key, Date.now());
    const sale = this.goldCheck === 'off' ? undefined : tally;
    const why = player.system ? undefined : this.goldOpRefusal(player, ref.key, goldDelta, sale, dropped, feeOnly);
    if (why) {
      metrics.merchantGoldRefused.inc({ why, mode: this.goldCheck });
      log('warn', 'world.merchant_gold_refused', { by: player.name, account: player.accountKey, goldDelta, why, mode: this.goldCheck, cellKey });
      if (this.goldCheck === 'enforce') {
        if (why !== 'rate') this.moderationNote?.(player.accountKey, 'merchant_gold_refused');
        reply(false, 'refused', cont.stateSeq);
        return;
      }
    }
    hintGold(player, 'merchant'); // OT3-189
    // OT3-278: the purse rose = the player paid. The bought item may not have come as a take.
    if (goldDelta > 0) itemSources.credit(player, 'purchase', undefined, 1, cellKey);
    if (goldDelta > 0 && !player.system) notePursePaid(player, Math.min(goldDelta, paidIn > 0 ? paidIn : goldDelta)); // finding 156
    // A DELTA, not an absolute: deltas from two players at one shared purse commute.
    const purse = this.purseOf(player, cont, cellKey);
    const before = purse.gold ?? 0;
    const packs = player.packsTold ?? 0;
    // OT3-278 (false-positives F3): the purse FELL = the merchant paid the player that much (a
    // sale): a server-seen gold credit for the inventory budget. From the purse this character
    // sees (economy's per-character view), never more than it holds.
    // OT3-585: ...and never more than the sale could fetch without magic; past that the fall is
    // counted and noted (a fortified haggle is vanilla; see noteSold).
    const fetch = sale?.worth === undefined ? Infinity : Math.ceil(SALE_HAGGLE_MAX * sale.worth);
    const explained = Math.min(-goldDelta, before, fetch);
    if (goldDelta < 0 && explained > 0) itemSources.credit(player, 'sale', GOLD, explained, cellKey);
    const fetched = goldDelta < 0 && tally?.worth !== undefined ? Math.min(-goldDelta, before, Math.ceil(SALE_HAGGLE_MAX * tally.worth)) : 0; // what a sale brings the seller, when it can be priced
    if (goldDelta < 0 && !player.system) this.noteNewAccountSale(player, Math.min(-goldDelta, before), cellKey); // OT3-1102
    if (goldDelta < 0 && -goldDelta > fetch && !player.system) {
      metrics.wireChecks.inc({ check: 'barter_value', result: 'observed' });
      this.moderationNote?.(player.accountKey, 'barter_over_value');
      log('warn', 'world.barter_over_value', { by: player.name, account: player.accountKey, goldDelta, sold: sale?.sold, worth: sale?.worth, cellKey });
    }
    const after = Math.max(0, before + goldDelta);
    if (goldDelta !== 0 && !player.system) metrics.merchantPurseGold.inc({ dir: goldDelta > 0 ? 'paid_in' : 'paid_out' }, Math.abs(goldDelta)); // OT3-379
    // A trade the window cannot make, noted on the moderation ledger (backlog 166):
    // - a FALL beyond what the purse holds (its starting gold plus what players paid in since
    //   the restock): the merchant paid out gold it did not have;
    // - a RISE nobody's BarterDone paid for (a service fee) beyond the whole starting purse.
    // OT3-379: a PURCHASE (the rise matched by this player's BarterDone paying at least as
    // much) is never one, whatever the starting purse: Seyda Neen's outdoor NPCs start at 0,
    // and the old |delta| > goldOrigin flagged every honest purchase from them.
    // OT3-668: a SERVICE FEE (a travel fare, training, a spell, a repair) is such a rise, and
    // every travel NPC starts at 0, so every honest trip was noted. A fee is now held to the
    // pack (feepair.ts): excused once the server sees the payer's gold fall by as much within
    // FEE_PAIR_MS, in either order; noted at once only when it is more than any gold the server
    // has seen in the pack (no pack doc = none seen: nothing backs the payment); otherwise
    // noted when the window passes unpaid (the next declaration or purse op).
    let anomaly = goldDelta < 0 && -goldDelta > before;
    if (!player.system) {
      const late = unpaidFee(player);
      if (late) noteUnpaidFee((a, k) => this.moderationNote?.(a, k), player, late);
    }
    if (goldDelta > 0 && !player.system) {
      const paid = Math.min(goldDelta, paidIn);
      const gated = goldDelta > paidIn && cont.goldOrigin !== undefined && goldDelta > cont.goldOrigin;
      const fee = gated ? goldDelta - paid : 0;
      const seen = Math.max(this.heldCount?.(player, GOLD) ?? 0, peak);
      if (fee > seen) anomaly = true;
      else purseRose(player, paid, fee, { cellKey, goldDelta, ...(cont.goldOrigin !== undefined ? { goldOrigin: cont.goldOrigin } : {}) }, Date.now(), ref.key); // finding 220
    }
    if (anomaly) {
      this.moderationNote?.(player.accountKey, 'merchant_gold_delta');
      log('warn', 'world.merchant_gold_anomaly', { by: player.name, account: player.accountKey, goldDelta, goldOrigin: cont.goldOrigin, cellKey });
    }
    if (!player.system && !dropped && bd && bd.key === ref.key && bd.packs === packs) { // the pack is told after the purse
      const n = goldDelta > 0 ? -Math.min(goldDelta, claimed) : fetched;
      const had = player.goldUntold?.packs === packs ? player.goldUntold : undefined;
      const reports = player.itemsReported ?? 0, quiet = had?.reports === reports;
      const alone = n < 0 && !bd.goods && [...bd.got ?? []].some(([, left]) => left > 0) && reports === (bd.reports ?? 0) ? n : 0;
      player.goldUntold = { n: (had?.n ?? 0) + n, packs, cellKey, said: had?.said ?? bd.said ?? 0, reports,
        goods: [...had?.goods ?? [], ...this.boughtUntold(player, bd, cont, Math.max(0, Math.min(goldDelta, paidIn)) + (tally?.worth ?? 0))], alone: (quiet ? had?.alone ?? 0 : 0) + alone };
    }
    // merchantGoldCheck = "off" left it here, and the trade was settled a second time at the session's end.
    if (!player.system && !dropped && bd && bd.key === ref.key && player.lastBarter === bd) delete player.lastBarter;
    if (purse !== cont) {
      // This character's own view: nobody else sees it, so nothing is relayed.
      const nowH = absGameHours(this.cells.worldM7().time) + (this.personalOffsetHours?.(player) ?? 0);
      const purses = (cont.purses ??= {});
      const had = purses[player.charId];
      if (!had && Object.keys(purses).length >= MAX_PURSE_VIEWS) {
        // ponytail: bounded per merchant; past it the oldest view is forgotten (= restocked).
        const oldest = Object.entries(purses).sort((x, y) => x[1].restockAt - y[1].restockAt)[0];
        if (oldest) delete purses[oldest[0]];
      }
      purses[player.charId] = { gold: after, restockAt: had?.restockAt ?? nowH + GOLD_RESTOCK_HOURS };
      this.cells.markDirty(cellKey, NO_COPIES);
      if (!player.system) this.valueMoved?.(player, cellKey); // OT3-557: see below
      reply(true, undefined, cont.stateSeq);
      log('debug', 'world.merchant_gold', { by: player.name, before, after, cellKey, own: true });
      return fetched;
    }
    cont.gold = after;
    cont.stateSeq += 1;
    this.cells.markDirty(cellKey);
    // OT3-557: the purse is the other half of gold the client's pack declared; the op is an outbox
    // one-shot, acked once the PLAYER doc is written, and this cell used to wait for the 45 s
    // sweep: a crash in between kept the player's sale gold and gave the merchant its purse back.
    // Journalled with the character like a take (persist/atomic.ts), so it is on disk at the Ack.
    if (!player.system) this.valueMoved?.(player, cellKey);
    reply(true, undefined, cont.stateSeq);
    this.relayCellExcept(cellKey, player.id, 'ContainerUpdate', {
      ...objRefToJs(ref), gold: after, stateSeq: cont.stateSeq,
    });
    log('debug', 'world.merchant_gold', { by: player.name, before, after, cellKey });
    return fetched;
  }

  /** OT3-585: an item record's base value (the content table, or a record this world minted);
   *  undefined = it cannot be priced. Unset = no prices: a sale is not weighed against what was sold. */
  itemValue?: (id: string) => number | undefined;
  /**
   * OT3-585: WHAT A MERCHANT PAYS FOLLOWS FROM WHAT THE SERVER SAW IT SOLD. A purse fall was
   * bounded only by the gold the client's own BarterDone claimed to have gained, so a forged
   * BarterDone emptied a purse for nothing sold, and the 'sale' credit explained the gold in the
   * pack. The server sees the sale itself: the puts that landed in that merchant's stock. Each is
   * tallied with its base value until that merchant's next purse op closes the tally.
   *   - Nothing put at all: there was no sale, and the fall is refused (exceeds_sold; enforce
   *     under merchantGoldCheck, like exceeds_gain).
   *   - Something sold: the engine has NO ceiling on a haggle (tradewindow.cpp haggle: the roll
   *     is -4d + 50 + (pcTerm - npcTerm) with uncapped, fortifiable Mercantile, Luck and
   *     Personality, so a fortified character sells a spoon for the whole purse). What it has is
   *     the ceiling without magic: the merchant offers at most 0.75 of base value (a creature
   *     merchant exactly base, and never haggles), and a character at 100 Mercantile, Luck,
   *     Personality and Disposition with full fatigue (pcTerm 225) can raise that by at most
   *     100/32, i.e. to SALE_HAGGLE_MAX x base. The 'sale' gold credit (what the item-source
   *     budget takes as explained) is clamped to that; a fall past it is counted and noted
   *     (barter_over_value), not refused: refusing it would refuse a vanilla-legal fortified haggle.
   * A sale's worth counts 1 extra per item (the engine's 1 gold floor per stack). A filled soul gem
   * is worth its soul times its own value, and holds a soul of at most 3 times its value
   * (fSoulGemMult). An item nothing here can price leaves the worth unknown (no clamp, no note).
   */
  private noteSold(player: Player, key: string, itemId: string, n: number): void {
    const now = Date.now();
    let t = player.barterSold;
    if (!t || t.key !== key || now - t.at > SALE_TALLY_MS) t = player.barterSold = { key, at: now, items: new Map() };
    t.at = now;
    const id = itemId.toLowerCase();
    const row = t.items.get(id);
    if (row) { row.n += n; return; }
    if (t.items.size >= 4 * MAX_BARTER_ENTRIES) { t.items.set('', { n: 1, unit: undefined }); return; } // bounded; past it the worth is unknown
    const base = this.itemValue?.(id);
    t.items.set(id, { n, unit: base === undefined ? undefined : id.startsWith('misc_soulgem') ? Math.max(base, 3 * base * base) : base });
  }
  /** Close this player's tally for a merchant: how many puts landed and what they were worth
   *  (undefined = something in it cannot be priced). undefined = the tables carry no values. */
  private closeSaleTally(player: Player, key: string, now: number): { sold: number; worth: number | undefined } | undefined {
    const sale = this.saleWorth(player, key, now);
    if (player.barterSold?.key === key) delete player.barterSold;
    return sale;
  }
  private saleWorth(player: Player, key: string, now: number): { sold: number; worth: number | undefined } | undefined {
    const t = player.barterSold?.key === key && now - player.barterSold.at <= SALE_TALLY_MS ? player.barterSold : undefined;
    if (this.itemValue?.(GOLD) === undefined) return undefined;
    let sold = 0;
    let worth: number | undefined = 0;
    for (const row of t?.items.values() ?? []) {
      sold += row.n;
      worth = worth === undefined || row.unit === undefined ? undefined : worth + row.n * (row.unit + 1);
    }
    return { sold, worth };
  }

  /** Why this purse op is not one a barter/service makes, or undefined. Off: never. */
  private goldOpRefusal(player: Player, key: string, goldDelta: number, sale?: { sold: number }, dropped = false, feeOnly = false): string | undefined {
    if (this.goldCheck === 'off') return undefined;
    const now = Date.now();
    const w = player.goldOpWindow && now - player.goldOpWindow.at < 60_000 ? player.goldOpWindow : { at: now, n: 0 };
    w.n += 1;
    player.goldOpWindow = w;
    if (w.n > GOLD_OPS_PER_MIN) return 'rate';
    const bd = player.lastBarter;
    const paired = !feeOnly && bd && bd.key === key && now - bd.at <= BARTER_PAIR_MS ? bd : undefined;
    // Finding 1501: nor does a trade said again after a dead line have its talk any more (bounded below by what it says).
    const again = paired !== undefined && (player.replaysUntil ?? 0) > now;
    if (!dropped && !again && !this.talkingTo?.(key, player.id)) return 'not_talking'; // a dropped session's talk is released
    if (goldDelta < 0) {
      // The merchant paid out: only a sale does that, and a sale is a Barter window, which
      // reports the player's own gold rise first (objects.lua onBarterClose).
      delete player.lastBarter;
      if (!paired) return 'no_barter';
      if (-goldDelta > paired.gold) return 'exceeds_gain';
      // OT3-585: ...and only for a sale: something this player put into this merchant's stock.
      if (sale && sale.sold === 0) return 'exceeds_sold';
      return undefined;
    }
    // The purse rose: a purchase (paired: by no more than the player paid) or a service fee
    // (training, spells, travel, repair: no BarterDone, bounded by the op cap and the rate).
    if (paired) {
      delete player.lastBarter;
      if (goldDelta > Math.max(0, -paired.gold)) return 'exceeds_paid';
    }
    return undefined;
  }

  /** Finding 1500: the take this put lived on was refused: so is the put, and `back` of it returns to the record. */
  private refusePutWithTake(player: Player, body: LTable, pre: NonNullable<ReturnType<WorldState['prePut']>>, short: number, back: number): void {
    if (back > 0) { this.putBack(player, body, pre.itemId, back, pre.states, pre.debited); this.refusedStays(player, pre.itemId, back, false, back); } // finding 2168
    else leavingDecided(player, body);
    const key = parseObjRef(body)?.key ?? '';
    log('info', 'world.put_refused_with_take', { by: player.name, itemId: pre.itemId, n: pre.n, short, key });
    player.containerOpFailed = { key, at: Date.now() };
    this.saidNo.note(player.charId, body); // finding 2515
    player.peer.sendEvent('ContainerOpResult', { opId: finite(body.get('opId')), ok: false, reason: 'gone', stateSeq: 0 });
  }

  /** A human op with its request-time half (prePut) already run: a refused or parked put gives
   *  back what came off the server's pack. */
  private async containerOpWith(player: Player, body: LTable, pre: ReturnType<WorldState['prePut']>): Promise<void> {
    let landed = false;
    if (pre?.ahead) { // finding 1500: paid by the report of a take: is that one refused, so is this
      await takesElsewhere(player, pre.waits ?? []);
      const short = spendShort(player, pre.itemId, pre.ahead);
      if (short > 0) { this.refusePutWithTake(player, body, pre, short, pre.n - short); return; }
    }
    if (pre && !pre.refuse && pre.held !== undefined) { // ...and one of a thing the pack told was still waited for (OT3-736): the record never had it
      const lacks = (): number => (itemCount(body.get('n'), pre.itemId) ?? 0) - pre.n - (this.heldCount?.(player, pre.itemId) ?? 0);
      if (lacks() > 0) await takesElsewhere(player, pre.waits ?? []);
      const short = lacks() > 0 ? spendShort(player, `drop:${pre.itemId}`, lacks()) : 0;
      if (short > 0) { this.refusePutWithTake(player, body, pre, short, pre.n); return; }
    }
    try { landed = (await this.containerOp(player, body, false, pre)) === true; } finally {
      const verdict = this.takeVerdicts.get(body);
      this.takeVerdicts.delete(body);
      if (!player.system && body.get('op') === 'take' && verdict !== 'parked') { // OT3-736: decided; finding 1500: parked, it is still on its way
        const tid = str(body.get('itemId'), MAX_RECORD_ID);
        const tn = tid ? itemCount(body.get('n'), tid) : undefined;
        if (tid && tn !== undefined) {
          takeDone(player, tid, tn);
          if (verdict === 'ok') takeDecided(player, body);
          else if (verdict !== 'refused') this.takeCameToNothing(player, body, tid, tn); // (refused: moveRefused has)
        }
      }
      if (pre?.debited && !landed) this.putBack(player, body, pre.itemId, pre.n, pre.states, true); // OT3-969: its states too
      if (pre?.debited && pre.refused) this.refusedStays(player, pre.itemId, pre.n, false, pre.n); // finding 2168: theirs until the page has heard it
      if (pre) leavingDecided(player, body);
      if (pre && verdict === 'parked') this.leaves(player, body, pre.itemId, itemCount(body.get('n'), pre.itemId) ?? 0); // finding 2513: what packs told from here on take off for it
      if (verdict === 'parked' && player.takesClosed) this.endParked(player); // ...and the session ended while this waited for its turn
    }
  }

  /** Finding 2513: AS A SESSION ENDS, WHAT STILL WAITS FOR A CONTAINER'S FIRST CONTENTS IS DECIDED: it stays where the record has it. Before the
   *  character's record is written for the last time. Not a trade's goods: they are paid for (settleDroppedBarter). */
  endParked(player: Player): void {
    if (player.system) return;
    const trader = player.lastBarter?.key;
    for (const asks of [this.seedAsks, this.packAsks, this.forkCorpseAsks]) { // the last: the body of one's own copy (finding 2912)
      for (const [k, ask] of asks) {
        if (!ask.ops) continue;
        const mine = ask.ops.filter((o) => o.player === player);
        if (mine.length === 0) continue;
        ask.ops = ask.ops.filter((o) => o.player !== player);
        if (trader !== undefined && k.endsWith(`|${trader}`)) continue;
        for (const { body } of mine.reverse()) { // the last first: a put may have lived on the take before it
          const id = str(body.get('itemId'), MAX_RECORD_ID), n = itemCount(body.get('n'), id), op = body.get('op');
          if (!id || n === undefined || body.get('script') === true) continue;
          log('info', 'world.parked_op_ended', { player: player.name, op: String(op), itemId: id, n, at: k });
          if (op === 'take') { takeDone(player, id, n); this.takeRefused(player, body, id, n); }
          else if (op === 'put') this.keepRefused(player, id, n, body);
        }
      }
    }
  }

  /** Findings 2163, 2168 (refusalheard.ts): a take or a put was refused, and the page told. */
  private moveRefused(player: Player, body: LTable, pre?: { refused?: true }): void {
    this.takeVerdicts.set(body, 'refused');
    if (player.system || body.get('script') === true) return; // a script's move never touched the pack (OT3-585)
    this.saidNo.note(player.charId, body); // finding 2515
    if (pre) { pre.refused = true; return; } // a put: containerOpWith gives it back first
    const id = str(body.get('itemId'), MAX_RECORD_ID), n = itemCount(body.get('n'), id);
    if (body.get('op') === 'take' && id && n !== undefined) this.takeRefused(player, body, id, n);
  }
  private takeRefused(player: Player, body: LTable, id: string, n: number): void {
    this.saidNo.note(player.charId, body); // finding 2515
    // The page's report of it (its 0.25 s look at the pack) is no gain, and the undo it does on the refusal never says so (#235).
    this.refusedStays(player, id, n, true, n - this.takeCameToNothing(player, body, id, n));
    if (this.restockingStays && player.charId && body.get('pick') !== true) this.refusedHere(player.charId, body, id.toLowerCase(), n);
  }
  /** A refused drop, or a put refused before it was taken off: it stays theirs. A pack told since it was received has taken it off
   *  the record already: that much is put back, with its states, and no more (another one of the kind may have been used up). */
  private keepRefused(player: Player, id: string, count: number, of: LTable): void {
    if (player.system) return;
    this.saidNo.note(player.charId, of); // finding 2515 (a drop has no such number)
    this.putBack(player, of, id, count);
    const held = this.heldCount?.(player, id);
    if (held === undefined) { this.markInv?.(player, id); return; } // the session has ended meanwhile
    this.refusedStays(player, id, Math.min(count, held), false, count);
  }
  /** What the drop or put `of` took off the record comes back, at most `n`; `states`: those its own debit took. `debited`: it was
   *  paid at its request, so with its note forgotten all of it is due. */
  private putBack(player: Player, of: LTable, id: string, n: number, states: readonly ItemStateDoc[] = [], debited = false): void {
    const l = leavingDecided(player, of) ?? { gone: debited ? n : 0, funds: 0 }, back = Math.min(n, l.gone);
    if (back <= 0 || !this.creditBack) return;
    const spend = Math.min(l.funds, back, this.overtaken(player, id));
    const told = spend > 0 ? this.debitAcquired?.(player, id, spend) ?? [] : [];
    this.creditBack(player, id, back, back === n ? [...states, ...told] : told);
  }
  /** The page is told no, and until it has heard that (or for good, when the line is gone) the record speaks for `id`: a page cut
   *  off before its next pack kept its own count, and what it had put down was in no place. */
  private refusedStays(player: Player, id: string, n: number, take: boolean, quiet: number): void {
    if (player.system || n <= 0) return;
    noteRefused(player, id, n, take, Math.min(quiet, n));
    this.markInv?.(player, id);
  }
  /** The count of `id` is the server's own until the page's next pack (PlayerDoc.invSrv). */
  markInv?: (player: Player, recordId: string) => void;
  /** How many of `id` packs told lately took off the record and nobody has spent (playerstate.ts recentlyLeft). */
  private overtaken(player: Player, id: string): number {
    return Math.max(0, (this.heldCount?.(player, id) ?? 0) - (this.packCount?.(player, id) ?? 0));
  }
  /** A drop or put of the pack's own was received (refusalheard.ts). */
  private leaves(player: Player, of: LTable, recordId: string, n: number): void {
    const id = /^gold_(005|010|025|100)$/i.test(recordId) ? GOLD : recordId;
    if (player.leaving?.some((l) => l.of === of)) return; // finding 2513: it waited, and is noted since
    if (this.heldCount?.(player, id) !== undefined) leavingAsked(player, of, id, n, this.packCount?.(player, id) ?? 0, this.overtaken(player, id));
  }

  /** OT3-322 (review 2026-11-13): an op parked behind a seed is REPLAYED with its request-time
   *  half run again (trade lock, held count, debit). Replayed bare, a put skipped the unowned-put
   *  check and the debit: put X, trade X away while the seed was pending, and X was in both. */
  private async replayParkedOp(player: Player, body: LTable): Promise<void> {
    const pre = this.prePut(player, body);
    if (pre?.refuse) {
      const opId = finite(body.get('opId'));
      if (opId !== undefined) player.peer.sendEvent('ContainerOpResult', { opId, ok: false, reason: pre.refuse, stateSeq: 0 });
      this.keepRefused(player, pre.itemId, pre.n, body);
      const rk = parseObjRef(body)?.key; // OT3-1063 finding 040
      if (rk && !player.system) player.containerOpFailed = { key: rk, at: Date.now() };
      return;
    }
    if (!player.system && body.get('op') === 'take') { // OT3-736: on its way again (containerOpWith settles it)
      const tid = str(body.get('itemId'), MAX_RECORD_ID);
      const tn = tid ? itemCount(body.get('n'), tid) : undefined;
      if (tid && tn !== undefined) { takeDone(player, tid, tn); takeSent(player, tid, tn); }
    }
    await this.containerOpWith(player, body, pre);
  }

  /** Finding 2518 (takesinflight.ts): a take is received. */
  private fitAhead(player: Player, id: string): void {
    const held = this.heldCount?.(player, id);
    if (held !== undefined) fitDeclaredAhead(player, id, held - (player.pendingAcquired?.get(id) ?? 0));
  }

  /** Finding 2980: a drop of `n` is received: what had come of its kind by now, and what packs have shown of it that is still there without it. */
  private markLaidDown(player: Player, recordId: string, n: number): LaidMark {
    const id = /^gold_(005|010|025|100)$/i.test(recordId) ? GOLD : recordId, held = this.heldCount?.(player, id);
    if (held !== undefined) fitDeclaredAhead(player, id, Math.max(0, held - n - (player.pendingAcquired?.get(id) ?? 0)));
    return laidMark(player, id);
  }

  /** Finding 1500: a take out of a container came to nothing: neither its report nor what that paid for stands. Returns how much of it
   *  the page has reported. */
  private takeCameToNothing(player: Player, body: LTable, tid: string, tn: number): number {
    const paid = spendPaidAhead(player, tid, tn), told = reportedEarly(player, tid, tn), said = takeDecided(player, body);
    const undone = this.undoAcquired(player, tid, Math.min(tn - paid, Math.max(0, told.early - told.ignored)));
    noteShort(player, `drop:${tid}`, tn); // a drop judged behind it is refused if the record has not enough
    const left = this.overtaken(player, tid), short = this.takeUnpaid?.(player, tid, paid) ?? 0;
    leavingUndone(player, tid, Math.min(left, paid - short));
    noteShort(player, tid, short); // a put it has paid for already
    return Math.min(tn, Math.max(undone + paid, told.early, said));
  }

  /** A refused take: the client's 0.25 s acquisition diff already credited pendingAcquired and
   *  the undo it does on the refusal never debits it (#235), so take it back here. */
  private undoAcquired(player: Player, itemId: string, n: number): number {
    const led = player.pendingAcquired;
    const had = led?.get(itemId) ?? 0;
    if (led && had > 0) {
      if (had > n) led.set(itemId, had - n);
      else led.delete(itemId);
    }
    return Math.min(had, n);
  }
  /** What became of a human's take: landed, refused, or waiting for the container's first seed (parked). */
  private readonly takeVerdicts = new WeakMap<LTable, 'ok' | 'refused' | 'parked'>();
  /** Finding 1500: a page that never hears the refusal takes the record's count of it when it comes back. */
  takeUnpaid?: (player: Player, itemId: string, paid: number) => number; // how much of `paid` the record has not

  /** Resolves true when a human put landed (its item left the pack for good: see handleEvent). */
  // OT3-1063 finding 294: AN ARROW LEFT IN A PEER NPC IS THE SHOOTER'S. Vanilla stores a shot arrow
  // in the victim (fProjectileThrownStoreChance) for the shooter to take back from the body. The
  // peer stored an avatar's arrow in the SHARED actor, so the holder's seed carried it into every
  // character's copy of the corpse (OT3-82): a friend looted it, and the shooter got it back too.
  // The peer now stores nothing (combat.cpp projectileHit) and reports the arrow here; it waits,
  // per character, until the corpse is opened or looted and then lands in the shooter's own copy.
  // Peer only; bounded; in memory (a restart forgets unlooted stuck arrows, as a respawn would).
  // Finding 295: the held arrows are in the cell doc (stuckArrows), saved with it: kept in memory
  // only, a restart before the corpse was looted lost them.
  static MAX_STUCK_KEYS = 256; // per cell
  static MAX_STUCK_PER_CHAR = 64;
  private arrowStuck(player: Player, body: LTable): void {
    if (player.system !== true) { this.invalid(player, 'PeerArrowStuck'); return; }
    const ref = parseObjRef(body);
    const cellKey = str(body.get('cellKey'), MAX_CELL_KEY);
    const item = str(body.get('item'), MAX_RECORD_ID)?.toLowerCase();
    const by = finite(body.get('by'));
    const shooter = by === undefined ? undefined : this.roster.get(by);
    if (!ref || !cellKey || !item || this.isKnownItem?.(item) === false) { this.invalid(player, 'PeerArrowStuck'); return; }
    if (!shooter || shooter.system === true || !shooter.charId) return; // nobody to keep it for
    const charId = shooter.charId;
    this.enqueue(async () => {
      const doc = await this.cells.get(cellKey);
      if (!doc) return;
      const all = (doc.stuckArrows ??= {});
      let byChar = all[ref.key];
      if (!byChar) {
        const keys = Object.keys(all);
        if (keys.length >= WorldState.MAX_STUCK_KEYS) delete all[keys[0]!];
        all[ref.key] = byChar = {};
      }
      const items = (byChar[charId] ??= {});
      let total = 0;
      for (const v of Object.values(items)) total += v;
      if (total >= WorldState.MAX_STUCK_PER_CHAR) return;
      items[item] = (items[item] ?? 0) + 1;
      this.cells.markDirty(cellKey);
      log('info', 'world.arrow_stuck', { cellKey, key: ref.key, by: shooter.name, item }); // s1681
    }, cellKey);
  }

  /** Finding 1721: WHAT A CHARACTER PUT ON A BODY IS THEIRS WHEN HE STANDS AGAIN. The body's row goes when the death is forgotten
   *  (in a busy cave after 24 minutes), and with it went what somebody too heavily laden had left there to fetch; the
   *  original leaves such a body lying for good. As at a cell's reset (CellStore.resetCell), what was PUT rides through: he
   *  carries it, and whoever kills him next finds their own on their own copy of the body. */
  private static MAX_LAID_KEYS = 256; // per cell
  private keepLaid(doc: CellDoc, cellKey: string, refKey: string, own: readonly string[] = [], cont: CellDoc['containers'][string] | undefined = doc.containers[refKey]): void {
    if (!refKey.startsWith('c:') || !cont?.views || cont.gold !== undefined) return;
    for (const [c, items] of laidBy(cont, (ch, id) => this.artifactTaken?.(ch, cellKey, refKey, id) === true)) {
      if (own.includes(c)) continue; // finding 1720: they keep the body itself
      const all = (doc.leftOn ??= {});
      const keys = Object.keys(all);
      if (!all[refKey] && keys.length >= WorldState.MAX_LAID_KEYS) delete all[keys[0]!];
      const at = (all[refKey] ??= {}), have = { items: at[c] ?? [] };
      addItems(have, items);
      at[c] = have.items;
      this.cells.markDirty(cellKey);
    }
  }
  /** Finding 2622: A TRADER WHO DIED WITH THINGS PLAYERS HAD SOLD HIM keeps one row for everybody (traderToBody), and it went with his
   *  death: a writ sold by mistake, kept for its owner since finding 1163, was nowhere. In the original it lies on him for good. What is
   *  left on him beyond his own goods waits here until he trades again. */
  private keepSold(doc: CellDoc, refKey: string): void {
    const sold = this.soldOn(doc, refKey);
    if (!sold) return;
    const all = (doc.soldLeft ??= {}), have = { items: all[refKey]?.items ?? [] };
    addItems(have, sold.items);
    all[refKey] = { items: have.items, own: sold.own };
  }
  /** What players have sold to a trader and he still has, and how many of each thing were his own when he was first seen. */
  private soldOn(doc: CellDoc, refKey: string): SoldLeft | undefined {
    const cont = doc.containers[refKey];
    if (!refKey.startsWith('c:') || cont?.gold === undefined || !cont.origin) return undefined;
    const rolled = levStockIds(cont.levStock);
    const items = depositsOver(cont.origin, cont.items).filter((i) => i.id.toLowerCase() !== GOLD && !rolled.has(i.id.toLowerCase()));
    if (items.length === 0) return undefined;
    const own: Record<string, number> = {};
    for (const o of cont.origin) own[o.id.toLowerCase()] = (own[o.id.toLowerCase()] ?? 0) + o.n;
    return { items, own };
  }
  /** Finding 2594: WHAT PLAYERS SOLD TO A TRADER IS IN HIS SHOP, not on the body of a private fight as well: that body has his own goods, as
   *  finding 788 has it for a trader who dies for everybody. What a quest asks for stays on it (`soldKept`: who sold it by mistake and has him
   *  dead can fetch it nowhere else). `was`: what had been sold when the holder was told of the copy, which may have left the shop since. */
  private soldBeside(doc: CellDoc | undefined, refKey: string, was?: SoldLeft): SoldLeft | undefined {
    const now = doc && (this.soldOn(doc, refKey) ?? doc.soldLeft?.[refKey]);
    const items = (now?.items ?? []).filter((i) => !this.soldKept.has(i.id.toLowerCase())).map((i) => ({ id: i.id, n: i.n }));
    for (const w of was?.items ?? []) {
      const have = items.find((i) => i.id.toLowerCase() === w.id.toLowerCase());
      if (have) have.n = Math.max(have.n, w.n); else items.push({ ...w });
    }
    return items.length > 0 ? { items, own: now?.own ?? was?.own ?? {} } : undefined;
  }
  private applyLaid(doc: CellDoc, cellKey: string, refKey: string, cont: CellDoc['containers'][string], only?: readonly string[]): boolean {
    const byChar = doc.leftOn?.[refKey];
    if (!byChar || cont.gold !== undefined) return false;
    let any = false;
    for (const [c, items] of Object.entries(byChar)) {
      if (only && !only.includes(c)) continue;
      const view = this.bodyCopy(cont, c, cellKey, refKey);
      addItems(view, items);
      view.stateSeq += 1;
      delete byChar[c];
      any = true;
    }
    if (Object.keys(byChar).length === 0) delete doc.leftOn![refKey];
    if (Object.keys(doc.leftOn!).length === 0) delete doc.leftOn;
    return any;
  }

  /** Finding 1722: AN ARTIFACT IS EARNED ONCE BY EACH CHARACTER (DECISIONS-V2 OT3-410). Whoever is no quest's stands again for
   *  everybody, his killer too: Dreveni Hlaren had a Staff of Magnus for the same character every three days. The questloot
   *  ledger knows what they have had from him; their copy of his next body is without it. */
  isArtifact?: (itemId: string) => boolean;
  artifactTaken?: (charId: string, cellKey: string, refKey: string, itemId: string) => boolean;
  private bodyCopy(cont: CellDoc['containers'][string], charId: string, cellKey: string, refKey: string): ReturnType<typeof containerView> {
    const old = cont.views?.[charId], view = containerView(cont, charId, false, true);
    if (!old && view !== cont) view.items = view.items.filter((i) => this.artifactTaken?.(charId, cellKey, refKey, i.id) !== true);
    return view;
  }
  /** Makes their copy when the row has something they have had from him already. */
  private withoutTaken(cont: CellDoc['containers'][string], charId: string, cellKey: string, refKey: string): boolean {
    if (cont.gold !== undefined || cont.views?.[charId] || !cont.items.some((i) => this.artifactTaken?.(charId, cellKey, refKey, i.id) === true)) return false;
    this.bodyCopy(cont, charId, cellKey, refKey).stateSeq += 1;
    return true;
  }
  /** ... and a chest's copy goes when its owner has been away for long (pruneIdleViews): the artifact is not in the next one. */
  private chestWithoutTaken(player: Player, cont: CellDoc['containers'][string], cellKey: string, refKey: string): boolean {
    return !player.system && !!player.charId && !cont.stash && !cont.views?.[player.charId]
      && !cont.items.some((i) => this.keptItems.has(i.id.toLowerCase())) && this.withoutTaken(cont, player.charId, cellKey, refKey);
  }
  /** Finding 1722: it lies there again, so they have not had it (what they put back can look like the untouched row, and go). */
  onArtifactReturned?: (charId: string, cellKey: string, refKey: string, itemId: string) => void;
  /** Finding 1841: WHAT THEY WERE HANDED IS OFF THEIR COPY OF THE BODY. A quest's thing nobody has picked up is given to every
   *  killer after three minutes (questloot.ts), and it lay on the body too, for a minute or for hours: whoever searched it then
   *  had two. Theirs only: the row and the others' copies are as they were. */
  offTheBody(player: Player, cellKey: string, refKey: string, itemId: string): void {
    this.enqueue(async () => {
      const doc = await this.cells.get(cellKey), d = doc.actorDeaths?.[refKey], cont = doc.containers[refKey];
      if (typeof d !== 'object' || !player.charId || cont?.gold !== undefined) return;
      if (!cont) ((d.paid ??= {})[player.charId] ??= []).push(itemId);
      else {
        const seq = this.lessPaid(cont, player.charId, cellKey, refKey, itemId);
        const ref = parseRefKey(refKey);
        if (seq !== undefined && ref) player.peer.sendEvent('ContainerUpdate', { ...objRefToJs(ref), delta: { itemId, dn: -1 }, stateSeq: seq });
      }
      this.cells.markDirty(cellKey);
    }, cellKey);
  }
  /** Finding 1802: they killed this one before and searched that body. This one is their friends': their own copy of it is empty.
   *  Not when that was just now, nobody has given them a body of their own (keepKillersBody) and they have not looked: then this is it. */
  private noShare(charId: string, cellKey: string, refKey: string): void {
    this.enqueue(async () => {
      const doc = await this.cells.get(cellKey), d = doc.actorDeaths?.[refKey], cont = doc.containers[refKey];
      if (typeof d !== 'object' || cont?.gold !== undefined) return;
      const own = doc.forkCorpses?.[refKey]?.chars.includes(charId) === true
        || [...this.forkCorpseAsks].some(([k, ask]) => !ask.late && k.startsWith(`${cellKey}|${refKey}|`) && ask.chars.includes(charId));
      if (!own && Date.now() - (this.unsearched.get(`${charId}|${cellKey}|${refKey}`) ?? 0) <= WorldState.UNSEARCHED_MS) return;
      if (cont) this.emptyCopy(cont, charId, cellKey, refKey); else (d.had ??= []).push(charId);
      this.cells.markDirty(cellKey);
    }, cellKey);
  }
  /** Finding 2212: did this one stand up again for them once, because their quest needs him? His own things were on the first body,
   *  so there is nothing of his on any later one, whoever killed him. */
  stoodUp?: (charId: string, refKey: string) => boolean;
  /** ... so they have a copy of their own of it, with nothing on it yet. True = made now. */
  private laterBody(cont: CellDoc['containers'][string], charId: string, cellKey: string, refKey: string): boolean {
    if (cont.gold !== undefined || cont.views?.[charId] || this.stoodUp?.(charId, refKey) !== true) return false;
    this.emptyCopy(cont, charId, cellKey, refKey);
    return true;
  }
  private emptyCopy(cont: CellDoc['containers'][string], charId: string, cellKey: string, refKey: string): void {
    const view = this.bodyCopy(cont, charId, cellKey, refKey);
    view.items = []; view.stateSeq += 1;
  }
  private lessPaid(cont: CellDoc['containers'][string], charId: string, cellKey: string, refKey: string, itemId: string): number | undefined {
    const view = this.bodyCopy(cont, charId, cellKey, refKey), at = view.items.findIndex((i) => i.id.toLowerCase() === itemId.toLowerCase());
    if (at < 0) return undefined;
    if (--view.items[at]!.n <= 0) view.items.splice(at, 1);
    return ++view.stateSeq;
  }
  private openBody(player: Player, doc: CellDoc, cellKey: string, refKey: string, cont: CellDoc['containers'][string]): boolean {
    if (!player.system) this.unsearched.delete(`${player.charId}|${cellKey}|${refKey}`); // finding 1802
    const late = typeof doc.actorDeaths?.[refKey] === 'object' && !player.system && !!player.charId && this.laterBody(cont, player.charId, cellKey, refKey); // finding 2212: before anything is laid on it for them
    let any = this.applyStuck(doc, cellKey, refKey, cont) || late;
    const d = doc.actorDeaths?.[refKey], paid = typeof d === 'object' ? d.paid : undefined;
    if (paid && cont.gold === undefined) {
      for (const [c, items] of Object.entries(paid)) for (const i of items) this.lessPaid(cont, c, cellKey, refKey, i);
      delete (d as { paid?: unknown }).paid;
      any = true;
    }
    any = this.applyGifts(d, cellKey, refKey, cont) || any;
    if (typeof d === 'object' && d.had && cont.gold === undefined) {
      for (const c of d.had) this.emptyCopy(cont, c, cellKey, refKey);
      delete d.had;
      any = true;
    }
    return (!player.system && !!player.charId && this.withoutTaken(cont, player.charId, cellKey, refKey)) || any;
  }

  /** Finding 1621: what his own death script puts on him, into each killer's copy of the shared body. */
  private applyGifts(d: NonNullable<CellDoc['actorDeaths']>[string] | undefined, cellKey: string, refKey: string, cont: CellDoc['containers'][string]): boolean {
    if (typeof d !== 'object' || !d.gifts || cont.gold !== undefined) return false;
    let any = false;
    for (const [c, items] of Object.entries(d.gifts)) for (const [item, n] of Object.entries(items)) {
      if (n <= 0) continue;
      items[item] = 0; // laid: the same report again adds nothing
      any = true;
      // Finding 646: with script classes off the holder's body ran the same script and holds it already.
      if ((cont.origin ?? cont.items).reduce((sum, i) => sum + (i.id.toLowerCase() === item ? i.n : 0), 0) >= n) continue;
      const view = this.bodyCopy(cont, c, cellKey, refKey), stack = view.items.find((i) => i.id.toLowerCase() === item && !i.st);
      if (stack) stack.n += n; else view.items.push({ id: item, n });
      view.stateSeq += 1;
    }
    return any;
  }

  /** Finding 294: the stuck arrows waiting for this corpse, into each shooter's own copy. */
  private applyStuck(doc: CellDoc, cellKey: string, refKey: string, cont: CellDoc['containers'][string]): boolean {
    const laid = this.applyLaid(doc, cellKey, refKey, cont);
    const byChar = doc.stuckArrows?.[refKey];
    if (!byChar || cont.gold !== undefined) return laid;
    delete doc.stuckArrows![refKey];
    for (const [charId, items] of Object.entries(byChar)) {
      const view = this.bodyCopy(cont, charId, cellKey, refKey);
      for (const [id, n] of Object.entries(items)) {
        const have = view.items.find((i) => i.id.toLowerCase() === id && !i.st);
        if (have) have.n += n; else view.items.push({ id, n });
      }
      view.stateSeq += 1;
    }
    return true;
  }

  private async containerOp(player: Player, body: LTable, held = false,
    pre?: { held?: number; n?: number; debited?: boolean; states?: ItemStateDoc[]; named?: NamedStack[]; refused?: true }): Promise<boolean | void> {
    const got = await this.docAndRef(player, body, 'ContainerOpRequest');
    if (!got) {
      // Finding 1501: never in silence. Unanswered, what was taken stayed in the pack and in the chest, and a thing put away
      // was in neither.
      const id = finite(body.get('opId')), what = body.get('op');
      if (!player.system && id !== undefined && (what === 'take' || what === 'put')) {
        player.containerOpFailed = { key: parseObjRef(body)?.key ?? '', at: Date.now() };
        player.peer.sendEvent('ContainerOpResult', { opId: id, ok: false, reason: 'refused', stateSeq: 0 });
        this.moveRefused(player, body, pre);
      }
      return;
    }
    const { doc, ref, cellKey } = got;
    if (this.parkOnSeed(player, body, cellKey, ref.key)) { // its first seed is on its way
      if (!player.system) player.containerOpFailed = { key: ref.key, at: Date.now() }; // OT3-1063 finding 040: undecided
      this.takeVerdicts.set(body, 'parked');
      return;
    }
    const opId = finite(body.get('opId'));
    const forkCorpse = this.forkCorpseOf(player, doc, cellKey, ref.key); // OT3-1063 (finding 069): their own copy of it
    const packOf = forkCorpse || player.system ? undefined : this.followerPacks?.of(player, cellKey, ref.key); // finding 740
    const pack = packOf && this.followerPacks!.row(packOf.owner, ref.key);
    const packAsk = packOf && !pack ? this.packAsks.get(`${packOf.owner}|${ref.key}`) : undefined;
    if (packAsk && packAsk.ops.filter((o) => o.player === player).length < SEED_ASK_MAX_PARKED) {
      packAsk.ops.push({ player, body });
      player.containerOpFailed = { key: ref.key, at: Date.now() }; // undecided, as below
      this.takeVerdicts.set(body, 'parked');
      return;
    }
    const asked = forkCorpse || packOf ? undefined : this.bodyAsked(player, cellKey, ref.key); // finding 2912: taken before the holder has answered
    if (asked && (asked.ops ??= []).filter((o) => o.player === player).length < SEED_ASK_MAX_PARKED) {
      asked.ops.push({ player, body });
      player.containerOpFailed = { key: ref.key, at: Date.now() }; // undecided, as above
      this.takeVerdicts.set(body, 'parked');
      return;
    }
    if (opId !== undefined && !forkCorpse && !packOf && !this.sharedCorpseOf(player, doc, cellKey, ref.key) && this.phaseRefused(player, 'ContainerOpRequest', cellKey, ref.key)) { // OT3-267; OT3-785
      if (!player.system) player.containerOpFailed = { key: ref.key, at: Date.now() }; // OT3-1063 finding 040
      player.peer.sendEvent('ContainerOpResult', { opId, ok: false, reason: PHASE_REFUSED, stateSeq: doc.containers[ref.key]?.stateSeq ?? 0 });
      this.moveRefused(player, body, pre);
      return;
    }
    this.engageGhost(player, 'loot', cellKey, ref.key, { pulse: true, linger: LOOT_LINGER_MS }); // OT3-274
    const op = body.get('op');
    const itemId = str(body.get('itemId'), MAX_RECORD_ID);
    const n = itemCount(body.get('n'), itemId);
    // 'gold' is the merchant-purse op and carries a SIGNED delta instead of an item, so it is
    // validated separately from take/put rather than bent through itemCount (which requires >= 1).
    const isGold = op === 'gold';
    const goldDelta = isGold ? finite(body.get('goldDelta')) : undefined;
    if (opId === undefined || (op !== 'take' && op !== 'put' && !isGold)
        || (isGold ? (goldDelta === undefined || !Number.isInteger(goldDelta)
                     || Math.abs(goldDelta) > MAX_GOLD_DELTA) : (!itemId || n === undefined))) {
      this.invalid(player, 'ContainerOpRequest');
      return;
    }
    const cont = forkCorpse ?? (packOf ? pack : doc.containers[ref.key]);
    const reply = (ok: boolean, reason: string | undefined, stateSeq: number) => {
      // OT3-1063 finding 040: a take or put that did not land, for settleDroppedBarter.
      if (!ok && !isGold && !player.system) player.containerOpFailed = { key: ref.key, at: Date.now() };
      this.takeVerdicts.set(body, ok ? 'ok' : 'refused');
      // Finding 902: the client puts a refused sale back into the pack, as it does a refused drop
      // (059): credited up to what the record held (pre.n), classification only.
      if (!ok && op === 'put' && !player.system && pre?.debited && pre.n) itemSources.credit(player, 'returned', itemId, pre.n, player.cellKey, Date.now(), true);
      player.peer.sendEvent('ContainerOpResult', { opId, ok, ...(reason ? { reason } : {}), stateSeq });
      if (!ok && !isGold) this.moveRefused(player, body, pre);
    };
    // OT3-503 slice 7: an overflow copy of a hub cell writes nothing back, so nothing changes hands.
    if (!player.system && this.cellCopy?.(cellKey)) { reply(false, 'hub_copy', cont?.stateSeq ?? 0); return; }
    // OT3-272 (phase/inventory.ts): the lock their quest put there, the echo of a quest's item
    // move, and a quest gift recovered from a ref that has no row.
    const { home, fact: ownFact } = this.factAt(player, cellKey, ref.key); // finding 760: a relocated NPC's gift is under its home
    if (!isGold && !player.system && ((v) => lockRefused(v.docLock, v.fact, this.contentLock?.(cellKey, ref.key)))(this.lockView(player, doc, cellKey, ref.key))) { // OT3-1619
      log('info', 'world.container_op_locked', { player: player.name, cellKey, key: ref.key, op, itemId }); // OT3-1063 pass 80: never silent
      reply(false, 'locked', cont?.stateSeq ?? 0);
      return;
    }
    if (!isGold && itemId && n !== undefined && (this.phaseCapture?.relevant(home, ref.key) || this.escortBodyHome(player, cellKey, ref.key) !== undefined)) {
      const signed = op === 'put' ? n : -n;
      const echo = player.system !== true
        ? this.invEcho.humanEcho(player.charId, cellKey, ref.key, itemId, signed, body.get('script') === true)
        : (this.invEcho.peerEcho(cellKey, ref.key, itemId, signed) ? 'echo' : false);
      if (echo === 'refused') {
        // OT3-585: the engine's report of a script item move whose claim was refused (S7 enforce):
        // not a fact, so nothing changes, and the answer says so. The client does not undo a
        // script op on its pack (the script never touched the pack); it resyncs the container.
        log('info', 'world.container_script_refused', { from: player.name, cellKey, key: ref.key, op, itemId, n });
        reply(false, 'script_refused', cont?.stateSeq ?? 0);
        return;
      }
      if (echo === 'echo') {
        // OT3-585: an echo is the engine reporting the script's own item move (a removeitem deletes
        // the item, it lands in nobody's pack), so nothing is credited: crediting it 'script'
        // explained a forged take of an item a refused removeitem had named.
        log('info', 'world.container_script_echo', { from: player.name, cellKey, key: ref.key, op, itemId, n });
        reply(true, undefined, cont?.stateSeq ?? 0);
        // Finding 910: nor did it come OUT of the pack. prePut took it off the server's record as for
        // any put, and "landed" kept it off: Fargoth's 300 gold in the stump cost the player 300.
        return body.get('script') !== true;
      }
      if (player.system === true && !held && this.phaseCapture) {
        // Its attributed copy may still be on its way: decide one window from now.
        const t = guardedTimeout('container_put_wait', () => this.enqueue(async () => { await this.containerOp(player, body, true); }, cellKey), this.phaseCapture.windowMs);
        (t as { unref?: () => void }).unref?.();
        return;
      }
    }
    const delta = player.system || packOf ? undefined : itemsOf(ownFact); // finding 708: a pack has them in it
    const owner = this.viewerOf(player, cellKey) === player.charId;
    if (!cont && op === 'take' && delta && itemId && n !== undefined) {
      const plan = planTake(0, deltaCount(delta, itemId), n, owner);
      if (plan.ok) {
        this.writeFact?.(player.charId, home, ref.key, consumeDelta(delta, itemId, plan.fromDelta, ownFact));
        player.questTriggerAt = Date.now();
        itemSources.credit(player, 'container', itemId, n, cellKey); // OT3-278
        if (player.charId) this.binding?.noteLoot(player.charId, itemId, this.lootParty?.(player) ?? []);
        reply(true, undefined, 0);
        player.peer.sendEvent('ContainerUpdate', { ...objRefToJs(ref), delta: { itemId, dn: -n }, stateSeq: 0 });
        return;
      }
    }
    if (!cont) {
      reply(false, 'nostate', 0); // container never opened -> no canonical to transact on
      return;
    }
    if (isGold) {
      this.merchantGold(player, cont, ref, cellKey, goldDelta ?? 0, reply, false, body.get('fee') === true && (goldDelta ?? 0) > 0);
      if (packOf) this.followerPacks!.touch(packOf.owner);
      return;
    }
    // Past the gold branch this is take/put, so both are present -- but the validation above is
    // now a disjunction and no longer narrows them for the compiler. Re-assert rather than
    // cast: a cast would also silence a REAL regression here later.
    if (!itemId || n === undefined) {
      this.invalid(player, 'ContainerOpRequest');
      return;
    }
    // OT3-198: a stronghold guest looks at the owner's copy and changes nothing in it.
    if (!player.system && this.viewAs?.(player, cellKey)?.readOnly) {
      reply(false, 'guest', cont.stateSeq);
      return;
    }
    // OT3-716: a guild member stash takes things from its faction's members only. A take needs no
    // check: anyone else's copy of it is empty (a stash starts empty for everyone).
    if (op === 'put' && cont.stash && !player.system && this.mayStoreInStash && !this.mayStoreInStash(player, cellKey, ref.key)) {
      log('info', 'world.stash_not_member', { player: player.name, cellKey, key: ref.key, itemId });
      reply(false, 'members', cont.stateSeq);
      return;
    }
    // OT3-460: containment (quarantine; probation no longer, OT3-1102) stops a suspect account reaching SOMEONE ELSE. A put
    // into this character's own per-character copy of a chest or corpse reaches nobody (containerView:
    // only a purse, the peer and a character-less account share the row), so a new account may store its
    // things; only a SHARED row (merchant, system) stays contained.
    // Finding 740: a companion's pack is its owner's own; for a friend on the same walk it is somebody else's.
    const ownCopy = !player.system && !!player.charId && (packOf ? packOf.owner === player.charId : cont.gold === undefined);
    if (op === 'put' && !ownCopy && this.contained(player)) {
      metrics.containedActions.inc({ action: 'put' });
      log('warn', 'contain.put_refused', { player: player.name, account: player.accountKey, itemId });
      reply(false, 'contained', cont.stateSeq); // a container is how an item reaches someone else
      return;
    }
    // OT3-82: take/put land on this character's own copy (shared for merchants and the peer).
    const sharedRow = !ownCopy; // containerView returns the row
    // OT3-178: a bound item never reaches anyone else, so it may not go into a SHARED row (a
    // merchant's stock, the peer's). OT3-367: a character's OWN copy of a chest is seen by
    // nobody else (a stronghold guest only looks), so an artifact can be stored at home.
    if (op === 'put' && !player.system && sharedRow && this.binding && (cont.gold !== undefined && !packOf ? !this.binding.mayLeave(player.charId, itemId, 'sell') : this.binding.isBound(itemId))) {
      reply(false, 'bound', cont.stateSeq);
      return;
    }
    if (op === 'take' && packOf && sharedRow && this.binding?.isBound(itemId)) { // the owner's artifact stays the owner's
      reply(false, 'bound', cont.stateSeq);
      return;
    }
    if (itemId.toLowerCase() === GOLD) hintGold(player, 'loot'); // OT3-189
    // ECONOMY FIX 6: a put into a SHARED row (merchant stock everyone buys from) of an item the
    // server's copy of the pack does not hold, or of an id nothing defines, is a mint into the
    // shared economy. A private chest only counts it -- except during a trade's apply, where a
    // put of a traded-away item is exactly the trade dupe (fix 2).
    if (op === 'put' && !player.system && pre) {
      const unknown = this.isKnownItem !== undefined && !this.isKnownItem(itemId);
      const unowned = pre.held !== undefined && pre.held < n;
      if (unknown || unowned) {
        const tradeHeld = (player.tradeHoldUntil !== undefined && Date.now() < player.tradeHoldUntil) || (this.handedOverUnheard?.(player, itemId) ?? 0) > 0; // (finding 2514)
        const refuse = this.refuseUnownedPuts && (sharedRow || tradeHeld || packOf !== undefined); // a friend can take it out
        metrics.unownedPuts.inc({ row: sharedRow ? 'shared' : 'private', result: refuse ? 'refused' : 'counted' });
        this.moderationNote?.(player.accountKey, 'unowned_put');
        log('warn', 'world.unowned_put', { player: player.name, account: player.accountKey, cellKey, key: ref.key, itemId, n, held: pre.held ?? null, unknown, shared: sharedRow, tradeHeld, refused: refuse });
        if (refuse) {
          reply(false, 'unowned', cont.stateSeq);
          return;
        }
      }
    }
    // OT3-1063 finding 099: a view is stamped and judged on its owner's personal clock.
    const worldHView = absGameHours(this.cells.worldM7().time);
    const nowHView = worldHView + (player.system ? 0 : (this.personalOffsetHours?.(player) ?? 0));
    if (!player.system && expireOrganicViews(cont, worldHView, player.charId ? { charId: player.charId, nowH: nowHView } : undefined)) this.cells.markDirty(cellKey);
    if (doc.actorDeaths?.[ref.key] !== undefined && this.openBody(player, doc, cellKey, ref.key, cont)) this.cells.markDirty(cellKey); // findings 294, 1721, 1722
    if (this.chestWithoutTaken(player, cont, cellKey, ref.key)) this.cells.markDirty(cellKey); // finding 1722
    const view = packOf ? cont : containerView(cont, player.charId, player.system === true, true, nowHView);
    const shared = view === cont && !packOf;
    const item = view.items.find((i) => i.id === itemId);
    let fromBase = n; // OT3-272: of a take, what the row gives (the rest is the taker's quest gift)
    let stay = 0; // finding 1960: ...and what of that stands on the shelf again
    let moved: ItemStateDoc[] = []; // OT3-969: the row's stacks a take hands the taker's record
    const landed: ItemStateDoc[] = []; // OT3-975: the stacks a put added to the row (for the relayed delta)
    if (op === 'take') {
      const plan = delta ? planTake(item?.n ?? 0, deltaCount(delta, itemId), n, owner)
        : item && item.n >= n ? { ok: true as const, fromDelta: 0, fromBase: n } : { ok: false as const };
      if (!plan.ok) {
        // The client took optimistically and its 0.25 s acquisition diff has already credited
        // pendingAcquired; the undo it does on this refusal never debits it (#235), so a
        // disconnect before the next snapshot folded the credit into the doc -- a dup with
        // the race winner. (Taken back by takeRefused, with every refusal.)
        reply(false, 'gone', view.stateSeq); // losing racer / stale client view
        return;
      }
      // OT3-386: A SHARED ROW KEEPS ITS QUEST ITEM, SO THE LEDGER BOUNDS IT. Every character
      // gets its own copy (DECISIONS-V2 OT3-410), once: a live NPC's row (pickpocket) or a
      // merchant's never loses it, and without this the same character lifted the same quest
      // item off the same NPC again and again (re-entering the cell restores it on their screen).
      // A pickpocket repeat is a free copy and is refused; any other repeat from a shared row (a
      // merchant: buy, sell back, buy again is honest) is only counted. A quest gift the
      // character's own world added (fromDelta) is theirs to take.
      if (shared && plan.fromDelta === 0 && this.keptItems.has(itemId.toLowerCase()) && !player.system && player.charId
          && this.questItemTakenBefore?.(player, cellKey, ref.key, itemId.toLowerCase())) {
        const pick = body.get('pick') === true;
        metrics.pickpocketChecks.inc({ result: pick ? 'quest_repeat_refused' : 'quest_repeat_observed' });
        log('warn', 'world.quest_item_repeat', { by: player.name, charId: player.charId, cellKey, key: ref.key, itemId, pick, refused: pick });
        if (pick) {
          reply(false, 'taken', view.stateSeq);
          return;
        }
      }
      if (!player.system) player.questTriggerAt = Date.now(); // OnPCAdd (quests.ts guestWriteUnbacked)
      itemSources.credit(player, 'container', itemId, n, cellKey); // OT3-278: every ok take below
      fromBase = plan.fromBase;
      if (plan.fromDelta > 0) {
        // Recovered once: the fact goes down by what was taken from it, the row is not touched.
        this.writeFact?.(player.charId, home, ref.key, consumeDelta(delta!, itemId, plan.fromDelta, ownFact));
        if (fromBase === 0) {
          if (player.charId) this.binding?.noteLoot(player.charId, itemId, this.lootParty?.(player) ?? []);
          reply(true, undefined, view.stateSeq);
          player.peer.sendEvent('ContainerUpdate', { ...objRefToJs(ref), delta: { itemId, dn: -n }, stateSeq: view.stateSeq });
          log('info', 'world.quest_gift_recovered', { by: player.name, cellKey, key: ref.key, itemId, n });
          return;
        }
      }
      // Phase 4: quest-critical items NEVER deplete. Morrowind puts exactly one Dwemer
      // Puzzle Box in Arkngthand; with per-character journals the second player still
      // needs to find one, and TES3MP's answer (it is simply gone) is the single most
      // reported co-op quest break. The taker gets their copy, the container keeps its
      // own, and no ContainerUpdate is relayed — nothing changed for anyone else.
      // OT3-278: only a SHARED row (a merchant, the peer) keeps it. A character's own copy
      // (OT3-82 per-character loot) loses it like any item: the shared row and everyone else's
      // copies are untouched anyway, and keeping it there let the same character take it again
      // and again (a sellable dupe).
      // (OT3-278 worldevents: every quest-item take is noted, kept or depleted, for the quest
      // corpse-loot rule's "already looted it".)
      const questItem = this.keptItems.has(itemId.toLowerCase());
      if ((questItem || this.isArtifact?.(itemId) === true) && !player.system) this.onQuestItemTaken?.(player, cellKey, ref.key, itemId.toLowerCase());
      // Finding 3853: what somebody sold him beside his own goes with whoever buys it, or one ring sold is a ring for everybody, for ever.
      const sold = shared && questItem && cont.gold !== undefined && Array.isArray(cont.origin) ? soldBeside(cont, itemId) : 0;
      if (shared && questItem && sold < fromBase) {
        reply(true, undefined, view.stateSeq);
        log('debug', 'world.quest_item_kept', { itemId, by: player.name, cellKey });
        return;
      }
      // Loot is first-come and gold goes to the looter: the group rules (rolls, splits)
      // went with the party concept.
      // OT3-969: the states of what leaves go with it (to the taker's record, below).
      // OT3-972: the stacks the take names, when it names them: the row's nearest (a soul exactly).
      const named = player.system ? undefined : parseNamedStacks(body.get('stacks'), n);
      const took = takeNamed(item!, fromBase, named, this.itemMax?.(itemId));
      moved = took.moved;
      if (named) metrics.containerNamedStacks.inc({ op: 'take', result: took.matched > 0 ? 'matched' : 'unmatched' });
      // Finding 1960: of what a trader always has, a purchase takes none off the shelf; what players sold him beside it goes first.
      if (this.restockingStays && cont.gold !== undefined && !player.system && body.get('pick') !== true) {
        const have = countOf(view.items, itemId), own = Math.min(have, shelfFloor(cont, itemId));
        stay = player.charId ? this.boughtStay(player.charId, this.purchaseOf(player.charId, ref.key), itemId.toLowerCase(), fromBase, Math.max(0, own - (have - fromBase))) : 0;
      }
      item!.n -= fromBase - stay;
      if (item!.n === 0) view.items.splice(view.items.indexOf(item!), 1);
      // OT3-640: a merchant's fixed stock just went short: its return timer starts at the sale.
      if (shared) noteSoldTaken(cont, itemId); // finding 917
      if (shared && this.fixedStockHours > 0) noteStockShort(cont, itemId, worldHView, this.neverRestocks); // finding 1489: the shelf is everybody's, its clock the world's
      // OT3-367: taking back what this character stored in its own copy is not loot: no new
      // trade window for a bound item (only an id the container's own roll has opens one).
      if (player.charId && !player.system && (shared || cont.items.some((i) => i.id === itemId))) {
        this.binding?.noteLoot(player.charId, itemId, this.lootParty?.(player) ?? []);
      }
    } else {
      // put: always accepted except hard caps (conservation guard, not gameplay).
      if (item && item.n + n > (itemId === GOLD ? MAX_GOLD : MAX_COUNT)) {
        reply(false, 'full', view.stateSeq);
        return;
      }
      if (!item && view.items.length >= MAX_CONTAINER_ENTRIES) {
        log('info', 'world.container_full', { cellKey, key: ref.key, by: player.name, itemId, cap: MAX_CONTAINER_ENTRIES, merchant: cont.gold !== undefined });
        reply(false, 'full', view.stateSeq);
        return;
      }
      if (item) item.n += n;
      else view.items.push({ id: itemId, n });
      if (!player.system && (forkCorpse || doc.farBodies?.[ref.key]?.[player.charId])) this.noteLaid(cont, player.charId, [itemId]); // finding 2362
      if (!player.system && !shared && this.isArtifact?.(itemId) === true && !this.keptItems.has(itemId.toLowerCase())) this.onArtifactReturned?.(player.charId, cellKey, ref.key, itemId);
      if (!player.system && cont.gold !== undefined) this.noteSold(player, ref.key, itemId, n); // OT3-585: a sale the server saw
      // OT3-969: the stacks the putter's record gave up at the request (prePut's debit) land here;
      // what is debited only now (no request-time debit) lands in the row from valueMoved, below.
      if (!player.system && pre?.debited && pre.states) {
        addStates(item ?? view.items[view.items.length - 1]!, pre.states);
        landed.push(...pre.states);
        metrics.containerItemStates.inc({ op: 'put' }, pre.states.length);
      }
    }
    view.stateSeq++;
    if (packOf && !player.system) this.packMarks(player, cont as FollowerPack, op, itemId, n);
    // OT3-3142: of all the copies in this room, this op changed the one it was made on (none, on a row that is everybody's).
    const changed = shared || !player.charId ? NO_COPIES : [[forkCorpse ? 'f' : 'c', ref.key, player.charId] as const];
    // Finding 2558: a friend's thing on a companion's body lies there for the companion's owner too: gone for both.
    const twice = packOf && !player.system ? this.followerPacks!.handled(packOf.owner, ref.key, player.charId, op, itemId, n) : [];
    if (packOf) this.followerPacks!.touch(packOf.owner); else this.cells.markDirty(cellKey, changed);
    // OT3-278: journal the move. Integration: a put prePut already took off the server's pack
    // copy (economy fix 2, at request time) is not debited a second time here; a parked op
    // replayed after its seed carries no `pre` (its request-time debit was given back) and is.
    const preDebit = op === 'put' && pre?.debited ? Math.min(n, pre.n ?? 0) : 0;
    if (!player.system) {
      if (player.lastBarter) player.lastBarter.goods = true;
      if (op === 'take') this.broughtByTake(player, itemId, n);
      const late = op === 'put' && !pre?.debited ? parseNamedStacks(body.get('stacks'), n) : undefined; // OT3-972
      // Finding 2510: what is debited only now lands in the row before both are written: a server killed right after had the gem without its soul.
      const lay = (left: readonly ItemStateDoc[]): void => {
        const at = view.items.find((i) => i.id === itemId);
        if (at) { addStates(at, left); landed.push(...left); }
        metrics.containerItemStates.inc({ op: 'put' }, left.length);
      };
      this.valueMoved?.(player, cellKey, { id: itemId, n: op === 'take' ? fromBase : -(n - preDebit), ...(op === 'put' ? { lay } : {}),
        ...(op === 'take' && moved.length ? { states: moved } : {}), ...(late ? { named: late } : {}), ...(packOf ? { also: [packOf.owner, ...twice.map((o) => o.charId)] } : {}) }); // OT3-278; OT3-969: the states move too
      if (op === 'take' && moved.length) metrics.containerItemStates.inc({ op: 'take' }, moved.length);
    }
    // Result to the requester first (FIFO: it resolves opId before its own Update),
    // then one Update INCLUDING the requester — a single apply path. A per-character copy
    // changed for nobody else, so only the requester hears it.
    reply(true, undefined, view.stateSeq);
    // OT3-975: the delta names the stateful stacks that moved (`st`, the server's own: what landed
    // in the row on a put, what left it on a take), so another viewer of a shared row writes a
    // filled gem sold in as filled and removes the stack that was bought, not a fresh one. It
    // carried the count only: those viewers showed the gem empty until their next ContainerState.
    const st = deltaStates(op === 'take' ? moved : landed, op === 'take' ? fromBase : n);
    const update = {
      ...objRefToJs(ref),
      delta: { itemId, dn: op === 'take' ? -n : n, ...(st.length ? { st } : {}) },
      stateSeq: view.stateSeq,
    };
    // Finding 1960: what stands on the shelf again. The buyer's page has taken it off its own; the others' never lost it, unless a stack with a state went.
    const again = stay > 0 ? { ...objRefToJs(ref), delta: { itemId, dn: stay }, stateSeq: view.stateSeq } : undefined;
    const others = !again ? undefined : st.length ? [{ ...update, delta: { itemId, dn: -fromBase, st } }, again]
      : fromBase > stay ? [{ ...update, delta: { itemId, dn: stay - fromBase } }] : [];
    if (shared && others) {
      for (const u of others) this.relayCellExcept(cellKey, player.id, 'ContainerUpdate', u);
      player.peer.sendEvent('ContainerUpdate', update);
    } else if (shared && fromBase !== n) {
      // OT3-272: the others saw the row lose only its part; the taker's update names the whole take.
      this.relayCellExcept(cellKey, player.id, 'ContainerUpdate', { ...update, delta: { itemId, dn: -fromBase, ...(st.length ? { st } : {}) } });
      player.peer.sendEvent('ContainerUpdate', update);
    } else if (shared) this.relayCell(cellKey, 'ContainerUpdate', update);
    else player.peer.sendEvent('ContainerUpdate', update);
    if (again) player.peer.sendEvent('ContainerUpdate', again);
    if (packOf) for (const u of others ?? [update]) this.relayFollowerPack(player, packOf, ref.key, u);
    for (const o of twice) for (const id of this.followerPacks!.sharers(o.charId, ref.key)) this.roster.get(id)?.peer.sendEvent('ContainerUpdate', { ...objRefToJs(ref), delta: { itemId, dn: -o.n }, stateSeq: o.stateSeq });
    if (op === 'put' && this.restockingStays && cont.gold !== undefined && !player.system) this.boughtWithPut(player, cellKey, ref, itemId, n, Math.min(n, landed.reduce((k, l) => k + (l.soul ? l.n ?? 1 : 0), 0)), doc);
    return true;
  }

  // ------------------------------------------------------------- cell state

  // Sent on every PlayerCellChange and ResyncRequest — ALWAYS, even for an untouched
  // cell (empty maps): the client gets one deterministic "cell delta applied" point.
  /** Finding 498 (OT3-1882): the containers a client-class script counts from another cell
   *  (content-table.ts containerReadList). Unset = none. */
  farContainerRefs?: () => readonly { cellKey: string; refKey: string }[];
  /** ...and the character's OWN copy of each (`laid`: of one without a row, what their quests changed), at join and before their scripts start: a chest's
   *  contents reach an engine with its cell's state only, so boneScript, with its locals restored,
   *  counted the content default from wherever the player stood and wrote EB_Bone 100. A container
   *  the character has no copy of is what the content (or that cell's state) says: not sent. */
  sendFarContainers(player: Player): void {
    if (player.system === true || !player.charId) return;
    const c: JsLike[] = [], laidOnly: JsLike[] = [];
    for (const { cellKey, refKey } of this.farContainerRefs?.() ?? []) {
      // Finding 2282: with what their quests' scripts laid in or took out, as the cell state has it.
      const row = this.cells.peekContainer(cellKey, refKey), laid = itemsOf(this.factAt(player, cellKey, refKey).fact);
      if (!row && laid) laidOnly.push({ cellKey, ref: refKey, items: { ...laid } }); // nobody opened it yet: that alone, for the page to lay over the content's own
      if (!row || (!row.views?.[player.charId] && !laid)) continue;
      const items = containerView(row, player.charId, false, false).items;
      c.push({ cellKey, ref: refKey, items: wireItems(laid ? withInvDelta(items, laid) : items) } as unknown as JsLike);
    }
    if (c.length + laidOnly.length > 0) player.peer.sendEvent('FarContainers', { c, ...(laidOnly.length > 0 ? { laid: laidOnly } : {}) });
  }

  /** THE KILL TALLY, AT JOIN. bumpKill persisted it and nothing ever sent it back: on a
   *  fresh engine GetDeadCount read 0, so "kill X and report back" could not be completed
   *  once the session that made the kill ended. */
  sendKillCounts(player: Player): void {
    const tally = player.system || !this.charKills ? this.cells.allKills() : this.charKills.all(player.charId);
    for (const [refId, count] of tally) player.peer.sendEvent('WorldKillCount', { refId, count });
  }

  // THE CELLS A PLAYER CAN SEE, not only the one they stand in. An exterior loads its 3x3,
  // and an item dropped near a border lands in -- and is recorded under -- the neighbour.
  // Sent only for the entered cell, a player arriving in the middle cell never saw it until
  // they crossed the line; the friend who dropped it for them pointed at nothing.
  sendCellStateAround(player: Player, cellKey: string): void {
    player.cellStateBurstAt = Date.now(); // connection.ts: the entry burst is not a stalled reader
    // OT3-641: an entry is traffic (before the sends below read it: the entrant counts).
    if (!player.system && player.charId) {
      this.traffic.note(cellKey, player.charId, absGameHours(this.cells.worldM7().time));
      this.killerMoved(player.charId, cellKey);
      this.aiWaits.left(player.charId, (seen) => cellsVisible(cellKey, seen)); // finding 1475
    }
    // The entered cell first: it is the one the client waits on. Each cell now has its own lane
    // (OT3-98), so the burst is chained explicitly to keep its order on the wire.
    const drawn = player.system === true ? undefined : this.bringDrawnHome(player, cellKey).catch((e: unknown) => log('warn', 'world.drawn_off_failed', { cellKey, err: String(e) })); // finding 1472
    let prev = this.sendCellState(player, cellKey, drawn);
    const at = parseExterior(cellKey);
    if (!at) return;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx !== 0 || dy !== 0) prev = this.sendCellState(player, `${at.x + dx},${at.y + dy}`, prev);
      }
    }
  }

  /** Resolves once the frame is sent. `after` holds this send back until an earlier one of the
   *  same burst has gone out (it lives on another cell's lane, so the lane cannot order it). */
  sendCellState(player: Player, cellKey: string, after?: Promise<void>): Promise<void> {
    // OT3-452: read-only on its lane. A send writes nothing a rollback must undo (an expired death
    // it forgets is marked dirty and stays forgotten), so it skips the per-op doc snapshot.
    if (player.system === true) this.stateOwed.add(`${player.id}|${cellKey}`); // finding 2157: giveOrder
    return new Promise<void>((resolve) => void this.queue.run(cellKey, async () => {
      try { await this.sendCellStateNow(player, cellKey, after); } finally { resolve(); }
    }, { readOnly: true }));
  }

  private async sendCellStateNow(player: Player, cellKey: string, after?: Promise<void>): Promise<void> {
    {
      if (after) await after;
      this.stateOwed.delete(`${player.id}|${cellKey}`); // before the doc is read: a change from here on asks again
      const doc = this.cells.getCached(cellKey) ?? (await this.cells.get(cellKey)) ?? emptyCellDoc();
      this.dropStaleToggles(doc, cellKey);
      this.returnKept(player, doc, cellKey);
      const deaths = this.liveDeaths(doc, cellKey); // before placed is read: an expired corpse takes its spawn entry with it
      // The body carries: placed/deleted/moved/locks/doors/containers; Phase 4 disabled and
      // (backlog 218) enabled refKeys -- an absent key means whatever the content files say;
      // WHO IS DEAD HERE (ActorDeath was relayed once and stored, and nothing read the store
      // back: a friend entering after the kill found the smuggler chief standing again -- AI
      // off, unlootable, unkillable); and M6 per-object script locals (stored on every
      // MemberVarUpdate and never read back, so a joiner's copy started from the defaults).
      // Not to a character still in creation (prod 2026-10-26): a stored dock-guard `state`
      // of -1 skipped the race menu for every new character after the first (quests.ts memberVar).
      const viewer = this.viewerOf(player, cellKey);
      // OT3-278: private spawns standing from before a server restart are swept like new ones.
      for (const [k, pl] of Object.entries(doc.placed)) {
        if (pl.owner && !this.privateSpawns.has(k)) this.privateSpawns.set(k, { cellKey, charId: pl.owner.charId, ownerId: 0, at: pl.owner.at, recordId: pl.recordId.toLowerCase(),
          ...(pl.owner.by !== undefined ? { by: pl.owner.by } : {}), ...(pl.owner.tag !== undefined ? { tag: pl.owner.tag } : {}), ...(pl.owner.also ? { also: [...pl.owner.also] } : {}), ...(pl.owner.pet ? { pet: true } : {}), ...(pl.owner.owed ? { owed: true } : {}), ...(pl.owner.uncounted ? { uncounted: true } : {}), ...(pl.owner.reading ? { reading: pl.owner.reading } : {}) });
      }
      const withMv = player.inChargen !== true;
      const ownMv = player.system ? undefined : this.charMemberVars?.(player.charId, cellKey);
      if (viewer !== undefined && !player.system) for (const c of new Set([viewer, player.charId])) this.keepWays?.(c, cellKey);
      const facts = this.factsFor(player, cellKey);
      const arrivals = viewer === undefined ? undefined : this.viewerArrivals?.(viewer, cellKey);
      // OT3-452: a viewer with nothing of their own in this cell gets the cell's shared base, built
      // and encoded once for everyone (most cells of a nine-cell entry, for most players).
      const rows = this.rowsCharOf(player, cellKey); // OT3-1619: their own taken/unlocked/disarmed/copies
      const opened = this.ownOpened(player, doc, cellKey);
      const room = this.roomFor(player, cellKey, doc); // finding 2363
      let body = !player.system && room === doc && this.shareCellBase && opened.length === 0 && viewerFree(doc, rows, withMv ? ownMv : undefined, facts, arrivals)
        ? this.sharedCellBase(cellKey, doc, deaths, withMv)
        : cellStateBody(cellKey, room, deaths, withMv, rows, ownMv, facts, arrivals, player.system ? undefined : this.corpseFor(player, doc, cellKey), opened, this.staleSharedLocal, this.sharedWaits);
      if (ownMv && withMv && this.filedByPage) body = this.withoutOwnFiled(player, body, ownMv); // OT3-3047 (s2066)
      if (player.system) this.withPeerView(cellKey, body); // OT3-206 phases, OT3-268 variants
      else {
        const hold = this.holdsFor(player, cellKey, doc); // finding 812 (a copy: the base is everybody's)
        if (hold) body = { ...body, hold };
        body = this.withOwnHides(player, cellKey, body); // findings 887, 1410
        body = this.withShownLocks(player, cellKey, body); // finding 1185
      }
      player.peer.sendEvent('WorldCellState', player.system ? body
        : withoutPrivateSpawns(this.withFallenCopies(player, cellKey, this.notHereButThere(player, cellKey, layBodies(this.followerPacks?.inCellState(player, cellKey, body) ?? body, this.farBodiesOf(player, doc, cellKey)))), doc, viewer, this.avatarPhaseKey(player, cellKey), (n) => this.spawnShown(player, cellKey, netRefKey(n))));
      this.tidyHome(player, cellKey, doc, true); // finding 2363
      if (player.system) this.notePeerPhases(player, cellKey, body); // OT3-267
      else {
        this.noteViewFrame(player, cellKey); // OT3-993: a fact its own script reports now is echoed
        this.notePetsShown(player, cellKey, doc);
        this.scriptFx.replay(player, cellKey); // OT3-307: the gate as it stands on the peer
        this.payCalm(player, cellKey); // OT3-679
        this.payForkRestore(player, cellKey); // OT3-1453
        this.sayArrived(player, cellKey); // finding 703
        for (const [k, s] of this.privateSpawns) if (s.cellKey === cellKey && this.spawnShown(player, cellKey, k) === true) this.tellSentGreeting(player, cellKey, k); // finding 2120
        this.cellStateSent?.(player, cellKey); // OT3-715: the fought actors' forced greetings
      }
    }
  }

  // OT3-452: THE SHARED BASE OF A CELL'S STATE. A cell entry sends nine cell docs, each built and
  // LSER-encoded for its one recipient, though for most of them the recipient has nothing of
  // their own there (viewerFree) and gets exactly cellStateBody without a viewer. That body is
  // kept per cell, pinned (proto/fanout.ts: its encoding is kept with it) and handed to every
  // such viewer until the doc changes: the doc object, its generation (cellstore.ts: every
  // markDirty and every op on the cell's lane), the live deaths and the memberVars flag all
  // match, or it is rebuilt. withoutPrivateSpawns still runs per viewer on top (a copy when it
  // hides anything). Every cellBaseVerifyEvery-th reuse is rebuilt and compared byte for byte; a
  // mismatch is logged (world.cell_base_stale), the fresh body is sent and replaces the entry.
  shareCellBase = true;
  cellBaseVerifyEvery = 32;
  readonly cellBaseStats = { built: 0, reused: 0, stale: 0 };
  private readonly cellBase = new Map<string, { doc: CellDoc; gen: number; deaths: string; mv: boolean; body: Record<string, JsLike> }>();

  private sharedCellBase(cellKey: string, doc: CellDoc, deaths: string[], withMv: boolean): Record<string, JsLike> {
    const gen = this.cells.generation(cellKey);
    const deathsKey = deaths.join('\n');
    const hit = this.cellBase.get(cellKey);
    if (hit && hit.doc === doc && hit.gen === gen && hit.mv === withMv && hit.deaths === deathsKey) {
      this.cellBaseStats.reused++;
      if (this.cellBaseVerifyEvery <= 0 || this.cellBaseStats.reused % this.cellBaseVerifyEvery !== 0) return hit.body;
      const fresh = cellStateBody(cellKey, doc, deaths, withMv, undefined, undefined, undefined, undefined, undefined, undefined, this.staleSharedLocal, this.sharedWaits);
      if (eventPayload('WorldCellState', fresh).equals(eventPayload('WorldCellState', hit.body))) return hit.body;
      this.cellBaseStats.stale++;
      log('warn', 'world.cell_base_stale', { cellKey });
      pinPayload(fresh);
      hit.body = fresh;
      return fresh;
    }
    const body = cellStateBody(cellKey, doc, deaths, withMv, undefined, undefined, undefined, undefined, undefined, undefined, this.staleSharedLocal, this.sharedWaits);
    pinPayload(body);
    this.cellBaseStats.built++;
    // Bounded, oldest first: a ring cell nobody stands in is never vacated, and an entry holds its
    // doc and body (tens of KB for a busy cell).
    this.cellBase.delete(cellKey);
    if (this.cellBase.size >= CELL_BASE_MAX) this.cellBase.delete(this.cellBase.keys().next().value!);
    this.cellBase.set(cellKey, { doc, gen, deaths: deathsKey, mv: withMv, body });
    return body;
  }

  // WHO IS STILL DEAD HERE. A death older than fCorpseRespawnDelay is forgotten, and with it
  // the placed entry of a peer-rolled levelled spawn (the corpse would otherwise be rebuilt
  // and re-killed on every entry, and each peer restart rolled one more live creature on
  // top of it). Content-file actors need no placed entry: a Respawn-flagged one is re-stood by
  // the engine's CellStore::respawn once the server stops saying it is dead; any other one only
  // by the holder's resurrect, which flushRevives asks for (OT3-634). Read at send time rather than
  // on a timer: cell entry is the only moment the answer is observable.
  private liveDeaths(doc: CellDoc, cellKey: string, resetsOnly = false): string[] {
    if (!doc.actorDeaths) return [];
    const nowH = absGameHours(this.cells.worldM7().time);
    const deaths = this.deathsOf(doc, nowH);
    let visitors: number | undefined;
    for (const [key, d] of Object.entries(deaths)) {
      // OT3-269: a death the OT3-164 stopgap recorded as a story death (`story: true`) is cleared
      // once: the actor stands again for everyone; its killer's world keeps it dead only through
      // a fact from now on (a fork's), so nobody's story waits on a shared body any more.
      const wanters = resetsOnly && d.story !== true ? this.wantersOf(cellKey, key, d) : []; // finding 1470
      const wanted = wanters.length > 0;
      if (resetsOnly && d.reset !== true && !wanted) continue; // finding 483: nobody is being sent the cell
      if (doc.placed[key]?.owner?.owed || doc.placed[key]?.owner?.reading) continue; // findings 890, 1555
      const legacyStory = d.story === true;
      // OT3-10: a content actor stays dead unless it respawns; OT3-270: or it is a unique actor's
      // shared death (`reset`), which the credited characters keep through their own fact.
      if (!legacyStory && !key.startsWith('n:') && d.respawns !== true && d.reset !== true && d.openWorld !== true) continue;
      let after = d.reset === true ? UNIQUE_RESET_HOURS : d.openWorld === true ? UNIQUE_OPEN_WORLD_HOURS : CORPSE_RESPAWN_HOURS;
      // OT3-641: a `paced` death is forgotten sooner the more characters use the cell. The traffic
      // is counted once per pass, and only when a row is old enough for the busiest delay.
      const rules = this.respawnRules;
      if (!legacyStory && d.paced === true && rules.busyHours < after && nowH - d.atH >= rules.busyHours) {
        after = respawnDelayHours(rules, (visitors ??= this.visitorsOf(cellKey, nowH)));
        // Finding 1721: a list's creature never comes back as itself: what was put on it lies there as long as in the original.
        if (key.startsWith('n:') && doc.containers[key]?.views && laidBy(doc.containers[key]!).length > 0) after = CORPSE_RESPAWN_HOURS;
      }
      if (!legacyStory && !wanted && nowH - d.atH < after) continue;
      // OT3-641: NOT ON TOP OF ITS KILLER. A due respawn waits while a character that fought it
      // is still in the cell, for at most killerHoldHours (nobody keeps a cell dead by standing
      // in it). A `reset` death is its witnesses' own fact already.
      if (!legacyStory && !wanted && d.reset !== true && nowH - d.atH < after + rules.killerHoldHours && this.killerHere(cellKey, key)) continue;
      if (!legacyStory && !wanted && d.reset !== true && this.somebodyBeside(cellKey, key, nowH)) continue; // finding 1145
      if (!legacyStory && this.bodyUnread(doc, cellKey, key, d)) continue; // finding 1720
      if (wanted) log('info', 'world.wanted_rises', { cellKey, key, refId: d.rec ?? null, afterH: Math.round((nowH - d.atH) * 100) / 100, killers: d.by?.length ?? 0, wanters: wanters.length });
      this.keepLaid(doc, cellKey, key, this.keepKillersBody(doc, cellKey, key, d, wanters)); // findings 1470, 1720, 1721
      delete deaths[key];
      this.dropKillers(`${cellKey}|${key}`);
      this.deathSpots.delete(`${cellKey}|${key}`);
      // OT3-815 (s716): and the record of who fought it (OT3-715 greetOwners, kept 6 h and replayed
      // on every entry): kept, it told B's client B was a bystander of A's old fight with the actor
      // that now stands again, and B's own forced greeting from it (Barilzar) was refused for good.
      this.onDeathForgotten?.(cellKey, key);
      metrics.actorRespawns.inc({ kind: deathKind(key, d), pace: after < CORPSE_RESPAWN_HOURS && d.reset !== true ? 'busy' : 'vanilla' });
      // OT3-634: the holder stands up a content actor the engine will not. OT3-641: a
      // Respawn-flagged one too when it is forgotten before 72 h: the engine's own respawn
      // (CellStore::respawn, on a cell load) waits the full fCorpseRespawnDelay. At 72 h it stays
      // the engine's, as before: a revive request left pending there read a fresh kill of the
      // actor the engine had already respawned as its old corpse (actor.test.ts).
      if (key.startsWith('c:') && (d.respawns !== true || wanted || after < CORPSE_RESPAWN_HOURS)) this.noteReviveDue(cellKey, key);
      // OT3-664: a levelled list's spawn: the holder re-rolls the list now (paced or at 72 h: a
      // cell the peer keeps loaded never reloads, so the engine's own re-roll never comes).
      if (d.lev === true && key.startsWith('n:')) this.noteDue(this.rerollDue, cellKey, key);
      const kept = d.kept === true ? doc.placed[key]?.netId : undefined;
      if (kept !== undefined) this.relayActorDelete(cellKey, kept); // finding 2620: no list takes this body away
      delete doc.placed[key];
      // OT3-278: and its loot row (the shared roll and every character's looted copy). Kept, it
      // was sent on the next entry and applied to the RESPAWNED actor: it stood up with what its
      // looter left (nothing, or a no-drop strip), and its next corpse was that row again.
      // Without it the peer's onCorpse seeds the next death afresh.
      this.keepSold(doc, key); // finding 2622
      delete doc.containers[key];
      delete doc.stuckArrows?.[key];
      this.forgetNet(doc, key);
      this.cells.markDirty(cellKey);
    }
    this.flushRevives(cellKey);
    return Object.keys(deaths);
  }

  /** OT3-1063 (finding 483), every sim-peer pass: A QUEST'S KILL TARGET THAT IS DUE AGAIN STANDS UP FOR WHOEVER
   *  WAITS THERE. A due death was judged only when a cell state went out (liveDeaths), so the next player on
   *  the same writ saw a corpse until somebody else came in. Story resets only (`reset`: their killers keep
   *  them dead by their own fact); every other corpse keeps the cell-entry rule, as vanilla's does. */
  private sweepDueResets(): void {
    this.passJournals = new Map();
    try { this.sweepDeadHere(); } finally { this.passJournals = undefined; }
  }
  /** Finding 2451: the journals looked at in this pass, in lower case (server.ts stillToKill, stillToHear): once for each player, not
   *  once for each dead person beside them. Set only while the pass runs; nothing in it writes a journal. */
  passJournals?: Map<string, Record<string, number>>;
  private sweepDeadHere(): void {
    const nowH = absGameHours(this.cells.worldM7().time);
    const cells = new Set(this.roster.inWorld().filter((p) => p.system !== true && !p.bot && p.cellKey).flatMap((p) => cellsAround(p.cellKey!)));
    for (const cellKey of cells) {
      const rows = this.cells.getCached(cellKey)?.actorDeaths;
      if (!rows || !Object.entries(rows).some(([key, d]) => (d.reset === true && nowH - d.atH >= UNIQUE_RESET_HOURS) || this.wantersOf(cellKey, key, d).length > 0)) continue;
      this.enqueue(async () => { const doc = this.cells.getCached(cellKey); if (doc) this.liveDeaths(doc, cellKey, true); }, cellKey);
    }
  }

  // OT3-1063 finding 1470: A STRANGER'S KILL OF THE ONE YOUR QUEST SENDS YOU TO. Whoever attacks on sight dies in the
  // shared world, and lay there for two game hours (four real minutes; a Respawn-flagged one for up to three days) for the
  // next player on the same writ, contract or main quest step. Now it stands up as soon as somebody is here whose own
  // quest still needs that death (stillToKill). It is the shared actor that rises, so there is never a second one, however
  // many come for it. For its killers nothing changes: their `dead` fact keeps it dead, and the body goes on as their own
  // (forkCorpses, as findings 069 and 780). Whoever else stands there keeps seeing the body too, and is not attacked by
  // somebody they saw die (lendDeath, as finding 1180). Finding 1605: the same for whoever's quest has them TALK to the dead
  // one now (Krish, Barilzar: they attack on sight and still have the next line). Judged on the 2 s pass only, never while a cell state is made.
  static WANTED_RISE_MS = 4_000; // long enough for everybody there to have seen it fall
  private readonly fellNow = new Map<string, number>(); // the last seconds' deaths; memory only
  private noteFellNow(cellKey: string, refKey: string): void {
    const now = Date.now();
    if (this.fellNow.size > 256) for (const [k, t] of this.fellNow) if (now - t > WorldState.WANTED_RISE_MS) this.fellNow.delete(k);
    this.fellNow.set(`${cellKey}|${refKey}`, now);
  }
  private wantersOf(cellKey: string, refKey: string, d: NonNullable<CellDoc['actorDeaths']>[string]): Player[] {
    const rec = typeof d === 'object' && refKey.startsWith('c:') ? d.rec ?? this.contentRefId?.(cellKey, refKey) : undefined;
    if (!rec || !this.stillToKill || Date.now() - (this.fellNow.get(`${cellKey}|${refKey}`) ?? 0) < WorldState.WANTED_RISE_MS) return [];
    return this.roster.humansInWorld().filter((p) => !!p.charId && !p.bot && actorStreamed(p) && cellsVisible(p.cellKey, cellKey) && !d.by?.includes(p.charId) && !this.waitsForHim(p, d)
      && (this.stillToKill!(p.charId, rec) || this.stillToHear?.(p.charId, rec) === true) && this.refPresentFor(p, cellKey, refKey));
  }
  /** Finding 2450: THEIR OWN FRIEND KILLED HIM BESIDE THEM, and the death is not theirs (finding 1180). Whoever follows them sees their
   *  world: he stood up before his killer too, attacked again, fell again with a full pack, every few seconds for as long as they stood
   *  there. For them he comes after the ordinary two hours; strangers' quests still get him at once.
   *  And a friend to whom the room has been lent since (finding 1802): he is what it was lent for. Once: who falls in their room (`host`)
   *  stays down as above. */
  private waitsForHim(p: Player, d: NonNullable<CellDoc['actorDeaths']>[string]): boolean {
    return d.mates?.includes(p.charId) === true && (d.host === p.charId || this.ownRoom?.(p) !== true) && absGameHours(this.cells.worldM7().time) - d.atH < UNIQUE_RESET_HOURS;
  }
  /** Finding 1720: nobody has looked at his killers' body yet, and nobody holds the cell who could say what is on it: he stays down
   *  until the sim peer has it (the next 2 s passes), but for seconds only: somebody may be waiting for him (finding 1470). */
  static UNREAD_WAIT_MS = 10_000;
  private readonly unreadSince = new Map<string, number>(); // memory only
  private bodyUnread(doc: CellDoc, cellKey: string, refKey: string, d: NonNullable<CellDoc['actorDeaths']>[string]): boolean {
    const k = `${cellKey}|${refKey}`, now = Date.now(), since = this.unreadSince.get(k) ?? now;
    if (!d.by?.length || !refKey.startsWith('c:') || doc.containers[refKey] || this.authority.holderOf(cellKey) !== undefined || now - since >= WorldState.UNREAD_WAIT_MS) {
      this.unreadSince.delete(k);
      return false;
    }
    if (this.unreadSince.size >= 1024) this.unreadSince.delete(this.unreadSince.keys().next().value!);
    this.unreadSince.set(k, since);
    return true;
  }
  /** Findings 1470, 1720: THE BODY OF A QUEST'S ENEMY STAYS ITS KILLERS'. He dies in the shared world and stands again for
   *  everybody else after four minutes (UNIQUE_RESET_HOURS), or at once for whoever's quest needs him (`wanters`). His things went
   *  with the shared row, and the killers' `dead` fact is for good: a friend still fighting, a death on the way, a reload, and the
   *  Daedric Crescent or an ash vampire's amulet was lost to them for ever. What each has left on him is laid down as a private
   *  fight's body is; the quest items of his record are paid by questloot.ts, as there. Returns whose body it now is. */
  private keepKillersBody(doc: CellDoc, cellKey: string, refKey: string, d: NonNullable<CellDoc['actorDeaths']>[string], wanters: Player[]): string[] {
    const others = wanters.length === 0 ? [] : this.roster.humansInWorld().filter((p) => !!p.charId && !p.bot && actorStreamed(p) && cellsVisible(p.cellKey, cellKey) && !wanters.includes(p)
      && !d.by?.includes(p.charId) && this.refPresentFor(p, cellKey, refKey));
    const lent = others.length ? this.lendDeath?.(cellKey, refKey, others, wanters, others.filter((p) => this.waitsForHim(p, d))) ?? [] : [];
    const chars = [...new Set([...(d.by ?? []), ...lent])].slice(0, MAX_HITTERS), shared = doc.containers[refKey];
    if (chars.length === 0 || shared?.gold !== undefined) return [];
    const spot = this.deathSpots.get(`${cellKey}|${refKey}`)?.at[0], fell = d.fell ?? (spot && { x: spot.x, y: spot.y, z: spot.z, rotZ: 0 });
    if (!shared) { // nobody has looked yet: the holder is asked before it stands
      this.seedCopyCorpse(cellKey, refKey, chars, d.rec, fell);
      for (const [c, items] of Object.entries(d.gifts ?? {})) for (const [item, n] of Object.entries(items)) if (n > 0) void this.deathGift(c, cellKey, refKey, item, n); // finding 1621
      return chars;
    }
    for (const c of chars) this.laterBody(shared, c, cellKey, refKey); // finding 2212: they never looked, and it is kept for them now
    this.applyStuck(doc, cellKey, refKey, shared); // finding 294
    this.applyGifts(d, cellKey, refKey, shared); // finding 1621
    for (const c of chars) this.withoutTaken(shared, c, cellKey, refKey); // finding 1722
    const paid = new Set((d.rec !== undefined && this.questItemsCarriedBy?.(d.rec)) || []);
    const left = (items: ContainerItems): ContainerItems => items.filter((i) => !paid.has(i.id.toLowerCase())).map((i) => ({ ...i }));
    const row = { items: left(shared.items), stateSeq: shared.stateSeq + 1, origin: left(shared.origin ?? shared.items), chars, at: Date.now(),
      ...(fell ? { fell: { ...fell } } : {}) } as NonNullable<CellDoc['forkCorpses']>[string];
    // Finding 2390: his own quest things are paid once and so taken off, but not the one a killer has had already and laid back on him, nor what
    // lies there over his own.
    const his = (id: string): number => shared.items.reduce((n, i) => n + (i.id.toLowerCase() === id ? i.n : 0), 0);
    const theirs = (c: string, items: ContainerItems): ContainerItems => items.map((i) => {
      const id = i.id.toLowerCase();
      return !paid.has(id) || this.questItemTakenBefore?.({ charId: c }, cellKey, refKey, id) === true ? { ...i } : { ...i, n: i.n - his(id) };
    }).filter((i) => i.n > 0);
    for (const c of chars) { const v = shared.views?.[c]; if (v) (row.views ??= {})[c] = { ...v, items: theirs(c, v.items), stateSeq: v.stateSeq + 1 }; }
    for (const [c, items] of laidBy(shared, (ch, id) => this.artifactTaken?.(ch, cellKey, refKey, id) === true)) if (chars.includes(c)) this.noteLaid(row, c, items.map((i) => i.id)); // finding 2362
    this.putForkCorpse(doc, cellKey, refKey, row);
    this.cells.markDirty(cellKey);
    return chars;
  }
  /** Finding 1721: this character's death of him ends (a loan, finding 1470; a Respawn-flagged one, finding 985): he stands again for
   *  them, and what they had put on the body goes with him. */
  endBody(charId: string, cellKey: string, refKey: string): void {
    this.enqueue(async () => {
      const doc = await this.cells.get(cellKey), fc = doc.forkCorpses?.[refKey];
      if (!fc?.chars.includes(charId)) return;
      const view = fc.views?.[charId];
      if (view) this.keepLaid(doc, cellKey, refKey, [], { ...fc, views: { [charId]: view } });
      if (fc.views) delete fc.views[charId];
      this.clearBody([charId], cellKey, refKey);
    }, cellKey);
  }

  private noteReviveDue(cellKey: string, refKey: string): void {
    this.noteDue(this.reviveDue, cellKey, refKey);
  }

  private noteDue(map: Map<string, Map<string, number>>, cellKey: string, refKey: string): void {
    let due = map.get(cellKey);
    if (!due) {
      if (map.size >= WorldState.REVIVE_DUE_MAX) map.delete(map.keys().next().value!);
      map.set(cellKey, (due = new Map()));
    }
    due.set(refKey, Date.now());
  }

  /** OT3-664: the holder re-rolls each forgotten levelled spawn's list (MP_ActorReroll). Re-sent
   *  on every state send and grant of the cell until it answers ActorRerolled: a cell the peer has
   *  not loaded yet resolves no corpse, and it answers nothing for one. */
  private flushRerolls(cellKey: string): void {
    const due = this.rerollDue.get(cellKey);
    if (!due || due.size === 0) return;
    const holderId = this.authority.holderOf(cellKey);
    const holder = holderId === undefined ? undefined : this.roster.get(holderId);
    if (!holder) return;
    const epoch = this.authority.currentEpoch(cellKey) ?? 0;
    const now = Date.now();
    for (const [refKey, at] of due) {
      if (now - at > WorldState.REVIVE_DUE_MS) { due.delete(refKey); continue; }
      const ref = parseRefKey(refKey);
      if (ref) holder.peer.sendEvent('ActorReroll', { ...objRefToJs(ref), cellKey, epoch });
    }
    if (due.size === 0) this.rerollDue.delete(cellKey);
    else log('info', 'world.levelled_reroll_asked', { cellKey, n: due.size, holder: holderId });
  }

  private rerollDone(cellKey: string, refKey: string): void {
    const due = this.rerollDue.get(cellKey);
    if (!due) return;
    due.delete(refKey);
    if (due.size === 0) this.rerollDue.delete(cellKey);
  }

  /** OT3-634: the holder stands up what the server forgot (actors.lua MP_ActorRevive: the engine's
   *  resurrect). Its revive edge answers with ActorRevive, which relays to the viewers and clears
   *  the entry. Re-sent on every state send and grant of the cell until then: a cell the peer has
   *  not loaded yet resolves no actor, and a resurrect of a living actor is a no-op. */
  private flushRevives(cellKey: string): void {
    this.flushRerolls(cellKey); // OT3-664: the same moments (a state send, a grant, liveDeaths)
    const due = this.reviveDue.get(cellKey);
    if (!due || due.size === 0) return;
    const holderId = this.authority.holderOf(cellKey);
    const holder = holderId === undefined ? undefined : this.roster.get(holderId);
    if (!holder) return;
    const epoch = this.authority.currentEpoch(cellKey) ?? 0;
    const now = Date.now();
    for (const [refKey, at] of due) {
      if (now - at > WorldState.REVIVE_DUE_MS) { due.delete(refKey); continue; }
      const ref = parseRefKey(refKey);
      if (ref) holder.peer.sendEvent('ActorRevive', { ...objRefToJs(ref), cellKey, epoch });
    }
    if (due.size === 0) this.reviveDue.delete(cellKey);
    else log('info', 'world.revive_forgotten', { cellKey, n: due.size, holder: holderId });
  }

  private reviveDone(cellKey: string, refKey: string): void {
    const due = this.reviveDue.get(cellKey);
    if (!due) return;
    due.delete(refKey);
    if (due.size === 0) this.reviveDue.delete(cellKey);
  }

  // Docs written before the timestamp hold a bare deathNo. Upgraded in place on first touch,
  // dated NOW: a corpse of unknown age starts its 72 h from here rather than vanishing at once.
  private deathsOf(doc: CellDoc, nowH: number): NonNullable<CellDoc['actorDeaths']> {
    const deaths = (doc.actorDeaths ??= {});
    for (const [key, d] of Object.entries(deaths as Record<string, number | { deathNo: number; atH: number }>)) {
      if (typeof d === 'number') deaths[key] = { deathNo: d, atH: nowH };
    }
    return deaths;
  }

  // Phase 3.7: authoritative full-cell resync applied IN PLACE by connected clients.
  //
  // This is the primitive TES3MP never had. Its protocol is delta-only, so a reset could
  // not be rescinded on a client that had already applied the old deltas — the community's
  // workaround is to KICK everyone in the cell (and issue #698 is that going wrong). We
  // own both ends of the wire, so a reset can instead say "here is the truth, discard what
  // you have for this cell": containers restocked, disabled objects re-enabled, spawned
  // objects gone. Sent to everyone who can see the cell, including the resetter.
  // A tombstone past the cap is dropped, not the deletion: the object is still removed from
  // this session's view, it just will not survive a reload. That is a degraded cell with a log
  // line, against the alternative of a cell nobody can enter (take() refuses instead).
  // Net refs (n:) never take a tombstone: doc.placed is their truth, and summons and levelled
  // spawns were filling the cap with keys nothing would ever look up (backlog 318).
  private tombstone(doc: CellDoc, key: string, cellKey: string, by: string): boolean {
    if (key.startsWith('n:')) return true;
    if (doc.deleted.length >= MAX_DELETED_PER_CELL) {
      log('warn', 'world.tombstones_full', { cellKey, by, cap: MAX_DELETED_PER_CELL });
      return false;
    }
    doc.deleted.push(key);
    return true;
  }

  sendCellSnapshot(cellKey: string, doc: CellDoc): void {
    const deaths = this.liveDeaths(doc, cellKey); // before placed is read, as in sendCellState
    // locks: a reset re-locks what the doc says (nothing, after a reset) -- it used to leave
    // stale locks standing. Built once; every viewer gets the same frame.
    const body = cellStateBody(cellKey, this.ownedHome?.(cellKey) ? crowdedRoom(doc) : doc, deaths, false);
    // OT3-266: one frame per VIEW, not per player: recipients are grouped by the phase key of
    // the facts they see the cell with (a guest by the host's). No facts = today's base frame.
    // The peer gets the base with its active phases side by side, as in sendCellState.
    const groups = new Map<string, Record<string, JsLike>>([['', body]]);
    const frameFor = (p: Player): Record<string, JsLike> => {
      if (p.system) {
        const overlays = this.phaseOverlays?.(cellKey);
        if (!overlays && !this.variants.hasAny(cellKey) && !this.movableAway?.(cellKey)?.length) return body; // finding 2761: nor may a reset put the wall back
        let b = groups.get('\0peer');
        if (!b) { b = cellStateBody(cellKey, this.roomFor(p, cellKey, doc), deaths, false); this.withPeerView(cellKey, b, overlays); groups.set('\0peer', b); }
        return b;
      }
      const facts = this.factsFor(p, cellKey);
      // OT3-709: a viewer with rows of their own in the doc (a ref they took, a lock they opened,
      // their container copy) gets their own frame, as on entry (sendCellState): the shared one
      // offered a taken unique floor item back to its taker until the next cell load.
      const rows = this.rowsCharOf(p, cellKey); // OT3-1619
      const hold = this.holdsFor(p, cellKey, doc); // finding 812
      const opened = this.ownOpened(p, doc, cellKey);
      const room = this.roomFor(p, cellKey, doc); // finding 2363
      if (hold || opened.length > 0 || room !== doc || !viewerFree(doc, rows, undefined, undefined, undefined) || this.followerPacks?.fallen(p, cellKey).length) {
        const mine = cellStateBody(cellKey, room, deaths, false, rows, undefined, facts, undefined, this.corpseFor(p, doc, cellKey), opened);
        if (hold) mine['hold'] = hold;
        return mine;
      }
      const key = phaseKeyOf(facts) ?? '';
      let b = groups.get(key);
      if (!b) { b = cellStateBody(cellKey, doc, deaths, false, undefined, undefined, facts, undefined, this.corpseIn(cellKey)); groups.set(key, b); }
      return b;
    };
    // hears, not cellsVisible: the far holder keeps stale litter otherwise (346)
    this.roster.interest.hearers(cellKey, (peer) => this.hears(peer, cellKey), (p) => {
      const f = p.system ? frameFor(p) : withoutPrivateSpawns(this.withFallenCopies(p, cellKey, this.withBodies(p, doc, cellKey, this.withShownLocks(p, cellKey, this.withOwnHides(p, cellKey, frameFor(p))))), doc, this.viewerOf(p, cellKey), this.avatarPhaseKey(p, cellKey), (n) => this.spawnShown(p, cellKey, netRefKey(n))); // OT3-278
      p.peer.sendEvent('CellSnapshotReplace', f);
      if (p.system) this.notePeerPhases(p, cellKey, f); // OT3-267
      else this.noteViewFrame(p, cellKey); // OT3-993
      this.tidyHome(p, cellKey, doc, true); // finding 2363
    });
    log('info', 'world.cell_snapshot_replace', { cellKey, containers: Object.keys(doc.containers).length });
  }

  // Cell-empty flush point: called when a cell may have lost its last occupant.
  onCellVacated(cellKey: string): void {
    if (this.roster.interest.occupied(cellKey)) return;
    this.actorBatchNo.delete(cellKey); // no occupants -> no holder -> no stride phase to keep
    this.actorUse.delete(cellKey);
    for (const k of [...this.actorBatchNo.keys()]) if (k.startsWith(`${cellKey}#`)) { this.actorBatchNo.delete(k); this.actorUse.delete(k); } // OT3-267 tag sets
    this.actorRefs.delete(cellKey);
    this.cellBase.delete(cellKey); // OT3-452: nobody here to send it to
    this.enqueue(async () => {
      await this.cells.flushKey(cellKey);
      // OT3-102: an empty, clean cell leaves memory; somebody who entered meanwhile keeps it.
      if (!this.roster.interest.occupied(cellKey)) this.cells.evictClean(cellKey);
    }, cellKey);
  }

  /** Runs `fn` in the world queue and resolves when it has applied (OT3-102). */
  inQueue(fn: () => Promise<void> | void): Promise<void> {
    return new Promise((resolve) => this.enqueue(async () => { try { await fn(); } finally { resolve(); } }));
  }

  /** Same, on one cell's lane: it waits only for that cell's earlier ops (OT3-98). */
  inCellQueue(cellKey: string, fn: () => Promise<void> | void): Promise<void> {
    return new Promise((resolve) => this.enqueue(async () => { try { await fn(); } finally { resolve(); } }, cellKey));
  }
}
