// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-292: a client-class script's OnDeath is delivered (ActorOnDeath) once per death to the
// humans the kill credit names, and to nobody else; a world script's StartScript of a client
// script on the peer reaches the causing player's client only (PeerScriptStart -> ClientScriptStart).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { Quests } from '../src/core/quests';
import type { Player, Roster } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const REF = { __refnum: { index: 42, contentFile: 0 } };

async function boot(t: { after(fn: () => unknown): void }, on: boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'pt-'));
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify({ smugglerdeath: { run: 'client' }, lookout: { run: 'world' } }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  try {
    const server = await startServer({
      requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, sharing: { scriptClasses: on } },
    });
    t.after(() => server.close());
    return server;
  } finally {
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
}

const count = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).length;

async function scene(t: { after(fn: () => unknown): void }, on: boolean) {
  const server = await boot(t, on);
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('PlayerCellChange');
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant')).value as { epoch: number }).epoch;
  const join = async (name: string, cellKey: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('JournalSync');
    c.sendCellChange(cellKey, 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === cellKey);
    return c;
  };
  const near = await join('Near', '0,0');
  const far = await join('Far', '30,30');
  return { server, peer, epoch, near, far };
}

test('OnDeath goes once to the credited humans only; a duplicate death and a forged one give nothing', async (t) => {
  const { peer, epoch, near, far } = await scene(t, true);
  // A human that does not hold the cell cannot report the death (holder-only), so no grant.
  near.sendEvent('ActorDeath', { cellKey: '0,0', epoch, ref: REF, killerPlayerId: near.playerId, deathNo: 1, killedRecordId: 'smuggler' });
  near.sendEvent('ChatSend', { text: 'fence1', channel: 'global' });
  await near.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence1');
  assert.equal(count(near, 'ActorOnDeath'), 0, 'a forged death grants nothing');

  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch, ref: REF, killerPlayerId: peer.playerId, deathNo: 1, killedRecordId: 'smuggler' });
  const g = await near.waitEvent('ActorOnDeath');
  assert.deepEqual(g.value, { ref: REF, cellKey: '0,0' });
  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch, ref: REF, killerPlayerId: peer.playerId, deathNo: 1, killedRecordId: 'smuggler' });
  peer.sendEvent('ChatSend', { text: 'fence2', channel: 'global' });
  await near.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence2');
  await far.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence2');
  assert.equal(count(near, 'ActorOnDeath'), 0, 'exactly once: the duplicate is deduped with the death');
  assert.equal(count(far, 'ActorOnDeath'), 0, 'a human who did not see it is not credited');
  assert.equal(count(peer, 'ActorOnDeath'), 0, 'never to the peer');
});

test('switch off: no ActorOnDeath at all', async (t) => {
  const { peer, epoch, near } = await scene(t, false);
  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch, ref: REF, deathNo: 1, killedRecordId: 'smuggler' });
  await near.waitEvent('WorldKillCount');
  assert.equal(count(near, 'ActorOnDeath'), 0);
});

// ---------------------------------------------------------------- PeerScriptStart (unit)

type Sent = { name: string; body: Record<string, unknown> };
function fake(id: number, cellKey: string, system = false): Player {
  const sent: Sent[] = [];
  return {
    id, name: `P${id}`, accountKey: `p${id}`, charId: `p${id}`, inWorld: true, cellKey, system,
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent },
  } as unknown as Player;
}
const sentOf = (p: Player, name: string) =>
  (p.peer as unknown as { sent: Sent[] }).sent.filter((e) => e.name === name).map((e) => e.body);

test('a peer-started client script goes to the causer only; unattributed and forged ones start nowhere', async () => {
  const { metrics } = await import('../src/metrics');
  const players = new Map<number, Player>();
  const roster = { get: (id: number) => players.get(id), inWorld: () => [...players.values()] } as unknown as Roster;
  const peerP = fake(99, '0,0', true);
  const a = fake(1, '0,0'), b = fake(2, '0,0');
  for (const p of [peerP, a, b]) players.set(p.id, p);
  const q = new Quests({ roster } as unknown as ConstructorParameters<typeof Quests>[0]);
  const ev = (o: Record<string, unknown>) => new Map(Object.entries(o)) as never;
  const unattributed = () => metrics.eventCausers.get({ event: 'PeerScriptStart', source: 'unattributed' }) ?? 0;
  const before = unattributed();

  q.handleEvent(peerP, 'PeerScriptStart', ev({ script: 'CouncilorTopicsHlaalu', by: 1 }));
  assert.deepEqual(sentOf(a, 'ClientScriptStart'), [{ script: 'councilortopicshlaalu' }]);
  assert.deepEqual(sentOf(b, 'ClientScriptStart'), []);

  q.handleEvent(peerP, 'PeerScriptStart', ev({ script: 'dbattackscript' })); // no causer
  q.handleEvent(peerP, 'PeerScriptStart', ev({ script: 'dbattackscript', by: 77 })); // gone
  q.handleEvent(a, 'PeerScriptStart', ev({ script: 'dbattackscript', by: 2 })); // a human cannot
  q.handleEvent(peerP, 'PeerScriptStart', ev({ script: 'bad;id', by: 1 }));
  assert.equal(sentOf(a, 'ClientScriptStart').length, 1);
  assert.deepEqual(sentOf(b, 'ClientScriptStart'), []);
  assert.deepEqual(sentOf(peerP, 'ClientScriptStart'), []);
  assert.equal(unattributed(), before + 1, 'the unattributed start is counted');
});

test('sendOnDeath: only with the table shipped, each credited human once, never a peer or bot', () => {
  const players = new Map<number, Player>();
  const roster = { get: (id: number) => players.get(id) } as unknown as Roster;
  const peerP = fake(99, '0,0', true);
  const a = fake(1, '0,0'), b = fake(2, '0,0');
  for (const p of [peerP, a, b]) players.set(p.id, p);
  let on = false;
  const q = new Quests({ roster, scriptClasses: () => (on ? { world: [], client: ['x'], both: [] } : undefined) } as unknown as ConstructorParameters<typeof Quests>[0]);
  q.sendOnDeath('0,0', { ref: REF }, [1, 99]);
  assert.deepEqual(sentOf(a, 'ActorOnDeath'), []);
  on = true;
  q.sendOnDeath('0,0', { ref: REF }, [1, 1, 99, 5]);
  assert.deepEqual(sentOf(a, 'ActorOnDeath'), [{ ref: REF, cellKey: '0,0' }]);
  assert.deepEqual(sentOf(b, 'ActorOnDeath'), []);
  assert.deepEqual(sentOf(peerP, 'ActorOnDeath'), []);
});
