// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 551: AN EMPTY WORLD TOLD ITS ONLY PLAYER IT WAS BUSY. The admission valve reads
// the sim peer's speed off the gaps between its actor frames. While nobody is in the world the
// peer streams nothing, and that pause was counted as one very slow frame. Live, 2026-12-11: one
// player left for 8 s, came back for 9 s, left again, and the next login was refused ("the world is
// busy right now", sim/real 0.794, 0 cells held) six times in a row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PeerLoad } from '../src/peers/peerload';
import { SimAdmission, SIM_ADMIT_DEFAULTS } from '../src/core/simadmit';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const FLOOR = 0.9; // deploy/config.playtest.example.toml admitMinSimReal
const stream = (pl: PeerLoad, from: number, ms: number, step = 50): number => {
  let t = from;
  for (; t < from + ms; t += step) pl.noteBatch('world', t, 5);
  return t;
};
const entry = (pl: PeerLoad, now: number, heldCells: number) => {
  const r = pl.recent('world', now, SIM_ADMIT_DEFAULTS.windowMs);
  return new SimAdmission({ ...SIM_ADMIT_DEFAULTS, minSimReal: FLOOR }).admit({
    cellKey: '-3,-2', held: false, rank: 0, region: 'world',
    loads: [{ region: 'world', heldCells, ...(r ? { recent: { frames: r.frames, simReal: r.simReal } } : {}) }],
  });
};

test('the live case: a pause while nobody was in the world is not a slow frame', () => {
  const pl = new PeerLoad();
  let t = stream(pl, 0, 60_000);      // playing, at full speed
  t = stream(pl, t + 8_500, 7_500);   // away 8.5 s, back for 7.5 s
  assert.deepEqual(entry(pl, t + 5_000, 0), { ok: true }, 'the next login');
  assert.deepEqual(entry(pl, t + 5_000, 9), { ok: true }, 'and a friend entering beside a player');
});

test('a pause the server knows to be an empty peer is not one either, however short', () => {
  const pl = new PeerLoad();
  let t = stream(pl, 0, 60_000);
  pl.idle('world');
  t = stream(pl, t + 3_000, 7_500);
  assert.deepEqual(entry(pl, t, 9), { ok: true });
});

test('a peer that holds nothing is not busy by its speed; one that is slow under load still is', () => {
  const slow = new PeerLoad();
  const t = stream(slow, 0, 60_000, 82); // the capacity soak's spread30: sim/real 0.61
  assert.equal(entry(slow, t, 162).ok, false, 'the valve itself still works');
  assert.deepEqual(entry(slow, t + 1_000, 0), { ok: true }, 'everybody left');
  const crawling = new PeerLoad();
  const u = stream(crawling, 0, 60_000, 250);
  assert.equal(entry(crawling, u, 252).ok, false);
});

test('on the wire: after an empty spell a friend can still enter another area', async (t) => {
  const PASS = 'peer-secret-empty';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 }, simPeer: { admitMinSimReal: FLOOR } } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  let beat = true;
  const pump = setInterval(() => { if (beat) peer.sendActorMoveBatch(1, []); }, 45);
  t.after(() => clearInterval(pump));
  const until = async (pred: () => boolean, what: string) => {
    for (const end = Date.now() + 15_000; !pred();) {
      if (Date.now() > end) assert.fail(what);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  const enter = async (name: string, x: number) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(`${x},0`, x * 8192 + 4096, 4096, 0);
    return c;
  };
  const first = await enter('Pioneer', 5);
  await until(() => server.world.peerHolds?.('5,0') === true, 'the first area was never held');
  first.close();
  await until(() => server.world.peerHolds?.('5,0') !== true, 'the area was never released');
  beat = false; // the peer holds nothing: it streams nothing
  await new Promise((r) => setTimeout(r, 3_500));
  await enter('Returner', 5);
  await until(() => server.world.peerHolds?.('5,0') === true, 'the area was never held again');
  beat = true;
  await new Promise((r) => setTimeout(r, 1_200));
  const friend = await enter('Friend', 30);
  await new Promise((r) => setTimeout(r, 600));
  assert.ok(!friend.inbox.json.some((m) => m.t === 'SessionDisconnect'), 'the friend was told the world is busy');
});
