// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1523: two swords of one kind, a good one and a worn or broken one: a slot names only the kind, and the sim
// peer's body took the first. The owner says which one it is; the others hear it, and it is there at the next login.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const HAND = 16, HEAD = 0;
type Nth = { s: number; k: number };
const plain = (l: Nth[] | undefined): Nth[] | undefined => l?.map(({ s, k }) => ({ s, k }));

test('which of two swords is in the hand reaches the others and the next login', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port), b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await a.joinAsNew('Swordsman'); await b.joinAsNew('Beside');
  for (const c of [a, b]) { c.sendCellChange('0,0', 0, 0, 0); await c.waitEvent('PlayerCellChange'); }
  a.sendEvent('PlayerAppearance', { name: 'Swordsman', race: 'dark elf', isMale: true, head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', class: 'warrior' });
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron saber', n: 2 }] });
  const wear = async (nth: Nth[] | undefined): Promise<Nth[] | undefined> => {
    b.inbox.events.length = 0;
    a.sendEvent('PlayerEquipment', { slots: new Map([[HAND, 'iron saber']]), ...(nth ? { nth } : {}) });
    return plain(((await b.waitEvent('PlayerEquipment')).value as { nth?: Nth[] }).nth);
  };
  assert.deepEqual(await wear([{ s: HAND, k: 1 }]), [{ s: HAND, k: 1 }]);
  assert.equal(await wear([{ s: HAND, k: 0 }, { s: HEAD, k: 1 }, { s: HAND, k: 1.5 }]), undefined, 'an empty slot, not a place');
  assert.equal(await wear(undefined), undefined);
  assert.deepEqual(await wear([{ s: HAND, k: 2 }]), [{ s: HAND, k: 2 }]);
  const late = await TestClient.connect(server.port); t.after(() => late.close());
  await late.joinAsNew('Later'); late.sendCellChange('0,0', 0, 0, 0);
  assert.deepEqual(plain(((await late.waitEvent('PlayerEquipment')).value as { nth?: Nth[] }).nth), [{ s: HAND, k: 2 }]);
  a.ws.terminate(); await a.closed;
  const again = await TestClient.connect(server.port); t.after(() => again.close());
  const rec = (await again.joinExisting('Swordsman'))['playerRecord'] as { wornNth?: Nth[] };
  assert.deepEqual(plain(rec.wornNth), [{ s: HAND, k: 2 }]);
});
