// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Phase H4 — on-demand headless simulation peers.
//
// A sim peer is a real OpenMW with rendering disabled (OPENMW_HEADLESS=1) that connects to
// this server like any other client, declares `system` + `simulatesActors`, and wins cell
// authority through the ordinary election. The effect is that NPCs are simulated on the
// operator's machine rather than in whichever player's browser happened to win — which is
// what makes a forged ActorMoveBatch pointless (see worldstate.handleActorMoveBatch).
//
// THE REAPER IS THE POINT, NOT THE SPAWNER. Measured cost is ~360 MB RSS and ~9% of a core
// per peer, so an unreaped peer per abandoned session is how a box runs out of memory. Every
// spawn path here is guarded by a cap, and every peer has an idle deadline.
//
// Deliberately NOT a general process manager: it supervises peers for THIS server's world.
// Multi-world orchestration (F3) does not exist yet, and pretending otherwise would build a
// dependency on something unbuilt.

import { spawn, type ChildProcess } from 'node:child_process';
import { log } from '../log';
import { metrics } from '../metrics';
import { isPeerTriageLine, peerTriageLevel } from './triage';
import { RING_MARGIN_PEER_SLACK } from '../peers/regions';
import { aggroSpec, type AggroSettings } from './aggro';
import { guarded, guardedInterval, guardedTimeout } from './beat';
import { steadyNow } from './clock';

export interface SimPeerSettings {
  enabled: boolean;
  binary: string;
  configDir: string;
  userDataDir: string;
  startCell: string;
  maxPeers: number;
  idleReapMs: number;
  startTimeoutMs: number;
  restartBackoffMs: number;
  /** E1 measurement: OPENMW_OSG_STATS_FILE for the peer; empty/absent = off. */
  osgStatsFile?: string;
  /** OT3-288: OPENMW_MP_SCRIPT_RANGE_GATE for the peer; absent = on. */
  scriptRangeGate?: boolean;
  /** OT3-478: OPENMW_MP_THREAT for the peer; absent = on. */
  threatRule?: boolean;
  /** Finding 1970: false = [fx] off names "idlegestures"; OPENMW_MP_IDLE_STANDS=0 for the peer; absent = on. */
  idleStands?: boolean;
  /** OT3-656: OPENMW_MP_FAR_ACTOR_TICK for the peer ([simPeer] farActorTick); absent = 4, 0 = off. */
  farActorTick?: number;
  /** OT3-500: [simPeer] ringMargin (server side); the peer is told margin + RING_MARGIN_PEER_SLACK.
   *  0/absent = the full 3x3 around each anchor. */
  ringMargin?: number;
  /** OT3-698: far-actor AI decimation on the peer (OPENMW_MP_FAR_AI / _DISTANCE / _EVERY); absent = off. */
  farAi?: boolean;
  farAiDistance?: number;
  farAiEvery?: number;
  /** OT3-500: cores to pin peers to, one per peer (taskset -c). Empty/absent = unpinned. */
  cpuCores?: number[];
  /** OT3-278 recovery: first / largest wait between attempts to bring a DISABLED peer back
   *  (crash loop, start timeouts). Doubles per failed attempt. Absent = 60 s / 300 s. */
  recoverRetryMinSec?: number;
  recoverRetryMaxSec?: number;
  /** A refusal that repeats identically until the operator changes something (BAD_PROTO /
   *  BAD_ENGINE / BAD_CONTENT) is retried this slowly instead. Absent = 900 s. */
  misconfigRetrySec?: number;
}

/** Why simulation is off, and when the supervisor tries again by itself (OT3-278). */
export interface SimPeerDisabled {
  reason: string;
  /** 'misconfig' = the peer was refused at hello and will be again until a human fixes it;
   *  'crash_loop' = it kept dying (memory, a bad cell, a transient host fault): may heal. */
  kind: 'misconfig' | 'crash_loop';
  since: number;
  /** Recovery attempts started so far in this outage. */
  attempts: number;
  /** When the next attempt may start. */
  retryAt: number;
}

/** What the operator must do, per refusal class. Logged with every disable. */
function operatorHint(reason: string): string {
  if (reason.startsWith('BAD_PROTO')) return 'the peer image speaks another protocol: rebuild/redeploy the engine image so the peer and server match';
  if (reason.startsWith('BAD_ENGINE')) return 'the peer engine build (or its scripts) differs from what this server pins: redeploy the engine, or fix [engine] pin';
  if (reason.startsWith('BAD_CONTENT')) return "the peer's content list differs from the world's: fix the game data / mod list on the server";
  return 'the peer keeps dying: read the simpeer.crashed lines (fatal/lastOutput) and the host memory; retried automatically';
}

// Injected so tests can drive the supervisor without launching a real engine.
export interface Spawner {
  (key: string, env: NodeJS.ProcessEnv, args: string[], opts?: SpawnOpts): ChildProcess;
}
/** OT3-500: `cpu` = pin the process to this core. */
export interface SpawnOpts { cpu?: number }

/** OT3-500: the first configured core no running peer is pinned to; undefined = none free (or
 *  none configured), and the peer runs unpinned rather than sharing a core with another peer. */
export function pickCore(cores: readonly number[] | undefined, inUse: Iterable<number | undefined>): number | undefined {
  if (!cores || cores.length === 0) return undefined;
  const used = new Set(inUse);
  return cores.find((c) => !used.has(c));
}

interface Peer {
  key: string; // mutable: a promoted warm spare is re-keyed to the region it takes over
  /** The login name it was started with (OPENMW_MP_NAME); never changes, promoted or not. */
  account: string;
  child: ChildProcess;
  startedAt: number;
  /** OT3-500: the core it was pinned to at spawn (it keeps it when a spare is promoted). */
  cpu?: number;
  // Set when the peer completes its SessionHello. Until then it is starting, and a peer that
  // never gets here is wedged rather than working.
  helloAt?: number;
  // When the world went empty of humans. undefined = humans present, so not reapable.
  idleSince?: number;
  stopping: boolean;
  // The SIGTERM -> SIGKILL escalation, armed by stop(); cleared by the exit handler.
  killTimer?: NodeJS.Timeout;
}

interface SimPeerDeps {
  settings: SimPeerSettings;
  // Lazy: the OS-assigned port (port 0 in tests, and any deployment that lets the OS pick)
  // is not known when the supervisor is constructed, so this is resolved at spawn time.
  wsUrl: () => string;
  password: string; // server password, if one is set
  /** OT3-1077: [aggro], the peer's threat table (OPENMW_MP_AGGRO); absent = the defaults. */
  aggro?: AggroSettings;
  /** Finding 2430: [rules] deathEndsAggro (OPENMW_MP_DEATH_ENDS_AGGRO); absent = on. */
  deathEndsAggro?: boolean;
  spawner?: Spawner; // tests
  /** OT3-278: an unexpected exit (core/peerquarantine.ts); OT3-862: with how it died. */
  onCrash?(key: string, exit: { code?: number; signal?: string; error?: string }): void;
  /** OT3-1086: every line the peer prints (trimmed), before the log's level and dedupe: the
   *  per-player combat counters (core/combatstats.ts) must count the lines the log folds or drops. */
  onLine?(text: string): void;
  now?: () => number;
}

// A peer's key is a CELL KEY, and a cell key is not a legal account name: exteriors look like
// "-2,-9" and the account charset rejects the comma, while interiors are free text with spaces
// and punctuation. The peer still has to log in, so the name is sanitised -- and because the
// server has to map a connected system player BACK to the cell it covers, the supervisor keeps
// the reverse lookup rather than leaving every caller to re-derive it and get it subtly wrong.
export function peerAccountName(key: string): string {
  return 'simpeer-' + key.replace(/[^A-Za-z0-9_-]/g, '_');
}

// How many peers may be COLD STARTING at once. One, deliberately: a retail data load is disk
// and CPU bound, so two of them together take more than twice as long each and can cross
// startTimeoutMs, at which point the sweeper kills peers that were seconds from ready.
const MAX_CONCURRENT_STARTS = 1;

// Split peer output on a real newline. Named rather than inlined because a backslash-n
// escape in this file has been eaten by tooling three times today -- including inside the
// comment that warned about it.
const NEWLINE = String.fromCharCode(10);

export class SimPeerSupervisor {
  private peers = new Map<string, Peer>();
  private readonly remoteKeys = new Set<string>(); // OT3-502
  // key -> where that peer must stand. Survives a crash-restart so a respawned peer returns
  // to the cluster it was covering rather than to a default cell.
  private anchors = new Map<string, { cellKey: string; x: number; y: number; z: number }>();
  private blockedUntil = new Map<string, number>();
  // Consecutive early crashes per key (backlog 327): a peer dying inside its start window
  // over and over is a crash LOOP, and a flat 15 s backoff meant a full retail load per cycle
  // for ever. Reset by a peer that outlives the window.
  private crashStreak = new Map<string, number>();
  static readonly CRASH_BACKOFF_MS = [15_000, 30_000, 60_000, 120_000, 300_000];
  static readonly CRASH_LOOP_LIMIT = 5;
  static readonly RAN_BACKOFF_MS = 1_000; // a peer that had been up past its start window (finding 867)
  private byAccount = new Map<string, string>(); // sanitised account name -> peer key
  // Set once a peer is refused at hello (bad content / engine / proto) or crash-loops. NOT
  // permanent any more (OT3-278): ensure() retries on a capped exponential backoff (slowly for a
  // refusal), and the first successful hello clears it. Distinct from blockedUntil, which is
  // the ordinary per-key crash backoff.
  private disabled?: SimPeerDisabled;
  private sweepTimer?: NodeJS.Timeout;
  private readonly now: () => number;

  constructor(private readonly deps: SimPeerDeps) {
    this.now = deps.now ?? steadyNow;
  }

  get running(): number {
    return this.peers.size;
  }

  has(key: string): boolean {
    return this.peers.has(key);
  }

  // A peer refused for CONTENT or ENGINE reasons is not a crash to retry — it is a
  // misconfiguration that will refuse identically every time. Retrying would respawn a
  // ~360 MB process forever while players sit with frozen NPCs and nothing says why.
  //
  // OT3-278: "permanently" is now "until it heals or a human fixes it". The name is kept for the
  // callers (connection.ts refuseSetup). Each call during an outage is a failed recovery attempt
  // and pushes the next one out; the process is never respawned faster than the backoff.
  disablePermanently(reason: string): void {
    const now = this.now();
    const kind: SimPeerDisabled['kind'] = /^BAD_(PROTO|ENGINE|CONTENT)/.test(reason) ? 'misconfig' : 'crash_loop';
    const d = this.disabled ?? { reason, kind, since: now, attempts: 0, retryAt: now };
    d.reason = reason;
    d.kind = kind;
    d.retryAt = Math.max(d.retryAt, now + this.retryDelay(d));
    const first = this.disabled === undefined;
    this.disabled = d;
    if (first) {
      log('error', 'simpeer.disabled', { reason, kind, retryInMs: d.retryAt - now, operator: operatorHint(reason) });
    } else {
      log('warn', 'simpeer.recovery_failed', { reason, kind, attempts: d.attempts, retryInMs: d.retryAt - now, operator: operatorHint(reason) });
    }
    for (const key of [...this.peers.keys()]) this.stop(key);
  }

  private retryDelay(d: SimPeerDisabled): number {
    const s = this.deps.settings;
    if (d.kind === 'misconfig') return (s.misconfigRetrySec ?? 900) * 1000;
    const min = (s.recoverRetryMinSec ?? 60) * 1000;
    const max = Math.max(min, (s.recoverRetryMaxSec ?? 300) * 1000);
    return Math.min(max, min * 2 ** Math.max(0, d.attempts - 1));
  }

  get disabledReason(): string | undefined {
    return this.disabled?.reason;
  }

  /** The whole outage record (status / admin / tests), or undefined while not disabled. */
  get disabledState(): Readonly<SimPeerDisabled> | undefined {
    return this.disabled;
  }

  // Called when a human is present in the world. Idempotent: it either starts the peer,
  // or clears an existing peer's idle deadline so the reaper leaves it alone.
  // `anchor` is where the peer's own avatar boots (a real player's position beats
  // [simPeer].startCell). ONE peer now covers every occupied cell via the anchor list
  // (server.ts simPeerPass); the multi-key machinery here is kept as the spill valve.
  /** Which key a connected system player serves, by its account name. */
  keyOfAccount(name: string): string | undefined {
    return this.byAccount.get(name);
  }

  /**
   * OT3-502: a REMOTE peer (another host, its own token) serves `key` under `account`. It is never
   * spawned, stopped or promoted over here; this only lets keyOfAccount answer for it, so every
   * caller that maps a connected system player to its region / cluster slot treats it like ours.
   */
  bindRemote(account: string, key: string): void {
    this.byAccount.set(account, key);
    this.remoteKeys.add(key);
  }

  /** OT3-502: is this key served by a remote peer (never ensured or promoted into here)? */
  isRemote(key: string): boolean {
    return this.remoteKeys.has(key);
  }

  /** Live peer keys, so the caller can idle the clusters nobody occupies any more. */
  keys(): string[] {
    return [...this.peers.keys()];
  }

  ensure(key: string, anchor?: { cellKey: string; x: number; y: number; z: number }): void {
    if (!this.deps.settings.enabled || this.remoteKeys.has(key)) return;
    if (anchor) this.anchors.set(key, anchor);
    if (this.disabled !== undefined) {
      // RECOVERY PROBE (OT3-278): one peer, the full start + hello handshake, no sooner than
      // retryAt. Only one at a time: a disabled supervisor running a probe for every region
      // and the spare at once would be the memory spike that may have caused the outage.
      if (this.peers.size > 0 || this.now() < this.disabled.retryAt) return;
      this.disabled.attempts++;
      // Armed NOW, not on failure: a probe that hangs and is reaped by the start timeout
      // exits as `stopping` and reports nothing, and must still not be retried at once.
      this.disabled.retryAt = this.now() + this.retryDelay(this.disabled);
      this.blockedUntil.delete(key);
      log('info', 'simpeer.recovery_attempt', { key, attempt: this.disabled.attempts, reason: this.disabled.reason, downMs: this.now() - this.disabled.since });
      this.start(key);
      return;
    }
    const existing = this.peers.get(key);
    if (existing) {
      existing.idleSince = undefined; // humans are back; cancel any pending reap
      return;
    }
    if (!this.deps.settings.binary) {
      log('warn', 'simpeer.no_binary', { key });
      return;
    }
    // The cap is checked HERE and nowhere else, so there is exactly one way to create a peer.
    //
    // 0 MEANS UNLIMITED, AND IS THE DEFAULT, because a peer is not a luxury -- it is what makes
    // the cell a player is standing in simulate at all. Refusing one does not shed load, it
    // hands that player frozen NPCs and melee that never lands while everything else reports
    // healthy. The legible place to run out of capacity is world CREATION, which refuses with
    // platform_full and tells the player; a world that exists must simulate all of itself.
    //
    // A finite cap is therefore an operator's deliberate risk, and hitting it is an ERROR, not
    // a warning: somebody is playing an unsimulated cell right now.
    const cap = this.deps.settings.maxPeers;
    if (cap > 0 && this.peers.size >= cap) {
      metrics.simPeerRefused.inc({ reason: 'at_cap' });
      log('error', 'simpeer.at_cap', {
        key, running: this.peers.size, cap,
        note: 'a player is in this cell and nothing will simulate it; raise [simPeer].maxPeers (0 = unlimited)',
      });
      return;
    }
    const blocked = this.blockedUntil.get(key);
    if (blocked !== undefined && this.now() < blocked) {
      metrics.simPeerRefused.inc({ reason: 'backoff' });
      return; // a recent crash; do not hot-loop the engine
    }
    // ONE COLD START AT A TIME. A peer loading retail data reaches hello in about 11 s when it
    // has the machine to itself; several loading at once contend for disk and CPU and take far
    // longer. Since peers are one per OCCUPIED CELL, a player walking across a few cells asks
    // for several at once -- and the sweeper kills any that has not said hello inside
    // startTimeoutMs, so they get SIGKILLed just before they would have finished, the cell is
    // left with no authority, and the next pass starts the whole race again.
    //
    // Seen live rather than theorised: `simpeer.start_timeout waitedMs=120577` beside
    // `simpeer.crashed signal=SIGKILL`, then `simpeer.cells_unsimulated` for the cell the
    // player was standing in. To that player it is enemies that aggro and then freeze, and
    // melee that never lands -- there is no authority left to apply damage. Memory was not the
    // constraint (22 GB free on the box that produced those lines); serialisation was.
    //
    // Deferring costs a few seconds on the second cell. NOT deferring costs the cell its
    // simulation entirely, which is the failure this whole supervisor exists to prevent.
    // A DOOMED PEER MUST NOT HOLD THE QUEUE. Counting every not-yet-hello peer would let one
    // wedged engine block every other cell until the sweeper reaps it -- up to startTimeoutMs of
    // nothing starting anywhere, which trades a thrash for a stall and is no better for the
    // player standing in an unsimulated cell. A peer already past its deadline is about to be
    // killed, so it no longer occupies the slot.
    const startCutoff = this.now() - this.deps.settings.startTimeoutMs;
    const starting = [...this.peers.values()]
      .filter((p) => p.helloAt === undefined && p.startedAt > startCutoff).length;
    if (starting >= MAX_CONCURRENT_STARTS) {
      metrics.simPeerRefused.inc({ reason: 'start_queue' });
      // Not an error: the caller re-runs on its own beat, so this retries by itself. Logged at
      // debug volume only when it actually bites, so a busy world does not spam.
      log('info', 'simpeer.start_deferred', {
        key, starting, note: 'another peer is still cold-starting; will retry on the next pass',
      });
      return;
    }
    this.start(key);
  }

  // Called when a world has no humans left. Does NOT kill immediately — a player reconnecting
  // within the idle window should find the world still simulated rather than pay a cold start
  // (retail data takes tens of seconds to load).
  markIdle(key: string): void {
    const peer = this.peers.get(key);
    if (peer && peer.idleSince === undefined) peer.idleSince = this.now();
  }

  /**
   * Re-key a hello'd WARM SPARE to the region that now needs a peer. The process is already
   * loaded and connected, so the region has a peer as fast as the next anchor pass (well under
   * 2 s) instead of a ~11 s cold start. The spare's login name is unchanged; keyOfAccount now
   * answers with the new key. Returns false if there is no ready spare or the target is taken.
   */
  promote(spareKey: string, toKey: string): boolean {
    const peer = this.peers.get(spareKey);
    if (!peer || peer.helloAt === undefined || peer.stopping || this.peers.has(toKey) || this.remoteKeys.has(toKey)) return false;
    this.peers.delete(spareKey);
    peer.key = toKey;
    peer.idleSince = undefined;
    this.peers.set(toKey, peer);
    this.byAccount.set(peer.account, toKey);
    log('info', 'simpeer.promoted', { from: spareKey, to: toKey });
    return true;
  }

  private start(key: string): void {
    const s = this.deps.settings;
    // NO --new-game. It sets mNewGame, and engine.cpp calls newGame(!mNewGame), so passing it
    // makes `bypass` FALSE — and worldimp.cpp only honours --start when bypass is true. With
    // it, every peer ignored --start and booted into the character-creation cell: the peer was
    // simulating the Imperial Prison Ship while holding authority over nothing any player
    // could see. --skip-menu alone leaves mNewGame false, so bypass is true and --start works.
    //
    // --start takes the anchor's cell key directly: findExteriorPosition falls back to parsing
    // "x,y" when the string matches no named cell, which is exactly our cellKey format.
    // OT3-301: a login name no RUNNING peer uses. A promoted spare keeps its name (it is the same
    // process and session), so the spare started after it must not reuse 'simpeer-spare': its
    // login superseded the promoted peer's session and re-keyed its account back to 'spare',
    // leaving the region it had just taken over unsimulated again. -2, -3 ... only while taken.
    const inUse = new Set([...this.peers.values()].map((p) => p.account));
    let account = peerAccountName(key);
    for (let n = 2; inUse.has(account); n++) account = peerAccountName(`${key}-${n}`);
    const anchor = this.anchors.get(key);
    const args = [
      '--config', s.configDir,
      '--replace', 'config',
      '--user-data', s.userDataDir,
      '--skip-menu',
      '--start', anchor?.cellKey ?? s.startCell,
      '--no-sound',
    ];
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      OPENMW_HEADLESS: '1',
      // HOME MUST BE WRITABLE BY WHOEVER WE ARE, and after the entrypoint drops privileges we
      // are not root any more. OpenMW resolves its user data path from HOME before it reads a
      // single line of config (files/linuxpath.cpp -> ~/.local/share/openmw), so an inherited
      // HOME=/root killed the peer on startup, every time, as uid 1001:
      //
      //   Fatal error: filesystem error: status: Permission denied [/root/.local/share/openmw/data]
      //
      // It respawned and died in a loop, and NOTHING about that reaches the player: the world
      // is up, they join it, and they sit on "Waiting for the world to be simulated..." for
      // ever with no NPCs, because a cell only gets an authority holder when a peer takes it.
      // The peer's own config directory is ours by construction -- this process just wrote the
      // openmw.cfg in it -- so point HOME there.
      HOME: s.configDir,
      // engine.cpp only forces SingleThreaded under __EMSCRIPTEN__, so a native peer keeps a
      // draw thread parked forever in ThreadSafeQueue::takeFront() drawing nothing. OSG reads
      // this env var itself (ViewerBase.cpp), so no patch is needed.
      OSG_THREADING: 'SingleThreaded',
      // E3: the headless loop runs a FIXED dt of 1/framerate-limit (engine.cpp), and the
      // peer's settings.cfg paces it at 20 fps — so pin physics to the same 20 Hz and every
      // sim tick is exactly one physics step, with no adaptive-degradation remainder.
      OPENMW_PHYSICS_FPS: '20',
      OPENMW_MP_SYSTEM: '1', // keeps it out of the player list / count / maxPlayers
      OPENMW_MP_URL: this.deps.wsUrl(),
      OPENMW_MP_NAME: account,
      OPENMW_MP_PASS: this.deps.password,
      // E1 MEASUREMENT: OpenMW's own resource-cache stats writer (engine.cpp reads this env
      // var; cachestats.cpp emits per-manager counts — SceneManager, NifFileManager,
      // BulletShapeManager, KeyframeManager, ImageManager). One flag turns every "how much
      // does the peer cache" estimate into a number, with zero engine change. Off by default:
      // the file grows for the peer's whole life.
      // OT3-500: one file per peer once there are regions (several peers would write one file):
      // `peer-osgstats.txt` -> `peer-osgstats.west.txt`. The single world peer keeps the plain name.
      ...(s.osgStatsFile ? { OPENMW_OSG_STATS_FILE: key === 'world' ? s.osgStatsFile : s.osgStatsFile.replace(/(\.[^./]*)?$/, `.${key}$1`) } : {}),
      // OT3-288: '0' = every loaded cell's local scripts run (no processing-range gate);
      // anything else = the gate (actorutil skipSimScripts). Always set, so the peer never guesses.
      OPENMW_MP_SCRIPT_RANGE_GATE: s.scriptRangeGate === false ? '0' : '1',
      // OT3-478: '0' = an NPC fights the nearest player body, as vanilla; else the threat-lite rule.
      OPENMW_MP_THREAT: s.threatRule === false ? '0' : '1',
      // Finding 1970: '0' = an idle that goes to and fro takes the peer's NPC along, as before the gestures. The pages do
      // the same with their copies: one switch for both, half of it is worse than none.
      OPENMW_MP_IDLE_STANDS: s.idleStands === false ? '0' : '1',
      // OT3-1077: the MMO threat table's tunables ([aggro]), every key, always set: enabled=0 falls
      // back to the threat-lite rule above.
      OPENMW_MP_AGGRO: aggroSpec(this.deps.aggro),
      // Finding 2430: '0' = an enemy attacks a player it has killed again once the respawn grace is over. Always set.
      OPENMW_MP_DEATH_ENDS_AGGRO: this.deps.deathEndsAggro === false ? '0' : '1',
      // OT3-656: the distance-tiered actor simulation (actorutil simFarActorTick): an idle actor
      // outside every player's processing range ticks every Nth frame; '0' = every frame, as
      // before. Always set, so the peer never guesses.
      OPENMW_MP_FAR_ACTOR_TICK: String(s.farActorTick ?? 4),
      // OT3-500: the ring the peer loads around each live anchor (Scene::setSimAnchors); '0' = the
      // full 3x3. Always set, so the peer never guesses. Wider than the server's own margin by
      // RING_MARGIN_PEER_SLACK: the server must never hold a cell the peer has not loaded.
      OPENMW_MP_RING_MARGIN: String((s.ringMargin ?? 0) > 0 ? (s.ringMargin ?? 0) + RING_MARGIN_PEER_SLACK : 0),
      // OT3-698: far-actor AI decimation (mwmechanics/farai.hpp): '1' = on, '0' = vanilla. Always
      // set, so the peer never guesses; off unless [simPeer] farAi = true.
      OPENMW_MP_FAR_AI: s.farAi === true ? '1' : '0',
      OPENMW_MP_FAR_AI_DISTANCE: String(s.farAiDistance ?? 3500),
      OPENMW_MP_FAR_AI_EVERY: String(s.farAiEvery ?? 2),
    };
    const cpu = pickCore(s.cpuCores, [...this.peers.values()].map((p) => p.cpu));
    let child: ChildProcess;
    try {
      child = (this.deps.spawner ?? defaultSpawner(s.binary))(key, env, args, cpu === undefined ? undefined : { cpu });
    } catch (err) {
      metrics.simPeerRefused.inc({ reason: 'spawn_failed' });
      log('error', 'simpeer.spawn_failed', { key, error: String(err) });
      return;
    }
    const peer: Peer = { key, account, child, startedAt: this.now(), stopping: false, ...(cpu === undefined ? {} : { cpu }) };
    this.peers.set(key, peer);
    this.byAccount.set(account, key);
    metrics.simPeerSpawned.inc({});
    log('info', 'simpeer.spawned', { key, pid: child.pid ?? -1, cell: anchor?.cellKey ?? s.startCell, cpu: cpu ?? -1 });

    // Keep only the tail: a peer logs verbosely at startup and the useful part is the last
    // thing it said before dying. Bounded so a chatty peer cannot grow this without limit.
    let stderrTail = '';
    // FORWARD WHAT THE PEER SAYS, not just its last words. The tail below is surfaced only
    // when the peer DIES, so while it was running -- which is exactly when it is simulating
    // the cell players are standing in -- everything it said went nowhere, and its stdout was
    // discarded outright. A peer struggling without crashing was invisible.
    //
    // BOTH STREAMS MUST BE CONSUMED, not merely piped. A piped stream with no reader fills
    // its buffer and BLOCKS the child -- which for a sim peer means the cell silently stops
    // being simulated, the same symptom this supervisor exists to prevent.
    //
    // At debug so the default operator view stays readable (OpenMW is verbose at startup),
    // except lines naming a real fault, which ride at warn so they surface without anyone
    // having predicted they would be wanted. Tagged with the cell key: several peers run at
    // once and untagged lines from different cells cannot be told apart.
    //
    // DEDUPED PER SECOND (backlog 329). A per-actor-per-frame Lua error is the same line
    // thousands of times a minute; forwarding each one starved the tick and rotated the log
    // away. The first occurrence goes out at once; repeats within the second are counted and
    // flushed as one line with the count. Bounded: a stream of DISTINCT lines is not a loop.
    const repeats = new Map<string, { level: 'warn' | 'info' | 'debug'; n: number }>();
    const flush = (): void => {
      for (const [text, r] of repeats) if (r.n > 0) log(r.level, 'simpeer.output', { key, text, times: r.n });
      repeats.clear();
    };
    const flushTimer = guardedInterval('simpeer_output', flush, 1000);
    flushTimer.unref();
    child.once('exit', () => { clearInterval(flushTimer); flush(); });
    const forward = (stream: NodeJS.ReadableStream | null | undefined, isErr: boolean): void => {
      if (!stream) return;
      let pending = '';
      stream.on('data', guarded('simpeer_line', (chunk: Buffer) => { // finding 568
        const text = chunk.toString();
        if (isErr) stderrTail = (stderrTail + text).slice(-4000);
        pending += text;
        const parts = pending.split(NEWLINE);
        pending = parts.pop() ?? '';
        // A peer emitting one enormous line must not grow this without bound.
        if (pending.length > 8192) pending = pending.slice(-8192);
        for (const line of parts) {
          const t = line.trim();
          if (t === '') continue;
          if (this.deps.onLine) {
            try { this.deps.onLine(t); } catch (err) { log('error', 'simpeer.on_line_failed', { key, error: String(err) }); }
          }
          const bad = /fatal|error|exception|terminate|assert/i.test(t);
          // Our own "[mp]" lines are the peer narrating multiplayer decisions (party level,
          // avatar equipment, spawns): info, so an operator's world log and the harness can
          // see them without turning the engine's whole debug firehose on.
          const ours = t.includes('[mp]');
          const text = t.slice(0, 1000);
          const seen = repeats.get(text);
          if (seen) { seen.n++; continue; }
          // OT3-278: the per-swing / per-grant triage lines ride at debug unless asked for (triage.ts);
          // OT3-1078: a sample of the hit rolls and every doc-stats line still reach the log.
          const level = bad ? 'warn' : ours ? (isPeerTriageLine(t) ? peerTriageLevel(t) : 'info') : 'debug';
          if (repeats.size < 256) repeats.set(text, { level, n: 0 });
          log(level, 'simpeer.output', { key, text });
        }
      }));
    };
    forward(child.stdout, false);
    forward(child.stderr, true);

    child.on('exit', (code, signal) => {
      // Only act if this is still the CURRENT peer for the key: a stop() followed by a
      // restart must not have the old process's exit reap the new one.
      if (this.peers.get(peer.key) !== peer) return;
      if (peer.stopping) {
        if (peer.killTimer) clearTimeout(peer.killTimer);
        this.peers.delete(peer.key);
        log('info', 'simpeer.stopped', { key: peer.key });
        return;
      }
      // The reason, not just the fact. Without this the only evidence of a peer dying on
      // startup was a spawn/crash pair repeating forever with no cause attached.
      const lines = stderrTail.split('\n').filter((l) => l.trim() !== '');
      const fatal = lines.filter((l) => /fatal|error|exception|terminate/i.test(l)).slice(-3);
      this.crashed(peer, {
        code: code ?? -1, signal: signal ?? '',
        ...(fatal.length > 0 ? { fatal: fatal.join(' | ') } : {}),
        ...(fatal.length === 0 && lines.length > 0 ? { lastOutput: lines.slice(-2).join(' | ') } : {}),
      });
    });
    // A spawn that fails asynchronously (ENOENT on a configured binary) emits `error` and no
    // `exit`: the entry used to stay in `peers` with no helloAt, ensure() saw "existing", and
    // the supervisor was wedged in silence. Treat it as the crash it is.
    child.on('error', (err) => {
      log('error', 'simpeer.child_error', { key, error: String(err) });
      if (this.peers.get(peer.key) === peer && !peer.stopping) this.crashed(peer, { error: String(err) });
    });
  }

  // Unexpected death: drop the entry and back off before the next ensure() may respawn.
  // Consecutive deaths inside the start window (startTimeoutMs + 60 s of spawn) escalate the
  // backoff and, past CRASH_LOOP_LIMIT, disable the peer: a full retail load per cycle for
  // ever helps nobody, and the log says why instead of a spawn/crash pair repeating.
  private crashed(peer: Peer, why: { code?: number; signal?: string; error?: string; fatal?: string; lastOutput?: string }): void {
    const key = peer.key;
    if (peer.killTimer) clearTimeout(peer.killTimer);
    this.peers.delete(key);
    metrics.simPeerCrashed.inc({});
    const early = this.now() - peer.startedAt < this.deps.settings.startTimeoutMs + 60_000;
    // Finding 867: one that had been up and running is no loop, and every player is looking at a still world.
    const ran = !early && peer.helloAt !== undefined;
    const streak = early ? (this.crashStreak.get(key) ?? 0) + 1 : ran ? 0 : 1;
    this.crashStreak.set(key, streak);
    const table = SimPeerSupervisor.CRASH_BACKOFF_MS;
    const backoff = ran ? SimPeerSupervisor.RAN_BACKOFF_MS
      : Math.max(this.deps.settings.restartBackoffMs, table[Math.min(streak, table.length) - 1]!);
    this.blockedUntil.set(key, this.now() + backoff);
    log('error', 'simpeer.crashed', { key, streak, backoffMs: backoff, ...why });
    // OT3-862: the exit itself, so a kill from outside (OOM, operator) is not blamed on an input.
    const exit = why.error !== undefined ? { error: why.error } : { code: why.code ?? -1, signal: why.signal ?? '' };
    try { this.deps.onCrash?.(key, exit); } catch (err) { log('error', 'simpeer.on_crash_failed', { key, error: String(err) }); }
    if (this.disabled !== undefined) {
      this.disablePermanently(this.disabled.reason); // a failed recovery probe: back off further
    } else if (streak >= SimPeerSupervisor.CRASH_LOOP_LIMIT) {
      // Finding 617: another peer is up and simulating, so this is one slot's trouble, not the supervisor's.
      // disablePermanently stops EVERY peer. This key alone waits out its backoff (now the longest) and is
      // tried again; its cells fail over to the others meanwhile (cluster.ts). None healthy: as before.
      const othersUp = [...this.peers.values()].filter((p) => p.helloAt !== undefined && !p.stopping).length;
      log('error', 'simpeer.crash_loop', { key, streak, othersUp, retryInMs: backoff });
      if (othersUp === 0) this.disablePermanently(`crash loop: ${streak} early exits in a row`);
    }
  }

  // Reaps peers whose idle deadline has passed. Called on a timer by start(), and directly
  // by tests so reaping is assertable without waiting real seconds.
  // Called when a system peer completes its hello. Distinguishes "still loading retail data"
  // (normal, takes tens of seconds) from "wedged and never coming up".
  noteHello(key: string): void {
    const peer = this.peers.get(key);
    if (peer && peer.helloAt === undefined) {
      peer.helloAt = this.now();
      log('info', 'simpeer.ready', { key, startupMs: peer.helloAt - peer.startedAt });
      if (this.disabled !== undefined) {
        // OT3-278: a peer made it all the way in. The outage is over; the next pass starts the
        // other regions and the spare as usual.
        log('info', 'simpeer.recovered', { key, reason: this.disabled.reason, attempts: this.disabled.attempts, downMs: peer.helloAt - this.disabled.since });
        this.disabled = undefined;
        this.crashStreak.clear();
        this.blockedUntil.clear();
      }
    }
  }

  sweep(): void {
    const cutoff = this.now() - this.deps.settings.idleReapMs;
    // A peer that never reached hello is not simulating anything — it is a ~360 MB process
    // holding a slot. Without this it would sit there indefinitely, because the idle reaper
    // only counts players and the crash backoff only fires on an EXIT that never comes.
    const startCutoff = this.now() - this.deps.settings.startTimeoutMs;
    for (const peer of [...this.peers.values()]) {
      if (peer.helloAt === undefined && peer.startedAt <= startCutoff) {
        metrics.simPeerRefused.inc({ reason: 'start_timeout' });
        log('error', 'simpeer.start_timeout', {
          key: peer.key, waitedMs: this.now() - peer.startedAt,
        });
        this.stop(peer.key);
        // A wedged recovery probe is a failed attempt: back off from NOW (OT3-278).
        if (this.disabled !== undefined) this.disablePermanently(this.disabled.reason);
      }
    }
    for (const peer of [...this.peers.values()]) {
      if (peer.idleSince !== undefined && peer.idleSince <= cutoff) {
        metrics.simPeerReaped.inc({});
        log('info', 'simpeer.reaped', { key: peer.key, idleMs: this.now() - peer.idleSince });
        this.stop(peer.key);
      }
    }
  }

  startSweeper(intervalMs = 15_000): void {
    if (this.sweepTimer) return;
    this.sweepTimer = guardedInterval('simpeer_sweep', () => this.sweep(), intervalMs);
    this.sweepTimer.unref();
  }

  stop(key: string): void {
    const peer = this.peers.get(key);
    if (!peer) return;
    peer.stopping = true;
    // SIGTERM: the peer is a client, so a clean disconnect lets the server release its
    // authority through the ordinary leave path rather than waiting for liveness to notice.
    peer.child.kill('SIGTERM');
    // THEN SIGKILL. The headless engine does not exit on TERM (measured 2026-09-02 in the
    // harness, and again 2026-09-04: six ~360 MB peers from finished scenarios still running
    // an hour later). Without this the exit handler never runs, the entry stays in `peers`
    // as `stopping`, ensure() sees "existing" and returns, the idle reaper frees nothing, and
    // every zombie counts against maxPeers until at_cap refuses a peer to a live world.
    peer.killTimer = guardedTimeout('simpeer_kill', () => {
      if (this.peers.get(key) !== peer) return;
      log('warn', 'simpeer.kill_escalated', { key, graceMs: SimPeerSupervisor.STOP_GRACE_MS });
      try { peer.child.kill('SIGKILL'); } catch { /* already gone */ }
    }, SimPeerSupervisor.STOP_GRACE_MS);
    peer.killTimer.unref?.();
  }
  /** How long a peer gets to leave cleanly after SIGTERM before it is killed outright. Public
   *  so a test can shorten it; WorldSupervisor.STOP_GRACE_MS is the same idea one layer up. */
  static STOP_GRACE_MS = 5_000;

  // Shutdown: stop everything and stop sweeping. Safe to call twice.
  stopAll(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = undefined;
    // SIGKILL outright: the server is exiting, so nobody is left to receive a clean leave and
    // the escalation timer in stop() would never get to fire.
    for (const peer of [...this.peers.values()]) {
      peer.stopping = true;
      try { peer.child.kill('SIGKILL'); } catch { /* already gone */ }
    }
  }
}

function defaultSpawner(binary: string): Spawner {
  // 'ignore' discarded the peer's stderr, so a peer that crash-looped every 20 seconds left
  // no trace of WHY — the fatal line only appeared by running the exact command by hand. Pipe
  // it and surface the tail on exit: a supervised child that can die must not die silently.
    // stdout is PIPED now rather than discarded. OpenMW writes most of its own log there, so
    // throwing it away left the process actually simulating the world as the one component
    // nobody could see. Both streams are forwarded into the structured log; see start().
  // OT3-500: pinned through taskset (util-linux, in the ubuntu runtime image). The peer is mostly
  // one thread, so one core each keeps two peers (and Node) from trading a core's cache.
  return (_key, env, args, opts) => opts?.cpu !== undefined
    ? spawn('taskset', ['-c', String(opts.cpu), binary, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: false })
    : spawn(binary, args, { env, stdio: ['ignore', 'pipe', 'pipe'], detached: false });
}
