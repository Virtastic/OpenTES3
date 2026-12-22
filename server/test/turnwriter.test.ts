// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2256 (finding 1021): the frames of a turn leave as one chunk, and the bytes on the wire are the ones `ws` writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import { COPY_MAX, TurnWriter, headerLength, wsShapeKnown } from '../src/net/turnwriter';

type Send = { data: Buffer | string; compress: boolean };

/** One websocket on a raw TCP client; `run` writes to it, the answer is every byte after the handshake. */
async function wire(deflate: boolean, run: (ws: WebSocket) => Promise<void>): Promise<Buffer> {
  const http = createServer();
  const wss = new WebSocketServer({ server: http, perMessageDeflate: { threshold: 512, serverNoContextTakeover: true, clientNoContextTakeover: true } });
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  const got: Buffer[] = [];
  const opened = new Promise<WebSocket>((r) => wss.on('connection', r));
  const raw = connect((http.address() as AddressInfo).port, '127.0.0.1');
  raw.on('data', (d) => got.push(d));
  raw.write(`GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n${deflate ? 'Sec-WebSocket-Extensions: permessage-deflate\r\n' : ''}\r\n`);
  const ws = await opened;
  const ended = new Promise<void>((r) => raw.on('close', () => r()));
  await run(ws);
  (ws as unknown as { _socket: Socket })._socket.end();
  await ended;
  wss.close(); http.close();
  const all = Buffer.concat(got);
  return all.subarray(all.indexOf('\r\n\r\n') + 4);
}

const idle = async (ws: WebSocket): Promise<void> => { do await turnEnd(); while ((ws as unknown as { _sender: { _state: number } })._sender._state !== 0); };
const turnEnd = (): Promise<void> => new Promise((r) => setImmediate(r));

test('the writer knows this version of ws (else it takes nothing over and only the saving is lost)', () => {
  assert.equal(wsShapeKnown, true);
  assert.deepEqual([0, 1, 125, 126, 65535, 65536].map(headerLength), [2, 2, 2, 4, 4, 10]);
});

for (const deflate of [true, false]) {
  test(`random turns: the same bytes as ws, compression ${deflate ? 'negotiated' : 'refused'} by the client`, async () => {
    let seed = 1021;
    const rnd = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
    const sizes = [0, 1, 7, 60, 125, 126, 127, 300, 511, 512, 513, 2000, COPY_MAX, COPY_MAX + 1, 65535, 65536, 70000];
    const turns: Send[][] = Array.from({ length: 120 }, () => Array.from({ length: 1 + rnd(12) }, () => {
      const n = sizes[rnd(rnd(4) === 0 ? sizes.length : 10)]!;
      const b = Buffer.alloc(n);
      for (let i = 0; i < n; i++) b[i] = rnd(3) === 0 ? rnd(256) : 65;
      return { data: rnd(15) === 0 ? b.toString('latin1').replace(/[^A-Z]/g, 'é') : b, compress: rnd(3) !== 0 };
    }));
    const opts = (s: Send): { compress: boolean } => ({ compress: s.compress && deflate });
    const plain = await wire(deflate, async (ws) => {
      for (const turn of turns) { for (const s of turn) ws.send(s.data, opts(s)); await turnEnd(); }
      await new Promise<void>((r) => ws.send('end', () => r()));
    });
    let taken = 0, handed = 0, done = 0, asked = 0;
    const ours = await wire(deflate, async (ws) => {
      const sock = (ws as unknown as { _socket: Socket })._socket;
      const w = new TurnWriter(ws);
      for (const turn of turns) {
        sock.cork();
        for (const s of turn) {
          const cb = rnd(2) === 0 ? (): void => { done++; } : undefined;
          if (cb) asked++;
          if (typeof s.data !== 'string' && w.add(s.data, s.compress, cb)) { taken++; continue; }
          handed++;
          w.flush();
          ws.send(s.data, opts(s), cb);
        }
        w.flush();
        assert.equal(w.bytes, 0);
        sock.uncork();
        if (rnd(4) !== 0) await idle(ws); // else the next turn starts while ws still compresses
      }
      await new Promise<void>((r) => ws.send('end', () => r()));
    });
    assert.equal(ours.length, plain.length, 'as many bytes');
    assert.ok(ours.equals(plain), 'the same bytes in the same order');
    assert.equal(done, asked, 'every callback ran');
    assert.ok(taken > 200 && handed > 50, `both ways were used: ${taken} taken, ${handed} handed to ws`);
  });
}

test('a turn of small frames is one chunk for the socket', async () => {
  let chunks = 0;
  await wire(true, async (ws) => {
    const sock = (ws as unknown as { _socket: Socket })._socket;
    const write = sock.write.bind(sock) as (...a: unknown[]) => boolean;
    (sock as unknown as { write: unknown }).write = (...a: unknown[]) => { chunks++; return write(...a); };
    const w = new TurnWriter(ws);
    for (let i = 0; i < 50; i++) assert.equal(w.add(Buffer.alloc(80, i), true), true);
    assert.equal(w.bytes, 50 * 82);
    w.flush();
    w.flush(); // nothing left
  });
  assert.equal(chunks, 1);
});

test('a socket that is closing gets nothing, and nothing is kept', async () => {
  await wire(true, async (ws) => {
    const w = new TurnWriter(ws);
    assert.equal(w.add(Buffer.alloc(80), true), true);
    ws.close();
    w.flush();
    assert.equal(w.bytes, 0);
  });
});
