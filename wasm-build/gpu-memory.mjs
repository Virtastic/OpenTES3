// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-257 (WG15): GPU memory of one harness client, where the box can say. No browser API
// reports it (performance.memory and measureUserAgentSpecificMemory are the JS/tab heap, and
// Chrome's GPU process is outside both), so this reads it from the Linux side:
//   - the client's GPU process: the descendant of the Chrome the harness spawned
//     (handle.chromePid) whose command line has --type=gpu-process;
//   - its DRM fdinfo (/proc/<pid>/fdinfo/<fd> of every fd open on /dev/dri): the kernel's
//     per-client memory stats (Documentation/gpu/drm-usage-stats.rst), drm-total-<region> and
//     drm-resident-<region> in bytes/KiB/MiB/GiB; i915/xe on the laptop's Arc report system0
//     and local0 (VRAM). Several fds of one DRM client share one drm-client-id: counted once.
//     amdgpu's older drm-memory-<region> counts as resident;
//   - the GPU process's RSS (VmRSS), the whole answer under SwiftShader (no DRM device: the
//     "GPU" is CPU memory) and an upper bound of what the GPU path keeps mapped.
// Works inside the harness container (same uid as Chrome, /proc of its own pid namespace).
// Elsewhere (macOS, no /proc) it returns { error } and the report says "not available".

import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';

const UNIT = { '': 1, B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, kB: 1024 };

/** /proc/<pid>/stat -> { pid, ppid } (the command name may hold spaces and parentheses). */
export function parseStat(text) {
  const close = text.lastIndexOf(')');
  const pid = Number(text.slice(0, text.indexOf(' ')));
  const rest = text.slice(close + 2).split(' ');
  return { pid, ppid: Number(rest[1]) };
}

/** Every pid below `root` (not root itself) in a list of { pid, ppid }. */
export function descendants(root, procs) {
  const kids = new Map();
  for (const p of procs) (kids.get(p.ppid) ?? kids.set(p.ppid, []).get(p.ppid)).push(p.pid);
  const out = new Set(), todo = [root];
  while (todo.length) for (const k of kids.get(todo.pop()) ?? []) if (!out.has(k)) { out.add(k); todo.push(k); }
  return out;
}

/** One fdinfo text -> { driver, clientId, pdev, regions: { <region>: { total, resident } } } or null. */
export function parseDrmFdinfo(text) {
  const kv = new Map();
  for (const line of String(text).split('\n')) {
    const m = /^(drm-[\w.-]+):\s*(.*)$/.exec(line.trim());
    if (m) kv.set(m[1], m[2].trim());
  }
  if (!kv.has('drm-driver')) return null;
  const regions = {};
  const bytes = (v) => { const m = /^(\d+)\s*(B|KiB|MiB|GiB|kB)?$/.exec(v); return m ? Number(m[1]) * UNIT[m[2] ?? ''] : null; };
  for (const [k, v] of kv) {
    const m = /^drm-(total|resident|memory)-(.+)$/.exec(k);
    if (!m) continue;
    const n = bytes(v);
    if (n === null) continue;
    const r = (regions[m[2]] ??= { total: null, resident: null });
    if (m[1] === 'total') r.total = n;
    else r.resident = n; // drm-resident-*, or amdgpu's drm-memory-* (resident by definition)
  }
  for (const r of Object.values(regions)) if (r.total === null) r.total = r.resident;
  return { driver: kv.get('drm-driver'), clientId: kv.get('drm-client-id') ?? null, pdev: kv.get('drm-pdev') ?? null, regions };
}

/**
 * Many fdinfo texts of one process -> { driver, clients, totalBytes, residentBytes, localBytes,
 * regions }, each DRM client (pdev + client id) counted once; null when none is a DRM fd.
 * localBytes: device-local regions (local*, vram*): the VRAM a discrete GPU holds for this client.
 */
export function drmMemory(fdinfos) {
  const seen = new Set(), regions = {};
  let driver = null, clients = 0;
  for (const t of fdinfos) {
    const d = parseDrmFdinfo(t);
    if (!d) continue;
    const key = `${d.pdev}/${d.clientId}`;
    if (d.clientId !== null && seen.has(key)) continue;
    seen.add(key); clients++; driver ??= d.driver;
    for (const [name, r] of Object.entries(d.regions)) {
      const acc = (regions[name] ??= { total: 0, resident: 0 });
      acc.total += r.total ?? 0; acc.resident += r.resident ?? 0;
    }
  }
  if (!clients) return null;
  const sum = (f, pick) => Object.entries(regions).filter(([n]) => f(n)).reduce((a, [, r]) => a + r[pick], 0);
  const all = () => true, local = (n) => /^(local|vram)/.test(n);
  return { driver, clients, totalBytes: sum(all, 'total'), residentBytes: sum(all, 'resident'), localBytes: sum(local, 'total'), regions };
}

/** VmRSS of /proc/<pid>/status in bytes, or null. */
export function rssOf(statusText) {
  const m = /^VmRSS:\s*(\d+)\s*kB/m.exec(String(statusText));
  return m ? Number(m[1]) * 1024 : null;
}

const MB = (n) => (n === null || n === undefined ? null : Math.round(n / 1048576));

/**
 * The GPU memory of the Chrome below `rootPid`: { pid, rssMb, drm: { driver, clients, totalMb,
 * residentMb, localMb, regions } | null, source } or { error }.
 */
export function gpuProcessMemory(rootPid, { procRoot = '/proc' } = {}) {
  try {
    if (!rootPid) return { error: 'no Chrome pid' };
    const procs = [];
    for (const e of readdirSync(procRoot)) {
      if (!/^\d+$/.test(e)) continue;
      try { procs.push(parseStat(readFileSync(join(procRoot, e, 'stat'), 'utf8'))); } catch { /* gone */ }
    }
    const below = descendants(Number(rootPid), procs);
    let pid = null;
    for (const p of below) {
      try {
        if (readFileSync(join(procRoot, String(p), 'cmdline'), 'utf8').split('\0').includes('--type=gpu-process')) { pid = p; break; }
      } catch { /* gone */ }
    }
    if (pid === null) return { error: `no --type=gpu-process below pid ${rootPid}` };
    let rss = null;
    try { rss = rssOf(readFileSync(join(procRoot, String(pid), 'status'), 'utf8')); } catch { /* unreadable */ }
    const infos = [];
    let fds = [];
    try { fds = readdirSync(join(procRoot, String(pid), 'fd')); } catch { /* not ours */ }
    for (const fd of fds) {
      try {
        if (!readlinkSync(join(procRoot, String(pid), 'fd', fd)).startsWith('/dev/dri/')) continue;
        infos.push(readFileSync(join(procRoot, String(pid), 'fdinfo', fd), 'utf8'));
      } catch { /* closed meanwhile */ }
    }
    const d = drmMemory(infos);
    const drm = d && { driver: d.driver, clients: d.clients, totalMb: MB(d.totalBytes), residentMb: MB(d.residentBytes), localMb: MB(d.localBytes),
      regions: Object.fromEntries(Object.entries(d.regions).map(([n, r]) => [n, { totalMb: MB(r.total), residentMb: MB(r.resident) }])) };
    return { pid, rssMb: MB(rss), drm, source: drm ? 'drm-fdinfo' : 'gpu-process-rss' };
  } catch (e) {
    return { error: String(e && e.message || e) };
  }
}
