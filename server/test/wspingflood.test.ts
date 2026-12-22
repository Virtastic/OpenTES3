// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1814: every ping is answered with a pong, and a client that floods pings while it stops
// reading leaves those pongs queued in the server's memory. ws 8.23 drops such a socket once 60
// pongs are waiting; before that the queue grew until the process died. No sign-in is needed to
// do it: the socket only has to be open.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import type { WebSocket } from 'ws';

import { attachWss, SUBPROTOCOL } from '../src/net/ws';

async function flood(pings: number): Promise<{ peak: number; closed: boolean }> {
  const http = createServer();
  let server: WebSocket | undefined;
  const wss = attachWss(http, 65536, (ws) => { server = ws; ws.on('error', () => {}); });
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  const sock = connect((http.address() as { port: number }).port, '127.0.0.1');
  sock.on('error', () => {}); // the server hanging up mid-write
  try {
    sock.write(`GET /ws HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${Buffer.alloc(16).toString('base64')}\r\nSec-WebSocket-Protocol: ${SUBPROTOCOL}\r\n\r\n`);
    await new Promise((r) => sock.once('data', r));
    sock.pause();
    let closed = false;
    const gone = new Promise<void>((r) => server!.on('close', () => { closed = true; r(); }));
    // A masked ping of 125 zero bytes under a zero mask, a thousand to a write.
    const frame = Buffer.alloc(2 + 4 + 125);
    frame[0] = 0x89; frame[1] = 0x80 | 125;
    const batch = Buffer.concat(Array.from({ length: 1000 }, () => frame));
    let peak = 0;
    for (let sent = 0; sent < pings && !closed; sent += 1000) {
      await Promise.race([new Promise<void>((r) => sock.write(batch, () => r())), gone]);
      peak = Math.max(peak, server!.bufferedAmount);
    }
    for (let i = 0; i < 50 && !closed; i++) { await new Promise((r) => setTimeout(r, 10)); peak = Math.max(peak, server!.bufferedAmount); }
    return { peak, closed };
  } finally {
    sock.destroy();
    for (const c of wss.clients) c.terminate();
    wss.close();
    await new Promise<void>((r) => http.close(() => r()));
  }
}

test('OT3-1814: a client that floods pings and stops reading is dropped, its pongs never pile up', async () => {
  const r = await flood(200_000);
  assert.ok(r.peak < 1_000_000, `the server held ${r.peak} bytes of pongs`);
  assert.equal(r.closed, true, 'the socket was dropped');
});
