// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: a guild member strikes a guild mate on the sim peer while a party friend of the same guild stands
// by. Bounty, expulsion and arrest are the striker's alone, and still theirs after a relog.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-crime', GUILD = 'fighters guild';
const GUARD = { __refnum: { index: 300, contentFile: 0 } };
type Standing = { rank: number; expelled?: boolean };

test('an assault on a guild mate costs the striker the guild, not the party friend beside them', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  const enter = async (name: string, isNew: boolean) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const w = isNew ? (await c.joinAsNew(name)).welcome : await c.joinExisting(name);
    c.sendEvent('ChargenComplete', {}); // as every page past creation does (finding 1586)
    c.playerId = w['playerId'] as number;
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === c.playerId);
    return { c, charId: String(w['characterId']) };
  };
  const a = await enter('Striker', true), b = await enter('Friend', true);
  a.c.sendEvent('PartyInvite', { name: 'Friend' });
  b.c.sendEvent('PartyAccept', { acct: ((await b.c.waitEvent('PartyInviteReceived')).value as { fromAcct: string }).fromAcct });
  const doc = (charId: string) => server.playerStore.getCached(charId) as { factions?: Record<string, Standing>; bounty?: number } | undefined;
  for (const p of [a, b]) {
    p.c.sendEvent('FactionUpdate', { factionId: GUILD, rank: 1, reputation: 0 });
    await p.c.waitUntil(() => doc(p.charId)?.factions?.[GUILD]?.rank === 1, 'in the guild');
  }

  peer.sendEvent('PlayerCrime', { id: a.c.playerId, bounty: 40, kind: 'assault', faction: GUILD });
  const crime = (await a.c.waitEvent('PlayerCrime')).value as { total: number; faction?: string };
  assert.equal(crime.total, 40);
  assert.equal(crime.faction, GUILD);
  a.c.sendEvent('FactionUpdate', { factionId: GUILD, rank: 1, reputation: 0, expelled: true }); // what their engine does with it
  await a.c.waitUntil(() => doc(a.charId)?.factions?.[GUILD]?.expelled === true, 'thrown out');
  peer.sendEvent('PlayerArrest', { id: a.c.playerId, guard: GUARD });
  await a.c.waitEvent('PlayerArrest');
  await new Promise((r) => setTimeout(r, 300));

  const names = b.c.inbox.events.map((e) => e.name);
  assert.ok(!names.includes('PlayerCrime') && !names.includes('PlayerArrest'), `the friend was told: ${names.join(', ')}`);
  assert.equal(doc(b.charId)?.bounty ?? 0, 0);
  assert.deepEqual(doc(b.charId)?.factions?.[GUILD]?.expelled ?? false, false);

  a.c.close();
  await b.c.waitUntil(() => server.roster.inWorld().every((p) => p.charId !== a.charId), 'the striker is away');
  await enter('Striker', false);
  assert.equal(doc(a.charId)?.factions?.[GUILD]?.expelled, true, 'a relog took them back');
  assert.equal(doc(a.charId)?.bounty, 40, 'a relog cleared the bounty');
});
