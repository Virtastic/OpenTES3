// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2930: a Bargain Restore Health gives one point a second. The page says what a bar gained in tenths (`d`), and a gain of
// half a point or less was taken for rounding and thrown away here, so a slow healing reached the record and the body in part.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
type Bars = { hp?: { c?: number; g?: number }; mp?: { c?: number; g?: number } };

test('finding 2930: healing in small pieces is taken in full, and no more than was said', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew('Runner'))['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  let seq = 0;
  a.sendInput({ move: 0 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 0 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, hp: { c: 15, b: 52 }, mp: { c: 10, b: 50 }, ft: { c: 80, b: 100 } }] });
  await a.waitEvent('SelfStats', (v) => (v as Bars)?.hp?.c === 15);

  const body = { hp: 15, mp: 10 }; // the simulator's body: it adds what it is told
  const settle = async () => {
    await new Promise((r) => setTimeout(r, 300));
    for (const e of peer.inbox.events) if (e.name === 'AvatarRestore') for (const k of ['hp', 'mp'] as const) body[k] += (e.value as Bars)[k]?.g ?? 0;
    peer.inbox.events.length = 0;
  };
  peer.inbox.events.length = 0;
  for (let i = 0; i < 10; i++) a.sendEvent('PlayerStatsDynamic', { hp: { c: 16, b: 52, d: 0.5 }, mp: { c: 10, b: 50, d: 0.3 } });
  await settle();
  assert.ok(Math.abs(body.hp - 20) < 0.05, `ten times half a point of health: ${body.hp} of 20`);
  assert.ok(Math.abs(body.mp - 13) < 0.05, `ten times 0.3 magicka: ${body.mp} of 13`);

  // Nothing said, nothing given: a bar without a change, a loss of health, a bar that is full.
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 52, b: 52, d: 0 } });
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 52, b: 52, d: -0.4 } });
  await settle();
  assert.ok(Math.abs(body.hp - 20) < 0.05, `no gain said, none taken: ${body.hp}`);
  for (let i = 0; i < 400; i++) a.sendEvent('PlayerStatsDynamic', { hp: { c: 52, b: 52, d: 0.5 } });
  await settle();
  assert.ok(body.hp <= 52.05, `never past the maximum: ${body.hp}`);
});
