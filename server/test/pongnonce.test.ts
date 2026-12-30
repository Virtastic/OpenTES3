// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-27: RTT comes only from the server's own ping nonce. A pong that echoes anything but
// the stamp last sent (a forged later stamp to look fast, a replay, garbage) yields no sample.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { pongRtt, whenHeard } from '../src/net/ws';

const echo = (v: number) => { const b = Buffer.alloc(8); b.writeDoubleLE(v, 0); return b; };

test('only the exact nonce echo measures RTT, once', () => {
  const st: { lastPongAt: number; sentStamp?: number } = { lastPongAt: 0, sentStamp: 1000 };
  assert.equal(pongRtt(st, echo(1990), 2000), undefined, 'forged later stamp');
  assert.equal(pongRtt(st, Buffer.alloc(3), 2000), undefined, 'garbage');
  assert.equal(pongRtt(st, echo(1000), 2000), 1000);
  assert.equal(pongRtt(st, echo(1000), 2001), undefined, 'replayed nonce');
});

// Finding 2203: what waits for the line runs inside the socket's own events: a throw there would end the process.
for (const how of ['pong', 'close', 'closed before'] as const) test(`finding 2203: what waited for the line fails (${how}): it is told once, and nothing is thrown at the socket`, () => {
  let sent: Buffer | undefined, told = 0;
  const ws = Object.assign(new EventEmitter(), { OPEN: 1, readyState: how === 'closed before' ? 3 : 1, ping: (b: Buffer) => { sent = b; } });
  whenHeard(ws as never, 60_000, () => { told++; throw new Error('no such character'); });
  if (how === 'pong') { ws.emit('pong', Buffer.from('another')); assert.equal(told, 0); ws.emit('pong', sent); }
  ws.emit('close');
  assert.equal(told, 1);
  assert.equal(ws.listenerCount('pong') + ws.listenerCount('close'), 0);
});
