// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// In-process metric registry + Prometheus text renderer. No dep, by design (the server
// ships only ws/argon2/smol-toml). Process-global like log.ts: subsystems import the
// counters directly instead of threading a registry through every constructor.
//
// Cardinality is the only real hazard here, so every label value is drawn from a closed
// set defined in this file — never from client input.

import { monitorEventLoopDelay } from 'node:perf_hooks';
import { log } from './log';

type Labels = Record<string, string>;

interface Series {
  labels: Labels;
  value: number;
}

// Prometheus escaping for label VALUES only; names are code-supplied constants.
function escapeLabel(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

// OT3-195: there is one world, so no series carries a world= label. Per-capacity series
// (players, peers) are labelled by `region` at their call sites instead; the gateway's
// /metrics fold dedupes same-named series by summing (gateway/directory.ts).
function renderLabels(labels: Labels, extra?: [string, string]): string {
  const parts = Object.keys(labels)
    .sort()
    .map((k) => `${k}="${escapeLabel(labels[k]!)}"`);
  if (extra) parts.push(`${extra[0]}="${escapeLabel(extra[1])}"`);
  return parts.length === 0 ? '' : `{${parts.join(',')}}`;
}

function seriesKey(labels: Labels): string {
  return Object.keys(labels)
    .sort()
    .map((k) => `${k}${labels[k]}`)
    .join('');
}

/** Finding 1022: seriesKey for the right labels when there are none or one, without the arrays (some counters move
 *  for every message sent); \x1e is its separator. Undefined: more labels, or not the right ones; the long way decides. */
function quickKey(names: readonly string[], labels: Labels): string | undefined {
  if (names.length > 1) return undefined;
  let n = 0;
  for (const k in labels) if (++n > names.length || k !== names[0]) return undefined;
  return n !== names.length ? undefined : n === 0 ? '' : `${names[0]}\x1e${labels[names[0]!]}`;
}

// A metric with the wrong label set is a coding bug, but this server has been bitten by
// silent failures often enough that it warns loudly and drops rather than throwing on a
// hot path (or, worse, minting a junk series).
function checkLabels(metric: string, labelNames: readonly string[], labels: Labels): boolean {
  const got = Object.keys(labels);
  if (got.length !== labelNames.length || got.some((k) => !labelNames.includes(k))) {
    log('warn', 'metrics.bad_labels', { metric, want: labelNames.join(','), got: got.join(',') });
    return false;
  }
  return true;
}

// Exported (with the concrete classes) so a metric can be built and rendered standalone:
// constructing one does NOT register it, so tests never pollute the process registry.
abstract class Metric {
  constructor(
    readonly name: string,
    readonly help: string,
    readonly labelNames: readonly string[],
  ) {}
  abstract render(out: string[]): void;
  abstract reset(): void;

  // Convenience for standalone use; renderMetrics() batches into one array instead.
  toText(): string {
    const out: string[] = [];
    this.render(out);
    return out.join('\n') + '\n';
  }
}

export class Counter extends Metric {
  private series = new Map<string, Series>();

  inc(labels: Labels = {}, by = 1): void {
    const quick = quickKey(this.labelNames, labels);
    if (quick === undefined && !checkLabels(this.name, this.labelNames, labels)) return;
    if (!Number.isFinite(by) || by < 0) {
      log('warn', 'metrics.bad_value', { metric: this.name, value: String(by) });
      return;
    }
    const key = quick ?? seriesKey(labels);
    const s = this.series.get(key);
    if (s) s.value += by;
    else this.series.set(key, { labels: { ...labels }, value: by });
  }

  // Test/introspection accessor; undefined = the series has never been touched.
  get(labels: Labels = {}): number | undefined {
    return this.series.get(seriesKey(labels))?.value;
  }

  render(out: string[]): void {
    out.push(`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} counter`);
    // An unlabelled counter still reports 0 so dashboards have a series from boot; a
    // labelled one cannot (the label space is only known once it is hit).
    if (this.series.size === 0 && this.labelNames.length === 0) out.push(`${this.name}${renderLabels({})} 0`);
    for (const s of this.series.values()) out.push(`${this.name}${renderLabels(s.labels)} ${s.value}`);
  }

  reset(): void {
    this.series.clear();
  }
}

interface HistSeries {
  labels: Labels;
  counts: number[]; // per-bucket (non-cumulative); rendered cumulatively
  sum: number;
  count: number;
}

export class Histogram extends Metric {
  private series = new Map<string, HistSeries>();

  constructor(name: string, help: string, labelNames: readonly string[], readonly buckets: readonly number[]) {
    super(name, help, labelNames);
  }

  observe(labels: Labels, value: number): void {
    const quick = quickKey(this.labelNames, labels);
    if (quick === undefined && !checkLabels(this.name, this.labelNames, labels)) return;
    if (!Number.isFinite(value) || value < 0) {
      log('warn', 'metrics.bad_value', { metric: this.name, value: String(value) });
      return;
    }
    const key = quick ?? seriesKey(labels);
    let s = this.series.get(key);
    if (!s) {
      s = { labels: { ...labels }, counts: new Array<number>(this.buckets.length).fill(0), sum: 0, count: 0 };
      this.series.set(key, s);
    }
    s.sum += value;
    s.count += 1;
    for (let i = 0; i < this.buckets.length; i++) {
      if (value <= this.buckets[i]!) {
        s.counts[i]! += 1;
        break; // cumulative rendering folds the rest in
      }
    }
  }

  render(out: string[]): void {
    out.push(`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} histogram`);
    for (const s of this.series.values()) {
      let cumulative = 0;
      for (let i = 0; i < this.buckets.length; i++) {
        cumulative += s.counts[i]!;
        out.push(`${this.name}_bucket${renderLabels(s.labels, ['le', String(this.buckets[i])])} ${cumulative}`);
      }
      out.push(`${this.name}_bucket${renderLabels(s.labels, ['le', '+Inf'])} ${s.count}`);
      out.push(`${this.name}_sum${renderLabels(s.labels)} ${s.sum}`);
      out.push(`${this.name}_count${renderLabels(s.labels)} ${s.count}`);
    }
  }

  reset(): void {
    this.series.clear();
  }
}

// Gauges are pulled at scrape time from live state (the roster), never counted up and
// down — an off-by-one in a teardown path must not be able to strand the value.
export class Gauge extends Metric {
  private collectors = new Set<() => number>();

  constructor(name: string, help: string) {
    super(name, help, []);
  }

  // Returns an unregister handle: a test (or an embedder) may run several servers in one
  // process, and each must stop contributing when it closes. Values sum across them.
  addCollector(fn: () => number): () => void {
    this.collectors.add(fn);
    return () => this.collectors.delete(fn);
  }

  render(out: string[]): void {
    let total = 0;
    for (const fn of this.collectors) {
      const v = fn();
      if (!Number.isFinite(v)) {
        log('warn', 'metrics.bad_value', { metric: this.name, value: String(v) });
        continue;
      }
      total += v;
    }
    out.push(`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} gauge`, `${this.name}${renderLabels({})} ${total}`);
  }

  reset(): void {
    // Collectors are live wiring, not accumulated counts: a metrics reset must not
    // silently unhook a running server's roster.
  }
}

// A gauge whose series are labelled (per region). Collectors return the whole series list at
// scrape time, so a region that disappears simply stops being reported.
export class LabeledGauge extends Metric {
  private collectors = new Set<() => { labels: Labels; value: number }[]>();

  addCollector(fn: () => { labels: Labels; value: number }[]): () => void {
    this.collectors.add(fn);
    return () => this.collectors.delete(fn);
  }

  render(out: string[]): void {
    out.push(`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} gauge`);
    for (const fn of this.collectors) {
      for (const s of fn()) {
        if (!Number.isFinite(s.value) || !checkLabels(this.name, this.labelNames, s.labels)) continue;
        out.push(`${this.name}${renderLabels(s.labels)} ${s.value}`);
      }
    }
  }

  reset(): void {
    // live wiring, like Gauge
  }
}

// OT3-189: the items gained most (by count) over the current and previous window, top N only,
// so the label set stays bounded whatever ids arrive. Ids are inventory record ids that passed
// the declaration checks (known records wherever the content table is loaded).
export class TopMovers extends Metric {
  private cur = new Map<string, number>();
  private prev = new Map<string, number>();
  private rolledAt?: number;

  constructor(name: string, help: string, readonly top = 10, readonly windowMs = 3_600_000) {
    super(name, help, ['item']);
  }

  private roll(now: number): void {
    this.rolledAt ??= now;
    if (now - this.rolledAt < this.windowMs) return;
    this.prev = now - this.rolledAt >= 2 * this.windowMs ? new Map() : this.cur;
    this.cur = new Map();
    this.rolledAt = now;
  }

  add(item: string, n: number, now = Date.now()): void {
    this.roll(now);
    this.cur.set(item, (this.cur.get(item) ?? 0) + n);
  }

  /** The top N over the current + previous window, most gained first (OT3-192 Economy page). */
  topItems(now = Date.now()): { item: string; n: number }[] {
    this.roll(now);
    const sum = new Map(this.prev);
    for (const [k, v] of this.cur) sum.set(k, (sum.get(k) ?? 0) + v);
    return [...sum].sort((a, b) => b[1] - a[1]).slice(0, this.top).map(([item, n]) => ({ item, n }));
  }

  render(out: string[], now = Date.now()): void {
    out.push(`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} gauge`);
    for (const { item, n } of this.topItems(now)) out.push(`${this.name}${renderLabels({ item })} ${n}`);
  }

  reset(): void {
    this.cur.clear();
    this.prev.clear();
    this.rolledAt = undefined;
  }
}

// OT3-440: THE EFFECT CENSUS. Counts by an id that is NOT from a closed set (a script id, a cell
// key, a record id), which the rule at the top of this file forbids for a plain Counter. So the
// label space is bounded here instead: per (event, by) the `top` ids with the highest counts are
// rendered under their own id and everything else is summed as id="other". At most `maxTracked`
// ids are remembered per (event, by); a new id past that goes straight to "other". Ids are
// lowercased and cut to MAX_CENSUS_ID characters (a script id is a client or peer string).
// Because the named set is chosen per scrape, an id can move between its own series and "other":
// sum by (event, by) is monotonic, a single id's series is a census reading, not a rate() input.
export const MAX_CENSUS_ID = 96;
export type CensusBy = 'script' | 'cell' | 'record' | 'why';
export interface CensusRow { event: string; by: string; id: string; n: number }

export class Census extends Metric {
  private groups = new Map<string, { event: string; by: string; ids: Map<string, number>; overflow: number }>();

  constructor(name: string, help: string, readonly top = 200, readonly maxTracked = 4096) {
    super(name, help, ['event', 'by', 'id']);
  }

  static id(raw: unknown): string {
    const s = typeof raw === 'string' ? raw.trim().toLowerCase().slice(0, MAX_CENSUS_ID) : '';
    return s === '' ? 'none' : s === 'other' ? '_other' : s;
  }

  add(event: string, by: CensusBy, rawId: unknown, n = 1): void {
    if (!Number.isFinite(n) || n <= 0) return;
    const gk = `${event}\0${by}`;
    let g = this.groups.get(gk);
    if (!g) this.groups.set(gk, (g = { event, by, ids: new Map(), overflow: 0 }));
    const id = Census.id(rawId);
    const cur = g.ids.get(id);
    if (cur === undefined && g.ids.size >= this.maxTracked) g.overflow += n;
    else g.ids.set(id, (cur ?? 0) + n);
  }

  get(event: string, by: CensusBy, rawId: unknown): number | undefined {
    return this.groups.get(`${event}\0${by}`)?.ids.get(Census.id(rawId));
  }

  /** What a scrape shows: per (event, by) the top ids, most first (ties by id), then "other". */
  rows(): CensusRow[] {
    const out: CensusRow[] = [];
    for (const g of this.groups.values()) {
      const sorted = [...g.ids].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      let other = g.overflow;
      sorted.forEach(([id, n], i) => { if (i < this.top) out.push({ event: g.event, by: g.by, id, n }); else other += n; });
      if (other > 0) out.push({ event: g.event, by: g.by, id: 'other', n: other });
    }
    return out;
  }

  render(out: string[]): void {
    out.push(`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} counter`);
    for (const r of this.rows()) out.push(`${this.name}${renderLabels({ event: r.event, by: r.by, id: r.id })} ${r.n}`);
  }

  reset(): void {
    this.groups.clear();
  }
}

const registry: Metric[] = [];

function reg<T extends Metric>(m: T): T {
  registry.push(m);
  return m;
}

// ------------------------------------------------------------------- metrics

const SECONDS_FAST = [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5] as const;
const SECONDS_JOIN = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60] as const;

export const metrics = {
  connOpened: reg(new Counter('opentes3_connections_opened_total', 'WebSocket sessions accepted.', [])),
  // reason: ip_banned | ip_cap | no_subprotocol
  connRefused: reg(
    new Counter('opentes3_connections_refused_total', 'Sockets refused before the session state machine ran.', ['reason']),
  ),
  // code: a PROTOCOL.md DisconnectCode, or CLIENT_CLOSE when the socket simply went away
  // (alt-F4, tab close, network drop) — that path never calls disconnect().
  disconnects: reg(new Counter('opentes3_disconnects_total', 'Sessions closed, by disconnect code.', ['code'])),
  // Its own series rather than a disconnect code: terminate() also runs the CLIENT_CLOSE
  // path, and one dead socket must not be counted twice in the disconnect total.
  pongTimeouts: reg(new Counter('opentes3_pong_timeout_drops_total', 'Sockets reaped by the ping keepalive.', [])),
  // budget: msgs | bytes | login (these disconnect) | move_shed | actor_shed (these drop the
  // frame and keep the session — see Connection.onMessage).
  outboxEvents: reg(new Counter('opentes3_outbox_events_total', 'OT3-278: stamped one-shot events, by verdict (apply, dup = replay of an applied one, gap = seqs skipped).', ['verdict'])),
  pvpPairsDrift: reg(new Counter('opentes3_pvp_pairs_drift_total', 'OT3-525: PvpPairs answers the slow reconcile found out of step with the kept table (an input the change keys missed); 0 is healthy.', [])),
  rateLimited: reg(new Counter('opentes3_rate_limited_total', 'Rate-limit trips, by which budget ran out.', ['budget'])),
  avatarSoulKept: reg(new Counter('opentes3_avatar_soul_kept_total', 'OT3-1475: peer avatar reports that read a gem empty the record holds filled; the soul was kept and the body told again.', [])),
  avatarItemLayoutSkipped: reg(new Counter('opentes3_avatar_item_layout_skipped_total', 'Peer item-state buckets left out because the avatar held a different count than the doc (backlog 507).', [])),

  // Actor batches dropped on arrival. 'not_holder' is the anti-cheat surface: a client
  // authoring NPC state for a cell it does not hold. A steady non-zero rate from one
  // player is a modified client, not a race — the ordinary causes (a handoff in flight,
  // a frame already queued when authority moved) are bursty and self-limiting.
  // Phase H4 sim-peer lifecycle. simPeerRefused is the one to alert on: 'at_cap' means the
  // box is full and somebody's world is running without a peer (falling back to client
  // authority), which is a capacity signal rather than an error.
  // OT3-63: seconds since tools/backup-sqlite.mjs last wrote a good snapshot; -1 = never.
  backupAgeSec: reg(new Gauge('opentes3_backup_age_seconds', 'Seconds since the last good SQLite backup (-1 = none yet).')),
  simPeerRunning: reg(new Gauge('opentes3_simpeer_running', 'Headless simulation peers currently up.')),
  simPeerSpawned: reg(new Counter('opentes3_simpeer_spawned_total', 'Headless simulation peers started.', [])),
  simPeerReaped: reg(new Counter('opentes3_simpeer_reaped_total', 'Sim peers stopped after going idle.', [])),
  simPeerCrashed: reg(new Counter('opentes3_simpeer_crashed_total', 'Sim peers that exited unexpectedly.', [])),
  // OT3-278 (core/peerquarantine.ts): sessions whose forwarded messages were in flight at a peer
  // crash, and those disconnected for being in flight at two crashes inside the window.
  peerCrashImplicated: reg(new Counter('opentes3_peer_crash_implicated_total', 'Sessions with messages in flight to the sim peer when it crashed.', [])),
  peerQuarantined: reg(new Counter('opentes3_peer_quarantined_total', 'Sessions disconnected for being in flight at repeated sim peer crashes.', [])),
  // OT3-391: client-originated events matching a poison signature (in flight at repeated peer
  // crashes); mode=enforce were dropped, mode=observe forwarded anyway.
  peerPoison: reg(new Counter('opentes3_peer_poison_total', 'Events bound for the sim peer that matched a poison signature.', ['mode'])),
  simPeerRefused: reg(
    new Counter('opentes3_simpeer_refused_total', 'Sim peer starts declined.', ['reason'])),
  // OT3-278: is anything simulating this world, and for how long has nothing been. Alert on
  // opentes3_world_simulated == 0 for longer than a restart (a few minutes); simpeer_disabled = 1
  // means the supervisor is in its slow recovery loop and the log line simpeer.disabled says why.
  worldSimulated: reg(new Gauge('opentes3_world_simulated', '1 while a sim peer is in the world simulating it, 0 during an outage (worlds with no peer configured report 1).')),
  worldUnsimulatedSec: reg(new Gauge('opentes3_world_unsimulated_seconds', 'Seconds the current sim outage has lasted (0 while simulated).')),
  simPeerDisabled: reg(new Gauge('opentes3_simpeer_disabled', '1 while the sim peer supervisor is disabled and retrying on its slow recovery backoff.')),
  simOutageRefused: reg(new Counter('opentes3_sim_outage_refused_total', 'Joins refused because nothing simulates the world.', [])),
  // OT3-308: entries refused by the admission valve ([simPeer] admitHeldCellsPerPeer / admitMinSimReal).
  simBusyRefused: reg(new Counter('opentes3_sim_busy_refused_total', 'World entries refused (transient SERVER_FULL) because the sim peer that would load the new cells is at its cell budget or below its sim/real floor.', ['why'])),
  // OT3-301: the same, per region of a [[simPeer.regions]] world (a region nobody stands in is 0).
  simPeerSlowRestarts: reg(new Counter('opentes3_simpeer_slow_restarts_total', 'Region peers restarted for running far below real time ([simPeer] slowRestart).', ['region'])),
  regionUnsimulatedSec: reg(new LabeledGauge('opentes3_region_unsimulated_seconds', 'Seconds the region has been needed (players in it) with no sim peer (0 while simulated or unoccupied).', ['region'])),

  // GATEWAY-ONLY (these render on the gateway process, which supervises worlds; a world
  // process leaves them at zero). worldRefused is the one to alert on: reason="memory" (the
  // static price), "mem" (measured RSS past the budget) or "cpu" (loadavg past the cores, #270)
  // means the box is full and a player was told to come back later, which is honest but is
  // also the signal to provision. Without it the only evidence of a full platform was a 503 the player
  // saw and nobody else did.
  // Peers are what spend the RAM (one per occupied cell, ~487 MB each); graph this against
  // the host's memory.
  gatewayPeersRunning: reg(new Gauge('opentes3_gateway_peers_running', 'Sim peers across every supervised world (normally one per world).')),
  worldRefused: reg(
    new Counter('opentes3_world_refused_total', 'World starts declined.', ['reason'])),

  // Move frames REFUSED (not merely counted) after sustained implausibility in the shared
  // lobby. Distinct from implausibleMoves, which counts the signal wherever it fires: this one
  // only rises where the server actually declined to move somebody.
  // Drops REFUSED for conservation, as opposed to unownedDrops which counts the signal
  // wherever it fires. Only rises where [economy] refuseUnownedDrops is on.
  unownedDropsRefused: reg(
    new Counter('opentes3_unowned_drops_refused_total', 'Object drops refused: the sender does not hold the item.', [])),

  // Non-adjacent exterior cell changes over [limits] farTravelPerMin. Rises where a client is
  // hopping the map faster than any spell or silt strider allows.
  farTravelRefused: reg(
    new Counter('opentes3_far_travel_refused_total', 'Cell changes refused: teleporting across the grid too often.', [])),
  // #361: same-cell jumps beyond a room with no cast/door/conversation/respawn to explain them.
  // OT3-278: cell changes through a load (either side an interior, or a far exterior jump) over
  // [limits] cellLoadsPer10s. Each one makes the shared peer load a cell; honest doors never get near.
  cellLoadRefused: reg(
    new Counter('opentes3_cell_load_refused_total', 'Cell changes refused: loading cells faster than doors allow.', [])),
  cellChangeRefused: reg(
    new Counter('opentes3_cell_change_refused_total', 'Same-cell teleports refused: nothing seen that explains the jump.', [])),

  // OT3-189 (core/economy.ts): gold into / out of player inventories by source (loot |
  // merchant | quest | trade | admin | other). A dupe is a spike, usually on 'other'.
  goldIn: reg(new Counter('opentes3_gold_in_total', 'Gold entering player inventories, by source.', ['source'])),
  goldOut: reg(new Counter('opentes3_gold_out_total', 'Gold leaving player inventories, by source.', ['source'])),
  // OT3-278 (core/itemsource.ts, observe only): every count increase a declaration shows, by
  // whether a server-seen event explains it. result: explained | unobservable-source-likely |
  // unexplained; source: the credit or benign class (pickup, container, trade, staff, reward,
  // quest, script, chargen, baseline, bound, crafted, gold_<hint>, purchase_*; OT3-314: barter,
  // grant, harvest, alchemy), 'none' if unexplained.
  itemIncrease: reg(new Counter('opentes3_item_increase_total', 'Inventory count increases, by whether a server-seen source explains them.', ['result', 'source'])),
  // OT3-513 (core/departures.ts, [economy] redeclareCheck): a declared gain of an id that left the
  // pack by a server-executed trade give / drop / put, with no server-seen way back. basis: what
  // an honest explanation could have been (client_credit, gold_hint, gold_fell, none).
  itemRedeclared: reg(new Counter('opentes3_item_redeclared_total', 'Declared gains of an item that recently left the pack by a server-executed transfer (the redeclare dupe), by mode and possible honest basis.', ['mode', 'basis'])),
  itemRedeclaredCount: reg(new Counter('opentes3_item_redeclared_items_total', 'Item count of those redeclared gains (gold in coins), by mode.', ['mode'])),
  itemRedeclareWithdrawn: reg(new Counter('opentes3_item_redeclare_withdrawn_total', 'Observed redeclares of a dropped or put item withdrawn because its take or pickup landed after the declaration (OT3-1522).', [])),
  // OT3-314: what an `explained` rests on. exact = a credit naming the record id; wildcard = a
  // credit that names none (a content pickup from an older client, a journal entry); class = a
  // benign class (baseline, chargen, bound_*, an engine-minted id, a gold hint). The playtest
  // reads exact vs wildcard: everything on wildcard is a hole a cheat could ride.
  itemExplained: reg(new Counter('opentes3_item_explained_total', 'Explained inventory increases, by what the explanation rests on.', ['basis'])),
  // OT3-314: client-reported credits (ObjectTakeRequest itemId, BarterDone, ItemGain), by
  // kind and result (accepted | over_budget | invalid | implausible).
  itemCreditReports: reg(new Counter('opentes3_item_credit_reports_total', 'Client-reported item-source credits, by kind and result.', ['kind', 'result'])),
  itemMovers: reg(new TopMovers('opentes3_item_top_movers', 'Items gained most across players over the last 1-2 hours (top 10).')),

  movesRefused: reg(
    new Counter('opentes3_moves_refused_total', 'Player move frames refused for sustained implausible speed.', [])),

  // WHY THIS EXISTS: a dropped combat event is an attack that visibly did NOTHING. The
  // attacker's client has already cancelled its own damage (puppet.lua's onHit interceptor
  // returns false) before the server ever sees the hit, so a drop here costs the player the
  // whole swing — no damage, no miss, no sound — with nothing said to them. That is the
  // "my hits do not register" report, and until this counter existed an operator answering it
  // had only scattered warn lines to go on.
  // reason: cell has no authority holder | stale epoch | attacker not near the target cell |
  //         unknown target player | vetoed by a plugin | hit rate above any real client | ...
  // outcome: held | delivered | expired. A swing into a cell whose simulator is momentarily
  // absent is PARKED rather than discarded (the attacker's client already cancelled its own
  // damage, so a drop costs the whole attack). `held` rising with `delivered` is a peer
  // restarting and recovering; `held` rising with `expired` is a peer that is not coming back.
  combatHeld: reg(
    new Counter('opentes3_combat_held_total', 'Combat events parked while a cell had no simulator.', ['outcome'])),

  combatDropped: reg(
    new Counter('opentes3_combat_dropped_total', 'Combat events dropped, by reason. Each one is a swing the player lost.', ['reason'])),
  // OT3-500: blows a non-canonical region peer's creature landed on its copy of a player's avatar,
  // sent on to the peer that owns the player's cell. Zero with one region.
  combatBorderRouted: reg(
    new Counter('opentes3_combat_border_routed_total', 'Border hits on a non-canonical avatar routed to the canonical region peer.', [])),
  // OT3-501 (peer cluster Stage 2, [simPeer.cluster] only): cluster handovers between peers.
  // result: ok | timeout_load (the new peer never reported every cell loaded) | timeout_snapshot
  // (the old peer's fresh snapshot did not arrive in time) | aborted (the target peer went down).
  clusterHandovers: reg(
    new Counter('opentes3_cluster_handovers_total', 'Live cluster handovers between sim peers, by result.', ['result'])),
  // From the freeze (fresh snapshot asked of the old peer) to the grant on the new one.
  clusterHandoverGap: reg(
    new Histogram('opentes3_cluster_handover_gap_seconds', 'Freeze-to-grant time of a cluster handover.', [], [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 3, 5])),
  // why: cold (nobody in it, moved at once) | failover (its peer was down past the grace).
  clusterMoves: reg(
    new Counter('opentes3_cluster_moves_total', 'Clusters moved to another sim peer without a live handover, by why.', ['why'])),

  // OT3-283: who caused a quest / object event (core/causer.ts). source: human | peer |
  // peer_charid | unattributed | unknown. A rising peer `unattributed` is a script path the
  // engine does not yet follow to a player.
  eventCausers: reg(
    new Counter('opentes3_event_causers_total', 'Quest and object events by how their causing character was known.', ['event', 'source'])),
  // OT3-284: a sim peer's story-global write or journal entry with no causing character. With
  // the script-class table on, story state is a character's, so it is dropped, not credited by
  // fallback. kind: global | journal | journal_fallback (OT3-319: scriptClasses off, no death behind it)
  // | reset (OT3-278: a story value the peer held for a character who left, set back to 0).
  // | kill_echo (OT3-1480: the peer's copy of a kill's OnDeath counter, which the credited killer's own engine runs too).
  peerStoryDropped: reg(
    new Counter('opentes3_peer_story_dropped_total', 'Sim-peer story-global writes and journal entries dropped for naming no character.', ['kind'])),
  // OT3-278: private script spawns (a sleeper's assassin, a summon a client-run script placed).
  // result: placed | unasked (a holder named one nobody asked for: shared) | owner_left | timeout.
  privateSpawns: reg(
    new Counter('opentes3_private_spawns_total', 'Script-placed actors private to one character\'s world.', ['result'])),
  // OT3-278: a quest item from a quest actor's body given to a credited character (once).
  // result: owed (filed on the doc at the death) | granted | offline (away when it fell due:
  // kept, paid at their next join; OT3-337).
  questCorpseLoot: reg(
    new Counter('opentes3_quest_corpse_loot_total', 'Quest items from a quest actor\'s body given to a credited character.', ['result'])),
  // OT3-278 (weather): a quest script's ModRegion / ChangeWeather is the character's own sky
  // ([sharing] weatherOverrides = "character"). kind: modregion | weather; result: stored (a
  // character's override) | peer_dropped (the sim peer's copy of a client script: never the
  // shared sky) | capped (the character holds MAX_PERSONAL_REGIONS already).
  weatherOverride: reg(
    new Counter('opentes3_weather_override_total', 'Script weather changes kept per character instead of shared.', ['kind', 'result'])),
  // OT3-319: NPC locals with script classes off ([sharing] memberVarIsolation). result:
  // peer_attributed (a peer write after one character's touch went to that character only) |
  // own_not_overwritten (an unattributed peer value not pushed over a character's own) |
  // own_kept (a character's own var written while the peer drove it: kept, not refused) |
  // peer_echo_dropped (OT3-278: the peer's copy rewrote, on its own clock, a var the causer had
  // just written; classes off only) | peer_client_class_observed / peer_client_class_dropped
  // (OT3-340: a peer write of a client-class script's local, [sharing] peerClientLocals).
  memberVarIsolation: reg(
    new Counter('opentes3_member_var_isolation_total', 'NPC local-variable writes kept per character instead of shared.', ['result'])),
  // OT3-292: a client's kill-reached journal stage / OnDeath global reported by a bystander
  // (core/killeffects.ts; kind: journal | global | faction | topic | item (OT3-319), mode: observe | enforce).
  // Combat fix: casting plausibility, observe only (core/castcheck.ts; kind: paid | unpaid | rate).
  castCheck: reg(
    new Counter('opentes3_cast_check_total', 'Declared spell casts judged against magicka spent and cast rate (observe only).', ['kind'])),
  // OT3-384 (core/progresscheck.ts, observe only; kind: level_ok | level_no_skill | attr_ok | attr_no_level | progress_jump).
  progressCheck: reg(
    new Counter('opentes3_progress_check_total', 'Level-ups, attribute rises and progress counters judged against the skill increases behind them (observe only).', ['kind'])),
  // OT3-383: retail spell ids the client added to a book (result: chargen | caused:<cause> | uncaused; observe only).
  spellAddCheck: reg(
    new Counter('opentes3_spell_add_check_total', 'Retail spells added to a spellbook, by whether the server saw a way of learning them (observe only).', ['result'])),
  killEffectBystander: reg(
    new Counter('opentes3_kill_effect_bystander_total', 'Kill-reached quest effects reported by a client that neither made nor shares the kill.', ['kind', 'mode'])),
  // OT3-286: script effects reported by clients and peers (kind: additem | removeitem | setdelete
  // | lock | unlock | kill | move | ai | combat | unknown; result: accepted | invalid | out_of_reach).
  scriptEffects: reg(
    new Counter('opentes3_script_effects_total', 'Quest-script effects on world refs reported to the server (not applied yet).', ['kind', 'result'])),
  // OT3-291: client-class script orders on peer-owned actors (core/scriptorders.ts). kind: ai |
  // combat | aisetting | cast | spell | stat | resurrect | unknown; result: forwarded | peer |
  // unknown | out_of_reach | no_holder | own_holder | absent_in_phase | target | bounds |
  // duplicate | idempotent | rate | follower_owned | follower_cap.
  // OT3-307: a world script's pose, sound and message from the sim peer (core/scriptfx.ts).
  // event: ObjectPose | ScriptSound | ScriptMessage; result: relayed | to_causer | duplicate |
  // unattributed | rate | invalid | not_peer | not_holder.
  scriptFx: reg(
    new Counter('opentes3_script_fx_total', 'World-script poses, sounds and messages from the sim peer, by what became of them.', ['event', 'result'])),
  scriptOrders: reg(
    new Counter('opentes3_script_orders_total', 'Client-class script orders on peer-owned actors, by what became of them.', ['kind', 'result'])),
  // OT3-576 (OT3-535 decision 2): a human's unlock without the `hand` flag (its cell poll's
  // report of a script unlock, or a modified client) is never the shared lock's. result: own
  // (kept as the sender's own unlock) | noop (the shared row was already open).
  unflaggedUnlocks: reg(
    new Counter('opentes3_unflagged_unlocks_total', 'Human unlocks without the hand flag, kept per character instead of shared.', ['result'])),
  // OT3-267: requests refused because their target is not in the requester's phase of the cell.
  phaseRefused: reg(
    new Counter('opentes3_phase_refused_total', 'Requests on an actor/object absent from the requester\'s phase, refused.', ['event'])),
  // OT3-265: quest effects on phase-relevant refs (phase/capture.ts). result: captured | noop |
  // conflict | deduped (an unattributed or second copy of an attributed capture) | held |
  // world_unattributed (applied to the shared world after the hold) | unattributed (a
  // ScriptEffect nobody was named for) | transient (ai/combat: no fact).
  phaseCaptures: reg(
    new Counter('opentes3_phase_captures_total', 'Quest effects on phase-relevant refs, by what became of them.', ['kind', 'result'])),
  // OT3-287 (S7): a human's quest effect on a phase-relevant ref against the stage tables.
  // result: staged | near | ungated (gated by globals: accepted) | override | no_table |
  // unexpected_observed | unexpected_refused.
  questEffectChecks: reg(
    new Counter('opentes3_quest_effect_checks_total', 'Client quest effects checked against the build-time stage tables.', ['kind', 'result'])),
  // OT3-322 (H1/H2): a client-declared cure (attribute damage falling, a spell leaving the book)
  // with no server-seen cause. kind: attr_combat | attr_budget | attr_nocause | spell_nocause |
  // spell_protected (refused; attr_budget under enforce only), *_observed (cureCheck=observe:
  // applied anyway, counted; attr_budget_observed = past the no-cause budget, OT3-496).
  // OT3-322 (M1): an item's condition or charge rose with no repair/recharge cause in the same
  // report (core/playerstate.ts observeItemRestore). kind: condition | charge (observe only);
  // condition_over_max | charge_over_max: a declared value above the record maximum, clamped.
  itemRestoreUnexplained: reg(
    new Counter('opentes3_item_restore_unexplained_total', 'Client-declared item condition/charge rises with no cause in the same report.', ['kind'])),
  // OT3-278: FactionUpdate plausibility (core/quests.ts). why: unknown_faction | rank_bound |
  // multi_step | no_cause; result: observed | refused | clamped.
  factionChecks: reg(
    new Counter('opentes3_faction_checks_total', 'Client-declared faction changes that failed a plausibility check.', ['why', 'result'])),
  cureRefused: reg(
    new Counter('opentes3_cure_refused_total', 'Client-declared cures refused or observed without a cause.', ['kind'])),
  actorBatchRejected: reg(
    new Counter('opentes3_actor_batch_rejected_total', 'Inbound ActorMoveBatch frames dropped.', ['reason'])),
  // OT3-204: actors handed from one region peer to another at a border, and avatar reports
  // ignored because they came from a peer that is not the player's region peer.
  // OT3-1163: named runtime actors whose cell record moved with them (a crossing, or a death away from it).
  netRehomed: reg(
    new Counter('opentes3_net_actor_rehomed_total', 'Named runtime actors whose placed row moved to the cell they walked into or died in.', [])),
  actorHandoffs: reg(
    new Counter('opentes3_actor_region_handoffs_total', 'Actors handed to another region peer on a border crossing.', [])),
  avatarHandovers: reg(
    new Counter('opentes3_avatar_peer_handovers_total', 'Avatars handed to a new canonical sim peer (a border crossing, a cluster handover or failover): the character re-sent with its bars.', [])),
  avatarBatchRejected: reg(
    new Counter('opentes3_avatar_batch_rejected_total', 'Inbound AvatarMoveBatch frames dropped (only the world peer may author avatar poses).', ['reason'])),
  playerInputForwarded: reg(
    new Counter('opentes3_player_input_forwarded_total', 'PlayerInput frames forwarded to the world peer.', [])),
  playerInputDropped: reg(
    new Counter('opentes3_player_input_dropped_total', 'PlayerInput frames dropped.', ['reason'])),
  // kind: move | state | actor. OT3-725: entities a backed-up socket really lost -- entries of a
  // pending lossy frame cut by the 255-entry cap when a newer frame folded into it
  // (connection.ts mergeLossy). A fold that keeps every entity, or replaces a pose with a newer
  // one of the same entity, is not a loss: that is lossyCoalesced.
  backpressureDropped: reg(
    new Counter('opentes3_backpressure_dropped_total', 'Lossy outbound entities lost on a backed-up socket (pending frame over the 255-entry cap).', ['kind']),
  ),
  // kind: move | state | actor. Poses replaced in a pending lossy frame by a newer pose of the
  // same entity before the socket drained (latest state wins). A rising rate means a client is
  // behind; the receiver still ends at the newest pose.
  lossyCoalesced: reg(
    new Counter('opentes3_lossy_coalesced_total', 'Lossy outbound poses superseded by a newer pose of the same entity on a backed-up socket.', ['kind']),
  ),
  // kind: bad_lser | unknown_event | reserved_type | binary_before_in_world | internal_error
  protocolErrors: reg(new Counter('opentes3_protocol_errors_total', 'Malformed or out-of-state client frames.', ['kind'])),
  // op: register | login | resume; result: success | AUTH_FAILED | BANNED | RATE
  // OT3-192: SSO sign-ups refused before an account existed. reason: signup_limited (the
  // per-address budget, auth/signup.ts) | email_unverified | registration_disabled.
  signupRefused: reg(new Counter('opentes3_signup_refused_total', 'New-account sign-ups refused, by reason.', ['reason'])),
  auth: reg(new Counter('opentes3_auth_total', 'Authentication attempts, by operation and outcome.', ['op', 'result'])),
  // Counted apart from opentes3_auth_total because it is the outcome of the OTHER session:
  // the incoming auth still succeeded. Mirrors opentes3_disconnects_total{code="SUPERSEDED"}.
  authSuperseded: reg(new Counter('opentes3_auth_superseded_total', 'Live sessions displaced by a re-login.', [])),
  // Phase 3.6 anti-cheat telemetry. Counted, never enforced: the client authors its own
  // position, so these are the signal moderation acts on, not a physics engine.
  implausibleMoves: reg(
    new Counter('opentes3_implausible_moves_total', 'Pose updates exceeding the plausible-speed envelope.', []),
  ),
  implausibleGains: reg(
    new Counter('opentes3_implausible_gains_total',
      'Character-state declarations whose jump exceeds the plausible envelope.', ['kind']),
  ),
  unownedDrops: reg(
    new Counter('opentes3_unowned_drops_total',
      'ObjectSpawnRequests placing more of an item than the sender is believed to hold.', []),
  ),
  merchantGoldRefused: reg(
    new Counter('opentes3_merchant_gold_refused_total',
      'Merchant purse ops failing the barter check ([economy] merchantGoldCheck; refused only in enforce).', ['why', 'mode']),
  ),
  // OT3-386 (core/pickpocket.ts): the peer's detection roll on a pickpocket take, and the
  // per-character quest-item ledger on a take from a shared row. result: clear, detected_observed,
  // detected_refused, unrolled (no holder / timeout / peer could not resolve), quest_repeat_refused
  // (a pickpocket take of a quest item this character already took), quest_repeat_observed.
  pickpocketChecks: reg(
    new Counter('opentes3_pickpocket_checks_total',
      'Pickpocket takes judged by the peer roll and the quest-item ledger, by result.', ['result']),
  ),
  // OT3-965: a human's placement, by where its item state came from (record / picked / claim:
  // no record to judge by) and, for a claimed soul the record does not hold, result=forged_soul.
  dropStates: reg(
    new Counter('opentes3_drop_states_total',
      "Item states of human drops and placements, by source: the dropper's record, a picked-up soul, the claim (no record), or a forged soul dropped.", ['result']),
  ),
  // OT3-969: stateful stacks (wear, charge, soul) a human's container put moved from the record
  // into the row, or a take from the row onto the record, by op (put / take).
  containerItemStates: reg(
    new Counter('opentes3_container_item_states_total',
      'Stateful item stacks (wear, charge, soul) moved between a character record and a container row, by op.', ['op']),
  ),
  // OT3-968: declarations judged with no fresh peer avatar report (core/stalestates.ts): a raise
  // taken on a server-seen cause (repair, recharge, natural, picked) or a claim not believed,
  // counted once per distinct claim (kept_soul, kept_condition, kept_charge).
  staleItemStates: reg(
    new Counter('opentes3_item_state_stale_total',
      'Client item-state claims judged while the peer avatar report was stale: raises taken on a cause, and claims the record kept its value over.', ['result']),
  ),
  // OT3-972: container ops that named the moved stacks, by op and whether a named stack matched
  // one the record (put) or the row (take) holds (unmatched: today's tail / newest-first rule).
  containerNamedStacks: reg(
    new Counter('opentes3_container_named_stacks_total',
      'Container ops naming the moved stacks, by op (put / take) and result (matched / unmatched).', ['op', 'result']),
  ),
  // OT3-1022: a character record whose item states listed more units than its count held
  // (count = the states' units + the plain units, never fewer), trimmed back where it was found.
  itemStateOverflow: reg(
    new Counter('opentes3_item_state_overflow_total',
      "Character records whose item states listed more units than the record's count, trimmed, by the write that found it.", ['where']),
  ),
  // OT3-1022: a server-seen credit spent because the server wrote it into the record itself (a
  // take or pickup landing, a trade, a letter): it no longer explains a declared gain.
  itemCreditsApplied: reg(
    new Counter('opentes3_item_credits_applied_total',
      'Units of server-seen item credits spent because the server itself wrote them into the record, by path.', ['path']),
  ),
  // OT3-973: like staleItemStates (OT3-968), while the peer DOES report the avatar: a client raise of condition or
  // charge taken on a server-seen cause, or not believed (kept_condition, kept_charge).
  raisedItemStates: reg(
    new Counter('opentes3_item_state_raise_total',
      'Client item-state raises judged while the peer avatar report was fresh: raises taken on a cause, and claims the record kept its value over.', ['result']),
  ),
  unownedPuts: reg(
    new Counter('opentes3_unowned_puts_total',
      'Container puts of an item the sender is not believed to hold, by row kind and outcome.', ['row', 'result']),
  ),
  // OT3-379 (core/econstats.ts): the stock side of the economy, from a sliced pass over the saved
  // characters and cells. Values are those of the last complete pass (age: econScanAge, -1 =
  // none yet). scope: shared (a merchant's one purse) | character (each character's own view).
  econGoldSupply: reg(new Gauge('opentes3_econ_gold_supply', 'Gold held in saved characters\' inventories, summed (last complete pass).')),
  econCharacters: reg(new Gauge('opentes3_econ_characters', 'Saved characters the last economy pass read.')),
  econGoldPerCharacter: reg(new LabeledGauge('opentes3_econ_gold_per_character', 'Gold per saved character at a quantile (1 = the richest).', ['quantile'])),
  econPurseGold: reg(new LabeledGauge('opentes3_econ_merchant_purse_gold', 'Merchant purse gold, summed: what = now | origin (untouched).', ['scope', 'what'])),
  econPurses: reg(new LabeledGauge('opentes3_econ_merchant_purses', 'Merchant purses seen: state = all | empty (0 gold, origin above 0).', ['scope', 'state'])),
  econSinkSource: reg(new Gauge('opentes3_econ_sink_source_ratio', 'Gold out / gold in of player inventories over the last hour, player trades left out (-1 = no gold came in).')),
  econScanAge: reg(new Gauge('opentes3_econ_scan_age_seconds', 'Seconds since the last complete economy pass (-1 = none since the process started).')),
  // A TradeApply the client could not honour: it was told to remove items it did not hold, while
  // the other side already received them server-side (core/trade.ts `trade.short`).
  tradeShort: reg(new Counter('opentes3_trade_short_total', 'Player trades where one client did not hold what it traded away.', [])),
  // OT3-379 (b2): purse movement at merchants (dir: paid_in = the purse rose, the player paid;
  // paid_out = it fell, the merchant paid), applied purse ops only.
  merchantPurseGold: reg(
    new Counter('opentes3_merchant_purse_gold_total', 'Gold moved through merchant purses by applied ops, by direction.', ['dir'])),
  // OT3-641: shared actor deaths recorded and forgotten (the actor may stand again). kind: story (a
  // `reset` death) | open_world | respawning (Respawn flag) | spawned (a runtime actor: a levelled
  // spawn, a summon) | content; pace: busy (sooner than 72 h for the cell's traffic) | vanilla.
  actorDeathsShared: reg(new Counter('opentes3_actor_deaths_shared_total', 'Actor deaths recorded in the shared world, by kind.', ['kind'])),
  actorRespawns: reg(new Counter('opentes3_actor_respawns_total', 'Shared actor deaths the world forgot (the actor may stand again), by kind and pace.', ['kind', 'pace'])),
  // OT3-664: levelled lists the holder re-rolled on the server's word (a forgotten list spawn's death).
  levelledRerolls: reg(new Counter('opentes3_levelled_rerolls_total', 'Levelled creature lists the holder re-rolled when the server forgot their spawn\'s death.', [])),
  actorRespawnHeld: reg(new Counter('opentes3_actor_respawn_held_total', 'Due respawns that waited because a character that fought the actor was still in the cell, or somebody stood beside the body.', [])),
  // OT3-640: units of a merchant's fixed (non-restocking) stock minted back by its per-item timer.
  merchantFixedRestocked: reg(
    new Counter('opentes3_merchant_fixed_restocked_total', 'Units of fixed merchant stock returned by the per-item restock timer.', [])),
  // Pulled at scrape from the character docs (cached 60 s): total gold held by characters, how
  // many hold any, and the wealth percentiles (q = p50|p90|p99|max). The opentes3_econ_* figures
  // above are the same stock from the 5-min sliced pass.
  goldSupply: reg(new Gauge('opentes3_gold_supply', 'Gold held by every character doc (money supply).')),
  goldHolders: reg(new Gauge('opentes3_gold_holders', 'Character docs holding any gold.')),
  goldWealth: reg(new LabeledGauge('opentes3_gold_wealth', 'Per-character gold at a percentile of holders.', ['q'])),
  tradeLocked: reg(
    new Counter('opentes3_trade_locked_total',
      'Puts/drops refused because the stack is offered in an open trade.', ['action']),
  ),
  refused: reg(
    new Counter('opentes3_refused_total',
      'A client claim the server did not take (or held back), by check (core/refusals.ts).', ['check']),
  ),
  // OT3-647: the player's own /stuck (core/stuck.ts). result: started | moved |
  // refused_<why> | cancelled_<why>.
  stuck: reg(new Counter('opentes3_stuck_total', 'Player /stuck requests, by how they ended (core/stuck.ts).', ['result'])),
  // OT3-1611: a walker the cliff guard stopped at an edge stood there > 20 s (peer line, core/cliffstands.ts).
  cliffStands: reg(new Counter('opentes3_cliff_stands_total', 'Peer walkers standing > 20 s at a leg the cliff guard cut (at most one per walker a minute), by AI package (core/cliffstands.ts).', ['package'])),
  ownWater: reg(new Counter('opentes3_own_water_total', 'A client\'s own interior water level (CellWater, OT3-943), by what became of it (core/ownwater.ts).', ['result'])),
  // OT3-1102: the new-account sales watch (observe only; core/worldstate.ts noteNewAccountSale).
  newAccountSales: reg(new Counter('opentes3_new_account_sales_total',
    'Merchant sales by accounts in their first [economy] newAccountSalesHours, by whether the account\'s total is past newAccountSalesNoteGold.', ['result'])),
  newAccountSalesGold: reg(new Counter('opentes3_new_account_sales_gold_total',
    'Gold merchants paid accounts in their first [economy] newAccountSalesHours (observe only).', [])),
  containedActions: reg(
    new Counter('opentes3_contained_actions_total',
      'Actions refused in the shared world because the account is quarantined.', ['action']),
  ),
  testBuildsRefused: reg(
    new Counter('opentes3_test_builds_refused_total',
      'Clients refused because their hello said testHooks in a world that is not a harness world (OT3-302).', []),
  ),
  // OT3-278 (wire audit): client claims refused or observed by the wire checks. check: position |
  // reach | equipment | appearance | resync | report; result: refused | observed.
  wireChecks: reg(
    new Counter('opentes3_wire_checks_total', 'Client claims refused (or, in observe mode, let through) by a wire check.', ['check', 'result']),
  ),
  recordsRefused: reg(
    new Counter('opentes3_records_refused_total',
      'Custom records (RecordCreate) refused for a field beyond the vanilla caps.', []),
  ),
  resumeNoPose: reg(
    new Counter('opentes3_resume_no_pose_total', 'Resumes that fell back to the stored doc position (rubber-band risk).', []),
  ),
  // kind: grant (fresh claim of a dormant cell) | handoff (holder left, next inherits) |
  // dormant (last occupant left; snapshot folded into the doc)
  cellAuthority: reg(new Counter('opentes3_cell_authority_total', 'Cell actor-authority transitions.', ['kind'])),
  // store: players | cells | records | bans
  persistFlush: reg(
    new Histogram('opentes3_persist_flush_seconds', 'Duration of a persistence flush.', ['store'], SECONDS_FAST),
  ),
  persistFlushFailed: reg(new Counter('opentes3_persist_flush_failed_total', 'Persistence flushes that threw.', ['store'])),
  // OT3-278: write volume and doc size, so a doc growing toward the whole-rewrite cost shows up.
  persistRows: reg(new Counter('opentes3_persist_rows_written_total', 'SQLite rows written by persistence flushes.', ['store'])),
  persistDocBytes: reg(new Histogram('opentes3_persist_doc_bytes', 'Size of a document as written (player docs exclude their fact rows).', ['store'],
    [1e3, 1e4, 5e4, 1e5, 2.5e5, 5e5, 1e6, 2.5e6, 5e6, 1e7])),
  persistDocOversize: reg(new Counter('opentes3_persist_doc_oversize_total', 'Writes of a document past the size warning (logged, rate-limited).', ['store'])),
  persistIntents: reg(new Counter('opentes3_persist_intents_total', 'Cross-database commits through the intent journal, by outcome.', ['outcome'])),
  // OT3-278 (state F10): character record size at join, per top-level section and 'total'.
  playerDocBytes: reg(new Histogram('opentes3_player_doc_bytes', 'Character record JSON size at join, by section.', ['section'],
    [1_000, 10_000, 50_000, 100_000, 250_000, 500_000, 1_000_000, 2_000_000, 5_000_000, 15_000_000])),
  joinLatency: reg(
    new Histogram('opentes3_join_latency_seconds', 'Socket accept to IN_WORLD.', [], SECONDS_JOIN),
  ),
  sessionsInWorld: reg(new Gauge('opentes3_sessions_in_world', 'PLAYERS currently in world (the sim peer is infrastructure and is not counted).')),
  // Server-side memory held for clients that have not read it yet; the thing the shed above
  // is defending. Sampled from the live sockets at scrape time.
  outboundBuffered: reg(
    new Gauge('opentes3_outbound_buffered_bytes', 'Bytes queued for delivery across all live sockets.'),
  ),
  // OT3-70: p50 and max share the delay histogram with p99 below, so they are registered FIRST:
  // the p99 collector resets the histogram after reading, and these read before that.
  eventLoopP50: reg(
    new Gauge('opentes3_event_loop_delay_p50_seconds', 'Event-loop delay p50 since the last scrape.'),
  ),
  eventLoopMax: reg(
    new Gauge('opentes3_event_loop_delay_max_seconds', 'Event-loop delay max since the last scrape.'),
  ),
  // OT3-140: a page fires when this stays above 100 ms. p99 since the previous scrape.
  eventLoopP99: reg(
    new Gauge('opentes3_event_loop_delay_p99_seconds', 'Event-loop delay p99 since the last scrape.'),
  ),

  // ---- OT3-70/195: capacity series. Peer ones are measured on arrival (peers/peerload.ts).
  // Per region: the peer is one process per region, so each carries its own ceiling.
  sessionsInRegion: reg(new LabeledGauge('opentes3_sessions_in_region', 'PLAYERS in world, by the region owning their cell.', ['region'])),
  // ---- OT3-503: layers ([gateway.layers], off by default). Each layer process reports its own
  // series; the gateway's /metrics folds them, one series per layer (at most 16).
  layerPlayers: reg(new LabeledGauge('opentes3_layer_players', 'OT3-503: players in world in this layer.', ['layer'])),
  layerLeases: reg(new LabeledGauge('opentes3_layer_leases', 'OT3-503: account leases this layer holds (online players plus the leave flush window).', ['layer'])),
  layerHandoffs: reg(new Counter('opentes3_layer_handoffs_total', 'OT3-503: players handed from this layer to another, by what started it (party, operator, gateway, drain, api).', ['from', 'trigger'])),
  layerRelay: reg(new Counter('opentes3_layer_relay_total', 'OT3-503: cross-layer chat mail (whisper, party): sent from this layer, delivered in it, or dropped (muted, gone, not in the party).', ['kind', 'dir'])),
  peerUp: reg(new LabeledGauge('opentes3_peer_up', '1 when the region has a connected sim peer.', ['region'])),
  peerFrameMs: reg(new LabeledGauge('opentes3_peer_frame_interval_ms',
    'Interval between the peer\'s simulation frames as seen on arrival (50 = on pace; over 50 slows sim time).', ['region', 'quantile'])),
  peerSimReal: reg(new LabeledGauge('opentes3_peer_sim_real_ratio', 'Sim time over real time for the region (1 = real time).', ['region'])),
  peerHeldCells: reg(new LabeledGauge('opentes3_peer_held_cells', 'Cells the region\'s peer holds authority for.', ['region'])),
  peerActiveActors: reg(new LabeledGauge('opentes3_peer_active_actors', 'Actors in the region\'s latest simulation frame.', ['region'])),
  opQueueDepth: reg(new Gauge('opentes3_op_queue_depth', 'World ops queued or running (the per-cell lanes plus the global lane).')),
  opQueueWait: reg(new Histogram('opentes3_op_queue_wait_seconds', 'Time a world op waited in its lane before it ran.', [], SECONDS_FAST)),
  displayCapped: reg(new Counter('opentes3_display_capped_total', 'Player-views withheld by the per-client display cap (limits.maxVisiblePlayers).', [])),
  relayChecks: reg(new Counter('opentes3_relay_checks_total', 'Sender-candidates examined by the movement relay (rate() = checks/s).', [])),
  // OT3-278 (OT3-280 crowd rule, core/movement.ts): what relayNow did with each client pose, and
  // the tick's per-recipient batch frames. Deferred rises only past [limits] relayCrowdThreshold.
  moveCrowdDeferred: reg(new Counter('opentes3_move_crowd_deferred_total', 'Player poses relayNow left to the next tick\'s batch because the sender had more than relayCrowdThreshold near watchers.', [])),
  moveRelayNow: reg(new Counter('opentes3_move_relay_now_total', 'Player poses fanned out on arrival (relayNow) to at least one watcher.', [])),
  moveBatchFrames: reg(new Counter('opentes3_move_batch_frames_total', 'Per-recipient movement batch frames sent by the 66 ms tick.', [])),
  bytesOut: reg(new Counter('opentes3_bytes_out_total', 'Bytes written to player sockets (divide rate() by opentes3_sessions_in_world for bytes/session).', [])),
  bytesIn: reg(new Counter('opentes3_bytes_in_total', 'Bytes read from player sockets.', [])),
  serverCrashes: reg(new Counter('opentes3_server_crashes_total', 'Process-level crashes caught by the last-gasp handler.', ['kind'])),
  beatFailures: reg(new Counter('opentes3_beat_failures_total', 'Timers and sweeps that threw (core/beat.ts, server.beat_failed names it); the world went on.', ['pass'])),
  accountsCreated: reg(new Counter('opentes3_accounts_created_total', 'Accounts created (password and SSO).', [])),
  clientErrors: reg(new Counter('opentes3_client_errors_total', 'Error-level lines the page and engine posted to /clientlog.', [])),
  // OT3-586: /clientlog lines past the per-address or whole-endpoint byte budget (not logged).
  clientLogThinned: reg(new Counter('opentes3_client_log_thinned_total', 'Renderer counters in /clientlog left out: one a minute from each page is kept (finding 1029).', [])),
  clientLogDropped: reg(new Counter('opentes3_client_log_dropped_total', '/clientlog lines dropped by the byte budget.', [])),
  // OT3-278: other players' puppets on a client vs their newest received pose (drift.lua), one
  // observation per client 10 s window and quantile; delay = the interpolation delay in use.
  puppetDrift: reg(new Histogram('opentes3_client_puppet_drift_units', 'Per-client 10 s window: units between a drawn player puppet and its newest received pose (q = p50|p95|max).', ['q'], [4, 8, 16, 32, 64, 128, 256, 512, 1024])),
  puppetDelay: reg(new Histogram('opentes3_client_puppet_interp_delay_seconds', 'Per-client 10 s window: mean interpolation delay of player puppets.', [], [0.05, 0.075, 0.1, 0.15, 0.2, 0.3, 0.5])),
  puppetLate: reg(new Counter('opentes3_client_puppet_late_poses_total', 'Player poses that reached a client already behind its render time.', [])),
  puppetResets: reg(new Counter('opentes3_client_puppet_buffer_resets_total', 'Player puppet pose buffers restarted on a far jump (teleport).', [])),
  // OT3-642: browser tab memory. The page's 5 s telemetry line carries heapMb (the wasm heap) and
  // the quality tier; its [mem] lines say when a client passed its budget, came close to running
  // out, or failed to grow (play/index.html omwMemory).
  clientHeap: reg(new Histogram('opentes3_client_wasm_heap_mb', 'Per-client 5 s telemetry window: the wasm heap in MB, by quality tier.', ['tier'], [1536, 2048, 2560, 3072, 4096, 5120, 6144, 8192, 12288, 16384])),
  // OT3-1547: what the allocator really holds (mimalloc committed bytes), since heapMb stays at the
  // 1.5 GiB initial memory. Older engines send no usedMb and observe nothing here.
  clientHeapUsed: reg(new Histogram('opentes3_client_wasm_used_mb', 'Per-client 5 s telemetry window: wasm heap memory in use (allocator committed) in MB, by quality tier.', ['tier'], [256, 512, 768, 1024, 1536, 2048, 3072, 4096, 6144, 8192, 16384])),
  // OT3-1074: the page's draw counter and GPU timer (play/index.html GLPERF): per-frame means over
  // the 5 s telemetry window, so a graphics change is measured on players' machines.
  clientDraws: reg(new Histogram('opentes3_client_draws_per_frame', 'Per-client 5 s telemetry window: draw calls per frame, by renderer and quality tier.', ['renderer', 'tier'], [250, 500, 750, 1000, 1250, 1500, 1750, 2000, 2500, 3000, 4000])),
  // OT3-1108: the actors' share of those draws (telemetry actorDraws= / actorShadowDraws=, the engine's own count).
  clientActorDraws: reg(new Histogram('opentes3_client_actor_draws_per_frame', 'Per-client 5 s telemetry window: the draws per frame of the actors (NPCs, creatures, players), by pass (main view or shadow maps) and quality tier.', ['pass', 'tier'], [0, 25, 50, 100, 200, 300, 400, 600, 800, 1000, 1500])),
  // OT3-1499 IG4: the page's frame time by adapter class (telemetry gpu=, play/index.html omwGpuClass) and tier.
  clientFrameMsByGpu: reg(new Histogram('opentes3_client_frame_ms_by_gpu', 'Per-client 5 s telemetry window: mean frame ms (frameMs=), by adapter class (igpu, dgpu, apple, sw, unknown) and quality tier.', ['gpu', 'tier'], [8, 12, 16, 20, 25, 33, 50, 75, 100, 200, 500, 1000, 2000])),
  // OT3-1340 (U6): the share of the window's frames spent under water (telemetry uw=), by quality tier.
  clientUnderwater: reg(new Histogram('opentes3_client_underwater_share', 'Per-client 5 s telemetry window: the share of engine frames spent under water, by quality tier.', ['tier'], [0, 0.01, 0.05, 0.1, 0.25, 0.5, 0.9, 1])),
  clientGpuMs: reg(new Histogram('opentes3_client_gpu_frame_ms', 'Per-client 5 s telemetry window: GPU ms per frame (where the browser has the timer query), by renderer and quality tier.', ['renderer', 'tier'], [1, 2, 4, 6, 8, 12, 16, 20, 25, 33, 50, 100])),
  // OT3-1793: WebGPU [telemetry] windows that carry the health fields (kind="all") and those with a miss.
  clientRenderHealthWindows: reg(new Counter('opentes3_client_render_health_windows_total', 'Per-client 5 s telemetry windows carrying the renderer health fields (kind=all), and those with missTextures>0, missModules>0, skippedDraws>0, texSkipped>0 or asyncFail>0, by renderer.', ['renderer', 'kind'])),
  clientMemoryEvents: reg(new Counter('opentes3_client_memory_events_total', 'Client memory events: warn (past the tier budget), critical (1.5x or a failed growth), oom (growth failed or the engine aborted out of memory).', ['kind'])),
  clientFileStops: reg(new Histogram('opentes3_client_file_stop_seconds', 'Finding 1769: times a client\'s game stood still 0.3 s or more for a file (the three longest of each 5 s), by moment (start, cell, place), kind of the longest file, whether it had been asked for early and whether it came over the line or from the device.', ['when', 'file', 'asked', 'from'], [0.3, 0.5, 1, 2, 5, 10, 30])),
  clientFileWaits: reg(new Counter('opentes3_client_file_wait_seconds_total', 'Finding 1769: seconds clients\' games stood still for files, by part of the page\'s life (start, screen, play) and kind of file.', ['part', 'kind'])),
  // Finding 1211: how each page's last run ended, said at its next start (play/index.html LASTRUN).
  clientLastRuns: reg(new Counter('opentes3_client_last_runs_total', 'How a page\'s last run ended (end: killed, discarded, player, page, exit, gpu), what it was doing and whether it was hidden, told at the next start.', ['end', 'doing', 'hidden'])),
  // Finding 1393: starts that stood still, told by the page (play/index.html BOOTWATCH).
  clientBootStuck: reg(new Counter('opentes3_client_boot_stuck_total', 'Starts in which nothing moved any more, by stage (workers, files, compile, download) and what the page did: again (started again by itself), button (gave up and said so), replaced (one engine worker made again, the start went on).', ['stage', 'act'])),
  // Finding 1397: which renderer each page started on, each step down from WebGPU, and why.
  clientRenderer: reg(new Counter('opentes3_client_renderer_total', 'Page starts (what=boot), steps down while running (what=step) and players in the world again after one (what=back), by where to (webgpu, webgl2, lighter, panel) and why.', ['what', 'to', 'why'])),
  // Finding 1212: why the browser says a page died (its own crash reports on /clientlog; Chrome and Edge).
  clientCrashReports: reg(new Counter('opentes3_client_crash_reports_total', 'The browser\'s own crash reports: oom, unresponsive (the player closed a page that did not answer) or crash, and whether the page was hidden.', ['reason', 'hidden'])),
  // ---- OT3-275: the phase budget (phase/budget.ts). Collectors wired in server.ts.
  phaseActive: reg(new LabeledGauge('opentes3_phase_active_peer_phases', 'Distinct peer phase keys the region\'s peer holds (engine mask: 256; cap [phases] maxActivePerRegion).', ['region'])),
  phaseMaxPerCell: reg(new LabeledGauge('opentes3_phase_max_per_cell', 'Most peer phases admitted in one cell of the region (cap [phases] maxActivePerCell).', ['region'])),
  phaseMaxDemandPerCell: reg(new LabeledGauge('opentes3_phase_max_demand_per_cell', 'Most peer phases DEMANDED (admitted + capped) in one cell of the region.', ['region'])),
  phaseCellsOverAlert: reg(new LabeledGauge('opentes3_phase_cells_over_alert', 'Cells demanding more than [phases] alertActivePerCell peer phases (alert on > 0).', ['region'])),
  phaseCappedPlayers: reg(new LabeledGauge('opentes3_phase_capped_players', 'Players simulated as the base phase on the peer because their phase was capped.', ['region'])),
  phaseCapped: reg(new Counter('opentes3_phase_capped_total', 'Peer phase assignments refused by the budget (a cell+key that went to base).', [])),
  // OT3-440: the effect census (class Census above). One series per (event, by, id), top 200 ids
  // per (event, by), the rest as id="other". Read it with tools/census-export.mjs.
  //   event peer_dropped        a causer-less sim-peer effect on a quest ref, dropped (phase/capture.ts)
  //         peer_world          ...one applied to the SHARED world after the hold
  //         peer_nonphase       a causer-less sim-peer enable/disable/lock on a ref no quest table
  //                             lists: applied to the shared world at once
  //         effect_unattributed a ScriptEffect on a quest ref nobody was named for
  //         effect_unexpected   a client's quest effect the stage tables do not know (effectcheck.ts)
  //         fork_refused        a fight that could not fork: no phase slot or no variant (fork.ts)
  //         phase_capped        a (cell, phase key) the budget sent to base (budget.ts)
  //         phase_capped_players  the players near it at that moment
  //         peer_script_ran     a script the sim peer ran with no causer, per run (quests.ts
  //                             peerScriptRuns; why = the scanner's class: world | client |
  //                             unreferenced | ambient | both | unclassified)
  //         unreferenced_ran    ...one the scanner calls unreferenced (OT3-451, mwscript #13)
  //   by    script | cell | record (the target's record id) | why (fork_refused, peer_script_ran)
  census: reg(new Census('opentes3_census_total', 'Shared-world effect and phase-budget census, by script, cell, record or reason (top 200 ids per event, the rest as "other").')),
  phaseCappedPlayersTotal: reg(new Counter('opentes3_phase_capped_players_total', 'Players near a phase key at the moment the budget capped it (they are simulated as base on the peer).', [])),
  // OT3-269/270: player attacks on per-character actors (phase/fork.ts). result: forked | already |
  // capped (no peer phase slot: the blow was refused) | killed | disengaged | stale | refused_<why>.
  phaseForks: reg(new Counter('opentes3_phase_forks_total', 'Fights forked into the attacker\'s own phase, by outcome.', ['result'])),
  // OT3-400: why a fork was refused (budget | not_admitted | variant_refused | ...): each one is a blow withheld from a player.
  phaseForkCapped: reg(new Counter('opentes3_phase_fork_capped_total', 'Blows withheld because the fight could not be forked, by reason.', ['why'])),
  phaseFactsMax: reg(new Gauge('opentes3_phase_facts_per_character_max', 'Facts held by the online character with the most (all cells).')),
  // TODO(OT3-268): collector from phase/variants.ts once it lands; until then nothing feeds it (0).
  phaseVariantsMax: reg(new Gauge('opentes3_phase_variants_max_per_cell', 'Most ref variants registered for one cell (OT3-268; 0 until wired).')),
  // OT3-274: ghosts (phase/ghosts.ts). A relay/view feature: never a peer phase slot.
  phaseGhostPlayers: reg(new Gauge('opentes3_phase_ghost_players', 'Viewer->player ghost pairs shown (a player acting on something absent from the viewer\'s phase).')),
  phaseGhostTargets: reg(new Gauge('opentes3_phase_ghost_targets', 'Ghost targets shown, summed over viewers (cap [phases] maxGhostTargetsPerViewer each).')),
  phaseGhostTargetsMaxPerViewer: reg(new Gauge('opentes3_phase_ghost_targets_max_per_viewer', 'Most ghost targets shown to one viewer.')),
  phaseGhostEngagements: reg(new Gauge('opentes3_phase_ghost_engagements', 'Open or lingering engagements of players with a phased ref.')),
  phaseTagSetWraps: reg(new Counter('opentes3_phase_tagset_id_wraps_total', 'Per-cell actor tag-set ids that ran past 255 and restarted at 1 (phase/stream.ts).', [])),
};

/** OT3-440: one census event under each id given (a key present with no value counts as id
 *  "none": a peer effect that names no script is still a row). `n` weights every row. */
export function census(event: string, ids: Partial<Record<CensusBy, unknown>>, n = 1): void {
  for (const by of ['script', 'cell', 'record', 'why'] as const) {
    if (by in ids) metrics.census.add(event, by, ids[by], n);
  }
}

const loopDelay = monitorEventLoopDelay({ resolution: 20 });
loopDelay.enable();
metrics.eventLoopP50.addCollector(() => (loopDelay.count > 0 ? loopDelay.percentile(50) / 1e9 : 0));
metrics.eventLoopMax.addCollector(() => (loopDelay.count > 0 ? loopDelay.max / 1e9 : 0));
metrics.eventLoopP99.addCollector(() => {
  const p99 = loopDelay.count > 0 ? loopDelay.percentile(99) / 1e9 : 0;
  loopDelay.reset();
  return p99;
});

// Times fn and files it under the store's histogram. Never swallows: the error is
// re-thrown after being tallied, so existing failure handling still runs.
export async function timeFlush<T>(store: string, fn: () => Promise<T>): Promise<T> {
  const t0 = Date.now();
  try {
    return await fn();
  } catch (err) {
    metrics.persistFlushFailed.inc({ store });
    throw err;
  } finally {
    metrics.persistFlush.observe({ store }, (Date.now() - t0) / 1000);
  }
}

/** OT3-713 (rename phase 2): every family is named opentes3_*. */
export const METRIC_PREFIX = 'opentes3_';
/** The old prefix. Each family is ALSO emitted under it, same samples, so the alert rules
 *  (deploy/monitoring), the soak and capacity tools and the harness scenarios that read
 *  omwmp_* keep working until they move. When it can go: docs/RENAME-OPENTES3.md. */
export const LEGACY_METRIC_PREFIX = 'omwmp_';

/** One exposition line under the old prefix, or undefined for a line that names no family. */
function legacyLine(line: string): string | undefined {
  if (line.startsWith(METRIC_PREFIX)) return LEGACY_METRIC_PREFIX + line.slice(METRIC_PREFIX.length);
  const meta = /^# (HELP|TYPE) /.exec(line);
  if (meta && line.startsWith(METRIC_PREFIX, meta[0].length)) {
    return meta[0] + LEGACY_METRIC_PREFIX + line.slice(meta[0].length + METRIC_PREFIX.length);
  }
  return undefined;
}

/** The Prometheus text. `legacy` (default on) appends every family again under the old
 *  omwmp_ prefix, HELP and TYPE included, as its own block so no family is split. The admin
 *  dashboard's summary passes false (one name per figure is enough for a human). */
export function renderMetrics(opts: { legacy?: boolean } = {}): string {
  const out: string[] = [];
  for (const m of registry) m.render(out);
  if (opts.legacy !== false) {
    const n = out.length;
    for (let i = 0; i < n; i++) {
      const l = legacyLine(out[i]!);
      if (l !== undefined) out.push(l);
    }
  }
  return out.join('\n') + '\n';
}

// Tests only: the registry is process-global, so a test file that asserts absolute values
// must start from a known state.
export function resetMetrics(): void {
  for (const m of registry) m.reset();
}
