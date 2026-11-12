// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-440: the effect census as a ranked table. Which scripts change the shared world with no
// causer, which client effects the stage tables do not know, where fights could not fork and
// where the phase budget capped players.
//
//   node tools/census-export.mjs [--by script|cell|record|why] [--event <name>] [--top 50]
//        [--baseline <older scrape>] [--json] <file | ->
//
// The input is either
//   - a /metrics scrape (Prometheus text): the `omwmp_census_total{event,by,id}` series
//     (src/metrics.ts). The server names at most 200 ids per (event, by); the rest is the row
//     "other". --baseline subtracts an older scrape of the same process (ids that went down are
//     treated as a restart and taken whole).
//   - a server log (JSON lines, e.g. <dataDir>/logs/server.log or `docker compose logs`): the
//     events phase.peer_unattributed_dropped, phase.world_unattributed,
//     phase.capture_unattributed, phase.effect_unexpected, phase.fork_capped and phase.capped.
//     Not capped at 200, but: `peer_nonphase` has no log line (metrics only), a fork refusal's
//     record id is not logged, and phase.capped is written at most once per 10 s (the lines it
//     skipped are added to the row "other").
// The kind is detected per line, so a file holding both works.
//
// Output: one table per `by`, most events first (ties by id); "other" is always last.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const METRIC = 'omwmp_census_total';
export const BYS = ['script', 'cell', 'record', 'why'];
const MAX_ID = 96;

const LOG_EVENTS = {
  'phase.peer_unattributed_dropped': (e) => [['peer_dropped', { script: e.script, cell: e.cellKey }, 1]],
  'phase.world_unattributed': (e) => [['peer_world', { script: e.script, cell: e.cellKey }, 1]],
  'phase.capture_unattributed': (e) => [['effect_unattributed', { script: e.script, cell: e.cellKey }, 1]],
  'phase.effect_unexpected': (e) => [['effect_unexpected', { script: e.script, cell: e.cellKey, record: e.target }, 1]],
  'phase.fork_capped': (e) => [['fork_refused', { why: e.why, cell: e.cellKey }, 1]],
  'phase.capped': (e) => {
    const players = Number.isFinite(e.players) && e.players > 0 ? e.players : 1;
    const out = [['phase_capped', { cell: e.cellKey }, 1], ['phase_capped_players', { cell: e.cellKey }, players]];
    if (Number.isFinite(e.suppressed) && e.suppressed > 0) out.push(['phase_capped', { cell: 'other' }, e.suppressed, true]);
    return out;
  },
};

/** The same folding the server applies (metrics.ts Census.id). */
export function censusId(raw) {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase().slice(0, MAX_ID) : '';
  return s === '' ? 'none' : s === 'other' ? '_other' : s;
}

function unescapeLabel(v) {
  return v.replace(/\\(.)/g, (_m, c) => (c === 'n' ? '\n' : c));
}

function parseMetricLine(line) {
  if (!line.startsWith(METRIC + '{')) return undefined;
  const close = line.lastIndexOf('}');
  if (close < 0) return undefined;
  const labels = {};
  for (const m of line.slice(METRIC.length + 1, close).matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"/g)) labels[m[1]] = unescapeLabel(m[2]);
  const n = Number(line.slice(close + 1).trim().split(/\s+/)[0]);
  if (!labels.event || !labels.by || labels.id === undefined || !Number.isFinite(n)) return undefined;
  return { event: labels.event, by: labels.by, id: labels.id, n };
}

/** Text (a scrape, a log, or both) -> [{ event, by, id, n }], one row per distinct triple. */
export function parseCensus(text) {
  const acc = new Map();
  const add = (event, by, id, n) => {
    const k = `${event}\0${by}\0${id}`;
    const r = acc.get(k);
    if (r) r.n += n; else acc.set(k, { event, by, id, n });
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const m = parseMetricLine(line);
    if (m) { add(m.event, m.by, m.id, m.n); continue; }
    const brace = line.indexOf('{'); // `docker compose logs` prefixes the container name
    if (brace < 0) continue;
    let e;
    try { e = JSON.parse(line.slice(brace)); } catch { continue; }
    const map = e && typeof e.event === 'string' ? LOG_EVENTS[e.event] : undefined;
    if (!map) continue;
    for (const [event, ids, n, verbatim] of map(e)) {
      for (const by of BYS) if (by in ids) add(event, by, verbatim ? ids[by] : censusId(ids[by]), n);
    }
  }
  return [...acc.values()];
}

/** rows - baseline, per triple. A value below its baseline means the process restarted. */
export function subtract(rows, baseline) {
  const base = new Map(baseline.map((r) => [`${r.event}\0${r.by}\0${r.id}`, r.n]));
  return rows.map((r) => {
    const b = base.get(`${r.event}\0${r.by}\0${r.id}`) ?? 0;
    return { ...r, n: r.n >= b ? r.n - b : r.n };
  }).filter((r) => r.n > 0);
}

/** One ranked list for a `by`: [{ rank, id, total, events: { <event>: n } }], most first, ties
 *  by id, "other" last and unranked (rank 0). `top` cuts the ranked part; what it cuts is
 *  folded into "other". */
export function rank(rows, by, { event, top = Infinity } = {}) {
  const ids = new Map();
  for (const r of rows) {
    if (r.by !== by || (event !== undefined && r.event !== event) || !(r.n > 0)) continue;
    let x = ids.get(r.id);
    if (!x) ids.set(r.id, (x = { id: r.id, total: 0, events: {} }));
    x.total += r.n;
    x.events[r.event] = (x.events[r.event] ?? 0) + r.n;
  }
  const other = ids.get('other') ?? { id: 'other', total: 0, events: {} };
  ids.delete('other');
  const sorted = [...ids.values()].sort((a, b) => b.total - a.total || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const x of sorted.splice(Math.max(0, top))) {
    other.total += x.total;
    for (const [e, n] of Object.entries(x.events)) other.events[e] = (other.events[e] ?? 0) + n;
  }
  const out = sorted.map((x, i) => ({ rank: i + 1, ...x }));
  if (other.total > 0) out.push({ rank: 0, ...other });
  return out;
}

export function formatTable(by, ranked) {
  if (ranked.length === 0) return '';
  const events = [...new Set(ranked.flatMap((r) => Object.keys(r.events)))].sort();
  const head = ['#', by, 'total', ...events];
  const body = ranked.map((r) => [r.rank === 0 ? '' : String(r.rank), r.id, String(r.total), ...events.map((e) => String(r.events[e] ?? 0))]);
  const w = head.map((h, i) => Math.max(h.length, ...body.map((row) => row[i].length)));
  const fmt = (row) => row.map((c, i) => (i === 1 ? c.padEnd(w[i]) : c.padStart(w[i]))).join('  ').trimEnd();
  return [fmt(head), w.map((n) => '-'.repeat(n)).join('  '), ...body.map(fmt)].join('\n') + '\n';
}

function main(argv) {
  const opt = { top: 50 };
  const files = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opt.json = true;
    else if (a === '--by' || a === '--event' || a === '--baseline' || a === '--top') {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      opt[a.slice(2)] = a === '--top' ? Number(v) : v;
    } else if (a === '-h' || a === '--help') opt.help = true;
    else files.push(a);
  }
  if (opt.help || files.length !== 1 || !(opt.top > 0) || (opt.by !== undefined && !BYS.includes(opt.by))) {
    process.stderr.write('usage: node tools/census-export.mjs [--by script|cell|record|why] [--event <name>] [--top 50] [--baseline <older scrape>] [--json] <file | ->\n');
    return opt.help ? 0 : 2;
  }
  let rows = parseCensus(readFileSync(files[0] === '-' ? 0 : files[0], 'utf8'));
  if (opt.baseline) rows = subtract(rows, parseCensus(readFileSync(opt.baseline, 'utf8')));
  const bys = opt.by ? [opt.by] : BYS;
  const ranked = Object.fromEntries(bys.map((by) => [by, rank(rows, by, { event: opt.event, top: opt.top })]));
  if (opt.json) { process.stdout.write(JSON.stringify(ranked, null, 2) + '\n'); return 0; }
  const parts = bys.map((by) => formatTable(by, ranked[by])).filter((t) => t !== '');
  process.stdout.write(parts.length ? parts.join('\n') : 'no census rows in the input\n');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { process.stderr.write(`census-export: ${e.message}\n`); process.exitCode = 1; }
}
