// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 783: A KEY IN SOMEBODY'S POCKET IS THERE FOR EVERY THIEF. A living NPC's pocket is one shared
// row (it carries a purse), and only a quest item stays in it when it is lifted: the first character to
// pick Baren Alen's pocket took the key of the Hlaalu vaults from everybody else for three game days.
// A key that opens a placed lock is now kept like a quest item: once for each character. It is not
// bound: it can be dropped, traded and stored as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0', PEER_PASS = 'peer-pass', KEY = 'key_hvaults1', PURSE = 'misc_com_bottle_01';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
type Body = Record<string, unknown>;

async function world(t: test.TestContext) {
  const dataDir = tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'content-table.json'), JSON.stringify({ keyItems: [KEY] }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 } } });
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === CELL);
  // The holder's read of the living NPC: a purse of 0 is still a purse.
  peer.sendEvent('ContainerOpen', { ref: R(80), cellKey: CELL, gold: 0, contents: [{ id: KEY, n: 1 }, { id: PURSE, n: 1 }] });
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    let opId = 0;
    const op = async (body: Body): Promise<Body> => {
      const id = ++opId;
      c.sendEvent('ContainerOpRequest', { ref: R(80), cellKey: CELL, opId: id, n: 1, ...body } as never);
      return (await c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === id, 15_000)).value as Body;
    };
    return { c, lift: (itemId: string) => op({ op: 'take', itemId, pick: true }) };
  };
  return { server, join };
}

test('finding 783 wired: each character lifts their own key from a living NPC, once; anything else in the pocket goes to the first', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyrus');
  assert.equal((await a.lift(KEY))['ok'], true);
  assert.equal((await b.lift(KEY))['ok'], true, 'the second thief finds the key too');
  assert.equal((await c.lift(KEY))['ok'], true, 'and the third');
  assert.equal((await a.lift(KEY))['ok'], false, 'but nobody lifts it twice');
  assert.equal((await a.lift(PURSE))['ok'], true);
  assert.equal((await b.lift(PURSE))['ok'], false, 'an ordinary item is still first come, first served');
});

test('finding 783 wired: a key is not bound: its holder may drop it for a friend', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  assert.equal((await a.lift(KEY))['ok'], true);
  a.c.sendEvent('ObjectSpawnRequest', { tempId: 5, recordId: KEY, cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1, fromInventory: true });
  await a.c.waitUntil(() => a.c.inbox.events.some((e) => (e.name === 'ObjectSpawnRefused' && (e.value as Body)['tempId'] === 5) || e.name === 'ObjectPlace'), 'answered');
  assert.equal(a.c.inbox.events.some((e) => e.name === 'ObjectSpawnRefused'), false, 'the drop is not refused');
});
