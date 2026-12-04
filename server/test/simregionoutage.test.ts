// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-301: ONE REGION'S PEER DOWN. With [[simPeer.regions]], a region whose peer is gone while
// players stand in it is an outage of that region only: its players go to the reconnect screen
// after the grace, re-entering there is refused retryably until its peer is back, and players in
// the other region are never touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { EventEmitter } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join as pjoin } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { onLog } from '../src/log';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, MANIFEST } from './helpers';

const TWO_CFG = [
  { id: 'west', rects: [[-100, -100, -1, 100]] },
  { id: 'east', rects: [[0, -100, 100, 100]] },
];

function fakeChild(): ChildProcess {
  const c = new EventEmitter() as unknown as ChildProcess;
  Object.assign(c, { pid: 4245, stdout: null, stderr: null,
    kill: () => { queueMicrotask(() => c.emit('exit', 0, 'SIGTERM')); return true; } });
  return c;
}

const until = async (what: string, ok: () => boolean | Promise<boolean>, ms = 20_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) assert.fail(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};

async function regionWorld(t: test.TestContext, simPeer: Record<string, unknown>) {
  const PASS = 'peer-secret-region-outage';
  const dir = tmpDataDir();
  mkdirSync(pjoin(dir, 'gamedata'), { recursive: true });
  for (const f of ['Morrowind.esm', 'Morrowind.bsa']) writeFileSync(pjoin(dir, 'gamedata', f), 'x');
  const spawned: string[] = [];
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 100000 } as never,
      simPeer: { regions: TWO_CFG, warmSpare: false, refuseJoinsAfterSec: 0, outageGraceSec: 1,
        exitAfterUnsimulatedSec: 0, ...simPeer } as never },
    simPeerSpawner: (key) => { spawned.push(key); return fakeChild(); } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  server.config.simPeer.binary = '/bin/true';
  await until('west spawned', () => spawned.includes('west'));
  const west = await TestClient.simPeer(server.port, PASS, 'simpeer-west'); // the supervisor's own west peer
  t.after(() => west.close());
  const join = async (name: string, cell: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { welcome } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(cell, 1, 1, 0);
    return { c, token: String(welcome['sessionToken']) };
  };
  return { server, PASS, spawned, join };
}

test('on the wire: one region down evicts only its players after the grace, refuses their re-entry, and lets them back once its peer is in', async (t) => {
  const events: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (/^sim\./.test(String(e.event))) events.push(e); }));
  const { server, PASS, spawned, join } = await regionWorld(t, {});
  const w = await join('Westerner', '-5,0');
  const e = await join('Easterner', '5,0');
  // The east peer is wanted (a fake that never says hello): east is needed with no peer.
  await until('east spawned', () => spawned.includes('east'), 15_000);
  const bye = await e.c.waitJson('SessionDisconnect', 15_000);
  assert.equal(bye['code'], 'SHUTDOWN');
  assert.equal(bye['recovering'], true, 'the reconnect screen, retryable');
  srcMatch(String(bye['detail']), /part of the world is recovering.*automatically/);
  const evict = events.find((x) => x.event === 'sim.outage_evict');
  assert.equal(evict?.['region'], 'east');
  assert.equal(evict?.['players'], 1);
  await new Promise((r) => setTimeout(r, 2_500)); // two more health ticks
  assert.equal(w.c.ws.readyState, w.c.ws.OPEN, 'the west player is unaffected');
  const whole = events.filter((x) => x.event === 'sim.state' && x['region'] === undefined).map((x) => x['to']);
  assert.equal(whole[whole.length - 1], 'up', 'the world as a whole stays simulated (west is up): ' + whole.join(','));
  assert.ok(!whole.slice(whole.indexOf('up')).some((s) => s !== 'up'), 'and never leaves up: ' + whole.join(','));

  // Re-entry in the dead region: the outage outlives its players leaving; refused, retryable.
  const again = await TestClient.connect(server.port);
  t.after(() => again.close());
  again.hello(MANIFEST);
  await again.waitJson('SessionHelloOk');
  again.sendJson({ t: 'SessionResume', token: e.token });
  const w2 = await again.waitJson('SessionWelcome');
  again.sendJson({ t: 'SessionReady' });
  const refused = await again.waitJson('SessionDisconnect');
  assert.equal(refused['recovering'], true, 'refused while east is still down');
  again.close();

  // The east peer comes up (still wanted, though nobody stands there): they get back in.
  const east = await TestClient.simPeer(server.port, PASS, 'simpeer-east');
  t.after(() => east.close());
  await until('east up', () => events.some((x) => x.event === 'sim.state' && x['region'] === 'east' && x['to'] === 'up'));
  const back = await TestClient.connect(server.port);
  t.after(() => back.close());
  back.hello(MANIFEST);
  await back.waitJson('SessionHelloOk');
  back.sendJson({ t: 'SessionResume', token: String(w2['sessionToken']) });
  await back.waitJson('SessionWelcome');
  back.sendJson({ t: 'SessionReady' });
  await back.waitEvent('PlayerList');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(back.ws.readyState, back.ws.OPEN, 'in the world again, with no server restart');
});

test('on the wire: regionOutageAction = "keep" leaves the region\'s players in (frozen NPCs) past the grace', async (t) => {
  const events: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (/^sim\./.test(String(e.event))) events.push(e); }));
  const { spawned, join } = await regionWorld(t, { regionOutageAction: 'keep' });
  const e = await join('Easterner', '5,0');
  await until('east spawned', () => spawned.includes('east'), 15_000);
  await until('east recovering', () => events.some((x) => x.event === 'sim.state' && x['region'] === 'east' && x['to'] === 'recovering'), 10_000);
  await new Promise((r) => setTimeout(r, 4_500));
  assert.equal(e.c.ws.readyState, e.c.ws.OPEN, 'kept');
  assert.ok(!events.some((x) => x.event === 'sim.outage_evict'));
  // A client claim standing in for the simulation, in the dead region's unheld cell, is held.
  e.c.sendEvent('ObjectSpawnRequest', { tempId: 0, actor: true, recordId: 'dremora_lord', x: 1, y: 1, z: 0, rotZ: 0, cellKey: '5,0', count: 1 });
  assert.equal(((await e.c.waitEvent('ObjectSpawnRefused')).value as { reason: string }).reason, 'unsimulated');
});

// OT3-301 item 2: the warm spare covers the DEFAULT region too. Its peer crashes; the hello'd
// spare is re-keyed to it on the next pass instead of a cold start.
test('on the wire: a dead default-region peer is replaced by the warm spare', async (t) => {
  const PASS = 'peer-secret-spare-default';
  const children = new Map<string, ChildProcess>();
  const names: string[] = [];
  const events: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (/^simpeer\.(spare_promoted|promoted|crashed)$/.test(String(e.event))) events.push(e); }));
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 32 },
      simPeer: { regions: TWO_CFG, warmSpare: true, maxPeers: 4 } as never },
    simPeerSpawner: (key, env) => { const c = fakeChild(); children.set(key, c); names.push(String(env['OPENMW_MP_NAME'])); return c; } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  server.config.simPeer.binary = '/bin/true';
  await until('west spawned', () => children.has('west'));
  const west = await TestClient.simPeer(server.port, PASS, 'simpeer-west');
  await until('spare spawned', () => children.has('spare'), 15_000);
  const spare = await TestClient.simPeer(server.port, PASS, 'simpeer-spare');
  t.after(() => spare.close());
  // The default region's peer dies (the process exits, its socket closes).
  west.close();
  children.get('west')!.emit('exit', 1, null);
  await until('spare promoted into the default region', () => events.some((e) => e.event === 'simpeer.spare_promoted' && e['region'] === 'west'), 10_000);
  assert.ok(events.some((e) => e.event === 'simpeer.promoted' && e['to'] === 'west'));
  // The promoted spare now simulates the default region: a player there is anchored on it.
  const p = await TestClient.connect(server.port);
  t.after(() => p.close());
  await p.joinAsNew('Westerner');
  await p.waitEvent('PlayerList');
  p.sendCellChange('-5,0', 1, 1, 0);
  await spare.waitEvent('SimAnchors', (v) => (v as { anchors: unknown[] }).anchors.length >= 1, 10_000);
  // The next spare logs in under a name of its own: reusing 'simpeer-spare' superseded the
  // promoted peer's session and handed its account back to the spare key.
  await until('a new spare spawned', () => names.length === 3, 10_000);
  assert.deepEqual(names, ['simpeer-west', 'simpeer-spare', 'simpeer-spare-2']);
  const spare2 = await TestClient.simPeer(server.port, PASS, 'simpeer-spare-2');
  t.after(() => spare2.close());
  await new Promise((r) => setTimeout(r, 2_500));
  assert.equal(spare.ws.readyState, spare.ws.OPEN, 'the promoted peer keeps its session');
  assert.ok(!spare2.inbox.events.some((x) => x.name === 'SimAnchors' && (x.value as { anchors: unknown[] }).anchors.length > 0),
    'the new spare holds nothing');
});
