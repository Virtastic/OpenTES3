// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Pass/fail for a run-playtest-soak.sh results directory (OT3-308 / OT3-306 / OT3-209 / OT3-139).
//
//   npx tsx bots/soak-verdict.ts <out-dir>        # table + one verdict per step; exit 1 on any FAIL
//
// Each step is a subdirectory written by run-playtest-soak.sh:
//   meta.json            { step, kind: "capacity" | "isolation", bots, exitCode, startedAt, endedAt }
//   rows.jsonl           soak.ts --json output (a step row; an {"isolation": report} row for isolation)
//   server.log           `docker logs` of that step's container (JSON lines)
//   metrics.before.txt   /metrics scraped after the peer was ready, before the bots joined
//   metrics.after.txt    /metrics scraped after soak.ts exited
//
// MISSING DATA IS A FAIL, never a pass: a NaN frame p99, an absent row, an unreadable scrape or a
// null isolation counter means the gate could not be judged, and an unjudged gate does not hold.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const GATES = {
  simRealMin: 0.95,
  peerFrameP99MaxMs: 50,
  loopP99MaxMs: 50,
  bpDropMaxPct: 2,
} as const;

export interface StepMeta {
  step: string;
  kind: 'capacity' | 'isolation';
  bots: number;
  exitCode: number;
  startedAt: string; // ISO, soak.ts start
  endedAt: string; // ISO, soak.ts exit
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
  summary: { simReal: number; frameP99: number; loopP99: number; bpPct: number; peerRssMb: number; alive: number };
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

export function evaluateStep(s: StepInput): StepVerdict {
  const checks: Check[] = [];
  const add = (gate: string, ok: boolean, value: string) => checks.push({ gate, ok, value });
  const { meta } = s;

  add('soak.ts exit 0 (its own drop/leak/latency gate)', meta.exitCode === 0, `exit ${meta.exitCode}`);

  const row = s.rows.filter((r) => typeof r['n'] === 'number').pop();
  const alive = row ? num(row['alive']) : NaN;
  add('step row present, all bots alive', !!row && num(row['n']) === meta.bots && alive === meta.bots,
    row ? `n=${String(row['n'])} alive=${fmt(alive, 0)} of ${meta.bots}` : 'no step row in rows.jsonl');

  const simReal = row ? num(row['peerSimReal']) : NaN;
  add(`peer sim/real >= ${GATES.simRealMin}`, simReal >= GATES.simRealMin, fmt(simReal, 3));
  const frameP99 = row ? num(row['peerFrameP99']) : NaN;
  add(`peer frame p99 < ${GATES.peerFrameP99MaxMs} ms`, frameP99 < GATES.peerFrameP99MaxMs, `${fmt(frameP99)} ms`);
  const loopP99 = row ? num(row['loopP99Ms']) : NaN;
  add(`node event-loop p99 < ${GATES.loopP99MaxMs} ms`, loopP99 < GATES.loopP99MaxMs, `${fmt(loopP99)} ms`);

  const m0 = parseProm(s.before);
  const m1 = parseProm(s.after);
  let bpPct = NaN;
  if (!m0 || !m1) {
    add('metrics scraped before and after', false, `${m0 ? 'before ok' : 'before MISSING'}, ${m1 ? 'after ok' : 'after MISSING'}`);
  } else {
    const d = (name: string, labels?: RegExp) => sum(m1, name, labels) - sum(m0, name, labels);
    // Move frames handed to a socket (merged-away ones included) vs. those superseded on a
    // backed-up socket: the share of pose frames a slow reader lost. Actor drops have no
    // denominator on /metrics and are reported, not gated (soak.ts gates delivery itself).
    const frames = d('omwmp_move_batch_frames_total');
    const bpMove = d('omwmp_backpressure_dropped_total', /kind="move"/);
    const bpActor = d('omwmp_backpressure_dropped_total', /kind="actor"/);
    bpPct = bpMove === 0 ? 0 : frames > 0 ? (bpMove / frames) * 100 : Infinity;
    add(`backpressure move drops < ${GATES.bpDropMaxPct} %`, bpPct < GATES.bpDropMaxPct,
      `${fmt(bpPct, 2)} % (${bpMove} of ${frames} frames; actor drops ${bpActor})`);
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
      add('no peer crash or restart (metrics)', crashed === 0 && spawned === 0 && simulated === 1 && peerUp >= 1,
        `crashed +${crashed}, spawned +${spawned}, world_simulated ${simulated}, peer_up ${peerUp}`);
    }
  }

  const log = parseLog(s.log);
  if (log.length === 0) add('server log present', false, 'no JSON log lines');
  const t0 = Date.parse(meta.startedAt);
  const t1 = Date.parse(meta.endedAt);
  const inStep = (l: LogLine) => { const t = Date.parse(l.ts ?? ''); return Number.isFinite(t) && t >= t0 && t <= t1; };
  const unattributed = log.filter((l) => l.event === 'quest.peer_journal_unattributed').length;
  add('zero quest.peer_journal_unattributed log lines', unattributed === 0, String(unattributed));
  const stateChanges = log.filter((l) => l.event === 'sim.state' && inStep(l));
  const peerTrouble = log.filter((l) => /^(simpeer\.(disabled|crashed|recovery_failed|spawn_failed|at_cap|cells_unsimulated)|sim\.outage_)/.test(l.event ?? '') && inStep(l));
  add('no sim.state change / peer trouble during the step (log)',
    Number.isFinite(t0) && Number.isFinite(t1) && stateChanges.length === 0 && peerTrouble.length === 0,
    !Number.isFinite(t0) || !Number.isFinite(t1) ? 'meta has no step window'
      : `${stateChanges.length} sim.state${stateChanges.map((l) => ` ${String(l['from'])}->${String(l['to'])}`).join(',')}; ${peerTrouble.length} peer events`);

  if (meta.kind === 'isolation') {
    const isoRow = s.rows.find((r) => r['isolation'] && typeof r['isolation'] === 'object');
    const r = isoRow?.['isolation'] as { violations?: unknown[]; crossovers?: number; persistence?: number; failures?: string[];
      metrics?: { effectUnexpected?: number | null; captured?: number | null }; actions?: { effects?: number } } | undefined;
    if (!r) add('isolation report present', false, 'no {"isolation": ...} row');
    else {
      const v = Array.isArray(r.violations) ? r.violations.length : NaN;
      add('zero isolation violations', v === 0 && r.crossovers === 0 && r.persistence === 0,
        `violations ${fmt(v, 0)}, crossovers ${String(r.crossovers)}, persistence ${String(r.persistence)}`);
      const f = Array.isArray(r.failures) ? r.failures : null;
      add('isolation self-checks clean', f !== null && f.length === 0, f ? (f.length ? f.slice(0, 3).join(' | ') : 'none') : 'failures missing');
      const eu = r.metrics?.effectUnexpected;
      add('zero unexpected quest effects (iso report)', eu === 0, eu === null || eu === undefined ? 'not read (no metrics token?)' : String(eu));
      const cap = r.metrics?.captured;
      add('effects were captured as facts (table loaded)', typeof cap === 'number' && cap > 0 && (r.actions?.effects ?? 0) > 0,
        `captured ${String(cap)}, effects sent ${String(r.actions?.effects)}`);
    }
  }

  return {
    step: meta.step, kind: meta.kind, bots: meta.bots, pass: checks.every((c) => c.ok), checks,
    summary: { simReal, frameP99, loopP99, bpPct, peerRssMb: row ? num(row['peerRssMb']) : NaN, alive },
  };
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

export function report(verdicts: StepVerdict[]): string {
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
  const failed = verdicts.filter((v) => !v.pass).map((v) => v.step);
  lines.push('', verdicts.length === 0 ? 'VERDICT: FAIL (no steps found)'
    : failed.length ? `VERDICT: FAIL (${failed.join(', ')})` : `VERDICT: PASS (${verdicts.length} steps)`);
  return lines.join('\n');
}

export function evaluateDir(out: string): StepVerdict[] {
  return readdirSync(out).sort()
    .map((d) => join(out, d))
    .filter((d) => statSync(d).isDirectory() && existsSync(join(d, 'meta.json')))
    .map((d) => evaluateStep(readStepDir(d)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2];
  if (!out) { console.error('usage: soak-verdict.ts <out-dir>'); process.exit(2); }
  const verdicts = evaluateDir(out);
  console.log(report(verdicts));
  process.exit(verdicts.length > 0 && verdicts.every((v) => v.pass) ? 0 : 1);
}
