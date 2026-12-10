// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// Exit is a DELIBERATE departure: the page sends PlayerLeaving and navigates away. The server
// used to wait for the socket close to take the character out of the world, and behind a proxy
// that close only came when the keepalive gave up -- 86 s on the dev box, during which the
// character stood in the world and could not be deleted (2026-09-23).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('PlayerLeaving takes the character out of the world at once, without waiting for the socket', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const { playerId } = await a.joinAsNew('Leaver');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  assert.ok(server.roster.get(playerId as number)?.inWorld, 'joined');

  a.sendEvent('PlayerLeaving', {});
  const until = Date.now() + 3000;
  while (server.roster.get(playerId as number)?.inWorld && Date.now() < until) await new Promise((r) => setTimeout(r, 25));
  assert.ok(!server.roster.get(playerId as number)?.inWorld, 'still in the world after saying it was leaving');
});

test('OT3-322 M4: a deliberate exit parks no resume ticket; a dropped socket still does', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return { c, id: playerId as number };
  };
  const wait = async (f: () => boolean) => { const until = Date.now() + 3000; while (!f() && Date.now() < until) await new Promise((r) => setTimeout(r, 25)); };
  const before = server.resume.size();
  const a = await join('Quitter');
  a.c.sendEvent('PlayerLeaving', {});
  await wait(() => !server.roster.get(a.id)?.inWorld);
  a.c.close();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(server.resume.size(), before, 'Exit: nothing to resume');
  const b = await join('Dropper');
  b.c.ws.terminate();
  await wait(() => !server.roster.get(b.id)?.inWorld);
  assert.equal(server.resume.size(), before + 1, 'a dropped connection can still resume in place');
});

// OT3-1063 finding 311: a KICKED session (the AFK timeout, /kick, an account erased, a peer-crash
// quarantine) parked a resume ticket and held its trade for the away grace, as if the wifi had
// dropped. The client treats KICKED as terminal and never resumes, so the friend's trade window sat
// frozen for the grace, and the token stayed a live credential for an account that was being
// erased. A kick is a verdict, not a drop: no ticket, and the trade ends at once.
test('finding 311: a KICKED session parks no resume ticket', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId } = await c.joinAsNew('Kicked');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  const before = server.resume.size();
  const p = server.roster.get(playerId as number)!;
  p.peer.disconnect('KICKED', 'Disconnected after 30 minutes idle.');
  const until = Date.now() + 3000;
  while (server.roster.get(playerId as number)?.inWorld && Date.now() < until) await new Promise((r) => setTimeout(r, 25));
  assert.ok(!server.roster.get(playerId as number)?.inWorld, 'out of the world');
  assert.equal(server.resume.size(), before, 'a kick parks no resume ticket');
});
