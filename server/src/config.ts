// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Config = config.default.toml (shipped next to the package) deep-merged with
// <dataDir>/config.toml, then a programmatic override (tests). Scalars/arrays replace,
// tables merge key-by-key. Validated into a strict shape; bad values fail boot loudly.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { randomBytes } from 'node:crypto';
import { log } from './log';
import { parseDataOrigin } from './net/data-origin';
import { parseRegionDefs, EXTERIOR_CELL_UNITS, PROCESSING_RANGE_UNITS, type RegionDef } from './peers/regions';

/** OT3-698: the smallest [simPeer] farAiDistance (the engine clamps to the same floor, mwmechanics/farai.hpp). */
export const FAR_AI_MIN_DISTANCE = 1024;
import { parseClusterSettings, slotKey, type ClusterSettings } from './peers/cluster';
import { parseRemotePeers, type RemotePeerDef } from './peers/remotepeer';
import { parseLayerSettings, type LayerSettings } from './gateway/layers';
import { RESPAWN_DELAY_DEFAULT_SEC, RESPAWN_DELAY_MAX_SEC } from './core/deathwait';
import { envValue } from './envnames';
import { ENGINE_PHASE_BITS } from './phase/budget';
import { LINE_LEAST_MS, LINE_MOST_MS } from './core/lines';
import { AGGRO_BOUNDS, AGGRO_DEFAULTS, type AggroSettings } from './core/aggro';

export interface Config {
  /** maxPlayers is the EFFECTIVE cap: measuredCapacityPerRegion x region count when that is set
   *  (OT3-139), else the configured [server] maxPlayers (256 by default, an unmeasured guess). */
  server: { name: string; motd: string; maxPlayers: number; password: string; measuredCapacityPerRegion?: number; peerAddresses: string[];
    /** Finding 1026 (core/loophold.ts): newcomers wait while this server's loop p99 is over this many ms. 0 = off. */
    holdJoinsLoopMs: number;
    /** Finding 1038 (core/simhold.ts): newcomers wait while the world runs under this share of real time. 0 = off. */
    holdJoinsSimReal: number };
  // A headless OpenMW the server runs itself. It holds cell authority for every world, and
  // it is the ONLY thing permitted to simulate NPCs — a player's browser never does it for
  // anyone else. Mandatory: a server that cannot start one refuses to boot (see server.ts),
  // because the alternative is a world whose NPCs never move while it reports itself healthy.
  // F3: where this world's clients can find the world directory. Empty = no gateway, and
  // the in-game world browser simply reports that there is nothing to browse (a single
  // self-hosted world is a complete, valid setup).
  // `serverToken` is how a WORLD PROCESS proves to the gateway that it is a trusted part of
  // the platform rather than a client. One config.toml in the shared dir drives the gateway
  // and every world it spawns, so both sides read the same value without extra plumbing.
  // Empty means no trust path exists at all -- creating a world from in-game is refused,
  // which is the safe direction to fail.
  // OT3-503: `[gateway.layers]`, several world processes sharing the store (gateway/layers.ts).
  // Off by default (DECISIONS-V2 OT3-423): one world process.
  gateway: { url: string; serverToken: string; layers?: LayerSettings };
  /** "section.key" paths the operator explicitly stated (see statedPaths). Empty for a config
   *  built purely from the shipped defaults. Populated by loadConfig, not by validate(). */
  stated?: Set<string>;
  /** Set when the dashboard's own override file failed to validate and an older snapshot (or
   *  none at all) was used instead. The dashboard surfaces this and the notifier reports it:
   *  a silent revert is precisely the thing an operator must not discover by accident. */
  dashboardFallback?: string;
  simPeer: {
    /** Always true once boot succeeds; boot fails otherwise. Kept so call sites read clearly. */
    enabled: boolean;
    binary: string; // absolute path to the headless openmw
    configDir: string; // --config (its own isolated openmw.cfg + settings.cfg)
    userDataDir: string; // --user-data
    startCell: string;
    maxPeers: number; // spill valve only: ONE peer covers every cell (see server.ts simPeerPass)
    /** Hold a cell's anchor this long after the last player leaves it, so walking a cell
     *  border does not flap the peer's grid. Dropping an anchor is cheap — the engine unloads
     *  cells no anchor covers — so this is purely hysteresis. */
    anchorIdleSec: number;
    /** OT3-288: after this many seconds with nobody in it, a held exterior anchor goes to the
     *  peer flagged `idle`: the peer keeps that one cell loaded and drops the 3x3 around it and
     *  its processing range. Before that it is a full anchor (a door hop, a shop visit). */
    anchorRingIdleSec: number;
    /** OT3-288: skip local scripts (mwscript, Lua onUpdate) on objects outside every player's
     *  processing range on the peer. false = they all run, as before. */
    scriptRangeGate: boolean;
    /** OT3-656: the peer's distance-tiered actor simulation (actorutil simFarActorTick). An idle
     *  actor outside every player's processing range ticks its remaining per-frame work every
     *  Nth frame with the skipped time added, and the peer skips work nobody observes on it.
     *  Passed as OPENMW_MP_FAR_ACTOR_TICK. 0 = off (every actor every frame, as before); 2..20. */
    farActorTick: number;
    /** OT3-478: the peer's threat-lite combat target rule (last avatar to hit it, and its current
     *  target, count as closer). Passed as OPENMW_MP_THREAT. false = nearest player, as vanilla. */
    threatRule: boolean;
    /** OT3-500 ring cost: a live anchor loads only the neighbour cells within this many units of
     *  it (peers/regions.ts ringCells). 0 = the full 3x3 (default). Values under the processing
     *  range (7168) are refused: a player's own engine would run AI the peer does not. */
    ringMargin?: number;
    /** OT3-698 far-actor AI: on the peer, an actor farther than farAiDistance (horizontal world
     *  units) from every player body -- or in an interior no player is in -- and doing only
     *  ambient AI (standing, wandering; never combat, pursuit, a scripted walk or a follower) runs
     *  its AI every farAiEvery-th frame, with the skipped time banked. Movement and physics stay
     *  every frame. Passed as OPENMW_MP_FAR_AI / _DISTANCE / _EVERY. false (default) = vanilla. */
    farAi?: boolean;
    /** OT3-698: 1024..7168 (the actors processing range: nothing beyond it runs AI at all). Default 3500. */
    farAiDistance?: number;
    /** OT3-698: 2..4. Default 2. */
    farAiEvery?: number;
    /** OT3-500: pin each peer process to one of these CPU cores (taskset -c), the first one no
     *  running peer uses; none free or empty = unpinned. Give the Node process the others. */
    cpuCores?: number[];
    /** OT3-77: hand-cut region peers, `[[simPeer.regions]]` (id, rects = [[x0,y0,x1,y1],...]). Absent = one region, 'world'. */
    regions?: RegionDef[];
    /** With 2+ regions, keep one started-and-idle peer to promote on demand (default true). */
    warmSpare?: boolean;
    /** OT3-501 (peer cluster Stage 2): `[simPeer.cluster]`, N interchangeable peers that own
     *  cell clusters by load, with handover and failover (peers/cluster.ts). enabled = false
     *  (default) = the static regions / the single 'world' peer, unchanged. */
    cluster?: ClusterSettings;
    /** OT3-502 (peer cluster Stage 3): the URL the supervisor's peers dial (ws:// or wss://, e.g.
     *  over a private network). Empty (default) = ws://127.0.0.1:<port>/ws, as before. */
    wsUrl?: string;
    /** OT3-502: `[[simPeer.remotePeers]]`, peers on other hosts, each bound to one peer key with
     *  its own token (sha256 here). Empty (default) = no remote peer can authenticate. */
    remotePeers?: RemotePeerDef[];
    /** OT3-278 recovery (see "When the sim peer dies" in README): first / largest gap between
     *  attempts to bring a disabled peer back, and the slow gap for a hello refusal. */
    recoverRetryMinSec?: number;
    recoverRetryMaxSec?: number;
    misconfigRetrySec?: number;
    /** Unsimulated this long (or disabled): new joiners are refused, retryably. */
    refuseJoinsAfterSec?: number;
    /** Unsimulated this long: players already in are sent to the reconnect screen. 0 = never. */
    outageGraceSec?: number;
    /** Unsimulated this long: the world process exits cleanly so it is started fresh. 0 = never. */
    exitAfterUnsimulatedSec?: number;
    /** OT3-301, [[simPeer.regions]] only: what happens to players in ONE region whose peer stays
     *  down past outageGraceSec. 'evict' (default) = the reconnect screen, as for the world;
     *  'keep' = they stay, with frozen NPCs, until the region's peer is back. */
    regionOutageAction?: 'evict' | 'keep';
    /** OT3-301: recovering this long = one sim.outage_alert (and sim.outage_recovered after). 0 = never. */
    alertAfterRecoveringSec?: number;
    /** OT3-301: restart a region's peer that is alive but far too slow (core/slowpeer.ts). Opt-in. */
    slowRestart?: boolean;
    slowRestartSimRealBelow?: number;
    /** OT3-308 admission valve (core/simadmit.ts): a peer holding this many cells is BUSY and a
     *  new entry into a cell no peer holds is refused with the transient SERVER_FULL. 0 = off. */
    admitHeldCellsPerPeer?: number;
    /** OT3-308: a peer whose sim/real over the last 30 s is under this is BUSY (same refusal). 0 = off. */
    admitMinSimReal?: number;
    /** Finding 2152: whoever has waited at the valve this many minutes comes in although the peer is busy, one every 30 s.
     *  0 (default) = they wait until there is room. */
    admitMaxWaitMin?: number;
    slowRestartFrameP99Ms?: number;
    slowRestartAfterSec?: number;
    slowRestartStartGraceSec?: number;
    slowRestartMinGapSec?: number;
    /** E1 measurement: path for OPENMW_OSG_STATS_FILE on the peer (resource-cache counts).
     *  Empty = off. Set it for a measurement run, read the file, turn it back off. */
    osgStatsFile: string;
    idleReapMs: number; // reap a peer whose world has had no humans this long
    startTimeoutMs: number;
    restartBackoffMs: number;
    /**
     * Optional prebuilt navmesh.db seeded into a new world's peer user-data (F15).
     *
     * The peer already caches navmesh to <user-data>/navmesh.db and a warm restart regenerates
     * NOTHING -- measured on the peer image: a cold start adds 138 collision shapes and builds a
     * 3.55MB db, a warm start adds 0 and leaves the file byte-identical. But every world gets its
     * OWN user-data dir (worlds must not share one), so each newly spawned world pays the cold
     * cost again, and the gateway spawns and reaps worlds continuously.
     *
     * Seeding from one prebuilt db gets that back without an offline navmesh generator. Copied,
     * not shared: openmw refuses concurrent writers to a single navmeshdb.
     *
     * Empty (the default) disables seeding, so existing deployments behave exactly as before.
     */
    navmeshTemplate: string;
  };
  /** OT3-278: operator-installed mods. */
  mods: {
    /** OpenMW Lua mods (.omwscripts) load on every browser and on the peer, unreviewed. true =
     *  today's behaviour; false = their .omwscripts are left out of the load order (logged). */
    allowLua: boolean;
  };
  /** OT3-275: the per-cell / per-region budget of active PEER phases (phase/budget.ts). */
  phases: {
    /** Admitted peer phases per cell (base not counted). Past it a character is simulated as base. */
    maxActivePerCell: number;
    /** Distinct admitted peer phase keys per region (one peer process). At most 256, the engine's mask. */
    maxActivePerRegion: number;
    /** OT3-1063 finding 510: slots of the two caps above that worlds which only hide someone (a
     *  stranger's kills) leave free for private fights, escorts and quest actors (budget.ts rule 4). */
    reservePerCell: number;
    reservePerRegion: number;
    /** A cell whose demanded phases pass this logs phase.cell_over_alert and counts on the alert gauge. */
    alertActivePerCell: number;
    /** OT3-278 (tables): refuse players while the table set's stamp does not fit the world
     *  (content_table.stamp_mismatch). Default: true, false under [login] allowHarnessAuth. */
    requireMatchingTables: boolean;
    /** An admitted key whose holders are online but not near keeps its slot this long. */
    releaseGraceSec: number;
    /** OT3-274: ghost targets (another phase's actor someone is engaged with) shown per viewer,
     *  nearest first. 0 = ghost players only. Not a peer phase: costs relay bytes only. */
    maxGhostTargetsPerViewer: number;
    /** TEST ONLY (OT3-209 soak): every online character gets one synthetic peer-visible fact in
     *  the cell it stands in, variant = hash(charId) mod this. 0 = off. Refused unless
     *  [login] allowHarnessAuth is on. */
    soakVariantsPerCell: number;
    /** OT3-540: a player's first blow that forks a peaceful NPC into their own copy is replayed on
     *  the copy as vanilla's assault: the victim (and any actor of that phase) reports it, with
     *  the iCrimeAttack bounty when a witness of Alarm >= 100 does. true = vanilla (the default);
     *  false = the fight in a fork raises no assault bounty (the pre-OT3-540 rule). */
    forkAssaultCrime: boolean;
    /** OT3-553: the actors siding with a forked victim (its followers and escorts, the NPC it
     *  follows) join the fork and fight the attacker, as vanilla's ally aid does. Each costs a
     *  variant in the fork's phase (no new phase key). true = vanilla (the default); false = the
     *  pre-OT3-553 rule: a fight in a fork is one on one. */
    forkAllies: boolean;
    /** OT3-644: a player's blow on a protected story actor (content-table storyActors) they hold
     *  no licence for forks into their own world like a licensed one: the fight, the death and its
     *  consequences are theirs alone (vanilla's "thread of prophecy severed", the main quest's back
     *  path through Vivec). true = vanilla (the default); false = such a blow is spared (OT3-164). */
    storyUnlicensedFork: boolean;
  };
  login: {
    allowRegistration: boolean;
    /** OT3-700: a NEW account (first SSO sign-in) must present inviteCode once. Existing
     *  accounts are never asked. auth/invite.ts. */
    requireInvite: boolean;
    /** Generated by the server (the wizard, or the first boot with requireInvite on and no
     *  code), never typed by hand; shown to dashboard owners only. "" = none yet. */
    inviteCode: string;
    /** Where a player without an invite is sent to get one (e.g. the server's Discord). https only; "" = no link. */
    inviteHelpUrl: string;
    resumeWindowSec: number;
    requireProfile: boolean;
    // The shipped client can auto-register with a FIXED, publicly known password
    // (?mpauto=1, used by the browser harness). That is a test affordance, not a login
    // method: on a real server it would let anyone create — and then take over — accounts
    // by name. Off by default; the harness turns it on for its own servers.
    allowHarnessAuth: boolean;
  };
  content: { enforce: 'strict' | 'sizes' | 'names' | 'off'; allowStockSwap: boolean;
    /** OT3-278 (tables): the engine's encoding= (win1252 | win1250 | win1251): the peer cfg's and the tables'. */
    encoding: 'win1252' | 'win1250' | 'win1251';
    /** OT3-44: the origin the page reads the hosted /mwdata BYTES from (an S3-compatible bucket or
     *  a CDN in front of one). '' = same-origin. See net/data-origin.ts. */
    dataOrigin: string;
    /** OT3-700: an account that redeemed the invite code may read the server's own /mwdata
     *  without uploading its ESMs. Off by default (serving the game has legal weight,
     *  docs/LEGAL.md); read per request. */
    serveToInvited: boolean;
    /** OT3-1011: EVERY signed-in account may read the server's own /mwdata without uploading its
     *  ESMs, invited or not (the open beta: no invite, no upload; maintainer 2026-11-30). Its own
     *  switch, never derived from [login] requireInvite: who may sign up and who is handed the
     *  game are separate answers, and the second has legal weight. Off by default; read per request. */
    serveToAll: boolean };
  sharing: {
    // OT3-51/OT3-113: journal, quest globals, factions and crime are per character; the old
    // journal/questVars/factions/crime switches are ignored (warned once at load).
    map: boolean;
    regressAllowlist: string[];
    // Phase 4: mwscript globals that are WORLD state rather than a character's quest
    // progress (added to the built-in conservative set); and whether co-present party
    // members earn credit for objectives they were present and eligible for.
    worldGlobals: string[];
    /** OT3-282: ship the phase tables' script-class table to every engine at join (default off). */
    scriptClasses: boolean;
    /** OT3-287: check a client's quest effects against phase-ref-effects.json (default observe). */
    questEffectCheck: 'off' | 'observe' | 'enforce';
    /** OT3-287: record ids whose effects are always accepted (mods the scan never saw). */
    questEffectAllow: string[];
    /** OT3-292: a bystander's kill-reached journal stage / OnDeath global (core/killeffects.ts;
     *  default observe: counted and logged, applied anyway). */
    killEffectCheck: 'off' | 'observe' | 'enforce';
    /** OT3-284: with scriptClasses off too, a sim-peer write to a story global never wins over
     *  the character's own and credits only a named causer (default on; needs the tables). */
    peerStoryIsolation: boolean;
    /** OT3-284: with scriptClasses off too, seed the peer with world globals only and relay no
     *  human story write to it (default off: with the table off the peer still runs quest scripts). */
    peerWorldSeedOnly: boolean;
    /** OT3-350: with scriptClasses off, script ids (a trailing * matches a prefix) the sim peer
     *  still never runs: they go to the peer alone as 'client' in an otherwise all-'both' table.
     *  Default the Great House stronghold stage scripts. World-class ids are never moved. */
    peerClientScripts: string[];
    /** OT3-153: with scriptClasses off, client-class script ids (a trailing * matches a prefix)
     *  whose NPC locals a client files on its character whenever it stands in the object's cell,
     *  not only inside a conversation. Default the inn publicans' rent scripts. With scriptClasses
     *  on every client-class script is watched this way and the list is not used. */
    ownLocalScripts: string[];
    /** OT3-777: the world-only day counters (script-classes.json why `day-counter`: WaitOneDay,
     *  NarisaAdus, BolsIndalen, BrynjolfrScript) run on each character's client against that
     *  character's calendar, their locals filed on the character, so a personal rest advances
     *  "come back tomorrow" (default ON since OT3-1063: off = the peer runs them on the shared clock). */
    personalDayCounters: boolean;
    /** OT3-319: a sim-peer journal entry with no causer and no recent death behind it
     *  (default drop: counted; holders = every online holder of the quest, the old fallback). */
    peerJournalFallback: 'drop' | 'holders';
    /** OT3-319: NPC locals follow the character whose action set them (default on). */
    memberVarIsolation: boolean;
    /** OT3-340: with scriptClasses off, a sim-peer write of a client-class script's local
     *  ('observe', default: counted, handled as before; 'drop': never filed or relayed). */
    peerClientLocals: 'observe' | 'drop';
    /** OT3-278: a talker's raise of an NPC's Fight/Alarm (a taunt) stays off the shared NPC
     *  (default private; shared = the pre-OT3-278 relay). */
    talkerAiRaise: 'private' | 'shared';
    /** OT3-278: how long one talker parks an NPC for everyone, not renewable (0 = no cap). */
    dialogueParkSeconds: number;
    /** OT3-319: a human who hit an actor, or whom it targeted, this long before its death shares
     *  the kill for killEffectCheck (default 30). */
    killAssistSeconds: number;
    /** OT3-278: a quest script's ModRegion/ChangeWeather is the character's own sky
     *  ('character', default) or the shared world's ('shared', the OT3-83 rule). */
    weatherOverrides: 'character' | 'shared';
    /** OT3-278: an unattributed sim-peer enable/disable/lock on a phase-relevant ref ('drop',
     *  default, unless a world-class script made it; 'hold' = the OT3-265 hold, then the world). */
    peerUnattributedPhase: 'drop' | 'hold';
    /** OT3-676: the server writes the enables a journal stage's own result script makes as the
     *  character's facts (phase/stageenable.ts), instead of waiting for the client's report
     *  (default on). OT3-723: and mirrors the character's view of the refs a script Enables into
     *  their client's engine (phase/viewmirror.ts). */
    stageEnables: boolean;
    /** OT3-278: a human's script actor spawn (PlaceAtPC on sleep) is private to its character's
     *  world (default on); off = the shared, deduplicated spawn of OT3-109. */
    privateScriptSpawns: boolean;
    /** OT3-278: a character credited with a quest actor's death gets its quest items once
     *  (at once for a private fight's corpse; after questCorpseLootSeconds for a shared one). */
    questCorpseLoot: boolean;
    questCorpseLootSeconds: number;
  };
  // Phase 3 public sandbox economy. Enabled on the public realm only: it resets by
  // construction, so unique NPCs respawn — and a respawning unique that drops loot is an
  // infinite artifact faucet. Private/party campaigns keep vanilla rules.
  economy: {
    noDrop: boolean;
    /** Refuse a drop of something the sender does not hold, instead of only counting it.
     *  Needs clients that report acquisitions per event (PlayerItemAcquired). */
    refuseUnownedDrops: boolean;
    /** OT3-278: how long a human's first open in a held cell waits for the holder's seed. */
    containerSeedWaitMs: number;
    /** OT3-278: on no answer, the first opener's own roll seeds the row (else it stays unseeded). */
    containerSeedFallback: boolean;
    /** OT3-381: true = a lock one player picked or keyed open stays open for everyone (the old rule); false (default) = per character. */
    handUnlocksShared: boolean;
    /** Finding 791: the 65 quest items the game only hands out (letters, writs, Trueflame's pieces) are bound as other quest items are. */
    bindHandedOut: boolean;
    /** OT3-278 economy fix: a merchant purse delta must come from that merchant's talker, by an
     *  amount a barter could make, rate-limited. enforce = refuse the rest; observe = count+log. */
    merchantGoldCheck: 'enforce' | 'observe' | 'off';
    /** `character`: every character sees its own purse of each merchant (shared stock), refilled
     *  on that character's clock; `shared`: one purse for the world (the pre-fix rule). */
    merchantPurse: 'character' | 'shared';
    /** OT3-640: game hours (world clock) after which a merchant's sold FIXED stock (first-seen,
     *  not a restocking entry) returns, per item; quest and bound items never do. 0 = never. */
    fixedStockRestockHours: number;
    /** Finding 1960: a purchase leaves a trader's restocking goods on the shelf, as in the original. false: gone for everybody for 24 game hours. */
    restockingStays: boolean;
    /** Refuse a put into a shared row (merchant stock) of an item the sender does not hold. */
    refuseUnownedPuts: boolean;
    /** A contained (quarantined) account may not trade (as for drops and puts). Probation no
     *  longer contains (OT3-1102). */
    containTrade: boolean;
    /** OT3-1102: a new account's merchant sales are logged (observe only) for its first this many
     *  hours of account age. 0 = no watch. */
    newAccountSalesHours: number;
    /** OT3-1102: a new account whose sales in that window pass this much gold is noted as an
     *  anomaly (moderation ledger, metric, warn line); nothing is refused. 0 = never noted. */
    newAccountSalesNoteGold: number;
    /** OT3-513 (core/departures.ts): a declared gain of an item that left the pack by a trade
     *  give, drop or put. observe (default) = lands and is counted; enforce = refused and flagged
     *  (a maintainer decision, DECISIONS OT3-421); off = not recorded. */
    redeclareCheck: 'enforce' | 'observe' | 'off';
  };
  // OT3-278: how soon a character's one-shot progress (journal, globals, facts, kills, skills,
  // inventory) reaches disk. 0 = the 45 s sweep, as before.
  persist: { progressFlushMs: number; viewIdleDays: number;
    /** OT3-1063 finding 063: characters stored with an ability's points off (core/abilityrepair.ts). 'apply' is a data operation. */
    abilityRepair: 'off' | 'report' | 'apply';
    /** Finding 942: at login, repair a character a defect fixed since left stuck, where the record proves it (core/stuckrepair.ts). */
    stuckRepair: 'off' | 'report' | 'apply';
    /** Finding 2547: two stories that can only go on from a step back (core/journalback.ts). 'apply' changes stored journals. */
    stuckJournal?: 'off' | 'report' | 'apply';
    /** Finding 2595 (core/unreaddeaths.ts): quest kills struck off unread before the mend. 'apply' opens them again. */
    unreadDeaths?: 'off' | 'report' | 'apply';
    /** Finding 2266 (core/lostwalks.ts): somebody a quest sent off on a dead line stands still for good. 'apply' changes stored characters. */
    lostWalks?: 'off' | 'report' | 'apply' };
  /** OT3-641 (core/respawnpace.ts): how soon a shared death of an ordinary content actor is
   *  forgotten in a cell many characters use. All game hours on the world clock. */
  respawn: { busyHours: number; busyVisitors: number; windowHours: number; killerHoldHours: number };
  // Phase 3.5 storage locker, on this server's disk (CL9: v2 has no S3 backend; endpoint,
  // region, bucket and the keys are still parsed for the frozen dashboard, and ignored).
  // maxBytesPerAccount caps one player's library.
  // acceptByNameAndSize: ignored since CL2 (v2 accepts only the three ESMs, by exact hash);
  // still parsed because the frozen dashboard writes it.
  // publicBase: the origin the browser reaches this server on, used to build blob URLs.
  // Empty = localhost, which works
  // for a single-machine dev run and nothing else.
  // maxSaveBytesPerAccount caps server-side savegames, which are a separate budget from the
  // game-data library — a full library must not make the player unable to save.
  locker: {
    /** Whether players may store anything on this server at all. See the parse for why this
     *  is a real switch rather than "did you configure storage". */
    enabled: boolean;
    endpoint: string; region: string; bucket: string; maxBytesPerAccount: number;
    acceptByNameAndSize: boolean; publicBase: string; hosts: string[]; maxSaveBytesPerAccount: number;
    accessKeyId: string; secretAccessKey: string;
    /** deliveryModel "esm": extra accepted ESM hashes, "<Name>.esm:<sha256>" or "<Name>.esm:md5:<md5>[:<size>]". */
    esmHashes: string[];
    /** OT3-643: accept every master catalogued in core/editions.ts (English, French, German GOTY)
     *  as ownership proof. The world still runs the server's own data. */
    acceptKnownEditions: boolean;
  };
  /** OT3-278: present but not looking (core/busy.ts PresenceConfig, in ms). */
  /** OT3-450: [social] -- player-facing social features that are product decisions. */
  social?: {
    /** Who may inspect a character (name, level, race, class, worn gear). */
    inspect: 'off' | 'party' | 'friends' | 'all';
    /** Summon a party member to you (core/social.ts summonRequest). */
    summonFriend: boolean;
    summonFare: number;
    summonCooldownSec: number;
    summonDenyCells: string[];
  };
  /** OT3-650: [mail] -- letters between characters, with items and gold held in escrow
   *  (core/mail.ts). Times in ms here, days/hours in the file. */
  mail?: {
    enabled: boolean;
    mailboxCap: number;
    expiryMs: number;
    sendsPerHour: number;
    maxBodyChars: number;
  };
  presence?: {
    renewMs: number; afkMs: number; recentCombatMs: number; hiddenAwayMs: number;
    arrivalGraceMs: number; arrivalCapMs: number; pvpShield: boolean; hiddenMoveCounts: boolean;
    /** OT3-580: [presence] maxBusyMin, a hard ceiling on one unbroken busy claim (0 = off). */
    maxBusyMs?: number;
    /** OT3-504: who sees a player's level on their nameplate (core/titles.ts). Default "party". */
    plateLevel?: 'party' | 'friends' | 'all';
    /** OT3-504: a friend's plate carries a friend cue, for that friend only. Default on. */
    friendCue?: boolean;
  };
  rules: {
    /** Economy fix 8: a bounty drop outside an arrest must come out of a conversation with a
     *  KNOWN guard (one that arrested someone, or listed in content-table `guards`). enforce
     *  refuses the rest; observe (default) counts and logs them. */
    fineGuardCheck: 'enforce' | 'observe';
    /** OT3-510: a theft the thief's own client reported (a bounty raise tagged 'theft') makes the
     *  peer's witness shout "Thief!" for everyone near (core/quests.ts thiefShout). Default on. */
    thiefShout?: boolean;
    respawnCellKey: string;
    respawnX: number;
    respawnY: number;
    respawnZ: number;
    deathPenalty: 'none';
    pvp: boolean;
    // An accepted duel is consent whatever `pvp` says (pvp governs open/flagged PvP only).
    duels: boolean;
    // Phase 3 PvP zoning. 'all' = anywhere pvp allows (M5 behaviour), 'wilderness' =
    // exteriors only, minus safeCells and never in interiors (shops, homes, guildhalls),
    // 'none' = nowhere. Party members are exempt everywhere: a group that cannot fight
    // its way through a dungeon without friendly fire is not a group.
    pvpZone: 'all' | 'wilderness' | 'none';
    safeCells: string[];
    // Phase 2.5 chat scope for plain 'say'. Default 'world'; a crowded public deployment
    // sets 'proximity'. '!' prefixes global and '@' party regardless of this.
    sayScope: 'world' | 'proximity';
    // Phase 2.5: who may rest/wait, since it advances the shared clock for everyone.
    // 'anyone' (M7 behaviour), 'owner' (only the world's owner), 'off' (time flows
    // continuously). CL15: the legacy 'party' spelling is gone and refuses boot.
    timeSkip: 'anyone' | 'owner' | 'off';
    /** OT3-278: how much of a personal rest offset the resting client's clock (its sky) shows:
     *  'shared' (default) whole days only, so everyone sees one sun; 'personal' all of it. */
    restSky: 'shared' | 'personal';
    /** OT3-1096: what a personal rest moves on the resting client. 'character' (default): the
     *  character's own clock, all of the rest (GameHour, Day, Month, Year, DaysPassed as scripts and
     *  dialogue read them), while the drawn sky keeps restSky's part; 'sky': the clock is the sky
     *  (the OT3-278 behaviour: under restSky = shared only whole days reach the clock). */
    restClock?: 'character' | 'sky';
    /** OT3-1063 finding 748: the days the world's calendar moves on while a character is logged out
     *  (about 30 for one real one). 'world' (default): they pass for that character too; 'own': they do
     *  not, so a contract, a room or a disease does not run down overnight. */
    offlineDays?: 'own' | 'world';
    /** Finding 2501: a werewolf who dies and comes back in town wakes in the morning, a man again. */
    wolfDeathEndsNight: boolean;
    /** OT3-1063 findings 2695, 2696: whoever dies without whom a quest is over for good stands again after two game hours (phase/comeback.ts). false: they stay dead. */
    secondTry: boolean;
    /** OT3-1063 finding 2747: whoever was credited one of sixteen main-quest steps before 4 December without the thing its line hands over gets it at a login, once. */
    oldStepThings: boolean;
    // affected because the rule keys on co-present members beyond the first.
    difficulty: number;
    // OT3-289: the attacker's client plays an NPC hit's sound/blood/flinch at swing time
    // (puppet.lua predictHit); health and death still come from the peer. Default off (OT3-1093).
    hitPrediction?: boolean;
    /** Finding 1796: an enemy led far from where its fight began goes home a minute after it (strayhome.lua). */
    strayMonstersGoHome?: boolean;
    /** Finding 2533 (worldstate.ts besideField): a player's body also has the keys its own world has in the outdoor cells beside its own. */
    fightsOverBorders?: boolean;
    /** Finding 2363 (core/homethings.ts): what is laid down in a stronghold or the factor's estate is seen only in the world it was laid down in. */
    homeThingsApart?: boolean;
    /** Finding 1919 (core/lines.ts): the slowest line, ms there and back, whose blows also land where the enemy stood when the player saw it. 0 = off. */
    forgivenLineMs?: number;
    /** Finding 1906 (core/arrivalshield.ts): nothing hurts a character behind the loading screen of a login or a door, until
     *  the picture is there or the player acts; a minute, a door 20 s at most. Default off: the maintainer decides. */
    arrivalShield?: boolean;
    // OT3-278: do players' bodies block each other on a viewer's screen? 'off' (default) = a
    // stranger's body is intangible to you while world PvP is off (party members stay solid);
    // 'on' = every body collides, as before.
    playerCollision?: 'on' | 'off';
    // Party quest credit (core/quests.ts creditParty): 'adjacent' = only a member at the stage
    // just before, or where the writer stood (471), is moved up; 'any' = every member behind (pre-fix).
    partyCredit?: 'adjacent' | 'any';
    // Finding 1802 (phase/partyphase.ts): whose world a room shows a party when the leader has already killed the one a
    // friend's quest still wants dead: 'leader' = the leader's, a corpse; 'needed' = that friend's, while they are there.
    // 'story' (finding 2270) = also while that friend still has to speak with somebody here who is dead or gone in the leader's world.
    partyTarget?: 'leader' | 'needed' | 'story';
    // Finding 2097 (core/content-table.ts storyGoesOnWith): two friends have the same order to kill, one strikes. 'shared' = dead for both;
    // 'needed' = the friend who struck no blow keeps the person while another quest they have begun still needs them to speak.
    partyKill?: 'shared' | 'needed';
    // Finding 1797 (core/helperrewards.ts): the 40 gold for helping with a quest step: 'friend' = for every friend who reaches it; 'step' = once.
    helperGold?: 'friend' | 'step';
    // Finding 1604 (core/quests.ts HELD_BY): BM_Draugr 100 and BM_CursedCaptain 40 are not credited to a friend before the quest each of them shuts is done.
    partyHoldSteps?: boolean;
    // Finding 2332 (storyGoesOnWith too): two friends are on a quest that somebody must survive, one kills them: 'shared' = it has failed for both; 'killer' = for the killer alone.
    partyFailure?: 'shared' | 'killer';
    // Finding 684 (phase/partyphase.ts): friends who are together, but not with the leader: 'own' = each in their own story; 'together' = they share one.
    partyAway?: 'own' | 'together';
    // OT3-294: downed, not dead (core/downed.ts). false = OT3-174 exactly as before.
    downed?: boolean;
    downedWhenAlone?: boolean;
    reviveBy?: 'anyone' | 'party';
    reviveHoldSec?: number;
    reviveRange?: number;
    bleedOutSec?: number[];
    downsWindowMin?: number;
    reviveHpFraction?: number;
    reviveProtectSec?: number;
    /** Half-angle (degrees) of the cone a reviver must face the body within at ReviveStart; 0 = off. */
    reviveFacingDeg?: number;
    // OT3-647: the player's own /stuck (core/stuck.ts). false = staff only, as before.
    stuck?: boolean;
    stuckChannelSec?: number;
    stuckCooldownMin?: number;
    /** OT3-1076: seconds a dead player lies before the respawn (core/deathwait.ts); 0 = at once. */
    respawnDelaySeconds?: number;
    /** Finding 2430: how long nobody attacks a respawned player on their own account. */
    respawnGraceSeconds?: number;
    /** Finding 2430: an enemy that was fighting a player when they died begins no fight with them any more (OPENMW_MP_DEATH_ENDS_AGGRO). */
    deathEndsAggro?: boolean;
    /** Finding 2804 (core/comeback.ts): the dead come back behind the town door, not outside it, when the outside would kill them again:
     *  a vampire by day, a bounty of 5000 or more, a death close to that door. */
    respawnInside?: boolean;
  };
  engine: {
    enforce: 'warn' | 'refuse' | 'off';
    /** 12-hex engine build the operator serves. Empty = adopt the first client's. */
    pin: string;
    /** OT3-210: [Models] mesh cleanup for the peer AND every browser (mwdata-mods.json). */
    meshCleanup: boolean;
    /** OT3-1131: [Models] mesh fix collision (our MOP rebuild's flora collision) for the peer AND
     *  every browser (mwdata-mods.json). It changes what collides, so one value per world. */
    meshCollisionFixes: boolean;
    /** OT3-302: refuse a client whose hello says testHooks, unless this is a harness world
     *  ([login] allowHarnessAuth or [limits] harness). Default true. */
    refuseTestBuilds: boolean;
  };
  /** OT3-258 (WG16): the WebGPU rollout, told to every browser in GET /worlds (`renderer`) and
   *  read by play/index.html before it picks a renderer. WebGL2 stays the default for everyone
   *  unless `webgpu` is "default" AND the browser's family is listed. Read at boot; the live kill
   *  switch is a `webgpu-off` file in the shared dir (gateway/directory.ts rendererPolicy). */
  renderer: {
    /** "off": every boot WebGL2 (a saved WebGPU choice too; ?renderer=webgpu still works, for
     *  support and the harness). "opt-in" (default): ?renderer=webgpu and the player's setting.
     *  "default": also the families in webgpuFor default to WebGPU. */
    webgpu: 'off' | 'opt-in' | 'default';
    /** Browser families that default to WebGPU when webgpu = "default" (RENDERER_FAMILIES). */
    webgpuFor: string[];
  };
  /** OT3-1743: the live per-effect kill list. `off` names look effects (FX_EFFECTS) every browser
   *  boots without, exactly as with that effect's ?x=0 (a player's explicit ?x= still wins).
   *  Published on GET /worlds as `fx: { off }`; read at boot, so an edit takes a restart of the
   *  server (opentes3-mp), never a rebake. Default empty. `on` (OT3-1127) names what no browser does
   *  unasked (FX_ASKED); left out when empty, and `off` wins. */
  fx: { off: string[]; on?: string[] };
  /** OT3-1077: the sim peer's MMO-style threat table (core/aggro.ts), passed as OPENMW_MP_AGGRO. */
  aggro: AggroSettings;
  // M7 world state.
  time: { scale: number };

  cellReset: {
    cells: string[];
    intervalSec: number;
  };
  // OT3-199: daily guild contracts (bounty-board plugin). Off by default: it pays gold.
  bounties: { enabled: boolean; requireMembership: boolean; goldPerContract: number };
  // OT3-201: calendar festivals (festivals plugin). dates: "id=month/day" overrides, month 1-based.
  festivals: { enabled: boolean; giftGold: number; dates: string[] };
  // OT3-198: a party member in the owner's stronghold sees the owner's copy and takes nothing.
  strongholds: { guestView: boolean };
  // OT3-200: open-world events (world-events plugin).
  worldEvents: {
    enabled: boolean; intervalMin: number; durationMin: number; minPlayers: number;
    threshold: number; rewardGold: number; spawnCount: number; kinds: string[]; spawns: string[];
  };
  // M8 ops.
  // dashboardToken: bearer for the web admin dashboard (/admin). Empty = the whole
  // dashboard is off, which is the right default for a self-hoster who only wants the
  // in-game panel.
  // allowFrom: client addresses / IPv4 CIDRs that may reach /admin (gateway and single-world server, H6). Empty = all.
  admin: { owners: string[]; allowConsole: boolean; dashboardToken: string; allowFrom: string[]; /** OT3-323: a staff /handle change locks the handle this long. */ handleLockDays: number;
    /** OT3-638: a dashboard account with no TOTP enrolled does not sign in (net/admin/auth.ts). */ requireTotp: boolean };
  /** What the setup wizard recorded. Bookkeeping, not tuning &mdash; see config.default.toml. */
  setup: {
    completed: boolean; contentProfile: string; hosting: string;
    deploymentMode: string; deliveryModel: string; storage: string; loginMethods: string[];
    httpPort: number;
    domain: string; registration: string;
    /** OT3-293: offer single player ("Morrowind") beside "Morrowind Online" on the front page.
     *  Default true; false only hides the card (the game page itself is unchanged). */
    singlePlayer: boolean;
  };
  /** DEV/TEST ONLY, and OFF unless deliberately switched on. Fake players that accept friend
   *  requests and party invites, for exercising the social flows without a second human. They
   *  occupy real roster slots and real friend/party rows, so a public server running them is
   *  handing strangers accounts nobody controls — hence `count: 0` by default and a loud warn
   *  at boot when it is not. Also settable as OMW_DEV_BOTS for a throwaway run. */
  dev: {
    bots: number;
    /** The handles the bots wear. Real-looking names, because "Bot1" standing in town reads
     *  as scaffolding on camera and in a screenshot. Consumed in order; if there are more
     *  bots than names the rest fall back to `<botPrefix><n>`. Each must be a valid public
     *  handle (letters and digits, 3-20) or it is skipped with a warning. */
    botNames: string[];
    botPrefix: string;
    /** Appearance the bots wear. Empty = social-only: they hold accounts, characters and a
     *  position, but broadcast no appearance so no puppet is spawned for them. These are
     *  CONTENT record ids, so there is no safe universal default — a wrong one produces a
     *  broken puppet, which is worse than none. Set them to ids that exist in the data this
     *  server actually loads. */
    /** Per-bot "race|head|hair|class" entries; overrides botRace/botHead/botHair/botClass. */
    botLooks: string[];
    botRace: string; botHead: string; botHair: string; botClass: string;
  };
  moderation: { chatLog: boolean; retentionDays: number; contextLines: number; appealContact?: string };
  limits: {
    msgsPerSec: number;
    /** OT3-278: the message bucket's burst (default 5 s of msgsPerSec); a kick needs a 3 s sustained overrun. */
    msgsBurst: number;
    moveMsgsPerSec: number;
    actorMoveMsgsPerSec: number;
    bytesPerSec: number;
    bytesBurst: number;
    maxBufferedBytes: number;
    maxBufferedBytesHard: number;
    maxConnsPerIp: number;
    /** OT3-278: further reverse-proxy hops (CIDRs) whose X-Forwarded-For entries clientIp()
     *  walks through. Empty: only the directly connected private peer is trusted (net/http.ts). */
    trustedProxies: string[];
    /** OT3-278: a CDN's client-address header (e.g. "cf-connecting-ip"), honoured only when the
     *  X-Forwarded-For walk ends on an address in cdnRanges. Empty: never read. */
    cdnClientIpHeader: string;
    cdnRanges: string[];
    /** Non-adjacent exterior cell changes allowed per minute (Recall, Intervention, travel).
     *  0 disables the check. See connection.ts handleCellChange. */
    farTravelPerMin: number;
    /** OT3-278: load-type cell changes per 10 s per session (0 = off); refusals in 60 s before a kick (0 = never). */
    cellLoadsPer10s: number;
    cellLoadKickAfter: number;
    /** HARNESS ONLY (testhost.ts sets it; never a dashboard field): relaxes the anti-cheat
     *  refusals the browser scenarios drive on purpose -- a human CombatHit under a holder, a
     *  same-cell snap over 1024 u, a +100 skill or a level step of 4. Caps stay. */
    harness: boolean;
    /** OT3-525: WRITE COALESCING. Everything sent to one client in one event-loop iteration leaves
     *  in one socket write (cork, uncork in the check phase) instead of one system call per frame.
     *  WebSocket messages and their bytes are unchanged. Absent = on; false turns it off. */
    coalesceWrites?: boolean;
    /** Finding 1950: messages of 512 bytes and more to a player, and all that a Chromium browser sends, are (un)compressed ten at a time for
     *  the whole server; in a crowd everybody's answers wait behind them. false = never offered to a client that connects, all goes as it is. Absent = on. Read at the start. */
    compressMessages?: boolean;
    /** Finding 1037: with 150 or more online, what a player hears about others waits up to this many ms for more of it
     *  (net/connection.ts MAY_WAIT); nothing waits in a fight. 0 = off; at most 50. */
    crowdWriteMs?: number;
    /** Finding 1933: at most this many Mbit/s for all /mwdata downloads together, shared fairly between the people who download
     *  (net/sharedline.ts). 0 = no ceiling. Live: a file `mwdata-mbit` in the shared dir counts instead while it exists. */
    mwdataMbit?: number;
    maxMsgBytes: number;
    helloTimeoutMs: number;
    loginPerMinPerIp: number;
    // H2: a new account's first N hours: no drops or container puts in the shared world, slower chat. 0 = off.
    probationHours: number;
    // OT3-278: core/itemsource.ts. observe = count/log/tally where each inventory increase came
    // from (never refuses); off = do nothing.
    itemSourceCheck: 'observe' | 'off';
    // OT3-322: core/curecheck.ts. observe = a client cure with no server-seen cause is counted,
    // logged and applied; enforce = refused. The combat-window and budget rules apply in both.
    cureCheck: 'observe' | 'enforce';
    // OT3-9 / OT3-654: core/playerstate.ts clampToChargenCeiling. The stats a new character ends
    // creation with, against the most its race, class and sign can give. observe = an excess is
    // counted and logged (state.implausible_gain chargen_over) and stored as declared; enforce =
    // clamped to the ceiling.
    chargenCeilingCheck: 'observe' | 'enforce';
    // OT3-386: core/pickpocket.ts. A pickpocket take is rolled by the cell's holder (the peer owns
    // the NPC). observe = the verdict is counted and logged, the take goes through; enforce = a take
    // the peer's roll detects is refused ('detected'); off = the peer is not asked.
    pickpocketCheck: 'off' | 'observe' | 'enforce';
    // OT3-278: core/quests.ts faction(). observe = an implausible FactionUpdate (unknown faction,
    // rank past the faction's ranks, a rise of more than one step, a join/raise/reinstatement with
    // no dialogue or journal write in the last 20 s) is counted, logged and stored, but never shown
    // as a title; enforce = refused (a multi-step rise is clamped to one step).
    factionCheck: 'observe' | 'enforce';
    // core/castcheck.ts: observe = count/log casts with no magicka spent and implausible cast
    // rates (never refuses); off = do nothing.
    castCheck: 'observe' | 'off';
    // OT3-384 core/progresscheck.ts: a level-up with fewer than 10 skill increases behind it, an
    // attribute rise with no level-up, a levelProgress jump are counted and logged (never refused).
    progressCheck: 'observe' | 'off';
    // OT3-383: a retail spell added to a book with no server-seen way of learning it is counted.
    spellCheck: 'observe' | 'off';
    /** OT3-278 (wire F2): ActorAI position claims need a server-seen cause. */
    positionClaimCheck: 'enforce' | 'observe' | 'off';
    /** OT3-278 (wire F3): reach against content ref positions. */
    reachCheck: 'observe' | 'enforce' | 'off';
    /** OT3-278 (false-positives F1): an unexplained same-cell jump over 1024 u: enforce = snap back + cell_jump anomaly; observe = count only. */
    sameCellJump: 'observe' | 'enforce';
    /** OT3-388: a load-type cell change to a cell the origin has no door to (door-links.json), with no cast/conversation/respawn behind it. observe = counted only. */
    doorLinkCheck: 'observe' | 'off';
    /** OT3-582: a region holder's WorldWeather naming a weather its region never rolls (weather-regions.json chances), not the region's stored or shared-ModRegion weather. enforce = refused; observe = counted only. */
    regionWeatherCheck: 'enforce' | 'observe' | 'off';
    // OT3-23: one global chat line per account per N seconds. 0 = off.
    globalChatCooldownSec: number;
    // OT3-185: masked on public channels (say, world, global, novice). Whole words, any case.
    chatFilterWords: string[];
    chatFilterLinks: boolean;
    maxHitDamage: number;
    // M9 interest management + LOD. Tunable, not constants: a crowded public world and a
    // 4-player co-op session want very different answers and neither should need a rebuild.
    interestRadius: number; // 0 disables culling (LOD still applies)
    interestHysteresis: number;
    interestMinPeers: number;
    lodNearRadius: number;
    lodMidRadius: number;
    lodNearHz: number;
    lodMidHz: number;
    lodFarHz: number;
    /** OT3-3660: the party is sent at lodMidHz past lodMidRadius too, and walked there by the page. */
    lodPartyMid?: boolean;
    // Relayed to clients in SessionWelcome: how hard the client degrades distant AVATARS.
    // "full" is the pre-G2 behaviour and exists as the measurement control.
    renderLod: 'full' | 'tiered';
    // Hard ceiling on fully-simulated avatars per client. 0 = no cap (radius alone).
    lodNearMaxAvatars: number;
    /** OT3-1063 finding 1912: ...and up to this many while the page holds its frame rate. 0 = never more. */
    lodNearRoomAvatars?: number;
    /** OT3-197: most other players one client is sent (party members always included). 0 = no cap. */
    maxVisiblePlayers?: number;
    /** OT3-278: character record size (JSON bytes) past which a join logs player.doc_large and notes a doc_size anomaly. 0 = off. */
    playerDocSoftBytes?: number;
    /** OT3-280: near watchers above which a pose waits for the 66 ms batch. 0 = always relay now. */
    relayCrowdThreshold?: number;
    /** OT3-280: no ActorMoveBatch to a recipient beyond this from the streamed cell's centre. 0 = off. */
    actorCullRadius?: number;
    // THE WOW MODEL (2026-10-22): each player's own client owns its position, the server
    // validates every move and relays it, and the sim peer places that player's avatar where
    // the client put it. false = the peer replays inputs and the client reconciles to it.
    clientAuthority: boolean;
    /** A party leader / synced anchor offline this long hands over (core/social.ts sweepAwayLeads). 0 = never. */
    partyLeadGraceSec: number;
    /** OT3-278 combat logging (core/combatlinger.ts): hurt by the peer within the window = the body lingers. 0 = off. */
    combatLogLingerSec: number;
    combatLogWindowSec: number;
    /** OT3-278 (core/peerquarantine.ts): disconnect + flag a session in flight at two peer crashes in the window.
     *  OT3-862: only fault exits count (SIGSEGV/SIGABRT/non-zero); an outside kill (SIGKILL/OOM, SIGTERM) strikes nobody. */
    peerCrashQuarantine: boolean;
    peerCrashWindowMin: number;
    /** OT3-391 (core/peerguard.ts): record ids sent to the sim peer checked against the content
     *  table. Malformed ids are never forwarded (unless off); unknown ones are counted in observe
     *  and left out in enforce. */
    peerRecordIdCheck: 'off' | 'observe' | 'enforce';
    /** OT3-391 (core/peerquarantine.ts): an event signature in flight at two peer crashes inside
     *  peerCrashWindowMin is poison for peerPoisonHours: observe = counted and logged, enforce =
     *  never forwarded to the peer again, off = no signatures. */
    peerPoisonCheck: 'off' | 'observe' | 'enforce';
    peerPoisonHours: number;
    /** OT3-278: disconnect a player (rank 0) with no input or activity for this long. 0 = off. */
    afkKickMin: number;
  };
  // Cell actor authority (see core/authority.ts). The sim peer is the only eligible holder,
  // so what remains is the RTT probe cadence and a liveness check on the peer itself.
  authority: {
    rttProbeSec: number;
    reviewSec: number;
    actorSilenceSec: number;
  };
  metrics: { enabled: boolean; token: string };
  // Optional outgoing mail + webhooks: dashboard password recovery, and operational alerts.
  // Empty smtpHost = the whole feature is off and recovery is not offered.
  notifications: {
    smtpHost: string; smtpPort: number; smtpUser: string; smtpPass: string;
    from: string; to: string; webhookUrl: string; events: string[];
  };
  // Players sign in with Google or Discord. Password login is only ever honoured for the sim
  // peer, the harness and loopback (CL13), whatever these flags say.
  auth: AuthConfig;
  plugins: string[];
}

export interface AuthProviderConfig {
  enabled: boolean;
  clientId: string;
  clientSecret: string; // BFF: the exchange happens server-side, so this never ships to a browser
  redirectUri: string; // must match the one registered with the provider, byte for byte
  issuer: string; // "" = the provider's well-known issuer; required for `custom`
  scope: string; // "" = the provider default (never includes an email scope)
}

export interface AuthConfig {
  // When true, SessionRegister and password SessionLoginRequest are refused outright and
  // only the SSO ticket path is accepted. When false, password login still only reaches the
  // sim peer, the harness and loopback (auth/routes.ts).
  requireSso: boolean;
  allowPasswordLogin: boolean;
  returnUrl: string; // the game page the callback sends the browser back to
  discord: AuthProviderConfig;
  google: AuthProviderConfig;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

type Tree = { [key: string]: unknown };

function isTree(v: unknown): v is Tree {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Where the web dashboard writes. Never config.toml — that file belongs to the operator. */
export const DASHBOARD_FILE = 'config.dashboard.toml';
/** How many previous versions to keep for the boot-time fallback ladder. */
export const DASHBOARD_SNAPSHOTS = 5;

/** The scripts whose values are the character's own outside a conversation while the class table is off: the
 *  innkeepers who count the days of a rent. The Winged Guar's is the one not called pub_* (finding 815). */
export const DEFAULT_OWN_LOCAL_SCRIPTS: readonly string[] = ['pub_*', 'hessionscript'];

/** The shipped [sharing] peerClientScripts. OT3-901: dagothdoordetector + endgame (the Heart
 *  chamber's ending); OT3-900: ashvampire (the server weakens Dagoth Ur from each fighter's own
 *  facts); OT3-1063 finding 037: dreamerworkerscript (Akulakhan's Chamber's workers die on the
 *  destroyer's HeartDestroyed or the world's Dagoth Ur tally). A config that sets the key keeps only
 *  its own list (configcheck.ts warns). */
export const DEFAULT_PEER_CLIENT_SCRIPTS: readonly string[] = ['strong*', 'dagothdoordetector', 'endgame', 'ashvampire', 'dreamerworkerscript'];

/** OT3-906: the longest revive protection window [rules].reviveProtectSec may set. The sim peer
 *  (avatars.lua / avatar.lua PROTECT_MAX_S) caps a revive's protectMs at this same value, only to
 *  refuse a malformed message: the window it keeps is the one the server sends. Raise both together. */
export const REVIVE_PROTECT_MAX_SEC = 60;

export function snapshotNames(): string[] {
  return Array.from({ length: DASHBOARD_SNAPSHOTS }, (_, i) => `${DASHBOARD_FILE}.${i + 1}`);
}

function deepMerge(base: Tree, over: Tree): Tree {
  const out: Tree = { ...base };
  for (const [k, v] of Object.entries(over)) {
    out[k] = isTree(v) && isTree(base[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
}

function fail(path: string, want: string): never {
  throw new Error(`config: ${path} must be ${want}`);
}

function reqStr(t: Tree, sec: string, key: string): string {
  const v = (t[sec] as Tree | undefined)?.[key];
  return typeof v === 'string' ? v : fail(`[${sec}].${key}`, 'a string');
}

function reqNum(t: Tree, sec: string, key: string): number {
  const v = (t[sec] as Tree | undefined)?.[key];
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fail(`[${sec}].${key}`, 'a non-negative number');
}

// Rates that become a divisor: zero would make the derived send interval infinite, i.e. a
// silently muted tier rather than a slow one.
function reqPosNum(t: Tree, sec: string, key: string): number {
  const v = (t[sec] as Tree | undefined)?.[key];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fail(`[${sec}].${key}`, 'a positive number');
}

// World coordinates may legitimately be negative, unlike limits/counts.
function reqSignedNum(t: Tree, sec: string, key: string): number {
  const v = (t[sec] as Tree | undefined)?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fail(`[${sec}].${key}`, 'a finite number');
}

function reqStrArray(t: Tree, sec: string, key: string): string[] {
  const v = (t[sec] as Tree | undefined)?.[key];
  if (!Array.isArray(v) || v.some((e) => typeof e !== 'string')) fail(`[${sec}].${key}`, 'an array of strings');
  return v as string[];
}

function optStrArray(t: Tree, sec: string, key: string, dflt: string[]): string[] {
  const v = (t[sec] as Tree | undefined)?.[key];
  if (v === undefined) return dflt;
  if (!Array.isArray(v) || v.some((e) => typeof e !== 'string')) fail(`[${sec}].${key}`, 'an array of strings');
  return v as string[];
}

function reqBool(t: Tree, sec: string, key: string): boolean {
  const v = (t[sec] as Tree | undefined)?.[key];
  return typeof v === 'boolean' ? v : fail(`[${sec}].${key}`, 'a boolean');
}

function optBool(t: Tree, sec: string, key: string, dflt: boolean): boolean {
  const v = (t[sec] as Tree | undefined)?.[key];
  return typeof v === 'boolean' ? v : dflt;
}

function optStr(t: Tree, sec: string, key: string, dflt: string): string {
  const v = (t[sec] as Tree | undefined)?.[key];
  return typeof v === 'string' ? v : dflt;
}

/** OT3-450: cells nobody is summoned into by default: the endgame (Dagoth Ur's citadel and the
 *  Heart chamber, which the main quest walks into on purpose) and prison interiors. */
const SUMMON_DENY_CELLS = ['Dagoth Ur', "Akulakhan's Chamber", 'Mournhold, Royal Palace: Jail', 'Vivec, Hlaalu Prison Cells', 'Vivec, Telvanni Prison Cells', 'Vivec, Redoran Prison Cells'];

/** OT3-450: [social]. */
function parseSocial(t: Tree): NonNullable<Config['social']> {
  return {
    inspect: optEnum(t, 'social', 'inspect', ['off', 'party', 'friends', 'all'] as const, 'party'),
    summonFriend: optBool(t, 'social', 'summonFriend', false),
    summonFare: optNonNeg(t, 'social', 'summonFare', 50),
    summonCooldownSec: optNonNeg(t, 'social', 'summonCooldownSec', 300),
    summonDenyCells: optStrArray(t, 'social', 'summonDenyCells', SUMMON_DENY_CELLS),
  };
}

/** OT3-650: [mail]. Off by default (a new economy path: the maintainer turns it on). */
function parseMail(t: Tree): NonNullable<Config['mail']> {
  return {
    enabled: optBool(t, 'mail', 'enabled', false),
    mailboxCap: optRange(t, 'mail', 'mailboxCap', 50, 1, 500),
    expiryMs: optRange(t, 'mail', 'expiryDays', 30, 1, 365) * 86_400_000,
    sendsPerHour: optRange(t, 'mail', 'sendsPerHour', 20, 1, 1000),
    maxBodyChars: optRange(t, 'mail', 'maxBodyChars', 1000, 1, 4000),
  };
}

/** OT3-278: [presence], seconds/minutes in the file, ms in Config. */
function parsePresence(t: Tree): NonNullable<Config['presence']> {
  const num = (key: string, dflt: number, lo: number, hi: number): number => {
    const v = optNum(t, 'presence', key, dflt);
    return Number.isFinite(v) && v >= lo && v <= hi ? v : fail(`[presence].${key}`, `a number from ${lo} to ${hi}`);
  };
  const graceSec = num('arrivalGraceSec', 3, 0, 20);
  return {
    renewMs: num('busyRenewSec', 45, 25, 600) * 1000,
    afkMs: num('afkMin', 10, 1, 240) * 60_000,
    recentCombatMs: num('recentCombatSec', 10, 0, 120) * 1000,
    hiddenAwayMs: num('hiddenAwaySec', 10, 0, 600) * 1000,
    arrivalGraceMs: graceSec * 1000,
    arrivalCapMs: Math.max(graceSec, num('arrivalCapSec', 20, 0, 120)) * 1000,
    pvpShield: optBool(t, 'presence', 'pvpShield', true),
    hiddenMoveCounts: optBool(t, 'presence', 'hiddenMoveCounts', false),
    maxBusyMs: num('maxBusyMin', 10, 0, 1440) * 60_000, // OT3-535 decision 4
    plateLevel: plateLevel(optStr(t, 'presence', 'plateLevel', 'party')),
    friendCue: optBool(t, 'presence', 'friendCue', true),
  };
}

function plateLevel(v: string): 'party' | 'friends' | 'all' {
  return v === 'party' || v === 'friends' || v === 'all' ? v : fail('[presence].plateLevel', '"party", "friends" or "all"');
}

/** OT3-294: the downed / hold-to-revive tunables in [rules]. */
function parseDowned(t: Tree) {
  const ranged = (key: string, dflt: number, lo: number, hi: number, loOpen = false): number => {
    const v = (t['rules'] as Tree | undefined)?.[key];
    if (v === undefined) return dflt;
    const ok = typeof v === 'number' && Number.isFinite(v) && (loOpen ? v > lo : v >= lo) && v <= hi;
    return ok ? v : fail(`[rules].${key}`, `a number ${loOpen ? '>' : '>='} ${lo} and <= ${hi}`);
  };
  const bleed = (t['rules'] as Tree | undefined)?.['bleedOutSec'];
  let bleedOutSec = [45, 30, 15];
  if (bleed !== undefined) {
    if (!Array.isArray(bleed) || bleed.length < 1 || bleed.length > 10
      || bleed.some((n) => typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > 600)) {
      fail('[rules].bleedOutSec', 'an array of 1-10 numbers of seconds, each > 0 and <= 600');
    }
    bleedOutSec = bleed as number[];
  }
  return {
    downed: optBool(t, 'rules', 'downed', false),
    downedWhenAlone: optBool(t, 'rules', 'downedWhenAlone', false),
    reviveBy: optEnum(t, 'rules', 'reviveBy', ENUM_OPTIONS['rules.reviveBy'], 'anyone'),
    reviveHoldSec: ranged('reviveHoldSec', 5, 0, 60, true),
    reviveRange: ranged('reviveRange', 150, 0, 2000, true),
    bleedOutSec,
    downsWindowMin: ranged('downsWindowMin', 5, 0, 1440),
    reviveHpFraction: ranged('reviveHpFraction', 0.25, 0, 1, true),
    reviveProtectSec: ranged('reviveProtectSec', 3, 0, REVIVE_PROTECT_MAX_SEC),
    reviveFacingDeg: ranged('reviveFacingDeg', 75, 0, 180),
  };
}

/** OT3-1076: [rules] respawnDelaySeconds, the wait between a death and its respawn. */
function parseRespawnDelay(t: Tree): number {
  const v = (t['rules'] as Tree | undefined)?.['respawnDelaySeconds'];
  if (v === undefined) return RESPAWN_DELAY_DEFAULT_SEC;
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= RESPAWN_DELAY_MAX_SEC
    ? v : fail('[rules].respawnDelaySeconds', `a number of seconds >= 0 and <= ${RESPAWN_DELAY_MAX_SEC}`);
}

/** Finding 2430: [rules] respawnGraceSeconds. 5 is what the simulator does unasked (avatars.lua RESPAWN_GRACE_S, OT3-788), and only a longer
 *  one ends at the player's own first blow; 60 is the most the simulator takes. */
export const RESPAWN_GRACE_DEFAULT_SEC = 5, RESPAWN_GRACE_MAX_SEC = 60;
function parseRespawnGrace(t: Tree): number {
  const v = (t['rules'] as Tree | undefined)?.['respawnGraceSeconds'];
  if (v === undefined) return RESPAWN_GRACE_DEFAULT_SEC;
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= RESPAWN_GRACE_MAX_SEC
    ? v : fail('[rules].respawnGraceSeconds', `a number of seconds >= 0 and <= ${RESPAWN_GRACE_MAX_SEC}`);
}

/** OT3-647: the player's /stuck in [rules]. */
function parseStuck(t: Tree) {
  const ranged = (key: string, dflt: number, hi: number): number => {
    const v = (t['rules'] as Tree | undefined)?.[key];
    if (v === undefined) return dflt;
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= hi ? v : fail(`[rules].${key}`, `a number >= 0 and <= ${hi}`);
  };
  return {
    stuck: optBool(t, 'rules', 'stuck', true),
    stuckChannelSec: ranged('stuckChannelSec', 10, 120),
    stuckCooldownMin: ranged('stuckCooldownMin', 15, 1440),
  };
}

/** OT3-275: [phases]. The engine interns phase keys into 256 bits per peer process; a region cap
 *  past that would let two phases share a bit, which is exactly what the budget prevents. */
function parsePhases(t: Tree): Config['phases'] {
  const int = (key: string, dflt: number, lo: number, hi: number): number => {
    const v = optNum(t, 'phases', key, dflt);
    return Number.isInteger(v) && v >= lo && v <= hi ? v : fail(`[phases].${key}`, `an integer from ${lo} to ${hi}`);
  };
  const maxActivePerRegion = int('maxActivePerRegion', 240, 1, ENGINE_PHASE_BITS);
  const maxActivePerCell = int('maxActivePerCell', Math.min(24, maxActivePerRegion), 1, maxActivePerRegion);
  const reservePerCell = int('reservePerCell', 12, 0, ENGINE_PHASE_BITS);
  const reservePerRegion = int('reservePerRegion', 80, 0, ENGINE_PHASE_BITS);
  const alertActivePerCell = int('alertActivePerCell', 12, 0, 1000);
  const releaseGraceSec = optNum(t, 'phases', 'releaseGraceSec', 30);
  if (!(releaseGraceSec >= 0)) fail('[phases].releaseGraceSec', 'a number >= 0');
  const soakVariantsPerCell = int('soakVariantsPerCell', 0, 0, 16);
  const maxGhostTargetsPerViewer = int('maxGhostTargetsPerViewer', 6, 0, 64);
  if (soakVariantsPerCell > 0 && (t['login'] as Tree | undefined)?.['allowHarnessAuth'] !== true) {
    fail('[phases].soakVariantsPerCell', '0 unless [login] allowHarnessAuth = true (synthetic facts are a soak-test affordance)');
  }
  const harnessAuth = (t['login'] as Tree | undefined)?.['allowHarnessAuth'] === true;
  const requireMatchingTables = optBool(t, 'phases', 'requireMatchingTables', !harnessAuth);
  const forkAssaultCrime = optBool(t, 'phases', 'forkAssaultCrime', true);
  const forkAllies = optBool(t, 'phases', 'forkAllies', true);
  const storyUnlicensedFork = optBool(t, 'phases', 'storyUnlicensedFork', true);
  return { maxActivePerCell, maxActivePerRegion, reservePerCell, reservePerRegion, alertActivePerCell, releaseGraceSec, maxGhostTargetsPerViewer, soakVariantsPerCell,
    requireMatchingTables, forkAssaultCrime, forkAllies, storyUnlicensedFork };
}

/**
 * OT3-139: the player cap. A region is one sim peer, and the peer is the ceiling, so the
 * capacity of a deployment is (players one region's peer holds, as MEASURED by the soak) x
 * (regions). With no measurement configured the old hard [server] maxPlayers is the fallback.
 */
export function effectiveMaxPlayers(measuredPerRegion: number, regionCount: number, fallback: number): number {
  if (!(measuredPerRegion > 0)) return fallback;
  return Math.floor(measuredPerRegion) * Math.max(1, Math.floor(regionCount));
}

function playerCap(t: Tree): number {
  const fallback = reqNum(t, 'server', 'maxPlayers');
  const measured = optNum(t, 'server', 'measuredCapacityPerRegion', 0);
  if (!Number.isFinite(measured) || measured < 0) fail('[server].measuredCapacityPerRegion', 'a number >= 0 (0 = not measured)');
  let regions = 1;
  try { regions = Math.max(1, parseRegionDefs((t['simPeer'] as Tree | undefined)?.['regions']).length); } catch { /* reported by [[simPeer.regions]] below */ }
  // OT3-501: with [simPeer.cluster] each slot is one peer, like a region.
  try { const c = parseClusterSettings((t['simPeer'] as Tree | undefined)?.['cluster']); if (c.enabled) regions = c.peers; } catch { /* reported below */ }
  return effectiveMaxPlayers(measured, regions, fallback);
}

// Absent = the default; present = must be a non-negative integer (a count) / non-negative number.
function optCount(t: Tree, sec: string, key: string, dflt: number): number {
  const v = (t[sec] as Tree | undefined)?.[key];
  if (v === undefined) return dflt;
  return Number.isInteger(v) && (v as number) >= 0 ? (v as number) : fail(`[${sec}].${key}`, 'a non-negative integer');
}
function optNonNeg(t: Tree, sec: string, key: string, dflt: number): number {
  const v = (t[sec] as Tree | undefined)?.[key];
  if (v === undefined) return dflt;
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fail(`[${sec}].${key}`, 'a non-negative number');
}

// Absent = the default; present = must be a number within [min, max] (a bounded tuning value).
function optRange(t: Tree, sec: string, key: string, dflt: number, min: number, max: number): number {
  const v = (t[sec] as Tree | undefined)?.[key];
  if (v === undefined) return dflt;
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fail(`[${sec}].${key}`, `a number from ${min} to ${max}`);
}

function optNum(t: Tree, sec: string, key: string, dflt: number): number {
  const v = (t[sec] as Tree | undefined)?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : dflt;
}

/** OT3-1077: [aggro]. A number outside the engine's clamp is refused at boot. */
function aggroConfig(t: Tree): AggroSettings {
  const out: AggroSettings = { ...AGGRO_DEFAULTS, hirelings: optStrArray(t, 'aggro', 'hirelings', []).map((id) => id.trim().toLowerCase()) };
  // They travel in one "key=value;hired=id,id" string.
  if (out.hirelings.length > 32 || out.hirelings.some((id) => !/^[^,;=]{1,64}$/.test(id))) fail('[aggro] hirelings', 'at most 32 record ids, without , ; or =');
  out.enabled = optBool(t, 'aggro', 'enabled', AGGRO_DEFAULTS.enabled);
  out.resetHeal = optBool(t, 'aggro', 'resetHeal', AGGRO_DEFAULTS.resetHeal);
  for (const [k, [lo, hi]] of Object.entries(AGGRO_BOUNDS) as [keyof typeof AGGRO_BOUNDS, readonly [number, number]][]) {
    const v = optNum(t, 'aggro', k, AGGRO_DEFAULTS[k]);
    out[k] = v >= lo && v <= hi ? v : fail(`[aggro] ${k}`, `a number from ${lo} to ${hi}`);
  }
  if (out.ranged < out.melee) fail('[aggro] ranged', `>= [aggro] melee (${out.melee}): a ranged challenger needs the larger lead`);
  return out;
}

/**
 * EVERY SETTING WITH A FIXED SET OF VALUES, in one place.
 *
 * These were validated here and then offered to the operator as a FREE TEXT BOX on the
 * settings page, so the only way to discover that "world" and "proximity" are the two legal
 * values for sayScope was to type something else and have the server refuse to boot. The
 * dashboard reads this map to render a dropdown, which means the choices an operator is shown
 * and the choices the parser accepts cannot drift apart — they are the same array.
 *
 * `as const` matters: it keeps the literal types, so reqEnum below still narrows its return
 * to the union each field is declared with.
 */
export const ENUM_OPTIONS = {
  'content.enforce': ['strict', 'hashes', 'sizes', 'names', 'off'],
  'rules.deathPenalty': ['none'],
  'rules.pvpZone': ['all', 'wilderness', 'none'],
  'rules.sayScope': ['world', 'proximity'],
  'rules.timeSkip': ['anyone', 'owner', 'off'],
  'rules.reviveBy': ['anyone', 'party'],
  'engine.enforce': ['warn', 'refuse', 'off'],
  'limits.renderLod': ['full', 'tiered'],
  'renderer.webgpu': ['off', 'opt-in', 'default'],
} as const;

/** OT3-258: the browser families play/index.html omwBrowserFamily tells apart (keep in step). */
export const RENDERER_FAMILIES = ['chrome-desktop', 'chrome-android', 'edge', 'firefox', 'safari', 'other'] as const;

/** OT3-1065: the graphics overhaul's looks, indoors too: play/index.html omwOutdoorLooks() (keep in step). */
export const OUTDOOR_FX = [
  'lampamb', 'lampshadow', 'roomshape', 'shadeshape', 'skycurve', 'dullrock', 'agediron', 'farflame', 'softdark', 'lavalight', 'cleanhair', 'peoplecap', 'moonlight', 'moonsoft', 'lownight', 'lowsky', 'suncap', 'snowsoft', 'lampcolour', 'flameglow', 'flamebreath', 'daycolour', 'contact', 'cloudshade', // lamps, moon and shadows
  'smaa', 'calmleaves', 'worldedge', // edges
  'roomcolour',
  'snoweye', // the eye over white ground
  'distland', 'seastate', 'shore', 'waterhue', 'bodysplash', 'wakefoam',
  'ghosts', // people at another stage of a quest
  'stars', 'starlite', 'grasstint', 'treeshade', 'wetshade', 'softrim', 'wind', 'grain', 'grainfar', 'relief', 'ownstage', 'todease', 'blizzard', 'calmflash', 'shelter', 'dryroof', 'mirror', 'snugshadow', 'ownshadow', 'farlamps', 'farpose', 'swapease', 'farbeasts', 'smallfar', 'farleave', 'sharpland', 'farhills', 'groundpass', 'plume', 'plumewind', 'ashnight', 'fulldust', 'steamfade', 'eventrail', 'ashstream', 'evenlight', 'grit', 'splash', 'rainlamps', 'farrain', 'windowlight', 'watercut', 'watercull', 'refrdist', 'smoothmap', 'ripplebody', 'whitewater', 'fallfoam', 'fallripple', 'fallspeed', 'rainlite', 'lowfog', 'stormfog', 'meshround', 'meshflat', 'weaponclose', 'stormsight', 'cityfog', 'animblend', 'legturn', 'bodyslope',
  'idlegestures', // the gestures of people who stand about
  'onename', // no name plate over the player the game's own label names
] as const;
/** Findings 827, 829, 830, 1420: not looks, but the WebGPU path's off switches: play/index.html omwGpuSwitches (keep in step). */
export const WEBGPU_FX = ['startbytes', 'exact', 'farfriends', 'killstep', 'dynres', 'wgappear', 'wgfadehold', 'wgkeep', 'wgshipped'] as const; // startbytes: finding 1930, exact: 2074, farfriends: OT3-3529 (other players past the actors' range), killstep: OT3-3641 (less memory after a run the browser killed), dynres: OT3-1127, either renderer
/** OT3-1743: the look effects [fx] off may name: play/index.html OMW_FX_EFFECTS (keep in step). */
export const FX_EFFECTS = ['ssao', 'godrays', 'volfog', 'hdr', 'adapt', 'filmic', 'caustics', 'foam', 'uwcolor', 'pbr', 'gennormals', 'bloom', 'vd24k', 'grass', ...WEBGPU_FX, ...OUTDOOR_FX] as const;

/** OT3-1127: what a browser does only when [fx] on names it (or its own address asks): play/index.html, body.fx.on. */
export const FX_ASKED = ['dynres', 'cardtier', 'calmflash', 'applecap', 'truemem'] as const; // cardtier: OT3-1134; calmflash: OT3-1263, a look that is off on every tier; applecap: OT3-1229; truemem: OT3-3641

/** OT3-1743: [fx]. Optional table: none = nothing off. */
function parseFx(t: Tree): Config['fx'] {
  const off = optStrArray(t, 'fx', 'off', []);
  for (const f of off) {
    if (!(FX_EFFECTS as readonly string[]).includes(f)) fail('[fx].off', `effects from ${FX_EFFECTS.join('|')} (got "${f}")`);
  }
  const on = optStrArray(t, 'fx', 'on', []);
  for (const f of on) {
    if (!(FX_ASKED as readonly string[]).includes(f)) fail('[fx].on', `effects from ${FX_ASKED.join('|')} (got "${f}"); the looks are on per tier`);
  }
  return { off: [...new Set(off)], ...(on.length ? { on: [...new Set(on)] } : {}) };
}

/** OT3-258: [renderer]. Optional table: a config without it keeps WebGL2 for everyone. */
function parseRenderer(t: Tree): Config['renderer'] {
  const webgpuFor = optStrArray(t, 'renderer', 'webgpuFor', []);
  for (const f of webgpuFor) {
    if (!(RENDERER_FAMILIES as readonly string[]).includes(f)) fail('[renderer].webgpuFor', `browser families from ${RENDERER_FAMILIES.join('|')} (got "${f}")`);
  }
  return { webgpu: optEnum(t, 'renderer', 'webgpu', ENUM_OPTIONS['renderer.webgpu'], 'opt-in'), webgpuFor };
}

function reqEnum<T extends string>(t: Tree, sec: string, key: string, allowed: readonly T[]): T {
  const v = (t[sec] as Tree | undefined)?.[key];
  if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return v as T;
  return fail(`[${sec}].${key}`, `one of ${allowed.join('|')}`);
}

function optEnum<T extends string>(t: Tree, sec: string, key: string, allowed: readonly T[], dflt: T): T {
  return (t[sec] as Tree | undefined)?.[key] === undefined ? dflt : reqEnum(t, sec, key, allowed);
}

function subtable(t: Tree, path: string): Tree {
  const v = t[path.split('.').pop()!];
  return isTree(v) ? v : fail(path, 'a table');
}

function provider(auth: Tree, id: string): AuthProviderConfig {
  const p = subtable(auth, `auth.${id}`);
  const s = (key: string): string => {
    const v = p[key];
    return typeof v === 'string' ? v : fail(`[auth.${id}].${key}`, 'a string');
  };
  const enabled = typeof p['enabled'] === 'boolean' ? (p['enabled'] as boolean) : fail(`[auth.${id}].enabled`, 'a boolean');
  // The client secret may come from the env instead of the file, matching the rule the
  // locker already follows ("credentials come from the env so they stay out of config
  // files"). Without this an operator has to put a live OAuth secret in config.toml and
  // then ship that file around. Env wins when set; the TOML value stays the fallback so
  // existing configs keep working. Provider id is upper-cased: OPENTES3_OIDC_GOOGLE_SECRET (or
  // the old OMW_OIDC_GOOGLE_SECRET, OT3-713 envnames.ts).
  const envSecret = envValue(`OIDC_${id.toUpperCase()}_SECRET`);
  const clientSecret = envSecret !== undefined ? envSecret : s('clientSecret');
  return { enabled, clientId: s('clientId'), clientSecret, redirectUri: s('redirectUri'), issuer: s('issuer'), scope: s('scope') };
}

function validateAuth(t: Tree): AuthConfig {
  const auth = subtable(t, 'auth');
  const allowPasswordLogin =
    typeof auth['allowPasswordLogin'] === 'boolean'
      ? (auth['allowPasswordLogin'] as boolean)
      : fail('[auth].allowPasswordLogin', 'a boolean');
  const returnUrl = typeof auth['returnUrl'] === 'string' ? (auth['returnUrl'] as string) : fail('[auth].returnUrl', 'a string');
  const requireSso = auth['requireSso'] === true;
  const cfg: AuthConfig = {
    requireSso,
    allowPasswordLogin: requireSso ? false : allowPasswordLogin, // SSO-only forces password off
    returnUrl,
    discord: provider(auth, 'discord'),
    google: provider(auth, 'google'),
  };
  // CL7: v2 signs in with Google or Discord only. A leftover disabled [auth.microsoft] or
  // [auth.custom] table (older configs, the frozen wizard) is ignored; an ENABLED one is an
  // operator expecting a sign-in button that will never appear, so refuse to boot.
  for (const [k, v] of Object.entries(auth)) {
    if (isTree(v) && k !== 'discord' && k !== 'google' && v['enabled'] === true)
      fail(`[auth.${k}].enabled`, 'false: this server signs in with Google or Discord only');
  }
  const anyEnabled = [cfg.discord, cfg.google].some((p) => p.enabled);
  // Empty is now the RECOMMENDED setting: the callback derives its return target from the
  // origin the browser actually used, so one build serves any hostname. Setting it pins the
  // permitted origin — useful when several names front one deployment, and a liability
  // otherwise, because a stale value silently redirects every sign-in to somebody else's
  // machine and is invisible from the client.
  if (anyEnabled && returnUrl !== '') {
    let pinned: URL | null = null;
    try { pinned = new URL(returnUrl); } catch { pinned = null; }
    // A loopback pin on a real deployment is the exact failure that shipped once: sign-in
    // from the public site redirected to 127.0.0.1. Refuse to boot rather than repeat it.
    if (pinned && /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(pinned.hostname)) {
      fail('[auth].returnUrl',
        'a non-loopback origin, or empty to derive it from the request. It currently pins '
        + `${pinned.origin}, so EVERY sign-in would be redirected there regardless of which `
        + 'host the player came from.');
    }
    if (pinned && (pinned.search !== '' || pinned.hash !== '')) {
      fail('[auth].returnUrl',
        'an origin and path only — no query string or fragment. The launcher builds the game '
        + 'URL itself, and the login ticket is appended as a fragment.');
    }
  }
  if (returnUrl !== '') {
    let parsed: URL;
    try {
      parsed = new URL(returnUrl);
    } catch {
      return fail('[auth].returnUrl', 'an absolute http(s) URL');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') fail('[auth].returnUrl', 'an absolute http(s) URL');
  }
  // An operator who turns every login path off has locked themselves out; say so now.
  if (!cfg.allowPasswordLogin && !anyEnabled) {
    fail(requireSso ? '[auth].requireSso' : '[auth].allowPasswordLogin',
      requireSso ? 'false unless an SSO provider is enabled (SSO-only with no provider locks everyone out)'
                 : 'true unless an SSO provider is enabled');
  }
  return cfg;
}

function validate(t: Tree): Config {
  const plugins = t['plugins'];
  if (!Array.isArray(plugins) || plugins.some((p) => typeof p !== 'string')) fail('plugins', 'an array of strings');
  // Soft above hard would drop every lossy frame and then never disconnect: the shed would
  // look like a working backpressure valve while nothing ever recovers.
  if (reqNum(t, 'limits', 'maxBufferedBytesHard') < reqNum(t, 'limits', 'maxBufferedBytes'))
    fail('[limits].maxBufferedBytesHard', '>= [limits].maxBufferedBytes');
  // A mid radius inside the near radius makes the mid tier unreachable — the far tier would
  // then start where near ends, silently halving the update rate of everyone nearby.
  if (reqNum(t, 'limits', 'lodMidRadius') < reqNum(t, 'limits', 'lodNearRadius'))
    fail('[limits].lodMidRadius', '>= [limits].lodNearRadius');
  // Culling inside the LOD ladder would delete peers the tiers are still budgeting for.
  const interestRadius = reqNum(t, 'limits', 'interestRadius');
  if (interestRadius > 0 && interestRadius < reqNum(t, 'limits', 'lodMidRadius'))
    fail('[limits].interestRadius', '0 or >= [limits].lodMidRadius');
  // A ratio above 1 would let a WORSE candidate pass the "clearly better" gate, i.e. turn
  // the damping into a handoff generator. Refuse it at boot rather than flap in production.
  return {
    server: {
      name: reqStr(t, 'server', 'name'),
      motd: reqStr(t, 'server', 'motd'),
      maxPlayers: playerCap(t),
      measuredCapacityPerRegion: optNum(t, 'server', 'measuredCapacityPerRegion', 0),
      password: reqStr(t, 'server', 'password'),
      peerAddresses: optStrArray(t, 'server', 'peerAddresses', []), // OT3-278 (wire F8)
      // An idle loop reads 20 ms and it lets go at 60 % of the mark, so a mark under 50 might never let go.
      holdJoinsLoopMs: ((v: number) => (v === 0 || v >= 50 ? v : fail('[server].holdJoinsLoopMs', '0 (off) or at least 50')))(optNonNeg(t, 'server', 'holdJoinsLoopMs', 0)),
      // It lets go above the mark, and a healthy world reads 0.99 to 1: a mark over 0.97 might never let go.
      holdJoinsSimReal: ((v: number) => (v === 0 || (v >= 0.5 && v <= 0.97) ? v : fail('[server].holdJoinsSimReal', '0 (off) or 0.5 to 0.97')))(optNonNeg(t, 'server', 'holdJoinsSimReal', 0)),
    },
    gateway: {
      url: reqStr(t, 'gateway', 'url'), serverToken: optStr(t, 'gateway', 'serverToken', ''),
      layers: (() => { try { return parseLayerSettings((t['gateway'] as Tree | undefined)?.['layers']); } catch (e) { return fail('[gateway.layers]', String((e as Error).message)); } })(),
    },
    simPeer: {
      // Resolved in startServer once the game data has been inspected; the raw config cannot
      // know whether a peer is actually runnable.
      enabled: false,
      binary: reqStr(t, 'simPeer', 'binary'),
      configDir: reqStr(t, 'simPeer', 'configDir'),
      userDataDir: reqStr(t, 'simPeer', 'userDataDir'),
      startCell: reqStr(t, 'simPeer', 'startCell'),
      maxPeers: reqNum(t, 'simPeer', 'maxPeers'),
      anchorIdleSec: optNum(t, 'simPeer', 'anchorIdleSec', 300),
      anchorRingIdleSec: optNum(t, 'simPeer', 'anchorRingIdleSec', 120),
      scriptRangeGate: optBool(t, 'simPeer', 'scriptRangeGate', true),
      threatRule: optBool(t, 'simPeer', 'threatRule', true),
      farActorTick: ((v: number) => (v === 0 || (Number.isInteger(v) && v >= 2 && v <= 20)
        ? v : fail('[simPeer] farActorTick', '0 (off) or a whole number of frames from 2 to 20')))(optNum(t, 'simPeer', 'farActorTick', 4)),
      ringMargin: ((v: number) => (v === 0 || (Number.isFinite(v) && v >= PROCESSING_RANGE_UNITS && v <= 3 * EXTERIOR_CELL_UNITS)
        ? v : fail('[simPeer] ringMargin', `0 (full 3x3) or ${PROCESSING_RANGE_UNITS}..${3 * EXTERIOR_CELL_UNITS} world units`)))(optNum(t, 'simPeer', 'ringMargin', 0)),
      farAi: optBool(t, 'simPeer', 'farAi', false),
      farAiDistance: ((v: number) => (Number.isFinite(v) && v >= FAR_AI_MIN_DISTANCE && v <= PROCESSING_RANGE_UNITS ? v
        : fail('[simPeer] farAiDistance', `${FAR_AI_MIN_DISTANCE}..${PROCESSING_RANGE_UNITS} world units`)))(optNum(t, 'simPeer', 'farAiDistance', 3500)),
      farAiEvery: ((v: number) => (Number.isInteger(v) && v >= 2 && v <= 4 ? v
        : fail('[simPeer] farAiEvery', 'a whole number of frames, 2..4')))(optNum(t, 'simPeer', 'farAiEvery', 2)),
      cpuCores: ((v: unknown) => {
        if (v === undefined) return [];
        if (!Array.isArray(v) || !v.every((n) => Number.isInteger(n) && n >= 0 && n < 1024)) return fail('[simPeer] cpuCores', 'an array of core numbers, e.g. [2, 3, 4]');
        return [...new Set(v as number[])];
      })((t['simPeer'] as Tree | undefined)?.['cpuCores']),
      regions: (() => { try { return parseRegionDefs((t['simPeer'] as Tree | undefined)?.['regions']); } catch (e) { return fail('[[simPeer.regions]]', String((e as Error).message)); } })(),
      warmSpare: optBool(t, 'simPeer', 'warmSpare', true),
      cluster: (() => {
        let c: ClusterSettings;
        try { c = parseClusterSettings((t['simPeer'] as Tree | undefined)?.['cluster']); } catch (e) { return fail('[simPeer.cluster]', String((e as Error).message)); }
        if (c.enabled && parseRegionDefs((t['simPeer'] as Tree | undefined)?.['regions']).length > 0) {
          return fail('[simPeer.cluster]', 'enabled = true or [[simPeer.regions]], not both (clusters replace the hand-cut regions)');
        }
        return c;
      })(),
      wsUrl: ((v: string) => (v === '' || /^wss?:\/\/[^\s]+$/.test(v) ? v : fail('[simPeer] wsUrl', 'empty, or a ws:// or wss:// URL')))(optStr(t, 'simPeer', 'wsUrl', '')),
      remotePeers: (() => {
        const sp = t['simPeer'] as Tree | undefined;
        let keys = ['world'];
        try {
          const c = parseClusterSettings(sp?.['cluster']);
          const r = parseRegionDefs(sp?.['regions']);
          if (c.enabled) keys = Array.from({ length: c.peers }, (_, i) => slotKey(i));
          else if (r.length > 0) keys = r.map((d) => d.id);
        } catch { /* reported above */ }
        try { return parseRemotePeers(sp?.['remotePeers'], keys); } catch (e) { return fail('[[simPeer.remotePeers]]', String((e as Error).message)); }
      })(),
      recoverRetryMinSec: optNum(t, 'simPeer', 'recoverRetryMinSec', 60),
      recoverRetryMaxSec: optNum(t, 'simPeer', 'recoverRetryMaxSec', 300),
      misconfigRetrySec: optNum(t, 'simPeer', 'misconfigRetrySec', 900),
      refuseJoinsAfterSec: optNum(t, 'simPeer', 'refuseJoinsAfterSec', 120),
      outageGraceSec: optNum(t, 'simPeer', 'outageGraceSec', 300),
      exitAfterUnsimulatedSec: optNum(t, 'simPeer', 'exitAfterUnsimulatedSec', 3600),
      alertAfterRecoveringSec: optNum(t, 'simPeer', 'alertAfterRecoveringSec', 600),
      slowRestart: optBool(t, 'simPeer', 'slowRestart', false),
      slowRestartSimRealBelow: optNum(t, 'simPeer', 'slowRestartSimRealBelow', 0.1),
      admitHeldCellsPerPeer: ((v: number) => (Number.isInteger(v) && v >= 0 ? v
        : fail('[simPeer] admitHeldCellsPerPeer', 'a whole number of cells >= 0 (0 = off)')))(optNum(t, 'simPeer', 'admitHeldCellsPerPeer', 0)),
      admitMinSimReal: ((v: number) => (Number.isFinite(v) && v >= 0 && v < 1 ? v
        : fail('[simPeer] admitMinSimReal', 'a ratio 0 <= x < 1 (0 = off)')))(optNum(t, 'simPeer', 'admitMinSimReal', 0)),
      admitMaxWaitMin: optNonNeg(t, 'simPeer', 'admitMaxWaitMin', 0),
      slowRestartFrameP99Ms: optNum(t, 'simPeer', 'slowRestartFrameP99Ms', 2000),
      slowRestartAfterSec: optNum(t, 'simPeer', 'slowRestartAfterSec', 180),
      slowRestartStartGraceSec: optNum(t, 'simPeer', 'slowRestartStartGraceSec', 300),
      slowRestartMinGapSec: optNum(t, 'simPeer', 'slowRestartMinGapSec', 1800),
      regionOutageAction: ((v: string) => (v === 'evict' || v === 'keep' ? v : fail('[simPeer] regionOutageAction', '"evict" or "keep"')))(optStr(t, 'simPeer', 'regionOutageAction', 'evict')),
      osgStatsFile: optStr(t, 'simPeer', 'osgStatsFile', ''),
      idleReapMs: reqNum(t, 'simPeer', 'idleReapMs'),
      startTimeoutMs: reqNum(t, 'simPeer', 'startTimeoutMs'),
      restartBackoffMs: reqNum(t, 'simPeer', 'restartBackoffMs'),
      navmeshTemplate: optStr(t, 'simPeer', 'navmeshTemplate', ''),
    },
    phases: parsePhases(t),
    mods: { allowLua: optBool(t, 'mods', 'allowLua', true) },
    login: {
      allowRegistration: reqBool(t, 'login', 'allowRegistration'),
      requireInvite: optBool(t, 'login', 'requireInvite', false),
      inviteCode: optStr(t, 'login', 'inviteCode', '').slice(0, 128),
      inviteHelpUrl: optStr(t, 'login', 'inviteHelpUrl', ''),
      resumeWindowSec: reqNum(t, 'login', 'resumeWindowSec'),
      requireProfile: reqBool(t, 'login', 'requireProfile'),
      allowHarnessAuth: reqBool(t, 'login', 'allowHarnessAuth'),
    },
    content: {
      // OT3-278 (editions): "hashes" is "strict" by its plain name.
      enforce: ((v) => (v === 'hashes' ? 'strict' : v))(reqEnum(t, 'content', 'enforce', ENUM_OPTIONS['content.enforce'])),
      allowStockSwap: reqBool(t, 'content', 'allowStockSwap'),
      encoding: optEnum(t, 'content', 'encoding', ['win1252', 'win1250', 'win1251'] as const, 'win1252'),
      dataOrigin: ((v: string) => { try { return parseDataOrigin(v); } catch (e) { return fail('[content].dataOrigin', (e as Error).message); } })(optStr(t, 'content', 'dataOrigin', '')),
      serveToInvited: optBool(t, 'content', 'serveToInvited', false),
      serveToAll: optBool(t, 'content', 'serveToAll', false),
    },
    sharing: {
      map: reqBool(t, 'sharing', 'map'),
      regressAllowlist: reqStrArray(t, 'sharing', 'regressAllowlist'),
      worldGlobals: reqStrArray(t, 'sharing', 'worldGlobals'),
      scriptClasses: optBool(t, 'sharing', 'scriptClasses', false),
      questEffectCheck: optEnum(t, 'sharing', 'questEffectCheck', ['off', 'observe', 'enforce'] as const, 'observe'),
      questEffectAllow: optStrArray(t, 'sharing', 'questEffectAllow', []),
      killEffectCheck: optEnum(t, 'sharing', 'killEffectCheck', ['off', 'observe', 'enforce'] as const, 'observe'),
      peerStoryIsolation: optBool(t, 'sharing', 'peerStoryIsolation', true),
      peerWorldSeedOnly: optBool(t, 'sharing', 'peerWorldSeedOnly', false),
      peerClientScripts: optStrArray(t, 'sharing', 'peerClientScripts', [...DEFAULT_PEER_CLIENT_SCRIPTS]), // OT3-901: the Heart chamber's ending; OT3-900: the ash vampires' weakening of Dagoth Ur is the server's
      ownLocalScripts: optStrArray(t, 'sharing', 'ownLocalScripts', [...DEFAULT_OWN_LOCAL_SCRIPTS]),
      personalDayCounters: optBool(t, 'sharing', 'personalDayCounters', true), // OT3-777; OT3-1063: on by default (a personal rest advances "come back tomorrow", as in single player)
      weatherOverrides: optEnum(t, 'sharing', 'weatherOverrides', ['character', 'shared'] as const, 'character'),
      peerUnattributedPhase: optEnum(t, 'sharing', 'peerUnattributedPhase', ['drop', 'hold'] as const, 'drop'),
      stageEnables: optBool(t, 'sharing', 'stageEnables', true),
      privateScriptSpawns: optBool(t, 'sharing', 'privateScriptSpawns', true),
      questCorpseLoot: optBool(t, 'sharing', 'questCorpseLoot', true),
      questCorpseLootSeconds: optNum(t, 'sharing', 'questCorpseLootSeconds', 180),
      peerJournalFallback: optEnum(t, 'sharing', 'peerJournalFallback', ['drop', 'holders'] as const, 'drop'),
      memberVarIsolation: optBool(t, 'sharing', 'memberVarIsolation', true),
      peerClientLocals: optEnum(t, 'sharing', 'peerClientLocals', ['observe', 'drop'] as const, 'drop'), // OT3-792: drop by default
      talkerAiRaise: optEnum(t, 'sharing', 'talkerAiRaise', ['private', 'shared'] as const, 'private'),
      dialogueParkSeconds: optNonNeg(t, 'sharing', 'dialogueParkSeconds', 120),
      killAssistSeconds: optNonNeg(t, 'sharing', 'killAssistSeconds', 30),
    },
    economy: {
      noDrop: reqBool(t, 'economy', 'noDrop'),
      refuseUnownedDrops: optBool(t, 'economy', 'refuseUnownedDrops', true),
      containerSeedWaitMs: optNonNeg(t, 'economy', 'containerSeedWaitMs', 2500),
      containerSeedFallback: optBool(t, 'economy', 'containerSeedFallback', true),
      handUnlocksShared: optBool(t, 'economy', 'handUnlocksShared', false),
      bindHandedOut: optBool(t, 'economy', 'bindHandedOut', false),
      merchantGoldCheck: optEnum(t, 'economy', 'merchantGoldCheck', ['enforce', 'observe', 'off'] as const, 'enforce'),
      merchantPurse: optEnum(t, 'economy', 'merchantPurse', ['character', 'shared'] as const, 'character'),
      fixedStockRestockHours: optNonNeg(t, 'economy', 'fixedStockRestockHours', 72),
      restockingStays: optBool(t, 'economy', 'restockingStays', false),
      refuseUnownedPuts: optBool(t, 'economy', 'refuseUnownedPuts', true),
      containTrade: optBool(t, 'economy', 'containTrade', true),
      newAccountSalesHours: optNonNeg(t, 'economy', 'newAccountSalesHours', 24),
      newAccountSalesNoteGold: optNonNeg(t, 'economy', 'newAccountSalesNoteGold', 50000),
      redeclareCheck: optEnum(t, 'economy', 'redeclareCheck', ['enforce', 'observe', 'off'] as const, 'observe'),
    },
    persist: { progressFlushMs: optNonNeg(t, 'persist', 'progressFlushMs', 1500), viewIdleDays: optNonNeg(t, 'persist', 'viewIdleDays', 60),
      abilityRepair: optEnum(t, 'persist', 'abilityRepair', ['off', 'report', 'apply'] as const, 'report'),
      stuckRepair: optEnum(t, 'persist', 'stuckRepair', ['off', 'report', 'apply'] as const, 'apply'),
      stuckJournal: optEnum(t, 'persist', 'stuckJournal', ['off', 'report', 'apply'] as const, 'report'),
      unreadDeaths: optEnum(t, 'persist', 'unreadDeaths', ['off', 'report', 'apply'] as const, 'report'),
      lostWalks: optEnum(t, 'persist', 'lostWalks', ['off', 'report', 'apply'] as const, 'report') },
    respawn: {
      busyHours: optRange(t, 'respawn', 'busyHours', 12, 1, 72),
      busyVisitors: optRange(t, 'respawn', 'busyVisitors', 6, 2, 64),
      windowHours: optRange(t, 'respawn', 'windowHours', 24, 1, 720),
      killerHoldHours: optRange(t, 'respawn', 'killerHoldHours', 24, 0, 72),
    },
    locker: {
      // ON UNLESS SOMEBODY SAYS OTHERWISE. There was no off switch: "enabled" meant "storage
      // is configured", and storage is ALWAYS configured because an absent S3 endpoint falls
      // back to this server's own disk. So an operator who did not want to host anyone's files
      // had no way to say so, and the settings page showed them a storage section with no
      // indication of whether it was doing anything.
      enabled: optBool(t, 'locker', 'enabled', true),
      endpoint: reqStr(t, 'locker', 'endpoint'),
      region: reqStr(t, 'locker', 'region'),
      bucket: reqStr(t, 'locker', 'bucket'),
      maxBytesPerAccount: reqNum(t, 'locker', 'maxBytesPerAccount'),
      acceptByNameAndSize: optBool(t, 'locker', 'acceptByNameAndSize', true),
      publicBase: optStr(t, 'locker', 'publicBase', ''),
      hosts: optStrArray(t, 'locker', 'hosts', ['play.opentes3.com', 'opentes3.com']),
      maxSaveBytesPerAccount: optNum(t, 'locker', 'maxSaveBytesPerAccount', 536870912),
      accessKeyId: optStr(t, 'locker', 'accessKeyId', ''),
      secretAccessKey: optStr(t, 'locker', 'secretAccessKey', ''),
      esmHashes: optStrArray(t, 'locker', 'esmHashes', []),
      acceptKnownEditions: optBool(t, 'locker', 'acceptKnownEditions', true),
    },
    rules: {
      fineGuardCheck: optEnum(t, 'rules', 'fineGuardCheck', ['enforce', 'observe'] as const, 'observe'),
      thiefShout: optBool(t, 'rules', 'thiefShout', true),
      respawnCellKey: reqStr(t, 'rules', 'respawnCellKey'),
      respawnX: reqSignedNum(t, 'rules', 'respawnX'),
      respawnY: reqSignedNum(t, 'rules', 'respawnY'),
      respawnZ: reqSignedNum(t, 'rules', 'respawnZ'),
      deathPenalty: reqEnum(t, 'rules', 'deathPenalty', ENUM_OPTIONS['rules.deathPenalty']),
      pvp: reqBool(t, 'rules', 'pvp'),
      duels: optBool(t, 'rules', 'duels', true),
      pvpZone: reqEnum(t, 'rules', 'pvpZone', ENUM_OPTIONS['rules.pvpZone']),
      safeCells: reqStrArray(t, 'rules', 'safeCells'),
      sayScope: reqEnum(t, 'rules', 'sayScope', ENUM_OPTIONS['rules.sayScope']),
      timeSkip: reqEnum(t, 'rules', 'timeSkip', ENUM_OPTIONS['rules.timeSkip']),
      restSky: optEnum(t, 'rules', 'restSky', ['shared', 'personal'] as const, 'shared'),
      restClock: optEnum(t, 'rules', 'restClock', ['character', 'sky'] as const, 'character'), // OT3-1096
      offlineDays: optEnum(t, 'rules', 'offlineDays', ['own', 'world'] as const, 'world'), // finding 748
      wolfDeathEndsNight: optBool(t, 'rules', 'wolfDeathEndsNight', false), // finding 2501
      secondTry: optBool(t, 'rules', 'secondTry', true), // findings 2695, 2696
      oldStepThings: optBool(t, 'rules', 'oldStepThings', true), // finding 2747
      difficulty: reqSignedNum(t, 'rules', 'difficulty'),
      hitPrediction: optBool(t, 'rules', 'hitPrediction', false), // OT3-1093: off by default
      strayMonstersGoHome: optBool(t, 'rules', 'strayMonstersGoHome', false),
      fightsOverBorders: optBool(t, 'rules', 'fightsOverBorders', false), // finding 2533
      homeThingsApart: optBool(t, 'rules', 'homeThingsApart', false),
      forgivenLineMs: ((v) => v === 0 || (v >= LINE_LEAST_MS && v <= LINE_MOST_MS) ? v
        : fail('[rules] forgivenLineMs', `0 (off) or ${LINE_LEAST_MS}..${LINE_MOST_MS} ms`))(optNum(t, 'rules', 'forgivenLineMs', 0)),
      arrivalShield: optBool(t, 'rules', 'arrivalShield', false), // finding 1906
      playerCollision: optEnum(t, 'rules', 'playerCollision', ['on', 'off'] as const, 'off'),
      partyCredit: optEnum(t, 'rules', 'partyCredit', ['adjacent', 'any'] as const, 'adjacent'),
      partyTarget: optEnum(t, 'rules', 'partyTarget', ['leader', 'needed', 'story'] as const, 'leader'), // findings 1802, 2270
      partyKill: optEnum(t, 'rules', 'partyKill', ['shared', 'needed'] as const, 'shared'), // finding 2097
      helperGold: optEnum(t, 'rules', 'helperGold', ['friend', 'step'] as const, 'friend'), // finding 1797
      partyHoldSteps: optBool(t, 'rules', 'partyHoldSteps', false), // finding 1604
      partyFailure: optEnum(t, 'rules', 'partyFailure', ['shared', 'killer'] as const, 'shared'), // finding 2332
      partyAway: optEnum(t, 'rules', 'partyAway', ['own', 'together'] as const, 'own'), // finding 684
      ...parseDowned(t),
      ...parseStuck(t),
      respawnDelaySeconds: parseRespawnDelay(t),
      respawnGraceSeconds: parseRespawnGrace(t),
      deathEndsAggro: optBool(t, 'rules', 'deathEndsAggro', true), // finding 2430
      respawnInside: optBool(t, 'rules', 'respawnInside', false), // finding 2804
    },
    presence: parsePresence(t),
    social: parseSocial(t),
    mail: parseMail(t), // OT3-650
    renderer: parseRenderer(t), // OT3-258
    fx: parseFx(t), // OT3-1743
    engine: {
      enforce: reqEnum(t, 'engine', 'enforce', ENUM_OPTIONS['engine.enforce']),
      // ENV WINS, AND THAT IS THE WHOLE POINT. A pin written into config.toml by hand is a
      // 12-hex constant that must be edited in lockstep with every engine deploy, and the
      // failure mode when it is not is total: in "refuse" mode a pin that no longer matches the
      // engine being served rejects EVERY client, including all the honest ones. That is an
      // outage caused by the security control, which is the worst way to have one.
      //
      // The deploy already knows the right answer -- version-engine.sh prints the hash it just
      // stamped, and the engine is served from a directory named after it -- so the value can be
      // handed in at deploy time and cannot drift from what is actually being served. A hand
      // pin still works for a self-hoster who prefers to state it.
      // .trim() then ||: a PRESENT BUT BLANK env var must fall through to the config rather
      // than erase it. `${OMW_ENGINE_PIN:-}` in compose becomes an empty string when unset, and
      // treating that as "the operator cleared the pin" would quietly turn a stated build back
      // into first-arrival-wins on the next deploy. OT3-713: OPENTES3_ENGINE_PIN, else the old
      // OMW_ENGINE_PIN (the live compose sets that one), blank falling through both.
      pin: (envValue('ENGINE_PIN') ?? '').trim() || optStr(t, 'engine', 'pin', ''),
      meshCleanup: optBool(t, 'engine', 'meshCleanup', true),
      meshCollisionFixes: optBool(t, 'engine', 'meshCollisionFixes', false),
      refuseTestBuilds: optBool(t, 'engine', 'refuseTestBuilds', true),
    },
    aggro: aggroConfig(t),
    time: { scale: reqNum(t, 'time', 'scale') },

    cellReset: {
      cells: reqStrArray(t, 'cellReset', 'cells'),
      intervalSec: reqNum(t, 'cellReset', 'intervalSec'),
    },
    bounties: {
      enabled: optBool(t, 'bounties', 'enabled', false),
      requireMembership: optBool(t, 'bounties', 'requireMembership', true),
      goldPerContract: Math.max(0, optNum(t, 'bounties', 'goldPerContract', 150)),
    },
    festivals: {
      enabled: optBool(t, 'festivals', 'enabled', false),
      giftGold: Math.max(0, optNum(t, 'festivals', 'giftGold', 0)),
      dates: optStrArray(t, 'festivals', 'dates', []),
    },
    strongholds: { guestView: optBool(t, 'strongholds', 'guestView', true) },
    worldEvents: {
      enabled: optBool(t, 'worldEvents', 'enabled', false),
      intervalMin: Math.max(1, optNum(t, 'worldEvents', 'intervalMin', 120)),
      durationMin: Math.max(1, optNum(t, 'worldEvents', 'durationMin', 15)),
      minPlayers: Math.max(1, optNum(t, 'worldEvents', 'minPlayers', 1)),
      threshold: Math.max(0, optNum(t, 'worldEvents', 'threshold', 5)),
      rewardGold: Math.max(0, optNum(t, 'worldEvents', 'rewardGold', 200)),
      spawnCount: Math.min(10, Math.max(1, optNum(t, 'worldEvents', 'spawnCount', 3))),
      kinds: optStrArray(t, 'worldEvents', 'kinds', ['blight', 'daedric', 'sixthhouse']),
      spawns: optStrArray(t, 'worldEvents', 'spawns', []),
    },
    dev: {
      // Env wins so a one-off `OMW_DEV_BOTS=3` run needs no config edit and leaves no file
      // behind that could ship enabled.
      bots: Math.max(0, Math.trunc(Number(process.env.OMW_DEV_BOTS ?? optNum(t, 'dev', 'bots', 0))) || 0),
      botNames: optStrArray(t, 'dev', 'botNames',
        ['Kestrel', 'Talvyn', 'Sable', 'Ferrun', 'Nyra', 'Orin', 'Vesk', 'Draleth']),
      botPrefix: optStr(t, 'dev', 'botPrefix', 'Bot'),
      botLooks: optStrArray(t, 'dev', 'botLooks', []),
      botRace: optStr(t, 'dev', 'botRace', ''),
      botHead: optStr(t, 'dev', 'botHead', ''),
      botHair: optStr(t, 'dev', 'botHair', ''),
      botClass: optStr(t, 'dev', 'botClass', ''),
    },
    admin: {
      owners: reqStrArray(t, 'admin', 'owners'),
      allowConsole: reqBool(t, 'admin', 'allowConsole'),
      dashboardToken: reqStr(t, 'admin', 'dashboardToken'),
      allowFrom: optStrArray(t, 'admin', 'allowFrom', []),
      handleLockDays: optNum(t, 'admin', 'handleLockDays', 30),
      requireTotp: optBool(t, 'admin', 'requireTotp', false),
    },
    moderation: {
      chatLog: reqBool(t, 'moderation', 'chatLog'),
      retentionDays: reqNum(t, 'moderation', 'retentionDays'),
      contextLines: reqNum(t, 'moderation', 'contextLines'),
      appealContact: optStr(t, 'moderation', 'appealContact', ''),
    },
    limits: {
      msgsPerSec: reqNum(t, 'limits', 'msgsPerSec'),
      msgsBurst: optNum(t, 'limits', 'msgsBurst', reqNum(t, 'limits', 'msgsPerSec') * 5),
      moveMsgsPerSec: reqNum(t, 'limits', 'moveMsgsPerSec'),
      actorMoveMsgsPerSec: reqNum(t, 'limits', 'actorMoveMsgsPerSec'),
      bytesPerSec: reqNum(t, 'limits', 'bytesPerSec'),
      // Optional: absorbs a legitimate spike (entering a dense cell) without raising the
      // sustained cap. Defaults to 4x the rate so configs written before it keep working.
      bytesBurst: optNum(t, 'limits', 'bytesBurst', reqNum(t, 'limits', 'bytesPerSec') * 5),
      maxBufferedBytes: reqNum(t, 'limits', 'maxBufferedBytes'),
      maxBufferedBytesHard: reqNum(t, 'limits', 'maxBufferedBytesHard'),
      maxConnsPerIp: reqNum(t, 'limits', 'maxConnsPerIp'),
      trustedProxies: optStrArray(t, 'limits', 'trustedProxies', []),
      cdnClientIpHeader: optStr(t, 'limits', 'cdnClientIpHeader', ''),
      cdnRanges: optStrArray(t, 'limits', 'cdnRanges', []),
      // Optional: configs written before teleport-hopping was bounded must keep working.
      farTravelPerMin: optNum(t, 'limits', 'farTravelPerMin', 6),
      cellLoadsPer10s: optNonNeg(t, 'limits', 'cellLoadsPer10s', 8),
      cellLoadKickAfter: optNonNeg(t, 'limits', 'cellLoadKickAfter', 30),
      harness: optBool(t, 'limits', 'harness', false),
      coalesceWrites: optBool(t, 'limits', 'coalesceWrites', true),
      compressMessages: optBool(t, 'limits', 'compressMessages', true),
      crowdWriteMs: Math.min(50, optNonNeg(t, 'limits', 'crowdWriteMs', 0)),
      mwdataMbit: optNonNeg(t, 'limits', 'mwdataMbit', 0),
      maxMsgBytes: reqNum(t, 'limits', 'maxMsgBytes'),
      helloTimeoutMs: reqNum(t, 'limits', 'helloTimeoutMs'),
      loginPerMinPerIp: reqNum(t, 'limits', 'loginPerMinPerIp'),
      probationHours: optNum(t, 'limits', 'probationHours', 24),
      itemSourceCheck: optEnum(t, 'limits', 'itemSourceCheck', ['observe', 'off'] as const, 'observe'),
      cureCheck: optEnum(t, 'limits', 'cureCheck', ['observe', 'enforce'] as const, 'observe'),
      chargenCeilingCheck: optEnum(t, 'limits', 'chargenCeilingCheck', ['observe', 'enforce'] as const, 'observe'),
      pickpocketCheck: optEnum(t, 'limits', 'pickpocketCheck', ['off', 'observe', 'enforce'] as const, 'observe'),
      factionCheck: optEnum(t, 'limits', 'factionCheck', ['observe', 'enforce'] as const, 'observe'),
      castCheck: optEnum(t, 'limits', 'castCheck', ['observe', 'off'] as const, 'observe'),
      progressCheck: optEnum(t, 'limits', 'progressCheck', ['observe', 'off'] as const, 'observe'),
      spellCheck: optEnum(t, 'limits', 'spellCheck', ['observe', 'off'] as const, 'observe'),
      positionClaimCheck: optEnum(t, 'limits', 'positionClaimCheck', ['enforce', 'observe', 'off'] as const, 'enforce'),
      reachCheck: optEnum(t, 'limits', 'reachCheck', ['observe', 'enforce', 'off'] as const, 'observe'),
      sameCellJump: optEnum(t, 'limits', 'sameCellJump', ['observe', 'enforce'] as const, 'enforce'),
      doorLinkCheck: optEnum(t, 'limits', 'doorLinkCheck', ['observe', 'off'] as const, 'observe'),
      regionWeatherCheck: optEnum(t, 'limits', 'regionWeatherCheck', ['enforce', 'observe', 'off'] as const, 'observe'),
      globalChatCooldownSec: optNum(t, 'limits', 'globalChatCooldownSec', 10),
      chatFilterWords: optStrArray(t, 'limits', 'chatFilterWords', []),
      chatFilterLinks: optBool(t, 'limits', 'chatFilterLinks', true),
      maxHitDamage: reqNum(t, 'limits', 'maxHitDamage'),
      interestRadius: reqNum(t, 'limits', 'interestRadius'),
      interestHysteresis: reqNum(t, 'limits', 'interestHysteresis'),
      interestMinPeers: reqNum(t, 'limits', 'interestMinPeers'),
      lodNearRadius: reqNum(t, 'limits', 'lodNearRadius'),
      lodMidRadius: reqNum(t, 'limits', 'lodMidRadius'),
      lodNearHz: reqPosNum(t, 'limits', 'lodNearHz'),
      lodMidHz: reqPosNum(t, 'limits', 'lodMidHz'),
      lodFarHz: reqPosNum(t, 'limits', 'lodFarHz'),
      lodPartyMid: optBool(t, 'limits', 'lodPartyMid', true),
      renderLod: reqEnum(t, 'limits', 'renderLod', ENUM_OPTIONS['limits.renderLod']),
      lodNearMaxAvatars: reqNum(t, 'limits', 'lodNearMaxAvatars'),
      lodNearRoomAvatars: optCount(t, 'limits', 'lodNearRoomAvatars', 0),
      maxVisiblePlayers: optNum(t, 'limits', 'maxVisiblePlayers', 50),
      playerDocSoftBytes: optNum(t, 'limits', 'playerDocSoftBytes', 2_000_000),
      relayCrowdThreshold: optCount(t, 'limits', 'relayCrowdThreshold', 12),
      actorCullRadius: optNonNeg(t, 'limits', 'actorCullRadius', 14336),
      clientAuthority: optBool(t, 'limits', 'clientAuthority', true),
      partyLeadGraceSec: optNonNeg(t, 'limits', 'partyLeadGraceSec', 120),
      combatLogLingerSec: optNonNeg(t, 'limits', 'combatLogLingerSec', 15),
      combatLogWindowSec: optNonNeg(t, 'limits', 'combatLogWindowSec', 10),
      peerCrashQuarantine: optBool(t, 'limits', 'peerCrashQuarantine', true),
      peerCrashWindowMin: optNonNeg(t, 'limits', 'peerCrashWindowMin', 30),
      peerRecordIdCheck: optEnum(t, 'limits', 'peerRecordIdCheck', ['off', 'observe', 'enforce'] as const, 'observe'),
      peerPoisonCheck: optEnum(t, 'limits', 'peerPoisonCheck', ['off', 'observe', 'enforce'] as const, 'observe'),
      peerPoisonHours: optNonNeg(t, 'limits', 'peerPoisonHours', 24),
      afkKickMin: optNonNeg(t, 'limits', 'afkKickMin', 0),
    },
    authority: {
      rttProbeSec: reqNum(t, 'authority', 'rttProbeSec'),
      reviewSec: reqNum(t, 'authority', 'reviewSec'),
      actorSilenceSec: reqNum(t, 'authority', 'actorSilenceSec'),
    },
    setup: {
      completed: reqBool(t, 'setup', 'completed'),
      contentProfile: reqStr(t, 'setup', 'contentProfile'),
      hosting: reqStr(t, 'setup', 'hosting'),
      deploymentMode: reqStr(t, 'setup', 'deploymentMode'),
      httpPort: optNum(t, 'setup', 'httpPort', 80),
      // CL2: v2 delivers by esm only. The wizard now records "esm" (OT3-148); whatever an
      // older file stores, esm is what runs, so nothing is ever served ungated.
      deliveryModel: 'esm',
      storage: reqStr(t, 'setup', 'storage'),
      loginMethods: reqStrArray(t, 'setup', 'loginMethods'),
      domain: reqStr(t, 'setup', 'domain'),
      registration: reqStr(t, 'setup', 'registration'),
      singlePlayer: reqBool(t, 'setup', 'singlePlayer'),
    },
    metrics: {
      enabled: reqBool(t, 'metrics', 'enabled'),
      token: reqStr(t, 'metrics', 'token'),
    },
    notifications: {
      smtpHost: reqStr(t, 'notifications', 'smtpHost'),
      smtpPort: reqNum(t, 'notifications', 'smtpPort'),
      smtpUser: reqStr(t, 'notifications', 'smtpUser'),
      smtpPass: reqStr(t, 'notifications', 'smtpPass'),
      from: reqStr(t, 'notifications', 'from'),
      to: reqStr(t, 'notifications', 'to'),
      webhookUrl: reqStr(t, 'notifications', 'webhookUrl'),
      events: reqStrArray(t, 'notifications', 'events'),
    },
    auth: validateAuth(t),
    plugins: plugins as string[],
  };
}

// Resolves both from src/ (tsx) and dist/ (bundle): ../config.default.toml. A bundled tool in
// dist/tools/ (check-config.mjs, OT3-304) is one level deeper, so it finds ../../ instead.
const DEFAULTS_URL = ((): URL => {
  const near = new URL('../config.default.toml', import.meta.url);
  const far = new URL('../../config.default.toml', import.meta.url);
  return !existsSync(near) && existsSync(far) ? far : near;
})();

/** Every "section.key" an operator actually WROTE, across all non-default sources.
 *  Needed because a merged value cannot be told apart from a shipped default, and some rules
 *  are applied as a FLOOR ("harden this unless the operator has an opinion") rather than as an
 *  override. Without this, hardening the shared lobby would silently overrule a self-hoster who
 *  had deliberately set the opposite. */
function statedPaths(...trees: (Tree | undefined)[]): Set<string> {
  const out = new Set<string>();
  for (const t of trees) {
    if (!t) continue;
    for (const [section, body] of Object.entries(t)) {
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { out.add(section); continue; }
      for (const key of Object.keys(body as object)) out.add(`${section}.${key}`);
    }
  }
  return out;
}

/** Defaults + shared + operator config.toml, without any dashboard layer. */
function baseTree(dataDir: string, sharedDir?: string): Tree {
  let base = parse(readFileSync(DEFAULTS_URL, 'utf8')) as Tree;
  if (sharedDir && sharedDir !== dataDir) {
    const sharedPath = join(sharedDir, 'config.toml');
    if (existsSync(sharedPath)) base = deepMerge(base, parse(readFileSync(sharedPath, 'utf8')) as Tree);
  }
  const operatorPath = join(dataDir, 'config.toml');
  if (existsSync(operatorPath)) base = deepMerge(base, parse(readFileSync(operatorPath, 'utf8')) as Tree);
  return base;
}

/**
 * Would this dashboard override tree produce a valid config? Returns the validator's own
 * message, or null when it is fine.
 *
 * The settings API calls this BEFORE writing, so a bad value is refused at the form with a
 * readable reason instead of being persisted and then discovered at the next boot by the
 * fallback ladder. The ladder is the net; this is the guardrail.
 */
export function checkDashboardTree(
  dataDir: string,
  tree: Record<string, unknown>,
  sharedDir?: string,
): string | null {
  try {
    validate(deepMerge(baseTree(dataDir, sharedDir), tree as Tree));
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** Dashboard-written overrides, newest first, then the empty layer. See loadConfig. */
function dashboardLayers(dataDir: string): { tree: Tree; from: string; broken?: true }[] {
  const out: { tree: Tree; from: string; broken?: true }[] = [];
  for (const name of [DASHBOARD_FILE, ...snapshotNames()]) {
    const path = join(dataDir, name);
    if (!existsSync(path)) continue;
    try {
      out.push({ tree: parse(readFileSync(path, 'utf8')) as Tree, from: name });
    } catch {
      // Unparseable, as opposed to parseable-but-invalid. Recorded rather than merely
      // skipped: whichever layer we end up on, the operator has to be told we did not use
      // the file they last saved. A silent revert is the failure this whole ladder exists
      // to avoid, and skipping quietly would reintroduce it for the corrupt case only.
      out.push({ tree: {}, from: name, broken: true });
    }
  }
  out.push({ tree: {}, from: '(none)' });
  return out;
}

/** CL6: v2 is one multiplayer world. The wizard no longer offers "single" (OT3-228), but a
 *  server an older wizard or a hand edit set to it would boot into a mode nothing serves any more, so refuse to start and say
 *  why. "" is a setup that never finished, which has always run as multiplayer. */
export function assertMultiplayer(config: Config): void {
  const m = config.setup.deploymentMode;
  if (m !== '' && m !== 'multiplayer') {
    throw new Error(`[setup] deploymentMode = "${m}" is not supported: this server runs one `
      + 'multiplayer world. Set deploymentMode = "multiplayer" in config.toml and restart.');
  }
}

/** OT3-54: the harness's fixed-password login is safe only where nobody else can reach it.
 *  Returns why it is exposed (bound beyond loopback, or a public domain configured), or null
 *  when it is off or confined to loopback. server.ts logs a warning at startup when non-null. */
export function harnessAuthExposure(config: Config, bindHost: string): string | null {
  if (!config.login.allowHarnessAuth) return null;
  const loopback = /^(localhost|127(\.\d+){3}|::1|\[::1\])$/i;
  const domain = config.setup.domain.trim();
  if (domain !== '' && !loopback.test(domain)) return `[setup] domain is ${domain}`;
  if (!loopback.test(bindHost)) return `listening on ${bindHost}`;
  return null;
}

export function loadConfig(dataDir: string, override?: DeepPartial<Config>, sharedDir?: string): Config {
  let base = parse(readFileSync(DEFAULTS_URL, 'utf8')) as Tree;
  const operatorTrees: (Tree | undefined)[] = [];
  // F3: one config.toml in the SHARED dir drives the gateway AND every world it spawns (worlds
  // get empty data dirs). Merged first, so a world may still override with its own config.toml.
  if (sharedDir && sharedDir !== dataDir) {
    const sharedPath = join(sharedDir, 'config.toml');
    if (existsSync(sharedPath)) {
      const shared = parse(readFileSync(sharedPath, 'utf8')) as Tree;
      operatorTrees.push(shared);
      base = deepMerge(base, shared);
    }
    // The gateway's dashboard writes its layer next to that shared config.toml (admin.ts runs
    // with dataDir = sharedDir), so a world must read it too or every dashboard setting is
    // silently ignored by the worlds. Same ladder as below: newest layer that validates wins.
    for (const layer of dashboardLayers(sharedDir)) {
      const merged = deepMerge(base, layer.tree);
      try { validate(merged); } catch { continue; }
      if (Object.keys(layer.tree).length) operatorTrees.push(layer.tree);
      base = merged;
      break;
    }
  }
  const operatorPath = join(dataDir, 'config.toml');
  if (existsSync(operatorPath)) {
    const operator = parse(readFileSync(operatorPath, 'utf8')) as Tree;
    operatorTrees.push(operator);
    base = deepMerge(base, operator);
  }

  // THE DASHBOARD LAYER, AND WHY IT CAN BE ROLLED BACK.
  //
  // Settings edited in the browser land in their own file rather than being written back into
  // the operator's config.toml, for two reasons. First, smol-toml's stringify drops comments,
  // so a round trip through it would silently delete the rationale an operator wrote next to
  // their own values. Second, a file this process OWNS can be reverted without touching
  // anything a human authored.
  //
  // That second property is the safety net: a non-technical operator who saves a bad value
  // and restarts must not get a server that refuses to boot. So the layers are tried
  // newest-first and the first one that VALIDATES wins; the empty layer is always last, which
  // means a dashboard edit can never be the reason the server fails to start. An invalid
  // config.toml still fails loudly — that one is the operator's own file and silently
  // ignoring it would be the wrong kind of quiet.
  let cfg: Config | undefined;
  let fallbackFrom: string | undefined;
  const layers = dashboardLayers(dataDir);
  for (const [i, layer] of layers.entries()) {
    let tree = deepMerge(base, layer.tree);
    // Worlds spawned by the gateway have no config.toml of their own, so the one flag the
    // browser harness must be able to set on them travels in the environment it already
    // controls. Deliberately env-only and single-purpose: production sets neither.
    if (process.env.OMW_ALLOW_HARNESS_AUTH === '1') {
      // The harness makes a fresh account per scenario; H2 probation would refuse its drops.
      tree = deepMerge(tree, { login: { allowHarnessAuth: true }, limits: { probationHours: 0, cellLoadsPer10s: 0 } } as Tree);
    }
    // OT3-302: s170 (the fresh-install rehearsal) plays a genuine wizard-made world -- no harness
    // auth -- with the harness's TEST_HOOKS=1 engine. Env-only like the line above; prod sets neither.
    if (process.env.OMW_ALLOW_TEST_BUILDS === '1') {
      tree = deepMerge(tree, { engine: { refuseTestBuilds: false } } as Tree);
    }
    // Same for the server test suite (test/helpers.ts sets it): its fresh accounts stand in
    // for established players.
    // The suite also uses a global line as a delivery fence, so the global cooldown goes too.
    if (process.env.OMW_NO_PROBATION === '1') {
      tree = deepMerge(tree, { limits: { probationHours: 0, globalChatCooldownSec: 0 } } as Tree);
    }
    // An explicit override is applied last, so a test can turn either of these back on.
    if (override) tree = deepMerge(tree, override as Tree);
    try {
      cfg = validate(tree);
    } catch (err) {
      if (i === layers.length - 1) throw err; // nothing left to blame but the operator's own files
      continue;
    }
    // Fell back if we skipped past a layer, OR if the layer we landed on is one we could
    // not read at all (the file exists, we ignored its contents).
    if (i > 0 || layer.broken) fallbackFrom = layer.broken ? `${layer.from} (unreadable)` : layer.from;
    operatorTrees.push(layer.tree);
    if (override) operatorTrees.push(override as Tree);
    break;
  }
  if (!cfg) throw new Error('config: no candidate layer validated'); // unreachable; keeps TS honest
  cfg.dashboardFallback = fallbackFrom;
  cfg.stated = statedPaths(...operatorTrees);
  // CL8: the Attio CRM hook is gone. A leftover [integrations] table changes nothing; say so.
  if (operatorTrees.some((t) => t && isTree(t['integrations'])))
    log('warn', 'config.ignored_integrations', { fix: 'delete the [integrations] table: the CRM hook was removed' });
  // OT3-49: the per-world [worlds] table is gone (one world; the count cap is [server] maxPlayers).
  if (operatorTrees.some((t) => t && isTree(t['worlds'])))
    log('warn', 'config.ignored_worlds', { fix: 'delete the [worlds] table: one world runs, capped by [server] maxPlayers' });
  // OT3-51/OT3-113: journal, quest globals, factions and crime are per character, so the old
  // [sharing] switches for them change nothing. A config that still states them loads; say so once.
  {
    const dead = ['journal', 'questVars', 'factions', 'crime'];
    const stated = dead.filter((k) => operatorTrees.some((t) => t && isTree(t['sharing']) && k in t['sharing']));
    if (stated.length)
      log('warn', 'config.ignored_sharing', { keys: stated, fix: `delete [sharing] ${stated.join(', ')}: progression is per character (OT3-51); only map is shared` });
  }
  // THE GATEWAY CREDENTIAL GENERATES ITSELF. A world process proves to the gateway that it is
  // part of the platform with a shared secret, and without one a player cannot create a world
  // from inside the game at all. Requiring an operator to invent and paste a string into
  // config.toml means the feature is silently dead on every deployment that forgets -- and
  // 'fails closed' is the right default only when there is a way to open it that nobody can
  // forget to take.
  //
  // The gateway and every world it spawns already read the SAME shared dir, so a file there is
  // the one place both halves are guaranteed to agree without extra plumbing. An explicitly
  // configured value always wins, so an operator who wants to manage the secret still can.
  if (!cfg.gateway.serverToken) {
    const dir = sharedDir || dataDir;
    const path = join(dir, 'gateway-token');
    try {
      if (existsSync(path)) {
        cfg.gateway.serverToken = readFileSync(path, 'utf8').trim();
      } else {
        mkdirSync(dir, { recursive: true });
        const minted = randomBytes(32).toString('base64url');
        // 0600: it is a credential, and the worlds run as the same user that wrote it.
        writeFileSync(path, minted, { mode: 0o600 });
        cfg.gateway.serverToken = minted;
      }
    } catch {
      // Unwritable shared dir: leave it empty and stay failed-closed rather than inventing a
      // per-process secret, which would differ between the gateway and every world and refuse
      // every create anyway -- but confusingly, and differently each restart.
    }
  }

  // THE SIM PEER'S PASSWORD GENERATES ITSELF, for the same reason and by the same mechanism.
  //
  // [server].password is ONLY the shared secret between this server and its own headless
  // simulator -- connection.ts checks it exclusively for a peer declaring system=true, and
  // never against a player. So there is nobody for an operator to tell it to, no reason for
  // them to choose it, and no way for them to get it wrong except by leaving it empty, which
  // refuses every peer and stops the world simulating.
  //
  // Requiring a human to invent a value that only two processes ever see is the kind of step
  // that reads as arbitrary and gets skipped. Minting one removes a blocker from first-run
  // setup entirely. An explicitly configured value still wins, so an operator who wants to
  // manage the secret can.
  if (!cfg.server.password) {
    const dir = sharedDir || dataDir;
    const path = join(dir, 'peer-password');
    try {
      if (existsSync(path)) {
        cfg.server.password = readFileSync(path, 'utf8').trim();
      } else {
        mkdirSync(dir, { recursive: true });
        const minted = randomBytes(32).toString('base64url');
        writeFileSync(path, minted, { mode: 0o600 });
        cfg.server.password = minted;
      }
    } catch {
      // Same failed-closed reasoning: an unreadable dir leaves this empty, the peer cannot
      // authenticate, and the server says so rather than inventing a value the peer -- which
      // reads the same file -- would not agree with.
    }
  }
  return cfg;
}
