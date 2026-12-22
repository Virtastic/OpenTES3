// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 658: WAITING IN THE QUEUE IS NOT GUESSING. "The world is busy ... you will be let in
// automatically" makes the client redial, and every redial spent the per-address login budget: live, a
// player told to wait was cut off seven redials later with RATE ("too many auth attempts"), which is
// final on the client. A redial the server itself sent back to the queue now costs nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('finding 658: a player in the queue is never cut off as RATE, however long they wait', async (t) => {
  const PASS = 'peer-secret-658';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 }, simPeer: { admitHeldCellsPerPeer: 9 } } as never });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  const first = await TestClient.connect(server.port);
  t.after(() => first.close());
  await first.joinAsNew('Pioneer');
  first.sendCellChange('5,0', 5 * 8192 + 4096, 4096, 0);
  await first.waitUntil(() => server.world.peerHolds?.('6,1') === true, 'the 3x3 around 5,0 is held', 15_000);

  const place = (c: TestClient) => c.sendCellChange('20,20', 20 * 8192 + 4096, 20 * 8192 + 4096, 0);
  let c = await TestClient.connect(server.port);
  let token = String((await c.joinAsNew('Patient')).welcome['sessionToken']);
  place(c);
  await c.waitDisconnect('SERVER_FULL', 10_000);
  await c.closed;
  for (let i = 1; i <= 70; i++) { // the budget is 60 a minute
    c = await TestClient.connect(server.port);
    c.hello();
    await c.waitJson('SessionHelloOk');
    c.sendJson({ t: 'SessionResume', token });
    await c.waitUntil(() => c.inbox.json.some((m) => m.t === 'SessionWelcome' || m.t === 'SessionDisconnect'), 'an answer', 5_000);
    const no = c.inbox.json.find((m) => m.t === 'SessionDisconnect');
    assert.equal(no, undefined, `redial ${i}: ${JSON.stringify(no)}`);
    token = String(c.inbox.json.find((m) => m.t === 'SessionWelcome')!['sessionToken']);
    c.sendJson({ t: 'SessionReady' });
    place(c);
    await c.waitDisconnect('SERVER_FULL', 5_000);
    await c.closed;
  }
});
