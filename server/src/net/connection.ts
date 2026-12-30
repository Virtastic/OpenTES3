// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Per-socket session state machine per PROTOCOL.md:
// CONNECTED -> (Hello <= timeout) -> HELLO_OK -> (auth) -> AUTHED -> (Ready) -> IN_WORLD.
// Text frames = JSON session tier; binary frames = enveloped event tier.

import { lawTalkLeft } from '../core/lawtalk';
import { ledgerOfTakes } from '../core/takesinflight';
import { peerFrameCapture } from './framecapture';
import { msg } from '../l10n';
import { inbound, type PeerQuarantine } from '../core/peerquarantine';
import type { PeerGuard } from '../core/peerguard';
import type { CombatLinger } from '../core/combatlinger';
import type { InsideBefore, WorldLine } from '../core/worldline';
import type { LoopHold } from '../core/loophold';
import type { SimHold } from '../core/simhold';
import { checkDocSize } from '../core/docsize';
import { Arrivals } from '../core/arrivals';
import { randomBytes } from 'node:crypto';
import type { WebSocket } from 'ws';
import type { Socket } from 'node:net';
import type { Config } from '../config';
import { isLoopback } from './http';
import { remotePinDecision, type RemotePeers } from '../peers/remotepeer';
import { validEmail, DEFAULT_CHARACTER_NAME, MAX_CHARACTERS, type AccountStore, type Account, type CharacterSummary } from '../core/accounts';
import { EngineGate, type ContentGate } from '../core/manifest';
import type { Player, Peer, Roster } from '../core/players';
import { INPUT_DRIVING_MS, PEER_POSE_FRESH_MS } from '../core/players';
import type { HookBus } from '../plugins/loader';
import { handleChatSend, refuseLine, type ChatContext } from '../core/chat';
import { withRoomBefore } from '../core/comeback';
import type { Social } from '../core/social';
import type { Trades } from '../core/trade';
import type { Mail } from '../core/mail'; // OT3-650
import type { PvpConsent } from '../core/pvp-consent';
import type { BusyFlags } from '../core/busy';
import type { Moderation } from '../core/moderation';
import { TokenBucket, SustainedBucket, IpRateLimiter } from './ratelimit';
import { inLast } from '../core/clock';
import { LineClock } from '../core/lines';
import { socketRttMs, pongTimeoutSilenceMs, whenHeard, allowLargeMessages, PEER_MAX_MSG_BYTES } from './ws';
import { TurnWriter } from './turnwriter';
import { closeFields } from './closeinfo';
import { netDelayFromEnv, peerDelayedToo } from './netdelay';
import { MSG_EVENT, MSG_PLAYER_MOVE, MSG_PLAYER_MOVE_BATCH, MSG_ACTOR_MOVE_BATCH, ProtoError, unpackEnvelope, unpackEvent, packEnvelope, nextBroadcastSeq, nextInputSeq } from '../proto/envelope';
import { MSG_PLAYER_INPUT, MSG_AVATAR_MOVE_BATCH, MSG_PLAYER_STATE_BATCH, INPUT_PAYLOAD_BYTES, POSE_OBSERVER_BIT, packInputForward, unpackAvatarMoveBatch, packPlayerStateBatch, type AvatarMoveEntry } from '../proto/input';
import { unpackMove, packMoveBatch } from '../proto/movement';
import { eventPayload } from '../proto/fanout';
import type { MoveBroadcaster } from '../core/movement';
import { MAX_ABS_COORD , isChargenCell, isChargenArea, parseExterior, cellsVisible, acceptPeerPose, withPoseEdges } from '../core/movement';
import { builtUp } from '../plugins/builtin/strongholds';
import { backFromTheAir, groundGone, leftInTheAir } from '../core/groundgone';

/** Distinct cells one session may enter. Vanilla Morrowind is around 1,800 cells in total and
 *  a long session sees a few hundred, so this is far above honest play — it exists only to
 *  bound cell keys a client invents, which cannot be validated because the server never reads
 *  the content that defines what cells exist. */
// OT3-578: distinct cell keys one ACCOUNT may name that the content cannot vouch for. With no
// door table every key counts (vanilla has about 1,800 cells; a long session visits a few
// hundred); with one, only keys it does not know (mod content, cells with no door) count.
const MAX_CELLS_PER_ACCOUNT = 4096;
const MAX_UNKNOWN_CELLS_PER_ACCOUNT = 256;
// #361: a same-cell PlayerCellChange further than this from the last pose, with nothing
// seen that explains a teleport, is refused. A room is smaller; a Recall is explained.
const SAME_CELL_JUMP = 1024;
// OT3-1063 (finding 153): A JAIL RELEASE FROM AN ARREST. The guard's arrest window takes no
// DialogueLock, so it stamps lastDialogueAt only when it opens (PlayerArrest) and nothing when it
// closes. "Go to jail" then runs the jail screen (a fade and the days' progress bar) and releases
// the prisoner at the closest PrisonMarker, which stands OUTDOORS in the town's own exterior cell
// (Seyda Neen -2,-9, Balmora -1,-3, Pelagiad 0,-7, Ebonheart 1,-13, Sadrith Mora 18,3, Gnisis -2,5,
// Fort Frostmoth -22,17): a same-cell jump that came long after the arrest's 5 s stamp, so every
// prisoner who read the guard's line for a few seconds was refused (snapped back to the scene of
// the crime) or, under observe, counted. The bounty drop the server accepted out of that arrest
// or a guard's conversation (quests.ts crime) explains ONE such jump within this window.
const SENTENCE_JUMP_MS = 30_000;
function sentenceExplains(player: Player, now: number): boolean {
  const at = player.sentenceAt;
  if (at === undefined || now - at > SENTENCE_JUMP_MS) return false;
  delete player.sentenceAt; // once: a fine buys no later teleports
  if (player.arrestBy?.pardoned === true) delete player.arrestBy;
  return true;
}
// Units/second no honest client exceeds: vanilla sprint is ~600, Icarian Flight (Jump 1000)
// measured ~8000 on prod 2026-10-20; beyond this is console speed. Shared by the move envelope.
const MAX_PLAUSIBLE_SPEED = 12000;
// OT3-278 (false-positives F8): Icarian Flight measured ~8000 u/s STRAIGHT UP, 1.45x under the
// cap; a scroll plus a custom Fortify Acrobatics passes 12000. The vertical part of a move has
// its own, wider bound (jump take-off and free fall); the horizontal stays at 12000.
const MAX_PLAUSIBLE_VSPEED = 25000;
/** Finding 2816: two declared places in one cell, no further apart than this, belong to one flight. */
const SAME_FLIGHT_MS = 1_000;
const FLIGHT_FRAME = 200; // player.lua declares from SNAP_DIST (256) on
// OT3-278 (F4), finding 2789: a page says something all the time (its controls, 30 times a second, also from somebody who
// stands still). Nothing at all for longer than this is a STALL, and what was sent meanwhile arrives at once: its poses are
// judged, for BURST_MS, against the last pose taken before it, over the time this server measured since then, as the one
// long move they are.
const STALL_GAP_MS = 400;
const BURST_MS = 1_500;
const SHED_MOVE_MS = 50; // finding 2789: the last pose over the budget is taken this much later
// A refused move counts toward moderation only when refusals repeat this often in 10 s.
const MOVE_ANOMALY_RUN = 3;
// The door-snap rebase (handleAvatarMoveBatch): the client's hard-snap distance
// (player.lua SNAP_DIST), and how far past a door a player can have walked while the peer
// loaded the cell -- a sprint with room to spare, capped at a large interior's span.
const SNAP_DIST = 256;
const REBASE_SPEED = 1000;
const REBASE_MAX = 8192;

/** Chat gets its own budget on top of limits.msgsPerSec, because chat AMPLIFIES: one inbound
 *  line becomes one outbound event per player in the world. limits.msgsPerSec only kills the
 *  socket ABOVE its rate, so a client sitting just under it sustained ~59 lines a second at
 *  every player on the world indefinitely -- ~1,900 outbound events a second on a full one --
 *  and PROTOCOL.md already promises the global tier is rate limited. Nobody sustains five
 *  lines a second, and the burst absorbs a pasted paragraph or a client catching up, so this
 *  is invisible to a person and ends a flood without disconnecting anybody. */
// OT3-302: one 'conn.test_build_refused' warn a minute per process (a stale cached build can
// redial in a loop); the counter counts every refusal. Exported for the tests.
let testBuildLogAt = -Infinity;
let testBuildSuppressed = 0;
export function noteTestBuildRefused(ip: string, now = Date.now()): void {
  metrics.testBuildsRefused.inc();
  if (now - testBuildLogAt < 60_000) { testBuildSuppressed++; return; }
  log('warn', 'conn.test_build_refused', { ip, ...(testBuildSuppressed > 0 ? { suppressed: testBuildSuppressed } : {}) });
  testBuildLogAt = now;
  testBuildSuppressed = 0;
}
// OT3-90/105: events only a player at the keyboard sends (no timer or regen sends these), so
// they count as presence for party credit alongside PlayerInput (Player.lastActivityAt).
const USER_ACTIVITY_EVENTS = new Set([
  'UiBusy', 'DialogueLock', 'TopicsLearned', 'DialogueMenu', 'ContainerOpen', 'ContainerOpRequest', 'ObjectTakeRequest', 'ChatSend', 'StuckRequest',
]);
// OT3-278: item handling refused while downed. ObjectSpawnRequest (script PlaceItem shares it)
// and BarterDone (the close of a barter the down itself closed) are counted only.
const DOWNED_ITEM_EVENTS = new Set(['ObjectTakeRequest', 'ContainerOpen', 'ContainerOpRequest', 'BarterDone', 'ObjectSpawnRequest']);
const CHAT_PER_SEC = 5;
const CHAT_BURST = 20;

// THE LOSSY FAMILY: state streams where only the newest frame matters. Payload layout per type
// (after the 6-byte envelope): `hdr` header bytes ending in a u8 count, then count entries of
// `size` bytes whose first `key` bytes name the entity (u16 player id, or the 8-byte ref).
const LOSSY: Record<number, { hdr: number; size: number; key: number } | undefined> = {
  [MSG_PLAYER_MOVE_BATCH]: { hdr: 1, size: 22, key: 2 },
  [MSG_PLAYER_STATE_BATCH]: { hdr: 1, size: 26, key: 2 },
  [MSG_ACTOR_MOVE_BATCH]: { hdr: 5, size: 28, key: 8 },
};
const LOSSY_KIND: Record<number, string> = {
  [MSG_PLAYER_MOVE_BATCH]: 'move', [MSG_PLAYER_STATE_BATCH]: 'state', [MSG_ACTOR_MOVE_BATCH]: 'actor',
};

// A PlayerMoveBatch entry is u16 id + the pose (writeMove): flags is pose byte 15, animVel byte 16.
const MOVE_FLAGS_AT = 2 + 15;
const MOVE_ANIM_AT = 2 + 16;
const ACTOR_FLAGS_AT = 8 + 15; // the same byte behind an actor's 8-byte ref
const USE_BIT = 8;
const FALLEN_MS = 1000;

/** Two pending frames of one lossy stream folded into one: every entry of `newer`, plus each
 *  entry of `older` whose entity `newer` does not carry. A batch is not the whole picture --
 *  actors.lua chunks a big cell into 255-actor batches, the peer hears one player per 0x0101 --
 *  so replacing the older frame outright would freeze whatever only it carried. Takes the
 *  newer frame's envelope (its seq). Capped at the u8 count; the overflow is the OLDER entries.
 *
 *  OT3-725: `tally` says what the fold cost. `superseded`: older entries whose entity the newer
 *  frame carries -- latest state wins, the receiver still ends at that entity's newest pose, so
 *  nothing is lost. `lost`: older entries cut by the 255 cap, the only entities a fold really
 *  drops. A player pose's one-sample edges (jump/use, withPoseEdges) ride over onto the newer
 *  entry of the same player (as acceptPeerPose does between ticks), so a superseded jump is not
 *  lost either; nor is an actor's blow (finding 2688) unless `keepBlows` is false. `newer` may be shared by every
 *  recipient of a broadcast: it is never written. */
export function mergeLossy(older: Buffer, newer: Buffer, tally?: { superseded: number; lost: number }, keepBlows = true): Buffer {
  const type = newer.readUInt16LE(0);
  const l = LOSSY[type]!;
  const h = 6 + l.hdr;
  const seen = new Map<string, number>();
  for (let off = h; off + l.size <= newer.length; off += l.size) seen.set(newer.toString('latin1', off, off + l.key), off);
  const parts: Buffer[] = [newer];
  let edges: [number, number, number][] | undefined; // [offset in newer, its flags, its animVel]
  let blows: [number, number][] | undefined; // the same of an actor: [offset in newer, its flags]
  let n = newer[h - 1]!;
  for (let off = h; off + l.size <= older.length; off += l.size) {
    const at = seen.get(older.toString('latin1', off, off + l.key));
    if (at !== undefined) {
      if (tally) tally.superseded++;
      if (type === MSG_PLAYER_MOVE_BATCH) {
        const was = older[off + MOVE_FLAGS_AT]!, is = newer[at + MOVE_FLAGS_AT]!;
        const flags = withPoseEdges(is, was);
        if (flags !== is) (edges ??= []).push([at, flags, (flags & ~is & 4) !== 0 ? older[off + MOVE_ANIM_AT]! : newer[at + MOVE_ANIM_AT]!]);
      } else if (keepBlows && type === MSG_ACTOR_MOVE_BATCH) {
        // Finding 2688: an actor's blow rides over as a player's does, with its kind. Their byte 16 may be a stride: left alone.
        const is = newer[at + ACTOR_FLAGS_AT]!, flags = withPoseEdges(is, older[off + ACTOR_FLAGS_AT]! & (USE_BIT | 0xc0));
        if (flags !== is) (blows ??= []).push([at, flags]);
      }
      continue;
    }
    if (n >= 255) {
      if (tally) tally.lost++;
      continue;
    }
    parts.push(older.subarray(off, off + l.size));
    n++;
  }
  if (parts.length === 1 && !edges && !blows) return newer;
  const out = Buffer.concat(parts);
  out[h - 1] = n;
  if (edges) for (const [at, flags, anim] of edges) { out[at + MOVE_FLAGS_AT] = flags; out[at + MOVE_ANIM_AT] = anim; }
  if (blows) for (const [at, flags] of blows) out[at + ACTOR_FLAGS_AT] = flags;
  return out;
}

/** Finding 2688: the pending actor frame without the blow of somebody whose death is being told (an ActorDeath's body names them).
 *  It would arrive after the death, and a page whose body lies dead takes a new blow for a sign of life and stands it up
 *  (actors.lua puppetAliveOnHolder). A changed frame is a copy: a pending one may be shared by every recipient. */
export function withoutBlow(frame: Buffer, death: JsLike): Buffer {
  const { ref, net } = death as { ref?: { __refnum?: { index: number; contentFile: number } }; net?: number };
  const index = ref?.__refnum?.index ?? net, file = ref?.__refnum ? ref.__refnum.contentFile : -2;
  if (index === undefined) return frame;
  const l = LOSSY[MSG_ACTOR_MOVE_BATCH]!;
  let out = frame;
  for (let off = 6 + l.hdr; off + l.size <= frame.length; off += l.size) {
    if (frame.readUInt32LE(off) !== index >>> 0 || frame.readInt32LE(off + 4) !== file || (frame[off + ACTOR_FLAGS_AT]! & USE_BIT) === 0) continue;
    if (out === frame) out = Buffer.from(frame);
    out[off + ACTOR_FLAGS_AT] = frame[off + ACTOR_FLAGS_AT]! & ~(USE_BIT | 0xc0);
  }
  return out;
}
import { handleAvatarBlow, handleAvatarEffectsBatch, handleAvatarItemStatesBatch, handleAvatarSkillUse, handleAvatarStatsBatch, handleStateEvent, syncStateOnJoin, sendEffectsToPeer, sendBars, sendLooks, type StateCtx, clampToChargenCeiling, settlePendingStats, settleHeldInventory, settleHeldReputation, judgeHeldStatRaises } from '../core/playerstate';
import type { WorldState } from '../core/worldstate';
import type { Combat } from '../core/combat';
import { handleAvatarFlash } from '../core/bodyflash';
import type { Downed } from '../core/downed';
import type { StoryMovies } from '../core/storymovie';
import { noteArrival, type Stuck } from '../core/stuck';
import type { OwnWater } from '../core/ownwater'; // OT3-943
import type { Quests } from '../core/quests';
import type { WorldM7 } from '../core/m7';
import type { Admin } from '../core/admin';
import { banWords, type BanStore } from '../persist/banstore';
import type { ResumeStore, ResumeTicket } from '../core/resume';
import type { LoginTicketStore, SessionIndex } from '../auth/identities';
import { settledBars, type PlayerStore, type PlayerDoc } from '../persist/playerstore';
import { lserDecode, lToJs, LserError, LSER_MAX_NODES, LSER_MAX_NODES_PEER, type JsLike, type LValue, type LTable } from '../proto/lser';
import { parseObjRef } from '../proto/ref';
import {
  parseSessionMessage,
  helloOk,
  welcome,
  pong,
  outboxAck,
  disconnectMsg,
  redirectMsg,
  profileResult,
  characterResult,
  SessionParseError,
  type ClientSessionMsg,
  type SessionHello,
  type SessionResume,
  type SessionRegister,
  type SessionLoginRequest,
  type SessionLoginTicket,
  type ProfileSetup,
  type CharacterCreate,
  type WelcomeCharacter,
  type DisconnectCode,
  type ManifestEntry,
} from '../proto/session';
import { log } from '../log';
import { OSEQ_KEY, admitOseq, markServerInv, validOseq } from './outbox';
import { stampMove } from '../core/saidno';
import { creditListed, foldOwedGives, listMore } from '../core/owedgives';
import { forgetRaises, pendingRaises } from '../core/stageraises';
import { closeTakes, undoneTakes } from '../core/opentakes'; // OT3-1063 findings 915, 1559
/** OT3-278: acks are batched this long (a replay of 100 events costs one Ack, not 100). */
/** Finding 1445: how long after a join a refusal may be about something said again (600 events at 20 a second, and the join). */
const REPLAY_NOTE_MS = 60_000;
/** Finding 2672: what of a character's record the page never reads, and what grows for as long as they play. The whole record went out at
 *  every login and after every dropped line, up to a megabyte in a long game, and the page took it apart in one frame, twice. What it does
 *  need of these comes in messages of its own right behind (JournalSync, SelfTalkedTo, the state of each cell). */
export const NOT_FOR_THE_PAGE = ['facts', 'memberVars', 'journal', 'journalLog', 'topics', 'topicLog', 'dispositions', 'kills', 'talkedTo', 'unheard',
  'creditedItems', 'questLoot', 'claims'] as const satisfies readonly (keyof PlayerDoc)[];
function forThePage(doc: PlayerDoc): PlayerDoc {
  const out = { ...doc };
  for (const k of NOT_FOR_THE_PAGE) delete out[k];
  return out;
}
/** Finding 1877: what may wait for the simulator to read it. */
const PEER_MAX_BUFFERED = 256 * 1024 * 1024;
/** Finding 1443: how long, and how many, events wait for the page's cell. */
const HELD_REPLAY_MS = 120_000;
const MAX_HELD_REPLAY = 1_000;
/** Unstamped, and about the pack or a thing in the world: never told ahead of what was said before it. Nor is a death (the
 *  page repeats it every 5 s without a stamp): the dead handle no items (DOWNED_ITEM_EVENTS), and these were handled before. */
const HELD_BEHIND = new Set(['PlayerInventory', 'PlayerEquipment', 'ItemScriptVars', 'PlayerStolen', 'ContainerOpen', 'ObjectTakeRequest',
  'ObjectDelete', 'ObjectMove', 'ObjectLock', 'BarterDone', 'PlayerDeath']);
const ACK_DELAY_MS = 200;
/** ...and wait at most this long for the doc's own flush before writing it for the Ack. */
const ACK_FORCE_MS = 3_000;
import { parseRefKey, objRefToJs, type ObjRef } from '../proto/ref';
import { HARNESS_PASSWORD } from '../auth/harness';
import { checkInvite, inviteRequired } from '../auth/invite';
import { metrics } from '../metrics';
import { refusals } from '../core/refusals';
import type { CellWater } from '../core/cellwater';
import type { DoorLinks } from '../core/doorlinks';
import { entersSealedPlace } from '../core/questplace';
import sameCellDoorTable from '../core/same-cell-doors.json';
import interiorEntryTable from '../core/interior-entries.json';
import { guarded, guardedImmediate, guardedMicrotask, guardedTimeout } from '../core/beat';
import { loginTurn } from '../core/loginturns';

/** Finding 1636: how long after the entry a player's messages still go out uncompressed. */
export const LOGIN_PLAIN_MS = 10_000;
const PLAIN = { compress: false };
type SessionState = 'CONNECTED' | 'HELLO_OK' | 'AUTHED' | 'IN_WORLD' | 'CLOSED';

// omwmp_auth_total{op,...}. Kept apart from the message name so the label space is closed.
type AuthOp = 'register' | 'login' | 'resume' | 'ticket';

// Everything a connection needs from the composed server; kept as an interface so
// connection.ts has no import cycle with server.ts.
export interface ServerCtx {
  /** The region peer simulating this cell (server.ts). One region = the one world peer. */
  peerFor(cellKey?: string): Player | undefined;
  /** Is this player one of the region peers? */
  isPeer(p: Player): boolean;
  /** OT3-204: every region peer that loads the 3x3 around this cell, owner first (each one keeps
   *  a live avatar of a player standing there). Absent or one region = [peerFor(cellKey)]. */
  peersNear?(cellKey?: string): Player[];
  worldPeer(): Player | undefined; // the default region's peer
  relayPose?(p: Player): void; // an accepted pose, to near observers now (MoveBroadcaster.relayNow)
  crowdView?: Pick<MoveBroadcaster, 'noteTold' | 'isFull' | 'shownOf' | 'apart' | 'knows' | 'forgetUnshown'>; // finding 2290: who of a crowd a client is shown
  config: Config;
  accounts: AccountStore;
  roster: Roster;
  content: ContentGate;
  engine: EngineGate;
  // Phase H: present only when a sim peer is configured. Used to stop retrying a peer that
  // was refused for a reason retrying cannot fix.
  simPeers?: { disablePermanently(reason: string): void; noteHello?(key: string): void; keyOfAccount(name: string): string | undefined; readonly disabledReason?: string };
  /** OT3-502: peers on other hosts with their own tokens (peers/remotepeer.ts). Absent/empty = none. */
  remotePeers?: RemotePeers;
  /** Is the world actually being SIMULATED — the peer holding cells, not merely connected?
   *  Clients hold their loading screen on this. */
  simReady?(cellKey?: string): boolean;
  /** OT3-388: the door link table (door-links.json); absent = no interior entry is judged. */
  doorLinks?(): DoorLinks | undefined;
  /** OT3-578: accountKey -> the cell keys it named that the content does not know. Shared by
   *  every session of the account (a reconnect is not a new budget); created on first use. */
  inventedCells?: Map<string, Set<string>>;
  /** OT3-534: interior water levels (cell-water.json); absent = every interior is taken as dry. */
  cellWater?(): CellWater | undefined;
  /** OT3-278: nothing simulates the world and nothing is coming back imminently: the SHUTDOWN
   *  detail to refuse a joiner with (undefined = admit), and the rate-limited refusal log. */
  simHealth?: { refusal(cellKey?: string): string | undefined; noteRefused(ip: string): void };
  /** OT3-323: a staff /restart is under 30 s away: the SHUTDOWN detail to refuse a joiner with. */
  restartRefusal?(): string | undefined;
  /** OT3-308: the sim admission valve (core/simadmit.ts): the SERVER_FULL detail to refuse an entry
   *  into `cellKey` with (undefined = admit). Absent = valve off. */
  simAdmit?(cellKey: string | undefined, rank: number, who?: { charId: string; name: string }): string | undefined;
  /** OT3-278 (tables): the table set does not fit the world: the SHUTDOWN detail for a joiner. */
  tablesRefusal?(): string | undefined;
  /** OT3-503 (layers, off by default): take this account's lease for this layer. undefined =
   *  admitted; otherwise the layer whose live lease it is (the join is refused). Absent = no
   *  layers: every session is admitted as before. */
  layerAdmit?(accountKey: string): { layer: string; wsPath?: string } | undefined;
  /** OT3-70: a peer's ActorMoveBatch arrived (actor count); feeds the per-region load series. */
  notePeerBatch?(peer: Player, actorCount: number): void;
  /** Which region owns a cell (server.ts RegionMap); absent = one region. */
  regionOfCell?(cellKey: string): string;
  /** Run an anchor/claim pass now instead of waiting for the next periodic one. `mover`: a
   *  human's cell change (the pass re-derives only what that move can change, OT3-525);
   *  absent: a peer's hello, the whole pass. */
  onPeerJoined?(mover?: Player): void;
  /** OT3-501: a human's cell change from `oldCell` to `cellKey` was accepted and nothing has
   *  asked who owns `cellKey` yet (server.ts learns an interior's door here: with a cluster map
   *  the first ownership read assigns the cell). */
  noteCellEntry?(player: Player, oldCell: string | undefined, cellKey: string): void;
  /** OT3-501: a peer reported cells loaded (CellsLoaded {cells}) for a cluster handover. */
  onCellsLoaded?(peer: Player, value: LValue | undefined): void;
  onPlayerJoined?(player: Player): void; // presence at once (server.ts one-character-one-world)
  /** Finding 2600: the death of this joiner that only the simulator saw begins now. True = there was one. */
  tellUntoldDeath?(player: Player): boolean;
  /** Send this player their chat scrollback. Absent = no history configured. */
  replayChat?(player: Player): void;
  // Tier 2 (the server has its own valid game data). Only then may a sim peer's manifest be
  // pinned as the world's canonical content list.
  gameDataOk?: boolean;
  loginLimiter: IpRateLimiter;
  /** Ticket redemptions per IP (their own budget: a signed ticket is not a guess). Absent = loginLimiter. */
  ticketLimiter?: IpRateLimiter;
  chatCtx: ChatContext;
  hooks: HookBus;
  players: PlayerStore;
  /** OT3-1063 finding 063: judge (and per [persist] abilityRepair, repair) a stored character's
   *  base attributes lowered by a corpse's lost abilities, before the Welcome carries them. */
  abilityRepair?(charId: string, doc: PlayerDoc): void;
  /** OT3-1063 finding 942: repair a stored character that a defect fixed since left stuck, where the record proves it. */
  stuckRepair?(charId: string, doc: PlayerDoc): void;
  /** OT3-1063 finding 552: this id's character creation starts again from nothing. */
  creationRestarted?(charId: string): void;
  stateCtx: StateCtx;
  world: WorldState;
  combat: Combat;
  quests: Quests;
  social: Social;
  trades?: Trades; // OT3-177
  mail?: Mail; // OT3-650
  arrivals?: Arrivals; // OT3-147
  pvpConsent?: PvpConsent; // OT3-163
  busy?: BusyFlags; // OT3-105
  downed?: Downed; // OT3-294
  storyMovies?: StoryMovies; // finding 1306
  untouchable?(id: number): boolean; // downed, or protected (a revive, a story movie)
  stuck?: Stuck; // OT3-647
  ownWater?: OwnWater; // OT3-943
  combatLinger?: CombatLinger; // OT3-278
  peerQuarantine?: PeerQuarantine; // OT3-278
  peerGuard?: PeerGuard; // OT3-391
  m7: WorldM7;
  // M8 ops.
  admin: Admin;
  bans: BanStore;
  resume: ResumeStore;
  worldLine: WorldLine; // findings 1257, 1258: who gets the next place in a full world
  insideBefore: InsideBefore; // finding 2780: whoever was inside when the server stopped
  loopHold: LoopHold; // finding 1026: newcomers wait while the loop is behind
  simHold: SimHold; // finding 1038: and while the world runs slow
  moderation: Moderation; // A4: durable chat log + report inbox
  // Phase B SSO. Both are always present; SSO being disabled just means no ticket is ever
  // minted, so redeeming one always fails.
  tickets: LoginTicketStore;
  // Register a fire-and-forget promise so shutdown can wait for it. A background write that
  // outlives close() lands on a closed database: it throws an unhandled rejection AND loses
  // the write. ChargenComplete is the one that hurts — the flag it sets is what the shared
  // world's "has this character been created" gate reads, so a player who finishes creation
  // exactly as the server restarts is left unable to join, with nothing explaining why.
  track?: (p: Promise<unknown>) => void;
  sessions: SessionIndex;
  /** A player left the world: clears their presence row here. */
  onPlayerLeftWorld?(accountKey: string): void;
  // What this world IS, right now. Sent at join so the client never has to infer it.
  worldId: string;
  // Phase 4: one-shot scripted spawns this character is owed on entering a cell.
  questSpawnsOnEntry?(player: Player, cellKey: string): { recordId: string; questId: string }[];
  questRepair?: {
    inspect(charId: string): { journal: Record<string, number>; globals: Record<string, number> };
    setStage(charId: string, questId: string, index: number, by: string): boolean;
    clearSpawnCooldowns(charId: string, by: string): void;
  };
  motd(): string; // mutable at runtime via /motd
}

// How much wall clock must pass before a speed verdict is formed. Long enough that a burst of
// frames delivered after a network stall collapses into one honest measurement, short enough
// that three consecutive windows is still under a second of sustained impossibility.
const MOVE_WINDOW_MS = 200;

// OT3-174: the interiors a dead character may come back in. Tribunal temples, the High Fane,
// the Imperial chapels and shrines; NOT a bare "Shrine" (most are Daedric ruins full of
// cultists), except Maar Gan's Tribunal one.
const SHRINE_CELL = /\b(temple|chapels?|high fane|imperial shrine)\b|^maar gan, shrine$/i;
const EXTERIOR_CELL = /^-?\d+,-?\d+$/;
const MAX_SHRINES = 64;
// The towns a dead character comes back to: the last one with a temple or chapel whose
// building they entered (any building -- the tavern counts; they reappear outside its door).
// Morrowind names every town interior "<Town>, <Place>" (Mournhold "<Place>: <Room>" too), so
// the prefix is the town. Towns without a Tribunal temple, Imperial chapel or shrine (Seyda
// Neen, Caldera, Pelagiad, Hla Oad...) do not count: you go back to the last one that did.
export const FRIENDLY_SETTLEMENTS = new Set([
  'balmora', 'vivec', 'ald-ruhn', "ald'ruhn", 'gnisis', 'maar gan', 'molag mar', 'suran',
  'ghostgate', 'ebonheart', 'sadrith mora', 'wolverine hall', 'vos', 'mournhold',
  'mournhold temple', 'fort frostmoth',
]);
/** Finding 3855: whoever falls in the Arena Pit fell to somebody who still stands there: no place to stand up in. */
const NO_RETURN_CELL = /^vivec, arena pit$/i;
export function settlementOf(cellKey: string): string | undefined {
  if (NO_RETURN_CELL.test(cellKey)) return undefined;
  const town = cellKey.split(/[,:]/)[0]!.trim().toLowerCase();
  return FRIENDLY_SETTLEMENTS.has(town) ? town : undefined;
}
/** OT3-2072 (finding 801): a saved town point this content bears out. A point outdoors must be by a
 *  door into that town. Before, a Recall, an invite or a Follow from the wilds into a town building
 *  saved the wilds, and a login saved the start placeholder 0,0 (finding 402): the dead came back
 *  there (live 2026-12-22, "Balmora" at 0,0). Such a point counts as none. Without a door table, or
 *  for a town it does not know, the point is believed as before. */
export function believedTown<S extends { name: string; cellKey: string }>(s: S | undefined, links: DoorLinks | undefined): S | undefined {
  if (s && NO_RETURN_CELL.test(s.cellKey)) return undefined; // finding 3855: saved before that rule
  if (!s || !links || !EXTERIOR_CELL.test(s.cellKey)) return s;
  return links.leadsInto(s.cellKey, (k) => settlementOf(k) === s.name) === false ? undefined : s;
}

// OT3-278 (false-positives F1/F2): what explains a same-cell jump beyond the generic list.
const SERVER_MOVE_MS = 10_000;
const DOOR_MS = 5_000;
const DEST_SLOP = 256;
const sameCellDoors = new Map<string, number[][]>(
  Object.entries(sameCellDoorTable as Record<string, number[][]>).map(([k, v]) => [k.toLowerCase(), v]));

/** A move the server itself ordered (staff /goto /summon /send), landing where it said. Finding 803:
 *  or straight below it: a Follow or an invite to someone in the air ends on the ground under them. */
export function serverMoveExplains(m: Player['serverMove'], cellKey: string, x: number, y: number, z: number, now: number): boolean {
  return m !== undefined && now - m.at <= SERVER_MOVE_MS && m.cellKey === cellKey
    && (Math.hypot(x - m.x, y - m.y, z - m.z) <= SAME_CELL_JUMP || (z <= m.z && Math.hypot(x - m.x, y - m.y) <= 64));
}

/** A load door activated in the last few seconds, landing on a retail same-cell door destination
 *  (tools/same-cell-doors.mjs). A cell the table does not list (mod content) is taken on the
 *  activation alone and counted, never refused: the honest case cannot be told apart there. */
export function doorExplains(at: number | undefined, cellKey: string, x: number, y: number, z: number, now: number): boolean {
  if (at === undefined || now - at > DOOR_MS) return false;
  const dests = sameCellDoors.get(cellKey.toLowerCase());
  if (!dests) { metrics.refused.inc({ check: 'same_cell_door_unlisted' }); return true; }
  return dests.some((d) => Math.hypot(x - d[0]!, y - d[1]!, z - d[2]!) <= DEST_SLOP);
}

// OT3-1063 (finding 154): A FALL INTO THE VOID IS NOT A TELEPORT CHEAT. An interior player who
// drops 90 u below the cell's lowest reference (a seam in the floor's collision, a relog placed
// under it) is reset by the engine (Scene::playerMoved, OpenMW #1415) with an ActionTeleport to
// World::findInteriorPosition: the destination of a load door that leads INTO the cell
// (tools/interior-entries.mjs). It is a lone teleport (PlayerCellChange.alone, finding 025) and no
// cast, door, conversation or script stands behind it, so an honest player more than 1024 u from
// the entrance was refused under enforce -- handed back the spot in the void, where the engine
// reset them again. Explained when it is reported as lone, lands on an entry of this interior and
// goes UP from where the player was (below the lowest reference, so below every entry), at most
// VOID_RESETS_PER_MIN a minute per session. A cell the table does not list is not explained.
const interiorEntries = new Map<string, number[][]>(
  Object.entries(interiorEntryTable as Record<string, number[][]>).map(([k, v]) => [k.toLowerCase(), v]));
export const VOID_RESETS_PER_MIN = 6;
export function voidResetExplains(cellKey: string, x: number, y: number, z: number, alone: boolean, fromZ: number | undefined, recent: number[], now: number): boolean {
  if (!alone || fromZ === undefined || !(fromZ < z) || parseExterior(cellKey) !== null) return false;
  const entries = interiorEntries.get(cellKey.toLowerCase());
  if (!entries || !entries.some((d) => Math.hypot(x - d[0]!, y - d[1]!, z - d[2]!) <= DEST_SLOP)) return false;
  while (recent.length > 0 && now - recent[0]! > 60_000) recent.shift();
  const ok = recent.length < VOID_RESETS_PER_MIN;
  metrics.refused.inc({ check: ok ? 'same_cell_jump_void' : 'same_cell_jump_void_rate' });
  if (ok) recent.push(now);
  return ok;
}

/** OT3-349: a same-cell jump the client says a script made (PlayerCellChange.script, from the
 *  engine's note of a script moving the player: Position / PositionCell from a timer or trigger,
 *  telvosteleport, gnisiswarpdoor). Explained when the script is one the content tables list as
 *  moving refs (ContentTable.moveScripts; with no table, any script name), at most
 *  SCRIPT_JUMPS_PER_MIN a minute per session (`recent` = this session's accepted ones, pruned
 *  here). A dialogue result is explained by the conversation already. Counted either way. */
export const SCRIPT_JUMPS_PER_MIN = 6;
/** A script name the content tables list as moving refs (any name with no table). */
export function scriptMoveListed(script: LValue | undefined, listed: ReadonlySet<string> | undefined): boolean {
  if (typeof script !== 'string' || script.length === 0 || script.length > 64) return false;
  return listed === undefined || listed.has(script.toLowerCase());
}
export function scriptJumpExplains(script: LValue | undefined, listed: ReadonlySet<string> | undefined, recent: number[], now: number): boolean {
  if (typeof script !== 'string' || script.length === 0 || script.length > 64) return false;
  while (recent.length > 0 && now - recent[0]! > 60_000) recent.shift();
  const known = scriptMoveListed(script, listed);
  const ok = known && recent.length < SCRIPT_JUMPS_PER_MIN;
  metrics.refused.inc({ check: ok ? 'same_cell_jump_script' : known ? 'same_cell_jump_script_rate' : 'same_cell_jump_script_unlisted' });
  if (ok) recent.push(now);
  return ok;
}

/** OT3-336: a ban says how to contest it. */
export function banDetail(detail: string, contact?: string): string {
  const c = (contact ?? '').trim();
  return `${detail}. If you think this is a mistake, appeal to the server operators${c ? ': ' + c : ''}.`;
}

// OT3-525: the connections corked in this loop iteration, uncorked together in its check phase.
const corkedConns: Connection[] = [];
function uncorkAll(): void {
  const list = corkedConns.splice(0);
  for (const c of list) c.uncorkTurn();
}
/** Finding 1037: from so many online on, what a player hears about OTHERS (poses, bars, looks, effects, chat) waits up to
 *  [limits] crowdWriteMs for more of it: at 256 players everyone got 54 writes a second, a quarter of the server's work.
 *  Everything not named here goes in its own turn as before and takes along what waits, so the order holds; and nothing at
 *  all waits for a player who has a weapon or a spell ready or was hurt in the last ARMED_MS, nor for the simulator. */
export const CROWD_WRITE_FROM = 150;
const ARMED_MS = 5_000;
const MAY_WAIT: ReadonlySet<string> = new Set(['PlayerStatsDynamic', 'ActorStatsDynamic', 'AvatarActiveSpells', 'PlayerAppearance',
  'PlayerEquipment', 'PlayerLeaveView', 'PlayerTitles', 'PresenceDelta', 'ChatMessage']);
const crowdConns: Connection[] = [];
function uncorkCrowd(): void {
  const list = crowdConns.splice(0);
  for (const c of list) if (c.waits) c.uncorkTurn(); // not waiting: something that could not wait took it along
}

/** Is this player's area simulated? Remembered, so that a later pass can correct it (finding 861). */
export function tellSimReady(p: Player, ready: boolean): void {
  p.simReadyTold = ready;
  p.peer.sendEvent('SimReady', { ready });
}

export class Connection implements Peer {
  state: SessionState = 'CONNECTED';
  player?: Player;
  private account?: Account;
  private outSeq = 0;
  private lastClientSeq = 0;
  private internalErrors = 0; // informational for the event tier
  private helloTimer?: NodeJS.Timeout;
  private systemAuthTimer?: NodeJS.Timeout; // OT3-278 (wire F8)
  private refusedCellTimer?: NodeJS.Timeout; // finding 807 (retryRefusedCell)
  static SYSTEM_AUTH_DEADLINE_MS = 10_000;
  // Server-measured round trips (ws.ts ping stamps, every 5 s), logged as net.rtt every five
  // minutes and on close. There was NO latency number anywhere -- the pong handler computed one
  // and dropped it -- so every netcode bar was set without knowing what players' links are.
  private rttSamples: number[] = [];
  private readonly line = new LineClock(); // finding 1919
  get lineMs(): number | undefined { return this.line.ms; }
  private contentHeld = false;
  // Declared at Hello; carried onto the Player so cell-authority election can require it.
  private simulatesActors = false;
  private quietTurn = false; // finding 2501
  private isSystem = false;

  // OT3-174: where a dead character can come back. Leaving the outdoors remembers where (an
  // interior has no world coordinates); arriving in a temple or chapel records it as visited.
  private noteShrine(player: Player, oldCell: string | undefined, cellKey: string,
    prev: { x: number; y: number; z: number } | undefined, x: number, y: number, z: number): void {
    const links = this.ctx.doorLinks?.();
    // Findings 2804, 2805: a respawn put them behind that door, or in the room before the last. They walked through no door: the spot
    // they left is where they died, and the room they died in is no room to fall back on.
    const home = this.ctx.players.getCached(player.charId)?.settlement;
    if (home && player.respawnAt !== undefined && Date.now() - player.respawnAt <= 15_000) {
      if (cellKey === home.inside?.cellKey) { player.lastOutside = { x: home.x, y: home.y, cellKey: home.cellKey, z: home.z }; return; }
      const { before } = home;
      if (before && cellKey === before.cellKey) {
        this.ctx.players.update(player.charId, (doc) => { doc.settlement = { name: settlementOf(cellKey) ?? home.name, ...before }; });
        return;
      }
    }
    // Finding 801: into a building from outdoors with no door of it near (a Recall, an invite, a
    // Follow, a staff move): the spot they left is not that building's outside.
    const byDoor = oldCell === undefined || !EXTERIOR_CELL.test(oldCell) || EXTERIOR_CELL.test(cellKey)
      || links?.leadsInto(oldCell, (k) => k === cellKey.toLowerCase()) !== false;
    if (!byDoor) player.lastOutside = undefined;
    else if (oldCell !== undefined && EXTERIOR_CELL.test(oldCell) && prev) {
      player.lastOutside = { x: prev.x, y: prev.y, cellKey: oldCell, z: prev.z };
    }
    if (this.isSystem || player.bot) return;
    const water = this.ctx.cellWater?.();
    const town = EXTERIOR_CELL.test(cellKey) ? undefined : settlementOf(cellKey);
    if (town) {
      // Outside the door they used, when they just came in from outdoors; else inside.
      const o = oldCell !== undefined && EXTERIOR_CELL.test(oldCell) ? player.lastOutside : undefined;
      // OT3-534: an arrival under the cell's water (an interior door or ?start= landing below
      // it) is moved to the cell's nearest dry door landing; with none, the last town stands.
      const at = o?.cellKey !== undefined && o.z !== undefined
        ? { name: town, cellKey: o.cellKey, x: o.x, y: o.y, z: o.z, inside: water ? water.dry({ cellKey, x, y, z }) : { cellKey, x, y, z } } // finding 2804
        : water ? water.dry({ name: town, cellKey, x, y, z }) : { name: town, cellKey, x, y, z };
      // OT3-981: interior to interior inside the same town (a house into its storage, a guild into
      // its basement, a canton into a shop) keeps the town's door point outdoors. Overwriting it
      // with the inside arrival put a party wiped by the cave rats of Drarayne Thelas' storage
      // (s995, 833e1eaf) back in the storage beside them, death after death.
      const keep = (s: { name: string; cellKey: string } | undefined) =>
        !o && s !== undefined && s.name === town && EXTERIOR_CELL.test(s.cellKey) && believedTown(s, links) !== undefined;
      if (at) this.ctx.players.update(player.charId, (doc) => { if (!keep(doc.settlement)) doc.settlement = withRoomBefore(at, doc.settlement); }); // finding 2805
    }
    if (!SHRINE_CELL.test(cellKey)) return;
    const out = player.lastOutside;
    const inside = water ? water.dry({ cellKey, x, y, z }) : { cellKey, x, y, z };
    if (!inside) return;
    const at = { ...inside, ...(out ? { ex: out.x, ey: out.y } : {}) };
    this.ctx.players.update(player.charId, (doc) => {
      doc.shrines = [...(doc.shrines ?? []).filter((s) => s.cellKey !== cellKey), at].slice(-MAX_SHRINES);
    });
  }
  private engineHeld = false;
  // Set by resolveCharacter when this connection's character is genuinely still in
  // Morrowind's opening sequence, so authenticate() can withhold persistence until it
  // finishes. Evidence-based: see resolveCharacter, not the `completed` flag.
  private creationInProgress = false;
  // Set when this connection is playing a character that has no slot yet: the slot is
  // written on ChargenComplete (adoptCharacter), not when the launcher asks for an id.
  private provisionalCharId: string | undefined;
  private authing = false;
  private sessionToken = ''; // M8: parked as a resume ticket when an in-world session drops
  private resumed?: ResumeTicket;
  private leftDeliberately = false; // OT3-322 (M4): PlayerLeaving -- parks no resume ticket
  /** OT3-704: Ready had no cell to judge (a new character, a lost position): the admission valve
   *  judges this session's first placement instead (handleCellChange). */
  private admitAtPlacement = false;
  private readonly msgBucket: SustainedBucket;
  private readonly byteBucket: SustainedBucket;
  private readonly moveBucket: TokenBucket; // movement has its own budget (PROTOCOL.md M1)
  // The cell's actor-authority holder streams NPC batches on top of its own pose, so it
  // must not spend the same budget as everyone else's movement.
  private readonly actorMoveBucket: TokenBucket;
  // Input frames (0x0102) are as lossy as poses: a >2 s stall followed by the catch-up
  // burst emptied msgBucket and kicked the player with terminal RATE. Own bucket, shed.
  private readonly inputBucket = new TokenBucket(60, 120);
  private readonly chatBucket = new TokenBucket(CHAT_PER_SEC, CHAT_BURST);
  private readonly probationChatBucket = new TokenBucket(0.2, 3); // H2: one line per 5 s
  private chatWarned = false; // told once per flood, not once per dropped line
  private readonly openedAt = Date.now(); // join-latency origin (== the conn.open log line)
  private closeCounted = false; // exactly one omwmp_disconnects_total sample per session
  // OT3-1063 (finding 032): what the conn.close line says. The code this server closed with
  // (disconnect()), the state before the teardown, and when the far end last sent anything.
  private serverCloseCode?: string;
  private stateAtClose?: SessionState;
  private lastInAt = Date.now();
  get heardAt(): number { return this.lastInAt; }
  whenHeard(maxMs: number, then: () => void): void { whenHeard(this.ws, maxMs, then); }
  // Harness link shaping (netdelay.ts, OMWMP_NET_DELAY_MS / OMWMP_NET_STALL); undefined in
  // production, so the hot paths cost one branch.
  static netDelay = netDelayFromEnv();
  private readonly inQ = Connection.netDelay?.();
  private readonly outQ = Connection.netDelay?.();
  // LATEST STATE WINS (sendBinaryFrame). `held` is at most one pending frame per lossy stream
  // (type, plus the epoch for actor batches), folded together until the socket drains;
  // `inflight` counts lossy frames handed to the socket whose write has not completed.
  private readonly held = new Map<string, Buffer>();
  /** Finding 2688: the deaths told a moment ago. The simulator sends the blow of the dead for half a second more (finding 2689). */
  private fallen: { body: JsLike; at: number }[] = [];
  private inflight = 0;
  private heldTimer?: NodeJS.Timeout;
  // OT3-525: WRITE COALESCING. While `corked`, frames handed to ws pile up in the socket and
  // leave in one writev when uncorkTurn runs (uncorkAll, in this loop iteration's check phase). corkBase is
  // what the socket already held before the cork: the real backlog. corkLossy are this turn's
  // lossy writes; whether they are in flight is known only after the uncork.
  private corked = false;
  private corkBase = 0;
  /** @internal finding 1037: corked for the crowd's write, not for this turn's. */
  waits = false;
  private armedAt = 0;
  private corkLossy: { waiting: boolean; done: boolean }[] = [];
  private readonly turn: TurnWriter;
  // The page reported its tab hidden (ClientVisibility): lossy streams wait in `held` until it
  // is shown again, the avatar stands still, and a backlog does not end the session.
  private hidden = false;
  // OT3-278 outbox (net/outbox.ts): this client stamps one-shot events; acks are batched.
  private outbox = false;
  private ackTimer?: NodeJS.Timeout;

  constructor(
    private readonly ws: WebSocket,
    readonly ip: string,
    private readonly ctx: ServerCtx,
    private readonly onClosed: () => void,
  ) {
    this.turn = new TurnWriter(ws);
    this.msgBucket = new SustainedBucket(ctx.config.limits.msgsPerSec, ctx.config.limits.msgsBurst);
    // Byte budget gets a BURST allowance above the sustained rate. Entering a dense cell is
    // legitimately bursty (the cell's container/object state goes up in one go), and with
    // burst == rate a single such moment disconnected a real player mid-tutorial with
    // "byte rate limit exceeded". Sustained throughput is still capped at bytesPerSec — the
    // burst only absorbs a short spike, which is what a token bucket is for.
    this.byteBucket = new SustainedBucket(ctx.config.limits.bytesPerSec, ctx.config.limits.bytesBurst);
    this.moveBucket = new TokenBucket(ctx.config.limits.moveMsgsPerSec);
    this.actorMoveBucket = new TokenBucket(ctx.config.limits.actorMoveMsgsPerSec);
    this.helloTimer = guardedTimeout('hello_timeout', () => {
      if (this.state === 'CONNECTED') this.disconnect('BAD_PROTO', 'SessionHello not received in time');
    }, ctx.config.limits.helloTimeoutMs);
    ws.on('message', (data: Buffer, isBinary: boolean) => {
      this.lastInAt = Date.now();
      metrics.bytesIn.inc({}, data.length);
      if (this.inQ) this.inQ.push(() => this.onMessage(data, isBinary));
      else this.onMessage(data, isBinary);
    });
    ws.on('error', (err) => log('warn', 'conn.socket_error', { ip: this.ip, error: String(err) }));
    // M4: feed the server-measured RTT to the authority fitness tracker. The measurement
    // itself lives in net/ws.ts (ping stamp echo); this only attaches it to a playerId.
    ws.on('pong', (data: Buffer) => {
      if (data.length !== 8) return; // whenHeard's question, not the keepalive's: nothing new was measured
      const rtt = socketRttMs(ws);
      if (rtt === undefined || !this.player) return;
      this.rttSamples.push(rtt);
      this.line.note(rtt + 2 * (this.inQ?.halfMs ?? 0)); // the harness's slow line (netdelay.ts) holds messages, not pings
      if (this.rttSamples.length >= 60) this.flushRtt();
    });
    ws.on('close', (code: number, reason: Buffer) => {
      // OT3-1063 (finding 032): every close is logged with its code, not only ours.
      const now = Date.now();
      log('info', 'conn.close', closeFields({
        code, reason, serverCode: this.serverCloseCode, pongSilentMs: pongTimeoutSilenceMs(ws),
        state: this.stateAtClose ?? this.state, player: this.player?.name, ip: this.ip,
        hidden: this.hidden, leaving: this.leftDeliberately, now, openedAt: this.openedAt, lastInAt: this.lastInAt,
      }));
      this.cleanup();
    });
  }

  // ---------------------------------------------------------------- sending

  // Every outbound frame leaves through here: the harness delay FIFO sits in front of the
  // socket, and the socket may have closed while a frame waited.
  // Finding 1636: what a login sends goes out uncompressed. A compressed message is ready one or more loop turns
  // later and the next one of that player waits for it; when many arrive at once every turn is somebody else's
  // login, so everybody got the last part of their own only when the last of them was through.
  private plainUntil = Infinity;

  private wsSend(frame: string | Buffer, opts?: { compress: boolean }, mayWait = false): void {
    if (opts === undefined && Date.now() < this.plainUntil) opts = PLAIN;
    if (peerFrameCapture && this.player?.system === true) peerFrameCapture.record(frame); // OT3-745: harness only
    const go = () => { if (this.ws.readyState === this.ws.OPEN) { metrics.bytesOut.inc({}, typeof frame === 'string' ? Buffer.byteLength(frame) : frame.length); this.corkTurn(mayWait);
      if (this.corked && typeof frame !== 'string' && this.turn.add(frame, opts?.compress !== false)) return; // finding 1021
      this.turn.flush();
      this.ws.send(frame, opts ?? {}); } };
    if (this.outQ) this.outQ.push(go);
    else go();
  }

  // OT3-525: the 80-bot one-cell bench had 31 % of server CPU in one write system call per frame
  // per player. A relay fans each incoming message out to everyone in view, so a recipient gets
  // ONE frame per I/O callback but dozens per loop iteration. Cork the socket at its first frame
  // and uncork every corked socket together in this iteration's check phase (setImmediate, which
  // also keeps the poll phase from blocking meanwhile): the frames of every callback of the
  // iteration reach the kernel in ONE writev per socket. ws still frames each message on its own
  // (its sendFrame corks/uncorks around header+payload; nested, so ours holds), so message
  // boundaries, order and bytes are what they were; the added latency is the rest of the loop
  // iteration. [limits].coalesceWrites=false turns it off.
  // Finding 1021: the frames of the turn wait in `turn` and reach the corked socket as one chunk (net/turnwriter.ts).
  private sock(): Socket | undefined {
    return (this.ws as unknown as { _socket?: Socket })._socket;
  }

  private corkTurn(mayWait: boolean): void {
    if (this.corked && this.waits && !(mayWait && this.calm())) { this.waits = false; this.uncorkSoon(); }
    if (this.corked || this.ctx.config.limits.coalesceWrites === false) return;
    const s = this.sock();
    if (!s || s.destroyed || s.writableEnded) return;
    s.cork();
    this.corked = true;
    this.corkBase = s.writableLength;
    const gather = this.ctx.config.limits.crowdWriteMs ?? 0;
    if (gather > 0 && mayWait && this.ctx.roster.count >= CROWD_WRITE_FROM && this.calm() && !this.turn.compressing) { // what is being compressed may be one that cannot wait
      this.waits = true;
      crowdConns.push(this);
      if (crowdConns.length === 1) guardedTimeout('uncork_crowd', uncorkCrowd, gather);
    } else this.uncorkSoon();
  }

  private uncorkSoon(): void {
    corkedConns.push(this);
    if (corkedConns.length === 1) guardedImmediate('uncork', uncorkAll);
  }

  private calm(): boolean {
    const p = this.player, since = Date.now() - ARMED_MS;
    return p !== undefined && p.system !== true && this.armedAt < since && (p.lastHurtAt ?? 0) < since;
  }

  /** @internal uncorkAll only. */
  uncorkTurn(): void {
    this.corked = this.waits = false;
    this.turn.flush();
    const s = this.sock();
    if (s && s.writableCorked > 0) s.uncork();
    const lossy = this.corkLossy;
    this.corkLossy = [];
    // Same rule as an uncorked lossy write: in flight only if it did not go straight to the
    // kernel. A corked write has not started, so no callback has fired yet (`done` guards it).
    if (lossy.length > 0 && this.ws.bufferedAmount > 0) {
      for (const r of lossy) if (!r.done && !r.waiting) { r.waiting = true; this.inflight++; }
    }
  }

  private sendText(json: string): void {
    if (this.ws.readyState === this.ws.OPEN) this.wsSend(json);
  }

  sendEvent(name: string, body: JsLike): void {
    if (this.ws.readyState !== this.ws.OPEN) return;
    // OT3-81: a custom record travels once, ahead of the first event that mentions it.
    if (this.player && name !== 'RecordsSync' && name !== 'RecordCreateAck') this.ctx.m7.deliverRecords(this.player, body);
    if (name === 'ActorDeath') { // finding 2688
      const now = Date.now();
      this.fallen = this.fallen.filter((d) => now - d.at < FALLEN_MS);
      this.fallen.push({ body, at: now });
      for (const [k, f] of this.held) if (f.readUInt16LE(0) === MSG_ACTOR_MOVE_BATCH) this.held.set(k, withoutBlow(f, body));
    }
    // OT3-452: a shared() body is encoded once per fan-out; only the envelope is per recipient.
    this.wsSend(packEnvelope(MSG_EVENT, ++this.outSeq, eventPayload(name, body)), undefined, MAY_WAIT.has(name));
  }

  private behindSaidAt = 0;

  // Bytes `ws` is holding for this client because it has not read them yet. Read through a
  // seam: a real socket drains too fast to hold a backlog on demand, so tests substitute a
  // reader (returning undefined falls back to the socket). Never set in production.
  static bufferedAmountReader?: (conn: Connection) => number | undefined;

  get bufferedBytes(): number {
    const stubbed = Connection.bufferedAmountReader?.(this);
    if (stubbed !== undefined) return stubbed;
    // While corked, this turn's own frames sit in the socket on their way to the kernel in one
    // write; they are not a backlog (uncorked they would already be gone). Count only what was
    // there before the cork plus what ws itself is holding.
    if (this.corked) {
      const s = this.sock();
      if (s) return Math.max(0, this.ws.bufferedAmount - Math.max(0, s.writableLength - this.corkBase));
    }
    return this.ws.bufferedAmount;
  }

  // What the hard limit judges. Uncorked, the same as bufferedBytes. Corked with a real backlog
  // under it, this turn's frames will queue behind that backlog rather than reach the kernel, so
  // they count too (a client that stopped reading cannot hide a turn's worth past the limit);
  // corked over a draining socket, they would have gone straight out and do not.
  private get hardBufferedBytes(): number {
    const backlog = this.bufferedBytes;
    if (!this.corked || backlog === 0 || Connection.bufferedAmountReader?.(this) !== undefined) return backlog;
    return Math.max(backlog, this.ws.bufferedAmount + this.turn.bytes);
  }

  // Returns FALSE when the frame was shed (or the socket is gone). Callers that track what
  // a recipient has already seen MUST honour this: recording a shed pose as delivered leaves
  // that recipient stale until the sender happens to move again, which for someone standing
  // still is forever.
  sendBinary(type: number, payload: Buffer): boolean {
    return this.sendBinaryFrame(type, packEnvelope(type, nextBroadcastSeq(), payload));
  }

  // The lossy binary family draws its envelope seq from the server-global broadcast
  // counter, NOT this connection's outSeq: that is what lets one serialized frame serve
  // every recipient of a broadcast. See nextBroadcastSeq for why the client's stale-drop
  // still holds.
  sendBinaryFrame(type: number, frame: Buffer): boolean {
    if (this.ws.readyState !== this.ws.OPEN) return false;
    // Binary frames are already compact and mostly incompressible (packed poses/floats), so
    // per-message deflate buys nothing on them — but permessage-deflate allocates a ~256 KB
    // zlib context PER SOCKET, which is ~19 MB at 64 players. Skipping it is a memory fix
    // that happens to shave a little latency too.
    if (LOSSY[type] === undefined) {
      this.wsSend(frame, { compress: false });
      return true;
    }
    // LATEST STATE WINS. Poses (0x0101), actor batches (0x0200) and own-body corrections
    // (0x0103) are the only stale-tolerant traffic on the wire: a client that is behind wants
    // the newest pose, not every pose in order. So each stream keeps at most ONE frame queued
    // for this client: while an earlier lossy frame is still being written (or the buffer is
    // over the soft limit) a new one is folded into the pending one by entity (mergeLossy),
    // and the pending set goes out when the write completes. Session- and event-tier frames
    // (chat, journal, object ops, admin) never wait here and never drop -- losing one loses
    // state, not a frame -- and keep their order among themselves.
    const { maxBufferedBytes, maxBufferedBytesHard } = this.ctx.config.limits;
    const buffered = this.bufferedBytes;
    // A cell entry lands nine cell docs at once (sendCellStateAround); for ~2 s after
    // one, a full buffer is that burst draining, not a reader that has stopped.
    const entering = Date.now() - (this.player?.cellStateBurstAt ?? 0) < 2000;
    // A HIDDEN TAB IS IDLE, NOT GONE (#210/#183). A background tab reads slowly or not at all,
    // and BACKLOG sent it through a reconnect for nothing: its lossy streams are already held
    // to one frame each, so what fills the buffer is reliable state it will read when shown.
    // ponytail: a fixed 4x memory backstop; a per-client byte cap if hidden tabs grow it.
    // Finding 1877: NOR IS THE SIMULATOR. What every player is, carries and has done goes to it, all at once when it starts into
    // a full world: more than the 1 MB of one reader's pictures. Cut, it dials again and gets the same again. One that has
    // really stopped is found by its silence (the ping, the silent-peer restart); this is the last stop for our memory.
    const sim = this.player?.system === true;
    const hard = sim ? Math.max(maxBufferedBytesHard, PEER_MAX_BUFFERED) : this.hidden ? maxBufferedBytesHard * 4 : maxBufferedBytesHard;
    const hardBuffered = this.corked && buffered > 0 ? this.hardBufferedBytes : buffered;
    if (sim && hardBuffered > maxBufferedBytesHard && Date.now() - this.behindSaidAt > 10_000) {
      this.behindSaidAt = Date.now();
      log('warn', 'simpeer.reading_behind', { buffered: hardBuffered, limit: hard });
    }
    if (hardBuffered > hard && !entering) {
      log('info', 'conn.backpressure_drop', { ip: this.ip, player: this.player?.name, buffered: hardBuffered, hidden: this.hidden });
      this.disconnect('BACKLOG', 'outbound buffer overflow (client is not reading)');
      return false;
    }
    if (this.held.size === 0 && this.inflight === 0 && !this.hidden && buffered <= maxBufferedBytes) {
      this.sendLossy(frame, type !== MSG_PLAYER_STATE_BATCH);
      return true;
    }
    const key = type === MSG_ACTOR_MOVE_BATCH ? `${type}:${frame.readUInt32LE(6)}` : String(type);
    if (type === MSG_ACTOR_MOVE_BATCH) for (const d of this.fallen) if (Date.now() - d.at < FALLEN_MS) frame = withoutBlow(frame, d.body); // finding 2688
    const prev = this.held.get(key);
    // True is the honest answer (callers mark the pose delivered): the pending frame's entities
    // ride in the merged one, or a newer pose of theirs does. OT3-725: a fold is counted by what
    // it cost, not as a drop per fold. Folding two frames of DIFFERENT players (a near watcher
    // gets one relayNow frame per mover) or a newer pose over an older one of the same player
    // loses nothing the receiver needs; only entities cut by the 255 cap are dropped.
    if (prev) {
      const tally = { superseded: 0, lost: 0 };
      // Not for a hidden tab: its frame waits for minutes, and that old a blow is nothing to show.
      this.held.set(key, mergeLossy(prev, frame, tally, !this.hidden));
      const kind = LOSSY_KIND[type]!;
      if (tally.superseded > 0) metrics.lossyCoalesced.inc({ kind }, tally.superseded);
      if (tally.lost > 0) metrics.backpressureDropped.inc({ kind }, tally.lost);
    } else this.held.set(key, frame);
    this.armFlush();
    return true;
  }

  private sendLossy(frame: Buffer, mayWait = false): void {
    if (peerFrameCapture && this.player?.system === true) peerFrameCapture.record(frame); // OT3-745: harness only
    const go = () => {
      if (this.ws.readyState !== this.ws.OPEN) return;
      // In flight only if it did NOT go straight to the kernel: on a draining socket the write
      // completes inside send(), nothing waits, and back-to-back frames all go out (a burst
      // of peer frames is still every frame). The callback always runs later (next tick).
      const rec = { waiting: false, done: false };
      metrics.bytesOut.inc({}, frame.length);
      this.corkTurn(mayWait);
      const done = (): void => {
        rec.done = true;
        if (rec.waiting && --this.inflight === 0) this.flushHeld();
      };
      if (!this.corked || !this.turn.add(frame, false, done)) { this.turn.flush(); this.ws.send(frame, { compress: false }, done); }
      // OT3-525: corked over a draining socket, the write is decided at the uncork (uncorkTurn).
      // Corked over a backlog it cannot go straight out: in flight now, so the rest of this turn's
      // lossy frames fold into `held` (latest wins) instead of piling up behind it.
      if (this.corked) {
        if (this.bufferedBytes > 0) { rec.waiting = true; this.inflight++; } else this.corkLossy.push(rec);
      } else if (this.ws.bufferedAmount > 0) {
        rec.waiting = true;
        this.inflight++;
      }
    };
    // Frames waiting in the harness delay FIFO are on the emulated wire, not in our buffer:
    // they do not count as in flight until the socket has them.
    if (this.outQ) this.outQ.push(go);
    else go();
  }

  // The write completed (or the poll fired): send every pending frame, oldest seq first so the
  // client's movement-family stale-drop (one cursor across all three types) keeps them all.
  private flushHeld(): void {
    clearTimeout(this.heldTimer);
    this.heldTimer = undefined;
    if (this.held.size === 0 || this.inflight > 0 || this.hidden || this.state === 'CLOSED') return;
    if (this.bufferedBytes > this.ctx.config.limits.maxBufferedBytes) {
      this.armFlush();
      return;
    }
    const frames = [...this.held.values()].sort((a, b) => (a.readUInt32LE(2) - b.readUInt32LE(2)) | 0); // | 0: the count comes round (finding 2673)
    this.held.clear();
    for (const f of frames) this.sendLossy(f);
  }

  // A write in flight flushes on completion; with none (over the soft limit), poll.
  private armFlush(): void {
    if (this.inflight > 0 || this.hidden || this.heldTimer) return;
    this.heldTimer = guardedTimeout('held_frames', () => this.flushHeld(), 50);
    this.heldTimer.unref();
  }

  // Refuse a connection at setup (bad engine hash / bad content). Identical to disconnect()
  // for a human, but a SYSTEM peer refused here is a misconfiguration that will refuse the
  // same way every time — so the supervisor is told to stop trying rather than respawning a
  // ~360 MB process forever while players sit with frozen NPCs and nothing explains why.
  private refuseSetup(code: 'BAD_ENGINE' | 'BAD_CONTENT' | 'BAD_PROTO', detail: string): void {
    // OT3-502: a REMOTE peer (another host) refused here is that host's misconfiguration, not a
    // reason to stop the peers this process runs.
    if (this.isSystem && !this.remoteCandidate()) {
      this.ctx.simPeers?.disablePermanently(`${code}: ${detail}`);
    }
    this.disconnect(code, detail);
  }

  /** OT3-503: tell the client to redial another layer (`/w/<layer>`), then close. A redirect is
   *  a deliberate departure: no resume ticket is parked here (it would only be refused there). */
  redirect(wsPath: string, reason: string): void {
    if (this.state === 'CLOSED') return;
    log('info', 'conn.redirect', { ip: this.ip, wsPath, player: this.player?.name });
    this.leftDeliberately = true;
    this.sendText(redirectMsg(wsPath, reason));
    this.disconnect('REDIRECT', reason);
  }

  disconnect(code: DisconnectCode, detail: string, extra?: { recovering?: boolean }): void {
    if (this.state === 'CLOSED') return;
    log('info', 'conn.disconnect', { ip: this.ip, code, detail, player: this.player?.name });
    this.serverCloseCode = code;
    this.closeCounted = true;
    metrics.disconnects.inc({ code });
    this.sendText(disconnectMsg(code, code === 'BANNED' ? banDetail(detail, this.ctx.config.moderation.appealContact) : detail, extra));
    this.cleanup();
    // Behind the disconnect frame on the harness FIFO (backlog 339): a synchronous close
    // overtook the delayed frame and the client only ever saw the close code.
    const close = () => { this.turn.flush(); this.ws.close(1000, code); };
    if (this.outQ) this.outQ.push(close); else close();
  }

  // Idempotent teardown shared by disconnect() and abrupt socket close. Synchronous so a
  // superseding login sees the roster slot freed before it claims the account.
  private flushRtt(): void {
    const a = this.rttSamples.sort((x, y) => x - y);
    this.rttSamples = [];
    if (a.length === 0) return;
    const at = (p: number): number => Math.round(a[Math.min(a.length - 1, Math.floor(p * a.length))]!);
    log('info', 'net.rtt', { player: this.player?.name, n: a.length, p50: at(0.5), p95: at(0.95), max: at(1) });
  }

  private cleanup(): void {
    if (this.state === 'CLOSED') return;
    this.stateAtClose = this.state;
    this.state = 'CLOSED';
    this.flushRtt();
    clearTimeout(this.heldTimer);
    this.held.clear();
    // A client that just drops the socket never goes through disconnect(); without this
    // the disconnect total would only ever see server-initiated closes.
    if (!this.closeCounted) {
      this.closeCounted = true;
      metrics.disconnects.inc({ code: 'CLIENT_CLOSE' });
    }
    clearTimeout(this.helloTimer);
    clearTimeout(this.landedTimer);
    clearTimeout(this.systemAuthTimer);
    clearTimeout(this.refusedCellTimer);
    clearTimeout(this.shedMoveTimer);
    clearTimeout(this.ackTimer);
    clearTimeout(this.replayTimer);
    // Finding 1443: not applied, so the page says them again. After an Exit (PlayerLeaving) too, and never released there:
    // the first one is about a cell the page has not named, so it would be refused as out of reach and count as said, and
    // `oseq` would pass every one behind it, also those the browser keeps for the next login. All or nothing: like a tab closed on the dead line.
    this.heldReplay = undefined;
    this.ctx.sessions.remove(this.sessionToken); // Phase B: no linking after the socket dies
    if (this.contentHeld) this.ctx.content.release();
    if (this.engineHeld) this.ctx.engine.release();
    if (this.player) {
      // Logout flush: capture the freshest position explicitly (the roster entry is
      // about to go away) and write the doc. Only players with an existing doc are
      // touched — a connect/quit without any state must not fabricate an empty snapshot.
      const { charId, cellKey, pose } = this.player;
      const player = this.player;
      const fell = this.ctx.players.getCached(charId)?.deathWait?.untold === true; // finding 2600
      // Finding 568: whatever one step of a leave trips over, the others run: a character that stayed on the
      // roster (or whose cells stayed held) for ever is worse, and a throw here ended the world for everybody.
      const step = (name: string, fn: () => void): void => guarded(`leave_${name}`, fn)();
      if (player.inWorld) step('clock', () => this.ctx.m7.noteClockSeen(player)); // finding 748: before the record below goes out of the cache
      if (player.inWorld) step('corprus', () => this.ctx.m7.noteCorprusSeen(player)); // finding 2678
      if (this.ctx.players.getCached(charId)) {
        step('parked', () => this.ctx.world.endParked(player)); // finding 2513
        step('settle', () => {
        // OT3-278: what the raise bucket has refilled since the last declaration is paid out
        // before the doc is written (a held-back honest burst; playerstate.ts).
        settlePendingStats(this.ctx.stateCtx, player);
        judgeHeldStatRaises(this.ctx.stateCtx, player, true); // finding 191
        settleHeldInventory(this.ctx.stateCtx, player); // OT3-278: what the inventory budget refilled
        settleHeldReputation(this.ctx.stateCtx, player); // OT3-1063 (finding 043)
        });
        const credit = this.player.pendingAcquired;
        const openIn = new Set((player.openTakes ?? []).flatMap((o) => (o.undo && o.cell !== undefined ? [o.cell] : [])));
        step('save', () => this.ctx.players.update(charId, (doc) => {
          if (cellKey && pose) doc.position = { cellKey, x: pose.x, y: pose.y, z: pose.z };
          // WHAT WAS PICKED UP IN THE LAST TWO SECONDS. The take was a server transaction (the
          // container lost it) but the character's own declaration is a 2 s diff that never
          // came: the item was destroyed, not duped. The per-event credit knows; fold it in.
          if (credit && credit.size > 0) {
            const inv = (doc.inventory ??= []);
            for (const [id, reported] of credit) {
              const n = reported - ledgerOfTakes(this.player!, id); // finding 1500: a take on its way credits the record when it lands
              if (n <= 0) continue;
              const have = inv.find((i) => i.id === id);
              if (have) have.n += n; else inv.push({ id, n });
            }
            credit.clear(); // finding 557: in the pack now; the write below adds what is still here
          }
          // OT3-1063 (finding 098): a server give (party-credited stage item) no declaration showed.
          // Only when something is owed: an unconditional `??= []` wrote inventory: [] onto every
          // doc that had none at each logout (OT3-1587, caught by the upgrade rehearsal).
          const owed = this.player!.owedGives?.length ? foldOwedGives(this.player!, (doc.inventory ??= []), this.lastInAt) : [];
          delete this.player!.owedGives;
          if (owed.length > 0) {
            doc.gives = listMore(doc.gives, owed); // finding 1381: as gives, not as the server's count
            log('info', 'state.owed_give_folded', { player: this.player!.name, items: owed.map((g) => g.id) });
          }
          const raised = pendingRaises(this.player!, this.lastInAt);
          if (raised.length > 0) { doc.raises = listMore(doc.raises, raised); forgetRaises(this.player!); }
          lawTalkLeft(doc, this.lastInAt, Date.now(), this.ctx.quests.arrestStands(this.player!)); // findings 1440, 1534
          if (this.leftForGood()) doc.exited = true; // finding 2780
          // Finding 915: a pickup whose item the client never showed did not happen.
          delete doc.openTakes;
          const takes = closeTakes(this.player!, () => (doc.inventory ??= []), doc);
          const undone = undoneTakes(charId);
          if (undone) doc.undoneTakes = undone; else delete doc.undoneTakes; // finding 1559: the server may restart before the page is back
          if (takes.back.length > 0) markServerInv(doc, takes.back);
          if (takes.back.length + takes.undone.length > 0)
            log('info', 'state.open_takes_closed', { player: this.player!.name, back: takes.back, undone: takes.undone });
        }));
        // Finding 1500: what lies there again and the record that no longer calls it open, in one write: a server killed between
        // the two had it neither on the ground nor in the pack, for good.
        player.takesClosed = true; // whatever the save did: from here on nothing of this session is to come (WorldState.goldInTrade)
        step('undone', () => this.ctx.world.commitUndone(player, openIn));
        this.ctx.track?.(this.ctx.players.flushKey(charId));
      }
      // ...and FORGET it, but ONLY IF NOBODY ELSE IS HOLDING IT. get() answers from the cache
      // and never re-reads disk, so a world that stays up kept this snapshot until it
      // restarted and overwrote whatever the player did elsewhere meanwhile — that is why the
      // release exists.
      //
      // The holder guard is not optional. A superseding login loads the new session's doc
      // into the cache and THEN tears this one down (finishAuth: players.claim, then
      // disconnect('SUPERSEDED') -> cleanup, all synchronous), so an unguarded release drops the
      // cache out from under a live session. The store knows who holds the character
      // (PlayerStore.claim, OT3-1063 finding 550). It used to be read off the roster, where the
      // newcomer is not listed yet at this point: every login over an open session was served an
      // empty record. Roster.remove guards the same way for the same reason.
      const heldByAnother = this.ctx.roster.activeForAccount(this.player.accountKey);
      // Presence is cleared (server.ts onPlayerLeftWorld) -- but NOT when this session was
      // superseded by the same account reconnecting, and not for a session that never
      // reached the world at all.
      // IDENTITY, not existence: roster.remove() runs further down, so `heldByAnother` is
      // still THIS session unless somebody else has taken the account.
      const superseded = heldByAnother !== undefined && heldByAnother !== this.player;
      if (this.player.inWorld && !superseded) {
        step('presence', () => this.ctx.onPlayerLeftWorld?.(player.accountKey));
      }
      // An ORDINARY logout releases too: a plain disconnect that never released left a guest's
      // evening in a friend's world to be overwritten by their home world's stale copy the moment
      // they came back (s132).
      this.ctx.track?.(this.ctx.players.releaseCached(charId, this));
      // M8: park a resume ticket BEFORE the roster slot goes, so a reconnect within
      // [login] resumeWindowSec can rejoin in place instead of paying argon2 again.
      // Only in-world sessions get one: there is nothing to resume mid-auth.
      // OT3-322 (M4): ...but not for a DELIBERATE exit (PlayerLeaving). Parked, the token the page
      // holds stayed a live credential for resumeWindowSec after the player had left, readable
      // by whatever ran in that tab next (a single-player mod: mp.getResumeToken).
      // OT3-1063 finding 311: nor for a KICK (the AFK timeout, /kick, an erased account, a peer-crash
      // quarantine). The client treats KICKED as terminal and never resumes, so the ticket was only a
      // live credential (for an account being erased, too) and it held the friend's trade for the grace.
      if (this.leftForGood()) this.ctx.insideBefore.leave(charId); // finding 2780
      const resumable = this.player.inWorld && !this.leftDeliberately && this.serverCloseCode !== 'KICKED'
        && !this.ctx.bans.isAccountBanned(this.player.accountKey);
      if (resumable) {
        this.ctx.resume.park(this.sessionToken, {
          accountKey: this.player.accountKey,
          accountName: this.player.name,
          charId: this.player.charId,
          ...(this.player.cellKey ? { cellKey: this.player.cellKey } : {}),
          ...(this.player.pose ? { pose: this.player.pose } : {}),
          activeAt: Math.max(this.player.lastInputAt ?? 0, this.player.lastActivityAt ?? 0), // finding 1562
          ...(this.serverCloseCode === 'SERVER_FULL' ? { seatUntil: this.seatHad() } : {}), // the valve, at the first placement
          ...(this.player.system || this.player.bot ? { seatUntil: 0 } : {}), // finding 1637: they never had a place
          ...(this.player.system ? { system: true as const } : {}),
          ...(this.player.arenaQuest ? { arenaQuest: true as const } : {}), // finding 2585
        });
      }
      // Phase C: BEFORE roster.remove, so the grace-window timer is armed while the
      // account still resolves; a reconnect inside the window then cancels it and friends
      // never see a flicker.
      step('social', () => this.ctx.social.onLeave(player));
      // OT3-953: a dropped connection that may resume keeps its trade for a grace (trade.ts
      // suspend); a deliberate exit (PlayerLeaving) or a session that cannot resume ends it.
      step('trade', () => {
        if (resumable && player.system !== true) this.ctx.trades?.suspend(player, 'connection_lost');
        else this.ctx.trades?.end(player, 'left');
      });
      step('duel', () => {
        // Finding 2600: whoever has fallen and has not said so lost the duel; it did not end by their leaving.
        if (fell) this.ctx.pvpConsent?.diedInDuel(player.id);
        // Finding 2602: a duel outlasts a short drop, as a trade does.
        if (resumable && player.system !== true) this.ctx.pvpConsent?.suspend(player);
        else this.ctx.pvpConsent?.end(player);
      });
      // OT3-1063 finding 040: a barter whose purse op the client had not sent yet (it waits for the
      // trade's item ops to be answered) is settled by the server, on the merchant's cell lane.
      if (player.system !== true) step('barter', () => this.ctx.world.settleDroppedBarter(player));
      step('busy', () => { this.ctx.busy?.forget(player); this.ctx.stuck?.forget(player); this.ctx.ownWater?.forget(player); }); // OT3-943
      step('movie', () => this.ctx.storyMovies?.left(player.id)); // finding 1306
      // OT3-278: hurt by the peer in the last few seconds = the body stays a while (combatlinger.ts).
      let linger = false;
      step('linger', () => { linger = !superseded && (this.ctx.combatLinger?.begin(player) ?? false); });
      leftInTheAir(player); // finding 2381
      step('roster', () => this.ctx.roster.remove(player, linger));
      // M6: drop every conversation this player held (same teardown as authority).
      if (this.outbox) step('talks', () => this.ctx.quests.noteDroppedTalks(player)); // OT3-278: its replayed result is admitted once
      step('dialogue', () => this.ctx.quests.releaseDialogueLocks(player.id));
      step('story', () => this.ctx.quests.onCharacterLeft(player)); // OT3-278: the peer's story copy of them goes neutral
      if (player.system !== true) step('spawns', () => { this.ctx.world.sweepPrivateSpawns(player.charId); }); // OT3-278: their private spawns go
      // M7: relinquish weather authority and settle any dialog we owed this player an
      // answer for (a pending GUI promise must never outlive the socket).
      step('m7', () => this.ctx.m7.onDisconnect(player.id));
      // M4: relinquish authority (no Revoke — socket is gone) before the cell may flush.
      // NOT gated on cellKey: a peer holds cells via ANCHORS, so one that never sent a cell
      // change of its own still has a footprint to release.
      const wasSimulated = this.player.system === true
        ? this.ctx.roster.inWorld().filter((p) => p.system !== true
          && (p.cellKey === undefined || this.ctx.world.holderOf(p.cellKey) === this.player!.id))
        : [];
      step('authority', () => { this.ctx.world.authorityReleaseEverything(player.id, player.cellKey, false); });
      // THE PEER LEAVING IS ANNOUNCED (backlog 325). SimReady only ever said true, so a
      // client's peer-rules (no fall damage, no drowning, no local spawns) stayed pinned for
      // the whole outage. Tell every human the world is unsimulated; the peer's return sends
      // ready:true again through the join path above.
      if (this.player.system === true) {
        // another peer may still be here: asked PER CELL, so a region whose peer is still up stays ready
        for (const p of wasSimulated) tellSimReady(p, this.ctx.simReady?.(p.cellKey) ?? false); // only the cells it held
      }
      step('cell', () => { if (player.cellKey) this.ctx.world.onCellVacated(player.cellKey); });
      step('hooks', () => { this.ctx.hooks.playerDisconnect({ id: player.id, name: player.name, rank: player.rank }); });
      step('last_seen', () => { this.ctx.accounts.touchLastSeen(player.accountKey); });
    }
    this.onClosed();
  }

  // --------------------------------------------------------------- receiving

  // Label a frame by TYPE only — binary opcode, or the text message's "t" tag. Never any
  // payload: this goes to logs, and the payload can carry chat and player state.
  private frameLabel(data: Buffer, isBinary: boolean, binType: number): string {
    if (isBinary) return 'bin:' + binType;
    const head = data.toString('utf8', 0, Math.min(data.byteLength, 120));
    return 'text:' + (/"t"\s*:\s*"([A-Za-z0-9_]{1,40})"/.exec(head)?.[1] ?? '?');
  }

  private onMessage(data: Buffer, isBinary: boolean): void {
    if (this.state === 'CLOSED') return;
    this.noteStall(Date.now());
    if (this.player && this.player.system !== true) this.ctx.storyMovies?.heard(this.player); // finding 1306: before anything it says is done
    // PlayerMove and ActorMoveBatch frames bypass the general msg bucket, and draw from two
    // SEPARATE movement budgets (bytes still count against bytesPerSec).
    const binType = isBinary && data.byteLength >= 2 ? data.readUInt16LE(0) : -1;
    // THE SIMULATOR IS NOT A PLAYER. It streams every cell it anchors at 20 Hz -- three busy
    // cells is more than a player's byte budget, and a budget breach disconnects: the peer
    // died with RATE, the supervisor restarted it, every cell froze, and it happened again.
    // Post-auth `system` (the Hello claim alone is no exemption, see the internal-error path).
    const authedPeerIn = this.player?.system === true;
    if (authedPeerIn && data.byteLength > PEER_MAX_MSG_BYTES / 2) { // finding 1875: past the whole of it the socket closes
      log('error', 'simpeer.message_near_limit', { bytes: data.byteLength, limit: PEER_MAX_MSG_BYTES, frameType: this.frameLabel(data, isBinary, binType) });
    }
    const bytesVerdict = authedPeerIn ? 'ok' : this.byteBucket.take(data.byteLength);
    if (bytesVerdict === 'over') metrics.rateLimited.inc({ budget: 'bytes_over' }); // OT3-278: handled, counted
    if (bytesVerdict === 'kick') {
      metrics.rateLimited.inc({ budget: 'bytes' });
      log('warn', 'conn.byte_budget_exceeded', {
        ip: this.ip,
        player: this.player?.name,
        frameBytes: data.byteLength,
        frameType: this.frameLabel(data, isBinary, binType),
        limitPerSec: this.ctx.config.limits.bytesPerSec,
        burst: this.ctx.config.limits.bytesBurst,
      });
      this.disconnect('RATE', 'byte rate limit exceeded');
      return;
    }
    // Movement overruns SHED, they do not disconnect. Kicking the actor-authority holder for
    // doing the cell's shared work took the whole cell's NPCs down with it; and an own-pose
    // burst (a hitching or tab-throttled client catching up) is self-correcting, since every
    // pose is absolute. Abuse is still bounded — by bytesPerSec, which does disconnect, and
    // by msgsPerSec for everything that actually carries state.
    if (binType === MSG_ACTOR_MOVE_BATCH || binType === MSG_PLAYER_MOVE || binType === MSG_PLAYER_INPUT) {
      const bucket = binType === MSG_ACTOR_MOVE_BATCH ? this.actorMoveBucket
        : binType === MSG_PLAYER_INPUT ? this.inputBucket : this.moveBucket;
      // The peer's actor stream is exempt like its bytes and msgs: at 20 Hz per held cell
      // a 60/s actor bucket admits three cells and starves the rest (#264).
      if (!(authedPeerIn && binType === MSG_ACTOR_MOVE_BATCH) && !bucket.take(1)) {
        metrics.rateLimited.inc({ budget: binType === MSG_ACTOR_MOVE_BATCH ? 'actor_shed' : binType === MSG_PLAYER_INPUT ? 'input_shed' : 'move_shed' });
        if (binType === MSG_PLAYER_MOVE) this.keepShedMove(data);
        return;
      }
    } else if (!authedPeerIn) {
      // OT3-278 (F5): over the burst a message is still handled (a post-stall backlog is honest);
      // only a sustained overrun disconnects.
      const v = this.msgBucket.take(1);
      if (v === 'over') metrics.rateLimited.inc({ budget: 'msgs_over' });
      if (v === 'kick') {
        metrics.rateLimited.inc({ budget: 'msgs' });
        this.disconnect('RATE', 'message rate limit exceeded');
        return;
      }
    }
    // OT3-278: what this frame makes the server send the peer is recorded under this session.
    const prevInbound = inbound.current;
    inbound.current = this.player && this.player.system !== true && this.player.inWorld
      ? { id: this.player.id, account: this.player.accountKey, name: this.player.name, label: this.frameLabel(data, isBinary, binType) }
      : undefined;
    try {
      if (isBinary) this.onBinary(data);
      else this.onText(data.toString('utf8'));
    } catch (err) {
      if (err instanceof SessionParseError || err instanceof ProtoError) {
        this.disconnect('BAD_PROTO', err.message);
      } else {
        log('error', 'conn.internal_error', { ip: this.ip, error: String(err), system: this.isSystem });
        metrics.protocolErrors.inc({ kind: 'internal_error' });
        // Never drop the world's SIMULATOR over one bad frame: disconnecting the peer freezes
        // every cell it holds until the supervisor restarts it. Log, count, continue.
        // POST-AUTH check: `isSystem` is only the client's Hello claim, so keying the
        // exemption off it let any connection say `system: true` and become immune. A
        // genuinely stuck peer is no use either, so a run of errors still drops it -- the
        // supervisor restart is the better outcome than a peer throwing on every frame.
        const authedPeer = this.player?.system === true;
        this.internalErrors = (this.internalErrors ?? 0) + 1;
        if (!authedPeer || this.internalErrors > 20) this.disconnect('BAD_PROTO', 'internal error');
      }
    } finally {
      inbound.current = prevInbound;
    }
  }

  /** Finding 1634: a player's login waits for its turn (core/loginturns.ts), the simulator's never. Gone meanwhile: nothing
   *  is looked at, so their ticket or token stays good for the next try. */
  private async onTurn(login: () => Promise<void>): Promise<void> {
    if (!this.isSystem) await loginTurn();
    if (this.state === 'HELLO_OK') await login();
  }

  private onText(text: string): void {
    const msg: ClientSessionMsg | null = parseSessionMessage(text);
    if (msg === null) return; // unknown "t": ignored for forward compat within M0
    switch (msg.t) {
      case 'SessionPing': // allowed in any state (RTT/clock display)
        this.sendText(pong(msg.clientTime, Date.now()));
        return;
      case 'MovieStart': // finding 1306
        if (this.player) { this.ctx.busy?.touch(this.player); this.ctx.storyMovies?.start(this.player, msg.video); } // 1906: its own shield, not on top
        return;
      case 'SessionHello':
        this.requireState('CONNECTED', msg.t);
        this.handleHello(msg);
        return;
      case 'SessionRegister':
      case 'SessionLoginRequest':
      case 'SessionLoginTicket': {
        this.requireState('HELLO_OK', msg.t);
        if (this.authing) return; // duplicate auth message while hashing; drop
        this.authing = true;
        const op: AuthOp =
          msg.t === 'SessionRegister' ? 'register' : msg.t === 'SessionLoginRequest' ? 'login' : 'ticket';
        const p = this.onTurn(() => (msg.t === 'SessionRegister'
          ? this.handleRegister(msg)
          : msg.t === 'SessionLoginRequest'
            ? this.handleLogin(msg)
            : this.handleLoginTicket(msg)));
        p.catch((err) => {
          log('error', 'conn.auth_error', { ip: this.ip, error: String(err) });
          this.authFail(op, 'AUTH_FAILED', 'internal auth error');
        });
        return;
      }
      case 'SessionResume':
        this.requireState('HELLO_OK', msg.t);
        if (this.authing) return;
        this.authing = true;
        this.onTurn(() => this.handleResume(msg)).catch((err) => {
          log('error', 'conn.resume_error', { ip: this.ip, error: String(err) });
          this.authFail('resume', 'AUTH_FAILED', 'internal resume error');
        });
        return;
      case 'SessionReady':
        this.requireState('AUTHED', msg.t);
        // Onboarding gate: when the operator requires a profile, a session may not enter
        // the world until email + username are set. The client saw profile.required in
        // Welcome, so hitting this is a client bug or a bypass attempt — refuse, keep the
        // session alive (it can still send ProfileSetup and then Ready again).
        if (this.ctx.config.login.requireProfile && !this.isSystem && this.account
          && (this.account.email === undefined || this.account.username === undefined)) {
          this.sendText(profileResult(false, 'profile-required'));
          return;
        }
        this.handleReady();
        return;
      case 'CharacterCreate': {
        // Valid both at the select screen (AUTHED) and from the in-game hub (IN_WORLD) —
        // playing the new slot is a reconnect either way.
        if (this.state !== 'AUTHED' && this.state !== 'IN_WORLD') {
          this.requireState('AUTHED', msg.t);
          return;
        }
        this.handleCharacterCreate(msg);
        return;
      }
      case 'ProfileSetup':
        if (this.state !== 'AUTHED' && this.state !== 'IN_WORLD') {
          this.requireState('AUTHED', msg.t);
          return;
        }
        this.handleProfileSetup(msg).catch((err) => {
          log('error', 'conn.profile_error', { ip: this.ip, error: String(err) });
          this.sendText(profileResult(false, 'internal'));
        });
        return;
    }
  }

  // Character slots: add a slot. The character NAME is the in-world persona (Morrowind
  // rules: letters/digits/space and friends, like account names) — distinct from the
  // account's unique username. Selection = reconnect (or first Ready) with the new id.
  private handleCharacterCreate(msg: CharacterCreate): void {
    if (!this.account || this.isSystem) return;
    const slots = (): WelcomeCharacter[] =>
      (this.account?.characters ?? []).map(({ id, name, lastPlayedAt }) => ({ id, name, lastPlayedAt }));
    // OT3-570: full first. The name check scans every account's characters, and with all slots
    // taken it was the only work a repeated CharacterCreate did.
    if ((this.account.characters ?? []).length >= MAX_CHARACTERS) {
      this.sendText(characterResult(false, slots(), 'full'));
      return;
    }
    const refused = this.ctx.accounts.characterNameRefusal(msg.name, this.account.name);
    if (refused !== null) {
      this.sendText(characterResult(false, slots(), 'badname', refused));
      return;
    }
    const created = this.ctx.accounts.createCharacter(this.account, msg.name);
    if (created === 'full') {
      this.sendText(characterResult(false, slots(), 'full'));
      return;
    }
    log('info', 'player.character_created', { account: this.account.name, char: created.id, name: msg.name });
    this.sendText(characterResult(true, slots()));
  }

  // Onboarding: validate + store email and the unique public handle. A rename after the fact takes the same op (cooldown applies).
  private async handleProfileSetup(msg: ProfileSetup): Promise<void> {
    if (!this.account || this.isSystem) return;
    if (!validEmail(msg.email)) {
      this.sendText(profileResult(false, 'badformat-email'));
      return;
    }
    const result = await this.ctx.accounts.setUsername(this.account, msg.username);
    if (result !== 'ok') {
      this.sendText(profileResult(false, result === 'badformat' ? 'badformat-username' : result));
      return;
    }
    // OT3-47: an address already on file is kept. ProfileSetup is unverified input, and a
    // session that could repoint the contact address (a stolen ticket, a shared machine)
    // would own every mail sent to it from then on. The opt-in still updates.
    const email = this.account.email ?? msg.email;
    this.ctx.accounts.setEmail(this.account, email, msg.marketingOptIn === true, email === this.account.email && this.account.emailVerified === true);
    // The public handle IS the display name from now on; a session already in the roster
    // updates live so nametags/chat pick it up on the next frame they render it.
    // OT3-297: and everyone already in-world learns it NOW. Clients take a player's name from
    // PlayerJoinWorld/PlayerList only, so without this the nameplate and the player list kept
    // the old name until a reconnect. Same message and audience as the join itself (a join
    // already shows this name to all in-world), so nothing new is revealed; clients treat a
    // PlayerJoinWorld for a known id as a rename (global.lua MP_PlayerJoinWorld).
    if (this.player) this.ctx.roster.renameLive(this.player, this.account.username ?? this.player.name);
    log('info', 'player.profile_set', {
      account: this.account.name, username: this.account.username ?? msg.username,
    });
    this.sendText(profileResult(true));
  }

  // Every auth exit funnels through here (or the success tally in finishAuth), so
  // sum(omwmp_auth_total) by op == attempts that got past the state machine.
  private authFail(op: AuthOp, result: 'AUTH_FAILED' | 'BANNED' | 'RATE', detail: string): void {
    metrics.auth.inc({ op, result });
    // WHICH RUNG OF THE LADDER FAILED. The disconnect log carries only the detail string, and
    // two very different faults share one message: a client that presented a spent ticket and
    // a client that presented no credential at all both end at "this server uses single
    // sign-on". Telling them apart decides whether the ticket handoff or the client's auth
    // ladder is at fault, and without it a real SSO failure could only be guessed at from
    // timing. The metric already knew; the log did not, and the log is what gets read.
    log('warn', 'conn.auth_failed', { ip: this.ip, op, result, detail });
    this.disconnect(result, detail);
  }

  // OT3-278 outbox. The seq is recorded BEFORE the handler runs, in the same doc: a handler that
  // writes 'now' takes it to disk with its own change, and one that writes later takes it with
  // its change too (the whole doc is one row). Refused events count as applied: replaying a
  // refusal would only be refused again.
  // Finding 1508: a running timer's number may wait as its value does (finding 1033), and is acknowledged before it is
  // written: with a number written 'soon' for each, the whole character went to disk every 1.5 s all the same.
  private admitOneShot(name: string, seq: number, body: LTable): boolean {
    const p = this.player!;
    const applied = p.oseqApplied ?? 0;
    const verdict = admitOseq(applied, seq);
    this.scheduleAck();
    if (verdict === 'dup') {
      metrics.outboxEvents.inc({ verdict });
      return false;
    }
    metrics.outboxEvents.inc({ verdict });
    if (verdict === 'gap') log('warn', 'outbox.gap', { player: p.name, name, applied, seq });
    p.oseqApplied = seq;
    this.ctx.players.update(p.charId, (doc) => { doc.oseq = seq; }, name === 'MemberVarUpdate' && this.ctx.quests.timerRuns(p, body) ? 'debounced' : 'soon');
    return true;
  }

  // One cumulative Ack per ACK_DELAY_MS at most, carrying the newest applied seq -- and only
  // once the doc that holds it is WRITTEN: the client forgets an event at its Ack, so an Ack
  // ahead of the disk would lose the event to a crash in between. The seq's own write is a
  // 'soon' one ([persist] progressFlushMs, 1.5 s); past ACK_FORCE_MS the doc is written here.
  private scheduleAck(waited = 0): void {
    if (this.ackTimer) return;
    this.ackTimer = guardedTimeout('outbox_ack', () => {
      this.ackTimer = undefined;
      const p = this.player;
      if (p?.oseqApplied === undefined || this.state !== 'IN_WORLD') return;
      if (this.ctx.players.pressed(p.charId)) {
        if (waited + ACK_DELAY_MS < ACK_FORCE_MS) { this.scheduleAck(waited + ACK_DELAY_MS); return; }
        this.ctx.players.commitKeys([p.charId]);
        if (this.ctx.players.pressed(p.charId)) { this.scheduleAck(0); return; } // the write failed: not yet
      }
      this.sendText(outboxAck(p.oseqApplied));
    }, ACK_DELAY_MS);
    this.ackTimer.unref();
  }

  private requireState(want: SessionState, what: string): void {
    if (this.state !== want) throw new SessionParseError(`${what} not valid in state ${this.state}`);
  }

  private onBinary(data: Buffer): void {
    const envelope = unpackEnvelope(data);
    if (envelope.type !== MSG_EVENT && envelope.type !== MSG_PLAYER_MOVE && envelope.type !== MSG_ACTOR_MOVE_BATCH
      && envelope.type !== MSG_PLAYER_INPUT && envelope.type !== MSG_AVATAR_MOVE_BATCH) {
      log('debug', 'conn.reserved_type_dropped', { ip: this.ip, type: envelope.type });
      metrics.protocolErrors.inc({ kind: 'reserved_type' });
      return;
    }
    if (this.state !== 'IN_WORLD' || !this.player) {
      log('warn', 'conn.binary_before_in_world', { ip: this.ip, state: this.state, type: envelope.type });
      metrics.protocolErrors.inc({ kind: 'binary_before_in_world' });
      return;
    }
    if (envelope.type === MSG_PLAYER_MOVE) {
      this.handleMove(envelope.seq, envelope.payload);
      return;
    }
    if (envelope.type === MSG_ACTOR_MOVE_BATCH) {
      this.ctx.world.handleActorMoveBatch(this.player, envelope.payload);
      if (this.isSystem && envelope.payload.length > 4) this.ctx.notePeerBatch?.(this.player, envelope.payload.readUInt8(4));
      return;
    }
    if (envelope.type === MSG_PLAYER_INPUT) {
      this.handlePlayerInput(envelope.payload);
      return;
    }
    if (envelope.type === MSG_AVATAR_MOVE_BATCH) {
      this.handleAvatarMoveBatch(envelope.payload);
      return;
    }
    this.lastClientSeq = envelope.seq;
    const { name, body } = unpackEvent(envelope.payload);
    let value;
    try {
      value = lserDecode(body, this.player?.system === true ? LSER_MAX_NODES_PEER : LSER_MAX_NODES);
    } catch (err) {
      // Malformed LSER: drop the frame, keep the session (rate limits bound abuse).
      log('warn', 'conn.bad_lser', { ip: this.ip, name, error: err instanceof LserError ? err.code : String(err) });
      metrics.protocolErrors.inc({ kind: 'bad_lser' });
      return;
    }
    if (this.holdForCell(name, value)) return; // finding 1443
    this.onEvent(name, value);
    if (name === 'PlayerCellChange') this.cellHeard(value instanceof Map ? value.get('cellKey') : undefined);
  }

  // Finding 1443: WHAT WAS DONE ON THE DEAD LINE IS SAID AGAIN BEFORE THE PAGE SAYS WHERE IT STANDS. The outbox replays right
  // behind Ready, the cell comes a frame or more later, and the server still has the cell of the session before (or none, after a
  // new login): a thing put into a chest behind a door was "out of reach", in no chest and gone from the pack. So the first
  // stamped event about a cell this session is not known to see waits for the cell, and with it, in order, every stamped one
  // after it and what says or changes the pack and the things around (HELD_BEHIND). All else goes through at once: chat,
  // blows, the answers somebody waits for. A page on its way to its saved place says no cell and no position until it
  // is there (bootquiet.lua, 30 s at most), and a slow one is frozen on top of that: so the wait is long, and only its
  // end judges by the old cell. Stamps are looked at on release: if the line dies again, the page still has them.
  private cellTold = false;
  private heldReplay: { name: string; value: LValue | undefined }[] | undefined;
  private replayTimer?: NodeJS.Timeout;
  private holdForCell(name: string, value: LValue | undefined): boolean {
    if (this.cellTold || this.isSystem || name === 'PlayerCellChange' || name === 'ClientVisibility') return false;
    const stamped = value instanceof Map && value.has(OSEQ_KEY);
    if (this.heldReplay && !stamped && !HELD_BEHIND.has(name)) return false;
    if (!this.heldReplay) {
      if (!this.outbox || !stamped) return false;
      const cellKey = value.get('cellKey');
      if (typeof cellKey !== 'string' || cellsVisible(this.player!.cellKey, cellKey)) return false;
      if (name === 'MemberVarUpdate' && value.has('key')) return false; // finding 1162: judged without a cell, and wanted early
      this.heldReplay = [];
      this.replayTimer = guardedTimeout('held_replay', () => this.releaseHeld(), HELD_REPLAY_MS);
      this.replayTimer.unref();
    }
    this.heldReplay.push({ name, value });
    if (this.heldReplay.length >= MAX_HELD_REPLAY) this.releaseHeld();
    return true;
  }
  /** The page said where it stands; a cell the server has not taken (yet: retryRefusedCell) is no answer. */
  private cellHeard(said: LValue | undefined): void {
    if (this.player?.cellKey !== undefined && this.player.cellKey === said) this.releaseHeld();
  }
  private releaseHeld(): void {
    if (this.cellTold) return;
    this.cellTold = true;
    clearTimeout(this.replayTimer);
    const held = this.heldReplay;
    this.heldReplay = undefined;
    if (!held) return;
    if (this.player) {
      this.player.replayFrom = Date.now(); // what counts "the first minute back" counts it from here
      if (this.player.replaysUntil !== undefined) this.player.replaysUntil = Date.now() + REPLAY_NOTE_MS;
      log('info', 'outbox.held_for_cell', { player: this.player.name, cellKey: this.player.cellKey ?? null, events: held.length, ms: Date.now() - (this.player.joinedWorldAt ?? Date.now()) });
    }
    for (const h of held) {
      if (this.state !== 'IN_WORLD' || !this.player) return;
      this.onEvent(h.name, h.value);
    }
  }

  private onEvent(name: string, value: LValue | undefined): void {
    if (!this.player) return;
    // OT3-278 outbox: a stamped one-shot is applied once, in order. A replay of one already
    // applied (its ack was lost with the connection) is acknowledged again and dropped.
    if (this.outbox && value instanceof Map && value.has(OSEQ_KEY)) {
      const stamp = value.get(OSEQ_KEY);
      value.delete(OSEQ_KEY);
      if (validOseq(stamp) && !this.admitOneShot(name, stamp, value)) return;
      if (validOseq(stamp) && (name === 'ContainerOpRequest' || name === 'ObjectTakeRequest')) stampMove(value, stamp); // finding 2515
    }
    if (name === 'PlayerCellChange') {
      this.handleCellChange(value);
      return;
    }
    if (name === 'ClientVisibility') {
      const hidden = value instanceof Map ? value.get('hidden') : undefined;
      if (typeof hidden === 'boolean' && !this.isSystem) this.setHidden(hidden);
      return;
    }
    // No AdminCommand event any more. Operator commands enter through ONE door, the
    // dashboard's POST /admin/api/command (server.ts runCommand -> Admin.exec); a client
    // cannot ask for them. The in-game admin window that sent this is gone with it.
    // OT3-278: UiBusy is renewed by a timer now, so it is not presence; its edges are (busy.ts).
    if (!this.isSystem && USER_ACTIVITY_EVENTS.has(name) && name !== 'UiBusy') {
      this.player.lastActivityAt = Date.now(); // OT3-90/105
      this.ctx.busy?.touch(this.player);
    }
    if (this.ctx.m7.handleEvent(this.player, name, value)) return; // M7 family
    if (this.ctx.trades?.handleEvent(this.player, name, value)) return; // OT3-177
    if (this.ctx.mail?.handleEvent(this.player, name, value)) return; // OT3-650
    if (this.ctx.pvpConsent?.handleEvent(this.player, name, value)) return; // OT3-163
    if (!this.isSystem && name === 'UiBusy' && value instanceof Map && value.get('kind') !== 'loading') this.ctx.quests.pardonedWindow(this.player, value.get('busy') === true);
    if (!this.isSystem && this.ctx.busy?.handleEvent(this.player, name, value)) return; // OT3-105
    if (!this.isSystem && this.ctx.downed?.handleEvent(this.player, name, value)) return; // OT3-294
    if (!this.isSystem && this.ctx.stuck?.handleEvent(this.player, name, value)) return; // OT3-647
    if (this.ctx.ownWater?.handleEvent(this.player, name, value)) return; // OT3-943
    if (this.ctx.social.handleEvent(this.player, name, value)) return; // Phase C family
    if (this.ctx.quests.handleEvent(this.player, name, value)) return; // M6 family
    if (!this.isSystem && value instanceof Map) this.ctx.world.toFightCell(this.player, name, value); // finding 2533
    if (this.ctx.combat.handleEvent(this.player, name, value)) return; // M5 family
    // OT3-278: a downed (locally dead) player handles no items: take, loot, container and barter
    // ops are refused (their client closes those windows on the down: player.lua deadGuardTick).
    if (!this.isSystem && this.ctx.downed?.isDowned(this.player.id) && DOWNED_ITEM_EVENTS.has(name)) {
      metrics.protocolErrors.inc({ kind: 'downed_item_op' });
      if (name !== 'ObjectSpawnRequest' && name !== 'BarterDone') {
        log('info', 'conn.downed_item_refused', { player: this.player.name, name });
        return;
      }
      log('info', 'conn.downed_item_observed', { player: this.player.name, name });
    }
    if (this.ctx.world.handleEvent(this.player, name, value)) return; // M3/M4 family
    if (name === 'CellsLoaded') {
      // OT3-501: a peer a cluster is being handed to reports the cells it has loaded (system only).
      if (this.isSystem) this.ctx.onCellsLoaded?.(this.player, value);
      return;
    }
    if (name === 'AvatarStatsBatch') {
      // Phase 4A: the peer's avatar bar reports (system-only; forgeries dropped inside).
      handleAvatarStatsBatch(this.ctx.stateCtx, this.player, value);
      return;
    }
    if (name === 'AvatarItemStatesBatch') {
      // Phase 4D: the peer's avatar wear/charge/soul reports (system-only).
      handleAvatarItemStatesBatch(this.ctx.stateCtx, this.player, value);
      return;
    }
    if (name === 'AvatarEffectsBatch') {
      // The peer reports what the world did to each avatar (disease, hostile effects); the
      // owner's client applies it to the body the player sees. System-only, checked inside.
      handleAvatarEffectsBatch(this.ctx.stateCtx, this.player, value);
      return;
    }
    if (name === 'AvatarSkillUse') {
      // Backlog 307: an armour/block skill use on the avatar, for the owner's progression.
      // System-only and rate-limited inside.
      handleAvatarSkillUse(this.ctx.stateCtx, this.player, value);
      return;
    }
    if (name === 'AvatarBlow') {
      // OT3-1093: how the peer's roll went for an avatar's blow; the owner plays the miss cue.
      // System-only and rate-limited inside.
      handleAvatarBlow(this.ctx.stateCtx, this.player, value);
      return;
    }
    if (name === 'AvatarFlash') { // OT3-3667: what a spell shows on a player's body; the simulator that has the body, nobody else
      if (this.player.system === true && this.ctx.isPeer(this.player)) {
        handleAvatarFlash(this.ctx.world.flashes, this.ctx.roster, (p) => this.ctx.stateCtx.peerFor(p.cellKey) === this.player, value instanceof Map ? value : undefined);
      }
      return;
    }
    if (name === 'PlayerCrime') {
      // An avatar committed a crime on the peer (assault, murder). The bounty is the owner's:
      // the increment goes to their client, whose own CrimeUpdate then carries the total.
      // World peer only, same as PlayerArrest: a client cannot make somebody else wanted.
      if (this.player.system !== true || !this.ctx.isPeer(this.player)) {
        log('warn', 'conn.crime_forged', { from: this.player.name, account: this.player.accountKey });
        return;
      }
      const body = value instanceof Map ? value : undefined;
      const idv = body?.get('id'); const bv = body?.get('bounty'); const kv = body?.get('kind'); const fv = body?.get('faction');
      const id = typeof idv === 'number' ? idv : undefined;
      const bounty = typeof bv === 'number' && Number.isFinite(bv) && Math.abs(bv) <= 100_000 ? bv : undefined;
      const target = id !== undefined ? this.ctx.roster.get(id) : undefined;
      if (!target || target.system === true || !target.inWorld || bounty === undefined) return;
      // The victim's faction (backlog 144): the owner's client expels itself from it.
      const faction = typeof fv === 'string' && fv.length > 0 && fv.length <= 64 ? fv : undefined;
      this.ctx.quests.raiseBounty(target, bounty);
      target.peer.sendEvent('PlayerCrime', {
        bounty,
        total: target.bounty ?? bounty, // crime-law F7: the new record; the client applies max(own, total)
        ...(typeof kv === 'string' ? { kind: kv.slice(0, 16) } : {}),
        ...(faction ? { faction } : {}),
      });
      return;
    }
    if (name === 'PlayerLeaving') {
      // A DELIBERATE DEPARTURE ENDS THE SESSION NOW. The page sends this on Exit (and on a
      // character switch or a join) and then navigates away, and until now the server waited
      // for the socket to close to take the character out of the world. Behind a proxy that
      // close can arrive only when the keepalive gives up: on the dev box the character stood
      // in the world for 86 s after Exit, and deleting it from the character screen was
      // refused as "being played right now" the whole time (2026-09-23). Same teardown as a
      // dropped socket (flush, leave the world, park the resume ticket), then close without a
      // disconnect frame: the page is already on its way out and has nothing to show.
      log('info', 'conn.leaving', { player: this.player.name });
      this.leftDeliberately = true; // OT3-322 (M4): no resume ticket for a deliberate exit
      this.cleanup();
      this.turn.flush();
      this.ws.close(1000, 'leaving');
      return;
    }
    if (name === 'PlayerArrest') {
      // A guard reached a wanted avatar on the peer; the owner's client opens the arrest
      // dialogue with its copy of that guard. Only THE world peer may say so -- a client
      // sending this would be forcing a dialogue onto somebody else's screen.
      if (this.player.system !== true || !this.ctx.isPeer(this.player)) {
        log('warn', 'conn.arrest_forged', { from: this.player.name, account: this.player.accountKey });
        return;
      }
      const body = value instanceof Map ? value : undefined;
      const idv = body?.get('id');
      const id = typeof idv === 'number' ? idv : undefined;
      const guard = body?.get('guard');
      const target = id !== undefined ? this.ctx.roster.get(id) : undefined;
      if (!target || target.system === true || !target.inWorld || guard === undefined) return;
      // OT3-294: nobody is arrested while downed or inside a revive's protection window. The
      // peer's guard keeps its pursuit (the engine skips a protected avatar for a NEW pursuit,
      // actors.cpp) and reaches them again once the window is over: normal rules from there.
      if (this.ctx.untouchable?.(target.id)) {
        log('info', 'conn.arrest_dropped_downed', { id: target.id });
        return;
      }
      // Finding 1864: nor is anybody who owes nothing. Two guards saw the crime; the fine was paid to the first, and the second
      // reached the player before the simulator had heard of it. The page takes an arrest for one: "you do not have the 0 gold", jail or a fight.
      if (!((target.bounty ?? 0) > 0)) {
        log('info', 'conn.arrest_dropped_paid', { id: target.id });
        return;
      }
      // #396: the arrest window sends no DialogueLock, and #366 admits a bounty drop only out
      // of a conversation -- so the fine paid there is one, or guards re-arrest forever.
      target.lastDialogueAt = Date.now();
      // #44: the arrest window takes no lock; let the target's "guard now fights me" pass.
      const guardRef = parseObjRef(new Map([['ref', guard]]) as LTable);
      if (guardRef) this.ctx.quests.noteForcedDialogue(guardRef.key, target.id);
      if (guardRef) this.ctx.quests.noteArrest(target, guardRef.key); // economy fix 8
      target.peer.sendEvent('PlayerArrest', { guard: lToJs(guard) as JsLike });
      return;
    }
    if (handleStateEvent(this.ctx.stateCtx, this.player, name, value)) return; // M2 family
    if (name === 'ChargenComplete') {
      // The client's engine reports CharGenState == -1 (race/class/sign done). Until this
      // arrives the slot is provisional and an abandoned creation resets on next entry.
      // Idempotent, and re-reported on every login — which self-migrates pre-flag slots.
      // Creation is over, so this character may be saved from here on. Clearing the flag set
      // at auth is what re-enables persistence — without it the first real session after
      // chargen would also be discarded.
      if (this.player) this.ctx.players.allowSaves(this.player.charId);
      // OT3-9: closed server-side -- the stats creation left must be ones creation can make.
      // Only on the edge out of creation: a finished character re-reports this every login
      // and has levelled past the ceiling legitimately.
      if (this.player?.inChargen === true) {
        this.player.chargenDoneAt = Date.now(); // OT3-1090: the health maximum settles around it
        clampToChargenCeiling(this.ctx.stateCtx, this.player);
      }
      // Creation finished, so the character exists from here on. Until this point no slot was
      // written at all — nothing to reap if the player had quit instead.
      if (this.provisionalCharId !== undefined && this.player) {
        const id = this.provisionalCharId;
        // THE NAME THE PLAYER TYPED, not the slot label. onCharacterNamed already writes the
        // chargen name onto the slot — but it fires on PlayerAppearance, which arrives while
        // the slot is still PROVISIONAL and unwritten, so the rename lands on nothing. By the
        // time the slot exists (here) the appearance has stopped changing, so the diff never
        // re-sends and nothing corrects it: the character stayed "New character" forever.
        const named = this.ctx.players.getCached(this.player.charId)?.appearance?.name;
        const label = (typeof named === 'string' && named.trim() !== '') ? named : this.player.name;
        this.provisionalCharId = undefined;
        this.ctx.track?.(this.ctx.accounts.get(this.player.accountKey).then((account) => {
          if (!account) return;
          const r = this.ctx.accounts.adoptCharacter(account, id, label);
          if (r === 'full') log('warn', 'character.adopt_full', { account: account.name, charId: id });
          else if (typeof r === 'object') log('info', 'character.created', { account: account.name, charId: id });
        }));
      }
      // Finding 1586: also for a slot that was there already (no provisional id): it stayed in creation all session.
      this.creationInProgress = false;
      if (this.player?.inChargen === true) {
        this.player.inChargen = false;
        // NOW AN OCCUPANT of the cell they stand in. authorityEnter skipped them there while in
        // creation (the sanctuary), so the peer's re-claim on the next anchor pass informed
        // nobody: the client kept "no holder", drew the peer's NPCs over its own (s187).
        if (this.player.cellKey) this.ctx.world.authorityEnter(this.player, this.player.cellKey);
        this.ctx.social.onCreationDone(this.player); // finding 589: invites that waited
        this.ctx.onPeerJoined?.(this.player); // finding 1586: their party's world now, not at the next 2 s pass
      }
      const done = this.ctx.accounts.get(this.player.accountKey).then((account) => {
        if (account && this.player) this.ctx.accounts.completeCharacter(account, this.player.charId);
      });
      this.ctx.track?.(done);
      void done;
      return;
    }
    if (name !== 'ChatSend') {
      log('warn', 'conn.unknown_event_dropped', { ip: this.ip, name });
      metrics.protocolErrors.inc({ kind: 'unknown_event' });
      return;
    }
    const onProbation = (this.player.probationUntil ?? 0) > Date.now();
    if (!this.chatBucket.take(1) || (onProbation && !this.probationChatBucket.take(1))) {
      // TELL them. A line that silently vanishes reads as broken chat and gets retyped,
      // which is the one thing that makes a flood worse.
      if (!this.chatWarned) {
        this.chatWarned = true;
        const line = value instanceof Map ? value.get('text') : undefined;
        refuseLine(this.player, onProbation ? msg('srv.chat.rate_probation') : msg('srv.chat.rate'), typeof line === 'string' ? line : '');
        log('warn', 'chat.rate_limited', { ip: this.ip, player: this.player.name });
        metrics.rateLimited.inc({ budget: 'chat' });
      }
      return;
    }
    this.chatWarned = false;
    handleChatSend(
      this.ctx.chatCtx,
      { onChat: (p, t) => this.ctx.hooks.chat({ id: p.id, name: p.name, rank: p.rank }, t) },
      this.player,
      value,
      this.ctx.moderation,
    );
  }

  // Phase 3, 0x0102 PlayerInput: the player's raw intent, forwarded to the world peer.
  //
  // AUTHENTICATED BY CONNECTION IDENTITY — this connection owns exactly one avatar, so an
  // input frame can only ever steer its own. That is a different question from
  // ActorMoveBatch's holder/epoch validation ("may you author this CELL's actors"); do not
  // conflate them. No peer holding the world = the frame is dropped and the client-authored
  // 0x0100 path stays authoritative — that is the DEGRADED MODE, stated as policy: freezing
  // every player to preserve authority during a peer crash would trade a severe outage for
  // a security gain that is worthless while there is no simulator to cheat against.
  private handlePlayerInput(payload: Buffer): void {
    const player = this.player!;
    if (this.isSystem) {
      metrics.playerInputDropped.inc({ reason: 'from_peer' });
      return; // the peer produces poses, never inputs
    }
    if (payload.length !== INPUT_PAYLOAD_BYTES) {
      metrics.playerInputDropped.inc({ reason: 'bad_size' });
      return;
    }
    // THE PAYLOAD'S SEQ, NOT THE ENVELOPE'S. The envelope counter (netmanager.cpp mSeq) is
    // shared by every binary frame the client sends -- poses, inputs, actor batches -- so it
    // runs two to three times ahead of the input counter player.lua stamps into the payload,
    // and the gap grows for the whole session. The peer echoes the PAYLOAD seq as
    // lastInputSeq; teleportPose.seq (the arrival gate below) was armed from the envelope
    // seq, so "lastInputSeq > teleportPose.seq" took minutes to come true after a snap and
    // never did on a 1 fps harness client (s138 / s145 / s162 / s164 / s166 in #105:
    // simpeer.avatar_never_arrived with the avatar standing on the spot). #416.
    const seq = payload.readUInt32LE(0);
    if (player.inputSeq !== undefined && seq <= player.inputSeq) return; // stale/replayed
    player.inputSeq = seq;
    player.lastInputAt = Date.now();
    if ((payload.readUInt8(9) & (8 | 16 | 32)) !== 0) this.armedAt = player.lastInputAt; // finding 1037: attacking, weapon drawn, spell ready
    // OT3-278: movement, strafe, jump or the attack bit = the player is acting (not busy).
    this.ctx.busy?.input(player, payload.readInt8(4) !== 0 || payload.readInt8(5) !== 0 || (payload.readUInt8(9) & (4 | 8)) !== 0);
    // OT3-204: EVERY PEER THAT LOADS THE PLAYER'S SURROUNDINGS DRIVES AN AVATAR OF THEM. Near a
    // region border the 3x3 is loaded by both peers, and a creature on the far side fights the
    // far peer's avatar: fed no input it stood frozen where the player crossed, so the creature
    // chased a statue and arrived at the border without its fight. Only the owner's poses and
    // reports are accepted (avatarOwner); the others' avatars exist to be fought and followed.
    const peers = this.peersNear(player.cellKey);
    if (peers.length === 0) {
      metrics.playerInputDropped.inc({ reason: 'no_peer' });
      return; // degraded mode; see above
    }
    metrics.playerInputForwarded.inc();
    const frame = packEnvelope(MSG_PLAYER_INPUT, nextInputSeq(), packInputForward(player.id, payload));
    for (const peer of peers) peer.peer.sendBinaryFrame(MSG_PLAYER_INPUT, frame);
  }

  private peersNear(cellKey?: string): Player[] {
    if (this.ctx.peersNear) return this.ctx.peersNear(cellKey);
    const peer = this.ctx.peerFor(cellKey);
    return peer ? [peer] : [];
  }

  private static readonly INPUT_ACTIVE_MS = PEER_POSE_FRESH_MS; // poses: the SHORT window (players.ts); bars/items keep INPUT_DRIVING_MS

  // Phase 3, 0x0105 AvatarMoveBatch: the authoritative result, from the WORLD PEER ONLY.
  // A client sending this is forging other players' movement — refused and counted, the
  // negative control mirroring omwmp_actor_batch_rejected_total{reason="not_holder"}.
  private handleAvatarMoveBatch(payload: Buffer): void {
    const sender = this.player!;
    if (sender.system !== true) {
      metrics.avatarBatchRejected.inc({ reason: 'not_peer' });
      log('warn', 'conn.avatar_batch_forged', { from: sender.name, account: sender.accountKey });
      return;
    }
    if (!this.ctx.isPeer(sender)) {
      // A second system peer (an operator's, a leftover) must not author poses beside the
      // world peer -- last-writer-wins per frame is visible jitter. Counted, not fatal.
      metrics.avatarBatchRejected.inc({ reason: 'not_world_peer' });
      return;
    }
    // THE WOW MODEL: the client owns its position and the avatar stands where the client put it
    // (handleMove forwards each accepted pose to the peer). The peer's stream describes that
    // same spot a few frames late, so it must not become anyone's canonical pose.
    if (this.ctx.config.limits.clientAuthority) return;
    let entries;
    try {
      entries = unpackAvatarMoveBatch(payload);
    } catch {
      metrics.avatarBatchRejected.inc({ reason: 'malformed' });
      return;
    }
    const now = Date.now();
    // THE BODY FOR EVERYONE ELSE (global.lua POSE_OBSERVER_BIT): an entry with flag bit 7 is the
    // avatar where it stands now, sent just before the seq-matched entry for the same player. That
    // one stays the owner's reconcile pair; this one is what the world sees -- ~50 ms+ fresher.
    const bodies = new Map<number, AvatarMoveEntry['pose']>();
    for (const e of entries) {
      if ((e.pose.flags & POSE_OBSERVER_BIT) !== 0) bodies.set(e.id, { ...e.pose, flags: e.pose.flags & ~POSE_OBSERVER_BIT });
    }
    for (const e of entries) {
      if ((e.pose.flags & POSE_OBSERVER_BIT) !== 0) continue;
      const p = this.ctx.roster.get(e.id);
      if (!p || p.system === true || !p.inWorld) continue;
      // OT3-859: a downed body is pinned where it went down (see handleMove): not even the
      // peer's copy of it moves the pose everyone renders the body at.
      if (this.ctx.downed?.isDowned(p.id)) continue;
      // OT3-204: ONE AUTHOR PER AVATAR. Every peer near a border drives an avatar of the player
      // (peersNear); only the region peer that owns the player's cell is canonical. The other's
      // pose is a few frames apart and would make the player jitter between two bodies.
      if (this.ctx.peerFor(p.cellKey) !== sender) {
        metrics.avatarBatchRejected.inc({ reason: 'not_region_peer' });
        continue;
      }
      // ONLY a player actually driving the input tier is ruled by the peer's pose. A client
      // that sends no PlayerInput (an old client, a protocol bot, a browser mid-outage) has
      // an avatar with no input, which coasts to a stop -- accepting its pose here would
      // freeze that player in place for every observer while their real 0x0100 moves are
      // gated off as "peer-fresh". Measured by s42: soak bots pinned at spawn, divergence
      // 286 units and never reconverging. Stale input => that entry is ignored and the
      // client-authored path stays canonical for that player, per-player degraded mode.
      if (p.lastInputAt === undefined || now - p.lastInputAt > Connection.INPUT_ACTIVE_MS) continue;
      // Teleport grace: the avatar follows a cell change via the relay, so after one the
      // peer's stream keeps reporting the OLD position for a while -- and applying it
      // would snap the player right back (the s51 bounce loop, s22's corpse-pinning). The
      // gate is POSITIONAL, not timed: entries are dropped until the avatar's stream shows
      // up within 512 units of where the client said it landed. A timer raced the peer's
      // real catch-up and lost under load; if the avatar never arrives, the client simply
      // keeps its own authority -- which is the correct degraded state anyway.
      if (p.teleportPose !== undefined) {
        const dx = e.pose.x - p.teleportPose.x, dy = e.pose.y - p.teleportPose.y, dz = e.pose.z - p.teleportPose.z;
        const arrived = dx * dx + dy * dy + dz * dz <= 512 * 512 && e.lastInputSeq > p.teleportPose.seq;
        if (!arrived) {
          if (now - p.teleportPose.at > 30_000) {
            log('warn', 'simpeer.avatar_never_arrived', {
              id: p.id, name: p.name, note: 'avatar did not reach the teleport target; client keeps pose authority',
              // Which half of "arrived" is missing: the body is elsewhere, or the client has
              // sent no input since the teleport (s138 / #100 / #183).
              distance: Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz)), poseSeq: e.lastInputSeq, teleportSeq: p.teleportPose.seq,
              inputSeq: p.inputSeq ?? null, inputAgoMs: p.lastInputAt === undefined ? null : now - p.lastInputAt });
            p.teleportPose = { ...p.teleportPose, at: now }; // re-arm the warn, keep gating
          }
          continue;
        }
        // THE AVATAR ARRIVED AT THE DOOR; THE PLAYER DID NOT WAIT FOR IT. A cold cell load on
        // the peer takes seconds, the client walks on meanwhile (client-authoritative behind
        // this gate), and the avatar -- which keeps only the LATEST input -- spawns at the
        // doorway having replayed none of that walk. Accepting it now hard-snaps the owner
        // back past SNAP_DIST to the door. So the body goes to the player instead, the same
        // follow-teleport a cell change sends, and the gate re-arms on that spot.
        // Not a free teleport: once per cross-cell move, same cell (a cell change clears
        // this gate), and no farther from the door than walking could have carried them in
        // the time since it -- the same poses the server already relayed to everyone.
        const tp = p.teleportPose;
        const here = p.pose;
        if (tp.rebase === true && here && p.cellKey) {
          const d2 = (here.x - e.pose.x) ** 2 + (here.y - e.pose.y) ** 2 + (here.z - e.pose.z) ** 2;
          const walked = Math.hypot(here.x - tp.x, here.y - tp.y, here.z - tp.z);
          const reach = Math.min(REBASE_MAX, REBASE_SPEED * (now - (tp.armedAt ?? tp.at)) / 1000);
          if (d2 > SNAP_DIST * SNAP_DIST && walked <= reach) {
            p.teleportPose = { x: here.x, y: here.y, z: here.z, at: now, seq: p.inputSeq ?? 0, armedAt: now };
            this.ctx.peerFor(p.cellKey)?.peer.sendEvent('PlayerCellChange',
              { id: p.id, cellKey: p.cellKey, x: here.x, y: here.y, z: here.z });
            log('info', 'simpeer.avatar_rebased', { id: p.id, name: p.name, dist: Math.round(Math.sqrt(d2)), walked: Math.round(walked) });
            continue;
          }
        }
        p.teleportPose = undefined;
      }
      // The peer's answer IS the canonical pose: it feeds the same broadcaster that fans
      // remote poses out to everyone (0x0101), so other players render the authoritative
      // result with no second channel. The owner additionally gets a PlayerStateBatch with
      // lastInputSeq to reconcile against (MoveBroadcaster tick).
      // The first avatar pose per player, once per session: when a client reports being
      // snapped somewhere wrong, this is the record of what the peer actually streamed.
      if (p.avatarPoseLogged !== true) {
        p.avatarPoseLogged = true;
        log('info', 'simpeer.avatar_first_pose', {
          id: e.id, name: p.name, x: Math.round(e.pose.x), y: Math.round(e.pose.y),
          z: Math.round(e.pose.z), lastInputSeq: e.lastInputSeq });
      }
      acceptPeerPose(p, bodies.get(e.id) ?? e.pose);
      p.peerPoseAt = now;
      p.lastInputSeq = e.lastInputSeq;
      p.statePose = { ...e.pose, flags: p.pose!.flags }; // the edge bits acceptPeerPose carried over
      // The plausibility envelope (handleMove) measures client moves against moveAnchor,
      // which only accepted CLIENT moves refreshed -- so the first client move after a peer
      // outage was judged against wherever the client last authored, possibly long ago and
      // far away. The canonical pose is the honest baseline.
      p.moveAnchor = { x: p.pose!.x, y: p.pose!.y, z: p.pose!.z, at: now };
    }
  }

  // The page's tab went to the background or came back (play/index.html -> player.lua).
  private setHidden(hidden: boolean): void {
    if (this.hidden === hidden) return;
    this.hidden = hidden;
    const player = this.player!;
    this.ctx.busy?.setHidden(player, hidden); // OT3-278: a hidden tab is busy, then away
    log('info', 'conn.visibility', { player: player.name, hidden });
    if (!hidden) {
      this.flushHeld(); // the newest state of every stream, once
      return;
    }
    // IDLE: the avatar stands where it was. A hidden tab's engine barely ticks, so its last pose
    // may be mid-stride (run bit, walk speed) and every observer's puppet would run on the spot
    // until it came back. Same pose, motion cleared, through the normal accepted-pose paths.
    if (!player.pose) return;
    player.pose = { ...player.pose, flags: player.pose.flags & ~(1 | 4 | 8), animVel: 0 };
    player.poseVersion++;
    this.ctx.relayPose?.(player);
    if (this.ctx.config.limits.clientAuthority && player.inChargen !== true) {
      const frame = packEnvelope(MSG_PLAYER_MOVE_BATCH, nextBroadcastSeq(), packMoveBatch([{ id: player.id, pose: player.pose }]));
      for (const peer of this.peersNear(player.cellKey)) peer.peer.sendBinaryFrame(MSG_PLAYER_MOVE_BATCH, frame);
    }
  }

  /** Finding 2789: the first message after a stall (STALL_GAP_MS), by this server's clock alone: from here on the way is
   *  reckoned from the last pose and the last word before it. However long it was: past four seconds the first late pose
   *  became the new baseline, and the rest of the way counted as made in one window. */
  private handledAt = Date.now();
  private noteStall(now: number): void {
    const before = this.handledAt, p = this.player;
    this.handledAt = now;
    if (!p?.pose || !p.moveAnchor || this.isSystem || now - before <= STALL_GAP_MS) return;
    if (this.inBurst(p, now)) return; // a line that comes back often halts once more: the first stall's reckoning stands
    p.moveAnchor = { x: p.pose.x, y: p.pose.y, z: p.pose.z, at: before };
    p.burstAt = now;
  }

  /** The poses of the stall are still coming in. */
  private inBurst(player: Player, now: number): boolean {
    return player.burstAt !== undefined && player.burstAt <= now && now - player.burstAt < BURST_MS;
  }

  /** Finding 2789: OVER THE BUDGET, THE LAST POSE STILL COUNTS. A pose is said when something changed, so whoever ran on in a
   *  stall and then stood still stayed, for everybody else, where the budget had run out. */
  private shedMove?: Buffer;
  private shedMoveTimer?: NodeJS.Timeout;
  private keepShedMove(data: Buffer): void {
    this.shedMove = data;
    this.shedMoveTimer ??= guardedTimeout('shed_move', () => {
      this.shedMoveTimer = undefined;
      const last = this.shedMove;
      this.shedMove = undefined;
      if (last && this.state === 'IN_WORLD') this.onMessage(last, true); // a newer one was taken since: dropped as stale
    }, SHED_MOVE_MS);
    this.shedMoveTimer.unref?.();
  }

  // 0x0100 PlayerMove: stale-seq drop, bounds sanity, store latest pose.
  private handleMove(seq: number, payload: Buffer): void {
    const player = this.player!;
    if (seq <= player.moveSeq) return; // stale or replayed frame
    // OT3-859: A DOWNED BODY STAYS WHERE IT WENT DOWN. core/downed.ts keeps the revive spot (the
    // marker, the prompt's and the range check's origin) at the pose accepted at the down; the
    // poses a dead client sends after it (its death animation's root motion slid A ~95 u in 4 s
    // in s221, 349d6da7) moved the body everyone else is shown -- a late viewer's puppet, the
    // peer's placed avatar -- away from that spot, and nothing bounds what a modified client
    // sends while it lies there. So nothing moves it: the frame is consumed and dropped until
    // the down ends (revive stands the player up AT the spot; a respawn teleports).
    if (!this.isSystem && this.ctx.downed?.isDowned(player.id)) {
      player.moveSeq = seq;
      // Finding 371: ...except straight down: a body downed in the air falls to the ground.
      if (this.ctx.downed.fell(player, unpackMove(payload))) this.ctx.relayPose?.(player);
      return;
    }
    // Phase 3: while the PEER's pose stream is fresh, the peer's answer is the canonical
    // pose and the client's claim must not interleave with it — two writers at different
    // rates is visible jitter for every observer. The frame is still consumed (seq
    // bookkeeping), so the moment the peer goes quiet (>300 ms) the very next client frame
    // is authoritative again: the degraded mode needs no switchover signal.
    if (player.peerPoseAt !== undefined && Date.now() - player.peerPoseAt <= PEER_POSE_FRESH_MS) {
      player.moveSeq = seq;
      return;
    }
    // OT3-1063 finding 314: the client is in a cell the server refused (the cell-load cap): its
    // coordinates are another room's. Consumed and dropped, never taken under the old cell.
    if (player.cellRefusedTo !== undefined && !this.isSystem) {
      player.moveSeq = seq;
      const at = unpackMove(payload);
      this.refusedCellBody?.set('x', at.x).set('y', at.y).set('z', at.z); // finding 807: where they are taken
      return;
    }
    const pose = unpackMove(payload);
    if (
      !Number.isFinite(pose.x) || !Number.isFinite(pose.y) || !Number.isFinite(pose.z) ||
      Math.abs(pose.x) > MAX_ABS_COORD || Math.abs(pose.y) > MAX_ABS_COORD || Math.abs(pose.z) > MAX_ABS_COORD
    ) {
      log('warn', 'conn.move_out_of_bounds', { ip: this.ip, player: player.name, x: pose.x, y: pose.y, z: pose.z });
      refusals.refuse(player, 'move_bounds', 'out_of_world', { client: false }); // OT3-278
      return;
    }
    // Phase 3.6 plausibility envelope. The client authors its own position (the engine
    // simulates locally), so this cannot PROVE honesty — it bounds how far a modified
    // client can travel per unit time before the server notices and counts it. Deliberately
    // generous: Morrowind has legitimate fast movement (levitate, slowfall, 100 Speed +
    // Boots of Blinding Speed), and a false positive on a real player is worse than a
    // cheat that has to move at merely-absurd speed. Same-cell only — a cell change IS a
    // teleport by design (doors, travel, recall).
    const now = Date.now();
    const anchor = player.moveAnchor;
    // Finding 2078: the clock was set back since: reckoned from now, or no time would have passed for as long as the step.
    if (anchor !== undefined && anchor.at > now) anchor.at = now;
    // MEASURED OVER A WINDOW, NOT BETWEEN FRAMES.
    //
    // Frame spacing is ARRIVAL spacing, and a stalled connection delivers a burst: per-frame
    // that is an ordinary distance over a near-zero dt, i.e. an enormous apparent speed for a
    // player who did nothing but have bad wifi. While this only counted, that was noise in a
    // log; now that the lobby ACTS on it, it would be a rubber-band on the wrong person.
    //
    // Over a fixed window the same burst is just the distance actually covered in that window.
    // A frame arriving inside the window is still accepted and relayed — it simply does not
    // produce a verdict, because there is not yet enough elapsed time to form one.
    // UNDER THE WOW MODEL THE ENVELOPE IS THE GATE. The client owns its position, so a move no
    // legitimate movement produces is refused: the pose stays where it was validated and the
    // client is handed that spot back (a PlayerStateBatch at its newest input seq, which its
    // reconcile treats as a correction). A frame inside the window is held to what the whole
    // window allows (2400 units), so a burst after a stall passes and a warp does not.
    // ponytail: one generous speed bound (12000 u/s, past Icarian Flight); per-stat speed,
    // jump height and the peer-side wall ray when a cheat makes them worth the false positives
    // they would cost honest players.
    // OT3-278 (F4), finding 2789: the poses of a stall (noteStall) hold the anchor, so dt is real time.
    const inBurst = this.inBurst(player, now);
    if (this.ctx.config.limits.clientAuthority && anchor !== undefined && !this.isSystem) {
      const el = Math.max(now - anchor.at, MOVE_WINDOW_MS) / 1000;
      const horiz = Math.hypot(pose.x - anchor.x, pose.y - anchor.y);
      const vert = Math.abs(pose.z - anchor.z);
      const dist = Math.hypot(horiz, vert);
      if (el < 5 && (horiz > MAX_PLAUSIBLE_SPEED * el || vert > MAX_PLAUSIBLE_VSPEED * el)) {
        player.moveSeq = seq;
        metrics.implausibleMoves.inc();
        // OT3-278: a correction with a reason; an anomaly only when it repeats.
        const r = player.moveRefusals && now - player.moveRefusals.at < 10_000 ? player.moveRefusals : { at: now, n: 0 };
        r.n++;
        player.moveRefusals = r;
        if (r.n >= MOVE_ANOMALY_RUN) this.ctx.moderation.noteAnomaly(player.accountKey, 'move');
        refusals.refuse(player, 'move_speed', 'faster_than_the_engine_moves', { client: r.n === 1, detail: { speed: Math.round(dist / el) } });
        log('warn', 'conn.move_refused', { player: player.name, speed: Math.round(dist / el), dt: Math.round(el * 1000) });
        player.peer.sendBinaryFrame(MSG_PLAYER_STATE_BATCH, packEnvelope(MSG_PLAYER_STATE_BATCH, nextBroadcastSeq(),
          packPlayerStateBatch([{ id: player.id, lastInputSeq: player.inputSeq ?? 0,
            pose: { ...(player.pose ?? pose), x: anchor.x, y: anchor.y, z: anchor.z } }])));
        return;
      }
    }
    if (anchor !== undefined && !this.isSystem && now - anchor.at >= MOVE_WINDOW_MS && !inBurst) {
      const dt = (now - anchor.at) / 1000;
      const dist = Math.hypot(pose.x - anchor.x, pose.y - anchor.y, pose.z - anchor.z);
      const speed = Math.max(Math.hypot(pose.x - anchor.x, pose.y - anchor.y) / dt,
        Math.abs(pose.z - anchor.z) / dt * (MAX_PLAUSIBLE_SPEED / MAX_PLAUSIBLE_VSPEED));
      // Units/second. Vanilla sprint is ~600; levitate + fortify speed reaches a few
      // thousand. 12000 is beyond anything the engine produces without console commands.
      // dt < 5: a longer gap is a load screen or an AFK, where displacement says nothing.
      if (speed > MAX_PLAUSIBLE_SPEED && dt < 5) {
        const run = (player.implausibleRun ?? 0) + 1;
        player.implausibleRun = run;
        metrics.implausibleMoves.inc();
        this.ctx.moderation.noteAnomaly(player.accountKey, 'move');
        log('warn', 'conn.move_implausible', {
          player: player.name, account: player.accountKey,
          speed: Math.round(speed), dt: Math.round(dt * 1000), run,
        });
        // (Under the WoW model the gate above already refused this; this is the replay
        // model's signal.)
      } else {
        player.implausibleRun = 0;
      }
      player.moveAnchor = { x: pose.x, y: pose.y, z: pose.z, at: now };
    } else if (anchor === undefined) {
      player.moveAnchor = { x: pose.x, y: pose.y, z: pose.z, at: now };
    }
    // OT3-580: a declared displacement is movement for the presence rule (busy.ts moved()).
    if (!this.isSystem && player.pose) this.ctx.busy?.moved(player, Math.hypot(pose.x - player.pose.x, pose.y - player.pose.y, pose.z - player.pose.z));
    player.moveSeq = seq;
    player.pose = pose;
    player.poseVersion++;
    this.ctx.relayPose?.(player);
    // The peer hears every accepted move AT ONCE, as a one-entry move batch (a message it
    // already decodes): the broadcaster only sends it players near where it is parked, and
    // the avatar has to stand where its owner is for NPCs to fight and see them there.
    if (this.ctx.config.limits.clientAuthority && !this.isSystem && player.inChargen !== true) {
      const frame = packEnvelope(MSG_PLAYER_MOVE_BATCH, nextBroadcastSeq(), packMoveBatch([{ id: player.id, pose }]));
      for (const peer of this.peersNear(player.cellKey)) peer.peer.sendBinaryFrame(MSG_PLAYER_MOVE_BATCH, frame);
    }
  }

  // PlayerCellChange for every visible occupant, to `player` alone (join, and each arrival).
  private sendVisibleOccupants(player: Player): void {
    // A JOINING SIM PEER GETS EVERY PLAYER'S CELL, not the 3x3 of its own. It has no cellKey at
    // join (its first PlayerCellChange comes after), so the viewer rule gave it nobody, and the
    // live relay only tells it about a player's NEXT cell change. The peer spawns an avatar
    // only once it knows the player's cell (global.lua spawnPuppet: "no cell means no spawn"),
    // so a player already standing in the world when the peer came up (a late or restarted
    // peer) had no avatar until they next changed cell: no bar reports, no SelfStats (s222:
    // 300 s of "the peer reports our bars" on a player who stood still). Every peer already
    // hears every cell change live (viewersAndPeers); this is the same set at join.
    if (player.system === true) {
      for (const p of this.ctx.roster.humansInWorld()) {
        if (p.id === player.id || p.cellKey === undefined || !p.pose) continue; // never a fabricated (0,0,0)
        const phase = this.ctx.world.avatarPhaseKey(p, p.cellKey); // OT3-207: as the live relay tags it
        player.peer.sendEvent('PlayerCellChange', phase === undefined
          ? { id: p.id, cellKey: p.cellKey, x: p.pose.x, y: p.pose.y, z: p.pose.z }
          : { id: p.id, cellKey: p.cellKey, x: p.pose.x, y: p.pose.y, z: p.pose.z, phase, ...this.ctx.world.besideField(p, p.cellKey) });
      }
      this.ctx.downed?.syncTo(player);
      return;
    }
    // OT3-509: the 3x3 from the interest index, not a walk of the whole roster per arrival.
    const near: Player[] = [];
    if (player.cellKey !== undefined) this.ctx.roster.interest.near(player.cellKey, (p) => near.push(p));
    const seen = near.filter((p) => p.id !== player.id && p.system !== true && cellsVisible(p.cellKey, player.cellKey));
    const shown = this.ctx.crowdView?.shownOf(player, seen); // finding 2290
    for (const p of near) {
      // Same rule as the live fan-out: never hand a joiner the SIM PEER's position, or their
      // very first act in the world is to spawn a puppet of the server's simulator.
      if (p.id === player.id || !cellsVisible(p.cellKey, player.cellKey) || p.system === true) continue;
      // NEVER FABRICATE A POSITION. This used to fall back to (0,0,0) for a player the server
      // had no pose for, and on the SIM PEER a PlayerCellChange is not advice -- it TELEPORTS
      // that player's avatar to the coordinates given. A peer joining to replace a dead one
      // was therefore handed the origin for everyone and moved their bodies there:
      // "[mp] avatar #2 follow-teleport to (0,0,0)". The avatar then streams authoritative
      // poses from the middle of the world, so the owner is dragged off too.
      //
      // A player whose pose is genuinely unknown is announced on their next move instead,
      // which is what happened before this sync existed at all.
      if (!p.pose) continue;
      sendBars(this.ctx.players, player, p); // finding 2289: first, the copy is built with them
      // Finding 2290: past the display cap or the radius no copy is made that nothing would move or take away. How they
      // look is told all the same: their first pose, when they are shown, brings neither.
      if (!shown || shown.has(p.id)) {
        player.peer.sendEvent('PlayerCellChange',
          { id: p.id, cellKey: p.cellKey, x: p.pose.x, y: p.pose.y, z: p.pose.z });
        this.ctx.crowdView?.noteTold(player, p);
      } // the others are introduced with their first pose (server.ts moveBroadcaster)
      sendLooks(this.ctx.players, player, p); // OT3-59: and how they look
    }
    this.ctx.downed?.syncTo(player); // OT3-294: who is lying downed where they now stand
  }

  // PlayerCellChange {cellKey, x, y, z}: update occupancy, refresh (or synthesize) the
  // stored pose at the new position so players who never send PlayerMove (standing still
  // after a teleport) still appear in batches, then relay to ALL in-world players with
  // the sender's id added (everyone must know who entered/left their bubble).
  private readonly scriptJumps: number[] = []; // OT3-349: accepted script-explained jumps (scriptJumpExplains)
  private readonly voidResets: number[] = []; // finding 154: accepted void resets (voidResetExplains)
  private cellFloodLogged = false;

  /** OT3-578: may this player name `cellKey`? (handleCellChange: refused keys are dropped.) */
  private cellKeyAdmitted(player: Player, cellKey: string): boolean {
    const links = this.ctx.doorLinks?.();
    const ext = parseExterior(cellKey);
    if (ext && links) {
      const inRange = links.exteriorInRange(ext.x, ext.y);
      if (inRange === false) {
        refusals.refuse(player, 'cell_key', 'off_the_map', { detail: { cellKey } });
        log('warn', 'conn.cell_off_map', { player: player.name, account: player.accountKey, cellKey });
        return false;
      }
      if (inRange === true) return true;
    }
    if (links?.knows(cellKey)) return true;
    const budget = this.ctx.inventedCells ??= new Map();
    let mine = budget.get(player.accountKey);
    if (mine?.has(cellKey)) return true;
    const cap = links ? MAX_UNKNOWN_CELLS_PER_ACCOUNT : MAX_CELLS_PER_ACCOUNT;
    if ((mine?.size ?? 0) >= cap) {
      if (!this.cellFloodLogged) {
        this.cellFloodLogged = true;
        refusals.refuse(player, 'cell_flood', 'too_many_cells', { detail: { cells: mine?.size ?? 0 } }); // OT3-278
        log('warn', 'conn.cell_flood', { ip: this.ip, player: player.name, account: player.accountKey, cells: mine?.size ?? 0 });
      }
      return false;
    }
    if (!mine) budget.set(player.accountKey, mine = new Set());
    mine.add(cellKey);
    return true;
  }

  /** OT3-278: true = refuse this load-type cell change (over the per-10 s cap); kicks a session
   *  that keeps at it. Walking into an adjacent (visible) exterior is never a load.
   *
   *  OT3-1063 (finding 042): ONLY A CELL NOT SEEN IN THE WINDOW IS A LOAD. Every change counted
   *  before, so a player bouncing through one door (a pursuer shaken off, a friend's door game:
   *  turn, activate, a cached room in well under a second) reached 8 in 10 s, and the refused
   *  change left the client in the new room while the server and the peer kept the old one: its
   *  moves judged in the wrong room, its hits and takes refused there, until the next door. What
   *  the cap protects is the shared peer, and a room the player has just left or entered is one
   *  the peer has just had. So a change back into such a cell is a hop: it costs nothing against
   *  `cellLoadsPer10s`, and hops of any kind are bounded at twice that cap (a modified client
   *  bouncing two rooms as fast as it can send). New cells stay at the cap: an honest player
   *  reaches a new room only by walking to its door. */
  private cellLoadRefused(player: Player, from: string, to: string): boolean {
    const cap = this.ctx.config.limits.cellLoadsPer10s;
    if (!(cap > 0)) return false;
    if (parseExterior(from) !== null && parseExterior(to) !== null && cellsVisible(from, to)) return false;
    const now = Date.now();
    const loads = (player.cellLoads ?? []).filter((t) => inLast(t, now, 10_000));
    player.cellLoads = loads;
    const hops = (player.cellHops ?? []).filter((t) => inLast(t, now, 10_000));
    player.cellHops = hops;
    const seen = player.cellsSeen ??= new Map();
    for (const [k, t] of seen) if (!inLast(t, now, 10_000)) seen.delete(k);
    const revisit = seen.has(to);
    if (hops.length < cap * 2 && (revisit || loads.length < cap)) {
      if (!revisit) loads.push(now);
      hops.push(now);
      seen.set(from, now);
      seen.set(to, now);
      return false;
    }
    const refusals = (player.cellLoadRefusals ?? []).filter((t) => inLast(t, now, 60_000));
    refusals.push(now);
    player.cellLoadRefusals = refusals;
    metrics.cellLoadRefused.inc();
    this.ctx.moderation.noteAnomaly(player.accountKey, 'cell_load_flood');
    if (refusals.length === 1 || refusals.length % 10 === 0) {
      log('warn', 'conn.cell_load_flood', { player: player.name, account: player.accountKey, from, to, inLast10s: loads.length, hopsLast10s: hops.length, cap, refusedLastMin: refusals.length });
    }
    const kick = this.ctx.config.limits.cellLoadKickAfter;
    if (kick > 0 && refusals.length > kick) this.disconnect('RATE', 'cell change rate limit exceeded');
    return true;
  }

  /** OT3-1063 finding 807: A REFUSED CELL CHANGE IS ONLY LATE. The client stands in the new room and says
   *  so once, so a refusal for good left the server (and the body on the peer) in the old one until the next
   *  door: moves dropped, the room's NPCs frozen. The same declaration is taken when the cap next has
   *  room, at the spot the dropped moves have reached; a cell change accepted before that ends it. The
   *  peer still loads no more than the cap. */
  private refusedCellBody?: LTable;
  private retryRefusedCell(player: Player, cellKey: string, body: LTable): void {
    this.refusedCellBody = new Map(body) as LTable;
    clearTimeout(this.refusedCellTimer);
    const cap = this.ctx.config.limits.cellLoadsPer10s;
    const full = (player.cellHops?.length ?? 0) >= cap * 2 ? player.cellHops! : player.cellLoads ?? [];
    this.refusedCellTimer = guardedTimeout('refused_cell', () => {
      const again = this.refusedCellBody;
      this.refusedCellBody = undefined;
      if (again && this.state === 'IN_WORLD' && player.cellRefusedTo === cellKey) { this.handleCellChange(again); this.cellHeard(again.get('cellKey')); }
    }, Math.max(0, (full[0] ?? 0) + 10_000 - Date.now()) + 20);
    this.refusedCellTimer.unref?.();
  }

  /** OT3-388 (decision OT3-426), OBSERVE mode: a load-type cell change to a cell the origin has no
   *  door to (door-links.json), with nothing behind it that moves a player legitimately, is counted
   *  (omwmp_refused_total{check="door_link"}) and let through. Cells the table does not know (mods)
   *  and walking between visible exteriors are never judged. */
  private observeDoorLink(player: Player, from: string, to: string, script?: LValue): void {
    if (this.ctx.config.limits.doorLinkCheck !== 'observe' || this.ctx.config.limits.harness) return;
    if (parseExterior(from) !== null && parseExterior(to) !== null && cellsVisible(from, to)) return;
    const links = this.ctx.doorLinks?.();
    if (!links || links.verdict(from, to) !== 'unlinked') return;
    const now = Date.now();
    const recent = (t: number | undefined, ms = 10_000) => t !== undefined && now - t <= ms;
    const explained = recent(player.lastCastAt) || recent(player.lastDialogueAt, 60_000) || this.ctx.quests.holdsDialogue(player.id)
      || recent(player.resurrectedAt, 15_000) || recent(player.respawnAt, 15_000) || recent(player.joinedWorldAt, 15_000)
      || (player.inChargen === true) || (player.serverMove !== undefined && now - player.serverMove.at <= 10_000)
      // OT3-1063 (finding 016): a script moved the player (PlayerCellChange.script, the engine's own
      // note, OT3-349): a Propylon index's warp_* PositionCell, between chambers no door joins.
      || scriptMoveListed(script, this.ctx.world.moveScripts?.())
      // Finding 155: the jail screen's release at the closest PrisonMarker in ANOTHER cell (an
      // arrest indoors or in Vivec, released in Ebonheart), after an arrest window read for over
      // a minute: the accepted bounty drop explains it, once, as it does a same-cell one (153).
      || sentenceExplains(player, now);
    if (explained) return;
    refusals.refuse(player, 'door_link', 'observed', { client: false, detail: { from, to } });
  }

  private declaredHere?: { x: number; y: number; z: number; at: number }; // finding 2816: the last place declared on this connection
  private landedTimer?: NodeJS.Timeout;
  private handleCellChange(body: LValue | undefined): void {
    const player = this.player!;
    this.shedMove = undefined; // finding 2789: a pose kept back is one of the room they have just left
    const cellKey = body instanceof Map ? body.get('cellKey') : undefined;
    const x = body instanceof Map ? body.get('x') : undefined;
    const y = body instanceof Map ? body.get('y') : undefined;
    const z = body instanceof Map ? body.get('z') : undefined;
    // Finding 025: a Recall or an Intervention of the player (the engine left the followers
    // behind). Only ever makes the peer carry fewer followers, so it is taken as said.
    const alone = !this.isSystem && body instanceof Map && body.get('alone') === true;
    // OT3-2696: it was an Intervention: whoever sees them arrive sees the light around them.
    const light = alone && body.get('light') === true;
    // Finding 1881: a load door that leads a few steps on in the same room (a hatch). Only makes the peer carry the followers.
    const hatch = !this.isSystem && body instanceof Map && body.get('door') === true && player.cellKey === cellKey;
    if (
      typeof cellKey !== 'string' || cellKey.length === 0 || cellKey.length > 128 ||
      typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number' ||
      !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) ||
      Math.abs(x) > MAX_ABS_COORD || Math.abs(y) > MAX_ABS_COORD || Math.abs(z) > MAX_ABS_COORD
    ) {
      log('warn', 'conn.bad_cell_change', { ip: this.ip, player: player.name });
      return;
    }

    // HOW MANY CELLS ONE ACCOUNT MAY INVENT (OT3-578).
    //
    // Each distinct key costs memory that is never reclaimed: an authority Cell (its epoch is
    // monotonic per cell, so it is kept) and cached CellDocs for it and, for an exterior, its
    // eight neighbours. That trade was priced against "every cell any player entered", i.e.
    // bounded by the size of the map, so a key the map does not have must not be free:
    //  - an exterior outside the content's grid (door-links.json's exterior span plus a margin
    //    of sea) is refused outright: nobody can stand there, and the peer is never anchored
    //    off the map;
    //  - a key the content knows (a door goes to or from it), or an exterior inside the grid,
    //    costs nothing: the map bounds those;
    //  - anything else (mod content, or no table at all) is counted per ACCOUNT, not per
    //    session: the old per-session cap of 4096 was cleared by a reconnect.
    if (!this.isSystem && !this.cellKeyAdmitted(player, cellKey)) return;
    // OT3-704: THE FIRST PLACEMENT OF AN ENTRY READY COULD NOT JUDGE (no cell then). If it would
    // load a new grid on a busy peer, the session goes back to the SERVER_FULL queue before it is
    // placed: nobody has seen it (a player is invisible until this message), no position is
    // written, and the resume ticket cleanup() parks carries no cell, so the redial is judged
    // again from scratch. The valve was asked only at Ready before, so a burst of new characters
    // that placed themselves in far cells (the spread100 soak) was never judged at all.
    if (this.admitAtPlacement) {
      this.admitAtPlacement = false;
      const busy = player.bot ? undefined : this.ctx.simAdmit?.(cellKey, player.rank, player);
      if (busy !== undefined) { this.refundQueued(); this.disconnect('SERVER_FULL', busy); return; }
    }
    const oldCell = player.cellKey;
    // #361: A SAME-CELL JUMP IS A TELEPORT THE CLIENT DECLARED (player.lua sends one for any
    // >256 u frame), and the peer moves the ruling body there. The legitimate ones leave a
    // trace the server saw seconds earlier: a cast (Recall, Intervention), an animated door,
    // a conversation (guild guide), a respawn, the join itself, chargen. None of those and
    // more than 1024 u is a modified client walking through walls: refused, the avatar stays.
    // Interior->interior changes are NOT bounded here: a load door emits no signal and its
    // coordinates are unrelated across cells, so that case stays a count (farTravel).
    if (!this.isSystem && !this.ctx.config.limits.harness && oldCell === cellKey && player.pose) {
      const dx = x - player.pose.x, dy = y - player.pose.y, dz = z - player.pose.z;
      if (dx * dx + dy * dy + dz * dz > SAME_CELL_JUMP * SAME_CELL_JUMP) {
        const now = Date.now();
        const recent = (t: number | undefined, ms = 5_000) => t !== undefined && now - t <= ms;
        // A STREAM OF DECLARATIONS IS MOTION, NOT A TELEPORT. Anything faster than 256 u a frame
        // declares every frame (Icarian Flight, a hitch mid-sprint), and between two of them the
        // peer's avatar -- which does not fly -- overwrites player.pose, so the next frame was
        // judged against a body thousands of units back and every later one against the same
        // stuck spot: 81 refusals and cell_jump anomalies from one honest flyer in two flights
        // (prod 2026-10-20). So a hop is also measured from the last ACCEPTED declaration, at a
        // speed the engine can produce. A jump from standing (nothing declared for 5 s) is
        // judged exactly as before.
        const last = player.lastDeclared;
        const sinceLast = last === undefined ? Infinity : now - last.at;
        const fromLast = last === undefined ? Infinity : Math.hypot(x - last.x, y - last.y, z - last.z);
        const moving = sinceLast <= 5_000 && fromLast <= SAME_CELL_JUMP + MAX_PLAUSIBLE_SPEED * sinceLast / 1000;
        const explained = moving || (player.inChargen === true && isChargenArea(cellKey)) || recent(player.lastCastAt) || recent(player.lastDoorAt)
          // Travel (silt strider, boat, guild guide) fires from a conversation that may have been
          // open far longer than 5 s: an open one explains the jump too (prod 2026-10-20, 53 ku).
          || recent(player.lastDialogueAt) || this.ctx.quests.holdsDialogue(player.id) || recent(player.resurrectedAt, 15_000) || recent(player.respawnAt, 15_000) || recent(player.joinedWorldAt, 15_000)
          || serverMoveExplains(player.serverMove, cellKey, x, y, z, now) || doorExplains(player.lastTeleportDoorAt, cellKey, x, y, z, now)
          || scriptJumpExplains(body instanceof Map ? body.get('script') : undefined, this.ctx.world.moveScripts?.(), this.scriptJumps, now) // OT3-349
          || sentenceExplains(player, now) // finding 153
          || voidResetExplains(cellKey, x, y, z, alone, last !== undefined && sinceLast <= 5_000 ? Math.min(last.z, player.pose.z) : player.pose.z, this.voidResets, now); // finding 154
        if (!explained && this.ctx.config.limits.sameCellJump === 'observe') {
          refusals.refuse(player, 'same_cell_jump', 'observed', { client: false, detail: { cellKey, dist: Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz)) } });
        } else if (!explained) {
          refusals.refuse(player, 'same_cell_jump', 'unexplained_teleport', { detail: { cellKey, dist: Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz)) } });
          metrics.cellChangeRefused.inc();
          this.ctx.moderation.noteAnomaly(player.accountKey, 'cell_jump');
          log('warn', 'conn.cell_change_refused', { player: player.name, account: player.accountKey, cellKey, dist: Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz)) });
          // Hand the owner back the spot the server and the peer's avatar are at, as a refused
          // move does: a client left standing elsewhere swings at air the avatar never reaches.
          if (this.ctx.config.limits.clientAuthority) {
            player.peer.sendBinaryFrame(MSG_PLAYER_STATE_BATCH, packEnvelope(MSG_PLAYER_STATE_BATCH, nextBroadcastSeq(),
              packPlayerStateBatch([{ id: player.id, lastInputSeq: player.inputSeq ?? 0, pose: player.pose }])));
          }
          return;
        }
      }
    }
    // OT3-278: CELL LOADS ARE RATE-LIMITED (config.default.toml cellLoadsPer10s). Interior moves
    // cannot be checked against doors (the server ships no door data), so this is the bound.
    if (!this.isSystem && !this.ctx.config.limits.harness && oldCell !== undefined && oldCell !== cellKey
        && this.cellLoadRefused(player, oldCell, cellKey)) {
      // OT3-1063 finding 314: the client stands in `cellKey` and the server keeps `oldCell`. Its
      // coordinates from here on are that room's, never the old one's: the move path drops them
      // until a cell change is accepted, so the saved spot never pairs the old cell with the new
      // room's coordinates (a login inside a wall or the void).
      player.cellRefusedTo = cellKey;
      this.retryRefusedCell(player, cellKey, body as LTable);
      return;
    }
    player.cellRefusedTo = undefined; // finding 314: the server and the client agree on the cell again
    if (oldCell !== undefined && oldCell !== cellKey && !this.isSystem) this.observeDoorLink(player, oldCell, cellKey, body instanceof Map ? body.get('script') : undefined);
    if (oldCell !== undefined && oldCell !== cellKey) { player.prevCellKey = oldCell; player.cellChangedAt = Date.now(); }
    // OT3-501: before the first question about who owns the new cell (simReady, just below).
    if (!this.isSystem && oldCell !== cellKey) this.ctx.noteCellEntry?.(player, oldCell, cellKey);
    // OT3-205: SimReady is per REGION. Crossing into a region whose peer is not up (or back
    // into one that is) changes the answer, and the join-time answer was for the default region.
    if (!this.isSystem && this.ctx.simReady && oldCell !== cellKey) {
      // Finding 861: compared with what the client was told, not with the old cell's answer now.
      const now = this.ctx.simReady(cellKey);
      if (now !== (player.simReadyTold ?? this.ctx.simReady(oldCell))) tellSimReady(player, now);
    }
    // An accepted cell entry is what area-trigger scripts react to (quests.ts guestWriteUnbacked).
    // The first placement after a join is not an entry anyone walked into.
    if (oldCell !== undefined && oldCell !== cellKey && !this.isSystem) player.questTriggerAt = Date.now();

    // TELEPORT-HOPPING, bounded without any game data.
    //
    // The speed envelope deliberately forgives a cell change, because a door IS a teleport —
    // which leaves declaring cell changes as the way around it. The server cannot tell a real
    // door from an invented one (it ships no content), but it does not have to: what it can see
    // is that WALKING is always into an ADJACENT exterior cell, and a door always goes through
    // an interior. So an exterior-to-exterior jump across the grid is never walking. It is a
    // teleport spell, a silt strider, or a lie.
    //
    // Legitimate ones are RARE — Recall and Intervention cost magicka and have somewhere to be —
    // so they are rate-limited rather than refused. That leaves a real player untouched and
    // makes the bypass useless for the thing it would actually be used for: hopping the map to
    // scout, to farm, or to stay out of reach.
    if (!this.isSystem && oldCell !== undefined && oldCell !== cellKey
        && parseExterior(oldCell) !== null && parseExterior(cellKey) !== null
        && !cellsVisible(oldCell, cellKey)) {
      const now = Date.now();
      const window = now - 60_000;
      const jumps = (player.farJumps ?? []).filter((t) => t > window);
      jumps.push(now);
      player.farJumps = jumps;
      const cap = this.ctx.config.limits.farTravelPerMin;
      if (cap > 0 && jumps.length > cap) {
        metrics.farTravelRefused.inc();
        this.ctx.moderation.noteAnomaly(player.accountKey, 'far_travel');
        log('warn', 'conn.far_travel_flood', {
          player: player.name, account: player.accountKey,
          from: oldCell, to: cellKey, inLastMinute: jumps.length, cap,
        });
        // Same as the movement envelope: a signal, never an action.
      }
    }

    // ...and this character may be owed a one-shot encounter that fired for somebody else
    // before they ever got here.
    guardedMicrotask('owed_spawns', () => {
      const owed = this.ctx.questSpawnsOnEntry?.(player, cellKey) ?? [];
      // WHERE IT IS SPAWNED IS WHERE IT IS SIMULATED. Replayed on the player's own client
      // this actor was local to one engine in a cell the peer holds: the client's non-holder
      // sweep puppeted it with its AI off, the player's swings at it were cancelled as the
      // peer's job, and the peer had never heard of it -- a statue where the fight should be.
      // With a world peer the encounter is spawned THERE, beside the player's avatar, so it is
      // a real simulated actor everyone in the cell sees and fights. No peer: as before.
      const peer = this.ctx.peerFor(cellKey);
      for (const spawn of owed) {
        const body = { recordId: spawn.recordId, questId: spawn.questId, cellKey };
        if (peer) peer.peer.sendEvent('QuestSpawn', { ...body, forId: player.id });
        else player.peer.sendEvent('QuestSpawn', body);
      }
    });
    player.lastDeclared = { x, y, z, at: Date.now() };
    if (oldCell === undefined) backFromTheAir(player); // finding 2381
    if (builtUp(cellKey) && !cellsVisible(oldCell, cellKey)) groundGone(player);
    if (isChargenCell(oldCell) && !isChargenCell(cellKey)) player.chargenCellLeftAt = Date.now(); // finding 058
    player.teleportPose = { x, y, z, at: Date.now(), seq: player.inputSeq ?? 0, armedAt: Date.now(), // peer poses ignored until the avatar arrives (players.ts)
      rebase: oldCell !== undefined && oldCell !== cellKey };
    player.cellKey = cellKey;
    if (!this.isSystem) this.ctx.busy?.arrived(player, oldCell !== undefined && oldCell !== cellKey); // OT3-278 arrival grace
    if (oldCell !== cellKey) {
      this.ctx.social.onCellChange(player, oldCell, cellKey); // OT3-73 party finder
      guardedMicrotask('steps_at_door', () => this.ctx.quests.arrived(player)); // finding 2200
      this.ctx.quests.leftArenaPit(player, cellKey); // finding 697: a lost arena duel can be fought again
      this.ctx.quests.arenaCause(player, cellKey); // finding 2585
      if (!this.isSystem) this.ctx.hooks.playerCellChange({ id: player.id, name: player.name, rank: player.rank }, oldCell, cellKey); // OT3-198
    }
    // OT3-147: a crowd leaving the census office is spread round the doorstep, not stacked on it.
    const spread = !this.isSystem && oldCell !== cellKey ? this.ctx.arrivals?.place(oldCell, cellKey, { x, y, z }) : null;
    if (spread) {
      player.peer.sendEvent('AdminTeleport', { cellKey, x: spread.x, y: spread.y, z: spread.z });
      log('debug', 'arrival.spread', { name: player.name, cellKey, x: Math.round(spread.x), y: Math.round(spread.y) });
    }
    if (oldCell !== cellKey && !this.isSystem) this.ctx.quests.sendPersonalDispositions(player, cellKey, oldCell); // OT3-155
    const prev = player.pose;
    if (oldCell !== cellKey) this.noteShrine(player, oldCell, cellKey, prev, x, y, z);
    // OT3-647: the landings /stuck may put this character back on (core/stuck.ts).
    const door = this.isSystem || player.bot ? undefined : noteArrival(player, oldCell, cellKey, prev, x, y, z);
    if (door) this.ctx.players.update(player.charId, (doc) => { doc.lastDoor = door; });
    if (oldCell !== cellKey && oldCell !== undefined) this.ctx.trades?.cellChanged(player, { cellKey, x, y }); // finding 103
    player.pose = {
      x, y, z,
      yaw: prev?.yaw ?? 0,
      pitch: prev?.pitch ?? 128, // level
      flags: prev?.flags ?? 0,
      animVel: 0,
      counter: 0,
    };
    player.statePose = undefined; // the owner's batch says the new spot until the peer's next pair, as before
    player.poseVersion++;
    // A CELL CHANGE IS A LEGITIMATE TELEPORT — a door, a silt strider, Recall, Divine
    // Intervention — so the speed envelope must not measure across one. The old per-frame
    // check got this property for free, because it compared against player.pose and the block
    // above refreshes exactly that. The windowed check keeps its own baseline, so it has to be
    // told: without this, arriving anywhere by door measures as the distance between two cells
    // covered instantly, and in the lobby three of those in a row would freeze a player for
    // travelling normally.
    //
    // AND THIS IS A KNOWN BYPASS, stated rather than glossed: a modified client can move
    // anywhere it likes by declaring a PlayerCellChange instead of a PlayerMove, and this line
    // forgives it. The server ships no game data, so it cannot tell a real door from an
    // invented one — the envelope bounds travel WITHIN a cell and is not a teleport check.
    // Closing it needs the sim peer to validate arrivals against the real cell graph.
    // Finding 2789: ...but a border crossed in a stall comes in the middle of the burst, and what follows was walked in the
    // time of the stall as well.
    const placedAt = Date.now();
    player.moveAnchor = { x, y, z, at: !this.isSystem && player.moveAnchor && this.inBurst(player, placedAt) ? Math.min(player.moveAnchor.at, placedAt) : placedAt };
    player.implausibleRun = 0;
    // Cell change is a specced persistence flush point.
    this.ctx.players.update(player.charId, (doc) => (doc.position = { cellKey, x, y, z }), 'debounced');
    log('info', 'player.cell_change', { id: player.id, cellKey });
    // OT3-509: the candidates come from the interest index (the mover, the peers, the 3x3 of the
    // new cell and of the old one), not a walk of the whole roster per cell change.
    const told = new Set<Player>();
    const tell = (p: Player): void => { told.add(p); };
    if (player.inWorld) tell(player);
    this.ctx.roster.viewersAndPeers(cellKey, tell);
    if (oldCell !== undefined && oldCell !== cellKey) this.ctx.roster.interest.near(oldCell, tell);
    for (const p of told) {
      // Never announce the SIM PEER's movements TO A PLAYER: a client that hears them spawns
      // a puppet of the server's simulator (see MoveBroadcaster.tick). The peer still gets its
      // own echo — that is its confirmation the move landed, and it cannot puppet itself.
      if (player.system === true && p.id !== player.id) continue;
      // VIEWERS ONLY (OT3-78): the mover, the sim peer, and anyone who can see the old or new
      // cell. Everyone else learns on arrival (the occupants sync below).
      if (p.id !== player.id && p.system !== true && !cellsVisible(p.cellKey, cellKey) && !cellsVisible(p.cellKey, oldCell)) continue;
      // OT3-207: the peer tags the avatar with the mover's phase for the new cell.
      const phase = p.system === true && player.system !== true ? this.ctx.world.avatarPhaseKey(player, cellKey) : undefined; // OT3-273: the world they see there
      const lone = p.system === true && (alone || entersSealedPlace(oldCell, cellKey)) ? { alone: true } : p.system === true && hatch ? { door: true } : {}; // findings 025, 814, 1881: the peer's carry
      // Whoever the mover has just come into view of (OT3-59).
      const met = p.id !== player.id && p.system !== true && player.system !== true
        && cellsVisible(p.cellKey, cellKey) && !cellsVisible(p.cellKey, oldCell);
      if (met) sendBars(this.ctx.players, p, player); // finding 2289: first, the copy is built with them
      // Finding 2290: a full screen is not told of one more; the next tick shows them there if they are to be.
      const inSight = cellsVisible(p.cellKey, cellKey);
      const view = this.ctx.crowdView; // finding 2241: no strangers in the rooms of the opening, and who leaves unknown leaves unsaid
      if (!view || (inSight ? !view.isFull(p, player) && !view.apart(p, player) : view.knows(p, player))) {
        p.peer.sendEvent('PlayerCellChange', phase === undefined ? { id: player.id, cellKey, x, y, z, ...lone, ...(light && inSight && p.id !== player.id && p.system !== true ? { light: true } : {}) } : { id: player.id, cellKey, x, y, z, phase, ...this.ctx.world.besideField(player, cellKey), ...lone });
        if (inSight && player.system !== true) this.ctx.crowdView?.noteTold(p, player);
      }
      // OT3-59: whoever the mover has just come into view of learns how they look now (looks
      // are not broadcast world-wide).
      if (met) sendLooks(this.ctx.players, p, player);
    }
    // Finding 2816: A FLIGHT IS NOT AN ARRIVAL. Faster than 256 u a frame the page declares its place in every frame (Icarian
    // Flight on a slow machine: 20 times a second for 18 s), and each one brought everybody in sight and all that is known
    // of nine cells once more, to the machine that was slow already. The first of a run brings it; what changes after that
    // is told as it happens. The simulator and the friends have the new place already (above).
    const before = this.declaredHere;
    this.declaredHere = { x, y, z, at: placedAt };
    const inFlight = !this.isSystem && oldCell === cellKey && before !== undefined && inLast(before.at, placedAt, SAME_FLIGHT_MS)
      && Math.hypot(x - before.x, y - before.y, z - before.z) >= FLIGHT_FRAME; // said again on the spot: they ask for it all
    clearTimeout(this.landedTimer);
    if (inFlight) { // ...and once more when the run is over: a jump within the cell (out of a jail, finding 2940) can look like one more frame of it
      this.landedTimer = guardedTimeout('flight_over', () => {
        if (this.player !== player || !player.inWorld || player.cellKey !== cellKey) return;
        this.sendVisibleOccupants(player);
        this.ctx.world.sendCellStateAround(player, cellKey);
      }, SAME_FLIGHT_MS);
      this.landedTimer.unref?.();
      return;
    }
    // ...and the mover is told who is already where they now stand.
    if (!this.isSystem) this.sendVisibleOccupants(player);
    // M3: entering a cell always yields its delta doc (and its neighbours' -- they are loaded
    // too); the vacated cell may flush.
    this.ctx.world.sendCellStateAround(player, cellKey);
    // M4: hand off / claim authority. Leave the old cell before claiming the new one.
    //
    // A PEER RELEASES ONLY WHAT IS EMPTY. Its footprint is the ANCHOR set (simPeerPass owns
    // the grants and the idle-decay) while its avatar merely stands where `place` puts it, so
    // releasing the whole 3x3 it walked out of made OCCUPIED cells dormant until the next 5 s
    // pass re-granted them -- and now that clients are told when a cell loses its holder they
    // detach their actor puppets in that window, so a swing lands locally and forwards
    // nowhere ("my attacks do nothing", s51). A cell nobody is left standing in still folds
    // its snapshot and goes dormant, which is what makes the fold/carry path work.
    if (oldCell && oldCell !== cellKey) {
      this.ctx.world.authorityLeaveAll(player.id, oldCell, true, player.system === true);
      this.ctx.world.onCellVacated(oldCell);
      // M6: walking out of the cell ends any conversation -- ALL of them (#367): the lock's
      // cell is the client's claim, so releasing only those keyed on the left cell let a
      // forged key keep a lock forever.
      this.ctx.quests.releaseDialogueLocks(player.id, undefined, true);
    }
    this.ctx.world.authorityEnter(player, cellKey);
    // A HUMAN LANDING SOMEWHERE NEW IS THE MOMENT THE ANCHOR SET IS WRONG. Waiting for the
    // next 5s tick meant a player could arrive in a cell the peer does not hold and be handed
    // control anyway — the loading screen had already cleared, because readiness only says a
    // peer is IN THE WORLD, not that it holds this particular cell. That gap is the tail of
    // the rubber-banding: up to five seconds of moving around an unsimulated cell before the
    // peer catches up and corrects you.
    // ...AND THE PASS GOES AFTER THE PLAYER HAS LEFT. An interior's anchor goes the pass its last
    // human leaves, and run first that pass queued the peer's release of the room while the
    // player was still listed in it: the cell went dormant around them and they were told the
    // holder was LOST -- which a client reads as the peer gone everywhere (actors.lua #295), so
    // every NPC puppet it had dropped to degraded. Every door out of an interior did it (prod
    // ar5tbvgs: 34 puppets to 1 at the Pelagiad fort door, and the town's NPCs froze for good).
    if (player.system !== true) this.ctx.onPeerJoined?.(player);
    this.ctx.world.rebindFollows(player);
  }

  // ----------------------------------------------------------------- states

  private handleHello(msg: SessionHello): void {
    // Absent = false. Only a client that explicitly claims it can simulate a cell's actors
    // is ever eligible to hold authority for one.
    this.simulatesActors = msg.simulatesActors === true;
    this.quietTurn = msg.quietTurn === true;
    this.isSystem = msg.system === true;
    // OT3-278 (wire F8): `system` is self-declared and skips the server-full, engine and outage
    // checks until login. The world's own peers dial loopback (server.ts wsUrl), so the claim is
    // believed only from loopback or a [server] peerAddresses entry (and in a harness world);
    // from anywhere else the connection is a player like any other. A believed claim must log
    // in within SYSTEM_AUTH_DEADLINE_MS or it is closed.
    if (this.isSystem && !isLoopback(this.ip) && !this.ctx.config.server.peerAddresses.includes(this.ip)
      && !this.ctx.config.login.allowHarnessAuth && !this.ctx.config.limits.harness) {
      log('warn', 'conn.system_claim_ignored', { ip: this.ip, why: 'not loopback or a configured peer address' });
      metrics.wireChecks.inc({ check: 'system_claim', result: 'refused' });
      this.isSystem = false;
    }
    if (this.isSystem && this.inQ && !peerDelayedToo()) this.inQ.halfMs = this.outQ!.halfMs = 0; // harness only
    if (this.isSystem) {
      this.systemAuthTimer = guardedTimeout('system_auth_timeout', () => {
        if (this.state === 'CONNECTED' || this.state === 'HELLO_OK') this.disconnect('AUTH_FAILED', 'system connection did not authenticate in time');
      }, Connection.SYSTEM_AUTH_DEADLINE_MS);
      this.systemAuthTimer.unref?.();
    }
    this.outbox = msg.outbox === 1 && !this.isSystem; // OT3-278
    // proto 3 = the 2026-09-15 wire (proto 2 was the mp912026 overhaul: the input tier replaced
    // client movement authority, the party/voice event family is gone, and Solo/Party is
    // the whole world model. A proto-1 client would half-work and then desync confusingly;
    // BAD_PROTO with the version number is the honest refusal (the engine-hash pin would
    // also catch it, but with a "wrong engine build" message that misleads).
    if (msg.proto !== 3) {
      // #397: a peer image baked before this proto is a misconfiguration, not a crash --
      // say so by name and stop the supervisor from respawning it every backoff.
      if (this.isSystem) log('error', 'simpeer.bad_proto', { peerProto: msg.proto, serverProto: 3, hint: 'rebuild the peer image (openmw-mp:tier2) against this server' });
      this.refuseSetup('BAD_PROTO', `unsupported protocol version ${msg.proto} (server speaks 3)`);
      return;
    }
    if (msg.lserVersion !== 0) {
      this.disconnect('BAD_PROTO', `unsupported lserVersion ${msg.lserVersion}`);
      return;
    }
    // OT3-302: a build with the test hooks (give:, setlevel, quest:, MWScript lines) makes state
    // a player could not, and it would be stored as normal play. Only a harness world takes it.
    // The sim peer is exempt: it is the operator's own native binary (tier2 has no buildflags.lua,
    // so it never sends the flag anyway) and still has to pass [server] password at login.
    if (msg.testHooks === true && !this.isSystem && this.ctx.config.engine.refuseTestBuilds
        && !this.ctx.config.login.allowHarnessAuth && !this.ctx.config.limits.harness) {
      noteTestBuildRefused(this.ip);
      this.disconnect('TEST_BUILD', 'this client is a test build (test hooks compiled in); this world only admits release builds');
      return;
    }
    // THE SIM PEER IS NOT A CLIENT TO BE VETTED. It is the operator's own binary, spawned by
    // this server, authenticated by [server] password — and it is a NATIVE build, so its hash
    // could never equal the wasm one a pin names even if it sent one (simpeer.ts does not set
    // OPENMW_MP_ENGINEHASH, so it sends ''). Now that `refuse` no longer waves an absent hash
    // through, running it without this exemption would refuse the peer from its own world: no
    // holder for any cell, every NPC frozen, and the server reporting itself healthy.
    const engineCheck = this.isSystem
      ? { ok: true as const }
      : this.ctx.engine.check(msg.engineHash);
    if (!engineCheck.ok) {
      const no = EngineGate.refusal(msg.engineHash, engineCheck.detail);
      if (no.code !== 'BAD_ENGINE') log('info', 'engine.old_tab_reloads', { got: msg.engineHash }); // finding 1497
      this.refuseSetup(no.code, no.detail);
      return;
    }
    this.engineHeld = true;
    // Tier 2: the sim peer runs the SERVER's own game data, and its content list is computed
    // by the same engine code as every player's client — so it IS the world's truth. Pin it
    // BEFORE checking, because checking first meant a client that connected earlier had
    // already installed its own list as canonical (tier-1 adopt-first), the peer was then
    // measured against that stranger's list, failed, and disabled itself permanently. The
    // world then had no authority at all and every later player was judged by whoever
    // happened to arrive first.
    //
    // Safe because it is gated on gameDataOk — the server's data validated on disk — and a
    // world configured [simPeer] mode = "on" refuses to boot at all if that validation fails.
    // OT3-30: system is self-declared and the password is only checked later, at login; the
    // real peer always dials loopback (server.ts wsUrl), so only a loopback hello may pin.
    if (this.remoteCandidate()) {
      // OT3-502: a peer on another host NEVER defines the world's content list. It is admitted
      // only against a list the world already holds, and may mark it live-pinned only after its
      // token is checked (checkAuthGate).
      const pin = remotePinDecision(this.ctx.content, msg.manifest);
      if (pin.action === 'wait') { this.disconnect('SHUTDOWN', pin.detail); return; }
      if (pin.action === 'refuse') { this.disconnect('BAD_CONTENT', pin.detail); return; }
      // Pin the world's OWN list (what it matched), never the remote's entries: setAuthoritative
      // keeps an entry's sha256 over the server's, so the remote's copy could rewrite the hashes
      // (or zero the sizes) every client is checked against.
      if (pin.action === 'pin') this.remotePinPending = (this.ctx.content.sessionList ?? []).map((e) => ({ ...e }));
    }
    if (this.isSystem && isLoopback(this.ip) && this.ctx.gameDataOk && !this.ctx.content.peerPinned) {
      // Finding 2591: taken over FIRST, pinned after. A list the world could not take over (a full disk) ends this hello; pinned already, no later
      // hello tried again, and the rooms went on under the old file numbers beside a simulator with the new ones.
      this.ctx.world.adoptContentList(msg.manifest); // backlog 298: remap cell docs on a list change
      this.ctx.content.setAuthoritative(msg.manifest);
    } else if (this.isSystem && isLoopback(this.ip) && !this.ctx.content.peerPinned) {
      // OT3-278: a world without validated game data on disk (the harness's testhost) never pins,
      // so the phase tables were never re-keyed and no wire refKey (Morrowind.esm = 1) ever matched
      // a table key (= 0): every quest effect took the shared path. The peer's list still names the
      // engine's content indexes: re-key the tables by it (the cell docs are left alone).
      this.ctx.world.adoptPhaseContentList(msg.manifest);
    }
    // OT3-30: a BRAND-NEW world (no list persisted by an earlier peer) is unpinned until its
    // own peer says hello, and an unpinned gate is adopt-first -- the first player to arrive,
    // possibly with a modified client, would define the world's content. A peer is coming
    // (enabled, not disabled, always started on the first pass), so turn players away with a
    // TRANSIENT code: the client's first-dial grace redials on SHUTDOWN instead of failing.
    if (!this.isSystem && this.ctx.gameDataOk && this.ctx.config.simPeer.enabled
        && !this.ctx.content.isAuthoritative) {
      // OT3-278: a peer disabled before it ever reported is not coming soon. Refuse rather than
      // let the first player's manifest define a world nothing simulates; the supervisor keeps
      // retrying it, so the refusal is retryable and the client gets in once it reports.
      const disabled = this.ctx.simPeers?.disabledReason;
      const why = disabled ? this.ctx.simHealth?.refusal() : undefined;
      if (disabled) this.ctx.simHealth?.noteRefused(this.ip); // sim.join_refused, rate-limited
      this.disconnect('SHUTDOWN', disabled
        ? (why ?? 'the world is recovering — its simulation is restarting; you will be let in automatically')
        : 'the world is starting; retrying shortly', disabled ? { recovering: true } : undefined);
      return;
    }
    // OT3-278: an ESTABLISHED world whose peer is dead (disabled, or gone past
    // [simPeer].refuseJoinsAfterSec) refuses joiners the same retryable way.
    // OT3-323: the last 30 s of a staff /restart countdown refuses joiners the same retryable way.
    const restarting = this.isSystem ? undefined : this.ctx.restartRefusal?.();
    if (restarting !== undefined) {
      this.disconnect('SHUTDOWN', restarting, { recovering: true });
      return;
    }
    const tables = this.isSystem ? undefined : this.ctx.tablesRefusal?.();
    if (tables !== undefined) {
      this.disconnect('SHUTDOWN', tables);
      return;
    }
    const outage = this.isSystem ? undefined : this.ctx.simHealth?.refusal();
    if (outage !== undefined) {
      this.ctx.simHealth!.noteRefused(this.ip);
      this.disconnect('SHUTDOWN', outage, { recovering: true });
      return;
    }
    const contentCheck = this.ctx.content.check(msg.manifest);
    if (!contentCheck.ok) {
      this.refuseSetup('BAD_CONTENT', contentCheck.detail);
      return;
    }
    this.contentHeld = true;
    // OT3-265: an unpinned world here is the peerless test host (a deployment was refused above
    // until its peer pins, OT3-278): it defines its content list from the first player
    // (adopt-first), and the phase tables were only ever re-keyed by a peer's hello or a list an
    // earlier peer persisted: their keys stayed in the scanner's space and nothing was
    // phase-relevant. Re-key them by the session's list (a no-op once it matches).
    // OT3-322 (M5): ...ONLY where that is what it is for. A player's list is client-authored: a
    // crafted one re-keyed the tables so quest refs stopped being phase-relevant and that player's
    // quest effects hit the shared world. Taken in test-host mode ([limits] harness /
    // [login] allowHarnessAuth), or when its plugins match the scan's phase-load-order.json by
    // name (then the re-key is the one the peer would make); otherwise left alone and logged.
    if (!this.isSystem && !this.ctx.content.isAuthoritative) {
      const list = this.ctx.content.sessionList;
      if (list?.length) {
        const testHost = this.ctx.config.limits.harness || this.ctx.config.login.allowHarnessAuth;
        if (testHost || this.ctx.world.phaseListMatchesScan?.(list.map((e) => e.name)) === true) {
          this.ctx.world.adoptPhaseContentList([...list]);
        } else if (!this.ctx.world.contentListAdoptedFor?.()) {
          log('warn', 'content.phase_rekey_refused', { from: this.ip, plugins: list.length,
            note: 'a player list does not re-key the phase tables outside test-host mode unless it matches phase-load-order.json' });
        }
      }
    }
    // Tier 2: the sim peer runs the SERVER's own game data, and its content list is computed
    // by the same engine code as every player's client — so it is the world's truth. Pin it
    // the first time the peer connects; from then on players are measured against the world
    // rather than against whichever stranger happened to connect first.
    //
    // Pinned AFTER the peer's own check passes, so a peer that is itself misconfigured
    // cannot install a broken canonical list and lock everyone out.
    // NOT marked ready here. Hello happens BEFORE authentication, so a peer that failed to
    // authenticate still cleared the start deadline and logged "simpeer.ready" — which is
    // exactly how a peer that never once authenticated ran for weeks looking healthy while
    // simulating nothing. Readiness is now signalled from handleReady, after it is actually
    // in the world.
    // msg.resumeToken: reserved for M1 session resume ([login].resumeWindowSec); ignored.
    clearTimeout(this.helloTimer);
    this.state = 'HELLO_OK';
    this.sendText(helloOk(this.ctx.config.server.name, this.ctx.config.content.enforce));
  }

  /** OT3-502: the peer key this connection proved it serves with a remote peer's own token. */
  private remoteKey: string | undefined;
  /** OT3-502: a remote peer's hello matched the world's list before anything live-pinned it. */
  private remotePinPending: ManifestEntry[] | undefined;
  /** OT3-502: a believed system claim from another host while remote peers are configured. */
  private remoteCandidate(): boolean {
    return this.isSystem && !isLoopback(this.ip) && (this.ctx.remotePeers?.size ?? 0) > 0;
  }

  /** The budget this connection's token (ticket or resume) was charged to, until it is refunded. */
  private tokenBudget?: IpRateLimiter;
  /** OT3-1063 finding 658: WAITING IN THE QUEUE IS NOT GUESSING. A session whose token was good and
   *  that the server sends to the redial queue gets its attempt back: a player told "you will be let
   *  in automatically" was cut off as RATE, final on the client, after a minute of redials (live
   *  after seven, when a resume still drew on the password budget). */
  private refundQueued(): void {
    this.tokenBudget?.refund(this.ip);
    this.tokenBudget = undefined;
  }

  private checkAuthGate(op: AuthOp, serverPassword: string | undefined, account?: string): boolean {
    // A TICKET IS NOT A GUESS. The per-IP login budget (5 a minute by default) is there to slow
    // password brute force, and a login ticket is a short-lived server-minted token nobody can
    // guess -- but it spent the same five. After a server restart every player's resume is
    // refused and falls back to its ticket, so a household or a LAN party behind one router
    // could run the bucket dry and the sixth player got RATE, which the client treats as
    // terminal ("disconnected for flooding"). Every prod update is a server restart. Tickets
    // draw on their own, generous budget; passwords keep the tight one.
    const limiter = op === 'ticket' ? (this.ctx.ticketLimiter ?? this.ctx.loginLimiter) : this.ctx.loginLimiter;
    if (!limiter.allow(this.ip)) {
      metrics.rateLimited.inc({ budget: 'login' });
      this.authFail(op, 'RATE', 'too many auth attempts');
      return false;
    }
    if (op === 'ticket') this.tokenBudget = limiter;
    const want = this.ctx.config.server.password;
    // [server].password is ONLY the sim-peer's shared secret. It is checked exclusively for a
    // SYSTEM peer — never on a real user's auth attempt. Checking it against users would (a) make
    // the sim-peer secret brute-forceable through the public login endpoint, and (b) surface a
    // confusing "wrong server password" to SSO users. A user on an SSO server is refused later by
    // handleLogin/handleRegister with a clean "single sign-on" message, before touching any secret.
    // FAIL CLOSED. `system` is a CLIENT-DECLARED flag in SessionHello, and this is the only
    // thing standing between declaring it and holding cell authority for every NPC in the
    // world. The old `want !== ''` skipped the check entirely when no server password was
    // configured — which is the shipped default — so any registered client could send
    // {system:true} and be believed. An unset password is not permission; it means no peer
    // can authenticate here at all.
    // OT3-502 (peers/remotepeer.ts): A REMOTE PEER'S ACCOUNT AUTHENTICATES WITH ITS OWN TOKEN AND
    // NOTHING ELSE. The rule is keyed on the ACCOUNT, not the address: a name listed in
    // [[simPeer.remotePeers]] is refused for a player, for a ticket and for the shared password,
    // from anywhere. And while remote peers are configured, a system connection from another host
    // must be one of them: the shared password stays a loopback-only secret.
    const remotes = this.ctx.remotePeers;
    if (remotes && remotes.size > 0) {
      if (remotes.of(account)) {
        const key = this.isSystem && op !== 'ticket' ? remotes.verify(account, serverPassword) : undefined;
        if (key === undefined) {
          log('warn', 'conn.remote_peer_refused', { ip: this.ip, op, account, system: this.isSystem });
          this.authFail(op, 'AUTH_FAILED', 'this account is a remote sim peer: it signs in with its own token only');
          return false;
        }
        this.remoteKey = key;
        if (this.remotePinPending) {
          // Its list matched the authoritative one at hello; now that the token is proven it may
          // mark that list live-pinned (what a local peer's hello does).
          if (!this.ctx.content.peerPinned) this.ctx.content.setAuthoritative(this.remotePinPending);
          this.remotePinPending = undefined;
        }
        return true;
      }
      if (this.isSystem && !isLoopback(this.ip)) {
        log('warn', 'conn.remote_peer_refused', { ip: this.ip, op, account, why: 'not a configured remote peer' });
        this.authFail(op, 'AUTH_FAILED', 'this world takes peers from other hosts by their own token only');
        return false;
      }
    }
    if (this.isSystem && (want === '' || serverPassword !== want)) {
      this.authFail(op, 'AUTH_FAILED',
        want === '' ? 'this server has no [server].password, so no peer can authenticate'
          : 'wrong server password');
      return false;
    }
    return true;
  }

  // Character slots. Resolves which character this session plays: an explicit characterId
  // must belong to the account (refused otherwise — silently playing the wrong character is
  // worse than a failed login); absent means last-played. An account with no slots yet gets
  // its first character here, under a neutral placeholder name. System peers never come through
  // this path — a sim peer owns no character at all.
  // Returns null after authFail.
  // IS THIS SLOT STILL BEING CREATED? The single fact the chargen sanctuary turns on, and it
  // used to be computed in resolveCharacter ONLY. The resume path skips that function whenever
  // its ticket already names a character — the common case — so creationInProgress stayed at
  // its default of false and every resumed session claimed to have finished creation. The peer
  // then anchored the cell, puppeted the guard, and the escort never ran. Shared, so a future
  // auth path cannot quietly opt out of it again.
  private applyCreationState(account: Account, char: CharacterSummary, doc: PlayerDoc | undefined): void {
    // A slot that has never been played has nothing to restore and has not finished creation.
      if (!char.completed && doc === undefined) this.creationInProgress = true;
      if (!char.completed && doc !== undefined) {
        // Which unflagged docs really finished creation? Appearance/stats are useless signals —
        // they poll every second and land MID-chargen. Trustworthy ones: any journal entry
        // (chargen's own entry is written at release) or a saved position OUTSIDE the chargen
        // cells. A doc still parked in the prison ship / census office with an empty journal is
        // an abandoned creation.
        const positions = [
          ...(doc.position ? [doc.position] : []),
          ...Object.values(doc.positions ?? {}),
        ];
        const hasJournal = doc.journal !== undefined && Object.keys(doc.journal).length > 0;
        // Past the chargen cells (or holding a journal entry) means creation really finished, so
        // flag the slot complete. Anything else is creation still IN PROGRESS.
        //
        // Player state is NEVER destroyed here. An earlier revision erased docs that looked
        // "abandoned" (chargen cells + empty journal), but a refresh mid-creation is
        // indistinguishable from abandonment, so that rule deleted live progress and dropped the
        // player back at the name prompt. Resuming an in-progress creation in place is always
        // correct: the doc restores position and stats, and Morrowind's own chargen picks up
        // where it left off. The slot simply stays uncompleted until ChargenComplete arrives.
        // POSITION IS NOT EVIDENCE, and assuming it was is what broke the opening. Chargen is
        // not confined to the two named rooms: between them you are escorted across ORDINARY
        // SEYDA NEEN EXTERIOR, so "standing outside a chargen cell" describes the escort exactly
        // as well as it describes a finished character. The moment a player stepped off the
        // prison ship this marked their slot complete, inChargen went false on the next auth,
        // the peer anchored that exterior, and the guard was puppeted with his AI off — he never
        // walks up, never escorts, and the sequence stops there.
        //
        // The journal is real evidence and is enough on its own: chargen's own entry is written
        // AT RELEASE, so a slot holding any entry is past creation, and one mid-escort holds
        // none. Everything else waits for ChargenComplete, which is what actually knows.
        const finished = hasJournal;
        void positions;
        if (finished) this.ctx.accounts.completeCharacter(account, char.id);
        // Remember it: authenticate() suppresses persistence while creation is genuinely in
        // progress, and this is the only place with the evidence to tell.
        else this.creationInProgress = true;
      }
  }

  private async resolveCharacter(
    op: AuthOp,
    account: Account,
    requestedId?: string,
  ): Promise<{ char?: CharacterSummary; doc?: PlayerDoc } | null> {
    if (this.isSystem) return {};
    const accountKey = account.name.toLowerCase();
    // A NAMED CHARACTER OUTRANKS THE AUTO-CREATE. This branch used to run first
    // unconditionally, so an account with zero slots — which is exactly what a brand-new
    // player mid-first-creation looks like, since provisionals only become slots at
    // ChargenComplete — had a server-side character minted for EVERY auth, ignoring the
    // characterId the client sent. The world had been built for the character the player
    // actually chose, so the wrong-world guard refused the phantom, and the player saw
    // "belongs to a different character" on every attempt at creating their first character.
    // The decisive log line: conn.auth_char sent:<their id> resolved:<a stranger>.
    if ((!account.characters || account.characters.length === 0) && requestedId === undefined) {
      // NEVER the account name. An SSO account name is the person's real name, and a character
      // name is public: it labels the tile, rides every PlayerAppearance, and is what other
      // players see in-world. This slot is auto-created before creation has run, so it gets a
      // neutral placeholder and takes its real in-world name from chargen.
      const created = this.ctx.accounts.createCharacter(account, DEFAULT_CHARACTER_NAME);
      if (created === 'full') {
        this.authFail(op, 'AUTH_FAILED', 'no free character slot');
        return null;
      }
      return { char: created };
    }
    let char: CharacterSummary | undefined;
    if (requestedId !== undefined) {
      char = account.characters?.find((c) => c.id === requestedId);
      if (!char) {
        // No slot behind this id means creation is in flight: the launcher hands out a
        // provisional id and the slot is only written when chargen FINISHES, so an abandoned
        // creation leaves nothing to hide or delete. Accept it and carry it as provisional.
        // Safe: the id only ever names a character on THIS authenticated account, and the
        // MAX_CHARACTERS cap is enforced when the slot is actually written (adoptCharacter).
        if (!/^c[0-9a-f]{24}$/.test(requestedId)) {
          this.authFail(op, 'AUTH_FAILED', 'unknown character');
          return null;
        }
        this.provisionalCharId = requestedId;
        this.creationInProgress = true;
        return { char: { id: requestedId, name: DEFAULT_CHARACTER_NAME,
          createdAt: new Date().toISOString(), lastPlayedAt: new Date().toISOString() }, doc: undefined };
      }
    } else {
      // Reaching here without a requestedId means the list was non-empty (the empty case
      // auto-created and returned above), so the sort always yields one.
      char = [...(account.characters ?? [])].sort((a, b) => b.lastPlayedAt.localeCompare(a.lastPlayedAt))[0];
      if (!char) { this.authFail(op, 'AUTH_FAILED', 'no character'); return null; }
    }
    const doc = await this.ctx.players.get(char.id);
    this.applyCreationState(account, char, doc);
    return { char, doc };
  }

  private async handleRegister(msg: SessionRegister): Promise<void> {
    if (!this.checkAuthGate('register', msg.serverPassword, msg.account)) return;
    if (this.refusePasswordAuth('register')) return;
    const cfg = this.ctx.config.login;
    if (this.ctx.config.auth.requireSso && !this.systemAuthAllowed()) {
      // SSO-only server: there is nothing to register. Point them at the real door rather
      // than a flat refusal. (A password-authenticated sim peer is exempt — see systemAuthAllowed.)
      this.authFail('register', 'AUTH_FAILED', 'this server uses single sign-on — no account/password');
      return;
    }
    // THE SIM PEER IS NOT A MEMBER OF THE PUBLIC. It has no account until it makes one, and
    // on a wizard-provisioned server registration is CLOSED by default (the owner creates the
    // accounts) -- so the peer's first register was refused, its login found no account, and
    // the world simulated nothing for anyone: no NPCs, no combat, every client held on the
    // loading screen waiting for a SimReady that could not come. The fresh-install rehearsal
    // (s170) is what found it; the suite pre-seeds auth and never had to register a peer.
    // Exempt exactly like the SSO gate above: only a peer that already matched the shared
    // server password in checkAuthGate, which a stranger declaring system=true cannot.
    if (!cfg.allowRegistration && !this.systemAuthAllowed()) {
      this.authFail('register', 'AUTH_FAILED', 'registration is disabled');
      return;
    }
    // OT3-700: the same invite gate and guess budget as SSO sign-up (auth/invite.ts), keyed by
    // address. The sim peer and harness auth (a loopback test affordance) are exempt; the sim
    // peer is checked first so it never spends anyone's budget.
    if (inviteRequired(this.ctx.config) && !this.systemAuthAllowed() && !cfg.allowHarnessAuth) {
      const invite = checkInvite(cfg.inviteCode, msg.inviteCode, [`ip:${this.ip}`]);
      if (invite !== 'ok') {
        this.authFail('register', 'AUTH_FAILED',
          invite === 'locked' ? 'too many invite code attempts; try again later' : 'invalid invite code');
        return;
      }
    }
    if (this.refuseIfBanned('register', msg.account)) return;
    if (this.refuseHarnessAuth('register', msg.password)) return;
    const result = await this.ctx.accounts.register(msg.account, msg.password);
    if (result === 'badname') {
      this.authFail('register', 'AUTH_FAILED', 'account name must be 2-24 chars of A-Z a-z 0-9 _ - space');
      return;
    }
    if (result === 'exists') {
      this.authFail('register', 'AUTH_FAILED', 'account already exists');
      return;
    }
    const rc = await this.resolveCharacter('register', result, msg.characterId);
    if (!rc) return;
    this.finishAuth('register', result, rc.doc, false, rc.char);
  }

  // The client ships a fixed harness password (?mpauto=1). Refusing it unless the
  // operator opted in keeps a test affordance from being a public account-takeover path:
  // without this, anyone can create an account under any free name and anyone else can
  // then log into it, because the password is in the page source.
  private refuseHarnessAuth(op: AuthOp, password: string): boolean {
    if (this.ctx.config.login.allowHarnessAuth) return false;
    if (password !== HARNESS_PASSWORD) return false;
    log('warn', 'conn.harness_auth_refused', { ip: this.ip, op });
    this.authFail(op, 'AUTH_FAILED', 'harness auth is disabled on this server');
    return true;
  }

  // M8: a banned account is refused with BANNED at register, login and resume. Returns
  // true when the session has been closed.
  private refuseIfBanned(op: AuthOp, accountName: string): boolean {
    const ban = this.ctx.bans.isAccountBanned(accountName);
    if (!ban) return false;
    log('info', 'conn.banned_account', { ip: this.ip, account: accountName });
    this.authFail(op, 'BANNED', banWords(ban));
    return true;
  }

  /** Finding 1540: `system` is the hello's own word, and the password behind it is asked at a login only (checkAuthGate). A player's
   *  own token, sent by a connection that called itself the simulator, made that player the authority over every NPC.
   *  A session is taken up again as what it was. */
  private refuseOtherKind(wasSystem: boolean): boolean {
    if (wasSystem === this.isSystem) return false;
    log('warn', 'conn.resume_other_kind', { ip: this.ip, system: this.isSystem });
    metrics.wireChecks.inc({ check: 'system_claim', result: 'refused' });
    this.authFail('resume', 'AUTH_FAILED', 'not this session');
    return true;
  }

  // M8 SessionResume {token}. Runs in HELLO_OK, so engine + content policy have ALREADY
  // been enforced by handleHello — a resume can never be used to slip past them. An
  // unknown or expired token is AUTH_FAILED: the client falls back to a normal login.
  private async handleResume(msg: SessionResume): Promise<void> {
    if (!this.ctx.resume.enabled) {
      this.authFail('resume', 'AUTH_FAILED', 'session resume is disabled');
      return;
    }
    // OT3-1063 finding 310: a resume token is 128 server-minted random bits, like a login ticket,
    // so it draws on the ticket budget. On the password budget (5 a minute) the sixth friend
    // resuming from one household after a restart got RATE, which net.lua treats as terminal,
    // and never fell back to the ticket.
    const budget = this.ctx.ticketLimiter ?? this.ctx.loginLimiter;
    if (!budget.allow(this.ip)) {
      metrics.rateLimited.inc({ budget: 'login' });
      this.authFail('resume', 'RATE', 'too many auth attempts');
      return;
    }
    this.tokenBudget = budget;
    let ticket: ResumeTicket | undefined = this.ctx.resume.claim(msg.token); // single use
    if (!ticket) {
      // THE OLD SOCKET IS STILL OPEN. A ticket is parked when a session CLOSES, and on wifi the
      // browser notices the drop long before the server's 50 s pong deadline does -- so the
      // redial arrived with the token of a session the server still thought alive, found
      // nothing parked, and the client fell all the way back to a fresh ticket and a page
      // reboot. The token names that live session exactly; take over from it in place.
      // By CHARACTER, not account (backlog 333): #124 allows two characters per account, and
      // activeForAccount is the account's latest session — A's wifi blip must not kick B.
      const live = this.ctx.sessions.get(msg.token);
      const sitting = live?.charId !== undefined ? this.ctx.roster.activeForChar(live.charId) : undefined;
      if (live && sitting && sitting.inWorld && this.refuseOtherKind(sitting.system === true)) return;
      if (live && sitting && sitting.inWorld) {
        ticket = {
          accountKey: sitting.accountKey, accountName: live.accountName, charId: sitting.charId, expiresAt: Date.now() + 1_000, seatUntil: Date.now() + 1_000,
          ...(sitting.cellKey ? { cellKey: sitting.cellKey } : {}),
          ...(sitting.pose ? { pose: sitting.pose } : {}),
          ...(sitting.arenaQuest ? { arenaQuest: true as const } : {}), // finding 2585
        };
        log('info', 'conn.resume_over_live', { account: sitting.accountKey, name: sitting.name });
        metrics.authSuperseded.inc();
        sitting.peer.disconnect('SUPERSEDED', 'this character reconnected');
      }
    }
    // Finding 1719: the same after the window: a laptop opened again while its player is in the world on another
    // computer. Only while they ARE there: otherwise the page fetches a ticket and comes back by itself, as ever.
    const elsewhere = ticket ? undefined : this.ctx.resume.replacedOn(msg.token);
    if (!ticket && (this.ctx.resume.wasSuperseded(msg.token)
      || (elsewhere !== undefined && this.ctx.roster.activeForChar(elsewhere)?.inWorld === true))) {
      // OT3-1063 finding 407: this tab was replaced by a newer login of its character while its
      // link was dead. SUPERSEDED is terminal on the client; AUTH_FAILED made it fetch a fresh
      // ticket and log in again, kicking the newer tab (and replaying a stale outbox into it).
      metrics.auth.inc({ op: 'resume', result: 'superseded' });
      log('info', 'conn.resume_superseded', { ip: this.ip });
      this.disconnect('SUPERSEDED', 'this character was opened in another session');
      return;
    }
    if (!ticket) {
      this.authFail('resume', 'AUTH_FAILED', 'resume token expired or unknown');
      return;
    }
    if (this.refuseOtherKind(ticket.system === true)) return;
    // BY KEY, like the ticket path below. The parked ticket's accountName is the player's
    // display name -- the profile HANDLE once one is set (this.player.name = account.username)
    // -- and accounts are keyed by login name, so on any server where handles differ from
    // logins (every real one; the suite's harness accounts happen to coincide) a resume was
    // refused 'account no longer available' and the client fell back to a full page reboot
    // (s170 fresh65: 33 s instead of a 3 s redial; backlog 491).
    const account = await this.ctx.accounts.get(ticket.accountKey);
    if (account && this.refuseIfBanned('resume', account.name)) return;
    if (!account || account.banned) {
      this.authFail('resume', 'AUTH_FAILED', 'account no longer available');
      return;
    }
    // Character slots: resume returns to the SAME character the session was playing. A
    // ticket with no charId falls back to default resolution.
    let char: CharacterSummary | undefined;
    let doc: PlayerDoc | undefined;
    if (ticket.charId !== undefined) {
      char = account.characters?.find((c) => c.id === ticket.charId);
      if (char) {
        doc = await this.ctx.players.get(char.id);
        // THIS is the line whose absence stalled every resumed character's opening.
        this.applyCreationState(account, char, doc);
      }
    }
    if (!char && !this.isSystem) {
      // CARRY THE TICKET'S CHARACTER THROUGH. A ticket whose charId has no slot is not
      // exotic — it is every mid-chargen reconnect, because a provisional only becomes a
      // slot when creation finishes. Falling back with no requestedId resolved
      // latest-or-auto-create, i.e. silently resumed a DIFFERENT character; in the public
      // world (no world/character suffix contract) nothing would ever have said so. The
      // provisional path in resolveCharacter already knows how to honour the id.
      const rc = await this.resolveCharacter('resume', account, ticket.charId);
      if (!rc) return;
      char = rc.char;
      doc = rc.doc;
    }
    this.resumed = ticket;
    log('info', 'player.resume', { account: account.name, ip: this.ip, cellKey: ticket.cellKey ?? null });
    // The Welcome's playerRecord is what the CLIENT teleports to, and the doc's position is
    // only written on cell change / level-up / logout / sweep — so on a mid-cell reconnect it
    // is stale, and for a player who had died it is the respawn point. Resuming off it
    // rubber-banded players backwards on every reconnect (measured: 302.9 units, landing
    // exactly on respawnY). The ticket's parked pose is the live one, so prefer it.
    // ...and synthesize a doc when there is none yet (a player who joined and reloaded before
    // anything flushed still has a live pose worth returning to).
    const resumePos = ticket.cellKey && ticket.pose
      ? { cellKey: ticket.cellKey, x: ticket.pose.x, y: ticket.pose.y, z: ticket.pose.z }
      : undefined;
    const resumeDoc = resumePos ? { ...(doc ?? {}), position: resumePos } : doc;
    if (doc && !(ticket.cellKey && ticket.pose)) {
      // Loud, because falling back to the doc is exactly the rubber-band bug: whatever put
      // this session in-world without a parked pose needs finding, not silently tolerating.
      log('warn', 'player.resume_no_pose', {
        account: account.name, cellKey: ticket.cellKey ?? null, hasPose: !!ticket.pose,
      });
      metrics.resumeNoPose.inc();
    }
    this.finishAuth('resume', account, resumeDoc, true, char);
    if (!this.player) this.ctx.resume.putBack(msg.token, ticket); // finding 1258: sent to wait, the token is not spent
    // Put the session back where it was BEFORE Ready, so the join path re-sends the cell
    // and re-claims authority for the cell the player is standing in.
    if (this.player) {
      if (ticket.cellKey) this.player.cellKey = ticket.cellKey;
      if (ticket.pose) this.player.pose = ticket.pose;
      if (ticket.arenaQuest) this.player.arenaQuest = true; // finding 2585
    }
  }

  // A sim peer (isSystem, declared at hello) is infrastructure, not a user: it authenticates
  // with the shared server password — verified in checkAuthGate — never SSO. So it is exempt
  // from the SSO-only gate, but ONLY when a server password is actually configured. Without
  // that, a stranger could set system=true in hello to bypass SSO; requiring the (secret,
  // already-matched) password means only the operator's own peer clears this.
  private systemAuthAllowed(): boolean {
    return this.isSystem && (this.remoteKey !== undefined || this.ctx.config.server.password !== '');
  }

  // CL13: players sign in by SSO only (a ticket); account+password is infrastructure. It is
  // open to the sim peer (systemAuthAllowed), to a server the operator opted into harness
  // auth, and to loopback (the test suite, a local TestClient). this.ip is clientIp(): behind
  // the proxy it is the real client, and a gateway-spliced player carries the stamped address,
  // so a browser on a public address never reads as loopback here.
  private refusePasswordAuth(op: AuthOp): boolean {
    if (this.systemAuthAllowed() || this.ctx.config.login.allowHarnessAuth || isLoopback(this.ip)) return false;
    log('warn', 'conn.password_auth_refused', { ip: this.ip, op });
    this.authFail(op, 'AUTH_FAILED', 'this server uses single sign-on — no account/password');
    return true;
  }

  private async handleLogin(msg: SessionLoginRequest): Promise<void> {
    if (!this.checkAuthGate('login', msg.serverPassword, msg.account)) return;
    if (this.refusePasswordAuth('login')) return;
    // Phase B: an operator can turn the password path off entirely (SSO-only server).
    // Registration is gated separately by [login].allowRegistration.
    if ((this.ctx.config.auth.requireSso || !this.ctx.config.auth.allowPasswordLogin) && !this.systemAuthAllowed()) {
      this.authFail('login', 'AUTH_FAILED', 'this server uses single sign-on — no account/password');
      return;
    }
    if (this.refuseIfBanned('login', msg.account)) return;
    if (this.refuseHarnessAuth('login', msg.password)) return;
    const account = await this.ctx.accounts.verifyLogin(msg.account, msg.password);
    if (!account) {
      this.authFail('login', 'AUTH_FAILED', 'unknown account or wrong password');
      return;
    }
    if (this.refuseIfBanned('login', account.name) || account.banned) {
      if (this.state !== 'CLOSED') this.authFail('login', 'BANNED', 'account is banned');
      return;
    }
    const rc = await this.resolveCharacter('login', account, msg.characterId);
    if (!rc) return;
    this.finishAuth('login', account, rc.doc, false, rc.char);
  }

  // Phase B: redeem the one-time ticket the SSO callback handed the browser. The ticket is
  // the ONLY thing that crosses from the HTTP side — no provider access/refresh/ID token
  // ever enters this protocol.
  //
  // Bans are re-checked here, against the RESOLVED account. refuseIfBanned() on the
  // password path runs on the client-supplied name before verification, which is harmless
  // there (an unverified name gets refused either way); here the name is not supplied at
  // all, so the ban check MUST happen after resolution or it would not happen.
  private async handleLoginTicket(msg: SessionLoginTicket): Promise<void> {
    if (!this.checkAuthGate('ticket', msg.serverPassword)) return;
    if (msg.ticket.length === 0 || msg.ticket.length > 256) {
      this.authFail('ticket', 'AUTH_FAILED', 'malformed login ticket');
      return;
    }
    // PEEK, then spend it only once the join is committed. Claiming here burned the ticket on
    // every refusal below — world access, the chargen gate — and the client's reconnect ladder
    // then retried a credential that could never work again. One click on Public produced six
    // identical "already used" refusals and a switch that appeared to do nothing at all.
    const claimed = this.ctx.tickets.peek(msg.ticket); // <=60 s, not spent yet
    if (!claimed) {
      this.authFail('ticket', 'AUTH_FAILED', 'login ticket expired or already used');
      return;
    }
    const account = await this.ctx.accounts.get(claimed.accountKey);
    if (!account) {
      // The account existed when the ticket was minted; it disappearing inside 60 s means
      // an operator erased it mid-flow. Loud, because it should be impossible.
      log('warn', 'conn.ticket_account_gone', { ip: this.ip, account: claimed.accountKey });
      this.authFail('ticket', 'AUTH_FAILED', 'account no longer available');
      return;
    }
    if (this.refuseIfBanned('ticket', account.name) || account.banned) { // the list first: it has the reason (finding 2830)
      if (this.state !== 'CLOSED') this.authFail('ticket', 'BANNED', 'account is banned');
      return;
    }
    const rc = await this.resolveCharacter('ticket', account, msg.characterId);
    if (!rc) return;
    // The one fact three rounds of guessing needed: did the client's auth NAME a character?
    // Absent means the world falls back to latest-or-create, which is where every phantom
    // character and wrong-world refusal tonight came from.
    log('info', 'conn.auth_char', {
      account: account.name, sent: msg.characterId ?? null, resolved: rc.char?.id ?? null,
    });
    log('info', 'player.sso_login', { account: account.name, ip: this.ip });
    this.finishAuth('ticket', account, rc.doc, false, rc.char);
    // Committed (or refused). Spend it ONLY on success, so a refusal leaves the player with a
    // credential they can still use — on the world they came from, or on a retry here.
    if (this.state === 'AUTHED') this.ctx.tickets.claim(msg.ticket);
    else {
      // Refused after the peek reserved it: hand it back, or the reservation itself becomes
      // the spent-credential bug it was added to prevent.
      this.ctx.tickets.restore(msg.ticket);
      log('info', 'conn.ticket_kept', { reason: 'join refused', account: account.name });
    }
  }

  /** Findings 1257, 1258: [server] maxPlayers, judged in the same step that takes the place (core/worldline.ts).
   *  A system peer never counts and is never refused: it is the operator's own, and turning it away would be the
   *  server refusing to simulate its own world. A refusal leaves nothing behind: the caller hands the ticket back. */
  private refuseFull(op: AuthOp, accountKey: string, charKey: string, rank: number): boolean {
    if (this.isSystem) return false;
    const { roster, worldLine, resume, config, bans } = this.ctx;
    const max = config.server.maxPlayers, held = resume.seatsHeld();
    // Finding 2780: whoever was inside when the server stopped and is not back yet. Somebody who comes as another of their own characters takes the place of that one.
    // Not for a second tab of who is inside already: it needs no place, and their other character may still be on the way.
    let other: string | undefined;
    // Their own place: a session of this character that is still here, or one they dropped out of a moment ago.
    const own = roster.activeForChar(charKey) !== undefined;
    const before = this.ctx.insideBefore.kept((c) => roster.activeForChar(c) !== undefined, (a) => bans.isAccountBanned(a) !== undefined);
    for (const [c, a] of before) if (a === accountKey && !own && !before.has(charKey)) other ??= c; else held.set(c, a);
    const back = held.get(charKey) === accountKey || other !== undefined || (this.resumed?.seatUntil ?? 0) > Date.now();
    held.delete(charKey);
    // Findings 1026, 1038: while the loop is behind or the world runs slow it is full at the heads it has. Real places are still counted,
    // for staff and for whoever joins their party inside.
    const free = max - roster.humanCount - held.size, hold = Math.min(max, this.ctx.loopHold.cap(roster.humanCount) ?? max, this.ctx.simHold.door.cap(roster.humanCount) ?? max);
    const passes = hold < max && free > 0 // the others in line wait for the loop, not for this place
      && (rank >= 1 || this.ctx.social.partyMembers(accountKey).some((m) => m !== accountKey && roster.activeForAccount(m) !== undefined));
    const busy = hold < max && free > 0 && !passes;
    const place = own || passes || (back && roster.humanCount < max) ? 0
      : worldLine.place(accountKey, busy ? Math.min(free, hold - roster.humanCount - held.size) : free);
    if (place === 0) { worldLine.leave(accountKey); if (other !== undefined) this.ctx.insideBefore.leave(other); return false; }
    metrics.auth.inc({ op, result: 'full' });
    this.refundQueued(); // finding 658: waiting is not guessing
    this.disconnect('SERVER_FULL', `${busy ? 'The world is very busy right now, so newcomers wait for a place.' : `The world is full (${max} players).`} You are number ${place} in line and will be let in when it is your turn. Keep this page open.`);
    return true;
  }

  // forceRecord: send the doc even without an appearance. The appearance gate below exists
  // so a FRESH player still gets chargen — but a resumed player was in-world seconds ago and
  // must never be treated as fresh: withholding the record also withholds its position, so
  // the client stays wherever its boot URL dropped it instead of returning to where it was.
  private finishAuth(op: AuthOp, account: Account, doc?: PlayerDoc, forceRecord = false, char?: CharacterSummary): void {
    if (this.state !== 'HELLO_OK') return; // raced a disconnect while hashing
    const accountKey = account.name.toLowerCase();
    // OT3-503: ONE LAYER PER CHARACTER. Checked before anything below supersedes, adds to the
    // roster or touches the doc: a session refused here leaves nothing behind (a ticket is
    // handed back by the caller, since the state never reaches AUTHED).
    const elsewhere = this.isSystem ? undefined : this.ctx.layerAdmit?.(accountKey);
    if (elsewhere !== undefined) {
      metrics.auth.inc({ op, result: 'layer' });
      // Slice 3: a layer this gateway routes is named to the client, which redials it (a stale
      // tab or a hand-typed /w/ path lands where the character plays, newcomer-wins there as
      // in one world). A holder no longer routed (maxLayers lowered) can only be refused.
      if (elsewhere.wsPath !== undefined) this.redirect(elsewhere.wsPath, 'this character plays in another layer of the world');
      else this.disconnect('SUPERSEDED', `this character is playing in another layer of the world (${elsewhere.layer})`);
      return;
    }
    if (this.refuseFull(op, accountKey, char?.id ?? accountKey, account.rank)) return;
    metrics.auth.inc({ op, result: 'success' });
    // One session per character: the newcomer wins and the sitting session is dropped with
    // SUPERSEDED, which the client turns into "this character was opened elsewhere". Per
    // CHARACTER, not account: the same account on a DIFFERENT character (phone on A, laptop
    // on B) is two players, not a takeover. System peers have no character and key on the
    // accountKey default, so they still supersede each other.
    const existing = this.ctx.roster.activeForChar(char?.id ?? accountKey);
    // OT3-1063 finding 550: this session holds the character's record from here on. BEFORE the
    // sitting one goes, whose cleanup forgets the record unless somebody else holds it.
    if (!this.isSystem) this.ctx.players.claim(char?.id ?? accountKey, this);
    if (existing) {
      metrics.authSuperseded.inc();
      existing.peer.disconnect('SUPERSEDED', 'this character was opened in another session');
    }
    // ...and the PARKED session too: a stale tab whose drop parked a resume ticket would
    // otherwise resume inside the window and supersede this fresh boot (backlog 408).
    if (char) this.ctx.resume.revokeChar(char.id, op !== 'resume');
    this.account = account;
    // Onboarding: the unique public handle is the display name everywhere once set; the
    // account name remains the private login identifier.
    // player.name is PEER-VISIBLE (PlayerJoinWorld, nametags, chat) AND is how admin
    // commands, bans and resume address a player. The `?? account.name` fallback therefore
    // leaks the login identifier (an SSO account's name claim is the person's real name) to
    // peers whenever no username is set — but removing it here breaks every name-based
    // lookup at once. The fix is to guarantee a username: set [login] requireProfile = true,
    // which refuses SessionReady until one exists, and this fallback becomes unreachable.
    // ponytail: config guarantee, not a second name-resolution path.
    // Finding 2039: a sign-in name that is an e-mail address (the setup's owner, the Accounts page's "Add someone") is never
    // shown: such an account is called as a new sign-in account is, and is found by its account key as before.
    const publicName = !this.isSystem && account.name.includes('@') ? `Outlander-${this.ctx.social.wireId(accountKey).slice(1, 7)}` : account.name;
    this.player = this.ctx.roster.addAuthed(account.username ?? publicName, accountKey, account.rank, this, this.ip, char?.id ?? accountKey);
    const created = Date.parse(account.createdAt);
    if (!this.isSystem && account.rank === 0 && Number.isFinite(created)) {
      this.player.probationUntil = created + this.ctx.config.limits.probationHours * 3_600_000;
      this.player.accountCreatedAt = created;
    }
    // Character slots: every persistence path keys on charId from here on. System peers
    // keep the accountKey default (no character; marked ephemeral below).
    if (char) {
      this.ctx.accounts.touchCharacter(account, char.id);
    }
    this.player.simulatesActors = this.simulatesActors;
    if (this.quietTurn) this.player.quietTurn = true;
    this.player.system = this.isSystem;
    if (this.isSystem) allowLargeMessages(this.ws); // finding 1875: it speaks for everybody at once
    // A sim peer owns no character: keep it out of players/ entirely rather than writing a
    // doc that would be restored onto the next freshly spawned peer.
    if (this.isSystem) this.ctx.players.markEphemeral(this.player.charId);
    // A character still IN character creation is not saved. Morrowind's opening is a scripted
    // sequence — the census office, the paperwork, the race/class/birthsign prompts — and a doc
    // captured partway through restores a half-built character into a script that has already
    // moved past the step that built it. What comes back is not the state that was saved.
    //
    // Gate on creationInProgress, NOT on `completed`: slots predating that flag are finished
    // but unflagged, and suppressing THEM would discard real characters. resolveCharacter
    // works out which is which from evidence (a journal entry, or a position outside the
    // chargen cells) and self-migrates the flag; this reuses that answer rather than
    // second-guessing it. Cleared when ChargenComplete arrives (below).
    else if (this.creationInProgress) {
      // Finding 552: an id with no slot that logs in (a resume goes on in the same engine) is a page
      // that just booted a new game: a first creation, or one started again by a reload.
      if (this.provisionalCharId !== undefined && op !== 'resume') this.ctx.creationRestarted?.(this.player.charId);
      this.ctx.players.suppressSaves(this.player.charId);
    }
    // Finding 550: taken over from a session still in creation, whose release no longer clears it.
    else this.ctx.players.allowSaves(this.player.charId);
    // Visible to authority: a cell with a player still creating their character must NOT be
    // simulated by the peer, and the cells cannot be named — the walk from the prison ship to
    // the census office is ordinary Seyda Neen exterior, where the guard who escorts you
    // stands. Only "who is standing here" identifies it.
    this.player.inChargen = this.creationInProgress;
    // The single fact the chargen sanctuary turns on, and until now it was invisible: three
    // separate diagnoses of "the guard does not escort me" each had to INFER this from anchor
    // counts, and inference is what got them wrong. State it.
    log('info', 'conn.chargen_state', {
      world: this.ctx.worldId, player: this.player.name, charId: this.player.charId,
      inChargen: this.creationInProgress,
    });
    this.state = 'AUTHED';
    clearTimeout(this.systemAuthTimer);
    this.authing = false;
    const sessionToken = randomBytes(16).toString('hex');
    this.sessionToken = sessionToken;
    // Phase B: /auth/link/:provider authenticates with this token, so it must be
    // resolvable for exactly as long as the socket lives (cleanup() drops it).
    this.ctx.sessions.add(sessionToken, accountKey, account.name, this.player.charId);
    // playerRecord: only a doc with an appearance skips chargen — a position-only doc
    // (player quit mid-chargen after a cell change) must not.
    // THE BOUNTY THIS WORLD HOLDS THEM TO, not the doc's. A guest's own doc carries their home
    // campaign's number; the peer's guards read the world's (seedBounty: the host's record, or
    // the party's shared one). The client restored the doc's, so a guest wanted at home was
    // offered pay-or-jail by every guard here while the peer's guards ignored them -- and a
    // guest who was clean at home walked past guards the peer had hunting them.
    this.ctx.quests.seedBounty(this.player);
    const explored = this.ctx.m7.exploredFor(this.player); // backlog 260: own map, or the campaign's when shared
    // OT3-278 outbox: the applied seq from the doc this session plays (what a restart kept).
    if (this.outbox) {
      this.player.oseqApplied = this.ctx.players.getCached(this.player.charId)?.oseq ?? doc?.oseq ?? 0;
      if (this.player.oseqApplied > 0) {
        this.player.replaysUntil = Date.now() + REPLAY_NOTE_MS; // finding 1445
        this.player.replayCell = this.ctx.players.getCached(this.player.charId)?.position?.cellKey; // finding 1501
      }
      // The client drops what it holds at or below the Welcome's number: it has to be on disk.
      if (this.ctx.players.unsaved(this.player.charId)) this.ctx.players.commitKeys([this.player.charId]);
    }
    // OT3-1063 finding 063: before the record (the client restores its attributes from it).
    if (doc?.appearance && !this.isSystem && !this.creationInProgress) this.ctx.abilityRepair?.(this.player.charId, doc);
    if (doc?.appearance && !this.isSystem && !this.creationInProgress) this.ctx.stuckRepair?.(this.player.charId, doc);
    if (doc?.corprus && !this.isSystem) this.ctx.m7.corprusAtLogin(this.player.charId); // finding 2678
    creditListed(this.player, this.ctx.players.getCached(this.player.charId)?.gives ?? doc?.gives); // finding 1381
    const record = doc && (doc.appearance || forceRecord)
      ? { ...forThePage(doc), huntsSeen: undefined /* the server's own, 2125 */, ...(doc.stats ? { stats: settledBars(doc.stats) } : {}), // finding 1126
          bounty: this.player.bounty ?? 0, ...(explored ? { explored } : {}),
          // OT3-278: what the server changed since the last declaration, [] = nothing; only
          // an outbox client reads it (warm-resume inventory reconcile, global.lua restoreTick).
          ...(this.outbox ? { invSrv: this.ctx.players.getCached(this.player.charId)?.invSrv ?? doc.invSrv ?? [] } : {}),
          ...(this.outbox ? { barClaims: this.ctx.players.getCached(this.player.charId)?.barClaims ?? doc.barClaims ?? { heard: 0, life: 0 } } : {}), // finding 2601
          ...(this.outbox ? { saidNo: this.ctx.world.saidNo.of(this.player.charId) } : {}) } // finding 2515
      : null;
    // serverSeq = binary seq already consumed for this connection (0: none yet).
    this.player.downedFlags = this.ctx.config.rules.downed === true; // OT3-323: /live rules.downed on checks this
    this.sendText(
      welcome(this.player.id, sessionToken, this.ctx.motd(), this.outSeq, record, {
        pvp: this.ctx.config.rules.pvp,
        duels: this.ctx.config.rules.duels !== false, // a duel is consent even with pvp off
        // OT3-88: enforced by the engine on both sides; clamp to the engine's slider range.
        difficulty: Math.max(-500, Math.min(500, Math.round(this.ctx.config.rules.difficulty))),
        renderLod: this.ctx.config.limits.renderLod,
        lodNearRadius: this.ctx.config.limits.lodNearRadius,
        lodMidRadius: this.ctx.config.limits.lodMidRadius,
        ...(this.ctx.config.limits.lodPartyMid === true ? { lodPartyMid: true } : {}), // OT3-3660
        lodNearMaxAvatars: this.ctx.config.limits.lodNearMaxAvatars,
        ...((this.ctx.config.limits.lodNearRoomAvatars ?? 0) > 0 ? { lodNearRoomAvatars: this.ctx.config.limits.lodNearRoomAvatars } : {}), // finding 1912
        clientAuthority: this.ctx.config.limits.clientAuthority,
        hitPrediction: this.ctx.config.rules.hitPrediction === true, // OT3-1093: off unless set
        ...(this.isSystem && this.ctx.config.rules.strayMonstersGoHome === true ? { strayHome: true } : {}), // finding 1796: the simulator's business
        ...(this.isSystem && (this.ctx.config.rules.respawnGraceSeconds ?? 5) !== 5 ? { respawnGrace: this.ctx.config.rules.respawnGraceSeconds } : {}), // finding 2430
        flashes: true, // OT3-3667
        playerCollision: this.ctx.config.rules.playerCollision === 'on', // OT3-278
        // OT3-450: which social buttons the page offers (the server decides each use anyway).
        inspect: this.ctx.config.social?.inspect ?? 'party',
        summon: this.ctx.config.social?.summonFriend === true,
        ...(this.ctx.config.rules.downed === true ? { downed: { // OT3-294
          holdMs: Math.round((this.ctx.config.rules.reviveHoldSec ?? 5) * 1000), range: this.ctx.config.rules.reviveRange ?? 150,
          protectMs: Math.round((this.ctx.config.rules.reviveProtectSec ?? 3) * 1000), reviveBy: this.ctx.config.rules.reviveBy ?? 'anyone',
          // part 4: the longest bleed-out, for the peer's safety net (holdMs + this + slack)
          bleedMaxMs: Math.round(Math.max(0, ...(this.ctx.config.rules.bleedOutSec ?? [45, 30, 15])) * 1000),
        } } : {}),
        simulated: this.ctx.config.simPeer.enabled || this.ctx.worldPeer() !== undefined,
        ...(this.player.oseqApplied !== undefined ? { oseq: this.player.oseqApplied } : {}), // OT3-278
        respawn: {
          cellKey: this.ctx.config.rules.respawnCellKey, x: this.ctx.config.rules.respawnX,
          y: this.ctx.config.rules.respawnY, z: this.ctx.config.rules.respawnZ,
        },
      },
      (account.characters ?? []).map(({ id, name, lastPlayedAt }) => ({ id, name, lastPlayedAt })),
      char?.id ?? '',
      {
        required: this.ctx.config.login.requireProfile && !this.isSystem
          && (account.email === undefined || account.username === undefined),
        ...(account.username !== undefined ? { username: account.username } : {}),
        // The owner's own email, in the one message that only the owner receives.
        ...(account.email !== undefined ? { email: account.email } : {}),
      }),
    );
    this.ctx.hooks.playerAuthed({ id: this.player.id, name: this.player.name, rank: this.player.rank });
    log('info', 'player.authed', { id: this.player.id, name: this.player.name, ip: this.ip });
    this.ctx.admin.recordLogin(this.player); // OT3-186
  }

  private refuseEnterUnsimulated(detail: string, cellKey: string | undefined): void {
    const p = this.player!;
    this.ctx.simHealth!.noteRefused(this.ip);
    const saved = this.ctx.players.getCached(p.charId)?.position;
    const pose = p.pose ?? (saved && saved.cellKey === cellKey
      ? { x: saved.x, y: saved.y, z: saved.z, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } : undefined);
    if (!this.ctx.bans.isAccountBanned(p.accountKey)) {
      this.ctx.resume.park(this.sessionToken, {
        accountKey: p.accountKey, accountName: p.name, charId: p.charId,
        ...(cellKey && pose ? { cellKey, pose } : {}),
      });
    }
    this.disconnect('SHUTDOWN', detail, { recovering: true });
  }

  /** Finding 2780: signed out on purpose, removed or banned (an address, too): nobody keeps a place for them. */
  private leftForGood(): boolean { return this.leftDeliberately || this.serverCloseCode === 'KICKED' || this.serverCloseCode === 'BANNED'; }

  /** Finding 1025: who is sent away by the valve did not drop out of a place. They keep the one they came back to, for as
   *  long as it was kept, and take none: each dial of the wait renewed it, and the world was "full" with places free. */
  private seatHad(): number { return this.resumed?.seatUntil ?? 0; }

  /** OT3-308: like refuseEnterUnsimulated, but SERVER_FULL (the world is up, just busy) and not
   *  counted as an outage refusal. The parked resume ticket brings the redial back to this character. */
  private refuseEnterBusy(detail: string, cellKey: string | undefined): void {
    const p = this.player!;
    this.refundQueued();
    const saved = this.ctx.players.getCached(p.charId)?.position;
    const pose = p.pose ?? (saved && saved.cellKey === cellKey
      ? { x: saved.x, y: saved.y, z: saved.z, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } : undefined);
    if (!this.ctx.bans.isAccountBanned(p.accountKey)) {
      this.ctx.resume.park(this.sessionToken, {
        accountKey: p.accountKey, accountName: p.name, charId: p.charId,
        ...(cellKey && pose ? { cellKey, pose } : {}),
        seatUntil: this.seatHad(),
      });
    }
    this.disconnect('SERVER_FULL', detail);
  }

  private handleReady(): void {
    if (!this.player) return;
    // OT3-301: ENTERING is refused like joining. A session that passed hello before the outage
    // (it sat at the profile prompt or the character picker) or whose character stands in a
    // region whose peer is down would otherwise walk into frozen NPCs. Same retryable SHUTDOWN;
    // a resume ticket is parked so the client's redial comes back to this character in place.
    if (!this.isSystem) {
      const at = this.player.cellKey ?? this.ctx.players.getCached(this.player.charId)?.position?.cellKey;
      const outage = this.ctx.simHealth?.refusal(at);
      if (outage !== undefined) { this.refuseEnterUnsimulated(outage, at); return; }
      // OT3-308: a busy peer takes no new grid; the redial (SERVER_FULL is transient) is the queue.
      // OT3-704: with no cell known yet there is nothing to judge here: the first placement is
      // the entry (a new character's is a chargen room, which the peer never simulates; a soak
      // bot's or a lost position's can be anywhere), and it is judged when it comes.
      if (at === undefined && this.ctx.simAdmit) this.admitAtPlacement = true;
      else {
        const busy = this.ctx.simAdmit?.(at, this.player.rank, this.player);
        if (busy !== undefined) { this.refuseEnterBusy(busy, at); return; }
      }
    }
    this.state = 'IN_WORLD';
    this.plainUntil = Date.now() + LOGIN_PLAIN_MS;
    if (this.isSystem) { const p = this.player; p.sheetsWithLogin = true; guardedImmediate('sheets_with_login', () => { p.sheetsWithLogin = false; }); } // finding 1878
    // OT3-282: the script-class table goes FIRST, ahead of every sync below that can start a
    // script (GlobalScriptsSync) or feed one (JournalSync, GlobalVarSync). See PROTOCOL.md.
    this.ctx.quests.sendScriptClasses(this.player);
    this.ctx.quests.sendMemberWrites(this.player); // finding 130 (OT3-1594): the cross-cell writes to watch
    metrics.joinLatency.observe({}, (Date.now() - this.openedAt) / 1000);
    this.ctx.combatLinger?.onRejoin(this.player.charId); // OT3-278: the old body leaves first
    this.ctx.roster.joinWorld(this.player);
    if (!this.isSystem) this.ctx.busy?.joined(this.player); // finding 1906
    this.ctx.onPlayerJoined?.(this.player);
    // OT3-294: a down this character left behind (the connection dropped while downed) goes on
    // with the time away taken off; before the occupant sync so every viewer hears it once.
    this.ctx.downed?.onJoin(this.player);
    // Finding 2600: before the simulator is given the sheet below: a body waiting out its death is built lying down.
    const fell = this.ctx.tellUntoldDeath?.(this.player) === true;
    // CHAT SCROLLBACK. The feed lives in the page and a world change now RELOADS the page, so
    // every switch wiped the conversation and a player arriving anywhere saw an empty box with
    // no idea what was being discussed. Replayed as ordinary ChatMessage events, oldest first,
    // so the client renders them through the path it already has — history is not a different
    // kind of message, it is the same messages, earlier.
    this.ctx.replayChat?.(this.player);
    this.ctx.world.sendKillCounts(this.player);
    // RECORDS BEFORE THE EQUIPMENT THAT NAMES THEM. A player-made ring on someone's hand
    // arrived as a net id the joiner could not resolve yet (RecordsSync came four lines
    // later) and the puppet was dressed once, with a placeholder, and never again.
    this.ctx.m7.onJoinWorld(this.player); // M7 clock + weather + RecordsSync at join
    // Backlog 230: who this character has talked to. The doc keeps ref KEYS and the welcome
    // is JSON, so it goes as its own LSER event, where a ref decodes to an object the client
    // can flag again.
    const talkedTo = (this.ctx.players.getCached(this.player.charId)?.talkedTo ?? [])
      .map(parseRefKey).filter((r): r is ObjRef => r !== null).map(objRefToJs);
    if (talkedTo.length > 0) this.player.peer.sendEvent('SelfTalkedTo', { list: talkedTo });
    // OT3-3428: a page that lost its line before it heard so still takes a refused talk for the first one (finding 2272).
    const unheard = Object.keys(this.ctx.players.getCached(this.player.charId)?.unheard ?? {}).map(parseRefKey).filter((r): r is ObjRef => r !== null).map(objRefToJs);
    if (unheard.length > 0) this.player.peer.sendEvent('TalkNotCounted', { list: unheard });
    const rec = this.ctx.players.getCached(this.player.charId); // finding 915: what a killed server left open
    if (rec?.undoneTakes) this.ctx.world.rememberUndone(this.player, rec.undoneTakes, rec.inventory ?? []); // finding 1559
    this.ctx.insideBefore.cameBack(this.player.charId); // finding 2780
    if (rec?.exited) this.ctx.players.update(this.player.charId, (doc) => { delete doc.exited; }); // finding 2780
    if (rec?.openTakes) {
      this.ctx.world.resumeOpenTakes(this.player, rec.openTakes, rec.inventory ?? []);
      const undone = undoneTakes(this.player.charId);
      this.ctx.players.update(this.player.charId, (doc) => { delete doc.openTakes; if (undone) doc.undoneTakes = undone; });
    }
    syncStateOnJoin(this.ctx.stateCtx, this.player); // M2 late-joiner appearance/equipment sync
    this.ctx.quests.sendJournalSync(this.player); // M6 full journal state at join
    this.ctx.quests.sendGlobalSync(this.player); // Phase 4 character-shadowed quest globals
    this.ctx.world.sendFarContainers(this.player); // finding 498 (OT3-1882): the far chests those scripts count, first
    this.ctx.quests.sendScriptsSync(this.player); // backlog 219: the campaign's running global scripts
    this.ctx.quests.onCharacterBack(this.player); // finding 1560
    this.ctx.quests.sendOpenMenus(this.player); // OT3-1849 (finding 436): choice menus not answered yet
    // OT3-278 (state F9): the restore set is out. The client holds MWScript shut for a returning
    // character until this (and its own record pass) has landed; same socket, so in order.
    this.player.peer.sendEvent('RestoreDone', {});
    // OT3-278 (state F10): the record's size, per section, once per join.
    if (!this.isSystem) {
      const joinDoc = this.ctx.players.getCached(this.player.charId);
      if (joinDoc) {
        checkDocSize(joinDoc, { charId: this.player.charId, name: this.player.name, accountKey: this.player.accountKey },
          this.ctx.config.limits.playerDocSoftBytes ?? 0, (k, kind) => this.ctx.moderation.noteAnomaly(k, kind));
      }
    }
    this.ctx.social.onJoin(this.player); // Phase C FriendList + presence to friends
    if (!this.isSystem) this.ctx.trades?.rejoin(this.player); // OT3-953: a trade a dropped connection left
    if (fell) this.ctx.trades?.end(this.player, 'downed'); // finding 370: a corpse is out of the trade
    if (!this.isSystem) this.ctx.pvpConsent?.rejoin(this.player, fell); // finding 2602: ...and a duel
    // M8 resume completeness: a rejoin-in-place gets everything a fresh join gets
    // (PlayerList, M2 appearance/equipment/stats, JournalSync, WorldTime, weather,
    // RecordsSync) PLUS the cell it left off in — peers are told where the player is,
    // the cell delta doc is replayed, and cell authority is re-claimed. Without this last
    // step a resumed client would stand in an un-synced cell holding nothing.
    if (this.resumed && this.player.cellKey) {
      const { cellKey, pose } = this.player;
      for (const p of this.ctx.roster.inWorld()) {
        if (this.player.system === true && p.id !== this.player.id) continue;
        // Same rule as the join sync below: a fabricated (0,0,0) is a teleport order on the
        // peer, so a resume with no stored pose must not send one.
        if (!pose) continue;
        if (p.id !== this.player.id && p.system !== true && !cellsVisible(p.cellKey, cellKey)) continue;
        if (this.player.system !== true && (this.ctx.crowdView?.isFull(p, this.player) || this.ctx.crowdView?.apart(p, this.player))) continue; // findings 2290, 2241: the tick introduces them when they are to be shown
        p.peer.sendEvent('PlayerCellChange', { id: this.player.id, cellKey, x: pose.x, y: pose.y, z: pose.z });
        if (this.player.system !== true) this.ctx.crowdView?.noteTold(p, this.player);
      }
      this.ctx.world.sendCellStateAround(this.player, cellKey);
      this.ctx.world.authorityEnter(this.player, cellKey);
    }
    // WHERE EVERYONE ELSE IS. Position is only ever RELAYED, so a joiner learned about the
    // players already in the world when one of them next moved — a player standing still was
    // invisible indefinitely, and a joiner who never moved was invisible to them. Send the
    // occupancy we already track, in the same PlayerCellChange shape the client handles, so
    // both directions are populated at join instead of on the next twitch.
    this.ctx.crowdView?.forgetUnshown(this.player); // OT3-3383
    this.sendVisibleOccupants(this.player);
    // The peer is in the world: authenticated, content-checked, joined. THIS is ready.
    if (this.isSystem) {
      const peerRegion = this.ctx.simPeers?.keyOfAccount(this.player.name);
      this.ctx.simPeers?.noteHello?.(peerRegion ?? 'world');
      this.ctx.peerQuarantine?.wrap(peerRegion ?? 'world', this.player.peer); // OT3-278
      // OT3-391: outermost, so an id it leaves out never counts as a message in flight.
      this.ctx.peerGuard?.wrap(this.player.peer);
      for (const p of this.ctx.roster.inWorld()) if (p.system !== true) sendEffectsToPeer(p, this.player, true); // finding 865
      // Put it to work NOW rather than on the next 5s tick: until it has been given anchors
      // it holds nothing, and every player already here is watching a loading screen until
      // it does. That pass is also what announces readiness — server.ts owns the signal,
      // because only it knows which cells the peer actually claimed.
      const waiting = this.ctx.roster.inWorld().filter((p) => p.simReadyTold === false);
      this.ctx.onPeerJoined?.();
      // Tell everyone already waiting. A player who joined while the peer was still booting
      // is behind a loading screen for exactly this moment; without the push they would sit
      // out the client's ceiling instead, which is the fixed-delay guess all over again.
      for (const p of this.ctx.roster.inWorld()) {
        if (p.system === true) continue; // it is the subject of the announcement
        if (p.simReadyTold === true && waiting.includes(p)) continue; // finding 861: the pass above told them
        // Only those it is about to simulate for: not yet placed, or in a cell nobody holds.
        if (p.cellKey !== undefined && this.ctx.world.holderOf(p.cellKey) !== undefined) continue;
        // OT3-205: only the players this peer's REGION covers.
        if (p.cellKey !== undefined && this.ctx.regionOfCell && peerRegion !== undefined
          && this.ctx.regionOfCell(p.cellKey) !== peerRegion) continue;
        tellSimReady(p, true);
      }
    } else {
      // A human joining an already-simulated world gets the answer immediately, so the
      // common case never holds at all. Absent (no peer configured — a test server, or
      // single-player) means nothing will ever simulate for them: say ready and let them
      // play, rather than holding a screen forever for something that is not coming.
      tellSimReady(this.player, this.ctx.simReady?.(this.player.cellKey) ?? true);
    }
    this.ctx.hooks.playerJoinWorld({ id: this.player.id, name: this.player.name, rank: this.player.rank });
  }
}
