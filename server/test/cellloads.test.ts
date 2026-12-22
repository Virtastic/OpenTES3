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

// OT3-1063 finding 314: a refused cell change (the cap) left the server's cell where it was while
// the client, in the new room, went on sending its moves: their coordinates (the new room's
// space) were taken under the OLD cell, and the saved record put the character in the old room at
// the new room's coordinates -- inside a wall or the void at the next login. While the client is
// in a cell the server refused, its coordinates are not the server's: they are dropped, and the
// saved spot stays the last consistent one. The next accepted cell change ends it.
test('finding 314: a refused cell change never pairs the old cell with the new room\'s coordinates', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { cellLoadsPer10s: 1, cellLoadKickAfter: 100 } },
  });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Stale');
  await c.waitEvent('PlayerList');
  const id = server.api.players().find((p) => p.name === 'Stale')!.id;
  c.sendCellChange('-3,-2', -20000, -15000, 500);
  await pause(100);
  c.sendCellChange('Balmora, Guild of Mages', 10, 20, 30);
  await pause(100);
  assert.equal(server.api.cellOfPlayer?.(id), 'Balmora, Guild of Mages');
  c.sendCellChange('Balmora, Council Club', 200, 300, 100); // a second new room in 10 s: refused
  await pause(100);
  assert.equal(server.api.cellOfPlayer?.(id), 'Balmora, Guild of Mages', 'refused');
  for (let i = 1; i <= 3; i++) { c.sendMove({ x: 200 + i * 10, y: 300, z: 100 }, 100 + i); await pause(60); }
  const pos = server.api.posOfPlayer?.(id);
  assert.ok(pos, 'a position');
  assert.equal(pos!.cellKey, 'Balmora, Guild of Mages');
  assert.ok(Math.abs(pos!.x - 10) < 1 && Math.abs(pos!.y - 20) < 1,
    `the saved spot stays the guild's own (got ${Math.round(pos!.x)},${Math.round(pos!.y)})`);
  c.close();
});

// OT3-1063 finding 807: the refusal was for good. The client stands in the new room and never says so
// again, so the server kept it in the old one until the next door: its moves dropped, its body on the
// peer in the other room, the new room's NPCs frozen. The change is taken as soon as the cap allows it,
// where the player stands by then, moved or not.
test('finding 807: a refused cell change is taken as soon as the cap allows it', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { cellLoadsPer10s: 1, cellLoadKickAfter: 100 } },
  });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    const id = server.api.players().find((p) => p.name === name)!.id;
    c.sendCellChange('-3,-2', -20000, -15000, 500);
    await pause(100);
    c.sendCellChange('Balmora, Guild of Mages', 10, 20, 30);
    await pause(100);
    c.sendCellChange('Balmora, Council Club', 200, 300, 100); // the second new room in 10 s
    await pause(100);
    assert.equal(server.api.cellOfPlayer?.(id), 'Balmora, Guild of Mages', `${name}: refused for now`);
    return { c, id };
  };
  const still = await join('Still');
  const walks = await join('Walks');
  const back = await join('Back');
  walks.c.sendMove({ x: 260, y: 300, z: 100 }, 101);
  back.c.sendCellChange('Balmora, Guild of Mages', 12, 20, 30); // out again: the old answer is right
  await pause(10_500);
  assert.equal(server.api.cellOfPlayer?.(still.id), 'Balmora, Council Club', 'a player who stands still');
  assert.equal(server.api.cellOfPlayer?.(walks.id), 'Balmora, Council Club', 'a player who walks about');
  assert.equal(Math.round(server.api.posOfPlayer!(walks.id)!.x), 260, '...is taken where they stand now');
  assert.equal(server.api.cellOfPlayer?.(back.id), 'Balmora, Guild of Mages', 'a player who went back is not moved');
  walks.c.sendMove({ x: 300, y: 300, z: 100 }, 102);
  await pause(100);
  assert.equal(Math.round(server.api.posOfPlayer!(walks.id)!.x), 300, 'their moves count again');
  for (const p of [still, walks, back]) p.c.close();
});
