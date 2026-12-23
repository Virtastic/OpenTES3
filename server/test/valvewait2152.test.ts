// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2152: who comes back to a character in a lonely place while the simulator is over its budget of areas waited
// without an end and without a name in the log (core/simadmit.ts ValveWaiters).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { ValveWaiters } from '../src/core/simadmit';
import { minuteLine } from '../src/core/minuteline';
import { onLog } from '../src/log';
import { TestClient, tmpDataDir } from './helpers';

const MIN = 60_000;

test('finding 2152: the wait is one wait over many dials, and ends when the page is closed', () => {
  const w = new ValveWaiters();
  assert.equal(w.refused('a', 'Ann', '9,9', 0), true, 'a new wait');
  for (let t = 6_000; t <= 10 * MIN; t += 6_000) assert.equal(w.refused('a', 'Ann', '9,9', t), false);
  assert.deepEqual(w.list(10 * MIN), [{ name: 'Ann', cellKey: '9,9', waitedSec: 600 }]);
  assert.equal(w.entered('b', 10 * MIN), undefined, 'who never waited');
  assert.equal(w.entered('a', 10 * MIN), 10 * MIN);
  assert.deepEqual(w.list(10 * MIN), []);
  w.refused('a', 'Ann', undefined, 11 * MIN);
  assert.equal(w.list(11 * MIN + ValveWaiters.GONE_MS)[0]?.cellKey, null, 'a hidden tab dials once a minute');
  assert.deepEqual(w.list(11 * MIN + ValveWaiters.GONE_MS + 1), []);
});

test('finding 2152: past the longest wait they come in, the longest first, one every 30 s; 0 = never', () => {
  const w = new ValveWaiters();
  for (let t = 0; t <= 20 * MIN; t += 5_000) { w.refused('a', 'Ann', '9,9', t); if (t >= MIN) w.refused('b', 'Bo', '8,8', t); w.refused('gone', 'Gone', '7,7', 0); }
  const now = 20 * MIN;
  assert.equal(w.letIn('a', 0, now), false, 'off');
  assert.equal(w.letIn('a', 30 * MIN, now), false, 'not yet');
  assert.equal(w.letIn('c', 15 * MIN, now), false, 'not waiting');
  assert.equal(w.letIn('b', 15 * MIN, now), false, 'Ann has waited longer');
  assert.equal(w.letIn('a', 15 * MIN, now), true);
  w.entered('a', now);
  assert.equal(w.letIn('b', 15 * MIN, now + 5_000), false, 'the world pays for one area at a time');
  assert.equal(w.letIn('b', 15 * MIN, now + 30_000), true);
});

test('finding 2152: whoever has closed the page holds nobody up', () => {
  const w = new ValveWaiters();
  w.refused('a', 'Ann', '9,9', 0);
  for (let t = 1_000; t <= 2 * MIN; t += 5_000) w.refused('b', 'Bo', '8,8', t);
  assert.equal(w.letIn('b', MIN, 2 * MIN), true, 'Ann has not dialled for two minutes');
});

test('finding 2152: the minute line says how many wait and how long', () => {
  assert.deepEqual(minuteLine({ players: 200, waiting: 0, simReal: [0.93], valve: [1_510, 30] }, 20),
    { players: 200, waiting: 0, atValve: 2, valveMin: 25, simReal: 0.93, loopP99Ms: 20 });
});

test('finding 2152: on the wire: the log names who waits, and with admitMaxWaitMin they get in while it is still busy', async (t) => {
  const PASS = 'peer-secret-2152', seen: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (String(e.event).startsWith('sim.valve')) seen.push(e as never); }));
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 1000 }, simPeer: { admitHeldCellsPerPeer: 9 } } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  const first = await TestClient.connect(server.port);
  t.after(() => first.close());
  await first.joinAsNew('Pioneer');
  await first.waitEvent('PlayerList');
  first.sendCellChange('5,0', 5 * 8192 + 4096, 4096, 0);
  await first.waitUntil(() => server.world.peerHolds?.('6,1') === true, 'the 3x3 around 5,0 is held', 15_000);

  const dial = async (register: boolean): Promise<TestClient> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (register) await c.joinAsNew('Hermit');
    else { c.hello(); await c.waitJson('SessionHelloOk'); c.login('Hermit', 'hunter22'); await c.waitJson('SessionWelcome'); c.sendJson({ t: 'SessionReady' }); }
    c.sendCellChange('20,20', 20 * 8192 + 4096, 20 * 8192 + 4096, 0);
    return c;
  };
  await (await dial(true)).waitDisconnect('SERVER_FULL', 10_000);
  await (await dial(false)).waitDisconnect('SERVER_FULL', 10_000);
  assert.deepEqual(seen.map((e) => [e.event, e.player, e.cellKey, e.why]), [['sim.valve_waits', 'Hermit', '20,20', 'cells']], 'one line for the whole wait');

  server.config.simPeer.admitMaxWaitMin = 0.001; // as /live does, 60 ms
  await new Promise((r) => setTimeout(r, 100));
  const back = await dial(false);
  await back.waitUntil(() => server.roster.humansInWorld().some((p) => p.cellKey === '20,20'), 'the hermit is home', 10_000);
  assert.ok(!back.inbox.json.some((m) => m.t === 'SessionDisconnect'));
  assert.deepEqual(seen.slice(1).map((e) => [e.event, e.player, e.why]), [['sim.valve_in', 'Hermit', 'max_wait']]);
});
