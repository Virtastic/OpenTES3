// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The server half of bots/swarm.ts (OT3-2245): the REAL server in a process of its own, with the
// engine left out. startServer() is called as the tests call it (requireGameData: false) and the
// supervisor's peer process is a stub, but the peer rules are on: the anchor pass runs, cells are
// granted, phases are synced, and the bench's stand-in peer (a socket, in a third process) answers.
// swarm.ts bundles this file against the source tree it is told to measure (--root), so the same
// bench measures an older tree; keep it to calls every tree of this branch has.
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector';
import { Socket } from 'node:net';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { startServer } from '../src/server';

interface HostOpts { dataDir: string; port: number; password: string; override: Record<string, unknown> }
const o = JSON.parse(process.env['SWARM_HOST']!) as HostOpts;

function stubPeerProcess(): ChildProcess {
  return Object.assign(new EventEmitter(), { pid: process.pid, stdout: null, stderr: null, killed: false, kill: () => true }) as unknown as ChildProcess;
}

const server = await startServer({ requireGameData: false, dataDir: o.dataDir, port: o.port, host: '127.0.0.1',
  configOverride: o.override as never, simPeerSpawner: () => stubPeerProcess() });
// A boot without game data leaves the peer off; with it on, every rule of a held world applies.
server.config.simPeer.enabled = true;

// Write system calls, and the buffers they carry: what a frame costs is mostly how many share one.
const writes = { calls: 0, bufs: 0 };
{
  const sp = Socket.prototype as unknown as { _writev: (d: unknown[], cb: unknown) => void; _write: (d: unknown, e: unknown, cb: unknown) => void };
  const v = sp._writev, w = sp._write;
  sp._writev = function (d, cb) { writes.calls++; writes.bufs += d.length; v.call(this, d, cb); };
  sp._write = function (d, e, cb) { writes.calls++; writes.bufs++; w.call(this, d, e, cb); };
}

const loop = monitorEventLoopDelay({ resolution: 2 });
const threadCpu = (process as unknown as { threadCpuUsage?: (since?: NodeJS.CpuUsage) => NodeJS.CpuUsage }).threadCpuUsage?.bind(process);
// A CORE SHARED WITH OTHERS DOES LESS IN A SECOND OF CPU TIME (its twin thread, its caches, its clock), so the same work
// costs up to twice as much on a busy machine. A fixed piece of work of the server's kind (small objects, a map, bytes),
// timed the same way ten times a second in this very thread, says how busy it was; it is not counted.
const probes: number[] = [];
const probeBuf = Buffer.alloc(1 << 20), probeMap = new Map<number, { a: number; b: string }>();
function probeWork(): number {
  let x = 0;
  for (let i = 0; i < 4000; i++) {
    const k = (i * 7919) & 4095, off = (i * 40503) & 0xffff0;
    probeMap.set(k, { a: i, b: `k${k}` });
    x += probeMap.get((k * 31) & 4095)?.a ?? 0;
    probeBuf.writeUInt32LE((x ^ i) >>> 0, off); x = (x + probeBuf.readUInt32LE((off * 5) & 0xffff0)) | 0;
  }
  return x;
}
if (threadCpu) setInterval(() => { const a = threadCpu(); probeWork(); const b = threadCpu(a); probes.push(b.user + b.system); }, 100).unref();
let elu = performance.eventLoopUtilization();
let prof: Session | undefined;

/** Every character's journal as it stands: where the bots' ledgers begin. */
const journals = (): Record<string, unknown> => Object.fromEntries(server.roster.inWorld().filter((p) => p.system !== true).map((p) => {
  const d = server.playerStore.getCached(p.charId);
  return [p.name, { journal: d?.journal ?? {}, log: (d?.journalLog ?? []).map((e) => ({ q: e.q, i: e.i })) }];
}));
/** What waits: world operations, frames folded for slow readers, and the bytes of the fullest socket (now and since the last question). */
interface Conn { bufferedBytes?: number; held?: Map<string, Buffer> }
let peakBuffered = 0, peakOps = 0;
const conns = (): { name: string; c: Conn }[] => server.roster.inWorld().map((p) => ({ name: p.name, c: p.peer as unknown as Conn }));
setInterval(() => { for (const { c } of conns()) peakBuffered = Math.max(peakBuffered, c.bufferedBytes ?? 0); peakOps = Math.max(peakOps, server.world.queueDepth); }, 200).unref();
const queues = (): Record<string, number> => {
  const all = conns();
  const out = { ops: server.world.queueDepth, peakOps, held: all.reduce((a, { c }) => a + (c.held?.size ?? 0), 0), buffered: all.reduce((a, { c }) => a + (c.bufferedBytes ?? 0), 0), peakBuffered };
  peakBuffered = peakOps = 0;
  return out;
};

const post = <T>(s: Session, m: string, p?: object): Promise<T> => new Promise((res, rej) =>
  (s.post as unknown as (m: string, p: object | undefined, cb: (e: Error | null, r: T) => void) => void)(m, p, (e, r) => (e ? rej(e) : res(r))));

process.on('message', (m: { t: string; file?: string; hz?: number }) => {
  void (async () => {
    if (m.t === 'mark') { // the window opens
      loop.reset(); loop.enable(); probes.length = 0; writes.calls = writes.bufs = 0;
      elu = performance.eventLoopUtilization();
      if (m.file) {
        prof = new Session(); prof.connect();
        await post(prof, 'Profiler.enable');
        await post(prof, 'Profiler.setSamplingInterval', { interval: 500 });
        await post(prof, 'Profiler.start');
      }
    }
    if (m.t === 'unmark' && prof) { // the window closes: only its samples are in the profile
      const r = await post<{ profile: unknown }>(prof, 'Profiler.stop');
      prof.disconnect(); prof = undefined;
      if (m.file) writeFileSync(m.file, JSON.stringify(r.profile));
    }
    if (m.t === 'age') { // characters of some thirty hours, not new ones: what is scanned or saved per character is as long as it gets
      const quests = Object.entries(JSON.parse(readFileSync(m.file!, 'utf8')) as Record<string, { stages?: number[] }>).filter(([, q]) => (q.stages ?? []).some((s) => s > 0));
      for (const p of server.roster.inWorld()) {
        if (p.system === true) continue;
        const mine = Array.from({ length: Math.min(120, quests.length) }, (_, k) => quests[(p.id * 17 + k * 5) % quests.length]!);
        server.playerStore.update(p.charId, (doc) => {
          // The first stages only: no finished quests, so no effect of theirs is owed.
          for (const [q, v] of mine) { const i = v.stages!.find((s) => s > 0)!; (doc.journal ??= {})[q] ??= i; for (let r = 0; r < 3; r++) (doc.journalLog ??= []).push({ q, i, d: r, m: 7, dm: 16 }); }
          doc.topics = [...new Set([...(doc.topics ?? []), ...Array.from({ length: 500 }, (_, k) => `a topic of the island ${k}`)])];
          doc.explored = Array.from({ length: 150 }, (_, k) => `${(k % 15) - 7},${Math.floor(k / 15) - 5}`);
          doc.topicLog = Array.from({ length: 300 }, (_, k) => ({ t: `a topic of the island ${k}`, i: `${1000000 + k}`, a: 'Caius Cosades' }));
        });
      }
    }
    if (m.t === 'gc') (globalThis as { gc?: () => void }).gc?.();
    if (m.t === 'close') { await server.close(); process.exit(0); }
    const c = process.cpuUsage(), t = threadCpu?.();
    const probed = probes.reduce((a, b) => a + b, 0) / 1000;
    process.send!({ t: m.t, probeUs: probes.length ? (probed * 1000) / probes.length : NaN, probedMs: probed, cpuMs: (c.user + c.system) / 1000, threadMs: t ? (t.user + t.system) / 1000 : NaN,
      wall: performance.now(), elu: performance.eventLoopUtilization(elu).utilization,
      p50: loop.percentile(50) / 1e6, p95: loop.percentile(95) / 1e6, p99: loop.percentile(99) / 1e6, max: loop.max / 1e6, mem: process.memoryUsage(),
      writes: { ...writes }, humans: server.roster.humanCount, ...(m.t === 'age' ? { docs: journals() } : {}), ...(m.t === 'gc' ? { queues: queues() } : {}) });
  })();
});
process.send!({ t: 'up', port: server.port, pid: process.pid });
