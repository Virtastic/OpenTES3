// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: an actor a character's client-run script places (PlaceAtPC on GetPCSleep: the Dark
// Brotherhood assassin) is PRIVATE to that character's world. Two sleepers in one inn get one
// each; a bystander is shown neither; the owner leaving removes theirs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { metrics } from '../src/metrics';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-278';
const CELL = '0,0';
const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));

async function rig(t: test.TestContext) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return { c, id: playerId };
  };
  const a = await join('Ann');
  const b = await join('Ben');
  const x = await join('Xan'); // a bystander, awake
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  return { server, a, b, x, peer };
}

const sleepSpawn = { tempId: 0, actor: true, recordId: 'db_assassin1', cellKey: CELL, x: 10, y: 0, z: 0, rotZ: 0, count: 1 };
const placesOf = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'ObjectPlace').map((e) => (e.value as { netId: number }).netId);

test('two sleepers in one inn get a private assassin each; the bystander sees neither', async (t) => {
  const { a, b, x, peer } = await rig(t);
  a.c.sendEvent('ObjectSpawnRequest', sleepSpawn);
  b.c.sendEvent('ObjectSpawnRequest', { ...sleepSpawn, x: 20 });
  await peer.waitUntil(() => peer.inbox.events.filter((e) => e.name === 'QuestSpawn').length >= 2, 'two asks');
  const asks = peer.inbox.events.filter((e) => e.name === 'QuestSpawn').map((e) => e.value as Record<string, unknown>);
  assert.deepEqual(asks.map((s) => s['forId']).sort(), [a.id, b.id].sort(), 'one per requesting character, no dedupe');
  assert.ok(asks.every((s) => s['private'] === true), 'the peer is told it is private');

  // The peer names each one back for its owner.
  const name = async (forId: number, tempId: number) => {
    peer.sendEvent('ObjectSpawnRequest', { ...sleepSpawn, tempId, forId });
    return ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId;
  };
  a.c.inbox.events.length = b.c.inbox.events.length = x.c.inbox.events.length = 0;
  const netA = await name(a.id, 901);
  const netB = await name(b.id, 902);
  await settle();
  assert.deepEqual(placesOf(a.c), [netA], 'Ann is shown her assassin only');
  assert.deepEqual(placesOf(b.c), [netB], 'Ben is shown his only');
  assert.deepEqual(placesOf(x.c), [], 'the awake bystander is shown neither');

  // ...nor on a cell (re)load.
  x.c.inbox.events.length = 0;
  x.c.sendEvent('ResyncRequest', { cellKey: CELL });
  const st = (await x.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { placed: { netId: number }[] };
  assert.deepEqual(st.placed.map((p) => p.netId).filter((n) => n === netA || n === netB), []);
  a.c.inbox.events.length = 0;
  a.c.sendEvent('ResyncRequest', { cellKey: CELL });
  const sa = (await a.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { placed: { netId: number; owner?: unknown }[] };
  assert.deepEqual(sa.placed.map((p) => p.netId).filter((n) => n === netA || n === netB), [netA]);
  assert.ok(sa.placed.every((p) => p.owner === undefined), 'the owner never goes on the wire');

  // Ann leaves the world: her assassin goes (the holder is told to delete it), Ben's stays.
  const before = metrics.privateSpawns.get({ result: 'owner_left' }) ?? 0;
  peer.inbox.events.length = 0;
  a.c.close();
  await peer.waitEvent('ObjectDelete', (v) => (v as { net?: number }).net === netA, 3000);
  assert.equal(metrics.privateSpawns.get({ result: 'owner_left' }), before + 1);
  await settle();
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ObjectDelete' && (e.value as { net?: number }).net === netB).length, 0);
});

test('a holder naming an actor nobody asked for (forId spoofed or stale) gets an ordinary shared one', async (t) => {
  const { x, peer } = await rig(t);
  x.c.inbox.events.length = 0;
  peer.sendEvent('ObjectSpawnRequest', { ...sleepSpawn, tempId: 903, forId: 4242 });
  const netId = ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 903)).value as { netId: number }).netId;
  await x.c.waitEvent('ObjectPlace', (v) => (v as { netId: number }).netId === netId);
});

// Finding 120 (OT3-1584): the Dome of Serlyn fabricant machine (sotha_machine1, client class)
// places a fabricant on EVERY friend's engine; each is private to its character's world. On the
// peer they stood untagged (an unphased cell), so a friend's avatar fought fabricants their client
// was never shown. Each is now tagged with its world's own key, and only that world's avatars carry it.
test('finding 120: two friends at the fabricant machine: each fabricant meets only its own world on the peer', async (t) => {
  const { a, b, x, peer } = await rig(t);
  const fab = { ...sleepSpawn, recordId: 'fabricant_machine_1' };
  a.c.sendEvent('ObjectSpawnRequest', fab);
  b.c.sendEvent('ObjectSpawnRequest', fab);
  await peer.waitUntil(() => peer.inbox.events.filter((e) => e.name === 'QuestSpawn').length >= 2, 'two asks');
  const asks = peer.inbox.events.filter((e) => e.name === 'QuestSpawn').map((e) => e.value as Record<string, unknown>);
  const keyOf = (forId: number) => asks.find((s) => s['forId'] === forId)?.['phase'];
  assert.ok(typeof keyOf(a.id) === 'string' && String(keyOf(a.id)).startsWith('own:'), 'Ann\'s fabricant is tagged with her world');
  assert.ok(typeof keyOf(b.id) === 'string' && keyOf(b.id) !== keyOf(a.id), 'Ben\'s with his, not Ann\'s');

  const own = () => new Map(peer.inbox.events.filter((e) => e.name === 'AvatarOwn')
    .map((e) => e.value as { id: number; own: string }).map((v) => [v.id, v.own]));
  assert.equal(own().size, 0, 'no avatar is tagged before a spawn is named');
  peer.sendEvent('ObjectSpawnRequest', { ...fab, tempId: 911, forId: a.id });
  await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 911);
  await peer.waitUntil(() => own().get(a.id) === keyOf(a.id), 'Ann\'s avatar carries her key');
  assert.equal(own().get(b.id), undefined, 'Ben\'s avatar does not meet Ann\'s fabricant');
  assert.equal(own().get(x.id), undefined, 'nor the bystander\'s');
  peer.sendEvent('ObjectSpawnRequest', { ...fab, tempId: 912, forId: b.id });
  await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 912);
  await peer.waitUntil(() => own().get(b.id) === keyOf(b.id), 'Ben\'s avatar carries his own key');
  assert.equal(own().get(a.id), keyOf(a.id));
  assert.equal(own().get(x.id), undefined);
});

// Finding 121 (OT3-1063): a summon a private spawn casts (the peer's summoner tagged own:<world>,
// actors.lua inheritSpawnerPhases) came back with phases ['own:<world>']. No viewer's phase is that
// key, so it was shown to nobody, its owner included: an invisible attacker. It is private to that
// world now: the owner sees it, the friend and the bystander do not.
test('finding 121: a summon of a private spawn is private to its world, shown to the owner', async (t) => {
  const { a, b, x, peer } = await rig(t);
  a.c.sendEvent('ObjectSpawnRequest', sleepSpawn);
  await peer.waitUntil(() => peer.inbox.events.some((e) => e.name === 'QuestSpawn'), 'the ask');
  const key = (peer.inbox.events.find((e) => e.name === 'QuestSpawn')!.value as { phase: string }).phase;
  peer.sendEvent('ObjectSpawnRequest', { ...sleepSpawn, tempId: 921, forId: a.id });
  await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 921);
  a.c.inbox.events.length = b.c.inbox.events.length = x.c.inbox.events.length = 0;
  peer.sendEvent('ObjectSpawnRequest', { ...sleepSpawn, recordId: 'bonewalker_summon', tempId: 922, phases: [key] });
  const net = ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 922)).value as { netId: number }).netId;
  await a.c.waitEvent('ObjectPlace', (v) => (v as { netId: number }).netId === net);
  await settle();
  assert.ok(!placesOf(b.c).includes(net), 'the friend is not shown Ann\'s assassin\'s summon');
  assert.ok(!placesOf(x.c).includes(net), 'nor the bystander');
  // A forged own: key for a world with no private spawn names nothing private (an ordinary spawn).
  peer.sendEvent('ObjectSpawnRequest', { ...sleepSpawn, recordId: 'bonewalker_summon', tempId: 923, phases: ['own:nobody'] });
  const net2 = ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 923)).value as { netId: number }).netId;
  await x.c.waitEvent('ObjectPlace', (v) => (v as { netId: number }).netId === net2);
});

// Finding 2940: after the release from jail one stands in the same cell again (Seyda Neen): the page is told anew who is near,
// their own assassin among them, and told where they are when the tab shows again.
test('finding 2940: a jump within the cell tells the page anew who is near, one\'s own attacker included', async (t) => {
  const { a, x, peer } = await rig(t);
  a.c.sendEvent('ObjectSpawnRequest', sleepSpawn);
  await peer.waitEvent('QuestSpawn');
  peer.sendEvent('ObjectSpawnRequest', { ...sleepSpawn, tempId: 931, forId: a.id });
  const netId = ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 931)).value as { netId: number }).netId;
  await settle();
  const shown = async (who: typeof a): Promise<number[]> => {
    who.c.inbox.events.length = 0;
    who.c.sendCellChange(CELL, 400, 300, 0); // the jail's door
    const st = (await who.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { placed: { netId: number }[] };
    return st.placed.map((p) => p.netId);
  };
  assert.ok((await shown(a)).includes(netId), 'their attacker is in the list');
  assert.ok(!(await shown(x)).includes(netId), 'and in nobody else\'s');
});

// Finding 2941: the one who interrupts a rest stands up to 220 units from the sleeper, and a cell's border may lie between. The
// simulator names them in the cell they stand in; the ask was filed under the sleeper's: "nobody asked for this".
test('finding 2941: an ambusher over the cell\'s border is the sleeper\'s, not everybody\'s', async (t) => {
  const { a, b, x, peer } = await rig(t);
  peer.sendCellChange('1,0', 8200, 0, 0);
  a.c.sendEvent('ObjectSpawnRequest', { ...sleepSpawn, x: 8300 }); // the sleeper lies in 0,0, close to 1,0
  await peer.waitEvent('QuestSpawn');
  const unasked = metrics.privateSpawns.get({ result: 'unasked' }) ?? 0;
  for (const c of [a.c, b.c, x.c]) c.inbox.events.length = 0;
  peer.sendEvent('ObjectSpawnRequest', { ...sleepSpawn, cellKey: '1,0', x: 8300, tempId: 941, forId: a.id });
  const netId = ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 941)).value as { netId: number }).netId;
  await settle();
  assert.deepEqual(placesOf(a.c), [netId], 'the sleeper is shown who came');
  assert.deepEqual([...placesOf(b.c), ...placesOf(x.c)], [], 'who shares nothing with them is not');
  assert.equal(metrics.privateSpawns.get({ result: 'unasked' }) ?? 0, unasked);
  // The ask is spent: a second body under it is nobody's.
  peer.sendEvent('ObjectSpawnRequest', { ...sleepSpawn, cellKey: '1,0', x: 8300, tempId: 942, forId: a.id });
  await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 942);
  assert.equal(metrics.privateSpawns.get({ result: 'unasked' }) ?? 0, unasked + 1);
  // Nor does an ask far away count.
  a.c.sendEvent('ObjectSpawnRequest', { ...sleepSpawn, recordId: 'db_assassin2' });
  await peer.waitEvent('QuestSpawn', (v) => (v as { recordId: string }).recordId === 'db_assassin2');
  peer.sendEvent('ObjectSpawnRequest', { ...sleepSpawn, recordId: 'db_assassin2', cellKey: '3,0', x: 24600, tempId: 943, forId: a.id });
  await settle();
  assert.equal(metrics.privateSpawns.get({ result: 'unasked' }) ?? 0, unasked + 2);
});
