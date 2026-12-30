// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Composition root: wires config, stores, gates, plugins, HTTP and WS into a running
// server. main.ts is the CLI face; tests call startServer() directly.

import { coded, msg, type Msg } from './l10n';
import { RestartCountdown, unsavedWords } from './core/restart';
import { Arrivals } from './core/arrivals';
import { LoopWatch, LOOP_TICK_MS } from './core/loopwatch';
import { steadyNow } from './core/clock';
import { VERSION } from './version';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { WebSocket } from 'ws';
import { loadConfig, assertMultiplayer, harnessAuthExposure, type Config, type DeepPartial } from './config';
import { logProfileCheck } from './configcheck';
import { ownersWithoutTotp } from './net/admin/totp-store';
import { AccountStore, setReservedNpcNames, roleAtLeast, nameHeldInCreation } from './core/accounts';
import { raiseOfEffects } from './core/brewlimit';
import { ContentTable, guildStashMember, ownLocalScriptIds, DEFAULT_REWARD_ARTIFACTS, PAID_PRIZES, peerOnlyScriptClasses, type ScriptClassLists } from './core/content-table';
import { groundGone } from './core/groundgone';
import { estateHost, ownedHomeAt, siteAt, strongholdAt } from './plugins/builtin/strongholds'; // OT3-1063 finding 330
import { rollContainer, claimedRoll, seedLevStock, restockLevelled } from './core/organic-loot'; // OT3-1607, OT3-1608
import { QuestRepair } from './core/quest-repair';
import { adminRoutes as adminDashboardRoutes } from './net/admin/routes';
import { exportDataDir, summariseMetrics } from './net/admin/ops';
import { writeCaddyfile } from './net/admin/caddy-config';
import { setTriageDiagnostics } from './core/triage';
import { chooserRoute, clientRoutes, defaultClientDir } from './net/client-routes';
import { saveSection } from './net/admin/settings-store';
import { markServerInv } from './net/outbox'; // OT3-278
import { bookSettled, bookTaken } from './core/bookgone'; // finding 1383
import { applyRaises, pendingRaises, raiseHeld, raiseSaid, releaseRaise } from './core/stageraises'; // finding 736
import { giveItem, giveLineItem, giveName, oweLineItem, owedOnDisk, LINE_ANSWER_MS, LINE_HOLD_MS, SETTLE_MS as OWED_SETTLE_MS } from './core/owedgives'; // OT3-1063 findings 098, 735, 1161
import { savedTakes, takeKey, takeLeft, takesBehind, takesOvertaken } from './core/opentakes'; // OT3-1063 finding 915
import { orderedContent } from './net/admin/api-mods';
import { regenerateTables } from './core/tablebuild';
import { checkStamp, describeProblem, resolveTablesDir, sizesOf, tableContentList } from './core/tables';
import { notifyFromLog, type MailConfig } from './net/admin/notify';
import { SetupToken } from './net/admin/setup-token';
import { passwordReset } from './net/admin/reset';
import { deleteAccount } from './persist/erase';
import { MAX_CLAIMS, PlayerStore, newJournalEpoch, repairBases, type ItemStateDoc } from './persist/playerstore';
import { abilityRepairAtLogin } from './core/abilityrepair';
import { ci, owedByScenes, stuckRepairAtLogin } from './core/stuckrepair';
import { unreadDeathsAtLogin } from './core/unreaddeaths';
import { journalBackAtLogin } from './core/journalback';
import { lostWalksAtLogin } from './core/lostwalks';
import { CellStore } from './persist/cellstore';
import { Atomic } from './persist/atomic';
import { LeaseStore } from './persist/leasestore';
import { LayerGuard } from './core/layerguard';
import { HubCellGuard } from './core/hubcells';
import { LayerRelay, type RelayMail } from './persist/layerrelay';
import { layerIndex, layerId, layerCores } from './gateway/layers';

/** OT3-503: what started a layer handoff (log field; the metrics label in slice 6). */
export type LayerTrigger = 'party' | 'operator' | 'gateway' | 'drain' | 'api';
import { evictUnreferenced, scanFiles } from './core/recordevict';
import { RecordStore } from './persist/recordstore';
import { BanStore, banWords } from './persist/banstore';
import { avatarStateBody, charGlobal, dropRaiseCauses, gainsBefore, newLife, pushAvatarsToPeer, sendAvatarRefresh, setRepairTalkProbe, recentlyLeft, sendEffectsToPeer, spendLeft, stampItemStates, vampireChanged } from './core/playerstate';
import { outsideKills } from './core/comeback';
import { MAX_STOLEN, UNSTOLEN_GRACE_MS, type StolenEntry } from './core/stolen';
import type { StateCtx } from './core/playerstate';
import { WorldState, absGameHours } from './core/worldstate';
import { Combat } from './core/combat';
import { PARTY_CREDIT_AFK_MS, Quests, presentForCredit } from './core/quests';
import { clockOffsetHours, ownHours } from './core/worldtime';
import { KillEffects } from './core/killeffects';
import { beat, guardedImmediate, guardedInterval, guardedTimeout } from './core/beat';
import { RecentBlows } from './core/blows';
import { Social, socialTuning, loadWireSecret } from './core/social';
import { CombatLinger } from './core/combatlinger';
import { DeathScenes } from './core/deathscene';
import { BACK_INSIDE_MS, InsideBefore, WorldLine } from './core/worldline';
import { LoopHold, WINDOW_MS as HOLD_WINDOW_MS } from './core/loophold';
import { SimHold, type RegionSpeed } from './core/simhold';
import { PeerQuarantine } from './core/peerquarantine';
import { PeerGuard } from './core/peerguard';
import { SocialStore, fellowshipScope } from './core/socialstore';
import { FactionChannels, factionScope } from './core/factionchat';
import { Trades, TradeLedger, AWAY_GRACE_MS } from './core/trade';
import { forgivenLines } from './core/lines';
import { OwnPairs, PvpPairsTable, PVP_POLICY_EVENT, partyTable, pvpRule } from './core/pvp-pairs';
import { StoryLicenceRows } from './core/storylicence';
import { PvpConsent } from './core/pvp-consent';
import { Company } from './core/company';
import { BusyFlags } from './core/busy';
import { Downed, discardDownedFile } from './core/downed';
import { Protection } from './core/protection';
import { StoryMovies } from './core/storymovie';
import { ArrivalShield } from './core/arrivalshield';
import { DeathWait, RESPAWN_DELAY_DEFAULT_SEC } from './core/deathwait';
import { Stuck } from './core/stuck';
import { questPlaceEntry, QuestPlaceReturn } from './core/questplace';
import { OwnWater } from './core/ownwater'; // OT3-943
import { Mail } from './core/mail'; // OT3-650
import { MailStore } from './persist/mailstore';
import { respawnAgain, respawnDowned, respawnNow, nearestShrine } from './plugins/builtin/respawn';
import { Titles } from './core/titles';
import { HelperRewards } from './core/helperrewards';
import { GOLD_ID, hintGold, wealthSummary, type GoldSource } from './core/economy';
import { refusals } from './core/refusals';
import { EconStats, sqliteEconSource, TICK_MS as ECON_TICK_MS } from './core/econstats';
import { itemSources } from './core/itemsource';
import { departures, DEPARTURE_MS } from './core/departures';
import { ledgerOfOthers, spendDeclaredAhead, notePaidAhead, spendPaidAhead, reportedEarly } from './core/takesinflight';
import { cureCheck, customEffects } from './core/curecheck';
import { blessings } from './core/blessings';
import { statRaises } from './core/statraises';
import { dialogueSales } from './core/dialoguesales';
import { progressCheck } from './core/progresscheck';
import { castCheck } from './core/castcheck';
import { clansAgainst } from './core/clanout'; // finding 982
import { CATTLE_SCRIPT, mayFeed } from './core/cattle'; // finding 1262
import { serverWhisper } from './core/chat';
import { Binding, questOpen, questState } from './core/binding';
import { QuestLoot } from './core/questloot';
import { AdminAudit, LoginLog } from './core/admin-audit';
import { parseCommandLine } from './core/cmdline';
import { QuestEffects } from './core/quest-effects';
import { Schedule } from './core/schedule';
import type { JsLike } from './proto/lser';
import { WorldM7 } from './core/m7';
import { Roster, type Player } from './core/players';
import { dropStateOf } from './core/dropstate';
import { checkRecordStates, creditStates, fitRecordStates, pickNamed, statefulStacks, takeNamed, type NamedStack } from './core/containerstates';
import { pickedSoulBack, pickedSoulsLeft, takePickedSoul } from './core/pickedsouls';
import { declaredLeftStates, parkLeftStates, spendDeclaredLeft, takeRestored, unrestore } from './core/leftstates';
import { noteUnpaidFee, unpaidFee } from './core/feepair';
import { ContentGate, EngineGate } from './core/manifest';
import type { ChatContext } from './core/chat';
import { Moderation, reportView } from './core/moderation';
import { Admin, ADMIN_COMMANDS, dashboardRank, isMotdClear, operatorRank, sendTeleport } from './core/admin';
import { ResumeStore } from './core/resume';
import { broadcastChat, hasWritten, operatorLine, serverLine, makeChatFilter, replayWindow, noviceEligible, type ChatMessageBody } from './core/chat';
import { HookBus, TICK_MS } from './plugins/loader';
import type { PluginApi } from './plugins/api';
import { MoveBroadcaster, interestFromLimits } from './core/movement';
import { configureAuthority, setOnSilentPeer, noteAnchorsChanged } from './core/authority';
import { banDetail, believedTown, Connection, tellSimReady, type ServerCtx } from './net/connection';
import { attachWss } from './net/ws';
import { createHttpServer, configureProxyTrust, gateAdmin, type HttpRoute } from './net/http';
import { OidcService } from './auth/oidc';
import { IdentityStore, LoginTicketStore, SessionIndex } from './auth/identities';
import { createAuthRoutes } from './auth/routes';
import { ensureInviteCode, inviteRequired } from './auth/invite';
import { ensureVanillaManifest } from './data/vanilla-manifest';
import { Locker, loadVanillaManifest } from './data/locker';
import { lockerStorageFrom, blobRoutes, FsStorage, lockerPublicBase, requestBase } from './data/fsstorage';
import { trimPeerLog } from './core/peerlog';
import { startMinuteLine } from './core/minuteline';
import { mwDataRoutes } from './net/mwdata-routes';
import { playOrderDir } from './net/play-order';
import { createSysInfo } from './net/admin/sysinfo';
/** Just the parts of the storage backend the saves API needs. */
type SaveStorageLike = {
  presignGet(k: string): Promise<string>;
  presignPut(k: string, n: number): Promise<string>;
  objectSize?(k: string): Promise<number | undefined>;
};
import { presentMods, readModDoc, resolveMods, setAllowLuaMods } from './core/mods';
import { eraseSaves } from './data/save-routes';
import { lockerRoutes, esmOwnerGate, hostedFilesGrant } from './data/locker-routes';
import { LockerSessionStore, AdminSessionStore } from './auth/identities';
import { IpConnTracker, IpRateLimiter } from './net/ratelimit';
import { disconnectMsg } from './proto/session';
import { log, logHistory } from './log';
import { fanOut } from './proto/fanout';
import { startTestBots } from './dev/testbots';
import { metrics } from './metrics';
import { SimPeerSupervisor, type Spawner } from './core/simpeer';
import { CombatStats } from './core/combatstats';
import { parseCliffStand, packageLabel } from './core/cliffstands';
import { SkyFall, SKYFALL_ACTOR, SKYFALL_CELL, SKYFALL_PLATFORM } from './core/skyfall';
import { SimHealth } from './core/simhealth';
import { SimAdmission, SIM_ADMIT_DEFAULTS, ValveWaiters, projectHeld, footprint } from './core/simadmit';
import { SlowPeerPolicy, SLOW_RECENT_MS } from './core/slowpeer';
import { PeerLoad } from './peers/peerload';
import { RegionMap, partitionAnchors, AnchorSender, ringCells, type AnchorPlayer, type CellOwnership } from './peers/regions';
import { RemotePeers } from './peers/remotepeer';
import { ClusterMap, isSpareKey, spareKey, type ClusterAction, type ClusterStats } from './peers/cluster';
import { parseExterior, isChargenCell, isChargenArea, CHARGEN_EXTERIORS, cellsAround as cellsNextTo, cellsVisible } from './core/movement';
import { PhaseIndex, setFact, clearFact, canonical, MAX_FACTS_PER_CELL, MAX_FACT_CELLS, type CellFacts, type Fact } from './phase/facts';
import { FactAdmin } from './phase/factadmin';
import { PhaseCapture } from './phase/capture';
import { EffectCheck } from './phase/effectcheck';
import { gatedEnableRefs, lowerJournal, missedGatedEnables, missedStageActs, missedStageEnables, stageActRefs, stageEnableRefs, standingPastEnd, startedGatedEnables } from './phase/stageenable';
import { memberReplay, withoutMenuWaits, mirrorDelta, mirrorFor, type ViewMirrorDeps } from './phase/viewmirror';
import { objRefToJs, parseRefKey } from './proto/ref';
import { PhaseBudget } from './phase/budget';
import { PhaseForks, defaultForkSharers, type ForkPlayer } from './phase/fork';
import { MovedIndex, crossCell, hereRow, placedHere, placeOf, refileMoves, stands, touchedDestinations } from './phase/relocate';
import { itemsOf, laid, layer, samePlace, walked, withItems, without } from './phase/layers';
import { MAX_VARIANTS_PER_CELL, MAX_WALK_VARIANTS, type VariantDeath } from './phase/variants';
import { EscortForks, type EscortWait } from './phase/escort';
import { WalkTold } from './phase/walktold';
import { FollowerPacks, laidOnBody } from './phase/followerpack';
import { LENT_UNTIL_HOURS, RespawnDead, krishNeeded } from './phase/respawndead';
import { COMEBACKS, StagesBack, ownHand, rises, type Tale } from './phase/comeback';
import { soakFactsSource } from './phase/soakfacts';

export interface PhaseFacts {
  set(charId: string, cellKey: string, refKey: string, fact: Fact): boolean;
  clear(charId: string, cellKey: string, refKey: string): boolean;
}
import { avatarPhaseEvent } from './phase/peertags';
import { RetagBurst } from './phase/retagburst';
import { PartyPhase, SHIFT_DIFF_CAP, partyAround, type Shift } from './phase/partyphase';
import { RecentKills } from './phase/recentkills'; // finding 2201
import { worldMapFor } from './core/worldmap';
import { storyConflictOf } from './core/scriptorders';
import { CalledOutFights } from './core/calledout';
import { noteMade } from './core/scriptmade';
import { LeftDead } from './core/leftdead';
import { WalkOrders } from './core/walkorders';
import { HandOvers } from './core/handovers';
import { DeathWeakens, WEAKEN_SCRIPT, weakenCarriers } from './core/deathweakens';
/** OT3-902: a blow this recent makes a character a fighter of the shared actor (the peer reports
 *  ActorFought at most once a minute per player and actor). */
const ORDER_FIGHT_MS = DeathWeakens.FIGHT_MS;
import { detectGameData, findPeerBinary, gameDataDir, buildPeerCfg, buildPeerSettings, hashContentFiles, type GameData } from './core/gamedata';

// [rules] timeSkip="owner": the one world has no owning player, so moving the shared clock is a
// staff power (OT3-53). 2 = admin.
const TIME_SKIP_RANK = 2;
// OT3-1063 (sp-with-friends 007): how long an item that left the pack (a scroll read, the last of
// its kind) still sources the spell hits it cast: a bolt's flight plus a slow declaration.
const RECENT_USE_SOURCE_MS = 10_000;
const CRASH_BACK_MS = 15 * 60_000; // finding 1564: started again within that time, it is still the same evening
/** OT3-1063 finding 410: how long a graceful stop waits for the sim peers' fresh snapshots. */
const SIM_FREEZE_AT_STOP_MS = 1_500;

// The version is in ./version (shared with the multiplayer server); re-exported so
// existing importers keep working.
export { VERSION };

// Compose extra HTTP route handlers into one: try each in order, first to claim wins.
// createHttpServer/createAuthRoutes take a single `also` hook, and we have two (admin +
// locker), so fold them here rather than threading a list through every caller.
function chainRoutes(...routes: HttpRoute[]): HttpRoute {
  return async (req, res, url) => {
    for (const r of routes) { if (await r(req, res, url)) return true; }
    return false;
  };
}


export interface StartOptions {
  /**
   * In-process callers only (the test suite). false = do not refuse to boot without game
   * data, a peer binary and a server password. NOT a config key and NOT an env var, so a
   * real deployment cannot reach it: production always runs its own simulation or refuses
   * to start. A server built with false has no sim peer, so its cells have no holder.
   */
  requireGameData?: boolean;
  /** Where the served game client lives, for the engine update button. Tests inject a tmp
   *  dir; the docker layout is auto-detected at /client. */
  clientDir?: string;
  dataDir: string;
  port: number;
  host?: string;
  // F1/F3: state that must be the SAME for a player across every world — accounts, SSO
  // identities, friends/party/presence, and bans. Defaults to dataDir, so a single-world
  // self-hoster is completely unaffected and existing data dirs keep working in place.
  // Under the F3 gateway every world is pointed at one shared dir, which is what makes
  // "log in once, see your friends wherever they are, a ban means banned" true.
  //
  // What deliberately does NOT move: cells and custom records stay PER WORLD. Character
  // docs DO live in the shared dir (character slots: one character follows its player
  // across worlds; only positions inside the doc are world-scoped) — the dupe firewall is
  // the public world's economy rules, not per-world inventories.
  sharedDir?: string;
  // World identity/authorization, normally injected by the gateway via OMW_WORLD_* env;
  // options take precedence so tests can run several differently-shaped worlds in one
  // process without fighting over process.env.
  worldId?: string;
  presenceMs?: number; // social heartbeat period (tests shorten it)
  configOverride?: DeepPartial<Config>; // tests
  /** In-process callers only (the test suite): how a sim peer process is started. Lets a test
   *  stand two region peers up as its own sockets (OT3-204). Never a config key. */
  simPeerSpawner?: Spawner;
  /** OT3-278 tests: replaces the SIGTERM the last-resort outage exit sends itself. */
  onSimOutageExit?: () => void;
}

export interface RunningServer {
  port: number;
  config: Config;
  // The same surface plugins get. Exposed so an embedder (and the test suite) can drive
  // world actions without loading a plugin.
  api: PluginApi;
  /** Account store, so tests can seed players without going through the wire protocol. */
  accounts: AccountStore;
  /** Character docs (tests: OT3-503 drives a fenced write through it). */
  playerStore: PlayerStore;
  /** OT3-503: this world's layer lease guard; undefined unless [gateway.layers] is on. */
  layerGuard?: LayerGuard;
  /** OT3-503 slice 7: this layer's hub cell guard; undefined unless layers are on with hubCells. */
  hubGuard?: HubCellGuard;
  /** OT3-503 slice 3: move an account's sessions to another layer (flush, move the lease,
   *  SessionRedirect). False (nothing done) with layers off, an unrouted target, nobody here,
   *  a character in creation, or a flush that did not land. */
  layerHandoff(accountKey: string, target: string, reason?: string, trigger?: LayerTrigger): boolean;
  /** OT3-503 slice 3: hand every player here to `target` (an operator drain); how many moved. */
  layerDrain(target: string, reason?: string): number;
  /** The operator command gate and the roster it acts on. The dashboard is the only door in
   *  production; the test suite goes through the gate directly, as the dashboard does. */
  admin: Admin;
  roster: Roster;
  /** OT3-322: the parked resume tickets (tests read size()). */
  resume: ResumeStore;
  /** Finding 1026: newcomers wait while the loop is behind (tests feed it). */
  loopHold: LoopHold;
  simHold: SimHold;
  insideBefore: InsideBefore; // finding 2780
  simSpeeds: (now?: number) => RegionSpeed[];
  /** The world's cell state; its phase hooks (OT3-206/207) are wired from `phases` (OT3-263); tests may override them. */
  world: WorldState;
  /** What the content scan decided at boot, including the operator's saved load order. */
  gameData: GameData;
  /** OT3-263: the active-phase index behind world.phaseOverlays / playerPhaseKey. */
  phases: PhaseIndex;
  /** OT3-263: record / forget a character's world fact (the API P3 gameplay writes through). */
  phaseFacts: PhaseFacts;
  /** OT3-265: quest effects on phase-relevant refs -> the causer's facts. */
  phaseCapture: PhaseCapture;
  /** Parties, invites and the OT3-84 phase anchor. */
  social: Social;
  /** OT3-273: whose world each player sees (party anchor / stronghold host / own). */
  partyPhase: PartyPhase;
  recentKills: RecentKills;
  /** OT3-269: fights forked into the attacker's phase. */
  forks: PhaseForks;
  /** OT3-271: escorts of phase-relevant NPCs forked into the escort's phase. */
  escorts: EscortForks;
  /** Quests and dialogue locks (tests: OT3-780 sets contentGuard). */
  quests: Quests;
  flush(): Promise<void>;
  close(): Promise<void>;
}

/** Finding 1445: what an honest page is refused for when it says again, from where it stands by now, what it did on a dead line. */
/** Finding 2467: whose old records are healed at the login (homeMoves): people for whom test/movedpeople2467.test.ts shows it on a record the
 *  live version of 9 December wrote itself. Everybody else's stays as it is. */
const HEALED_MOVES = new Set(['korst wind-eye', 'carnius magius', 'fons beren', 'sunel hlas', 'goval ralen', 'marena gilnith', 'karrod',
  'mehra milo', 'garding', 'brallion']);
const REPLAY_NOTES = new Set(['follow_claim', 'object_reach', 'ref_cell', 'unowned_drop', 'unowned_put', 'actor_ref']);

export async function startServer(opts: StartOptions): Promise<RunningServer> {
  mkdirSync(opts.dataDir, { recursive: true });
  const sharedDir = opts.sharedDir ?? opts.dataDir;
  if (sharedDir !== opts.dataDir) mkdirSync(sharedDir, { recursive: true });
  // F3: a gateway-spawned world has an empty data dir, so the operator's config + game data
  // both live in the SHARED dir. loadConfig merges shared/config.toml; gamedata is resolved
  // from the shared dir too (below) so 500MB of Morrowind is not copied per world.
  const config = loadConfig(opts.dataDir, opts.configOverride, sharedDir);
  assertMultiplayer(config);
  // OT3-700: a standalone invite-only server with no code generates one. Under the gateway
  // (a separate shared dir) the gateway did it before spawning this world.
  if (sharedDir === opts.dataDir) ensureInviteCode(opts.dataDir, config);
  // OT3-278: who the client is behind several proxies (net/http.ts clientIp).
  configureProxyTrust(config.limits);
  // OT3-278: the harness's triage lines (core/triage.ts) stay at debug on a real server.
  setTriageDiagnostics(config.login.allowHarnessAuth || config.limits.harness);
  // Read live by core/authority.ts, which WorldState builds without ever seeing the config.
  configureAuthority({
    reviewMs: config.authority.reviewSec * 1000,
    actorSilenceMs: config.authority.actorSilenceSec * 1000,
  });
  const accounts = new AccountStore(sharedDir);
  // Character docs live in the SHARED dir so a character follows its player across worlds;
  // positions inside the doc are scoped by world id.
  const worldId = opts.worldId ?? process.env.OMW_WORLD_ID ?? 'default';
  // Background writes still in flight. close() drains these BEFORE shutting the stores, so a
  // fire-and-forget write can never land on a closed database — which both throws an unhandled
  // rejection and LOSES the write. ChargenComplete is the one that hurts: the flag it sets is
  // what the shared world's "has this character been created" gate reads, so a player who
  // finishes creation exactly as the server restarts is left unable to join the public world
  // with nothing on screen explaining why. Self-pruning, so it cannot grow without bound.
  const inFlight = new Set<Promise<unknown>>();
  const track = (p: Promise<unknown>): void => {
    inFlight.add(p);
    void p.catch(() => undefined).finally(() => inFlight.delete(p));
  };
  const playerStore = new PlayerStore(sharedDir, worldId);
  playerStore.setProgressFlushMs(config.persist.progressFlushMs);
  // OT3-503 slice 2: with [gateway.layers] on, this world is one layer and holds the account
  // lease of everyone it plays (admit, renew on the presence beat, fence every character write).
  // Off (the default): no lease store is opened and PlayerStore writes as before.
  const layerLeases = config.gateway.layers?.enabled ? new LeaseStore(sharedDir) : undefined;
  const isRoutedLayer = (id: string): boolean => {
    const i = layerIndex(id);
    return i !== undefined && i < (config.gateway.layers?.maxLayers ?? 1);
  };
  const routedLayers = (): string[] => Array.from({ length: config.gateway.layers?.maxLayers ?? 1 }, (_, i) => layerId(i));
  /** OT3-503 slice 4: the layer an account's live lease names, when it is another routed one. */
  const otherLayerOf = (accountKey: string): string | undefined => {
    const l = layerLeases?.holder('account', accountKey)?.owner;
    return l !== undefined && l !== worldId && isRoutedLayer(l) ? l : undefined;
  };
  const layerGuard = layerLeases ? new LayerGuard({
    leases: layerLeases, layer: worldId, ttlMs: config.gateway.layers!.leaseSec * 1000,
    // The roster first (every online character; no disk read); characterOwner scans the
    // accounts table and is only reached for an offline character (the guard caches it).
    accountOfChar: (charId) => roster.activeForChar(charId)?.accountKey ?? accounts.characterOwner(charId)?.key,
  }) : undefined;
  if (layerGuard) {
    // OT3-503 slice 5: this layer's share of [simPeer] cpuCores (every layer process reads the
    // same list; unsplit, N layers would pin their peers onto the same cores).
    const split = layerCores(config.simPeer.cpuCores, layerIndex(worldId) ?? 0, config.gateway.layers!.maxLayers);
    if (split !== undefined) config.simPeer.cpuCores = split;
    playerStore.setWriteFence((charId) => layerGuard.mayWrite(charId));
    log('info', 'layers.world_guard', { layer: worldId, leaseSec: config.gateway.layers!.leaseSec });
  }
  const cellStore = new CellStore(opts.dataDir, true);
  // OT3-503 slice 7: hub overflow copies. Only with layers on AND [gateway.layers] hubCells set:
  // each hub cell is one shared doc, written by the layer holding its 'cell' lease; this layer
  // serves the others as read-mostly copies. Off: no gate, every cell is this world's own.
  const hubGuard = layerLeases && config.gateway.layers!.hubCells.length > 0 ? new HubCellGuard({
    leases: layerLeases, layer: worldId, hubCells: config.gateway.layers!.hubCells,
    ttlMs: config.gateway.layers!.leaseSec * 1000,
  }) : undefined;
  if (hubGuard) {
    cellStore.setCellGate(hubGuard);
    log('info', 'hubs.on', { layer: worldId, cells: config.gateway.layers!.hubCells.length, softCap: config.gateway.layers!.hubSoftCap });
  }
  cellStore.setCharacterIdle(config.persist.viewIdleDays > 0 ? (charId) => playerStore.idleSince(charId, config.persist.viewIdleDays) : undefined); // OT3-399
  cellStore.setCharacterGone((charId) => playerStore.isErased(charId)); // OT3-278: an erased character's pickups and copies go
  // OT3-278: cell + character writes that must land together; a crash's leftovers replay first.
  const atomic = new Atomic(playerStore, cellStore);
  { const n = atomic.replay(); if (n) log('warn', 'persist.intents_replayed', { intents: n }); }
  // SHARED, not per world (backlog 315): the player doc carries custom-record ids across
  // worlds, so the registry that mints them must be one per deployment.
  const recordStore = new RecordStore(sharedDir);
  const bans = new BanStore(sharedDir);
  // Phase B: the identity index must be complete before the listener opens too — a missed
  // (iss,sub) entry would hand a returning player a brand new empty account.
  const identities = new IdentityStore(sharedDir);
  // File-backed on the shared dir: the gateway front door mints the SSO ticket, and THIS
  // (a different world process) must be able to claim it. Same dir = same tickets.
  const tickets = new LoginTicketStore(15 * 60_000, sharedDir);
  const sessions = new SessionIndex();
  const oidc = new OidcService(config.auth);
  await cellStore.ready(); // netId ceiling must be loaded before any spawn
  // THE PLAYED MARKER (backlog 322). The gateway's never-joined reaper discards a world
  // directory nobody ever played in; it used to test world/world.db, which the sqlite
  // constructor above creates the moment a world boots, so it never fired. The marker is
  // written on the first HUMAN join (onPlayerJoined) -- and backfilled here for a world
  // played before the marker existed, so a revival is never mistaken for a fresh spawn.
  const playedMarker = join(opts.dataDir, '.played');
  const markPlayed = (): void => {
    if (existsSync(playedMarker)) return;
    try { writeFileSync(playedMarker, ''); }
    catch (err) { log('warn', 'world.played_marker_failed', { error: String(err) }); }
  };
  if (cellStore.cellsWithDeltas().length > 0) markPlayed();
  await recordStore.ready(); // custom-record ids must not restart from 1 after a reboot
  const roster = new Roster();
  // M8: /motd rewrites this at runtime; SessionWelcome and the motd plugin read it here.
  let motd = config.server.motd;
  const resume = new ResumeStore(config.login.resumeWindowSec);
  // Tickets the previous process parked at a graceful shutdown (ResumeStore.save), read once.
  const resumeFile = join(opts.dataDir, 'resume-tickets.json');
  { const n = resume.load(resumeFile); if (n > 0) log('info', 'resume.restored', { tickets: n }); }
  const interest = interestFromLimits(config.limits);
  const world = new WorldState(roster, cellStore, interest);
  if (hubGuard) world.cellCopy = (cellKey) => hubGuard.isCopy(cellKey); // OT3-503 slice 7
  // Phase 4: scripted-spawn replay + the unstick tool. Built early because both the admin
  // command surface and the connection's cell-entry path need it.
  const questRepair = new QuestRepair({ roster, players: playerStore });
  // Phase 3/4 content classification (quest items, unique actors, notable items). Loaded
  // from the SHARED dir so every world in a deployment classifies identically; missing =
  // vanilla defaults, never a boot failure.
  // OT3-164: the image build writes the scanner's tables to ./phase-tables (Dockerfile).
  // OT3-278 (tables): OMW_PHASE_TABLES, else a set regenerated for the load order, else the image's.
  const phaseTablesDir = resolveTablesDir(sharedDir);
  let tablesStatus: () => Record<string, unknown> = () => ({ dir: phaseTablesDir });
  let tablesListNow: () => { name: string; path: string }[] = () => [];
  const contentTable = await ContentTable.load(sharedDir, phaseTablesDir, { personalDayCounters: config.sharing.personalDayCounters }); // OT3-777
  // OT3-304: the deploy profile check (src/configcheck.ts) as one summary line; changes nothing.
  // OT3-638: with how many dashboard owners still sign in to /admin on a password alone.
  logProfileCheck(config, log, phaseTablesDir, ownersWithoutTotp(accounts, sharedDir));
  // OT3-450: a new character may not take the full name of one of the world's people.
  log('info', 'content_table.reserved_npc_names', { names: setReservedNpcNames(contentTable.npcNames) });
  world.setQuestItems(contentTable.questItems, contentTable.keyItems, contentTable.soldKept);
  world.questItemsCarriedBy = (rid) => contentTable.questItemsCarriedBy(rid); // integration: ActorStripLoot keep order
  world.setStashes((cellKey, refKey) => contentTable.isStash(cellKey, refKey), // OT3-179
    // OT3-716: a guild member stash takes puts from the faction's members (content rank or above).
    (p, cellKey, refKey) => guildStashMember(contentTable.guildStash(cellKey, refKey), playerStore.getCached(p.charId)?.factions));
  world.contentLock = (cellKey, refKey) => contentTable.phaseLock(cellKey, refKey); // OT3-272
  world.contentLockLevel = (cellKey, refKey) => contentTable.phaseLockLevel(cellKey, refKey); // finding 1185
  world.contentRefId = (cellKey, refKey) => contentTable.phaseRefId(cellKey, refKey); // OT3-314
  world.contentRefSoul = (refKey) => contentTable.refSoul(refKey); // OT3-974
  world.contentDearRef = (refKey) => contentTable.dearRef(refKey); // finding 2511
  world.keptClick = (refKey) => contentTable.keptClick(refKey); // finding 2411
  world.keptClickOf = (recordId) => contentTable.keptClickOf(recordId); // finding 2412
  world.stageAt = (charId, quest) => { // finding 2412
    for (const [q, i] of Object.entries(playerStore.getCached(charId)?.journal ?? {})) if (q.toLowerCase() === quest) return i;
    return 0;
  };
  // ECONOMY FIX 4: a player-made item is named by its server record id (mp_<kind>_<n>), which no
  // content file lists: with an `items` whitelist in content-table.json every brewed potion and
  // enchanted ring was dropped from the declaration (inventory_unknown_record) and lost on relog.
  // A record this world's RecordStore minted is as known as a content id.
  const knownItem = (id: string): boolean => contentTable.isKnownItem(id)
    || (/^mp_[a-z]+_\d+$/i.test(id) && recordStore.get(id.toLowerCase()) !== undefined);
  world.isKnownItem = (id) => knownItem(id); // OT3-314
  world.itemMax = (id) => contentTable.itemMax(id); // OT3-972: a named stack's fresh figures
  // OT3-585: what a sold item is worth: the content record's value, or the one a record this
  // world minted carries (a brewed potion, an enchanted item; bounded at creation, recordschema.ts).
  world.itemValue = (id) => contentTable.itemValue(id) ?? (/^mp_[a-z]+_\d+$/i.test(id)
    ? ((v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined))((recordStore.get(id.toLowerCase())?.data as { value?: unknown } | undefined)?.value)
    : undefined);
  world.privateScriptSpawns = config.sharing.privateScriptSpawns; // OT3-278
  // Finding 271 (scenario s1684): a harness seam to reach the private-spawn TTL sweep in seconds,
  // not 15 minutes. Never set in production; 10 s at least.
  { const ttl = Number(process.env['OMW_PRIVATE_SPAWN_TTL_MS']); if (Number.isFinite(ttl) && ttl >= 10_000) WorldState.PRIVATE_SPAWN_TTL_MS = ttl; }
  world.moveScripts = () => contentTable.moveScripts; // OT3-278 (wire F2)
  world.contentRefPos = (cellKey, refKey) => contentTable.refPosition(cellKey, refKey); // OT3-278 (wire F3)
  world.contentRefCell = (refKey) => contentTable.refCell(refKey); // OT3-566
  world.contentActorCell = (refKey) => contentTable.actorHome(refKey); // OT3-1063 (finding 048)
  world.movedInFrom = (cellKey, refKey) => contentTable.movedInFrom(cellKey, refKey); // finding 2467
  world.evidenceChest = (cellKey, refKey) => contentTable.isEvidenceChest(cellKey, refKey); // OT3-574
  world.wasStolen = (player, itemId) => { // OT3-574: the registry (OT3-505), or a mark just dropped
    const lc = itemId.toLowerCase();
    const marks = playerStore.getCached(player.charId)?.stolen;
    if (marks?.some((e) => e.item.toLowerCase() === lc)) return true;
    // Finding 1957: a full list names only some of it. What is filed still comes off the character's own pack into their own chest.
    if ((marks?.length ?? 0) >= MAX_STOLEN || Date.now() - (player.stolenFullAt ?? -Infinity) <= UNSTOLEN_GRACE_MS) return true;
    const at = player.unstolenAt?.get(lc);
    return at !== undefined && Date.now() - at <= UNSTOLEN_GRACE_MS;
  };
  world.contentOrganic = (cellKey, refKey) => contentTable.refOrganic(cellKey, refKey); // OT3-585
  world.contentContainer = (cellKey, refKey) => contentTable.refContainer(cellKey, refKey); // finding 655
  world.simExpected = () => config.simPeer.enabled; // finding 656
  world.contentRefsKnown = () => contentTable.refPositionCells > 0; // finding 656
  world.organicRoll = (cellKey, refKey, p, claim) => { // OT3-1607 (finding 137): vanilla rolls a plant at each regrowth
    const entries = contentTable.organicEntries(cellKey, refKey);
    if (!entries || !contentTable.organicLoot) return undefined;
    const shown = claimedRoll(entries, contentTable.organicLoot.lists, claim ?? []); // finding 451
    if (shown) return shown;
    const level = playerStore.getCached(p.charId)?.stats?.level;
    return rollContainer(entries, contentTable.organicLoot.lists, typeof level === 'number' && level > 0 ? level : 1, Math.random);
  };
  // OT3-1608 (finding 138): a merchant's levelled restock is rolled again, as vanilla's restock.
  world.merchantLevEntries = (cellKey, refKey) => contentTable.merchantLevEntries(cellKey, refKey);
  world.seedLevStock = (origin, entries) => contentTable.organicLoot ? seedLevStock(origin, entries, contentTable.organicLoot.lists) : undefined;
  world.restockLevRoll = (cont, p) => {
    if (!cont.levStock || !contentTable.organicLoot) return 0;
    const level = playerStore.getCached(p.charId)?.stats?.level;
    return restockLevelled(cont.items, cont.origin, cont.levStock, contentTable.organicLoot.lists, typeof level === 'number' && level > 0 ? level : 1, Math.random);
  };
  world.reachCheck = config.limits.reachCheck;
  world.acceptScriptOrders = config.sharing.scriptClasses === true; // OT3-561
  world.positionClaimCheck = config.limits.positionClaimCheck;
  // Finding 1570: with the class table on the peer runs no client-class script, so nobody reports these Disables (OT3-794).
  if (config.sharing.scriptClasses) cellStore.setSelfHidden((cellKey) => contentTable.selfHiddenRefs(cellKey), (cellKey, refKey) => contentTable.selfHiddenElsewhere(cellKey, refKey));
  cellStore.setLeftoverHide((cellKey, refKey) => contentTable.hidesAfterTalk(cellKey, refKey)); // finding 941
  // OT3-278: the tables' c: keys index the scanner's files, the wire's the world's content list.
  world.onContentList = (names) => { if (contentTable.adoptContentList(names)) cellStore.selfHiddenKeyed(); };
  // OT3-322 (M5): a player's list may re-key the tables only if it is the scan's own plugin order.
  const PLUGIN = /\.(esm|esp|omwgame|omwaddon)$/i;
  const plugins = (names: readonly string[]) => names.filter((n) => PLUGIN.test(n)).map((n) => n.toLowerCase());
  world.phaseListMatchesScan = (names) => {
    const order = contentTable.scanOrder;
    if (!order) return false;
    const a = plugins(order), b = plugins(names);
    return a.length > 0 && a.length === b.length && a.every((n, i) => n === b[i]);
  };
  world.contentListAdoptedFor = () => contentTable.contentListAdopted;
  { const last = cellStore.contentList(); if (last?.length) { contentTable.adoptContentList(last); playerStore.adoptContentList(last, last); playerStore.warnMiskeyedFacts(last); } }
  // OT3-178: the party standing in the looter's cell shares a notable item's trade window.
  const binding = new Binding(contentTable.questItems, contentTable.notableItems, Date.now, {
    get: (charId) => playerStore.getCached(charId)?.lootWindows,
    set: (charId, w) => playerStore.update(charId, (doc) => { doc.lootWindows = w; }),
  }, contentTable.rewardArtifacts, config.economy.bindHandedOut ? { items: contentTable.handedOut, // finding 791
    open: (charId, quests) => questOpen(playerStore.getCached(charId), quests, (q, i) => contentTable.effectTables?.questFinishing?.get(q)?.has(i) === true),
    held: (charId, id) => (playerStore.getCached(charId)?.inventory ?? []).reduce((n, i) => n + (i.id.toLowerCase() === id ? i.n : 0), 0) } : undefined, { quests: contentTable.boundQuests, never: new Set(DEFAULT_REWARD_ARTIFACTS), value: (id) => contentTable.itemValue(id), // finding 3853
    state: (charId, q) => questState(playerStore.getCached(charId), q, (quest, i) => contentTable.effectTables?.questFinishing?.get(quest)?.has(i) === true) });
  // Finding 105: the party standing WITH the looter (partyNear), not only in their cellKey.
  world.setBinding(binding, (p) => partyAround(p, socialStore.partyOf(p.accountKey)?.members ?? [], (a) => roster.activeForAccount(a))
    .map((m) => m.charId));
  world.setCharacterKills({
    bump: (charId, refId) => {
      let n = 0;
      // OT3-1701 (finding 251): 'soon' like every one-shot (OT3-278). The death comes from the sim
      // peer, so no client oseq write carries this doc; 'debounced' (10 s) lost the count to a crash.
      playerStore.update(charId, (doc) => { n = ((doc.kills ??= {})[refId] ?? 0) + 1; doc.kills[refId] = n; }, 'soon');
      return n;
    },
    all: (charId) => Object.entries(playerStore.getCached(charId)?.kills ?? {}),
  });
  world.diesOnce = (id) => contentTable.killedOnce.has(id.toLowerCase()); // finding 2596
  world.farCalm = (charId, recordId, fight) => { // OT3-1063 finding 620
    playerStore.update(charId, (doc) => { (doc.calms ??= {})[recordId] = fight; }, 'soon'); // bounded by the content's own lines (81 in retail)
    pushCalms(); // finding 1434: now, not at the next beat: the player may be at the actor's door in two seconds
  };
  world.spawnAsks = { // finding 2528
    all: (charId) => playerStore.getCached(charId)?.spawnAsks,
    set: (charId, asks) => playerStore.update(charId, (doc) => { if (asks.length > 0) doc.spawnAsks = asks; else delete doc.spawnAsks; }, 'soon'),
  };
  world.owedSpawns = { // OT3-1063 finding 481
    // Finding 2546: or somebody sent to a player who has not said his words yet (Lucan Ostorius's second self): his sender's script asks once.
    needed: (recordId) => contentTable.hasKillStage(recordId) || contentTable.attackWordsOver(recordId, undefined) !== undefined,
    // Finding 2119: a friend's assassin, whom they helped to kill, is not the one sent to them: that one's death has written its stage.
    killed: (charId, recordId) => !deathScenes.spawnOpen(charId, recordId) && (!dreamDeath(recordId) || dreamDeathRead(charId, recordId))
      && Object.entries(playerStore.getCached(charId)?.kills ?? {}).some(([k, n]) => n > 0 && k.toLowerCase() === recordId)
      || (!contentTable.hasKillStage(recordId) && contentTable.attackWordsOver(recordId, playerStore.getCached(charId)?.journal) === true),
    unread: (charId, recordId) => deathScenes.spawnUnread(charId, recordId), // finding 1432
    all: (charId) => playerStore.getCached(charId)?.owedSpawns,
    set: (charId, recordId, at) => playerStore.update(charId, (doc) => {
      if (at) { (doc.owedSpawns ??= {})[recordId] = at; return; }
      if (!doc.owedSpawns) return;
      delete doc.owedSpawns[recordId];
      if (Object.keys(doc.owedSpawns).length === 0) delete doc.owedSpawns;
    }, 'soon'),
  };
  world.setEconomyRules({
    uniqueActors: contentTable.uniqueActors,
    noDrop: config.economy.noDrop,
  });
  const startedAt = Date.now();
  // Rates are measured between calls, so this must outlive a single request. The data dir is
  // the disk the operator actually cares about: it holds the game files, the locker and the
  // saves, and it is the one that fills up.
  const sysInfo = createSysInfo(sharedDir);
  // At flush time the store pulls the freshest position from the live session, so pose
  // updates never need to dirty the doc.
  playerStore.setLivePositionProvider((key) => {
    // Store keys are character ids now; a system peer's key is still its accountKey, so
    // check both. OT3-87: both are map hits, so a sweep stays O(N).
    const p = roster.activeForAccount(key) ?? roster.activeForChar(key);
    return p?.cellKey && p.pose ? { cellKey: p.cellKey, x: p.pose.x, y: p.pose.y, z: p.pose.z } : undefined;
  });
  // OT3-1063 (finding 557): a reward acknowledged to the client is on disk with its acknowledgement.
  playerStore.setLiveGainsProvider((key) => roster.activeForChar(key)?.pendingAcquired);
  // OT3-2586: and so are the coins of a trade whose goods have moved, until a pack shows them (fewer than none for something bought).
  playerStore.setLiveCoinsProvider((key) => { const p = roster.activeForChar(key); return p ? world.goldInTrade(p, true) : 0; });
  playerStore.setLiveOwedProvider((key) => owedOnDisk(roster.activeForChar(key))); // finding 1161
  playerStore.setLiveRaisesProvider((key) => { const p = roster.activeForChar(key); return p && pendingRaises(p); }); // finding 1381

  // M7 needs the hook bus (map sharing policy) and the bus's api needs M7 (gui/world
  // actions), so the reference is closed over lazily — both are live before any hook or
  // any client frame can run.
  let hooks: HookBus;
  const moderation = new Moderation(sharedDir, config.moderation);
  // OT3-190: a scheduled MOTD goes through the same path as /motd (set + announce).
  const schedule = new Schedule(opts.dataDir, (kind, text) => {
    if (kind === 'motd') {
      const clear = isMotdClear(text); // OT3-3243: taken away, and nothing is said
      motd = clear ? '' : text;
      config.server.motd = motd;
      if (clear) return;
    }
    broadcastChat(roster, operatorLine(text)); // the operator's own words
  });
  schedule.start();
  // OT3-177: the swap writes both docs; the ledger sits next to them in the shared dir.
  // Built before Admin: /restoreitem (OT3-181) writes to it too.
  const tradeLedger = new TradeLedger(sharedDir);
  const logins = new LoginLog(sharedDir); // OT3-186; also read by the Signups & abuse page
  // OT3-277: built once the phase index exists (below); read by /facts and /quest at call time.
  let factAdmin: FactAdmin | undefined;
  let questEffects: QuestEffects | undefined; // OT3-295
  let afterRestore: ((charKey: string) => void) | undefined;
  // OT3-323: /restart's countdown; the restart itself is the SIGTERM graceful path below.
  let downedRef: Downed | undefined; // OT3-323: /live rules.downed (assigned where Downed is built)
  // OT3-3767: whose last write failed: only this process has what is new of them.
  const unsaved = (): { characters: number; places: number } =>
    ({ characters: new Set([...playerStore.failedWrites(), ...accounts.owedSlotIds()]).size, places: cellStore.failedWrites() });
  const restartCountdown = new RestartCountdown({
    unsaved: () => unsavedWords(unsaved()),
    now: () => Date.now(),
    setTimer: (fn, ms) => { const t = guardedTimeout('restart_countdown', fn, ms); t.unref?.(); return t; },
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    broadcast: (m) => broadcastChat(roster, serverLine(m)),
    restart: (reason) => { log('warn', 'server.restart_requested', { reason }); process.kill(process.pid, 'SIGTERM'); },
  });
  const adminAudit = new AdminAudit(opts.dataDir);
  const admin = new Admin({
    get facts() { return factAdmin; },
    get questEffects() { return questEffects; },
    get downed() { return downed; }, // OT3-159
    get forks() { return forks; },
    get phaseBudget() { return { cappedList: () => phaseBudget.cappedList(), stats: (r: readonly string[]) => phaseBudget.stats(r), regions: () => regionMap.ids }; }, // OT3-400
    get escorts() { return escorts; }, // OT3-323
    refs: world,
    liveConfig: config,
    get valve() { return ctx.simAdmit ? { waiting: () => valveWaiters.list(Date.now()) } : undefined; }, // finding 2152
    partyOf: (id) => api.partyOnline?.(id) ?? [],
    // OT3-503 slice 4: /layer (status, where, move, drain). Only with [gateway.layers] on.
    ...(layerGuard && layerLeases ? { layers: {
      layer: worldId,
      routed: routedLayers,
      whereIs: (accountKey: string) => layerLeases.holder('account', accountKey)?.owner,
      held: () => layerGuard.heldAccounts().length,
      handoff: (accountKey: string, target: string, reason: string, trigger: string) => layerHandoff(accountKey, target, reason, trigger as LayerTrigger),
      drain: (target: string, reason: string) => layerDrain(target, reason),
    } } : {}),
    pvp: { staffEnd: (p) => pvpConsent.staffEnd(p) },
    itemSourceOf: (charKey) => itemSources.tally(charKey),
    // OT3-1076: a staff respawn is now, not at the end of the death wait.
    respawn: (p) => { deathWait.staffNow(p.charId, p); try { respawnDowned(api, { id: p.id, name: p.name, rank: p.rank }, 'staff'); } finally { deathWait.staffDone(p.charId); } },
    deathWait: { staffNow: (charId, p) => deathWait.staffNow(charId, p), staffDone: (charId) => deathWait.staffDone(charId) },
    // OT3-323: /handle. The account store is the shared one (a gateway's front door reads the
    // same rows), so the world writes it and announces it the way 'handleChanged' does.
    restart: restartCountdown,
    unsaved: () => unsavedWords(unsaved()),
    get downedSwitch() { return downedRef; }, // OT3-323: built after the Admin (below)
    handles: {
      lockMs: config.admin.handleLockDays * 86_400_000,
      set: async (accountKey, handle, lockUntil) => {
        const account = await accounts.get(accountKey);
        if (!account) return { ok: false, why: 'noaccount' };
        const r = await accounts.staffSetUsername(account, handle, lockUntil);
        if (!r.ok) return r;
        const live = roster.inWorld().filter((p) => p.accountKey === accountKey);
        let announced = 0;
        for (const p of live) if (roster.renameLive(p, handle)) announced++;
        log('info', 'player.handle_staff_changed', { account: accountKey, username: handle, sessions: live.length, announced });
        return { ok: true, ...(r.old !== undefined ? { old: r.old } : {}), announced, sessions: live.length };
      },
    },
    questRepair,
    roster,
    accounts,
    bans,
    resume,
    moderation,
    allowConsole: config.admin.allowConsole,
    setMentor: (p, state) => socialRef?.setMentor(p, state, true) ?? 'not_ready',
    motd: () => motd,
    setMotd: (text) => {
      motd = text;
      config.server.motd = text; // plugins and Welcome read config.server.motd
    },
    allow: (actor, cmd) => hooks.adminCommand({ id: actor.id, name: actor.name, rank: actor.rank }, cmd),
    audit: adminAudit,
    logins, // OT3-186
    schedule, // OT3-190
    restore: (charKey, at) => { // OT3-184
      const ts = playerStore.restoreTo(charKey, at);
      // OT3-454: the restored journal is a new revision: the rejoin takes it as it is.
      if (ts !== undefined) playerStore.update(charKey, (doc) => { doc.journalEpoch = newJournalEpoch(); }, 'now');
      if (ts !== undefined) afterRestore?.(charKey); // OT3-277: facts came back with the doc
      return ts;
    },
    setMuted: (acct, muted, until, reason) => socialRef?.setServerMuted(acct, muted, until, reason), // OT3-185
    ledger: (e) => tradeLedger.write(e), // OT3-181
    records: playerStore, // finding 735
    chars: { // OT3-180..182
      async resolve(who) {
        const account = await accounts.get(accounts.keyForUsername(who) ?? who.toLowerCase());
        const latest = account?.characters?.slice().sort((x, y) => (y.lastPlayedAt ?? '').localeCompare(x.lastPlayedAt ?? ''))[0];
        if (latest) return latest.id;
        return (await playerStore.get(who)) ? who : undefined;
      },
      edit: (charKey, fn) => playerStore.update(charKey, fn, 'now'),
      rename: (charKey, name) => accounts.renameCharacter(charKey, name), // OT3-194
      accountOf: (charKey) => accounts.characterOwner(charKey)?.key, // OT3-277
      byName: (name) => accounts.characterByName(name)?.charId, // OT3-295
      nameOf: (charKey) => accounts.characterOwner(charKey)?.name,
      doc: async (charKey) => playerStore.getCached(charKey) ?? await playerStore.get(charKey), // OT3-159
      safePoint: () => ({ cellKey: config.rules.respawnCellKey, x: config.rules.respawnX, y: config.rules.respawnY, z: config.rules.respawnZ }),
    },
  });
  // OT3-185: the public-channel word and link filter; OT3-719: player-made record names too.
  const chatFilter = makeChatFilter(config.limits.chatFilterWords, config.limits.chatFilterLinks);
  const m7 = new WorldM7({
    roster,
    textFilter: chatFilter,
    noteRecordTexts: (p, kind, recordNetId, texts) => { // OT3-719: staff read them with /records
      if (p.system || texts.length === 0) return;
      try {
        moderation.recordTexts.record(texts.map((t) => ({
          tsMs: Date.now(), account: p.accountKey, name: p.name, kind, recordNetId, field: t.field, text: t.raw, masked: t.masked,
        })));
      } catch (err) { log('error', 'records.text_log_failed', { error: String(err) }); }
    },
    cells: cellStore,
    records: recordStore,
    evictRecords: async (target, account, keep, stop) => { // OT3-377; OT3-1063 finding 041: one account's own
      const flush = async (): Promise<void> => { // finding 2811: while saves fail, what somebody got since is named by no stored row
        // The rooms first: a thing taken out of a chest in between is in the chest on the disk, or in a pack that is saved after it. A thing
        // laid in is asked for by its number (noteNamed).
        const cells = await cellStore.flushAll(), players = await playerStore.flushAll();
        if (!players || !cells) throw new Error('something could not be saved');
      };
      const r = await evictUnreferenced(recordStore, { flush, target, protectNewest: account?.protectNewest ?? 1000,
        files: scanFiles(opts.dataDir, sharedDir, dirname(opts.dataDir)), ...(account ? { account: account.key } : {}), ...(keep ? { keep } : {}), ...(stop ? { stop } : {}) });
      return { evicted: r.evicted, ok: r.ok };
    },
    isMapShared: () => hooks.shareFamily('map'),
    magicCosts: () => contentTable.magicCosts(), // OT3-581
    players: playerStore,
    // One world, no owner (OT3-53): 'owner' means the operator's staff, so it keys on rank.
    maySkipTime: (player) => {
      if (config.rules.timeSkip === 'off') return { may: false, why: msg('srv.time_skip.off') };
      if (config.rules.timeSkip === 'owner' && player.rank < TIME_SKIP_RANK) {
        return { may: false, why: msg('srv.time_skip.staff') };
      }
      return { may: true };
    },
    restsPersonal: () => config.rules.timeSkip !== 'off', // OT3-108
    peerFor: (ck) => peerForImpl(ck), // finding 591
    weatherMode: () => config.sharing.weatherOverrides, // OT3-278
    regionTable: () => contentTable.weatherRegions, // OT3-582
    regionWeatherCheck: () => config.limits.regionWeatherCheck ?? 'observe', // OT3-582
    restSky: () => config.rules.restSky, // OT3-278
    restClock: () => config.rules.restClock ?? 'character', // OT3-1096
    offlineDays: () => config.rules.offlineDays ?? 'world', // OT3-1063 finding 748
    wolfDeathEndsNight: () => config.rules.wolfDeathEndsNight, // OT3-1063 finding 2501
    viewCharOf: (p) => (p.cellKey ? partyPhaseRef?.partyWorldOf(p, p.cellKey) : undefined), // OT3-278
    // Phase 3.7: a reset hands the restored cell truth straight to whoever is standing
    // there, so it never needs the TES3MP kick-everyone workaround.
    world,
  });
  m7.clock.setTimeScale(config.time.scale); // config is operator truth for the scale

  let pushPvpPairsImpl: (mover?: Player, pass?: boolean) => void = () => {}; // assigned once the peers exist (below)
  const pushPvpPairs = (mover?: Player, pass?: boolean): void => pushPvpPairsImpl(mover, pass);
  // integration (OT3-278): busy edges are frequent (every window); one push per 100 ms covers them.
  let pvpPairsTimer: ReturnType<typeof setTimeout> | undefined;
  const pushPvpPairsSoon = (): void => {
    if (pvpPairsTimer) return;
    pvpPairsTimer = guardedTimeout('pvp_pairs_soon', () => { pvpPairsTimer = undefined; pushPvpPairs(); }, 100);
    pvpPairsTimer.unref?.();
  };
  /** Friends, or in one party or fellowship (account keys): no stranger's limits hold between them. */
  const knowEachOther = (a: string, b: string): boolean => socialStore.areFriends(a, b)
    || (socialStore.partyOf(a)?.members.includes(b) ?? false) || (socialStore.fellowshipOf(a)?.members.includes(b) ?? false);
  /** Finding 2863: `to` chose "Nobody" in the Privacy settings and `from` is a stranger: not reachable, unless `to` wrote to them first. */
  const shutTo = (from: string, to: string): boolean => (socialRef?.presenceMode(to) === 'private') && !knowEachOther(from, to)
    && !((roster.activeForAccount(from)?.rank ?? 0) > 0) && !hasWritten(chatCtx, to, from);
  const company = new Company(); // finding 2290
  const pvpConsent = new PvpConsent({ // OT3-163
    findByName: (name) => roster.findByName(name),
    byId: (id) => roster.get(id),
    tell: serverWhisper,
    now: () => Date.now(),
    changed: () => pushPvpPairs(), // the peers refuse/allow avatar blows by this table
    dead: (id) => (downed?.isDowned(id) ?? false) || deathWait.isWaiting(id), // finding 1707
    busy: (id) => busy.pvpShielded(id), // OT3-278: no duel asks to a player in a window / away / arriving
    blocked: (a, b) => socialStore.blockedEitherWay(a.accountKey, b.accountKey), // OT3-571
    friends: (a, b) => knowEachOther(a, b), // finding 1836
    shut: (from, to) => shutTo(from.accountKey, to.accountKey), // finding 2863
    awayGraceMs: Math.min(AWAY_GRACE_MS, Math.max(0, config.login.resumeWindowSec) * 1000), // finding 2602: as a trade (OT3-953)
  });
  // The dashboard operator as a command actor (runCommand, factsAction).
  const execAs = async (actor: { accountKey: string; name: string; rank: number }, cmd: string, parts: string[]):
    Promise<{ ok: boolean; message: string; outcome?: string }> => {
    // A synthetic actor: the dashboard operator is not standing in the world, so they get
    // a Player shaped just enough for the command table to rank-check and name them in the
    // audit line. Commands that move the actor's own body (/tp, /tpto) are refused rather
    // than given a fake position — see commandCatalog's inGameOnly below.
    // OT3-191: the rank is the DASHBOARD role's (routes.ts hands 2 to every moderator;
    // a plain moderator is a rank-1 helper unless their account holds 2), never the
    // in-game rank of a character the operator happens to have online.
    const rank = actor.rank >= 3 ? 3 : actor.rank >= 2 ? dashboardRank('moderator', (await accounts.get(actor.accountKey))?.rank) : 0;
    const live = roster.activeForAccount(actor.accountKey);
    const online = live && (Object.create(live, { rank: { value: rank } }) as Player);
    const synthetic = online ?? ({
      id: -1,
      name: actor.name,
      accountKey: actor.accountKey,
      charId: actor.accountKey,
      rank,
      ip: '(dashboard)',
      inWorld: false,
      moveSeq: 0,
      poseVersion: 0,
      peer: { disconnect: () => {}, send: () => {} },
    } as unknown as Player);
    if (!online && (cmd === 'tp' || cmd === 'tpto')) {
      return { ok: false, message: `/${cmd} moves you, so it only works while you are in the world.` };
    }
    const r = await admin.execRec(synthetic, cmd, parts);
    log('info', 'admin.console', { by: actor.accountKey, cmd, args: parts.join(' ').slice(0, 200), outcome: r.outcome });
    // OT3-295: ok is the AUDIT outcome now, so a refused or failed command is not shown as done.
    return { ok: r.outcome === 'ok', message: r.message, outcome: r.outcome };
  };
  const api: PluginApi = {
    config,
    log,
    pvpConsent: (a, v) => pvpConsent.consent(a, v),
    diedInDuel: (id) => pvpConsent.diedInDuel(id),
    players: () => roster.inWorld().map((p) => ({ id: p.id, name: p.name, rank: p.rank })),
    cellOfPlayer: (playerId) => roster.get(playerId)?.cellKey,
    levelOfPlayer: (playerId) => { const p = roster.get(playerId); return p ? levelOf(p) : 1; },
    partyOnline: (playerId) => {
      const p = roster.get(playerId);
      if (!p) return [];
      return (socialStore.partyOf(p.accountKey)?.members ?? [])
        .filter((a) => a !== p.accountKey)
        .map((a) => roster.activeForAccount(a))
        .filter((m): m is Player => m !== undefined && m.inWorld)
        .map((m) => m.id);
    },
    dryPoint: (p) => { const w = contentTable.cellWater; return w ? w.dry(p) : p; }, // OT3-534
    settlementOf: (playerId) => {
      const p = roster.get(playerId);
      return p ? believedTown(playerStore.getCached(p.charId)?.settlement, contentTable.doorLinks) : undefined; // finding 801
    },
    outsideKills: (playerId) => { // finding 2804
      const p = roster.get(playerId);
      const doc = p && playerStore.getCached(p.charId);
      const own = config.rules.restSky === 'personal' ? doc?.timeOffsetHours ?? 0 : 0; // else one sun for everyone
      return p && outsideKills({ bounty: p.bounty ?? doc?.bounty, vampire: charGlobal(doc, 'pcvampire') === 1, hour: cellStore.worldM7().time.gameHour + own });
    },
    shrinesOf: (playerId) => {
      const p = roster.get(playerId);
      return { shrines: (p && playerStore.getCached(p.charId)?.shrines) || [], outside: p?.lastOutside };
    },
    factionRankOf: (playerId, factionId) => { // OT3-199
      const p = roster.get(playerId);
      const f = p ? playerStore.getCached(p.charId)?.factions : undefined;
      const want = factionId.toLowerCase();
      const hit = f && Object.entries(f).find(([k]) => k.toLowerCase() === want)?.[1];
      return hit && !hit.expelled && hit.rank >= 1 ? hit.rank : undefined; // finding 1160: rank 0 = reputation without membership
    },
    partyIdOf: (playerId) => {
      const p = roster.get(playerId);
      return p ? socialStore.partyOf(p.accountKey)?.id : undefined;
    },
    give: (playerId, recordId, count, note, source) => {
      const p = roster.get(playerId);
      if (!p || p.system || count <= 0) return;
      if (recordId.toLowerCase() === GOLD_ID) hintGold(p, 'quest');
      itemSources.credit(p, 'reward', recordId, count); // OT3-278
      tradeLedger.write({
        id: 0, ts: Date.now(), reason: `plugin reward: ${source}`,
        a: { char: `server:${source}`, name: source, gave: [{ id: recordId, n: count }] },
        b: { char: p.charId, name: p.name, gave: [] },
      });
      giveItem(p, playerStore, recordId, count, coded('note', note));
    },
    regionOf: (playerId) => m7.weather.regionOf(playerId), // OT3-200: as the client declared it
    spawnNear: (playerId, recordId, count) => {
      const p = roster.get(playerId);
      const holder = p?.cellKey !== undefined ? world.holderOf(p.cellKey) : undefined;
      const peer = holder !== undefined ? roster.get(holder) : undefined;
      if (!p || !peer?.system) return false; // never on a human's engine: theirs is not the world's
      peer.peer.sendEvent('QuestSpawn', { recordId, count: Math.min(10, Math.max(1, Math.trunc(count))), forId: playerId });
      return true;
    },
    endWolfNight: (playerId) => { const p = roster.get(playerId); if (p) m7.endWolfNight(p); }, // finding 2501
    journalOf: (playerId) => { // OT3-198
      const p = roster.get(playerId);
      return (p && playerStore.getCached(p.charId)?.journal) || {};
    },
    claimOnce: (playerId, key) => {
      const p = roster.get(playerId);
      if (!p || p.system) return false;
      let fresh = false;
      playerStore.update(p.charId, (doc) => {
        const claims = doc.claims ??= [];
        if (claims.includes(key)) return;
        fresh = true;
        claims.push(key);
        if (claims.length > MAX_CLAIMS) claims.splice(0, claims.length - MAX_CLAIMS);
      }, 'now');
      return fresh;
    },
    maxHealthOf: (playerId) => {
      const p = roster.get(playerId);
      return p ? playerStore.getCached(p.charId)?.stats?.dynamic?.hp.b : undefined;
    },
    posOfPlayer: (playerId) => {
      const p = roster.get(playerId);
      if (!p || p.cellKey === undefined || !p.pose) return undefined;
      return { cellKey: p.cellKey, x: p.pose.x, y: p.pose.y, z: p.pose.z };
    },
    cellOfFall: (playerId) => {
      const p = roster.get(playerId);
      return p && (p.cellKey ?? playerStore.getCached(p.charId)?.position?.cellKey);
    },
    chat: (target, msg: ChatMessageBody) => {
      if (target === 'all') broadcastChat(roster, msg);
      else roster.get(target)?.peer.sendEvent('ChatMessage', msg);
    },
    sendEvent: (target, name, body) => {
      // Finding 2601: a new life. What the page did to the bars of the last one, unheard, is not this one's.
      const risen = name === 'PlayerResurrect' && typeof target === 'number' ? roster.get(target) : undefined;
      if (risen) body = { ...(body as object), life: newLife(playerStore, risen.charId) };
      if (target === 'all') fanOut(body, (b) => { for (const p of roster.inWorld()) p.peer.sendEvent(name, b); });
      else roster.get(target)?.peer.sendEvent(name, body);
      // A RESURRECT IS ALSO THE PEER'S BUSINESS. The respawn plugin addresses the player; the
      // peer's avatar body for that player is still DEAD, and its next bar report (hp 0)
      // re-killed the respawned player every 3 s -- a death loop. Replace the avatar at the
      // respawn point, open the resurrect window, and let the client's restored bars rule
      // until the fresh body's report arrives.
      if (name === 'PlayerResurrect' && typeof target === 'number') {
        const victim = roster.get(target);
        if (victim) {
          victim.resurrectedAt = victim.respawnAt = Date.now();
          victim.avatarDead = false; // the respawn's refill must flow (a corpse is not healed)
          victim.peerStatsAt = undefined;
          // OT3-501: EVERY peer, not only the one that holds the cell. A down lays the body down
          // on every region / cluster peer (PlayerDowned goes to them all, avatars.lua), and only
          // this message stands one up (the engine's resurrect; PlayerRevived just forgets the
          // down). Sent to the cell's peer alone, every other engine kept a corpse of the player,
          // and the first of them to become their canonical peer (a border crossing, a cluster
          // handover) reported hp 0 for a player who was up and walking.
          for (const pr of allPeersImpl()) pr.peer.sendEvent('AvatarResurrect', { id: target, ...(body as object) });
        }
      }
    },
    world: {
      time: () => ({ ...cellStore.worldM7().time }),
      advanceTime: (hours) => m7.clock.advance(hours),
      setTimeScale: (scale) => m7.clock.setTimeScale(scale),
      scheduleCellReset: (cellKey, intervalSec) => m7.scheduleCellReset(cellKey, intervalSec),
      unscheduleCellReset: (cellKey) => m7.unscheduleCellReset(cellKey),
      scheduledResets: () => m7.scheduledResets(),
      resetCell: (cellKey) => m7.resetCellNow(cellKey),
      forceWeather: (region, weatherId) => m7.weather.force(region, weatherId), // OT3-200
      promoteOwner: async (account) => {
        const found = await accounts.get(account);
        if (!found) return false;
        accounts.setRank(found.name, 3);
        const online = roster.findByName(found.name);
        if (online) online.rank = 3;
        return true;
      },
    },
  };
  hooks = new HookBus(config.plugins, api);
  // OT3-1076: THE WAIT BEFORE A RESPAWN (core/deathwait.ts). Every respawn a death earns goes
  // through it -- the plain one (respawn.ts) and the downed machine's ends below -- and runs the
  // real one (respawnDowned with downed on: the penalty hook; respawnNow off) when it ends.
  const deathWait = new DeathWait((config.rules.respawnDelaySeconds ?? RESPAWN_DELAY_DEFAULT_SEC) * 1000, {
    now: () => Date.now(),
    setTimer: (fn, ms) => { const t = guardedTimeout('death_wait', fn, ms); t.unref?.(); return t; },
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    byId: (id) => roster.get(id),
    load: (charId) => playerStore.getCached(charId)?.deathWait,
    save: (charId, rec) => playerStore.update(charId, (doc) => { if (rec) doc.deathWait = { at: rec.at, until: rec.until }; else delete doc.deathWait; }, 'now'),
    send: (p, name, body) => p.peer.sendEvent(name, body as JsLike),
    respawn: (p, reason) => {
      const pp = { id: p.id, name: p.name, rank: p.rank };
      if (config.rules.downed === true && downed) { downed.respawnTaken(p); respawnDowned(api, pp, reason); }
      else respawnNow(api, pp);
    },
    again: (p) => respawnAgain(api, { id: p.id, name: p.name, rank: p.rank }),
    bodyDead: (p) => { const hp = playerStore.getCached(p.charId)?.stats?.dynamic?.hp?.c; return hp === undefined ? undefined : hp <= 0; },
  });
  api.deathWait = {
    begin: (id, reason) => { const p = roster.get(id); if (p) deathWait.begin(p, reason); },
    cancel: (id) => { const p = roster.get(id); return p ? deathWait.cancel(p) : false; },
    isWaiting: (id) => deathWait.isWaiting(id),
    leftMs: (id) => deathWait.leftMs(id),
    onDisconnect: (id) => deathWait.onDisconnect(id),
  };
  // Who may not be hurt just now: a revive's window (downed.ts) and a story movie (finding 1306).
  const protection = new Protection({
    now: steadyNow,
    setTimer: (fn, ms) => { const t = guardedTimeout('protection', fn, ms); t.unref?.(); return t; },
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    ended: () => pushPvpPairs(), // OT3-904: the peers may hurt them again from now, not from the next 2 s pass
  });
  const untouchable = (id: number): boolean => protection.is(id) || downed?.isDowned(id) === true;
  // OT3-294: downed, not dead. Built only when on, so [rules] downed = false is OT3-174 untouched.
  const dr = config.rules;
  const downed = dr.downed === true ? new Downed({
    whenAlone: dr.downedWhenAlone === true, reviveBy: dr.reviveBy ?? 'anyone',
    holdMs: (dr.reviveHoldSec ?? 5) * 1000, range: dr.reviveRange ?? 150,
    bleedMs: (dr.bleedOutSec ?? [45, 30, 15]).map((sec) => sec * 1000), windowMs: (dr.downsWindowMin ?? 5) * 60_000,
    hpFraction: dr.reviveHpFraction ?? 0.25, protectMs: (dr.reviveProtectSec ?? 3) * 1000,
    facingDeg: dr.reviveFacingDeg ?? 75,
  }, {
    now: steadyNow,
    setTimer: (fn, ms) => { const t = guardedTimeout('downed', fn, ms); t.unref?.(); return t; },
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    byId: (id) => roster.get(id),
    humans: () => roster.inWorld().filter((p) => p.system !== true),
    partyOf: (id) => api.partyOnline!(id),
    isBusy: (id) => busy.isBusy(id),
    send: (p, name, body) => api.sendEvent(p.id, name, body as JsLike), // PlayerResurrect also reaches the peer
    chat: (p, channel, m) => p.peer.sendEvent('ChatMessage', { ...serverLine(m), channel }),
    respawn: (p, reason) => deathWait.begin(p, reason), // OT3-1076: the final death lies for the wait first
    maxHealth: (id) => api.maxHealthOf!(id),
    helperCredit: (rescuer, rescued) => helperRewards.reviveReward(rescued, rescuer), // gold granted (0 = none), shown in the reviver's toast
    onDown: (p) => { trades.end(p, 'downed'); quests.releaseDialogueLocks(p.id); },
    peers: () => allPeersImpl(), // part 4: the peers enforce it on the avatars
    bodyDead: (p) => (playerStore.getCached(p.charId)?.stats?.dynamic?.hp?.c ?? 1) <= 0, // OT3-294 resume: the engine restores this body dead
    sameView: (a, b, cellKey) => world.avatarPhaseKey(a, cellKey) === world.avatarPhaseKey(b, cellKey), // OT3-322 L3
    protection,
  }) : undefined;
  // OT3-294 follow-up: downs survive a GRACEFUL restart (saved in close() next to the resume
  // tickets). No file = a crash or a first boot: the arrived-dead fallback (one plain respawn).
  downedRef = downed;
  const downedFile = join(opts.dataDir, 'downed.json');
  if (downed) { const n = downed.load(downedFile); if (n > 0) log('info', 'downed.restored_boot', { downs: n }); }
  else discardDownedFile(downedFile);
  if (downed) {
    api.downed = {
      onDeath: (id) => { const p = roster.get(id); return p ? downed.onDeath(p) : 'resend'; },
      spellRevive: (h, v) => downed.spellRevive(h, v),
      onDisconnect: (id) => downed.onDisconnect(id), // the roster has already removed them
      onCellChange: (id) => { const p = roster.get(id); if (p) downed.onCellChange(p); },
    };
  }
  api.respawned = (player, reason) => hooks.playerRespawn(player, reason);
  // OT3-199: kills and unlocks are facts every plugin hears; the tick drives scheduled ones.
  // OT3-292: kill-reached quest effects belong to the killer (and the party sharing it).
  // Closures: quests and social are built below and only called once the world runs.
  const killEffects: KillEffects = new KillEffects({
    mode: () => config.sharing.killEffectCheck,
    isKillStage: (a, q, i) => contentTable.isKillStage(a, q, i),
    isKillGlobal: (a, n) => contentTable.isKillGlobal(a, n),
    reported: (p, kind, what, moved) => { if (p.charId) deathScenes.onEffect(p.charId, kind, what, moved); }, // finding 1554
    isKillEffect: (a, k) => contentTable.isKillEffect(a, k), // OT3-319
    isKillSpell: (a, s) => contentTable.isKillSpell(a, s), // OT3-616: Dagoth Gares' corprus
    ownDeath: (r) => contentTable.effectTables?.ownDeaths?.has(r) === true, // finding 472: Ignatius's robots
    keepsForStory: (r, p, fighters, wanted) => { // finding 1180; 1284: or the kill raises them in a guild (sjoringScript, enoHlaaluScript)
      if (r.toLowerCase() === 'gothren') return false; // finding 2466: his vote for Hortator is his death (CountTelvanniHortator: GetDeadCount), and no line of his gives anybody anything
      const of = (charId: string) => lowerJournal(playerStore.getCached(charId)?.journal);
      return contentTable.storyGoesOnWith(r, of(p.charId), fighters.flatMap((id) => { const h = roster.get(id); return h ? [of(h.charId)] : []; }), wanted || contentTable.isKillEffect(r, 'faction'), p.cellKey, config.rules.partyKill === 'needed', config.rules.partyFailure === 'killer');
    },
    talking: (p) => quests.talkingOrJustTalked(p.id), // OT3-319
    isHuman: (id) => { const h = roster.get(id); return !!h && h.system !== true && h.bot !== true; }, // OT3-319
    idNow: (id) => roster.sameCharacter(id)?.id ?? id, // finding 569
    playerOf: (id) => roster.get(id), // OT3-616: a death's owners are kept by character
    sharesKill: (killerId, m): boolean => {
      const killer = roster.get(killerId);
      if (!killer || killer.system || m.system) return false;
      if (!social.partyMembers(killer.accountKey).includes(m.accountKey)) return false;
      return quests.creditEligible(killer, m);
    },
  });
  world.onKill = (kill) => {
    noteOwnHand(kill); // findings 2695, 2696: first, for noteKill forgets the blows
    killEffects.noteKill(kill); // OT3-292 / OT3-319
    hooks.actorKilled({ recordId: kill.recordId, cellKey: kill.cellKey, ...(kill.killerId !== undefined ? { killerId: kill.killerId } : {}), witnesses: kill.witnesses });
  };
  world.tallyCredit = (p, kill) => killEffects.tallyCredit(p, kill); // OT3-319
  let clientScripts: { table: ScriptClassLists | undefined; set: ReadonlySet<string> } | undefined;
  const clientScriptSet = (): ReadonlySet<string> => {
    const table = contentTable.scriptClasses;
    if (!clientScripts || clientScripts.table !== table) clientScripts = { table, set: new Set((table?.client ?? []).map((x) => x.toLowerCase())) };
    return clientScripts.set;
  };
  world.baseSelfDisable = (script) => contentTable.effectTables?.baseSelfDisablers.has(script) === true; // OT3-794
  world.onVariantRenamed = (from, refKey, phase, to, toPhase) => quests.copyRenamed(from, refKey, phase, to, toPhase); // finding 770
  world.onPhaseCopyDeath = (cellKey, refKey) => { quests.greetOwners.forget(cellKey, refKey); }; // OT3-803
  const skyFall = new SkyFall({ // finding 1230
    humans: () => roster.humansInWorld(),
    row: async () => { const r = await world.staffRefState(SKYFALL_CELL, SKYFALL_ACTOR); return { dead: r.death !== undefined, platform: (await world.staffRefState(SKYFALL_CELL, SKYFALL_PLATFORM)).enabled }; },
    setPlatform: (on) => world.setSharedEnabled(SKYFALL_CELL, SKYFALL_PLATFORM, on),
  });
  world.onDeathForgotten = (cellKey, refKey) => { quests.fightOver(cellKey, refKey); skyFall.forgotten(cellKey, refKey); }; // OT3-815 (s716)
  world.scriptRiseTarget = (cellKey, refKey) => contentTable.risesByScript(cellKey, refKey); // finding 630
  world.risesForWords = (cellKey, refKey) => contentTable.risesForWords(cellKey, refKey); // finding 2264
  world.scriptEnableTarget = (cellKey, refKey) => contentTable.enableTargets().get(cellKey)?.has(refKey) === true; // OT3-817 (s718)
  world.onCapturedDeath = (chars, cellKey, refKey, recordId, hide) => questLoot.onDead(chars, cellKey, refKey, recordId, 'fork', { hide }); // OT3-799, OT3-807
  world.baseSelfDisabledRecord = (recordId) => contentTable.effectTables?.baseSelfDisabled.has(recordId) === true; // OT3-794 (s717)
  world.peerPlayerScoped = (script) => {
    // Finding 1587: with script classes on the peer skips every script the table gives the clients, but only once it HAS
    // the table: it boots in Seyda Neen and runs them all until it has joined.
    if (config.sharing.scriptClasses) return clientScriptSet().has(script) ? 'drop' : undefined;
    return contentTable.censusClassOf(script) === 'client' && contentTable.storyGlobalScript(script) ? config.sharing.peerClientLocals : undefined; // OT3-792 (s719)
  };
  world.staleSharedToggle = (refKey) => contentTable.clientLocalScriptOf(refKey) === 'chargendisable'; // finding 1587
  world.onFight = (refKey, playerId) => killEffects.noteTarget(refKey, playerId); // OT3-616: it targeted them (weak; killeffects fightersOf)
  world.onTalkFight = (refKey, playerId) => killEffects.noteTalkFight(refKey, playerId); // finding 1284
  world.onOrderedFight = (refKey, target, playerId) => killEffects.noteOrderedFight(refKey, target, playerId); // finding 054
  world.orderedFightOf = (refKey) => killEffects.orderedFightOf(refKey); // finding 136
  KillEffects.ASSIST_MS = config.sharing.killAssistSeconds * 1000;
  RecentBlows.WINDOW_MS = KillEffects.ASSIST_MS;
  // OT3-198: a stronghold guest sees the owner's copy of the cell and takes nothing from it.
  // Finding 1022: the stronghold plugin alone answers, and only in a stronghold: nothing else is asked for elsewhere.
  const viewsOutsideStrongholds = hooks.answering('onCellView').some((n) => n !== 'strongholds');
  world.viewAs = (p, cellKey) => {
    if (p.system || p.bot || (!viewsOutsideStrongholds && strongholdAt(cellKey) === undefined && siteAt(cellKey) === undefined)) return undefined;
    const v = hooks.cellView({ id: p.id, name: p.name, rank: p.rank }, cellKey);
    const host = v ? roster.get(v.hostId) : undefined;
    return host && !host.system ? { charId: host.charId, readOnly: v!.readOnly } : undefined;
  };
  world.ownedHome = ownedHomeAt; // OT3-1063 findings 330, 2360
  world.homeThingsApart = config.rules.homeThingsApart === true; // finding 2363
  world.fightsOverBorders = config.rules.fightsOverBorders === true; // finding 2533
  world.homeHost = (p, cellKey) => {
    if (p.system || p.bot) return undefined;
    const v = strongholdAt(cellKey) ? world.viewAs?.(p, cellKey) : undefined;
    if (v) return v.charId === p.charId ? undefined : roster.activeForChar(v.charId);
    const host = estateHost(api, p.id, cellKey);
    return host === undefined ? undefined : roster.get(host);
  };
  world.onUnlock = (p, cellKey) => hooks.lockOpened({ id: p.id, name: p.name, rank: p.rank }, cellKey);
  const pluginTick = guardedInterval('plugins', () => hooks.tick(Date.now()), TICK_MS);
  pluginTick.unref();

  // How much scrollback a newcomer is handed. Enough to see what the room is talking about,
  // short enough that a join is not a wall of text.
  // Capacity is enforced once, in connection.ts (SERVER_FULL), against [server] maxPlayers:
  // the number /status and the dashboard advertise.
  const CHAT_HISTORY_KEEP = 200;
  const CHAT_HISTORY_REPLAY = 60;
  const levelOf = (p: Player): number => playerStore.getCached(p.charId)?.stats?.level ?? 1;
  // OT3-650: faction chat channels: membership is the character's own faction standing.
  const factionChannels = new FactionChannels({ roster,
    factionsOf: (p) => playerStore.getCached(p.charId)?.factions,
    unverifiedOf: (p) => playerStore.getCached(p.charId)?.factionsUnverified });
  const chatCtx: ChatContext = {
    roster,
    factionStanding: (p, id) => factionChannels.standing(p, id), // OT3-650
    // Mutes are enforced at DELIVERY (chat.ts), not in the client: a mute a modified
    // client can ignore is not a mute. A block (either direction) silences live chat too;
    // before, it only filtered join replay and blocked players kept talking live.
    isMuted: (listener, speaker) => (socialRef?.isMuted(listener, speaker) ?? false)
      || socialStore.blockedEitherWay(listener, speaker),
    // The '@' tier is WORLD chat now: the people in your world are your group, no membership
    // list needed. Everyone co-present, yourself included.
    worldOf: (accountKey) => (roster.activeForAccount(accountKey)
      ? roster.humansInWorld().filter((p) => !p.bot).map((p) => p.accountKey)
      : []),
    partyMembers: (accountKey) => socialStore.partyOf(accountKey)?.members ?? [],
    fellowshipMembers: (accountKey) => socialStore.fellowshipOf(accountKey)?.members ?? [], // OT3-650
    knowEachOther, // finding 1835
    shutTo, // finding 2863
    onWhisper: (from, to) => company.whispered(from, to), // finding 2290
    // Opt-in per deployment: a crowded public world wants proximity say, a co-op session
    // very much does not (friends spread across the map must still be able to talk).
    sayProximity: config.rules.sayScope === 'proximity',
    globalCooldownMs: config.limits.globalChatCooldownSec * 1000,
    filter: chatFilter, // OT3-185
    noviceOk: (p) => noviceEligible(levelOf(p), socialStore.getMentor(p.accountKey)),
    // SCROLLBACK. Only the channels a newcomer may legitimately replay: 'global' and 'server'
    // are the server-wide conversation, and world chat is the one world's. History is scoped
    // by channel only (OT3-46). Party chat is the party's and is never replayed (OT3-110);
    // rows stored as 'party' before the rename were world chat and simply age out.
    // 'say' is proximity (replaying a conversation from a cell you were not in is noise),
    // and 'whisper' is nobody else's business.
    // OT3-650: a fellowship's channel is replayed to its members (scope 'fellowship:<id>'),
    // which is what lets friends in different time zones read what was said while they slept.
    history: (player, channel, text, factionScopeKey, at) => {
      // Finding 1114: a line said under a staff mute reached nobody. Kept, the replay (which asks who is muted
      // at that moment) handed it to everybody who joined after the mute had ended.
      if (socialRef?.isMuted(SocialStore.SERVER_MUTER, player.accountKey) === true) return;
      let scope: string = channel;
      if (channel === 'faction') { // OT3-650: one scope per faction, replayed to its members
        if (factionScopeKey === undefined) return;
        scope = factionScopeKey;
      } else if (channel === 'fellowship') {
        const id = socialStore.fellowshipOf(player.accountKey)?.id;
        if (id === undefined) return;
        scope = fellowshipScope(id);
      } else if (channel !== 'global' && channel !== 'server' && channel !== 'world') return;
      socialStore.appendChat({
        ts: at ?? Date.now(), channel, scope,
        acct: player.accountKey, name: player.name, text,
      }, CHAT_HISTORY_KEEP);
    },
  };

  // Conservation on drop: judge against what the character last declared it holds. Undefined
  // (no doc yet, or nothing declared) means "no basis to judge", never "guilty".
  // QUARANTINE: an account that has declared impossible character state. Character data is
  // client-authored (playerstate.ts) and the server can only detect, not prevent — so bound
  // the blast radius instead: in the SHARED world such an account cannot hand anything to
  // anyone (no drops, no container puts, no PvP). Their own campaign is untouched, because
  // cheating there harms nobody.
  //
  // Movement anomalies are deliberately NOT counted: those fire on a stalled connection
  // delivering a batch late, and punishing bad wifi is not the goal.
  // NOT unowned_drop. ObjectSpawnRequest is the generic "place an object", not "drop from
  // inventory" — scripts legitimately place things nobody carries (s31 spawns a CHEST). That
  // signal is worth recording but it is NOT evidence of a declared-state cheat, and using it
  // here would quarantine honest players through the same false positive that forced the
  // earlier drop-enforcement backout. Re-add it once the protocol distinguishes the two.
  // OT3-278 (false-positives F3/F10): the inventory rules no longer quarantine. They tripped on
  // honest play (a chest withdrawal, a big take-all) and the quarantine lasted until a restart
  // with no way to clear it. They now hold back the surplus and raise an auto-expiring staff
  // flag (core/refusals.ts, /flags). level_jump stays: no honest path found.
  // OT3-497: the quarantine is stored (moderation.db) with an expiry (a day), so it outlives a
  // restart and ends by itself; staff list and lift it with /quarantine (or /flags <p> clear).
  const DECLARED_STATE_ANOMALIES = ['level_jump'];
  moderation.setQuarantinePolicy(DECLARED_STATE_ANOMALIES);
  const isQuarantined = (accountKey: string): boolean => moderation.isQuarantined(accountKey);
  // OT3-113; finding 171: without the menu-wait values (a shrine's open question) filed before the fix.
  // OT3-1063 (finding 185): a client-class script's locals in a shared cell record are the peer's
  // pre-OT3-792 residue once its writes are no longer filed (scriptClasses on, or peerClientLocals drop).
  world.staleSharedLocal = (refKey) => {
    if (!config.sharing.scriptClasses && config.sharing.peerClientLocals === 'observe') return false;
    const script = contentTable.clientLocalScriptOf(refKey);
    return script !== undefined && contentTable.censusClassOf(script) === 'client';
  };
  world.sharedWaits = (cellKey, mv) => withoutMenuWaits(cellKey, mv, contentTable.isMenuWait.bind(contentTable)); // finding 818
  world.hidByOwnScript = (cellKey, refKey, vars) => contentTable.hidByOwnScript(cellKey, refKey, vars); // finding 887
  world.charMemberVars = (charId, cellKey) => withoutMenuWaits(cellKey, playerStore.getCached(charId)?.memberVars?.[cellKey], contentTable.isMenuWait.bind(contentTable));
  world.filedByPage = (p, refKey, name, value) => { // OT3-3047: what the page takes for its own is what quests.ts sendScriptClasses told it
    const script = contentTable.clientLocalScriptOf(refKey);
    if (script === undefined || !(config.sharing.scriptClasses ? clientScriptSet().has(script) : ownLocalScripts()?.includes(script) === true)) return false;
    return quests.filedByPage(p, refKey, name, value);
  };
  world.asleepIn = (cellKey, vars) => contentTable.asleepIn(cellKey, vars); // finding 1410
  world.movedAway = (cellKey, vars, pos) => contentTable.movedAway(cellKey, vars, pos); // finding 2761
  world.movableAway = (cellKey) => contentTable.movableAway(cellKey);
  world.wakesByItself = (refKey) => contentTable.wakesByItself(refKey);
  world.wholeWay = (cellKey, facts) => contentTable.wholeWay(cellKey, facts); // finding 2283
  world.keepWays = (charId, cellKey) => { // finding 886: a fact written before the guard in capture.ts
    const facts = playerStore.getCached(charId)?.facts?.[cellKey];
    for (const r of contentTable.openedWay(cellKey, facts)) {
      if (facts?.[r]?.t !== 'disabled') continue;
      const next = without(facts[r], 'disabled');
      const ok = changeFact(charId, cellKey, r, () => (next ? setFact(playerStore, charId, cellKey, r, next, factCapOf(cellKey)) : clearFact(playerStore, charId, cellKey, r)));
      log('info', 'phase.way_restored', { cellKey, refKey: r, charId, ok });
    }
  };
  world.setQuarantineCheck(isQuarantined);
  world.setDropEnforcement(config.economy.refuseUnownedDrops);
  world.setContainerSeeding(config.economy.containerSeedWaitMs, config.economy.containerSeedFallback); // OT3-278
  world.locksShared = config.economy.handUnlocksShared; // OT3-381
  world.setMerchantRules({ goldCheck: config.economy.merchantGoldCheck, purse: config.economy.merchantPurse,
    fixedStockHours: config.economy.fixedStockRestockHours, restockingStays: config.economy.restockingStays }); // OT3-640
  world.setNewAccountSalesWatch(config.economy.newAccountSalesHours, config.economy.newAccountSalesNoteGold); // OT3-1102
  world.respawnRules = config.respawn; // OT3-641
  world.personalOffsetHours = (p) => playerStore.getCached(p.charId)?.timeOffsetHours ?? 0;

  world.setStolenStore({ // OT3-1689: stolen marks carried by a dropped stack
    stolenOf: (charId) => playerStore.getCached(charId)?.stolen,
    updateStolen: (charId, fn) => {
      let out: StolenEntry[] = [];
      playerStore.update(charId, (doc) => {
        out = fn(doc.stolen ?? []);
        if (out.length) doc.stolen = out; else delete doc.stolen;
      }, 'now');
      return out;
    },
  });
  world.setInventoryOracle((player, recordId) => {
    const inv = playerStore.getCached(player.charId)?.inventory;
    if (!inv) return undefined; // no doc to judge by: never treated as guilt
    const declared = inv.find((i) => i.id === recordId)?.n ?? 0;
    // ...plus anything acquired since that snapshot was taken. Without this the count is
    // stale by up to the 2 s inventory diff, which is exactly long enough for "pick up, drop"
    // to look like a drop of something you never had.
    // ...plus what a declaration took off the pack moments ago: the drop or put that took it
    // can land after that declaration (OT3-591, playerstate.ts noteLeft).
    return declared + (player.pendingAcquired?.get(recordId) ?? 0) + recentlyLeft(player, recordId);
  });
  // OT3-969: returns the record's stateful stacks the debit took off the bucket (a put hands
  // them to the container row; a drop's placement already took its state from dropState).
  // OT3-972: `named`, the stacks a container put names (as the client's engine sees them), picks
  // which of the record's stacks leave: they go to the bucket's tail first (pickNamed: only stacks
  // the record holds; an unmatched one leaves the tail rule as it was).
  // OT3-992: the stacks of a put a declaration overtook: that declaration parked the states it
  // took off the record (core/leftstates.ts, tagged declared), and those are what leave now --
  // the put's named stacks pick among them and the declared-away fresh units (takeNamed), else
  // the newest stateful ones go first (a chest's rule). Spent, and parked again without the soul.
  const declaredAway = (player: Player, recordId: string, n: number, had: number, named?: readonly NamedStack[]): ItemStateDoc[] => {
    const list = declaredLeftStates(player.charId, recordId);
    if (list.length === 0) return [];
    const units = list.reduce((s, st) => s + (st.n !== undefined && st.n >= 1 ? st.n : 1), 0);
    const { moved } = takeNamed({ id: recordId, n: Math.max(had, units), st: list }, n, named, contentTable.itemMax(recordId));
    if (moved.length > 0) {
      spendDeclaredLeft(player.charId, recordId, moved);
      for (const st of moved) pickedSoulBack(player, recordId, st); // OT3-3843
      log('debug', 'state.item_state_declared_away', { player: player.name, recordId, op: 'put', stacks: moved.length });
    }
    return moved;
  };
  const debitInventory = (player: Player, recordId: string, total: number, named?: readonly NamedStack[], drop = false): ItemStateDoc[] => {
    const gone: ItemStateDoc[] = [];
    if (!drop) gainsBefore(playerStore, player, recordId); // finding 2773 (a drop: dropState)
    // OT3-591: first what the doc has already lost (a declaration that overtook this transfer):
    // it leaves the pack now, so it is a departure, but the doc must not lose it twice.
    const had = recentlyLeft(player, recordId), leftBy = player.invLeft?.get(recordId)?.packs ?? 0;
    const fromLeft = spendLeft(player, recordId, total);
    if (fromLeft > 0 && player.openTakes?.length) { takesOvertaken(player, recordId, fromLeft, leftBy); world.saveOpenTakes?.(player); }
    if (fromLeft > 0) departures.depart(player, recordId, fromLeft, Date.now(), true); // OT3-1522: a drop/put
    // OT3-992: ...and its states are the ones that declaration took off the record, not a fresh
    // copy's (a drop's were spent by dropState, which judged its placement by them).
    const awayStates = fromLeft > 0 && !drop ? declaredAway(player, recordId, fromLeft, had, named) : [];
    const count = total - fromLeft;
    if (count <= 0) return awayStates;
    if (takeLeft(player, recordId, count)) world.saveOpenTakes?.(player); // finding 2411
    takesBehind(player, recordId, -count); // finding 1500 (what a declaration had taken off is off already: takesDeclared)
    const led = player.pendingAcquired;
    const have = led?.get(recordId) ?? 0;
    const fromCredit = Math.min(have, count);
    notePaidAhead(player, recordId, fromCredit); // finding 1500
    if (led && have > 0) {
      if (have - fromCredit > 0) led.set(recordId, have - fromCredit);
      else led.delete(recordId);
      playerStore.update(player.charId, () => {}); // finding 557: the record on disk may hold this gain
    }
    // The rest came out of the DECLARED pack, so the doc says so now rather than at the next
    // 2 s inventory diff: a player who dropped a thing for a friend and lost their connection
    // before that diff used to relog still holding it, the friend holding it too.
    const fromDoc = count - fromCredit;
    // OT3-513: what really left the pack (a drop, a put, a sale) is remembered, so declaring it
    // back later is a redeclare (core/departures.ts), not a budget-paid gain.
    const fromDocHeld = Math.min(fromDoc, playerStore.getCached(player.charId)?.inventory?.find((i) => i.id === recordId)?.n ?? 0);
    departures.depart(player, recordId, fromCredit + Math.max(0, fromDocHeld), Date.now(), true); // OT3-1522: a drop/put
    if (fromDoc <= 0) return awayStates;
    playerStore.update(player.charId, (doc) => {
      const inv = doc.inventory;
      const at = inv?.findIndex((i) => i.id === recordId) ?? -1;
      if (!inv || at < 0) return;
      markServerInv(doc, [recordId]); // OT3-278: a resume takes this count from the server
      const heldBefore = inv.reduce((s, i) => s + (i.id === recordId ? i.n : 0), 0); // OT3-1456: pickNamed's fresh pool
      const left = inv[at]!.n - fromDoc;
      if (left > 0) inv[at]!.n = left;
      else inv.splice(at, 1);
      // ...and its STATE (#236): the entries are one per stack, so the dropped count comes
      // off the tail -- whole entries while they fit, then the last one shrinks. Leaving them
      // restored the survivor of two same-record items with the dropped one's wear.
      let bucket = doc.itemStates?.[recordId];
      if (!bucket) return;
      if (named && named.length) {
        const picked = pickNamed(bucket, named, contentTable.itemMax(recordId), heldBefore);
        metrics.containerNamedStacks.inc({ op: 'put', result: picked.matched > 0 ? 'matched' : 'unmatched' });
        if (picked.matched > 0) bucket = doc.itemStates![recordId] = picked.bucket;
      }
      let debit = fromDoc;
      while (debit > 0 && bucket.length > 0) {
        const tail = bucket[bucket.length - 1]!;
        const size = tail.n ?? 1;
        if (size > debit) { gone.unshift({ ...tail, n: debit }); tail.n = size - debit; break; }
        gone.unshift(bucket.pop()!);
        debit -= size;
      }
      if (bucket.length === 0) delete doc.itemStates![recordId];
      checkRecordStates(doc, 'debit', player.name, { id: recordId }); // OT3-1022
    });
    // OT3-991: declared back with no source the server saw (a redeclare, core/departures.ts), a
    // stack is judged as one of these, not as a new item. Not by its soul: the stack is in the
    // world or a container now, still holding it, so a redeclared gem must not hold it too.
    pickedSoulsLeft(player, recordId, gone); // finding 2768
    parkLeftStates(player.charId, recordId, gone.map(({ soul: _soul, ...st }) => st));
    return [...awayStates, ...statefulStacks(gone)];
  };
  world.setInventoryDebit(debitInventory);
  // OT3-965: a human's drop or placement holds what the server's record of that stack holds
  // (core/dropstate.ts). The record speaks whenever there is one: while the peer reports the
  // avatar's states (the one-writer rule, playerstate.ts handleInventory) and, since OT3-968,
  // while its report is stale too (the declaration is judged per stack then, stalestates.ts:
  // the client is no longer the record's writer wholesale, so a client that withholds its input
  // frames cannot drop a soul its record does not hold). A claimed soul the record does not hold
  // is an anomaly (counted only: no honest client names one, but nothing is refused for it).
  world.dropState = (player, recordId, claim, fromInventory, count) => {
    if (fromInventory && player.charId) gainsBefore(playerStore, player, recordId); // finding 2773
    const doc = player.charId ? playerStore.getCached(player.charId) : undefined;
    const lc = recordId.toLowerCase();
    const key = doc?.itemStates ? Object.keys(doc.itemStates).find((k) => k.toLowerCase() === lc) : undefined;
    // OT3-992: a declaration that overtook this drop already took the stack off the record (the
    // debit right after is funded from what it took, spendLeft): the drop is one of the stacks
    // that declaration took, so it is judged against their parked states -- none parked, it was
    // a pristine one -- never against the claim alone (a worn sword dropped at full condition
    // was placed repaired) nor against a stack the pack still holds.
    const away = fromInventory && doc !== undefined && recentlyLeft(player, recordId) >= Math.max(1, count)
      ? declaredLeftStates(player.charId, recordId) : undefined;
    const r = dropStateOf({
      claim, bucket: away ?? (key ? doc!.itemStates![key] : undefined), recorded: doc !== undefined,
      pickedSoul: (soul) => takePickedSoul(player, recordId, soul, Date.now(),
        key !== undefined && doc!.itemStates![key]!.some((st) => st.soul?.toLowerCase() === soul.toLowerCase())), max: contentTable.itemMax(recordId),
      causes: dropRaiseCauses(player), // OT3-973: a raise needs a cause here too
    });
    metrics.dropStates.inc({ result: r.forgedSoul !== undefined ? 'forged_soul' : r.source });
    for (const u of r.unbelieved ?? []) {
      // OT3-973: observe -- the record's figure is placed, nothing is refused.
      metrics.raisedItemStates.inc({ result: `drop_kept_${u.field}` });
      moderation.noteAnomaly(player.accountKey, `drop_state_raise_${u.field}`);
      log('info', 'object.drop_state_raise_unbelieved', { player: player.name, account: player.accountKey, recordId, field: u.field, claimed: u.claimed, kept: u.kept });
    }
    if (r.forgedSoul !== undefined) {
      moderation.noteAnomaly(player.accountKey, 'drop_soul_forged');
      log('warn', 'object.drop_soul_forged', { player: player.name, account: player.accountKey, recordId, claimed: r.forgedSoul, fromInventory });
    }
    if (away) {
      // That parked stack is in the world now: spent (a redeclare is judged by it, soulless).
      const st = r.stack !== undefined ? away[r.stack] : undefined;
      if (st) {
        pickedSoulBack(player, recordId, { soul: st.soul }); // OT3-3843
        spendDeclaredLeft(player.charId, recordId, [{ ...st, n: Math.min(st.n !== undefined && st.n >= 1 ? st.n : 1, Math.max(1, count)) }]);
        log('debug', 'state.item_state_declared_away', { player: player.name, recordId, op: 'drop', stacks: 1 });
      }
      return r.state;
    }
    // The stack it came out of goes to the bucket's tail, which is where the debit right after
    // takes its state from (whole entries from the tail): the survivors keep their own states
    // and their order. Left in place, the tail stack's state left instead -- a soul gem dropped
    // empty took the filled one's soul off the record (the ground and the pack then both held it).
    if (fromInventory && key && r.stack !== undefined) {
      const at = r.stack;
      playerStore.update(player.charId, (d) => {
        const b = d.itemStates?.[key];
        if (!b || at >= b.length - 1) return;
        b.push(...b.splice(at, 1));
      }, 'sweep'); // the debit right after journals the doc
    }
    return r.state;
  };
  world.setModerationNote((accountKey, kind) => {
    if (REPLAY_NOTES.has(kind) && (roster.activeForAccount(accountKey)?.replaysUntil ?? 0) > Date.now()) { // finding 1445
      log('info', 'moderation.replay_not_noted', { kind });
      return;
    }
    moderation.noteAnomaly(accountKey, kind);
  });
  world.setPutEnforcement(config.economy.refuseUnownedPuts);
  world.pickpocket.mode = config.limits.pickpocketCheck; // OT3-386
  world.creditBack = (player, recordId, count, states) => {
    departures.arrive(player, recordId, count); // OT3-513: the put did not land: it never left
    playerStore.update(player.charId, (doc) => {
      const inv = (doc.inventory ??= []);
      const hit = inv.find((i) => i.id === recordId);
      const before = hit?.n ?? 0;
      if (hit) hit.n += count; else inv.push({ id: recordId, n: count });
      // OT3-969: the stacks the debit took come back with it, at the tail they left from.
      if (states && states.length) {
        const map = (doc.itemStates ??= {});
        const had = map[recordId] ?? [];
        map[recordId] = creditStates(had, states, before, count);
        stampItemStates(player, { [recordId]: had }, { [recordId]: map[recordId]! }, 'v');
      }
      takesBehind(player, recordId, count); // finding 1500: the debit had put them below an open pickup
      markServerInv(doc, [recordId]); // finding 2168: a page that never heard of it takes this count when it comes back
      checkRecordStates(doc, 'credit_back', player.name, { id: recordId }); // OT3-1022
    });
  };
  world.markInv = (player, recordId) => { // finding 2168
    if (player.charId) playerStore.update(player.charId, (doc) => markServerInv(doc, [recordId]));
  };
  world.takeBack = (player, recordId, count) => {
    const n = spendDeclaredAhead(player, recordId, count);
    if (n <= 0 || !playerStore.getCached(player.charId)) return;
    playerStore.update(player.charId, (doc) => {
      const inv = doc.inventory, lc = recordId.toLowerCase();
      const at = inv?.findIndex((i) => i.id.toLowerCase() === lc) ?? -1;
      if (!inv || at < 0) return;
      if (inv[at]!.n > n) inv[at]!.n -= n; else inv.splice(at, 1);
      markServerInv(doc, [recordId]);
      fitRecordStates(doc, { id: recordId });
    });
  };
  // OT3-278: an item moved between a cell and a character. The server-known side lands in the
  // character's doc now (a take/pickup credits it, a put debits it; a drop was debited by
  // setInventoryDebit above), and both docs reach disk together through the intent journal --
  // a crash in between used to dupe the item (chest restocked, pack kept it) or lose it.
  world.packCount = (player, recordId) => { // finding 915
    const k = takeKey(recordId);
    let n = 0;
    for (const i of playerStore.getCached(player.charId)?.inventory ?? []) if (takeKey(i.id) === k) n += i.n;
    for (const [id, c] of player.pendingAcquired ?? []) if (takeKey(id) === k) n += c;
    return n;
  };
  world.saveOpenTakes = (player) => { // finding 915
    if (playerStore.getCached(player.charId)) playerStore.update(player.charId, (doc) => { doc.openTakes = savedTakes(player); }, 'sweep');
  };
  world.tradeGold = (player, cellKey, n, goods = []) => {
    if (!player.charId || roster.inWorld().some((p) => p !== player && p.charId === player.charId)) return false; // back: that page tells its own
    playerStore.update(player.charId, (doc) => {
      const inv = (doc.inventory ??= []), at = inv.find((i) => i.id === GOLD_ID);
      const left = Math.max(0, (at?.n ?? 0) + n);
      if (at && left === 0) inv.splice(inv.indexOf(at), 1); else if (at) at.n = left; else if (left > 0) inv.push({ id: GOLD_ID, n: left });
      for (const g of goods) { // finding 2517
        const it = inv.find((i) => i.id.toLowerCase() === g.id);
        if (it) it.n += g.n; else inv.push({ id: g.id, n: g.n });
      }
      markServerInv(doc, [...(n !== 0 ? [GOLD_ID] : []), ...goods.map((g) => g.id)]);
    }, 'sweep');
    log('info', 'world.dropped_barter_paid', { by: player.name, n, ...(goods.length ? { goods } : {}), cellKey });
    world.valueMoved?.(player, cellKey); // both halves in one write
    return true;
  };
  world.takeUnpaid = (player, itemId, paid) => { // finding 1500
    let short = 0;
    if (paid > 0 && player.charId) playerStore.update(player.charId, (doc) => {
      const have = (doc.inventory ?? []).reduce((n, i) => n + (i.id === itemId ? i.n : 0), 0) + (player.pendingAcquired?.get(itemId) ?? 0) + recentlyLeft(player, itemId);
      short = Math.max(0, paid - have);
    }, 'sweep');
    if (paid > short) debitInventory(player, itemId, paid - short); // its report paid for a put: that came out of the pack after all
    if (player.charId && playerStore.getCached(player.charId)) playerStore.update(player.charId, (doc) => markServerInv(doc, [itemId]), 'sweep');
    return short;
  };
  world.valueMoved = (player, cellKey, credit) => {
    // (Finding 1500: a take that lands after its session ended is still the character's: update() reads the record back in.)
    if (player.system || !player.charId) return;
    if (!(credit && credit.n > 0) && !playerStore.getCached(player.charId)) {
      if (!credit) atomic.commitTogether({ cells: [cellKey], why: 'item_move' }); // a pickup undone at the session's end: the record is written and gone
      return;
    }
    let debited: ItemStateDoc[] | undefined;
    if (credit && credit.n < 0) debited = debitInventory(player, credit.id, -credit.n, credit.named);
    // (n = 0: a put already debited at request time: only the journal commit below)
    else if (credit && credit.n > 0) {
      departures.arrive(player, credit.id, credit.n); // OT3-513: a server-seen way back
      takesBehind(player, credit.id, credit.n); // finding 1500
      // OT3-886: a declaration that overtook this take already stored it (takesinflight.ts).
      // Finding 2518: `asked`: a thing off the ground that the page had asked for is in no pack before the answer: no declaration can have stored it.
      // Finding 2980: `since`: their own thing off the floor, the game had it first: what a pack has shown of it, or the page has reported, since they laid it down.
      const ahead = credit.asked ? 0 : credit.since ? credit.since.ahead : spendDeclaredAhead(player, credit.id, credit.n);
      if (ahead > 0) departures.overtaken(player, credit.id, ahead); // OT3-1522: the redeclare held for this way back
      // OT3-1523: enforce stored nothing of the held gain (it was withheld, not refused): any take
      // or pickup of the id is its way back.
      else if (departures.mode === 'enforce') departures.overtaken(player, credit.id, credit.n);
      // ...and of what was reported, what is not waiting for a pack any more has gone on, or a pack has told of it.
      const since = credit.since ? Math.max(0, credit.since.came - Math.max(0, (player.pendingAcquired?.get(credit.id) ?? 0) - ledgerOfOthers(player, credit.id))) : 0;
      const paid = since + spendPaidAhead(player, credit.id, credit.n - ahead - since); // finding 1500: its report has paid for a put already
      const add = credit.n - ahead - paid;
      // Finding 2768: of a thing picked up, what has gone on already is laid on nothing.
      let left = credit.n - paid;
      if (credit.since && ahead > 0) left = Math.min(left, add + (playerStore.getCached(player.charId)?.inventory ?? []).reduce((n, i) => n + (i.id.toLowerCase() === credit.id.toLowerCase() ? i.n : 0), 0)); // finding 2980
      const states = !credit.pickup || left >= credit.n ? credit.states
        : credit.states?.flatMap((st) => { const n = Math.min(st.n ?? 1, left); left -= n; return n > 0 ? [{ ...st, n }] : []; });
      // OT3-991: what that declaration stored from a parked state (the stack it judged as one that
      // had just left) was this take: it goes back to pristine, and the row's states below are laid on it.
      const restored = ahead > 0 ? takeRestored(player.charId, credit.id, ahead) : [];
      if (add > 0 || (states && states.length) || restored.length) playerStore.update(player.charId, (doc) => {
        const inv = (doc.inventory ??= []);
        const lc = credit.id.toLowerCase();
        const at = inv.find((i) => i.id.toLowerCase() === lc);
        const before = at?.n ?? 0;
        if (restored.length && doc.itemStates) {
          const key = Object.keys(doc.itemStates).find((k) => k.toLowerCase() === lc);
          if (key) {
            const had = doc.itemStates[key]!;
            const next = unrestore(had, restored);
            doc.itemStates[key] = next;
            stampItemStates(player, { [key]: had }, { [key]: next }, 'v');
          }
        }
        if (add > 0) {
          if (at) at.n += add; else inv.push({ id: credit.id, n: add });
          markServerInv(doc, [credit.id]); // OT3-278
        }
        // OT3-969: the row's states of what was taken are the taker's record now -- a filled gem
        // looted from a chest or a corpse stays filled on the record, the avatar, a trade, a
        // drop (OT3-965 judges a drop by this record) and the relog.
        if (states && states.length) {
          const map = (doc.itemStates ??= {});
          const key = Object.keys(map).find((k) => k.toLowerCase() === lc) ?? credit.id;
          const had = map[key] ?? [];
          const next = creditStates(had, states, before, add);
          map[key] = next;
          // A server change of the stack, stamped as the client's side (OT3-278): the avatar's body
          // applies it over its own copy, and a report it took before is stale for that stack.
          stampItemStates(player, { [key]: had }, { [key]: next }, 'v');
        }
        checkRecordStates(doc, 'credit', player.name, { id: credit.id }); // OT3-1022
      }, 'sweep');
      // OT3-1022: the record holds these units now: the server-seen credit the op left for them
      // explains no later declared gain (else the next take of the id a declaration overtakes is
      // stored by that declaration AND credited again when it lands).
      if (add + paid > 0) metrics.itemCreditsApplied.inc({ path: 'moved' }, itemSources.applied(player, credit.id, add + paid));
      // The client's own report of this take may already be in the ledger (it takes
      // optimistically) or still on its way: either way it must not count a second time.
      const led = player.pendingAcquired;
      const had = led?.get(credit.id) ?? 0;
      // Finding 1500: what of the ledger is this take: only what was reported of it. A reward of the same thing is on it as well,
      // and a report said again in a new session may not be on it at all: the reward was short by the take.
      const told = credit.pickup ? { early: had - ledgerOfOthers(player, credit.id), ignored: 0 } : reportedEarly(player, credit.id, credit.n);
      const fromLed = Math.min(had, credit.n - paid, Math.max(0, told.early - told.ignored));
      if (led && fromLed > 0) { if (had > fromLed) led.set(credit.id, had - fromLed); else led.delete(credit.id); }
      // Finding 1500: a declaration may have cleared a report of it that came while it waited for its cell.
      const rest = credit.n - Math.max(paid + fromLed, credit.pickup ? 0 : told.early);
      if (rest > 0) { const sc = (player.serverCredited ??= new Map()); sc.set(credit.id, (sc.get(credit.id) ?? 0) + rest); }
    }
    if (player.openTakes?.length) world.saveOpenTakes?.(player); // finding 1500: what this move put them on top of, for a killed server
    if (debited?.length) credit?.lay?.(debited); // finding 2510
    if (!credit?.more) atomic.commitTogether({ players: [...new Set([player.charId, ...(credit?.also ?? [])])], cells: [cellKey], why: 'item_move' });
    return debited;
  };

  // THE world peer, one resolver for every caller (input, avatar batches, bar/item reports,
  // AvatarState, PvP, anchors/authority). Assigned once simPeers exists (below); until then
  // it answers undefined. The supervisor's own spawn wins; else the LOWEST-id system peer --
  // stable across roster order, so two system peers cannot each be "the" peer to different
  // sites (that split brain sent input to one and authority to the other).
  let worldPeerImpl: () => Player | undefined = () => undefined;
  // OT3-99: faction titles for nameplates (PlayerTitles, on change).
  const titles = new Titles({ roster, factionsOf: (p) => playerStore.getCached(p.charId)?.factions,
    unverifiedOf: (p) => playerStore.getCached(p.charId)?.factionsUnverified, // OT3-278
    // OT3-504: level and friend cue on plates, per recipient ([presence] plateLevel / friendCue).
    levelOf: (p) => playerStore.getCached(p.charId)?.stats?.level,
    plateLevel: config.presence?.plateLevel, friendCue: config.presence?.friendCue,
    partyOf: (a) => { const party = socialStore.partyOf(a); return party ? new Set(party.members) : undefined; },
    friendsOf: (a) => new Set(socialStore.friendsOf(a).map((f) => f.account)) });
  // OT3-105: busy players (menus, dialogue). OT3-278: one presence rule (windows, hidden tab,
  // cell load; core/busy.ts); viewers get the nameplate marks. OT3-535 decision 4: busy is
  // SOCIAL ONLY. The peers are no longer sent PlayerBusy, so no NPC spares a player in a menu
  // (the peer's AI used it to skip a busy avatar as a fresh target).
  const busy: BusyFlags = new BusyFlags({
    now: () => Date.now(),
    config: config.presence,
    ...(config.rules.arrivalShield === true ? { arrival: new ArrivalShield({ // finding 1906
      now: () => Date.now(),
      setTimer: (fn, ms) => { const t = guardedTimeout('arrival_shield', fn, ms); t.unref?.(); return t; },
      clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
      protection,
      fighting: (p) => busy.inCombat(p.id) || combatLinger.inCombat(p),
      down: (id) => downed?.isDowned(id) === true || deathWait.isWaiting(id),
      toPeers: (body) => { for (const pr of allPeersImpl()) pr.peer.sendEvent('AvatarProtect', body); },
      changed: () => pushPvpPairs(),
    }) } : {}),
    notify: (p, b) => {
      downed?.onBusy(p, b);
      if (config.presence?.pvpShield !== false) pushPvpPairsSoon(); // integration: the peers' PvP table follows the shield
    },
    marks: (marks) => { for (const p of roster.inWorld()) if (p.system !== true) p.peer.sendEvent('PlayerBusyMarks', { marks: marks as unknown as never }); },
  });
  // OT3-202: per-region resolvers (assigned with worldPeerImpl once simPeers exists). With one
  // region these are all the same peer, so every call site behaves as it did.
  let peerForImpl: (cellKey?: string) => Player | undefined = () => undefined;
  let isPeerImpl: (p: Player) => boolean = () => false;
  let allPeersImpl: () => Player[] = () => [];
  // OT3-37: the dashboard's rolling restart, one region peer at a time (assigned below).
  let peerRollImpl: () => string[] | 'busy' = () => [];
  // OT3-193: per-region peer health and the cell -> region map, for the dashboard's live map.
  let peerHealthImpl: () => unknown[] = () => [];
  // OT3-278: assigned once the supervisor exists (below); /status and the dashboard read it.
  let simHealthImpl: SimHealth | undefined;
  let simRegionsImpl: () => Record<string, ReturnType<SimHealth['snapshot']>> | null = () => null;
  let clusterStatusImpl: () => ReturnType<ClusterMap['status']> | null = () => null; // OT3-501
  let regionOfImpl: (cellKey: string) => string | null = () => null;
  // OT3-278: observe-only item-source attribution (core/itemsource.ts).
  itemSources.mode = config.limits.itemSourceCheck;
  departures.mode = config.economy.redeclareCheck; // OT3-513
  // OT3-1523: an enforce-withheld put/drop redeclare whose take or pickup never came is flagged now.
  departures.onLate = (r) => {
    const online = roster.inWorld().find((q) => q.charId === r.charId);
    const who = online ?? ({ accountKey: r.account ?? '', charId: r.charId, peer: { sendEvent() {} } } as unknown as Player);
    if (!who.accountKey) return;
    refusals.refuse(who, 'inventory_redeclare', 'departed_item_declared_back', {
      flag: true, client: false, detail: { items: [{ item: r.id, refused: r.n, basis: r.basis, late: true }], ids: 1 },
    });
  };
  // OT3-547: the departures the previous process held at a graceful shutdown, read once.
  const departuresFile = join(opts.dataDir, 'departures.json');
  // OT3-556: the staff flags and recent refusals the previous process held, read once.
  const refusalsFile = join(opts.dataDir, 'refusals.json');
  { const n = refusals.load(refusalsFile); if (n > 0) log('info', 'refusals.restored', { flags: n }); }
  if (departures.mode !== 'off') {
    // OT3-673: no file = the previous process never closed (a crash; or a first boot, where the
    // trade ledger is empty): the departures of its last hour are rebuilt from the trades on disk.
    const closedCleanly = existsSync(departuresFile);
    const n = departures.load(departuresFile);
    if (n > 0) log('info', 'departures.restored', { entries: n });
    if (!closedCleanly) {
      try { const r = departures.rebuild(tradeLedger.after(Date.now() - DEPARTURE_MS)); if (r > 0) log('warn', 'departures.rebuilt_after_crash', { entries: r }); }
      catch (err) { log('warn', 'departures.rebuild_failed', { error: String(err) }); }
    }
  }
  cureCheck.mode = config.limits.cureCheck; // OT3-322
  blessings.castsOf = (cellKey, refKey) => contentTable.blessingCasts(cellKey, refKey); // OT3-945
  statRaises.raisesOf = (cellKey, refKey) => contentTable.statRaisesOf(cellKey, refKey); // finding 192
  dialogueSales.goldFor = (id) => contentTable.dialogueSaleOf(id); // finding 193
  // OT3-322: what each cause's magic does. A table without effects = causes only. An id the
  // table knows as an item or spell with no effects cures nothing ([]); a custom record (brewed
  // potion, spellmaker spell, self-made enchantment) is read from its own effect list.
  if (contentTable.hasEffects()) {
    cureCheck.effectsOf = (id) => contentTable.effectsOf(id)
      ?? customEffects(recordStore.get(id)?.data)
      ?? (id.startsWith('$') || id.startsWith('Generated:') ? undefined
        : contentTable.isKnownItem(id) || contentTable.isKnownSpell(id) ? [] : undefined);
    cureCheck.dialogueEffects = (speaker) => contentTable.dialogueEffects(speaker);
    // OT3-951: who the player really talks to -- a placed speaker (speaker-refs.json) where the
    // files put it or where the holder streams it, or a runtime actor the holder placed; never `rid`.
    cureCheck.speakerOf = (cellKey, refKey) => {
      if (parseRefKey(refKey)?.kind === 'net') return world.netActorRecord(cellKey, refKey);
      const sp = contentTable.speakerRef(refKey);
      if (!sp) return undefined;
      return cellsVisible(cellKey.toLowerCase(), sp.cell) || world.actorStreamedIn(cellKey, refKey) ? sp.id : undefined;
    };
    // OT3-946: a worn item's constant enchantment: the content table's list, or a player-made item
    // (its `enchant` names a custom enchantment of type 3, ConstantEffect).
    cureCheck.constantEffectsOf = (id) => {
      if (contentTable.isConstantCure(id)) return contentTable.effectsOf(id);
      const ench = (recordStore.get(id)?.data as { enchant?: unknown } | undefined)?.enchant;
      if (typeof ench !== 'string') return undefined;
      const e = recordStore.get(ench)?.data as { type?: unknown } | undefined;
      return e?.type === 3 ? customEffects(e) : undefined;
    };
  } else {
    cureCheck.effectsOf = cureCheck.dialogueEffects = cureCheck.constantEffectsOf = cureCheck.speakerOf = undefined;
  }
  const cureTick = guardedInterval('cures', () => cureCheck.sweep(), 500);
  (cureTick as { unref?: () => void }).unref?.();
  // OT3-953: a blocked event loop names itself (server.loop_stalled).
  const loopWatch = new LoopWatch(() => performance.now(), undefined, undefined, () => Date.now());
  const loopTick = guardedInterval('loop_watch', () => loopWatch.tick(), LOOP_TICK_MS);
  (loopTick as { unref?: () => void }).unref?.();
  const loopHold = new LoopHold(config.server.holdJoinsLoopMs), stopLoopHold = loopHold.watch(() => roster.humanCount); // finding 1026
  const simHold = new SimHold(config.server.holdJoinsSimReal, HOLD_WINDOW_MS); // finding 1038
  const valveWaiters = new ValveWaiters(); // finding 2152
  castCheck.mode = config.limits.castCheck; // casting plausibility, observe only
  castCheck.isFree = (id) => contentTable.castsFree(id);
  progressCheck.mode = config.limits.progressCheck; // OT3-384, observe only
  progressCheck.spellMode = config.limits.spellCheck; // OT3-383, observe only
  const itemSourceTick = guardedInterval('item_sources', beat({
    itemSources: () => itemSources.sweep(),
    departures: () => departures.sweep(), // OT3-1522: held redeclares whose way back never came
    // OT3-668: a service fee the pack was never seen to pay, noted once its window has passed,
    // also for a player who declares nothing more (feepair.ts).
    unpaidFees: () => {
      for (const p of roster.inWorld()) {
        const late = p.system ? undefined : unpaidFee(p);
        if (late) noteUnpaidFee((a, k) => moderation.noteAnomaly(a, k), p, late);
      }
    },
  }), 5_000);
  (itemSourceTick as { unref?: () => void }).unref?.();
  // OT3-379: money supply, wealth spread and merchant purses, one slice of saved rows per tick.
  const econStats = new EconStats({ source: sqliteEconSource(join(sharedDir, 'players.db'), join(opts.dataDir, 'world', 'world.db')) });
  const econUnhooks = econStats.hookMetrics();
  const econTick = guardedInterval('economy', () => econStats.tick(), ECON_TICK_MS);
  // OT3-3142: a room that is never empty is never read again, and kept the copies of everybody who was ever there. One after
  // the other: each goes behind its own room's ops.
  const tidyTick = guardedInterval('cell_tidy', async () => {
    for (const cellKey of cellStore.loadedCells()) await world.inCellQueue(cellKey, () => { cellStore.tidyLoaded(cellKey); });
  }, 86_400_000);
  (econTick as { unref?: () => void }).unref?.();
  // OT3-278: a body hurt by the peer just before its session closed stays a while (core/combatlinger.ts).
  const combatLinger = new CombatLinger({
    now: () => Date.now(),
    windowMs: config.limits.combatLogWindowSec * 1000,
    lingerMs: config.limits.combatLogLingerSec * 1000,
    downed: (id) => downed?.isDowned(id) ?? false,
    announceLeave: (id) => roster.announceLeave(id),
    writeBars: (charId, bars, dead) => playerStore.update(charId, (doc) => {
      deathWait.noteHealth(doc, bars.hp.c); // finding 2600
      doc.stats = { ...doc.stats, dynamic: { hp: bars.hp, mp: bars.mp, ft: bars.ft } };
    }, dead ? 'now' : 'sweep'),
    release: (charId) => void playerStore.releaseCached(charId),
    online: (charId) => roster.inWorldAs(charId).length > 0,
  });
  // Finding 1306: nobody is hurt while a story movie plays for them.
  const storyMovies = new StoryMovies({
    setTimer: (fn, ms) => { const t = guardedTimeout('story_movie', fn, ms); t.unref?.(); return t; },
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    protection,
    doc: (charId) => playerStore.getCached(charId),
    save: (charId, seen) => { playerStore.update(charId, (doc) => { doc.movies = seen; }, 'now'); },
    fighting: (p) => busy.inCombat(p.id) || combatLinger.inCombat(p),
    down: (id) => downed?.isDowned(id) === true || deathWait.isWaiting(id),
    time: () => cellStore.worldM7().time,
    rested: (doc) => clockOffsetHours(ownHours(doc), config.rules.restSky, config.rules.restClock ?? 'character'),
    toPeers: (body) => { for (const pr of allPeersImpl()) pr.peer.sendEvent('AvatarProtect', body); },
    changed: () => pushPvpPairs(),
  });
  const peerQuarantine = new PeerQuarantine({
    enabled: config.limits.peerCrashQuarantine, ringSize: 64, inflightMs: 10_000,
    windowMs: config.limits.peerCrashWindowMin * 60_000, strikes: 2,
    poison: config.limits.peerPoisonCheck, poisonTtlMs: config.limits.peerPoisonHours * 3600_000, // OT3-391
  });
  // OT3-391: record ids bound for the sim peer, checked against the content this world runs.
  const peerGuard = new PeerGuard({
    mode: config.limits.peerRecordIdCheck,
    isKnownItem: (id) => knownItem(id),
    isKnownSpell: (id) => contentTable.isKnownSpell(id)
      || (/^mp_[a-z]+_\d+$/i.test(id) && recordStore.get(id.toLowerCase()) !== undefined),
    knownRace: (id) => contentTable.knownRace(id),
    knownClass: (id) => contentTable.knownClass(id),
  });
  const stateCtx: StateCtx = {
    combatLinger,
    onDamaged: (p) => busy.damaged(p),
    killEffects, // OT3-319: a bystander's OnDeath AddItem is counted
    worldPeer: () => worldPeerImpl(),
    peerFor: (ck) => peerForImpl(ck),
    peersNear: (ck) => { // OT3-501: every peer that drives a body of a player standing there
      const near = ctx.peersNear?.(ck);
      if (near !== undefined) return near;
      const one = peerForImpl(ck);
      return one ? [one] : [];
    },
    isPeer: (p) => isPeerImpl(p),
    roster,
    store: playerStore,
    harness: config.limits.harness,
    clientAuthority: config.limits.clientAuthority, // the WoW model: the owner's fall damage (hp.fall) is taken
    fought: (a, b) => company.fought(a.accountKey, b.accountKey), // finding 2290
    holderOf: (cellKey) => world.holderOf(cellKey), // bars only from an avatar the peer simulates
    constantRanges: (id) => { // finding 916: a player-made item's constant enchantment
      const ench = (recordStore.get(id)?.data as { enchant?: unknown } | undefined)?.enchant;
      const d = typeof ench === 'string' ? recordStore.get(ench)?.data as { type?: unknown; effects?: unknown } | undefined : undefined;
      if (d?.type !== 3 || !Array.isArray(d.effects)) return undefined;
      return (d.effects as { magnitudeMin?: number; magnitudeMax?: number }[]).map((e) => [e.magnitudeMin ?? 0, e.magnitudeMax ?? 0] as const);
    },
    magickaRaise: (id) => { // finding 1870: a player-made item's enchantment, or the content's record
      const ench = (recordStore.get(id)?.data as { enchant?: unknown } | undefined)?.enchant;
      if (typeof ench !== 'string') return contentTable.magickaRaise(id);
      const d = recordStore.get(ench)?.data as { type?: unknown; effects?: unknown } | undefined;
      return d && { ...raiseOfEffects(d.effects), worn: d.type === 3 };
    },
    recordOf: (id) => recordStore.get(id), // #359: active-effect adds budgeted by real magnitude
    isKnownItem: (id) => knownItem(id), // P4: invented record ids are dropped
    isKnownSpell: (id) => contentTable.isKnownSpell(id), // OT3-9: invented spell ids are refused
    knownRace: (id) => contentTable.knownRace(id), // OT3-278 (wire F5)
    knownClass: (id) => contentTable.knownClass(id),
    spellType: (id) => contentTable.spellType(id), // OT3-322: what a client may drop from its book
    spellMag: (id) => contentTable.spellBounds(id)?.mag, // finding 989: an ability's own points
    itemMax: (id) => contentTable.itemMax(id), // OT3-322 (M1): condition/charge clamped to the record
    itemValue: (id) => world.itemValue?.(id), // finding 156: a purse rise explains bought units
    itemEffects: (id) => contentTable.effectsOf(id), // finding 157: a brew's ingredients
    ownKind: (id) => contentTable.ownKind(id), // OT3-973: a client's `own` tag checked against the record
    respawnOwed: (p) => downed?.respawnOwed(p) === true || deathWait.isWaiting(p.id), // OT3-322 (M2) / OT3-1076: no heal off 0 before the respawn
    adoptResumedDeath: (p) => deathWait.adoptResumed(p), // finding 722
    noteHealth: (doc, hp) => deathWait.noteHealth(doc, hp), // finding 2600
    chargenCeiling: (a) => contentTable.chargenCeiling(a), // OT3-9: creation's stats, clamped at ChargenComplete
    chargenCeilingCheck: () => config.limits.chargenCeilingCheck, // OT3-654: observe until a playtest says
    // Chargen named the character: put that name on the slot, replacing the placeholder the
    // slot was auto-created with. Only ever an upgrade — a slot the player already named is
    // left alone.
    // Same sink the movement envelope feeds: anomalies are what moderation acts on.
    noteAnomaly: (accountKey, kind) => moderation.noteAnomaly(accountKey, kind),
    touchTalk: (refKey, playerId) => quests.touchTalk(refKey, playerId), // OT3-1063 finding 222 (quests is made below; called later)
    goldFell: (charId, n, was) => world.packGoldFell(charId, n, was), // finding 1960
    lineGave: (player, id) => { const who = handsOverTo(player, id); if (who !== undefined) questLoot.noteTalk(player.charId, who, id, true); }, // finding 1389 (made below; called later)
    leftInTalk: (player, ids) => { for (const id of ids) { const who = handsOverTo(player, id); if (who !== undefined) questLoot.noteTalk(player.charId, who, id, false); } },
    packDeclared: (player) => quests.packCame(player), // findings 884, 2685
    // Finding 102: the slots, then the names other characters still in creation have taken (no
    // slot is written until ChargenComplete, so two friends in creation at once both got one name).
    characterNameRefusal: (player, name) => accounts.characterNameRefusalMsg(name, player.accountKey)
      ?? (nameHeldInCreation(name, player.accountKey, roster.inWorld()
        .filter((p) => p.id !== player.id && p.inChargen === true && p.system !== true && p.bot !== true)
        .map((p) => ({ accountKey: p.accountKey, name: playerStore.getCached(p.charId)?.appearance?.name })))
        ? msg('srv.name.taken') : null),
    onCharacterNamed: (player, name) => {
      // TRACKED: this writes the name the player typed in chargen onto their slot. Untracked,
      // a shutdown landing between the read and the write both loses the name and throws from
      // a detached promise onto a closed database — the same shape as the ChargenComplete bug.
      track(accounts.get(player.accountKey).then((account) => {
        if (account) accounts.nameCharacter(account, player.charId, name);
      }));
    },
    onPlayerDeath: (player) => {
      // OT3-294: going down is ONE death event. The 5 s resend while downed (or racing the
      // stand-up) changes nothing: core/downed.ts already answers it 'resend', and nothing
      // else may count it either. downed is undefined with [rules] downed = false.
      if (downed?.isRepeatDeath(player.id)) {
        log('debug', 'downed.death_resend', { id: player.id });
        return;
      }
      // OT3-1076: a death being waited out (its 5 s resend, or the body a relog brought back dead)
      // is told the time left again and is no new death; the resend racing its respawn is answered by
      // that respawn (finding 2807), the next one gets it again. None counts, logs or reaches a plugin.
      const report = deathWait.onDeathReport(player);
      if (report !== 'new') {
        log('debug', 'deathwait.death_report', { id: player.id, report });
        return;
      }
      // #35: PvP attribution -- the last player to land a harmful hit, if within 10 s.
      const hit = player.lastHitBy;
      const killedBy = hit && Date.now() - hit.at < 10_000 ? { id: hit.id, name: hit.name } : undefined;
      log('info', 'player.death', { id: player.id, name: player.name, ...(killedBy ? { killedBy } : {}) });
      // A dead player is out of the conversation: the client tears the Dialogue window
      // down, so an NPC still locked to the corpse would refuse everyone else until the
      // cell changed (backlog 33). `quests` is declared below; this runs long after.
      quests.releaseDialogueLocks(player.id);
      // Finding 370: and out of the trade. The downed machine's onDown ends it; with [rules] downed
      // = false the trade stayed open against the corpse for the whole death wait.
      trades.end(player, 'downed');

      hooks.playerDeath({ id: player.id, name: player.name, rank: player.rank });
    },
  };

  const combat = new Combat({
    roster,
    actorHit: (p, ck, refKey) => {
      // Finding 2265: on whoever walks with a player this one may not fight, the simulator lets no harm of theirs land (962, 963): that was no blow.
      const copyOf = world.variantRouteFor(p, ck, refKey), leads = copyOf === undefined ? undefined : world.variants.get(ck, refKey, copyOf)?.follow;
      if (leads !== undefined && leads !== p.id && roster.get(leads) && !pvpRuleNow.allow(p.id, leads)) return;
      killEffects.noteFight(refKey, p.id); // OT3-319 assists
      world.noteBlow(p, ck, refKey); // finding 860
      // OT3-715: a relayed spell's blow makes its caster a fighter of the actor (forced greetings).
      const ref = parseRefKey(refKey);
      if (ref) quests.noteFought(p, ck, ref, world.variantRouteFor(p, ck, refKey));
    },
    worldPeer: () => worldPeerImpl(),
    peerFor: (ck) => peerForImpl(ck),
    peersNear: (ck) => ctx.peersNear?.(ck) ?? [], // OT3-500: border hits
    maxHitDamage: config.limits.maxHitDamage,
    harness: config.limits.harness,
    holderOf: (cellKey) => world.holderOf(cellKey),
    epochOf: (cellKey) => world.epochOf(cellKey),
    refPresentFor: (p, cellKey, refKey) => world.refPresentFor(p, cellKey, refKey), // OT3-267
    actorElsewhere: (cellKey, refKey, p) => world.actorStreamedElsewhere(cellKey, refKey, p), // OT3-566
    refHome: (p, cellKey, refKey) => world.refHome(p, cellKey, refKey), // finding 1990
    deadTarget: (p, cellKey, refKey) => { // OT3-1163
      const deathNo = world.recordedDeath(cellKey, refKey);
      if (deathNo === undefined) return false;
      world.retellDeath(p, cellKey, refKey, deathNo);
      return true;
    },
    cappedHides: (p, cellKey, refKey) => world.cappedHides(p, cellKey, refKey), // OT3-400
    variantRouteFor: (p, cellKey, refKey) => world.variantRouteFor(p, cellKey, refKey), // OT3-268
    ghostFight: (p, cellKey, refKey, vphase) => world.engageGhost(p, 'fight', cellKey, refKey, { vphase }), // OT3-274
    allowPlayerHit: (attacker, victimId, name) => {
      const may = hooks.playerHit({ id: attacker.id, name: attacker.name, rank: attacker.rank }, victimId, name);
      const victim = may ? roster.get(victimId) : undefined;
      if (victim && attacker.system !== true) company.fought(attacker.accountKey, victim.accountKey); // finding 2290
      return may;
    },
    revive: (healer, victimId) =>
      hooks.playerRevive({ id: healer.id, name: healer.name, rank: healer.rank }, victimId),
    // OT3-584: what a cast's record really does (a revive needs a real Restore Health).
    effectsOf: (id) => (cureCheck.effectsOf?.(id) ?? customEffects(recordStore.get(id)?.data))?.map((e) => e[0]),
    sameParty: (a, b) => { const party = api.partyIdOf!(a); return party !== undefined && party === api.partyIdOf!(b); }, // finding 965
    isDowned: (id) => downed?.isDowned(id) ?? false, // OT3-294
    untouchable,
    pvpShielded: (id) => busy.pvpShielded(id), // OT3-278: busy/away/arriving
    onAttack: (p) => busy.acted(p), // OT3-278: your own attack ends arrival grace and busy
    spellBounds: (id) => {
      const known = contentTable.spellBounds(id);
      if (known) return known;
      // A spellmaker record carries its own effects (RecordStore, #359).
      const fx = (recordStore.get(id)?.data as { effects?: { magnitudeMax?: unknown; duration?: unknown }[] } | undefined)?.effects;
      if (!Array.isArray(fx)) return undefined;
      const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
      return { mag: Math.max(0, ...fx.map((e) => num(e.magnitudeMax))), dur: Math.max(0, ...fx.map((e) => num(e.duration))) };
    },
    knowsSource: (caster, id) => {
      const doc = playerStore.getCached(caster.charId);
      // Case-blind: engine record ids are, and a spell the client names "Fireball" is the doc's "fireball".
      const want = id.toLowerCase();
      if (doc?.spells?.some((s) => s.toLowerCase() === want)) return 'spell';
      if (doc?.inventory?.some((i) => i.id.toLowerCase() === want) === true) return 'item';
      // OT3-1063 (sp-with-friends 007): ...or an item that has just left the pack or not reached
      // the doc yet. Reading the LAST scroll used it up, and the use is declared at once
      // (identity.lua usedNow): the bolt's hit a second later found no scroll and was dropped
      // ('spell not known to the caster') -- the enemy took nothing. A scroll looted and read
      // before the next declaration was never in the doc at all (pendingAcquired).
      const now = Date.now();
      for (const [id, at] of caster.recentlyUsed ?? []) if (now - at <= RECENT_USE_SOURCE_MS && id.toLowerCase() === want) return 'item';
      for (const [id, n] of caster.pendingAcquired ?? []) if (n > 0 && id.toLowerCase() === want) return 'item';
      return false;
    },
  });

  // Deliver swings that were parked while a cell had no simulator (combat.ts `hold`). Wired
  // here because the world is built before the combat relay and neither should import the other.
  world.onHolderGained = (cellKey) => { combat.flushCell(cellKey); quests.replayHolds(cellKey); }; // finding 866

  // OT3-91: helpers (party members the quest credit gave nothing) are paid gold, via the ledger.
  const helperRewards = new HelperRewards({
    now: () => Date.now(),
    levelOf: (p) => levelOf(p),
    mentorOk: (p) => socialStore.getMentor(p.accountKey) !== 'revoked',
    give: (p, gold, note) => {
      hintGold(p, 'quest');
      itemSources.credit(p, 'reward', GOLD_ID, gold); // OT3-278
      giveItem(p, playerStore, GOLD_ID, gold, coded('note', note));
    },
    ledger: (e) => tradeLedger.write(e),
    history: (ts) => tradeLedger.since(ts, 'server:helper'),
    oncePerStep: () => config.rules.helperGold === 'step', // finding 1797
  });
  // OT3-350: built once per loaded table (the table object changes only on a reload).
  // OT3-607: plus the self-gating scripts (the scan's implicit Enable/Disable). Only while the
  // server drops the peer's unattributed toggle of a phase ref (peerUnattributedPhase = "drop"):
  // under "hold" that toggle is the shared world's after 3 s, so the peer must still make it.
  // OT3-665: and the scripts' explicit toggles of another phase ref by name, as pairs.
  let peerClassesOf: { table: ScriptClassLists | undefined; self: ReadonlySet<string> | undefined; refs: ReadonlySet<string> | undefined; out: ScriptClassLists | undefined } | undefined;
  const peerScriptClasses = (): ScriptClassLists | undefined => {
    if (config.sharing.scriptClasses) return undefined;
    const table = contentTable.scriptClasses;
    const drop = config.sharing.peerUnattributedPhase === 'drop';
    const self = drop ? contentTable.effectTables?.selfToggles : undefined;
    const refs = drop ? contentTable.effectTables?.refToggles : undefined;
    if (!peerClassesOf || peerClassesOf.table !== table || peerClassesOf.self !== self || peerClassesOf.refs !== refs) {
      peerClassesOf = { table, self, refs, out: peerOnlyScriptClasses(table, config.sharing.peerClientScripts, self, refs, contentTable.effectTables?.baseSelfDisablers) };
      if (peerClassesOf.out) log('info', 'content_table.peer_script_classes', { client: peerClassesOf.out.client.length,
        selfGates: peerClassesOf.out.selfGates?.length ?? 0, refGates: peerClassesOf.out.refGates?.length ?? 0 });
    }
    return peerClassesOf.out;
  };
  // OT3-153: likewise, the client-class ids [sharing] ownLocalScripts names (class table off only).
  let ownLocalOf: { table: ScriptClassLists | undefined; out: string[] } | undefined;
  const ownLocalScripts = (): string[] | undefined => {
    if (config.sharing.scriptClasses) return undefined;
    const table = contentTable.scriptClasses;
    // OT3-777: and, with personalDayCounters, the day counters (client class then), so a
    // character's own count and its currentDay survive a cell reload.
    // Findings 1280, 1391: and those that may not forget (scriptsToKeep), whatever the config's own list says.
    const patterns = [...config.sharing.ownLocalScripts, ...contentTable.scriptsToKeep(), ...(config.sharing.personalDayCounters ? contentTable.dayCounterScripts : [])];
    if (!ownLocalOf || ownLocalOf.table !== table) ownLocalOf = { table, out: ownLocalScriptIds(table, patterns) };
    return ownLocalOf.out;
  };
  // OT3-681 / OT3-717: the scripts that run in a character's world: every local script, and the
  // global scripts running for them (their doc's `scripts`).
  const runsFor = (doc: { scripts?: string[] } | undefined): ((script: string) => boolean) => {
    const running = new Set((doc?.scripts ?? []).map((x) => x.toLowerCase()));
    return (script) => contentTable.isLocalScript(script) || running.has(script);
  };
  // OT3-723: the character's view of the refs a script can Enable, mirrored into their client's
  // engine for the cells their screen does not show (phase/viewmirror.ts), so an Enable under a
  // gate the server cannot judge (a global, a timer, a distance) is a real change there and is
  // reported. Their OWN facts only; never the sim peer; never a chargen cell.
  const viewMirror: ViewMirrorDeps = { targets: () => contentTable.enableTargets(), baseOf: (ck) => cellStore.peekEnabled(ck),
    // OT3-794 (s716): the same base the world reads (worldstate.ts baseOnOf): a row-less ref whose own
    // script hides it on a fresh journal is off, so a dialogue Enable in a cell not loaded is a change.
    baseOffByDefault: (ck, rk) => {
      const rec = contentTable.phaseRefId(ck, rk);
      return rec !== undefined && contentTable.effectTables?.baseSelfDisabled.has(rec.toLowerCase()) === true;
    } };
  const sendPhaseView = (p: Player): void => {
    if (p.system === true || !p.charId) return;
    const doc = playerStore.getCached(p.charId);
    const skip = (ck: string): boolean => isChargenCell(ck) || cellsVisible(p.cellKey, ck);
    // Finding 117 (OT3-1580): + the character's own locals a client script reads across cells. Finding 2541: those of the room
    // they stand in too: at a resume (a page loaded anew) its state follows RestoreDone, and the scripts are let go by then.
    const members = memberReplay(doc?.memberVars, (rk) => contentTable.memberRestoreOf(rk), isChargenCell, contentTable.isMenuWait.bind(contentTable)); // + finding 130's member-writes; finding 171
    const nm = Object.keys(members).length;
    if (contentTable.enableTargets().size === 0 && nm === 0) return; // no tables: nothing a script enables
    const cells = contentTable.enableTargets().size === 0 ? {} : mirrorFor(viewMirror, doc?.facts, skip);
    const n = Object.values(cells).reduce((a, l) => a + l.length, 0);
    log('info', 'phase.view_mirror', { charId: p.charId, cells: Object.keys(cells).length, off: n, memberCells: nm });
    p.peer.sendEvent('PhaseView', { full: true, cells, ...(nm > 0 ? { members } : {}) } as unknown as JsLike);
  };
  /** Finding 2320: what a scene showed or took away on a page that could not say so. */
  const endScenes = (p: Player): void => {
    if (!config.sharing.stageEnables) return;
    for (const r of owedByScenes({ phaseRefsOf: (id) => contentTable.phaseRefsOf(id), scriptPlace: (s) => contentTable.clientLocalPlace(s) }, playerStore.getCached(p.charId))) {
      log('info', 'quest.scene_ended', { charId: p.charId, cellKey: r.cellKey, refKey: r.refKey, show: r.show, script: r.script });
      if (r.show) world.stageEnable(p, r.cellKey, r.refKey, r.script); else world.stageHide(p, r.cellKey, r.refKey, r.script);
    }
  };
  const quests = new Quests({
    clockOffsetOf: (hours) => clockOffsetHours(hours, config.rules.restSky, config.rules.restClock ?? 'character'), // OT3-1063 finding 100
    // OT3-267; OT3-268: a viewer in a variant's phase may talk to / activate the NPC (the variant).
    phaseRefused: (p, name, cellKey, refKey) => world.variantRouteFor(p, cellKey, refKey) === undefined && world.phaseRefused(p, name, cellKey, refKey),
    ownBody: (p, cellKey, refKey) => world.ownBody(p, cellKey, refKey), // finding 2912
    deadFor: (p, cellKey, refKey) => factsOf(worldCharOf(p, cellKey))?.[cellKey]?.[refKey]?.t === 'dead', // finding 775
    variantRoute: (p, cellKey, refKey) => world.variantRouteFor(p, cellKey, refKey), // OT3-269: the lock is per (ref, phase)
    comingCopy: (p, cellKey, refKey) => world.comingCopy(p, cellKey, refKey), // finding 1992
    ownCopyNextDoor: (p, cellKey, refKey) => world.ownCopyNextDoor(p, cellKey, refKey), // OT3-3528
    seesShared: (p, cellKey, refKey) => { // finding 1504
      const f = factsOf(worldCharOf(p, cellKey))?.[cellKey]?.[refKey];
      return !(f?.t === 'moved' && f.cell !== cellKey) && world.variantRouteFor(p, cellKey, refKey) === undefined && world.refPresentFor(p, cellKey, refKey);
    },
    arrivals: (p, cellKey) => world.viewerArrivals?.(worldCharOf(p, cellKey), cellKey),
    // OT3-274: ghosts for whoever's phase lacks what they talk to / use.
    ghostEngage: (p, kind, cellKey, refKey, vphase) =>
      world.engageGhost(p, kind, cellKey, refKey, { ...(vphase !== undefined ? { vphase } : {}), ...(kind === 'use' ? { pulse: true } : {}) }),
    ghostRelease: (id, refKey) => world.ghosts.release(id, 'talk', refKey),
    helperReward: (w, h, q, i) => void helperRewards.reward(w, h, q, i),
    partyCreditRule: () => config.rules.partyCredit ?? 'adjacent', // OT3-278
    partyHoldSteps: () => config.rules.partyHoldSteps === true, // finding 1604
    // OT3-584: with the tables loaded, a quest they do not list has no stages ([]), so a made-up
    // quest id earns no helper gold; with no tables, undefined (nothing is checked).
    questName: (q) => contentTable.questName(q), // finding 2868
    questStages: (q) => (contentTable.effectTables ? contentTable.effectTables.questStages.get(q) ?? [] : undefined),
    unlistedStage: (q, i) => contentTable.effectTables?.unlistedStages.get(q)?.has(i) === true, // OT3-661
    alternativeStages: (q, a, b) => contentTable.effectTables?.stageAlternatives?.get(q)?.has(`${a}:${b}`) === true, // OT3-1463
    stageTopics: (q, i) => contentTable.effectTables?.stageTopics?.get(`${q}:${i}`), // OT3-1063 finding 085
    stageMaps: (q, i) => contentTable.effectTables?.stageMaps?.get(`${q}:${i}`), // finding 558
    stageStanding: (q, i) => contentTable.effectTables?.stageStanding?.get(`${q}:${i}`), // OT3-1063 finding 086
    stageGlobals: (q, i) => contentTable.effectTables?.stageGlobals?.get(`${q}:${i}`), // OT3-1063 finding 087
    stageItems: (q, i) => contentTable.effectTables?.stageItems?.get(`${q}:${i}`), // OT3-1063 finding 095
    stageWriters: (q, i) => contentTable.effectTables?.stageWriters?.get(`${q}:${i}`), // OT3-1063 finding 096
    stageLocals: (q, i) => contentTable.effectTables?.stageLocals?.get(`${q}:${i}`), // OT3-1063 finding 096
    stageScripts: (q, i) => contentTable.effectTables?.stageScripts?.get(`${q}:${i}`), // OT3-1063 finding 097
    stageFound: (q, i) => contentTable.effectTables?.stageFound?.get(`${q}:${i}`), // finding 1601
    stageHandIn: (q, i) => contentTable.effectTables?.stageHandIn?.get(`${q}:${i}`), // finding 1620
    carriedGold: (q) => contentTable.effectTables?.carriedGold?.get(q), // finding 2685
    takeCarried: (p, n, q) => {
      if (p.owedGives?.some((g) => g.id.toLowerCase() === GOLD_ID) || Date.now() < (p.tradeHoldUntil ?? 0)) return undefined; // the pack is about to change: the next one
      const held = (playerStore.getCached(p.charId)?.inventory ?? []).reduce((k, x) => (x.id.toLowerCase() === GOLD_ID ? k + x.n : k), p.pendingAcquired?.get(GOLD_ID) ?? 0);
      const table = trades.lockedFor(p, GOLD_ID), take = Math.min(n, held);
      if (table > 0 && held - table < take) return undefined; // on the table of a trade
      if (take <= 0) return 0;
      return trades.charge(p, [{ id: GOLD_ID, n: take }], `carried ${q}`) === 'ok' ? take : undefined;
    },
    stageFell: (q, i) => contentTable.effectTables?.stageFell?.get(`${q}:${i}`), // finding 1800
    creditItem: (m, item, count, q, i, line) => { // OT3-1063 finding 095
      if (item === GOLD_ID) hintGold(m, 'quest'); // finding 2685
      itemSources.credit(m, 'reward', item, count);
      tradeLedger.write({ id: 0, ts: Date.now(), reason: `party credit item: ${q}@${i}`,
        a: { char: 'server:questcredit', name: 'party quest credit', gave: [{ id: item, n: count }] }, b: { char: m.charId, name: m.name, gave: [] } });
      // OT3-1063 (finding 098): owed until a declaration shows it; a logout before that folds it into the doc.
      if (line && quests.talkingOrJustTalked(m.id)) giveLineItem(m, playerStore, item, count, q, i); // finding 2220
      else giveItem(m, playerStore, item, count);
    },
    stageSpells: (q, i) => contentTable.effectTables?.stageSpells?.get(`${q}:${i}`), // OT3-1063 finding 109
    vampireChanged: (p) => vampireChanged(stateCtx, p), // finding 1261
    creditSpells: (m, add, remove, q, i) => { // OT3-1063 finding 109: the line's spells, on the record first
      const rm = new Set(remove.map((id) => id.toLowerCase()));
      const removed: string[] = [];
      playerStore.update(m.charId, (doc) => {
        const src: Record<string, 'c' | 'p'> = Object.assign(Object.create(null), doc.spellSrc ?? {});
        const kept = (doc.spells ?? []).filter((id) => {
          if (!rm.has(id.toLowerCase())) return true;
          removed.push(id);
          delete src[id];
          return false;
        });
        const have = new Set(kept.map((id) => id.toLowerCase()));
        for (const id of add) if (!have.has(id.toLowerCase())) { kept.push(id); have.add(id.toLowerCase()); src[id] = 'p'; } // the world gave it (OT3-322)
        doc.spells = kept.slice(0, 1024);
        doc.spellSrc = src;
        bookSettled(doc, add);
        bookTaken(doc, removed); // finding 1383
      }, 'now');
      m.peer.sendEvent('SelfSpells', { add: [...add], remove: [...remove], quiet: true });
      // The body that fights sheds it too (OT3-300's AvatarRestore cure).
      if (removed.length > 0) peerForImpl(m.cellKey)?.peer.sendEvent('AvatarRestore', { id: m.id, cure: removed });
      log('info', 'quest.stage_spells_applied', { to: m.name, questId: q, index: i, removed });
    },
    oweLineItem: (p, item, count) => { // finding 737
      if (oweLineItem(p, playerStore, item, count) > 0) // finding 1161: the row stops saying so once the debt is over (owedOnDisk)
        guardedTimeout('line_debt', () => { if (playerStore.getCached(p.charId)) playerStore.update(p.charId, () => undefined, 'soon'); }, OWED_SETTLE_MS + 1_500).unref();
    },
    stageRaises: (q, i) => contentTable.effectTables?.stageRaises?.get(`${q}:${i}`), // finding 736
    stageThanks: (q, i) => contentTable.effectTables?.stageThanks?.get(`${q}:${i}`), // finding 2744
    stageLikes: (q, i) => contentTable.effectTables?.stageLikes?.get(`${q}:${i}`), // finding 2686
    stageViews: (q, i) => contentTable.effectTables?.stageViews?.get(`${q}:${i}`), // finding 2745
    raiseSaid: (p, q, i) => { // finding 2220
      const stage = `${q.toLowerCase()}:${i}`;
      if (!raiseHeld(p, stage)) return;
      playerStore.update(p.charId, (doc) => {
        const stats = { ...doc.stats };
        raiseSaid(p, stats, stage);
        if (doc.stats) doc.stats = stats as typeof doc.stats;
      }, 'now');
      log('info', 'quest.stage_raises_own_line', { to: p.name, questId: q, index: i });
    },
    creditRaises: (p, raises, told, q, i, hold) => {
      let gave: Record<string, number> = {};
      const k = giveName(); // finding 1381
      playerStore.update(p.charId, (doc) => {
        if (!doc.stats) return;
        const stats = { ...doc.stats };
        gave = applyRaises(p, stats, raises, told, Date.now(), k, told && hold ? `${q.toLowerCase()}:${i}` : undefined);
        doc.stats = stats;
      }, 'now');
      if (Object.keys(gave).length === 0) return;
      const tell = (): void => { // finding 2220: nothing to tell when their own line had it, or the session ended
        const add = releaseRaise(p, k);
        if (add) { playerStore.update(p.charId, () => undefined, 'now'); p.peer.sendEvent('SelfRaise', { k, add }); }
      };
      if (told && hold) guardedTimeout('line_raise', () => (p.peer.whenHeard ? p.peer.whenHeard(LINE_ANSWER_MS, tell) : tell()), LINE_HOLD_MS).unref();
      else if (told) p.peer.sendEvent('SelfRaise', { k, add: gave });
      log('info', 'quest.stage_raises_applied', { to: p.name, questId: q, index: i, gave, told });
    },
    stageSky: (q, i) => contentTable.effectTables?.stageSky?.get(`${q}:${i}`), // finding 1000
    creditSky: (m, sky) => m7.weather.creditSky(m, sky),
    finishingStage: (q, i) => contentTable.effectTables?.questFinishing?.get(q)?.has(i) === true, // OT3-1063 finding 093
    choiceStage: (q, i) => contentTable.effectTables?.choiceStages?.get(q)?.has(i) === true, // OT3-1063 finding 093
    dreamStage: (q, i) => contentTable.effectTables?.dreamStages?.get(q)?.has(i) === true, // OT3-1063 finding 108
    bodyStage: (q, i) => contentTable.effectTables?.bodyStages?.get(q)?.has(i) === true, // OT3-1063 finding 110
    journeyStage: (q, i) => contentTable.effectTables?.journeyStages?.get(q)?.has(i) === true, // OT3-1063 finding 111
    slipStage: (q, i) => contentTable.effectTables?.slipStages?.get(q)?.has(i) === true, // finding 1851
    otherRoad: (q, have, i) => contentTable.effectTables?.roadStages?.get(`${q}:${have}`)?.has(i) === true, // finding 1856
    sexStage: (q, i) => contentTable.effectTables?.sexStages?.get(`${q}:${i}`), // finding 2292
    unwrittenStage: (q, i) => contentTable.effectTables?.unwrittenStages?.get(q)?.has(i) === true, // OT3-1063 finding 503
    pickStage: (q, i) => contentTable.effectTables?.pickStages?.get(q)?.has(i) === true, // OT3-1063 finding 504
    clockStage: (q, i) => contentTable.effectTables?.clockStages?.get(`${q}:${i}`), // finding 468
    otherEnding: (q, a, b) => a !== b && contentTable.effectTables?.endingGroups?.get(q)?.some((g) => g.includes(a) && g.includes(b)) === true, // finding 473
    choiceBetween: (q, a, b) => contentTable.effectTables?.choiceGroups?.get(q)?.some((g) => g.includes(a) && g.includes(b)) === true, // OT3-1063 finding 094
    endingContinues: (q, a, b) => { // OT3-1063 finding 094: a finishing stage whose effects go on to b (BM_WolfGiver 110 -> 120)
      const m = contentTable.effectTables?.finishChains?.get(q);
      if (!m) return false;
      const seen = new Set<number>(), todo = [a];
      while (todo.length) { const x = todo.pop()!; if (seen.has(x)) continue; seen.add(x); for (const y of m.get(x) ?? []) { if (y === b) return true; todo.push(y); } }
      return false;
    },
    // OT3-676: the enables a stage's own writer makes are written by the server (stageenable.ts).
    // OT3-681: and a local script's enable under a journal-only gate that this journal now holds.
    // OT3-717: or a global script's that runs for the character (their doc's `scripts`).
    stageReported: (p, q, i) => deathScenes.onJournal(p.charId, q, i), // finding 1430
    stageReached: (p, q, i, via, how) => {
      const stored = how === 'stored';
      if (stored) questReturn.watch(p); // finding 1557
      if (stored && playerStore.getCached(p.charId)?.calledOut) pushQuestFoes(); // finding 2556: the quest may have moved on
      if (!config.sharing.stageEnables) return;
      const refsOf = (id: string) => contentTable.phaseRefsOf(id);
      if (stored) for (const r of stageActRefs(contentTable.effectTables, refsOf, q, i)) world.stageAct(p, r, false); // finding 1556
      // Finding 2589: what the writer's line laid into a chest for them to find (Mevure Hlen's price list, EB_TradeSpy 30) lies in the
      // writer's world only, and the line is not said to the friend any more. Not what a line puts into somebody's pack: the writer handed that over.
      if (how === 'credit') for (const r of stageActRefs(contentTable.effectTables, refsOf, q, i)) if (r.op === 'additem' && contentTable.actorHome(r.refKey) === undefined) world.stageAct(p, r, false);
      // OT3-717: only the enables the writer of this write (a dialogue result or a script) makes.
      for (const r of stageEnableRefs(contentTable.effectTables, refsOf, q, i, via)) world.stageEnable(p, r.cellKey, r.refKey, r.stage);
      const doc = playerStore.getCached(p.charId);
      const journal = lowerJournal(doc?.journal);
      for (const r of gatedEnableRefs(contentTable.effectTables, refsOf, runsFor(doc), q, journal)) {
        world.stageEnable(p, r.cellKey, r.refKey, `${r.stage} gated`);
        for (const h of r.hides ?? []) world.stageHide(p, h.cellKey, h.refKey, `${r.stage} gated`); // finding 1414
      }
      for (const r of standingPastEnd(refsOf, doc, q)) world.stageOver(p, r); // finding 2469
    },
    // OT3-717: a global script the character just started, whose journal gate already holds.
    scriptsStarted: (p, started) => {
      if (!config.sharing.stageEnables) return;
      const journal = lowerJournal(playerStore.getCached(p.charId)?.journal);
      for (const r of startedGatedEnables(contentTable.effectTables, (id) => contentTable.phaseRefsOf(id), started, journal)) {
        world.stageEnable(p, r.cellKey, r.refKey, `${r.stage} gated started`);
        for (const h of r.hides ?? []) world.stageHide(p, h.cellKey, h.refKey, `${r.stage} gated started`);
      }
    },
    memberStored: (p) => endScenes(p), // finding 2320
    stepsCaughtUp: (p) => { // finding 1560: whom those lines sent elsewhere or took away: the leader's page told it to whoever was there
      if (!config.sharing.stageEnables) return;
      for (const r of missedStageActs(contentTable.effectTables, (id) => contentTable.phaseRefsOf(id), playerStore.getCached(p.charId))) world.stageAct(p, r, true);
    },
    journalJoined: (p) => {
      questReturn.watch(p); // finding 1557
      if (!config.sharing.stageEnables) return;
      sendPhaseView(p); // OT3-723: first, so the derived enables below arrive as its deltas
      world.placedBefore(p, playerStore.getCached(p.charId)?.facts); // finding 1920
      const refsOf = (id: string) => contentTable.phaseRefsOf(id);
      const doc = playerStore.getCached(p.charId);
      for (const r of missedStageEnables(contentTable.effectTables, refsOf, doc)) {
        log('info', 'phase.stage_enable_missed', { charId: p.charId, cellKey: r.cellKey, refKey: r.refKey, stage: r.stage });
        world.stageEnable(p, r.cellKey, r.refKey, r.stage);
      }
      for (const r of missedStageActs(contentTable.effectTables, refsOf, doc)) world.stageAct(p, r, true); // finding 1556
      endScenes(p); // finding 2320
      for (const r of missedGatedEnables(contentTable.effectTables, refsOf, runsFor(doc), doc)) {
        log('info', 'phase.stage_enable_missed', { charId: p.charId, cellKey: r.cellKey, refKey: r.refKey, stage: r.stage, gated: true });
        world.stageEnable(p, r.cellKey, r.refKey, `${r.stage} gated`);
        for (const h of r.hides ?? []) world.stageHide(p, h.cellKey, h.refKey, `${r.stage} gated`); // finding 1414
      }
      for (const r of standingPastEnd(refsOf, doc)) world.stageOver(p, r); // finding 2469
    },
    isPeer: (p) => isPeerImpl(p), // OT3-584
    roster,
    cells: cellStore,
    players: playerStore,
    regressAllowed: (questId) => hooks.journalRegress(questId),
    worldGlobals: config.sharing.worldGlobals,
    worldPeer: () => worldPeerImpl(),
    peerFor: (ck) => peerForImpl(ck),
    allPeers: () => allPeersImpl(),
    holderOf: (cellKey) => world.holderOf(cellKey),
    finePaid: (p, quest) => world.finePaid(p, quest), // finding 2004
    npcBusyFor: (refKey, p, copy) => world.npcBusyFor(refKey, p, copy), // OT3-278
    refClaim: (p, name, cellKey, ref, mode, seeFrom) => world.refClaim(p, name, cellKey, ref, mode, seeFrom), // OT3-566
    ownWorldAgrees: (p, cellKey, refKey) => world.ownWorldAgrees(p, cellKey, refKey), // OT3-1063 finding 067
    comesWith: (refKey) => contentTable.comesWith(refKey), // finding 1602
    dialogueParkMs: () => config.sharing.dialogueParkSeconds * 1000, // OT3-278
    inQueue: (fn) => world.inQueue(fn),
    noteAnomaly: (accountKey, kind) => moderation.noteAnomaly(accountKey, kind), // #366
    partyMembers: (acct) => social.partyMembers(acct), // OT3-90; social is built below, called later
    atDoorSince: (p) => busy.atDoorSince(p.id), // finding 2200
    busyOf: (p) => busy.inWindow(p.id), // OT3-105: a member in a menu still earns party credit (not hidden/AFK: OT3-278)
    windowSince: (p) => busy.windowSince(p.id), // finding 1534
    scriptClasses: () => (config.sharing.scriptClasses ? contentTable.scriptClasses : undefined), // OT3-282
    peerScriptClasses: () => peerScriptClasses(), // OT3-350
    scriptCensusClass: (id) => contentTable.censusClassOf(id), // OT3-451 (#13)
    selfKeptScript: (id) => contentTable.selfKeptScript(id), // finding 727
    refPresentFor: (p, cellKey, refKey) => world.refPresentFor(p, cellKey, refKey), // OT3-715 (s718)
    viewerPhaseKey: (p, cellKey) => world.avatarPhaseKey(p, cellKey), // OT3-803
    refInBase: (cellKey, refKey) => world.refInBase(cellKey, refKey), // OT3-803
    sentGreeting: (charId, refKey) => world.sentGreeting(charId, refKey), // finding 2120
    ownLocalScripts: () => ownLocalScripts(), // OT3-153
    menuWait: (ck, rk, name, value) => contentTable.isMenuWait(ck, rk, name, value), // finding 171
    // OT3-284: peerWorldSeedOnly applies the full split with the class table off too.
    factionRanks: (id) => contentTable.factionRanks(id), // OT3-278
    factionSteps: (id) => contentTable.factionSteps(id), // finding 621
    forgivesIn: (cellKey) => contentTable.forgivesIn(cellKey), // finding 1281
    standingMoved: (p) => sendAvatarRefresh(stateCtx, p), // finding 1283
    factionCheck: config.limits.factionCheck,
    harness: config.limits.harness,
    storyGlobals: () => (config.sharing.scriptClasses || config.sharing.peerWorldSeedOnly ? contentTable.storyGlobals : undefined),
    peerStoryWrites: () => (config.sharing.scriptClasses || config.sharing.peerStoryIsolation ? contentTable.storyGlobals : undefined),
    worldRunGlobals: () => (config.sharing.scriptClasses ? contentTable.worldRunGlobals : undefined), // finding 2626
    worldRunScript: (id) => config.sharing.scriptClasses && contentTable.worldRunScripts.has(id.toLowerCase()), // finding 2626
    actorStoryGlobals: (rid) => contentTable.actorStoryGlobals.get(rid), // OT3-670
    storyFighters: (lower) => { // OT3-670: who fights, in their own fork, an actor whose script reads it
      const out: Player[] = [];
      for (const f of forks.all()) {
        if (![...f.actors.values()].some((a) => a.state === 'live' && a.recordId !== undefined
          && contentTable.actorStoryGlobals.get(a.recordId)?.has(lower) === true)) continue;
        for (const h of roster.humansInWorld()) if (f.members.includes(h.charId)) out.push(h);
      }
      return out;
    },
    killEffects,
    recentHitters: (refKey, vphase) => world.recentHitters(refKey, vphase), // finding 860
    globalDefault: (name) => contentTable.globalDefaults?.get(name), // OT3-616
    peerJournalFallback: () => config.sharing.peerJournalFallback, // OT3-319
    memberVarIsolation: () => config.sharing.memberVarIsolation, // OT3-319
    memberWriteAllowed: (from, cellKey, refKey, name) => contentTable.memberWriteAllowed(from, cellKey, refKey, name), // finding 130 (OT3-1594)
    memberWriteList: () => contentTable.memberWriteList,
    peerClientLocals: () => config.sharing.peerClientLocals, // OT3-340
  });
  // OT3-557: the talks the previous process's shutdown cut (their replayed ActorDisposition is
  // admitted once, quests.takeDroppedTalk), read once.
  const droppedTalksFile = join(opts.dataDir, 'dropped-talks.json');
  { const n = quests.loadDroppedTalks(droppedTalksFile); if (n > 0) log('info', 'quests.dropped_talks_restored', { talks: n }); }
  let wereHere: (Parameters<Quests['expectBack']>[0][number] & { left?: true })[] = resume.whoWasHere();
  if (wereHere.length === 0) { // finding 1564: a crash, or a stop that was cut short
    wereHere = playerStore.lastHere(PARTY_CREDIT_AFK_MS, CRASH_BACK_MS).flatMap((h) => {
      const o = accounts.characterOwner(h.charId);
      return o ? [{ accountKey: o.key, accountName: o.name, charId: h.charId, cellKey: h.cellKey, stoppedAt: h.at, ...(h.left ? { left: h.left } : {}) }] : [];
    });
  }
  { const n = quests.expectBack(wereHere); if (n > 0) log('info', 'quests.expected_back', { characters: n }); } // finding 1562
  const waitingFile = join(opts.dataDir, 'waiting-steps.json'); // finding 2529
  { const n = quests.loadWaiting(waitingFile); if (n > 0) log('info', 'quests.waiting_restored', { steps: n }); }
  // Finding 2155: whoever was inside when the server stopped does not wait at the area valve on the way back in (ctx.simAdmit).
  // `seatUntil` 0 is the ticket of somebody the valve had turned away (connection.ts seatHad): they were never in.
  const wereInside = new Set(wereHere.flatMap((h) => (typeof h.charId === 'string' && h.seatUntil !== 0 ? [h.charId] : []))), insideUntil = Date.now() + BACK_INSIDE_MS;
  const insideFile = join(opts.dataDir, 'inside-before.json');
  const insideBefore = new InsideBefore(wereHere, Date.now(), insideFile); // finding 2780: nor at the login, and their place in a full world is kept
  world.talkingTo = (refKey, playerId) => quests.isDialogueHolder(refKey, playerId);
  world.farContainerRefs = () => contentTable.containerReadList; // finding 498 (OT3-1882)
  setRepairTalkProbe((refKey, playerId) => quests.isDialogueHolder(refKey, playerId)); // finding 221
  world.touchTalk = (refKey, playerId) => quests.touchTalk(refKey, playerId); // OT3-1063 finding 222
  world.dialogueFightActors = (speaker, target) => contentTable.dialogueFightActors(speaker, target); // finding 055
  world.dialogueCastActors = (speaker, spell) => contentTable.dialogueCastActors(speaker, spell); // finding 1375
  world.questAttackQuests = (speaker, actor) => contentTable.questAttackQuests(speaker, actor); // finding 1379
  world.dialogueCalmActors = (script, what, fight) => contentTable.dialogueCalmActors(script, what, fight); // finding 056
  world.talkedToByOther = (refKey, playerId) => quests.heldByOther(refKey, playerId); // OT3-357
  // OT3-902: a client-class script's order on the shared actor's own condition is taken only from a
  // character whose story globals (the script's) agree with a fighter's (scriptorders.ts).
  // Finding 188: a story script's calming of a shared actor is the reporter's view (worldstate.ts privateAiOrder).
  world.orderScriptStory = (script) => contentTable.scriptStoryGlobals.has(script.toLowerCase());
  world.orderScriptJournal = (script) => contentTable.scriptJournalRead.has(script.toLowerCase()); // finding 1444
  world.partySharers = (charId) => partyPhase.sharers(charId); // finding 1453
  world.scriptCarriers = (script) => [...contentTable.scriptCarriers.get(script.toLowerCase()) ?? []];
  world.orderScriptCombat = (script) => contentTable.combatScripts.has(script.toLowerCase()); // finding 189
  world.orderStoryConflict = (p, cellKey, refKey, script, stages) => {
    const globals = contentTable.scriptStoryGlobals.get(script.toLowerCase());
    const asked = stages === true ? contentTable.scriptJournalRead.get(script.toLowerCase()) : undefined; // finding 698
    if (!globals && !asked) return undefined;
    const online = roster.humansInWorld().filter((h) => h.charId && h.system !== true && h.bot !== true);
    const blows = new Set(quests.greetOwners.recentFighters(cellKey, refKey, ORDER_FIGHT_MS));
    let fighters = online.filter((h) => blows.has(h.charId));
    if (fighters.length === 0) {
      const foe = world.combatTargetOf(refKey);
      fighters = online.filter((h) => h.id === foe);
    }
    const valueOf = (charId: string, lower: string): number => {
      const g = playerStore.getCached(charId)?.globals;
      if (g) for (const k of Object.keys(g)) if (k.toLowerCase() === lower) return g[k]!;
      return contentTable.globalDefaults?.get(lower) ?? 0;
    };
    const stageOf = (charId: string, quest: string): number => {
      const j = playerStore.getCached(charId)?.journal;
      if (j) for (const k of Object.keys(j)) if (k.toLowerCase() === quest) return j[k]!;
      return 0;
    };
    const facing = fighters.map((f) => ({ charId: f.charId, name: f.name }));
    return storyConflictOf(p.charId, globals, facing, valueOf) ?? storyConflictOf(p.charId, asked, facing, stageOf);
  };
  // OT3-900: an ash vampire's death weakens Dagoth Ur for the characters who own it (their `dead`
  // facts): the shared dagoth_ur_2 to his fighters' smallest count, a fork's copy of either form to
  // its members' (core/deathweakens.ts). The script itself never runs on the peer
  // (peerClientScripts) and its orders from a client are dropped.
  const deathWeakens = new DeathWeakens({
    carriers: () => weakenCarriers(contentTable.scriptCarriers.get(WEAKEN_SCRIPT), (rid) => contentTable.phaseRefsOf(rid)),
    facts: (charId) => playerStore.getCached(charId)?.facts,
    recordOf: (cellKey, refKey) => contentTable.phaseRefId(cellKey, refKey),
    fighters: (cellKey, refKey, withinMs) => {
      const blows = new Set(quests.greetOwners.recentFighters(cellKey, refKey, withinMs));
      return roster.humansInWorld().filter((h) => h.charId && h.system !== true && h.bot !== true && blows.has(h.charId)).map((h) => h.charId);
    },
    send: (cellKey, ref, w) => world.sendWeaken(cellKey, ref, w),
    schedule: (fn, ms) => { const t = guardedTimeout('weaken', fn, ms); t.unref(); return { cancel: () => clearTimeout(t) }; },
  });
  quests.onOwnLocal = (player, cellKey, refKey, vars) => world.hideForGood(player, cellKey, refKey, vars); // finding 887
  quests.onFought = (cellKey, ref, vphase, fighter, script) => {
    deathWeakens.onFought(cellKey, ref, vphase);
    if (script?.toLowerCase() === CATTLE_SCRIPT && mayFeed(playerStore.getCached(fighter.charId))) world.sendSubmission(fighter, cellKey, ref, vphase);
  };
  world.orderServerComputed = (script) => script.toLowerCase() === WEAKEN_SCRIPT;
  quests.setFineGuardCheck(config.rules.fineGuardCheck);
  quests.contentGuard = (refKey) => contentTable.isGuardRef(refKey); // OT3-780
  quests.setThiefShout(config.rules.thiefShout !== false); // OT3-510
  world.talkedBeforeDrop = (refKey, player, what) => quests.takeDroppedTalk(refKey, player.charId, Date.now(), what, player.replayFrom ?? player.joinedWorldAt); // OT3-278 outbox
  // Finding 1430: a quest kill whose own script has not read the death yet is played again when its killer is back.
  const deathScenes = new DeathScenes<Player>({
    doc: (c) => playerStore.getCached(c),
    update: (c, fn) => playerStore.update(c, fn),
    sees: (p, cellKey) => p.inWorld && roster.get(p.id) === p && cellsVisible(p.cellKey, cellKey),
    inMenu: (p) => busy.windowSince(p.id) !== undefined, // finding 2663
    silentFor: (p) => (p.peer.heardAt === undefined ? 0 : Date.now() - p.peer.heardAt), // finding 2595
    // The engine moves no actor farther than 7168 from the player.
    // Finding 3858: outdoors a cell's border is nothing to it, if the place is known (the trackers' hunt lies on one).
    near: (p, cellKey, at) => (p.cellKey?.toLowerCase() === cellKey.toLowerCase()
      ? at === undefined || p.pose === undefined || Math.hypot(p.pose.x - at.x, p.pose.y - at.y) < 5000
      : at !== undefined && p.pose !== undefined && !!parseExterior(cellKey) && !!parseExterior(p.cellKey ?? '') && Math.hypot(p.pose.x - at.x, p.pose.y - at.y) < 5000),
    at: (p, cellKey) => (p.pose && p.cellKey?.toLowerCase() === cellKey.toLowerCase() ? { x: p.pose.x, y: p.pose.y } : undefined),
    place: (c, cellKey, ref) => {
      const f = factsOf(c)?.[cellKey]?.[ref], m = layer(f, 'moved') ?? layer(f, 'dead')?.lies; // a script may have laid the body elsewhere
      if (m && (m.pos || m.cell)) return (m.cell ?? cellKey) === cellKey && m.pos && parseExterior(cellKey) ? { x: m.pos[0], y: m.pos[1] } : undefined;
      return contentTable.actorHome(ref) === cellKey.toLowerCase() ? contentTable.actorPlace(ref) : undefined;
    },
    tooFar: (p, at) => p.pose !== undefined && Math.hypot(p.pose.x - at.x, p.pose.y - at.y) > 7168,
    livesThere: (p, cellKey, ref) => world.livesInTheirWorld(p, cellKey, ref), // finding 1481
    stagesOf: (rec) => contentTable.deathStagesOf(rec),
    allSent: (p) => WorldState.allSent(p),
    doesMore: (rec) => contentTable.deathDoesMore(rec), // finding 1554
    debts: (charId) => world.uncountedOf(charId),
    reading: (cellKey, ref, until) => world.noteReading(cellKey, ref, until), // finding 1555
    counter: (charId, rec) => {
      const g = contentTable.deathCounterOf(rec), now = g === undefined ? undefined : world.countOf?.(charId, g);
      return g !== undefined && now !== undefined ? { g, now } : undefined;
    },
    owe: (cellKey, ref, on) => { if (on) world.oweCountedKill(cellKey, ref, true); else world.forgiveCountedKill(cellKey, ref); }, // finding 1555
    does: (rec, kind, what) => (kind === 'global' ? contentTable.countsDeathOf(rec, what) : contentTable.isKillEffect(rec, kind as 'item' | 'faction' | 'topic')),
    deadIn: (charId, cellKey) => Object.entries(playerStore.getCached(charId)?.facts?.[cellKey] ?? {}).flatMap(([ref, f]) => {
      const stages = f.t === 'dead' ? contentTable.deathStagesAt(ref) : undefined;
      return stages ? [{ ref, stages }] : [];
    }),
    finished: (q, i) => contentTable.effectTables?.questFinishing?.get(q)?.has(i) === true,
    dead: (charId, cellKey, ref) => world.deadFor(charId, cellKey, ref),
    play: (p, cellKey, refKey) => {
      if (!world.replayDeath(p, cellKey, refKey)) return false;
      quests.sendOnDeath(cellKey, objRefToJs(parseRefKey(refKey)!), [p.id]);
      return true;
    },
    schedule: (fn, ms) => { guardedTimeout('death_scene', fn, ms).unref(); },
    showMs: () => WorldState.DEATH_SHOW_MS,
  });
  world.spawnUncounted = (refKey) => deathScenes.spawnUncounted(refKey);
  world.stoodAgain = (refKey) => deathScenes.stoodAgain(refKey);
  world.countOf = (charId, g) => {
    const doc = playerStore.getCached(charId);
    if (!doc) return undefined; // not read yet
    return Object.entries(doc.globals ?? {}).find(([k]) => k.toLowerCase() === g)?.[1] ?? contentTable.globalDefaults?.get(g) ?? 0;
  };
  // OT3-292: OnDeath is the killer's and the party's sharing it, not every witness's.
  const dreamDeath = (rec: string): boolean => [...contentTable.deathStagesOf(rec)?.quests ?? []].some(([q, at]) => [...at].some((i) => contentTable.effectTables?.dreamStages?.get(q)?.has(i) === true));
  const dreamDeathRead = (charId: string, rec: string): boolean => Object.entries(playerStore.getCached(charId)?.journal ?? {})
    .some(([q, at]) => at >= Math.min(...contentTable.deathStagesOf(rec)?.quests.get(q.toLowerCase()) ?? [Infinity]));
  const deathTakers = (ck: string, kill: Parameters<typeof killEffects.deathOwners>[0] & { took?: ReadonlySet<number> }, seen: Player[]) => {
    const { owners, bystanders } = killEffects.deathOwners(kill, seen);
    // Finding 066: a party member who fought an actor that stands only in the ANCHOR's world
    // (Hircine's aspect, enabled by the anchor's own hunt) does not run its OnDeath: their own
    // world never had it, and its unguarded stage (BM_WildHunt 92) would be written into theirs.
    // Finding 637: a hunter a script placed and its character's quest counts (`huntercount`) is counted
    // by that character alone: each friend's script added its own, so each death comes off one count.
    const asker = kill.refKey !== undefined && contentTable.countsForCharacter(kill.recordId) ? world.privateSpawnAsker(kill.refKey) : undefined;
    // Finding 890: whoever killed it, and also when they are no longer in one party. Not here: it is owed.
    // Finding 2119: the assassin sent to a sleeper writes TR_DBAttack 10 (attacked in one's sleep) when he dies: for whoever's own script asked for him,
    // not for a friend who was awake.
    if (kill.refKey !== undefined && asker === undefined && world.privateSpawnAsker(kill.refKey) !== undefined && dreamDeath(kill.recordId)) {
      return { owners, bystanders, asker, own: owners.filter((p) => world.askedForSpawn(p.charId, kill.refKey!)) };
    }
    const own = asker !== undefined ? seen.filter((p) => p.charId === asker)
      : kill.refKey === undefined ? owners : owners.filter((p) => kill.took?.has(p.id) === true || world.ownWorldAgrees(p, ck, kill.refKey!));
    return { owners, bystanders, asker, own };
  };
  world.onDeathCredit = (ck, ref, witnesses, kill) => {
    const seen = witnesses.map((id) => roster.get(id)).filter((p): p is NonNullable<typeof p> => p !== undefined);
    const { owners, bystanders, asker, own } = deathTakers(ck, kill, seen);
    if (asker !== undefined && own.length === 0) world.oweCountedKill(ck, kill.refKey!);
    else if (asker !== undefined) deathScenes.onSpawnDeath(own[0]!, ck, kill.refKey!, kill.recordId); // finding 1555
    const borrowed = owners.filter((p) => !own.includes(p));
    if (borrowed.length) log('info', 'quest.ondeath_not_own_world', { cellKey: ck, refKey: kill.refKey, recordId: kill.recordId, members: borrowed.map((p) => p.name) });
    if (kill.refKey !== undefined) for (const p of own) if (p.system !== true && !p.bot) { // finding 1430
      const placed = !kill.refKey.startsWith('c:'), at = placed ? playerStore.getCached(p.charId)?.owedSpawns?.[kill.recordId] : undefined;
      if (at) deathScenes.onDeath(p, at.cellKey, DeathScenes.spawnRef(kill.recordId), kill.recordId, ck); // finding 1432
      else if (!placed) deathScenes.onDeath(p, world.refHome(p, ck, kill.refKey) ?? ck, kill.refKey, kill.recordId, ck);
    }
    quests.sendOnDeath(ck, ref, own.map((p) => p.id), bystanders.concat(borrowed).filter((p) => !own.includes(p)).map((p) => p.name));
  };
  // Finding 1552: with script classes off nothing grants an OnDeath: every page that sees the fall reads it, but one that OT3-718
  // holds (no blow of theirs) never does. So the grant's rule is told before the death: whoever's it is, is let go (two friends
  // shared Karstaag's eight trolls out, and neither ever had eight), and it is muted for who only helped in the anchor's story
  // (066) or with a friend's hunter (637). A stranger's page is [sharing] killEffectCheck's, but it never counts: no `dead`
  // fact goes with it, the same troll would be counted again.
  world.deathPages = (kill, viewers) => {
    const { cellKey, refKey } = kill;
    if (config.sharing.scriptClasses || config.sharing.killEffectCheck === 'off' || refKey === undefined) return undefined;
    const { own, owners } = deathTakers(cellKey, kill, viewers), counted = contentTable.countsForCharacter(kill.recordId);
    for (const p of own) quests.deathIsTheirs(p, cellKey, refKey);
    return new Set((counted ? viewers : owners).filter((p) => !own.includes(p)).map((p) => p.id));
  };
  // OT3-672: under enforce a bystander's engine never reads the death's OnDeath (ActorDeath `mute`).
  world.deathBystanders = (kill, viewers) => {
    if (config.sharing.killEffectCheck !== 'enforce') return undefined;
    return new Set(killEffects.deathOwners(kill, viewers).bystanders.map((p) => p.id));
  };
  // OT3-812: a storied death's `dead` fact and quest loot are its owners', in every mode.
  world.killOwnerIds = (kill, viewers) => new Set(killEffects.deathOwners(kill, viewers).owners.map((p) => p.id));
  world.personalDisposition = (player, ref, cellKey, d, m, mc) => quests.notePersonalDisposition(player, ref, cellKey, d, m, mc);
  world.holderSeesNpc = (holder, ref, cellKey) => quests.tellHolderOfNpc(holder, ref, cellKey);
  world.moveCharMemberVars = (fromCell, toCell, refKey) => { quests.rehomeCharMemberVars(fromCell, toCell, refKey); }; // OT3-1063 (finding 046)
  world.conversationStart = (refKey, playerId) => quests.conversationStart(refKey, playerId); // OT3-446
  world.onSentGreeting = (p, at, mine) => quests.tellGreeting(p, at, mine); // finding 2120
  quests.greetOwners.keep = { // OT3-3268
    read: (cellKey) => { const doc = cellStore.getCached(cellKey); return doc && (doc.fought ?? {}); },
    write: (cellKey, rows) => {
      const doc = cellStore.getCached(cellKey);
      if (!doc || (doc.fought === undefined && Object.keys(rows).length === 0)) return;
      if (Object.keys(rows).length > 0) doc.fought = rows; else delete doc.fought;
      cellStore.markDirty(cellKey);
    },
  };
  world.cellStateSent = (p, cellKey) => { quests.replayForcedGreetings(p, cellKey); handOvers.onArrive(p, cellKey); deathScenes.onArrive(p, cellKey); }; // OT3-715, findings 1430, 1431
  quests.sharedDispositionOf = (refKey) => world.sharedDispositionOf(refKey); // OT3-278
  world.talkerAiRaise = config.sharing.talkerAiRaise; // OT3-278 (dialogue F7)

  // Phase C. The store is opened here so its lifetime matches the server's; social.stop()
  // clears presence timers that would otherwise keep the process alive on shutdown.
  // Phase 3.5 storage locker. S3 creds from env; disabled (inert) when no endpoint/keys.
  // The origin a browser reaches this server on, which used to be its own settings field.
  // The operator answered it in the wizard: the domain there is what the proxy config was
  // generated from and what the certificate was issued for, so restating it under another
  // name was a second chance to get it wrong, silently — a bad value mints upload and
  // savegame URLs the browser cannot reach, and nothing reports that until a transfer fails.
  // An explicit [locker].publicBase still wins inside lockerStorageFrom, so a hand-tuned
  // deployment behind an unusual proxy is unaffected.
  const lockerBase = lockerPublicBase(config.setup.domain, opts.port, config.locker.publicBase);
  const lockerStorage = lockerStorageFrom(config.locker, sharedDir, lockerBase);
  const locker = new Locker({
    dataDir: sharedDir,
    maxBytesPerAccount: config.locker.maxBytesPerAccount,
    storage: lockerStorage,
  });
  // The files the locker will accept: retail Morrowind by sha256, derived from the operator's
  // own game data when they have not supplied a manifest. The asset pack is a BSA served by
  // us, not uploaded, so it is not in this set.
  //
  // Both this process and the front door do this, and both must: whichever starts first
  // generates and the other reads the file (the check is a cheap access()). Wiring only one
  // of them left a world process configured with vanilla:0 whenever it won the race, which
  // refuses every upload while the front door looks correctly configured.
  await ensureVanillaManifest(sharedDir, gameDataDir(sharedDir));
  locker.configureAccepted(await loadVanillaManifest(sharedDir), { esmHashes: config.locker.esmHashes, acceptKnownEditions: config.locker.acceptKnownEditions });
  // Persisted for the same reason as the gateway's: a restart must not sign a playing
  // player out (see LockerSessionStore).
  const lockerSessions = new LockerSessionStore(24 * 60 * 60 * 1000, sharedDir, (k) => !!bans.isAccountBanned(k));
  const adminSessions = new AdminSessionStore();
  // Claiming the first administrator account needs proof of access to this machine. Armed
  // only while nobody holds the dashboard owner role; see setup-token.ts for why account
  // state alone was not a safe gate.
  const setupToken = new SetupToken(opts.dataDir);
  if (!accounts.hasDashboardOwner()) setupToken.arm();
  // Operational alerts ride the log stream the server already writes, filtered by the
  // operator's [notifications].events list. Nothing is sent unless they configured it.
  const unhookNotifier = notifyFromLog(() => ({
    ...mailCfg(),
    to: config.notifications.to,
    webhookUrl: config.notifications.webhookUrl,
    events: config.notifications.events,
  }));

  // Logged AFTER the notifier is wired up, deliberately: a dashboard-written config that
  // failed to load means the settings an operator saved are silently not in effect, which
  // is precisely the thing they must not discover by accident. Emitting it before the
  // subscriber existed would have made it the one event that never notifies anyone.
  if (config.dashboardFallback) {
    log('error', 'admin.config_fallback', {
      usedInstead: config.dashboardFallback,
      note: 'settings saved in the dashboard did not load; an earlier version was used. '
        + 'Review Settings and save again.',
    });
  }
  const mailCfg = (): MailConfig => ({
    host: config.notifications.smtpHost,
    port: config.notifications.smtpPort,
    user: config.notifications.smtpUser,
    pass: config.notifications.smtpPass,
    from: config.notifications.from,
  });
  // The game client bundle, when this deployment mounts it (docker-compose mounts ./play at
  // /client). Served by clientRoutes below and updated by the dashboard.
  const clientDir = opts.clientDir ?? (existsSync(defaultClientDir()) ? defaultClientDir() : undefined);

  // Maintenance mode: set from the dashboard, read by the connection path. PERSISTED to a
  // marker file, because its stated use case is "turn it on, change settings, restart" —
  // and every settings change ends in a restart. In-memory it silently switched itself off
  // at exactly that restart and readmitted players into the half-edited server, which is
  // the one thing it exists to prevent. The dashboard's own toggle is how it comes off.
  // The reverse proxy's config, regenerated from the current answers on every boot. Written
  // here rather than only when the wizard saves, so a data directory restored from a backup,
  // or one whose file was deleted, comes back with a working proxy instead of needing the
  // wizard re-run. No-ops when the content already matches.
  writeCaddyfile(opts.dataDir, {
    domain: config.setup.domain,
    internal: config.setup.hosting === 'internal',
    port: config.setup.httpPort,
  });

  const maintenanceFile = join(opts.dataDir, 'maintenance');
  const maintenance = { on: false, message: '' };
  // Finding 2831: the page knows maintenance from a restart by the first word and shows the staff's own (index.html DOWNWORDS);
  // `recovering` keeps the client dialling before its first join too, so it gets in by itself when the doors open.
  const closedWords = (m: string): string => `maintenance${m.trim() ? ': ' + m.trim() : ''}`;
  try {
    const saved = JSON.parse(readFileSync(maintenanceFile, 'utf8')) as { on?: boolean; message?: string };
    maintenance.on = saved.on === true;
    maintenance.message = String(saved.message ?? '');
    if (maintenance.on) log('warn', 'server.maintenance_restored', { message: maintenance.message });
  } catch { /* no marker: not in maintenance, the common case */ }
  let socialRef: Social | undefined; // read by mute checks and presence (built above)
  roster.isServerMuted = (acct) => socialRef?.isMuted(SocialStore.SERVER_MUTER, acct) ?? false; // OT3-322 L4
  // OT3-273: built with the phase index below; social calls back into it on party changes.
  let partyPhaseRef: PartyPhase | undefined;
  let refreshParty = (_mover?: Player): void => {};
  const socialStore = new SocialStore(sharedDir);
  // The USERNAME is the public handle (accounts.ts: "shown everywhere in-game — nametags,
  // chat, friends, admin views"). account.name is the LOGIN IDENTIFIER, and for an SSO
  // account it is the provider's name claim, i.e. the person's real name. Every social
  // surface — party rows, friend rows, transition notices — reads this one resolver, so
  // returning account.name here put real names on all of them at once.
  // [login] requireProfile is off by default, so a username is not guaranteed. The fallback
  // is the CHARACTER name, never account.name — a missing handle is a cosmetic gap, the
  // login identifier is a privacy leak. Turn requireProfile on and the fallback goes unused.
  // Cache first (it carries the display casing), then the SHARED usernames table for
  // accounts this process has never seen — a friend in their own world, the sender of a
  // pending request — then the live roster. Without the middle step every cross-world row
  // fell through to the account key, which is the login identifier.
  const publicNameOf = (acct: string): string | undefined => accounts.cachedByKey(acct)?.username
    ?? accounts.usernameOf(acct)
    ?? roster.activeForAccount(acct)?.name;
  const social = new Social({
    store: socialStore,
    roster,
    worldId: worldId ?? 'default',
    wireSecret: loadWireSecret(sharedDir), // OT3-536: wire ids survive a restart
    displayName: publicNameOf,
    // Resolution must accept what players SEE, which is now the username.
    // Finding 2039: last, the made-up name of an account that signs in with an address: only the roster knows it.
    resolveName: (name) => accounts.keyForUsername(name) ?? (accounts.existsNow(name) ? name.toLowerCase() : roster.findByName(name)?.accountKey),
    characterAccount: (name) => accounts.characterByName(name)?.key, // OT3-278 (wire F7)
    now: () => Date.now(),
    levelOf,
    journalOf: (p) => playerStore.getCached(p.charId)?.journal ?? {},
    partyChanged: () => refreshParty(), // OT3-273: the party's shared world follows at once
    ...(chatFilter ? { nameFilter: chatFilter } : {}), // OT3-650: fellowship names
    // OT3-503 slice 4 (layers on only): a party plays in its leader's layer. A join into a layer
    // at its hard cap is refused; otherwise the joiner is handed to the leader's layer once the
    // accept's answer has gone out (one loading screen; the party frame is there on arrival).
    ...(layerGuard ? {
      partyLayerRefusal: (_acct: string, leader: string) => {
        const l = otherLayerOf(leader);
        if (l === undefined) return undefined;
        const load = socialStore.presentEverywhere(Date.now(), 30_000).filter((r) => r.world === l && !r.isBot).length;
        if (load < config.gateway.layers!.hardCap) return undefined;
        log('info', 'layers.party_refused_full', { leader, layer: l, load });
        return 'layer_full' as const;
      },
      partyJoined: (acct: string, leader: string) => {
        const l = otherLayerOf(leader);
        if (l !== undefined) guardedImmediate('party_layer', () => { layerHandoff(acct, l, 'joining your party in its part of the world', 'party'); });
      },
    } : {}),
    busyOf: (p) => busy.isBusy(p.id),
    // Finding 2862: what is open between the two ends with the block (trades is built below, long before anybody blocks).
    blockedNow: (p, acct, other) => { if (other) pvpConsent.part(p, other); trades.blockedNow(p, acct); },
    // OT3-450: inspect shows what a player beside them already sees: race, class, level and the
    // gear on the body (doc.equipment, the same list their puppet is dressed from).
    inspect: config.social?.inspect ?? 'party',
    inspectOf: (p) => {
      const doc = playerStore.getCached(p.charId);
      if (!doc) return undefined;
      const eq = doc.equipment ?? {};
      return {
        level: doc.stats?.level ?? 1,
        race: doc.appearance?.race ?? '',
        class: doc.appearance?.classSpec?.name ?? doc.appearance?.class ?? '',
        equipped: Object.keys(eq).map(Number).sort((x, y) => x - y).map((k) => eq[k]!).filter((id) => typeof id === 'string' && id !== ''),
      };
    },
    // OT3-450: summon a party member ([social] summonFriend, off by default).
    summon: {
      enabled: config.social?.summonFriend ?? false,
      fareGold: config.social?.summonFare ?? 50,
      cooldownMs: (config.social?.summonCooldownSec ?? 300) * 1000,
      denyCells: config.social?.summonDenyCells ?? [],
    },
    lentAnchor: (p) => partyPhaseRef?.lentTo(p) ?? partyPhaseRef?.awayLeadOf(p), // findings 1802, 684: the name the page is told
    inCombat: (p) => busy.inCombat(p.id),
    downed: (p) => (downed?.isDowned(p.id) ?? false) || deathWait.isWaiting(p.id), // finding 802: a corpse is down
    talking: (p): boolean => quests.holdsDialogue(p.id) || quests.arrestStands(p), // OT3-1063 findings 302, 1534
    questHeld: (p) => questPlaceEntry(p.cellKey, playerStore.getCached(p.charId)?.journal) !== undefined, // finding 692
    // OT3-450: the group travel fare comes off the server's copy of the pack (trades is built
    // below; this runs only on a PartyFollow, long after both exist).
    chargeGold: (p, gold, reason) => trades.charge(p, [{ id: GOLD_ID, n: gold }], reason) === 'ok',
    refundGold: (p, gold, reason) => trades.refund(p, [{ id: GOLD_ID, n: gold }], reason), // OT3-3807
    vitalsOf: (p) => {
      const d = playerStore.getCached(p.charId)?.stats?.dynamic;
      return d ? { hp: [d.hp.c, d.hp.b], mp: [d.mp.c, d.mp.b], ft: [d.ft.c, d.ft.b] } : undefined;
    },
    // A4/3.8: the context-menu report writes to the same queue as /report.
    report: async (doc) => moderation.reports.write({
      ts: new Date().toISOString(),
      reporter: doc.reporter,
      target: doc.target,
      reason: doc.reason,
      // What the two of them said: without it a moderator reading the queue has an
      // accusation and nothing to weigh it against. OT3-188: theirs, not the global ring.
      context: await moderation.chat.contextFor([doc.reporter.account, ...(doc.target.account ? [doc.target.account] : [])]),
    }),
  }, { ...socialTuning, partyLeadGraceMs: config.limits.partyLeadGraceSec * 1000 });
  socialRef = social;
  // Finding 1563: the leaders among them. Who had been gone for two minutes at the end was away already; a character who does anything is written every 45 s.
  const ended = Math.max(...wereHere.map((x) => x.stoppedAt));
  social.expectBack(wereHere.filter((x) => ended - x.stoppedAt < 2 * 60_000).map((x) => x.accountKey), Quests.RESTART_LOAD_MS);

  // OT3-503 slice 4 (layers on only): CROSS-LAYER WHISPER AND PARTY CHAT through the shared
  // dir's mailbox (persist/layerrelay.ts). A whisper to someone the account lease places in
  // another routed layer, and a party line for the members playing elsewhere, are posted to
  // that layer; each layer takes its own mail every relayPollMs and delivers it here. Mutes and
  // blocks are checked where the listener is (the shared social store answers the same in
  // every layer). Off: nothing is opened and chat stays this process's, as before.
  const layerRelay = layerGuard ? new LayerRelay(sharedDir) : undefined;
  if (layerRelay) {
    /** A whisper box's `to` (a character name, a handle, an account key or a wire id) -> an account. */
    const whisperAccount = (to: string): { acct: string; name: string } | undefined => {
      const wire = social.acctIn(to);
      if (wire !== to) return { acct: wire, name: accounts.usernameOf(wire) ?? to };
      const byChar = accounts.characterByName(to);
      if (byChar) return { acct: byChar.key, name: byChar.name };
      const key = accounts.keyForUsername(to) ?? (accounts.existsNow(to) ? to.toLowerCase() : undefined);
      return key ? { acct: key, name: accounts.usernameOf(key) ?? to } : undefined;
    };
    chatCtx.relayWhisper = (player, to, line) => {
      const t = whisperAccount(to);
      const layer = t && t.acct !== player.accountKey ? otherLayerOf(t.acct) : undefined;
      if (!t || layer === undefined) return undefined;
      if (chatCtx.isMuted?.(t.acct, player.accountKey) !== true) {
        try {
          layerRelay.post(layer, 'whisper', { toAcct: t.acct, from: player.name, fromAcct: player.accountKey, text: line });
          metrics.layerRelay.inc({ kind: 'whisper', dir: 'sent' });
        } catch (err) { log('warn', 'layers.relay_post_failed', { kind: 'whisper', error: String(err) }); }
      } else metrics.layerRelay.inc({ kind: 'whisper', dir: 'dropped' });
      return t.name;
    };
    chatCtx.relayParty = (player, msg, members) => {
      const byLayer = new Map<string, string[]>();
      for (const m of members) {
        if (m === player.accountKey || roster.activeForAccount(m)?.inWorld) continue;
        const layer = otherLayerOf(m);
        if (layer !== undefined) byLayer.set(layer, [...(byLayer.get(layer) ?? []), m]);
      }
      for (const [layer, accts] of byLayer) {
        try {
          layerRelay.post(layer, 'party', { accounts: accts, from: player.name, fromAcct: player.accountKey, text: msg.text });
          metrics.layerRelay.inc({ kind: 'party', dir: 'sent' });
        } catch (err) { log('warn', 'layers.relay_post_failed', { kind: 'party', error: String(err) }); }
      }
    };
  }
  const deliverRelayed = (mail: RelayMail): void => {
    const b = mail.body;
    const from = typeof b['from'] === 'string' ? b['from'] : '';
    const fromAcct = typeof b['fromAcct'] === 'string' ? b['fromAcct'] : '';
    const text = typeof b['text'] === 'string' ? b['text'] : '';
    if (from === '' || fromAcct === '' || text === '') return;
    const hears = (acct: unknown): Player | undefined => {
      const p = typeof acct === 'string' ? roster.activeForAccount(acct) : undefined;
      return p?.inWorld && chatCtx.isMuted?.(p.accountKey, fromAcct) !== true ? p : undefined;
    };
    const count = (dir: 'delivered' | 'dropped'): void => metrics.layerRelay.inc({ kind: mail.kind, dir });
    if (mail.kind === 'whisper') {
      // No fromId: player ids are per process and would name someone else here.
      const p = hears(b['toAcct']);
      p?.peer.sendEvent('ChatMessage', { channel: 'whisper', from, text } satisfies ChatMessageBody);
      count(p ? 'delivered' : 'dropped');
    } else if (mail.kind === 'party' && Array.isArray(b['accounts'])) {
      for (const acct of b['accounts']) {
        const p = hears(acct);
        // Still in the speaker's party now (a kick between post and take drops it).
        if (p && socialStore.partyOf(p.accountKey)?.members.includes(fromAcct)) {
          p.peer.sendEvent('ChatMessage', { channel: 'party', from, text } satisfies ChatMessageBody);
          count('delivered');
        } else count('dropped');
      }
    }
  };
  const relayTimer = layerRelay ? guardedInterval('layer_relay', () => {
    try { for (const m of layerRelay.take(worldId)) deliverRelayed(m); }
    catch (err) { log('warn', 'layers.relay_take_failed', { error: String(err) }); } // SQLITE_BUSY: next poll
  }, config.gateway.layers!.relayPollMs) : undefined;
  relayTimer?.unref();

  const trades = new Trades({
    friends: knowEachOther, // finding 1836
    findByName: (name) => roster.findByName(name),
    inventoryOf: (charId) => playerStore.getCached(charId)?.inventory ?? [],
    // OT3-278: every id whose count the trade moved is the server's on a resume (a TradeApply
    // lost with the connection never reached the client's pack).
    setInventory: (charId, inv) => playerStore.update(charId, (doc) => {
      const before = new Map((doc.inventory ?? []).map((i) => [i.id, i.n]));
      const changed = new Set<string>();
      for (const i of inv) if (before.get(i.id) !== i.n) changed.add(i.id);
      for (const id of before.keys()) if (!inv.some((i) => i.id === id)) changed.add(id);
      doc.inventory = inv;
      if (changed.size > 0) markServerInv(doc, changed);
    }, 'now'),
    atomically: (fn) => playerStore.batch(fn), // OT3-278
    send: (p, event, body) => p.peer.sendEvent(event, body as JsLike),
    ledger: (e) => tradeLedger.write(e),
    noteAnomaly: (acct, kind) => moderation.noteAnomaly(acct, kind),
    binding,
    now: () => Date.now(),
    // OT3-294; finding 370: a death being waited out ([rules] downed = false) is down too.
    downed: (id) => (downed?.isDowned(id) ?? false) || deathWait.isWaiting(id),
    contained: (p) => config.economy.containTrade && world.isContained(p),
    statesOf: (charId) => playerStore.getCached(charId)?.itemStates,
    itemMax: (id) => contentTable.itemMax(id), // finding 393
    setStates: (charId, states) => playerStore.update(charId, (doc) => {
      if (Object.keys(states).length) doc.itemStates = states; else delete doc.itemStates;
    }, 'now'),
    commitWith: (fn, rows) => playerStore.batchWith(fn, () => rows()), // OT3-650 mail escrow
    stolenOf: (charId) => playerStore.getCached(charId)?.stolen, // OT3-505
    setStolen: (charId, list) => playerStore.update(charId, (doc) => {
      if (list.length) doc.stolen = list; else delete doc.stolen;
    }, 'now'),
    handingOf: (charId) => playerStore.getCached(charId)?.handing, // finding 2514
    setHanding: (charId, list, soon) => { if (playerStore.getCached(charId)) playerStore.update(charId, (doc) => {
      if (list.length) doc.handing = list; else delete doc.handing;
    }, soon ? 'soon' : 'now'); },
    foldPending: (p) => {
      const led = p.pendingAcquired;
      if (!led || led.size === 0) return;
      playerStore.update(p.charId, (doc) => {
        const inv = (doc.inventory ??= []);
        for (const [id, n] of led) {
          const hit = inv.find((i) => i.id === id);
          if (hit) hit.n += n; else inv.push({ id, n });
        }
      });
      led.clear();
    },
    blocked: (a, b) => socialStore.blockedEitherWay(a.accountKey, b.accountKey), // OT3-278 request gate
    shut: (from, to) => shutTo(from.accountKey, to.accountKey), // finding 2863
    inCombat: (id) => busy.inCombat(id),
    busy: (id) => busy.isBusy(id),
    busyWhy: (id) => busy.why(id), // OT3-952: the trade.refused line names it
    // OT3-953: a dropped side keeps its seat no longer than its session could resume.
    awayGraceMs: Math.min(AWAY_GRACE_MS, Math.max(0, config.login.resumeWindowSec) * 1000),
  });
  world.tradeLock = (p, id) => trades.lockedFor(p, id);
  world.handedOverUnheard = (p, id) => trades.handedOverUnheard(p.charId, id); // finding 2514

  // OT3-650: mail with attachments held in escrow (core/mail.ts); the letters live in players.db.
  const mailStore = new MailStore(playerStore.database);
  const mail = new Mail(config.mail ?? { enabled: false, mailboxCap: 50, expiryMs: 30 * 86_400_000, sendsPerHour: 20, maxBodyChars: 1000 }, {
    store: mailStore,
    trades,
    db: playerStore.database,
    letterTo: (name, sender) => accounts.letterTo(name, sender, (n) => roster.findByName(n)?.accountKey, (key) => { const p = roster.activeForAccount(key); return p?.inWorld ? p.charId : undefined; }), // finding 2866
    publicName: (charId) => { const key = accounts.characterOwner(charId)?.key; return key === undefined ? undefined : publicNameOf(key); }, // OT3-3805
    onlineChar: (charId) => { const p = roster.activeForChar(charId); return p?.inWorld ? p : undefined; },
    refuses: (from, to) => socialStore.blockedEitherWay(from, to) || socialStore.isMuted(to, from),
    friends: knowEachOther, // finding 1792
    charsOf: (account) => accounts.characterIds(account),
    itemMax: (id) => contentTable.itemMax(id), // finding 2860
    send: (p, event, body) => p.peer.sendEvent(event, body as JsLike),
    now: () => Date.now(),
    downed: (id) => (downed?.isDowned(id) ?? false) || deathWait.isWaiting(id), // finding 1707: a corpse is down
    inCombat: (id) => busy.inCombat(id),
  });
  const mailTick = guardedInterval('mail', () => {
    try { mail.sweep(); } catch (err) { log('warn', 'mail.sweep_failed', { error: String(err) }); }
  }, 60_000);
  mailTick.unref?.();

  // OT3-647: the player's own /stuck (core/stuck.ts): a held-still channel, then the staff /send
  // move to a landing this character has already stood on.
  const stuck = new Stuck({
    enabled: config.rules.stuck !== false,
    channelMs: (config.rules.stuckChannelSec ?? 10) * 1000,
    cooldownMs: (config.rules.stuckCooldownMin ?? 15) * 60_000,
  }, {
    now: () => Date.now(),
    byId: (id) => roster.get(id),
    inCombat: (p) => busy.inCombat(p.id),
    downed: (p) => (downed?.isDowned(p.id) ?? false) || deathWait.isWaiting(p.id), // finding 802: a corpse is down
    inDuel: (p) => pvpConsent.inDuel(p.id),
    talking: (p) => quests.talkingOrJustTalked(p.id),
    savedDoor: (p) => playerStore.getCached(p.charId)?.lastDoor,
    questPlace: (p) => questPlaceEntry(p.cellKey, playerStore.getCached(p.charId)?.journal), // finding 692
    // Respawn's own places, in respawn's order (plugins/builtin/respawn.ts respawnNow).
    fallbacks: (p) => {
      const town = believedTown(playerStore.getCached(p.charId)?.settlement, contentTable.doorLinks); // finding 801
      const r = config.rules;
      const shrine = nearestShrine(api, p.id, p.cellKey !== undefined && p.pose ? { cellKey: p.cellKey, x: p.pose.x, y: p.pose.y } : undefined);
      return [
        ...(town ? [{ via: `settlement:${town.name}`, at: { cellKey: town.cellKey, x: town.x, y: town.y, z: town.z } }] : []),
        ...(r.respawnCellKey !== '' ? [{ via: 'respawn_point', at: { cellKey: r.respawnCellKey, x: r.respawnX, y: r.respawnY, z: r.respawnZ } }] : []),
        ...(shrine ? [{ via: 'shrine', at: shrine }] : []),
      ];
    },
    dry: (at) => { const w = contentTable.cellWater; return w ? w.dry(at) : at; }, // OT3-534
    tell: serverWhisper,
    move: (p, at) => sendTeleport(p, at.cellKey, at),
    audit: (row) => adminAudit.write(row),
    count: (result) => metrics.stuck.inc({ result }),
  });
  const questReturn = new QuestPlaceReturn({ // finding 1557
    same: (p) => p.inWorld && roster.get(p.id) === p,
    doc: (p) => playerStore.getCached(p.charId),
    busy: (p) => (downed?.isDowned(p.id) ?? false) || deathWait.isWaiting(p.id) || quests.talkingOrJustTalked(p.id),
    move: (p, at) => sendTeleport(p, at.cellKey, at),
    after: (fn) => { guardedTimeout('questReturn', fn, 8_000).unref(); },
  });
  const stuckTick = guardedInterval('stuck', () => stuck.sweep(), 1_000);
  stuckTick.unref?.();

  // OT3-943: a water lever's level is the puller's (core/ownwater.ts): their client says the water
  // it shows, and the peer reads it for their avatar alone.
  const ownWater = new OwnWater({
    holderOf: (cellKey) => world.holderOf(cellKey),
    byId: (id) => roster.get(id),
    tableLevel: (cellKey) => contentTable.cellWater?.levelOf(cellKey),
    hasTable: () => contentTable.cellWater !== undefined,
    now: () => Date.now(),
    count: (result) => metrics.ownWater.inc({ result }),
  });

  /** Finding 2467: what older builds filed under a cell somebody was only brought to goes under their home, before anything is shown. */
  const homeMoves = (charId: string): void => {
    try {
      const homeOf = (c: string, r: string) => {
        const home = contentTable.movedInFrom(c, r);
        return home !== undefined && HEALED_MOVES.has(contentTable.phaseRefId(home, r) ?? '') ? home : undefined;
      };
      const facts = playerStore.getCached(charId)?.facts;
      const did = refileMoves(structuredClone(facts), homeOf);
      if (did.length === 0) return;
      for (const d of did) for (const c of [d.home, ...d.from]) playerStore.touchFacts(charId, c);
      playerStore.update(charId, (d) => { refileMoves(d.facts, homeOf); }, 'now');
      movedIndex.invalidate(charId);
      phases.forget(charId);
      log('info', 'phase.moves_refiled', { charId, moves: did });
    } catch (err) { log('error', 'phase.moves_refile_failed', { charId, error: String(err) }); } // a repair must never cost the login: the next one tries again
  };

  const contentGate = new ContentGate(config.content.enforce);
  // Approved cosmetic mods (meshes/textures) may differ between players; record-bearing

  const ctx: ServerCtx = {
    // OT3-1063 finding 552: the opening's own cells only (its two rooms are local to each engine).
    creationRestarted: (charId) => {
      if (!playerStore.startOver(charId, isChargenArea)) { log('warn', 'player.creation_over_played_record', { charId }); return; }
      world.forgetCharacter(charId, CHARGEN_EXTERIORS);
      afterRestore?.(charId);
    },
    // OT3-1063 finding 063: [persist] abilityRepair (report by default; apply is the maintainer's).
    abilityRepair: (charId, doc) => { abilityRepairAtLogin(config.persist.abilityRepair, contentTable, charId, doc,
      (fn) => playerStore.update(charId, (d) => { fn(d); repairBases(d); }, 'now'), (ev, f) => log('info', ev, f)); },
    // OT3-1063 finding 942: only what the record itself proves.
    stuckRepair: (charId, doc) => { homeMoves(charId); stuckRepairAtLogin(config.persist.stuckRepair, {
      stageAsked: (q, i) => contentTable.effectTables?.stageAsked?.get(`${q}:${i}`), stageTopics: (q, i) => contentTable.effectTables?.stageTopics?.get(`${q}:${i}`),
      phaseRefId: (c, r) => contentTable.phaseRefId(c, r), phaseRefsOf: (id) => contentTable.phaseRefsOf(id),
      killedOnce: contentTable.killedOnce, respawnQuestActors: contentTable.respawnQuestActors, scriptPlace: (s) => contentTable.clientLocalPlace(s), standing: (records) => cellStore.standingFor(charId, records),
      ...(config.rules.oldStepThings === false ? {} : { stepThings: { writers: (q, i) => contentTable.effectTables?.stageWriters?.get(`${q}:${i}`), keptBy: (ids) => cellStore.keptBy(charId, ids) } }), // finding 2747
    }, charId, doc, absGameHours(cellStore.worldM7().time), (fn, soon) => playerStore.update(charId, fn, soon ? 'sweep' : 'now'), (ev, f) => log('info', ev, f));
      journalBackAtLogin(config.persist.stuckJournal ?? 'report', charId, playerStore.getCached(charId) ?? doc, (fn) => playerStore.update(charId, fn, 'now'), (ev, f) => log('info', ev, f)); // finding 2547
      unreadDeathsAtLogin(config.persist.unreadDeaths ?? 'report', { sure: (rec) => contentTable.sureDeathStages(rec), stagesOf: (rec) => contentTable.deathStagesOf(rec),
        finished: (q, i) => contentTable.effectTables?.questFinishing?.get(q)?.has(i) === true }, charId, playerStore.getCached(charId) ?? doc, (fn) => playerStore.update(charId, fn, 'now'), (ev, f) => log('info', ev, f)); // finding 2595
      lostWalksAtLogin(config.persist.lostWalks ?? 'report', (id) => contentTable.phaseRefsOf(id), charId, playerStore.getCached(charId) ?? doc, (fn) => playerStore.update(charId, fn, 'now'), (ev, f) => log('info', ev, f)); // finding 2266
    },
    worldPeer: () => worldPeerImpl(),
    peerFor: (ck) => peerForImpl(ck),
    isPeer: (p) => isPeerImpl(p),
    config,
    accounts,
    roster,
    content: contentGate,
    engine: new EngineGate(config.engine.enforce, config.engine.pin),
    loginLimiter: new IpRateLimiter(config.limits.loginPerMinPerIp),
    // Tickets are server-minted and unguessable; this bounds a flood, not a guess (connection.ts
    // checkAuthGate). 60 a minute covers a LAN party reconnecting after a restart.
    ticketLimiter: new IpRateLimiter(60),
    chatCtx,
    hooks,
    players: playerStore,
    stateCtx,
    world,
    combat,
    quests,
    social,
    trades,
    mail, // OT3-650
    arrivals: new Arrivals(),
    pvpConsent,
    busy,
    downed, // OT3-294
    storyMovies, untouchable, // finding 1306
    stuck, // OT3-647
    ownWater, // OT3-943
    combatLinger, // OT3-278
    peerQuarantine, // OT3-278
    peerGuard, // OT3-391
    m7,
    admin,
    bans,
    resume,
    worldLine: new WorldLine(),
    insideBefore,
    loopHold,
    simHold,
    moderation,
    tickets,
    track,
    sessions,
    // Phase 4: one-shot scripted encounters replayed for a character who was not there.
    questSpawnsOnEntry: (player, cellKey) => questRepair.onCellEntry(player, cellKey),
    questRepair,
    worldId,
    // Scrollback on arrival: the server-wide conversation, plus world chat.
    // Ordinary ChatMessage events in the order they were said, so the client needs no new
    // handling — history is the same messages, earlier.
    replayChat: (player): void => {
      const lines = replayWindow(
        socialStore.recentChat('global', CHAT_HISTORY_REPLAY),
        socialStore.recentChat('server', CHAT_HISTORY_REPLAY),
        socialStore.recentChat('world', CHAT_HISTORY_REPLAY),
        ...((): ReturnType<typeof socialStore.recentChat>[] => { // OT3-650: the fellowship's channel
          const id = socialStore.fellowshipOf(player.accountKey)?.id;
          return id === undefined ? [] : [socialStore.recentChat(fellowshipScope(id), CHAT_HISTORY_REPLAY)];
        })(),
        // OT3-650: each faction channel the character belongs to NOW (an expelled member gets none).
        ...factionChannels.channelsOf(player).map((c) =>
          socialStore.recentChat(factionScope(c.id), CHAT_HISTORY_REPLAY).map((l) => ({ ...l, faction: c.id }))),
      );
      for (const l of lines) {
        // A listener who muted the speaker never received the line live, and must not get it
        // through the back door on their next join. The same is true of a BLOCK, which is the
        // stronger control and was not applied here at all — a blocked player's lines came
        // back on every join.
        if (l.acct !== player.accountKey
          && (socialRef?.isMuted(player.accountKey, l.acct)
            || socialStore.blockedEitherWay(player.accountKey, l.acct))) continue;
        player.peer.sendEvent('ChatMessage', {
          channel: l.channel as 'global' | 'server' | 'party' | 'fellowship' | 'faction',
          ...('faction' in l && typeof l.faction === 'string' ? { faction: l.faction } : {}),
          ...(l.channel === 'server' ? {} : { from: l.name }),
          text: l.text,
          at: l.ts, replay: true, // finding 1105: a client that kept its chat drops the ones it has
        });
      }
    },
    onPlayerLeftWorld: (accountKey: string): void => {
      const charId = roster.activeForAccount(accountKey)?.charId;
      if (charId) escorts.leaving(charId); // finding 745: before their record is let go
      if (charId) keepLeftFacts(charId); // finding 1187
      // Only OUR row: a player who moved to another world has already written a row naming
      // that world, and deleting theirs from the world they left would blink them offline.
      socialStore.clearPresence(accountKey, worldId ?? 'default', Date.now());
    },
    motd: () => motd,
  };

  // The web dashboard. Its three original endpoints keep their exact shapes (scripts point
  // at them); everything else is new surface gated on account roles rather than the shared
  // token, which now survives only as an automation credential.
  // OT3-700 / OT3-1011: invited accounts read the hosted copy while [content] serveToInvited is
  // on; every signed-in account does while [content] serveToAll is on.
  const hostedGrant = hostedFilesGrant(accounts, () => config.content);
  const adminRoutes = adminDashboardRoutes({
    // OT3-293: "/" is the chooser when this server holds the player app (no Caddy in front).
    ...(clientDir ? { chooser: chooserRoute({ clientDir, singlePlayer: () => config.setup.singlePlayer }) } : {}),
    dataDir: opts.dataDir,
    sharedDir,
    config: () => config,
    accounts,
    sessions: adminSessions,
    loginLimiter: new IpRateLimiter(config.limits.loginPerMinPerIp),
    // A valid session is still bounded. Generous enough that a person clicking around never
    // notices, tight enough that a stolen token cannot be used to hammer /console.
    apiLimiter: new IpRateLimiter(600),
    sharedToken: config.admin.dashboardToken,
    // The multiplayer server proxies an operator's clicks to this game with the platform
    // credential; see gatewayPrincipal in net/admin/auth.ts. Loopback only.
    gatewayToken: config.gateway.serverToken,
    setupToken,
    gameDataDir: gameDataDir(sharedDir),
    version: VERSION,

    // OT3-295: the raw command box's line, parsed with quoting (cmdline.ts); the dashboard's
    // forms send {cmd, args} instead (runStructured), so a name with a space never meets a parser.
    runCommand: async (actor, line) => {
      const parsed = parseCommandLine(line.replace(/^\//, '').trim());
      if (!parsed.ok) return { ok: false, message: parsed.error, outcome: 'error' };
      const parts = parsed.args;
      const cmd = (parts.shift() ?? '').toLowerCase();
      return execAs(actor, cmd, parts);
    },
    runStructured: (actor, cmd, args) => execAs(actor, cmd.toLowerCase(), args),
    auditRows: (limit, filter) => admin.auditRecent(limit, filter),
    // OT3-277: the World facts panel. The list is a read; every change is the /facts command
    // through the same gate (rank, outrank, veto, admin_audit), with its args kept whole so a
    // cell key with spaces survives.
    factsList: async (who) => {
      if (!factAdmin) return { error: 'World facts are not available on this world.' };
      const charId = roster.findByName(who)?.charId ?? await admin.resolveChar(who);
      const l = charId ? await factAdmin.list(charId) : undefined;
      return l ?? { error: `No character "${who}".` };
    },
    factsAction: (actor, args) => execAs(actor, 'facts', args),
    commandCatalog: () => Object.entries(ADMIN_COMMANDS).map(([name, spec]) => ({
      name,
      usage: spec.usage,
      help: spec.help,
      minRank: spec.minRank,
      ...(name === 'tp' || name === 'tpto' ? { inGameOnly: true } : {}),
    })),

    recentLogs: (limit, filter) => logHistory(limit, filter),
    metricsSnapshot: () => summariseMetrics(),
    itemSourceOf: (charId) => itemSources.tally(charId), // OT3-278
    itemSourceWorst: () => itemSources.worst(),
    // OT3-192: the Economy page. OT3-189's counters as JSON: gold in/out by source since this
    // process started, and the items gained most over the last 1-2 hours.
    worldMap: () => {
      const dir = gameDataDir(sharedDir);
      const gd = detectGameData(dir, orderedContent(dir, sharedDir));
      return gd.ok ? worldMapFor(gd.dir, gd.contentFiles) : undefined;
    },
    economy: () => {
      const sources: GoldSource[] = ['loot', 'merchant', 'quest', 'trade', 'admin', 'other'];
      const rows = sources.map((source) => ({ source,
        in: metrics.goldIn.get({ source }) ?? 0, out: metrics.goldOut.get({ source }) ?? 0 }));
      return { since: new Date(startedAt).toISOString(), gold: rows, topItems: metrics.itemMovers.topItems() };
    },
    // OT3-192: the Signups & abuse page. Accounts made lately and who is still on H2 probation,
    // addresses shared across accounts (OT3-186 login history), and the live bans.
    signups: (days) => {
      const now = Date.now();
      const since = now - Math.min(Math.max(1, days || 7), 90) * 86_400_000;
      const probMs = config.limits.probationHours * 3_600_000;
      const recent = accounts.listAll()
        .map((a) => ({ a, created: Date.parse(a.createdAt) }))
        .filter(({ created }) => Number.isFinite(created) && created >= since)
        .sort((x, y) => y.created - x.created);
      return {
        probationHours: config.limits.probationHours,
        accounts: recent.slice(0, 200).map(({ a, created }) => ({
          account: a.name, username: a.username ?? null, createdAt: a.createdAt,
          probationUntil: (a.rank ?? 0) === 0 && probMs > 0 && created + probMs > now ? new Date(created + probMs).toISOString() : null,
          banned: !!bans.isAccountBanned(a.name),
          lastIp: logins.recent(a.name, 1)[0]?.ip ?? null,
        })),
        total: recent.length,
        sharedIps: logins.sharedIps(since),
        bans: bans.entries().map((b) => ({ scope: b.scope, key: b.key, ...b.entry })),
      };
    },

    // Absent on other layouts, and the update routes say so honestly.
    clientDir,
    maintenance: {
      get: () => ({ on: maintenance.on, message: maintenance.message }),
      set: (on, message) => {
        maintenance.on = on;
        maintenance.message = message;
        try {
          if (on) writeFileSync(maintenanceFile, JSON.stringify({ on, message }));
          else rmSync(maintenanceFile, { force: true });
        } catch (e) {
          // A read-only data dir: the switch still works for this process's lifetime.
          log('warn', 'server.maintenance_persist_failed', { error: String(e) });
        }
        if (on) {
          for (const p of roster.humansInWorld()) {
            p.peer.disconnect('SHUTDOWN', closedWords(message), { recovering: true });
          }
        }
      },
    },
    unsaved: () => unsavedWords(unsaved()),
    restart: (reason) => {
      log('warn', 'server.restart_requested', { reason });
      // The SAME graceful path SIGTERM already takes — connections closed, stores flushed —
      // rather than a second shutdown implementation that would drift from it. Docker's
      // restart policy brings the process back with whatever was just saved.
      process.kill(process.pid, 'SIGTERM');
    },
    rollingRestartPeers: () => peerRollImpl(),
    exportData: async (res) => exportDataDir(opts.dataDir, res),

    // Savegames for the dashboard. Same storage and same shared dir the player path uses, so
    // an imported save is indistinguishable from one the game uploaded.
    saveStorage: () => (lockerStorage as SaveStorageLike | undefined),
    maxSaveBytesPerAccount: config.locker.maxSaveBytesPerAccount,

    mailConfigured: () => config.notifications.smtpHost !== '',
    ...passwordReset({
      accounts, sessions: adminSessions, mail: mailCfg,
      base: () => lockerPublicBase(config.setup.domain, port, config.locker.publicBase),
      serverName: () => config.server.name,
    }),
    deleteAccount: async (key) => {
      // Erasure was written to run offline against a quiet data dir. Live, the risk is the
      // account store's write-behind flushing a cached copy back after the delete, so: cut
      // the session, drain the queue, and only then erase.
      roster.activeForAccount(key)?.peer.disconnect('KICKED', 'account erased');
      await accounts.flush();
      const report = await deleteAccount(opts.dataDir, key);
      if (!report.account && !report.player) {
        return { ok: false, message: 'nothing found under that name' };
      }
      return {
        ok: true,
        message: `erased ${key}: account=${report.account} character=${report.player} ` +
          `bans=${report.bans} identities=${report.identities}`,
      };
    },

    // OT3-278 (tables): the mods page's stamp warning and "Regenerate tables".
    tables: {
      status: () => tablesStatus(),
      regenerate: () => regenerateTables({ sharedDir, dataDir: gameDataDir(sharedDir), list: tablesListNow(), buildId: `server-${VERSION}`, encoding: config.content.encoding }),
    },
    overview: async (role) => ({
      world: { id: worldId, mode: 'public' },
      // OT3-700: the invite code, owners only (the overview's invite link), as the gateway's.
      ...(roleAtLeast(role, 'owner') && inviteRequired(config) ? { inviteCode: config.login.inviteCode } : {}),
      // OT3-278 (tables): which table set runs and whether it fits this world.
      tables: tablesStatus(),
      maxPlayers: config.server.maxPlayers,
      uptime: Math.round((Date.now() - startedAt) / 1000),
      system: await sysInfo(),
      // SINGLE PLAYER HAS PLAYERS TOO, they just never join a world: the browser runs the
      // engine and only ever talks to the locker. `players` below is the WS roster, so it is
      // permanently empty in that mode and the dashboard reported "0 in the world" to an
      // operator who was playing at that moment. Five minutes is a compromise between the
      // save mirror's own cadence and not showing somebody who has closed the tab.
      playing: lockerSessions.activeSince(5 * 60 * 1000),
      players: roster.humansInWorld().map((p) => ({
        id: p.id,
        name: p.name,
        account: p.accountKey,
        cellKey: p.cellKey ?? null,
        rank: p.rank,
        anomalies: moderation.anomaliesFor(p.accountKey),
        // OT3-278: staff flags (auto-expiring evidence) and the last 20 refusals (core/refusals.ts).
        flags: refusals.flags(p.accountKey),
        refusals: refusals.recent(p.accountKey),
        // OT3-497: a live quarantine (no drops / container puts) and when it lifts itself.
        quarantinedUntil: moderation.quarantine.get(p.accountKey)?.untilMs ?? null,
        // The roster's mute/unmute buttons were the only way to mute, and nothing showed
        // whether someone WAS muted.
        muted: socialRef?.isMuted(SocialStore.SERVER_MUTER, p.accountKey) ?? false,
        // OT3-193: where on the map, and which region peer simulates them.
        region: p.cellKey ? regionOfImpl(p.cellKey) : null,
        pos: p.pose ? { x: Math.round(p.pose.x), y: Math.round(p.pose.y) } : null,
      })),
      peers: peerHealthImpl(),
      sim: simHealthImpl?.snapshot() ?? null, // OT3-278: up / restarting / recovering, and why
      simRegions: simRegionsImpl(), // OT3-301: the same per region ([[simPeer.regions]] only)
      cluster: clusterStatusImpl(), // OT3-501: slots, clusters per slot, the handover in flight
    }),
    reports: async (limit) => ({
      reports: (await moderation.reports.list(Math.min(Math.max(1, limit || 20), 100))).map(reportView),
    }),
    action: async (kind, target, detail, by) => {
      const online = target === '' ? undefined : roster.activeForAccount(target.toLowerCase());
      // OT3-191: every action on a PERSON goes through the command table, so the dashboard
      // obeys the same rank ladder and outrank rule as /kick and lands in admin_audit. The
      // operator's rank comes from their account (operatorRank), not the route's role.
      const asStaff = async (cmd: string, args: string[], done: RegExp) => {
        const name = by || 'dashboard';
        const actor = { id: -1, name, accountKey: name.toLowerCase(), charId: '', ip: '(dashboard)',
          rank: await operatorRank(accounts, name), inWorld: false, peer: { disconnect: () => {}, send: () => {} } } as unknown as Player;
        const r = await admin.execRec(actor, cmd, args);
        return { ok: r.outcome === 'ok' && done.test(r.message), message: r.message, outcome: r.outcome };
      };
      switch (kind) {
        case 'kick':
          if (!online) return { ok: false, message: `${target} is not online` };
          return asStaff('kick', [online.name, ...(detail ? [detail] : [])], /^Kicked /);
        case 'ban':
          return asStaff('ban', [target, ...(detail ? [detail] : [])], /^Banned /);
        case 'unban':
          return asStaff('unban', [target], /^Unbanned /);
        case 'mute':
          return asStaff('mute', [target, 'perm', ...(detail ? [detail] : [])], /^Muted /);
        case 'unmute':
          return asStaff('unmute', [target], /^Unmuted /);
        case 'handleChanged': {
          // OT3-297: the gateway's front door (POST /auth/profile) saved a new handle for this
          // account. The NAME comes from the shared account store, never from the request: the
          // front door already ran setUsername's validation, and the world only applies what
          // was stored. Same path as an in-game ProfileSetup (Roster.renameLive), so a session
          // already showing that name announces nothing, and an offline account is a no-op.
          const key = target.toLowerCase();
          const account = key === '' ? undefined : await accounts.get(key);
          if (!account?.username) return { ok: false, message: `${target} has no handle on file` };
          const live = new Set(roster.inWorld().filter((p) => p.accountKey === key));
          if (online) live.add(online);
          if (live.size === 0) return { ok: true, message: `${target} is not online; the handle applies at next join`, live: false };
          let announced = 0;
          for (const p of live) if (roster.renameLive(p, account.username)) announced++;
          log('info', 'player.handle_relayed', { account: key, username: account.username, sessions: live.size, announced });
          return { ok: true, message: `${account.username} applied to ${live.size} live session(s)`, live: true };
        }
        // OT3-503 slice 4: the gateway (or a dashboard form) asks this layer to hand one account,
        // or everyone, to another layer. Through the /layer command, so the operator's rank, the
        // outrank rule and admin_audit apply exactly as for a typed /layer.
        case 'layerHandoff':
          if (!online) return { ok: false, message: `${target} is not online in this layer` };
          return asStaff('layer', ['move', online.name, detail, '--', 'requested by staff'], /^Moved /);
        case 'layerDrain':
          return asStaff('layer', ['drain', target, '--', detail || 'requested by staff'], /^Draining /);
        case 'broadcast':
          if (detail === '') return { ok: false, message: 'nothing to say' };
          broadcastChat(roster, operatorLine(detail));
          return { ok: true, message: 'broadcast sent' };
        case 'resetCell':
          await m7.resetCellNow(target);
          return { ok: true, message: `reset ${target}` };
        case 'respawnHere': {
          // WHERE SOMEBODY IS STANDING, rather than four numbers nobody knows.
          //
          // Respawn is a cell key plus a world-space X/Y/Z, and the settings page asked an
          // operator to type all four. Nobody knows the grid coordinates of Balmora, and the
          // shipped default is the DEMO's cell — respawn.ts already warns that it is wrong for
          // real content, which is an admission that the field is unusable as it stands.
          //
          // A dropdown of named cities would need a table of coordinates for every deployment's
          // content, and this server cannot read one: core/esm.ts parses the TES3 header and
          // nothing else, so it does not know what cells exist, let alone where in them the
          // ground is. Guessing would put players inside rock or out at sea.
          //
          // The player already solved it by walking there. This takes their live position,
          // which is by construction a place a person can stand, and works for vanilla, mods
          // and Tamriel Rebuilt alike without knowing anything about any of them.
          if (!online) return { ok: false, message: `${target} is not online` };
          if (!online.cellKey || !online.pose) {
            return { ok: false, message: `${target} has not finished loading into the world yet` };
          }
          const at = { cellKey: online.cellKey, x: online.pose.x, y: online.pose.y, z: online.pose.z };
          const saved = saveSection(opts.dataDir, 'rules', {
            respawnCellKey: at.cellKey, respawnX: at.x, respawnY: at.y, respawnZ: at.z,
          }, sharedDir);
          if (!saved.ok) return { ok: false, message: saved.error };
          log('warn', 'admin.respawn_moved', { ...at, from: target });
          return {
            ok: true,
            message: `respawn set to where ${target} is standing (${at.cellKey}) — it applies on restart`,
          };
        }
        default:
          return { ok: false, message: `unknown action ${kind}` };
      }
    },
  });

  const httpServer = createHttpServer(() => ({
    name: config.server.name,
    motd,
    contentPolicy: config.content.enforce,
    enginePolicy: config.engine.enforce,
    // ALWAYS FALSE, and the field is kept only because launchers read it.
    //
    // This used to be `config.server.password !== ''`, which was already misleading and
    // became actively wrong once that value started generating itself: [server].password is
    // exclusively the sim peer's credential and is never checked against a player (see
    // checkAuthGate in net/connection.ts, which says so at length). Reporting true made a
    // launcher prompt for a join password that nothing would ever verify — a door with no
    // lock and no handle. There is no player-facing server password in this protocol.
    requiresPassword: false,
    allowsRegistration: config.login.allowRegistration && !config.login.requireInvite, // OT3-700: invite-only is not open
    playerCount: roster.humansInWorld().length,
    connectedCount: roster.humanCount, // F3: keeps a world alive while a player is loading / at chargen
    // Live, not configured: the supervisor's own count of running engines. One peer carries
    // the whole world now, so this is normally 0 or 1.
    peerCount: simPeers.running,
    // OT3-278: the gateway's /worlds and the launcher's Online card read this.
    sim: simHealthImpl?.snapshot() ?? { state: 'off', unsimulatedSec: 0 },
    pvp: config.rules.pvp,
    mode: 'public',
    players: roster.humansInWorld().map((p) => ({
      id: p.id,
      name: p.name,
      cellKey: p.cellKey ?? null,
      // For the gateway (whose /status read is internal): "is this character in the world".
      ...(process.env.OMW_WORLD_ID ? { charId: p.charId } : {}),
      ...(playerStore.getCached(p.charId)?.stats?.level !== undefined
        ? { level: playerStore.getCached(p.charId)!.stats!.level }
        : {}),
    })),
    maxPlayers: config.server.maxPlayers,
    uptime: Math.round((Date.now() - startedAt) / 1000),
    version: VERSION,
    unsaved: unsaved(),
  }), config.metrics, createAuthRoutes({
    config,
    oidc,
    identities,
    adminSessions, // return=admin SSO flows mint dashboard sessions from the same store

    tickets,
    sessions,
    lockerSessions,
    accounts,
    bans,
    // SSO round trips draw from the same per-IP auth budget as Register/Login: one
    // attacker should not get a second, separate allowance by using the HTTP door.
    limiter: new IpRateLimiter(config.limits.loginPerMinPerIp),
  }, chainRoutes(
    gateAdmin(adminRoutes, () => config.admin.allowFrom),
    // Before the locker: blob URLs carry their capability in the path, not a Bearer header.
    blobRoutes(lockerStorage instanceof FsStorage ? lockerStorage : undefined),
    // "This server hands out the files" — the wizard's other delivery answer. Reads the
    // stored answer per request, so switching it off in the dashboard stops the serving
    // without a restart.
    mwDataRoutes({
      gameDataDir: gameDataDir(sharedDir),
      iniDirs: [sharedDir], // OT3-2657
      playOrderDir: playOrderDir(sharedDir),
      // Re-read per request, like the delivery answer above: enabling a mod in the dashboard
      // should reach the next player to load the page, not the next restart.
      modDoc: () => presentMods(gameDataDir(sharedDir), readModDoc(sharedDir)),
      allowStockSwap: () => config.content.allowStockSwap,
      meshCleanup: () => config.engine.meshCleanup,
      meshCollisionFixes: () => config.engine.meshCollisionFixes,
      dataOrigin: () => config.content.dataOrigin,
      mayServe: esmOwnerGate(locker, lockerSessions, hostedGrant),
    }),
    lockerRoutes({
      locker, sessions: lockerSessions, hostedGrant,
      eraseSaves: (acct) => eraseSaves(sharedDir, acct, lockerStorage),
      baseFor: (req) => requestBase(req, config.locker.hosts, lockerBase),
    }),
    // Last: the player app, for any path nothing above claimed (issue #203).
    ...(clientDir ? [clientRoutes({
      clientDir,
      singlePlayer: () => config.setup.singlePlayer, // OT3-293: /launcher.html -> "/" or /join
    })] : []),
  )), () => (setupMode ? blockers : []));
  // Derived at scrape time from the roster, so no teardown path can strand the gauge.
  // humansInWorld, not inWorld: the sim peer is infrastructure. Counting it here would make
  // every world look like it has a player in it — the reason maxPlayers and the roster exclude
  // it too — and an operator reading this gauge for capacity would be reading one peer per
  // cluster as load.
  const unhooks: (() => void)[] = []; // metric collectors to release at close
  // OT3-503 slice 5: per-layer population and lease count (layers on only).
  if (layerGuard) {
    unhooks.push(
      metrics.layerPlayers.addCollector(() => [{ labels: { layer: worldId }, value: roster.humansInWorld().filter((p) => !p.bot).length }]),
      metrics.layerLeases.addCollector(() => [{ labels: { layer: worldId }, value: layerGuard.heldAccounts().length }]),
    );
  }
  const unhookGauge = metrics.sessionsInWorld.addCollector(() => roster.humansInWorld().length);
  const backupStatus = join(sharedDir, 'backup-status.json');
  const unhookBackupAge = metrics.backupAgeSec.addCollector(() =>
    existsSync(backupStatus) ? Math.round((Date.now() - statSync(backupStatus).mtimeMs) / 1000) : -1);

  // Phase H4: the on-demand simulation peer. Wired at ONE point rather than hooked into
  // join/leave in connection.ts, because ensure()/markIdle() are idempotent by design and a
  // periodic observation of the roster cannot drift out of sync with it the way paired
  // hooks can (a missed leave would strand a peer forever — exactly the leak the reaper
  // exists to prevent). Disabled by default; see [simPeer] in config.default.toml.
  // Tier detection. The peer's manifest becomes the world's canonical content list once it
  // connects (see connection.ts handleHello) — the server cannot DERIVE that list, because a
  // real client's includes engine-resource entries (builtin.omwscripts, *.omwgame) that no
  // data folder contains.
  // The operator's saved load order, if the dashboard's mod manager has ever written one.
  const gameData = detectGameData(gameDataDir(sharedDir), orderedContent(gameDataDir(sharedDir), sharedDir));
  log('info', 'gamedata.detect', { ok: gameData.ok, reason: gameData.reason });
  // Backlog 299: the peer's manifest is pinned with the server's own plugin hashes, so
  // 'strict' can tell a same-named, different-version plugin from the world's copy.
  // Read per call, so a dashboard change to a swap lands without a restart.
  const modStack = () => resolveMods(presentMods(gameDataDir(sharedDir), readModDoc(sharedDir)),
    { allowStockSwap: config.content.allowStockSwap });
  contentGate.hashes = () =>
    hashContentFiles(gameData, presentMods(gameDataDir(sharedDir), readModDoc(sharedDir)).mods, modStack());
  contentGate.swapped = () => new Map(modStack().swaps.map((s) => [s.file.toLowerCase(), s.name]));
  // OT3-278 (tables): the load order the tables must have been built from, read per call (a
  // dashboard mod change lands without a restart), and the sizes of the server's own copies.
  const tablesList = () => tableContentList(gameData, modStack());
  setAllowLuaMods(config.mods.allowLua); // OT3-278
  tablesListNow = tablesList;
  tablesStatus = () => ({
    dir: phaseTablesDir,
    stamp: contentTable.stamp ?? null,
    problems: contentTable.stampProblems.map(describeProblem),
    // What the tables should be built from now (the dashboard's mod list), vs. the stamp.
    current: tablesList().map((e) => e.name),
    matchesCurrent: contentTable.stamp ? checkStamp(contentTable.stamp, tablesList().map((e) => e.name), { sizes: sizesOf(tablesList()) }).length === 0 : null,
    missingSections: contentTable.missingSections,
    refusingPlayers: config.phases.requireMatchingTables && contentTable.stampProblems.length > 0,
  });
  contentTable.worldSizes = () => sizesOf(tablesList());
  contentGate.sizes = () => sizesOf(tablesList()); // OT3-278 (editions)
  contentTable.worldEncoding = config.content.encoding;
  if (gameData.ok) contentTable.verifyStamp(tablesList().map((e) => e.name), 'boot');

  // THE SIM PEER IS NOT OPTIONAL. There is exactly one mode: the server runs its own headless
  // engine, and that engine is the only thing allowed to simulate NPCs. What used to be "tier
  // 1" — no game data, NPCs simulated by whichever player's browser was nearest — is gone,
  // because a player's machine authoring NPC state for everyone else is precisely the thing
  // server authority exists to prevent. Without a peer, cells have no eligible holder at all
  // and NPCs never move for anyone, so booting in that state would be shipping a broken world
  // that reports itself healthy. Refuse instead, and say exactly which piece is missing.
  // opts.requireGameData is a CODE-level seam for in-process callers (the test suite builds
  // dozens of servers and cannot ship 500MB of retail data). Deliberately not a config key and
  // not an env var: an operator cannot reach it, so a real deployment can never opt out of
  // running its own simulation. This is not tier 1 returning through the back door — a server
  // built this way has no peer, so its cells simply have no holder.
  //
  // SETUP MODE, and why it replaces refusing to boot.
  //
  // The rule above is right about the danger: a server with no peer must never look like a
  // working world. It was wrong about the remedy. Dying at startup puts the problem and the
  // only page that explains it behind the same door — a fresh `docker compose up` exits
  // before serving anything, and an operator who finishes the setup wizard and presses
  // Restart gets a container that crash-loops with the dashboard gone. Both observed.
  //
  // Setup mode keeps the safety property and drops the self-lockout. When the world cannot
  // be simulated the server comes up, serves ONLY the admin surface, refuses every game
  // connection with the reason, logs it at error level, and reports itself UNHEALTHY so a
  // healthcheck or a monitor still sees a broken server. Nothing about it claims to be a
  // working world; it is a wrench you can reach, instead of a locked door.
  //
  // Note this is no longer conditional on whether setup has happened. Tying it to "no owner
  // yet" meant completing the wizard armed the crash-loop for the very next restart, which
  // is the worst possible moment. requireGameData:false remains the code-level seam the test
  // suite uses; an operator still cannot reach it.
  config.simPeer.binary = findPeerBinary(config.simPeer.binary);
  const blockers: string[] = [];
  if (!gameData.ok) {
    blockers.push(`${gameData.reason} — copy your Morrowind Data Files (Morrowind.esm and `
      + 'Morrowind.bsa at minimum) into the game data folder');
  }
  if (!config.simPeer.binary) {
    blockers.push('no headless openmw binary found: set [simPeer].binary, or use an image '
      + 'that includes one. The server simulates NPCs itself and cannot without it');
  }
  if (config.server.password === '') {
    blockers.push('[server].password is empty — the sim peer authenticates with it, and an '
      + 'empty one refuses every peer');
  }
  // There is no other server mode to exempt: single player (OT3-293) runs in the browser and
  // never reaches this process, so every blocker above always applies.
  const setupMode = blockers.length > 0 && opts.requireGameData !== false;
  if (setupMode) {
    log('error', 'server.setup_mode', {
      blockers,
      note: 'The world cannot run yet, so players are refused and this server reports '
        + 'itself unhealthy. The admin dashboard at /admin is up: fix the items above there '
        + 'or on disk, then restart.',
    });
  }
  config.simPeer.enabled = gameData.ok && config.simPeer.binary !== '';
  log('info', 'simpeer.ready_to_spawn', {
    binary: config.simPeer.binary,
    content: gameData.contentFiles.join(', '),
  });

  // Per-world peer config. Each world process is its own dataDir, so its sim peer gets its own
  // config + user-data dirs (default under the world's dataDir) — two worlds' peers must not
  // share a userdata dir. The peer's openmw.cfg is GENERATED here from the detected game data
  // (buildPeerCfg): data=, content= in load order, fallback-archive= per BSA, resources=.
  if (config.simPeer.enabled && gameData.ok) {
    const cfgDir = config.simPeer.configDir || join(opts.dataDir, 'peer-config');
    const udDir = config.simPeer.userDataDir || join(opts.dataDir, 'peer-userdata');
    mkdirSync(cfgDir, { recursive: true });
    mkdirSync(udDir, { recursive: true });
    // F15: seed this world's navmesh cache from a prebuilt db, if one is configured.
    //
    // The peer caches navmesh to <user-data>/navmesh.db and a warm restart regenerates NOTHING --
    // measured on the peer image: cold adds 138 collision shapes and builds a 3.55MB db, warm adds
    // 0 and the file comes back byte-identical. The catch is that every world has its own
    // user-data dir on purpose (two worlds must not share one), so each newly spawned world pays
    // the cold cost again -- and the gateway spawns and idle-reaps worlds continuously.
    //
    // COPIED, never symlinked or shared: openmw disables writes when it detects another process
    // on the same navmeshdb ('writes to navmeshdb are disabled to avoid concurrent writes from
    // multiple processes'), which would leave every world after the first unable to extend its
    // own cache. Each world gets its own writable copy that starts warm.
    //
    // Only seeds when the destination is absent, so a world that has already built its own cache
    // is never clobbered, and a restart of an existing world keeps whatever it learned.
    const navmeshTemplate = config.simPeer.navmeshTemplate;
    const navmeshDest = join(udDir, 'navmesh.db');
    if (navmeshTemplate && !existsSync(navmeshDest)) {
      try {
        copyFileSync(navmeshTemplate, navmeshDest);
        log('info', 'simpeer.navmesh_seeded',
          { from: navmeshTemplate, to: navmeshDest, bytes: statSync(navmeshDest).size });
      } catch (err) {
        // Never fatal: a missing or unreadable template just means this world generates its own
        // navmesh the slow way, which is exactly the behaviour before this existed.
        log('warn', 'simpeer.navmesh_seed_failed', { from: navmeshTemplate, error: String(err) });
      }
    }
    // Resources ship beside the binary (…/bin/openmw -> …/share/openmw/resources).
    const resources = join(dirname(config.simPeer.binary), '..', 'share', 'openmw', 'resources');
    // WITH THE MODS. The peer simulates the world the players are in, so it has to load the
    // same content they do. Without this it ran vanilla while every browser ran the mod list:
    // the two disagree about what exists, and ContentGate — which is there to catch exactly
    // that — would refuse every player from a server the operator had just configured.
    //
    // Read here rather than at boot, so the cfg written on a restart reflects whatever the
    // dashboard last saved.
    writeFileSync(join(cfgDir, 'openmw.cfg'),
      buildPeerCfg(gameData, resources,
        resolveMods(presentMods(gameDataDir(sharedDir), readModDoc(sharedDir)),
          { allowStockSwap: config.content.allowStockSwap }))
        // OT3-278 (tables): a non-default code page is the engine's encoding= too (win1252 is its default).
        + (config.content.encoding !== 'win1252' ? `encoding=${config.content.encoding}\n` : ''));
    // Pace the peer. Headless means nothing else will.
    writeFileSync(join(cfgDir, 'settings.cfg'), buildPeerSettings({ meshCleanup: config.engine.meshCleanup, meshCollisionFixes: config.engine.meshCollisionFixes }));
    config.simPeer.configDir = cfgDir;
    config.simPeer.userDataDir = udDir;
    log('info', 'simpeer.cfg_written', { configDir: cfgDir, resources });
  }

  // OT3-1086: each player's blows, counted from every peer line, said once a minute (combat.summary).
  const combatStats = new CombatStats();
  const combatTick = guardedInterval('combat_summary', () => {
    for (const s of combatStats.drain((id) => roster.get(id)?.name)) log('info', 'combat.summary', { ...s });
    // What the players' pages send for the scripts they run (script classes), once a minute: the load no bot makes.
    const orders = world.scriptOrders.takeTally(), locals = quests.takeLocalsFiled();
    if (locals > 0 || Object.keys(orders).length > 0) {
      log('info', 'scripts.summary', { players: roster.humansInWorld().filter((p) => p.bot !== true).length, locals, ...orders });
    }
  }, 60_000);
  (combatTick as { unref?: () => void }).unref?.();
  const simPeers = new SimPeerSupervisor({
    // Finding 1970. The same object, not a copy: the supervisor reads later changes from it.
    settings: Object.assign(config.simPeer, { idleStands: !config.fx.off.includes('idlegestures') }),
    onLine: (text) => {
      if (combatStats.note(text)) return;
      // OT3-1611: a walker standing at a cliff the guard cut its leg at (core/cliffstands.ts).
      const stand = parseCliffStand(text);
      if (stand) {
        metrics.cliffStands.inc({ package: packageLabel(stand.pkg) });
        log('warn', 'peer.cliff_stand', { ...stand });
      }
    },
    // OT3-502: [simPeer] wsUrl (a wss:// or private-network URL); empty = loopback, as before.
    wsUrl: () => config.simPeer.wsUrl || `ws://127.0.0.1:${port}/ws`,
    password: config.server.password,
    aggro: config.aggro, // OT3-1077
    deathEndsAggro: config.rules.deathEndsAggro !== false, // finding 2430
    ...(opts.simPeerSpawner ? { spawner: opts.simPeerSpawner } : {}),
    onCrash: (key, exit) => {
      for (const q of peerQuarantine.onCrash(key, exit).quarantine) {
        moderation.noteAnomaly(q.account, 'peer_crash');
        roster.activeForAccount(q.account)?.peer.disconnect('KICKED', 'disconnected after repeated world simulator crashes; staff have been notified');
      }
    },
  });
  ctx.simPeers = simPeers;
  // OT3-502: peers on other hosts, each bound to one key with its own token (peers/remotepeer.ts).
  const remotePeers = new RemotePeers(config.simPeer.remotePeers ?? []);
  for (const d of remotePeers.list()) simPeers.bindRemote(d.account, d.key);
  ctx.remotePeers = remotePeers;
  if (remotePeers.size > 0) log('info', 'simpeer.remote_peers', { peers: remotePeers.list().map((d) => `${d.account}->${d.key}`).join(',') });
  ctx.gameDataOk = gameData.ok;
  // OT3-30: a world whose peer has ever reported its list starts pinned to it, so the gap
  // before this boot's peer says hello is not an adopt-first window for a modified client.
  // The peer's hello still re-pins (connection.ts), so a changed data folder wins.
  const lastList = cellStore.contentList();
  if (gameData.ok && lastList?.length) {
    contentGate.setAuthoritative(lastList.map((name, idx) => ({ name, idx, size: 0 })), false);
  }
  // ONE PEER, EVERY OCCUPIED CELL. A peer used to be one ~450 MB engine process per occupied
  // cell (3dd85a68), deployed because anchored cells LOADED but never TICKED: the engine's
  // animation/movement gate still measured range from the peer's own avatar. That gate is
  // fixed at the source now (mwmechanics/actorutil nearestSimDistanceSqr — every range check
  // measures from the nearest anchor), and STATUS.md measured the consolidation as free:
  // 8 anchored cells cost no more than 1, because the ESM store and every subsystem are
  // shared. So the fan-out was paying N processes for something one process already does.
  //
  // Anchors are WORLD POSITIONS — each player's live pose — not grid coordinates. A
  // cell-centre anchor covered its own cell but reached only ~3072 units into a neighbour
  // against the 7168 processing range, leaving a ring of loaded-but-frozen cells around
  // every anchor. Positions make coverage follow players exactly, like single-player.
  //
  // The supervisor keeps its multi-key machinery: it costs nothing and is the spill valve if
  // the scale ramp ever shows frame time going superlinear in anchored cells.
  // REGIONS (OT3-77/202). Each region has its own peer, keyed by region id; the default region
  // is 'world', so a deployment with no [[simPeer.regions]] is the one-peer world it always was.
  // OT3-501 (peer cluster Stage 2): [simPeer.cluster] enabled replaces the hand-cut regions with
  // N slots (c0 ..) that own cell clusters by load, with handover and failover (peers/cluster.ts).
  // Off by default; config.ts refuses it together with [[simPeer.regions]].
  const clusterCfg = config.simPeer.cluster?.enabled === true ? config.simPeer.cluster : undefined;
  const cluster = clusterCfg ? new ClusterMap(clusterCfg) : undefined;
  // An interior belongs to its door's cluster, by the content's door table when there is one.
  if (cluster) cluster.doorSource = (interior) => contentTable.doorLinks?.exteriorOf(interior);
  const regionMap: CellOwnership = cluster ?? new RegionMap(config.simPeer.regions ?? []);
  if (cluster) clusterStatusImpl = () => cluster.status();
  ctx.regionOfCell = (cellKey) => regionMap.regionOf(cellKey);
  const SPARE_KEY = 'spare';
  // [simPeer].warmSpare: one extra peer, started and hello'd but holding nothing, promoted into
  // the first region that needs a peer (skips the ~11 s cold start). Only meaningful with 2+ regions.
  // OT3-501: in cluster mode, [simPeer.cluster] spares of them (spare, spare2, ...).
  const wantSpare = (): boolean => (cluster ? clusterCfg!.spares > 0 : regionMap.size > 1 && config.simPeer.warmSpare !== false);
  const spareKeys = (): string[] => (!wantSpare() ? [] : cluster ? Array.from({ length: clusterCfg!.spares }, (_, i) => spareKey(i)) : [SPARE_KEY]);
  // OT3-301: per-region outage judgement (only with 2+ regions; filled in where simHealth is
  // built, below). regionNeeded = regions that owned a held cell on the last pass.
  const regionHealth = new Map<string, SimHealth>();
  const regionNeeded = new Set<string>();
  const regionInOutage = (region: string): boolean => regionHealth.get(region)?.inOutage === true;
  // Is a system peer in the world serving this region? No side effects (peerOfRegion has some).
  // OT3-509: the sim peers come from the interest index (hot: once per accepted move).
  // Does this system peer serve the region: keyed to it, or (the default region only) keyed to no
  // region at all and not a spare (the harness's or an operator's own peer).
  const peerServes = (p: Player, region: string): boolean => {
    if (p.system !== true) return false;
    const k = simPeers.keyOfAccount(p.name);
    return k === region || (region === regionMap.defaultId && !regionMap.ids.includes(k ?? '') && !isSpareKey(k));
  };
  const regionHasPeer = (region: string): boolean => roster.systemsInWorld().some((p) => peerServes(p, region));
  // OT3-501: with several peers a cell's authority goes to its owner's peer only (worldstate.ts
  // authorityEnter), whoever's avatar happens to stand in it.
  if (regionMap.size > 1) world.peerMayHold = (peer, cellKey) => peerServes(peer, regionMap.regionOf(cellKey));
  const lastPeerOfRegion = new Map<string, number>();
  const peerOfRegion = (region: string): Player | undefined => {
    const sys = roster.systemsInWorld();
    const isRegionKey = (k: string | undefined): boolean => k !== undefined && regionMap.ids.includes(k);
    const chosen = sys.find((pp) => simPeers.keyOfAccount(pp.name) === region)
      // The default region also accepts a peer this supervisor did not spawn (the harness
      // pre-starts its own; an operator may too): any system peer not keyed to a region.
      ?? (region === regionMap.defaultId
        ? sys.filter((pp) => { const k = simPeers.keyOfAccount(pp.name); return !isRegionKey(k) && !isSpareKey(k); })
            .sort((a, b) => a.id - b.id)[0]
        : undefined);
    // A FLIP ORPHANS THE LOSER'S CELLS. When the supervisor's own peer joins beside one an
    // operator or the harness started, the answer changes instantly -- input, poses and bar
    // reports move to the new peer while every cell is still HELD by the old one, whose
    // batches are now rejected. Nothing released those cells until it disconnected, so the
    // world was unsimulated in exactly the cells that had a holder. Release on the change.
    const lastId = lastPeerOfRegion.get(region);
    if (chosen && lastId !== undefined && chosen.id !== lastId) {
      log('warn', 'simpeer.world_peer_changed', { region, from: lastId, to: chosen.id,
        note: 'releasing the previous peer cells so the new one can take them' });
      world.authorityReleaseEverything(lastId, undefined, false);
      // ...and hand the newcomer the characters it is now responsible for. Releasing the
      // loser's cells only frees them; without this the new peer takes them holding an
      // avatar for nobody, and every player in them freezes (see pushAvatarsToPeer).
      pushAvatarsToPeer(stateCtx, chosen);
      downed?.syncTo(chosen); // OT3-294: and who of them is lying downed
    }
    if (chosen) lastPeerOfRegion.set(region, chosen.id);
    return chosen;
  };
  worldPeerImpl = (): Player | undefined => peerOfRegion(regionMap.defaultId);
  peerForImpl = (cellKey) => peerOfRegion(cellKey === undefined ? regionMap.defaultId : regionMap.regionOf(cellKey));
  // OT3-204: every region peer loading the 3x3 around a cell, owner first, each once. With one
  // region this is [peerFor(cellKey)], exactly the old single forward.
  ctx.peersNear = (cellKey) => {
    const out: Player[] = [];
    for (const r of cellKey === undefined ? [regionMap.defaultId] : regionMap.regionsNear(cellKey)) {
      const p = peerOfRegion(r);
      if (p && !out.includes(p)) out.push(p);
    }
    return out;
  };
  // OT3-70: per-region capacity series. Peer load is measured on batch arrival (peers/peerload.ts);
  // held cells and sessions come straight from the state the pass already keeps.
  const peerLoad = new PeerLoad();
  const regionOfPeer = (peer: Player): string => {
    const k = simPeers.keyOfAccount(peer.name);
    return k !== undefined && regionMap.ids.includes(k) ? k : regionMap.defaultId;
  };
  ctx.notePeerBatch = (peer, n) => peerLoad.noteBatch(regionOfPeer(peer), Date.now(), n);
  allPeersImpl = () => regionMap.ids.map(peerOfRegion).filter((x): x is Player => x !== undefined);
  isPeerImpl = (p) => p.system === true && allPeersImpl().includes(p);
  // Anchors held past occupancy (idle-decay): cellKey -> last known position + expiry.
  // Walking a cell border must not flap the peer's grid; dropping an anchor is cheap.
  // `seen`: the last pass a settled player stood in it (OT3-288: idle after anchorRingIdleSec).
  const heldAnchors = new Map<string, { x: number; y: number; z: number; until: number; seen: number }>();
  // OT3-500 BORDER DAMAGE: every region peer whose ring reaches a player drives an avatar of them
  // (peersNear); only the owner of the player's cell is canonical. Each peer is told the players
  // whose avatar it drives WITHOUT being canonical (AvatarCanonical {off}); avatar.lua then cancels
  // a blow landing on such a body and sends it to the server (AvatarBorderHit, combat.ts), which
  // hands it to the canonical peer. Sent on change only; a peer process is new by its player id.
  const borderSent = new Map<number, string>(); // peer player id -> the sorted id list it was sent
  const pushAvatarCanonical = (players: readonly Player[]): void => {
    const off = new Map<Player, number[]>();
    for (const peer of allPeersImpl()) off.set(peer, []);
    for (const p of players) {
      if (p.cellKey === undefined || p.system === true) continue;
      const canonical = peerForImpl(p.cellKey);
      for (const peer of ctx.peersNear?.(p.cellKey) ?? []) if (peer !== canonical) off.get(peer)?.push(p.id);
    }
    for (const id of [...borderSent.keys()]) if (![...off.keys()].some((peer) => peer.id === id)) borderSent.delete(id);
    for (const [peer, ids] of off) {
      ids.sort((a, b) => a - b);
      const line = ids.join(',');
      const prev = borderSent.get(peer.id);
      if (prev === line || (prev === undefined && line === '')) continue;
      borderSent.set(peer.id, line);
      peer.peer.sendEvent('AvatarCanonical', { off: ids });
    }
  };
  // OT3-501 THE BODY THAT COUNTS MOVES WITH THE PLAYER. Every peer keeps a body of every player
  // (each hears every PlayerCellChange), but only the peer that holds the player's cell owns its
  // bars and is sent the mid-session character (playerstate.ts sendAvatarRefresh: the peers near).
  // So when the canonical peer changes under a player (they step across a region or cluster
  // border, their cluster is handed over or fails over) the new one's body stood at its join-time
  // seed: its bars became the player's (20 health turned into full, or the reverse), with the
  // inventory, skills and phase tag of an hour ago. Each pass compares, per player, who drives a
  // body and who is canonical against the pass before:
  //  * a peer that newly drives one (the player came within a cell of its ground) gets the
  //    character as it stands (a join seed: a body with no bars yet takes them);
  //  * the peer that newly became canonical gets it marked `handover`: avatars.lua seeds bars
  //    and attribute / skill damage again from the previous peer's last report (the doc's `c`);
  //  * both get the avatar's phase tag (a retag since the player's last cell change went to the
  //    then-owner only).
  // Equipment and downs already reach every peer; a revive stands the body up on all (above).
  // The player's own spell effects reach every peer as they begin and end, too; what the WORLD put on them
  // goes along here (finding 865).
  const avatarSeen = new Map<number, { canonical: number | undefined; near: Set<number> }>();
  const syncAvatarPeers = (players: readonly Player[]): void => {
    const here = new Set<number>();
    for (const p of players) {
      if (p.cellKey === undefined || p.system === true) continue;
      here.add(p.id);
      const near = ctx.peersNear?.(p.cellKey) ?? [];
      const canonical = peerForImpl(p.cellKey);
      const prev = avatarSeen.get(p.id);
      // First sight: the join seeded every peer with this character (syncStateOnJoin).
      if (prev !== undefined) {
        for (const peer of near) {
          const handover = peer === canonical && prev.canonical !== undefined && prev.canonical !== peer.id;
          if (!handover && prev.near.has(peer.id)) continue;
          const doc = playerStore.getCached(p.charId);
          if (doc) {
            peer.peer.sendEvent('AvatarState', { ...(avatarStateBody(p.id, doc, p.bounty, { bars: true }, p) as Record<string, JsLike>),
              ...(handover ? { handover: true } : {}) });
          }
          peer.peer.sendEvent(...avatarPhaseEvent(p.id, world.avatarPhaseKey(p, p.cellKey), world.besideField(p, p.cellKey)));
          sendEffectsToPeer(p, peer); // what the world put on them (finding 865)
          if (handover) {
            metrics.avatarHandovers.inc({});
            log('info', 'region.avatar_handover', { id: p.id, name: p.name, cellKey: p.cellKey, to: peer.name, doc: doc !== undefined });
          }
        }
      }
      // No canonical peer right now (its slot is down): remember the last one, so whoever takes
      // the cell next is a handover.
      avatarSeen.set(p.id, { canonical: canonical?.id ?? prev?.canonical, near: new Set(near.map((x) => x.id)) });
    }
    for (const id of [...avatarSeen.keys()]) if (!here.has(id)) avatarSeen.delete(id);
  };
  // The exterior cells AROUND each player, held for their NPCs (cellKey -> expiry). Both
  // engines load and run the 3x3 around a player; holding only the middle cell left each
  // engine running its own AI for the eight around it, so NPCs across a cell border stood in
  // different places on the peer and on the player's screen, and the player's avatar walked
  // into NPCs they could not see (dev box, 2026-09-23). Held, the peer streams them and every
  // client puppets them (actors.lua attaches on the first ActorMoveBatch for an actor).
  const heldRing = new Map<string, number>();
  world.peerHolds = (cellKey) => heldAnchors.has(cellKey) || heldRing.has(cellKey);
  // OT3-288: ring cells released because their anchor went idle (the peer unloaded them). Their
  // record must be sent again when they are claimed again: what the peer was sent while they
  // were unloaded resolved no refs. Entries go once that resend is out.
  const releasedRing = new Set<string>();
  // OT3-263: per-character world facts -> phase keys -> the peer's active overlays. Unset
  // facts everywhere = both hooks answer undefined and every body is today's.
  // OT3-275: the PEER key (overlay projection only) is what tags the peer and the actor stream,
  // under a per-cell / per-region budget (phase/budget.ts); the viewer key (all facts) keeps
  // grouping browser frames. [phases] soakVariantsPerCell (test only) adds synthetic facts.
  const soakFacts = config.phases.soakVariantsPerCell > 0
    ? soakFactsSource(config.phases.soakVariantsPerCell, (charId) => roster.inWorld().find((p) => p.charId === charId && p.system !== true)?.cellKey,
      () => contentTable.phaseRefRows()) // OT3-265: re-keyed into the world's list, never the raw file
    : undefined;
  if (soakFacts) log('warn', 'phase.soak_facts_on', { variantsPerCell: config.phases.soakVariantsPerCell, why: 'TEST ONLY: every character gets a synthetic fact in its cell' });
  const factsOf = (charId: string) => {
    const real = playerStore.getCached(charId)?.facts;
    return soakFacts ? soakFacts(charId, real) : real;
  };
  const phaseBudget = new PhaseBudget({
    perCell: config.phases.maxActivePerCell,
    perRegion: config.phases.maxActivePerRegion,
    reservePerCell: config.phases.reservePerCell,
    reservePerRegion: config.phases.reservePerRegion,
    alertPerCell: config.phases.alertActivePerCell,
    releaseGraceMs: config.phases.releaseGraceSec * 1000,
  }, { regionOf: (cellKey) => regionMap.regionOf(cellKey) });
  world.ghosts.cap = config.phases.maxGhostTargetsPerViewer; // OT3-274
  world.phaseWaits = (cellKey, whose) => { // OT3-400, finding 1763
    if (!phaseBudget.waitsIn(cellKey)) return false; // nearly always: asked for every receiver of an actor's event
    const charId = whose(), key = charId === undefined ? undefined : phases.wantedKeyOf(charId, cellKey);
    return key !== undefined && phaseBudget.isCapped(cellKey, key);
  };
  // OT3-273: whose world each player sees and acts in (a stronghold host, the party anchor,
  // else themselves). Following is state, moved only by refreshParty below.
  /** Finding 1802 ([rules] partyTarget = "needed"): stands `rec` in this character's own world, in the cell it is placed in? `maybe`: or
   *  may come out as soon as they see their own (its own script shows it, on the page of somebody who sees it: ProfaneScript's liches). */
  const standsFor = (charId: string, cellKey: string, refKey: string, rec: string, maybe = false): boolean => {
    const f = factsOf(charId)?.[cellKey]?.[refKey];
    return (f?.t === 'forked' || stands(cellKey, f)) && (maybe || layer(f, 'enabled') !== undefined || contentTable.effectTables?.baseSelfDisabled.has(rec) !== true);
  };
  const cameTo = (charId: string, cellKey: string, refKey: string): boolean => movedIndex.into(charId, cellKey)?.some((r) => r.refKey === refKey) === true;
  const cellsAround = (cellKey: string): string[] => {
    const e = parseExterior(cellKey);
    if (!e) return [cellKey];
    return [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => `${e.x + dx},${e.y + dy}`));
  };
  const lendsRooms = config.rules.partyTarget === 'needed' || config.rules.partyTarget === 'story';
  const movesRooms = lendsRooms || config.rules.partyAway === 'together'; // finding 684: a room may be another friend's from one moment to the next
  // A switch that is on and has nothing to go by does nothing, or half: said once for each, at the start.
  const rl = config.rules, kills = { 'victim-refs.json': contentTable.victimCount, 'story-kills.json': contentTable.storyKillCount };
  const words = { 'story-talk.json': contentTable.storyTalkCount, 'story-parts.json': contentTable.storyPartCount };
  for (const [on, name, tables] of [
    [lendsRooms, `partyTarget = "${rl.partyTarget}"`, rl.partyTarget === 'story' ? { ...kills, ...words } : kills],
    [rl.partyAway === 'together', 'partyAway = "together"', { ...kills, ...words }],
    [rl.partyKill === 'needed', 'partyKill = "needed"', { 'story-talk.json': contentTable.storyTalkCount }],
    [rl.partyFailure === 'killer', 'partyFailure = "killer"', { 'the `harm` marks of story-kills.json': contentTable.harmCount }],
  ] as const) {
    const missing = Object.entries(tables).filter(([, n]) => n === 0).map(([file]) => file);
    if (on && missing.length > 0) log('warn', 'rules.switch_without_table', { switch: `[rules] ${name}`, missing, impact: 'the rule cannot tell whom a friend\'s quest needs, and does nothing or half', fix: 'regenerate the tables (tools/build-tables.sh)' });
  }
  /** Whom does `who` need where they stand, who is there in their own world and not in that of `than`? 2: a quest of theirs is under way and wants
   *  them dead (finding 1802) or, with partyTarget = "story" (finding 2270), has them speak next, or (finding 2552) something for them to do. 1: they could begin a quest with them, in the very
   *  room they stand in (a town has many of those). 0: nobody. */
  const needsHere = (who: Player, than: Player, words = config.rules.partyTarget === 'story'): number => {
    if (who.cellKey === undefined) return 0;
    const journal = words ? lowerJournal(playerStore.getCached(who.charId)?.journal) : undefined;
    // Whom a quest has shown to somebody: whoever has no such fact may well not see them (J'Saddha's own script, by the journal), and does not where
    // the shared world has them switched off (Tarvyn Faren).
    const shown = (p: Player, ck: string, r: string): boolean => layer(factsOf(p.charId)?.[ck]?.[r], 'enabled') !== undefined;
    const mine = (ck: string, r: string, rec: string, maybe = false): boolean => standsFor(who.charId, ck, r, rec, maybe) && (journal === undefined || maybe || shown(who, ck, r) || !world.hiddenInBase(ck, r));
    const theirs = (ck: string, r: string, rec: string): boolean => standsFor(than.charId, ck, r, rec) && (journal === undefined || shown(than, ck, r) || (!shown(who, ck, r) && !world.hiddenInBase(ck, r)));
    const word = (rec: string, begins: boolean): number => (journal === undefined ? 0 : contentTable.talkAhead(rec, journal) || contentTable.partAhead(rec, journal) ? 2 : begins && contentTable.talkAhead(rec, journal, true) ? 1 : 0);
    const quarry = (rec: string): boolean => world.stillToKill?.(who.charId, rec) === true && (journal === undefined || !contentTable.nobodysQuarry(rec, journal));
    let most = 0;
    for (const ck of cellsAround(who.cellKey)) {
      for (const [r, rec] of contentTable.victimsIn(ck) ?? []) {
        if (mine(ck, r, rec, true) && !theirs(ck, r, rec) && quarry(rec)) return 2;
      }
      if (journal) for (const [r, rec] of contentTable.speakersIn(ck) ?? []) {
        const n = word(rec, ck === who.cellKey);
        if (n > most && mine(ck, r, rec) && !theirs(ck, r, rec)) most = n;
      }
      for (const r of movedIndex.into(who.charId, ck) ?? []) { // brought here by their quest
        const victim = contentTable.victimId(r.refKey), rec = contentTable.phaseRefId(r.from, r.refKey) ?? victim;
        if (rec === undefined || cameTo(than.charId, ck, r.refKey)) continue;
        if (victim !== undefined && quarry(victim)) return 2;
        most = Math.max(most, word(rec, ck === who.cellKey));
      }
      if (most === 2) return 2;
    }
    return most;
  };
  const ownWay = new Map<string, { cell: string; at: number }>(); // finding 2206: by character: who has their own world with the leader indoors, and keeps it there, over a reload too, until they follow again
  const partyPhase = new PartyPhase({
    ...(lendsRooms ? { needsHere } : {}),
    ...(movesRooms ? { searching: (p: Player) => world.awaitsSearch(p, (r) => contentTable.victimId(r) !== undefined), settled: (p: Player) => !busy.inCombat(p.id) && !quests.holdsDialogue(p.id) } : {}),
    ...(config.rules.partyAway === 'together' ? { needsAway: (who: Player, than: Player) => needsHere(who, than, true) } : {}), // finding 684
    talking: (p) => quests.holdsDialogue(p.id), // finding 2098
    beyondDoor: (p, a) => { // finding 2380
      const at = a.cellKey, doors = contentTable.doorLinks;
      // Outdoors only (finding 2206): there stand the houses, the colony and the tombs. In a room it is a notice on the wall, a light, a chair.
      if (!at || !p.cellKey || !parseExterior(p.cellKey) || parseExterior(at) || strongholdAt(p.cellKey)) return false; // inside a stronghold the stronghold view decides
      if (!cellsVisible(p.cellKey, a.lastDoor?.cellKey ?? doors?.exteriorOf(at)) && doors?.verdict(p.cellKey, at) !== 'linked') return false;
      const was = ownWay.get(p.charId), t = Date.now(); // asked every 2 s while the leader is in there
      let own = was !== undefined && t - was.at < 120_000 && cellsVisible(was.cell, p.cellKey); // they have killed him now: his body is theirs to search
      const mine = factsOf(p.charId), theirs = factsOf(a.charId);
      let built = false, gone = false;
      const on = (f: Fact | undefined): boolean | undefined => (layer(f, 'disabled') ? false : layer(f, 'enabled') ? true : undefined);
      for (const cell of new Set([...Object.keys(mine ?? {}), ...Object.keys(theirs ?? {})])) {
        if (!cellsVisible(p.cellKey, cell)) continue;
        const x = mine?.[cell], y = theirs?.[cell];
        for (const ref of new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])) {
          const fight = layer(x?.[ref], 'forked');
          if (fight && forks.fightIs(fight.id)) return 'home';
          if (layer(x?.[ref], 'dead') && !layer(y?.[ref], 'dead')) gone = true;
          // Finding 2206: the other way round, the leader has killed whom a quest of theirs still needs: he would lie dead before them.
          if (layer(y?.[ref], 'dead') && !layer(x?.[ref], 'dead')) {
            const rec = contentTable.victimId(ref) ?? contentTable.phaseRefId(cell, ref);
            if (rec !== undefined && (world.stillToKill?.(p.charId, rec) === true || world.stillToHear?.(p.charId, rec) === true)) own = true;
          }
          built ||= on(x?.[ref]) !== on(y?.[ref]) && contentTable.actorHome(ref) === undefined; // a wall, a door; not a person
        }
      }
      if (own || (built && needsHere(p, a))) { // finding 2206: or their quest has brought or left somebody here for them to kill
        ownWay.delete(p.charId); ownWay.set(p.charId, { cell: p.cellKey, at: t });
        if (ownWay.size > 1024) ownWay.delete(ownWay.keys().next().value!);
        return false;
      }
      return built && !gone;
    },
    players: () => roster.inWorld(),
    partyOf: (acct) => socialStore.partyOf(acct),
    anchorOf: (party) => social.phaseAnchorOf(party),
    online: (acct) => roster.activeForAccount(acct),
    viewAs: (p, cellKey) => world.viewAs?.(p, cellKey),
    eligible: (from, m) => quests.creditEligible(from, m),
    // Finding 630: a script's Resurrect applies to the friends beside its causer who share that death.
    // Finding 635: where a script ROLLED somebody to (CO_9's Carnius Magius) is the roller's own: a
    // friend on the stage rolls too, and is told the place of their own roll.
    applies: (ev, charId, causer) => (ev.kind === 'resurrect' ? factsOf(charId)?.[ev.cellKey]?.[ev.refKey]?.t === 'dead'
      // Finding 1410: Azura shows herself to each of them; shown by a friend's page she never begins.
      : !((ev.kind === 'enable' || ev.kind === 'disable') && contentTable.wakesByItself(ev.refKey))
        && !(ev.kind === 'move' && ev.script !== undefined && contentTable.rolledPlaceScripts.has(ev.script.toLowerCase())) && effectCheck.applies(ev, charId, causer)),
  });
  partyPhaseRef = partyPhase;
  world.partyWorld = (p, cellKey) => partyPhase.partyWorldOf(p, cellKey);
  const worldCharOf = (p: Player, cellKey: string): string => partyPhase.worldOf(p, cellKey) ?? p.charId;
  /** Finding 680: whose world a character's fights and escorts happen in: the party anchor they
   *  follow, else their own. A stronghold guest's stay their own: the host's world is read-only. */
  const actsAs = (charId: string, cellKey: string): string => {
    const p = roster.activeForChar(charId);
    if (!p?.inWorld || world.viewAs?.(p, cellKey)) return charId;
    return partyPhase.partyWorldOf(p, cellKey) ?? charId;
  };
  // OT3-271: each character's moved facts by DESTINATION cell (phase/relocate.ts), dropped per
  // character on any fact change of theirs (changeFact), rebuilt on the next read.
  const movedIndex = new MovedIndex(factsOf);
  const phases = new PhaseIndex({
    facts: factsOf,
    members: () => roster.inWorld(),
    visible: cellsVisible,
    worldOf: (m, cellKey) => partyPhase.worldOf(m as Player, cellKey),
    arrivals: (charId, cellKey) => movedIndex.into(charId, cellKey),
    arrivalCells: (charId) => movedIndex.cells(charId),
    around: cellsNextTo, // finding 2401
  }, phaseBudget);
  world.viewerArrivals = (charId, cellKey) => movedIndex.into(charId, cellKey);
  world.viewerBodies = (charId, cellKey) => movedIndex.bodiesIn(charId, cellKey); // finding 1490
  // The row behind an active key's arrival: any online character whose world in the cell has
  // that key (members of one key agree on what stands there: it is in the key).
  world.arrivalFor = (cellKey, phase, refKey) => {
    for (const p of roster.inWorld()) {
      if (p.system === true) continue;
      const c = worldCharOf(p, cellKey);
      const row = movedIndex.into(c, cellKey)?.find((r) => r.refKey === refKey) ?? hereRow(cellKey, refKey, factsOf(c)?.[cellKey]?.[refKey]);
      if (row && phases.keyOf(c, cellKey) === phase) return row;
    }
    return undefined;
  };
  world.phaseOverlays = (cellKey) => phases.overlays(cellKey);
  world.playerPhaseKey = Object.assign((charId: string, cellKey: string) => phases.keyOf(charId, cellKey),
    { anyIn: (cellKey: string) => phaseBudget.anyIn(cellKey) }); // finding 1022
  // A cell whose admitted phases changed: its avatars are retagged (their key may have gone to
  // or come back from base) and, when the peer holds it, it gets the cell state again.
  // Always through `retags` (finding 2031): a row of switches in one cell is one cell state, not one each.
  /** Finding 2533: those who stand beside `cellKey` have the keys of their world in it too; one of these has just changed. */
  const retagBeside = (cellKey: string, whose?: string): void => {
    if (!world.fightsOverBorders) return;
    for (const p of roster.inWorld()) {
      if (p.system === true || !p.cellKey || p.cellKey === cellKey || !cellsVisible(p.cellKey, cellKey) || (whose !== undefined && worldCharOf(p, cellKey) !== whose)) continue;
      const event = avatarPhaseEvent(p.id, world.avatarPhaseKey(p, p.cellKey), world.besideField(p, p.cellKey));
      for (const peer of new Set([cellKey, p.cellKey].map((c) => peerOfRegion(regionMap.regionOf(c))))) peer?.peer.sendEvent(...event);
    }
  };
  const retagCell = (cellKey: string): void => {
    const peer = peerOfRegion(regionMap.regionOf(cellKey));
    if (!peer) return;
    for (const p of roster.inWorld()) {
      if (p.system !== true && p.cellKey === cellKey) peer.peer.sendEvent(...avatarPhaseEvent(p.id, phases.keyOf(worldCharOf(p, cellKey), cellKey), world.besideField(p, cellKey)));
    }
    retagBeside(cellKey);
    if (world.peerHolds?.(cellKey) === true) void world.sendCellState(peer, cellKey);
  };
  const retags = new RetagBurst({
    now: () => performance.now(),
    after: (ms, fn) => { const t = guardedTimeout('retag', fn, ms); t.unref(); return () => clearTimeout(t); },
    send: retagCell,
  });
  /** A plain switch, or none: the only facts a script writes by the dozen. */
  const plainSwitch = (f: Fact | undefined): boolean => f === undefined || ((f.t === 'disabled' || f.t === 'enabled') && f.under === undefined);
  /** OT3-275: recount demand, apply the budget, push what changed. On fact changes, cell changes
   *  (ctx.onPeerJoined) and the 2 s peer tick; also forgets offline characters' entries. */
  const syncPhases = (mover?: Player): void => {
    // OT3-525: a cell change recounts the mover's own demand only (facts.ts reconcileFor); a
    // party shift it caused already ran the full one (refreshParty).
    const changed = mover !== undefined ? phases.reconcileFor(mover) : phases.reconcile();
    for (const ck of changed) world.rekeyRest(ck); // finding 765: first, any cell state retires a copy at rest nobody's key names
    for (const ck of changed) { forks.rekeyCell(ck); escorts.rekeyCell(ck); } // findings 682, 683: before the peer drops the old key's copies
    for (const ck of changed) retags.flush(ck);
    // Finding 2031: whoever walks in is told today's key at once, so what waits there goes now.
    if (mover?.cellKey && retags.waits(mover.cellKey)) retags.flush(mover.cellKey);
    if (mover !== undefined) return;
    movedIndex.retain(new Set(roster.inWorld().filter((p) => p.system !== true).map((p) => p.charId))); // OT3-271
  };
  // A fact write: re-derive that one (character, cell); when the key moved, the peer holding the
  // cell retags the avatar standing in it (AvatarPhase) and gets the cell state again, so the
  // overlay set it holds matches the members. A cell the peer does not hold needs nothing: its
  // next WorldCellState is built from the index. (Not yet called from gameplay: P3.)
  // OT3-266: the same write also reaches the character's own screen (and a stronghold guest's
  // who sees their world) as live object events: world.pushFactDelta, nobody else.
  world.viewerFacts = (charId, cellKey) => factsOf(charId)?.[cellKey];
  world.diedAt = (charId, home, refKey) => Object.entries(factsOf(charId) ?? {}).find(([cell, f]) => cell !== home && f[refKey]?.t === 'dead')?.[0]; // finding 1723
  // OT3-445: a cell's fact cap grows by its phase-ref count (facts.ts MAX_FACTS_PER_CELL).
  const factCapOf = (cellKey: string): number => MAX_FACTS_PER_CELL + contentTable.phaseRefCountIn(cellKey);
  let noteFell: ((charId: string, cellKey: string, refKey: string) => void) | undefined;
  const changeFact = (charId: string, cellKey: string, refKey: string, write: () => boolean, skipPlayerId?: number, quiet = false): boolean => {
    const was = playerStore.getCached(charId)?.facts?.[cellKey]?.[refKey];
    const tagBefore = phases.keyOf(charId, cellKey);
    const r = phases.change(charId, cellKey, write);
    const now = playerStore.getCached(charId)?.facts?.[cellKey]?.[refKey];
    // OT3-271: a move to (or from) another cell changes what stands in the destination too.
    const dests = r.ok ? touchedDestinations(cellKey, was, now) : [];
    if (dests.length) { movedIndex.invalidate(charId); for (const d of dests) phases.invalidate(charId, d); }
    if (r.ok) { // OT3-1063 finding 742: its script's locals are filed where it stands
      const from = placeOf(cellKey, was), to = placeOf(cellKey, now);
      if (from !== undefined && to !== undefined && from !== to) quests.moveCharMemberVars(charId, from, to, refKey);
    }
    // quiet: an escort's own bookkeeping (escort.ts): the screens already follow the variant.
    if (r.ok && !quiet && canonical(was ?? null) !== canonical(now ?? null)) {
      // Finding 2555: the leader's story takes a scaffold or a wall away; its script looks where the leader is, not where the friend stands.
      if (losesGround(was && { [refKey]: was }, now && { [refKey]: now })) {
        for (const p of roster.inWorld()) {
          if (p.system !== true && p.charId !== charId && cellsVisible(p.cellKey, cellKey) && worldCharOf(p, cellKey) === charId) groundGone(p);
        }
      }
      void world.pushFactDelta(charId, cellKey, refKey, was, now, skipPlayerId);
    }
    // OT3-723: their engine's mirror of a cell their screen does not show (one it shows got the delta above).
    if (r.ok && config.sharing.stageEnables && !isChargenCell(cellKey)) {
      const on = mirrorDelta(viewMirror, cellKey, refKey, was, now);
      if (on !== undefined) {
        for (const p of roster.inWorld()) {
          if (p.system === true || p.charId !== charId || cellsVisible(p.cellKey, cellKey)) continue;
          p.peer.sendEvent('PhaseView', { cells: { [cellKey]: { [refKey]: on } } } as unknown as JsLike);
        }
      }
    }
    if (!r.ok) return false;
    if (now?.t === 'dead' && was?.t !== 'dead') noteFell?.(charId, cellKey, refKey); // finding 2696
    world.lookAgain(refKey); // OT3-2641
    // Finding 2380: a fight begins, and the leader may be indoors: whose world it is fought in is asked now, not after the first kill.
    if (layer(now, 'forked') && !layer(was, 'forked')) {
      guardedImmediate('party_fight', () => { for (const p of roster.inWorld()) if (p.charId === charId && partyPhase.anchorCharOf(p)) refreshParty(p); });
    }
    const changed = phases.reconcile();
    // Findings 342, 682, 765, 766: whom they walk with, fight or have set down goes with the new key, before the
    // peer is told of it. A walk's own bookkeeping (quiet) leaves that walk alone.
    const walk = quiet ? layer(now, 'forked')?.id ?? layer(now, 'moved')?.id ?? layer(was, 'forked')?.id ?? layer(was, 'moved')?.id : undefined;
    for (const ck of new Set([...changed, cellKey, ...dests])) { world.rekeyRest(ck); forks.rekeyCell(ck); escorts.rekeyCell(ck, walk); }
    for (const d of dests) changed.add(d); // its arrival variants follow the fact (withPeerView)
    // Finding 2031: stones and fences wait for each other, never an actor: the next line of the script may give it an
    // order, which must find it switched on. Without the table that tells them apart nothing waits.
    const oneOfARow = plainSwitch(was) && plainSwitch(now) && contentTable.actorHomeCount > 0 && contentTable.actorHome(refKey) === undefined;
    // Nor where a copy walks or fights: it was told the new key above, and a body still in the old one is no longer its enemy.
    for (const ck of changed) if (oneOfARow && !world.variants.hasAny(ck)) retags.gather(ck); else retags.flush(ck);
    // Moved between phases the peer already holds (the set is unchanged): only the avatar's tag.
    // OT3-273: every avatar standing in the cell in that character's world (them, their followers).
    const tag = phases.keyOf(charId, cellKey);
    if (!changed.has(cellKey) && tag !== tagBefore && !retags.waits(cellKey)) { // waiting: the tag goes with the cell
      for (const p of roster.inWorld()) {
        if (p.system === true || p.cellKey !== cellKey || worldCharOf(p, cellKey) !== charId) continue;
        peerOfRegion(regionMap.regionOf(cellKey))?.peer.sendEvent(...avatarPhaseEvent(p.id, tag, world.besideField(p, cellKey)));
      }
      retagBeside(cellKey, charId);
    }
    return true;
  };
  // OT3-273: a player's world changed (partyphase.ts refresh). For every cell they can see whose
  // view differs: the minimal deltas from the old facts to the new (one per-viewer snapshot past
  // SHIFT_DIFF_CAP refs), then their avatar's peer tag and the stream groups follow. Cost: the
  // cells holding facts of either character x their refs, once per shift, never per tick.
  // OT3-1063 finding 1187: THE LEADER LOGGED OUT. Their record is let go before their friends are told, and a shift
  // that no longer knows what the leader's world looked like changed nothing but the friend's own: whoever the
  // leader's story had taken away or brought in stayed so on the friend's screen. The facts are kept for that shift.
  const leftFacts = new Map<string, { facts: NonNullable<ReturnType<typeof factsOf>>; at: number }>();
  const keepLeftFacts = (charId: string): void => {
    for (const [c, l] of leftFacts) if (Date.now() - l.at > 60_000) leftFacts.delete(c);
    const facts = factsOf(charId);
    if (facts && roster.inWorld().some((p) => partyPhase.anchorCharOf(p) === charId)) leftFacts.set(charId, { facts, at: Date.now() });
  };
  /** Finding 2381: something other than a person stands in the world they leave and not in the one they come to. */
  const losesGround = (was: CellFacts | undefined, now: CellFacts | undefined): boolean =>
    [...new Set([...Object.keys(was ?? {}), ...Object.keys(now ?? {})])].some((ref) => contentTable.actorHome(ref) === undefined
      && ((!!layer(now?.[ref], 'disabled') && !layer(was?.[ref], 'disabled')) || (!!layer(was?.[ref], 'enabled') && !layer(now?.[ref], 'enabled'))));
  /** The simulator of the player's cell hears whose world their body is in. Finding 2533: with keys of the cells beside, so does every other
   *  that has the body: a party that ends or a house they are a guest in would leave the leader's keys on it next door. */
  const tellAvatarPhase = (p: Player, cellKey: string): void => {
    const event = avatarPhaseEvent(p.id, world.avatarPhaseKey(p, cellKey), world.besideField(p, cellKey));
    for (const peer of world.fightsOverBorders ? ctx.peersNear?.(cellKey) ?? [] : [peerOfRegion(regionMap.regionOf(cellKey))]) peer?.peer.sendEvent(...event);
  };
  const deliverShift = (s: Shift): void => {
    const p = s.player;
    const from = s.from ?? p.charId, to = s.to ?? p.charId;
    const hint = social.phaseHint(p.accountKey);
    p.peer.sendEvent('PhaseShift', { reason: s.reason, viewing: s.to ? 'party' : 'own', ...(hint ?? {}) } as unknown as JsLike);
    const was = factsOf(from) ?? leftFacts.get(from)?.facts;
    const cells = new Set([...Object.keys(was ?? {}), ...Object.keys(factsOf(to) ?? {})]);
    for (const cellKey of cells) {
      if (world.viewAs?.(p, cellKey) || strongholdAt(cellKey)) continue; // a stronghold view wins; indoors houseShifts tells it
      if (!cellsVisible(p.cellKey, cellKey)) { // finding 773: whom a quest brought from there to where they stand
        const here = (facts: CellFacts | undefined, refs: string[]) => (facts && refs.length ? Object.fromEntries(refs.flatMap((r) => (facts[r] ? [[r, facts[r]]] : []))) : undefined);
        const a = was?.[cellKey], b = factsOf(to)?.[cellKey];
        const refs = [...new Set([a, b].flatMap((x) => Object.keys(x ?? {}).filter((r) => { const f = x![r]; return crossCell(cellKey, f) && cellsVisible(p.cellKey, f.cell); })))];
        if (refs.length) void world.pushViewShift(p, cellKey, here(a, refs), here(b, refs), SHIFT_DIFF_CAP);
        continue;
      }
      const left = world.withOwnWay(p, from, cellKey, was?.[cellKey]), now = world.withOwnWay(p, to, cellKey, factsOf(to)?.[cellKey]); // finding 2283
      if (losesGround(left, now)) groundGone(p); // finding 2381
      void world.pushViewShift(p, cellKey, left, now, SHIFT_DIFF_CAP);
      roster.interest.rephase(cellKey);
    }
    if (p.cellKey) tellAvatarPhase(p, p.cellKey);
    m7.weather.sendOverridesTo(p); // OT3-278: the sky overrides of the world they now see
    log('info', 'phase.party_shift', { id: p.id, name: p.name, reason: s.reason, viewing: s.to ? 'party' : 'own', anchorName: hint?.anchorName ?? null });
  };
  // Finding 1566: A GUEST IN A STRONGHOLD AS THE PARTY ENDS OR BEGINS. Whose house they see (viewAs) is asked anew for
  // every act, but follows nobody: with the guest leading, or the owner coming in from elsewhere, no shift was made and
  // the room on the screen stayed the owner's, or their own. The chests and what was taken change with it: the whole cell.
  const houseSeen = new Map<number, { cellKey: string; as: string }>();
  const houseShifts = (compare: boolean): void => {
    const inside = new Set<number>();
    let changed = false;
    for (const p of roster.inWorld()) {
      if (p.system === true || p.bot || !p.cellKey || !strongholdAt(p.cellKey)) continue;
      const cellKey = p.cellKey, as = `${partyPhase.worldOf(p, cellKey)} ${world.viewAs?.(p, cellKey)?.charId ?? p.charId}`;
      inside.add(p.id);
      const was = houseSeen.get(p.id);
      if (was?.cellKey === cellKey && (!compare || was.as === as)) continue;
      houseSeen.set(p.id, { cellKey, as });
      if (was?.cellKey !== cellKey) continue; // they have just come in: their cell state is this view's
      changed = true;
      void world.sendView(p, cellKey);
      roster.interest.rephase(cellKey);
      tellAvatarPhase(p, cellKey);
      quests.worldChanged(p);
      log('info', 'phase.house_shift', { id: p.id, cellKey, guest: world.viewAs?.(p, cellKey)?.readOnly === true });
    }
    for (const id of houseSeen.keys()) if (!inside.has(id)) houseSeen.delete(id);
    if (changed) syncPhases();
  };
  refreshParty = (mover?: Player): void => {
    houseShifts(false);
    moveParty(mover);
    houseShifts(true);
    world.homeWorlds(); // finding 2363
  };
  const moveParty = (mover?: Player): void => {
    recentKills.lend(); // finding 2201
    // OT3-525: a cell change re-derives the mover and its party only (partyphase.ts refreshFor).
    const shifts = mover ? partyPhase.refreshFor(mover) : partyPhase.refresh();
    if (shifts.length === 0) return;
    forks.gather(); // finding 682: the running fights go with them into the world they see now
    escorts.gather(); // finding 683: and the quest NPCs they walk
    syncPhases(); // followers demand the anchor's key now, not their own (budget)
    for (const s of shifts) { if (s.to !== undefined) ownWay.delete(s.player.charId); deliverShift(s); quests.worldChanged(s.player); } // findings 775, 2206
    world.reconcileOwnTags(); // finding 744: the pets of whoever they walk with now
  };
  const phaseFacts: PhaseFacts = {
    set: (charId: string, cellKey: string, refKey: string, fact: Fact) =>
      changeFact(charId, cellKey, refKey, () => setFact(playerStore, charId, cellKey, refKey, fact, factCapOf(cellKey))),
    clear: (charId: string, cellKey: string, refKey: string) =>
      changeFact(charId, cellKey, refKey, () => clearFact(playerStore, charId, cellKey, refKey)),
  };
  // OT3-1063 finding 414: the escorts that wait for a character (escort.ts THE WAIT).
  const setEscortWait = (charId: string, refKey: string, w: EscortWait | undefined): void => {
    playerStore.update(charId, (doc) => {
      if (w) { (doc.escortWaits ??= {})[refKey] = w; return; }
      if (!doc.escortWaits) return;
      delete doc.escortWaits[refKey];
      if (Object.keys(doc.escortWaits).length === 0) delete doc.escortWaits;
    }, 'soon');
  };
  // OT3-277: staff view / reset of a character's facts, through phaseFacts only (factadmin.ts).
  factAdmin = new FactAdmin({
    facts: (charId) => playerStore.getCached(charId)?.facts,
    load: async (charId) => (await playerStore.get(charId)) !== undefined,
    persist: async (charId) => {
      if (roster.activeForChar(charId)) return;
      await playerStore.flushKey(charId);
      await playerStore.releaseCached(charId);
    },
    clear: (charId, cellKey, refKey) => phaseFacts.clear(charId, cellKey, refKey),
    set: (charId, cellKey, refKey, fact) => phaseFacts.set(charId, cellKey, refKey, fact),
    waits: (charId) => playerStore.getCached(charId)?.escortWaits, // OT3-1063 finding 415
    dropWait: (charId, refKey) => setEscortWait(charId, refKey, undefined),
    online: (charId) => { const p = roster.activeForChar(charId); return p?.inWorld && p.system !== true ? p : undefined; },
    worldOf: (charId, cellKey) => { const p = roster.activeForChar(charId); return p ? partyPhase.worldOf(p, cellKey) : undefined; },
    charName: (charId) => roster.activeForChar(charId)?.name ?? accounts.characterOwner(charId)?.name,
    journal: (charId) => playerStore.getCached(charId)?.journal,
    refId: (cellKey, refKey) => contentTable.phaseRefId(cellKey, refKey),
    refStages: (cellKey, refKey) => contentTable.phaseRefStagesOf(cellKey, refKey),
    effectTables: () => contentTable.effectTables,
    questName: (q) => contentTable.questName(q),
    cellName: (c) => contentTable.cellName(c),
    limits: { perCell: MAX_FACTS_PER_CELL, cells: MAX_FACT_CELLS },
  });
  // OT3-184 restore replaces the whole doc (facts included) behind phaseFacts' back: drop the
  // derived phase entries and recount, so the index, budget and peer follow the restored facts.
  afterRestore = (charKey) => { phases.forget(charKey); movedIndex.invalidate(charKey); syncPhases(); };
  // OT3-265: a content-list change remaps every character's fact keys (PlayerStore) before the
  // cell docs; the derived phase state of the ones online is then stale, exactly as after a restore.
  world.onCharacterContentList = (names, previous) => {
    const { chars } = playerStore.adoptContentList(names, previous);
    for (const c of chars) { phases.forget(c); movedIndex.invalidate(c); }
    if (chars.length) syncPhases();
  };
  // OT3-295: `/quest set ... effects` writes through phaseFacts too (quest-effects.ts).
  questEffects = new QuestEffects({
    effectTables: () => contentTable.effectTables,
    refsById: (id) => contentTable.phaseRefsOf(id),
    facts: (charId) => playerStore.getCached(charId)?.facts,
    load: async (charId) => (await playerStore.get(charId)) !== undefined,
    persist: async (charId) => {
      if (roster.activeForChar(charId)) return;
      await playerStore.flushKey(charId);
      await playerStore.releaseCached(charId);
    },
    online: (charId) => { const p = roster.activeForChar(charId); return p?.inWorld === true && p.system !== true; },
    set: (charId, cellKey, refKey, fact) => phaseFacts.set(charId, cellKey, refKey, fact),
    clear: (charId, cellKey, refKey) => phaseFacts.clear(charId, cellKey, refKey),
  });
  // OT3-272: the world's own fact writes (a recovered quest gift, a hand unlock of a quest lock).
  world.writeFact = (charId, cellKey, refKey, fact) => (fact ? phaseFacts.set(charId, cellKey, refKey, fact) : phaseFacts.clear(charId, cellKey, refKey));
  // OT3-265: gameplay's writer. Object events and ScriptEffects on a ref phase-refs.json lists
  // become the causer's facts (phase/capture.ts); with no table nothing is phase-relevant and
  // every event is shared exactly as before.
  const peerFixedAt = new Map<string, number>();
  // OT3-287 (S7): a client's claimed effect against the stage tables ([sharing] questEffectCheck).
  const effectCheck = new EffectCheck({
    mode: config.sharing.questEffectCheck,
    allow: config.sharing.questEffectAllow,
    tables: () => contentTable.effectTables,
    refId: (cellKey, refKey) => contentTable.phaseRefId(cellKey, refKey),
    journal: (charId) => playerStore.getCached(charId)?.journal,
    runs: (charId, script) => (playerStore.getCached(charId)?.scripts ?? []).includes(script), // finding 2460
    held: (charId, q, i) => quests.heldFor({ charId }, q, i) !== undefined, // OT3-3430
  });
  // OT3-278: the world-class script ids, for the unattributed-peer rule below.
  let worldScriptIds: { from: unknown; set: Set<string> } | undefined;
  const isWorldScript = (id: string | undefined): boolean => {
    const t = contentTable.scriptClasses;
    if (!t || !id) return false;
    if (worldScriptIds?.from !== t) worldScriptIds = { from: t, set: new Set(t.world) };
    return worldScriptIds.set.has(id.toLowerCase());
  };
  // Finding 2205, from its reading: their page can say "hidden" once more just after 70 (it drew her as they came in, below 70).
  const stillThere = (ev: { cellKey: string; refKey: string; script?: string }, charId: string): boolean => {
    if (ev.script?.toLowerCase() !== 'sotha_alma') return false;
    const doc = playerStore.getCached(charId);
    return gatedEnableRefs(contentTable.effectTables, (id) => contentTable.phaseRefsOf(id), () => true, 'tr_sothasil', lowerJournal(doc?.journal))
      .some((r) => r.staleOff === true && r.cellKey === ev.cellKey && r.refKey === ev.refKey);
  };
  const phaseCapture = new PhaseCapture({
    peerUnattributed: (ev) => (config.sharing.peerUnattributedPhase === 'drop' && !isWorldScript(ev.script) ? 'drop' : 'hold'),
    check: (ev, charId) => effectCheck.check(ev, charId),
    opened: (ev, charId) => ev.script !== undefined && (stillThere(ev, charId) || contentTable.openedWay(ev.cellKey, playerStore.getCached(charId)?.facts?.[ev.cellKey], ev.script).has(ev.refKey)), // finding 886
    // Enforce: the client already shows what it claimed; the fact-delta path takes it from that
    // claim back to the view it really has (base + its facts).
    refused: (ev, charId, claimed) => void world.pushFactDelta(charId, ev.cellKey, ev.refKey, claimed,
      playerStore.getCached(charId)?.facts?.[ev.cellKey]?.[ev.refKey]),
    copyAt: (ev, id) => forks.seenAt(id, ev.refKey), // finding 1491
    isPhaseRef: (cellKey, refKey) => contentTable.isPhaseRef(cellKey, refKey),
    tabled: () => contentTable.phaseRefCount > 0, // finding 651
    facts: (charId, cellKey) => playerStore.getCached(charId)?.facts?.[cellKey],
    // OT3-273: charIds = the causer, then the party members the effect applies to
    // (partyPhase.sharers). The result is the causer's write; a sharer's no-op is not a failure.
    writeFacts: (charIds, cellKey, refKey, fact, skipPlayerId) => charIds.map((c) => changeFact(c, cellKey, refKey,
      fact ? () => setFact(playerStore, c, cellKey, refKey, fact, factCapOf(cellKey)) : () => clearFact(playerStore, c, cellKey, refKey), skipPlayerId))[0] ?? false,
    // The reporter already shows the effect. Seeing a world it was not written to (following an anchor it
    // does not apply to), it goes back to that world's state of the ref, and holds it there (finding 812:
    // the script that did it runs again on the next frame). A `held` report changed nothing on that screen.
    settle: (ev, charIds, fact) => {
      const reporter = roster.get(ev.fromId);
      if (!reporter || reporter.system === true) return;
      const { cellKey, refKey } = ev;
      // Finding 2283: with this the way is open for them, beside a leader who has not opened it: all of it is theirs to see, and what
      // was sent back a moment ago comes again.
      const own = factsOf(reporter.charId)?.[cellKey], way = contentTable.wholeWay(cellKey, own), whose = worldCharOf(reporter, cellKey);
      if (whose !== reporter.charId && way.has(refKey)) {
        const seen = factsOf(whose)?.[cellKey], of = (f: CellFacts | undefined): CellFacts => Object.fromEntries([...way].flatMap((r) => (f?.[r] ? [[r, f[r]!]] : [])));
        const { [refKey]: _said, ...was } = of(seen);
        void world.pushViewShift(reporter, cellKey, fact ? { ...was, [refKey]: fact } : was, of(own), SHIFT_DIFF_CAP);
        if (ev.held) void world.settleHeld(reporter, cellKey, refKey, ev.kind === 'enable');
        return;
      }
      if (ev.held) { void world.settleHeld(reporter, cellKey, refKey, ev.kind === 'enable'); return; }
      const sees = worldCharOf(reporter, cellKey);
      if (charIds.includes(sees)) return;
      const theirs = factsOf(sees)?.[cellKey]?.[refKey];
      void world.pushViewShift(reporter, cellKey, fact ? { [refKey]: fact } : {}, theirs ? { [refKey]: theirs } : {}, SHIFT_DIFF_CAP);
    },
    sharers: (charId, ev) => partyPhase.sharers(charId, ev),
    clearBody: (chars, cellKey, refKey) => world.clearBody(chars, cellKey, refKey), // finding 1140
    placedApart: (charId, cellKey, refKey) => { // finding 763
      const p = roster.activeForChar(charId);
      return p !== undefined && world.placedApart(p, cellKey, refKey);
    },
    fightId: (id) => forks.owns(id),
    // The peer applied an enable/disable to its ONE copy of the ref that the world did not take.
    // A ref an active overlay names is re-tagged by the cell state changeFact re-sends (it lists
    // the ref enabled with its phase keys); any other goes back to the shared doc's row, or to the
    // opposite of what the peer did (the world had not changed). Once per ref per 30 s, so a
    // per-frame script on the peer cannot ping-pong against the correction.
    correctPeer: (peerId, cellKey, refKey, on, baseOn) => {
      const peer = roster.get(peerId);
      const ref = parseRefKey(refKey);
      if (!peer || peer.system !== true || !ref) return;
      if (Object.values(phases.overlays(cellKey) ?? {}).some((o) => o.enabled?.includes(refKey) || o.disabled?.includes(refKey))) return;
      const k = `${cellKey}|${refKey}`;
      const nowMs = Date.now();
      if ((peerFixedAt.get(k) ?? -Infinity) > nowMs - 30_000) return;
      peerFixedAt.set(k, nowMs);
      if (peerFixedAt.size > 4096) for (const [kk, at] of peerFixedAt) if (at < nowMs - 30_000) peerFixedAt.delete(kk);
      const want = baseOn ?? !on;
      peer.peer.sendEvent('ObjectEnabled', { ...objRefToJs(ref), cellKey, enabled: want, byId: 0 });
      log('info', 'phase.peer_corrected', { cellKey, refKey, enabled: want });
    },
  });
  world.phaseCapture = phaseCapture;
  // OT3-269: a player's blow on a per-character actor forks the fight into their own phase
  // (phase/fork.ts). The peer withholds the blow and asks (ActorForkRequest).
  const storyLicensed = (p: ForkPlayer, recordId: string): boolean => {
    const h = roster.get(p.id);
    if (!h) return false;
    const lic = contentTable.storyLicence([{ id: h.id, journal: playerStore.getCached(h.charId)?.journal ?? {} }]);
    return (lic.players[h.id] ?? []).includes(recordId.toLowerCase());
  };
  // OT3-278 / OT3-337 / OT3-338: QUEST LOOT FROM A BODY, ONCE PER CHARACTER (core/questloot.ts).
  // What is owed is filed on the character's doc at the death and paid when due and in the world
  // (also at their next join: a disconnect or restart before the grace no longer loses it).
  /** Finding 1389: who `player` is talking to, if that is somebody whose lines hand over `item` (content-table.json handsOver). */
  const handsOverTo = (player: Player, item: string): string | undefined => {
    const key = player.lastTalkKey, cell = player.lastTalkCell;
    if (player.system || !player.charId || key === undefined || cell === undefined || !quests.isDialogueHolder(key, player.id)) return undefined;
    const who = contentTable.phaseRefId(cell, key) ?? contentTable.speakerRef(key)?.id;
    return who !== undefined && contentTable.handOverStages(who, item) !== undefined ? who : undefined;
  };
  const questLoot = new QuestLoot<Player>({
    enabled: () => config.sharing.questCorpseLoot,
    graceMs: () => config.sharing.questCorpseLootSeconds * 1000,
    items: (rid) => contentTable.questItemsCarriedBy(rid),
    paidWith: (rid, item) => contentTable.paidWith(rid, item),
    doc: (charId) => playerStore.getCached(charId),
    update: (charId, fn) => playerStore.update(charId, fn),
    online: (charId) => roster.inWorldAs(charId).find((h) => h.system !== true),
    give: (p, cellKey, refKey, item) => {
      itemSources.credit(p, 'reward', item, 1);
      tradeLedger.write({ id: 0, ts: Date.now(), reason: 'quest corpse loot',
        a: { char: 'server:questloot', name: 'quest loot', gave: [{ id: item, n: 1 }] }, b: { char: p.charId, name: p.name, gave: [] } });
      giveItem(p, playerStore, item, 1, coded('note', msg('srv.questloot.taken'))); // finding 735
      world.offTheBody(p, cellKey, refKey, item); // finding 1841
      log('info', 'quest.corpse_loot', { name: p.name, cellKey, refKey, item });
    },
    // Finding 1389: Sigvatr hands Pinetear over and is killed: his body has none. The journal says so, however the item went
    // since; where a stage can be written without the item (or the item given back), what the pack holds does.
    hadInTalk: (charId, recordId, item): boolean => {
      const stages = contentTable.handOverStages(recordId, item);
      if (!stages) return false;
      const doc = playerStore.getCached(charId);
      const said = stages.some((s) => {
        const at = s.lastIndexOf(':'), q = s.slice(0, at), i = Number(s.slice(at + 1));
        return (contentTable.effectTables?.stageItems?.get(s)?.[item] ?? 0) > 0
          && (Object.entries(doc?.journal ?? {}).some(([k, v]) => v === i && k.toLowerCase() === q) || (doc?.journalLog ?? []).some((e) => e.i === i && e.q.toLowerCase() === q));
      });
      const told = !said && questLoot.hadFrom(charId, recordId, item);
      const had = said || told || (doc?.inventory ?? []).some((i) => i.n > 0 && i.id.toLowerCase() === item);
      if (had) log('info', 'quest.corpse_loot_had', { charId, recordId, item, by: said ? 'journal' : told ? 'line' : 'pack' });
      return had;
    },
    offBody: (p, cellKey, refKey, item) => world.offTheBody(p, cellKey, refKey, item),
    metric: (result) => metrics.questCorpseLoot.inc({ result }),
    schedule: (fn, ms) => { guardedTimeout('quest_loot', fn, ms).unref(); },
    now: () => Date.now(),
    // OT3-758; OT3-1063 (finding 069): not while the killers' own corpse is on its way (seedForkCorpse
    // hides it itself when nothing comes, or nothing is left to take).
    hideBody: (charIds, cellKey, refKey) => {
      const chars = charIds.filter((c) => !packBodies.has(c) && world.followerPacks?.row(c, refKey)?.dead === undefined); // finding 2559: that body is there to be searched
      if (chars.length && !world.forkCorpseAsked(cellKey, refKey)) void world.hideCorpseFor(chars, cellKey, refKey);
    },
  });
  // Finding 1468: A DEATH AWAY FROM HOME IS A DEATH AT HOME. Lured into the next cell and killed there, somebody was dead for the
  // killer in that cell only; stood up again, they go home, and there they were alive for the killer. As finding 678 does for one a
  // quest moved. Quiet: the body lies where it fell, and nobody is to hide it. `dead` false: a death that passes, passes there too.
  const deadAtHome = (charId: string, cellKey: string, refKey: string, dead: boolean): void => {
    const home = contentTable.actorHome(refKey);
    if (home === undefined || home === cellKey || (factsOf(charId)?.[home]?.[refKey]?.t === 'dead') === dead) return;
    changeFact(charId, home, refKey, dead ? () => setFact(playerStore, charId, home, refKey, { t: 'dead' }, factCapOf(home))
      : () => clearFact(playerStore, charId, home, refKey), undefined, dead);
  };
  const forks = new PhaseForks({
    player: (id) => roster.get(id),
    online: () => roster.inWorld(),
    facts: (charId, cellKey) => factsOf(charId)?.[cellKey],
    // {} for a loaded character with no fact anywhere yet (a new player): undefined means not loaded,
    // and finding 196's late friend was skipped as such (finding 681).
    allFacts: (charId) => { const doc = playerStore.getCached(charId); return doc ? doc.facts ?? {} : undefined; },
    namedFacts: (charId) => playerStore.namedFactsOf(charId),
    writeFacts: (charIds, cellKey, refKey, fact) => charIds.map((c) => {
      const next = laid(factsOf(c)?.[cellKey]?.[refKey], fact); // findings 686, 760
      const wrote = changeFact(c, cellKey, refKey,
        next ? () => setFact(playerStore, c, cellKey, refKey, next, factCapOf(cellKey)) : () => clearFact(playerStore, c, cellKey, refKey));
      if (next?.t === 'dead') deadAtHome(c, cellKey, refKey, true);
      return wrote;
    }).every(Boolean),
    keyOf: (charId, cellKey) => phases.keyOf(charId, cellKey),
    wantedKeyOf: (charId, cellKey) => phases.wantedKeyOf(charId, cellKey),
    worldOf: actsAs, // finding 680
    near: (p, cellKey) => cellsVisible(p.cellKey, cellKey), // finding 682
    holderOf: (cellKey) => world.holderOf(cellKey),
    rehomeVariant: (peerId, from, refKey, phase, to, toPhase) => world.rehomeVariant(peerId, from, refKey, phase, to, toPhase),
    hasRoom: (cellKey, walk) => phaseBudget.hasRoom(cellKey, walk ? 1 : 2), // finding 1360: a walk leaves the last slots to fights
    requestVariant: (cellKey, refKey, phase, opts) => world.requestVariant(cellKey, refKey, phase, opts),
    recordOf: (cellKey, refKey) => contentTable.phaseRefId(cellKey, refKey) ?? contentTable.speakerRef(refKey)?.id, // OT3-1476: a script fight names its actor
    assaultCrime: () => config.phases.forkAssaultCrime, // OT3-540
    allies: () => config.phases.forkAllies, // OT3-553
    killAhead: (charId, recordId) => contentTable.killAhead(recordId, lowerJournal(playerStore.getCached(charId)?.journal)), // finding 567
    storyUnlicensed: () => config.phases.storyUnlicensedFork, // OT3-644
    onForked: (p, cellKey, refKey) => { // OT3-563; finding 136
      world.dropFollowOnTurn(p.charId, refKey);
      const h = roster.get(p.id);
      if (h) world.standDownOrderedFight(h, cellKey, refKey);
      if (h) quests.fightGoesToCopy(h, cellKey, refKey); // finding 2921
    },
    beforeFight: (p, recordId) => { const h = roster.get(p.id); if (h) quests.peerStoryForFight(h, recordId); }, // OT3-670
    weaken: (recordId, members) => deathWeakens.forVariant(recordId, members), // OT3-900
    retireVariant: (cellKey, refKey, phase, why) => world.retireVariant(cellKey, refKey, phase, why),
    variantState: (cellKey, refKey, phase) => world.variants.get(cellKey, refKey, phase)?.state,
    walkRoom: (cellKey) => world.variants.inCell(cellKey).length < MAX_WALK_VARIANTS, // finding 1360
    variantPose: (cellKey, refKey, phase) => { const v = world.variants.get(cellKey, refKey, phase); return v?.seenAt ?? v?.pose; },
    variantFights: (cellKey, refKey, phase) => world.variants.get(cellKey, refKey, phase)?.fighting, // finding 1360
    variantHp: (cellKey, refKey, phase) => world.variants.health(cellKey, refKey, phase), // OT3-363
    fell: (id) => { // OT3-363
      const h = roster.get(id);
      const recent = (t: number | undefined) => t !== undefined && Date.now() - t < 120_000;
      return h !== undefined && (downed?.isDowned(id) === true || recent(h.respawnAt) || recent(h.resurrectedAt));
    },
    brokenOff: (c, refKey) => { const h = roster.activeForChar(c); if (h?.inWorld) calledOut.brokenOff(h, refKey); }, // finding 2554
    setOn: (p, refKey) => { const h = roster.get(p.id); return h !== undefined && questFoesOf(h).some((f) => f.refKey === refKey); }, // finding 2556
    isStory: (recordId) => contentTable.storyActors.has(recordId.toLowerCase()),
    licensed: storyLicensed,
    // P11 (party phase) replaces this through the same hook.
    sharers: (attacker, c) => defaultForkSharers(attacker, c, {
      party: (a) => (a.accountKey ? social.partyMembers(a.accountKey) : []).map((acct) => roster.activeForAccount(acct))
        .filter((m): m is NonNullable<typeof m> => m !== undefined && m.inWorld),
      near: (m, cellKey) => cellsVisible(m.cellKey, cellKey),
      licensed: storyLicensed,
      present: (m) => { const h = roster.get(m.id); return h !== undefined && presentForCredit(h, Date.now(), { busy: busy.inWindow(h.id), talking: quests.holdsDialogue(h.id) }); },
    }),
    tell: (id, text) => { const p = roster.get(id); if (p) serverWhisper(p, text); },
    ownsId: (id) => escorts.owns(id), // OT3-271
    stale: (charId, cellKey, refKey, id) => escorts.staleFork(charId, cellKey, refKey, id), // finding 1928
    onLoan: (charIds, cellKey, refKey) => respawnDead.loan(charIds, cellKey, refKey), // finding 1180
    onDead: (charIds, cellKey, refKey, recordId, how) => {
      questLoot.onDead(charIds, cellKey, refKey, recordId, how);
      if (how === 'fork') recentKills.note(charIds, cellKey, refKey, recordId); // finding 2201
      if (how === 'fork') respawnDead.note(charIds, cellKey, refKey, recordId); // OT3-1063 finding 497 (a shared death: onSharedUniqueDeath)
    },
    // OT3-816: a member who left while the fight ran: load, clear the fork's fact, write, release
    // (as factAdmin.persist; a character who came back in the meantime keeps their cached doc).
    clearStored: (charId, cellKey, refKey, id) => {
      if (playerStore.getCached(charId)) return; // loaded: facts() already answered for them
      void (async () => {
        const doc = await playerStore.get(charId);
        const f = doc?.facts?.[cellKey]?.[refKey];
        if (f?.t === 'forked' && f.id === id && !f.fell) { // finding 771: a death is written when they are back
          const left = laid(f, undefined); // findings 686, 760
          changeFact(charId, cellKey, refKey, left ? () => setFact(playerStore, charId, cellKey, refKey, left, factCapOf(cellKey)) : () => clearFact(playerStore, charId, cellKey, refKey));
          log('info', 'phase.fork_release_stored', { charId, cellKey, refKey, id });
        }
        if (roster.activeForChar(charId)) return;
        await playerStore.flushKey(charId);
        if (!roster.activeForChar(charId)) await playerStore.releaseCached(charId);
      })().catch((e) => log('warn', 'phase.fork_release_stored_failed', { charId, cellKey, refKey, err: String(e) }));
    },
  });
  const isNear = (charId: string, cellKey: string): boolean => roster.inWorldAs(charId).some((p) => p.system !== true && cellsVisible(p.cellKey, cellKey));
  // OT3-1063 finding 497: a Respawn-flagged quest actor comes back in its killer's own world.
  // Finding 2212: KRISH IS THE ONLY KEY TO CASTLE KARSTAAG. With him dead nobody gets up to Dulk (BM_FrostGiant1 90), and here is no saved game to load.
  // On the werewolf's way (BM_FrostGiant2) he is one of those to kill, and the front door opens: there only while his death was never counted (finding 2742).
  // Findings 2695, 2696: so does one without whom a quest is over for good (phase/comeback.ts has the rows).
  const comebacks = COMEBACKS.filter((r) => config.rules[r.rule]);
  const personOf = (id: string) => { const all = contentTable.phaseRefsOf(id); return all.find((r) => r.home === undefined) ?? all[0]; }; // facts lie where she is placed, not where a quest puts her
  const deadWith = (charId: string, him: ReturnType<typeof personOf>): { refKey: string; cells: string[] } | undefined => {
    const facts = factsOf(charId);
    if (!him || facts?.[him.cellKey]?.[him.refKey]?.t !== 'dead') return undefined;
    return { refKey: him.refKey, cells: [him.cellKey, ...Object.keys(facts).filter((c) => c !== him.cellKey && facts[c]?.[him.refKey]?.t === 'dead')] };
  };
  const taleOf = (charId: string): Tale => {
    const doc = playerStore.getCached(charId);
    return { at: (q) => ci(doc?.journal, q) ?? 0, global: (g) => ci(doc?.globals, g) ?? 0, dead: (id) => (ci(doc?.kills, id) ?? 0) > 0 || deadWith(charId, personOf(id)) !== undefined,
      slain: (id) => doc?.fell?.[id] === 'own' };
  };
  /** By whose hand one of these fell, for each who takes the death as theirs. The last death counts: she may have stood up since an earlier one. */
  const noteOwnHand = (kill: Parameters<NonNullable<typeof world.onKill>>[0]): void => {
    const id = kill.recordId.toLowerCase(), refKey = kill.refKey;
    if (refKey === undefined || !COMEBACKS.some((r) => r.who === id)) return;
    const home = personOf(id)?.cellKey, struck = killEffects.strikersOf(kill), foe = kill.fights ? kill.fights.player : kill.foe;
    if (home === undefined) return;
    for (const w of kill.witnesses) {
      const p = roster.get(w), f = p && factsOf(p.charId)?.[home]?.[refKey];
      if (!p?.charId || p.system === true) continue;
      if (f?.t === 'dead') continue; // theirs died before: this one is the leader's in whose world they stand
      const walks = (f?.t === 'moved' || f?.t === 'forked') && f.id !== undefined && escorts.owns(f.id);
      const slain = ownHand({ struck: struck.includes(p.id), fightsThem: foe === p.id, fights: kill.fights?.on ?? true, walks }); // no copy of her own: whom she fought is not known
      playerStore.update(p.charId, (doc) => { (doc.fell ??= {})[id] = slain ? 'own' : 'other'; }, 'soon');
      if (slain) log('info', 'quest.own_hand', { charId: p.charId, who: id });
    }
  };
  /** The death is theirs now, also for whoever was not there to see it. Dead without a word of it: they died before this build. */
  noteFell = (charId, home, refKey) => {
    const id = contentTable.phaseRefId(home, refKey)?.toLowerCase();
    if (id === undefined || !COMEBACKS.some((r) => r.who === id) || playerStore.getCached(charId)?.fell?.[id] !== undefined) return;
    playerStore.update(charId, (doc) => { (doc.fell ??= {})[id] = 'other'; }, 'soon');
  };
  const stagesBack = new StagesBack({
    rows: comebacks, online: () => roster.inWorld(), tale: taleOf,
    down: (charId, who) => { // in their own world: beside a leader whose copy lies there theirs lives, and the stage may go back
      const him = personOf(who), f = him && factsOf(charId)?.[him.cellKey]?.[him.refKey];
      if (!him || !f) return false;
      if (f.t === 'dead' || f.t === 'forked') return true;
      const cell = f.t === 'moved' ? f.cell : him.cellKey, phase = world.playerPhaseKey?.(charId, cell);
      return phase !== undefined && world.variants.get(cell, him.refKey, phase)?.state === 'dead'; // finding 2539: a body for two hours
    },
    undo: (charId, row) => { // as staff's `/quest set ... live`
      const p = roster.activeForChar(charId), { quest, to } = row.undo!;
      if (p?.inWorld !== true || p.journalSyncAt === undefined) return false;
      playerStore.update(charId, (doc) => {
        doc.journalEpoch = newJournalEpoch();
        for (const q of Object.keys(doc.journal ?? {})) if (q.toLowerCase() === quest) doc.journal![q] = to;
      }, 'now');
      p.peer.sendEvent('JournalEntry', { questId: quest, index: to, regress: true });
      log('info', 'quest.stage_back', { charId, quest, to, who: row.who });
      return true;
    },
  });
  const krishMissed = (charId: string) => {
    const krish = deadWith(charId, contentTable.phaseRefsOf('bm_riekling_krish_uniqu')[0]);
    if (!krish) return [];
    const doc = playerStore.getCached(charId), j = lowerJournal(doc?.journal), count = (name: string): number => ci(doc?.globals, name) ?? 0;
    return krishNeeded(j['bm_frostgiant1'] ?? 0, j['bm_frostgiant2'] ?? 0, count('krishcount'), count('trollsdead')) ? [{ ...krish, hours: LENT_UNTIL_HOURS, still: true as const }] : [];
  };
  const respawnDead = new RespawnDead({
    needed: (charId) => [...krishMissed(charId), ...comebacks.flatMap((r) => {
      const her = deadWith(charId, personOf(r.who)); // first the fact: most have none of them dead
      return her && rises(r, taleOf(charId)) ? [{ ...her, hours: r.hours, ...(r.post ? { was: structuredClone(r.post) } : {}), ...(r.still ? { still: true as const } : {}) }] : [];
    })],
    backFor: (charId, home, refKey) => {
      const id = contentTable.phaseRefId(home, refKey)?.toLowerCase(), row = comebacks.find((r) => r.who === id);
      if (row) {
        if (factsOf(charId)?.[home]?.[refKey]?.t === 'dead') return; // not written: the next pass begins anew
        log('info', 'comeback.risen', { who: row.who, older: playerStore.getCached(charId)?.fell?.[row.who] === undefined });
        playerStore.update(charId, (doc) => { if (doc.fell) { delete doc.fell[row.who]; if (Object.keys(doc.fell).length === 0) delete doc.fell; } }, 'soon');
      }
      playerStore.update(charId, (doc) => { (doc.stoodUp ??= {})[refKey] = [...doc.stoodUp?.[refKey] ?? [], ...laidOnBody(doc.followerPacks?.[refKey])]; }, 'soon');
      if (row) {
        if (row.walks?.(taleOf(charId))) {
          const at = row.post?.t === 'moved' && row.post.cell !== home ? row.post : undefined;
          setEscortWait(charId, refKey, { home, ...(at ? { at: { cell: at.cell, x: at.pos[0], y: at.pos[1], z: at.pos[2], rotZ: at.rot[2] } } : {}) });
        }
        if (row.undo) stagesBack.undo(charId, row); // a page that is still loading: the sweep does it
        return;
      }
      // He was on the way up with them (75 on): he is again. Not with a werewolf, whom he fights.
      const j = lowerJournal(playerStore.getCached(charId)?.journal);
      if ((j['bm_frostgiant1'] ?? 0) >= 75 && (j['bm_frostgiant2'] ?? 0) < 10) setEscortWait(charId, refKey, { home });
    },
    risen: (charId, refKey) => world.followerPacks?.risen(charId, refKey), // finding 2516
    respawns: (id) => contentTable.respawnQuestActors.has(id.toLowerCase()),
    homeOf: (refKey) => contentTable.actorHome(refKey), // finding 2230
    nowH: () => absGameHours(cellStore.worldM7().time),
    online: () => roster.inWorld(),
    facts: (charId, cellKey) => factsOf(charId)?.[cellKey],
    writeFacts: (charIds, cellKey, refKey, fact) => charIds.map((c) => {
      if (fact?.t !== 'dead') { // stands again, with what a lent death had covered (finding 1956)
        world.endBody(c, cellKey, refKey); // finding 1721
        deadAtHome(c, cellKey, refKey, false); // finding 1468
      }
      return changeFact(c, cellKey, refKey,
        fact ? () => setFact(playerStore, c, cellKey, refKey, fact, factCapOf(cellKey)) : () => clearFact(playerStore, c, cellKey, refKey));
    }).every(Boolean),
    near: isNear,
    due: (charId) => playerStore.getCached(charId)?.respawnDue,
    setDue: (charId, refKey, d) => playerStore.update(charId, (doc) => {
      if (d) { (doc.respawnDue ??= {})[refKey] = d; return; }
      if (!doc.respawnDue) return;
      delete doc.respawnDue[refKey];
      if (Object.keys(doc.respawnDue).length === 0) delete doc.respawnDue;
    }, 'soon'),
  });
  const recentKills = new RecentKills({ // finding 2201
    online: (charId) => { const p = roster.activeForChar(charId); return p?.inWorld && p.system !== true && p.bot !== true ? p : undefined; },
    partyOf: (charId) => { const p = roster.activeForChar(charId); return p && socialStore.partyOf(p.accountKey)?.id; },
    leaderOf: (p) => {
      const party = p.inChargen === true ? undefined : socialStore.partyOf(p.accountKey), a = party && roster.activeForAccount(partyPhase.awayLeadOf(p) ?? social.phaseAnchorOf(party));
      return a?.inWorld && a.system !== true && a.inChargen !== true && a.id !== p.id ? a : undefined;
    },
    dead: (k) => factsOf(k.charId)?.[k.cellKey]?.[k.refKey]?.t === 'dead',
    stands: (a, k) => !world.viewAs?.(a, k.cellKey) && stands(k.cellKey, factsOf(a.charId)?.[k.cellKey]?.[k.refKey]),
    // Whose quest needs him, alive or by their own hand: the leader, or a third friend, who sees the leader's world.
    wants: (a, k) => k.recordId !== undefined && (socialStore.partyOf(a.accountKey)?.members ?? [a.accountKey]).some((acct) => {
      const p = roster.activeForAccount(acct);
      return p?.inWorld === true && p.charId !== k.charId && (world.stillToKill?.(p.charId, k.recordId!) === true || world.stillToHear?.(p.charId, k.recordId!) === true);
    }),
    lend: (a, k) => {
      respawnDead.loan([a.charId], k.cellKey, k.refKey); // first: it keeps what `dead` ends (finding 1956)
      changeFact(a.charId, k.cellKey, k.refKey, () => setFact(playerStore, a.charId, k.cellKey, k.refKey, { t: 'dead' }, factCapOf(k.cellKey)));
      log('info', 'phase.late_leader_lent', { charId: a.charId, cellKey: k.cellKey, refKey: k.refKey, refId: k.recordId ?? null });
    },
  });
  // OT3-271: a quest script's follow / escort of a phase-relevant NPC forks it (phase/escort.ts).
  const escorts = new EscortForks({
    player: (id) => roster.get(id),
    online: () => roster.inWorld(),
    facts: (charId, cellKey) => factsOf(charId)?.[cellKey],
    allFacts: (charId) => playerStore.getCached(charId)?.facts,
    namedFacts: (charId) => playerStore.namedFactsOf(charId),
    writeFacts: (charIds, cellKey, refKey, fact, quiet, skipPlayerId) => charIds.map((c) => {
      const next = walked(factsOf(c)?.[cellKey]?.[refKey], fact); // findings 708, 762
      return changeFact(c, cellKey, refKey,
        next ? () => setFact(playerStore, c, cellKey, refKey, next, factCapOf(cellKey)) : () => clearFact(playerStore, c, cellKey, refKey), skipPlayerId, quiet);
    }).every(Boolean),
    keyOf: (charId, cellKey) => phases.keyOf(charId, cellKey),
    wantedKeyOf: (charId, cellKey) => phases.wantedKeyOf(charId, cellKey),
    hasRoom: (cellKey) => phaseBudget.hasRoom(cellKey),
    isPhaseRef: (home, refKey) => contentTable.isPhaseRef(home, refKey),
    requestVariant: (cellKey, refKey, phase, opts) => world.requestVariant(cellKey, refKey, phase, opts),
    retireVariant: (cellKey, refKey, phase, why) => world.retireVariant(cellKey, refKey, phase, why),
    rehomeVariant: (peerId, from, refKey, phase, to, toPhase, pose) => world.rehomeVariant(peerId, from, refKey, phase, to, toPhase, pose),
    variantState: (cellKey, refKey, phase) => world.variants.get(cellKey, refKey, phase)?.state,
    variant: (cellKey, refKey, phase) => world.variants.get(cellKey, refKey, phase),
    sharers: (p) => partyPhase.sharers(p.charId),
    together: (a, b) => partyPhase.together(a, b), // finding 1186
    near: isNear,
    holderOf: (cellKey) => world.holderOf(cellKey), // OT3-1063 finding 342: re-keys a copy
    waits: (charId) => playerStore.getCached(charId)?.escortWaits, // OT3-1063 finding 414
    setWait: setEscortWait,
    worldOf: actsAs, // finding 683
    onQuest: (charId, home, refKey) => { // OT3-1063 finding 496
      const at = effectCheck.atWalk(home, refKey, charId); // finding 1184: not a friend whose quest is not there yet
      if (at !== undefined) return at;
      const quests = contentTable.phaseRefQuests(home, refKey);
      const journal = lowerJournal(playerStore.getCached(charId)?.journal);
      return quests.length === 0 ? undefined : quests.some((q) => journal[q] !== undefined);
    },
    orderedHere: (charId, home, refKey) => effectCheck.orderedHere(home, refKey, charId), // finding 1928
    ahead: (a, b, home, refKey) => effectCheck.aheadOnWalk(home, refKey, a, b, contentTable.phaseRefQuests(home, refKey)), // finding 1600
    letsIn: (home, refKey) => contentTable.phaseRefId(home, refKey) === 'bm_riekling_krish_uniqu', // finding 2211: karstaagdoor2script
    guests: (charId) => playerStore.getCached(charId)?.escortGuests,
    setGuest: (charId, refKey, g) => playerStore.update(charId, (doc) => {
      if (g) { (doc.escortGuests ??= {})[refKey] = g; return; }
      if (!doc.escortGuests) return;
      delete doc.escortGuests[refKey];
      if (Object.keys(doc.escortGuests).length === 0) delete doc.escortGuests;
    }, 'soon'),
    bodyLeft: (charId, refKey) => world.followerPacks?.leave(charId, refKey), // finding 1425
    tell: (id, text) => { const p = roster.get(id); if (p) serverWhisper(p, text); },
  });
  const walkTold = new WalkTold<Player>({ // finding 708
    online: () => roster.humansInWorld(),
    walksOf: (p) => [...escorts.all().filter((e) => e.owner === p.charId).map((e) => ({ refKey: e.refKey, cellKey: e.cellKey, ...(e.escortTo ? { escort: e.escortTo } : {}) })),
      ...world.followersOf(p.id)],
    sees: (p, cellKey) => p.cellKey !== undefined && cellsVisible(p.cellKey, cellKey),
    send: (p, body) => p.peer.sendEvent('ActorWalk', body), // not ActorAI: a page from before it reads that as "follows nobody"
  });
  // OT3-1063 finding 740: what an NPC who walks with a character carries is that character's.
  world.followerPacks = new FollowerPacks({
    walkOf: (charId, refKey) => escorts.of(charId, refKey),
    walks: () => escorts.all(),
    worldOf: (p, cellKey) => actsAs(p.charId, cellKey),
    phaseOf: (p, cellKey) => { const at = roster.get(p.id); return at && world.avatarPhaseKey(at, cellKey); },
    online: () => roster.inWorld(),
    near: (p, cellKey) => p.cellKey !== undefined && cellsVisible(p.cellKey, cellKey),
    doc: (charId) => {
      if (!playerStore.getCached(charId)) playerStore.update(charId, () => {}, 'sweep'); // the owner is away; a friend walks on with it
      return playerStore.getCached(charId);
    },
    update: (charId, fn) => playerStore.update(charId, fn, 'soon'),
    questItem: (id) => world.isQuestItem(id),
    sawFall: (charId, home, refKey, at) => escorts.sawFall(charId, home, refKey, at),
    given: (charId, home, refKey) => itemsOf(factsOf(charId)?.[home]?.[refKey]),
    setGiven: (charId, home, refKey, items) => {
      const next = withItems(factsOf(charId)?.[home]?.[refKey], items);
      changeFact(charId, home, refKey, next ? () => setFact(playerStore, charId, home, refKey, next, factCapOf(home)) : () => clearFact(playerStore, charId, home, refKey), undefined, true);
    },
  });
  // Finding 1360: it was on a walk of theirs and now follows them: from where it is, not from its post.
  world.escorting = (charId, refKey) => escorts.of(charId, refKey) !== undefined; // finding 2001
  world.onEscortOrder = (p, home, cellKey, refKey, escort) => {
    const copy = world.variants.get(cellKey, refKey, world.avatarPhaseKey(p, cellKey) ?? '');
    const pose = (home === cellKey ? forks.endWalk(p.charId, home, refKey, 'follows')?.pose : undefined)
      ?? (copy?.state === 'live' && copy.kind === 'rest' ? copy.restAt : undefined); // finding 2461: one a quest had set down, and sent on since
    const outcome = escorts.start(p.id, home, cellKey, refKey, escort, false, pose ? { cell: cellKey, ...pose } : undefined);
    if (outcome === 'forked' || outcome === 'already') handOvers.taken(p, home, refKey); // finding 1431
    return outcome;
  };
  const handOvers = new HandOvers<Player>({ // finding 1431
    gifts: () => contentTable.followGifts,
    speaker: (refKey) => contentTable.giftSpeaker(refKey),
    talkingWith: (id) => quests.talkingWith(id),
    recordOf: (home, refKey) => contentTable.phaseRefId(home, refKey),
    placed: (actor) => contentTable.phaseRefsOf(actor),
    doc: (c) => playerStore.getCached(c),
    update: (c, fn) => playerStore.update(c, fn),
    sees: (p, cellKey) => p.inWorld && roster.get(p.id) === p && cellsVisible(p.cellKey, cellKey),
    order: (p, home, cellKey, refKey) => world.onEscortOrder?.(p, home, cellKey, refKey, undefined) ?? 'not_relevant',
    schedule: (fn, ms) => { guardedTimeout('hand_over', fn, ms).unref(); },
  });
  world.handedOver = (p, home, refKey) => handOvers.given(p, home, refKey);
  const walkOrders = new WalkOrders({ // finding 1476
    online: () => roster.inWorld(), doc: (c) => playerStore.getCached(c), update: (c, fn, flush) => playerStore.update(c, fn, flush),
    holder: (cellKey) => { const id = world.holderOf(cellKey); return id !== undefined && roster.get(id)?.system === true ? id : undefined; },
    sees: (p, cellKey) => cellsVisible(p.cellKey, cellKey),
    place: (p, cellKey, refKey) => world.copyPlace(p, cellKey, refKey),
    wait: (c, refKey) => world.walkWait(c, refKey), gone: (p, cellKey, refKey) => world.walkGone(p, cellKey, refKey), over: (c, ref, cellKey, sig) => world.walkOver(c, ref, cellKey, sig),
    again: (p, o) => world.walkAgain(p, o),
  });
  world.walkOrders = walkOrders;
  // Finding 2465: Mehra Milo. Her script, on the peer, notes the walk's end, and a copy's locals reach nobody.
  world.walksHerself = (cellKey, refKey) => contentTable.selfKeptActor(contentTable.phaseRefId(cellKey, refKey));
  world.onWalkOrder = (p, cellKey, refKey) => {
    if (world.walksHerself?.(cellKey, refKey)) return 'not_forkable';
    const at = walkOrders.begins(p.charId, cellKey, refKey);
    return forks.request({ cellKey, refKey, playerId: p.id, walk: true, ...(at ? { at } : {}) });
  };
  world.onWalkEnd = (p, cellKey, refKey) => forks.endWalk(p.charId, cellKey, refKey, 'left_cell') !== undefined;
  world.onCopyOrdered = (cellKey, refKey, phase, home) => forks.walkOrdered(cellKey, refKey, phase, home);
  const foeElsewhere = (p: Player, cellKey: string, refKey: string): boolean => { // finding 2554
    const c = worldCharOf(p, cellKey), of = (who: string, at: string) => factsOf(who)?.[at]?.[refKey];
    return c !== p.charId && [cellKey, contentTable.actorHome(refKey)].some((at) => at !== undefined
      && (layer(of(c, at), 'dead') !== undefined || layer(of(c, at), 'disabled') !== undefined || !samePlace(of(c, at), of(p.charId, at)))); // finding 778: their quest has set him down
  };
  const calledOut = new CalledOutFights({ // finding 1378
    online: () => roster.inWorld(), doc: (c) => playerStore.getCached(c), update: (c, fn) => playerStore.update(c, fn),
    reads: (script) => contentTable.scriptJournalRead.get(script),
    answersBlow: (script) => contentTable.answersBlow.has(script), // finding 1418
    // Whoever a script brought into the cell (Vivec's Arena) is dead where they live.
    dead: (c, cellKey, refKey) => [cellKey, contentTable.actorHome(refKey)].some((at) => at !== undefined && layer(factsOf(c)?.[at]?.[refKey], 'dead') !== undefined),
    foeRef: (cellKey, rec) => { const at = contentTable.phaseRefsOf(rec).filter((r) => r.cellKey.toLowerCase() === cellKey.toLowerCase()); return at.length === 1 ? at[0]!.refKey : undefined; },
    fighting: (p, refKey, foe) => killEffects.noteOrderedFight(refKey, foe, p.id),
    lies: (cellKey, refKey) => cellStore.getCached(cellKey)?.actorDeaths?.[refKey] !== undefined,
    fallen: (p) => downed?.isDowned(p.id) === true || deathWait.isWaiting(p.id),
    body: (p, cellKey, refKey) => world.bodyFor(p, cellKey, refKey), // finding 2557
    gone: (p, cellKey, refKey) => world.bodyFor(p, cellKey, refKey) === undefined /* finding 2557: a leader's world that has not switched him on */ || foeElsewhere(p, cellKey, refKey),
    elsewhere: (p, cellKey, refKey) => foeElsewhere(p, cellKey, refKey),
    holder: (cellKey) => { const id = world.holderOf(cellKey); return id !== undefined && roster.get(id)?.system === true ? id : undefined; },
    at: (p, cellKey, refKey) => world.actorSpot(p, cellKey, refKey), // OT3-3454
    order: (p, o) => world.orderAgain(p, o),
    room: (cellKey) => (phaseBudget.hasRoom(cellKey, 2) ? MAX_VARIANTS_PER_CELL - world.variants.inCell(cellKey).length : 0), // finding 2580
    changed: () => pushQuestFoes(),
  });
  // Finding 2556: whom a quest has set on `p`, or on a friend of the party beside them in the same world (as finding 1615 has it for a
  // fight that runs). A blow of theirs at him is no assault, nor his death a murder, though he stands calm until the fight goes on.
  const questFoesOf = (p: Player): { cell: string; refKey: string }[] => [...calledOut.owed(p),
    ...social.partyMembers(p.accountKey).flatMap((acct) => {
      const m = roster.activeForAccount(acct);
      if (!m?.inWorld || m.id === p.id) return [];
      return calledOut.owed(m).filter((f) => cellsVisible(m.cellKey, f.cell) && world.avatarPhaseKey(m, f.cell) === world.avatarPhaseKey(p, f.cell));
    })];
  // Private fights ask at the blow (forks, setOn). Whoever the quest itself set down or switched on is struck on the simulator at once: it
  // is told beforehand, the whole table when it has changed, and to a simulator that has just come.
  const foesSent = new WeakMap<Player, string>();
  const pushQuestFoes = (): void => {
    const foes = roster.humansInWorld().filter((p) => !p.bot).map((p) => ({ id: p.id, refs: [...new Set(questFoesOf(p).map((f) => f.refKey))].sort() })).filter((r) => r.refs.length > 0);
    const sig = JSON.stringify(foes);
    for (const peer of allPeersImpl()) {
      if ((foesSent.get(peer) ?? '[]') === sig) continue;
      foesSent.set(peer, sig);
      peer.peer.sendEvent('QuestFoes', { foes: foes.map((r) => ({ id: r.id, refs: r.refs.flatMap((k) => { const ref = parseRefKey(k); return ref ? [objRefToJs(ref)['ref']!] : []; }) })) });
    }
  };
  world.onQuestFight = calledOut;
  // Finding 2430: whom the enemies leave alone after a respawn does not empty the place meanwhile: it is over, once for each respawn.
  const graceOver = new WeakMap<Player, number>();
  world.onTaking = (p) => {
    const s = config.rules.respawnGraceSeconds ?? 5;
    if (s <= 5 || p.respawnAt === undefined || Date.now() - p.respawnAt >= s * 1000 || graceOver.get(p) === p.respawnAt) return;
    graceOver.set(p, p.respawnAt);
    for (const pr of allPeersImpl()) pr.peer.sendEvent('AvatarGraceOver', { id: p.id });
  };
  world.scriptMade = { // finding 2260
    note: (p, o) => { noteMade(playerStore.getCached(p.charId), (fn) => playerStore.update(p.charId, fn), o.ref.key, o,
      (k) => Object.values(factsOf(p.charId) ?? {}).some((refs) => layer(refs[k], 'dead') !== undefined)); },
    of: (c, refKey) => playerStore.getCached(c)?.madeOf?.[refKey],
  };
  const leftDead = new LeftDead({ // finding 1464
    online: () => roster.inWorld(), doc: (c) => playerStore.getCached(c), refs: (cellKey, rec) => contentTable.riseRefs(cellKey, rec),
    dead: (c, cellKey, refKey) => layer(factsOf(c)?.[cellKey]?.[refKey], 'dead') !== undefined,
    inMenu: (p) => busy.windowSince(p.id) !== undefined, // finding 2666
    sharers: (c, cellKey, refKey) => partyPhase.sharers(c, { kind: 'resurrect', origin: 'effect', cellKey, refKey, fromId: 0, system: false, args: {} }),
    order: (p, cellKey, refKey, kind, args, script) => world.scriptOrderFor(p, cellKey, refKey, kind, args, script),
  });
  world.escortSentOn = (p, refKey, to) => escorts.sentOn(p.charId, refKey, to); // finding 1463
  world.onEscortOrderEnd = (p, refKey, spoken) => escorts.orderOnEscorted(p.charId, refKey, spoken);
  world.variantWalkers = (cellKey, refKey, phase) => escorts.beside(cellKey, refKey, phase); // finding 3865
  world.onVariantCellChange = (from, cellKey, refKey, phase, toCellKey, pose) => escorts.onCellChange(from.id, cellKey, refKey, phase, toCellKey, pose)
    || world.restCrossed(from.id, cellKey, refKey, phase, toCellKey, pose); // finding 2461
  world.fileQuietly = (charId, cellKey, refKey, fact) => changeFact(charId, cellKey, refKey, () => setFact(playerStore, charId, cellKey, refKey, fact, factCapOf(cellKey)), undefined, true);
  world.onForkRequest = (req) => forks.request(req); // OT3-808: the outcome answers the peer
  world.onCombatOrderFork = (p, home, refKey) => forks.request({ cellKey: home, refKey, playerId: p.id }); // OT3-358
  // OT3-678: A RELOCATED NPC DIED WHERE A QUEST PUT IT. A copy at rest in another cell (a `moved`
  // fact, phase/relocate.ts) is no fork and no escort, so its death used to be nobody's: the
  // `moved` fact stayed, and the NPC stood alive again in the destination the next time that
  // phase was stood up (the killer's own tally said 1). Now it is `dead` for every credited
  // character whose own world held it there, filed under its home cell like any fact about it
  // (and like an escort's death). The holder is asked for the corpse first (the write drops the
  // copy from the peer), so the body left lying on their screens can be looted; a quest item it
  // carries is owed as on a shared corpse: taken from the body, or given after the grace.
  /** The character's own quest put this NPC here. */
  const broughtHere = (charId: string, home: string, cellKey: string, refKey: string): boolean => {
    const f = factsOf(charId)?.[home]?.[refKey];
    return home === cellKey ? placedHere(home, f) : f?.t === 'moved' && f.cell === cellKey;
  };
  /** Finding 567: the leader's quest brought this NPC here and `p`, who follows them, has not got that far: at home he
   *  still stands for them. Vivec's arena brings its four opponents only while GetDeadCount says 0, so a kill counted
   *  now took their own duel away. They see him fall. One with the kill still ahead in a quest under way shares it.
   *  Finding 778: nor is he theirs when their own quest has set him down at another place in this cell. */
  const onlyWatches = (p: Player, cellKey: string, refKey: string, phase: string, recordId?: string): boolean => {
    const v = world.variants.get(cellKey, refKey, phase), home = v?.from ?? cellKey;
    const mine = factsOf(p.charId)?.[home]?.[refKey];
    if (v?.kind !== 'rest' || mine?.t === 'dead') return false;
    if (broughtHere(p.charId, home, cellKey, refKey) && (v.place === undefined || layer(mine, 'moved')?.pos.join() === v.place)) return false;
    if (recordId !== undefined && contentTable.killAhead(recordId, lowerJournal(playerStore.getCached(p.charId)?.journal))) return false;
    return roster.humansInWorld().some((q) => q.id !== p.id && broughtHere(q.charId, home, cellKey, refKey) && world.playerPhaseKey?.(q.charId, cellKey) === phase);
  };
  /** Finding 2559: during a copy's death, whose body comes from a pack (followerpack.ts resting). */
  let packBodies: ReadonlySet<string> = new Set();
  const relocatedDeath = (d: VariantDeath): boolean => {
    const home = d.from ?? d.cellKey; // finding 763: or placed within its own cell
    const saw = [...new Set(d.witnesses.map((id) => roster.get(id)?.charId).filter((c): c is string => !!c))];
    if (!saw.some((c) => broughtHere(c, home, d.cellKey, d.refKey))) return false;
    const holding = saw.filter((c) => factsOf(c)?.[home]?.[d.refKey]?.t !== 'dead'); // finding 567: whose kill it is has nobody left at home either
    // At home its body is a fork copy's: the row of (cell, ref) is the shared NPC's own pack.
    const atHome = d.from === undefined, ask = holding.filter((c) => !packBodies.has(c));
    const asked = ask.length > 0 && (atHome ? world.seedForkCorpse(d.cellKey, d.refKey, d.phase, ask, d.recordId) : world.seedVariantCorpse(d.cellKey, d.refKey, d.phase, d.recordId,
      ask.flatMap((c) => { const items = itemsOf(factsOf(c)?.[home]?.[d.refKey]); return items ? [{ charId: c, items }] : []; }), ask)); // findings 566, 1143
    for (const c of holding) changeFact(c, home, d.refKey, () => setFact(playerStore, c, home, d.refKey, { t: 'dead' }, factCapOf(home)), undefined, atHome); // quiet: they saw it fall
    questLoot.onDead(holding, d.cellKey, d.refKey, d.recordId, atHome ? 'fork' : 'shared');
    log('info', 'phase.relocated_killed', { cellKey: d.cellKey, home, refKey: d.refKey, refId: d.recordId ?? null, phase: d.phase, members: holding.length, corpseAsked: asked });
    return true;
  };
  // OT3-1063 (finding 069): a fork copy's body is asked for before forks.onDeath writes the members'
  // `dead` fact (the cell state that follows takes the copy off the holder): the killers loot it.
  const forkCorpse = (d: VariantDeath): void => {
    if (d.from !== undefined) return; // a relocated copy: relocatedDeath's own ask
    const takers = forks.corpseTakers(d).filter((c) => !packBodies.has(c));
    if (takers.length) world.seedForkCorpse(d.cellKey, d.refKey, d.phase, takers, d.recordId);
  };
  world.variantSpared = (p, phase, kill) => { // finding 1180: a fight's copy, and never who began the fight
    const a = forks.find(kill.cellKey, kill.refKey, phase)?.actors.get(kill.refKey);
    if (a !== undefined) return a.begunBy !== p.charId && killEffects.spared(kill, p);
    // Finding 2265: or the copy that walks with somebody, when another player's blow felled it: the walk goes on for those whose story does, and for who goes along with them.
    const walkers = escorts.walkersWith(p.charId, kill.cellKey, kill.refKey, phase), by = walkers ? killEffects.strikersOf(kill) : [];
    if (!walkers || by.length === 0 || by.includes(p.id)) return false;
    const goesOn = (c: string): boolean => { const q = roster.activeForChar(c); return q !== undefined && !by.includes(q.id) && killEffects.spared(kill, q); };
    return (walkers.includes(p.charId) ? goesOn(p.charId) : walkers.some(goesOn)) ? 'walks' : false;
  };
  world.variantGuest = (p, cellKey, refKey, phase, recordId, kill) => (escorts.guestOf(p.charId, cellKey, refKey, phase) && !(kill && killEffects.strikersOf(kill).includes(p.id))) || onlyWatches(p, cellKey, refKey, phase, recordId)
    || forks.watches(p.charId, cellKey, refKey, phase, recordId); // findings 496, 567, 778
  // OT3-1063 findings 645 and 743: the body of an NPC who walked with somebody, settled before the `dead`
  // facts take the copy off the holder: what each of them finds on it is kept with them
  // (followerpack.ts bury), and the holder is asked first when nobody ever looked into it. Its quest
  // items are paid like a fork's.
  world.onVariantDeath = (d) => {
    const walked = escorts.walkersOf(d);
    const seen = d.witnesses.map((id) => roster.get(id)?.charId).filter((c): c is string => !!c);
    const rest = walked ? undefined : world.followerPacks!.resting(d.cellKey, d.refKey, d.phase, d.from ?? d.cellKey, [...forks.corpseTakers(d), ...seen]);
    packBodies = rest?.chars ?? new Set();
    const lies = world.variants.get(d.cellKey, d.refKey, d.phase)?.pose;
    try { variantDied(d, walked); } finally { packBodies = new Set(); }
    rest?.bury(lies);
  };
  const variantDied = (d: VariantDeath, walked: ReturnType<typeof escorts.walkersOf>): void => {
    forkCorpse(d);
    const walk = walked && { id: walked.id, owner: walked.owner, home: walked.home, refKey: d.refKey, members: [...walked.chars, ...(walked.beside ?? [])], ...(walked.beside ? { beside: walked.beside } : {}), ...(walked.walkOn ? { walkOn: walked.walkOn } : {}) }; // findings 1425, 2265
    const fell = world.variants.get(d.cellKey, d.refKey, d.phase)?.pose; // finding 1142
    if (walk && !world.followerPacks!.bury(walk, d.cellKey, undefined, fell)) world.seedForkCorpse(d.cellKey, d.refKey, d.phase, walk.members, d.recordId, walk);
    if (forks.onDeath(d)) return;
    if (escorts.onDeath(d)) questLoot.onDead(walked?.chars ?? [], d.cellKey, d.refKey, d.recordId, 'fork', { hide: false }); // the body stays to be searched
    else relocatedDeath(d);
  };
  world.onVariantRevive = (cellKey, refKey, phase) => { forks.noteRevive(cellKey, refKey, phase); }; // finding 630
  world.stoodUp = (charId, refKey) => playerStore.getCached(charId)?.stoodUp?.[refKey] !== undefined; // finding 2212
  world.onSharedUniqueDeath = (cellKey, refKey, credited, recordId, respawns) => { // OT3-270
    const chars = forks.sharedDeath(cellKey, refKey, credited, recordId);
    if (respawns) respawnDead.due(chars, cellKey, refKey); // finding 985
    else respawnDead.own(chars, cellKey, refKey); // finding 2230
    return chars;
  };
  if (movesRooms) world.lentRoom = (p) => { const to = partyPhaseRef?.lentTo(p); return to !== undefined && to !== p.accountKey; }; // finding 1802
  const journalNow = (charId: string): Record<string, number> => { // finding 2451
    const had = world.passJournals?.get(charId);
    if (had) return had;
    const j = lowerJournal(playerStore.getCached(charId)?.journal);
    world.passJournals?.set(charId, j);
    return j;
  };
  world.stillToKill = (charId, recordId) => { // finding 1470
    const carries = contentTable.questItemsCarriedBy(recordId).length > 0; // finding 1849: his death is no stage, what he carries is
    if (!carries && !contentTable.hasKillStage(recordId)) return false;
    const doc = playerStore.getCached(charId), journal = journalNow(charId), have = doc?.kills?.[recordId.toLowerCase()] ?? 0;
    return contentTable.killAhead(recordId, journal, have)
      || (carries && have === 0 && contentTable.thingAhead(recordId, journal, (item) => doc?.inventory?.some((i) => i.id.toLowerCase() === item && i.n > 0) === true));
  };
  world.stillToHear = (charId, recordId) => contentTable.hasStoryTalk(recordId) && contentTable.talkAhead(recordId, journalNow(charId)); // finding 1605
  world.unfought = (kill) => killEffects.unfought(kill); // finding 2263
  world.stoodBy = (by, cellKey) => { // finding 2450
    const accounts = new Set(by.flatMap((c) => { const a = roster.activeForChar(c)?.accountKey; return a ? social.partyMembers(a) : []; }));
    return roster.inWorld().filter((p) => !!p.charId && !!p.accountKey && accounts.has(p.accountKey) && !by.includes(p.charId) && cellsVisible(p.cellKey, cellKey)).map((p) => p.charId);
  };
  world.ownRoom = (p) => partyPhaseRef?.lentTo(p) === p.accountKey; // findings 1802, 2450; no room is lent under partyTarget = "leader"
  world.lendDeath = (cellKey, refKey, others, wanters, waits) => {
    const mates = new Set(wanters.flatMap((w) => (w.accountKey ? social.partyMembers(w.accountKey) : [])));
    return others.filter((p) => {
      if (p.accountKey && mates.has(p.accountKey)) return false;
      respawnDead.loan([p.charId], cellKey, refKey, waits.includes(p)); // first: it keeps what `dead` ends (finding 1956); without the fact its sweep drops it
      return changeFact(p.charId, cellKey, refKey, () => setFact(playerStore, p.charId, cellKey, refKey, { t: 'dead' }, factCapOf(cellKey)), p.id); // p.id: their screen shows the body already
    }).map((p) => p.charId);
  };
  world.onQuestItemTaken = (p, cellKey, refKey, itemId) => questLoot.noteTaken(p.charId, cellKey, refKey, itemId);
  world.isArtifact = (id) => contentTable.notableItems.has(id.toLowerCase()) || contentTable.rewardArtifacts.has(id.toLowerCase()) || PAID_PRIZES.has(id.toLowerCase()); // findings 1722, 2468
  world.onlyOne = (id) => world.isArtifact!(id) || contentTable.loneItems.has(id.toLowerCase()); // finding 1840
  world.artifactTaken = (charId, cellKey, refKey, itemId) => world.isArtifact!(itemId) && questLoot.hasTaken(charId, cellKey, refKey, itemId);
  world.onArtifactReturned = (charId, cellKey, refKey, itemId) => questLoot.forgetTaken(charId, cellKey, refKey, itemId);
  world.questItemTakenBefore = (p, cellKey, refKey, itemId) => questLoot.hasTaken(p.charId, cellKey, refKey, itemId); // OT3-386
  // OT3-270: no phase tables -> isPhaseRef is false everywhere -> only story actors count.
  // OT3-511: ...and an actor whose death a quest stage needs (story-kills.json). The nest crabs of
  // HR_MudcrabNest are no script's ref, so they took the open-world rule: the first player's kill
  // left a shared corpse for 72 h, and every other Redoran's "kill the crabs" step was stranded.
  world.storyRelevant = (cellKey, refKey, recordId) => contentTable.storyRelevant(cellKey, refKey, recordId);
  world.characterExists = (charId) => playerStore.exists(charId); // finding 2677
  world.countsForCharacter = (recordId) => contentTable.countsForCharacter(recordId); // finding 636
  world.setOnByScript = (recordId) => contentTable.setOnByScript(recordId); // finding 638
  // Per-region peer bookkeeping (each peer is diffed against its own last pass).
  const regionRt = new Map<string, {
    claimed: Set<string>;               // cells this region's peer holds authority for (diffed, not re-entered)
    ring: Map<string, boolean>;         // the exterior ring around its anchors: has the peer been sent the record
    ringPeer?: number;                  // ring is tied to one peer id; a new peer starts from an empty ring
    placedPeer?: number;                // the peer id whose dummy has been placed (ONCE per peer)
    lastAnchorCells: string;            // log throttle: one simpeer.anchors line per change
    warnedUnsimulated: string;          // throttle for simpeer.cells_unsimulated
    sender: AnchorSender;               // which SimAnchors messages are worth sending (OT3-135)
    senderPeer?: number;
    reclaim: Map<string, boolean>;      // OT3-288: released ring cells claimed again: record sent yet
  }>();
  const rtOf = (region: string) => {
    let r = regionRt.get(region);
    if (!r) {
      r = { claimed: new Set(), ring: new Map(), lastAnchorCells: '', warnedUnsimulated: '', sender: new AnchorSender(), reclaim: new Map() };
      regionRt.set(region, r);
    }
    return r;
  };
  const lastRegionOf = new Map<number, string>(); // player id -> region as of the last pass (region.handoff)
  const lastExterior = new Map<number, string>(); // player id -> last exterior cell (learns interior doors)
  // OT3-501: LEARN THE DOOR ON THE CELL CHANGE ITSELF. The anchor pass learned it (below), but
  // the pass runs at the END of a cell change and connection.ts asks simReady(cellKey) before
  // that. Asking a ClusterMap assigns the cell, and an interior asked about with no door known
  // became a cluster of its own on the least-loaded slot, which learnDoor then never moves: with
  // a cluster every door led onto another peer (the avatar, its followers and whatever chased it
  // handed between engines at each one), the opposite of what the map is built for.
  ctx.noteCellEntry = (p, oldCell, cellKey) => {
    if (p.system === true || p.bot) return;
    if (oldCell !== undefined && parseExterior(oldCell)) lastExterior.set(p.id, oldCell);
    if (parseExterior(cellKey)) return;
    const from = lastExterior.get(p.id);
    if (from !== undefined) regionMap.learnDoor(cellKey, from);
  };
  // Is the world actually being SIMULATED? Read live from the roster rather than kept as
  // state: a peer can arrive, die and be respawned, and the roster is the only thing that is
  // right at every moment. It also stays correct for an operator running their own peer
  // instead of one this supervisor spawned — bookkeeping about who we spawned would call
  // that world unsimulated forever and hold every join behind a loading screen.
  // NO PEER CONFIGURED AND NONE EVER SEEN = NOTHING IS COMING: say ready, or every join on a
  // peerless server (a test host, single-player) sits behind the client's settle hold for the
  // full ceiling (300 s since backlog 274 — #97 lost every no-peer scenario to it). Once an
  // operator's own peer has been here the roster is the answer again, so its outage is still
  // announced (325) and the client drops its peer-rules.
  let peerSeen = false;
  // Is the cell's region being SIMULATED? A cell with no cellKey yet belongs to the default
  // region. One region's peer dying leaves the others ready (OT3-205).
  ctx.doorLinks = () => contentTable.doorLinks; // OT3-388
  ctx.cellWater = () => contentTable.cellWater; // OT3-534
  ctx.simReady = (cellKey) => {
    const now = regionHasPeer(cellKey === undefined ? regionMap.defaultId : regionMap.regionOf(cellKey));
    if (now) peerSeen = true;
    return now || (!config.simPeer.enabled && !peerSeen);
  };
  // OT3-501: carry out what the cluster scheduler decided (peers/cluster.ts step).
  let clusterTimer: NodeJS.Timeout | undefined;
  let clusterPassQueued = false;
  const clusterPassSoon = (): void => {
    if (clusterPassQueued) return;
    clusterPassQueued = true;
    guardedImmediate('cluster_pass', () => { clusterPassQueued = false; simPeerPass(); });
  };
  const runClusterActions = (acts: ClusterAction[], now: number): void => {
    for (const a of acts) {
      switch (a.kind) {
        case 'prepare':
          // The target loads the cells from this pass's SimAnchors; this asks it to say when.
          peerOfRegion(a.to)?.peer.sendEvent('SimPrepare', { cells: a.cells });
          log('info', 'cluster.handover_start', { cluster: a.cluster, from: a.from, to: a.to, cells: a.cells.length });
          break;
        case 'freeze':
          // A fresh snapshot now, not one up to 5 s old (actors.lua MP_SimFreeze).
          peerOfRegion(a.from)?.peer.sendEvent('SimFreeze', { cells: a.cells });
          log('info', 'cluster.handover_freeze', { cluster: a.cluster, from: a.from, to: a.to, cells: a.cells.length });
          break;
        case 'granted':
          metrics.clusterHandovers.inc({ result: a.timedOut ? `timeout_${a.timedOut}` : 'ok' });
          metrics.clusterHandoverGap.observe({}, a.gapMs / 1000);
          log('info', 'cluster.handover_granted', { cluster: a.cluster, from: a.from, to: a.to, gapMs: a.gapMs, tookMs: a.tookMs, ...(a.timedOut ? { timedOut: a.timedOut } : {}) });
          break;
        case 'moved':
          metrics.clusterMoves.inc({ why: a.why });
          log(a.why === 'failover' ? 'warn' : 'info', 'cluster.moved', { cluster: a.cluster, from: a.from, to: a.to, why: a.why });
          break;
        case 'aborted':
          metrics.clusterHandovers.inc({ result: 'aborted' });
          log('warn', 'cluster.handover_aborted', { cluster: a.cluster, from: a.from, to: a.to, why: a.why });
          break;
      }
    }
    // The freeze ends by the snapshot arriving (noteSnapshot) or by this deadline, whichever is
    // first; either runs the pass that grants.
    const due = cluster?.freezeDeadline;
    if (due !== undefined && clusterTimer === undefined) {
      clusterTimer = guardedTimeout('cluster_freeze', () => { clusterTimer = undefined; simPeerPass(); }, Math.max(0, due - now) + 20);
      clusterTimer.unref?.();
    }
  };
  if (cluster) {
    world.onActorSnapshot = (p, cellKey) => {
      if (p.system === true && cluster.noteSnapshot(regionOfPeer(p), cellKey)) clusterPassSoon();
    };
    ctx.onCellsLoaded = (p, value) => {
      const raw = value instanceof Map ? value.get('cells') : undefined;
      const cells = raw instanceof Map ? [...raw.values()].filter((c): c is string => typeof c === 'string' && c.length <= 128).slice(0, 512) : [];
      if (cluster.noteLoaded(regionOfPeer(p), cells)) clusterPassSoon();
    };
  }
  const simPeerPass = (): void => {
    if (!config.simPeer.enabled) return;
    // humansInWorld, NOT inWorld: the peer itself is in-world, so counting it would keep the
    // world looking busy forever and the reaper would never fire.
    // Bots excluded: they are visible players but need no simulation, and anchoring the peer
    // to a cell only a bot stands in would hold a headless engine on an empty world.
    const humans = roster.humansInWorld()
      .filter((p) => p.cellKey !== undefined && !p.bot);
    // THE PEER IS ALWAYS UP (OT3-131). One public world, booted with the gateway: its peer
    // starts on the first pass and is never idled for being empty, so a deploy's first join
    // (and every resume after it) lands on a world that already holds authority instead of
    // waiting out ~11 s of peer start. Empty, it simply holds nothing: the anchors are dropped
    // here and the claimed-diff below releases every cell it held.
    if (roster.humanCount === 0) {
      heldAnchors.clear();
      heldRing.clear();
      releasedRing.clear();
    }

    // CHARGEN CELLS ARE NEVER SIMULATED BY THE PEER, and this is not an optimisation.
    //
    // The peer boots with --start and no --new-game, so its own chargenstate is -1 (creation
    // finished, worldimp.cpp:336-342). The opening is driven entirely by Morrowind.esm's
    // mwscripts on the actors in the prison ship and census office, and the engine writes
    // chargenstate exactly once — every step toward -1 is those scripts running. The moment
    // the peer holds one of those cells, the client receives ActorAuthorityInfo, attaches
    // puppets over every actor there (actors.lua) and puppet.lua disables their AI. The
    // scripts then run only in the peer's world, where the tutorial is already over, so
    // nobody advances the sequence and character creation stalls forever.
    //
    // Unheld is the CORRECT state for the two named rooms. The walk between them (ordinary
    // Seyda Neen exterior) is NOT unheld any more (OT3-278): it is where every new tester
    // appears, and refusing the peer there froze the starting town for everyone whenever anyone
    // was in creation. The chargen player's own view is private instead -- never told the cell
    // has a holder, never sent the actor stream (worldstate.ts authorityEnter, actorStreamed) --
    // so their engine still runs the opening while the peer simulates the cell for the rest.
    // A chargen player anchors like anyone: a held cell also refuses their opening's toggles
    // and loot seeds into the shared doc (OT3-166, OT3-130).
    const now = Date.now();
    const idleMs = Math.max(0, config.simPeer.anchorIdleSec) * 1000;
    // A JUST-JOINED PLAYER'S CELL IS NOT YET WHERE THEY ARE. The client reports 0,0 for a few
    // dozen ms at join, before its restore places it (dev box, 2026-09-23: 0,0 at 19:01:12.580,
    // -2,-9 76 ms later). A cell change triggers this pass, which anchored 0,0: the peer loaded
    // and held the island's centre for the whole idle grace while the player was joining.
    // Anchoring waits JOIN_SETTLE_MS past the join; the chargen sanctuary still sees everyone.
    const JOIN_SETTLE_MS = 1_500;
    const settled = humans.filter((p) => p.joinedWorldAt === undefined || now - p.joinedWorldAt >= JOIN_SETTLE_MS);
    // FRESH POSITIONS EVERY PASS. 32 players x 3 floats every 5 s is nothing, and a stale
    // anchor position is the one thing that reintroduces frozen NPCs.
    for (const p of settled) {
      const ck = p.cellKey!;
      if (isChargenCell(ck)) continue;
      const prev = heldAnchors.get(ck);
      heldAnchors.set(ck, {
        x: p.pose?.x ?? prev?.x ?? 0,
        y: p.pose?.y ?? prev?.y ?? 0,
        z: p.pose?.z ?? prev?.z ?? 0,
        until: now + idleMs,
        seen: now,
      });
    }
    // An EXTERIOR outlives its last human by anchorIdleSec (a door hop, a reconnect). An
    // INTERIOR does not (backlog 382): every anchored interior is a whole cell the peer keeps
    // active, and a shop run co-anchoring three of them per city sent TR NPCs into invisible
    // walls. Its authority and state persist; only the anchor goes, the pass its last human
    // leaves.
    const occupied = new Set(humans.map((p) => p.cellKey!));
    for (const [ck, a] of [...heldAnchors]) {
      if (a.until <= now || (!parseExterior(ck) && !occupied.has(ck))) heldAnchors.delete(ck);
    }

    // THE RING AROUND EACH PLAYER. Safe now where it was not when this was narrowed to one
    // cell: every player is an anchor at their OWN position (below), so every NPC a player's
    // engine processes (within its processing range of that player) is within the same range
    // of an anchor on the peer -- the peer simulates everything it holds that anyone can see.
    // (A chargen player rings like anyone, OT3-278: see the rooms note above.)
    const chargenNear = (ck: string): boolean => isChargenCell(ck);
    for (const p of settled) {
      const e = parseExterior(p.cellKey!);
      if (!e) continue;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const n = `${e.x + dx},${e.y + dy}`;
          if (!heldAnchors.has(n) && !chargenNear(n)) heldRing.set(n, now + idleMs);
        }
      }
    }
    for (const [ck, until] of [...heldRing]) {
      if (until <= now || heldAnchors.has(ck) || chargenNear(ck)) heldRing.delete(ck);
    }

    // IDLE ANCHORS (OT3-288). An emptied exterior stays a full anchor for anchorRingIdleSec (a
    // door hop, a shop visit), then goes to the peer flagged `idle`: the peer keeps that ONE cell
    // and unloads the 3x3 around it. The server must hold exactly what the peer has loaded, so
    // its ring cells leave heldRing at that moment -- authority, peerHolds and the ring-record
    // bookkeeping then follow as at the end of the hold -- unless a live anchor's 3x3 still
    // covers them. The idle cell itself stays held and claimed.
    const ringIdleMs = Math.max(0, config.simPeer.anchorRingIdleSec) * 1000;
    const idleAnchors = new Set<string>();
    for (const [ck, a] of heldAnchors) {
      if (parseExterior(ck) && !occupied.has(ck) && now - a.seen >= ringIdleMs) idleAnchors.add(ck);
    }
    if (idleAnchors.size > 0) {
      const liveRing = new Set<string>();
      for (const ck of heldAnchors.keys()) {
        const e = parseExterior(ck);
        if (!e || idleAnchors.has(ck)) continue;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) liveRing.add(`${e.x + dx},${e.y + dy}`);
      }
      for (const ck of idleAnchors) {
        const e = parseExterior(ck)!;
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const n = `${e.x + dx},${e.y + dy}`;
            if (heldRing.has(n) && !liveRing.has(n)) { heldRing.delete(n); releasedRing.add(n); }
          }
        }
      }
    }

    // ONE ANCHOR PER PLAYER, not per cell. Keyed by cell, the last player processed won, so
    // two players at opposite edges of one cell (up to 11,585 u apart, past the 7168 u
    // processing range) left the NPCs beside one of them held but unsimulated -- frozen
    // puppets on that player's screen. A cell whose players have all gone keeps its last
    // position until idle-decay, as before.
    const anchorPlayers: AnchorPlayer[] = [];
    const anchoredByPlayer = new Set<string>();
    for (const p of settled) {
      const ck = p.cellKey!;
      if (!heldAnchors.has(ck) || !parseExterior(ck) || !p.pose) continue;
      anchorPlayers.push({ cellKey: ck, x: p.pose.x, y: p.pose.y, z: p.pose.z });
      anchoredByPlayer.add(ck);
    }
    // Idle anchors go flagged (see idleAnchors above): the peer keeps that ONE cell loaded -- so
    // a player stepping back out finds it, its actors where they were -- and drops the 3x3
    // around it, its navmesh and its processing range. Not dropped outright: that would bring
    // back the cold reload the hold exists to prevent.
    for (const ck of [...heldAnchors.keys()].sort()) {
      const a = heldAnchors.get(ck)!;
      if (!parseExterior(ck) || anchoredByPlayer.has(ck)) continue;
      const idle = idleAnchors.has(ck);
      anchorPlayers.push({ cellKey: ck, x: a.x, y: a.y, z: a.z, ...(idle ? { idle: true } : {}) });
    }
    // OT3-500 RING COST ([simPeer] ringMargin > 0): a live anchor loads only the neighbours within
    // ringMargin of it (regions.ts ringCells), not always all 8. The server must hold exactly what
    // the peer loads (or less: the peer adds RING_MARGIN_PEER_SLACK for its staler positions), so
    // the ring is rebuilt from this pass's live anchors instead of accumulating with a deadline: a
    // player walking from one edge of a cell to the other drops the far side's cells at once,
    // exactly as the peer does. A cell leaving the ring is one the peer unloads, so it goes to
    // releasedRing for its record to be resent when it is claimed again (as for an idle anchor).
    // 0 (default) = the 3x3 hold above, unchanged.
    const ringMargin = Math.max(0, config.simPeer.ringMargin ?? 0);
    if (ringMargin > 0) {
      const want = new Set<string>();
      for (const a of anchorPlayers) {
        if (a.idle) continue;
        for (const n of ringCells(a.x, a.y, ringMargin)) if (!heldAnchors.has(n) && !chargenNear(n)) want.add(n);
      }
      for (const ck of [...heldRing.keys()]) if (!want.has(ck)) { heldRing.delete(ck); releasedRing.add(ck); }
      for (const n of want) heldRing.set(n, now + idleMs);
    }

    // EVERY held cell is covered, interior or exterior, by ONE peer. Exteriors anchor by
    // position; interiors anchor by NAME, because an interior has no coordinate. Both are
    // held without the peer standing in them, so players spread across the map are all
    // simulated from a single process. Before interiors could be anchored, an indoor quest
    // simply never advanced — chargen is entirely indoors, which is why it stalled at the
    // census office every time.
    const held = new Set<string>([...heldAnchors.keys(), ...heldRing.keys()]);
    // LEARN WHICH EXTERIOR EACH INTERIOR IS ENTERED FROM: an interior belongs to its door's region.
    for (const p of humans) {
      const ck = p.cellKey!;
      if (parseExterior(ck)) lastExterior.set(p.id, ck);
      else { const from = lastExterior.get(p.id); if (from !== undefined) regionMap.learnDoor(ck, from); }
      // OT3-705: the player's whole 3x3 is assigned together and counted at once (ClusterMap.place).
      if (cluster) cluster.place(ck);
      // A border crossing is today's authority handoff between two region peers; logged for
      // deploy/mp-health.py. Only with 2+ regions: one region has no borders.
      if (regionMap.size > 1) {
        const to = regionMap.regionOf(ck);
        const was = lastRegionOf.get(p.id);
        if (was !== undefined && was !== to) log('info', 'region.handoff', { from: was, to, name: p.name, cellKey: ck });
        lastRegionOf.set(p.id, to);
      }
    }
    const here = new Set(humans.map((p) => p.id));
    for (const id of [...lastExterior.keys()]) if (!here.has(id)) lastExterior.delete(id);
    for (const id of [...lastRegionOf.keys()]) if (!here.has(id)) lastRegionOf.delete(id);
    // OT3-501: the cluster scheduler moves ownership BEFORE the split, so this pass's SimAnchors
    // and claims already follow a handover (the target loads the cells; a grant flips the claim).
    if (cluster) {
      const stats = new Map<string, ClusterStats>();
      const statOf = (c: string): ClusterStats => {
        let st = stats.get(c);
        if (!st) { st = { cells: [], players: 0 }; stats.set(c, st); }
        return st;
      };
      for (const ck of held) statOf(cluster.clusterOf(ck)).cells.push(ck);
      // OT3-705: load without lag: a player counts their 3x3 the moment they stand there, not
      // 1.5 s later when anchored (JOIN_SETTLE_MS) nor when the peer claims it.
      const extra = new Set<string>();
      for (const p of humans) {
        statOf(cluster.clusterOf(p.cellKey!)).players++;
        for (const n of footprint(p.cellKey!)) if (!held.has(n)) extra.add(n);
      }
      for (const n of extra) (statOf(cluster.clusterOf(n)).extra ??= []).push(n);
      runClusterActions(cluster.step(now, {
        live: new Set(cluster.ids.filter((s) => regionHasPeer(s))),
        clusters: stats,
        simReal: (s) => peerLoad.measured(s, now), // measured frames only: a silent slot is not a slow one
        heldBy: (ck) => {
          const h = world.holderOf(ck);
          const hp = h !== undefined ? roster.get(h) : undefined;
          return hp?.system === true ? regionOfPeer(hp) : undefined;
        },
      }), now);
    }
    // The split: each region's peer gets its own SimAnchors (a player near a border anchors both
    // sides), and claims only the cells it owns.
    const parts = partitionAnchors(regionMap, anchorPlayers, held);

    // Start, promote or idle each region's peer. The default region is always up (OT3-131);
    // others run while they own a held cell. A warm spare is promoted in place of a cold start.
    regionNeeded.clear();
    for (const r of regionMap.ids) if (parts.get(r)!.claim.length > 0) regionNeeded.add(r);
    for (const r of regionMap.ids) {
      // OT3-301: a region in an outage keeps its peer wanted even once nobody stands in it (its
      // players were sent to the reconnect screen); otherwise nothing would ever restart it and
      // their re-entry would be refused for ever. Back up, it idles and is reaped as usual.
      // OT3-501: in cluster mode every slot runs (the scheduler only assigns clusters to live peers).
      if (cluster !== undefined || r === regionMap.defaultId || parts.get(r)!.claim.length > 0 || regionInOutage(r)) {
        // OT3-301: the default region too, once its own peer is gone and no other system peer
        // (an operator's or the harness's unkeyed one) serves it. It was excluded only because
        // the default region also accepts such a peer, and promoting over one would flip
        // its cells to the spare; regionHasPeer guards exactly that. At boot the spare is not
        // hello'd yet (it starts after the default one), so a first start is still cold.
        if (!simPeers.has(r) && (r !== regionMap.defaultId || !regionHasPeer(r))) {
          const spare = spareKeys().find((k) => simPeers.promote(k, r));
          if (spare !== undefined) log('info', 'simpeer.spare_promoted', { region: r, spare });
        }
        // Where the peer's own avatar boots: a real player's position, so a cold boot lands on
        // ground that exists. Exteriors only (backlog 382).
        const stand = humans.find((p) => p.cellKey !== undefined && heldAnchors.has(p.cellKey)
          && parseExterior(p.cellKey) !== null && regionMap.regionOf(p.cellKey) === r);
        simPeers.ensure(r, stand
          ? { cellKey: stand.cellKey!, x: stand.pose?.x ?? 0, y: stand.pose?.y ?? 0, z: stand.pose?.z ?? 0 }
          : undefined);
      } else simPeers.markIdle(r);
    }
    for (const k of spareKeys()) simPeers.ensure(k);
    // Retire any peer that is neither a region nor a spare (the fan-out era, or an operator's
    // stale supervisor state).
    const spares = new Set(spareKeys());
    for (const k of simPeers.keys()) if (!spares.has(k) && !regionMap.ids.includes(k)) simPeers.markIdle(k);
    simPeers.sweep();

    for (const r of regionMap.ids) {
      const part = parts.get(r)!;
      const rt = rtOf(r);
      const own = new Set(part.claim);
      // The supervisor's own spawn is preferred, but ANY connected system peer serves the default
      // region (the harness pre-starts its own; an operator may too). Input forwarding resolves
      // the peer this way (connection.ts).
      const peerPlayer = peerOfRegion(r);
      if (!peerPlayer) {
        // The peer being down is a GENUINE anomaly: a process that is starting, crashed, or
        // backing off. Say so once per change; authority re-enters cleanly when it returns.
        rt.claimed.clear();
        const line = part.claim.join(',');
        if (part.claim.length > 0 && rt.warnedUnsimulated !== line) {
          rt.warnedUnsimulated = line;
          log('warn', 'simpeer.cells_unsimulated', {
            region: r,
            unsimulated: line,
            note: 'the region peer is not up (starting, crashed, or in restart backoff)',
          });
        }
        continue;
      }
      rt.warnedUnsimulated = '';

      // THE DUMMY IS PLACED ONCE, THEN LEFT ALONE. It used to follow the first player's cell, and
      // every follow was a peer cell change: authority released and re-claimed around it, the
      // actors' AI packages reset by the teleport ("moving very slowly, everything is strange",
      // dev box 2026-09-23). Nothing needs it to follow: what the peer simulates is the anchor
      // list. A new peer is placed afresh.
      const stand = humans.find((p) => p.cellKey !== undefined && heldAnchors.has(p.cellKey)
        && parseExterior(p.cellKey) !== null && regionMap.regionOf(p.cellKey) === r);
      const place = stand
        ? { cellKey: stand.cellKey!, x: stand.pose?.x ?? 0, y: stand.pose?.y ?? 0, z: stand.pose?.z ?? 0 }
        : undefined;
      const placeNow = place !== undefined && rt.placedPeer !== peerPlayer.id;
      if (rt.senderPeer !== peerPlayer.id) { rt.sender.reset(); rt.senderPeer = peerPlayer.id; }
      // OT3-135: the engine rebuilds its grid only when the derived cell set changes, so a resend
      // of an unchanged list is pure traffic. Send on a membership change, a move past
      // ANCHOR_DRIFT_UNITS, the dummy placement, or the heartbeat (a peer that missed one converges).
      if (rt.sender.shouldSend({ anchors: part.anchors, interiors: part.interiors }, now, placeNow)) {
        if (placeNow) rt.placedPeer = peerPlayer.id;
        peerPlayer.peer.sendEvent('SimAnchors', { anchors: part.anchors, interiors: part.interiors, ...(placeNow ? { place } : {}) });
      }

      // AUTHORITY FOR EVERY CLAIMED CELL, on the owning region's peer. Diffed so epochs are stable.
      for (const gone of [...rt.claimed].filter((c) => !own.has(c))) {
        // OT3-501 HANDOVER: a cell that now belongs to ANOTHER live peer is entered by that peer
        // first, so the leave below hands it straight over (authority.ts handTo, epoch + 1, with
        // the snapshot just stored) instead of going dormant: a dormant moment tells every client
        // the holder is lost, and each drops all its puppets to local AI (actors.lua #295).
        const nextOwner = regionMap.regionOf(gone);
        const nextPeer = nextOwner !== r ? peerOfRegion(nextOwner) : undefined;
        if (nextPeer && nextPeer.id !== peerPlayer.id) world.authorityEnter(nextPeer, gone);
        world.authorityLeave(peerPlayer.id, gone, true);
        rt.claimed.delete(gone);
      }
      // OT3-288: a ring cell released when its anchor went idle and now claimed again gets its
      // record on the pass AFTER the claim (same reason as the ring below: SimAnchors only
      // requests the load). Dropped from the bookkeeping if it is released again first.
      for (const ck of [...rt.reclaim.keys()]) if (!own.has(ck)) rt.reclaim.delete(ck);
      for (const [ck, sent] of [...rt.reclaim]) {
        if (!sent) { world.sendCellState(peerPlayer, ck); rt.reclaim.delete(ck); releasedRing.delete(ck); }
      }
      for (const ck of part.claim) {
        if (!rt.claimed.has(ck) && releasedRing.has(ck)) rt.reclaim.set(ck, false);
        // Re-assert even a CLAIMED cell whose holder is no longer the peer: the peer's own
        // avatar cell change (handleCellChange) releases the cell it walked out of, and the
        // claimed-diff alone would never re-enter it. authorityEnter is idempotent.
        if (rt.claimed.has(ck) && world.holderOf(ck) === peerPlayer.id) continue;
        world.authorityEnter(peerPlayer, ck);
        rt.claimed.add(ck);
      }
      if (rt.claimed.size === 0) peerLoad.idle(r); // OT3-1063 finding 551: nothing to stream until the next claim

      // THE RING'S RECORD, ONE PASS LATE. From here on the peer hears every relay for the
      // exteriors around its anchors (worldstate hears), but what happened there BEFORE -- the
      // door opened an hour ago -- lives only in the cell doc. Sent on the pass AFTER a cell
      // joins the ring, not this one: SimAnchors only REQUESTS the grid change, a record that
      // lands first resolves no refs and is dropped. Re-sent only when a cell leaves the ring
      // and comes back.
      if (rt.ringPeer !== peerPlayer.id) { rt.ring.clear(); rt.ringPeer = peerPlayer.id; }
      const inRing = new Set<string>();
      for (const ck of part.claim) {
        const e = parseExterior(ck);
        if (!e) continue;
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const n = `${e.x + dx},${e.y + dy}`;
            if (!held.has(n)) inRing.add(n);
          }
        }
      }
      for (const ck of [...rt.ring.keys()]) if (!inRing.has(ck)) rt.ring.delete(ck);
      for (const ck of inRing) {
        const sent = rt.ring.get(ck);
        if (sent === undefined) rt.ring.set(ck, false);
        else if (!sent) { world.sendCellState(peerPlayer, ck); rt.ring.set(ck, true); }
      }

      // A COUNT, not a roll call (OT3-135): the line used to name every occupant and the whole
      // cell list, and grew with the player count on every change.
      const anchorLine = part.claim.join(',');
      if (anchorLine !== rt.lastAnchorCells) {
        rt.lastAnchorCells = anchorLine;
        noteAnchorsChanged(now); // the peer is about to load cells: no silence verdict for a while (383)
        log('info', 'simpeer.anchors', {
          world: worldId, region: r, exteriors: part.anchors.length, interiors: part.interiors.length,
          occupied: humans.filter((p) => regionMap.regionOf(p.cellKey!) === r).length,
          simulating: part.claim.length,
        });
      }
    }
    // OT3-500: who drives a NON-canonical avatar of whom (regions only; one region has none).
    if (regionMap.size > 1) pushAvatarCanonical(roster.humansInWorld());
    // OT3-501: ...and the character goes to the body that now counts (after the cluster step
    // and the claims above, so a grant made in this pass hands the avatars over in it too).
    if (regionMap.size > 1) syncAvatarPeers(roster.humansInWorld());
    // Finding 861: ANOTHER PEER TOOK THE CELLS OF A DEAD ONE. Only a joining peer told its players that the
    // world runs again; after a failover or a promoted spare nobody joins, and "the simulation is
    // restarting" stayed on their screens until they relogged (and with it the client's outage rules).
    for (const p of roster.humansInWorld()) if (p.simReadyTold === false && ctx.simReady?.(p.cellKey) === true) tellSimReady(p, true);
  };
  // Every 2 s (was 5): anchors are player positions, and a running player covers ~1000 u
  // between passes at 5 s -- the edge of the peer's processing range trailing the edge of
  // theirs. The pass is diffed (authority, ring, the log line), so a shorter one costs little.
  // OT3-164: the peer vetoes player damage on story actors (companion.lua, combat.lua); this
  // tells it who may. Every pass, not diffed: the peer maps playerId -> avatar on receipt and an
  // avatar spawned since the last one needs mapping. A few hundred bytes every 2 s.
  // OT3-525: a cell change re-derives the mover's row only (storylicence.ts).
  const licenceRows = new StoryLicenceRows({
    licence: (humans) => contentTable.storyLicence(humans),
    live: (id) => { const p = roster.get(id); return p !== undefined && p.inWorld && p.system !== true && !p.bot; },
  });
  const pushStoryLicence = (mover?: Player): void => {
    if (contentTable.storyActors.size === 0) return;
    const human = (p: Player) => ({ id: p.id, journal: playerStore.getCached(p.charId)?.journal ?? {} });
    // Per character (OT3-51): only the character's own journal licenses it.
    const licence = mover !== undefined && mover.system !== true
      ? licenceRows.moved(mover.inWorld && !mover.bot ? human(mover) : undefined)
      : licenceRows.full(roster.humansInWorld().filter((p) => !p.bot).map(human));
    // OT3-644: `open` = the peer forks an unlicensed blow on a story actor instead of sparing it.
    const body = config.phases.storyUnlicensedFork ? { ...licence, open: true } : licence;
    for (const peer of allPeersImpl()) peer.peer.sendEvent('StoryLicense', body);
  };
  // OT3-1063 finding 620: WHO IS CALM TOWARD WHOM. The calms dialogue-started scripts gave each
  // character on actors far from the talk (PlayerDoc.calms), as a whole table, to every peer that
  // does not hold it yet. A party shares them: a friend walks in with the player who has the pass
  // (DECISIONS-V2 finding 056); anybody else is met as the content says.
  const calmsSent = new WeakMap<Player, string>();
  const pushCalms = (): void => {
    const calms: { id: number; fight: Record<string, number> }[] = [];
    for (const p of roster.humansInWorld()) {
      if (p.bot) continue;
      const mates = social.partyMembers(p.accountKey).map((acct) => roster.activeForAccount(acct)?.charId);
      const fight: Record<string, number> = {};
      for (const charId of new Set([p.charId, ...mates])) {
        const own = charId === undefined ? undefined : playerStore.getCached(charId)?.calms;
        for (const [rec, v] of Object.entries(own ?? {})) fight[rec] = Math.min(fight[rec] ?? 100, v);
      }
      // Finding 982: a vampire clan's anger is not shared with the party.
      for (const script of clansAgainst(playerStore.getCached(p.charId)?.journal)) fight[script] = 100;
      if (Object.keys(fight).length > 0) calms.push({ id: p.id, fight });
    }
    const sig = JSON.stringify(calms);
    for (const peer of allPeersImpl()) {
      if ((calmsSent.get(peer) ?? '[]') === sig) continue;
      calmsSent.set(peer, sig);
      peer.peer.sendEvent('AvatarCalms', { calms });
    }
    // Finding 1434: and each page its own row (its engine asks who near the player is an enemy: rest, travel).
    for (const p of roster.humansInWorld()) {
      if (p.bot) continue;
      const own = calms.filter((c) => c.id === p.id), sigOwn = JSON.stringify(own);
      if ((calmsSent.get(p) ?? '[]') === sigOwn) continue;
      calmsSent.set(p, sigOwn);
      p.peer.sendEvent('AvatarCalms', { calms: own });
    }
  };
  world.ownCalm = (p, recordId, fight) => { // finding 1444
    if (playerStore.getCached(p.charId)?.calms?.[recordId] !== fight) {
      playerStore.update(p.charId, (doc) => { if (fight === undefined) delete doc.calms?.[recordId]; else (doc.calms ??= {})[recordId] = fight; }, 'soon');
    }
    pushCalms(); // now: his fight is stopped behind it, and he must not begin another in between
    const mates = new Set(social.partyMembers(p.accountKey).map((acct) => roster.activeForAccount(acct)?.id));
    return roster.humansInWorld().filter((q) => q.id === p.id || mates.has(q.id));
  };
  // ONE PvP RULE ON THE PEER TOO (pvp-pairs.ts): the plugin's answer for every ordered pair of
  // players in view of each other, the whole table each push, so a restarted or new peer is
  // current within 2 s.
  const pvpTable = new PvpPairsTable();
  const ownPairs = new OwnPairs<Player>();
  const pvpRuleNow = pvpRule({
    hit: (a, v) => {
      const ap = roster.get(a);
      return ap !== undefined && hooks.playerHit({ id: ap.id, name: ap.name, rank: ap.rank }, v, PVP_POLICY_EVENT);
    },
    untouchable,
    // A busy edge pushes the table at once (BusyFlags.notify above).
    shielded: (id) => busy.pvpShielded(id),
    // Exactly what the pvp builtin reads through the PluginApi.
    cellOf: (id) => api.cellOfPlayer!(id),
    levelOf: (id) => api.levelOfPlayer!(id),
    partyOf: (id) => api.partyIdOf!(id),
    consentKey: (id) => pvpConsent.stateKey(id),
    rules: () => [config.rules.pvp, config.rules.duels, config.rules.pvpZone, config.rules.safeCells, config.presence?.pvpShield],
  });
  // OT3-525: the table is kept and re-asked only where an input moved -- valid while the pvp
  // builtin (whose inputs pvpRule names) is the only plugin answering onPlayerHit. Any other
  // answerer: the whole table every push, as before.
  const pvpIncremental = hooks.answering('onPlayerHit').every((n) => n === 'pvp');
  const PVP_RECONCILE_SLICES = 30; // the 2 s pass re-checks every victim from scratch once a minute
  pushPvpPairsImpl = (mover?: Player, pass?: boolean): void => {
    // OT3-509: only pairs that can SEE each other (the 3x3): every ordered pair in the world was a
    // plugin call, 250,000 per push at 500 players, pushed on every cell change -- the module 08
    // gate bot measured the loop stopped for seconds. A pair out of view cannot trade blows, the
    // peer refuses an unlisted pair (default deny), and the cell change that brings two players
    // into view pushes the table at once (ctx.onPeerJoined).
    const nearOf = (id: number): number[] => {
      const p = roster.get(id), out: number[] = [];
      if (p?.cellKey !== undefined) roster.interest.near(p.cellKey, (q) => { if (q.system !== true) out.push(q.id); });
      return out;
    };
    const { allow, sigOf } = pvpRuleNow;
    const ids = (): number[] => roster.humansInWorld().map((p) => p.id);
    let body;
    if (mover !== undefined && mover.inWorld && mover.system !== true) {
      // OT3-525: a human's cell change re-asks only the mover's pairs.
      body = pvpTable.moved(mover.id, allow, nearOf, (id) => { const p = roster.get(id); return p !== undefined && p.inWorld && p.system !== true; },
        pvpIncremental ? sigOf : undefined);
    } else if (pvpIncremental) {
      // The 2 s pass, a hello, duel / flag / busy edges: the pairs of whoever's inputs changed.
      body = pvpTable.sync(ids(), allow, nearOf, sigOf, pvpRuleNow.global(), pass === true ? PVP_RECONCILE_SLICES : 0);
      if (pvpTable.lastDrift.length > 0) {
        metrics.pvpPairsDrift.inc({}, pvpTable.lastDrift.length);
        log('warn', 'pvp.pairs_drift', { pairs: pvpTable.lastDrift.length, sample: pvpTable.lastDrift.slice(0, 5) });
      }
    } else {
      body = pvpTable.full(ids(), allow, nearOf);
    }
    // OT3-1063 (finding 018): and who is in which party (a friend's stray blow on a companion).
    body = { ...body, pt: partyTable(ids(), (id) => api.partyIdOf!(id)) };
    for (const peer of allPeersImpl()) peer.peer.sendEvent('PvpPairs', body);
    for (const [p, own] of ownPairs.changed(roster.humansInWorld(), body)) p.peer.sendEvent('PvpPairs', own); // finding 977
  };
  // Finding 1919 (core/lines.ts): whose slow line the simulators forgive. The whole table each pass, so a restarted one has
  // it within 2 s; an empty one is said once.
  let linesSaid = false;
  const pushLines = (): void => {
    const l = forgivenLines(roster.humansInWorld(), config.rules.forgivenLineMs ?? 0);
    const any = Object.keys(l).length > 0;
    if (any || linesSaid) for (const peer of allPeersImpl()) peer.peer.sendEvent('PlayerLines', { l });
    linesSaid = any;
  };
  // OT3-278: [limits] afkKickMin (0 = off). Staff (rank > 0), the peer and bots are exempt.
  const afkSweep = (): void => {
    const min = config.limits.afkKickMin;
    if (!(min > 0)) return;
    const now = Date.now();
    for (const p of roster.inWorld()) {
      if (p.system || p.bot || p.rank > 0) continue;
      let last = Math.max(p.lastInputAt ?? 0, p.lastActivityAt ?? 0, p.joinedWorldAt ?? now);
      // integration (OT3-278 social x presence): ONE AFK RULE. A player the presence rule calls
      // AFK (busy.ts isAfk: in a window or a hidden tab with nothing a person does for
      // [presence] afkMin; claim renewals and a hidden tab's stuck-key input are not activity)
      // has been idle since that quiet stretch began, whatever frames their client still sends.
      const afk = busy.isAfk(p.id);
      last = busy.idleFrom(p.id, last);
      if (now - last > min * 60_000) {
        log('info', 'conn.afk_kick', { id: p.id, name: p.name, idleMin: Math.round((now - last) / 60_000), ...(afk ? { afk: true } : {}) });
        p.peer.disconnect('KICKED', `Disconnected after ${min} minutes idle. Log in again any time.`);
      }
    }
  };
  const simPeerTick = guardedInterval('two_seconds', beat({ // finding 706: a throw in one pass is not the end of the world
    party: () => refreshParty(), waiting: () => { quests.saveWaiting(waitingFile); }, phases: () => { syncPhases(); }, simPeer: () => simPeerPass(), storyLicence: () => pushStoryLicence(),
    calms: () => pushCalms(), partyUpdates: () => { social.pushPartyUpdates(); }, pvpPairs: () => pushPvpPairs(undefined, true), lines: () => pushLines(),
    casts: () => { for (const p of roster.humansInWorld()) castCheck.sweep(p); },
    progress: () => { for (const p of roster.humansInWorld()) progressCheck.sweep(p); },
    awayLeads: () => { social.sweepAwayLeads(); }, mutes: () => { social.sweepMutes(); }, afk: () => afkSweep(), titles: () => { titles.tick(); }, factionChannels: () => { factionChannels.tick(); },
    busy: () => { busy.sweep((id) => roster.get(id)); }, variants: () => { forks.readHealth(); world.sweepVariants(); }, privateSpawns: () => { world.sweepPrivateSpawns(); },
    escorts: () => { escorts.sweep(); }, walkTold: () => { walkTold.sweep(); }, forks: () => { forks.sweep(); world.walkQueue.sweep(); walkOrders.sweep(); world.sweepOrders(); quests.settleGreetings(); }, calledOut: () => { calledOut.sweep(); pushQuestFoes(); if (config.sharing.scriptClasses) leftDead.sweep(); }, respawnDead: () => { respawnDead.sweep(); stagesBack.sweep(); }, skyFall: () => skyFall.sweep(),
  }, ['simPeer']), 2_000);
  // A peer finishing its hello should not wait up to a full tick to be put to work —
  // that is 5s of the player holding a loading screen for no reason.
  ctx.onPeerJoined = (mover?: Player) => { if (mover) { escorts.returned(mover.charId); forks.returned(mover.charId); } /* findings 741, 772 */ refreshParty(mover); syncPhases(mover); pushCalms(); /* finding 3860 */ simPeerPass(); pushStoryLicence(mover); pushPvpPairs(mover); if (mover) world.ordersArrived(mover); }; // OT3-164: the actor list at once
  // Finding 2600: a death the simulator saw and no page told is the normal death now, once.
  ctx.tellUntoldDeath = (p) => deathWait.tellUntold(p, downed?.isDowned(p.id) === true, () => stateCtx.onPlayerDeath(p));
  // The joiner's row goes out at once, not at the next beat: the world it may have left a
  // session in evicts that session on ITS next beat, and the write is what it keys on.
  ctx.onPlayerJoined = (p) => {
    if (!p.system) deathWait.onJoin(p); // OT3-1076: a death being waited out goes on with the time left
    if (p.system || p.bot) return;
    pushStoryLicence(); // OT3-164: map the joiner before their first swing, not up to 2 s later
    pushCalms(); // finding 3860: whom they have calmed, before anybody there has looked at them
    markPlayed();
    // OT3-337: quest loot owed from a body while they were away, once their world has loaded.
    guardedTimeout('quest_loot_owed', () => { if (p.inWorld) questLoot.settle(p.charId); }, 10_000).unref();
    guardedTimeout('mail_waiting', () => { if (p.inWorld) mail.onJoin(p); }, 8_000).unref(); // OT3-650: letters waiting
    try { socialStore.setPresence(p.accountKey, presenceWorld, p.name, p.cellKey, false, Date.now(), 'public', p.charId); }
    catch (err) { log('warn', 'presence.join_write_failed', { error: String(err) }); }
  };
  simPeerTick.unref();
  // Finding 1639: the simulator's own log file is held to a size.
  const peerLogTick = guardedInterval('peer_log', () => config.simPeer.enabled && config.simPeer.configDir
    ? trimPeerLog(join(config.simPeer.configDir, 'openmw.log')) : undefined, 30_000);
  peerLogTick.unref();
  // OT3-278: WHEN THE PEER DIES. simHealth turns "is a peer in the world" + the supervisor's
  // disabled state into refusals, the grace-period eviction, the last-resort exit and the
  // status/metrics (core/simhealth.ts). Judged only where a peer is expected, so the peerless
  // test host and the soak server (simPeer.enabled = false) are never refused.
  const simHealth = new SimHealth({
    expected: () => config.simPeer.enabled && ctx.gameDataOk === true,
    refuseJoinsAfterMs: Math.max(0, config.simPeer.refuseJoinsAfterSec ?? 120) * 1000,
    outageGraceMs: Math.max(0, config.simPeer.outageGraceSec ?? 300) * 1000,
    exitAfterMs: Math.max(0, config.simPeer.exitAfterUnsimulatedSec ?? 3600) * 1000,
    alertAfterMs: Math.max(0, config.simPeer.alertAfterRecoveringSec ?? 600) * 1000, // OT3-301
  });
  const feedSimHealth = (): void => simHealth.update(
    roster.inWorld().some((p) => p.system === true && !isSpareKey(simPeers.keyOfAccount(p.name))),
    simPeers.disabledState);
  simHealthImpl = simHealth;
  // OT3-301: ONE REGION'S PEER DOWN. With [[simPeer.regions]] each region is judged too, the
  // same way, on "needed (a held cell) and no peer serving it": its players see the region's
  // SimReady false (the same "simulation is restarting" banner), client claims in its unheld
  // cells are held, entering the world there is refused retryably, and past outageGraceSec its
  // players (only) go to the reconnect screen ([simPeer].regionOutageAction = "keep" leaves
  // them). A warm spare, when ready, is promoted into the region at once (simPeerPass), which
  // ends the outage before any of this matters. One region = no per-region instance: the world-
  // level one above is the whole story, exactly as before.
  if (regionMap.size > 1) {
    for (const r of regionMap.ids) regionHealth.set(r, new SimHealth({
      expected: () => config.simPeer.enabled && ctx.gameDataOk === true,
      refuseJoinsAfterMs: Math.max(0, config.simPeer.refuseJoinsAfterSec ?? 120) * 1000,
      outageGraceMs: config.simPeer.regionOutageAction === 'keep' ? 0 : Math.max(0, config.simPeer.outageGraceSec ?? 300) * 1000,
      exitAfterMs: 0, // one region down never restarts the world process
      alertAfterMs: Math.max(0, config.simPeer.alertAfterRecoveringSec ?? 600) * 1000,
      region: r,
    }));
  }
  // An outage, once begun, is ended only by a peer: a region its evicted players have left is
  // still down (and still refuses their re-entry) until the restarted peer is in.
  simRegionsImpl = () => (regionHealth.size === 0 ? null
    : Object.fromEntries([...regionHealth].map(([r, h]) => [r, h.snapshot()])));
  const feedRegionHealth = (): void => {
    for (const [r, h] of regionHealth) h.update(regionHasPeer(r) || (!regionNeeded.has(r) && !h.inOutage), simPeers.disabledState);
  };
  world.simOutage = (cellKey) => simHealth.inOutage || regionInOutage(regionMap.regionOf(cellKey));
  ctx.restartRefusal = () => restartCountdown.refusal();
  // OT3-503: a session leased to another layer is redirected there when the gateway routes
  // that layer (slice 3), refused when it does not.
  if (layerGuard) {
    ctx.layerAdmit = (accountKey) => {
      const layer = layerGuard.admit(accountKey);
      if (layer === undefined) return undefined;
      return isRoutedLayer(layer) ? { layer, wsPath: `/w/${layer}` } : { layer };
    };
  }
  // OT3-278 (tables): never silently run a shared world on tables built for another world.
  ctx.tablesRefusal = () => {
    if (!config.phases.requireMatchingTables || contentTable.stampProblems.length === 0) return undefined;
    return 'This world is closed for maintenance: its quest tables do not match its game files. '
      + 'The operator has been told (log content_table.stamp_mismatch); please try again later.';
  };
  ctx.simHealth = {
    refusal: (cellKey) => {
      feedSimHealth();
      const whole = simHealth.refusal();
      if (whole !== undefined || cellKey === undefined || regionHealth.size === 0) return whole;
      feedRegionHealth();
      return regionHealth.get(regionMap.regionOf(cellKey))?.refusal();
    },
    noteRefused: (ip) => { metrics.simOutageRefused.inc({}); simHealth.noteRefused(ip); },
  };
  // OT3-308: THE ADMISSION VALVE (core/simadmit.ts; off unless [simPeer] admitHeldCellsPerPeer or
  // admitMinSimReal is set). An entry that would make a busy peer load a new grid waits in the
  // client's SERVER_FULL redial loop; an entry into a cell already held always gets in.
  const simAdmission = new SimAdmission({
    windowMs: SIM_ADMIT_DEFAULTS.windowMs, // read at each entry: /live admitCells (finding 2152)
    get heldCellsPerPeer() { return config.simPeer.admitHeldCellsPerPeer ?? 0; },
    get minSimReal() { return config.simPeer.admitMinSimReal ?? 0; },
  });
  let lastAdmitLog = 0;
  // OT3-501: the valve admits an entry into an unheld cell because SOME slot has room, so the
  // new patch must go to such a slot (it went by neighbour affinity, onto the busy one next door).
  if (cluster && simAdmission.enabled) cluster.busy = (slot) => simAdmission.busyRegions().includes(slot);
  // OT3-705: the scheduler places and relieves by the valve's own unit (held cells per slot).
  if (cluster) cluster.cellBudget = Math.max(0, config.simPeer.admitHeldCellsPerPeer ?? 0);
  if (simAdmission.enabled) {
    ctx.simAdmit = (cellKey, rank, who) => {
      const now = Date.now();
      const live = regionMap.ids.filter((r) => regionHasPeer(r));
      // A static region map knows the cell's region without side effects, and so does a cluster
      // map for a patch it has already assigned: that slot is the one the entry loads (OT3-501).
      // A patch nobody owns yet goes to a slot with room (ClusterMap.busy below): judge them all.
      const ownerOf = (ck: string): string | undefined =>
        cluster ? cluster.ownerOfCluster(cluster.clusterOf(ck)) : regionMap.regionOf(ck);
      // OT3-704: held = the peer's claims PLUS the footprint of every player already standing in
      // the world (core/simadmit.ts projectHeld). The claims alone follow the anchor pass (1.5 s
      // past a join) and the peer's load, so a burst of entries was judged against an empty
      // world. Bots are left out exactly as simPeerPass leaves them out (no anchor, no grid). A
      // player admitted at Ready whose client has not placed itself yet (it is still loading)
      // counts at the saved cell Ready judged, so a burst of returning players is held too.
      const projected = projectHeld(
        new Map(live.map((r) => [r, rtOf(r).claimed] as const)),
        roster.humansInWorld().filter((p) => !p.bot)
          .map((p) => p.cellKey ?? playerStore.getCached(p.charId)?.position?.cellKey)
          .filter((ck): ck is string => ck !== undefined),
        ownerOf,
      );
      const loads = live.map((region) => {
        const rec = peerLoad.recent(region, now, SIM_ADMIT_DEFAULTS.windowMs);
        return { region, heldCells: projected.get(region)?.size ?? 0, ...(rec ? { recent: { frames: rec.frames, simReal: rec.simReal } } : {}) };
      });
      const region = cellKey === undefined ? undefined : ownerOf(cellKey);
      // An entry into a cell already held or covered by someone standing there costs an avatar,
      // not a grid; a chargen room is never simulated by the peer (footprint is empty).
      const held = cellKey !== undefined && (world.holderOf(cellKey) !== undefined || footprint(cellKey).length === 0
        || [...projected.values()].some((cells) => cells.has(cellKey)));
      // OT3-705: with a cluster an entry is judged against EVERY slot: it is queued only when no
      // slot has room. A patch on a full slot is either cold (place() re-homes it to a slot with
      // room) or warm, and then the scheduler's relief moves a cluster off that slot in a pass.
      const v = simAdmission.admit({
        cellKey, rank, loads, held,
        ...(!cluster && region !== undefined && live.includes(region) ? { region } : {}),
      });
      const back = !v.ok && who !== undefined && (now < insideUntil && wereInside.has(who.charId) || insideBefore.fromBefore(who.charId, now));
      const late = !v.ok && !back && who !== undefined && valveWaiters.letIn(who.charId, (config.simPeer.admitMaxWaitMin ?? 0) * 60_000, now);
      if (v.ok || back || late) {
        if (back) log('info', 'sim.valve_back', { player: who!.name, cellKey: cellKey ?? null });
        const waited = who === undefined ? undefined : valveWaiters.entered(who.charId, now);
        if (waited !== undefined) log('info', 'sim.valve_in', { player: who!.name, cellKey: cellKey ?? null, waitedSec: Math.round(waited / 1000), why: late ? 'max_wait' : 'room' });
        // Counted at once, so the next entry of a burst (before any pass) sees this one.
        if (cluster && cellKey !== undefined) cluster.place(cellKey);
        return undefined;
      }
      metrics.simBusyRefused.inc({ why: v.why });
      if (who !== undefined && valveWaiters.refused(who.charId, who.name, cellKey, now)) log('info', 'sim.valve_waits', { player: who.name, cellKey: cellKey ?? null, why: v.why });
      if (now - lastAdmitLog >= 60_000) {
        lastAdmitLog = now;
        log('warn', 'sim.busy_refused', { region: v.region, why: v.why, cellKey: cellKey ?? null,
          waiting: valveWaiters.list(now).length, longestSec: valveWaiters.list(now)[0]?.waitedSec ?? 0, busy: simAdmission.busyRegions(), loads: loads.map((l) => ({ r: l.region, cells: l.heldCells, sr: l.recent?.simReal ?? null })) });
      }
      return v.detail;
    };
  }
  // OT3-301: ALIVE BUT FAR TOO SLOW (opt-in, [simPeer] slowRestart; core/slowpeer.ts). Only a
  // peer this supervisor runs for a region is judged (the harness's or an operator's own is not
  // ours to kill), and never during an outage or a disabled supervisor: then the peer is the
  // recovery, not the problem. The stop is the silent-peer restart's clean stop: a spare is
  // promoted at once if one is ready, otherwise the region cold-starts after the usual backoff.
  // Finding 1038: how fast each simulator ran in the last window; one that holds nothing slows nobody down.
  const simSpeeds = (now = Date.now()): RegionSpeed[] => simHealth.inOutage ? [] : regionMap.ids.map((region) => {
    const peer = peerOfRegion(region), recent = peerLoad.recent(region, now, HOLD_WINDOW_MS);
    return { region, ...(peer ? { peerId: peer.id } : {}), ...(recent && rtOf(region).claimed.size > 0 ? { recent } : {}) };
  });
  // Finding 1817: the world's speed, its players and this loop, once a minute in the log.
  const stopMinuteLine = startMinuteLine(() => ({ players: roster.humanCount, waiting: ctx.worldLine.waiting(), valve: valveWaiters.list(Date.now()).map((w) => w.waitedSec),
    simReal: simSpeeds().flatMap((r) => (r.recent ? [r.recent.simReal] : [])) }));
  const simHoldTick = config.server.holdJoinsSimReal > 0
    ? guardedInterval('sim.hold', () => simHold.look(simSpeeds(), roster.humanCount, ctx.worldLine.waiting()), HOLD_WINDOW_MS) : undefined;
  (simHoldTick as { unref?: () => void } | undefined)?.unref?.();
  const slowPeers = new SlowPeerPolicy({
    enabled: config.simPeer.slowRestart === true,
    simRealBelow: config.simPeer.slowRestartSimRealBelow ?? 0.1,
    frameP99AboveMs: config.simPeer.slowRestartFrameP99Ms ?? 2000,
    forMs: Math.max(0, config.simPeer.slowRestartAfterSec ?? 180) * 1000,
    startGraceMs: Math.max(0, config.simPeer.slowRestartStartGraceSec ?? 300) * 1000,
    minGapMs: Math.max(0, config.simPeer.slowRestartMinGapSec ?? 1800) * 1000,
  });
  const checkSlowPeers = (): void => {
    if (config.simPeer.slowRestart !== true) return;
    const judged = !simHealth.inOutage && simPeers.disabledState === undefined;
    for (const r of regionMap.ids) {
      const mine = judged && simPeers.has(r)
        ? roster.inWorld().find((p) => p.system === true && simPeers.keyOfAccount(p.name) === r) : undefined;
      const v = slowPeers.observe(r, mine?.id, mine ? peerLoad.recent(r, Date.now(), SLOW_RECENT_MS) : undefined);
      if (v.act === 'none') continue;
      const fields = { region: r, simReal: Math.round(v.load.simReal * 1000) / 1000, frameP99Ms: v.load.p99Ms,
        frames: v.load.frames, slowForMs: v.slowForMs };
      if (v.act === 'capped') { log('warn', 'simpeer.slow_restart_capped', { ...fields, nextInMs: v.nextInMs }); continue; }
      log('error', 'simpeer.restart_slow', fields);
      metrics.simPeerSlowRestarts.inc({ region: r });
      peerLoad.reset(r);
      simPeers.stop(r);
    }
  };
  // Finding 568: each alone, so that a throw in one never keeps the players of a dead simulator in a frozen world.
  const simHealthTick = guardedInterval('sim_health', beat({ simHealth: feedSimHealth, regionHealth: feedRegionHealth, slowPeers: checkSlowPeers, outage: () => {
    for (const [r, h] of regionHealth) {
      if (!h.takeEviction()) continue;
      const inside = roster.humansInWorld().filter((p) => p.cellKey !== undefined && regionMap.regionOf(p.cellKey) === r);
      log('error', 'sim.outage_evict', { region: r, players: inside.length, unsimulatedMs: h.unsimulatedMs() });
      for (const p of inside) p.peer.disconnect('SHUTDOWN', h.refusal() ?? 'this part of the world is recovering', { recovering: true });
    }
    if (simHealth.takeEviction()) {
      // Past the grace: the reconnect screen beats standing in a frozen world. SHUTDOWN parks a
      // resume ticket (cleanup), the client's ladder redials, and the refusal above keeps it
      // waiting until the world is simulated again -- then it rejoins in place.
      const inside = roster.humansInWorld();
      log('error', 'sim.outage_evict', { players: inside.length, unsimulatedMs: simHealth.unsimulatedMs() });
      for (const p of inside) p.peer.disconnect('SHUTDOWN', simHealth.refusal() ?? 'the world is recovering', { recovering: true });
    }
    if (simHealth.takeExit()) {
      // Last resort: the same graceful path SIGTERM takes (flush, SHUTDOWN to everyone). The
      // gateway starts the world fresh on the next dial; the timer restarts with the process,
      // so this fires at most once per exitAfterUnsimulatedSec.
      log('error', 'sim.outage_exit', { unsimulatedMs: simHealth.unsimulatedMs(), reason: simPeers.disabledReason ?? null });
      if (opts.onSimOutageExit) opts.onSimOutageExit(); else process.kill(process.pid, 'SIGTERM');
    }
  } }, ['simHealth', 'outage']), 2_000);
  simHealthTick.unref();
  feedSimHealth();
  metrics.simPeerRunning.addCollector(() => simPeers.running);
  unhooks.push(
    metrics.worldSimulated.addCollector(() => (simHealth.state === 'up' || simHealth.state === 'off' ? 1 : 0)),
    metrics.worldUnsimulatedSec.addCollector(() => Math.round(simHealth.unsimulatedMs() / 1000)),
    metrics.simPeerDisabled.addCollector(() => (simPeers.disabledState ? 1 : 0)),
    metrics.regionUnsimulatedSec.addCollector(() => [...regionHealth].map(([region, h]) => ({ labels: { region }, value: Math.round(h.unsimulatedMs() / 1000) }))),
  );
  // OT3-379: money supply and wealth distribution, pulled from the character docs at scrape.
  unhooks.push(
    metrics.goldSupply.addCollector(() => wealthSummary(playerStore.goldBalances()).total),
    metrics.goldHolders.addCollector(() => wealthSummary(playerStore.goldBalances()).holders),
    metrics.goldWealth.addCollector(() => {
      const w = wealthSummary(playerStore.goldBalances());
      return [{ labels: { q: 'p50' }, value: w.p50 }, { labels: { q: 'p90' }, value: w.p90 }, { labels: { q: 'p99' }, value: w.p99 }, { labels: { q: 'max' }, value: w.max }];
    }),
  );
  const unhookRegionMetrics = [
    metrics.opQueueDepth.addCollector(() => world.queueDepth),
    metrics.sessionsInRegion.addCollector(() => {
      const n = new Map<string, number>(regionMap.ids.map((r) => [r, 0]));
      for (const p of roster.humansInWorld()) {
        const r = regionMap.regionOf(p.cellKey ?? '');
        n.set(r, (n.get(r) ?? 0) + 1);
      }
      return [...n].map(([region, value]) => ({ labels: { region }, value }));
    }),
    metrics.peerUp.addCollector(() => regionMap.ids.map((region) => ({ labels: { region }, value: peerOfRegion(region) ? 1 : 0 }))),
    metrics.peerHeldCells.addCollector(() => regionMap.ids.map((region) => ({ labels: { region }, value: rtOf(region).claimed.size }))),
    metrics.peerFrameMs.addCollector(() => regionMap.ids.flatMap((region) => {
      const s = peerLoad.sample(region);
      return s ? [{ labels: { region, quantile: '0.5' }, value: s.p50 }, { labels: { region, quantile: '0.99' }, value: s.p99 }] : [];
    })),
    metrics.peerSimReal.addCollector(() => regionMap.ids.flatMap((region) => {
      const s = peerLoad.sample(region);
      return s ? [{ labels: { region }, value: s.simReal }] : [];
    })),
    metrics.peerActiveActors.addCollector(() => regionMap.ids.flatMap((region) => {
      const s = peerLoad.sample(region);
      return s ? [{ labels: { region }, value: s.actors }] : [];
    })),
  ];
  // OT3-275: the phase budget, per region (phase/budget.ts).
  const phaseStats = () => phaseBudget.stats(regionMap.ids);
  unhookRegionMetrics.push(
    metrics.phaseActive.addCollector(() => phaseStats().map((s) => ({ labels: { region: s.region }, value: s.active }))),
    metrics.phaseMaxPerCell.addCollector(() => phaseStats().map((s) => ({ labels: { region: s.region }, value: s.maxPerCell }))),
    metrics.phaseMaxDemandPerCell.addCollector(() => phaseStats().map((s) => ({ labels: { region: s.region }, value: s.maxDemandPerCell }))),
    metrics.phaseCellsOverAlert.addCollector(() => phaseStats().map((s) => ({ labels: { region: s.region }, value: s.overAlert }))),
    metrics.phaseCappedPlayers.addCollector(() => phaseStats().map((s) => ({ labels: { region: s.region }, value: s.cappedPlayers }))),
    metrics.phaseFactsMax.addCollector(() => phases.maxFactsPerCharacter),
    metrics.phaseGhostPlayers.addCollector(() => world.ghosts.stats().ghostPlayers), // OT3-274
    metrics.phaseGhostTargets.addCollector(() => world.ghosts.stats().ghostTargets),
    metrics.phaseGhostTargetsMaxPerViewer.addCollector(() => world.ghosts.stats().maxTargetsPerViewer),
    metrics.phaseGhostEngagements.addCollector(() => world.ghosts.stats().engaged),
  );
  unhooks.push(...unhookRegionMetrics);
  // A WEDGED PEER IS RESTARTED, NOT JUST LOGGED (backlog 324). Its reader thread still pongs,
  // so the socket never drops and every cell it holds stays frozen for ever; when authority
  // sees all its actor-bearing cells silent, stop it -- the exit is a crash to the supervisor
  // and the ordinary ensure() pass respawns it after the backoff. An unmanaged peer (the
  // harness's own) is not ours to kill.
  setOnSilentPeer((holderId, cells) => {
    // OT3-205: only the SILENT region's peer is restarted; the others keep simulating.
    const region = simPeers.keyOfAccount(roster.get(holderId)?.name ?? '');
    if (region === undefined || !regionMap.ids.includes(region)) return;
    log('error', 'simpeer.restart_silent', { holderId, region, cells: cells.length });
    simPeers.stop(region);
  });

  // OT3-37: ROLLING RESTART, PER REGION PEER. Each running region peer is stopped (the same
  // clean stop the silent-peer restart uses), and the next is not touched until the authority
  // pass has brought a NEW peer up for that region (a promoted warm spare, or a fresh start).
  // The world process, and every other region, keeps running throughout. A region that does
  // not come back halts the roll rather than taking the rest down with it.
  regionOfImpl = (cellKey) => regionMap.regionOf(cellKey);
  peerHealthImpl = () => {
    const sys = roster.inWorld().filter((pp) => pp.system === true);
    const rows = regionMap.ids.map((region) => {
      const holder = sys.find((pp) => simPeers.keyOfAccount(pp.name) === region)
        ?? (region === regionMap.defaultId ? lastPeerOfRegion.get(region) !== undefined
          ? sys.find((pp) => pp.id === lastPeerOfRegion.get(region)) : undefined : undefined);
      const load = peerLoad.sample(region);
      return {
        region,
        running: simPeers.has(region),
        holderId: holder?.id ?? null,
        heldCells: rtOf(region).claimed.size,
        frameP50: load ? Math.round(load.p50) : null,
        frameP99: load ? Math.round(load.p99) : null,
        simReal: load ? Math.round(load.simReal * 100) / 100 : null,
        actors: load?.actors ?? null,
      };
    });
    return [...rows, ...spareKeys().map((k) => ({ region: k, running: simPeers.has(k), holderId: null,
      heldCells: 0, frameP50: null, frameP99: null, simReal: null, actors: null, spare: true }))];
  };
  let peerRolling = false;
  peerRollImpl = () => {
    if (peerRolling) return 'busy';
    const regions = regionMap.ids.filter((r) => simPeers.has(r));
    peerRolling = true;
    const sysOf = (r: string): Player | undefined => roster.inWorld()
      .find((pp) => pp.system === true && simPeers.keyOfAccount(pp.name) === r);
    const wait = (ms: number): Promise<void> => new Promise((res) => { setTimeout(res, ms).unref(); });
    void (async () => {
      const restarted: string[] = [];
      for (const r of regions) {
        const old = sysOf(r)?.id;
        log('info', 'simpeer.rolling_restart', { region: r });
        simPeers.stop(r);
        const deadline = Date.now() + config.simPeer.startTimeoutMs + 30_000;
        let back = false;
        while (Date.now() < deadline && !closed) {
          await wait(500);
          const now = sysOf(r);
          if (now && now.id !== old) { back = true; break; }
        }
        if (!back) {
          log('error', 'simpeer.rolling_restart_halted', { region: r, restarted: restarted.length });
          break;
        }
        restarted.push(r);
      }
      log('info', 'simpeer.rolling_restart_done', { restarted: restarted.join(','), of: regions.length });
    })().finally(() => { peerRolling = false; });
    return regions;
  };

  const ipTracker = new IpConnTracker(config.limits.maxConnsPerIp);
  const connections = new Set<Connection>();
  // Same shape as the roster gauge: summed from the live sockets at scrape time, so a
  // teardown path can never strand it.
  const unhookBufferedGauge = metrics.outboundBuffered.addCollector(() => {
    let total = 0;
    for (const c of connections) total += c.bufferedBytes;
    return total;
  });

  const wss = attachWss(httpServer, config.limits.maxMsgBytes, (ws, ip) => {
    // M8: an IP ban is refused at accept — the cheapest possible answer, before any
    // parsing, argon2 work or roster slot is spent on the connection.
    const ipBan = bans.isIpBanned(ip);
    if (ipBan) {
      log('info', 'conn.ip_banned', { ip });
      metrics.connRefused.inc({ reason: 'ip_banned' });
      if (ws.readyState === WebSocket.OPEN) ws.send(disconnectMsg('BANNED', banDetail(`This internet address is banned: ${banWords(ipBan)}`, config.moderation.appealContact)));
      ws.close(1008, 'BANNED');
      return;
    }
    if (!ipTracker.acquire(ip)) {
      log('info', 'conn.ip_cap_refused', { ip });
      metrics.connRefused.inc({ reason: 'ip_cap' });
      // IP_CAP, not RATE: RATE is terminal on the client (a flood is not re-litigated by a
      // retry), but for a player this is almost always their own dying socket after a wifi
      // blip still counting against the address for a few seconds. The client retries this one.
      if (ws.readyState === WebSocket.OPEN) ws.send(disconnectMsg('IP_CAP', 'too many connections from your address'));
      ws.close(1008, 'IP_CAP');
      return;
    }
    // Setup mode: the admin surface is up so the operator can finish configuring, but there
    // is no world to join yet. Saying so beats a connection that appears to work and then
    // drops a player into cells nothing can simulate.
    if (setupMode) {
      log('info', 'conn.setup_mode_refused', { ip });
      metrics.connRefused.inc({ reason: 'setup_mode' });
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(disconnectMsg('SHUTDOWN',
          'this server has not been set up yet — the operator needs to add game data'));
      }
      ws.close(1013, 'SETUP');
      ipTracker.release(ip);
      return;
    }
    // Maintenance mode, refused here for the same reason an IP ban is: before a roster slot,
    // an argon2 hash or any world state is spent on someone who is not getting in. The
    // operator's message goes back verbatim so "back in ten minutes" actually reaches them.
    if (maintenance.on) {
      log('info', 'conn.maintenance_refused', { ip });
      metrics.connRefused.inc({ reason: 'maintenance' });
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(disconnectMsg('SHUTDOWN', closedWords(maintenance.message), { recovering: true }));
      }
      ws.close(1012, 'MAINTENANCE');
      ipTracker.release(ip);
      return;
    }
    const conn: Connection = new Connection(ws, ip, ctx, () => {
      connections.delete(conn);
      ipTracker.release(ip);
    });
    connections.add(conn);
    log('info', 'conn.open', { ip });
    metrics.connOpened.inc();
  }, config.authority.rttProbeSec * 1000, undefined, config.limits.compressMessages !== false);

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(opts.port, opts.host ?? '0.0.0.0', resolve);
  });
  // OT3-54: say loudly when the fixed-password harness login is reachable from outside.
  const harnessExposed = harnessAuthExposure(config, opts.host ?? '0.0.0.0');
  if (harnessExposed !== null) {
    log('warn', 'config.harness_auth_exposed', {
      why: harnessExposed,
      fix: 'set [login] allowHarnessAuth = false (and unset OMW_ALLOW_HARNESS_AUTH): it is a fixed, public test password, not an auth method',
    });
  }
  const address = httpServer.address();
  const port = typeof address === 'object' && address !== null ? address.port : opts.port;
  // OT3-509/OT3-525/OT3-527: the display cap reads each recipient's party once per tick (the
  // broadcaster asks per recipient, only when the cap bites), never once per pair.
  const moveBroadcaster = new MoveBroadcaster(roster, undefined, interest,
    (recipient) => { // finding 2290: and whom they trade, duel, talk or fight with
      const foe = pvpConsent.duelWith(recipient.id);
      return company.shownTo(recipient.accountKey, socialStore.partyOf(recipient.accountKey)?.members,
        [trades.partnerOf(recipient.id)?.accountKey, ...[foe, downed?.holdWith(recipient.id)].map((id) => (id === undefined ? undefined : roster.get(id)?.accountKey))]);
    },
    (recipient, sender) => {
      if (sender.cellKey !== undefined && sender.pose) recipient.peer.sendEvent('PlayerCellChange', { id: sender.id, cellKey: sender.cellKey, x: sender.pose.x, y: sender.pose.y, z: sender.pose.z });
    },
    (recipient) => { const party = socialStore.partyOf(recipient.accountKey); return party && new Set(party.members); });
  moveBroadcaster.servants = { // OT3-3383
    owners: () => world.servedPlayers(),
    side: (recipient) => new Set([recipient.id, ...(socialStore.partyOf(recipient.accountKey)?.members ?? []).map((a) => roster.activeForAccount(a)?.id ?? -1)]),
  };
  moveBroadcaster.start();
  ctx.crowdView = moveBroadcaster; // finding 2290
  ctx.relayPose = (p) => { moveBroadcaster.relayNow(p); downed?.onPose(p); }; // OT3-294: revive range
  m7.start(); // clock ticking + cell-reset sweep before plugins register schedules
  hooks.serverStart();
  // SERVER-WIDE PRESENCE. Each world publishes its own occupants into the shared store so
  // every other world can answer "who is online?" for the whole server rather than for its own
  // process — friends in another world used to read as offline, party members had no location,
  // and the Players list showed one world's population as if it were everyone. Refreshed on a
  // heartbeat and read with a TTL, so a world that dies without cleaning up ages out.
  const presenceWorld = worldId ?? 'default';
  // ONE CHARACTER, ONE WORLD. The in-process rule is "the newcomer wins" (SUPERSEDED, in
  // connection.ts); across processes nothing enforced it, and the same character in two
  // worlds meant two sessions flushing one doc last-writer-wins -- an inventory from one tab
  // under a position from the other. The presence row is the arbiter: a row another world
  // wrote AFTER this session joined means the character was opened there, and this session
  // is the one to drop. Checked on the heartbeat, so the overlap is at most one beat.
  const presenceWritten = new Map<string, { sig: string; at: number }>();
  const PRESENCE_REFRESH_MS = 20_000; // the row's TTL is 30 s (social.ts PRESENCE_TTL_MS)
  const publishPresence = (): void => {
    const now = Date.now();
    for (const p of roster.inWorld()) {
      if (p.system) continue; // the sim peer is infrastructure, not a player
      const row = p.bot ? undefined : socialStore.presenceOf(p.accountKey);
      // Same CHARACTER only (backlog 334): char A in world X and char B (same account) in Y
      // are two players, not a duplicate. A pre-334 row without char_id still supersedes.
      if (row && !row.offline && row.world !== presenceWorld && row.updatedAt > (p.joinedWorldAt ?? 0)
        && (row.charId === undefined || row.charId === p.charId)) {
        log('info', 'presence.superseded_elsewhere', { account: p.accountKey, name: p.name, by: row.world });
        p.peer.disconnect('SUPERSEDED', 'this character was opened in another world');
        continue;
      }
      // OT3-76: a row is rewritten when it CHANGED, or before the readers' TTL would age it out
      // (PRESENCE_REFRESH_MS) -- not for every player on every beat.
      const sig = `${p.name}|${p.cellKey ?? ''}|${p.charId}|${p.joinedWorldAt ?? 0}`;
      const prev = presenceWritten.get(p.accountKey);
      if (prev && prev.sig === sig && now - prev.at < PRESENCE_REFRESH_MS) continue;
      socialStore.setPresence(p.accountKey, presenceWorld, p.name, p.cellKey, p.bot === true, now, 'public', p.charId);
      presenceWritten.set(p.accountKey, { sig, at: now });
    }
    for (const acct of presenceWritten.keys()) if (!roster.activeForAccount(acct)?.inWorld) presenceWritten.delete(acct);
  };
  // OT3-76: THE 10 s FULL PlayerList IS GONE. broadcastServerRoster sent every human a per-recipient
  // list of everyone online on every beat -- O(N) bytes each, O(N^2) in all, with nobody doing
  // anything. Joiners still get the list once (Roster.joinWorld) and join/leave are announced live;
  // what moves between beats is who is where, and that goes as a PresenceDelta to the friends and
  // party mates of whoever changed (Social.presenceDeltas). An idle server sends nothing.
  const broadcastServerRoster = (): void => { social.presenceDeltas(); };

  publishPresence();
  const presenceTick = guardedInterval('presence', () => {
    // WRAPPED, BECAUSE A THROW HERE KILLED THE WHOLE WORLD. Everything below writes to the
    // shared social database, which every world process has open at once. A synchronous throw
    // out of a timer callback is an uncaughtException, and main.ts turns that into
    // process.exit(1) — so one contended write ejected every player in this world. Presence is
    // a heartbeat: missing a beat is survivable, and the next one is 10 seconds away.
    try {
      // The friend and party panels are pushed on RELATIONSHIP changes, which never fire when a
      // member simply walks into another world — so they kept saying "Offline" about someone
      // standing in plain sight. Presence moves on this heartbeat; the views follow it. Its own
      // try: it is also how a friend request reaches a player in another world, and a contended
      // presence write must not skip it (s136 #175).
      try { publishPresence(); broadcastServerRoster(); } catch (err) { log('warn', 'presence.publish_failed', { error: String(err) }); }
      // OT3-503: renew the account lease of everyone here; a session whose lease moved to
      // another layer (this process stalled past it) goes, as a presence supersede does.
      if (layerGuard) {
        const humans = roster.inWorld().filter((p) => !p.system && !p.bot);
        const lost = new Set(layerGuard.renew(humans.map((p) => p.accountKey)));
        for (const p of humans) if (lost.has(p.accountKey)) p.peer.disconnect('SUPERSEDED', 'this character is playing in another layer of the world');
        // OT3-503 slice 7: renew the hub cells this layer writes, report its hub counts.
        hubGuard?.beat(humans.map((p) => p.cellKey));
      }
      social.refreshPresenceViews();
      // Expired friend requests and invites. Swept here rather than on their own timer:
      // this is already the once-per-10s social heartbeat, and sweepExpired had NO production
      // caller at all — only a test — so the rows accumulated forever.
      socialStore.sweepExpired(Date.now());
      quests.expireIdleDialogue(); // OT3-168
      socialStore.prunePresence(Date.now());
      // A BAN REACHES EVERY WORLD. /ban in world A wrote the shared bans.db and kicked the
      // roster of A; a guest sitting in world B played on until they next disconnected.
      // Every world checks its own roster against the shared list on this same beat.
      for (const p of roster.inWorld()) {
        if (p.system || p.bot) continue;
        const ban = bans.isAccountBanned(p.accountKey);
        if (ban) {
          log('info', 'ban.reached_world', { account: p.accountKey, name: p.name });
          p.peer.disconnect('BANNED', banWords(ban));
        }
      }
    } catch (err) {
      log('warn', 'presence.tick_failed', { error: String(err) });
    }
  }, opts.presenceMs ?? 10_000);
  presenceTick.unref();
  // DEV/TEST BOTS. Off unless [dev] bots (or OMW_DEV_BOTS) says otherwise — see dev/testbots.
  // Started AFTER hooks so plugins see a normal roster, and given the world's respawn cell so
  // interest-managed broadcasts reach them.
  // Bots run in every world PROCESS, but presence decides where they actually appear: an
  // unpartied bot is in public only, and a partied one follows its party — including into a
  // private world when the leader switches. See dev/testbots reconcile().
  if (config.dev.bots > 0) {
    // SAY SO, LOUDLY. dev/testbots' own header promises "boot logs a warning whenever any are
    // running" and nothing did. These register REAL accounts and claim real usernames, which
    // stay reserved after the bots are switched off — so an operator who set OMW_DEV_BOTS once
    // in production had no way to notice.
    log('warn', 'devbots.enabled', {
      count: Math.min(config.dev.bots, 16),
      note: 'test bots register real accounts and reserve real usernames; do not run in production',
    });
  }
  const devBots = config.dev.bots > 0
    ? await startTestBots({
      roster, social, accounts, players: playerStore,
      isPublic: true, // the one world is where bots hang out (OT3-31)
      count: Math.min(config.dev.bots, 16), // a sanity ceiling; this is a dev aid, not a load test
      names: config.dev.botNames,
      prefix: config.dev.botPrefix,
      // The starter village — the same point respawn uses, so "where players begin" is
      // configured once per deployment rather than twice.
      spawn: {
        cellKey: config.rules.respawnCellKey,
        x: config.rules.respawnX, y: config.rules.respawnY, z: config.rules.respawnZ,
      },
      looks: config.dev.botLooks,
      look: {
        race: config.dev.botRace, head: config.dev.botHead,
        hair: config.dev.botHair, class: config.dev.botClass,
      },
    })
    : undefined;
  log('info', 'server.start', { port, dataDir: opts.dataDir, sharedDir, version: VERSION });

  // OT3-503 slice 3: THE LAYER HANDOFF. Everything the world applied for the character is
  // written first, while this layer still holds the lease; then the lease moves to the target
  // (from here on this layer's writes for it are fenced); then the client is told to redial
  // there (SessionRedirect), which the page does with a fresh ticket. The target admits it as
  // the lease's holder, and reads the doc this flush wrote: its position carries (one stamped
  // positions entry). Refused for a character in creation, which is never written (suppressSaves).
  const layerHandoff = (accountKey: string, target: string, reason = 'moving you to another layer of the world', trigger: LayerTrigger = 'api'): boolean => {
    if (!layerGuard || target === worldId || !isRoutedLayer(target)) return false;
    const here = roster.inWorld().filter((p) => p.accountKey === accountKey && !p.system && !p.bot);
    if (here.length === 0 || here.some((p) => p.inChargen)) return false;
    const chars = here.map((p) => p.charId);
    playerStore.commitKeys(chars);
    if (chars.some((c) => playerStore.unsaved(c))) {
      log('warn', 'layers.handoff_unflushed', { account: accountKey, to: target });
      return false; // the write did not land: keep the player here rather than lose it
    }
    if (!layerGuard.handOff(accountKey, target)) return false;
    log('info', 'layers.handoff_done', { account: accountKey, from: worldId, to: target, trigger });
    metrics.layerHandoffs.inc({ from: worldId, trigger });
    for (const p of here) {
      if (p.peer.redirect) p.peer.redirect(`/w/${target}`, reason);
      else p.peer.disconnect('SUPERSEDED', reason);
    }
    return true;
  };

  // OT3-503: the operator drain (/layer drain, the gateway's /admin/api/layers/drain).
  const layerDrain = (target: string, reason = 'this layer is closing'): number => {
    const accts = new Set(roster.inWorld().filter((p) => !p.system && !p.bot).map((p) => p.accountKey));
    let n = 0;
    for (const a of accts) if (layerHandoff(a, target, `${reason}; moving you to another layer of the world`, 'drain')) n++;
    if (layerGuard) log('warn', 'layers.drained', { from: worldId, to: target, moved: n, of: accts.size });
    return n;
  };

  let closed = false;
  return {
    port,
    config,
    api,
    accounts,
    playerStore,
    ...(layerGuard ? { layerGuard } : {}),
    ...(hubGuard ? { hubGuard } : {}),
    layerHandoff,
    layerDrain,
    admin,
    roster,
    resume,
    loopHold,
    simHold,
    insideBefore,
    simSpeeds,
    world,
    gameData,
    phases,
    phaseFacts,
    phaseCapture,
    social,
    partyPhase: partyPhaseRef!,
    recentKills,
    forks,
    escorts,
    quests,
    flush: async () => {
      // Drain background writes first: they WRITE, so they must finish before the flush that
      // is supposed to persist everything, let alone before the stores close.
      while (inFlight.size) await Promise.allSettled([...inFlight]);
      await accounts.flush();
      await atomic.drain(); // OT3-954: the item moves' records, once both files are synced
      await playerStore.flushAll();
      await world.drain();
      await m7.drain();
      await cellStore.flushAll();
      await recordStore.flush();
      await bans.flush();
      await moderation.flush(); // a backup taken after SIGUSR1 must include the chat log
    },
    close: async () => {
      if (closed) return;
      closed = true;
      retags.close();
      phaseCapture.close();
      devBots?.stop();
      clearInterval(presenceTick);
      schedule.stop();
      restartCountdown.stop();
      clearInterval(pluginTick);
      if (relayTimer) clearInterval(relayTimer); // OT3-503
      clearInterval(itemSourceTick);
      clearInterval(stuckTick);
      clearInterval(mailTick); // OT3-650
      clearInterval(econTick);
      clearInterval(tidyTick);
      clearInterval(combatTick);
      for (const u of econUnhooks) u();
      econStats.close();
      clearInterval(cureTick);
      clearInterval(loopTick);
      stopLoopHold();
      clearInterval(simHoldTick);
      unhookGauge();
      for (const u of unhooks) u();
      unhookBackupAge();
      unhookBufferedGauge();
      // The test suite builds dozens of servers in one process; a subscriber left behind
      // would keep a closed server's config alive and fire on the next server's log lines.
      unhookNotifier();
      clearInterval(simPeerTick);
      clearInterval(peerLogTick);
      stopMinuteLine();
      if (pvpPairsTimer) clearTimeout(pvpPairsTimer);
      clearInterval(simHealthTick);
      // OT3-1063 finding 410: a fresh snapshot of every held cell before the peers die, under a
      // deadline (a wedged peer costs at most SIM_FREEZE_AT_STOP_MS of the stop grace).
      try {
        const fz = await world.freezeSimCells(roster.systemsInWorld(), SIM_FREEZE_AT_STOP_MS);
        if (fz.asked > 0) log(fz.missing > 0 ? 'warn' : 'info', 'simpeer.freeze_at_stop', fz);
      } catch (err) { log('warn', 'simpeer.freeze_at_stop_failed', { error: String(err) }); }
      simPeers.stopAll(); // never leave an engine running after the server it fed is gone
      moveBroadcaster.stop();
      await m7.stop();
      hooks.serverStop();
      quests.serverStops(); // finding 2592
      for (const conn of [...connections]) conn.disconnect('SHUTDOWN', 'server shutting down');
      // AFTER the disconnect loop, not before: every cleanup calls social.onLeave, which arms
      // a fresh presence grace timer -- exactly the timers stop() had just cleared. Those
      // timers then fire against a store shutdown has closed, the write is dropped, and every
      // player is left with offline_since NULL: friends see them "online" in a world that no
      // longer exists, until the 5-minute staleness rule catches up.
      social.stop(); // pending presence timers would keep the process alive
      wss.close();
      // AFTER the disconnect loop, never before it: dropping a connection writes the player's
      // presence back through Social, so closing this first made shutdown race its own
      // teardown and throw "database is not open" from inside a hook that had already
      // returned. A store outlives every writer to it.
      // Stop the HTTP door BEFORE any store closes. An in-flight /auth/* request writes to
      // the account store as it completes, so leaving the listener open until the end raced
      // shutdown and surfaced as an intermittent "database is not open" thrown from a hook
      // that had already returned.
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
        httpServer.closeAllConnections();
      });
      // QUIESCE every writer, THEN close. Draining the world after closing the stores it
      // writes through was the same bug in the other direction.
      await world.drain();
      // Background writes registered with track(). This drain existed only in flush(), which
      // the real SIGTERM/SIGINT path never calls (main.ts goes close() -> process.exit), so a
      // tracked write could still be running when the stores closed under it — losing the
      // write and throwing from a detached promise. ChargenComplete is the one that hurts:
      // its flag is what the shared world's "character created" gate reads.
      //
      // BOUNDED. track() accepts anything, including a promise that reaches the network, and
      // an unbounded drain hands the gateway's stop-grace timer a hang: SIGKILL then loses
      // everything this drain exists to protect -- the opposite of its purpose. Flush what we
      // have and say what was still outstanding.
      const drained = await Promise.race([
        (async () => { while (inFlight.size) await Promise.allSettled([...inFlight]); return true; })(),
        new Promise<false>((r) => setTimeout(() => r(false), 10_000).unref?.()),
      ]);
      if (!drained) {
        log('warn', 'server.drain_timeout', { stillInFlight: inFlight.size,
          note: 'flushing anyway; a tracked write did not settle within 10s' });
      }
      await accounts.flush();
      await atomic.drain(); // OT3-954: before the stores close (it deletes the item moves' records)
      await playerStore.flushAll();
      await bans.flush();
      await moderation.flush();
      // Now nothing is left to write. A store outlives every writer to it.
      socialStore.close();
      await accounts.close();
      await playerStore.close();
      await cellStore.close();
      hubGuard?.close(); // OT3-503 slice 7: the hub cells' leases, after their last write
      await recordStore.close();
      layerLeases?.close(); // OT3-503: after the last fenced write (playerStore.close above)
      layerRelay?.close();
      // The disconnects above parked every in-world session: hand them to the next process.
      try { const n = resume.save(resumeFile); if (n > 0) log('info', 'resume.saved', { tickets: n }); }
      catch (err) { log('warn', 'resume.save_failed', { error: String(err) }); }
      try { const n = insideBefore.save(insideFile); if (n > 0) log('info', 'resume.places_kept', { players: n }); } // finding 2780
      catch (err) { log('warn', 'resume.places_save_failed', { error: String(err) }); }
      resume.clear();
      // OT3-294 follow-up: the same disconnects parked every down; the next process takes them up.
      try { downed?.save(downedFile); } catch (err) { log('warn', 'downed.save_failed', { error: String(err) }); }
      // OT3-547: what left each pack by a server-executed transfer stays outstanding across it.
      try { if (departures.mode !== 'off') { departures.sweep(Date.now(), true); const n = departures.save(departuresFile, Date.now(), true); if (n > 0) log('info', 'departures.saved', { entries: n }); } }
      catch (err) { log('warn', 'departures.save_failed', { error: String(err) }); }
      try { const n = refusals.save(refusalsFile); if (n > 0) log('info', 'refusals.saved', { flags: n }); }
      catch (err) { log('warn', 'refusals.save_failed', { error: String(err) }); }
      // OT3-557: the same disconnects noted every talk they cut; the next process admits its replay.
      try { const n = quests.saveDroppedTalks(droppedTalksFile); if (n > 0) log('info', 'quests.dropped_talks_saved', { talks: n }); }
      catch (err) { log('warn', 'quests.dropped_talks_save_failed', { error: String(err) }); }
      try { quests.saveWaiting(waitingFile); } catch (err) { log('warn', 'quests.waiting_save_failed', { error: String(err) }); } // finding 2529
      oidc.close();
      tickets.clear();
      log('info', 'server.stop', {});
    },
  };
}
