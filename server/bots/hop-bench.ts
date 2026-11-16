// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-525: what ONE human cell change costs the server with N players in the world. N players are
// seated straight into the roster (fake peers that drop what they are sent) over a contiguous
// grid of exteriors, like gate 08; one real protocol client then hops between two cells K times,
// each hop awaited, and the server's CPU per hop and the Roster.inWorld() walks per hop are
// reported. The server and the client share this process, so CPU includes the client's decode
// (constant per hop, independent of N); hopOnlyMsPerHop takes off an idle window of the same wall
// time (the periodic ticks).
//   ../ci/capped.sh 4 -- npx tsx bots/hop-bench.ts --players 500 --hops 200
import { performance } from 'node:perf_hooks';
import { startServer } from '../src/server';
import type { Peer } from '../src/core/players';
import { TestClient, tmpDataDir } from '../test/helpers';

function arg(name: string, dflt: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : dflt;
}

const N = arg('players', 500), HOPS = arg('hops', 200), COLS = arg('cols', 10), ROWS = arg('rows', 5);
const PASS = 'hop-bench-peer';
const nullPeer: Peer = { sendEvent() {}, sendBinary: () => true, sendBinaryFrame: () => true, disconnect() {} };

async function main(): Promise<void> {
  process.env['LOG_LEVEL'] ??= 'error';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { maxPlayers: 2048, password: PASS }, limits: { maxConnsPerIp: 4096, loginPerMinPerIp: 100_000 } } });
  // The anchor pass runs as in production (a game-data-less boot leaves it off).
  if (arg('simpeer', 1) === 1) server.config.simPeer.enabled = true;
  const peer = await TestClient.simPeer(server.port, PASS);
  const cells: string[] = [];
  for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) cells.push(`${x},${y}`);
  for (let i = 0; i < N; i++) {
    const p = server.roster.addAuthed(`HopBench${i}`, `hb${i}`, 0, nullPeer);
    server.roster.joinWorld(p);
    p.joinedWorldAt = 0;
    p.cellKey = cells[i % cells.length]!;
  }
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('HopMover');
  c.sendCellChange('2,2', 0, 0, 0);
  await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '2,2');
  const me = server.roster.inWorld().find((p) => p.name === 'HopMover')!;
  // count Roster.inWorld() walks
  let walks = 0;
  const orig = server.roster.inWorld.bind(server.roster);
  (server.roster as unknown as { inWorld: () => unknown }).inWorld = () => { walks++; return orig(); };
  const hopTo = async (ck: string): Promise<void> => {
    c.sendCellChange(ck, 0, 0, 0);
    await c.waitUntil(() => me.cellKey === ck, 'hop');
  };
  for (let i = 0; i < 20; i++) await hopTo(i % 2 ? '2,2' : '3,2'); // warm-up
  walks = 0;
  const cpu0 = process.cpuUsage(), t0 = performance.now();
  for (let i = 0; i < HOPS; i++) await hopTo(i % 2 ? '2,2' : '3,2');
  const cpu = process.cpuUsage(cpu0), wall = performance.now() - t0;
  // The same wall time idle: the periodic ticks (10 Hz movement, 2 s peer pass) cost this anyway.
  const idle0 = process.cpuUsage();
  await new Promise((r) => setTimeout(r, wall));
  const idle = process.cpuUsage(idle0);
  const ms = (u: NodeJS.CpuUsage) => (u.user + u.system) / 1000;
  console.log(JSON.stringify({ players: N + 1, hops: HOPS, walksPerHop: Number((walks / HOPS).toFixed(2)),
    cpuMsPerHop: Number((ms(cpu) / HOPS).toFixed(3)), hopOnlyMsPerHop: Number(((ms(cpu) - ms(idle)) / HOPS).toFixed(3)),
    wallMsPerHop: Number((wall / HOPS).toFixed(3)) }));
  c.close(); peer.close();
  await server.close();
  process.exit(0);
}
void main();
