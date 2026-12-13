// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 407: TWO TABS THAT KICK EACH OTHER. Tab A sits on a dead link; the player opens
// tab B, which supersedes A at the server (the SUPERSEDED frame never reaches A). A's liveness
// timer later fires and A redials on its resume token. The token was revoked by B's login, so the
// server answered AUTH_FAILED, the client took that for a spent credential, asked the page for a
// fresh ticket and logged in afresh: B was kicked by a tab the player had already replaced, and
// A's stale outbox went with it. A token whose session was superseded must be answered SUPERSEDED
// (terminal on the client), never AUTH_FAILED.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('a resume on a superseded session token is answered SUPERSEDED and leaves the new tab alone', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());

  const a = await TestClient.connect(server.port);
  const { welcome } = await a.joinAsNew('Ada', 'correct horse');
  await a.waitEvent('PlayerList');

  // Tab B logs the same character in: A is superseded (on a dead link it would never hear it).
  const b = await TestClient.connect(server.port);
  await b.joinExisting('Ada', 'correct horse');
  await a.waitDisconnect('SUPERSEDED');
  await a.closed;

  // A's liveness timer fires; it redials on its own resume token.
  const zombie = await TestClient.connect(server.port);
  zombie.hello();
  await zombie.waitJson('SessionHelloOk');
  zombie.sendJson({ t: 'SessionResume', token: welcome['sessionToken'] });
  const d = await zombie.waitJson('SessionDisconnect');
  assert.equal(d['code'], 'SUPERSEDED', 'a superseded tab is told so, not that its credential failed');
  await zombie.closed;
  assert.ok(!b.isClosed, 'the new tab keeps playing');
  b.close();
  await b.closed;
});

test('an unknown resume token is still AUTH_FAILED', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  c.hello();
  await c.waitJson('SessionHelloOk');
  c.sendJson({ t: 'SessionResume', token: 'f'.repeat(32) });
  assert.equal((await c.waitJson('SessionDisconnect'))['code'], 'AUTH_FAILED');
  await c.closed;
});
