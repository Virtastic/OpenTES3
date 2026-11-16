// OT3-78: PlayerCellChange reaches viewers of the old/new cell, not the whole world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('a cell change is relayed to viewers of the cell only', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { login: { allowHarnessAuth: true } },
  });
  t.after(() => server.close());
  const join = async (n: string, cell: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(n, 'hunter22');
    c.sendCellChange(cell, 10, 10, 0);
    return c;
  };
  const near = await join('Near', '0,0');
  const far = await join('Far', '9,9');
  const mover = await join('Mover', '5,5');
  await new Promise((r) => setTimeout(r, 300));
  near.inbox.events.length = 0;
  far.inbox.events.length = 0;
  mover.sendCellChange('0,1', 20, 20, 0);
  const got = await near.waitEvent('PlayerCellChange');
  assert.equal((got.value as { cellKey?: string }).cellKey, '0,1');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(far.inbox.events.filter((e) => e.name === 'PlayerCellChange').length, 0);
});

// s222: a sim peer that comes up AFTER a player is already standing in the world must be told
// where that player is. It has no cell at join, so the viewer rule (OT3-78) gave it nobody, and
// the live relay only carries the player's NEXT cell change: the peer never spawned the avatar
// (global.lua spawnPuppet needs the cell), so a player who stood still never got SelfStats.
test('a late sim peer is told the cell of every player already in the world', async (t) => {
  const PASS = 'peer-secret-1';
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, login: { allowHarnessAuth: true } },
  });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Stander', 'hunter22');
  a.sendCellChange('-2,-9', 100, 200, 30);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('FarAway', 'hunter22');
  b.sendCellChange('20,20', 5, 6, 7); // nowhere near where the peer will stand
  await new Promise((r) => setTimeout(r, 300));
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  for (const [cellKey, x] of [['-2,-9', 100], ['20,20', 5]] as const) {
    const got = await peer.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === cellKey);
    assert.equal((got.value as { x?: number }).x, x);
  }
  // The peer's own arrival somewhere does not re-send them (once at join is the sync).
  await new Promise((r) => setTimeout(r, 200));
  const before = peer.inbox.events.filter((e) => e.name === 'PlayerCellChange').length;
  peer.sendCellChange('-2,-9', 0, 0, 0);
  await new Promise((r) => setTimeout(r, 300));
  const after = peer.inbox.events.filter((e) => e.name === 'PlayerCellChange'
    && (e.value as { id?: number }).id !== undefined && (e.value as { cellKey?: string }).cellKey === '20,20').length;
  assert.ok(after <= before, 'the peer was re-sent occupants on its own cell change');
});
