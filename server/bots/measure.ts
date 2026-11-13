// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// The measurement reports of docs/MEASUREMENTS.md: each reads what a run left behind, writes a
// machine-readable <name>.json next to it, prints a short text and exits 1 on FAIL. Missing data is
// a FAIL (an unjudged threshold does not hold), as in bots/soak-verdict.ts.
//
//   npx tsx bots/measure.ts census <soak out dir | metrics file | server.log ...>   OT3-440
//   npx tsx bots/measure.ts drift  <soak out dir | metrics.after.txt> [--baseline <before>] [--link clean|rtt150|loss]   OT3-499
//   npx tsx bots/measure.ts growth <soak out dir>                                   OT3-444
//     every command: --json <file> also writes the result there (a directory input writes <name>.json in it anyway)
//     options: --max-effect-unexpected N --max-capped-players N       (census)
//              --max-p50 U --max-tail U --max-delay S --min-windows N (drift)
//              --active-min-per-month M --max-mb-per-char-month MB --max-cell-doc-kb KB --max-flush-p99-ms MS (growth)
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
// @ts-ignore -- a plain .mjs tool, no types
import { parseCensus, rank, subtract, formatTable, BYS } from '../tools/census-export.mjs';
import { parseProm } from './soak-verdict';

type Prom = Map<string, number>;
export interface Report { name: string; pass: boolean; failures: string[]; text: string; json: Record<string, unknown> }

// ---------------------------------------------------------------- histogram helpers

/** Cumulative buckets of `name` whose labels contain `want` (e.g. `q="p95"`), delta of m1 over m0:
 *  [[le, count]] ascending, +Inf last. */
export function histogram(m1: Prom, m0: Prom | null, name: string, want = ''): [number, number][] {
  const out = new Map<number, number>();
  for (const [k, v] of m1) {
    if (!k.startsWith(`${name}_bucket{`) || (want && !k.includes(want))) continue;
    const le = /le="([^"]+)"/.exec(k)?.[1];
    if (le === undefined) continue;
    const bound = le === '+Inf' ? Infinity : Number(le);
    out.set(bound, (out.get(bound) ?? 0) + v - (m0?.get(k) ?? 0));
  }
  return [...out.entries()].sort((a, b) => a[0] - b[0]);
}
/** Upper bound of the bucket holding the q-quantile (NaN with no observations). */
export function bucketQuantile(h: [number, number][], q: number): number {
  const total = h.length ? h[h.length - 1]![1] : 0;
  if (!(total > 0)) return NaN;
  const want = q * total;
  for (const [le, c] of h) if (c >= want) return le;
  return Infinity;
}
const seriesDelta = (m1: Prom, m0: Prom | null, name: string): number => {
  let s = 0;
  for (const [k, v] of m1) if (k === name || k.startsWith(`${name}{`)) s += v - (m0?.get(k) ?? 0);
  return s;
};
const fmt = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : 'n/a');

// ---------------------------------------------------------------- inputs

const read = (f: string): string | null => (existsSync(f) ? readFileSync(f, 'utf8') : null);
/** Step directories of a soak out dir (each with a meta.json), or [dir] itself when it is one. */
function stepDirs(dir: string): string[] {
  if (existsSync(join(dir, 'meta.json'))) return [dir];
  return readdirSync(dir).sort().map((d) => join(dir, d)).filter((d) => statSync(d).isDirectory() && existsSync(join(d, 'meta.json')));
}

// ---------------------------------------------------------------- OT3-440: census

export interface CensusOpts { maxEffectUnexpected: number; maxCappedPlayers: number }
export const CENSUS_DEFAULTS: CensusOpts = { maxEffectUnexpected: 0, maxCappedPlayers: 0 };

/** One input = one process lifetime: `after` (scrape or log text) minus `before` when there is one. */
export interface CensusInput { label: string; after: string; before?: string }

export function censusReport(inputs: CensusInput[], o: CensusOpts = CENSUS_DEFAULTS): Report {
  const failures: string[] = [];
  let rows: { event: string; by: string; id: string; n: number }[] = [];
  const counters: string[] = [];
  for (const i of inputs) {
    const got = parseCensus(i.after) as typeof rows;
    rows = rows.concat(i.before !== undefined ? (subtract(got, parseCensus(i.before)) as typeof rows) : got);
    const m = parseProm(i.after);
    // The counters exist when the build exposes them: a scrape with no omwmp_phase_capped_total
    // series is a build from before OT3-440 (a log input proves nothing either way).
    if (m && !([...m.keys()].some((k) => k === 'omwmp_phase_capped_total' || k.startsWith('omwmp_phase_capped_total{')))) {
      failures.push(`${i.label}: the scrape has no omwmp_phase_capped_total series (a build without the OT3-440 census)`);
    }
    if (m) counters.push(i.label);
  }
  if (inputs.length === 0) failures.push('no input (a metrics scrape or a server log)');
  const total = (event: string) => rows.filter((r) => r.event === event && r.by === 'cell').reduce((n, r) => n + r.n, 0)
    || rows.filter((r) => r.event === event && r.by === 'script').reduce((n, r) => n + r.n, 0);
  const t = {
    peerDropped: total('peer_dropped'), peerWorld: total('peer_world'), effectUnattributed: total('effect_unattributed'),
    effectUnexpected: total('effect_unexpected'), forkRefused: total('fork_refused'), phaseCapped: total('phase_capped'),
    cappedPlayers: total('phase_capped_players'),
  };
  if (t.effectUnexpected > o.maxEffectUnexpected) failures.push(`${t.effectUnexpected} unexpected client effects (> ${o.maxEffectUnexpected})`);
  if (t.cappedPlayers > o.maxCappedPlayers) failures.push(`${t.cappedPlayers} players capped to the base phase (> ${o.maxCappedPlayers})`);
  const ranked = Object.fromEntries((BYS as string[]).map((by) => [by, rank(rows, by, { top: 50 })]));
  const text = [`OT3-440 census over ${inputs.length} input(s): ${Object.entries(t).map(([k, v]) => `${k} ${v}`).join(', ')}`,
    ...(BYS as string[]).map((by) => formatTable(by, ranked[by] as never)).filter(Boolean),
    `thresholds: effect_unexpected <= ${o.maxEffectUnexpected}, capped players <= ${o.maxCappedPlayers}; the ranked script list is the output (it feeds the overrides table)`].join('\n');
  return { name: 'census', pass: failures.length === 0, failures, text, json: { totals: t, ranked, thresholds: o } };
}

// ---------------------------------------------------------------- OT3-499: puppet drift

export interface DriftOpts { maxP50: number; maxTail: number; maxDelayS: number; minWindows: number }
export const DRIFT_LINKS: Record<string, DriftOpts> = {
  clean: { maxP50: 64, maxTail: 256, maxDelayS: 0.2, minWindows: 3 },
  rtt150: { maxP50: 128, maxTail: 512, maxDelayS: 0.3, minWindows: 3 },
  loss: { maxP50: 192, maxTail: 768, maxDelayS: 0.4, minWindows: 3 },
};

/** The clients' own drift telemetry (omwmp_client_puppet_drift_units, one observation per client
 *  per 10 s window and quantile q): the typical window's p95 and the tail of the window p95s. */
export function driftReport(after: string, before: string | null, o: DriftOpts, link: string): Report {
  const failures: string[] = [];
  const m1 = parseProm(after);
  const m0 = before ? parseProm(before) : null;
  let p50 = NaN, tail = NaN, max = NaN, windows = 0, delay = NaN, resets = NaN;
  if (!m1) failures.push('the scrape holds no omwmp_ series');
  else {
    const h95 = histogram(m1, m0, 'omwmp_client_puppet_drift_units', 'q="p95"');
    windows = h95.length ? h95[h95.length - 1]![1] : 0;
    p50 = bucketQuantile(h95, 0.5);
    tail = bucketQuantile(h95, 0.95);
    max = bucketQuantile(histogram(m1, m0, 'omwmp_client_puppet_drift_units', 'q="max"'), 0.5);
    const dc = seriesDelta(m1, m0, 'omwmp_client_puppet_interp_delay_seconds_count');
    delay = dc > 0 ? seriesDelta(m1, m0, 'omwmp_client_puppet_interp_delay_seconds_sum') / dc : NaN;
    resets = seriesDelta(m1, m0, 'omwmp_client_puppet_buffer_resets_total');
    if (windows < o.minWindows) failures.push(`only ${windows} drift windows (need ${o.minWindows}): no browser client reported, or the run was too short`);
    if (!(p50 <= o.maxP50)) failures.push(`typical window p95 drift ${fmt(p50, 0)} > ${o.maxP50} units`);
    if (!(tail <= o.maxTail)) failures.push(`tail (p95 of window p95s) ${fmt(tail, 0)} > ${o.maxTail} units`);
    if (!(delay <= o.maxDelayS)) failures.push(`mean interpolation delay ${fmt(delay, 3)} s > ${o.maxDelayS} s`);
  }
  const text = `OT3-499 puppet drift (${link}): ${windows} windows; window p95 median <= ${fmt(p50, 0)} u (max ${o.maxP50}), tail <= ${fmt(tail, 0)} u (max ${o.maxTail}), `
    + `worst-sample median <= ${fmt(max, 0)} u, mean delay ${fmt(delay, 3)} s (max ${o.maxDelayS}), buffer resets ${fmt(resets, 0)}`
    + '. Bucket upper bounds, units of 1/70 m. The two-client scenario s448 gives the owner-vs-puppet distance and lag.';
  return { name: 'drift', pass: failures.length === 0, failures, text, json: { link, windows, windowP95Median: p50, tail, worstSampleMedian: max, meanDelayS: delay, resets, thresholds: o } };
}

// ---------------------------------------------------------------- OT3-444: growth

export interface GrowthOpts { activeMinPerMonth: number; maxMbPerCharMonth: number; maxCellDocKb: number; maxFlushP99Ms: number }
export const GROWTH_DEFAULTS: GrowthOpts = { activeMinPerMonth: 600, maxMbPerCharMonth: 50, maxCellDocKb: 512, maxFlushP99Ms: 250 };

interface Probe { totalBytes?: number; files?: Record<string, number>; cells?: { n: number; totalBytes: number; p50: number; p95: number; max: number; top: { cellKey: string; bytes: number }[] };
  players?: { characters: number | null } }
const probeOf = (t: string | null): Probe | null => { try { return t && t.trim() ? (JSON.parse(t) as Probe) : null; } catch { return null; } };

export interface GrowthInput { step: string; bots: number; minutes: number; before: string | null; after: string | null; metricsBefore: string | null; metricsAfter: string | null }

export function growthReport(steps: GrowthInput[], o: GrowthOpts = GROWTH_DEFAULTS): Report {
  const failures: string[] = [];
  const rows: Record<string, unknown>[] = [];
  const lines: string[] = [];
  if (steps.length === 0) failures.push('no step with a meta.json');
  for (const s of steps) {
    const a = probeOf(s.before), b = probeOf(s.after);
    if (!a || !b || a.totalBytes === undefined || b.totalBytes === undefined) { failures.push(`${s.step}: no db.before.json / db.after.json (the probe did not run)`); continue; }
    const chars = Math.max(1, s.bots);
    const grew = b.totalBytes - a.totalBytes;
    const fileGrowth = Object.fromEntries(Object.entries(b.files ?? {}).map(([f, n]) => [f, n - (a.files?.[f] ?? 0)]).filter(([, n]) => (n as number) !== 0));
    const perCharMin = grew / chars / Math.max(1, s.minutes);
    const perCharMonthMb = (perCharMin * o.activeMinPerMonth) / 1048576;
    const m1 = parseProm(s.metricsAfter), m0 = parseProm(s.metricsBefore);
    const flush = m1 ? bucketQuantile(histogram(m1, m0, 'omwmp_persist_flush_seconds'), 0.99) * 1000 : NaN;
    const maxCell = b.cells?.max ?? NaN;
    rows.push({ step: s.step, bots: s.bots, minutes: s.minutes, bytesGrown: grew, bytesPerCharPerMinute: perCharMin, mbPerCharPerMonth: perCharMonthMb,
      files: fileGrowth, cells: b.cells ?? null, charactersAfter: b.players?.characters ?? null, flushP99Ms: flush });
    lines.push(`${s.step}: grew ${(grew / 1024).toFixed(0)} KB over ${s.minutes} min with ${chars} characters = ${perCharMonthMb.toFixed(2)} MB per character per month `
      + `(at ${o.activeMinPerMonth} active min/month); cell docs ${b.cells?.n ?? '?'} (p95 ${fmt((b.cells?.p95 ?? NaN) / 1024)} KB, max ${fmt(maxCell / 1024)} KB); flush p99 <= ${fmt(flush, 0)} ms`);
    if (!(perCharMonthMb <= o.maxMbPerCharMonth)) failures.push(`${s.step}: ${perCharMonthMb.toFixed(1)} MB per character per month > ${o.maxMbPerCharMonth}`);
    if (!(maxCell <= o.maxCellDocKb * 1024)) failures.push(`${s.step}: largest cell doc ${fmt(maxCell / 1024)} KB > ${o.maxCellDocKb} KB`);
    if (!(flush <= o.maxFlushP99Ms)) failures.push(`${s.step}: persistence flush p99 ${fmt(flush, 0)} ms > ${o.maxFlushP99Ms} ms`);
  }
  lines.push(`thresholds: <= ${o.maxMbPerCharMonth} MB per character per month, cell doc <= ${o.maxCellDocKb} KB, flush p99 <= ${o.maxFlushP99Ms} ms. `
    + 'Bots act more than a person: the monthly figure is an upper bound, linear in active minutes.');
  return { name: 'growth', pass: failures.length === 0, failures, text: lines.join('\n'), json: { steps: rows, thresholds: o } };
}

// ---------------------------------------------------------------- CLI

function opts(argv: string[]): { pos: string[]; kv: Map<string, string> } {
  const pos: string[] = [];
  const kv = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) { const v = argv[++i]; if (v === undefined) throw new Error(`${a} needs a value`); kv.set(a.slice(2), v); } else pos.push(a);
  }
  return { pos, kv };
}
const numOpt = (kv: Map<string, string>, k: string, d: number): number => {
  if (!kv.has(k)) return d;
  const n = Number(kv.get(k));
  if (!Number.isFinite(n) || n < 0) throw new Error(`--${k} must be a number`);
  return n;
};

export function run(argv: string[]): Report {
  const [cmd, ...rest] = argv;
  const { pos, kv } = opts(rest);
  if (cmd === 'census') {
    if (pos.length === 0) throw new Error('census needs a soak out dir, a metrics file or a server.log');
    const inputs: CensusInput[] = [];
    for (const p of pos) {
      if (!existsSync(p)) throw new Error(`${p} does not exist`);
      if (statSync(p).isDirectory()) {
        for (const d of stepDirs(p)) {
          const after = read(join(d, 'metrics.after.txt'));
          const log = read(join(d, 'server.log'));
          // The scrape is the census (top 200 ids); the log is the fallback when the scrape is empty.
          if (after && parseProm(after)) inputs.push({ label: d, after, ...(read(join(d, 'metrics.before.txt')) ? { before: read(join(d, 'metrics.before.txt'))! } : {}) });
          else if (log) inputs.push({ label: d, after: log });
        }
      } else inputs.push({ label: p, after: readFileSync(p, 'utf8') });
    }
    const r = censusReport(inputs, { maxEffectUnexpected: numOpt(kv, 'max-effect-unexpected', 0), maxCappedPlayers: numOpt(kv, 'max-capped-players', 0) });
    if (pos.length === 1 && statSync(pos[0]!).isDirectory()) writeFileSync(join(pos[0]!, 'census.json'), JSON.stringify({ pass: r.pass, failures: r.failures, ...r.json }, null, 2) + '\n');
    return r;
  }
  if (cmd === 'drift') {
    const p = pos[0];
    if (!p || !existsSync(p)) throw new Error('drift needs a soak out dir or a metrics scrape');
    const link = kv.get('link') ?? 'clean';
    const base = DRIFT_LINKS[link];
    if (!base) throw new Error(`--link must be one of ${Object.keys(DRIFT_LINKS).join(', ')}`);
    const o: DriftOpts = { maxP50: numOpt(kv, 'max-p50', base.maxP50), maxTail: numOpt(kv, 'max-tail', base.maxTail), maxDelayS: numOpt(kv, 'max-delay', base.maxDelayS), minWindows: numOpt(kv, 'min-windows', base.minWindows) };
    let after: string | null, before: string | null = kv.has('baseline') ? read(kv.get('baseline')!) : null;
    if (statSync(p).isDirectory()) {
      // The step with the most windows is the one the browsers were in; with several, add them up by scraping the last.
      const dirs = stepDirs(p);
      const last = dirs[dirs.length - 1];
      if (!last) throw new Error('no step directory');
      after = read(join(last, 'metrics.after.txt'));
      before = read(join(dirs[0]!, 'metrics.before.txt'));
    } else after = read(p);
    const r = driftReport(after ?? '', before, o, link);
    if (statSync(p).isDirectory()) writeFileSync(join(p, 'drift.json'), JSON.stringify({ pass: r.pass, failures: r.failures, ...r.json }, null, 2) + '\n');
    return r;
  }
  if (cmd === 'growth') {
    const p = pos[0];
    if (!p || !existsSync(p) || !statSync(p).isDirectory()) throw new Error('growth needs a soak out dir');
    const o: GrowthOpts = { activeMinPerMonth: numOpt(kv, 'active-min-per-month', GROWTH_DEFAULTS.activeMinPerMonth), maxMbPerCharMonth: numOpt(kv, 'max-mb-per-char-month', GROWTH_DEFAULTS.maxMbPerCharMonth),
      maxCellDocKb: numOpt(kv, 'max-cell-doc-kb', GROWTH_DEFAULTS.maxCellDocKb), maxFlushP99Ms: numOpt(kv, 'max-flush-p99-ms', GROWTH_DEFAULTS.maxFlushP99Ms) };
    const steps = stepDirs(p).map((d): GrowthInput => {
      const meta = JSON.parse(read(join(d, 'meta.json')) ?? '{}') as { step?: string; bots?: number; startedAt?: string; endedAt?: string };
      const ms = Date.parse(meta.endedAt ?? '') - Date.parse(meta.startedAt ?? '');
      return { step: meta.step ?? d, bots: meta.bots ?? 0, minutes: Number.isFinite(ms) ? ms / 60000 : 0, before: read(join(d, 'db.before.json')), after: read(join(d, 'db.after.json')),
        metricsBefore: read(join(d, 'metrics.before.txt')), metricsAfter: read(join(d, 'metrics.after.txt')) };
    });
    const r = growthReport(steps, o);
    writeFileSync(join(p, 'growth.json'), JSON.stringify({ pass: r.pass, failures: r.failures, ...r.json }, null, 2) + '\n');
    return r;
  }
  throw new Error('usage: measure.ts census|drift|growth <input> [options] (see the file header)');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const argv = process.argv.slice(2);
    const r = run(argv);
    const j = argv.indexOf('--json');
    if (j >= 0 && argv[j + 1]) writeFileSync(argv[j + 1]!, JSON.stringify({ pass: r.pass, failures: r.failures, ...r.json }, null, 2) + '\n');
    console.log(r.text);
    for (const f of r.failures) console.log(`FAIL ${f}`);
    console.log(`MEASURE ${r.name.toUpperCase()}: ${r.pass ? 'PASS' : 'FAIL'}`);
    process.exitCode = r.pass ? 0 : 1;
  } catch (err) { console.error(`measure: ${(err as Error).message}`); process.exitCode = 2; }
}
