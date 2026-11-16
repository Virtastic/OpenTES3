// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-525: write coalescing (connection.ts corkTurn/uncorkTurn). Everything sent to one client
// in one event-loop iteration leaves in one socket write, and the client still gets the same
// WebSocket messages, byte for byte, in the same order. [limits].coalesceWrites=false restores
// one write per message.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Socket } from 'node:net';
import { startServer } from '../src/server';
import type { Connection } from '../src/net/connection';
import { packEvent, packEnvelope, unpackEnvelope, MSG_EVENT, MSG_PLAYER_MOVE_BATCH } from '../src/proto/envelope';
import { lserEncode, jsToL } from '../src/proto/lser';
import { packMoveBatch, unpackMoveBatch } from '../src/proto/movement';
import { fanOut } from '../src/proto/fanout';
import { TestClient, tmpDataDir } from './helpers';

const N = 40;

async function run(t: test.TestContext, coalesce: boolean) {
  const server = await startServer({ requireGameData: false,
    dataDir: tmpDataDir(),
    port: 0,
    host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 200, loginPerMinPerIp: 10_000, coalesceWrites: coalesce } },
  });
  t.after(() => server.close());
  const bob = await TestClient.connect(server.port);
  await bob.joinAsNew(coalesce ? 'wc_on' : 'wc_off');
  await bob.waitEvent('PlayerList');
  await new Promise((r) => setTimeout(r, 100)); // let the join burst drain

  const player = server.roster.findByName(coalesce ? 'wc_on' : 'wc_off')!;
  const conn = player.peer as unknown as Connection;
  const sock = (conn as unknown as { ws: { _socket: Socket } }).ws._socket;
  // Count the system-call-level writes: net.Socket hands the stream either one chunk (_write)
  // or the corked batch (_writev).
  let writes = 0;
  const s = sock as unknown as { _write: (...a: unknown[]) => void; _writev: (...a: unknown[]) => void };
  const w = s._write.bind(sock), wv = s._writev.bind(sock);
  s._write = (...a) => { writes++; w(...a); };
  s._writev = (...a) => { writes++; wv(...a); };

  const raw: Buffer[] = [];
  bob.ws.on('message', (d: Buffer, isBinary: boolean) => { if (isBinary) raw.push(Buffer.from(d)); });

  // One turn: reliable events (some through a fan-out), lossy pose batches between them.
  const sent: { kind: 'ev'; body: { i: number; text: string } } [] = [];
  let buffered = -1;
  for (let i = 0; i < N; i++) {
    const body = { i, text: `line ${i} é中` };
    if (i % 2 === 0) fanOut(body, (b) => conn.sendEvent('ChatMessage', b));
    else conn.sendEvent('ChatMessage', body);
    sent.push({ kind: 'ev', body });
    if (i % 10 === 5) assert.equal(conn.sendBinary(MSG_PLAYER_MOVE_BATCH, packMoveBatch([{ id: 900 + i, pose: { x: i, y: 0, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } }])), true);
  }
  // This turn's own frames are not a backlog, corked or not.
  buffered = conn.bufferedBytes;

  const want = N + 4;
  const deadline = Date.now() + 5000;
  while (raw.length < want && Date.now() < deadline) await new Promise((r) => setTimeout(r, 10));
  assert.equal(raw.length, want, 'every message arrived');
  const turnWrites = writes; // before the close handshake writes its own frame
  assert.equal(buffered, 0, 'bufferedBytes counted this turn\'s own frames as a backlog');

  // Boundaries, order and bytes: one WebSocket message per frame, events in seq order with the
  // exact packEvent bytes, the pose batches where they were sent.
  let firstSeq = -1, ev = 0, moves = 0;
  for (const m of raw) {
    const env = unpackEnvelope(m);
    if (env.type === MSG_EVENT) {
      if (firstSeq < 0) firstSeq = env.seq;
      const body = sent[ev]!.body;
      assert.ok(m.equals(packEvent(firstSeq + ev, 'ChatMessage', lserEncode(jsToL(body)))), `event ${ev} bytes`);
      ev++;
    } else {
      assert.equal(env.type, MSG_PLAYER_MOVE_BATCH);
      const i = 5 + 10 * moves;
      assert.equal(ev, i + 1, `pose batch ${moves} arrived right after event ${i}`);
      assert.equal(unpackMoveBatch(env.payload)[0]!.id, 900 + i);
      assert.ok(m.equals(packEnvelope(MSG_PLAYER_MOVE_BATCH, env.seq, packMoveBatch([{ id: 900 + i, pose: { x: i, y: 0, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } }]))));
      moves++;
    }
  }
  assert.equal(ev, N);
  assert.equal(moves, 4);
  bob.close();
  await bob.closed;
  return turnWrites;
}

test('one turn of sends to a client is one socket write; messages, order and bytes unchanged', async (t) => {
  const writes = await run(t, true);
  assert.equal(writes, 1, `${writes} socket writes for one turn`);
});

test('coalesceWrites=false: one write per message, same messages', async (t) => {
  const writes = await run(t, false);
  assert.ok(writes >= N, `${writes} socket writes, expected one per message`);
});

// A client that has stopped reading: the server socket holds a real backlog before the turn.
async function backlogged(t: test.TestContext, name: string, limits: object) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 200, loginPerMinPerIp: 10_000, coalesceWrites: true, ...limits } } });
  const bob = await TestClient.connect(server.port);
  // A paused reader never answers the close handshake: drop it, then stop the server.
  t.after(async () => { (bob.ws as unknown as { terminate(): void }).terminate(); await server.close(); });
  await bob.joinAsNew(name);
  await bob.waitEvent('PlayerList');
  await new Promise((r) => setTimeout(r, 100));
  const player = server.roster.findByName(name)!;
  (player as { cellStateBurstAt?: number }).cellStateBurstAt = 0; // not a cell-entry burst
  const conn = player.peer as unknown as Connection;
  (bob.ws as unknown as { _socket: Socket })._socket.pause(); // the client stops reading
  // Uncompressed frames, so the backlog is in the socket (the kernel is full), not in ws's
  // deflate queue.
  const sock = (conn as unknown as { ws: { _socket: Socket } }).ws._socket;
  for (let i = 0; i < 4000 && sock.writableLength === 0; i++) {
    conn.sendBinaryFrame(MSG_EVENT, Buffer.alloc(16 * 1024));
    await new Promise((r) => setImmediate(r)); // the uncork: the kernel takes what it can
    await new Promise((r) => setImmediate(r));
  }
  assert.ok(conn.bufferedBytes > 0, 'the socket backed up');
  return conn;
}
const pose = (i: number) => packMoveBatch([{ id: 900 + i, pose: { x: i, y: 0, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } }]);

test('corked over a backlog: the turn\'s first lossy frame is in flight at once, the rest fold (latest wins)', async (t) => {
  const conn = await backlogged(t, 'wc_lossy', { maxBufferedBytes: 1 << 30, maxBufferedBytesHard: 1 << 30 });
  const c = conn as unknown as { inflight: number; held: Map<string, Buffer> };
  const before = c.inflight;
  conn.sendBinaryFrame(MSG_EVENT, Buffer.alloc(64)); // the turn starts: corks the socket
  assert.equal(conn.sendBinary(MSG_PLAYER_MOVE_BATCH, pose(1)), true);
  assert.equal(c.inflight, before + 1, 'the write cannot go straight out: in flight now, not at the uncork');
  assert.equal(conn.sendBinary(MSG_PLAYER_MOVE_BATCH, pose(2)), true);
  assert.equal(conn.sendBinary(MSG_PLAYER_MOVE_BATCH, pose(3)), true);
  assert.equal(c.inflight, before + 1);
  assert.equal(c.held.size, 1, 'the later poses wait in one merged frame');
});

test('corked over a backlog: the turn\'s own frames count toward the hard limit', async (t) => {
  const hard = 1 << 20;
  const conn = await backlogged(t, 'wc_hard', { maxBufferedBytes: hard, maxBufferedBytesHard: hard });
  assert.ok(conn.bufferedBytes < hard, 'the backlog alone is under the hard limit');
  // This turn's reliable bytes, uncompressed (a deflated event waits in ws's own queue, which
  // bufferedBytes already counts), corked in the socket behind the backlog.
  conn.sendBinaryFrame(MSG_EVENT, Buffer.alloc(hard + 1024));
  assert.equal(conn.sendBinary(MSG_PLAYER_MOVE_BATCH, pose(1)), false, 'over the hard limit: the session ends (BACKLOG)');
});
