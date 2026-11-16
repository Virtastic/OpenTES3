// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-525: the movement tick's rewrite (shared per-cell candidate lists, an allocation-free
// display cap with a native sort, one-allocation batch frames, a remembered exterior parse in
// relayNow) sends exactly what the tick sent before it (test/fixtures/movement-ref.ts): two
// identical worlds, one per implementation, are driven through the same random play (moves,
// cell changes among exteriors and an interior, joins, leaves, parties, a sim peer, peer-authored
// poses, jump edges, shed sends, on-arrival relays and ticks) and every frame and event each
// player receives is compared, in order, at every step (sequence numbers aside: they come from
// one global counter both worlds draw from).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Roster, type Peer, type Player } from '../src/core/players';
import { MoveBroadcaster, type InterestSettings } from '../src/core/movement';
import type { PlayerPose } from '../src/proto/movement';
import { RefMoveBroadcaster } from './fixtures/movement-ref';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Side {
  roster: Roster;
  b: { tick(): void; relayNow(p: Player): void; pairsExamined: number; crowdDeferred: number; relayExamined: number };
  logs: Map<number, string[]>;
  byName: Map<string, Player>;
}

const CELLS = ['0,0', '1,0', '0,1', '1,1', '2,1', '3,3', '2,3', '1,3', 'Balmora, Guild of Mages'];
const CELL = 8192;

function settings(cap: number, crowd = 4): InterestSettings {
  return {
    cull: true, enterR2: 6000 ** 2, exitR2: 7000 ** 2, minPeers: 3, maxVisible: cap,
    nearR2: 4000 ** 2, midR2: 5500 ** 2, nearStride: 1, midStride: 3, farStride: 15,
    relayCrowd: crowd, actorCullR2: Infinity,
  };
}

function run(seed: number, steps: number, cap: number, crowd = 4): void {
  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const party = new Map<string, Set<string>>();
    const partyOf = (r: Player): ReadonlySet<string> | undefined => party.get(r.accountKey);
    const mk = (ref: boolean): Side => {
      const roster = new Roster();
      const logs = new Map<number, string[]>();
      const b = ref ? new RefMoveBroadcaster(roster, 66, settings(cap, crowd), partyOf) : new MoveBroadcaster(roster, 66, settings(cap, crowd), partyOf);
      return { roster, b, logs, byName: new Map() };
    };
    const A = mk(true), B = mk(false);
    const sides = [A, B];
    const r = rng(seed);
    const peerFor = (side: Side, name: string, idSeed: number): Peer => {
      const shed = rng(idSeed * 7919 + seed); // the same send decisions on both sides, call by call
      const log = (s: string): void => {
        const p = side.byName.get(name)!;
        let l = side.logs.get(p.id);
        if (!l) side.logs.set(p.id, (l = []));
        l.push(s);
      };
      return {
        sendEvent: (n, body) => log(`E ${n} ${JSON.stringify(body)}`),
        sendBinary: () => true,
        sendBinaryFrame: (type, frame) => {
          const ok = shed() > 0.1;
          const f = Buffer.from(frame);
          f.writeUInt32LE(0, 2); // the global seq
          log(`F ${type} ${ok ? 'ok' : 'shed'} ${f.toString('hex')}`);
          return ok;
        },
        disconnect: () => undefined,
      };
    };
    let joined = 0;
    const live: string[] = [];
    const join = (system: boolean): void => {
      const name = `${system ? 'Peer' : 'P'}${joined++}`;
      const cell = CELLS[Math.floor(r() * CELLS.length)]!;
      const k = joined;
      for (const s of sides) {
        const p = s.roster.addAuthed(name, name.toLowerCase(), 0, peerFor(s, name, k));
        s.byName.set(name, p);
        if (system) p.system = true;
        s.roster.joinWorld(p);
        p.cellKey = cell; // the same cell on both sides
      }
      live.push(name);
    };
    const forBoth = (name: string, fn: (p: Player) => void): void => { for (const s of sides) fn(s.byName.get(name)!); };
    const poseIn = (cell: string): PlayerPose => {
      const m = /^(-?\d+),(-?\d+)$/.exec(cell);
      const bx = m ? Number(m[1]) * CELL : 0, by = m ? Number(m[2]) * CELL : 0;
      // float32 values, as poses arrive on the wire; a few exact repeats make distance ties
      const q = (v: number): number => Math.fround(r() < 0.15 ? Math.round(v / 1024) * 1024 : v);
      return { x: q(bx + r() * CELL), y: q(by + r() * CELL), z: q(r() * 200), yaw: Math.floor(r() * 65536), pitch: Math.floor(r() * 256),
        flags: r() < 0.1 ? 4 : r() < 0.1 ? 8 : 1, animVel: Math.floor(r() * 256), counter: Math.floor(r() * 256) };
    };
    for (let i = 0; i < 26; i++) join(false);
    join(true);
    for (let step = 0; step < steps; step++) {
      now += 20 + Math.floor(r() * 60);
      const roll = r();
      if (roll < 0.03 && live.length < 40) join(false);
      else if (roll < 0.05 && live.length > 10) {
        const i = Math.floor(r() * live.length);
        const name = live[i]!;
        if (!name.startsWith('Peer')) { for (const s of sides) s.roster.remove(s.byName.get(name)!); live.splice(i, 1); }
      } else if (roll < 0.08) {
        // a party forms or changes: 2-5 random players
        const members = new Set<string>();
        const k = 2 + Math.floor(r() * 4);
        for (let j = 0; j < k; j++) members.add(live[Math.floor(r() * live.length)]!.toLowerCase());
        for (const m of members) party.set(m, members);
      } else if (roll < 0.09) party.clear();
      // moves: some players get a new pose (client) or a peer-authored one, some change cell
      const movers = Math.floor(r() * live.length);
      for (let j = 0; j < movers; j++) {
        const name = live[Math.floor(r() * live.length)]!;
        const kind = r();
        let cell: string | undefined = A.byName.get(name)!.cellKey ?? CELLS[0]!;
        if (kind < 0.08) cell = CELLS[Math.floor(r() * CELLS.length)]!;
        if (kind < 0.02) cell = undefined;
        const pose = cell === undefined ? undefined : poseIn(cell);
        const peerAuthored = r() < 0.2;
        const seq = Math.floor(r() * 1000);
        const relay = r() < 0.7;
        forBoth(name, (p) => {
          p.cellKey = cell;
          if (pose) {
            p.pose = { ...pose };
            p.poseVersion++;
            if (peerAuthored) { p.peerPoseAt = now; p.lastInputSeq = seq; p.statePose = { ...pose }; }
          }
        });
        if (relay) for (const s of sides) s.b.relayNow(s.byName.get(name)!);
      }
      if (r() < 0.02) forBoth(live[Math.floor(r() * live.length)]!, (p) => { p.inChargen = !p.inChargen; });
      if (r() < 0.7) for (const s of sides) s.b.tick();
      assert.equal(B.b.pairsExamined, A.b.pairsExamined, `pairs, step ${step}`);
      assert.equal(B.b.crowdDeferred, A.b.crowdDeferred, `crowd deferrals, step ${step}`);
      assert.ok(B.b.relayExamined <= A.b.relayExamined, `relay visits, step ${step}`); // near watchers only
      for (const name of live) {
        const id = A.byName.get(name)!.id;
        assert.equal(B.byName.get(name)!.id, id);
        const la = A.logs.get(id) ?? [], lb = B.logs.get(id) ?? [];
        assert.equal(lb.length, la.length, `${name}: messages at step ${step}`);
        for (let k = 0; k < la.length; k++) assert.equal(lb[k], la[k], `${name}: message ${k} at step ${step}`);
        A.logs.set(id, []); B.logs.set(id, []);
      }
    }
  } finally {
    Date.now = realNow;
  }
}

test('the movement tick sends what it sent before OT3-525, frame for frame (display cap biting)', () => {
  for (const seed of [1, 2, 3]) run(seed, 400, 6);
});

test('the movement tick sends what it sent before OT3-525, frame for frame (no display cap, a wide cap)', () => {
  run(11, 300, 0);
  run(12, 300, 40);
});

test('the on-arrival relay sends what it sent before OT3-525 (no crowd rule: every near watcher, cell changes between ticks)', () => {
  for (const seed of [21, 22]) run(seed, 400, 6, 0);
});
