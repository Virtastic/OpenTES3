// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 1756): "STAY" OUTLIVES THE PAGE. A rat bought from Rerlas Mon is born following the player, so every page that
// builds its copy anew (a reload, another computer, a walk away and back) reports that follow as its owner's claim, and the server
// takes that claim without a talk (finding 271): the rat told to stay walked after its owner again.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { eventsOf, groupWorld, settle, until, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const RAT = { tempId: 0, actor: true, recordId: 'rat_pack_rerlas', cellKey: CELL, x: 10, y: 0, z: 0, rotZ: 0, count: 1 };
const leader = (w: GroupWorld, net: number) => w.server.world['followedBy'].get(`n:${net}`)?.charId;
/** What the page reports of its copy: it follows us, or nobody. */
const reports = (f: Friend, net: number, follows: boolean): void => f.c.sendEvent('ActorAI', { cellKey: CELL, net, ...(follows ? { follow: f.id } : {}) });
const refusals = (f: Friend, net: number) => eventsOf(f.c, 'ScriptOrderRefused').filter((e) => e['net'] === net);

async function buys(w: GroupWorld, f: Friend): Promise<number> {
  f.c.sendEvent('ObjectSpawnRequest', RAT);
  await w.peer.waitEvent('QuestSpawn');
  w.peer.sendEvent('ObjectSpawnRequest', { ...RAT, tempId: 7, forId: f.id });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 7)).value as { netId: number }).netId;
  reports(f, net, true); // its record's follow, no word said
  await until(() => leader(w, net) === f.charId, 'the rat follows its buyer', 3000);
  return net;
}
/** "Stay" (false) or "Come" (true), said to the rat; the page reports it when the talk is over. */
async function says(f: Friend, net: number, come: boolean): Promise<void> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('DialogueLock', { net, cellKey: CELL, want: true });
  assert.equal(((await f.c.waitEvent('DialogueLockResult')).value as Body)['granted'], true, 'the talk');
  f.c.sendEvent('DialogueLock', { net, cellKey: CELL, want: false });
  await settle(100);
  reports(f, net, come);
}
const talkIsOver = (w: GroupWorld): void => { (w.server.quests as unknown as { recentlyHeld: Map<string, unknown> }).recentlyHeld.clear(); };
/** The same character on a new page. */
async function newPage(t: TestContext, w: GroupWorld, f: Friend): Promise<Friend> {
  w.server.quests.noteDroppedTalks(f.me); // connection.ts does so for a page with an outbox, which this client has not
  f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === f.charId), 'the old page is gone');
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  c.sendCellChange(CELL, 4096, 4096, 0);
  await c.waitUntil(() => w.server.roster.inWorld().some((p) => p.charId === f.charId && p.cellKey === CELL), `${f.name} is back`);
  const me = w.server.roster.inWorld().find((p) => p.charId === f.charId)!;
  return { ...f, c, me, id: me.id };
}

test('finding 1756: a rat told to stay stays when its owner\'s page builds it anew, and comes when called', async (t) => {
  const w = await groupWorld(t);
  let a = await w.join('Avis');
  const net = await buys(w, a);
  await says(a, net, false);
  await until(() => leader(w, net) === undefined, 'it stays', 3000);
  talkIsOver(w);
  a = await newPage(t, w, a);
  reports(a, net, true);
  await until(() => refusals(a, net).length === 1, 'the page is told to take the follow off its copy', 3000);
  assert.equal(leader(w, net), undefined, 'it stays');
  assert.equal(refusals(a, net)[0]!['why'], 'follower_owned', 'the word at which the page does so (scriptorders.lua)');
  assert.equal(eventsOf(a.c, 'ChatMessage').length, 0, 'nothing is said to the player');
  await says(a, net, true);
  await until(() => leader(w, net) === a.charId, '"Come" works at once', 3000);
  talkIsOver(w);
  a = await newPage(t, w, a);
  reports(a, net, true);
  await settle(300);
  assert.equal(leader(w, net), a.charId, 'and it goes on following after a reload');
  assert.equal(refusals(a, net).length, 0);
});

test('finding 1756: the word outlives a restart of the server', async (t) => {
  let w = await groupWorld(t);
  let a = await w.join('Avis');
  const net = await buys(w, a);
  await says(a, net, false);
  await until(() => leader(w, net) === undefined, 'it stays', 3000);
  await settle(200);
  await w.stop();
  w = await groupWorld(t, {}, undefined, {}, w.dataDir);
  a = await w.join('Avis', true);
  await until(() => w.server.world['privateSpawns'].has(`n:${net}`), 'the rat still stands there');
  reports(a, net, true);
  await until(() => refusals(a, net).length === 1, 'refused', 3000);
  assert.equal(leader(w, net), undefined);
  await says(a, net, true);
  await until(() => leader(w, net) === a.charId, '"Come" works at once', 3000);
});

test('finding 1756: the page is reloaded with the talk still open: "Stay" stands, and a "Come" the line swallowed counts', async (t) => {
  const w = await groupWorld(t);
  let a = await w.join('Avis');
  const net = await buys(w, a);
  const talks = async (): Promise<void> => {
    a.c.inbox.events.length = 0;
    a.c.sendEvent('DialogueLock', { net, cellKey: CELL, want: true });
    await a.c.waitEvent('DialogueLockResult');
  };
  await talks();
  reports(a, net, false);
  await until(() => leader(w, net) === undefined, 'it stays', 3000);
  a = await newPage(t, w, a);
  reports(a, net, true);
  await until(() => refusals(a, net).length === 1, 'refused', 3000);
  assert.equal(leader(w, net), undefined, 'the cut talk does not turn "Stay" into "Come"');
  w.server.world['cells'].getCached(CELL)!.placed[`n:${net}`]!.owner!.stays! -= 600_000; // another day
  await talks();
  a = await newPage(t, w, a); // the line died with "Come" on it
  reports(a, net, true);
  await until(() => leader(w, net) === a.charId, 'the word said again is taken', 3000);
});

test('finding 1756: a follow that ended without a word said is taken up again, as before', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  const net = await buys(w, a);
  reports(a, net, false); // no talk: whatever ended it, it was not "Stay" (the scrib has no such line)
  await until(() => leader(w, net) === undefined, 'it follows nobody', 3000);
  reports(a, net, true);
  await until(() => leader(w, net) === a.charId, 'it follows again', 3000);
  assert.equal(refusals(a, net).length, 0);
});
