// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The keepalive (net/ws.ts) drops a line that says nothing. Its ping waits behind a message that is being compressed, so in a
// full world the pong of a player who is talking all the time came too late: whatever a player says is a sign of life.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { attachWss, SUBPROTOCOL } from '../src/net/ws';

test('who speaks is not dropped for a missing pong, who says nothing at all is', async (t) => {
  const http = createServer(), wss = attachWss(http, 65536, () => undefined, 1_000, 2_500);
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  t.after(() => { wss.close(); http.close(); });
  const dial = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`, SUBPROTOCOL, { autoPong: false });
    t.after(() => ws.terminate());
    await new Promise((r) => ws.once('open', r));
    return ws;
  };
  const talks = await dial(), silent = await dial();
  const talk = setInterval(() => talks.send('{}'), 100); t.after(() => clearInterval(talk));
  await new Promise((r) => silent.once('close', r)); // the same age as the other
  await new Promise((r) => setTimeout(r, 1_500)); // and one more round of the keepalive
  assert.equal(talks.readyState, WebSocket.OPEN, 'dropped in the middle of a word');
});
