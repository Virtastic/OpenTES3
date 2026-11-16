// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-525: what the 66 ms movement tick (MoveBroadcaster.tick) and the on-arrival relay (relayNow)
// cost with N players over a gate-08 grid of exteriors, no sockets: players are seated straight
// into a Roster with fake peers that accept every frame, each moves on ~2 of 3 ticks (10 Hz poses
// against a 15 Hz tick, like gate 08's bots) around its cell centre, and every move is relayed on
// arrival as connection.ts does. Production interest settings (config.default.toml [limits]).
// Reports CPU ms per tick (the tick alone) and per second of play (ticks + relays), and frames.
//   ../ci/capped.sh 4 -- npx tsx bots/movetick-bench.ts --players 500 --ticks 300 [--ref 1]
// --ref 1 runs the tick as it was before OT3-525's rewrite (test/fixtures/movement-ref.ts).
import { performance } from 'node:perf_hooks';
import { Roster, type Peer, type Player } from '../src/core/players';
import { MoveBroadcaster, interestFromLimits, BATCH_INTERVAL_MS } from '../src/core/movement';
import { loadConfig } from '../src/config';
import { tmpDataDir } from '../test/helpers';
import { RefMoveBroadcaster } from '../test/fixtures/movement-ref';

function arg(name: string, dflt: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : dflt;
}

const N = arg('players', 500), TICKS = arg('ticks', 300), COLS = arg('cols', 10), ROWS = arg('rows', 5);
const CELL = 8192;

let frames = 0, bytes = 0;
const peer: Peer = {
  sendEvent() {},
  sendBinary: () => true,
  sendBinaryFrame: (_t: number, f: Buffer) => { frames++; bytes += f.length; return true; },
  disconnect() {},
};

function main(): void {
  process.env['LOG_LEVEL'] ??= 'error';
  // A clock that advances one tick interval per tick, so relayNow's per-sender rate limit sees
  // play time, not the bench's.
  let now = Date.now();
  Date.now = () => now;
  const config = loadConfig(tmpDataDir());
  const roster = new Roster();
  const cells: string[] = [];
  for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) cells.push(`${x},${y}`);
  const players: { p: Player; x: number; y: number; n: number }[] = [];
  for (let i = 0; i < N; i++) {
    const p = roster.addAuthed(`MoveBench${i}`, `mb${i}`, 0, peer);
    roster.joinWorld(p);
    const ck = cells[i % cells.length]!;
    p.cellKey = ck;
    const [cx, cy] = ck.split(',').map(Number) as [number, number];
    players.push({ p, x: cx * CELL + CELL / 2, y: cy * CELL + CELL / 2, n: i });
  }
  // party of 4 for a quarter of the players: the display cap keeps mates first
  const party = new Map<string, Set<string>>();
  for (let i = 0; i + 3 < N / 4; i += 4) {
    const s = new Set([`mb${i}`, `mb${i + 1}`, `mb${i + 2}`, `mb${i + 3}`]);
    for (const k of s) party.set(k, s);
  }
  const B = arg('ref', 0) === 1 ? RefMoveBroadcaster : MoveBroadcaster;
  const b = new B(roster, BATCH_INTERVAL_MS, interestFromLimits(config.limits), (r) => party.get(r.accountKey));
  const step = (relay: boolean): number => {
    now += BATCH_INTERVAL_MS;
    let relayMs = 0;
    for (const q of players) {
      q.n++;
      if (q.n % 3 === 0) continue;
      q.p.pose = { x: q.x + Math.sin(q.n / 5) * 200, y: q.y + Math.cos(q.n / 5) * 200, z: 0, yaw: q.n & 0xffff, pitch: 128, flags: 1, animVel: 100, counter: q.n & 0xff };
      q.p.poseVersion++;
      if (relay) { const t = performance.now(); b.relayNow(q.p); relayMs += performance.now() - t; }
    }
    return relayMs;
  };
  for (let i = 0; i < 30; i++) { step(false); b.tick(); } // warm-up
  frames = 0; bytes = 0;
  let tickMs = 0, relayMs = 0;
  const cpu0 = process.cpuUsage();
  for (let i = 0; i < TICKS; i++) {
    relayMs += step(true);
    const t = performance.now();
    b.tick();
    tickMs += performance.now() - t;
  }
  const cpu = process.cpuUsage(cpu0);
  const perSec = 1000 / BATCH_INTERVAL_MS;
  console.log(JSON.stringify({
    impl: arg('ref', 0) === 1 ? 'before' : 'after', players: N, cells: cells.length, ticks: TICKS,
    tickMsPerTick: Number((tickMs / TICKS).toFixed(3)),
    relayMsPerTick: Number((relayMs / TICKS).toFixed(3)),
    cpuMsPerSecondOfPlay: Number((((cpu.user + cpu.system) / 1000 / TICKS) * perSec).toFixed(1)),
    framesPerTick: Math.round(frames / TICKS), bytesPerTick: Math.round(bytes / TICKS),
    pairsExaminedLastTick: b.pairsExamined,
  }));
}

main();
