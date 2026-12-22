// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-452: the one-cell FAN-OUT benchmark. N protocol bots and a stand-in sim peer crowd one
// cell and drive the hot relays (15 Hz poses, the peer's ActorMoveBatch, chat, AvatarActiveSpells);
// the server runs IN THIS PROCESS and the bots in a forked child, so the event-loop and CPU
// numbers below are the server's alone. Measures, over a fixed window after warm-up:
//   server CPU (user+sys ms per wall second), event-loop utilization, loop delay p50/p99,
//   and what the bots received (frames, bytes, events by name).
// Run from server/, under the memory cap (no build needed):
//   ../ci/capped.sh 4 -- npx tsx bots/fanout-bench.ts --bots 150 --seconds 10
// Flags: --bots N (150) --seconds S (10) --warmup S (3) --chat-every S (10, per bot)
//        --spells-every S (2, per bot) --move-hz H (15) --actor-hz H (30) --actors K (20)
//        --coalesce 0|1 (1: [limits].coalesceWrites, OT3-525)
//        --phases N (0): N of the bots each killed a different one of the K actors, so the cell has
//          N peer phases and the peer splits every batch by tag set, as the real one does (OT3-267)
//        --per-cell N: [phases] maxActivePerCell (and no reserve) for --phases
import { fork, type ChildProcess } from 'node:child_process';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { packEvent, packEnvelope, unpackEnvelope, unpackEvent, MSG_EVENT, MSG_PLAYER_MOVE, MSG_ACTOR_MOVE_BATCH } from '../src/proto/envelope';
import { lserEncode, lserDecode, jsToL, lToJs, type JsLike } from '../src/proto/lser';
import { packMove, packActorMoveBatch } from '../src/proto/movement';

const PEER_PASS = 'fanout-bench-peer';
const CELL = '0,0';
const MANIFEST = [
  { name: 'builtin.omwscripts', size: 4321, idx: 0 },
  { name: 'Morrowind.esm', size: 79837557, idx: 1 },
  { name: 'mp.omwscripts', size: 1234, idx: 2 },
];

function arg(name: string, dflt: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : dflt;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ the bots (child process)

interface Totals { frames: number; bytes: number; events: Record<string, number>; binary: Record<string, number> }

class Bot {
  seq = 0;
  id = 0;
  events: { name: string; value: unknown }[] = []; // only until in world; then counted, not kept
  welcome?: Record<string, unknown>;
  counting = false;
  /** The peer alone: the cell's tags and tag-set ids, to split its batches by. */
  onPhases?: (name: string, body: Record<string, unknown>) => void;
  constructor(readonly ws: WebSocket, readonly totals: Totals) {
    ws.on('message', (data: Buffer, isBinary: boolean) => {
      if (this.onPhases && isBinary && unpackEnvelope(data).type === MSG_EVENT) {
        const { name, body } = unpackEvent(unpackEnvelope(data).payload);
        if (name === 'ActorPhaseSets' || name === 'WorldCellState') this.onPhases(name, lToJs(lserDecode(body)) as Record<string, unknown>);
      }
      if (this.counting) {
        totals.frames++;
        totals.bytes += data.length;
        if (isBinary) {
          const env = unpackEnvelope(data);
          if (env.type === MSG_EVENT) {
            const n = data[6]!;
            const name = data.toString('ascii', 7, 7 + n);
            totals.events[name] = (totals.events[name] ?? 0) + 1;
          } else totals.binary[env.type.toString(16)] = (totals.binary[env.type.toString(16)] ?? 0) + 1;
        }
        return;
      }
      if (!isBinary) {
        const m = JSON.parse(data.toString('utf8')) as Record<string, unknown>;
        if (m['t'] === 'SessionWelcome') this.welcome = m;
        if (m['t'] === 'SessionDisconnect') console.error('[bots] disconnect', m);
        return;
      }
      const env = unpackEnvelope(data);
      if (env.type !== MSG_EVENT) return;
      const { name, body } = unpackEvent(env.payload);
      if (name === 'ActorAuthorityGrant') this.events.push({ name, value: lToJs(lserDecode(body)) });
    });
  }
  static open(port: number): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, 'omw-mp.2');
      ws.once('open', () => resolve(ws));
      ws.once('error', reject);
    });
  }
  json(o: Record<string, unknown>): void { this.ws.send(JSON.stringify(o)); }
  event(name: string, body: JsLike): void { this.ws.send(packEvent(++this.seq, name, lserEncode(jsToL(body)))); }
  async until<T>(f: () => T | undefined, what: string): Promise<T> {
    for (let i = 0; i < 600; i++) { const v = f(); if (v !== undefined) return v; await sleep(50); }
    throw new Error(`timeout: ${what}`);
  }
  async join(account: string, system: boolean): Promise<void> {
    this.json({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST,
      simulatesActors: true, ...(system ? { system: true } : {}) });
    this.json({ t: 'SessionRegister', account, password: system ? PEER_PASS : 'hunter22', ...(system ? { serverPassword: PEER_PASS } : {}) });
    const w = await this.until(() => this.welcome, `welcome ${account}`);
    this.id = w['playerId'] as number;
    this.json({ t: 'SessionReady' });
  }
}

async function runBots(): Promise<void> {
  const port = Number(process.env.FANOUT_PORT);
  const n = arg('bots', 150);
  const totals: Totals = { frames: 0, bytes: 0, events: {}, binary: {} };
  const peer = new Bot(await Bot.open(port), totals);
  await peer.join('simpeer-world', true); // the name the region's peer has (peerOfRegion)
  let sets: Record<string, number> = {}, refs: Record<string, string[]> = {};
  if (arg('phases', 0) > 0) {
    peer.onPhases = (name, body) => {
      if (body['cellKey'] !== CELL) return;
      if (name === 'ActorPhaseSets') {
        sets = (body['sets'] ?? {}) as Record<string, number>;
        peer.event('ActorPhaseSetsApplied', { cellKey: CELL, gen: Number(body['gen']) }); // OT3-829
      }
      else refs = (body['phaseRefs'] ?? {}) as Record<string, string[]>;
    };
  }
  peer.event('PlayerCellChange', { cellKey: CELL, x: 0, y: 0, z: 0 });
  const bots: Bot[] = [];
  // Joins a few at a time: each register is one argon2id hash on the server.
  for (let i = 0; i < n; i += 8) {
    const batch = await Promise.all(Array.from({ length: Math.min(8, n - i) }, async (_, k) => {
      const b = new Bot(await Bot.open(port), totals);
      await b.join(`Bench${i + k}`, false);
      return b;
    }));
    bots.push(...batch);
  }
  const grant = await peer.until(() => peer.events.find((e) => e.name === 'ActorAuthorityGrant'
    && (e.value as { cellKey: string }).cellKey === CELL)?.value as { epoch: number } | undefined, 'grant');
  bots.forEach((b, i) => b.event('PlayerCellChange', { cellKey: CELL, x: 200 + (i % 20) * 300, y: 200 + Math.floor(i / 20) * 300, z: 0 }));
  await sleep(1000);
  process.send!({ t: 'ready' });

  const moveHz = arg('move-hz', 15), actorHz = arg('actor-hz', 30), actors = arg('actors', 20);
  const chatEvery = arg('chat-every', 10), spellsEvery = arg('spells-every', 2);
  const timers: NodeJS.Timeout[] = [];
  let counter = 0;
  bots.forEach((b, i) => {
    const x0 = 200 + (i % 20) * 300, y0 = 200 + Math.floor(i / 20) * 300;
    const phase = Math.random() * 1000;
    setTimeout(() => {
      timers.push(setInterval(() => {
        const t = ++counter;
        b.ws.send(packEnvelope(MSG_PLAYER_MOVE, ++b.seq, packMove({ x: x0 + (t % 40), y: y0, z: 0, yaw: t % 256, pitch: 128, flags: 0, animVel: 0, counter: t & 0xff })));
      }, 1000 / moveHz));
      if (chatEvery > 0) timers.push(setInterval(() => b.event('ChatSend', { text: `bench line ${++counter} from bot ${i}, the quick brown guar` }), chatEvery * 1000));
      if (spellsEvery > 0) timers.push(setInterval(() => b.event('PlayerActiveSpells', { add: [], remove: [{ key: `k${counter++ % 100}`, id: 'fortify strength' }] }), spellsEvery * 1000));
    }, phase);
  });
  timers.push(setInterval(() => {
    const t = ++counter;
    const entries = Array.from({ length: actors }, (_, k) => ({ ref: { index: 100 + k, contentFile: 1 },
      pose: { x: 1000 + k * 50 + (t % 30), y: 2000, z: 0, yaw: t % 256, pitch: 128, flags: 0, animVel: 0, counter: t & 0xff } }));
    const bySet = new Map<number, typeof entries>();
    for (const e of entries) {
      const tags = refs[`c:${e.ref.index}:${e.ref.contentFile}`];
      const id = tags ? sets[[...tags].sort().join('+')] ?? 0 : 0;
      const g = bySet.get(id);
      if (g) g.push(e); else bySet.set(id, [e]);
    }
    for (const [id, g] of bySet) peer.ws.send(packEnvelope(MSG_ACTOR_MOVE_BATCH, ++peer.seq, packActorMoveBatch(((id << 24) | grant.epoch) >>> 0, g)));
  }, 1000 / actorHz));

  process.on('message', (m: { t: string }) => {
    if (m.t === 'count') { totals.frames = 0; totals.bytes = 0; totals.events = {}; totals.binary = {}; for (const b of [peer, ...bots]) b.counting = true; }
    if (m.t === 'stop') {
      timers.forEach(clearInterval);
      process.send!({ t: 'totals', totals: JSON.parse(JSON.stringify(totals)) as Totals });
      for (const b of [peer, ...bots]) b.ws.terminate();
      setTimeout(() => process.exit(0), 100);
    }
  });
}

// ------------------------------------------------------------------ the server (this process)

async function runServer(): Promise<void> {
  process.env.OMW_NO_PROBATION = '1';
  const n = arg('bots', 150), seconds = arg('seconds', 10), warmup = arg('warmup', 3);
  const { startServer } = await import('../src/server');
  const dataDir = mkdtempSync(join(tmpdir(), 'omw-fanout-'));
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: {
      server: { password: PEER_PASS, maxPlayers: n * 2 + 8 },
      limits: { maxConnsPerIp: n * 2 + 8, loginPerMinPerIp: 100000, coalesceWrites: arg('coalesce', 1) !== 0 },
      ...(arg('per-cell', 0) > 0 ? { phases: { maxActivePerCell: arg('per-cell', 0), reservePerCell: 0 } } : {}),
    },
  });
  const child: ChildProcess = fork(fileURLToPath(import.meta.url), [...process.argv.slice(2), '--bots-child'],
    { env: { ...process.env, FANOUT_PORT: String(server.port) }, execArgv: ['--import', 'tsx'] });
  const msg = (t: string) => new Promise<Record<string, unknown>>((resolve) => {
    const on = (m: Record<string, unknown>) => { if (m['t'] === t) { child.off('message', on); resolve(m); } };
    child.on('message', on);
  });
  await msg('ready');
  // No engine here, so the anchor pass never runs: the stand-in peer holds the cell.
  if (arg('phases', 0) > 0) server.world.peerHolds = (ck) => ck === CELL;
  const humans = server.roster.inWorld().filter((p) => p.system !== true);
  for (let i = 0; i < arg('phases', 0); i++) server.phaseFacts.set(humans[i]!.charId, CELL, `c:${100 + i % arg('actors', 20)}:1`, { t: 'dead' });
  await sleep(warmup * 1000);
  const h = monitorEventLoopDelay({ resolution: 1 });
  h.enable();
  child.send({ t: 'count' });
  const stats = await import('../src/proto/fanout').then((m) => m.fanoutStats, () => undefined);
  const enc0 = stats ? { ...stats } : undefined;
  const elu0 = performance.eventLoopUtilization();
  const cpu0 = process.cpuUsage();
  const t0 = performance.now();
  await sleep(seconds * 1000);
  const cpu = process.cpuUsage(cpu0);
  const elu = performance.eventLoopUtilization(elu0);
  const wall = (performance.now() - t0) / 1000;
  h.disable();
  child.send({ t: 'stop' });
  const { totals } = (await msg('totals')) as unknown as { totals: Totals };
  const ms = (x: number) => (x / 1e6).toFixed(2);
  const top = Object.entries(totals.events).sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([k, v]) => `${k}=${Math.round(v / wall)}/s`).join(' ');
  if (arg('phases', 0) > 0) console.log(`  peer phases       ${Object.keys(server.phases.overlays(CELL) ?? {}).length} admitted of ${arg('phases', 0)}`);
  console.log(`FANOUT bots=${n} window=${wall.toFixed(1)}s`);
  console.log(`  server cpu        ${((cpu.user + cpu.system) / 1000 / wall).toFixed(0)} ms/s (user ${(cpu.user / 1000 / wall).toFixed(0)}, sys ${(cpu.system / 1000 / wall).toFixed(0)})`);
  console.log(`  event loop util   ${(elu.utilization * 100).toFixed(1)} %`);
  console.log(`  loop delay        p50 ${ms(h.percentile(50))} ms  p99 ${ms(h.percentile(99))} ms  max ${ms(h.max)} ms`);
  console.log(`  bots received     ${Math.round(totals.frames / wall)} frames/s  ${(totals.bytes / wall / 1024).toFixed(0)} KiB/s`);
  console.log(`  events            ${top}`);
  console.log(`  binary            ${Object.entries(totals.binary).map(([k, v]) => `0x${k}=${Math.round(v / wall)}/s`).join(' ')}`);
  if (stats && enc0) console.log(`  event encodes     ${Math.round((stats.encoded - enc0.encoded) / wall)}/s, reused ${Math.round((stats.reused - enc0.reused) / wall)}/s`);
  await server.close();
  rmSync(dataDir, { recursive: true, force: true });
  process.exit(0);
}

if (process.argv.includes('--bots-child')) await runBots();
else await runServer();
