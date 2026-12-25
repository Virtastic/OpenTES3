// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (sp-with-friends 1877): THE SIMULATOR READS BEHIND. When it starts into a full world it gets every sheet and pack at
// once. With more than 1 MB still to read, the next pose of any player cut its connection as that of a reader who has
// stopped; it dialled again and got the same again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { startServer } from '../src/server';
import { Connection } from '../src/net/connection';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1877';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('8 MB unread do not cut the simulator, and the poses reach it when it has read them; a player is still cut', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => { Connection.bufferedAmountReader = undefined; return server.close(); });
  const peer = await TestClient.simPeer(server.port, PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId as number;
    await c.waitEvent('JournalSync');
    c.sendCellChange('0,0', 10, 0, 0);
    return c;
  };
  const a = await join('Walker');
  const b = await join('Watcher');
  await pause(2_300); // past the grace after a cell entry (#269)
  const who = (conn: Connection) => (conn as unknown as { player?: { system?: boolean; name: string } }).player;
  let behind: (conn: Connection) => boolean = (conn) => who(conn)?.system === true;
  Connection.bufferedAmountReader = (conn) => (behind(conn) ? 8 * 1024 * 1024 : 0);
  const heard = () => peer.inbox.batches.filter((m) => m.entries.some((e) => e.id === a.playerId)).length;
  const before = heard();
  for (let i = 1; i <= 10; i++) { a.sendMove({ x: 10 + i, y: 0, z: 0 }); await pause(70); }
  assert.equal(peer.isClosed, false, 'the simulator was cut');
  behind = () => false;
  for (let i = 11; i <= 15; i++) { a.sendMove({ x: 10 + i, y: 0, z: 0 }); await pause(70); }
  await pause(200);
  assert.ok(heard() > before, 'the poses reach it again');

  behind = (conn) => who(conn)?.system !== true && who(conn)?.name === server.roster.get(b.playerId)?.name;
  for (let i = 16; i <= 40 && !b.isClosed; i++) { a.sendMove({ x: 10 + i, y: 0, z: 0 }); await pause(70); }
  assert.equal(b.isClosed, true, 'a player who stopped reading is still cut');
  assert.equal(peer.isClosed, false);
});

// The larger number is for one that reads late. One that has stopped is cut by the ping, however much waits for it: the ping
// goes by the clock, not by the bytes (net/ws.ts PONG_DEADLINE_MS, 50 s; the clock is put forward here).
test('a simulator that has stopped for good is still cut by the ping, with megabytes unread', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  const realNow = performance.now.bind(performance);
  t.after(() => { performance.now = realNow; return server.close(); });
  const peer = await TestClient.simPeer(server.port, PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const there = () => server.roster.get(peer.playerId);
  const sock = (peer as unknown as { ws: { _socket: { pause(): void } } }).ws._socket;
  sock.pause(); // it reads nothing from here on, the ping neither
  for (let i = 0; i < 400; i++) there()!.peer.sendEvent('ChatMessage', { text: randomBytes(75_000).toString('base64') });
  await pause(500);
  const waiting = (there()!.peer as Connection).bufferedBytes;
  assert.ok(waiting > 4 * 1024 * 1024, `${waiting} bytes wait for it`);
  performance.now = () => realNow() + 60_000; // the ping's clock since finding 2117
  for (let i = 0; i < 80 && there(); i++) await pause(100); // the ping goes every 5 s
  assert.ok(there() === undefined, 'still kept'); // never the player object itself: printing it ended the run without a word
});
