// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 115 (OT3-1063): a retail effect ring (glenmoril_ring_bm, hroldar_ring, ulfgar_ring,
// ritual_ring) is PlaceAtPC'd by a quest script, casts its visual and SetDeletes itself 3 s later.
// The placement (OT3-75) stayed in the cell doc for good, so every later visitor's engine built
// the ring again and replayed its spell. The placer's SetDelete now ends the placement; a
// friend's report of the same SetDelete on someone else's placement changes nothing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

async function until(cond: () => boolean | Promise<boolean>, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('a script SetDelete of its own placement removes the placement; a friend cannot remove one', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-secret' } },
  });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await a.joinAsNew('Alice');
  await b.joinAsNew('Bob');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  b.sendCellChange('0,0', 5, 0, 0);
  await b.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === '0,0');

  const place = async (c: TestClient, tempId: number, recordId: string): Promise<number> => {
    c.sendEvent('ObjectSpawnRequest', { tempId, recordId, cellKey: '0,0', x: 10, y: 20, z: 30, rotZ: 0, count: 1 });
    const ack = await c.waitEvent('ObjectSpawnAck', (v) => (v as { tempId?: number }).tempId === tempId);
    return (ack.value as { netId: number }).netId;
  };
  const ring = await place(a, 901, 'glenmoril_ring_bm');
  const other = await place(a, 902, 'ritual_ring');
  const doc = async () => server.world['cells'].get('0,0');
  assert.ok((await doc()).placed[`n:${ring}`], 'placed');

  // Bob's engine built Alice's second ring and its script deleted it there: not Bob's to end.
  b.sendEvent('ScriptEffect', { net: other, cellKey: '0,0', kind: 'setdelete', args: { deleted: true }, script: 'ritual_ring_script' });
  // Alice's own ring deletes itself.
  a.sendEvent('ScriptEffect', { net: ring, cellKey: '0,0', kind: 'setdelete', args: { deleted: true }, script: 'glenmoril_ring_script' });
  const gone = await b.waitEvent('ObjectDelete', (v) => (v as { net?: number }).net === ring);
  assert.equal((gone.value as { cellKey?: string }).cellKey, '0,0');
  await until(async () => (await doc()).placed[`n:${ring}`] === undefined, 'the ring placement removed');
  assert.ok((await doc()).placed[`n:${other}`], 'a friend\'s SetDelete report left the placer\'s placement');
  // SetDelete 0 undoes nothing.
  a.sendEvent('ScriptEffect', { net: other, cellKey: '0,0', kind: 'setdelete', args: { deleted: false } });
  a.sendEvent('ScriptEffect', { net: other, cellKey: '0,0', kind: 'setdelete', args: {} });
  await until(async () => (await doc()).placed[`n:${other}`] === undefined, 'the second ring removed by its placer');
});
