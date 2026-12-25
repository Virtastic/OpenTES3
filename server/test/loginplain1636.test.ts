// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1636: when many log in at once, nobody's login waits for the compression of their own messages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { startServer } from '../src/server';
import { LOGIN_PLAIN_MS } from '../src/net/connection';
import { TestClient, tmpDataDir } from './helpers';

test('finding 1636: the login goes out uncompressed, the game after it is compressed again', async (t) => {
  const s = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { simPeer: { enabled: false } } } as never);
  t.after(() => s.close());
  const sent: { bytes: number; packed: boolean }[] = [], send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (this: WebSocket, data: never, opts: never, cb?: never) { // the server's own sockets only
    if ((this as unknown as { _isServer: boolean })._isServer) sent.push({ bytes: Buffer.byteLength(data as never), packed: (opts as { compress?: boolean } | undefined)?.compress !== false });
    return (send as (...a: unknown[]) => void).call(this, data, opts, cb);
  } as never;
  t.after(() => { WebSocket.prototype.send = send; });
  const c = await TestClient.connect(s.port); t.after(() => c.close());
  await c.joinAsNew('Visitor'); c.sendCellChange('0,0', 100, 100, 0); await c.waitEvent('WorldCellState', () => true);
  const big = sent.filter((m) => m.bytes >= 512);
  assert.ok(big.length > 0, 'a login has messages long enough to be compressed');
  assert.deepEqual(big.filter((m) => m.packed), []);
  const real = Date.now; Date.now = () => real() + LOGIN_PLAIN_MS + 1; t.after(() => { Date.now = real; });
  sent.length = 0;
  s.roster.humansInWorld()[0]!.peer.sendEvent('ChatLine', { text: 'x'.repeat(2000) });
  await c.waitUntil(() => sent.length > 0, 'the long message');
  assert.deepEqual(sent.filter((m) => m.bytes >= 512).map((m) => m.packed), [true], 'ten seconds later a long message is compressed again');
});
