// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M1 movement relay: occupancy/visibility rules and the 66 ms PlayerMoveBatch tick.
// Visibility = same cellKey, or both exterior ("x,y" ints) with Chebyshev distance <= 1.
// A player with no cellKey yet is visible to nobody (the client sends PlayerCellChange
// right after Ready).
//
// M9 capacity: cell-granular visibility alone makes one busy cell an N x N pose mesh, and
// the binding constraint at 64 co-located players is CLIENT cost (render + interpolate 63
// avatars on top of the NPCs), not bandwidth. So on top of the cell rule this module adds
// interest management (distance culling with hysteresis and a nearest-K floor) and LOD
// (send rate as a function of distance). Both shrink what each client must draw.

import { metrics } from '../metrics';
import type { Player, Roster } from './players';
import type { Config } from '../config';
import { MSG_PLAYER_MOVE_BATCH, packEnvelope, nextBroadcastSeq } from '../proto/envelope';
import { packMoveBatch, packMoveBatchFrame, type PlayerPose } from '../proto/movement';
import { MSG_PLAYER_STATE_BATCH, packPlayerStateBatch } from '../proto/input';

// Phase 3: how long a peer-authored pose stays authoritative without a refresh. Comfortably
// past two peer frames (the peer streams at ~20 Hz), and short enough that a dead peer's
// last word does not pin players for perceptible time.
import { PEER_POSE_FRESH_MS } from './players';
import { guardedInterval } from './beat';

// 66 ms. A 50 ms tick (matching the peer's 20 Hz avatar cadence) was tried for s172 #179 and measured
// no gain over the host's own run-to-run noise (p50 425-525 ms either way) for ~33% more near-tier
// traffic, so it was reverted (#181).
export const BATCH_INTERVAL_MS = 66;
// ON ARRIVAL, AT THE CLIENT'S RATE (relayNow). player.lua sends at 15 Hz (SEND_INTERVAL); this is
// that interval with room for jitter, so an honest client's every pose goes out as it lands and
// a faster one (moveMsgsPerSec allows 40) cannot multiply the fan-out: the extra poses wait for
// the tick, which only ever sends the newest.
export const RELAY_MIN_MS = 50;
// Sanity bound on a pose, not a world size: 512000 (62.5 cells) left Tamriel Rebuilt's mainland,
// which reaches cell -60 (~491k units), 2.5 cells of headroom, and past it a player was invisible
// and frozen to everyone else with no message. 4,000,000 is ~488 cells; poses travel as float32
// (proto/movement.ts), whose ULP at 4M is 0.25 units, still sub-visible.
export const MAX_ABS_COORD = 4_000_000;

const EXTERIOR_RE = /^(-?\d+),(-?\d+)$/;

// THE CHARGEN SANCTUARY. Morrowind's opening — the Imperial Prison Ship and the Census and
// Excise Office — is driven entirely by Morrowind.esm's own mwscripts, and the engine writes
// `chargenstate` exactly once (worldimp.cpp): every step toward -1 is those scripts running.
// Anything that stops them running on the PLAYER'S machine stalls character creation forever.
//
// So these cells are local-only, in two independent senses that happen to share this test:
//   - persisted world state never replays into them (a first character taking the release
//     papers must not delete them for every later one), and
//   - the sim peer never simulates them: holding one makes the client attach puppets over the
//     chargen actors and disable their AI, after which nobody advances the sequence at all.
//
// Matched by NAME because that is all either side has in common: the client reports a cellKey
// string and the server has no cell records. EXACT names (backlog 385): a substring on
// "census" made every Tamriel Rebuilt Census and Excise office a sanctuary. The same test
// exists in scripts/mp/objects.lua and global.lua; keep the three in step. The `?nomw` demo
// (Example Suite) has no chargen cell -- it boots straight into the Village exterior.
export function isChargenCell(cellKey: string | undefined): boolean {
  const k = String(cellKey ?? '').toLowerCase();
  return k === 'seyda neen, census and excise office' || k === 'imperial prison ship';
}

/** Finding 2241: in the two rooms of the opening somebody who is still making their character meets no strangers: they
 *  see none there, and none sees them. (On the dock and in the courtyard they meet like anybody.) */
const apartInCreation = (a: Player, b: Player): boolean =>
  (a.inChargen === true || b.inChargen === true) && isChargenCell(a.cellKey) && isChargenCell(b.cellKey);

/** OT3-278: where Morrowind's opening can put a character: the two chargen rooms and the
 *  Seyda Neen exteriors around the dock and the census office (-2,-9 and its neighbours).
 *  Bounds what being in creation explains (connection.ts same-cell jumps): a character
 *  parked unfinished elsewhere is judged like anyone. */
export function isChargenArea(cellKey: string | undefined): boolean {
  if (isChargenCell(cellKey)) return true;
  const e = parseExterior(String(cellKey ?? ''));
  return e !== null && Math.abs(e.x + 2) <= 1 && Math.abs(e.y + 9) <= 1;
}

/** The exteriors of isChargenArea: the dock, the courtyard and the cells around them. */
export const CHARGEN_EXTERIORS: readonly string[] = [-3, -2, -1].flatMap((x) => [-10, -9, -8].map((y) => `${x},${y}`));

// Finding 1022: a crowded server asks this a hundred thousand times a second about a few dozen cells. A client names
// cells too, so the memory is bounded: it is emptied when it is full, and filled again by the cells in use.
export const CELL_MEMO_MAX = 4096;
const parsed = new Map<string, Readonly<{ x: number; y: number }> | null>();
export function parseExterior(cellKey: string): Readonly<{ x: number; y: number }> | null {
  let e = parsed.get(cellKey);
  if (e === undefined) {
    const m = EXTERIOR_RE.exec(cellKey);
    e = m ? { x: parseInt(m[1]!, 10), y: parseInt(m[2]!, 10) } : null;
    if (parsed.size >= CELL_MEMO_MAX) parsed.clear();
    parsed.set(cellKey, e);
  }
  return e;
}

const NO_CELLS: readonly string[] = [];
const around = new Map<string, readonly string[]>();
/** The 8 exterior cells around an exterior one, in the order near() visits them; none for an interior. */
export function cellsAround(cellKey: string): readonly string[] {
  let keys = around.get(cellKey);
  if (keys === undefined) {
    const e = parseExterior(cellKey);
    const out: string[] = [];
    if (e) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (dx !== 0 || dy !== 0) out.push(`${e.x + dx},${e.y + dy}`);
    keys = e ? out : NO_CELLS;
    if (around.size >= CELL_MEMO_MAX) around.clear();
    around.set(cellKey, keys);
  }
  return keys;
}

// The cells one sim peer may claim: ONLY the cell it stands in.
//
// It is tempting to claim the 3x3 block the engine has LOADED, and this did. That is wrong,
// and wrong in the worst direction. OpenMW hard-clamps `[Game] actors processing range` to
// 7168 units (components/settings/categories/game.hpp — capped deliberately, bug #1876) while
// an exterior cell is 8192 units wide (Constants::CellSizeInUnits). A peer therefore cannot
// tick actors across a whole neighbouring cell no matter what it has loaded: most of that
// block is outside its processing radius. Claiming it anyway produces a cell with a holder
// that never simulates it — players standing there watch frozen NPCs while the server reports
// the cell as healthily held, and authority.silent_peer cannot catch it because the peer IS
// producing frames, just for other cells.
//
// An unheld cell is visible and fixable. A silently unsimulated one is neither.
//
// ponytail: one cell per ANCHOR — which is not the same as one cell per peer, and the
// difference matters. A peer takes a LIST of anchors (server.ts simPeerPass), so a single
// process covers every occupied cell in the world; coverage costs anchors, which are cheap,
// not processes, which are not. Widening an anchor's reach beyond its own cell needs the peer
// placed at the cell CENTRE (half-diagonal 5793 < 7168, so the anchor is fully covered) and a
// real measurement of what its processing radius reaches — not an assumption about what is
// loaded.
//
// This function stays one cell: it is what the peer's OWN avatar claims when it walks. The
// 3x3 around each PLAYER is held separately (server.ts heldRing), which became safe once both
// preconditions above held: one anchor per player at their live position (not one per cell,
// where the last player seen won), resent every 2 s. Every NPC a client processes is then
// within the same radius of an anchor on the peer, so a held neighbour is simulated, not a
// statue. worldstate hears() relays the ring beyond that to the peer.
export function loadedCells(cellKey: string): string[] {
  return [cellKey];
}

export function cellsVisible(a: string | undefined, b: string | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  if (a === b) return true;
  const ea = parseExterior(a);
  const eb = parseExterior(b);
  if (!ea || !eb) return false;
  return Math.abs(ea.x - eb.x) <= 1 && Math.abs(ea.y - eb.y) <= 1;
}

// ------------------------------------------------- interest management + LOD

// Radii are pre-SQUARED and rates pre-converted to tick strides: the recipient x sender
// inner loop runs ~62k times/s at 64 co-located players, so it must not take a sqrt, do a
// division, or allocate.
export interface InterestSettings {
  cull: boolean; // false when interestRadius = 0 (culling off; LOD still applies)
  enterR2: number; // must be within this to ENTER a peer's view
  exitR2: number; // stays in view until beyond this — strictly wider than enterR2
  minPeers: number; // nearest-K floor: always in view, radius or not
  /** OT3-197: display cap. A recipient is sent at most this many other players (the nearest, with
   *  party members always included). 0 = no cap. Applied after the nearest-K floor. */
  maxVisible: number;
  /** OT3-2773: at the display cap, whoever is in view counts this much nearer (0.8 = a fifth), and in a room, where
   *  d2 is -1 for everybody, the nearest are kept by their real distance. 0 or absent = neither. */
  capKeep?: number;
  nearR2: number;
  midR2: number;
  nearStride: number; // ticks between sends for the near tier (1 = every tick)
  midStride: number;
  farStride: number;
  /** OT3-3660: whoever is in the recipient's party is sent at the mid rate past the mid radius too, as far as they are in view. */
  partyMid?: boolean;
  /** OT3-280 crowd rule: a pose skips relayNow when its sender has more than this many near-tier
   *  watchers, and rides the next tick's per-recipient batch instead. 0 = always relay now. */
  relayCrowd?: number;
  /** OT3-280: an ActorMoveBatch is not sent to a recipient farther than this (squared, 2D) from
   *  the streamed cell's centre. Infinity = never culled (actorCullRadius = 0). */
  actorCullR2?: number;
}

function stride(hz: number, intervalMs: number): number {
  return Math.max(1, Math.round(1000 / hz / intervalMs));
}

export function interestFromLimits(limits: Config['limits'], intervalMs = BATCH_INTERVAL_MS): InterestSettings {
  const enter = limits.interestRadius;
  return {
    cull: enter > 0,
    enterR2: enter * enter,
    // Hysteresis is expressed as an absolute band, not a ratio: it is a DISTANCE the player
    // has to re-cover to flip state, which is what actually sets the flap period.
    exitR2: (enter + limits.interestHysteresis) ** 2,
    minPeers: limits.interestMinPeers,
    maxVisible: limits.maxVisiblePlayers ?? 0,
    capKeep: 0.8,
    nearR2: limits.lodNearRadius ** 2,
    midR2: limits.lodMidRadius ** 2,
    nearStride: stride(limits.lodNearHz, intervalMs),
    midStride: stride(limits.lodMidHz, intervalMs),
    farStride: stride(limits.lodFarHz, intervalMs),
    partyMid: limits.lodPartyMid === true,
    relayCrowd: limits.relayCrowdThreshold ?? 0,
    // Never inside the mid tier (that would cut NPC streams the tiers still budget for).
    actorCullR2: limits.actorCullRadius ? Math.max(limits.actorCullRadius, limits.lodMidRadius) ** 2 : Infinity,
  };
}

// d2 < 0 means "distance not comparable" (interior, or a pose we do not have yet) —
// those always get the near tier and are never culled.
export function lodStride(d2: number, s: InterestSettings): number {
  if (d2 < 0 || d2 <= s.nearR2) return s.nearStride;
  return d2 <= s.midR2 ? s.midStride : s.farStride;
}

// ------------------------------------------------- spatial index
//
// Visibility is bounded by the cell rule, so the recipient x sender loop never needed to
// look at the whole world: someone in Balmora can never be visible to someone in Ald'ruhn,
// yet the naive scan compared them 15 times a second. That is O(N^2) in TOTAL population —
// fine at 8, ~150k comparisons/s at 100, and it grows with players who are nowhere near
// each other, which is precisely the wrong thing to scale with.
//
// The index buckets players by cellKey so a recipient only ever visits its own bucket plus
// the 8 adjacent exterior buckets, making the cost O(N x LOCAL density). It is rebuilt from
// scratch every tick rather than maintained on cellKey writes: the rebuild is O(N) and is
// dwarfed by the loop it feeds, and deriving it fresh from the same roster the old scan
// read makes it impossible for the index to disagree with the truth. Incremental
// maintenance would buy nothing asymptotically and would silently strand players in the
// wrong bucket the first time a cellKey write site was missed.
/** The senders visible from one cell this tick, and whether that cell is an exterior. */
interface Around {
  tick: number;
  list: Player[];
  exterior: boolean;
}

const NO_CANDIDATES: Around = { tick: -1, list: [], exterior: false };

class CellIndex {
  private buckets = new Map<string, Player[]>();
  // OT3-525: a cell's 3x3 candidate list is the same for every recipient standing in it, so it is
  // built once per tick, for the first of them, and shared (it was rebuilt per recipient: nine
  // bucket lookups, eight template strings and a regex each, for ten recipients per cell at 500).
  private around = new Map<string, Around>();
  private tickNo = 0;

  rebuild(inWorld: Player[]): void {
    this.tickNo++;
    // Arrays are truncated and reused, not dropped: rebuilding into fresh arrays every tick
    // is exactly the per-tick garbage this module already goes out of its way to avoid.
    for (const list of this.buckets.values()) list.length = 0;
    for (const p of inWorld) {
      // Senders are humans only (see tick): a system peer is never bucketed.
      if (p.system === true) continue;
      // No cellKey = visible to nobody and sees nobody (cellsVisible is false both ways),
      // so such a player is not a candidate for anyone and is simply left unbucketed.
      if (p.cellKey === undefined) continue;
      let list = this.buckets.get(p.cellKey);
      if (!list) this.buckets.set(p.cellKey, (list = []));
      list.push(p);
    }
  }

  // Every player whose cell is visible from `cellKey`: its own bucket, then (exterior) the eight
  // neighbours, dx then dy ascending. Buckets are disjoint (a player has exactly one cellKey), so
  // no de-duplication is needed. The list is valid until the next rebuild; do not change it.
  candidates(cellKey: string | undefined): Around {
    if (cellKey === undefined) return NO_CANDIDATES;
    let a = this.around.get(cellKey);
    if (a && a.tick === this.tickNo) return a;
    if (!a) this.around.set(cellKey, (a = { tick: 0, list: [], exterior: false }));
    a.tick = this.tickNo;
    const out = a.list;
    out.length = 0;
    const own = this.buckets.get(cellKey);
    if (own) for (const p of own) out.push(p);
    const e = parseExterior(cellKey);
    a.exterior = e !== null;
    if (!e) return a; // interior: the cell rule stops at the same key
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue; // own bucket already added
        const list = this.buckets.get(`${e.x + dx},${e.y + dy}`);
        if (list) for (const p of list) out.push(p);
      }
    }
    return a;
  }
}

// Pose flag bits that are EVENTS, not states: jump (4) and use (8) are set for one avatar
// sample. The peer streams at 20 Hz and the broadcaster ticks at 66 ms, so a sample that
// landed between two ticks was overwritten before it went out and observer puppets missed
// ~25% of jumps (#202). Until a tick has carried the pose, a newer sample inherits them.
export const POSE_EDGE_BITS = 4 | 8;
// The flags of a newer pose with the events of the older one it replaces. Finding 675: an event brings
// what belongs to it: a blow its kind (bits 6-7, finding 570), and a jump its take-off speed, which stands in
// animVel in a jump's pose only (finding 577), so whoever carries a jump over copies that byte too.
export function withPoseEdges(newer: number, older: number): number {
  const carry = older & POSE_EDGE_BITS & ~newer;
  return newer | carry | ((carry & 8) !== 0 ? older & 0xc0 : 0);
}
export function acceptPeerPose(p: Player, pose: PlayerPose): void {
  if (p.pose && p.poseSentVersion !== p.poseVersion) {
    const flags = withPoseEdges(pose.flags, p.pose.flags);
    if ((flags & ~pose.flags & 4) !== 0) pose.animVel = p.pose.animVel;
    pose.flags = flags;
  }
  p.pose = pose;
  p.poseVersion++;
}

/** OT3-3383: how often, in ticks, a client hears whose servants it is not to show: about twice a second. */
const SERVANTS_EVERY = 8;

/** Players in one batch: its count is a byte. */
const MAX_BATCH = 255;

// Per-(recipient, sender) relay state. Presence in the recipient's map IS the hysteresis
// "currently in view" bit.
interface View {
  version: number; // last poseVersion actually DELIVERED; -1 = none yet (force-include)
  seenTick: number; // last tick this pair was in the interest set (sweep marker)
  sent: boolean; // a pose landed -> the client spawned a puppet -> it needs a leave signal
  near: boolean; // near LOD tier as of the last tick: poses go out on arrival (relayNow)
}

// Per-recipient change tracking: an unknown sender (join, cell entry, or re-entering the
// interest radius) has version -1, which force-includes them in the next batch — one
// mechanism covers dirty-poses, force-include-on-visibility, and force-include-on-approach.
export class MoveBroadcaster {
  private perRecipient = new Map<number, Map<number, View>>();
  // OT3-77: the reverse of perRecipient -- sender id -> the recipients holding a view of it. relayNow
  // fans an accepted pose out to exactly these, instead of scanning every recipient in the world
  // for each pose (N players x 15 Hz x N recipients is what made Node the wall before the peer).
  private readonly watchers = new Map<number, Set<number>>();
  private timer?: NodeJS.Timeout;
  private tickNo = 0;
  private readonly s: InterestSettings;
  // Scratch reused across recipients and ticks: allocating a Set and two arrays per
  // recipient per tick was ~4k throwaway objects/s at 64 players.
  private readonly inSet: Player[] = [];
  private readonly inD2: number[] = [];
  private readonly outSet: Player[] = [];
  private readonly outD2: number[] = [];
  // This tick's batch for the recipient being built: the senders, each entry its current pose.
  private readonly entries: Player[] = [];
  // Display-cap scratch (OT3-525: the cap sorted through a Map and five fresh arrays per recipient
  // per tick, the largest cost of a 500-player tick).
  private readonly mateIdx: number[] = [];
  private readonly otherIdx: number[] = [];
  private readonly keepSet: Player[] = [];
  private readonly keepD2: number[] = [];
  /** Nearest first; equal distances keep their candidate order (the stable sort's tie-break). */
  private readonly byD2 = (a: number, b: number): number => this.inD2[a]! - this.inD2[b]! || a - b;
  private readonly capD2: number[] = []; // OT3-2773: the distances the display cap goes by
  private readonly liveIds = new Set<number>();
  private sortedD2 = new Float64Array(256);
  private sortKeys = new Float64Array(256);
  private readonly stagedViews: View[] = [];
  private readonly stagedVer: number[] = [];
  private readonly index = new CellIndex();
  private readonly relayedAt = new Map<number, number>(); // sender id -> last relayNow fan-out
  // OT3-280: sender id -> the recipients holding it at the NEAR tier, as of the last tick (the
  // same snapshot relayNow's view.near reads). Rebuilt each tick in buildBatch; no entry or an
  // empty list = none. OT3-525: the ids, not just their count, so relayNow visits exactly the near
  // watchers instead of every watcher (~50 at 500 players, ~9 of them near). The arrays are reused.
  private readonly nearWatchers = new Map<number, number[]>();
  /** Poses relayNow left to the tick because the sender was in a crowd (OT3-280). */
  crowdDeferred = 0;
  // Sender-candidates examined this tick. This is the number the spatial index exists to
  // flatten, and it is asserted directly in the tests — CPU time is a proxy that moves for
  // a dozen unrelated reasons, whereas this counts the exact work the index removes.
  pairsExamined = 0;
  /** OT3-3383: `owners`: the players whom a summon, a pack animal or a companion serves -> whom these fight; `side`: the recipient and its party. */
  servants?: { owners(): ReadonlyMap<number, readonly number[]>; side(recipient: Player): ReadonlySet<number> };
  private readonly unshownSent = new Map<number, string>(); // recipient -> the owners it was last told of
  /** Recipients relayNow looked at, ever: bounded by who watches the sender, not by the world. */
  relayExamined = 0;

  constructor(
    private readonly roster: Roster,
    private readonly intervalMs = BATCH_INTERVAL_MS,
    settings?: InterestSettings,
    /** Party mates, and whoever the recipient has to do with (finding 2290, company.ts), are never cut by the display
     *  cap (OT3-197): as account
     *  keys. Asked once per recipient per tick and only when the cap bites (OT3-527: a predicate
     *  per pair was two SQLite reads per pair per tick, the one-cell wall above 50 players). */
    private readonly partyOf?: (recipient: Player) => ReadonlySet<string> | undefined,
    /** Finding 2290: `recipient` is about to get the first pose of `sender`, whom it was not told of (noteTold): it hears
     *  first where they stand. Without that cell a page behind a door built the bodies of the room it had left (OT3-1066). */
    private readonly introduce?: (recipient: Player, sender: Player) => void,
    /** Finding 2241: the recipient's party alone, as account keys: they see each other in the opening too. */
    private readonly matesOf?: (recipient: Player) => ReadonlySet<string> | undefined,
  ) {
    // No settings = culling off, everything near tier: the M1 behaviour, so a caller that
    // does not opt in cannot silently lose peers.
    this.s = settings ?? {
      cull: false,
      enterR2: 0,
      exitR2: 0,
      minPeers: 0,
      maxVisible: 0,
      nearR2: Infinity,
      midR2: Infinity,
      nearStride: 1,
      midStride: 1,
      farStride: 1,
      relayCrowd: 0,
      actorCullR2: Infinity,
    };
  }

  start(): void {
    this.timer = guardedInterval('movement', () => this.tick(), this.intervalMs, true);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  tick(): void {
    // Phase 3: each player whose pose is PEER-AUTHORED right now gets their OWN entry back
    // as a PlayerStateBatch — pose + the last input seq the peer consumed — which is the
    // number client-side reconciliation hangs off. Remote players need no second channel:
    // the peer's poses already feed the ordinary 0x0101 fan-out below. Staleness gate: a
    // peer that died mid-session stops stamping poses, the batches stop, and the client's
    // own 0x0100 path is authoritative again (the degraded mode) with no extra signalling.
    const nowMs = Date.now();
    for (const p of this.roster.inWorld()) {
      if (p.system === true || p.bot === true) continue;
      // NOT DURING CHARACTER CREATION. The peer's world is past chargen (creation only ever
      // advances in the player's own engine; see the chargen sanctuary in worldstate.ts), so
      // its Seyda Neen is not the one the player is walking through: objects the opening
      // enables and disables, and NPCs the player's own engine is running, stand elsewhere.
      // Reconciling against that body rubber-banded every step of the opening and held the
      // player on the dock bridge against something only the peer's world had. The client's
      // own path rules until ChargenComplete (the degraded mode below, already safe); the
      // avatar rejoins the player at the Census office door, a cell change it follows.
      if (p.inChargen === true) continue;
      if (p.peerPoseAt === undefined || nowMs - p.peerPoseAt > PEER_POSE_FRESH_MS) continue;
      if (!p.pose || p.lastInputSeq === undefined) continue;
      // NOTHING NEW, NOTHING SENT. While the peer stalls the same sample sat here for 2 s and
      // went out 30 times; the client already drops a sample acknowledging no new input.
      const payload = packPlayerStateBatch([{ id: p.id, lastInputSeq: p.lastInputSeq, pose: p.statePose ?? p.pose }]);
      if (p.stateSent?.equals(payload)) continue;
      if (p.peer.sendBinaryFrame(MSG_PLAYER_STATE_BATCH, packEnvelope(MSG_PLAYER_STATE_BATCH, nextBroadcastSeq(), payload))) {
        p.stateSent = payload;
      }
    }

    const inWorld = this.roster.inWorld();
    const tickNo = ++this.tickNo;
    // One seq for the whole tick: each recipient gets at most one batch from it, so every
    // socket still sees a strictly increasing sequence (see nextBroadcastSeq).
    const seq = nextBroadcastSeq();
    const liveIds = this.liveIds;
    liveIds.clear();
    for (const p of inWorld) liveIds.add(p.id);
    // Drop state for recipients that left.
    for (const [id, views] of this.perRecipient) {
      if (liveIds.has(id)) continue;
      for (const sid of views.keys()) this.unwatch(sid, id);
      this.perRecipient.delete(id);
      this.unshownSent.delete(id);
    }
    for (const id of this.watchers.keys()) if (!liveIds.has(id)) this.watchers.delete(id);
    for (const id of this.relayedAt.keys()) if (!liveIds.has(id)) this.relayedAt.delete(id);
    // SENDERS ARE HUMANS ONLY. The sim peer is infrastructure with an avatar standing wherever
    // it happens to simulate from — broadcasting its pose made every client spawn a PUPPET of
    // it, a silent NPC named "player <id>" (the roster excludes system peers, so the puppet
    // fell back to that name) standing in the room with you. In the prison ship that is a
    // stranger in the middle of character creation.
    //
    // Asymmetric on purpose: the peer stays a RECIPIENT below, because it needs to know where
    // players are in order to simulate around them. It just must never be seen.
    this.index.rebuild(inWorld);
    this.pairsExamined = 0;
    for (const [id, list] of this.nearWatchers) { if (liveIds.has(id)) list.length = 0; else this.nearWatchers.delete(id); }

    const owners = this.s.maxVisible > 0 && tickNo % SERVANTS_EVERY === 0 ? this.servants?.owners() : undefined;
    for (const recipient of inWorld) {
      let views = this.perRecipient.get(recipient.id);
      if (!views) {
        views = new Map();
        this.perRecipient.set(recipient.id, views);
      }
      const around = this.index.candidates(recipient.cellKey);
      this.selectPeers(recipient, around.list, around.exterior, views);
      this.buildBatch(recipient, views, tickNo);
      this.sweep(recipient, views, tickNo);
      this.flush(recipient, seq, tickNo);
      if (owners && recipient.system !== true && (owners.size > 0 || this.unshownSent.size > 0)) this.tellUnshown(recipient, views, around.list, owners);
    }
    for (const p of inWorld) p.poseSentVersion = p.poseVersion; // acceptPeerPose: the edge bits went out
  }

  // OT3-3383: WHOEVER SERVES SOMEBODY THAT IS NOT SHOWN IS NOT SHOWN EITHER. In a full square a client has the bodies of the
  // nearest and of its company, but summons, pack animals and companions are actors of the cell and stood there for everybody,
  // without the one they belong to. The page knows whom each of them serves (ActorEquip `serves`) and leaves those out whose
  // owner is named here. Only where the display cap has cut the owner off: one who is a room away has left them there for all to see.
  private tellUnshown(recipient: Player, views: Map<number, View>, near: readonly Player[], owners: ReadonlyMap<number, readonly number[]>): void {
    const ids: number[] = [];
    if (owners.size > 0 && views.size >= this.s.maxVisible) {
      let side: ReadonlySet<number> | undefined;
      for (const p of near) {
        const foes = p.id === recipient.id || views.has(p.id) ? undefined : owners.get(p.id);
        if (foes === undefined) continue;
        if (foes.length > 0) { // one that fights us or a friend is seen
          side ??= this.servants?.side(recipient);
          if (foes.some((f) => side?.has(f))) continue;
        }
        ids.push(p.id);
      }
      ids.sort((a, b) => a - b);
    }
    const key = ids.join(',');
    if (key === (this.unshownSent.get(recipient.id) ?? '')) return;
    recipient.peer.sendEvent('ServantsUnshown', { ids });
    if (key === '') this.unshownSent.delete(recipient.id); else this.unshownSent.set(recipient.id, key);
  }

  /** The page of this player has begun anew (a reload, a line that came back): it knows of nobody. */
  forgetUnshown(recipient: Player): void { this.unshownSent.delete(recipient.id); }

  // Splits the cell-visible senders into in-interest (inSet) and culled (outSet), then
  // applies the nearest-K floor. Distance is only meaningful between two EXTERIOR cells:
  // interiors stay cell-granular because there "far" is an occlusion question, not a
  // distance one, and a radius tuned for open terrain would pop peers standing one wall
  // away in a canton.
  private selectPeers(recipient: Player, candidates: Player[], exterior: boolean, views: Map<number, View>): void {
    const s = this.s;
    this.inSet.length = 0;
    this.inD2.length = 0;
    this.outSet.length = 0;
    this.outD2.length = 0;
    // One regex per recipient per tick, not per pair: if the recipient's cell is exterior
    // then every cell-visible sender's cell is exterior too (same key or an adjacent grid
    // cell), so this single parse decides comparability for the whole inner loop.
    const rPose = exterior ? recipient.pose : undefined;
    const inR2 = Math.min(s.enterR2, s.exitR2);
    const opening = recipient.system !== true && candidates.length > 0 && isChargenCell(recipient.cellKey); // finding 2241
    const mates = opening ? this.matesOf?.(recipient) : undefined;

    this.pairsExamined += candidates.length;
    metrics.relayChecks.inc({}, candidates.length);
    for (let ci = 0; ci < candidates.length; ci++) {
      const sender = candidates[ci]!;
      if (sender.id === recipient.id || (opening && apartInCreation(recipient, sender) && !mates?.has(sender.accountKey))) continue;
      // No cellsVisible() call: the index yields exactly the set it would accept (own key,
      // or an exterior key within Chebyshev 1), so re-testing it here would only re-run two
      // regexes per pair on the hottest loop in the server. cellsVisible remains the
      // definition of the rule and is what the index is tested against.
      let d2 = -1;
      if (rPose && sender.pose) {
        const dx = sender.pose.x - rPose.x;
        const dy = sender.pose.y - rPose.y;
        const dz = sender.pose.z - rPose.z;
        d2 = dx * dx + dy * dy + dz * dz;
        // Hysteresis: the threshold to STAY in view is wider than the threshold to ENTER
        // it. Without this, a player pacing the boundary spawns and despawns on every
        // other tick in 63 other clients.
        // (Inside both radii is in whichever applies: the view lookup only for the band.)
        if (s.cull && d2 > inR2 && d2 > (views.has(sender.id) ? s.exitR2 : s.enterR2)) {
          this.outSet.push(sender);
          this.outD2.push(d2);
          continue;
        }
      }
      this.inSet.push(sender);
      this.inD2.push(d2);
    }

    // Finding 2290: the radius is not for the party and the others one has to do with: in a crowd a friend one cell on was gone.
    if (this.outSet.length > 0 && this.inSet.length + this.outSet.length > s.minPeers) {
      const company = this.partyOf?.(recipient);
      if (company !== undefined && company.size > 0) {
        let kept = 0;
        for (let i = 0; i < this.outSet.length; i++) {
          const p = this.outSet[i]!, d2 = this.outD2[i]!;
          if (company.has(p.accountKey)) { this.inSet.push(p); this.inD2.push(d2); } else { this.outSet[kept] = p; this.outD2[kept++] = d2; }
        }
        this.outSet.length = this.outD2.length = kept;
      }
    }

    // Nearest-K floor: culling must never make someone feel alone in a crowd, so the K
    // closest peers are in view whatever the radius says. Only sorts when the floor
    // actually bites, which in a crowded cell is never.
    const need = Math.min(s.minPeers - this.inSet.length, this.outSet.length);
    if (need > 0) {
      const order = this.outSet.map((_, i) => i).sort((a, b) => this.outD2[a]! - this.outD2[b]!); // rare: only a thin crowd
      for (let i = 0; i < need; i++) {
        const j = order[i]!;
        this.inSet.push(this.outSet[j]!);
        this.inD2.push(this.outD2[j]!);
      }
    }
    // DISPLAY CAP (OT3-197). A crowded hub overloads the client however well it degrades distant
    // avatars, so it is sent at most `maxVisible` others: party members first (a friend never
    // vanishes into a crowd), then the nearest. Players cut here are simply not in the set this
    // tick, so the sweep despawns their puppets and re-sights them when a slot frees up.
    const cap = s.maxVisible;
    if (cap > 0 && this.inSet.length > cap) {
      const n = this.inSet.length;
      const party = this.partyOf?.(recipient);
      // Every mate, then the nearest others up to the cap; each group nearest first, ties in
      // candidate order. The same order as one sort by (mate first, then distance).
      const mates = this.mateIdx, others = this.otherIdx;
      mates.length = 0; others.length = 0;
      if (party === undefined || party.size === 0) for (let i = 0; i < n; i++) others.push(i);
      else for (let i = 0; i < n; i++) (party.has(this.inSet[i]!.accountKey) ? mates : others).push(i);
      if (mates.length > 1) mates.sort(this.byD2);
      let by = this.inD2;
      if (s.capKeep) {
        // OT3-2773: two players at the same distance took the last place from each other in turns, tick by tick: a body
        // removed and one built each time.
        const keep2 = s.capKeep * s.capKeep, me = recipient.pose;
        by = this.capD2;
        by.length = n;
        for (let i = 0; i < n; i++) {
          const p = this.inSet[i]!, q = p.pose;
          let d2 = this.inD2[i]!;
          if (d2 < 0 && me && q) d2 = (q.x - me.x) ** 2 + (q.y - me.y) ** 2 + (q.z - me.z) ** 2;
          by[i] = d2 > 0 && views.has(p.id) ? d2 * keep2 : d2;
        }
      }
      this.sortByD2(others, by);
      const keepOthers = Math.max(0, cap - mates.length);
      const ks = this.keepSet, kd = this.keepD2;
      ks.length = 0; kd.length = 0;
      for (const i of mates) { ks.push(this.inSet[i]!); kd.push(this.inD2[i]!); }
      for (let j = 0; j < keepOthers; j++) { const i = others[j]!; ks.push(this.inSet[i]!); kd.push(this.inD2[i]!); }
      this.inSet.length = 0; this.inD2.length = 0;
      for (let i = 0; i < ks.length; i++) { this.inSet.push(ks[i]!); this.inD2.push(kd[i]!); }
      metrics.displayCapped.inc({}, n - ks.length);
    }
  }

  // Sorts candidate indices nearest first, ties in index order: exactly idx.sort(this.byD2), but
  // with the engine's native numeric sort instead of a comparator call per comparison (OT3-525:
  // the display cap's sort of ~70 candidates per recipient per tick was the largest cost of a
  // 500-player tick). Each index becomes the key rank(d2) * n + index, where rank is the number of
  // candidates strictly nearer, so the keys order exactly as (d2, index) and decode back.
  private sortByD2(idx: number[], d2: number[]): void {
    const m = idx.length;
    if (m < 2) return;
    const n = d2.length; // every index is < n
    if (this.sortedD2.length < m) { this.sortedD2 = new Float64Array(m * 2); this.sortKeys = new Float64Array(m * 2); }
    const sorted = this.sortedD2.subarray(0, m), keys = this.sortKeys.subarray(0, m);
    for (let j = 0; j < m; j++) {
      const v = d2[idx[j]!]!;
      if (v !== v) { idx.sort((a, b) => d2[a]! - d2[b]! || a - b); return; } // NaN: leave it to the comparator's rules
      sorted[j] = v;
    }
    sorted.sort();
    for (let j = 0; j < m; j++) {
      const i = idx[j]!, v = d2[i]!;
      let lo = 0, hi = m; // first position holding v (lower bound)
      while (lo < hi) { const mid = (lo + hi) >>> 1; if (sorted[mid]! < v) lo = mid + 1; else hi = mid; }
      keys[j] = lo * n + i;
    }
    keys.sort();
    for (let j = 0; j < m; j++) idx[j] = keys[j]! % n;
  }

  private buildBatch(recipient: Player, views: Map<number, View>, tickNo: number): void {
    const s = this.s;
    this.entries.length = 0;
    this.stagedViews.length = 0;
    this.stagedVer.length = 0;
    for (let i = 0; i < this.inSet.length; i++) {
      const sender = this.inSet[i]!;
      let view = views.get(sender.id);
      if (!view) {
        view = { version: -1, seenTick: tickNo, sent: false, near: false };
        views.set(sender.id, view);
        let w = this.watchers.get(sender.id);
        if (!w) { w = new Set(); this.watchers.set(sender.id, w); }
        w.add(recipient.id);
      } else {
        view.seenTick = tickNo; // mark BEFORE any skip: skipped != out of view
      }
      const st = lodStride(this.inD2[i]!, s);
      view.near = st === 1;
      if (view.near) {
        let near = this.nearWatchers.get(sender.id);
        if (!near) this.nearWatchers.set(sender.id, (near = []));
        near.push(recipient.id);
      }
      if (!sender.pose) continue; // nothing to relay yet
      if (view.version === sender.poseVersion) continue; // unchanged since last batch
      // LOD. version < 0 is a first sighting or a re-entry: it bypasses the stride so the
      // puppet appears immediately rather than up to a second later. The id term spreads
      // the low-rate tiers across ticks instead of bunching every far peer onto one frame.
      const turn = tickNo + sender.id;
      if (view.version >= 0 && st > 1 && turn % st !== 0 && !(st > s.midStride && turn % s.midStride === 0 && this.farMate(recipient, sender))) continue;
      if (this.entries.length >= MAX_BATCH) break;
      if (!view.sent && this.introduce && recipient.system !== true) {
        this.introduce(recipient, sender);
        view.sent = true;
      }
      this.entries.push(sender);
      // Staged, NOT committed: the send below can be shed under backpressure, and marking
      // a pose delivered that never left leaves this recipient stale until the sender
      // moves again — which for someone standing still never happens.
      this.stagedViews.push(view);
      this.stagedVer.push(sender.poseVersion);
    }
  }

  // OT3-3660: a friend past the mid radius stood still on the page and hopped 2,048 units: one pose a second is not enough to
  // walk by. For the party alone (five others at most), and asked only of whoever moves out there, on the mid rate's ticks.
  private farMate(recipient: Player, sender: Player): boolean {
    return this.s.partyMid === true && recipient.system !== true && this.matesOf?.(recipient)?.has(sender.accountKey) === true;
  }

  // AN ACCEPTED POSE GOES OUT WHEN IT LANDS, not on the next 66 ms tick: waiting for the tick
  // added 0-66 ms (33 on average) to every remote player's lag, for nothing. Only to observers
  // that already have this sender in view at the NEAR tier: visibility, first sightings and the
  // mid/far strides stay the tick's (it sees the version and skips what went out here). One
  // frame for every recipient, like the actor relay. Rate-limited per sender to the client's
  // send rate (RELAY_MIN_MS), except a jump or use edge, which is one sample long.
  //
  // OT3-280 CROWD RULE. Each relayNow is one ws.send per near watcher, so a hub of N costs
  // N x (N-1) one-entry frames per 66 ms (9 900 at N=100) on top of the tick's N batch frames.
  // Past `relayCrowd` near watchers the pose is left to the tick: its version is unchanged in
  // every view, so the next tick (<= 66 ms, inside the client's ~100 ms playout delay) carries
  // it in the batch frame that recipient gets anyway. Jump/use edges still go now: a client
  // pose has no edge carry-over (acceptPeerPose is the peer's), so a newer sample landing
  // before the tick would erase a one-sample jump. Stops and cell changes need nothing extra:
  // a stop is just a newer version the tick carries, and a cell change never came through here.
  relayNow(sender: Player): void {
    if (sender.system === true || !sender.pose) return;
    const crowd = this.s.relayCrowd ?? 0;
    if (crowd > 0 && (sender.pose.flags & POSE_EDGE_BITS) === 0 && (this.nearWatchers.get(sender.id)?.length ?? 0) > crowd) {
      this.crowdDeferred++;
      metrics.moveCrowdDeferred.inc();
      return;
    }
    const now = Date.now();
    if ((sender.pose.flags & POSE_EDGE_BITS) === 0 && now - (this.relayedAt.get(sender.id) ?? -Infinity) < RELAY_MIN_MS) return;
    this.relayedAt.set(sender.id, now);
    let frame: Buffer | undefined;
    // Only near-tier watchers can be relayed to (view.near below), and those are exactly this list.
    const watching = this.nearWatchers.get(sender.id);
    if (!watching) return;
    let relayed = false;
    for (let wi = 0; wi < watching.length; wi++) {
      const rid = watching[wi]!;
      this.relayExamined++;
      const view = this.perRecipient.get(rid)?.get(sender.id);
      if (!view || !view.near || view.version < 0 || view.version === sender.poseVersion) continue;
      const recipient = this.roster.get(rid);
      // The peer already heard it (connection.ts handleMove); the tick covers it otherwise.
      if (!recipient || !recipient.inWorld || recipient.system === true) continue;
      // The view is as of the last tick; a cell change since then must not leak a pose.
      if (!cellsVisible(recipient.cellKey, sender.cellKey)) continue;
      frame ??= packEnvelope(MSG_PLAYER_MOVE_BATCH, nextBroadcastSeq(), packMoveBatch([{ id: sender.id, pose: sender.pose }]));
      if (!recipient.peer.sendBinaryFrame(MSG_PLAYER_MOVE_BATCH, frame)) continue;
      view.version = sender.poseVersion;
      view.sent = true;
      relayed = true;
    }
    if (relayed) metrics.moveRelayNow.inc();
  }

  // Forget senders that left the interest set so their return force-includes, and tell the
  // client to despawn the puppet. Without an explicit signal the peer keeps a GHOST frozen
  // at the boundary forever — a stale timeout is not good enough, it leaves visible corpses
  // standing around for seconds.
  private sweep(recipient: Player, views: Map<number, View>, tickNo: number): void {
    // Finding 1024: buildBatch has just marked everybody in the interest set, so as many views as that is nobody to forget.
    // Reading every view of every recipient 15 times a second to find that out was most of the tick's own time.
    if (views.size === this.inSet.length && this.inSet.length <= MAX_BATCH) return;
    for (const [id, view] of views) {
      if (view.seenTick === tickNo) continue;
      views.delete(id);
      this.unwatch(id, recipient.id);
      // Only when a pose actually landed: `sent` false means the client never spawned a
      // puppet for this id, so a despawn would be noise. Exactly one signal per transition
      // — the map entry is gone, so a re-entry starts from scratch.
      if (view.sent) recipient.peer.sendEvent('PlayerLeaveView', { id });
    }
  }

  // Finding 2290: A BODY MADE BY A CELL CHANGE IS A BODY IN VIEW. A client builds the copy of whoever a PlayerCellChange
  // puts near it, and this class knew only of those it had sent a pose of: past the display cap or the radius nobody
  // moved such a copy and nobody took it away. In a square of 100 each screen held 99 bodies, 49 of them standing where
  // their players had come in, and at every cell border one more was left. So whoever tells a client says so here (the
  // next tick shows them or sends the leave), and tells nothing of somebody that client is not shown.
  /** `recipient` was told where `sender` stands: the next tick carries their pose, or takes the copy away. */
  noteTold(recipient: Player, sender: Player): void {
    if (recipient.system === true || recipient.id === sender.id) return; // the peer has no view
    let views = this.perRecipient.get(recipient.id);
    if (!views) this.perRecipient.set(recipient.id, (views = new Map()));
    const view = views.get(sender.id);
    if (view) { view.sent = true; return; }
    views.set(sender.id, { version: -1, seenTick: -1, sent: true, near: false });
    let w = this.watchers.get(sender.id);
    if (!w) this.watchers.set(sender.id, (w = new Set()));
    w.add(recipient.id);
  }

  /** `recipient` has as many others in view as it is sent, and `sender` is none of them: whether they are to be shown is
   *  the next tick's to say, with their pose. */
  isFull(recipient: Player, sender: Player): boolean {
    const views = this.perRecipient.get(recipient.id);
    return this.s.maxVisible > 0 && recipient.system !== true && recipient.id !== sender.id
      && views !== undefined && views.size >= this.s.maxVisible && !views.has(sender.id);
  }

  /** Finding 2241: `recipient` has been told of `sender` and not yet that they are gone. Whoever is not known there leaves unsaid:
   *  a page kept the cell they went to, and built a body from it when it came into that cell itself, which nothing moved. */
  knows(recipient: Player, sender: Player): boolean {
    return recipient.system === true || recipient.id === sender.id || this.perRecipient.get(recipient.id)?.get(sender.id)?.sent === true;
  }

  /** Finding 2241: `recipient` is not to hear where `sender` stands: strangers in the rooms of the opening. */
  apart(recipient: Player, sender: Player): boolean {
    return recipient.system !== true && recipient.id !== sender.id && apartInCreation(recipient, sender)
      && this.matesOf?.(recipient)?.has(sender.accountKey) !== true;
  }

  /** Those of `near` (all in view by the cell rule) that `recipient` is shown where it stands now: the tick's own choice. */
  shownOf(recipient: Player, near: Player[]): Set<number> {
    this.selectPeers(recipient, near, parseExterior(recipient.cellKey ?? '') !== null, this.perRecipient.get(recipient.id) ?? new Map());
    return new Set(this.inSet.map((p) => p.id));
  }

  private unwatch(senderId: number, recipientId: number): void {
    const w = this.watchers.get(senderId);
    if (!w) return;
    w.delete(recipientId);
    if (w.size === 0) this.watchers.delete(senderId);
  }

  private flush(recipient: Player, seq: number, tickNo: number): void {
    if (this.entries.length === 0) return;
    const frame = packMoveBatchFrame(MSG_PLAYER_MOVE_BATCH, seq, this.entries);
    if (!recipient.peer.sendBinaryFrame(MSG_PLAYER_MOVE_BATCH, frame)) return;
    metrics.moveBatchFrames.inc();
    for (let i = 0; i < this.stagedViews.length; i++) {
      const view = this.stagedViews[i]!;
      view.version = this.stagedVer[i]!;
      view.seenTick = tickNo;
      view.sent = true;
    }
  }
}
