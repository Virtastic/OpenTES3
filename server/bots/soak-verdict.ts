// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Pass/fail for a run-playtest-soak.sh results directory (OT3-308 / OT3-306 / OT3-209 / OT3-139).
//
//   npx tsx bots/soak-verdict.ts <out-dir>        # table + one verdict per step; exit 1 on any FAIL
//
// <out>/profile.json { profile, config, gates } says which thresholds the run was started with
// (bots/soak-profiles.ts; absent = the defaults below). The report ends with a THRESHOLDS line,
// one CAPACITY and/or ISOLATION line (pass/fail and the worst figures), then VERDICT.
//
// Each step is a subdirectory written by run-playtest-soak.sh:
//   meta.json            { step, kind: "capacity" | "isolation" | "border", bots, exitCode, startedAt, endedAt,
//                          regions? (OT3-500: [[simPeer.regions]] count; absent = 1) }
//   rows.jsonl           soak.ts --json output (a step row; an {"isolation": report} row for isolation)
//   server.log           `docker logs` of that step's container (JSON lines)
//   metrics.before.txt   /metrics scraped after the peer was ready, before the bots joined
//   metrics.after.txt    /metrics scraped after soak.ts exited
//
// OT3-699: a profile with `scale` thresholds (scale100, the 100-player soak) is judged per peer SLOT
// over the measurement window from soak.ts's 10-s {"sample": ...} rows instead of the end-of-step
// figures: every slot's mean sim/real, the longest stretch under the floor, the worst event-loop
// p99, the peer RSS total, every bot in the world and moving at the end, and the admission
// valve's refusals (listed, never a failure by themselves). Each such step gets a one-screen block.
//
// MISSING DATA IS A FAIL, never a pass: a NaN frame p99, an absent row, an unreadable scrape or a
// null isolation counter means the gate could not be judged, and an unjudged gate does not hold.

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface Gates {
  /** omwmp_peer_sim_real_ratio, worst region at the end of the step: at least this. */
  simRealMin: number;
  /** omwmp_peer_frame_interval_ms p99, worst region: below this. The peer is paced at exactly
   *  50 ms a frame, so the gate is 100 ms (OT3-587; DECISIONS-V2 OT3-535 decision 8): a 50 ms
   *  gate could never pass, 100 ms still catches a peer that misses every other frame. */
  peerFrameP99MaxMs: number;
  /** Node event-loop delay p99 over the step: below this. */
  loopP99MaxMs: number;
  /** Move frames superseded on backed-up sockets, as a share of move frames sent: below this. */
  bpDropMaxPct: number;
}
export const GATES: Gates = Object.freeze({
  simRealMin: 0.95,
  peerFrameP99MaxMs: 100,
  loopP99MaxMs: 50,
  bpDropMaxPct: 2,
});
const DEFAULT_GATES = GATES;

const GATE_RANGE: Record<keyof Gates, [number, number]> = {
  simRealMin: [0.01, 2], peerFrameP99MaxMs: [1, 10000], loopP99MaxMs: [1, 10000], bpDropMaxPct: [0.01, 100],
};

/** "simRealMin=0.9,loopP99MaxMs=80" over `base`. An unknown name or a value out of range throws:
 *  a threshold nobody meant must not judge a run. */
export function parseGates(spec: string | undefined, base: Gates = GATES): Gates {
  const out: Gates = { ...base };
  if (spec === undefined || spec.trim() === '') return out;
  for (const part of spec.split(',')) {
    const m = /^\s*([A-Za-z0-9]+)\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*$/.exec(part);
    if (!m) throw new Error(`threshold "${part}" is not name=number`);
    const key = m[1] as keyof Gates;
    if (!Object.hasOwn(GATE_RANGE, key)) throw new Error(`unknown threshold "${m[1]!}" (known: ${Object.keys(GATE_RANGE).join(', ')})`);
    const v = Number(m[2]);
    const [lo, hi] = GATE_RANGE[key];
    if (!(v >= lo && v <= hi)) throw new Error(`threshold ${key}=${m[2]!} is outside ${lo}..${hi}`);
    out[key] = v;
  }
  return out;
}

/** The thresholds a run was judged against, as stored in <out>/profile.json. Every field must
 *  be a number in range, or the file is refused. */
export function gatesFromJson(v: unknown): Gates {
  if (typeof v !== 'object' || v === null) throw new Error('gates is not an object');
  const o = v as Record<string, unknown>;
  const spec = (Object.keys(GATE_RANGE) as (keyof Gates)[]).map((k) => {
    if (typeof o[k] !== 'number') throw new Error(`gates.${k} is missing or not a number`);
    return `${k}=${String(o[k])}`;
  });
  return parseGates(spec.join(','));
}

export function describeGates(g: Gates): string {
  return `peer sim_real_ratio >= ${g.simRealMin}, peer frame p99 < ${g.peerFrameP99MaxMs} ms, node event-loop p99 < ${g.loopP99MaxMs} ms, `
    + `backpressure move drops < ${g.bpDropMaxPct} %, cross-character writes = 0`;
}
/** OT3-699: the 100-player verdict (profile scale100). */
export interface ScaleGates {
  /** Every peer slot's mean sim/real over the measurement window: at least this. */
  simRealAvgMin: number;
  /** ... and no slot under this ... */
  simRealFloor: number;
  /** ... for longer than this many seconds in one stretch. */
  simRealFloorMaxSec: number;
  /** Node event-loop delay p99, worst 10-s sample of the window: below this. */
  loopP99MaxMs: number;
  /** Every sim peer's RSS together, worst sample: below this (the VPS's 22 GB, shared). */
  peerRssTotalMaxMb: number;
  /** The bots' own process (one Node, % of a core): at or over this the harness, not the server,
   *  may be the limit, so the step is not judged. */
  botCpuMaxPct: number;
}
export const SCALE_GATES: ScaleGates = Object.freeze({
  simRealAvgMin: 0.9,
  simRealFloor: 0.8,
  simRealFloorMaxSec: 30,
  loopP99MaxMs: 100,
  peerRssTotalMaxMb: 16384,
  botCpuMaxPct: 90,
});
const SCALE_RANGE: Record<keyof ScaleGates, [number, number]> = {
  simRealAvgMin: [0.01, 2], simRealFloor: [0.01, 2], simRealFloorMaxSec: [0, 3600], loopP99MaxMs: [1, 10000],
  peerRssTotalMaxMb: [1, 1_000_000], botCpuMaxPct: [1, 10000],
};
/** profile.json's `scale`: every field a number in range, or the file is refused. */
export function scaleGatesFromJson(v: unknown): ScaleGates {
  if (typeof v !== 'object' || v === null) throw new Error('scale is not an object');
  const o = v as Record<string, unknown>;
  const out = {} as ScaleGates;
  for (const k of Object.keys(SCALE_RANGE) as (keyof ScaleGates)[]) {
    const x = o[k];
    const [lo, hi] = SCALE_RANGE[k];
    if (typeof x !== 'number' || !(x >= lo && x <= hi)) throw new Error(`scale.${k} is missing or outside ${lo}..${hi}`);
    out[k] = x;
  }
  return out;
}
export function describeScaleGates(g: ScaleGates): string {
  return `every peer slot: mean sim/real >= ${g.simRealAvgMin} over the window and never < ${g.simRealFloor} for > ${g.simRealFloorMaxSec} s; `
    + `node event-loop p99 < ${g.loopP99MaxMs} ms (worst 10-s sample); no peer crash or restart; peer RSS total < ${g.peerRssTotalMaxMb} MB; `
    + `every bot in the world and moving at the end; bot process CPU < ${g.botCpuMaxPct} %; admission valve refusals listed`;
}

/** One soak.ts {"sample": ...} row (OT3-699). */
export interface TimelineSample {
  s: number;
  win: boolean;
  alive?: number;
  queued?: number;
  regions: Record<string, { simReal?: number; frameP99?: number; held?: number; up?: number }>;
  loopP99Ms: number;
  peerRssMb: number;
  nodeRssMb?: number;
  peers?: number;
}
export interface SlotStat {
  region: string;
  samples: number;
  avg: number;
  min: number;
  /** Longest stretch of consecutive samples under the floor, in seconds (one sample = one interval). */
  longestBelowSec: number;
  frameP99Max: number;
  heldMax: number;
}

/** The longest stretch of consecutive points under `floor`, in seconds: from the first point under
 *  it to the last, plus one sample interval (the median spacing; 10 s when it cannot be told). */
export function longestBelow(points: { s: number; v: number }[], floor: number): number {
  const p = [...points].sort((a, b) => a.s - b.s);
  const gaps = p.slice(1).map((x, i) => x.s - p[i]!.s).filter((g) => g > 0).sort((a, b) => a - b);
  const step = gaps.length ? gaps[Math.floor(gaps.length / 2)]! : 10;
  let best = 0;
  let from: number | undefined;
  let last = 0;
  for (const x of p) {
    if (x.v < floor) { from ??= x.s; last = x.s; best = Math.max(best, last - from + step); } else from = undefined;
  }
  return best;
}

/** Per peer slot (region) over the window samples: mean / min sim/real, the longest stretch under
 *  `floor`, the worst frame p99 and the most cells held. A slot with no sim/real sample is left out. */
export function slotStats(samples: TimelineSample[], floor: number): SlotStat[] {
  const win = samples.filter((x) => x.win);
  const names = [...new Set(win.flatMap((x) => Object.keys(x.regions ?? {})))].sort();
  const out: SlotStat[] = [];
  for (const region of names) {
    const pts = win.flatMap((x) => {
      const v = x.regions[region]?.simReal;
      return typeof v === 'number' && Number.isFinite(v) ? [{ s: x.s, v }] : [];
    });
    if (!pts.length) continue;
    const vals = pts.map((x) => x.v);
    const frames = win.map((x) => x.regions[region]?.frameP99).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const held = win.map((x) => x.regions[region]?.held).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    out.push({
      region, samples: pts.length, avg: vals.reduce((a, b) => a + b, 0) / vals.length, min: Math.min(...vals),
      longestBelowSec: longestBelow(pts, floor),
      frameP99Max: frames.length ? Math.max(...frames) : NaN, heldMax: held.length ? Math.max(...held) : NaN,
    });
  }
  return out;
}

/** OT3-500: with 2+ regions a region's peer starts (or the spare is promoted) when the bots first
 *  stand in it, inside the step; peer starts and unsimulated-cell warnings in this first window
 *  are reported, not failed. (Not a threshold: --gates does not set it.) */
export const REGION_WARMUP_MS = 90_000;

/** Per-step budgets beyond the profile's gates, by step name (OT3-209, OT3-441). Absent = none. */
export interface StepBudget {
  /** Peer RSS per region peer, MB (the step row's total over the regions). OT3-209: step-17 budget ~0.5 GB. */
  peerRssMaxMb?: number;
  /** Players the phase budget capped to the base phase during the step: at most this. OT3-441. */
  cappedPlayersMax?: number;
}
export const STEP_BUDGETS: Record<string, StepBudget> = {
  s1_phased100: { peerRssMaxMb: 512 },
  ravenrock: { cappedPlayersMax: 0 },
  quest30: { cappedPlayersMax: 0 },
  quest100: { cappedPlayersMax: 0 },
  quest200: { cappedPlayersMax: 0 },
};

export interface StepMeta {
  step: string;
  kind: 'capacity' | 'isolation' | 'border';
  bots: number;
  /** OT3-500: [[simPeer.regions]] in the step's config; absent = 1. */
  regions?: number;
  exitCode: number;
  startedAt: string; // ISO, soak.ts start
  endedAt: string; // ISO, soak.ts exit
  /** OT3-444: the tc netem spec the step asked for and whether it was applied (absent = none asked). */
  netem?: string;
  netemApplied?: number;
  /** OT3-699: the server container's CPU budget (docker --cpus / --cpuset-cpus) and --cluster, as run. */
  cpus?: string;
  cpuset?: string;
  cluster?: string;
  /** OT3-704 (run-playtest-soak.sh --expect-queue): 1 = bots still in the valve's queue at the end are
   *  the expected outcome (one peer, more areas than its budget) and are judged as a queue. */
  expectQueue?: number;
}

export interface StepInput {
  meta: StepMeta;
  rows: Record<string, unknown>[];
  log: string;
  before: string | null;
  after: string | null;
}

export interface Check { gate: string; ok: boolean; value: string }
export interface StepVerdict {
  step: string;
  kind: StepMeta['kind'];
  bots: number;
  pass: boolean;
  checks: Check[];
  /** crossWrites: isolation violations (a value of one character seen on another); NaN = not an isolation step or no report. */
  summary: { simReal: number; frameP99: number; loopP99: number; bpPct: number; peerRssMb: number; alive: number; crossWrites: number;
    /** The kinds of quest effect the bots made (isolation.ts actions.kinds): absent in a report from before 2026-12-23. */
    kinds?: Record<string, number> };
  /** OT3-443: what one held cell / one actor costs the peer(s) in this step. NaN = not measured. */
  cost: { heldCells: number; actors: number; rssMbPerCell: number; cpuPctPerCell: number; cpuPctPerActor: number };
  /** OT3-441: the phase budget's figures for the step; NaN = not read. */
  phase: { cappedPlayers: number; cappedKeys: number; maxPerCell: number; maxDemandPerCell: number };
  /** OT3-699: the 100-player figures (only when judged with ScaleGates). */
  scale?: ScaleSummary;
}
export interface ScaleSummary {
  slots: SlotStat[];
  windowSamples: number;
  loopMaxMs: number;
  peerRssMaxMb: number;
  nodeRssMaxMb: number;
  peersMax: number;
  botCpuPct: number;
  alive: number;
  inWorld: number;
  observable: number;
  seenMoving: number;
  valve: { cells: number; simReal: number; refusals: number; botsRefused: number; stillQueued: number; longestWaitS: number; log: string[] };
  /** How the step ran: "1 peer" or "cluster 4:1", and the container's CPU budget. */
  setup: string;
}

/** Prometheus text -> series key ("name{labels}") -> value. Null when the text holds no omwmp_ series. */
export function parseProm(text: string | null): Map<string, number> | null {
  if (!text) return null;
  const out = new Map<string, number>();
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const sp = line.lastIndexOf(' ');
    if (sp < 0) continue;
    const v = Number(line.slice(sp + 1));
    if (Number.isFinite(v)) out.set(line.slice(0, sp).trim(), v);
  }
  return [...out.keys()].some((k) => k.startsWith('omwmp_')) ? out : null;
}

/** Sum of every series of `name` whose label text matches `labels` (absent labelled series = 0). */
function sum(m: Map<string, number>, name: string, labels?: RegExp): number {
  let s = 0;
  for (const [k, v] of m) {
    const brace = k.indexOf('{');
    const n = brace < 0 ? k : k.slice(0, brace);
    if (n !== name) continue;
    if (labels && !labels.test(brace < 0 ? '' : k.slice(brace))) continue;
    s += v;
  }
  return s;
}
function has(m: Map<string, number>, name: string): boolean {
  for (const k of m.keys()) if (k === name || k.startsWith(`${name}{`)) return true;
  return false;
}

interface LogLine { ts?: string; event?: string; [k: string]: unknown }
export function parseLog(text: string): LogLine[] {
  const out: LogLine[] = [];
  for (const l of text.split('\n')) {
    const i = l.indexOf('{');
    if (i < 0) continue;
    try { out.push(JSON.parse(l.slice(i)) as LogLine); } catch { /* engine stdout, not a log line */ }
  }
  return out;
}

const num = (v: unknown): number => (typeof v === 'number' ? v : NaN);
const fmt = (v: number, d = 1): string => (Number.isFinite(v) ? v.toFixed(d) : 'n/a');

// The parameter shadows the module's GATES on purpose: every gate below reads the thresholds
// this run was started with.
export function evaluateStep(s: StepInput, GATES: Gates = DEFAULT_GATES, scale?: ScaleGates): StepVerdict {
  const checks: Check[] = [];
  const add = (gate: string, ok: boolean, value: string) => checks.push({ gate, ok, value });
  // Under ScaleGates the end-of-step thresholds below are reported, not judged: the per-slot
  // timeline checks further down replace them.
  const gate = (name: string, ok: boolean, value: string) => (scale ? checks.push({ gate: `${name} (info: judged per slot below)`, ok: true, value }) : add(name, ok, value));
  const { meta } = s;
  const regions = Math.max(1, meta.regions ?? 1);

  add('soak.ts exit 0 (its own drop/leak/latency gate)', meta.exitCode === 0, `exit ${meta.exitCode}`);

  if (meta.netem) add(`link shaped (netem ${meta.netem}) as asked`, meta.netemApplied === 1, meta.netemApplied === 1 ? 'applied' : 'NOT applied: the step ran on a clean link');

  const row = s.rows.filter((r) => typeof r['n'] === 'number').pop();
  const alive = row ? num(row['alive']) : NaN;
  if (scale && meta.expectQueue === 1) {
    // OT3-704: bots still in the valve's queue are not alive by design; judgeScale accounts for every bot.
    const q = num(((row?.['admit'] ?? {}) as Record<string, unknown>)['stillQueued']);
    add('step row present, every bot alive or in the valve\'s queue', !!row && num(row['n']) === meta.bots && alive + q === meta.bots,
      row ? `n=${String(row['n'])} alive=${fmt(alive, 0)} queued=${fmt(q, 0)} of ${meta.bots}` : 'no step row in rows.jsonl');
  } else {
    add('step row present, all bots alive', !!row && num(row['n']) === meta.bots && alive === meta.bots,
      row ? `n=${String(row['n'])} alive=${fmt(alive, 0)} of ${meta.bots}` : 'no step row in rows.jsonl');
  }

  const simReal = row ? num(row['peerSimReal']) : NaN;
  gate(`peer sim/real >= ${GATES.simRealMin}`, simReal >= GATES.simRealMin, fmt(simReal, 3));
  const frameP99 = row ? num(row['peerFrameP99']) : NaN;
  gate(`peer frame p99 < ${GATES.peerFrameP99MaxMs} ms`, frameP99 < GATES.peerFrameP99MaxMs, `${fmt(frameP99)} ms`);
  const loopP99 = row ? num(row['loopP99Ms']) : NaN;
  gate(`node event-loop p99 < ${GATES.loopP99MaxMs} ms`, loopP99 < GATES.loopP99MaxMs, `${fmt(loopP99)} ms`);

  const m0 = parseProm(s.before);
  const m1 = parseProm(s.after);
  let bpPct = NaN;
  const phase = { cappedPlayers: NaN, cappedKeys: NaN, maxPerCell: NaN, maxDemandPerCell: NaN };
  if (!m0 || !m1) {
    add('metrics scraped before and after', false, `${m0 ? 'before ok' : 'before MISSING'}, ${m1 ? 'after ok' : 'after MISSING'}`);
  } else {
    const d = (name: string, labels?: RegExp) => sum(m1, name, labels) - sum(m0, name, labels);
    // Move batch frames sent by the tick vs. player poses a backed-up socket really lost (cut by
    // the 255-entry cap of a pending frame). OT3-725: this used to count every fold of a pending
    // frame, and a near watcher folds one relayNow frame per mover (different players, nothing
    // lost) whenever a write is in flight, so a 24-bot cell of near watchers read 2.2-2.7 %
    // with no pose lost. Poses superseded by a newer one of the same player are reported, not
    // gated: latest state wins. Actor drops have no denominator on /metrics and are reported,
    // not gated (soak.ts gates delivery itself).
    const frames = d('omwmp_move_batch_frames_total');
    const bpMove = d('omwmp_backpressure_dropped_total', /kind="move"/);
    const bpActor = d('omwmp_backpressure_dropped_total', /kind="actor"/);
    const coalesced = d('omwmp_lossy_coalesced_total', /kind="move"/);
    bpPct = bpMove === 0 ? 0 : frames > 0 ? (bpMove / frames) * 100 : Infinity;
    gate(`backpressure move drops < ${GATES.bpDropMaxPct} %`, bpPct < GATES.bpDropMaxPct,
      `${fmt(bpPct, 2)} % (${bpMove} of ${frames} frames; actor drops ${bpActor}; superseded move poses ${fmt(coalesced, 0)})`);
    phase.cappedPlayers = d('omwmp_phase_capped_players_total');
    phase.cappedKeys = d('omwmp_phase_capped_total');
    phase.maxPerCell = has(m1, 'omwmp_phase_max_per_cell') ? Math.max(0, ...[...m1].filter(([k]) => k.startsWith('omwmp_phase_max_per_cell')).map(([, v]) => v)) : NaN;
    phase.maxDemandPerCell = has(m1, 'omwmp_phase_max_demand_per_cell')
      ? Math.max(0, ...[...m1].filter(([k]) => k.startsWith('omwmp_phase_max_demand_per_cell')).map(([, v]) => v)) : NaN;
    checks.push({ gate: 'phase budget (info): capped players / capped keys / admitted per cell / demanded per cell', ok: true,
      value: `${fmt(phase.cappedPlayers, 0)} / ${fmt(phase.cappedKeys, 0)} / ${fmt(phase.maxPerCell, 0)} / ${fmt(phase.maxDemandPerCell, 0)}` });
    const unexpected = d('omwmp_quest_effect_checks_total', /result="unexpected_/);
    add('zero unexpected quest effects (metric)', unexpected === 0, String(unexpected));
    const required = ['omwmp_simpeer_crashed_total', 'omwmp_simpeer_spawned_total', 'omwmp_world_simulated'];
    const absent = required.filter((n) => !has(m0, n) || !has(m1, n));
    if (absent.length) add('peer series present', false, `missing ${absent.join(', ')}`);
    else {
      const crashed = d('omwmp_simpeer_crashed_total');
      const spawned = d('omwmp_simpeer_spawned_total');
      const simulated = sum(m1, 'omwmp_world_simulated');
      const peerUp = sum(m1, 'omwmp_peer_up');
      // OT3-500: each non-default region's peer starts when the bots first stand in it (or the
      // warm spare is promoted and a new spare started): at most 2 starts per extra region.
      const allowed = 2 * (regions - 1);
      add(regions > 1 ? `no peer crash; at most ${allowed} region peer starts (metrics)` : 'no peer crash or restart (metrics)',
        crashed === 0 && spawned <= allowed && simulated === 1 && peerUp >= 1,
        `crashed +${crashed}, spawned +${spawned}, world_simulated ${simulated}, peer_up ${peerUp}`);
    }
    if (meta.kind === 'border') {
      // OT3-500 border correctness. Two simulators for one actor show up as a peer streaming a cell
      // it does not hold (or under a stale epoch after a handover); a lost blow as an
      // AvatarBorderHit dropped for anything but a downed/protected target or the one-pass window
      // where the sender has just become canonical (reported). A border with no fight proves
      // nothing, so no routed blow is a FAIL.
      const notHolder = d('omwmp_actor_batch_rejected_total', /reason="(not_holder|stale_epoch)"/);
      add('zero actor batches from a non-holder or stale epoch (one simulator per actor)', notHolder === 0, String(notHolder));
      const routed = d('omwmp_combat_border_routed_total');
      add('a fight crossed the border (border hits routed > 0)', routed > 0, String(routed));
      const rejected = d('omwmp_avatar_batch_rejected_total', /reason="not_region_peer"/);
      checks.push({ gate: 'non-canonical avatar poses dropped (info)', ok: true, value: String(rejected) });
    }
  }

  const budget = Object.hasOwn(STEP_BUDGETS, meta.step) ? STEP_BUDGETS[meta.step]! : undefined;
  if (budget?.peerRssMaxMb !== undefined) {
    const rss = row ? num(row['peerRssMb']) / regions : NaN;
    add(`peer RSS per region peer <= ${budget.peerRssMaxMb} MB (OT3-209 budget)`, rss <= budget.peerRssMaxMb, `${fmt(rss, 0)} MB`);
  }
  if (budget?.cappedPlayersMax !== undefined) {
    add(`players capped to the base phase <= ${budget.cappedPlayersMax} (OT3-441)`, phase.cappedPlayers <= budget.cappedPlayersMax,
      fmt(phase.cappedPlayers, 0));
  }

  const log = parseLog(s.log);
  if (log.length === 0) add('server log present', false, 'no JSON log lines');
  const t0 = Date.parse(meta.startedAt);
  const t1 = Date.parse(meta.endedAt);
  const inStep = (l: LogLine) => { const t = Date.parse(l.ts ?? ''); return Number.isFinite(t) && t >= t0 && t <= t1; };
  const unattributed = log.filter((l) => l.event === 'quest.peer_journal_unattributed').length;
  add('zero quest.peer_journal_unattributed log lines', unattributed === 0, String(unattributed));
  const stateChanges = log.filter((l) => l.event === 'sim.state' && inStep(l));
  // OT3-500: with regions, a region peer starting in the first regionWarmupMs is expected.
  const warm = (l: LogLine) => regions > 1 && Date.parse(l.ts ?? '') - t0 <= REGION_WARMUP_MS
    && /^simpeer\.cells_unsimulated$/.test(l.event ?? '');
  const peerTrouble = log.filter((l) => /^(simpeer\.(disabled|crashed|recovery_failed|spawn_failed|at_cap|cells_unsimulated)|sim\.outage_)/.test(l.event ?? '') && inStep(l) && !warm(l));
  add('no sim.state change / peer trouble during the step (log)',
    Number.isFinite(t0) && Number.isFinite(t1) && stateChanges.length === 0 && peerTrouble.length === 0,
    !Number.isFinite(t0) || !Number.isFinite(t1) ? 'meta has no step window'
      : `${stateChanges.length} sim.state${stateChanges.map((l) => ` ${String(l['from'])}->${String(l['to'])}`).join(',')}; ${peerTrouble.length} peer events`);

  if (meta.kind === 'border') {
    const drops = log.filter((l) => l.event === 'combat.dropped' && l['name'] === 'AvatarBorderHit' && inStep(l));
    const benign = (w: unknown) => w === 'target is downed or protected' || w === 'sender is canonical';
    const lost = drops.filter((l) => !benign(l['why']));
    add('zero border blows lost (AvatarBorderHit drops)', lost.length === 0,
      `${lost.length} lost${lost.length ? ` (${[...new Set(lost.map((l) => String(l['why'])))].join('; ')})` : ''}; `
      + `${drops.filter((l) => l['why'] === 'sender is canonical').length} in the canonical-switch window`);
  }

  let crossWrites = NaN;
  let kinds: Record<string, number> | undefined;
  if (meta.kind === 'isolation') {
    const isoRow = s.rows.find((r) => r['isolation'] && typeof r['isolation'] === 'object');
    const r = isoRow?.['isolation'] as { violations?: unknown[]; crossovers?: number; persistence?: number; failures?: string[];
      metrics?: { effectUnexpected?: number | null; captured?: number | null }; actions?: { effects?: number; kinds?: Record<string, number> } } | undefined;
    if (!r) add('isolation report present', false, 'no {"isolation": ...} row');
    else {
      const v = Array.isArray(r.violations) ? r.violations.length : NaN;
      crossWrites = v;
      kinds = r.actions?.kinds;
      add('zero isolation violations', v === 0 && r.crossovers === 0 && r.persistence === 0,
        `violations ${fmt(v, 0)}, crossovers ${String(r.crossovers)}, persistence ${String(r.persistence)}${lookedAt(kinds ? [kinds] : [])}`);
      const f = Array.isArray(r.failures) ? r.failures : null;
      add('isolation self-checks clean', f !== null && f.length === 0, f ? (f.length ? f.slice(0, 3).join(' | ') : 'none') : 'failures missing');
      const eu = r.metrics?.effectUnexpected;
      add('zero unexpected quest effects (iso report)', eu === 0, eu === null || eu === undefined ? 'not read (no metrics token?)' : String(eu));
      const cap = r.metrics?.captured;
      add('effects were captured as facts (table loaded)', typeof cap === 'number' && cap > 0 && (r.actions?.effects ?? 0) > 0,
        `captured ${String(cap)}, effects sent ${String(r.actions?.effects)}`);
    }
  }

  const scaleSummary = scale ? judgeScale(s, row, scale, add, m0, m1, inStep, log) : undefined;

  const held = row ? num(row['peerHeldCells']) : NaN;
  const actors = row ? num(row['peerActors']) : NaN;
  const rss = row ? num(row['peerRssMb']) : NaN;
  const cpu = row ? num(row['peerCpuPct']) : NaN;
  const per = (x: number, n: number) => (n > 0 ? x / n : NaN);
  const cost = { heldCells: held, actors, rssMbPerCell: per(rss, held), cpuPctPerCell: per(cpu, held), cpuPctPerActor: per(cpu, actors) };
  if (meta.kind !== 'isolation') {
    checks.push({ gate: 'peer cost (info): held cells / actors / MB per cell / cpu% per cell / cpu% per actor', ok: true,
      value: `${fmt(held, 0)} / ${fmt(actors, 0)} / ${fmt(cost.rssMbPerCell)} / ${fmt(cost.cpuPctPerCell, 2)} / ${fmt(cost.cpuPctPerActor, 3)}` });
  }
  return {
    step: meta.step, kind: meta.kind, bots: meta.bots, pass: checks.every((c) => c.ok), checks,
    summary: { simReal, frameP99, loopP99, bpPct, peerRssMb: rss, alive, crossWrites, ...(kinds ? { kinds } : {}) }, cost, phase,
    ...(scaleSummary ? { scale: scaleSummary } : {}),
  };
}

/** OT3-699: the per-slot checks of a ScaleGates step; returns the figures for the report. */
function judgeScale(s: StepInput, row: Record<string, unknown> | undefined, g: ScaleGates,
  add: (gate: string, ok: boolean, value: string) => void, m0: Map<string, number> | null, m1: Map<string, number> | null,
  inStep: (l: LogLine) => boolean, log: LogLine[]): ScaleSummary {
  const samples = s.rows.flatMap((r) => (r['sample'] && typeof r['sample'] === 'object' ? [r['sample'] as TimelineSample] : []));
  const win = samples.filter((x) => x.win);
  const slots = slotStats(samples, g.simRealFloor);
  const list = (f: (x: SlotStat) => string) => slots.map((x) => `${x.region} ${f(x)}`).join('; ');
  add(`every peer slot: mean sim/real >= ${g.simRealAvgMin} over the window`, slots.length > 0 && slots.every((x) => x.avg >= g.simRealAvgMin),
    slots.length ? list((x) => `${fmt(x.avg, 3)} (${x.samples} samples)`) : `no per-slot samples (${samples.length} sample rows, ${win.length} in the window)`);
  add(`no peer slot under sim/real ${g.simRealFloor} for more than ${g.simRealFloorMaxSec} s`,
    slots.length > 0 && slots.every((x) => x.longestBelowSec <= g.simRealFloorMaxSec),
    slots.length ? list((x) => `longest ${x.longestBelowSec} s, min ${fmt(x.min, 3)}`) : 'no per-slot samples');

  const winLoop = win.map((x) => x.loopP99Ms).filter(Number.isFinite);
  const rowLoop = row ? num(row['loopP99MaxMs'] ?? row['loopP99Ms']) : NaN;
  const loopMax = Math.max(...winLoop, ...(Number.isFinite(rowLoop) ? [rowLoop] : []));
  add(`node event-loop p99 < ${g.loopP99MaxMs} ms (worst 10-s sample of the window)`, Number.isFinite(loopMax) && loopMax < g.loopP99MaxMs,
    `${fmt(loopMax)} ms over ${winLoop.length} samples`);

  const rssPts = [...win.map((x) => x.peerRssMb), ...(row ? [num(row['peerRssMb'])] : [])].filter(Number.isFinite);
  const rssMax = rssPts.length ? Math.max(...rssPts) : NaN;
  const peersMax = Math.max(0, ...win.map((x) => x.peers ?? 0).filter(Number.isFinite));
  add(`peer RSS total < ${g.peerRssTotalMaxMb} MB (worst sample)`, rssMax < g.peerRssTotalMaxMb, `${fmt(rssMax, 0)} MB over ${peersMax} peer process(es)`);
  const nodeRss = [...win.map((x) => x.nodeRssMb ?? NaN), ...(row ? [num(row['nodeRssMb'])] : [])].filter(Number.isFinite);

  const alive = row ? num(row['alive']) : NaN;
  const inWorld = row ? num(row['inWorld']) : NaN;
  const observable = row ? num(row['observable']) : NaN;
  const seenMoving = row ? num(row['seenMoving']) : NaN;
  const bots = s.meta.bots;
  const a = (row?.['admit'] ?? {}) as Record<string, unknown>;
  const stillQueued = num(a['stillQueued']);
  const expectQueue = s.meta.expectQueue === 1;
  const botsSeen = `alive ${fmt(alive, 0)}/${bots}, in a cell (/status) ${fmt(inWorld, 0)}, poses seen ${fmt(seenMoving, 0)} of ${fmt(observable, 0)} bots sharing a cell`;
  if (!expectQueue) {
    add('every bot connected, in the world and moving at the end', alive === bots && inWorld === bots && seenMoving === observable, botsSeen);
  } else {
    // OT3-704: one peer, more areas than its budget. The valve's job is to keep the world at real
    // time by queueing the newest entries, so a queue is the outcome under test. Every admitted bot
    // must still be in the world and moving, every other one in the queue (not dropped), and the
    // queue must be the valve's (held cells / sim/real), not maxPlayers. The per-slot sim/real
    // gates above are unchanged: a valve that queues while the world still slows fails there.
    add('every admitted bot in the world and moving at the end; every other bot queued, none dropped',
      alive > 0 && alive + stillQueued === bots && inWorld === alive && seenMoving === observable,
      `${botsSeen}; still queued ${fmt(stillQueued, 0)}`);
  }
  const botCpu = row ? num(row['botCpuPct']) : NaN;
  add(`bot process CPU < ${g.botCpuMaxPct} % (else the harness may be the limit)`, botCpu < g.botCpuMaxPct, `${fmt(botCpu, 0)} %`);

  const d = (name: string, labels: RegExp) => (m0 && m1 ? sum(m1, name, labels) - sum(m0, name, labels) : NaN);
  const busy = log.filter((l) => l.event === 'sim.busy_refused' && inStep(l));
  const valve = {
    cells: d('omwmp_sim_busy_refused_total', /why="cells"/), simReal: d('omwmp_sim_busy_refused_total', /why="sim_real"/),
    refusals: num(a['refusals']), botsRefused: num(a['botsRefused']), stillQueued: num(a['stillQueued']), longestWaitS: num(a['longestWaitS']),
    log: busy.slice(0, 10).map((l) => `${String(l.ts ?? '?').slice(11, 19)} region=${String(l['region'])} why=${String(l['why'])} cell=${String(l['cellKey'])}`
      + ` loads=${JSON.stringify(l['loads'] ?? null)}`),
  };
  if (busy.length > 10) valve.log.push(`... and ${busy.length - 10} more sim.busy_refused lines (logged at most once a minute)`);
  add('admission valve refusals (info: a refusal is the valve working; a bot still queued fails the bot check above)', true,
    `server: cells ${fmt(valve.cells, 0)}, sim_real ${fmt(valve.simReal, 0)}; bots: ${fmt(valve.refusals, 0)} refusals of ${fmt(valve.botsRefused, 0)} bots, `
    + `${fmt(valve.stillQueued, 0)} still queued, longest wait ${fmt(valve.longestWaitS, 0)} s`);
  if (expectQueue) {
    add('the queue is the admission valve\'s (held cells or sim/real refusals on the server), not maxPlayers',
      stillQueued === 0 || valve.cells + valve.simReal > 0,
      `${fmt(stillQueued, 0)} still queued; server valve refusals: cells ${fmt(valve.cells, 0)}, sim_real ${fmt(valve.simReal, 0)}`);
  }
  return {
    slots, windowSamples: win.length, loopMaxMs: loopMax, peerRssMaxMb: rssMax, nodeRssMaxMb: nodeRss.length ? Math.max(...nodeRss) : NaN,
    peersMax, botCpuPct: botCpu, alive, inWorld, observable, seenMoving, valve,
    setup: `${s.meta.cluster ? `cluster ${s.meta.cluster}` : `${Math.max(1, s.meta.regions ?? 1)} peer region(s)`}, `
      + `${s.meta.cpus ? `--cpus ${s.meta.cpus}` : 'no CPU cap'}${s.meta.cpuset ? ` on cpus ${s.meta.cpuset}` : ''}`
      + `${expectQueue ? ', queue expected' : ''}`,
  };
}

/** OT3-699: the one-screen block of a ScaleGates step. */
export function scaleBlock(v: StepVerdict, minutes?: number): string[] {
  const x = v.scale;
  if (!x) return [];
  const pad = (t: string, n: number) => t.padEnd(n);
  const out = [`== ${v.step}: ${v.pass ? 'PASS' : 'FAIL'}  (${v.bots} bots; ${x.setup}; ${x.slots.length} slot(s) reporting${minutes ? `, ${minutes} min` : ''}, ${x.windowSamples} window samples)`];
  out.push(`   ${pad('slot', 14)}${pad('samples', 9)}${pad('avg s/r', 9)}${pad('min s/r', 9)}${pad('<floor', 9)}${pad('frameP99max', 13)}held max`);
  for (const sl of x.slots) {
    out.push(`   ${pad(sl.region, 14)}${pad(String(sl.samples), 9)}${pad(fmt(sl.avg, 3), 9)}${pad(fmt(sl.min, 3), 9)}${pad(`${sl.longestBelowSec} s`, 9)}`
      + `${pad(`${fmt(sl.frameP99Max)} ms`, 13)}${fmt(sl.heldMax, 0)}`);
  }
  if (!x.slots.length) out.push('   (no per-slot samples: was the run attached with --metrics-token?)');
  out.push(`   node loop p99 max ${fmt(x.loopMaxMs)} ms | peer RSS max ${fmt(x.peerRssMaxMb, 0)} MB (${x.peersMax} procs) | node RSS max ${fmt(x.nodeRssMaxMb, 0)} MB | bot cpu ${fmt(x.botCpuPct, 0)} %`);
  out.push(`   bots: alive ${fmt(x.alive, 0)}/${v.bots}, in a cell ${fmt(x.inWorld, 0)}, moving ${fmt(x.seenMoving, 0)}/${fmt(x.observable, 0)} observable`);
  const q = x.valve;
  out.push(`   valve: server refused cells ${fmt(q.cells, 0)} / sim_real ${fmt(q.simReal, 0)}; bots ${fmt(q.refusals, 0)} refusals over ${fmt(q.botsRefused, 0)} bots, `
    + `${fmt(q.stillQueued, 0)} still queued, longest wait ${fmt(q.longestWaitS, 0)} s`);
  for (const l of q.log) out.push(`     ${l}`);
  for (const c of v.checks.filter((c) => !c.ok)) out.push(`   FAIL ${c.gate}: ${c.value}`);
  return out;
}

export function readStepDir(dir: string): StepInput {
  const read = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : null);
  const meta = JSON.parse(read('meta.json') ?? 'null') as StepMeta | null;
  if (!meta) throw new Error(`${dir}: no meta.json`);
  const rows: Record<string, unknown>[] = [];
  for (const l of (read('rows.jsonl') ?? '').split('\n')) {
    if (!l.trim()) continue;
    try { rows.push(JSON.parse(l) as Record<string, unknown>); } catch { /* a torn last line is just missing data */ }
  }
  return { meta, rows, log: read('server.log') ?? '', before: read('metrics.before.txt'), after: read('metrics.after.txt') };
}

export interface RunInfo { profile: string; config: string; gates: Gates; scale?: ScaleGates }

/** One line per kind of step: "CAPACITY: PASS (4 of 4 steps)". Null when the run had none. */
/** What "0 violations" is about: the journal and the globals always, and of the things in the world only the kinds of effect
 *  some bot made. s100 and s200 stand in two towns whose quests only add something to a pack (2 refs). */
export function lookedAt(runs: readonly Record<string, number>[]): string {
  if (runs.length === 0) return '';
  const all = Object.keys(runs[0]!), made = all.filter((k) => runs.some((r) => (r[k] ?? 0) > 0)), not = all.filter((k) => !made.includes(k));
  return ` (looked at: journal, globals${made.map((k) => `, ${k}`).join('')}${not.length ? `; NOT looked at: ${not.join(', ')}` : ''})`;
}

export function kindLine(verdicts: StepVerdict[], kind: StepMeta['kind']): string | null {
  const of = verdicts.filter((v) => v.kind === kind);
  if (of.length === 0) return null;
  const ok = of.filter((v) => v.pass).length;
  let extra = '';
  if (kind === 'isolation') {
    const w = of.reduce((n, v) => n + v.summary.crossWrites, 0);
    extra = `; cross-character writes ${Number.isFinite(w) ? String(w) : 'not read'}${lookedAt(of.flatMap((v) => (v.summary.kinds ? [v.summary.kinds] : [])))}`;
  } else {
    const worst = (pick: (v: StepVerdict) => number, max: boolean): string => {
      const xs = of.map(pick);
      return xs.every(Number.isFinite) ? String(max ? Math.max(...xs) : Math.min(...xs)) : 'n/a';
    };
    extra = `; worst sim_real_ratio ${worst((v) => v.summary.simReal, false)}, frame p99 ${worst((v) => v.summary.frameP99, true)} ms, `
      + `loop p99 ${worst((v) => v.summary.loopP99, true)} ms, move drops ${worst((v) => Number(v.summary.bpPct.toFixed(2)), true)} %`;
  }
  return `${kind.toUpperCase()}: ${ok === of.length ? 'PASS' : 'FAIL'} (${ok} of ${of.length} steps${extra})`;
}

export function report(verdicts: StepVerdict[], run: RunInfo = { profile: 'default', config: 'minimal', gates: GATES }): string {
  const lines: string[] = [];
  const pad = (s: string, n: number) => s.padEnd(n);
  lines.push(`${pad('step', 18)}${pad('bots', 6)}${pad('alive', 7)}${pad('sim/real', 10)}${pad('frameP99', 10)}${pad('loopP99', 9)}${pad('bp%', 7)}${pad('peerRSS', 9)}verdict`);
  for (const v of verdicts) {
    const s = v.summary;
    lines.push(`${pad(v.step, 18)}${pad(String(v.bots), 6)}${pad(fmt(s.alive, 0), 7)}${pad(fmt(s.simReal, 3), 10)}${pad(fmt(s.frameP99), 10)}`
      + `${pad(fmt(s.loopP99), 9)}${pad(fmt(s.bpPct, 2), 7)}${pad(fmt(s.peerRssMb, 0), 9)}${v.pass ? 'PASS' : 'FAIL'}`);
  }
  for (const v of verdicts) {
    lines.push('', `[${v.pass ? 'PASS' : 'FAIL'}] ${v.step} (${v.kind}, ${v.bots} bots)`);
    for (const c of v.checks) lines.push(`  ${c.ok ? 'ok  ' : 'FAIL'} ${c.gate}: ${c.value}`);
  }
  // OT3-699: one screen per step, last, so the summary is what stays on the terminal.
  for (const v of verdicts) if (v.scale) lines.push('', ...scaleBlock(v));
  const failed = verdicts.filter((v) => !v.pass).map((v) => v.step);
  lines.push('', `THRESHOLDS (profile ${run.profile}, ${run.config} config): ${run.scale ? describeScaleGates(run.scale) : describeGates(run.gates)}`);
  for (const kind of ['capacity', 'isolation'] as const) {
    const l = kindLine(verdicts, kind);
    if (l) lines.push(l);
  }
  lines.push(verdicts.length === 0 ? 'VERDICT: FAIL (no steps found)'
    : failed.length ? `VERDICT: FAIL (${failed.join(', ')})` : `VERDICT: PASS (${verdicts.length} steps)`);
  return lines.join('\n');
}

/** <out>/profile.json, written by run-playtest-soak.sh. Absent = the default thresholds (a results
 *  dir from before profiles). Present but unreadable throws: the run cannot be judged. */
export function readRunInfo(out: string): RunInfo {
  const f = join(out, 'profile.json');
  if (!existsSync(f)) return { profile: 'default', config: 'minimal', gates: GATES };
  let j: Record<string, unknown>;
  try { j = JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>; } catch (err) { throw new Error(`${f}: ${(err as Error).message}`); }
  if (typeof j['profile'] !== 'string' || typeof j['config'] !== 'string') throw new Error(`${f}: no profile or config name`);
  try {
    return { profile: j['profile'], config: j['config'], gates: gatesFromJson(j['gates']),
      ...(j['scale'] !== undefined ? { scale: scaleGatesFromJson(j['scale']) } : {}) };
  } catch (err) { throw new Error(`${f}: ${(err as Error).message}`); }
}

export function evaluateDir(out: string, gates: Gates = readRunInfo(out).gates, scale: ScaleGates | undefined = readRunInfo(out).scale): StepVerdict[] {
  return readdirSync(out).sort()
    .map((d) => join(out, d))
    .filter((d) => statSync(d).isDirectory() && existsSync(join(d, 'meta.json')))
    .map((d) => evaluateStep(readStepDir(d), gates, scale));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2];
  if (!out) { console.error('usage: soak-verdict.ts <out-dir>'); process.exit(2); }
  let run: RunInfo;
  try { run = readRunInfo(out); } catch (err) { console.log(`VERDICT: FAIL (${(err as Error).message})`); process.exit(1); }
  const verdicts = evaluateDir(out, run.gates, run.scale);
  console.log(report(verdicts, run));
  // Machine-readable twin of the report (the coordinator's runs read this, not the text).
  try { writeFileSync(join(out, 'verdict.json'), JSON.stringify({ profile: run.profile, config: run.config, gates: run.gates, pass: verdicts.length > 0 && verdicts.every((v) => v.pass), steps: verdicts }, null, 2) + '\n'); } catch { /* read-only dir */ }
  process.exit(verdicts.length > 0 && verdicts.every((v) => v.pass) ? 0 : 1);
}
