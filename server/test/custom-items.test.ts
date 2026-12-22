// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Economy fix 4: player-made items (mp_<kind>_<n>) are first-class items even when the content
// table carries an `items` whitelist: they persist across a relog, they can be traded (and the
// receiver is sent the record), and their `value` is clamped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';
import { clampRecordValue } from '../src/core/m7';

test('a brewed potion survives a relog under an items whitelist and travels by trade with its record', async (t) => {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ items: ['gold_001'] }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, probationHours: 0 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  const { welcome } = await a.joinAsNew('Brewer');
  const charId = String(welcome['characterId']);
  await a.waitEvent('PlayerList');
  a.sendEvent('RecordCreate', { tempId: 1, kind: 'potion', data: { name: 'Elixir', value: 1_000_000 } });
  const id = String(((await a.waitEvent('RecordCreateAck')).value as { recordNetId: string }).recordNetId);
  srcMatch(id, /^mp_potion_\d+$/);
  a.sendEvent('PlayerInventory', { items: [{ id, n: 2 }, { id: 'made_up', n: 1 }] });
  await new Promise((r) => setTimeout(r, 150));
  await server.flush();
  assert.deepEqual(readPlayerDoc(dataDir, charId)?.['inventory'], [{ id, n: 2 }], 'kept; the invented id is still dropped');

  // Trade one to a player who has never seen the record: it is delivered ahead of the apply.
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  const b = await TestClient.connect(server.port);
  await b.joinAsNew('Buyer');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  await b.waitEvent('PlayerCellChange');
  t.after(() => { a.close(); b.close(); });
  a.sendEvent('TradeRequest', { name: 'Buyer' });
  await b.waitEvent('TradeAsk');
  b.sendEvent('TradeAccept', { name: 'Brewer' });
  await a.waitEvent('TradeState');
  a.sendEvent('TradeOffer', { payload: JSON.stringify([{ id, n: 1 }]) });
  const st = (v: unknown) => v as { myStage: number; theirStage: number; mine: unknown[] };
  await a.waitEvent('TradeState', (v) => st(v).mine.length === 1);
  a.sendEvent('TradeConfirm', {}); await a.waitEvent('TradeState', (v) => st(v).myStage === 1);
  b.sendEvent('TradeConfirm', {}); await a.waitEvent('TradeState', (v) => st(v).theirStage === 1);
  a.sendEvent('TradeConfirm', {}); await b.waitEvent('TradeState', (v) => st(v).theirStage === 2);
  b.sendEvent('TradeConfirm', {});
  const apply = await b.waitEvent('TradeApply');
  type Sync = { records: { recordNetId: string; data: { value?: number } }[] };
  const at = b.inbox.events.findIndex((e) => e.name === 'RecordsSync' && (e.value as Sync).records.some((r) => r.recordNetId === id));
  assert.ok(at >= 0 && b.inbox.events[at]!.seq < apply.seq,
    'the receiver learns the record before it is asked to build the item');
  const rec = (b.inbox.events[at]!.value as Sync).records.find((r) => r.recordNetId === id)!;
  assert.equal(rec.data.value, 2000, 'the potion\'s value was clamped at creation');
});

test('clampRecordValue bounds value by kind and floors weight', () => {
  const p = { value: 5e6, weight: -3 }; clampRecordValue(p, 'potion');
  assert.deepEqual(p, { value: 2000, weight: 0 });
  const w = { value: 250_000 }; clampRecordValue(w, 'weapon');
  assert.deepEqual(w, { value: 100_000 });
  const ok = { value: 120 }; clampRecordValue(ok, 'armor');
  assert.deepEqual(ok, { value: 120 });
});
