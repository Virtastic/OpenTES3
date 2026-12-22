// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1982 finding 594: THE LOCALS OF A CARRIED ITEM'S SCRIPT ARE PART OF THE CHARACTER. A save game
// holds them; our record did not. The Ring of Hircine turns its wearer back only from its own locals
// (hircineringScript: usering, hourcheck, changetime), so a relog while it worked left a wolf for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const RING = 'bm_ring_hircine';
type Sync = { running: string[]; items?: Record<string, Record<string, number>> };

async function world(t: { after(fn: () => unknown): void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Wolf');
  await a.waitEvent('PlayerList');
  const settle = () => new Promise((r) => setTimeout(r, 300));
  const carry = async (...ids: string[]) => {
    a.sendEvent('PlayerInventory', { items: ids.map((id) => ({ id, n: 1 })) });
    await settle();
  };
  const relog = async (): Promise<Sync | undefined> => {
    a.close();
    await settle();
    const again = await TestClient.connect(server.port);
    t.after(() => again.close());
    await again.joinExisting('Wolf');
    await again.waitEvent('RestoreDone');
    return again.inbox.events.find((e) => e.name === 'GlobalScriptsSync')?.value as Sync | undefined;
  };
  return { a, settle, carry, relog };
}

test('finding 594: the locals of a carried item come back with the login restore', async (t) => {
  const { a, settle, carry, relog } = await world(t);
  await carry(RING);
  a.sendEvent('ItemScriptVars', { id: RING, vars: { usering: 5, hourcheck: 21.5, changetime: 0 } });
  await settle();
  assert.deepEqual((await relog())?.items, { [RING]: { usering: 5, hourcheck: 21.5, changetime: 0 } });
});

test('finding 594: a report replaces the last one; an item that left the pack is forgotten', async (t) => {
  const { a, settle, carry, relog } = await world(t);
  await carry(RING, 'bk_clientlist', 'mazed_band');
  a.sendEvent('ItemScriptVars', { id: RING, vars: { usering: 5, timer: 3 } });
  a.sendEvent('ItemScriptVars', { id: RING, vars: { usering: 0 } });
  a.sendEvent('ItemScriptVars', { id: 'bk_clientlist', vars: { state: -1 } });
  a.sendEvent('ItemScriptVars', { id: 'mazed_band', vars: { doonce: -1 } });
  a.sendEvent('ItemScriptVars', { id: 'mazed_band', vars: {} }); // the client says it is gone
  a.sendEvent('ItemScriptVars', { id: 'never_carried', vars: { x: 1 } });
  await settle();
  await carry(RING, 'mazed_band'); // the list was handed over
  assert.deepEqual((await relog())?.items, { [RING]: { usering: 0 } });
});

test('finding 594: a malformed report is dropped, and only finite numbers under script names are kept', async (t) => {
  const { a, settle, carry, relog } = await world(t);
  await carry(RING);
  a.sendEvent('ItemScriptVars', { id: 7, vars: { usering: 1 } });
  a.sendEvent('ItemScriptVars', { id: RING, vars: 'all' });
  a.sendEvent('ItemScriptVars', { id: RING, vars: { UseRing: 6, 'bad name!': 1, timer: 'x' } });
  await settle();
  assert.deepEqual((await relog())?.items, { [RING]: { usering: 6 } });
});
