// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278 (false-positives F4/F5/F8): a network stall is not a cheat. Synthetic stalled streams:
// a sprint with speed gear that arrives as one burst after a 2 s stall is ONE long move and is
// accepted; a warp is still refused; an Icarian-Flight-class vertical take-off passes; a backlog
// of events after a stall does not kick; a sustained flood still does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { SustainedBucket } from '../src/net/ratelimit';
import { TestClient, tmpDataDir } from './helpers';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function world(t: { after(fn: () => unknown): void }) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { clientAuthority: true, maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId } = await c.joinAsNew('Sprinter');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
  return { server, c, me: () => server.roster.get(playerId)! };
}

test('a burst after a 2 s stall at Blinding Speed run (1238 u/s) is one long move, not a teleport', async (t) => {
  const { c, me } = await world(t);
  let x = 0;
  for (let i = 0; i < 6; i++) { c.sendMove({ x }); x += 82; await sleep(66); }
  await sleep(2_000); // the stall: nothing arrives
  const corrections = c.inbox.stateBatches.length;
  for (let i = 0; i < 30; i++) { x += 82; c.sendMove({ x }); } // 2 s of 15 Hz frames at once: 2,460 u
  await sleep(150);
  for (let i = 0; i < 3; i++) { x += 82; c.sendMove({ x }); await sleep(66); }
  await sleep(150);
  assert.equal(c.inbox.stateBatches.length, corrections, 'rubber-banded after the stall');
  assert.equal(Math.round(me().pose!.x), x, 'the server pose did not follow the burst');
});

test('a warp is still refused, a burst does not launder it', async (t) => {
  const { c, me } = await world(t);
  c.sendMove({ x: 0 });
  await sleep(300);
  for (let i = 1; i <= 10; i++) c.sendMove({ x: 6_000 * i }); // 60,000 u in one burst
  await sleep(300);
  assert.ok(me().pose!.x < 10_000, `the warp landed: ${me().pose!.x}`);
});

test('an Icarian Flight take-off (~9,000 u/s straight up) passes', async (t) => {
  const { c, me } = await world(t);
  c.sendMove({ x: 0, z: 0 });
  await sleep(250);
  let z = 0;
  for (let i = 0; i < 6; i++) { z += 9_500 * 0.25; c.sendMove({ x: 0, z }); await sleep(250); }
  await sleep(100);
  assert.equal(Math.round(me().pose!.z), Math.round(z));
});

test('the message bucket: a post-stall backlog is handled, only a sustained overrun kicks', () => {
  const b = new SustainedBucket(60, 300, 3_000);
  let t0 = 1_000_000;
  for (let i = 0; i < 300; i++) assert.equal(b.take(1, t0), 'ok');
  for (let i = 0; i < 50; i++) assert.notEqual(b.take(1, t0), 'kick', 'a single burst kicked');
  // ...sustained over the rate for 3 s: kicked.
  let v: string = 'ok';
  for (let ms = 0; ms <= 3_100 && v !== 'kick'; ms += 10) { t0 += 10; v = b.take(2, t0); }
  assert.equal(v, 'kick');
});

test('an honest 5 s stall of combat events (12/s) does not disconnect', async (t) => {
  const { c } = await world(t);
  for (let i = 0; i < 120; i++) c.sendEvent('PlayerLevel', { level: 1 });
  await sleep(500);
  assert.equal(c.isClosed, false, `kicked: ${c.closeInfo}`);
});
