// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (sp-with-friends 1879): WHOEVER RUNS OR FIGHTS moves a skill a little every second, and the page says so. Each time the
// simulator was sent the whole character, with every stack of the pack and every spell, though no body fights with that figure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { SHEET_AGAIN_MS } from '../src/core/playerstate';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1879';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('ten steps toward the next skill point send the simulator nothing and are kept; a new level, a reputation and a skill point do reach it', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew('Runner'))['playerId'] as number;
  await a.waitEvent('JournalSync');
  a.sendCellChange('0,0', 10, 0, 0);
  a.sendEvent('PlayerSkills', { athletics: 30 });
  a.sendEvent('PlayerLevel', { level: 6, reputation: 2, progress: 3, skillProgress: { athletics: 0.1 } });
  await pause(400);
  const sheets = (): { stats?: { level?: number; reputation?: number; skills?: Record<string, number> } }[] => peer.inbox.events.filter((e) => e.name === 'AvatarState').map((e) => e.value as never);
  const before = sheets().length;
  assert.ok(before > 0);
  for (let i = 0; i < 10; i++) { a.sendEvent('PlayerLevel', { level: 6, reputation: 2, progress: 3, skillProgress: { athletics: 0.15 + i / 20 } }); await pause(30); }
  await pause(300);
  const doc = server.playerStore.getCached(server.roster.get(a.playerId)!.charId);
  assert.equal(doc?.stats?.skillProgress?.['athletics'], 0.6, 'it is on record');
  assert.equal(sheets().length - before, 0, 'whole sheets sent for it');
  a.sendEvent('PlayerLevel', { level: 6, reputation: 3, progress: 3, skillProgress: { athletics: 0.61 } });
  await pause(200);
  assert.equal(sheets().at(-1)?.stats?.reputation, 3);
  a.sendEvent('PlayerSkills', { athletics: 31 });
  await pause(200);
  assert.equal(sheets().at(-1)?.stats?.skills?.['athletics'], 31);
  a.sendEvent('PlayerLevel', { level: 7, reputation: 3, progress: 0, skillProgress: {} });
  await pause(200);
  assert.equal(sheets().at(-1)?.stats?.level, 7);
  const realNow = Date.now;
  t.after(() => { Date.now = realNow; });
  Date.now = () => realNow() + SHEET_AGAIN_MS + 1_000; // a minute on: one sheet, in case the simulator has given one up
  const then = sheets().length;
  for (let i = 0; i < 5; i++) { a.sendEvent('PlayerLevel', { level: 7, reputation: 3, progress: 0, skillProgress: { athletics: 0.1 + i / 1000 } }); await pause(30); }
  await pause(200);
  assert.equal(sheets().length - then, 1, 'once a minute');
});
