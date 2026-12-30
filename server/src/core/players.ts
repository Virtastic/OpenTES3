// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Roster of authed/in-world players, u16 playerId allocation, join/leave broadcasts.
// Peer abstracts the connection so this module stays import-cycle free.

import type { DisconnectCode } from '../proto/session';
import type { JsLike } from '../proto/lser';
import type { PlayerPose } from '../proto/movement';
import type { ObjRef } from '../proto/ref';
import { log } from '../log';
import { fanOut } from '../proto/fanout';
import { Interest } from '../world/interest';
import type { ShownBars } from './farbars';
import type { TokenBucket } from '../net/ratelimit';

export interface Peer {
  sendEvent(name: string, body: JsLike): void;
  sendBinary(type: number, payload: Buffer): boolean; // false = shed (see Connection)
  // Pre-framed variant: the caller already ran packEnvelope, so ONE serialized frame can be
  // handed to every recipient of a broadcast instead of re-enveloping identical bytes per
  // peer. Backpressure/shed rules are identical. See nextBroadcastSeq for why sharing the
  // envelope seq across recipients is safe.
  sendBinaryFrame(type: number, frame: Buffer): boolean;
  disconnect(code: DisconnectCode, detail: string, extra?: { recovering?: boolean }): void;
  /** OT3-503: send SessionRedirect { wsPath } and close (REDIRECT). Absent on test fakes. */
  redirect?(wsPath: string, reason: string): void;
  /** Bytes this client has not read yet (Connection). Absent on test fakes. */
  readonly bufferedBytes?: number;
  /** When this client last said anything (Connection). Absent on test fakes. */
  readonly heardAt?: number;
  /** Calls back when all this client had said by now is heard, after `maxMs` at the latest (ws.ts). Absent on test fakes. */
  whenHeard?(maxMs: number, then: () => void): void;
  /** Finding 1919: their line there and back in ms, as this server measured it (core/lines.ts). Undefined: not known. */
  readonly lineMs?: number;
}

// How recently a client must have sent PlayerInput to count as DRIVING the input tier --
// the predicate behind every "the peer's answer rules this player" gate (poses, bars, PvP
// routing). 5s, not the send cadence: a browser under load stutters (measured: a SwiftShader
// frame gap put 1.17s between inputs and flapped every gate at 1s), and the only cost of a
// longer window is how long a vanished client's last authority lingers.
export const INPUT_DRIVING_MS = 5_000;
/** OT3-539: how long a server-seen gold peak bounds a barter's paid-in claim (a trade window). */
export const GOLD_PEAK_MS = 10 * 60_000;
// How long the peer's newest pose keeps the CLIENT's 0x0100 frames gated (handleMove) and
// keeps the owner's 0x0103 self-state flowing (movement tick). 2 s, not the old 300 ms:
// with a 300 ms gate a peer hitch longer than that (GC, load) let the client's frame in,
// then the peer's, then the client's -- alternating writers, exactly the jitter the gate
// exists to prevent. 2 s rides through a hitch and still hands movement back to the
// client within two seconds of a peer death. One constant, exported, so it is not a
// literal in two files.
export const PEER_POSE_FRESH_MS = 2_000;

/** Something came into the pack a moment ago (Player.tookLately). */
export function noteCame(p: Player, t: NonNullable<Player['tookLately']>[number]): void {
  p.tookLately = [...(p.tookLately ?? []).slice(-63), t];
}
/** So many of a thing (finding 2517). */
export interface BoughtGoods { id: string; n: number }

export interface Player {
  id: number;
  name: string; // display casing
  accountKey: string; // nameLower
  // Character slots: the PlayerStore key for this session's active character. Defaults to
  // accountKey (system peers, tests); connection.ts sets the real character id at auth.
  charId: string;
  rank: number;
  peer: Peer;
  ip: string; // M8: needed by /ipban; never leaves the server except into ban/log lines
  // H2: ms epoch; until then the account is new: no handing items to others, slower chat.
  probationUntil?: number;
  /** OT3-1102: when a rank-0 account was made (ms), for the new-account sales watch. */
  accountCreatedAt?: number;
  probationTold?: boolean; // the drop/put refusal was explained once this session
  inWorld: boolean;
  // When this session entered the world (ms): a presence row another world wrote LATER means
  // the character was opened there and this session is the stale one (server.ts presence).
  joinedWorldAt?: number;
  // M1 movement state. cellKey unset = visible to nobody (client sends PlayerCellChange
  // right after Ready). poseVersion bumps on every accepted pose/cell update so the batch
  // broadcaster can do per-recipient change detection + force-include-on-visibility.
  cellKey?: string;
  // The cell before the last cell change: a travel fare's purse delta is sent as the window
  // closes, one frame after the strider has already moved the player (worldstate.ts).
  prevCellKey?: string;
  // OT3-579: when that last cell change was accepted (party travel must follow a real one).
  cellChangedAt?: number;
  // Finding 131 (OT3-1595): global scripts this session reported stopped -> when (ms). A
  // dialogue-started CellChanged script writes and stops itself on the same frame, and its
  // GlobalScriptsUpdate may arrive before the write (core/quests.ts crossMemberWrite).
  scriptsStoppedAt?: Map<string, number>;
  // OT3-667: a PartyTravel that arrived BEFORE the cell change it reports (the engine's travel
  // announces a same-cell jump first), waiting for that change (social.ts partyTravel).
  travelClaim?: { from: string; fare: number; at: number; hours?: number };
  // Declared at Hello. Only a client that can actually simulate a cell's actors is eligible
  // to hold authority for one; see Authority.bestCandidate.
  simulatesActors?: boolean;
  /** Finding 2501: the page can turn a werewolf back unseen (SessionHello.quietTurn). */
  quietTurn?: boolean;
  // Headless sim peer (Phase H): kept out of every human-facing count/list. See
  // roster.humanCount() / humansInWorld().
  system?: boolean;
  /** DEV/TEST BOT (dev/testbots.ts). Visible everywhere a player is — the Players panel,
   *  friend rows, party rows — because that is what it exists for. But NOT an occupant: it
   *  must not keep a world looking busy (the gateway's idle reaper and the sim peer's sleep
   *  both read the human count), and it must not eat a maxPlayers slot a real player then
   *  cannot use. Visible, not present. */
  bot?: boolean;
  // STILL CREATING A CHARACTER. True from auth until the client reports ChargenComplete
  // (engine chargenstate == -1). While it is set, no cell this player occupies may be
  // simulated by the peer: Morrowind's own scripts drive the opening — the prison ship, the
  // walk to the census office, the guard who escorts you — and the peer puppets those actors
  // and disables their AI, so the sequence stops dead. The cells cannot be identified by NAME
  // (the walk between them is ordinary Seyda Neen exterior), only by who is standing there.
  inChargen?: boolean;
  // OT3-654: creation ended in this session before its attributes or skills were stored (the real
  // client's order): the first declaration of each is checked against the chargen ceiling.
  chargenCeilingDue?: boolean;
  pose?: PlayerPose;
  moveSeq: number; // last accepted PlayerMove envelope seq (stale-drop)
  // Phase 3 input authority. inputSeq: last accepted PlayerInput PAYLOAD seq (player.lua's
  // counter, the one the peer echoes -- not the envelope's, #416; stale-drop like moveSeq).
  // lastInputSeq: the newest input the PEER reports having consumed
  // for this avatar — echoed to the client in PlayerStateBatch, which is the number its
  // reconciliation hangs off. peerPoseAt: wall-clock of the last peer-authored pose; while
  // fresh, this player's canonical pose is the PEER's answer, not the client's claim.
  inputSeq?: number;
  lastInputSeq?: number;
  // The peer's pose AS OF lastInputSeq, the pair the owner reconciles against (PlayerStateBatch).
  // `pose` is the avatar's body as it stands, a frame or more ahead of that pair: what everyone
  // else is shown (handleAvatarMoveBatch, POSE_OBSERVER_BIT).
  statePose?: PlayerPose;
  // Wall-clock of the newest PlayerInput frame from this connection; the peer's avatar pose
  // only overrides the client-authored one while this is fresh (per-player degraded mode).
  lastInputAt?: number;
  /** OT3-278: the peer last reported this player's avatar losing health (combatlinger.ts). */
  lastHurtAt?: number;
  // OT3-90/105: wall-clock of the newest event that only a player at the keyboard sends -- a
  // menu or dialogue edge, a dialogue line, a container or pickup, chat (connection.ts
  // USER_ACTIVITY_EVENTS). A player reading a conversation or sorting a chest sends no
  // PlayerInput, and party credit must not read that as AFK (quests.ts presentForCredit).
  lastActivityAt?: number;
  // Wall-clock of the peer's newest avatar-bars report for this player; while fresh the
  // client's own PlayerStatsDynamic assertion is ignored (Phase 4A one-writer rule).
  peerStatsAt?: number;
  // OT3-766: the CLIENT ruled this player's bars (their cell is not the reporting peer's): the
  // peer's body stood frozen meanwhile. Set at the holder mismatch, cleared once the body has been
  // reseeded from the record (`reseed`: what was sent and when) and reports it back.
  barsClientRuled?: boolean;
  barsReseed?: { at: number; hp: number; b: number };
  /** Finding 2601: what the page changed on a silent line, until the simulator has reported this session's body once. */
  barsOwed?: { at: number; life: number; hp: number; mp: number; ft: number };
  // When this player's last PlayerDeath was refused (peer says alive): a second refusal stands
  // the client back up instead of leaving it a corpse (playerstate.ts PlayerDeath).
  deathRefusedAt?: number;
  /** OT3-707: the client's number for the death its last PlayerDeath reports (identity.lua
   *  deathN; a resend repeats it). Undefined from a client that does not number them. */
  deathSeq?: number;
  /** OT3-1512 (finding 077): the number of the last death this server took (the PlayerDeath it
   *  passed to onPlayerDeath). Its 5 s resend landing after the respawn healed the body is the
   *  same death, not a claim the peer contradicts. */
  deathTakenSeq?: number;
  /** Finding 722: when a resend of that taken death last came for a body the record holds alive. */
  deathResentAt?: number;
  /** Finding 723 (core/m7.ts): this minute's painted-map messages, and requests for the whole map. */
  mapTileWindow?: { at: number; n: number; asks: number };
  // Wall-clock of the peer's newest avatar item-state (wear/charge/soul) report; while fresh
  // the client's own itemStates (inside PlayerInventory) are ignored -- counts still land.
  peerItemStatesAt?: number;
  /** OT3-961: souls this player picked up from the world (a dropped filled gem: the placement's
   *  state names the soul), owed to the next inventory declaration that shows a gem of that
   *  record holding it. While the peer reports the avatar's states the client's souls are never
   *  taken (the peer fills gems), so without this a picked-up gem's soul lived on the engine
   *  only: the record, the avatar, a later trade and a relog all lost it. Memory only, bounded,
   *  each entry used once and expiring (playerstate.ts takePickedSoul). */
  pickedSouls?: { id: string; soul: string; at: number; laid?: boolean; away?: boolean }[];
  /** OT3-968: when the record's item states were last written from a declaration (OT3-973: not a peer
   *  report), and the session's rested/waited hours then (natural recharge since: stalestates.ts). */
  itemStatesAt?: number;
  itemStatesRestMark?: number;
  /** OT3-968: game hours the server skipped this character's clock this session (rest, wait, jail, travel). */
  restHoursTotal?: number;
  /** OT3-968: `own` record id -> the client's kind tag (a repair tool's wear is a repair's cause). */
  ownKinds?: Map<string, string>;
  /** OT3-968: stale-report claims already counted (one anomaly per distinct claim), and the log throttle. */
  staleClaimsSeen?: Set<string>;
  staleLoggedAt?: number;
  /** OT3-323: the peer's last word on the avatar, for staff /inventory (memory only): the item
   *  count per record its stateful stacks summed to (AvatarItemStatesBatch, every bucket that
   *  sizes its stacks, layout mismatches included), and its bars (AvatarStatsBatch). */
  peerItemCounts?: { at: number; counts: Record<string, number> };
  farBars?: ShownBars & { cellKey: string }; // finding 1023: what the players around, but not beside them, were last told
  peerBars?: { at: number; hp: { c: number; b: number }; mp: { c: number; b: number }; ft: { c: number; b: number } };
  /** OT3-1063 (finding 245): the avatar's MODIFIED maximum per bar (base + a Fortify Health/Magicka/
   *  Fatigue, the player's own or a friend's), from the peer's last report. A claim on a fortified
   *  bar is capped here, not at the base (playerstate.ts raise/spend). Memory only. */
  peerMax?: { hp?: number; mp?: number; ft?: number };
  // OT3-278: WHO LAST CHANGED EACH ITEM STATE, and when (playerstate.ts stampItemState). One
  // monotonic counter per session; per "<record>#<stack index>" the stamp of the last CLIENT
  // change the record took (`v`: repair, recharge, a cast from the item, a newly acquired
  // stack) and of the last PEER report that changed it (`pv`: wear, cast-on-strike drain, a
  // soul). AvatarState carries `v` (the peer applies only stamps newer than it has applied),
  // SelfItemStates carries the counter (the client echoes what it has seen as `statesSeen`), so
  // neither side's older report overwrites the other's newer change. Memory only: a new
  // session seeds both sides from the doc again.
  itemStateSeq?: number;
  itemStateStamps?: Map<string, { v?: number; pv?: number }>;
  /** Finding 2502 (playerstate.ts bodyWasSlow): the charge each weapon had on the body when it last reported, and the page's stamp it had then. */
  bodyCharges?: Map<string, { charge: number; v: number | undefined; at: number }>;
  /** Finding 1700: the item states of the page's last declaration, as it said them (stalestates.ts pageHas). */
  statesDeclared?: Record<string, import('../persist/playerstore').ItemStateDoc[]>;
  // Wall-clock of the last resurrect sent to this player. For a short window the peer's
  // dead-avatar bar reports (hp 0) are ignored so the respawned player is not re-killed
  // while the avatar body is being replaced on the peer.
  resurrectedAt?: number;
  // Wall-clock of the last respawn. resurrectedAt is cleared by the first living bar report
  // (~100 ms later), before the client's move to the respawn point arrives; this one stays,
  // so that move is never refused as a jump.
  respawnAt?: number;
  wolfTurnedAt?: number; // finding 590: changed into a wolf; the avatar's kill count may still be last night's
  groundGoneAt?: number; // finding 2381: what they stood on went with somebody else's world (or never stood in theirs): that fall costs nothing
  avatarDead?: boolean; // the peer's last bar report had hp 0 (346: the sync flush is the transition's only)
  // Wall-clock of the last sendCellStateAround: nine fat cell docs land in one burst and the
  // outbound hard ceiling is not what a healthy client crossing a city gate should die of.
  cellStateBurstAt?: number;
  /** OT3-993: wall-clock of the last whole frame of a cell (WorldCellState, CellSnapshotReplace)
   *  sent to this session, by lower-cased cellKey. A frame built before a fact this session's own
   *  script reported can land on its engine after the script ran: worldstate.ts pushFactDelta. */
  viewFrameAt?: Map<string, number>;
  /** OT3-81: custom record ids this client already holds (RecordsSync sent or authored by it). */
  knownRecords?: Set<string>;
  // THE BOUNTY THE WORLD HOLDS THIS PLAYER TO, live. Not doc.bounty: before OT3-51 a shared-crime
  // party had ONE criminal record (shared.bounty), and before OT3-31 a guest's crime was persisted on
  // the campaign they were visiting, so the guest's own doc said 0 while the owner's said the
  // guest's number. Seeding avatars from the doc hunted the host for the
  // guest's murder and let the guest walk. Set on join from the world's view, updated on
  // every CrimeUpdate, and what AvatarState carries.
  bounty?: number;
  /** Finding 560: the last figure this client CLAIMED and we took (CrimeUpdate). It knows that much,
   *  whatever older `base` it still names (quests.ts crime). Unset at every join (seedBounty). */
  bountyClaimed?: number;
  /** Finding 1702: the figure we last answered a claim with (CrimeUpdate to its owner). Unset at every join. */
  bountyTold?: number;
  /** Finding 2911: of it, what this character's own game reported in creation, in the rooms of the opening. */
  bountyInCreation?: number;
  // PlayerActiveSpells budget (playerstate.ts handleActiveSpells).
  activeOps?: TokenBucket;
  // The owner's live temporary effects (key = the owner's instance id), so a late joiner can
  // be shown an invisible or lit friend. Session-only: an effect outlives nothing.
  actives?: Map<string, { key: string; id: string; effects?: number[] }>;
  // OT3-278 (state F1): record ids the PEER put on this avatar this session (AvatarEffectsBatch),
  // so the persisted copy (PlayerActivesSave) may name an NPC's curse the player never owned.
  peerActiveIds?: Set<string>;
  // Finding 865: the effects the WORLD has running on this avatar (a friend's Shield, an enemy's Drain), since
  // when, and the peers (player ids) whose body of this player has them: a peer that takes over is told.
  worldEffects?: { op: { key: string; id: string; effects?: number[]; mags?: number[] }; at: number; on: Set<number> }[];
  worldEffectNo?: number;
  // Sliding-window budget for CLIENT-asserted restoration while the peer owns this player's
  // bars (potions, rest, self-heal -- all still client-side until the intent tier). Without a
  // bound, "a raise is a restoration" is an immortality exploit: a modified client claims full
  // health every tick and never dies. See playerstate.ts handleStatsDynamic.
  restoreWindowAt?: number;
  restoreInWindow?: number;
  restoreMpInWindow?: number; // magicka raises, same window (a spend is accepted like a restore)
  // When this player's time skip (a rest) was refused: the rest still healed their LOCAL body
  // for hours that never passed, and the raise claim that follows must not land (playerstate).
  restRefusedAt?: number;
  // OT3-300: spell id -> when the owner's spellbook dropped it (a cure), so a peer disease report
  // taken before the cure reached the avatar does not give it back (playerstate.ts CURE_RACE_MS).
  spellCuredAt?: Map<string, number>;
  // #35: the last player whose harmful hit/spell was relayed at this player (PvP kill
  // attribution in server.ts onPlayerDeath, when fresh).
  lastHitBy?: { id: number; name: string; at: number };
  /** Finding 2585: came into the Arena Pit for a quest's fight (quests.ts arenaCause). Until they leave, standing there is no yes to a fight with players. */
  arenaQuest?: boolean;
  lastOutside?: { x: number; y: number; cellKey?: string; z?: number };
  // OT3-647 (/stuck, core/stuck.ts noteArrival): where this character entered the cell it is in,
  // when that was a landing the content placed (a door, travel, a spell, a respawn; not a walk
  // across an exterior border, not the saved position of a join), and the outdoor side of the
  // last door it used (doc.lastDoor keeps that one across a relog).
  arrival?: { cellKey: string; x: number; y: number; z: number };
  lastDoor?: { cellKey: string; x: number; y: number; z: number };
  // OT3-177: a trade swap rewrote this character's doc; their inventory declarations are held
  // until the client says it applied it (trade.ts), so a stale one cannot undo the swap.
  tradeHoldUntil?: number;
  // Merchant purse check (worldstate.ts merchantGold): this player's last BarterDone (merchant
  // ref key, the player's own gold delta, when), consumed by the purse op that follows it; and
  // the purse-op rate window.
  // `goods`: something of it has changed hands since, or was reported as gained (`reports`: itemsReported then). `packs`: packsTold when it was heard; undefined: a declaration just before it had shown its gold already.
  // `got` (finding 2517): what it says was bought and neither a take nor a report has brought;
  // `shelf`: bought off the trader's shelves: gone from there, and on no record until the page's next pack.
  lastBarter?: { key: string; gold: number; at: number; cellKey?: string; ref?: ObjRef; packs?: number; goods?: true; reports?: number; said?: number; got?: Map<string, number>; gave?: Set<string>; shelf?: Map<string, number> };
  /** Accepted declarations of the pack in this session, and what the last one said of the gold: a trade whose session ended
   *  before any showed its price is booked on the record by the server (worldstate.ts settleDroppedBarter). */
  packsTold?: number;
  itemsReported?: number;
  goldTold?: { by: number; at: number };
  /** Coins of trades the purse has booked and no declaration has shown since (`packs`: packsTold then). `goods` (finding 2517): bought with them out of what the
   *  trader always has, which no take tells; `alone`: the coins of purchases of which nothing but the price was heard; both while `reports` stands. */
  goldUntold?: { n: number; packs: number; cellKey: string; said: number; goods?: BoughtGoods[]; alone?: number; reports?: number };
  /** The last few takes, and gains reported that no take explains (`told`): a trade's goods can be heard before the trade itself (finding 2517). */
  tookLately?: { id: string; n: number; at: number; told?: true }[];
  /** Coins the page has reported as gained (PlayerItemAcquired) that came on the ledger, in this session, and the last of them:
   *  the price of a sale reported so is in the record at the session's end already (settleDroppedBarter; `said` above: `n` before the trade). */
  goldSaid?: { n: number; last: number; at: number; packs: number };
  // OT3-1063 finding 040: the last of this human's take/put ops that did not land (refused, or
  // parked behind a seed), by container ref key: a dropped session's barter is settled by the
  // server only when none of the trade's item ops failed (worldstate.ts settleDroppedBarter).
  containerOpFailed?: { key: string; at: number };
  // OT3-585: what the SERVER saw this player put into one merchant's stock since that merchant's
  // last purse op (worldstate.ts noteSold): item id -> count and unit value (undefined = the
  // tables cannot price it). A purse fall is bounded by its worth, whatever BarterDone claims.
  barterSold?: { key: string; at: number; items: Map<string, { n: number; unit: number | undefined }> };
  // OT3-539: the most gold the server last saw in the pack before a snapshot lowered it, and
  // when (playerstate.ts handleInventory). Bounds what a BarterDone may claim it paid in.
  goldPeak?: { n: number; at: number };
  // OT3-668 (feepair.ts): falls of the pack's gold no purse rise has used yet, and purse rises
  // the pack has not yet been seen to pay for (a service fee is excused once it is).
  goldCredit?: { n: number; at: number; /** finding 220: the NPC talked to at the fall */ key?: string };
  feeOwed?: import('./feepair').FeeOwed;
  goldOpWindow?: { at: number; n: number }; // OT3-174: the last exterior spot they left, for "nearest shrine"
  // When the level last stepped up: one step per window (playerstate.ts handleLevel).
  levelStepAt?: number;
  // Finding 361: the highest level-up refused for its rate (the client kept it): the next claim
  // one above it is a rate-held step, not a level_jump (playerstate.ts handleLevel).
  levelRefused?: number;
  // How far each bar's MAXIMUM has stepped (level-ups) since `at`: a budget of points per window per stat.
  baseStepAt?: Partial<Record<'hp' | 'mp' | 'ft', { at: number; sum: number }>>;
  // OT3-1090: when this session's character creation ended (ChargenComplete's edge): the health
  // maximum settles in the seconds around it (playerstate.ts creationHealth).
  chargenDoneAt?: number;
  // Finding 058: when this character last walked out of a chargen cell (the census office, the
  // prison ship), where nothing it takes is reported (itemsource.ts).
  chargenCellLeftAt?: number;
  // OT3-835: when the Wraithguard's first-equip health shock was accepted as a base drop (once per session).
  wraithShockAt?: number;
  // #369: per-key raise budget for attributes/skills/reputation (playerstate.ts raiseWithin).
  raiseBudget?: Record<string, { at: number; sum: number }>;
  // OT3-278: per-key refilling bucket for attribute/skill raises, the values a raise beyond it
  // still owes (settled as it refills), and the last map the client declared (playerstate.ts).
  statBucket?: Record<string, { tokens: number; at: number }>;
  statPending?: { attributes?: Record<string, number>; skills?: Record<string, number> };
  /** OT3-1063 (finding 043): a declared reputation above what the window allowed, paid out as it
   *  refills (playerstate.ts settleHeldReputation). */
  repHeld?: number;
  statDeclared?: { attributes?: Record<string, number>; skills?: Record<string, number> };
  /** Finding 191: big one-step raises waiting a moment for the learned ability that explains them,
   *  and when an ability fortifying a stat ("attributes:strength", "skills:*") was learned. */
  statRaiseHeld?: { field: 'attributes' | 'skills'; key: string; from: number; to: number; at: number }[];
  abilityFortAt?: Record<string, number>;
  /** Finding 989: the points the abilities learned this session bring to each stat (the same keys), how many of them
   *  each stat has had, and the abilities counted (each once). */
  abilityPoints?: Record<string, number>;
  abilityPointsUsed?: Record<string, number>;
  abilitiesPaid?: Set<string>;
  // #359: Σ(magnitude) of PlayerActiveSpells adds in the current window (playerstate.ts).
  activeMagWindowAt?: number;
  activeMagInWindow?: number;
  // integration (OT3-278): ids of doc.actives at the first active diff after the join; each is
  // exempt from the active-spell budgets once (the restore's re-adds). playerstate.ts.
  restoredActives?: Map<string, number>;
  recentlyUsed?: Map<string, number>; // record id -> when it left the inventory (#359)
  /** OT3-278 (wire F4): the last equipment this client reported, and a pending re-check of the
   *  slots whose items the server did not yet see it hold. */
  /** OT3-278 (wire F5): a vampireSpell an appearance named before the spellbook held it. */
  vampireClaim?: string;
  equipClaim?: { slots: Record<number, string>; rolls?: import('../persist/playerstore').WornRoll[]; nth?: import('../persist/playerstore').WornNth[]; stripped: number; timer?: NodeJS.Timeout; logged?: boolean; deferred?: boolean };
  /** OT3-629: the set last relayed, conjured bound slots included (the stored doc.equipment
   *  leaves those out): what a viewer coming into view is handed while the player is live. */
  equipRelayed?: Record<number, string>;
  /** Finding 916: the sizes relayed with them. */
  rollsRelayed?: import('../persist/playerstore').WornRoll[];
  /** Finding 1523: which of two of one kind each slot holds, relayed with them. */
  nthRelayed?: import('../persist/playerstore').WornNth[];
  // #361: the last moments this player did something that legitimately teleports them --
  // a spell cast (Recall/Intervention), an animated door, a conversation (guild guide, a
  // travel fare). A same-cell jump with none of them recent is a declared teleport.
  lastCastAt?: number;
  casts?: Map<string, number>; // OT3-8: spell id (lowercase) -> when this player last cast it
  lastDoorAt?: number;
  // OT3-278 (false-positives F1/F2): a LOAD door activated (DoorUsed; it sends no DoorState),
  // and a move the server itself ordered (staff /goto /summon /send): where to, and when.
  lastTeleportDoorAt?: number;
  moveRefusals?: { at: number; n: number }; // OT3-278: speed-gate refusals in the last 10 s
  serverMove?: { cellKey: string; x: number; y: number; z: number; at: number };
  lastDialogueAt?: number;
  // Economy fix 8: an open arrest (the guard's ref key, when), and the NPC last talked to.
  // Finding 1305: `others`, guards who arrived in the same while; the window is with whoever came first.
  // Finding 2374: `pardoned`, nothing is owed any more, and the window may still be open.
  arrestBy?: { key: string; at: number; others?: string[]; pardoned?: true };
  // OT3-1063 (finding 153): a bounty lowered out of a guard's arrest or conversation (a fine paid
  // or a sentence taken): the jail screen's release at the closest PrisonMarker, which lands in the
  // marker's own exterior cell a few seconds AFTER the window closes, may follow. One same-cell
  // jump within SENTENCE_JUMP_MS of it is explained, once (connection.ts #361).
  sentenceAt?: number;
  lastTalkKey?: string;
  /** ...and the cell they talked in (findings 1389, 2686). */
  lastTalkCell?: string;
  // When this player last did something a quest script legitimately reacts to OUTSIDE a
  // conversation: a server-validated pickup (OnPCAdd), a container take, a door, a scripted
  // activation (ObjectActivated) or a cell entry (area triggers). quests.ts guestWriteUnbacked.
  questTriggerAt?: number;
  /** OT3-323: SessionWelcome carried the downed flags (the client shows downs and revives). */
  downedFlags?: boolean;
  topicLogOwed?: boolean; // the last JournalSync left older answers out, and the page has not asked for them (quests.ts topicLogGet)
  journalSyncAt?: number; // when JournalSync was last sent: the log-replay window (quests.ts)
  // Where this player's last cell change / teleport claimed they landed. While set, the
  // peer's avatar poses are ignored for them: the avatar teleports on the RELAY of the cell
  // change, so its stream still says the old place for a while -- and one stale sample is a
  // >256-unit divergence that hard-snaps the player straight back where they teleported
  // from (s51: a 12-far-travels-a-minute bounce loop; s22: a respawned player pinned to
  // their corpse). Cleared the moment the peer streams a pose NEAR this target -- a fixed
  // timer raced the peer's actual catch-up and lost on slow boxes.
  // `seq`: the owner's input seq at the teleport. A stale peer entry can be near the target
  // by coincidence (interior->interior doors: both near the origin), so distance alone is
  // not proof the avatar arrived -- the entry must also have consumed input newer than the
  // teleport. Distance is 3-D for the same reason.
  // `armedAt`: when the teleport happened (`at` is re-armed by the never-arrived warn).
  // `rebase`: a cross-cell move whose avatar may still be moved ONCE to where the client
  // walked while the peer loaded the cell (connection.ts, the door-snap fix).
  teleportPose?: { x: number; y: number; z: number; at: number; seq: number; armedAt?: number; rebase?: boolean };
  // The last ACCEPTED PlayerCellChange position: the baseline a stream of same-cell
  // declarations (fast motion) is measured from (connection.ts handleCellChange).
  lastDeclared?: { x: number; y: number; z: number; at: number };
  avatarPoseLogged?: boolean;
  /** Finding 1878: a simulator in the very turn of its login, which sends it every sheet (syncStateOnJoin). */
  sheetsWithLogin?: boolean;
  /** Finding 1879: when the simulator was last sent this character mid-session. */
  sheetSentAt?: number;
  /** Finding 2030: the pack it was sent then, and whether the page has changed a wear or charge since. */
  sheetPack?: string;
  sheetStatesDue?: boolean;
  statsDropLogged?: boolean; // one simpeer.avatar_stats_gated log per streak // simpeer.avatar_first_pose emitted for this session
  peerPoseAt?: number;
  poseVersion: number;
  poseSentVersion?: number; // poseVersion as of the last MoveBroadcaster tick (acceptPeerPose)
  stateSent?: Buffer; // the last 0x0103 payload the tick sent this player (unchanged = not resent)
  /** CONSECUTIVE implausible speed WINDOWS. A single one is ordinary, so enforcement waits for
   *  a run — which is what tells a bad link apart from a client actually moving that way. */
  implausibleRun?: number;
  /** Baseline for the speed envelope: a pose and the time it was measured.
   *
   *  Speed is measured against THIS rather than against the previous frame, because frame
   *  spacing is ARRIVAL spacing and a stalled connection delivers a burst. Per-frame, that burst
   *  is a normal distance over a near-zero dt — an enormous apparent speed for a player who did
   *  nothing wrong. Over a fixed window the same burst is just the distance actually travelled
   *  in that window, which is the quantity the envelope is about. */
  moveAnchor?: { x: number; y: number; z: number; at: number };
  /** Finding 2789: when the poses of a stalled line began to arrive (connection.ts noteStall). */
  burstAt?: number;
  /** Timestamps of recent NON-ADJACENT exterior cell changes — Recall, Divine Intervention,
   *  Almsivi, a silt strider, or a client inventing its own teleport. Walking is always to an
   *  adjacent cell, and a door goes through an interior, so this list only ever holds real
   *  jumps. Bounded by the rate check that reads it. */
  farJumps?: number[];
  /** OT3-278: accepted load-type cell changes into a cell not seen in the last 10 s, and
   *  refusals (last 60 s), connection.ts. OT3-1063 (finding 042): `cellHops` holds every accepted
   *  load-type change (last 10 s, capped at twice the load cap), `cellsSeen` the cells this player
   *  left or entered through one in the last 10 s: going back into one of those is a hop, not a load. */
  cellLoads?: number[];
  cellHops?: number[];
  cellsSeen?: Map<string, number>;
  cellLoadRefusals?: number[];
  /** OT3-1063 finding 314: the cell the client declared and the cell-load cap refused; its moves are dropped until a cell change is accepted. */
  cellRefusedTo?: string;
  /** Finding 861: the last SimReady this player's client was sent. */
  simReadyTold?: boolean;
  /** Items this character has acquired SINCE its last full PlayerInventory snapshot.
   *
   *  Closes the race that made drop conservation unenforceable: the snapshot is a 2 s diff, so
   *  a player who picks something up and drops it immediately outruns their own declaration and
   *  the server has not yet been told they hold it. That is ordinary play, and refusing it broke
   *  a real scenario — which is why unowned drops were only ever COUNTED. Credit arrives per
   *  event instead, and is cleared by the next snapshot (which now includes it). */
  pendingAcquired?: Map<string, number>;
  /** Finding 1559: of those, the ones with a source the server knows (a quest's line, a gift, a take, a thing off the ground). */
  knownGains?: Map<string, number>;
  /** OT3-591: what an inventory declaration took off the pack lately (id -> count, when): the
   *  drop or put that removed it may land after that declaration (playerstate.ts recentlyLeft). */
  invLeft?: Map<string, { n: number; at: number; packs?: number }>; // `packs`: packsTold with that declaration
  /** OT3-574: items whose stolen marks dropped lately (lowercase id -> ms), stolen.ts noteUnstolen. */
  unstolenAt?: Map<string, number>;
  /** Finding 1957: when the list of stolen marks was last full: the pack may hold stolen things it does not name. */
  stolenFullAt?: number;
  /** OT3-278: items the SERVER already put in the doc (a container take, a pickup), by record
   *  id: the client's own report of the same acquisition (PlayerItemAcquired) is absorbed here
   *  instead of crediting pendingAcquired twice. Cleared with it by each inventory snapshot. */
  serverCredited?: Map<string, number>;
  /** Finding 2164: the same for what a quest line on the page gave (its report says so): the two never pass for each other. */
  lineCredited?: Map<string, number>;
  /** OT3-1063 (finding 098): AdminGives not yet seen in a declaration (owedgives.ts); folded into the doc at logout. */
  owedGives?: import('./owedgives').OwedGive[];
  /** Finding 737: what the page reported as new in its pack in the last seconds, by lowercase id (owedgives.ts). */
  gainedLately?: Map<string, { n: number; at: number }>;
  /** OT3-1063 (finding 915): pickups answered and not yet seen in the client's pack (opentakes.ts). */
  openTakes?: import('./opentakes').OpenTake[];
  /** ...and the session's end has settled them: a take still in its lane is dropped. */
  takesClosed?: boolean;
  /** OT3-736: container takes received and not yet decided, by lowercase record id (takesinflight.ts). */
  takesInFlight?: Map<string, { n: number; at: number }>;
  /** Finding 1500: of the takes in flight, what their reports have paid for already, and whose report it is
   *  (takesinflight.ts). */
  paidAhead?: Map<string, number>;
  /** Finding 2980 (takesinflight.ts): what the page reported of its own, in order; and how far that had come as a thing was laid down, by its
   *  key on the floor. */
  came?: { id: string; n: number; no: number }[];
  cameNo?: number;
  laidMarks?: Map<string, { id: string; no: number; ahead: number }>;
  otherGains?: Map<string, number>;
  takeReports?: Map<string, { n: number; at: number }>;
  loneReports?: Map<string, { n: number; at: number }>;
  reportedEarly?: Map<string, { n: number; at: number }>;
  reportsIgnored?: Map<string, { n: number; at: number }>;
  shortOf?: Map<string, { n: number; at: number }>;
  takesOnLanes?: Set<{ id: string; lane: string | undefined }>;
  /** Findings 2163, 2168: takes received and not decided, and refusals the page has not shown it heard (refusalheard.ts). */
  takesAsked?: import('./refusalheard').Asked[];
  leaving?: import('./refusalheard').Leaving[];
  /** Finding 2514: the TradeApplys not answered yet (trade.ts), with what they take off the pack. */
  appliesSent?: { id: number; items: { id: string; n: number }[]; at?: number; seq?: number }[];
  /** Finding 1118: how many TradeApplys this session was sent; a declared pack says how many are in it (`applies`). */
  appliesCount?: number;
  refusedMoves?: import('./refusalheard').RefusedMove[];
  /** OT3-886: gains a declaration stored with no server-seen source yet, by lowercase record id
   *  (takesinflight.ts noteDeclaredAhead): a container take landing after it is that same gain. */
  declaredAhead?: Map<string, { n: number; at: number }>;
  /** OT3-673: this session has had an inventory declaration accepted (playerstate.ts
   *  handleItemAcquired: before it, a credit for an id in doc.invSrv is a replay, not a gain). */
  invDeclared?: true;
  /** OT3-278 outbox: the highest one-shot seq applied (mirror of the doc's `oseq`); set only for
   *  a client that speaks the outbox, so a sync names it only to clients that can read it. */
  oseqApplied?: number;
  /** Finding 1445: until then this page may be saying again what a dead line swallowed: judged as ever, but a refusal is no
   *  mark against the player. Unset on a character's first session. */
  replaysUntil?: number;
  /** Finding 1501: where the last session's line died: what the page says again may have been done there (worldstate.ts sawCell). */
  replayCell?: string;
  /** Finding 1443: when what the page says again was let through (connection.ts releaseHeld); unset = with the join. */
  replayFrom?: number;
  // P4: gold accepted from inventory declarations in the current minute (playerstate.ts).
  goldWindow?: { at: number; gained: number };
  // OT3-278 (false-positives F3): per-key refilling budgets for inventory gains the server saw no
  // source for, and what the client declared beyond them (held back, paid out as they refill).
  invBucket?: Record<string, { tokens: number; at: number }>;
  invHeld?: Map<string, number>;
  // OT3-189: the last server-seen event that explains a gold change (economy.ts).
  goldHint?: { source: import('./economy').GoldSource; at: number };
  // OT3-1063 (finding 156): gold this player paid into merchant purses lately (economy.ts
  // notePursePaid): what an item bought back after a give, drop or put may be explained by.
  pursePaid?: { gold: number; at: number };
  // OT3-1063 (finding 157): ingredients that left the pack lately (economy.ts noteBrewFell): what a
  // brewed potion of a departed id may be explained by.
  brewFell?: { fell: Map<string, number>; at: number };
  /** Finding 2066: what they picked up from the world lately (economy.ts notePickup). */
  pickedUp?: { id: string; n: number; sure: boolean; at: number }[];
  // OT3-314: this client reports its item sources itself (PlayerInventory `isrc`): the record id
  // of a pickup, BarterDone, ItemGain for script grants. Set, a journal entry no longer opens
  // the "any 4 items" quest wildcard (the reward comes as an ItemGain instead).
  itemSourceReports?: boolean;
  // Backlog 337/384: the distinct far cells this session's ObjectEnabled messages have named.
  // A far exterior must be well-formed; at most MAX_FAR_ENABLE_CELLS distinct far cells.
  farEnableCells?: Set<string>;
  // Backlog 368: when this session's far DISABLES happened (ms), newest last, trimmed to the
  // rate window. A far disable hides a door/NPC/trigger for every entrant and persists.
  farDisablesAt?: number[];
  farDisableTotal?: number;
}

export class Roster {
  private byId = new Map<number, Player>();
  private byAccount = new Map<string, Player>();
  // OT3-71: join-path lookups were roster scans. name/charId change only through
  // addAuthed/rename/remove, which keep these in step. First session wins a key,
  // as the old scan (insertion order) did; when it leaves, index() finds the next holder.
  private byName = new Map<string, Player>();
  private byChar = new Map<string, Player>();
  private nextId = 1;
  private inWorldCache?: Player[];
  private inWorldByChar?: Map<string, Player[]>; // made from inWorldCache, forgotten with it
  /** OT3-69: who stands in which cell, kept in step by joinWorld/remove and Player.cellKey writes. */
  readonly interest = new Interest();

  get count(): number {
    return this.byId.size;
  }

  // Humans only: a headless sim peer (Phase H) is infrastructure, not a participant, so it
  // must not fill a maxPlayers slot, appear in the lobby, or be counted for anyone. Every
  // human-facing surface uses these; the simulation paths (broadcaster, authority) still use
  // count/inWorld() because the peer is very much a real occupant THERE.
  get humanCount(): number {
    // CAPACITY AND LIFECYCLE. Excludes bots as well as system peers: a world holding only
    // bots is an EMPTY world, or it never idles and its headless engine never sleeps.
    let n = 0;
    for (const p of this.byId.values()) if (!p.system && !p.bot) n++;
    return n;
  }

  humansInWorld(): Player[] {
    return this.inWorld().filter((p) => !p.system);
  }

  /** OT3-509: the in-world sim peers (normally one), from the interest index, not a roster walk. */
  systemsInWorld(): Player[] {
    const out: Player[] = [];
    this.interest.systems((p) => out.push(p));
    return out;
  }

  /** OT3-509: every in-world player who can see `cellKey` (the same cell, or an exterior within one
   *  on each axis: cellsVisible) plus every sim peer, each once. What a relay to "the viewers and
   *  the peer" visits, from the interest index instead of the whole roster. */
  viewersAndPeers(cellKey: string | undefined, fn: (p: Player) => void): void {
    if (cellKey === undefined) { this.interest.systems(fn); return; }
    this.interest.hearers(cellKey, () => true, fn);
  }

  // Hot: read once per broadcaster tick and once per relayed actor batch. Cached because
  // it allocated and re-filtered the whole roster every time. The membership only changes
  // in joinWorld/remove, which invalidate. CALLERS MUST NOT MUTATE the returned array.
  inWorld(): Player[] {
    return (this.inWorldCache ??= [...this.byId.values()].filter((p) => p.inWorld));
  }

  /** The sessions of `charId` in the world (normally one). The walks and the respawns ask this for every character on
   *  every pass: a look through the whole roster each time grows with the square of the players (OT3-3403). */
  inWorldAs(charId: string): readonly Player[] {
    if (!this.inWorldByChar) {
      this.inWorldByChar = new Map();
      for (const p of this.inWorld()) { const l = this.inWorldByChar.get(p.charId); if (l) l.push(p); else this.inWorldByChar.set(p.charId, [p]); }
    }
    return this.inWorldByChar.get(charId) ?? [];
  }

  get(id: number): Player | undefined {
    return this.byId.get(id);
  }

  /** Finding 569: the player who had `id`, also when they have a new session since (a reload, a lost connection). The
   *  peer names whoever struck an actor by the session that struck it, up to half a minute later. */
  sameCharacter(id: number): Player | undefined {
    const here = this.byId.get(id), charId = here ? undefined : this.left.get(id);
    return here ?? (charId !== undefined ? this.byChar.get(charId) : undefined);
  }
  /** The last sessions that left -> their character. */
  private readonly left = new Map<number, string>();
  private static readonly MAX_LEFT = 1024;

  findByName(name: string): Player | undefined {
    return this.byName.get(name.toLowerCase());
  }

  activeForAccount(accountKey: string): Player | undefined {
    return this.byAccount.get(accountKey);
  }

  // One session per CHARACTER (not account): byAccount holds only the latest session of an
  // account, so a phone on char A and a laptop on char B need a charId lookup.
  activeForChar(charId: string): Player | undefined {
    return this.byChar.get(charId);
  }

  rename(player: Player, name: string): void {
    this.unindex(this.byName, player.name.toLowerCase(), player, (p) => p.name.toLowerCase());
    player.name = name;
    if (this.byId.get(player.id) === player && !this.byName.has(name.toLowerCase())) this.byName.set(name.toLowerCase(), player);
  }

  // OT3-297: a display-name change for a LIVE session, shared by the in-game ProfileSetup and
  // the gateway's front-door relay (server.ts action 'handleChanged'). Renames in the roster
  // and, if the name actually changed and the player is in-world, re-sends PlayerJoinWorld
  // {id,name} to every in-world session (the renamer included); clients treat a known id as
  // a rename. Returns whether an announcement went out, so a second caller for the same
  // change (the name is already current) announces nothing.
  renameLive(player: Player, name: string): boolean {
    const before = player.name;
    this.rename(player, name);
    if (!player.inWorld || player.system || player.name === before) return false;
    // OT3-322 (L4): a server-muted player's new name is not announced to the world (a rename was
    // a way to put words in front of everyone while muted). The renamer still hears it; others
    // see the new name when they next meet them (the join/cell-entry snapshot).
    if (this.isServerMuted?.(player.accountKey) === true) {
      player.peer.sendEvent('PlayerJoinWorld', { id: player.id, name: player.name });
      return false;
    }
    fanOut({ id: player.id, name: player.name }, (b) => { for (const p of this.inWorld()) p.peer.sendEvent('PlayerJoinWorld', b); });
    return true;
  }
  /** OT3-322 (L4): a moderator mute (Social.isMuted(SERVER_MUTER, acct)), set in server.ts. */
  isServerMuted?: (accountKey: string) => boolean;

  // Drop player's entry; if it held the key, hand it to the next session with the same key.
  // The rescan runs only on a collision (two sessions of one name/char), which is rare.
  private unindex(map: Map<string, Player>, key: string, player: Player, keyOf: (p: Player) => string): void {
    if (map.get(key) !== player) return;
    map.delete(key);
    for (const p of this.byId.values()) if (p !== player && keyOf(p) === key) { map.set(key, p); return; }
  }

  private allocId(): number {
    // u16, skip 0 and in-use ids; wraps long before 65535 concurrent players matters.
    for (let i = 0; i < 0x10000; i++) {
      const id = this.nextId;
      this.nextId = this.nextId >= 0xffff ? 1 : this.nextId + 1;
      if (!this.byId.has(id)) return id;
    }
    throw new Error('playerId space exhausted');
  }

  addAuthed(name: string, accountKey: string, rank: number, peer: Peer, ip = '', charId = accountKey): Player {
    const player: Player = {
      id: this.allocId(),
      name,
      accountKey,
      charId,
      rank,
      peer,
      ip,
      inWorld: false,
      moveSeq: 0,
      poseVersion: 0,
    };
    // cellKey is an accessor so every write -- connection.ts, resume, tests -- reaches the interest
    // index; a write site that forgot would otherwise strand the player in the wrong bucket.
    let cell: string | undefined;
    Object.defineProperty(player, 'cellKey', {
      enumerable: true,
      configurable: true,
      get: () => cell,
      set: (v: string | undefined) => { cell = v; if (player.inWorld) this.interest.moved(player, v); },
    });
    this.byId.set(player.id, player);
    this.byAccount.set(accountKey, player);
    if (!this.byName.has(name.toLowerCase())) this.byName.set(name.toLowerCase(), player);
    if (!this.byChar.has(charId)) this.byChar.set(charId, player);
    return player;
  }

  // SessionReady: announce to everyone in-world (including the joiner), then give the
  // joiner the full roster snapshot.
  joinWorld(player: Player): void {
    player.inWorld = true;
    player.joinedWorldAt = Date.now();
    this.inWorldCache = this.inWorldByChar = undefined; // before the reads below, or the joiner misses itself
    this.interest.add(player);
    // A system peer is invisible as a PARTICIPANT: it is never announced and never listed,
    // so no client spawns a puppet NPC of it. But it is announced TO — it needs everyone
    // else's poses to simulate them — and a human joining is still announced normally. So
    // the join broadcast is suppressed only for the peer's own arrival, and the peer is
    // filtered out of every roster others receive.
    if (!player.system)
      fanOut({ id: player.id, name: player.name }, (b) => { for (const p of this.inWorld()) p.peer.sendEvent('PlayerJoinWorld', b); });
    player.peer.sendEvent('PlayerList', {
      players: this.humansInWorld().map((p) => ({ id: p.id, name: p.name })),
    });
    log('info', 'player.join_world', { id: player.id, name: player.name, system: player.system === true });
  }

  /** `deferLeave`: OT3-278 combat logging (combatlinger.ts) holds PlayerLeaveWorld back so
   *  the body stays in the world; it calls announceLeave when the linger ends. */
  remove(player: Player, deferLeave = false): void {
    if (!this.byId.delete(player.id)) return; // already removed (supersede + close race)
    this.inWorldCache = this.inWorldByChar = undefined;
    this.interest.remove(player);
    if (this.byAccount.get(player.accountKey) === player) this.byAccount.delete(player.accountKey);
    this.unindex(this.byName, player.name.toLowerCase(), player, (p) => p.name.toLowerCase());
    this.unindex(this.byChar, player.charId, player, (p) => p.charId);
    if (player.inWorld) {
      player.inWorld = false;
      if (!player.system) {
        this.left.set(player.id, player.charId); // finding 569
        if (this.left.size > Roster.MAX_LEFT) this.left.delete(this.left.keys().next().value!);
      }
      // Mirror joinWorld: no client ever spawned a puppet for a system peer, so no client
      // needs a leave for it. Announcing one would name an id they never knew.
      if (!player.system && !deferLeave) this.announceLeave(player.id);
      log('info', 'player.leave_world', { id: player.id, name: player.name, ...(deferLeave ? { lingering: true } : {}) });
    }
  }

  announceLeave(id: number): void {
    fanOut({ id }, (b) => { for (const p of this.inWorld()) p.peer.sendEvent('PlayerLeaveWorld', b); });
  }
}
