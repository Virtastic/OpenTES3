// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2155: after a restart of the server nothing is held yet, so of those who had been inside only the first eight areas
// came back; whoever had stood alone anywhere else waited at the area valve (finding 2152).
import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { onLog } from '../src/log';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-2155', AT = (n: number): number => n * 8192 + 4096;

test('finding 2155: who was inside when the server stopped is let back in; a stranger to a lonely place still waits', async (t) => {
  const seen: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (String(e.event).startsWith('sim.valve')) seen.push(e as never); }));
  const dataDir = tmpDataDir();
  const start = async (peerName: string): Promise<{ server: Awaited<ReturnType<typeof startServer>>; peer: TestClient }> => {
    const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 1000 }, simPeer: { admitHeldCellsPerPeer: 9 } } });
    server.config.simPeer.enabled = true;
    return { server, peer: await TestClient.simPeer(server.port, PASS, peerName) };
  };
  const login = async (port: number, name: string): Promise<TestClient> => {
    const c = await TestClient.connect(port);
    c.hello(); await c.waitJson('SessionHelloOk'); c.login(name, 'hunter22'); await c.waitJson('SessionWelcome'); c.sendJson({ t: 'SessionReady' });
    return c;
  };
  const one = await start('PeerA');
  let open = true;
  t.after(() => { one.peer.close(); return open ? one.server.close() : undefined; });
  for (const [name, place, x, y] of [['Pioneer', '5,0', AT(5), AT(0)], ['Hermit', 'lonely cave', 100, 100]] as const) {
    const c = await TestClient.connect(one.server.port);
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendEvent('ChargenComplete', {}); // a character that has not finished creation is not kept over a restart
    c.sendCellChange('5,0', AT(5), AT(0), 0);
    await c.waitUntil(() => one.server.roster.humansInWorld().some((p) => p.name === name && p.cellKey === '5,0'), `${name} is in`, 10_000);
    c.sendCellChange(place, x, y, 0); // inside one may walk on into a new place, whatever is held
    await c.waitUntil(() => one.server.roster.humansInWorld().some((p) => p.name === name && p.cellKey === place), `${name} is there`, 10_000);
  }
  open = false;
  await one.server.close();
  seen.length = 0;

  const two = await start('PeerB');
  t.after(() => { two.peer.close(); return two.server.close(); });
  const pioneer = await login(two.server.port, 'Pioneer');
  pioneer.sendCellChange('5,0', AT(5), AT(0), 0);
  await pioneer.waitUntil(() => two.server.world.peerHolds?.('6,1') === true, 'the 3x3 around 5,0 is held again', 15_000);
  const hermit = await login(two.server.port, 'Hermit');
  await hermit.waitUntil(() => two.server.roster.humansInWorld().some((p) => p.name === 'Hermit'), 'the hermit is back', 10_000);
  const stranger = await TestClient.connect(two.server.port);
  await stranger.joinAsNew('Stranger');
  stranger.sendCellChange('30,30', AT(30), AT(30), 0);
  await stranger.waitDisconnect('SERVER_FULL', 10_000);
  assert.deepEqual(seen.map((e) => [e.event, e.player]), [['sim.valve_back', 'Hermit'], ['sim.valve_waits', 'Stranger']]);
  pioneer.close(); hermit.close();
});

// The second reader's cases: the valve parks a ticket for whoever it turns away, and the stop writes every ticket down.
for (const how of ['an orderly stop', 'a crash (no list)'] as const) {
  test(`finding 2155: who only waited at the valve before ${how} was not inside, and waits after it`, async (t) => {
    const seen: Record<string, unknown>[] = [];
    t.after(onLog((e) => { if (String(e.event).startsWith('sim.valve')) seen.push(e as never); }));
    const dataDir = tmpDataDir();
    const start = async (peerName: string): Promise<{ server: Awaited<ReturnType<typeof startServer>>; peer: TestClient }> => {
      const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
        configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 1000 }, simPeer: { admitHeldCellsPerPeer: 9 } } });
      server.config.simPeer.enabled = true;
      return { server, peer: await TestClient.simPeer(server.port, PASS, peerName) };
    };
    const login = async (port: number, name: string): Promise<TestClient> => {
      const c = await TestClient.connect(port);
      c.hello(); await c.waitJson('SessionHelloOk'); c.login(name, 'hunter22'); await c.waitJson('SessionWelcome'); c.sendJson({ t: 'SessionReady' });
      return c;
    };
    const one = await start('PeerA');
    let open = true;
    t.after(() => { one.peer.close(); return open ? one.server.close() : undefined; });
    const p = await TestClient.connect(one.server.port);
    await p.joinAsNew('Pioneer'); await p.waitEvent('PlayerList');
    p.sendEvent('ChargenComplete', {});
    p.sendCellChange('5,0', AT(5), AT(0), 0);
    await p.waitUntil(() => one.server.world.peerHolds?.('6,1') === true, 'held', 15_000);
    const w = await TestClient.connect(one.server.port);
    await w.joinAsNew('Waiter'); await w.waitEvent('PlayerList');
    w.sendEvent('ChargenComplete', {});
    w.sendCellChange('20,20', AT(20), AT(20), 0);
    await w.waitDisconnect('SERVER_FULL', 10_000);
    for (let i = 0; i < 2; i++) { const again = await login(one.server.port, 'Waiter'); again.sendCellChange('20,20', AT(20), AT(20), 0); await again.waitDisconnect('SERVER_FULL', 10_000); }
    open = false;
    await one.server.close();
    const file = join(dataDir, 'resume-tickets.json');
    if (how !== 'an orderly stop') rmSync(file, { force: true });
    seen.length = 0;
    const two = await start('PeerB');
    t.after(() => { two.peer.close(); return two.server.close(); });
    const pioneer = await login(two.server.port, 'Pioneer');
    pioneer.sendCellChange('5,0', AT(5), AT(0), 0);
    await pioneer.waitUntil(() => two.server.world.peerHolds?.('6,1') === true, 'held again', 15_000);
    const back = await login(two.server.port, 'Waiter');
    back.sendCellChange('20,20', AT(20), AT(20), 0);
    await new Promise((r) => setTimeout(r, 1500));
    const after = seen.map((e) => [e.event, e.player]);
    pioneer.close(); back.close();
    assert.deepEqual(after, [['sim.valve_waits', 'Waiter']]);
  });
}
