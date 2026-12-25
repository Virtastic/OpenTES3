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
import { monitorEventLoopDelay, performance, PerformanceObserver } from 'node:perf_hooks';
import { DatabaseSync, StatementSync } from 'node:sqlite';
import { startServer } from '../src/server';
import { setFact } from '../src/phase/facts';
import { factsOf, mixTables, storyOf, type MixPlan, type Shares } from './storymix';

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

// WHAT A STOP OF THE LOOP WAS MADE OF (Linux). Ten times a second: was the main thread computing, waiting for a core, or waiting for
// the disk or for memory (neither of the two), what the collector took of it, which SQLite call was long, how full the test budget is.
{
  const read = (f: string): string => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
  const task = `/proc/self/task/${process.pid}`, slice = '/sys/fs/cgroup' + (/^0::(.*?omw-tests\.slice|.*)/m.exec(read('/proc/self/cgroup'))?.[1] ?? '/none');
  const some = (f: string): number => Number(/some .*total=(\d+)/.exec(read(f))?.[1] ?? 0) / 1000;
  const look = () => { const [ran, waited] = read(task + '/schedstat').split(' ').map((n) => Number(n) / 1e6); const st = read(task + '/stat').split(') ')[1]?.split(' ') ?? [];
    return { ran: ran ?? 0, waited: waited ?? 0, majorFaults: Number(st[9] ?? 0), diskMs: Number(st[39] ?? 0) * 10, memPress: some(slice + '/memory.pressure'), ioPress: some('/proc/pressure/io'), cpuPress: some('/proc/pressure/cpu') }; };
  let gc = 0, sql = { ms: 0, what: '' };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) gc += e.duration; }).observe({ entryTypes: ['gc'] });
  const long = (what: string, f: () => unknown): unknown => { const t = performance.now(); try { return f(); } finally { const ms = performance.now() - t; if (ms > sql.ms) sql = { ms, what }; } };
  const db = DatabaseSync.prototype as unknown as Record<string, (...a: unknown[]) => unknown>, stm = StatementSync.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  const exec = db['exec']!; db['exec'] = function (q) { return long(String(q).slice(0, 60), () => exec.call(this, q)); };
  for (const m of ['run', 'all', 'get']) { const f = stm[m]!; stm[m] = function (...a) { return long(m + ' ' + String((this as unknown as { sourceSQL: string }).sourceSQL).slice(0, 60), () => f.apply(this, a)); }; }
  let was = look(), at = performance.now();
  setInterval(() => {
    const now = performance.now(), late = now - at - 100, is = look();
    if (late > 400) setImmediate(() => { // the collector's report comes a turn later
      const d = Object.fromEntries(Object.entries(is).map(([k, v]) => [k, Math.round(v - was0[k as keyof typeof is])]));
      console.log(JSON.stringify({ ts: new Date().toISOString(), event: 'bench.stop', lateMs: Math.round(late), ...d, gcMs: Math.round(gc), sqlMs: Math.round(sql.ms), sql: sql.what,
        sliceMb: Math.round(Number(read(slice + '/memory.current')) / 1e6), load: read('/proc/loadavg').split(' ').slice(0, 4).join(' ') }));
      gc = 0; sql = { ms: 0, what: '' };
    }); else { gc = 0; sql = { ms: 0, what: '' }; }
    const was0 = was; was = is; at = now;
  }, 100).unref();
}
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
/** What the players carry, on the average: this is what a character sent to the simulator is made of. */
const carried = (): Record<string, number> => {
  const d = server.roster.inWorld().filter((p) => p.system !== true).map((p) => server.playerStore.getCached(p.charId)), n = Math.max(1, d.length);
  return { packKinds: Math.round(d.reduce((a, x) => a + (x?.inventory?.length ?? 0), 0) / n), spells: Math.round(d.reduce((a, x) => a + (x?.spells?.length ?? 0), 0) / n) };
};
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

// HOW FULL THE PHASE BUDGET GETS (phase/budget.ts), looked at twice a second; the most since the window opened. `wanted`: different worlds
// asked for in one cell; `held`: those the simulator runs; `without`: players for whom there was no place at that moment, by cell they see.
const phaseMost = { wantedPerCell: 0, heldPerCell: 0, heldInAll: 0, without: 0 };
let phaseRefusedAt = 0;
const refusedPhases = (): number => server.phases.budget?.cappedTotal ?? 0;
setInterval(() => { for (const s of server.phases.budget?.stats([]) ?? []) {
  phaseMost.wantedPerCell = Math.max(phaseMost.wantedPerCell, s.maxDemandPerCell); phaseMost.heldPerCell = Math.max(phaseMost.heldPerCell, s.maxPerCell);
  phaseMost.heldInAll = Math.max(phaseMost.heldInAll, s.active); phaseMost.without = Math.max(phaseMost.without, s.cappedPlayers);
} }, 500).unref();

interface StoryAsk { plans: string; tables: string; shares: Shares; cells: string[] }
/** Every player gets a past of their own (bots/storymix.ts): the journal of the quests they played and what those changed in their world. */
function giveStories(a: StoryAsk): Record<string, unknown> {
  const plans = (JSON.parse(readFileSync(a.plans, 'utf8')) as { plans: MixPlan[] }).plans, t = mixTables(a.tables), here = new Set(a.cells), kinds: Record<string, number> = {};
  const people = t.people.filter((p) => here.has(p.cellKey)), humans = server.roster.inWorld().filter((p) => p.system !== true).sort((x, y) => x.name.localeCompare(y.name, 'en', { numeric: true }));
  let quests = 0, facts = 0, kills = 0;
  humans.forEach((p, i) => {
    const s = storyOf(i, plans, a.shares, { people });
    server.playerStore.update(p.charId, (doc) => { let d = 0; for (const q of s.quests) { (doc.journal ??= {})[q.quest] = q.stage; for (const n of q.stages) (doc.journalLog ??= []).push({ q: q.quest, i: n, d: d++ >> 3, m: 7, dm: 16 }); } });
    for (const [cell, refs] of Object.entries(factsOf(s, t.tables, t.refsById))) for (const [ref, f] of Object.entries(refs)) if (setFact(server.playerStore, p.charId, cell, ref, f)) facts++;
    server.phases.forget(p.charId); // what was worked out from the empty record; the 2 s pass counts again and tells the simulator
    kinds[s.stage] = (kinds[s.stage] ?? 0) + 1; quests += s.quests.length; kills += s.kills.length;
  });
  return { kinds, questsEach: Math.round(quests / Math.max(1, humans.length)), factsEach: Math.round(facts / Math.max(1, humans.length)), killedOutsideQuests: kills };
}

process.on('message', (m: { t: string; file?: string; hz?: number; spells?: number; story?: StoryAsk }) => {
  void (async () => {
    if (m.t === 'mark') { // the window opens
      if (m.file) {
        prof = new Session(); prof.connect();
        await post(prof, 'Profiler.enable');
        await post(prof, 'Profiler.setSamplingInterval', { interval: 500 });
        await post(prof, 'Profiler.start');
        await new Promise((res) => setTimeout(res, 50));
      }
      phaseMost.wantedPerCell = phaseMost.heldPerCell = phaseMost.heldInAll = phaseMost.without = 0; phaseRefusedAt = refusedPhases();
      loop.reset(); loop.enable(); probes.length = 0; writes.calls = writes.bufs = 0;
      elu = performance.eventLoopUtilization();
    }
    if (m.t === 'age') { // characters of some thirty hours, not new ones: what is scanned or saved per character is as long as it gets
      const quests = Object.entries(JSON.parse(readFileSync(m.file!, 'utf8')) as Record<string, { stages?: number[] }>).filter(([, q]) => (q.stages ?? []).some((s) => s > 0));
      const book = m.spells ? Object.keys((JSON.parse(readFileSync(m.file!.replace('phase-quests', 'content-table'), 'utf8')) as { spells?: object }).spells ?? {}).filter((x) => !x.startsWith('test')).slice(0, m.spells) : [];
      for (const p of server.roster.inWorld()) {
        if (p.system === true) continue;
        const mine = Array.from({ length: Math.min(120, quests.length) }, (_, k) => quests[(p.id * 17 + k * 5) % quests.length]!);
        server.playerStore.update(p.charId, (doc) => {
          // The first stages only: no finished quests, so no effect of theirs is owed.
          if (!m.story) for (const [q, v] of mine) { const i = v.stages!.find((s) => s > 0)!; (doc.journal ??= {})[q] ??= i; for (let r = 0; r < 3; r++) (doc.journalLog ??= []).push({ q, i, d: r, m: 7, dm: 16 }); }
          doc.topics = [...new Set([...(doc.topics ?? []), ...Array.from({ length: 500 }, (_, k) => `a topic of the island ${k}`)])];
          if (book.length) doc.spells = [...new Set([...(doc.spells ?? []), ...book])];
          doc.explored = Array.from({ length: 150 }, (_, k) => `${(k % 15) - 7},${Math.floor(k / 15) - 5}`);
          doc.topicLog = Array.from({ length: 300 }, (_, k) => ({ t: `a topic of the island ${k}`, i: `${1000000 + k}`, a: 'Caius Cosades' }));
        });
      }
    }
    const stories = m.t === 'age' && m.story ? giveStories(m.story) : undefined;
    if (m.t === 'gc') (globalThis as { gc?: () => void }).gc?.();
    if (m.t === 'close') { await server.close(); process.exit(0); }
    if (m.t === 'mark' || m.t === 'unmark') console.log(JSON.stringify({ ts: new Date().toISOString(), event: `bench.${m.t}`, rssMb: Math.round(process.memoryUsage().rss / 1e6), heapMb: Math.round(process.memoryUsage().heapUsed / 1e6), externalMb: Math.round(process.memoryUsage().external / 1e6), ...carried(), ...(prof ? { profiled: true } : {}) }));
    const c = process.cpuUsage(), t = threadCpu?.();
    const probed = probes.reduce((a, b) => a + b, 0) / 1000;
    const answer = { t: m.t, probeUs: probes.length ? (probed * 1000) / probes.length : NaN, probedMs: probed, cpuMs: (c.user + c.system) / 1000, threadMs: t ? (t.user + t.system) / 1000 : NaN,
      wall: performance.now(), elu: performance.eventLoopUtilization(elu).utilization,
      p50: loop.percentile(50) / 1e6, p95: loop.percentile(95) / 1e6, p99: loop.percentile(99) / 1e6, max: loop.max / 1e6, mem: process.memoryUsage(),
      writes: { ...writes }, humans: server.roster.humanCount, ...(m.t === 'age' ? { docs: journals(), stories, ...(m.story ? { people: mixTables(m.story.tables).people.filter((p) => m.story!.cells.includes(p.cellKey)) } : {}) } : {}), ...(m.t === 'unmark' ? { phases: { ...phaseMost, refused: refusedPhases() - phaseRefusedAt, refusedSinceStart: refusedPhases() } } : {}), ...(m.t === 'gc' ? { queues: queues() } : {}) };
    // The window is over and its numbers are taken: stopping the profiler and writing it out stops this loop for seconds, which is no stop of the server's.
    if (m.t === 'unmark' && prof) {
      const r = await post<{ profile: unknown }>(prof, 'Profiler.stop');
      prof.disconnect(); prof = undefined;
      if (m.file) writeFileSync(m.file, JSON.stringify(r.profile));
    }
    process.send!(answer);
  })();
});
process.send!({ t: 'up', port: server.port, pid: process.pid });
