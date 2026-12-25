// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-501 (peer cluster Stage 2): N interchangeable peers own cell clusters by load
// ([simPeer.cluster], peers/cluster.ts): assignment, the prepare/freeze/grant handover, failover of
// a dead peer's clusters and the rebalance plan. Off by default.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { ClusterMap, parseClusterSettings, CLUSTER_DEFAULTS, isSpareKey, spareKey, type ClusterSettings, type ClusterStats, type StepInput, type ClusterAction } from '../src/peers/cluster';
import { partitionAnchors } from '../src/peers/regions';
import { DoorLinks } from '../src/core/doorlinks';
import { PeerLoad } from '../src/peers/peerload';
import { readFileSync } from 'node:fs';
import { footprint, projectHeld, SimAdmission, SIM_ADMIT_DEFAULTS } from '../src/core/simadmit';
import { loadConfig } from '../src/config';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { metrics } from '../src/metrics';

const S = (over: Partial<ClusterSettings> = {}): ClusterSettings => ({ ...CLUSTER_DEFAULTS, enabled: true, peers: 3, ...over });
const live = (...s: string[]): Set<string> => new Set(s);
/** Stats for clusters keyed by cluster id: [cells, players]. */
const stats = (m: ClusterMap, rows: [string[], number][]): Map<string, ClusterStats> => {
  const out = new Map<string, ClusterStats>();
  for (const [cells, players] of rows) {
    const c = m.clusterOf(cells[0]!);
    const st = out.get(c) ?? { cells: [], players: 0 };
    st.cells.push(...cells);
    st.players += players;
    out.set(c, st);
  }
  return out;
};
const ring = (x: number, y: number): string[] => {
  const out: string[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) out.push(`${x + dx},${y + dy}`);
  return out;
};

// ------------------------------------------------------------------- config

test('[simPeer.cluster]: off by default; validated; not together with regions; capacity counts slots', () => {
  assert.equal(parseClusterSettings(undefined).enabled, false);
  assert.deepEqual(parseClusterSettings({}), { ...CLUSTER_DEFAULTS });
  assert.equal(parseClusterSettings({ enabled: true, peers: 6 }).peers, 6);
  assert.throws(() => parseClusterSettings({ peers: 1 }), /peers/);
  assert.throws(() => parseClusterSettings({ clusterCells: 0 }), /clusterCells/);
  assert.throws(() => parseClusterSettings({ imbalance: 0.5 }), /imbalance/);
  assert.throws(() => parseClusterSettings({ peer: 3 }), /no setting "peer"/);
  const dir = tmpDataDir();
  assert.equal(loadConfig(dir).simPeer.cluster?.enabled, false, 'the playtest default is unchanged');
  assert.equal(loadConfig(dir, { simPeer: { cluster: { enabled: true, peers: 4 } as never } }).simPeer.cluster?.peers, 4);
  assert.throws(() => loadConfig(dir, { simPeer: { cluster: { enabled: true } as never, regions: [{ id: 'w', rects: [[0, 0, 1, 1]] }] as never } }), /not both/);
  assert.equal(loadConfig(dir, { server: { maxPlayers: 10, measuredCapacityPerRegion: 30 }, simPeer: { cluster: { enabled: true, peers: 3 } as never } }).server.maxPlayers, 90);
  assert.equal(isSpareKey('spare'), true);
  assert.equal(isSpareKey(spareKey(2)), true);
  assert.equal(isSpareKey('c0'), false);
});

// ------------------------------------------------------------------- ownership

test('clusterOf: square exterior patches (floored), interiors follow a known door, else their own', () => {
  const m = new ClusterMap(S({ clusterCells: 4 }), 0);
  assert.equal(m.clusterOf('0,0'), 'e:0,0');
  assert.equal(m.clusterOf('3,3'), 'e:0,0');
  assert.equal(m.clusterOf('4,0'), 'e:1,0');
  assert.equal(m.clusterOf('-1,-9'), 'e:-1,-3');
  assert.equal(m.clusterOf('Seyda Neen, Census and Excise Office'), 'i:Seyda Neen, Census and Excise Office');
  assert.equal(m.learnDoor('Arrille', '-2,-9'), true);
  assert.equal(m.clusterOf('Arrille'), m.clusterOf('-2,-9'));
  // An interior already owned as its own cluster keeps it (no owner change under a holder).
  m.step(0, { live: live('c0'), clusters: new Map() });
  m.regionOf('Cave');
  assert.equal(m.learnDoor('Cave', '10,10'), false);
  assert.equal(m.clusterOf('Cave'), 'i:Cave');
});

test('doorSource: the content\'s door table places an interior on its first read, through nested doors too', () => {
  const doors = new DoorLinks({ links: {
    '-2,-9': ['arrille\'s tradehouse'], 'arrille\'s tradehouse': ['-2,-9', 'arrille\'s tradehouse, upstairs'],
    'arrille\'s tradehouse, upstairs': ['arrille\'s tradehouse'],
    '10,3': ['one way cave'], // the cave's own door record is missing: found from the other side
    'sealed vault': ['sealed vault, inner'], 'sealed vault, inner': ['sealed vault'],
    'two doors': ['7,7', '-1,4'],
  }, travel: ['mournhold'] });
  assert.equal(doors.exteriorOf('Arrille\'s Tradehouse'), '-2,-9');
  assert.equal(doors.exteriorOf('Arrille\'s Tradehouse, Upstairs'), '-2,-9', 'a room behind a room follows the street door');
  assert.equal(doors.exteriorOf('One Way Cave'), '10,3');
  assert.equal(doors.exteriorOf('Two Doors'), '-1,4', 'two streets: the same answer every time');
  assert.equal(doors.exteriorOf('Sealed Vault'), undefined, 'no way out in reach');
  assert.equal(doors.exteriorOf('Mournhold'), undefined, 'a travel-only cell has no door');
  assert.equal(doors.exteriorOf('-2,-9'), undefined);
  assert.equal(doors.exteriorOf('A Mod Cell'), undefined);
  const m = new ClusterMap(S({ clusterCells: 4 }), 0);
  m.doorSource = (c) => doors.exteriorOf(c);
  m.step(0, { live: live('c0', 'c1', 'c2'), clusters: new Map() });
  const street = m.regionOf('-2,-9');
  m.step(1, { live: live('c0', 'c1', 'c2'), clusters: stats(m, [[ring(-2, -9), 4]]) });
  // The first question about the room (no player has walked in yet) already answers the street's slot.
  assert.equal(m.regionOf('Arrille\'s Tradehouse, Upstairs'), street);
  assert.equal(m.clusterOf('Arrille\'s Tradehouse'), m.clusterOf('-2,-9'));
  assert.equal(m.clusterOf('Sealed Vault'), 'i:Sealed Vault');
});

test('assignment: nobody live = the default slot, not recorded; then neighbours stay together, the rest spread', () => {
  const m = new ClusterMap(S({ clusterCells: 4 }), 0);
  assert.equal(m.regionOf('1,1'), 'c0');
  assert.equal(m.ownerOfCluster('e:0,0'), undefined, 'not recorded with no live peer');
  m.step(0, { live: live('c1', 'c2'), clusters: new Map() });
  const a = m.regionOf('1,1');
  assert.ok(a === 'c1' || a === 'c2');
  assert.equal(m.regionOf('5,1'), a, 'the neighbouring cluster joins its neighbour\'s peer');
  const far = m.regionOf('40,40');
  assert.notEqual(far, a, 'an unrelated cluster goes to the least-loaded peer');
});

test('regionsNear / partitionAnchors: the owner claims; a handover target loads but does not claim', () => {
  const m = new ClusterMap(S({ clusterCells: 4, peers: 2 }), 0);
  m.step(0, { live: live('c0'), clusters: new Map() });
  m.learnDoor('Arrille', '1,1');
  m.regionOf('1,1');
  m.step(1, { live: live('c0', 'c1'), clusters: new Map() });
  const st = stats(m, [[ring(1, 1), 1], [['Arrille'], 1]]);
  assert.deepEqual(m.begin('e:0,0', 'c1', 1, { clusters: st }).map((a) => a.kind), ['prepare']);
  assert.deepEqual(m.loadersOf('1,1'), ['c0', 'c1']);
  assert.deepEqual(m.regionsNear('1,1'), ['c0', 'c1']);
  const parts = partitionAnchors(m, [{ cellKey: '1,1', x: 9000, y: 9000, z: 0 }], [...ring(1, 1), 'Arrille']);
  assert.equal(parts.get('c0')!.claim.length, 10, 'the ring and the interior whose door is in the cluster');
  assert.equal(parts.get('c1')!.claim.length, 0, 'nothing is claimed before the grant');
  assert.deepEqual(parts.get('c1')!.interiors, ['Arrille'], 'the target loads the cluster\'s interior too');
  assert.equal(parts.get('c1')!.anchors.length, 1, 'the target loads around the player meanwhile');
});

// ------------------------------------------------------------------- handover

function twoSlots(over: Partial<ClusterSettings> = {}) {
  const m = new ClusterMap(S({ clusterCells: 4, peers: 2, ...over }), 0);
  m.step(0, { live: live('c0'), clusters: new Map() });
  m.regionOf('1,1');
  const st = stats(m, [[ring(1, 1), 1]]);
  const input = (now: number, extra: Partial<StepInput> = {}): StepInput =>
    ({ live: live('c0', 'c1'), clusters: st, heldBy: (ck) => (m.regionOf(ck) === 'c0' ? 'c0' : undefined), ...extra });
  m.step(10, input(10));
  return { m, st, input };
}

test('handover: prepare -> CellsLoaded -> freeze (fresh snapshots of what the old peer holds) -> grant', () => {
  const { m, st, input } = twoSlots();
  assert.deepEqual(m.begin('e:0,0', 'c1', 100, { clusters: st })[0], { kind: 'prepare', cluster: 'e:0,0', from: 'c0', to: 'c1', cells: [...ring(1, 1)].sort() });
  assert.deepEqual(m.step(200, input(200)), [], 'still loading');
  assert.equal(m.noteLoaded('c0', ring(1, 1)), false, 'only the target reports');
  assert.equal(m.noteLoaded('c1', ring(1, 1).slice(0, 4)), false);
  assert.equal(m.noteLoaded('c1', ring(1, 1)), true, 'every cell loaded: go on now');
  const fr = m.step(300, input(300));
  assert.equal(fr.length, 1);
  assert.equal(fr[0]!.kind, 'freeze');
  assert.equal(m.regionOf('1,1'), 'c0', 'the old peer still owns it while freezing');
  assert.equal(m.freezeDeadline, 300 + CLUSTER_DEFAULTS.snapshotTimeoutMs);
  let ready = false;
  for (const ck of ring(1, 1)) ready = m.noteSnapshot('c0', ck);
  assert.equal(ready, true);
  const g = m.step(450, input(450));
  assert.deepEqual(g, [{ kind: 'granted', cluster: 'e:0,0', from: 'c0', to: 'c1', gapMs: 150, tookMs: 350 }]);
  assert.equal(m.regionOf('1,1'), 'c1');
  assert.deepEqual(m.loadersOf('1,1'), ['c1']);
  assert.equal(m.inFlight, undefined);
});

test('handover timeouts: no load report and no snapshot still finish, flagged', () => {
  const { m, st, input } = twoSlots({ loadTimeoutMs: 1000, snapshotTimeoutMs: 500 });
  m.begin('e:0,0', 'c1', 100, { clusters: st });
  assert.deepEqual(m.step(1000, input(1000)), []);
  assert.equal(m.step(1100, input(1100))[0]!.kind, 'freeze');
  assert.deepEqual(m.step(1400, input(1400)), []);
  const g = m.step(1600, input(1600))[0]!;
  assert.equal(g.kind, 'granted');
  assert.equal((g as { timedOut?: string }).timedOut, 'snapshot', 'the last timeout is the one reported');
  assert.equal(m.regionOf('1,1'), 'c1');
});

test('a cluster with no held cell moves at once (cold); one handover at a time', () => {
  const { m } = twoSlots();
  const was = m.regionOf('21,21');
  const other = was === 'c0' ? 'c1' : 'c0';
  const st = stats(m, [[ring(1, 1), 1]]);
  assert.deepEqual(m.begin('e:5,5', other, 100, { clusters: st }), [{ kind: 'moved', cluster: 'e:5,5', from: was, to: other, why: 'cold' }]);
  assert.equal(m.regionOf('21,21'), other);
  assert.equal(m.begin('e:0,0', 'c1', 100, { clusters: st })[0]!.kind, 'prepare');
  assert.deepEqual(m.begin('e:5,5', was, 100, { clusters: { get: () => ({ cells: ['21,21'], players: 1 }) } as never }), [], 'a second handover waits');
});

test('held cells nobody stands in (a neighbour\'s ring) are handed over, not flipped cold', () => {
  // A player at 3,1 (cluster e:0,0) holds the ring cells 4,0 4,1 4,2 of e:1,0: no player stands
  // in e:1,0, but its actors are on that player's screen. A cold flip granted them to a peer that
  // had not loaded them, from a snapshot up to 5 s old.
  const m = new ClusterMap(S({ clusterCells: 4, peers: 2 }), 0);
  m.step(0, { live: live('c0'), clusters: new Map() });
  m.regionOf('3,1');
  m.regionOf('4,1');
  const st = stats(m, [[['2,0', '2,1', '2,2', '3,0', '3,1', '3,2'], 1], [['4,0', '4,1', '4,2'], 0]]);
  const input = (extra: Partial<StepInput> = {}): StepInput => ({ live: live('c0', 'c1'), clusters: st, heldBy: () => 'c0', ...extra });
  m.step(10, input());
  assert.deepEqual(m.begin('e:1,0', 'c1', 100, { clusters: st }),
    [{ kind: 'prepare', cluster: 'e:1,0', from: 'c0', to: 'c1', cells: ['4,0', '4,1', '4,2'] }]);
  assert.equal(m.regionOf('4,1'), 'c0', 'the old peer keeps simulating until the grant');
  // The target loads them through the neighbour player's anchor meanwhile.
  assert.deepEqual(partitionAnchors(m, [{ cellKey: '3,1', x: 3.5 * 8192, y: 1.5 * 8192, z: 0 }], ['4,1']).get('c1')!.anchors.length, 1);
  m.noteLoaded('c1', ['4,0', '4,1', '4,2']);
  assert.equal(m.step(200, input())[0]!.kind, 'freeze');
  for (const ck of ['4,0', '4,1', '4,2']) m.noteSnapshot('c0', ck);
  assert.equal(m.step(300, input())[0]!.kind, 'granted');
  assert.equal(m.regionOf('4,1'), 'c1');
  // The old peer gone: nothing to wait for.
  const d = new ClusterMap(S({ clusterCells: 4, peers: 2 }), 0);
  d.step(0, { live: live('c0'), clusters: new Map() });
  d.regionOf('4,1');
  d.step(10, { live: live('c1'), clusters: st });
  assert.equal(d.begin('e:1,0', 'c1', 20, { clusters: st })[0]!.kind, 'moved');
});

test('a slot at its admission budget gets no new cluster, failover or rebalance while another live slot has room', () => {
  // The valve (core/simadmit.ts) admits an entry into an unheld cell when SOME slot is not busy.
  // The new cluster used to go by neighbour affinity all the same: onto the busy slot next door.
  const m = new ClusterMap(S({ clusterCells: 4, peers: 3, rebalanceSec: 10, failoverGraceSec: 0 }), 0);
  m.step(0, { live: live('c0', 'c1', 'c2'), clusters: new Map() });
  assert.deepEqual(['1,1', '21,21', '41,41'].map((ck) => m.regionOf(ck)), ['c0', 'c1', 'c2']);
  const even = stats(m, [[ring(1, 1), 1], [ring(21, 21), 1], [ring(41, 41), 1]]);
  m.step(1, { live: live('c0', 'c1', 'c2'), clusters: even });
  assert.equal(m.regionOf('5,1'), 'c0', 'no valve: the neighbouring cluster joins its neighbour');
  m.busy = (s) => s === 'c0';
  assert.notEqual(m.regionOf('1,5'), 'c0', 'c0 is at its budget: the next neighbour goes where there is room');
  // Every slot busy: the usual pick (the valve itself refuses the entry then).
  m.busy = () => true;
  assert.equal(m.regionOf('-3,1'), 'c0');
  // A failover passes a busy slot over too.
  m.busy = (s) => s === 'c1';
  const moved = m.step(100, { live: live('c1', 'c2'), clusters: even }).filter((a) => a.kind === 'moved');
  assert.ok(moved.length > 0, 'c0 died: its clusters fail over');
  assert.ok(moved.every((a) => (a as { to: string }).to === 'c2'), 'never onto the busy c1');
  const m2 = new ClusterMap(S({ clusterCells: 4, peers: 3, rebalanceSec: 10 }), 0);
  m2.step(0, { live: live('c0'), clusters: new Map() });
  for (const ck of ['1,1', '21,21', '41,41']) m2.regionOf(ck);
  m2.busy = (s) => s === 'c1';
  const st2 = stats(m2, [[ring(1, 1), 3], [ring(21, 21), 1], [['41,41'], 0]]);
  const acts = m2.step(10_000, { live: live('c0', 'c1', 'c2'), clusters: st2 });
  assert.equal(acts.length, 1);
  assert.equal((acts[0] as { to: string }).to, 'c2', 'the rebalance target is the idle slot with room, not the idle busy one');
});

// ------------------------------------------------------------------- OT3-705: placement by cells

// The scale100 spread100 soak (2026-11-17 01:12, --cluster 5:1, 72-cell budgets): the first cell
// each of the 100 bots placed itself in, in order (server.log player.cell_change), 3 towns and 25
// spread areas, 28 cells, 252 held cells in all. All of them joined within 2.7 s.
const SPREAD100 = [
  '-2,-9', '13,-8', '-2,-9', '17,4', '-3,-2', '3,-10', '-2,6', '-3,-2', '-11,11', '-11,15',
  '15,-13', '-2,-9', '3,-10', '-3,-2', '3,-10', '-2,-9', '1,-13', '-3,-2', '-2,2', '-2,-9',
  '3,-10', '-2,-9', '-3,-2', '-3,12', '-2,-9', '-3,-2', '3,-10', '-8,3', '-6,-5', '-3,-2',
  '13,14', '10,14', '-2,-9', '3,-10', '7,22', '-3,-2', '-2,-9', '-5,9', '-2,-9', '6,-7',
  '3,-10', '-2,-9', '-3,-2', '-25,19', '2,4', '-3,-2', '-20,25', '-2,-9', '-1,18', '-2,-9',
  '-22,17', '3,-10', '-3,-2', '8,-12', '-3,-2', '-2,-9', '9,10', '4,-3', '3,-10', '-2,-9',
  '-3,-2', '-2,6', '13,-1', '3,-10', '-3,-2', '17,4', '-2,-9', '3,-10', '-2,-9', '-3,-2',
  '13,-8', '-11,11', '3,-10', '-2,-9', '-11,15', '1,-13', '-2,-9', '15,-13', '-3,-2', '-3,-2',
  '-2,-9', '-2,2', '-3,-2', '3,-10', '-3,12', '-3,-2', '-6,-5', '-2,-9', '-8,3', '-2,-9',
  '3,-10', '-3,-2', '10,14', '13,14', '-2,-9', '3,-10', '6,-7', '7,22', '-3,-2', '-2,-9',
];

/** The server's anchor pass, for the scheduler: every player is placed; held = the footprints of
 *  players anchored (1.5 s after their entry, JOIN_SETTLE_MS); the rest of each footprint is
 *  `extra`. Then the step, then the held cells are asked about (partitionAnchors). Warm handovers
 *  report loaded and snapshotted at once. */
function soakWorld(budget: number, over: Partial<ClusterSettings> = {}) {
  const m = new ClusterMap(S({ clusterCells: 4, peers: 5, rebalanceSec: 60, imbalance: 2, moveCooldownSec: 300, ...over }), 0);
  const valve = new SimAdmission({ ...SIM_ADMIT_DEFAULTS, heldCellsPerPeer: budget });
  m.cellBudget = budget;
  m.busy = (s) => valve.busyRegions().includes(s);
  const all = live('c0', 'c1', 'c2', 'c3', 'c4');
  const placed: { at: number; cellKey: string }[] = [];
  const moves: ClusterAction[] = [];
  const holder = new Map<string, string>();
  m.step(0, { live: all, clusters: new Map() });
  const pass = (now: number): void => {
    for (const p of placed) m.place(p.cellKey);
    const held = new Set<string>();
    for (const p of placed) if (now - p.at >= 1_500) for (const n of footprint(p.cellKey)) held.add(n);
    const st = new Map<string, ClusterStats>();
    const of = (c: string): ClusterStats => { let x = st.get(c); if (!x) { x = { cells: [], players: 0 }; st.set(c, x); } return x; };
    for (const ck of held) of(m.clusterOf(ck)).cells.push(ck);
    for (const p of placed) {
      of(m.clusterOf(p.cellKey)).players++;
      for (const n of footprint(p.cellKey)) if (!held.has(n)) (of(m.clusterOf(n)).extra ??= []).push(n);
    }
    const acts = m.step(now, { live: all, clusters: st, heldBy: (ck) => holder.get(ck) });
    for (const a of acts) {
      if (a.kind === 'prepare') m.noteLoaded(a.to, a.cells);
      if (a.kind === 'freeze') for (const ck of a.cells) m.noteSnapshot(a.from, ck);
      if (a.kind === 'moved' || a.kind === 'granted') moves.push(a);
    }
    for (const ck of held) holder.set(ck, m.regionOf(ck));
  };
  /** One entry through the valve as server.ts asks it (every slot judged, held = projected). */
  const enter = (cellKey: string, now: number): boolean => {
    const proj = projectHeld(new Map(), placed.map((p) => p.cellKey), (ck) => m.ownerOfCluster(m.clusterOf(ck)));
    const loads = m.ids.map((region) => ({ region, heldCells: proj.get(region)?.size ?? 0 }));
    const held = [...proj.values()].some((c) => c.has(cellKey));
    if (!valve.admit({ cellKey, held, rank: 0, loads }).ok) return false;
    m.place(cellKey);
    placed.push({ at: now, cellKey });
    return true;
  };
  const cells = (): number[] => m.status().slots.map((x) => x.cells);
  return { m, valve, pass, enter, cells, moves, placed };
}

test('OT3-705: the spread100 burst (100 entries, 28 areas, 5 slots, 72 cells each) is spread by cells as it lands, nobody queued', () => {
  const w = soakWorld(72);
  let now = 1_000, queued = 0, worst = 0;
  for (const [i, ck] of SPREAD100.entries()) {
    now += 27; // 100 joins in 2.7 s, as in the soak
    if (!w.enter(ck, now)) queued++;
    worst = Math.max(worst, ...w.cells());
    if (i % 8 === 7) w.pass(now); // a pass every ~200 ms (cell changes trigger one)
  }
  w.pass(now);
  assert.equal(queued, 0, 'the world has room (252 cells of 5 x 72): nobody waits');
  assert.equal(w.placed.length, 100);
  const after = w.cells();
  assert.equal(after.reduce((a, b) => a + b, 0), 252, 'every held cell counted once, on its owner');
  // Tonight's run: c1 99 and c2 99 cells (0.43 / 0.42 sim/real) while c0 15, c3 9, c4 30.
  assert.ok(worst <= 72, `no slot ever over its budget during the burst (worst ${worst})`);
  assert.ok(Math.max(...after) - Math.min(...after) <= 18, `spread within two footprints: ${after}`);
  // Two minutes of passes later: still within budget, and the relief had nothing to fix.
  for (let t = 0; t < 80; t++) { now += 1_500; w.pass(now); }
  assert.deepEqual(w.cells(), after, 'stable: nothing moved');
  assert.deepEqual(w.moves, []);
});

test('OT3-705: with too little room the valve queues only once NO slot has room, and no slot is left over while another has room', () => {
  const B = 40; // 5 x 40 = 200 cells for 252 wanted
  const w = soakWorld(B);
  let now = 1_000, queued = 0;
  for (const [i, ck] of SPREAD100.entries()) {
    now += 27;
    const before = w.cells();
    if (!w.enter(ck, now)) {
      queued++;
      // Refused only when every slot is busy by the valve's own count.
      assert.deepEqual(w.valve.busyRegions().sort(), [...w.m.ids].sort(), `refused with room left: ${before}`);
    }
    if (i % 8 === 7) w.pass(now);
  }
  for (let t = 0; t < 40; t++) { now += 1_500; w.pass(now); }
  const after = w.cells();
  // An entry admitted because one slot had a few cells left can overshoot it by part of a footprint.
  for (const c of after) assert.ok(c <= B + 9, `${after}`);
  assert.ok(Math.min(...after) > B - 9, `the room is used before anyone waits: ${after}`);
  // 225 cells held (48 42 45 43 47): 3 spread entries wait; the towns, where most bots are,
  // stay open (an entry into a held cell costs an avatar, not a grid).
  assert.equal(queued, 3);
});

test('OT3-705 relief: a slot over its cell budget sheds within a pass, not after rebalanceSec; cold, then unoccupied, then occupied; a cluster never bounces', () => {
  const m = new ClusterMap(S({ clusterCells: 4, peers: 2, rebalanceSec: 600, moveCooldownSec: 300 }), 0);
  m.cellBudget = 20;
  m.step(0, { live: live('c0'), clusters: new Map() });
  for (const ck of ['1,1', '21,21', '41,41', '61,61']) m.regionOf(ck); // all on c0 (c1 was down)
  // c0: 9 + 9 + 9 cells held + 3 footprint cells not held yet = 30 > 20; c1 empty.
  const st = stats(m, [[ring(1, 1), 3], [ring(21, 21), 0], [ring(41, 41), 1]]);
  st.set(m.clusterOf('61,61'), { cells: [], players: 1, extra: ['61,61', '61,62', '62,61'] });
  const input = (): StepInput => ({ live: live('c0', 'c1'), clusters: st, heldBy: () => 'c0' });
  // First pass with c1 up: the cold one goes at once (nothing runs there yet).
  assert.deepEqual(m.step(1_000, input()), [{ kind: 'moved', cluster: 'e:15,15', from: 'c0', to: 'c1', why: 'cold' }]);
  // c0 27 > 20, c1 3: the cluster nobody stands in (a neighbour's ring) next, a handover.
  assert.deepEqual(m.step(2_000, input()).map((a) => [a.kind, a.cluster]), [['prepare', 'e:5,5']]);
  m.noteLoaded('c1', ring(21, 21));
  const fr = m.step(2_500, input());
  assert.equal(fr[0]!.kind, 'freeze');
  for (const ck of ring(21, 21)) m.noteSnapshot('c0', ck);
  assert.equal(m.step(2_600, input())[0]!.kind, 'granted');
  // c0 18, c1 12: both under the budget. Nothing more, and nothing comes back.
  for (let t = 3_000; t < 60_000; t += 1_000) assert.deepEqual(m.step(t, input()), [], `t=${t}`);
  assert.deepEqual(m.status().slots.map((x) => x.cells), [18, 12]);
});

test('OT3-705 relief: never onto a busy slot, never to the target\'s budget', () => {
  const m = new ClusterMap(S({ clusterCells: 4, peers: 3, rebalanceSec: 600 }), 0);
  m.step(0, { live: live('c0'), clusters: new Map() });
  for (const ck of ['1,1', '21,21', '41,41']) m.regionOf(ck); // c0
  m.step(1, { live: live('c2'), clusters: new Map() });
  m.regionOf('81,81'); // c2
  const st = stats(m, [[ring(1, 1), 1], [ring(21, 21), 0], [ring(41, 41), 0], [ring(81, 81), 1]]); // c0 27, c1 0, c2 9
  const input = (): StepInput => ({ live: live('c0', 'c1', 'c2'), clusters: st, heldBy: () => 'c0' });
  m.busy = (s) => s === 'c1'; // the emptiest, but the valve calls it busy (slow, say)
  m.cellBudget = 17; // 9 + 9 = 18 would put c2 over it: nothing fits
  assert.deepEqual(m.step(2_000, input()), []);
  m.cellBudget = 20; // 18 < 20: an unoccupied ring goes to c2, never to the busy c1
  assert.deepEqual(m.step(3_000, input()).map((a) => [a.kind, a.cluster, (a as { to: string }).to]), [['prepare', 'e:10,10', 'c2']]);
});

test('OT3-705 place(): one player\'s 3x3 is assigned together where there is room; a cold patch on a full slot is re-homed', () => {
  const m = new ClusterMap(S({ clusterCells: 4, peers: 3 }), 0);
  m.cellBudget = 12;
  m.step(0, { live: live('c0', 'c1', 'c2'), clusters: new Map() });
  // 4,4 sits on the corner of four clusters: all four go to one slot, with all 9 cells counted.
  const s0 = m.place('4,4');
  for (const ck of ['3,3', '3,5', '5,3', '5,5']) assert.equal(m.regionOf(ck), s0);
  assert.equal(m.status().slots.find((x) => x.slot === s0)!.cells, 9);
  // A second player far away goes to an empty slot (counted before any pass).
  const s1 = m.place('41,41');
  assert.notEqual(s1, s0);
  // Next to the first: the footprint's other clusters are s0's, but s0 has no room for 3 more
  // (9 + 3 = 12 is the budget, room is <= 12: it fits exactly)...
  assert.equal(m.place('6,4'), s0, 'the rest of the footprint stays with the slot that has it while it has room');
  // ...the next one does not fit (12 + 3 > 12): the new cluster goes to the emptiest slot.
  const s2 = m.place('8,4');
  assert.notEqual(m.regionOf('9,4'), s0);
  assert.equal(s2, m.regionOf('8,4'));
  // A cold cluster owned by a full slot (nothing held, nobody in it, nothing reserved: the
  // reservations ran out) is re-homed at the next placement into it; nothing runs there.
  const m2 = new ClusterMap(S({ clusterCells: 4, peers: 2 }), 0);
  m2.step(0, { live: live('c0', 'c1'), clusters: new Map() });
  assert.equal(m2.regionOf('21,21'), 'c0');
  assert.equal(m2.regionOf('1,1'), 'c1');
  m2.step(40_000, { live: live('c0', 'c1'), clusters: stats(m2, [[ring(21, 21), 1]]) });
  m2.busy = (s) => s === 'c1';
  assert.equal(m2.place('1,1'), 'c0', 'cold on a busy slot: re-homed');
  assert.equal(m2.place('1,1'), 'c0', 'and it stays (reserved now)');
});

// ------------------------------------------------------------------- failover

test('failover: a dead slot keeps its clusters through the grace, then they go to a live slot', () => {
  const { m, st } = twoSlots({ failoverGraceSec: 5 });
  assert.equal(m.regionOf('1,1'), 'c0');
  assert.deepEqual(m.step(1000, { live: live('c1'), clusters: st }), []);
  assert.deepEqual(m.step(5999, { live: live('c1'), clusters: st }), []);
  assert.deepEqual(m.step(6000, { live: live('c1'), clusters: st }), [{ kind: 'moved', cluster: 'e:0,0', from: 'c0', to: 'c1', why: 'failover' }]);
  assert.equal(m.regionOf('1,1'), 'c1');
  // Back up: nothing moves back by itself (the rebalance evens things out).
  assert.deepEqual(m.step(7000, { live: live('c0', 'c1'), clusters: st }), []);
  assert.equal(m.regionOf('1,1'), 'c1');
});

test('failover mid-handover: the old peer dying completes to the target at once; the target dying aborts', () => {
  let h = twoSlots();
  h.m.begin('e:0,0', 'c1', 100, { clusters: h.st });
  assert.deepEqual(h.m.step(200, { live: live('c1'), clusters: h.st }), [{ kind: 'moved', cluster: 'e:0,0', from: 'c0', to: 'c1', why: 'failover' }]);
  assert.equal(h.m.regionOf('1,1'), 'c1');
  h = twoSlots();
  h.m.begin('e:0,0', 'c1', 100, { clusters: h.st });
  assert.deepEqual(h.m.step(200, { live: live('c0'), clusters: h.st }), [{ kind: 'aborted', cluster: 'e:0,0', from: 'c0', to: 'c1', why: 'target peer down' }]);
  assert.equal(h.m.regionOf('1,1'), 'c0');
  assert.deepEqual(h.m.loadersOf('1,1'), ['c0']);
});

// ------------------------------------------------------------------- rebalance

test('rebalance: moves the cluster that best halves the gap off the hottest peer, then cools down', () => {
  const m = new ClusterMap(S({ clusterCells: 4, peers: 2, rebalanceSec: 10, moveCooldownSec: 100 }), 0);
  m.step(0, { live: live('c0'), clusters: new Map() });
  for (const ck of ['1,1', '21,21', '41,41']) m.regionOf(ck);
  const st = stats(m, [[ring(1, 1), 3], [ring(21, 21), 1], [['41,41'], 0]]);
  // Before rebalanceSec: nothing. All three are c0's; c1 just came up.
  assert.deepEqual(m.step(5_000, { live: live('c0', 'c1'), clusters: st }), []);
  const acts = m.step(10_000, { live: live('c0', 'c1'), clusters: st });
  // scores: c0 = 15 + 11 + 1 = 27, c1 = 0; gap/2 = 13.5: e:0,0 (15) would just swap the hot peer;
  // e:5,5 (11) is the best fit.
  assert.deepEqual(acts, [{ kind: 'prepare', cluster: 'e:5,5', from: 'c0', to: 'c1', cells: [...ring(21, 21)].sort() }]);
  // While it is in flight no other move starts.
  assert.deepEqual(m.step(12_000, { live: live('c0', 'c1'), clusters: st }), []);
  // The step that grants it plans nothing on the scores from before the grant (c0 27, c1 0)...
  assert.deepEqual(m.step(20_000, { live: live('c0', 'c1'), clusters: st }).map((a) => a.kind), ['granted']);
  // ...and with the real ones (c0 16, c1 11) nothing is left to move.
  assert.deepEqual(m.step(22_000, { live: live('c0', 'c1'), clusters: st }), []);
  assert.deepEqual(m.step(40_000, { live: live('c0', 'c1'), clusters: st }), []);
});

test('rebalance: balanced peers and a single heavy cluster stay put; a slow peer counts heavier', () => {
  const m = new ClusterMap(S({ clusterCells: 4, peers: 2, rebalanceSec: 1 }), 0);
  m.step(0, { live: live('c0'), clusters: new Map() });
  m.regionOf('1,1');
  const one = stats(m, [[ring(1, 1), 5]]);
  assert.deepEqual(m.step(2_000, { live: live('c0', 'c1'), clusters: one }), [], 'one hub cluster cannot be split');
  m.regionOf('21,21');
  const two = stats(m, [[ring(1, 1), 1], [ring(21, 21), 1]]);
  assert.equal(m.regionOf('21,21'), 'c1', 'the new cluster went to the idle peer');
  assert.deepEqual(m.step(4_000, { live: live('c0', 'c1'), clusters: two }), [], 'balanced');
  // Equal work, but c1 runs at a quarter of real time: it reads 4x as loaded.
  m.regionOf('41,41');
  const three = stats(m, [[ring(1, 1), 1], [ring(21, 21), 1], [['41,41'], 0]]);
  m.step(6_000, { live: live('c0', 'c1'), clusters: three, simReal: (s) => (s === 'c1' ? 0.25 : 1) });
  const st = m.status();
  assert.ok(st.slots.find((x) => x.slot === 'c1')!.score > st.slots.find((x) => x.slot === 'c0')!.score);
});

test('a slot that streams nothing is not a slow slot: the scheduler weighs measured frames only', () => {
  const load = new PeerLoad();
  let now = 1_000_000;
  for (let i = 0; i < 150; i++) { load.noteBatch('c0', now, 3); now += 100; } // 150 frames at half speed
  assert.equal(load.measured('c0', now), 0.5);
  for (let i = 0; i < 50; i++) { load.noteBatch('c1', now - (50 - i) * 50, 3); }
  assert.equal(load.measured('c1', now), undefined, 'too few frames to judge (a peer just started)');
  // c0's cells empty out (or it is loading new ones): no batch for 40 s.
  now += 40_000;
  assert.ok(load.sample('c0', now)!.simReal < 0.01, 'sample() reports the silence as the frame time');
  assert.equal(load.measured('c0', now), undefined, 'no frames = no verdict, not a 4x weight');
  assert.equal(load.measured('never-seen', now), undefined);
  // And that is what server.ts hands the scheduler.
  const src = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
  srcMatch(src, /simReal: \(s\) => peerLoad\.measured\(s, now\)/);
  // What the difference does: two slots with three equal clusters each, one of them silent.
  const world = (simReal: (s: string) => number | undefined) => {
    const m = new ClusterMap(S({ clusterCells: 4, peers: 2, rebalanceSec: 1 }), 0);
    m.step(0, { live: live('c0', 'c1'), clusters: new Map() });
    const cells = [1, 21, 41, 61, 81, 101];
    for (const n of cells) m.regionOf(`${n},${n}`);
    const st = stats(m, cells.map((n) => [ring(n, n), 1] as [string[], number]));
    assert.deepEqual(m.status().slots.map((x) => x.clusters), [3, 3]);
    return m.step(5_000, { live: live('c0', 'c1'), clusters: st, simReal });
  };
  assert.equal(world((s) => (s === 'c1' ? load.sample('c0', now)!.simReal : 1))[0]?.kind, 'prepare',
    'read as silence-is-slowness, a balanced world starts moving clusters off the quiet peer');
  assert.deepEqual(world((s) => (s === 'c1' ? load.measured('c0', now) : 1)), [], 'measured: balanced, nothing moves');
});

test('a cluster unused for forgetSec is forgotten and assigned afresh next time', () => {
  const m = new ClusterMap(S({ clusterCells: 4, peers: 2, forgetSec: 60 }), 0);
  m.step(0, { live: live('c0', 'c1'), clusters: new Map() });
  m.regionOf('1,1');
  assert.ok(m.ownerOfCluster('e:0,0'));
  m.step(59_000, { live: live('c0', 'c1'), clusters: new Map() });
  assert.ok(m.ownerOfCluster('e:0,0'));
  m.step(60_000, { live: live('c0', 'c1'), clusters: new Map() });
  assert.equal(m.ownerOfCluster('e:0,0'), undefined);
});

// ------------------------------------------------------------------- on the wire

function fakeChild(): ChildProcess {
  const c = new EventEmitter() as unknown as ChildProcess;
  Object.assign(c, { pid: 4245, stdout: null, stderr: null, kill: () => true });
  return c;
}
async function until(what: string, fn: () => boolean, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) assert.fail(`timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

test('on the wire: a live cluster is handed between peers without a dormant moment, and a dead peer\'s clusters fail over', async (t) => {
  const PASS = 'peer-secret-cluster';
  const spawned: string[] = [];
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 },
      simPeer: { cluster: { enabled: true, peers: 2, spares: 0, clusterCells: 4, rebalanceSec: 1, moveCooldownSec: 0,
        loadTimeoutMs: 5_000, snapshotTimeoutMs: 1_500, failoverGraceSec: 0.5 } as never } },
    simPeerSpawner: (key) => { spawned.push(key); return fakeChild(); } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  server.config.simPeer.binary = '/bin/true';
  // A peer logs in under the account its slot was spawned with (the supervisor maps it back).
  await until('c0 spawned', () => spawned.includes('c0'));
  const c0 = await TestClient.simPeer(server.port, PASS, 'simpeer-c0');
  t.after(() => c0.close());
  const join = async (name: string, cell: string, x: number, y: number) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const w = await c.joinAsNew(name);
    c.playerId = w['playerId'] as number;
    await c.waitEvent('PlayerList');
    c.sendCellChange(cell, x, y, 0);
    return c;
  };
  type Grant = { cellKey: string; epoch: number };
  const near = await join('Near', '1,1', 8192 + 4096, 8192 + 4096);
  const far = await join('Far', '21,21', 21 * 8192 + 4096, 21 * 8192 + 4096);
  // Only c0 is up: it gets both clusters.
  const g0 = ((await c0.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === '21,21', 15_000)).value as Grant).epoch;
  await c0.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === '1,1', 15_000);
  // c1 comes up; the rebalance moves one cluster to it through prepare -> load -> freeze -> grant.
  await until('c1 spawned', () => spawned.includes('c1'));
  const c1 = await TestClient.simPeer(server.port, PASS, 'simpeer-c1');
  const prep = (await c1.waitEvent('SimPrepare', undefined, 15_000)).value as { cells: string[] };
  const moving = prep.cells.includes('21,21') ? '21,21' : '1,1';
  const watcher = moving === '21,21' ? far : near;
  watcher.inbox.events.length = 0;
  // Finding 615: two creatures of the old peer's: one fighting this player, one that has calmed down.
  const fightRef = (index: number) => ({ __refnum: { index, contentFile: 0 } });
  for (const i of [5, 6]) c0.sendEvent('ActorAI', { cellKey: moving, epoch: server.world.epochOf(moving), ref: fightRef(i), combat: watcher.playerId });
  c0.sendEvent('ActorAI', { cellKey: moving, epoch: server.world.epochOf(moving), ref: fightRef(6), combat: false });
  await new Promise((r) => setTimeout(r, 200));
  c1.inbox.events.length = 0;
  c1.sendEvent('CellsLoaded', { cells: prep.cells });
  const freeze = (await c0.waitEvent('SimFreeze', undefined, 10_000)).value as { cells: string[] };
  assert.ok(freeze.cells.includes(moving), 'the old peer is asked for a fresh snapshot of the moving cells');
  const epochOf = (ck: string): number | undefined => server.world.epochOf(ck);
  // A fresh snapshot of the player's cell, distinguishable from the periodic one.
  c0.sendEvent('ActorSnapshot', { cellKey: moving, epoch: epochOf(moving)!, actors: [{ ref: fightRef(5), x: 1, y: 2, z: 3, rotZ: 0, hp: 42 },
    { ref: fightRef(6), x: 1, y: 2, z: 3, rotZ: 0, hp: 9 }] });
  const grant = (await c1.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === moving, 10_000)).value as
    Grant & { snapshot: { actors: Record<string, { hp: number }> } };
  assert.equal(Object.values(grant.snapshot.actors)[0]?.hp, 42, 'the new holder starts from the fresh snapshot');
  await new Promise((r) => setTimeout(r, 200));
  const fights = c1.inbox.events.filter((e) => e.name === 'ActorAI').map((e) => e.value as { ref: { __refnum: { index: number } }; combat?: number });
  assert.deepEqual(fights.map((f) => [f.ref.__refnum.index, f.combat]), [[5, watcher.playerId]],
    'the new holder is told of the fight that is running, and only of that one (finding 615)');
  if (moving === '21,21') assert.ok(grant.epoch > g0, 'a new epoch fences the old peer');
  await c0.waitEvent('ActorAuthorityRevoke', (v) => (v as Grant).cellKey === moving, 5_000);
  await new Promise((r) => setTimeout(r, 300));
  const infos = watcher.inbox.events.filter((e) => e.name === 'ActorAuthorityInfo' && (e.value as { cellKey: string }).cellKey === moving);
  assert.ok(infos.length > 0, 'the player is told the new holder');
  assert.ok(infos.every((e) => (e.value as { holderId?: number }).holderId === c1.playerId),
    'never "holder lost" in between: clients keep their puppets');
  assert.equal(server.world.holderOf(moving), c1.playerId);

  // FAILOVER: c1 drops; after the grace its clusters go back to c0, from the last snapshot.
  c1.close();
  await c0.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === moving && (v as Grant).epoch > grant.epoch, 15_000);
  assert.equal(server.world.holderOf(moving), c0.playerId);
  assert.ok(spawned.includes('c0') && spawned.includes('c1'), 'every slot is started');
});

// ------------------------------------------------------------------- two fake peers, one world

/** A world with [simPeer.cluster] on and one fake engine per slot (c0 first: one cold start at a time). */
async function clusterWorld(t: { after(fn: () => unknown): void }, slots: number, over: Record<string, unknown> = {}, top: Record<string, unknown> = {}) {
  const PASS = 'peer-secret-cluster2';
  const spawned: string[] = [];
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { ...top, server: { password: PASS }, limits: { maxConnsPerIp: 32 },
      simPeer: { cluster: { enabled: true, peers: slots, spares: 0, clusterCells: 4, rebalanceSec: 3600, failoverGraceSec: 3, ...over } as never } },
    simPeerSpawner: (key) => { spawned.push(key); return fakeChild(); } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  server.config.simPeer.binary = '/bin/true';
  const peers: TestClient[] = [];
  for (let i = 0; i < slots; i++) {
    await until(`c${i} spawned`, () => spawned.includes(`c${i}`));
    const p = await TestClient.simPeer(server.port, PASS, `simpeer-c${i}`);
    t.after(() => p.close());
    peers.push(p);
  }
  const join = async (name: string, cell: string, x: number, y: number): Promise<TestClient> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const w = await c.joinAsNew(name);
    c.playerId = w['playerId'] as number;
    await c.waitEvent('PlayerList');
    c.sendCellChange(cell, x, y, 0);
    return c;
  };
  const slotOf = (ck: string): string | undefined => {
    const h = server.world.holderOf(ck);
    const i = peers.findIndex((p) => p.playerId === h);
    return i < 0 ? undefined : `c${i}`;
  };
  return { server, peers, join, slotOf, PASS, spawned };
}
const mid = (n: number): number => n * 8192 + 4096;

test('on the wire: an interior entered through a door is simulated by the peer that holds the door', async (t) => {
  const { server, peers, join, slotOf } = await clusterWorld(t, 2);
  const a = await join('Doorway', '1,1', mid(1), mid(1));
  await until('the street is held', () => slotOf('1,1') !== undefined);
  const street = slotOf('1,1')!;
  // The street's slot now carries load and the other carries none: an interior asked about with
  // no door known went to the idle slot as a cluster of its own, and stayed there.
  a.sendCellChange('Test Tradehouse', 100, 100, 0);
  await until('the room is held', () => slotOf('Test Tradehouse') !== undefined);
  assert.equal(slotOf('Test Tradehouse'), street, 'the room belongs to its door\'s cluster: no peer boundary at the door');
  const other = peers[street === 'c0' ? 1 : 0]!;
  assert.ok(!other.inbox.events.some((e) => e.name === 'ActorAuthorityGrant'), 'the other slot was granted nothing');
  // And back out: the same peer throughout.
  a.sendCellChange('1,1', mid(1), mid(1), 0);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(slotOf('1,1'), street);
  assert.ok(server.world.holderOf('1,1') !== undefined);
});

test('on the wire: a peer\'s own avatar standing in another slot\'s cell neither takes it nor inherits it', async (t) => {
  const { server, peers, join, slotOf } = await clusterWorld(t, 2, { failoverGraceSec: 4 });
  await join('Townie', '1,1', mid(1), mid(1));
  await until('the town is held', () => slotOf('1,1') !== undefined && slotOf('2,2') !== undefined);
  const owner = slotOf('1,1')!;
  const mine = peers[owner === 'c0' ? 0 : 1]!, other = peers[owner === 'c0' ? 1 : 0]!;
  // The other engine's dummy boots where the players are ([simPeer] startCell) and wanders into
  // a cell of the same cluster that nobody holds yet: 3,3 is outside the 3x3 around 1,1.
  other.sendCellChange('3,3', mid(3), mid(3), 0);
  other.sendCellChange('1,1', mid(1), mid(1), 0);
  await server.world.drain();
  await new Promise((r) => setTimeout(r, 300));
  await server.world.drain();
  assert.equal(server.world.holderOf('3,3'), undefined, 'a dormant cell of another slot is not taken by standing in it');
  assert.equal(server.world.holderOf('1,1'), mine.playerId);
  assert.ok(!other.inbox.events.some((e) => e.name === 'ActorAuthorityGrant'), 'the visiting peer was granted nothing');
  // The owner dies. For the failover grace the cell is unheld, never handed to the visitor by
  // seniority; then the surviving slot takes the whole cluster as its owner.
  mine.close();
  await until('the dead peer released the town', () => server.world.holderOf('1,1') !== mine.playerId);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(server.world.holderOf('1,1'), undefined, 'not inherited by the peer that merely stood there');
  await until('failover', () => server.world.holderOf('1,1') === other.playerId, 15_000);
  assert.equal(server.world.holderOf('2,2'), other.playerId, 'the cluster moved as a whole, by the map');
});

test('on the wire: a revive or respawn stands the avatar up on every peer, not only the cell\'s', async (t) => {
  const { server, peers, join, slotOf } = await clusterWorld(t, 2);
  const p = await join('Fallen', '1,1', mid(1), mid(1));
  await until('held', () => slotOf('1,1') !== undefined);
  // PlayerDowned reaches every peer (each lays its body of the player down)...
  server.api.sendEvent(p.playerId!, 'PlayerResurrect', { cellKey: '1,1', x: mid(1), y: mid(1), z: 0, restoreHp: true });
  // ...so the stand-up must too: the peer that does not hold 1,1 kept a corpse otherwise.
  for (const peer of peers) {
    const ev = (await peer.waitEvent('AvatarResurrect', undefined, 5_000)).value as { id: number; cellKey: string };
    assert.equal(ev.id, p.playerId);
    assert.equal(ev.cellKey, '1,1');
  }
});

test('on the wire: the peer that becomes a player\'s canonical peer is handed the character with its bars', async (t) => {
  const { server, peers, join, slotOf } = await clusterWorld(t, 2);
  // Two players far apart: one cluster each (least loaded), so each slot has ground of its own.
  const a = await join('Walker', '1,1', mid(1), mid(1));
  await until('a held', () => slotOf('1,1') !== undefined);
  const b = await join('Anchor', '21,21', mid(21), mid(21));
  await until('b held', () => slotOf('21,21') !== undefined);
  assert.notEqual(slotOf('1,1'), slotOf('21,21'), 'two slots, two clusters');
  const from = peers[slotOf('1,1') === 'c0' ? 0 : 1]!, to = peers[slotOf('1,1') === 'c0' ? 1 : 0]!;
  type Doc = { id: number; handover?: boolean; stats?: { dynamic?: { hp?: { c?: number; b: number } } }; inventory?: { id: string; n: number }[] };
  const docsFor = (peer: TestClient): Doc[] => peer.inbox.events.filter((e) => e.name === 'AvatarState'
    && (e.value as Doc).id === a.playerId).map((e) => e.value as Doc);
  // The character as it is an hour into the session: hurt, on the peer that holds their cell.
  server.playerStore.update(server.roster.get(a.playerId!)!.charId, (doc) => {
    doc.stats = { ...doc.stats, dynamic: { hp: { c: 20, b: 80 }, mp: { c: 5, b: 50 }, ft: { c: 60, b: 100 } } };
    doc.inventory = [{ id: 'iron_longsword', n: 1 }];
  });
  from.inbox.events.length = 0; to.inbox.events.length = 0;
  // They travel to the other slot's ground (a boat, a recall): its peer is now the canonical one.
  a.sendCellChange('21,21', mid(21), mid(21), 0);
  await until('the new canonical peer gets the character', () => docsFor(to).some((d) => d.handover === true));
  const doc = docsFor(to).find((d) => d.handover === true)!;
  assert.equal(doc.stats?.dynamic?.hp?.c, 20, 'with the bars the previous peer last reported, not base-only');
  assert.ok(doc.inventory?.some((i) => i.id === 'iron_longsword'), 'and what they carry now');
  assert.ok(to.inbox.events.some((e) => e.name === 'AvatarPhase' && (e.value as { id: number }).id === a.playerId), 'and their phase tag');
  assert.equal(docsFor(from).filter((d) => d.handover === true).length, 0, 'the peer left behind is told nothing');
  // Standing still: no second handover.
  to.inbox.events.length = 0;
  b.sendCellChange('21,21', mid(21) + 10, mid(21), 0);
  await new Promise((r) => setTimeout(r, 2_500)); // a periodic pass too
  assert.equal(docsFor(to).length, 0, 'sent on the change only');
  // And back: the first peer is canonical again and is handed the character in its turn.
  a.sendCellChange('1,1', mid(1), mid(1), 0);
  await until('handed back', () => docsFor(from).some((d) => d.handover === true));
});

test('on the wire: the world\'s new-game scripts run on one peer only, and the staff overview lists every slot and spare', async (t) => {
  const TOKEN = 'dash-token-cluster-0123456789';
  const { server, peers, join, slotOf, spawned } = await clusterWorld(t, 3, { spares: 1 }, { admin: { dashboardToken: TOKEN } });
  // Startup / MarkTRStartScript / BMStartUpScript set the base world once (core/worldsetup.ts):
  // three engines joining must not each be told to run them.
  await new Promise((r) => setTimeout(r, 300));
  const started = peers.map((p) => p.inbox.events.filter((e) => e.name === 'ScriptStart').map((e) => (e.value as { script: string }).script));
  assert.deepEqual(started[0], ['startup', 'marktrstartscript', 'bmstartupscript'], 'the first peer in runs them');
  assert.deepEqual(started.slice(1), [[], []], 'the others never do');
  await join('Seen', '1,1', mid(1), mid(1));
  await until('held', () => slotOf('1,1') !== undefined);
  await until('the spare is asked for', () => spawned.includes('spare'));
  const res = await fetch(`http://127.0.0.1:${server.port}/admin/api/overview`, { headers: { authorization: `Bearer ${TOKEN}` } });
  assert.equal(res.status, 200);
  const o = await res.json() as {
    players: { name: string; region: string | null }[];
    peers: { region: string; running: boolean; holderId: number | null; heldCells: number; spare?: boolean }[];
    cluster: { slots: { slot: string; live: boolean; clusters: number }[] } | null;
  };
  assert.deepEqual(o.peers.map((r) => r.region), ['c0', 'c1', 'c2', 'spare'], 'one row per slot, then the spares');
  for (const [i, peer] of peers.entries()) assert.equal(o.peers[i]!.holderId, peer.playerId, `c${i} names its connected engine`);
  assert.equal(o.peers[3]!.spare, true);
  const owner = slotOf('1,1')!;
  assert.equal(o.peers.find((r) => r.region === owner)!.heldCells, 9, 'the 3x3 is counted on the slot that holds it');
  assert.equal(o.peers.filter((r) => !r.spare && r.region !== owner).reduce((n, r) => n + r.heldCells, 0), 0, 'and on no other: one holder per cell');
  assert.equal(o.players.find((p) => p.name === 'Seen')?.region, owner, 'a player\'s row names the slot that simulates them');
  assert.deepEqual(o.cluster?.slots.map((x) => x.live), [true, true, true]);
  assert.equal(o.cluster!.slots.reduce((n, x) => n + x.clusters, 0) >= 1, true);
});

// ------------------------------------------------------------------- cluster OFF (the default)
// OT3-697: the live world runs ONE sim peer. Everything the cluster review added on shared paths
// (the door learned on the cell change, the authority filter, the avatar handover, the revive to
// every peer, the per-peer refresh, the valve's per-slot judgement) must leave that world exactly
// as it was. These pin it.

test('cluster off: a written-but-disabled block changes nothing (capacity, remote peer keys)', () => {
  const dir = tmpDataDir();
  const block = { enabled: false, peers: 5, spares: 1, rebalanceSec: 60, imbalance: 2, moveCooldownSec: 300 };
  const off = loadConfig(dir, { server: { maxPlayers: 100 }, simPeer: { cluster: block as never } });
  assert.equal(off.simPeer.cluster?.enabled, false);
  assert.equal(off.server.maxPlayers, 100, 'the head cap is maxPlayers');
  // measuredCapacityPerRegion counts the slots only while the cluster is ON.
  const measured = { maxPlayers: 100, measuredCapacityPerRegion: 20 };
  assert.equal(loadConfig(dir, { server: measured, simPeer: { cluster: block as never } }).server.maxPlayers, 20, 'one peer: 20 x 1');
  assert.equal(loadConfig(dir, { server: measured, simPeer: { cluster: { ...block, enabled: true } as never } }).server.maxPlayers, 100, 'on: 20 x 5');
  // A remote peer may only be bound to a key this world runs: 'world' with the cluster off.
  const remote = [{ key: 'c1', account: 'peer-east-1', tokenSha256: 'a'.repeat(64) }];
  assert.throws(() => loadConfig(dir, { simPeer: { cluster: block as never, remotePeers: remote as never } }), /peer keys \(world\)/);
});

test('on the wire, cluster off: one world peer; no handover, no authority filter, nothing sent to another engine', async (t) => {
  const PASS = 'peer-secret-cluster-off';
  const spawned: string[] = [];
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } },
    simPeerSpawner: (key) => { spawned.push(key); return fakeChild(); } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  server.config.simPeer.binary = '/bin/true';
  await until('the world peer spawned', () => spawned.includes('world'));
  const peer = await TestClient.simPeer(server.port, PASS, 'simpeer-world');
  t.after(() => peer.close());
  // An engine the supervisor did not start (the harness pre-starts one; an operator may): it is
  // not the world's peer while the supervisor's is in, before the cluster commits and after.
  const extra = await TestClient.simPeer(server.port, PASS, 'simpeer-extra');
  t.after(() => extra.close());
  assert.equal(server.world.peerMayHold, undefined, 'one peer owns the whole world: no per-cell filter');
  const handoversBefore = metrics.avatarHandovers.get() ?? 0;
  const p = await TestClient.connect(server.port);
  t.after(() => p.close());
  p.playerId = (await p.joinAsNew('Solo'))['playerId'] as number;
  await p.waitEvent('PlayerList');
  p.sendCellChange('1,1', mid(1), mid(1), 0);
  await until('the 3x3 is held by the world peer', () => ring(1, 1).every((c) => server.world.holderOf(c) === peer.playerId));
  type Doc = { id: number; handover?: boolean; inventory?: { id: string; n: number }[] };
  const docs = (c: TestClient): Doc[] => c.inbox.events.filter((e) => e.name === 'AvatarState' && (e.value as Doc).id === p.playerId).map((e) => e.value as Doc);
  // A mid-session change goes to the one peer, as before.
  p.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }] });
  await until('the world peer has the sword', () => docs(peer).some((d) => d.inventory?.some((i) => i.id === 'iron_longsword') === true));
  // A revive stands the body up on the world peer (allPeers is [the world peer]).
  server.api.sendEvent(p.playerId, 'PlayerResurrect', { cellKey: '1,1', x: mid(1), y: mid(1), z: 0, restoreHp: true });
  await peer.waitEvent('AvatarResurrect', (v) => (v as { id: number }).id === p.playerId, 5_000);
  // Far across the map, into a room and back out: the same peer holds everything.
  p.sendCellChange('21,21', mid(21), mid(21), 0);
  await until('the far 3x3 is held', () => server.world.holderOf('21,21') === peer.playerId);
  p.sendCellChange('Test Tradehouse', 100, 100, 0);
  await until('the room is held', () => server.world.holderOf('Test Tradehouse') === peer.playerId);
  p.sendCellChange('21,21', mid(21), mid(21), 0);
  await new Promise((r) => setTimeout(r, 2_500)); // a periodic pass too
  assert.equal(server.world.holderOf('21,21'), peer.playerId);
  assert.equal(docs(peer).filter((d) => d.handover === true).length, 0, 'never a handover with one peer');
  assert.equal((metrics.avatarHandovers.get() ?? 0) - handoversBefore, 0);
  for (const name of ['AvatarState', 'AvatarResurrect', 'ActorAuthorityGrant', 'SimPrepare', 'SimFreeze']) {
    assert.equal(extra.inbox.events.filter((e) => e.name === name).length, 0, `the other engine is sent no ${name}`);
  }
  assert.equal(peer.inbox.events.filter((e) => e.name === 'SimPrepare' || e.name === 'SimFreeze').length, 0, 'no cluster handover messages');
  assert.deepEqual(spawned, ['world'], 'one engine started: no slot, no spare');
});

// Finding 861: the players of a dead peer were told that their world stands still. When another peer took their
// cells no peer joined, and only a peer's join said that it runs again: the banner stayed until they relogged.
test('on the wire: players told that the world stands still are told when another peer has taken their cells (finding 861)', async (t) => {
  const { server, peers, join, slotOf } = await clusterWorld(t, 2, { failoverGraceSec: 0.5 });
  const a = await join('Stayer', '1,1', mid(1), mid(1));
  await until('somebody simulates the player\'s cell', () => slotOf('1,1') !== undefined);
  const dead = slotOf('1,1') === 'c0' ? 0 : 1;
  const told = (): boolean[] => a.inbox.events.filter((e) => e.name === 'SimReady').map((e) => (e.value as { ready: boolean }).ready);
  await new Promise((r) => setTimeout(r, 300));
  const before = told().length;
  peers[dead]!.close();
  await until('the player hears that it stopped', () => told().at(-1) === false && told().length > before);
  await until('the other peer holds the cell', () => server.world.holderOf('1,1') === peers[1 - dead]!.playerId);
  await until('the player hears that it runs again', () => told().at(-1) === true, 5_000);
  assert.deepEqual(told().slice(before), [false, true], 'each once');
});
