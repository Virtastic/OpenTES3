// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-292: a client-class script's OnDeath is delivered (ActorOnDeath) once per death to the
// humans the kill credit names, and to nobody else; a world script's StartScript of a client
// script on the peer reaches the causing player's client only (PeerScriptStart -> ClientScriptStart).

import { tmpDir } from './tmpdirs';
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
  const dir = tmpDir('pt-');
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
    c.playerId = (await c.joinAsNew(name)).playerId;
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

test('OnDeath is the fighter\'s: a bystander in the same cell is not granted; no human fighter = every witness', async (t) => {
  const { server, peer, epoch, near } = await scene(t, true);
  const side = await TestClient.connect(server.port);
  t.after(() => side.close());
  side.playerId = (await side.joinAsNew('Side')).playerId;
  await side.waitEvent('JournalSync');
  side.sendCellChange('0,0', 0, 0, 0);
  await side.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === '0,0');
  // The peer saw Near's blow (its avatar, summon or follower: ActorDeath `hitters`).
  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch, ref: REF, killerPlayerId: peer.playerId, deathNo: 1,
    killedRecordId: 'smuggler', hitters: [near.playerId] });
  assert.deepEqual((await near.waitEvent('ActorOnDeath')).value, { ref: REF, cellKey: '0,0' });
  // A guard's kill (no human fought it): everyone who saw it, as vanilla counts it for its one player.
  const REF2 = { __refnum: { index: 43, contentFile: 0 } };
  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch, ref: REF2, killerPlayerId: peer.playerId, deathNo: 1, killedRecordId: 'rat' });
  await side.waitEvent('ActorOnDeath', (v) => JSON.stringify((v as { ref?: unknown }).ref) === JSON.stringify(REF2));
  await near.waitEvent('ActorOnDeath', (v) => JSON.stringify((v as { ref?: unknown }).ref) === JSON.stringify(REF2));
  const forRef = (c: TestClient, r: unknown) =>
    c.inbox.events.filter((e) => e.name === 'ActorOnDeath' && JSON.stringify((e.value as { ref?: unknown }).ref) === JSON.stringify(r)).length;
  assert.equal(forRef(side, REF), 0, 'the bystander never gets the fighter\'s OnDeath');
  assert.equal(forRef(near, REF), 0, 'the fighter gets it exactly once (waitEvent took the one)');
});

// The vampire clans' cattle (docs/quest-audit/guilds.md): VA_VampHunter 110, VA_VampCountess 70 and VA_VampAmulet 50
// (the right to feed from them is lost) are written by cattleScript's OnDeath, and cattle exist only as levelled spawns: a runtime body with a net id.
test('OnDeath of a levelled spawn is its fighter\'s too, named by its net id', async (t) => {
  const { server, peer, epoch, near } = await scene(t, true);
  const side = await TestClient.connect(server.port);
  t.after(() => side.close());
  side.playerId = (await side.joinAsNew('Side')).playerId;
  await side.waitEvent('JournalSync');
  side.sendCellChange('0,0', 0, 0, 0);
  await side.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === '0,0');
  peer.sendEvent('ObjectSpawnRequest', { tempId: 7, recordId: 'cattle_arg_m01', cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1, actor: true });
  const net = ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 7)).value as { netId: number }).netId;
  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch, net, killerPlayerId: peer.playerId, deathNo: 1, killedRecordId: 'cattle_arg_m01', lev: true, hitters: [near.playerId] });
  assert.deepEqual((await near.waitEvent('ActorOnDeath')).value, { net, cellKey: '0,0' });
  await side.waitEvent('ActorDeath');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(count(side, 'ActorOnDeath'), 0, 'the clan member beside them has not killed one');
});

// OT3-616 (s430): a hostile NPC swung at the bystander (ActorAI combat), the killer's blows
// are the peer's `hitters`. Being attacked is not fighting: the bystander gets no OnDeath.
test('OnDeath: a bystander the NPC attacked is not a fighter when the killer\'s blows are known', async (t) => {
  const { server, peer, epoch, near } = await scene(t, true);
  const side = await TestClient.connect(server.port);
  t.after(() => side.close());
  side.playerId = (await side.joinAsNew('Side')).playerId;
  await side.waitEvent('JournalSync');
  side.sendCellChange('0,0', 0, 0, 0);
  await side.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === '0,0');
  // She targets Side (and is still on Side at her death); Near kills her.
  peer.sendEvent('ActorAI', { cellKey: '0,0', epoch, ref: REF, combat: side.playerId });
  await near.waitEvent('ActorAI', (v) => (v as { combat?: unknown }).combat === side.playerId);
  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch, ref: REF, killerPlayerId: peer.playerId, deathNo: 1,
    killedRecordId: 'smuggler', hitters: [near.playerId] });
  await near.waitEvent('ActorOnDeath');
  await side.waitEvent('ActorDeath');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(count(side, 'ActorOnDeath'), 0, 'the attacked bystander is not granted the killer\'s OnDeath');
  // Nobody landed a blow (a peer without `hitters`): the one it fought is still its fighter.
  const REF3 = { __refnum: { index: 44, contentFile: 0 } };
  peer.sendEvent('ActorAI', { cellKey: '0,0', epoch, ref: REF3, combat: side.playerId });
  await near.waitEvent('ActorAI', (v) => JSON.stringify((v as { ref?: unknown }).ref) === JSON.stringify(REF3));
  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch, ref: REF3, killerPlayerId: peer.playerId, deathNo: 1, killedRecordId: 'smuggler' });
  await side.waitEvent('ActorOnDeath', (v) => JSON.stringify((v as { ref?: unknown }).ref) === JSON.stringify(REF3));
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(near.inbox.events.filter((e) => e.name === 'ActorOnDeath' && JSON.stringify((e.value as { ref?: unknown }).ref) === JSON.stringify(REF3)).length, 0,
    'with no blow known, the target owns it and the watcher does not');
});

test('deathOwners: fighters, a summon\'s owner and the party sharing the kill own it; bystanders never (any mode)', async () => {
  const { KillEffects } = await import('../src/core/killeffects');
  const killer = fake(1, '0,0'), mate = fake(2, '0,0'), summoner = fake(3, '0,0'), stranger = fake(4, '0,0');
  for (const mode of ['off', 'observe', 'enforce'] as const) {
    const k = new KillEffects({
      mode: () => mode, isKillStage: () => false, isKillGlobal: () => false,
      sharesKill: (killerId, m) => killerId === 1 && m.id === 2, // the OT3-90 party rule
    });
    const all = [killer, mate, summoner, stranger];
    const by = (r: { owners: Player[]; bystanders: Player[] }) => ({ owners: r.owners.map((p) => p.id), bystanders: r.bystanders.map((p) => p.id) });
    assert.deepEqual(by(k.deathOwners({ recordId: 'x', cellKey: '0,0', foe: 1 }, all)), { owners: [1, 2], bystanders: [3, 4] }, mode);
    // The peer names the player whose summon landed the blow (hitters).
    assert.deepEqual(by(k.deathOwners({ recordId: 'x', cellKey: '0,0', hitters: [3] }, all)), { owners: [3], bystanders: [1, 2, 4] }, mode);
    assert.deepEqual(by(k.deathOwners({ recordId: 'x', cellKey: '0,0' }, all)), { owners: [1, 2, 3, 4], bystanders: [] }, mode);
  }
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

  // `x->StartScript`: x travels to the causer (who can see its cell); from afar it starts untargeted.
  const X = { __refnum: { index: 7, contentFile: 0 } };
  q.handleEvent(peerP, 'PeerScriptStart', ev({ script: 'DBAttackScript', by: 1, ref: X, cellKey: '0,0' }));
  q.handleEvent(peerP, 'PeerScriptStart', ev({ script: 'DBAttackScript', by: 1, ref: X, cellKey: '40,40' }));
  assert.deepEqual(sentOf(a, 'ClientScriptStart').slice(1), [
    { script: 'dbattackscript', ref: X, cellKey: '0,0' },
    { script: 'dbattackscript' },
  ]);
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

// ---------------------------------------------------------------- PeerMurder (unit, OT3-451)

test('OnMurder goes to the murderer the peer names, nobody else; a human cannot forge it', () => {
  const players = new Map<number, Player>();
  const roster = { get: (id: number) => players.get(id), inWorld: () => [...players.values()] } as unknown as Roster;
  const peerP = fake(99, '0,0', true);
  const a = fake(1, '0,0'), b = fake(2, '0,0');
  for (const p of [peerP, a, b]) players.set(p.id, p);
  const q = new Quests({ roster } as unknown as ConstructorParameters<typeof Quests>[0]);
  const ev = (o: Record<string, unknown>) => new Map(Object.entries(o)) as never;
  const V = { __refnum: { index: 9, contentFile: 0 } };

  q.handleEvent(peerP, 'PeerMurder', ev({ ref: V, cellKey: 'ald-ruhn, athyn sarethi', by: 1 }));
  assert.deepEqual(sentOf(a, 'ActorOnMurder'), [{ ref: V, cellKey: 'ald-ruhn, athyn sarethi' }]);
  assert.deepEqual(sentOf(b, 'ActorOnMurder'), [], 'a bystander in the same cell gets nothing');

  q.handleEvent(a, 'PeerMurder', ev({ ref: V, cellKey: '0,0', by: 2 })); // a human cannot
  q.handleEvent(peerP, 'PeerMurder', ev({ ref: V, cellKey: '0,0' })); // no causer
  q.handleEvent(peerP, 'PeerMurder', ev({ ref: V, cellKey: '0,0', by: 77 })); // gone
  q.handleEvent(peerP, 'PeerMurder', ev({ cellKey: '0,0', by: 2 })); // no ref
  assert.equal(sentOf(a, 'ActorOnMurder').length, 1);
  assert.deepEqual(sentOf(b, 'ActorOnMurder'), []);
  assert.deepEqual(sentOf(peerP, 'ActorOnMurder'), []);
});

// ---------------------------------------------------------------- PeerKnockout (unit, OT3-451)

test('OnKnockout goes to the fighters (the peer\'s hitters), not a watcher at the same duel; once per knockout', async () => {
  const { KillEffects } = await import('../src/core/killeffects');
  const players = new Map<number, Player>();
  const roster = { get: (id: number) => players.get(id), inWorld: () => [...players.values()] } as unknown as Roster;
  const peerP = fake(99, '0,0', true);
  const a = fake(1, '0,0'), b = fake(2, '0,0'), far = fake(3, '30,30');
  for (const p of [peerP, a, b, far]) players.set(p.id, p);
  const killEffects = new KillEffects({ mode: () => 'observe', isKillStage: () => false, isKillGlobal: () => false, sharesKill: () => false });
  let on = true;
  const q = new Quests({ roster, killEffects, scriptClasses: () => (on ? { world: [], client: ['ondresneranoscript'], both: [] } : undefined) } as unknown as ConstructorParameters<typeof Quests>[0]);
  const ev = (o: Record<string, unknown>) => new Map(Object.entries(o)) as never;
  const N = { __refnum: { index: 11, contentFile: 0 } };
  const hitters = new Map([[1, 1]]);

  q.handleEvent(peerP, 'PeerKnockout', ev({ ref: N, cellKey: '0,0', hitters, recordId: 'ondres nerano' }));
  assert.deepEqual(sentOf(a, 'ActorOnKnockout'), [{ ref: N, cellKey: '0,0' }]);
  assert.deepEqual(sentOf(b, 'ActorOnKnockout'), [], 'a watcher in the same room is a bystander');
  assert.deepEqual(sentOf(far, 'ActorOnKnockout'), []);
  q.handleEvent(peerP, 'PeerKnockout', ev({ ref: N, cellKey: '0,0', hitters, recordId: 'ondres nerano' }));
  assert.equal(sentOf(a, 'ActorOnKnockout').length, 1, 'a second report of the same knockout grants nothing');

  // No human fought it: every witness who sees the cell (as for OnDeath).
  const M = { __refnum: { index: 12, contentFile: 0 } };
  q.handleEvent(peerP, 'PeerKnockout', ev({ ref: M, cellKey: '0,0', recordId: 'garding' }));
  assert.equal(sentOf(a, 'ActorOnKnockout').length, 2);
  assert.equal(sentOf(b, 'ActorOnKnockout').length, 1);
  assert.deepEqual(sentOf(far, 'ActorOnKnockout'), []);

  // A human cannot report one; with the class table off nothing is granted.
  const K = { __refnum: { index: 13, contentFile: 0 } };
  q.handleEvent(a, 'PeerKnockout', ev({ ref: K, cellKey: '0,0', hitters: new Map([[1, 2]]) }));
  on = false;
  q.handleEvent(peerP, 'PeerKnockout', ev({ ref: K, cellKey: '0,0', hitters: new Map([[1, 2]]) }));
  assert.equal(sentOf(b, 'ActorOnKnockout').length, 1);
  assert.deepEqual(sentOf(peerP, 'ActorOnKnockout'), []);
});
