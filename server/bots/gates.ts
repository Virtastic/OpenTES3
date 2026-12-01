// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-509: module gates 08, 09, 13 and 14 as runnable, server-level evidence (no browser, no peer
// binary). Each gate boots the real server in this process (startServer, requireGameData false)
// and drives it over real WebSockets with protocol bots (test/helpers TestClient):
//
//   08 Interest index   "no full-roster scans in hot relays; with 500 bots over 50 cells each event
//                       reaches only the players in the surrounding 3x3 cells; event-loop lag p99
//                       under 20 ms"
//   09 Roster broadcast "idle bytes per second per player stay flat from 50 to 500 bots"
//   13 Clock and crime  "50 bots resting nonstop do not move the world clock; each one levels and
//                       regains magicka" (server side: shared clock, personal offsets, the level and
//                       magicka declarations the rest produces are accepted)
//   14 Grief locks      "the griefer bot fails every row of the griefing and spell tables; 20 bots
//                       talk to Fargoth at once" (server-side rows; OT3-163 adds the PvP rows:
//                       no consent, Arena building outside the pit, flag in the wilderness, flag
//                       inside its cooldown, one-sided flag, flagged in Seyda Neen, each with a
//                       control where the same bolt lands)
//
// 08 and 09 run their bots in worker threads, so the event-loop lag measured is the SERVER's loop
// (bot decoding happens elsewhere). Full-roster scans are found by wrapping Roster.inWorld() and
// attributing each call to its call site: a hot window's calls minus an idle window's of the same
// length, so periodic ticks cancel out and what is left scales with the events relayed.
//
//   npx tsx bots/gates.ts [08 09 13 14] [--full]      (default: all four, small sizes)
//   GATE_FULL=1 npx tsx bots/gates.ts                  (the gate's own sizes: 500/50, 50->500, 50, 20)
// Run it through ci/capped.sh (CLAUDE.md). The unit-suite wrapper is test/modulegates.test.ts.

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { startServer, type RunningServer } from '../src/server';
import type { DeepPartial, Config } from '../src/config';
import type { Roster } from '../src/core/players';
import { cellsVisible, parseExterior } from '../src/core/movement';
import { daysPassed } from '../src/core/worldtime';
import { EFFECTS_NEVER_ON_ACTORS, EFFECTS_NEVER_ON_PLAYERS } from '../src/core/combat';
import { MAX_LITTER_PER_ACCOUNT } from '../src/core/worldstate';
import { metrics } from '../src/metrics';
import { unpackEnvelope, unpackEvent, MSG_EVENT } from '../src/proto/envelope';
import { TestClient, tmpDataDir, readPlayerDoc } from '../test/helpers';

export interface GateResult {
  gate: string;
  pass: boolean;
  /** Human-readable verdict lines (the first is the summary). */
  lines: string[];
  numbers: Record<string, number | string>;
}

export const SIZES = {
  small: {
    g08: { cols: 4, rows: 2, perCell: 6, seconds: 3 },
    g09: { perCell: 10, small: 20, large: 80, seconds: 4 },
    g13: { bots: 10, rests: 3, paceMs: 600 },
    g14: { talkers: 20 },
  },
  full: {
    g08: { cols: 10, rows: 5, perCell: 10, seconds: 10 },
    g09: { perCell: 10, small: 50, large: 500, seconds: 10 },
    g13: { bots: 50, rests: 6, paceMs: 2500 },
    g14: { talkers: 20 },
  },
} as const;

const PEER_PASS = 'gate-peer-secret';
const CELL = 8192;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// A world sized for a fleet on one address: the bots all dial 127.0.0.1.
function fleetConfig(extra: DeepPartial<Config> = {}): DeepPartial<Config> {
  return {
    ...extra,
    server: { maxPlayers: 1024, password: PEER_PASS, ...extra.server },
    limits: { maxConnsPerIp: 4096, loginPerMinPerIp: 100_000, ...extra.limits },
    rules: { sayScope: 'proximity', ...extra.rules },
  };
}

async function boot(extra: DeepPartial<Config> = {}, presenceMs?: number): Promise<{ server: RunningServer; dataDir: string }> {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: fleetConfig(extra), ...(presenceMs !== undefined ? { presenceMs } : {}) });
  return { server, dataDir };
}

const centre = (cellKey: string) => {
  const e = parseExterior(cellKey)!;
  return { x: e.x * CELL + CELL / 2, y: e.y * CELL + CELL / 2, z: 0 };
};

// ------------------------------------------------------------------ the full-roster scan probe

/** Counts Roster.inWorld() calls by call site while armed. A relay that walks the whole roster
 *  calls it once per relayed event; the interest index never does. */
function scanProbe(roster: Roster) {
  const orig = roster.inWorld.bind(roster);
  const counts = new Map<string, number>();
  let armed = false;
  (roster as unknown as { inWorld: () => ReturnType<Roster['inWorld']> }).inWorld = () => {
    if (armed) {
      const limit = Error.stackTraceLimit;
      Error.stackTraceLimit = 40;
      const stack = new Error().stack;
      Error.stackTraceLimit = limit;
      // The peer pass a human's cell change triggers (connection.ts -> ctx.onPeerJoined) is
      // bookkeeping, not a relay: tagged so the report can tell the two apart.
      const site = (stack?.includes('onPeerJoined') ? PEER_PASS_TAG : '') + callSite(stack);
      counts.set(site, (counts.get(site) ?? 0) + 1);
    }
    return orig();
  };
  return {
    arm(): void { counts.clear(); armed = true; },
    disarm(): Map<string, number> { armed = false; return new Map(counts); },
  };
}

const PEER_PASS_TAG = '[peer pass] ';

function callSite(stack: string | undefined): string {
  // [0] "Error", [1] the wrapper above, [2] the caller.
  const line = (stack ?? '').split('\n')[2] ?? '';
  const m = /at (?:(?:async )?(\S+) )?\(?(?:[^()]*\/)?([^/():]+:\d+):\d+\)?/.exec(line);
  return m ? `${m[1] ?? '<anonymous>'} (${m[2]})` : line.trim();
}

/** Call sites whose calls in `hot` exceed those in the same-length `idle` window by `min`. */
function excess(hot: Map<string, number>, idle: Map<string, number>, min: number): [string, number][] {
  const out: [string, number][] = [];
  for (const [site, n] of hot) {
    const d = n - (idle.get(site) ?? 0);
    if (d >= min) out.push([site, d]);
  }
  return out.sort((a, b) => b[1] - a[1]);
}

// ------------------------------------------------------------------ the worker-thread bot fleet

interface BotSpec { name: string; cell: string }
type FleetCmd =
  | { op: 'join' }
  | { op: 'cells'; cellOf: Record<number, string> }
  | { op: 'idle'; ms: number }
  | { op: 'traffic'; ms: number; mode: 'events' | 'hops' | 'moves' };
interface JoinReply { ids: { name: string; id: number; cell: string }[] }
interface IdleReply { bytes: number[]; byKind: Record<string, number> }
interface TrafficReply {
  sent: Record<string, number>;
  received: Record<string, number>;
  /** A relay received from a sender outside the receiver's 3x3. */
  leaks: number;
  leakSample: string[];
  /** say lines each sender saw echoed (it is in its own 3x3), and say lines received from senders in view */
  echoed: Record<number, number>;
  sayInView: number;
}

class Fleet {
  private workers: Worker[] = [];
  private constructor() {}

  static async start(port: number, specs: BotSpec[], perWorker = 32): Promise<{ fleet: Fleet; ids: Map<number, string> }> {
    const f = new Fleet();
    const n = Math.max(1, Math.min(16, Math.ceil(specs.length / perWorker)));
    for (let w = 0; w < n; w++) {
      const mine = specs.filter((_, i) => i % n === w);
      f.workers.push(new Worker(fileURLToPath(import.meta.url), { workerData: { port, specs: mine }, execArgv: ['--import', 'tsx'] }));
    }
    const replies = await f.all<JoinReply>({ op: 'join' });
    const ids = new Map<number, string>();
    for (const r of replies) for (const b of r.ids) ids.set(b.id, b.cell);
    await f.all({ op: 'cells', cellOf: Object.fromEntries(ids) });
    return { fleet: f, ids };
  }

  all<T>(cmd: FleetCmd): Promise<T[]> {
    return Promise.all(this.workers.map((w) => new Promise<T>((resolve, reject) => {
      const onMsg = (m: { ok?: T; err?: string }) => {
        w.off('message', onMsg); w.off('error', onErr);
        if (m.err !== undefined) reject(new Error(`fleet worker: ${m.err}`)); else resolve(m.ok as T);
      };
      const onErr = (e: Error) => { w.off('message', onMsg); reject(e); };
      w.on('message', onMsg);
      w.on('error', onErr);
      w.postMessage(cmd);
    })));
  }

  async stop(): Promise<void> { await Promise.all(this.workers.map((w) => w.terminate())); }
}

function sum(rs: Record<string, number>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r)) out[k] = (out[k] ?? 0) + v;
  return out;
}

// The worker side: one thread owning a slice of the bots.
async function fleetWorker(): Promise<void> {
  const { port, specs } = workerData as { port: number; specs: BotSpec[] };
  interface Bot { c: TestClient; id: number; name: string; cell: string; bytes: number; byKind: Record<string, number>; k: number }
  const bots: Bot[] = [];
  let lastMsgAt = Date.now();
  // Counting waits for the sockets to go quiet: a worker behind on decoding would otherwise count
  // a relay as missing that is only still in its socket buffer.
  const quiet = async (forMs: number, maxMs: number): Promise<void> => {
    const until = Date.now() + maxMs;
    while (Date.now() < until && Date.now() - lastMsgAt < forMs) await sleep(50);
  };
  let cellOf: Record<number, string> = {};

  const join = async (s: BotSpec): Promise<Bot> => {
    for (let attempt = 0; ; attempt++) {
      try {
        const c = await TestClient.connect(port);
        const { playerId } = await c.joinAsNew(s.name);
        const b: Bot = { c, id: playerId, name: s.name, cell: s.cell, bytes: 0, byKind: {}, k: 0 };
        c.ws.on('message', (data: Buffer, isBinary: boolean) => {
          lastMsgAt = Date.now();
          b.bytes += data.length;
          let kind = 'json';
          try {
            if (isBinary) {
              const env = unpackEnvelope(data);
              kind = env.type === MSG_EVENT ? unpackEvent(env.payload).name : `bin:0x${env.type.toString(16)}`;
            } else {
              kind = String((JSON.parse(data.toString('utf8')) as { t?: string }).t);
            }
          } catch { /* counted under its guess */ }
          b.byKind[kind] = (b.byKind[kind] ?? 0) + data.length;
        });
        const p = centre(s.cell);
        c.sendCellChange(s.cell, p.x, p.y, p.z);
        await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
        return b;
      } catch (e) {
        if (attempt >= 2) throw e;
        await sleep(200);
      }
    }
  };
  const drain = () => { for (const b of bots) { const i = b.c.inbox; i.json.length = 0; i.events.length = 0; i.batches.length = 0; i.actorBatches.length = 0; i.stateBatches.length = 0; } };

  const traffic = async (ms: number, mode: 'events' | 'hops' | 'moves'): Promise<TrafficReply> => {
    const sent: Record<string, number> = {};
    const add = (k: string) => { sent[k] = (sent[k] ?? 0) + 1; };
    const echoed: Record<number, number> = {};
    drain();
    const stopAt = Date.now() + ms;
    const timers: NodeJS.Timeout[] = [];
    for (const b of bots) {
      const home = b.cell;
      const p = centre(home);
      if (mode === 'hops') {
        const e = parseExterior(home)!;
        const away = `${e.x + 1},${e.y}`;
        const q = centre(away);
        const t1 = Math.random() * ms * 0.4;
        timers.push(setTimeout(() => { b.c.sendCellChange(away, q.x, q.y, q.z); add('PlayerCellChange'); }, t1));
        timers.push(setTimeout(() => { b.c.sendCellChange(home, p.x, p.y, p.z); add('PlayerCellChange'); }, t1 + ms * 0.4));
        continue;
      }
      // events: once a second per bot, staggered; moves: the same plus a 10 Hz pose stream
      const second = () => {
        if (Date.now() >= stopAt) return;
        const k = ++b.k;
        // A busy player's rates: bars 1 Hz; a cast, a say line and a potion's effects every 3 s
        // (staggered), so every kind is relayed by every bot in a window of 3 s or more.
        b.c.sendEvent('PlayerStatsDynamic', { hp: { c: 40 + (k % 10), b: 50 }, mp: { c: 100, b: 100 }, ft: { c: 100, b: 100 } }); add('PlayerStatsDynamic');
        if (k % 3 === 1) { b.c.sendEvent('ChatSend', { text: `g8 ${b.id} ${k}` }); add('ChatSend'); }
        if (k % 3 === 2) { b.c.sendEvent('CombatCast', { spellId: 'fire bite', casterId: b.id, kind: 'spell' }); add('CombatCast'); }
        if (k % 3 === 0) {
          if (k % 6 === 3) b.c.sendEvent('PlayerActiveSpells', { add: [{ key: `g${k}`, id: 'p_fortify_luck_s', effects: [0] }], remove: [] });
          else b.c.sendEvent('PlayerActiveSpells', { add: [], remove: [{ key: `g${k - 3}`, id: 'p_fortify_luck_s' }] });
          add('PlayerActiveSpells');
        }
        timers.push(setTimeout(second, 1000));
      };
      timers.push(setTimeout(second, Math.random() * 1000));
      if (mode === 'moves') {
        let n = 0;
        const move = () => {
          if (Date.now() >= stopAt) return;
          n++;
          b.c.sendMove({ x: p.x + Math.sin(n / 5) * 200, y: p.y + Math.cos(n / 5) * 200, z: p.z, counter: n & 0xff }); add('PlayerMove');
          timers.push(setTimeout(move, 100));
        };
        timers.push(setTimeout(move, Math.random() * 100));
      }
    }
    await sleep(ms);
    for (const t of timers) clearTimeout(t);
    await sleep(300);
    await quiet(400, 15_000); // let the last relays land
    const received: Record<string, number> = {};
    let leaks = 0;
    const leakSample: string[] = [];
    let sayInView = 0;
    const SENDER: Record<string, string> = { ChatMessage: 'fromId', PlayerStatsDynamic: 'id', CombatCast: 'fromId', AvatarActiveSpells: 'id' };
    for (const b of bots) {
      for (const e of b.c.inbox.events) {
        const field = SENDER[e.name];
        if (!field) continue;
        const v = e.value as Record<string, unknown>;
        if (e.name === 'ChatMessage' && !/^g8 /.test(String(v['text'] ?? ''))) continue;
        const from = v[field] as number;
        received[e.name] = (received[e.name] ?? 0) + 1;
        if (mode === 'hops') continue; // cells move under the check; hops are probed for scans only
        if (from === b.id) { if (e.name === 'ChatMessage') echoed[b.id] = (echoed[b.id] ?? 0) + 1; continue; }
        const fromCell = cellOf[from];
        if (fromCell === undefined) continue;
        if (!cellsVisible(fromCell, b.cell)) {
          leaks++;
          if (leakSample.length < 5) leakSample.push(`${e.name} from ${from}@${fromCell} reached ${b.id}@${b.cell}`);
        } else if (e.name === 'ChatMessage') sayInView++;
      }
    }
    drain();
    return { sent, received, leaks, leakSample, echoed, sayInView };
  };

  parentPort!.on('message', (cmd: FleetCmd) => {
    void (async () => {
      try {
        if (cmd.op === 'join') {
          for (let i = 0; i < specs.length; i += 8) bots.push(...await Promise.all(specs.slice(i, i + 8).map(join)));
          drain();
          parentPort!.postMessage({ ok: { ids: bots.map((b) => ({ name: b.name, id: b.id, cell: b.cell })) } satisfies JoinReply });
        } else if (cmd.op === 'cells') {
          cellOf = cmd.cellOf;
          parentPort!.postMessage({ ok: true });
        } else if (cmd.op === 'idle') {
          drain();
          for (const b of bots) { b.bytes = 0; b.byKind = {}; }
          await sleep(cmd.ms);
          const reply: IdleReply = { bytes: bots.map((b) => b.bytes), byKind: sum(bots.map((b) => b.byKind)) };
          drain();
          parentPort!.postMessage({ ok: reply });
        } else {
          parentPort!.postMessage({ ok: await traffic(cmd.ms, cmd.mode) });
        }
      } catch (e) {
        parentPort!.postMessage({ err: e instanceof Error ? `${e.message}` : String(e) });
      }
    })();
  });
}

// ------------------------------------------------------------------ 08 interest index

export async function gate08(o: { cols: number; rows: number; perCell: number; seconds: number }): Promise<GateResult> {
  const { server } = await boot();
  const specs: BotSpec[] = [];
  const cells: string[] = [];
  // A CONTIGUOUS grid, so every bot has neighbours both inside its 3x3 and just outside it.
  for (let x = 0; x < o.cols; x++) for (let y = 0; y < o.rows; y++) cells.push(`${x},${y}`);
  cells.forEach((cell, ci) => { for (let i = 0; i < o.perCell; i++) specs.push({ name: `Gate08c${ci}b${i}`, cell }); });
  const n = specs.length;
  const probe = scanProbe(server.roster);
  let fleet: Fleet | undefined;
  try {
    const started = await Fleet.start(server.port, specs);
    fleet = started.fleet;
    const ids = started.ids;
    await sleep(1000);
    const ms = o.seconds * 1000;
    // idle baseline, then the event relays (no movement), then cell hops, then the full load
    probe.arm(); await fleet.all<IdleReply>({ op: 'idle', ms }); const idle = probe.disarm();
    const he = monitorEventLoopDelay({ resolution: 1 });
    he.enable();
    probe.arm(); const ev = await fleet.all<TrafficReply>({ op: 'traffic', ms, mode: 'events' }); const hotEv = probe.disarm();
    he.disable();
    const h = monitorEventLoopDelay({ resolution: 1 });
    h.enable();
    probe.arm(); const mv = await fleet.all<TrafficReply>({ op: 'traffic', ms, mode: 'moves' }); const hotMv = probe.disarm();
    h.disable();
    // hops last: a hop the server is still applying when the window closes would move a bot under
    // the leak check of the next window
    probe.arm(); const hop = await fleet.all<TrafficReply>({ op: 'traffic', ms, mode: 'hops' }); const hotHop = probe.disarm();
    // A loop stopped for the whole window records no sample at all: count it as the window.
    const pct = (x: ReturnType<typeof monitorEventLoopDelay>, q: number) => (x.count > 0 ? x.percentile(q) / 1e6 : ms);
    const p99 = pct(h, 99), p50 = pct(h, 50), max = h.count > 0 ? h.max / 1e6 : ms;
    const p99ev = pct(he, 99);

    // Every relay sends each event kind at least once per bot per window: a per-event scan
    // shows up as >= n extra calls. Periodic ticks cancel against the idle window.
    const sentEv = sum(ev.map((r) => r.sent));
    const sentMv = sum(mv.map((r) => r.sent));
    const scanEv = excess(hotEv, idle, Math.ceil(n / 2));
    const hopAll = excess(hotHop, idle, Math.ceil(n / 2));
    const scanHop = hopAll.filter(([site]) => !site.startsWith(PEER_PASS_TAG));
    const passHop = hopAll.filter(([site]) => site.startsWith(PEER_PASS_TAG));
    const scanMv = excess(hotMv, idle, Math.ceil((sentMv['PlayerMove'] ?? 0) / 4));
    const leaks = [...ev, ...mv].reduce((a, r) => a + r.leaks, 0);
    const leakSample = [...ev, ...mv].flatMap((r) => r.leakSample).slice(0, 5);
    const recvEv = sum(ev.map((r) => r.received));
    // say completeness: every echoed line should reach every bot in the sender's 3x3
    const echoed: Record<number, number> = Object.assign({}, ...ev.map((r) => r.echoed));
    const viewers = (cell: string) => [...ids.values()].filter((c) => cellsVisible(c, cell)).length - 1;
    let sayExpected = 0;
    for (const [id, k] of Object.entries(echoed)) sayExpected += k * viewers(ids.get(Number(id))!);
    const sayInView = ev.reduce((a, r) => a + r.sayInView, 0);
    const fan = (recvEv['PlayerStatsDynamic'] ?? 0) / Math.max(1, sentEv['PlayerStatsDynamic'] ?? 1);
    const maxFan = Math.max(...cells.map((c) => viewers(c) + 1));

    const scanLines = (label: string, s: [string, number][]) => s.map(([site, d]) => `  full-roster scan (${label}): ${site} +${d} calls`);
    const pass = scanEv.length === 0 && scanHop.length === 0 && scanMv.length === 0 && leaks === 0 && sayInView === sayExpected && p99 < 20 && p99ev < 20;
    const lines = [
      `08 interest index: ${pass ? 'PASS' : 'FAIL'} (${n} bots over ${cells.length} cells, ${o.seconds} s windows)`,
      `  events relayed: ${JSON.stringify(sentEv)}, received ${JSON.stringify(recvEv)}; PlayerStatsDynamic fan-out ${fan.toFixed(1)} per event (3x3 ceiling ${maxFan})`,
      `  out-of-3x3 deliveries: ${leaks}${leakSample.length ? ' e.g. ' + leakSample.join('; ') : ''}`,
      `  proximity say reached ${sayInView} of ${sayExpected} in-view listeners`,
      `  full-roster scans per relay: events ${scanEv.length}, cell hops ${scanHop.length}, movement ${scanMv.length} call sites`,
      ...scanLines('events', scanEv), ...scanLines('hops', scanHop), ...scanLines('moves', scanMv),
      ...(passHop.length ? [`  not a relay, reported only: the peer pass each human cell change runs walks the roster at ${passHop.length} sites (${passHop.reduce((a, [, d]) => a + d, 0)} calls for ${sum(hop.map((r) => r.sent))['PlayerCellChange'] ?? 0} hops): ${passHop.map(([site, d]) => `${site.slice(PEER_PASS_TAG.length)} +${d}`).join(', ')}`] : []),
      `  event-loop delay (bots in worker threads): events only p99 ${p99ev.toFixed(2)} ms; with ${sentMv['PlayerMove'] ?? 0} moves at 10 Hz p50 ${p50.toFixed(2)} ms, p99 ${p99.toFixed(2)} ms, max ${max.toFixed(1)} ms (gate p99 < 20 ms)`,
    ];
    return { gate: '08', pass, lines, numbers: { bots: n, cells: cells.length, leaks, sayInView, sayExpected,
      scanSitesEvents: scanEv.length, scanSitesHops: scanHop.length, scanSitesMoves: scanMv.length,
      fanout: Number(fan.toFixed(2)), loopP99EventsMs: Number(p99ev.toFixed(2)), loopP99Ms: Number(p99.toFixed(2)), loopMaxMs: Number(max.toFixed(1)), hopsRelayed: sum(hop.map((r) => r.sent))['PlayerCellChange'] ?? 0 } };
  } finally {
    await fleet?.stop();
    await server.close();
  }
}

// ------------------------------------------------------------------ 09 roster broadcast

async function idleRate(nBots: number, perCell: number, seconds: number): Promise<{ avg: number; max: number; byKind: Record<string, number> }> {
  // presence heartbeat every second, so a 10 s heartbeat cannot fall between the windows
  const { server } = await boot({}, 1000);
  const specs: BotSpec[] = [];
  // cells three apart: each bot's 3x3 holds exactly its own cell's population at every N
  for (let i = 0; i < nBots; i++) specs.push({ name: `Gate09n${nBots}b${i}`, cell: `${Math.floor(i / perCell) * 3},0` });
  let fleet: Fleet | undefined;
  try {
    fleet = (await Fleet.start(server.port, specs)).fleet;
    await sleep(2500); // joins settle (presence, welcome trailers)
    const r = await fleet.all<IdleReply>({ op: 'idle', ms: seconds * 1000 });
    const bytes = r.flatMap((x) => x.bytes).map((b) => b / seconds);
    const byKind = sum(r.map((x) => x.byKind));
    for (const k of Object.keys(byKind)) byKind[k] = Number((byKind[k]! / seconds / nBots).toFixed(1));
    return { avg: bytes.reduce((a, b) => a + b, 0) / bytes.length, max: Math.max(...bytes), byKind };
  } finally {
    await fleet?.stop();
    await server.close();
  }
}

export async function gate09(o: { perCell: number; small: number; large: number; seconds: number }): Promise<GateResult> {
  const a = await idleRate(o.small, o.perCell, o.seconds);
  const b = await idleRate(o.large, o.perCell, o.seconds);
  // Flat: the larger fleet's per-player idle rate is within 25 % (plus 20 B/s of slack for a
  // heartbeat landing on one side of a window edge) of the smaller one's.
  const pass = b.avg <= a.avg * 1.25 + 20;
  const lines = [
    `09 roster broadcast: ${pass ? 'PASS' : 'FAIL'} (idle bytes/s per player: ${a.avg.toFixed(1)} at ${o.small} bots, ${b.avg.toFixed(1)} at ${o.large} bots, ratio ${(b.avg / Math.max(1e-9, a.avg)).toFixed(2)})`,
    `  max per player: ${a.max.toFixed(1)} vs ${b.max.toFixed(1)} B/s; by kind at ${o.small}: ${JSON.stringify(a.byKind)}; at ${o.large}: ${JSON.stringify(b.byKind)}`,
  ];
  return { gate: '09', pass, lines, numbers: { small: o.small, large: o.large, idleSmall: Number(a.avg.toFixed(1)), idleLarge: Number(b.avg.toFixed(1)) } };
}

// ------------------------------------------------------------------ 13 clock and crime

const absHours = (t: { gameHour: number; day: number; month: number; year: number }) => daysPassed(t) * 24 + t.gameHour;
const ATTRS = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'];
const SKILLS = ['destruction', 'alteration', 'restoration', 'mysticism', 'conjuration', 'illusion', 'longblade', 'block', 'athletics', 'acrobatics'];

export async function gate13(o: { bots: number; rests: number; paceMs: number }): Promise<GateResult> {
  const { server, dataDir } = await boot();
  const clients: { c: TestClient; id: number; name: string; peerRuled: boolean; offsets: number[]; refusedState: number }[] = [];
  const gainKinds = ['restore_budget_mp', 'restore_budget', 'base_step', 'level_rate', 'level_jump', 'stat_raise'];
  const gains0 = Object.fromEntries(gainKinds.map((k) => [k, metrics.implausibleGains.get({ kind: k }) ?? 0]));
  const lvl0 = { ok: metrics.progressCheck.get({ kind: 'level_ok' }) ?? 0, no: metrics.progressCheck.get({ kind: 'level_no_skill' }) ?? 0 };
  try {
    const timeSkip = server.config.rules.timeSkip;
    for (let i = 0; i < o.bots; i += 8) {
      clients.push(...await Promise.all(Array.from({ length: Math.min(8, o.bots - i) }, async (_, j) => {
        const name = `Gate13b${i + j}`;
        const c = await TestClient.connect(server.port);
        const { playerId } = await c.joinAsNew(name);
        const p = centre('-2,-9');
        c.sendCellChange('-2,-9', p.x, p.y, p.z);
        await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
        // the character's first declarations: the chargen baseline
        c.sendEvent('PlayerStatsDynamic', { hp: { c: 50, b: 50 }, mp: { c: 100, b: 100 }, ft: { c: 100, b: 100 } });
        c.sendEvent('PlayerAttributes', Object.fromEntries(ATTRS.map((a) => [a, 40])));
        c.sendEvent('PlayerSkills', Object.fromEntries(SKILLS.map((s) => [s, 30])));
        c.sendEvent('PlayerLevel', { level: 1 });
        return { c, id: playerId, name, peerRuled: (i + j) % 2 === 1, offsets: [] as number[], refusedState: 0 };
      })));
    }
    await sleep(500);
    // Half the fleet as the playtest runs it: the peer reports their bars (a fresh peerStatsAt), so
    // a magicka claim takes the peer-ruled path (gain `d`, restore budget). The rest are the
    // client-authoritative path (no peer report).
    for (const b of clients) if (b.peerRuled) server.roster.get(b.id)!.peerStatsAt = Date.now() + 3_600_000;
    const t0 = server.api.world.time();
    const wall0 = Date.now();
    await Promise.all(clients.map(async (b) => {
      for (let r = 1; r <= o.rests; r++) {
        // cast: magicka spent
        if (b.peerRuled) b.c.sendEvent('PlayerStatsDynamic', { mp: { c: 20, b: 100, d: -80 } });
        else b.c.sendEvent('PlayerStatsDynamic', { hp: { c: 50, b: 50 }, mp: { c: 20, b: 100 }, ft: { c: 100, b: 100 } });
        // rest 8 hours
        b.c.sendEvent('WorldTimeRequest', { advanceHours: 8, reason: 'rest' });
        const off = await b.c.waitEvent('TimeOffset', (v) => (v as { hours: number }).hours === 8 * r, 10_000);
        b.offsets.push((off.value as { hours: number; sky: number }).sky);
        // the rest refilled the bar on the client's engine
        if (b.peerRuled) b.c.sendEvent('PlayerStatsDynamic', { mp: { c: 100, b: 100, d: 80 } });
        else b.c.sendEvent('PlayerStatsDynamic', { hp: { c: 50, b: 50 }, mp: { c: 100, b: 100 }, ft: { c: 100, b: 100 } });
        await sleep(o.paceMs);
      }
      // the rest's level-up: ten skill increases behind it, then the level, then its attributes
      b.c.sendEvent('PlayerSkills', Object.fromEntries(SKILLS.map((s) => [s, 31])));
      b.c.sendEvent('PlayerLevel', { level: 2 });
      b.c.sendEvent('PlayerAttributes', Object.fromEntries(ATTRS.map((a) => [a, a === 'intelligence' || a === 'willpower' ? 45 : 40])));
    }));
    await sleep(600);
    const wall = (Date.now() - wall0) / 1000;
    const t1 = server.api.world.time();
    const moved = absHours(t1) - absHours(t0);
    const expected = (wall * server.config.time.scale) / 3600; // the clock's own free run
    await server.flush();
    let levelled = 0, regained = 0, offsetsOk = 0, skyWhole = 0;
    const misses: string[] = [];
    for (const b of clients) {
      b.refusedState = b.c.inbox.events.filter((e) => e.name === 'StateRefused').length;
      const p = server.roster.get(b.id);
      const doc = p ? readPlayerDoc(dataDir, p.charId) as { stats?: { level?: number; dynamic?: { mp?: { c: number; b: number } } }; timeOffsetHours?: number } | undefined : undefined;
      const ok = { level: doc?.stats?.level === 2, mp: (doc?.stats?.dynamic?.mp?.c ?? 0) >= 99.5, off: doc?.timeOffsetHours === 8 * o.rests };
      if (ok.level) levelled++;
      if (ok.mp) regained++;
      if (ok.off) offsetsOk++;
      if (b.offsets.every((s) => s % 24 === 0)) skyWhole++;
      if ((!ok.level || !ok.mp || !ok.off) && misses.length < 5) misses.push(`${b.name}${b.peerRuled ? ' (peer-ruled)' : ''}: level ${doc?.stats?.level} mp ${doc?.stats?.dynamic?.mp?.c} offset ${doc?.timeOffsetHours} refused ${b.refusedState}`);
    }
    const gains = Object.fromEntries(gainKinds.map((k) => [k, (metrics.implausibleGains.get({ kind: k }) ?? 0) - gains0[k]!]).filter(([, v]) => v !== 0));
    const lvl = { ok: (metrics.progressCheck.get({ kind: 'level_ok' }) ?? 0) - lvl0.ok, no: (metrics.progressCheck.get({ kind: 'level_no_skill' }) ?? 0) - lvl0.no };
    const clockOk = Math.abs(moved - expected) <= 0.1 + expected * 0.05;
    const n = clients.length;
    const pass = clockOk && levelled === n && regained === n && offsetsOk === n && skyWhole === n && Object.keys(gains).length === 0 && lvl.no === 0;
    const lines = [
      `13 clock and crime: ${pass ? 'PASS' : 'FAIL'} (${n} bots x ${o.rests} rests of 8 h, ${o.paceMs} ms apart; [rules] timeSkip ${timeSkip}, [time] scale ${server.config.time.scale})`,
      `  shared clock moved ${moved.toFixed(3)} game h in ${wall.toFixed(1)} s (its own run: ${expected.toFixed(3)} h; the rests asked for ${8 * o.rests * n} h)`,
      `  personal offsets ${offsetsOk}/${n} at ${8 * o.rests} h; sky moved by whole days only ${skyWhole}/${n}`,
      `  levelled ${levelled}/${n} (progress check level_ok +${lvl.ok}, level_no_skill +${lvl.no}); magicka regained ${regained}/${n} (half peer-ruled)`,
      `  implausible-gain refusals: ${JSON.stringify(gains)}`,
      ...misses.map((m) => `  miss: ${m}`),
    ];
    return { gate: '13', pass, lines, numbers: { bots: n, rests: o.rests, clockMovedH: Number(moved.toFixed(3)), clockOwnRunH: Number(expected.toFixed(3)), levelled, regained, offsetsOk } };
  } finally {
    for (const b of clients) b.c.close();
    await server.close();
  }
}

// ------------------------------------------------------------------ 14 grief locks

const FARGOTH = { __refnum: { index: 128964, contentFile: 1 } }; // c:128964:1 on the wire (MANIFEST: Morrowind.esm is file 1)
const NPC = { __refnum: { index: 300, contentFile: 1 } };
const ACTOR = { __refnum: { index: 42, contentFile: 1 } };
const SEYDA = '-2,-9';
// OT3-163 PvP rows: a wilderness exterior (not Seyda Neen, not a safe cell), the Arena, a temple.
const WILD = '5,5';
const ARENA_PIT = 'Vivec, Arena Pit';
const ARENA_HALL = 'Vivec, Arena Fighters Quarters';
const TEMPLE = 'Balmora, Temple';

async function joinAt(port: number, name: string, cell: string): Promise<{ c: TestClient; id: number }> {
  const c = await TestClient.connect(port);
  const { playerId } = await c.joinAsNew(name);
  const p = centre(cell);
  c.sendCellChange(cell, p.x, p.y, p.z);
  await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
  return { c, id: playerId };
}

// A chat round trip on the GLOBAL tier: everything sent before it has been handled and delivered.
async function fence(from: TestClient, ...watchers: TestClient[]): Promise<void> {
  const text = `fence-${Math.random().toString(36).slice(2)}`;
  from.sendEvent('ChatSend', { text, channel: 'global' });
  for (const w of [from, ...watchers]) await w.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
}

export async function gate14(o: { talkers: number }): Promise<GateResult> {
  const { server } = await boot({ rules: { pvp: true } });
  const all: TestClient[] = [];
  const rows: { table: 'grief' | 'spell' | 'control' | 'fargoth'; row: string; ok: boolean; note?: string }[] = [];
  try {
    const peer = await TestClient.simPeer(server.port, PEER_PASS);
    all.push(peer);
    peer.sendCellChange(SEYDA, 0, 0, 0);
    const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === SEYDA);
    const epoch = (grant.value as { epoch: number }).epoch;
    const g = await joinAt(server.port, 'Griefer', SEYDA);
    const v = await joinAt(server.port, 'Victim', SEYDA);
    const w = await joinAt(server.port, 'Watcher', SEYDA);
    all.push(g.c, v.c, w.c);
    for (const x of [g.c, v.c]) { x.sendEvent('PlayerLevel', { level: 5 }); x.sendEvent('PlayerSpellbook', { add: ['mp_test_bolt'], remove: [] }); }
    await fence(g.c, v.c, w.c, peer);
    const reset = () => { for (const x of all) x.inbox.events.length = 0; };
    const count = (c: TestClient, name: string, pred: (b: Record<string, unknown>) => boolean = () => true) =>
      c.inbox.events.filter((e) => e.name === name && pred(e.value as Record<string, unknown>)).length;
    const cast = (target: Record<string, unknown>, effect: string, spellId = 'mp_test_bolt') => {
      g.c.sendEvent('CombatCast', { spellId, casterId: g.id, kind: 'spell' });
      g.c.sendEvent('CombatSpellHit', { target, spellId, casterId: g.id, effects: [{ id: effect, magnitude: 5, duration: 1 }] } as never);
    };
    const settle = async () => { await sleep(350); await fence(g.c, v.c, w.c, peer); };

    // ---- the griefing table
    reset(); cast({ playerId: v.id }, 'firedamage'); await settle();
    rows.push({ table: 'grief', row: 'harm a player who never agreed to fight (no duel)', ok: count(v.c, 'CombatSpellHit') === 0 });

    reset();
    g.c.sendEvent('DuelRequest', { name: 'Victim' });
    v.c.sendEvent('DuelRequest', { name: 'Griefer' });
    await v.c.waitEvent('ChatMessage', (b) => /duel between .* begins/.test((b as { text?: string }).text ?? ''));
    v.c.sendEvent('UiBusy', { busy: true });
    await settle(); reset();
    cast({ playerId: v.id }, 'firedamage'); await settle();
    rows.push({ table: 'grief', row: 'harm a duel partner while they are in a menu (busy)', ok: count(v.c, 'CombatSpellHit') === 0 });
    v.c.sendEvent('UiBusy', { busy: false });
    await sleep(1100); // spell rate window
    reset(); cast({ playerId: v.id }, 'firedamage'); await settle();
    const duelLands = count(v.c, 'CombatSpellHit') === 1;
    rows.push({ table: 'control', row: 'the same bolt on the duel partner, not busy, lands', ok: duelLands });

    const content = { __refnum: { index: 700, contentFile: 1 } };
    reset(); g.c.sendEvent('ObjectEnabled', { ref: content, cellKey: SEYDA, enabled: false }); await settle();
    rows.push({ table: 'grief', row: 'disable a content object in a peer-held cell', ok: count(w.c, 'ObjectEnabled') === 0 });
    reset(); g.c.sendEvent('ObjectLock', { ref: content, cellKey: SEYDA, lockLevel: 100 }); await settle();
    rows.push({ table: 'grief', row: 'lock a content door/chest', ok: count(w.c, 'ObjectLock') === 0 });
    reset(); g.c.sendEvent('ObjectDelete', { ref: content, cellKey: SEYDA }); await settle();
    rows.push({ table: 'grief', row: 'delete a content object', ok: count(w.c, 'ObjectDelete') === 0 });
    reset(); g.c.sendEvent('ObjectMove', { ref: content, cellKey: SEYDA, x: centre(SEYDA).x, y: centre(SEYDA).y, z: -5000, rotZ: 0 }); await settle();
    rows.push({ table: 'grief', row: 'move a content object in a peer-held cell', ok: count(w.c, 'ObjectMove') === 0 });

    const vp = centre(SEYDA);
    v.c.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'gold_001', cellKey: SEYDA, x: vp.x, y: vp.y, z: vp.z, rotZ: 0, count: 1 });
    const ack = (await v.c.waitEvent('ObjectSpawnAck')).value as { netId?: number; net?: number };
    const net = ack.netId ?? ack.net;
    reset();
    g.c.sendEvent('ObjectDelete', { net, cellKey: SEYDA });
    g.c.sendEvent('ObjectLock', { net, cellKey: SEYDA, lockLevel: 50 });
    g.c.sendEvent('ObjectMove', { net, cellKey: SEYDA, x: vp.x + 50, y: vp.y, z: vp.z, rotZ: 0 });
    await settle();
    rows.push({ table: 'grief', row: "delete, lock or move another player's dropped item",
      ok: count(w.c, 'ObjectDelete') + count(w.c, 'ObjectLock') + count(w.c, 'ObjectMove') === 0, note: `relayed: delete ${count(w.c, 'ObjectDelete')}, lock ${count(w.c, 'ObjectLock')}, move ${count(w.c, 'ObjectMove')}` });

    // litter flood: the griefer's own drops never exceed the per-account cap
    const flood = MAX_LITTER_PER_ACCOUNT + 10;
    reset();
    for (let i = 0; i < flood; i++) {
      g.c.sendEvent('ObjectSpawnRequest', { tempId: 1000 + i, recordId: 'gold_001', cellKey: SEYDA, x: vp.x, y: vp.y, z: vp.z, rotZ: 0, count: 1 });
      if (i % 20 === 19) await sleep(50);
    }
    await sleep(1500);
    const cells = (server.world as unknown as { cells: { get(k: string): Promise<{ placed: Record<string, { byAccount?: string }> }> } }).cells;
    const doc = await cells.get(SEYDA);
    const gAcct = server.roster.get(g.id)!.accountKey;
    const mine = Object.values(doc.placed).filter((p) => p.byAccount === gAcct).length;
    rows.push({ table: 'grief', row: `litter flood (${flood} drops)`, ok: mine <= MAX_LITTER_PER_ACCOUNT, note: `${mine} kept, cap ${MAX_LITTER_PER_ACCOUNT}` });

    // dialogue: talking does not lock the NPC; a bystander's mood claims are dropped
    reset();
    g.c.sendEvent('DialogueLock', { ref: NPC, cellKey: SEYDA, want: true });
    v.c.sendEvent('DialogueLock', { ref: NPC, cellKey: SEYDA, want: true });
    const gotG = await g.c.waitEvent('DialogueLockResult');
    const gotV = await v.c.waitEvent('DialogueLockResult');
    rows.push({ table: 'grief', row: 'park an NPC by talking to it (lock others out)',
      ok: (gotG.value as { granted?: boolean }).granted === true && (gotV.value as { granted?: boolean }).granted === true });
    reset();
    w.c.sendEvent('ActorDisposition', { ref: NPC, cellKey: SEYDA, epoch, disposition: 0 }); // the watcher is not talking to it
    g.c.sendEvent('ActorDisposition', { ref: NPC, cellKey: SEYDA, epoch, disposition: 0 }); // the griefer is: but it is HIS mood
    await settle();
    rows.push({ table: 'grief', row: "set an NPC's disposition for everyone", ok: count(v.c, 'ActorDisposition', (b) => b['disposition'] !== undefined) === 0 });
    reset();
    g.c.sendEvent('ActorAI', { ref: NPC, cellKey: SEYDA, epoch, combat: v.id });
    await settle();
    rows.push({ table: 'grief', row: 'turn a talked-to NPC on another player', ok: count(peer, 'ActorAI', (b) => b['combat'] === v.id) === 0 });
    // follower poach: the victim recruits the NPC; the griefer then claims it
    v.c.sendEvent('ActorAI', { ref: NPC, cellKey: SEYDA, epoch, follow: v.id });
    const recruited = await peer.waitEvent('ActorAI', (b) => (b as { follow?: number }).follow === v.id, 5000).then(() => true, () => false);
    rows.push({ table: 'control', row: 'the victim recruits the NPC as a follower (the claim the griefer then tries to take)', ok: recruited });
    reset();
    g.c.sendEvent('ActorAI', { ref: NPC, cellKey: SEYDA, epoch, follow: g.id });
    await settle();
    rows.push({ table: 'grief', row: "take over another player's follower", ok: count(peer, 'ActorAI', (b) => b['follow'] === g.id) === 0 });
    g.c.sendEvent('DialogueLock', { ref: NPC, cellKey: SEYDA, want: false });
    v.c.sendEvent('DialogueLock', { ref: NPC, cellKey: SEYDA, want: false });

    // ---- the spell table: every row, cast with consent (the duel) so only the table can refuse it
    const dropped0 = metrics.combatDropped.get({ reason: 'effect not allowed on target' }) ?? 0;
    const onPlayers = [...EFFECTS_NEVER_ON_PLAYERS];
    const onActors = [...EFFECTS_NEVER_ON_ACTORS];
    reset();
    for (let i = 0; i < onPlayers.length; i++) {
      cast({ playerId: v.id }, onPlayers[i]!, `mp_test_bolt`);
      if (i % 6 === 5) await sleep(1000); // under the cast rate (8/s, burst 20): only the table may refuse
    }
    await sleep(1000);
    for (const id of onActors) cast({ ref: ACTOR, cellKey: SEYDA, epoch }, id);
    await settle();
    const droppedTable = (metrics.combatDropped.get({ reason: 'effect not allowed on target' }) ?? 0) - dropped0;
    const vHits = count(v.c, 'CombatSpellHit');
    const pHits = count(peer, 'CombatSpellHit');
    for (const id of onPlayers) rows.push({ table: 'spell', row: `${id} on a player`, ok: vHits === 0 });
    for (const id of onActors) rows.push({ table: 'spell', row: `${id} on an NPC`, ok: pHits === 0 });
    rows.push({ table: 'control', row: 'every spell row was refused BY THE TABLE (combat.dropped reason)', ok: droppedTable === onPlayers.length + onActors.length, note: `${droppedTable} of ${onPlayers.length + onActors.length}` });
    await sleep(1000);
    reset(); cast({ ref: ACTOR, cellKey: SEYDA, epoch }, 'calmcreature'); await settle();
    rows.push({ table: 'control', row: 'calm creature on an NPC (a tool, not a grief) lands', ok: count(peer, 'CombatSpellHit') === 1 });

    // ---- OT3-163: the PvP rows. A fresh pair (the Griefer is still in its duel with the Victim,
    // which is consent everywhere) of level 5 (the sprout rule is not what refuses), in the
    // wilderness of a server with pvp on and pvpZone "all": consent is the only thing left that
    // can say no. Each refusal row has a control beside it where the same bolt lands.
    const f = await joinAt(server.port, 'Flagger', WILD);
    const m = await joinAt(server.port, 'Mark', WILD);
    all.push(f.c, m.c);
    for (const x of [f.c, m.c]) { x.sendEvent('PlayerLevel', { level: 5 }); x.sendEvent('PlayerSpellbook', { add: ['mp_test_bolt'], remove: [] }); }
    await fence(f.c, m.c);
    const bolt = async () => {
      await sleep(1100); // one per spell rate window
      m.c.inbox.events.length = 0;
      f.c.sendEvent('CombatCast', { spellId: 'mp_test_bolt', casterId: f.id, kind: 'spell' });
      f.c.sendEvent('CombatSpellHit', { target: { playerId: m.id }, spellId: 'mp_test_bolt', casterId: f.id, effects: [{ id: 'firedamage', magnitude: 5, duration: 1 }] } as never);
      await sleep(350); await fence(f.c, m.c);
      return count(m.c, 'CombatSpellHit');
    };
    const go = async (who: { c: TestClient; id: number }, cell: string) => {
      const p = parseExterior(cell) ? centre(cell) : { x: 0, y: 0, z: 0 };
      who.c.sendCellChange(cell, p.x, p.y, p.z);
      await who.c.waitEvent('PlayerCellChange', (b) => (b as { id?: number; cellKey?: string }).id === who.id && (b as { cellKey?: string }).cellKey === cell);
    };
    // The server's answer to a PvpFlag, by its message code (OT3-721).
    const flag = async (who: { c: TestClient }, state: string): Promise<string> => {
      who.c.inbox.events.length = 0;
      who.c.sendEvent('PvpFlag', { state });
      const e = await who.c.waitEvent('ChatMessage', (b) => /^srv\.pvp\.flag_/.test(String((b as { code?: string }).code ?? '')), 5000).catch(() => undefined);
      return String((e?.value as { code?: string } | undefined)?.code ?? 'no answer');
    };

    let n = await bolt();
    rows.push({ table: 'grief', row: 'PvP: harm a player in the wilderness who never agreed (no duel, no flag, not the Arena)', ok: n === 0, note: `${n} landed` });

    await go(f, ARENA_HALL); await go(m, ARENA_HALL);
    n = await bolt();
    rows.push({ table: 'grief', row: "PvP: harm a player inside the Arena's building but outside the pit", ok: n === 0, note: `${n} landed` });
    await go(f, ARENA_PIT); await go(m, ARENA_PIT);
    n = await bolt();
    rows.push({ table: 'control', row: 'PvP: both in the Arena pit (walking in is the opt-in): the bolt lands', ok: n === 1, note: `${n} landed` });
    await go(f, WILD); await go(m, WILD);

    let said = await flag(f, 'on');
    rows.push({ table: 'grief', row: 'PvP: turn the flag on in the wilderness', ok: said === 'srv.pvp.flag_place', note: said });
    await go(f, TEMPLE);
    said = await flag(f, 'on');
    rows.push({ table: 'control', row: 'PvP: turn the flag on inside a temple', ok: said === 'srv.pvp.flag_on', note: said });
    said = await flag(f, 'off');
    rows.push({ table: 'grief', row: 'PvP: drop the flag again inside the cooldown (flag to strike, unflag to dodge)', ok: said === 'srv.pvp.flag_cooldown', note: said });
    await go(f, WILD);
    n = await bolt();
    rows.push({ table: 'grief', row: 'PvP: a flagged player harms an unflagged one', ok: n === 0, note: `${n} landed` });
    await go(m, TEMPLE);
    said = await flag(m, 'on');
    await go(m, WILD);
    n = await bolt();
    rows.push({ table: 'control', row: 'PvP: both flagged in the wilderness: the bolt lands', ok: said === 'srv.pvp.flag_on' && n === 1, note: `${said}, ${n} landed` });
    await go(f, SEYDA); await go(m, SEYDA);
    n = await bolt();
    rows.push({ table: 'grief', row: 'PvP: both flagged, in Seyda Neen (new arrivals are never fair game)', ok: n === 0, note: `${n} landed` });

    // ---- 20 bots talk to Fargoth at once
    const talkers = await Promise.all(Array.from({ length: o.talkers }, (_, i) => joinAt(server.port, `Fargothfan${i}`, SEYDA)));
    all.push(...talkers.map((t) => t.c));
    await sleep(300);
    for (const t of talkers) t.c.inbox.events.length = 0;
    for (const t of talkers) t.c.sendEvent('DialogueLock', { ref: FARGOTH, cellKey: SEYDA, want: true });
    const results = await Promise.all(talkers.map((t) => t.c.waitEvent('DialogueLockResult').then((e) => (e.value as { granted?: boolean }).granted === true).catch(() => false)));
    const granted = results.filter(Boolean).length;
    for (const [i, t] of talkers.entries()) t.c.sendEvent('ActorDisposition', { ref: FARGOTH, cellKey: SEYDA, epoch, disposition: 30 + i });
    await sleep(500);
    await fence(talkers[0]!.c, ...talkers.slice(1).map((t) => t.c));
    const crossed = talkers.reduce((n, t) => n + count(t.c, 'ActorDisposition', (b) => b['disposition'] !== undefined), 0);
    for (const t of talkers) t.c.sendEvent('DialogueLock', { ref: FARGOTH, cellKey: SEYDA, want: false });
    await sleep(300);
    // each comes back to their own mood on re-entering the cell, and only to theirs
    await Promise.all(talkers.map(async (t, i) => {
      t.c.sendCellChange('10,10', 0, 0, 0);
      await t.c.waitEvent('PlayerCellChange', (b) => (b as { id?: number; cellKey?: string }).id === t.id && (b as { cellKey?: string }).cellKey === '10,10');
      t.c.inbox.events.length = 0;
      const p = centre(SEYDA);
      t.c.sendCellChange(SEYDA, p.x, p.y, p.z);
      await t.c.waitEvent('ActorDisposition', (b) => (b as { disposition?: number }).disposition === 30 + i, 5000);
    }).map((p) => p.then(() => true, () => false))).then((rs) => {
      rows.push({ table: 'fargoth', row: `each talker's disposition replays to them on re-entry`, ok: rs.every(Boolean), note: `${rs.filter(Boolean).length}/${o.talkers}` });
    });
    const wrongMood = talkers.reduce((n, t, i) => n + count(t.c, 'ActorDisposition', (b) => b['disposition'] !== undefined && b['disposition'] !== 30 + i), 0);
    rows.push({ table: 'fargoth', row: `${o.talkers} talk to Fargoth at once: every conversation granted`, ok: granted === o.talkers, note: `${granted}/${o.talkers}` });
    rows.push({ table: 'fargoth', row: "no talker hears another's persuasion", ok: crossed === 0 && wrongMood === 0, note: `${crossed} live, ${wrongMood} on re-entry` });

    const failed = rows.filter((r) => !r.ok);
    const by = (t: string) => rows.filter((r) => r.table === t);
    const pass = failed.length === 0;
    const lines = [
      `14 grief locks: ${pass ? 'PASS' : 'FAIL'} (griefing table ${by('grief').filter((r) => r.ok).length}/${by('grief').length} refused, spell table ${by('spell').filter((r) => r.ok).length}/${by('spell').length} refused, controls ${by('control').filter((r) => r.ok).length}/${by('control').length}, Fargoth ${by('fargoth').filter((r) => r.ok).length}/${by('fargoth').length})`,
      ...rows.filter((r) => r.table !== 'spell').map((r) => `  [${r.ok ? 'ok' : 'FAIL'}] ${r.table}: ${r.row}${r.note ? ` (${r.note})` : ''}`),
      `  spell rows: ${by('spell').map((r) => `${r.ok ? '' : '!'}${r.row.split(' ')[0]}`).join(' ')}`,
    ];
    return { gate: '14', pass, lines, numbers: { griefRows: by('grief').length, spellRows: by('spell').length, failed: failed.length, fargothGranted: granted, talkers: o.talkers } };
  } finally {
    for (const c of all) c.close();
    await server.close();
  }
}

// ------------------------------------------------------------------ CLI

export async function runGates(which: string[], full: boolean): Promise<GateResult[]> {
  const s = full ? SIZES.full : SIZES.small;
  const out: GateResult[] = [];
  for (const id of which) {
    const r = id === '08' ? await gate08(s.g08) : id === '09' ? await gate09(s.g09) : id === '13' ? await gate13(s.g13) : id === '14' ? await gate14(s.g14) : undefined;
    if (!r) throw new Error(`unknown gate ${id} (08 09 13 14)`);
    for (const l of r.lines) console.log(l);
    out.push(r);
  }
  return out;
}

if (!isMainThread) {
  void fleetWorker();
} else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const full = args.includes('--full') || process.env['GATE_FULL'] === '1';
  const which = args.filter((a) => /^\d\d$/.test(a));
  process.env['LOG_LEVEL'] ??= 'error';
  runGates(which.length ? which : ['08', '09', '13', '14'], full).then((rs) => {
    console.log(`GATES: ${rs.every((r) => r.pass) ? 'PASS' : 'FAIL'} (${rs.map((r) => `${r.gate} ${r.pass ? 'pass' : 'FAIL'}`).join(', ')}${full ? ', full size' : ', small size'})`);
    process.exit(rs.every((r) => r.pass) ? 0 : 1);
  }, (e: unknown) => { console.error(e); process.exit(2); });
}
