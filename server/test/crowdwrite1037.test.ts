// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2245 finding 1037: 256 players: every one got 54 socket writes a second, because poses of players, of actors and events
// each left in a turn of their own. With 150 or more online and [limits] crowdWriteMs set, what is sent to one player within that
// time leaves together; the simulator, and everybody in a smaller world, is written to in the same turn as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Socket } from 'node:net';
import { startServer } from '../src/server';
import { CROWD_WRITE_FROM, type Connection } from '../src/net/connection';
import { MSG_PLAYER_MOVE_BATCH } from '../src/proto/envelope';
import { packMoveBatch } from '../src/proto/movement';
import { TestClient, tmpDataDir } from './helpers';

const pose = (i: number): Buffer => packMoveBatch([{ id: 900 + i, pose: { x: i, y: 0, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } }]);
const turn = (): Promise<void> => new Promise((r) => setImmediate(r));

/** Ten poses, each in a turn of its own: how many socket writes, and what the client read. */
async function tenTurns(t: test.TestContext, name: string, o: { online: number; ms: number; system?: boolean; leave?: boolean }): Promise<{ writes: number; got: number; closed: boolean }> {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 200, loginPerMinPerIp: 10_000, crowdWriteMs: o.ms } } });
  t.after(() => server.close());
  const bob = await TestClient.connect(server.port);
  await bob.joinAsNew(name);
  await bob.waitEvent('PlayerList');
  await new Promise((r) => setTimeout(r, 150)); // let the join burst drain
  const player = server.roster.findByName(name)!, conn = player.peer as unknown as Connection;
  Object.defineProperty(server.roster, 'count', { get: () => o.online });
  if (o.system) (player as { system?: boolean }).system = true;
  const sock = (conn as unknown as { ws: { _socket: Socket } }).ws._socket as unknown as { _write: (...a: unknown[]) => void; _writev: (...a: unknown[]) => void };
  let writes = 0, got = 0, closed = false;
  const w = sock._write.bind(sock), wv = sock._writev.bind(sock);
  sock._write = (...a) => { writes++; w(...a); };
  sock._writev = (...a) => { writes++; wv(...a); };
  bob.ws.on('message', (d: Buffer, bin: boolean) => { if (bin && d.readUInt16LE(0) === MSG_PLAYER_MOVE_BATCH) got++; });
  bob.ws.on('close', () => { closed = true; });
  for (let i = 0; i < 10; i++) { conn.sendBinary(MSG_PLAYER_MOVE_BATCH, pose(i)); await turn(); }
  if (o.leave) conn.disconnect('SUPERSEDED', 'test');
  for (let i = 0; i < 200 && (got < 10 || (o.leave && !closed)); i++) await new Promise((r) => setTimeout(r, 10));
  const res = { writes, got, closed };
  if (o.system) (player as { system?: boolean }).system = false;
  bob.close();
  return res;
}

test('150 online: ten turns to one player are one socket write, and every message arrives', async (t) => {
  const r = await tenTurns(t, 'cw_on', { online: CROWD_WRITE_FROM, ms: 50 });
  assert.equal(r.got, 10);
  assert.ok(r.writes < 10, `${r.writes} writes`); // one, unless the machine takes over 50 ms for a turn
});

test('fewer online, the switch off, or the simulator: written in the same turn as before', async (t) => {
  for (const [name, o] of [['cw_few', { online: CROWD_WRITE_FROM - 1, ms: 50 }], ['cw_off', { online: 256, ms: 0 }], ['cw_sim', { online: 256, ms: 50, system: true }]] as const) {
    const r = await tenTurns(t, name, o);
    assert.equal(r.got, 10, name);
    assert.ok(r.writes >= 10, `${name}: ${r.writes} writes`);
  }
});

test('nothing a player waits for waits: their own blow, death, talk, cell change and acknowledgement leave in the same turn, behind what waited', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 200, loginPerMinPerIp: 10_000, crowdWriteMs: 50 } } });
  t.after(() => server.close());
  const bob = await TestClient.connect(server.port);
  await bob.joinAsNew('cw_now');
  await bob.waitEvent('PlayerList');
  await new Promise((r) => setTimeout(r, 150));
  const player = server.roster.findByName('cw_now')!, conn = player.peer as unknown as Connection;
  Object.defineProperty(server.roster, 'count', { get: () => 256 });
  const c = conn as unknown as { corked: boolean; waits: boolean; armedAt: number; sendText(s: string): void; turn: { bytes: number } };
  const move = (): boolean => conn.sendBinary(MSG_PLAYER_MOVE_BATCH, pose(1));
  const settle = async (): Promise<void> => { do await new Promise((r) => setTimeout(r, 5)); while (c.corked); };
  // Asked at once, not after a while (a busy machine has no fixed pace): corked and `waits` = for the crowd's timer, corked alone = this turn.
  const waiting = (): boolean => { assert.equal(c.corked, true, 'something is on its way'); return c.waits; };

  for (const name of ['PlayerStatsDynamic', 'ActorStatsDynamic', 'ChatMessage']) {
    conn.sendEvent(name, { id: 2 });
    assert.equal(waiting(), true, `${name} is about others and may wait`);
    await settle();
  }
  for (const name of ['SelfBlow', 'CombatHit', 'SelfStats', 'ActorDeath', 'PlayerResurrect', 'DialogueLockResult', 'JournalEntry', 'PlayerCellChange', 'ContainerOpResult', 'ObjectTakeResult']) {
    move();
    assert.equal(waiting(), true);
    conn.sendEvent(name, { id: 1 });
    assert.equal(waiting(), false, `${name} waited`);
    move();
    assert.equal(waiting(), false, 'what follows in the turn goes along');
    await settle();
    conn.sendEvent(name, { id: 1 });
    assert.equal(waiting(), false, `${name} alone waited`);
    await settle();
  }
  move(); c.sendText(JSON.stringify({ t: 'Ack', seq: 0 }));
  assert.equal(waiting(), false, 'the outbox acknowledgement waited');
  await settle();

  // A long answer is compressed first and reaches the socket turns later: no pose may hold the socket for the crowd's timer meanwhile.
  const sender = (conn as unknown as { ws: { _sender: { _state: number } } }).ws._sender, cork = conn as unknown as { corkTurn(mayWait: boolean): void };
  sender._state = 1;
  cork.corkTurn(true);
  assert.equal(waiting(), false, 'an answer still being compressed would have waited');
  sender._state = 0;
  await settle();

  c.armedAt = Date.now(); // a weapon drawn (connection.ts handlePlayerInput)
  move(); conn.sendEvent('ActorStatsDynamic', { id: 2 });
  assert.equal(waiting(), false, 'the foe\'s health bar waited in a fight');
  await settle();
  c.armedAt = 0; player.lastHurtAt = Date.now();
  move();
  assert.equal(waiting(), false, 'a pose waited for somebody who was just hurt');
  bob.close();
});

test('a player who is sent away while frames wait still reads them, then the close', async (t) => {
  const r = await tenTurns(t, 'cw_bye', { online: 256, ms: 50, leave: true });
  assert.deepEqual([r.got, r.closed], [10, true]);
});
