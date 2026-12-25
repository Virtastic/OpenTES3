// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2390: A QUEST'S THING LAID BACK ON THE BODY IT CAME FROM. The body goes, or becomes its killers' own, and
// what a quest carrier had of his own was taken off it, as paid: also the one its killer had taken and put back. It is paid once,
// so there was no other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import type { CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1', CELL = 'addamasartus', RING = 'quest_ring';
type Body = Record<string, unknown>;
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const BANDIT = { ref: { __refnum: { index: 61, contentFile: 1 } } };

async function cave(t: test.TestContext) {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ questItems: [RING], questCarriers: { cave_bandit: [RING] } }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 600 }, time: { scale: 0 }, respawn: { busyVisitors: 3 } } as never });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === CELL)).value as { epoch: number }).epoch;
  const enter = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(CELL, 9000, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL);
    return { c, id: playerId };
  };
  type Who = Awaited<ReturnType<typeof enter>>;
  let op = 0;
  return {
    server, enter,
    kill: async (deathNo: number, by: Who) => {
      peer.sendEvent('ActorDeath', { ...BANDIT, cellKey: CELL, epoch, deathNo, killedRecordId: 'cave_bandit', hitters: [by.id], x: 0, y: 0, z: 0, rotZ: 0 } as never);
      peer.sendEvent('ContainerOpen', { ...BANDIT, cellKey: CELL, contents: [{ id: 'gold_001', n: 10 }, { id: RING, n: 1 }] } as never);
      await settle(300);
    },
    doOp: async (who: Who, what: 'take' | 'put', itemId = RING): Promise<boolean> => {
      const opId = ++op;
      who.c.sendEvent('ContainerOpRequest', { ...BANDIT, cellKey: CELL, opId, op: what, itemId, n: 1 } as never);
      return ((await who.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok;
    },
    advance: (h: number) => server.api.world.advanceTime(h),
  };
}
type Cave = Awaited<ReturnType<typeof cave>>;
/** Days later somebody else comes, for whom he stands again and whom they fight; the first killer is back at the body. */
async function later(w: Cave, a: Awaited<ReturnType<Cave['enter']>>, again: boolean): Promise<void> {
  a.c.sendCellChange('elsewhere', 0, 0, 0);
  await settle();
  w.advance(73);
  const b = await w.enter('Brannoc');
  if (again) await w.kill(2, b);
  a.c.sendCellChange(CELL, 9000, 0, 0);
  await settle(400);
}

for (const again of [false, true]) test(`finding 2390: taken, laid back, and he stood again for somebody else${again ? ', who killed him too' : ''}: it is theirs to fetch, once`, async (t) => {
  const w = await cave(t), a = await w.enter('Avis');
  await w.kill(1, a);
  assert.equal(await w.doOp(a, 'take'), true);
  assert.equal(await w.doOp(a, 'put'), true);
  await later(w, a, again);
  assert.deepEqual([await w.doOp(a, 'take'), await w.doOp(a, 'take')], [true, false]);
});

test('finding 2390: taken and kept, or never taken: nobody finds a second one', async (t) => {
  const w = await cave(t), a = await w.enter('Avis');
  await w.kill(1, a);
  assert.equal(await w.doOp(a, 'take'), true);
  await later(w, a, true);
  assert.equal(await w.doOp(a, 'take'), false);
});

test('finding 2390: one from somewhere else laid beside his own stays; his own, not taken, is paid and nothing more', async (t) => {
  const w = await cave(t), a = await w.enter('Avis');
  a.c.sendEvent('PlayerInventory', { items: [{ id: RING, n: 1 }], isrc: 1 } as never);
  await w.kill(1, a);
  assert.equal(await w.doOp(a, 'put'), true);
  await later(w, a, true);
  assert.deepEqual([await w.doOp(a, 'take'), await w.doOp(a, 'take')], [true, false]);
});

// ...and it waits there as long as anything a killer laid on him (finding 2362): not for six hours only.
test('findings 2390 and 2362: laid back, and he stood again for others: it is still there after a day, and after fifteen', async (t) => {
  const w = await cave(t), a = await w.enter('Avis');
  a.c.sendEvent('PlayerInventory', { items: [{ id: 'steel_cuirass', n: 1 }], isrc: 1 } as never);
  await w.kill(1, a);
  assert.equal(await w.doOp(a, 'take'), true);
  for (const id of [RING, 'steel_cuirass']) assert.equal(await w.doOp(a, 'put', id), true);
  await later(w, a, true);
  const doc = await (w.server.world as unknown as { cells: CellStore }).cells.get(CELL);
  for (const hours of [20, 15 * 24]) {
    const row = doc.forkCorpses!['c:61:1']!;
    row.at -= hours * 3_600_000;
    for (const c of Object.keys(row.since ?? {})) row.since![c]! -= hours * 3_600_000;
    a.c.sendCellChange('elsewhere', 0, 0, 0);
    await settle();
    a.c.sendCellChange(CELL, 9000, 0, 0);
    await settle(400);
  }
  for (const id of [RING, 'steel_cuirass']) assert.deepEqual([await w.doOp(a, 'take', id), await w.doOp(a, 'take', id)], [true, false], id);
});
