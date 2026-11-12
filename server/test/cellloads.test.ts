// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: interior cell changes were unchecked, so one modified client could make the shared
// peer load interiors nonstop (60 msg/s, 4096 names). Load-type cell changes are now capped
// per 10 s ([limits] cellLoadsPer10s); a session that keeps at it is disconnected.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('interior hopping past the cap is refused, then the session is kicked; walking is never counted', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { cellLoadsPer10s: 4, cellLoadKickAfter: 3 } },
  });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Churner');
  await c.waitEvent('PlayerList');
  const id = server.api.players().find((p) => p.name === 'Churner')!.id;
  // Walking between adjacent exteriors: never a load, however fast.
  for (let i = 0; i < 10; i++) { c.sendCellChange(`${i},0`, i * 100, 0, 0); await pause(20); }
  await pause(100);
  assert.equal(server.api.cellOfPlayer?.(id), '9,0');
  // The first move from 9,0 into an interior and three more: four loads, all accepted.
  const rooms = ['Vivec, Arena', 'Mournhold, Royal Palace', 'Vivec, Arena', 'Mournhold, Royal Palace'];
  for (const r of rooms) { c.sendCellChange(r, 0, 0, 0); await pause(30); }
  await pause(100);
  assert.equal(server.api.cellOfPlayer?.(id), 'Mournhold, Royal Palace', 'four loads inside the cap');
  c.sendCellChange('Vivec, Arena', 0, 0, 0);
  await pause(100);
  assert.equal(server.api.cellOfPlayer?.(id), 'Mournhold, Royal Palace', 'the fifth in 10 s is refused: the server keeps the old cell');
  for (let i = 0; i < 4; i++) { c.sendCellChange(i % 2 ? 'Vivec, Arena' : 'Balmora, Guild', 0, 0, 0); await pause(30); }
  await c.closed;
  assert.equal(server.api.players().some((p) => p.name === 'Churner'), false, 'kicked after more than three refusals');
});
