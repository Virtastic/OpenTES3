// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 746): "Stay" is one of the two things to say to a rat bought from Rerlas Mon. A private
// spawn was kept only while it followed its buyer, so a pack rat told to stay was deleted, with all it
// carried: at the next logout, or 15 minutes after it was bought.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const ask = { tempId: 0, actor: true, recordId: 'rat_pack_rerlas', cellKey: CELL, x: 10, y: 0, z: 0, rotZ: 0, count: 1 };
const key = (net: number) => `n:${net}`;
const follows = (w: GroupWorld, net: number) => w.server.world['followedBy'].get(key(net));
const stands = (w: GroupWorld, net: number) => w.server.world['cells'].getCached(CELL)?.placed[key(net)] !== undefined;

/** Bought, and something put on it. */
async function buys(w: GroupWorld, f: Friend): Promise<number> {
  w.peer.ws.on('message', () => {
    for (const e of w.peer.inbox.events.filter((x) => x.name === 'ContainerSeedAsk')) {
      const v = e.value as Body;
      w.peer.sendEvent('ContainerOpen', { cellKey: v['cellKey'] as string, net: v['net'] as number, contents: [], gold: 0 });
    }
    w.peer.inbox.events = w.peer.inbox.events.filter((e) => e.name !== 'ContainerSeedAsk');
  });
  f.c.sendEvent('ObjectSpawnRequest', ask);
  await w.peer.waitEvent('QuestSpawn');
  w.peer.sendEvent('ObjectSpawnRequest', { ...ask, tempId: 7, forId: f.id });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 7)).value as { netId: number }).netId;
  says(f, net, true);
  await until(() => follows(w, net)?.charId === f.charId, 'the rat follows', 3000);
  w.server.playerStore.update(f.charId, (d) => { d.inventory = [{ id: 'potion_heal', n: 5 }]; });
  assert.deepEqual(await opens(f, net), {});
  f.c.sendEvent('ContainerOpRequest', { cellKey: CELL, net, opId: 1, op: 'put', itemId: 'potion_heal', n: 5 });
  assert.equal(((await f.c.waitEvent('ContainerOpResult')).value as Body)['ok'], true);
  return net;
}
/** What the buyer's client reports after "Come" and "Stay". */
const says = (f: Friend, net: number, come: boolean): void => f.c.sendEvent('ActorAI', { cellKey: CELL, net, ...(come ? { follow: f.id } : {}) });
async function opens(f: Friend, net: number): Promise<Record<string, number> | undefined> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { cellKey: CELL, net, contents: [], gold: 0 });
  const st = await f.c.waitEvent('ContainerState', undefined, 3000).catch(() => undefined);
  return st && Object.fromEntries((st.value as { items: { id: string; n: number }[] }).items.map((i) => [i.id, i.n]));
}
async function back(t: { after(fn: () => unknown): void }, w: GroupWorld, f: Friend): Promise<void> {
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  c.sendCellChange(CELL, 4096, 4096, 0);
  await c.waitUntil(() => w.server.roster.inWorld().some((p) => p.charId === f.charId && p.cellKey === CELL), `${f.name} is back`);
  f.c = c;
  f.me = w.server.roster.inWorld().find((p) => p.charId === f.charId)!;
  f.id = f.me.id;
}

test('finding 746: a pack rat told to stay is there an hour later, with what it carries, and comes when called', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  const net = await buys(w, a);
  says(a, net, false);
  await until(() => follows(w, net) === undefined, 'it stays', 3000);
  w.server.world['privateSpawns'].get(key(net))!.at -= 3_600_000;
  w.server.world.sweepPrivateSpawns();
  await settle(300);
  assert.equal(stands(w, net), true, 'it is still there');
  assert.deepEqual(await opens(a, net), { potion_heal: 5 });
  says(a, net, true);
  await until(() => follows(w, net)?.charId === a.charId, 'it comes', 3000);
});

test('finding 746: a pack rat told to stay waits for its owner through a logout', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  const net = await buys(w, a);
  says(a, net, false);
  await until(() => follows(w, net) === undefined, 'it stays', 3000);
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'Avis is gone');
  await settle(2600);
  assert.equal(stands(w, net), true, 'it waits');
  w.server.world['privateSpawns'].clear(); // a server started meanwhile: only its row is left
  await back(t, w, a);
  assert.deepEqual(await opens(a, net), { potion_heal: 5 });
  w.server.world['privateSpawns'].get(key(net))!.at -= 3_600_000;
  w.server.world.sweepPrivateSpawns();
  await settle(300);
  assert.equal(stands(w, net), true, 'and is known as theirs');
});

test('finding 746: told to stay while its owner walks with a party leader, it is still in reach of both', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  const net = await buys(w, a);
  w.party(b, a); // Brannoc leads: Avis stands in his world
  await settle(400);
  says(a, net, false);
  await until(() => follows(w, net) === undefined, 'it stays', 3000);
  w.server.world.reconcileOwnTags();
  assert.deepEqual(await opens(a, net), { potion_heal: 5 });
  assert.deepEqual(await opens(b, net), { potion_heal: 5 });
});

test('finding 746: an animal that never followed anybody still goes with the one it was placed for', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  a.c.sendEvent('ObjectSpawnRequest', ask);
  await w.peer.waitEvent('QuestSpawn');
  w.peer.sendEvent('ObjectSpawnRequest', { ...ask, tempId: 7, forId: a.id });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 7)).value as { netId: number }).netId;
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'Avis is gone');
  await until(() => !stands(w, net), 'it is taken away', 6000);
});

test('finding 746: a pack rat that is killed: what it carried is on its body, also after a logout', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  const net = await buys(w, a);
  w.server.world['privateSpawns'].get(key(net))!.at -= 3_600_000; // bought an hour ago
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, net, deathNo: 1, killedRecordId: 'rat_pack_rerlas' });
  await until(() => w.server.world['cells'].getCached(CELL)?.actorDeaths?.[key(net)] !== undefined, 'it is dead', 3000);
  await settle(2600);
  assert.equal(stands(w, net), true, 'the body lies there');
  assert.deepEqual(await opens(a, net), { potion_heal: 5 });
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'Avis is gone');
  await settle(2600);
  await back(t, w, a);
  assert.deepEqual(await opens(a, net), { potion_heal: 5 });
});

test('finding 2677: a pack rat that waits is there after two months, with what it carries; when its owner is deleted it goes', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  const net = await buys(w, a);
  says(a, net, false);
  await until(() => follows(w, net) === undefined, 'it stays', 3000);
  const old = () => { w.server.world['privateSpawns'].get(key(net))!.at -= 61 * 86_400_000; };
  old();
  w.server.world.sweepPrivateSpawns();
  await settle(300);
  assert.equal(stands(w, net), true, 'it waits while its owner plays');
  assert.deepEqual(await opens(a, net), { potion_heal: 5 });
  await w.server.playerStore.flushAll();
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'Avis is gone');
  await settle(600);
  old();
  w.server.world.sweepPrivateSpawns();
  await settle(300);
  assert.equal(stands(w, net), true, 'it waits while its owner is away');
  await w.server.playerStore.erase(a.charId);
  old();
  w.server.world.sweepPrivateSpawns();
  await until(() => !stands(w, net), 'nobody is left to wait for', 3000);
});
