#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-257 (WG15): the WebGPU vs WebGL2 table and verdict from perf-ab.mjs output lines.
//
//   for r in webgl2 webgpu; do ... PERF_MACHINE=m1 PERF_SCENE=balmora [SMOKE_GL=webgpu-gpu] \
//     node wasm-build/perf-ab.mjs $r "<url>" 60 >> perf.jsonl; done
//   node wasm-build/perf-table.mjs perf.jsonl [tolerance=0.05]
//
// Rows are grouped by (machine, scene) and keyed by the renderer the page REALLY ran on (a
// WebGPU request that fell back counts as webgl2 and is flagged). Several runs of one cell are
// reduced to their median, because single runs are noise (see perf-ab.mjs). WebGPU is "no worse"
// on a cell when median frame time, p99 frame time and time to first frame are each within
// `tolerance` of WebGL2's. The verdict lists every cell where it is worse, and every cell that
// has only one renderer (nothing to compare).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const med = (a) => { const b = [...a].sort((x, y) => x - y); const m = b.length >> 1; return b.length ? (b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2) : 0; };
const METRICS = ['frameMsMedian', 'frameMsP99', 'firstFrameS'];

export function parseLines(text) {
  const rows = [];
  for (const line of String(text).split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try { rows.push(JSON.parse(t)); } catch { /* a log line, not a result */ }
  }
  return rows;
}

export function perfVerdict(rows, tolerance = 0.05) {
  const cells = new Map();
  const fallbacks = [];
  for (const r of rows) {
    const key = `${r.machine || '?'} / ${r.scene || '?'}`;
    if (!cells.has(key)) cells.set(key, { webgl2: [], webgpu: [] });
    const renderer = r.renderer === 'webgpu' ? 'webgpu' : 'webgl2';
    if (r.renderer !== 'webgpu' && r.rendererReason && r.rendererReason !== 'default') fallbacks.push(`${key}: ${r.label} fell back (${r.rendererReason})`);
    cells.get(key)[renderer].push(r);
  }
  const table = [], worse = [], unpaired = [];
  for (const [key, c] of [...cells].sort(([a], [b]) => a.localeCompare(b))) {
    const agg = (rs) => (rs.length ? Object.fromEntries(METRICS.map((m) => [m, med(rs.map((x) => Number(x[m]) || 0))])) : null);
    const gl = agg(c.webgl2), gpu = agg(c.webgpu);
    table.push({ cell: key, webgl2: gl, webgpu: gpu, runs: { webgl2: c.webgl2.length, webgpu: c.webgpu.length } });
    if (!gl || !gpu) { unpaired.push(key); continue; }
    for (const m of METRICS) {
      if (gl[m] > 0 && gpu[m] > gl[m] * (1 + tolerance)) worse.push(`${key}: ${m} ${gpu[m]} vs ${gl[m]} (+${Math.round((gpu[m] / gl[m] - 1) * 100)}%)`);
    }
  }
  const paired = table.length - unpaired.length;
  const verdict = paired === 0 ? 'no paired measurements yet'
    : worse.length ? `WebGPU is worse in ${worse.length} measurement(s)` : `WebGPU is no worse on all ${paired} measured cell(s)`;
  return { table, worse, unpaired, fallbacks, verdict };
}

export function formatTable(v) {
  const f = (a, m) => (a ? String(a[m]) : '-');
  const out = ['| machine / scene | GL2 median ms | GPU median ms | GL2 p99 ms | GPU p99 ms | GL2 first frame s | GPU first frame s | runs GL2/GPU |', '|---|---|---|---|---|---|---|---|'];
  for (const r of v.table) {
    out.push(`| ${r.cell} | ${f(r.webgl2, 'frameMsMedian')} | ${f(r.webgpu, 'frameMsMedian')} | ${f(r.webgl2, 'frameMsP99')} | ${f(r.webgpu, 'frameMsP99')} | ${f(r.webgl2, 'firstFrameS')} | ${f(r.webgpu, 'firstFrameS')} | ${r.runs.webgl2}/${r.runs.webgpu} |`);
  }
  out.push('', `Verdict: ${v.verdict}`);
  for (const w of v.worse) out.push(`  worse: ${w}`);
  for (const u of v.unpaired) out.push(`  unpaired (one renderer only): ${u}`);
  for (const fb of v.fallbacks) out.push(`  fallback: ${fb}`);
  return out.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = process.argv[2];
  if (!file) { console.error('usage: node wasm-build/perf-table.mjs <perf.jsonl> [tolerance]'); process.exit(2); }
  const v = perfVerdict(parseLines(readFileSync(file, 'utf8')), Number(process.argv[3] || 0.05));
  console.log(formatTable(v));
  process.exit(v.worse.length ? 1 : 0);
}
