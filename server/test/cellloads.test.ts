// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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
  // The first move from 9,0 into an interior and three more, each a room not seen in the
  // window: four loads, all accepted.
  const rooms = ['Vivec, Arena', 'Mournhold, Royal Palace', 'Balmora, Guild', 'Ald-ruhn, Manor'];
  for (const r of rooms) { c.sendCellChange(r, 0, 0, 0); await pause(30); }
  await pause(100);
  assert.equal(server.api.cellOfPlayer?.(id), 'Ald-ruhn, Manor', 'four loads inside the cap');
  c.sendCellChange('Sadrith Mora, Tower', 0, 0, 0);
  await pause(100);
  assert.equal(server.api.cellOfPlayer?.(id), 'Ald-ruhn, Manor', 'a fifth new room in 10 s is refused: the server keeps the old cell');
  for (let i = 0; i < 4; i++) { c.sendCellChange(`Nowhere, Room ${i}`, 0, 0, 0); await pause(30); }
  await c.closed;
  assert.equal(server.api.players().some((p) => p.name === 'Churner'), false, 'kicked after more than three refusals');
});

// OT3-1063 (finding 042): a player bouncing through one door (turn, activate, a cached room)
// reached the cap with two rooms, and the refused change left the client in one room and the
// server in the other. A room seen in the window is a hop, not a load; hops are bounded at twice
// the cap.
test('bouncing through one door is never refused; a hop flood past twice the cap is', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { cellLoadsPer10s: 4, cellLoadKickAfter: 100 } },
  });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Bouncer');
  await c.waitEvent('PlayerList');
  const id = server.api.players().find((p) => p.name === 'Bouncer')!.id;
  c.sendCellChange('-3,-2', 0, 0, 0);
  await pause(100);
  // Out through the shop door and back in, seven times: 8 changes, the cap twice over. The old
  // code refused the fifth.
  const door = ['Balmora, Ra\'Virr: Trader', '-3,-2'];
  for (let i = 0; i < 8; i++) {
    c.sendCellChange(door[i % 2]!, 100 + i, 0, 0);
    await pause(30);
    assert.equal(server.api.cellOfPlayer?.(id), door[i % 2], `hop ${i + 1} through the same door is taken`);
  }
  // Hops are bounded all the same: the ninth in 10 s is refused.
  c.sendCellChange(door[0]!, 0, 0, 0);
  await pause(100);
  assert.equal(server.api.cellOfPlayer?.(id), '-3,-2', 'a ninth hop (twice the cap) is refused');
  c.close();
});
