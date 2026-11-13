// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-44: hosted /mwdata throughput, the way a browser pulls it. N parallel "new players" each fetch
// /mwdata-manifest.json, then walk the archives in manifest order (BSAs first, then ESMs) with HTTP
// Range requests of one StreamFS chunk (2 MB, play/streamfs.js) at a time, one chunk in flight per
// client, the order of the background warm-up. Each client starts at a different chunk so a cache
// in front of the origin cannot answer all of them from one copy (--same-start to turn that off).
//
//   node tools/mwdata-bench.mjs --base https://host [--clients 20] [--mb 256] [--seconds 120]
//        [--chunk-kb 2048] [--cookie 'name=value'] [--header 'X-Name: v'] [--json out.json]
//        [--data-base https://data.host] [--min-client-mbps 2] [--max-p99-ms 5000] [--player-gb 0.6]
//
//   --mb       per client, cap on the bytes fetched (default 256; 0 = the whole library)
//   --seconds  wall-clock cap for the whole run (default 120)
//   --cookie / --header   the verified-account credentials: an unverified request is a 404 by design
//
// Result (JSON, and a text summary): per-client and aggregate MB/s, chunk latency p50/p95/p99, status
// counts, bytes, and what 10 000 new players a month would egress at --player-gb each. PASS needs: no
// failed or short chunk, the slowest client >= --min-client-mbps, chunk latency p99 <= --max-p99-ms.
// Exit 1 on FAIL, 2 on a usage error. No retail file is stored: bytes are counted and dropped.

import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const q = (xs, p) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
};
const archiveRank = (p) => (/\.bsa$/i.test(p) ? 0 : /\.es[mp]$/i.test(p) ? 1 : 2);

/** The chunk list of a manifest ([{p, s}]): archives first (the warm-up order), each cut at `chunk`. */
export function planChunks(manifest, chunk, prefix = '/mwdata/') {
  const files = manifest.filter((e) => e && typeof e.p === 'string' && e.s > 0).sort((a, b) => archiveRank(a.p) - archiveRank(b.p) || (a.p < b.p ? -1 : 1));
  const out = [];
  for (const f of files) for (let at = 0; at < f.s; at += chunk) out.push({ url: prefix + f.p.split('/').map(encodeURIComponent).join('/'), start: at, end: Math.min(f.s, at + chunk) - 1, version: f.m });
  return out;
}

export async function runBench(o) {
  const headers = { ...(o.headers ?? {}) };
  if (o.cookie) headers.cookie = o.cookie;
  const base = o.base.replace(/\/$/, '');
  // OT3-44: with --data-base the manifest still comes from --base (gated) and the chunks from the data origin.
  const dataBase = (o.dataBase ?? o.base).replace(/\/$/, '');
  const t0 = Date.now();
  const mres = await fetch(`${base}/mwdata-manifest.json`, { headers });
  if (!mres.ok) throw new Error(`manifest: HTTP ${mres.status} (an unverified account gets 404 on purpose: pass --cookie)`);
  const manifest = await mres.json();
  const plan = planChunks(manifest, o.chunkKb * 1024);
  if (plan.length === 0) throw new Error('the manifest lists no files');
  const libraryBytes = manifest.reduce((n, e) => n + (e.s || 0), 0);
  const capBytes = o.mb > 0 ? o.mb * 1048576 : Infinity;
  const deadline = Date.now() + o.seconds * 1000;
  const clients = [];
  const errors = [];
  await Promise.all(Array.from({ length: o.clients }, async (_, i) => {
    const c = { id: i, bytes: 0, chunks: 0, lat: [], status: {}, short: 0, failed: 0, startedAt: Date.now(), endedAt: 0 };
    clients.push(c);
    let k = o.sameStart ? 0 : Math.floor((plan.length / o.clients) * i);
    for (let n = 0; n < plan.length && c.bytes < capBytes && Date.now() < deadline; n++, k = (k + 1) % plan.length) {
      const ch = plan[k];
      const want = ch.end - ch.start + 1;
      const t = Date.now();
      try {
        const r = await fetch(dataBase + ch.url + (ch.version ? `?v=${ch.version}` : ''), { headers: { ...(dataBase === base ? headers : {}), range: `bytes=${ch.start}-${ch.end}` }, signal: AbortSignal.timeout(Math.max(1000, deadline - Date.now() + 5000)) });
        c.status[r.status] = (c.status[r.status] ?? 0) + 1;
        let got = 0;
        if (r.body) for await (const part of r.body) got += part.length;
        if (r.status !== 206 || got !== want) {
          if (r.status === 206) c.short++; else c.failed++;
          if (errors.length < 5) errors.push(`client ${i}: ${ch.url} bytes=${ch.start}-${ch.end}: HTTP ${r.status}, ${got} of ${want} bytes`);
          if (r.status !== 206) break;
        }
        c.bytes += got;
        c.chunks++;
        c.lat.push(Date.now() - t);
      } catch (e) {
        c.failed++;
        if (errors.length < 5) errors.push(`client ${i}: ${e.message}`);
        break;
      }
    }
    c.endedAt = Date.now();
  }));
  const wall = (Date.now() - t0) / 1000;
  const per = clients.sort((a, b) => a.id - b.id).map((c) => ({ id: c.id, bytes: c.bytes, chunks: c.chunks, seconds: (c.endedAt - c.startedAt) / 1000,
    mbps: c.bytes / 1048576 / Math.max(0.001, (c.endedAt - c.startedAt) / 1000), status: c.status, short: c.short, failed: c.failed }));
  const lat = clients.flatMap((c) => c.lat);
  const totalBytes = per.reduce((n, c) => n + c.bytes, 0);
  const failures = [];
  const bad = per.reduce((n, c) => n + c.failed + c.short, 0);
  if (bad > 0) failures.push(`${bad} failed or short chunks${errors.length ? ` (${errors[0]})` : ''}`);
  if (lat.length === 0) failures.push('no chunk was fetched');
  const slowest = Math.min(...per.map((c) => c.mbps));
  if (!(slowest >= o.minClientMbps)) failures.push(`slowest client ${Number.isFinite(slowest) ? slowest.toFixed(2) : 'n/a'} MB/s < ${o.minClientMbps}`);
  const p99 = q(lat, 0.99);
  if (!(p99 <= o.maxP99Ms)) failures.push(`chunk latency p99 ${p99} ms > ${o.maxP99Ms}`);
  return {
    measure: 'mwdata-bandwidth', ticket: 'OT3-44', base, clients: o.clients, chunkKb: o.chunkKb, libraryBytes, wallSeconds: wall,
    totalBytes, aggregateMbps: totalBytes / 1048576 / Math.max(0.001, wall), slowestClientMbps: slowest,
    fastestClientMbps: Math.max(...per.map((c) => c.mbps)), latencyMs: { p50: q(lat, 0.5), p95: q(lat, 0.95), p99 },
    projectedEgressTbPer10kPlayers: (o.playerGb * 10000) / 1000, perClient: per,
    thresholds: { minClientMbps: o.minClientMbps, maxP99Ms: o.maxP99Ms }, errors, failures, pass: failures.length === 0,
  };
}

const DEFAULTS = { clients: 20, mb: 256, seconds: 120, chunkKb: 2048, minClientMbps: 2, maxP99Ms: 5000, playerGb: 0.6 };
export function parseArgs(argv) {
  const o = { ...DEFAULTS, headers: {}, sameStart: false };
  const num = { '--clients': 'clients', '--mb': 'mb', '--seconds': 'seconds', '--chunk-kb': 'chunkKb', '--min-client-mbps': 'minClientMbps', '--max-p99-ms': 'maxP99Ms', '--player-gb': 'playerGb' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--same-start') { o.sameStart = true; continue; }
    const v = argv[++i];
    if (v === undefined) throw new Error(`${a} needs a value`);
    if (num[a]) { const n = Number(v); if (!Number.isFinite(n) || n < 0) throw new Error(`${a} must be a number`); o[num[a]] = n; }
    else if (a === '--base') o.base = v;
    else if (a === '--data-base') o.dataBase = v;
    else if (a === '--cookie') o.cookie = v;
    else if (a === '--json') o.json = v;
    else if (a === '--header') { const m = /^([^:]+):\s*(.*)$/.exec(v); if (!m) throw new Error('--header wants "Name: value"'); o.headers[m[1].toLowerCase()] = m[2]; }
    else throw new Error(`unknown option ${a}`);
  }
  if (!o.base || !/^https?:\/\//.test(o.base)) throw new Error('--base http(s)://host is required');
  if (!(o.clients >= 1) || !Number.isInteger(o.clients) || !(o.chunkKb >= 1)) throw new Error('--clients and --chunk-kb must be whole numbers >= 1');
  return o;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`mwdata-bench: ${e.message}`); process.exit(2); }
  try {
    const r = await runBench(o);
    if (o.json) writeFileSync(o.json, JSON.stringify(r, null, 2) + '\n');
    console.log(`${r.clients} clients, ${(r.totalBytes / 1048576).toFixed(0)} MB in ${r.wallSeconds.toFixed(1)} s: aggregate ${r.aggregateMbps.toFixed(1)} MB/s `
      + `(${(r.aggregateMbps * 8).toFixed(0)} Mbit/s), per client ${r.slowestClientMbps.toFixed(2)}..${r.fastestClientMbps.toFixed(2)} MB/s, `
      + `chunk latency p50/p95/p99 ${r.latencyMs.p50}/${r.latencyMs.p95}/${r.latencyMs.p99} ms; 10k players at ${o.playerGb} GB = ${r.projectedEgressTbPer10kPlayers} TB/month`);
    for (const f of r.failures) console.log(`FAIL ${f}`);
    console.log(`MEASURE MWDATA-BANDWIDTH: ${r.pass ? 'PASS' : 'FAIL'}`);
    process.exitCode = r.pass ? 0 : 1;
  } catch (e) { console.log(`FAIL ${e.message}\nMEASURE MWDATA-BANDWIDTH: FAIL`); process.exitCode = 1; }
}
