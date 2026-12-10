// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 382: A FRIEND KNOCKED DOWN IS SEEN LYING DOWN. The peer's report carried the
// knockdown (`kd`) only to the owner (SelfStats: hold still); observers' PlayerStatsDynamic had
// none, so a friend floored by a blow (fatigue left) stood upright on every other screen while
// the owner lay on the floor. The report now carries `kdb` (the body's own knockdown, not the
// paralysis `kd` also covers) and the relay hands it on as `kd`; global.lua lays the copy down.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const PEER_PASS = 'peer-secret-1';
const bars = (hp: number) => ({ hp: { c: hp, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } });

async function world(t: { after(fn: () => unknown): void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew('Floored'))['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Watcher');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  return { peer, a, b };
}

test('finding 382: a knocked-down body reaches observers as PlayerStatsDynamic.kd', async (t) => {
  const { peer, a, b } = await world(t);
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', {
    entries: [{ id: a.playerId, ...bars(41), kd: true, kdb: true }],
  }), 100);
  t.after(() => clearInterval(reporter));
  const seen = await b.waitEvent('PlayerStatsDynamic',
    (v) => (v as { id?: number; hp?: { c?: number } })?.id === a.playerId && (v as { hp?: { c?: number } }).hp?.c === 41);
  assert.equal((seen as { value?: { kd?: unknown } }).value?.kd, true, 'the watcher was not told the friend is down');
});

test('finding 382: a paralysed (standing) body is not laid down on observers', async (t) => {
  const { peer, a, b } = await world(t);
  const reporter = setInterval(() => peer.sendEvent('AvatarStatsBatch', {
    entries: [{ id: a.playerId, ...bars(43), kd: true }],
  }), 100);
  t.after(() => clearInterval(reporter));
  const seen = await b.waitEvent('PlayerStatsDynamic',
    (v) => (v as { id?: number; hp?: { c?: number } })?.id === a.playerId && (v as { hp?: { c?: number } }).hp?.c === 43);
  assert.equal((seen as { value?: { kd?: unknown } }).value?.kd, undefined, 'paralysis is not a knockdown');
});

const MP = '../openmw/files/data/scripts/mp/';
test('finding 382: the peer reports kdb and the watcher lays the copy down', { skip: !existsSync(MP + 'avatars.lua') }, () => {
  srcMatch(readFileSync(MP + 'avatars.lua', 'utf8'), /kdb = mp\.isKnockedDown\(p\.obj\) == true or nil/);
  srcMatch(readFileSync(MP + 'global.lua', 'utf8'), /if data\.kd == true and puppets\[data\.id\] then pcall\(mp\.setKnockedDown, puppets\[data\.id\]\.obj\) end/);
});
