// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 744): the pack rat of Rerlas Mon (Mournhold) goes where its owner goes, also into a
// friend's party. A private spawn was shown to one fixed world: the owner who walked with a party leader
// (and so stood in the leader's world) lost it, with what it carried, and one bought there was the leader's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const ask = { tempId: 0, actor: true, recordId: 'rat_pack_rerlas', cellKey: CELL, x: 10, y: 0, z: 0, rotZ: 0, count: 1 };
type Item = { id: string; n: number };
const events = (c: Friend['c'], name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);
let temp = 700;

/** Bought: the buyer's PlaceAtPC, the peer's body for it, and the buyer's client saying it follows them. */
async function buys(w: GroupWorld, f: Friend): Promise<{ net: number; key: string }> {
  w.peer.inbox.events.length = 0;
  f.c.sendEvent('ObjectSpawnRequest', ask);
  const q = (await w.peer.waitEvent('QuestSpawn')).value as Body;
  const tempId = ++temp;
  w.peer.sendEvent('ObjectSpawnRequest', { ...ask, tempId, forId: f.id });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === tempId)).value as { netId: number }).netId;
  f.c.sendEvent('ActorAI', { cellKey: CELL, net, follow: f.id });
  await until(() => w.server.world['followedBy'].get(`n:${net}`)?.charId === f.charId, `${f.name}'s rat follows them`, 3000);
  return { net, key: q['phase'] as string };
}
/** Opens the rat's pack; undefined = no answer. */
async function opens(f: Friend, net: number, cell = CELL): Promise<Record<string, number> | undefined> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { cellKey: cell, net, contents: [], gold: 0 });
  const st = await f.c.waitEvent('ContainerState', undefined, 1500).catch(() => undefined);
  return st && Object.fromEntries((st.value as { items: Item[] }).items.map((i) => [i.id, i.n]));
}
async function sees(f: Friend, net: number): Promise<boolean> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ResyncRequest', { cellKey: CELL });
  const st = (await f.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL)).value as { placed: { netId: number }[] };
  return st.placed.some((p) => p.netId === net);
}
/** The private-spawn keys an avatar carries on the peer, as last told. */
function tags(w: GroupWorld, f: Friend): string[] {
  const own = events(w.peer, 'AvatarOwn').filter((x) => x['id'] === f.id).pop()?.['own'] as string | string[] | undefined;
  return Array.isArray(own) ? [...own] : own ? [own] : [];
}
function answerSeeds(w: GroupWorld): void {
  w.peer.ws.on('message', () => {
    for (const v of events(w.peer, 'ContainerSeedAsk')) w.peer.sendEvent('ContainerOpen', { cellKey: v['cellKey'] as string, net: v['net'] as number, contents: [], gold: 0 });
    w.peer.inbox.events = w.peer.inbox.events.filter((e) => e.name !== 'ContainerSeedAsk');
  });
}
const stores = async (w: GroupWorld, f: Friend, net: number) => {
  w.server.playerStore.update(f.charId, (d) => { d.inventory = [{ id: 'potion_heal', n: 5 }]; });
  await opens(f, net);
  f.c.sendEvent('ContainerOpRequest', { cellKey: CELL, net, opId: 1, op: 'put', itemId: 'potion_heal', n: 5 });
  assert.equal(((await f.c.waitEvent('ContainerOpResult')).value as Body)['ok'], true);
};

test('finding 744: a pack rat stays with its owner when they join a party; the party sees it, a stranger does not', async (t) => {
  const w = await groupWorld(t);
  answerSeeds(w);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  const rat = await buys(w, a);
  await stores(w, a, rat.net);
  w.party(b, a); // Brannoc leads: Avis stands in his world
  await settle(400);
  assert.equal(await sees(a, rat.net), true, 'Avis still has the rat');
  assert.deepEqual(await opens(a, rat.net), { potion_heal: 5 }, 'and what it carries');
  assert.ok(tags(w, a).includes(rat.key), 'on the sim peer Avis and the rat still meet');
  assert.equal(await sees(b, rat.net), true, 'Brannoc walks with it');
  assert.ok(tags(w, b).includes(rat.key));
  assert.equal(await sees(c, rat.net), false, 'Cyra does not see it');
  assert.equal(await opens(c, rat.net), undefined, 'and cannot open it');
  assert.ok(!tags(w, c).includes(rat.key));
  w.server.social.partyLeave(a.me.accountKey);
  await settle(400);
  assert.equal(await sees(a, rat.net), true, 'after the party');
  assert.equal(await sees(b, rat.net), false);
});

test('finding 744: one bought while walking with a party leader is the buyer\'s: it follows them and outlives the leader\'s logout', async (t) => {
  const w = await groupWorld(t);
  answerSeeds(w);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(b, a);
  await settle(400);
  const rat = await buys(w, a);
  await stores(w, a, rat.net);
  assert.equal(await sees(a, rat.net), true);
  b.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === b.charId), 'Brannoc is gone');
  w.server.world.sweepPrivateSpawns(b.charId);
  await settle(400);
  assert.equal(await sees(a, rat.net), true, 'the leader has gone home');
  assert.deepEqual(await opens(a, rat.net), { potion_heal: 5 });
  assert.ok(tags(w, a).includes(rat.key));
});

test('finding 744: two friends with a pack rat each, in one party: both see both, on the peer too', async (t) => {
  const w = await groupWorld(t);
  answerSeeds(w);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  const mine = await buys(w, a);
  await settle(5200); // not the double report of one purchase
  const his = await buys(w, b);
  w.party(b, a);
  await settle(400);
  for (const f of [a, b]) {
    assert.equal(await sees(f, mine.net), true);
    assert.equal(await sees(f, his.net), true);
    assert.deepEqual(tags(w, f).sort(), [mine.key, his.key].sort());
  }
});
