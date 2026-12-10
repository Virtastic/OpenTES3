// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 351: THE ACTOR STREAM'S PER-RECIPIENT COST. The sim peer streams every cell it
// holds at ~20 Hz per tag set, and handleActorMoveBatch fans each batch to every player in the
// 3x3. Per recipient it built a `${name}@${cellKey}` string and bumped a string-keyed Map
// (noteRelay's 30 s stats) and read the clock: about 40% of the relay's CPU, all of it garbage, for
// a log line twice a minute. The stats are now counted per Player object and per cell (no string,
// no clock per recipient) and named only when the line is written. Bounded synthetic benchmark:
// 40 players around one held cell, 30 actors per batch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldState } from '../src/core/worldstate';
import { Roster, type Peer, type Player } from '../src/core/players';
import { CellStore } from '../src/persist/cellstore';
import { interestFromLimits } from '../src/core/movement';
import { loadConfig } from '../src/config';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDataDir } from './helpers';
import { srcNoMatch } from './srcassert';

let frames = 0;
const peer = (): Peer => ({ sendEvent: () => undefined, sendBinary: () => true,
  sendBinaryFrame: () => { frames++; return true; }, disconnect: () => undefined } as unknown as Peer);

async function rig(n: number) {
  const dir = tmpDataDir();
  const cells = new CellStore(dir);
  await cells.ready();
  const roster = new Roster();
  const world = new WorldState(roster, cells) as unknown as Record<string, unknown> & {
    handleActorMoveBatch(p: Player, b: Buffer): void };
  world.interest = interestFromLimits(loadConfig(dir).limits);
  const sim = roster.addAuthed('peer', 'sys', 0, peer());
  sim.system = true;
  roster.joinWorld(sim);
  sim.cellKey = '-2,-9';
  const near = ['-2,-9', '-1,-9', '-2,-8'];
  for (let i = 0; i < n; i++) {
    const p = roster.addAuthed(`P${i}`, `p${i}`, 0, peer());
    roster.joinWorld(p);
    p.cellKey = near[i % 3]!;
    p.pose = { x: -2 * 8192 + i * 50, y: -9 * 8192 + 100, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 };
  }
  world.authority = { cellOfEpoch: () => '-2,-9', holderOf: () => sim.id, currentEpoch: () => 7, noteActorFrame: () => undefined };
  const K = 30;
  const payload = Buffer.alloc(5 + 28 * K);
  payload.writeUInt32LE(7, 0);
  payload.writeUInt8(K, 4);
  for (let k = 0; k < K; k++) payload.writeUInt32LE(k + 1, 5 + 28 * k);
  return { world, sim, payload };
}

test('finding 351: the actor relay costs under 310 ns per recipient (40 players, 30 actors)', async () => {
  const N = 40;
  const { world, sim, payload } = await rig(N);
  for (let t = 0; t < 2000; t++) world.handleActorMoveBatch(sim, payload); // warm the JIT
  let best = Infinity;
  for (let round = 0; round < 5; round++) { // best of 5: load on the box only slows a round down
    frames = 0;
    const T = 4000;
    const t0 = process.hrtime.bigint();
    for (let t = 0; t < T; t++) world.handleActorMoveBatch(sim, payload);
    best = Math.min(best, Number(process.hrtime.bigint() - t0) / T / N);
    assert.ok(frames >= T * 20, `the stream still reaches the 3x3 (${frames / T} frames per batch)`);
  }
  console.log(`actor relay: ${best.toFixed(0)} ns per recipient`);
  // Timing is load-sensitive (the peer image runs the whole suite in parallel), so the hard bar is
  // opt-in: OMW_PERF_GATE=1 on an idle machine. The source test below guards the regression always.
  if (process.env.OMW_PERF_GATE === '1') assert.ok(best < 310, `the actor relay costs ${best.toFixed(0)} ns per recipient (finding 351: < 310; 370-390 before)`);
});

test('finding 351: the relay stats still name every recipient and cell in the 30 s line', async () => {
  const { world, sim, payload } = await rig(6);
  for (let t = 0; t < 3; t++) world.handleActorMoveBatch(sim, payload);
  const logged: Record<string, unknown>[] = [];
  const orig = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((s: string | Uint8Array) => {
    const line = String(s);
    if (line.includes('actor.relay_stats')) logged.push(JSON.parse(line) as Record<string, unknown>);
    return true;
  }) as typeof process.stdout.write;
  try {
    world.relayStatsAt = 0;
    world.handleActorMoveBatch(sim, payload);
  } finally { process.stdout.write = orig; }
  assert.equal(logged.length, 1, 'one stats line');
  const sent = logged[0]!.sent as Record<string, number>;
  // Own cell every batch; the next cells' recipients at their LOD stride. The 4th batch writes the
  // line before it counts its own recipients. The same line as before finding 351.
  assert.deepEqual(sent, { 'P0@-2,-9': 3, 'P1@-1,-9': 1, 'P2@-2,-8': 1, 'P3@-2,-9': 3, 'P4@-1,-9': 1, 'P5@-2,-8': 1 });
  assert.deepEqual(logged[0]!.accepted, { '-2,-9': 4 });
});

test('finding 351: grep-checked: no per-recipient string in the actor fan-out', () => {
  const src = readFileSync(join(process.cwd(), 'src/core/worldstate.ts'), 'utf8');
  const fn = src.slice(src.indexOf('  handleActorMoveBatch('), src.indexOf('  private streamReaches('));
  srcNoMatch(fn, /noteRelay\((?:ok \? )?'(?:sent|shed|phaseWait)'/, 'recipient counts go through noteRelayTo');
  srcNoMatch(fn, /`\$\{p\.name\}@/, 'no name@cell string per recipient');
});
