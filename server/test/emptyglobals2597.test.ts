// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2597: A CHARACTER WITHOUT ANY STORED GLOBAL WAS SENT NO GlobalVarSync. That message is what makes the page compare its
// globals with those of the session before (findings 1158, 2624), so what a script had moved on a dead line was never told.
// An empty list says as much as a full one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('finding 2597: a new character is sent the globals at the first join, at a resume and at a login, though there are none', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const syncs = async (c: TestClient, how: string) => {
    await c.waitUntil(() => c.inbox.events.some((e) => e.name === 'RestoreDone'), `${how}: the end of the restore`);
    const all = c.inbox.events.filter((e) => e.name === 'GlobalVarSync' || e.name === 'RestoreDone').map((e) => e.name);
    assert.deepEqual(all, ['GlobalVarSync', 'RestoreDone'], `${how}: one list, before the scripts are let go`);
    const { globals } = c.inbox.events.find((e) => e.name === 'GlobalVarSync')!.value as { globals: unknown };
    assert.ok(typeof globals === 'object' && globals !== null, `${how}: it arrives as a table`);
    assert.equal(Object.keys(globals).length, 0, `${how}: and holds nothing`);
  };
  const a = await TestClient.connect(server.port);
  const { welcome } = await a.joinAsNew('Ada', 'correct horse');
  await syncs(a, 'the first join');
  a.close();
  await a.closed;

  const enter = async (auth: (c: TestClient) => void) => {
    const c = await TestClient.connect(server.port);
    c.hello();
    await c.waitJson('SessionHelloOk');
    auth(c);
    await c.waitJson('SessionWelcome');
    c.sendJson({ t: 'SessionReady' });
    return c;
  };
  const b = await enter((c) => c.sendJson({ t: 'SessionResume', token: welcome['sessionToken'] }));
  await syncs(b, 'a resume');
  b.close();
  await b.closed;
  const d = await enter((c) => c.login('Ada', 'correct horse'));
  t.after(() => d.close());
  await syncs(d, 'a login');
});
