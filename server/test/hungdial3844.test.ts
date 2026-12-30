// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3844: on the way back the page hangs up a dial nobody answers and makes a new one (net.lua; its own tests are in
// the Lua runner). The server's side of that: a socket that said hello and no more has cost nobody anything. It holds
// no token, takes no session over, ends none when it goes, and gives its place at the address back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const boot = (over: Record<string, unknown> = {}) =>
  startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: over });

/** Does the session on this socket still answer? */
async function answers(c: TestClient): Promise<void> {
  const pong = c.waitJson('SessionPong');
  c.sendJson({ t: 'SessionPing', clientTime: 1 });
  await pong;
  assert.ok(!c.isClosed);
}

for (const noticed of [true, false]) {
  test(`both sockets open: only the one that shows the token comes back (the server ${noticed ? 'had' : 'had not'} noticed the drop)`, async (t) => {
    const server = await boot();
    t.after(() => server.close());
    const lost = await TestClient.connect(server.port);
    const token = (await lost.joinAsNew('Ada', 'correct horse')).welcome['sessionToken'];
    await lost.waitEvent('PlayerList');
    if (noticed) { lost.close(); await lost.closed; }

    const hung = await TestClient.connect(server.port); // it did open, and the answer never reached the page
    hung.hello();
    await hung.waitJson('SessionHelloOk');
    const next = await TestClient.connect(server.port);
    next.hello();
    await next.waitJson('SessionHelloOk');
    next.sendJson({ t: 'SessionResume', token });
    const welcome = await next.waitJson('SessionWelcome');
    assert.ok(welcome['sessionToken'] !== token);
    next.sendJson({ t: 'SessionReady' });
    await next.waitEvent('PlayerList');
    assert.ok(!hung.isClosed, 'the server took nobody over for the first one');

    hung.close(); // its close arrives when the line is back, after the player is
    await hung.closed;
    await answers(next);

    // And the session that came back can be lost and resumed like any other.
    next.close();
    await next.closed;
    const later = await TestClient.connect(server.port);
    later.hello();
    await later.waitJson('SessionHelloOk');
    later.sendJson({ t: 'SessionResume', token: welcome['sessionToken'] });
    await later.waitJson('SessionWelcome');
    later.close();
    await later.closed;
  });
}

test('dials that were hung up give their place at the address back', async (t) => {
  const server = await boot({ limits: { maxConnsPerIp: 3 } });
  t.after(() => server.close());
  const friend = await TestClient.connect(server.port);
  await friend.joinAsNew('Berta', 'correct horse');
  for (let i = 0; i < 8; i++) {
    const c = await TestClient.connect(server.port);
    c.hello();
    await c.waitJson('SessionHelloOk'); // IP_CAP would be a SessionDisconnect instead
    c.close();
    await c.closed;
  }
  await answers(friend);
  friend.close();
  await friend.closed;
});
