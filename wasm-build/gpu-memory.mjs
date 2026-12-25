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
//
// OT3-960 (4): WHERE THE FRAME TIME GOES, for s989: is a WebGPU frame GPU-bound or CPU-bound?
// chromeCpuSnapshot() reads, for every process of the client's Chrome, its CPU time
// (utime + stime of /proc/<pid>/stat) and each thread's (/proc/<pid>/task/<tid>/stat, by thread
// name: CrRendererMain is the engine's main thread, CrGpuMain / VizCompositorThread the GPU
// process's), plus the GPU process's DRM engine busy time (drm-engine-<engine> ns, i915/amdgpu;
// drm-cycles-/drm-total-cycles- on xe). cpuUsage(a, b) turns two snapshots into cores used per
// process type and per thread, and the share of wall time each GPU engine was busy. Numbers only:
// what they mean is the reader's call (a busy render engine with idle CPU threads reads GPU-bound,
// a main thread near 1.0 core reads CPU-bound).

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
  const regions = {}, engines = {}, cycles = {};
  for (const [k, v] of kv) {
    let m = /^drm-engine-(?!capacity-)(.+)$/.exec(k);
    if (m) { const n = /^(\d+)\s*ns$/.exec(v); if (n) engines[m[1]] = Number(n[1]); continue; }
    m = /^drm-(total-cycles|cycles)-(.+)$/.exec(k);
    if (m && /^\d+$/.test(v)) { const c = (cycles[m[2]] ??= { busy: 0, total: 0 }); c[m[1] === 'cycles' ? 'busy' : 'total'] = Number(v); }
  }
  const bytes = (v) => { const m = /^(\d+)\s*(B|KiB|MiB|GiB|kB)?$/.exec(v); return m ? Number(m[1]) * UNIT[m[2] ?? ''] : null; };
  for (const [k, v] of kv) {
    const m = /^drm-(total|resident|memory)-(?!cycles-)(.+)$/.exec(k); // xe's drm-total-cycles-* is a clock, not memory
    if (!m) continue;
    const n = bytes(v);
    if (n === null) continue;
    const r = (regions[m[2]] ??= { total: null, resident: null });
    if (m[1] === 'total') r.total = n;
    else r.resident = n; // drm-resident-*, or amdgpu's drm-memory-* (resident by definition)
  }
  for (const r of Object.values(regions)) if (r.total === null) r.total = r.resident;
  return { driver: kv.get('drm-driver'), clientId: kv.get('drm-client-id') ?? null, pdev: kv.get('drm-pdev') ?? null, regions, engines, cycles };
}

/**
 * Many fdinfo texts of one process -> { driver, clients, totalBytes, residentBytes, localBytes,
 * regions }, each DRM client (pdev + client id) counted once; null when none is a DRM fd.
 * localBytes: device-local regions (local*, vram*): the VRAM a discrete GPU holds for this client.
 */
export function drmMemory(fdinfos) {
  const seen = new Set(), regions = {}, engines = {}, cycles = {};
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
    for (const [name, ns] of Object.entries(d.engines ?? {})) engines[name] = (engines[name] ?? 0) + ns;
    for (const [name, c] of Object.entries(d.cycles ?? {})) {
      const acc = (cycles[name] ??= { busy: 0, total: 0 });
      acc.busy += c.busy; acc.total = Math.max(acc.total, c.total); // total-cycles is the GPU's clock, shared
    }
  }
  if (!clients) return null;
  const sum = (f, pick) => Object.entries(regions).filter(([n]) => f(n)).reduce((a, [, r]) => a + r[pick], 0);
  const all = () => true, local = (n) => /^(local|vram)/.test(n);
  return { driver, clients, totalBytes: sum(all, 'total'), residentBytes: sum(all, 'resident'), localBytes: sum(local, 'total'), regions, engines, cycles };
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
        if (chromeProcessType(argvOf(readFileSync(join(procRoot, String(p), 'cmdline'), 'utf8'))) === 'gpu-process') { pid = p; break; }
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

/** /proc/<pid>/stat (or task/<tid>/stat) -> { pid, ppid, comm, ticks: utime + stime } or null. */
export function parseStatCpu(text) {
  const t = String(text);
  const open = t.indexOf('('), close = t.lastIndexOf(')');
  if (open < 0 || close < open) return null;
  const rest = t.slice(close + 2).split(' ');
  // After the comm: state(3) ppid(4) ... utime(14) stime(15): rest[0] is field 3.
  const utime = Number(rest[11]), stime = Number(rest[12]);
  if (!Number.isFinite(utime) || !Number.isFinite(stime)) return null;
  return { pid: Number(t.slice(0, open).trim()), ppid: Number(rest[1]), comm: t.slice(open + 1, close), ticks: utime + stime };
}

/** /proc/<pid>/cmdline as arguments. Chrome's child processes write their own title over it: ONE string with spaces (seen on 36aaf16f6,
 *  2026-12-24: no graphics process was found any more, and s2069 had no reading of the graphics memory). */
export const argvOf = (cmdline) => String(cmdline).split(/[\0 ]+/).filter(Boolean);

/** A Chrome process's kind from its command line: gpu-process, renderer, utility, zygote, ... or browser. */
export function chromeProcessType(argv) {
  for (const a of argv) { const m = /^--type=(.+)$/.exec(a); if (m) return m[1]; }
  return 'browser';
}

/**
 * The CPU time of every process (and thread) of the Chrome at `rootPid`, and the GPU process's
 * DRM engine busy time: { at (ms), hz, procs: [{ pid, type, ticks, threads: [{ tid, comm, ticks }] }],
 * gpuEngines: { <engine>: ns } | null, gpuCycles: { <class>: { busy, total } } | null } or { error }.
 * hz: the kernel's USER_HZ (100 on every Linux the harness runs).
 */
export function chromeCpuSnapshot(rootPid, { procRoot = '/proc', hz = 100, now = Date.now } = {}) {
  try {
    if (!rootPid) return { error: 'no Chrome pid' };
    const at = now();
    const stats = [];
    for (const e of readdirSync(procRoot)) {
      if (!/^\d+$/.test(e)) continue;
      try { stats.push(parseStatCpu(readFileSync(join(procRoot, e, 'stat'), 'utf8'))); } catch { /* gone */ }
    }
    const all = stats.filter(Boolean);
    const below = descendants(Number(rootPid), all);
    const procs = [];
    let gpuEngines = null, gpuCycles = null;
    for (const p of all) {
      if (p.pid !== Number(rootPid) && !below.has(p.pid)) continue;
      let argv = [];
      try { argv = argvOf(readFileSync(join(procRoot, String(p.pid), 'cmdline'), 'utf8')); } catch { /* gone */ }
      const type = p.pid === Number(rootPid) ? 'browser' : chromeProcessType(argv);
      const threads = [];
      let tids = [];
      try { tids = readdirSync(join(procRoot, String(p.pid), 'task')); } catch { /* not ours */ }
      for (const tid of tids) {
        try {
          const t = parseStatCpu(readFileSync(join(procRoot, String(p.pid), 'task', tid, 'stat'), 'utf8'));
          if (t) threads.push({ tid: t.pid, comm: t.comm, ticks: t.ticks });
        } catch { /* exited */ }
      }
      procs.push({ pid: p.pid, type, ticks: p.ticks, threads });
      if (type === 'gpu-process') {
        const infos = [];
        let fds = [];
        try { fds = readdirSync(join(procRoot, String(p.pid), 'fd')); } catch { /* not ours */ }
        for (const fd of fds) {
          try {
            if (!readlinkSync(join(procRoot, String(p.pid), 'fd', fd)).startsWith('/dev/dri/')) continue;
            infos.push(readFileSync(join(procRoot, String(p.pid), 'fdinfo', fd), 'utf8'));
          } catch { /* closed meanwhile */ }
        }
        const d = drmMemory(infos);
        if (d) { gpuEngines = d.engines; gpuCycles = d.cycles; }
      }
    }
    if (!procs.length) return { error: `no process ${rootPid}` };
    return { at, hz, procs, gpuEngines, gpuCycles };
  } catch (e) {
    return { error: String(e && e.message || e) };
  }
}

const r3 = (x) => (Number.isFinite(x) ? Number(x.toFixed(3)) : null);

/**
 * Two chromeCpuSnapshot()s -> { wallS, byType: { <type>: { cores, cpuS, processes } }, threads:
 * the busiest 10 [{ type, comm, cores }] (same-named threads of one type summed), gpuBusy:
 * { <engine>: share of wall time } | null } or { error }. cores = CPU seconds per wall second
 * (1.0 = one core flat out). A process or thread only in b counts from 0 (it started meanwhile).
 */
export function cpuUsage(a, b) {
  if (!a || !b || a.error || b.error) return { error: (a && a.error) || (b && b.error) || 'no snapshot' };
  const wallS = (b.at - a.at) / 1000;
  if (!(wallS > 0)) return { error: 'no time between the snapshots' };
  const hz = b.hz || 100;
  const before = new Map(a.procs.map((p) => [p.pid, p]));
  const byType = {}, threads = new Map();
  for (const p of b.procs) {
    const p0 = before.get(p.pid);
    const cpuS = Math.max(0, p.ticks - (p0 ? p0.ticks : 0)) / hz;
    const t = (byType[p.type] ??= { cpuS: 0, processes: 0 });
    t.cpuS += cpuS; t.processes++;
    const tb = new Map((p0 ? p0.threads : []).map((x) => [x.tid, x]));
    for (const th of p.threads) {
      const s = Math.max(0, th.ticks - (tb.get(th.tid)?.ticks ?? 0)) / hz;
      const k = `${p.type}\u0000${th.comm}`;
      threads.set(k, (threads.get(k) ?? 0) + s);
    }
  }
  for (const t of Object.values(byType)) { t.cores = r3(t.cpuS / wallS); t.cpuS = r3(t.cpuS); }
  const top = [...threads.entries()].map(([k, s]) => { const [type, comm] = k.split('\u0000'); return { type, comm, cores: r3(s / wallS) }; })
    .filter((x) => x.cores > 0).sort((x, y) => y.cores - x.cores).slice(0, 10);
  let gpuBusy = null;
  if (a.gpuEngines && b.gpuEngines) {
    gpuBusy = {};
    for (const [e, ns] of Object.entries(b.gpuEngines)) gpuBusy[e] = r3(Math.max(0, ns - (a.gpuEngines[e] ?? 0)) / (wallS * 1e9));
  }
  if (a.gpuCycles && b.gpuCycles) {
    for (const [c, v] of Object.entries(b.gpuCycles)) {
      const v0 = a.gpuCycles[c];
      if (!v0 || !(v.total > v0.total)) continue;
      (gpuBusy ??= {})[c] = r3((v.busy - v0.busy) / (v.total - v0.total));
    }
  }
  if (gpuBusy && !Object.keys(gpuBusy).length) gpuBusy = null;
  return { wallS: r3(wallS), byType, threads: top, gpuBusy };
}

/** One line of cpuUsage() for a scenario log: "gpu-process 0.8 cores, renderer 1.1 (CrRendererMain 0.97), GPU busy render 0.42". */
export function cpuLine(u) {
  if (!u || u.error) return `cpu: not available (${u ? u.error : 'none'})`;
  const c = (t) => (u.byType[t] ? u.byType[t].cores : 0);
  const main = u.threads.find((t) => t.type === 'renderer' && t.comm === 'CrRendererMain');
  const gpuMain = u.threads.find((t) => t.type === 'gpu-process' && t.comm === 'CrGpuMain');
  const busy = u.gpuBusy ? Object.entries(u.gpuBusy).filter(([, v]) => v > 0).map(([e, v]) => `${e} ${v}`).join(', ') : '';
  return `cpu: gpu-process ${c('gpu-process')} cores${gpuMain ? ` (CrGpuMain ${gpuMain.cores})` : ''}, renderer ${c('renderer')}`
    + `${main ? ` (CrRendererMain ${main.cores})` : ''}, browser ${c('browser')}; GPU busy ${busy || (u.gpuBusy ? 'idle' : 'not reported')}`;
}
