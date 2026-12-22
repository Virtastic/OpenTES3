// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 703: "HE HAS ARRIVED" WAS SAID ONCE, TO WHOEVER WAS IN THE ROOM. A client-run script that
// sends an NPC somewhere (AiTravel) waits for GetAiPackageDone. The walk happens on the sim peer, whose one
// "done" goes to the clients that see the cell at that moment. A player whose page closed during the walk came
// back with the script where it was, waiting (its locals are restored, OT3-278), for a word already spoken:
// Karrod's duel in the throne room never began, and its doors stay barred until it is over. The
// server keeps the word for the character who gave the order and says it when they see the cell again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const NPC = { __refnum: { index: 300, contentFile: 0 } };
const HALL = '0,0';
type AI = { done?: boolean; cellKey?: string; ref?: { __refnum: { index: number } } };
const isDone = (v: unknown) => (v as AI).done === true;

async function hall(t: { after(fn: () => unknown): void }) {
  const PASS = 'peer-secret-1';
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } },
  });
  t.after(() => server.close());
  server.world.acceptScriptOrders = true; // [sharing] scriptClasses on
  const come = async (name: string, back = false) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (back) await c.joinExisting(name); else await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(HALL, 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === HALL);
    return c;
  };
  const watcher = await come('Watcher'); // a stranger keeps the hall awake
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange(HALL, 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === HALL)).value as { epoch: number }).epoch;
  const order = async (c: TestClient, x = 591) => {
    c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: HALL, ref: NPC, script: 'karrodMovement', args: { package: 'travel', x, y: 246, z: -116, order: true } });
    await peer.waitEvent('ScriptOrder', (v) => (v as { kind?: string }).kind === 'ai');
  };
  const arrive = async () => {
    peer.sendEvent('ActorAI', { ref: NPC, cellKey: HALL, epoch, done: true });
    await watcher.waitEvent('ActorAI', isDone);
  };
  const leave = async (c: TestClient, name: string) => {
    c.close();
    await watcher.waitUntil(() => !server.roster.inWorld().some((p) => p.name === name), `${name} left`);
  };
  const fence = async (c: TestClient, text: string) => {
    c.sendEvent('ChatSend', { text });
    await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
  };
  const told = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'ActorAI' && isDone(e.value)).length;
  return { server, watcher, peer, come, order, arrive, leave, fence, told };
}

test('finding 703: the page closed during the walk: the one who gave the order hears of the arrival on their return', async (t) => {
  const h = await hall(t);
  const a = await h.come('Duellist');
  await h.order(a);
  await h.leave(a, 'Duellist');
  await h.arrive();
  const back = await h.come('Duellist', true);
  const got = (await back.waitEvent('ActorAI', isDone)).value as AI;
  assert.deepEqual([got.cellKey, got.ref!.__refnum.index], [HALL, 300]);
  // A script's locals are filed every few seconds, so it may ask again after another reload.
  await h.leave(back, 'Duellist');
  const again = await h.come('Duellist', true);
  await again.waitEvent('ActorAI', isDone);
});

test('finding 703: nobody else is told, and a new order starts a new wait', async (t) => {
  const h = await hall(t);
  const a = await h.come('Duellist');
  await h.order(a);
  await h.leave(a, 'Duellist');
  await h.arrive();
  const other = await h.come('Passerby');
  await h.fence(other, 'one');
  assert.equal(h.told(other), 0, 'a passer-by gave no order');

  const back = await h.come('Duellist', true);
  await back.waitEvent('ActorAI', isDone);
  await h.order(back, -571); // they are sent off again (the same order within 10 s is a repeat)
  await h.leave(back, 'Duellist');
  const again = await h.come('Duellist', true);
  await h.fence(again, 'two');
  assert.equal(h.told(again), 0, 'the second walk is not over');
});
