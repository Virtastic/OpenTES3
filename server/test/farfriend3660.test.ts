// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3660: a friend past the mid radius (8,192 units, 117 m) stood still on the page and hopped 2,048 units at a time: the
// server said where they are once a second. Now the party's poses come at the mid rate as far as they are in view, and the
// welcome says so, or the page would walk by poses that do not come. Who is walked: wasm-build/lua-tests/otherplayers.lua.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveBroadcaster, interestFromLimits } from '../src/core/movement';
import type { Player, Roster } from '../src/core/players';
import { unpackEnvelope } from '../src/proto/envelope';
import { MOVE_PAYLOAD_BYTES, unpackMoveBatch } from '../src/proto/movement';
import { loadConfig } from '../src/config';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const limits = () => loadConfig(tmpDataDir()).limits;

/** `n` people run at `far` units from the first one for `ticks` ticks; `party` are the first one's. What the first one is sent. */
function sent(n: number, far: number, party: number[], ticks: number, on: boolean, system = false) {
  const got = new Map<number, number>();
  let bytes = 0, frames = 0, asked = 0;
  const mk = (id: number, x: number): Player => ({
    id, name: `p${id}`, accountKey: `p${id}`, rank: 0, inWorld: true, cellKey: '0,0', moveSeq: 0, poseVersion: 1, ...(id === 1 && system ? { system: true } : {}),
    pose: { x, y: 0, z: 0, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 },
    peer: { sendEvent: () => {}, sendBinary: () => true, disconnect: () => {}, sendBinaryFrame: (_t: number, f: Buffer) => {
      if (id !== 1) return true;
      frames++; bytes += f.length;
      for (const e of unpackMoveBatch(unpackEnvelope(f).payload)) got.set(e.id, (got.get(e.id) ?? 0) + 1);
      return true;
    } },
  }) as unknown as Player;
  const all = [mk(1, 0), ...Array.from({ length: n }, (_, i) => mk(i + 2, far))];
  const roster = { inWorld: () => all, get: (id: number) => all.find((p) => p.id === id) } as unknown as Roster;
  const mates = new Set(party.map((id) => `p${id}`));
  const b = new MoveBroadcaster(roster, 66, { ...interestFromLimits({ ...limits(), lodPartyMid: on, maxVisiblePlayers: 0 }) }, undefined, undefined,
    (r) => { asked++; return r.id === 1 ? mates : undefined; });
  b.tick(); // the first sighting is always sent
  got.clear(); bytes = frames = asked = 0;
  for (let t = 0; t < ticks; t++) {
    for (const p of all) if (p.id !== 1) { p.pose = { ...p.pose!, y: p.pose!.y + 30 }; p.poseVersion++; }
    b.tick();
  }
  return { got, bytes, frames, asked };
}

test('past the mid radius a party member is sent five times a second, a stranger once', () => {
  const on = sent(3, 9000, [2], 150, true), off = sent(3, 9000, [2], 150, false); // 150 ticks: ten seconds
  assert.equal(on.got.get(2), 50);
  assert.equal(on.got.get(3), 10);
  assert.equal(on.got.get(4), 10);
  assert.deepEqual([2, 3, 4].map((id) => off.got.get(id)), [10, 10, 10], 'the switch back');
  assert.ok(on.asked > 0 && on.asked <= 3 * 150 / 3, `each ask builds a set: ${on.asked} for three people in 150 ticks`);
  assert.equal(off.asked, 0);
});

test('nearer than that nothing changes, and nobody is asked for their party', () => {
  for (const far of [3000, 8000]) {
    const on = sent(3, far, [2], 30, true), off = sent(3, far, [2], 30, false);
    assert.deepEqual([...on.got], [...off.got], `at ${far}`);
    assert.equal(on.asked, 0, `at ${far}`);
  }
  assert.equal(sent(2, 9000, [2], 150, true, true).got.get(2), 10, 'the simulator has no party');
});

test('what it costs: 20 and 128 in sight, five of them the party, all of them running past the mid radius', () => {
  for (const n of [20, 127]) { // 128 people are 127 others
    const on = sent(n, 9000, [2, 3, 4, 5, 6], 150, true), off = sent(n, 9000, [2, 3, 4, 5, 6], 150, false);
    const more = (on.bytes - off.bytes) / 10, entries = 5 * 4 * (2 + MOVE_PAYLOAD_BYTES);
    console.log(`farfriend: ${n + 1} people: ${off.bytes / 10} -> ${on.bytes / 10} bytes a second to one page, ${off.frames / 10} -> ${on.frames / 10} messages`);
    assert.ok(more >= entries && more <= entries + 15 * 16, `${more} bytes a second more; the poses alone are ${entries}`);
  }
});

test('it is on by itself, and the welcome says so; switched off, the welcome is as it was', async (t) => {
  assert.equal(limits().lodPartyMid, true);
  for (const on of [true, false]) {
    const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { login: { allowHarnessAuth: true }, ...(on ? {} : { limits: { lodPartyMid: false } as never }) } });
    t.after(() => server.close());
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { welcome } = await c.joinAsNew('Farfriend', 'hunter22');
    const flags = welcome['flags'] as Record<string, unknown>;
    assert.equal(flags['lodPartyMid'], on ? true : undefined);
    assert.equal(flags['lodMidRadius'], 8192);
  }
});
