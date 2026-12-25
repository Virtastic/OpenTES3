// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// NO WAIT WITHOUT A LIMIT. A test that waited for a close which no longer came (systemclaim.test.ts, 77 minutes on
// 2026-12-22) held up the whole suite, and with it the peer image build. The shared client gives up and says for what.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { WebSocketServer } from 'ws';
import { TestClient } from './helpers';

test('waiting for a close that never comes ends, and says what was waited for and what had come', { timeout: 10_000 }, async (t) => {
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1', handleProtocols: () => 'omw-mp.2' });
  t.after(() => { for (const c of wss.clients) c.terminate(); wss.close(); });
  await new Promise((r) => wss.once('listening', r));
  wss.on('connection', (ws) => ws.send(JSON.stringify({ t: 'SessionHelloOk' })));
  const was = TestClient.CLOSE_LIMIT_MS; TestClient.CLOSE_LIMIT_MS = 200; t.after(() => { TestClient.CLOSE_LIMIT_MS = was; });
  const c = await TestClient.connect((wss.address() as AddressInfo).port);
  await c.waitUntil(() => c.inbox.json.length === 1);
  await assert.rejects(async () => { await c.closed; }, /timeout after 200 ms waiting for the server to close the connection.*SessionHelloOk/);
  await assert.rejects(c.waitJson('SessionWelcome', 50), /timeout after 50 ms waiting for json SessionWelcome.*SessionHelloOk/);
  let told = false; void c.whenClosed.then(() => { told = true; }); // a watcher over hours has no limit
  c.close(); assert.equal((await c.closed).code, 1005);
  assert.equal(told, true);
  assert.equal((await c.closed).code, 1005, 'asked again after the close: the same answer');
});

test('a server that takes the connection and never answers does not hold a test up', { timeout: 10_000 }, async (t) => {
  const socks: Socket[] = [];
  const mute = createServer((s) => { socks.push(s); s.on('error', () => {}); });
  await new Promise<void>((r) => mute.listen(0, '127.0.0.1', r));
  t.after(() => { for (const s of socks) s.destroy(); mute.close(); });
  const was = TestClient.OPEN_LIMIT_MS; TestClient.OPEN_LIMIT_MS = 200; t.after(() => { TestClient.OPEN_LIMIT_MS = was; });
  const port = (mute.address() as AddressInfo).port;
  await assert.rejects(TestClient.connect(port), new RegExp(`127\\.0\\.0\\.1:${port}/ws.*timed out.*200 ms`));
});

test('npm test gives every other wait a limit too', () => {
  const run = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { scripts: { test: string } }).scripts.test;
  const ms = Number(/--test-timeout=(\d+)/.exec(run)?.[1] ?? 0);
  assert.ok(ms >= 300_000 && ms <= 1_800_000, `--test-timeout=${ms}`);
});
